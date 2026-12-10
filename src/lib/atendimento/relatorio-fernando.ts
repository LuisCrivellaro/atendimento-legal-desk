import type { Conversa } from '../mock-data';
import { chaveTelefone } from '../projuris/telefone';
import { classificarMensagemComercial } from './filtro-comercial';
import { encaminhamentoPendente, mensagensDaSolicitacao, primeiroNomeCliente, telefoneLegivel, type EncaminhamentoAdvogado } from './encaminhamento-advogado';
import { clienteEncerrou, mensagemDePedido } from './pedido-cliente';
import { somenteDra } from './consulta-processual/encaminhamento';
import { nomeDoCaso, nomeRegistrado } from './nome-cliente';

/**
 * Relatório curto de pendências ao Fernando (pedido da Dra. de 30/11/2026). Puro e determinístico, sem IA.
 *
 * Por cliente só: nome (telefone apenas sem nome identificado), motivo em até 10 palavras e tempo aguardando.
 * Fora do relatório: transcrições, processo, segredo de justiça, status individual, links por conversa, divisórias.
 * Não é pendência: agradecimento/encerramento sem pedido em aberto, propaganda/bots, conversa pessoal, pedido já
 * respondido ou resolvido (pela equipe ou pelo próprio cliente), mensagem que não pede ação. A análise usa todas as
 * mensagens da solicitação (não só a última): agradecimento depois de um pedido não respondido não o encerra.
 * Ordem: urgências jurídicas primeiro, depois o maior tempo de espera. No máximo 10 clientes e 1.500 caracteres;
 * o restante vira uma linha com a quantidade e um único link para a lista completa.
 */

export type ExclusaoPendencia = 'sem_pedido' | 'comercial' | 'encerrada_pelo_cliente' | 'dra_carolina';

export interface PendenciaFernando {
  conversaId: string;
  /** Chave do cliente (telefone ou nome): um cliente aparece uma vez só. */
  chave: string;
  nomeCompleto?: string | undefined;
  primeiroNome?: string | undefined;
  telefone: string;
  motivo: string;
  urgente: boolean;
  desde: string;
}

