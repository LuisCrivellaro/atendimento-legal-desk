import type { Conversa } from '../mock-data';
import { dataAgenda, escolherHorarioAna, normalizarEscolhaHorario, opcoesDaPreferenciaAna, pedidoHorarioEspecifico } from './ana-scheduling';
import { nomeRegistrado } from './nome-cliente';

/**
 * Estado do agendamento da conversa (regras puras, servidor e simulador).
 *
 * O agendamento não depende da memória do modelo: a etapa é derivada dos campos gravados pelo servidor
 * (horários oferecidos com agenda real, horário escolhido aguardando o nome, recibo da agenda) e guardada em
 * `agenteAna.fluxoAgendamento` com o histórico das transições (sem nome, telefone ou texto do cliente).
 *
 * Etapas: sem_pedido → horarios_apresentados → horario_escolhido → agendado.
 * Voltar de horario_escolhido para a escolha só acontece por motivo registrado: o cliente pediu outro horário ou
 * recusou, o horário ficou indisponível ou passou, ou a consulta foi cancelada. Uma mensagem com o nome (ou qualquer
 * outra mensagem no meio) nunca apaga a escolha.
 */

export type EtapaAgendamento = 'sem_pedido' | 'horarios_apresentados' | 'horario_escolhido' | 'agendado';
export type DadoAgendamento = 'horario' | 'nome';
export type StatusAgendamento = 'sem_pedido' | 'aguardando_escolha' | 'aguardando_dados' | 'pronto_para_reservar' | 'agendado';
export type MotivoTransicao =
  | 'oferta' | 'escolha' | 'escolha_recuperada' | 'nome' | 'reserva' | 'alteracao_cliente' | 'recusa_cliente'
  | 'indisponivel' | 'expirado' | 'cancelamento' | 'atualizacao';

export interface TransicaoAgendamento { em: string; de: EtapaAgendamento; para: EtapaAgendamento; motivo: MotivoTransicao; mensagens?: number }

export interface FluxoAgendamento {
  etapa: EtapaAgendamento;
  status: StatusAgendamento;
  /** Horários reais oferecidos e ainda futuros. */
  horariosOferecidos: string[];
  horarioEscolhido?: string | undefined;
  /** Data do horário escolhido no fuso de São Paulo (AAAA-MM-DD). */
  dataEscolhida?: string | undefined;
  escolhidoEm?: string | undefined;
  coletados: DadoAgendamento[];
  pendentes: DadoAgendamento[];
  /** Identificador do compromisso criado na agenda (recibo). */
  eventoId?: string | undefined;
  atualizadoEm: string;
  /** Últimas transições (até 12), para diagnosticar falhas de estado sem dados pessoais. */
  transicoes: TransicaoAgendamento[];
}

const LIMITE_TRANSICOES = 12;

/** Etapa atual derivada só do que o servidor gravou (fonte da verdade, compatível com conversas antigas). */
export function estadoAgendamento(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'>, agora = new Date()): Omit<FluxoAgendamento, 'atualizadoEm' | 'transicoes'> {
  const a = c.agenteAna;
  const t = agora.getTime();
  // Nome que não é de pessoa (frase gravada antes de 07/12/2026) conta como nome ainda pendente.
  const nome = !!nomeRegistrado(c);
  const ofertados = a?.agendaReal ? (a.horariosTeste ?? []).filter(s => Date.parse(s) > t) : [];
  const pendente = a?.horarioPendente && Date.parse(a.horarioPendente) > t ? a.horarioPendente : undefined;
  const consulta = c.consultaAgendada && a?.reservaCalendar?.inicio === c.consultaAgendada ? c.consultaAgendada : undefined;
  const etapa: EtapaAgendamento = pendente ? 'horario_escolhido' : consulta && a?.alteracaoConsulta !== 'remarcar' ? 'agendado' : ofertados.length ? 'horarios_apresentados' : consulta ? 'agendado' : 'sem_pedido';
  const pendentes: DadoAgendamento[] = etapa === 'horarios_apresentados' ? ['horario', ...(nome ? [] : ['nome' as const])] : etapa === 'horario_escolhido' && !nome ? ['nome'] : [];
  const coletados: DadoAgendamento[] = [...(etapa === 'horario_escolhido' || etapa === 'agendado' ? ['horario' as const] : []), ...(nome ? ['nome' as const] : [])];
  const status: StatusAgendamento = etapa === 'sem_pedido' ? 'sem_pedido' : etapa === 'horarios_apresentados' ? 'aguardando_escolha' : etapa === 'agendado' ? 'agendado' : nome ? 'pronto_para_reservar' : 'aguardando_dados';
  const escolhido = etapa === 'horario_escolhido' ? pendente : etapa === 'agendado' ? consulta : undefined;
  return {
    etapa, status, horariosOferecidos: ofertados, coletados, pendentes,
    ...(escolhido ? { horarioEscolhido: escolhido, dataEscolhida: dataAgenda(escolhido) } : {}),
    ...(etapa === 'horario_escolhido' && a?.horarioPendenteDesde ? { escolhidoEm: a.horarioPendenteDesde } : {}),
    ...(etapa === 'agendado' && a?.reservaCalendar?.id ? { eventoId: a.reservaCalendar.id } : {}),
  };
}

