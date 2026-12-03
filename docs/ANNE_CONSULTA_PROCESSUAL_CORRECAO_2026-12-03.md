# Consulta processual da Anne: correção de 03/12/2026

Pedido: clientes que perguntavam pelo processo no WhatsApp ficavam sem resposta, inclusive no modo Híbrido. A
correção percorre o caminho inteiro (webhook do UltraMsg → agrupamento do turno → contexto → intenção → bloqueios →
exceção do Híbrido → identificação pelo telefone → ProJuris → conferência → modelo oficial → envio → registro →
confirmação) e fecha cada ponto onde o pedido podia terminar em silêncio.

Status em 03/12/2026: testado localmente com dados fictícios e mocks (tsc 0, suíte completa verde, build ok),
**não publicado** e **não testado** contra o ProJuris nem o WhatsApp reais. A chave `secretaria.consultaProcessual`
não foi ligada nem desligada por esta correção.

Registro anterior: `docs/ANNE_CONSULTA_PROCESSUAL_2026-11-30.md`.

## Causas encontradas

1. **A chave valia só para uma conta.** `secretaria.consultaProcessual` era lida da conta dona da conversa. A Dra.
   ligou a consulta em uma conta; os contatos novos pertencem a outra, onde ela continuava "Desligada (fluxo
   anterior)". Resultado: a consulta nova nem rodava.
