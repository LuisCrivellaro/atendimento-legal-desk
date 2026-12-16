# Passagem de contexto para outra IA ou pessoa — front-end do MANAGER ADV

Para quem vai continuar o front-end depois do redesenho completo de 27/11/2026. Leia isto antes de mexer em
qualquer tela.

Estado geral do sistema, pendências e próximos passos (15/12/2026): `../AI_HANDOFF.md`.

## O que é o sistema

MANAGER ADV é o sistema interno do escritório CS Lawyers | Advocacia (Dra. Carolina Santos): atendimento de
clientes pelo WhatsApp com a assistente de IA Anne, produção de petições, aprovações, auditoria, protocolo,
andamentos, clientes e contencioso. Publicado em https://atendimento-legal-desk.lovable.app (projeto ligado ao
Lovable). Pilha: TanStack Start/Router 1.170, React 19, Tailwind 4, shadcn/Radix, Supabase.

## Regras que não se negociam

1. Nada sai: nenhuma página, funcionalidade, informação, botão, filtro ou etapa de fluxo pode ser removida ou ficar
   menos acessível por causa de visual. Matriz de preservação: `FUNCTIONAL_INVENTORY.md`.
2. Visual não muda regra de negócio, permissão, gate jurídico, integração, Anne/agentes de IA, WhatsApp, backend ou
   banco. Textos oficiais (biblioteca de mensagens, petições) não mudam.
3. Identidade (`IDENTIDADE_VISUAL.md`): nome sempre MANAGER ADV; logo "CS" intocada; paleta Teal Ocean desde
   03/12/2026 (`#0B6B6E` para ação/foco, `#062C30` no hover e no menu, `#2ED4C7` sobre fundo escuro; antes era o
   turquesa `#00C9CB` com `#017F80`); neutros grafite; alerta em âmbar suave (o amarelo `#FFE600` foi aposentado).
4. Toda cor, tamanho, sombra e raio vem dos tokens de `src/styles.css`. Faltou um? Crie o token e documente em
   `DESIGN_SYSTEM.md`.
5. Não publicar em produção nem fazer commit sem autorização da Dra.

## Onde está cada coisa

| Assunto | Arquivo |
|---|---|
| Tokens, classes de página, movimento | `src/styles.css` |
| Componentes base | `src/components/ui/*` (shadcn ajustado) |
| Cabeçalho, menu, recolher menu no Atendimento | `src/routes/_authenticated/route.tsx`, `src/components/app-sidebar.tsx`, `src/components/ui/sidebar.tsx` |
| Cabeçalho e contêiner de página, barra do caso | `src/components/office/shared.tsx` (`PageHeader`, `paginaClasse`, `OfficePage`, `Section`, `Empty`) |
| Atendimento | `src/routes/_authenticated/atendimento.tsx` + `src/components/office/attendance-*`, `chat-messages.tsx`, `centro-avisos.tsx` e vizinhos |
| Confirmações, skeletons | `src/components/confirmar.tsx`, `src/components/skeletons.tsx` |

## Documentos desta rodada

`REDESIGN_PLAN.md` (plano e estado), `FRONTEND_AUDIT.md` (medidas de antes), `FUNCTIONAL_INVENTORY.md` (matriz),
`DESIGN_SYSTEM.md` (o que foi implementado), `REDESIGN_QA.md` (testes e comparação), `SKILLS_SETUP.md` (skills de
design). Pesquisa anterior: `research/` (começar por `research/RESEARCH_SUMMARY.md`).

## Como trabalhar

- Muitos componentes têm JSX em linhas muito longas. Edite trechos com substituição exata; não reformate arquivos
  inteiros (outras sessões trabalham no mesmo checkout e o diff fica ilegível).
- Pré-visualização sem login real: demonstração local em `tools/demo-navegador` (dados fictícios, nada sai do
  computador). `node node_modules/vite/bin/vite.js --config tools/demo-navegador/vite.spa.config.ts` ou a
  configuração `demo-navegador` de `.claude/launch.json` (porta 8090). Qualquer e-mail e senha com 6+ caracteres.
- Verificação: `node node_modules/typescript/bin/tsc --noEmit -p .` e `node node_modules/vitest/vitest.mjs run`.
  `vite build` pode falhar no Windows por causa do caminho no `@lovable.dev/mcp-js` (ambiente, não código).
- Conferir em 1280×720, 1366×768, 1440×900 e 1920×1080 a 100% de zoom; nada de escala global.
- Skills de design instaladas em `~/.claude/skills` (ver `SKILLS_SETUP.md`): Impeccable (modo Operate, ler
  `reference/craft-floor.md`), Humanizer (textos), Web Design Guidelines (revisão), UI/UX Pro Max (consulta).

## Pendências conhecidas

