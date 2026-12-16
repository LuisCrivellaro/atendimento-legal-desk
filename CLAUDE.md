# CLAUDE.md

As regras técnicas do projeto estão em `AGENTS.md` (e nos `AGENTS.md` das subpastas). Leia esse arquivo antes de
mudar qualquer coisa. Este arquivo só acrescenta o contexto do redesenho visual; não substitui nada do `AGENTS.md` nem
do `README.md`.

## Redesenho do Manager ADV (iniciado em 27/11/2026)

Decisões da Dra. Carolina:
- Melhorar o visual, a intuitividade e as animações do sistema que já existe. Não é um site novo nem uma reconstrução.
- Só desktop. Não há versão mobile e ela não é necessária. (Atualização de 27/11/2026: o desktop continua sendo a
  prioridade, mas nada pode quebrar em tablet e celular.)
- Nenhuma funcionalidade sai sem autorização dela; nenhuma regra de negócio, permissão, gate jurídico, rotina de
  servidor ou texto oficial muda por causa do redesenho.

Documentos, nesta ordem:
1. `docs/research/RESEARCH_SUMMARY.md`: resumo da Etapa 01 (empresa, sistema, problemas).
2. `docs/DESIGN_PRINCIPLES.md`: os 50 princípios do projeto e como se aplicam aqui.
3. `docs/research/CREATIVE_DIRECTION.md`: direção criativa ("o fio do processo").
4. `docs/research/DESIGN_SYSTEM.md`: cores, tipografia, espaço, raios, componentes-base, acessibilidade.
5. `docs/research/MOTION_GUIDELINES.md`: animações e microinterações.
6. `docs/research/UX_STRATEGY.md` e `docs/research/CONVERSION_STRATEGY.md`.
7. `docs/research/FRONTEND_COMPONENTS.md`: componentes escolhidos e descartados (React Bits, Uiverse, shadcn/Radix).
8. `docs/research/FUNCTIONAL_REQUIREMENTS.md`: o que preservar, aprimorar, corrigir, adicionar ou reavaliar, e a
   matriz de comparação funcional que precisa fechar sem regressão antes da entrega.
9. `docs/research/IMPLEMENTATION_PLAN.md`: fases, critérios de pronto e decisões pendentes.

Etapa 01 completa: `COMPANY_PROFILE.md`, `BRAND_IDENTITY.md`, `CONTENT_INVENTORY.md`, `ASSETS_INVENTORY.md`,
`WEBSITE_AUDIT.md`, `REDESIGN_OPPORTUNITIES.md` e `capturas/` em `docs/research/`.

## Redesenho completo do front-end (27/11/2026)

Segunda rodada, pedida pela Dra.: proporção, hierarquia, densidade e acabamento de todas as telas, sem perder nenhuma
página, funcionalidade, informação ou ação. O que vale a partir dela (prevalece sobre `docs/research/DESIGN_SYSTEM.md`
quando houver diferença):
- `docs/DESIGN_SYSTEM.md`: o sistema implementado (tokens, tamanhos, componentes base, classes `.superficie`,
  `.tabela-dados`, `.faixa-indicadores`, `section-title` de 15px, estrutura de 56px de cabeçalho e menu de 232/56px).
- `docs/FUNCTIONAL_INVENTORY.md`: matriz de preservação; toda mudança visual precisa manter a matriz sem ❌.
- `docs/REDESIGN_QA.md`: medidas de antes e depois, testes, limitações e decisões pendentes da Dra.
- `docs/REDESIGN_PLAN.md`, `docs/FRONTEND_AUDIT.md` e `docs/AI_HANDOFF.md` (passagem de contexto para outra IA).

Regras de tamanho: texto 13–14px, secundário 12–13px (nunca abaixo de 12px), títulos de seção 15px, título de página
24px (EB Garamond), botões 32–36px, campos 36px, raio 6–8px, espaçamento em múltiplos de 4px. Nada de zoom ou escala
global. No Atendimento a conversa é o elemento central; os avisos críticos nunca ficam escondidos.

## Refinamento de UI/UX (01/12/2026)

Terceira rodada visual, sem redesenho radical: registro em `docs/REFINAMENTO_UI_2026-12-01.md`, matriz em
`docs/FUNCTIONAL_INVENTORY.md` e padrões em `docs/DESIGN_SYSTEM.md` ("Padrões de bloco"). Valem daqui em diante:
- Mostrar a informação certa no momento certo sem tirar nada: técnico/secundário em `SecaoRecolhivel`, texto longo em
  `TextoExpansivel` (texto original intacto), ação travada com o motivo ao lado (`ListaRequisitos` espelhando a regra),
  estado de serviço com `EstadoServico` (estado real, nunca presumido). Todos em `src/components/office/blocos.tsx`.
- Formulário salvo por botão mostra "Alterações não salvas" e pede confirmação ao sair (`useAvisoSemSalvar`).
- Capturas antes/depois com `tools/demo-navegador/capturar-telas.mjs` (Chrome sem janela, só a demo local).
- Status em 01/12/2026: commitado (71d1f96), **não publicado**.

## Componentes de produtividade (01/12/2026)

Pesquisa em React Bits, Uiverse, Spell, MicroKit e 21st.dev e implementação sem dependência nova: registro em
`docs/COMPONENTES_UI_2026-12-01.md`. Valem daqui em diante:
- Páginas do sistema só em `src/components/navegacao.ts` (menu lateral e paleta de comandos Ctrl/⌘+K leem dali).
- Atalhos listados em `src/components/atalhos-teclado.tsx` (tecla "?"); no Atendimento, Ctrl+K continua buscando conversas.
- Componente externo só reescrito com os tokens do projeto e com a referência e a licença citadas no arquivo; no
  21st.dev a licença é por componente.
- Status em 01/12/2026: testado localmente e commitado, **não publicado**.

## Desempenho (02/12/2026)

Registro em `docs/DESEMPENHO_2026-12-02.md` (causas, medidas antes/depois e o que ficou para decisão). Valem daqui em
diante:
- Código que roda no navegador não importa o `date-holidays` (1,4 MB): feriado nacional vem de
  `src/lib/atendimento/feriados-nacionais.ts`, conferido ano a ano contra a biblioteca no teste.
- Aprovação jurídica (`material_status`) só do caso aberto (`useAprovacaoMaterial` em `src/hooks/use-office.ts`);
  nunca uma consulta por caso da lista.
- O portão das telas confere a sessão no servidor de login uma vez por aba; trocas de tela usam a sessão local.
- Biblioteca pesada usada só numa parte da tela (gráficos, PDF, DOCX) carrega à parte (`lazy`/`import()`).
- Status em 02/12/2026: testado localmente, **não publicado**.

## Redesenho com base no Studio Admin (03/12/2026)

Quarta rodada visual (branch `feat/manager-adv-complete-redesign`): registro em
`docs/REDESENHO_STUDIO_ADMIN_2026-12-03.md`, componentes e licenças em `docs/COMPONENTES_UI_2026-12-03.md`, resumo em
`CHANGELOG.md`. Valem daqui em diante:
- Estrutura: menu de altura total com a marca no topo e a pessoa conectada no rodapé; cabeçalho do conteúdo de 48px
  com trilha (lida de `navegacao.ts`) e busca rápida.
- Bloco de tela com `Bloco`/`CabecalhoBloco` (`office/shared.tsx`); filtros ativos em `ChipsFiltro`; estado de serviço
  em cabeçalho com `EstadoServico variante="pilula"`; situação e requisitos numa lateral de 20rem a partir de 1280px.
- Ficha aberta de uma lista vai em gaveta à direita (`gavetaClasse` + `useFocoDeRetorno`); gaveta anima em 150–200ms.
- No Atendimento a lista continua única; o alerta de automações críticas fica abaixo da busca, sempre à vista.
- Status em 03/12/2026: na `main` (levado a pedido da equipe para aparecer no Lovable), **não publicado**; decisões
  de apresentação pendentes da Dra. no fim do registro.

