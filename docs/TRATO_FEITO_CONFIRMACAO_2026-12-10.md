# Trato feito pergunta antes de enviar (10/12/2026)

## Pedido

A Dra., em 10/12/2026: "ao clicar trato feito, eu nao quero que ele envie direto a mensagem pedindo documentos base, eu
quero que ele pergunta antes, e eu aprovando ele pode mandar. Apenas isso!"

## Como era

Um clique em "Trato feito" fazia tudo de uma vez: criava ou conferia a pasta do cliente no Google Drive, enviava ao
cliente a mensagem oficial 05 (pedido dos documentos base), punha os documentos base no checklist, mudava a etapa e
gravava o Trato feito na linha do tempo.

## Como ficou

- O clique só abre a janela "Enviar a mensagem do Trato feito?", com o texto exato que vai ao cliente (mensagem oficial
  05 já com o primeiro nome do cadastro). Nada é criado, gravado nem enviado nesse momento.
- "Enviar e registrar" faz o mesmo de antes, na mesma ordem.
- "Voltar", Esc ou fechar a janela não registram nem enviam nada. O botão continua disponível para quando a Dra. quiser.
- Se o nome do cadastro ou a biblioteca mudarem entre a prévia e a aprovação, nada sai e aparece o aviso para abrir de
  novo: só vai ao cliente o texto que foi aprovado.
- Sem o nome no cadastro, o aviso de antes aparece logo no clique, sem abrir a janela.
- Com o WhatsApp desligado, a janela avisa que o Trato feito é registrado, mas a mensagem não chega ao cliente.

## O que não mudou

A mensagem oficial 05, a conferência dela no servidor (a Anne segue acusando os documentos), a pasta pendente quando o
Drive não responde, a conferência do CPF no ProJuris e o contrato pendente. A Anne não envia essa mensagem sozinha.

## Arquivos

- `src/components/office/confirmar-trato-feito.tsx` (janela nova)
- `src/components/office/atendimento-conversa.tsx` (o botão abre a janela; o envio só depois da aprovação)
- `src/test/confirmar-trato-feito-tela.test.tsx` (5 testes)

## Testes

- Testes novos, suíte completa e tipos.
- Na demonstração (conversa do Paulo): o clique abriu a janela com a mensagem; "Voltar" não registrou nem enviou nada;
  "Enviar e registrar" registrou o Trato feito e a mensagem apareceu na conversa (envio simulado, sem WhatsApp).

Status em 10/12/2026: testado localmente (suíte completa, tipos e build) e na demonstração; commit na `main` local a
pedido da Dra. ("Sim, só commit"), **não enviado ao GitHub e não publicado**; não testado com o WhatsApp real.
