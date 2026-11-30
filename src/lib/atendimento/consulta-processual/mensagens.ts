/**
 * Consulta processual da Anne (30/11/2026), camada 5: textos ao cliente. Determinísticos, sem modelo: cada campo vem
 * dos dados conferidos (data, frase do catálogo, tipo da ação, número, parte contrária, audiência/perícia).
 * Campo ausente some do texto; nada é completado por suposição. Nunca citam API, ProJuris, sistema ou IA.
 */
import type { ProcessoConsultado } from './dados';
import type { AnaliseProcesso, EventoConfirmado } from './movimentos';

export const ASSINATURA = 'Equipe CS Advocacia\ncarolinasantos.com.br';
export const TEXTO_ENCAMINHAR_ADVOGADO = 'Vamos encaminhar sua solicitação ao advogado responsável para que possa esclarecer os detalhes dessa atualização.';
export const TEXTO_DUVIDA_DRA = 'Vamos encaminhar sua dúvida à Dra. Carolina para que ela possa orientar você corretamente.\nAssim que possível, retornaremos sua mensagem.';
export const TEXTO_DUVIDA_JUNTO = 'Sobre a sua outra pergunta, vamos encaminhá-la à Dra. Carolina para que ela possa orientar você corretamente. Assim que possível, retornaremos sua mensagem.';
export const TEXTO_SEGREDO = 'Sobre um dos seus processos, nossa equipe vai entrar em contato com você.';
const ROMANOS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const MAX_OPCOES_LISTA = ROMANOS.length;

export function saudacao(nome: string | undefined, tudoBem = false): string {
  return `Olá${nome ? `, ${nome}` : ''}!${tudoBem ? ' Tudo bem?' : ''} 😊`;
}

/** Linhas de audiência/perícia confirmadas (só os campos que existem). */
export function blocoEventos(eventos: EventoConfirmado[]): string {
  return eventos.map(e => [
    `📍 ${e.tipo === 'audiencia' ? 'Próxima audiência' : 'Próxima perícia'}:`,
    `📆 Data: ${e.data}`,
    ...(e.hora ? [`⏰ Horário: ${e.hora}`] : []),
    ...(e.modalidade ? [`Local: ${e.modalidade}`] : []),
  ].join('\n')).join('\n\n');
}

/** Frase do andamento de um processo. `alvo`: "do seu processo" (um) ou "deste processo" (vários). */
export function fraseAnalise(a: Exclude<AnaliseProcesso, { tipo: 'falha' }>, alvo: 'seu' | 'este'): string {
  const doProcesso = alvo === 'seu' ? 'no seu processo' : 'neste processo';
  if (a.semNovidade) {
    return `Até o momento, não constam novas movimentações ${doProcesso}.\nA última atualização foi em ${a.movimento.data}, referente ${a.movimento.classificacao.resumo ?? 'a uma movimentação'}.`;
  }
  if (a.tipo === 'complexa') return `Identificamos que houve ${a.movimento.classificacao.rotulo ?? 'uma nova movimentação'} ${doProcesso} em ${a.movimento.data}.`;
  const base = `A última movimentação ${alvo === 'seu' ? 'do seu processo' : 'deste processo'} ocorreu em ${a.movimento.data}, quando ${a.movimento.classificacao.frase}.`;
  return a.situacao ? `${base}\nAtualmente, ${a.situacao}.` : base;
}

const juntar = (partes: (string | undefined | false)[]) => partes.filter((p): p is string => !!p && !!p.trim()).join('\n\n');

export interface ItemResposta { processo: ProcessoConsultado; analise: Exclude<AnaliseProcesso, { tipo: 'falha' }> }

/** Título de um processo numa resposta com mais de um: tipo da ação e número, o que existir. */
export function tituloProcesso(p: ProcessoConsultado, i: number): string {
  return [`*${i + 1}. ${p.tipoAcao ?? `Processo ${ROMANOS[i] ?? i + 1}`}*`, ...(p.numero ? [`Processo: ${p.numero}`] : []), ...(!p.ativo && p.situacao ? [`Situação: ${p.situacao}`] : [])].join('\n');
}

/**
 * Resposta de andamento para um ou dois processos (ou o processo escolhido na lista). Movimentação complexa leva a
 * frase de encaminhamento ao advogado; dúvida jurídica no mesmo turno leva o parágrafo da Dra. Carolina; processo em
 * segredo de justiça leva só o aviso de contato da equipe.
 */
