import { PIPELINE } from '@/lib/mock-data';

/**
 * Etapas do caso (PIPELINE, de 0 a 9) e o evento que leva a cada uma (A14, 08/12/2026). A etapa gravada é a que está em
 * andamento: "Produção" quer dizer que a minuta está sendo feita. O caso só avança, nunca volta, e cada avanço acontece
 * no evento que o comprova. Antes, as etapas 3, 5, 6, 8 e 9 nunca eram gravadas, e a confirmação do protocolo gravava 7.
 *
 * O banco confere os avanços (docs/sql/A14_A15_aprovacoes_e_etapas.sql): 3 exige checklist aprovado; 4 e 5, também a
 * minuta; 6 e 7, a auditoria humana validada depois da minuta aprovada; 8 e 9, a confirmação da sênior.
 */
export const ETAPA = {
  atendimentoInicial: 0,
  contratoAssinado: 1,
  coleta: 2,
  producao: 3,
  auditoriaIA: 4,
  auditoriaHumana: 5,
  autuacao: 6,
  protocolo: 7,
  cadastroProjuris: 8,
  andamentos: 9,
} as const;

export type EventoEtapa =
  /** Trato feito no Atendimento: o contrato vai para assinatura. */
  | 'trato-feito'
  /** Contrato assinado: começa a coleta dos documentos. */
  | 'contrato-assinado'
  /** Checklist aprovado pelo advogado: começa a minuta. */
  | 'checklist-aprovado'
  /** Minuta aprovada e enviada à auditoria. */
  | 'enviado-auditoria'
  /** Auditoria por IA concluída: falta a validação humana. */
  | 'auditoria-ia'
  /** Auditoria humana validada: o caso vai para a autuação no tribunal. */
  | 'auditoria-validada'
  /** CNJ, recibo e data do protocolo externo salvos: falta a confirmação da sênior. */
  | 'protocolo-registrado'
  /** Confirmação da sênior: falta o cadastro do processo no ProJuris. */
  | 'protocolo-confirmado'
  /** O processo já está no ProJuris: o caso passa a acompanhar os andamentos. */
  | 'processo-no-projuris';

const DESTINO: Record<EventoEtapa, number> = {
  'trato-feito': ETAPA.contratoAssinado,
  'contrato-assinado': ETAPA.coleta,
  'checklist-aprovado': ETAPA.producao,
  'enviado-auditoria': ETAPA.auditoriaIA,
  'auditoria-ia': ETAPA.auditoriaHumana,
  'auditoria-validada': ETAPA.autuacao,
  'protocolo-registrado': ETAPA.protocolo,
  'protocolo-confirmado': ETAPA.cadastroProjuris,
  'processo-no-projuris': ETAPA.andamentos,
};

/** Evento que só vale depois de outro: dados do protocolo salvos antes da auditoria validada não avançam o caso. */
const EXIGE: Partial<Record<EventoEtapa, number>> = {
  'protocolo-registrado': ETAPA.autuacao,
  'processo-no-projuris': ETAPA.cadastroProjuris,
};

/** Etapa gravada como número válido (0 a 9). */
export function etapaValida(etapa: unknown) {
  const n = typeof etapa === 'number' && Number.isFinite(etapa) ? Math.trunc(etapa) : 0;
  return Math.min(Math.max(n, 0), PIPELINE.length - 1);
}

/** Etapa depois do evento: nunca volta, e o evento que depende de outro não avança antes dele. */
export function etapaDepois(atual: unknown, evento: EventoEtapa) {
  const agora = etapaValida(atual);
  const exige = EXIGE[evento];
  if (exige !== undefined && agora < exige) return agora;
  return Math.max(agora, DESTINO[evento]);
}
