import type { TipoCliente } from './intake-rules';
import { feriadoNacional, feriadosNacionais } from './feriados-nacionais';

export { feriadoNacional };

export const DURACAO_REUNIAO = 30;
/** Retorno de cliente da casa (D2, 25/11/2026): o transcript fala em 15–20 min; mantido em 30 até decisão da Dra. */
export const DURACAO_RETORNO = 30;
/** Dra. Carolina, 04/11/2026: nunca oferecer consulta em cima da hora — mínimo de 3 horas após o contato. */
export const ANTECEDENCIA_MINIMA_MS = 3 * 3600_000;
function partes(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return undefined;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]));
  return { data: `${p['year']}-${p['month']}-${p['day']}`, minutos: Number(p['hour']) * 60 + Number(p['minute']), segundos: Number(p['second']) };
}
/**
 * Dias de consulta por carteira (0 = domingo). Cliente novo: segunda a sexta, desde 10/12/2026 (pedido da Dra. Carolina:
 * "As sextas-feiras devem ser consideradas normalmente"); de 03/11 até então era segunda a quinta, e numa quinta à tarde
 * a Anne pulava a sexta livre e oferecia a segunda-feira. Cliente cadastrado: só sexta, das 13h30, sem mudança.
 */
export function diaDeConsulta(diaSemana: number, tipo: TipoCliente) {
  return tipo === 'cadastrado' ? diaSemana === 5 : diaSemana >= 1 && diaSemana <= 5;
}
/**
 * Inícios permitidos, em minutos do dia (pedido da Dra. Carolina, 15/12/2026): cliente novo às 11h00, às 11h30 e, de 30
 * em 30 minutos, das 13h30 às 17h30; nada começa entre 12h00 e 13h30. Antes era das 9h às 17h30, com pausa das 12h30 às
 * 13h30. Cliente cadastrado: 13h30 às 17h30, sem mudança. Consulta já marcada em outro horário continua valendo.
 */
export function inicioPermitido(minutos: number, tipo: TipoCliente) {
  if (minutos % 30 !== 0 || minutos > 17 * 60 + 30) return false;
  return minutos >= 13 * 60 + 30 || (tipo !== 'cadastrado' && minutos >= 11 * 60 && minutos < 12 * 60);
}
/** Resumo das regras da agenda dado ao modelo e às conferências de resposta (um texto só para todos). */
export const REGRAS_AGENDA_RESUMO = '30 minutos; novo segunda a sexta 11:00, 11:30 e 13:30–17:30; cadastrado sexta 13:30–17:30';
export const REGRAS_AGENDA_CONTEXTO = `${REGRAS_AGENDA_RESUMO}; sem feriados; sem CPF`;
/** Feriados nacionais brasileiros em `feriados-nacionais.ts`; bloqueios locais extras são datas YYYY-MM-DD. */
export function horarioPermitido(iso: string, tipo: TipoCliente, bloqueios: string[] = []) {
  const p = partes(iso);
  if (!p || bloqueios.includes(p.data) || feriadoNacional(p.data)) return false;
  const dia = new Date(`${p.data}T12:00:00Z`).getUTCDay();
  const diaValido = diaDeConsulta(dia, tipo);
  return diaValido && inicioPermitido(p.minutos, tipo) && p.segundos === 0;
}
/**
 * Horários livres em ordem cronológica, a partir do DIA SEGUINTE a `now` (o dia de `now` nunca entra). Quem precisa do
 * restante de hoje (a Anne, `selecionarOpcoesAna`) passa a véspera e filtra pela antecedência; os atalhos da equipe
 * ("/consulta" começa amanhã) usam assim de propósito.
 */
export function gerarHorarios(ocupados: { start: string; end: string }[], now: Date, tipo: TipoCliente, quantidade = 3, dias = 14, bloqueios: string[] = []) {
  const p = partes(now.toISOString());
  if (!p) return [];
  const day = new Date(`${p.data}T12:00:00Z`);
  const slots: string[] = [];
  for (let i = 0; i < dias && slots.length < quantidade; i++) {
    day.setUTCDate(day.getUTCDate() + 1);
    const weekday = day.getUTCDay();
    if (!diaDeConsulta(weekday, tipo)) continue;
    const data = day.toISOString().slice(0, 10);
    if (feriadosNacionais(day.getUTCFullYear()).has(data) || bloqueios.includes(data)) continue;
    for (let minutes = 0; minutes < 1440 && slots.length < quantidade; minutes += 30) {
      if (!inicioPermitido(minutes, tipo)) continue;
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      const s = Date.parse(`${data}T${time}:00-03:00`), e = s + DURACAO_REUNIAO * 60000;
      if (s >= now.getTime() + ANTECEDENCIA_MINIMA_MS && ocupados.every(b => Number.isFinite(Date.parse(b.start)) && Number.isFinite(Date.parse(b.end)) && !(s < Date.parse(b.end) && e > Date.parse(b.start)))) slots.push(new Date(s).toISOString());
    }
  }
  return slots;
}