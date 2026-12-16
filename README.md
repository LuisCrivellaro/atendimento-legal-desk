# Manager ADV — CS Lawyers | Advocacia

Sistema interno do escritório da Dra. Carolina Santos (Brasil • Dubai • Portugal). Ele acompanha o caso do primeiro contato do cliente até o andamento do processo, com revisão humana em cada etapa jurídica.

Uso exclusivo da equipe do escritório. Em 15/12/2026 este repositório está **público** no GitHub: não grave aqui dados de clientes, telefones nem credenciais. A mudança para privado espera autorização (`docs/MANAGER_ADV_AUDITORIA_2026-12-15.md`).

## Como o projeto é mantido

| Papel | Ferramenta |
|---|---|
| Desenvolvimento do código, testes e relatórios | Claude (claude.ai) |
| Versionamento e ponte entre Claude e Lovable | GitHub (este repositório) |
| Hospedagem, backend, login, banco, arquivos, conectores Google e segredos | Lovable Cloud |
| Publicação do site | Botão **Publicar** na Lovable, somente com autorização da Dra. |

O fluxo de uma alteração é sempre este:

1. O trabalho é feito numa branch, com testes, e entra no `main` sem reescrever o histórico.
2. A Lovable sincroniza o `main` sozinha.
3. Alguém com acesso clica em **Publicar alterações** na Lovable. Enviar ao `main` não publica o site. Segredo novo também só vale depois de publicar.
4. A equipe faz o teste real.

Código no repositório não muda o site publicado. Testes com serviços simulados também não comprovam o funcionamento externo: o teste real depois da publicação continua necessário.

> **Atenção:** nunca reescreva o histórico deste repositório (force push, rebase ou amend de commits já enviados). Nunca renomeie nem apague o repositório. Isso quebra a sincronização com a Lovable.

## Módulos

| Módulo | Rota | Situação |
|---|---|---|
| Assessor de prazos (painel) | `/` | Em uso |
| Atendimento + Anne | `/atendimento` | Em uso pelo WhatsApp (UltraMsg) |
| Produção de petições | `/producao` | Em uso (início manual) |
| Aprovações de minutas | `/aprovacoes` | Em uso |
| Auditoria (IA + advogado) | `/auditoria` | Em uso |
| Protocolo | `/protocolo` | Protocolo em tribunal **simulado** |
| Andamentos | `/andamentos` | Registro do escritório e andamentos lidos do ProJuris |
| Clientes | `/clientes` | Em uso |
| Contencioso | `/contencioso/processos`, `/contencioso/andamentos` | Só sênior e administração |
| Treinamento de IA | `/treinamento` | Em uso |
| Configurações | `/configuracoes` | Em uso |
| Integrações | `/integracoes` | Painel de status, somente leitura |

## Ana — assistente virtual do Atendimento

A Ana é uma assistente virtual, não advogada. Ela atende 24h, tira dúvidas gerais e cuida da agenda: oferece horários, marca, cancela e remarca a consulta inicial (online, gratuita, 30 minutos, com Google Meet).

- **IA:** Claude pela API da Anthropic, direto do servidor, com cobrança na conta de API do escritório. O modelo padrão está no código e pode ser trocado pela variável `ANA_MODELO`.
- **Identidade:** `src/lib/atendimento/ana-prompt.txt`.
- **Restrições:** `src/lib/atendimento/ana-restrictions.txt`.
- **Treinamento:** o conteúdo da tela Treinamento é acrescentado no servidor.
- **Segurança:** o Claude devolve apenas um JSON validado. Quem decide, revalida e executa qualquer ação é o servidor (`ana.server.ts`).
- **Canal:** WhatsApp, pela UltraMsg. O Telegram existe só como canal de teste, e um único canal fica ativo por vez. Contatos bloqueados nunca recebem resposta.
- **Grupos:** nenhum agente escreve em grupo, com uma exceção: o grupo interno EQUIPE CS, só para avisos da equipe (`src/lib/atendimento/canais/grupos.ts`).

### Regras de agenda

