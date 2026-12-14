import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';
import type { Conversa } from '../mock-data';
import { motivoNaoGuardaDeNovo } from './arquivo-conversa';
import { analisavel } from './arquivos-drive';

const credenciais = () => ({ instancia: process.env['ULTRAMSG_INSTANCE_ID'] ?? '', token: process.env['ULTRAMSG_TOKEN'] ?? '' });

/**
 * "Tentar de novo" / "Buscar no WhatsApp" num arquivo do cliente sem o original guardado (08/12/2026; desde 14/12/2026
 * também quando a mensagem ficou sem arquivo e sem motivo, docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md). Só o dono da
 * conversa; o link do arquivo é lido de novo no chat do próprio contato pelo id exato da mensagem (nada vem da tela).
 * Guardado o original, segue o caminho da chegada: cópia ao Drive e identificação por IA (PDF e imagem comum). Nada é
 * enviado ao cliente.
 */
export const guardarArquivoDeNovo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), mensagemId: z.string().min(1).max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    await conversaDoEscritorio(db, context.userId, data.conversaId);
    const row = await db.from('casos').select('id,owner_id,dados').eq('id', data.conversaId).maybeSingle();
    if (row.error || !row.data) throw new Error('Conversa indisponível para esta conta.');
    const m = (row.data.dados as unknown as Conversa).mensagens?.find(x => x.id === data.mensagemId);
    const motivo = motivoNaoGuardaDeNovo(m);
    if (motivo || !m?.idExterno) throw new Error(motivo ?? 'Sem o registro do WhatsApp para buscar o arquivo de novo.');
    const contato = await db.from('atendimento_contatos_teste').select('contato_externo').eq('conversa_id', data.conversaId).eq('canal', 'ultramsg').limit(1).maybeSingle();
    if (contato.error || !contato.data) throw new Error('Contato da conversa indisponível. Nada foi alterado.');
    const auditar = (resumo: string, status: 'sucesso' | 'erro') => db.rpc('registrar_audit_log', { p_ator: 'equipe', p_perfil: 'equipe', p_acao: 'anexoRecebido', p_resumo: resumo, p_status: status }).then(() => undefined, () => undefined);

    const { midiaNoWhatsApp } = await import('./midia-recebida.server');
    const midia = await midiaNoWhatsApp(m.idExterno, contato.data.contato_externo, credenciais());
    if (!midia) {
      await auditar('Nova tentativa de guardar anexo: o WhatsApp não devolveu mais o arquivo', 'erro');
      throw new Error('O WhatsApp não devolveu mais este arquivo. Peça ao cliente para reenviar.');
    }
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { gravarArquivoNaMensagem, guardarMidiaDaMensagem } = await import('./arquivos-pendentes.server');
    const caso = { id: row.data.id, owner_id: row.data.owner_id };
    const salvo = await guardarMidiaDaMensagem(supabaseAdmin, caso, m, midia);
    if (salvo.situacao === 'falha') {
      await gravarArquivoNaMensagem(supabaseAdmin, caso.id, m.id, salvo);
      await auditar(`Nova tentativa de guardar anexo: ${salvo.erro}`, 'erro');
      throw new Error(`Arquivo não guardado (${salvo.erro}).`);
    }
    if (!(await gravarArquivoNaMensagem(supabaseAdmin, caso.id, m.id, salvo, new Date(), { evento: `Arquivo do cliente guardado na nova tentativa: ${salvo.nome}` }))) {
      throw new Error('O arquivo foi guardado, mas a conversa mudou ao mesmo tempo. Clique de novo em alguns segundos.');
    }
    await auditar('Anexo WhatsApp guardado na nova tentativa', 'sucesso');
    try {
      const { sincronizarArquivosDrive } = await import('./arquivos-drive.server');
      await sincronizarArquivosDrive(supabaseAdmin, caso.id, { prazoMs: 10000, prepararPdfs: false });
    } catch { /* o monitor de 5 min copia depois */ }
    if (!m.figurinha && m.tipoWhatsApp !== 'sticker' && analisavel(salvo.mime, salvo.bytes)) {
      try {
        const { analisarAnexoDoCaso } = await import('../documentos.server');
        await analisarAnexoDoCaso(supabaseAdmin, caso.id, caso.owner_id, m.id);
      } catch { /* a identificação fica para Documentos */ }
    }
    return { ok: true as const, nome: salvo.nome };
  });

/**
 * Conversa aberta (14/12/2026): arquivos do cliente que ficaram sem o original são buscados no WhatsApp sem a equipe
 * precisar clicar, nas mesmas regras do monitor de 5 min (no máximo 3 buscas automáticas por arquivo, 5 min entre elas),
 * sem o limite de 72 h, para alcançar também os que ficaram assim antes desta correção. Só o dono da conversa.
 */
export const buscarArquivosConversa = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await conversaDoEscritorio(context.supabase, context.userId, data.conversaId);
    const row = await context.supabase.from('casos').select('id').eq('id', data.conversaId).maybeSingle();
    if (row.error || !row.data) throw new Error('Conversa indisponível para esta conta.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { buscarArquivosDaConversa } = await import('./arquivos-pendentes.server');
    const r = await buscarArquivosDaConversa(supabaseAdmin, data.conversaId, { origem: 'conversa aberta', prazoMs: 25000 });
    return { guardados: r.guardados, falhas: r.falhas, restantes: r.restantes };
  });
