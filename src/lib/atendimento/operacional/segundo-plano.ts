/**
 * Execução depois de responder ao agendador.
 *
 * Causa raiz (27/11/2026): o job agendado do Lovable chama a rota e encerra a chamada depois de poucos segundos,
 * cancelando o processamento junto ("the call the job makes times out after a few seconds, and your app's handler
 * is cancelled with it", docs.lovable.dev/features/jobs). O monitor rodava ~45 s dentro da própria requisição: as
 * últimas etapas (relatório do Fernando) nunca chegavam a rodar e o estado final não era gravado (falha silenciosa).
 *
 * Correção: a rota responde na hora (202) e o trabalho continua com `waitUntil` do Cloudflare Workers, que o Nitro
 * (preset cloudflare-module) pendura na própria requisição (`request.waitUntil` e `request.runtime.cloudflare.context`).
 * O Workers mantém o trabalho vivo por até ~30 s depois da resposta, por isso o orçamento total fica abaixo disso.
 * Sem `waitUntil` (testes, servidor local, outro preset), o trabalho roda dentro da requisição, como antes; a camada
 * crítica roda primeiro e é curta, e tudo é retomável (tarefas persistentes), então um corte nunca duplica nada.
 */

type ComWaitUntil = Request & {
  waitUntil?: unknown;
  runtime?: { cloudflare?: { context?: { waitUntil?: unknown } } };
};

/** Orçamento de trabalho em segundo plano (folga sob o limite de ~30 s do `waitUntil`). */
export const ORCAMENTO_SEGUNDO_PLANO_MS = 25000;

export function waitUntilDaRequisicao(request: Request): ((p: Promise<unknown>) => void) | undefined {
  const r = request as ComWaitUntil;
  if (typeof r.waitUntil === 'function') return (p) => (r.waitUntil as (p: Promise<unknown>) => void)(p);
  const ctx = r.runtime?.cloudflare?.context;
  if (ctx && typeof ctx.waitUntil === 'function') return (p) => (ctx.waitUntil as (p: Promise<unknown>) => void).call(ctx, p);
  return undefined;
}

/**
 * Agenda `trabalho` para depois da resposta. Devolve true quando ficou em segundo plano (a rota responde 202);
 * false quando não há `waitUntil` (a rota deve aguardar o trabalho antes de responder).
 */
export function executarDepoisDeResponder(request: Request, trabalho: () => Promise<unknown>, rotulo: string): boolean {
  const waitUntil = waitUntilDaRequisicao(request);
  if (!waitUntil) return false;
  waitUntil(trabalho().catch((e: unknown) => { console.error(`${rotulo} falhou em segundo plano`, e); }));
  return true;
}
