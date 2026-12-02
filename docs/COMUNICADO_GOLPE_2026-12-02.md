# Comunicado de segurança: golpe pelo WhatsApp (02/12/2026)

## Pedido

Pessoas estão se passando pela Dra. Carolina Santos no WhatsApp. A equipe pediu que o WhatsApp oficial envie um
comunicado a todos os contatos, uma vez só, sem repetir para quem já recebeu.

## Texto

Fica em `TEXTO_COMUNICADO` (`src/lib/atendimento/comunicado/comunicado.ts`). É o texto enviado pela equipe, com uma
única adaptação: o negrito do WhatsApp usa um asterisco (`*texto*`). Com dois (`**texto**`), o cliente veria os
asteriscos.

## Como usar

Integrações → "Comunicado de segurança: golpe pelo WhatsApp" (advogada sênior ou admin).

1. **Montar lista de contatos.** O sistema lê, só para consulta, as conversas (`/chats`) e a agenda do celular
   (`/contacts`, só contatos salvos) do WhatsApp oficial. Nada é enviado nessa etapa. A lista pode ser montada de novo
   até o envio começar.
2. **Escolher quem recebe e o ritmo.**
   - Contatos só da agenda (nunca conversaram com o número): entram por padrão, como foi pedido. Têm mais chance de
     marcar a mensagem como spam.
   - Contatos bloqueados no Atendimento: ficam de fora por padrão.
   - Ritmo: 1 por minuto (recomendado) ou 2 por minuto.
3. **Enviar para N contatos.** Uma confirmação mostra o total. Depois disso o comunicado não pode ser iniciado de novo.
4. **Acompanhar.** Enviados, já tinham recebido, em conferência, não saíram, conferir no celular. Dá para pausar e
   retomar a qualquer momento.

## Regras do envio

- Quem envia é a camada operacional crítica (job de 1 minuto e monitor de 5 minutos), parte `comunicado`, em paralelo
  com confirmações e relatório para não atrasá-los.
- Só entre 8h e 20h de São Paulo, qualquer dia. Para se o WhatsApp estiver desligado no Manager ou desconectado no
  UltraMsg.
- No máximo 1 (ou 2) por minuto. Se o agendador atrasar, até 3 numa execução, nunca uma rajada.
- Ordem: conversas da mais recente para a mais antiga (quem fala com o escritório agora recebe antes), depois a
  agenda.
- Ficam de fora: grupos, canais, status, identificadores `@lid`, o próprio número e duplicados (mesmo telefone com e
  sem o 9).

## Por que não repete

1. **Histórico antes de enviar.** Antes de cada envio, o sistema lê as últimas 100 mensagens da conversa no UltraMsg.
   Se o comunicado já saiu deste número (pelo painel, pelo celular ou por outro envio), o contato fica como "já tinha
   recebido". O reconhecimento é pela frase "Identificamos pessoas se passando pela Dra. Carolina Santos", com
   qualquer formatação.
2. **Reserva por contato.** Antes de chamar o UltraMsg, o envio é gravado numa linha própria em `ana_monitoramento`
   (`comunicado-envio:golpe-2026-12:<DDD + 8 finais>`). A chave primária impede uma segunda reserva: mesmo que a
   campanha volte ao início por erro, quem já tem linha não recebe de novo.
3. **Falha sem resposta não é reenviada às cegas.** Se a chamada cai sem resposta (pode ter saído), o contato vai para
   conferência: lista de mensagens do UltraMsg (pela referência do envio) e histórico da conversa. Só volta a enviar se
   os dois confirmarem que não saiu. Sem como conferir depois de 5 tentativas, fica como "conferir no celular".
4. **Histórico ilegível não envia.** Se o histórico da conversa não puder ser lido 3 vezes, o contato não recebe (o
   envio poderia ser repetido) e aparece em "conferir no celular".
5. **Falha temporária** (WhatsApp ocupado/desconectado, HTTP 5xx/429): o contato volta para o fim da fila, a campanha
   espera 5 minutos, até 3 tentativas. Recusa definitiva (número inválido, HTTP 4xx): não repete.

## Anne e fila do Fernando

