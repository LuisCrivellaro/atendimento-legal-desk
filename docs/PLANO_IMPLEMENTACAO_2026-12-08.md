# Plano de implementação da auditoria (08/12/2026)

Em 08/12/2026 o MANAGER ADV foi auditado contra os dois documentos do "Plano Operacional do Manager ADV" (reunião de
19/10/2026). Saíram 48 ações. Cada uma foi aprovada, reprovada ou adiada, e a implementação começou com o comando
"INICIAR IMPLEMENTAÇÃO DO PLANO APROVADO". O trabalho é feito na branch `feat/plano-auditoria`. Cada etapa só vai para a
`main`, e portanto para o Lovable, com autorização.

## Decisões

- **Aprovadas (37):** A01, A02, A03, A04, A05, A06, A07, A09, A10, A11, A12, A13, A14, A15, A16, A17, A18, A19,
  A20, A21, A22, A23, A24, A25, A27, A28, A30, A31, A32, A33, A35, A37, A41, A42, A43, A45, A48.
- **Reprovadas (4):** A08 (enviar à IA só o necessário), A40 (gravação e transcrição automáticas, porque o escritório
  já usa o Plaud), A44 (API oficial do WhatsApp, porque o escritório já usa o UltraMsg) e A47 (C6 Bank).
- **Adiadas (7):** A26 (Claude ou GPT na Produção), A29 (ZapSign), A34 (aviso à Dra. para protocolar), A36 (Mercado
  Pago), A38 (documentos no padrão dos tribunais), A39 (autuação assistida) e A46 (Dropbox).
- **D01 (acesso da equipe):** cada pessoa tem o próprio login. Os casos são do escritório, e o que cada pessoa vê e
  faz depende do papel. As aprovações ficam ligadas ao caso e a quem aprovou.

Algumas decisões ainda travam ações aprovadas:
- D02, gravação no ProJuris: trava A23, A24, A35 e A41. Decidida em 09/12/2026 como "só leitura" por enquanto: A23
  e A24 foram feitas só com leitura, a A41 ficou no registro do que a API oferece e a A35 espera.
- D07, textos de coleta e avisos: trava A17, a parte de texto da A20 e a A21.
- D11, identificador da pasta do Drive: trava a parte de nome da A19.

As ações A02, A03, A11, A14 e A15 mudam regras de acesso do banco, e A27 e A28 mudam prompts. O `README.md` exige
pedido explícito da Dra. para isso. A A11 muda a regra "casos privados por proprietário".

## Etapas

| Etapa | Ações | Situação |
|---|---|---|
| 0 Rede de segurança | A10, A43 (parte 1), roteiro do painel | A43 parte 1 feita (b0fbf90); A10 depende do painel |
| 1 Segurança de acesso | A01, A02, A03, A33, A32, A13 | código pronto, aguardando revisão: A01 feita (SQL a aplicar no painel), A02 feita (só código), A03 feita (SQL a aplicar no painel), A33 feita (só código), A32 feita (só código), A13 feita (SQL a aplicar no painel, com a lista aprovada pela Dra.) |
| 2 Atendimento sem silêncio | A05, A06, A04, A19, A20, depois A09 | código pronto, aguardando revisão: A05 feita (só código), A06 feita (só código), A04 feita (segredo a criar no painel), A19 feita (só código; o nome da pasta espera a D11), A20 feita (só código; o texto depois do contrato espera a D07), A09 com o roteiro pronto (roda depois da publicação) |
| 3 Fluxo jurídico | A14 + A15, A25, A12, A18, A30, A21 | código pronto, aguardando revisão: A14 + A15 feitas (SQL a aplicar no painel), A25 feita (segredo opcional no painel), A12, A21, A18 e A30 feitas (só código; os textos de lembrete da A21 esperam a D07) |
| 4 Equipe junta | A11, A16, A17, A22, A45 | código pronto, aguardando revisão: A11 feita (SQL a aplicar no painel, depois de acertar os papéis), A16, A17, A22 e A45 feitas (só código; o texto do pedido da A17 espera a D07; as definições da A45 esperam a Dra.) |
| 5 Governança e LGPD | A07, A28, A27, A37 | código pronto, aguardando revisão: A28 feita (só código; o Charter é rascunho para a Dra.), A27 feita (só a estrutura; a base começa vazia), A07 feita na parte do sistema (aviso de gravação e exportação; a exclusão espera a regra da Dra.), A37 bloqueada pelo contrato com o JusBrasil |
| 6 Gravação no ProJuris | A41, A23, A24, A35 | código pronto, aguardando revisão: D02 decidida em 09/12/2026 como "só leitura"; A23 e A24 feitas só com leitura (só código), A41 com o registro do que a API oferece (não gera contrato de modelo), A35 esperando |
| 7 Desempenho e manutenção | A31, A42, A48 | código pronto, aguardando revisão: A31 feita (só código; a chave `ANNE_TURNO_MODO_ANTERIOR=1` volta ao modo anterior), A42 feita (segredos a apagar no painel depois de publicar; 18 dependências listadas para tirar com o gerenciador de pacotes), A48 feita no Atendimento e no envio (o `processarAna` da Anne ficou inteiro) |

Linha de base em 08/12/2026, no commit 44fe2c4: 2.128 de 2.129 testes passaram. A falha era o teste do relógio,
corrigido no b0fbf90. A checagem de tipos passou.

Fim da etapa 1 (fa2b840): 2.197 testes passaram, mais 1 falha esperada (a do hash da A14, registrada para a
etapa 3). Checagem de tipos e build ok. A tela de login foi conferida na demonstração local, no computador e no
celular: sem cadastro, com o aviso de acesso não liberado e com o login entrando no Painel.

Fim da etapa 2 (A05 f0ae558, A06 5faf7f4, A04 5272a3d, A19 dc2f1c9, A20 4d438ba, A09 42af4f6): 2.245 testes
passaram, mais a mesma falha esperada da A14. Checagem de tipos e build ok. O roteiro de homologação está em
`docs/HOMOLOGACAO_2026-12-08.md`.

Escolhas feitas na etapa 2, para a revisão:
- A05: mensagem que chega durante o limite diário da IA fica guardada e é respondida depois da meia-noite, quando a
  pausa termina sozinha. Toda falha da Anne vira aviso prioritário no Atendimento.
- A06: as operações de agenda do escritório passam por uma trava única (uma linha fixa em `projuris_base`). A
  reserva provisória é recusada quando o Google Agenda não responde, porque sem ele não dá para conferir o horário.
- A04: o aviso vai para o número do segredo `MANAGER_AVISO_ROTINAS_WHATSAPP`, que a equipe ainda precisa escolher
  (sugestão: o número do Fernando, que o Atendimento já trata como da equipe). O aviso respeita o WhatsApp desligado e
  não depende do modo de teste. Com as duas rotinas paradas e nenhuma mensagem chegando, ninguém consegue avisar.
- A19: pastas já criadas não mudam de nome. Pasta que o Drive não criou no Trato feito fica pendente, o monitor tenta
  de novo e a equipe recebe aviso prioritário depois de 1 hora. O botão "Criar pasta agora" fica na ficha. Conferido
  na demonstração: com o Drive fora, a mensagem de erro sai com ponto duplicado ("não conectado.)."). Esse texto é de
  antes da etapa e fica para a A12.
