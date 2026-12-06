# Front-end do Váltrio ADV aplicado ao MANAGER ADV (06/12/2026)

Branch `feat/visual-valtrio` (worktree `.claude/worktrees/valtrio`), a partir de `84ef55d`. Rodada visual seguinte à do Studio Admin: a
interface aprovada no Váltrio ADV (repositório `ValtrioADV-OG`, `apps/site`, tela de referência `/sistema`) foi
convertida para o MANAGER ADV com a maior fidelidade possível. O Váltrio entrou só com o visual; dados, regras,
servidor e integrações continuam os do MANAGER ADV. Levado à `main` em 06/12/2026, a pedido da equipe, para aparecer
no Lovable; **ainda não publicado** (o site no ar só muda com Publish/Update).

## Limites que valeram em toda a rodada

- Só interface. Banco, Supabase/Lovable Cloud, funções de servidor, webhooks, rotinas, Anne (prompts, instruções,
  automações e regras), permissões, login, RLS e integrações (WhatsApp/UltraMsg, ProJuris, Google, n8n) não mudaram.
- Nenhuma página, ação, filtro, aba ou informação saiu. A matriz está em `FUNCTIONAL_INVENTORY.md`, seção "Front-end do
  Váltrio ADV", sem nenhum ❌.
- Mesma pilha (React, TanStack Router/Start, Tailwind v4, Radix/shadcn). Os componentes Astro do Váltrio foram
  reescritos em React/TS; nenhuma dependência nova.
- Identidade do MANAGER ADV: nome, logo CS intacta, paleta Teal Ocean, dados da CS Lawyers. Nada do nome, da logo, da
  marca ou dos dados de demonstração do Váltrio foi para o sistema. Petições continuam com o aqua `#00ACA7`.
- Testes só na demonstração local (`tools/demo-navegador`, dados fictícios, porta 8091). A produção não foi aberta;
  nenhuma mensagem, agendamento ou protocolo foi disparado.
- O clone do Váltrio foi usado só para leitura (`git status` limpo no fim); o worktree da camada Chronicle
  (`.claude/worktrees/chronicle`) não foi tocado.

## Como o Váltrio foi convertido

### Cores

O Váltrio é azul; cada papel de cor dele virou um token `--sx-*` em `src/styles.css`, apontando para a escala Teal
Ocean que já existia. Os componentes usam só esses tokens (nenhum HEX solto). Detalhe e contraste em
`IDENTIDADE_VISUAL.md`.

