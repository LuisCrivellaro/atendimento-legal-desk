# Mensagem apagada para todos no WhatsApp (11/12/2026)

## O pedido

A mensagem apagada pelo WhatsApp com "Apagar para todos" sumia do WhatsApp e continuava na conversa do MANAGER ADV.
O pedido: identificar a exclusão sozinho, levar ao banco e à tela, mostrar "🚫 Esta mensagem foi apagada" no lugar do
texto (mesmo horário, remetente e posição), atualizar a tela sem recarregar, valer para equipe e clientes, não deixar a
mensagem voltar depois de recarregar ou sincronizar, impedir que a Anne use o texto apagado e separar "Apagar para
todos" de "Apagar para mim".

Status: testado localmente (testes novos, suíte completa com 2.894 testes, tipos, build e demonstração local), commit
92a2344 enviado à `main` do GitHub em 11/12/2026 (publicação, a pedido da Dra.); não testado com o WhatsApp real
(lista do que conferir no fim).

## Limitação do UltraMsg

Conferido na documentação oficial (docs.ultramsg.com, páginas de configuração da instância, `chats/messages`,
`messages/delete` e o blog) em 11/12/2026:

- Não existe evento de webhook para mensagem apagada. A instância só oferece quatro avisos:
  `webhook_message_received`, `webhook_message_create`, `webhook_message_ack` e `webhook_message_download_media`. A
  documentação não fala de exclusão para todos nem de "apagar para mim".
- `GET /chats/messages` (últimas mensagens de um chat, até 1.000) está documentado, mas os campos da resposta não estão.
- `POST /messages/delete` está documentado e é o que o MANAGER ADV já usa para apagar as próprias mensagens (07/12).

A alternativa viável, sem endpoint inventado, é ler o chat do contato pela rota documentada e procurar as mensagens que
o WhatsApp mostra como apagadas. O WhatsApp mantém o id da mensagem apagada para todos e muda o tipo dela para
`revoked`, sem texto. Esse tipo já estava na lista de mensagens de sistema da triagem (`triagem-mensagem.ts`), mas a
documentação do UltraMsg não o descreve, então ainda precisa ser conferido no WhatsApp real (item 1 da lista no fim). Se
a leitura do chat não trouxer a mensagem como `revoked`, o UltraMsg não expõe a exclusão de forma nenhuma e a
sincronização só seria possível trocando de provedor.

## Como ficou

### Onde a exclusão é descoberta

1. Conversa aberta na tela: o MANAGER ADV lê as últimas 100 mensagens do chat do contato ao abrir a conversa, a
   cada 30 segundos e quando a aba volta a ficar visível (nunca duas leituras ao mesmo tempo). Só com o WhatsApp
   (UltraMsg) ligado.
2. Monitor de 5 minutos (etapa "Mensagens apagadas para todos no WhatsApp"): confere as conversas com mensagem nas
   últimas 72 horas, as que estão há mais tempo sem conferência primeiro, 4 leituras de cada vez, em até 10 segundos
   por rodada. O WhatsApp só deixa apagar para todos por cerca de dois dias e meio, então conversa mais antiga não
   precisa de leitura. Busca no banco por data e no máximo 200 conversas por rodada; o rodízio fica gravado em
   `ana_monitoramento` (`exclusoes-whatsapp`).
3. Antes de a Anne responder: uma leitura curta (20 mensagens, até 2,5 segundos) depois do agrupamento do turno.
   Se falhar, a resposta segue como antes.
4. Webhook: se algum dia o UltraMsg mandar uma mensagem do tipo `revoked` ou um evento `message_revoke`,
   `message_revoked` ou `message_revoke_everyone`, a mensagem é marcada na hora. `message_revoke_me` ("apagar para mim")
   é ignorado. Evento de nome desconhecido vai ao log `webhook_whatsapp_evento_ignorado`, só com o nome, para a equipe
   saber se o UltraMsg passou a mandar algo novo.
5. Importação do histórico do WhatsApp: mensagem `revoked` entra já apagada e marca a que já estava na conversa.

### Como a mensagem é reconhecida

- Pelo id do WhatsApp (`idWhatsApp` ou `idExterno`), comparando o código da mensagem e a direção (do cliente ou do
  escritório). O número da fila do UltraMsg nunca serve para isso.
- Envio do MANAGER ADV que ainda não recebeu o eco do WhatsApp (sem id): só pelo horário, e só quando há uma única
  mensagem do escritório no chat até 60 segundos de diferença e uma única mensagem enviada aqui nesse intervalo.
  Na dúvida, nada é marcado.
- Mensagem que não aparece na leitura continua como está: ausência nunca apaga nada. "Apagar para mim" só tira a
  mensagem do aparelho de quem apagou e a outra pessoa continua vendo, então o MANAGER ADV também não muda nada nesse
  caso.

