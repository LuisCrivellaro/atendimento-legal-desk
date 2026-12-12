# Inventário funcional e matriz de preservação — MANAGER ADV

Base para validar o redesenho completo (27/11/2026). Cada linha é algo que **precisa continuar existindo e
acessível**. A coluna "Depois" foi preenchida na revisão (`REDESIGN_QA.md`): ✅ igual ou melhor · ⚠️ mudou de lugar
(dizer onde) · ❌ regressão. Detalhe de cada tela: `research/CONTENT_INVENTORY.md`; IDs: `research/FUNCTIONAL_REQUIREMENTS.md`.

Resultado: **nenhuma regressão (❌)**. Os itens ⚠️ mudaram de lugar e continuam a no máximo 1 clique.

## Rotas (17)

`/auth`, `/`, `/atendimento`, `/producao`, `/aprovacoes`, `/auditoria`, `/protocolo`, `/andamentos`, `/clientes`,
`/contencioso/processos`, `/contencioso/processos/$codigo`, `/contencioso/andamentos`, `/treinamento`,
`/configuracoes`, `/integracoes`, `/.lovable/oauth/consent`, 404. Mais as rotas técnicas sem tela (`/mcp`,
`/.well-known/oauth-protected-resource`, `/api/public/*`), que o redesenho não toca.

Depois: ✅ todas as 17 rotas continuam. Nenhuma rota técnica foi alterada.

## Estrutura global

| Item | Depois |
|---|---|
| Logo + "MANAGER ADV" no cabeçalho | ✅ logo 32px + nome 16px; cabeçalho de 64px para 56px |
| Busca rápida global (nome, CPF, RG, celular, petição, protocolo, CNJ) | ✅ agora com aparência de campo; resultados mais compactos |
| Menu do perfil (nome, papel, lista de perfis) e "Sair" | ✅ ganhou avatar com iniciais; no celular o nome fica só para leitor de tela |
| Menu lateral: Painel; Fluxo do caso (Atendimento, Produção, Aprovações, Auditoria, Protocolo, Andamentos) com linha do fluxo; Clientes; Contencioso (Processos, Andamentos processuais, só sênior/admin); Treinamento de IA, Configurações, Integrações | ✅ 232px aberto / 56px recolhido; mesma ordem, grupos e regra de acesso |
| Badges do menu (prazo fatal; fila do Atendimento; etapas; movimentações novas) | ✅ discretos; recolhido vira ponto no ícone + número no tooltip + texto para leitor de tela |
| Recolher/expandir menu (botão e Ctrl/Cmd+B) com tooltips | ✅ e, no Atendimento abaixo de 1536px, o menu abre recolhido (a pessoa pode abrir) |
| Notificações (nova mensagem, retorno pendente, nova movimentação) e toasts com "Tentar novamente" | ✅ sem mudança de lógica; toast com raio de 8px |
| Confirmações próprias (9 ações sensíveis) | ✅ mesmo componente, novo fundo e título |
| Barra de carregamento de navegação e transição entre telas | ✅ transição só entre telas com o app visível (primeiro carregamento e aba em segundo plano trocam direto) |
| (novo) "Pular para o conteúdo" | ✅ link de atalho para teclado |

## Login (`/auth`)

E-mail/senha · "Continuar com Google" · "Continue with Lovable" · "Não tem conta? Cadastre-se" (modo cadastro com Nome)
· mensagem de confirmação por e-mail · retorno à página pedida · logo e nome. | Depois: ✅ tudo igual; título de 24px,
campos com `autocomplete`, aviso de confirmação em tom informativo.

08/12/2026 (A01 do plano aprovado): o "Não tem conta? Cadastre-se" e o modo de cadastro saíram, porque a conta
nova só é criada para e-mail liberado pelo escritório. No lugar fica "Primeiro acesso? Peça ao escritório para liberar
o seu e-mail." e, na recusa, o aviso "Este e-mail ainda não tem acesso ao MANAGER ADV". O resto continua igual.

## Painel (`/`)

| Item | Depois |
|---|---|
| Saudação e data; "Escritório inteiro"/"Meus casos" e atualizar | ⚠️ saudação e data viraram a linha de descrição sob o título; o resto ✅ |
| "O que fazer hoje" com links | ✅ |
| 6 indicadores (prazos fatais, audiências e perícias, protocolos, auditorias, atendimentos de hoje, retornos de sexta) | ✅ numa faixa única |
| Colunas prazos fatais / audiências e perícias / retornos de sexta | ✅ |
| 3 indicadores (casos, vencidos/hoje, checklists aprovadas) | ✅ numa faixa única |
| Filtros (busca, status, responsável, prioridade) | ⚠️ logo acima da tabela (que é o que eles filtram; os gráficos usam todos os casos) |
| 4 gráficos | ✅ cores dos tokens, sem amarelo saturado |
| Tabela de casos com pendências expansíveis e link para Produção | ✅ |
| Agenda de prazos | ✅ |

## Atendimento (`/atendimento`)

| Item | Depois |
|---|---|
| Alertas "automações paradas" e "IA pausada" + "Testar a chave e retomar" (sênior/admin) | ✅ sempre visíveis no topo da lista |
| Título, "Canal e Agente" (sênior/admin), busca (Ctrl+K), filtros (etapa, etiqueta, responsável), "Limpar" | ✅ |
| Lista única por última mensagem, rolagem infinita, avatar/foto, não lidas, hora com cor de espera, prévia, etapa, etiqueta AC/RT, ícones de modo/revisão | ✅ item de 88px para 66px |
| Atalhos Alt+↑/↓, Esc, Ctrl+K | ✅ |
| Cabeçalho: nome, etapas (popover com as 10 e "lançar no ProJuris"), modo da Anne (4 modos com confirmação), videochamada, "⋯" (Automações, ProJuris, Assumir/Pausar/Reativar), Trato feito, Próxima, mostrar/ocultar detalhes | ✅ uma linha de 56px; com a conversa estreita (<640px) "Trato feito" e "Próxima" viram ícone com dica e nome acessível |
| Próximo passo com ação | ✅ |
| Centro de avisos: status da Anne/Retomar, encaminhamento ao advogado (Em atendimento/Respondido/Concluir), avisos da equipe (Usar texto pronto/Resolvido), secretaria digital (Realizada, Cliente faltou, Retomar, Pausar, Cancelar, anexar transcrição/resumo, T09, Anne remarca, histórico), funil internacional (PIX Confirmado), aviso de Produção, vínculo pendente, notícias processuais (Revisar) | ⚠️ abre recolhido numa linha ("Precisa de atenção · N" + o aviso mais importante + "Ver aviso(s)"); as ações ficam a 1 clique. Avisos críticos continuam sempre visíveis (critério em `REDESIGN_QA.md`) |
| Mensagens: bolhas, tiques, separadores, áudio, imagem/documento, Drive, apagada, anteriores, estados de anexo e falha, menu apagar (para mim/para todos), arrastar/colar arquivo | ✅ área das mensagens de 189px para 489px de altura (1366×768) |
| Compositor: rascunho da IA, chips, campos a preencher, anexar, agenda rápida, ações da etapa (11), mensagens prontas (busca, categorias, criar/editar/excluir), sugerir com IA, "/" atalhos, enviar | ✅ |
| Painel do cliente: Cliente (resumo IA, retornos, etiqueta, carteira, dados, contrato, Drive, processos, automações) · Documentos (checklist, correção, análise IA) · Consulta e histórico (cancelar/reagendar, Meet, compromisso, gravação, resumo, histórico) · ProJuris | ✅ e agora redimensionável (mouse e teclado) |
| Diálogos: Automações (8 interruptores, modo padrão, secretaria, biblioteca de 19 mensagens), Canal e Agente, Ações, editor de mensagem pronta, anexo, apagar, status do contrato | ✅ |

## Produção, Auditoria, Protocolo, Andamentos

