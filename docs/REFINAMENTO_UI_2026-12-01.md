# Refinamento de UI/UX do MANAGER ADV — 01/12/2026

Terceira rodada visual, pedida pela Dra. Carolina: deixar o sistema mais intuitivo, organizado, proporcional e
profissional **sem redesenho radical**, sem tirar nenhuma página, funcionalidade, informação, filtro, campo ou botão, e
sem mexer em regra de negócio, permissões, integrações, Anne, automações ou banco. Parte do que já existia depois do
redesenho de 27/11 (`REDESIGN_QA.md`). Matriz item por item: `FUNCTIONAL_INVENTORY.md`, seção "Refinamento de
01/12/2026". Sistema visual: `DESIGN_SYSTEM.md` ("Padrões de bloco").

Status: **testado localmente na demonstração (dados fictícios), commitado em 71d1f96, não publicado.** A rodada
seguinte, de componentes de produtividade, está em `COMPONENTES_UI_2026-12-01.md`.

## Como foi feito

- Análise antes de mexer: documentação (README, CLAUDE, AGENTS, AI_HANDOFF, DESIGN_SYSTEM, inventário, QA de 27/11),
  código de cada tela e capturas reais de todas as rotas em 1366×768 (`research/capturas/antes-refinamento-1366/`).
- Referência inicial: tipos ok; 132 arquivos e 1639 testes passando; lint sem Prettier com 17 apontamentos nos arquivos
  que viriam a ser alterados; build de produção bloqueado pelo `@lovable.dev/mcp-js` no Windows (ambiente, já conhecido).
- Quatro frentes sem arquivo em comum: líder (sistema global, Painel, barra do caso, Produção, Auditoria, Protocolo,
  Andamentos); Atendimento; Aprovações, Clientes e Contencioso; Treinamento, Configurações e Integrações.
- Skills: Impeccable (modo Operate; `reference/polish.md`, `operate.md` e `craft-floor.md` lidos antes de editar; o
  executável continua sem autorização e não foi rodado), Web Design Guidelines (revisão dos arquivos alterados), Humanizer
  (textos novos), UI/UX Pro Max (consulta) e Taste Skill (só as regras contra "cara de IA"). Conflitos resolvidos como em
  `SKILLS_SETUP.md`.

## Componentes novos ou alterados (compartilhados)

| Onde | O quê |
|---|---|
| `office/blocos.tsx` (novo) | `SecaoRecolhivel` (com nível de cabeçalho e ações que descem de linha em tela estreita), `TextoExpansivel` (prévia + "Ver texto completo", opção `previaCompacta`), `ListaRequisitos`, `EstadoServico` |
| `office/shared.tsx` | `SeletorCaso` (busca + escolha do caso num só controle); `OfficePage` com `descricao`, `acoes` e `fio="texto"`; barra do caso em uma linha de 56px; `Empty` com `dica`/`acao`/`compacto`; `Section` com `acoes`; `AvisoNaoSalvo` |
| `hooks/use-aviso-sem-salvar.ts` (novo) | Aviso ao sair com alterações não salvas (o mesmo que a Produção já tinha) |
| `ui/button.tsx` | Botão principal desativado em cinza (antes turquesa a 50%, parecia disponível) |
| `ui/badge.tsx` | `<span>` em vez de `<div>` (HTML válido dentro de botão e texto; visual igual) |
| `app-sidebar.tsx` | Contadores com descrição na dica e no leitor de tela ("4 conversas aguardando resposta") |
| `office/pipeline-sync.tsx` | Trilha das 10 etapas com nome e situação no ProJuris (Produção); a versão compacta do Atendimento ficou igual |
| `office/integracoes-estado.ts` (novo) | Leituras da visão geral de Integrações: as mesmas consultas que os blocos já faziam (mesmo cache), nada executa |
| `lib/assessor.ts` | Tarefas do Painel ganharam `tipo`, `cliente` e `detalhe` (o mesmo conteúdo do rótulo, separado). Rótulos e regras iguais |
| `tools/demo-navegador/capturar-telas.mjs` (novo) | Capturas automáticas da demonstração com Chrome/Edge sem janela (CDP, sem dependência nova) |

