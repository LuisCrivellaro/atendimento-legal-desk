// Índice dos telefones do ProJuris gravado no banco (A31, 09/12/2026). Só no servidor.
//
// Antes, todo turno da Anne com a memória da instância vazia lia todas as pessoas do ProJuris (até 200 páginas, cada
// uma com até 15 s e 3 tentativas, sem prazo total) para saber se o número é de cliente. Em produção essa leitura não
// terminava no tempo de uma mensagem (30/11/2026). Agora o monitor de 5 min monta o índice aos poucos (algumas páginas
// por ciclo, o progresso fica gravado) e grava a versão completa; o turno lê a versão gravada numa consulta ao banco.
//
// Mesmo conteúdo do índice em memória: código, nome e telefones (com a marca de principal). Fica em
// `ana_monitoramento`, que só o servidor lê (RLS ligada, sem política; acesso só do service_role). Nunca vai ao
// navegador nem a logs. Leitura incompleta nunca vira índice (mesma conferência de `carregarPessoasProjuris`).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { PessoaComTelefones } from './identificacao';
import type { criarConsultasProjuris } from './consultas.server';

type Db = SupabaseClient<Database>;
type Consultas = Pick<ReturnType<typeof criarConsultasProjuris>, 'pessoasCompletas'>;

export const ID_INDICE_TELEFONES = 'projuris-indice-telefones';
export const ID_MONTAGEM_INDICE = 'projuris-indice-telefones:montagem';
/** Idade máxima da versão gravada que o turno aceita; mais velha, o turno lê o ProJuris ao vivo, como antes. */
export const VALIDADE_INDICE_GRAVADO_MS = 2 * 3600000;
/** A partir desta idade o monitor começa a montar uma versão nova. */
export const RENOVAR_INDICE_APOS_MS = 30 * 60000;
/** Montagem parada há mais tempo que isto recomeça do zero (o cadastro pode ter mudado no meio). */
export const MONTAGEM_VENCIDA_MS = 2 * 3600000;
const POR_PAGINA = 100;
const MAX_PAGINAS = 200;
/** Prazo de cada página na montagem (uma tentativa; a próxima volta do monitor tenta a mesma página de novo). */
export const PRAZO_PAGINA_MONTAGEM_MS = 8000;

export interface IndiceGravado { versao: 1; em: string; total: number; pessoas: PessoaComTelefones[] }
export interface MontagemIndice { versao: 1; desde: string; proximaPagina: number; lidos: number; total: number; pessoas: PessoaComTelefones[] }

const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function pessoasValidas(v: unknown): PessoaComTelefones[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const ok = v.every(p => ehObjeto(p) && typeof p['codigo'] === 'number' && typeof p['nome'] === 'string' && Array.isArray(p['telefones']));
  return ok ? (v as PessoaComTelefones[]) : undefined;
}

export function lerIndiceGravadoDe(estado: unknown): IndiceGravado | undefined {
  if (!ehObjeto(estado) || estado['versao'] !== 1 || typeof estado['em'] !== 'string' || !Number.isFinite(Date.parse(estado['em'])) || typeof estado['total'] !== 'number') return undefined;
  const pessoas = pessoasValidas(estado['pessoas']);
  return pessoas ? { versao: 1, em: estado['em'], total: estado['total'], pessoas } : undefined;
}

export function lerMontagemDe(estado: unknown): MontagemIndice | undefined {
  if (!ehObjeto(estado) || estado['versao'] !== 1 || typeof estado['desde'] !== 'string' || !Number.isFinite(Date.parse(estado['desde']))) return undefined;
  const { proximaPagina, lidos, total } = estado;
  if (![proximaPagina, lidos, total].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)) return undefined;
  const pessoas = pessoasValidas(estado['pessoas']);
  return pessoas ? { versao: 1, desde: estado['desde'], proximaPagina: proximaPagina as number, lidos: lidos as number, total: total as number, pessoas } : undefined;
}

/** Versão gravada, se houver e estiver dentro da validade. Falha de leitura = sem versão (o turno lê ao vivo). */
export async function lerIndiceGravado(db: Db, agora = Date.now()): Promise<IndiceGravado | undefined> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_INDICE_TELEFONES).maybeSingle();
  if (r.error) return undefined;
  const g = lerIndiceGravadoDe(r.data?.estado);
  return g && agora - Date.parse(g.em) <= VALIDADE_INDICE_GRAVADO_MS ? g : undefined;
}

const unicos = (pessoas: PessoaComTelefones[]) => [...new Map(pessoas.map(p => [p.codigo, p])).values()];

export type PassoMontagem =
  | { situacao: 'completo'; indice: IndiceGravado; paginas: number }
  | { situacao: 'em_andamento'; montagem: MontagemIndice; paginas: number }
  | { situacao: 'recomecar'; motivo: string; paginas: number };

/**
 * Avança a montagem pelo tempo disponível, página a página, com a mesma conferência da leitura completa: só termina
 * quando a última página chega e o número lido bate com o total informado pelo ProJuris. Total que muda no meio da
 * montagem (cadastro novo ou apagado) recomeça do zero, porque a paginação pode ter andado.
 */
