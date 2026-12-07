# Oferta de horários na primeira mensagem da Anne (07/12/2026)

## O caso

Um cliente novo escreveu "Olá Dra. Carolina! Gostaria de mais informações." e recebeu a saudação oficial seguida de
"Vou confirmar os horários livres na agenda e te retorno por aqui." Ninguém retornou. A regra da Dra. Carolina é ler
a agenda antes de responder e mandar os horários reais na mesma mensagem, no modelo:

> Temos horários hoje (segunda-feira, 07/12) às 14h ou amanhã (terça-feira, 08/12) às 10h.
> O que fica melhor para você?

## Causa raiz

A frase veio da correção feita mais cedo no mesmo dia (cee340a, `docs/ANNE_AGENDA_PROJURIS_2026-12-07.md`). Ela tirou
o Google Agenda e a agenda vazia como reserva quando o ProJuris falha (os dois faziam horários ocupados parecerem
livres) e pôs no lugar essa frase, com um aviso para a equipe. O defeito foi esse: a frase promete um retorno que
nada no sistema faz. A conversa continuava com a Anne, ninguém era designado e a Anne não refazia a oferta quando o
ProJuris voltava.

A frase só aparece quando a leitura da agenda falha, e a leitura era frágil:

- uma chamada só (`tarefa.compromissoConsulta`) que devolve todos os compromissos em aberto, sem paginação; o filtro
  de período é feito depois, aqui;
- até 15 s por tentativa, três tentativas, sem prazo total (perto de 47 s no pior caso);
- feita depois da chamada ao modelo, dentro do processamento do webhook;
- sem nenhuma outra fonte confiável depois que o Google saiu.

O motivo exato da falha em produção não pôde ser conferido daqui: não há acesso aos logs de produção nem credencial
do ProJuris nesta máquina. O log `anne_agenda_indisponivel` (com `tipo`: tempo, indisponível, limite, autenticação…)
mostra a causa em produção. A reclamação anterior (horários ocupados oferecidos como livres) indica que a leitura já
falhava antes de cee340a e caía no Google.

Na mesma revisão apareceram outros caminhos do primeiro contato que também deixavam o cliente sem horários:

| Mensagem ou situação | Antes |
|---|---|
| "Gostaria de mais informações.", "Como funciona a consulta?" | "Posso verificar os horários disponíveis para você?", sem horário |
| "Preciso falar com uma advogada." | Passava para a equipe como pedido de atendente |
| Cliente que já diz o nome na primeira mensagem | "Obrigada, Maria. Vou manter o contexto do seu atendimento.", sem saudação nem horário |
| Nenhum horário livre nos próximos 15 dias úteis | Rascunho para a equipe; o cliente ficava sem resposta |
| Horário escolhido ocupado e releitura da agenda falhando | Erro interno; o cliente ficava sem resposta |
| Texto do modelo prometendo retorno em outra mensagem | Saía (a proibição estava só no prompt) |
| Cliente com consulta marcada pedindo informações | "Posso verificar os horários disponíveis para você?" |
| Mensagem curta do modelo com "Dra. Carolina" | Quebrava a linha: "com a Dra.\nCarolina" |

## O que mudou

**Leitura da agenda** (`projuris-agenda.server.ts`, `copia-agenda.ts`):

- No primeiro contato de cliente novo, a leitura começa junto com a chamada ao modelo e não depois dela.
- Prazo total de 25 s. Falha passageira (tempo, ProJuris fora, limite de chamadas) ganha mais uma rodada depois de
  1,5 s; erro de credencial ou permissão não.
- Toda leitura boa (da Anne e do monitor de 5 minutos, que já lê os compromissos em todo ciclo) grava uma cópia só com
  os períodos ocupados (início e fim; nenhum título, nome ou telefone) em `ana_monitoramento`, linha
  `agenda-projuris-copia`. Se a leitura ao vivo falhar, a Anne usa essa cópia enquanto ela tiver até 15 minutos
  (audiências: até 2 horas). Mais velha que isso, não usa. O trecho da janela que a cópia não cobre conta como
  ocupado.
- A reserva continua relendo o ProJuris ao vivo, sob a trava, antes de gravar. Um horário ocupado depois da cópia é
  recusado ali e a Anne oferece outros.
- Nada foi acrescentado no ProJuris: a cópia usa a mesma leitura de antes.

**Oferta** (`ana.server.ts`, `ana-rules.ts`, `ana-scheduling.ts`):

- Pedido de informações, "Oi, tudo bem?", "Vim pelo site", dúvida trabalhista, "falar com uma advogada" e qualquer
  outro primeiro contato de cliente novo recebem a saudação oficial com os horários reais. Pedido de pessoa,
  atendente ou equipe continua indo para a equipe.
