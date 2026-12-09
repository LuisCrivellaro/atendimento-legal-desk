import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgendaProjuris } from '@/components/office/agenda-projuris';
import { lerCopiaAssessorGravada } from '@/lib/projuris/prazos.server';
import type { CopiaAssessorPJ } from '@/lib/projuris/prazos';

/**
 * A22 no Painel (D14): a agenda do ProJuris vem da cópia do monitor, com a hora da leitura. Sem leitura, com falha ou
 * com leitura antiga, a tela diz isso; nunca mostra agenda vazia no lugar de "não sei".
 */
// 10/12/2026 00:00 em São Paulo = 03:00 UTC.
const DIA = Date.UTC(2026, 11, 10, 3);
const H = 3600000;
const HOJE = '2026-12-10';
const copia = (lidoEm: number): CopiaAssessorPJ => ({
  lidoEm: new Date(lidoEm).toISOString(), deMs: DIA - 7 * 24 * H, ateMs: DIA + 46 * 24 * H, lidos: 3,
  itens: [
    { codigo: 1, categoria: 'prazo', tipo: 'Prazo', titulo: 'Contestação', inicioMs: DIA - 2 * 24 * H, diaTodo: true },
    { codigo: 2, categoria: 'audiencia', tipo: 'Audiência de instrução', titulo: 'Audiência Fulano', inicioMs: DIA + 14 * H, diaTodo: false, processo: { numero: '0000001-00.2026.5.02.0001' } },
    { codigo: 3, categoria: 'compromisso', tipo: 'Reunião', titulo: 'Reunião com cliente', inicioMs: DIA + 3 * 24 * H + 10 * H, diaTodo: false },
  ],
});

afterEach(cleanup);

describe('Agenda do ProJuris no Painel', () => {
  it('mostra os itens com a hora da leitura; data passada em aberto aparece como atrasada', () => {
    render(<AgendaProjuris agenda={{ copia: copia(DIA + 9 * H), erro: false }} hoje={HOJE} agora={DIA + 9 * H + 5 * 60000} />);
    expect(screen.getByText(/Lido do ProJuris em/)).toBeTruthy();
    expect(screen.getByText('Contestação')).toBeTruthy();
    expect(screen.getByText(/Data passada, ainda em aberto/)).toBeTruthy();
    expect(screen.getByText(/Audiência · Audiência de instrução · Processo 0000001-00\.2026\.5\.02\.0001/)).toBeTruthy();
    expect(screen.queryByText(/fatal/i)).toBeNull();
  });
  it('filtra por tipo', () => {
    render(<AgendaProjuris agenda={{ copia: copia(DIA + 9 * H), erro: false }} hoje={HOJE} agora={DIA + 9 * H} />);
    fireEvent.click(screen.getByRole('button', { name: /Audiências e perícias/ }));
    expect(screen.getByText('Audiência Fulano')).toBeTruthy();
    expect(screen.queryByText('Contestação')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Atrasados/ }));
    expect(screen.getByText('Contestação')).toBeTruthy();
    expect(screen.queryByText('Reunião com cliente')).toBeNull();
  });
  it('leitura com mais de 75 minutos aparece como atrasada, com aviso para conferir no ProJuris', () => {
    render(<AgendaProjuris agenda={{ copia: copia(DIA + 7 * H), erro: false }} hoje={HOJE} agora={DIA + 9 * H} />);
    expect(screen.getByText(/Leitura atrasada/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/confira no próprio ProJuris/);
  });
  it('sem leitura e com falha: diz o que aconteceu, sem lista vazia', () => {
    const { unmount } = render(<AgendaProjuris agenda={{ copia: null, erro: false }} hoje={HOJE} />);
    expect(screen.getByText(/ainda não foi lido para o Painel/)).toBeTruthy();
    unmount();
    render(<AgendaProjuris agenda={{ copia: null, erro: true }} hoje={HOJE} />);
    expect(screen.getByRole('status').textContent).toMatch(/Não foi possível abrir a última leitura/);
    expect(screen.queryByText(/Nada em aberto/)).toBeNull();
  });
  it('leitura da cópia gravada separa "sem cópia" de "falha"', async () => {
    const banco = (r: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => r }) }) }) }) as never;
    expect(await lerCopiaAssessorGravada(banco({ data: null, error: null }))).toEqual({ copia: null, erro: false });
    expect(await lerCopiaAssessorGravada(banco({ data: null, error: { message: 'x' } }))).toEqual({ copia: null, erro: true });
    expect((await lerCopiaAssessorGravada(banco({ data: { estado: copia(DIA) }, error: null }))).copia?.itens).toHaveLength(3);
  });
});
