# Design system do MANAGER ADV (implementado)

Versão do redesenho completo de 27/11/2026, atualizada no refinamento de 01/12/2026 (`REFINAMENTO_UI_2026-12-01.md`) e na camada do Váltrio ADV de 06/12/2026 (seção logo abaixo, que prevalece). Tudo o que está aqui existe no código: tokens em `src/styles.css`,
componentes base em `src/components/ui/`, estrutura em `src/routes/_authenticated/route.tsx`,
`src/components/app-sidebar.tsx` e `src/components/office/shared.tsx`. A pesquisa e as justificativas da Etapa 02
estão em `research/DESIGN_SYSTEM.md`; as regras de marca, em `IDENTIDADE_VISUAL.md` (que prevalece).

Regra geral: **nenhuma cor, tamanho ou sombra solta em componente**. Se faltar um valor, crie o token em
`src/styles.css`, registre no `@theme inline` e documente aqui.

## Camada do Váltrio ADV (06/12/2026), que prevalece sobre as seções abaixo

Registro em `REDESENHO_VALTRIO_2026-12-06.md`; tokens e contraste em `IDENTIDADE_VISUAL.md` ("Camada do Váltrio ADV").
As classes do Váltrio foram portadas com o prefixo original `sx-` para `src/styles/valtrio.css` (importado por
`styles.css`); os componentes base em `src/components/ui/` foram ajustados para o mesmo visual.

