# Redesenho do front-end com base no Studio Admin (03/12/2026)

Branch `feat/manager-adv-complete-redesign`, a partir de `fd2f2d2`. Quarta rodada visual do MANAGER ADV, pedida no
"Prompt master" de reformulação completa do front-end: usar o Studio Admin como base estrutural, sem trocar de
framework e sem perder nenhuma página, função, informação ou ação. Não foi publicado nem juntado à `main`.

## Limites que valeram em toda a rodada

- Só interface. Regras de negócio, consultas, funções do servidor, permissões, login, Anne, automações e integrações
  (WhatsApp/UltraMsg, ProJuris, Supabase, Google Drive/Agenda, n8n) ficaram como estavam.
- Textos jurídicos, mensagens obrigatórias e instruções operacionais aprovadas ficaram com a redação original.
- Nenhuma dependência nova. Cores só pelos tokens de `src/styles.css`; logo "CS" intacta; nome sempre MANAGER ADV.
- Testes de tela só na demonstração local (`tools/demo-navegador`, dados fictícios, porta 8091). Nenhuma mensagem
  real, compromisso real ou automação de produção foi disparada.

## Diagnóstico (antes)

Capturas de antes em `docs/research/capturas/antes-studio-1366/` (13 telas a 1366×768).

- O cabeçalho de 56px repetia o que o menu já dizia (logo + nome) e levava o menu da pessoa e o botão Sair para longe
  do menu lateral. Não havia trilha dizendo em que grupo/tela a pessoa estava.
- O Painel abria com seis indicadores lado a lado que, num dia calmo, eram seis zeros, seguidos de três colunas de
  agenda e, bem mais abaixo, de outra lista de prazos. A fila "O que fazer hoje" ficava espremida entre blocos.
- As tabelas tinham a barra de filtros solta acima do bloco, sem mostrar quais filtros estavam ativos nem como
  limpar todos de uma vez.
- Cada tela montava os próprios cabeçalhos de bloco; tamanhos e espaçamentos variavam de tela para tela.
- Estados de serviço só em texto colorido; o interruptor dependia só da cor para dizer ligado/desligado.

## O que veio do Studio Admin (MIT) e o que ficou de fora

Repositório: github.com/arhamkhnz/next-shadcn-admin-dashboard. Estudado arquivo por arquivo; nada foi copiado, a
estrutura foi refeita sobre os componentes que o projeto já tinha (`ui/sidebar.tsx`, Radix, Tailwind v4).

| Do Studio Admin | Como entrou no MANAGER ADV |
|---|---|
| `app-sidebar` com `collapsible="icon"`, marca no `SidebarHeader` | Menu de altura total; logo CS + "MANAGER ADV" no topo; recolhido mostra só a logo |
| `nav-user` no rodapé do menu | Pessoa conectada no rodapé (iniciais, nome, papel) com perfis de acesso, configurações, atalhos e Sair |
| Cabeçalho do conteúdo `h-12` com `SidebarTrigger` + separador + busca | Cabeçalho de 48px com botão do menu, trilha da página e busca rápida (a paleta Ctrl/⌘+K que já existia) |
| Conteúdo `p-4 md:p-6` centralizado | Mantido o `paginaClasse` do projeto (margens 16/24/32px, 1560px) |
| Cartões com borda e sombra leve | `.superficie`/`Card` com raio de 10px e `shadow-card`; fundo da página um tom mais claro |
| Cartões de indicador | Virou lista ("Hoje no escritório") e números no título da seção: seis cartões com zero eram o problema do Painel |
| Data table com barra acima da tabela | Barra dentro do bloco + chips de filtro removíveis |
| Chat em três colunas | Atendimento: lista, conversa e painel do cliente (detalhe na seção das páginas) |
| Página de login em duas colunas | Login com painel da marca (ver seção das páginas) |

Ficou de fora: Next.js e o App Router (o projeto é TanStack Start), seletor de tema e predefinições de cor, modo
escuro, fontes e cores do modelo, dados de exemplo, páginas que o sistema não tem (e-commerce, finanças, calendário
genérico) e qualquer componente que pedisse dependência nova.

## Decisões de desenho

- Modo "Operate" (Impeccable): precisão e contenção; padrões que a equipe já conhece. A marca aparece no menu
  petróleo, na logo, no turquesa de ação e no fio do fluxo do caso, que continua ligando Atendimento → Andamentos no
  menu.
- Menu continua escuro (petróleo `turquoise-950`), como define `docs/IDENTIDADE_VISUAL.md`. Um menu claro, como o do
  Studio Admin, fica como opção para a Dra. decidir.
- Um padrão de bloco para todas as telas: `Bloco`/`CabecalhoBloco` (48px, título de 15px, ações à direita),
  `ChipsFiltro` nas tabelas, `EstadoServico variante="pilula"` para estado de serviço, grade principal + lateral de
  20rem em telas largas.
- Movimento só para estado e resposta: abas com indicador que desliza, seta que anda 2px no hover, barra de
  carregamento. Nada aparece com animação ao rolar a página.

## Skills usadas

| Skill | Como foi usada |
|---|---|
| Impeccable | Lidos `SKILL.md`, `reference/craft-floor.md` e as referências de modo Operate antes de cada edição de interface. O executável (`impeccable context`/`shot`) não foi rodado, porque a Dra. não autorizou; o contexto foi lido direto dos documentos do projeto |
| UI/UX Pro Max | O script de busca precisa de Python, que não está instalado; os CSV de `data/` foram lidos direto. Produto "Legal Services": estilo acessível e sóbrio, confiança e autoridade, painel de gestão de casos. Diretrizes de UX aplicadas: navegação fixa com trilha, estados de carregamento e vazio, foco não coberto por barra fixa, chips que quebram linha, erros persistentes |
| Taste Skill | Só como referência das regras anti-"cara de IA" (a skill é feita para sites institucionais e tem um gancho que roda `node`, que não foi usado): um sistema só de botões, cartões, raios e links; no máximo dois níveis de caixa; títulos que dão nome às coisas; botões com verbo; nada que entra com animação ao rolar; nenhum número inventado |
| Vercel Web Design Guidelines | Regras de `references/command.md` aplicadas aos arquivos alterados: botões só de ícone com `aria-label`, foco visível, `scroll-padding` que conta a barra fixa do caso, `touch-action: manipulation` nos controles, `overscroll-behavior: contain` em diálogos e gavetas, `tabular-nums` em números, estados de carregamento com reticências |
| Humanizer | Revisão dos textos novos de interface e desta documentação (frases diretas, sem travessão como conector, sem fechamento de efeito) |

## Componentes pesquisados

Registro completo, com origem e licença, em `docs/COMPONENTES_UI_2026-12-03.md`.
