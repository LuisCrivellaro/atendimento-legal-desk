# Editar e apagar mensagens enviadas pela equipe (07/12/2026)

Pedido da equipe (Dra. Carolina): "Coloca agora a opção onde tem como editar a mensagem que eu mandei e tem como apagar
a mensagem também igual no WhatsApp."

Status: testado localmente (testes novos, suíte completa, tipos e build ok) e na demonstração local, **não publicado**,
não testado com o WhatsApp real.

## O que o UltraMsg permite

A documentação do UltraMsg (docs.ultramsg.com, conferida em 07/12/2026) lista `messages/delete` para apagar mensagem
enviada e nenhuma rota de edição. Os envios de mensagem que existem são texto, imagem, figurinha, documento, áudio,
voz, vídeo, contato, localização, vCard e reação. Por isso o MANAGER ADV não consegue editar uma mensagem no
WhatsApp do cliente do jeito que o celular edita (com a marca "Editada").

"Editar" faz uma correção às claras e explica isso na confirmação:

1. confere a mensagem original no chat do próprio contato (pelo UltraMsg). Se não achar com segurança, nada acontece;
2. envia o texto corrigido como mensagem nova, pelo mesmo caminho de qualquer resposta da equipe (contato liberado e
   vinculado, regras do canal, recibo do UltraMsg);
3. só depois pede ao WhatsApp para apagar a original para todos. A original só aparece como apagada se o UltraMsg
   confirmar.

O cliente vê "Mensagem apagada" no lugar da original e a correção logo depois. Ele pode já ter lido a primeira versão.

## Como fica na tela

- Passar o mouse sobre uma mensagem do escritório mostra a seta no canto do balão; o botão direito do mouse sobre o
  balão abre o mesmo menu. Com texto selecionado, o botão direito continua abrindo o menu do navegador (para copiar).
- Mensagens do cliente não têm menu. As da Anne continuam com "Apagar para mim" e "Apagar para todos". As da equipe
  ganham também "Editar" (só texto).
