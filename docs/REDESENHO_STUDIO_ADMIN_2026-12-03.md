# Redesenho do front-end com base no Studio Admin (03/12/2026)

Branch `feat/manager-adv-complete-redesign`, a partir de `fd2f2d2`. Quarta rodada visual do MANAGER ADV, pedida no
"Prompt master" de reformulação completa do front-end: usar o Studio Admin como base estrutural, sem trocar de
framework e sem perder nenhuma página, função, informação ou ação. Levado à `main` em 03/12/2026, a pedido da equipe,
para aparecer no Lovable; ainda não publicado (o site no ar só muda com Publish/Update).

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

## Páginas

A matriz item a item (o que ficou igual ✅ e o que mudou de lugar ⚠️) está em `docs/FUNCTIONAL_INVENTORY.md`, seção
"Redesenho com base no Studio Admin". Resumo por tela:

- **Painel**: "O que fazer hoje" abre a tela. Os seis números do dia viraram a lista "Hoje no escritório" à direita,
  cada linha levando à tela onde se resolve. Prazos fatais, audiências e perícias, retornos de sexta e a agenda de
  prazos ficaram num bloco "Agenda" com abas, que abre na primeira aba com itens. A tabela de casos tem a barra de
  filtros dentro do bloco, a contagem "N de M" e etiquetas de filtro.
- **Atendimento**: continua em três colunas e com lista única. As três barras do topo têm 56px e ficam alinhadas. O
  alerta de automações críticas desceu para logo abaixo da busca, sempre à vista. Os filtros ativos viram etiquetas.
  A lista ficou mais larga (320px a 1366). No painel do cliente, Contrato e Pasta ganharam rótulo.
- **Produção**: alternância Caso/Quadro (o Quadro mostra as etapas 2 a 5 em raias) e a coluna "Próximo passo", com os
  quatro passos até a auditoria e o motivo de cada trava.
- **Aprovações**: resumo das minutas e pendências por advogado numa coluna lateral; busca e filtros dentro do bloco.
- **Auditoria**: "Situação da auditoria" e "O que falta para a validação humana" sempre à vista; chave "Só pendentes".
- **Protocolo**: situação com os quatro requisitos, rodapés de ação com "Falta preencher" e registro de operações por
  dia.
- **Andamentos**: lista em bloco com filtros no cabeçalho; registrar andamento e processos do cliente na lateral.
- **Clientes**: lista num cartão só; o cadastro ProJuris e a ficha do cliente abrem em gaveta à direita, com a lista
  à vista.
- **Contencioso**: filtros e etiquetas dentro do cartão; linha do tempo agrupada por dia; ficha do processo em duas
  colunas.
- **Treinamento de IA**: abas numa linha com o estado de salvamento; blocos para orientações, testes, versões e
  avisos operacionais.
- **Configurações**: três seções (Perfil e segurança, Integrações, Log de auditoria) com menu lateral.
- **Integrações**: contadores em pílula, tabela por grupo e um cartão por serviço.
- **Login**: duas colunas, com o painel da marca à esquerda.

## Testes e verificação (03/12/2026, na branch)

| Verificação | Resultado |
|---|---|
| Typecheck (`tsc --noEmit`, projeto inteiro) | 0 erros |
| Suíte completa (vitest) | 133 arquivos, 1644 testes, todos passando |
| Lint (ESLint nos 47 arquivos de código alterados, regra de formatação desligada) | 2 erros e 18 avisos, todos em código que já estava assim na `main` (`importEffect` em `production.tsx` e um `let` em `atendimento.tsx`); nenhum apontamento novo |
| Build de produção (Vite + TanStack Start, configuração de medição sem o `mcpPlugin`) | concluído sem erro |
| Console e rede na demonstração, 13 telas navegadas pelo menu | nenhum erro de console; nenhuma requisição falhou |
| Acessibilidade por script nas 13 telas (botões e abas sem nome, campos sem rótulo, imagens sem `alt`, texto abaixo de 12px) | nada encontrado (checkboxes e chaves rotulados pelo `<label>` em volta) |
| Rolagem horizontal da página, 13 telas × 1920, 1440, 1366, 1024, 768 e 390 | nenhuma nas 78 combinações. A primeira rodada achou 21px a mais em Andamentos processuais a 768px: com o menu aberto, a trilha e o campo de busca de 240px não cabiam no cabeçalho. Corrigido: abaixo de 1024px a busca do cabeçalho mostra só o ícone (abre a mesma busca) |
| Arquivos fora da interface | nenhum: o diff contra `fd2f2d2` toca só componentes, rotas de tela, estilos, documentação e a demonstração |

