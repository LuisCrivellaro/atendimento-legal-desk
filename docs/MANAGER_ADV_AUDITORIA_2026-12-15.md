# Auditoria do MANAGER ADV (15/12/2026)

Escopo: GitHub, branch nova da Dra., Anne em produção, Agente de Confirmação, hospedagem Lovable e segurança. Sem dados
de clientes nem valores de credenciais.

"Comprovado" aqui quer dizer visto no serviço real. "Testado" quer dizer que passou nos testes do repositório, com os
serviços simulados.

## GitHub

| Item | Resultado |
|---|---|
| Acesso da Dra. (`chamanalei-creator`) a este repositório | Comprovado: ela gravou no `main` em 15/12 às 16h56 |
| Repositório do AI CS TEAM | `LuisCrivellaro/AI-CS-TEAM`, privado. Convite enviado em 15/12; às 22h18 a conta da Dra. ainda recebia "não encontrado", sinal de convite não aceito |
| Branch da Dra. (Agente Clientes Ativos, nova saudação) | Não está no GitHub até 22h18 |
| Automações do GitHub (Actions) | Nenhuma no repositório |
| Visibilidade | `atendimento-legal-desk` está público, desde 10/11/2026 pelo histórico do GitHub |

Como a branch da Dra. não chegou, as regras que ela passou por escrito foram feitas aqui:

- Cliente novo começa só às 11h00, 11h30 e, de 30 em 30 minutos, das 13h30 às 17h30. Nada entre 12h00 e 13h30.
- Em grupo, o sistema só escreve no EQUIPE CS. A trava está na camada de envio e vale para qualquer agente.

A saudação nova e o Agente Clientes Ativos esperam a branch. O texto da saudação não foi inventado.

## Produção

Leitura feita no painel em 15/12 às 17h25:

- WhatsApp autenticado, Anne ativa, confirmação de 40 minutos, lembrete do dia e relatório do Fernando ativos.
- Nenhuma falha de `resgate-whatsapp` nos 100 registros do Log lidos (15h15 às 17h25).
- `reservas-pendentes` falhou às 15h40, 15h50, 16h10 e 16h55 e normalizou às 17h00. `arquivos-recebidos` falhou às 16h05
  e normalizou às 16h10.

As duas etapas pediam ao banco que abrisse o conteúdo de todas as conversas a cada 5 minutos. Agora a busca é limitada
por data, e as reservas provisórias mais antigas são lidas pelo registro próprio delas.

### Publicação e conferência (noite de 15/12)

| Horário | O que foi visto |
|---|---|
| 22h34 | Primeira publicação (`230a580`) |
| 22h35, 22h40 e 22h55 | Três ciclos do monitor não terminaram. Leituras simples do banco levavam de 8 a 31 segundos |
| 23h05 a 23h30 | Seis ciclos seguidos terminaram sem falha, de 9 a 16 segundos cada. Os de 23h20 em diante já na versão nova |
| 23h13 | Segunda publicação (`d2eb393`). A versão antiga ainda respondeu ao Painel até perto de 23h18 |

O agendador do Lovable chamou o sistema em todos os horários. A explicação mais provável para os três ciclos perdidos é o
banco lento; não há prova direta. Dois problemas foram encontrados e corrigidos:

1. O Painel perguntava a aprovação jurídica caso a caso, a cada minuto, em toda tela aberta: mais de 87 mil consultas entre
   14h59 e 23h11, todas com a resposta "não aprovada", porque não há aprovação registrada. Agora pergunta só dos casos que
   têm aprovação. Na versão nova, três leituras do Painel fizeram zero dessas consultas e levaram de 3,6 a 5,9 segundos;
   antes levavam de 19 a 38.
2. `reservas-pendentes` falhava por tempo esgotado. Uma consulta provisória de 01/12, com o horário ocupado no ProJuris, era
   tentada de novo a cada 5 minutos e segurava a trava da agenda. Depois de 24 horas do horário, ela vira aviso para a
   equipe. Às 23h20 a etapa rodou em 0,2 segundo, sem falha.