- A20: só a mensagem oficial 05 conferida pelo servidor deixa a Anne na coleta. Qualquer outra mensagem da equipe
  continua marcando que a equipe assumiu.

Fim da etapa 3 (A14 + A15 71a453a, A25 37e3404, A12 a058c18, A21 af6d2bb e d73822f, A18 14d8022, A30 b4ab7ff):
2.311 testes passaram, sem falha esperada (o teste do hash da A14 virou teste normal). Checagem de tipos e build ok.
Conferidos na demonstração local: Configurações ("Serviços do sistema"), Integrações e Protocolo (A12), a aba ProJuris
do Atendimento com vínculo confirmado, com sugestão e com o botão "Vincular cadastro" (A18), e a tela Andamentos com o
bloco do ProJuris e o aviso enviado com o canal desligado (A30).

Escolhas feitas na etapa 3, para a revisão:
- A14 + A15: enquanto o SQL da A14/A15 não for aplicado no painel, as regras antigas do banco continuam valendo.
  A administração continua sem poder aprovar auditoria e protocolo (regra de antes, não mudou).
- A25: a cota diária da IA jurídica é de 80 chamadas sem configuração. Se o banco não responder na hora de contar, a
  chamada segue (o escritório não fica sem IA por falha de contagem) e o erro fica no log.
- A12: os botões "Simular" do Protocolo só aparecem com o canal do Atendimento desligado. O tocador falso da gravação
  saiu; a duração continua.
- A21: "sem efeito… redesigno para…" agora guarda a data nova em vez de cancelar. A resposta automática de andamento
  (desligada por padrão) manda esse caso para a equipe em vez de dizer "cancelamento". Os textos T04, T11.2, T12.2 e
  T12.3 continuam desligados até a D07.
- A18: a cópia do ProJuris aparece só para a advogada sênior e a administração, porque é a regra do banco. Para a
  atendente ver, é preciso mudar uma permissão (decisão da Dra., junto com a A11). A sugestão de vínculo pelo telefone
  usa só o telefone principal, o único que a cópia guarda; quem confirma é sempre a sênior ou a administração. O
  ProJuris não tem campo de homologação.
- A30: o aviso de andamento sai como mensagem da equipe, então a conversa passa para a equipe e a Anne fica pausada
  nela, como em todo envio pelo Atendimento. Registros marcados como avisados antes de 08/12/2026 eram simulações e a
  tela diz isso. Com o canal desligado, o aviso fica registrado como simulado e, para avisar de verdade depois, a equipe
  escreve pelo Atendimento.

Fim da etapa 4 (A11 6d710f0 e cb614de, A22 011225d, A16 f3c10fa, A17 af4120f, A45 a1d3c64): 2.373 testes passaram,
sem falha esperada. Checagem de tipos e build ok. Conferidos na demonstração local: Auditoria com "Devolver", "Pedir
documentos", a fila de revisão e a aba Histórico, e Produção com o aviso de devolução (A16); "Pedir ao cliente" na
Produção e na Auditoria, com o canal desligado (nada marcado, aviso na tela) e com a marca "pedido em" ao lado do item
(A17); o bloco "Gargalos e produtividade" no Painel (A45).

Escolhas feitas na etapa 4, para a revisão:
- A11: o sistema não tem tela de papéis. Antes do SQL, os papéis precisam estar certos em `user_roles` (o Fernando como
  advogado_junior; quem tem só "atendente" vê só o Atendimento). Mensagens prontas, treinamento e automações passam a
  ser do escritório, iguais para todos. O júnior passa a ler a ficha do ProJuris. A "conta master" saiu: a conta do
  escritório é a que tem a entrada do WhatsApp aberta. A atendente não vê as telas do caso, mas a área de trabalho do
  escritório continua legível pela API para quem tem login; fechar isso pede uma mudança de permissão no banco
  (decisão da Dra.).
- A11 (salvamento): duas pessoas no mesmo caso não apagam o trabalho uma da outra. O salvamento junta campo a campo; se
  as duas mudaram o mesmo campo, nada é salvo e a tela pede para recarregar.
- A22: os campos do processo na resposta do ProJuris ainda não foram conferidos numa leitura real. A leitura leva até
  20 segundos e a cópia pode ter uns 30 a 35 minutos.
- A16: "Pedir documentos" põe os documentos no checklist, então a aprovação do checklist e a da minuta precisam ser
  refeitas. Devolve quem valida (júnior e sênior); a administração continua sem validar e sem devolver.
- A17: o texto do pedido é o "Lembrete de faltantes (proposto)", ainda sem aprovação (D07); quem envia confere o texto
  antes. O pedido sai como mensagem da equipe e pausa a Anne naquela conversa, como todo envio da equipe. Com o canal
  desligado, nada é marcado como pedido.
- A45: as definições (7 dias para "parado", janela de 30 dias, o que conta por pessoa) são proposta. Os casos atuais
  aparecem "sem data" até o próximo avanço de etapa, porque a data antiga não existe. As contagens por pessoa aparecem só
  para sênior e administração.

Fim da etapa 5 (A28 9c618d9, A27 b9f2e3c, A07 b546ab7; A37 sem código): 2.403 testes passaram, sem falha esperada.
Checagem de tipos e build ok. Conferidos na demonstração local: Treinamento de IA com a versão salva pela sênior, a
proposta do júnior com o aviso de aprovação e a aprovação nas Versões, e "Regras do sistema" com os 6 prompts (A28);
Teses e provas com "Trazer do prompt atual" em Civil / alimentos, a minuta com a tese "Da base" e as provas, e a
Auditoria com a conferência da área sem travar a validação (A27); a ficha do cliente com "Exportar dados (LGPD)", o
arquivo baixado e a linha do aviso de gravação na aba Consulta, nos dois estados (A07). "Teste com a Anne" não roda na
demonstração (não há chave do Claude).

Escolhas feitas na etapa 5, para a revisão:
- A28: a Dra. e a administração salvam e a versão vale na hora; o resto da equipe propõe. Uma proposta feita sobre uma
  versão que já mudou não pode ser aprovada (é preciso abrir de novo). A lista "pode dizer" do Charter não foi criada
  na tela; está como decisão no Charter. Quem tem login da equipe ainda grava a área de trabalho direto pela API
  (mesma situação da A02 e da A11).
- A28 (Charter): `docs/PROMPT_CHARTER.md` é rascunho v0.1, escrito só com as regras que já valem. Ficam para a Dra.:
  aprovar a v1.0, a lista do que a Anne pode dizer, a análise automática de documentos e quem mais aprova.
- A27: a base começa vazia; nada de tese pronta. O único ponto de partida é Civil / alimentos, copiado do prompt que já
  existe. Os itens da área não travam a validação (as 16 categorias continuam sendo a trava); travar é decisão da Dra.
  O comportamento com o modelo real ainda não foi visto.
- A07: o aviso só é registrado com o recibo do WhatsApp; com o canal desligado a aba Consulta continua dizendo "não
  registrado". A exportação é um JSON com tudo o que o MANAGER ADV guarda, com a lista de arquivos (sem o conteúdo
  deles). A exclusão e a chave da análise automática de documentos não foram feitas: esperam a Dra.
