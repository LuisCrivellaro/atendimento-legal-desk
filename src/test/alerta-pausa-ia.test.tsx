import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** Aviso da pausa da IA no Atendimento (A05, 08/12/2026): a pausa por limite diário explica quando a Anne volta. */
const mocks = vi.hoisted(() => ({ saude: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => children }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/lib/atendimento/secretaria/secretaria.functions', () => ({
  lerSaudeMonitorAnne: mocks.saude, retomarIAAnne: vi.fn(), lerMonitorOperacionalAnne: vi.fn(),
}));

async function aviso() {
  const { AlertaPausaIA } = await import('@/components/office/monitor-automacoes');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><AlertaPausaIA /></QueryClientProvider>);
}

afterEach(cleanup);

describe('aviso da pausa da IA', () => {
  it('pausa por limite: diz que volta à meia-noite e como retomar antes', async () => {
    mocks.saude.mockResolvedValue({ pausaIA: { desde: '2026-12-08T20:00:00.000Z', motivo: 'A Anne chegou ao limite diário de chamadas à IA (ANA_LIMITE_CHAMADAS_DIA).', limite: true, ate: '2026-12-09T03:00:00.000Z' }, podeRetomar: true });
    await aviso();
    expect(await screen.findByRole('button', { name: 'Retomar agora' })).toBeTruthy();
    expect(document.body.textContent).toContain('respondidas a partir da meia-noite, quando o limite do dia volta a zero');
    expect(document.body.textContent).toContain('aumente ANA_LIMITE_CHAMADAS_DIA');
    expect(document.body.textContent).not.toContain('quando a chave voltar a funcionar');
  });
  it('pausa por chave: o texto e o botão de antes', async () => {
    mocks.saude.mockResolvedValue({ pausaIA: { desde: '2026-12-08T20:00:00.000Z', motivo: 'O Claude recusou a chave de acesso (ANTHROPIC_API_KEY).', limite: false, ate: null }, podeRetomar: true });
    await aviso();
    expect(await screen.findByRole('button', { name: 'Testar a chave e retomar' })).toBeTruthy();
    expect(document.body.textContent).toContain('quando a chave voltar a funcionar (teste automático a cada 5 minutos)');
  });
});