/**
 * Grava o estado atual com a transição (só quando algo mudou). `etapaAnterior` é a etapa lida antes deste turno;
 * serve às conversas que ainda não tinham estado gravado (anteriores a 30/11/2026).
 */
export function registrarFluxoAgendamento<C extends Pick<Conversa, 'consultaAgendada' | 'agenteAna'>>(c: C, motivo: MotivoTransicao, agora = new Date(), mensagens?: number, etapaAnterior?: EtapaAgendamento): C {
  const antes = c.agenteAna?.fluxoAgendamento;
  const novo = estadoAgendamento(c, agora);
  const igual = antes && antes.etapa === novo.etapa && antes.horarioEscolhido === novo.horarioEscolhido && antes.eventoId === novo.eventoId
    && antes.pendentes.join() === novo.pendentes.join() && antes.horariosOferecidos.join() === novo.horariosOferecidos.join();
  if (igual) return c;
  const de = antes?.etapa ?? etapaAnterior ?? 'sem_pedido';
  const mudouEtapa = de !== novo.etapa || (antes ? antes.horarioEscolhido !== novo.horarioEscolhido : false);
  const transicoes = mudouEtapa
    ? [...(antes?.transicoes ?? []), { em: agora.toISOString(), de, para: novo.etapa, motivo, ...(mensagens && mensagens > 1 ? { mensagens } : {}) }].slice(-LIMITE_TRANSICOES)
    : antes?.transicoes ?? [];
  return { ...c, agenteAna: { ...c.agenteAna, fluxoAgendamento: { ...novo, atualizadoEm: agora.toISOString(), transicoes } } };
}