export function mensagemAndamento(nome: string | undefined, itens: ItemResposta[], extras: { duvidaJuridica?: boolean; segredo?: boolean } = {}): string {
  const complexos = itens.map((x, i) => (x.analise.tipo === 'complexa' ? i + 1 : 0)).filter(Boolean);
  const temNovidade = itens.some(x => !x.analise.semNovidade);
  if (itens.length === 1) {
    const so = itens[0]!;
    const p = so.processo;
    // Processo encerrado/arquivado (só quando o cliente pediu): identifica qual é e a situação registrada.
    const cabecalho = !p.ativo ? [p.tipoAcao ? `*${p.tipoAcao}*` : undefined, p.numero ? `Processo: ${p.numero}` : undefined, p.situacao ? `Situação: ${p.situacao}` : undefined].filter(Boolean).join('\n') : undefined;
    return juntar([
      saudacao(nome, temNovidade),
      cabecalho,
      fraseAnalise(so.analise, 'seu'),
      blocoEventos(so.analise.eventos),
      complexos.length ? TEXTO_ENCAMINHAR_ADVOGADO : undefined,
      extras.segredo ? TEXTO_SEGREDO : undefined,
      extras.duvidaJuridica ? TEXTO_DUVIDA_JUNTO : undefined,
      ASSINATURA,
    ]);
  }
  const blocos = itens.map((x, i) => [tituloProcesso(x.processo, i), fraseAnalise(x.analise, 'este'), blocoEventos(x.analise.eventos).replace(/\n\n/g, '\n')].filter(s => s.trim()).join('\n'));
  const encaminhar = complexos.length
    ? `Sobre ${complexos.length === 1 ? `o processo ${complexos[0]}` : `os processos ${complexos.slice(0, -1).join(', ')} e ${complexos.at(-1)}`}, ${TEXTO_ENCAMINHAR_ADVOGADO.charAt(0).toLowerCase()}${TEXTO_ENCAMINHAR_ADVOGADO.slice(1)}`
    : undefined;
  return juntar([
    saudacao(nome, temNovidade),
    'Seguem as informações dos seus processos:',
    ...blocos,
    encaminhar,
    extras.segredo ? TEXTO_SEGREDO : undefined,
    extras.duvidaJuridica ? TEXTO_DUVIDA_JUNTO : undefined,
    ASSINATURA,
  ]);
}

/** Lista para escolha (três ou mais processos), no formato pedido pela Dra. em 30/11/2026. */
export function mensagemLista(nome: string | undefined, processos: ProcessoConsultado[], extras: { segredo?: boolean } = {}): string {
  const itens = processos.map((p, i) => [
    `${i + 1}. Processo ${ROMANOS[i]}`,
    ...(p.tipoAcao ? [`Tipo: ${p.tipoAcao}`] : []),
    ...(p.numero ? [`Processo: ${p.numero}`] : []),
    ...(p.partesContrarias.length ? [`Parte contrária: ${nomesPartes(p.partesContrarias)}`] : []),
    ...(!p.ativo && p.situacao ? [`Situação: ${p.situacao}`] : []),
  ].join('\n'));
  return juntar([
    `${saudacao(nome)}\nLocalizamos os seguintes processos${processos.every(p => p.ativo) ? ' em andamento' : ''}:`,
    itens.join('\n\n'),
    extras.segredo ? TEXTO_SEGREDO : undefined,
    'Por gentileza, responda com o número do processo que deseja consultar.',
  ]);
}

export function nomesPartes(nomes: string[]): string {
  if (nomes.length <= 2) return nomes.join(' e ');
  return `${nomes.slice(0, 2).join(', ')} e outros`;
}

export function mensagemSelecaoInvalida(total: number): string {
  return `Por gentileza, responda só com o número do processo que deseja consultar, de 1 a ${total}.`;
}

export function mensagemDuvidaJuridica(nome: string | undefined): string {
  return juntar([saudacao(nome), TEXTO_DUVIDA_DRA, ASSINATURA]);
}

/**
 * Encaminhamento ao Fernando (falha, identidade, processo não localizado): o modelo já existente, sem pedir de novo
 * a solicitação que o cliente já explicou. Sem nome verificado, só "Olá,".
 */
export function mensagemEncaminhamentoCurta(nome: string | undefined): string {
  return [nome ? `Olá, ${nome}` : 'Olá,', 'Já iremos retornar sua mensagem 😊', '📍 Sua solicitação foi encaminhada para o advogado retornar assim que possível.'].join('\n');
}

/** Texto curto enquanto a Dra. confere a resposta (modo revisão); não traz dado do processo. */
export const TEXTO_EM_CONFERENCIA = 'Vou consultar as informações do seu processo e te retorno em seguida.';