| Peça | Padrão |
|---|---|
| Cores | Papéis do Váltrio em tokens `--sx-*` (canvas, ink, muted, accent, accent-ink, glow, tint, line…), todos apontando para a escala Teal Ocean. Fundo da área de trabalho `--sx-canvas` (`graphite-50`) |
| Tipografia | h1/h2/h3 em Inter de peso médio com espaçamento negativo. Título de página (`.sx-mod-title`) 24–30px; título de painel (`section-title`, `.sx-h2`) 16px/500; título de diálogo e gaveta 18px/500. EB Garamond só no nome "MANAGER ADV" (`.brand-lockup`). Mínimo de 12px mantido |
| Raios | `--radius` 12px: `rounded-lg` 12px (cartões do quadro, busca), `rounded-md` 10px (botões e campos), `rounded-sm` 8px; `--radius-painel` 20px (painéis, `.superficie`, `Card`, diálogos); `--radius-indicador` 18px; etiquetas 6px |
| Barra superior (`.sx-top`) | 67px (`--header-h`): botão do menu, trilha "CS Lawyers › página" (`TrilhaPagina`), busca de 42px (até 440px a partir de 1024px; abaixo, só o ícone) e "Novo caso" (`.sx-btn-accent`, 40px) |
| Menu lateral | 264px aberto, 56px recolhido. Degradê de `--sidebar` a `--sx-deep` com brilho no topo; cartão do escritório; itens com pílula que desliza até a página aberta (medida pelos offsets); contagens em `.sx-nav-count`; cartão da Anne (`.sx-assistant`, estado real); pessoa e Sair no rodapé. No celular, gaveta à esquerda |
| Corpo | `paginaClasse`: até `--page-max` 1528px, alinhado ao menu, `p-4 sm:p-6` |
| Cabeçalho de página | `PageHeader` = `.sx-mod-head`: ícone da página (46px, `.sx-mod-icon`, lido de `navegacao.ts`), título, descrição (`.sx-mod-lead`) e ações à direita |
| Painel (`.sx-panel`, `.superficie`) | Branco, borda `--sx-line`, raio de 20px, sem sombra; `CabecalhoBloco` sem régua, título de 16px e descrição em `--sx-muted` |
| Botões | Principal com sombra no tom do destaque e `active:scale-[0.97]`; `outline` com borda `--sx-line-strong`; `secondary` em `--sx-tint` com texto `--sx-accent-ink`; `ghost` com hover `--sx-tint`. Alturas 32/36/40px |
| `Badge` | 22px, raio 6px, sem borda; `default` em `--sx-tint` |
| Campos | 36px, sem sombra, foco com anel de 4px a 15% |
| `Tabs` | Lista de 44px em `--sx-canvas` com borda; aba ativa numa pílula em `--primary` que desliza (texto branco; contagens a 80% de branco) |
| `Switch` | 24×42px, botão de 20px |
| Diálogos e gavetas | Raio de 20px, borda `--sx-line`, sombra profunda em `--sx-night`; fundo `--overlay` teal profundo a 55% |
| Avisos | `.sx-toast`: escuros, canto inferior direito (superior direito no Atendimento) |
| Tabela (`.tabela-dados`) | Cabeçalho de 40px sem fundo, células com 12px, hover em `--sx-canvas`, entrada escalonada das linhas |
| Indicadores | `.faixa-indicadores`/`.indicador` e `.sx-kpi`: um cartão por número (raio de 18px), sobe 2px no hover |
| Painel (`dashboard.tsx` + `assessor.tsx`) | Resumo do dia (`.sx-hello`), filtro por etapa (`.sx-chips` com `usePilula`), quatro indicadores (`.sx-kpis`), Fila de trabalho em abas Quadro (`.sx-board`) / Lista / Prazos (`.sx-deadlines`), Carteira de casos; lateral com Hoje no escritório, Agenda (`.sx-agenda`), Atividade (`.sx-live`/`.sx-feed`) e Casos por etapa (`.sx-stage-bar`). Quadro, indicadores e gráficos respondem à largura da coluna (`container: principal`), não à da janela |
| Atendimento | Lista, conversa e painel do cliente em três cartões com borda e raio de 20px, 16px entre eles (8px no celular); item aberto em `--sx-tint` com faixa de 3px em `--sx-accent`; conversa no formato do WhatsApp mantida |
| Movimento (12/12/2026, `MOVIMENTO_2026-12-12.md`) | Tokens de `src/styles/movimento.css`: 150ms (hover, clique, menus), 240ms (modal, gaveta, abas, recolher, entrada, troca de tela), até 600ms só no que se desenha uma vez; expo para entrar e deslizar, quart para estados; clique com escala 0,97. Entradas (`data-enter`, `sx-card-in`) em 240ms com no máximo 120–150ms de espera; pílulas em 240ms; nada em loop; tudo vai ao estado final com `prefers-reduced-motion` |
| Toque (07/12/2026, `CELULAR_2026-12-07.md`) | Só com `pointer-coarse:` (tela de toque); com mouse nada muda. Botões e campos com altura mínima de 44px (`sm` e `icon-sm` 40px), itens de menu e de lista de seleção com 44px, abas com 40px, "Fechar" de diálogo e gaveta com 44px; `Switch` e `Checkbox` com área de toque ampliada por pseudo-elemento; campos de texto com 16px (o Safari do iPhone não amplia a tela). A altura é mínima para o botão `h-auto` continuar crescendo com o conteúdo. Diálogos com 12px de margem e altura máxima da tela. Tabelas largas no celular rolam dentro do bloco com sombra na borda que ainda tem colunas |
| Atendimento no celular (abaixo de 768px) | Lista e conversa em telas separadas: a conversa aberta ocupa a tela, com "Voltar para a lista de conversas" no cabeçalho e `?conversa=` no histórico (voltar do aparelho); alertas globais no topo, sempre à vista; painel do cliente só pelo botão de detalhes, em gaveta; altura segue a área acima do teclado (`--altura-visivel`) |

## Princípios aplicados

- Ferramenta de trabalho, não site: densidade equilibrada, proporção calma, nada decorativo que roube atenção.
- Um nível de superfície por bloco. Nada de cartão dentro de cartão nem faixa colorida em todo título.
- Cor com função: teal (paleta Teal Ocean, desde 03/12/2026) para ação e foco; âmbar para atenção; vermelho para erro
  e prazo crítico; verde para concluído. Grandes áreas ficam em branco/grafite claro.
- Sem faixa lateral colorida em caixa arredondada (o "risco" de 3–4px na borda esquerda). Avisos usam fundo suave,
  borda inteira discreta e ícone.
- Tudo funciona a 100% de zoom em 1280 × 720 e acima, sem escala global.

## Cores

Paleta institucional Teal Ocean desde 03/12/2026 (antes, turquesa `#00C9CB` com ação em `#017F80`). Escala completa,
tons derivados e contrastes em `IDENTIDADE_VISUAL.md`.