| Item | Depois |
|---|---|
| Barra do caso (busca, seletor, código) fixa + fio das 10 etapas | ✅ (rótulo do fio não corta mais em tela estreita) |
| Produção: Caso/Quadro; PipelineSync; área; fase; Salvar; Gerar minuta com IA; Provas e documentos (checklist, Aprovar checklist, 1 Start, Adicionar, Pacote 3 Upload, Examinar, Analisar, classificação A–F, Copiar para 3 Upload); Fatos e fontes; Petição (DOCX, Aprovar minuta, Enviar à auditoria, Editar texto, Visual Law, pendências); Memorial (PDF); aviso de saída sem salvar | ✅; ⚠️ "Pendências da minuta" subiu para cima do editor (antes ficava abaixo de 620px de editor) |
| Auditoria: selo; Salvar revisão; Auditoria IA; Validação humana; progresso x/16; Só pendentes; 16 itens; Relatório e fatos novos (PDF); Pendências | ✅; ⚠️ progresso x/16 na linha do selo |
| Protocolo: bloqueio; autuação preliminar (Salvar, Simular); registro externo (CNJ, recibo, data, Confirmação da sênior, Simular vínculo); pacote final; registro de operações | ✅ |
| Andamentos: indicadores; Todos/Com prazo/Concluídos; Nova; Providência concluída; Avisar o cliente (linguagem simples, IA, enviar); Registrar andamento (todos os campos); processos do cliente | ✅; ⚠️ "Nova" na linha da data |

## Aprovações, Clientes, Contencioso

| Item | Depois |
|---|---|
| Aprovações: notícias processuais (Revisar → Recusar/Corrigir/Aprovar e enviar); indicadores; pendências por advogado; filtros; tabela; diálogo da minuta (revisor, prazo, Revisão jurídica, Salvar) | ✅ |
| Clientes: Atualizar; Cadastrar cliente e caso; carteira ProJuris (sênior/admin) com sincronização, busca, tabela, Ver dados (abas, edição); lista própria (não sênior); ficha do cliente (dados, casos, documentos, histórico, novo registro) | ✅; ⚠️ "Integração ProJuris" foi para as ações do cabeçalho |
| Contencioso: Importar/atualizar; Sincronizar históricos; indicadores; falhas; filtros e ordenação; tabela paginada; ficha do processo com linha do tempo e Sincronizar; andamentos processuais | ✅ |

## Treinamento, Configurações, Integrações

| Item | Depois |
|---|---|
| Treinamento: seletor de caso; Salvar versão; Orientações (instruções, Não pode dizer, instruções operacionais com prévia/ativação/desativação/histórico); Teste de respostas; Versões | ✅; ⚠️ "Restaurar como rascunho" na linha do título de cada versão |
| Configurações: Meu perfil; Modo das integrações; Conexão n8n (endpoints); Log de auditoria; Integrações preparadas; Outros serviços; Segurança documental | ✅ |
| Integrações: Monitoramento 24h da Anne (Verificar agora); Migração da agenda (Conferir, Migrar consulta); cartões ProJuris/ZapSign/Mercado Pago/UltraMsg (Verificar acesso, Testar leitura, Importar conversas, Documentação) | ✅ |

## Refinamento de 01/12/2026 (terceira rodada)

Mesma regra: ✅ igual ou melhor · ⚠️ mudou de lugar (a no máximo 1 clique) · ❌ regressão. Registro completo em
`REFINAMENTO_UI_2026-12-01.md`.

### Estrutura global, Painel e fluxo do caso

| Item | Depois |
|---|---|
| Menu lateral: páginas, grupos, ordem, regra de acesso do Contencioso, contadores | ✅ iguais; a dica do menu recolhido e o texto para leitor de tela agora dizem o que cada contador conta ("4 conversas aguardando resposta") |
| Cabeçalho, busca rápida, perfil, Sair | ✅ sem mudança |
| Botão principal desativado | ✅ cinza (antes turquesa a 50%, parecia disponível) |
| Barra do caso: busca do cliente + seletor do caso | ⚠️ viraram um controle só (`SeletorCaso`): clicar abre a lista com busca por nome, código e título; o código do atendimento continua ao lado |
| Barra do caso: fio das 10 etapas | ✅ na mesma linha do seletor a partir de 1280px (barra de ~105px para 56px); ⚠️ na Produção o fio da barra virou texto ("Coleta de documentos · etapa 3 de 10") porque a trilha completa está logo abaixo |
| Painel: "O que fazer hoje" | ✅ mesmas tarefas e links, agora separadas em "Urgente" (prazo fatal em até 2 dias, aviso prioritário) e "Para hoje", com tipo, cliente, motivo e "Abrir <tela>"; ⚠️ acima de 6 tarefas comuns, as demais ficam em "Ver todas as N tarefas" (as urgentes aparecem sempre) |
| Painel: 6 indicadores, 3 colunas (prazos fatais, audiências e perícias, retornos de sexta) | ✅; a coluna de prazos fatais mostra também o motivo do prazo; o indicador passou a se chamar "Prazos fatais em 2 dias" (é o que ele conta) |
| Painel: 3 indicadores, 4 gráficos, filtros, tabela com pendências expansíveis, agenda de prazos | ✅ sob o título "Carteira de casos"; gráficos 16px mais baixos; o gráfico "Prazos vencidos" passou a se chamar "Prazos em aberto" (mostra vencidos e a vencer) |
| Painel: escopo e hora da atualização, botão atualizar | ✅ "Escritório inteiro · atualizado às 14:28" |
| Produção: Caso/Quadro | ⚠️ no cabeçalho, à direita do título |
| Produção: PipelineSync (10 etapas, sincronizado/erro/lançar no ProJuris) | ✅ virou a trilha das etapas com o nome de cada uma e a situação do registro embaixo das concluídas; "erro" agora legível (era um botão desativado quase apagado); abaixo de 1024px, lista em colunas |
| Produção: área, fase, Salvar, Gerar minuta com IA | ✅ e agora com "Alterações não salvas" quando há texto não salvo e o motivo quando a minuta com IA está travada |
| Produção: abas Provas e documentos / Fatos e fontes / Petição inicial / Memorial | ✅ com contador de provas recebidas (3/6) e de pendências da minuta |
| Produção: checklist (Aprovar checklist), 1 Start, análise, classificação, 3 Upload, petição (DOCX, Aprovar minuta, Enviar à auditoria, Visual Law, pendências), memorial (PDF), aviso de saída sem salvar | ✅ sem mudança; o checklist diz por que "Aprovar checklist" está travado |
| Auditoria: selo, Salvar revisão, Auditoria IA, Validação humana, progresso x/16 | ✅; novo: "Alterações não salvas" ao lado de Salvar revisão e confirmação ao sair da tela sem salvar (o mesmo aviso que a Produção já tinha; antes a revisão digitada se perdia em silêncio) |
| Auditoria: requisitos da validação humana | ✅ novo bloco recolhível "O que falta para a validação humana" (as mesmas condições que já travavam o botão) |
| Auditoria: 16 itens (resposta, constatação, providência, localização/fonte), Só pendentes | ✅ campos começam com uma linha e crescem com o texto (item de 111px para ~80px; página de 2198px para ~1830px); contagem por resposta (SIM/NÃO/N/A/PENDENTE) acima da lista |
| Auditoria: Relatório e fatos novos, "Checklist e relatório PDF" | ⚠️ o botão do PDF subiu para a linha do título "Relatório de revisão" (mesma aba) |
| Auditoria: Pendências (adicionar, resolver) | ✅ Enter também adiciona |
| Protocolo: aviso de bloqueio, autuação preliminar (Salvar, Simular), registro externo (CNJ, recibo, data, Confirmação da sênior, Simular vínculo), pacote final, registro de operações | ✅ mesmas travas; o aviso mostra o que já está cumprido e o que falta; cada formulário diz que campo falta; as notas de simulação ganharam ícone para não parecer protocolo real; novo: "Alterações não salvas" e confirmação ao sair sem salvar |
| Andamentos: indicadores, Todos/Com prazo/Concluídos, Nova, Providência concluída, Avisar o cliente, Registrar andamento, processos do cliente | ✅ lista cronológica com a data à esquerda; abas com contagem; texto longo com prévia de 4 linhas e "Ver texto completo" (texto original intacto); "Concluída" em texto além do ícone |

### Atendimento