## Automações críticas da Anne (27–29/11/2026)

Relatório ao Fernando às 09h/16h e confirmação de consulta 40 min antes: `docs/AUTOMATIONS_ARCHITECTURE.md` e
`docs/AUTOMATIONS_QA.md`. Regras que valem daqui em diante:
- O job agendado do Lovable corta a chamada em poucos segundos: rota de agendador responde 202 e termina em segundo
  plano (`operacional/segundo-plano.ts`), com menos de ~30 s de trabalho. Nada de ciclo longo dentro da requisição.
- Confirmação e relatório são camada operacional: não param por Anne desligada, IA pausada, equipe atendendo ou
  modo Humano/Híbrido; param por contato bloqueado/não vinculado, consulta cancelada/remarcada, modo de teste,
  instrução, permissão, modo Bloqueado da equipe e WhatsApp desligado.
- Toda mensagem automática crítica tem tarefa com chave idempotente; nunca reenviar falha incerta sem conferir no
  UltraMsg; "entregue" só com recibo.
- Relatório do Fernando (01/12/2026): monta a lista antes e só reserva no instante do envio (corte não gasta
  tentativa); o número do responsável é da equipe (o webhook o ignora, como o da revisora).
- 03/12/2026 (pedido da equipe): o Fernando é advogado júnior da CS Lawyers, não cliente. Nenhuma conversa com o número
  do responsável bloqueia o relatório de segunda a sexta às 09h e 16h (fora de feriado nacional), o teste do painel
  ou o envio manual; antes, uma conversa com o número dele dava "pertence a um contato de cliente".
- Status em 29/11/2026: pronto e testado localmente, **não publicado**; falta o job de 1 min no Lovable e a
  verificação em produção (painel Integrações → Automações críticas).

## Revisão completa do Atendimento (30/11/2026)

Registro em `docs/ATENDIMENTO_REVISAO_2026-11-30.md`; regras técnicas no fim de `src/lib/atendimento/AGENTS.md`.
Valem daqui em diante:
- Escrita na agenda (reservar/cancelar/remarcar) sempre com o acesso do servidor, depois de conferir a posse.
- Reserva feita pela Anne termina em confirmação entregue ou em aviso prioritário para a equipe; nunca em silêncio.
- Contato já liberado é sempre atendido, com a entrada de novos contatos aberta ou fechada.
- Rotina nunca lê todas as conversas/contatos de uma vez nem passa centenas de ids num filtro: filtrar por data no
  banco e usar `conversas-lote.server.ts`.
- Status em 30/11/2026: testado localmente, **não publicado**.

## Memória da conversa e agendamento da Anne (30/11/2026)

Registro em `docs/ANNE_MEMORIA_AGENDAMENTO_2026-11-30.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`.
Valem daqui em diante:
- A Anne responde ao turno do cliente (`turno-cliente.ts`), não à última mensagem: mensagens seguidas como "14h" +
  "Hoje" são uma resposta só. O webhook agrupa (4 s renovados, limite de 12 s, `ANNE_AGRUPAMENTO_MS`).
- O estado do agendamento é do servidor (`agenteAna.fluxoAgendamento`, `fluxo-agendamento.ts`). Escolha gravada só
  sai com motivo registrado; nome, dúvida ou qualquer mensagem no meio nunca a apagam; nenhuma resposta afirma
  escolha não gravada nem pergunta de novo uma escolha gravada.
- Status em 30/11/2026: testado localmente, **não publicado**.

## Consulta processual automática da Anne (30/11/2026)

Registro em `docs/ANNE_CONSULTA_PROCESSUAL_2026-11-30.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`.
Valem daqui em diante:
- Fica atrás da chave `secretaria.consultaProcessual` (desligada por padrão; revisão = a Dra. aprova cada resposta;
  automática; números de teste; chave mestra `ANNE_CONSULTA_PROCESSUAL_DESLIGADA=1`). Desligada, o fluxo anterior
  roda igual. Nunca ligar para clientes reais sem decisão da Dra.
- Resposta só de dados lidos agora do ProJuris (somente leitura), por texto fixo (sem modelo) e depois da conferência
  final (`verificacao.ts`). Texto do ProJuris nunca vai ao cliente; decisão/sentença = só existência e data.
- Qualquer dúvida (identidade, dado, falha, conferência) vai para a fila do Fernando; dúvida jurídica para a Dra.
- Status em 30/11/2026: testado localmente (64 testes novos, suíte completa verde), **não publicado**, não testado
  contra o ProJuris nem o WhatsApp reais.

## Correção da consulta processual (03/12/2026)

Clientes que perguntavam pelo processo ficavam sem resposta, inclusive no Híbrido. Registro em
`docs/ANNE_CONSULTA_PROCESSUAL_CORRECAO_2026-12-03.md`; regras técnicas no fim de `src/lib/atendimento/AGENTS.md` e de
`src/lib/projuris/AGENTS.md`. Valem daqui em diante:
- A chave `secretaria.consultaProcessual` é do escritório: vale a gravação mais recente entre todas as contas.
- No Híbrido, pergunta clara de andamento é respondida; bloqueiam só a equipe atendendo (mensagem depois do pedido ou
  dentro da janela de prioridade humana), Humano, Bloqueado, pausa, agente desligado e falha registrada. O Híbrido
  não vira Automático para nenhum outro assunto.
- Nenhum pedido de andamento termina em silêncio: chave desligada no Híbrido, rascunho do modelo, falha ou demora do
  ProJuris (prazo total de 30 s) e pedido não tratado (recuperação no monitor de 5 min) vão ao Fernando com aviso
  curto ao cliente.
- Número estrangeiro só identifica com os dígitos idênticos; dúvida de identidade usa o CPF que a conversa já tem ou
  pede uma vez; CPF que confere só cria vínculo pendente para a equipe confirmar.
- Texto ao cliente só pelo modelo oficial ("Certo, {nome}. Sou membro da equipe da Dra Carolina…", 🔎, fechamento,
  assinatura), cenários A–G.
- Status em 03/12/2026: testado localmente (38 cenários novos, suíte completa verde, build ok), **não publicado**,
  não testado contra o ProJuris nem o WhatsApp reais.

## Nome do cliente e etiqueta "Atendimento inicial" (04/12/2026)

