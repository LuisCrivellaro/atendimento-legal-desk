# Revisão completa do Atendimento (30/11/2026)

Pedido da Dra. Carolina: "Revise toda a parte de atendimento agora, é para ela estar funcionando por completo."
ZapSign e Mercado Pago ficaram fora, a pedido dela.

Como foi feita: quatro revisões independentes, cada uma lendo o código de uma área (entrada do WhatsApp, agenda e
consultas, Anne conversacional, telas do Atendimento). Cada achado foi conferido no código antes de corrigir, e cada
correção tem teste. Nenhuma regra de negócio, permissão, texto oficial ou gate jurídico mudou; onde a correção
encostava numa decisão da Dra., ela ficou listada no fim como pendente.

## O que estava quebrado e foi corrigido

### Agenda e consultas

| Problema | Efeito no dia a dia | Correção |
|---|---|---|
| Reservar e cancelar consulta pela equipe no Manager usavam o acesso do usuário logado; a trava da agenda do ProJuris (`projuris_claim`) só aceita o servidor (migração 0010). | Toda reserva e todo cancelamento feitos pela equipe falhavam com "agenda em uso". | `agenda-equipe.functions.ts` e `appointment.functions.ts` usam o acesso do servidor depois de conferir que o atendimento é do usuário. |
| Duas reservas quase simultâneas: a segunda era recusada na hora. | Cliente recebia "não consegui concluir a reserva" e a conversa ia para a equipe. | A trava é pedida de novo após 0,8 s e 1,6 s (`travarAgenda`); escrita no ProJuris nunca é repetida. Erro do banco na trava agora aparece no log. |
| O evento do Google que gera o link do Meet era identificado só pelo horário. | Depois de um cancelamento, outro cliente no mesmo horário recebia o link do evento cancelado do anterior. | Id do evento por conversa + horário; o id fica no recibo (`meetId`) e é o que se apaga ao cancelar/remarcar; link de evento cancelado nunca é entregue. Recibos antigos continuam com o id por horário. |
| Cancelar e remarcar para o mesmo horário reaproveitava o compromisso já concluído no ProJuris. | Consulta "confirmada" ao cliente, mas inativa no ProJuris; as automações eram suspensas. | Compromisso concluído com o mesmo código vira um novo, com código próprio. |
| Compromisso processual com o nome do cliente (audiência, perícia, prazo) podia ser vinculado como consulta; nome casava dentro de outro nome ("Ana Silva" em "Juliana Silva"). | Risco de confirmação de consulta no horário da audiência, ou para o cliente errado. | Títulos processuais nunca viram consulta; nome inteiro com limite de palavra. |
| "dia 2" pedido em 30/11 virava 02/11; "05/01" pedido em dezembro virava janeiro deste ano. | Cliente ouvia "esse horário não está disponível". | Data sem mês/ano que já passou é a próxima ocorrência. |
| Rota antiga do lembrete não tinha a janela das 8h às 12h. | Um agendamento esquecido mandaria "Bom dia, sua consulta é hoje" à tarde. | Mesma janela da camada operacional. |

### Anne

| Problema | Efeito | Correção |
|---|---|---|
| A reserva leva alguns segundos; se o cliente escrevia de novo nesse meio ("obrigada"), a Anne reservava e não mandava a confirmação. Envio barrado depois da reserva também era engolido. | Consulta marcada sem o cliente saber, sem aviso a ninguém. | A confirmação sai como resposta à mensagem nova (mesmo contato, sem equipe no meio). Se não puder sair, fica retida com aviso prioritário para a equipe ("Consulta … reservada pela Anne, mas a confirmação não chegou ao cliente"). |
| Falha na reserva: a mensagem "não consegui concluir a reserva" nunca saía (a conversa já tinha passado para a equipe). | Cliente sem resposta depois de dar o nome. | O aviso de falha sai mesmo com a conversa passando para a equipe. |
| Falha só da auditoria depois de reservar virava "não consegui reservar". | Consulta marcada e cliente avisado do contrário. | Falha de auditoria só vai para o log. |
| Conta do Claude sem crédito (HTTP 400 "credit balance"), modelo inexistente (404) e outros erros da conta não pausavam a IA. | Cada conversa que escrevia ia para a equipe, uma a uma, sem resposta e sem retomada. | Esses erros pausam a IA do escritório (como a chave recusada) e a mensagem espera a retomada automática. Motivo na tela: "A conta da API do Claude está sem crédito." |
| Mensagens que a Anne decide não responder ("ok", saudação repetida, conversa assumida) ficavam "em andamento". | Recuperação gastava as vagas do ciclo tentando de novo. | Ficam concluídas. |
| Recuperação lia todas as conversas liberadas, com o histórico inteiro, a cada 5 min, num filtro com todos os ids. | Com a base crescendo, a leitura falha inteira e a recuperação para. Mensagens nunca reivindicadas (webhook cortado) e mensagens com 3 tentativas esgotadas ficavam sem resposta e sem aviso. | Só conversas com mensagem nas últimas 24 h. Mensagem nunca reivindicada é retomada entre 90 s e 30 min. Três tentativas esgotadas ou resposta "enviando" há 10 min passam para a equipe com o motivo. |

### WhatsApp (entrada e ecos)

