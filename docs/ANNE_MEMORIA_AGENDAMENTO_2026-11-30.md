# Anne: memória da conversa e agendamento (30/11/2026)

Correção estrutural pedida pela Dra. Carolina depois de um erro em produção. Status: **testado localmente, não
publicado**.

## O erro

A Anne ofereceu "hoje (30/11) às 14h, ou terça (01/12) às 9h ou às 17h30". A cliente mandou "14h" e, logo
depois, "Hoje". A Anne respondeu "Perfeito, então fica hoje, segunda-feira (30/11), às 14h. Para concluir a reserva,
pode me informar seu nome completo?". A cliente mandou o nome completo e a Anne respondeu "Obrigada, [nome]. Qual
das opções já apresentadas fica melhor para você?".

## Causa raiz

O prompt não causou o erro. Foram três falhas do servidor somadas:

1. Cada mensagem era lida sozinha. Quando chegou "Hoje", a resposta que estava sendo preparada para "14h" foi
   descartada (correto, para não responder duas vezes), mas a leitura do horário no servidor só olhava a última
   mensagem, e "Hoje" não tem hora.
2. O modelo afirmou uma escolha que o servidor não gravou. Ele via o histórico, entendeu "hoje às 14h" e pediu o
   nome, enquanto `horarioPendente` continuava vazio. A trava contra escolha não gravada só reconhecia frases como
   "anotei o horário"; "então fica hoje às 14h" passava.
3. Com o nome, a recuperação olhava uma mensagem só. Ela tentou ler o horário em "Hoje" (a última mensagem antes do
   pedido do nome), não achou, e o texto fixo do servidor perguntou o horário de novo.

Achado na mesma investigação: qualquer mensagem no meio do caminho (por exemplo, "é online?") apagava a escolha
gravada no salvamento da resposta, porque `horarioPendente` era regravado como vazio. Depois disso, o nome também
voltava à pergunta do horário.

## O que mudou

| Parte | Arquivo | O que faz |
|---|---|---|
| Turno do cliente | `src/lib/atendimento/turno-cliente.ts` | Junta as mensagens seguidas do cliente desde a última mensagem do escritório, em ordem cronológica (máx. 30 min e 8 mensagens; sem áudio, apagadas ou propaganda já filtrada). Com uma mensagem só, o texto é o original. |
| Agrupamento no webhook | `src/routes/api/public/atendimento/whatsapp.ts` | Cada mensagem recebe `recebidaEm` (relógio do servidor). O webhook espera 4 s de silêncio (renovados a cada mensagem, limite de 12 s) e só o webhook da mensagem mais nova chama a Anne. `ANNE_AGRUPAMENTO_MS` ajusta a janela; `0` desliga. |
| Leitura do turno | `src/lib/atendimento/fluxo-agendamento.ts`, `ana-scheduling.ts` | Horário, nome e pedido de horário específico são lidos no turno inteiro: "14h" + "Hoje", "Hoje" + "14h", "Amanhã" + "Às 9", "Terça" + "De manhã", "Pode ser" + "17h30", nome em duas mensagens. Todas as partes precisam concordar; ambiguidade real não vira escolha. `escolherHorarioAna` passou a entender "hoje", "amanhã", dia + período e recusas ("hoje não dá"). |
| Estado do agendamento | `src/lib/atendimento/fluxo-agendamento.ts` | `agenteAna.fluxoAgendamento`: etapa (sem pedido → horários apresentados → horário escolhido → agendado), horários oferecidos, horário e data escolhidos, dados coletados e pendentes, status, id do evento, última atualização e as últimas 12 transições com motivo. Vai para o modelo como `estado_agendamento`. |
| Regras de progressão | `src/lib/atendimento/ana.server.ts` | A escolha gravada só sai por troca do cliente, recusa, nova oferta, indisponibilidade, horário vencido ou cancelamento, com o motivo registrado. Pedido de nome sem escolha gravada recupera a escolha do turno anterior inteiro. Nenhuma resposta afirma escolha não gravada nem pergunta de novo uma escolha gravada. Horário e nome no mesmo turno reservam direto. |
| Corrida no envio | `turno-cliente.ts` (`inserirRespostaAna`) | A resposta da Anne é gravada logo depois da mensagem respondida. Uma mensagem que chegou durante o envio continua por último e é atendida. |
| Logs | `ana.server.ts`, webhook | `anne_agrupamento` (decisão, espera, quantidade de mensagens) e `anne_fluxo_agendamento` (etapa antes e depois, motivo, ação). Só ids e etapas; sem nome, telefone ou texto. `alerta: retrocesso_indevido` sinaliza qualquer volta de etapa sem motivo permitido. |
| Simulador e bateria | `tools/simulador-ana/` | Mesmas regras no simulador; passo `rajada` (mensagens seguidas) e `mensagemSimulada` na bateria; cenários D36 a D40. |

O modelo configurado não mudou. A única linha nova no prompt (`ana-restrictions.txt`) explica os dois campos novos
do contexto; a decisão fica no servidor.

## Testes

- `src/test/anne-turno-agendamento.test.ts` (40 testes): reprodução exata do erro, com o texto que o modelo escreveu,
  e a conversa já no estado do erro; "Hoje" + "14h", "14h" + "Hoje", "Hoje às 14h"; nome depois e antes da escolha;
  nome em partes; várias mensagens rápidas; mensagem depois da janela; cliente que demora 40 min; troca de horário;
  horário que ficou indisponível; resposta pela lista numerada e digitada; webhook duplicado; webhooks simultâneos
  com banco de gravação condicional; reinício; recuperação após webhook cortado; equipe assumindo; logs sem dados
  pessoais; janela de agrupamento (espera, renovação, limite, leitura com falha).
- Bateria da Anne (`src/test/ana-bateria-regressao.test.ts`): 87 cenários, 5 novos (D36 a D40).
- Suíte completa: 131 arquivos, 1.560 testes, e `tsc --noEmit` sem erros.

## Pendências reais

- Publicar: push pelo GitHub Desktop e publicação no Lovable. Nada disso está em produção.
- Conferir em produção com um número interno: mandar "14h" e "Hoje" em seguida e depois o nome. O log
  `anne_fluxo_agendamento` deve mostrar `horarios_apresentados → horario_escolhido → agendado`.
- O webhook continua processando dentro da própria chamada, como antes, e o agrupamento soma até 4 s de espera a
  essa chamada (12 s no máximo, se o cliente continuar escrevendo). Se o UltraMsg passar a repetir entregas por demora, as repetições são absorvidas (a mensagem é gravada e
  a Anne é reivindicada uma vez só). Mesmo assim, convém olhar o log `anne_agrupamento` na primeira semana.
- Continuam lendo só a mensagem mais nova, de propósito: o consentimento para cancelar ou remarcar (tem de estar
  explícito na última mensagem), as respostas à confirmação de 40 minutos e ao lembrete, o funil internacional pago
  e a consulta de processo. São fluxos aprovados que dependem de uma resposta direta; a escolha do novo horário num
  reagendamento já usa o turno inteiro.
