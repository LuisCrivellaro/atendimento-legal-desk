/**
 * Consulta processual da Anne, camada 5: textos ao cliente. Determinísticos, sem modelo: cada campo vem dos dados
 * conferidos (data, frase do catálogo, tipo da ação, número, parte contrária, audiência/perícia). Campo ausente some
 * do texto; nada é completado por suposição. Nunca citam API, ProJuris, sistema, tribunal ou IA.
 *
 * Modelo oficial (pedido da Dra., 03/12/2026), estrutura literal:
 *   Certo, {nomecliente}. Sou membro da equipe da Dra Carolina, e já verifiquei a situação de seu processo.
 *   🔎 {atualização com data}
 *   Ficaremos no aguardo. Assim que houver nova tramitação, você será instruído sobre as próximas etapas do processo, tá ok?
 *   Equipe CS LAWYERS / www.carolinasantos.com.br
 * Cenários: A movimentação nova · B sem movimentação nova · C aguardando decisão do juiz · D audiência/perícia futura
 * (📆 ⏰ 📍 Modalidade) · E decisão complexa (só existência e data; advogado responsável) · F falha na consulta (sem
 * dizer que verificou: `mensagemEncaminhamentoCurta`) · G dois processos.
 */
import type { ProcessoConsultado } from './dados';
import type { AnaliseProcesso, EventoConfirmado } from './movimentos';

export const ASSINATURA = 'Equipe CS LAWYERS\nwww.carolinasantos.com.br';
export const TEXTO_FECHAMENTO = 'Ficaremos no aguardo. Assim que houver nova tramitação, você será instruído sobre as próximas etapas do processo, tá ok?';
export const TEXTO_ENCAMINHAR_ADVOGADO = 'Vamos encaminhar sua solicitação ao advogado responsável para que possa esclarecer os detalhes dessa atualização.';
export const TEXTO_DUVIDA_DRA = 'Vamos encaminhar sua dúvida à Dra. Carolina para que ela possa orientar você corretamente.\nAssim que possível, retornaremos sua mensagem.';
export const TEXTO_DUVIDA_JUNTO = 'Sobre a sua outra pergunta, vamos encaminhá-la à Dra. Carolina para que ela possa orientar você corretamente. Assim que possível, retornaremos sua mensagem.';
export const TEXTO_SEGREDO = 'Sobre um dos seus processos, nossa equipe vai entrar em contato com você.';
const ROMANOS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const MAX_OPCOES_LISTA = ROMANOS.length;

export function saudacao(nome: string | undefined, tudoBem = false): string {
  return `Olá${nome ? `, ${nome}` : ''}!${tudoBem ? ' Tudo bem?' : ''} 😊`;
}

/** Abertura do modelo oficial. Sem nome conferido, só "Certo." (nunca um nome que não veio do cadastro). */
export function aberturaOficial(nome: string | undefined, varios = false): string {
  return `Certo${nome ? `, ${nome}` : ''}. Sou membro da equipe da Dra Carolina, e já verifiquei a situação de ${varios ? 'seus processos' : 'seu processo'}.`;
}

/** Cenário D: audiência/perícia confirmada no registro (só os campos que existem; modalidade só quando escrita). */
export function blocoEventos(eventos: EventoConfirmado[]): string {
  return eventos.map(e => [
    e.tipo === 'audiencia' ? 'Próxima audiência:' : 'Próxima perícia:',
    `📆 Data: ${e.data}`,
    ...(e.hora ? [`⏰ Horário: ${e.hora}`] : []),
    ...(e.modalidade ? [`📍 Modalidade: ${e.modalidade}`] : []),
  ].join('\n')).join('\n\n');
}

/**
 * Atualização com data de um processo (o que vem depois da 🔎). `alvo`: "no seu processo" (um) ou "neste processo"
 * (vários). A: movimentação nova; B: sem movimentação nova desde a última informada; C: com o juiz para análise
 * ("aguarda a decisão do juiz", só quando é a movimentação mais recente de todas); E: decisão/sentença, só existência
 * e data.
 */
export function fraseAnalise(a: Exclude<AnaliseProcesso, { tipo: 'falha' }>, alvo: 'seu' | 'este'): string {
  const doProcesso = alvo === 'seu' ? 'no seu processo' : 'neste processo';
  const atual = a.tipo === 'informar' && a.situacao ? ` Atualmente, ${a.situacao}.` : '';
  if (a.semNovidade) {
    return `Até o momento, não houve nova movimentação ${doProcesso}. A última atualização foi em ${a.movimento.data}, referente ${a.movimento.classificacao.resumo ?? 'a uma movimentação'}.${atual}`;
  }
  if (a.tipo === 'complexa') return `Em ${a.movimento.data}, houve ${a.movimento.classificacao.rotulo ?? 'uma nova movimentação'} ${doProcesso}.`;
  return `Em ${a.movimento.data}, ${a.movimento.classificacao.frase}.${atual}`;
}

const juntar = (partes: (string | undefined | false)[]) => partes.filter((p): p is string => !!p && !!p.trim()).join('\n\n');