- A37: nada feito; volta com o contrato e a credencial do JusBrasil.

Fim da etapa 6 (A23 e A24 d865e56, registro 386b10a; A41 e A35 sem código): 2.410 testes passaram, sem falha
esperada. Checagem de tipos e build ok. Conferidos na demonstração local: a "Conferência pelo CPF" na aba ProJuris com
CPF inválido (botão travado e o motivo), com o ProJuris sem credenciais ("não está configurado", nada inventado) e com
um resultado "não encontrado" e os dados para copiar; no Protocolo, "Conferir no ProJuris" com um número que está na
cópia (caso ligado ao processo, cliente do vínculo conferido) e com um que não está.

Escolhas feitas na etapa 6, para a revisão:
- D02 em "só leitura": nada é gravado no ProJuris. A equipe continua cadastrando cliente, processo e etapas lá.
- A23: "não encontrado" só quando a busca pelo CPF não devolve nenhum cadastro; qualquer dúvida pede conferência. A
  conferência não roda sem CPF válido, e no Trato feito o CPF costuma chegar depois, com os documentos base. Os campos
  da resposta da busca (o CPF de cada cadastro) ainda não foram vistos numa leitura real; se a resposta não trouxer o
  CPF, o resultado será sempre "a conferir", nunca um "não encontrado" falso.
- A24: a conferência usa a cópia do ProJuris, não a API ao vivo (a busca de processo pelo número não está confirmada na
  API). Um processo recém-cadastrado só aparece depois da próxima leitura da carteira em Clientes.
- A41: o catálogo inteiro da API foi lido (baixado com autorização). A API não gera contrato preenchido a partir de
  modelo; a saída é um modelo no MANAGER ADV, que depende do modelo aprovado e da decisão da Dra.

Fim da etapa 7 (A31 ff9044f; A42 7476368, 6584198 e edbd50b; A48 11c7c86 e 92600cf): 2.417 testes passaram, sem falha
esperada (7 a mais que na etapa 6: entraram os da A31 e saíram os do motor paralelo e do adaptador do Telegram).
Checagem de tipos e build ok. Conferido na demonstração local: a lista do Atendimento com as conversas e a conversa
aberta (cabeçalho, mensagens, compositor e painel do cliente), sem erro no console. A A31 é só do servidor e não tem
como ser vista na demonstração; a conferência dela fica para depois de publicar (seção A31).

Escolhas feitas na etapa 7, para a revisão:
- A31: o modo protegido vale assim que publicar. A análise da conversa só vai para depois da resposta fora da coleta e
  com a checklist vazia; a identificação rigorosa da consulta processual nunca usa o índice gravado; a leitura ao vivo
  do ProJuris no turno tem 20 s, e passar disso tem o mesmo tratamento de uma falha.
- A42: o Telegram agora recusa o envio. Se a configuração do canal em produção ainda estiver em "telegram", nada sai até
  alguém escolher o WhatsApp em Canal e Agente (antes saía pelo bot, contra o que a tela dizia). A "Simular autuação"
  e o quadro "Conexão n8n" ficaram, porque tirá-los é tirar tela.
- A48: o `processarAna` ficou inteiro (motivo na seção A48). Observação, sem mudança: o código do envio vai também no
  pacote do navegador (sem segredo, as variáveis do servidor chegam vazias). Isso já acontecia antes da divisão,
  conferido com o build do commit anterior; tirar exige mexer na forma como a tela importa as funções do envio.

## Roteiro do painel do Lovable

Estes passos são feitos por quem tem acesso ao Lovable. Ninguém cola segredo no chat. As consultas abaixo só leem
dados. Rode no editor SQL do Lovable Cloud, ou peça no chat do Lovable para executar e mostrar o resultado.

### A10. Backup e armazenamento (fazer primeiro)
1. Confira no Lovable Cloud se há backup automático do banco e com que frequência. Anote também se existe
   restauração para um momento específico.
2. Confira se o armazenamento de documentos é privado:
   ```sql
   select id, public, file_size_limit from storage.buckets order by id;
   ```
   O `case-documents` precisa estar com `public = false`.
3. Anote a resposta neste arquivo. Nenhuma mudança no banco entra antes disso.

### A01. Contas e cadastro
1. Liste as contas e os papéis. O resultado tem e-mails, então fica só com a equipe:
   ```sql
   select u.email, u.created_at, u.last_sign_in_at, coalesce(array_agg(r.role) filter (where r.role is not null), '{}') as papeis
   from auth.users u left join public.user_roles r on r.user_id = u.id
   group by u.id order by u.created_at;
   ```
2. A Dra. marca quais contas são da equipe. As outras só são removidas depois dessa lista aprovada.
3. Guarde a função atual de conta nova. Se ela for diferente da migração 0000, o texto guardado é o que desfaz:
   ```sql
   select pg_get_functiondef('public.handle_new_user'::regproc);
   ```
4. Aplique `docs/sql/A01_cadastro_fechado.sql`. A partir daí uma conta só é criada se o e-mail estiver em
   `acesso_liberado`, e conta nova não recebe mais os casos de demonstração (A13). Quem já tem conta não é afetado.
   Para desfazer, use `docs/sql/A01_cadastro_fechado_desfazer.sql`.
5. Para liberar uma pessoa nova antes do primeiro login dela:
   ```sql
   insert into public.acesso_liberado (email, papel, observacao) values ('pessoa@exemplo.com', 'atendente', 'Nome');
   ```
6. Desligue também o cadastro de novos usuários por e-mail nas configurações de autenticação do Lovable Cloud. Se não
   achar a opção, peça no chat do Lovable: "Desative o cadastro público de novos usuários (sign up) no Auth. Não
   altere os usuários existentes nem o login com Google."
7. Confira:
   - o login com Google da Dra. continua entrando;
   - uma conta Google que não está na lista recebe "Este e-mail ainda não tem acesso ao MANAGER ADV";
   - `select has_table_privilege('authenticated', 'public.acesso_liberado', 'SELECT');` devolve `false`.

Na tela, o "Não tem conta? Cadastre-se" saiu. O botão "Continue with Lovable" ficou, porque não se sabe se alguém da
equipe entra por ele; com o SQL aplicado, ele também só entra com e-mail liberado.

### A03. Permissões das funções do banco
Esta consulta mostra quais funções com acesso privilegiado podem ser chamadas por visitante (`anon`) e por conta logada
(`authenticated`):
```sql
select p.proname as funcao, r.papel, has_function_privilege(r.papel, p.oid, 'EXECUTE') as pode_executar
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
cross join (values ('anon'), ('authenticated')) r(papel)
where n.nspname = 'public' and p.prosecdef
order by 1, 2;
```
1. Rode a consulta acima e guarde o resultado.
2. Aplique `docs/sql/A03_permissoes_auditoria.sql`. Para desfazer, use `docs/sql/A03_permissoes_auditoria_desfazer.sql`.
3. Rode a consulta de novo. O esperado: `anon` sem execução em nenhuma linha; `authenticated` sem execução em
   `material_revision`, `material_approved` e `destino_canal`, e com execução nas outras que o sistema usa.
