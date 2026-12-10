# Consulta marcada não decide a intenção da mensagem (10/12/2026)

## O pedido

Caso real. A cliente tinha consulta marcada para quinta-feira, 10/12, às 15h30, e escreveu:

> Posso tirar uma dúvida ??

A Anne respondeu:

> Você já tem uma consulta marcada para Quinta-feira, 10/12, às 15h30. Deseja remarcar ou cancelar esse agendamento?

A cliente não pediu para remarcar nem cancelar. O certo era ler a mensagem, ver que é uma dúvida e passar o atendimento
para a equipe com este texto:

> Claro, {primeiro_nome}! 😊
>
> Vou encaminhar seu atendimento para a equipe da Dra. Carolina, que dará continuidade por aqui.
>
> Equipe CS LAWYERS
> www.carolinasantos.com.br

Sem nome confiável, o texto começa com "Claro! 😊". O pedido também exigia: passagem de fato (conversa com a equipe,
aviso, Anne parada nessa conversa, nada repetido), consulta intacta, nenhuma pergunta de remarcar ou cancelar sem
pedido, e esta ordem de decisão:

1. pedido explícito de cancelar → cancelamento;
2. pedido explícito de remarcar → remarcação;
3. dúvida, pergunta, orientação ou pedido para falar com alguém → equipe;
4. pergunta só sobre data, horário ou link da consulta → resposta com os dados conferidos;
5. agradecimento ou confirmação → resposta de contexto, quando necessária;
6. ambíguo → nunca presumir remarcação ou cancelamento.

Status: testado localmente (suíte completa, tipos e build) e enviado à `main` do GitHub em 10/12/2026 (publicação, a
pedido da equipe). Não testado com o WhatsApp nem o ProJuris reais.

## Causa raiz

A consulta marcada decidia o sentido da mensagem em três pontos, e nada barrava a resposta errada no fim.

1. `decidirAlteracaoConsulta` (`appointment-management.ts`): com consulta marcada, qualquer "?" ou as palavras
   "posso", "como", "possível", "poderia" e "funciona" devolviam `'perguntar'`, com ou sem palavra de cancelar ou
   remarcar. "Agendar" e "marcar consulta" também. "Posso tirar uma dúvida ??" caiu aí.
2. `processarAna` (`ana.server.ts`): com `alteracao` definida, a intenção virava `agendamento`. Depois, com consulta
   marcada e intenção `agendamento`, o servidor trocava a resposta por "Você já tem uma consulta marcada para …
   Deseja remarcar ou cancelar esse agendamento?". O caminho do caso real foi esse (1 → 2), conferido pelo código e
   reproduzido no teste; os registros de produção não foram conferidos daqui.
3. Prompt (`ana-prompt.txt`, regra 7): "Se já existe consulta marcada, pergunte se a pessoa quer remarcar ou
   cancelar." O modelo era instruído a fazer a mesma pergunta por conta própria.

Falhas ligadas:

- `respostaConfirmacao40` (`confirmacao-consulta.ts`) tratava como "não" qualquer mensagem com "não" ou "cancel", então
  "Não quero cancelar, só tirar uma dúvida" virava recusa da confirmação de 40 min (e a pergunta de remarcar ou
  cancelar, ou o reagendamento automático da secretaria).
- O simulador (`tools/simulador-ana/engine.ts`) repetia as mesmas regras.
- Nenhuma trava conferia a resposta antes do envio.

## O que mudou

### Leitura da intenção (`src/lib/atendimento/intencao-consulta-agendada.ts`, novo)

Módulo sem acesso a banco, usado pelo servidor e pelo simulador.

- Normalização: tira acentos e maiúsculas, encurta letras repetidas ("dúviiida"), expande abreviações de WhatsApp
  ("vc", "dra", "dvd", "pfv", "obg") e corrige um erro de digitação nas palavras-chave ("duvda", "pergunat",
  "cancelr"). Palavras comuns parecidas ("duvido", "consultar") ficam como estão.
- Negativas: "Não quero cancelar", "não é para remarcar", "nem cancelar" e "não tenho dúvida" saem do texto antes
  da leitura dos pedidos. "Não vou poder ir, quero remarcar" continua pedido de remarcar.
