# Horários mais próximos da Anne (10/12/2026)

## O pedido

A Dra. Carolina percebeu que a Anne oferecia datas mais distantes enquanto havia horários livres antes. Exemplo dela:
numa quinta-feira, com horários livres na própria quinta e na sexta, a Anne ofereceu só a segunda.

O que ela pediu:

1. Consultar a agenda real e atual antes de oferecer qualquer horário.
2. Oferecer sempre na ordem: hoje, amanhã, próximo dia útil com horário livre, depois os demais por data.
3. A sexta-feira conta como qualquer outro dia. Nunca pular uma sexta livre para oferecer a segunda.
4. De 2 a 3 opções quando houver.
5. Nunca oferecer data posterior se houver horário anterior que possa ser usado.
6. Data e hora de Brasília e a antecedência mínima que já existe.
7. Nunca inventar horário, oferecer horário passado ou ocupado.
8. Se o cliente pedir algo mais próximo, consultar a agenda de novo antes de responder.
9. Manter a mensagem padrão de saudação e o fluxo de agendamento.

Também pediu a causa raiz no fluxo inteiro, correção na lógica (não só no prompt), testes (mesmo dia, dia seguinte,
sexta, perto do fim de semana) e nenhuma outra função alterada.

Status: testado localmente (suíte completa, tipos e build), commit na `main` local, **não enviado ao GitHub e não
publicado**. Não testado com o ProJuris nem com o WhatsApp reais.

## Causa raiz

Conferida pelo código e reproduzida em teste com relógio fixo. Os registros de produção não foram conferidos daqui.

1. A sexta não existia para cliente novo. `horarioPermitido` e `gerarHorarios` (`schedule-rules.ts`) só aceitavam
   segunda a quinta para cliente novo (regra de 03/11/2026). O prompt (linhas 83 e 247) e o texto `regras_agenda` dado
   ao modelo diziam o mesmo. Numa quinta depois das 14h30, quando os horários de hoje já ficavam dentro das 3 horas de
   antecedência, o próximo dia permitido era a segunda (ou a terça, com feriado na segunda). É exatamente o caso da Dra.
2. Toda oferta depois da primeira pulava os dias já oferecidos. Qualquer oferta que não fosse a do primeiro contato
   chamava a seleção com `evitarRepeticao=true`, e a seleção tirava todos os dias já oferecidos, não só os horários. Se
   a Anne tinha oferecido hoje às 14h e amanhã às 9h, a oferta seguinte (nova pergunta, "nenhum desses", lembrete
   recusado, horário que acabou de ser tomado, retomada da conversa) começava no terceiro dia, mesmo com horários
   livres hoje e amanhã.
3. "Mais cedo" virava "só de manhã" e "mais próximo" não era lido. "Tem algo mais cedo?" filtrava manhãs e, somado
   ao item 2, oferecia manhãs de dias mais distantes. "Tem algo mais próximo?", "nada antes de segunda?" e "tem hoje?"
   não eram reconhecidos: a agenda não era relida e o modelo respondia por conta própria.

O que foi conferido e não era causa:

- Leitura do ProJuris: a janela começa agora, a leitura ao vivo vem primeiro (30 s por tentativa, 40 s no total).
- Cópia da agenda: só na falha, até 15 minutos; o trecho que ela não cobre conta como ocupado.
- Fuso de Brasília (-03:00) e feriados nacionais: corretos.
- Antecedência mínima de 3 horas: regra da Dra. de 04/11, mantida.
- `/consulta` da equipe começa amanhã de propósito; não mudou.

## O que mudou

### Regras da agenda (`src/lib/atendimento/schedule-rules.ts`)

- `diaDeConsulta(dia, tipo)`: cliente novo de segunda a sexta; cadastrado só na sexta. `horarioPermitido` e
  `gerarHorarios` usam a mesma função. Horários não mudaram (novo 09:00–17:30, cadastrado 13:30–17:30, almoço
  12:30–13:30).
- `REGRAS_AGENDA_RESUMO` e `REGRAS_AGENDA_CONTEXTO`: um texto só das regras para o modelo, o teste da Anne no painel e
  a conferência de respostas da secretaria (antes eram três cópias que diziam "segunda a quinta").

