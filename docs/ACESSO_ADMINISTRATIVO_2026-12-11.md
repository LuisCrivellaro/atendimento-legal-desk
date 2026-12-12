# Conta própria com acesso administrativo ao escritório (11/12/2026)

Pedido do Luis: deixar de usar a conta da Dra. Carolina e trabalhar com a própria conta (login com Google,
`lipecrivellaro468@gmail.com`, e-mail informado por ele), com o mesmo acesso administrativo e operacional, nos mesmos
dados, integrações e configurações do escritório. Sem cópia, sem banco novo, sem a identidade profissional da Dra. e só
com autorização dela para o que muda em produção.

Situação ao fim deste registro: código pronto e testado localmente, **nada aplicado em produção, nada publicado**. O
SQL só entra com a autorização da Dra., na ordem do roteiro abaixo.

## 1. O que a auditoria encontrou

### Como o sistema guarda os dados

- Todo dado do escritório fica em linhas com `owner_id`: `casos` (conversas do WhatsApp e casos, com as mensagens
  dentro de `dados`), `checklist_itens`, `office_workspace` (configurações, Anne, treinamento, biblioteca, mensagens
  prontas, base jurídica), `legal_approvals`, `draft_review_assignments`, `projuris_base`, `projuris_sync_processos`,
  `projuris_movimento_versoes` e a pasta `<owner_id>/` do armazenamento `case-documents`.
- O webhook do WhatsApp cria as conversas na conta onde a entrada do WhatsApp está aberta (`donaEntradaWhatsApp`). Essa
  conta é a da Dra., que na prática já é a conta do escritório.
- As regras do banco (RLS) das migrações 0000 a 0013 só deixam cada login ler e gravar as próprias linhas
  (`auth.uid() = owner_id`). A sênior e a administração veem o escritório inteiro só no Painel, em Clientes e na fila de
  minutas, por funções do servidor.
- Papéis ficam só em `user_roles`, que a conta logada lê e não grava (não existe tela nem regra para alguém se promover).
  Conta nova nasce com `atendente` e com 5 casos de demonstração (gatilho `handle_new_user` da migração 0000).

### Causa raiz

Uma conta diferente da conta da Dra. não vê os dados do escritório por dois motivos, e os dois estão no banco, não na
tela:

1. A A11 não foi aplicada em produção. Ela (`docs/sql/A11_equipe_nos_casos.sql`, do plano de 08/12) cria a "conta do
   escritório" e abre os dados dela para quem tem papel na equipe. O código publicado já está pronto para ela
   (`contaDoEscritorio`, `useContaEscritorio`); sem o SQL, cada login usa a própria conta.
2. A conta do Luis não tem papel de gestão. Conta criada pelo login com Google recebe só `atendente`, que depois da
   A11 vê só o Atendimento (decisão da Dra. de 08/12).

Conferido na produção em 11/12/2026, sem login, só com a chave pública que já vai no navegador (consultas de leitura que
dizem se uma tabela ou função existe):

| Etapa | O que procura | Resultado |
|---|---|---|
| A01 | tabela `acesso_liberado` | não existe: não aplicada |
| A03 | função privilegiada recusar visitante | `material_status`, `has_role`, `destino_canal` e `material_approved` respondem a visitante: não aplicada |
| A11 | função `conta_escritorio` e tabela `escritorio_conta` | não existem: não aplicada |
| A14/A15 | tabela `a14_aprovacoes_migradas` | não existe: não aplicada |
| Auth | configuração pública do login | cadastro aberto (`disable_signup: false`), e-mail e Google ligados |

### Integrações

Todas são do escritório, no servidor. Nenhuma depende de quem está logado, então nenhuma precisa ser conectada de novo
para a conta do Luis.

