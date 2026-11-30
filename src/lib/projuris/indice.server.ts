// Índice dos telefones do ProJuris, só no servidor: fica na memória da instância por 30 minutos e guarda apenas
// código, nome e telefones (com a marca de principal). Nunca vai ao navegador nem a logs.
// A identificação de sempre (`identificarClienteProjuris`) usa só os telefones principais; a da consulta processual
// (`identificarClienteProjurisEstrito`, 30/11/2026) também confere os secundários para achar número compartilhado.
import { criarConsultasProjuris } from './consultas.server';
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

/** Identificação pelo telefone principal (único, nenhum ou duplicado), com o índice em cache. */
export async function identificarClienteProjuris(telefone: string, consultas?: Consultas): Promise<Identificacao> {
  return identificarPorTelefone(telefone, somentePrincipais(await indice(Date.now(), consultas)));
}

/** Identificação estrita da consulta processual: principal de uma só pessoa e em nenhum outro cadastro. */
export async function identificarClienteProjurisEstrito(telefone: string, consultas?: Consultas): Promise<IdentificacaoEstrita> {
  return identificarEstrito(telefone, await indice(Date.now(), consultas));
}

/** Para testes e para forçar nova leitura depois de um cadastro ou atualização de telefone. */
export function limparIndiceProjuris() { cache = undefined; }
