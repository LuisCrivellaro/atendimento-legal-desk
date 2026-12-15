/**
 * Trava de grupos (regra da Dra. Carolina, 15/12/2026): o único grupo do WhatsApp em que o sistema pode escrever é o
 * EQUIPE CS. Regras puras, aplicadas na última camada antes do provedor (`ultramsg.ts`), para valer mesmo quando quem
 * chama erra o destino. Antes, `numeroWhatsApp` cortava o "@g.us" e o id de um grupo virava um número de telefone.
 */
export const GRUPO_EQUIPE = 'EQUIPE CS';
export const ERRO_DESTINO_COLETIVO = 'Envio a grupo, lista ou canal não é permitido (só avisos internos no grupo EQUIPE CS).';

/** Maior número de telefone internacional (E.164): 15 dígitos. Id de grupo sem o "@g.us" tem mais. */
const MAX_DIGITOS_TELEFONE = 15;

/** O destino não é uma conversa individual: grupo, lista de transmissão, canal, status ou id de grupo sem sufixo. */
export function destinoColetivo(valor: string): boolean {
  const v = valor.trim().toLowerCase();
  if (/@(?:g\.us|broadcast|newsletter)\b/.test(v)) return true;
  // Grupos antigos: "<telefone de quem criou>-<data em segundos>".
  if (/^\+?\d{8,15}-\d{9,}/.test(v)) return true;
  return v.replace(/@.*$/, '').replace(/\D/g, '').length > MAX_DIGITOS_TELEFONE;
}

const texto = (v: unknown) => (typeof v === 'string' ? v : undefined);
/** Só espaços das pontas e repetidos são ignorados: "Equipe CS", "EQUIPE CS 2" ou "EQUIPE CS - Clientes" não valem. */
const nomeLimpo = (v: string) => v.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Id do grupo EQUIPE CS na lista do provedor, pelo nome exato e único. O formato da resposta não está documentado pelo
 * UltraMsg: aceita a lista direta ou dentro de `groups`/`data`, com o nome em `name`, `subject` ou `groupMetadata.subject`.
 */
export function grupoEquipeNaLista(corpo: unknown): { ok: true; id: string } | { ok: false; motivo: 'nao_encontrado' | 'repetido' } {
  const raiz = corpo as { groups?: unknown; data?: unknown } | null | undefined;
  const lista = Array.isArray(corpo) ? corpo : Array.isArray(raiz?.groups) ? raiz.groups : Array.isArray(raiz?.data) ? raiz.data : [];
  const ids = new Set<string>();
  for (const item of lista as unknown[]) {
    const g = item as { id?: unknown; name?: unknown; subject?: unknown; groupMetadata?: { subject?: unknown } | null } | null;
    const id = texto(g?.id) ?? texto((g?.id as { _serialized?: unknown } | null | undefined)?._serialized);
    const nome = texto(g?.name) ?? texto(g?.subject) ?? texto(g?.groupMetadata?.subject);
    if (id && /^[\d-]+@g\.us$/.test(id) && nome && nomeLimpo(nome) === GRUPO_EQUIPE) ids.add(id);
  }
  const [id] = ids;
  if (!id) return { ok: false, motivo: 'nao_encontrado' };
  return ids.size > 1 ? { ok: false, motivo: 'repetido' } : { ok: true, id };
}
