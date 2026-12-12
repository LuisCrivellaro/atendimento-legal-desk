# Padrão de movimento do MANAGER ADV (12/12/2026)

Rodada pedida pela equipe: só animações, transições e microinterações, com o Váltrio ADV (`ValtrioADV-OG`) como
referência direta. A rodada de 06/12 trouxe o visual do Váltrio; esta trouxe o movimento, num padrão único. Feita na
`main` local, sem commit, **não enviada ao GitHub e não publicada**.

## Limites

- Só a camada de movimento. Cores, tipografia, espaçamentos, estrutura das telas, textos, funcionalidades, regras de
  negócio, banco, login, permissões, Anne e integrações (UltraMsg, ProJuris, Google) não mudaram.
- Nenhuma dependência nova. O Váltrio usa `motion` (motion.dev) só na landing; a demonstração `/sistema`, que é a
  referência do sistema, anima com CSS e a Web Animations API. Aqui bastaram CSS, Tailwind e o `tw-animate-css`, que
  já estava no projeto.
- Nada de 3D, parallax, flutuação ou movimento contínuo. Nada anima a cada mensagem nova ou atualização em tempo real.

## O que o Váltrio faz (levantamento)

Fontes: `apps/site/src/styles/global.css`, `app.css`, `app-modulos.css`, `scripts/sx/ui.ts`, `scripts/sistema.ts`,
`packages/ui` (shadcn/Radix) e `docs/design-system.md`.

| Item | Váltrio |
|---|---|
| Durações | `--dur-fast` 150ms, `--dur-base` 240ms, `--dur-slow` 600ms; vários valores soltos de 300–1100ms nos módulos |
| Curvas | `--ease-out-expo` `cubic-bezier(0.16, 1, 0.3, 1)` e `--ease-out-quart` `cubic-bezier(0.25, 1, 0.5, 1)` |
| Clique | `:active` com escala 0,94 (botões de ícone), 0,96 (ações) e 0,97 (botões claros) |
| Entrada | Blocos com 14px de subida, desfoque e 800ms; cartões com 10px e escala 0,98 em 500–600ms, escalonados de 50–80ms |
| Indicadores | Pílula do menu, das abas e dos filtros deslizando em 500ms (expo) |
| Menu no celular | Gaveta em 450ms (expo) com fundo em 300ms |
| Listas | FLIP de 500–700ms ao reordenar; saída com 24px e escala 0,98 em 320ms |
| Ambiente | Brilho do menu e orbes do resumo em deriva (11–14s, infinito), grade correndo (20s), ícones com brilho pulsando (2,6s, infinito), pontos "ao vivo" pulsando sem parar |
| Overlays (shadcn) | `animate-in`/`animate-out` com fade, zoom 95% e 8px de deslize |
| Movimento reduzido | Tudo para no estado final |

Ficaram de fora: tudo que roda em loop, o desfoque na entrada, as durações acima de 600ms, a coreografia longa de
abertura de tela e o FLIP (as listas do MANAGER ADV não reordenam por ação da pessoa; a lista do Atendimento reordena
por tempo real, que não deve animar).

## O padrão

Tudo em `src/styles/movimento.css` (importado por `src/styles.css`).

| Token | Valor | Uso |
|---|---|---|
| `--motion-fast` | 150ms | Hover, cor, pressionar, tooltip, menus, popovers, select |
| `--motion-base` | 240ms | Modal, gaveta, abas, recolher/expandir, entrada de conteúdo, troca de tela, menu lateral |
| `--motion-slow` | 600ms | Só o que se desenha uma vez: anel e barras do Painel, linha do tempo |
| `--motion-fast-out` / `--motion-base-out` | 110ms / 180ms | Saídas (≈75% da entrada) |
| `--ease-out-expo` | `cubic-bezier(0.16, 1, 0.3, 1)` | O que entra ou muda de lugar (sobreposições, indicadores) |
| `--ease-out-quart` | `cubic-bezier(0.25, 1, 0.5, 1)` | Mudança de estado (hover, interruptor, elevação, saídas) |
| `--ease-in-quart` | `cubic-bezier(0.5, 0, 0.75, 0)` | Saída da gaveta e do conteúdo na troca de tela |
| `--press-scale` | 0.97 | Clique em botões e ações compactas |
| `--motion-rise` | 6px | Subida da entrada de conteúdo |
| `--motion-stagger` | 30ms | Intervalo entre itens que entram juntos (no máximo 6) |

Os nomes de 27/11 (`--motion-quick`, `--motion-panel`, `--motion-view`, `--ease-out` etc.) continuam e apontam para a
escala nova. No Tailwind: `duration-(--motion-fast)`, `ease-(--ease-out-quart)`, `ease-expo`, `ease-quart`,
`active:scale-(--press-scale)`.

Utilitários:

| Classe | O que faz |
|---|---|
| `mv-entrada` | Fade + 6px em 240ms (expo). `entrada-suave` é o nome antigo e continua |
| `mv-aparecer` | Só fade |
| `mv-clicavel` | Hover de cor e aperto de 0,97 no clique, para clicável sem componente próprio |
| `mv-elevar` | Cartão sobe 2px no hover, com a sombra do Váltrio |
| `mv-surgir` | Menus, popovers, select e dicas: 150ms (expo) ao abrir, 110ms ao fechar |
| `mv-modal` | Modais e confirmações: 240ms ao abrir, 150ms ao fechar |
| `mv-gaveta` | Gavetas (ficha aberta, menu no celular, painel do cliente): 240ms ao abrir, 180ms ao fechar |
| `mv-recolhivel` | Altura e opacidade do conteúdo do `Collapsible` do Radix |