export const LIMITE_CLIENTES_RELATORIO = 10;
export const LIMITE_CARACTERES_RELATORIO = 1500;
export const TEXTO_SEM_PENDENCIAS = '✅ Nenhum cliente aguardando retorno neste momento.';

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------- Motivo em até 10 palavras (palavras do próprio cliente ou rótulo do assunto; nunca inventado) ----------
type Topico = { re: RegExp; rotulo: string; assunto?: boolean };
/** Primeiro que casar vence. `assunto`: vira "Dúvida sobre X" com pergunta, senão "X" com inicial maiúscula. */
const TOPICOS: Topico[] = [
  { re: /\b(?:incluir|inclusao|adicionar|colocar|acrescentar|indicar)\b.{0,40}\btestemunha/, rotulo: 'Inclusão de testemunha' },
  { re: /\b(?:trocar|substituir|tirar|retirar)\b.{0,40}\btestemunha/, rotulo: 'Troca de testemunha' },
  { re: /\bintimac\w*|\bcitac\w*|\boficial de justica|\bmandado\b|\bcarta (?:do forum|da justica|do juiz)/, rotulo: 'Recebeu intimação ou citação' },
  { re: /\bmedida protetiva|\bviolencia|\bameac\w*/, rotulo: 'Situação de risco (violência/ameaça)' },
  { re: /\bpericia|\bperito|\blaudo/, rotulo: 'perícia', assunto: true },
  { re: /\baudiencia/, rotulo: 'audiência', assunto: true },
  { re: /\bprazo/, rotulo: 'prazo', assunto: true },
  { re: /\bsentenca|\bjulgamento/, rotulo: 'sentença', assunto: true },
  { re: /\brecurso/, rotulo: 'recurso', assunto: true },
  { re: /\balvara|\bsaque|\bsacar\b|\bdeposito judicial|\bquando (?:vou|vai|eu vou) receber|\breceber (?:o )?(?:dinheiro|valor)|\bvalor(?:es)? (?:a receber|do acordo|da causa)/, rotulo: 'Recebimento de valores' },
  { re: /\bacordo/, rotulo: 'acordo', assunto: true },
  { re: /\bseguro|\bseguradora/, rotulo: 'seguro', assunto: true },
  { re: /\binss\b|\bbeneficio|\baposentadoria|\bauxilio|\bbpc\b|\bloas\b/, rotulo: 'benefício do INSS', assunto: true },
  { re: /\bpensao|\bguarda\b|\bdivorci\w*|\bvisita\w*/, rotulo: 'questão de família', assunto: true },
  { re: /\brescis\w*|\bfgts\b|\bferias\b|\bsalario|\bdemiss\w*|\bdemitid\w*|\bhoras? extras?|\bcarteira de trabalho/, rotulo: 'questão trabalhista', assunto: true },
  { re: /\binventario|\bheranca|\bpartilha/, rotulo: 'inventário', assunto: true },
  { re: /\bdespejo|\baluguel/, rotulo: 'aluguel/despejo', assunto: true },
  { re: /\bhonorari\w*|\bboleto|\bparcela\w*|\bcontrato/, rotulo: 'contrato/honorários', assunto: true },
  { re: /\b(?:enviar|mandar|mandei|enviei|entregar)\b.{0,30}\b(?:documento\w*|comprovante|certidao|procuracao)|\bdocumento\w*/, rotulo: 'Documentos' },
  { re: /\bandamento|\bnovidade|\bnoticia|\batualiza\w*|\bcomo (?:esta|ta|anda|vai) (?:o |meu )?processo|\be o (?:meu )?processo\b|\bsobre o (?:meu )?processo\b|\bmeu processo\b/, rotulo: 'Andamento do processo' },
  { re: /\b(?:falar|conversar)\b.{0,20}\b(?:com )?(?:a |o )?(?:doutora|dra|advogad\w*|fernando|carolina)|\b(?:doutora|dra|advogad\w*|fernando|carolina)\b.{0,25}\b(?:ligar|retornar|responder|falar)|\bme (?:liga|ligar|retorna|retornar)\b/, rotulo: 'Pede contato do advogado' },
  { re: /\b(?:esperando|aguardando)\b.{0,20}\b(?:retorno|resposta)|\bfico no aguardo\b|\balguma (?:novidade|resposta)\b/, rotulo: 'Aguarda retorno do escritório' },
];
const SAUDACAO_INICIAL = /^(?:(?:oi+e?|ola|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom|dra|doutora|doutor|fernando|carolina|desculpa(?: incomodar)?|com licenca)[\s,!.?]*)+/i;

function capitalizar(t: string) { return t ? t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1) : t; }
function limitarPalavras(t: string, max = 10) {
  const p = t.split(/\s+/).filter(Boolean);
  return p.length <= max ? p.join(' ') : `${p.slice(0, max - 1).join(' ')}…`;
}

/** Motivo do pedido em até 10 palavras: assunto reconhecido ou, sem ele, o começo da própria mensagem do cliente. */
export function motivoCurto(textos: string[], audio = false): string {
  const junto = fold(textos.join(' \n '));
  const pergunta = /\?|\bduvida\b|\bsaber\b|\bpergunt/.test(junto);
  for (const t of TOPICOS) {
    if (!t.re.test(junto)) continue;
    return limitarPalavras(t.assunto ? (pergunta ? `Dúvida sobre ${t.rotulo}` : capitalizar(t.rotulo)) : t.rotulo);
  }
  const principal = textos.find(x => mensagemDePedido(x)) ?? textos[0] ?? '';
  const limpo = principal.replace(/\s+/g, ' ').replace(SAUDACAO_INICIAL, '').replace(/^[\s,.!-]+/, '').trim();
  if (limpo) return limitarPalavras(capitalizar(limpo.replace(/[.!]+$/, '')), 10);
  return audio ? 'Mensagem de áudio' : 'Pedido sem texto (conferir a conversa)';
}