Ver a seção "Pendências" de `REDESIGN_QA.md` e "Para a Dra. decidir" de `REFINAMENTO_UI_2026-12-01.md`.

## Refinamento de UI/UX (01/12/2026)

Terceira rodada visual (registro completo em `REFINAMENTO_UI_2026-12-01.md`; matriz em `FUNCTIONAL_INVENTORY.md`,
seção "Refinamento de 01/12/2026"; padrões em `DESIGN_SYSTEM.md`, "Padrões de bloco"). O essencial para quem continuar:

- Use os padrões de `src/components/office/blocos.tsx` antes de criar outro: `SecaoRecolhivel` (técnico/secundário a um
  clique), `TextoExpansivel` (texto longo com prévia, texto original intacto), `ListaRequisitos` (por que uma ação está
  travada, espelhando a regra que trava), `EstadoServico` (estado real com ícone + palavra).
- Barra do caso: `SeletorCaso` em `shared.tsx` (um controle só para buscar e escolher). `OfficePage` aceita `descricao`,
  `acoes` e `fio="texto"`.
- Formulário salvo por botão: `AvisoNaoSalvo` + `useAvisoSemSalvar` (`src/hooks/use-aviso-sem-salvar.ts`).
- Tarefas do Painel: `buildAssessor` (`src/lib/assessor.ts`) devolve `tipo`, `cliente` e `detalhe` além do `label`;
  mude os quatro juntos.
- Integrações: a visão geral lê pelo `office/integracoes-estado.ts` (só leituras, mesmo cache dos blocos). Nunca
  presumir "operacional"; simulado nunca pode parecer real.
- Capturas: `node tools/demo-navegador/capturar-telas.mjs <pasta> 1366x768 /rota [--full] [--acao=<js>]` com a demo
  aberta (ver `tools/demo-navegador/LEIA-ME.md`). Antes/depois desta rodada em `research/capturas/antes-refinamento-1366/`
  e `research/capturas/depois-refinamento/`.
- Status em 01/12/2026: commitado (71d1f96), **não publicado**.

## Componentes de produtividade (01/12/2026)

Pesquisa em React Bits, Uiverse, Spell, MicroKit e 21st.dev e o que entrou: `COMPONENTES_UI_2026-12-01.md`. Nenhuma
dependência nova; cada componente cita a referência no comentário do arquivo. Para continuar:

- Página nova entra em `src/components/navegacao.ts` (menu lateral e paleta de comandos leem dali).
- Atalho novo entra em `src/components/atalhos-teclado.tsx`. Ctrl+K: paleta fora do Atendimento; no Atendimento, busca
  de conversas (não trocar sem decisão da Dra.).
- Copiar valores com `TextoCopiavel`/`BotaoCopiar` (`ui/copiar.tsx`); tabela ordenável com `CabecalhoOrdenavel`;
  abas com outro desenho passam `indicador={false}` ao `TabsList`.
- 21st.dev: a licença é por componente; não copiar os marcados "sem licença"/"desconhecida".
- Status em 01/12/2026: testado localmente (tipos ok, 1639/1639, lint sem apontamento novo) e commitado; **não
  publicado**.

## Redesenho com base no Studio Admin (03/12/2026)

