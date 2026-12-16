// Arquivo do cliente que ficou sem o original guardado (14/12/2026, docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md). Pedido
// da Dra.: a foto do cliente aparecia como "Pré-visualização indisponível", sem prévia, sem baixar e sem "Tentar de
// novo". A chegada grava a mensagem antes de baixar o arquivo; quando a segunda gravação não acontecia (várias fotos
// juntas disputando a mesma conversa, chamada cortada, aviso sem o link), a mensagem ficava só com a marcação
// "[imagem recebido pelo WhatsApp]". Aqui o arquivo é buscado de novo no chat do próprio contato pelo id exato da
// mensagem (só leitura no UltraMsg; nada é enviado), guardado e ligado à mensagem: pelo monitor de 5 min, pela conversa
// aberta e pelo botão da equipe. Nada de nome de arquivo, conteúdo ou telefone vai para log ou auditoria.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa, Mensagem } from '../mock-data';
import { aplicarArquivoCliente, buscaAutomaticaPendente, JANELA_BUSCA_ARQUIVO_MS, marcarArquivosPendentes, nomeProvisorio, type ResultadoArquivoCliente } from './arquivo-conversa';
import { analisavel } from './arquivos-drive';
import { credenciaisUltramsg } from './audio-celular.server';
import { guardarArquivoRecebido, lerMensagensDoChat, midiaDaMensagem, type MensagemChat, type MidiaDoChat } from './midia-recebida.server';

type Db = SupabaseClient<Database>;
type Credenciais = { instancia: string; token: string };
export type LerChatCliente = (contato: string) => Promise<readonly MensagemChat[]>;

/** Arquivo guardado, com o tipo e o tamanho (para decidir a identificação por IA). */
export type Guardado = Extract<ResultadoArquivoCliente, { situacao: 'guardado' }> & { bytes: number };

const pausa = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Grava o resultado na mensagem com até três rodadas do CAS da conversa, com pausa sorteada entre elas: várias fotos
 * chegando juntas gravam a mesma conversa ao mesmo tempo, e cinco tentativas seguidas às vezes não bastavam (era aí que
 * a foto ficava sem arquivo). Devolve false se não gravou; a marca do monitor, gravada na chegada, garante nova busca.
 */
export async function gravarArquivoNaMensagem(db: Db, conversaId: string, mensagemId: string, r: ResultadoArquivoCliente | 'adiar', agora = new Date(), o: { automatica?: boolean; evento?: string } = {}): Promise<boolean> {
  const { atualizarConversa } = await import('./ana.server');
  for (let rodada = 0; rodada < 3; rodada++) {
    if (rodada) await pausa(300 + Math.random() * 900);
    try {
      await atualizarConversa(db, conversaId, c => aplicarArquivoCliente(c, mensagemId, r, agora, o));
      return true;
    } catch { /* conflito ou banco indisponível: nova rodada */ }
  }
  console.log(JSON.stringify({ evento: 'arquivo_recebido', fase: 'resultado_nao_gravado', situacao: r === 'adiar' ? 'adiar' : r.situacao }));
  return false;
}

/** Baixa e guarda o arquivo que o WhatsApp devolveu para a mensagem (reaproveita o original já guardado no caso). */
export async function guardarMidiaDaMensagem(db: Db, caso: { id: string; owner_id: string }, m: Mensagem, midia: MidiaDoChat | undefined): Promise<Guardado | Extract<ResultadoArquivoCliente, { situacao: 'falha' }>> {
  if (!midia) return { situacao: 'falha', erro: 'o WhatsApp não devolveu mais esta mensagem' };
  if (!midia.url) return { situacao: 'falha', erro: 'o WhatsApp não mandou o link do arquivo', nome: midia.nome };
  const tipo = m.tipo === 'imagem' ? 'imagem' : m.tipo === 'video' ? 'video' : 'arquivo';
  const nomeAnterior = m.arquivo && !nomeProvisorio(m.arquivo) ? m.arquivo : undefined;
  const salvo = await guardarArquivoRecebido(db as unknown as Parameters<typeof guardarArquivoRecebido>[0], midia.url, midia.nome ?? nomeAnterior, tipo, caso, { reaproveitar: true });
  if ('erro' in salvo) return { situacao: 'falha', erro: salvo.erro, final: salvo.final, nome: midia.nome };
  return { situacao: 'guardado', nome: salvo.nome, path: salvo.path, mime: salvo.mime, bytes: salvo.bytes };
}

