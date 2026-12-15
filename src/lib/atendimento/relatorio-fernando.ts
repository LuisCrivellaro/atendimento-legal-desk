import type { Conversa } from '../mock-data';
import { classificarMensagemComercial } from './filtro-comercial';
import { encaminhamentoPendente, mensagensDaSolicitacao, type EncaminhamentoAdvogado } from './encaminhamento-advogado';
import { chaveContatoConversa } from './nomes-contatos';
import { clienteEncerrou, mensagemDePedido } from './pedido-cliente';
import { avaliarParaRelatorio, diasCorridos, type EntradaAvaliacao, type MotivoForaRelatorio } from './relatorio-elegibilidade';

/**
 * Relatório de pendências ao Fernando (09h e 16h). Puro e determinístico, sem IA. Refeito em 15/12/2026
 * (`docs/RELATORIO_FERNANDO_2026-12-15.md`):
 * - quem entra é decidido em `relatorio-elegibilidade.ts`, pela conversa lida na hora do envio;
 * - o nome é o de exibição do MANAGER ADV (`nomeExibicaoContato`): salvo na agenda do WhatsApp do escritório ou número;
 * - um item por cliente, do maior para o menor tempo de espera, sem limite de quantidade;
 * - texto só no modelo aprovado, sem link, rodapé nem instrução; se passar do tamanho de uma mensagem do WhatsApp,
 *   sai em partes numeradas, com todos os clientes.
 * A fila do advogado na tela do Atendimento (`pendenteParaAdvogado`) tem a regra dela e não mudou: mostra também as
 * pendências antigas e as que precisam de conferência.
 */

// ---------- Fila do advogado na tela do Atendimento ----------
export type ExclusaoPendencia = 'sem_pedido' | 'comercial' | 'encerrada_pelo_cliente';
export type AnalisePendencia = { incluir: true } | { incluir: false; exclusao: ExclusaoPendencia };

/**
 * A pendência aberta precisa mesmo de retorno? Lê todas as mensagens do cliente da solicitação:
 * - propaganda, bot ou mensagem já marcada pelo filtro comercial: fora;
 * - nenhuma mensagem com pedido (só saudação, agradecimento, encerramento, "ok", emoji, conversa pessoal, arquivo sem
 *   texto): fora;
 * - o cliente disse depois do último pedido que resolveu ou que não precisa mais: fora;
 * - agradecimento depois de um pedido sem resposta não encerra nada: continua.
 */
export function analisarPendencia(e: EncaminhamentoAdvogado, c: Conversa, canal = 'ultramsg'): AnalisePendencia {
  const doCliente = mensagensDaSolicitacao(e, c, canal).filter(m => m.de === 'cliente' && !m.apagadaParaTodos);
  const comercial = (texto: string, marcada?: string) => marcada === 'comercial' || marcada === 'duvida'
    || (() => { const r = classificarMensagemComercial(texto, { contatoConhecido: false }); return r.resultado === 'comercial' && !r.sinaisCliente.length; })();
  const uteis = doCliente.filter(m => !comercial(m.texto ?? '', m.filtroComercial?.resultado));
  const pedidos = uteis.filter(m => m.tipo === 'audio' || mensagemDePedido(m.texto ?? ''));
  if (!pedidos.length) return { incluir: false, exclusao: doCliente.length && !uteis.length ? 'comercial' : 'sem_pedido' };
  const posterior = uteis.slice(uteis.indexOf(pedidos.at(-1)!) + 1);
  return posterior.some(m => clienteEncerrou(m.texto ?? '')) ? { incluir: false, exclusao: 'encerrada_pelo_cliente' } : { incluir: true };
}

/** Pendência aberta que aparece na fila do advogado do Atendimento. */
export function pendenteParaAdvogado(c: Conversa, agora = new Date(), canal = 'ultramsg'): EncaminhamentoAdvogado | undefined {
  const e = encaminhamentoPendente(c, canal, agora);
  return e && analisarPendencia(e, c, canal).incluir ? e : undefined;
}

