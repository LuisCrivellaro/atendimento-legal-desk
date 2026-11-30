/**
 * Pedido do cliente que exige ação do escritório (pedido da Dra. de 30/11/2026, relatório ao Fernando).
 *
 * Determinístico, sem IA. Uma mensagem é pedido quando traz pergunta ao escritório, pedido, cobrança de retorno ou
 * assunto jurídico/do caso. NÃO são pedido: saudação, agradecimento, encerramento, "ok", emoji, risada, bênção,
 * conversa pessoal sem relação com o escritório. Propaganda e bots ficam com o filtro comercial.
 * Usado na reconciliação da fila (não abre pendência sem pedido) e no relatório (não lista quem não precisa de ação).
 */

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const limpar = (t: string) => fold(t).replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z0-9?\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** Mensagem inteira só de cortesia: saudação, agradecimento, encerramento, confirmação curta, bênção, risada. */
const SO_CORTESIA = new RegExp(`^(?:${[
  'oi+e?', 'ola', 'opa', 'eai', 'e ai', 'bom dia', 'boa tarde', 'boa noite', 'tudo bem', 'tudo bom', 'tudo certo', 'td bem', 'blz', 'beleza',
  'ok+', 'okay', 'certo', 'perfeito', 'combinado', 'entendi', 'entendido', 'recebi', 'recebido', 'show', 'top', 'otimo', 'maravilha', 'massa', 'joia', 'sim', 'nao', 'isso', 'pode ser', 'ta bom', 'ta', 'ta certo', 'ah ta', 'hum+', 'aham', 'uhum', 'sei',
  'obrigad[oa]s?', 'muito obrigad[oa]', 'obg', 'brigad[oa]', 'grat[oa]', 'gratidao', 'valeu', 'vlw', 'agradeco', 'agradecid[oa]', 'muito grata?',
  'tchau', 'ate mais', 'ate logo', 'ate amanha', 'abraco', 'abracos', 'bjs', 'beijos', 'fique com deus', 'fica com deus', 'deus abencoe', 'deus te abencoe', 'amem', 'amen', 'gloria a deus', 'se deus quiser', 'bom fim de semana', 'bom final de semana', 'boa semana', 'bom descanso', 'feliz natal', 'feliz ano novo', 'boas festas',
  'k+', 'rs+', 'ha+', 'kkk+', 'hahaha+',
  'dra', 'doutora', 'doutor', 'fernando', 'carolina', 'pra voce tambem', 'para voce tambem', 'igualmente', 'voce tambem', 'de nada', 'por nada', 'disponha',
].join('|')})(?: (?:${['dra', 'doutora', 'doutor', 'fernando', 'carolina', 'pra voce', 'para voce', 'pra voces', 'para voces', 'viu', 'entao', 'mesmo', 'demais', 'muito', 'tambem', 'pela ajuda', 'pela atencao', 'pelo retorno', 'por tudo', 'a todos', 'a voces', 'de novo', 'mais uma vez', 'e', 'a', 'o'].join('|')}|${['obrigad[oa]s?', 'valeu', 'bom dia', 'boa tarde', 'boa noite', 'tudo bem', 'ok+', 'certo', 'deus abencoe', 'fique com deus', 'amem'].join('|')}))*$`);

/** Cobrança de retorno ou pedido de contato (mesmo sem ponto de interrogação). */
const COBRANCA = /\b(?:estou|to|tou|fico|sigo|continuo|ainda) (?:esperando|aguardando)\b|\b(?:conseguiu|conseguiram|consegue|conseguem|conseguiria|conseguiriam) (?:ver|verificar|analisar|olhar|resolver|ligar|retornar|responder)\b|\b(?:esperando|aguardando) (?:um |o |seu |algum |o seu )?(?:retorno|resposta|contato|posicionamento|noticia)|\bfico no aguardo\b|\balguma (?:novidade|noticia|resposta|posicao)\b|\bninguem (?:me )?(?:responde|respondeu|retornou)\b|\bmandei (?:mensagem|msg|audio|os documentos)\b|\b(?:me )?(?:liga|ligar|retorna|retornar|responde|responder) (?:por favor|quando puder|assim que puder)\b/;

