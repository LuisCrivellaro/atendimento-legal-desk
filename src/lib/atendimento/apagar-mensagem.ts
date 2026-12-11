// Regras puras de apagar e editar mensagens do escritório no Atendimento (servidor e tela usam as mesmas).
//
// Apagar para todos: só mensagem do escritório que saiu pelo WhatsApp com recibo (nunca simulada, falha ou em envio),
// dentro do prazo do WhatsApp; a exclusão só é registrada com a confirmação do UltraMsg (apagar-mensagem.server.ts).
// Editar (07/12/2026): o UltraMsg não tem edição de mensagem enviada (a documentação lista só `messages/delete`).
// "Editar" no MANAGER ADV é, por isso, uma correção às claras: o texto corrigido sai como mensagem nova e a original é
// apagada para todos. Vale só para texto da equipe, nos primeiros 15 minutos (o prazo de edição do próprio WhatsApp).
import type { Mensagem } from '../mock-data';

/**
 * Prazo do WhatsApp para "apagar para todos": "cerca de 2 dias" depois do envio (Central de Ajuda do WhatsApp).
 * Depois disso o provedor pode aceitar o pedido e o celular do cliente ignorá-lo, por isso a opção fica travada.
 */
export const PRAZO_APAGAR_PARA_TODOS_MS = 48 * 3_600_000;
/** Prazo de edição do WhatsApp (15 minutos), usado também na correção do MANAGER ADV. */
export const PRAZO_EDITAR_MS = 15 * 60_000;
/** Mesmo limite do envio de texto da equipe (`enviarMensagemEquipe`). */
export const TEXTO_EDICAO_MAX = 4096;

const COM_RECIBO = new Set(['enviada', 'entregue', 'lida']);

export function mensagemDoAgente(m: Mensagem): boolean {
  return m.de === 'escritorio' && (/^(?:ana|anne|ia)\b/i.test(m.autor?.trim() ?? '') || !!m.respostaAnaDe);
}

/** Mensagem de pessoa da equipe (Atendimento ou celular do escritório), não da Anne nem de automação da IA. */
export function mensagemDaEquipe(m: Mensagem): boolean {
  return m.de === 'escritorio' && !mensagemDoAgente(m);
}

/**
 * Anexo que a equipe guardou na conversa e ainda não saiu pelo WhatsApp (sem recibo do canal). Só aparece aqui; por
 * isso pode ser apagado para a conta atual, nunca "para todos" (11/12/2026).
 */
export function anexoGuardadoSemEnvio(m: Mensagem): boolean {
  return mensagemDaEquipe(m) && !!m.arquivo && !!m.path && !!m.salvoStart && !m.status && !m.idExterno;
}

/** Menu de opções da mensagem: toda mensagem da Anne, as da equipe que já têm resultado do canal e o anexo guardado. */
export function temMenuMensagem(m: Mensagem): boolean {
  if (m.apagadaParaTodos) return false;
  return mensagemDoAgente(m) || (mensagemDaEquipe(m) && (!!m.status || anexoGuardadoSemEnvio(m)));
}

/** Momento em que a mensagem saiu: o anexo guardado antes pode ter sido enviado ao cliente bem depois. */
function instanteEnvio(m: Mensagem): number {
  const enviado = Date.parse(m.envioAnexo?.enviadoEm ?? '');
  return Number.isFinite(enviado) ? enviado : Date.parse(m.dataHora ?? '');
}

function idade(m: Mensagem, agora: Date): number | undefined {
  const t = instanteEnvio(m);
  return Number.isFinite(t) ? agora.getTime() - t : undefined;
}

/** Só texto: áudio, imagem e documento não têm o que corrigir no campo de resposta. */
export function mensagemDeTexto(m: Mensagem): boolean {
  return !m.arquivo && !m.path && (m.tipo === undefined || m.tipo === 'texto') && !!m.texto.trim();
}

