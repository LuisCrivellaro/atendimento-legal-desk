# Componentes de UI: pesquisa, seleção e implementação — 01/12/2026

Pedido da Dra.: pesquisar React Bits, Uiverse, Spell, MicroKit e 21st.dev e implementar no MANAGER ADV só os
componentes que resolvem problemas concretos de uso diário, sem tirar nada e sem mexer em regra, Anne, integrações ou
banco. Continua a pesquisa de 27/11 (`research/FRONTEND_COMPONENTS.md`, que já avaliou React Bits e Uiverse a fundo) e o
refinamento de 01/12 (`REFINAMENTO_UI_2026-12-01.md`).

Decisão geral: **nenhuma dependência nova.** Os componentes escolhidos são reescritos sobre o que o projeto já tem
(React 19, Tailwind 4, Radix, `cmdk`, `lucide-react`, Sonner), com os tokens de `src/styles.css`, e cada arquivo cita a
referência que inspirou o comportamento. Motivos: vários candidatos exigem `motion`, `react-dropzone`,
`@tanstack/react-table`, `react-hotkeys-hook` ou ícones de outra família; no 21st.dev a licença é por componente e
várias são "sem licença" ou "desconhecida"; e um sistema visual só é mais fácil de manter.

## Fontes pesquisadas

