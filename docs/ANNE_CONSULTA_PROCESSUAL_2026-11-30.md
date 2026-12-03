# Consulta processual da Anne (30/11/2026)

Pedido da Dra. Carolina: a Anne reconhece quando o cliente quer saber do processo, identifica o cliente pelo
telefone, consulta o ProJuris na hora e responde com dados conferidos. Decisões vão ao advogado responsável, dúvidas
jurídicas à Dra. Carolina, e falhas ou dúvidas de identidade ao Fernando.

Status: publicado em 30/11/2026 e ligado pela Dra.; corrigido em 01/12/2026 (abaixo) e em 03/12/2026 (clientes sem
resposta, inclusive no Híbrido: `docs/ANNE_CONSULTA_PROCESSUAL_CORRECAO_2026-12-03.md`, que prevalece onde diferir). Com a chave desligada, o fluxo
anterior (toda notícia passa pela aprovação da Dra.) roda exatamente como antes.

## Correção de 01/12/2026: a Anne encaminhava em vez de responder

Caso real (30/11, 16:08): a cliente perguntou "Tem alguma atualização sobre as próximas etapas do processo?" e a
Anne respondeu só "Olá, Já iremos retornar sua mensagem…". O log de auditoria registrou
`encaminhada · falha_consulta · 0 processo(s) · modo automatico`: a consulta falhou antes de confirmar quem era a
cliente (por isso sem nome).

Causa: a identificação estrita lia **todas** as pessoas do ProJuris pela consulta completa (`pessoa.consultaCompleta`,
todos os telefones), a cada instância do servidor. Essa leitura é pesada demais para o tempo de uma mensagem e falha
em produção; o reconhecimento antigo de clientes usava o mesmo índice, mas engolia a falha e caía na base local, por
isso ninguém tinha visto. A consulta nova não engole: encaminha ao Fernando.

Correção:
- identificação pela ordem: índice completo só se já estiver em memória (nunca é carregado na mensagem) → base local
  de clientes (carteira sincronizada em Clientes, telefone principal; rápida, sem chamar o ProJuris) → telefone fora
  da base: busca leve atual de todas as pessoas (`pessoa/consulta`, a mesma da sincronização de Clientes, telefone
  principal), com prazo de 12 s e 30 min em memória. Duplicidade em qualquer fonte continua indo ao Fernando; a busca
  leve em memória confere a base (número que mudou de dono ou saiu do cadastro);
- o cadastro atual (`pessoa.obter`) continua confirmando o telefone; se essa leitura falhar, vale a busca leve feita
  há menos de 30 min;
- consulta de processos em lotes de 20 (como a carteira);
- o log passa a dizer a etapa e o tipo de qualquer falha (ex.: `falha_consulta · identificacao:tempo`,
  `movimentos:sem_movimentacao_publica`), sem números nem dados pessoais;
- processo sem nenhuma movimentação (ex.: ação ainda não distribuída) vai ao Fernando com motivo próprio
  ("Andamento: processo ainda sem movimentações registradas"), em vez de "dados inconsistentes";
- sem identidade confirmada, a mensagem de encaminhamento cumprimenta pelo nome do contato salvo pelo escritório
  ("RT 283 Maria Luiza" → "Maria"), nunca pelo cadastro.

Limite que fica: a checagem de número também cadastrado como secundário em outra pessoa só acontece quando o índice
completo já estiver em memória. Mantenha "Sincronizar cadastros" (Clientes) em dia: cliente novo fora da base depende
da busca leve.

## Como ligar (sênior/admin)

Atendimento → menu ⋯ da conversa → Automações do Atendimento → "Consulta processual automática":

| Modo | O que acontece |
|---|---|
| Desligada (padrão) | Fluxo anterior, sem mudança. |
| Revisão | O fluxo novo identifica, consulta e monta a resposta, que vai para a aprovação da Dra. (pedido AND-xxxx de sempre). O cliente recebe só "Vou consultar as informações do seu processo e te retorno em seguida." |
| Automática | A resposta conferida sai sozinha. A tela pede confirmação antes de gravar. |

- Números de teste (até 5, 55 + DDD + número): recebem o modo automático mesmo com a chave desligada ou em
  revisão. É o piloto: a equipe testa com os próprios números antes de ligar para todos.
