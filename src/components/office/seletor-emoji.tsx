import { useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Briefcase, Hand, Heart, Leaf, PartyPopper, Search, Smile, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { CATEGORIAS_EMOJI, buscarEmojis, inserirNoCursor, moverNaGrade, type CategoriaEmoji, type DirecaoGrade, type Emoji } from '@/lib/atendimento/emojis';

/** Colunas da grade (precisa bater com `grid-cols-8`). */
const COLUNAS = 8;

const ICONE_CATEGORIA: Record<CategoriaEmoji['id'], typeof Star> = {
  frequentes: Star, rostos: Smile, gestos: Hand, simbolos: Heart, trabalho: Briefcase, natureza: Leaf, comemoracao: PartyPopper,
};

const TECLAS: Record<string, DirecaoGrade> = {
  ArrowLeft: 'esquerda', ArrowRight: 'direita', ArrowUp: 'cima', ArrowDown: 'baixo', Home: 'inicio', End: 'fim',
};

interface Secao { id: string; rotulo: string; itens: Emoji[] }

/**
 * Seletor de emoji do campo de resposta do Atendimento (07/12/2026). Lista própria em português (`emojis.ts`), sem
 * biblioteca. O emoji entra onde estava o cursor do campo, sem apagar nada, e o seletor continua aberto para mais de
 * um. Teclado: o botão abre com Enter ou espaço e o foco vai para a busca; seta para baixo entra na grade; setas,
 * Home e End navegam; Enter ou espaço insere; Esc fecha e devolve o foco ao campo, com o cursor depois do último
 * emoji. O emoji vai como texto Unicode pelo envio de sempre.
 */
export function SeletorEmoji({ campo, valor, aoMudar, desabilitado }: {
  campo: RefObject<HTMLTextAreaElement | null>;
  valor: string;
  aoMudar: (texto: string) => void;
  desabilitado?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState('');
  const [foco, setFoco] = useState(0);
  const [ativa, setAtiva] = useState<string>(CATEGORIAS_EMOJI[0]!.id);
  const [anuncio, setAnuncio] = useState('');
  const busca = useRef<HTMLInputElement>(null);
  const grade = useRef<HTMLDivElement>(null);
  const posicao = useRef<{ inicio: number | null; fim: number | null }>({ inicio: null, fim: null });
  const valorAtual = useRef(valor);
  valorAtual.current = valor;
  // Fechou por Esc, pelo botão ou depois de inserir: o foco volta ao campo. Clique fora: fica onde a pessoa clicou.
  const devolverFoco = useRef(true);

  const secoes = useMemo<Secao[]>(
    () => (termo.trim() ? [{ id: 'resultados', rotulo: 'Resultados', itens: buscarEmojis(termo) }] : CATEGORIAS_EMOJI),
    [termo],
  );
  const tamanhos = secoes.map(s => s.itens.length);
  const total = tamanhos.reduce((a, b) => a + b, 0);
  const inicioSecao = (i: number) => tamanhos.slice(0, i).reduce((a, b) => a + b, 0);

  const mudarAberto = (v: boolean) => {
    if (v) {
      const ta = campo.current;
      posicao.current = { inicio: ta ? ta.selectionStart : null, fim: ta ? ta.selectionEnd : null };
      devolverFoco.current = true;
      setTermo('');
      setFoco(0);
      setAtiva(CATEGORIAS_EMOJI[0]!.id);
      setAnuncio('');
    }
    setAberto(v);
  };

  const inserir = (emoji: Emoji) => {
    const r = inserirNoCursor(valorAtual.current, posicao.current.inicio, posicao.current.fim, emoji.e);
    valorAtual.current = r.texto;
    posicao.current = { inicio: r.cursor, fim: r.cursor };
    aoMudar(r.texto);
    // Alterna um caractere invisível para o leitor de tela anunciar também o mesmo emoji duas vezes seguidas.
    setAnuncio(a => `${emoji.n} inserido${a.endsWith('​') ? '' : '​'}`);
  };

  const focarItem = (i: number) => {
    if (i < 0 || i >= total) return;
    setFoco(i);
    const el = grade.current?.querySelector<HTMLButtonElement>(`[data-indice="${i}"]`);
    el?.focus();
    el?.scrollIntoView?.({ block: 'nearest' });
  };

  const teclaBusca = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && total) { e.preventDefault(); focarItem(0); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const primeiro = secoes[0]?.itens[0];
      if (termo.trim() && primeiro) inserir(primeiro);
    }
  };

  const teclaGrade = (e: KeyboardEvent<HTMLDivElement>) => {
    const direcao = TECLAS[e.key];
    const atual = Number((e.target as HTMLElement).dataset['indice']);
    if (!direcao || !Number.isInteger(atual)) return;
    e.preventDefault();
    const proximo = moverNaGrade(tamanhos, atual, direcao, COLUNAS);
    if (proximo < 0) { busca.current?.focus(); return; }
    focarItem(proximo);
  };

  const irParaCategoria = (id: string) => {
    const i = secoes.findIndex(s => s.id === id);
    if (i < 0) return;
    setAtiva(id);
    grade.current?.querySelector(`[data-secao="${id}"]`)?.scrollIntoView?.({ block: 'start' });
    focarItem(inicioSecao(i));
  };

  const fecharFoco = (e: Event) => {
    e.preventDefault();
    const ta = campo.current;
    if (!devolverFoco.current || !ta) return;
    const p = posicao.current.fim ?? ta.value.length;
    ta.focus();
    ta.setSelectionRange(p, p);
    // O valor novo do campo pode chegar depois deste quadro; repõe o cursor quando ele chegar.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (document.activeElement === ta) ta.setSelectionRange(p, p); });
  };

  let indice = 0;
  return (
    <Popover open={aberto} onOpenChange={mudarAberto}>
      <PopoverTrigger asChild>
        <Button type="button" size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Inserir emoji" title="Inserir emoji" disabled={desabilitado}><Smile /></Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" collisionPadding={8} aria-label="Emojis" className="w-80 max-w-[92vw] p-0"
        onOpenAutoFocus={e => { e.preventDefault(); busca.current?.focus(); }}
        onCloseAutoFocus={fecharFoco}
        onEscapeKeyDown={() => { devolverFoco.current = true; }}
        onPointerDownOutside={() => { devolverFoco.current = false; }}>
        <div className="border-b p-2">
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input ref={busca} type="text" aria-label="Buscar emoji" placeholder="Buscar emoji…" autoComplete="off" spellCheck={false} value={termo}
              onChange={e => { setTermo(e.target.value); setFoco(0); }} onKeyDown={teclaBusca} className="h-9 pl-8 text-sm" />
          </div>
          {!termo.trim() && (
            <div className="mt-2 flex items-center justify-between" role="toolbar" aria-label="Categorias de emoji">
              {CATEGORIAS_EMOJI.map(c => {
                const Icone = ICONE_CATEGORIA[c.id];
                return (
                  <button key={c.id} type="button" aria-label={c.rotulo} title={c.rotulo} aria-pressed={ativa === c.id} onClick={() => irParaCategoria(c.id)}
                    className={cn('flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-[var(--motion-quick)] hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      ativa === c.id && 'bg-secondary text-foreground')}>
                    <Icone aria-hidden="true" className="size-4" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div ref={grade} onKeyDown={teclaGrade} className="max-h-64 overflow-y-auto overscroll-contain px-2 pb-2">
          {total === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">Nenhum emoji encontrado para “{termo.trim()}”. Tente outra palavra, como “sorriso” ou “documento”.</p>
          ) : secoes.map(s => {
            if (!s.itens.length) return null;
            return (
              <div key={s.id} role="group" aria-labelledby={`emoji-secao-${s.id}`} data-secao={s.id}>
                <p id={`emoji-secao-${s.id}`} className="sticky top-0 z-10 bg-popover px-1 pb-1 pt-2 text-xs font-medium text-muted-foreground">{s.rotulo}</p>
                <div className="grid grid-cols-8 gap-0.5">
                  {s.itens.map(emoji => {
                    const i = indice++;
                    return (
                      <button key={`${s.id}-${emoji.e}`} type="button" data-indice={i} tabIndex={i === foco ? 0 : -1} aria-label={emoji.n} title={emoji.n}
                        onClick={() => inserir(emoji)} onFocus={() => { setFoco(i); if (s.id !== 'resultados') setAtiva(s.id); }}
                        className="emoji-glifo flex size-8 cursor-pointer items-center justify-center rounded-md transition-colors duration-[var(--motion-quick)] hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {emoji.e}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <p className="sr-only" aria-live="polite">{anuncio}</p>
      </PopoverContent>
    </Popover>
  );
}
