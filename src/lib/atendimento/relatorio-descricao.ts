import type { Mensagem } from '../mock-data';

/**
 * Descrição curta de cada solicitação no relatório do Fernando (15/12/2026). Pura e determinística, sem modelo.
 *
 * O assunto vira um rótulo profissional ("Andamento do processo", "Dúvida sobre documentação"). Nunca vão ao
 * relatório: trecho da mensagem, nome de arquivo, número de processo, marcação do sistema ("[imagem recebido…]") nem
 * detalhe sensível do relato (saúde, violência, questão policial): o relatório diz o assunto, e o conteúdo fica na
 * conversa. O MANAGER ADV não transcreve áudio; áudio e documento sem leitura dizem só que precisam ser analisados.
 */
const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const NOME_DE_ARQUIVO = /^[^\n]{1,200}\.(?:pdf|docx?|odt|rtf|txt|xlsx?|ods|csv|pptx?|jpe?g|png|gif|webp|heic|heif|bmp|tiff?|mp4|mov|3gp|avi|mp3|ogg|opus|m4a|aac|wav|amr|zip|rar|7z|xml|p7s)$/i;
/** Texto escrito pela pessoa: sem o nome do arquivo e sem a marcação entre colchetes gravada pelo sistema. */
export function textoDaPessoa(m: Pick<Mensagem, 'texto' | 'arquivo' | 'arquivoOriginal'>): string {
  const t = (m.texto ?? '').replace(/\s+/g, ' ').trim();
  if (!t || /^\[[^\]]*\]$/.test(t) || NOME_DE_ARQUIVO.test(t)) return '';
  const nomes = [m.arquivo, m.arquivoOriginal].filter((n): n is string => !!n).map(n => fold(n));
  return nomes.includes(fold(t)) ? '' : t;
}

