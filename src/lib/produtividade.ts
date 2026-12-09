import { PIPELINE } from '@/lib/mock-data';

/**
 * Produtividade e gargalos no Painel (A45, 09/12/2026). Antes, o Painel só tinha "Casos por etapa".
 *
 * As definições abaixo são uma proposta para a Dra. aprovar; os números vêm só de dados gravados pelo sistema:
 * - Gargalo: casos em cada etapa e há quantos dias estão nela, contados de `etapaDesde` (gravado a cada avanço desde
 *   09/12/2026). Caso que não avançou depois disso aparece como "sem data de entrada". Parado = mais de 7 dias na etapa.
 * - Produtividade (últimos 30 dias, por pessoa): aprovações jurídicas com quem aprovou (`legal_approvals.approved_by`),
 *   mensagens enviadas pela equipe na conversa (autor da mensagem, sem a Anne nem envios automáticos) e devoluções e
 *   pedidos de documentos da auditoria (A16). São contagens, não avaliação de desempenho.
 */

export const LIMITE_PARADO_DIAS = 7;
export const JANELA_PRODUTIVIDADE_DIAS = 30;
const DIA_MS = 86_400_000;

/** Etapas que entram no quadro de gargalos: do contrato assinado ao cadastro no ProJuris (sem a entrada e o fim). */
export const ETAPAS_GARGALO = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export interface CasoGargalo {
  pipeline: number;
  etapaDesde?: string | undefined;
}

export interface LinhaGargalo {
  etapa: number;
  rotulo: string;
  casos: number;
  /** Casos sem data de entrada na etapa (não avançaram desde que a data passou a ser gravada). */
  semData: number;
  maisAntigoDias?: number | undefined;
  parados: number;
}

export function diasDesde(iso: string, agora: Date) {
  return Math.max(0, Math.floor((agora.getTime() - Date.parse(iso)) / DIA_MS));
}

const dataValida = (iso: string | undefined): iso is string => !!iso && Number.isFinite(Date.parse(iso));

export function gargalos(casos: CasoGargalo[], agora = new Date()): LinhaGargalo[] {
  return ETAPAS_GARGALO.map((etapa) => {
    const naEtapa = casos.filter((c) => c.pipeline === etapa);
    const dias = naEtapa.filter((c) => dataValida(c.etapaDesde)).map((c) => diasDesde(c.etapaDesde as string, agora));
    return {
      etapa,
      rotulo: PIPELINE[etapa] ?? `Etapa ${etapa + 1}`,
      casos: naEtapa.length,
      semData: naEtapa.length - dias.length,
      maisAntigoDias: dias.length ? Math.max(...dias) : undefined,
      parados: dias.filter((d) => d > LIMITE_PARADO_DIAS).length,
    };
  });
}

export interface LinhaProdutividade {
  pessoa: string;
  checklist: number;
  minuta: number;
  auditoria: number;
  protocolo: number;
  mensagens: number;
  devolucoes: number;
}

export interface EntradaProdutividade {
  aprovacoes: { pessoa: string; kind: string; em: string }[];
  mensagens: { de: string; autor?: string | undefined; dataHora?: string | undefined }[];
  revisoes: { porNome: string; acao: string; em: string }[];
}

/** Nome da pessoa no autor da mensagem: "Fernando · checklist oficial" conta para "Fernando". */
export function pessoaDoAutor(autor: string) {
  return autor.split(' · ')[0]?.trim() ?? '';
}

const AUTORES_SEM_PESSOA = new Set(['ana', 'anne', 'ia', 'regra', 'equipe', 'sistema']);

/**
 * Envio que não foi de uma pessoa da equipe: a Anne ("Ana · assistente virtual", "ANA"), as regras automáticas
 * ("regra") e mensagens importadas do celular ("Equipe · importado do WhatsApp"), que não dizem quem escreveu.
 */
export function autorAutomatico(autor: string) {
  if (/assistente virtual|autom[aá]tic|importado do whatsapp/i.test(autor)) return true;
  return AUTORES_SEM_PESSOA.has(pessoaDoAutor(autor).toLowerCase());
}

export function produtividade(e: EntradaProdutividade, agora = new Date()): LinhaProdutividade[] {
  const desde = agora.getTime() - JANELA_PRODUTIVIDADE_DIAS * DIA_MS;
  const naJanela = (iso: string | undefined) => dataValida(iso) && Date.parse(iso) >= desde && Date.parse(iso) <= agora.getTime();
  const linhas = new Map<string, LinhaProdutividade>();
  const linha = (pessoa: string) => {
    const nome = pessoa.trim();
    let l = linhas.get(nome);
    if (!l) linhas.set(nome, (l = { pessoa: nome, checklist: 0, minuta: 0, auditoria: 0, protocolo: 0, mensagens: 0, devolucoes: 0 }));
    return l;
  };
  for (const a of e.aprovacoes) {
    if (!a.pessoa.trim() || !naJanela(a.em)) continue;
    const l = linha(a.pessoa);
    if (a.kind === 'checklist') l.checklist++;
    else if (a.kind === 'draft') l.minuta++;
    else if (a.kind === 'audit') l.auditoria++;
    else if (a.kind === 'protocol') l.protocolo++;
  }
  for (const m of e.mensagens) {
    if (m.de !== 'escritorio' || !m.autor?.trim() || autorAutomatico(m.autor) || !naJanela(m.dataHora)) continue;
    linha(pessoaDoAutor(m.autor)).mensagens++;
  }
  for (const r of e.revisoes) {
    if ((r.acao !== 'devolvida' && r.acao !== 'documentos') || !r.porNome.trim() || !naJanela(r.em)) continue;
    linha(r.porNome).devolucoes++;
  }
  const total = (l: LinhaProdutividade) => l.checklist + l.minuta + l.auditoria + l.protocolo + l.mensagens + l.devolucoes;
  return [...linhas.values()].sort((a, b) => total(b) - total(a) || a.pessoa.localeCompare(b.pessoa, 'pt-BR'));
}