`resgate-whatsapp` rodou às 22h50 e às 23h25 (18 e 15 conversas conferidas), sem falha. `exclusoes-whatsapp` teve 1 conversa
com falha de leitura em 36, às 23h25.

A Anne atendeu dois clientes novos entre 22h24 e 22h33, ainda na versão anterior: o ProJuris recusou a leitura, a resposta
saiu cerca de 1 minuto depois com horários reais, e uma reserva foi confirmada no ProJuris. Entre a
primeira publicação e 23h32 nenhum cliente novo escreveu, então a versão nova ainda não foi vista num atendimento real.

`docs/sql/A32_indices_rotinas.sql` tem dois índices que tiram o mesmo peso de outras quatro etapas. Não foi aplicado:
muda o banco de produção e precisa de autorização.

## Agente de Confirmação

Pronto e testado, desligado. Registro, regras e roteiro para ligar em `AGENTE_CONFIRMACAO_2026-12-15.md`. A rotina do
Claude continua ativa e só pode ser desligada quando a nova for ligada.

## Hospedagem (Lovable)

- O sistema ficou fora do ar das 21h35 de 14/12 às 14h59 de 15/12 por falta de créditos, confirmado pelos e-mails do
  Lovable. Sem créditos, o Lovable para o banco e o login.
- Não há alerta de saldo nem recarga automática. A recarga automática gera cobrança e depende de autorização.
- A instância atual é a Tiny (0,5 GB). Às 23h20, depois da correção do Painel, o Lovable ainda mostrava o aviso de poucos
  recursos. Se o aviso continuar por um dia útil, a recomendação é a Mini (cerca de 80 créditos por mês, contra 64 da
  Tiny). Nada foi contratado.
- `MANAGER_AVISO_ROTINAS_WHATSAPP` não está cadastrado em produção. Sem ele, o aviso de banco fora do ar não tem para
  quem ir. O envio desse aviso não usa o banco: os testes simulam a queda e conferem a mensagem. Em produção, ainda não
  foi testado.
- Se o Lovable parar o site inteiro, o código do MANAGER ADV não roda e não avisa ninguém. Para esse caso é preciso um
  monitor externo que consulte o endereço do sistema.

## Segurança

| Verificação | Resultado |
|---|---|
| Credenciais no código e em todo o histórico (1.075 commits, 4.204 arquivos) | Nenhuma. O `.env` versionado tem só o endereço e a chave publicável do banco, que já vão para o navegador de quem abre o site |
| Leitura do banco sem login (19 tabelas, em produção) | Nada é devolvido |
| Arquivos dos casos sem login | Nada é listado |
| Rotas das rotinas e do WhatsApp sem credencial | Recusadas (401) |
| Regras de acesso por linha | Ligadas em todas as tabelas das migrações e dos SQL do plano |
| Dados pessoais no repositório | Há dados de contato da equipe em documentos e testes. Testes padronizados com dados fictícios em 15/12. Detalhes com o Luis |
| Dependências | Há versões com falhas conhecidas, a maioria em ferramentas de desenvolvimento. Atualizar em separado, com a suíte completa |

Nenhuma credencial exposta, então não há rotação obrigatória.

### Tornar o repositório privado

Recomendado: o repositório tem regras internas do escritório e é de uso exclusivo da equipe. Não há site
no GitHub Pages, Actions nem cópias (forks) que dependam dele público, e a Dra. já é colaboradora. A ligação com o Lovable
usa o aplicativo instalado na conta e funciona com repositório privado, desde que o aplicativo tenha acesso a ele.

1. GitHub → `atendimento-legal-desk` → Settings → General → Danger Zone → Change visibility → Make private.
2. Conferir em Settings → Integrations → GitHub Apps se o aplicativo do Lovable continua com acesso ao repositório.
3. Enviar um commit pequeno e ver se ele aparece no Lovable.
4. Publicar e abrir https://atendimento-legal-desk.lovable.app.
5. Se o Lovable perder o acesso, liberar o repositório nas configurações do aplicativo. Não é preciso voltar a público.

Quem já copiou o conteúdo continua com a cópia.

## Validação do código

Resultados da branch `feat/agente-confirmacao-24h` em `AI_HANDOFF.md`, na raiz.
