// Mensagem do cliente sem nenhuma resposta do escritório (15/12/2026, registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md).
//
// Antes: a recuperação do monitor só olhava mensagem de até 30 min. Passado esse tempo (sistema fora do ar, monitor
// parado, erro de leitura), a mensagem não era respondida nem avisada a ninguém. Regra agora: toda mensagem legítima
// termina em resposta da Anne, em conversa com a equipe ou em aviso prioritário. Silêncio só quando ele foi decidido
// e registrado (robô, propaganda, áudio, Anne pausada, agradecimento).
//
// Regras puras: o servidor (`ana-recovery.server.ts`, `resgate-mensagens.server.ts`) relê a conversa dentro do CAS.
import type { AIMode } from '../atendimento';
import type { Conversa } from '../mock-data';
import { ultimaParaAnne } from './audio-anne';
import { registrarAviso } from './avisos-equipe';
import { estadoAgendamento } from './fluxo-agendamento';
import { lerMensagemComConsulta } from './intencao-consulta-agendada';
import { modoEfetivo } from './secretaria/modos';
import { origemMensagem } from './secretaria/origem';
import { registrarTriagem, triarMensagem, type LimitesCicloRobo } from './triagem-mensagem';
import { turnoDoCliente } from './turno-cliente';

/** Até aqui a recuperação de sempre responde (mensagem nunca assumida, de 90 s a 30 min). */
export const RECUPERACAO_NORMAL_MS = 30 * 60000;
/**
 * Resposta atrasada da Anne: só para quem ainda não recebeu nada (cliente novo) ou está no meio da marcação, e só até
 * 24 h depois. Os demais ficam com a equipe ("não responder horas depois" continua valendo para eles).
 */
export const RESPOSTA_ATRASADA_ATE_MS = 24 * 3600000;
/** Resposta com mais de 30 min de atraso só sai entre 8h e 20h de São Paulo; antes disso, espera. */
export const RESPOSTA_ATRASADA_DE_HORA = 8;
export const RESPOSTA_ATRASADA_ATE_HORA = 20;
/** Turno que a Anne encerrou sem responder: a equipe é avisada depois deste tempo. */
export const ESPERA_TURNO_SEM_RESPOSTA_MS = 10 * 60000;
/** Mais antiga que isto, a mensagem já não gera aviso novo (é a mesma janela do resgate pelo WhatsApp). */
export const AVISAR_ATE_MS = 7 * 24 * 3600000;

export const PREFIXO_AVISO_SEM_RESPOSTA = 'sem-resposta:';

export type SituacaoSemResposta =
  | { tipo: 'nenhuma' }
  /** A Anne responde agora, apesar do atraso. */
  | { tipo: 'anne'; mensagemId: string; motivo: 'cliente_novo' | 'agendamento_em_andamento' }
  /** Responderia, mas é madrugada: espera as 8h. */
  | { tipo: 'esperar_horario'; mensagemId: string }
  | { tipo: 'equipe'; mensagemId: string; motivo: 'nunca_assumida' | 'turno_sem_resposta' };

/** Turno encerrado sem resposta por decisão: agradecimento, "ok", segundo cumprimento depois de uma resposta, pausa. */
const DECIDIDOS = new Set(['nao_pede_resposta', 'saudacao_repetida', 'anne_pausada']);

const NENHUMA: SituacaoSemResposta = { tipo: 'nenhuma' };

export function horaSaoPaulo(agora: number): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(new Date(agora)));
}

/** Cliente que nunca recebeu nada do escritório nesta conversa nem, quando a mensagem foi resgatada, no WhatsApp. */
function clienteNovoSemResposta(c: Conversa): boolean {
  if (c.consultaAgendada || c.agenteAna?.apresentado || c.tipoClienteAgenda === 'cadastrado') return false;
  return !c.mensagens.some(m => m.de === 'escritorio' || m.resgatada?.contatoAnterior);
}

/** Marcação em andamento: horários já oferecidos (ou escolhido) e a última fala do escritório foi da Anne. */
function agendamentoEmAndamento(c: Conversa, agora: number): boolean {
  const etapa = estadoAgendamento(c, new Date(agora)).etapa;
  if (etapa !== 'horarios_apresentados' && etapa !== 'horario_escolhido') return false;
  const ultima = [...c.mensagens].reverse().find(m => m.de === 'escritorio');
  return !!ultima && origemMensagem(ultima) === 'anne';
}