4. Na tela, aprove um checklist de teste ou abra o Painel e confira se a aprovação e o status continuam aparecendo.
5. Confira se o registro passou a mostrar quem está logado:
   ```sql
   select criado_em, ator, perfil, acao, usuario_id from public.audit_log order by criado_em desc limit 10;
   ```

Antes do SQL, o servidor já deixou de usar o autor que a tela manda (`registrarAuditoria`). Depois do SQL, o banco
grava o nome e os papéis de quem está logado em qualquer chamada feita com o login de uma pessoa. As chamadas da
Anne, das rotinas e do webhook continuam com o autor de sempre.

### A04. Rotinas agendadas
1. Abra Lovable → More → Database → Manage → Jobs. Os dois jobs abaixo precisam existir e estar ativos:
   - `monitorar-ana`: `POST https://atendimento-legal-desk.lovable.app/api/public/atendimento/monitorar-ana`, a cada 5 min;
   - `automacoes-operacionais`: `POST https://atendimento-legal-desk.lovable.app/api/public/atendimento/automacoes-operacionais`,
     a cada 1 min.
2. Se o banco usar `pg_cron`, estas consultas mostram os jobs e as últimas execuções:
   ```sql
   select jobid, jobname, schedule, active from cron.job order by jobid;
   select jobid, status, start_time, left(return_message, 120) from cron.job_run_details order by start_time desc limit 20;
   ```
3. O job de 1 min só é criado com autorização no momento, porque a partir dele as confirmações e o relatório saem de
   verdade. O texto para pedir a criação no chat do Lovable está em `docs/AUTOMATIONS_ARCHITECTURE.md`, seção 9.
4. Sem o job de 1 min, o monitor de 5 min continua cuidando da confirmação e do relatório.
5. Aviso fora da tela (A04): crie o segredo `MANAGER_AVISO_ROTINAS_WHATSAPP` com o celular da equipe que deve receber
   o aviso, no formato 55 + DDD + número (até 3, separados por vírgula). Use só número da equipe: o Atendimento passa a
   ignorar as mensagens que chegam dele, como já faz com o número do Fernando. Sem o segredo, a parada continua só na
   tela e no registro de auditoria. O painel Integrações → Automações críticas mostra o final do número configurado.
6. Teste do aviso, num horário calmo, longe das 09h e das 16h: pause o job `monitorar-ana` por 20 minutos. Com o job de
   1 min ativo, o aviso chega em até 1 minuto depois dos 15 minutos; sem ele, chega quando o WhatsApp do escritório
   receber alguma mensagem. Reative o job: chega a mensagem "voltou a rodar".

O que o código faz desde a A04: o job de 1 min confere o monitor de 5 min, o monitor confere o job de 1 min e o
webhook do WhatsApp confere os dois (no máximo uma vez a cada 5 minutos). Rotina que nunca rodou não gera aviso. O
aviso sai uma vez por parada e por número; falha temporária do UltraMsg tenta de novo até 3 vezes, e envio sem
resposta do UltraMsg nunca é repetido. Com as duas rotinas paradas e nenhuma mensagem chegando, ninguém consegue
avisar: esse caso continua só na tela.

### A33. Acesso por assistentes externos (MCP)
O endereço `/mcp` deixa um assistente de fora (ChatGPT, Claude e outros) ler nomes de clientes e checklists com o
login de quem autorizou. Desde a A33, só a advogada sênior e o admin conseguem usar as ferramentas; as outras contas
recebem a recusa. Não se sabe se alguém usa isso hoje. Se a Dra. decidir desligar de vez, basta criar o segredo
`MANAGER_MCP_DESLIGADO` com o valor `1` nos segredos do Lovable Cloud. Nenhum código precisa ser publicado para isso.

### A32. Webhook do WhatsApp
O que mudou no código (sem mudança no banco):
- todo evento do UltraMsg precisa trazer a instância certa. Se depois da publicação as mensagens pararem de chegar
  e o registro mostrar `webhookRecusado`, crie o segredo `ULTRAMSG_INSTANCIA_OPCIONAL` com o valor `1` no Lovable
  Cloud: volta ao comportamento anterior sem publicar código;
- número estrangeiro só é reconhecido com todos os dígitos iguais;
- contato novo acima de 30 na última hora ou de 150 no dia abre a conversa com a equipe, em modo Humano e com aviso,
  e a Anne não responde. Os limites mudam com os segredos `ANNE_LIMITE_CONTATOS_HORA` e `ANNE_LIMITE_CONTATOS_DIA`.

Troca do segredo do webhook (fazer num horário calmo, longe das 09h e das 16h):
1. Gere um texto aleatório novo, com pelo menos 32 caracteres.
2. No Lovable Cloud, troque o valor do segredo `ULTRAMSG_WEBHOOK_SECRET` pelo novo.
3. No painel do UltraMsg, troque o endereço do webhook para o mesmo endereço com `?s=` seguido do valor novo.
4. Mande uma mensagem de teste ao WhatsApp do escritório e confira se ela aparece no Atendimento.
O segredo nunca é colado no chat nem em documento.

Teto diário de envios: não foi criado um contador próprio. O que limita os envios automáticos hoje é o limite de
contatos novos, o orçamento diário de IA (1.500 chamadas) e o número de consultas do dia. Um contador próprio pede
uma tabela nova; fica para decisão se a Dra. quiser.

### A14 + A15. Aprovações jurídicas e etapas do caso
O código da etapa 3 já corrige, sem mexer no banco: a confirmação da sênior encontra a auditoria aprovada (o CNJ, o
recibo e a data entram depois e não mudam mais a conta), o Painel da sênior mostra as checklists aprovadas de verdade, o
arquivo recebido pelo WhatsApp não some quando alguém salva a Produção, e cada etapa do caso é gravada no evento que a
comprova. O banco precisa do SQL para que a aprovação pare de cair sozinha:
1. Depois da A10 e da A03, rode a conferência 1 do fim de `docs/sql/A14_A15_aprovacoes_e_etapas.sql` (só leitura) e
   guarde o resultado.
2. Aplique o arquivo inteiro numa execução só. Ele roda numa transação: entra tudo ou nada.
3. Rode as conferências 1 e 2 de novo. Todo "true" de antes continua "true"; pode aparecer "true" novo onde quem aprovou
   foi o admin. A conferência 2 mostra quantas aprovações foram copiadas para a versão nova.
4. Para desfazer: `docs/sql/A14_A15_aprovacoes_e_etapas_desfazer.sql`. Aprovação feita depois da aplicação deixa de
   valer com a regra antiga, e o advogado aprova de novo.

Até o SQL ser aplicado, a Auditoria IA ainda derruba a aprovação da minuta (regra antiga do banco). Nesse caso a etapa
"Auditoria humana" não é gravada e aparece o aviso "A etapa do caso não foi atualizada", com o motivo do banco.

### A25. Limite diário da IA jurídica
Gerar minuta, Auditoria IA e o teste do Treinamento contam juntos numa cota diária do escritório, separada da cota da
Anne. Sem configuração, são 80 chamadas por dia (dia de São Paulo). Para mudar, crie no Lovable o segredo
`IA_JURIDICA_LIMITE_DIARIO` com o número inteiro desejado. Ao bater o limite, a tela diz "Limite diário da IA
jurídica atingido" e nada é alterado no caso. Se o banco não responder na hora de contar, a chamada segue e o erro fica
no log `ia_juridica_cota`.

