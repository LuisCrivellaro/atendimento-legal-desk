# Agenda da Anne só com leitura do ProJuris (07/12/2026)

## O problema

A equipe percebeu que a Anne oferecia horários que não estavam livres. A leitura principal já ia ao ProJuris, mas
havia quatro caminhos em que um horário aparecia como livre sem o ProJuris ter confirmado:

1. **ProJuris fora.** Se a leitura dos compromissos falhava (demora acima de 15 s nas três tentativas, credencial,
   erro do servidor), a Anne lia o Google Agenda. Desde 04/11 as consultas marcadas pela equipe ficam só no ProJuris,
   então o Google mostrava quase tudo livre. Se o Google também falhava, a Anne usava uma agenda vazia. Nos dois casos
   a mensagem era "Tenho estes horários livres na agenda". Nada ficava registrado no sistema, só uma linha no log.
2. **Audiências.** A Anne lia só a consulta de compromissos. No ProJuris a audiência é uma tarefa cujo tipo tem a
   classificação AUDIENCIA (Swagger oficial, enum TAREFA|AUDIENCIA) e não aparece nessa consulta.
3. **Compromisso sem hora de fim ou de dia inteiro.** Sem `dataFimCompromisso`, o fim ficava igual ao início e o
   compromisso não ocupava o horário que começava na mesma hora. O de dia inteiro não ocupava nada.
4. **Texto do modelo.** Quando a mensagem não era classificada como agendamento, o texto do Claude saía com poucas
   mudanças. A proibição de escrever horários estava só no prompt. A conferência da secretaria digital aceitava
   qualquer horário que já aparecesse na conversa, inclusive um que o próprio cliente tivesse escrito.

Junto apareceu um quinto ponto: a consulta confirmada ao cliente quando o ProJuris estava fora (evento provisório no
Google) e que depois não entrava no ProJuris por conflito ficava tentando a cada 5 minutos, sem avisar ninguém.

## O que mudou

| Situação | Antes | Agora |
|---|---|---|
| ProJuris fora quando o cliente pede horários | Google Agenda ou agenda vazia; horários oferecidos como livres | Nenhum horário. O cliente recebia "Vou confirmar os horários livres na agenda e te retorno por aqui." (no primeiro contato, depois da saudação oficial) e a equipe, um aviso prioritário. **Substituído no mesmo dia** (`docs/ANNE_OFERTA_HORARIOS_2026-12-07.md`): a frase prometia um retorno que ninguém fazia; agora a Anne usa a cópia da última leitura (até 15 min) ou passa o atendimento de fato para a equipe |
| Funil internacional, pagamento confirmado com ProJuris fora | Horários de uma agenda vazia | Erro para a equipe, nada enviado; tentar de novo |
| Audiência no ProJuris | Ignorada | Ocupa 1 hora a partir do horário; sem horário, o dia inteiro |
| Compromisso sem hora de fim | Não ocupava o horário da mesma hora | Ocupa pelo menos 30 minutos |
| Compromisso de dia inteiro | Não ocupava nada | Ocupa o dia inteiro (horário de São Paulo) |
| Resposta do modelo com horário de consulta (9h às 17h30) não conferido | Saía | Fica retida para a equipe, com aviso prioritário |
| Consulta provisória que não entra no ProJuris por conflito | Só log, nova tentativa a cada 5 min | Aviso prioritário na conversa |
| Recibo da consulta provisória lançada depois no ProJuris | Perdia o id do evento do Meet | Guarda o id em `meetId`, para o cancelamento apagar o evento certo |

Horários que contam como conferidos na resposta: os lidos agora na agenda, a escolha gravada, a consulta marcada (e
o fim de cada um, 30 minutos depois) e os horários reais oferecidos antes nesta conversa. Horários fora da faixa de
consulta ("das 8h às 18h", "24 horas", "48h") não contam como oferta.

## O que não mudou

