/**
 * Identificação do nome do cliente pela Anne (07/12/2026).
 *
 * Erro real: a saudação oficial terminava com os horários e "O que fica melhor para você?", a cliente respondeu
 * "Siim está ótimo" e a Anne escreveu "Obrigada, Siim está ótimo." O servidor ainda tratava qualquer saudação como
 * pedido de nome (a saudação antiga terminava com "Qual o seu nome?") e aceitava como nome qualquer frase de duas
 * palavras só com letras; o nome errado ficava gravado e seguia para agenda, relatórios e textos oficiais.
 *
 * Regras deste módulo (puro, sem dependências):
 * - Texto solto só vira nome quando a mensagem anterior do escritório pediu o nome (`pedidoDeNome`) ou quando o
 *   cliente se apresenta ("meu nome é…", "me chamo…", `nomeApresentado`). Campo vazio nunca é motivo.
 * - O texto passa por uma leitura de nome de pessoa (`nomeDePessoa`): forma (letras, 1 a 7 palavras, sem número,
 *   e-mail, pergunta ou emoji) e vocabulário de conversa normalizado (sem acento, minúsculas e letras repetidas
 *   reduzidas, então "Siim", "okkk" e "obrigadaaa" contam como "sim", "ok" e "obrigada"), com tolerância a um erro
 *   de digitação nas palavras longas de confirmação e agradecimento ("obrigadq", "perfeiot").
 * - Palavras que também são sobrenome ou nome ("Dias", "Filho", "Massa", "Jesus", "Paz") só reprovam quando a
 *   mensagem inteira é feita delas ("Show de bola", "Paz e amor").
 * - Nome já gravado só é usado se passar na mesma leitura (`nomeConfiavel`); o que é comprovadamente frase de
 *   conversa (`diagnosticoNome` = 'conversa') é removido com registro na linha do tempo (`sanearNomesConversa`).
 * - Saudação ao cliente com nome que o servidor não conferiu é retirada da resposta (`semVocativoNaoVerificado`).
 */

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Chave de comparação: minúsculas, sem acento, só letras e letras repetidas reduzidas ("Siim" → "sim"). */
export const chaveTermo = (s: string) => semAcento(s).toLowerCase().replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');

const lista = (s: string) => new Set(s.trim().split(/\s+/).map(chaveTermo).filter(Boolean));

