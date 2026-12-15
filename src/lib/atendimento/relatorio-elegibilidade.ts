import type { Conversa, Mensagem } from '../mock-data';
import { historicoContato } from './ana-contexto';
import type { RelacionamentoAna } from './ana-relacionamento';
import { emColeta } from './coleta';
import { pedidoNoticiaProcesso } from './consulta-processo';
import { somenteDra } from './consulta-processual/encaminhamento';
import { respondidaPelaConsulta } from './consulta-processual/estado';
import { diaSP, encaminhamentoAberto, pedidoAgendaTexto, respostaEfetivaEquipe } from './encaminhamento-advogado';
import { classificarMensagemComercial } from './filtro-comercial';
import { clienteEncerrou, mensagemDePedido, soCortesia } from './pedido-cliente';
import { ASSUNTO_JURIDICO, competenciaAnne, ESCOLHA_HORARIO, pedidoForte, processoJaDecidido, prometeuRetorno } from './reconciliacao-advogado';
import { assuntosDoTexto, descricaoConsolidada, rotulosDaMensagem, textoDaPessoa, tipoDoDocumento } from './relatorio-descricao';
import { origemMensagem } from './secretaria/origem';
import { pedidoClaroDeAtendimento, TIPOS_DE_EMPRESA } from './triagem-mensagem';

/**
 * Quem entra no relatório do Fernando (15/12/2026, `docs/RELATORIO_FERNANDO_2026-12-15.md`). Puro, sem modelo e sem
 * gravar nada: cada conversa é lida inteira na hora do envio e só entra se TUDO valer:
 * - é uma pessoa (nem propaganda, nem robô, nem aviso automático de outra empresa); caso ambíguo fica para a equipe
 *   conferir no MANAGER ADV;
 * - há um pedido dela sem resposta da equipe, que a Anne não resolveu e que ela mesma não encerrou;
 * - a mensagem que abriu o pedido tem no máximo 5 dias corridos (calendário de São Paulo).
 * Quem fica de fora continua no Atendimento e na fila do advogado exatamente como estava.
 */
export const DIAS_MAXIMOS_RELATORIO = 5;
/** Sem nenhuma resposta depois disto, o pedido está parado (a Anne responde em minutos, inclusive na recuperação). */
const SEM_RESPOSTA_MS = 30 * 60000;
/** Detalhes do mesmo pedido costumam chegar no mesmo dia; assunto diferente depois disto é um pedido novo. */
const MESMO_PEDIDO_MS = 24 * 3600000;

export type MotivoForaRelatorio =
  | 'respondida' | 'anne_atende' | 'prazo' | 'automatica' | 'ambigua' | 'sem_pedido' | 'encerrada_pelo_cliente'
  | 'dra_carolina' | 'fora_do_whatsapp';
export const ROTULO_FORA_RELATORIO: Record<MotivoForaRelatorio, string> = {
  respondida: 'já respondida pela equipe',
  anne_atende: 'resolvida ou em atendimento pela Anne',
  prazo: `pedido com mais de ${DIAS_MAXIMOS_RELATORIO} dias (continua na fila do Atendimento)`,
  automatica: 'propaganda, robô ou aviso automático',
  ambigua: 'pode ser propaganda ou robô: a equipe confere',
  sem_pedido: 'sem pedido à equipe (saudação, agradecimento ou conversa pessoal)',
  encerrada_pelo_cliente: 'o cliente disse que resolveu ou não precisa mais',
  dra_carolina: 'dúvida jurídica encaminhada à Dra. Carolina',
  fora_do_whatsapp: 'conversa sem mensagens do WhatsApp',
};

export interface EntradaAvaliacao {
  agora: Date;
  /** Relação com o escritório (`relacionamentoAna`). */
  situacao: RelacionamentoAna['situacao'];
  /** Nome salvo no WhatsApp do escritório com código RT/AC: cliente da casa. */
  salvoComoCliente?: boolean | undefined;
  canal?: string | undefined;
}
export type AvaliacaoRelatorio =
  | { incluir: true; desde: string; descricao: string; mensagens: string[] }
  | { incluir: false; motivo: MotivoForaRelatorio; desde?: string | undefined };

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const tempo = (m: Pick<Mensagem, 'dataHora'>) => Date.parse(m.dataHora ?? '');

