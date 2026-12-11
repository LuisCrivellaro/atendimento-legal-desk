# Horários reais mais próximos e reenvio de horários da Anne (11/12/2026)

## O pedido

A Dra. Carolina pediu a correção definitiva da consulta de disponibilidade e do agendamento da Anne, com investigação do
código, das automações e da integração com o ProJuris, e não só do prompt. Regra dela: "A Anne deve sempre oferecer os
horários reais mais próximos disponíveis e nunca prometer consultar ou reenviar horários sem efetivamente fazê-lo."

Pontos do pedido:

1. Ler a disponibilidade real do ProJuris antes de oferecer, em ordem cronológica a partir de agora (horário de
   Brasília), com prioridade para o mesmo dia e depois o dia seguinte com horário. Nunca pular um dia com horário livre,
   nunca espalhar as opções entre dias de propósito, nunca inventar horário nem usar disponibilidade desatualizada.
   Apresentar de preferência os 2 ou 3 horários válidos mais próximos.
2. Reenvio obrigatório: "Não apareceu a hora.", "Não recebi os horários.", "Quais são os horários?", "Pode mandar
   novamente?", "Não consegui visualizar.", "Qual horário tem disponível?" recebem os horários na própria resposta,
   depois de uma nova consulta. Proibido responder só "Vou enviar novamente.", "Vou verificar os horários.", "Vou
   consultar a disponibilidade." ou "Qual dos horários anteriores fica melhor?". Se o cliente não viu uma lista
   interativa, reenviar em texto simples.
3. Pedido imediato ("Pode ser agora", "Quero agora", "Qualquer horário serve"): consultar de novo; se houver horário
   imediato dentro das regras, oferecer; senão, os mais próximos. Nunca dizer que não há horário sem consultar.
4. Exemplo (ilustrativo): numa quinta, 10/12, com sexta às 17h30 e segunda às 10h30 e às 17h livres, "Temos horários
   amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12) às 10h30 ou às 17h. O que fica melhor para você? 😊".
5. Falha (erro, indisponibilidade, retorno inválido): não inventar horário, não oferecer horário antigo como livre, não
   confundir falha com falta de horário, passar para a equipe e registrar o erro.
6. Corrigir nas instruções da Anne e no servidor, com testes de regressão para todos os cenários, preservando a mensagem
   inicial oficial e o resto do atendimento.

## Causa raiz

1. **Distribuição artificial.** Desde 07/12/2026 a oferta era sempre de 2 horários montados por `parManhaTardeAna`: o
   restante de hoje mais um horário do outro período no dia seguinte (ou manhã + fim da tarde). Com hoje livre às 13h30,
   14h e 14h30, a Anne oferecia 13h30 e amanhã de manhã, deixando de fora horários mais próximos.
2. **Reenvio sem caminho no servidor.** Nada reconhecia "não apareceu a hora" ou "pode mandar novamente?". Três pontos
   transformavam o pedido em outra coisa:
   - a linha que rebaixa "agendamento" sem escolha nem pedido de outras opções o virava "dúvida geral";
   - `bloqueiaAgenda` travava a agenda quando o modelo lia a mensagem como reclamação ou documento;
   - `aplicarRegrasAna` passava a "reclamação" para a equipe.

   O modelo respondia com a oferta velha guardada ou com uma promessa. A trava final (`violacaoOfertaAna`) não pegava
   "vou enviar/mandar/reenviar" nem "Qual dos horários anteriores…". O próprio servidor escrevia "Qual dos horários
   enviados…" e "Qual das opções já apresentadas…", e o reagendamento da secretaria também.
3. **Pedido imediato não reconhecido.** "Pode ser agora" ia para o modelo, que podia dizer que não havia horário sem
   nenhuma leitura neste turno.
4. **Falha virava horário velho.** Com o ProJuris lento ou fora, a Anne oferecia pela cópia da última leitura (até 15
   min). Sem a cópia, usava a "agenda de reserva": cópia de até 7 dias mais o Google Agenda. O vendedor também usava a
   cópia. A reserva provisória (A06) confirmava consulta conferindo a mesma cópia de 7 dias e o Google.
