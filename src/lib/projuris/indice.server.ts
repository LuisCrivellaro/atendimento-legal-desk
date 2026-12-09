// Índice dos telefones do ProJuris, só no servidor: fica na memória da instância por 30 minutos e guarda apenas
// código, nome e telefones (com a marca de principal). Nunca vai ao navegador nem a logs.
// A identificação de sempre (`identificarClienteProjuris`) usa só os telefones principais; a da consulta processual
// (`identificarClienteProjurisEstrito`, 30/11/2026) também confere os secundários para achar número compartilhado.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { criarConsultasProjuris } from './consultas.server';
import { lerIndiceGravado, VALIDADE_INDICE_GRAVADO_MS } from './indice-persistido.server';
import { turnoNoModoAnterior } from '../atendimento/turno-tempo';
import { identificarEstrito, identificarPorTelefone, type Identificacao, type IdentificacaoEstrita, type PessoaComTelefones } from './identificacao';

const VALIDADE_MS = 30 * 60000;
const POR_PAGINA = 100;
const MAX_PAGINAS = 200;

type Consultas = Pick<ReturnType<typeof criarConsultasProjuris>, 'pessoasCompletas'>;

let cache: { pessoas: PessoaComTelefones[]; ate: number } | undefined;
let carregando: Promise<PessoaComTelefones[]> | undefined;

/** Lê todas as páginas de pessoas, com todos os telefones. Leitura incompleta nunca vira índice. */
export async function carregarPessoasProjuris(consultas: Consultas = criarConsultasProjuris()): Promise<PessoaComTelefones[]> {
  const pessoas: PessoaComTelefones[] = [];
  let lidos = 0;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const { pessoas: lote, total } = await consultas.pessoasCompletas(pagina, POR_PAGINA);
    lidos += lote.length;
    for (const p of lote) if (p.telefones.length) pessoas.push({ codigo: p.codigo, nome: p.nome, telefones: p.telefones });
    if (!lote.length || lote.length < POR_PAGINA) {
      if (lidos < total) throw new Error('Índice de identidade incompleto; divulgação bloqueada.');
      return [...new Map(pessoas.map(p => [p.codigo, p])).values()];
    }
    if (total > lote.length && lidos >= total) return [...new Map(pessoas.map(p => [p.codigo, p])).values()];
  }
  throw new Error('Índice de identidade incompleto; divulgação bloqueada.');
}

/** Só quem tem telefone principal, e só os principais (índice de sempre). */
function somentePrincipais(pessoas: PessoaComTelefones[]): PessoaComTelefones[] {
  return pessoas.flatMap(p => {
    const principais = p.telefones.filter(t => t.principal);
    return principais.length ? [{ codigo: p.codigo, nome: p.nome, telefones: principais }] : [];
  });
}

/** Lê todas as páginas de pessoas e mantém só quem tem telefone principal. */
export async function carregarIndiceProjuris(consultas: Consultas = criarConsultasProjuris()): Promise<PessoaComTelefones[]> {
  return somentePrincipais(await carregarPessoasProjuris(consultas));
}

async function indice(agora: number, consultas?: Consultas): Promise<PessoaComTelefones[]> {
  if (cache && agora < cache.ate) return cache.pessoas;
  carregando ??= carregarPessoasProjuris(consultas).then(p => { cache = { pessoas: p, ate: Date.now() + VALIDADE_MS }; return p; }).finally(() => { carregando = undefined; });
  return carregando;
}

// Versão gravada pelo monitor (A31), guardada também na memória da instância por 5 min para não reler o banco a cada
// mensagem. Fica separada do `cache` acima: a identificação estrita da consulta processual continua só com a leitura
// ao vivo dos últimos 30 min (`indiceCompletoEmCache`).
let gravadoMem: { pessoas: PessoaComTelefones[]; em: number; relerApos: number } | undefined;
const RELER_GRAVADO_MS = 5 * 60000;

async function indiceGravado(db: SupabaseClient<Database>, agora: number): Promise<PessoaComTelefones[] | undefined> {
  if (gravadoMem && agora < gravadoMem.relerApos && agora - gravadoMem.em <= VALIDADE_INDICE_GRAVADO_MS) return gravadoMem.pessoas;
  const g = await lerIndiceGravado(db, agora).catch(() => undefined);
  if (!g) return undefined;
  gravadoMem = { pessoas: g.pessoas, em: Date.parse(g.em), relerApos: agora + RELER_GRAVADO_MS };
  return g.pessoas;
}

function comPrazo<T>(p: Promise<T>, prazoMs: number): Promise<T> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rej) => { relogio = setTimeout(() => rej(Object.assign(new Error('Índice de telefones demorou demais.'), { tipo: 'tempo' })), prazoMs); });
  return Promise.race([p, prazo]).finally(() => { if (relogio) clearTimeout(relogio); });
}

/**
 * Identificação pelo telefone principal (único, nenhum ou duplicado). Ordem (A31, 09/12/2026): leitura ao vivo dos
 * últimos 30 min na memória; versão gravada pelo monitor (com `db`, até 2 h); leitura ao vivo de todas as pessoas, como
 * antes, com `prazoLeituraMs` quando dado (passou do prazo = falha, e quem chama usa a reserva de sempre; a leitura
 * continua e serve às próximas mensagens). `ANNE_TURNO_MODO_ANTERIOR=1` volta ao modo anterior (só memória e leitura
 * sem prazo). O registro diz só a fonte e o tempo, nunca o telefone.
 */
