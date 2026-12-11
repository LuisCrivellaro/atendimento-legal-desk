// A Anne nunca responde áudio (07/12/2026, pedido da Dra. Carolina): "Quando o cliente mandar um áudio, ele
// simplesmente não fala nada." Nem resposta, nem aviso do tipo "não respondo áudio por aqui", nem pedido para escrever.
//
// Regras puras, usadas pelo webhook, pela Anne, pela recuperação do monitor e pela retomada da pausa da IA:
// - para a Anne, o áudio do cliente não existe: a "última mensagem" que decide se ela responde ignora o áudio
//   (`ultimaParaAnne`). Assim o texto que o cliente manda junto com o áudio continua respondido, antes ou depois dele.
//   Antes, um áudio logo depois de um texto tirava o texto da vez: o webhook do texto deixava a resposta para a
//   mensagem mais nova (o áudio), que nunca chama a Anne, e a recuperação do monitor também pulava o áudio;
// - o modelo não recebe o áudio no histórico e a resposta não sai com frase sobre áudio (`semMencaoAudio`);
// - o áudio fica com a equipe: a conversa continua "aguardando resposta" e ganha um aviso interno
//   (`registrarAvisoAudio`). Nada disso vai ao cliente.
import type { Conversa, Mensagem } from '../mock-data';
import type { AIMode } from '../atendimento';
import { avisosPendentes, registrarAviso } from './avisos-equipe';
import { modoEfetivo } from './secretaria/modos';

/** Nota de voz ou arquivo de áudio mandado pelo cliente. */
export function audioDoCliente(m: Pick<Mensagem, 'de' | 'tipo'> | undefined): boolean {
  return !!m && m.de === 'cliente' && m.tipo === 'audio';
}

/** Mensagem do cliente apagada para todos (no WhatsApp ou registrada aqui): para a Anne, não existe (11/12/2026). */
export function apagadaDoCliente(m: (Pick<Mensagem, 'de'> & Partial<Pick<Mensagem, 'apagadaParaTodos'>>) | undefined): boolean {
  return !!m && m.de === 'cliente' && !!m.apagadaParaTodos;
}

/**
 * Última mensagem da conversa para as decisões da Anne: o áudio do cliente e a mensagem que ele apagou para todos não
 * contam, como se não existissem. A mensagem do escritório apagada continua contando (a Anne não responde de novo).
 */
export function ultimaParaAnne<T extends Pick<Mensagem, 'de' | 'tipo'> & Partial<Pick<Mensagem, 'apagadaParaTodos'>>>(mensagens: readonly T[] | undefined): T | undefined {
  const lista = mensagens ?? [];
  for (let i = lista.length - 1; i >= 0; i--) if (!audioDoCliente(lista[i]) && !apagadaDoCliente(lista[i])) return lista[i];
  return undefined;
}

// ---------- Aviso interno à equipe ----------
export const PREFIXO_AVISO_AUDIO = 'audio-cliente:';
export const idAvisoAudio = (mensagemId: string) => `${PREFIXO_AVISO_AUDIO}${mensagemId}`;
export const textoAvisoAudio = (hora: string) =>
  `O cliente mandou um áudio${hora ? ` às ${hora}` : ''}. A Anne não responde áudio: ouça e responda pela conversa.`;

/**
 * Áudio recebido (puro, dentro do CAS da conversa): um aviso prioritário, para o áudio não ficar esquecido quando a
 * Anne responde a um texto do cliente depois dele. Um aviso aberto por conversa: com um aviso de áudio ainda não
 * resolvido, os áudios seguintes não abrem outro. Conversa com a equipe (Humano ou Bloqueado) não ganha aviso: a Anne
 * não fala nada nela e o áudio já fica por último, como "aguardando resposta".
 */
export function registrarAvisoAudio<T extends Conversa>(c: T, mensagemId: string, modoPadrao: AIMode, agora: Date): T {
  const m = c.mensagens.find(x => x.id === mensagemId);
  if (!audioDoCliente(m)) return c;
  if (avisosPendentes(c).some(a => a.id.startsWith(PREFIXO_AVISO_AUDIO))) return c;
  if (['humano', 'bloqueado'].includes(modoEfetivo(c, modoPadrao).modo)) return c;
  return registrarAviso(c, { id: idAvisoAudio(mensagemId), tipo: 'audio', prioridade: true, criadoEm: agora.toISOString(), texto: textoAvisoAudio(m?.hora ?? '') }, false);
}