5. **Resposta inválida do ProJuris virava agenda vazia.** Um formato desconhecido (mensagem de erro com HTTP 200, lista
   solta) era lido como "nenhum compromisso", ou seja, todos os horários livres. Isso valia também na releitura feita
   sob a trava na hora de reservar.
6. **Lembrete do dia.** Com o cliente respondendo "NÃO" e sem horário lido, a Anne cancelava e escrevia "Vou pedir para
   a equipe te passar novos horários." sem passar a conversa para a equipe. O trecho roda depois do salvamento do turno,
   então nem a marcação de "com a equipe" era gravada.
7. **Preferência com mais de uma opção** (achado nos testes, consequência direta das 3 opções). "Sexta" + "De manhã",
   com sexta às 9h30 e às 10h oferecidas, era lido como pedido de outras opções: a Anne tirava da oferta exatamente os
   horários que o cliente tinha aceitado e oferecia outros, mais distantes.

Mensagem interativa: o UltraMsg não tem lista nem botão (documentação conferida em 29/10/2026), e a oferta sempre saiu
em texto simples (`textoComOpcoes` não acrescenta nada à oferta oficial). Não era causa no WhatsApp. Os botões do Telegram
não fazem parte do atendimento real.

Conferido e sem problema: fuso de Brasília (-03:00) em todo cálculo de dia, antecedência mínima de 3 horas, feriados
nacionais, janelas de 15, 30 e 45 dias úteis e a releitura ao vivo do ProJuris sob a trava em `reservarCompromisso`.

## O que mudou

### Seleção e texto da oferta (`ana-scheduling.ts`, `ana-rules.ts`)

- `horariosMaisProximosAna` e `QUANTIDADE_OPCOES_ANA = 3`: a oferta são os 3 primeiros horários livres, em ordem, sem par
  manhã/tarde e sem um horário por dia. `parManhaTardeAna` saiu.
- `linhaDoisHorariosAna` agrupa por dia: "Temos horários amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12)
  às 10h30 ou às 17h". Com o mesmo dia: "hoje (quinta-feira, 10/12) às 13h30, às 14h ou às 14h30".
- `perguntaOpcoesAbertasAna`: toda pergunta do servidor escreve de novo as opções em aberto ("Qual horário fica melhor
  para você: …?"); "Qual dos horários enviados…" e "Qual das opções já apresentadas…" não são mais escritas pelo
  servidor.
- `respostaPedidoHorariosAna`: "Claro! 😊 " + a oferta oficial.

### Pedido de horários (`ana-scheduling.ts`, `ana.server.ts`, simulador)

- `pedidoHorariosAgoraAna` reconhece reenvio/lista e pedido imediato. Exclui documento, link, PDF, contrato, horário de
  funcionamento, "agora não posso" e "qualquer dúvida". "Não recebi/não apareceu" só conta com oferta anterior na
  conversa.
- O pedido nunca é travado pela leitura do modelo (`bloqueiaAgenda` com `ofertaAnterior`). O servidor marca a intenção
  como agendamento, relê o ProJuris ao vivo antes de responder e manda `respostaPedidoHorariosAna` com os horários lidos
  agora. Sem horário em 45 dias úteis ou sem leitura, a conversa vai para a equipe com o texto aprovado. Log:
  `anne_pedido_horarios`.
- "Agora" nunca é oferecido dentro da antecedência de 3 horas: o cliente recebe os horários mais próximos.

### Trava final (`oferta-horarios.ts`)

- Com pedido de horários no turno, "vou enviar/reenviar/mandar", "já envio" e qualquer referência às opções anteriores
  sem horário viram `pedido_sem_horarios`. Resposta sem horário a um pedido de horários também.
- "Não temos horários", "agenda cheia" e afins sem leitura da agenda neste turno viram `indisponibilidade_sem_leitura`.
- `semPromessaAgendaAna` tira essas frases quando sobra outra parte da resposta.

### Leitura da agenda e reserva (`projuris-agenda.server.ts`, `instrucoes-operacionais.server.ts`, `vendedor.server.ts`, `secretaria.server.ts`, `projuris/agenda.ts`, `projuris/agenda.server.ts`)

- Porta `aoVivo`: Anne, secretaria e vendedor só usam leitura bem-sucedida feita agora; falhou, null. A cópia de 15 min
  continua só para as telas da equipe. A agenda de reserva (cópia de 7 dias + Google) e o aviso `agenda-fonte-reserva:`
  saíram.
- Porta `semProvisoria`: reserva e remarcação feitas pela Anne e pela secretaria não valem como provisórias com o ProJuris
  fora. A reserva falha, o Meet é apagado e segue o aviso prioritário de sempre. A provisória continua para reservas da
  equipe.
- `lerRespostaCompromissos`: só os formatos conhecidos (corpo vazio, `{}`, `tarefasAgrupadasDataTipoWs` lista ou null,
  `tarefaConsultaWs`). Qualquer outro gera `ErroProjuris('resposta')` e o log `projuris_agenda_resposta_invalida`; itens
  todos ilegíveis também.

### Preferência com mais de uma opção (`ana-scheduling.ts`, `fluxo-agendamento.ts`, `ana.server.ts`, simulador)

- `candidatosEscolhaAna` devolve as opções que a mensagem aponta; `escolherHorarioAna` continua escolhendo só quando sobra
  uma (mesma leitura de antes).
- `opcoesDaPreferenciaDoTurno` (só palavras de dia, período e aceite): com duas ou mais opções oferecidas na preferência,
  a Anne responde "Perfeito! 😊 Qual horário fica melhor para você: amanhã (sexta-feira, 11/12) às 9h30 ou às 10h?", sem
  nova leitura e sem tirar nada da oferta.

### Secretaria (`secretaria/reagendamento.ts`)

- Pedido de reenvio durante o reagendamento volta para `consultar_agenda` (nova leitura). Passou de
  `MAX_CONSULTAS_AGENDA`, vai para a equipe com o texto aprovado.
- As perguntas repetem as opções por escrito (`perguntaOpcoesAbertasAna`).

### Lembrete do dia (`ana.server.ts`)

- "NÃO" sem horário lido: "Tudo bem, cancelei sua consulta de hoje. Seu atendimento foi direcionado à nossa equipe, que
  vai continuar com você por aqui." A conversa fica com a equipe e há aviso prioritário (`agenda-indisponivel:` ou
  `agenda-sem-horario:`), gravados no próprio trecho.

