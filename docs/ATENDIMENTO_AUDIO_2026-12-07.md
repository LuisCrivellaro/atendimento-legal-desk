# Mensagens de voz no Atendimento (07/12/2026)

## O pedido

Pedido da equipe em 07/12/2026: ouvir no MANAGER ADV os áudios que os clientes mandam e gravar áudio pela própria
tela, sem precisar do celular do escritório.

O webhook já guardava o áudio recebido, mas a tela mostrava um botão de tocar com ondas ilustrativas. O clique baixava
o arquivo inteiro com o login de quem estava na tela e trocava o desenho pelo player padrão do navegador. Não havia
como gravar nem enviar áudio.

Status: testado localmente (testes novos, suíte completa, tipos e build) e conferido na demonstração local,
**não publicado**, não testado com o WhatsApp real.

## Ouvir o áudio do cliente

- O webhook do UltraMsg (tipos `audio` e `ptt`) baixa o arquivo assim que a mensagem chega, porque o link do provedor
  pode expirar. Aceita só link HTTPS, para em 16 MB (o limite do UltraMsg) e tenta mais uma vez quando a falha é
  passageira (rede, 5xx, 429). O tipo sai do conteúdo do arquivo (OGG, WebM, AMR, WAV, MP4/M4A, MP3, AAC); antes valia
  o tipo informado pelo provedor. A duração é lida do próprio OGG.
- O arquivo vai para `case-documents/{dono}/{caso}/{id}/audio_{data}.{ext}`, o armazenamento privado dos arquivos do
  caso.
- Se o download falhar, a mensagem entra na conversa sem arquivo, o player mostra "Áudio não guardado" e a auditoria
  registra "Áudio WhatsApp não pôde ser baixado". O áudio continua no celular do escritório.
- A Anne fica como estava: áudio não abre atendimento, não chega ao modelo e não é transcrito (`processarAna` sai
  antes). A importação de histórico do WhatsApp continua sem baixar mídia.
- O player tem tocar e pausar, barra de progresso (clique, arraste ou setas do teclado), tempo e velocidade 1×, 1,5× e
  2×. Usa as cores dos tokens do projeto, mostra o foco do teclado e para as animações com "reduzir movimento".
- A tela só pede o endereço do áudio quando a pessoa clica em tocar (`urlAudioConversa`). O servidor lê a conversa com
  o login de quem pediu (a mesma regra que decide quem vê a conversa), confere que o arquivo está na pasta daquela
  conversa e devolve uma URL assinada de 5 minutos, também gerada com o login da pessoa. Se a URL vencer no meio da
  escuta, a tela pede outra uma vez e continua do mesmo ponto.
- Os áudios que o webhook já tinha guardado tocam no player novo. Os sem arquivo continuam como "Áudio não guardado".

## Gravar e enviar áudio

- O botão de microfone fica no campo de resposta, ao lado de enviar. Na conversa estreita (tablet e celular) ele vai
  para a linha das ferramentas, e o campo de texto continua na linha de baixo, como já era.
- Na primeira vez o navegador pede permissão ao microfone. Durante a gravação aparecem o tempo, o nível real do
  microfone e o limite de 10 minutos; nesse limite a gravação para sozinha. Parar abre a prévia, onde dá para ouvir,
  regravar ou descartar. Gravação com menos de 1 segundo é descartada como clique sem querer.
- "Enviar áudio" pede confirmação com a duração e o nome do cliente e avisa que a Anne fica pausada na conversa, como
  em qualquer envio da equipe. Com o WhatsApp desligado, a confirmação diz que o áudio fica registrado como simulado e
  nada sai do sistema.
- O UltraMsg só aceita nota de voz em Opus. O Firefox grava OGG/Opus direto. O Chrome e o Edge gravam WebM/Opus, e a
  tela passa os mesmos pacotes de som para um arquivo OGG, sem recodificar (`ogg-opus.ts`, sem biblioteca nova). O
  Safari sem Opus não grava: o botão explica e sugere Chrome, Edge ou Firefox.