| Item | Depois |
|---|---|
| Alertas "automações paradas" e "IA pausada" + "Testar a chave e retomar" | ✅ sempre visíveis numa faixa de 49px (antes 126px); ⚠️ o texto completo e o link para Integrações ficam em "Detalhes"; o botão de retomar continua à vista |
| Título, Canal e Agente, busca (Ctrl+K), filtros, Limpar | ✅; ⚠️ o botão de filtros foi para a linha do título; Ctrl+K e "busca por mensagem" saíram do placeholder para a dica da busca; novo botão "Limpar busca" |
| Lista única, rolagem infinita, avatares, não lidas, etapas, etiquetas, ícones de modo | ✅ sem mudança de lógica |
| Cabeçalho da conversa (etapas, modo da Anne, videochamada, ⋯, Trato feito, Próxima, painel) | ✅; ⚠️ "Trato feito" já registrado aparece como ícone verde com dica (antes botão desativado) |
| Próximo passo | ✅ com o motivo visível |
| Centro de avisos, mensagens, compositor, mensagens prontas, sugestões | ✅; ⚠️ "⋯" das mensagens da Anne aparece ao passar o mouse ou focar (sempre visível no toque); a conversa continua no fim quando a área muda de tamanho, se a pessoa já estava no fim |
| Painel do cliente (Cliente, Documentos, Consulta e histórico, ProJuris), redimensionar e recolher | ✅ abas numa linha; ⚠️ "Consulta e histórico" mostra "Consulta" abaixo de 380px (nome inteiro na dica e no leitor de tela); ⚠️ aba Cliente com os dados primeiro e o resumo da IA depois de contrato e pasta |
| Diálogos (Automações, Canal e Agente, editor de mensagem pronta, anexo, apagar) | ✅ |

### Aprovações, Clientes, Contencioso

| Item | Depois |
|---|---|
| Aprovações: notícias processuais (Revisar → Recusar/Corrigir/Aprovar e enviar), indicadores, pendências por advogado, filtros, tabela, diálogo da minuta | ✅; ⚠️ escopo e hora sob o título; o ícone de atualizar virou "Atualizar"; o olho virou "Examinar"; pendências por advogado também filtram a tabela; novo "Limpar filtros"; prazo com etiqueta "Vencido"/"Hoje" |
| Clientes: Atualizar, Cadastrar, Integração ProJuris, sincronização (cadastros, andamentos), busca, tabela, Ver dados, lista própria (não sênior), ficha | ✅; ⚠️ indicadores da base, nota "Automática…" e histórico de sincronização numa linha recolhível (estado, falhas e os dois botões sempre visíveis) |
| Processos: Importar/atualizar, Sincronizar históricos, indicadores, falhas, filtros, ordenação, tabela paginada | ✅; ⚠️ período (de/até) e ordenação em "Período e ordenação" (contador e etiquetas removíveis quando ativos); a ordenação também pelos cabeçalhos, com as mesmas opções; ⚠️ polo na célula do cliente e quantidade de andamentos sob a última movimentação; ⚠️ nota técnica em "Sobre a fonte dos dados" |
| Ficha do processo: linha do tempo, Sincronizar | ✅; ⚠️ indicadores da carteira recolhidos em "Carteira do Contencioso"; novo: falha deste processo e data do histórico |
| Andamentos processuais | ✅ prévia de 3 linhas e "Ver texto completo" (texto original intacto); etiquetas de intimação/audiência/perícia/prazo pela palavra no texto (decisão da Dra.) |

### Treinamento, Configurações, Integrações

| Item | Depois |
|---|---|
| Treinamento: seletor de caso, Salvar versão, Orientações, Não pode dizer, Teste de respostas, Versões (Restaurar como rascunho) | ✅ estado de salvamento sempre visível; Enter adiciona tema; ⚠️ "Restaurar como rascunho" pede confirmação quando há alterações não salvas |
| Treinamento: instruções operacionais (prévia, ativação, desativação, edição, histórico) | ⚠️ na aba própria "Avisos operacionais" (sempre montada; trocar de aba não apaga o texto); histórico recolhido com a contagem |
| Configurações: Meu perfil, permissões, Modo das integrações, Outros serviços, Segurança documental | ✅; ⚠️ Segurança documental subiu para o topo, ao lado do perfil |
| Configurações: Integrações preparadas, Conexão n8n (endpoints), Log de auditoria | ⚠️ recolhidos com resumo real e os botões de atualizar visíveis (Integrações preparadas abre sozinho se a conferência falhar) |
| Integrações: Automações críticas (Executar agora, Enviar teste, relatório, confirmações), Monitoramento 24h (Verificar agora), Migração da agenda (Conferir, Migrar), acesso aos serviços (Verificar acesso, Testar leitura, Importar conversas, Documentação) | ✅ e nova visão geral no topo (estado real por serviço); ⚠️ lista de serviços do monitor foi para a visão geral; ⚠️ nova ordem dos blocos (acesso aos serviços antes da migração) |

### Componentes de produtividade (01/12/2026, `COMPONENTES_UI_2026-12-01.md`)

| Item | Depois |
|---|---|
| Busca rápida do cabeçalho (cliente por nome, CPF, RG, celular, petição, protocolo, CNJ → ficha em Clientes) | ✅ igual, agora dentro da paleta de comandos, que também leva a qualquer página (respeitando o acesso ao Contencioso) e tem duas ações (atalhos, recolher menu); novo atalho Ctrl/⌘+K fora do Atendimento |
| Ctrl+K do Atendimento (buscar conversa) e demais atalhos | ✅ sem mudança; listados na nova lista de atalhos (tecla "?") |
| Menu lateral | ✅ mesmas páginas, grupos e regra; a lista vem de `components/navegacao.ts` |
| Atendimento: mensagens, rolagem, leitura | ✅ sem mudança; novo botão "ir para a última mensagem" com contagem de mensagens novas do cliente |
| Tabela de casos do Painel | ✅ e agora ordenável pelos cabeçalhos (só exibição) |
| Produção: "Adicionar documentos" | ✅ e agora também soltando arquivos em "1 Start" (mesmo envio e validações) |
| Auditoria: resolver pendência | ✅ com "Desfazer" no aviso |
| Abas | ✅ mesmas abas; o fundo da ativa desliza (desligado no painel do cliente do Atendimento) |

## Redesenho com base no Studio Admin (03/12/2026, `REDESENHO_STUDIO_ADMIN_2026-12-03.md`)

### Estrutura global

| Item | Depois |
|---|---|
| Logo + "MANAGER ADV" | ⚠️ saiu do cabeçalho e foi para o topo do menu lateral (link para o Painel); no celular, com o menu fechado, a logo aparece no cabeçalho |
| Menu da pessoa (nome, papel, lista de perfis) e "Sair" | ⚠️ no rodapé do menu lateral, num menu único com perfis de acesso, "Meu perfil e configurações", "Atalhos de teclado" e "Sair"; recolhido, fica o avatar com as iniciais |
| Busca rápida e paleta Ctrl/⌘+K | ✅ mesmo componente, no cabeçalho do conteúdo (240–288px a partir de 1024px; abaixo disso, só o ícone, que abre a mesma busca) |
| Menu lateral: páginas, grupos, regra do Contencioso, badges, linha do fluxo, recolher (botão e Ctrl/⌘+B), recolher no Atendimento abaixo de 1536px | ✅ sem mudança de conteúdo nem de regra; menu agora de altura total |
| Barra de carregamento de navegação | ✅ na borda de baixo do cabeçalho |
| (novo) Trilha da página no cabeçalho | ✅ grupo e página, lidos de `navegacao.ts`; na ficha do processo, link de volta para Processos |
| "Pular para o conteúdo", notificações, toasts, confirmações | ✅ sem mudança |

### Painel (`/`)

| Item | Depois |
|---|---|
| Saudação, data, "Escritório inteiro"/"Meus casos", hora da atualização e atualizar | ✅ |
| "O que fazer hoje" (Urgente / Para hoje, "Ver todas", links) | ✅ primeiro bloco da tela; vazio agora diz o que aparece ali |
| 6 indicadores do dia | ⚠️ viraram a lista "Hoje no escritório" à direita (duas colunas abaixo de 1280px); mesmos números, cada linha leva à tela onde se resolve (Andamentos, Protocolo, Auditoria, Atendimento) |
| Colunas prazos fatais / audiências e perícias / retornos de sexta | ⚠️ abas do bloco "Agenda" (com a contagem de cada uma); abre na primeira aba com itens |
| Agenda de prazos (12 primeiros) | ⚠️ quarta aba do bloco "Agenda", com aviso "Mostrando os 12 prazos mais próximos de N" quando houver mais |
| 3 indicadores (casos, vencidos/hoje, checklists aprovadas) | ⚠️ ao lado do título "Carteira de casos" (checklists como "x de N") |
| 4 gráficos | ✅ mesmos dados; sem animação com movimento reduzido |
| Filtros (busca, status, responsável, prioridade) | ✅ dentro do bloco da tabela, com contagem "N de M casos", chips removíveis e "Limpar filtros" |
| Tabela ordenável com pendências expansíveis e link para Produção | ✅ |

