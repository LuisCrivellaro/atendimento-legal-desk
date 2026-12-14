# Agendamento automático da Anne: agenda sem leitura não vira encaminhamento (14/12/2026)

## Regra permanente

Todo novo cliente elegível que demonstrar intenção de agendar uma consulta deverá receber automaticamente pelo menos
duas opções reais de horários consultadas no Projuris, sempre que existirem. A transferência para atendimento humano
não poderá substituir o fluxo normal de agendamento.

## O caso

Em 14/12/2026, às 11h29, um cliente novo escreveu "Olá Dra. Carolina, gostaria de agendar uma consulta gratuita." e
recebeu a saudação institucional seguida de "Seu atendimento foi direcionado à nossa equipe, que vai continuar com você
por aqui.". Nenhum horário foi oferecido e a conversa passou para a equipe. O mesmo se repetiu ao longo do dia.

## Causa raiz

A Anne reconheceu a intenção de agendar. O que falhou foi a leitura da agenda.

1. Nos registros de produção, todas as entradas `anne_agenda_indisponivel` dos últimos 5 dias (25 de 25) têm
   `tipo: "autenticacao", status: 403`. No dia 14/12 aparecem às 11:30, 11:58, 12:27 e 13:39, com `ao_vivo: true` e sem
   cópia. O código 403 no pedido de token aparece como `autenticacao` em `cliente.server.ts`: o servidor de login do
   ProJuris (`apigw.projurisadv.com.br/auth/token`) recusou o pedido de token feito dentro do webhook do WhatsApp.
2. Com a mesma credencial e o mesmo código, o monitor de 5 min lia o ProJuris normalmente: no painel aparecia "ProJuris
   ok" às 11:55, e as reservas pendentes e a cópia da agenda estavam atualizadas. A recusa acontece só em algumas
   execuções do webhook. Cada instância do servidor pedia o próprio token, e o webhook roda em instâncias novas com
   frequência.
3. Até 11/12, a cópia da agenda de até 15 min (gravada pelo monitor) escondia essas falhas: o webhook não conseguia
   ler, mas a cópia supria. Em 11/12 (commit 92a2344, decisão da Dra.), o cliente passou a receber só horário lido ao
   vivo. Desde então, cada recusa do token virava `TEXTO_ENCAMINHAMENTO_AGENDA_ANA` e a conversa ia para a equipe.

Não está confirmado por que o servidor de login do ProJuris recusa o pedido dentro do webhook. As hipóteses são uma
regra de firewall ou de região ligada ao datacenter que atende o UltraMsg, ou um limite de pedidos de token para
instâncias novas. A correção não depende da resposta, e os registros novos (abaixo) mostram quem recusou.

## O que mudou

### 1. Token compartilhado entre as instâncias (`src/lib/projuris/`)

- `token-compartilhado.server.ts`: o token do ProJuris (valor, esquema e vencimento) fica no registro `projuris-token`
  da tabela `ana_monitoramento`. A tabela só é acessível ao servidor (RLS ligada, sem política, só `service_role`); o
  registro nunca vai para o navegador nem para os registros.
- `cliente.server.ts`:
  - Cada instância usa primeiro o token em memória e depois o compartilhado ainda válido. Só sem nenhum dos dois pede
    um token novo, que passa a ser o compartilhado.
  - Se o ProJuris recusar o pedido de token, a instância relê o compartilhado antes de desistir.
  - Um token que a API recusou (401) nunca é reaproveitado.
  - `garantirToken(margem)`: o monitor de 5 min renova o token que venceria nos próximos 6 min, para o webhook sempre
    encontrar um válido.
  - `verificarAutenticacao` (teste de conexão do painel) sempre pede um token novo e confere a credencial de verdade.
- Diagnóstico sem dado pessoal:
  - `projuris_token_recusado`: status, servidor, `cf-ray` (o sufixo é o datacenter), `cf-mitigated`, tipo de conteúdo,
    título da página HTML e código `error` do OAuth.
  - `projuris_acesso_negado`: a operação recusada pela API (403).
  - Nenhum dos dois registra o corpo da resposta, o token ou a credencial.

