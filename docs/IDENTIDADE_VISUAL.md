# Identidade visual do MANAGER ADV

Definida pela Dra. Carolina em 27/11/2026. Vale para todo desenvolvimento futuro. Se outro documento disser algo
diferente sobre cores ou marca, este prevalece.

## Nome e logo

- O nome da plataforma é sempre **MANAGER ADV**. Não usar "CS", "CS Lawyers" ou "CS Lawyers | Advocacia" como nome do
  sistema (títulos de aba, cabeçalho, login, manifesto, ícone).
- A logo oficial (quadro turquesa com "CS" em serifa branca e moldura preta) é só o **símbolo visual**. Não redesenhar,
  recolorir, cortar o desenho, trocar a fonte nem mudar a proporção (1029 × 1230).
- Arquivos:
  - `src/assets/brand/manager-adv-logo-original.webp`: arquivo recebido, sem alteração.
  - `src/assets/brand/manager-adv-logo.png`: o mesmo desenho, só sem a margem branca externa, 301 × 360 px. É o que a
    interface importa (`import logo from '@/assets/brand/manager-adv-logo.png'`, classe `.brand-logo`, definir só a
    altura).
  - `public/favicon.ico` (16/32/48), `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`
    (fundo branco) e `public/site.webmanifest`: a logo centralizada num quadrado, sem distorção.
- Uso atual: topo do menu lateral (logo + "MANAGER ADV" em EB Garamond), painel esquerdo do login (logo + nome), favicon e
  ícone do aplicativo.
- "CS Lawyers | Advocacia" continua sendo o nome do **escritório**: aparece onde o texto fala do escritório (descrição,
  "assistente virtual CS Lawyers", "Mensagens oficiais (CS Lawyers)", o cartão "CS Lawyers | Advocacia · Escritório" no
  menu e o início da trilha da página), nas mensagens aos clientes e no papel timbrado das petições. Isso não muda o
  nome da plataforma.

## Cor principal: paleta Teal Ocean

Desde 03/12/2026 a cor institucional é a paleta **Teal Ocean**, no lugar do turquesa da logo (`#00C9CB`, com `#017F80`
para ação). Foi só uma troca de cor: layout, tipografia, componentes e funcionalidades ficaram iguais. A logo CS
continua com o turquesa original dela, porque a imagem oficial não se recolore.

| Tom | HEX | Papel |
|---|---|---|
| Teal escuro | `#0B6B6E` | Primário institucional: botões, links, foco, checkbox, interruptor e aba ativa |
| Teal profundo | `#062C30` | Hover do botão primário, menu lateral, painel do login |
| Teal intermediário | `#0FA3A8` | Acento do primário: gráficos e barra de carregamento |
| Turquesa | `#2ED4C7` | Destaque sobre fundo escuro (ícone do item ativo do menu, foco no menu) |
| Turquesa suave | `#82ECE4` | Realce de hover discreto (alça de largura) |
| Teal claro | `#D9FAF6` | Fundo suave: bolha enviada, hover do botão secundário |

Os seis tons ocupam passos da escala que já existia em `src/styles.css` (o nome `--turquoise-*` ficou para não mexer
nos componentes). Os outros cinco passos foram interpolados em OKLCH entre os vizinhos dados, para hover, seleção e
fundos suaves terem tons diferentes entre si:

| Token | HEX | Contraste com branco | Uso |
|---|---|---|---|
| `--turquoise-50` | `#EEFDFB` (derivado) | — | `--accent`, `--secondary`, `--brand-pale`, `--info-soft`: hover de menus e botões fantasma, fundo de informação |
| `--turquoise-100` | `#D9FAF6` | — | Bolha de mensagem enviada, hover do botão secundário |
| `--turquoise-200` | `#B1F3ED` (derivado) | — | Seleção de texto, borda de informação, borda do botão contornado no hover |
| `--turquoise-300` | `#82ECE4` | — | Alça de largura no hover |
| `--turquoise-400` | `#5FE0D6` (derivado) | — | Reserva |
| `--turquoise-500` | `#2ED4C7` | 1,9:1 | `--brand`, `--sidebar-primary`, `--sidebar-ring`: destaque sobre o menu escuro (8,1:1 sobre `#062C30`) |
| `--turquoise-600` | `#0FA3A8` | 3,1:1 | Gráficos (`--chart-1`) e barra de carregamento do cabeçalho |
| `--turquoise-700` | `#0B6B6E` | 6,3:1 | **Ação**: `--primary`, `--ring`, `--brand-strong` (botões, links, foco, checkbox, interruptor, progresso, aba ativa) |
| `--turquoise-800` | `#0A5559` (derivado) | 8,6:1 | Texto de informação (`--info-soft-foreground`), avatar da pessoa conectada, `--avatar-7` |
| `--turquoise-900` | `#084044` (derivado) | 11,5:1 | Texto sobre os fundos claros (`--secondary-foreground`, `--accent-foreground`); `--chart-5` |
| `--turquoise-950` | `#062C30` | 14,9:1 | `--primary-hover`, menu lateral (`--sidebar`), painel do login (`--petrol`), `theme-color` |

