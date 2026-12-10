// Áudio mandado pelo celular do escritório na conversa (10/12/2026): toca como o do cliente; sem arquivo, oferece a
// busca no WhatsApp. Dados fictícios.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { AUTOR_CELULAR, TEXTO_ANEXO_CELULAR } from '@/lib/atendimento/audio';

vi.mock('@/lib/office-store', () => ({ readFile: vi.fn() }));

import { ChatMessages } from '@/components/office/chat-messages';

const conversa = (mensagens: Mensagem[]): Conversa => ({ id: '00000000-0000-4000-8000-000000000001', nome: 'Cliente Fictício', cpf: '', telefone: '5511999600306', atendimento: 'AT-1', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens, timeline: [] });
const ontem = new Date(Date.now() - 864e5).toISOString();
const doCelular = (extra: Partial<Mensagem>): Mensagem => ({ id: 'cel', de: 'escritorio', texto: TEXTO_ANEXO_CELULAR, hora: '10:00', dataHora: ontem, canal: 'ultramsg', idExterno: 'true_x@c.us_CEL', autor: AUTOR_CELULAR, status: 'enviada', ...extra });

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('áudio do celular do escritório na conversa', () => {
  it('guardado: player para ouvir, sem a marcação "[arquivo enviado…]" e sem busca', async () => {
    const obterUrl = vi.fn(async () => 'blob:audio');
    const tocar = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined); // o jsdom não toca áudio
    render(<ChatMessages c={conversa([doCelular({ tipo: 'audio', path: 'dono/caso/x/audio-celular_2026-12-10-10-00-00.ogg', duracaoSeg: 4.2 })])} userId="u" obterUrlAudio={obterUrl} onBuscarAudio={vi.fn()} />);
    const player = screen.getByRole('group', { name: 'Mensagem de voz de 0:04' });
    expect(screen.getByText(AUTOR_CELULAR)).toBeInTheDocument();
    expect(screen.queryByText(TEXTO_ANEXO_CELULAR)).toBeNull();
    expect(screen.queryByRole('button', { name: /Tentar de novo|Buscar áudio/ })).toBeNull();
    fireEvent.click(within(player).getByRole('button', { name: 'Ouvir' }));
    await waitFor(() => expect(obterUrl).toHaveBeenCalledWith(expect.objectContaining({ id: 'cel' })));
    await waitFor(() => expect(tocar).toHaveBeenCalled());
    tocar.mockRestore();
  });

  it('áudio sem arquivo: mostra o motivo e "Tentar de novo", que chama o servidor', async () => {
    const erro = 'Áudio não guardado (o WhatsApp não devolveu mais esta mensagem). Use "Tentar de novo" ou ouça no celular do escritório.';
    let concluir: () => void = () => {};
    const onBuscarAudio = vi.fn(() => new Promise<void>(r => { concluir = r; }));
    render(<ChatMessages c={conversa([doCelular({ tipo: 'audio', erroArquivo: erro })])} userId="u" onBuscarAudio={onBuscarAudio} />);
    expect(screen.getByText(erro)).toBeInTheDocument();
    expect(screen.getByText('Áudio não guardado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onBuscarAudio).toHaveBeenCalledWith(expect.objectContaining({ id: 'cel' }));
    expect(await screen.findByText('Buscando o áudio no WhatsApp…')).toBeInTheDocument();
    concluir();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeEnabled());
  });

  it('anexo antigo do celular (tipo não guardado): texto como antes e "Buscar áudio no WhatsApp"', () => {
    const onBuscarAudio = vi.fn(async () => undefined);
    render(<ChatMessages c={conversa([doCelular({})])} userId="u" onBuscarAudio={onBuscarAudio} />);
    expect(screen.getByText(TEXTO_ANEXO_CELULAR)).toBeInTheDocument();
    const botao = screen.getByRole('button', { name: 'Buscar áudio no WhatsApp' });
    expect(botao).toHaveAttribute('title', expect.stringContaining('continuam só no celular do escritório'));
    fireEvent.click(botao);
    expect(onBuscarAudio).toHaveBeenCalledWith(expect.objectContaining({ id: 'cel' }));
  });

  it('sem botão: áudio que acabou de chegar, anexo antigo que já se sabe não ser áudio, áudio do cliente, texto da equipe', () => {
    const onBuscarAudio = vi.fn();
    render(<ChatMessages c={conversa([
      doCelular({ id: 'agora', tipo: 'audio', dataHora: new Date().toISOString() }),
      doCelular({ id: 'foto', tipoWhatsApp: 'image' }),
      { id: 'cli', de: 'cliente', tipo: 'audio', texto: '', hora: '10:00', dataHora: ontem, canal: 'ultramsg', idExterno: 'false_x' },
      doCelular({ id: 'txt', texto: 'Bom dia! Já te ligo.' }),
    ])} userId="u" onBuscarAudio={onBuscarAudio} />);
    expect(screen.queryByRole('button', { name: /Tentar de novo|Buscar áudio/ })).toBeNull();
  });
});
