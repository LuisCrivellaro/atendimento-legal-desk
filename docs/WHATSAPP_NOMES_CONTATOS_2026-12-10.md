# Nomes dos contatos do WhatsApp (10/12/2026)

## O pedido

A equipe viu nomes diferentes para o mesmo cliente no WhatsApp do escritório (CS Advocacia), no UltraMsg e no
MANAGER ADV. A regra pedida, que vale para cliente ativo, cliente novo, lead e número desconhecido:

- contato salvo no WhatsApp do escritório: aparece o nome salvo pela equipe, exatamente como está (maiúsculas,
  acentos, sobrenomes, códigos e anotações, como "439 – Tinia Regina" ou "Carlos – Trabalhista");
- contato não salvo: aparece só o número, no formato do país;
- o nome de perfil do WhatsApp (pushname) nunca decide o nome mostrado. Pode ficar guardado como referência;
- falha passageira da leitura não é contato "não salvo": nenhum nome válido é apagado por causa de uma falha.

Exemplos obrigatórios, todos cobertos por teste:

| Salvo no WhatsApp do escritório | Perfil do WhatsApp | Aparece no MANAGER ADV |
| --- | --- | --- |
| Maria Silva | Mari ❤️ | Maria Silva |
| Carlos – Trabalhista | Carlinhos | Carlos – Trabalhista |
| Daiane – Cliente | Dai | Daiane – Cliente |
| 439 – Tinia Regina | Tinia | 439 – Tinia Regina |
| (não salvo) | Princesinha 💕 | +55 11 99999-0005 |
| (não salvo) | João | +55 11 99999-0005 |
| (não salvo) | Família abençoada | +55 11 99999-0005 |
| (não salvo) | (sem nome) | +55 11 99999-0005 |

## Causa raiz

1. **O perfil decidia o nome.** O resolvedor antigo (`nomeContatoExibido`) seguia agenda → ProJuris → nome informado →
   perfil → nome do caso → telefone. Sem nome salvo, aparecia o perfil. E o nome do caso também era o perfil: o webhook
   gravava o pushname como `casos.nome` quando a conversa nascia (até 09/11/2026) e a importação de conversas gravava o
   `chat.name` do UltraMsg. Mesmo com o perfil fora da ordem, ele voltava pelo nome do caso.
2. **Nem toda tela usava o resolvedor.** Só a lista, o cabeçalho, a ficha e o gravador de áudio usavam. Usavam o nome
   cru do caso: o avatar dos balões, as respostas prontas, os textos das ações rápidas, a mensagem de contrato assinado,
   o relatório do Fernando, o relatório diário, o título da consulta na agenda, o painel do atendimento, as listas do
   monitor e das automações críticas, a fila do advogado, a lista e a escolha de conversa em Canal e Agente e os avisos
   "Nova mensagem de …" e "Retorno pendente: …".
3. **Nome informado e rótulo do ProJuris passavam na frente.** Na lista, o nome que o cliente digitou e o rótulo do
   ProJuris (só para sênior/admin) ganhavam do número quando o contato não estava salvo; a mesma conversa aparecia com
   nomes diferentes conforme quem olhava.
4. **Contato apagado nunca saía.** A sincronização só somava (`mesclarNomesAgenda`): nome salvo uma vez ficava para
   sempre, mesmo depois de o contato ser apagado do WhatsApp do escritório.
5. **Conversa nova esperava até 15 min** para aparecer com o nome salvo, e a leitura rodava com a sobra de tempo do
   monitor (cerca de 3 s), quase sempre cortada.
6. **Número estrangeiro virava brasileiro.** Número do WhatsApp com 10 ou 11 dígitos (EUA, França) ganhava 55 na
   chave e não casava com o contato lido.
7. **A leitura das conversas não era paginada** (limite de 1.000 linhas do banco) e lia o `dados` inteiro de cada caso.
8. **As proteções da Anne comparavam texto exato** (`c.nome !== nomePerfilWhatsApp`): falhavam em conversa anterior a
   09/11 (sem perfil guardado) e em perfil com mais de 80 caracteres.

## De onde vêm os nomes agora