Pedido da equipe: a Anne troca o nome do contato pelo nome que o cliente manda e põe a etiqueta "Atendimento inicial"
quando ele marca consulta. Registro em `docs/ANNE_NOME_ETIQUETA_2026-12-04.md`; regra técnica no fim de
`src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- O UltraMsg não salva nem renomeia contatos e não aplica etiquetas do WhatsApp Business: nome e etiqueta ficam no
  MANAGER ADV (`contato-anne.ts`); no celular continuam manuais. Nada pode dizer que o contato do celular foi alterado.
- `nomeInformado` só vem de texto do cliente validado pelo servidor (`validarNome`), nunca do modelo; na tela fica
  abaixo da agenda do celular e do ProJuris e acima do perfil do WhatsApp. O nome do caso (`conversa.nome`) não muda.
- A etiqueta é aplicada uma vez, no salvamento do recibo da reserva da Anne, só para cliente novo; a equipe tira ou põe
  na ficha, e a Anne não reaplica depois disso.
- Status em 04/12/2026: testado localmente (suíte completa verde, build ok), **não publicado**; duas decisões da equipe
  no fim do registro.

## Agenda da Anne só com leitura do ProJuris (07/12/2026)

A equipe percebeu horários oferecidos que não estavam livres. Registro em `docs/ANNE_AGENDA_PROJURIS_2026-12-07.md`;
regras no fim de `src/lib/atendimento/AGENTS.md` (item "Agenda") e em `src/lib/projuris/AGENTS.md`. Valem daqui em
diante:
- Disponibilidade só de leitura bem-sucedida do ProJuris. `ocupadosAgenda` devolve null na falha (o Google Agenda não
  é mais reserva da leitura) e nenhum chamador transforma null em agenda vazia: a Anne não guarda oferta e avisa a
  equipe (`agenda-indisponivel:`). A frase "vou confirmar a agenda" saiu no mesmo dia (seção seguinte).
- Ocupação com `intervaloOcupado` (dia inteiro = dia todo; demais, no mínimo 30 min) mais audiências em aberto
  (classificação AUDIENCIA em `tarefa.calendario`; leitura complementar que não para a oferta, log
  `anne_agenda_audiencias`, campos ainda não conferidos na API real).
- Resposta com horário de consulta não conferido pelo servidor fica retida, com aviso (`horario-nao-verificado:`);
  consulta provisória que não entra no ProJuris gera aviso (`pendencia-projuris:`).
- Status em 07/12/2026: testado localmente, **não publicado**, não testado contra o ProJuris nem o WhatsApp reais;
  quatro decisões no fim do registro.

## Horários reais na primeira mensagem da Anne (07/12/2026)

Caso real: "Olá Dra. Carolina! Gostaria de mais informações." recebeu a saudação e "Vou confirmar os horários livres
na agenda e te retorno por aqui.", e ninguém retornou. Registro em `docs/ANNE_OFERTA_HORARIOS_2026-12-07.md`; regras
no fim de `src/lib/atendimento/AGENTS.md` (itens "Agenda" e "First-message slot offer"). Valem daqui em diante:
- Primeiro contato de cliente novo (informações, cumprimento, "vim pelo site", dúvida jurídica, "falar com uma
  advogada") recebe a saudação oficial com os horários reais lidos antes da resposta. Só pedido de pessoa, atendente
  ou equipe vai para a equipe.
- Sempre 2 opções de horário (pedido da equipe, segunda correção do mesmo dia): o restante de hoje + 1 do dia
  seguinte; a janela amplia (15, 30, 45 dias úteis) até achar o segundo. A regra de 3 opções de 04/11 acabou.
- A leitura começa junto com o modelo, espera até 30 s por tentativa (prazo total de 40 s; a lista do ProJuris não tem
  paginação e passava dos 15 s padrão) e tem uma nova rodada em falha passageira; na falha vale a cópia da última
  leitura boa (`copia-agenda.ts`, até 15 min, gravada pela Anne e pelo monitor de 5 min). Sem ela, só para a Anne, a
  agenda de reserva: cópia de até 7 dias + Google Agenda, com aviso `agenda-fonte-reserva:`. A reserva sempre relê o
  ProJuris ao vivo.
- Sem nenhuma fonte ou sem horário em 45 dias úteis, a Anne passa o atendimento de fato para a equipe
  (`TEXTO_ENCAMINHAMENTO_AGENDA_ANA`, avisos `agenda-indisponivel:`/`agenda-sem-horario:`). Nunca promete voltar.
- Toda resposta passa por `violacaoOfertaAna` (`oferta-horarios.ts`) antes de sair: promessa de retorno, consulta da
  agenda narrada ou pergunta de horário sem opções viram horários reais (cliente novo sem consulta) ou ficam retidas
  com aviso `promessa-agenda:`.
- Status em 07/12/2026: as duas correções testadas localmente (suíte completa verde, build ok) e enviadas à `main` do
  GitHub (publicação, como combinado com a equipe); não testadas com o ProJuris nem o WhatsApp reais. Motivo exato da
  falha em produção não confirmado (sem logs daqui). Conferência em produção e seis decisões da Dra. no fim do registro.

## Nome do cliente sem confusão com resposta (07/12/2026)

Caso real: depois da saudação com horários, o cliente escreveu "Siim está ótimo" e a Anne respondeu "Obrigada, Siim
está ótimo.". Registro em `docs/ANNE_NOME_IDENTIFICACAO_2026-12-07.md`; regra técnica no fim de
`src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- Toda leitura de nome passa por `src/lib/atendimento/nome-cliente.ts` (servidor e simulador): leitura semântica
  (palavras de conversa, letras repetidas, erro de digitação, abreviação), nunca lista de palavras exatas.
- A saudação que oferece horários não é pedido de nome; aceite sem escolha ("Siim está ótimo", "Pode ser", "👍")
  recebe "Perfeito! 😊 Qual horário fica melhor para você: às 9h ou às 17h?". O nome devolvido pelo modelo nunca
  entra na memória; vocativo com nome não conferido sai da resposta.
- Prioridade: cadastro (ProJuris/local, pelo telefone) → nome registrado que seja nome de pessoa → apresentação do
  cliente → rótulo de cliente cadastrado. Nome de perfil do WhatsApp é só auxiliar.
- Quem lê `agenteAna.dados.nome` usa `nomeRegistrado`; quem lê `nomeInformado` usa `nomeConfiavel`. Nome gravado
  que é resposta de conversa sai com registro na linha do tempo (`sanearNomesConversa`); o duvidoso nunca é alterado.
- Registros antigos: botão "Conferir nomes" (Canal e Agente → WhatsApp do escritório, sênior/admin); corrige só o
  comprovado, com confirmação. Ainda não rodado em produção.
- Status em 07/12/2026: testado localmente (97 testes novos, suíte completa verde, build ok), **não publicado**, não
  testado com o WhatsApp nem o ProJuris reais.

## Front-end do Váltrio ADV (06/12/2026)

Rodada visual seguinte à do Studio Admin, pedida pela equipe: a interface aprovada no Váltrio ADV (`ValtrioADV-OG`, `apps/site`, tela
`/sistema`) aplicada ao MANAGER ADV, só visual. Registro em `docs/REDESENHO_VALTRIO_2026-12-06.md`, matriz em
`docs/FUNCTIONAL_INVENTORY.md`, tokens em `docs/IDENTIDADE_VISUAL.md` e padrões em `docs/DESIGN_SYSTEM.md` (seção
"Camada do Váltrio ADV", que prevalece sobre as regras de tamanho acima). Valem daqui
em diante:
- Classes do Váltrio em `src/styles/valtrio.css` (prefixo `sx-`); cores só pelos tokens `--sx-*`, que apontam para a
  escala Teal Ocean. Nada do nome, da logo ou dos dados de demonstração do Váltrio entra no sistema.
- Componente do Váltrio sem dado real no MANAGER ADV não entra (sino, "Equipe online", minigráfico inventado). Atalho
  novo só para função que já existe ("Novo caso" abre o cadastro de Clientes).
- Grade que depende da largura do conteúdo responde à coluna (container query), não à janela; coluna de grade com
  `minmax(0, 1fr)`.
- Status em 06/12/2026: na branch `feat/visual-valtrio` (worktree `.claude/worktrees/valtrio`), testado na demo local
  (tipos, 1692 testes e build ok), na `main` a pedido da equipe para aparecer no Lovable, **não publicado**; decisões
  de apresentação pendentes da Dra. no fim do registro.

## Áudio e emoji no Atendimento (07/12/2026)

