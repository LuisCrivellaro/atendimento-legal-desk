# Arquivos do caso no Google Drive (07/12/2026)

Pedido da equipe: deixar pronto o envio dos arquivos para o Drive e publicar no mesmo dia.

## O que estava errado

Conferido no Drive real em 28/11 e de novo hoje: desde 09/11 só os 3 PDFs assinados do Sergio chegaram à pasta
"Manager ADV – CS Lawyers". Nenhum arquivo novo, nenhuma pasta nova desde 28/11. No código:

1. A pasta gravada no caso nunca era conferida. Em 19/11 duas fotos foram para "1- Start" dentro de pastas de cliente
   que estavam na lixeira (Teste WhatsApp, Luis 2), e ninguém viu.
2. Arquivo recebido antes do Trato feito ficava só no MANAGER ADV. Quando a pasta era criada, nada copiava os
   anteriores.
3. Falha na cópia era engolida (`catch {}` no webhook): sem aviso na mensagem e sem nova tentativa.
4. Só PDF, JPG, PNG e WEBP de até 10 MB eram guardados. DOCX, HEIC, vídeo ou arquivo maior sumiam sem aviso.
5. O anexo dizia "Salvo na pasta Start" mesmo quando nada tinha ido ao Drive.

## Como ficou

- `src/lib/atendimento/arquivos-drive.ts` (regras puras) e `arquivos-drive.server.ts` (cópia). Todo caminho passa por
  `sincronizarArquivosDrive`: confere a pasta, copia para "1- Start" o que ainda não tem cópia confirmada e grava o
  resultado numa escrita com CAS.
- Pasta conferida antes de cada cópia (`pastaUtilizavel`): 404 ou lixeira = pasta inútil. Outra falha do Drive nunca
  cria pasta nova (evita duplicadas). Arquivo novo, Trato feito, contrato assinado e o botão da equipe criam pasta
  nova; a conferência automática de casos antigos não (pasta apagada pode ter sido limpeza de teste) e só marca
  "A pasta do Drive está na lixeira" na ficha.
- Nada duplica: o original leva a marca `origemSha256`; cópias antigas sem marca são reconhecidas pelo MD5 que o
  próprio Drive calcula. Nome de arquivo nunca decide.
- Trato feito e contrato assinado: a pasta sempre passa pelo servidor (`criarPastaDrive`), que já copia o que chegou
  antes, incluindo transcrição e resumo da consulta. O que não couber em 8 s o monitor termina.
- Falha fica escrita no anexo ("Cópia ao Google Drive pendente; nova tentativa automática em alguns minutos."). O
  monitor de 5 min (etapa `arquivos-drive`, até ~9 s por ciclo) tenta de novo a cada 10 min, até 3 vezes por arquivo;
  depois vira aviso para a equipe com o nome do arquivo. O botão "Copiar agora" na ficha tenta também esses.
- O monitor confere, poucos por ciclo, todos os casos com pasta que nunca foram conferidos. Assim os casos antigos
  entram sozinhos depois da publicação, sem rodar nada à mão.
- Formatos guardados (até 16 MB, tipo conferido pelos bytes): PDF, JPG, PNG, WEBP, GIF, HEIC/HEIF, DOC/DOCX, XLS/XLSX,
  PPT/PPTX, ODT/ODS, RTF, TXT, CSV, ZIP, MP4/MOV/3GP/WEBM. Executável e formato fora da lista não são guardados, e a
  mensagem diz o motivo para a equipe pedir de novo. A identificação por IA continua só para PDF e imagem comum de até
  10 MB.
- Áudio continua fora do Drive (regra de 07/12, só para a equipe ouvir). Figurinha do WhatsApp fica na conversa, fora
  do Drive e da análise.
- Anexo mostra "Na pasta Start do Drive" só com o link da cópia; antes disso, "Guardado no MANAGER ADV".

## Testes

`src/test/arquivos-drive.test.ts` (tipos, pendentes, pasta recriada, falha e aviso, servidor com Drive e banco em
memória, filtro do monitor), `src/test/google-drive.test.ts` (lixeira, MD5, marca de conteúdo) e
`src/test/whatsapp-documentos.test.ts` (formato recusado com motivo). Suíte completa, tipos e build de produção ok.

## Não testado aqui

Nada foi rodado contra o Drive real nem o WhatsApp real (não há acesso daqui às credenciais do servidor). Depois da
publicação, conferir:

1. Mandar uma foto e um PDF de um número de teste para um caso com Trato feito: os dois em "1- Start", com "Ver no
   Google Drive" no anexo.
2. Mandar um arquivo antes do Trato feito e depois apertar Trato feito: o arquivo aparece em Start.
3. "Monitor das automações" (Atendimento → Automações): etapa "Arquivos do caso copiados ao Google Drive" sem falha.
4. Pasta da Teste WhatsApp e da Luis 2: a ficha deve mostrar "A pasta do Drive está na lixeira". Decidir se recria
   (botão) ou deixa assim.

## Limite conhecido

O envio ao Drive usa o upload em uma parte (`uploadType=multipart`), o mesmo que já funcionava. Para arquivo perto de
16 MB o Google recomenda o upload em partes; se o Drive recusar um arquivo grande, ele fica com aviso para cópia manual
depois de 3 tentativas.
