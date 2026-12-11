// Simulador da Ana: cópia fiel de processarAna (src/lib/atendimento/ana.server.ts), trocando apenas
// banco, Google Calendar, envio e auditoria por versões em memória. Todas as regras vêm dos módulos reais.
// Nada aqui é usado pelo sistema real.
import { relacionamentoAna, permiteAgendaRelacionamento, protegerRelacionamentoAna, aceiteConviteAtendimentoAna } from '@/lib/atendimento/ana-relacionamento';
import { leituraMensagemAna, pedidoConsultaAna, saudacaoRepetidaAna } from '@/lib/atendimento/ana-demanda';
import { aplicarInstrucoesAgenda, automacaoSuspensa, ERRO_HORARIO_BLOQUEADO, horarioBloqueado, instrucoesParaContexto, TEXTO_AGENDA_SUSPENSA, type InstrucaoOperacional } from '@/lib/atendimento/instrucoes-operacionais';
import { decidirEncaminhamento, encaminhamentoAberto, encaminhamentoSemModelo, intencaoDaAnne, mensagemEncaminhamento, primeiroNomeCliente, processoRelacionado, registrarAvisoEncaminhamento, registrarEncaminhamento, sinaisFluxoAnne } from '@/lib/atendimento/encaminhamento-advogado';
import { CONFIG_ENCAMINHAMENTO_PADRAO } from '@/lib/atendimento/secretaria/encaminhamento-config';
import { identificarPorTelefone } from '@/lib/projuris/identificacao';
import { processosAtivosDoCliente } from '@/lib/projuris/processos';
import { SITUACAO_ATIVO_FICTICIA } from '@/lib/projuris/ficticio';
import type { Conversa } from '@/lib/mock-data';
import { newMessage, chosenSlot, formatarHorarioCliente } from '@/lib/atendimento';
import { aceiteConsultaAna, pedidoInformacoesConsultaAna, TEXTO_ENCAMINHAMENTO_AGENDA_ANA, ofertaHorariosAna, PERGUNTA_HORARIO_UNICO_ANA } from '@/lib/atendimento/ana-rules';
import { juntarRespostaAna, MOTIVO_PROMESSA_AGENDA, pedidoAdvogadaAna, semPromessaAgendaAna, violacaoOfertaAna } from '@/lib/atendimento/oferta-horarios';
import { atendimentoIniciadoAntesDoTurno, baseAtendimentoInicialAna, decidirAtendimentoInicialAna, respostaAtendimentoInicialAna } from '@/lib/atendimento/atendimento-inicial';
import { escolherReservaAna, idReservaCalendar, intervaloLivre, type ReservaCalendar } from '@/lib/atendimento/calendar-booking';
import { aceiteSemEscolhaAna, perguntaEscolhaHorarioAna, horariosCitadosAna, perguntaOpcoesAbertasAna, respostaPedidoHorariosAna } from '@/lib/atendimento/ana-rules';
import { saudacaoClienteNovo, saudacaoInicialAna, pediuNomeInicialAna,nomePrimeiroContatoAna, nomeParaHorarioPendenteAna, aplicarRegrasAna, expedienteAna, mensagemSemResposta, aceitarRespostaAna, respostaAgendaTeste, priorizarAgendamentoAna, PEDIDO_NOME_AGENDA_ANA, validarNome, type AnaResult } from '@/lib/atendimento/ana-rules';
import { aplicarAtendimentoInicialAnne, registrarNomeInformado } from '@/lib/atendimento/contato-anne';
import { nomeConfiavel, nomeRegistrado, semVocativoNaoVerificado } from '@/lib/atendimento/nome-cliente';
import { contextoPersistente, nomeConhecido, apresentacaoNome, atendimentoIniciado, cobraRetorno, registrarRetorno, resultadoRetorno, semReintroducao } from '@/lib/atendimento/ana-contexto';
// Mesmo turno do cliente e mesmo estado do agendamento da produção (30/11/2026).
import { inserirRespostaAna, instanteMensagem, turnoAnteriorDoCliente, turnoDoCliente } from '@/lib/atendimento/turno-cliente';
import { afirmaEscolhaDeHorario, escolhaDoTurno, opcoesDaPreferenciaDoTurno, escolhaMantida, estadoAgendamento, estadoParaContexto, nomeDoTurno, pedeEscolhaDeHorario, pedidoEspecificoDoTurno, recusaAgendamento, registrarFluxoAgendamento, semPedidoDeEscolha, type MotivoTransicao } from '@/lib/atendimento/fluxo-agendamento';
import { retornoIdentificadoAna, pedidoAgendaRetornoAna, mensagemRetornoAna } from '@/lib/atendimento/ana-retomada';
import { classificarAgenda, etiquetaConversa, identificarTipoCliente, classificarEntrada, telefoneAgenda, type TipoCliente } from '@/lib/atendimento/intake-rules';
import { iniciarAtendimentoAutomatico } from '@/lib/atendimento/initial-attendance';
import { horarioPermitido, DURACAO_REUNIAO, REGRAS_AGENDA_CONTEXTO } from '@/lib/atendimento/schedule-rules';
import { decidirAlteracaoConsulta, decidirCancelamentoAna, operacaoExpirada } from '@/lib/atendimento/appointment-management';
import { solicitarEmailPendente } from '@/lib/atendimento/email-rules';
import { confirmacao40Respondivel, decidirConfirmacao40, registrarRespostaConfirmacao40, respostaConfirmacao40, textoAvisoConfirmacao } from '@/lib/atendimento/confirmacao-consulta';
import { registrarAviso } from '@/lib/atendimento/avisos-equipe';
import { consultaVigente, decidirComConsultaAgendada, lerMensagemComConsulta, linkEntregavel, mensagemEquipeConsultaAgendada, perguntaRemarcarCancelar, registrarDuvidaComAlteracao, registrarPassagemConsulta, type DecisaoConsulta } from '@/lib/atendimento/intencao-consulta-agendada';
import { ROTULO_CLASSE } from '@/lib/atendimento/filtro-comercial';
import { liberarCicloRobo, pedidoDeHorarioValido, registrarTriagem, triarMensagem, type DecisaoTriagem } from '@/lib/atendimento/triagem-mensagem';
import { renderizarOficial } from '@/lib/atendimento/biblioteca/renderizar';
import { marcaModelo, nomeVerificado, pedidoRedeSocial, politicaConsultaDia, textoAgendamentoConfirmado } from '@/lib/atendimento/biblioteca/selecao';
import { emColeta, perguntaAvaliacaoDocumento, respostaDocumentoColeta } from '@/lib/atendimento/coleta';
import { hora as horaConsulta } from '@/lib/atendimento/ana-scheduling';
import { iniciarConsultaProcesso, respostaDuranteEspera, apenasInsistencia, deveConsultarProcesso, mensagemNaoCliente, interpretarRespostaRevisora, aplicarDecisao, pendencias, respostaAutorizada, CONFIG_CONSULTA_PADRAO, TEXTOS_CONSULTA, type ConfigConsultaProcesso, type PedidoProcesso, type PortasConsulta, type EntradaRedacao } from '@/lib/atendimento/consulta-processo';
import { criarProjurisFicticio, projurisFicticioPadrao, type FalhaFicticia, type ProjurisFicticio } from '@/lib/projuris/ficticio';
import { bloqueiaAgenda, pedidoHumano, pedidoHorarioEspecifico, horarioEspecificoLivre, selecionarOpcoesAmpliadasAna, janelaLeituraAgendaAna, linhaHorarioAna, listaHorariosAna, TEXTO_HORARIOS_MAIS_PROXIMOS_ANA, pedidoOutrasOpcoesAna, pedidoHorarioMaisProximoAna, pedidoHorariosAgoraAna, recusaOpcoesAna, frustracaoHorariosAna, temPreferenciaAna, limitarNomeAna, mensagemConfirmacaoAna } from '@/lib/atendimento/ana-scheduling';

export interface Treino { instrucoes: string; proibidos: string[]; exemplos: { pergunta: string; resposta: string }[] }
export interface EventoAgenda { id: string; inicio: string; fim: string; titulo: string; daAna: boolean; conversa?: string; meetUrl?: string; concluido?: boolean }
export interface Gerado { resultado: AnaResult; bruto: string; modelo?: string | undefined; tier?: string | undefined }
export type Gerador = (contexto: unknown, instrucoes: string, signal?: AbortSignal) => Promise<Gerado>;

/** O que aconteceu em um turno, para o painel de bastidores. */
export interface Turno {
  mensagemId: string;
  textoCliente: string;
  claude?: AnaResult;
  bruto?: string;
  modelo?: string | undefined;
  tier?: string | undefined;
  final?: AnaResult;
  enviada?: string;
  retida?: string;
  semResposta?: string;
  erro?: string;
  eventos: string[];
  /** Ferramentas/APIs chamadas no turno (ProJuris, agenda, revisora, redação). */
  ferramentas: string[];
  contexto?: unknown;
  ms?: number;
}

const CONTATO = '900000001';
const TELEFONE_TESTE = '11999990001';
const CONVERSA_ID = 'simulador-ana';
/** Revisora fictícia (número de teste) usada pela bateria; no sistema real vem do cofre do servidor. */
export const REVISORA_FICTICIA = '5511977770000';

function conversaInicial(perfil: 'novo' | 'cliente', id = CONVERSA_ID, telefone = TELEFONE_TESTE, nome = 'Contato de teste'): Conversa {
  return {
    id, nome, cpf: '', telefone, atendimento: 'Telegram (simulação)',
    etapa: perfil === 'novo' ? 'inicial' : 'ativo', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [],
    mensagens: [], timeline: [],
  } as unknown as Conversa;
}