Capturas de depois: `docs/research/capturas/depois-studio-1366x768/` (para comparar com `antes-studio-1366/`) e
`depois-studio-390x844/`, em JPEG; as medidas dos seis tamanhos ficam em
`docs/research/capturas/medidas-depois-studio-todos-os-tamanhos.json`. Todas com os dados fictícios da demonstração.

Cada grupo de telas também foi conferido por quem o redesenhou: contagem de handlers, consultas e funções de servidor
antes e depois (as diferenças são botões que mudaram de lugar, listados na matriz), testes do grupo e capturas a
1920, 1366, 1024 e 390.

## Decisões que ficam com a Dra.

Nada disso muda regra ou texto aprovado; são escolhas de apresentação que podem ser desfeitas uma a uma.

1. Menu lateral claro, como o do Studio Admin, em vez do petróleo atual (mantido o petróleo).
2. Atendimento: alerta de automações abaixo da busca; lista mais larga; cabeçalho e compositor brancos em vez do cinza
   do WhatsApp; etiquetas de filtro; "Ver mais" do Resumo da IA só quando o texto não cabe.
3. Produção: Aprovar e Enviar à auditoria no cabeçalho do bloco da minuta; abaixo de 1280px, "Próximo passo" depois das
   abas; o passo "Enviar à auditoria" conta como feito a partir da etapa 4.
4. Auditoria: coluna lateral só a partir de 1536px (abaixo disso, os blocos de situação ficam acima do checklist).
5. Protocolo: "Salvar dados" acima dos dois formulários, salvando Autuação e Registro juntos.
6. Clientes: ficha do cliente em gaveta de 896px (para as dez etapas caberem sem rolar); "Todos os clientes" virou o
   fechar da gaveta.
7. Contencioso: as abas Processos / Andamentos processuais repetem o menu lateral (mantidas porque nada sai sem
   autorização); "ProJuris API oficial" aparece em cada andamento e poderia aparecer uma vez só.
8. Configurações em três abas em vez de uma página longa.
9. Integrações: "Descrição original" da migração da agenda mostra duas linhas com "mostrar mais" (antes ficava fechada).
10. Confirmação ao sair com alterações não salvas, agora também no Treinamento e no perfil.
11. Login: saiu o traço animado decorativo; "Uso interno da equipe do escritório." aparece também no celular.
12. Textos novos de interface para revisar: "Nenhuma conferência feita nesta sessão.", a descrição de Configurações,
    os nomes das abas, "Ver o estado real em Integrações", "Orientações pessoais · Modelo Lovable AI", "Próximo passo",
    "Resumo das minutas", "Pendências por advogado", "Situação da auditoria", "O que falta para a validação humana",
    "Hoje no escritório".

## O que não foi conferido

- A lista "Meus clientes" (perfil que não é a advogada sênior) só passou pelo typecheck e pela revisão do código: o
  usuário da demonstração é sênior.
- Nenhuma tela foi aberta com dados reais nem no ambiente publicado; tudo foi visto na demonstração local.
- A Auditoria não tem histórico de eventos no banco, então o padrão de registro de atividade foi aplicado ao registro de
  operações do Protocolo, que tem.
