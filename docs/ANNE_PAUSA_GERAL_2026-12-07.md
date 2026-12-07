# Botão geral para pausar a Anne (07/12/2026)

## Pedido

Pedido da Dra. Carolina, nas palavras dela: "Eu preciso agora que você crie um botão geral que tem como eu pausar a
Anne. Porque às vezes ela comete erro e eu não tô aqui pra resolver. Eu preciso de um botão pra pausar ela. E eu
preciso que você coloque esse botão bem grande e aparente pra mim ver onde que é."

## O que mudou na tela

O botão aparece em três lugares, todos com o mesmo estado, lido do servidor:

| Onde | O que mostra |
|---|---|
| Cabeçalho de todas as telas, ao lado de "Novo caso" | Ponto verde e "Anne ativa" com o botão vermelho "Pausar a Anne". Pausada: ponto âmbar, "Anne pausada" e o botão "Retomar". No celular fica só o botão ("Pausar" ou "Retomar"), que já diz o estado. |
| Faixa âmbar logo abaixo do cabeçalho, em todas as telas, só enquanto ela estiver pausada | "A Anne está pausada em todas as conversas", desde quando, há quanto tempo, quem pausou e o botão "Retomar a Anne" (largura total no celular). No Atendimento, a lista e a conversa encolhem pela altura da faixa, sem rolagem dupla. |
| Painel, logo abaixo do resumo do dia | Cartão com borda verde ("A Anne está respondendo os clientes") ou âmbar ("A Anne está pausada") e o botão grande de 48 px: "Pausar a Anne agora" ou "Retomar a Anne". |