/** Agenda fictícia: ocupa alguns horários dos próximos dias úteis, sempre da mesma forma para a mesma semente. */
export function agendaFicticia(now = new Date(), semente = 7): EventoAgenda[] {
  let s = semente;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const eventos: EventoAgenda[] = [];
  const base = new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  for (let d = 0; d < 24; d++) {
    const dia = new Date(base); dia.setDate(base.getDate() + d);
    const wd = dia.getDay();
    if (wd === 0 || wd === 6) continue;
    const data = `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
    // Um a três compromissos por dia; às vezes a manhã inteira ocupada.
    if (rnd() < 0.18) eventos.push({ id: `bloq-${data}-m`, inicio: new Date(`${data}T09:00:00-03:00`).toISOString(), fim: new Date(`${data}T12:00:00-03:00`).toISOString(), titulo: 'Audiência (manhã)', daAna: false });
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const slot = Math.floor(rnd() * 16); // 9h às 16h30
      const ini = new Date(`${data}T${String(9 + Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}:00-03:00`);
      const dur = rnd() < 0.3 ? 60 : 30;
      eventos.push({ id: `ev-${data}-${i}`, inicio: ini.toISOString(), fim: new Date(ini.getTime() + dur * 60000).toISOString(), titulo: ['Reunião com cliente', 'Prazo interno', 'Retorno de cliente', 'Despacho'][Math.floor(rnd() * 4)] ?? 'Compromisso', daAna: false });
    }
  }
  return eventos.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

export class SimuladorAna {
  conv: Conversa;
  treino: Treino;
  modoIA: 'Automática' | 'Sugerir' | 'Desligada' = 'Automática';
  agenda: EventoAgenda[];
  agendaFalhando = false;
  turnos: Turno[] = [];
  private seq = 0;
  readonly conversaId: string;
  readonly telefone: string;
  readonly nomeContato: string;
  readonly central: CentralRevisao;
  projuris: ProjurisFicticio;
  falhaProjuris: (() => FalhaFicticia | undefined) | undefined;
  configConsulta: ConfigConsultaProcesso;
  private redigir: (e: EntradaRedacao) => Promise<string>;
  private aguardandoAssunto = false;
  private turnoAtual: Turno | undefined;
  constructor(private gerar: Gerador, treino: Treino, perfil: 'novo' | 'cliente' = 'novo', opcoes: OpcoesSimulador = {}) {
    this.treino = treino;
    this.conversaId = opcoes.conversaId ?? CONVERSA_ID;
    this.telefone = opcoes.telefone ?? TELEFONE_TESTE;
    this.nomeContato = opcoes.nome ?? 'Contato de teste';
    this.conv = conversaInicial(perfil, this.conversaId, this.telefone, this.nomeContato);
    this.agenda = agendaFicticia();
    this.projuris = opcoes.projuris ?? projurisFicticioPadrao();
    this.falhaProjuris = opcoes.falhaProjuris;
    this.configConsulta = opcoes.configConsulta ?? CONFIG_CONSULTA_PADRAO;
    this.redigir = opcoes.redigir ?? (async () => { throw new Error('Redação indisponível: usa o rascunho padrão.'); });
    this.central = opcoes.central ?? new CentralRevisao();
  }

  reiniciar(perfil: 'novo' | 'cliente') {
    this.conv = conversaInicial(perfil, this.conversaId, this.telefone, this.nomeContato);
    this.turnos = [];
    this.aguardandoAssunto = false;
  }

  devolverParaAna() {
    this.conv = { ...this.conv, agenteAna: { ...this.conv.agenteAna, humano: false, pausa: false, erro: undefined } };
  }

  // ---------- Agenda ProJuris simulada (mesmas validações do projuris-agenda.server.ts) ----------
  // Cancelamento = concluir (exclusão não existe); recibos "pj:{código}"; o link do Meet continua existindo
  // porque um evento mínimo do Google é criado só para gerá-lo (decisão da Dra. em 04/11/2026).
  private seqCompromisso = 63200000;
  /** Instruções operacionais da equipe (mesmas regras puras do servidor: bloqueios entram como ocupados). */
  instrucoes: InstrucaoOperacional[] = [];
  private ocupados(now: Date, dias: number, tipo?: string) {
    this.turnoAtual?.ferramentas.push('agenda.consultar');
    if (this.agendaFalhando) return null;
    const fim = now.getTime() + dias * 86400000;
    return aplicarInstrucoesAgenda(this.agenda.filter(e => !e.concluido && Date.parse(e.fim) > now.getTime() && Date.parse(e.inicio) < fim).map(e => ({ start: e.inicio, end: e.fim })), this.instrucoes, now, dias, tipo);
  }
  private async reservar(conversaId: string, inicio: string, now: Date, cliente?: { nome: string; telefone: string; tipo: TipoCliente }): Promise<ReservaCalendar> {
    this.turnoAtual?.ferramentas.push('agenda.reservar');
    if (!conversaId || !Number.isFinite(Date.parse(inicio)) || Date.parse(inicio) <= now.getTime()) throw new Error('Escolha um horário futuro disponível.');
    if (!cliente?.nome.trim() || !telefoneAgenda(cliente.telefone)) throw new Error('Informe nome e telefone do cliente antes de reservar.');
    if (!horarioPermitido(inicio, cliente.tipo)) throw new Error('Horário fora da carteira de atendimento permitida.');
    // Revalidação das instruções operacionais antes de reservar (como a porta `revalidar` do servidor).
    if (horarioBloqueado(this.instrucoes, inicio, now, cliente.tipo)) throw new Error(ERRO_HORARIO_BLOQUEADO);
    if (this.agendaFalhando) throw new Error('ProJuris indisponível (falha simulada).');
    inicio = new Date(inicio).toISOString();
    const fim = new Date(Date.parse(inicio) + DURACAO_REUNIAO * 60000).toISOString();
    // Idempotência como o codigoExterno: mesma conversa + mesmo horário reutiliza o compromisso.
    const existente = this.agenda.find(e => e.daAna && !e.concluido && e.conversa === conversaId && e.inicio === inicio);
    if (existente) return { id: existente.id, inicio, fim, ...(existente.meetUrl ? { meetUrl: existente.meetUrl } : {}) };
    if (!intervaloLivre(this.agenda.filter(e => !e.concluido).map(e => ({ start: e.inicio, end: e.fim })), inicio, fim)) throw new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.');
    const id = `pj:${++this.seqCompromisso}`;
    const meetUrl = `https://meet.google.com/sim-${id.slice(3, 7)}-${id.slice(7)}`;
    this.agenda.push({ id, inicio, fim, titulo: `Consulta CS Lawyers · ${cliente.nome}`, daAna: true, conversa: conversaId, meetUrl });
    this.agenda.sort((a, b) => a.inicio.localeCompare(b.inicio));
    return { id, inicio, fim, meetUrl };
  }
  private async cancelar(conversaId: string, reserva: ReservaCalendar, autorizado: boolean) {
    this.turnoAtual?.ferramentas.push('agenda.cancelar');
    if (!autorizado) throw new Error('Cancelamento exige autorização explícita.');
    if (this.agendaFalhando) throw new Error('ProJuris indisponível (falha simulada).');
    const ev = this.agenda.find(e => e.id === reserva.id);
    if (!ev || ev.concluido) return 'ausente' as const;
    if (ev.conversa !== conversaId || ev.inicio !== new Date(reserva.inicio).toISOString()) throw new Error('Compromisso não pertence a este atendimento.');
    // Cancelamento = concluir: o compromisso permanece no histórico, fora da disponibilidade.
    this.agenda = this.agenda.map(e => e.id === reserva.id ? { ...e, concluido: true, titulo: `${e.titulo} (concluído)` } : e);
    return 'cancelado' as const;
  }
  private async remarcar(conversaId: string, anterior: ReservaCalendar, inicio: string, autorizado: boolean, now: Date, cliente?: { nome: string; telefone: string; tipo: TipoCliente }) {
    if (!autorizado) throw new Error('Remarcação exige autorização explícita.');
    if (this.agendaFalhando) throw new Error('ProJuris indisponível (falha simulada).');
    const ev = this.agenda.find(e => e.id === anterior.id);
    if (!ev || ev.concluido || ev.conversa !== conversaId) throw new Error('Consulta original indisponível para remarcação.');
    if (Date.parse(anterior.inicio) === Date.parse(inicio)) return anterior;
    const nova = await this.reservar(conversaId, inicio, now, cliente);
    try { await this.cancelar(conversaId, anterior, true); }
    catch (error) { await this.cancelar(conversaId, nova, true).catch(() => undefined); throw error; }
    return nova;
  }

  private atualizar(fn: (c: Conversa) => Conversa) { this.conv = fn(this.conv); return this.conv; }

  /** Checklist fictício (no servidor vem de checklist_itens). */
  checklist: { nome: string; recebido: boolean }[] = [];

  /** Bateria: conversa depois do Trato feito, com os itens faltantes do checklist. */
  marcarTratoFeito(faltantes: string[]) {
    this.checklist = faltantes.map(nome => ({ nome, recebido: false }));
    this.atualizar(c => ({ ...c, etapa: 'documentos', timeline: [...c.timeline, { data: new Date().toISOString(), evento: 'Trato feito · simulação' }], agenteAna: { ...c.agenteAna, apresentado: true, dados: { nome: this.nomeContato, cpf: '', assunto: '', email: '' } } }));
  }

  /** Bateria: consulta já marcada (com recibo) na agenda fictícia, para testar a confirmação do dia. */
  marcarConsultaTeste(inicio: string) {
    const id = `pj:${++this.seqCompromisso}`;
    const fim = new Date(Date.parse(inicio) + DURACAO_REUNIAO * 60000).toISOString();
    this.agenda.push({ id, inicio: new Date(inicio).toISOString(), fim, titulo: `Consulta CS Lawyers · ${this.nomeContato}`, daAna: true, conversa: this.conversaId });
    this.atualizar(c => ({ ...c, consultaAgendada: new Date(inicio).toISOString(), tipoClienteAgenda: 'novo', agenteAna: { ...c.agenteAna, apresentado: true, telefone: this.telefone, tipoCliente: 'novo', dados: { nome: this.nomeContato, cpf: '', assunto: 'Consulta', email: '' }, reservaCalendar: { id, inicio: new Date(inicio).toISOString(), fim } } }));
  }

  /** Mesma decisão da rotina do servidor (confirmacao-consulta.server.ts), com o canal do simulador. */
  rotinaConfirmacao40(agora = new Date()) {
    const c = this.conv;
    // Mesma decisão e mesma biblioteca oficial (02/08.2) e política anti-redundância da rotina do servidor.
    const decisao = decidirConfirmacao40({ consultaAgendada: c.consultaAgendada, reservaInicio: c.agenteAna?.reservaCalendar?.inicio, confirmacao40: c.agenteAna?.confirmacao40, humano: c.agenteAna?.humano, pausa: c.agenteAna?.pausa, modo: c.modoIA ?? this.modoIA, automacaoLigada: true, contatoLiberado: true, ...(c.consultaAgendada ? { politica: politicaConsultaDia(c, c.consultaAgendada, 'confirmacao', agora) } : {}) }, agora);
    if (decisao.tipo === 'enviar') {
      const idExterno = `conf40-${++this.seq}`;
      this.atualizar(x => ({ ...x, agenteAna: { ...x.agenteAna, confirmacao40: { inicio: decisao.inicio, reservadoEm: agora.toISOString(), enviadoEm: agora.toISOString(), idExterno, texto: decisao.texto, ...(decisao.modelo ? { modelo: decisao.modelo } : {}) } }, mensagens: [...x.mensagens, newMessage(decisao.texto, { autor: 'Ana · assistente virtual', canal: 'telegram', idExterno, status: 'enviada', ...(decisao.modelo ? { modeloOficial: decisao.modelo } : {}) })], timeline: [...x.timeline, { data: agora.toISOString(), evento: 'Confirmação de presença enviada pela Anne' }] }));
    } else if (decisao.tipo === 'aviso') {
      this.atualizar(x => registrarAviso({ ...x, agenteAna: { ...x.agenteAna, confirmacao40: { inicio: decisao.inicio, avisadoEm: agora.toISOString() } } }, { id: `confirmacao40:${decisao.inicio}`, tipo: 'confirmacao40', prioridade: true, criadoEm: agora.toISOString(), texto: textoAvisoConfirmacao(decisao.motivo, decisao.inicio) }));
    }
    return decisao;
  }

  /** Equivale ao webhook do Telegram + processarAna. */
  async receber(texto: string, signal?: AbortSignal, arquivo?: string, tipo?: Conversa['mensagens'][number]['tipo']): Promise<Turno> {
    const agora = new Date();
    const id = `telegram:${CONTATO}:${++this.seq}`;
    const nova = { id, de: 'cliente' as const, texto, hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }), dataHora: agora.toISOString(), ...(arquivo ? { arquivo } : {}), ...(tipo?{tipo}:/áudio|audio|ptt/i.test(arquivo??'')?{tipo:'audio' as const}:{}), canal: 'telegram', idExterno: String(this.seq) };
    this.atualizar(c => classificarEntrada({ ...(nova.tipo==='audio'?c:iniciarAtendimentoAutomatico(c)), mensagens: [...c.mensagens, nova] }));
    const turno: Turno = { mensagemId: id, textoCliente: texto, eventos: [], ferramentas: [] };
    this.turnos.push(turno);
    this.turnoAtual = turno;
    const t0 = performance.now();
    await this.processarAna(id, turno, signal);
    turno.ms = Math.round(performance.now() - t0);
    return turno;
  }

  /**
   * Várias mensagens seguidas do cliente ("14h" + "Hoje"), como o webhook depois do agrupamento: todas ficam na
   * conversa e a Anne responde uma vez só, ao turno inteiro (mesma regra da produção, turno-cliente.ts).
   */
  async receberRajada(textos: string[], signal?: AbortSignal): Promise<Turno> {
    const agora = Date.now();
    let ultimo = '';
    textos.forEach((texto, i) => {
      const quando = new Date(agora - (textos.length - 1 - i) * 1500);
      const id = `telegram:${CONTATO}:${++this.seq}`;
      ultimo = id;
      const nova = { id, de: 'cliente' as const, texto, hora: quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }), dataHora: quando.toISOString(), recebidaEm: quando.toISOString(), canal: 'telegram', idExterno: String(this.seq) };
      this.atualizar(c => classificarEntrada({ ...iniciarAtendimentoAutomatico(c), mensagens: [...c.mensagens, nova] }));
    });
    const turno: Turno = { mensagemId: ultimo, textoCliente: textos.join(' / '), eventos: [], ferramentas: [] };
    this.turnos.push(turno);
    this.turnoAtual = turno;
    const t0 = performance.now();
    await this.processarAna(ultimo, turno, signal);
    turno.ms = Math.round(performance.now() - t0);
    return turno;
  }

  private async processarAna(messageId: string, turno: Turno, signal?: AbortSignal) {
    const canal = 'telegram' as const;
    const id = this.conversaId;
    const log = (e: string) => turno.eventos.push(e);
    const telefone = this.telefone;
    const c = this.conv;
    const state = { training: this.treino };
    const mode = c.modoIA ?? this.modoIA;
    const retomada=retornoIdentificadoAna(c,messageId,canal);
    const m = c.mensagens.find(x => x.id === messageId);
    if (!m || m.iaProcessada) return;
    if(m.tipo==='audio'){turno.semResposta='Áudio guardado para a equipe, sem resposta da Anne.';return;}
    if (c.agenteAna?.humano || c.agenteAna?.pausa) { turno.semResposta = 'A conversa está com a equipe; a Ana fica em silêncio até ser devolvida.'; return; }
    // Turno do cliente, igual à produção: mensagens seguidas lidas como uma resposta só.
    const turnoCliente = turnoDoCliente(c, canal, messageId);
    const texto = turnoCliente.ids.length > 1 ? turnoCliente.texto : m.texto;
    const textosTurno = turnoCliente.textos.length ? turnoCliente.textos : [m.texto];
    if (turnoCliente.ids.length > 1) log(`Turno agrupado: ${turnoCliente.ids.length} mensagens seguidas do cliente.`);
    // Mesma triagem da produção (triagem-mensagem.ts), antes de qualquer fluxo: automática, robô, propaganda ou spam
    // ficam sem resposta, sem agenda e sem ProJuris; contato conhecido ou encaminhada vão para a equipe conferir.
    const triagem: DecisaoTriagem = triarMensagem({ conversa: c, mensagemId: messageId, canal, texto, mensagens: turnoCliente.mensagens.length ? turnoCliente.mensagens : [m] });
    if (triagem.acao !== 'atender') {
      this.atualizar(cur => registrarTriagem(cur, messageId, turnoCliente.ids, triagem));
      const rotulo = triagem.classificacao === 'atendimento' ? 'Mensagem' : ROTULO_CLASSE[triagem.classificacao];
      turno.semResposta = triagem.acao === 'ignorar' ? `${rotulo}: a Anne não responde; fica no histórico (${triagem.motivo})` : `${rotulo}: sem resposta; a equipe confere (${triagem.motivo})`;
      log(`Triagem: ${triagem.acao} · ${triagem.classificacao} · ${triagem.origem} · ${triagem.pontos} pontos`);
      return;
    }
    if (triagem.liberarCiclo) this.atualizar(cur => liberarCicloRobo(cur));
    this.atualizar(cur => ({ ...cur, mensagens: cur.mensagens.map(x => x.id === messageId ? { ...x, iaProcessada: true } : turnoCliente.ids.includes(x.id) && !x.iaProcessada ? { ...x, iaProcessada: true, agrupadaCom: messageId } : x) }));
    // Pedido de processo pendente: insistência sem texto ("??") recebe "em conferência" antes da regra de mensagem curta.
    const pendente = this.central.pendenteDe(this.conversaId);
    if (pendente && !m.arquivo && apenasInsistencia(m.texto)) { this.enviarAna(TEXTOS_CONSULTA.emConferencia); turno.enviada = TEXTOS_CONSULTA.emConferencia; turno.eventos.push(`Pedido ${pendente.codigo} em conferência: insistência sem texto.`); return; }
    const semRespostaTurno = turnoCliente.mensagens.length > 1 ? turnoCliente.mensagens.every(x => mensagemSemResposta(x.texto, !!x.arquivo)) : mensagemSemResposta(m.texto, !!m.arquivo);
    if (semRespostaTurno && !(confirmacao40Respondivel(c, 'telegram') && respostaConfirmacao40(m.texto))) { turno.semResposta = 'Mensagem curta de confirmação ("ok", "obrigado"...): a Ana não responde.'; return; }
    // Mesma regra da produção: saudação repetida na mesma sessão recebe uma resposta só.
    if (saudacaoRepetidaAna(c, messageId, canal)) { turno.semResposta = 'Saudação repetida: a Anne já respondeu à anterior (uma resposta só).'; return; }
    // O filtro comercial que ficava aqui passou para a triagem acima (10/12/2026), como na produção.
    // Pedido do Instagram/LinkedIn (modelos oficiais 10.1/10.2), igual à produção: link oficial, sem modelo.
    const social = mode === 'Automática' ? pedidoRedeSocial(m.texto) : undefined;
    const oficialSocial = social ? renderizarOficial(social, {}) : undefined;
    if (oficialSocial?.ok) {
      this.atualizar(cur => ({ ...cur, mensagens: [...cur.mensagens, newMessage(oficialSocial.texto, { autor: 'Ana · assistente virtual', canal, idExterno: `sim-${++this.seq}`, respostaAnaDe: messageId, status: 'enviada', modeloOficial: { id: oficialSocial.id, versao: oficialSocial.versao } })] }));
      turno.enviada = oficialSocial.texto;
      log(`Mensagem oficial ${oficialSocial.id}`);
      return;
    }
    let modeloUsado: { id: string; versao: number } | undefined;
    try {
      const memoria=contextoPersistente(c,canal);const history=memoria.historico;const cobranca=cobraRetorno(texto);const identidade=nomeConhecido(c,canal);const introducao=[...textosTurno].reverse().map(apresentacaoNome).find(Boolean)??'';
      const identificacao=identificarPorTelefone(telefone,this.projuris.pessoas);
      const ativos=identificacao.tipo==='unico'?processosAtivosDoCliente(this.projuris.processos,identificacao.pessoa.codigo,SITUACAO_ATIVO_FICTICIA).length:0;
      const rel=relacionamentoAna(c,telefone,canal,identificacao,ativos);
      // Mesmas regras da produção: aceite do convite a cliente da casa e carteira interna (nunca perguntada).
      const conviteAceito=!rel.consultaInicial&&aceiteConviteAtendimentoAna(m.texto,c.mensagens.filter(x=>x.canal===canal&&x.de==='escritorio').at(-1)?.texto??'');
      const permiteAgenda=permiteAgendaRelacionamento(rel,texto,c)||conviteAceito;
      const tipoCliente = conviteAceito||rel.situacao==='ativo'||rel.situacao==='em_atendimento'?'cadastrado':classificarAgenda({ persistida: c.tipoClienteAgenda, autodeclaracao: identificarTipoCliente(texto), contexto: c.agenteAna?.tipoCliente, padraoLead: c.etapa === 'inicial' }).tipo??(rel.consultaInicial?'novo':undefined);
      // Mesma decisão determinística da produção (08/12/2026): atendimento inicial decidido pelo servidor, antes do modelo.
      const inicial = decidirAtendimentoInicialAna({ modo: mode, consultaInicial: rel.consultaInicial, tipoCliente, consultaAgendada: !!c.consultaAgendada, iniciadoAntes: atendimentoIniciadoAntesDoTurno(c, canal, turnoCliente.ids.length ? turnoCliente.ids : [messageId]), retomada: !!retomada, cobranca, textos: textosTurno });
      if (inicial.inicial) log('Atendimento inicial: mensagem institucional montada pelo servidor, sem modelo.');
      else if (rel.consultaInicial && mode === 'Automática') log(`Atendimento inicial: não (${inicial.motivo}).`);
      // Mesma regra da produção: cliente ativo com dúvida/pedido vai para o advogado (mensagem fixa + pendência).
      const cfgEnc = CONFIG_ENCAMINHAMENTO_PADRAO;
      const decisaoEnc = decidirEncaminhamento({ ligado: cfgEnc.ativo && !automacaoSuspensa(this.instrucoes, 'encaminhamento_advogado'), modo: mode, situacao: rel.situacao, texto, material: !!m.arquivo || ['video','imagem','documento'].includes(m.tipo ?? ''), sinais: sinaisFluxoAnne(c, texto, canal, { retornoSim: conviteAceito, processoPendente: !!this.central.pendenteDe(this.conversaId) }), cobranca, aberto: !!encaminhamentoAberto(c, canal) });
      const nomeCadastro = identificacao.tipo === 'unico' ? identificacao.pessoa.nome : undefined;
      const encaminhar = () => this.encaminharAoAdvogado(messageId, texto, turno, { cadastrado: !!nomeCadastro, responsavel: cfgEnc.responsavel, nomeCliente: nomeCadastro || nomeConhecido(c, canal), nomeSaudacao: primeiroNomeCliente(nomeCadastro, nomeVerificado(c)),
        processo: processoRelacionado(identificacao.tipo === 'unico' ? processosAtivosDoCliente(this.projuris.processos, identificacao.pessoa.codigo, SITUACAO_ATIVO_FICTICIA) : [], c.mensagens.filter(x => x.de === 'cliente').slice(-5).map(x => x.texto)) });
      // Mesma regra da produção (10/12/2026, intencao-consulta-agendada.ts): consulta marcada não decide a intenção.
      // Com consulta vigente o servidor lê o turno antes do modelo: dúvida, pergunta ou pedido de pessoa vai de fato
      // para a equipe (texto fixo); data, horário ou link recebem os dados do recibo; cortesia, resposta curta.
      if (mode === 'Automática' && consultaVigente(c) && !m.arquivo) {
        const lerDecisao = (primeiroNome?: string) => decidirComConsultaAgendada({ textos: textosTurno, inicio: c.consultaAgendada ?? '', link: linkEntregavel(c), primeiroNome });
        let dc = lerDecisao();
        const consentimento = c.agenteAna?.confirmacaoCancelamento;
        const perguntaAberta = (confirmacao40Respondivel(c, canal) && !!respostaConfirmacao40(m.texto)) || (!!consentimento && Date.parse(consentimento.expira) > Date.now()) || !!c.agenteAna?.alteracaoConsulta || !!c.agenteAna?.horarioPendente;
        const tratar = dc.fluxo === 'equipe' || !perguntaAberta && (dc.fluxo === 'dados' || dc.fluxo === 'manter' || dc.fluxo === 'cortesia');
        log(`Consulta marcada: leitura "${dc.fluxo}" (${dc.motivo})${tratar ? ' · resposta do servidor, sem modelo' : ' · segue o fluxo de sempre'}.`);
        if (tratar) {
          if (dc.fluxo === 'equipe' && decisaoEnc) { encaminhar(); return; }
          if (dc.fluxo === 'equipe') { dc = lerDecisao(nomeVerificado(c) ?? primeiroNomeCliente(nomeCadastro)); this.passarConsultaAgendada(messageId, dc, texto, turno); return; }
          if (!dc.resposta) { turno.semResposta = 'Confirmação curta de quem tem consulta marcada: nada a responder.'; return; }
          this.atualizar(cur => ({ ...cur, mensagens: [...cur.mensagens, newMessage(dc.resposta ?? '', { autor: 'Ana · assistente virtual', canal, idExterno: `sim-${++this.seq}`, respostaAnaDe: messageId, status: 'enviada' })] }));
          turno.enviada = dc.resposta;
          return;
        }
        if (dc.avisoDuvida) this.atualizar(cur => registrarDuvidaComAlteracao(cur, messageId, texto));
      }
      if (decisaoEnc && encaminhamentoSemModelo(texto, cobranca)) { encaminhar(); return; }
      const etiqueta = etiquetaConversa(c);
      const lista: { nome: string; recebido: boolean }[] = this.checklist;
      const email = c.email || c.agenteAna?.dados?.email || '';
      const agoraTurno = new Date();
      const estadoCtx = estadoParaContexto(c, formatarHorarioCliente, agoraTurno);
      const contexto = { relacionamento:rel, continuidade:memoria.continuidade, checklist: lista, email_cadastrado: email, solicitar_email: c.etapa === 'documentos' && solicitarEmailPendente(lista as never, email), data_hora_atual: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), dentro_expediente: expedienteAna(), tipo_cliente_agenda: tipoCliente ?? 'em conferência pela equipe; não perguntar ao cliente', area_origem: etiqueta, telefone_informado: telefone ?? '', regras_agenda: REGRAS_AGENDA_CONTEXTO, modo_ia: mode, vendedor_ativo: false, cliente: {...(c.agenteAna?.dados??{}),nome:identidade}, apresentado: atendimentoIniciado(c,canal,messageId), consulta_info: !rel.consultaInicial ? {tipo:"acompanhamento"} : c.agenteAna?.reservaCalendar ? { online: true, gratuita: true, duracao_minutos: 30, reserva_confirmada: c.agenteAna.reservaCalendar.inicio } : { online: true, gratuita: true, duracao_minutos: 30 }, horarios_oferecidos: c.agenteAna?.horariosTeste ?? [], temas_proibidos_extra: state.training.proibidos, historico: history, ultima_mensagem: { texto, arquivo: m.arquivo ?? '', ...(turnoCliente.ids.length > 1 ? { mensagens_agrupadas: turnoCliente.ids.length } : {}) }, ...(estadoCtx ? { estado_agendamento: estadoCtx } : {}), exemplos: state.training.exemplos, ...(instrucoesParaContexto(this.instrucoes).length ? { instrucoes_operacionais: instrucoesParaContexto(this.instrucoes) } : {}) };
      turno.contexto = contexto;
      const g = cobranca ? {resultado:resultadoRetorno(c,canal),bruto:''} : inicial.inicial ? {resultado:baseAtendimentoInicialAna(c.agenteAna?.dados),bruto:''} : await this.gerar(contexto, state.training.instrucoes, signal);
      turno.claude = JSON.parse(JSON.stringify(g.resultado)); turno.bruto = g.bruto; turno.modelo = g.modelo; turno.tier = g.tier;
      const gerada = g.resultado;
      if (decisaoEnc && !intencaoDaAnne(gerada.intencao)) { encaminhar(); return; }
      const respostaAnterior=c.mensagens.filter(x=>x.canal===canal&&x.de==='escritorio').at(-1)?.texto??'';
      const aceiteCaptacao=rel.consultaInicial&&aceiteConsultaAna(m.texto,respostaAnterior);
      const infoComConsulta = !!c.consultaAgendada && pedidoInformacoesConsultaAna(texto);
      const raw = rel.consultaInicial&&!infoComConsulta&&!inicial.inicial?priorizarAgendamentoAna(gerada, texto, !retomada&&c.agenteAna?.resultado?.intencao === 'agendamento' && !c.consultaAgendada,respostaAnterior):{...gerada};
      if(!rel.consultaInicial&&(m.arquivo||['video','imagem','documento'].includes(m.tipo??'')))raw.intencao='documento';
      // Igual à produção (07/12/2026): o nome do modelo nunca entra.
      raw.dados_coletados.nome=identidade||introducao||'';
      if(retomada){raw.dados_coletados.nome=identidade||introducao||'';if(!pedidoAgendaRetornoAna(texto)&&raw.intencao==='agendamento')raw.intencao='duvida_geral';}
      raw.dados_coletados.email = email;
      if (conviteAceito) { raw.intencao = 'agendamento'; raw.encaminhar_humano = false; }
      // Aceite sem escolha ("Sim", "Pode ser") a horários reais em aberto responde à oferta, nunca pede a equipe (07/12/2026:
      // a saudação passou a trazer os horários; antes o "Sim" respondia a "Posso verificar os horários?" e era protegido ali).
      if (rel.consultaInicial && c.agenteAna?.agendaReal === true && (c.agenteAna.horariosTeste ?? []).some(x => Date.parse(x) > Date.now()) && !pedidoHumano(texto) && textosTurno.every(aceiteSemEscolhaAna)) { raw.encaminhar_humano = false; if (raw.intencao === 'outro') raw.intencao = 'duvida_geral'; }
      const consentCancel = c.agenteAna?.confirmacaoCancelamento;
      const pendenteCancel = !!consentCancel && consentCancel.eventoId === c.agenteAna?.reservaCalendar?.id && consentCancel.inicio === c.consultaAgendada && consentCancel.contato === telefone && Date.parse(consentCancel.expira) > Date.now();
      // Confirmação de 40 min (mesma política do servidor): "ok" confirma presença; "não" nunca cancela daqui.
      const ativa40 = confirmacao40Respondivel(c, canal);
      const resposta40 = ativa40 ? respostaConfirmacao40(m.texto) : undefined;
      const confirmou40 = resposta40 === 'sim';
      const decisaoCancel = confirmou40 ? undefined : decidirCancelamentoAna(m.texto, pendenteCancel && !ativa40);
      if (resposta40 === 'nao' && !pedidoHumano(texto)) { raw.intencao = 'agendamento'; raw.encaminhar_humano = false; }
      const alteracao = decisaoCancel === 'confirmar' ? 'cancelar' : decisaoCancel === 'remarcar' ? 'remarcar' : decisaoCancel === 'pedir' || decisaoCancel === 'manter' ? 'perguntar' : decidirAlteracaoConsulta(m.texto, !!c.consultaAgendada, c.agenteAna?.alteracaoConsulta);
      const semConsulta = decisaoCancel === 'pedir' && !c.consultaAgendada;
      if (decisaoCancel && !pedidoHumano(texto)) { raw.intencao = 'agendamento'; raw.encaminhar_humano = false; }
      if (alteracao || c.agenteAna?.alteracaoConsulta === 'remarcar') raw.intencao = 'agendamento';
      // Igual à produção (07/12/2026): pedido de informações e "falar com advogada" no primeiro contato de cliente novo
      // também recebem a saudação oficial com os horários reais.
      const consultaComAdvogada = inicial.inicial && pedidoAdvogadaAna(texto);
      const pedidoPessoa = pedidoHumano(texto) && !consultaComAdvogada;
      // Igual à produção (08/12/2026): primeiro contato = decisão determinística do atendimento inicial.
      const primeiroContato = inicial.inicial;
      if(primeiroContato){raw.intencao='agendamento';raw.encaminhar_humano=false;}
      // Igual à produção (11/12/2026): horários já oferecidos dão sentido a "não apareceu", "pode mandar novamente?".
      const ofertaAnteriorTurno = horariosCitadosAna(respostaAnterior).length > 0 || (c.agenteAna?.horariosTeste ?? []).length > 0 || (c.agenteAna?.horariosApresentados ?? []).length > 0;
      let bloqueada = !permiteAgenda||cobranca || !primeiroContato && bloqueiaAgenda(texto, raw.intencao, { ofertaAnterior: ofertaAnteriorTurno }) || pedidoPessoa;
      const oferecidos = c.agenteAna?.horariosTeste ?? [];
      // Mesmas regras da produção: escolha lida no turno inteiro, recuperação do turno que levou ao pedido do nome.
      // Um horário só oferecido ("Esse horário fica bom para você?") e o cliente aceita: é a escolha (igual à produção).
      const ofertaUnica = c.agenteAna?.agendaReal === true ? oferecidos.filter(x => Date.parse(x) > agoraTurno.getTime()) : [];
      const aceitouUnico = ofertaUnica.length === 1 && (c.mensagens.filter(x => x.canal === canal && x.de === 'escritorio').at(-1)?.texto ?? '').includes(PERGUNTA_HORARIO_UNICO_ANA) && textosTurno.every(aceiteSemEscolhaAna) ? ofertaUnica[0] : undefined;
      const escolhaTurno = escolhaDoTurno(oferecidos, textosTurno, agoraTurno) ?? aceitouUnico;
      // Igual à produção (11/12/2026): preferência com mais de uma opção oferecida pergunta só entre elas.
      const opcoesPreferencia = !escolhaTurno && !primeiroContato && !bloqueada && (!c.consultaAgendada || c.agenteAna?.alteracaoConsulta === 'remarcar') ? opcoesDaPreferenciaDoTurno(ofertaUnica, textosTurno, agoraTurno) : [];
      if (opcoesPreferencia.length > 1) { raw.encaminhar_humano = false; if (raw.intencao === 'outro') raw.intencao = 'duvida_geral'; }
      if (!bloqueada && (escolhaTurno ?? (turnoCliente.ids.length <= 1 ? chosenSlot(oferecidos, m.texto) : undefined))) raw.intencao = 'agendamento';
      const teste = true;
      const previous = c.mensagens.filter(x => x.canal === canal && x.de === 'escritorio').at(-1)?.texto ?? '';
      const turnoPedido = !c.agenteAna?.horarioPendente && /nome completo/i.test(previous) ? turnoAnteriorDoCliente(c, canal, messageId) : undefined;
      const refPedido = turnoPedido?.mensagens.at(-1);
      const recuperado = turnoPedido ? escolhaDoTurno(oferecidos, turnoPedido.textos, new Date(refPedido && Number.isFinite(instanteMensagem(refPedido)) ? instanteMensagem(refPedido) : Date.now())) : undefined;
      const pendenteSalvo = c.agenteAna?.horarioPendente ?? recuperado;
      // Horário já escolhido aguardando o nome: vale mesmo se outra mensagem entrou no meio ou se passou mais
      // tempo; a reserva revalida a disponibilidade antes de confirmar.
      const aguardaNome = !!pendenteSalvo && Date.parse(pendenteSalvo) > Date.now();
      // Igual à produção (11/12/2026): pedido de reenvio, da lista ou de horário imediato relê a agenda agora e a resposta
      // traz os horários reais mais próximos.
      const pedidoHorarios = !primeiroContato && permiteAgenda && !cobranca && !pedidoPessoa && !escolhaTurno && !aguardaNome && !decisaoCancel && alteracao !== 'cancelar' && (!c.consultaAgendada || alteracao === 'remarcar' || c.agenteAna?.alteracaoConsulta === 'remarcar') ? pedidoHorariosAgoraAna(texto, { ofertaAnterior: ofertaAnteriorTurno }) : undefined;
      if (pedidoHorarios) { raw.intencao = 'agendamento'; raw.encaminhar_humano = false; bloqueada = false; log(`Pedido de horários (${pedidoHorarios}): o servidor relê a agenda e manda os horários reais mais próximos.`); }
      const pedidoTurno = pedidoEspecificoDoTurno(textosTurno, agoraTurno);
      const trocouEscolha = aguardaNome && (!!escolhaTurno && escolhaTurno !== pendenteSalvo || !!pedidoTurno && Date.parse(pedidoTurno.iso) !== Date.parse(pendenteSalvo ?? ''));
      const podeNome = aguardaNome || !!escolhaTurno;
      const respostaNome=introducao||nomeDoTurno(textosTurno,t=>nomePrimeiroContatoAna(t,previous)||(podeNome?nomeParaHorarioPendenteAna(t):''));
      if(respostaNome&&!raw.dados_coletados.nome.trim())raw.dados_coletados.nome=respostaNome;
      // Nome escrito pelo cliente, validado (nunca o do modelo): nomeia a conversa na lista, como em produção.
      const nomeCliente = nomeConfiavel(respostaNome);
      const nomeComEscolha = !!respostaNome && !!escolhaTurno && (!aguardaNome || trocouEscolha);
      // Com escolha pendente, o nome recebido conclui o agendamento: nunca transferir para a equipe nesse passo.
      if (permiteAgenda && !cobranca && !retomada && respostaNome && (aguardaNome || nomeComEscolha) && !pedidoHumano(texto)) { raw.intencao = 'agendamento'; raw.encaminhar_humano = false; bloqueada = false; }
      const pendenteNome = !!respostaNome && aguardaNome && !trocouEscolha;
      const recebeuNome=!primeiroContato&&!pendenteNome&&!nomeComEscolha&&!!respostaNome&&!cobranca&&!pedidoAgendaRetornoAna(texto);if(recebeuNome){raw.intencao='duvida_geral';raw.encaminhar_humano=false;bloqueada=true;}
      const nome = raw.dados_coletados.nome.trim() || nomeRegistrado(c) || '';
      let horarios = (c.agenteAna?.horariosTeste ?? []).filter(s => tipoCliente && horarioPermitido(s, tipoCliente) && Date.parse(s) > Date.now());
      let agendaReal = c.agenteAna?.agendaReal === true && horarios.length > 0;
      const historicoHorarios = [...new Set([...(c.agenteAna?.horariosApresentados ?? []), ...(c.agenteAna?.agendaReal === true ? oferecidos : []), ...(c.horariosOfertados ?? []), ...(c.consultaAgendada ? [c.consultaAgendada] : [])])];
      const outras = !escolhaTurno && !opcoesPreferencia.length && pedidoOutrasOpcoesAna(texto) || decisaoCancel === 'remarcar';
      // Igual à produção (08/12/2026): recusa das opções oferecidas pede novos horários lidos agora.
      if (outras && !bloqueada && permiteAgenda && !cobranca && !c.consultaAgendada && historicoHorarios.length && recusaOpcoesAna(texto)) raw.intencao = 'agendamento';
      // Igual à produção (10/12/2026): pergunta por horário mais próximo relê a agenda e oferece os primeiros livres.
      const maisProximo = outras && !decisaoCancel && pedidoHorarioMaisProximoAna(texto);
      if (maisProximo && !bloqueada && permiteAgenda && !cobranca && !c.consultaAgendada) raw.intencao = 'agendamento';
      const repetida = (c.agenteAna?.listasHorarios ?? 0) > 0 || historicoHorarios.length > 0;
      const pedidosOutras = (c.agenteAna?.pedidosOutrasOpcoes ?? 0) + (outras && !temPreferenciaAna(texto) ? 1 : 0);
      const aceitouPendente = !!c.agenteAna?.horarioPendente && !!c.agenteAna.horarioPendenteDesde && Date.now() - Date.parse(c.agenteAna.horarioPendenteDesde) < 30 * 60000 && /^(?:sim|pode|pode marcar|sim pode|sim por favor|confirmo|confirmar)[.!\s]*$/i.test(m.texto.trim());
      // Horário citado só vale como pedido com intenção de agendar (10/12/2026), como na produção.
      const agendaEmCurso = aguardaNome || ofertaUnica.length > 0 || !!alteracao || c.agenteAna?.alteracaoConsulta === 'remarcar' || outras || conviteAceito || pedidoConsultaAna(texto);
      const horarioCitadoValido = !triagem.conteudoAutomatico && pedidoDeHorarioValido(turnoCliente.ids.length > 1 ? pedidoTurno?.texto ?? '' : m.texto, { contextoAgenda: agendaEmCurso });
      const especifico = !bloqueada && !primeiroContato && horarioCitadoValido ? (turnoCliente.ids.length > 1 ? pedidoTurno?.iso : pedidoHorarioEspecifico(m.texto)) : undefined;
      const consultaEspecifica = !!especifico && (/\?|\b(?:tem|livre|disponivel|disponível)\b/i.test(turnoCliente.ids.length > 1 ? pedidoTurno?.texto ?? '' : m.texto) || !oferecidos.some(s => Date.parse(s) === Date.parse(especifico)));
      const selecionado = pendenteNome ? pendenteSalvo : !bloqueada && !consultaEspecifica ? (aceitouPendente ? c.agenteAna?.horarioPendente : escolhaTurno ?? (turnoCliente.ids.length <= 1 ? chosenSlot([...(c.agenteAna?.horariosTeste ?? []), ...(c.horariosOfertados ?? [])], m.texto) : undefined)) : undefined;
      if (!bloqueada && (especifico || selecionado || aceitouPendente)) raw.intencao = 'agendamento';
      if(!aceiteCaptacao&&!primeiroContato&&!pendenteNome&&!selecionado&&!especifico&&!aceitouPendente&&!outras&&!pedidoHorarios&&!alteracao&&!pedidoAgendaRetornoAna(texto)&&!conviteAceito&&raw.intencao==='agendamento')raw.intencao='duvida_geral';
      const gerenciarExistente = !!c.consultaAgendada && alteracao !== 'remarcar' && c.agenteAna?.alteracaoConsulta !== 'remarcar';
      let horarioPendente: string | undefined;
      // Escolheu um dos horários oferecidos sem nome: guardar a escolha e pedir só o nome completo.
      const pedirNome = !!selecionado && !pendenteNome && !nome && !!tipoCliente && !!telefone && mode === 'Automática' && !bloqueada;
      let semPeriodo = false;
      let indisponivel = false;
      // Igual à produção (07/12/2026): agenda sem leitura ou sem horário na janela ampliada passa o atendimento à equipe.
      let agendaIndisponivel = false;
      let semHorario = false;
      let diasOferta = 15;
      let horariosLidos: string[] = [];
      // Leitura da agenda neste turno: undefined = não lida; null = falha; lista = lida (igual a `busyTurno` da produção).
      let leituraTurno: { start: string; end: string }[] | null | undefined;
      if (teste && tipoCliente && telefone && raw.intencao === 'agendamento' && !bloqueada && !selecionado && !gerenciarExistente && !semConsulta && !recebeuNome && (aceiteCaptacao || primeiroContato || nome || consultaEspecifica || conviteAceito || outras || !!pedidoHorarios || /horarios|horários/.test(texto))) {
        const busy = this.ocupados(new Date(), janelaLeituraAgendaAna(), tipoCliente);
        leituraTurno = busy;
        if (!busy) {
          log('Agenda do ProJuris sem leitura: nenhum horário oferecido; atendimento com a equipe.');
          agendaIndisponivel = true; agendaReal = false; horarios = [];
        } else {
        log('Servidor consultou a agenda (disponibilidade atual).');
        agendaReal = true;
        if (consultaEspecifica && especifico && horarioEspecificoLivre(especifico, busy, tipoCliente)) {
          horarioPendente = especifico; horarios = [especifico];
        } else {
          indisponivel = consultaEspecifica;
          // Igual à produção (10/12/2026): sempre do mais próximo; só a recusa ou outras opções tiram os já oferecidos.
          const opcoes = selecionarOpcoesAmpliadasAna(busy, new Date(), tipoCliente, primeiroContato ? '' : texto, primeiroContato ? [] : historicoHorarios, !primeiroContato && outras);
          horarios = opcoes.slots; semPeriodo = opcoes.semPeriodo; diasOferta = opcoes.diasUteis;
          semHorario = primeiroContato && !horarios.length;
        }
        horariosLidos = horarios;
        }
      }
      // Igual à produção (08/12/2026): no atendimento inicial a resposta é montada só pelo servidor.
      const r = primeiroContato ? respostaAtendimentoInicialAna(raw, { horarios, agendaReal, agendaIndisponivel, semHorario, urgente: inicial.urgente }) : saudacaoClienteNovo(aplicarRegrasAna(raw, mode, texto, state.training.proibidos, { teste, horarios, ultimaResposta: previous, agendaReal, tipoCliente, nome, telefone, consultaInicial:rel.consultaInicial&&!infoComConsulta, consultaComAdvogada, emailPendente: c.etapa === 'documentos' && solicitarEmailPendente(lista as never, email) }), texto, { apresentado: !primeiroContato, tipoCliente, horarios, agendaReal, agendaIndisponivel, semHorario });
      // Consulta de processo (fase de testes, com aprovação): mesmo módulo do servidor, ProJuris fictício.
      if (await this.fluxoProcesso(m.texto, raw.intencao, r, turno)) return;
      // A resposta é a saudação oficial (antes lido por pediuNomeInicialAna, que desde 07/12/2026 só reconhece pedido de nome).
      const saudou=saudacaoInicialAna(r.mensagem);
      const opcoesAbertas=c.agenteAna?.agendaReal===true?(c.agenteAna.horariosTeste??[]).filter(x=>Date.parse(x)>Date.now()):[];
      // Igual à produção (11/12/2026): com opções em aberto, a pergunta as escreve de novo.
      if(recebeuNome&&mode==='Automática'&&!r.encaminhar_humano&&!r.urgente){r.acao='enviar';r.motivo_aprovacao='';r.mensagem=opcoesAbertas.length?`Obrigada, ${nome}. ${perguntaOpcoesAbertasAna(opcoesAbertas)}`:`Obrigada, ${nome}. Vou manter o contexto do seu atendimento.`;r.proximo_passo='Nome recebido; aguardar escolha dos horários já oferecidos.';}
      // Igual à produção (07/12/2026): aceite sem escolha depois de horários reais oferecidos pergunta qual deles.
      if(!primeiroContato&&!pedidoHorarios&&mode==='Automática'&&permiteAgenda&&!cobranca&&!pedidoHumano(texto)&&!r.encaminhar_humano&&!r.urgente&&!recebeuNome&&!respostaNome&&!selecionado&&!especifico&&!aceitouPendente&&!pendenteSalvo&&!horarioPendente&&!c.consultaAgendada&&!alteracao&&!decisaoCancel&&!outras&&opcoesAbertas.length>=2&&textosTurno.every(aceiteSemEscolhaAna)){r.acao='enviar';r.motivo_aprovacao='';r.mensagem=perguntaEscolhaHorarioAna(opcoesAbertas);r.proximo_passo='Aceite sem escolha; aguardar qual dos horários oferecidos fica melhor.';}
      if(opcoesPreferencia.length>1&&!pedidoHorarios&&mode==='Automática'&&permiteAgenda&&!cobranca&&!pedidoHumano(texto)&&!r.encaminhar_humano&&!r.urgente&&!recebeuNome&&!selecionado&&!especifico&&!aceitouPendente&&!horarioPendente&&!decisaoCancel&&!agendaIndisponivel){r.acao='enviar';r.motivo_aprovacao='';r.mensagem=`Perfeito! 😊 ${perguntaOpcoesAbertasAna(opcoesPreferencia)}`;r.proximo_passo='Preferência com mais de uma opção; aguardar qual dos horários oferecidos fica melhor.';log(`Preferência com ${opcoesPreferencia.length} opções oferecidas: pergunta entre elas`);}
      if(aceiteCaptacao&&agendaReal&&!nome&&!r.encaminhar_humano){r.acao=mode==='Automática'?'enviar':mode==='Sugerir'?'rascunho':'nenhuma';r.motivo_aprovacao='';}
      if(agendaIndisponivel&&!saudacaoInicialAna(r.mensagem)&&r.intencao==='agendamento'&&!r.encaminhar_humano){r.acao=mode==='Automática'?'enviar':mode==='Sugerir'?'rascunho':'nenhuma';r.motivo_aprovacao='';r.encaminhar_humano=true;r.mensagem=TEXTO_ENCAMINHAMENTO_AGENDA_ANA;r.proximo_passo='Agenda do ProJuris sem leitura (nem cópia recente); nenhum horário oferecido. Equipe: oferecer horários conferidos no ProJuris.';}
      if (pedirNome && selecionado && !r.encaminhar_humano && !r.urgente) { horarioPendente = selecionado; r.acao = 'enviar'; r.intencao = 'agendamento'; r.motivo_aprovacao = ''; r.mensagem = PEDIDO_NOME_AGENDA_ANA; r.proximo_passo = 'Horário escolhido; aguardar nome completo para reservar.'; }
      if (!saudou && !recebeuNome && agendaReal && !selecionado && !horarioPendente && !gerenciarExistente && r.acao === 'enviar' && r.intencao === 'agendamento' && !r.motivo_aprovacao) {
        r.mensagem = listaHorariosAna(horarios, new Date(), repetida);
        if (frustracaoHorariosAna(texto) && horarios.length) r.mensagem = r.mensagem.replace(/^[^\n]+/, 'Desculpe! Aqui vão opções diferentes:');
        if (maisProximo && horarios.length) r.mensagem = r.mensagem.replace(/^[^\n]+/, TEXTO_HORARIOS_MAIS_PROXIMOS_ANA);
        if (outras && pedidosOutras >= 2 && !temPreferenciaAna(texto) && horarios.length) r.mensagem = r.mensagem.replace('Qual fica melhor para você? Se preferir, me diga outro dia ou horário.', 'Prefere algum dia da semana ou período, manhã ou tarde?');
      }
      // Igual à produção (11/12/2026): pedido de horários respondido com os horários lidos agora, em texto simples; lida
      // sem horário livre, o atendimento passa para a equipe.
      if (pedidoHorarios && agendaReal && !semPeriodo && !horarioPendente && !r.encaminhar_humano && !r.urgente) {
        if (horariosLidos.length) { r.mensagem = respostaPedidoHorariosAna(horariosLidos); r.proximo_passo = horariosLidos.length === 1 ? 'Pedido de horários: único horário real livre reenviado; aguardar o aceite.' : 'Pedido de horários: horários reais mais próximos reenviados; aguardar a escolha.'; }
        else { semHorario = true; r.mensagem = TEXTO_ENCAMINHAMENTO_AGENDA_ANA; r.encaminhar_humano = true; r.proximo_passo = 'Pedido de horários sem horário livre na agenda do ProJuris (45 dias úteis); atendimento com a equipe. Equipe: oferecer um horário ao cliente.'; }
        r.intencao = 'agendamento';
        if (mode === 'Automática') { r.acao = 'enviar'; r.motivo_aprovacao = ''; }
      }
      if (horarioPendente && !pedirNome && mode === 'Automática' && !r.encaminhar_humano && !r.motivo_aprovacao) { r.acao = 'enviar'; r.mensagem = `${linhaHorarioAna(horarioPendente)} está livre. Posso marcar para você?`; r.proximo_passo = 'Aguardar aceite explícito e nome completo para reservar o horário consultado.'; }
      // Mesmas proteções da produção: nunca afirmar escolha não gravada; escolha gravada nunca é perguntada de novo.
      if (!selecionado && !horarioPendente && !pendenteNome && !aguardaNome && afirmaEscolhaDeHorario(r.mensagem)) { r.mensagem = opcoesAbertas.length ? perguntaOpcoesAbertasAna(opcoesAbertas) : 'Qual horário fica melhor para você?'; r.proximo_passo = 'Escolha de horário não reconhecida; aguardar escolha.'; }
      const escolhaVigente = aguardaNome && !trocouEscolha && !outras && !recusaAgendamento(texto) && !indisponivel && !semPeriodo;
      if (escolhaVigente && pendenteSalvo && r.acao === 'enviar' && !r.encaminhar_humano && pedeEscolhaDeHorario(r.mensagem)) {
        const resto = semPedidoDeEscolha(r.mensagem);
        r.mensagem = nome ? resto || `Seu horário continua anotado: ${formatarHorarioCliente(pendenteSalvo)}.` : [resto, 'Para registrar na agenda, qual é o seu nome completo?'].filter(Boolean).join('\n\n');
        r.proximo_passo = 'Horário escolhido mantido; aguardar o nome completo para reservar.';
        log('Retrocesso bloqueado: a resposta pedia de novo um horário já escolhido.');
      }
      if (indisponivel && r.acao === 'enviar') r.mensagem = `Esse horário não está disponível.\n\n${r.mensagem}`;
      if(identidade&&/qual (?:[ée] )?(?:o )?seu nome|como (?:você|voce) se chama/i.test(r.mensagem)){r.mensagem='Já tenho seu nome registrado. Vou continuar a partir da sua solicitação.';}
      if (semPeriodo && r.acao === 'enviar') r.mensagem = `Não encontrei novas opções livres nesse período nos próximos ${diasOferta} dias úteis. Quer que a equipe entre em contato com você?`;
      if(cobranca)Object.assign(r,resultadoRetorno(c,canal));
      const gerenciar = teste && mode === 'Automática' && !r.encaminhar_humano && !r.motivo_aprovacao && !!c.consultaAgendada;
      const cancelar = gerenciar && decisaoCancel === 'confirmar' && pendenteCancel;
      const naoNaConfirmacao = resposta40 === 'nao' && !pedidoHumano(texto) && !decisaoCancel;
      // Igual à produção (10/12/2026): só com pedido de alteração do cliente neste turno.
      const pedidoAlteracaoTurno = alteracao === 'perguntar' || naoNaConfirmacao || !!selecionado || !!especifico || outras;
      const perguntar = gerenciar && !confirmou40 && !cancelar && alteracao !== 'remarcar' && c.agenteAna?.alteracaoConsulta !== 'remarcar' && pedidoAlteracaoTurno;
      if (perguntar && naoNaConfirmacao) r.acao = 'enviar';
      if (confirmou40 && mode === 'Automática' && c.consultaAgendada && !pedidoHumano(texto)) { r.acao = 'enviar'; r.motivo_aprovacao = ''; r.encaminhar_humano = false; r.mensagem = `Presença confirmada! Sua consulta continua hoje, às ${horaConsulta(c.consultaAgendada)}.`; r.proximo_passo = 'Cliente confirmou presença pela confirmação de 40 minutos.'; }
      if (perguntar) { r.mensagem = `Você já tem uma consulta marcada para ${formatarHorarioCliente(c.consultaAgendada ?? '')}. Deseja remarcar ou cancelar esse agendamento?`; r.proximo_passo = 'Aguardar autorização do cliente para cancelar ou remarcar.'; }
      if (gerenciar && decisaoCancel === 'pedir') { r.mensagem = `Quer mesmo cancelar a sua consulta de ${formatarHorarioCliente(c.consultaAgendada ?? '').toLowerCase()}? Se preferir, posso remarcar para outro dia.`; r.proximo_passo = 'Aguardar confirmação explícita posterior para cancelar esta consulta.'; }
      if (gerenciar && decisaoCancel === 'manter') { r.mensagem = `Combinado, sua consulta continua marcada para ${formatarHorarioCliente(c.consultaAgendada ?? '').toLowerCase()}.`; r.proximo_passo = 'Consulta mantida por escolha do cliente.'; }
      if (semConsulta && !primeiroContato && mode === 'Automática' && !pedidoHumano(texto)) { r.acao = 'enviar'; r.motivo_aprovacao = ''; r.encaminhar_humano = false; r.mensagem = 'Não encontrei consulta marcada por aqui. Quer marcar uma?'; r.proximo_passo = 'Aguardar interesse em novo agendamento.'; }
      if (cancelar) { r.mensagem = ''; r.proximo_passo = 'Cancelar consulta somente após validar o recibo do atendimento.'; }
      Object.assign(r,protegerRelacionamentoAna(r,rel,m,mode,permiteAgenda,c));
      // Concierge de coleta (mesma política do servidor). No simulador, o anexo recebido conta como guardado.
      if (mode === 'Automática' && emColeta(c) && !r.urgente && !pedidoHumano(texto) && !cobranca) {
        if (m.arquivo) { const resp = respostaDocumentoColeta({ temRecibo: true, faltantes: lista.filter(i => !i.recebido).map(i => i.nome), textoCliente: m.texto }); Object.assign(r, { acao: 'enviar', motivo_aprovacao: '', intencao: 'documento', mensagem: resp.mensagem, encaminhar_humano: resp.humano, proximo_passo: resp.proximo }); }
        else if (perguntaAvaliacaoDocumento(m.texto)) Object.assign(r, { acao: 'enviar', motivo_aprovacao: '', intencao: 'documento', encaminhar_humano: true, mensagem: 'Quem confere se o documento atende é a equipe. Vou pedir para olharem e te retornam por aqui.', proximo_passo: 'Cliente perguntou se o documento serve: equipe avaliar e responder.' });
      }
      // Trava da oferta (igual à produção, 07/12/2026): nada de promessa de retorno, consulta narrada ou pergunta de horário
      // sem opções. Cliente novo sem consulta recebe os horários reais; sem leitura ou sem horário, vai para a equipe.
      const leadSemConsulta = rel.consultaInicial && tipoCliente === 'novo' && !c.consultaAgendada;
      const pediuConsultaTurno = !recusaAgendamento(texto) && (pedidoConsultaAna(texto) || leituraMensagemAna(texto) === 'nova_demanda');
      // Igual à produção (11/12/2026): pedido de horários sem horário na resposta e falta de horário sem leitura boa.
      const extraOferta = { pediuHorarios: !!pedidoHorarios, ...(leituraTurno === null || leituraTurno === undefined && (r.intencao === 'agendamento' || !!pedidoHorarios) ? { agendaLida: false } : Array.isArray(leituraTurno) ? { agendaLida: true } : {}) };
      const violacao = r.acao === 'enviar' && !r.encaminhar_humano && !r.urgente ? violacaoOfertaAna(r.mensagem, { lead: leadSemConsulta, opcoesAbertas: opcoesAbertas.length, pedido: pediuConsultaTurno, ...extraOferta }) : undefined;
      let ofertaGarantida = false;
      let promessaRetida = false;
      if (violacao) {
        const resto = semPromessaAgendaAna(r.mensagem, leadSemConsulta, pediuConsultaTurno, extraOferta);
        const podeOferecer = (leadSemConsulta || !!pedidoHorarios && !c.consultaAgendada) && mode === 'Automática' && teste && !!telefone && permiteAgenda && !cobranca && !selecionado && !horarioPendente && !pendenteSalvo && !gerenciar;
        if (podeOferecer && tipoCliente) {
          const busy = agendaReal && horariosLidos.length ? undefined : this.ocupados(new Date(), janelaLeituraAgendaAna(), tipoCliente);
          const slots = busy === undefined ? horariosLidos : busy ? selecionarOpcoesAmpliadasAna(busy, new Date(), tipoCliente, '', historicoHorarios, false).slots : [];
          if (slots.length) {
            r.mensagem = juntarRespostaAna(resto, ofertaHorariosAna(slots, new Date())); r.intencao = 'agendamento'; r.motivo_aprovacao = '';
            r.proximo_passo = slots.length === 1 ? 'Aguardar o aceite do único horário real oferecido; pedir o nome completo depois.' : 'Aguardar escolha de um dos horários reais oferecidos; pedir o nome completo depois.';
            horarios = slots; horariosLidos = slots; agendaReal = true; ofertaGarantida = true;
          } else {
            r.mensagem = juntarRespostaAna(resto, TEXTO_ENCAMINHAMENTO_AGENDA_ANA); r.intencao = 'agendamento'; r.motivo_aprovacao = ''; r.encaminhar_humano = true;
            if (busy === null) { agendaIndisponivel = true; agendaReal = false; } else semHorario = true;
            r.proximo_passo = busy === null ? 'Agenda do ProJuris sem leitura (nem cópia recente); atendimento com a equipe. Equipe: oferecer horários conferidos no ProJuris.' : 'Nenhum horário livre na agenda do ProJuris na janela ampliada; atendimento com a equipe. Equipe: oferecer um horário ao cliente.';
          }
        } else {
          r.acao = 'rascunho'; r.motivo_aprovacao = MOTIVO_PROMESSA_AGENDA; promessaRetida = true;
          r.proximo_passo = 'Equipe: a resposta retida prometia retorno ou consulta da agenda sem horário; responder ao cliente.';
        }
        log(`Trava da oferta: ${violacao} → ${ofertaGarantida ? 'horários reais oferecidos' : promessaRetida ? 'resposta retida' : 'atendimento com a equipe'}.`);
      }
      // Trava (igual à produção, 10/12/2026): "remarcar ou cancelar?" só com pedido de alteração do cliente neste turno.
      const alteracaoNoTurno = pedidoAlteracaoTurno || !!alteracao || !!decisaoCancel || c.agenteAna?.alteracaoConsulta === 'remarcar' || !!c.agenteAna?.confirmacaoCancelamento;
      if (c.consultaAgendada && mode === 'Automática' && r.acao === 'enviar' && !alteracaoNoTurno && perguntaRemarcarCancelar(r.mensagem)) {
        log('Trava: a resposta perguntava se o cliente quer remarcar ou cancelar sem pedido dele; nada saiu do modelo e a conversa foi para a equipe.');
        this.passarConsultaAgendada(messageId, { fluxo: 'equipe', leitura: lerMensagemComConsulta(textosTurno), motivoEquipe: 'modelo', resposta: mensagemEquipeConsultaAgendada(nomeVerificado(c) ?? primeiroNomeCliente(nomeCadastro)), motivo: 'trava_pergunta_alteracao' }, texto, turno);
        turno.final = r;
        return;
      }
      const ofertaPedido = !!pedidoHorarios && agendaReal && horariosLidos.length > 0 && !r.encaminhar_humano;
      const agendaBase =saudou || ofertaGarantida || ofertaPedido ? {slots:horarios,selected:undefined} : !agendaIndisponivel && !recebeuNome && !horarioPendente && !bloqueada && !perguntar && !cancelar && !semConsulta && teste && tipoCliente && telefone && r.intencao === 'agendamento' && r.acao === 'enviar' ? respostaAgendaTeste(texto, horarios, new Date(), agendaReal, tipoCliente, repetida) : undefined;
      const agenda = agendaBase && !saudou && turnoCliente.ids.length > 1 ? { ...agendaBase, selected: selecionado } : agendaBase;
      // Escolha gravada que continua valendo (mesma regra da produção).
      const novaOferta = !!agenda && agendaReal && !pendenteNome;
      const recusou = recusaAgendamento(texto);
      const mantida = escolhaMantida({ pendente: pendenteSalvo, desde: c.agenteAna?.horarioPendente ? c.agenteAna.horarioPendenteDesde : agoraTurno.toISOString(), agora: agoraTurno, substituida: trocouEscolha || !!horarioPendente, descartada: outras || recusou || novaOferta || alteracao === 'cancelar' || cancelar });
      const expirou = !!c.agenteAna?.horarioPendente && Date.parse(c.agenteAna.horarioPendente) <= agoraTurno.getTime();
      const motivoFluxo: MotivoTransicao = horarioPendente && !aguardaNome ? 'escolha' : horarioPendente || trocouEscolha || outras || alteracao === 'remarcar' || c.agenteAna?.alteracaoConsulta === 'remarcar' || novaOferta && aguardaNome ? 'alteracao_cliente' : recusou ? 'recusa_cliente' : expirou ? 'expirado' : alteracao === 'cancelar' || cancelar ? 'cancelamento' : mantida.horario && !c.agenteAna?.horarioPendente ? 'escolha_recuperada' : respostaNome ? 'nome' : agenda && agendaReal ? 'oferta' : 'atualizacao';
      let accepted = false;
      this.atualizar(current => {
        accepted = false;
        if (!aceitarRespostaAna(messageId, current.mensagens.at(-1)?.id, current.agenteAna)) return current;
        accepted = true;
        const base=cobranca?registrarRetorno(current,canal,messageId,'simulador-responsavel'):current;
        const novoPendente = horarioPendente ?? (aceitouPendente ? c.agenteAna?.horarioPendente : mantida.horario);
        const novoDesde = horarioPendente ? new Date().toISOString() : aceitouPendente ? c.agenteAna?.horarioPendenteDesde : mantida.desde;
        let comAvisos: Conversa = base;
        if (agendaIndisponivel) comAvisos = registrarAviso(comAvisos, { id: `agenda-indisponivel:${messageId}`, tipo: 'projuris', prioridade: true, criadoEm: new Date().toISOString(), texto: 'A agenda do ProJuris não pôde ser lida (nem havia cópia recente): a Anne não ofereceu horário e passou o atendimento para a equipe. Oferecer horários conferidos no ProJuris.' });
        if (semHorario) comAvisos = registrarAviso(comAvisos, { id: `agenda-sem-horario:${messageId}`, tipo: 'projuris', prioridade: true, criadoEm: new Date().toISOString(), texto: 'Cliente novo pediu atendimento e a agenda do ProJuris não tem horário livre nos próximos 45 dias úteis: a Anne passou o atendimento para a equipe. Oferecer um horário ao cliente.' });
        if (promessaRetida) comAvisos = registrarAviso(comAvisos, { id: `promessa-agenda:${messageId}`, tipo: 'triagem', prioridade: true, criadoEm: new Date().toISOString(), texto: 'Resposta da Anne retida: prometia retorno ou consulta da agenda sem oferecer horário. Conferir e responder ao cliente.' });
        return registrarFluxoAgendamento(registrarNomeInformado({ ...comAvisos, ...(rel.situacao==='ativo'&&identificacao.tipo==='unico'?{tipoClienteAgenda:'cadastrado' as const}:{}), ...(current.etiquetaAcao || etiqueta === 'sem' ? {} : { etiquetaAcao: etiqueta }), agenteAna: { ...current.agenteAna, ...(gerenciar && alteracao === 'remarcar' && current.agenteAna?.reservaCalendar ? { alteracaoConsulta: 'remarcar' as const, autorizacaoRemarcacao: { eventoId: current.agenteAna.reservaCalendar.id, inicio: current.agenteAna.reservaCalendar.inicio, contato: telefone, expira: new Date(Date.now() + 30 * 60000).toISOString() } } : {}), tipoCliente, telefone, horarioPendente: novoPendente, horarioPendenteDesde: novoPendente ? novoDesde : undefined, ...(horarioPendente ? { horariosTeste: [horarioPendente], agendaReal: true } : {}), ...(agenda && agendaReal ? { horariosTeste: agenda.slots, agendaReal } : {}), resultado: r, dados: { ...(current.agenteAna?.dados ?? { nome: '', cpf: '', assunto: '', email: '' }), ...Object.fromEntries(Object.entries(r.dados_coletados).filter(([, v]) => v)) }, humano: r.encaminhar_humano, urgente: r.urgente || current.agenteAna?.urgente || false, motivo: r.motivo_aprovacao, proximoPasso: r.proximo_passo, erro: undefined }, iaRetida: r.acao === 'rascunho' ? r.mensagem : current.iaRetida } as Conversa, nomeCliente, messageId), motivoFluxo, new Date(), turnoCliente.ids.length, estadoAgendamento(c, agoraTurno).etapa);
      });
      if (!accepted) return;
      if (resposta40) this.atualizar(x => registrarRespostaConfirmacao40(x, resposta40));
      if (decisaoCancel === 'manter' || decisaoCancel === 'remarcar') this.atualizar(x => ({ ...x, agenteAna: { ...x.agenteAna, confirmacaoCancelamento: undefined, ...(decisaoCancel === 'manter' ? { alteracaoConsulta: undefined, autorizacaoRemarcacao: undefined, horarioPendente: undefined, horarioPendenteDesde: undefined } : {}) } }));
      if (r.acao === 'enviar' && (r.mensagem.trim() || cancelar)) {
        const current = this.conv;
        let escolhido: string | undefined;
        if (cancelar) {
          try {
            const reserva = current.agenteAna?.reservaCalendar;
            if (!reserva || reserva.inicio !== current.consultaAgendada) throw new Error('Consulta sem recibo verificável; equipe deve conferir antes de cancelar.');
            const consent = current.agenteAna?.confirmacaoCancelamento;
            if (!consent || consent.eventoId !== reserva.id || consent.inicio !== reserva.inicio || consent.contato !== telefone || Date.parse(consent.expira) <= Date.now()) throw new Error('Confirmação de cancelamento inválida ou vencida.');
            if (current.agenteAna?.operacaoConsulta && !operacaoExpirada(current.agenteAna.operacaoConsulta)) throw new Error('Alteração já em andamento.');
            const resultado = await this.cancelar(id, reserva, true);
            log(resultado === 'ausente' ? 'Agenda: compromisso já não existia (ausente).' : 'Agenda: compromisso CANCELADO (convidados notificados).');
            r.mensagem = `Pronto, sua consulta de ${formatarHorarioCliente(reserva.inicio).toLowerCase()} foi cancelada. Se quiser marcar outro dia, é só me chamar.`;
            r.proximo_passo = resultado === 'ausente' ? 'Consulta retirada do atendimento; o compromisso já não estava na agenda conectada. Equipe: conferir outras agendas.' : 'Consulta cancelada com autorização do cliente.';
            this.atualizar(x => ({ ...x, consultaAgendada: undefined, horariosOfertados: [], agenteAna: { ...x.agenteAna, confirmacaoCancelamento: undefined, operacaoConsulta: undefined, reservaCalendar: undefined, alteracaoConsulta: undefined, autorizacaoRemarcacao: undefined, horarioPendente: undefined, horarioPendenteDesde: undefined, horariosTeste: [], agendaReal: false, resultado: r, proximoPasso: r.proximo_passo } }));
          } catch (error) {
            log(`Falha ao cancelar: ${(error as Error).message}`);
            r.mensagem = 'Não consegui cancelar agora. Deixei registrado e a equipe vai confirmar com você.'; r.encaminhar_humano = true; r.proximo_passo = 'Equipe: conferir falha de cancelamento; consulta não confirmada como cancelada.';
            this.atualizar(x => ({ ...x, agenteAna: { ...x.agenteAna, operacaoConsulta: undefined, humano: true, resultado: r, erro: 'Falha ao cancelar; conferir agenda.', proximoPasso: r.proximo_passo } }));
          }
        }
        const ofertasEquipe = (current.horariosOfertados ?? []).filter(s => tipoCliente && horarioPermitido(s, tipoCliente) && Date.parse(s) > Date.now());
        escolhido = escolherReservaAna({ texto: m.texto, selecionado, horarios: agendaReal ? [...(c.agenteAna?.horariosTeste ?? []), ...ofertasEquipe] : ofertasEquipe, real: agendaReal || ofertasEquipe.length > 0, tipoCliente, teste: true, modo: current.modoIA ?? this.modoIA, bloqueado: !permiteAgenda || pedirNome || (bloqueada && !pendenteNome) || consultaEspecifica || cancelar || perguntar || !tipoCliente || !nome || !telefone || r.intencao !== 'agendamento' || r.encaminhar_humano || !!r.motivo_aprovacao });
        if (escolhido) {
          if (current.consultaAgendada && current.agenteAna?.alteracaoConsulta !== 'remarcar') {
            r.mensagem = `Você já tem uma consulta marcada para ${formatarHorarioCliente(current.consultaAgendada)}. Deseja remarcar ou cancelar esse agendamento?`;
            r.proximo_passo = 'Aguardar autorização para alteração da consulta.';
          } else {
            try {
              const cliente = { nome, telefone: telefone ?? '', tipo: tipoCliente ?? 'novo' as TipoCliente };
              if (current.consultaAgendada) {
                const consent = current.agenteAna?.autorizacaoRemarcacao;
                if (!current.agenteAna?.reservaCalendar || !consent || consent.eventoId !== current.agenteAna.reservaCalendar.id || consent.inicio !== current.consultaAgendada || consent.contato !== telefone || Date.parse(consent.expira) <= Date.now()) throw new Error('Remarcação sem autorização vigente para esta consulta.');
              }
              const reserva = current.consultaAgendada && current.agenteAna?.reservaCalendar ? await this.remarcar(id, current.agenteAna.reservaCalendar, escolhido, true, new Date(), cliente) : await this.reservar(id, escolhido, new Date(), cliente);
              log(current.consultaAgendada ? 'Agenda: REMARCADA (novo criado antes de excluir o antigo).' : 'Agenda: consulta RESERVADA com Meet (link simulado).');
              // Modelo oficial 08.1 quando compatível; senão a confirmação aprovada anterior (com o link do Meet).
              const agendado = textoAgendamentoConfirmado(reserva, nome, new Date());
              modeloUsado = marcaModelo(agendado);
              r.mensagem = agendado.texto;
              r.proximo_passo = 'Consulta reservada automaticamente no Google Calendar.';
              this.atualizar(x => registrarFluxoAgendamento(aplicarAtendimentoInicialAnne({ ...x, consultaAgendada: reserva.inicio, horariosOfertados: [], agenteAna: { ...x.agenteAna, operacaoConsulta: undefined, reservaCalendar: reserva, alteracaoConsulta: undefined, autorizacaoRemarcacao: undefined, horariosTeste: [], horarioPendente: undefined, horarioPendenteDesde: undefined, consultaTeste: undefined, resultado: r, proximoPasso: r.proximo_passo } }, reserva, cliente.tipo), 'reserva'));
            } catch (error) {
              log(`Falha na reserva: ${(error as Error).message}`);
              // Horário bloqueado por instrução operacional depois de oferecido: novas opções conferidas (igual à produção).
              const porInstrucao = (error as Error).message === ERRO_HORARIO_BLOQUEADO;
              if (porInstrucao || (error as Error).message === 'Esse horário acabou de ficar ocupado. Escolha outro horário.') {
                const busy = this.ocupados(new Date(), janelaLeituraAgendaAna(), tipoCliente ?? 'novo');
                const novas = busy ? selecionarOpcoesAmpliadasAna(busy, new Date(), tipoCliente ?? 'novo', '', escolhido ? [escolhido] : [], true).slots : [];
                const encaminhada = !novas.length && !(porInstrucao && busy);
                r.mensagem = porInstrucao && busy && !novas.length ? TEXTO_AGENDA_SUSPENSA : `${porInstrucao ? 'Esse horário não está mais disponível.' : 'Esse horário acabou de ser ocupado.'}\n\n${novas.length ? listaHorariosAna(novas) : TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`;
                r.proximo_passo = novas.length ? 'Aguardar escolha das novas opções verificadas.' : 'Horário escolhido ficou ocupado e não há outro conferido. Equipe: oferecer horários conferidos no ProJuris.';
                if (encaminhada) r.encaminhar_humano = true;
                this.atualizar(x => registrarFluxoAgendamento({ ...(encaminhada ? registrarAviso(x, { id: `${busy ? 'agenda-sem-horario' : 'agenda-indisponivel'}:${messageId}`, tipo: 'projuris', prioridade: true, criadoEm: new Date().toISOString(), texto: 'O horário escolhido pelo cliente ficou ocupado e não há outro conferido: a Anne passou o atendimento para a equipe.' }) : x), agenteAna: { ...x.agenteAna, operacaoConsulta: undefined, horarioPendente: undefined, horarioPendenteDesde: undefined, horariosTeste: novas, agendaReal: novas.length > 0, resultado: r, ...(encaminhada ? { humano: true } : {}), horariosApresentados: [...new Set([...(x.agenteAna?.horariosApresentados ?? []), ...novas])] } }, 'indisponivel'));
              } else {
              r.mensagem = 'Não consegui concluir a reserva na agenda. Deixei a situação registrada para a equipe verificar; não considere o horário confirmado por esta mensagem.';
              r.proximo_passo = 'Equipe: conferir a agenda e a falha de reserva antes de retomar.';
              this.atualizar(x => ({ ...x, agenteAna: { ...x.agenteAna, humano: true, erro: 'Falha ao concluir a reserva; conferir Google Calendar.', resultado: { ...r, encaminhar_humano: true }, proximoPasso: r.proximo_passo } }));
              }
            }
          }
        } else if (!cancelar && !perguntar && agendaReal && agenda?.selected) {
          r.mensagem = 'Não posso reservar esse horário agora. Peça novos horários disponíveis para continuar.';
          r.proximo_passo = 'Consultar novos horários disponíveis.';
        }
        // Igual à produção (08/12/2026): o modelo oficial 07.1 não substitui a mensagem institucional do atendimento inicial.
        if(!saudou)r.mensagem = limitarNomeAna(r.mensagem, nome, c.mensagens.filter(x => x.canal === canal && x.de === 'escritorio').slice(-2).map(x => x.texto));
        const novosOferecidos = !escolhido && !cancelar && !perguntar && !semConsulta && agendaReal && !agenda?.selected ? (horarioPendente ? [horarioPendente] : agenda?.slots ?? []) : [];
        if(retomada&&!r.urgente)r.mensagem=mensagemRetornoAna(m.texto,r.mensagem);
        r.mensagem=semReintroducao(r.mensagem,!primeiroContato&&(atendimentoIniciado(c,canal,messageId)||!!identidade));
        r.mensagem=semVocativoNaoVerificado(r.mensagem,[nome,identidade,respostaNome],textosTurno);
        turno.enviada = r.mensagem;
        this.atualizar(cur => ({ ...cur, iaRetida: undefined, agenteAna: { ...cur.agenteAna, apresentado: true, ...(gerenciar && decisaoCancel === 'pedir' && cur.agenteAna?.reservaCalendar?.id === c.agenteAna?.reservaCalendar?.id && cur.agenteAna?.reservaCalendar ? { confirmacaoCancelamento: { eventoId: cur.agenteAna.reservaCalendar.id, inicio: cur.agenteAna.reservaCalendar.inicio, contato: telefone, expira: new Date(Date.now() + 30 * 60000).toISOString() } } : {}), ...(novosOferecidos.length ? { horariosApresentados: [...new Set([...(cur.agenteAna?.horariosApresentados ?? []), ...historicoHorarios, ...novosOferecidos])], listasHorarios: (cur.agenteAna?.listasHorarios ?? 0) + 1, pedidosOutrasOpcoes: pedidosOutras } : {}) }, mensagens: inserirRespostaAna(cur.mensagens, newMessage(r.mensagem, { autor: 'Ana · assistente virtual', canal, idExterno: `sim-${this.seq}`, respostaAnaDe: messageId, status: 'enviada', ...(modeloUsado ? { modeloOficial: modeloUsado } : {}) }), messageId) }));
      } else if (r.acao === 'rascunho') {
        turno.retida = r.mensagem;
      } else {
        turno.semResposta = mode === 'Desligada' ? 'IA desligada nesta conversa.' : 'A Ana decidiu não responder (ação "nenhuma").';
      }
      turno.final = r;
      if (r.encaminhar_humano) log('Conversa passada para a equipe: a Ana fica pausada até ser devolvida.');
      if (r.urgente) log('Marcada como URGENTE para a equipe.');
    } catch (error) {
      const msg = (error as { code?: string; message?: string }).message ?? String(error);
      turno.erro = msg;
      this.atualizar(cur => ({ ...cur, agenteAna: { ...cur.agenteAna, humano: true, erro: msg, operacaoConsulta: undefined, proximoPasso: 'Equipe: conferir falha da Ana antes de retomar.' } }));
      log('Falha: atendimento encaminhado para a equipe (no sistema real a Ana para nesta conversa).');
    }
  }

  // ---------- Consulta de processo e revisora (mesma lógica do servidor) ----------
  /** Mesmo registro da produção (encaminhamento.server.ts), com envio imediato no canal simulado. */
  private encaminharAoAdvogado(messageId: string, texto: string, turno: Turno, d: { responsavel: string; nomeCliente: string; nomeSaudacao: string | undefined; processo: string; cadastrado?: boolean }) {
    let reg: ReturnType<typeof registrarEncaminhamento> | undefined;
    this.atualizar(c => { reg = registrarEncaminhamento(c, { conversaId: this.conversaId, mensagemId: messageId, texto, responsavel: d.responsavel, nomeCliente: d.nomeCliente, telefone: this.telefone, processo: d.processo, aviso: 'enviando' }, 'telegram'); return d.cadastrado ? { ...reg.conversa, tipoClienteAgenda: 'cadastrado' as const } : reg.conversa; });
    const r = reg;
    if (!r) return;
    turno.eventos.push(r.novo ? `Encaminhado a ${d.responsavel}: aguardando atendimento.` : `Pendência de ${d.responsavel} atualizada (sem repetir a mensagem fixa).`);
    if (!r.enviar) { turno.semResposta = `Pendência aberta com ${d.responsavel}: a Anne só registra a mensagem.`; return; }
    const msg = mensagemEncaminhamento(d.nomeSaudacao);
    const idExterno = `sim-${++this.seq}`;
    this.atualizar(c => ({ ...registrarAvisoEncaminhamento(c, r.encaminhamento.id, messageId, 'enviado', { idExterno }), mensagens: [...c.mensagens, newMessage(msg, { autor: 'Ana · assistente virtual', canal: 'telegram', idExterno, respostaAnaDe: messageId, status: 'enviada' })] }));
    turno.enviada = msg;
  }

  /** Mesma passagem da produção (consulta-agendada.server.ts), com envio imediato no canal simulado. */
  private passarConsultaAgendada(messageId: string, d: DecisaoConsulta, texto: string, turno: Turno) {
    const inicio = this.conv.consultaAgendada ?? '';
    const msg = d.resposta ?? '';
    this.atualizar(c => registrarPassagemConsulta(c, { messageId, inicio, motivo: d.motivoEquipe ?? 'pergunta', textoCliente: texto }));
    this.atualizar(c => ({ ...c, mensagens: [...c.mensagens, newMessage(msg, { autor: 'Ana · assistente virtual', canal: 'telegram', idExterno: `sim-${++this.seq}`, respostaAnaDe: messageId, status: 'enviada' })] }));
    turno.enviada = msg;
    turno.eventos.push(`Consulta marcada mantida; conversa passada para a equipe (${d.motivo}).`);
  }

  enviarAna(texto: string) {
    this.atualizar(cur => ({ ...cur, mensagens: [...cur.mensagens, newMessage(texto, { autor: 'Ana · assistente virtual', canal: 'telegram', idExterno: `sim-${++this.seq}`, status: 'enviada' })] }));
  }
  pausar(motivo: string) {
    this.atualizar(cur => ({ ...cur, agenteAna: { ...cur.agenteAna, humano: true, proximoPasso: `Equipe: ${motivo}` } }));
  }
  entregarAprovado(texto: string, pedido?: PedidoProcesso) {
    this.enviarAna(texto);
    if (pedido?.selecaoProcessos && pedido.status === 'aprovado') this.atualizar(c => ({ ...c, agenteAna: { ...c.agenteAna, processosOferecidos: pedido.selecaoProcessos, aguardandoAssuntoProcesso: true } }));
  }

  private async fluxoProcesso(texto: string, intencao: string, r: AnaResult, turno: Turno): Promise<boolean> {
    const pendente = this.central.pendenteDe(this.conversaId);
    if (pendente) {
      const resposta = respostaDuranteEspera(texto, intencao, true);
      if (!resposta) return false;
      this.enviarAna(resposta);
      turno.enviada = resposta;
      turno.final = r;
      turno.eventos.push(`Pedido ${pendente.codigo} em conferência: sem nova consulta.`);
      return true;
    }
    // Só o pedido explícito de falar com alguém impede a consulta; a marcação do modelo não basta.
    if (!deveConsultarProcesso({ intencao, texto, encaminharHumano: pedidoHumano(texto), aguardandoAssunto: this.aguardandoAssunto || !!this.conv.agenteAna?.aguardandoAssuntoProcesso })) return false;
    const ferramenta = (nome: string) => turno.ferramentas.push(nome);
    const pj = criarProjurisFicticio(this.projuris, this.falhaProjuris ? { falha: this.falhaProjuris } : {});
    const portas: PortasConsulta = {
      agora: () => new Date(),
      identificar: async t => { ferramenta('projuris.identificar'); return pj.identificar(t); },
      processosAtivos: async c => { ferramenta('projuris.processos'); return pj.processosAtivos(c); },
      ultimosAndamentos: async c => { ferramenta('projuris.andamentos'); return pj.ultimosAndamentos(c); },
      redigir: async e => { ferramenta('ana.redacao'); return this.redigir(e); },
      codigosExistentes: async () => this.central.codigos(),
      avisarCliente: async t => { ferramenta('cliente.aviso'); this.enviarAna(t); },
      enviarRevisora: async t => { ferramenta('revisora.pedido'); this.central.notificar(t); },
      registrar: async (ev, d) => { turno.eventos.push(`${ev}${d ? `: ${d}` : ''}`); },
    };
    const res = await iniciarConsultaProcesso({ conversaId: this.conversaId, telefone: this.telefone, nomeContato: this.conv.nome, textoCliente: texto, assuntoJaPerguntado: this.aguardandoAssunto || !!this.conv.agenteAna?.aguardandoAssuntoProcesso, processosOferecidos: this.conv.agenteAna?.processosOferecidos }, portas, this.configConsulta);
    this.aguardandoAssunto = res.tipo === 'perguntar_assunto';
    turno.final = r;
    if (res.tipo === 'pedido') {
      this.central.registrar(res.pedido, this);
      turno.enviada = TEXTOS_CONSULTA.aviso;
      turno.eventos.push(`Pedido ${res.pedido.codigo} criado e enviado à revisora.`);
      return true;
    }
    const mensagem = res.tipo === 'nao_cliente' ? mensagemNaoCliente(new Date()) : res.mensagem;
    this.enviarAna(mensagem);
    turno.enviada = mensagem;
    if (res.tipo === 'nao_cliente' || res.tipo === 'equipe') { this.pausar(res.tipo === 'nao_cliente' ? 'contato sem cadastro no ProJuris pediu notícia de processo' : res.motivo); turno.eventos.push('Conversa passada para a equipe: a Ana fica pausada até ser devolvida.'); }
    return true;
  }
}

