# Arquivos do cliente que ficavam sem o original (14/12/2026)

Pedido: "arruma isso aqui, eu mexo muito com arquivos, preciso conseguir ver todos os arquivos enviados pelo cliente
e conseguir baixar também". A captura mostrava fotos do cliente (13:59) como "Pré-visualização indisponível" com a
marcação "[imagem recebido pelo WhatsApp]", sem prévia, sem Baixar e sem "Tentar de novo".

## O que acontecia

A chegada (webhook do WhatsApp) grava a mensagem primeiro e só depois baixa o arquivo, guarda no armazenamento do caso
e grava o caminho na mensagem. Se essa segunda gravação não acontece, a mensagem fica só com a marcação, sem arquivo e
sem motivo. Até hoje a tela só oferecia "Tentar de novo" quando havia um motivo de falha gravado, então essas fotos
ficavam sem saída.

Três jeitos de chegar nesse estado, todos vistos no código:

1. Várias fotos chegando juntas. Cada foto é uma chamada separada, e todas gravam a mesma conversa ao mesmo tempo. A
   gravação do caminho tinha cinco tentativas seguidas, sem pausa; esgotadas, a chamada terminava com erro antes de
   gravar o caminho ou o motivo. A repetição do aviso pelo UltraMsg não buscava o arquivo de novo.
2. Chamada cortada entre a primeira e a segunda gravação (download demorado, limite de tempo da plataforma).
3. Aviso do UltraMsg sem o link do arquivo (`media` vazio): nada era baixado e nada era escrito.

A captura (várias fotos no mesmo minuto) combina com o primeiro caso. Os registros de produção não estão acessíveis
daqui, então o motivo exato dessas fotos não foi conferido.

## Como ficou

- Na chegada, a mensagem de foto, documento ou vídeo já nasce com uma marca de busca automática
  (`dados.arquivosPendentes.proxima`, 2 minutos depois). Quando o arquivo é ligado à mensagem, a marca some.
- A gravação do caminho tem até três rodadas, com pausa sorteada entre elas (`gravarArquivoNaMensagem`). Se mesmo
  assim não gravar, a mensagem chega, a Anne segue normalmente e a marca fica para o monitor.
- Monitor de 5 minutos, etapa nova `arquivos-recebidos`: lê só as conversas com a marca vencida (filtro no banco, até
  5 por ciclo), lê uma vez o chat do contato no UltraMsg (`/chats/messages`, só leitura), acha cada mensagem pelo id
  exato, baixa, guarda e liga à mensagem. Depois copia ao Drive (se a pasta existir) e identifica PDF e foto comum,
  como na chegada. No máximo 3 buscas automáticas por arquivo, com 5 minutos entre elas, e só nas últimas 72 horas.
  Leitura do chat que falha (UltraMsg fora do ar) não gasta tentativa.
- Conversa aberta: a tela pede a mesma busca sozinha (`buscarArquivosConversa`), sem o limite de 72 horas, para
  alcançar também as fotos que ficaram assim antes desta correção. Uma vez a cada 5 minutos por conversa.
- Botão na conversa: todo arquivo do cliente sem original tem "Buscar no WhatsApp" (ou "Tentar de novo", quando há
  motivo de falha), sem limite de tentativas. Nos 2 primeiros minutos depois da chegada aparece "Guardando a foto…" e
  não há botão.
- O balão não mostra mais a marcação entre colchetes: "Foto ainda não guardada no MANAGER ADV" (foto), "Documento do
  cliente / Ainda não guardado no MANAGER ADV" (documento). Foto guardada que não abriu (rede, sessão) tem "Tentar de
  novo", que lê o arquivo outra vez.
- Mesmo conteúdo já guardado no caso (a chegada guardou e caiu antes de ligar à mensagem): a busca reaproveita esse
  original, sem criar outra cópia em Documentos.
- O registro em Documentos tolera várias fotos ao mesmo tempo: até 6 tentativas, com pausa sorteada depois de um
  conflito (antes eram 4 seguidas, e o arquivo podia ficar fora de Documentos sem aviso).

Nada é enviado ao cliente em nenhum desses caminhos. Áudio do cliente não mudou (tem caminho próprio).

## Arquivos

