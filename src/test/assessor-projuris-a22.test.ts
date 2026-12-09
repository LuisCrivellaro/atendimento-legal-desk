import { describe, expect, it } from 'vitest';
import { itemAgendaDe, itensAgendaDaResposta, lerCopiaAssessor, periodoAssessor, diaSaoPaulo, horaSaoPaulo } from '@/lib/projuris/prazos';
import { sincronizarAgendaAssessor } from '@/lib/projuris/prazos.server';
import { meiaNoiteSaoPaulo } from '@/lib/projuris/agenda';

// 10/12/2026 00:00 em São Paulo = 03:00 UTC.
const DIA = Date.UTC(2026, 11, 10, 3);
const H = 3600000;

describe('A22: tarefas do ProJuris para o Assessor', () => {
  it('lê prazo com dia e hora, sem marcar como fatal', () => {
    const i = itemAgendaDe({ codigoTarefa: 77, nomeTarefaTipo: 'Prazo', titulo: 'Contestação', dataLimite: DIA, horaLimite: 14 * H });
    expect(i).toEqual({ codigo: 77, categoria: 'prazo', tipo: 'Prazo', titulo: 'Contestação', inicioMs: DIA + 14 * H, diaTodo: false });
    expect(horaSaoPaulo(i!)).toBe('14:00');
    expect(diaSaoPaulo(i!.inicioMs)).toBe('2026-12-10');
    expect(i).not.toHaveProperty('fatal');
  });

  it('sem hora vale o dia inteiro', () => {
    const i = itemAgendaDe({ codigoTarefa: 78, nomeTarefaTipo: 'Prazo', titulo: 'Réplica', dataLimite: DIA });
    expect(i?.diaTodo).toBe(true);
    expect(i?.inicioMs).toBe(meiaNoiteSaoPaulo(DIA));
    expect(horaSaoPaulo(i!)).toBe('');
  });

  it('classifica audiência pela classificação, perícia e compromisso', () => {
    expect(itemAgendaDe({ codigoTarefa: 1, tarefaTipoClassificacao: 'AUDIENCIA', nomeTarefaTipo: 'Instrução', dataLimite: DIA })?.categoria).toBe('audiencia');
    expect(itemAgendaDe({ codigoTarefa: 2, nomeTarefaTipo: 'Perícia médica', dataLimite: DIA })?.categoria).toBe('pericia');
    expect(itemAgendaDe({ codigoTarefaEvento: 3, titulo: 'Reunião', dataInicioCompromisso: DIA + 10 * H })?.categoria).toBe('compromisso');
    expect(itemAgendaDe({ codigoTarefa: 4, nomeTarefaTipo: 'Ligar para o cliente', dataLimite: DIA })?.categoria).toBe('tarefa');
  });

  it('ignora concluída, inativa, sem código ou sem data', () => {
    expect(itemAgendaDe({ codigoTarefa: 5, nomeTarefaTipo: 'Prazo', dataLimite: DIA, flagSituacaoConcluida: true })).toBeUndefined();
    expect(itemAgendaDe({ codigoTarefa: 6, nomeTarefaTipo: 'Prazo', dataLimite: DIA, ativo: false })).toBeUndefined();
    expect(itemAgendaDe({ nomeTarefaTipo: 'Prazo', dataLimite: DIA })).toBeUndefined();
    expect(itemAgendaDe({ codigoTarefa: 7, nomeTarefaTipo: 'Prazo' })).toBeUndefined();
  });

  it('guarda o processo só quando o campo vem (código ou número CNJ)', () => {
    expect(itemAgendaDe({ codigoTarefa: 8, nomeTarefaTipo: 'Prazo', dataLimite: DIA, codigoProcesso: 9001 })?.processo).toEqual({ codigo: 9001 });
    expect(itemAgendaDe({ codigoTarefa: 9, nomeTarefaTipo: 'Prazo', dataLimite: DIA, processo: { chave: 9002, valor: '0001234-56.2025.5.03.0001' } })?.processo)
      .toEqual({ codigo: 9002, numero: '0001234-56.2025.5.03.0001' });
    expect(itemAgendaDe({ codigoTarefa: 10, nomeTarefaTipo: 'Prazo', dataLimite: DIA, numeroProcesso: 'interno' })).not.toHaveProperty('processo');
  });

  it('resposta agrupada: sem repetição e em ordem de data', () => {
    const raw = { tarefasAgrupadasDataTipoWs: [
      { tarefaConsultaWs: [{ codigoTarefa: 2, nomeTarefaTipo: 'Prazo', dataLimite: DIA + 24 * H }, { codigoTarefa: 1, nomeTarefaTipo: 'Prazo', dataLimite: DIA }] },
      { tarefaConsultaWs: { codigoTarefa: 1, nomeTarefaTipo: 'Prazo', dataLimite: DIA } },
      { tarefaConsultaWs: [{ codigoTarefa: 3, nomeTarefaTipo: 'Prazo', dataLimite: DIA, flagSituacaoConcluida: true }] },
    ] };
    const r = itensAgendaDaResposta(raw);
    expect(r.lidos).toBe(4);
    expect(r.itens.map((i) => i.codigo)).toEqual([1, 2]);
  });

  it('cópia em formato inesperado vale como sem cópia', () => {
    const boa = { lidoEm: '2026-12-10T12:00:00.000Z', deMs: 1, ateMs: 2, lidos: 1, itens: [{ codigo: 1, categoria: 'prazo', tipo: 'Prazo', titulo: 'X', inicioMs: DIA, diaTodo: true }] };
    expect(lerCopiaAssessor(boa)?.itens).toHaveLength(1);
    expect(lerCopiaAssessor({ ...boa, itens: [{ codigo: 1, categoria: 'outra', inicioMs: DIA }] })).toBeUndefined();
    expect(lerCopiaAssessor({ ...boa, lidoEm: 'ontem' })).toBeUndefined();
    expect(lerCopiaAssessor(null)).toBeUndefined();
  });

  it('período: 7 dias para trás e 45 para a frente, em dias de São Paulo', () => {
    const p = periodoAssessor(new Date(DIA + 15 * H));
    expect(diaSaoPaulo(p.deMs)).toBe('2026-12-03');
    expect(diaSaoPaulo(p.ateMs)).toBe('2027-01-24');
  });

  it('monitor: lê só consulta, recorta o período e grava a cópia; na falha a cópia fica', async () => {
    const gravados: unknown[] = [];
    const db = { from: () => ({ upsert: async (v: unknown) => { gravados.push(v); return { error: null }; } }) } as never;
    const chamadas: string[] = [];
    const cliente = { chamar: async (op: string) => { chamadas.push(op); return { tarefasAgrupadasDataTipoWs: [{ tarefaConsultaWs: [
      { codigoTarefa: 1, nomeTarefaTipo: 'Prazo', dataLimite: DIA },
      { codigoTarefa: 2, nomeTarefaTipo: 'Prazo', dataLimite: DIA + 400 * 24 * H },
    ] }] }; } };
    const r = await sincronizarAgendaAssessor(db, new Date(DIA + 15 * H), cliente as never);
    expect(chamadas).toEqual(['tarefa.calendario']);
    expect(r).toEqual({ itens: 1, lidos: 2 });
    expect((gravados[0] as { id: string }).id).toBe('assessor-projuris-copia');

    const falha = { chamar: async () => { throw new Error('ProJuris fora'); } };
    await expect(sincronizarAgendaAssessor(db, new Date(DIA), falha as never)).rejects.toThrow('ProJuris fora');
    expect(gravados).toHaveLength(1);
  });
});