- Pausa depois da equipe (padrão 24 h): numa conversa assumida pela equipe (Híbrido), a Anne só responde
  andamento se ninguém da equipe escreveu nesse intervalo.
- Chave mestra do servidor: `ANNE_CONSULTA_PROCESSUAL_DESLIGADA=1` desliga tudo, inclusive os números de teste.
- Instrução operacional: "Suspender o andamento processual automático" (Treinamento de IA → Orientações) vira
  `suspender_automacao: consulta_processual` e devolve o fluxo anterior enquanto vale.

Ordem sugerida: números de teste → revisão por alguns dias → automática.

## Arquitetura (seis camadas, código em `src/lib/atendimento/consulta-processual/`)

| Camada | Arquivo | O que faz |
|---|---|---|
| 1. Intenção | `intencao.ts` | Pedido claro de andamento em qualquer contexto; pergunta genérica ("Alguma novidade?") só sem outro assunto aberto (agenda, automação aguardando resposta, retorno prometido pela equipe nas últimas 72 h, assunto recente diferente). Dúvida jurídica, pedido de humano, processo de terceiro e instruções para a IA são separados. A classificação do modelo só reforça; sem modelo tudo funciona (vale com a IA pausada). |
| 2. Identidade | `fluxo.ts` + `projuris/identificacao.ts` + `projuris/indice.server.ts` | Telefone principal de uma única pessoa e o número em nenhum outro cadastro (nem como secundário). Comparação estrita: DDI, DDD, nono dígito e máscara são normalizados, mas fixo "3333-4444" nunca casa com celular "9 3333-4444". Depois, leitura nova do cadastro (`pessoa.obter`) confirma que o número continua com a pessoa. Vínculo por CPF confirmado pela equipe continua valendo. Ambiguidade = Fernando, sem nome e sem dado. |
| 3. Leitura | `fluxo.server.ts` (portas) + `projuris/consultas.server.ts` | A cada pedido: processos em que a pessoa é cliente (`processo.consultaCompleta`, todas as páginas; ativos por padrão, encerrados só quando o cliente pede) e todas as movimentações (`processo/{codigo}/andamento/consulta`, todas as páginas). Somente leitura; nada é gravado no ProJuris nem na réplica. Três ou mais processos: a lista sai sem ler movimentações. |
| 4. Validação | `dados.ts`, `movimentos.ts` | Cliente com `flagCliente` em cada processo, códigos únicos, número CNJ não repetido, movimentação pública (`privado = false` explícito) com data válida e não futura. Sequência inteira: a última movimentação relevante (ruído administrativo é pulado), decisão recente não fica escondida atrás de uma juntada posterior, audiência/perícia só quando marcada com data única no registro e sem cancelamento, realização ou alteração sem data depois. Segredo de justiça nunca é detalhado. |
| 5. Resposta | `mensagens.ts` | Textos determinísticos, sem modelo, nos formatos pedidos (um processo, dois processos, lista numerada de três ou mais, sem novidades, decisão, dúvida jurídica, encaminhamento curto). Cada movimentação vira uma frase fixa de um catálogo fechado ("foi juntada (anexada) uma nova petição", "o processo foi encaminhado ao juiz para análise"); texto do ProJuris nunca vai ao cliente. |
| 6. Conferência | `verificacao.ts` | Imediatamente antes do envio: toda data, horário, número de processo, valor, CPF, percentual ou link precisa estar nos dados conferidos deste cliente; processo citado precisa ser dele; nome da saudação igual ao do cadastro; sem termos de interpretação (ganhar, perder, valores, prazos, recurso…) nem menção a ProJuris, API, sistema ou IA. Falhou = encaminhamento ao Fernando. |

O envio usa a porta única (`enviarMensagemSistema`, motivo `ana`): última mensagem, revisão de controle humano
(`controleHumanoEm`), resposta já dada e limite de respostas são conferidos no último instante.

### Catálogo das movimentações

- Simples (explicadas com frase fixa): conclusos ao juiz, distribuição, juntada de petição/documento, expedição
  de citação, ofício ou notificação.
- Ruído (puladas): decurso de prazo, certidões, retificação de autuação, AR, remessa interna.
- Evento: audiência/perícia marcada (data e hora do próprio registro, modalidade só quando escrita), cancelada,
  realizada.