| Token (classe Tailwind) | Valor | Uso |
|---|---|---|
| `brand` | `#2ED4C7` (turquesa 500) | Realces sobre fundo escuro (ícone do item ativo do menu). Nunca texto sobre branco (1,9:1) |
| `primary` / `ring` / `brand-strong` | `#0B6B6E` (turquesa 700) | Botão principal, links, foco, checkbox, interruptor, progresso, indicador ativo (6,3:1) |
| `primary-hover` | `#062C30` (turquesa 950) | Hover do botão principal (texto branco 14,9:1) |
| `turquoise-50…950` | escala | `secondary`/`accent`/`info-soft` = 50 `#EEFDFB`, bolha enviada e hover do secundário = 100 `#D9FAF6`, seleção = 200 `#B1F3ED`, gráfico e barra de carregamento = 600 `#0FA3A8` |
| `graphite-25…900` | escala | Neutros. Texto `graphite-900`, secundário `muted-foreground` = 600 (5,9:1) |
| `background` | `graphite-50` | Fundo das páginas |
| `card` / `popover` | branco | Superfícies |
| `surface-subtle` | `graphite-25` | Cabeçalho de tabela, hover de linha, campo de busca do cabeçalho |
| `border` | `graphite-200` | Bordas e divisórias |
| `border-strong` | `graphite-300` | Botão contornado |
| `input` | `#7D8989` | Borda de campo (3,6:1, para o campo ser identificável) |
| `overlay` | grafite 45% | Fundo atrás de diálogos e painéis |

### Semânticas (sólida + suave)

| Função | Sólida | Suave (fundo / texto / borda) | Contraste do texto |
|---|---|---|---|
| Alerta, pendência | `pending-strong` `#E9A23B` (só indicador ao lado de texto); `warning-600` `#B7791F` quando o indicador está sozinho (3,6:1) | `pending` `#FDEFC9` / `pending-foreground` `#6B4500` / `pending-border` `#F0C873` | 7,4:1 |
| Erro, prazo crítico | `destructive` | `destructive-soft` `#FDECEB` / `destructive-soft-foreground` `#A3261E` / `destructive-border` | 6,4:1 |
| Sucesso | `success` | `success-soft` `#E8F5EC` / `success-soft-foreground` `#1E6B37` / `success-border` | 5,8:1 |
| Informação | `primary` | `info-soft` (turquesa 50) / `info-soft-foreground` (turquesa 800) / `info-border` | 8,2:1 |

O amarelo `#FFE600` saiu do sistema (pedido da Dra. em 27/11/2026). Quem usava `bg-pending text-pending-foreground`
passou automaticamente para o âmbar suave. Escala completa: `warning-50, 100, 200, 300, 500, 600, 700, 800, 900`.

Menu lateral (fundo teal profundo `#062C30`): `sidebar-muted` (rótulos, 6,6:1), `sidebar-line` (linha do fluxo),
`sidebar-active` (item ativo), `sidebar-badge`/`sidebar-badge-foreground` (contador âmbar translúcido, 6,6:1) e
`sidebar-badge-critical`/`-foreground` (prazo fatal, 7,0:1).

Gráficos: `chart-1` turquesa 600 (`#0FA3A8`), `chart-2` verde, `chart-3` âmbar 500, `chart-4` vermelho, `chart-5`
turquesa 900 (`#084044`).

Conversa do Atendimento: `--chat-wallpaper` (fundo creme sob o papel de parede), `--chat-read` (azul dos tiques de
"lida", convenção do WhatsApp) e `avatar-ink` (texto sobre avatares de iniciais e ícones de arquivo).

## Tipografia

| Papel | Tamanho / peso | Classe |
|---|---|---|
| Título da página (h1) | 24–30px, Inter 500 (desde 06/12/2026; antes EB Garamond 600 de 24px) | `PageHeader` (`.sx-mod-title`) |
| Título de diálogo | 18px, Inter 500 (desde 06/12/2026) | já no `DialogTitle`/`AlertDialogTitle`/`SheetTitle` |
| Título de seção (h2/h3) | 15px, Inter 600 | `section-title` ou `text-md font-semibold` |
| Texto de leitura | 14px | `text-sm` |
| Texto secundário, tabelas | 13px | `text-xs` |
| Metadados, rótulos de tabela, etiquetas | 12px (mínimo) | `text-2xs` |
| Número de destaque | 22px, 600, algarismos tabulares | `.indicador-valor` |

