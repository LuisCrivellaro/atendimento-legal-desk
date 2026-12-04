# Nome informado e etiqueta "Atendimento inicial" (04/12/2026)

Pedido da equipe: quando o cliente manda o nome, a Anne troca o nome do contato pelo nome dele; quando ele marca
consulta, a Anne põe a etiqueta "Atendimento inicial" do WhatsApp Business.

## O que dá para fazer com o UltraMsg

O WhatsApp do escritório se liga ao MANAGER ADV pelo UltraMsg. A documentação dele (docs.ultramsg.com, seções Contacts
e Chats, conferida em 04/12/2026) só oferece leitura de contatos (lista, ids, foto, número válido), bloqueio e
desbloqueio. Não existe chamada para salvar ou renomear um contato, nem para etiquetas do WhatsApp Business. Por isso o
nome e a etiqueta ficam no MANAGER ADV, e no aplicativo do celular salvar o contato e pôr a etiqueta continua manual.

Uma orientação no Treinamento de IA não resolveria. A Anne não tem nenhuma ação sobre a agenda ou as etiquetas do
celular, e uma instrução dessas só a levaria a dizer que salvou sem ter salvado.

## Nome informado pelo cliente

- O servidor grava em `conversa.nomeInformado` (nome, data e id da mensagem) o nome que o cliente escreveu: resposta a
  "Qual o seu nome completo?", nome mandado para fechar o horário escolhido, apresentação ("meu nome é…") ou o nome
  pedido no funil internacional. O texto passa por `validarNome`: precisa ter nome e sobrenome, e horário, data,
  número, saudação ou pedido nunca viram nome. O nome que o modelo sugere nunca é gravado aí.
- Na lista do Atendimento, na busca e na ficha, o nome mostrado segue esta ordem: identificação interna, nome salvo na
  agenda do celular, cadastro do ProJuris, nome informado pelo cliente, nome do perfil do WhatsApp, nome do caso e, por
  último, o telefone. O nome que a equipe salvou no celular ou que está no ProJuris continua valendo.
- A ficha mostra "Informado pelo cliente na conversa" embaixo do nome quando ele veio daí.
- Se o cliente corrigir o nome depois, vale o mais recente.
- O nome do caso (`conversa.nome`) não muda. É ele que aparece na pasta do Drive criada no Trato feito, no resumo da IA
  e nos cadastros.

## Etiqueta "Atendimento inicial"

- Quando a Anne marca a consulta de um cliente novo e a agenda devolve o recibo, a conversa recebe a etiqueta no mesmo
  salvamento do recibo (`conversa.atendimentoInicial`: ativa, data, origem "anne" e início da consulta).
- Cliente cadastrado (retorno de sexta) não recebe a etiqueta. Uma remarcação não mexe na etiqueta que já existe.
- A equipe põe ou tira a etiqueta na ficha, aba Cliente, abaixo de "Etiqueta da ação". Depois que a equipe mexe, a
  Anne não aplica de novo naquela conversa.
- Na lista, na etapa inicial, a etiqueta aparece em destaque no lugar do texto da etapa (que diria o mesmo); nas outras
  etapas, aparece ao lado. O filtro de etiqueta ganhou a opção "Atendimento inicial".
- A etiqueta continua se a consulta for cancelada, como no WhatsApp Business. A equipe tira pela ficha se quiser.
- Consultas marcadas pela equipe no sistema e remarcações feitas pela secretaria digital não aplicam a etiqueta.
  Conversas com consulta marcada antes desta mudança também não a recebem sozinhas.

## Arquivos

- `src/lib/atendimento/contato-anne.ts`: as regras (módulo puro, usado pelo servidor, pelo simulador e pela tela).
- `src/lib/atendimento/ana.server.ts`: nome no salvamento do turno e no funil internacional; etiqueta no salvamento do
  recibo da reserva.
- `src/lib/atendimento/nomes-contatos.ts`: ordem do nome mostrado.
- `src/routes/_authenticated/atendimento.tsx`: selo na lista e filtro.
- `src/components/office/attendance-presentation.tsx`: etiqueta e origem do nome na ficha.
- `tools/simulador-ana/engine.ts` e `tools/simulador-ana/bateria/cenarios.ts`: a mesma regra no simulador e a
  conferência nos cenários D33 e D34.
- `src/test/contato-anne.test.ts`: 10 testes.

## Testes

- Suíte completa verde em 04/12/2026 (135 arquivos, 1.692 testes), `tsc` sem erros e build de produção ok.
- Bateria de regressão: D33 e D34 agora conferem o nome informado e a etiqueta depois da reserva.
- Demo local: etiqueta posta pela ficha, selo na lista, filtro "Atendimento inicial" e nome informado no lugar do nome
  de perfil do WhatsApp.
- Não testado com o WhatsApp real.

## Decisões pendentes

- Usar o nome informado também como nome do caso quando o caso só tem o nome de perfil do WhatsApp. Isso mudaria a pasta
  do Drive, os cadastros e os painéis; hoje não muda.
- Aplicar a etiqueta também quando a equipe marca a consulta pelo sistema.

Status em 04/12/2026: testado localmente, não publicado.