- No envio, a tela guarda o OGG na pasta privada do caso (`{dono}/{caso}/{id}/audio-equipe_{data}.ogg`, com o login da
  pessoa) e chama `enviarAudioEquipe`. O servidor:
  1. lê a conversa com o login da pessoa e confere que o arquivo é desta conversa;
  2. baixa o arquivo e confere que é OGG/Opus válido, entre 1 segundo e 10 minutos;
  3. reserva a mensagem com o id criado na tela, o que pausa a Anne (modo humano), como no envio de texto;
  4. envia pela mesma porta central do texto (`enviarComRegras`), que confere contato liberado e vinculado, número
     atendido pelo escritório, credenciais e canal ativo; no UltraMsg, chama `/messages/voice` com uma URL assinada de
     10 minutos;
  5. marca "enviada" só com a resposta do UltraMsg (`sent` e id). Recusa certa vira "Não enviada", com nova
     tentativa. Falha de rede vira envio incerto, e o reenvio só sai depois de a pessoa confirmar que conferiu a
     conversa (mesma regra do texto).
- O WhatsApp devolve a nota de voz enviada pelo sistema como `message_create`. A reserva marca a mensagem como envio do
  sistema (`envioAnexo.reservadoEm`), então esse eco não vira uma segunda mensagem nem conta como resposta feita no
  celular.
- No envio da equipe, o modo de teste bloqueia o áudio como bloqueia o texto: contato aguardando liberação ou bloqueado
  não recebe nada, e a auditoria registra `enviarAudio` bloqueado. O `secretaria.testeAutomacoes` continua valendo só
  para as automações.
- O áudio não passa pela fila de textos (`fila-envio`). Um áudio enviado logo depois de um texto que ainda está na fila
  pode chegar antes dele.

## Dados do cliente e logs

O áudio fica só no armazenamento privado do caso. Os logs novos não levam conteúdo, número nem nome:
`audio_recebido` (fase e motivo da falha), `envio_audio_equipe` (canal, segundos e tempo) e
`envio_audio_equipe_falhou`. A auditoria registra "Áudio WhatsApp guardado para a equipe ouvir" e
"whatsapp · mensagem de voz de N s". A auditoria que já existia para toda mensagem recebida
("WhatsApp ← ••••0306 · audio", só os 4 últimos dígitos) ficou como estava.

## Banco e armazenamento

Nenhuma migração. O bucket `case-documents` já guardava os documentos e os áudios do caso, com as políticas de
armazenamento de `drizzle/migrations/0001` (a primeira pasta do caminho é o id de quem grava ou lê). A criação do
bucket não está no repositório (fica no Lovable): **confira no Supabase que ele continua privado** (Public desligado).

Na mensagem, o único campo novo é `duracaoSeg`, dentro do JSON da conversa (`casos.dados`); `tipo: 'audio'`, `path` e
`arquivo` já existiam.

O canal Telegram está aposentado (a rota responde 410), então só o WhatsApp tem áudio. Se o Telegram voltar, o áudio
dele precisa de trabalho próprio.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `src/lib/atendimento/ogg-opus.ts` | Leitura e montagem de OGG/Opus, passagem de WebM para OGG, tipo do arquivo pelo conteúdo |
| `src/lib/atendimento/audio.ts` | Regras puras: bucket, validade das URLs, limites, caminho da conversa, rótulos |
| `src/lib/atendimento/audio-recebido.server.ts` | Download do áudio do webhook e gravação no armazenamento privado |
| `src/lib/atendimento/audio.functions.ts` | `urlAudioConversa`: URL assinada curta para quem pode ver a conversa |
| `src/lib/atendimento/envio.functions.ts` | `enviarAudioEquipe` e a mídia de voz em `enviarComRegras` |
| `src/lib/atendimento/envio-equipe.ts` | Reserva e falha do envio com a mídia de voz |
| `src/lib/atendimento/canais/ultramsg.ts` | `enviarVozUltramsg` (`/messages/voice`) |
| `src/routes/api/public/atendimento/whatsapp.ts` | Webhook: usa `guardarAudioRecebido` |
| `src/components/office/audio-player.tsx` | Player das mensagens de voz |
| `src/components/office/gravador-audio.tsx` | Gravação, prévia e confirmação |
| `src/components/office/chat-messages.tsx`, `src/routes/_authenticated/atendimento.tsx`, `src/styles.css` | Player na conversa, gravador no compositor, estilos da barra e da gravação |
| `src/lib/mock-data.ts` | Campo `duracaoSeg` da mensagem |
| `tools/demo-navegador/supabase-fake.ts` | Dois áudios fictícios na demonstração e URL "assinada" local |

