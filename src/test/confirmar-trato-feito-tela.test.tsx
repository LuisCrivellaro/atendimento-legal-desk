// @vitest-environment jsdom
// Trato feito só envia o pedido dos documentos base depois da aprovação (pedido da Dra., 10/12/2026).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConfirmarTratoFeito } from '@/components/office/confirmar-trato-feito';

const TEXTO = 'Olá, Paulo! Para começar, envie:\nRG ou CNH\nCPF\nComprovante de endereço\nE-mail';

afterEach(cleanup);

describe('Confirmação do Trato feito', () => {
  it('mostra a mensagem que vai ao cliente e só envia ao aprovar', () => {
    const onConfirmar = vi.fn();
    const onVoltar = vi.fn();
    render(<ConfirmarTratoFeito texto={TEXTO} canalReal enviando={false} onVoltar={onVoltar} onConfirmar={onConfirmar} />);
    expect(screen.getByRole('dialog', { name: 'Enviar a mensagem do Trato feito?' })).toBeTruthy();
    expect(screen.getByText(/Comprovante de endereço/)).toBeTruthy();
    expect(onConfirmar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar e registrar' }));
    expect(onConfirmar).toHaveBeenCalledTimes(1);
    expect(onVoltar).not.toHaveBeenCalled();
  });

  it('"Voltar" fecha sem enviar', () => {
    const onConfirmar = vi.fn();
    const onVoltar = vi.fn();
    render(<ConfirmarTratoFeito texto={TEXTO} canalReal enviando={false} onVoltar={onVoltar} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(onVoltar).toHaveBeenCalledTimes(1);
    expect(onConfirmar).not.toHaveBeenCalled();
  });

  it('sem mensagem montada a janela fica fechada', () => {
    render(<ConfirmarTratoFeito texto={null} canalReal enviando={false} onVoltar={vi.fn()} onConfirmar={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('durante o envio os dois botões ficam travados', () => {
    render(<ConfirmarTratoFeito texto={TEXTO} canalReal enviando onVoltar={vi.fn()} onConfirmar={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'Voltar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Enviar e registrar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('com o WhatsApp desligado avisa que a mensagem não chega ao cliente', () => {
    render(<ConfirmarTratoFeito texto={TEXTO} canalReal={false} enviando={false} onVoltar={vi.fn()} onConfirmar={vi.fn()} />);
    expect(screen.getByText(/WhatsApp não está ativo/)).toBeTruthy();
  });
});