2. **Rascunho silencioso.** Com a consulta desligada, o fluxo anterior recusava pedidos que citavam valores ("receber a
   pensão em atraso") e o `processarAna` transformava a resposta do modelo em rascunho: nenhuma mensagem ao cliente,
   nenhuma pendência para a equipe.
3. **Telefone estrangeiro.** A identificação estrita só aceitava número brasileiro. Um cliente com número de Portugal
   (+351) nunca era identificado, mesmo com o número certo no cadastro.
4. **Híbrido calado por 24 horas.** Qualquer mensagem da equipe nas últimas `janelaEquipeHoras` (24 h por padrão)
   bloqueava a consulta, e qualquer automação aguardando resposta (confirmação de consulta, lembrete) também.
5. **Intenção estreita.** Erros de digitação ("prosseso"), abreviações ("vc", "nvd", "proc"), fala corrida sem
   pontuação e frases como "alguém pode ver meu processo?" não eram reconhecidas.
6. **"2" virava horário.** Com uma lista de processos e horários ofertados na mesma conversa, o webhook tratava o "2"
   como escolha de horário antes de a consulta ver a resposta.
7. **Telefone da agenda com 13 dígitos no máximo.** Números estrangeiros longos eram cortados (`intake-rules.ts`).
8. **Nada recuperava um pedido perdido.** Se o servidor caísse no meio, ou se o ProJuris demorasse além do tempo da
   requisição, ninguém ficava sabendo.

## O que mudou

### Chave do escritório (`config.ts`, `fluxo.server.ts`, `secretaria.functions.ts`)
- `configEfetivaEscritorio`: vale a gravação mais recente (`alteradoEm`) entre todas as contas do escritório. O painel
  mostra o valor efetivo e avisa quando ele veio de outra conta.
- Números de teste aceitam código de país estrangeiro (`numeroTesteValido`).

### Híbrido (`fluxo.ts` → `permissaoConversa`, `fluxo.server.ts`)
- O pedido de andamento é classificado antes dos bloqueios genéricos e respondido no Híbrido.
- Bloqueia só quando a equipe está de fato atendendo: mensagem da equipe depois do início do turno do cliente
  (`equipe_respondeu_o_pedido`) ou dentro de `janelaPrioridadeHumanaMin` da secretaria (30 min por padrão,
  `equipe_em_atendimento`). `janelaEquipeHoras` continua gravada, mas não decide mais nada.
- Automação aguardando resposta: a resposta que ela reconhece (`associarResposta`) continua dela; pergunta genérica
  ("alguma novidade?") também. Pedido claro de andamento é respondido.
- Bloqueios explícitos mantidos: modo Humano, Bloqueado, Anne pausada, agente desligado, falha registrada.
- O Híbrido não vira Automático para nenhum outro assunto: o modelo não é chamado.
- Consulta desligada + Híbrido: o cliente recebe o aviso curto de encaminhamento e o Fernando recebe a pendência
  "Andamento do processo: responder ao cliente". Nada é lido do ProJuris.

### Sem rascunho silencioso (`ana.server.ts`)
- Quando o modelo classifica `consulta_processo` e nenhum fluxo respondeu, o pedido vai ao Fernando com o aviso curto
  ao cliente.

### Intenção (`intencao.ts`)
- `normalizarPedido`: sem acentos, letras repetidas encurtadas, abreviações de WhatsApp expandidas e palavras-chave
  corrigidas por proximidade (distância de edição 1, ou 2 em palavras longas; palavras comuns protegidas).
- `pedidoPorSentido`: assunto do processo + pergunta sobre a situação em qualquer ordem, "e o meu processo?" logo
  depois do cumprimento, "alguém pode ver meu processo?".
- Dinheiro, prazo para receber, tempo até acabar, previsão de resultado e estratégia são dúvida jurídica (Dra.
  Carolina). Misturados com o pedido, a Anne responde o andamento e encaminha só a dúvida.
- Áudio continua fora: o sistema não transcreve, e `processarAna` não recebe áudio.

### Identificação (`telefone.ts`, `identificacao.ts`, `fluxo.ts`)
- `formaTelefone` distingue número brasileiro, internacional (com DDI, `00` ou `(0)` de tronco) e sem DDI.
- `telefoneDoRemetente`: JID de outro país vira `+DDI…`; o brasileiro fica como está.
- Número estrangeiro só identifica com os dígitos idênticos. Cadastro do mesmo número sem DDI vira **provável**, nunca
  identificação.
- Dúvida de identidade que um CPF resolve (não localizado, provável, telefone não principal, telefone em mais de um
  cadastro ou compartilhado):
  - CPF que a conversa já tem: conferido direto, nunca pedido de novo.
  - Sem CPF: pede uma vez ("Para sua segurança… Pode me informar o seu CPF?"), espera 24 h.
  - CPF confere com um único cadastro: vínculo **pendente** (a equipe sênior/admin confirma) + pendência do Fernando.
    Nenhum dado do processo sai antes da confirmação.
  - CPF não confere, ou o cliente insiste sem informar: Fernando.
- Processo de outra pessoa, vínculo divergente e pedido de terceiro continuam indo ao Fernando sem dado nenhum.

### Quantidade de processos e modelo oficial (`mensagens.ts`, `movimentos.ts`, `verificacao.ts`)
- 1 processo: responde sobre ele. 2: os dois na mesma mensagem ("seus processos"). 3 ou mais: lista com número, tipo
  e parte contrária e pergunta qual, salvo quando o texto deixa claro ("o trabalhista").
- Texto fixo, sem modelo:
  `Certo, {nome}. Sou membro da equipe da Dra Carolina, e já verifiquei a situação de seu processo.` →
  `🔎 {atualização com data}` → `Ficaremos no aguardo. Assim que houver nova tramitação, você será instruído sobre as
  próximas etapas do processo, tá ok?` → `Equipe CS LAWYERS` / `www.carolinasantos.com.br`.
- Cenários: A (movimentação nova), B (sem movimentação nova desde a última informada), C (aguarda a decisão do juiz),
  D (audiência com 📆 ⏰ 📍 Modalidade), E (decisão: só existência e data, advogado responsável explica), F (falha do
  ProJuris), G (dois processos).
- F: o cliente recebe só o aviso curto de encaminhamento (nunca "verifiquei", nunca "sem movimentação"), o Fernando
  recebe a pendência "Andamento do processo: consulta não concluída", sai um aviso prioritário para a equipe e o item
  entra no relatório das 09h/16h.
- A conferência final (`verificarResposta`) recusa qualquer menção a consulta ao tribunal, PJe, e-SAJ etc.

### Confiabilidade (`fluxo.server.ts`, `estado.ts`, `recuperacao*.ts`, `monitor-operacional.server.ts`)
- Prazo total: 30 s no webhook, 12 s na recuperação. Estourou: falha (`total:prazo`) e Fernando, nunca silêncio.
- Uma consulta por conversa (`emCurso`), webhook repetido não responde duas vezes, mensagem respondida não reabre.
- Estado rastreável por pedido (`consultaProcessual.pedidos`): recebida → em_analise → consultando →
  cliente_identificado → conferida → enviando → respondida / encaminhada / aguardando_cliente / em_revisao /
  pendente_resolucao / fora_do_fluxo, com a hora de cada etapa.
- Recuperação no monitor de 5 min (`consulta-processual-pendentes`): pedido claro de andamento sem resposta do
  escritório, de 3 min a 3 h atrás, fora de execução em curso. Uma tentativa por mensagem, até 2 por ciclo, nenhum
  início depois de 5 s. Se não resolver: pendência "Andamento do processo: pedido sem resposta automática" + aviso
  prioritário.
- Webhook: "2" com lista de processos vigente nunca vira horário (`horarioDaRespostaNumerica`).
- Logs só com ids, contagens e motivos; CPF sempre mascarado (`***.982.247-**`); nenhum telefone ou credencial.
- A rotina agendada continua respondendo 202 e trabalhando em segundo plano (etapa do monitor com limite de 18 s).

## Testes

- `src/test/consulta-processual-correcao.test.ts`: 38 cenários numerados. A lista original de 38 itens não chegou a
  esta sessão; a numeração foi montada a partir das categorias do pedido:
  - 1–8 intenção (variações, digitação, abreviações, áudio transcrito, várias partes, contexto, outros assuntos,
    dúvida jurídica);
  - 9–15 Híbrido (fora da janela, equipe atendendo, automação aguardando, confirmação, outro assunto, chave
    desligada, bloqueios explícitos);
  - 16–22 identificação (Portugal com e sem DDI, formatos internacionais, CPF conhecido, CPF que não confere, nunca
    dado de outro cliente, CPF não informado);
  - 23–26 um, dois, três ou mais processos e contexto claro;
  - 27–33 cenários B a F, prazo total estourado, nunca "tribunal";
  - 34–38 mensagem mista, deduplicação, recuperação, "2" no webhook e o caso real de 30/11 com dados fictícios.
- `src/test/consulta-processual-anne.test.ts`: os 75 testes anteriores atualizados para o modelo oficial e o pedido
  de CPF.
- Suíte completa: 134 arquivos, 1.682 testes, todos passando. `tsc --noEmit` sem erros. Build de produção ok.

## Decisões e limitações para a Dra. e a equipe

- **A chave agora é do escritório.** A gravação mais recente em qualquer conta vale para todas. Em 30/11 ela estava
  em automático em uma conta e desligada na outra; depois da publicação, a gravação mais recente passa a valer para
  todos os contatos. Para mudar, basta gravar a chave de novo no painel da secretaria digital (Automações).
- Consulta desligada + Híbrido manda só o aviso de encaminhamento; o Fernando responde.
- Com dois processos o texto diz "seus processos" (o modelo oficial está no singular).
- Não há transcrição de áudio no sistema: áudio continua com a equipe.
- O vínculo pelo CPF fica pendente até a equipe confirmar; depois da confirmação a Anne não reenvia a consulta
  sozinha (a pendência do Fernando cobre).
- "Confirmo, estarei lá. E meu processo, alguma novidade?": a automação de confirmação só reconhece texto feito
  apenas de confirmação, então essa mensagem segue a Anne e recebe o andamento; a presença não é registrada
  automaticamente (como antes).
- A recuperação trata no máximo 2 pedidos por ciclo de 5 min.
- Não testado contra o ProJuris real, o UltraMsg real nem o banco de produção.
