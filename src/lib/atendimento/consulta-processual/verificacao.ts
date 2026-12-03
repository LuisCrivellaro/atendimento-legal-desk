/**
 * Consulta processual da Anne (30/11/2026), camada 6: conferência do texto pronto, imediatamente antes do envio.
 * Independe de quem montou o texto: qualquer data, horário, número de processo, valor, CPF, percentual ou link que não
 * esteja nos dados conferidos deste cliente bloqueia o envio; o mesmo vale para processo de outra pessoa, nome
 * diferente na saudação, termo de interpretação jurídica (ganhar, perder, valores, prazos, recurso…), menção à
 * arquitetura interna (ProJuris, API, sistema, IA) e campo sem dado. Bloqueio = encaminhamento humano.
 */
import { dadosNaoVerificados } from '../secretaria/seguranca';
import type { ProcessoConsultado } from './dados';

export interface ContextoVerificacao {
  /** Primeiro nome usado na saudação (verificado no cadastro); sem ele a saudação não leva nome. */
  nomeCliente?: string | undefined;
  /** Processos lidos agora para este cliente (vínculo como cliente conferido). */
  processos: ProcessoConsultado[];
  /** Processos mencionados no texto. */
  citados: number[];
  /** Datas (dd/mm/aaaa) e horários ("14h30") lidos dos registros e usados no texto. */
  datas: string[];
  horas: string[];
  /** Textos de dados inseridos (tipo da ação, partes, situação, modalidade): saem da busca de termos proibidos. */
  textosDados: string[];
}

const PROIBIDOS = /\bganh\w*|\bperd(?:eu|eram|er|ido|ida)\b|\bvitori\w*|\bderrota|\bprocedente|\bimprocedente|\bcondenad\w*|r\$|\bvalor(?:es)?\b|\breceber\w*|\bprazos?\b|\brecorr\w*|\brecursos?\b|\bchances?\b|\bgarant\w*|\bindeniz\w*|\bpagament\w*|\bprojuris\b|\bapi\b|\berros?\b|\bfalh\w*|\btoken\b|\bjson\b|https?:|\bsistema\b|intelig[eê]ncia artificial|\bmodelo\b|\brob[oô]\b|\bundefined\b|\bnull\b|\bnan\b/i;

const TRIBUNAL = /\b(?:consult\w*|verifiq\w*|verific\w*|olhei|acessei|vi)\b[^.\n]{0,40}\b(?:tribunal|site do|portal|pje|e-?saj|eproc|projudi)\b|\b(?:site|sistema|portal) do tribunal\b/i;

export function verificarResposta(texto: string, ctx: ContextoVerificacao): { ok: boolean; problemas: string[] } {
  const problemas: string[] = [];
  const autorizados = new Map(ctx.processos.map(p => [p.codigo, p]));
  for (const codigo of ctx.citados) if (!autorizados.has(codigo)) problemas.push('processo_nao_autorizado');
  const numeros = ctx.citados.flatMap(c => { const p = autorizados.get(c); return p?.numero && !p.segredo ? [p.numero] : []; });
  const fora = dadosNaoVerificados(texto, { horarios: [], textos: [...ctx.datas, ...ctx.horas, ...numeros, ...ctx.textosDados] });
  if (fora.length) problemas.push(...fora.map(f => `dado_nao_verificado:${f.split(' ')[0]}`));
  const saudacao = /^Certo, ([^.\n]+)\./.exec(texto)?.[1] ?? /^Olá, ([^!\n]+)!/.exec(texto)?.[1] ?? /^Olá, ([^\n!]+)\n/.exec(texto)?.[1];
  if (saudacao && saudacao.trim() !== (ctx.nomeCliente ?? '').trim()) problemas.push('nome_divergente');
  // Nunca dizer que consultou o tribunal diretamente (a informação vem do acompanhamento do escritório).
  if (TRIBUNAL.test(texto)) problemas.push('consulta_ao_tribunal');
  // Termos proibidos fora dos dados conferidos (ex.: classe "Ação de Cobrança de Valores" não conta).
  let livre = texto;
  for (const d of [...ctx.textosDados].sort((a, b) => b.length - a.length)) if (d.trim()) livre = livre.split(d).join(' ');
  if (PROIBIDOS.test(livre)) problemas.push('termo_proibido');
  if (/[[\]{}]/.test(livre)) problemas.push('campo_sem_dado');
  if (!texto.trim() || texto.length > 3500) problemas.push('tamanho_invalido');
  return { ok: problemas.length === 0, problemas: [...new Set(problemas)] };
}