- Clientes novos: segunda a sexta, com início às 11h00, às 11h30 e, de 30 em 30 minutos, das 13h30 às 17h30. Nada começa entre 12h00 e 13h30.
- Clientes já cadastrados: sexta, 13h30 às 17h30.
- Cada consulta dura 30 minutos e o último início é às 17h30. Nunca em fins de semana ou feriados nacionais.
- Os horários oferecidos vêm do ProJuris, lidos na hora, e são lidos de novo antes de reservar. O Google Agenda recebe o evento com o link do Meet.
- Cancelamento só depois de uma pergunta com data e hora e de uma confirmação explícita do cliente.
- Remarcação cria o novo compromisso antes de excluir o antigo, com reversão em caso de falha.
- Retorno de cliente da casa: 30 minutos (`DURACAO_RETORNO`, decisão D2 pendente; o transcript fala em 15 a 20).
- Lembrete do dia às 08:00 (SIM/NÃO), sem mudança.
- **Confirmação 40 minutos antes** (texto oficial da Dra.): sai quando faltam de 40 a 30 minutos, só com recibo da reserva e contato liberado. Janela perdida ou Anne pausada geram aviso para a equipe, sem envio. "Ok" registra presença; "não", "vou atrasar" ou "preciso remarcar" nunca cancelam sozinhos. Detalhes em [`docs/AUTOMATIONS_ARCHITECTURE.md`](docs/AUTOMATIONS_ARCHITECTURE.md).
- **Agente de Confirmação** (início do dia, 3 horas antes e 30 minutos antes com o link): pronto e desligado por padrão. Ligado, substitui o lembrete das 08:00 e a confirmação de 40 minutos. Detalhes em [`docs/AGENTE_CONFIRMACAO_2026-12-15.md`](docs/AGENTE_CONFIRMACAO_2026-12-15.md).

As regras completas estão em [`src/lib/atendimento/ana-rules.ts`](src/lib/atendimento/ana-rules.ts) e em [`docs/ana-horarios-cancelamento.md`](docs/ana-horarios-cancelamento.md).

## Integrações

| Serviço | Situação |
|---|---|
| Anthropic (Ana) | ✅ Real, no servidor |
| Lovable AI Gateway (análise jurídica, minutas, auditoria) | ✅ Real, no servidor |
| Google Agenda | ✅ Real, pelo conector da Lovable (conta da Dra.) |
| Google Drive | ✅ Real, pelo conector da Lovable (pastas 1- Start, 2- Revisao, 3- Upload, 4- Andamento processual) |
| WhatsApp (UltraMsg) | ✅ Real, canal do atendimento |
| ProJuris | ✅ Real: agenda, cadastro de clientes, processos e andamentos |
| Telegram | 🧪 Canal de teste, desligado quando o WhatsApp está ativo |
| ZapSign, Mercado Pago, JusBrasil, Plaud, protocolo em tribunal | ❌ **Não implementados.** Existem telas, contratos e marcadores simulados |

Nada simulado deve ser apresentado como importação, envio, assinatura, cobrança ou protocolo real.

## Tecnologia

- TanStack Start v1, React 19, TypeScript, Tailwind 4, Vite 8, Vitest.
- Pacotes instalados com Bun (`bun.lock`).
- Execução no Cloudflare Workers. Por isso não há módulos nativos nem processos externos: o código usa apenas Web APIs e `fetch`.
- Backend Lovable Cloud (banco com regras de acesso por proprietário, login e armazenamento privado).

## Rodar no computador

```sh
bun install --frozen-lockfile   # instala exatamente as versões do lockfile
bun run dev                     # interface de desenvolvimento
bun x vitest run                # testes (referência: 3.230 testes em 204 arquivos em 15/12/2026)
bun x tsc --noEmit              # checagem de tipos
```

O sistema completo depende do backend e dos conectores da Lovable, que não funcionam fora dela.

Para ver as telas sem backend, existe uma demonstração que roda inteira no navegador, com dados fictícios e IA simulada. As instruções estão em [`tools/demo-navegador/LEIA-ME.md`](tools/demo-navegador/LEIA-ME.md).

## Estrutura principal