| Problema | Efeito | Correção |
|---|---|---|
| Com a lista de testes vazia (produção aberta), fechar a "entrada de novos contatos", ou uma falha ao lê-la, descartava em silêncio as mensagens de **todos** os clientes e bloqueava os envios a eles (inclusive confirmações). | Canal mudo sem aviso. | Contato já liberado com conversa é sempre atendido ("Entrada fechada: só contatos liberados", como diz a própria auditoria). Falha de leitura com número desconhecido responde 503 em vez de descartar. |
| Busca do contato lia a tabela inteira; acima de 1.000 contatos o banco corta. | Cliente existente virava "novo" (conversa duplicada). | Busca só pelos contatos com os mesmos 8 dígitos finais (webhook e importação). |
| Número estrangeiro de 10–11 dígitos (França, Itália, EUA) ganhava "55" na frente. | Respostas iriam para o número brasileiro de outra pessoa. | Número do WhatsApp fica como veio (`telefoneDoWhatsApp`). Contatos estrangeiros já gravados com "55" a mais: ver pendências. |
| Eco de envio do sistema que chegava antes da gravação, e eco de anexo enviado pelo Manager, eram tratados como resposta pelo celular. | Anne pausada por engano e mensagem duplicada. | Nova conferência após 2,5 s e 4 s antes de tratar como resposta manual; anexo reservado nos últimos 5 min é reconhecido e recebe o id do WhatsApp. |
| Resposta da Anne que saiu mas não foi gravada (execução caiu depois do envio). | Conversa sem a resposta no Manager. | O eco do texto reservado grava a resposta uma vez (idempotente nos dois sentidos). |
| Mensagem curta do sistema ("Ok") fazia resposta manual que começa igual passar por eco. | Anne não pausava quando a equipe respondia pelo celular. | Comparação por início só para textos de 20+ caracteres. |
| Anexo recebido regravava a área de trabalho inteira sem conferência de versão. | Podia apagar alteração simultânea (pausa da IA, configurações). | Gravação condicional com até 4 tentativas. |

### Rotinas (escala)

Lembrete do dia, sincronização com o ProJuris, avisos de registro, retomada da pausa, saúde da Anne e confirmação de
40 min liam todas as conversas/contatos de uma vez, com um filtro de URL que falha quando a base cresce e um corte de
1.000 linhas do banco. Agora: filtro por data no banco (consultas de ontem em diante; mensagens das últimas 24–48 h) e
leituras em páginas/lotes (`conversas-lote.server.ts`).

### Telas do Atendimento

| Problema | Correção |
|---|---|
| Botões de ação (horários, documentos, contrato, provas, lembrete, vídeo) e "Contrato assinado" salvavam com a base errada e desfaziam o "equipe assumiu": a Anne voltava a responder por cima da equipe. | Cada salvamento usa como base o objeto de que foi derivado. |
| Salvamentos em segundo plano (marcar como lida) devolviam campos gravados pelo servidor nesse meio-tempo, como a consulta reservada pela Anne. | Mescla campo a campo: só o que a equipe mudou na tela sai da cópia do navegador (`mesclarCampos`). |
| Envio aceito pelo WhatsApp mas não gravado aparecia como falha certa; "Tentar de novo" mandava em dobro. Recusa clara do provedor aparecia como "pode ter chegado". | Depois do aceite, sempre "pode ter chegado, confira"; a ambiguidade vem do provedor. |
| Mensagem presa em "enviando" (servidor caiu no meio) ficava com o relógio para sempre. | Depois de 90 s: "Envio não confirmado · confira" e "Conferi, enviar de novo". |
| Reenviar anexo depois de falha era recusado sem fim (a caixa "Conferi" não aparecia). | O diálogo lê o anexo atual da conversa. |
| "/xyz" sem atalho correspondente era enviado ao cliente com Enter. | Enter não envia com o menu de atalhos aberto. |
| Links internos `?conversa=` (auditoria da fila do Fernando) só mudavam a URL. | Abrem a conversa. |
| Ações recarregavam a lista inteira. | Recarregam só a conversa. |
| Mensagem acima de 4.096 caracteres: "sem resposta do servidor", sem fim. | Aviso com o tamanho e pedido para dividir. |
| Sugestão da IA pedida à mão sumia quando a Anne processava outra mensagem. | Só a resposta retida muda a sugestão. |

## Testes

Arquivos novos: `src/test/ana-reserva-confirmacao.test.ts`, `src/test/atendimento-revisao-30-11.test.ts`; casos novos em
`whatsapp-entrada`, `projuris-agenda`, `ana-saude`, `casos-checklist`. Bateria completa e verificação de tipos no
fim desta rodada (resultado no commit).

## Pendências e decisões da Dra.

1. **Publicar** no Lovable e enviar ao GitHub (Push origin). Nada disso está em produção até lá.
2. **Contatos estrangeiros antigos**: números estrangeiros de 10–11 dígitos gravados antes desta correção têm "55" a
   mais e as respostas iriam para outra pessoa. Conferir na lista de contatos (Canal e Agente) os que começam com
   55 e têm 13 dígitos sem ser celular brasileiro; nenhum dado foi alterado automaticamente.
3. ~~**Fernando escrevendo para o número do escritório**~~: resolvido em 01/12/2026 (autorizado): o número do
   responsável é ignorado na entrada, como o da revisora. Era também uma das causas possíveis dos relatórios de
   30/11 16h e 01/12 09h não chegarem (ver `AUTOMATIONS_ARCHITECTURE.md`, §1).
4. **Mensagem fora do horário para cliente ativo (T03)** promete contato, mas só abre pendência para o advogado
   quando há pedido de encaminhamento. Decidir se toda mensagem fora do horário vira pendência.
5. Não corrigido nesta rodada (risco baixo ou exige decisão): leitura do índice completo do ProJuris quando o servidor
   "acorda" (lentidão na primeira resposta), retomada da pausa da IA quando o cliente manda "ok" depois da pergunta,
   execuções sobrepostas da recuperação (90 s).
