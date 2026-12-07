import { useRef, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CATEGORIAS_EMOJI, buscarEmojis, inserirNoCursor, moverNaGrade, normalizarBusca } from '@/lib/atendimento/emojis';
import { SeletorEmoji } from '@/components/office/seletor-emoji';

beforeAll(() => {
  // O posicionamento do Radix observa o tamanho do conteúdo; o jsdom não tem ResizeObserver nem scrollIntoView.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= function () {};
});
afterEach(cleanup);

describe('inserirNoCursor', () => {
  it('põe o emoji no meio, no começo e no fim sem apagar nada', () => {
    expect(inserirNoCursor('Bom dia', 3, 3, '😊')).toEqual({ texto: 'Bom😊 dia', cursor: 5 });
    expect(inserirNoCursor('Bom dia', 0, 0, '👋')).toEqual({ texto: '👋Bom dia', cursor: 2 });
    expect(inserirNoCursor('Bom dia', 7, 7, '✅')).toEqual({ texto: 'Bom dia✅', cursor: 8 });
  });

  it('com trecho selecionado, o emoji entra depois da seleção e o trecho fica', () => {
    expect(inserirNoCursor('Olá Maria', 4, 9, '🙂').texto).toBe('Olá Maria🙂');
    expect(inserirNoCursor('Olá Maria', 9, 4, '🙂').texto).toBe('Olá Maria🙂');
  });

  it('sem posição conhecida vai para o fim; posição fora do texto é limitada', () => {
    expect(inserirNoCursor('Oi', null, null, '👍')).toEqual({ texto: 'Oi👍', cursor: 4 });
    expect(inserirNoCursor('Oi', 50, 80, '👍').texto).toBe('Oi👍');
    expect(inserirNoCursor('Oi', -3, -3, '👍').texto).toBe('👍Oi');
    expect(inserirNoCursor('', 0, 0, '🎉')).toEqual({ texto: '🎉', cursor: 2 });
  });

  it('nunca corta ao meio um emoji que já está no texto', () => {
    // Cursor entre as duas metades (UTF-16) do 😊: o novo emoji vai depois dele.
    expect(inserirNoCursor('a😊b', 2, 2, '👍').texto).toBe('a😊👍b');
  });
});

describe('busca de emoji', () => {
  it('acha por nome ou palavra em português, sem acento e por começo de palavra', () => {
    expect(buscarEmojis('coracao').map(e => e.e)).toContain('❤️');
    expect(buscarEmojis('CORA').map(e => e.e)).toContain('💙');
    expect(buscarEmojis('obrigado')[0]?.e).toBe('🙏');
    expect(buscarEmojis('joinha')[0]?.e).toBe('👍');
    expect(buscarEmojis('justiça').map(e => e.e)).toEqual(expect.arrayContaining(['⚖️', '🏛️']));
    expect(buscarEmojis('coração azul').map(e => e.e)).toEqual(['💙']);
  });

  it('busca vazia ou sem resultado devolve lista vazia; sem repetidos', () => {
    expect(buscarEmojis('')).toEqual([]);
    expect(buscarEmojis('   ')).toEqual([]);
    expect(buscarEmojis('xyzqwe')).toEqual([]);
    const sorriso = buscarEmojis('sorriso').map(e => e.e);
    expect(new Set(sorriso).size).toBe(sorriso.length);
    expect(normalizarBusca('  Atenção!! ')).toBe('atencao');
  });

  it('lista: categorias com itens, emojis de verdade e nome em todos', () => {
    expect(CATEGORIAS_EMOJI.length).toBeGreaterThanOrEqual(6);
    for (const c of CATEGORIAS_EMOJI) {
      expect(c.itens.length).toBeGreaterThan(0);
      expect(new Set(c.itens.map(i => i.e)).size).toBe(c.itens.length);
      for (const i of c.itens) {
        expect(i.e).toMatch(/\p{Extended_Pictographic}/u);
        expect(i.n.trim().length).toBeGreaterThan(1);
      }
    }
  });
});

