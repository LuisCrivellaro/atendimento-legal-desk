# Apagar o PDF enviado e escolher o nome do arquivo (11/12/2026)

Pedido da Dra.: "estou enviando pdf na conversa e nao consigo apagar os que eu envio, faca que de com que apagar e que
de para eu escolher o nome do arquivo antes de enviar ao cliente na conversa".

Status: testado localmente (19 testes novos, suíte completa, tipos e build) e na demonstração, no computador e no
celular. Enviado à `main` do GitHub em 11/12/2026 (publicação, a pedido da Dra.); não testado com o WhatsApp real.

## Por que o PDF não podia ser apagado

Havia três travas, todas no código (sem logs de produção daqui):

1. PDF guardado e ainda não enviado (balão com "Guardado (não enviado ao cliente)") não tinha menu nenhum. O menu só
   aparecia em mensagem da equipe que já tinha resultado do canal.
2. No PDF enviado, "Apagar para todos" exigia o id exato da mensagem no WhatsApp, que só chega pelo eco do celular
   (`message_create`). Quando o eco não gravava o id, a exclusão parava em "Não foi possível identificar com segurança
   a mensagem no WhatsApp".
3. O prazo de 2 dias contava da hora em que o arquivo foi guardado na conversa, e não da hora do envio ao cliente. Um
   PDF guardado e enviado dois dias depois já estava fora do prazo no momento do envio.

## O que mudou ao apagar

- PDF guardado e não enviado: o menu (seta no balão ou botão direito) tem "Apagar para mim". O arquivo sai da conversa
  para a conta atual e continua guardado no caso e em Documentos. "Apagar para todos" fica travado com o motivo
  "Arquivo ainda não enviado ao cliente: só aparece aqui."
- PDF enviado: sem o id do eco, o servidor lê o chat do contato (`chats/messages`, rota documentada do UltraMsg) e
  procura a mensagem enviada por nós, do mesmo tipo (documento ou imagem), entre 5 s antes da reserva do envio e
  2 min depois do recibo do UltraMsg. Quando o chat traz o nome do arquivo, ele precisa ser igual ao registrado; um id
  que já pertence a outra mensagem da conversa não conta. Só com uma candidata o pedido de exclusão sai. Com duas,
  nenhuma ou nome diferente, nada é apagado e o motivo aparece. Com o id do eco continua valendo o id exato.
- O prazo de 2 dias conta do envio ao cliente (`envioAnexo.enviadoEm`); mensagem sem esse registro continua contando
  da hora da mensagem.
- A confirmação diz o que acontece com o arquivo: no guardado, "O arquivo não foi enviado ao cliente. Ele sai da
  conversa só para esta conta e continua guardado em Documentos."; no "para todos", o aviso de sempre mais "O arquivo
  continua guardado em Documentos.". A prévia da confirmação mostra o nome do arquivo e a legenda.

Continua igual: "Apagar para todos" só para advogada sênior ou administrador, até 2 dias depois do envio, e o balão só
vira "🚫 Esta mensagem foi apagada" com a confirmação do UltraMsg (`messages/delete`). O arquivo guardado no caso, em
Documentos e no Drive nunca é apagado daqui (guarda profissional). O cliente pode ter baixado o PDF antes da exclusão.

## Nome do arquivo antes de enviar

- O diálogo "Enviar anexo ao cliente?" tem o campo "Nome do arquivo para o cliente", preenchido com o nome atual sem a
  extensão. A extensão aparece ao lado e não muda, porque o arquivo enviado é o mesmo. A prévia mostra o nome final.
- Regras (`src/lib/atendimento/nome-anexo.ts`, as mesmas na tela e no servidor): nome não vazio, sem quebra de linha,
  sem `\ / : * ? " < > |` e com até 120 caracteres. Espaços repetidos viram um só, e a extensão digitada no fim não se
  repete ("Contrato.pdf" + `.pdf` = "Contrato.pdf").
- Nome inválido trava "Enviar ao cliente" e o motivo aparece embaixo do campo (anunciado a leitores de tela). O servidor
  confere de novo antes de reservar o envio e recusa com "Nada foi enviado.".
- O campo só aparece em documento (PDF, Word, planilha etc.): o WhatsApp não mostra nome de foto.
- O cliente recebe o nome escolhido (campo `filename` do UltraMsg). Na conversa o balão passa a mostrar esse nome, o
  nome com que o arquivo foi guardado fica em `arquivoOriginal` e a linha do tempo registra os dois ("Anexo enviado ao
  cliente pelo WhatsApp: Procuração - Maria Souza.pdf (guardado como Procuração assinada.pdf)").
- O arquivo do caso, a lista de Documentos e o Drive mantêm o nome e o caminho de antes.
- Ao fechar, o diálogo mantém o conteúdo até terminar a animação (antes a prévia sumia enquanto fechava).

## Arquivos

- `src/lib/atendimento/nome-anexo.ts` (novo): regras do nome.
- `src/lib/atendimento/apagar-mensagem.ts`: `anexoGuardadoSemEnvio`, menu do anexo guardado e prazo a partir do envio.
- `src/lib/atendimento/apagar-mensagem.server.ts` e `apagar-mensagem.functions.ts`: localização do anexo pelo
  intervalo do envio, com os ids das outras mensagens da conversa.
- `src/lib/atendimento/envio.functions.ts` (`enviarAnexoCanal`): campo `nome`, validação e registro do nome enviado.
- `src/lib/mock-data.ts`: `arquivoOriginal` na mensagem.
- `src/components/office/atendimento-conversa.tsx`: campo do nome, textos da confirmação de apagar e diálogo estável ao
  fechar.

## Testes

- `src/test/anexo-nome-apagar.test.ts` (17): regras do nome; menu e prazo do anexo guardado e do enviado; localização
  no chat (id do eco, único documento no intervalo, dois documentos, nome diferente, id de outra mensagem, fora do
  intervalo, foto); envio com o nome escolhido, sem mudança, com nome inválido e de foto; apagar para todos com os ids
  das outras mensagens e apagar para mim do guardado.
- `src/test/anexo-apagar-tela.test.tsx` (2): menu do PDF guardado e do enviado na conversa.
- Demonstração (WhatsApp desligado, então o PDF fica só guardado): PDF arrastado para a conversa, nome com "/" (erro e
  botão travado), nome novo na prévia, menu com o motivo, "Apagar para mim" e a confirmação; computador (1366×860) e
  celular (375×812). Os dados da demonstração foram restaurados depois.

## O que conferir no WhatsApp real

- Enviar um PDF com outro nome e ver esse nome no celular do cliente.
- Apagar para todos um PDF enviado, com e sem o eco gravado, e ver "Mensagem apagada" no celular do cliente.
- Se a leitura `chats/messages` devolve `type: 'document'` e `filename` nos documentos enviados. A documentação do
  UltraMsg não descreve os campos; sem `type`, a busca pelo intervalo não acha o PDF e a exclusão para com o motivo,
  sem apagar nada.

## Decisões da Dra.

1. "Apagar para mim" num PDF guardado tira o balão só da conversa; o arquivo continua no caso e em Documentos. Se a
   Dra. quiser tirar também de Documentos, isso muda a regra de guarda e precisa da decisão dela.
2. O limite de 120 caracteres para o nome (o UltraMsg aceita até 255) pode mudar.
