// Telefone brasileiro para identificação: DDD obrigatório; aceita com ou sem 55, com ou sem o 0 de longa
// distância e com ou sem o nono dígito. A chave é DDD + 8 dígitos, igual para "11 99999-0001" e "11 9999-0001".

/** Chave de comparação do telefone, ou undefined quando falta DDD ou o número é inválido. */
export function chaveTelefone(valor: string | null | undefined): string | undefined {
  let d = (valor ?? '').replace(/@.*$/, '').replace(/\D/g, '');
  // 55 só é código do país com 12 ou 13 dígitos; com 10 ou 11 dígitos, 55 é o DDD do RS.
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  else if ((d.length === 11 || d.length === 12) && d.startsWith('0')) d = d.slice(1);
  if (!/^[1-9][1-9]/.test(d)) return undefined;
  if (d.length === 11) return d[2] === '9' ? `${d.slice(0, 2)}${d.slice(3)}` : undefined;
  if (d.length === 10) return d;
  return undefined;
}

/** Os dois telefones são o mesmo número (mesma chave válida)? */
export function mesmoTelefone(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = chaveTelefone(a);
  return Boolean(ca) && ca === chaveTelefone(b);
}

/** DDD + número (10 ou 11 dígitos), sem 55 nem 0; undefined quando não é telefone brasileiro com DDD válido. */
function digitosNacionais(d: string): string | undefined {
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  else if ((d.length === 11 || d.length === 12) && d.startsWith('0')) d = d.slice(1);
  if (!/^[1-9][1-9]/.test(d)) return undefined;
  if (d.length === 11) return d[2] === '9' ? d : undefined;
  return d.length === 10 ? d : undefined;
}

/**
 * Forma de um telefone para a identificação estrita (03/12/2026: antes só o Brasil era aceito, e o cliente com número
 * de Portugal (+351) ficava sem resposta):
 * - br: DDD + número (10 ou 11 dígitos);
 * - internacional: DDI + número, todos os dígitos (E.164 sem o "+"), quando o DDI está escrito ("+351…", "00351…")
 *   ou quando o número tem 11 a 15 dígitos e não é brasileiro;
 * - sem_ddi: número estrangeiro escrito sem o DDI (8 a 10 dígitos que não formam um número brasileiro com DDD).
 *   Nunca identifica sozinho: no máximo vira "provável" (dúvida, confirmação segura).
 */
export type FormaTelefone = { tipo: 'br'; digitos: string } | { tipo: 'internacional'; digitos: string } | { tipo: 'sem_ddi'; digitos: string };

export function formaTelefone(valor: string | null | undefined): FormaTelefone | undefined {
  // "(0)" de tronco escrito depois do DDI (ex.: "+44 (0) 20…") não faz parte do número internacional.
  const bruto = (valor ?? '').replace(/@.*$/, '').replace(/\(0\)/g, '').trim();
  let d = bruto.replace(/\D/g, '');
  if (!d) return undefined;
  // "+351 912…", "00351 912…" e "+55 11…": o DDI está escrito.
  const explicito = bruto.startsWith('+') || /^00[1-9]/.test(d);
  if (explicito) {
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('55')) { const n = digitosNacionais(d); return n ? { tipo: 'br', digitos: n } : undefined; }
    return d.length >= 8 && d.length <= 15 ? { tipo: 'internacional', digitos: d } : undefined;
  }
  const n = digitosNacionais(d);
  if (n) return { tipo: 'br', digitos: n };
  if (d.length >= 11 && d.length <= 15 && !d.startsWith('0')) return { tipo: 'internacional', digitos: d };
  if (d.length >= 8 && d.length <= 10) return { tipo: 'sem_ddi', digitos: d.replace(/^0/, '') };
  return undefined;
}

/**
 * Número vindo do próprio WhatsApp (JID "351912345678@c.us"): sempre traz o DDI. Brasileiro começa por 55; qualquer
 * outro é internacional, mesmo com 10 ou 11 dígitos (um número dos EUA "1916…" nunca vira o DDD 19 de Campinas).
 */
