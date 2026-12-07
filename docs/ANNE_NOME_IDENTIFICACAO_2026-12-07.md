# Nome do cliente: a Anne não confunde mais resposta com nome (07/12/2026)

## O caso

A saudação da Anne ofereceu "segunda-feira (07/12) às 9h ou às 17h". O cliente respondeu "Siim está ótimo" e a Anne
escreveu: "Obrigada, Siim está ótimo. Qual das opções já apresentadas fica melhor para você?". A frase do cliente foi
lida como nome, gravada na conversa e usada como vocativo.

## Causa raiz

O prompt não era o único problema. Quatro falhas no código se somaram:

1. **A saudação contava como pedido de nome.** `pediuNomeInicialAna` dava verdadeiro para a saudação atual, que
   oferece horários, por compatibilidade com a saudação antiga, que terminava em "nome completo?". Com isso, qualquer
   resposta à saudação era tratada como resposta à pergunta do nome.
2. **A validação era uma lista de palavras proibidas.** `validarNome` recusava só palavras exatas (sim, ok, pode,
   hoje…). "Siim" (sim com a letra repetida) não estava na lista, nem "está" e "ótimo". Três palavras só com letras
   passavam como nome completo.
3. **O nome do modelo entrava na memória.** Quando o servidor não achava nome, ficava o `dados_coletados.nome` que o
   Claude devolvia, sem conferência.
4. **Ninguém conferia o nome ao ler.** O valor ia para `agenteAna.dados.nome` e para `nomeInformado` (o nome que a
   ficha mostra desde 04/12) e dali para a resposta ("Obrigada, {nome}"), para o evento da reserva, para os
   relatórios das 09h/16h e diário, para a coleta, o acompanhamento, a biblioteca de mensagens, a consulta processual
   e a agenda da equipe. Além disso, o rótulo do caso podia ser o nome de perfil do WhatsApp e ser usado como nome de
   cliente cadastrado.

Dados do UltraMsg, do ProJuris e da agenda não tiveram papel no erro: o nome errado nasceu da leitura da mensagem.

## O que mudou

Toda a regra de nome fica num arquivo só, `src/lib/atendimento/nome-cliente.ts`, usado pelo servidor e pelo simulador.

| Situação | Antes | Agora |
|---|---|---|
| Resposta à saudação que oferece horários ("Siim está ótimo", "Pode ser", "👍") | Lida como nome; "Obrigada, Siim está ótimo." | É aceite sem escolha: "Perfeito! 😊 Qual horário fica melhor para você: às 9h ou às 17h?"; nada é gravado |
| Resposta à saudação com nome e sobrenome ("Mariana Souza Lima") | Gravada | Gravada (igual) |
| Resposta à saudação com um nome só ("Maria") | Não gravada | Não gravada (igual): pode ser outra coisa |
| Resposta ao pedido do nome ("Maria", "Mariana" + "Silva") | Só nome completo | Nome de pessoa, mesmo um só; "Sim", "Ok", "Perfeito" nunca |
| Apresentação ("meu nome é Mariana Silva e gostaria de agendar") | Só se a frase inteira fosse o nome | O nome para na primeira palavra que não é nome: "Mariana Silva" |
| Nome devolvido pelo modelo | Entrava na memória | Ignorado sempre |
| Nome errado já gravado | Usado em tudo | Ignorado na leitura e removido quando a Anne processa a próxima mensagem, com registro na linha do tempo |
| Vocativo com nome não conferido no texto do modelo ("Claro, Joana!") | Saía | O nome sai da frase ("Claro!") |
| Nome de perfil do WhatsApp igual ao rótulo do caso | Podia valer como nome do cadastro | Só auxiliar: aparece na lista quando não há outro, nunca é usado pela Anne |

### Como a mensagem é lida

`nomeDePessoa` verifica se o texto pode ser nome de pessoa: sem números, @, ponto de interrogação ou link; de uma a
sete palavras; partículas (da, de, dos, e…) só no meio. Qualquer palavra de conversa recusa o texto. A comparação
ignora acento, maiúsculas e letras repetidas ("Siim", "simmm", "Obrigadaaa"), reconhece um erro de digitação nas
palavras longas ("obrigadq", "perfeiot") e as abreviações comuns ("blz", "td bem"). São três grupos de palavras:

- **de conversa** (sim, ok, perfeito, ótimo, está, pode, quero, agendar, horário, hoje, dias da semana, pronomes,
  saudações, agradecimentos…): recusam o texto;
- **ambíguas** (beleza, massa, show, dias, filho, paz, luz, amor…): podem ser sobrenome; recusam só quando o texto
  inteiro é feito delas ("Beleza" sim, "Felipe Massa" e "José Dias Filho" não);
- **partículas**: nunca abrem nem fecham o nome.

