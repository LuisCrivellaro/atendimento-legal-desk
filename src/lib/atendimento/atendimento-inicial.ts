// Atendimento inicial da Anne: decisão determinística, tomada pelo servidor antes de qualquer resposta do modelo
// (08/12/2026, registro em docs/ANNE_ATENDIMENTO_INICIAL_2026-12-08.md).
//
// Regra da equipe: cliente novo com intenção de agendamento ou de atendimento inicial recebe a mensagem institucional
// com os horários reais lidos na agenda, na mesma resposta. Ninguém pergunta se deve consultar a agenda, ninguém
// promete retorno e nenhum horário é inventado. O modelo não escreve essa resposta nem decide se ela sai: quando esta
// função diz "inicial", o servidor lê a agenda, monta o texto pelo modelo oficial (`primeiraMensagemAna`) e envia; sem
// leitura ou sem horário livre, o atendimento passa de fato para a equipe (texto aprovado em 07/12/2026).
//
// O caso que motivou: "Olá Dra. Carolina, gostaria de agendar uma consulta gratuita." recebeu "Sua solicitação fica
// com a equipe responsável pelo atendimento, que responde por aqui." O número era de Portugal; a identificação só
// aceitava telefone brasileiro e a conversa caiu em "vínculo em conferência".
import type { Conversa } from '../mock-data';
import { historicoContato } from './ana-contexto';
import { riscoImediatoAna, saudacaoClienteNovo, urgenciaAna, violenciaDomesticaAna, type AnaResult } from './ana-rules';
import { pedidoHumano } from './ana-scheduling';
import { pedidoNoticiaProcesso } from './consulta-processo';
import { pedidoAndamentoForte } from './consulta-processual/intencao';
import { recusaAgendamento } from './fluxo-agendamento';
import { lerMensagemComConsulta } from './intencao-consulta-agendada';
import { nomeApresentado, nomeRegistrado } from './nome-cliente';
import { pedidoAdvogadaAna } from './oferta-horarios';

/** Por que a mensagem não é atendimento inicial (fica com o fluxo de sempre). */
export type MotivoForaAtendimentoInicial =
  | 'modo' // fora do modo Automático
  | 'relacionamento' // cliente ativo, em atendimento, cadastro anterior sem nova demanda ou vínculo em conferência
  | 'carteira' // carteira de agenda diferente de cliente novo (ou em conferência)
  | 'consulta_marcada'
  | 'atendimento_iniciado' // o escritório já falou nesta conversa, a Anne já se apresentou ou havia nome registrado
  | 'retomada' // retorno identificado de atendimento anterior
  | 'cobranca' // cobrança de retorno prometido
  | 'sem_texto' // só arquivo ou mídia, sem texto
  | 'pedido_pessoa' // pede atendente, equipe ou "pessoa" (falar com a advogada é pedido de consulta e fica dentro)
  | 'processo' // pergunta de andamento de processo
  | 'cancelamento' // pede para cancelar ou desmarcar consulta
  | 'recusa_agendamento' // diz que não quer agendar ("Não quero marcar consulta, só tirar uma dúvida")
  | 'risco_imediato'; // risco à vida ou violência acontecendo agora: o acolhimento de segurança vem antes

export interface EntradaAtendimentoInicial {
  /** Modo efetivo da conversa ('Automática', 'Sugerir', 'Desligada'). */
  modo: string;
  /** Leitura do relacionamento (`relacionamentoAna`): só o novo atendimento entra. */
  consultaInicial: boolean;
  /** Carteira de agenda já decidida pelo servidor. */
  tipoCliente: 'novo' | 'cadastrado' | undefined;
  consultaAgendada: boolean;
  /** Atendimento iniciado antes deste turno (`atendimentoIniciadoAntesDoTurno`). */
  iniciadoAntes: boolean;
  retomada: boolean;
  cobranca: boolean;
  /** Mensagens do cliente neste turno, em ordem (várias mensagens seguidas contam como uma resposta só). */
  textos: string[];
}

export type DecisaoAtendimentoInicial =
  | { inicial: true; urgente: boolean }
  | { inicial: false; motivo: MotivoForaAtendimentoInicial };

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const CANCELAMENTO = /\b(?:cancel\w*|desmarc\w*)\b.{0,30}\b(?:consulta|agendamento|horario|reuniao|atendimento)\b|\b(?:consulta|agendamento|horario|reuniao)\b.{0,30}\b(?:cancel\w*|desmarc\w*)\b/;
const RISCO_VIDA = /risco.{0,15}vida|suicid|me matar|vai me (?:matar|bater|pegar)/;

const fora = (motivo: MotivoForaAtendimentoInicial): DecisaoAtendimentoInicial => ({ inicial: false, motivo });

/**
 * Atendimento inicial: primeiro turno de cliente novo, no modo Automático, sem nada que mande a mensagem para outro
 * fluxo. Pedido de consulta (com ou sem erro de digitação), pedido de informações, cumprimento, "vim pelo site",
 * relato ou dúvida jurídica ("Quero me divorciar", "Preciso de um advogado") e pedido para falar com a advogada entram.
 * Assunto urgente também entra (a resposta sai com os horários e a equipe recebe a prioridade).
 */