## Melhorias por página

### Estrutura global
- Menu lateral: mesmas páginas, grupos e permissões. A dica do menu recolhido e o texto para leitor de tela dizem o que
  cada número conta.
- Botão principal desativado em cinza; quando uma ação está travada, a tela diz o motivo.

### Painel
- "O que fazer hoje" separado em **Urgente** (prazo fatal em até 2 dias, aviso prioritário da equipe: o que o sistema já
  marcava) e **Para hoje**. Cada tarefa mostra tipo (ícone + rótulo), cliente, motivo e "Abrir <tela>". Acima de 6
  tarefas comuns, "Ver todas as N tarefas"; as urgentes aparecem sempre.
- Indicador "Prazos fatais em 2 dias" (antes "Prazos fatais" mostrava 0 enquanto a coluna ao lado listava um prazo fatal
  em 3 dias). A coluna de prazos fatais mostra o motivo do prazo.
- O resto (indicadores, gráficos, filtros, tabela, agenda) sob o título "Carteira de casos"; gráficos 16px mais baixos;
  "Prazos vencidos" passou a "Prazos em aberto" (mostra vencidos e a vencer). Cabeçalho: "Escritório inteiro ·
  atualizado às 14:28".

### Atendimento (frente própria)
- Aviso de automações paradas no topo da lista: 126px → 49px, linha curta sempre visível, texto completo em "Detalhes",
  `role="alert"` mantido; a lista mostra uma conversa a mais. O aviso de IA pausada segue o mesmo formato, com "Testar a
  chave e retomar" sempre à vista.
- Busca sem texto cortado ("Nome, telefone, CPF…"), botão de limpar, filtros na linha do título.
- Cabeçalho da conversa: "Trato feito" já registrado vira ícone verde com dica (o botão desativado escondia a dica); o
  nome completo do cliente cabe em 1366. Botão do painel do cliente mostra quando está aberto.
- Próximo passo com o motivo visível. Conversa fica no fim quando a área muda de tamanho (só se a pessoa já estava no
  fim): em 1280×720 a última mensagem abria escondida.
- Painel do cliente: abas numa linha ("Consulta" curto abaixo de 380px, nome completo na dica); aba ativa em `primary`
  (4,8:1); dados do cliente primeiro.
- Mensagens prontas: a prévia de 2 linhas voltou a funcionar (5 itens visíveis em vez de 2). Opções "⋯" das mensagens
  da Anne aparecem ao passar o mouse ou focar (sempre visíveis no toque). Tela sem conversa mostra os atalhos.

### Produção
- Caso/Quadro no cabeçalho. As 10 etapas aparecem uma vez só: trilha com o nome de cada etapa e a situação do registro
  no ProJuris ("erro" agora legível); a barra do caso mostra só "Etapa · n de 10".
- "Alterações não salvas", motivo de "Gerar minuta com IA" e de "Aprovar checklist" travados; abas com "3/6" provas e
  contador de pendências da minuta.

### Auditoria
- Item do checklist de 111px para ~80px (campos começam com uma linha e crescem); página de 2198px para ~1830px.
- "O que falta para a validação humana" (recolhível): as mesmas condições que já travavam o botão.
- Contagem por resposta; "Alterações não salvas" e aviso ao sair sem salvar (antes a revisão se perdia em silêncio);
  PDF na linha do título do relatório; Enter adiciona pendência.

### Protocolo
- O aviso de bloqueio lista o que está cumprido e o que falta; cada formulário diz que campo falta; notas de simulação
  com ícone (nada parece protocolo real); exemplos nos campos; aviso ao sair sem salvar. Travas e aprovações iguais.

### Andamentos
- Lista cronológica com a data à esquerda; abas com contagem; texto com prévia de 4 linhas e "Ver texto completo";
  "Concluída" em texto além do ícone; exemplos nos campos do formulário.

### Aprovações (frente de gestão)
- Escopo e hora sob o título; "Atualizar" com texto. Pendências por advogado viram filtro de um clique. "Limpar filtros".
  Prazo com etiqueta "Vencido"/"Hoje" (antes só cor). "Examinar" no lugar do olho. Notícias processuais com cliente,
  processo e data em cada pedido.

