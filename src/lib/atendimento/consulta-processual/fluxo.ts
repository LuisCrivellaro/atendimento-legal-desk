/**
 * Consulta processual da Anne (pedido da Dra. de 30/11/2026): orquestração pura das seis camadas, com portas.
 *   1. intenção (intencao.ts) → 2. identidade pelo telefone (estrita + cadastro atual) → 3. leitura nova no ProJuris
 *   → 4. validação (dados.ts, movimentos.ts) → 5. texto determinístico (mensagens.ts) → 6. conferência (verificacao.ts).
 * Qualquer falha, ambiguidade ou dado inconsistente vira encaminhamento ao Fernando, sem dado do processo e sem
 * mensagem técnica. Decisão, sentença ou movimentação que exige leitura jurídica: só existência e data, e o advogado
 * responsável explica. Dúvida jurídica: Dra. Carolina. Nada aqui escreve no ProJuris nem envia mensagens: o servidor
 * (fluxo.server.ts) executa a decisão depois de conferir de novo o controle humano.
 */
import type { AIMode } from '../../atendimento';
import type { Conversa } from '../../mock-data';
import type { IdentificacaoEstrita, PessoaComTelefones } from '../../projuris/identificacao';
import type { AndamentoPJ } from '../../projuris/processos';
import { mesmoTelefoneEstrito, telefoneDoRemetente } from '../../projuris/telefone';
import { cpfNoTexto, cpfValido, pessoaPorCpf, vinculoPendentePorCpf, type PessoaCpf, type VinculoProjuris } from '../../projuris/vinculo';
import { primeiroNomeCliente } from '../encaminhamento-advogado';
import { modoEfetivo } from '../secretaria/modos';
import { ultimaIntervencaoHumana } from '../secretaria/origem';
import { projetarProcesso, processoCitado, validarProcessos, type ProcessoConsultado, type ProcessoLido } from './dados';
import type { Intencao } from './intencao';
import { MAX_OPCOES_LISTA, mensagemAndamento, mensagemDuvidaJuridica, mensagemEncaminhamentoCurta, mensagemLista, mensagemPedirCpf, mensagemSelecaoInvalida, TEXTO_CPF_RECEBIDO, TEXTO_DUVIDA_JUNTO, type ItemResposta } from './mensagens';
import { analisarProcesso } from './movimentos';
import { referenciaInformada, type EsperaCpf, type SelecaoProcesso } from './estado';
import { verificarResposta, type ContextoVerificacao } from './verificacao';
import { nomeDoCaso, nomeRegistrado } from '../nome-cliente';

export interface PortasConsultaProcessual {
  agora(): Date;
  /** Índice de telefones (principal único e sem outro cadastro com o número). */
  identificar(telefone: string): Promise<IdentificacaoEstrita>;
  /** Cadastro atual da pessoa (leitura nova). */
  pessoaAtual(codigo: number): Promise<PessoaComTelefones>;
  /** Processos em que a pessoa é cliente (leitura nova). */
  processos(codigoPessoa: number, incluirEncerrados: boolean): Promise<ProcessoLido[]>;
  /** Todas as movimentações do processo (leitura nova, todas as páginas). */
  movimentos(codigoProcesso: number): Promise<AndamentoPJ[]>;
  /** Pessoas com o CPF informado (busca só de leitura), para a confirmação segura de identidade. */
  pessoasPorCpf?: ((cpf: string) => Promise<PessoaCpf[]>) | undefined;
}

export type DestinoEncaminhamento = 'fernando' | 'dra_carolina' | 'advogado_responsavel';
export interface EncaminhamentoConsulta {
  destino: DestinoEncaminhamento;
  /** Código técnico do motivo (registro interno, sem dado pessoal). */
  motivo: string;
  /** Motivo em até 10 palavras para a fila e o relatório (sem número de processo). */
  motivoRelatorio: string;
  /** Processo relacionado (número e tipo), só para a fila interna. */
  processo?: string | undefined;
}

