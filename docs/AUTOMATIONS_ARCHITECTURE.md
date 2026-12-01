# Automações críticas do MANAGER ADV: arquitetura

Correção pedida pela Dra. Carolina em 27/11/2026 e implementada entre 27 e 29/11/2026. Cobre duas automações:

1. **Relatório ao Fernando** (WhatsApp +55 11 99173-7442), às 09h00 e às 16h00 de São Paulo, com os clientes que
   aguardam retorno dele.
2. **Confirmação de consulta 40 minutos antes** (10h00 → 9h20; 14h00 → 13h20; 16h30 → 15h50).

Testes e evidências: `docs/AUTOMATIONS_QA.md`.

## 1. Causas reais

| # | Causa | Evidência |
|---|---|---|
| 1 | **O agendador cortava o monitor no meio.** O job agendado do Lovable chama a rota e encerra a chamada em poucos segundos, cancelando o processamento junto. O monitor `monitorar-ana` rodava até ~45 s dentro da própria requisição, em 15 etapas; o relatório do Fernando era a última. As etapas finais não chegavam a rodar e o estado final do ciclo não era gravado, então nada aparecia na auditoria. | Documentação oficial do Lovable (Jobs): a chamada "times out after a few seconds, and your app's handler is cancelled with it". Código antigo: `ORCAMENTO_MS = 45000`, relatório como última etapa. O relatório das 09h de 27/11 ainda saiu (ciclo curto); depois de 12c88bd (27/11 10h09), que pôs uma varredura de 12–20 s antes dele, o ciclo passou a estourar o corte. |
| 2 | **O relatório dependia de uma varredura que não terminava.** Desde 12c88bd ele exigia uma verificação completa de todas as conversas iniciada no próprio horário. A etapa de varredura recomeçava do zero a cada 30 min; numa base grande (histórico do WhatsApp importado) a passagem nunca terminava, e o relatório esperava até 15 min antes do fim da janela (17h15 para o das 16h; 10h45 para o das 09h). | `reconciliarFilaAdvogado` com `inicioMinimo = agora − 30 min` no monitor; `MINUTOS_LIMITE_ESPERA = 15` no relatório. |
| 3 | **A confirmação saía 2 h antes, não 40 min.** Em 26/11 (b1089c8) o padrão passou a 120 min, configurável. | `ANTECEDENCIA_CONFIRMACAO_PADRAO_MIN = 120`. |
| 4 | **Regras antigas calavam a confirmação sem aviso.** "Lembrete do dia há menos de 90 min" (b72354f) bloqueava justamente o exemplo da Dra. (consulta 10h: lembrete às 8h, confirmação às 9h20). Também "equipe falou da consulta nas últimas 3 h" e "presença já confirmada pelo lembrete". | `politicaConsultaDia(..., 'confirmacao')`. |
| 5 | **A confirmação dependia da Anne conversacional.** A rotina parava com o agente desligado no canal (`agente_ativo`); o motor transformava em simples aviso quando a conversa estava em modo Humano ou Bloqueado (Anne pausada na conversa vira Bloqueado) ou quando a equipe tinha escrito havia pouco; a conferência final do envio barrava automação com o agente desligado. | `enviarConfirmacoesConsulta` antigo, `decidirConfirmacaoSecretaria`, `decidirAcao` (motor), `enviarComRegras`. |
| 6 | **Consultas sem vínculo seguro não geravam nada.** A confirmação só olha conversas com consulta e recibo da agenda; compromisso do ProJuris sem vínculo seguro com uma conversa continua só na lista "Compromissos do ProJuris sem vínculo seguro" do painel do Atendimento. | `sincronizarConsultasProjuris` (sem mudança: nunca vincular por suposição). |

O que não foi possível provar daqui: o histórico real do job no Lovable e o estado gravado em `ana_monitoramento`
em produção (precisa de login no Manager ADV ou no Lovable). O painel novo mostra isso; veja a seção 9.

### 30/11/2026: relatório das 09h não chegou com a versão d3763bf publicada