Pedido da equipe: ouvir os áudios dos clientes e gravar áudio pelo MANAGER ADV; depois, emoji no campo de resposta.
Registro em `docs/ATENDIMENTO_AUDIO_2026-12-07.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui
em diante:
- Áudio de cliente só no armazenamento privado do caso (`case-documents`); a tela toca por URL assinada de 5 min,
  gerada com o login de quem pede e só para arquivo da própria conversa. O webhook baixa o áudio na chegada.
- Nota de voz da equipe sai pela mesma porta central do texto (`enviarComRegras`, UltraMsg `/messages/voice`, OGG/Opus
  de 1 s a 10 min), pausa a Anne como qualquer envio humano e só vira "enviada" com o recibo do UltraMsg.
- A Anne continua sem responder nem transcrever áudio. Emoji é texto comum (`emojis.ts`, `seletor-emoji.tsx`), sem
  mudança no servidor nem dependência nova.
- Status em 07/12/2026: testado localmente e na demo, enviado à `main` do GitHub (publicação, a pedido da equipe); não
  testado com o WhatsApp real (lista do que conferir no fim do registro).

## Arquivos do caso no Google Drive (07/12/2026)

Pedido da equipe: deixar pronto o envio dos arquivos para o Drive e publicar no mesmo dia. Desde 09/11 só 3 PDFs tinham
chegado ao Drive. Registro em `docs/ARQUIVOS_DRIVE_2026-12-07.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`.
Valem daqui em diante:
- Toda cópia passa por `sincronizarArquivosDrive` (`arquivos-drive.server.ts`): confere se a pasta gravada está na
  lixeira, copia para "1- Start" o que falta (sem duplicar, pelo conteúdo) e grava o resultado no caso.
- Arquivo recebido antes do Trato feito vai ao Drive quando a pasta é criada. Falha fica escrita no anexo; o monitor de
  5 min tenta de novo (até 3 vezes) e depois avisa a equipe. Casos antigos com pasta entram sozinhos pelo monitor.
- O webhook guarda até 16 MB (PDF, imagens com HEIC, Office/ODF, texto, vídeo), com o tipo conferido pelos bytes;
  arquivo recusado fica com o motivo na mensagem. Áudio e figurinha não vão ao Drive.
- Status em 07/12/2026: testado localmente (suíte completa, tipos e build ok), enviado à `main` do GitHub (publicação,
  a pedido da equipe); não testado com o Drive nem o WhatsApp reais (conferência no fim do registro).

## Editar e apagar mensagens da equipe (07/12/2026)

Pedido da equipe: editar e apagar a mensagem enviada, como no WhatsApp. Registro em
`docs/ATENDIMENTO_EDITAR_APAGAR_2026-12-07.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em
diante:
- O UltraMsg só apaga (`messages/delete`); não há edição. "Editar" é uma correção às claras, dita na confirmação:
  confere a original no chat do contato, envia o texto corrigido pelo caminho normal da equipe e só depois apaga a
  original para todos. O cliente não vê a marca "Editada" do WhatsApp: vê "Mensagem apagada" e a correção.
- Menu na seta do balão e no botão direito, só em mensagens do escritório; opção travada mostra o motivo. Editar: texto
  da equipe, até 15 min. Apagar para todos (Anne e equipe): recibo do canal, até 2 dias. As duas só para sênior/admin.
- "Apagada" só com a confirmação do UltraMsg; o texto original continua guardado na conversa.
- Status em 07/12/2026: testado localmente e na demo (suíte completa, tipos e build ok), **não publicado**, não testado
  com o WhatsApp real; três decisões da equipe no fim do registro.

## A Anne não responde áudio (07/12/2026)

Pedido da Dra.: "Quando o cliente mandar um áudio, ele simplesmente não fala nada", nem "não respondo áudio por aqui".
Registro em `docs/ANNE_AUDIO_SILENCIO_2026-12-07.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem
daqui em diante:
- A Anne ignora o áudio do cliente ao decidir se responde: quem confere a última mensagem usa `ultimaParaAnne`
  (`audio-anne.ts`), e o texto mandado junto com o áudio é respondido normalmente, sem citar o áudio. Antes, um texto
  seguido de áudio ficava sem resposta e sem aviso.
- O modelo não vê o áudio do cliente no histórico, e a resposta perde qualquer frase sobre áudio antes de sair; se não
  sobrar nada, nada sai e a equipe é avisada.
- Cada áudio gera um aviso interno prioritário (um aberto por conversa; nenhum no Humano ou no Bloqueado). Nada vai ao
  cliente. Confirmação 40 min, relatório do Fernando e automações da secretaria não mudaram.
- Status em 07/12/2026: testado localmente (33 testes novos, suíte completa, tipos e build), enviado à `main` do
  GitHub (publicação, a pedido da equipe, commit 2503538); não testado com o WhatsApp real.

## MANAGER ADV no celular (07/12/2026)

Pedido da Dra.: "Agora deixo todo o site responsive para celular, para me mexer no meu celular". Só visual e layout.
Registro em `docs/CELULAR_2026-12-07.md`; padrões em `docs/DESIGN_SYSTEM.md` (linhas "Toque" e "Atendimento no
celular"). Valem daqui em diante:
- Tamanho de toque só com a variante `pointer-coarse:` (com mouse nada muda) e como altura mínima, nunca fixa: botão
  `h-auto` precisa crescer com o conteúdo. Campos de texto com 16px no toque.
- No celular (abaixo de 768px) o Atendimento mostra lista ou conversa, nunca as duas: abrir conversa grava
  `?conversa=` no histórico, "Voltar para a lista de conversas" e o voltar do aparelho voltam à lista; os alertas
  globais ficam acima da conversa; o painel do cliente só abre pelo botão.
- Conferir tela nova com `tools/demo-navegador/auditar-responsivo.mjs` (375×812, 360×780, 768×1024 com toque).
- Status em 07/12/2026: testado na demonstração (tipos, 2.020 testes e build). A maior parte foi à `main` do GitHub
  no commit a064764 (feito pela conta da equipe no meio do trabalho); o complemento está no commit aad62b7, não
  enviado. Não testado num celular de verdade.

## Arquivos recebidos: guardar, abrir e baixar (08/12/2026)

Pedido da Dra.: documento do cliente aparecia com "Arquivo não guardado (o armazenamento recusou o arquivo)"; ela quer
baixar qualquer documento e abrir o arquivo para ver. Registro em `docs/ARQUIVOS_RECEBIDOS_2026-12-08.md`; regra
técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- O armazenamento recusa caminho com acento ou símbolo ("Procuração.pdf"). Todo envio ao armazenamento monta o caminho
  com `src/lib/nome-arquivo.ts`; o nome original fica no registro (mensagem, Documentos, Drive) e no arquivo baixado.
- Qualquer formato de até 16 MB é guardado (o não reconhecido como arquivo genérico); só programa fica de fora.
- Na conversa, todo arquivo guardado tem Baixar à vista e prévia (PDF, foto, vídeo, áudio, texto, Word e Excel só com
  texto/valores); arquivo que falhou tem "Tentar de novo", que busca de novo no WhatsApp pelo id da mensagem.
- Status em 08/12/2026: testado localmente (suíte, tipos, build e demonstração) e enviado à `main` do GitHub
  (publicação, a pedido da Dra.); não testado com o WhatsApp nem o armazenamento reais (conferência no fim do registro).

## Atendimento inicial determinístico da Anne (08/12/2026)

Caso real: "Olá Dra. Carolina, gostaria de agendar uma consulta gratuita." recebeu "Sua solicitação fica com a equipe
responsável pelo atendimento, que responde por aqui." (número de Portugal, que a identificação tratava como inválido) e
a mensagem seguinte ficou sem resposta. Registro em `docs/ANNE_ATENDIMENTO_INICIAL_2026-12-08.md`; regras técnicas no
fim de `src/lib/atendimento/AGENTS.md` e de `src/lib/projuris/AGENTS.md`. Valem daqui em diante:
- Primeiro contato de cliente novo é decidido pelo servidor (`atendimento-inicial.ts`), antes do modelo e da pausa da
  IA: a agenda é lida e sai a mensagem institucional com 2 horários reais (`primeiraMensagemAna`), sem modelo. Sem
  leitura ou sem horário, sai o encaminhamento aprovado e a conversa vai de fato para a equipe.
- Número estrangeiro sem cadastro é cliente novo; o mesmo número completo cadastrado identifica; número só provável
  continua com a equipe.
- Quem pede consulta nunca recebe "Sua solicitação fica com a equipe responsável…", "Quer que eu consulte a agenda?",
  "Gostaria de agendar uma consulta?", "Aguarde o retorno da equipe" nem "Como posso te ajudar?"; recusa das opções
  relê a agenda.
- Status em 08/12/2026: testado localmente (suíte completa, tipos e build), commit na `main`, **não publicado**; não
  testado com o WhatsApp nem o ProJuris reais; a conversa real do cliente segue com a equipe; cinco decisões da Dra. no
  fim do registro.

## Triagem antes da Anne: robôs, propaganda e horário citado (10/12/2026)

Caso real: "Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã!..." recebeu "Esse
horário não está disponível." e horários da agenda. Registro em `docs/ANNE_TRIAGEM_ROBOS_2026-12-10.md`; regra técnica
no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- Toda mensagem passa por `triarMensagem` (`triagem-mensagem.ts`) antes de qualquer fluxo da Anne, em qualquer modo.
  Notificação automática, código, outro robô, propaganda, oferta, spam e ciclo entre robôs: nada sai, nada é lido
  (agenda, ProJuris, modelo), nenhum fluxo começa; contato conhecido, encaminhada ou caso ambíguo vão à equipe, também
  sem resposta. Pessoa com pedido real é sempre atendida, mesmo citando propaganda ou notificação como prova.
- Resposta da Anne não torna um número "contato conhecido". Ciclo entre robôs abre um disjuntor por conversa
  (`ANNE_CICLO_*`, 24 h) que só pedido claro de pessoa solta.
- Horário no texto só é pedido de horário com intenção de agendar (`pedidoDeHorarioValido`); "amanhã" não é "manhã".
- Status em 10/12/2026: testado localmente (suíte completa, tipos, build) e enviado à `main` do GitHub no commit
  d054b3d (publicação; commit da conta da equipe, junto com os nomes dos contatos); não testado com o WhatsApp nem o
  ProJuris reais; três decisões da Dra. no fim do registro.

## Nomes dos contatos do WhatsApp (10/12/2026)

Pedido da equipe: o nome no MANAGER ADV diferia do WhatsApp do escritório (perfil do cliente, nome antigo, número
estrangeiro tratado como brasileiro, nome cru do caso em avisos e relatórios). Registro em
`docs/WHATSAPP_NOMES_CONTATOS_2026-12-10.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em
diante:
- Contato salvo no WhatsApp do escritório = nome salvo, exatamente como está (códigos e anotações incluídos); não
  salvo = número no formato do país. O perfil do WhatsApp nunca decide o nome mostrado (fica só na ficha). Toda tela,
  aviso e lista usa `nomeExibicaoContato`/`exibidorDaAgenda` (`nomes-contatos.ts`); nunca `salvo || perfil || telefone`.