/** Resposta da Anne que só falava de áudio e não saiu: o texto do cliente fica com a equipe, com aviso. */
export const TEXTO_AVISO_RESPOSTA_AUDIO = 'A resposta da Anne falava de áudio e não foi enviada. Responda o cliente pela conversa.';
export const idAvisoRespostaAudio = (mensagemId: string) => `anne-resposta-audio:${mensagemId}`;

export function registrarAvisoRespostaAudio<T extends Conversa>(c: T, mensagemId: string, agora: Date): T {
  return registrarAviso(c, { id: idAvisoRespostaAudio(mensagemId), tipo: 'audio', prioridade: true, criadoEm: agora.toISOString(), texto: TEXTO_AVISO_RESPOSTA_AUDIO }, false);
}

// ---------- Resposta sem frase sobre áudio ----------
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Frase sobre áudio: "recebi seu áudio", "não consigo ouvir", "mensagem de voz", "pode mandar por escrito?". */
const MENCOES = [
  /\baudios?\b/,
  /\b(?:mensage(?:m|ns)|notas?|recados?|gravac(?:ao|oes)) de voz\b/,
  /\bnao\b[^.!?]{0,30}\b(?:ouvir|ouco|ouvi|escutar|escuto|escutei|reproduzir)\b/,
];
/** Pedido para escrever no lugar de falar ("Pode me mandar por escrito?"); "o parecer sai por escrito" fica. */
const POR_ESCRITO = /\b(?:por|em) (?:escrito|texto|mensagem de texto)\b/;
const PEDIDO = /\b(?:pode|poderia|podem|consegue|conseguiria|prefer\w*|peco|pedimos|favor|escreva|escrever|digite|digitar|mande|mandar|envie|enviar|conte|contar)\b/;

export function fraseSobreAudio(frase: string): boolean {
  const t = fold(frase);
  return MENCOES.some(r => r.test(t)) || (POR_ESCRITO.test(t) && PEDIDO.test(t));
}

/** Frases de uma linha, sem cortar em "Dra." ou "Dr.". */
function frasesDaLinha(linha: string): string[] {
  return linha.split(/(?<!\b(?:Dra|Dr|Sra|Sr)\.)(?<=[.!?])\s+/).filter(f => f.trim());
}

/** Sobra que é só cumprimento ou cortesia ("Olá!", "Oi! Tudo bem?", "Claro, Maria."): sozinha, não vale como resposta. */
const CORTESIA = new Set(['oi', 'ola', 'bom', 'boa', 'dia', 'tarde', 'noite', 'tudo', 'bem', 'obrigado', 'obrigada', 'claro', 'certo', 'perfeito', 'entendi', 'ok']);
function soCortesia(resto: string): boolean {
  const palavras = resto.split(' ').filter(Boolean);
  // Uma palavra de fora é tolerada: o nome do cliente ("Olá, Maria!").
  return palavras.length <= 6 && palavras.filter(p => !CORTESIA.has(p)).length <= 1;
}

/**
 * O texto sem as frases sobre áudio. Sem nenhuma, devolve o texto exatamente como veio. Vazio quando a resposta
 * inteira falava de áudio (ou só sobrou um cumprimento): aí nada sai para o cliente.
 */
export function semMencaoAudio(texto: string): { texto: string; removidas: number } {
  let removidas = 0;
  const linhas = texto.split('\n').map(linha => {
    const frases = frasesDaLinha(linha);
    const ficam = frases.filter(f => !fraseSobreAudio(f));
    removidas += frases.length - ficam.length;
    return ficam.length === frases.length ? linha : ficam.join(' ').trim();
  });
  if (!removidas) return { texto, removidas: 0 };
  const limpo = linhas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const resto = fold(limpo).replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return { texto: !resto || soCortesia(resto) ? '' : limpo, removidas };
}
