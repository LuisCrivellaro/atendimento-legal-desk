// Rastreio de cada mensagem do cliente (15/12/2026, registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md).
//
// Um registro por etapa, sempre com o mesmo nome de evento (`anne_rastreio`) e a mesma chave da mensagem, para responder
// "por que esta mensagem não foi respondida?" filtrando os logs do servidor por uma chave só:
// recebida → gravada → decisao (o que a Anne decidiu e por quê) → envio (aceito, recusado ou incerto).
// Nunca leva texto, nome, telefone, CPF nem credencial: só a chave final do id do WhatsApp (o id inteiro traz o número
// do contato) e o id interno da conversa.

export type EtapaRastreio = 'recebida' | 'recusada' | 'ignorada' | 'gravada' | 'decisao' | 'envio' | 'resgatada' | 'sem_resposta';

export interface Rastreio {
  etapa: EtapaRastreio;
  /** Resultado ou motivo em uma palavra-chave (ex.: 'banco_indisponivel', 'equipe_atendendo'). */
  motivo: string;
  mensagem?: string | undefined;
  conversa?: string | undefined;
  origem?: string | undefined;
  /** Números e rótulos curtos (tentativa, tipo, status HTTP). Nunca conteúdo da conversa. */
  detalhe?: Record<string, string | number | boolean | null | undefined> | undefined;
}

/**
 * Chave da mensagem para os logs. `ultramsg:5511…:false_5511…@c.us_3EB0…` vira `3EB0…` (o id do WhatsApp e o id gravado
 * trazem o telefone do contato); um id sem esse formato fica só com os últimos caracteres.
 */
export function chaveMensagem(id: string | undefined): string {
  const bruto = (id ?? '').split(':').at(-1) ?? '';
  const chave = bruto.includes('@') ? bruto.split('_').at(-1) ?? '' : bruto;
  const limpa = chave.includes('@') ? '' : chave;
  return limpa.slice(-32);
}

/**
 * Turnos sem resposta que aparecem também em Configurações → Log de auditoria (os logs do servidor não são vistos no
 * painel). Ficam de fora os que já têm registro próprio (triagem, adiamento, falha, resposta retida) e os de rotina
 * (equipe atendendo, áudio, Anne pausada, webhook repetido). Sem telefone, nome nem texto do cliente.
 */
const MOTIVOS_AUDITADOS: Record<string, string> = {
  leitura_falhou: 'o banco não respondeu no começo do atendimento; a verificação de 5 min tenta de novo',
  leitura_falhou_antes_do_envio: 'o banco não respondeu na conferência antes do envio',
  contato_nao_liberado: 'contato sem liberação para o atendimento automático',
  contato_mudou: 'o contato mudou durante o atendimento',
  envio_barrado: 'envio barrado na conferência final (conversa assumida, pausada ou alterada)',
  funil_sem_proximo_passo: 'atendimento internacional sem próximo passo automático',
  mensagem_nao_encontrada: 'mensagem não encontrada na conversa',
  nao_pede_resposta: 'agradecimento, despedida ou confirmação que não pede resposta',
  saudacao_repetida: 'cumprimento repetido logo depois de uma resposta',
  estacionada_ia_pausada: 'inteligência artificial pausada; a mensagem volta para a fila quando ela voltar',
  terminou_sem_motivo_anotado: 'motivo não identificado; conferir a conversa',
};
export function resumoAuditoriaSemResposta(motivo: string | undefined): string | undefined {
  const texto = motivo ? MOTIVOS_AUDITADOS[motivo] : undefined;
  return texto ? `Mensagem sem resposta da Anne: ${texto}` : undefined;
}

/** Objeto gravado no log (separado para o teste conferir que nada sensível passa). */
export function registroRastreio(r: Rastreio) {
  return {
    ...(r.detalhe ? Object.fromEntries(Object.entries(r.detalhe).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 80) : v])) : {}),
    evento: 'anne_rastreio', etapa: r.etapa, motivo: r.motivo.slice(0, 80), mensagem: chaveMensagem(r.mensagem),
    ...(r.conversa ? { conversa: r.conversa } : {}), ...(r.origem ? { origem: r.origem.slice(0, 30) } : {}),
  };
}

export function rastrear(r: Rastreio): void {
  const linha = JSON.stringify(registroRastreio(r));
  if (r.etapa === 'recusada' || r.etapa === 'sem_resposta') console.warn(linha);
  else console.log(linha);
}