// ---------- Lista do relatório ----------
/** Conversa lida agora, com o nome de exibição e a relação com o escritório já resolvidos por quem chama. */
export interface ConversaRelatorio extends Pick<EntradaAvaliacao, 'situacao' | 'salvoComoCliente'> {
  id: string;
  conversa: Conversa;
  /** `nomeExibicaoContato` com a agenda do WhatsApp do escritório. */
  nome: string;
}
export interface PendenciaFernando {
  /** Conversa mais recente do cliente. */
  conversaId: string;
  /** Todas as conversas do mesmo número (um cliente aparece uma vez só). */
  conversas: string[];
  nome: string;
  descricao: string;
  /** Mensagem que abriu a pendência mais antiga ainda dentro do prazo. */
  desde: string;
  dias: number;
}
export interface ForaDoRelatorio { conversaId: string; nome: string; motivo: MotivoForaRelatorio; desde?: string | undefined }

const ultimaData = (c: Conversa) => Math.max(0, ...(c.mensagens ?? []).map(m => Date.parse(m.dataHora ?? '')).filter(Number.isFinite));

/**
 * Conversas do mesmo número viram uma só, lida em ordem: a resposta dada numa delas vale para o cliente. Só o número
 * completo junta conversas, nunca o nome: dois clientes com o mesmo nome são duas linhas.
 */
