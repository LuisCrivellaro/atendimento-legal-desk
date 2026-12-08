# Roteiro de homologação com serviços reais (A09)

Este roteiro confere em produção o que as etapas 1 e 2 do plano de 08/12/2026 mudaram, mais os fluxos da Anne que
nunca foram testados com o WhatsApp, o ProJuris e o Drive de verdade. Ele roda depois da publicação, numa janela
combinada, e de novo depois de cada etapa publicada.

Regras da rodada:
- Só números de teste autorizados pela Dra. e clientes de teste. Nenhum cliente real recebe mensagem.
- Tudo o que for criado (compromisso no ProJuris, evento no Google, pasta no Drive, caso de teste) é desfeito no fim, e
  o que foi desfeito é anotado.
- Horário calmo, em dia útil, longe das 09h e das 16h (relatório do Fernando) e fora da sexta à tarde.
- Cada passo fica com evidência: captura da tela, horário, linha do registro de auditoria ou id da mensagem. Nenhum
  segredo, senha ou número completo de cliente entra nas capturas.
- Falha não é corrigida durante a rodada. Ela vira uma ação nova, com evidência, para a Dra. aprovar.

## Antes de começar

| # | Conferência | Feito |
|---|---|---|
| P1 | Backup do banco conferido e anotado (A10) | |
| P2 | SQL aplicados no Lovable, com o resultado guardado: A01, A03 e, se a Dra. aprovou a lista, A13 | |
| P3 | Jobs `monitorar-ana` (5 min) e, se autorizado, `automacoes-operacionais` (1 min) ativos (A04) | |
| P4 | Segredo `MANAGER_AVISO_ROTINAS_WHATSAPP` com o celular da equipe que recebe os avisos (A04) | |
| P5 | Números de teste liberados no Atendimento e o modo de teste das automações ligado, se a Dra. preferir | |
| P6 | Um cliente de teste cadastrado no ProJuris, com o telefone de um número de teste | |
| P7 | Painel Integrações → Automações críticas sem alerta vermelho antes de começar | |

## Etapa 1: acesso e segurança

| # | O que fazer | Resultado esperado | Evidência | Resultado |
|---|---|---|---|---|
| H1 | Entrar com o Google da Dra. | Entra no Painel | captura | |
| H2 | Entrar com uma conta Google que não está liberada | "Este e-mail ainda não tem acesso ao MANAGER ADV"; nenhuma conta criada | captura + `select count(*) from auth.users` antes e depois | |
| H3 | Tela de login | Sem "Não tem conta? Cadastre-se" | captura | |
| H4 | `select has_table_privilege('authenticated', 'public.acesso_liberado', 'SELECT');` | `false` | resultado | |
| H5 | Com uma conta atendente, tentar mudar a consulta processual ou o número do responsável | Recusado; a configuração do escritório não muda | captura + valor antes e depois | |
| H6 | Aprovar um checklist de teste e ler `audit_log` | O registro traz o nome e o id de quem aprovou | linha do registro | |
| H7 | Chamar `/mcp` com uma conta que não é sênior nem admin | Recusa | captura | |
| H8 | Mandar uma mensagem de um número de teste ao WhatsApp do escritório | Aparece no Atendimento; nenhum `webhookRecusado` novo no registro | captura + registro | |
| H9 | Painel e lista de Clientes da sênior | Nenhum caso de demonstração (se o SQL da A13 foi aplicado) | captura | |

## Etapa 2: atendimento sem silêncio

| # | O que fazer | Resultado esperado | Evidência | Resultado |
|---|---|---|---|---|
| H10 | Número de teste novo: "Olá, gostaria de agendar uma consulta" | Mensagem institucional com 2 horários livres de verdade no ProJuris | captura + agenda do ProJuris | |
| H11 | Responder com um dos horários e o nome completo | Reserva no ProJuris e no Google (Meet), confirmação entregue | captura + compromisso + evento | |
| H12 | Dois números de teste escolhem o mesmo horário quase ao mesmo tempo (A06) | Só um fica com o horário; o outro recebe "Esse horário acabou de ficar ocupado" e novas opções | capturas das duas conversas + agenda | |
| H13 | Remarcar e depois cancelar pela conversa | A Anne pergunta antes; agenda atualizada; nenhum compromisso duplicado | capturas + agenda | |
| H14 | Consulta de teste marcada para daqui a 50 min | Confirmação chega 40 min antes, uma vez só | captura + horário | |
| H15 | Pausar o job `monitorar-ana` por 20 min (A04) | Aviso no WhatsApp da equipe; ao reativar, "voltou a rodar" | capturas das duas mensagens | |
| H16 | Caso de teste "Teste S/A": Trato feito (A19, A20) | Pasta "Teste S-A – …" sem subpasta; mensagem oficial 05 enviada; a conversa não fica como "equipe assumiu" | captura do Drive + da ficha | |
| H17 | Mandar um PDF pelo número de teste depois do Trato feito (A20) | "Recebi o seu arquivo, obrigada! …" com o que ainda falta; arquivo em "1- Start" | captura + Drive | |
| H18 | Painel do caso de teste | "Pronto para Produção" só aparece com todos os requisitos cumpridos | captura | |
| H19 | Consulta processual em modo revisão com o cliente de teste | Resposta vai para a aprovação da Dra.; nada sai sem ela | captura | |
| H20 | Aviso de audiência de um processo de teste | Fica como rascunho para a equipe; nada sai sozinho | captura | |
| H21 | Relatório do Fernando no horário seguinte (09h ou 16h) | Chega no número dele, uma vez, com a lista conferida | captura + registro | |

Falhas que não dá para provocar em produção sem risco (registrar se acontecerem na rodada ou nas semanas seguintes):
- A05: falha da Anne vira aviso prioritário (`falha-anne:`, `falha-reserva:`, `falha-cancelamento:`) e o limite diário
  vira pausa até a meia-noite. Conferir no Atendimento quando ocorrer.
- A06: reserva provisória com o ProJuris fora (registro `anne_reserva_provisoria`).
- A19: Trato feito com o Drive fora deixa a pasta pendente; o aviso para a equipe sai depois de 1 hora.

## Depois da rodada

| # | O que fazer | Feito |
|---|---|---|
| F1 | Cancelar compromissos de teste no ProJuris e eventos no Google | |
| F2 | Apagar ou mover para "Teste" as pastas criadas no Drive | |
| F3 | Desligar o modo de teste, se foi ligado só para a rodada | |
| F4 | Anotar aqui a data, quem executou e cada falha, com a ação nova proposta | |

## Registro das rodadas

| Data | Quem executou | Publicação conferida | Falhas e ações novas |
|---|---|---|---|
| | | | |
