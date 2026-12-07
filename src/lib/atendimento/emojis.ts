// Emojis do campo de resposta do Atendimento (07/12/2026, docs/ATENDIMENTO_AUDIO_2026-12-07.md, seção "Emojis").
// Lista própria, sem biblioteca: emojis comuns por categoria, com nome e palavras de busca em português. Ficam de fora
// os emojis mais novos (Emoji 12 em diante), que o Windows 10 do escritório ainda mostra como quadrado vazio.

export interface Emoji {
  /** O emoji em Unicode, como vai na mensagem. */
  e: string;
  /** Nome em português (rótulo acessível e busca). */
  n: string;
  /** Outras palavras de busca. */
  k?: string;
}

export interface CategoriaEmoji {
  id: 'frequentes' | 'rostos' | 'gestos' | 'simbolos' | 'trabalho' | 'natureza' | 'comemoracao';
  rotulo: string;
  itens: Emoji[];
}

export const CATEGORIAS_EMOJI: CategoriaEmoji[] = [
  {
    id: 'frequentes',
    rotulo: 'Mais usados',
    itens: [
      { e: '👍', n: 'joinha', k: 'positivo ok certo beleza' },
      { e: '🙏', n: 'mãos juntas', k: 'obrigado obrigada por favor agradecer' },
      { e: '😊', n: 'sorriso', k: 'feliz contente simpatia' },
      { e: '🙂', n: 'sorriso leve', k: 'feliz' },
      { e: '😉', n: 'piscando', k: 'piscadinha' },
      { e: '😄', n: 'sorriso aberto', k: 'feliz alegre' },
      { e: '👏', n: 'palmas', k: 'aplausos parabéns' },
      { e: '👋', n: 'acenando', k: 'olá oi tchau' },
      { e: '🤝', n: 'aperto de mão', k: 'acordo combinado parceria' },
      { e: '✅', n: 'marca de verificação', k: 'certo feito confirmado ok' },
      { e: '❤️', n: 'coração vermelho', k: 'amor carinho' },
      { e: '📄', n: 'documento', k: 'página papel arquivo' },
      { e: '📅', n: 'calendário', k: 'data agenda dia' },
      { e: '⏰', n: 'despertador', k: 'horário hora relógio' },
      { e: '⚖️', n: 'balança', k: 'justiça direito advocacia' },
      { e: '🎉', n: 'confete', k: 'festa parabéns comemoração' },
    ],
  },
  {
    id: 'rostos',
    rotulo: 'Rostos',
    itens: [
      { e: '😀', n: 'rosto sorrindo', k: 'feliz sorriso' },
      { e: '😃', n: 'sorriso com olhos abertos', k: 'feliz' },
      { e: '😄', n: 'sorriso aberto', k: 'feliz alegre' },
      { e: '😁', n: 'sorriso largo', k: 'dentes feliz' },
      { e: '😆', n: 'rindo', k: 'risada' },
      { e: '😅', n: 'sorriso com suor', k: 'alívio ufa nervoso' },
      { e: '😂', n: 'chorando de rir', k: 'risada kkk' },
      { e: '🤣', n: 'rolando de rir', k: 'risada kkk' },
      { e: '🙂', n: 'sorriso leve', k: 'feliz' },
      { e: '🙃', n: 'de cabeça para baixo', k: 'ironia' },
      { e: '😉', n: 'piscando', k: 'piscadinha' },
      { e: '😊', n: 'sorriso', k: 'feliz contente corado' },
      { e: '😇', n: 'anjo', k: 'inocente auréola' },
      { e: '🥰', n: 'apaixonado', k: 'amor corações' },
      { e: '😍', n: 'olhos de coração', k: 'amor adorei' },
      { e: '😘', n: 'mandando beijo', k: 'beijo' },
      { e: '😋', n: 'delícia', k: 'gostoso língua' },
      { e: '😎', n: 'óculos escuros', k: 'legal tranquilo' },
      { e: '🤩', n: 'deslumbrado', k: 'estrelas uau' },
      { e: '🥳', n: 'festa', k: 'aniversário comemoração parabéns' },
      { e: '🤗', n: 'abraço', k: 'abraçando carinho' },
      { e: '🤔', n: 'pensativo', k: 'pensando dúvida hmm' },
      { e: '🤨', n: 'desconfiado', k: 'sobrancelha dúvida' },
      { e: '😐', n: 'neutro', k: 'sem reação' },
      { e: '😶', n: 'sem palavras', k: 'calado mudo' },
      { e: '🙄', n: 'revirando os olhos', k: 'tédio' },
      { e: '😏', n: 'sorriso de lado', k: 'malicioso' },
      { e: '😬', n: 'constrangido', k: 'tenso dentes' },
      { e: '😌', n: 'aliviado', k: 'calma paz' },
      { e: '😔', n: 'abatido', k: 'triste pensativo' },
      { e: '😴', n: 'dormindo', k: 'sono cansado' },
      { e: '😷', n: 'máscara', k: 'doente gripe' },
      { e: '🤒', n: 'febre', k: 'doente termômetro' },
      { e: '🤕', n: 'machucado', k: 'curativo dor' },
      { e: '🤯', n: 'cabeça explodindo', k: 'chocado surpreso' },
      { e: '😮', n: 'surpreso', k: 'boca aberta' },
      { e: '😲', n: 'espantado', k: 'surpreso choque' },
      { e: '😳', n: 'envergonhado', k: 'corado vergonha' },
      { e: '🥺', n: 'suplicando', k: 'pidão olhos por favor' },
      { e: '😟', n: 'preocupado', k: 'aflito' },
      { e: '😨', n: 'com medo', k: 'assustado' },
      { e: '😰', n: 'ansioso', k: 'suor medo' },
      { e: '😢', n: 'chorando', k: 'triste lágrima' },
      { e: '😭', n: 'chorando muito', k: 'triste choro' },
      { e: '😞', n: 'decepcionado', k: 'triste' },
      { e: '😩', n: 'exausto', k: 'cansado' },
      { e: '😤', n: 'bufando', k: 'irritado' },
      { e: '😠', n: 'bravo', k: 'raiva irritado' },
      { e: '😡', n: 'furioso', k: 'raiva' },
    ],
  },
  {
    id: 'gestos',
    rotulo: 'Gestos e pessoas',
    itens: [
      { e: '👍', n: 'joinha', k: 'positivo ok certo beleza' },
      { e: '👎', n: 'negativo', k: 'não ruim' },
      { e: '👌', n: 'ok', k: 'perfeito beleza' },
      { e: '✌️', n: 'paz', k: 'vitória dois' },
      { e: '🤞', n: 'dedos cruzados', k: 'sorte torcendo' },
      { e: '🤙', n: 'me liga', k: 'telefone hang loose' },
      { e: '👈', n: 'apontando para a esquerda', k: 'seta' },
      { e: '👉', n: 'apontando para a direita', k: 'seta' },
      { e: '👆', n: 'apontando para cima', k: 'seta' },
      { e: '👇', n: 'apontando para baixo', k: 'seta' },
      { e: '☝️', n: 'indicador para cima', k: 'atenção um momento' },
      { e: '✋', n: 'mão levantada', k: 'pare espere' },
      { e: '👋', n: 'acenando', k: 'olá oi tchau' },
      { e: '👏', n: 'palmas', k: 'aplausos parabéns' },
      { e: '🙌', n: 'mãos para cima', k: 'celebração viva' },
      { e: '🙏', n: 'mãos juntas', k: 'obrigado obrigada por favor agradecer' },
      { e: '🤝', n: 'aperto de mão', k: 'acordo combinado parceria' },
      { e: '💪', n: 'força', k: 'bíceps forte' },
      { e: '✍️', n: 'escrevendo', k: 'assinar assinatura' },
      { e: '👀', n: 'olhos', k: 'olhando vendo' },
      { e: '🧠', n: 'cérebro', k: 'ideia inteligência' },
      { e: '👤', n: 'pessoa', k: 'silhueta usuário cliente' },
      { e: '👥', n: 'pessoas', k: 'grupo equipe' },
      { e: '👨‍💼', n: 'homem de escritório', k: 'advogado profissional' },
      { e: '👩‍💼', n: 'mulher de escritório', k: 'advogada profissional' },
      { e: '👨‍⚖️', n: 'juiz', k: 'magistrado justiça' },
      { e: '👩‍⚖️', n: 'juíza', k: 'magistrada justiça' },
      { e: '👨‍👩‍👧', n: 'família', k: 'pais filha' },
      { e: '🤷', n: 'dando de ombros', k: 'não sei' },
      { e: '🙋', n: 'levantando a mão', k: 'eu pergunta' },
      { e: '🙇', n: 'reverência', k: 'desculpa respeito' },
      { e: '🤦', n: 'mão no rosto', k: 'facepalm' },
    ],
  },
  {
    id: 'simbolos',
    rotulo: 'Corações e símbolos',
    itens: [
      { e: '❤️', n: 'coração vermelho', k: 'amor carinho' },
      { e: '🧡', n: 'coração laranja', k: 'amor' },
      { e: '💛', n: 'coração amarelo', k: 'amor amizade' },
      { e: '💚', n: 'coração verde', k: 'amor' },
      { e: '💙', n: 'coração azul', k: 'amor' },
      { e: '💜', n: 'coração roxo', k: 'amor' },
      { e: '🖤', n: 'coração preto', k: 'luto' },
      { e: '💔', n: 'coração partido', k: 'triste' },
      { e: '💕', n: 'dois corações', k: 'amor' },
      { e: '💖', n: 'coração brilhante', k: 'amor' },
      { e: '✅', n: 'marca de verificação', k: 'certo feito confirmado ok' },
      { e: '✔️', n: 'visto', k: 'certo ok' },
      { e: '☑️', n: 'caixa marcada', k: 'certo feito' },
      { e: '❌', n: 'xis', k: 'errado não cancelado' },
      { e: '⚠️', n: 'atenção', k: 'aviso alerta cuidado' },
      { e: '❗', n: 'exclamação', k: 'importante atenção' },
      { e: '❓', n: 'interrogação', k: 'dúvida pergunta' },
      { e: '⭐', n: 'estrela', k: 'favorito destaque' },
      { e: '✨', n: 'brilhos', k: 'novo especial' },
      { e: '🔥', n: 'fogo', k: 'quente urgente' },
      { e: '💯', n: 'cem', k: 'perfeito nota' },
      { e: '🆕', n: 'novo', k: 'novidade' },
      { e: '🔴', n: 'círculo vermelho', k: 'bola' },
      { e: '🔵', n: 'círculo azul', k: 'bola' },
      { e: '🔔', n: 'sino', k: 'notificação aviso lembrete' },
      { e: '📌', n: 'alfinete', k: 'fixar importante' },
      { e: '📍', n: 'local', k: 'endereço mapa localização' },
      { e: '➡️', n: 'seta para a direita', k: 'próximo' },
      { e: '⬅️', n: 'seta para a esquerda', k: 'voltar' },
      { e: '⬆️', n: 'seta para cima', k: 'subir' },
      { e: '⬇️', n: 'seta para baixo', k: 'descer' },
      { e: '🔄', n: 'atualizar', k: 'repetir setas' },
    ],
  },
  {
    id: 'trabalho',
    rotulo: 'Trabalho e objetos',
    itens: [
      { e: '⚖️', n: 'balança', k: 'justiça direito advocacia' },
      { e: '🏛️', n: 'tribunal', k: 'fórum prédio justiça' },
      { e: '📄', n: 'documento', k: 'página papel arquivo' },
      { e: '📑', n: 'marcadores', k: 'documentos páginas' },
      { e: '📋', n: 'prancheta', k: 'lista checklist' },
      { e: '📁', n: 'pasta', k: 'arquivo processo' },
      { e: '📂', n: 'pasta aberta', k: 'arquivo processo' },
      { e: '📝', n: 'anotação', k: 'nota memorando escrever' },
      { e: '✏️', n: 'lápis', k: 'escrever editar' },
      { e: '🖊️', n: 'caneta', k: 'escrever assinar' },
      { e: '📎', n: 'clipe', k: 'anexo' },
      { e: '📅', n: 'calendário', k: 'data agenda dia' },
      { e: '🗓️', n: 'agenda', k: 'calendário espiral data' },
      { e: '⏰', n: 'despertador', k: 'horário hora relógio' },
      { e: '⏳', n: 'ampulheta', k: 'aguardando prazo espera' },
      { e: '📞', n: 'telefone', k: 'ligação ligar' },
      { e: '📱', n: 'celular', k: 'telefone whatsapp' },
      { e: '💻', n: 'notebook', k: 'computador' },
      { e: '🖨️', n: 'impressora', k: 'imprimir' },
      { e: '📧', n: 'e-mail', k: 'email correio' },
      { e: '✉️', n: 'envelope', k: 'carta correio' },
      { e: '📤', n: 'caixa de saída', k: 'enviar' },
      { e: '📥', n: 'caixa de entrada', k: 'receber' },
      { e: '📦', n: 'pacote', k: 'caixa entrega' },
      { e: '🏢', n: 'escritório', k: 'prédio empresa' },
      { e: '🏠', n: 'casa', k: 'residência lar' },
      { e: '💼', n: 'maleta', k: 'trabalho pasta executiva' },
      { e: '💰', n: 'saco de dinheiro', k: 'valor pagamento' },
      { e: '💵', n: 'dinheiro', k: 'nota pagamento' },
      { e: '💳', n: 'cartão', k: 'crédito débito pagamento' },
      { e: '🧾', n: 'recibo', k: 'comprovante nota' },
      { e: '🏦', n: 'banco', k: 'agência' },
      { e: '🔒', n: 'cadeado', k: 'seguro sigilo privado' },
      { e: '🔑', n: 'chave', k: 'acesso senha' },
      { e: '🔍', n: 'lupa', k: 'buscar procurar consulta' },
      { e: '💡', n: 'ideia', k: 'lâmpada dica' },
      { e: '📊', n: 'gráfico', k: 'relatório barras' },
      { e: '📹', n: 'câmera de vídeo', k: 'videochamada reunião' },
      { e: '🏥', n: 'hospital', k: 'saúde médico' },
      { e: '💊', n: 'remédio', k: 'comprimido saúde' },
      { e: '♿', n: 'cadeira de rodas', k: 'acessibilidade deficiência' },
      { e: '🚗', n: 'carro', k: 'automóvel veículo' },
      { e: '📚', n: 'livros', k: 'estudo leitura' },
      { e: '🎓', n: 'formatura', k: 'estudo diploma' },
    ],
  },
  {
    id: 'natureza',
    rotulo: 'Natureza e clima',
    itens: [
      { e: '☀️', n: 'sol', k: 'dia calor bom dia' },
      { e: '⛅', n: 'sol com nuvem', k: 'tempo nublado' },
      { e: '🌧️', n: 'chuva', k: 'tempo nuvem' },
      { e: '⛈️', n: 'tempestade', k: 'chuva raio' },
      { e: '🌈', n: 'arco-íris', k: 'cores' },
      { e: '❄️', n: 'floco de neve', k: 'frio' },
      { e: '🌙', n: 'lua', k: 'noite boa noite' },
      { e: '🌸', n: 'flor de cerejeira', k: 'flor primavera' },
      { e: '🌹', n: 'rosa', k: 'flor' },
      { e: '🌻', n: 'girassol', k: 'flor' },
      { e: '🌷', n: 'tulipa', k: 'flor' },
      { e: '💐', n: 'buquê', k: 'flores parabéns' },
      { e: '🍀', n: 'trevo de quatro folhas', k: 'sorte' },
      { e: '🌳', n: 'árvore', k: 'natureza' },
      { e: '🌱', n: 'broto', k: 'planta começo' },
      { e: '🐶', n: 'cachorro', k: 'cão pet' },
      { e: '🐱', n: 'gato', k: 'pet' },
      { e: '🦋', n: 'borboleta', k: 'natureza' },
    ],
  },
  {
    id: 'comemoracao',
    rotulo: 'Comida e comemoração',
    itens: [
      { e: '☕', n: 'café', k: 'xícara bebida' },
      { e: '🍵', n: 'chá', k: 'xícara bebida' },
      { e: '🍰', n: 'bolo', k: 'fatia doce' },
      { e: '🎂', n: 'bolo de aniversário', k: 'parabéns aniversário' },
      { e: '🍕', n: 'pizza', k: 'comida' },
      { e: '🍽️', n: 'prato e talheres', k: 'almoço jantar refeição' },
      { e: '🍾', n: 'champanhe', k: 'garrafa comemoração' },
      { e: '🥂', n: 'brinde', k: 'taças comemoração' },
      { e: '🎉', n: 'confete', k: 'festa parabéns comemoração' },
      { e: '🎊', n: 'bola de confete', k: 'festa comemoração' },
      { e: '🎈', n: 'balão', k: 'festa aniversário' },
      { e: '🎁', n: 'presente', k: 'aniversário natal' },
      { e: '🏆', n: 'troféu', k: 'vitória ganhou causa' },
      { e: '🥇', n: 'medalha de ouro', k: 'primeiro lugar' },
      { e: '🎄', n: 'árvore de natal', k: 'natal festas' },
      { e: '🎅', n: 'papai noel', k: 'natal' },
      { e: '🎆', n: 'fogos de artifício', k: 'ano novo réveillon' },
    ],
  },
];