### 2. Turno adiado em vez de encaminhamento (`src/lib/atendimento/agenda-adiada.ts` e `ana.server.ts`)

Quando a agenda não pode ser lida, a Anne adia o turno se tudo isto valer: a falha é passageira, nada foi enviado nem
reservado ainda e o turno está antes da 3ª tentativa. Falhas passageiras são acesso recusado, sem permissão, demora,
ProJuris fora do ar, limite de consultas e erro de rede. Ao adiar:
- nada sai para o cliente e a conversa não vai para a equipe;
- a mensagem fica `aguardando`, com `iaExecucao.adiadaAgenda` = tipo da falha;
- ficam o registro `anne_turno_adiado` (tipo, status, tentativa, origem, datacenter e país do servidor, sem texto nem
  telefone) e a auditoria `anaRetry`.

O webhook repetido não executa o turno adiado, para não gastar tentativas no mesmo ponto que falhou. Quem retoma é a
recuperação do monitor (`processarAna(..., { origem: 'recuperacao' })`), onde o ProJuris responde. A leitura é feita de
novo, ao vivo, e o cliente recebe a mensagem institucional com os horários reais.

A conversa só vai para a equipe:
- na 3ª tentativa sem leitura, com o aviso prioritário dizendo o motivo ("A agenda do ProJuris não pôde ser lida em 3
  tentativas (o ProJuris recusou o acesso da integração)…");
- com falha que não se resolve sozinha: credencial não configurada ou resposta em formato desconhecido;
- pelos motivos que já existiam: agenda lida sem horário livre em 45 dias úteis, pedido explícito de pessoa ou
  atendente, Humano/Bloqueado, triagem de robôs etc.

Se uma mensagem nova do cliente chega enquanto o turno espera, ela é atendida normalmente, com uma resposta só para o
turno inteiro.

### 3. Acesso conferido antes de reservar

Antes de marcar qualquer efeito da reserva, a Anne confere o acesso ao ProJuris (`projuris/acesso.server.ts`). Sem
acesso naquele ponto, o turno é adiado da mesma forma: nada é reservado nem enviado, e a recuperação reserva de onde o
ProJuris responde. Antes, isso virava "Não consegui concluir a reserva na agenda.".

### 4. Primeira etapa do monitor: `agenda-adiada`

Etapa nova do monitor de 5 min, logo depois de `pausa-ia` (antes das etapas pesadas):
- renova o token compartilhado;
- retoma até 2 turnos adiados por ciclo, os mais antigos primeiro, só de conversas com mensagem nos últimos 30 min e
  contato liberado;
- confere antes a mensagem apagada para todos.

A etapa `recuperar-ana` continua igual e agora também chama com `origem: 'recuperacao'`. Nome no painel: "Acesso ao
ProJuris e respostas da Anne que esperavam a agenda".

## Proteções que já existiam e continuam (conferidas nos testes)

- **Intenção de agendar:** é reconhecida pelo servidor, por leitura semântica (`atendimento-inicial.ts`, 08/12), antes
  do modelo e da pausa da IA.
- **Frases proibidas:** a trava final (`violacaoOfertaAna`, `oferta-horarios.ts`) barra "vou verificar/confirmar os
  horários", "aguarde o retorno", "quer que eu consulte a agenda?", promessa de reenvio e "não temos horários" sem
  leitura.
- **Releitura antes de reservar:** a reserva relê o ProJuris ao vivo sob trava (`revalidar`, `semProvisoria`).
  Confirmação só com recibo da reserva.
- **Horário ocupado:** releitura e novas opções reais.
- **Duplicidade:** a mesma mensagem processada duas vezes gera uma resposta só (claim por comparação e troca); tarefas
  críticas têm chave idempotente.
- **Leitura:** só ao vivo para o cliente (11/12). Nenhuma cópia, horário antigo ou agenda vazia por falha.

## Testes

- `src/test/anne-agenda-adiada-2026-12-14.test.ts` (37 testes):
  - regressão com a mensagem original. Primeira leitura recusada (403): nada sai e o turno é adiado; na recuperação
    saem os horários reais. Com a leitura funcionando, a oferta sai na primeira resposta. O webhook repetido não executa
    o turno adiado.
  - tabela de cenários: oito formas de pedir (consulta, horário, "vim pelo site", anúncio, "preciso de advogado",
    "falar com a doutora", "como faço para marcar", dúvida jurídica); dois horários no mesmo dia; um no primeiro dia
    completado pelo seguinte; nenhum no primeiro dia; um único horário; agenda sem horário; falha temporária; falha
    persistente (3 tentativas); formato inválido; escolha e reserva; sem acesso na hora de reservar; falha na reserva;
    horário ocupado.
  - fluxos que não mudam: cliente ativo; pedido de atendente; equipe atendendo; mensagem de robô; webhook repetido;
    mensagem nova durante a espera.
  - regra de adiamento, etapa do monitor e registros sem dado pessoal.
- `src/test/projuris-token-compartilhado.test.ts` (15 testes): token compartilhado, relê depois da recusa, 401 não
  reaproveitado, banco fora, sem credencial, renovação com margem, teste de conexão, diagnóstico e registro.
- Testes atualizados para o adiamento: o encaminhamento por agenda sem leitura passou a ser conferido depois das 3
  tentativas em `anne-atendimento-inicial`, `anne-oferta-primeiro-contato`, `anne-reenvio-horarios-2026-12-11` e
  `ana-agenda-consentimento`. `projuris-cliente` lista a função `garantirToken`.
- Os dois testes da regressão falham com o `ana.server.ts` anterior e passam com o novo.
- Suíte completa: 197 arquivos, 2.978 testes, todos verdes. Tipos (`tsc`), lint dos arquivos alterados e build de
  produção ok.

## Conferência em produção (registros do Lovable Cloud)

- `projuris_token_recusado`: se ainda aparecer, `cf_ray` (sufixo = datacenter), `cf_mitigated` e `titulo` dizem quem
  recusou (firewall da Cloudflare do ProJuris ou o próprio servidor de login).
- `anne_turno_adiado`: turno que esperou a recuperação (`colo` = datacenter do webhook).
- `anne_agenda_indisponivel` seguido de aviso `agenda-indisponivel:` com "em 3 tentativas": falha persistente.
- Painel Integrações → Automações críticas: etapa "Acesso ao ProJuris e respostas da Anne que esperavam a agenda" com
  `token` = `memoria`, `compartilhado` ou `novo`. `falha: autenticacao` quer dizer que o monitor também foi recusado.

## Limitações

- A causa exata do 403 dentro do webhook não está confirmada. Se o webhook usar o token compartilhado e a API também o
  recusar naquele datacenter, o cliente recebe os horários pela recuperação, na verificação seguinte do monitor, até
  5 min depois. O job de 1 min do Lovable não está configurado; com ele a espera cairia para cerca de 1 min.
- Se o ProJuris recusar também o monitor, as 3 tentativas terminam na equipe, com o motivo no aviso. É o que a regra
  manda para falha persistente.
- Não testado contra o ProJuris, o UltraMsg nem o WhatsApp reais. Nenhuma mensagem de teste foi enviada e nenhum
  compromisso foi criado.
- As conversas de 14/12 que já foram para a equipe continuam com a equipe: a correção não as devolve à Anne.

## Decisões da Dra.

1. Configurar o job de 1 min no Lovable (reduz a espera do turno adiado).
2. Pedir ao suporte do ProJuris a liberação dos datacenters da Cloudflare para o servidor de login, se os registros
   novos mostrarem bloqueio de firewall (`cf_mitigated`).