describe('moverNaGrade', () => {
  // Duas seções: 10 itens (linhas de 8 + 2) e 5 itens.
  const t = [10, 5];
  it('anda na linha e para nas pontas', () => {
    expect(moverNaGrade(t, 0, 'direita', 8)).toBe(1);
    expect(moverNaGrade(t, 0, 'esquerda', 8)).toBe(0);
    expect(moverNaGrade(t, 14, 'direita', 8)).toBe(14);
    expect(moverNaGrade(t, 7, 'inicio', 8)).toBe(0);
    expect(moverNaGrade(t, 3, 'fim', 8)).toBe(14);
  });
  it('desce e sobe mantendo a coluna, inclusive entre seções', () => {
    expect(moverNaGrade(t, 1, 'baixo', 8)).toBe(9);
    expect(moverNaGrade(t, 5, 'baixo', 8)).toBe(9); // linha curta: para no último item
    expect(moverNaGrade(t, 9, 'baixo', 8)).toBe(11); // coluna 1 da seção seguinte
    expect(moverNaGrade(t, 8, 'baixo', 8)).toBe(10);
    expect(moverNaGrade(t, 12, 'baixo', 8)).toBe(12); // última linha: fica
    expect(moverNaGrade(t, 13, 'cima', 8)).toBe(9); // coluna 3 vira o último da linha curta de cima
    expect(moverNaGrade(t, 10, 'cima', 8)).toBe(8);
    expect(moverNaGrade(t, 9, 'cima', 8)).toBe(1);
    expect(moverNaGrade(t, 2, 'cima', 8)).toBe(-1); // primeira linha: volta para a busca
  });
});

function Campo({ inicial = '' }: { inicial?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [texto, setTexto] = useState(inicial);
  return (
    <>
      <textarea ref={ref} aria-label="Mensagem" value={texto} onChange={e => setTexto(e.target.value)} />
      <SeletorEmoji campo={ref} valor={texto} aoMudar={setTexto} />
    </>
  );
}

const ativo = () => document.activeElement as HTMLElement;

describe('SeletorEmoji', () => {
  it('teclado: abre com foco na busca, navega, insere no cursor e Esc devolve o foco ao campo', async () => {
    render(<Campo inicial="Bom dia" />);
    const campo = screen.getByLabelText('Mensagem') as HTMLTextAreaElement;
    campo.focus();
    campo.setSelectionRange(3, 3);

    // Enter ou espaço num botão viram clique no navegador.
    const botao = screen.getByRole('button', { name: 'Inserir emoji' });
    expect(botao).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(botao);
    expect(screen.getByRole('dialog', { name: 'Emojis' })).toBeInTheDocument();
    const busca = screen.getByLabelText('Buscar emoji');
    expect(ativo()).toBe(busca);

    fireEvent.keyDown(busca, { key: 'ArrowDown' });
    expect(ativo()).toHaveAccessibleName('joinha');
    expect(ativo()).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(ativo(), { key: 'ArrowRight' });
    expect(ativo()).toHaveAccessibleName('mãos juntas');
    fireEvent.keyDown(ativo(), { key: 'ArrowDown' });
    expect(ativo()).toHaveAccessibleName('marca de verificação');

    fireEvent.click(ativo());
    expect(campo.value).toBe('Bom✅ dia');
    expect(screen.getByRole('dialog', { name: 'Emojis' })).toBeInTheDocument(); // continua aberto para mais um

    // Duas setas para cima voltam para a busca; busca + Enter insere o primeiro resultado depois do anterior.
    fireEvent.keyDown(ativo(), { key: 'ArrowUp' });
    fireEvent.keyDown(ativo(), { key: 'ArrowUp' });
    expect(ativo()).toBe(busca);
    fireEvent.change(busca, { target: { value: 'obrigado' } });
    fireEvent.keyDown(busca, { key: 'Enter' });
    expect(campo.value).toBe('Bom✅🙏 dia');

    fireEvent.keyDown(ativo(), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Emojis' })).not.toBeInTheDocument();
    // O Radix devolve o foco logo depois de desmontar o seletor (próxima volta do laço de eventos).
    await waitFor(() => expect(ativo()).toBe(campo));
    expect(campo.selectionStart).toBe('Bom✅🙏'.length);
    expect(campo.selectionEnd).toBe('Bom✅🙏'.length);
  });

  it('categoria leva ao primeiro emoji dela; busca sem resultado explica', () => {
    render(<Campo />);
    fireEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trabalho e objetos' }));
    expect(ativo()).toHaveAccessibleName('balança');
    expect(screen.getByRole('button', { name: 'Trabalho e objetos' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByLabelText('Buscar emoji'), { target: { value: 'xyzqwe' } });
    expect(screen.getByText(/Nenhum emoji encontrado para “xyzqwe”/)).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Categorias de emoji' })).not.toBeInTheDocument();
  });

  it('campo vazio e nunca focado: o emoji vai para o fim e o leitor de tela é avisado', () => {
    render(<Campo />);
    fireEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trabalho e objetos' }));
    fireEvent.click(ativo());
    expect((screen.getByLabelText('Mensagem') as HTMLTextAreaElement).value).toBe('⚖️');
    expect(screen.getByText(/balança inserido/)).toBeInTheDocument();
  });
});