export interface OpcoesSimulador {
  conversaId?: string;
  telefone?: string;
  nome?: string;
  projuris?: ProjurisFicticio;
  falhaProjuris?: () => FalhaFicticia | undefined;
  configConsulta?: ConfigConsultaProcesso;
  /** Redação da notícia (no simulador: Claude com ana-redacao-processo.txt). Sem ela, vale o rascunho padrão. */
  redigir?: (e: EntradaRedacao) => Promise<string>;
  central?: CentralRevisao;
}

export type OrigemRevisora = { canal: 'whatsapp' | 'telegram'; contato: string } | { canal: 'manager'; papeis: string[] };

/** Central da revisora: pedidos de várias conversas, comandos, lembretes e aviso de retorno. */
export class CentralRevisao {
  pedidos: { pedido: PedidoProcesso; sim: SimuladorAna }[] = [];
  mensagensRevisora: string[] = [];
  registros: string[] = [];
  constructor(readonly contatoRevisora: string = REVISORA_FICTICIA, readonly cfg: ConfigConsultaProcesso = CONFIG_CONSULTA_PADRAO) {}
  codigos() { return this.pedidos.map(p => p.pedido.codigo); }
  notificar(texto: string) { this.mensagensRevisora.push(texto); }
  registrar(pedido: PedidoProcesso, sim: SimuladorAna) { this.pedidos.push({ pedido, sim }); }
  pendenteDe(conversaId: string) { return this.pedidos.find(x => x.pedido.conversaId === conversaId && x.pedido.status === 'pendente')?.pedido; }