// ---------- Urgência jurídica ----------
const URGENTE = new RegExp([
  '\\burgent\\w*', '\\burgencia', '\\bemergencia', '\\bsocorro\\b',
  '\\bprazo\\b.{0,30}\\b(?:vence|vencendo|venceu|acaba|termina|hoje|amanha)',
  '\\b(?:audiencia|pericia|julgamento)\\b.{0,40}\\b(?:hoje|amanha|segunda|terca|quarta|quinta|sexta|essa semana|esta semana|semana que vem|proxima semana)',
  '\\b(?:hoje|amanha)\\b.{0,40}\\b(?:audiencia|pericia)',
  '\\bintimac\\w*', '\\bcitac\\w*', '\\boficial de justica', '\\bmandado\\b', '\\bliminar',
  '\\bpres[oa]\\b', '\\bprisao', '\\bdespejo', '\\bpenhora',
  '\\bbloque\\w*\\b.{0,20}\\b(?:conta|salario|bens|cartao)',
  '\\bmedida protetiva', '\\bviolencia', '\\bameac\\w*',
].join('|'));

function dataEvento(data: string | undefined, hora: string | undefined): number | undefined {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data ?? '');
  if (!m) return undefined;
  const h = /^(\d{1,2})h(\d{2})?$/.exec(hora ?? '') ?? undefined;
  const t = Date.parse(`${m[3]}-${m[2]}-${m[1]}T${String(h?.[1] ?? '00').padStart(2, '0')}:${h?.[2] ?? '00'}:00-03:00`);
  return Number.isFinite(t) ? t : undefined;
}

/** Urgência jurídica: termos de urgência no pedido ou audiência/perícia registrada nos próximos 7 dias. */
export function urgenciaJuridica(textos: string[], c: Pick<Conversa, 'agenteAna'>, agora = new Date()): boolean {
  if (URGENTE.test(fold(textos.join(' \n ')))) return true;
  return (c.agenteAna?.eventosProcessuais ?? []).some(ev => {
    if (ev.estado === 'cancelado') return false;
    const t = dataEvento(ev.data, ev.hora);
    return t !== undefined && t >= agora.getTime() - 3600000 && t <= agora.getTime() + 7 * 86400000;
  });
}

// ---------- Análise da pendência ----------
export type AnalisePendencia = { incluir: true; motivo: string; urgente: boolean } | { incluir: false; exclusao: ExclusaoPendencia };

/**
 * A pendência aberta precisa mesmo de retorno do Fernando? Lê todas as mensagens do cliente da solicitação:
 * - propaganda, bot ou mensagem já marcada pelo filtro comercial: fora;
 * - nenhuma mensagem com pedido (só saudação, agradecimento, encerramento, "ok", emoji, conversa pessoal, arquivo sem
 *   texto): fora;
 * - o cliente disse depois do último pedido que resolveu ou que não precisa mais: fora;
 * - agradecimento depois de um pedido sem resposta não encerra nada: continua.
 */
export function analisarPendencia(e: EncaminhamentoAdvogado, c: Conversa, agora = new Date(), canal = 'ultramsg'): AnalisePendencia {
  const doCliente = mensagensDaSolicitacao(e, c, canal).filter(m => m.de === 'cliente' && !m.apagadaParaTodos);
  const comercial = (texto: string, marcada?: string) => marcada === 'comercial' || marcada === 'duvida'
    || (() => { const r = classificarMensagemComercial(texto, { contatoConhecido: false }); return r.resultado === 'comercial' && !r.sinaisCliente.length; })();
  const uteis = doCliente.filter(m => !comercial(m.texto ?? '', m.filtroComercial?.resultado));
  const pedidos = uteis.filter(m => m.tipo === 'audio' || mensagemDePedido(m.texto ?? ''));
  if (!pedidos.length) return { incluir: false, exclusao: doCliente.length && !uteis.length ? 'comercial' : 'sem_pedido' };
  const ultimo = pedidos.at(-1)!;
  const posterior = uteis.slice(uteis.indexOf(ultimo) + 1);
  if (posterior.some(m => clienteEncerrou(m.texto ?? ''))) return { incluir: false, exclusao: 'encerrada_pelo_cliente' };
  const textos = pedidos.map(m => m.texto ?? '').filter(Boolean);
  // Consulta processual (30/11/2026): o motivo curto gravado no encaminhamento (ex.: "Explicar ao cliente a última
  // movimentação do processo") diz melhor o que o Fernando precisa fazer do que as palavras do cliente.
  const motivo = e.origemFluxo === 'consulta_processual' && e.motivoRelatorio ? limitarPalavras(e.motivoRelatorio) : motivoCurto(textos, pedidos.some(m => m.tipo === 'audio'));
  return { incluir: true, motivo, urgente: urgenciaJuridica(textos, c, agora) };
}

