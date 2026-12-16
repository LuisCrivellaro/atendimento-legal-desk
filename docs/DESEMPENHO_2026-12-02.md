# Desempenho do MANAGER ADV — 02/12/2026

Pedido da Dra.: o sistema está lento no geral e demora para entrar nas páginas. Funcionalidades, regras, permissões e
textos ficaram iguais; só mudou a forma de carregar.

## O que deixava lento

1. Todas as telas logadas baixavam 1,4 MB de feriados do mundo inteiro. A agenda (`schedule-rules.ts`) importava o
   `date-holidays`, que traz os feriados de todos os países e o fuso horário completo, e o layout do sistema usa funções
   do Atendimento que passam pela agenda. A consulta de feriado também era lenta: 1,8 ms cada, e a agenda testa vários
   horários de uma vez.
2. Cada clique no menu esperava o servidor de login. O portão das telas (`_authenticated/route.tsx`) chamava
   `supabase.auth.getUser()` em toda troca de tela, e a tela só abria depois da resposta.
3. Sete telas pediam a aprovação de todos os casos a cada minuto. O `useOffice` (Atendimento, Produção, Protocolo,
   Auditoria, Andamentos, Treinamento e Configurações) consultava `material_status` caso a caso, uma requisição por
   caso a cada 60 s, direto do navegador, embora cada tela só leia a aprovação do caso aberto. Com centenas de casos,
   essas requisições ocupavam a conexão e atrasavam o resto.
4. O código e os dados de uma tela só começavam a chegar depois do clique.
5. A tela inicial (Painel) levava a biblioteca de gráficos (recharts, ~390 KB) no mesmo arquivo, e nada aparecia antes
   de tudo chegar.
6. O resumo do Painel, que todas as telas atualizam a cada minuto, lia o JSON completo de cada caso e de cada área de
   trabalho, embora use só sete chaves do caso e o mapa `casos` da área de trabalho.

## O que mudou

| Mudança | Arquivos |
|---|---|
| Feriados nacionais calculados no projeto (datas fixas, Sexta-feira Santa, Consciência Negra a partir de 21/12/2023, dias de eleição). O teste compara ano a ano, de 1990 a 2100, com o `date-holidays` e falha se a biblioteca mudar a lista. O pacote continua instalado para os testes e para `eventos-processuais.server.ts`, que o carrega sob demanda. | `src/lib/atendimento/feriados-nacionais.ts`, `schedule-rules.ts`, `src/test/feriados-nacionais.test.ts` |
| A sessão é conferida no servidor de login uma vez por aba (ou ao trocar de usuário); nas trocas de tela seguintes vale a sessão local. Sair continua levando ao login, porque o `onAuthStateChange` do `__root` invalida o roteador. Os dados seguem protegidos pelo RLS e pela conferência do token nas funções do servidor. | `src/routes/_authenticated/route.tsx` |
| Aprovação jurídica só do caso aberto (`useAprovacaoMaterial`), atualizada a cada minuto como antes. No anexo do Atendimento, a checagem lê a aprovação daquele caso na hora, com no máximo 1 min de idade. | `src/hooks/use-office.ts`, `src/components/office/shared.tsx`, `src/routes/_authenticated/atendimento.tsx` |
| Pré-carga ao passar o mouse ou focar um link (`defaultPreload: "intent"`). | `src/router.tsx` |
| Gráficos do Painel em arquivo próprio, pedido assim que a tela abre. Enquanto chegam, cada bloco mostra o título e um espaço do mesmo tamanho. | `src/components/office/dashboard.tsx`, `dashboard-graficos.tsx` |
| O Painel lê só as chaves usadas (`dados->chave`) e o mapa `casos` da área de trabalho. | `src/lib/office.functions.ts` |
| Lista de conversas e checklist lidos ao mesmo tempo; antes o checklist esperava a última página de conversas. | `src/lib/casos.ts` |
| Conexão com o servidor das fontes aberta mais cedo (`preconnect` para `fonts.gstatic.com`). | `src/routes/__root.tsx` |
| O banco falso da demonstração entende leitura por caminho JSON (`apelido:coluna->chave`). | `tools/demo-navegador/supabase-fake.ts` |