/** Minúsculas, sem acento e sem pontuação: "Coração!" e "coracao" casam. */
export function normalizarBusca(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const indice = (() => {
  const vistos = new Set<string>();
  const lista: { emoji: Emoji; texto: string }[] = [];
  for (const c of CATEGORIAS_EMOJI) for (const emoji of c.itens) {
    if (vistos.has(emoji.e)) continue;
    vistos.add(emoji.e);
    lista.push({ emoji, texto: ` ${normalizarBusca(`${emoji.n} ${emoji.k ?? ''}`)}` });
  }
  return lista;
})();

/**
 * Busca por nome ou palavra em português: cada palavra digitada precisa começar alguma palavra do emoji ("cora"
 * acha "coração", "obrigado" acha 🙏). Sem repetidos; primeiro os que casam no nome.
 */
export function buscarEmojis(termo: string): Emoji[] {
  const partes = normalizarBusca(termo).split(' ').filter(Boolean);
  if (!partes.length) return [];
  const achados = indice.filter(x => partes.every(p => x.texto.includes(` ${p}`)));
  const noNome = (x: { emoji: Emoji }) => partes.every(p => ` ${normalizarBusca(x.emoji.n)}`.includes(` ${p}`));
  return [...achados.filter(noNome), ...achados.filter(x => !noNome(x))].map(x => x.emoji);
}

/**
 * Põe o emoji onde está o cursor, sem apagar nada do que já foi digitado: com um trecho selecionado, o emoji entra
 * logo depois da seleção. Sem posição conhecida, vai para o fim. Nunca corta um emoji já existente ao meio (par de
 * substitutos em UTF-16). Devolve o texto novo e a posição do cursor depois do emoji.
 */
export function inserirNoCursor(texto: string, inicio: number | null | undefined, fim: number | null | undefined, trecho: string): { texto: string; cursor: number } {
  const n = texto.length;
  const limitar = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(0, Math.trunc(v)), n) : n);
  let pos = Math.max(limitar(inicio), limitar(fim ?? inicio));
  const alto = texto.charCodeAt(pos - 1);
  const baixo = texto.charCodeAt(pos);
  if (pos > 0 && pos < n && alto >= 0xd800 && alto <= 0xdbff && baixo >= 0xdc00 && baixo <= 0xdfff) pos += 1;
  return { texto: texto.slice(0, pos) + trecho + texto.slice(pos), cursor: pos + trecho.length };
}

