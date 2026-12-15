// Nova tentativa controlada do envio da Anne (15/12/2026, registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md).
//
// Antes, qualquer recusa do UltraMsg (inclusive uma instabilidade de segundos) encerrava o turno: a conversa ia para a
// equipe e o cliente novo ficava sem a mensagem inicial. Agora a recusa temporária é tentada de novo, mas só depois de
// conferir na lista do UltraMsg que a mensagem não saiu. Falha sem resposta (rede, tempo) nunca é reenviada às cegas:
// se a lista mostra a mensagem, ela conta como enviada; se não dá para ter certeza, a equipe confere, como antes.
import type { Conferencia } from './operacional/tarefas';
import { classificarFalha } from './operacional/tarefas';

/** Esperas antes da segunda e da terceira tentativa, dentro do mesmo turno. */
export const ESPERAS_REENVIO_MS: readonly number[] = [1500, 4000];
/** Recusa conferida (nada saiu) depois de todas as tentativas do turno: a recuperação do monitor tenta de novo. */
export const CODIGO_ENVIO_NAO_SAIU = 'envio_nao_saiu';

export class ErroEnvioNaoSaiu extends Error {
  readonly retryable = true;
  readonly code = CODIGO_ENVIO_NAO_SAIU;
  readonly tentativas: number;
  constructor(tentativas: number) {
    super('O WhatsApp recusou o envio por instabilidade; conferido que a mensagem não saiu.');
    this.name = 'ErroEnvioNaoSaiu';
    this.tentativas = tentativas;
  }
}

export function erroEnvioNaoSaiu(e: unknown): e is ErroEnvioNaoSaiu {
  return (e as { code?: unknown } | null)?.code === CODIGO_ENVIO_NAO_SAIU;
}

interface ErroCanal { code?: string; ambiguo?: boolean; erroProvedor?: string }

/** `temporaria`: recusa que pode passar. `ambigua`: sem resposta do UltraMsg. Nada: erro de outra natureza ou definitivo. */
export function falhaDoCanal(e: unknown): 'temporaria' | 'ambigua' | undefined {
  const x = (e ?? {}) as ErroCanal;
  if (x.code !== 'envio_canal_falhou') return undefined;
  const tipo = classificarFalha({ erro: x.erroProvedor, ambiguo: x.ambiguo });
  return tipo === 'permanente' ? undefined : tipo;
}

export function esperasReenvio(env: Record<string, string | undefined> = process.env): readonly number[] {
  const bruto = env['ANNE_REENVIO_ESPERAS_MS'];
  if (bruto === undefined || bruto.trim() === '') return ESPERAS_REENVIO_MS;
  return bruto.split(',').map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 3);
}

export interface OpcoesEnvioConferido {
  /** A mensagem está na lista de envios do UltraMsg? */
  conferir: (desdeMs: number) => Promise<Conferencia>;
  esperas?: readonly number[];
  dormir?: (ms: number) => Promise<void>;
  agora?: () => number;
  /** Cada falha, para o registro (sem conteúdo). */
  anotar?: (f: { tentativa: number; falha: 'temporaria' | 'ambigua'; conferencia: Conferencia['estado'] }) => void;
}

export async function enviarConferido<T>(enviar: () => Promise<T>, o: OpcoesEnvioConferido): Promise<T | { encontrada: true; idExterno?: string | undefined }> {
  const esperas = o.esperas ?? esperasReenvio();
  const dormir = o.dormir ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const agora = o.agora ?? Date.now;
  const inicio = agora();
  for (let tentativa = 1; ; tentativa++) {
    try { return await enviar(); } catch (e) {
      const falha = falhaDoCanal(e);
      if (!falha) throw e;
      if (tentativa <= esperas.length) await dormir(esperas[tentativa - 1]!);
      const c = await o.conferir(inicio).catch((): Conferencia => ({ estado: 'indeterminado', motivo: 'conferência falhou' }));
      o.anotar?.({ tentativa, falha, conferencia: c.estado });
      if (c.estado === 'encontrada') return { encontrada: true, idExterno: c.idExterno };
      // Sem resposta do UltraMsg, ou sem conseguir conferir: pode ter saído. Nunca reenvia; a equipe confere.
      if (falha === 'ambigua' || c.estado !== 'ausente') throw e;
      if (tentativa > esperas.length) throw new ErroEnvioNaoSaiu(tentativa);
    }
  }
}

/** Conferência na lista de envios do UltraMsg (só leitura). */
export async function conferirNoUltramsg(numero: string, texto: string, desdeMs: number): Promise<Conferencia> {
  const [{ lerMensagensRecentesUltramsg }, { conferirNaLista }] = await Promise.all([import('./canais/ultramsg'), import('./operacional/provedor')]);
  const lista = await lerMensagensRecentesUltramsg();
  return lista.ok ? conferirNaLista(lista.corpo, { numero, texto, desdeMs }) : { estado: 'indeterminado', motivo: lista.erro };
}