### Clientes
- Sincronização da base numa linha recolhível com estado, falhas e os dois botões sempre visíveis; indicadores e
  histórico a um clique. Busca subiu ~136px; página de 1427px para 1123px. Linhas da tabela de ~70px para ~53px; plural
  corrigido ("1 processo ativo").

### Processos (Contencioso)
- Busca, cliente, tribunal e situação à vista; período e ordenação em "Período e ordenação", com etiquetas removíveis
  quando ativos. Cabeçalhos ordenam pelas mesmas quatro opções que já existiam. Linhas de ~105px para ~70px. Nota técnica
  em "Sobre a fonte dos dados". Ficha: carteira recolhível, falha deste processo visível, nome do cliente leva à ficha.

### Andamentos processuais
- Cronologia com data uma vez por dia; texto com prévia de 3 linhas (sem gastar linhas em branco) e "Ver texto
  completo", texto original intacto; página de 4064px para 3147px com os dados de teste. Etiquetas "Intimação",
  "Audiência", "Perícia", "Prazo" quando a palavra aparece no tipo ou no texto (só detecção da palavra, com dica
  "O texto desta movimentação menciona…"; **decisão da Dra.** se ficam).

### Treinamento de IA
- Abas Orientações, **Avisos operacionais** (instruções operacionais, que valem na hora, separadas do que depende de
  "Salvar versão"), Teste de respostas e Versões. Estado de salvamento sempre visível ("Alterações não salvas" /
  "Versão N salva em…"). "Não pode dizer" com contagem, Enter e aviso de repetido. Editor de instrução com rótulo e
  contador de 1000 caracteres; prévia organizada. Página de 1250px para 768px.

### Configurações
- Perfil e Segurança documental no topo; Integrações preparadas, Conexão n8n e Log de auditoria recolhidos com resumo
  real e botões visíveis; permissões como selos com o nome do papel; erros que ficavam escondidos aparecem com "Tentar
  novamente". Página de 2166px para 959px.

### Integrações
- Visão geral no topo: uma linha por serviço com estado real (ícone + palavra), detalhe e última verificação, em três
  grupos; alertas críticos na própria linha; simulado nunca aparece como real; Google Drive fora (não há leitura de
  estado). Blocos detalhados com o mesmo cabeçalho; erros que escondiam o painel inteiro agora aparecem com "Tentar
  novamente". A página ficou mais alta (1417px → 1807px) por causa da visão geral.

## Testes e resultados

| Verificação | Resultado |
|---|---|
| Tipos (`tsc --noEmit`) | exit 0 |
| Testes (`vitest run`) | 132 arquivos, 1639 testes, todos passando (igual à referência; nenhum teste foi alterado) |
| Lint sem Prettier, 39 arquivos alterados | 17 apontamentos antes, 13 depois; nenhum novo (os 4 erros `rules-of-hooks` das rotas do Contencioso foram corrigidos dando nome às funções) |
| Build de produção | falha antes de compilar no `@lovable.dev/mcp-js` (caminho do Windows), igual à referência; o servidor de desenvolvimento compila e abre todas as telas |
| Rolagem horizontal | nenhuma nas 13 telas em 1280×720, 1366×768, 1440×900, 1920×1080, 768×1024 e 390×844 (78 capturas `*-final-*`; nenhuma caiu na tela de login) |

Alturas de página em 1366×768 (página inteira, dados da demonstração), antes → depois: Painel 1416 → 1521 (tarefas com
cliente e motivo e o título "Carteira de casos"); Produção 919 → 894; Auditoria 2198 → 1828; Protocolo 837 → 869
(requisitos visíveis); Andamentos 1041 → 987; Treinamento 1256 → 768; Configurações 2166 → 959; Integrações 1417 →
1807 (visão geral nova). Atendimento, Aprovações, Clientes e Contencioso cabem na tela com os dados da demo; com os
dados de teste das telas de gestão: Clientes 1427 → 1123, Processos 1815 → 1497, Andamentos processuais 4064 → 3147.
Atendimento em 1366: aviso do topo da lista 126 → 49px, área das mensagens 710 × 487px.