- A reserva continua relendo o ProJuris sob a trava antes de gravar. Se o ProJuris cair entre a oferta (feita com
  leitura) e a escolha, a consulta ainda pode ficar como evento provisório no Google, lançada depois pelo monitor; a
  diferença é o aviso quando o lançamento falha.
- Prazos não ocupam horário: são datas-limite, não compromissos.
- A conferência da secretaria digital continua igual para valores, datas, processos e CPF.
- Os demais usos da agenda (equipe, atalhos de resposta, remarcação da secretaria, vendedor) já tratavam a falha de
  leitura como "sem horários"; com o fim do Google como reserva, passam a valer só com o ProJuris.

## Onde está

- `src/lib/projuris/agenda.ts`: `intervaloOcupado`, `audienciaDe`, `audienciasDaResposta`, `corpoConsultaAudiencias`.
- `src/lib/projuris/agenda.server.ts`: `listarAudiencias`; conflitos da reserva e da remarcação com `intervaloOcupado`.
- `src/lib/atendimento/projuris-agenda.server.ts`: `ocupadosAgenda` sem o Google; audiências com prazo de 8 s;
  aviso `pendencia-projuris:` em `sincronizarReservasPendentes`.
- `src/lib/atendimento/ana.server.ts`: oferta sem leitura, avisos `agenda-indisponivel:` e `horario-nao-verificado:`.
- `src/lib/atendimento/ana-rules.ts`: `TEXTO_AGENDA_INDISPONIVEL_ANA`, `horariosCitadosAna`, `horarioNaoVerificadoAna`.
- Testes: `src/test/agenda-projuris-ocupados.test.ts` (novo) e `src/test/ana-agenda-consentimento.test.ts`
  (o teste que exigia horários com o ProJuris fora passou a exigir o contrário).

## Testes

Em 07/12/2026: `tsc` sem erro, suíte completa verde (136 arquivos, 1712 testes), build ok e lint sem erro nos
arquivos alterados. Nada foi testado contra o ProJuris real nem pelo WhatsApp real.

## Limitações

- **Audiências não conferidas na API real.** Os campos `tarefaTipoClassificacao`, `dataLimite` e `horaLimite` vêm do
  Swagger oficial. Por isso essa leitura não para a oferta quando falha, demora mais de 8 s ou volta num formato
  desconhecido: a Anne segue com os compromissos, como antes, e o log `anne_agenda_audiencias` registra
  `ok` (com itens lidos e audiências reconhecidas), `prazo` ou `falha`. Para conferir com a credencial:
  `bun tools/projuris-teste-conexao/teste-cliente.ts agenda` (linha 7: classificação e formatos das audiências; só
  contagens e formatos, nunca títulos ou nomes).
- **Leitura dos compromissos lenta.** O ProJuris devolve todos os compromissos em aberto, sem paginação e sem filtro
  de período. Se essa leitura passar a falhar com frequência, mais primeiros contatos vão para a equipe (desde a
  correção seguinte, em vez de "Vou confirmar os horários..."). O log `anne_agenda_indisponivel` mostra quantas vezes
  isso acontece e se havia cópia recente da agenda.
- A resposta retida e o aviso dependem de alguém da equipe olhar o Atendimento; a Anne não refaz a oferta sozinha
  quando o ProJuris volta.

## Decisões pendentes

1. Audiências e compromissos de qualquer responsável ocupam a agenda da Dra. (os compromissos já eram assim). Filtrar
   pelo responsável, por exemplo para que uma audiência do Fernando não bloqueie a consulta da Dra.?
2. Audiência com horário ocupa 1 hora; sem horário, o dia inteiro. Outro tempo?
3. ~~Texto novo ao cliente: "Vou confirmar os horários livres na agenda e te retorno por aqui."~~ Resolvida no mesmo
   dia: a frase saiu (`docs/ANNE_OFERTA_HORARIOS_2026-12-07.md`, decisão 1 de lá para o texto novo).
4. Com o ProJuris fora, a Anne refaz a oferta sozinha quando ele voltar, ou fica com a equipe (como agora)?
