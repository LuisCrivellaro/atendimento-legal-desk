# Arquivos recebidos: guardar, abrir e baixar (08/12/2026)

Pedido da Dra.: quando o cliente mandava um documento, a conversa mostrava "Arquivo não guardado (o armazenamento
recusou o arquivo). Peça ao cliente para reenviar ou mandar em PDF." Ela pediu que isso fosse corrigido, que qualquer
tipo de documento pudesse ser baixado e que desse para abrir o arquivo e ver dentro do sistema.

## Por que o armazenamento recusava

O webhook guardava o arquivo com o nome original no caminho (`dono/caso/id/Procuração assinada.pdf`). O armazenamento
do Supabase só aceita no caminho letras sem acento, números e alguns símbolos. Nome com acento, "nº", travessão ou
emoji era recusado. Foto sem nome passava (o sistema gerava `imagem_2026-…jpg`), documento com nome em português
falhava. O mesmo acontecia no envio pela equipe (`saveFile`, usado no clipe do Atendimento, em Documentos e em Produção)
e na transcrição ou no resumo da consulta ("Transcrição.txt").

Conclusão tirada do código e da regra de chave do armazenamento. Os logs de produção não estão acessíveis daqui, então
o motivo exato de cada falha antiga não foi conferido. Por isso a recusa agora fica registrada no log com a categoria
(veja "Conferir depois de publicar").

## Como ficou

- `src/lib/nome-arquivo.ts`: o caminho usa uma versão segura do nome (`Procuração assinada.pdf` vira
  `Procuracao_assinada.pdf`, extensão mantida). O nome original continua na mensagem, em Documentos e no Drive, e é o
  nome do arquivo baixado. Vale para o webhook, para o envio da equipe e para o registro da consulta.
- Qualquer formato é guardado (até 16 MB). Formato que o sistema não reconhece fica como arquivo genérico
  (`application/octet-stream`) e a equipe baixa. Programa de computador (Windows, Linux, Mac e scripts como .bat, .js,
  .apk) continua fora, por segurança, com o motivo na mensagem. PDF com bytes antes da assinatura passou a ser
  reconhecido.
- Recusa do armazenamento com motivo legível: nome, tipo de arquivo, tamanho ou outro. O log
  (`arquivo_recebido`, fase `nao_guardado`) leva só a categoria, o código e o tipo, nunca o nome do arquivo ou o
  telefone.
- Arquivo que não foi guardado mostra o nome original (quando o WhatsApp manda) e o botão "Tentar de novo". O servidor
  lê de novo a conversa do contato no WhatsApp (`/chats/messages`), acha a mensagem pelo id exato, baixa e guarda. Depois
  segue o caminho da chegada: cópia ao Drive e identificação por IA (PDF e imagem comum). Só o dono da conversa pode
  pedir. Programa e arquivo acima de 16 MB não têm o botão, porque outra tentativa não resolve.
- Na conversa, todo arquivo guardado tem o botão de baixar à vista, ao lado do cartão; na foto ele aparece ao passar o
  mouse e fica sempre visível no celular. O arquivo só é lido quando alguém abre ou baixa (antes, cada documento da
  conversa era baixado inteiro ao abrir a conversa).
- Clicar no cartão abre a prévia dentro do sistema:
  - PDF, fotos (JPG, PNG, WEBP, GIF, BMP), vídeo e áudio;
  - texto e CSV;
  - Word (.docx): o texto e as tabelas, sem a formatação original, com aviso;
  - Excel (.xlsx): os valores das planilhas, sem fórmulas nem formatação, com aviso;
  - os demais (.doc antigo, .xls, .zip, .rar, HEIC no Chrome) mostram que não há prévia no navegador e o botão Baixar.
  HTML e outros formatos que rodariam código nunca são exibidos. O PDF é sempre mostrado como PDF, mesmo quando foi
  guardado como arquivo genérico.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `src/lib/nome-arquivo.ts` | Nome seguro para o caminho, caminho do arquivo do caso, nome para mostrar |
