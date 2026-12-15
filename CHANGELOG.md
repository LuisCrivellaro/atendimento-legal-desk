# Registro de mudanças do MANAGER ADV

Mudanças visíveis para a equipe, da mais recente para a mais antiga. O detalhe de cada rodada fica no documento
indicado.

## 15/12/2026: relatório do Fernando com nomes certos e só pedidos recentes

Testado localmente; não publicado. Detalhes em `docs/RELATORIO_FERNANDO_2026-12-15.md`.

| Situação | Antes | Depois |
|---|---|---|
| Nome do cliente | Primeiro nome do cadastro ou telefone | Nome salvo na agenda do WhatsApp do escritório; sem contato salvo, o número |
| Pedidos antigos | Continuavam na mensagem | Só até 5 dias corridos; os demais continuam no Atendimento |
| Propaganda e robôs | Parte aparecia como cliente | Fora do relatório; caso duvidoso na auditoria da fila |
| Mais de 10 clientes | "+ N clientes na lista completa" com link | Todos na mensagem, em partes numeradas se precisar |
| Cliente respondido por áudio ou resposta curta | Continuava na lista | Sai da lista |

## 14/12/2026: foto do cliente sem arquivo ganha saída

Pedido da equipe. Testado localmente e na demonstração e enviado à `main` do GitHub (publicação); ainda não
testado com o WhatsApp real. Detalhes em `docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md`.

| Situação | Antes | Depois |
|---|---|---|
| Várias fotos chegando juntas | Algumas ficavam só com "[imagem recebido pelo WhatsApp]" | Ligadas à mensagem em até 3 rodadas; a que falhar é buscada de novo sozinha |
| Foto que ficou sem arquivo | "Pré-visualização indisponível", sem botão | "Foto ainda não guardada no MANAGER ADV" e "Buscar no WhatsApp" |
| Fotos que já estavam assim | Sem saída | Buscadas no WhatsApp ao abrir a conversa |
| Foto recém-chegada | Marcação entre colchetes | "Guardando a foto…" |
| Foto guardada que não abriu | Só o aviso | "Tentar de novo" |

## 12/12/2026: movimento mais rápido e uniforme

Pedido da equipe, com o Váltrio ADV como referência. Só animações e transições; nada mudou de lugar, de cor ou de
função. Testado na demonstração, no computador e no celular. Enviado à `main` do GitHub (publicação), commit
fb67ffe. Detalhes em `docs/MOVIMENTO_2026-12-12.md`.

| Situação | Antes | Depois |
|---|---|---|
| Abrir o Painel | Blocos entravam um a um com desfoque, até ~1,4s | Entram juntos em 240ms, em ordem |
| Clicar num botão | Ficava menor de repente | Aperta e volta em 150ms |
| Modal, menu, gaveta, abas | Durações diferentes entre si (150–500ms) | 150ms nos menus e dicas, 240ms nos modais, gavetas e abas |
| Menu lateral, Painel e cabeçalho das telas | Brilhos, orbes e ícones se movendo sem parar | Parados |
| Mensagem nova no Atendimento | Entrava deslizando | Aparece parada |

## 08/12/2026: arquivos do cliente guardados, com prévia e Baixar

Pedido da Dra. Carolina. Testado localmente e na demonstração e enviado à `main` do GitHub (publicação); ainda não
testado com o WhatsApp real.
Detalhes em `docs/ARQUIVOS_RECEBIDOS_2026-12-08.md`.

| Situação | Antes | Depois |
|---|---|---|
| Documento com acento no nome ("Procuração.pdf") | "Arquivo não guardado (o armazenamento recusou o arquivo)" | Guardado, com o nome original |
| Formato pouco comum (.rar, .tif, .xls…) | "formato de arquivo não aceito" | Guardado; a equipe baixa (programa continua recusado) |
| Baixar um arquivo | Só dentro da prévia | Botão ao lado de cada arquivo na conversa |
| Abrir um arquivo | PDF e foto; Word e outros não mostravam nada | PDF, foto, vídeo, áudio, texto, Word e Excel (texto e valores); os demais explicam e oferecem Baixar |
| Arquivo que não foi guardado | Só o aviso | Nome do arquivo e "Tentar de novo" (busca de novo no WhatsApp) |

## 07/12/2026: MANAGER ADV no celular

Pedido da Dra. Carolina. Só visual e layout; o desktop ficou igual. Testado na demonstração. A maior parte foi
enviada à `main` (publicação) no commit a064764; o complemento ainda não. Não testado num celular de verdade. Detalhes,
medidas e limitações em `docs/CELULAR_2026-12-07.md`.

| Situação | Antes | Depois |
|---|---|---|
| Tocar em botões, campos, abas e menus | Alvos de 16–36px, pensados para o mouse | 40–44px na tela de toque; com mouse, nada muda |
| Atendimento no celular | Lista numa faixa de 210px em cima e a conversa espremida embaixo; painel do cliente abria sozinho por cima | Lista e conversa em telas separadas, com "Voltar" e o voltar do aparelho; alertas sempre à vista; painel só pelo botão |
| Teclado no celular | Cobria o campo de resposta no iPhone; tocar num campo ampliava a tela | Campo de resposta logo acima do teclado; campos com 16px, sem ampliação |
| Tabelas largas no celular | Rolavam de lado sem nenhum sinal | Sombra na borda que ainda tem colunas |
| Menu lateral no celular | Ficava aberto ao trocar de tela por um link do conteúdo | Fecha a cada troca de tela |