- Antes desta mudança, toda mensagem que saía do número oficial sem passar pelo Manager era tratada como "equipe
  respondeu pelo celular": a Anne era pausada naquela conversa. Agora o webhook reconhece o comunicado e grava na
  conversa como aviso automático do escritório (`automacaoKey: comunicado:golpe-2026-12`, autor "Comunicado do
  escritório"), sem pausar a Anne. Vale também para o comunicado enviado à mão pelo celular.
- Por ser automático, não conta como resposta da equipe na fila do Fernando nem como intervenção humana.
- Contato sem conversa no Manager: nada é aberto no envio. Se ele responder, entra pelo fluxo normal de entrada.
- Respostas ao comunicado seguem o fluxo normal da Anne e da fila do Fernando.

## Correção das conversas atingidas antes desta versão

Em 02/12/2026 o comunicado também foi enviado por outro caminho, pelo número oficial, com o sistema publicado
anterior. Cada envio voltou ao webhook como "equipe respondeu pelo celular": a Anne foi pausada na conversa e o
comunicado ficou gravado como resposta da equipe. Por ser um texto longo, ele contava como resposta efetiva e podia dar
como "respondida" uma pendência da fila do Fernando (comprovado em teste).

No mesmo painel, "Conversas pausadas por envios anteriores do comunicado":

- **Conferir conversas** (só leitura): procura no banco as conversas alteradas nos últimos 7 dias cujo histórico tem a
  frase do comunicado e mostra quantas têm o comunicado como resposta da equipe, em quantas a Anne volta e quantas têm
  mensagem do cliente depois do comunicado (para a equipe conferir no Atendimento).
- **Corrigir N conversas** (com confirmação; nenhuma mensagem é enviada):
  1. o comunicado passa para aviso automático do escritório em todas elas. Deixa de contar como resposta da equipe,
     e as pendências do Fernando voltam a aguardar;
  2. a Anne é retomada só quando a pausa veio apenas do comunicado: Anne pausada pelo eco do celular, sem bloqueio,
     falha nem modo definido pela equipe, sem mensagem da equipe depois do comunicado e sem mensagem da equipe sem
     data. Se a equipe ou uma importação já tinha pausado a conversa antes, a Anne só volta se depois disso ela
     tiver respondido ou o modo Automático tiver sido escolhido. Na dúvida, a conversa continua com a equipe.
- Pode rodar de novo: o que já foi corrigido não aparece mais.

Regra em `src/lib/atendimento/comunicado/correcao-pausa.ts` (pura), testes em
`src/test/comunicado-correcao-pausa.test.ts`. Conferido na demonstração local com conversas simuladas: retoma quando
só a Anne e o cliente tinham falado; mantém com a equipe quando a equipe tinha escrito antes.

Melhor momento para rodar: depois de publicar esta versão e de parar o outro envio, para nenhuma conversa ser
pausada de novo depois da correção.

## Privacidade

O estado da campanha guarda os números (só no servidor, tabela restrita ao service role). O painel recebe apenas
contagens e, nos erros, os 4 últimos dígitos.

## Arquivos

- `src/lib/atendimento/comunicado/comunicado.ts`: texto, reconhecimento, lista, janela, ritmo, avanço da campanha
  (puro).
- `src/lib/atendimento/comunicado/comunicado.server.ts`: reserva, envio e conferência por contato.
- `src/lib/atendimento/comunicado/comunicado.functions.ts`: montar lista, iniciar, pausar/retomar, ler (sênior/admin).
- `src/lib/atendimento/canais/ultramsg.ts`: `enviarTextoComunicado`, `lerHistoricoChatUltramsg`,
  `lerChatsEContatosUltramsg`.
- `src/lib/atendimento/operacional/camada.server.ts`: parte `comunicado`.
- `src/routes/api/public/atendimento/whatsapp.ts`: eco do comunicado sem pausar a Anne.
- `src/components/office/comunicado-seguranca.tsx`: painel em Integrações.
- `src/lib/atendimento/comunicado/correcao-pausa.ts`: correção das conversas atingidas antes desta versão.
- Testes: `src/test/comunicado-golpe.test.ts` (21), `src/test/comunicado-correcao-pausa.test.ts` (10) e
  `src/test/whatsapp-entrada.test.ts` (2 novos).

## Situação

Testado localmente (suíte completa verde, tipos ok, painel conferido na demonstração em 1366×768 e 390×844).
**Não publicado** e não testado contra o UltraMsg real. Para usar: push, publicar no Lovable, conferir que o job de
1 minuto das automações críticas está ativo e então montar a lista no painel.

Não verificado contra o UltraMsg real:
- o formato da resposta de `/chats/messages` para um contato sem conversa (tratado como "sem conversa" só para
  contatos da agenda);
- o campo de data das conversas em `/chats` (sem ele, vale a ordem do provedor).