- Pausar é imediato, sem confirmação, como pedido: o botão existe para a hora em que ela está errando.
- Retomar pede confirmação ("Retomar a Anne em todas as conversas?") e lembra de conferir se o erro foi resolvido.
- Só advogada sênior e administrador pausam e retomam, a mesma permissão que já liga e desliga o agente em Canal e
  Agente. O restante da equipe vê o estado, sem botão, com o motivo ("Só advogada sênior ou administrador pausa e
  retoma a Anne.").
- O estado é relido a cada 30 s e ao voltar para a aba. Se a leitura falhar, a tela diz "Estado da Anne
  indisponível" e oferece "Tentar de novo"; nunca mostra ativa ou pausada sem ter lido.
- Em Canal e Agente, a chave "Agente de IA" continua igual e agora explica que desligá-la é o mesmo que o botão do
  topo.
- Os textos do cartão, da faixa, da mensagem de confirmação ao pausar e da janela de retomada dizem que a confirmação
  40 min antes e o relatório do Fernando param junto (decisão de 07/12/2026, seção seguinte).
- No painel Integrações → Automações críticas, com a Anne pausada: selo âmbar "Pausadas com a Anne", aviso no topo do
  bloco ("Anne pausada. Confirmações e relatório do Fernando não saem até ela ser retomada…"), linha "Anne: Pausada
  (estas automações também param)" e, na lista de consultas do dia, "não sai: Anne pausada". Antes o painel dizia que a
  Anne "não afeta estas automações".

## Como a pausa funciona no servidor

A pausa é a chave que já existia para desligar a Anne do escritório inteiro: `atendimento_canal_config.agente_ativo`.
O botão e a chave "Agente de IA" de Canal e Agente gravam o mesmo campo, então nada fica só na tela.

- A chave é gravada com o login de quem clica (`pausa-geral.server.ts`) e conferida: se o banco não gravar a linha, a
  tela mostra o erro e nada mais é registrado.
- Quem pausou, quando e por onde ficam na linha `anne-pausa-geral` da tabela `ana_monitoramento` (só o servidor
  grava). Mudança pela chave de Canal e Agente também é registrada, com origem "Canal e Agente".
- Toda pausa e retomada vai para a auditoria (`pausarAnneGeral`, `retomarAnneGeral`) com nome e perfil de quem fez; a
  retomada registra também quem tinha pausado e por quanto tempo. O salvamento de Canal e Agente passou a dizer
  "Anne ligada" ou "Anne desligada" quando a chave muda.

### Onde a pausa barra

| Caminho | Com a Anne pausada |
|---|---|
| Webhook do WhatsApp e agrupamento de mensagens (`processarAna`) | Nada sai, nem os textos fixos que não usam o modelo (confirmação de presença, oferta de horários, consulta processual). A mensagem fica com a equipe (próxima seção). |
| Resposta que estava sendo escrita quando ela foi pausada | A chave é relida antes de enviar: a resposta não sai e a equipe é avisada. |
| Porta central de envio (`enviarComRegras`) | Todo envio automático da Anne (`sistema:*`) é barrado com auditoria "Anne pausada: envio automático barrado". A chave é lida no começo e de novo logo antes da chamada ao UltraMsg. Vale para o que já estava na fila ou agendado. |
| Confirmação 40 min antes da consulta (camada operacional crítica) | Não é enviada. A tarefa fica "bloqueada" com o motivo `anne_pausada`, a conversa ganha um aviso prioritário com o texto pronto para enviar com um clique ("Consulta de hoje às 14h30: Anne pausada, confirmação não enviada (não sai depois da retomada)…") e a auditoria registra. Vale também para a pausa clicada no instante do envio (a porta central barra e a tarefa vai para o mesmo estado). |
| Relatório do Fernando às 09h e 16h | A parte `relatorio-fernando` da camada crítica é pulada ("Anne pausada (botão geral)", visível no painel). |
| Rotinas que já paravam com a chave desligada | Lembrete do dia da consulta (modelo 01), cobrança de documentos, avisos de eventos processuais, funil do vendedor e recuperação de pedidos de andamento; o motor da secretaria digital também bloqueia as automações conversacionais (`agente_desligado`). Sem mudança. |
| Pendências da consulta processual | O aviso automático ao cliente ("em conferência") espera a retomada; o lembrete à revisora continua. |
| Recuperação do monitor de 5 min e volta da pausa da IA | Mensagem que chegou na pausa nunca volta para a fila. |

### O que continua saindo

- Tudo o que a equipe envia: texto, nota de voz e anexo.
- Envios do sistema feitos a pedido da equipe: reserva e alteração de consulta pela equipe, checklist trabalhista,
  pagamento do funil confirmado pela equipe e notícia processual aprovada pela revisora.
- Lembrete interno à revisora. O relatório do Fernando, também interno, para (seção seguinte).
- Teste do painel de Automações críticas e envio manual do relatório: são ações de quem clica, como uma mensagem da
  equipe.

### Confirmação 40 min antes e relatório do Fernando (decisão de 07/12/2026)

Pergunta feita à Dra. no fim da primeira entrega: "A pausa geral também deve parar a confirmação 40 min e o relatório
do Fernando?". Resposta: "Sim, parar também". Isso muda a regra de 27–29/11/2026 (a camada crítica não parava com a
Anne desligada) só neste ponto; os demais bloqueios e liberações da camada continuam iguais.

- Confirmação: a consulta cujo horário de confirmação cai durante a pausa não recebe a confirmação automática. A equipe
  recebe o aviso com o texto oficial pronto e confirma à mão (um clique no aviso ou telefone).
- Depois da retomada, a confirmação barrada não é enviada, nem dentro da janela: a equipe pode já ter confirmado à
  mão, e duas confirmações para o mesmo horário confundiriam o cliente. Também não vira "perdida" com um segundo aviso quando
  passa o prazo. Consulta cancelada depois continua sendo registrada como cancelada.
- Pausa que começa e termina antes do horário da confirmação não muda nada: ela sai na hora normal.
- Relatório do Fernando: não sai durante a pausa. Retomada dentro da janela do horário (2 h, até 17h30), ele sai
  atrasado, com a lista montada na hora do envio (é mensagem interna, sem risco para cliente). Depois da janela, aquele
  horário fica sem relatório.