### Atendimento (`/atendimento`)

| Item | Depois |
|---|---|
| Lista única de conversas, busca (Ctrl+K), filtros, Canal e Agente | ✅ a lista continua única; filtros ativos viram etiquetas removíveis uma a uma |
| Alerta de automações críticas paradas ("Detalhes") | ⚠️ saiu de cima do título e ficou logo abaixo da busca e dos filtros, sempre à vista |
| Largura da lista | ⚠️ 320px a 1366 (antes 280), 344 a 1440, 360 a 1920; a alça de largura continua |
| Cabeçalho da conversa (modo, etapa, vídeo, mais ações, Trato feito, Próxima, painel) | ✅ mesmos controles; cabeçalho e compositor passaram do cinza do WhatsApp ao branco |
| Próximo passo, Centro de avisos, mensagens, sugestões, compositor | ✅ sem mudança de conteúdo |
| Painel do cliente (Cliente, Documentos, Consulta, ProJuris) | ✅ Contrato e Pasta ganharam rótulo; Resumo da IA mostra "Ver mais" só quando o texto não cabe (texto inteiro no DOM) |
| Celular: painel do cliente em gaveta | ✅ igual |

### Fluxo do caso

| Item | Depois |
|---|---|
| Produção: seletor do caso, fio das etapas, área, fase, Salvar, Gerar minuta com IA, abas | ✅ |
| Produção: (novo) Caso/Quadro | ✅ o Quadro mostra as etapas 2 a 5 em raias com contagem; só leitura, abre o caso |
| Produção: (novo) "Próximo passo" | ✅ 4 passos com o motivo de cada trava (espelha a regra) e link para a aba; abaixo de 1280px fica depois das abas |
| Produção: checklist, Aprovar checklist, 1 Start, Adicionar documentos, Pacote 3 Upload, minuta, Aprovar, Enviar à auditoria | ⚠️ mesmas ações; Aprovar e Enviar à auditoria passaram ao cabeçalho do bloco da minuta; "1 Start" virou bloco próprio |
| Aprovações: notícias processuais, filtros, tabela, Examinar, diálogo, Salvar responsável e prazo | ✅ |
| Aprovações: pendências por advogado | ⚠️ na coluna lateral ("Pendências por advogado"), com o mesmo filtro por clique; "Limpar filtros" agora nas etiquetas e no vazio, só com filtro ativo |
| Auditoria: checklist de 16 itens, abas, Salvar revisão, Auditoria IA, Validação humana | ✅ ações numa linha com as abas; (novo) chave "Só pendentes" |
| Auditoria: requisitos da validação humana e resultado | ⚠️ blocos "Situação da auditoria" e "O que falta para a validação humana", sempre à vista |
| Protocolo: autuação, registro externo, pacote final, registro de operações | ⚠️ "Salvar dados" acima dos dois formulários (salva os dois juntos, com aviso de não salvo); registro de operações agrupado por dia |
| Andamentos: indicadores, filtros, lista, Registrar andamento, Processos do cliente, aviso ao cliente | ⚠️ "Registrar andamento" e "Processos do cliente" na coluna lateral; diálogo do aviso com os mesmos textos e indicador "Gerando · tempo" |

### Clientes e Contencioso

| Item | Depois |
|---|---|
| Clientes: Integração ProJuris, Atualizar, Cadastrar cliente, sincronização ProJuris | ✅ estado da sincronização em pílula |
| Carteira ProJuris: busca, Atualizar do ProJuris, tabela, paginação | ✅ num cartão só |
| Cadastro ProJuris ("Ver dados"), edição de campos | ⚠️ abre numa gaveta à direita (672px) em vez de substituir a lista; `?clientId=` continua abrindo |
| Meus clientes: busca, situação, origem, tabela, "n de total" | ✅ (novo) etiquetas de filtro e ordenação por Cliente e Casos |
| Ficha do cliente local: dados, etapas, Casos e processos, Documentos (Baixar), Checklist, Histórico, Registrar histórico, Abrir produção | ⚠️ em gaveta de 896px; "Todos os clientes" virou o fechar da gaveta (X ou Esc), com a mesma navegação; (novo) copiar CPF e celular, contadores nas abas |
| Contencioso: busca, filtros, período, ordenação, tabela/linha do tempo, paginação, sincronizações | ✅ dentro de um cartão; filtros continuam na URL; (novo) etiquetas de filtro e da ordem atual |
| Andamentos processuais | ⚠️ linha do tempo agrupada por dia, com dia da semana e data relativa |
| Ficha do processo: 9 campos, histórico, Sincronizar processo, filtros, "Sobre a fonte dos dados" | ⚠️ duas colunas a partir de 1280px; links dos clientes na descrição do título; carteira do Contencioso recolhida nesta tela (falhas continuam à vista) |

### Escritório e login

| Item | Depois |
|---|---|
| Treinamento: orientações, "Não pode dizer", testes, exemplos, versões, avisos operacionais, Salvar versão | ✅ mesmas ações em blocos; (novo) confirmação ao sair com alterações não salvas |
| Configurações: perfil, segurança documental, integrações (n8n, credenciais, outros serviços), log de auditoria | ⚠️ em três abas (menu lateral a partir de 1024px) em vez de uma página longa; painéis montados; (novo) confirmação ao sair com o perfil não salvo |
| Integrações: visão geral, automações críticas, monitoramento 24h, migração da agenda, acesso aos serviços | ✅ mesmas ações e estados reais; "Mostrar todos os eventos" usa o `Switch`; "Descrição original" mostra 2 linhas com "mostrar mais" (antes fechada, texto intacto) |
| Login: entrar, cadastrar, voltar, Google, Lovable | ✅ lógica idêntica; layout em duas colunas; saiu o traço animado decorativo |

## Front-end do Váltrio ADV (06/12/2026, `REDESENHO_VALTRIO_2026-12-06.md`)

Comparação com a `main` em `84ef55d` (a rodada do Studio Admin acima é o "antes"). Resultado: **nenhum ❌**. Conferido
na demonstração local; as capturas de antes e depois estão em `research/capturas/valtrio-2026-12-06/`.

### Estrutura global

| Item | Depois |
|---|---|
| Logo CS + "MANAGER ADV" no topo do menu (link para o Painel) | ✅ mesma logo, sem alteração; menu de 264px em teal profundo com brilho suave |
| Menu lateral: páginas, grupos, regra do Contencioso, badges, recolher (botão e Ctrl/⌘+B), recolher no Atendimento abaixo de 1536px | ✅ mesmos itens e regras, lidos de `navegacao.ts`; o item aberto ganha uma pílula que desliza; badges como contagem; no celular, gaveta à esquerda |
| (novo) Identificação do escritório no menu ("CS Lawyers \| Advocacia") | ✅ só leitura; o sistema atende um escritório |
| (novo) Cartão da Anne no rodapé do menu | ✅ estado real do monitoramento e hora da última mensagem enviada, com link para Integrações → monitoramento; só para sênior/admin |
| Pessoa conectada (perfis, "Meu perfil e configurações", "Atalhos de teclado", Sair) | ✅ mesmo menu; Sair também como botão ao lado |
| Trilha da página | ✅ "CS Lawyers › página" com o ícone da página; na ficha do processo, link de volta para Processos |
| Busca rápida e paleta Ctrl/⌘+K, lista de atalhos ("?") | ✅ mesmo componente; campo de 42px, até 440px a partir de 1024px (abaixo disso, só o ícone) |
| (novo) "Novo caso" na barra superior | ✅ abre o diálogo "Cadastrar cliente e caso" de Clientes (mesmo formulário e mesma gravação) |
| Cabeçalho de cada página (título, descrição, ações) | ✅ mesmo texto e mesmas ações, agora com o ícone da página ao lado do título |
| Barra de carregamento, "Pular para o conteúdo", confirmações | ✅ sem mudança |
| Avisos (toasts) com "Tentar novamente" | ⚠️ escuros, no canto inferior direito (no Atendimento, superior direito); mesmas ações |