Estados: repouso `#0B6B6E`, hover `#062C30`, foco com anel `#0B6B6E` (6,0:1 sobre o fundo da página), seleção de texto
`#B1F3ED`, fundos suaves `#EEFDFB`/`#D9FAF6`, desativado em cinza (`graphite-200`, sem teal).

Regra de contraste: `#2ED4C7` e `#0FA3A8` não servem para texto sobre fundo claro (1,9:1 e 3,1:1). Texto e indicador
único em fundo claro usam `--primary`/`--brand-strong` (`#0B6B6E`). Sobre o menu escuro, `#2ED4C7` é a cor de destaque.
Todos os pares em uso foram conferidos (WCAG 2.x) e nenhum ficou abaixo do mínimo; o novo primário, mais fechado,
também corrigiu pares que antes ficavam abaixo de 4,5:1 (primário sobre `graphite-50`, sobre `muted` e sobre a bolha).

Menu lateral sobre `#062C30`: `--sidebar-foreground #DBEDF0` (12,3:1), `--sidebar-muted #93B3B7` (6,6:1),
`--sidebar-accent` (hover), `--sidebar-active #154449` (item ativo, texto branco 10,7:1), `--sidebar-border #2B4346`,
`--sidebar-line #335559`. São os tons anteriores com a mesma luminosidade e croma, no matiz do `#062C30`. Desde
06/12/2026 o hover é branco a 6% (antes `#15383C`) e o item aberto ganha a pílula do Váltrio em `--sx-accent` com texto
branco (6,28:1).

As sombras (`--shadow-*`, balões da conversa) usam o teal profundo translúcido (`rgb(6 44 48 / x%)`), como antes usavam
o `#082B2B`.

## Camada do Váltrio ADV (06/12/2026)

O front-end do Váltrio ADV foi convertido para o MANAGER ADV (`REDESENHO_VALTRIO_2026-12-06.md`). Cada papel de cor
dele virou um token `--sx-*` em `src/styles.css`, apontando para a escala acima; nenhuma cor do Váltrio (azul) entrou.

| Token | Valor | Uso |
|---|---|---|
| `--sx-canvas` | `--graphite-50` | fundo da área de trabalho (`--background`), hover de linha |
| `--sx-ink`, `--sx-ink-2` | `--turquoise-950`, `--turquoise-900` | texto principal (`--foreground`), aba ativa escura, títulos |
| `--sx-muted`, `--sx-subtle` | `--graphite-600`, `--graphite-400` | texto secundário; ícones apagados (`--sx-subtle` nunca em texto) |
| `--sx-accent`, `--sx-accent-ink` | `--turquoise-700`, `--turquoise-800` | botão principal, aba ativa, pílulas; texto de destaque sobre fundo claro |
| `--sx-mid`, `--sx-glow`, `--sx-soft`, `--sx-pale` | `--turquoise-600/500/300/200` | gráficos, brilho e textos de destaque sobre o escuro |
| `--sx-tint`, `--sx-tint-2` | `--turquoise-100`, `--turquoise-50` | fundos suaves (botão secundário, etiquetas, item aberto da lista) |
| `--sx-line`, `--sx-line-strong` | `--graphite-200`, `--graphite-300` | bordas de painel e de botão contornado |
| `--sx-deep`, `--sx-night` | `#041F22`, `#031719` | fim do degradê do menu e do resumo do dia; sombra profunda de diálogo e gaveta |
| `--sx-white` | `#FFFFFF` | texto sobre o escuro |

Também mudaram: `--secondary` passou a `--turquoise-100` com texto `--turquoise-800`; `--sidebar-accent` (hover do
menu) passou a branco a 6% sobre o teal profundo; `--overlay` passou a `rgb(3 23 25 / 55%)`. Raios: `--radius` de
12px (botões e campos 10px, `rounded-sm` 8px), `--radius-painel` 20px e `--radius-indicador` 18px.