/**
 * Depois de guardar: cópia ao Drive (pasta já existente) e identificação por IA (PDF e imagem comum, fora figurinha),
 * como na chegada, enquanto houver tempo. O que não couber fica para a próxima volta do monitor do Drive e para a
 * identificação em Documentos.
 */
async function seguirGuardados(db: Db, caso: { id: string; owner_id: string }, guardados: { mensagemId: string; g: Guardado; figurinha: boolean }[], fim: number) {
  if (!guardados.length) return;
  if (fim - Date.now() > 4000) {
    try {
      const { sincronizarArquivosDrive } = await import('./arquivos-drive.server');
      await sincronizarArquivosDrive(db, caso.id, { prazoMs: Math.min(10000, fim - Date.now() - 2000), prepararPdfs: false });
    } catch { /* o monitor do Drive copia depois (a cópia ficou marcada na mensagem) */ }
  }
  for (const { mensagemId, g, figurinha } of guardados) {
    if (figurinha || !analisavel(g.mime, g.bytes) || fim - Date.now() < 8000) continue;
    try {
      const { analisarAnexoDoCaso } = await import('../documentos.server');
      await analisarAnexoDoCaso(db, caso.id, caso.owner_id, mensagemId);
    } catch { /* a identificação fica para Documentos */ }
  }
}

export interface ResultadoBuscaConversa {
  situacao: 'ok' | 'nada' | 'sem_contato' | 'leitura';
  guardados: number;
  falhas: number;
  /** Mensagens que ficaram para depois por falta de tempo. */
  restantes: number;
  motivo?: string | undefined;
}

/**
 * Busca, numa conversa, os arquivos do cliente que ainda podem ser buscados sozinhos (no máximo 3 vezes cada, com 5 min
 * entre as buscas): uma leitura do chat do contato e, para cada mensagem, o link pelo id exato. `janela`: só os que
 * chegaram nas últimas 72 h (monitor). Leitura do chat que falha não gasta tentativa: a busca só fica para depois.
 */
export async function buscarArquivosDaConversa(db: Db, conversaId: string, o: { origem: string; prazoMs?: number; agora?: Date; janela?: boolean; cred?: Credenciais; ler?: LerChatCliente; seguir?: boolean } = { origem: 'monitor' }): Promise<ResultadoBuscaConversa> {
  const inicio = Date.now();
  const fim = inicio + (o.prazoMs ?? 20000);
  const agora = o.agora ?? new Date();
  const row = await db.from('casos').select('id,owner_id,dados').eq('id', conversaId).maybeSingle();
  if (row.error || !row.data) throw new Error('Conversa indisponível.');
  const caso = { id: row.data.id, owner_id: row.data.owner_id };
  const c = row.data.dados as unknown as Conversa;
  const { atualizarConversa } = await import('./ana.server');
  const pendentes = (c.mensagens ?? []).filter(m => buscaAutomaticaPendente(m, agora.getTime(), o.janela ? JANELA_BUSCA_ARQUIVO_MS : undefined));
  if (!pendentes.length) {
    // Marca vencida sem nada a buscar (arquivo guardado por outro caminho, mensagem apagada): sai da fila do monitor.
    if (c.arquivosPendentes) await atualizarConversa(db, conversaId, x => marcarArquivosPendentes(x, agora)).catch(() => undefined);
    return { situacao: 'nada', guardados: 0, falhas: 0, restantes: 0 };
  }
  const contato = await db.from('atendimento_contatos_teste').select('contato_externo').eq('conversa_id', conversaId).eq('canal', 'ultramsg').limit(1).maybeSingle();
  if (contato.error) return { situacao: 'leitura', guardados: 0, falhas: 0, restantes: pendentes.length, motivo: 'Contatos indisponíveis.' };
  let chat: readonly MensagemChat[] | undefined;
  let motivoLeitura: string | undefined;
  if (contato.data?.contato_externo) {
    const numero = contato.data.contato_externo;
    try { chat = await (o.ler ?? ((n: string) => lerMensagensDoChat(n, o.cred ?? credenciaisUltramsg(), { timeoutMs: Math.max(2000, Math.min(15000, fim - Date.now() - 3000)) })))(numero); }
    catch (e) { motivoLeitura = e instanceof Error ? e.message : 'Leitura do chat falhou.'; }
  }
  if (!chat) {
    // Sem contato ligado à conversa a busca não tem como acontecer: conta a tentativa, para a marca acabar sozinha.
    const semContato = !contato.data?.contato_externo;
    const r: ResultadoArquivoCliente | 'adiar' = semContato ? { situacao: 'falha', erro: 'conversa sem o contato do WhatsApp para buscar o arquivo' } : 'adiar';
    await atualizarConversa(db, conversaId, x => pendentes.reduce((y, m) => aplicarArquivoCliente(y, m.id, r, agora, { automatica: true }), x)).catch(() => undefined);
    return { situacao: semContato ? 'sem_contato' : 'leitura', guardados: 0, falhas: 0, restantes: pendentes.length, motivo: motivoLeitura };
  }
  const guardados: { mensagemId: string; g: Guardado; figurinha: boolean }[] = [];
  let falhas = 0, restantes = 0;
  for (const m of pendentes) {
    if (fim - Date.now() < 3000) { restantes++; continue; }
    const r = await guardarMidiaDaMensagem(db, caso, m, midiaDaMensagem(chat, m.idExterno ?? '', 'cliente'));
    const gravou = await gravarArquivoNaMensagem(db, conversaId, m.id, r, agora, { automatica: true, ...(r.situacao === 'guardado' ? { evento: `Arquivo do cliente buscado no WhatsApp e guardado (${o.origem}): ${r.nome}` } : {}) });
    if (r.situacao === 'guardado' && gravou) guardados.push({ mensagemId: m.id, g: r, figurinha: !!m.figurinha || m.tipoWhatsApp === 'sticker' });
    else falhas++;
  }
  if (guardados.length || falhas) {
    await db.rpc('registrar_audit_log', { p_ator: 'canal', p_perfil: 'whatsapp', p_acao: 'anexoRecebido', p_resumo: `Busca de arquivo do cliente no WhatsApp (${o.origem}): ${guardados.length} guardado(s)${falhas ? `, ${falhas} sem sucesso` : ''}`, p_status: falhas ? 'erro' : 'sucesso' }).then(() => undefined, () => undefined);
    console.log(JSON.stringify({ evento: 'arquivo_recebido', fase: 'busca', origem: o.origem, guardados: guardados.length, falhas, restantes }));
  }
  if (o.seguir !== false) await seguirGuardados(db, caso, guardados, fim);
  return { situacao: 'ok', guardados: guardados.length, falhas, restantes };
}