/** `duvida`: completa "Dúvida sobre …" quando o cliente pergunta; `pedido`: rótulo nos outros casos. */
interface Assunto { id: string; re: RegExp; pedido: string; duvida?: string }
/** O primeiro que casar dá o rótulo do trecho. */
const ASSUNTOS: Assunto[] = [
  { id: 'testemunha', re: /\b(?:trocar|substituir|tirar|retirar)\b.{0,40}\btestemunha/, pedido: 'Troca de testemunha' },
  { id: 'testemunha', re: /\b(?:incluir|inclusao|adicionar|colocar|acrescentar|indicar|levar)\b.{0,40}\btestemunha/, pedido: 'Inclusão de testemunha' },
  { id: 'testemunha', re: /\btestemunha/, pedido: 'Testemunhas do processo', duvida: 'testemunhas' },
  { id: 'intimacao', re: /\bintimac\w*|\bintimad[oa]|\bcitac\w*|\boficial de justica|\bmandado\b|\bcarta (?:do forum|da justica|do juiz)/, pedido: 'Recebimento de intimação ou citação' },
  { id: 'risco', re: /\bmedida protetiva|\bviolencia|\bameac\w*|\bagred\w*|\bagressao/, pedido: 'Relato de situação de risco' },
  { id: 'urgente', re: /\bpres[oa]\b|\bprisao|\bflagrante|\bdelegacia/, pedido: 'Pedido de orientação urgente' },
  { id: 'pericia', re: /\bpericia|\bperito|\blaudo/, pedido: 'Perícia do processo', duvida: 'perícia' },
  { id: 'audiencia', re: /\baudiencia/, pedido: 'Audiência do processo', duvida: 'audiência' },
  { id: 'prazo', re: /\bprazo/, pedido: 'Prazo do processo', duvida: 'prazo' },
  { id: 'sentenca', re: /\bsentenca|\bjulgamento/, pedido: 'Sentença do processo', duvida: 'sentença' },
  { id: 'recurso', re: /\brecurso/, pedido: 'Recurso do processo', duvida: 'recurso' },
  { id: 'valores', re: /\balvara|\bsaque|\bsacar\b|\bdeposito judicial|\bquando (?:vou|vai|eu vou) receber|\breceber (?:o )?(?:meu )?(?:dinheiro|valor|pagamento)|\bvalor(?:es)? (?:a receber|do acordo|da causa)|\bindenizac\w*/, pedido: 'Recebimento de valores' },
  { id: 'acordo', re: /\bacordo\b/, pedido: 'Proposta de acordo', duvida: 'acordo' },
  { id: 'remarcacao', re: /\b(?:remarcar|reagendar|adiar)\b|\b(?:mudar|trocar|alterar)\b.{0,25}\b(?:horario|data|dia|consulta|reuniao)/, pedido: 'Remarcação de consulta' },
  { id: 'cancelamento', re: /\b(?:desmarcar|cancelar)\b.{0,25}\b(?:consulta|reuniao|agendamento|horario|atendimento)/, pedido: 'Cancelamento de consulta' },
  { id: 'agendamento', re: /\b(?:agendar|agendamento|marcar)\b|\bconsulta\b|\breuniao\b|\bhorarios?\b/, pedido: 'Pedido de agendamento', duvida: 'agendamento' },
  { id: 'plano', re: /\bplano de saude|\bconvenio medico/, pedido: 'Questão com plano de saúde', duvida: 'plano de saúde' },
  { id: 'seguro', re: /\bseguro\b|\bseguradora/, pedido: 'Questão com seguro', duvida: 'seguro' },
  { id: 'inss', re: /\binss\b|\bbeneficio|\baposentadoria|\baposentar|\bauxilio|\bbpc\b|\bloas\b/, pedido: 'Benefício do INSS', duvida: 'benefício do INSS' },
  { id: 'familia', re: /\bpensao|\bguarda\b|\bdivorci\w*|\bvisitas?\b/, pedido: 'Questão de família', duvida: 'questão de família' },
  { id: 'trabalhista', re: /\btrabalhista|\brescis\w*|\bfgts\b|\bferias\b|\bsalario|\bdemiss\w*|\bdemitid\w*|\bhoras? extras?|\bcarteira de trabalho|\bpatrao|\bempregador/, pedido: 'Questão trabalhista', duvida: 'ação trabalhista' },
  { id: 'inventario', re: /\binventario|\bheranca|\bpartilha/, pedido: 'Inventário', duvida: 'inventário' },
  { id: 'aluguel', re: /\bdespejo|\baluguel|\binquilin\w*/, pedido: 'Questão de aluguel', duvida: 'aluguel' },
  { id: 'banco', re: /\bbanco\b|\bemprestimo|\bconsignado|\bfinanciamento|\bnegativad\w*|\bserasa|\bspc\b|\bdescontos? indevid\w*/, pedido: 'Questão bancária', duvida: 'questão bancária' },
  { id: 'contrato', re: /\bhonorari\w*|\bcontrato|\bboleto|\bparcela\w*/, pedido: 'Contrato ou honorários', duvida: 'contrato ou honorários' },
  { id: 'cobranca', re: /\bcobranc\w*|\bcobrando|\bdivida/, pedido: 'Questão de cobrança', duvida: 'cobrança' },
  { id: 'documentacao', re: /\bdocument\w*|\bcomprovante|\bcertidao|\bprocuracao|\bassinatura|\bassinar\b/, pedido: 'Documentação', duvida: 'documentação' },
  { id: 'andamento', re: /\bandamento|\bnovidade|\bnoticia|\batualiza\w*|\bprocess\w*|\bminha causa\b/, pedido: 'Andamento do processo' },
  { id: 'contato', re: /\b(?:falar|conversar)\b.{0,25}\b(?:doutora?|dra?|advogad\w*|fernando|carolina|alguem|atendente)|\b(?:doutora?|dra?|advogad\w*|fernando|carolina)\b.{0,25}\b(?:ligar|retornar|falar)|\bme (?:liga|ligar|ligue|retorna|retornar)\b/, pedido: 'Pedido de contato do advogado' },
  { id: 'informacao', re: /\binformac\w*|\borientac\w*/, pedido: 'Pedido de informações' },
  { id: 'retorno', re: /\b(?:esperando|aguardando|aguardo)\b|\bretorno\b|\bresposta\b|\bninguem (?:me )?(?:responde|respondeu|retornou)/, pedido: 'Pedido de retorno' },
];
/** Assuntos que só repetem um pedido anterior; com outro assunto no mesmo cliente, não acrescentam nada. */
const SECUNDARIOS = new Set(['Pedido de retorno', 'Pedido de informações', 'Dúvida a esclarecer', 'Solicitação a conferir']);

const PERGUNTA = /\?|\bduvidas?\b|\bsaber\b|\bpergunt\w*|\b(?:como|quando|qual|quais|quanto|onde|por que|sera que) /;
const PEDE = /\?|\b(?:preciso|precisava|gostaria|queria|quero|poderia|pode|podem|consegue|duvida|pergunta|saber|ajuda|retorno|quando|como|qual|quais|quanto|onde|alguma)\b/;

/** Assuntos citados no texto (todos), para ligar uma mensagem a um pedido anterior. */
export function assuntosDoTexto(texto: string): string[] {
  const t = fold(texto);
  return t ? [...new Set(ASSUNTOS.filter(a => a.re.test(t)).map(a => a.id))] : [];
}

/** Ponto de abreviação ("Dra. Carolina", "proc. nº") não termina a frase. */
const FIM_DE_FRASE = /(?<=[.!?])(?<!\b(?:dra?s?|sra?s?|srta|art|proc|n)\.)\s+|\be tambem\b/;

function rotuloDoTrecho(t: string): string | undefined {
  const a = ASSUNTOS.find(x => x.re.test(t));
  if (!a) return undefined;
  return a.duvida && PERGUNTA.test(t) ? `Dúvida sobre ${a.duvida}` : a.pedido;
}