/** Pedido, intenção ou pergunta dirigida ao escritório. */
const PEDIDO = /\b(?:preciso|precisava|gostaria|queria|quero|poderia|poderiam|podem|pode me|consegue|conseguem|tem como|teria como|como (?:faco|faz|fica|funciona|esta|ta|anda|vai)|quando|qual|quais|quanto|onde|por que|porque nao|sera que|duvida|pergunta|ajuda|ajudar|saber|informar|informacao|orientacao|explicar|resolver|verificar|analisar|analise|olhar|ver isso|me ligar|falar com|conversar com|retorno|urgente|socorro|problema)\b/;

/** Assunto do caso, jurídico ou do escritório (vocabulário amplo: conversa pessoal raramente o usa). */
const ASSUNTO = /\b(?:process\w*|acao|audiencia|pericia|perito|laudo|sentenca|julgamento|recurso|acordo|intimac\w*|citac\w*|oficial de justica|mandado|liminar|prazo|juiz|juiza|vara|forum|tribunal|justica|advogad\w*|honorari\w*|contrato|procuracao|documento\w*|comprovante|certidao|testemunha\w*|indeniza\w*|danos?|direito\w*|inss|beneficio|aposentadoria|auxilio|bpc|loas|pericia medica|rescis\w*|fgts|ferias|salario|demiss\w*|demitid\w*|patrao|empregador|empresa|carteira de trabalho|horas? extras?|pensao|guarda|divorci\w*|visita\w*|inventario|heranca|partilha|despejo|aluguel|penhora|bloquei\w*|banco|desconto\w*|cobranc\w*|divida|seguro|seguradora|alvara|deposito|pagamento|pagar|pagou|pago|receber|recebi|valor\w*|dinheiro|parcela\w*|boleto|consulta|reuniao|caso|carta|notificac\w*|policia|delegacia|boletim|medida protetiva|violencia|ameac\w*|pres[oa]|prisao|multa|cnh|detran|plano de saude|cirurgia|medic\w*|doenca|acidente)\b/;

/** O próprio cliente encerra o pedido: resolvido, não precisa mais. */
export const ENCERRAMENTO_CLIENTE = /\b(?:ja (?:resolvi|resolveu|resolvemos|consegui|deu certo|falei com|me responderam|me retornaram|vi|entendi|esta tudo certo|ta tudo certo)|(?:tudo|esta|ta|foi) resolvido|nao (?:precisa|precisa mais|preciso mais|e mais necessario)|pode desconsiderar|desconsider[ae]|deixa (?:pra|para) la|esquece|consegui resolver|deu tudo certo)\b/;

export function soCortesia(texto: string): boolean {
  const t = limpar(texto).replace(/\?/g, ' ').replace(/\s+/g, ' ').trim();
  return !t || SO_CORTESIA.test(t);
}

/**
 * A mensagem pede alguma ação do escritório? Pergunta ao escritório, pedido, cobrança de retorno ou assunto do caso.
 * Cortesia pura, conversa pessoal sem assunto do escritório e mensagens vazias não são pedido.
 */
export function mensagemDePedido(texto: string): boolean {
  const bruto = fold(texto);
  const t = limpar(texto);
  if (!t || soCortesia(texto) || clienteEncerrou(texto)) return false;
  if (COBRANCA.test(t)) return true;
  if (ASSUNTO.test(t)) return true;
  // Pergunta ou pedido sem assunto do caso: só conta se não for papo pessoal curto ("tudo bem com vcs?", "e o jogo?").
  const palavras = t.replace(/\?/g, ' ').split(' ').filter(Boolean).length;
  if (PEDIDO.test(t) && palavras >= 2) return true;
  return bruto.includes('?') && palavras >= 4 && /\b(?:voces|vcs|a senhora|o senhor|doutora|dra|escritorio|advogad\w*)\b/.test(t);
}

/** O cliente disse que o pedido não é mais necessário (resolvido por fora, desistiu). */
export function clienteEncerrou(texto: string): boolean {
  return ENCERRAMENTO_CLIENTE.test(limpar(texto));
}