/** Dias corridos no calendário de São Paulo: mesma data = 0, ontem = 1. */
export function diasCorridos(desde: string | number, agora: Date): number {
  const d = new Date(desde);
  if (!Number.isFinite(d.getTime())) return 0;
  return Math.max(0, Math.round((Date.parse(diaSP(agora)) - Date.parse(diaSP(d))) / 86400000));
}

// ---------- Resposta da equipe ----------
/** A mensagem do escritório chegou a sair? Reserva, falha e anexo só guardado não são resposta ao cliente. */
function saiu(m: Mensagem): boolean {
  if (m.envio || m.status === 'simulada') return false;
  if (!m.arquivo && m.tipo !== 'audio') return true;
  return !!m.status || !!m.idExterno || !!m.idWhatsApp || !!m.envioAnexo?.enviadoEm || !m.path;
}
const SAUDACOES = /\b(?:ola|oi+e?|bom dia|boa tarde|boa noite|tudo bem|tudo bom|como vai|prezad[oa]s?|dra?|doutora?|sra?|senhora?)\b/g;
const PROMETE = /\b(?:vou|vamos|irei|iremos) (?:te |lhe |ja |dar uma )?(?:ver|verific\w*|confer\w*|chec\w*|analis\w*|olh\w*|consult\w*|retorn\w*|respond\w*|falar|pedir|ligar|cham\w*|pergunt\w*)\b|\b(?:te|lhe) (?:retorno|respondo|ligo|chamo|aviso)\b|\b(?:um|so um) (?:momento|minuto|instante|segundo)\b|\baguard(?:e|em|a|ar)\b|\bja (?:vejo|verifico|retorno|respondo|ligo)\b|\b(?:verificando|conferindo|analisando)\b|\bassim que\b/;
const RESPONDE = /^(?:sim|nao|isso|exato|correto|pode|podem|claro)\b|\b(?:ja (?:foi|esta|fiz|enviei|mandei|protocol\w+|falei|respondi)|foi (?:protocolad|enviad|marcad|agendad|confirmad|assinad|julgad|pag|deferid|indeferid|resolvid)\w*|esta (?:marcad|agendad|confirmad|tudo certo|em dia|com o juiz|aguardando)\w*|ainda nao|sem novidades?|estamos aguardando|pode (?:sim|vir|mandar|enviar|trazer|ficar)|nao precisa|nao pode|(?:te |lhe )?liguei|falamos|segue|seguem|resolvid[oa]|confirmad[oa]|agendad[oa]|marcad[oa]|protocolad[oa])\b|https?:\/\/|\br\$ ?\d|\b\d{1,2}\/\d{1,2}\b|\b(?:as )?\d{1,2}(?:h\d{0,2}|:\d{2})\b/;

/**
 * A equipe respondeu? Vale a resposta efetiva de sempre (`respostaEfetivaEquipe`) e também, desde 15/12/2026, a
 * resposta curta com conteúdo ("Sim, pode", "Já foi protocolado", "Amanhã às 14h"), a nota de voz e o arquivo que
 * saíram para o cliente. Saudação, "vou verificar" e "um momento" continuam não sendo resposta.
 */
export function equipeRespondeu(m: Mensagem): boolean {
  if (origemMensagem(m) !== 'equipe' || !saiu(m)) return false;
  if (m.tipo === 'audio' || m.arquivo && !m.figurinha) return true;
  if (respostaEfetivaEquipe(m.texto)) return true;
  const t = fold(m.texto).replace(SAUDACOES, ' ').replace(/^[\s,.!;:-]+/, '').replace(/\s+/g, ' ').trim();
  return !!t && !PROMETE.test(t) && RESPONDE.test(t);
}