  async responder(texto: string, origem: OrigemRevisora): Promise<string> {
    if (!respostaAutorizada(origem, this.contatoRevisora)) { this.registros.push(`Resposta ignorada: origem não autorizada (${origem.canal}).`); return 'ignorado'; }
    const pendentes = this.pedidos.filter(x => x.pedido.status === 'pendente').map(x => x.pedido.codigo);
    const c = interpretarRespostaRevisora(texto, pendentes);
    if (c.acao === 'ambiguo') { this.notificar(c.motivo); return 'ambiguo'; }
    if (c.acao === 'desconhecido') { this.notificar('Não entendi. Responda "ok CÓDIGO", "corrigir CÓDIGO: texto" ou "não CÓDIGO".'); return 'desconhecido'; }
    const alvo = this.pedidos.find(x => x.pedido.codigo === c.codigo);
    if (!alvo) return 'ignorado';
    const canal = origem.canal === 'manager' ? 'manager' : 'revisora';
    const d = await aplicarDecisao(alvo.pedido, c, canal === 'manager' ? 'sênior/admin (Manager)' : 'revisora', canal, new Date());
    alvo.pedido = d.pedido;
    if (d.enviarCliente) alvo.sim.entregarAprovado(d.enviarCliente, d.pedido);
    if (d.pausarAna) alvo.sim.pausar('revisora recusou a notícia do processo');
    this.registros.push(`${c.codigo}: ${d.pedido.status} (${canal}).`);
    return d.pedido.status;
  }

  /** Rotina periódica: lembrete à revisora e aviso de retorno ao cliente, conforme o relógio. */
  verificarPendencias() {
    const agora = new Date();
    for (const item of this.pedidos) {
      const r = pendencias(item.pedido, agora, this.cfg);
      if (r.lembrete) { this.notificar(`Lembrete: o pedido ${item.pedido.codigo} aguarda sua resposta.`); item.pedido = { ...item.pedido, lembretesEm: [...item.pedido.lembretesEm, agora.toISOString()] }; }
      if (r.avisoCliente) { item.sim.enviarAna(r.avisoCliente); item.pedido = { ...item.pedido, avisoRetornoEm: agora.toISOString() }; }
    }
  }
}
