/**
 * Comunicado de segurança (golpe pelo WhatsApp), pedido em 02/12/2026: uma mensagem, enviada UMA vez a cada contato
 * do WhatsApp oficial do escritório. Módulo puro: texto, reconhecimento do texto, montagem da lista, janela de
 * horário, ritmo e o avanço da campanha. A gravação e o envio ficam em `comunicado.server.ts`.
 *
 * Garantias:
 * - nunca duas vezes para o mesmo contato: cada envio é reservado antes numa linha própria de `ana_monitoramento`
 *   (`comunicado-envio:<campanha>:<chave do telefone>`, chave primária); quem já tem linha nunca recebe de novo;
 * - quem já recebeu o comunicado por outro caminho (enviado à mão pelo celular) é reconhecido no histórico da conversa
 *   no UltraMsg antes do envio e fica de fora;
 * - envio sem resposta do provedor (pode ter saído) nunca é repetido às cegas: só depois de conferir o histórico;
 * - a campanha é uma só: depois de iniciada não volta a ser montada nem reiniciada.
 */
import { chaveTelefone } from '../telefone';

export const ID_CAMPANHA = 'golpe-2026-12';
export const ID_LINHA_CAMPANHA = `comunicado:${ID_CAMPANHA}`;
export const PREFIXO_ENVIO = `comunicado-envio:${ID_CAMPANHA}:`;
export const AUTOR_COMUNICADO = 'Comunicado do escritório';
export const CHAVE_AUTOMACAO_COMUNICADO = `comunicado:${ID_CAMPANHA}`;

/**
 * Texto aprovado (enviado pela equipe em 02/12/2026). Única adaptação: o negrito do WhatsApp usa um asterisco
 * (`*texto*`); com dois, o cliente veria os asteriscos.
 */
export const TEXTO_COMUNICADO = [
  '⚠️ *COMUNICADO IMPORTANTE*',
  '',
  'Olá! Tudo bem? 😊',
  '',
  'Identificamos pessoas se passando pela Dra. Carolina Santos por meio do WhatsApp.',
  '',
  'Pedimos que *não realizem pagamentos, PIX ou transferências solicitados por outros números*, sem antes confirmar com o escritório.',
  '',
  'Reforçamos que *este é o número oficial da CS Advocacia*. Caso recebam mensagens suspeitas de outro contato, não efetuem pagamentos e nos avisem imediatamente.',
  '',
  'Agradecemos a atenção!',
  '',
  '*Equipe CS Advocacia*',
  'carolinasantos.com.br',
].join('\n');

// Sem acento, sem pontuação nem marcas de formatação: "Dra." e "Dra", "**texto**" e "*texto*" valem o mesmo.
const dobrar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const FRASE_CHAVE = dobrar('Identificamos pessoas se passando pela Dra. Carolina Santos');

/**
 * É o comunicado (com qualquer formatação)? Reconhece pela frase central, então vale também para o texto enviado à
 * mão pelo celular, com dois asteriscos ou sem negrito.
 */
export function ehTextoComunicado(texto: string | undefined | null): boolean {
  return !!texto && dobrar(texto).includes(FRASE_CHAVE);
}

// ---------------------------------------------------------------------------------------------------------------
// Lista de contatos
// ---------------------------------------------------------------------------------------------------------------

export interface ChatUltra { id?: unknown; name?: unknown; isGroup?: unknown; timestamp?: unknown; last_time?: unknown }
export interface ContatoUltra { id?: unknown; isMyContact?: unknown; isGroup?: unknown }

/** c = tem conversa no WhatsApp; a = só na agenda do celular (contato salvo, sem conversa). */
export interface Destino { n: string; o: 'c' | 'a'; b?: true }

export interface ResumoLista {
  total: number;
  conversas: number;
  soAgenda: number;
  bloqueados: number;
  bloqueadosSoAgenda: number;
  ignorados: number;
}

/** Só contato individual (`…@c.us`) com número plausível (10 a 15 dígitos). Grupo, canal, status e `@lid` ficam fora. */
function numeroIndividual(id: unknown): string | undefined {
  if (typeof id !== 'string' || !id.endsWith('@c.us')) return undefined;
  const n = id.slice(0, -'@c.us'.length).replace(/\D/g, '');
  return n.length >= 10 && n.length <= 15 ? n : undefined;
}