| `src/lib/atendimento/arquivos-drive.ts` | `tipoParaGuardar`, `ehPrograma`, `extensaoParaGuardar`, PDF até 1024 bytes |
| `src/lib/atendimento/midia-recebida.server.ts` | Baixar e guardar (webhook e nova tentativa), motivo da recusa, busca no WhatsApp |
| `src/lib/atendimento/arquivo-recebido.functions.ts` | `guardarArquivoDeNovo` ("Tentar de novo") |
| `src/lib/atendimento/arquivo-conversa.ts` | Tipo de prévia, leitura de .docx e .xlsx, quando a nova tentativa vale |
| `src/components/office/arquivo-conversa.tsx` | Cartão do arquivo, botão Baixar, prévia, foto, "Tentar de novo" |
| `src/routes/api/public/atendimento/whatsapp.ts` | Usa o módulo novo; grava o nome original na falha |
| `src/lib/office-store.ts`, `src/lib/atendimento/registro-consulta.server.ts` | Caminho seguro no envio da equipe |

Sem dependência nova (a leitura de Word e Excel usa o `jszip` que já estava no projeto, carregado só quando a prévia
abre) e sem migração.

## Testes

- `src/test/arquivos-recebidos.test.ts`: nomes com acento, símbolo, emoji e japonês sempre geram caminho aceito pela
  regra de chave do armazenamento; formatos genéricos e programas; motivo da recusa; tipo de prévia; leitura de .docx e
  .xlsx; "Tentar de novo" (guarda com o nome original, WhatsApp sem o arquivo, nova recusa, conversa de outra conta).
- `src/test/whatsapp-documentos.test.ts`: webhook com "Procuração e declaração nº 2.pdf", com .rar e com recusa do
  armazenamento; programa recusado sem nova tentativa.
- `src/test/arquivo-conversa-tela.test.tsx`: Baixar com o nome original sem abrir a prévia, prévia de texto, formato sem
  prévia, "Tentar de novo" e ausência dele quando não resolve.
- Suíte completa: 2.047 de 2.048 testes passam. O que falha é `anne-controle.test.tsx` ("detalhe da pausa sem registro
  de quem pausou"), que compara com "hoje" usando a data de 07/12 fixa no teste e quebrou na virada para 08/12. Não tem
  relação com esta mudança. Tipos e build de produção ok.
- Demonstração local (dados fictícios): PDF, Word, Excel, CSV e .doc abertos e baixados em 1440×900; no celular
  (375×812) o botão de baixar tem 44 px e a tela não transborda.

## Situação

Enviado à `main` do GitHub em 08/12/2026 (publicação, a pedido da Dra.).

## Conferir depois de publicar

Nada foi testado com o WhatsApp nem com o armazenamento reais.

1. Pedir a um número de teste que mande um PDF com acento no nome ("Procuração.pdf") e um .docx: os dois devem chegar
   com "Guardado no MANAGER ADV", abrir na prévia e baixar com o nome original.
2. Nas mensagens antigas com "Arquivo não guardado", clicar em "Tentar de novo". Se aparecer "O WhatsApp não devolveu
   mais este arquivo", o UltraMsg não entrega mais o link daquela mensagem (a documentação dele não diz por quanto
   tempo o link vale nem confirma o campo `media` nessa leitura). Aí é pedir ao cliente para reenviar.
3. Se algum arquivo novo ainda falhar, o texto agora diz o motivo. "não aceita este tipo de arquivo" significa que o
   armazenamento (bucket `case-documents`, criado no Lovable e fora do repositório) tem uma lista de tipos permitidos:
   é preciso liberar os tipos no painel do armazenamento. "maior que o limite" significa limite de tamanho configurado
   lá. O log `arquivo_recebido` mostra a categoria.

## Limites

- Quem abre o arquivo continua sendo só o dono da conversa (regra de acesso do armazenamento, igual às fotos e aos
  áudios).
- A prévia de Word e Excel mostra o texto e os valores, não a página como foi diagramada. O botão Baixar abre o arquivo
  original no programa do computador ou do celular.
- Arquivos acima de 16 MB continuam fora (limite de mídia do WhatsApp usado desde 07/12).
