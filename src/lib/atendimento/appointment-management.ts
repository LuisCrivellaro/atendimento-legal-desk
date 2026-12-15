import type { ReservaCalendar } from './calendar-booking';

export type AlteracaoConsulta = 'cancelar' | 'remarcar';
/**
 * Resposta que é inteira um "sim" à pergunta "Quer mesmo cancelar a sua consulta?" (15/12/2026: "Sim, pode cancelar"
 * recebia a mesma pergunta de novo). Qualquer palavra fora da lista ("sim, mas…", "não") tira da confirmação.
 */
const SIM_CANCELAR=new Set(['sim','pode','cancelar','cancela','cancele','desmarcar','confirmo','autorizo','quero','por','favor','mesmo','isso','a','minha','consulta','claro','ok','obrigado','obrigada']);
const AFIRMA_CANCELAR=/\b(?:sim|pode|cancelar|cancela|cancele|desmarcar|confirmo|autorizo)\b/;
const simAoCancelamento=(t:string)=>{const p=t.replace(/[,;.!]+/g,' ').split(/\s+/).filter(Boolean);return p.length>0&&p.every(x=>SIM_CANCELAR.has(x))&&AFIRMA_CANCELAR.test(t);};
/** Ana exige um segundo turno de confirmação; a autorização manual da equipe permanece independente. */
export function decidirCancelamentoAna(texto:string,pendente=false) {
  const t=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  if(pendente&&/^(?:nao\b|deixa\b|vou manter\b)|\b(?:vou manter|deixa como esta|nao quero cancelar)\b/.test(t))return 'manter' as const;
  if(/\b(?:remarcar|reagendar|remarca|remarque)\b/.test(t)&&! /\bnao\b/.test(t))return 'remarcar' as const;
  if(/\b(?:nao quero cancelar|nao cancele|nao cancela|talvez)\b|\?/.test(t))return undefined;
  if(pendente&&simAoCancelamento(t))return 'confirmar' as const;
  if(/\b(?:cancelar|cancele|cancela|desmarcar|cancelamento)\b|nao vou poder ir/.test(t))return 'pedir' as const;
  return undefined;
}
/** Autorizações vêm do texto atual, não da classificação livre do modelo. */
export function decidirAlteracaoConsulta(texto:string,existente:boolean,pendente?:AlteracaoConsulta):AlteracaoConsulta|'perguntar'|undefined {
  if(!existente)return undefined;
  const t=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  if(/\bnao\b|\bnão\b|\b(?:talvez|pensar|manter)\b/.test(t))return undefined;
  const cancelar=/\b(?:cancelar|cancele|cancela|cancelamento)\b/.test(t);
  const remarcar=/\b(?:remarcar|remarque|remarca|reagendar|reagendamento|remarcacao)\b/.test(t);
  // 10/12/2026: ter consulta marcada não decide a intenção. Pergunta ("?", "posso", "como") ou "agendar" sem palavra
  // de alteração não é pedido de remarcar ou cancelar (caso "Posso tirar uma dúvida ??"); a leitura do turno fica com
  // intencao-consulta-agendada.ts.
  if(cancelar&&remarcar)return 'perguntar';
  if((cancelar||remarcar)&&/\?|\b(?:como|posso|possivel|poderia|funciona)\b/.test(t))return 'perguntar';
  if(cancelar)return 'cancelar';
  if(remarcar)return 'remarcar';
  if(pendente&&/^(?:sim|confirmo|autorizo|pode sim)[.!]*$/.test(t))return pendente;
  return undefined;
}

/** Operação de agenda travada há mais de 15 minutos (ou sem registro de início) não bloqueia novas ações. */
export function operacaoExpirada(op?:{desde?:string},now=Date.now()){return !op||!op.desde||Date.parse(op.desde)<=now-15*60000;}

export function reservaDoAtendimento(event:{id?:string;status?:string;start?:{dateTime?:string};end?:{dateTime?:string};extendedProperties?:{private?:{conversa?:string}}},conversaId:string,reserva:ReservaCalendar) {
  return event.id===reserva.id&&event.extendedProperties?.private?.conversa===conversaId&&Date.parse(event.start?.dateTime??'')===Date.parse(reserva.inicio)&&Date.parse(event.end?.dateTime??'')===Date.parse(reserva.fim);
}