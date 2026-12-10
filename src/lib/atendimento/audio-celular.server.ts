// Áudio mandado pelo celular do escritório (10/12/2026, docs/ATENDIMENTO_AUDIO_CELULAR_2026-12-10.md). Pedido da
// Dra.: "só consigo escutar dos clientes mas não os que eu mandei pelo celular". O eco `message_create` do celular era
// gravado só com o texto "[arquivo enviado pelo celular do escritório]", sem o tipo e sem o arquivo, então não havia o
// que tocar. Agora o áudio segue as regras do áudio do cliente: original no armazenamento privado do caso
// (`case-documents`, caminho de `nome-arquivo.ts`), tocado por URL assinada curta (audio.functions.ts), nunca no Drive,
// em Documentos ou na Anne. Nada de conteúdo, nome ou telefone vai para log.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { aplicarAudioCelular, tipoAudioWhatsApp, type ResultadoAudioCelular } from './audio';
import { guardarAudio } from './audio-recebido.server';
import { mensagemNoWhatsApp } from './midia-recebida.server';

type Db = SupabaseClient<Database>;
type Credenciais = { instancia: string; token: string };

export const credenciaisUltramsg = (env: Record<string, string | undefined> = process.env): Credenciais =>
  ({ instancia: env['ULTRAMSG_INSTANCE_ID']?.trim() ?? '', token: env['ULTRAMSG_TOKEN']?.trim() ?? '' });

/**
 * Acha o link do áudio e guarda o original. O link vem do próprio evento (`media`) quando o UltraMsg o manda; sem ele,
 * a mensagem é lida de novo no chat do contato pelo id exato, só entre as mensagens do escritório (`fromMe`), sem
 * enviar nada. Mensagem que o WhatsApp diz não ser áudio não é baixada.
 * `leitura`: a leitura do chat falhou (rede, credenciais); é passageira e não fica escrita na mensagem.
 */
export async function buscarEGuardarAudioCelular(admin: Db, p: { caso: { id: string; owner_id: string }; idExterno: string; contato: string; media?: string | undefined; cred: Credenciais; tentativas?: number; esperaMs?: number }): Promise<ResultadoAudioCelular & { leitura?: string }> {
  let url = p.media && /^https:\/\//.test(p.media) ? p.media : undefined;
  let tipoWhatsApp: string | undefined;
  if (!url) {
    let achada: Awaited<ReturnType<typeof mensagemNoWhatsApp>>;
    try {
      achada = await mensagemNoWhatsApp(p.idExterno, p.contato, p.cred, 'escritorio');
    } catch (e) {
      return { situacao: 'falha', erro: 'não foi possível ler a conversa no WhatsApp', final: false, leitura: e instanceof Error ? e.message : 'Não foi possível ler a conversa no WhatsApp.' };
    }
    if (!achada) return { situacao: 'falha', erro: 'o WhatsApp não devolveu mais esta mensagem', final: false };
    tipoWhatsApp = achada.tipo;
    if (tipoWhatsApp && !tipoAudioWhatsApp(tipoWhatsApp)) return { situacao: 'nao_audio', tipoWhatsApp };
    url = achada.url;
    if (!url) return { situacao: 'falha', erro: 'o WhatsApp não devolveu o arquivo do áudio', final: false, tipoWhatsApp };
  }
  const r = await guardarAudio(admin, url, p.caso, { ...(p.tentativas !== undefined ? { tentativas: p.tentativas } : {}), ...(p.esperaMs !== undefined ? { esperaMs: p.esperaMs } : {}), origem: 'audio-celular' });
  if ('path' in r) return { situacao: 'guardado', path: r.path, duracaoSeg: r.duracaoSeg, tipoWhatsApp };
  // Tipo desconhecido (anexo antigo) e bytes que não são áudio: era foto, documento ou vídeo.
  if (r.final && r.erro === 'o arquivo não é um áudio reconhecido' && !tipoWhatsApp && !p.media) return { situacao: 'nao_audio', tipoWhatsApp: 'desconhecido' };
  return { situacao: 'falha', erro: r.erro, final: r.final, tipoWhatsApp };
}

/**
 * Webhook (eco `message_create` de áudio mandado pelo celular): a mensagem já está gravada e a Anne já está pausada;
 * aqui o áudio é buscado, guardado e ligado à mensagem. Devolve o resultado para a auditoria.
 */
export async function guardarAudioCelularDaMensagem(admin: Db, conversaId: string, mensagemId: string, p: { idExterno: string; contato: string; media?: string | undefined; cred?: Credenciais }): Promise<ResultadoAudioCelular | undefined> {
  const caso = await admin.from('casos').select('id,owner_id').eq('id', conversaId).maybeSingle();
  if (caso.error || !caso.data) return undefined;
  const r = await buscarEGuardarAudioCelular(admin, { caso: caso.data, idExterno: p.idExterno, contato: p.contato, media: p.media, cred: p.cred ?? credenciaisUltramsg() });
  const { atualizarConversa } = await import('./ana.server');
  await atualizarConversa(admin, conversaId, c => aplicarAudioCelular(c, mensagemId, r)).catch(() => undefined);
  return r;
}