const tempoChat = (c: ChatUltra) => {
  for (const v of [c.timestamp, c.last_time]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
};

/**
 * Lista única por telefone (mesma chave do Atendimento: DDD + 8 finais): primeiro as conversas, da mais recente para a
 * mais antiga (quem fala com o escritório agora recebe antes), depois os contatos só da agenda. Bloqueados no
 * Atendimento ficam marcados (`b`); quem inicia a campanha decide se entram. O próprio número nunca entra.
 */
export function montarDestinos(e: { chats: unknown; contatos: unknown; bloqueados: string[]; proprio?: string | undefined }): { destinos: Destino[]; resumo: ResumoLista } {
  const bloqueados = new Set(e.bloqueados.map(chaveTelefone).filter(k => k.length >= 10));
  const proprio = e.proprio ? chaveTelefone(e.proprio) : '';
  const vistos = new Set<string>();
  const destinos: Destino[] = [];
  let ignorados = 0;
  const chats = (Array.isArray(e.chats) ? e.chats : []) as ChatUltra[];
  const ordenados = chats.map((c, i) => ({ c, i, t: tempoChat(c) })).sort((a, b) => (b.t - a.t) || (a.i - b.i));
  const incluir = (id: unknown, o: Destino['o'], grupo: unknown) => {
    const n = grupo === true ? undefined : numeroIndividual(id);
    if (!n) { ignorados++; return; }
    const k = chaveTelefone(n);
    if (k === proprio || vistos.has(k)) return;
    vistos.add(k);
    destinos.push({ n, o, ...(bloqueados.has(k) ? { b: true as const } : {}) });
  };
  for (const { c } of ordenados) incluir(c?.id, 'c', c?.isGroup);
  for (const c of (Array.isArray(e.contatos) ? e.contatos : []) as ContatoUltra[]) {
    if (c?.isMyContact !== true) continue; // só quem está salvo na agenda do celular
    incluir(c.id, 'a', c.isGroup);
  }
  return { destinos, resumo: resumirDestinos(destinos, ignorados) };
}

export function resumirDestinos(destinos: Destino[], ignorados = 0): ResumoLista {
  return {
    total: destinos.length,
    conversas: destinos.filter(d => d.o === 'c').length,
    soAgenda: destinos.filter(d => d.o === 'a').length,
    bloqueados: destinos.filter(d => d.b).length,
    bloqueadosSoAgenda: destinos.filter(d => d.b && d.o === 'a').length,
    ignorados,
  };
}

export interface OpcoesCampanha { incluirAgenda: boolean; incluirBloqueados: boolean; porMinuto: 1 | 2 }

export function filtrarDestinos(destinos: Destino[], o: Pick<OpcoesCampanha, 'incluirAgenda' | 'incluirBloqueados'>): string[] {
  return destinos.filter(d => (o.incluirAgenda || d.o === 'c') && (o.incluirBloqueados || !d.b)).map(d => d.n);
}

// ---------------------------------------------------------------------------------------------------------------
// Janela e ritmo
// ---------------------------------------------------------------------------------------------------------------

/** Só entre 8h e 20h de São Paulo (qualquer dia): ninguém recebe o aviso de madrugada. */
export const JANELA = { inicio: 8, fim: 20 } as const;
/** Por execução, no máximo isto de envios, mesmo que o agendador tenha atrasado (nunca rajada). */
export const MAX_ENVIOS_POR_EXECUCAO = 3;
/** Por execução, no máximo isto de contatos olhados (inclui os que já tinham recebido e só são marcados). */
export const MAX_PASSOS_POR_EXECUCAO = 6;
export const MAX_TENTATIVAS = 3;
/** Depois de falha temporária (WhatsApp ocupado/desconectado), a campanha espera isto antes do próximo envio. */
export const ESPERA_FALHA_MS = 5 * 60000;
/** Reserva sem resultado há mais que isto: a execução caiu no meio; confere no histórico antes de qualquer coisa. */
export const RESERVA_VENCIDA_MS = 2 * 60000;
/** Leituras do histórico que falharam para o mesmo contato antes de desistir dele (sem enviar). */
export const MAX_FALHAS_LEITURA = 3;
/** Conferências de envio incerto antes de dar como "não confirmado" (equipe confere no celular). */
export const MAX_CONFERENCIAS = 5;

export function horaSP(agora: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(agora));
}

export const dentroDaJanela = (agora: Date) => { const h = horaSP(agora); return h >= JANELA.inicio && h < JANELA.fim; };

export const intervaloMs = (porMinuto: 1 | 2) => Math.round(60000 / porMinuto);