export async function identificarClienteProjuris(telefone: string, consultas?: Consultas, opcoes: { db?: SupabaseClient<Database>; prazoLeituraMs?: number } = {}): Promise<Identificacao> {
  const t0 = Date.now();
  const anterior = turnoNoModoAnterior();
  let fonte: 'memoria' | 'gravado' | 'leitura' = 'memoria';
  try {
    let pessoas: PessoaComTelefones[] | undefined = cache && t0 < cache.ate ? cache.pessoas : undefined;
    if (!pessoas && opcoes.db && !anterior) { pessoas = await indiceGravado(opcoes.db, t0); if (pessoas) fonte = 'gravado'; }
    if (!pessoas) {
      fonte = 'leitura';
      const leitura = indice(t0, consultas);
      pessoas = opcoes.prazoLeituraMs && !anterior ? await comPrazo(leitura, opcoes.prazoLeituraMs) : await leitura;
    }
    if (opcoes.db) console.log(JSON.stringify({ evento: 'projuris_indice', fonte, ok: true, ms: Date.now() - t0 }));
    return identificarPorTelefone(telefone, somentePrincipais(pessoas));
  } catch (e) {
    if (opcoes.db) console.log(JSON.stringify({ evento: 'projuris_indice', fonte, ok: false, ms: Date.now() - t0 }));
    throw e;
  }
}

/** Identificação estrita da consulta processual: principal de uma só pessoa e em nenhum outro cadastro. */
export async function identificarClienteProjurisEstrito(telefone: string, consultas?: Consultas): Promise<IdentificacaoEstrita> {
  return identificarEstrito(telefone, await indice(Date.now(), consultas));
}

/** Índice completo (todos os telefones) só se já estiver em memória; nunca dispara a leitura pesada. */
export function indiceCompletoEmCache(agora = Date.now()): PessoaComTelefones[] | undefined {
  return cache && agora < cache.ate ? cache.pessoas : undefined;
}

// ---------- Índice leve (consulta processual, 01/12/2026) ----------
// A leitura completa de todas as pessoas (`pessoa.consultaCompleta`) não termina no tempo de uma mensagem em produção
// (em 30/11/2026 a consulta processual caiu em "falha" na identificação). A busca leve (`pessoa/consulta`, a mesma da
// sincronização de Clientes) traz o telefone principal de cada pessoa; leitura incompleta nunca vira índice.
type ConsultasLeves = Pick<ReturnType<typeof criarConsultasProjuris>, 'pessoasPrincipais'>;
let cacheLeve: { pessoas: PessoaComTelefones[]; ate: number } | undefined;
let carregandoLeve: Promise<PessoaComTelefones[]> | undefined;

export async function carregarTelefonesPrincipais(consultas: ConsultasLeves = criarConsultasProjuris()): Promise<PessoaComTelefones[]> {
  const todos = new Map<number, PessoaComTelefones>();
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const { pessoas: lote, total } = await consultas.pessoasPrincipais(pagina, POR_PAGINA);
    const antes = todos.size;
    for (const p of lote) todos.set(p.codigo, p);
    if (!lote.length || todos.size >= total) {
      if (todos.size < total) throw new Error('Índice de telefones incompleto; divulgação bloqueada.');
      return [...todos.values()];
    }
    if (todos.size === antes) throw new Error('Paginação de pessoas sem avanço; divulgação bloqueada.');
  }
  throw new Error('Índice de telefones incompleto; divulgação bloqueada.');
}

/** Índice leve em cache (30 min). Leitura em curso é compartilhada; falha nunca deixa cache parcial. */
export function indiceLeve(consultas?: ConsultasLeves): Promise<PessoaComTelefones[]> {
  if (cacheLeve && Date.now() < cacheLeve.ate) return Promise.resolve(cacheLeve.pessoas);
  carregandoLeve ??= carregarTelefonesPrincipais(consultas).then(p => { cacheLeve = { pessoas: p, ate: Date.now() + VALIDADE_MS }; return p; }).finally(() => { carregandoLeve = undefined; });
  return carregandoLeve;
}

export function indiceLeveEmCache(agora = Date.now()): PessoaComTelefones[] | undefined {
  return cacheLeve && agora < cacheLeve.ate ? cacheLeve.pessoas : undefined;
}

/** Espera o índice leve até `prazoMs`; passou do prazo = falha (a leitura continua e serve à próxima mensagem). */
export async function indiceLeveComPrazo(prazoMs: number, consultas?: ConsultasLeves): Promise<PessoaComTelefones[]> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rej) => { relogio = setTimeout(() => rej(Object.assign(new Error('Índice de telefones demorou demais.'), { tipo: 'tempo' })), prazoMs); });
  try { return await Promise.race([indiceLeve(consultas), prazo]); } finally { if (relogio) clearTimeout(relogio); }
}

/** Para testes e para forçar nova leitura depois de um cadastro ou atualização de telefone. */
export function limparIndiceProjuris() { cache = undefined; cacheLeve = undefined; gravadoMem = undefined; carregando = undefined; carregandoLeve = undefined; }
