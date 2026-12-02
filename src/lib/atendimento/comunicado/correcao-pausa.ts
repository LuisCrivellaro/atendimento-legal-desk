/**
 * Correção das conversas atingidas pelo comunicado de segurança enviado ANTES do reconhecimento no webhook
 * (02/12/2026): cada envio pelo número oficial voltava como "equipe respondeu pelo celular", pausava a Anne na conversa
 * e gravava o comunicado como resposta da equipe (o que podia dar como respondidas pendências da fila do Fernando).
 *
 * Duas correções, puras e idempotentes:
 * 1. Reclassificar: o comunicado gravado como "Equipe · celular do escritório" passa a ser aviso automático do
 *    escritório (mesmo autor e `automacaoKey` do envio pelo painel). Vale para toda conversa.
 * 2. Retomar a Anne só quando a pausa veio apenas do comunicado e há prova de que ela estava ativa antes dele. Na dúvida,
 *    a conversa continua pausada (a equipe retoma à mão, como sempre).
 */
import type { Conversa, Mensagem } from '../../mock-data';
import { origemMensagem } from '../secretaria/origem';
import { AUTOR_COMUNICADO, CHAVE_AUTOMACAO_COMUNICADO, ehTextoComunicado } from './comunicado';

/** Texto gravado pelo webhook quando a equipe responde pelo celular (mesma constante usada lá). */
export const AVISO_RESPOSTA_CELULAR = 'Equipe respondeu pelo celular do escritório; Ana pausada nesta conversa. Use "Retomar Ana" para devolver.';
export const AUTOR_CELULAR = 'Equipe · celular do escritório';
const AVISO_IMPORTACAO = 'Conversa importada do WhatsApp; Ana pausada';
export const PROXIMO_PASSO_RETOMADA = 'Anne retomada: a pausa veio só do comunicado de segurança, não de uma resposta da equipe.';
/** O controle gravado pelo eco do comunicado chega segundos depois da mensagem; mais que isto é outra decisão. */
const FOLGA_CONTROLE_MS = 15 * 60000;

export function comunicadoComoEquipe(m: Pick<Mensagem, 'de' | 'autor' | 'automacaoKey' | 'texto'>): boolean {
  return m.de === 'escritorio' && m.autor === AUTOR_CELULAR && !m.automacaoKey && ehTextoComunicado(m.texto);
}

const tempo = (v: string | undefined | null) => { const t = Date.parse(v ?? ''); return Number.isFinite(t) ? t : undefined; };

export type MotivoMantida =
  | 'nao_pausada' | 'pausa_de_outro_motivo' | 'pausa_bloqueio_ou_falha' | 'modo_definido_pela_equipe' | 'decisao_depois_do_comunicado'
  | 'equipe_escreveu_depois' | 'pausada_antes_do_comunicado' | 'modo_ia_restrito' | 'sem_data';

export const ROTULO_MANTIDA: Record<MotivoMantida, string> = {
  nao_pausada: 'Anne não está pausada',
  pausa_de_outro_motivo: 'pausa por outro motivo',
  pausa_bloqueio_ou_falha: 'Anne bloqueada ou com falha registrada',
  modo_definido_pela_equipe: 'modo definido pela equipe',
  decisao_depois_do_comunicado: 'alguém mudou o controle depois do comunicado',
  equipe_escreveu_depois: 'a equipe escreveu depois do comunicado',
  pausada_antes_do_comunicado: 'já estava com a equipe antes do comunicado',
  modo_ia_restrito: 'IA em modo Sugerir ou Desligada',
  sem_data: 'mensagens da equipe ou do comunicado sem data',
};

export interface AnaliseConversa {
  /** Mensagens do comunicado gravadas como resposta da equipe. */
  mensagens: number;
  retomar: boolean;
  motivo?: MotivoMantida | undefined;
  /** O cliente escreveu depois do comunicado (a equipe confere se precisa de resposta). */
  clienteDepois: boolean;
}