### O que muda na mensagem

- Ganha `apagadaParaTodos: { em, por: 'whatsapp' }` (o mesmo campo das exclusões feitas pelo MANAGER ADV desde 07/12,
  que gravam o id de quem apagou). Fica no mesmo lugar, com o mesmo horário e o mesmo remetente.
- O texto original continua guardado, como na regra de 07/12 (retenção profissional é decisão da Dra.). Ele não
  aparece na tela, na prévia da lista, na busca, no relatório do Fernando nem para a Anne.
- A linha do tempo do caso ganha um registro sem o texto: "O cliente apagou uma mensagem para todos no WhatsApp; ela
  aparece como apagada na conversa." ou "Mensagem do escritório apagada para todos pelo WhatsApp; …".
- Áudio do cliente apagado resolve o aviso "O cliente mandou um áudio".
- Registro de auditoria `mensagemApagadaWhatsApp` e log `whatsapp_mensagem_apagada`, só com ids e quantidades.
- Gravação condicional (`atualizarConversa`): só grava quando há o que marcar, sem perder mensagem que chegou no meio.
  A marca fica no banco, então recarregar a página ou sincronizar de novo não traz o texto de volta.

### Na tela

- O balão fica do lado de quem mandou (cliente à esquerda com a foto, escritório à direita com o nome de quem enviou),
  com "🚫 Esta mensagem foi apagada" em itálico e o horário. Passar o mouse mostra "Apagada para todos no WhatsApp" ou
  "Apagada para todos pelo MANAGER ADV".
- A mesma frase vale para a exclusão feita pelo MANAGER ADV (antes "Mensagem apagada", sempre à direita); com correção,
  "🚫 Esta mensagem foi apagada (corrigida abaixo)".
- A prévia da lista de conversas mostra "🚫 Esta mensagem foi apagada".
- Tempo real: a marca grava no caso e o canal de tempo real do Supabase que a tela já assina recarrega a conversa. Com
  a conversa aberta, a própria leitura de 30 segundos também recarrega quando marca algo.

### A Anne

- A mensagem que o cliente apagou nunca é respondida: não conta como última mensagem (`ultimaParaAnne`), não entra no
  turno, no histórico mandado ao modelo, na leitura do nome, na recuperação, na consulta processual nem no
  reconhecimento do processo.
- Apagada antes da resposta: se sobrou outra mensagem do cliente sem resposta no mesmo turno, a Anne responde a ela,
  sem a apagada. Se não sobrou nada, nada sai e o modelo nem é chamado.
- Apagada enquanto a resposta era escrita: a resposta escrita com o texto apagado não sai; o que sobrou do turno é
  respondido uma vez, de novo. Isso vale em todas as travas antes do envio (gravação depois do modelo, releitura antes
  do envio e porta central de envio).