- Falha de leitura não apaga nome; contato fora da lista fica como estava; remoção em massa espera a confirmação da
  equipe; registros alterados ficam copiados (`copiaAnterior`). Só leitura no UltraMsg (`/contacts`, `/contacts/image`),
  que não salva, renomeia nem etiqueta contatos: o nome se muda no celular do escritório.
- Automática no monitor de 5 min (15 min sem leitura boa ou conversa nova, com tempo reservado) e manual em Canal e
  Agente → "Sincronizar contatos do WhatsApp" (sênior/admin), com resumo.
- Texto ao cliente usa `nomeParaCliente`: só a parte de nome de pessoa do nome salvo (`nomePessoaDaAgenda`), nunca
  código, anotação nem perfil; sem nome confiável, texto neutro. Nome jurídico (`casos.nome`, ProJuris, Drive) não muda.
- Status em 10/12/2026: testado localmente (suíte completa, tipos, build e demonstração) e enviado à `main` do GitHub
  no commit d054b3d (publicação; commit da conta da equipe); não testado com o WhatsApp nem o UltraMsg reais; seis
  decisões da Dra. no fim do registro.

## Consulta marcada não decide a intenção (10/12/2026)

Caso real: cliente com consulta marcada escreveu "Posso tirar uma dúvida ??" e recebeu "Deseja remarcar ou cancelar
esse agendamento?". Registro em `docs/ANNE_INTENCAO_CONSULTA_2026-12-10.md`; regra técnica no fim de
`src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- Com consulta vigente, o servidor lê o turno antes do modelo e da pausa da IA (`intencao-consulta-agendada.ts`, o
  mesmo no simulador). Cancelar e remarcar só com pedido explícito, pelos fluxos de sempre. Dúvida, pergunta,
  orientação ou pedido de falar com alguém vai para a equipe; data, horário ou link recebem os dados do recibo.
- Passagem para a equipe com o texto fixo ("Claro, {primeiro_nome}! 😊 … Equipe CS LAWYERS"), gravada antes do envio
  (conversa com a equipe, aviso prioritário único, Anne parada nessa conversa). Falha no envio fica escrita no aviso;
  envio incerto nunca é repetido. A consulta não é tocada.
- Nenhuma resposta pergunta "remarcar ou cancelar?" sem pedido de alteração no turno: a trava final passa a conversa
  para a equipe.
- Status em 10/12/2026: testado localmente (suíte completa, tipos e build) e enviado à `main` do GitHub (publicação, a
  pedido da equipe); não testado com o WhatsApp nem o ProJuris reais; cinco decisões da Dra. no fim do registro.

## Áudio enviado pelo celular do escritório (10/12/2026)

Pedido da Dra.: "só consigo escutar dos clientes mas não os que eu mandei pelo celular". O eco do celular era gravado
só com o texto "[arquivo enviado pelo celular do escritório]", sem tipo nem arquivo. Registro em
`docs/ATENDIMENTO_AUDIO_CELULAR_2026-12-10.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em
diante:
- Áudio do celular do escritório segue as regras do áudio do cliente: guardado no `case-documents` (caminho de
  `nome-arquivo.ts`), tocado por URL assinada de 5 min, nunca no Drive, em Documentos ou na Anne. O link vem do evento
  ou, sem ele, da leitura do chat do contato pelo id exato, só entre as mensagens do escritório (nada é enviado).
- O texto gravado continua o mesmo (a Anne e o relatório o leem): o áudio do escritório não conta como mensagem do
  cliente, não gera o aviso de áudio do cliente e o envio pelo celular continua pausando a Anne.
- Falha fica escrita na mensagem com "Tentar de novo"; anexo antigo do celular (sem tipo gravado) tem "Buscar áudio no
  WhatsApp", que só guarda se for áudio. Foto, vídeo e documento do celular não mudaram.
- Status em 10/12/2026: testado localmente (suíte completa, tipos, build e demonstração), commit na `main` local a
  pedido da Dra., **não enviado ao GitHub e não publicado**; não testado com o WhatsApp real.

## Trato feito pergunta antes de enviar (10/12/2026)

Pedido da Dra.: o "Trato feito" não envia direto a mensagem dos documentos base; pergunta antes e só envia com a
aprovação. Registro em `docs/TRATO_FEITO_CONFIRMACAO_2026-12-10.md`; regra técnica no fim de
`src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- O botão só abre a confirmação com o texto exato da mensagem oficial 05 (`confirmar-trato-feito.tsx`). Nada é criado,
  gravado ou enviado antes de "Enviar e registrar"; "Voltar" deixa o caso como estava.
- Sai só o texto aprovado: se o nome do cadastro ou a biblioteca mudarem no meio, nada é enviado. O resto do fluxo não
  mudou.
- Status em 10/12/2026: testado localmente (suíte, tipos, build e demonstração), commit na `main` local a pedido da
  Dra., **não enviado ao GitHub e não publicado**.

## Horários mais próximos da Anne (10/12/2026)

Pedido da Dra.: numa quinta com horários livres na quinta e na sexta, a Anne ofereceu só a segunda. Registro em
`docs/ANNE_HORARIOS_PROXIMOS_2026-12-10.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em
diante:
- Cliente novo marca de segunda a sexta (`diaDeConsulta`); a sexta conta como qualquer dia. Cadastrado continua só na
  sexta à tarde. As regras dadas ao modelo saem de um texto só (`REGRAS_AGENDA_RESUMO`).
