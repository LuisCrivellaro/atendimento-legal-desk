import type { Conversa, Mensagem } from '../mock-data';
import type { AnaResult } from './ana-rules';
import { origemMensagem } from './secretaria/origem';
import { nomeApresentado, nomeDoCaso, nomeRegistrado } from './nome-cliente';
import { audioDoCliente } from './audio-anne';

export interface TarefaRetorno {
  id: string; conversaId: string; responsavelId: string; assunto: string;
  origemIds: string[]; criadaEm: string; cobradaEm: string;
  status: 'pendente' | 'atendida'; notificadaEm: string;
  reconhecidaEm?: string; atendidaEm?: string; respostaId?: string;
}
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function cobraRetorno(texto: string) {
  return !/processo|pensao|trabalhista|andamento|audiencia/.test(fold(texto)) && /alguma novidade|(?:ficou|ficaram|ficamos).{0,35}retorno|(?:estou|to|continuo).{0,15}aguardando|conseguiu verificar|(?:iria|ia|vai).{0,20}consultar.{0,20}(?:doutora|dra)|sobre aquilo|aguardando.{0,20}retorno|me dar um retorno/.test(fold(texto));
}
/**
 * Histórico do contato que a Anne e as rotinas leem. Mensagem apagada para todos (no WhatsApp ou pelo MANAGER ADV)
 * fica de fora, de qualquer lado: o cliente não a vê mais, e a Anne não a usa (11/12/2026). O texto continua guardado.
 */
export function historicoContato(c: Conversa, canal: string): Mensagem[] {
  const filtradas = (c.mensagens ?? []).filter(m => (!m.canal || m.canal === canal) && m.de !== 'sistema' && m.status !== 'simulada' && !m.apagadaParaTodos);
  // Ordem cronológica real: entregas fora de ordem ou repetidas do webhook não podem embaralhar o contexto.
  return filtradas.map((m, i) => ({ m, i, t: Date.parse(m.dataHora ?? '') }))
    .sort((a, b) => ((Number.isFinite(a.t) && Number.isFinite(b.t)) ? a.t - b.t : 0) || a.i - b.i)
    .map(x => x.m);
}
/**
 * Only explicit self-identification ("meu nome é…", "me chamo…", "aqui é a…"), never a name guessed from a legal
 * question or a reply. Since 07/12/2026 the name stops at the first conversational word ("meu nome é Mariana Silva e
 * gostaria de agendar" → "Mariana Silva"); see `nome-cliente.ts`.
 */
export const apresentacaoNome = (texto: string): string => nomeApresentado(texto);
/**
 * Name the Anne may use, in priority order: registry (ProJuris/local identification by phone), the name recorded in
 * the conversation, an explicit self-introduction, and the case label of a registered client. A recorded value that
 * is not a person's name (07/12/2026: "Siim está ótimo") is ignored, and the WhatsApp profile name never counts.
 */
