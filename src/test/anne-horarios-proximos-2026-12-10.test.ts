import { describe, it, expect } from 'vitest';
import {
  selecionarOpcoesAna,
  selecionarOpcoesAmpliadasAna,
  pedidoHorarioMaisProximoAna,
  pedidoOutroDiaAna,
  pedidoOutrasOpcoesAna,
  ofertaSemPularDiaAna,
  dataAgenda,
  TEXTO_HORARIOS_MAIS_PROXIMOS_ANA,
} from '@/lib/atendimento/ana-scheduling';
import { horarioPermitido, REGRAS_AGENDA_RESUMO, REGRAS_AGENDA_CONTEXTO, ANTECEDENCIA_MINIMA_MS } from '@/lib/atendimento/schedule-rules';
import type { TipoCliente } from '@/lib/atendimento/intake-rules';
import { leituraParaCopia, ocupadosDaCopia } from '@/lib/atendimento/copia-agenda';

/**
 * Horários mais próximos da Anne (pedido da Dra. Carolina, 10/12/2026). Caso real: numa quinta com horários livres hoje e
 * na sexta, a Anne ofereceu só a segunda. Relógio fixo em horário de Brasília (-03:00). 10/12/2026 é quinta-feira.
 * Desde 11/12/2026 a oferta é exatamente os 3 primeiros horários livres, em ordem (sem par manhã/tarde nem um horário por
 * dia); as expectativas abaixo seguem essa regra.
 * Desde 15/12/2026 (Dra. Carolina) o cliente novo começa às 11h00, às 11h30 e, de 30 em 30 min, das 13h30 às 17h30.
 */