Quarta rodada visual, na branch `feat/manager-adv-complete-redesign` (base `fd2f2d2`). Registro em
`REDESENHO_STUDIO_ADMIN_2026-12-03.md`, componentes e licenças em `COMPONENTES_UI_2026-12-03.md`, matriz em
`FUNCTIONAL_INVENTORY.md` ("Redesenho com base no Studio Admin"), padrões em `DESIGN_SYSTEM.md` ("Blocos do redesenho de
03/12/2026") e resumo em `../CHANGELOG.md`. Para continuar:

- Blocos de tela com `Bloco`/`CabecalhoBloco` (`office/shared.tsx`); filtros ativos com `ChipsFiltro`; estado de serviço
  em cabeçalho com `EstadoServico variante="pilula"` (`office/blocos.tsx`).
- Trabalho à esquerda e situação/requisitos à direita: `xl:grid-cols-[minmax(0,1fr)_20rem]`.
- Ficha aberta de uma lista vai em `Sheet` à direita com `gavetaClasse` e `useFocoDeRetorno`
  (`office/projuris-cadastro.tsx`), para o foco voltar a quem abriu.
- Trilha do cabeçalho (`components/trilha-pagina.tsx`) lê `navegacao.ts`; página nova entra só lá.
- As decisões de apresentação que esperam a Dra. estão no fim do registro da rodada.
- Status em 03/12/2026: na `main` (levado a pedido da equipe para aparecer no Lovable), **não publicado**.

## Automações críticas da Anne (27–29/11/2026)

Correção pedida pela Dra.: relatório ao Fernando às 09h/16h e confirmação de consulta 40 min antes. Detalhes em
`AUTOMATIONS_ARCHITECTURE.md` (causas, arquitetura, regras, falhas, ativação) e `AUTOMATIONS_QA.md` (testes,
evidências, checklist). O essencial para quem continuar:

- O job agendado do Lovable corta a chamada em poucos segundos. Rota chamada por agendador responde 202 e trabalha em
  segundo plano com `executarDepoisDeResponder` (`src/lib/atendimento/operacional/segundo-plano.ts`), com orçamento
  abaixo de ~30 s. Nunca voltar a rodar um ciclo longo dentro da requisição.
- Confirmação e relatório ficam na camada operacional crítica (`operacional/camada.server.ts`), chamada pelo job de
  1 min (`/api/public/atendimento/automacoes-operacionais`) e, como reserva, pelo `monitorar-ana`. Ela não depende da
  Anne conversacional (agente desligado, IA pausada, equipe atendendo, modo Humano/Híbrido não impedem); respeita
  contato bloqueado/não vinculado, cancelamento/remarcação, modo de teste, instruções, permissões e o modo Bloqueado
  definido pela equipe.
- Envio de automação operacional: `enviarMensagemSistema({ ..., operacional: true, automacaoId, referenceId })`.
- Tarefas idempotentes em `ana_monitoramento` (`tarefa:*`, troca condicional pela versão). Falha ambígua nunca é
  reenviada sem conferir no UltraMsg (`provedor.ts`). "Entregue" só com recibo do WhatsApp.
- Status em 29/11/2026: código pronto e testado localmente; **não publicado**; o job de 1 min ainda não existe;
  estado real em produção não verificado (precisa de login). Painel: Integrações → Automações críticas.

## Revisão completa do Atendimento (30/11/2026)

Pedido da Dra.: deixar o Atendimento funcionando por completo (ZapSign e Mercado Pago fora). Registro completo,
com cada problema, efeito e correção, em `ATENDIMENTO_REVISAO_2026-11-30.md`; regras técnicas novas no fim de
`src/lib/atendimento/AGENTS.md`. O essencial:

- Agendar e cancelar pela equipe no Manager falhava sempre (trava da agenda só aceita o servidor). Corrigido.
- Consulta reservada pela Anne agora sempre termina em confirmação entregue ou em aviso prioritário para a equipe.
- Fechar a entrada de novos contatos não cala mais os clientes já liberados.
- Rotinas leem em lotes e por data (nada de ler todas as conversas nem filtro com centenas de ids).
- Salvamentos da tela não desfazem mais o "equipe assumiu" nem campos gravados pelo servidor.
- Pendências da Dra.: publicar; conferir contatos estrangeiros antigos com "55" a mais; decidir se o número do
  Fernando deve ser ignorado na entrada; decidir se mensagem fora do horário (T03) vira pendência sempre.

## Consulta processual automática da Anne (30/11/2026)

Pedido da Dra.: a Anne responde sozinha o andamento do processo, com segurança contra erro e alucinação. Registro
completo em `ANNE_CONSULTA_PROCESSUAL_2026-11-30.md`; regra técnica no fim de `src/lib/atendimento/AGENTS.md`. O
essencial para quem continuar:

- Código em `src/lib/atendimento/consulta-processual/`: intenção → identidade estrita pelo telefone → leitura nova
  no ProJuris (só leitura) → validação da sequência de movimentações → texto fixo (sem modelo) → conferência final.
  O servidor (`fluxo.server.ts`) trava uma consulta por conversa, envia pela porta única com a conferência de controle
  humano e registra os encaminhamentos na fila que já existia.
- Chave em Automações do Atendimento (sênior/admin): desligada por padrão (fluxo anterior idêntico), revisão
  (resposta vai para a aprovação da Dra.), automática; números de teste; `ANNE_CONSULTA_PROCESSUAL_DESLIGADA=1`.
- Nada do texto do ProJuris vai ao cliente; decisão/sentença/movimentação fora do catálogo = só existência e data,
  advogado responsável explica. Dúvida jurídica = Dra. Carolina (fora do relatório do Fernando, com aviso prioritário).
  Falha, identidade ambígua, processo não localizado, conferência bloqueada = Fernando.
- Testes: `src/test/consulta-processual-anne.test.ts` (64, os 33 cenários pedidos, inclusive ponta a ponta pelo
  `processarAna`). Suíte completa verde em 30/11/2026.
- Status: **não publicado**; não testado com ProJuris/WhatsApp reais. Antes de ligar: publicar, testar com números de
  teste, rodar no modo revisão e confirmar com uma resposta real se `classeCnj`, `nomePessoaEnvolvido` e
  `participacao` vêm do ProJuris (campos do Swagger oficial ainda não vistos numa resposta real). Decisões da Dra.
  listadas no documento.