export function telefoneDoRemetente(jid: string | null | undefined): string {
  const d = (jid ?? '').replace(/@.*$/, '').replace(/\D/g, '');
  return d && !d.startsWith('55') && d.length >= 8 ? `+${d}` : d;
}

const mesmaForma = (x: FormaTelefone, y: FormaTelefone): boolean => {
  if (x.tipo === 'br' && y.tipo === 'br') {
    if (x.digitos.length === y.digitos.length) return x.digitos === y.digitos;
    const [longo, curto] = x.digitos.length === 11 ? [x.digitos, y.digitos] : [y.digitos, x.digitos];
    return /^[6-9]/.test(curto.slice(2)) && `${longo.slice(0, 2)}${longo.slice(3)}` === curto;
  }
  return x.tipo === 'internacional' && y.tipo === 'internacional' && x.digitos === y.digitos;
};

/**
 * Igualdade estrita, usada para liberar informação jurídica (consulta processual de 30/11/2026). Brasil: mesmos
 * dígitos; com e sem o nono dígito só quando o número de 8 dígitos tem cara de celular (começa por 6, 7, 8 ou 9). Assim
 * o fixo "(11) 3333-4444" nunca casa com o celular "(11) 93333-4444". Estrangeiro (03/12/2026): DDI + número
 * idênticos ("+351 912 345 678" = "351912345678"); número sem DDI nunca é igual a nada.
 */
export function mesmoTelefoneEstrito(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = formaTelefone(a), y = formaTelefone(b);
  return !!x && !!y && mesmaForma(x, y);
}

/**
 * Número estrangeiro cadastrado sem o DDI ("912 345 678") que coincide com o final do número do WhatsApp
 * ("+351 912 345 678"), sobrando de 1 a 3 dígitos de DDI. É só provável: a identidade fica em dúvida e pede confirmação
 * segura, nunca libera informação sozinha.
 */
export function telefoneProvavel(remetente: string | null | undefined, cadastro: string | null | undefined): boolean {
  const x = formaTelefone(remetente), y = formaTelefone(cadastro);
  if (!x || !y || x.tipo !== 'internacional' || y.tipo !== 'sem_ddi') return false;
  const sobra = x.digitos.length - y.digitos.length;
  return sobra >= 1 && sobra <= 3 && x.digitos.endsWith(y.digitos);
}

/** Telefone que a identificação estrita aceita (brasileiro com DDD ou internacional com DDI). */
export function telefoneIdentificavel(valor: string | null | undefined): boolean {
  const f = formaTelefone(valor);
  return !!f && f.tipo !== 'sem_ddi';
}

/**
 * Chave para reconhecer o contato pelo telefone (08/12/2026). Brasileiro: a chave de sempre (`chaveTelefone`, DDD + 8
 * dígitos). Estrangeiro com DDI: "+" e todos os dígitos ("+351914823654"), que nunca coincide com uma chave brasileira;
 * só casa com o mesmo número completo. Número estrangeiro sem DDI não tem chave.
 * Antes só o Brasil tinha chave: o cliente de Portugal que pediu "consulta gratuita" virou "telefone inválido", a
 * conversa caiu em "vínculo em conferência" e ele recebeu "Sua solicitação fica com a equipe responsável…" no lugar da
 * saudação com horários (registro em docs/ANNE_ATENDIMENTO_INICIAL_2026-12-08.md).
 */
export function chaveIdentificacao(valor: string | null | undefined): string | undefined {
  const f = formaTelefone(valor);
  if (!f || f.tipo === 'sem_ddi') return undefined;
  return f.tipo === 'br' ? chaveTelefone(f.digitos) : `+${f.digitos}`;
}

/** Mesmo contato pela chave de identificação (brasileiro pela chave de sempre; estrangeiro pelo número completo). */
export function mesmoContatoTelefone(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = chaveIdentificacao(a);
  return Boolean(ca) && ca === chaveIdentificacao(b);
}