### Instruções da Anne (`ana-prompt.txt`)

- A regra dos 2 horários foi substituída pela regra das até 3 opções, em ordem, sem separar por período.
- Nova seção "Pedido de horários (11/12/2026)": reenvio e pedido imediato são do servidor, as promessas proibidas, nunca
  "sem horário" sem leitura e falha de leitura não é falta de horário.

## O que foi preservado

- A mensagem inicial oficial (`SAUDACAO_CLIENTE_NOVO`) e a pergunta "O que fica melhor para você?" não mudaram. O 😊 do
  exemplo não foi acrescentado à pergunta oficial (decisão abaixo).
- Primeiro contato decidido pelo servidor, triagem de robôs, consulta marcada, cancelar e remarcar, áudio, nome do
  cliente, confirmação de 40 min, relatório do Fernando, consulta processual e automações da secretaria.
- Com a secretaria ligada, o "NÃO" ao lembrete continua com o reagendamento automático (modelo oficial 06 ou lista
  aprovada), sem cancelar nada.
- Telas da equipe continuam com a cópia de 15 min; a equipe continua podendo reservar com o ProJuris fora (provisória).

## Testes

- Suíte completa, tipos e build de produção: resultados finais no fim deste registro.
- Arquivo novo `src/test/anne-reenvio-horarios-2026-12-11.test.ts` (60 testes):
  - ordem: o exemplo do pedido (quinta 15h → sexta 17h30, segunda 10h30 e 17h), mesmo dia primeiro, nenhum dia pulado,
    antecedência de 3 h, fuso de Brasília às 22h30 (já sexta em UTC) e janelas até 45 dias úteis;
  - os 6 pedidos de reenvio e os 3 imediatos, um a um, e 9 frases que não podem ser confundidas;
  - de ponta a ponta, as 9 frases com o modelo lendo "reclamação" e escrevendo "Vou enviar novamente.": segunda leitura
    ao vivo antes do envio e resposta com os horários;
  - leitura nova sem horário que ficou ocupado e "Pode ser agora" com o modelo dizendo "não temos horários";
  - escolha depois do reenvio: nome e reserva com releitura, sem provisória;
  - preferência com duas opções ("Sexta de manhã");
  - as 6 respostas proibidas na trava final e "não temos horários" sem leitura;
  - falha do ProJuris (null e erro lançado) com encaminhamento, equipe e aviso;
  - formatos de resposta do ProJuris;
  - lembrete "NÃO" com e sem leitura;
  - reenvio no reagendamento da secretaria e texto simples no envio.