Cada chamada para em 4 minutos. Arquivo que a IA não lê (ZIP, áudio, planilha, foto HEIC, arquivo grande demais ou
inacessível) aparece num aviso na tela depois da minuta ou da auditoria, para conferir à mão. Word, OpenDocument e
texto entram como texto; PDF e imagem continuam indo como arquivo.

### A21. Andamentos e avisos de audiência e perícia
Nada a configurar no painel. Depois da publicação, o monitor de 5 minutos passa a sincronizar os andamentos a cada
10 minutos, até 10 processos por vez e no máximo 12 segundos, com o processo de audiência ou perícia mais próxima
primeiro. Antes eram 3 processos a cada 30 minutos. Na tela Automações, no monitor das automações, a linha
"Andamentos do ProJuris" mostra quantos foram sincronizados e quantos ficaram para a próxima rodada ("restantes").
Se as outras etapas do monitor começarem a ficar adiadas com frequência, reduza o lote; o número fica em
`LIMITE_ANDAMENTOS_POR_RODADA`.

Os textos ao cliente de lembrete e confirmação (T04, T11.2, T12.2, T12.3) continuam desligados até a decisão D07.

### A18. Coluna ProJuris do Atendimento
Nada a configurar no painel. Na conversa, a aba ProJuris passa a mostrar primeiro o que a cópia do ProJuris tem para
aquele cliente: cadastro vinculado, processos, últimos andamentos e a hora de cada leitura. Depois vêm as audiências e
perícias registradas e, separados, os registros lançados no próprio MANAGER ADV. A cópia aparece para a advogada
sênior, a administração e, desde a A11, o advogado júnior (só leitura). A atendente não vê, pela decisão da Dra. de
08/12/2026 (só o Atendimento, sem a carteira do ProJuris). Conversa sem vínculo mostra o cadastro encontrado pelo CPF ou pelo
telefone, quando só um cadastro confere, e o botão "Vincular cadastro"; o servidor confere de novo antes de gravar.
O ProJuris não tem campo de homologação: "Homologado" continua vindo só dos registros do MANAGER ADV.

### A30. Tela Andamentos ligada ao ProJuris
Nada a configurar no painel. A tela Andamentos ganha, no topo, o bloco "Andamentos no ProJuris": os 10 andamentos
públicos mais recentes de cada processo do cliente, lidos da cópia do ProJuris, com a hora da leitura (só para a
advogada sênior e a administração, a mesma regra da A18). As movimentações registradas à mão continuam abaixo.
"Avisar o cliente" agora envia de verdade pelo WhatsApp do escritório, como mensagem da equipe, depois que quem envia
marca que conferiu o texto com o andamento original. A conversa passa para a equipe, como em todo envio pelo
Atendimento. O mesmo andamento nunca é avisado duas vezes, e a tela mostra se o aviso saiu (com o recibo do UltraMsg),
se ficou incerto (conferir no Atendimento) ou se falhou. Os registros marcados como avisados antes de hoje dizem que o
envio era só simulado.

### A11. Equipe nos mesmos casos (login próprio para cada pessoa)
O código já funciona dos dois jeitos: sem o SQL, cada login continua com a própria conta, como hoje. Com o SQL, os
casos, o checklist, a área de trabalho, os arquivos, as aprovações, a cópia do ProJuris e as configurações do escritório
ficam numa conta só, a "conta do escritório", que é a conta onde a entrada do WhatsApp está aberta. Cada pessoa entra
com o próprio login e trabalha nela conforme o papel. Quem aprovou, enviou ou alterou continua sendo a própria pessoa.
1. Antes de tudo: A10 (backup), A01, A03 e A14/A15 aplicados.
2. Rode a conferência 1 do fim de `docs/sql/A11_equipe_nos_casos.sql` (só leitura). Ela lista as contas, os papéis e
   onde a entrada do WhatsApp está aberta. O sistema não tem tela de papéis: acerte-os na tabela `user_roles`, pelo
   editor SQL ou pedindo no chat do Lovable, **antes** de aplicar:
   - quem tem só "atendente" vai ver só o Atendimento (decisão da Dra.);
   - o Fernando precisa de "advogado_junior" para Produção, Auditoria e Andamentos;
   - a entrada do WhatsApp precisa estar aberta em uma conta só, de sênior ou administração (a da Dra.).
3. Aplique o arquivo inteiro numa execução só. Ele roda numa transação e para com erro se a entrada não estiver aberta
   em exatamente uma conta de sênior/administração.
4. Rode as conferências 2 e 3. A 2 mostra a conta escolhida. A 3 lista casos que ficaram em outras contas: o SQL não move
   nada sozinho; a Dra. decide caso a caso.
5. Entre com um login de júnior e confira: Painel e Produção mostram os casos do escritório; a aprovação da auditoria
   grava o júnior como quem aprovou. Entre com um login só de atendente: só o Atendimento aparece.
6. Para desfazer: `docs/sql/A11_equipe_nos_casos_desfazer.sql`. Os dados não saem do lugar; cada login volta a ver só a
   própria conta.

Observação: a atendente continua podendo ler, pela API, a área de trabalho do escritório (o Atendimento precisa dela
para mensagens prontas e anexos). As telas e as funções do servidor a bloqueiam no resto.

### A11b. Conta própria do Luis com acesso administrativo (11/12/2026)
Depois da A11. Dá à conta do Luis (`lipecrivellaro468@gmail.com`) o papel `admin` no escritório e reserva a aprovação
jurídica de checklist e minuta a advogado. Roteiro completo, conferências e como desfazer em
`docs/ACESSO_ADMINISTRATIVO_2026-12-11.md` (seção 5); SQL em `docs/sql/A11b_acesso_administrativo.sql`. Só com
autorização da Dra.

### A22. Agenda do ProJuris no Painel
Nada a configurar no painel. Depois da publicação, o monitor de 5 minutos lê a agenda geral do ProJuris a cada 30
minutos (só leitura, no máximo 20 segundos) e guarda uma cópia. A leitura não roda logo depois de um ciclo em que outras
etapas ficaram para depois, para não atrasar o resto do monitor. O Painel mostra o bloco "Agenda do ProJuris" com essa
cópia e a hora da leitura; passando de 75 minutos, avisa que a leitura está atrasada. A primeira leitura aparece até
30 minutos depois da publicação. Na tela Automações, no monitor das automações, a linha "Prazos e compromissos do ProJuris para o Assessor" mostra quantos itens foram lidos.
Para conferir: compare três ou quatro itens com a agenda do próprio ProJuris (data, hora e tipo). Os campos do
processo ainda não foram conferidos numa resposta real; se o número do processo não aparecer, a tarefa continua na
lista, só sem ele. Se as outras etapas do monitor começarem a ficar adiadas, avise: o intervalo pode subir.

### A16. Revisão do júnior
Nada a configurar no painel e nenhum SQL novo (usa o da A11). Para conferir com um caso de teste:
1. Na Produção, com checklist e minuta aprovados, use "Enviar à auditoria". Quem revisa recebe um aviso na tela (só a
   pessoa designada na fila de Aprovações, se houver) e o caso aparece em "Fila de revisão" na Auditoria e como
   "Revisão pendente" no Painel.