| Papel no Váltrio | Token | Valor no MANAGER ADV |
|---|---|---|
| Fundo da área de trabalho (`canvas`) | `--sx-canvas` | `--graphite-50` |
| Texto principal e superfícies escuras (`ink`) | `--sx-ink` | `--turquoise-950` (#062C30) |
| Destaque, botão principal, aba ativa (`accent`) | `--sx-accent` | `--turquoise-700` (#0B6B6E) |
| Texto de destaque sobre claro (`accent-ink`) | `--sx-accent-ink` | `--turquoise-800` (#0A5559) |
| Brilho sobre escuro (`glow`) | `--sx-glow` | `--turquoise-500` (#2ED4C7) |
| Tons intermediários e claros | `--sx-mid`, `--sx-soft`, `--sx-pale`, `--sx-tint`, `--sx-tint-2` | `--turquoise-600/300/200/100/50` |
| Linhas | `--sx-line`, `--sx-line-strong` | `--graphite-200`, `--graphite-300` |
| Fundo do menu e do resumo do dia (novos) | `--sx-deep`, `--sx-night` | #041F22, #031719 (teal mais profundo) |

### Mapa tela ↔ componente

| Váltrio (`apps/site/src/components/app`) | MANAGER ADV |
|---|---|
| `AppSidebar.astro`: marca, escritório, navegação com pílula e contagens, cartão da assistente, pessoa | `app-sidebar.tsx`: logo CS + "MANAGER ADV"; cartão "CS Lawyers \| Advocacia" (só identificação, o sistema não troca de escritório); mesmos grupos e páginas de `navegacao.ts`; pílula que desliza até a página aberta; contagens dos badges reais; cartão da Anne com o estado real do monitoramento (`useSaudeAna`, some para quem não tem acesso); pessoa conectada e Sair |
| `AppTopbar.astro`: botão do menu, trilha, busca, sino, "Equipe online", "Novo caso" | `routes/_authenticated/route.tsx`: botão do menu, trilha "CS Lawyers › página", busca rápida (a mesma paleta Ctrl/⌘+K) e "Novo caso", que abre o diálogo "Cadastrar cliente e caso" que já existia em Clientes. Sino e "Equipe online" não entraram (não há dado real para eles) |
| `AppMain.astro`, resumo do dia (`sx-hello`) | `ResumoDoDia` em `office/assessor.tsx` |
| Filtro por módulo (`sx-chips`) | `FiltroEtapas`: grupos de etapas do caso, filtra Quadro, Lista e Prazos |
| Indicadores (`sx-kpis`) | `Indicadores`: quatro números reais, minigráfico só onde há série real |
| Quadro (`sx-board`, `BoardCard.astro`) | `QuadroDoDia`: Urgente, Para hoje, Próximos 7 dias |
| Lista de prazos (`sx-deadlines`) | `ListaPrazos`, aba "Prazos" da Fila de trabalho |
| `AppAside.astro`: agenda, atividade ao vivo, casos por etapa | `AgendaLateral`, `AtividadeRecente`, `CasosPorEtapa`, mais `HojeNoEscritorio` (só do MANAGER ADV) |
| `modulos/ModuleHead.astro` (`sx-mod-head`) | `PageHeader` em `office/shared.tsx`, com o ícone da página lido de `navegacao.ts` |
| Painéis dos módulos (`sx-panel`, `sx-h2`, `sx-tabs`, `sx-btn-soft`, `sx-chip`, `sx-dl`, `sx-fields`) | `.superficie`/`Bloco`/`CabecalhoBloco`, `Tabs`, `Button` (variante secondary), `Badge` e campos, usados por todas as telas |
| Conversa (`sx-chat`, `sx-conv`, `sx-composer`) | `routes/_authenticated/atendimento.tsx`: só a moldura (três cartões com borda, raio de 20px e 16px entre eles) e o item selecionado com faixa à esquerda |
| Avisos (`sx-toast`) | `ui/sonner.tsx` |

As classes do Váltrio foram portadas para `src/styles/valtrio.css` (importado por `styles.css`), com os nomes `sx-`
originais para facilitar a comparação.

### Componentes base alterados

`button`, `badge`, `input`, `textarea`, `select`, `tabs` (pílula que desliza até a aba ativa), `switch`, `dialog`,
`alert-dialog`, `sheet`, `popover`, `dropdown-menu`, `command`, `card` e `sonner`. Como todas as telas usam esses
componentes, Produção, Aprovações, Auditoria, Protocolo, Andamentos, Clientes, Contencioso, Treinamento, Configurações e
Integrações ganharam o visual do Váltrio sem mudança de estrutura nem de lógica.

Medidas principais: menu de 264px (recolhido 56px); barra superior de 67px com busca de 42px; corpo até 1528px; título
de página de 24 a 30px; painéis com raio de 20px e 20px de respiro; indicadores com raio de 18px; botões de 32 a 36px
nas telas e 40px no "Novo caso" da barra; campos de 36px; texto nunca abaixo de 12px.

## Decisões de desenho

- Títulos em Inter de peso médio, como no Váltrio. EB Garamond fica só no nome "MANAGER ADV" ao lado da logo e no texto
  das petições.
- O tamanho mínimo de texto continua 12px (o Váltrio usa 11px em rótulos).
- A borda dos campos continua com o token `--input` (contraste de 3:1), mais firme que a do Váltrio.
- O Painel só mostra números que existem: o anel do resumo é "checklists aprovadas"; a frase do resumo vem das tarefas,
  dos urgentes e das conversas aguardando resposta; os minigráficos existem só em "Prazos fatais em 7 dias" (prazos
  fatais por dia, próximos 12 dias) e "Checklists sem aprovação" (por etapa). Os outros dois indicadores ficam sem
  minigráfico.
- A agenda lateral virou linha do tempo com botões de filtro (Tudo, Prazos fatais, Audiências e perícias, Retornos de
  sexta) no lugar das abas, e a lista de prazos foi para a aba "Prazos" da Fila de trabalho.
- O gráfico de casos por etapa virou as barras "Casos por etapa" da lateral, com os mesmos números. Os outros três
  gráficos continuam no bloco "Carteira de casos".
- "Atividade" mostra as seis movimentações mais recentes já carregadas pelo Painel (nenhuma consulta nova).
- O cartão da Anne no menu faz a mesma leitura da tela Integrações (`lerSaudeAna` sem `agora`: o último estado gravado
  pelo monitor, sem disparar verificação), no máximo uma vez por minuto ao trocar de tela. Para quem não é sênior nem
  admin a leitura volta sem dados e o cartão não aparece.
- Avisos (toasts) escuros no canto inferior direito; no Atendimento, no canto superior direito, para não cobrir o
  compositor.
- No Atendimento a conversa continua no centro, a lista continua única, o alerta de automações críticas continua logo
  abaixo da busca e os controles da Anne, os anexos, os dados do cliente e os encaminhamentos não mudaram. As bolhas e
  o papel de parede do WhatsApp continuam (o Váltrio usa fundo liso; a troca depende da Dra.).
- A lateral do Painel não fica presa na rolagem (ficou alta demais para isso).

## Testes e verificação (06/12/2026, na branch)

| Verificação | Resultado |
|---|---|
| Typecheck (`tsc --noEmit`, projeto inteiro) | 0 erros |
| Suíte completa (vitest) | 135 arquivos, 1692 testes, todos passando |
| Build de produção (configuração de medição sem o `mcpPlugin`) | concluído sem erro |
| ESLint nos arquivos de código alterados (regra de formatação desligada), comparado arquivo a arquivo com a `main` | nenhum apontamento novo. Os que aparecem (1 `prefer-const` e 6 `exhaustive-deps` em `atendimento.tsx`, avisos de fast refresh em `shared.tsx`, `app-sidebar.tsx` e `ui/*`) já estavam na `main` |
| Navegação pelo menu nas 13 telas, na demonstração | título, item ativo e trilha certos em todas; console limpo depois de recarregar |
| Rolagem horizontal da página | nenhuma: 13 telas a 1440 e a 1024; Painel e Atendimento também a 768 e a 375 |
| Interações conferidas no navegador | busca rápida (Ctrl+K) com resultado; lista de atalhos ("?"); "Novo caso" abre o cadastro; Painel: filtro por etapa (pílula e quadro), abas Quadro/Lista/Prazos, filtros da lista, filtro da agenda; Atendimento: abrir conversa, abas do painel do cliente, mensagens prontas com "/", seletor de modo (Automático, Híbrido, Humano, Bloqueado; fechado sem alterar); Configurações: abas laterais; aviso (toast); celular: menu em gaveta, navegação pelo menu, painel do cliente em gaveta |
| Arquivos fora da interface | nenhum: o diff toca só componentes, rotas de tela, estilos, um hook de interface (`use-pilula.ts`) e documentação |

Regressões achadas nos testes e corrigidas antes do fim:

- No celular, o menu abria abaixo da tela: a regra `position: relative` do brilho do menu valia também para a gaveta
  (que precisa de `position: fixed`). A regra agora vale só para o menu da tela larga.
- O Painel rolava de lado a 768px (29px) e a 1024px (128px): a fileira de etapas, que rola dentro dela mesma, alargava a
  coluna principal. A coluna ganhou trilha que encolhe (`minmax(0, 1fr)`), e quadro, indicadores e gráficos passaram a
  responder à largura da coluna (container queries), não à da janela.
- A pílula do menu ficava 14px abaixo do item enquanto ele entrava animado; agora é medida pelos offsets, que ignoram a
  animação.
- "Novo caso" não abria o cadastro (o parâmetro chegava serializado como `"1"`) e gerava um aviso de transição
  interrompida no console; os dois corrigidos.
- Títulos de diálogo ainda em EB Garamond, contagens ilegíveis dentro da aba ativa e texto escuro na aba ativa vertical
  de Configurações: corrigidos nos componentes base.

Capturas: antes em `research/capturas/valtrio-2026-12-06/antes/` (13 telas a 1440×900, tiradas da `main`) e depois em
`research/capturas/valtrio-2026-12-06/depois/` (as mesmas 13 telas, a conversa aberta no Atendimento e Painel e
Atendimento a 768 e 375), com as medidas em JSON. As capturas de referência do Váltrio (`/sistema`: Assessor,
Atendimento, Clientes, Produção, Andamentos, Configurações a 1440×900) não foram para o repositório, porque mostram a
marca e os dados de demonstração dele; dá para refazê-las com o servidor do clone.

## Decisões que ficam com a Dra.

Nada disso muda regra, permissão ou texto aprovado; são escolhas de apresentação que podem ser desfeitas uma a uma.

1. Títulos de página em Inter de peso médio, de 24 a 30px, em vez de EB Garamond de 24px.
2. Medidas do Váltrio no lugar das regras de 27/11: menu de 264px (era 232px), barra superior de 67px (era 48px), raio
   de 20px nos painéis e de 10–12px em botões e campos (era 6–8px), "Novo caso" com 40px de altura.
3. Painel reorganizado: resumo do dia com anel de checklists; quatro indicadores em cartões; filtro por etapa (novo);
   quadro com a coluna nova "Próximos 7 dias"; lista de prazos na aba "Prazos"; agenda lateral em linha do tempo com
   filtros; barras "Casos por etapa" no lugar do gráfico; "Atividade" (nova).
4. Botão "Novo caso" na barra superior (atalho novo para o cadastro que já existia em Clientes).
5. Cartão da Anne no rodapé do menu, com o estado do monitoramento e a hora da última mensagem enviada.
6. Atendimento: manter ou trocar as bolhas e o papel de parede do WhatsApp pelo fundo liso do Váltrio.
7. Sino de notificações e "Equipe online" do Váltrio: só entram se a Dra. quiser e se houver dado real para eles.
8. Avisos escuros (antes claros) e a posição deles.
9. A trilha começa por "CS Lawyers" e o menu mostra "CS Lawyers | Advocacia · Escritório", como o Váltrio faz com o
   escritório dele. É o nome do escritório, não da plataforma (que continua MANAGER ADV no topo do menu); se a Dra.
   preferir, a trilha pode começar direto pelo grupo da página.
10. Textos novos de interface para revisar: "Painel de casos", a frase do resumo do dia ("N tarefas para hoje…"), "Ver
   aprovações", "Prazos em aberto", "Checklists sem aprovação", "Casos em auditoria", "Fila de trabalho", "O que pede
   ação hoje, a carteira de casos e os prazos.", "Próximos 7 dias", "Nada urgente agora.", "Atividade", "Atualizado às
   HH:MM", "Casos por etapa", "Ver andamentos e eventos".

## O que não foi conferido

- A ficha do cliente e o cadastro ProJuris em gaveta: a base de clientes da demonstração não está sincronizada, então a
  gaveta só passou pelo typecheck e pela revisão do código (o componente `Sheet` foi conferido no menu e no painel do
  cliente).
- A lista "Meus clientes" (perfil que não é a advogada sênior): o usuário da demonstração é sênior.
- O cartão da Anne no menu: a demonstração não tem acesso ao monitoramento, então ele não aparece ali.
- Nenhuma tela foi aberta com dados reais nem no ambiente publicado.
- Ao rodar a demonstração a partir do worktree, o ícone do botão "Continue with Lovable" no login dá 403 (o Vite não
  serve arquivos do `node_modules` do checkout principal). O código desta rodada não toca no login.