### Seleção dos horários (`src/lib/atendimento/ana-scheduling.ts`)

- `selecionarOpcoesAna` monta a lista a partir de hoje (agora + 3 horas, horário de Brasília), em ordem de data e
  hora, e só filtra o que o cliente pediu (período, dia da semana, dia do mês).
- Recusa ou pedido de outras opções ("nenhum desses", "outro horário") tira só os horários exatos já oferecidos. Os
  dias deles só saem quando o cliente pede outro dia (`pedidoOutroDiaAna`: "outro dia", "outra data", "nenhum desses
  dias"); se não houver outro dia livre, ficam os horários ainda não oferecidos.
- `pedidoHorarioMaisProximoAna`: "mais cedo", "mais próximo", "mais pra perto", "nada antes?", "antes de segunda?",
  "tem hoje?", "hoje tem?", "essa semana?", "só tem segunda?", "o quanto antes", "primeiro horário livre". Não pega
  pedido de horário específico ("tem hoje às 16h?"), recusa ("hoje não posso") nem assunto fora da agenda ("tem como
  enviar o documento hoje?"). Esse pedido nunca tira nada da oferta e "mais cedo" não vira "manhã".
- Trava da ordem (`ofertaSemPularDiaAna`): o primeiro horário oferecido é o primeiro livre e os dias oferecidos são os
  primeiros dias com horário livre, em ordem. Dentro do dia continua a regra dos 2 horários (`parManhaTardeAna`: a
  manhã mais próxima e o fim da tarde do mesmo dia, ou o restante de hoje e um horário do dia seguinte). Se a regra
  dos 2 horários sair da ordem, valem os 2 primeiros horários livres.
- `partesAgenda` usa um formatador de data só, em vez de criar um a cada chamada. O resultado é o mesmo; cada seleção de
  horários caiu de cerca de 80 ms para cerca de 6 ms.

### Servidor (`src/lib/atendimento/ana.server.ts`) e simulador (`tools/simulador-ana/engine.ts`)

- Pedido de horário mais próximo vira intenção de agendamento (fora de cobrança, conversa bloqueada ou consulta já
  marcada) e passa pela leitura da agenda do turno, que é sempre ao vivo primeiro (`ocupadosAgenda`). A lista sai com a
  primeira linha "Estes são os horários livres mais próximos na agenda:" e os horários lidos agora; o modelo não
  escreve horário nem "não há nada antes".
- A oferta só evita repetição quando o cliente pediu outras opções neste turno. Antes evitava sempre depois do
  primeiro contato.
- Horário que acabou de ser tomado: a nova oferta tira só esse horário (antes tirava todos os dias já oferecidos).
- Lembrete recusado ("NÃO" às 8h): tira só o horário da consulta recusada.
- Mesmas mudanças no simulador, que espelha o servidor.

### Textos

- Prompt (`ana-prompt.txt`): linhas 83 e 247 com "segunda a sexta" e uma seção final curta "HORÁRIOS MAIS PRÓXIMOS":
  os horários vêm do servidor, do mais próximo para o mais distante, sexta como qualquer dia; o modelo nunca escreve
  horário nem responde por conta própria a pedido de algo mais cedo.
- Tela do Atendimento: "Novo cliente · seg–qui" passou a "Novo cliente · seg–sex" (`attendance-presentation.tsx`).
- A saudação oficial (commit cb2afd7), o texto de encaminhamento, a lista numerada e o resto do fluxo de agendamento
  não mudaram.

## O que foi preservado

- Disponibilidade só de leitura bem-sucedida do ProJuris; falha sem cópia nem agenda de reserva continua sem oferta e
  com aviso para a equipe (`agenda-indisponivel:`). Nenhum chamador transforma leitura falha em agenda vazia.
- Sempre 2 opções (regra da equipe de 07/12) e as janelas de 15, 30 e 45 dias úteis.
- Cópia de 15 minutos e agenda de reserva só para a Anne; a reserva relê o ProJuris ao vivo.
- `violacaoOfertaAna`, horário não conferido retido (`horario-nao-verificado:`), atendimento inicial decidido pelo
  servidor (`atendimento-inicial.ts`), triagem de robôs, intenção com consulta marcada, consulta processual,
  confirmação de 40 minutos e relatório do Fernando.
- Antecedência mínima de 3 horas e o horário de Brasília.

## Testes

- `src/test/anne-horarios-proximos-2026-12-10.test.ts` (novo), com relógio fixo:
  - mesmo dia de manhã, à tarde e perto do fim do expediente; dia seguinte; quinta → sexta (o caso da Dra.); sexta →
    segunda; sábado e domingo; véspera do Natal (quinta 24/12 → segunda 28/12) e do Ano-Novo (31/12 → 04/01/2027);
  - sexta livre nunca pulada (quinta toda ocupada, sexta só à tarde, sexta com um horário só); quinta e sexta
    ocupadas → segunda; cadastrado continua só na sexta à tarde;
  - varredura de meia em meia hora por três semanas (a de 07/12 e as do Natal e do Ano-Novo) com quatro agendas
    diferentes, conferida contra uma conta independente: o primeiro horário oferecido é sempre o primeiro livre e
    nenhum dia com horário é pulado;
  - trava da ordem, pedido de horário mais próximo (o que conta e o que não conta), "outro dia", recusa tirando só os
    horários oferecidos;
  - cópia recente (ordem igual, nada além do que ela cobre), cópia velha (não serve) e cópia sem cobertura (nenhum
    horário). A leitura que falha já tem testes em `anne-oferta-regras-agenda.test.ts` (null sem cópia, prazo total,
    cópia de 5 e de 20 minutos).
- Bateria do simulador (`tools/simulador-ana/bateria/cenarios.ts`): D38 e D40 passaram a esperar a sexta; novos D66
  (quinta 15h: saudação com a sexta), D67 ("Tem algo mais cedo?" relê a agenda e manda hoje e sexta) e D68 (cliente
  volta no dia seguinte e recebe a sexta, que já tinha sido oferecida).
- Testes antigos ajustados à regra nova (sexta para cliente novo; recusa tira só os horários oferecidos):
  `ana-agenda-opcoes`, `ana-agenda-vinculo`, `ana-v7`, `ana-prompt-04-11`, `intake-schedule`,
  `ana-agenda-consentimento` (horário tomado: só ele sai da nova oferta) e `anne-secretaria-automacoes` (só o texto de
  exemplo).

## Decisões da Dra.

1. 2 ou 3 opções. O pedido fala em 2 a 3; a regra da equipe de 07/12 é sempre 2. Ficaram 2. Para passar a 3, a
   mudança é pequena (`parManhaTardeAna` e a trava), mas muda a saudação e a lista.
2. Sexta à tarde. A sexta à tarde era dos clientes já cadastrados (13h30–17h30). Agora cliente novo também pode
   marcar nela. Se a Dra. quiser reservar a sexta à tarde para retornos, basta limitar o horário do cliente novo na
   sexta.
3. Cadastrado de segunda a quinta. Cliente cadastrado continua só na sexta. Não mudou, porque o pedido falava da
   oferta ao cliente novo.
4. Último início do cadastrado. O prompt diz "último início às 17h", mas o sistema aceita 17h30 (igual ao cliente
   novo). Não mudou; a Dra. decide qual vale.
5. Avisos operacionais. Conferir em Treinamento de IA → Avisos operacionais se há bloqueio ativo de dias da agenda
   em produção: um bloqueio esquecido também faria a Anne pular dias.
6. Segunda opção quando hoje só tem tarde. A regra dos 2 horários da equipe (07/12) oferece o restante de hoje e um
   horário do dia seguinte com vaga ("hoje às 14h ou amanhã às 9h"), mesmo que hoje ainda tenha outro horário à tarde.
   Os dois continuam em ordem de data e nenhum dia é pulado. Se a Dra. preferir dois horários do mesmo dia nesse caso,
   muda só a regra dos 2 horários.

## Conferência em produção (depois de publicar)

- Numa quinta à tarde, conversa de teste de cliente novo: a saudação deve trazer a sexta (ou o restante de hoje).
- "Tem algo mais cedo?" depois de uma oferta: a resposta deve começar com "Estes são os horários livres mais próximos
  na agenda:" e trazer os primeiros horários livres do ProJuris naquele momento.
- "Nenhum desses" e "outro dia": conferir que o primeiro caso mantém o dia e o segundo troca de dia.