### Painel (`/`)

| Item | Depois |
|---|---|
| Saudação, data, "Escritório inteiro"/"Meus casos", hora da atualização e atualizar | ✅ no resumo do dia, no alto da tela |
| (novo) Resumo do dia | ✅ frase com tarefas de hoje, urgentes e conversas aguardando resposta; "Ver aprovações" (link para Aprovações); "Prazos em aberto" (abre a aba Prazos); anel "checklists aprovadas" |
| (novo) Filtro por etapa (Todos, Atendimento, Produção, Auditoria, Protocolo, Andamentos, com contagem) | ✅ filtra quadro, lista e prazos; aparece como etiqueta removível na lista |
| (novo) Quatro indicadores (prazos fatais em 7 dias, checklists sem aprovação, conversas aguardando resposta, casos em auditoria) | ✅ números reais, cada um leva à tela onde se resolve |
| "O que fazer hoje" (Urgente / Para hoje, "Ver todas", links) | ⚠️ aba "Quadro" da Fila de trabalho, com as mesmas tarefas e links; (novo) coluna "Próximos 7 dias" com prazos fatais de 3 a 7 dias e audiências/perícias marcadas |
| 6 números do dia ("Hoje no escritório") | ✅ na lateral, com os mesmos links |
| Agenda: prazos fatais, audiências e perícias, retornos de sexta | ⚠️ linha do tempo na lateral com filtros Tudo / Prazos fatais / Audiências e perícias / Retornos de sexta (com contagem); cada item abre o caso em Andamentos |
| Agenda de prazos (12 primeiros, aviso quando há mais) | ⚠️ aba "Prazos" da Fila de trabalho; mostra os 12 mais próximos e (novo) "Ver todos os N prazos" |
| Carteira de casos: 3 números | ✅ no bloco "Carteira de casos" |
| 4 gráficos | ⚠️ três continuam no bloco "Carteira de casos"; o de casos por etapa virou as barras "Casos por etapa" da lateral, com os mesmos números |
| (novo) "Atividade" | ✅ as seis movimentações mais recentes já carregadas, com link para o caso |
| Filtros (busca, status, responsável, prioridade), contagem, chips e "Limpar filtros" | ✅ aba "Lista", mesmos filtros e mesma ordem |
| Tabela ordenável com pendências expansíveis e link para Produção | ✅ aba "Lista" |
| Carregando, erro com "Tentar novamente", vazio | ✅ |

### Atendimento (`/atendimento`)

| Item | Depois |
|---|---|
| Lista única de conversas, busca (Ctrl+K), filtros, Canal e Agente | ✅ a lista continua única; item aberto com fundo teal claro e faixa à esquerda |
| Alerta de automações críticas paradas ("Detalhes") | ✅ logo abaixo da busca, sempre à vista |
| Cabeçalho da conversa (modo Automático/Híbrido/Humano/Bloqueado, etapa, vídeo, mais ações, Trato feito, Próxima, painel) | ✅ mesmos controles e comportamento |
| Próximo passo, Centro de avisos, mensagens, sugestões, mensagens prontas ("/"), anexos, compositor | ✅ sem mudança; bolhas e papel de parede do WhatsApp mantidos |
| Painel do cliente (Cliente, Documentos, Consulta, ProJuris), alças de largura | ✅ lista, conversa e painel viram três cartões com borda e 16px entre eles; as alças continuam |
| Celular: lista acima da conversa, painel do cliente em gaveta | ✅ igual |

### Demais telas

| Item | Depois |
|---|---|
| Produção, Aprovações, Auditoria, Protocolo, Andamentos, Clientes (e gavetas), Contencioso, Treinamento, Configurações, Integrações | ✅ mesma estrutura, mesmas ações e estados; mudaram só os componentes base (painéis de 20px, botões, campos, abas com pílula, etiquetas, diálogos, gavetas, menus) e o cabeçalho com ícone |
| Abas de todas as telas (inclusive as verticais de Configurações) | ✅ mesmas abas; a ativa em teal com texto branco, contagens legíveis |
| Diálogos e confirmações | ✅ mesmos textos e botões; título em Inter, raio de 20px |

## Nome do cliente (07/12/2026, `ANNE_NOME_IDENTIFICACAO_2026-12-07.md`)

Correção da Anne, não rodada visual. Única mudança de tela:

| Item | Depois |
|---|---|
| Canal e Agente → WhatsApp do escritório: "Nomes da agenda" (atualizar), entrada de novos contatos | ✅ entrada igual; "Atualizar nomes" virou "Sincronizar contatos do WhatsApp" (10/12/2026, sênior/admin), com resumo da leitura e confirmação de remoção em massa (docs/WHATSAPP_NOMES_CONTATOS_2026-12-10.md) |
| Canal e Agente → WhatsApp do escritório: "Nomes informados na conversa" | ✅ novo: "Conferir nomes" lista os nomes gravados que não são nome de pessoa; "Corrigir N" (com confirmação) remove só os que são resposta de conversa; sênior/admin |

## Mensagens de voz no Atendimento (07/12/2026, `ATENDIMENTO_AUDIO_2026-12-07.md`)

Função nova pedida pela equipe, não rodada visual.

| Item | Depois |
|---|---|
| Áudio recebido na conversa (antes: botão de tocar com ondas ilustrativas e, ao clicar, o player padrão do navegador) | ✅ player próprio: tocar/pausar, barra de progresso (clique, arraste, setas), tempo, velocidade 1×/1,5×/2×; toca por URL assinada de 5 min pedida ao servidor só ao tocar |
| Áudio sem arquivo guardado | ✅ continua visível, com "Áudio não guardado" |
| Áudios guardados antes de 07/12 | ✅ tocam no player novo |
| Compositor: anexar, agenda rápida, ações da etapa, mensagens prontas, sugerir com IA, campo de texto, "/" atalhos, enviar | ✅ todos continuam; durante a gravação de voz ficam ocultos (montados) e voltam ao descartar ou enviar |
| Compositor em conversa estreita (campo de texto na linha de baixo) | ✅ igual; o microfone fica na linha das ferramentas |
| (novo) Gravar mensagem de voz | ✅ microfone no compositor; tempo, nível e limite de 10 min; prévia (ouvir, regravar, descartar); envio com confirmação pelas mesmas regras do texto |
| Mensagem enviada: "Não enviada"/"Tentar novamente", envio incerto com confirmação | ✅ valem também para o áudio (reenvia o mesmo arquivo com o mesmo id) |
| Anne com áudio do cliente | ✅ sem mudança: não responde nem transcreve áudio |

### Emojis no campo de resposta (07/12/2026, seção "Emojis" do mesmo registro)

Função nova pedida pela equipe logo depois do áudio. Conferido na demonstração em 1440×900, 1024×768, 768×1024 e
390×844.

| Item | Depois |
|---|---|
| (novo) Inserir emoji | ✅ botão "Inserir emoji" entre o campo de texto e o microfone; seletor com busca em português e 7 categorias; o emoji entra no cursor sem apagar o texto e vai pelo envio de sempre |
| Compositor: anexar, agenda rápida, ações da etapa, mensagens prontas, sugerir com IA, campo de texto, enviar | ✅ todos continuam, na mesma ordem |
| "/" atalhos, Enter para enviar, Shift+Enter para nova linha | ✅ iguais; o emoji inserido entra no texto como qualquer caractere |
| Gravador de voz | ✅ igual; durante a gravação o botão de emoji fica oculto com as outras ferramentas |
| Compositor em conversa estreita (campo de texto na linha de baixo) | ✅ igual; o botão de emoji fica na linha das ferramentas, ao lado do microfone (390 px: 7 botões numa linha) |
| Aviso de "Alterações não salvas" | ✅ sem mudança: o campo de resposta nunca teve esse aviso (é dos formulários salvos por botão) |
| Envio: regras, fila, UltraMsg, Anne | ✅ nenhum arquivo de servidor alterado |