- A oferta segue a ordem da agenda: hoje (agora + 3 h, horário de Brasília), amanhã, o próximo dia com horário livre.
  Nenhum dia livre é pulado (`ofertaSemPularDiaAna`). "Nenhum desses" tira só os horários já oferecidos; os dias só
  saem quando o cliente pede outro dia.
- "Tem algo mais cedo/mais próximo?", "nada antes de segunda?", "tem hoje?": o servidor relê a agenda e manda os
  primeiros horários livres ("Estes são os horários livres mais próximos na agenda:"); o modelo não responde isso.
- Continuam: 2 opções (decisão da Dra. se passam a 3), leitura do ProJuris ao vivo, cópia de 15 min, janelas de 15/30/45
  dias úteis, saudação oficial e o resto do fluxo.
- Status em 10/12/2026: testado localmente (suíte completa, tipos e build), commit na `main` local, **não enviado ao
  GitHub e não publicado**; não testado com o ProJuris nem o WhatsApp reais; seis decisões da Dra. no fim do registro.

## Horários reais mais próximos e reenvio (11/12/2026)

Pedido da Dra.: "A Anne deve sempre oferecer os horários reais mais próximos disponíveis e nunca prometer consultar ou
reenviar horários sem efetivamente fazê-lo." Registro em `docs/ANNE_REENVIO_HORARIOS_2026-12-11.md`; regras técnicas no
fim de `src/lib/atendimento/AGENTS.md` e de `src/lib/projuris/AGENTS.md`. Valem daqui em diante (substituem as 2 opções
de 07/12 e 10/12):
- A oferta são os 3 primeiros horários livres em ordem (`horariosMaisProximosAna`, `QUANTIDADE_OPCOES_ANA`), agrupados
  por dia numa linha só ("amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12) às 10h30 ou às 17h"). Nada de
  par manhã/tarde nem de um horário por dia.
- Reenvio ou lista ("Não apareceu a hora", "Pode mandar novamente?", "Quais são os horários?"…) e pedido imediato ("Pode
  ser agora", "Qualquer horário serve") são do servidor (`pedidoHorariosAgoraAna`): relê o ProJuris ao vivo antes de
  responder e manda os horários em texto simples; o modelo não responde isso. Sem leitura ou sem horário, a conversa vai
  de fato para a equipe. "Agora" nunca fura a antecedência de 3 horas.
- A trava final barra "vou enviar/reenviar", "já envio", "Qual dos horários anteriores…" e "não temos horários" sem
  leitura neste turno. Toda pergunta do servidor escreve de novo as opções em aberto.
- Para o cliente só vale leitura ao vivo (`aoVivo`): a cópia de 15 min ficou só para as telas da equipe e a agenda de
  reserva (cópia de 7 dias + Google) saiu. Reserva da Anne e da secretaria nunca é provisória (`semProvisoria`). Resposta
  do ProJuris em formato desconhecido é falha, nunca agenda vazia.
- Preferência que cabe em mais de uma opção oferecida ("Sexta de manhã") recebe a pergunta entre elas, sem nova leitura;
  "NÃO" ao lembrete sem horário lido passa a conversa para a equipe.
- Status em 11/12/2026: testado localmente (suíte completa, tipos e build), commit 92a2344 enviado à `main` do GitHub
  (publicação, a pedido da Dra.); não testado com o ProJuris, o WhatsApp nem o modelo reais; oito decisões da Dra. no
  fim do registro.

## Mensagem apagada para todos no WhatsApp (11/12/2026)

Pedido: mensagem apagada no WhatsApp com "Apagar para todos" continuava aparecendo na conversa do MANAGER ADV. Registro
em `docs/ATENDIMENTO_MENSAGEM_APAGADA_2026-12-11.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem
daqui em diante:
- O UltraMsg não tem evento de webhook para mensagem apagada (só recebida, criada, recibo e download). A exclusão é
  descoberta lendo o chat do contato (`chats/messages`, rota documentada) e procurando o tipo `revoked`: na conversa
  aberta (ao abrir, a cada 30 s e na volta da aba), no monitor de 5 min (conversas das últimas 72 h) e antes de a Anne
  responder. Um eventual evento de exclusão no webhook também marca. Ausência na leitura nunca apaga nada.
- "Apagar para mim" não muda nada no MANAGER ADV, como no WhatsApp.
- A mensagem fica no mesmo lugar, com horário e remetente, e mostra "🚫 Esta mensagem foi apagada" (também a apagada
  pelo MANAGER ADV). O texto original continua guardado e não aparece na tela, na prévia, na busca, no relatório nem
  para a Anne. Chave mestra `WHATSAPP_EXCLUSOES_DESLIGADA=1`.
- A Anne nunca responde nem lê o que o cliente apagou; apagada antes ou durante a resposta, a resposta escrita com ela
  não sai e o resto do turno é respondido uma vez.
- Status em 11/12/2026: testado localmente (suíte completa, tipos, build e demonstração), commit 92a2344 enviado à
  `main` do GitHub (publicação, a pedido da Dra.); não testado com o WhatsApp real (que a leitura do chat traga
  `revoked` ainda precisa ser conferido); quatro decisões da Dra. no fim do registro.

## Apagar o PDF enviado e escolher o nome do arquivo (11/12/2026)

Pedido da Dra.: a equipe não conseguia apagar os PDFs que mandava na conversa e quer escolher o nome do arquivo antes
de enviar ao cliente. Registro em `docs/ATENDIMENTO_ANEXO_NOME_APAGAR_2026-12-11.md`; regra técnica no fim de
`src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- Anexo guardado e ainda não enviado tem menu com "Apagar para mim" (sai da conversa para a conta, continua no caso e
  em Documentos); "Apagar para todos" fica travado com o motivo.
- O prazo de 2 dias para apagar para todos conta do envio ao cliente. Sem o id do eco, o anexo enviado é achado no chat
  do contato só como a única mensagem nossa do mesmo tipo no intervalo do envio, com o mesmo nome quando o chat o traz;
  na dúvida, nada é apagado.
- Antes de enviar um documento, a equipe escreve o nome que o cliente recebe (`nome-anexo.ts`, extensão mantida, até
  120 caracteres, conferido também no servidor). Foto não tem nome. O balão mostra o nome enviado e guarda o original
  em `arquivoOriginal`; o arquivo do caso, Documentos e o Drive não mudam de nome.
- Status em 11/12/2026: testado localmente (suíte completa, tipos, build e demonstração no computador e no celular) e
  enviado à `main` do GitHub (publicação, a pedido da Dra.); não testado com o WhatsApp real; duas decisões da Dra. no
  fim do registro.

## Conta própria com acesso administrativo (11/12/2026)

Pedido do Luis: deixar de usar a conta da Dra. e entrar com a própria conta (Google, e-mail informado por ele) no mesmo
escritório, com o acesso administrativo dela e sem os atos de advogado. Registro em
`docs/ACESSO_ADMINISTRATIVO_2026-12-11.md`; SQL em `docs/sql/A11b_acesso_administrativo.sql`. Valem daqui em diante:
- Causa: em 11/12/2026 a produção não tinha A01, A03, A11 nem A14/A15 (conferido sem login). Sem a A11 cada login vê só
  as próprias linhas, e todo dado do escritório tem `owner_id` = conta da Dra. A solução é a conta do escritório da A11
  mais o papel `admin` em `user_roles`; nada de banco novo, cópia, senha ou sessão dividida.
- `admin` = acesso administrativo e operacional da sênior. Ato de advogado fica com advogado: aprovar checklist e minuta
  (sênior ou júnior, `approve_material` depois da A11b), validar auditoria, confirmar protocolo, revisar como revisora e
  aprovar a base jurídica (só a sênior, `podeDecidirBaseJuridica`).
- Papel só por SQL com autorização da Dra. (A11b para o Luis; `acesso_liberado` para pessoas novas). Abrir a entrada do
  WhatsApp numa conta que não é a do escritório é recusado.
- Repositório público no GitHub: plano no registro.
- Status em 12/12/2026: código publicado (c5bd515). Na produção, por volta de 00h30–00h45, com autorização do Luis:
  A01, A03, A14/A15, A11 e A11b aplicadas pelo editor SQL do Lovable Cloud, e a conta de teste sem papel. Conferido por
  consultas e por simulação do login do Luis; falta o primeiro acesso real dele e o teste das duas contas juntas.
  Decisões da Dra. no fim do registro.

## Padrão de movimento (12/12/2026)

Pedido da equipe: só animações, transições e microinterações, com o Váltrio ADV (`ValtrioADV-OG`) como referência.
Registro em `docs/MOVIMENTO_2026-12-12.md`; padrões em `docs/DESIGN_SYSTEM.md` (seção "Movimento", que prevalece sobre
os valores de `docs/research/MOTION_GUIDELINES.md`). Valem daqui em diante:
- Todo movimento sai de `src/styles/movimento.css`: rápido `--motion-fast` 150ms (hover, clique, menus, dicas), padrão
  `--motion-base` 240ms (modal, gaveta, abas, recolher, entrada, troca de tela), elaborado `--motion-slow` 600ms só no
  que se desenha uma vez; `--ease-out-expo` para entrar e deslizar, `--ease-out-quart` para estados; clique com
  `--press-scale` 0,97. Nada de duração ou curva solta; sem dependência de animação nova (CSS, Tailwind e
  `tw-animate-css`).
- Componentes base já animam (utilitários `mv-surgir`, `mv-modal`, `mv-gaveta`, `mv-recolhivel`, `mv-entrada`); não
  pôr duração própria por cima.
- Nada em loop além de carregamento real e gravação de voz; indicador de estado pulsa duas vezes e para. Nada de 3D,
  parallax, flutuação ou coreografia de abertura longa.
- Lista e conversa do Atendimento não animam a cada mensagem nova nem a cada atualização em tempo real.
- `prefers-reduced-motion`: escala e deslocamento zerados, tudo direto ao estado final.
- Status em 12/12/2026: testado na demonstração (computador e celular, auditoria responsiva), tipos, 2.913 testes e
  build ok; commit fb67ffe enviado à `main` do GitHub (publicação, a pedido da equipe); não testado num celular de
  verdade; duas decisões da equipe no fim do registro.

## Agendamento automático da Anne sem encaminhamento por falha de leitura (14/12/2026)

REGRA PERMANENTE: Todo novo cliente elegível que demonstrar intenção de agendar uma consulta deverá receber automaticamente pelo menos duas opções reais de horários consultadas no Projuris, sempre que existirem. A transferência para atendimento humano não poderá substituir o fluxo normal de agendamento.

Caso real: "Olá Dra. Carolina, gostaria de agendar uma consulta gratuita." recebeu a saudação e "Seu atendimento foi
direcionado à nossa equipe…". O ProJuris recusava (403) o pedido de token feito dentro do webhook, e desde 11/12 (só
leitura ao vivo) cada recusa virava encaminhamento. O monitor, com a mesma credencial, lia normalmente. Registro em
`docs/ANNE_AGENDA_ADIADA_2026-12-14.md`; regras técnicas no fim de `src/lib/atendimento/AGENTS.md` e de
`src/lib/projuris/AGENTS.md`. Valem daqui em diante:
- Token do ProJuris compartilhado entre as instâncias (`token-compartilhado.server.ts`, registro `projuris-token` de
  `ana_monitoramento`, só servidor), renovado pelo monitor de 5 min (etapa `agenda-adiada`, a primeira depois de
  `pausa-ia`). Recusa de token registra `projuris_token_recusado` (status, `cf-ray`, título; sem corpo, token ou
  credencial).
