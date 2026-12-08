# Atendimento inicial determinístico da Anne (08/12/2026)

## O pedido

Caso real: o cliente escreveu "Olá Dra. Carolina, gostaria de agendar uma consulta gratuita." e recebeu "Sua
solicitação fica com a equipe responsável pelo atendimento, que responde por aqui.". Depois escreveu "Para me divorciar
o q fazer" e ficou sem resposta.

Regra da equipe: cliente novo com intenção de agendamento ou de atendimento inicial recebe, na mesma resposta, a
mensagem institucional com os horários reais lidos na agenda. A Anne não pergunta se deve consultar a agenda, não
promete retorno e não inventa horário. Sem leitura da agenda, o atendimento passa para a equipe com uma mensagem
transparente, sem horário inventado.

Status: testado localmente (suíte completa, tipos e build), com commit na `main`, **não publicado** (sem push). Não
testado com o WhatsApp nem o ProJuris reais.

## Causa raiz

O número do cliente era de Portugal (+351). A identificação pelo telefone (`identificarPorTelefone`,
`src/lib/projuris/identificacao.ts`) só montava chave para número brasileiro (`chaveTelefone`). Qualquer número
estrangeiro voltava como `telefone_invalido`, mesmo sem nenhum cadastro com aquele número. A leitura do relacionamento
tratava isso como "vínculo em conferência" (`incerto`, `consultaInicial: false`), e para esse caso:

1. a saudação institucional com horários não podia sair (só sai para atendimento novo);
2. o modelo escreveu a passagem para a equipe, e `protegerRelacionamentoAna` deixou o texto sair como estava (o modelo
   classificou a mensagem como "outro", e a regra só trocava o texto quando a intenção era agendamento);
3. a conversa ficou com a equipe (pausada), e por isso "Para me divorciar o q fazer" não teve resposta.

A leitura do histórico da conversa (`relacionamentoAna`) também comparava telefones só no formato brasileiro e
ignorava as mensagens de um número estrangeiro.

Reprodução: o cenário D63 da bateria (número 351914823654, mesmo texto do caso) rodado sobre o código anterior (commit
7946732, numa cópia temporária) devolveu exatamente "Sua solicitação fica com a equipe responsável pelo atendimento,
que responde por…", conversa pausada e agenda não lida. No código novo, o mesmo cenário recebe a mensagem institucional
com 2 horários.

Na revisão apareceram outros caminhos pelos quais um cliente novo deixava de receber a mensagem institucional, mesmo
com número brasileiro:

- nome dito no primeiro turno ("Oi, sou a Maria Souza, quero agendar") contava como atendimento já iniciado;
- a leitura de urgência do modelo, os filtros de tema ético/proibido e o acolhimento de violência doméstica trocavam a
  saudação por outro texto;
- com a IA pausada (chave do modelo recusada), a primeira mensagem ficava estacionada;
- horário específico no primeiro turno ("tem amanhã às 10h?") desviava para outro fluxo;
- `semReintroducao` podia cortar a saudação quando havia identidade ou nome;
- "Nenhum desses horários funciona" não era reconhecido como recusa das opções e a agenda não era relida;
- telefone em dois cadastros, ou cadastro só provável, com pedido de consulta recebia a passagem proibida.

## O que mudou

Decisão do servidor, antes do modelo (`src/lib/atendimento/atendimento-inicial.ts`):

- `decidirAtendimentoInicialAna` decide se o turno é atendimento inicial: modo Automático, relacionamento novo
  (`consultaInicial`), carteira de cliente novo, sem consulta marcada, sem atendimento iniciado antes do turno, sem
  retomada nem cobrança. Entram pedido de consulta (com erro de digitação, abreviação, sem acento), pedido de
  informações, cumprimento, "vim pelo site", relato ou dúvida jurídica e "quero falar com a advogada". Ficam com o
  fluxo próprio: pedido de atendente/pessoa/equipe, andamento de processo, cancelamento, recusa ("não quero agendar")
  e risco imediato à vida. Várias mensagens seguidas contam como um turno só.