## Botão geral da Anne (07/12/2026, `ANNE_PAUSA_GERAL_2026-12-07.md`)

Função nova pedida pela Dra., não rodada visual; muda rotinas de servidor da Anne (descritas no registro). Conferido
na demonstração em 1366×768, 768×1024 e 375×812, com a Anne ativa e pausada.

| Item | Depois |
|---|---|
| Cabeçalho: menu, trilha, busca rápida, "Novo caso" | ✅ iguais; no celular a logo não encolhe mais com o controle novo ao lado |
| (novo) Estado da Anne no cabeçalho de todas as telas | ✅ "Anne ativa" + "Pausar a Anne" ou "Anne pausada" + "Retomar"; só o botão no celular; sem permissão, só o estado |
| (novo) Faixa "A Anne está pausada em todas as conversas" | ✅ só enquanto pausada, em todas as telas: desde quando, há quanto tempo, quem pausou e "Retomar a Anne" (com confirmação) |
| Painel: resumo do dia, filtros, indicadores, quadro e listas | ✅ iguais; (novo) cartão da Anne logo abaixo do resumo, com o botão de 48 px |
| Atendimento: lista única, alerta de automações críticas abaixo da busca, conversa, painel do cliente | ✅ iguais; com a faixa à vista a área encolhe pela altura dela (sem rolagem dupla) |
| Centro de avisos da conversa | ✅ igual; (novo) aviso prioritário quando o cliente escreve com a Anne pausada |
| Canal e Agente → chave "Agente de IA" | ✅ a mesma chave do botão (mesma permissão); texto de ajuda novo; a auditoria do salvamento diz "Anne ligada/desligada" |
| Cartão da Anne no rodapé do menu (monitoramento) | ✅ sem mudança |
| Mensagens da equipe (texto, voz, anexo), reserva e alteração de consulta pela equipe, checklist, funil, notícia aprovada pela revisora | ✅ continuam saindo com a Anne pausada |
| Confirmação 40 min antes e relatório do Fernando | ✅ mudança autorizada: param com a Anne pausada (decisão da Dra. de 07/12/2026, "Sim, parar também"): a confirmação barrada vira aviso prioritário com o texto pronto e não sai depois da retomada; o relatório sai atrasado se a retomada ocorrer na janela de 2 h. Sem a pausa, iguais |
| Integrações → Automações críticas | ✅ mesmos dados e ações; com a Anne pausada mostra selo "Pausadas com a Anne", aviso no topo e "não sai: Anne pausada" nas consultas do dia (antes dizia que a Anne "não afeta estas automações") |
| Teste do painel, envio manual do relatório corrigido | ✅ continuam com a Anne pausada (ação de quem clica) |

## Celular (07/12/2026, `CELULAR_2026-12-07.md`)

Pedido da Dra. para usar o sistema pelo celular. Só visual e layout. Conferido na demonstração local a 375×812,
360×780 e 768×1024 com toque emulado e a 1440×900 e 1280×800 com mouse. Resultado: **nenhum ❌**.

| Item | Depois |
|---|---|
| As 13 telas com menu (Painel, Atendimento, Produção, Aprovações, Auditoria, Protocolo, Andamentos, Clientes, Processos, Andamentos processuais, Treinamento, Configurações, Integrações) | ✅ mesmas seções, ações e textos; sem rolagem horizontal nem texto abaixo de 12px em nenhum tamanho medido |
| Desktop (mouse) | ✅ igual: mesma altura de página e mesmos controles em todas as telas a 1440×900 e 1280×800 |
| Botões, campos, seletores, abas, itens de menu, "Fechar" de diálogo e gaveta, interruptores e caixas de seleção | ✅ mesmos; no toque, maiores (40–44px) |
| Menu lateral (gaveta no celular) | ✅ mesmos itens; (novo) fecha sozinho a cada troca de tela |
| Busca rápida, paleta Ctrl/⌘+K, "Novo caso", controle da Anne | ✅ iguais; cabem a 360px |
| Diálogos e confirmações | ✅ mesmos textos e botões; no celular com margem e rolagem interna |
| Tabelas largas (Painel → Lista, Auditoria, Contencioso) | ✅ mesmas colunas, rolando de lado dentro do bloco; (novo) sombra na borda que ainda tem colunas |
| Atendimento: lista única, busca, filtros, Canal e Agente | ✅ iguais; no celular ocupam a tela quando nenhuma conversa está aberta |
| Atendimento: alerta de automações críticas e de pausa da IA | ✅ sempre à vista; no celular com conversa aberta, no topo, acima dela |
| Atendimento: conversa (cabeçalho, modos, Trato feito, Próxima, avisos, mensagens, compositor, voz, emoji) | ⚠️ no celular a conversa ocupa a tela e a lista fica atrás dela: (novo) "Voltar para a lista de conversas" no cabeçalho e voltar do aparelho, com a lista na mesma posição. Computador e tablet iguais |
| Atendimento: painel do cliente | ⚠️ no celular abre só pelo botão de detalhes (antes também abria sozinho ao entrar na conversa); mesma gaveta, mesmo conteúdo |
| Atendimento: menu da mensagem (Editar, Apagar para mim, Apagar para todos) | ✅ mesmo menu e mesmas regras; no toque a seta fica sempre à vista, com área de 44px |
| Atendimento: lápis de editar mensagem pronta | ✅ antes invisível no toque (só com o mouse por cima); agora à vista |
| Regras, permissões, textos oficiais, envio, Anne, servidor | ✅ nenhum arquivo de servidor ou de regra alterado |

## Arquivos recebidos: guardar, abrir e baixar (08/12/2026, `ARQUIVOS_RECEBIDOS_2026-12-08.md`)

| Item | Depois |
|---|---|
| Documento do cliente na conversa (antes: cartão que abria a prévia; Baixar só dentro da prévia; todos os arquivos baixados ao abrir a conversa) | ✅ cartão abre a prévia; botão Baixar ao lado, à vista; o arquivo só é lido ao abrir ou baixar |
| Foto do cliente | ✅ igual no balão; Baixar no canto (ao passar o mouse; sempre visível no toque); formato que o navegador não mostra vira cartão de arquivo |
| Prévia | ✅ PDF, fotos e Baixar como antes; (novo) vídeo, áudio, texto/CSV, Word (.docx, só o texto) e Excel (.xlsx, só os valores); formato sem prévia explica e oferece Baixar |
| Arquivo não guardado ("Arquivo não guardado (…)") | ✅ continua visível com o motivo; (novo) nome original do arquivo e "Tentar de novo" |
| Formatos guardados | ✅ todos os de antes; (novo) qualquer outro, como arquivo genérico; programa continua recusado, com o motivo |
| Anexo da equipe (clipe, arrastar/colar), Documentos, Produção, registro da consulta | ✅ sem mudança na tela; nome com acento deixou de ser recusado pelo armazenamento |

## Interface honesta (A12, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

Ação aprovada pela Dra.: sai o que se dizia "demonstração" ou simulado sem ser, e o que só podia dar erro fica escondido
com o motivo à vista.