## Testes

- `src/test/atendimento-audio-formato.test.ts` (13 testes): passagem de WebM para OGG com pacotes, CRC, duração e
  marcações de início e fim; os quatro tipos de lacing; cabeçalho Opus montado sem CodecPrivate; recusas; leitura do
  OGG (CRC, arquivo truncado, sem Opus); tipo pelo conteúdo; caminho da conversa; rótulos e formato de gravação.
- `src/test/atendimento-audio-servidor.test.ts` (12 testes): webhook com nota de voz guardada no bucket privado, sem
  chamar a Anne e sem o número nos logs; download que falha; nova tentativa; URL assinada só para quem lê a conversa e
  só para arquivo da conversa; envio com recibo só depois do UltraMsg, Anne pausada, eco reconhecido e sem reenvio
  repetido; recusa do UltraMsg; falha de rede incerta, com reenvio só depois de conferir; contato bloqueado e contato
  em teste recusados sem chamar o UltraMsg; WhatsApp desligado vira simulado; arquivo de outra conversa, arquivo que
  não é OGG ou curto demais não reservam nada.
- Suíte completa: 141 arquivos e 1885 testes verdes; tipos ok; build ok; lint sem erro nos arquivos novos.
- Demonstração local (porta 8090): o áudio fictício do Paulo toca com progresso e velocidade, e a conversa da Helena
  tem uma nota de voz da equipe. Com microfone simulado, a gravação, a prévia do OGG convertido (o Chrome decodificou
  2,46 s num teste de 2,5 s) e o envio simulado funcionaram, com o arquivo guardado. Telas conferidas em 1440×900,
  1024×768 e 375×812.

A revisão na demonstração achou um defeito deste trabalho, já corrigido: o invólucro que esconde as ferramentas
durante a gravação tirava o campo de texto da regra de conversa estreita (`@container chat`), e em 1024 px o campo
ficava com 62 px. Agora a regra também vale dentro do invólucro.

## O que falta testar com o WhatsApp real

1. Um áudio real de cliente (nota de voz e arquivo de áudio) aparece com player e toca. Se aparecer "Áudio não
   guardado", ver o log `audio_recebido` e conferir no UltraMsg se o webhook manda a mídia (opção de baixar mídia
   recebida, nas configurações da instância).
2. Uma nota de voz enviada pela tela chega ao celular do cliente como mensagem de voz (com a onda), não como arquivo,
   e toca no Android e no iPhone. Para isso o UltraMsg precisa conseguir baixar a URL assinada do Supabase.
3. O eco do envio não duplica a mensagem, e os tiques passam para entregue e lida.
4. O Chrome pede o microfone no domínio de produção, e a gravação funciona no computador do escritório (fone com
   microfone ou microfone embutido).
5. Um áudio longo (perto de 10 minutos) sai sem estourar o tempo do servidor.
6. Edge e Firefox, além do Chrome.

## Decisões da equipe

- Limite de 10 minutos por gravação (o UltraMsg aceita até 16 MB; 10 minutos em Opus dão cerca de 2,4 MB).
- Velocidades 1×, 1,5× e 2× no player.
