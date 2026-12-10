# Áudio enviado pelo celular do escritório (10/12/2026)

## O pedido

Pedido da Dra. em 10/12/2026: "coloque que dê para eu escutar áudios que foram enviados pelo celular do escritório,
só consigo escutar dos clientes mas não os que eu mandei pelo celular".

Status: testado localmente (testes novos, suíte completa, tipos e build) e conferido na demonstração local; commit na
`main` local a pedido da Dra. ("por enquanto só commit"), **não enviado ao GitHub e não publicado**; não testado com o
WhatsApp real.

## Por que não tocava

O que a equipe manda direto pelo celular do escritório chega ao webhook como `message_create` com `fromMe` verdadeiro e
passa por `registrarRespostaManual` (`src/routes/api/public/atendimento/whatsapp.ts`). Essa função só registrava a
mensagem e pausava a Anne: gravava o texto "[arquivo enviado pelo celular do escritório]", sem o tipo da mensagem e sem
olhar o link `media`. O download do áudio existia só para `message_received` (cliente). A tela já tocava áudio de
qualquer lado, mas a mensagem do celular não tinha tipo nem arquivo, então aparecia como texto.

Conclusão tirada do código. Os logs de produção não estão acessíveis daqui.

## Como ficou

- Áudio mandado pelo celular (nota de voz `ptt` ou arquivo `audio`) entra na conversa como áudio, com a pausa da Anne
  de sempre, e logo depois o servidor guarda o original no armazenamento privado do caso (`case-documents`), no caminho
  `{dono}/{conversa}/{id}/audio-celular_{data}.{ext}`, montado por `src/lib/nome-arquivo.ts`. A duração é lida do
  próprio OGG.
- O link vem do próprio evento quando o UltraMsg manda `media`. A documentação dele não diz se o `message_create` traz
  esse link, então, sem ele, o servidor lê o chat do contato (`/chats/messages`, só leitura) e acha a mensagem pelo id
  exato, só entre as mensagens do escritório. Nada é enviado.
- A tela toca pelo mesmo player e pela mesma URL assinada de 5 minutos do áudio do cliente (`urlAudioConversa`): só
  quem lê a conversa, só arquivo da pasta daquela conversa.
- Embaixo do player não aparece mais a marcação "[arquivo enviado pelo celular do escritório]" (nem "[áudio]" dos
  áudios importados). O texto gravado continua o mesmo.
- Se não der para guardar, o motivo fica escrito na mensagem com "Tentar de novo". Arquivo acima de 16 MB ou que não é
  áudio não tem o botão, porque outra tentativa não resolve. O áudio que acabou de chegar fica sem o botão por 2
  minutos, enquanto o servidor ainda o guarda.
- Áudios antigos: as mensagens do celular gravadas antes desta mudança não têm o tipo, então não dá para saber quais eram
  áudio. Elas ganham "Buscar áudio no WhatsApp": o servidor lê a mensagem no chat do contato pelo id. Se for áudio, ele
  é guardado e passa a tocar. Se for foto, vídeo ou documento, nada é baixado, o tipo fica gravado (o botão some) e a
  equipe vê que a mensagem continua só no celular. Os áudios do escritório trazidos pela importação de histórico também
  ganham "Tentar de novo".
- Foto, vídeo e documento mandados pelo celular continuam como antes: só o registro na conversa e a pausa da Anne.

## O que não mudou

- A Anne: o áudio do escritório não conta como mensagem do cliente (`ultimaParaAnne` só pula áudio do cliente) e não
  gera o aviso "O cliente mandou um áudio". O modelo vê no histórico o mesmo texto de antes, sem arquivo. O envio pelo
  celular continua pausando a Anne na conversa.
- O relatório do Fernando: a mensagem do celular continua contando como resposta da equipe (mesmo texto gravado).
- O áudio não vai ao Drive (`mensagemVaiAoDrive` exclui áudio), nem a Documentos, nem à identificação por IA.
- O eco da nota de voz gravada pelo MANAGER ADV continua reconhecido como envio do sistema, sem novo download nem
  mensagem duplicada.