/** Pendência aberta que entra no relatório (mesma regra na fila do advogado do Atendimento). */
export function pendenteParaAdvogado(c: Conversa, agora = new Date(), canal = 'ultramsg'): EncaminhamentoAdvogado | undefined {
  const e = encaminhamentoPendente(c, canal, agora);
  return e && analisarPendencia(e, c, agora, canal).incluir ? e : undefined;
}

const nomeValido = (n: string | undefined) => !!n?.trim() && !/^whatsapp\b/i.test(n.trim()) && !/^\+?\d[\d\s()-]+$/.test(n.trim()) && n.trim().toLowerCase() !== 'novo contato';

/**
 * Pendências do relatório: abertas (sem resposta efetiva nem marcação Respondido/Concluir), que pedem ação, um item por
 * cliente (mesmo telefone ou mesmo nome em mais de uma conversa: fica o pedido mais antigo; urgente se algum for).
 */
export function pendenciasFernando(conversas: { id: string; conversa: Conversa }[], agora = new Date(), canal = 'ultramsg'): PendenciaFernando[] {
  const porCliente = new Map<string, PendenciaFernando>();
  for (const { id, conversa } of conversas) {
    const e = encaminhamentoPendente(conversa, canal, agora);
    if (!e) continue;
    // Dúvida jurídica encaminhada só à Dra. Carolina (consulta processual): fica na fila, fora do relatório do Fernando.
    if (somenteDra(e)) continue;
    const a = analisarPendencia(e, conversa, agora, canal);
    if (!a.incluir) continue;
    const nomeCompleto = [e.nomeCliente, nomeRegistrado(conversa), nomeDoCaso(conversa)].find(nomeValido)?.trim();
    const telefone = e.telefone || conversa.telefone || '';
    const chave = chaveTelefone(telefone) ?? (nomeCompleto ? fold(nomeCompleto) : id);
    const item: PendenciaFernando = { conversaId: id, chave, nomeCompleto, primeiroNome: primeiroNomeCliente(nomeCompleto), telefone, motivo: a.motivo, urgente: a.urgente, desde: e.criadoEm };
    const atual = porCliente.get(chave);
    if (!atual) { porCliente.set(chave, item); continue; }
    const maisAntigo = Date.parse(item.desde) < Date.parse(atual.desde) ? item : atual;
    porCliente.set(chave, { ...maisAntigo, urgente: atual.urgente || item.urgente, motivo: item.urgente && !atual.urgente ? item.motivo : maisAntigo.motivo });
  }
  return [...porCliente.values()].sort((x, y) => Number(y.urgente) - Number(x.urgente) || Date.parse(x.desde) - Date.parse(y.desde));
}

export interface PendenciaExcluida { conversaId: string; nome: string; exclusao: ExclusaoPendencia; desde: string }
export const ROTULO_EXCLUSAO: Record<ExclusaoPendencia, string> = {
  sem_pedido: 'sem pedido (agradecimento, saudação, conversa pessoal ou arquivo sem texto)',
  comercial: 'propaganda ou bot',
  encerrada_pelo_cliente: 'o cliente disse que resolveu ou não precisa mais',
  dra_carolina: 'dúvida jurídica encaminhada à Dra. Carolina',
};

/** Pendências abertas que ficaram fora do relatório e por quê (auditoria da Dra., sem envio). */
export function pendenciasExcluidas(conversas: { id: string; conversa: Conversa }[], agora = new Date(), canal = 'ultramsg'): PendenciaExcluida[] {
  return conversas.flatMap(({ id, conversa }) => {
    const e = encaminhamentoPendente(conversa, canal, agora);
    if (!e) return [];
    const a: AnalisePendencia = somenteDra(e) ? { incluir: false, exclusao: 'dra_carolina' } : analisarPendencia(e, conversa, agora, canal);
    if (a.incluir) return [];
    const nome = primeiroNomeCliente([e.nomeCliente, nomeRegistrado(conversa), nomeDoCaso(conversa)].find(nomeValido)) ?? telefoneLegivel(e.telefone || conversa.telefone || '');
    return [{ conversaId: id, nome, exclusao: a.exclusao, desde: e.criadoEm }];
  });
}