- Leitura do turno inteiro (mensagens seguidas são uma resposta só, como em `turno-cliente.ts`): cancelar,
  remarcar, não comparecer, atraso, pedido para a equipe (dúvida, pergunta, informação, orientação, ajuda, "esqueci de
  perguntar", falar com a Dra. ou com alguém, pergunta aberta, assunto jurídico citado, outra consulta, problema com o
  link), horário, link, manter, cortesia e cumprimento.
- Decisão (`decidirComConsultaAgendada`), pela ordem do pedido:
  - cancelar → fluxo de cancelamento de sempre (pede confirmação antes);
  - remarcar → fluxo de remarcação de sempre;
  - os dois juntos, "não vou conseguir ir" ou "vou atrasar" → fluxo de alteração de sempre (a confirmação de 40 min e
    o lembrete não mudaram);
  - pedido para a equipe → texto fixo da passagem; se o cliente também perguntou o horário ou o link, os dados vêm
    antes, na mesma mensagem;
  - horário → "Sua consulta com a Dra. Carolina está marcada para hoje, quinta-feira, 10/12, às 15h30.";
  - link → "Segue o link da sua consulta com a Dra. Carolina, marcada para …:" e o link do recibo. Sem link do Meet no
    recibo da mesma consulta, vai para a equipe; a Anne não inventa link;
  - "quero agendar uma consulta" → "Sua consulta com a Dra. Carolina já está marcada para …". Outra consulta (para
    outra pessoa, outro assunto) vai para a equipe; a Anne nunca cria uma segunda;
  - "não quero cancelar", "pode manter" → "Combinado, sua consulta continua marcada para …";
  - despedida ("Até mais tarde") → "Até lá! 😊 Sua consulta com a Dra. Carolina continua marcada para …";
  - agradecimento ("Muito obrigada, doutora!") → "Por nada! 😊 Sua consulta com a Dra. Carolina continua marcada
    para …";
  - confirmação curta ("ok, combinado", 👍) → nada sai;
  - o resto (cumprimento, assunto sem pedido claro) segue o atendimento normal, que não pode mais perguntar remarcar ou
    cancelar sem pedido.
- Consulta vigente (`consultaVigente`): com recibo, agendada ou confirmada, não suspensa por conferência da agenda e
  ainda não terminada. Fora disso a regra não se aplica e o fluxo anterior segue.

### Servidor (`ana.server.ts`)

- A decisão roda antes do modelo e antes da pausa da IA, logo depois da consulta processual. Só no modo Automático,
  com consulta vigente e mensagem de texto (WhatsApp e o canal de teste do Telegram).