- Logs sem conteúdo, nome ou telefone: `audio_recebido` ganha `origem: "celular"`; a auditoria registra "Áudio enviado
  pelo celular do escritório guardado para ouvir no MANAGER ADV" ou "não pôde ser guardado".

## Arquivos

| Arquivo | O que faz |
|---|---|
| `src/lib/atendimento/audio.ts` | Regras puras: tipo de áudio do WhatsApp, quando a busca vale, texto do motivo, aplicação do resultado na mensagem, marcação escondida no player |
| `src/lib/atendimento/audio-recebido.server.ts` | `guardarAudio` com o motivo da falha e o caminho por `nome-arquivo.ts`; `guardarAudioRecebido` (cliente) igual |
| `src/lib/atendimento/midia-recebida.server.ts` | `mensagemNoWhatsApp`: mensagem do cliente ou do escritório pelo id exato (o "Tentar de novo" dos arquivos do cliente não mudou) |
| `src/lib/atendimento/audio-celular.server.ts` | Busca o link (evento ou chat), guarda e liga o áudio à mensagem |
| `src/lib/atendimento/audio-celular.functions.ts` | `guardarAudioEscritorioDeNovo` ("Tentar de novo" e "Buscar áudio no WhatsApp") |
| `src/routes/api/public/atendimento/whatsapp.ts` | Eco do celular com áudio: grava como áudio e guarda o arquivo |
| `src/components/office/chat-messages.tsx`, `arquivo-conversa.tsx`, `atendimento-conversa.tsx` | Botões na conversa, marcação escondida, horário fora do botão |
| `tools/demo-navegador/supabase-fake.ts` | Três mensagens do celular na conversa fictícia do Paulo |

Sem dependência nova e sem migração.

## Testes

- `src/test/atendimento-audio-celular.test.ts` (16): webhook com o link no evento (guardado no bucket privado, caminho da
  conversa, duração, Anne pausada, sem aviso de áudio do cliente, sem telefone nos registros); sem o link (leitura do
  chat só da mensagem do escritório com o id exato); WhatsApp sem o arquivo (motivo na mensagem); foto do celular como
  antes; eco da nota de voz do MANAGER ADV; Anne, modelo, relatório e Drive sem mudança; regras do botão; "Tentar de
  novo" no servidor (anexo antigo que era áudio, que era foto, mensagem do cliente com o mesmo id, leitura que falha,
  outra conta, já guardado); URL assinada.
- `src/test/atendimento-audio-celular-tela.test.tsx` (4): player sem a marcação, "Tentar de novo", "Buscar áudio no
  WhatsApp" e os casos sem botão.
- Demonstração local (conversa fictícia do Paulo): o áudio do celular toca (progresso e velocidade), o anexo antigo
  mostra "Buscar áudio no WhatsApp" e o áudio não guardado mostra o motivo com "Tentar de novo". Sem WhatsApp na
  demonstração, a busca responde que o contato não está disponível e nada muda. Em 375×812 a tela não transborda e o
  botão tem 44 px. A revisão achou o horário da mensagem por cima do botão, já corrigido.

## Conferir depois de publicar

1. Mandar uma nota de voz pelo celular do escritório para um número de teste: na conversa ela deve aparecer com o
   player e tocar. Se aparecer "Áudio não guardado", o motivo diz o que faltou; o log `audio_recebido` com
   `origem: "celular"` mostra a fase.
2. Clicar em "Buscar áudio no WhatsApp" num anexo antigo do celular que era áudio. Se vier "O WhatsApp não devolveu mais
   esta mensagem", o UltraMsg não devolve mais aquela mensagem na leitura do chat (a leitura traz as 300 últimas).
3. Conferir que a Anne continua pausada depois do envio pelo celular e que nenhum aviso "O cliente mandou um áudio"
   aparece.

## Limites

- A leitura do chat traz as 300 últimas mensagens da conversa; áudio mais antigo que isso não volta.
- A documentação do UltraMsg não confirma se a leitura do chat traz o link do arquivo das mensagens do escritório.
- Foto, vídeo e documento mandados pelo celular continuam só no celular (fora do pedido).
