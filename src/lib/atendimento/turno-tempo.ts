/**
 * Turno da Anne dentro do tempo (A31, 09/12/2026).
 *
 * O webhook do WhatsApp faz tudo em sequência dentro da chamada do UltraMsg: gravar a mensagem, baixar o arquivo,
 * copiar ao Drive, analisar o documento, esperar o cliente parar de escrever, identificar o cliente no ProJuris, gerar
 * a resposta, ler a agenda e reservar. Se a chamada for cortada (o UltraMsg desiste de esperar), o Workers cancela o
 * que faltava e o turno morre no meio; o monitor de 5 min só retoma depois de 90 s.
 *
 * O que muda, em fases:
 * - medição: o registro do webhook passa a ter o tempo de cada etapa (sem texto nem telefone);
 * - proteção: o trabalho da chamada também fica registrado no `waitUntil` do Workers, que segura o cancelamento por
 *   até 30 s depois de o UltraMsg desistir (antes, o corte era imediato). Enquanto a chamada estiver aberta, nada muda;
 * - análise de documento depois da resposta, só antes da coleta e com o checklist vazio (ver `analiseDepoisDaResposta`);
 * - índice dos telefones do ProJuris gravado no banco pelo monitor (`projuris/indice-persistido.server.ts`), em vez de
 *   ler todas as pessoas do ProJuris dentro do turno.
 *
 * Chave para voltar ao modo anterior sem publicar código: `ANNE_TURNO_MODO_ANTERIOR=1` (ou `true`) nos segredos do
 * Lovable desliga a proteção, a nova ordem da análise e o índice gravado (a medição continua).
 */
import { waitUntilDaRequisicao } from './operacional/segundo-plano';

export function turnoNoModoAnterior(env: Record<string, string | undefined> = process.env): boolean {
  return ['1', 'true'].includes((env['ANNE_TURNO_MODO_ANTERIOR'] ?? '').trim().toLowerCase());
}

/**
 * Roda o trabalho da chamada e, com o `waitUntil` disponível, registra a mesma promessa nele: se o cliente da chamada
 * (o UltraMsg) desistir, o Workers ainda dá até 30 s para terminar, em vez de cancelar na hora. A resposta continua a
 * mesma; sem `waitUntil` (testes, servidor local) ou no modo anterior, é só o trabalho.
 */
export function protegerTurno<T>(request: Request, trabalho: () => Promise<T>, env?: Record<string, string | undefined>): Promise<T> {
  const p = trabalho();
  if (turnoNoModoAnterior(env)) return p;
  const waitUntil = waitUntilDaRequisicao(request);
  if (waitUntil) waitUntil(p.catch(() => undefined));
  return p;
}

/**
 * A análise do documento por IA pode ficar para depois da resposta da Anne só quando nada do que a Anne lê depende
 * dela: fora da coleta (na coleta a Anne lista os documentos que faltam a partir do checklist que a análise marca) e
 * sem nenhum item no checklist (o modelo recebe o checklist). Na dúvida (checklist não lido), a ordem de sempre.
 */
export function analiseDepoisDaResposta(e: { emColeta: boolean; itensChecklist: number | null; modoAnterior: boolean }): boolean {
  return !e.modoAnterior && !e.emColeta && e.itensChecklist === 0;
}

/** Tempo de cada etapa do webhook, para o registro estruturado (só nomes e milissegundos). */
export function medidorEtapas(relogio: () => number = Date.now) {
  const etapas: Record<string, number> = {};
  return {
    async medir<T>(nome: string, trabalho: () => Promise<T>): Promise<T> {
      const t = relogio();
      try { return await trabalho(); } finally { etapas[nome] = (etapas[nome] ?? 0) + (relogio() - t); }
    },
    etapas: () => ({ ...etapas }),
  };
}