- Sem horário nos próximos 15 dias úteis, a Anne procura em 30 e depois em 45 antes de desistir.
- Um horário livre só: "Temos horário amanhã (terça-feira, 08/12) às 10h." e "Esse horário fica bom para você?". O
  "Sim" vale como escolha e a Anne pede o nome, como no fluxo de sempre.
- O dia seguinte sai como "amanhã (terça-feira, 08/12)" e a linha dos horários termina com ponto, como no modelo.
- "Sim", "Pode ser" e parecidos depois de horários reais em aberto respondem à oferta e nunca passam a conversa para
  a equipe.

**Sem agenda ou sem horário** (o caso excepcional):

- A resposta é a saudação oficial (no primeiro contato) seguida de "Seu atendimento foi direcionado à nossa equipe,
  que vai continuar com você por aqui." O atendimento passa de fato para a equipe no mesmo salvamento (a conversa
  aparece como da equipe) e a equipe recebe um aviso prioritário: `agenda-indisponivel:` (agenda sem leitura) ou
  `agenda-sem-horario:` (nenhum horário em 45 dias úteis).
- O mesmo vale quando o horário escolhido fica ocupado e a agenda não pode ser relida: "Esse horário acabou de ser
  ocupado." e o encaminhamento, em vez do erro interno.

**Trava antes do envio** (`oferta-horarios.ts`):