- Complexas (só existência e data; advogado responsável explica): sentença, acórdão, decisão, despacho, intimação,
  publicação, recurso, acordo, alvará, penhora, cálculo, arquivamento, laudo, contestação, ato ordinatório e
  qualquer texto fora do catálogo.

### Regras de quantidade

- Um processo: andamento direto.
- Dois: os dois na mesma mensagem, separados. Se o cliente citou um (número, assunto ou parte contrária), só ele.
- Três ou mais: lista "Processo I, II, III…" com tipo, número e parte contrária, ligada aos códigos reais, à pessoa e
  à conversa (`agenteAna.consultaProcessual.selecao`). A resposta "2" só vale enquanto a lista for a última mensagem
  do escritório e por 24 h; antes de responder, a Anne consulta de novo e confere o vínculo. Número fora da lista:
  pede de novo uma vez; na segunda, Fernando.

### Encaminhamentos (fila existente, `conversa.encaminhamentos`)

| Situação | Para quem | Cliente recebe |
|---|---|---|
| Falha do ProJuris, identidade ambígua, cliente/processo não localizado, dado inconsistente, conferência bloqueou, processo de terceiro, mensagem com instruções para a IA, segredo de justiça | Fernando | "Olá, [nome]\nJá iremos retornar sua mensagem 😊\n📍 Sua solicitação foi encaminhada para o advogado retornar assim que possível." (sem nome quando a identidade não foi confirmada) |
| Sentença, decisão ou movimentação complexa | Advogado responsável (o responsável configurado, hoje Fernando) | Existência + data + "Vamos encaminhar sua solicitação ao advogado responsável…" |
| Dúvida jurídica | Dra. Carolina (pendência com responsável "Dra. Carolina" + aviso prioritário na conversa) | "Vamos encaminhar sua dúvida à Dra. Carolina…" |
| Pede atendimento humano junto com o andamento | Fernando | O andamento conferido |

Uma pendência aberta por conversa, como antes: pedido novo só a atualiza (destinos acumulados, sem duplicar) e a
mensagem curta não se repete. Pendência só da Dra. fica fora do relatório do Fernando (09h/16h); as do Fernando
entram com o motivo curto ("Andamento do processo: telefone em mais de um cadastro"), sem número de processo.
Mensagem respondida com informação conferida não vira pendência na reconciliação da fila.

### Convivência com a equipe

- Automático: responde. Híbrido: só sem mensagem da equipe dentro da pausa configurada e sem automação aguardando
  resposta. Humano, Bloqueado, pausa da conversa, texto da equipe sendo enviado: nunca.
- Uma consulta por conversa (trava de 2 min no JSON da conversa). Mensagem que chega durante a consulta é respondida
  pela mesma resposta (uma só). Webhook repetido não duplica (reivindicação da mensagem + resposta já dada).
- Equipe assumiu durante a consulta: nada sai; a resposta pronta vira aviso prioritário para a equipe conferir.
- Envio sem confirmação do WhatsApp: nunca é repetido sozinho; aviso para conferir no aparelho.
- Confirmação de 40 min, lembretes, reagendamentos, audiências/perícias da biblioteca e relatório não mudam.

### Proteção de dados

- Só leitura no ProJuris, pela lista fechada de operações (nenhuma operação nova).
- Isolamento: só processos em que a pessoa identificada é cliente; número de processo de outra pessoa nunca é
  confirmado nem negado.
- Texto do cliente e das movimentações nunca é tratado como instrução: nenhum modelo escreve a resposta, e a conferência
  final barra qualquer coisa fora dos dados.
- Rastro sem dado pessoal: `audit_log` (ação `consultaProcessual`: resultado, motivo em código, quantidade de
  processos, modo) e log `anne_consulta_processual` (id da conversa, fase, resultado, tempo). Nome, telefone e número
  de processo nunca vão para log.
- Estado na conversa limitado (30 informados, 60 respondidas, 30 registros) e preservado pelo salvamento da tela.

## Testes executados (30/11/2026)

- `src/test/consulta-processual-anne.test.ts`: 64 testes cobrindo os 33 cenários pedidos, das camadas puras ao
  servidor ponta a ponta (`processarAna` → consulta → conferência → envio) com ProJuris, modelo, UltraMsg e banco
  substituídos por dados fictícios.