| Integração | Como funciona | Por pessoa? | Situação |
|---|---|---|---|
| WhatsApp (UltraMsg) | segredos `ULTRAMSG_INSTANCE_ID`, `ULTRAMSG_TOKEN`, `ULTRAMSG_WEBHOOK_SECRET`; um webhook; envio da equipe pela porta central `enviarComRegras` | não (o login só define autor e permissão) | em uso; nada muda (mesma instância, mesmo número, sem QR Code novo) |
| ProJuris ADV | `PROJURIS_CLIENT_ID`/`PROJURIS_CLIENT_SECRET` (credencial do escritório); cópia gravada na conta do escritório | não | em uso; a equipe lê a cópia depois da A11 |
| Google Agenda e Meet | conector do Lovable (`GOOGLE_CALENDAR_API_KEY`) | não | em uso |
| Google Drive | conector do Lovable (`GOOGLE_DRIVE_API_KEY`) | não | em uso |
| Anne (Anthropic) | `ANTHROPIC_API_KEY`, `ANA_MODELO` | não | em uso |
| IA jurídica (Lovable AI Gateway) | `LOVABLE_API_KEY` | não | em uso |
| Rotinas agendadas | jobs do Lovable com `LOVABLE_CRON_SECRET` (`monitorar-ana` 5 min, `automacoes-operacionais` 1 min) | não | conferência dos jobs (A04) ainda com a equipe |
| MCP (`/mcp`) | duas ferramentas só de leitura, com o login da própria pessoa | sim, por desenho | ninguém precisa configurar |
| ZapSign, Mercado Pago | só conferência de credencial em Configurações | não se aplica | sem fluxo no sistema (adiadas: A29, A36) |
| Telegram | retirado; as funções recusam | não se aplica | desligado |
| n8n | simulações, visíveis só no modo de simulação | não se aplica | não integrado |
| Pipefy, JusBrasil, assinatura digital, pagamentos, APIs de tribunais | não existem no código (JusBrasil espera contrato, A37) | não se aplica | não integrados |

"Em uso" vem do código e dos registros anteriores. Daqui não houve leitura autenticada da produção (o painel
Configurações → Integrações faz essa conferência e é só de sênior/administração); ela é o primeiro teste com a conta do
Luis, no passo 6 do roteiro.

### Rotinas e Anne com duas contas de gestão

- As rotinas (Anne, confirmação de 40 min, relatório do Fernando, monitor de 5 min, follow-ups) rodam no servidor, pelo
  agendador, com o acesso do servidor e chaves idempotentes. Não dependem de ninguém logado nem de quantas pessoas estão
  logadas.
- O relatório do Fernando junta configurações por número (mesmo número = um envio) e a reserva é por número, dia e
  horário. Duas contas de gestão não geram dois relatórios.
- Há dois riscos, e só sem a A11: (a) se uma segunda conta de gestão abrisse a entrada do WhatsApp na própria área de
  trabalho, o webhook pararia de criar conversas para clientes novos ("Entrada aberta em mais de uma conta"); (b) a
  chave da consulta processual vale a gravação mais recente entre todas as contas, e uma gravação numa área de trabalho
  pessoal mudaria a do escritório. Com a A11, sênior e administração gravam na área de trabalho do escritório e os dois
  riscos somem. A A11b só roda depois da A11, e o servidor passou a recusar o caso (a).

### Atos de advogado

No sistema, `admin` tem o mesmo acesso da `advogada_senior` em tudo que é administrativo e operacional. As diferenças
que existiam: validar a auditoria (júnior/sênior), confirmar o protocolo (sênior) e revisar como revisora (júnior/sênior)
já eram só de advogado. Duas coisas não eram:

- aprovação jurídica de checklist e de minuta (`approve_material`): o `admin` aprovava;
- base jurídica por área (teses, provas, conferência que vão para a IA que redige a petição): o `admin` aprovava e o que
  ele salvava entrava aprovado.

Dar `admin` ao Luis sem mudar isso daria a ele a aprovação jurídica de minutas e de teses, contra o pedido.

### Segurança do repositório e da produção