Contraste dos pares novos (WCAG 2.x): `--sx-accent` sobre `--sx-tint` 5,67:1; `--sx-accent-ink` sobre `--sx-tint`
7,72:1; branco sobre `--sx-accent` 6,28:1; branco a 80% (contagem dentro da aba ativa) sobre `--sx-accent` 4,64:1;
`--sx-muted` sobre `--sx-canvas` 5,50:1 e sobre branco 5,95:1; `--sx-ink` sobre `--sx-canvas` 13,74:1; branco a 75%
sobre `--sx-deep` 10:1; `--sx-glow` sobre `--sx-deep` 9,28:1. Nenhum par de texto ficou abaixo de 4,5:1.

Tipografia: desde 06/12/2026 os títulos de página e de diálogo usam Inter de peso médio, como no Váltrio. EB Garamond
fica no nome "MANAGER ADV" ao lado da logo e no texto das petições (decisão pendente da Dra., no registro da rodada).

## Neutros (branco, cinza e grafite)

Cinzas com um toque mínimo do matiz da marca: `--graphite-25 #F7FBFB` · `50 #F1F7F7` (fundo) · `100 #E8F0EF`
(`--muted`) · `200 #D8E2E2` (bordas) · `300 #C2CDCD` · `400 #95A1A1` · `500 #717D7D` · `600 #5A6666` (texto
secundário, 5,5:1 no fundo) · `700 #3F4A4A` · `800 #2A3232` · `900 #192020` (texto principal, 15,3:1). Superfícies de
trabalho em branco `#FFFFFF`. Borda de campo `--input #7D8989` (3,6:1, para o campo ser identificável).

## Cores semânticas (preservadas)

Sucesso `oklch(0.53 0.13 145)` · erro `oklch(0.52 0.19 27)` · alerta/pendência em **âmbar suave**: fundo `#FDEFC9`,
texto `#6B4500` (7,4:1), borda `#F0C873`, indicador `#E9A23B`. O amarelo `#FFE600` foi aposentado a pedido da Dra.
(27/11/2026: "evite amarelos extremamente saturados"). Cada semântica tem versão sólida e suave; detalhes em
`DESIGN_SYSTEM.md`. Não substituir por teal. Os badges do menu mantêm a cor própria também no item ativo. A troca para
o Teal Ocean não mexeu em nenhuma delas, nem no azul dos tiques de "lida" do WhatsApp.

## Onde cada coisa vive

- Todos os valores ficam em `src/styles.css` (`:root` e o mapeamento `@theme inline`, que gera as classes
  `bg-turquoise-700`, `text-brand-strong`, `bg-graphite-50`, `text-sidebar-muted` etc.).
- Componentes usam tokens semânticos (`bg-primary`, `text-muted-foreground`, `border-border`, `bg-brand`,
  `var(--avatar-n)`, `var(--zap-*)`). **Nenhum HEX solto em componente**: se faltar uma cor, crie o token em
  `src/styles.css` e documente aqui.
- Conversa do Atendimento: formato do WhatsApp nas cores do Manager ADV (`--zap-*` dentro de `.attendance-chat`); só os
  tiques azuis de "lida" seguem a convenção do WhatsApp.
- Avatares de iniciais: `--avatar-1` a `--avatar-8`.

## Exceção deliberada: peças jurídicas

A prévia Visual Law e o DOCX das petições usam `--document-aqua #00ACA7` e o timbre "CS LAWYERS | ADVOCACIA". São
documentos do escritório entregues à Justiça, não telas da plataforma, e o padrão vem dos prompts jurídicos
(`src/lib/legal/visual-law.ts`, `src/lib/legal/prompts/`). Mudar isso exige pedido da Dra. A troca para o Teal Ocean
(03/12/2026) não incluiu as petições: o pedido não as menciona, então elas continuam com o aqua `#00ACA7`.

## Pendências fora desta atualização

- Petições Visual Law/DOCX no aqua `#00ACA7`: passar para o Teal Ocean só se a Dra. pedir.
- Papel de parede da conversa (`src/assets/atendimento-wallpaper.webp`), que parece ser arte do WhatsApp: troca ainda
  depende de decisão.
- Tokens `.dark` (modo escuro) não usados: não foram adaptados (nenhuma tela aplica a classe `.dark`).
- Barra da demonstração local (`tools/demo-navegador/spa/main.tsx`) ainda usa as cores antigas; é ferramenta de
  desenvolvimento, não aparece no sistema.