- Mensagem já respondida e apagada depois: a Anne não responde de novo.
- Mensagem da equipe apagada continua contando como resposta: a Anne não volta a responder o que a equipe já atendeu.
- Cobrança de horário (vendedor): uma resposta apagada não conta como resposta, mas uma recusa apagada ("não tenho
  interesse") continua impedindo a cobrança.

### Dois erros corrigidos no webhook

- Um evento `message_received` do tipo `revoked` com id desconhecido virava uma mensagem nova vazia do cliente
  (documento sem arquivo). Agora não entra nada.
- Um `message_create` do escritório do tipo `revoked` era tratado como resposta pelo celular e pausava a Anne. Agora só
  marca a mensagem.

### Chave mestra

`WHATSAPP_EXCLUSOES_DESLIGADA=1` desliga todas as leituras do chat (tela, monitor e antes da Anne). O webhook continua
tratando um eventual `revoked`.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `src/lib/atendimento/exclusao-whatsapp.ts` | Regras puras: tipo `revoked`, eventos, id do WhatsApp, marcação, horário de reserva, texto na tela |
| `src/lib/atendimento/exclusao-whatsapp.server.ts` | Leitura do chat (`chats/messages`), gravação, auditoria, conferência de uma conversa e etapa do monitor |
| `src/lib/atendimento/exclusao-whatsapp.functions.ts` | `conferirMensagensApagadas` (conversa aberta; confere se a conversa é do escritório) |
| `src/hooks/use-mensagens-apagadas.ts` | Leitura ao abrir, a cada 30 s e na volta da aba |
| `src/components/office/chat-messages.tsx`, `atendimento-conversa.tsx` | Balão apagado no lado certo; leitura da conversa aberta |
| `src/lib/atendimento/conversation-order.ts` | Prévia da lista |
| `src/routes/api/public/atendimento/whatsapp.ts` | Eventos de exclusão, "apagar para mim", leitura antes da Anne |
| `src/lib/atendimento/monitor-operacional.server.ts`, `monitor-estado.ts` | Etapa do monitor de 5 min |
| `src/lib/atendimento/importar-whatsapp.functions.ts` | Importação do histórico |
| `src/lib/atendimento/ana.server.ts`, `turno-cliente.ts`, `audio-anne.ts`, `ana-execution.ts`, `ana-contexto.ts` | A Anne sem a mensagem apagada; turno respondido de novo |
| `relatorio-diario.ts`, `vendedor.ts`, `intake-rules.ts`, `ana-relacionamento.ts`, `reconciliacao-advogado.server.ts`, `consulta-processual/recuperacao.ts` | Mensagem apagada fora do relatório, da cobrança, da origem, do relacionamento, do processo e da recuperação |

Sem dependência nova e sem migração (o rodízio usa a tabela `ana_monitoramento`, que já existe).

## Testes

- `src/test/whatsapp-mensagem-apagada.test.ts` (20): regras puras ("apagar para mim" não marca, id pela chave e pela
  direção, número da fila nunca, horário de reserva só com uma candidata, aviso de áudio resolvido, tela, prévia e
  busca); webhook (cliente e equipe apagam, `revoked` desconhecido não vira mensagem, "apagar para mim" não muda nada,
  WhatsApp desligado, leitura curta antes da Anne e a mesma leitura fora do ar); leitura do chat (conversa aberta,
  falha, chave mestra, rodízio do monitor, falha geral da etapa).
- `src/test/anne-mensagem-apagada.test.ts` (10): regras da Anne (última mensagem, execução, recuperação, agrupamento,
  turno, histórico do modelo, nome, mensagem que sobra, cobrança de horário) e a Anne de ponta a ponta (única mensagem
  apagada, apagada antes da resposta, apagada durante a resposta, apagada depois de respondida).
- Suíte completa (192 arquivos, 2.894 testes), tipos e build de produção.
- Demonstração local: duas mensagens marcadas como apagadas no WhatsApp numa conversa fictícia. A do cliente fica à
  esquerda com a foto, a do escritório à direita, as duas com "🚫 Esta mensagem foi apagada" (14 px) e horário (12 px),
  em 1366×860 e em 375×812, sem erro no console. Na demonstração não há WhatsApp, então a leitura do chat não roda.

## Conferir depois de publicar

1. Do número de teste, mandar uma mensagem para o escritório e apagar para todos. Com a conversa aberta no MANAGER
   ADV, em até 30 segundos ela deve virar "🚫 Esta mensagem foi apagada". Se não virar: o log
   `whatsapp_mensagem_apagada` não aparece e a leitura do chat não trouxe a mensagem como `revoked`. Nesse caso o
   UltraMsg não expõe a exclusão e é preciso decidir sobre o provedor.
2. Mandar uma mensagem pelo MANAGER ADV e apagar para todos pelo celular do escritório: deve aparecer apagada, do lado
   do escritório.
3. Mandar pelo celular do escritório e apagar para todos: o mesmo.
4. Apagar uma mensagem "para mim" no celular do escritório: nada muda no MANAGER ADV.
5. Com a conversa fechada, apagar uma mensagem e esperar até 5 minutos: a etapa "Mensagens apagadas para todos no
   WhatsApp" do monitor deve marcar a mensagem (e, se ela for a última, a prévia da lista muda).
6. Mandar duas mensagens seguidas do número de teste e apagar a segunda logo em seguida: a Anne responde só à primeira.

## Limites

- Não é instantâneo: até 30 segundos com a conversa aberta e até 5 minutos com ela fechada (mais, se houver muitas
  conversas recentes, pelo rodízio de 10 segundos por rodada).
- A leitura traz as 100 últimas mensagens do chat; mensagem mais antiga que isso não é conferida.
- Conversa sem contato do WhatsApp vinculado (`atendimento_contatos_teste`) não é conferida; o monitor só confere as
  de contato liberado.
- Arquivo de mensagem apagada que já foi para o Drive ou para Documentos continua lá.

## Decisões da Dra.

1. Guardar o texto original da mensagem apagada (como hoje, regra de 07/12) ou apagar o texto do banco também.
2. Arquivo de mensagem apagada que já está no Drive ou em Documentos: manter (hoje) ou retirar.
3. Recusa apagada ("não tenho interesse") continuar impedindo a cobrança de horário (hoje) ou deixar de contar.
4. Frequência da leitura: 30 segundos com a conversa aberta e 5 minutos no monitor. Mais rápido gasta mais chamadas ao
   UltraMsg.