- O repositório no GitHub é público (conferido pela API do GitHub em 11/12/2026). Nenhuma chave secreta foi achada
  no histórico (procura por tokens de API, chave `service_role`, chave privada, token de Telegram e senha). Mas o código
  público expõe as regras de negócio, os textos e prompts da Anne e da IA jurídica, o SQL e as regras de acesso, relatos
  de casos reais nos registros de `docs/` (frases de clientes, sem nome completo) e números de WhatsApp da equipe (o do
  relatório da Dra., o do Fernando e a chave PIX em `funil-internacional.ts`).
- `.env` está versionado (commits do robô do Lovable de 19/10 e 30/11) com URL do projeto e chave publicável
  (`sb_publishable_…`). Essa chave é pública por desenho (vai no navegador). Nada a revogar por ela.
- Produção sem A01: qualquer pessoa cria conta (e-mail com confirmação ou Google) e recebe `atendente` e casos de
  demonstração. Ela vê só os próprios dados hoje; é por isso que a A11 exige a A01 antes (com a A11, toda conta com papel
  vê as conversas do escritório).
- Produção sem A03: funções com acesso privilegiado aceitam visitante sem login. As consultadas só devolvem nada sem um
  id válido, mas a `registrar_audit_log` (não testada daqui porque grava) deve aceitar visitante: qualquer um com a chave
  pública pode escrever linhas falsas no registro de auditoria.
- Webhook do WhatsApp: segredo na URL comparado em tempo constante e instância conferida (`whatsapp.ts`). Rotas do
  agendador: `authenticateCronRequest` com `LOVABLE_CRON_SECRET`. Sem achado novo.

Plano para o repositório (decisão de quem administra o GitHub; nada foi feito daqui):
1. Tornar o repositório privado: GitHub → Settings → General → Danger Zone → Change visibility → Private. O Lovable
   continua sincronizando (o app do Lovable no GitHub tem acesso a repositórios privados). Conferir depois que um commit
   novo aparece no Lovable.
2. Não há chave a revogar hoje. Se um dia aparecer uma no histórico: revogar e gerar outra no provedor, atualizar o
   segredo no Lovable Cloud e só depois pensar em limpar o histórico (que reescreveria o histórico do Lovable; não fazer
   sem combinar).
3. Aplicar A01 e A03 (já estavam no roteiro) e desligar o cadastro público no Auth do Lovable Cloud (passo 6 da A01).

## 2. O que foi feito

Nenhum mecanismo novo: a conta do escritório da A11, os papéis de `user_roles` e a lista de acesso liberado da A01.

1. `docs/sql/A11b_acesso_administrativo.sql` (e `_desfazer.sql`), aplicado à mão, numa transação:
   - para se A01, A11 ou A03 não estiverem aplicadas;
   - aprovação jurídica de checklist e minuta passa a exigir advogada sênior ou advogado júnior (`approve_material`,
     `canApprove` de `material_status`); a administração continua vendo o estado da aprovação de qualquer caso;
   - a conta de `lipecrivellaro468@gmail.com` recebe `admin` e nenhum papel de advogado. Se a conta já existe, o papel é
     acrescentado e o cargo informativo vira "Administrador"; se não existe, o e-mail entra em `acesso_liberado` com
     `admin` e a conta nasce assim no primeiro login com Google. Se a conta tiver papel de advogado, ou for a conta do
     escritório, o script para.
2. Base jurídica: só a advogada sênior aprova, recusa ou salva já aprovada (`podeDecidirBaseJuridica` em
   `approval-rules.ts`, usada em `base-juridica.functions.ts` e na tela). A administração propõe, como a equipe. Vale
   com a publicação do código; a Dra. tem `advogada_senior` (o cabeçalho dela mostra "Advogada Sênior").
3. Entrada do WhatsApp: abrir a entrada numa conta que não é a do escritório, com ela já aberta em outra, é recusado
   antes de gravar (`entradaAbertaEmOutraConta`, `salvarEntradaWhatsApp`). Fechar nunca depende dessa conferência.