function porCliente(conversas: ConversaRelatorio[]): ConversaRelatorio[][] {
  const grupos = new Map<string, ConversaRelatorio[]>();
  for (const x of conversas) {
    const chave = chaveContatoConversa(x.conversa) || `conversa:${x.id}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), x]);
  }
  return [...grupos.values()].map(g => g.length > 1 ? [...g].sort((a, b) => ultimaData(b.conversa) - ultimaData(a.conversa)) : g);
}
function juntar(grupo: ConversaRelatorio[]): ConversaRelatorio {
  const principal = grupo[0]!;
  if (grupo.length === 1) return principal;
  const unicas = <T extends { id: string }>(listas: (T[] | undefined)[]) => [...new Map(listas.flatMap(l => l ?? []).map(x => [x.id, x] as const)).values()];
  return {
    ...principal,
    situacao: grupo.find(x => x.situacao === 'ativo')?.situacao ?? principal.situacao,
    salvoComoCliente: grupo.some(x => x.salvoComoCliente),
    conversa: {
      ...principal.conversa,
      mensagens: unicas(grupo.map(x => x.conversa.mensagens)),
      encaminhamentos: unicas(grupo.map(x => x.conversa.encaminhamentos)).sort((a, b) => Date.parse(a.criadoEm) - Date.parse(b.criadoEm)),
    },
  };
}

/** Avalia as conversas agora: quem entra (maior espera primeiro) e quem fica de fora, com o motivo. */
export function pendenciasFernando(conversas: ConversaRelatorio[], agora = new Date(), canal = 'ultramsg'): { itens: PendenciaFernando[]; fora: ForaDoRelatorio[] } {
  const itens: PendenciaFernando[] = [];
  const fora: ForaDoRelatorio[] = [];
  for (const grupo of porCliente(conversas)) {
    const x = juntar(grupo);
    const a = avaliarParaRelatorio(x.conversa, { agora, situacao: x.situacao, salvoComoCliente: x.salvoComoCliente, canal });
    if (a.incluir) itens.push({ conversaId: x.id, conversas: grupo.map(g => g.id), nome: x.nome, descricao: a.descricao, desde: a.desde, dias: diasCorridos(a.desde, agora) });
    else fora.push({ conversaId: x.id, nome: x.nome, motivo: a.motivo, desde: a.desde });
  }
  return { itens: itens.sort((a, b) => Date.parse(a.desde) - Date.parse(b.desde) || a.nome.localeCompare(b.nome, 'pt-BR')), fora };
}

// ---------- Texto ----------
export const TEXTO_SEM_PENDENCIAS = '✅ Nenhum cliente aguardando retorno dentro do período de acompanhamento.';
/** O UltraMsg aceita até 4.096 caracteres por mensagem; a folga cobre emojis e o aviso de teste. */
export const LIMITE_CARACTERES_PARTE = 3500;

/** "09:00" → "09h"; "16:30" → "16h30". */
export function rotuloHorario(horario: string): string {
  const [h, m] = horario.split(':');
  return `${(h ?? '').padStart(2, '0')}h${m && m !== '00' ? m : ''}`;
}
/** "Fernando" → "Dr. Fernando". Outro nome da configuração sai como a equipe escreveu (o tratamento não é inventado). */
export function tratamentoResponsavel(nome: string): string {
  const n = nome.trim();
  return /^fernando\b/i.test(n) ? `Dr. ${n}` : n;
}
/** "Hoje", "1 dia", "5 dias". */
export const tempoEspera = (dias: number) => dias <= 0 ? 'Hoje' : `${dias} ${dias === 1 ? 'dia' : 'dias'}`;

const FAIXAS: { titulo: string; de: (dias: number) => boolean }[] = [
  { titulo: '🔴 Aguardando há 4 ou 5 dias', de: d => d >= 4 },
  { titulo: '🟡 Aguardando há 2 ou 3 dias', de: d => d === 2 || d === 3 },
  // O modelo não dizia onde fica a pendência de 1 dia: junto com as de hoje.
  { titulo: '🟢 Pendências recentes', de: d => d <= 1 },
];
const linhas = (itens: PendenciaFernando[]) => FAIXAS.flatMap(f => {
  const da = itens.filter(i => f.de(i.dias));
  return da.length ? [f.titulo, ...da.map(i => `• ${i.nome} — ${i.descricao} | ${tempoEspera(i.dias)}`)] : [];
});

export interface OpcoesTextoFernando {
  horario: string;
  responsavel: string;
  limite?: number | undefined;
  /** Continuação de um relatório que parou no meio: partes já aceitas, total de partes anunciado e de clientes. */
  retomada?: { aceitas: number; totalPartes: number } | undefined;
}
export interface ParteTexto {
  texto: string;
  /** Começo da mensagem (título e número da parte, sem dado de cliente), para conferir no UltraMsg. */
  inicio: string;
  conversas: string[];
}

/**
 * Texto do relatório, no modelo aprovado. Uma mensagem; acima do limite, partes numeradas com todos os clientes (nunca
 * "+ N na lista completa"). O total é sempre a quantidade de clientes listados.
 */
export function textoRelatorioFernando(itens: PendenciaFernando[], o: OpcoesTextoFernando): { total: number; partes: ParteTexto[] } {
  const titulo = `📋 PENDÊNCIAS — CS LAWYERS | ${rotuloHorario(o.horario)}`;
  const total = itens.length;
  if (!total) { const texto = `${titulo}\n${TEXTO_SEM_PENDENCIAS}`; return { total, partes: [{ texto, inicio: titulo, conversas: [] }] }; }
  const limite = o.limite ?? LIMITE_CARACTERES_PARTE;
  const aceitas = o.retomada?.aceitas ?? 0;
  const comeco = (n: number, de: number) => de > 1 ? `${titulo}\nParte ${n}/${de}` : titulo;
  const cabecalho = (n: number, de: number) => [
    comeco(n, de),
    ...(n === 1 ? [`👨‍⚖️ Responsável: ${tratamentoResponsavel(o.responsavel)}`, `Total: ${total} ${total === 1 ? 'cliente aguardando' : 'clientes aguardando'} retorno.`] : []),
  ].join('\n');
  const grupos: PendenciaFernando[][] = [[]];
  for (const i of itens) {
    const atual = grupos.at(-1)!;
    // Medida com o cabeçalho da primeira parte e numeração de dois dígitos: nenhuma parte passa do limite.
    if (atual.length && `${cabecalho(1, 99)}\n${linhas([...atual, i]).join('\n')}`.length > limite) grupos.push([i]); else atual.push(i);
  }
  // Retomada: mantém o número de partes já anunciado ao Fernando, dividindo o que falta.
  const faltam = (o.retomada?.totalPartes ?? 0) - aceitas;
  while (grupos.length < faltam && grupos.some(g => g.length > 1)) {
    const maior = grupos.reduce((a, b) => b.length > a.length ? b : a);
    grupos.splice(grupos.indexOf(maior), 1, maior.slice(0, Math.ceil(maior.length / 2)), maior.slice(Math.ceil(maior.length / 2)));
  }
  const de = aceitas + grupos.length;
  return { total, partes: grupos.map((g, k) => ({ texto: `${cabecalho(aceitas + k + 1, de)}\n${linhas(g).join('\n')}`, inicio: comeco(aceitas + k + 1, de), conversas: g.flatMap(i => i.conversas) })) };
}
