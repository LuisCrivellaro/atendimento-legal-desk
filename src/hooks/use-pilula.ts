import { useLayoutEffect, useRef, useState } from "react";

export type PosicaoPilula = { x: number; y: number; w: number; h: number };

/**
 * Pílula que desliza até o item escolhido (sx-chips-pill do Váltrio): mede o item ativo dentro do contêiner e devolve a
 * posição para um `transform`. Mede pelos offsets, que ignoram transform: com getBoundingClientRect a pílula ficava fora
 * do lugar enquanto o item ainda entrava animado. Sem medida (primeiro quadro, item escondido) devolve null e o item
 * ativo usa o próprio fundo.
 */
export function usePilula<T extends HTMLElement>(seletorAtivo: string, deps: readonly unknown[]) {
  const ref = useRef<T | null>(null);
  const [pos, setPos] = useState<PosicaoPilula | null>(null);
  useLayoutEffect(() => {
    const raiz = ref.current;
    if (!raiz) return;
    const medir = () => {
      const alvo = raiz.querySelector<HTMLElement>(seletorAtivo);
      if (!alvo || !alvo.offsetWidth) {
        setPos(null);
        return;
      }
      let x = 0;
      let y = 0;
      let no: HTMLElement | null = alvo;
      while (no && no !== raiz) {
        x += no.offsetLeft;
        y += no.offsetTop;
        no = no.offsetParent as HTMLElement | null;
      }
      if (no !== raiz) return;
      const novo = { x, y, w: alvo.offsetWidth, h: alvo.offsetHeight };
      setPos((p) => (p && p.x === novo.x && p.y === novo.y && p.w === novo.w && p.h === novo.h ? p : novo));
    };
    medir();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    ro?.observe(raiz);
    Array.from(raiz.children).forEach((filho) => ro?.observe(filho));
    return () => ro?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seletorAtivo, ...deps]);
  return { ref, pos };
}