- Opção que não pode ser usada aparece apagada com o motivo logo abaixo (ex.: "O WhatsApp só permite editar até 15
  minutos depois do envio.", "Mensagem simulada: não saiu pelo WhatsApp.", "Só a advogada sênior ou o administrador.").
- "Editar" põe o texto no campo de resposta, com a faixa "Editando mensagem" e o texto original acima. O botão de enviar
  vira "Confirmar edição" (✓). Enter também confirma; Esc ou o X cancelam e devolvem o rascunho que estava no campo.
  Anexar e gravar voz ficam desligados durante a edição.
- Confirmar abre "Editar mensagem?" com o que acontece de fato, o texto original e o corrigido. O botão diz a ação:
  "Enviar correção e apagar a original".
- "Apagar para todos" pergunta "Apagar para todos?" antes; "Apagar para mim" pergunta "Apagar para mim?".
- A correção mostra "Corrigida" ao lado do horário; a original mostra "Mensagem apagada (corrigida abaixo)".

## Regras (servidor e tela usam as mesmas: `src/lib/atendimento/apagar-mensagem.ts`)

| Regra | Valor |
|---|---|
| Quem apaga para todos | advogada sênior ou administrador (regra que já valia para a Anne) |
| Quem edita | advogada sênior ou administrador (a edição apaga a original para todos) |
| Apagar para mim | qualquer pessoa da equipe; só esconde da própria conta, o texto continua guardado |
| Mensagens que podem ser apagadas para todos | do escritório, enviadas pelo WhatsApp com recibo (enviada, entregue ou lida); nunca simulada, em envio ou com falha |
| Prazo para apagar para todos | 2 dias depois do envio (a Central de Ajuda do WhatsApp fala em "cerca de 2 dias"); depois disso o provedor pode aceitar e o celular do cliente ignorar |
| Mensagens que podem ser editadas | texto da equipe (não da Anne, nem áudio, imagem ou documento) |
| Prazo para editar | 15 minutos depois do envio, o mesmo do WhatsApp |
| Conferência no WhatsApp | id exato do eco do WhatsApp ou do celular; sem ele, texto idêntico, enviado por nós, com até 60 s de diferença e uma única candidata; áudio e arquivo só pelo id exato |

Toda decisão é conferida de novo no servidor (`apagar-mensagem.functions.ts`): dono da conversa, perfil, prazo,
recibo, contato vinculado e WhatsApp ligado. A tela nunca escreve "apagada" ou "corrigida" sem a resposta do servidor.

## O que acontece em cada falha

| Situação | Resultado |
|---|---|
| Original não encontrada no WhatsApp, WhatsApp desligado, contato não vinculado, fora do prazo | Nada é enviado nem apagado; aviso com o motivo; a edição continua aberta |
| A correção não sai | A original continua; a correção fica na conversa como "Não enviada" com as opções de sempre |
| A correção sai, mas o UltraMsg não confirma a exclusão | A correção fica enviada, a original continua visível e o aviso diz que o cliente pode ver as duas; dá para tentar "Apagar para todos" na original |
| Exclusão sem confirmação do UltraMsg | Nada é marcado como apagado |

O texto original nunca é apagado do MANAGER ADV (fica guardado na conversa e na linha do tempo, para auditoria).
Cada ação vai ao registro de auditoria (`apagarMensagemEquipe`, `apagarMensagemAna`, `corrigirMensagemEquipe`).

## Arquivos

- `src/lib/atendimento/apagar-mensagem.ts`: regras puras (quem tem menu, prazos, motivos, texto corrigido, registro).
- `src/lib/atendimento/apagar-mensagem.server.ts`: `localizarNoWhatsApp` (conferência no chat do contato) e
  `revogarNoWhatsApp` (exclusão com confirmação).
- `src/lib/atendimento/apagar-mensagem.functions.ts`: `apagarMensagemAgente` (agora também mensagens da equipe) e
  `corrigirMensagemEquipe` (novo).
- `src/lib/atendimento/envio.functions.ts`: o corpo de `enviarMensagemEquipe` virou `enviarTextoEquipe`, usado também
  pela correção (mesmo comportamento de antes).
- `src/components/office/chat-messages.tsx`: menu da mensagem (seta e botão direito), motivo ao lado da opção travada.
- `src/routes/_authenticated/atendimento.tsx`: modo de edição no campo de resposta e as janelas de confirmação.
- `src/lib/mock-data.ts`: campos `correcaoDe` e `corrigidaPor`.
- Testes: `src/test/editar-apagar-mensagem-equipe.test.ts` (24 novos) e `src/test/apagar-mensagem.test.ts` (relógio
  fixo, por causa do prazo novo).

## Mudança em comportamento que já existia

"Apagar para todos" nas mensagens da Anne passou a respeitar o prazo de 2 dias. Antes não havia prazo, e o sistema podia
marcar como apagada uma mensagem antiga que o WhatsApp do cliente ignorou.

## Testes

- `node node_modules/vitest/vitest.mjs run`: 148 arquivos, 1987 testes, tudo verde.
- `node node_modules/typescript/bin/tsc --noEmit -p .`: sem erros.
- Build de produção (`node_modules/.vite-medir.config.ts`): ok.
- Demonstração local: menu pelo botão direito e pela seta, "Editar" com a faixa, Enter e Esc, a janela de confirmação, o
  motivo do prazo de 15 minutos, "Apagar para mim" e as recusas sem WhatsApp ("WhatsApp desligado: nada foi enviado
  nem apagado.", "Contato da conversa indisponível. Nada foi alterado."). Na conferência apareceu e foi corrigido: ao
  escolher "Editar", o menu devolvia o foco para a seta e o que se digitava ia para lá.

## A conferir com o WhatsApp real

1. Apagar para todos uma mensagem de texto enviada pelo MANAGER ADV há poucos minutos e ver "Mensagem apagada" no
   celular do cliente de teste.
2. Editar uma mensagem com menos de 15 minutos e conferir, no celular de teste, a correção e a original apagada.
3. Repetir com uma mensagem enviada pelo celular do escritório e com uma nota de voz (apagar).
4. A resposta exata do `messages/delete` não aparece na documentação; o sistema aceita `deleted` ou `success`
   verdadeiros (como já fazia). Se o UltraMsg responder de outro jeito, a tela vai dizer "não confirmou" e nada será
   marcado; anotar a resposta para ajustar.

## Decisões da equipe

1. Manter "Editar" como correção às claras (mensagem nova + original apagada), já que o UltraMsg não edita, ou tirar a
   opção e corrigir só pelo celular do escritório, que edita de verdade.
2. Se atendentes (não só a advogada sênior e o administrador) podem apagar para todos e editar as próprias mensagens.
3. Se a edição pode valer também para mensagens da Anne.