## Medidas

JavaScript que cada tela carrega no build de produção (arquivos da tela e tudo o que ela importa):

| Tela | Antes (bruto / gzip) | Depois (bruto / gzip) |
|---|---|---|
| Painel | 2.313 KB / 501 KB | 541 KB / 171 KB (+ gráficos à parte) |
| Atendimento | 2.673 KB / 641 KB | 1.287 KB / 412 KB |
| Clientes | 2.360 KB / 540 KB | 975 KB / 310 KB |
| Produção | 2.343 KB / 534 KB | 957 KB / 305 KB |
| Protocolo | 2.279 KB / 511 KB | 893 KB / 282 KB |
| Auditoria | 2.326 KB / 528 KB | 940 KB / 299 KB |
| Andamentos | 1.941 KB / 409 KB | 555 KB / 179 KB |
| Treinamento | 2.320 KB / 525 KB | 934 KB / 295 KB |
| Configurações | 1.919 KB / 399 KB | 532 KB / 170 KB |
| Integrações | 2.315 KB / 520 KB | 929 KB / 290 KB |
| Processos | 2.310 KB / 520 KB | 924 KB / 290 KB |
| Todos os arquivos .js | 4.445 KB | 3.061 KB |

Aprovações e login não usavam o pacote de feriados e ficaram iguais.

Outras medidas:
- Consultas de aprovação: de uma por caso a cada minuto, por aba aberta numa das sete telas, para uma só (a do caso aberto).
- Trocas de tela: nenhuma ida ao servidor de login; só a primeira tela depois de abrir o sistema ainda confere.
- Feriado: de 1,8 ms para menos de 0,01 ms por consulta (a lista do ano é calculada uma vez).
- No sistema publicado, cada arquivo levou de 0,6 s a 4 s para chegar na tela de login (medido em 02/12 no navegador
  embutido); com essa espera, cada KB a menos aparece na hora de abrir a tela.

## Testes

- `src/test/feriados-nacionais.test.ts` (novo): lista igual à do `date-holidays` de 1990 a 2100, resposta dia a dia igual
  à regra anterior de 2023 a 2031, casos conhecidos e a agenda sem horário em feriado.
- Suíte completa: 133 arquivos, 1.643 testes passando. Verificação de tipos sem erro.
- Demonstração local: Painel (gráficos, indicadores, tarefas e tabela), Atendimento (lista e conversa), Protocolo e
  Produção (a aprovação do caso escolhido aparece certa ao trocar de caso), sem erro no console.

## O que não foi feito (fica para decisão)

- **Resolvido em 15/12/2026** (`casosComChecklistAprovada` em `src/lib/office.functions.ts`): a chamada usa o login de quem
  abre e só acontece para caso com aprovação registrada. Texto original: o Painel, no servidor, ainda faz uma chamada `material_status` por caso (`officeDashboard`). Pelas migrações do
  repositório, quando quem abre é sênior ou admin, a chamada usa a chave de serviço, que não tem `auth.uid()`, e a
  função recusa ("Caso indisponível"). Se for assim em produção, o indicador "Checklists aprovadas" do Painel fica
  sempre em 0 para a Dra. e as chamadas só gastam tempo. Precisa de conferência no sistema publicado antes de mexer,
  porque corrigir muda um número que aparece na tela.
- O Atendimento ainda baixa todas as conversas com todas as mensagens na primeira abertura (depois fica no cache e o
  tempo real atualiza). Mudar isso exige carregar as mensagens por conversa, uma mudança bem maior.
- O sistema publicado não foi medido com login: o navegador embutido não estava logado.

## Como medir de novo

O `vite build` normal falha no Windows (o `mcpPlugin` da Lovable recusa caminhos com `\`). Para medir, use uma
configuração temporária sem esse plugin, fora do projeto (por exemplo `node_modules/.vite-medir.config.ts`, com só
`defineConfig({ tanstackStart: { server: { entry: "server" } } })`) e
`node node_modules/vite/bin/vite.js build --config node_modules/.vite-medir.config.ts`. Os arquivos saem em
`.output/public/assets`.

Status em 02/12/2026: testado localmente e commitado, **não publicado**.