Desde 06/12/2026 h1, h2 e h3 usam Inter (EB Garamond fica no nome "MANAGER ADV"). Acima de 24px só o título
da página (até 30px) e a saudação do resumo do dia no Painel (26–36px). Nada abaixo de 12px.

## Espaço, raio, sombra, camadas

- Espaçamento em múltiplos de 4px (escala do Tailwind). Página: `px-4 py-5`, `md:px-6`, `lg:px-8 lg:py-6`
  (`paginaClasse` em `shared.tsx`), largura máxima `--page-max` = 1560px.
- Entre seções: 24px (`mb-6`). Título de seção → conteúdo: 12px (`mb-3`). Grupos de campos: 12–16px.
- Raio: `--radius` 10px desde 03/12/2026 (era 8px). `rounded-md` (8px) em botões, campos, etiquetas;
  `rounded-lg` (10px) em superfícies, diálogos, menus, avisos. Nada acima de 12px.
- Sombras (matiz grafite, com deslocamento): `shadow-xs` botões e campos; `shadow-md` tooltip; `shadow-lg` menus e
  popovers; `shadow-xl` diálogos. Superfícies de página (`.superficie`, `Card`) têm borda + `shadow-card`
  (1px de deslocamento, 5% de opacidade), só para separar o bloco do fundo `graphite-25`.
- Camadas: `--z-sticky` 20 (barra do caso), `--z-header` 30, `--z-progress` 35, `--z-overlay` 50 (diálogos,
  menus), `--z-toast` 60.