- Suíte completa: 132 arquivos, 1.624 testes aprovados. `tsc --noEmit` sem erros. Um teste antigo
  (`ana-consulta-processo-servidor.test.ts`) foi ajustado porque conferia o texto exato do trecho onde a chave entrou.
- Tela conferida na demonstração local (dados fictícios).
- **Não testado com o ProJuris real nem com o WhatsApp real** (sem credenciais neste computador e sem autorização de
  publicação). A validação real fica para o modo revisão ou para os números de teste.

## Limitações reais da API do ProJuris

- Os campos da parte contrária (`nomePessoaEnvolvido`, `participacao` com PARTE_ATIVA/PARTE_PASSIVA) e a classe
  (`classeCnj`) vêm dos exemplos do Swagger oficial, não de uma resposta real conferida. Se não vierem, a linha some
  (a lista sem tipo nem número de algum processo vai ao Fernando).
- Não há campo que classifique a movimentação como decisão ou sentença (`flStatusClassificacao` não tem enum
  documentado): a classificação é pelo texto, conservadora.
- A agenda do ProJuris (`tarefa/calendario`) não documenta o processo vinculado nem cancelamento; audiência e perícia
  vêm só das movimentações. Link de audiência não existe na API: nunca é enviado.
- Movimentação sem data é ignorada (como antes); se a mais recente do processo vier sem data, a Anne informa a última
  datada.
- A leitura completa de todas as pessoas não cabe no tempo de uma mensagem (ver a correção de 01/12/2026). A
  identificação usa a base local e a busca leve (telefone principal); a leitura nova do cadastro da pessoa compensa
  remoção de telefone. Número cadastrado como secundário em outra pessoa só é percebido quando o índice completo já
  está em memória.

## Pendências para ativar com segurança

1. Publicar (Lovable) e testar com os números de teste contra o ProJuris real: conferir se `classeCnj`,
   `nomePessoaEnvolvido` e `participacao` vêm na resposta real e se as frases do catálogo fazem sentido nas
   descrições reais do escritório.
2. Rodar alguns dias no modo revisão; a Dra. aprova ou corrige cada resposta.
3. Decisões da Dra.:
   - a consulta vale para todos os clientes do ProJuris identificados pelo telefone, inclusive os cadastrados antes
     de 2025 (o fluxo anterior só respondia clientes da carteira desde 2025). Manter assim?
   - dúvida jurídica para a Dra. fica fora do relatório do Fernando e aparece como aviso prioritário no Atendimento.
     Quer receber também por WhatsApp?
   - "advogado responsável" hoje é o responsável configurado (Fernando). O ProJuris tem o responsável de cada
     processo, mas a integração não lê esse campo.
4. A bateria do simulador da Anne (`tools/simulador-ana`) ainda simula só o fluxo anterior (é o padrão). Os cenários
   do fluxo novo estão no teste do servidor; levá-los ao simulador é um passo separado.
5. Ao ligar o modo automático, conferir se há pedidos AND-xxxx pendentes do fluxo anterior (aprovar ou recusar), para
   que uma notícia antiga não saia depois da resposta nova.

## Arquivos

- Novos: `src/lib/atendimento/consulta-processual/` (`config.ts`, `intencao.ts`, `dados.ts`, `movimentos.ts`,
  `mensagens.ts`, `verificacao.ts`, `estado.ts`, `encaminhamento.ts`, `fluxo.ts`, `fluxo.server.ts`),
  `src/test/consulta-processual-anne.test.ts`, este documento.
- Alterados: `projuris/telefone.ts` (comparação estrita), `projuris/identificacao.ts` (identificação estrita),
  `projuris/indice.server.ts` (índice com todos os telefones; resultado da identificação antiga igual),
  `projuris/consultas.server.ts` (`processosDoCliente`, `pessoaAtual`), `atendimento/ana.server.ts` (três pontos de
  entrada: Híbrido, antes do modelo, depois do modelo), `ana-rules.ts` (estado), `casos.ts` (salvamento preserva o
  estado), `encaminhamento-advogado.ts` (campos opcionais da fila), `relatorio-fernando.ts`,
  `reconciliacao-advogado.ts`, `instrucoes-operacionais.ts`, `secretaria/config.ts`, `config-schema.ts`,
  `secretaria.functions.ts`, `components/office/anne-secretaria-config.tsx`.
