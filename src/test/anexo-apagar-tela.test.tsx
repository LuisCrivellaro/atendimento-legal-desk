// Menu de apagar no PDF da equipe na conversa (11/12/2026): o guardado (não enviado) também tem menu, com "Apagar para
// mim" e o motivo de não apagar para todos; o enviado pode ser apagado para todos. Dados fictícios.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Conversa, Mensagem } from '@/lib/mock-data';

vi.mock('@/lib/office-store', () => ({ readFile: vi.fn() }));

import { ChatMessages } from '@/components/office/chat-messages';

const CASO = '00000000-0000-4000-8000-000000000001';
const conversa = (mensagens: Mensagem[]): Conversa => ({ id: CASO, nome: 'Cliente Fictício', cpf: '', telefone: '5511999600306', atendimento: 'AT-1', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens, timeline: [] });
const agora = new Date(Date.now() - 60_000).toISOString();
const guardado: Mensagem = { id: 'pdf1', de: 'escritorio', texto: '', hora: '11:00', dataHora: agora, tipo: 'documento', arquivo: 'Procuração assinada.pdf', path: `owner/${CASO}/pdf1/procuracao-assinada.pdf`, salvoStart: true, autor: 'Dra. Carolina Santos' };
const enviado: Mensagem = { ...guardado, canal: 'ultramsg', idExterno: '48213', status: 'enviada', envioAnexo: { reservadoEm: agora, enviadoEm: agora } };

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function abrirMenu(m: Mensagem, onDelete = vi.fn()) {
  render(<ChatMessages c={conversa([m])} userId="u" canDeleteForEveryone onDelete={onDelete} onEnviarAnexo={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Opções da mensagem' })).toBeInTheDocument();
  fireEvent.contextMenu(screen.getByText('Procuração assinada.pdf'));
  return onDelete;
}

describe('apagar o PDF da equipe na conversa', () => {
  it('guardado e não enviado: "Apagar para mim" funciona; "Apagar para todos" fica travado com o motivo', () => {
    const onDelete = abrirMenu(guardado);
    expect(screen.getByText('Arquivo ainda não enviado ao cliente: só aparece aqui.')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Apagar para todos' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Apagar para mim' }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'pdf1' }), false);
  });

  it('enviado ao cliente: "Apagar para todos" liberado para a advogada sênior', () => {
    const onDelete = abrirMenu(enviado);
    const paraTodos = screen.getByRole('menuitem', { name: 'Apagar para todos' });
    expect(paraTodos).not.toHaveAttribute('aria-disabled');
    fireEvent.click(paraTodos);
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'pdf1' }), true);
  });
});