2. Na Auditoria, com o login do júnior, use "Devolver" e escreva as instruções. O caso volta para a Produção, com o
   aviso no alto e as instruções.
3. Na Produção, corrija, refaça as aprovações que a tela pedir e envie de novo.
4. Na Auditoria, valide. A aba "Histórico" mostra devolução, reenvio e validação, com quem fez cada passo.
"Pedir documentos" põe os documentos no checklist do caso como pendentes; como o checklist muda, a aprovação dele
precisa ser refeita depois que os documentos chegarem. O pedido ao cliente é a A17.

### A17. Pedir documentos ao cliente
Nada a configurar no painel e nenhum SQL novo. O botão "Pedir ao cliente" fica no checklist de provas da Produção e
nas pendências da Auditoria. O texto vem do modelo "Lembrete de faltantes (proposto)" de Mensagens prontas, o mesmo dos
lembretes automáticos da coleta, que continua esperando a aprovação da Dra. (D07); por isso a tela diz que o texto é
proposto e pede a conferência de quem envia. Quando a Dra. aprovar ou mudar o texto, basta ajustar esse modelo. O
pedido sai como mensagem da equipe: a conversa passa para a equipe e a Anne fica pausada, como em todo envio da equipe.
Para conferir: num caso de teste com número de teste, peça dois documentos; a mensagem aparece na conversa do
Atendimento e os dois itens ficam com "pedido em" e a data. Com o canal desligado, nada é marcado.

### A45. Gargalos e produtividade
Nada a configurar e nenhum SQL novo. O bloco "Gargalos e produtividade" fica no Painel, abaixo da Carteira de casos. As
definições são proposta para a Dra. aprovar ou mudar (prazo de 7 dias para "parado", janela de 30 dias, o que conta por
pessoa); todas estão em `src/lib/produtividade.ts`.
- Gargalo: a data de entrada na etapa só existe para caso que avançou depois desta versão. Os casos atuais aparecem
  como "sem data" até o próximo avanço; não há como saber a data antiga sem inventar.
- Por pessoa (só sênior/admin): aprovações com quem aprovou (as antigas sem esse registro ficam de fora, com a contagem
  à vista), mensagens com o nome de quem enviou (sem a Anne, as regras e o importado do celular) e devoluções e pedidos
  de documentos da auditoria. A tabela mostra contagens; não é avaliação de desempenho.
Para conferir: avance um caso de teste de etapa e veja a etapa com "0 dias" no bloco; aprove uma checklist e veja a
contagem da pessoa subir na próxima atualização do Painel (a cada minuto).

### A28. Governança do Treinamento de IA
Nada a configurar no painel e nenhum SQL novo. Depois da publicação:
- a Dra. (sênior) e a administração continuam salvando as orientações como antes, e a versão vale na hora;
- o Fernando e as demais pessoas da equipe passam a propor; a versão aparece em Treinamento de IA → Versões, com o aviso
  "aguardando aprovação", e só vale depois que a Dra. ou a administração aprovar;
- versões salvas antes desta publicação ficam marcadas "sem registro de autor".
O rascunho do Charter está em `docs/PROMPT_CHARTER.md`, para a Dra. ler e aprovar.
Para conferir: com o login do Fernando, proponha uma frase nova; com o da Dra., aprove em Versões. Use "Teste com a
Anne" antes de aprovar. Numa conversa de teste, depois da aprovação, passe o mouse sobre "ANNE" na resposta: o código
deve ser o da versão aprovada. Limite conhecido: quem tem login da equipe ainda consegue gravar a área de trabalho
direto pela API, sem passar pela tela; fechar isso pede uma regra no banco (mesma situação da A02 e da A11).

### A27. Base jurídica por área (só a estrutura)
Nada a configurar no painel e nenhum SQL novo. A base começa vazia em todas as áreas; o conteúdo é da Dra.:
- em Treinamento de IA → Teses e provas, escolher a área, escrever as teses (título, quando se aplica, fundamento já
  conferido), a lista de provas e os itens de conferência, e salvar a versão da área;
- em Civil / alimentos, "Trazer do prompt atual" copia a lista de provas e a auditoria final do prompt que já existe,
  para revisar antes de salvar;
- quem não é sênior nem administração propõe, e a versão só vale depois da aprovação.
A partir daí, a minuta de um caso daquela área traz as teses e as provas indicadas (aba Teses e provas da Produção) e a
auditoria traz a conferência da área (abaixo das 16 categorias, sem travar a validação).
Para conferir: salve uma tese numa área, gere a minuta de um caso de teste dessa área e veja a tese marcada "Da base";
rode a auditoria e veja os itens da área preenchidos. Para a Dra. decidir: se os itens da área devem travar a
validação, como as 16 categorias.

### A07. LGPD: aviso de gravação e exportação dos dados (parte do sistema)
Nada a configurar no painel e nenhum SQL novo. Como combinado em 09/12/2026, entram o registro do aviso de gravação e a
exportação; a exclusão espera a regra da Dra.
- Aviso de gravação: a ação "Iniciar videochamada" do Atendimento já mandava "A chamada será gravada e transcrita."
  junto com o link. Agora, quando o WhatsApp devolve o recibo, o servidor grava na conversa quem enviou, quando e para
  qual consulta, e põe uma linha no registro de auditoria (`lgpd.aviso_gravacao`). Com o canal desligado ou com falha
  no envio, nada é registrado. A aba Consulta mostra o último aviso ou "não registrado".
- Exportação: na ficha do cliente (Clientes → abrir o cliente), "Exportar dados (LGPD)" baixa um arquivo JSON com
  todos os casos dele: conversa e dados do caso, estado do atendimento da Anne, checklist, aprovações jurídicas e o
  trabalho jurídico. Os arquivos (PDF, fotos, áudios) entram pela lista; o conteúdo fica no armazenamento do caso. Só a
  Dra. e a administração veem o botão, e o servidor confere de novo. Cada exportação fica no registro de auditoria
  (`lgpd.exportacao`). Nada é apagado.
Para conferir: num caso de teste com número de teste e consulta marcada, use "Iniciar videochamada" e veja na aba
Consulta "Aviso de gravação enviado em … por …"; com o login da Dra., exporte um cliente de teste e confira o arquivo.
Para a Dra. decidir: a regra de exclusão (o que a guarda profissional obriga a manter e o que pode sair a pedido do
cliente) e se a análise automática de documentos pela IA ganha uma chave para desligar. Nenhuma das duas foi feita.

### A37. JusBrasil
Bloqueada pelo contrato com o JusBrasil, como combinado em 09/12/2026. Nada foi feito; volta quando houver contrato e
credencial.

### Etapa 6 com a D02 em "só leitura"
Em 09/12/2026 a D02 ficou assim: nada é gravado no ProJuris por enquanto. O MANAGER ADV só lê. O cadastro do cliente,
do processo e das etapas continua sendo feito pela equipe no ProJuris.