4. `canApproveMaterial` passou a espelhar o banco depois da A11b (só advogado).

Arquivos: `docs/sql/A11b_acesso_administrativo.sql`, `docs/sql/A11b_acesso_administrativo_desfazer.sql`,
`src/lib/approval-rules.ts`, `src/lib/base-juridica.functions.ts`, `src/hooks/use-pode-aprovar.ts`,
`src/components/office/training.tsx`, `src/components/office/base-juridica-painel.tsx`,
`src/lib/atendimento/entrada-whatsapp.ts`, `src/lib/atendimento/envio.functions.ts`,
`src/test/acesso-administrativo-a11b.test.ts`, `src/test/approval-rules.test.ts`, este registro, `CLAUDE.md`,
`AGENTS.md` e o roteiro em `docs/PLANO_IMPLEMENTACAO_2026-12-08.md`.

O que não mudou: dono dos dados (continua a conta da Dra., que vira a conta do escritório), autoria de cada aprovação,
envio e registro, layout, Anne (prompts, regras, modelo, fluxos), rotinas, webhook, integrações e qualquer outro papel.

## 3. Acesso da conta do Luis depois do roteiro

| Área | Conta da Dra. (`advogada_senior`) | Conta do Luis (`admin`) |
|---|---|---|
| Atendimento, conversas, contatos, arquivos, áudios | sim | sim (mesmos registros) |
| Enviar, editar, apagar para todos, importar histórico | sim | sim |
| Canal e Agente, entrada do WhatsApp, pausar/retomar a Anne | sim | sim |
| Treinamento da Anne, avisos operacionais, biblioteca de mensagens | aprova | aprova |
| Base jurídica (teses e provas) | aprova | propõe |
| Painel, Clientes, Produção, Auditoria, Protocolo, Andamentos | sim | sim |
| Aprovar checklist e minuta | sim | não (ato de advogado) |
| Validar auditoria / confirmar protocolo | sim / sim | não / não (já era assim) |
| ProJuris (cópia, ficha, sincronização), Drive, Agenda | sim | sim |
| Configurações, integrações, registro de auditoria, exportação LGPD | sim | sim |

Os dois logins funcionam ao mesmo tempo e cada um tem a própria sessão. Sair de uma conta encerra as sessões só daquela
conta (hoje, como os dois usam a mesma conta, sair num aparelho derruba o outro também).

## 4. Testes

- `src/test/acesso-administrativo-a11b.test.ts` (13 testes, dados fictícios): papel `admin` vê todas as telas e o
  escritório inteiro; aprovação jurídica e base jurídica só de advogado; o SQL roda numa transação, exige A01/A11/A03,
  dá só `admin` ao e-mail informado, para se a conta tiver papel de advogado, não abre nenhuma regra de acesso e o
  desfazer volta exatamente às funções da A11; entrada do WhatsApp com duas contas de gestão (aceita na conta do
  escritório, recusa e não grava sem a A11, não grava em falha de leitura, fechar sempre funciona).
- Suíte completa: 195 arquivos, 2.926 testes, todos verdes. Tipos (`tsc --noEmit`) e build de produção ok.
- Demonstração local (dados fictícios): com a conta da demo só com `admin`, o menu mostra todas as telas, o rodapé mostra
  "Administrador" e a aba Teses e provas oferece "Propor versão da área"; com `advogada_senior`, "Salvar versão da área".
  Nenhum erro no console.

Limites reais destes testes: o SQL foi conferido como texto (não há Postgres local autorizado; o `pglite` pedido em
08/12 não foi autorizado) e nada foi testado contra a produção, o WhatsApp, o ProJuris ou o Google reais. Os testes com
login real das duas contas são o passo 6 do roteiro.

## 5. Roteiro de publicação (com autorização da Dra.)

Feito por quem tem acesso ao Lovable Cloud, no editor SQL. Nada aqui envia mensagem, mexe na agenda ou no ProJuris.