/**
 * Rótulos do que a mensagem pede (no máximo 2). Os trechos com pergunta ou pedido valem mais que o relato em volta:
 * "Fui demitida em março. Como está o processo?" é andamento do processo.
 */
export function rotulosDaMensagem(texto: string): string[] {
  const inteiro = fold(texto);
  if (!inteiro) return [];
  const trechos = fold(texto.replace(/[\n;]+/g, ' . ')).split(FIM_DE_FRASE).map(t => t.trim()).filter(Boolean);
  const pedem = [...new Set(trechos.filter(t => PEDE.test(t)).flatMap(t => rotuloDoTrecho(t) ?? []))];
  const principais = pedem.filter(r => !SECUNDARIOS.has(r));
  if (principais.length) return principais.slice(0, 2);
  const geral = rotuloDoTrecho(inteiro);
  if (geral && !SECUNDARIOS.has(geral)) return [geral];
  if (pedem.length) return pedem.slice(0, 1);
  return [geral ?? (texto.includes('?') || /\bduvida/.test(inteiro) ? 'Dúvida a esclarecer' : 'Solicitação a conferir')];
}

/** Tipos de documento que podem aparecer no relatório; os demais (laudo, exame, receita…) viram "Documento". */
const TIPOS_DOCUMENTO: [RegExp, string][] = [
  [/\bprocuracao/, 'Procuração'],
  [/\bcontrato/, 'Contrato'],
  [/\bcomprovante de (?:endereco|residencia)|\bconta de (?:luz|agua|energia)/, 'Comprovante de residência'],
  [/\brg\b|\bcnh\b|\bidentidade|\bhabilitacao/, 'Documento de identidade'],
  [/\bctps\b|\bcarteira de trabalho/, 'Carteira de trabalho'],
  [/\bholerite|\bcontracheque|\bcontra-cheque|\bfolha de pagamento/, 'Holerite'],
  [/\btermo de rescisao|\btrct\b/, 'Termo de rescisão'],
  [/\bintimac\w*|\bcitac\w*|\bmandado/, 'Intimação ou citação'],
  [/\bcertidao/, 'Certidão'],
  [/\bextrato/, 'Extrato'],
  [/\bnotificac\w*/, 'Notificação'],
];
/** Tipo reconhecido pela análise de documentos que já existe (nunca pelo nome do arquivo); sem certeza, vazio. */
export function tipoDoDocumento(m: Pick<Mensagem, 'analiseDocumento' | 'tipoIdentificado' | 'confirmarTipo' | 'pdfStart'>): string {
  if (m.confirmarTipo || m.analiseDocumento?.confianca === 'baixa') return '';
  const t = fold(m.analiseDocumento?.tipoDocumento ?? m.tipoIdentificado ?? m.pdfStart?.tipoDocumento ?? '');
  return t ? TIPOS_DOCUMENTO.find(([re]) => re.test(t))?.[1] ?? '' : '';
}

export interface MidiasSolicitacao { audios: number; documentos: number; tipos: string[] }

const minuscula = (t: string) => /^[A-ZÀ-Ý]{2}/.test(t) ? t : t.charAt(0).toLocaleLowerCase('pt-BR') + t.slice(1);
const emLista = (p: string[]) => p.length < 2 ? p.join('') : `${p.slice(0, -1).join(', ')} e ${p.at(-1)}`;
const MAXIMO_ROTULOS = 3;

/** Uma linha com todas as solicitações do cliente: "Andamento do processo e dúvida sobre documentação". */
export function descricaoConsolidada(rotulos: string[], midias: MidiasSolicitacao): string {
  const unicos = [...new Set(rotulos)];
  const proprios = unicos.filter(r => !SECUNDARIOS.has(r));
  const lista = (proprios.length ? proprios : unicos.slice(0, 1)).slice(0, MAXIMO_ROTULOS);
  const PREFIXO = 'Dúvida sobre ';
  const duvidas = lista.filter(r => r.startsWith(PREFIXO)).map(r => r.slice(PREFIXO.length));
  const partes: string[] = [];
  for (const r of lista) {
    if (!r.startsWith(PREFIXO)) partes.push(r);
    else if (r.slice(PREFIXO.length) === duvidas[0]) partes.push(duvidas.length > 1 ? `Dúvidas sobre ${emLista(duvidas)}` : r);
  }
  const texto = emLista(partes.map((p, i) => i ? minuscula(p) : p));
  const analisar: string[] = [];
  if (midias.audios) analisar.push(midias.audios === 1 ? 'Áudio' : `${midias.audios} áudios`);
  if (midias.documentos) analisar.push(midias.documentos === 1 ? midias.tipos[0] ?? 'Documento' : `${midias.documentos} documentos`);
  if (!analisar.length) return texto;
  const plural = midias.audios + midias.documentos > 1;
  const midia = `${emLista(analisar.map((p, i) => i ? minuscula(p) : p))} ${plural ? 'precisam' : 'precisa'} de análise`;
  return texto ? `${texto}; ${minuscula(midia)}` : midia;
}