### A23. Cliente já cadastrado no ProJuris? (só leitura)
Nada a configurar no painel e nenhum SQL novo. No Trato feito, o sistema busca no ProJuris, pelo CPF da conversa, se o
cliente já tem cadastro. É a mesma busca, só de leitura, que a consulta processual da Anne já usa. O resultado fica na
aba ProJuris do Atendimento, em "Conferência pelo CPF", e na linha do tempo da conversa. Pode dar:
- "Já cadastrado no ProJuris: nome (código). Não cadastre de novo.";
- "Nenhum cadastro com o CPF …": aparecem os dados da conversa (nome, CPF, celular, e-mail, endereço, RG) com o botão
  de copiar, para a equipe cadastrar no ProJuris à mão;
- "Mais de um cadastro com o CPF" ou "a busca trouxe cadastros, mas nenhum com o CPF igual": confira no ProJuris antes
  de cadastrar.
"Não encontrado" só aparece quando a busca não devolve nenhum cadastro, para não levar ninguém a cadastrar a mesma
pessoa duas vezes. Sem CPF válido na conversa a conferência não roda (no Trato feito o CPF costuma vir depois, com os
documentos base); quando o CPF chegar, use o botão "Conferir no ProJuris" da aba. A conferência é da sênior, do júnior e
da administração; quem faz o Trato feito sem esse papel não dispara a busca. O CPF fica só mascarado no registro.
Para conferir: num caso de teste com CPF válido de um cliente de teste que já existe no ProJuris, faça o Trato feito
(ou use o botão) e veja "Já cadastrado"; com um CPF de teste que não existe lá, veja "Nenhum cadastro".

### A24. Número do processo conferido no ProJuris (só leitura)
Nada a configurar e nenhum SQL novo. No Protocolo, o botão "Simular vínculo" (que não fazia nada) saiu. No lugar dele
entrou "Conferir no ProJuris": com o número CNJ completo, o sistema procura o processo na cópia do ProJuris guardada no
MANAGER ADV. Achado um único processo, o caso fica ligado a ele (código, número e hora da cópia) e a linha do tempo
registra. Com o vínculo do cliente confirmado, a tela também diz se o cliente da conversa aparece como cliente nesse
processo no ProJuris. Não achado: a tela pede para cadastrar o processo no ProJuris, atualizar a carteira em Clientes e
conferir de novo. A cópia guarda os processos ativos dos clientes da carteira, então um processo recém-cadastrado só
aparece depois da próxima leitura da carteira.
Para conferir: num caso de teste com o processo já cadastrado no ProJuris, atualize a carteira em Clientes, digite o
número no Protocolo e use "Conferir no ProJuris".

### A41. Contrato pelos modelos do ProJuris (registro do que a API oferece)
Nada foi construído. Em 09/12/2026 o catálogo público da API (`docs.projurisadv.com.br/ui/swagger.json`, 879
operações) foi baixado e lido inteiro, com a autorização da equipe. O que ele mostra:
- **A API não gera contrato preenchido a partir de modelo.** A seção "Modelo de Documentos" tem uma operação só,
  `POST /modelo-documento/gerar-documento-em-branco`, que cria um arquivo em branco (nome, descrição, tipo de arquivo e
  módulo ligado), sem dados do cliente. Nenhuma outra operação junta modelo e dados; os "gerar" restantes são
  relatórios e parcelas do financeiro.
- **"Contrato" na API é o cadastro financeiro do contrato** (`POST /contrato`: título, parcelas, reajuste, vigência,
  cobrança, partes), não o documento para o cliente assinar.
- Então a A41 fica com a outra saída prevista na auditoria: o modelo do contrato no próprio MANAGER ADV, preenchido com
  os dados do caso. Isso pede o modelo aprovado pela Dra. e a decisão dela; não foi feito.

O catálogo também mostra o que existiria se a Dra. autorizar gravar no ProJuris depois (D02). Nenhum campo vem marcado
como obrigatório, então o mínimo de cada cadastro só se confirma com um teste num registro de teste:
- pessoa: `POST /pessoa` (nome, CPF, tipo, telefone, e-mail, endereço, marca de cliente e um `codigoExterno` que
  serve para não duplicar), com `GET /pessoa/check-cpf-duplicado/{cpf}` e `GET /pessoa/fisica/cpf/{cpf}` para conferir
  antes;
- processo: `POST /processo-judicial` (números, envolvidos, área, vara, órgão, segredo de justiça, `codigoExterno`) e
  a ligação ao atendimento (`PUT /processo/{codigo-processo}/atendimento/{codigo-atendimento}`);
- busca de processo pelo número, só leitura: `GET /processo-numero/numero?numero=…` e o filtro `numeroProcesso` da
  consulta completa que o projeto já usa (`processo.consultaCompleta`). Com ela, a conferência da A24 poderia olhar o
  ProJuris ao vivo, e não só a cópia; o formato da resposta precisa ser conferido numa leitura real antes.

### A35. Etapas concluídas no ProJuris
Esperando: lançar etapas no ProJuris é gravação, e a D02 ficou em "só leitura". A API tem como fazer, se a Dra.
autorizar: `POST /andamento` (processo, descrição, data, tipo, privado e `codigoExterno` para não repetir) ou
`POST /tarefa`.

### A31. Turno da Anne dentro do tempo
Feito em quatro partes, sem o corte do histórico (a A08 foi reprovada):
- Medição: o registro `webhook_whatsapp` com `fase: concluida` passa a trazer o tempo de cada etapa (`etapasMs`:
  arquivo, drive, email, analise, anne), sem texto nem telefone. O registro `projuris_indice` diz de onde veio o índice
  de telefones do turno (`memoria`, `gravado` ou `leitura`) e quanto levou.
- Proteção da chamada: o trabalho do webhook também fica registrado no `waitUntil` do Workers. Se o UltraMsg desistir
  de esperar, o turno ainda tem até 30 s para terminar; antes era cortado na hora e só o monitor retomava, 90 s
  depois. Responder ao UltraMsg antes de processar ficou de fora: o trabalho teria só os 30 s do `waitUntil`, menos
  do que já tem hoje enquanto a chamada está aberta.
- Análise de documento depois da resposta, só antes da coleta e com o checklist vazio. Na coleta a Anne diz quais
  documentos faltam pelo checklist que a análise marca, e o modelo recebe o checklist; lá a ordem continua a mesma.
- Índice dos telefones do ProJuris gravado no banco: o monitor de 5 min monta o índice aos poucos (etapa
  "Índice dos telefones do ProJuris para a Anne identificar clientes") e o turno lê a versão gravada, em vez de ler
  todas as pessoas do ProJuris dentro da mensagem. Sem versão gravada de até 2 h, o turno lê ao vivo, como antes, mas
  com prazo de 20 s; passou disso, vale a reserva de sempre (a cópia de Clientes, com a regra da Dra. de 20/11/2026
  para contato novo). A identificação da consulta processual não usa a versão gravada.
- Tela do Atendimento: a lista de nomes do ProJuris, relida a cada 60 s, lia todas as conversas com o histórico
  inteiro só para achar os vínculos; agora lê só o vínculo de cada conversa, e só para quem pode ver os nomes. As
  conversas em si já eram lidas aos poucos desde 02/12 (tempo real e varredura do que mudou).

Chave para voltar ao modo anterior sem publicar código: crie o segredo `ANNE_TURNO_MODO_ANTERIOR` com o valor `1`
no Lovable. Ele desliga a proteção da chamada, a nova ordem da análise, a etapa do índice no monitor e o uso da versão
gravada (a leitura ao vivo volta a não ter prazo). A medição continua. Apague o segredo para voltar à A31.