Capturas: `research/capturas/antes-refinamento-1366/` (antes) e `research/capturas/depois-refinamento/` (depois, todas
as rotas nos seis tamanhos com o sufixo `-final`, estados abertos e telas com dados fictícios de teste, mais os JSON de
medidas). Convertidas de PNG para JPEG (qualidade 85) para não pesar o repositório. Nenhum dado real; nada foi enviado.

## Problemas preexistentes encontrados (só documentados, nada mudou)

1. Atendimento: iniciar conversa pelo telefone (`startChat`) existe no código sem botão na tela (AT-32, "Reavaliar").
2. Atendimento: com a secretaria ligada, a lista mostra os ícones do `modoIA` antigo, não o modo atual por conversa.
3. Atendimento: "Ver mais" do Resumo da IA aparece mesmo com texto curto; o monitor mostra o caminho
   `docs/automacoes-operacionais.md` ao usuário.
4. Clientes: "Automática: pendente de Inngest · próxima execução: não agendada" parece desatualizado (o monitor de 5 min
   já sincroniza). "Sincronizar cadastros", "Atualizar do ProJuris" e, no Contencioso, "Importar / atualizar processos"
   fazem a mesma sincronização com nomes diferentes.
5. Configurações: "Ações externas simuladas. Nenhum envio real aos serviços." não vale para o WhatsApp (mensagens e
   automações críticas saem de verdade). "Outros serviços" mostra ProJuris, Drive e Agenda como "Não conectado ·
   Demonstração" (texto fixo que contradiz Integrações). "Google Calendar ativo" na migração é texto fixo.
6. Integrações: "Verificar acesso" do UltraMsg sempre responde que aguarda autenticação (não existe a verificação no
   servidor). Google Drive não tem leitura de estado.
7. Treinamento: "Testar resposta" grava uma versão a cada teste (agora explicado na tela); o histórico de instruções
   operacionais mostra só as 30 mais recentes (agora dito no resumo).

## Para a Dra. decidir

- Etiquetas automáticas "Intimação/Audiência/Perícia/Prazo" em Andamentos processuais (detecção da palavra no texto).
- Textos novos de interface (só tela, nenhuma mensagem a cliente). Principais: "Urgente"/"Para hoje"/"Abrir …"/"Ver
  todas as N tarefas", "Prazos fatais em 2 dias", "Carteira de casos", "Prazos em aberto", "atualizado às …", "Alterações
  não salvas", "O que falta para a validação humana" e seus itens, "Falta preencher: …", "Para gerar a minuta, o
  checklist precisa estar aprovado.", "Para aprovar, todos os documentos precisam estar marcados como recebidos.",
  exemplos nos campos (TRT-2, 1ª Vara Cível, Procedimento comum, "Ex.: Juntada de contestação…"), "Automações críticas
  paradas"/"Detalhes", "Nome, telefone, CPF…", "Trato feito já registrado", aba curta "Consulta", "Período e ordenação",
  "Sobre a fonte dos dados", "Carteira do Contencioso", "Examinar", "Limpar filtros", aba "Avisos operacionais",
  "Versão N salva em…", "Visão geral", "Lido às …" e os rótulos de estado das integrações ("Parada", "Sem envio", "Com
  falhas", "Desligado no Manager", "Conferência manual", "Verificação sem sucesso"…).
- Os quatro textos desatualizados do item 5 acima.

## Limitações

- A demonstração não tem IA pausada, WhatsApp desconectado, mensagens da Anne, camada crítica com execuções, carteira
  ProJuris real nem usuário sem permissão de sênior: esses estados foram conferidos pelo código (e, nas telas de gestão,
  com dados fictícios gravados só no navegador de teste).
- Estados de passar o mouse e dicas não aparecem nas capturas sem janela. Não foi usado leitor de tela real.
- Nenhuma ação que grava, envia ou sincroniza foi clicada. Estado de produção não verificado (precisa de login).
