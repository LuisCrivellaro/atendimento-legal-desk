import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';
import type { Conversa } from '../mock-data';
import { aplicarAudioCelular, motivoNaoBuscaAudioEscritorio, rotuloTipoWhatsApp, textoErroAudioEscritorio } from './audio';

/**
 * "Tentar de novo" / "Buscar áudio no WhatsApp" num áudio do escritório sem arquivo (10/12/2026,
 * docs/ATENDIMENTO_AUDIO_CELULAR_2026-12-10.md): o áudio mandado pelo celular que não foi guardado e os anexos antigos
 * do celular, gravados sem o tipo. Só quem já pode abrir a conversa; o link é lido de novo no chat do próprio contato,
 * pelo id exato da mensagem e só entre as mensagens do escritório (nada vem da tela). Só guarda se for áudio: foto,
 * documento e vídeo continuam no celular. Nada é enviado ao cliente e nada vai ao Drive, a Documentos ou à Anne.
 */
export const guardarAudioEscritorioDeNovo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), mensagemId: z.string().min(1).max(300) }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    await conversaDoEscritorio(db, context.userId, data.conversaId);
    const row = await db.from('casos').select('id,owner_id,dados').eq('id', data.conversaId).maybeSingle();
    if (row.error || !row.data) throw new Error('Conversa indisponível para esta conta.');
    const m = (row.data.dados as unknown as Conversa).mensagens?.find(x => x.id === data.mensagemId);
    const motivo = motivoNaoBuscaAudioEscritorio(m);
    if (motivo || !m?.idExterno) throw new Error(motivo ?? 'Sem o registro do WhatsApp para buscar o áudio.');
    const contato = await db.from('atendimento_contatos_teste').select('contato_externo').eq('conversa_id', data.conversaId).eq('canal', 'ultramsg').limit(1).maybeSingle();
    if (contato.error || !contato.data) throw new Error('Contato da conversa indisponível. Nada foi alterado.');
    const auditar = (resumo: string, status: 'sucesso' | 'erro') => db.rpc('registrar_audit_log', { p_ator: 'equipe', p_perfil: 'equipe', p_acao: 'anexoRecebido', p_resumo: resumo, p_status: status }).then(() => undefined, () => undefined);

    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { buscarEGuardarAudioCelular, credenciaisUltramsg } = await import('./audio-celular.server');
    const { atualizarConversa } = await import('./ana.server');
    const r = await buscarEGuardarAudioCelular(supabaseAdmin, { caso: { id: row.data.id, owner_id: row.data.owner_id }, idExterno: m.idExterno, contato: contato.data.contato_externo, cred: credenciaisUltramsg() });
    // Leitura do chat que falhou (rede, credenciais): passageira; a mensagem fica como estava.
    if (r.situacao === 'falha' && r.leitura) {
      await auditar('Nova busca do áudio do escritório: leitura do WhatsApp falhou', 'erro');
      throw new Error(r.leitura);
    }
    await atualizarConversa(supabaseAdmin, row.data.id, c => aplicarAudioCelular(c, m.id, r));
    if (r.situacao === 'nao_audio') {
      await auditar('Nova busca do áudio do escritório: a mensagem não é áudio', 'erro');
      throw new Error(m.tipo === 'audio'
        ? 'O WhatsApp não devolveu um áudio nesta mensagem. Ouça no celular do escritório.'
        : `Esta mensagem não é um áudio (${rotuloTipoWhatsApp(r.tipoWhatsApp)}). Ela continua só no celular do escritório.`);
    }
    if (r.situacao === 'falha') {
      await auditar(`Nova busca do áudio do escritório: ${r.erro}`, 'erro');
      // Anexo antigo de tipo desconhecido: não dá para afirmar que era áudio.
      throw new Error(m.tipo === 'audio' ? textoErroAudioEscritorio(r.erro, r.final) : `Não foi possível buscar esta mensagem (${r.erro}). Se era um áudio, ouça no celular do escritório.`);
    }
    await auditar('Áudio enviado pelo celular do escritório guardado na nova busca', 'sucesso');
    return { ok: true as const, duracaoSeg: r.duracaoSeg };
  });