/**
 * Etapa do monitor de 5 min: conversas com a marca de arquivo pendente vencida (filtro no banco, poucas por ciclo),
 * da mais antiga para a mais nova, até o limite de tempo.
 */
export async function buscarArquivosPendentes(db: Db, agora = new Date(), o: { limiteMs?: number; porCiclo?: number; cred?: Credenciais; ler?: LerChatCliente } = {}) {
  const fim = Date.now() + Math.max(3000, (o.limiteMs ?? 15000) - 1500);
  // A busca só vale para mensagens das últimas 72 h: a data limita as linhas antes de o banco abrir o JSON da conversa.
  const r = await db.from('casos').select('id').gte('updated_at', new Date(agora.getTime() - JANELA_BUSCA_ARQUIVO_MS - 24 * 3600000).toISOString()).lte('dados->arquivosPendentes->>proxima', agora.toISOString()).order('updated_at', { ascending: true }).limit(o.porCiclo ?? 5);
  if (r.error) throw new Error('Conversas com arquivo do cliente a buscar indisponíveis.');
  const ids = (r.data ?? []).map(x => x.id);
  let conversas = 0, guardados = 0, falhas = 0, restantes = 0, leituras = 0;
  for (const id of ids) {
    const sobra = fim - Date.now();
    if (sobra < 4000) break;
    try {
      const x = await buscarArquivosDaConversa(db, id, { origem: 'monitor', prazoMs: sobra, agora, janela: true, ...(o.cred ? { cred: o.cred } : {}), ...(o.ler ? { ler: o.ler } : {}) });
      conversas++; guardados += x.guardados; falhas += x.falhas; restantes += x.restantes;
      if (x.situacao === 'leitura') leituras++;
    } catch { falhas++; }
  }
  // Nenhuma leitura do WhatsApp deu certo: a etapa aparece com falha no painel de Automações (a marca continua).
  if (leituras && leituras === conversas && !guardados) throw new Error('Leitura dos chats do WhatsApp indisponível; a busca dos arquivos continua no próximo ciclo.');
  return { conversas, guardados, falhas, restantes, aguardando: ids.length - conversas };
}