const ETAPAS: EtapaAgendamento[] = ['sem_pedido', 'horarios_apresentados', 'horario_escolhido', 'agendado'];
/** Volta de etapa sem um dos motivos permitidos (o que aconteceu em 30/11/2026). */
export function retrocessoIndevido(de: EtapaAgendamento, para: EtapaAgendamento, motivo: MotivoTransicao) {
  if (ETAPAS.indexOf(para) >= ETAPAS.indexOf(de)) return false;
  return !['alteracao_cliente', 'recusa_cliente', 'indisponivel', 'expirado', 'cancelamento'].includes(motivo);
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** O texto traz alguma informação de agenda (hora, data, dia, hoje/amanhã, período, posição ou número da lista). */
export function temRestricaoAgenda(texto: string) {
  const t = normalizarEscolhaHorario(texto);
  return /\b\d{1,2}(?:h\d{0,2}|:\d{2})\b|\b\d{1,2}\/\d{1,2}\b|\bdia\s+\d|\b(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)\b|\bhoje\b|\bamanha\b|\bmanha\b|\btarde\b|\b(?:primeir|segund|terceir|ultim)[ao]\b|^(?:opcao\s*)?[1-9][.!]?$/.test(t);
}
const HORA = /\b\d{1,2}(?:h\d{0,2}|:\d{2})\b/;
const DATA = /\b\d{1,2}\/\d{1,2}\b|\bdia\s+\d|\b(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)\b|\bhoje\b|\bamanha\b/;
/**
 * A mensagem corrige uma escolha anterior: posição/número da lista, ou hora com data ("não, amanhã às 9h") ou com
 * marca de correção ("prefiro 17h30"). Hora sozinha depois de "Hoje" complementa ("Hoje" + "9h"), não corrige.
 */
function correcaoExplicita(texto: string) {
  const t = normalizarEscolhaHorario(texto);
  const posicao = /\b(?:primeir|terceir|ultim)[ao]\b|\b(?:a|o)\s+segund[ao]\b|^(?:(?:a|o|opcao|numero)\s*)?[1-9][.!]?$/.test(t);
  const marcador = /\b(?:nao|na verdade|melhor|prefiro|mudei|muda|troca|trocar|corrigindo|ops|alias)\b/.test(t);
  return posicao || HORA.test(t) && (DATA.test(t) || marcador);
}

/**
 * Pedido de um horário específico no turno (pode não estar entre os oferecidos): a hora da mensagem mais recente que
 * tem hora, com a data dita nela ou na mensagem de data mais recente ("Amanhã" + "14h" = amanhã às 14h).
 */
export function pedidoEspecificoDoTurno(textos: string[], agora = new Date()): { iso: string; texto: string } | undefined {
  const partes = textos.map(t => t.trim()).filter(Boolean);
  let i = partes.length - 1;
  while (i >= 0 && !HORA.test(normalizarEscolhaHorario(partes[i]!))) i--;
  if (i < 0) return undefined;
  const base = partes[i]!;
  const data = DATA.test(fold(base)) ? undefined : [...partes].reverse().find(p => DATA.test(fold(p)) && !HORA.test(normalizarEscolhaHorario(p)));
  const texto = data ? `${data} ${base}` : base;
  const iso = pedidoHorarioEspecifico(texto, agora);
  return iso ? { iso, texto } : undefined;
}
function compativel(slot: string, fragmento: string, slots: string[], agora: Date) {
  if (!temRestricaoAgenda(fragmento)) return true;
  return escolherHorarioAna([slot], fragmento, agora) === slot || escolherHorarioAna(slots, fragmento, agora) === slot;
}

/**
 * Horário escolhido no turno, lendo as mensagens seguidas como uma resposta só ("14h" + "Hoje", "Hoje" + "14h",
 * "Terça" + "De manhã", "Pode ser" + "17h30"). Todas as partes precisam concordar; uma última mensagem com o horário
 * completo vale como correção ("14h" + "não, amanhã às 9h"). Ambiguidade real devolve undefined.
 */
export function escolhaDoTurno(slots: string[], textos: string[], agora = new Date()): string | undefined {
  const partes = textos.map(t => t.trim()).filter(Boolean);
  if (!slots.length || !partes.length) return undefined;
  if (partes.length > 1) {
    const junto = escolherHorarioAna(slots, partes.join('\n'), agora);
    if (junto && partes.every(f => compativel(junto, f, slots, agora))) return junto;
  }
  const ultimo = partes.at(-1)!;
  const sozinho = escolherHorarioAna(slots, ultimo, agora);
  if (!sozinho) return undefined;
  if (partes.slice(0, -1).every(f => compativel(sozinho, f, slots, agora))) return sozinho;
  return correcaoExplicita(ultimo) ? sozinho : undefined;
}

/**
 * Preferência do turno que ainda deixa mais de uma opção oferecida ("Sexta" + "De manhã" com sexta às 9h30 e 10h):
 * lida no turno inteiro e, se não der, na última mensagem (11/12/2026). Vazia quando há escolha ou nenhuma preferência.
 */
export function opcoesDaPreferenciaDoTurno(slots: string[], textos: string[], agora = new Date()): string[] {
  const partes = textos.map(t => t.trim()).filter(Boolean);
  if (!slots.length || !partes.length) return [];
  const junto = opcoesDaPreferenciaAna(slots, partes.join('\n'), agora);
  return junto.length ? junto : opcoesDaPreferenciaAna(slots, partes.at(-1)!, agora);
}

/** "Não quero mais agendar", "desisti": a escolha anterior deixa de valer. */
export function recusaAgendamento(texto: string) {
  return /\bnao\s+(?:quero|desejo|vou|preciso)\s+(?:mais\s+)?(?:agendar|marcar)\b|\bdesist/.test(fold(texto));
}

const SO_LETRAS = /^[A-Za-zÀ-ÿ'´`’-]+(?:\s+[A-Za-zÀ-ÿ'´`’-]+)*$/;
/**
 * Nome no turno: o nome mandado em partes ("Hedléia" + "Moraes Olentino") é juntado na ordem; senão, a parte mais
 * nova que for um nome válido para o momento da conversa (`aceitar` aplica as regras de nome do servidor).
 */
export function nomeDoTurno(textos: string[], aceitar: (texto: string) => string): string {
  const partes = textos.map(t => t.trim()).filter(Boolean);
  const finais: string[] = [];
  for (let i = partes.length - 1; i >= 0 && SO_LETRAS.test(partes[i]!); i--) finais.unshift(partes[i]!);
  for (let k = Math.min(finais.length, 4); k >= 2; k--) {
    const pedaco = finais.slice(-k);
    if (pedaco[0]!.split(/\s+/).length !== 1 || pedaco.join(' ').split(/\s+/).length > 6) continue;
    const n = aceitar(pedaco.join(' '));
    if (n) return n;
  }
  for (let i = partes.length - 1; i >= 0; i--) { const n = aceitar(partes[i]!); if (n) return n; }
  return '';
}

/** A resposta pede para o cliente escolher um horário, reapresenta a lista ou oferece consultar a agenda de novo. */
export function pedeEscolhaDeHorario(mensagem: string) {
  const t = fold(mensagem);
  return /qual (?:das|dos) (?:opcoes|horarios)|qual (?:horario|opcao|dia)\b.{0,40}(?:fica|prefere|melhor|seria|voce)|qual fica melhor|tenho estes horarios livres|para escolher um horario|(?:escolha|escolher) (?:um|uma|o|a) (?:horario|opcao)|posso (?:verificar|ver|consultar) (?:os )?horarios|quer que eu (?:veja|verifique|consulte) (?:os )?horarios/.test(t);
}

/** Tira da resposta as frases que pedem de novo a escolha do horário e as linhas da lista numerada. */
export function semPedidoDeEscolha(mensagem: string) {
  return mensagem.split(/\n+/).flatMap(l => l.split(/(?<=[.!?])\s+/)).map(s => s.trim())
    .filter(s => s && !pedeEscolhaDeHorario(s) && !/^\d+\.\s/.test(s) && !/^para escolher/i.test(s)).join(' ').trim();
}

/** A resposta afirma que um horário foi escolhido/anotado ou pede dados para concluir a reserva. */
export function afirmaEscolhaDeHorario(mensagem: string) {
  const t = fold(mensagem);
  return /anotei (?:o|seu) hor|horario (?:que (?:voce )?escolheu|escolhido)|\bfica(?:mos)?,? (?:entao,? )?(?:para |marcad[oa] (?:para )?)?(?:hoje|amanha|segunda|terca|quarta|quinta|sexta|o dia|dia \d|\d)|para concluir (?:a|o|sua|seu) (?:reserva|agendamento)|vou reservar|para reservar (?:esse|este|o) horario/.test(t);
}

/**
 * Escolha gravada que continua valendo depois deste turno. Só sai por motivo do cliente (pediu outras opções,
 * recusou, escolheu outro) ou porque o horário passou; nome, dúvida ou qualquer mensagem no meio não a apagam.
 */
export function escolhaMantida(p: { pendente?: string | undefined; desde?: string | undefined; agora: Date; substituida: boolean; descartada: boolean }): { horario?: string; desde?: string } {
  if (!p.pendente || p.substituida || p.descartada || Date.parse(p.pendente) <= p.agora.getTime()) return {};
  return { horario: p.pendente, ...(p.desde ? { desde: p.desde } : {}) };
}

/** Resumo do estado para o modelo (sem dados pessoais): o que já está decidido e o que ainda falta. */
export function estadoParaContexto(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'>, formatar: (iso: string) => string, agora = new Date()) {
  const e = estadoAgendamento(c, agora);
  if (e.etapa === 'sem_pedido') return undefined;
  return {
    etapa: e.etapa,
    ...(e.horarioEscolhido ? { horario_escolhido: formatar(e.horarioEscolhido) } : {}),
    pendentes: e.pendentes,
    regra: e.etapa === 'horario_escolhido' ? 'O horário já foi escolhido e está gravado: não pergunte de novo qual horário; peça só o que está em pendentes.' : e.etapa === 'agendado' ? 'Consulta já reservada (recibo da agenda).' : 'Horários reais já apresentados; aguarde a escolha.',
  };
}