- Quando a Anne fez uma pergunta que ainda espera resposta (confirmação de 40 min, lembrete das 8h, "Quer mesmo
  cancelar?", remarcação em andamento, horário aguardando o nome), só o pedido para a equipe é decidido aqui. O resto
  ("sim", "ok") segue o fluxo que fez a pergunta.
- Cliente ativo com o encaminhamento ao advogado ligado: o pedido para a equipe usa o fluxo do Fernando (mensagem fixa
  dele e pendência na fila), como antes.
- A pergunta "Deseja remarcar ou cancelar?" só sai com pedido de alteração do cliente neste turno: palavra de cancelar
  ou remarcar, "não vou conseguir" à confirmação de 40 min, escolha de horário ou pedido de outro horário.
- Trava da resposta: se a resposta final pergunta se o cliente quer remarcar ou cancelar (`perguntaRemarcarCancelar`)
  e ele não pediu alteração neste turno, nada do modelo sai: a conversa passa para a equipe com o texto fixo. Registro
  `anne_pergunta_alteracao_bloqueada`.
- Registro estruturado por turno, sem texto, nome nem telefone: `anne_intencao_consulta` (fluxo, motivo, se o servidor
  respondeu, se havia pergunta em aberto).

### Regras antigas corrigidas

- `decidirAlteracaoConsulta`: pergunta só com palavra de alteração ("Como posso cancelar?" continua pedindo
  confirmação). "Agendar" e perguntas comuns não são mais pedido de alteração.
- `respostaConfirmacao40`: sem pedido de alteração depois de tirar as negativas, dúvida ou "manter" não é "não" à
  confirmação. "Não", "não vou conseguir", "preciso remarcar", "vou atrasar" e "tive um imprevisto" continuam "não".
- Prompt, regra 7: a consulta marcada não decide o que a pessoa quer; nunca perguntar remarcar ou cancelar sem pedido;
  dúvida, orientação e pedido de falar com alguém vão para a equipe pelo texto fixo do servidor; nunca criar segunda
  consulta.

### Simulador (`tools/simulador-ana/engine.ts`)

Mesma decisão antes do modelo, mesma passagem (`registrarPassagemConsulta`), mesma condição da pergunta e mesma trava.
O simulador não tem o lembrete das 8h, então essa parte da "pergunta em aberto" não existe lá.

## Como a passagem para a equipe funciona

`responderComConsultaAgendada` (`src/lib/atendimento/consulta-agendada.server.ts`, novo):

1. Grava primeiro, numa atualização com conferência de versão (a mesma de toda a Anne): só se a mensagem ainda é a
   última para a Anne, a conversa não está com a equipe nem pausada, o controle humano não mudou e a consulta é a
   mesma. Grava `agenteAna.humano = true` (a Anne não responde mais nesta conversa), o próximo passo com a data da
   consulta "(mantida)" e o pedido do cliente, e um aviso prioritário (`consulta-agendada-equipe:<mensagem>`, tipo
   triagem) com a consulta, o motivo e o trecho da mensagem. O aviso entra na linha do tempo.
2. Um aviso só: com outro aviso desta regra aberto, nenhum novo é criado e a linha do tempo só registra a mensagem
   nova. Como a conversa fica com a equipe, as mensagens seguintes não chegam à Anne.
3. Envia depois, pela porta central (`enviarMensagemSistema`, com `permitirEncaminhamento`). A mensagem fica
   "enviando" antes do canal, então a recuperação nunca a reenvia.
4. Falhas:
   - Canal desligado: nada sai; o aviso ganha "A mensagem de passagem não saiu (canal desligado): responder ao
     cliente." A passagem continua valendo.
   - Conversa mudou antes do envio (equipe escreveu, controle mudou): nada sai; o aviso diz isso. Se o cliente mandou
     outra mensagem sem ninguém da equipe no meio, o texto sai uma vez, pela mensagem nova.
   - Falha do canal depois de autorizado (pode ter saído): a mensagem fica "incerta", nada é reenviado e o aviso pede
     para conferir no WhatsApp antes de responder ou reenviar.
   - Em nenhum caso o cliente lê "vou encaminhar" sem a passagem gravada antes.
5. Volta da Anne: só pelas regras de sempre (a equipe devolve a conversa, ou a regra configurada de volta ao
   Automático).

A consulta não é tocada: nada de cancelar, remarcar, ler ou escrever na agenda, oferecer horário, reiniciar o
agendamento ou a triagem. Lembrete das 8h e confirmação de 40 min continuam iguais.

Pedido de remarcar ou cancelar com uma dúvida junto: a alteração segue com a Anne e a equipe recebe um aviso
prioritário da dúvida (`consulta-duvida:`), sem pausar a Anne.

## Nome no texto

`nomeVerificado` (`nomeParaCliente` + `primeiroNome`, com o nome salvo na agenda do WhatsApp do escritório). Na falta
dele, o primeiro nome do cadastro do ProJuris quando o telefone identifica uma pessoa só. Nunca o nome de perfil do
WhatsApp. Sem nome confiável: "Claro! 😊".

## O que foi preservado

- Triagem de 10/12 antes da Anne (`triagem-mensagem.ts`, `pedidoDeHorarioValido`, `pedidoClaroDeAtendimento`).
- Nomes dos contatos de 10/12 (`nomeExibicaoContato` nas telas; `nomeParaCliente`/`primeiroNome`/`nomePessoaDaAgenda`
  nos textos ao cliente).
- Fluxos de cancelar (com confirmação) e remarcar, confirmação de 40 min, lembrete, reagendamento automático da
  secretaria, encaminhamento ao Fernando, consulta processual e atendimento inicial.
- "Obrigada", "ok", "certo", "combinado" sozinhos continuam sem resposta (regra antiga de `mensagemSemResposta`).
- A pergunta "remarcar ou cancelar?" depois de "não vou conseguir" à confirmação de 40 min (cenário D40a).

## Testes

- `src/test/anne-intencao-consulta.test.ts` (novo, 86 casos): texto fixo com e sem nome, o caso real, a tabela pedida,
  26 outras formas de escrever a dúvida (erros de digitação, abreviações, letras repetidas, maiúsculas), turno em
  pedaços, várias intenções na mesma mensagem, negativas, cortesia, cumprimento, outra consulta, consulta vigente, link
  entregável, data com hoje/amanhã, trava da resposta e as duas regras antigas corrigidas.
- `src/test/anne-intencao-consulta-servidor.test.ts` (novo, 24 casos pelo `processarAna`, com dados fictícios): passagem
  gravada (equipe, aviso único, linha do tempo, resposta ligada à mensagem), texto exato com e sem nome, IA pausada,
  nenhuma chamada à agenda, consulta intacta, silêncio nas mensagens seguintes, horário e link do recibo, link ausente,
  remarcar e cancelar pelos fluxos de sempre, "Obrigada", "Muito obrigada, doutora!", "Até mais tarde", turno em
  pedaços com erro de digitação, trava da resposta do modelo, canal desligado e falha incerta sem reenvio.
- Bateria do simulador (`tools/simulador-ana/bateria/cenarios.ts`): D65a–D65h (caso real, turno em pedaços, negativa
  com dúvida, falar com a doutora, trava do modelo, horário, despedida e cancelamento com confirmação).
- `src/test/appointment-management.test.ts`: o teste que esperava "remarcar ou cancelar?" para "Quero agendar uma
  consulta" passou a esperar o contrário, com mais três casos.
- Testes antigos que mudaram por causa da regra nova (o assunto de cada um continua o mesmo):
  - `ana-whatsapp-booking.test.ts`, cenário "perguntar": "Quero agendar uma consulta" de quem já tem consulta recebe a
    consulta marcada, sem modelo, e nunca "remarcar ou cancelar?".
  - `anne-oferta-primeiro-contato.test.ts`: "Gostaria de mais informações." de quem tem consulta vai para a equipe
    (continua sem nova oferta de horário); o teste da promessa retida passou a usar uma mensagem que só o modelo
    responde, porque a dúvida agora vai para a equipe antes do modelo.
  - `pausa-ia.test.ts` e `anne-pausa-geral-ana.test.ts`: usavam "Qual documento preciso levar?", de cliente com
    consulta, como mensagem que exige o modelo. Essa pergunta agora vai para a equipe sem modelo; os testes passaram a
    usar "Meu filho vai comigo também.".

Resultado em 10/12/2026: suíte completa com 184 arquivos e 2.691 testes passando (110 deles novos, mais os 8 cenários
da bateria), tipos (`tsc --noEmit`) sem erro e build de produção concluído.

Não testado: WhatsApp, UltraMsg e ProJuris reais. Nenhuma mensagem foi enviada a cliente e nenhuma consulta real foi
alterada.

## Limitações

- A leitura usa regras fixas, sem o modelo. Frase muito diferente das conhecidas pode cair em "segue o atendimento
  normal"; aí o modelo responde, mas a trava ainda impede a pergunta de remarcar ou cancelar.
- Assunto jurídico citado sem pergunta ("é sobre pensão") usa a lista de assuntos de `ana-demanda.ts`.
- A regra só vale com consulta vigente. Depois do horário da consulta (ou com ela cancelada, realizada ou suspensa), o
  fluxo anterior segue, com a trava.
- A conversa da cliente do caso real não foi alterada daqui: segue com a equipe.

## Publicação

1. Commit na `main` e envio ao GitHub em 10/12/2026, a pedido da equipe (publicação: o Lovable acompanha a `main`).
2. Nenhuma migração, tabela, segredo ou permissão nova.
3. Depois de publicar, conferir nos registros do servidor o evento `anne_intencao_consulta` na próxima mensagem de
   cliente com consulta marcada e, num teste com número da equipe, o aviso "Cliente com consulta marcada …" no
   Atendimento.

## Decisões da Dra.

1. Cliente ativo com consulta marcada e o encaminhamento ao Fernando ligado recebe a mensagem fixa do Fernando ("Olá,
   … Já iremos retornar sua mensagem 😊"), não o texto novo. Manter assim?
2. "Obrigada" sozinho continua sem resposta. Deve receber "Por nada! 😊 Sua consulta … continua marcada para …"?
3. Os textos novos de contexto e de dados ("Até lá! 😊 …", "Por nada! 😊 …", "Sua consulta com a Dra. Carolina está
   marcada para …", "Segue o link da sua consulta …", "… já está marcada para …") estão bons?
4. "Vou atrasar" fora da confirmação de 40 min segue o atendimento normal (modelo, com a trava). Prefere que vá direto
   para a equipe?
5. "Quero agendar uma consulta" de quem já tem consulta recebe a consulta marcada. Prefere que vá para a equipe?