/** Quantos envios esta execução pode fazer: 1 por intervalo desde o último, até o limite por execução. */
export function enviosPermitidos(c: Pick<Campanha, 'ultimoEnvioEm' | 'proximoEnvioEm' | 'opcoes'>, agora: Date): number {
  if (c.proximoEnvioEm && agora.getTime() < Date.parse(c.proximoEnvioEm)) return 0;
  if (!c.ultimoEnvioEm) return 1;
  const passou = agora.getTime() - Date.parse(c.ultimoEnvioEm);
  if (!Number.isFinite(passou)) return 1;
  return Math.max(0, Math.min(MAX_ENVIOS_POR_EXECUCAO, Math.floor(passou / intervaloMs(c.opcoes?.porMinuto ?? 1))));
}

// ---------------------------------------------------------------------------------------------------------------
// Campanha e envio por contato
// ---------------------------------------------------------------------------------------------------------------

export type StatusCampanha = 'preparada' | 'ativa' | 'pausada' | 'concluida';

/**
 * Situação de cada contato (linha própria). Finais: enviada, ja_tinha, falhou, nao_confirmada, nao_conferido.
 * - reservado: envio em curso (ou a execução caiu no meio: vira conferência);
 * - enviada: o UltraMsg aceitou (recibo com id);
 * - ja_tinha: o histórico mostra o comunicado já enviado por este número; não sai de novo;
 * - retentar: falha temporária confirmada (não saiu); volta para o fim da fila, até 3 tentativas;
 * - incerta: a chamada caiu sem resposta; só volta a sair se o histórico provar que não saiu;
 * - falhou: recusa definitiva ou tentativas esgotadas;
 * - nao_confirmada: não deu para provar se saiu; a equipe confere no celular (nunca reenvia sozinho);
 * - nao_conferido: o histórico deste contato não pôde ser lido; não envia (poderia ser repetido).
 */
export type StatusEnvio = 'reservado' | 'enviada' | 'ja_tinha' | 'retentar' | 'incerta' | 'falhou' | 'nao_confirmada' | 'nao_conferido';
export const STATUS_ENVIO_FINAIS: StatusEnvio[] = ['enviada', 'ja_tinha', 'falhou', 'nao_confirmada', 'nao_conferido'];

export interface EnvioContato {
  id: string;
  status: StatusEnvio;
  versao: number;
  tentativas: number;
  conferencias: number;
  reservadoEm?: string | undefined;
  enviadoEm?: string | undefined;
  idExterno?: string | undefined;
  erro?: string | undefined;
  atualizadoEm: string;
}

export type Contagens = Record<'enviada' | 'ja_tinha' | 'falhou' | 'incerta' | 'nao_confirmada' | 'nao_conferido', number>;
export const CONTAGENS_ZERO: Contagens = { enviada: 0, ja_tinha: 0, falhou: 0, incerta: 0, nao_confirmada: 0, nao_conferido: 0 };

export interface EventoCampanha { em: string; evento: string; por?: string | undefined }

export interface Campanha {
  id: string;
  versao: number;
  status: StatusCampanha;
  preparadaEm: string;
  preparadaPor: string;
  destinos: Destino[];
  resumo: ResumoLista;
  opcoes?: OpcoesCampanha | undefined;
  iniciadaEm?: string | undefined;
  iniciadaPor?: string | undefined;
  /** Números (dígitos) na ordem de envio, fixada no início. */
  fila: string[];
  cursor: number;
  /** Falhas temporárias que voltam a tentar depois de `apos`. */
  retentar: { n: string; apos: string }[];
  /** Envios incertos a conferir no histórico. */
  conferir: string[];
  /** Leituras do histórico que falharam, por chave do telefone. */
  falhasLeitura: Record<string, number>;
  contagens: Contagens;
  ultimoEnvioEm?: string | undefined;
  proximoEnvioEm?: string | undefined;
  concluidaEm?: string | undefined;
  /** Últimos erros, só com os 4 finais do telefone. */
  erros: { em: string; telefone: string; erro: string }[];
  historico: EventoCampanha[];
  atualizadaEm: string;
}

export const chaveEnvio = (numero: string) => `${PREFIXO_ENVIO}${chaveTelefone(numero)}`;
export const final4 = (n: string) => { const d = n.replace(/\D/g, ''); return d ? `••••${d.slice(-4)}` : '—'; };

export function novaCampanha(destinos: Destino[], resumo: ResumoLista, por: string, agora: Date): Campanha {
  const em = agora.toISOString();
  return {
    id: ID_CAMPANHA, versao: 0, status: 'preparada', preparadaEm: em, preparadaPor: por.slice(0, 80), destinos, resumo,
    fila: [], cursor: 0, retentar: [], conferir: [], falhasLeitura: {}, contagens: { ...CONTAGENS_ZERO }, erros: [],
    historico: [{ em, evento: `Lista montada: ${resumo.total} contatos`, por: por.slice(0, 80) }], atualizadaEm: em,
  };
}

