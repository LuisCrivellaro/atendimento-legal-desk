/**
 * Chave liga/desliga da consulta processual automática (30/11/2026). Fica em `office_workspace.dados.secretaria`
 * (`consultaProcessual`), gravada só por sênior/admin pelo servidor. Padrão: desligada — o fluxo anterior (notícia
 * com aprovação individual da revisora) continua exatamente como era.
 *
 * - desligado: fluxo anterior;
 * - revisao: o fluxo novo identifica, consulta e monta a resposta, mas a resposta com dado do processo vai para a
 *   fila de aprovação da revisora (mesmo pedido AND-xxxx de antes) em vez de sair direto;
 * - automatico: a resposta conferida sai sozinha.
 * Os `telefonesTeste` recebem o modo automático mesmo com a chave em desligado/revisão (piloto com números da equipe).
 * Chave mestra do servidor: `ANNE_CONSULTA_PROCESSUAL_DESLIGADA=1` desliga tudo, inclusive os números de teste.
 */
import { formaTelefone, mesmoTelefoneEstrito } from '../../projuris/telefone';

export type ModoConsultaProcessual = 'desligado' | 'revisao' | 'automatico';
export const MODOS_CONSULTA_PROCESSUAL: ModoConsultaProcessual[] = ['desligado', 'revisao', 'automatico'];

export interface ConfigConsultaProcessual {
  modo: ModoConsultaProcessual;
  /** Números (55 + DDD + número, ou DDI + número estrangeiro) que recebem o modo automático no piloto. */
  telefonesTeste: string[];
  /**
   * Antiga janela do Híbrido (horas). Desde 03/12/2026 não bloqueia mais: no Híbrido a Anne responde andamento salvo
   * intervenção humana ativa (mensagem da equipe dentro da janela de prioridade humana da secretaria, padrão 30 min,
   * ou já depois do pedido). Fica gravada só para a tela antiga não perder o valor.
   */
  janelaEquipeHoras: number;
  alteradoPor?: string | undefined;
  alteradoEm?: string | undefined;
}

export const CONFIG_CONSULTA_PROCESSUAL_PADRAO: ConfigConsultaProcessual = { modo: 'desligado', telefonesTeste: [], janelaEquipeHoras: 24 };

/** Lê sem confiar no conteúdo: campo inválido volta ao padrão (desligado). */
export function lerConfigConsultaProcessual(v: unknown): ConfigConsultaProcessual {
  const s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const modo = MODOS_CONSULTA_PROCESSUAL.includes(s['modo'] as ModoConsultaProcessual) ? s['modo'] as ModoConsultaProcessual : 'desligado';
  const telefonesTeste = Array.isArray(s['telefonesTeste'])
    ? [...new Set(s['telefonesTeste'].filter((t): t is string => typeof t === 'string').map(t => t.replace(/\D/g, '')).filter(numeroTesteValido))].slice(0, 5)
    : [];
  const janela = typeof s['janelaEquipeHoras'] === 'number' && Number.isFinite(s['janelaEquipeHoras']) ? Math.min(720, Math.max(1, Math.round(s['janelaEquipeHoras']))) : CONFIG_CONSULTA_PROCESSUAL_PADRAO.janelaEquipeHoras;
  return {
    modo, telefonesTeste, janelaEquipeHoras: janela,
    ...(typeof s['alteradoPor'] === 'string' ? { alteradoPor: s['alteradoPor'].slice(0, 80) } : {}),
    ...(typeof s['alteradoEm'] === 'string' && Number.isFinite(Date.parse(s['alteradoEm'])) ? { alteradoEm: s['alteradoEm'] } : {}),
  };
}

/** Número de teste com DDI: brasileiro (55 + DDD + número) ou estrangeiro (DDI + número, até 15 dígitos). */
export function numeroTesteValido(t: string): boolean {
  if (t.startsWith('55')) return (t.length === 12 || t.length === 13) && formaTelefone(t)?.tipo === 'br';
  return t.length >= 10 && t.length <= 15 && formaTelefone(`+${t}`)?.tipo === 'internacional';
}

/**
 * Configuração que vale para o escritório (03/12/2026). Antes cada conta lia só a própria área de trabalho: a Dra.
 * ligou a consulta numa conta e as conversas de outra conta (dona dos contatos novos do WhatsApp) continuaram com o
 * fluxo anterior, e uma cliente ficou sem resposta. Agora vale a última alteração feita por sênior/admin em qualquer
 * conta (`alteradoEm`, gravado pelo servidor); sem nenhuma alteração registrada, vale a da própria conta.
 */
export function configEfetivaEscritorio(propria: ConfigConsultaProcessual, todas: ConfigConsultaProcessual[]): ConfigConsultaProcessual & { origem: 'propria' | 'escritorio' } {
  const alteradas = todas.filter(c => c.alteradoEm && Number.isFinite(Date.parse(c.alteradoEm)));
  if (!alteradas.length) return { ...propria, origem: 'propria' };
  const ultima = alteradas.reduce((a, b) => (Date.parse(b.alteradoEm!) > Date.parse(a.alteradoEm!) ? b : a));
  const propriaMaisNova = propria.alteradoEm && Date.parse(propria.alteradoEm) >= Date.parse(ultima.alteradoEm!);
  return propriaMaisNova ? { ...propria, origem: 'propria' } : { ...ultima, origem: 'escritorio' };
}

export function chaveMestraConsultaDesligada(valor: string | undefined): boolean {
  return valor === '1' || valor === 'true';
}

/** Modo que vale para este contato agora (chave mestra > número de teste > modo configurado). */
export function modoParaContato(cfg: ConfigConsultaProcessual, contato: string | undefined, chaveMestra?: string | undefined): ModoConsultaProcessual {
  if (chaveMestraConsultaDesligada(chaveMestra)) return 'desligado';
  if (contato && cfg.telefonesTeste.some(t => mesmoTelefoneEstrito(t, contato))) return 'automatico';
  return cfg.modo;
}