export function nomeConhecido(c: Conversa, canal: string, cadastroNome = ''): string {
  if (cadastroNome.trim()) return cadastroNome.trim();
  const registrado = nomeRegistrado(c);
  if (registrado) return registrado;
  const introducao = historicoContato(c, canal).filter(m => m.de === 'cliente').map(m => apresentacaoNome(m.texto)).find(Boolean);
  if (introducao) return introducao;
  // Nome do caso de cliente cadastrado, só se não veio do perfil do WhatsApp (`nomeDoCaso`, 10/12/2026).
  const rotulo = nomeDoCaso(c);
  return c.tipoClienteAgenda === 'cadastrado' && rotulo ? rotulo : '';
}
export function atendimentoIniciado(c: Conversa, canal: string, messageId: string) {
  return !!c.agenteAna?.apresentado || !!nomeConhecido(c, canal) || !!c.consultaAgendada || historicoContato(c, canal).some(m => m.id !== messageId && m.de === 'escritorio');
}
export function contextoPersistente(c: Conversa, canal: string) {
  return {
    // `origem` separa cliente, equipe (pessoa do escritório), anne (resposta da Anne) e automacao (rotinas).
    // Áudio do cliente fica fora (07/12/2026): a Anne nunca o responde nem fala dele, e o modelo não o vê.
    // Mensagem apagada para todos também fica fora (11/12/2026): antes ia como "[Mensagem apagada]".
    historico: historicoContato(c, canal).filter(m => !audioDoCliente(m)).map(m => ({ id: m.id, data_hora: m.dataHora ?? null, de: m.de, origem: origemMensagem(m), texto: m.texto, arquivo: m.arquivo ?? '', autor: m.autor ?? '' })),
    continuidade: {
      nome_conhecido: nomeConhecido(c, canal), proximo_passo: c.agenteAna?.proximoPasso ?? '',
      assunto: c.agenteAna?.dados?.assunto ?? '', tarefas_retorno: c.tarefasRetorno ?? [],
      pedidos_processuais: (c.agenteAna?.pedidosProcesso ?? []).map(p => ({ codigo: p.codigo, status: p.status })),
      horarios_ja_apresentados: c.agenteAna?.horariosApresentados ?? [], horarios_equipe: c.horariosOfertados ?? [],
      horario_escolhido_pendente: c.agenteAna?.horarioPendente ?? null,
      reserva: c.agenteAna?.reservaCalendar ?? null, consulta: c.consultaAgendada ?? null, retorno: c.retornoAgendado ?? null,
      historico_operacional: c.timeline ?? [],
    },
  };
}
/** Preserves concurrent task creation/completion when an old browser edits other case fields. */
export function mesclarTarefasRetorno<T extends { id: string } = TarefaRetorno>(antes: T[] = [], depois: T[] = [], atuais: T[] = []) {
  const map = new Map(atuais.map(t => [t.id, t]));
  for (const t of depois) {
    const baseline = antes.find(a => a.id === t.id);
    if (!baseline || JSON.stringify(baseline) !== JSON.stringify(t)) map.set(t.id, t);
  }
  return [...map.values()];
}
export function registrarRetorno(c: Conversa, canal: string, messageId: string, ownerId: string, now = new Date()): Conversa {
  const msgs = historicoContato(c, canal);
  const pos = msgs.findIndex(m => m.id === messageId);
  if (pos < 0) return c;
  const anteriores = msgs.slice(0, pos).filter(m => !m.apagadaParaTodos);
  const promessa = [...anteriores].reverse().find(m => m.de === 'escritorio' && /retorno|verificar|conferir|consultar.{0,20}(?:doutora|dra)|equipe.{0,30}(?:responde|olhar)|registrad/.test(fold(m.texto)));
  const assuntoCliente = [...anteriores.slice(0, promessa ? anteriores.indexOf(promessa) : anteriores.length)].reverse().find(m => m.de === 'cliente' && !cobraRetorno(m.texto) && !apresentacaoNome(m.texto) && !/^(?:oi|ola|bom dia|boa tarde|boa noite|ok)[.!\s]*$/i.test(fold(m.texto)));
  const aberta = c.tarefasRetorno?.find(t => t.status === 'pendente' && t.conversaId === c.id && t.responsavelId === ownerId);
  const stamp = now.toISOString();
  const tarefa: TarefaRetorno = aberta ? { ...aberta, origemIds: [...new Set([...aberta.origemIds, messageId])], cobradaEm: stamp } : {
    id: `retorno:${c.id}:${promessa?.id ?? messageId}`, conversaId: c.id, responsavelId: ownerId,
    assunto: (assuntoCliente?.texto || c.agenteAna?.dados?.assunto || promessa?.texto || 'Retorno solicitado; assunto anterior não localizado, conferir com o cliente.').slice(0, 1200),
    origemIds: [...new Set([...(promessa ? [promessa.id] : []), ...(assuntoCliente ? [assuntoCliente.id] : []), messageId])],
    criadaEm: stamp, cobradaEm: stamp, status: 'pendente', notificadaEm: stamp,
  };
  return { ...c, tarefasRetorno: [...(c.tarefasRetorno ?? []).filter(t => t.id !== tarefa.id), tarefa],
    timeline: aberta ? c.timeline : [...c.timeline, { data: stamp, evento: `Tarefa de retorno para a equipe responsável: ${tarefa.assunto}` }],
  };
}
/** Structured completion must reference an actual sent office response, never model claims. */
export function respostaRetornoRegistrada(c: Conversa, canal: string): Mensagem | undefined {
  const tarefa = [...(c.tarefasRetorno ?? [])].reverse().find(t => t.status === 'atendida' && t.respostaId);
  return tarefa ? historicoContato(c, canal).find(m => m.id === tarefa.respostaId && m.de === 'escritorio' && !m.apagadaParaTodos && ['enviada', 'entregue', 'lida'].includes(m.status ?? '')) : undefined;
}
export function resultadoRetorno(c: Conversa, canal: string): AnaResult {
  const resposta = respostaRetornoRegistrada(c, canal);
  // Do not republish legal content from history; point to the already delivered team response.
  return { acao: 'enviar', mensagem: resposta ? 'A equipe já enviou uma resposta nesta conversa. Vou encaminhar sua nova solicitação para que confira se há outra atualização.' : 'Seu retorno ainda precisa ser conferido pela equipe. A solicitação está registrada nas tarefas do atendimento para o responsável acompanhar por aqui.',
    motivo_aprovacao: '', intencao: 'outro', urgente: false, encaminhar_humano: true,
    dados_coletados: { nome: nomeConhecido(c, canal), cpf: '', email: c.email ?? c.agenteAna?.dados?.email ?? '', assunto: '' },
    proximo_passo: 'Equipe responsável: conferir a tarefa de retorno e responder ao cliente; nenhuma providência jurídica presumida.',
  };
}
export function semReintroducao(texto: string, conhecido: boolean) {
  if (!conhecido) return texto;
  return texto.split('\n').filter(line => !/seja bem vindo|equipe cs advocacia|www\.carolinasantos|vou te ajudar|primeira consulta.*gratuita|sou a (?:ana|anne)/i.test(line)).join('\n').replace(/^\s*Ol[aá]\s*,?\s*\n+/i, '').trim();
}