A documentação do Lovable não garante o `waitUntil` nem diz a duração da chamada ("a few seconds"). Sem ele, a camada
roda dentro da chamada cortada. Na d3763bf, cada execução gastava até 8 s na verificação da fila **antes** de decidir
o envio (e, sem nenhuma verificação completa anterior, essa etapa relia todas as conversas e só salvava o progresso
no fim), então o envio podia nunca ser alcançado. Correção: verificação curta (~1,5 s; 6 s em segundo plano) sem
espera, envio no horário com aviso, progresso salvo por página, confirmações e relatório em paralelo e primeiro,
trava de 45 s e marca de início de cada execução (`operacional-critico-inicio`) para o painel acusar execuções
cortadas ("Execuções cortadas") e se rodaram em segundo plano.

### 01/12/2026: relatórios de 30/11 16h e 01/12 09h não chegaram (versão de 30/11 publicada)

Análise do código publicado (sem acesso ao painel de produção, que pede login). Duas falhas, cada uma suficiente:

1. **Corte da chamada gastava as tentativas.** O pacote do Lovable tem um modo de publicação sem `waitUntil`
   (`lovable-fetch-bundle`, que exige exatamente a versão do Nitro fixada no projeto); nele tudo roda dentro da chamada
   que o agendador corta em poucos segundos. O relatório gravava a reserva **antes** de montar a lista (que lê todas as
   conversas com pendência, com o histórico inteiro). Corte nesse meio → a execução seguinte concluía "não saiu" (a
   reserva não tinha o cabeçalho para conferir) e gastava uma das 5 tentativas; em uns 45 min o horário desistia.
   Correção: lista e texto montados antes; a reserva já leva o cabeçalho e só é gravada no instante do envio (corte
   antes disso não deixa rastro e a próxima execução monta de novo); configuração lida só nos campos necessários;
   lista e checagem do número lidas juntas; verificação da fila de 1 s dentro da chamada; auditoria depois do envio.
2. **O número do Fernando podia virar "contato de cliente".** A trava de segurança bloqueava o relatório de vez se
   qualquer conversa tivesse o número configurado. Se o Fernando respondeu um relatório ou escreveu ao número do
   escritório, a entrada aberta criou uma conversa com o número dele, e todos os relatórios seguintes ficaram
   "bloqueado". Correção: só cliente identificado (vínculo do ProJuris, cliente da casa, contrato, consulta ou etapa
   além da inicial) bloqueia; a conversa do próprio destinatário nunca entra na lista dele; e o webhook ignora o número
   do responsável (configurado e padrão), como já fazia com a revisora: as mensagens dele não viram conversa nem
   recebem resposta da Anne, e o eco do relatório não entra em conversa nenhuma (decisão autorizada em 01/12/2026).