export type DecisaoConsulta =
  | { acao: 'ignorar'; motivo: string }
  | {
    acao: 'responder';
    tipo: 'andamento' | 'lista' | 'selecao_invalida' | 'duvida';
    texto: string;
    nome?: string | undefined;
    codigoPessoa: number;
    citados: number[];
    /** O texto traz informação do processo (no modo revisão vai para a aprovação da revisora). */
    contemDadoProcessual: boolean;
    informados: { codigo: number; andamento: number; data: string }[];
    selecao?: { opcoes: number[]; codigoPessoa: number; incluirEncerrados: boolean } | 'manter_invalida' | 'limpar' | undefined;
    encaminhamentos: EncaminhamentoConsulta[];
    verificacao: ContextoVerificacao;
    /** Fatos para a revisora (modo revisão): movimentações originais usadas, por processo. */
    fatos: { processo: ProcessoConsultado; andamentos: { data: string; hora?: string | undefined; tipo?: string | undefined; descricao: string }[] }[];
  }
  | {
    acao: 'encaminhar'; texto: string; nome?: string | undefined; motivo: string; encaminhamentos: EncaminhamentoConsulta[];
    /** Etapa e tipo da falha, para o log (sem dado pessoal). */ detalhe?: string | undefined;
    /** CPF conferido num único cadastro candidato: vínculo PENDENTE até a equipe confirmar (nenhum dado antes). */
    vinculo?: VinculoProjuris | undefined;
    /** A espera do CPF terminou (respondida ou desistida). */
    encerrarEsperaCpf?: boolean | undefined;
  }
  /** Dúvida de identidade: pede a confirmação segura (CPF), uma vez; o que já se tem nunca é pedido de novo. */
  | { acao: 'pedir_cpf'; texto: string; nome?: string | undefined; motivo: string; codigos: number[] };

export interface EntradaConsulta {
  conversa: Conversa;
  telefone: string;
  texto: string;
  intencao: Intencao;
  selecao?: SelecaoProcesso | undefined;
  /** Primeiro nome do contato como o escritório o salvou (só para a saudação do encaminhamento, nunca para identificar). */
  nomeConversa?: string | undefined;
  /** CPF pedido a este contato e ainda vigente (cadastros candidatos). */
  esperaCpf?: EsperaCpf | undefined;
}

/** "etapa:tipo" de uma falha (tipo do erro do ProJuris, prazo, resposta…), sem números nem dados pessoais. */
export function detalheFalha(etapa: string, erro: unknown): string {
  const e = (erro && typeof erro === 'object' ? erro : {}) as { tipo?: unknown; name?: unknown; message?: unknown };
  const tipo = typeof e.tipo === 'string' ? e.tipo : typeof e.name === 'string' && e.name !== 'Error' ? e.name : 'erro';
  const msg = typeof e.message === 'string' ? e.message.replace(/\d+/g, '#').replace(/\s+/g, ' ').slice(0, 80) : '';
  return `${etapa}:${tipo}${msg ? `:${msg}` : ''}`;
}

/**
 * Primeiro nome do contato como o escritório o salvou ("RT 283 Maria Luiza" → "Maria"; "RT 64/265 - Liliane" →
 * "Liliane"), ou o nome informado pelo cliente. Só serve para cumprimentar no encaminhamento.
 */