- A chave "Agente de IA" de Canal e Agente é a mesma pausa, então desligá-la também para a confirmação e o relatório.

## Mensagens que chegam durante a pausa (escolha registrada)

Nada fica em silêncio sem a equipe saber:

- A mensagem do cliente fica marcada (`recebidaNaPausaAnne`) e conta como processada.
- A conversa ganha um aviso prioritário, um por pausa: "A Anne está pausada: este cliente escreveu e não recebeu
  resposta automática. Responda pela conversa." O primeiro aviso de cada conversa vai para a auditoria
  (`anneMensagemNaPausa`).
- Não há aviso quando a equipe já tem a conversa (Humano, Bloqueado, equipe no controle) ou já respondeu depois da
  mensagem.
- Ao retomar, a Anne responde só as mensagens novas. O que chegou na pausa continua com a equipe: a pausa costuma vir
  de um erro, e uma leva de respostas atrasadas logo depois da retomada poderia repetir o erro ou atropelar quem já
  está respondendo (decisão pendente 4).
- Nenhuma mensagem automática avisa o cliente da pausa: seria uma mensagem da Anne, com texto que a Dra. precisa
  aprovar (decisão pendente 3).
- Áudio do cliente já era sempre da equipe e continua igual.

## Arquivos

- Novos: `src/lib/atendimento/pausa-geral.ts` (regras puras), `pausa-geral.server.ts` (leitura, gravação, auditoria,
  aviso), `pausa-geral.functions.ts` (ler, pausar, retomar, com a permissão), `src/components/office/anne-controle.tsx`
  (cabeçalho, faixa e cartão).
- Alterados: `ana.server.ts` (pausa no webhook e antes de enviar), `envio.functions.ts` (porta central e registro de
  Canal e Agente), `consulta-processo.server.ts` (aviso ao cliente espera a retomada; envio aprovado pela revisora é da
  equipe), `ana-recovery.server.ts`, `pausa-ia.ts` e `consulta-processual/recuperacao.ts` (pulam a mensagem marcada),
  `avisos-equipe.ts` (tipo `pausa`), `mock-data.ts` (campo `recebidaNaPausaAnne`), `routes/_authenticated/route.tsx`
  (cabeçalho e faixa; a logo do celular não encolhe mais), `dashboard.tsx` (cartão), `canal-agente.tsx` (texto da
  chave), `styles.css` (altura do Atendimento com a faixa; anel do ponto verde, só transform e opacidade, parado com
  movimento reduzido).

### Arquivos da segunda entrega (camada crítica)

`operacional/confirmacao.ts` (motivo `anne_pausada` e texto do aviso), `confirmacao-consulta.server.ts` (lê a pausa,
não reabre a tarefa barrada, trata a pausa no instante do envio), `operacional/camada.server.ts` (relatório pulado),
`pausa-geral.ts` e `envio.functions.ts` (a porta central barra também o envio operacional),
`operacional/automacoes.functions.ts`, `automacoes-criticas.tsx` e `integracoes-estado.ts` (painel),
`anne-controle.tsx` e `pausa-geral.server.ts` (textos e auditoria).

## Testes e conferência

- `src/test/anne-pausa-geral.test.ts` (13): estado (a chave manda, o registro só diz quem e quando), quais envios
  param, aviso uma vez por pausa, nada é respondido depois; pausar e retomar gravam chave, registro e auditoria, são
  idempotentes e não registram pausa que o banco recusou; atendente vê o estado e não pausa nem retoma; sênior pausa e
  administrador retoma.
- `src/test/anne-pausa-geral-ana.test.ts` (5): pausada, nem "ok" à confirmação nem pergunta recebem resposta, sem
  chamar o modelo; aviso único na segunda mensagem; pausa durante a geração e no último instante; depois de retomar,
  a resposta volta.
- `src/test/anne-pausa-geral-envio.test.ts` (8): porta central barra a Anne (inclusive pausa durante as
  conferências e a confirmação 40 min antes), deixa sair pedidos da equipe e mensagem da equipe; pendências da
  consulta processual.
