/**
 * Aprovação jurídica (checklist e minuta): só advogado (advogada sênior ou advogado júnior). Espelha o banco depois da
 * A11b (11/12/2026, docs/sql/A11b_acesso_administrativo.sql); antes dela o papel "admin" também aprovava. O papel de
 * administração tem o acesso administrativo e operacional da sênior, mas não pratica ato de advogado.
 */
export function canApproveMaterial(roles: string[]) {
  return roles.some(role => role === 'advogada_senior' || role === 'advogado_junior');
}
/**
 * Base jurídica por área (teses, provas, conferência): conteúdo jurídico que vai para a IA que redige a petição. Só a
 * advogada sênior aprova ou recusa uma versão, e só o que ela salva entra aprovado (A11b, 11/12/2026; antes, também o
 * "admin"). A equipe dos casos, incluindo a administração, continua propondo.
 */
export function podeDecidirBaseJuridica(roles: readonly string[]) {
  return roles.includes('advogada_senior');
}
export function canViewOffice(roles: string[]) {
  return roles.some(role => role === 'advogada_senior' || role === 'admin');
}
export function canAdvance(stage: number, approvals: { checklist: boolean; draft: boolean }) {
  return (stage < 3 || approvals.checklist) && (stage < 4 || approvals.draft);
}