| Item | Depois |
|---|---|
| Protocolo: "Simular autuação" e "Simular vínculo" | ⚠️ (09/12/2026: o "Simular vínculo" foi trocado pela conferência real da A24) aparecem só com o canal do Atendimento desligado, a mesma condição em que já podiam rodar (com o canal real davam "Integração não conectada"); com o canal real, uma nota diz como é feito de verdade (portal do tribunal; cadastro no ProJuris pela equipe). "Salvar dados" e "Confirmação da sênior" não mudaram |
| Painel do cliente → Consulta: tocador da gravação | ⚠️ saiu: o botão não tocava nada e a barra ficava parada em um terço (a gravação fica no Plaud). A duração continua, em texto |
| Painel do cliente → Automações | ✅ mesma lista; "demonstração" virou "previsto para", com uma linha dizendo que é previsão e quem envia de verdade |
| Painel do cliente → ProJuris | ✅ mesmos dados; o texto diz que são registros guardados no MANAGER ADV, sem "demonstração" |
| Configurações → "Modo das integrações" | ✅ virou "Serviços do sistema", com o mesmo link para Integrações; a frase "Ações externas simuladas" saiu (WhatsApp, ProJuris, Drive e Agenda são reais) |
| Configurações → Outros serviços | ✅ mesmos seis; ProJuris, Google Drive e Google Agenda: "Em uso · estado em Integrações"; n8n, Jusbrasil e Tribunais: "Não conectado" |
| Configurações → Integrações preparadas | ✅ mesmas quatro linhas; a da IA mostra o serviço e o modelo reais (Lovable AI, openai/gpt-6-astra) em vez de "Claude Sonnet 5"; UltraMsg não aparece mais como "ativação pendente" |
| Configurações → Conexão n8n | ✅ mesma tabela; o resumo diz que nenhuma ação usa o n8n |
| Integrações → Acesso aos serviços: cartão do UltraMsg | ⚠️ sem "Verificar acesso" (sempre respondia erro); nota aponta a linha "WhatsApp (UltraMsg)" da Visão geral. "Importar conversas do WhatsApp" não mudou |
| Canal e Agente: opção "Desligado (demonstração)" | ✅ mesma opção, agora "Desligado (nada é enviado)" |
| ProJuris (Contencioso): "Automática: pendente de Inngest" | ✅ diz o que roda: até 10 processos a cada 10 min pelo monitor de 5 min (ritmo da A21; antes, 3 a cada 30 min) |
| Biblioteca: "No sistema" de T04, T11.2, T12.2 e T12.3 | ✅ descreve a rotina que existe (monitor de 5 min); o texto oficial das mensagens não mudou |

## Coluna ProJuris do Atendimento (A18, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

Ação aprovada pela Dra.: a aba ProJuris do painel do cliente mostra dados reais da cópia do ProJuris, com a hora da
leitura, e oferece o vínculo quando falta.

| Item | Depois |
|---|---|
| Registros locais (processos, andamentos, prazos, informações do caso, arquivos, "Abrir Andamentos") | ✅ todos continuam, numa parte própria, "Registros do MANAGER ADV" |
| "Ver conexão" | ✅ mesmo link para Integrações, no fim da aba ("Ver conexão com o ProJuris") |
| Cadastro no ProJuris | ✅ novo: sênior/admin (e o advogado júnior desde a A11, só leitura) veem o cadastro vinculado (nome, código, CPF mascarado, telefone, e-mail, cidade), os processos em que a pessoa é cliente e os 3 últimos andamentos públicos, com a hora da lista de clientes e de cada processo. Outros perfis veem o aviso de que esses dados são da sênior e da administração |
| Vínculo | ✅ novo: sem vínculo, mostra o cadastro encontrado pelo CPF ou telefone da conversa (só um que confira) e "Vincular cadastro", com confirmação; vínculo pendente por CPF continua no aviso "Vínculo pendente" da conversa |
| Audiências e perícias | ✅ novo: as registradas na conversa, com data, hora e situação (aviso em revisão, cliente avisado, redesignada, cancelada) |

## Tela Andamentos ligada ao ProJuris (A30, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

Ação aprovada pela Dra.: a tela mostra a cópia do ProJuris e o aviso ao cliente passa pelo envio real, com revisão.

| Item | Depois |
|---|---|
| Indicadores, filtro, movimentações, "Nova", prazo, "Providência concluída", "Registrar andamento", "Processos do cliente" | ✅ todos continuam iguais |
| Andamentos no ProJuris | ✅ novo bloco no topo: os 10 andamentos públicos mais recentes de cada processo do cliente, com a hora da leitura; sênior/admin e, desde a A11, o advogado júnior (os outros perfis veem o aviso); sem vínculo, aponta para a aba ProJuris do Atendimento |
| "Avisar o cliente" | ⚠️ antes só simulava (com o canal ligado dava "Integração não conectada"); agora envia pelo WhatsApp do escritório como mensagem da equipe, depois de marcar "Conferi o aviso com o texto original do andamento". Vale também para os andamentos do ProJuris |
| Situação do aviso | ✅ "Cliente avisado pelo WhatsApp em …" só com o recibo do UltraMsg; também mostra canal desligado, envio incerto (conferir no Atendimento) e falha ("Tentar de novo" reenvia o mesmo texto). Registro marcado antes de 08/12/2026 diz que o envio era só simulado e libera o botão |
| Rodapé "ProJuris / WhatsApp: demonstração" | ✅ saiu; o rodapé diz que as movimentações da lista são registradas à mão |

## Equipe nos mesmos casos (A11, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

Ação aprovada pela Dra. (D01: login próprio para cada pessoa). Vale depois do SQL `docs/sql/A11_equipe_nos_casos.sql`;
antes dele, cada login continua com a própria conta, como hoje.

| Item | Depois |
|---|---|
| Casos, checklist, área de trabalho, arquivos do caso | ✅ continuam; ficam na conta do escritório (a dona da entrada do WhatsApp) e a equipe trabalha neles com o próprio login, conforme o papel |
| Aprovações (checklist, minuta, auditoria, protocolo) | ✅ mesmas regras de papel; ficam presas ao caso e guardam quem aprovou |
| Mensagens prontas, treinamento, biblioteca, automações, instruções, entrada do WhatsApp | ✅ continuam; passam a ser do escritório (quem pode editar continua o mesmo) |
| Painel e Clientes | ✅ continuam; "meus casos" inclui os casos do escritório para a equipe; a saudação usa o nome de quem entrou |
| Atendente (só o papel "atendente") | ⚠️ decisão da Dra.: vê só o Atendimento (conversas e ficha do cliente na conversa). Menu, busca rápida e "Novo caso" mostram só o que ela usa; outra tela leva ao Atendimento; Produção, Auditoria, Protocolo, Andamentos, Clientes e ProJuris recusam no servidor |
| Advogado júnior | ✅ novo: lê a aba ProJuris da conversa e o bloco do ProJuris em Andamentos (vincular continua sênior/admin) |
| "Conta master" por e-mail no envio | ✅ saiu: não liberava nada (a regra que ela liberava vale para todos desde 26/11) |
| Salvar Produção, Auditoria, Protocolo, Treinamento e Configurações | ✅ continua; cada salvamento grava só o que aquela tela mudou, campo a campo; se outra pessoa mudou o mesmo campo nesse meio-tempo, nada é gravado e a tela avisa |

## Agenda do ProJuris no Painel (A22, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

Ação aprovada pela Dra. (D14: dentro do Painel).

| Item | Depois |
|---|---|
| Resumo do dia, fila de trabalho, quadro, lista, prazos, carteira, lateral (hoje, agenda, atividade, etapas) | ✅ todos continuam iguais; os prazos fatais continuam sendo só os marcados no MANAGER ADV |
| Agenda do ProJuris | ✅ novo bloco: prazos, audiências, perícias, compromissos e tarefas em aberto no ProJuris (7 dias atrás a 45 à frente), com a hora da leitura, filtro por tipo e "Atrasados"; leitura antiga, sem leitura e falha aparecem como tal; não aparece para quem é só atendente |

## Revisão do júnior (A16, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

| Item | Depois |
|---|---|
| Auditoria: checklist individual, relatório e fatos novos, pendências, Auditoria IA, Salvar revisão, Validação humana | ✅ todos continuam; a validação também entra no histórico, com quem validou |
| Devolver à Produção | ✅ novo: júnior ou sênior, com instruções obrigatórias, só com o caso "Em auditoria"; o caso volta para "Em redação" (a etapa não volta) |
| Pedir documentos | ✅ novo: os documentos entram no checklist do caso como pendentes (sem duplicar) e o caso volta para a Produção; nada é enviado ao cliente por aqui |
| Histórico da revisão | ✅ nova aba na Auditoria: envios, devoluções, pedidos e validações, com quem fez, quando, as instruções e se o material mudou depois |
| Fila de revisão | ✅ novo bloco na Auditoria; tarefas "Revisão pendente" e "Devolvido pela auditoria" no Painel; contadores do menu da Auditoria (aguardando revisão) e da Produção (inclui devolvidos) |
| Aviso | ✅ novo: aviso na tela quando um caso chega à auditoria (para quem revisa, ou só para quem foi designado em Aprovações) e quando um caso é devolvido (para a equipe); quem fez o passo não é avisado |
| Produção: "Enviar à auditoria" | ✅ continua com as mesmas travas; agora grava o envio no histórico; aviso no alto quando a auditoria devolveu o caso |