// ---------- Pessoa, propaganda ou robô ----------
/** Primeira pessoa que robô e anúncio não usam ("estou aqui para ajudar" e "gostaria de…" não entram). */
const PESSOA = /\b(?:eu|meu|minha|meus|minhas|comigo|preciso|precisava|queria|recebi|fui|fomos|me ajud\w*|me lig\w*|me respond\w*|me retorn\w*)\b|\bpode(?:m|ria|riam)? (?:me )?(?:mandar|enviar|passar|ver|verificar|ajudar|dizer|explicar|ligar)\b/;
/** Cliente da casa que chama a doutora ou pergunta: nunca é tratado como aviso automático só pelo assunto ("2ª via"). */
const CLIENTE_FALANDO = /\?|\b(?:dra?|doutora?)\b/;
/** Pessoa oferecendo serviço ao escritório (marketing, sistema, leads): não é cliente; a equipe decide se responde. */
const OFERTA_AO_ESCRITORIO = /\b(?:marketing|trafego pago|gest(?:ao|or\w*) de (?:redes|trafego|midias)|software|sistema|plataforma|leads|captacao de clientes|google ads|consultoria)\b.{0,60}\b(?:para|com|de) (?:escritorios?|advogad\w+|advocacia)\b/;
/**
 * Pedido que a regra da fila (`mensagemDePedido`) não reconhece: "o que eu faço?", "pode mandar?", compra não entregue,
 * golpe. Só no relatório: a fila da tela não mudou.
 */
const OUTRO_PEDIDO = /\bo que (?:eu )?(?:faco|devo|posso|tenho|fazer)\b|\bdevo \w+[aei]r\b|\bpode(?:m|ria|riam)? (?:me )?(?!ser\b|ir\b|deixar\b|crer\b)\w+[aei]r\b|\b(?:nao|nunca) (?:me )?(?:entreg|devolv|reembols|ressarc)\w*|\b(?:golpe|vitima|enganad[oa]|lesad[oa])\b/;
/** "Bom dia Dra, tudo bem com a senhora?" é cumprimento, não pergunta ao escritório. */
const soCumprimento = (texto: string) => !fold(texto).replace(SAUDACOES, ' ').replace(/\b(?:com|a|o|e|ai|voces?|vcs?|senhora?|esta|estao|por)\b/g, ' ').replace(/[^a-z0-9]+/g, '');
const pedeAlgo = (texto: string) => !!texto && !soCumprimento(texto) && (mensagemDePedido(texto) || !soCortesia(texto) && !clienteEncerrou(texto) && OUTRO_PEDIDO.test(fold(texto)));
/**
 * Avisos que o filtro da Anne não separa (ele decide o que ela responde e não foi alterado): pesquisa de satisfação,
 * número que não recebe resposta, 2ª via, renegociação, venda de imóvel ou consórcio, lembrete de clínica, vitrine de
 * loja e os pedidos de dado de um robô no meio da conversa ("Informe o número do pedido").
 */
const AVISO_AUTOMATICO: RegExp[] = [
  /\bpesquisa de satisfacao\b|\bavalie (?:o |a |seu |sua |nosso |nossa )|\b(?:nota|avali\w*|recomend\w*|satisfacao)\b.{0,60}\b(?:0|1) a (?:5|10)\b|\bde (?:0|1) a (?:5|10)\b.{0,60}\b(?:nota|avali\w*|recomend\w*|satisf\w*)/,
  /\bnao responda\b|\bcanal exclusivo\b|\b(?:mensagem|aviso) (?:enviad[oa] )?automatic|\bnumero (?:e )?(?:exclusivo|somente|apenas) para\b/,
  /\b2 ?[aª]? via\b|\bsegunda via\b|\bsua fatura\b|\bseu boleto\b|\bfatura (?:digital|do mes|em aberto|disponivel)\b/,
  /\b(?:negocie|renegocie|regularize|quite|parcele)\b|\blimpa(?:r)? (?:seu )?nome\b|\bserasa\b.{0,60}\b(?:acordo|desconto|oferta|proposta)|\b(?:consta|constam|identificamos)\b.{0,50}\b(?:aberto|debito|pendenci|divida|atraso)/,
  /\bconsorcio\b.{0,80}\b(?:contemplad|carta|parcela|lance|sorteio)|\b(?:apartamentos?|imove(?:l|is)|lotes?|terrenos?)\b.{0,80}\b(?:a partir|financia|entrada|lancamento|plantao|visite|pronto)/,
  /\b(?:lembramos|lembrete|confirme)\b.{0,60}\b(?:consulta|exame|presenca|agendamento|horario)\b.{0,80}\b(?:dr|clinica|laboratorio|responda|digite|sim|unidade)/,
  /\b(?:confira|conheca|venha|chegou|chegaram|temos|aproveitem?)\b.{0,60}\b(?:novidades|lancamentos?|colecao|catalogo|cardapio|promoc\w*|ofertas?|produtos|modelos|delivery)\b/,
  /^(?:por favor,? |por gentileza,? )?(?:informe|digite|selecione|insira|escolha)\b.{0,60}\b(?:numero|pedido|cpf|cnpj|cep|protocolo|opcao|nome completo|codigo|e-?mail)\b/,
  /\bprezad[oa]s? (?:cliente|consumidor|associad|parceir|usuari|beneficiari)/,
  /\b(?:atendimento|chamado|conversa|sessao) (?:foi )?(?:encerrad|finalizad|transferid)\w*\b|\bpor (?:falta de|ausencia de) (?:interacao|resposta)\b/,
];

