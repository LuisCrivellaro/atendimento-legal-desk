import { describe, expect, it } from 'vitest';
import { horariosMaisProximosAna } from '@/lib/atendimento/ana-scheduling';
import { linhaDoisHorariosAna } from '@/lib/atendimento/ana-rules';
import { interpretarRespostaRevisora } from '@/lib/atendimento/consulta-processo';
import { textoRelatorio } from '@/lib/atendimento/relatorio-diario';

const sp = (d: string, h: string) => new Date(`${d}T${h}:00-03:00`).toISOString();

describe('Prompt de 04/11 — dia, 3 opções, autorização e relatório', () => {
  // Desde 11/12/2026 (regra da Dra. Carolina): os 3 primeiros horários livres, em ordem, agrupados por dia na linha.
  // De 07/12 a 10/12/2026 eram sempre 2 (restante do 1º dia + 1 do 2º, do outro período); de 04/11 a 07/12, 3.
  it('mesmo dia: os horários de hoje em ordem, com o dia em linha', () => {
    const now = new Date(sp('2026-11-04', '07:00'));
    const s = horariosMaisProximosAna([sp('2026-11-04', '14:30'), sp('2026-11-04', '10:00'), sp('2026-11-04', '11:00'), sp('2026-11-05', '09:00')]);
    expect(s).toEqual([sp('2026-11-04', '10:00'), sp('2026-11-04', '11:00'), sp('2026-11-04', '14:30')]);
    expect(linhaDoisHorariosAna(s, now)).toBe('Temos horários hoje (quarta-feira, 04/11) às 10h, às 11h ou às 14h30');
  });
  it('dois dias: restante do 1º dia + os primeiros do 2º, sem escolher período', () => {
    const now = new Date(sp('2026-11-04', '13:00'));
    const s = horariosMaisProximosAna([sp('2026-11-04', '15:30'), sp('2026-11-05', '09:00'), sp('2026-11-05', '10:00'), sp('2026-11-05', '14:00'), sp('2026-11-05', '17:00')]);
    expect(s).toEqual([sp('2026-11-04', '15:30'), sp('2026-11-05', '09:00'), sp('2026-11-05', '10:00')]);
    // Modelo de 07/12/2026: o dia seguinte sai como "amanhã (quinta-feira, 05/11)"; dias separados por " ou " (11/12/2026).
    expect(linhaDoisHorariosAna(s, now)).toBe('Temos horários hoje (quarta-feira, 04/11) às 15h30 ou amanhã (quinta-feira, 05/11) às 9h ou às 10h');
  });
  it('cadastrados na sexta (só tarde) recebem os 3 primeiros da tarde', () => {
    expect(horariosMaisProximosAna([sp('2026-11-06', '15:00'), sp('2026-11-06', '13:30'), sp('2026-11-06', '14:00'), sp('2026-11-06', '16:00')])).toEqual([sp('2026-11-06', '13:30'), sp('2026-11-06', '14:00'), sp('2026-11-06', '15:00')]);
  });
  it('SIM da Dra. autoriza o envio do andamento', () => {
    expect(interpretarRespostaRevisora('Sim', ['AND-0001'])).toEqual({ acao: 'aprovar', codigo: 'AND-0001' });
    expect(interpretarRespostaRevisora('não', ['AND-0001'])).toEqual({ acao: 'recusar', codigo: 'AND-0001' });
  });
  it('relatório separa prioridade e agendamentos por cliente', () => {
    const t = textoRelatorio([{ grupo: 'prioridade', nome: 'ANA LIMA', telefone: '11', detalhe: 'urgente' }, { grupo: 'agendamento', nome: 'JOÃO', telefone: '22', detalhe: 'consulta' }], '2026-11-03');
    expect(t).toContain('🔴 ATENDER PRIMEIRO (1)\n1. ANA LIMA');
    expect(t).toContain('🟢 SOMENTE AGENDAMENTO (1)\n1. JOÃO');
  });
});