- Quebras: padrão do Tailwind (`sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536) + `3xl` 1920.

## Estrutura

| Peça | Medida |
|---|---|
| Cabeçalho | Desde 03/12/2026 (estrutura do Studio Admin): 48px (`--header-h`) só na coluna do conteúdo, branco, borda inferior de 1px, fixo no topo. Botão do menu (Ctrl/⌘+B), divisória, trilha da página (`TrilhaPagina`, lida de `navegacao.ts`: grupo em cinza, página em destaque, link de volta nas fichas) e a busca rápida à direita (campo de 240px a partir de 1024px e 288px a partir de 1280px, com a dica Ctrl/⌘+K só a partir de 1280px; abaixo de 1024px, só o ícone, para a trilha e a busca caberem com o menu aberto). A barra de carregamento fica na borda de baixo do cabeçalho |
| Menu lateral | Altura total, teal profundo. Topo de 48px com a logo CS (30px) e "MANAGER ADV" em 15px; recolhido, só a logo. Rodapé com a pessoa conectada (iniciais, nome e papel) abrindo um menu com perfis de acesso, "Meu perfil e configurações", "Atalhos de teclado" e "Sair". 232px aberto, 56px recolhido (`SIDEBAR_WIDTH`/`SIDEBAR_WIDTH_ICON`). Itens de 32px; o grupo "Fluxo do caso" mantém o fio entre os itens. Recolhido: ícones centralizados, tooltip com nome e contador, ponto colorido no canto do ícone |
| Atendimento | Abaixo de 1536px de largura o menu abre recolhido ao entrar na tela; quem abrir o menu mantém aberto; ao sair, volta como estava (`RecolherMenuNoAtendimento` em `route.tsx`) |
| Atendimento: colunas | Lista e painel do cliente com largura por `--lista-w`/`--painel-w` e `clamp` (a conversa nunca fica abaixo de 420px). Desde 03/12/2026: padrão 320/320px, 344/340 a partir de 1440px, 360/360 a partir de 1920px; abaixo de 1200px, 248/284px. As três barras do topo (lista, conversa e painel) têm 56px (`h-14`) e ficam alinhadas. Alça `AlcaLargura` (`ui/resizable.tsx`): arrastar, setas (16px, 64px com Shift), Home/End, Enter ou duplo clique volta ao padrão; a escolha fica no navegador |
| Atendimento: lista | Busca, filtros e, logo abaixo, o alerta de automações críticas (sempre à vista). Filtros ativos viram etiquetas removíveis uma a uma. A lista continua única (sem separar Aguardando/Fernando/Todos) |
| Atendimento: avisos | `CentroAvisos` abre recolhido numa linha de 36px ("Precisa de atenção · N" + o aviso mais importante); aberto, até 36vh com rolagem própria. Avisos com `data-critico` ficam sempre visíveis (critério em `REDESIGN_QA.md`) |
| Atendimento: conversa | Cabeçalho de 56px em uma linha; abaixo de 640px de conversa, "Trato feito" e "Próxima" viram ícone com dica; abaixo de 400px o cabeçalho passa a 2 linhas. Compositor com chips de 28px em linha rolável e campo de 40 a 160px |
| Página | `PageHeader` (título 24px, `descricao` opcional, ações à direita, sem régua) dentro de `paginaClasse`. `OfficePage` aceita `descricao` e `acoes` (ex.: Caso/Quadro da Produção) |
| Barra do caso | Fixa sob o cabeçalho, uma linha de 56px a partir de 1280px: `SeletorCaso` (um só controle com busca por nome, código e título, 320px) + código do atendimento à esquerda e o fio das etapas à direita (480px; 576px a partir de 1536px). Abaixo de 1280px o fio desce para uma segunda linha. `fio="texto"` mostra só "Etapa · n de 10" (Produção, que tem a trilha completa logo abaixo) |

## Componentes base (`src/components/ui`)

| Componente | Padrão |
|---|---|
| `Button` | 36px (`default`), 32px (`sm`, texto 13px), 40px (`lg`), `icon` 36px, `icon-sm` 32px. Raio 6px. Foco com anel de 2px. `outline` com borda `border-strong` e fundo branco. O principal desativado fica cinza (`graphite-200` / texto `graphite-600`), não turquesa a 50%: antes parecia um botão disponível de outra cor. Quando uma ação principal está travada, a tela diz o motivo ao lado (texto curto ou `ListaRequisitos`) |
| `Input`, `Textarea`, `SelectTrigger` | 36px, fundo branco, borda `input`, foco = borda `primary` (teal escuro) + anel suave |
| `Badge` | 20px, 12px, suave. Variantes: `default` (info), `secondary` (neutro), `destructive`, `warning`, `success`, `outline` |
| `Alert` | Fundo suave + borda inteira + ícone. Variantes: `default`, `info`, `warning`, `success`, `destructive` |
| `Card` | Borda + `shadow-card`, raio 10px, padding 16px (só use quando o bloco é realmente uma unidade) |
| `Switch` | 20×36px; o botão mostra ✓ ligado e ✕ desligado (o estado não depende só da cor). Trilho desligado em `input` (contraste ≥ 3:1) |
| `Table` | Cabeçalho 36px em `surface-subtle`, células `px-3 py-2`, texto 13px |
| `Tooltip` | Grafite 900, texto 12px, `shadow-md` |
| `Dialog`/`AlertDialog`/`Sheet` | Fundo `overlay`, superfície branca, título em Inter 18px/500 (06/12/2026), raio de 20px. `Sheet` abre em 200ms e fecha em 150ms; o "Fechar" tem área de 32px |
| Gaveta de ficha (`Sheet` à direita) | Fichas abertas a partir de uma lista (cadastro ProJuris 672px, ficha do cliente 896px): cabeçalho fixo com borda, só o corpo rola, a lista continua à vista com a linha aberta destacada e o foco volta a quem abriu (`useFocoDeRetorno`, `projuris-cadastro.tsx`). Fechar volta ao endereço da lista |
| `Tabs` | Lista em `muted`, aba ativa branca com `shadow-xs` |

## Classes de página (`styles.css`, camada `components`)

- `.superficie`: bloco branco com borda e raio de 8px.
- `.tabela-dados` no `<table>`: cabeçalho fixo de 36px, linhas com hover, texto 13px, `.num` alinha à direita.
- `.faixa-indicadores` com filhos `.indicador` > `.indicador-valor` + `.indicador-rotulo`: indicadores lado a lado
  com divisórias finas, em vez de um cartão por número.
- `section-title`: título de seção em 15px (sem faixa nem régua).

## Blocos do redesenho de 03/12/2026 (`office/shared.tsx`)

| Componente | Padrão |
|---|---|
| `Bloco` | Seção com `.superficie`, `CabecalhoBloco` e o conteúdo sem margem interna (lista com linhas `px-4 py-2.5`, tabela de ponta a ponta, formulário com `p-4`). `aria-labelledby` no título. Um nível só |
| `CabecalhoBloco` | Faixa de 48px com borda embaixo: ícone opcional em `primary`, título de seção de 15px (`nivel` 2 ou 3), uma linha de descrição opcional e as ações à direita (abas, contagem, botões) |
| `ChipsFiltro` | Filtros ativos de uma tabela como chips de 28px com botão "Remover filtro …" de 24px e "Limpar filtros". Vai logo abaixo da barra da tabela, dentro do mesmo bloco; some quando não há filtro |
| Barra da tabela | Dentro do bloco, acima da tabela: busca (256px), filtros (192–208px), contagem "N de M" à direita com `role="status"`. Sem resultado: "Nenhum … encontrado." + "Limpar filtros" quando houver filtro |
| `EstadoServico variante="pilula"` | O mesmo estado real em pílula de 24px com fundo suave (`success-soft`, `pending`, `destructive-soft`, `info-soft`, `muted`). Para cabeçalhos de cartão e listas de integrações |
| Grade principal + lateral | `xl:grid-cols-[minmax(0,1fr)_20rem]`: trabalho à esquerda, resumo/estado à direita; uma coluna abaixo de 1280px, com o resumo depois do conteúdo principal. Na Auditoria a coluna só aparece a partir de 1536px (o checklist tem quatro campos por linha); abaixo disso os blocos de situação ficam acima do checklist |
| Coluna "situação e requisitos" | Na lateral das telas do fluxo: estado atual (resultado, contagens) e o que falta, com `ListaRequisitos` espelhando a regra. Produção: "Próximo passo" em etapas verticais (`EtapasVerticais`, local em `production.tsx`), cada passo com o motivo da trava e um link para a aba onde se resolve |
| Abas no celular | Listas de abas com muitas abas quebram linha em vez de rolar (Treinamento, Configurações), para nenhuma ficar fora da tela |
| Configurações | Três seções (Perfil e segurança, Integrações, Log de auditoria) em menu lateral a partir de 1024px e abas abaixo disso; os painéis ficam montados, então consultas e formulários se comportam como antes |
| Linha do tempo por dia | Contencioso (andamentos e ficha do processo) e Protocolo (registro de operações): itens agrupados por dia, do mais recente ao mais antigo, com dia da semana e "hoje / ontem / há N dias" até 6 dias; hora em `<time>` |
| Login | Duas colunas a partir de 1024px: painel teal profundo com a logo CS oficial (proporção intacta, `self-start`) e MANAGER ADV; formulário à direita. Uma coluna no celular e no tablet, com a marca numa faixa no topo |

Painel (`dashboard.tsx` + `assessor.tsx`): "O que fazer hoje" primeiro; "Hoje no escritório" à direita com os seis
números do dia em lista (zero em cinza, prazo fatal pendente em vermelho), cada linha levando à tela onde se
resolve; "Agenda" num bloco só com abas (Prazos fatais, Audiências e perícias, Retornos de sexta, Agenda de prazos),
abrindo na primeira aba com itens; "Carteira de casos" com os três números no título, os gráficos e a tabela.

## Padrões de bloco (refinamento de 01/12/2026)

Em `src/components/office/blocos.tsx`, para mostrar a informação certa no momento certo sem tirar nada da tela:

| Componente | Quando usar |
|---|---|
| `SecaoRecolhivel` | Informação técnica ou secundária que precisa continuar a um clique (sincronização, endpoints, filtros avançados, requisitos). Título de 15px com seta, resumo de uma linha quando fechada, ações à direita, animação de altura de 200ms. `superficie={false}` para usar dentro de outro bloco; `manterMontado` para formulários com estado |
| `TextoExpansivel` | Texto longo (movimentações, andamentos): mostra `linhas` (padrão 3) e "Ver texto completo" só quando o texto passa disso. O texto original fica inteiro no DOM (busca do navegador e leitor de tela) |
| `ListaRequisitos` | Por que uma ação está travada: cada condição com ícone (cumprido / pendente) + texto. Só mostra; quem trava continua sendo a regra de sempre, e cada item espelha exatamente uma condição dela |
| `EstadoServico` | Estado real de um serviço com ícone + palavra: operacional, atencao, falha, desconectado, sincronizando, desativado, simulado, carregando, nao-verificado. Nunca presumir "operacional" |

`Empty` (em `shared.tsx`) ganhou `dica` (o próximo passo), `acao` e `compacto` (uma linha, sem moldura, para dentro de
listas). `Section` aceita `acoes` à direita do título.

Contadores em abas: número de 12px em `muted-foreground` depois do rótulo (`Provas e documentos 3/6`, `Todos 4`), com
texto equivalente para leitor de tela. Pendência que exige atenção usa a pílula âmbar de 16px.

`SecaoRecolhivel` usa por padrão um `<h2>` em volta do botão (padrão de acordeão); `nivel={3}` dentro de outra seção e
`nivel={0}` sem cabeçalho. O título tem largura mínima de 14rem: quando título e ações não cabem, as ações descem de linha.
`Badge` é `<span>` (pode ficar dentro de botões e textos).

`AvisoNaoSalvo` (`shared.tsx`) + `useAvisoSemSalvar` (`hooks/use-aviso-sem-salvar.ts`): toda tela com formulário salvo
por botão mostra "Alterações não salvas" e pede confirmação ao sair sem salvar (Produção, Auditoria, Protocolo e, desde
03/12/2026, o Treinamento, nas orientações e no rascunho de instrução operacional, e o perfil em Configurações).

### Componentes de produtividade (01/12/2026, `COMPONENTES_UI_2026-12-01.md`)

| Componente | Onde | Uso |
|---|---|---|
| Paleta de comandos (`components/quick-search.tsx`) | Cabeçalho, Ctrl/⌘+K (fora do Atendimento) | Páginas (de `components/navegacao.ts`, a mesma lista do menu) + clientes + ações. Novas páginas entram em `NAVEGACAO`, nunca só no menu |
| `Kbd` (`ui/kbd.tsx`) | Dicas de atalho, lista de atalhos, tela vazia do Atendimento | Tecla com borda inferior; 20px de altura, texto 12px |
| `AtalhosTeclado` (`components/atalhos-teclado.tsx`) | Tecla "?" fora de campos de texto, paleta | Só lista atalhos que existem; atalho novo entra aqui |
| `BotaoCopiar` / `TextoCopiavel` (`ui/copiar.tsx`) | CNJ, CPF, telefone, código do atendimento | Ícone de 24px que vira tique por 1,6 s e anuncia "copiado"; em `TextoCopiavel` aparece ao passar o mouse ou focar (sempre no toque) |
| `CabecalhoOrdenavel` (`ui/cabecalho-ordenavel.tsx`) | Tabelas do Painel e do Contencioso | `<th>` com botão, `aria-sort` e seta; só muda a ordem de exibição |
| `TabsList` com indicador (`ui/tabs.tsx`) | Todas as abas em pílula | O fundo da aba ativa desliza (200ms); `indicador={false}` para abas com outro desenho |
| `TempoDecorrido` (`office/blocos.tsx`) | Botões de IA em andamento | "Gerando minuta · 12 s"; nunca promete prazo |
| Ir para a última mensagem (Atendimento) | Área das mensagens | Botão redondo de 40px no canto, aparece ao subir mais de 240px; conta só mensagens do cliente que chegaram depois |
| Soltar arquivos (Produção, 1 Start) | Seção "1 Start — originais" | Moldura tracejada em `primary` ao arrastar; usa o mesmo envio e as mesmas validações |

### Padrões por tela (01/12/2026)

- **Atendimento** (bloco do Atendimento em `styles.css`): `.attendance-painel` / `.attendance-painel-abas` (abas do
  painel do cliente numa linha, largura pelo texto; aba ativa sublinhada em `primary`, 6,3:1); `.attendance-aba-extra`
  (parte do rótulo que some com o painel abaixo de 380px, como "e histórico"; o nome inteiro fica na dica e no leitor de
  tela); `.attendance-atalhos` (atalhos na tela sem conversa, com o componente `Kbd`); `.attendance-sugestoes` (chips com esmaecimento na
  borda e "Todas as mensagens" fixo); `.zap-opcoes` (o "⋯" das mensagens aparece com o mouse ou o foco, sempre no toque).
  Alertas do topo da lista em faixa da largura da lista (`AlertaCompacto` em `monitor-automacoes.tsx`), com a linha curta
  sempre à vista e o detalhe em "Detalhes".
- **Integrações**: visão geral com uma linha por serviço (estado com `EstadoServico`, detalhe, última verificação),
  agrupada; as colunas usam consulta de contêiner (`@container` + `@2xl:`), não a largura da tela, porque o bloco muda de
  largura com o menu aberto ou recolhido. Leituras em `office/integracoes-estado.ts` (só leitura, mesmo cache dos blocos).
- **Configurações**: blocos técnicos em `SecaoRecolhivel` com resumo lido dos dados reais e o botão de atualizar fora da
  parte recolhida.
- **Filtros**: os mais usados à vista; os avançados em "Período e ordenação" (Contencioso) com contador no botão e
  etiquetas removíveis quando ativos; "Limpar filtros" só ativo quando há algo a limpar.

## Movimento

Padrão de 12/12/2026 (`MOVIMENTO_2026-12-12.md`), em `src/styles/movimento.css`; prevalece sobre os valores de
`research/MOTION_GUIDELINES.md`, cujas regras (o que pode e o que não pode se mover) continuam valendo.

| Token | Valor | Uso |
|---|---|---|
| `--motion-fast` | 150ms | Hover, cor, clique, tooltip, menus, popovers, select |
| `--motion-base` | 240ms | Modal, gaveta, abas, recolher, entrada de conteúdo, troca de tela, menu lateral |
| `--motion-slow` | 600ms | Só gráficos, anéis e linhas que se desenham uma vez |
| `--motion-fast-out`, `--motion-base-out` | 110ms, 180ms | Saídas |
| `--ease-out-expo` | `cubic-bezier(0.16, 1, 0.3, 1)` | Entrar e mudar de lugar |
| `--ease-out-quart` | `cubic-bezier(0.25, 1, 0.5, 1)` | Mudar de estado |
| `--press-scale` | 0.97 | Clique em botões e ações compactas |
| `--motion-rise`, `--motion-stagger` | 6px, 30ms | Subida da entrada; intervalo entre até 6 itens |

Utilitários: `mv-entrada` (fade + 6px; `entrada-suave` é o nome antigo), `mv-aparecer`, `mv-clicavel`, `mv-elevar`,
`mv-surgir` (menus, popovers, select, dicas), `mv-modal`, `mv-gaveta`, `mv-recolhivel` (Collapsible do Radix). No
Tailwind: `duration-(--motion-fast)`, `ease-(--ease-out-expo)`, `ease-expo`, `ease-quart`, `active:scale-(--press-scale)`.
Os nomes de 27/11 (`--motion-quick`, `--motion-panel`, `--ease-out`…) continuam e apontam para a escala nova.

Regras:
- Componente base já anima (Button, Dialog, AlertDialog, Sheet, Popover, DropdownMenu, Select, Tooltip, Tabs,
  Switch, Checkbox, Progress, Sidebar): não pôr duração ou curva própria por cima.
- Duração nova vem de um token; nada de `duration-300`, `500ms` ou `ease-in-out` solto.
- Só `transform`/`translate`/`scale` e opacidade (altura só no recolher do Radix e no `<details>`).
- Nada em loop além de carregamento real (esqueleto, barra de navegação, ícone girando enquanto espera) e da gravação
  de voz. Indicador de estado ("ao vivo", Anne ativa) pulsa duas vezes e para.
- Lista e conversa do Atendimento não animam a cada mensagem nova nem a cada atualização; o centro de avisos anima só
  ao expandir. Entrada animada só para o que aparece por ação da pessoa.
- Troca de tela: só o conteúdo, e só com o app aberto e visível (`src/router.tsx`).
- `prefers-reduced-motion`: escala e deslocamento zerados, tudo direto ao estado final.

## Acessibilidade

Contraste conferido para todos os pares acima (cálculo WCAG 2.x). Foco visível em todos os controles. Contadores do
menu têm texto para leitor de tela no próprio link. Rolagem e seleção de texto no tom do sistema. Alvos de clique de
32px ou mais com mouse; na tela de toque, 40–44px nos controles base (07/12/2026).