export interface ItemResposta { processo: ProcessoConsultado; analise: Exclude<AnaliseProcesso, { tipo: 'falha' }> }

/** Título de um processo numa resposta com mais de um: tipo da ação e número, o que existir. */
export function tituloProcesso(p: ProcessoConsultado, i: number): string {
  return [`*${i + 1}. ${p.tipoAcao ?? `Processo ${ROMANOS[i] ?? i + 1}`}*`, ...(p.numero ? [`Processo: ${p.numero}`] : []), ...(!p.ativo && p.situacao ? [`Situação: ${p.situacao}`] : [])].join('\n');
}

/**
 * Resposta de andamento no modelo oficial, para um ou dois processos (ou o escolhido na lista). Movimentação complexa
 * leva a frase de encaminhamento ao advogado; dúvida jurídica no mesmo turno leva o parágrafo da Dra. Carolina;
 * processo em segredo de justiça leva só o aviso de contato da equipe.
 */
export function mensagemAndamento(nome: string | undefined, itens: ItemResposta[], extras: { duvidaJuridica?: boolean; segredo?: boolean } = {}): string {
  const complexos = itens.map((x, i) => (x.analise.tipo === 'complexa' ? i + 1 : 0)).filter(Boolean);
  if (itens.length === 1) {
    const so = itens[0]!;
    const p = so.processo;
    // Processo encerrado/arquivado (só quando o cliente pediu): identifica qual é e a situação registrada.
    const cabecalho = !p.ativo ? [p.tipoAcao ? `*${p.tipoAcao}*` : undefined, p.numero ? `Processo: ${p.numero}` : undefined, p.situacao ? `Situação: ${p.situacao}` : undefined].filter(Boolean).join('\n') : '';
    return juntar([
      aberturaOficial(nome),
      `🔎 ${cabecalho ? `${cabecalho}\n` : ''}${fraseAnalise(so.analise, 'seu')}`,
      blocoEventos(so.analise.eventos),
      complexos.length ? TEXTO_ENCAMINHAR_ADVOGADO : undefined,
      extras.segredo ? TEXTO_SEGREDO : undefined,
      extras.duvidaJuridica ? TEXTO_DUVIDA_JUNTO : undefined,
      TEXTO_FECHAMENTO,
      ASSINATURA,
    ]);
  }
  // Cenário G: cada processo com a sua 🔎, separados.
  const blocos = itens.map((x, i) => [`🔎 ${tituloProcesso(x.processo, i)}`, fraseAnalise(x.analise, 'este'), blocoEventos(x.analise.eventos).replace(/\n\n/g, '\n')].filter(s => s.trim()).join('\n'));
  const encaminhar = complexos.length
    ? `Sobre ${complexos.length === 1 ? `o processo ${complexos[0]}` : `os processos ${complexos.slice(0, -1).join(', ')} e ${complexos.at(-1)}`}, ${TEXTO_ENCAMINHAR_ADVOGADO.charAt(0).toLowerCase()}${TEXTO_ENCAMINHAR_ADVOGADO.slice(1)}`
    : undefined;
  return juntar([
    aberturaOficial(nome, true),
    ...blocos,
    encaminhar,
    extras.segredo ? TEXTO_SEGREDO : undefined,
    extras.duvidaJuridica ? TEXTO_DUVIDA_JUNTO : undefined,
    TEXTO_FECHAMENTO,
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
 * Cenário F e encaminhamento ao Fernando (falha, identidade, processo não localizado): o modelo já existente, sem
 * pedir de novo a solicitação que o cliente já explicou e sem dizer que verificou o processo. Sem nome verificado,
 * só "Olá,".
 */
export function mensagemEncaminhamentoCurta(nome: string | undefined): string {
  return [nome ? `Olá, ${nome}` : 'Olá,', 'Já iremos retornar sua mensagem 😊', '📍 Sua solicitação foi encaminhada para o advogado retornar assim que possível.'].join('\n');
}

/**
 * Confirmação segura de identidade (03/12/2026): o número do WhatsApp não confirma sozinho o cadastro (número
 * estrangeiro sem DDI no cadastro, telefone que não é o principal, cadastro não localizado). Pede o CPF, que é
 * conferido no cadastro e passa pela confirmação da equipe antes de qualquer dado do processo.
 */
export function mensagemPedirCpf(nome: string | undefined): string {
  return `${nome ? `Certo, ${nome}.` : 'Certo.'} Para sua segurança, antes de passar informações do processo preciso confirmar o seu cadastro. Pode me informar o seu CPF?`;
}

/** CPF recebido: a equipe confere o cadastro e retorna (nenhum dado do processo antes da confirmação). */
export const TEXTO_CPF_RECEBIDO = 'Obrigada! Vou confirmar seu cadastro com a equipe e te retorno em seguida com a atualização do processo.';

/** Texto curto enquanto a Dra. confere a resposta (modo revisão); não traz dado do processo. */
export const TEXTO_EM_CONFERENCIA = 'Vou consultar as informações do seu processo e te retorno em seguida.';