export function situacaoSemResposta(c: Conversa, agora: number, modoPadrao: AIMode = 'Automática'): SituacaoSemResposta {
  const m = ultimaParaAnne(c.mensagens);
  if (!m || m.de !== 'cliente' || m.canal !== 'ultramsg' || m.filtroComercial || m.recebidaNaPausaAnne || m.agrupadaCom) return NENHUMA;
  if (c.agenteAna?.pausa || modoEfetivo(c, modoPadrao).modo !== 'automatico') return NENHUMA;
  const t = Date.parse(m.dataHora ?? '');
  const idade = agora - t;
  if (!Number.isFinite(t) || idade > AVISAR_ATE_MS) return NENHUMA;
  // Já avisada (por esta regra ou por qualquer outra depois da mensagem) ou com resposta retida à vista da equipe.
  const avisada = (c.avisosEquipe ?? []).some(a => a.id === `${PREFIXO_AVISO_SEM_RESPOSTA}${m.id}` || a.tipo !== 'audio' && Date.parse(a.criadoEm) >= t);

  // Agradecimento e despedida não pedem resposta; "ok" e "sim" também não, a não ser que haja marcação em andamento.
  const cortesia = lerMensagemComConsulta([m.texto ?? '']).cortesia;
  const semPergunta = !!cortesia && !(cortesia === 'confirmacao' && agendamentoEmAndamento(c, agora));

  if (!m.iaExecucao && !m.iaProcessada) {
    if (idade <= RECUPERACAO_NORMAL_MS || semPergunta) return NENHUMA;
    const motivo = clienteNovoSemResposta(c) ? 'cliente_novo' as const : agendamentoEmAndamento(c, agora) ? 'agendamento_em_andamento' as const : undefined;
    if (motivo && idade <= RESPOSTA_ATRASADA_ATE_MS) {
      const h = horaSaoPaulo(agora);
      return h >= RESPOSTA_ATRASADA_DE_HORA && h < RESPOSTA_ATRASADA_ATE_HORA ? { tipo: 'anne', mensagemId: m.id, motivo } : { tipo: 'esperar_horario', mensagemId: m.id };
    }
    return avisada ? NENHUMA : { tipo: 'equipe', mensagemId: m.id, motivo: 'nunca_assumida' };
  }
  // Turno assumido e encerrado sem resposta nem aviso.
  if (m.iaExecucao?.estado === 'concluida' && idade >= ESPERA_TURNO_SEM_RESPOSTA_MS && !avisada && !semPergunta && !DECIDIDOS.has(m.iaExecucao.motivo ?? '')) {
    if (c.mensagens.some(x => x.respostaAnaDe === m.id)) return NENHUMA;
    return { tipo: 'equipe', mensagemId: m.id, motivo: 'turno_sem_resposta' };
  }
  return NENHUMA;
}

/** "15/12 às 14:05" (São Paulo). */
export function quandoChegou(iso: string | undefined): string {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return `${p['day']}/${p['month']} às ${p['hour']}:${p['minute']}`;
}

export function textoAvisoSemResposta(c: Conversa, mensagemId: string, motivo: 'nunca_assumida' | 'turno_sem_resposta'): string {
  const m = c.mensagens.find(x => x.id === mensagemId);
  const quando = quandoChegou(m?.dataHora);
  const inicio = `Mensagem do cliente${quando ? ` de ${quando}` : ''} sem resposta.`;
  if (m?.resgatada) return `${inicio} Ela chegou enquanto o MANAGER ADV estava fora do ar e foi buscada no WhatsApp depois. A Anne não respondeu: responda o cliente.`;
  return motivo === 'turno_sem_resposta'
    ? `${inicio} A Anne leu e não enviou nada. Confira se há resposta retida e responda o cliente.`
    : `${inicio} A Anne não chegou a atender a tempo. Responda o cliente.`;
}

/**
 * Aviso prioritário, uma vez por mensagem. Relê a situação: nada é gravado se a conversa mudou. Mensagem que a Anne
 * nunca leu passa antes pela triagem: robô, propaganda e notificação são marcados como sempre, sem aviso de cliente.
 */
export function avisarSemResposta(c: Conversa, agora: Date, modoPadrao: AIMode = 'Automática', limites?: LimitesCicloRobo): Conversa {
  const s = situacaoSemResposta(c, agora.getTime(), modoPadrao);
  if (s.tipo !== 'equipe') return c;
  if (s.motivo === 'nunca_assumida') {
    const turno = turnoDoCliente(c, 'ultramsg', s.mensagemId);
    const alvo = c.mensagens.filter(m => m.id === s.mensagemId);
    const d = triarMensagem({ conversa: c, mensagemId: s.mensagemId, canal: 'ultramsg', texto: turno.ids.length > 1 ? turno.texto : alvo[0]?.texto ?? '', mensagens: turno.mensagens.length ? turno.mensagens : alvo, agora, ...(limites ? { limites } : {}) });
    if (d.acao !== 'atender') return registrarTriagem(c, s.mensagemId, turno.ids, d, agora, limites?.horas);
  }
  return registrarAviso(c, { id: `${PREFIXO_AVISO_SEM_RESPOSTA}${s.mensagemId}`, tipo: 'triagem', prioridade: true, criadoEm: agora.toISOString(), texto: textoAvisoSemResposta(c, s.mensagemId, s.motivo) });
}
