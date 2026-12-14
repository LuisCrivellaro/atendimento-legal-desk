// Arquivos na conversa (08/12/2026): todo arquivo guardado tem "Baixar" à vista e abre em prévia; arquivo do cliente
// que não foi guardado mostra o motivo e "Tentar de novo". Dados fictícios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Conversa, Mensagem } from '@/lib/mock-data';

const mocks = vi.hoisted(() => ({ readFile: vi.fn() }));
vi.mock('@/lib/office-store', () => ({ readFile: mocks.readFile }));

import { ChatMessages } from '@/components/office/chat-messages';

const conversa = (mensagens: Mensagem[]): Conversa => ({ id: '00000000-0000-4000-8000-000000000001', nome: 'Cliente Fictício', cpf: '', telefone: '5511999600306', atendimento: 'AT-1', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens, timeline: [] });
const doc = (extra: Partial<Mensagem>): Mensagem => ({ id: 'doc', de: 'cliente', tipo: 'documento', texto: '', hora: '10:00', canal: 'ultramsg', idExterno: 'false_x@c.us_A', ...extra });

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:previa');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('arquivo guardado na conversa', () => {
  it('"Baixar" à vista baixa com o nome original, sem abrir a prévia', async () => {
    mocks.readFile.mockResolvedValue(new Blob(['conteúdo'], { type: 'application/msword' }));
    const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<ChatMessages c={conversa([doc({ arquivo: 'Contrato de trabalho.doc', path: 'dono/caso/x/Contrato_de_trabalho.doc', salvoStart: true })])} userId="u" />);
    expect(mocks.readFile).not.toHaveBeenCalled(); // nada é baixado só por abrir a conversa
    fireEvent.click(screen.getByRole('button', { name: 'Baixar Contrato de trabalho.doc' }));
    await waitFor(() => expect(clique).toHaveBeenCalledOnce());
    const a = clique.mock.contexts[0] as HTMLAnchorElement;
    expect(a.download).toBe('Contrato de trabalho.doc');
    expect(mocks.readFile).toHaveBeenCalledWith('dono/caso/x/Contrato_de_trabalho.doc');
    expect(screen.queryByRole('dialog')).toBeNull();
    clique.mockRestore();
  });

  it('abrir mostra a prévia do texto; formato sem prévia explica e oferece "Baixar"', async () => {
    mocks.readFile.mockResolvedValue(new Blob(['Data;Valor\n01/12;R$ 10'], { type: 'text/csv' }));
    render(<ChatMessages c={conversa([doc({ id: 'csv', arquivo: 'extrato.csv', path: 'dono/caso/x/extrato.csv', salvoStart: true }), doc({ id: 'doc-antigo', arquivo: 'Declaração.doc', path: 'dono/caso/y/Declaracao.doc', salvoStart: true })])} userId="u" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir extrato.csv' }));
    const dialogo = await screen.findByRole('dialog');
    await waitFor(() => expect(dialogo).toHaveTextContent('01/12;R$ 10'));
    expect(screen.getByRole('button', { name: /^Baixar$/ })).toBeInTheDocument();
    fireEvent.keyDown(dialogo, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Declaração.doc' }));
    expect(await screen.findByText('Arquivo DOC não tem prévia no navegador.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Baixar$/ })).toBeInTheDocument();
  });
});

describe('arquivo do cliente que não foi guardado', () => {
  const erro = 'Arquivo não guardado (o armazenamento recusou o arquivo). Use "Tentar de novo" ou peça ao cliente para reenviar.';

  it('mostra o motivo e "Tentar de novo", que chama o servidor', async () => {
    let concluir: () => void = () => {};
    const onGuardarDeNovo = vi.fn(() => new Promise<void>(r => { concluir = r; }));
    render(<ChatMessages c={conversa([doc({ arquivo: 'Procuração.pdf', erroArquivo: erro })])} userId="u" onGuardarDeNovo={onGuardarDeNovo} />);
    expect(screen.getByText(erro)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Baixar/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onGuardarDeNovo).toHaveBeenCalledWith(expect.objectContaining({ id: 'doc' }));
    expect(await screen.findByRole('button', { name: 'Buscando o arquivo no WhatsApp…' })).toBeDisabled();
    concluir();
    expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeEnabled();
  });

  it('sem nova tentativa quando ela não resolve (programa, acima de 16 MB)', () => {
    render(<ChatMessages c={conversa([doc({ arquivo: 'setup.exe', erroArquivo: 'Arquivo não guardado (programa de computador, não guardado por segurança).', erroArquivoFinal: true })])} userId="u" onGuardarDeNovo={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
  });
});

// 14/12/2026: a foto aparecia como "Pré-visualização indisponível / [imagem recebido pelo WhatsApp]", sem saída.
describe('arquivo do cliente que ficou sem o original e sem motivo', () => {
  const foto = (extra: Partial<Mensagem> = {}) => doc({ id: 'foto', tipo: 'imagem', arquivo: '[imagem recebido pelo WhatsApp]', hora: '13:59', ...extra });

  it('foto: diz que ainda não foi guardada, sem a marcação entre colchetes, e "Buscar no WhatsApp" chama o servidor', async () => {
    const onGuardarDeNovo = vi.fn(async () => undefined);
    render(<ChatMessages c={conversa([foto({ recebidaEm: new Date(Date.now() - 10 * 60000).toISOString() })])} userId="u" onGuardarDeNovo={onGuardarDeNovo} />);
    expect(screen.getByText('Foto ainda não guardada no MANAGER ADV')).toBeInTheDocument();
    expect(screen.queryByText(/Pré-visualização indisponível/)).toBeNull();
    expect(screen.queryByText(/\[imagem recebido pelo WhatsApp\]/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Buscar no WhatsApp' }));
    expect(onGuardarDeNovo).toHaveBeenCalledWith(expect.objectContaining({ id: 'foto' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Buscar no WhatsApp' })).toBeEnabled());
  });

  it('foto que acabou de chegar: "Guardando a foto…", sem botão enquanto a chegada guarda', () => {
    render(<ChatMessages c={conversa([foto({ recebidaEm: new Date(Date.now() - 20000).toISOString() })])} userId="u" onGuardarDeNovo={vi.fn()} />);
    expect(screen.getByText('Guardando a foto…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buscar no WhatsApp' })).toBeNull();
  });

  it('documento sem nome ainda: mostra "Documento do cliente" e o botão de buscar', () => {
    render(<ChatMessages c={conversa([doc({ arquivo: '[arquivo recebido pelo WhatsApp]' })])} userId="u" onGuardarDeNovo={vi.fn()} />);
    expect(screen.getByText('Documento do cliente')).toBeInTheDocument();
    expect(screen.getByText('Ainda não guardado no MANAGER ADV')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar no WhatsApp' })).toBeInTheDocument();
  });

  it('foto guardada que não abriu: "Tentar de novo" lê outra vez', async () => {
    mocks.readFile.mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(new Blob(['x'], { type: 'image/jpeg' }));
    render(<ChatMessages c={conversa([foto({ arquivo: 'foto.jpg', path: 'dono/caso/x/foto.jpg', salvoStart: true })])} userId="u" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('button', { name: 'Abrir imagem foto.jpg' })).toBeInTheDocument();
    expect(mocks.readFile).toHaveBeenCalledTimes(2);
  });
});