export type LeituraContato = 'pessoa' | 'automatica' | 'duvida';
/** Uma mensagem do contato, só pelo conteúdo. Número comercial, conta Business ou contato não salvo nunca decidem. */
export function lerMensagemContato(m: Mensagem, clienteDaCasa: boolean): LeituraContato {
  // A triagem já separou: "comercial" é automática; "duvida" já tem aviso para a equipe conferir.
  if (m.filtroComercial) return m.filtroComercial.resultado === 'comercial' ? 'automatica' : 'duvida';
  const texto = textoDaPessoa(m);
  if (!texto) return 'pessoa';
  const t = fold(texto);
  const claro = pedidoClaroDeAtendimento(texto);
  if (m.tipoWhatsApp && TIPOS_DE_EMPRESA.has(m.tipoWhatsApp) && !claro) return clienteDaCasa ? 'duvida' : 'automatica';
  const r = classificarMensagemComercial(texto, { contatoConhecido: false });
  const proprios = r.sinaisCliente.filter(s => s !== 'assunto jurídico');
  if (r.resultado === 'comercial') return clienteDaCasa || m.encaminhada ? 'duvida' : 'automatica';
  if (OFERTA_AO_ESCRITORIO.test(t)) return 'duvida';
  if (r.resultado === 'duvida') return r.pontos < 12 && (PESSOA.test(t) || clienteDaCasa && pedeAlgo(texto)) ? 'pessoa' : 'duvida';
  if (!proprios.length && !PESSOA.test(t) && !(clienteDaCasa && CLIENTE_FALANDO.test(t)) && AVISO_AUTOMATICO.some(re => re.test(t))) return clienteDaCasa || m.encaminhada ? 'duvida' : 'automatica';
  return 'pessoa';
}

/** Pedido escrito claramente por uma pessoa (decide quando a conversa também tem mensagens automáticas). */
function pedidoDePessoa(m: Mensagem): boolean {
  const texto = textoDaPessoa(m);
  if (!texto) return false;
  return pedidoClaroDeAtendimento(texto) || PESSOA.test(fold(texto)) && pedeAlgo(texto)
    || classificarMensagemComercial(texto, { contatoConhecido: false }).sinaisCliente.some(s => s !== 'assunto jurídico');
}

// ---------- Passagem da conversa para a equipe ----------
const PASSAGEM = /\bdirecionad[oa] (?:a|para) (?:a )?nossa equipe\b|\bencaminh\w+ (?:o )?(?:seu|sua) (?:atendimento|solicitacao|conversa|duvida|mensagem)\b|\bfica com a equipe\b|\bpara (?:a )?equipe conferir\b|\bconferencia da equipe\b/;
const AGENDA_DA_ANNE = /\bhorarios? livres?\b|\bqual (?:o |destes |desses )?horario\b|\bfica melhor para voce\b|\bconsulta\b.{0,60}\b(?:agendada|confirmada|marcada|remarcada|cancelada)\b/;
/** A Anne (ou uma rotina) disse que a equipe continua o atendimento. */
export const passouParaEquipe = (texto: string) => PASSAGEM.test(fold(texto));
const CONVIDA = /\bcomo (?:posso|podemos) (?:te |lhe )?ajudar\b|\bqual (?:e )?(?:o )?(?:seu )?assunto\b/;

