# A Anne não responde áudio (07/12/2026)

## O pedido

Pedido da Dra. Carolina em 07/12/2026: "eu quero que você coloque agora no agente para ele não responder áudio. Quando o
cliente mandar um áudio, ele simplesmente não fala nada. E no caso, ele não pode falar, tipo, não respondo áudio por
aqui. Ele não deve falar nada para responder."

Status: testado localmente (33 testes novos, suíte completa, tipos e build) e enviado à `main` do GitHub em
07/12/2026 (publicação, a pedido da equipe, commit 2503538). Não testado com o WhatsApp real.

## Como estava

O webhook já guardava o áudio para a equipe sem chamar a Anne, `processarAna` saía antes quando a mensagem era áudio,
e os dois textos de instrução do modelo diziam que áudio fica sem resposta. Mesmo assim havia três brechas:

1. Texto e logo depois áudio deixavam o texto sem resposta. O webhook do texto espera o cliente parar de escrever e
   deixa a resposta para a mensagem mais nova. A mais nova era o áudio, que nunca chama a Anne. A recuperação do
   monitor de 5 min também pula a conversa cuja última mensagem é áudio. Se o áudio chegava enquanto a Anne preparava
   a resposta, o envio era barrado porque o texto já não era a última mensagem. Nos três casos ninguém era avisado.
2. O modelo via o áudio no histórico ("[audio recebido pelo WhatsApp]"). Num texto mandado depois do áudio, nada
   impedia uma resposta como "Não consigo ouvir áudios, pode escrever?".
3. O webhook repetido do áudio passava pelo agrupamento da Anne. Não saía resposta, porque `processarAna` parava
   antes, mas nada impedia a chamada.

Quanto à equipe: só o relatório e a fila do Fernando tratavam áudio de cliente ativo como pedido. O áudio de cliente
novo não gerava aviso nenhum; aparecia só por ser a última mensagem da conversa ("aguardando resposta"). Se a Anne
respondia a um texto mandado depois dele, o áudio deixava de ser a última mensagem e saía dessa contagem.

## O que mudou

- A Anne ignora o áudio do cliente quando decide se responde (`src/lib/atendimento/audio-anne.ts`,
  `ultimaParaAnne`). Nos pontos em que ela confere se a mensagem que vai responder ainda é a última, o áudio do cliente
  não entra na conta: agrupamento do turno, reivindicação e envio em `processarAna`, porta central de envio
  (`autorizaEnvioAna`), recuperação do monitor, retomada da pausa da IA, consulta processual e aviso do encaminhamento
  ao advogado. O texto que o cliente manda junto com o áudio, antes ou depois dele, é respondido como se o áudio não
  estivesse ali.
- O webhook repetido de um áudio termina antes da Anne, e o agrupamento devolve "audio" se for chamado para um.
- O modelo não recebe o áudio do cliente no histórico. As notas de voz da equipe continuam no histórico.
- Antes de sair, a resposta da Anne perde as frases sobre áudio ("recebi seu áudio",
  "não consigo ouvir", "mensagem de voz", "pode me mandar por escrito?"). O resto do texto fica como estava. Se não
  sobrar nada, ou só um cumprimento ("Olá, Maria!"), nada é enviado: a mensagem do cliente fica concluída, a conversa
  ganha o aviso "A resposta da Anne falava de áudio e não foi enviada. Responda o cliente pela conversa." e a auditoria
  registra `anneAudio`. Log `anne_mencao_audio_removida`, com a conversa e o número de frases.
- Os dois textos de instrução do modelo (`ana-prompt.txt` e `ana-restrictions.txt`) agora dizem que a Anne nunca fala
  de áudio: não diz que recebeu, que não ouve ou que não responde, e não pede para escrever. O prompt do motor antigo
  (`src/lib/ana-claude/prompt.ts`, hoje fora do caminho de produção) deixou de falar em "áudio mal transcrito".

## O que acontece com a conversa

- Nada sai para o cliente por causa de um áudio: nem resposta, nem a saudação do primeiro contato, nem horários, nem
  aviso de que a Anne não ouve áudio. O áudio continua sem iniciar o atendimento automático.
- A equipe continua com tudo o que já tinha: o player na conversa e o arquivo no armazenamento privado do caso
  (`case-documents`).
- A conversa ganha um aviso interno prioritário: "O cliente mandou um áudio às 14:05. A Anne não responde áudio: ouça e
  responda pela conversa." Ele aparece nos avisos do Atendimento e nas tarefas do Assessor, com o botão "Resolvido".
  Fica um aviso aberto por conversa: enquanto ele não for resolvido, os áudios seguintes não abrem outro.
- No Automático e no Híbrido o aviso sai. No Humano e no Bloqueado (também quando vêm do padrão do escritório) ele não
  sai, porque a Anne não fala nada nessas conversas e o áudio já fica por último, como "aguardando resposta". Se o
  webhook não conseguir ler o padrão do escritório, o aviso sai mesmo assim.