1. A10: conferir que há backup do banco e anotar como restaurar (roteiro em `docs/PLANO_IMPLEMENTACAO_2026-12-08.md`).
2. A01 (cadastro fechado) e A03 (funções privilegiadas), como no roteiro do plano. Na A01, ao listar as contas,
   anotar se o e-mail do Luis já tem conta.
3. A14/A15 e A11, como no roteiro. Antes da A11, acertar os papéis (o Fernando com `advogado_junior`; a entrada
   do WhatsApp aberta só na conta da Dra.).
4. Publicar o código desta mudança (commit e push para a `main`, que o Lovable sincroniza). A ordem entre 3 e 4 não
   importa: o código funciona com e sem os SQLs.
5. A11b: rodar a conferência 1 do fim de `docs/sql/A11b_acesso_administrativo.sql` (mostra quem perde a aprovação
   jurídica: só conta com `admin` e sem papel de advogado), aplicar o arquivo inteiro e rodar as conferências 2 e 3.
6. Primeiro acesso do Luis: sair da conta da Dra. em todos os navegadores dele; entrar em
   https://atendimento-legal-desk.lovable.app com "Continuar com Google" e `lipecrivellaro468@gmail.com`. Conferir:
   rodapé com "Administrador"; Atendimento com as mesmas conversas da Dra.; Canal e Agente com a entrada aberta e o
   WhatsApp conectado; Configurações → Integrações com ProJuris, Drive e Agenda em uso; Treinamento com as orientações da
   Anne; um caso em Produção mostrando "A aprovação é feita por advogado com permissão". Não enviar mensagem de teste a
   cliente.
7. Teste das duas contas juntas (Dra. num navegador, Luis em outro): uma edição de mensagem pronta ou de ficha feita por
   uma aparece para a outra; a Dra. aprova um checklist de teste e a aprovação fica com o nome dela; sair de uma conta não
   derruba a outra.