## Pedir documentos ao cliente (A17, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

| Item | Depois |
|---|---|
| Produção: checklist de provas (marcar recebido, aprovar checklist) | ✅ continua igual; novo botão "Pedir ao cliente" e "pedido em dd/mm" ao lado do documento pendente já pedido |
| Auditoria: pendências (acrescentar, resolver, desfazer) | ✅ continua igual; novo botão "Pedir ao cliente" e "pedido em dd/mm" ao lado da pendência já pedida |
| Pedido ao cliente | ✅ novo: lista marcável (documentos pendentes marcados; pendências da revisão desmarcadas), texto montado do "Lembrete de faltantes (proposto)" de Mensagens prontas, editável, com conferência obrigatória; sai pelo envio da equipe, fica na conversa e marca cada item com a data só com o envio aceito pelo canal |
| Pedidos de documentos do Atendimento ("Pedir documentos", "Documentos faltantes") | ✅ continuam iguais |

## Gargalos e produtividade (A45, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

| Item | Depois |
|---|---|
| Painel: Assessor, fila de casos, agenda do ProJuris, Carteira de casos, lateral (Casos por etapa e demais) | ✅ continuam iguais |
| Avanço de etapa do caso | ✅ continua igual; grava também a data de entrada na etapa (`etapaDesde`) |
| Gargalos e produtividade | ✅ novo bloco no Painel: por etapa (do contrato assinado ao cadastro no ProJuris), casos, o mais antigo na etapa e os parados há mais de 7 dias; para sênior/admin, contagens por pessoa dos últimos 30 dias (aprovações por tipo, mensagens da equipe, devoluções e pedidos da auditoria). Definições propostas para a Dra. aprovar |

## Governança do Treinamento de IA (A28, plano de 08/12/2026, `PLANO_IMPLEMENTACAO_2026-12-08.md`)

| Item | Depois |
|---|---|
| Orientações: instruções e "Não pode dizer" | ✅ mesmos campos; gravados só pelo servidor. Sênior/admin: "Salvar versão" (vale na hora, em nome dela). Demais da equipe: "Propor versão" (vale depois da aprovação). Campo opcional "O que mudou" |
| Avisos operacionais | ✅ continuam iguais |
| Teste de respostas | ✅ virou "Teste com a Anne": mesmo modelo, mesmas regras fixas e mesmo formato da Anne, com o rascunho da tela; não salva nem publica (antes salvava uma versão e usava outro modelo) |
| Exemplos revisados | ✅ continuam; guardar exemplo entra na hora para sênior/admin e vira proposta para os demais |
| Versões | ✅ histórico com autor, situação (em vigor, aguardando aprovação, recusada), quem decidiu e quando; "Restaurar como rascunho" virou "Abrir como rascunho"; Aprovar e Recusar para sênior/admin; versões antigas marcadas "sem registro de autor" |
| Regras do sistema | ✅ nova aba, só leitura: prompts fixos da Anne e da IA jurídica |
| Resposta da Anne | ✅ guarda o modelo e o código da versão do Treinamento; aparece ao passar o mouse sobre "ANNE" na conversa |
| Charter de prompts | ✅ rascunho v0.1 em `docs/PROMPT_CHARTER.md`, só com regras que já valem, para a Dra. aprovar |

## Base jurídica por área (A27, plano de 08/12/2026)

| Item | Depois |
|---|---|
| Treinamento de IA → Teses e provas | ✅ novo: por área (Previdenciário, Trabalhista, Civil / alimentos), teses (título, quando se aplica, fundamento conferido), provas e itens de conferência. Gravado só pelo servidor, com versão, autor e aprovação, no mesmo molde das orientações da Anne |
| Ponto de partida | ✅ só Civil / alimentos: "Trazer do prompt atual" copia as provas (seção 17) e a auditoria final (seção 29) do prompt que já existe, como rascunho. Nenhuma tese vem pronta |
| Produção → Teses e provas | ✅ nova aba: teses indicadas pela IA na última minuta ("Da base" ou "Sugestão da IA"), com fatos, provas, fundamento e pedido, e as provas com a situação (no caso, pedir ao cliente, conferir) |
| Auditoria → Checklist individual | ✅ as 16 categorias continuam iguais e continuam sendo a trava da validação; abaixo, "Conferência da área" com os itens da base da área, preenchidos pela IA e editáveis, sem travar |
| Relatório PDF da auditoria | ✅ inclui os itens da conferência da área |
| Prompt da IA jurídica | ✅ recebe a base aprovada da área do caso; o prompt de Civil / alimentos (civil.txt) continua o mesmo |

## ProJuris só com leitura (A23 e A24, D02 de 09/12/2026)

| Item | Depois |
|---|---|
| Atendimento → aba ProJuris | ✅ nova "Conferência pelo CPF" (sênior, júnior, administração; sem vínculo confirmado): busca ao vivo no ProJuris, só leitura, e mostra já cadastrado, não encontrado (com os dados da conversa para copiar), mais de um ou a conferir. Cópia, vínculo e registros locais iguais |
| Atendimento → Trato feito | ✅ mesmo fluxo (mensagem 05, pasta, documentos base); depois dele, a conferência pelo CPF roda em segundo plano e avisa o resultado. Sem CPF ou sem papel, nada roda |
| Protocolo → Registro do protocolo externo | ✅ "Simular vínculo" (não fazia nada) trocado por "Conferir no ProJuris": confere o CNJ na cópia do ProJuris e liga o caso ao processo achado. "Confirmação da sênior" e "Simular autuação" iguais |
| Gravação no ProJuris | ⏸ nada é gravado (pessoa, processo, etapas): D02 em "só leitura" |

## LGPD: aviso de gravação e exportação (A07, parte do sistema, plano de 08/12/2026)

| Item | Depois |
|---|---|
| Atendimento → Iniciar videochamada | ✅ mesmo texto e mesma frase "A chamada será gravada e transcrita."; com o recibo do WhatsApp, o servidor registra o aviso na conversa (quem, quando, consulta) e no registro de auditoria. Canal desligado ou envio com falha: nada é registrado |
| Atendimento → aba Consulta | ✅ nova linha: último aviso de gravação registrado ou "não registrado" |
| Clientes → ficha do cliente | ✅ novo botão "Exportar dados (LGPD)", só sênior/admin, com confirmação: arquivo JSON com todos os casos do cliente (conversa, estado da Anne, checklist, aprovações, trabalho jurídico, lista de arquivos). Registrado na auditoria |
| Exclusão a pedido do cliente | ⏸ não feita: espera a regra da Dra. (guarda profissional) |

## Padrão de movimento (12/12/2026, `MOVIMENTO_2026-12-12.md`)

Só animações, transições e microinterações. Resultado: **nenhum ❌**; nenhuma página, ação, informação ou texto mudou.

| Item | Depois |
|---|---|
| Todas as telas do menu (desktop, 375×812, 360×780, 768×1024) | ✅ mesmas páginas, blocos e ações; só a duração e a curva dos movimentos mudaram |
| Botões, menus, modais, gavetas, abas, recolher | ✅ mesmos controles e comportamento; abrem e fecham com os tokens novos |
| Atendimento (lista, conversa, painel do cliente, avisos) | ✅ igual; mensagens novas e atualizações em tempo real deixam de animar; alerta de automações críticas continua abaixo da busca, à vista |
| Painel (resumo, indicadores, quadro, prazos, lateral) | ✅ mesmo conteúdo; entra mais rápido; brilhos e orbes param de se mover |
| Indicadores de estado (pontos "ao vivo", Anne ativa) | ✅ continuam com a mesma cor e texto; pulsam duas vezes e param |
| Movimento reduzido | ✅ tudo direto ao estado final, sem escala nem deslocamento |

## Fora do alcance do redesenho (não muda)

Rotinas de servidor (`monitorar-ana` e etapas), webhooks, Anne, biblioteca oficial de mensagens, Google
Agenda/Meet/Drive, ProJuris, geração DOCX/PDF, MCP, regras de acesso e aprovação. Depois: ✅ nenhum desses arquivos
foi alterado (o diff toca só componentes de interface, estilos, o roteador e a demonstração).