- Quando a Anne responde a um texto mandado logo antes do áudio, a resposta entra antes do áudio (o que já acontecia
  com qualquer mensagem que chega durante o envio). O áudio fica por último e a conversa continua "aguardando
  resposta".
- Cada áudio recebido gera o log `anne_audio_sem_resposta`, só com o id da conversa.

## O que não mudou

- A confirmação 40 min antes e o relatório do Fernando. O relatório e a fila do Fernando continuam contando áudio de
  cliente ativo como pedido ("Mensagem de áudio").
- Automações da secretaria no Híbrido (`revalidarEnvioAutomacao`): um áudio depois da resposta do cliente continua
  tratado como ambiguidade e passa para a equipe. É a camada das automações críticas e ficou como estava.
- O follow-up do vendedor (desligado por padrão) continua contando o áudio como resposta do cliente à oferta: quem
  respondeu por áudio não recebe o lembrete de 24 h.
- Pausa geral da Anne: o áudio continua fora do aviso da pausa e agora tem o aviso próprio.
- Nada muda para a equipe ouvir, gravar ou enviar áudio.

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `src/lib/atendimento/audio-anne.ts` | Novo: `ultimaParaAnne`, aviso de áudio, trava de frases sobre áudio |
| `src/lib/atendimento/avisos-equipe.ts` | Tipo de aviso `audio` |
| `src/lib/atendimento/turno-cliente.ts` | Agrupamento ignora o áudio do cliente; áudio nunca processa |
| `src/lib/atendimento/ana.server.ts` | Reivindicação e envio com `ultimaParaAnne`; trava final da resposta |
| `src/lib/atendimento/ana-execution.ts`, `envio.functions.ts` | Porta central de envio com `ultimaParaAnne` |
| `src/lib/atendimento/ana-recovery.server.ts`, `pausa-ia.ts` | Recuperação do monitor e retomada da pausa da IA |
| `src/lib/atendimento/consulta-processo.server.ts`, `consulta-processual/fluxo.server.ts`, `encaminhamento.server.ts` | Mesma regra nos envios da consulta processual e do encaminhamento |
| `src/lib/atendimento/ana-contexto.ts` | Histórico do modelo sem o áudio do cliente |
| `src/lib/atendimento/ana-prompt.txt`, `ana-restrictions.txt`, `src/lib/ana-claude/prompt.ts` | Regra de áudio nos textos do modelo |
| `src/routes/api/public/atendimento/whatsapp.ts` | Áudio repetido não chama a Anne; aviso na gravação do áudio; log |

## Testes

- `src/test/anne-audio-silencio.test.ts` (28 testes): a última mensagem que conta pula o áudio; texto e depois áudio
  continua na vez no agrupamento (também quando o áudio chega durante a espera); texto, áudio e texto viram um turno de
  dois textos; recuperação do monitor, tentativas esgotadas, retomada da pausa da IA e consulta processual pendente;
  porta de envio; histórico do modelo; aviso (um por vez, de novo depois de resolvido, Híbrido sim, Humano e Bloqueado
  não); frases sobre áudio que saem e as que ficam ("a Dra. vai ouvir você na consulta", "audiência", "o parecer sai por
  escrito"). De ponta a ponta: primeira mensagem só com áudio (nenhum modelo, agenda ou envio); Automático com áudio e
  depois texto (resposta sem citar o áudio, modelo sem o áudio); Automático com texto e depois áudio (resposta antes do
  áudio, conversa aguardando); modelo que fala de áudio (nada sai, aviso e auditoria); Híbrido (nada sai).
- `src/test/anne-audio-webhook.test.ts` (5 testes): primeiro contato só com áudio pelo webhook (sem Anne, sem envio,
  sem iniciar o atendimento, com aviso e log sem o número); webhook repetido; áudio e depois texto (a Anne só para o
  texto); padrão do escritório Humano (sem aviso); recuperação do monitor responde o texto antes do áudio e ignora a
  conversa só com áudio.
- Suíte completa em 07/12/2026: 150 arquivos e 2020 testes passando; tipos (`tsc --noEmit`) e build sem erro.

## O que conferir com o WhatsApp real

1. Nota de voz de um número de teste: nada chega ao celular; a conversa mostra o player e o aviso; aparece o log
   `anne_audio_sem_resposta`.
2. Texto e, logo depois, um áudio: a Anne responde ao texto sem citar o áudio, e o aviso fica na conversa.
3. Primeiro contato só com áudio: nenhuma saudação.

## Para a equipe decidir

- O aviso é prioritário e abre um por conversa. Se ficar demais no dia a dia, dá para tirar a prioridade ou criar o
  aviso só quando a Anne responde algo depois do áudio.
