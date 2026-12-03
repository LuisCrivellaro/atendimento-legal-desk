# Registro de mudanças do MANAGER ADV

Mudanças visíveis para a equipe, da mais recente para a mais antiga. O detalhe de cada rodada fica no documento
indicado.

## 03/12/2026: redesenho do front-end com base no Studio Admin

Feito na branch `feat/manager-adv-complete-redesign` e levado à `main` em 03/12/2026 para aparecer no Lovable; ainda
não publicado (o site no ar só muda com Publish/Update). Registro completo em
`docs/REDESENHO_STUDIO_ADMIN_2026-12-03.md`; matriz de preservação em `docs/FUNCTIONAL_INVENTORY.md`.

### Estrutura

- Menu lateral de altura total, com a logo CS e MANAGER ADV no topo e a pessoa conectada no rodapé (perfis de acesso,
  configurações, atalhos e Sair).
- Cabeçalho do conteúdo de 48px com o botão do menu, a trilha da página e a busca rápida (Ctrl/⌘+K).
- Blocos com o mesmo cabeçalho em todas as telas; filtros ativos das tabelas em etiquetas removíveis; estado de serviço
  em pílula; interruptor com ✓ e ✕.

### Telas

- Painel: "O que fazer hoje" primeiro, "Hoje no escritório" à direita e agenda num bloco com abas.
- Atendimento: barras do topo alinhadas, alerta de automações abaixo da busca, etiquetas de filtro, lista mais larga.
- Produção: alternância Caso/Quadro e coluna "Próximo passo" com o motivo de cada trava.
- Aprovações, Auditoria, Protocolo e Andamentos: coluna de situação e requisitos.
- Clientes: cadastro ProJuris e ficha do cliente em gaveta lateral.
- Contencioso: filtros dentro do cartão e linha do tempo agrupada por dia.
- Treinamento de IA, Configurações (agora em três abas) e Integrações (um cartão por serviço).
- Login em duas colunas com o painel da marca.

### Ajustes de acessibilidade e movimento

- Gavetas abrem em 200ms e fecham em 150ms; o botão de fechar tem área de 32px.
- Gráficos do Painel sem animação quando o sistema pede movimento reduzido.
- `scroll-padding` que conta a barra fixa do caso; `touch-action: manipulation` nos controles; rolagem de diálogos
  contida.
- Confirmação ao sair com alterações não salvas também no Treinamento e no perfil.

### Sem mudança

Regras de negócio, consultas, funções do servidor, permissões, login, Anne, automações, WhatsApp/UltraMsg, ProJuris,
Supabase, Google Drive/Agenda e textos jurídicos aprovados. Nenhuma dependência nova.

## Rodadas anteriores

- 02/12/2026: desempenho (`docs/DESEMPENHO_2026-12-02.md`).
- 01/12/2026: componentes de produtividade (`docs/COMPONENTES_UI_2026-12-01.md`) e refinamento de UI/UX
  (`docs/REFINAMENTO_UI_2026-12-01.md`).
- 27/11/2026: redesenho completo do front-end (`docs/REDESIGN_QA.md`).
