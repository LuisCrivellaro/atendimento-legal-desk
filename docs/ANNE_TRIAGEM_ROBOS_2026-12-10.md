# Triagem antes da Anne: robôs, propaganda, spam e horário citado (10/12/2026)

## O pedido

Caso real. A Anne recebeu de outro número uma notificação automática de entrega:

> Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã! Qualquer dúvida, pode falar com
> a gente por aqui!

E respondeu "Esse horário não está disponível." com dois horários da agenda (segunda 14/12 às 9h e terça 15/12 às 9h).

O certo era não responder nada, não ler a agenda, não começar fluxo nenhum e só registrar o motivo. O pedido completo
(auditoria, camada de classificação, proteção contra robôs, propaganda e ciclos, silêncio real, validação de horário,
testes, registros e regras do prompt) está resumido nas seções abaixo.

Status: testado localmente (suíte completa, tipos, lint dos arquivos alterados e build) e enviado à `main` do
GitHub no commit d054b3d (publicação). Não testado com o WhatsApp, o UltraMsg nem o ProJuris reais.

## Causa raiz

Quatro falhas somadas. As três primeiras foram confirmadas no código; o caminho exato do caso real é o mais provável e
bate com a resposta enviada (dois horários às 9h), mas não foi conferido nos registros de produção.

1. **O filtro comercial não conhecia notificações.** `filtro-comercial.ts` pesava propaganda, curso, prospecção e
   menus de robô, mas não aviso de pedido, entrega, rastreio, pagamento, reserva, código de verificação nem resposta
   automática de ausência. O texto do caso real somava 0 ponto e seguia como atendimento.
2. **O filtro rodava tarde.** Em `processarAna` ele vinha depois da camada operacional da secretaria (no Híbrido a
   consulta processual e, em qualquer modo, a resposta a um reagendamento em andamento) e depois da trava de execução.
   Uma notificação podia ser lida por essas camadas antes de ser separada.
3. **Resposta anterior da Anne tornava o robô "contato conhecido".** `contextoFiltroComercial` contava qualquer
   mensagem do escritório. Se a Anne já tinha respondido a uma notificação anterior do mesmo número, o robô passava a
   ser contato conhecido e o atendimento inicial também não valia mais (já havia mensagem do escritório).
4. **Qualquer horário no texto virava pedido de horário.** `pedidoHorarioEspecifico` lia "07h00 ... amanhã" sem
   perguntar se havia intenção de agendar. Fora das opções oferecidas, a Anne lia a agenda, não achava 7h livre e
   escrevia "Esse horário não está disponível." com novas opções. Além disso, `selecionarOpcoesAna` e
   `temPreferenciaAna` liam "amanhã" como "manhã" (e "boa tarde" como "à tarde"): as duas opções saíram de manhã, às 9h.

## O que mudou

### Triagem obrigatória (`src/lib/atendimento/triagem-mensagem.ts`)

Função pura (servidor e simulador), chamada no início de `processarAna`, antes da camada operacional, da consulta
processual, da agenda, do ProJuris e do modelo, em qualquer modo. Devolve uma decisão no formato pedido:

```ts
{ acao: 'atender' | 'ignorar' | 'equipe', responder, classificacao, motivo, permiteFerramentas, resposta: null, ... }
```

