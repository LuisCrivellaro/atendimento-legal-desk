// Funções puras de telefone do Atendimento.

/** Só dígitos; com 10 ou 11 dígitos (DDD + número) acrescenta o código do Brasil (55). */
export function normalizarTelefone(valor: string): string {
  const digitos = valor.replace(/\D/g, '');
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
}

/**
 * Número vindo do próprio WhatsApp (JID "5511…@c.us"): já é internacional, então só ficam os dígitos. Nunca
 * acrescenta 55: um número estrangeiro de 10 ou 11 dígitos (França, Itália, EUA) viraria o número brasileiro de
 * outra pessoa, e as respostas iriam para ela.
 */
export function telefoneDoWhatsApp(valor: string): string {
  return valor.replace(/@.*$/, '').replace(/\D/g, '');
}

/**
 * O número gravado no contato é o mesmo que acabou de escrever no WhatsApp? (A32, 08/12/2026). `recebido` vem do
 * próprio WhatsApp e sempre traz o código do país.
 * - Brasileiro (55 + 10 ou 11 dígitos): a chave de sempre (DDD + 8 finais, com ou sem o nono dígito), mas só contra
 *   número gravado como brasileiro.
 * - Estrangeiro: todos os dígitos iguais. Antes a chave era "2 primeiros + 8 finais" também para estrangeiro, e dois
 *   números diferentes de Portugal (ou um de Portugal e um do DDD 35) podiam cair na mesma conversa, com as respostas
 *   indo para a pessoa errada.
 */
export function mesmoNumeroWhatsApp(gravado: string, recebido: string): boolean {
  const r = telefoneDoWhatsApp(recebido);
  if (r.length < 8) return false;
  const brasileiro = (d: string) => d.startsWith('55') && (d.length === 12 || d.length === 13);
  if (brasileiro(r)) {
    const g = normalizarTelefone(gravado);
    return brasileiro(g) && chaveTelefone(g) === chaveTelefone(r);
  }
  return telefoneDoWhatsApp(gravado).replace(/^00/, '') === r;
}

/** Chave de comparação: DDD + últimos 8 dígitos, ignorando código do país e o 9 extra. */
export function chaveTelefone(valor: string): string {
  const digitos = normalizarTelefone(valor);
  const local = digitos.startsWith('55') && digitos.length > 11 ? digitos.slice(2) : digitos;
  return local.slice(0, 2) + local.slice(-8);
}

/** Exibição segura: "(11) •••••-0001". */
export function mascararTelefone(valor: string): string {
  const digitos = normalizarTelefone(valor);
  const local = digitos.startsWith('55') && digitos.length >= 12 ? digitos.slice(2) : digitos;
  const ddd = local.slice(0, 2).padEnd(2, '•');
  const final = local.slice(-4).padStart(4, '•');
  return `(${ddd}) •••••-${final}`;
}