function evento(c: Campanha, em: string, texto: string, por?: string): EventoCampanha[] {
  return [...c.historico, { em, evento: texto.slice(0, 160), ...(por ? { por: por.slice(0, 80) } : {}) }].slice(-30);
}

export function iniciarCampanha(c: Campanha, opcoes: OpcoesCampanha, por: string, agora: Date): Campanha {
  if (c.status !== 'preparada') throw new Error('O comunicado já foi iniciado; ele sai uma vez só.');
  const fila = filtrarDestinos(c.destinos, opcoes);
  if (!fila.length) throw new Error('Nenhum contato na lista com as opções escolhidas.');
  const em = agora.toISOString();
  return {
    ...c, versao: c.versao + 1, status: 'ativa', opcoes, iniciadaEm: em, iniciadaPor: por.slice(0, 80), fila, cursor: 0,
    retentar: [], conferir: [], falhasLeitura: {}, contagens: { ...CONTAGENS_ZERO }, atualizadaEm: em,
    historico: evento(c, em, `Envio iniciado para ${fila.length} contatos (${opcoes.porMinuto} por minuto)`, por),
  };
}

export function pausarOuRetomar(c: Campanha, acao: 'pausar' | 'retomar', por: string, agora: Date): Campanha {
  const em = agora.toISOString();
  if (acao === 'pausar') {
    if (c.status !== 'ativa') throw new Error('O comunicado não está em envio.');
    return { ...c, versao: c.versao + 1, status: 'pausada', atualizadaEm: em, historico: evento(c, em, 'Envio pausado', por) };
  }
  if (c.status !== 'pausada') throw new Error('O comunicado não está pausado.');
  return { ...c, versao: c.versao + 1, status: 'ativa', atualizadaEm: em, historico: evento(c, em, 'Envio retomado', por) };
}

/** Próximo trabalho da campanha: conferir um envio incerto, retentar uma falha vencida ou o próximo da fila. */
export type Proximo = { tipo: 'conferir'; n: string } | { tipo: 'retentar'; n: string } | { tipo: 'novo'; n: string } | { tipo: 'aguardar' } | { tipo: 'fim' };

export function proximoTrabalho(c: Campanha, agora: Date): Proximo {
  const conferir = c.conferir[0];
  if (conferir) return { tipo: 'conferir', n: conferir };
  const vencida = c.retentar.find(r => Date.parse(r.apos) <= agora.getTime());
  const novo = c.fila[c.cursor];
  // Retentativas vencidas passam na frente dos novos (já esperaram a vez delas).
  if (vencida) return { tipo: 'retentar', n: vencida.n };
  if (novo) return { tipo: 'novo', n: novo };
  return c.retentar.length ? { tipo: 'aguardar' } : { tipo: 'fim' };
}

/** Resultado de um passo para um contato (aplicado à campanha; o registro do contato já foi gravado). */
export type ResultadoPasso =
  /** `enviou` false: envio desta campanha que caiu no meio, provado agora pelo histórico da conversa. */
  | { tipo: 'enviada'; enviou: boolean }
  | { tipo: 'ja_tinha' }
  | { tipo: 'conferida'; achou: boolean; retentar: boolean }
  | { tipo: 'incerta'; enviou: true }
  | { tipo: 'retentar'; enviou: true; erro: string }
  | { tipo: 'falhou'; enviou: boolean; erro: string }
  | { tipo: 'nao_confirmada' }
  | { tipo: 'leitura_falhou'; desistir: boolean }
  | { tipo: 'ja_tratado' }
  | { tipo: 'reserva_vencida' };

const tirar = (lista: string[], n: string) => { const i = lista.indexOf(n); return i < 0 ? lista : [...lista.slice(0, i), ...lista.slice(i + 1)]; };

/**
 * Avança a campanha depois de um passo (puro e idempotente em relação ao contato: só mexe na posição de onde ele saiu).
 * `origem` diz de onde o contato veio (fila nova, retentativa ou conferência).
 */