type Ocupado = { start: string; end: string };
const brt = (s: string) => new Date(`${s}-03:00`);
const iso = (s: string) => brt(s).toISOString();
const MEIA_HORA = 1800000;
/** Inícios do cliente novo (15/12/2026), escritos aqui à parte do código, para a conta abaixo não depender só da regra testada. */
const INICIOS_NOVO = ['11:00', '11:30', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30'];
const horaBrasilia = (t: number) => new Date(t - 3 * 3600000).toISOString().slice(11, 16);

/**
 * Conta independente dos horários livres, meia hora a meia hora, a partir de agora + antecedência mínima. Para no 1º
 * horário do 3º dia com horário livre (basta para conferir uma oferta de 3 horários).
 */
function livres(busy: Ocupado[], now: Date, tipo: TipoCliente = 'novo', dias = 25) {
  const out: string[] = [];
  const datas = new Set<string>();
  const inicio = Math.ceil((now.getTime() + ANTECEDENCIA_MINIMA_MS) / MEIA_HORA) * MEIA_HORA;
  for (let t = inicio; t < now.getTime() + dias * 86400000 && datas.size < 3; t += MEIA_HORA) {
    if (!INICIOS_NOVO.includes(horaBrasilia(t))) continue;
    const s = new Date(t).toISOString();
    if (horarioPermitido(s, tipo) && busy.every(b => !(t < Date.parse(b.end) && t + MEIA_HORA > Date.parse(b.start)))) { out.push(s); datas.add(dataAgenda(s)); }
  }
  return out;
}
const oferta = (busy: Ocupado[], agora: string, tipo: TipoCliente = 'novo', texto = '', anteriores: string[] = [], evitar = false) =>
  selecionarOpcoesAna(busy, brt(agora), tipo, texto, anteriores, evitar).slots;
const diaInteiro = (data: string): Ocupado => ({ start: iso(`${data}T00:00:00`), end: iso(`${data}T23:59:00`) });

describe('ordem da oferta: hoje, amanhã, próximo dia com horário (10/12/2026)', () => {
  it('mesmo dia de manhã: os 3 primeiros horários de hoje (sem guardar o fim da tarde)', () => {
    expect(oferta([], '2026-12-10T06:00:00')).toEqual([iso('2026-12-10T11:00:00'), iso('2026-12-10T11:30:00'), iso('2026-12-10T13:30:00')]);
  });
  it('mesmo dia à tarde: o restante de hoje, em ordem', () => {
    expect(oferta([], '2026-12-10T11:00:00')).toEqual([iso('2026-12-10T14:00:00'), iso('2026-12-10T14:30:00'), iso('2026-12-10T15:00:00')]);
  });
  it('perto do fim do expediente: o último horário de hoje e os primeiros da sexta', () => {
    expect(oferta([], '2026-12-10T14:30:00')).toEqual([iso('2026-12-10T17:30:00'), iso('2026-12-11T11:00:00'), iso('2026-12-11T11:30:00')]);
  });
  it('caso da Dra.: quinta depois das 14h30 oferece a sexta, nunca a segunda', () => {
    const r = oferta([], '2026-12-10T15:00:00');
    expect(r).toEqual([iso('2026-12-11T11:00:00'), iso('2026-12-11T11:30:00'), iso('2026-12-11T13:30:00')]);
    expect(r.some(s => dataAgenda(s) === '2026-12-14')).toBe(false);
  });
  it('dia seguinte: segunda depois do expediente oferece a terça', () => {
    expect(oferta([], '2026-12-14T16:00:00').map(dataAgenda)).toEqual(['2026-12-15', '2026-12-15', '2026-12-15']);
  });
  it('sexta depois do expediente, sábado e domingo: segunda', () => {
    for (const agora of ['2026-12-11T15:00:00', '2026-12-12T10:00:00', '2026-12-13T20:00:00']) {
      expect(oferta([], agora)).toEqual([iso('2026-12-14T11:00:00'), iso('2026-12-14T11:30:00'), iso('2026-12-14T13:30:00')]);
    }
  });
  it('véspera de feriado: quinta 24/12 à tarde pula o Natal (sexta) e oferece a segunda 28/12', () => {
    expect(oferta([], '2026-12-24T15:00:00')).toEqual([iso('2026-12-28T11:00:00'), iso('2026-12-28T11:30:00'), iso('2026-12-28T13:30:00')]);
    expect(oferta([], '2026-12-24T08:00:00')).toEqual([iso('2026-12-24T11:00:00'), iso('2026-12-24T11:30:00'), iso('2026-12-24T13:30:00')]);
  });
  it('véspera de Ano-Novo: quinta 31/12 à tarde vai para a segunda 04/01/2027', () => {
    expect(oferta([], '2026-12-31T15:00:00').map(dataAgenda)).toEqual(['2027-01-04', '2027-01-04', '2027-01-04']);
  });
});

describe('sexta livre nunca é pulada', () => {
  it('quinta toda ocupada: a sexta vem primeiro', () => {
    expect(oferta([diaInteiro('2026-12-10')], '2026-12-10T08:00:00').map(dataAgenda)).toEqual(['2026-12-11', '2026-12-11', '2026-12-11']);
  });
  it('sexta só com a tarde livre: a tarde da sexta vem antes da segunda', () => {
    const busy = [{ start: iso('2026-12-11T09:00:00'), end: iso('2026-12-11T12:30:00') }];
    expect(oferta(busy, '2026-12-10T15:00:00')).toEqual([iso('2026-12-11T13:30:00'), iso('2026-12-11T14:00:00'), iso('2026-12-11T14:30:00')]);
  });
  it('sexta com um único horário livre: esse horário e depois a segunda', () => {
    const busy = [{ start: iso('2026-12-11T09:00:00'), end: iso('2026-12-11T16:00:00') }, { start: iso('2026-12-11T16:30:00'), end: iso('2026-12-11T18:00:00') }];
    expect(oferta(busy, '2026-12-10T15:00:00')).toEqual([iso('2026-12-11T16:00:00'), iso('2026-12-14T11:00:00'), iso('2026-12-14T11:30:00')]);
  });
  it('hoje e sexta ocupados: segunda (sem inventar horário)', () => {
    expect(oferta([diaInteiro('2026-12-10'), diaInteiro('2026-12-11')], '2026-12-10T08:00:00').map(dataAgenda)).toEqual(['2026-12-14', '2026-12-14', '2026-12-14']);
  });
  it('cliente cadastrado continua só na sexta à tarde', () => {
    const r = oferta([], '2026-12-10T08:00:00', 'cadastrado');
    expect(r).toEqual([iso('2026-12-11T13:30:00'), iso('2026-12-11T14:00:00'), iso('2026-12-11T14:30:00')]);
  });
});

describe('trava da ordem em qualquer hora da semana', () => {
  // Varre os dias de meia em meia hora, das 05h30 às 15h (quando agora + 3 h cruza o expediente e a oferta muda) e mais
  // um horário à noite, com agendas diferentes, e confere contra uma conta independente: o 1º horário oferecido é o
  // primeiro livre e nenhum dia com horário é pulado.
  const momentos = (datas: string[]) => datas.flatMap(d => [
    ...Array.from({ length: 20 }, (_, i) => new Date(brt(`${d}T05:30:00`).getTime() + i * MEIA_HORA)),
    brt(`${d}T21:00:00`),
  ]);
  const semana = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
  const feriados = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-03'];
  const agendas: [string, Ocupado[], string[]][] = [
    ['vazia', [], [...semana, ...feriados]],
    ['sexta de manhã ocupada', [{ start: iso('2026-12-11T09:00:00'), end: iso('2026-12-11T12:30:00') }], ['2026-12-09', '2026-12-10', '2026-12-11']],
    ['quintas ocupadas', [diaInteiro('2026-12-10'), diaInteiro('2026-12-24'), diaInteiro('2026-12-31')], ['2026-12-09', '2026-12-10', '2026-12-24', '2026-12-31']],
    ['salteada', [
      { start: iso('2026-12-08T09:00:00'), end: iso('2026-12-08T15:00:00') },
      { start: iso('2026-12-10T13:30:00'), end: iso('2026-12-10T17:00:00') },
      { start: iso('2026-12-11T14:00:00'), end: iso('2026-12-11T18:00:00') },
      { start: iso('2026-12-28T09:00:00'), end: iso('2026-12-28T11:30:00') },
    ], ['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11', '2026-12-24']],
  ];
  for (const [nome, busy, datas] of agendas) {
    it(`agenda ${nome}`, () => {
      const lista = momentos(datas);
      for (const now of lista) {
        const r = selecionarOpcoesAna(busy, now, 'novo').slots;
        const l = livres(busy, now);
        // Exatamente os 3 primeiros livres da conta independente (11/12/2026).
        expect(r, now.toISOString()).toEqual(l.slice(0, 3));
        expect(ofertaSemPularDiaAna(r, l), now.toISOString()).toBe(true);
        expect(r.every(s => Date.parse(s) >= now.getTime() + ANTECEDENCIA_MINIMA_MS), now.toISOString()).toBe(true);
      }
      expect(lista).toHaveLength(datas.length * 21);
    }, 60000);
  }
});

describe('trava ofertaSemPularDiaAna', () => {
  const disp = [iso('2026-12-10T14:00:00'), iso('2026-12-10T17:30:00'), iso('2026-12-11T11:00:00'), iso('2026-12-14T11:00:00')];
  it('aceita o restante de hoje + o dia seguinte', () => {
    expect(ofertaSemPularDiaAna([disp[0]!, disp[2]!], disp)).toBe(true);
    expect(ofertaSemPularDiaAna([disp[0]!, disp[1]!], disp)).toBe(true);
  });
  it('recusa pular hoje, pular a sexta, horário fora da lista e oferta vazia com horário livre', () => {
    expect(ofertaSemPularDiaAna([disp[2]!, disp[3]!], disp)).toBe(false);
    expect(ofertaSemPularDiaAna([disp[0]!, disp[3]!], disp)).toBe(false);
    expect(ofertaSemPularDiaAna([disp[1]!, disp[2]!], disp)).toBe(false);
    expect(ofertaSemPularDiaAna([disp[0]!, iso('2026-12-10T15:00:00')], disp)).toBe(false);
    expect(ofertaSemPularDiaAna([], disp)).toBe(false);
    expect(ofertaSemPularDiaAna([], [])).toBe(true);
  });
});

describe('pedido de horário mais próximo relê a agenda e não tira nada', () => {
  it.each([
    'Tem algo mais cedo?', 'tem algo mais próximo?', 'Nada antes de segunda?', 'não tem nada antes?', 'Tem hoje?', 'Hoje tem?',
    'Só tem segunda?', 'o quanto antes', 'Teria horário ainda essa semana?', 'Qual o primeiro horário livre?', 'consegue algo mais pra perto?',
    'Boa tarde! Tem vaga mais rápido?',
  ])('reconhece: %s', texto => {
    expect(pedidoHorarioMaisProximoAna(texto)).toBe(true);
    expect(pedidoOutrasOpcoesAna(texto)).toBe(true);
  });
  it.each([
    'Tem como enviar o documento hoje?', 'Bom dia! Tem como enviar o documento hoje?', 'pode ser hoje', 'hoje não posso', 'tem hoje às 16h?',
    'Mais pra frente', 'preciso resolver isso o mais rápido possível', 'Quero marcar uma consulta', 'Pode ser às 9h', 'Sim', 'boa tarde',
  ])('não confunde: %s', texto => {
    expect(pedidoHorarioMaisProximoAna(texto)).toBe(false);
  });
  it('"mais cedo" não vira "só manhã": o restante de hoje continua primeiro', () => {
    const primeira = oferta([], '2026-12-10T11:00:00');
    expect(oferta([], '2026-12-10T11:00:00', 'novo', 'Tem algo mais cedo?', primeira, true)).toEqual(primeira);
  });
  it('depois de uma oferta da segunda, "nada antes de segunda?" traz a sexta livre', () => {
    const segunda = [iso('2026-12-14T11:00:00'), iso('2026-12-14T17:30:00')];
    const r = oferta([], '2026-12-10T15:00:00', 'novo', 'Nada antes de segunda?', segunda, true);
    expect(r.map(dataAgenda)).toEqual(['2026-12-11', '2026-12-11', '2026-12-11']);
  });
  it('a janela ampliada mantém a mesma ordem', () => {
    const r = selecionarOpcoesAmpliadasAna([], brt('2026-12-10T15:00:00'), 'novo', 'tem algo mais próximo?', [], true);
    expect(r.slots).toEqual([iso('2026-12-11T11:00:00'), iso('2026-12-11T11:30:00'), iso('2026-12-11T13:30:00')]);
    expect(r.diasUteis).toBe(15);
  });
  it('linha de abertura fixa da lista', () => {
    expect(TEXTO_HORARIOS_MAIS_PROXIMOS_ANA).toBe('Estes são os horários livres mais próximos na agenda:');
  });
});

describe('recusa e outro dia', () => {
  it('"nenhum desses" tira só os horários oferecidos: hoje continua primeiro', () => {
    const primeira = oferta([], '2026-12-10T08:00:00');
    expect(primeira).toEqual([iso('2026-12-10T11:00:00'), iso('2026-12-10T11:30:00'), iso('2026-12-10T13:30:00')]);
    const r = oferta([], '2026-12-10T08:00:00', 'novo', 'Nenhum desses horários funciona', primeira, true);
    // Nada começa entre 12h00 e 13h30: depois das 11h30 vem 13h30 (já oferecido), e o próximo livre de hoje é 14h.
    expect(r).toEqual([iso('2026-12-10T14:00:00'), iso('2026-12-10T14:30:00'), iso('2026-12-10T15:00:00')]);
  });
  it('"outro dia" tira os dias oferecidos e segue para o próximo dia com horário (sexta)', () => {
    const primeira = oferta([], '2026-12-10T08:00:00');
    expect(oferta([], '2026-12-10T08:00:00', 'novo', 'Prefiro outro dia', primeira, true).map(dataAgenda)).toEqual(['2026-12-11', '2026-12-11', '2026-12-11']);
  });
  it('"outro dia" sem outro dia livre fica com os horários ainda não oferecidos', () => {
    const busy = [{ start: iso('2026-12-11T00:00:00'), end: iso('2027-02-28T00:00:00') }];
    const primeira = oferta(busy, '2026-12-10T08:00:00');
    const r = oferta(busy, '2026-12-10T08:00:00', 'novo', 'tem outra data?', primeira, true);
    expect(r).toHaveLength(3);
    expect(r.every(s => dataAgenda(s) === '2026-12-10' && !primeira.includes(s))).toBe(true);
  });
  it.each(['Prefiro outro dia', 'Tem outra data?', 'nenhum desses dias', 'esses dias não dão', 'dias diferentes'])('outro dia: %s', texto => {
    expect(pedidoOutroDiaAna(texto)).toBe(true);
  });
  it.each(['tem outro horário?', 'Nenhum desses horários funciona', 'pode ser amanhã', 'Sexta é bom'])('não é outro dia: %s', texto => {
    expect(pedidoOutroDiaAna(texto)).toBe(false);
  });
});

describe('cópia da agenda e leitura que falha', () => {
  const agora = brt('2026-12-10T15:00:00');
  const fim = agora.getTime() + 100 * 86400000; // cobre a maior janela da oferta (45 dias úteis)
  const periodos = [{ inicioMs: Date.parse(iso('2026-12-11T09:00:00')), fimMs: Date.parse(iso('2026-12-11T11:30:00')) }];
  it('cópia recente: a ordem vale do mesmo jeito e nada é oferecido além do que a cópia cobre', () => {
    const copia = { versao: 1 as const, compromissos: leituraParaCopia(new Date(agora.getTime() - 5 * 60000), Date.parse(iso('2026-12-14T00:00:00')), periodos) };
    const ocupados = ocupadosDaCopia(copia, agora, agora.getTime(), fim);
    expect(ocupados).toBeDefined();
    const r = selecionarOpcoesAna(ocupados!.periodos, agora, 'novo').slots;
    expect(r[0]).toBe(iso('2026-12-11T11:30:00'));
    expect(r.every(s => dataAgenda(s) === '2026-12-11')).toBe(true);
  });
  it('cópia velha (mais de 15 minutos) não serve: sem ocupados, quem chama não oferece nada', () => {
    const copia = { versao: 1 as const, compromissos: leituraParaCopia(new Date(agora.getTime() - 20 * 60000), fim, periodos) };
    expect(ocupadosDaCopia(copia, agora, agora.getTime(), fim)).toBeUndefined();
  });
  it('cópia que não cobre nada da janela: nenhum horário (nunca agenda vazia)', () => {
    const copia = { versao: 1 as const, compromissos: leituraParaCopia(new Date(agora.getTime() - 60000), agora.getTime(), []) };
    const ocupados = ocupadosDaCopia(copia, agora, agora.getTime(), fim);
    expect(selecionarOpcoesAmpliadasAna(ocupados!.periodos, agora, 'novo').slots).toEqual([]);
  });
});

describe('regras da agenda dadas ao modelo', () => {
  it('cliente novo de segunda a sexta; cadastrado só na sexta à tarde', () => {
    expect(REGRAS_AGENDA_RESUMO).toContain('novo segunda a sexta 11:00, 11:30 e 13:30–17:30');
    expect(REGRAS_AGENDA_RESUMO).toContain('cadastrado sexta 13:30–17:30');
    expect(REGRAS_AGENDA_CONTEXTO).toContain('sem feriados');
    expect(REGRAS_AGENDA_RESUMO).not.toMatch(/quinta/);
  });
  it('sexta permitida para cliente novo; sábado, domingo e feriado não', () => {
    expect(horarioPermitido(iso('2026-12-11T11:00:00'), 'novo')).toBe(true);
    expect(horarioPermitido(iso('2026-12-12T11:00:00'), 'novo')).toBe(false);
    expect(horarioPermitido(iso('2026-12-13T11:00:00'), 'novo')).toBe(false);
    expect(horarioPermitido(iso('2026-12-25T11:00:00'), 'novo')).toBe(false);
    expect(horarioPermitido(iso('2026-12-10T14:00:00'), 'cadastrado')).toBe(false);
  });
  it.each(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])('inícios do cliente novo em %s: 11h00, 11h30 e das 13h30 às 17h30, nada entre 12h00 e 13h30 (15/12/2026)', dia => {
    for (const h of ['11:00', '11:30', '13:30', '17:30']) expect(horarioPermitido(iso(`${dia}T${h}:00`), 'novo'), h).toBe(true);
    for (const h of ['09:00', '10:30', '12:00', '12:30', '13:00', '18:00']) expect(horarioPermitido(iso(`${dia}T${h}:00`), 'novo'), h).toBe(false);
    const doDia = Array.from({ length: 48 }, (_, i) => new Date(brt(`${dia}T00:00:00`).getTime() + i * MEIA_HORA).toISOString()).filter(s => horarioPermitido(s, 'novo'));
    expect(doDia.map(s => horaBrasilia(Date.parse(s)))).toEqual(INICIOS_NOVO);
  });
});