/** "2 dias", "1 dia", "5 h", "40 min". */
export function tempoCurto(desde: string, agora: Date): string {
  const min = Math.max(0, Math.floor((agora.getTime() - Date.parse(desde)) / 60000));
  if (!Number.isFinite(min)) return '—';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} dia${d > 1 ? 's' : ''}`;
}

/** Nome para a linha: primeiro nome; com dois clientes de mesmo primeiro nome, nome e sobrenome; sem nome, telefone. */
function nomesDaLista(itens: PendenciaFernando[]): Map<PendenciaFernando, string> {
  const contagem = new Map<string, number>();
  for (const i of itens) if (i.primeiroNome) contagem.set(i.primeiroNome, (contagem.get(i.primeiroNome) ?? 0) + 1);
  return new Map(itens.map(i => {
    if (!i.primeiroNome) return [i, telefoneLegivel(i.telefone)];
    if ((contagem.get(i.primeiroNome) ?? 0) < 2) return [i, i.primeiroNome];
    const partes = (i.nomeCompleto ?? '').split(/\s+/).filter(Boolean);
    const ultimo = partes.length > 1 ? partes.at(-1)! : '';
    return [i, ultimo ? `${i.primeiroNome} ${ultimo.charAt(0).toLocaleUpperCase('pt-BR')}${ultimo.slice(1).toLocaleLowerCase('pt-BR')}` : i.primeiroNome];
  }));
}

/** "09:00" → "09h"; "16:30" → "16h30". */
export function rotuloHorario(horario: string): string {
  const [h, m] = horario.split(':');
  return `${(h ?? '').padStart(2, '0')}h${m && m !== '00' ? m : ''}`;
}

export interface OpcoesTextoFernando {
  horario: string;
  /** Link único para a lista completa (Atendimento filtrado na fila do advogado). */
  linkLista: string;
  /** Verificação da fila completa e sem falhas? Sem ela, nunca "nenhum cliente" e um aviso curto. */
  verificada: boolean;
}

/**
 * Texto do relatório no formato da Dra.: uma mensagem, no máximo 10 clientes e 1.500 caracteres; o restante vira
 * "+ N" com um único link. Sem pendências (com verificação completa): só a linha de nenhum cliente.
 */
export function textoRelatorioFernando(pendencias: PendenciaFernando[], agora: Date, o: OpcoesTextoFernando): string {
  const total = pendencias.length;
  if (!total) {
    return o.verificada ? TEXTO_SEM_PENDENCIAS : `⚠️ Não foi possível validar as pendências neste horário. Confira no Manager ADV: ${o.linkLista}`;
  }
  const montar = (mostrados: PendenciaFernando[]) => {
    const nomes = nomesDaLista(mostrados);
    const linha = (i: PendenciaFernando) => `• ${nomes.get(i)} — ${i.motivo} | ${tempoCurto(i.desde, agora)}`;
    const urgentes = mostrados.filter(i => i.urgente), demais = mostrados.filter(i => !i.urgente);
    const restantes = total - mostrados.length;
    return [
      `📋 PENDÊNCIAS — CS LAWYERS | ${rotuloHorario(o.horario)}`,
      `Total: ${total} ${total === 1 ? 'cliente aguardando' : 'clientes aguardando'} retorno.`,
      ...(urgentes.length ? ['', '🔴 Urgentes', ...urgentes.map(linha)] : []),
      ...(demais.length ? ['', urgentes.length ? '🟡 Demais pendências' : '🟡 Pendências', ...demais.map(linha)] : []),
      '',
      ...(restantes > 0 ? [`+ ${restantes} ${restantes === 1 ? 'cliente' : 'clientes'} na lista completa: ${o.linkLista}`] : []),
      ...(o.verificada ? [] : ['⚠️ Lista pode estar incompleta (verificação da fila em andamento).']),
      'Acesse o Manager ADV para realizar os atendimentos.',
    ].join('\n');
  };
  let n = Math.min(LIMITE_CLIENTES_RELATORIO, total);
  let texto = montar(pendencias.slice(0, n));
  while (texto.length > LIMITE_CARACTERES_RELATORIO && n > 1) { n--; texto = montar(pendencias.slice(0, n)); }
  return texto;
}