- Quando a decisão é "inicial", o modelo não é chamado. O servidor lê a agenda (mesma leitura de sempre: ProJuris,
  cópia de 15 min, agenda de reserva), monta o texto pelo modelo oficial (`primeiraMensagemAna`, sempre 2 opções) e
  envia. Sem leitura ou sem horário, sai a saudação com o encaminhamento aprovado em 07/12 ("Seu atendimento foi
  direcionado à nossa equipe, que vai continuar com você por aqui.") e a conversa passa de fato para a equipe.
- Isso vale também com a IA pausada, porque a resposta não depende do modelo.
- Assunto urgente (citação, prazo, audiência próxima, demissão recente, violência doméstica sem risco imediato) recebe
  a mesma mensagem institucional e fica marcado como urgente para a equipe (`urgenciaAna`, a mesma regra que já existia
  em `aplicarRegrasAna`, agora exportada).
- `atendimentoIniciadoAntesDoTurno`: o nome dito no próprio turno não tira o cliente da saudação.
- Log `anne_atendimento_inicial` quando uma conversa de relacionamento novo no Automático fica fora, com o motivo.

Telefone estrangeiro (`src/lib/projuris/telefone.ts`, `identificacao.ts`, `ana-relacionamento.ts`):

- `chaveIdentificacao`: número brasileiro com a mesma chave de antes; estrangeiro com DDI escrito vira `+dígitos`;
  número sem DDI não tem chave. `identificarPorTelefone` usa essa chave: número estrangeiro sem cadastro volta
  `nao_encontrado` (cliente novo); o mesmo número completo cadastrado identifica o cliente; cadastro só provável (o
  mesmo número guardado sem DDI) continua sem identificação, como na regra de 03/12.
- `mesmoContatoTelefone` na leitura do histórico: as mensagens de um número estrangeiro passam a contar.

Vínculo em conferência e cadastro anterior (`protegerRelacionamentoAna`): com pedido de consulta ou nova demanda, a
resposta é sempre o encaminhamento aprovado, com a conversa para a equipe, qualquer que seja o texto ou a intenção que
o modelo devolveu. "Sua solicitação fica com a equipe responsável…" ficou só para quem pede atendente ou pessoa.

Turnos seguintes do cliente novo:

- Recusa das opções ("Nenhum desses horários funciona", "esses não dão", "outros horários") é pedido de novos horários
  e relê a agenda (`recusaOpcoesAna`), mesmo que o modelo tenha lido outra intenção.
- A trava final (`violacaoOfertaAna`) passou a barrar também "Gostaria que eu verificasse os horários disponíveis?",
  "Quer que eu consulte a agenda?", "Gostaria de agendar uma consulta?" e "Aguarde o retorno da equipe" na conversa de
  cliente novo sem consulta, e "Como posso te ajudar?" quando o cliente pediu consulta ou atendimento no turno (exceto
  recusa explícita). A resposta barrada vira horários reais lidos agora ou fica retida com aviso, como já acontecia
  com "Vou verificar a disponibilidade".

O simulador (`tools/simulador-ana/engine.ts`) espelha as mesmas mudanças.

## Testes

Todos com dados fictícios e envio simulado; nenhuma mensagem real.

- `src/test/anne-atendimento-inicial.test.ts` (novo): texto institucional exato (terça 08/12, 20h, com horários quarta
  09/12 14h30 e quinta 10/12 15h30), a tabela pedida (as três saudações, "Gostaria de mais informações.", "Quero me
  divorciar.", "Quero marcar uma consulta.", "Pode ser o primeiro horário.", "Sim, está ótimo.", "Nenhum desses
  horários funciona.", "Como está meu processo?", falha da agenda, várias mensagens, horário ocupado na reserva), os
  caminhos que escapavam, contexto sem boas-vindas repetidas, decisão em unidade e a trava final.
- `src/test/anne-atendimento-inicial-telefone.test.ts` (novo): o caso real com número de Portugal, a segunda mensagem
  do caso, cliente +351 cadastrado, cadastro só provável, telefone em dois cadastros e a identificação em unidade.
- Bateria do simulador: D63 (caso real) e D64 (recusa das duas opções); D60j passou a esperar o encaminhamento
  aprovado.
- Ajustados: `ana-whatsapp-booking` (o primeiro contato não chama mais o modelo) e `anne-sem-pergunta-triagem`
  (vínculo em conferência com pedido de consulta recebe o encaminhamento aprovado).

Suíte completa em 08/12/2026: 2.128 testes passam e 1 falha. A falha é `anne-controle.test.tsx` ("detalhe da pausa sem
registro de quem pausou"): o teste fixa uma pausa em 07/12 e espera "desde hoje", então depende da data do computador e
falha também no código anterior a esta correção. Tipos (`tsc --noEmit`) e build de produção ok. O lint dos arquivos
alterados acusa só um escape desnecessário em `ana-scheduling.ts:21`, que já existia antes.

## Limitações

- Não testado com o WhatsApp nem o ProJuris reais. O motivo exato registrado em produção para o caso real foi
  deduzido do código e do número; não houve leitura dos logs de produção daqui.
- A conversa real do cliente continua com a equipe (pausada). A correção vale para mensagens novas; a equipe precisa
  responder esse cliente.
- Cliente com o mesmo número guardado sem DDI no ProJuris continua com a equipe (regra de 03/12: DDI não é adivinhado).

## Decisões pendentes da Dra. Carolina

1. Modelo 07.1 ("Olá, [nome]!…" para quem já disse o nome): no atendimento inicial sai o texto institucional pedido.
   O 07.1 continua na biblioteca, sem uso nesse caso.
2. Violência doméstica sem risco imediato no primeiro contato: sai a mensagem institucional com horários e a conversa
   fica urgente para a equipe (antes saía o acolhimento). Risco imediato continua com o acolhimento de segurança.
3. Tema ético ou proibido no primeiro contato: sai a mensagem institucional; a equipe vê o assunto na conversa.
4. Horário pedido no primeiro turno ("tem amanhã às 10h?"): sai a mensagem com 2 opções; o pedido é tratado na
   resposta seguinte do cliente.
5. Espaço no fim de "Equipe CS Advocacia " no modelo oficial: mantido, porque o texto aprovado em 04/11 tem esse espaço.