| Origem | Onde fica | Para que serve |
| --- | --- | --- |
| Nome salvo no WhatsApp do escritório | `office_workspace.dados.agendaWhatsApp` (UltraMsg `/contacts`, `isMyContact: true` + `name`) | Nome mostrado em todas as telas e avisos |
| Número | `casos.dados.telefone` | Nome mostrado quando o contato não está salvo |
| Perfil do WhatsApp (pushname) | `casos.dados.nomePerfilWhatsApp` e `agendaWhatsApp.contatos[…].perfil` | Só referência na ficha |
| Nome do caso | `casos.nome` | Nome jurídico: Clientes, Produção, Auditoria, Drive, petições, aprovações |
| Nome informado pelo cliente | `casos.dados.nomeInformado` | Falar com o cliente; ficha ("Informado") |
| Nome registrado pela Anne / vínculo do ProJuris | `agenteAna.dados.nome`, `agenteAna.vinculoProjuris` | Falar com o cliente; ficha e aba ProJuris |

## O que mudou

### Regra central (`src/lib/atendimento/nomes-contatos.ts`)

- `nomeExibicaoContato(conversa, contato)`: nome salvo (se a última leitura não disse que deixou de estar salvo) →
  número no formato do país → nome do caso só quando não há número e ele não veio do perfil → "Contato sem número".
  Nunca `salvo || perfil || telefone`.
- `exibidorDaAgenda(agenda)`: o mesmo resolvedor com a agenda lida uma vez, para listas e funções do servidor.
- `nomeInternoSemAgenda`: para textos internos que não têm a agenda à mão (título da consulta na agenda, relatório
  diário, listas da secretaria): nome registrado → nome do caso que não veio do perfil → número.
- `chaveContatoConversa` / `telefoneInternacional`: chave pelo número (nunca pelo nome); número que veio do WhatsApp
  já é internacional e nunca ganha 55.
- `indexarNomesContatos`: lê `@c.us`, `@s.whatsapp.net` e `@lid` com `number`; ignora grupos, a própria conta, status e
  registros com `number` diferente do id. Salvo vale sobre não salvo; dois nomes salvos diferentes para o mesmo número
  ficam como ambíguos e nenhum é escolhido.
- `aplicarSincronizacao`: aplica uma leitura boa só aos números que têm conversa. Renomeação troca o nome; contato
  apagado volta ao número; número fora da lista ou sem a marca de salvo fica como estava. Cada registro guarda as 5
  últimas mudanças (`mudancas`) e a agenda guarda a cópia dos registros alterados (`copiaAnterior`).
- Remoção em massa (mais de 5 e mais de 20% dos nomes salvos de uma vez) fica retida em `remocoesRetidas` até a equipe
  confirmar. Protege contra uma resposta do UltraMsg que venha com a marca de salvo errada.
- `registrarFalhaSincronizacao`: na falha, só o resumo muda.
- `formatarTelefoneExibicao` (`telefone.ts`): `+55 11 99999-0001`, `+1 (555) 123-4567`, `+351 912 345 678`,
  `+33 6 12 34 56 78`, `+44 7911 123456`, `+34 612 34 56 78`, `+39 312 345 6789`, `+54 9 11 2345-6789`; os demais
  países em grupos de 3.

### Sincronização (`nomes-contatos.server.ts`, `nomes-contatos.functions.ts`, `monitorar-ana.ts`)

- Só leitura no UltraMsg (GET `/contacts` e GET `/contacts/image`). Grava só `agendaWhatsApp` da conta do escritório,
  com conferência de versão (`updated_at`, até 5 tentativas). Nenhum caso, conversa, mensagem, vínculo do ProJuris,
  documento ou nome jurídico é criado ou alterado.
- Falha (WhatsApp não configurado, HTTP diferente de 200, tempo esgotado, formato inesperado, lista vazia) não muda
  nenhum nome: o resumo registra o motivo, sem o token. Falha repetida com o mesmo motivo na rotina automática não
  regrava a área de trabalho.