Se o cadastro público estiver desligado no Auth (passo 6 da A01), o primeiro login com Google de um e-mail novo é
recusado pelo próprio Auth. Nesse caso, depois do passo 5, crie a conta pelo painel de usuários do Lovable Cloud (ou
peça no chat do Lovable: "crie o usuário lipecrivellaro468@gmail.com com o e-mail já confirmado, sem senha enviada por
e-mail; não altere outros usuários"). O gatilho da A01 dá o papel `admin`, e o login com Google seguinte, com o mesmo
e-mail, entra nessa conta.

### Aplicação em produção (12/12/2026, por volta de 00h30, horário de Brasília)

Feita pelo editor SQL do Lovable Cloud (projeto "CSlawyers"), com a autorização do Luis no chat ("Sim, pode aplicar").
O que se encontrou antes:
- Backup diário do banco no Lovable Cloud (Database → Manage → Backups), o último de 11/12/2026 às 08:24 UTC.
  `case-documents` privado (`public = false`, limite de 20 MB).
- Três contas: a da Dra. (`advogada_senior`, `admin` e `atendente`; o cargo "Atendente Master (acesso total)" é o dela,
  então a decisão 4 da seção 7 se resolve), a do Luis (já existia, só `atendente`, login com Google) e uma conta de
  teste com domínio de demonstração, só `atendente`, que nunca entrou. Não existe conta do Fernando.
- Só a conta da Dra. tem área de trabalho (379 casos), a entrada do WhatsApp está aberta só nela e não havia nenhuma
  aprovação jurídica gravada.
- As 11 funções que os SQLs trocam eram idênticas às da última migração do repositório (comparação por md5 do corpo sem
  espaços), então cada `_desfazer.sql` devolve exatamente o que estava lá.
- O site publicado já rodava o código do commit c5bd515. O "Build malsucedido" dos cartões do Lovable é da prévia.

O que foi aplicado, nesta ordem, cada um numa transação: A01, A03 e A14/A15. Conferido depois: a lista de liberados
existe e o navegador não chega a ela; como visitante sem login, `material_status`, `has_role` e `destino_canal`
respondem "permission denied"; a tabela `a14_aprovacoes_migradas` existe (0 cópias) e a trava das etapas 6 a 9 está
ativa. O servidor continuou gravando depois da A03.

Depois, com nova autorização do Luis ("Sim, pode seguir"), por volta de 00h40:
1. A conta de teste perdeu o papel `atendente` (uma linha em `user_roles`; a conta e os 5 casos de demonstração dela
   ficaram). Com a A11, qualquer conta com papel passa a ver as conversas do escritório. Para desfazer:
   `insert into public.user_roles (user_id, role) select id, 'atendente' from auth.users where email = 'teste.assessora@cslawyers-demo.com';`
2. A11: a conta do escritório ficou a da Dra. (a única com a entrada do WhatsApp aberta), com as 19 regras da equipe.
   Ficaram fora só os 10 casos de demonstração (5 na conta do Luis, 5 na de teste).
3. A11b: a conta do Luis ficou com `admin` e `atendente` e cargo "Administrador"; a Dra. continua com `advogada_senior`,
   `admin` e `atendente`. `approve_material` só aceita advogado.

Conferência por simulação no banco, com o login do Luis, num bloco que termina em erro de propósito para nada ficar
gravado: ele enxerga 384 dos 389 casos (os 379 do escritório e os 5 de demonstração dele), a área de trabalho do
escritório, os 1.196 arquivos de `case-documents` e a cópia do ProJuris; `material_status` devolve `canApprove = false`;
`approve_material` recusa com "Aprovação jurídica reservada ao advogado sênior ou júnior". O monitor de 5 minutos rodou
às 00:40 sem etapa com falha e a rotina de 1 minuto continuou rodando.

Falta, com o Luis: o primeiro acesso dele (passo 6 acima) e o teste das duas contas juntas (passo 7). O cadastro por
e-mail não foi desligado no Auth (passo 6 da A01): o gatilho da A01 já recusa e-mail não liberado.

## 6. Como desfazer

- Só a A11b: `docs/sql/A11b_acesso_administrativo_desfazer.sql`. A conta do Luis volta a `atendente` (só Atendimento), a
  liberação não usada sai e o `admin` volta a aprovar checklist e minuta. Nada do que ele gravou se perde: está na conta
  do escritório, com o nome dele como autor.
- O código: reverter o commit desta mudança. A base jurídica volta a aceitar aprovação do `admin` e a entrada do
  WhatsApp deixa de conferir outras contas.
- A11 e anteriores: os arquivos `_desfazer.sql` de cada uma, na ordem inversa do roteiro.

## 7. Pendências e decisões da Dra.

1. Autorizar o roteiro (A10 → A01 → A03 → A14/A15 → A11 → A11b) e a publicação do código.
2. Confirmar que aprovar checklist e minuta e aprovar a base jurídica são atos só de advogado (esta mudança assume que
   sim, como pediu o Luis). Se a Dra. quiser que a administração continue aprovando, a A11b não é aplicada e o Luis
   recebe o `admin` à mão, ciente de que ele passa a aprovar minutas.
3. Textos fora da biblioteca oficial (`secretaria.aprovacoesTexto`) e versões da biblioteca de mensagens: a regra fala
   em "aprovado pela Dra.", mas o sistema aceita sênior ou administração, com o nome de quem aprovou. Com o Luis como
   `admin`, ele também aprova. Mudar ou manter?
4. A conta da migração 0006 (cargo "Atendente Master (acesso total)") tem `advogada_senior` e `admin`, ou seja, pratica
   atos de advogado. Conferir na lista da A01 se ela ainda deve existir e com quais papéis.
5. Repositório público: decidir se passa a privado.
6. Casos de demonstração na conta pessoal do Luis, se a conta dele já existir (conferência 3 da A11b): aparecem na lista
   do Atendimento dele junto com os do escritório até a A13.
