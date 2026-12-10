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

/** Códigos de país de 2 dígitos (os de 1 dígito são 1 e 7; os demais têm 3), pela tabela E.164 da UIT. */
const PAIS_2 = new Set('20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'.split(' '));

/** Código do país de um número internacional só com dígitos ("5511…" → "55", "351…" → "351", "1…" → "1"). */
export function codigoPais(digitos: string): string {
  if (/^[17]/.test(digitos)) return digitos.slice(0, 1);
  return PAIS_2.has(digitos.slice(0, 2)) ? digitos.slice(0, 2) : digitos.slice(0, 3);
}

/** Grupos de 3 dígitos da esquerda para a direita; um último dígito solto fica com o grupo anterior. */
function emGrupos(n: string): string {
  const partes: string[] = [];
  for (let i = 0; i < n.length; i += 3) partes.push(n.slice(i, i + 3));
  if (partes.length > 1 && partes.at(-1)!.length === 1) { const ultimo = partes.pop()!; partes[partes.length - 1] += ultimo; }
  return partes.join(' ');
}

/**
 * Número de contato para a tela, como o WhatsApp mostra um contato não salvo (10/12/2026): sempre com o código do
 * país e no formato do país. `digitos` é o número internacional (só dígitos, com o código do país, como vem no id do
 * WhatsApp). Brasil: "+55 11 99999-0001"; EUA/Canadá: "+1 (555) 123-4567"; Portugal: "+351 912 345 678"; Espanha:
 * "+34 612 34 56 78"; França: "+33 6 12 34 56 78"; Reino Unido: "+44 7911 123456"; Itália: "+39 312 345 6789";
 * Argentina: "+54 9 11 2345-6789"; os demais: código do país e o número em grupos de 3. Fora de 8 a 15 dígitos, o
 * valor volta como veio (nada é inventado).
 */
export function formatarTelefoneExibicao(digitos: string): string {
  const d = digitos.replace(/\D/g, '');
  if (d.length < 8 || d.length > 15) return digitos.trim();
  const pais = codigoPais(d);
  const n = d.slice(pais.length);
  if (pais === '55' && (n.length === 10 || n.length === 11)) return `+55 ${n.slice(0, 2)} ${n.slice(2, -4)}-${n.slice(-4)}`;
  if (pais === '1' && n.length === 10) return `+1 (${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
  if (pais === '351' && n.length === 9) return `+351 ${emGrupos(n)}`;
  if (pais === '34' && n.length === 9) return `+34 ${n.slice(0, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7)}`;
  if (pais === '33' && n.length === 9) return `+33 ${n.slice(0, 1)} ${n.slice(1, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7)}`;
  if (pais === '44' && n.length === 10) return `+44 ${n.slice(0, 4)} ${n.slice(4)}`;
  if (pais === '39' && n.length >= 9) return `+39 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
  if (pais === '54' && n.length === 11 && n.startsWith('9')) return `+54 9 ${n.slice(1, 3)} ${n.slice(3, 7)}-${n.slice(7)}`;
  return `+${pais} ${emGrupos(n)}`;
}