| Arquivo | O que faz |
|---|---|
| `src/lib/atendimento/arquivo-conversa.ts` | Regras puras: arquivo sem original, "chegando", quando buscar, marca do monitor, gravar o resultado |
| `src/lib/atendimento/arquivos-pendentes.server.ts` | Gravação com rodadas, busca de uma conversa, etapa do monitor |
| `src/lib/atendimento/midia-recebida.server.ts` | Leitura do chat separada (`lerMensagensDoChat`, `midiaDaMensagem`), reaproveitamento pelo conteúdo, Documentos com pausa |
| `src/lib/atendimento/arquivo-recebido.functions.ts` | Botão da equipe (também sem motivo gravado) e busca da conversa aberta |
| `src/routes/api/public/atendimento/whatsapp.ts` | Marca na chegada, aviso sem link, gravação com rodadas |
| `src/lib/atendimento/monitor-operacional.server.ts`, `monitor-estado.ts` | Etapa `arquivos-recebidos` e o rótulo no painel de Automações |
| `src/hooks/use-arquivos-sem-original.ts` | Busca ao abrir a conversa |
| `src/components/office/arquivo-conversa.tsx`, `chat-messages.tsx` | Balão sem a marcação, "Guardando…", "Buscar no WhatsApp", nova leitura da foto |
| `tools/demo-navegador/seed.json` | Duas fotos e um documento sem original na conversa fictícia da Juliana |

Sem dependência nova e sem migração (a marca fica em `casos.dados`).

## Testes

- `src/test/arquivos-cliente-busca.test.ts` (novo): regras de tempo e de tentativas, marca do monitor, gravação do
  resultado, busca de várias fotos com uma leitura do chat, mensagem que o WhatsApp não devolve, leitura que falha sem
  gastar tentativa, marca que sai da fila, etapa do monitor.
- `src/test/whatsapp-documentos.test.ts`: foto com marca que some ao guardar, aviso sem link, conflito resolvido na
  segunda rodada, gravação impossível sem travar a mensagem nem a Anne.
- `src/test/arquivos-recebidos.test.ts`: botão também sem motivo gravado; foto só com a marcação buscada e guardada;
  reaproveitamento do original já guardado.
- `src/test/arquivo-conversa-tela.test.tsx`: balão sem a marcação, "Buscar no WhatsApp", "Guardando a foto…",
  "Documento do cliente", nova leitura da foto que não abriu.
- Suíte completa: 3.000 testes passam. Tipos, lint dos arquivos alterados e build de produção ok.
- Demonstração (dados fictícios): conversa da Juliana em 1440×900 e 375×812 com toque; o botão chama o servidor (na
  demonstração não há WhatsApp, então aparece "Contato da conversa indisponível. Nada foi alterado."); no celular a
  tela não transborda e o botão tem 44 px.

## Situação

Testado localmente em 14/12/2026 e enviado à `main` do GitHub (publicação, a pedido da equipe). Não testado com o
WhatsApp, o UltraMsg nem o armazenamento reais.

## Conferir depois de publicar

1. Abrir a conversa da captura. As fotos devem aparecer sozinhas em alguns segundos. Se não aparecerem, clicar em
   "Buscar no WhatsApp" e ler o aviso: "O WhatsApp não devolveu mais este arquivo" quer dizer que o UltraMsg não traz
   mais aquela mensagem ou o link dela (a documentação não diz por quanto tempo vale); aí é pedir ao cliente para
   reenviar.
2. Pedir a um número de teste que mande 5 ou 6 fotos de uma vez: todas devem abrir e baixar. No painel de Automações,
   a etapa "Arquivos do cliente que a chegada não guardou" mostra quantas o monitor buscou.
3. Nos registros da plataforma, `arquivo_recebido` com `fase` `sem_link`, `resultado_nao_gravado`, `reaproveitado` e
   `busca` dizem qual dos três caminhos aconteceu de verdade.

## Limites

- Arquivo que chegou há mais de 72 horas só é buscado com a conversa aberta ou pelo botão.
- Se o UltraMsg não devolve mais a mensagem, nenhum caminho recupera o arquivo: só o cliente reenviando.
- A identificação por IA depois da busca depende do tempo que sobra na chamada; o que não couber fica para Documentos.