export type DirecaoGrade = 'esquerda' | 'direita' | 'cima' | 'baixo' | 'inicio' | 'fim';

/**
 * Próximo item da grade ao navegar pelo teclado. A grade é feita de seções (categorias) com `colunas` por linha; a
 * última linha de cada seção pode ser incompleta. Setas para cima e para baixo mantêm a coluna (ou param no último
 * item de uma linha curta) e passam de uma seção para a outra. Devolve -1 ao subir da primeira linha (a tela volta
 * para a busca) e o próprio índice quando não há para onde ir.
 */
export function moverNaGrade(tamanhos: number[], indice: number, direcao: DirecaoGrade, colunas: number): number {
  const total = tamanhos.reduce((a, b) => a + b, 0);
  if (!total) return -1;
  if (direcao === 'inicio') return 0;
  if (direcao === 'fim') return total - 1;
  if (direcao === 'esquerda') return Math.max(0, indice - 1);
  if (direcao === 'direita') return Math.min(total - 1, indice + 1);
  // Seção, linha e coluna do item atual.
  let base = 0;
  let s = 0;
  while (s < tamanhos.length && indice >= base + tamanhos[s]!) { base += tamanhos[s]!; s++; }
  const local = indice - base;
  const linha = Math.floor(local / colunas);
  const coluna = local % colunas;
  const linhas = (t: number) => Math.ceil(t / colunas);
  if (direcao === 'baixo') {
    if (linha + 1 < linhas(tamanhos[s]!)) return base + Math.min((linha + 1) * colunas + coluna, tamanhos[s]! - 1);
    let b = base + tamanhos[s]!;
    for (let t = s + 1; t < tamanhos.length; t++) { if (tamanhos[t]! > 0) return b + Math.min(coluna, tamanhos[t]! - 1); b += tamanhos[t]!; }
    return indice;
  }
  // cima
  if (linha > 0) return base + (linha - 1) * colunas + coluna;
  for (let t = s - 1, b = base; t >= 0; t--) {
    b -= tamanhos[t]!;
    if (tamanhos[t]! > 0) { const ultimaLinha = linhas(tamanhos[t]!) - 1; return b + Math.min(ultimaLinha * colunas + coluna, tamanhos[t]! - 1); }
  }
  return -1;
}