// ---------- Pedidos ----------
interface Pedido { m: Mensagem; t: number; texto: string; midia?: 'audio' | 'documento' | undefined; assuntos: string[]; rotulos: string[]; cobranca: boolean }
const COBRANCA = /\b(?:alguma|tem|teve|temos) (?:alguma )?(?:novidade|noticia|resposta|posicao|retorno)|\bainda (?:estou |to )?(?:esperando|aguardando|sem (?:resposta|retorno))|\b(?:estou|to|fico|sigo|continuo) (?:no aguardo|esperando|aguardando)|\bninguem (?:me )?(?:responde|respondeu|retornou)|\b(?:conseguiu|conseguiram) (?:ver|verificar|analisar|olhar|falar|resolver)|\bmandei (?:mensagem|msg)|\b(?:preciso|aguardo|espero) (?:de )?(?:um |uma |o seu |a sua |seu |sua )?(?:retorno|resposta)\b/;
const ASSUNTOS_DE_AGENDA = new Set(['agendamento', 'remarcacao', 'cancelamento', 'contato', 'informacao', 'retorno']);

/** Motivo gravado pela consulta processual, sem o detalhe interno ("telefone em mais de um cadastro", segredo…). */
function rotuloConsultaProcessual(motivo: string): string {
  if (/^Explicar/i.test(motivo)) return 'Explicação da última movimentação do processo';
  return /atendimento humano/i.test(motivo) ? 'Pedido de contato do advogado' : 'Andamento do processo';
}

/**
 * Agrupa os pedidos em pendências, cada uma com a data da mensagem que a abriu. Cobrança, detalhe do mesmo dia e
 * mensagem do mesmo assunto ficam na pendência aberta e não mudam a data; assunto diferente (depois do primeiro dia) ou
 * qualquer pedido feito depois que a anterior passou do prazo abre outra.
 */
function pendenciasDosPedidos(pedidos: Pedido[]): { inicio: number; itens: Pedido[] }[] {
  const lista: { inicio: number; itens: Pedido[] }[] = [];
  for (const p of pedidos) {
    const vivas = lista.filter(x => diasCorridos(x.inicio, new Date(p.t)) <= DIAS_MAXIMOS_RELATORIO);
    const alvo = vivas.find(x => x.itens.some(i => i.assuntos.some(a => p.assuntos.includes(a))))
      ?? vivas.find(x => p.t - x.inicio <= MESMO_PEDIDO_MS)
      ?? (p.cobranca ? vivas.at(-1) : undefined);
    if (alvo) alvo.itens.push(p); else lista.push({ inicio: p.t, itens: [p] });
  }
  return lista;
}

function ultimoIndice<T>(lista: readonly T[], f: (x: T) => boolean): number {
  for (let i = lista.length - 1; i >= 0; i--) if (f(lista[i]!)) return i;
  return -1;
}

