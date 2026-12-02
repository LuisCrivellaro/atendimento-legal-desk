/**
 * Feriados nacionais brasileiros: exatamente os dias do tipo "public" que o date-holidays dá para o Brasil (sem
 * estados nem municípios). Calculado aqui porque o date-holidays traz os feriados do mundo inteiro e, importado na
 * agenda, colocava 1,4 MB em todas as telas do sistema. A regra não mudou: `feriados-nacionais.test.ts` compara ano
 * a ano com o próprio date-holidays e falha se a biblioteca passar a dar outra lista.
 */

/** Domingo de Páscoa (calendário gregoriano, algoritmo de Meeus/Jones/Butcher), como `[mês 1–12, dia]`. */
function pascoa(ano: number): [number, number] {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return [Math.floor(n / 31), (n % 31) + 1];
}

function dia(ano: number, mes: number, diaDoMes: number) {
  const d = new Date(Date.UTC(2000, 0, 1));
  d.setUTCFullYear(ano, mes - 1, diaDoMes);
  return d;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** 1º de janeiro, Tiradentes, Trabalho, Independência, Aparecida, Finados, República e Natal. */
const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'];
/** Consciência Negra: feriado nacional a partir da Lei 14.759, de 21/12/2023 (o date-holidays usa a mesma data). */
const CONSCIENCIA_NEGRA_DESDE = '2023-12-21';

const cache = new Map<number, ReadonlySet<string>>();

/** Datas `AAAA-MM-DD` dos feriados nacionais do ano (mesma lista do date-holidays, tipo "public"). */
export function feriadosNacionais(ano: number): ReadonlySet<string> {
  if (!Number.isInteger(ano) || ano < 1000 || ano > 9999) return new Set();
  const salvo = cache.get(ano);
  if (salvo) return salvo;
  const datas = new Set(FIXOS.map(md => `${ano}-${md}`));
  if (`${ano}-11-20` >= CONSCIENCIA_NEGRA_DESDE) datas.add(`${ano}-11-20`);
  const [mes, diaPascoa] = pascoa(ano);
  datas.add(iso(dia(ano, mes, diaPascoa - 2))); // Sexta-feira Santa
  if (ano % 2 === 0) {
    // Dias de eleição: 1º domingo de outubro e o domingo anterior a 1º de novembro.
    const outubro = dia(ano, 10, 1);
    datas.add(iso(dia(ano, 10, 1 + ((7 - outubro.getUTCDay()) % 7))));
    const novembro = dia(ano, 11, 1);
    datas.add(iso(dia(ano, 11, 1 - (novembro.getUTCDay() || 7))));
  }
  cache.set(ano, datas);
  return datas;
}

/** `data` no formato `AAAA-MM-DD`. */
export function feriadoNacional(data: string) {
  return feriadosNacionais(Number(data.slice(0, 4))).has(data);
}