```
src/routes/_authenticated/     páginas protegidas pelo login
src/routes/api/public/         entradas externas (Telegram e WhatsApp), com autenticação do provedor
src/components/office/         telas e componentes do escritório
src/lib/atendimento/           Anne, agenda, canais, rotinas, Calendar e Drive
src/lib/projuris/              integração com o ProJuris
src/lib/legal/                 prompts e geração de peças (Visual Law, DOCX)
src/services/                  contratos de integrações futuras
src/test/                      testes automatizados
drizzle/migrations/            migrações históricas (não reaplicar em produção)
tools/demo-navegador/          demonstração sem backend
docs/                          relatórios e guias de continuidade
```

Não crie `App.tsx`, `src/pages` nem outro roteador. Não altere os clientes do backend gerados pela Lovable.

## Configuração

Aqui ficam somente os nomes. Os valores ficam no cofre de segredos da Lovable.

| Finalidade | Variáveis |
|---|---|
| Ana | `ANTHROPIC_API_KEY`, `ANA_MODELO` (opcional) |
| Gateway, Agenda e Drive | `LOVABLE_API_KEY`, `GOOGLE_CALENDAR_API_KEY`, `GOOGLE_DRIVE_API_KEY` |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` |
| WhatsApp | `ULTRAMSG_INSTANCE_ID`, `ULTRAMSG_TOKEN`, `ULTRAMSG_WEBHOOK_SECRET` |
| ProJuris | `PROJURIS_CLIENT_ID`, `PROJURIS_CLIENT_SECRET` |
| Aviso de banco fora do ar | `MANAGER_AVISO_ROTINAS_WHATSAPP` (número que recebe o aviso) |
| Desligamentos de emergência (valor `1`) | `ANNE_SECRETARIA_DESLIGADA`, `ANNE_AGENTE_CONFIRMACAO_DESLIGADA`, `ANNE_CONSULTA_PROCESSUAL_DESLIGADA`, `WHATSAPP_RESGATE_DESLIGADO`, `WHATSAPP_EXCLUSOES_DESLIGADA` |
| Endereço público | `PUBLIC_APP_URL` |
| Futuro (deixar vazio) | `ZAPSIGN_API_TOKEN`, `MERCADOPAGO_ACCESS_TOKEN` |

Para segredos:

- Nunca coloque segredos no código, no chat ou com o prefixo `VITE_`.
- O arquivo `.env.example` contém apenas os nomes.
- As chaves dos conectores da Lovable não são tokens do Google.

## Regras que não podem ser quebradas

- Casos, checklists e área de trabalho são privados por proprietário. Com o SQL da A11 aplicado (plano de 08/12/2026),
  o proprietário é a conta do escritório e a equipe trabalha nela com o próprio login, conforme o papel.
- Os papéis de acesso ficam apenas em `user_roles`. Ninguém promove a si mesmo.
- Aprovação jurídica é feita por advogado e validada no servidor. Qualquer mudança no material invalida a aprovação.
- Documentos originais nunca são alterados nem apagados.
- O início da Produção é sempre manual.
- Não alterar migrações, regras de acesso do banco, prompt, modelo, contrato JSON, canal ou agenda sem pedido explícito da Dra.
- Falha ou incerteza vai para revisão humana. Nunca se inventa autorização, recibo ou disponibilidade.
- Use somente dados fictícios em testes e demonstrações.

### Leia antes de alterar qualquer coisa

- [`AGENTS.md`](AGENTS.md): decisões técnicas e o motivo de cada uma.
- [`src/lib/atendimento/ana-rules.ts`](src/lib/atendimento/ana-rules.ts): regras da Anne aplicadas pelo servidor.
- [`AI_HANDOFF.md`](AI_HANDOFF.md): estado atual e próximos passos.
- [`docs/CONTINUAR-NO-CLAUDE.md`](docs/CONTINUAR-NO-CLAUDE.md): conectores e limites de hospedagem (texto de outubro).
- [`roadmap.md`](roadmap.md): histórico das entregas e pendências.

## Pendências atuais

Ficam em [`AI_HANDOFF.md`](AI_HANDOFF.md), com a auditoria de 15/12/2026 em
[`docs/MANAGER_ADV_AUDITORIA_2026-12-15.md`](docs/MANAGER_ADV_AUDITORIA_2026-12-15.md).
