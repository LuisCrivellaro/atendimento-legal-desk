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
por data, e as reservas provisórias mais antigas são lidas pelo registro próprio delas. O texto exato do erro em produção
não foi lido, então a causa é provável, não comprovada. Conferir no painel depois de publicar.

`docs/sql/A32_indices_rotinas.sql` tem dois índices que tiram o mesmo peso de outras quatro etapas. Não foi aplicado:
muda o banco de produção e precisa de autorização.

## Agente de Confirmação

Pronto e testado, desligado. Registro, regras e roteiro para ligar em `AGENTE_CONFIRMACAO_2026-12-15.md`. A rotina do
Claude continua ativa e só pode ser desligada quando a nova for ligada.

## Hospedagem (Lovable)

- O sistema ficou fora do ar das 21h35 de 14/12 às 14h59 de 15/12 por falta de créditos, confirmado pelos e-mails do
  Lovable. Sem créditos, o Lovable para o banco e o login.
- Não há alerta de saldo nem recarga automática. A recarga automática gera cobrança e depende de autorização.
- A instância atual é a Tiny (0,5 GB). O Lovable mostra o aviso de poucos recursos.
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
