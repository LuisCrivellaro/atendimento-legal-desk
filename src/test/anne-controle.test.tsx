import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mocks = vi.hoisted(() => ({ ler: vi.fn(), pausar: vi.fn(), retomar: vi.fn(), confirmar: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/atendimento/pausa-geral.functions', () => ({ lerEstadoAnne: mocks.ler, pausarAnneGeral: mocks.pausar, retomarAnneGeral: mocks.retomar }));
vi.mock('@/components/confirmar', () => ({ confirmar: mocks.confirmar }));

import { AnneCabecalho, CartaoAnne, detalhePausa, FaixaAnnePausada } from '@/components/office/anne-controle';

/**
 * Tela do botão geral da Anne (07/12/2026): estado do servidor nos três lugares (cabeçalho, faixa e cartão do Painel),
 * pausar imediato, retomar só depois de confirmar, e sem botão para quem não tem permissão.
 */
const PAUSADA = { estado: 'pausada' as const, desde: new Date(Date.now() - 25 * 60000).toISOString(), porNome: 'Dra. Teste Sênior', origem: 'botao' as const };
const ATIVA = { estado: 'ativa' as const, retomadaEm: null, retomadaPorNome: null };

/** O dublê do servidor guarda o estado: depois de pausar ou retomar, a releitura devolve o novo estado. */
let servidor: { estado: unknown; podeControlar: boolean };
function noServidor(estado: unknown, podeControlar = true) {
  servidor = { estado, podeControlar };
  mocks.ler.mockImplementation(async () => servidor);
}

function montar(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); document.documentElement.style.removeProperty('--faixa-anne-h'); });

describe('botão geral da Anne na tela', () => {
  it('ativa: cartão grande com "Pausar a Anne agora"; um toque pausa, sem confirmação', async () => {
    noServidor(ATIVA);
    mocks.pausar.mockImplementation(async () => { servidor.estado = PAUSADA; return { ok: true, jaEstava: false, auditoria: true, estado: PAUSADA }; });
    montar(<CartaoAnne />);
    expect(await screen.findByRole('heading', { name: 'A Anne está respondendo os clientes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar a Anne agora' }));
    await waitFor(() => expect(mocks.pausar).toHaveBeenCalledOnce());
    expect(mocks.confirmar).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: 'A Anne está pausada' })).toBeTruthy();
  });

  it('pausada: faixa com desde quando e por quem; retomar só depois de confirmar', async () => {
    noServidor(PAUSADA);
    mocks.retomar.mockImplementation(async () => {
      servidor.estado = { estado: 'ativa', retomadaEm: new Date().toISOString(), retomadaPorNome: 'Dra. Teste Sênior' };
      return { ok: true, jaEstava: false, auditoria: true, estado: servidor.estado };
    });
    montar(<FaixaAnnePausada />);
    const faixa = await screen.findByRole('status');
    expect(faixa.textContent).toContain('A Anne está pausada em todas as conversas');
    expect(faixa.textContent).toContain('há 25 min');
    expect(faixa.textContent).toContain('por Dra. Teste Sênior');
    expect(document.documentElement.style.getPropertyValue('--faixa-anne-h')).not.toBe('');

    mocks.confirmar.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Retomar a Anne' }));
    await waitFor(() => expect(mocks.confirmar).toHaveBeenCalledOnce());
    expect(mocks.retomar).not.toHaveBeenCalled();

    mocks.confirmar.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retomar a Anne' }));
    await waitFor(() => expect(mocks.retomar).toHaveBeenCalledWith({ data: { confirmado: true } }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(document.documentElement.style.getPropertyValue('--faixa-anne-h')).toBe('');
  });

  it('cabeçalho: estado legível e botão com nome completo para leitor de tela', async () => {
    noServidor(ATIVA);
    montar(<AnneCabecalho />);
    expect(await screen.findByRole('button', { name: 'Pausar a Anne em todas as conversas agora' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Anne, secretária digital' }).textContent).toContain('Anne ativa');
  });

  it('sem permissão: vê o estado, sem botão, com o motivo', async () => {
    noServidor(PAUSADA, false);
    montar(<><AnneCabecalho /><CartaoAnne /></>);
    expect(await screen.findByRole('heading', { name: 'A Anne está pausada' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Retomar|Pausar/ })).toBeNull();
    expect(screen.getAllByText('Só advogada sênior ou administrador pausa e retoma a Anne.').length).toBeGreaterThan(0);
  });

  it('lendo o estado: não afirma falha nem estado', () => {
    mocks.ler.mockImplementation(() => new Promise(() => undefined));
    montar(<CartaoAnne />);
    const titulo = screen.getByRole('heading', { name: 'Anne · lendo o estado…' });
    expect(titulo.parentElement?.textContent).toContain('Conferindo no servidor');
    expect(titulo.parentElement?.textContent).not.toContain('Não foi possível');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('falha na leitura: nunca mostra ativa nem pausada', async () => {
    mocks.ler.mockRejectedValue(new Error('rede'));
    montar(<CartaoAnne />);
    expect(await screen.findByRole('heading', { name: 'Estado da Anne indisponível' }, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pausar|Retomar/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
  });

  it('detalhe da pausa sem registro de quem pausou não inventa nome', () => {
    const agora = new Date('2026-12-07T17:00:00.000Z');
    expect(detalhePausa({ estado: 'pausada', desde: '2026-12-07T16:59:40.000Z', porNome: null, origem: null }, agora)).toMatch(/^desde hoje às \d\d:\d\d · há menos de 1 min · pela chave do agente em Canal e Agente$/);
    expect(detalhePausa({ estado: 'pausada', desde: null, porNome: null, origem: null }, agora)).toBe('');
  });
});