## O que mudou, por lugar

| Lugar | Antes | Depois |
|---|---|---|
| Botões (`ui/button`) | Escala 0,97 sem transição (a transição listava `transform`, e o Tailwind 4 usa a propriedade `scale`) | Aperto de 0,97 em 150ms (quart) |
| Botões do Váltrio (ícone, `sx-btn-*`, `sx-act`, filtros por etapa) | 0,94–0,97, transição de 240ms | 0,97 em 150ms |
| Modais e confirmações | 200ms, zoom de 95% | 240ms (expo), zoom de 97%; saem em 150ms |
| Menus, popovers, select, dicas | 150ms com `ease` | 150ms (expo), zoom de 97%; saem em 110ms |
| Gavetas | 200/150ms `ease-in-out` | 240ms (expo) / 180ms |
| Abas | Pílula em 500ms; conteúdo trocava seco | Pílula em 240ms (expo); painel novo entra com fade + 6px |
| Recolher/expandir (`SecaoRecolhivel`, `<details>`) | Altura em 200ms; `<details>` abria seco | 240ms (expo) com fade; `<details>` anima nos navegadores que sabem animar até `auto` (Chrome/Edge), nos outros abre direto |
| Menu lateral | Recolher em 200ms linear; pílula do item ativo em 500ms; ícone girava 4° no hover | 240ms (quart); pílula em 240ms (expo); ícone só cresce 8% |
| Troca de tela | Saída 150ms, entrada 320ms | Saída 110ms, entrada 240ms (fade + 6px) |
| Entrada do Painel (`data-enter`) | 800ms com desfoque e até 600ms de espera (até ~1,4s) | 240ms, ordem mantida, no máximo 120ms de espera |
| Cartões, prazos, agenda, atividade, linha do tempo | 500–600ms, escala 0,98, espera de até ~700ms | 240ms, 30ms entre itens (no máximo 6) |
| Linhas de tabela (`.tabela-dados`) | 500ms, espera de até 300ms | 240ms, espera de até 150ms |
| Hover de cartões e indicadores | Sobe 3px em 400ms | Sobe 2px em 240ms |
| Anel, minigráfico e barras do Painel | 0,9–1,8s com espera de até 800ms | 600ms (expo) com espera de 120ms |
| Brilho do menu, orbes e grade do resumo, ícone do cabeçalho das telas, coluna "Hoje" | Em loop, sem parar | Parados (o desenho continua igual) |
| Pontos "ao vivo" e anel da Anne | Pulsavam sem parar | Duas ondas quando o estado aparece, depois param |
| Esqueleto de carregamento | Aparecia na hora | Aparece depois de 120ms (a resposta rápida não pisca) |
| Mensagens da conversa | A mensagem que chegava ou era enviada entrava com fade + 6px | Aparecem paradas |
| Centro de avisos | Cada aviso entrava animado, inclusive o que chegava com a lista aberta | A lista anima uma vez ao expandir |
| Filtros ativos (`ChipsFiltro`) | Apareciam secos | Etiqueta nova entra com fade + 6px |
| Durações soltas nas telas (`duration-150/200/300`) | Valores fixos | Tokens |

## Movimento reduzido

Com `prefers-reduced-motion: reduce`, `--press-scale` vira 1, `--motion-rise` vira 0 e toda animação e transição vai
ao estado final na hora (regra global, agora em `movimento.css`). A barra de navegação fica parada com "Carregando".
Nenhum conteúdo depende de animação para aparecer.

## Como foi conferido

- Demonstração local (porta 8090), no navegador do app: tokens no CSS compilado; nenhuma animação infinita no Painel;
  menu lateral recolhendo e abrindo em ~240ms (largura amostrada quadro a quadro); paleta Ctrl+K entrando em 240ms
  (expo, 97%) e saindo em 150ms; ficha de cliente em gaveta com 240ms (expo); aba do painel do cliente com fade + 6px;
  mensagem enviada na conversa sem animação; menu em gaveta no celular (375×812) com 240ms.
- `tools/demo-navegador/auditar-responsivo.mjs` em 375×812, 360×780 e 768×1024 com toque, nas 13 telas do menu.
- Tipos (`tsc --noEmit`), suíte completa (194 arquivos, 2.913 testes) e build. O `vite build` normal falha no Windows
  pelo plugin da Lovable (problema conhecido, ver `DESEMPENHO_2026-12-02.md`); o build foi feito com a configuração sem
  esse plugin e o CSS de produção sai com as regras aninhadas já achatadas.
- `docs/FUNCTIONAL_INVENTORY.md`: nenhuma função mudou; seção nova sem ❌.

## Limitações

- Não conferido num celular de verdade nem no Safari. Lá, o `<details>` abre sem animação (o Safari ainda não anima
  até `auto`), o que é o comportamento de antes.
- Os avisos (Sonner) mantêm a animação da própria biblioteca (cerca de 400ms), que não lê os tokens.
- O FLIP do Váltrio (reordenar com deslize) não entrou: no Atendimento a reordenação vem do tempo real.

## Decisões da equipe

1. Se o anel da Anne e os pontos "ao vivo" devem pulsar sempre, como antes (hoje: duas ondas e param).
2. Se o brilho do menu e os orbes do resumo do Painel devem voltar a se mover devagar (hoje: parados).