- Automática: o monitor de 5 min confere antes se a leitura é devida (15 min sem leitura boa ou número de conversa que
  a agenda ainda não tem, nunca duas tentativas em menos de 4 min). Quando é devida, reserva 8 s do orçamento e roda a
  leitura por último, com prazo dentro do limite do `waitUntil` (a rota continua respondendo 202 e trabalhando em
  segundo plano). Sem tempo, nada é lido nem gravado e a próxima rodada tenta.
- Números das conversas lidos em páginas de 1.000, só `telefone` e `origem` de cada caso (`lerChavesConversas`).
- Fotos: até 16 por rodada, pelo id exato do chat, uma vez por dia por contato.
- Botão "Sincronizar contatos do WhatsApp" (Canal e Agente → WhatsApp do escritório, só sênior/admin, conferido no
  servidor): sempre lê e mostra situação (Concluída, Concluída com pendência, Falhou), data e hora, se foi pelo botão
  ou automática, números conferidos, com nome salvo, não salvos, atualizados (novos, renomeados, tirados), erros, sem
  confirmação e ambíguos. Na falha, diz que os nomes anteriores continuam valendo e mostra a última leitura boa. A
  remoção retida aparece em âmbar, com a lista (nome salvo · número) e "Confirmar", que pede confirmação. O antigo
  bloco "Nomes da agenda / Atualizar nomes" saiu; o botão novo faz o mesmo e mais.

### Telas e avisos

- Atendimento (`atendimento.tsx`): lista, foto, cabeçalho, busca e a escolha de conversa em Canal e Agente usam o nome
  central. A busca encontra também o nome do ProJuris, o nome informado e o registrado, sem mostrá-los como nome.
- Conversa (`atendimento-conversa.tsx`, `chat-messages.tsx`): avatar dos balões com o nome e a foto do contato; número
  sem nome mostra um ícone de pessoa em vez de iniciais.
- Ficha (`attendance-presentation.tsx`): abaixo do nome, "Como está salvo no WhatsApp do escritório" ou "Não salvo no
  WhatsApp do escritório: aparece o número"; depois, como referência, "Nome do caso", "Informado" e "Perfil (Nome
  público do WhatsApp; só referência)".
- Avisos "Nova mensagem de …" e "Retorno pendente: …" (`use-office-notifications.ts`): nome central. A agenda só é
  lida quando um desses avisos vai sair; sem leitura, o aviso sai com o número. O painel passou a trazer `telefone` e
  `origem` de cada caso (`office.functions.ts`). Avisos da auditoria continuam com o nome do caso.
- Painel do atendimento, monitor operacional da secretaria e fila do advogado: nome central (`exibidorDaAgenda`).
- Relatório do Fernando, relatório diário, título da consulta na agenda, listas da secretaria, instruções
  operacionais e lista das automações críticas: nome registrado ou nome do caso que não veio do perfil, senão o número.
- Conversa nova pelo WhatsApp: o rótulo do caso passa a ser `WhatsApp +55 11 99999-0001` (antes mascarado) e o perfil
  fica só em `nomePerfilWhatsApp`, limpo de caracteres de controle.

### Anne e textos enviados ao cliente (`nome-cliente.ts`)

- `nomeParaCliente`: nome registrado no atendimento → vínculo do ProJuris confirmado → nome que o cliente informou
  (validado) → só a parte de nome de pessoa do nome salvo (`nomePessoaDaAgenda`) → nome do caso que não veio do
  perfil. Nunca o perfil. Sem nenhum, o texto fica neutro ("Olá!").
- `nomePessoaDaAgenda`: divide o nome salvo nos separadores (travessão, barra, dois-pontos, parênteses, " - "), tira
  números e anotações da equipe das pontas (área, situação, origem: "Trabalhista", "Cliente", "Lead", "INSS" etc.) e
  só aceita uma parte que seja nome de pessoa (`nomeDePessoa`). "439 – Tinia Regina" → "Tinia Regina";
  "Carlos – Trabalhista" → "Carlos"; "Maria / João" → nada. Código e anotação nunca vão ao cliente.