## 07/12/2026: editar e apagar mensagens enviadas pela equipe

Pedido da equipe. Testado localmente e na demonstração, **não publicado**, não testado com o WhatsApp real. Detalhes
em `docs/ATENDIMENTO_EDITAR_APAGAR_2026-12-07.md`.

| Situação | Antes | Depois |
|---|---|---|
| Apagar mensagem da equipe | Só pelo celular do escritório (o menu existia só nas mensagens da Anne) | Seta no balão ou botão direito: "Apagar para mim" e "Apagar para todos" (com confirmação; "apagada" só com o aviso do WhatsApp) |
| Corrigir mensagem da equipe | Mandar outra mensagem à mão | "Editar" nos primeiros 15 minutos: o texto volta ao campo, a correção sai como mensagem nova e a original é apagada para todos (o UltraMsg não edita) |
| Opção que não pode ser usada | Escondida ou só esmaecida | Esmaecida com o motivo logo abaixo (prazo, mensagem simulada, perfil) |

## 07/12/2026: emojis no campo de resposta do Atendimento

Pedido da equipe logo depois do áudio. Testado localmente e na demonstração, **não publicado**. Detalhes na seção
"Emojis" de `docs/ATENDIMENTO_AUDIO_2026-12-07.md`.

| Situação | Antes | Depois |
|---|---|---|
| Pôr emoji na resposta | Só copiando de outro lugar ou pelo atalho do sistema operacional | Botão "Inserir emoji" ao lado do microfone: busca em português, categorias, inserção no cursor sem apagar o texto, uso completo pelo teclado |

## 07/12/2026: ouvir e gravar mensagens de voz no Atendimento

Pedido da equipe: ouvir os áudios dos clientes e gravar áudio pelo MANAGER ADV. Testado localmente e na demonstração,
**não publicado**, não testado com o WhatsApp real. Detalhes, testes e o que falta conferir em
`docs/ATENDIMENTO_AUDIO_2026-12-07.md`.

| Situação | Antes | Depois |
|---|---|---|
| Áudio do cliente na conversa | Botão de tocar com ondas ilustrativas; ao clicar, o player padrão do navegador | Player com progresso, tempo e velocidade; o arquivo só sai do armazenamento privado por URL curta, para quem já vê a conversa |
| Áudio que chega pelo WhatsApp | Guardado se o provedor dissesse que era áudio | Tipo conferido pelo conteúdo, até 16 MB, uma nova tentativa, duração registrada |
| Responder com voz | Só pelo celular do escritório | Microfone no campo de resposta: gravar, ouvir, regravar ou descartar e enviar com confirmação, pelas mesmas regras do texto |

## 07/12/2026: Anne não confunde resposta com nome do cliente

Depois da saudação com horários, o cliente escreveu "Siim está ótimo" e a Anne respondeu "Obrigada, Siim está
ótimo.": a saudação contava como pedido de nome e a conferência era uma lista de palavras exatas. Testado localmente,
**não publicado**. Detalhes, testes e limitações em `docs/ANNE_NOME_IDENTIFICACAO_2026-12-07.md`.

| Situação | Antes | Depois |
|---|---|---|
| "Siim está ótimo", "Pode ser", "👍" depois dos horários | Viravam nome | A Anne pergunta qual horário: "Perfeito! 😊 Qual horário fica melhor para você: às 9h ou às 17h?" |
| Nome devolvido pelo modelo | Entrava na memória | Ignorado |
| Nome errado já gravado | Usado em respostas, relatórios e reservas | Ignorado e removido com registro na linha do tempo |
| Conferir nomes gravados | Não havia | Botão "Conferir nomes" em Canal e Agente (sênior/admin); corrige só o comprovado, com confirmação |

## 07/12/2026: Anne só oferece horário conferido no ProJuris

A Anne oferecia como livres horários ocupados: com o ProJuris fora ela lia o Google Agenda (que não tem as consultas
do ProJuris) ou uma agenda vazia, ignorava audiências e compromissos sem hora de fim ou de dia inteiro, e o texto do
modelo podia citar horários por conta própria. Testado localmente, **não publicado**. Detalhes, limitações e
decisões em `docs/ANNE_AGENDA_PROJURIS_2026-12-07.md`.

| Situação | Antes | Depois |
|---|---|---|
| ProJuris fora | Horários oferecidos como livres | Nenhum horário; o cliente sabe que a agenda será conferida e a equipe recebe aviso prioritário |
| Audiência, compromisso sem fim ou de dia inteiro | Não ocupavam o horário | Ocupam (audiência 1 h ou o dia; compromisso no mínimo 30 min ou o dia) |
| Resposta da Anne com horário não conferido | Saía | Fica retida para a equipe, com aviso |
| Consulta provisória que não entra no ProJuris | Só no log | Aviso prioritário na conversa |