- Agenda sem leitura com falha passageira, nada enviado e antes da 3ª tentativa: o turno é adiado
  (`agenda-adiada.ts`, `iaExecucao.adiadaAgenda`); nada sai e a conversa não vai à equipe. Só a recuperação do
  monitor o retoma (`origem: 'recuperacao'`) e oferece os horários reais. A equipe assume só na 3ª tentativa (aviso com
  o motivo), com credencial ausente ou resposta inválida, ou pelos motivos que já existiam. Mesmo adiamento sem acesso
  ao ProJuris antes de reservar.
- Continuam: leitura só ao vivo, nenhuma cópia ou horário antigo para o cliente, trava das frases proibidas, releitura
  antes de reservar, confirmação só com recibo.
- Status em 14/12/2026: testado localmente (suíte completa, tipos, lint e build); não testado contra o ProJuris, o
  UltraMsg nem o WhatsApp reais; causa exata do 403 não confirmada (registros novos dirão); duas decisões no fim do
  registro.

## Arquivos do cliente sem o original (14/12/2026)

Pedido: "preciso conseguir ver todos os arquivos enviados pelo cliente e conseguir baixar também". Fotos apareciam como
"Pré-visualização indisponível [imagem recebido pelo WhatsApp]", sem arquivo, sem motivo e sem "Tentar de novo".
Registro em `docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. Valem
daqui em diante:
- Todo arquivo do cliente (foto, documento, vídeo) sem o original tem saída: busca no chat do contato no UltraMsg pelo
  id exato (só leitura), feita pelo monitor de 5 min (até 3 vezes, últimas 72 h), ao abrir a conversa e pelo botão
  "Buscar no WhatsApp" (sem limite). Se o WhatsApp não devolve mais o arquivo, só o cliente reenviando.
- A chegada marca a conversa (`arquivosPendentes.proxima`) e liga o arquivo à mensagem em até 3 rodadas com pausa;
  falha nessa gravação nunca trava a mensagem nem a Anne. Conteúdo já guardado no caso é reaproveitado, sem cópia nova
  em Documentos.
- O balão nunca mostra a marcação entre colchetes: "Guardando a foto…" nos 2 primeiros minutos, depois "Foto ainda não
  guardada no MANAGER ADV" com o botão. Nada é enviado ao cliente.
- Status em 14/12/2026: testado localmente (3.000 testes, tipos, lint, build e demonstração) e enviado à `main` do
  GitHub (publicação, a pedido da equipe); não testado com o WhatsApp nem o armazenamento reais; causa exata em
  produção não confirmada (sem registros daqui).

## Anne sem silêncio (15/12/2026)

REGRA PERMANENTE: toda mensagem legítima de cliente termina em resposta da Anne, conversa com a equipe ou aviso
prioritário. Silêncio só quando foi decidido e registrado (robô, propaganda, áudio, pausa, agradecimento).

Caso real: o Lovable pausou o banco por falta de créditos (noite de 14/12 até 14h59 de 15/12). O webhook tratava a leitura
vazia como "WhatsApp desligado", respondia 200 e as mensagens sumiam, sem aviso a ninguém. Registro em
`docs/ANNE_SEM_SILENCIO_2026-12-15.md`; regras técnicas no fim de `src/lib/atendimento/AGENTS.md` e de
`src/lib/projuris/AGENTS.md`. Valem daqui em diante:
- Falha de leitura nunca é lida como configuração desligada: o webhook responde 503, registra e avisa a equipe pelo
  UltraMsg (`MANAGER_AVISO_ROTINAS_WHATSAPP`).
- O monitor busca no WhatsApp o que o webhook não gravou (`resgate-mensagens`, chave `WHATSAPP_RESGATE_DESLIGADO=1`).
  Cliente novo ou marcação em andamento recebe resposta até 24 h depois, das 8h às 20h, depois de conferir no chat que a
  equipe não respondeu; os demais geram aviso.
- Envio recusado só é repetido depois de conferir na lista do UltraMsg que não saiu; na dúvida, nunca reenvia.
- A agenda da Anne não depende de `modo_teste` (`agendaDaAnneLigada`). O id da conversa vem da linha de `casos`, nunca
  de `dados`.
- Reserva, remarcação ou cancelamento que o ProJuris recusa antes de gravar volta para a recuperação
  (`falhaAntesDeGravar`); o cliente só recebe aviso de falha na 3ª tentativa. Gravação incerta nunca é repetida.
- Nome salvo com código RT ou AC é cliente da casa e não recebe a mensagem inicial sem pedir consulta; conversa que
  começa com agradecimento também não.
- Todo fim de turno diz o motivo (`anotar`, `rastreio.ts`), e o inesperado aparece no Log de auditoria.
- `anne-ponta-a-ponta-2026-12-15.test.ts` cobre os 22 cenários do webhook ao envio; mudança na Anne não pode quebrá-lo.
- Status em 15/12/2026: testado localmente (3.062 testes, tipos, lint e build) e enviado à `main` do GitHub (publicação); não testado
  com o WhatsApp nem o ProJuris reais; quatro decisões da equipe no fim do registro.

## Relatório do Fernando: nomes, 5 dias e só pessoas (15/12/2026)

Pedido: as notificações das 09h e das 16h mostravam telefone no lugar do nome, pendências antigas, propaganda e mensagens
automáticas. Registro em `docs/RELATORIO_FERNANDO_2026-12-15.md`; regra técnica em `src/lib/atendimento/AGENTS.md`. Valem
daqui em diante (substituem o formato de 30/11):
- O nome é o da agenda do WhatsApp do escritório ou o número, nunca o perfil do WhatsApp.
- Só entra pedido de pessoa, sem resposta, aberto há no máximo 5 dias corridos. Cobrança não reinicia a contagem. Quem
  fica de fora continua no Atendimento e na fila, sem alteração; caso ambíguo aparece na auditoria da fila.
- A lista é lida na hora do envio (`relatorio-elegibilidade.ts`) e não depende da fila gravada. Falha de leitura não
  reserva nem envia.
- Texto só no modelo aprovado, com todos os clientes, sem link nem rodapé; acima de 3.500 caracteres, partes numeradas.
- Não há transcrição de áudio: "Áudio precisa de análise".
- Sai só em dia útil (decisão de 15/12/2026): segunda a sexta, fora de feriado nacional, às 09h e às 16h.
- Status em 15/12/2026: testado localmente e commitado, **não publicado**; não testado com o WhatsApp real.

## Agente de Confirmação, trava de grupos e horários de cliente novo (15/12/2026)

Pedido da Dra.: a confirmação das consultas sai da rotina do Claude, que depende do Chrome aberto, e passa ao servidor.
Registro em `docs/AGENTE_CONFIRMACAO_2026-12-15.md`, auditoria do dia em `docs/MANAGER_ADV_AUDITORIA_2026-12-15.md` e
próximos passos em `AI_HANDOFF.md`; regras técnicas no fim de `src/lib/atendimento/AGENTS.md`. Valem daqui em diante:
- Cliente novo começa só às 11h00, 11h30 e, de 30 em 30 minutos, das 13h30 às 17h30, de segunda a sexta. Nada começa entre
  12h00 e 13h30. Cliente cadastrado continua na sexta, das 13h30 às 17h30.
- Nenhum agente escreve em grupo, exceto no EQUIPE CS. A trava fica na camada de envio (`canais/grupos.ts`).
- O Agente de Confirmação nasce desligado. Ligado, substitui o lembrete das 08h e a confirmação de 40 minutos. Só ligar
  junto com o desligamento da tarefa do Claude "Agente de Confirmação Atendimento Inicial"; com as duas, o cliente recebe
  em dobro.
- Os textos do agente são os do documento da Dra. e não podem ser editados nem completados.
- Rotina não filtra `casos` só por campo de dentro de `dados`: usar a data no banco ou os ids.
- O Painel pergunta `material_status` só dos casos que têm aprovação de checklist registrada; nunca um por caso.
- Consulta provisória vencida há mais de 24 h não é mais tentada no ProJuris: fica o aviso para a equipe.
- O job `recuperar-ana` de 1 minuto está ativo no Lovable e não deve ser desligado.
- Status em 15/12/2026: **publicado** (230a580 às 22h34 e d2eb393 às 23h13), 3.230 testes, tipos, lint e build ok. O Agente
  de Confirmação continua **desligado** e sem teste com o WhatsApp nem o ProJuris reais. Seis pontos para a Dra. confirmar
  no registro.

## Identidade visual (obrigatória)

`docs/IDENTIDADE_VISUAL.md` é a referência. Em resumo:
- O nome da plataforma é sempre **MANAGER ADV**; a logo "CS" (`src/assets/brand/`) é só o símbolo e não pode ser
  redesenhada, recolorida nem distorcida.
- Paleta Teal Ocean desde 03/12/2026 (substituiu o turquesa `#00C9CB`/`#017F80`): `#0B6B6E` para ação, texto de
  destaque e foco; `#062C30` no hover do primário, no menu e no login; `#0FA3A8` em gráficos e carregamento; `#2ED4C7`
  como destaque sobre o menu escuro; `#82ECE4` e `#D9FAF6` em realces e fundos suaves; neutros grafite. Escala
  `--turquoise-*` (nome mantido) e contrastes em `docs/IDENTIDADE_VISUAL.md`. A logo CS continua com o turquesa dela.