- `nomeDoCaso`: descarta o rótulo automático, o nome igual ao perfil (também cortado em 80) e o nome de conversa
  antiga pelo WhatsApp sem perfil guardado. Usado pela Anne (`ana-contexto.ts`), pela consulta processual
  (`fluxo.ts`), pelas respostas prontas, pelas ações rápidas, pela mensagem de contrato assinado e pelo acompanhamento.
- Saudação do encaminhamento à equipe (`ana.server.ts`, uma linha): lê o nome salvo da conversa
  (`nomeSalvoDaConversa`, nunca lança) e usa só a parte de pessoa.
- `nome-cliente.ts` continua decidindo o que é nome: "Sim, está ótimo", "Pode ser", "Boa tarde", "Quero marcar",
  "Tudo bem" nunca são nome, venham do cliente, da memória ou da agenda.

## Endpoints do UltraMsg

Documentação oficial conferida (https://docs.ultramsg.com, seção "contacts"): GET `contacts`, `contacts/ids`,
`contacts/contact`, `contacts/blocked`, `contacts/invalid`, `contacts/check`, `contacts/image` e POST `contacts/block`,
`contacts/unblock`. O MANAGER ADV usa só GET `contacts` (lista com os nomes) e GET `contacts/image` (foto por
`chatId`). Não há endpoint para criar, salvar, renomear ou apagar contato, nem para etiquetas. Os eventos de webhook são de mensagem (recebida, criada, recibo,
download de mídia); não há evento de contato salvo ou renomeado. A documentação não publica os campos da resposta de
`/contacts`: `id`, `name`, `pushname`, `isMyContact`, `isGroup`, `isMe` e `number` vêm da leitura real de 09/11/2026
(`docs/nomes-agenda-whatsapp.md`). Por isso a sincronização é periódica, e não por evento.

Nenhuma chamada foi feita à instância real nesta rodada.

## Contatos antigos

- Nada destrutivo roda sozinho. A primeira leitura depois da publicação aplica a regra aos números que já têm
  conversa: nome salvo continua (registro antigo sem a marca de salvo conta como salvo); contato que a leitura disser
  não salvo volta ao número. Se forem muitos de uma vez, a remoção fica retida até a equipe ver a lista e confirmar.
- Antes de qualquer mudança, os registros alterados ficam copiados em `agendaWhatsApp.copiaAnterior`, com data, e cada
  contato guarda as 5 últimas mudanças.
- Nomes de caso antigos (o perfil gravado em `casos.nome`) não foram alterados: continuam como nome do caso em
  Clientes, Produção, Drive e documentos. Só deixaram de aparecer como nome do contato no Atendimento.
- Nenhum contato duplicado: tudo pela chave do número.

## O que foi preservado

Números, vínculos com o ProJuris, mensagens, conversas, documentos, histórico, aprovações, nome jurídico e pasta do
Drive. O botão "Conferir nomes" (07/12), a etiqueta "Atendimento inicial", o nome informado (agora na ficha), a busca
por nome do ProJuris, a foto do contato, os modos da Anne, as automações críticas e a triagem de 10/12 (outra sessão,
arquivos não tocados além de uma linha em `ana.server.ts`).

## Testes

- `src/test/whatsapp-nomes-contatos.test.ts` (34): os exemplos da tabela, não salvo com perfil, nunca cair no perfil,
  maiúsculas/acentos/emojis/códigos, renomeação, contato apagado, mudança de perfil, leitura parcial, remoção em massa
  retida e confirmada, ambiguidade, falha, conversa nova, base antiga, formatos de 9 países, número estrangeiro do
  WhatsApp, formatos de id (`@c.us`, `@s.whatsapp.net`, `@lid`, grupo, própria conta, status), duplicatas, busca sem
  acento, textos internos e foto.
- `src/test/whatsapp-nomes-servidor.test.ts` (16): grava só a agenda do escritório, sem tocar em casos; só GET no
  UltraMsg; falhas (HTTP 503, tempo esgotado, lista vazia, formato) sem mudar nomes e sem expor o token; sem
  configuração; conflito de versão; remoção retida; quando a leitura automática é devida; sem tempo; falha repetida;
  paginação e número estrangeiro; `nomeSalvoDaConversa` nunca lança; permissão do botão.
- `src/test/whatsapp-nomes-anne.test.ts` (23): parte de pessoa do nome salvo, perfil nunca vai ao cliente, ordem de
  prioridade, frases de conversa, primeiro nome, nome do caso, Anne e consulta processual.
- `src/test/automacoes-rotas.test.ts` (+2): leitura só quando devida, depois da saúde, com tempo reservado; falha não
  derruba o monitor.
- Atualizados: `contato-anne.test.ts`, `anne-nome-cliente.test.ts`, `whatsapp-entrada.test.ts`.
- Suíte completa: 182 arquivos, 2.569 testes, todos passando. `tsc --noEmit` sem erros. Build de produção ok
  (configuração sem o mcpPlugin, como no README).
- Demonstração local (`tools/demo-navegador`, agenda fictícia nova): lista com nomes salvos exatos e o não salvo pelo
  número com ícone; cabeçalho e ficha; busca pelo código "0217"; o botão sem WhatsApp configurado mostrou "Falhou …
  Os nomes anteriores continuam valendo" e a lista manteve os nomes; sem erro no console.

## Limitações

- **O MANAGER ADV não muda o WhatsApp do escritório.** O UltraMsg não tem API para salvar, renomear ou apagar contato
  nem para etiquetas (as únicas escritas da seção de contatos são bloquear e desbloquear). O nome se muda no celular
  do escritório; o MANAGER ADV só lê.
- **Painel do UltraMsg ("Ultra Messenger").** É a tela do fornecedor e mostra o que a sessão conectada do WhatsApp
  entrega; não há como mudar nomes por ela via API. Não conferi essa tela nesta rodada.
- **Atraso.** Depende de quando o UltraMsg reflete a mudança feita no celular (não medido) e da rodada do monitor
  (até 15 min; conversa nova antecipa, com 4 min entre tentativas). O botão lê na hora.
- **Campos da resposta** confirmados só pela leitura real de 09/11/2026; a documentação não os publica. Se o UltraMsg
  parar de mandar `isMyContact`, nada é apagado (fica "sem confirmação").
- **Lista grande.** A leitura de 09/11 tinha mais de 4.600 registros; a chamada tem até 20 s. Se não couber, a rodada
  registra a falha e os nomes ficam como estavam.
- **Não testado com o WhatsApp nem com o UltraMsg reais.** Nenhuma chamada real, nenhum envio.
- Avisos na tela antes da primeira abertura do Atendimento leem a agenda uma vez (a mesma consulta, válida por 1 min).

## Publicação

Testado localmente (suíte completa, tipos, build e demonstração). **Sem commit e não publicado.** Depois de publicar:

1. Canal e Agente → WhatsApp do escritório → "Sincronizar contatos do WhatsApp" e conferir o resumo.
2. Se aparecer remoção retida, ver a lista antes de confirmar.
3. Conferir na lista três conversas conhecidas: uma salva com código, uma salva sem código e uma não salva.
4. Mandar uma mensagem de teste a partir de um número de teste não salvo e ver o número na lista e no aviso.

## Decisões da Dra.

1. **Nome do ProJuris fora da lista.** Antes, sênior/admin viam o rótulo do ProJuris na lista quando o contato não
   estava salvo. Agora aparece o número; o nome do ProJuris continua na aba ProJuris e na busca.
2. **Nome informado fora da lista.** O nome que o cliente digitou (04/12) deixou de nomear a conversa na lista; fica
   na ficha e vale para falar com ele.
3. **Nomes de caso antigos.** Casos criados pelo WhatsApp antes de 09/11 têm o perfil como nome do caso em Clientes,
   Produção e Drive. Nada foi mudado; corrigir exige decisão (e a pasta do Drive não deve mudar de nome).
4. **Limite da remoção em massa** (mais de 5 e mais de 20% dos nomes salvos de uma vez). Pode ser ajustado.
5. **Lista de anotações** que a Anne tira do nome salvo ("Trabalhista", "Cliente", "Lead" etc.). Se a equipe usa
   outras, é só acrescentar.
6. **Leitura real de conferência** (só leitura, sem envio) depois de publicar, se a Dra. autorizar.
