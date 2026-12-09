import type { ResultadoAnalise } from '@/lib/documentos.functions';
export type Area = 'Previdenciário' | 'Trabalhista' | 'Civil / alimentos';
export type ReviewStatus = 'SIM' | 'NÃO' | 'N/A' | 'PENDENTE';
export interface ReviewItem { item: string; status: ReviewStatus; constatacao: string; providencia: string; localizacao: string }
export interface CaseFile { id: string; nome: string; path: string; mime: string; bytes: number; hash: string; analise?: ResultadoAnalise; destino?: string | undefined; classe?: string; revisado: boolean; contrato: boolean }
export interface Movement { id: string; cnj: string; data: string; texto: string; prazo?: string; concluido: boolean; aviso?: boolean; tipo?: 'audiência'|'perícia'|undefined; eventoData?: string|undefined; nova?: boolean; fatal?: boolean; criadoEm?: string }
export interface OfficeCase { area?: Area; fase?: 'A preparar' | 'Em redação' | 'Em auditoria' | 'Revisão concluída'; fatos?: string; fontes?: string; peticao?: string; memorial?: string; versoes?: {data:string;peticao:string;memorial:string}[]; pendencias?: string[]; arquivos?: CaseFile[]; revisao?: ReviewItem[]; relatorio?: string; novosFatos?: string[]; tribunal?: string; vara?: string; classe?: string; cnj?: string; recibo?: string; protocoloData?: string; movements?: Movement[]; historico?: { data: string; evento: string }[]; /** A16: passos da revisão do júnior, gravados só pelo servidor. */ revisoes?: import('./revisao-caso').RevisaoCaso[]; /** A27: teses e provas indicadas pela IA na última minuta, para revisão humana. */ teses?: import('./base-juridica').TeseIndicada[]; provasIndicadas?: import('./base-juridica').ProvaIndicada[]; /** A27: conferência da área na auditoria (não trava a validação). */ revisaoArea?: ReviewItem[] }
export interface TrainingVersion { id: string; data: string; instrucoes: string; proibidos: string[] }
export interface OfficeState { casos: Record<string, OfficeCase>; training: { instrucoes: string; proibidos: string[]; exemplos: { pergunta: string; resposta: string }[]; versoes: import('./treinamento').VersaoTreinamento[]; /** A28: id da versão aprovada em vigor (gravado só pelo servidor). */ versaoAtual?: string | undefined }; demo: boolean; automations?: import('./atendimento').AutomationSettings; n8nBaseUrl?: string; respostasProntas?: import('./respostas-prontas').SavedReplies; anaPausa?: import('./atendimento/pausa-ia').PausaIA; entradaWhatsApp?: {ativa:boolean;atualizadoEm?:string}; /** A27: teses, provas e conferência por área (gravado só pelo servidor). */ baseJuridica?: import('./base-juridica').BaseJuridica }
export const defaultState: OfficeState = { casos: {}, demo: true, training: { instrucoes: 'Responda com clareza e acolhimento. Não prometa resultados. Encaminhe questões jurídicas à advogada responsável.', proibidos: ['garantia de resultado', 'prazo de pagamento', 'valor da causa', 'honorários', 'ganhar'], exemplos: [], versoes: [] } };
export const REVIEW_CATEGORIES = ['Documentos obrigatórios / pasta UPLOAD', 'Procuração e declaração', 'Provas e fatos narrados', 'Conversas e fatos novos', 'Qualificação das partes', 'Competência e requisitos processuais', 'Cronologia e integridade da narrativa', 'Fundamentação e normas aplicáveis', 'Pedidos individualizados', 'Valores e bases de cálculo', 'Reflexos e verbas aplicáveis', 'Memorial e conferência aritmética', 'Requerimentos finais', 'Valor da causa', 'Assinaturas e integridade dos anexos', 'Pendências e contradições'];
export function newReview(): ReviewItem[] { return REVIEW_CATEGORIES.map(item => ({ item, status: 'PENDENTE', constatacao: '', providencia: '', localizacao: '' })); }
export const MAX_FINAL_BYTES = 10_000 * 1024;
export function reviewReady(c: OfficeCase) { return Boolean(c.peticao?.trim() && c.revisao?.length && REVIEW_CATEGORIES.every(item => c.revisao?.some(r => r.item === item && (r.status === 'SIM' || r.status === 'N/A') && r.constatacao.trim() && r.localizacao.trim())) && !c.pendencias?.length && c.arquivos?.some(f => f.destino) && c.arquivos.filter(f => f.destino).every(f => f.revisado && !f.contrato && f.bytes <= MAX_FINAL_BYTES && f.mime === 'application/pdf')); }
export function safeName(s: string) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\\/:*?<>|]/g, '').toUpperCase(); }
export function finalAllowed(f: CaseFile) { return !f.contrato && f.revisado && Boolean(f.analise) && f.mime === 'application/pdf' && f.bytes <= MAX_FINAL_BYTES && ['B','C','D'].includes(f.classe ?? 'E'); }
export function readiness(c: OfficeCase) { if (c.pendencias?.length || c.revisao?.some(r => r.status === 'NÃO')) return 'NÃO APTO PARA PROTOCOLO'; return reviewReady(c) ? 'APTO PARA PROTOCOLO' : 'APTO COM RESSALVAS — VALIDAÇÃO DO ADVOGADO'; }
/**
 * Versão do material que a auditoria humana aprova e que a confirmação do protocolo confere. Ficam de fora o andamento
 * do caso (fase, histórico, andamentos, versões antigas da minuta) e os dados do protocolo externo (tribunal, vara,
 * classe, CNJ, recibo e data), que só entram depois da auditoria. Antes eles entravam na conta, e a confirmação da sênior
 * nunca achava a auditoria aprovada (A14, 08/12/2026). O histórico da revisão do júnior (`revisoes`, A16) também fica de
 * fora, porque a validação acrescenta um passo a ele depois de gravada.
 */