- Todas as cores vêm dos tokens de `src/styles.css`. Nada de HEX solto em componente: crie o token e documente.
- Sucesso e erro continuam com as cores atuais. O alerta passou do amarelo `#FFE600` para âmbar suave (pedido da
  Dra. em 27/11/2026); tokens `pending`, `pending-foreground`, `pending-border`, `pending-strong` e `warning-*`.
- Petições (Visual Law/DOCX) mantêm o timbre e o aqua do escritório (`#00ACA7`), salvo pedido da Dra.; a troca para o
  Teal Ocean não as incluiu.

## Skills de design

Instaladas em `~/.claude/skills` (detalhes, limitações e conflitos em `docs/SKILLS_SETUP.md`):
- `/impeccable`: o sistema é modo **Operate**. Ler `reference/craft-floor.md` antes de editar interface.
- `/humanizer`: revisar todo texto novo de interface e documentação.
- `/web-design-guidelines`: revisar os arquivos de interface alterados.
- `/ui-ux-pro-max`: consulta de estilos, UX e stack (o script precisa de Python; sem ele, ler os CSV de `data/`).
- `/design-taste-frontend` (Taste Skill): só como referência das regras anti-"cara de IA"; não usar para construir
  telas do sistema (é feita para sites institucionais e tem um hook que roda `node`).

O executável da Impeccable (captura de tela/movimento e detector) não está autorizado; não rodar sem pedido da Dra.

## Como pré-visualizar telas internas

A demonstração local (`tools/demo-navegador`, dados fictícios, nada sai do computador) é a forma de ver as telas sem
login: configuração `demo-navegador` de `.claude/launch.json` (porta 8090) ou
`node node_modules/vite/bin/vite.js --config tools/demo-navegador/vite.spa.config.ts`. Login: qualquer e-mail e senha
com 6+ caracteres. Detalhes em `tools/demo-navegador/LEIA-ME.md`.