/** `undefined`: a conversa não tem o comunicado gravado como resposta da equipe (nada a corrigir). */
export function analisarConversa(c: Conversa): AnaliseConversa | undefined {
  const ecos = c.mensagens.filter(comunicadoComoEquipe);
  if (!ecos.length) return undefined;
  const tempos = ecos.map(m => tempo(m.dataHora)).filter((t): t is number => t !== undefined);
  const primeiro = tempos.length ? Math.min(...tempos) : undefined;
  const ultimo = tempos.length ? Math.max(...tempos) : undefined;
  const clienteDepois = primeiro !== undefined && c.mensagens.some(m => m.de === 'cliente' && (tempo(m.dataHora) ?? 0) > primeiro);
  const manter = (motivo: MotivoMantida): AnaliseConversa => ({ mensagens: ecos.length, retomar: false, motivo, clienteDepois });
  const a = c.agenteAna;
  if (!a?.humano) return manter('nao_pausada');
  if (a.pausa || a.erro) return manter('pausa_bloqueio_ou_falha');
  if (a.proximoPasso !== AVISO_RESPOSTA_CELULAR) return manter('pausa_de_outro_motivo');
  if (c.modoIA && c.modoIA !== 'Automática') return manter('modo_ia_restrito');
  if (primeiro === undefined || ultimo === undefined) return manter('sem_data');
  const definido = a.secretaria?.modo;
  if (definido && definido.modo !== 'automatico') return manter('modo_definido_pela_equipe');
  const definidoEm = tempo(definido?.definidoEm);
  const controle = tempo(a.controleHumanoEm);
  if ((definidoEm !== undefined && definidoEm >= primeiro) || controle === undefined || controle > ultimo + FOLGA_CONTROLE_MS) return manter('decisao_depois_do_comunicado');
  // Mensagens da equipe que não são o comunicado (celular, Manager, importadas).
  const equipe = c.mensagens.filter(m => m.de === 'escritorio' && !comunicadoComoEquipe(m) && !ehTextoComunicado(m.texto) && origemMensagem(m) === 'equipe');
  // Sem data não dá para saber se veio antes ou depois: fica com a equipe.
  if (equipe.some(m => tempo(m.dataHora) === undefined)) return manter('sem_data');
  if (equipe.some(m => (tempo(m.dataHora) ?? Infinity) >= primeiro)) return manter('equipe_escreveu_depois');
  // A Anne estava ativa antes do comunicado? Sem nenhuma intervenção anterior, sim (padrão). Com intervenção (equipe
  // ou importação), só com prova de retomada depois dela: resposta conversacional da Anne ou modo Automático definido.
  const importacoes = (c.timeline ?? []).filter(e => e.evento.startsWith(AVISO_IMPORTACAO)).map(e => tempo(e.data)).filter((t): t is number => t !== undefined && t < primeiro);
  const intervencoes = [...equipe.map(m => tempo(m.dataHora)).filter((t): t is number => t !== undefined), ...importacoes];
  if (intervencoes.length) {
    const ultimaIntervencao = Math.max(...intervencoes);
    const anneDepois = c.mensagens.some(m => m.de === 'escritorio' && !!m.respostaAnaDe && (tempo(m.dataHora) ?? 0) > ultimaIntervencao && (tempo(m.dataHora) ?? Infinity) < primeiro);
    const modoDepois = definido?.modo === 'automatico' && definidoEm !== undefined && definidoEm > ultimaIntervencao && definidoEm < primeiro;
    if (!anneDepois && !modoDepois) return manter('pausada_antes_do_comunicado');
  }
  return { mensagens: ecos.length, retomar: true, clienteDepois };
}

/** Aplica a correção (idempotente): reclassifica o comunicado e, se a análise permitir, retoma a Anne. */
export function corrigirConversa<T extends Conversa>(c: T, agora = new Date()): T {
  const analise = analisarConversa(c);
  if (!analise) return c;
  const mensagens = c.mensagens.map(m => comunicadoComoEquipe(m) ? { ...m, autor: AUTOR_COMUNICADO, automacaoKey: CHAVE_AUTOMACAO_COMUNICADO } : m);
  if (!analise.retomar) return { ...c, mensagens };
  const em = agora.toISOString();
  return {
    ...c,
    mensagens,
    // Novo carimbo de controle: qualquer resposta da Anne em andamento é conferida de novo no envio.
    agenteAna: { ...c.agenteAna, humano: false, controleHumanoEm: em, proximoPasso: PROXIMO_PASSO_RETOMADA },
    timeline: [...(c.timeline ?? []), { data: em, evento: PROXIMO_PASSO_RETOMADA }],
  };
}