Depois de publicar, num dia útil:
1. No monitor das automações (janela Automações do Atendimento, lista das etapas), a etapa do índice deve passar por
   "montando" e chegar a "gravado" em alguns ciclos. Falha seguida dela indica página do ProJuris lenta; o turno continua com a leitura ao vivo.
2. Nos registros do Lovable, procure `projuris_indice`: depois da primeira versão gravada, a fonte deve ser
   `gravado` ou `memoria`, quase nunca `leitura`.
3. Procure `webhook_whatsapp` com `fase: concluida` e compare `etapasMs.anne` com `posGravacaoMs`. Mensagem com
   `fase: gravada` sem a `concluida` correspondente é chamada cortada; isso deve ficar raro.
4. O aceite da auditoria (nenhuma mensagem sem resposta por corte em 7 dias) só se confere com esses registros.

### A42. Limpeza de código, simulações e segredos sem uso
O que saiu, sempre depois de conferir que nenhum código do sistema chamava:
- O motor paralelo da Anne (`ana-claude`): só testes o usavam. A Anne em produção usa `src/lib/atendimento/ana-rules.ts`;
  do pacote ficou só `src/lib/ana-claude/claude.server.ts`, a chamada ao Claude. Saíram junto o `prompt.ts` duplicado
  e o adaptador do Google Agenda por OAuth próprio. O teste de violência doméstica passou a conferir as mesmas 16
  situações nas regras da Anne em produção, e todas passam.
- 21 componentes de interface sem uso (acordeão, aviso, avatar, calendário, carrossel, formulário, tabela e outros), a
  página "em breve", um segundo `run-id.server.ts` duplicado, o adaptador "simulador", um contrato de integração
  preparatório e uma função de servidor sem chamador (`email.functions.ts`).
- Cinco ações simuladas do n8n sem botão que as chamasse (produção, jurisprudência, auditoria por IA, vínculo e etapa no
  ProJuris). Ficou a "Simular autuação" do Protocolo, que só aparece com o WhatsApp desligado (A12) e diz que nada
  vai ao tribunal, e o quadro "Conexão n8n" das Configurações, que diz "Não conectada"; tirar os dois é tirar tela, o
  que precisa da Dra.
- Telegram: a tela e a decisão de envio já diziam "retirado", mas uma configuração antiga em "telegram" ainda mandava a
  mensagem pelo bot. Agora o envio recusa e a configuração não aceita mais o Telegram. As conversas antigas continuam
  legíveis. A rota antiga do Telegram ficou: ela responde "retirado" a quem ainda chamar o endereço.
- Dados fictícios: as conversas de exemplo saíram de `src/lib/mock-data.ts` para `src/test/dados-ficticios.ts` (só os
  testes usam). O `mock-data.ts` ficou só com os tipos e as constantes das etapas; o nome do arquivo ficou, porque
  trocá-lo mexeria em mais de 200 arquivos. As sugestões de resposta de demonstração (uma delas prometia ganhar a
  causa) e a lista de frases de demonstração saíram; não tinham uso.

Segredos que nenhum código lê mais e podem ser apagados no Lovable (More → Secrets), depois de publicar:
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `ANA_CONVITE_EMAIL`,
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN_2` e `TELEGRAM_WEBHOOK_SECRET_2`. Confira o
nome antes de apagar: `GOOGLE_CALENDAR_API_KEY` e `LOVABLE_API_KEY` continuam em uso.

Dependências que ficaram sem uso com os componentes removidos (18): `@hookform/resolvers`, `react-hook-form`,
`@radix-ui/react-accordion`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-avatar`, `@radix-ui/react-context-menu`,
`@radix-ui/react-hover-card`, `@radix-ui/react-menubar`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-radio-group`,
`@radix-ui/react-slider`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`, `embla-carousel-react`, `input-otp`,
`react-day-picker`, `date-fns` e `vaul`. Não foram tiradas do `package.json`: o `bun.lock` precisa ser refeito pelo
gerenciador de pacotes, e nesta cópia de trabalho a pasta de pacotes é a mesma do checkout principal. Como nenhum
arquivo as importa, não entram no que é publicado. Para tirar, depois do merge, no checkout principal:
`bun remove @hookform/resolvers react-hook-form @radix-ui/react-accordion @radix-ui/react-aspect-ratio @radix-ui/react-avatar @radix-ui/react-context-menu @radix-ui/react-hover-card @radix-ui/react-menubar @radix-ui/react-navigation-menu @radix-ui/react-radio-group @radix-ui/react-slider @radix-ui/react-toggle @radix-ui/react-toggle-group embla-carousel-react input-otp react-day-picker date-fns vaul`,
e conferir o build antes de publicar.

### A48. Divisão dos arquivos grandes
- Tela do Atendimento: `src/routes/_authenticated/atendimento.tsx` tinha 99 mil caracteres e ficou com a rota, a lista
  e o carregamento (28 mil). A conversa aberta foi para `src/components/office/atendimento-conversa.tsx`, a linha da
  lista e o esqueleto para `atendimento-lista.tsx` e as preferências de tela para `atendimento-preferencias.ts`.
- Envio: o núcleo (regras comuns a todo envio, destino do WhatsApp, auditoria, envio da equipe e do sistema) saiu de
  `envio.functions.ts` para `envio-nucleo.ts`. As funções chamadas pela tela continuam em `envio.functions.ts`, e quem
  importava de lá continua importando de lá.
- O código não mudou: um script comparou as declarações de antes e de depois, texto a texto. Mudaram só as importações.
- `ana.server.ts` não foi dividido. Quase todo o arquivo é uma função só, `processarAna` (94 mil caracteres), e os
  blocos dela dividem dezenas de variáveis: o maior lê 66 e altera 17. Separar exigiria mudar a forma como esses valores
  passam de um passo do turno da Anne para outro, e isso já é mexer no comportamento dela, não só dividir arquivo. Fica
  para uma tarefa própria, com testes do turno inteiro antes e depois, se a Dra. quiser.

### A13. Casos de demonstração
Até a A01, cada conta criada recebia 5 casos fictícios. O Painel e a lista de Clientes da advogada sênior juntam os
casos de todas as contas, então esses casos aparecem misturados aos reais. Com o SQL da A01 aplicado, conta nova não
recebe mais nenhum. Os que já existem saem assim, com `docs/sql/A13_casos_demonstracao.sql`:
1. Depois do backup da A10, rode o passo 1 (só leitura). Ele lista os casos cujo nome e CPF são os de um caso de
   demonstração, com a conta, a etapa e quantas mensagens, aprovações e arquivos cada um tem.
2. A Dra. aprova a lista. Caso com mensagem, aprovação ou arquivo pode ter sido usado de verdade: confira antes.
3. Rode o passo 2 com os ids aprovados e guarde o resultado. É a cópia para desfazer.
4. Rode o passo 3 com os mesmos ids. O apagar confere de novo o nome e o CPF de demonstração, então um id colado por
   engano não é apagado. Se o banco recusar por causa de uma aprovação jurídica ligada ao caso, pare e confira com a
   Dra.