/** Palavras de conversa que nunca fazem parte de nome de pessoa. */
const FORTES = lista(`
  sim s ss isso exato exatamente certinho certissimo correto ok okay oki okey okei blz perfeito perfeita perfeitamente
  otimo otima otimos otimas excelente combinado combinada combinamos fechado fechou fechada tranquilo tranquila tranks
  suave bacana positivo afirmativo confirmado confirmada confirmo confirmar confirmamos confirmando pode podemos posso
  poderia podia seja sera seria serve bom boa bons boas bem uhum aham hum hmm ah oh eh opa ops eba oba ae kk kkk rs
  rsrs haha hahaha hehe hihi entendi entendido entendo compreendo compreendi sei ciente anotado anotei anota vamos
  bora partiu valeu vlw tmj pdc crer obrigado obrigada obrigadao obrigadinha obrigadinho obg obgd obgda brigado brigada
  grato grata gratidao agradeco agradecido agradecida agradecemos agradecer gentileza favor pf pfv pfvr desculpa
  desculpe desculpas perdao foi mal tudo td tds todos todas nada nenhum nenhuma nao n nem nunca talvez quase acho
  creio prefiro preferia preferencia melhor pior qualquer tanto faz mesmo mesma msm tambem tb tbm ainda ja agora agr
  logo depois dps antes cedo tarde noite manha madrugada dia hoje hj amanha amn ontem semana mes ano segunda terca
  quarta quinta sexta sabado domingo horario horarios h hs hrs hr min minuto minutos momento instante meio meia as ate
  entre ola oi oie alo hello hi hey ei eai salve bomdia boatarde boanoite tchau flw abraco abracos beijo beijos bjs bj
  bjo att atenciosamente cordialmente prazer quero queria quer queremos gostaria gostariamos gosto gostei preciso
  precisava precisamos necessito desejo agendar agenda agendamento agendado agendada agende agendei marcar marca
  marque marcado marcada marquei marcamos remarcar cancelar cancela desmarcar consulta consultas atendimento reuniao
  conversa conversar falar falo fala ligar liga ligacao ligo chamada chamar video videochamada online presencial link
  meet verificar verifico verifica ver vejo veja olhar olho aguardo aguardar aguardando aguarde espero esperar
  esperando espera retorno retornar retorna responder respondo resposta avisar aviso combinar esta estou estamos
  estao ta tah to fica ficar ficou fico ficaria era sou tem tenho temos tinha vai vou vem venho vim veio ir pra para
  pro por com sem no na nos nas num numa em ao aos um uma uns umas os que qual quais quando qnd onde como quanto
  quantos quantas porque pq quem eu voce vc vcs voces ele ela eles elas meu minha meus minhas seu sua seus suas teu
  tua esse essa este isto aquele aquela aqui ali entao mas porem ou se ne nome sobrenome completo cliente dra doutora
  doutor dr advogada advogado advocacia escritorio equipe processo caso causa trabalhista divorcio pensao inventario
  audiencia whatsapp zap site google instagram insta facebook indicacao mae pai filha esposa esposo marido irma irmao
  responsavel pessoa senhor senhora sr sra moca rapaz opcao opcoes primeira primeiro segundo terceira terceiro ultima
  ultimo outra outro outros outras acordo desde te me mim cmg manda mande mandar mandei envio enviei enviado enviar
  recebi recebido documento documentos foto fotos audio arquivo pensar pensando volto voltar volta consigo trabalhando
  trabalho falando escrevendo pera perai ai sabe sabia certeza ctz seguinte sempre dnv casada casado solteira solteiro aposentada
  aposentado viuva viuvo divorciada divorciado separada separado gestante gravida desempregada desempregado
  autonoma autonomo funcionaria funcionario amem abencoe
`);
/** Palavras de conversa que também existem como nome ou sobrenome: só reprovam se a mensagem for só delas. */
const FRACAS = lista(`
  beleza massa maravilha maravilhoso legal joia show top bola certo claro dias filho feira deus amor gracas paz luz
  vida linda lindo princesa rainha jesus cristo familia feliz divina dona hora la janeiro fevereiro marco abril maio
  junho julho agosto setembro outubro novembro dezembro
`);
/** Partículas de nome ("Maria da Silva", "João e Silva"): nunca no início nem no fim. */
const PARTICULAS = lista('da de do das dos e y di du del van von der den');
/** Palavras longas de confirmação e agradecimento: um erro de digitação ainda conta ("obrigadq", "perfeiot"). */
const COM_ERRO = [...lista(`
  obrigado obrigada perfeito perfeita combinado combinada confirmado confirmada confirmar agendar agendamento tranquilo
  tranquila excelente entendido entendi gostaria consulta certinho verificar
`)];

/** Distância de edição com transposição (Damerau–Levenshtein restrita). */
function distancia(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const custo = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + custo);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}

/** Palavra de conversa que nunca é nome ("é" acentuado é verbo; "e" sem acento é partícula). */
function termoForte(token: string) {
  if (/^é$/i.test(token)) return true;
  const k = chaveTermo(token);
  if (!k) return false;
  return FORTES.has(k) || k.length >= 6 && COM_ERRO.some(w => Math.abs(w.length - k.length) <= 1 && distancia(k, w) <= 1);
}
const termoDeConversa = (token: string) => termoForte(token) || FRACAS.has(chaveTermo(token));
const particula = (token: string) => !/^é$/i.test(token) && PARTICULAS.has(chaveTermo(token));