export async function revisionHash(c: OfficeCase) { const { movements: _m, historico: _h, fase: _f, revisoes: _rv, versoes: _v, tribunal: _t, vara: _va, classe: _c, cnj: _n, recibo: _r, protocoloData: _p, ...material } = c; return sha256(JSON.stringify(material)); }
/** Conta usada até a A14. A confirmação do protocolo ainda aceita a auditoria aprovada com ela, para não pedir de novo. */
export async function revisionHashLegado(c: OfficeCase) { const { movements: _m, historico: _h, fase: _f, revisoes: _rv, ...material } = c; return sha256(JSON.stringify(material)); }
async function sha256(texto: string) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)); return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join(''); }

/**
 * Arquivos que o servidor acrescentou depois que a tela leu a área de trabalho (documento recebido pelo WhatsApp, por
 * exemplo). O salvamento da tela gravava a lista antiga por cima, e o arquivo sumia da Produção (A15, 08/12/2026).
 * Arquivo que a tela tirou de propósito (estava na leitura e não está mais) continua fora; caso que só o servidor tem
 * entra inteiro.
 */
export function manterArquivosDoServidor(proximo: Record<string, OfficeCase>, lido: Record<string, OfficeCase> | undefined, banco: Record<string, OfficeCase> | undefined) {
  if (!lido || !banco) return proximo;
  const casos = { ...proximo };
  const acrescentar = (atual: OfficeCase, novos: CaseFile[]) => {
    const ids = new Set((atual.arquivos ?? []).map(f => f.id));
    const extra = novos.filter(f => !ids.has(f.id));
    return extra.length ? { ...atual, arquivos: [...(atual.arquivos ?? []), ...extra] } : atual;
  };
  for (const [id, doBanco] of Object.entries(banco)) {
    const naLeitura = lido[id]; const atual = casos[id];
    if (!naLeitura) { casos[id] = atual ? acrescentar(atual, doBanco.arquivos ?? []) : doBanco; continue; }
    if (!atual) continue;
    const idsLidos = new Set((naLeitura.arquivos ?? []).map(f => f.id));
    const novos = (doBanco.arquivos ?? []).filter(f => !idsLidos.has(f.id));
    if (novos.length) casos[id] = acrescentar(atual, novos);
  }
  return casos;
}
export function paulistaReference(applicable: boolean) { return applicable ? 1874.36 : null; }