/** Avalia a conversa inteira agora. Não altera nada. */
export function avaliarParaRelatorio(c: Conversa, e: EntradaAvaliacao): AvaliacaoRelatorio {
  const canal = e.canal ?? 'ultramsg';
  const agora = e.agora.getTime();
  const fora = (motivo: MotivoForaRelatorio, desde?: number): AvaliacaoRelatorio => ({ incluir: false, motivo, ...(desde !== undefined && Number.isFinite(desde) ? { desde: new Date(desde).toISOString() } : {}) });
  const hist = historicoContato(c, canal);
  if (!(c.mensagens ?? []).some(m => m.canal === canal)) return fora('fora_do_whatsapp');
  const aberto = encaminhamentoAberto(c, canal, e.agora);
  if (aberto && somenteDra(aberto)) return fora('dra_carolina', Date.parse(aberto.criadoEm));

  // 1. Só o que veio depois da última resposta da equipe ou da marcação Respondido/Concluído feita por ela.
  let ultimaResposta = -1;
  hist.forEach((m, i) => { if (equipeRespondeu(m)) ultimaResposta = i; });
  const marca = Math.max(-Infinity, ...(c.encaminhamentos ?? []).flatMap(x => x.historico.filter(h => h.status === 'respondido' || h.status === 'concluido').map(h => Date.parse(h.em))).filter(Number.isFinite));
  const trecho = hist.slice(ultimaResposta + 1).filter(m => !(tempo(m) <= marca));
  const respondida = ultimaResposta >= 0 || Number.isFinite(marca);
  const doCliente = trecho.filter(m => m.de === 'cliente' && Number.isFinite(tempo(m)));
  if (!doCliente.length) return fora(respondida ? 'respondida' : 'sem_pedido');

  // 2. Pessoa, propaganda ou robô: cada mensagem e, para quem não é cliente da casa, o conjunto da conversa.
  const clienteDaCasa = e.situacao === 'ativo' || e.situacao === 'em_atendimento' || !!e.salvoComoCliente || !!c.contrato || !!c.consultaAgendada || (c.processos?.length ?? 0) > 0;
  const recentes = hist.filter(m => m.de === 'cliente').slice(-30);
  const leituras = new Map(recentes.concat(doCliente).map(m => [m.id, lerMensagemContato(m, clienteDaCasa)] as const));
  const ha = (l: LeituraContato) => recentes.some(m => leituras.get(m.id) === l);
  const temPessoa = recentes.some(m => leituras.get(m.id) === 'pessoa' && pedidoDePessoa(m));
  const ciclo = c.agenteAna?.cicloRobo;
  if (!clienteDaCasa && !temPessoa) {
    if (ha('automatica') || ciclo && Date.parse(ciclo.ate) > agora) return fora('automatica', tempo(doCliente[0]!));
    if (ha('duvida')) return fora('ambigua', tempo(doCliente[0]!));
  }
  // Conversa com robô e pessoa no mesmo número: só conta o que é claramente de pessoa.
  const soClaro = !clienteDaCasa && ha('automatica');
  const humanas = doCliente.filter(m => leituras.get(m.id) === 'pessoa' && (!soClaro || pedidoDePessoa(m) || soCortesia(m.texto) || clienteEncerrou(m.texto)));
  if (!humanas.length) return fora(doCliente.some(m => leituras.get(m.id) === 'duvida') ? 'ambigua' : 'automatica', tempo(doCliente[0]!));

  // 3. O próprio cliente encerrou: o que veio antes não conta mais. Agradecer não encerra nada.
  const fim = ultimoIndice(humanas, m => clienteEncerrou(textoDaPessoa(m)));
  const abertas = humanas.slice(fim + 1);

  // 4. Pedidos sem resposta que não são da Anne ou que ela passou para a equipe.
  const escritorio = trecho.filter(m => m.de === 'escritorio' && saiu(m));
  const posicao = new Map(trecho.map((m, i) => [m.id, i] as const));
  const depoisDe = (m: Mensagem) => escritorio.filter(x => posicao.get(x.id)! > posicao.get(m.id)!);
  const semNenhumaResposta = (m: Mensagem) => !depoisDe(m).length && agora - tempo(m) >= SEM_RESPOSTA_MS;
  const daAnne = (x: Mensagem) => origemMensagem(x) !== 'equipe';
  /** Passagem para a equipe (ou promessa de retorno) depois da mensagem, sem a Anne ter retomado a agenda depois. */
  const comAEquipe = (m: Mensagem) => {
    const depois = depoisDe(m);
    const i = ultimoIndice(depois, x => passouParaEquipe(x.texto) || prometeuRetorno(x.texto));
    return i >= 0 && !depois.slice(i + 1).some(x => daAnne(x) && AGENDA_DA_ANNE.test(fold(x.texto)));
  };
  const abertoPelaAnne = (id: string) => (c.encaminhamentos ?? []).some(x => x.origem !== 'reconciliacao' && (x.mensagemOrigemId === id || x.mensagensCliente.includes(id)));
  /** Pergunta simples que a própria Anne respondeu (endereço, horário do escritório…), nunca assunto jurídico. */
  const anneRespondeu = (m: Mensagem, texto: string, assuntos: string[]) => !abertoPelaAnne(m.id) && !ASSUNTO_JURIDICO.test(fold(texto)) && assuntos.every(a => ASSUNTOS_DE_AGENDA.has(a))
    && hist.some(x => origemMensagem(x) === 'anne' && saiu(x) && (x.respostaAnaDe === m.id || !!m.agrupadaCom && x.respostaAnaDe === m.agrupadaCom)
      && !passouParaEquipe(x.texto) && !prometeuRetorno(x.texto) && !CONVIDA.test(fold(x.texto)) && !/\?\s*$/.test(x.texto));

  let comAnne = false;
  const pedidos: Pedido[] = [];
  for (const m of abertas) {
    const texto = textoDaPessoa(m);
    const t = tempo(m);
    const consulta = (c.encaminhamentos ?? []).find(x => x.origemFluxo === 'consulta_processual' && x.motivoRelatorio && (x.mensagemOrigemId === m.id || x.mensagensCliente.includes(m.id)));
    const assuntos = assuntosDoTexto(texto);
    const base = { m, t, texto, assuntos, cobranca: COBRANCA.test(fold(texto)) };
    if (m.tipo === 'audio') { pedidos.push({ ...base, midia: 'audio', rotulos: [] }); continue; }
    const pede = pedeAlgo(texto);
    // Documento sem pedido escrito: precisa de conferência, fora da coleta (que a Anne acompanha). Foto ou vídeo sem
    // texto só conta quando a análise reconheceu um documento.
    if (m.arquivo && !pede) {
      if (m.figurinha || emColeta(c)) { comAnne ||= emColeta(c); continue; }
      if (m.tipo === 'documento' || tipoDoDocumento(m)) pedidos.push({ ...base, midia: 'documento', rotulos: [] });
      continue;
    }
    const agenda = !!texto && (pedidoAgendaTexto(texto) || ESCOLHA_HORARIO.test(texto));
    if (!pede && !agenda) continue;
    if (respondidaPelaConsulta(c, m.id) || pedidoNoticiaProcesso(texto) && processoJaDecidido(c, m)) { comAnne = true; continue; }
    if (agenda || competenciaAnne({ ...m, texto }, trecho.slice(0, posicao.get(m.id)), c)) {
      if (!comAEquipe(m) && !semNenhumaResposta(m)) { comAnne = true; continue; }
      pedidos.push({ ...base, rotulos: ESCOLHA_HORARIO.test(texto) ? ['Pedido de agendamento'] : rotulosDaMensagem(texto), assuntos: assuntos.length ? assuntos : ['agendamento'] });
      continue;
    }
    if (anneRespondeu(m, texto, assuntos)) { comAnne = true; continue; }
    pedidos.push({ ...base, rotulos: consulta ? [rotuloConsultaProcessual(consulta.motivoRelatorio!)] : rotulosDaMensagem(texto) });
  }
  // A Anne disse que a equipe continuaria e o cliente só tinha cumprimentado: a conversa também espera uma pessoa.
  if (!pedidos.length) {
    const m = abertas.find(x => x.de === 'cliente' && depoisDe(x).some(y => daAnne(y) && passouParaEquipe(y.texto)));
    if (m && comAEquipe(m) && !comAnne) pedidos.push({ m, t: tempo(m), texto: '', assuntos: [], rotulos: ['Atendimento direcionado à equipe'], cobranca: false });
  }
  if (!pedidos.length) return fora(comAnne ? 'anne_atende' : fim >= 0 ? 'encerrada_pelo_cliente' : respondida ? 'respondida' : 'sem_pedido');

  // 5. De quem é o atendimento: com cliente ativo, da equipe; com contato novo, da Anne até ela passar a conversa.
  const ultimo = pedidos.at(-1)!.m;
  const esperaEquipe = pedidos.some(p => comAEquipe(p.m)) || semNenhumaResposta(ultimo);
  const anneSeguiu = depoisDe(ultimo).some(daAnne);
  if (e.situacao === 'novo_lead' && !e.salvoComoCliente) {
    if (!esperaEquipe && !(pedidos.some(p => p.midia) && !anneSeguiu)) return fora('anne_atende', pedidos[0]!.t);
  } else if (e.situacao !== 'ativo' && !esperaEquipe && !pedidos.some(p => p.midia || pedidoForte({ tipo: 'texto', texto: p.texto })) && anneSeguiu) {
    return fora('anne_atende', pedidos[0]!.t);
  }

  // 6. Prazo de 5 dias corridos, contado da mensagem que abriu cada pendência.
  const pendencias = pendenciasDosPedidos(pedidos);
  const noPrazo = pendencias.filter(p => diasCorridos(p.inicio, e.agora) <= DIAS_MAXIMOS_RELATORIO);
  if (!noPrazo.length) return fora('prazo', pendencias.at(-1)!.inicio);
  const itens = noPrazo.flatMap(p => p.itens).sort((a, b) => a.t - b.t);
  const documentos = itens.filter(i => i.midia === 'documento');
  return {
    incluir: true,
    desde: new Date(Math.min(...noPrazo.map(p => p.inicio))).toISOString(),
    descricao: descricaoConsolidada(itens.flatMap(i => i.rotulos), { audios: itens.filter(i => i.midia === 'audio').length, documentos: documentos.length, tipos: documentos.map(i => tipoDoDocumento(i.m)).filter(Boolean) }),
    mensagens: itens.map(i => i.m.id),
  };
}