| Biblioteca | O que é | Instalação | Licença | Observação |
|---|---|---|---|---|
| React Bits (<https://reactbits.dev>) | Vitrine de animações, componentes e microinterações; parte é paga (Pro) | Código copiado pela CLI do shadcn (`@react-bits/<Nome>-TS-TW`) | MIT + Commons Clause (verificado em 27/11; o arquivo não abriu hoje, erro 503) | Não tem paleta de comandos, cópia, upload, tabela, linha do tempo nem "ir para o fim". Os candidatos novos de hoje (Swipe Toast, Glide Select, Swipe Row, Code Slots, Dock, Counter…) são efeitos de celular ou de marketing |
| Uiverse (<https://uiverse.io>) | Elementos HTML/CSS e Tailwind feitos pela comunidade | Copiar e adaptar | MIT (verificado em 27/11; hoje o site recusou a leitura automática, erro 403) | Já avaliado a fundo em `research/FRONTEND_COMPONENTS.md`; usado só como referência visual |
| Spell UI (<https://spell.sh>) | Coleção de componentes no estilo shadcn, voltada a páginas de marketing | CLI do shadcn (`@spell/<nome>`) | MIT (<https://github.com/xxtomm/spell-ui>) | Úteis: Kbd, Copy Button, Badge, Spinner. O resto são animações de texto, fundos e cartões 3D |
| MicroKit (<https://microkit.co>) | 57 microinterações em React/CSS | CLI do shadcn (`@microkit/<nome>`) ou cópia | MIT (<https://github.com/henriquegpb/microkit>; FAQ: uso comercial permitido) | Úteis: Glide Pill Tabs (só React + ResizeObserver), Fuse Undo Button, Progress Ring Check, Count Up Number |
| 21st.dev (<https://21st.dev>) | Registro da comunidade de componentes shadcn | CLI do shadcn com chave de API do 21st (limite diário no plano gratuito) | **Por componente**; os termos pedem link de volta e manter a licença do autor | Útil como catálogo de padrões (paleta de comandos, tabela ordenável, dropzone, lightbox, linha do tempo). Vários candidatos são "sem licença" ou "desconhecida" e não podem ser copiados |

## Inventário (o que existia, o que entrou e por quê)

| Página | Componente atual | Componente proposto | Biblioteca (referência) | Benefício | Compatibilidade | Prioridade |
|---|---|---|---|---|---|---|
| Todas (cabeçalho) | Busca rápida só de clientes, num diálogo | **Paleta de comandos**: páginas + clientes + ações, teclado do início ao fim, Ctrl/⌘+K | 21st.dev "Command Menu with Global Search" (Ephraim Duncan, MIT) + Command do shadcn | Chegar a qualquer página ou cliente sem mouse e sem procurar no menu; a busca de cliente continua igual | Total: `cmdk` já instalado; atalho respeita o Ctrl+K do Atendimento | P0 |
| Atendimento | Ao subir na conversa, não havia como voltar ao fim nem saber que chegou mensagem | **Botão "ir para a última mensagem"** com o número de mensagens novas do cliente | Padrão do WhatsApp Web (nenhuma das cinco bibliotecas tem; o "scroll-area6" do 21st.dev é sem licença) | Paridade com o WhatsApp; nenhuma mensagem chega sem a pessoa ver | Só interface; não muda leitura, envio nem a posição de rolagem | P0 |
| Todas | Atalhos existiam só no Atendimento, sem lista | **Lista de atalhos** (tecla "?") e **Kbd** | Spell "Keyboard Shortcuts (kbd)" (MIT) | Atalhos que já existiam passam a ser encontrados | Sem dependência; o `react-hotkeys-hook` do 21st.dev não foi necessário | P1 |
| Atendimento, Contencioso, Andamentos, Clientes, barra do caso | Copiar CNJ/CPF exigia selecionar o texto (só telefone em Clientes e textos da biblioteca tinham botão) | **Copiar com um clique** (aparece ao passar o mouse ou focar; sempre visível no toque) | Spell "Copy Button" (MIT) e Özer no 21st.dev (MIT) | O CNJ vai para o sistema do tribunal sem erro de seleção | As duas referências usam `motion`; reescrito sem ele | P1 |
| Painel | Tabela de casos sem ordenação | **Cabeçalhos ordenáveis** (cliente, etapa, próximo prazo, pendências) | 21st.dev "table-05" (MIT, TanStack Table) | Ver primeiro quem tem prazo mais perto ou mais pendências | Sem `@tanstack/react-table`; o mesmo cabeçalho do Contencioso, agora compartilhado | P1 |
| Produção | Só o botão "Adicionar documentos" | **Soltar arquivos** em "1 Start" | Kibo UI "Dropzone" no 21st.dev (MIT, `react-dropzone`) | Arrastar os documentos do computador direto para o caso | Sem `react-dropzone`; usa a mesma função de envio e as mesmas validações (tipo, 20 MB) | P1 |
| Auditoria | "Resolver pendência" apagava na hora | **Desfazer** no aviso (Sonner) | MicroKit "Fuse Undo Button" e React Bits "Fuse Button" | Corrigir um clique errado sem diálogo de confirmação | Sonner já instalado; vale até salvar a revisão, como antes | P1 |
| Todas com abas | Aba ativa trocava de fundo sem transição | **Fundo da aba que desliza** até a aba escolhida | MicroKit "Glide Pill Tabs" (MIT, sem dependência) | Mostra de onde para onde a tela mudou | Radix Tabs mantido; desligável (`indicador={false}`), desligado no painel do cliente do Atendimento (sublinhado) | P2 |
| Produção, Auditoria | Só um ícone girando durante a IA | **Tempo decorrido** ("Gerando minuta · 12 s") | React Bits "Lattice Loader" (sem dependência) | Saber que a ação continua rodando, sem prometer prazo | Só texto ao lado do indicador | P2 |

### Detalhe de cada selecionado

| Componente | Link de referência | Problema que resolve | Dependências | Licença | Riscos | Impacto esperado |
|---|---|---|---|---|---|---|
| Paleta de comandos (`components/quick-search.tsx`) | <https://21st.dev/@ephraimduncan/components/command-menu-04> | Busca do topo só achava clientes; páginas só pelo menu | nenhuma nova (`cmdk`) | MIT | Conflito de atalho com o Atendimento: resolvido deixando o Ctrl+K de lá como era | Menos cliques para trocar de tela; aprendizado com a dica "Ctrl K" à vista |
| Ir para a última mensagem (`atendimento.tsx`) | WhatsApp Web | Perder mensagens novas ao subir na conversa | nenhuma | — | Contar mensagens antigas carregadas no topo: só conta o que entra depois da última vista | Atendimento mais parecido com o WhatsApp |
| Kbd + lista de atalhos (`ui/kbd.tsx`, `atalhos-teclado.tsx`) | <https://spell.sh/docs/kbd> | Atalhos invisíveis | nenhuma | MIT | "?" só fora de campos de texto | Usuários recorrentes mais rápidos |
| Copiar (`ui/copiar.tsx`) | <https://spell.sh/docs/copy-button>, <https://21st.dev/@ddoemonn/components/copy-button> | Seleção manual de CNJ/CPF | nenhuma | MIT | Área de transferência bloqueada: mostra "Não foi possível copiar" | Menos erro ao copiar números |
| Cabeçalho ordenável (`ui/cabecalho-ordenavel.tsx`) | <https://21st.dev/@ephraimduncan/components/table-05> | Tabela do Painel em ordem fixa | nenhuma | MIT | Só a ordem de exibição muda | Priorizar prazos e pendências |
| Soltar arquivos (Produção) | <https://21st.dev/@haydenbleasel/components/dropzone> | Upload só por botão | nenhuma | MIT | Soltar durante outra operação: aviso e nada acontece | Menos passos para guardar documentos |
| Desfazer pendência (Auditoria) | <https://microkit.co/components/fuse-undo-button> | Clique errado apagava a pendência | nenhuma (Sonner) | MIT | Nenhum: estado local até salvar | Menos medo de clicar |
| Abas que deslizam (`ui/tabs.tsx`) | <https://microkit.co/components/glide-pill-tabs> | Troca de aba sem continuidade | nenhuma | MIT | Abas com outro desenho: desligar com `indicador={false}` | Transição curta e funcional; instantânea com movimento reduzido |
| Tempo decorrido (`office/blocos.tsx`) | <https://reactbits.dev/micro/lattice-loader> | Espera longa sem retorno | nenhuma | MIT + Commons Clause (só o comportamento foi reproduzido) | Nenhum | Menos cliques repetidos em ações lentas |

## Descartados nesta rodada e motivo

| Componente | Biblioteca | Motivo |
|---|---|---|
| Count Up Number | MicroKit | Número que conta na abertura atrasa a leitura; o Painel mostra o número na hora (já descartado em 27/11 para o React Bits) |
| Progress Ring Check, Status Mark | MicroKit, React Bits | Bonito, mas os estados reais já têm ícone + palavra (`EstadoServico`); trocar o símbolo de todas as integrações não traz ganho agora |
| Hold to Delete, Slide Commit, Swipe Row, Swipe Toast | MicroKit, React Bits | Gestos de celular ou de segurar; ruins para teclado. Exclusões jurídicas continuam com confirmação |
| Glide Select, Bounce Checkbox, Squish Switch, Jelly Radio | React Bits, MicroKit | Efeito em controle de formulário; o Radix já é acessível e consistente |
| Typing indicator, Copy Button animado, Animated Tabs | 21st.dev | Exigem `motion`; o comportamento útil foi reescrito sem ele (cópia e abas) e o "digitando" não tem dado real (o UltraMsg não informa) |
| Gallery Lightbox | 21st.dev | O Atendimento já abre imagem e documento em tela grande |
| File Upload 04, Scroll Area 6, Command (ReUI), Timeline (HextaUI) | 21st.dev | "Sem licença" ou licença "desconhecida": não podem ser copiados |
| Data table com TanStack | 21st.dev, shadcn | Dependência pesada para o que o projeto precisa (ordenar e filtrar listas que já chegam filtradas do servidor) |
| Fallback Avatar, Label Input, Rich/Flow/Pop Button, Marquee, textos animados, fundos WebGL, Tilt Card | Spell | Marketing ou decoração; avatares de iniciais e campos já existem no sistema |
| Indicadores de desempenho da Anne | — | Precisaria de novas leituras no servidor; o pedido proíbe mexer no backend sem necessidade e não se inventam métricas |
| Kanban com arrastar | — | Arrastar um caso de etapa mudaria a etapa (regra de negócio) |

## Implementado

| Componente | Arquivos |
|---|---|
| Paleta de comandos + lista de navegação compartilhada | `src/components/quick-search.tsx`, `src/components/navegacao.ts` (novo; o menu lateral passou a ler daqui), `src/components/app-sidebar.tsx`, `src/routes/_authenticated/route.tsx` |
| Lista de atalhos e tecla | `src/components/atalhos-teclado.tsx` (novo), `src/components/ui/kbd.tsx` (novo); o Atendimento troca o `kbd` com CSS próprio pelo componente |
| Ir para a última mensagem | `src/routes/_authenticated/atendimento.tsx` |
| Copiar | `src/components/ui/copiar.tsx` (novo); usado em `shared.tsx` (barra do caso), `attendance-presentation.tsx`, `contencioso.tsx`, `movements.tsx`, `clients.tsx` |
| Cabeçalho ordenável | `src/components/ui/cabecalho-ordenavel.tsx` (novo, saiu de `contencioso.tsx`); `dashboard.tsx` |
| Soltar arquivos | `src/components/office/production.tsx` |
| Desfazer pendência | `src/components/office/audit.tsx` |
| Abas que deslizam | `src/components/ui/tabs.tsx`; desligado em `attendance-presentation.tsx` |
| Tempo decorrido | `src/components/office/blocos.tsx`; `production.tsx`, `audit.tsx` |

Dependências adicionadas: **nenhuma**.

## Testes

| Verificação | Resultado |
|---|---|
| Tipos (`tsc --noEmit`) | exit 0 |
| Testes (`vitest run`) | 132 arquivos, 1639 testes, todos passando (nenhum teste alterado) |
| Lint sem Prettier nos 19 arquivos tocados | 10 apontamentos antes (no commit anterior) e 10 depois; nenhum novo |
| Build de produção | falha antes de compilar no `@lovable.dev/mcp-js` (caminho do Windows), igual antes; ambiente, não código |
| Regressão visual (13 telas em 1280×720, 1366×768 e 390×844) | 39 capturas com o título certo e nenhuma rolagem horizontal |
| Componentes na tela | Paleta aberta e filtrando ("aud" → Auditoria), lista de atalhos pela tecla "?", tabela do Painel ordenada por pendências (6, 6, 4, 3, 0), botão de ir ao fim ao subir na conversa (janela de 1366×520), fundo da aba deslizando para "Fatos e fontes". Capturas em `research/capturas/depois-componentes/` |

Não testado na tela: arrastar arquivos (a captura sem janela não simula arrastar do sistema; conferido pelo código, que
usa a mesma função `upload` do botão), copiar (a área de transferência não existe na captura sem janela), contagem de
mensagens novas chegando em tempo real (a demonstração não recebe mensagens) e o "Desfazer" do aviso. Desempenho: não
medido (o build de produção não roda nesta máquina); nenhuma dependência entrou e os componentes novos são pequenos.

## Para a Dra. decidir

- Atalho "?" para a lista de atalhos e Ctrl+K fora do Atendimento abrindo a paleta (no Atendimento, Ctrl+K continua
  buscando conversas).
- Textos novos: "Atalhos de teclado", "Para trabalhar sem tirar a mão do teclado.", "Busca rápida: páginas e clientes
  (no Atendimento, busca de conversas)", "Cliente, CPF, RG, celular, processo ou página…", "Buscando clientes…",
  "Nenhum cliente encontrado. Tente o CPF, o celular ou o número do processo.", "escolher / abrir / fechar", "Ir para a
  última mensagem", "Ir para as N mensagens novas", "Copiar CPF/telefone/número do processo/código do atendimento",
  "copiado", "Solte para guardar em 1 Start…", "Arraste os arquivos do computador para cá ou use “Adicionar
  documentos”.", "Pendência resolvida" + "Desfazer", "Gerando minuta · N s", "Auditando · N s", dicas de ordenação do
  Painel.

## Melhorias futuras sugeridas

- Indicadores de desempenho da Anne (mensagens respondidas, encaminhadas, tempo de resposta) exigem leitura nova no
  servidor; vale um pedido próprio.
- Estado de filtros e ordenação na URL (Painel, Contencioso já usa) para poder compartilhar uma visão.
- Trocar os indicadores de "Alterações não salvas" do Treinamento e do perfil pelo componente comum `AvisoNaoSalvo`.
