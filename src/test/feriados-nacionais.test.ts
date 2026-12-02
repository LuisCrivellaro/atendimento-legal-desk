// Os feriados nacionais calculados no projeto precisam ser exatamente os do date-holidays (tipo "public", Brasil).
// A agenda deixou de importar a biblioteca para não levar os feriados do mundo inteiro ao navegador; este teste é a
// garantia de que a regra continua a mesma e avisa se uma atualização da biblioteca mudar a lista.
import { describe, expect, it } from 'vitest';
import Holidays from 'date-holidays';
import { feriadoNacional, feriadosNacionais } from '@/lib/atendimento/feriados-nacionais';
import { feriadoNacional as feriadoDaAgenda, gerarHorarios } from '@/lib/atendimento/schedule-rules';

const br = new Holidays('BR');
const daBiblioteca = (ano: number) =>
  [...new Set(br.getHolidays(ano).filter(h => h.type === 'public').map(h => h.date.slice(0, 10)))].sort();

describe('feriados nacionais', () => {
  it('são os mesmos do date-holidays de 1990 a 2100', () => {
    for (let ano = 1990; ano <= 2100; ano++) expect([...feriadosNacionais(ano)].sort(), String(ano)).toEqual(daBiblioteca(ano));
  });

  it('respondem dia a dia como a regra anterior da agenda', () => {
    // Regra anterior: getHolidays(ano).some(public && data igual), com a lista do ano lida uma vez (a biblioteca leva
    // alguns milissegundos por chamada e o teste passava do tempo com a suíte inteira rodando).
    const porAno = new Map<number, Set<string>>();
    const anterior = (data: string) => {
      const ano = Number(data.slice(0, 4));
      if (!porAno.has(ano)) porAno.set(ano, new Set(br.getHolidays(ano).filter(h => h.type === 'public').map(h => h.date.slice(0, 10))));
      return porAno.get(ano)!.has(data);
    };
    const d = new Date(Date.UTC(2023, 0, 1));
    while (d.getUTCFullYear() <= 2031) {
      const data = d.toISOString().slice(0, 10);
      expect(feriadoNacional(data), data).toBe(anterior(data));
      d.setUTCDate(d.getUTCDate() + 1);
    }
  });

  it('cobrem os casos conhecidos e entradas inválidas', () => {
    expect(feriadoNacional('2026-04-03')).toBe(true); // Sexta-feira Santa
    expect(feriadoNacional('2026-11-20')).toBe(true); // Consciência Negra
    expect(feriadoNacional('2023-11-20')).toBe(false); // antes da Lei 14.759/2023
    expect(feriadoNacional('2026-02-17')).toBe(false); // Carnaval não é feriado nacional
    expect(feriadoNacional('')).toBe(false);
    expect(feriadoNacional('data inválida')).toBe(false);
    expect(feriadoDaAgenda).toBe(feriadoNacional);
  });

  it('a agenda nunca oferece horário em feriado nacional', () => {
    // Quinta, 19/11/2026: o dia seguinte (sexta, Consciência Negra) não pode aparecer para cliente cadastrado.
    const slots = gerarHorarios([], new Date('2026-11-19T12:00:00-03:00'), 'cadastrado', 3, 14);
    expect(slots.length).toBe(3);
    expect(slots.some(s => s.startsWith('2026-11-20'))).toBe(false);
  });
});
