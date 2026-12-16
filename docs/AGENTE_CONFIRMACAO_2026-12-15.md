# Agente de Confirmação no MANAGER ADV (15/12/2026)

Pedido da Dra. Carolina: a confirmação das consultas do dia, que hoje roda numa rotina do Claude e depende do Chrome de
um computador ligado, passa a rodar no servidor do MANAGER ADV, 24 horas, com a Anne cuidando das respostas.

Em 15/12/2026 a rotina antiga mandou a mensagem de 3 horas antes e não mandou a de 30 minutos, porque o Chrome estava
desconectado. A versão nova não usa navegador.

## Situação

Código publicado em 15/12/2026 e testado com banco, WhatsApp e agenda simulados. A chave está desligada. Falta testar com o
WhatsApp e o ProJuris reais e só então ligar (roteiro no fim).

## O que faz

Para cada consulta do dia com recibo da agenda e contato liberado:

| Mensagem | Quando sai | Quem recebe |
|---|---|---|
| Início do dia | Das 07h23 às 09h00, com pelo menos 60 min até a consulta | Quem marcou em dia anterior |
| 3 horas antes | De 3h10 a 2h antes | Quem ainda não confirmou e marcou há pelo menos 3 h |
| 30 minutos antes, com o link | De 35 a 10 min antes | Todos, inclusive quem já confirmou |
| Oferta de remarcação | Na hora em que o cliente pede, ou de 30 a 10 min antes sem confirmação | Uma vez por consulta |

As janelas são largas porque em produção só o monitor de 5 minutos está agendado. Se o servidor ficar parado e a janela
passar, a mensagem não sai atrasada: a equipe recebe um aviso.

Os textos são os do documento aprovado pela Dra., copiados por script para `agente-confirmacao-textos.ts`. A versão A, B
ou C segue a regra do documento: (dia do mês + ordem da consulta no dia) dividido por 3. A mesma consulta usa a mesma
versão o dia todo. Se faltar nome confirmado ou link do Google Meet, nada sai incompleto e a equipe é avisada.

## Respostas do cliente

- "1", "ok", "confirmo", 👍: presença registrada, resposta "Presença confirmada!" e, depois disso, só a mensagem do link.
- "2", "não posso", "quero remarcar": dois horários livres lidos do ProJuris naquele momento. O horário antigo só é
  trocado depois da escolha e da gravação confirmada; se o horário escolhido foi ocupado, saem outros dois.
- Dificuldade para entrar, atraso ou cancelamento: no Automático, a Anne responde como já fazia; no Híbrido, a equipe é
  avisada.
- Escolha que não dá para entender: nenhuma resposta ao cliente, aviso para a equipe.
- Conversa no modo Humano: ninguém responde pelo escritório, mas o "ok" do cliente vale como confirmação.

## Grupo EQUIPE CS

Recebe a lista do dia (das 08h07 às 09h00 e a cada rodada de 3 horas antes), "pediu remarcação", "não confirmou" e
"remarcada". O sistema só escreve nesse grupo. Cada envio relê a lista de grupos do WhatsApp e procura o nome exato: com
dois grupos de mesmo nome, ou nenhum, nada é enviado. O telefone do cliente não vai na mensagem.

## Proteções

- Uma tarefa por consulta e mensagem, com chave única no banco. Duas execuções ao mesmo tempo enviam uma vez só.
- Falha temporária é tentada de novo dentro da janela. Envio sem resposta do UltraMsg é conferido antes; na dúvida, nunca
  é repetido.
- Consulta cancelada não recebe nada. Consulta remarcada começa de novo no horário novo e os lembretes antigos param.
- Anne pausada, WhatsApp desligado, contato bloqueado, instrução que suspende confirmações: nada sai e a equipe recebe o
  texto pronto quando há o que mandar à mão.
- Modo de teste: só o número autorizado recebe, e nada vai para o grupo.
- Ligado, o agente substitui a confirmação de 40 minutos e o lembrete das 08h. Os dois não saem juntos.
- Desligamento de emergência sem publicar código novo: segredo `ANNE_AGENTE_CONFIRMACAO_DESLIGADA=1`.

## Onde fica

- Chave: Atendimento → Mais opções → Automações do Atendimento → Agente de Confirmação (sênior ou admin).
- Acompanhamento: Integrações → Automações críticas → Confirmações de consulta (hoje), com as três mensagens de cada
  consulta e o registro das últimas 36 h.
- Código: `src/lib/atendimento/agente-confirmacao{,-config,-textos,.server}.ts`; respostas em
  `secretaria/operacional.ts` e `secretaria/reagendamento.ts`.
- Testes: `src/test/agente-confirmacao.test.ts` (regras), `src/test/agente-confirmacao-ciclo.test.ts` (ciclo completo) e
  `src/test/trava-grupos.test.ts`.

## Roteiro para ligar

1. Publicar no Lovable. Feito em 15/12/2026.
2. Cadastrar o número de teste em Automações do Atendimento → Secretaria digital.
3. Em Integrações, enviar o teste ao número de teste e depois o teste ao grupo EQUIPE CS. O segundo mostra se o UltraMsg
   devolve a lista de grupos como esperado, o que ainda não foi visto com o serviço real.
4. Depois da última consulta do dia, desligar no Claude a tarefa agendada "Agente de Confirmação Atendimento Inicial"
   (todo dia às 07h23). Com as duas ligadas, o cliente recebe tudo em dobro.
5. Ligar o Agente de Confirmação no MANAGER ADV.
6. Na manhã seguinte, conferir em Integrações a mensagem do início do dia, a lista no grupo e as respostas.
7. Se algo falhar, desligar a chave (a confirmação de 40 minutos e o lembrete das 08h voltam sozinhos) ou religar a
   tarefa do Claude.

Com o modo de teste ligado, nenhum outro cliente recebe confirmação. Usar só fora do horário de consultas.

## Para a Dra. confirmar

1. No aviso "remarcada" do grupo, saiu a última linha, que pedia para lançar a consulta no ProJuris: o sistema já lança.
2. Quem marca para o mesmo dia não recebe pedido de confirmação e pode receber a oferta de remarcação logo depois da
   mensagem do link, se não responder.
3. Consultas que existem só no Google Agenda, sem conversa no MANAGER ADV, não recebem nada.
4. O cliente que confirma recebe "Presença confirmada! Sua consulta continua hoje, às …", texto que a Anne já usava. A
   rotina antiga não respondia.
5. No grupo aparece o nome salvo na agenda do WhatsApp do escritório.
6. Salvar contato e atualizar lista no celular, que a rotina antiga fazia pelo WhatsApp Web, continua manual: o UltraMsg
   não tem esse recurso.