Como saber qual das duas aconteceu: painel Integrações → Automações críticas ("bloqueado — pertence a um contato de
cliente" = falha 2; "falhou" com 5 tentativas ou execuções cortadas = falha 1) ou a busca pelo final 7442 no
Atendimento.

## 2. Visão geral

```
Job do Lovable (1 min) ── POST /api/public/atendimento/automacoes-operacionais ── 202 na hora
                                                                                  └─ waitUntil → camada crítica (origem "minuto")
Job do Lovable (5 min) ── POST /api/public/atendimento/monitorar-ana ─────────── 202 na hora
                                                                                  └─ waitUntil → camada crítica (origem "monitor")
                                                                                              → monitor das demais automações (≤ 25 s no total)
                                                                                              → nomes da agenda e saúde da Anne
Camada crítica (src/lib/atendimento/operacional/camada.server.ts)
  trava "operacional-critico-trava" (retomada depois de 90 s)
  1. confirmações 40 min antes      → tarefas "tarefa:confirmacao:<telefone>:<início>"
  2. relatório do Fernando           → registro "relatorio-advogado:<número>:<dia>T<hh:mm>"
  3. manutenção (recibo "entregue", remarcadas, incertas vencidas)
  4. estado do WhatsApp (UltraMsg, no máximo a cada 15 min)
  estado "operacional-critico" → painel Integrações → Automações críticas; alerta no Atendimento
```

- **Segundo plano** (`operacional/segundo-plano.ts`): o Nitro (preset cloudflare-module) pendura o `waitUntil` do
  Cloudflare Workers na própria requisição (`request.waitUntil` e `request.runtime.cloudflare.context`). A rota
  responde 202 e o trabalho continua por até ~30 s. Sem `waitUntil` (testes, servidor local), roda dentro da
  requisição como antes; a camada crítica vem primeiro e é curta, e tudo é retomável.
- **Sem infraestrutura nova**: nenhuma tabela, migração, fila externa ou dependência paga. As tarefas usam a tabela
  existente `ana_monitoramento` (só service role), com a chave primária como chave idempotente.
- **Sem IA**: todas as decisões são determinísticas; nada passa pelo modelo.

## 3. Camada conversacional e camada operacional

| | Camada conversacional (Anne responde) | Camada operacional (confirmação, relatório) |
|---|---|---|
| Anne desligada no canal (`agente_ativo`) | para | **continua** |
| IA pausada (chave do Claude recusada) | para | **continua** |
| Equipe, Fernando ou Dra. atendendo (controle humano, Híbrido) | para | **continua** |
| Conversa em modo Humano | para | **continua** |
| Anne pausada na conversa (legado `pausa`) | para | **continua** |
| Mensagem recente da equipe | adia | **continua** |
| Conversa em modo Bloqueado definido pela equipe ("nenhuma automação") | para | **não envia; aviso com texto pronto** |
| Contato bloqueado, não liberado ou não vinculado à conversa | para | **não envia; aviso** |
| Consulta cancelada, realizada, com ausência ou remarcada | — | **não envia** (a remarcada recebe no horário novo) |
| Cancelamento/remarcação em andamento ou falha de agenda registrada | — | **não envia; aviso** |
| Modo de teste, instrução operacional suspendendo, automação desligada pelo escritório, permissão desligada | — | **não envia** (registrado) |
| Permissão "com aprovação" | — | **não envia; aviso com texto pronto** |
| WhatsApp desligado no Manager | para | **não envia; aviso** |

A conferência final no ponto único de envio (`enviarComRegras`) ganhou o modo `operacional`
(`conferirReservaOperacional`): exige só a reserva desta automação e deste texto, recente. O destino continua sendo
buscado no servidor (contato liberado e vinculado, restrições de produção, `contatoEsperado`). A reserva de envio
(`envioAna` + `secretaria.envio`) faz o eco do UltraMsg ser reconhecido como envio do sistema, então a confirmação
não pausa a Anne.

## 4. Registro de tarefas

Módulo puro `operacional/tarefas.ts` e gravação em `operacional/tarefas.server.ts`.

| Estado | Significado |
|---|---|
| `pendente` | criada, ainda não enviada |
| `processando` | reservada por uma execução (token); chamada ao provedor em curso |
| `enviada` | o UltraMsg aceitou (recibo com id). **Não é "entregue".** |
| `entregue` | há recibo do WhatsApp (`message_ack` entregue/lida) gravado na mensagem |
| `retentando` | falha temporária; nova tentativa em `proximaTentativaEm` |
| `incerta` | a chamada caiu sem resposta; só volta a tentar depois de conferir no provedor |
| `falhou` | falha definitiva ou tentativas esgotadas; equipe avisada |
| `bloqueada` | regra impediu (sem vínculo, sem recibo, Bloqueado...); equipe avisada |
| `cancelada` | não é mais necessária (cancelada, remarcada, desligada, modo de teste...) |
| `perdida` | o prazo útil passou sem envio; nunca sai atrasada; equipe avisada |

- Chave da confirmação: `tarefa:confirmacao:<chave do telefone de destino>:<início ISO>`. A mesma consulta no
  ProJuris e no Google, ou em duas conversas do mesmo número, gera a mesma chave: sai uma vez.
- Cada mudança é uma troca condicional pela versão (`estado->>versao`); quem perde não envia.
- O registro guarda só os 4 últimos dígitos do telefone, horários, estados e motivos.
- O relatório do Fernando manteve o registro que já existia (`relatorio-advogado:<número>:<dia>T<hh:mm>`, uma
  linha por horário e destinatário), agora com conferência no provedor e falha definitiva. Isso evita qualquer
  duplicidade na transição. O painel mostra os dois registros.

## 5. Regras de disparo

### Confirmação (`operacional/confirmacao.ts`, `confirmacao-consulta.server.ts`)

- Sai na primeira execução em que faltam no máximo 40 min e mais de 30 min. Com o job de 1 min: no minuto exato
  (10h → 9h20). Só com o monitor de 5 min: na primeira passagem dos 5 min (horários múltiplos de 5 caem no minuto).
- Com 30 min ou menos, não sai: vira tarefa `perdida` e aviso prioritário "não saiu até 30 min antes".
- Antecedência: 40 min. Valor gravado antes da regra (os 120 min de 26/11) é ignorado; só conta uma escolha feita
  na tela depois de 27/11/2026 17h (`confirmacaoAntecedenciaDefinidaEm`).
- Texto: modelo oficial da biblioteca, só com as variáveis autorizadas — T02 de manhã ("Bom dia"), T08.2 a partir
  do meio-dia; sem modelo ativo, o texto aprovado `/confirmar`. Nunca reescrito por IA. Os modelos oficiais de
  confirmação não levam link do Meet, então o envio não inclui link (o aviso de consulta sem link continua).
- Validações antes de enviar: consulta de hoje com recibo da agenda oficial (`reservaCalendar.inicio`), situação não
  cancelada/realizada/ausência, compromisso não suspenso pelo ProJuris, contato liberado e vinculado, chave do
  escritório e permissão ligadas, sem instrução suspendendo, fora do modo de teste, sem cancelamento/remarcação em
  andamento, confirmação desta ocorrência ainda não enviada.
- Regras retiradas da confirmação (o lembrete das 08h continua igual): lembrete há menos de 90 min, equipe falou da
  consulta nas últimas 3 h, presença já confirmada pelo lembrete.
- Respostas ("ok", "não posso", "remarcar", dúvidas, ausência de resposta) seguem os fluxos existentes:
  `confirmacao40Respondivel`/`registrarRespostaConfirmacao40` e, com a secretaria ligada, a automação registrada por
  `concluirEnvioRotina` (reagendamento só com recibo da agenda). Nada é cancelado por resposta.

### Relatório do Fernando (`relatorio-advogado.server.ts`)

- Horários da configuração central (padrão 09:00 e 16:00), segunda a sexta, sem feriado nacional, no expediente
  (09:00–17:30). Janela de cada horário: 2 h ou o fim do expediente. Só o último horário com janela aberta é
  recuperado (relatório das 09h perdido sai até 11h; nunca relatórios acumulados).
- Verificação da fila no horário (`verificarAlteradasDesde`): só as conversas alteradas (`updated_at` ou
  `last_message_at`) desde a marca verificada. Conversa sem alteração não tem pedido novo. A passagem completa
  continua no monitor, de onde parou, e uma nova só começa 6 h depois da última terminada (`manterReconciliacao`).
- Desde 30/11/2026 o relatório **não espera** a verificação: ela tem ~1,5 s dentro da chamada do agendador (6 s em
  segundo plano) e o relatório sai no horário de qualquer jeito; sem verificação completa, avisa que a lista não pôde
  ser validada. "Não há clientes aguardando" só com verificação completa e sem falhas. A verificação avança um pouco
  a cada execução (parte `fila-fernando` da camada), com o progresso salvo a cada página.
- Lista (formato curto da Dra., 30/11/2026, `relatorio-fernando.ts`): pendências abertas que pedem ação do advogado,
  inclusive de dias anteriores. Saem só quando a equipe responde de fato, marca Respondido/Concluir
  (`marcarEncaminhamento`) ou o próprio cliente diz que resolveu/não precisa mais. O envio nunca muda o status.
- Não entram (`analisarPendencia`, `pedido-cliente.ts`, sem IA, lendo todas as mensagens da solicitação):
  agradecimento, saudação, encerramento, bênção, risada, conversa pessoal sem assunto do escritório, arquivo sem
  texto, propaganda/bots (filtro comercial). Agradecimento depois de um pedido sem resposta não encerra o pedido.
  A verificação da fila usa a mesma regra para não abrir pendência sem pedido, e o filtro "fila do advogado" do
  Atendimento mostra só o que vai ao relatório.
- Por cliente: nome (primeiro nome; nome e sobrenome se dois tiverem o mesmo; telefone só sem nome identificado),
  motivo em até 10 palavras (rótulo do assunto ou as primeiras palavras do próprio cliente) e tempo ("2 dias",
  "5 h"). Sem transcrição, processo, segredo de justiça, status, link por conversa ou divisórias.
- Ordem: 🔴 urgências jurídicas (audiência/perícia próxima, intimação/citação, prazo, prisão, despejo, penhora,
  bloqueio, violência/ameaça, ou audiência/perícia registrada nos próximos 7 dias) e depois 🟡 as demais, cada grupo
  pelo maior tempo de espera. Um item por cliente (mesmo telefone em várias conversas: o pedido mais antigo).
- No máximo 10 clientes e 1.500 caracteres; o restante vira "+ N clientes na lista completa: <link>", um único
  link (`/atendimento?fila=advogado`, que abre o Atendimento filtrado na fila do advogado). Sem pendências e com
  verificação completa: só "✅ Nenhum cliente aguardando retorno neste momento."
- Auditoria sem envio (Atendimento → Automações → Secretaria digital → Auditoria da fila do advogado): prévia do
  relatório e a classificação de cada pendência aberta (no relatório ou fora, com o motivo).
- Destinatário exclusivo: o número configurado; número que pertence a contato de cliente é bloqueado.
- WhatsApp desligado no Manager: o relatório não sai (fica registrado no painel).

## 6. Duplicidade

- Chave primária da tarefa/registro + troca condicional pela versão: duas execuções simultâneas (job de 1 min,
  monitor de 5 min, "Executar agora", rota antiga) reservam uma vez só.
- Trava da camada: uma execução por vez; trava de execução interrompida é retomada depois de 90 s.
- Reserva na conversa (`confirmacao40` com `tarefa`) por CAS antes do envio; nova tentativa só pela mesma tarefa.
- Webhook repetido: o eco da confirmação (`ecoDaConfirmacao`) só grava evidência uma vez; recibos usam o id do
  WhatsApp.
- Reinício no meio do envio: a tarefa fica `processando`; depois de 2 min, a próxima execução confere a evidência
  (recibo gravado, mensagem da automação, eco do webhook) e a lista do UltraMsg antes de qualquer nova tentativa.
- Remarcação: a tarefa do horário antigo ainda aberta é cancelada na manutenção; o horário novo tem chave própria.

## 7. Falhas

| Situação | O que acontece |
|---|---|
| HTTP 5xx, 408, 429, HTTP 200 sem "sent", WhatsApp desconectado | temporária: nova tentativa (confirmação 1, 2, 4 min, até 3, enquanto faltar mais de 30 min; relatório 5, 10, 15, 20 min, até 5, dentro da janela) |
| Sem resposta do provedor (rede, tempo) | incerta: conferência na lista de mensagens do UltraMsg (`GET /messages`); localizada → enviada; "não saiu" confirmado → nova tentativa; sem certeza → continua incerta e, no fim do prazo, falha com aviso "conferir o WhatsApp" |
| HTTP 4xx, número não autorizado, credencial ausente, contato não liberado | definitiva: sem nova tentativa; aviso e auditoria |
| Leitura do banco/ProJuris indisponível antes do envio | temporária |
| Confirmação que não saiu até 30 min antes | nunca enviada atrasada; tarefa `perdida`, aviso prioritário e auditoria |
| Parte da camada travada ou com erro | tempo limite próprio; as outras partes seguem; auditoria na transição |
| Estado da camada não gravado | a rota responde 503 (nunca sucesso falso) |

O formato dos itens de `GET /messages` não está na documentação oficial do UltraMsg (conferida em 27/11/2026). A
leitura é tolerante: sem certeza, o resultado é "indeterminado" e nunca autoriza reenvio. O envio leva `referenceId`
com a chave da tarefa (ignorado se o UltraMsg não aceitar).

## 8. Monitoramento e alertas

- **Integrações → Automações críticas** (sênior/admin, `AutomacoesCriticasPanel`): estado (Funcionando, Com falhas,
  Parada), agendador (job de 1 min detectado ou só o monitor de 5 min), última e próxima execução, WhatsApp
  (UltraMsg), Anne conversacional (só informativo), antecedência, próximos relatórios, últimos relatórios (estado,
  tentativas, clientes, verificação, erro), consultas de hoje com o horário da confirmação e o impedimento atual,
  registro das confirmações (aceita, entregue, tentativas, motivo), partes da última execução e histórico.
- **Ações**: "Executar agora" (mesma camada, mesma trava e tarefas: nunca duplica); "Enviar teste a Fernando"
  (o relatório real do momento, marcado "🧪 TESTE", só para o número configurado); "Enviar teste de confirmação"
  (modelo oficial com horário fictício, marcado "🧪 TESTE", só para o número de teste da administração). Um teste de
  cada tipo a cada 2 min; nunca para número de contato de cliente.
- **Alerta no Atendimento** (`AlertaMonitorParado`): camada sem execução no intervalo esperado (4 min com o job de
  1 min; 12 min só com o monitor), monitor parado ou WhatsApp desconectado.
- **Auditoria**: confirmação aceita, bloqueada, perdida ou com falha; relatório aceito, com falha, conferido;
  transições de falha/normalização da camada; WhatsApp desconectado/reconectado.

## 9. Ativação em produção

O código só vale em produção depois de **push** (GitHub Desktop → "Push origin") e **Publish** no Lovable. Depois:

1. Conferir os jobs em Lovable → More → Database → Manage → Jobs. Precisam estar ativos:
   - `monitorar-ana`: `POST https://atendimento-legal-desk.lovable.app/api/public/atendimento/monitorar-ana`, a cada
     5 min (já deveria existir);
   - **novo**: `POST https://atendimento-legal-desk.lovable.app/api/public/atendimento/automacoes-operacionais`, a
     cada 1 min.
2. Para criar o job novo, pedir no chat do Lovable (o Lovable cuida do segredo; não colar segredo no chat):
   > Crie um job agendado que chame a rota de API `POST /api/public/atendimento/automacoes-operacionais` a cada 1
   > minuto, com a mesma autenticação `authenticateCronRequest` (LOVABLE_CRON_SECRET) do job `monitorar-ana`. Não
   > altere o job `monitorar-ana`.
3. Abrir Integrações → Automações críticas e conferir: "Job de 1 min ativo", última execução de agora, WhatsApp
   conectado, próximos relatórios 09:00/16:00.
4. Usar os botões de teste (Fernando e número de teste) e conferir a chegada no WhatsApp.
5. No dia seguinte, conferir no painel o relatório das 09h ("Aceito pelo WhatsApp") e as confirmações das consultas.

Sem o job de 1 min, o monitor de 5 min continua levando a camada crítica (confirmação na primeira passagem dos
5 min; relatório às 09h00/16h00).

## 10. Arquivos

| Arquivo | Papel |
|---|---|
| `src/lib/atendimento/operacional/segundo-plano.ts` | responder ao agendador e continuar com `waitUntil` |
| `src/lib/atendimento/operacional/camada.server.ts`, `camada-estado.ts` | camada crítica, trava, estado, alertas |
| `src/lib/atendimento/operacional/tarefas.ts`, `tarefas.server.ts` | registro de tarefas, estados, novas tentativas |
| `src/lib/atendimento/operacional/provedor.ts` | conferência na lista do UltraMsg, estado da instância |
| `src/lib/atendimento/operacional/confirmacao.ts` | decisão da confirmação (pura) |
| `src/lib/atendimento/confirmacao-consulta.server.ts` | envio da confirmação e manutenção das tarefas |
| `src/lib/atendimento/relatorio-advogado.server.ts` | relatório do Fernando |
| `src/lib/atendimento/reconciliacao-advogado.server.ts` | verificação incremental e passagem completa da fila |
| `src/lib/atendimento/operacional/automacoes.functions.ts`, `src/components/office/automacoes-criticas.tsx` | painel |
| `src/routes/api/public/atendimento/automacoes-operacionais.ts`, `monitorar-ana.ts`, `confirmacao-consulta.ts` | rotas do agendador |
| `src/lib/atendimento/envio.functions.ts`, `secretaria/operacional.ts` | envio operacional e conferência final |
| `src/lib/atendimento/canais/ultramsg.ts`, `recibos-whatsapp.ts`, `routes/.../whatsapp.ts` | `referenceId`, leituras do UltraMsg, eco como evidência |
| `src/lib/atendimento/secretaria/config.ts` | regra dos 40 min |