- `src/test/confirmacao-consulta.test.ts` (4 novos e 1 reescrito, depois da decisão): pausada, a confirmação não sai,
  vira aviso com texto pronto e auditoria; não se repete; não sai depois da retomada nem vira "perdida"; pausa antes do
  horário e retomada a tempo não mudam nada; pausa no instante do envio; cancelamento ainda registrado. A pausa só na
  conversa (modo Desligada) continua sem impedir a confirmação.
- `src/test/automacoes-criticas.test.ts` (2 novos): decisão pura com a pausa (cancelamento e espera vêm antes) e
  relatório do Fernando pulado na camada, sem chamada ao WhatsApp.
- `src/test/anne-controle.test.tsx` (7): cartão, faixa e cabeçalho; pausar sem confirmação e retomar só confirmando;
  sem permissão; carregando; falha de leitura.
- Primeira entrega: tipos, suíte completa (146 arquivos, 1934 testes, 32 deles novos) e build de produção sem erro.
- Segunda entrega (camada crítica): 7 testes novos e 4 ajustados à regra nova. Tipos sem erro nos arquivos desta
  entrega; build de produção sem erro; suíte completa com 1940 de 1941 testes passando. O único que falhou
  (`whatsapp-documentos.test.ts`) testa o recebimento de documentos pelo webhook, que outra sessão estava alterando
  na mesma pasta naquele momento (alterações ainda não gravadas em `whatsapp.ts` e nos arquivos do Drive, com erros de
  tipo próprios); nada desta entrega passa por esse caminho, e a suíte estava toda verde no commit da primeira entrega.
- Demonstração local depois da decisão: cartão ativo e pausado, faixa, mensagem ao pausar e janela de retomada com os
  textos novos; no celular (375×812) a faixa ficou com 179 px e o Atendimento continua sem rolagem dupla (página =
  altura da janela).
- Demonstração local (porta 8090) em 1366×768, 768×1024 e 375×812, ativa e pausada: pausar pelo cabeçalho, faixa em
  todas as telas, Atendimento sem rolagem dupla (área + faixa = altura da janela), confirmação e retomada. Corrigidos
  na conferência: a logo do cabeçalho do celular encolhia para 7 px com o botão novo; a duração mostrava "há 0 min"
  (agora "menos de 1 min"); o cartão dizia "Não foi possível ler o estado" enquanto ainda lia.

## Limitações

- Não publicado e não testado com o WhatsApp nem com o banco reais.
- Uma resposta que já estava dentro da chamada ao UltraMsg no instante do clique pode sair: a chave é relida logo
  antes da chamada, mas uma chamada em curso não tem como ser cancelada.
- Na tela de outra pessoa, o estado muda em até 30 s (ou ao voltar para a aba). O servidor para na hora.
- Retomar não responde quem escreveu durante a pausa; a equipe responde pelos avisos.
- Confirmação que caiu na pausa fica com a equipe: se ninguém confirmar à mão, o cliente não recebe confirmação.
- Cliente que recebeu a confirmação antes da pausa e responde durante ela não tem a presença registrada pela Anne; a
  resposta vira aviso para a equipe.
- Desligar a chave "Agente de IA" em Canal e Agente agora também para a confirmação e o relatório (é a mesma chave).

## Decisões pendentes da Dra.

1. Respondida em 07/12/2026 ("Sim, parar também"): a pausa para a confirmação 40 min antes e o relatório do Fernando
   (seção "Confirmação 40 min antes e relatório do Fernando").
2. Atendentes também podem pausar? Hoje só advogada sênior e administrador pausam e retomam.
3. Enviar um aviso automático ao cliente que escrever durante a pausa? Precisa de texto aprovado por ela; hoje nada é
   enviado.
4. Ao retomar, a Anne deve responder quem escreveu durante a pausa? Hoje não: fica com a equipe, com aviso.