- `agenda-reserva-sem-conflito.test.ts`: reserva com `semProvisoria` e o ProJuris fora.
- `anne-oferta-regras-agenda.test.ts`: leitura `aoVivo` (null mesmo com cópia de 5 min ou de 3 h; sem o Google) e a cópia
  ainda valendo nas telas da equipe.
- Bateria do simulador: 119 cenários. Novos:
  - D69: preferência com duas opções;
  - D70a–D70i: os 9 pedidos, com o modelo escrevendo a resposta proibida;
  - D71: reenvio com o ProJuris fora;
  - D72: primeiro contato com o ProJuris fora;
  - D73: reenvio no dia seguinte, sem os horários já passados.

  Atualizados para a nova oferta: D33, D38, D40, D63, D66, D67 e D68. A bateria ganhou o passo `agendaFalhando`.
- Testes antigos que fixavam 2 opções, a agenda de reserva ou a reserva sem `semProvisoria` foram ajustados à regra nova,
  com o motivo escrito no próprio teste.

## O que não foi testado

- O ProJuris real. Os formatos aceitos são os conferidos em 04/11/2026; se a API responder de outro jeito, a Anne passa
  a conversa para a equipe em vez de oferecer horário (log `projuris_agenda_resposta_invalida`).
- O WhatsApp e o UltraMsg reais (entrega do texto).
- O modelo real (Claude). A bateria simula a leitura do modelo; as respostas a reenvio e pedido imediato são do servidor e
  não dependem dele, mas o texto do modelo em outras mensagens não foi exercitado.
- O motivo exato do "Vou enviar novamente." em produção não foi confirmado nos logs (sem acesso daqui).
- O tempo de resposta: sem a cópia e sem a agenda de reserva, um ProJuris lento (prazo total de 40 s) leva a mais
  passagens para a equipe.

## Decisões da Dra.

1. **3 opções.** O pedido diz "preferencialmente 2 ou 3"; ficou 3. Para voltar a 2 basta mudar `QUANTIDADE_OPCOES_ANA`.
2. **😊 na pergunta oficial.** O exemplo termina em "O que fica melhor para você? 😊"; a pergunta oficial continua sem
   emoji. A resposta ao pedido de reenvio começa com "Claro! 😊".
3. **Só leitura ao vivo para o cliente.** Sem a cópia de 15 min e sem a agenda de reserva, haverá mais passagens para a
   equipe quando o ProJuris demorar.
4. **Reserva provisória desligada** para a Anne e a secretaria (continua para a equipe).
5. **Audiências.** A leitura das audiências continua sem parar a oferta quando falha (campos ainda não conferidos na API
   real).
6. **Resposta `{}`** do ProJuris aceita como agenda vazia.
7. **"Pode ser agora".** Pela antecedência mínima de 3 horas nunca há horário imediato; a Anne oferece os mais próximos.
   Consulta na mesma hora exige mudar essa regra.
8. **"Qualquer horário serve"** reoferece os 3 mais próximos; não reserva o primeiro sozinho.

## Conferência em produção (depois de publicar)

- Numa conversa de teste, depois da saudação, mandar "Não apareceu a hora." e "Pode ser agora": a resposta precisa trazer
  os horários.
- Logs: `anne_pedido_horarios`, `anne_agenda_indisponivel` (com `ao_vivo: true`) e `projuris_agenda_resposta_invalida`.
- A agenda das telas da equipe continua aparecendo com o ProJuris lento (cópia de 15 min).

## Situação

Testado localmente em 11/12/2026: suíte completa com 190 arquivos e 2.864 testes verdes (antes desta rodada: 189 e
2.791), bateria do simulador com 119 cenários, tipos sem erro e build de produção concluído. Commit 92a2344, enviado à `main` do
GitHub em 11/12/2026 (publicação, a pedido da Dra.); não testado com o ProJuris, o WhatsApp nem o modelo reais.