export function nomeDoContato(c: Pick<Conversa, 'nome' | 'agenteAna' | 'nomePerfilWhatsApp'>): string | undefined {
  const limpar = (n: string | undefined) => n?.replace(/^\s*(?:(?:RT|AC)\b[\s\-–|:/+.\d]*)+/i, '').replace(/^[\s\-–|:/+.\d]+/, '').trim();
  // Nome registrado só se for nome de pessoa; o nome de perfil do WhatsApp não é nome confirmado (07/12/2026), nem
  // quando ficou gravado como nome do caso (`nomeDoCaso`, 10/12/2026).
  for (const fonte of [nomeRegistrado(c), nomeDoCaso(c) || undefined]) {
    const n = limpar(fonte);
    if (!n || /^whatsapp\b|^novo contato$|^cliente$/i.test(n)) continue;
    const primeiro = n.split(/\s+/)[0] ?? '';
    if (/^[\p{L}'-]{2,40}$/u.test(primeiro) && !/^(?:rt|ac|dra?|sr|sra)$/i.test(primeiro)) return primeiro.charAt(0).toLocaleUpperCase('pt-BR') + primeiro.slice(1).toLocaleLowerCase('pt-BR');
  }
  return undefined;
}

// ---------- Convivência com a equipe ----------
/** Janela de prioridade humana padrão (min): a mesma das automações da secretaria (`janelaPrioridadeHumanaMin`). */
export const JANELA_HUMANA_PADRAO_MIN = 30;

/**
 * A Anne pode responder andamento nesta conversa agora? Bloqueios explícitos que continuam valendo: Anne pausada na
 * conversa, modo Humano/Bloqueado, falha registrada, texto da equipe sendo enviado e intervenção humana ativa.
 *
 * Exceção do Híbrido (03/12/2026, pedido da Dra.): a pergunta sobre o andamento é respondida também no Híbrido. Antes
 * bastava uma mensagem da equipe nas últimas 24 h para a Anne ficar calada, e clientes ficavam sem resposta. Agora só
 * a intervenção humana ativa impede: mensagem da equipe dentro da janela de prioridade humana (padrão 30 min) ou já
 * depois do pedido do cliente (`turnoDesde`). O Híbrido não vira Automático para o resto. A conferência final de
 * controle (`controleHumanoEm`) continua no envio.
 */
export function permissaoConversa(c: Conversa, o: { modoPadrao: AIMode; secretariaLigada: boolean; janelaHumanaMin?: number | undefined; agora: Date; turnoDesde?: string | undefined }): { ok: true; hibrido: boolean } | { ok: false; motivo: string } {
  const a = c.agenteAna;
  if (a?.pausa) return { ok: false, motivo: 'anne_pausada_na_conversa' };
  if ((c.modoIA ?? o.modoPadrao) !== 'Automática') return { ok: false, motivo: 'modo_nao_automatico' };
  if (c.mensagens.some(m => m.de === 'escritorio' && m.envio?.estado === 'enviando')) return { ok: false, motivo: 'equipe_enviando' };
  if (!o.secretariaLigada) return a?.humano ? { ok: false, motivo: 'equipe_no_controle' } : { ok: true, hibrido: false };
  const modo = modoEfetivo(c, o.modoPadrao).modo;
  if (modo === 'humano' || modo === 'bloqueado') return { ok: false, motivo: `modo_${modo}` };
  if (modo === 'automatico') return { ok: true, hibrido: false };
  if (a?.erro) return { ok: false, motivo: 'falha_registrada' };
  const ultima = Date.parse(ultimaIntervencaoHumana(c) ?? '');
  if (Number.isFinite(ultima)) {
    const turno = Date.parse(o.turnoDesde ?? '');
    if (Number.isFinite(turno) && ultima >= turno) return { ok: false, motivo: 'equipe_respondeu_o_pedido' };
    if (o.agora.getTime() - ultima < (o.janelaHumanaMin ?? JANELA_HUMANA_PADRAO_MIN) * 60000) return { ok: false, motivo: 'equipe_em_atendimento' };
  }
  return { ok: true, hibrido: true };
}

// ---------- Decisão ----------
const RELATORIO: Record<string, string> = {
  nao_localizado: 'Andamento do processo: cadastro não localizado pelo telefone',
  telefone_em_mais_de_um_cadastro: 'Andamento do processo: telefone em mais de um cadastro',
  telefone_compartilhado: 'Andamento do processo: telefone compartilhado com outro cadastro',
  telefone_nao_confirmado: 'Andamento do processo: telefone não confirmado no cadastro',
  telefone_nao_principal: 'Andamento do processo: telefone não é o principal',
  vinculo_divergente: 'Andamento do processo: vínculo da conversa divergente',
  vinculo_em_conferencia: 'Andamento do processo: vínculo em conferência pela equipe',
  sem_processo_ativo: 'Andamento do processo: nenhum processo ativo localizado',
  processo_nao_vinculado: 'Pediu processo que não consta no cadastro dele',
  segredo_de_justica: 'Andamento de processo em segredo de justiça',
  falha_consulta: 'Andamento do processo: consulta não concluída',
  dados_inconsistentes: 'Andamento do processo: dados inconsistentes, conferir',
  verificacao_bloqueou: 'Andamento do processo: resposta bloqueada na conferência',
  pedido_de_terceiro: 'Pediu informação do processo de outra pessoa',
  mensagem_suspeita: 'Mensagem com instruções para a assistente, conferir',
  selecao_invalida_repetida: 'Não escolheu o processo na lista enviada',
  muitos_processos: 'Andamento: muitos processos, conferir qual',
  processo_sem_identificacao: 'Andamento: processo sem tipo nem número cadastrado',
  opcao_alterada: 'Andamento: processo escolhido mudou desde a lista',
  pedido_atendimento_humano: 'Pede atendimento humano depois do andamento',
  sem_movimentacao: 'Andamento: processo ainda sem movimentações registradas',
  telefone_provavel: 'Andamento: telefone estrangeiro sem DDI no cadastro',
  confirmar_vinculo_cpf: 'Andamento: confirmar cadastro pelo CPF informado',
  cpf_nao_confere: 'Andamento: CPF informado não confere com o cadastro',
  cpf_ja_informado: 'Andamento: confirmar cadastro (CPF já informado)',
  cpf_sem_resposta: 'Andamento: cliente não confirmou o CPF',
  consulta_automatica_desligada: 'Andamento do processo: responder ao cliente',
  pedido_sem_resposta: 'Andamento do processo: pedido sem resposta automática',
};
const relatorio = (motivo: string) => RELATORIO[motivo] ?? 'Andamento do processo: conferir';

/** Número e tipo para a fila interna (nunca vai ao relatório). */
function rotuloInterno(p: ProcessoConsultado): string {
  return p.segredo ? 'Processo em segredo de justiça (conferir no ProJuris)' : [p.numero ? `nº ${p.numero}` : `código ${p.codigo}`, p.tipoAcao].filter(Boolean).join(' · ');
}

type Identidade = { ok: true; codigo: number; nome?: string | undefined } | { ok: false; motivo: string; candidatos?: number[] | undefined };

/** Dúvidas de identidade em que o CPF (conferido no cadastro e confirmado pela equipe) resolve com segurança. */
const DUVIDA_CONFIRMAVEL = new Set(['nao_localizado', 'telefone_provavel', 'telefone_nao_principal', 'telefone_em_mais_de_um_cadastro', 'telefone_compartilhado']);

/**
 * Camada 2: vínculo confirmado pela equipe (CPF) ou telefone principal único, conferido no cadastro atual. O número
 * do WhatsApp sempre traz o DDI (`telefoneDoRemetente`): número estrangeiro compara DDI + número (03/12/2026).
 */
async function identificar(e: EntradaConsulta, portas: PortasConsultaProcessual): Promise<Identidade> {
  const v: VinculoProjuris | undefined = e.conversa.agenteAna?.vinculoProjuris;
  if (v?.status === 'confirmado' && v.origem === 'cpf' && v.confirmadoPor) return { ok: true, codigo: v.codigoPessoa, nome: primeiroNomeCliente(v.nome) };
  if (v?.status === 'pendente') return { ok: false, motivo: 'vinculo_em_conferencia' };
  const telefone = telefoneDoRemetente(e.telefone);
  const id = await portas.identificar(telefone);
  if (id.tipo === 'telefone_invalido' || id.tipo === 'nao_encontrado') return { ok: false, motivo: 'nao_localizado' };
  if (id.tipo === 'provavel') return { ok: false, motivo: 'telefone_provavel', candidatos: id.codigos };
  if (id.tipo === 'duplicado') return { ok: false, motivo: 'telefone_em_mais_de_um_cadastro', candidatos: id.codigos };
  if (id.tipo === 'compartilhado') return { ok: false, motivo: 'telefone_compartilhado', candidatos: id.codigos };
  if (v?.status === 'confirmado' && v.codigoPessoa !== id.pessoa.codigo) return { ok: false, motivo: 'vinculo_divergente' };
  const atual = await portas.pessoaAtual(id.pessoa.codigo);
  const iguais = atual.telefones.filter(t => mesmoTelefoneEstrito(t.numero, telefone));
  if (!iguais.length) return { ok: false, motivo: 'telefone_nao_confirmado' };
  if (atual.telefones.some(t => t.principal) && !iguais.some(t => t.principal)) return { ok: false, motivo: 'telefone_nao_principal', candidatos: [id.pessoa.codigo] };
  return { ok: true, codigo: id.pessoa.codigo, nome: primeiroNomeCliente(atual.nome, id.pessoa.nome) };
}

/** CPF que a conversa já tem (informado pelo cliente na coleta ou gravado pela equipe): nunca é pedido de novo. */
function cpfConhecido(c: Conversa): string | undefined {
  return cpfValido(c.agenteAna?.dados?.cpf) ?? cpfValido(c.cpf);
}

/** Cadastro com exatamente este CPF (busca só de leitura), e entre os candidatos do telefone quando houver algum. */
async function cadastroDoCpf(cpf: string, candidatos: number[], portas: PortasConsultaProcessual): Promise<PessoaCpf | undefined> {
  if (!portas.pessoasPorCpf) return undefined;
  const p = pessoaPorCpf(cpf, await portas.pessoasPorCpf(cpf));
  return p && (!candidatos.length || candidatos.includes(p.codigo)) ? p : undefined;
}

/**
 * Dúvida de identidade num pedido claro (03/12/2026): pede o CPF uma vez (confirmação segura). O CPF que a conversa já
 * tem é conferido direto, sem perguntar de novo. CPF conferido num único cadastro → vínculo PENDENTE (sênior/admin
 * confirma) e pendência do Fernando; qualquer outra dúvida, Fernando. Nada do processo sai antes da confirmação.
 */
async function duvidaDeIdentidade(e: EntradaConsulta, id: Extract<Identidade, { ok: false }>, generico: boolean, portas: PortasConsultaProcessual): Promise<DecisaoConsulta> {
  if (generico && id.motivo === 'nao_localizado') return { acao: 'ignorar', motivo: 'generico_sem_cliente' };
  if (!DUVIDA_CONFIRMAVEL.has(id.motivo) || !e.conversa.agenteAna) return encaminharFernando(id.motivo, e.nomeConversa);
  const conhecido = cpfConhecido(e.conversa);
  if (conhecido) {
    let pessoa: PessoaCpf | undefined;
    try { pessoa = await cadastroDoCpf(conhecido, id.candidatos ?? [], portas); } catch (erro) { return encaminharFernando('falha_consulta', e.nomeConversa, [], detalheFalha('cpf', erro)); }
    if (!pessoa) return encaminharFernando('cpf_ja_informado', e.nomeConversa, [], id.motivo);
    return { ...encaminharFernando('confirmar_vinculo_cpf', e.nomeConversa, [], id.motivo), vinculo: vinculoPendentePorCpf(pessoa, conhecido, portas.agora()) };
  }
  if (e.esperaCpf) return { ...encaminharFernando('cpf_sem_resposta', e.nomeConversa, [], id.motivo), encerrarEsperaCpf: true };
  return { acao: 'pedir_cpf', texto: mensagemPedirCpf(e.nomeConversa), ...(e.nomeConversa ? { nome: e.nomeConversa } : {}), motivo: id.motivo, codigos: id.candidatos ?? [] };
}

/**
 * Resposta ao pedido de CPF: confere o CPF nos cadastros candidatos (leitura). Confere → vínculo PENDENTE e pendência
 * do Fernando, com o aviso de que a equipe confirma o cadastro; não confere → Fernando. Em nenhum caso sai dado do
 * processo nesta mensagem.
 */
async function responderCpf(e: EntradaConsulta, cpf: string, portas: PortasConsultaProcessual): Promise<DecisaoConsulta> {
  const espera = e.esperaCpf!;
  let pessoa: PessoaCpf | undefined;
  try { pessoa = await cadastroDoCpf(cpf, espera.codigos, portas); }
  catch (erro) { return { ...encaminharFernando('falha_consulta', e.nomeConversa, [], detalheFalha('cpf', erro)), encerrarEsperaCpf: true }; }
  if (!pessoa) return { ...encaminharFernando('cpf_nao_confere', e.nomeConversa, [], espera.motivo), encerrarEsperaCpf: true };
  const base = encaminharFernando('confirmar_vinculo_cpf', e.nomeConversa, [], espera.motivo);
  return { ...base, texto: TEXTO_CPF_RECEBIDO, vinculo: vinculoPendentePorCpf(pessoa, cpf, portas.agora()), encerrarEsperaCpf: true };
}

function encaminharFernando(motivo: string, nome?: string, extra: EncaminhamentoConsulta[] = [], detalhe?: string): Extract<DecisaoConsulta, { acao: 'encaminhar' }> {
  return { acao: 'encaminhar', texto: mensagemEncaminhamentoCurta(nome), ...(nome ? { nome } : {}), motivo, encaminhamentos: [{ destino: 'fernando', motivo, motivoRelatorio: relatorio(motivo) }, ...extra], ...(detalhe ? { detalhe } : {}) };
}

/**
 * Decide a resposta. Não envia nada: o servidor executa, revalidando o controle humano. Erros das portas (API fora,
 * autenticação, resposta inválida) viram encaminhamento ao Fernando, nunca "sem movimentações".
 */
export async function decidirConsultaProcessual(e: EntradaConsulta, portas: PortasConsultaProcessual): Promise<DecisaoConsulta> {
  const i = e.intencao;
  // Resposta ao pedido de CPF (confirmação segura): conferida antes de qualquer outra leitura.
  const cpf = e.esperaCpf ? cpfNoTexto(e.texto) : undefined;
  if (cpf) return responderCpf(e, cpf, portas);
  if (i.tipo === 'nenhuma') return { acao: 'ignorar', motivo: 'sem_pedido_de_andamento' };
  if (i.tipo === 'terceiro') return encaminharFernando('pedido_de_terceiro', e.nomeConversa);
  if (i.tipo === 'suspeita') return encaminharFernando('mensagem_suspeita', e.nomeConversa);
  if (i.tipo === 'selecao_invalida') {
    if (!e.selecao) return { acao: 'ignorar', motivo: 'sem_lista_vigente' };
    if (e.selecao.tentativasInvalidas >= 1) return encaminharFernando('selecao_invalida_repetida', e.nomeConversa);
    const texto = mensagemSelecaoInvalida(e.selecao.opcoes.length);
    return { acao: 'responder', tipo: 'selecao_invalida', texto, codigoPessoa: e.selecao.codigoPessoa, citados: [], contemDadoProcessual: false, informados: [], selecao: 'manter_invalida', encaminhamentos: [], verificacao: { processos: [], citados: [], datas: [], horas: [], textosDados: [] }, fatos: [] };
  }
  const agora = portas.agora();
  let id: Identidade;
  try { id = await identificar(e, portas); } catch (erro) { return encaminharFernando('falha_consulta', e.nomeConversa, [], detalheFalha('identificacao', erro)); }
  if (i.tipo === 'duvida_juridica') {
    if (!id.ok) return { acao: 'ignorar', motivo: `duvida_sem_cliente_confirmado:${id.motivo}` };
    let todos: ProcessoLido[];
    try { todos = await portas.processos(id.codigo, true); } catch { return { acao: 'ignorar', motivo: 'duvida_sem_consulta' }; }
    if (!todos.some(x => x.processo.envolvidos.some(v => v.codigoPessoa === id.codigo && v.cliente))) return { acao: 'ignorar', motivo: 'duvida_sem_processo' };
    return { acao: 'responder', tipo: 'duvida', texto: mensagemDuvidaJuridica(id.nome), nome: id.nome, codigoPessoa: id.codigo, citados: [], contemDadoProcessual: false, informados: [], encaminhamentos: [{ destino: 'dra_carolina', motivo: 'duvida_juridica', motivoRelatorio: 'Dúvida jurídica para a Dra. Carolina' }], verificacao: { nomeCliente: id.nome, processos: [], citados: [], datas: [], horas: [], textosDados: [] }, fatos: [] };
  }
  const generico = i.tipo === 'andamento' && i.generico;
  if (!id.ok) return duvidaDeIdentidade(e, id, generico, portas);
  // Nome da saudação no encaminhamento: o do cadastro conferido; sem ele, o do contato salvo pelo escritório.
  const nomeFila = id.nome ?? e.nomeConversa;
  if (i.tipo === 'selecao' && (!e.selecao || e.selecao.codigoPessoa !== id.codigo)) return encaminharFernando('opcao_alterada', nomeFila);
  const incluirEncerrados = i.tipo === 'selecao' ? !!e.selecao?.incluirEncerrados : i.incluirEncerrados;
  let lidos: ProcessoLido[];
  try { lidos = await portas.processos(id.codigo, incluirEncerrados); } catch (erro) { return encaminharFernando('falha_consulta', nomeFila, [], detalheFalha('processos', erro)); }
  const valid = validarProcessos(lidos, id.codigo);
  if (!valid.ok) return encaminharFernando('dados_inconsistentes', nomeFila, [], `processos:${valid.motivo}`);
  const todos = lidos.map(x => projetarProcesso(x, id.codigo));
  const considerados = incluirEncerrados ? todos : todos.filter(p => p.ativo);
  if (!considerados.length) return generico ? { acao: 'ignorar', motivo: 'generico_sem_processo' } : encaminharFernando('sem_processo_ativo', nomeFila);

  let escolhidos: ProcessoConsultado[];
  if (i.tipo === 'selecao') {
    const codigo = e.selecao!.opcoes[i.opcao - 1];
    const alvo = considerados.find(p => p.codigo === codigo);
    if (!alvo) return encaminharFernando('opcao_alterada', nomeFila);
    escolhidos = [alvo];
  } else {
    const citado = processoCitado(considerados, e.texto);
    if (citado.tipo === 'nao_vinculado') return encaminharFernando('processo_nao_vinculado', nomeFila);
    escolhidos = citado.tipo === 'citados' ? considerados.filter(p => citado.codigos.includes(p.codigo)) : considerados;
  }
  const publicos = escolhidos.filter(p => !p.segredo);
  const segredo = escolhidos.some(p => p.segredo);
  const extras: EncaminhamentoConsulta[] = [
    ...(segredo ? [{ destino: 'fernando' as const, motivo: 'segredo_de_justica', motivoRelatorio: relatorio('segredo_de_justica'), processo: 'Processo em segredo de justiça (conferir no ProJuris)' }] : []),
    ...(i.tipo === 'andamento' && i.duvidaJuridica ? [{ destino: 'dra_carolina' as const, motivo: 'duvida_juridica', motivoRelatorio: 'Dúvida jurídica para a Dra. Carolina' }] : []),
    ...(i.tipo === 'andamento' && i.pedeHumano ? [{ destino: 'fernando' as const, motivo: 'pedido_atendimento_humano', motivoRelatorio: relatorio('pedido_atendimento_humano') }] : []),
  ];
  if (!publicos.length) return encaminharFernando('segredo_de_justica', nomeFila, extras.filter(x => x.motivo !== 'segredo_de_justica'));
  const duvida = i.tipo === 'andamento' && i.duvidaJuridica;
  const textosDados = (ps: ProcessoConsultado[]) => ps.flatMap(p => [p.tipoAcao, p.situacao, ...p.partesContrarias].filter((x): x is string => !!x));

  // Três ou mais: lista para escolha, sem ler movimentações (nenhuma consulta desnecessária).
  if (publicos.length >= 3 && i.tipo !== 'selecao') {
    if (publicos.length > MAX_OPCOES_LISTA) return encaminharFernando('muitos_processos', nomeFila, extras);
    if (publicos.some(p => !p.tipoAcao && !p.numero)) return encaminharFernando('processo_sem_identificacao', nomeFila, extras);
    let texto = mensagemLista(id.nome, publicos, { segredo });
    if (duvida) texto = texto.replace('Por gentileza, responda', `${TEXTO_DUVIDA_JUNTO}\n\nPor gentileza, responda`);
    const verificacao: ContextoVerificacao = { nomeCliente: id.nome, processos: todos, citados: publicos.map(p => p.codigo), datas: [], horas: [], textosDados: textosDados(publicos) };
    return { acao: 'responder', tipo: 'lista', texto, nome: id.nome, codigoPessoa: id.codigo, citados: publicos.map(p => p.codigo), contemDadoProcessual: true, informados: [], selecao: { opcoes: publicos.map(p => p.codigo), codigoPessoa: id.codigo, incluirEncerrados }, encaminhamentos: extras, verificacao, fatos: publicos.map(p => ({ processo: p, andamentos: [] })) };
  }
  if (publicos.length === 2 && publicos.some(p => !p.tipoAcao && !p.numero)) return encaminharFernando('processo_sem_identificacao', nomeFila, extras);

  // Um ou dois (ou o escolhido na lista): leitura nova de todas as movimentações de cada um.
  const itens: ItemResposta[] = [];
  const fatos: Extract<DecisaoConsulta, { acao: 'responder' }>['fatos'] = [];
  for (const p of publicos) {
    let movimentos: AndamentoPJ[];
    try { movimentos = await portas.movimentos(p.codigo); } catch (erro) { return encaminharFernando('falha_consulta', nomeFila, extras, detalheFalha('movimentos', erro)); }
    const analise = analisarProcesso(movimentos, agora, referenciaInformada(e.conversa, p.codigo));
    // Processo sem nenhuma movimentação pública (ex.: ação ainda não distribuída): nada verificado para contar.
    if (analise.tipo === 'falha') return encaminharFernando(analise.motivo === 'sem_movimentacao_publica' ? 'sem_movimentacao' : 'dados_inconsistentes', nomeFila, extras, `movimentos:${analise.motivo}`);
    itens.push({ processo: p, analise });
    fatos.push({ processo: p, andamentos: [{ data: analise.movimento.data, ...(analise.movimento.hora ? { hora: analise.movimento.hora } : {}), ...(analise.movimento.tipo ? { tipo: analise.movimento.tipo } : {}), descricao: analise.movimento.descricao }] });
  }
  const texto = mensagemAndamento(id.nome, itens, { duvidaJuridica: duvida, segredo });
  const complexos = itens.filter(x => x.analise.tipo === 'complexa');
  const encaminhamentos: EncaminhamentoConsulta[] = [
    ...complexos.map(x => ({ destino: 'advogado_responsavel' as const, motivo: 'movimentacao_complexa', motivoRelatorio: 'Explicar ao cliente a última movimentação do processo', processo: rotuloInterno(x.processo) })),
    ...extras,
  ];
  const verificacao: ContextoVerificacao = {
    nomeCliente: id.nome, processos: todos, citados: publicos.map(p => p.codigo),
    datas: itens.flatMap(x => [x.analise.movimento.data, ...x.analise.eventos.map(ev => ev.data)]),
    horas: itens.flatMap(x => x.analise.eventos.flatMap(ev => (ev.hora ? [ev.hora] : []))),
    textosDados: [...textosDados(publicos), ...itens.flatMap(x => x.analise.eventos.flatMap(ev => (ev.modalidade ? [ev.modalidade] : [])))],
  };
  return {
    acao: 'responder', tipo: 'andamento', texto, nome: id.nome, codigoPessoa: id.codigo, citados: publicos.map(p => p.codigo), contemDadoProcessual: true,
    informados: itens.map(x => ({ codigo: x.processo.codigo, andamento: x.analise.movimento.codigo, data: x.analise.movimento.data })),
    ...(i.tipo === 'selecao' ? { selecao: 'limpar' as const } : {}),
    encaminhamentos, verificacao, fatos,
  };
}

/** Camada 6 aplicada à decisão: resposta que não passa vira encaminhamento ao Fernando (sem dado do processo). */
export function conferirDecisao(d: DecisaoConsulta): DecisaoConsulta {
  if (d.acao !== 'responder') return d;
  const v = verificarResposta(d.texto, d.verificacao);
  if (v.ok) return d;
  return { ...encaminharFernando('verificacao_bloqueou', d.nome, d.encaminhamentos.filter(x => x.destino === 'dra_carolina')), motivo: `verificacao_bloqueou:${v.problemas.join(',')}` };
}
