import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';
import type { Conversa } from '../mock-data';
import { motivoNaoGuardaDeNovo } from './arquivo-conversa';
import { analisavel } from './arquivos-drive';

const credenciais = () => ({ instancia: process.env['ULTRAMSG_INSTANCE_ID'] ?? '', token: process.env['ULTRAMSG_TOKEN'] ?? '' });

/**
 * "Tentar de novo" num arquivo do cliente que não foi guardado (08/12/2026, docs/ARQUIVOS_RECEBIDOS_2026-12-08.md).
 * Só o dono da conversa; o link do arquivo é lido de novo no chat do próprio contato pelo id exato da mensagem (nada
 * vem da tela). Guardado o original, segue o caminho da chegada: cópia ao Drive e identificação por IA (PDF e imagem
 * comum). Nada é enviado ao cliente.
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

    const { guardarArquivoRecebido, midiaNoWhatsApp, textoErroArquivo } = await import('./midia-recebida.server');
    const midia = await midiaNoWhatsApp(m.idExterno, contato.data.contato_externo, credenciais());
    if (!midia) {
      await auditar('Nova tentativa de guardar anexo: o WhatsApp não devolveu mais o arquivo', 'erro');
      throw new Error('O WhatsApp não devolveu mais este arquivo. Peça ao cliente para reenviar.');
    }
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { atualizarConversa } = await import('./ana.server');
    const caso = { id: row.data.id, owner_id: row.data.owner_id };
    const nomeAnterior = m.arquivo && !/^\[.*\]$/.test(m.arquivo) ? m.arquivo : undefined;
    const tipo = m.tipo === 'imagem' ? 'imagem' : m.tipo === 'video' ? 'video' : 'arquivo';
    const salvo = await guardarArquivoRecebido(supabaseAdmin, midia.url, midia.nome ?? nomeAnterior, tipo, caso);
    if ('erro' in salvo) {
      await atualizarConversa(supabaseAdmin, caso.id, x => ({ ...x, mensagens: x.mensagens.map(y => y.id === m.id && !y.path ? { ...y, erroArquivo: textoErroArquivo(salvo), erroArquivoFinal: salvo.final ? true : undefined } : y) })).catch(() => undefined);
      await auditar(`Nova tentativa de guardar anexo: ${salvo.erro}`, 'erro');
      throw new Error(`Arquivo não guardado (${salvo.erro}).`);
    }
    const agora = new Date().toISOString();
    await atualizarConversa(supabaseAdmin, caso.id, x => {
      const alvo = x.mensagens.find(y => y.id === m.id);
      if (!alvo || alvo.path) return x;
      return {
        ...x,
        mensagens: x.mensagens.map(y => y.id === m.id ? { ...y, arquivo: salvo.nome, path: salvo.path, salvoStart: true, tipo: salvo.mime.startsWith('image/') ? 'imagem' as const : salvo.mime.startsWith('video/') ? 'video' as const : 'documento' as const, erroArquivo: undefined, erroArquivoFinal: undefined } : y),
        timeline: [...(x.timeline ?? []), { data: agora, evento: `Arquivo do cliente guardado na nova tentativa: ${salvo.nome}` }],
      };
    });
    await auditar('Anexo WhatsApp guardado na nova tentativa', 'sucesso');
    try {
      const { sincronizarArquivosDrive } = await import('./arquivos-drive.server');
      await sincronizarArquivosDrive(supabaseAdmin, caso.id, { prazoMs: 10000, prepararPdfs: false });
    } catch { /* o monitor de 5 min copia depois */ }
    if (analisavel(salvo.mime, salvo.bytes)) {
      try {
        const { analisarAnexoDoCaso } = await import('../documentos.server');
        await analisarAnexoDoCaso(supabaseAdmin, caso.id, caso.owner_id, m.id);
      } catch { /* a identificação fica para Documentos */ }
    }
    return { ok: true as const, nome: salvo.nome };
  });