export async function avancarMontagem(atual: MontagemIndice | undefined, consultas: Consultas, o: { prazoMs: number; relogio?: (() => number) | undefined; agora?: Date | undefined }): Promise<PassoMontagem> {
  const relogio = o.relogio ?? Date.now;
  const inicio = relogio();
  const agoraIso = (o.agora ?? new Date()).toISOString();
  const m: MontagemIndice = atual ? { ...atual, pessoas: [...atual.pessoas] } : { versao: 1, desde: agoraIso, proximaPagina: 0, lidos: 0, total: 0, pessoas: [] };
  let paginas = 0;
  while (relogio() - inicio < o.prazoMs) {
    if (m.proximaPagina >= MAX_PAGINAS) return { situacao: 'recomecar', motivo: 'limite de páginas sem chegar ao fim', paginas };
    const { pessoas: lote, total } = await consultas.pessoasCompletas(m.proximaPagina, POR_PAGINA);
    paginas++;
    if (m.proximaPagina > 0 && total !== m.total) return { situacao: 'recomecar', motivo: 'o total de cadastros mudou durante a montagem', paginas };
    m.total = total;
    m.lidos += lote.length;
    for (const p of lote) if (p.telefones.length) m.pessoas.push({ codigo: p.codigo, nome: p.nome, telefones: p.telefones });
    m.proximaPagina++;
    if (!lote.length || lote.length < POR_PAGINA) {
      if (m.lidos < total) return { situacao: 'recomecar', motivo: 'leitura incompleta', paginas };
      return { situacao: 'completo', indice: { versao: 1, em: agoraIso, total, pessoas: unicos(m.pessoas) }, paginas };
    }
    if (total > lote.length && m.lidos >= total) return { situacao: 'completo', indice: { versao: 1, em: agoraIso, total, pessoas: unicos(m.pessoas) }, paginas };
  }
  return { situacao: 'em_andamento', montagem: m, paginas };
}

/**
 * Etapa do monitor de 5 min: com a versão gravada nova, nada a fazer (uma leitura pequena no banco); senão, continua
 * a montagem de onde parou. `limiteMs` é o tempo que o monitor dá à etapa: uma página só começa se couber inteira
 * nele, para o corte do monitor nunca perder o que foi lido na volta. Falha de página sobe como falha da etapa
 * (aparece no painel do monitor) e o progresso gravado antes continua valendo; o turno segue com a versão anterior
 * enquanto ela valer.
 */
export async function manterIndiceTelefones(db: Db, agora: Date, o: { limiteMs: number; consultas?: Consultas; relogio?: () => number }) {
  const t = agora.getTime();
  const prazoMs = o.limiteMs - PRAZO_PAGINA_MONTAGEM_MS - 1000;
  if (prazoMs <= 0) return { situacao: 'sem_tempo_no_ciclo' };
  const gravado = await db.from('ana_monitoramento').select('em:estado->>em').eq('id', ID_INDICE_TELEFONES).maybeSingle();
  if (gravado.error) throw new Error('Índice de telefones indisponível no banco.');
  const em = Date.parse(String((gravado.data as { em?: unknown } | null)?.em ?? ''));
  const idadeMin = Number.isFinite(em) ? Math.round((t - em) / 60000) : undefined;
  const lida = await db.from('ana_monitoramento').select('estado').eq('id', ID_MONTAGEM_INDICE).maybeSingle();
  if (lida.error) throw new Error('Montagem do índice de telefones indisponível.');
  let montagem = lerMontagemDe(lida.data?.estado);
  if (!montagem && idadeMin !== undefined && t - em < RENOVAR_INDICE_APOS_MS) return { situacao: 'em_dia', idadeMin };
  if (montagem && t - Date.parse(montagem.desde) > MONTAGEM_VENCIDA_MS) montagem = undefined;
  const consultas = o.consultas ?? await (async () => {
    const [{ criarConsultasProjuris }, { projuris }] = await Promise.all([import('./consultas.server'), import('./cliente.server')]);
    const chamar = ((id, c = {}) => projuris.chamar(id, { ...c, timeoutMs: PRAZO_PAGINA_MONTAGEM_MS, tentativas: 1 })) as typeof projuris.chamar;
    return criarConsultasProjuris({ chamar });
  })();
  const gravarMontagem = async (m: MontagemIndice) => {
    const w = await db.from('ana_monitoramento').upsert({ id: ID_MONTAGEM_INDICE, estado: m as unknown as Json, verificado_em: agora.toISOString() });
    if (w.error) throw new Error('Progresso do índice de telefones não foi gravado.');
  };
  let passo: PassoMontagem;
  try {
    passo = await avancarMontagem(montagem, consultas, { prazoMs, relogio: o.relogio, agora });
  } catch (e) {
    // Página que falhou: o que já foi lido nesta volta se perde, mas o progresso gravado antes continua valendo.
    const tipo = (e as { tipo?: unknown })?.tipo;
    if (tipo === 'configuracao') return { situacao: 'projuris_nao_configurado' };
    throw new Error('Leitura de uma página de pessoas do ProJuris falhou; continua no próximo ciclo.');
  }
  if (passo.situacao === 'em_andamento') {
    await gravarMontagem(passo.montagem);
    return { situacao: 'montando', paginas: passo.paginas, lidas: passo.montagem.proximaPagina, total: passo.montagem.total, ...(idadeMin !== undefined ? { idadeMin } : {}) };
  }
  if (passo.situacao === 'recomecar') {
    await db.from('ana_monitoramento').delete().eq('id', ID_MONTAGEM_INDICE);
    return { situacao: 'recomecando', motivo: passo.motivo, paginas: passo.paginas };
  }
  const w = await db.from('ana_monitoramento').upsert({ id: ID_INDICE_TELEFONES, estado: passo.indice as unknown as Json, verificado_em: agora.toISOString() });
  if (w.error) throw new Error('Índice de telefones não foi gravado.');
  await db.from('ana_monitoramento').delete().eq('id', ID_MONTAGEM_INDICE);
  return { situacao: 'gravado', paginas: passo.paginas, cadastros: passo.indice.pessoas.length };
}