- `ignorar`: nada sai, nada é lido, nenhum fluxo começa. A mensagem fica no histórico marcada ("Notificação
  automática: ignorada pela Anne"), sai da fila de respostas da equipe e não volta para a recuperação do monitor.
  Sem aviso.
- `equipe`: também sem resposta e sem ferramentas; um aviso interno sem prioridade ("Conferir se é cliente"), um só
  por mensagem. Vale para contato conhecido, mensagem encaminhada e caso ambíguo.
- `atender`: segue o fluxo da Anne exatamente como antes.

Ordem da decisão:

1. Disjuntor de ciclo aberto: só um pedido claro de atendimento escrito por pessoa volta a ser respondido.
2. Evento do próprio WhatsApp (mensagem apagada, aviso de criptografia): ignorado.
3. Mensagem com botões, lista, modelo aprovado ou catálogo (só empresa manda): ignorada para contato novo; equipe para
   contato conhecido ou mensagem encaminhada. Pedido claro no texto prevalece.
4. Texto: notificação automática, código de verificação, outro robô, resposta automática, propaganda, oferta
   comercial e spam/golpe (pesos em `filtro-comercial.ts`). Encaminhada, ou com fala de pessoa em outra mensagem do
   mesmo turno: equipe. Contato conhecido nunca é ignorado sozinho: no máximo vai para a equipe.
5. Ciclo entre robôs (só sem pedido claro): ignorado e o disjuntor abre.
6. Contato novo com aviso de terceiro sem nenhum traço de pessoa ("O evento começa às 15h."): equipe, sem a mensagem
   institucional com horários.

Pessoa com pedido real é sempre atendida, mesmo citando propaganda, cobrança ou notificação: "Recebi essa cobrança
indevida, vocês podem me ajudar?" e "Olha o que a loja me mandou: ... O que eu faço?" seguem o fluxo normal. Sinais de
cliente (problema próprio, pedido ao escritório, dúvida jurídica) pesam contra os sinais automáticos; o limite para
mandar à equipe uma mensagem com sinal de cliente subiu de 8 para 12 pontos.

### Contato conhecido (`contextoFiltroComercial`)

Conta relação real (consulta, contrato, etapa, processos, cadastro, vínculo do ProJuris, reserva, funil), mensagem da
equipe ou mensagem anterior do contato escrita por pessoa (sem sinal automático). Respostas da Anne e das automações
não contam mais.

### Horário citado não é pedido de horário (`pedidoDeHorarioValido`)

Em `processarAna` (e no simulador), o horário do texto só vira "horário pedido" com intenção de agendar: proposta ou
pergunta ("Pode ser amanhã às 9h?", "Tem horário sexta?"), mensagem curta só com o horário ("Amanhã às 9h") ou
agendamento em andamento (opções abertas, escolha aguardando o nome, remarcação, pedido de consulta no turno). Aviso de
terceiro ("será entregue", "vence", "abre", "começa", "embarque", "evento", "loja") sem proposta nunca vira pedido,
nem com agendamento aberto. Conteúdo automático citado numa mensagem de pessoa (prova encaminhada) também não.

"amanhã" deixou de ser lido como "manhã" e "boa tarde" como "à tarde" (`ana-scheduling.ts`).

### Segunda barreira: leitura do modelo

`anaSchema` ganhou `classificacao_mensagem` (opcional). Quando o modelo lê a mensagem como automática, propaganda ou
spam, nada sai: contato desconhecido fica ignorado, contato conhecido vai à equipe. Pedido claro de atendimento ou
sinal de cliente no texto prevalece sobre essa leitura (o modelo pode errar; o descarte fica no registro
`anne_triagem_modelo_descartada`).

### Prompt (`ana-prompt.txt`, seção "QUEM ESCREVEU E O QUE QUER — 10/12/2026")

As regras permanentes pedidas, com o nome do escritório como já aparece no prompt: a Anne não é assistente genérica;
entende a intenção antes de atender; é proibido responder a propaganda, spam, notificação, entrega, confirmação de
pedido, oferta não solicitada ou outro robô; data ou horário isolados nunca são agendamento; horários só com intenção
real ou agendamento em andamento; silêncio pelo campo `classificacao_mensagem` com ação "nenhuma" e mensagem vazia,
sem despedida, agradecimento nem justificativa e sem nunca escrever palavras internas como "IGNORAR"; agendamento
antigo não transforma mensagem automática em resposta; quem encaminha propaganda ou cobrança como parte de uma demanda
é atendido.

### Webhook (`src/routes/api/public/atendimento/whatsapp.ts`)

- Guarda `encaminhada` (campo `isForwarded` do UltraMsg, só quando vem) e `tipoWhatsApp` (tipo original quando não é
  texto comum).
- Ignora mensagem do número para ele mesmo (antes de qualquer gravação).
- Continuam como estavam: segredo e instância, `fromMe` em `message_received`, grupos/listas/status, eco das mensagens
  da Anne e do Manager (`mensagemDoSistema`), deduplicação pelo id da mensagem, agrupamento do turno.

### Tela

O texto abaixo da mensagem marcada diz o tipo: "Notificação automática: ignorada pela Anne", "Código de verificação?
A equipe confere (sem resposta da Anne)", "Possível conversa entre robôs: ignorada pela Anne". Nada novo no layout.

### Origem de captação

`etiquetaConversa` (`intake-rules.ts`) pula mensagens separadas pela triagem: um robô que escrevesse primeiro impedia
a etiqueta de origem ("vim pelo site") de quem escrevesse depois.

## Proteção contra ciclos

| Camada | Onde | Situação |
|---|---|---|
| Mensagem gravada uma vez só (id do provedor) | webhook (`jaGravada`, inserção com conferência) | já existia |
| Uma execução por mensagem (trava e reivindicação) | `podeExecutarAna`, `iaExecucao` | já existia |
| Uma resposta por mensagem do cliente | `autorizaEnvioAna` | já existia |
| Máximo de 6 respostas da Anne em 10 min | `excessoRespostasAna` | já existia |
| Eco das próprias mensagens não vira mensagem nova | `mensagemDoSistema`, `fromMe` | já existia |
| Recibo (`message_ack`) separado de mensagem | webhook | já existia |
| Turno agrupado (4 s, até 12 s) | `aguardarAgrupamento` | já existia |
| Mensagem do número para ele mesmo | webhook | **novo** |
| Respostas imediatas repetidas às mensagens da Anne | `detectarCicloRobo` | **novo** |
| Mesma mensagem de novo apesar das respostas | `detectarCicloRobo` | **novo** |
| Muitas respostas da Anne em 10 min com respostas imediatas | `detectarCicloRobo` | **novo** |
| Disjuntor por conversa (`agenteAna.cicloRobo`) com aviso à equipe | `registrarTriagem` | **novo** |
| Nova leitura a cada mensagem (a triagem roda sempre, inclusive na recuperação) | `processarAna` | **novo** |
| Pessoa com pedido claro reabre o disjuntor e resolve o aviso | `liberarCicloRobo` | **novo** |

Limites (segredos do servidor, todos opcionais; valor inválido fica no padrão):

| Segredo | Padrão | O que é |
|---|---|---|
| `ANNE_CICLO_SEGUNDOS` | 5 | resposta do contato até esse tempo depois da Anne conta como imediata |
| `ANNE_CICLO_RAPIDAS` | 4 | respostas imediatas em 30 min que abrem o disjuntor |
| `ANNE_CICLO_REPETIDAS` | 2 | vezes que a mesma mensagem já veio (em 60 min), apesar das respostas |
| `ANNE_CICLO_RESPOSTAS_10MIN` | 5 | respostas da Anne em 10 min que, com 2 respostas imediatas, abrem o disjuntor |
| `ANNE_CICLO_HORAS` | 24 | duração do disjuntor |
| `ANNE_CICLO_DESLIGADO` | — | `1` desliga só a detecção de ciclo (a triagem por texto continua) |

Pessoa com pedido claro nunca é cortada por velocidade ou repetição: a detecção só vale sem pedido claro.

## Silêncio

Com `ignorar` ou `equipe`: nenhuma chamada ao UltraMsg, à agenda (ProJuris ou Google), ao reconhecimento do
relacionamento (ProJuris), à consulta processual nem ao modelo; a triagem não muda reserva, etapa, modo, lembrete nem
acompanhamento; a mensagem fica concluída (`iaProcessada`) e a recuperação não tenta de novo. (A entrada do WhatsApp
continua, como antes, abrindo conversa para número novo com o modo padrão Automático antes da Anne.) A
decisão nunca tem texto para o remetente (`resposta: null`), e nenhum caminho transforma a ausência de resposta em
mensagem.

## Registros (sem texto, nome nem telefone)

- `anne_triagem` (console, toda mensagem que chega à Anne): conversa, id da mensagem no provedor, ação, classificação,
  origem da decisão (texto, metadados, ciclo, disjuntor, modelo, sem finalidade), intenção lida, sinais, pontos e
  `ciclo: aberto|liberado`.
- `anne_triagem_modelo_descartada`: o modelo leu como automática uma mensagem com pedido claro (possível falso positivo
  do modelo).
- Auditoria `triagemMensagem` (status `bloqueado`) para cada mensagem sem resposta, com o tipo e os sinais.
- Na conversa: marca na mensagem (`filtroComercial`: resultado, tipo, origem, sinais) e, quando a equipe confere, aviso
  interno de triagem; o ciclo gera um aviso próprio (`ciclo-robo:`), resolvido quando a pessoa volta.

## O que foi preservado

Nada saiu do fluxo de quem tem pedido real. A suíte inteira continua verde, inclusive: mensagem institucional com 2
horários reais no primeiro contato (palavras de captação, "vim pelo site", dúvida jurídica, pedido de advogada),
escolha e reserva, pedido do nome, remarcação e cancelamento, confirmação de 40 min e lembretes, cliente ativo e
encaminhamento ao Fernando, identificação pelo telefone, consulta processual (Automático e Híbrido), áudio sem
resposta, documentos e Drive, funil internacional (comprovante de PIX continua aceito), modelos oficiais, relatório do
Fernando e pausa da Anne.

## Testes

- `src/test/anne-triagem-robos.test.ts` (82 testes): a tabela de 24 casos pedida, variações com erros de digitação,
  emojis e maiúsculas, várias intenções, prova encaminhada, contato conhecido, metadados, ciclo e disjuntor, horário
  citado, registro do silêncio e a Anne de ponta a ponta (`processarAna`) com envio, agenda, ProJuris, reconhecimento
  e modelo substituídos. Nos casos ignorados o teste confere que nenhum desses foi chamado.
- `src/test/anne-triagem-webhook.test.ts` (5 testes): `fromMe`, número para ele mesmo, eco da Anne, webhook repetido
  três vezes e metadados de mensagem encaminhada.
- Bateria do simulador: cenários D52a–D52e (caso real, código, boleto, assistente virtual de outra empresa e aviso de
  entrega no meio de um agendamento aberto).
- Resultado em 10/12/2026: suíte completa 181 arquivos e 2.509 testes verdes (antes: 179 e 2.417), `tsc` sem erros,
  lint dos arquivos alterados sem erro novo (um erro antigo em `ana-scheduling.ts:21`, linha não alterada), build de
  produção ok.
- O teste próprio do simulador (`tools/simulador-ana/engine.test.ts`, fora da suíte principal) falha esperando 3
  horários; falha igual sem estas mudanças (a regra passou a 2 horários em 07/12/2026).

Não testado: WhatsApp, UltraMsg e ProJuris reais (nenhum disparo foi feito). O campo `isForwarded` do UltraMsg não foi
conferido num evento real; sem ele, a mensagem encaminhada é tratada pelo texto.

## Limitações

- A triagem é por regras e pesos, não por modelo: texto automático muito diferente dos conhecidos pode passar. Nesse
  caso a segunda barreira (leitura do modelo) ainda segura a resposta, e o horário citado não vira pedido de horário.
- Número desconhecido continua ganhando conversa na entrada do WhatsApp (é onde a equipe vê a mensagem). A conversa
  fica sem etapa, etiqueta ou atendimento iniciado.
- O disjuntor sai sozinho em 24 h ou quando a pessoa escreve um pedido claro; não há botão na tela para soltar antes.
- Mensagem só com horário como primeira mensagem de número desconhecido ("Amanhã às 15h") vai para a equipe, sem
  a oferta automática.

## Publicação

1. Conferir o diff e fazer o commit (arquivos listados no relatório final). Publicar = enviar à `main` do GitHub; o
   Lovable acompanha.
2. Nenhuma migração, tabela ou permissão nova. Os segredos `ANNE_CICLO_*` são opcionais.
3. Depois de publicar, conferir nos registros do servidor um evento `anne_triagem` por mensagem recebida e, na
   próxima notificação automática real, a marca na conversa sem resposta enviada.

## Decisões da Dra.

1. Conversas abertas só por mensagens ignoradas devem sumir da lista do Atendimento (hoje aparecem, marcadas)?
2. Botão para a equipe soltar o disjuntor de ciclo antes das 24 h?
3. Limites do ciclo (5 s, 4 respostas, 24 h) estão bons?
