# Componentes pesquisados no redesenho de 03/12/2026

Terceira rodada de pesquisa em Uiverse, React Bits e 21st.dev, feita para o redesenho completo com base no Studio Admin
(`docs/REDESENHO_STUDIO_ADMIN_2026-12-03.md`). Nada foi instalado, baixado ou executado: li as páginas e o código-fonte
e reescrevi o comportamento com Radix, lucide, CSS e os tokens de `src/styles.css`. Nenhuma dependência nova.

## Como cada catálogo foi lido

- **21st.dev:** página `.md` de cada componente. A licença é por componente e aparece na própria página.
- **React Bits:** site e código-fonte (`DavidHDev/react-bits`, pasta `src/ts-tailwind`). Licença "MIT + Commons Clause":
  a cláusula proíbe revender ou redistribuir os componentes, então daqui só se reproduz o comportamento, sem copiar
  código.
- **Uiverse:** páginas abertas no navegador (o acesso automático levou 403), sem login. Cada item mostra "MIT License";
  o código completo está em `github.com/uiverse-io/galaxy`.

## Escolhidos

| Referência | Autor e licença | Necessidade | Onde entra | Adaptação |
|---|---|---|---|---|
| [Data Table Toolbar](https://21st.dev/@skovhm/components/data-table-toolbar) | Victor Mesquita, MIT | Tabela com muitas colunas | Painel, Clientes, Contencioso | Busca, chips de filtro e colunas visíveis sobre Popover/DropdownMenu do Radix |
| [Filter Toolbar](https://21st.dev/@kuratlielia/components/filter-toolbar) | kuratlielia, MIT | Filtros visíveis e removíveis | Mesmas tabelas | Sem `motion`; cada chip com "Remover filtro …" e "Limpar filtros" |
| [Breakdown Stat Card](https://21st.dev/@dhxwhy/components/breakdown-stat-card) | DHxWhy, MIT | Número com composição | Indicadores do Painel | Sem contagem animada; segmentos com rótulo e número sempre visíveis |
| [Cartão de indicador](https://uiverse.io/Yaya12085/tiny-emu-37) | Yaya12085, MIT | Indicador compacto | Indicadores do Painel | Raio 8–10px, `tabular-nums`; tendência só com dado real |
| [Activity Timeline](https://21st.dev/@olewandowski1/components/timeline-3) e [Audit Log With Icon Tiles](https://21st.dev/@olewandowski1/components/activity-3) | Oliver, MIT-0 | Histórico agrupado por dia | Contencioso, Auditoria | `<ol>`, `<time datetime>`, data absoluta junto da relativa, ícones lucide |
| [Etapas verticais](https://uiverse.io/PriyanshuGupta28/orange-newt-23) | PriyanshuGupta28, MIT | Etapa do caso | Produção, Protocolo | `<ol>` com `aria-current="step"`, sem botões Anterior/Próximo nem largura fixa |
| [Pílula de estado](https://uiverse.io/Zain-Muhammad/plastic-gecko-7) | Zain-Muhammad, MIT | Estado de serviço | `EstadoServico`, Integrações | `<span>` com texto; pulso só em "verificando", parado nos estados estáveis |
| [Interruptor com ✓/✕](https://uiverse.io/Galahhad/modern-quail-75) | Galahhad, MIT | Estado que não depende só da cor | Configurações, Treinamento, Integrações | Só o visual sobre o Switch do Radix, com foco visível e sem rebote |
| [Connect Integration Cards](https://21st.dev/@olewandowski1/components/integrations-1) e [Settings Tabbed Sections](https://21st.dev/@felipemenezes098/components/settings-1) | Oliver (MIT-0), felipemenezes098 (MIT) | Integrações e configurações | Integrações, Configurações | Estado real pelo `EstadoServico` |
| [Support Inbox](https://21st.dev/@infiniterraetincelle/components/support-inbox) | terra vidhal, MIT | Caixa de entrada | Atendimento (só padrão) | Filtros por teclado; nada de resposta pronta ou prioridade nova sem aval da Dra. |
| [Warm Tooltip](https://reactbits.dev/micro/warm-tooltip) | React Bits, MIT + Commons Clause | Dicas vizinhas abrem na hora | Barras de ícones | Um `TooltipProvider` só com `skipDelayDuration` (comportamento do Radix, sem código copiado) |
| [Thought Line](https://reactbits.dev/micro/thought-line) | React Bits, MIT + Commons Clause | Progresso com etapas | Produção, Auditoria, Treinamento | Só se o servidor informar etapas reais; CSS e lucide |
| [Animated List](https://reactbits.dev/components/animated-list) | React Bits, MIT + Commons Clause | Lista navegável pelo teclado | Clientes, Contencioso | Só o padrão `listbox` + setas, com o teclado valendo apenas com foco na lista |

## Descartados

- **Licença:** Sidebar Nav Group (AGPL-3.0); Stats cards with links, Messaging Conversation, Messaging people list,
  Status, Profile Dropdown e settings de ln-dev7 ("unknown"); Page Header with Breadcrumbs, Status Dot, Audit Log,
  Integrations 02 e Empty Notifications State ("no-license").
- **Outros motivos:** KPI Tile (`motion`, número que rola, gráfico decorativo); Uptime Ribbon (precisa de 90 dias de
  histórico que o sistema não guarda); Table with Filters e Data Table de Mohamed Uvaish (`@tanstack/react-table`);
  Rail Panel Sidebar (mudaria o menu de 232/56px); Fade/Animated Content (GSAP); Count Up (`motion`, sem `Intl`);
  Shiny Text (laço infinito, contraste); Line Sidebar (sem teclado); Spring Check (`role="checkbox"` em botão);
  Branched Menu (decorativo); caixas de seleção do Uiverse que escondem o input com `display:none` (sem teclado nem
  foco).

## Aplicados nesta rodada

O registro do que foi de fato implementado, arquivo por arquivo, fica em
`docs/REDESENHO_STUDIO_ADMIN_2026-12-03.md`. Cada arquivo que usa uma dessas referências cita o link e a licença no
comentário do topo.