Toda resposta da Anne passa por `violacaoOfertaAna` antes de sair. Ela reconhece promessa de retorno ("te retorno",
"assim que tiver", "aviso você"), consulta da agenda narrada sem horário ("vou verificar", "vou consultar", "aguarde",
"vou verificar com a Dra. Carolina") e pergunta pelo horário sem opções na mensagem nem oferta em aberto. Só entram
frases sobre agenda, horário, disponibilidade ou a Dra.; as mensagens do fluxo de processo ("Vou consultar as
informações do seu processo e te retorno em seguida.") ficam de fora, porque têm a fila do Fernando por trás.

- Cliente novo sem consulta marcada: as frases barradas saem e entram os horários reais lidos agora; sem leitura ou
  sem horário, o encaminhamento à equipe acima.
- Qualquer outra conversa: a resposta fica retida para a equipe, com aviso prioritário `promessa-agenda:`.
- Log `anne_promessa_bloqueada` (tipo da frase e o que foi feito; sem texto do cliente).

## O que não mudou

- A saudação oficial aprovada pela Dra. Carolina (texto exato) e o fluxo depois da escolha: nome completo, reserva no
  ProJuris com releitura sob a trava, confirmação, lembretes e confirmação de 40 minutos.
- As regras de horário: hoje primeiro, 3 horas de antecedência, segunda a quinta 9h–17h30 para cliente novo, sexta à
  tarde para cadastrado, feriados nacionais, bloqueios das instruções operacionais, compromissos e audiências, fuso de
  São Paulo.
- Cliente ativo que pergunta do processo não recebe oferta de consulta; cliente com consulta marcada não recebe oferta
  nova.
- Telas do sistema: nada mudou.
- O WhatsApp (UltraMsg) não tem mensagem de lista; a oferta continua em texto, como antes.

## Onde está

- `src/lib/atendimento/oferta-horarios.ts` (novo): `violacaoOfertaAna`, `semPromessaAgendaAna`, `pedidoAdvogadaAna`.
- `src/lib/atendimento/copia-agenda.ts` (novo): cópia da última leitura, regras puras.
- `src/lib/atendimento/projuris-agenda.server.ts`: prazo, nova rodada, cópia; `listarCompromissosComCopia` (monitor).
- `src/lib/atendimento/monitor-operacional.server.ts`: o monitor grava a cópia.
- `src/lib/atendimento/ana-scheduling.ts`: `JANELAS_OFERTA_UTEIS`, `selecionarOpcoesAmpliadasAna`,
  `janelaLeituraAgendaAna`.
- `src/lib/atendimento/ana-rules.ts`: `TEXTO_ENCAMINHAMENTO_AGENDA_ANA` (substitui `TEXTO_AGENDA_INDISPONIVEL_ANA`),
  `ofertaHorariosAna`, `PERGUNTA_HORARIO_UNICO_ANA`, formato "amanhã", `mensagemBreveAna` sem quebrar "Dra.".
- `src/lib/atendimento/ana.server.ts` e `tools/simulador-ana/engine.ts` (mesmas regras).
- Testes: `src/test/anne-oferta-primeiro-contato.test.ts` (fluxo completo: as 8 mensagens e os cenários pedidos),
  `src/test/anne-oferta-regras-agenda.test.ts` (trava, formato, janela, cópia, nova rodada e prazo) e o cenário D62
  da bateria do simulador.

## Testes

Em 07/12/2026, todos locais:

- `src/test/anne-oferta-primeiro-contato.test.ts` (20 testes): as 8 mensagens pedidas, cada uma com a agenda lida
  antes do envio e os horários na mesma mensagem; nome na primeira mensagem; agenda cheia; um horário só, "Sim", nome
  e reserva; hoje e amanhã lotados (oferta no dia seguinte livre); mensagem fora do expediente (sexta à noite →
  segunda); ProJuris fora sem cópia recente; horário tomado depois da oferta com a agenda sem releitura; cliente ativo
  perguntando do processo (sem leitura nem oferta); cliente com consulta marcada; e três casos da trava com o texto do
  modelo "Vou confirmar os horários livres na agenda e te retorno por aqui.".
- `src/test/anne-oferta-regras-agenda.test.ts` (30 testes): as frases proibidas, textos legítimos que não podem ser
  barrados, formato da oferta, janela ampliada (15 → 30 → 45 dias úteis), validade da cópia, nova rodada só em falha
  passageira, prazo total e cópia gravada sem nome nem título.
- Bateria do simulador: 88 de 88 cenários, com o D62 novo (o caso real, do pedido de informações até a reserva).
- Testes antigos ajustados ao comportamento novo: `ana-agenda-consentimento`, `ana-saudacao`,
  `ana-04-11-dia-relatorio` ("amanhã") e `ana-whatsapp-booking` (pedido de informações agora lê a agenda e oferece).
- Suíte completa: 139 arquivos, 1860 testes, todos passando. `tsc` sem erro; build de produção ok; lint sem erro novo
  (o único erro, `no-useless-escape` em `ana-scheduling.ts:21`, já existia).

Nada foi testado contra o ProJuris real nem pelo WhatsApp real.

## Limitações

- Nada foi testado contra o ProJuris real nem pelo WhatsApp real. Sem acesso aos logs de produção, o motivo exato da
  falha que gerou o caso não foi confirmado.
- Se o ProJuris ficar fora mais de 15 minutos seguidos (três ciclos do monitor sem leitura), a cópia vence e a Anne
  passa os primeiros contatos para a equipe até ele voltar.
- A primeira mensagem com a IA pausada (chave do modelo recusada) continua esperando a retomada da IA, como antes;
  essa correção não mexeu nesse caminho.
- Se o modelo devolver rascunho (revisão) no primeiro contato, a saudação não sai sozinha, como antes; a equipe vê a
  resposta retida.
- O acolhimento de violência doméstica ("Vamos verificar os horários disponíveis para você conversar com a Dra.
  Carolina.") é texto aprovado e vai com prioridade URGENTE para a equipe; a trava não mexe em mensagens urgentes.

## Para conferir em produção

1. Logs: `anne_agenda_indisponivel` (tipo da falha e se havia cópia), `anne_agenda_nova_tentativa`,
   `anne_promessa_bloqueada` e `anne_agenda_copia` (cópia não gravada).
2. Banco: a linha `agenda-projuris-copia` em `ana_monitoramento` deve ter `verificado_em` de no máximo 5 minutos
   atrás (o monitor grava a cada ciclo).
3. Com um número de teste liberado (nunca um cliente real): mandar "Olá Dra. Carolina! Gostaria de mais informações."
   e conferir que a resposta traz a saudação e os horários na mesma mensagem.

## Segunda correção, no mesmo dia: sempre 2 opções

Depois do envio da correção acima, a equipe avisou: "A agente anne nao esta fornecendo horários! [...] Ela sempre deve
fornecer 2 opcoes de horarios".

**O que deu para conferir.** A tela de produção não carregou a lista de conversas no Chrome da Dra. (as chamadas
ficaram paradas, embora o banco respondesse em cerca de 1 s a uma consulta direta), e daqui não há acesso aos logs do
Lovable nem à credencial do ProJuris. O motivo exato continua sem confirmação. O que o código mostra:

- As três reclamações do dia têm a mesma origem provável: a leitura dos compromissos do ProJuris falhando. Com o
  Google como reserva, a Anne oferecia horários ocupados; sem ele, prometia retorno; com a primeira correção, passava
  para a equipe sem horário. A cópia da agenda não ajuda se nenhuma leitura termina, porque só existe depois de uma
  leitura boa.
- A consulta devolve todos os compromissos em aberto do escritório, sem paginação. O cliente HTTP cortava cada
  tentativa aos 15 s e recomeçava do zero; se a resposta leva mais que isso, nenhuma tentativa terminava. A primeira
  correção ainda pôs um prazo total de 25 s.
- Quando o dia de hoje só tinha um período livre, a Anne oferecia 3 horários (regra de 04/11/2026), não 2.

**O que mudou:**

| Situação | Antes | Agora |
|---|---|---|
| Espera pela resposta do ProJuris na leitura da agenda (Anne e monitor) | 15 s por tentativa, 3 tentativas; prazo total de 25 s | 30 s por tentativa, 2 tentativas; prazo total de 40 s (`TEMPO_RESPOSTA_AGENDA_MS`, `PRAZO_LEITURA_AGENDA_MS`) |
| ProJuris sem resposta e sem cópia de até 15 min | Atendimento para a equipe, sem horário | A Anne usa a agenda de reserva: a cópia mais antiga (até 7 dias; o trecho que ela não cobre continua ocupado) somada aos ocupados do Google Agenda, onde fica o evento do Meet de toda consulta marcada pelo MANAGER ADV. Oferece 2 horários e a equipe recebe um aviso (`agenda-fonte-reserva:`, sem prioridade) com a fonte usada |
| Sem ProJuris, sem cópia e sem Google | Atendimento para a equipe | Igual |
| Hoje com só um período livre | 3 opções: o restante de hoje + manhã e fim de tarde do dia seguinte | 2 opções: o restante de hoje + 1 do dia seguinte, do outro período ("hoje às 14h ou amanhã às 10h", como no modelo da Dra.) |
| Um horário livre só nos primeiros 15 dias úteis | Oferecia esse um | Amplia a janela (30, depois 45 dias úteis) até achar o segundo; um horário só, apenas se for o único em 45 dias úteis |

**O risco que fica.** A agenda de reserva não vê o compromisso lançado direto no ProJuris depois da última cópia (o
Google não tem esses). A reserva continua relendo o ProJuris ao vivo, sob a trava, antes de gravar: se o horário
estiver ocupado, a Anne avisa e oferece outros. Se o ProJuris também estiver fora na hora da reserva, vale o caminho
que já existia (consulta provisória no Google, lançada depois pelo monitor, com aviso se houver conflito). A agenda de
reserva vale só para a Anne; as telas da equipe e os outros usos da agenda continuam sem horário quando o ProJuris
falha.

**Para conferir em produção:** logs `anne_agenda_indisponivel` (tipo da falha), `anne_agenda_fonte_reserva` (quantas
vezes a reserva foi usada e com qual fonte) e a linha `agenda-projuris-copia` em `ana_monitoramento`. Se o
`verificado_em` dela nunca muda, nenhuma leitura do ProJuris está terminando, nem com 30 s, e o próximo passo é
conferir a credencial e o tempo da consulta com `bun tools/projuris-teste-conexao/teste-cliente.ts agenda`.

**Testes:** novos casos em `anne-oferta-regras-agenda.test.ts` (espera de 30 s passada ao ProJuris, agenda de reserva
com cópia antiga e Google, só Google, nenhuma fonte, porta desligada nas telas da equipe, janela ampliada até o 2º
horário) e em `anne-oferta-primeiro-contato.test.ts` (as 8 mensagens agora exigem exatamente 2 horários; ProJuris sem
resposta com a agenda de reserva). Ajustados ao "sempre 2": `ana-04-11-dia-relatorio`, `ana-saudacao`, `ana-v7` e o
cenário D40 da bateria.

## Decisões da Dra. Carolina

1. Texto do encaminhamento: "Seu atendimento foi direcionado à nossa equipe, que vai continuar com você por aqui."
2. Pergunta com um horário só: "Esse horário fica bom para você?"
3. A cópia da agenda vale por 15 minutos. Mais tempo deixa a Anne oferecer horários com o ProJuris fora por mais
   tempo; menos tempo passa mais primeiros contatos para a equipe.
4. Janela ampliada até 45 dias úteis antes de passar para a equipe. Manter, encurtar ou alongar?
5. Agenda de reserva (segunda correção): com o ProJuris fora, a Anne oferece horários pela cópia antiga e pelo Google,
   como a equipe pediu ("sempre 2 opções"). Isso volta a permitir, em parte, o risco que levou a tirar o Google em
   cee340a (horário marcado direto no ProJuris aparecer livre), coberto pela releitura antes da reserva. Manter?
6. Sempre 2 opções substitui a regra de 04/11/2026 (3 opções quando hoje só tem um período livre). Confirmar.