`diagnosticoNome` separa o que é comprovadamente conversa (`conversa`) do que só não parece nome (`duvidoso`). Só o
primeiro é corrigido automaticamente; o duvidoso fica para a equipe olhar.

### Prioridade do nome

`nomeConhecido` (o nome que a Anne pode usar), em ordem:

1. nome do cadastro do ProJuris ou local, depois de identificar o cliente pelo telefone;
2. nome registrado no MANAGER ADV (`agenteAna.dados.nome`), só se for nome de pessoa;
3. nome que o cliente informou ao se apresentar;
4. rótulo do caso de cliente cadastrado, se não for o nome de perfil do WhatsApp.

O nome dado em resposta ao pedido da Anne entra no item 2 quando o servidor grava. O nome de perfil do WhatsApp nunca
entra nessa lista. Na ficha, a ordem de exibição de 04/12 continua: agenda do celular, ProJuris, nome informado
(agora conferido), perfil.

### Nome desconhecido

Sem nome, o atendimento segue normalmente. A Anne pede o nome só na hora da reserva, como antes ("Perfeito! Poderia
me informar seu nome completo, por gentileza?"). O prompt passou a dizer isso e trazer o exemplo do "Siim está ótimo".

## Registros já gravados

Não havia acesso ao banco de produção daqui, então a conferência dos registros antigos ainda não foi feita. Para
isso existe o botão **Conferir nomes** (Atendimento → Canal e Agente → WhatsApp do escritório → "Nomes informados na
conversa"), só para a advogada sênior ou a administração:

- lê só os campos de nome das conversas da conta que confere, em páginas de 200;
- lista cada nome suspeito com o nome do caso, o valor gravado e o diagnóstico ("resposta de conversa" ou
  "conferir");
- **Corrigir N** pede confirmação e remove só o que é resposta de conversa, relendo a conversa sob a trava de versão.
  O que sai fica na linha do tempo ("Nome removido (conferência de nomes pela equipe): …").
- Nada é apagado além do campo de nome: cliente, caso, mensagens, processo, agendamento e nome do caso ficam como
  estão. O duvidoso nunca é alterado.

Sem o botão, a correção também acontece aos poucos: quando a Anne processa a próxima mensagem de uma conversa, o
servidor remove o nome que for resposta de conversa e registra isso na linha do tempo.

## Testes

`src/test/anne-nome-cliente.test.ts` (97 testes):

- a tabela pedida ("Sim", "Siim", "Siim está ótimo", "Está ótimo", "Pode ser", "Claro", "Tudo bem", "Boa tarde",
  "Bom dia", "Obrigada", "Perfeito", "Combinado", "Amanhã", "Às 9h", "Às 17h", "Quero agendar", "Pode marcar",
  "Esse horário está bom", "Vou verificar", "Ok", "👍") e mais variações, erros de digitação e abreviações: 58
  frases que nunca são nome;
- 16 nomes reais que precisam passar (Maria das Graças, Horácio Lima, Felipe Massa, José Dias Filho, Joana
  D'Arc…);
- "Maria" depois do pedido do nome é Maria; "Sim" não;
- ponta a ponta com o servidor e banco em memória: o caso real (resposta exata, nada gravado); "Siim" + "está ótimo"
  em mensagens seguidas, depois "Às 9h" e o nome em duas mensagens, terminando na reserva com o nome certo; cliente
  já identificado que responde "Perfeito"; nome do ProJuris pelo telefone; cliente sem nome; nome errado gravado
  antes da correção;
- conferência: leitura em páginas, nada alterado sem o pedido, correção só do comprovado.

Resultado: suíte completa verde (137 arquivos, 1809 testes), tipos ok, build ok. A bateria do simulador
(`ana-bateria-regressao`) passou sem mudar nenhum cenário.

## O que não mudou

Fluxo de agendamento, reserva, integrações (UltraMsg, ProJuris, Google Agenda), mensagens oficiais da biblioteca,
regras de cliente ativo, modos da Anne e o restante da tela. A única mudança visual é a linha "Nomes informados na
conversa" no painel Canal e Agente.

## Limitações

- O texto livre do modelo ainda pode variar. O nome que ele escreve só sai quando aparece como vocativo no começo da
  frase ("Claro, Joana!"); um nome no meio do texto não é removido.
- Uma palavra só, em resposta à saudação, não vira nome; depois do pedido do nome, vira, se for nome de pessoa.
- Um nome igual a uma palavra de conversa da lista é recusado; a Anne pede de novo na reserva, e a equipe pode
  corrigir na ficha.
- Não testado com o WhatsApp, o UltraMsg nem o ProJuris reais.

## Status

Testado localmente; na `main`. **Não publicado** no Lovable até a publicação. Depois de publicar: rodar "Conferir
nomes" e corrigir os que forem resposta de conversa.