## 06/12/2026: visual do Váltrio ADV no MANAGER ADV

A interface aprovada no Váltrio ADV foi aplicada ao sistema inteiro, convertida para a paleta Teal Ocean e com a marca
MANAGER ADV. Só visual: nenhuma página, ação, regra, permissão, rotina da Anne ou integração mudou. Na branch
`feat/visual-valtrio`, levada à `main` a pedido da equipe; testado na demo local, **não publicado**. Detalhes,
decisões pendentes da Dra. e testes em `docs/REDESENHO_VALTRIO_2026-12-06.md`; matriz em `docs/FUNCTIONAL_INVENTORY.md`.

| Onde | Antes | Depois |
|---|---|---|
| Menu lateral | 232px, itens simples | 264px, degradê teal profundo, cartão do escritório, pílula que desliza até a página aberta, cartão com o estado real da Anne |
| Barra superior | 48px: menu, trilha e busca | 67px: menu, trilha "CS Lawyers › página", busca maior e botão "Novo caso" (abre o cadastro de cliente e caso) |
| Painel | "O que fazer hoje", agenda em abas, gráficos e tabela | Resumo do dia, filtro por etapa, quatro indicadores, Fila de trabalho (Quadro / Lista / Prazos), Carteira de casos e, na lateral, Hoje no escritório, Agenda, Atividade e Casos por etapa |
| Atendimento | Três colunas coladas | Lista, conversa e painel do cliente em três cartões; mesma lista única, mesmos controles e avisos |
| Todas as telas | Blocos de raio 10px, títulos em EB Garamond | Painéis de raio 20px, títulos em Inter, cabeçalho de página com ícone, abas com pílula, botões, campos, etiquetas, diálogos e avisos no padrão do Váltrio |

## 06/12/2026: quadro "Ajustes" dos avisos operacionais

Em Treinamento de IA → Avisos operacionais, os campos do quadro "Ajustes" da prévia (título, categoria, validade,
bloqueio) ficavam espremidos numa faixa estreita à direita, com os rótulos sobrepostos. Agora ficam abaixo do título
"Ajustes", em duas colunas a partir de 640px e numa coluna no celular. Só layout: campos, regras e textos não mudaram.
Conferido na demo local em 1280, 768 e 375px; **não publicado**.

## 03/12/2026: cor institucional Teal Ocean

A cor institucional mudou do turquesa (`#00C9CB`, ação em `#017F80`) para a paleta Teal Ocean. Só cor: layout,
tamanhos, tipografia, animações e funcionalidades ficaram iguais. Testado localmente, **não publicado**. Escala,
contrastes e papéis de cada tom em `docs/IDENTIDADE_VISUAL.md`.

| Onde | Antes | Depois |
|---|---|---|
| Botões principais, links, foco, checkbox, interruptor, progresso, aba ativa (`--primary`, `--ring`, `--brand-strong`) | `#017F80` | `#0B6B6E` |
| Hover do botão principal (`--primary-hover`) | `#066768` | `#062C30` |
| Menu lateral, painel do login, cor da barra do navegador (`--sidebar`, `--petrol`, `theme-color`) | `#082B2B` | `#062C30` |
| Destaque sobre o menu escuro (`--brand`, `--sidebar-primary`, `--sidebar-ring`) | `#00C9CB` | `#2ED4C7` |
| Gráficos (`--chart-1`) e barra de carregamento do cabeçalho | `#06A7A9` / `#00C9CB` | `#0FA3A8` |
| Bolha enviada na conversa, hover do botão secundário (`--turquoise-100`) | `#DCF5F5` | `#D9FAF6` |
| Alça de largura no hover (`--turquoise-300`) | `#72E3E4` | `#82ECE4` |
| Fundos suaves, hover de menus, informação (`--turquoise-50`) | `#EEFAFA` | `#EEFDFB` |
| Seleção de texto, borda de informação (`--turquoise-200`) | `#BAEDEC` | `#B1F3ED` |
| Texto de informação, avatar da pessoa conectada (`--turquoise-800`) | `#066768` | `#0A5559` |
| Texto sobre fundos claros, `--chart-5` (`--turquoise-900`) | `#014A4B` | `#084044` |
| Tons do menu (texto, rótulos, hover, item ativo, bordas, linha do fluxo) | matiz do `#082B2B` | mesma luminosidade no matiz do `#062C30` |
| Tinta das sombras | `rgb(8 43 43)` | `rgb(6 44 48)` |

Sem mudança: logo CS, verde de sucesso, vermelho de erro, âmbar de alerta, contadores do menu, azul dos tiques do
WhatsApp, neutros grafite, papel de parede da conversa e as petições Visual Law/DOCX (continuam no aqua `#00ACA7`; só
mudam se a Dra. pedir). Capturas antes e depois em `docs/research/capturas/antes-teal-ocean-1366/` e
`docs/research/capturas/depois-teal-ocean-1366/`.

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