export function aplicarPasso(c: Campanha, origem: Exclude<Proximo['tipo'], 'aguardar' | 'fim'>, n: string, r: ResultadoPasso, agora: Date): Campanha {
  const em = agora.toISOString();
  const k = chaveTelefone(n);
  let { cursor, retentar, conferir, falhasLeitura, contagens, erros, proximoEnvioEm, ultimoEnvioEm } = c;
  contagens = { ...contagens };
  const sair = () => {
    if (origem === 'novo' && c.fila[cursor] === n) cursor++;
    if (origem === 'retentar') retentar = retentar.filter(x => x.n !== n);
    if (origem === 'conferir') conferir = tirar(conferir, n);
  };
  const erro = (texto: string) => { erros = [...erros, { em, telefone: final4(n), erro: texto.slice(0, 120) }].slice(-10); };
  if ('enviou' in r && r.enviou) ultimoEnvioEm = em;
  switch (r.tipo) {
    case 'enviada': sair(); contagens.enviada++; break;
    case 'ja_tinha': sair(); contagens.ja_tinha++; break;
    case 'ja_tratado': sair(); break;
    case 'incerta': sair(); contagens.incerta++; conferir = conferir.includes(n) ? conferir : [...conferir, n]; erro('sem resposta do WhatsApp; conferindo antes de qualquer nova tentativa'); break;
    case 'reserva_vencida': sair(); contagens.incerta++; conferir = conferir.includes(n) ? conferir : [...conferir, n]; break;
    case 'retentar': sair(); retentar = [...retentar.filter(x => x.n !== n), { n, apos: new Date(agora.getTime() + ESPERA_FALHA_MS).toISOString() }]; proximoEnvioEm = new Date(agora.getTime() + ESPERA_FALHA_MS).toISOString(); erro(r.erro); break;
    case 'falhou': sair(); contagens.falhou++; erro(r.erro); break;
    case 'conferida':
      sair(); contagens.incerta = Math.max(0, contagens.incerta - 1);
      if (r.achou) contagens.enviada++;
      else if (r.retentar) retentar = [...retentar.filter(x => x.n !== n), { n, apos: em }];
      else contagens.nao_confirmada++;
      break;
    case 'nao_confirmada': sair(); contagens.incerta = Math.max(0, contagens.incerta - 1); contagens.nao_confirmada++; erro('envio não confirmado; conferir no celular'); break;
    case 'leitura_falhou':
      if (r.desistir) {
        sair(); const { [k]: _, ...resto } = falhasLeitura; falhasLeitura = resto;
        if (origem === 'conferir') { contagens.incerta = Math.max(0, contagens.incerta - 1); contagens.nao_confirmada++; } else contagens.nao_conferido++;
        erro('histórico da conversa ilegível; não enviado para não repetir');
      } else {
        falhasLeitura = { ...falhasLeitura, [k]: (falhasLeitura[k] ?? 0) + 1 };
        // Não fica preso no mesmo contato: vai para o fim (fila nova) ou espera (retentativa/conferência).
        if (origem === 'novo' && c.fila[cursor] === n) { cursor++; retentar = [...retentar.filter(x => x.n !== n), { n, apos: new Date(agora.getTime() + ESPERA_FALHA_MS).toISOString() }]; }
        else if (origem === 'retentar') retentar = [...retentar.filter(x => x.n !== n), { n, apos: new Date(agora.getTime() + ESPERA_FALHA_MS).toISOString() }];
        else if (origem === 'conferir') conferir = [...tirar(conferir, n), n];
      }
      break;
  }
  const atual: Campanha = { ...c, versao: c.versao + 1, cursor, retentar, conferir, falhasLeitura, contagens, erros, proximoEnvioEm, ultimoEnvioEm, atualizadaEm: em };
  if (atual.status === 'ativa' && atual.cursor >= atual.fila.length && !atual.retentar.length && !atual.conferir.length) {
    return { ...atual, status: 'concluida', concluidaEm: em, historico: evento(atual, em, `Envio concluído: ${atual.contagens.enviada} enviados, ${atual.contagens.ja_tinha} já tinham recebido`) };
  }
  return atual;
}

/** Contatos ainda por tratar (fila + retentativas + conferências). */
export function restantes(c: Pick<Campanha, 'fila' | 'cursor' | 'retentar' | 'conferir'>): number {
  return Math.max(0, c.fila.length - c.cursor) + c.retentar.length + c.conferir.length;
}

/** Histórico de mensagens do UltraMsg: o comunicado já saiu deste número para o contato? */
export function historicoTemComunicado(corpo: unknown): boolean {
  const lista = Array.isArray(corpo) ? corpo : [];
  return lista.some(m => !!m && typeof m === 'object' && (m as { fromMe?: unknown }).fromMe === true && ehTextoComunicado(String((m as { body?: unknown }).body ?? '')));
}