/** Emojis, tons de pele, junção (ZWJ) e seletor de variação, escritos por código para não sumirem na edição. */
const EMOJI = /(?:\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}]|\u{200D}|\u{FE0F})/gu;
const BORDA = /^[\s"'“”‘’.,;:!¡()*_~-]+|[\s"'“”‘’.,;:!¡()*_~-]+$/g;
const TOKEN_NOME = /^\p{L}[\p{L}'’´`-]*$/u;
const MAX_PALAVRAS = 7;

/**
 * Nome de pessoa contido no texto inteiro, ou ''. Não procura apresentação ("meu nome é…": `nomeApresentado`).
 * `minPalavras` 2 exige nome e sobrenome (nome lido sem pedido explícito); 1 aceita "Maria" (resposta a "qual o seu
 * nome?" ou apresentação).
 */
export function nomeDePessoa(texto: string, opcoes: { minPalavras?: number } = {}): string {
  const limpo = texto.replace(EMOJI, ' ').replace(BORDA, '').replace(/\s+/g, ' ').trim();
  if (!limpo || limpo.length > 80 || /[\d@?#/\\|=+<>[\]{}%$&]|https?:|www\./i.test(limpo)) return '';
  const tokens = limpo.split(' ');
  if (tokens.length < (opcoes.minPalavras ?? 1) || tokens.length > MAX_PALAVRAS) return '';
  if (!tokens.every(t => TOKEN_NOME.test(t))) return '';
  if (particula(tokens[0]!) || particula(tokens.at(-1)!)) return '';
  if (tokens.some(t => !particula(t) && chaveTermo(t).length < 2)) return '';
  if (tokens.some(termoForte)) return '';
  const nucleo = tokens.filter(t => !particula(t));
  if (nucleo.every(termoDeConversa)) return '';
  return tokens.join(' ');
}

/**
 * Por que um texto gravado como nome não serve:
 * - 'valido': passa na leitura de nome;
 * - 'conversa': comprovadamente resposta de conversa (confirmação, saudação, agradecimento, horário, data, pergunta,
 *   número, frase com verbo ou pronome) — pode ser removido;
 * - 'duvidoso': não passa, mas não há prova de que seja conversa (fica para a equipe conferir).
 */
export function diagnosticoNome(texto: string | undefined): 'valido' | 'vazio' | 'conversa' | 'duvidoso' {
  const t = (texto ?? '').replace(EMOJI, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return 'vazio';
  if (nomeDePessoa(t)) return 'valido';
  const tokens = t.replace(BORDA, '').split(' ').filter(Boolean);
  if (/\d|\?/.test(t) || tokens.some(termoForte) || tokens.length > 0 && tokens.filter(x => !particula(x)).every(termoDeConversa)) return 'conversa';
  return 'duvidoso';
}

/** Nome gravado que pode ser usado (endereçar o cliente, agenda, relatórios); senão ''. */
export const nomeConfiavel = (nome: string | undefined) => (nome ? nomeDePessoa(nome) : '');
/** Nome que a Anne registrou na conversa (`agenteAna.dados.nome`), só se for nome de pessoa. */
export const nomeRegistrado = (c: { agenteAna?: { dados?: { nome?: string | undefined } | undefined } | undefined }) => nomeConfiavel(c.agenteAna?.dados?.nome);

/**
 * A mensagem do escritório pediu o nome ("qual é o seu nome completo?", "Qual o seu nome?", "pode me informar seu
 * nome?", "com quem eu falo?"). A saudação atual, que termina com "O que fica melhor para você?", não pede.
 */
export function pedidoDeNome(textoEscritorio: string): boolean {
  const t = semAcento(textoEscritorio).toLowerCase().replace(/\s+/g, ' ');
  return /\b(?:qual|como) (?:e |eh )?(?:o )?(?:seu|teu) nome\b/.test(t)
    || /\b(?:informar|dizer|passar|confirmar|enviar|mandar|digitar|escrever) (?:o |qual o |qual e o )?(?:seu|teu) nome\b/.test(t)
    || /\bseu nome(?: completo)?(?:,? por (?:gentileza|favor))?\s*\?/.test(t)
    || /\bnome completo\s*\?/.test(t)
    || /\bcomo (?:voce|vc|a senhora|o senhor) se chama\b/.test(t)
    || /\bcom quem (?:eu )?(?:falo|estou falando)\b/.test(t);
}

const SAUDACAO_INICIO = /^(?:(?:ol[aá]|oi+e?|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem)[\s,!.]*)+/i;
/** Marcadores fortes valem em qualquer ponto do trecho; os fracos só no começo e pedem maiúscula sem artigo. */
const MARCADOR_FORTE = /(?:^|\s)(?:(?:eu )?me chamo|meu nome (?:completo )?(?:é|e|eh)|pode me chamar de|(?:aqui )?quem (?:fala|escreve) (?:é|e|eh))\s+(?:(?:o|a)\s+)?/i;
const MARCADOR_FRACO = /^(?:aqui (?:é|eh)|(?:eu )?sou|é|eh)\s+(?:(o|a)\s+)?/i;

/** Junta as palavras do nome logo depois do marcador, parando na primeira que não é de nome. */
function palavrasDoNome(resto: string): string {
  const tokens = resto.replace(EMOJI, ' ').trim().split(/\s+/).map(t => t.replace(BORDA, ''));
  const nome: string[] = [];
  for (let i = 0; i < tokens.length && nome.length < MAX_PALAVRAS; i++) {
    const t = tokens[i]!;
    if (!t || !TOKEN_NOME.test(t) || termoForte(t)) break;
    if (particula(t)) {
      const prox = tokens[i + 1];
      if (!prox || !TOKEN_NOME.test(prox) || particula(prox) || termoDeConversa(prox)) break;
    }
    nome.push(t);
  }
  return nome.join(' ');
}

/**
 * Nome com que o cliente se apresenta: "Meu nome é Mariana Silva", "Me chamo Ana Paula", "Olá, aqui é a Joana",
 * "Bom dia. É o Paulo.", "meu nome é Mariana Silva e gostaria de agendar" (para no "e gostaria"). "Sou"/"é" sem
 * artigo exigem maiúscula ("sou casada" não é nome).
 */
export function nomeApresentado(texto: string): string {
  for (const trecho of texto.split(/[,.;!?\n]+/)) {
    const t = trecho.trim().replace(SAUDACAO_INICIO, '').trim();
    if (!t) continue;
    const forte = MARCADOR_FORTE.exec(t);
    const fraco = forte ? null : MARCADOR_FRACO.exec(t);
    const marcador = forte ?? fraco;
    if (!marcador) continue;
    const resto = t.slice((marcador.index ?? 0) + marcador[0].length);
    const candidato = palavrasDoNome(resto);
    if (!candidato) continue;
    if (fraco && !fraco[1] && !/^\p{Lu}/u.test(candidato)) continue;
    const nome = nomeDePessoa(candidato);
    if (nome) return nome;
  }
  return '';
}

/**
 * Nome na resposta a um pedido de nome: a mensagem inteira ("Maria", "Maria da Silva") ou o único trecho que é nome
 * quando o resto é conversa ("Siim, Maria Silva", "Prazer, Joana").
 */
export function nomeNaResposta(texto: string): string {
  const apresentado = nomeApresentado(texto);
  if (apresentado) return apresentado;
  const inteiro = nomeDePessoa(texto);
  if (inteiro) return inteiro;
  const trechos = texto.split(/[,;\n]+|\s[-–—]\s/).map(s => s.trim()).filter(Boolean);
  if (trechos.length < 2) return '';
  const nomes = trechos.map(s => nomeDePessoa(s)).filter(Boolean);
  const resto = trechos.filter(s => !nomeDePessoa(s));
  return nomes.length === 1 && resto.every(s => diagnosticoNome(s) === 'conversa') ? nomes[0]! : '';
}

const ABERTURA = '(?:ol[aá]|oi|obrigad[ao]|perfeito|perfeita|[óo]timo|[óo]tima|certo|combinado|claro|entendi|prazer|bom dia|boa tarde|boa noite|tudo bem|que bom|maravilha|excelente|imagina|pronto|feito|seja bem[- ]vind[ao])';
/**
 * Tira da resposta o vocativo com nome que o servidor não conferiu ("Obrigada, Siim está ótimo." → "Obrigada.";
 * "Perfeito, Joana!" → "Perfeito!" se Joana não é o nome registrado). Nome conferido fica.
 * `textosCliente`: mensagens do cliente no turno, para reconhecer o eco de uma frase dele usada como nome.
 */
export function semVocativoNaoVerificado(mensagem: string, nomesConferidos: (string | undefined)[], textosCliente: string[] = []): string {
  const conhecidos = new Set(nomesConferidos.flatMap(n => (n ?? '').split(/\s+/)).map(chaveTermo).filter(k => k.length >= 2));
  const ecos = textosCliente.map(t => chaveTermo(t)).filter(k => k.length >= 3);
  const re = new RegExp(`(^|\\n)(${ABERTURA})([ \\t]*,[ \\t]*)([^,.!?\\n]{1,60}?)(?=[ \\t]*[,.!?]|[ \\t]*\\n|[ \\t]*$)`, 'giu');
  return mensagem.replace(re, (inteiro, inicio: string, abertura: string, _virgula: string, candidato: string) => {
    const tokens = candidato.trim().split(/\s+/);
    if (tokens.every(t => conhecidos.has(chaveTermo(t)) || particula(t))) return inteiro;
    const chave = chaveTermo(candidato);
    const eco = /^\p{Lu}/u.test(candidato.trim()) && tokens.length <= 4 && ecos.some(e => e.includes(chave) && chave.length >= 3);
    const pareceNome = !!nomeDePessoa(candidato) && /^\p{Lu}/u.test(candidato.trim());
    return pareceNome || eco ? `${inicio}${abertura}` : inteiro;
  });
}

interface ConversaComNomes {
  agenteAna?: { dados?: { nome?: string | undefined } | undefined } | undefined;
  nomeInformado?: { nome: string } | undefined;
  timeline: { data: string; evento: string }[];
}
/**
 * Remove nome gravado que é comprovadamente frase de conversa (`diagnosticoNome` = 'conversa'), registrando o que
 * saiu na linha do tempo. Nome duvidoso ou válido não muda. Devolve a mesma conversa quando não há o que corrigir.
 */
export function sanearNomesConversa<T extends ConversaComNomes>(c: T, agora = new Date(), origem = 'conferência automática'): T {
  const doAnne = c.agenteAna?.dados?.nome;
  const informado = c.nomeInformado?.nome;
  const tirarAnne = diagnosticoNome(doAnne) === 'conversa';
  const tirarInformado = diagnosticoNome(informado) === 'conversa';
  if (!tirarAnne && !tirarInformado) return c;
  const removidos = [...new Set([tirarAnne ? doAnne : undefined, tirarInformado ? informado : undefined].filter((x): x is string => !!x?.trim()))];
  const saida: ConversaComNomes = { ...c };
  if (tirarInformado) delete saida.nomeInformado;
  if (tirarAnne && c.agenteAna) saida.agenteAna = { ...c.agenteAna, dados: { ...c.agenteAna.dados, nome: '' } };
  saida.timeline = [...c.timeline, { data: agora.toISOString(), evento: `Nome removido (${origem}): ${removidos.map(n => `"${n.slice(0, 60)}"`).join(', ')} era resposta de conversa, não nome do cliente.` }];
  return saida as T;
}

// ---------- Nome do caso e nome salvo na agenda (10/12/2026) ----------

const limparRotulo = (s: string | undefined) => (s ?? '').replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim();
/** Rótulo automático de conversa aberta pelo WhatsApp ("WhatsApp (11) •••••-0001") ou criada pela busca. */
const ROTULO_SEM_NOME = /^(?:whatsapp\s|novo contato$|contato de teste$)/i;

/**
 * Nome do caso que pode ser lido como nome do cliente, ou ''. Conversa aberta pelo WhatsApp nascia com o nome de
 * perfil (pushname) como nome do caso: esse nome nunca conta. Fica de fora o nome igual ao perfil (inclusive o rótulo
 * cortado em 80 caracteres) e, em conversa do WhatsApp sem o perfil guardado (abertas antes de 09/11/2026), qualquer
 * nome do caso, porque não dá para saber se é o perfil. Nome digitado pela equipe numa conversa com perfil guardado
 * e diferente dele continua valendo.
 */
export function nomeDoCaso(c: { nome?: string | undefined; nomePerfilWhatsApp?: string | undefined; origem?: string | undefined }): string {
  const nome = limparRotulo(c.nome);
  if (!nome || ROTULO_SEM_NOME.test(nome)) return '';
  const perfil = limparRotulo(c.nomePerfilWhatsApp);
  if (perfil && (nome === perfil || nome === perfil.slice(0, 80).trim())) return '';
  if (c.origem === 'whatsapp' && !perfil) return '';
  return nome;
}

/** Separadores de código e observação num nome salvo: travessão, barra, dois-pontos, parênteses, " - ". */
const SEPARADORES_AGENDA = /\s*(?:[–—―|/\\•·:;,()[\]{}]|\s-\s|^-\s|\s-$)\s*/u;
/**
 * Anotações que a equipe põe junto do nome salvo (área, situação, origem): não são o nome do cliente. Só saem das
 * pontas de cada parte ("Carlos – Trabalhista", "Maria Silva cliente", "Lead João"); o meio do nome nunca é cortado.
 */
const ANOTACOES_AGENDA = new Set([
  'cliente', 'clientes', 'excliente', 'lead', 'novo', 'nova', 'antigo', 'antiga', 'trabalhista', 'previdenciario', 'previdencia',
  'inss', 'bpc', 'loas', 'civel', 'civil', 'familia', 'consumidor', 'criminal', 'penal', 'tributario', 'bancario',
  'imobiliario', 'empresarial', 'contrato', 'processo', 'consulta', 'retorno', 'indicacao', 'parceiro', 'parceira',
  'advogado', 'advogada', 'escritorio', 'urgente', 'pendente', 'fechado', 'fechada', 'perdido', 'juridico', 'audiencia',
  'pericia', 'acordo', 'honorarios', 'cobranca', 'fornecedor', 'empresa', 'financeiro', 'atendimento', 'inicial', 'teste',
].map(chaveTermo));
function semAnotacoesNasPontas(parte: string): string {
  const tokens = parte.split(' ').filter(Boolean);
  const descartavel = (t: string) => /^\d+[.\-º°ª]*$/.test(t) || ANOTACOES_AGENDA.has(chaveTermo(t));
  while (tokens.length && descartavel(tokens[0]!)) tokens.shift();
  while (tokens.length && descartavel(tokens.at(-1)!)) tokens.pop();
  return tokens.join(' ');
}

/**
 * Nome de pessoa dentro do nome salvo na agenda do WhatsApp do escritório, para falar com o cliente; senão ''.
 * O nome salvo pode ter código e observação da equipe ("439 – Tinia Regina", "Carlos – Trabalhista", "Daiane –
 * Cliente"), que nunca vão ao cliente: o nome é dividido nos separadores, números soltos saem e só uma parte que seja
 * nome de pessoa (`nomeDePessoa`) serve. Duas partes com nomes diferentes ("Maria / João") ou nenhuma: ''.
 */
export function nomePessoaDaAgenda(salvo: string | undefined): string {
  const texto = limparRotulo(salvo);
  if (!texto) return '';
  const partes = texto.split(SEPARADORES_AGENDA)
    .map(p => semAnotacoesNasPontas(p))
    .filter(Boolean);
  const nomes = [...new Set(partes.map(p => nomeDePessoa(p)).filter(Boolean))];
  return nomes.length === 1 ? nomes[0]! : '';
}

/**
 * Nome confiável para falar com o cliente (respostas prontas, modelos e saudações), do mais forte para o mais fraco:
 * nome registrado no atendimento → vínculo confirmado no ProJuris → nome que o próprio cliente informou → nome de
 * pessoa do nome salvo na agenda → nome do caso que não veio do perfil. Nunca o perfil do WhatsApp. Sem nenhum: ''.
 */
export function nomeParaCliente(
  c: { nome?: string | undefined; nomePerfilWhatsApp?: string | undefined; origem?: string | undefined; nomeInformado?: { nome: string } | undefined; agenteAna?: { dados?: { nome?: string | undefined } | undefined; vinculoProjuris?: { status?: string | undefined; nome?: string | undefined } | undefined } | undefined },
  nomeSalvoAgenda?: string,
): string {
  const vinculo = c.agenteAna?.vinculoProjuris?.status === 'confirmado' ? limparRotulo(c.agenteAna.vinculoProjuris.nome).replace(/^\s*(?:RT|AC)\s*-\s*[^-]*-\s*/i, '') : '';
  const caso = nomeDoCaso(c).replace(/^\s*(?:(?:RT|AC)\b[\s\-–|:/+.\d]*)+/i, '').replace(/^[\s\-–|:/+.\d]+/, '').trim();
  return nomeRegistrado(c) || vinculo || nomeConfiavel(c.nomeInformado?.nome) || nomePessoaDaAgenda(nomeSalvoAgenda) || caso;
}

/** Primeiro nome com inicial maiúscula ("MARIA SILVA" → "Maria"), ou '' se não for palavra de nome. */
export function primeiroNome(nome: string | undefined): string {
  const p = limparRotulo(nome).split(' ')[0] ?? '';
  if (!/^[\p{L}'’-]{2,40}$/u.test(p) || /^(?:rt|ac|dra?|sr|sra)$/i.test(p)) return '';
  return p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1).toLocaleLowerCase('pt-BR');
}