export function decidirAtendimentoInicialAna(e: EntradaAtendimentoInicial): DecisaoAtendimentoInicial {
  if (e.modo !== 'Automática') return fora('modo');
  if (!e.consultaInicial) return fora('relacionamento');
  if (e.tipoCliente !== 'novo') return fora('carteira');
  if (e.consultaAgendada) return fora('consulta_marcada');
  if (e.iniciadoAntes) return fora('atendimento_iniciado');
  if (e.retomada) return fora('retomada');
  if (e.cobranca) return fora('cobranca');
  const texto = e.textos.map(t => t.trim()).filter(Boolean).join('\n');
  if (!texto) return fora('sem_texto');
  const t = fold(texto);
  if (pedidoHumano(texto) && !pedidoAdvogadaAna(texto)) return fora('pedido_pessoa');
  if (pedidoNoticiaProcesso(texto) || pedidoAndamentoForte(texto)) return fora('processo');
  if (CANCELAMENTO.test(t)) return fora('cancelamento');
  if (recusaAgendamento(texto)) return fora('recusa_agendamento');
  if (RISCO_VIDA.test(t) || violenciaDomesticaAna(texto) && riscoImediatoAna(texto)) return fora('risco_imediato');
  return { inicial: true, urgente: urgenciaAna(texto) || violenciaDomesticaAna(texto) };
}

/**
 * Ponto de partida da resposta do atendimento inicial, sem chamar o modelo (vale também com a IA pausada): o nome que o
 * cliente já tinha registrado segue junto; o resto do texto vem só do servidor.
 */
export function baseAtendimentoInicialAna(dados: Partial<AnaResult['dados_coletados']> | undefined): AnaResult {
  return {
    acao: 'enviar', mensagem: '', motivo_aprovacao: '', intencao: 'agendamento', urgente: false, encaminhar_humano: false,
    dados_coletados: { nome: dados?.nome ?? '', cpf: dados?.cpf ?? '', assunto: dados?.assunto ?? '', email: dados?.email ?? '' },
    proximo_passo: '',
  };
}

/**
 * Resposta do atendimento inicial: a mensagem institucional com os horários reais lidos neste turno
 * (`primeiraMensagemAna`, sempre 2 opções quando a agenda tem) ou, sem leitura ou sem horário livre, a mesma saudação
 * com o encaminhamento aprovado e o atendimento passado de fato à equipe. Nenhum filtro de tema troca esse texto: ele
 * não responde dúvida jurídica, só oferece a consulta. Assunto urgente continua marcado para a equipe.
 */
export function respostaAtendimentoInicialAna(base: AnaResult, o: { horarios: string[]; agendaReal: boolean; agendaIndisponivel: boolean; semHorario: boolean; urgente: boolean }): AnaResult {
  const r = saudacaoClienteNovo({ ...base, acao: 'enviar', intencao: 'agendamento', encaminhar_humano: false, urgente: false, motivo_aprovacao: '' }, '', {
    apresentado: false, tipoCliente: 'novo', horarios: o.horarios, agendaReal: o.agendaReal, agendaIndisponivel: o.agendaIndisponivel, semHorario: o.semHorario,
  });
  return o.urgente ? { ...r, urgente: true, proximo_passo: `URGENTE — assunto urgente no primeiro contato: priorizar o retorno da equipe. ${r.proximo_passo}`.trim() } : r;
}

/**
 * Conversa em que o escritório ainda não falou e o cliente só agradeceu ou se despediu (15/12/2026). Caso real:
 * "Obrigado, ótima semana", de cliente atendida por fora do sistema, recebeu a saudação de cliente novo com horários.
 * Cumprimento ("Bom dia", "Olá, tudo bem?") continua sendo primeiro contato. Vale para tudo o que o cliente escreveu na
 * conversa: com um pedido ainda sem resposta antes do "obrigada", é atendimento.
 */
export function soAgradecimentoInicial(c: Conversa): boolean {
  if (c.consultaAgendada || c.mensagens.some(m => m.de === 'escritorio')) return false;
  const cliente = c.mensagens.filter(m => m.de === 'cliente' && !m.apagadaParaTodos);
  if (!cliente.length || cliente.some(m => !!m.arquivo)) return false;
  const cortesia = lerMensagemComConsulta(cliente.map(m => m.texto ?? '')).cortesia;
  return cortesia === 'agradecimento' || cortesia === 'despedida';
}

/**
 * Atendimento já iniciado antes do turno atual. Diferente de `atendimentoIniciado`, o nome com que o cliente se
 * apresenta neste turno ("Oi, sou a Maria Souza, quero agendar") não conta: antes ele tirava o cliente da saudação.
 */
export function atendimentoIniciadoAntesDoTurno(c: Conversa, canal: string, turnoIds: string[]): boolean {
  if (c.agenteAna?.apresentado || c.consultaAgendada || nomeRegistrado(c)) return true;
  const turno = new Set(turnoIds);
  return historicoContato(c, canal).some(m => !turno.has(m.id) && (m.de === 'escritorio' || m.de === 'cliente' && !!nomeApresentado(m.texto)));
}