/** Saiu pelo WhatsApp com recibo e pode ser conferida no chat do contato (sem olhar o prazo). */
function motivoSemEnvioVerificavel(m: Mensagem): string | null {
  if (m.de !== 'escritorio') return 'Só mensagens enviadas pelo escritório.';
  if (m.apagadaParaTodos) return 'Mensagem já apagada.';
  if (m.status === 'simulada') return 'Mensagem simulada: não saiu pelo WhatsApp.';
  if (anexoGuardadoSemEnvio(m)) return 'Arquivo ainda não enviado ao cliente: só aparece aqui.';
  if (!m.status || !COM_RECIBO.has(m.status)) return 'Sem recibo de envio do WhatsApp.';
  if (m.canal !== 'ultramsg' || !(m.idWhatsApp || m.idExterno)) return 'Sem envio pelo WhatsApp que possa ser conferido.';
  if (idade(m, new Date(0)) === undefined) return 'Sem data de envio registrada.';
  return null;
}

/** Por que a mensagem não pode ser apagada para todos (null = pode). Texto curto, mostrado ao lado da opção. */
export function motivoNaoApagaParaTodos(m: Mensagem, agora = new Date()): string | null {
  const envio = motivoSemEnvioVerificavel(m);
  if (envio) return envio;
  if ((idade(m, agora) ?? Infinity) > PRAZO_APAGAR_PARA_TODOS_MS) return 'O WhatsApp só apaga para todos até 2 dias depois do envio.';
  return null;
}

export function podeApagarParaTodos(m: Mensagem, agora = new Date()): boolean {
  return motivoNaoApagaParaTodos(m, agora) === null;
}

/** Por que a mensagem não pode ser editada (null = pode). A correção depende de apagar a original para todos. */
export function motivoNaoEdita(m: Mensagem, agora = new Date()): string | null {
  if (!mensagemDaEquipe(m)) return 'Só mensagens enviadas pela equipe.';
  if (m.apagadaParaTodos) return 'Mensagem já apagada.';
  if (!mensagemDeTexto(m)) return 'Só mensagens de texto podem ser editadas.';
  const envio = motivoSemEnvioVerificavel(m);
  if (envio) return envio;
  if ((idade(m, agora) ?? Infinity) > PRAZO_EDITAR_MS) return 'O WhatsApp só permite editar até 15 minutos depois do envio.';
  return null;
}

export function podeEditar(m: Mensagem, agora = new Date()): boolean {
  return motivoNaoEdita(m, agora) === null;
}

/** Texto corrigido: diferente do original, não vazio e dentro do limite de um envio. */
export function problemaTextoEdicao(original: string, novo: string): string | null {
  const t = novo.trim();
  if (!t) return 'Escreva o texto corrigido.';
  if (t === original.trim()) return 'O texto não mudou.';
  if (t.length > TEXTO_EDICAO_MAX) return `Mensagem longa demais para um envio (${t.length.toLocaleString('pt-BR')} de 4.096 caracteres).`;
  return null;
}

/** Registro da exclusão na conversa: o texto original continua guardado (auditoria), só some da tela. */
export function registrarApagadaParaTodos<T extends { mensagens: Mensagem[]; timeline: { data: string; evento: string }[] }>(c: T, id: string, por: string, em: string, extra?: Partial<Mensagem>, evento?: string): T {
  const m = c.mensagens.find(x => x.id === id);
  if (!m || m.apagadaParaTodos) return c;
  const quem = mensagemDoAgente(m) ? 'Mensagem da Ana' : 'Mensagem da equipe';
  return {
    ...c,
    mensagens: c.mensagens.map(x => x.id === id ? { ...x, ...extra, apagadaParaTodos: { em, por } } : x),
    timeline: [...c.timeline, { data: em, evento: evento ?? `${quem} apagada no WhatsApp por confirmação do provedor.` }],
  };
}
