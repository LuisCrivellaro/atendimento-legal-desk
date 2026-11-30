# Automações críticas: testes, evidências e status de ativação

Arquitetura e causas: `docs/AUTOMATIONS_ARCHITECTURE.md`. Data desta rodada: 29/11/2026.

## 1. Resultado técnico (local)

| Verificação | Resultado |
|---|---|
| Typecheck (`node node_modules/typescript/bin/tsc --noEmit -p .`) | sem erros |
| Testes (`node node_modules/vitest/vitest.mjs run`) | **1442/1442** (eram 1403); 127 arquivos |
| Lint dos arquivos alterados (eslint, fora as regras de formatação do prettier, que o repositório inteiro não segue) | nenhum aviso novo; os 5 existentes estão em linhas antigas (`mensagens-oficiais.ts:208`, `selecao.ts:161`, `confirmacao-consulta.ts:138`, `whatsapp.ts:43/87`) |
| Build de produção (cliente + servidor Cloudflare do Nitro), sem o plugin MCP do Lovable que falha com caminhos do Windows | concluído; `wrangler.json` gerado |
| Painel na demonstração local (`tools/demo-navegador`, dados fictícios) | aparece para sênior/admin; "Executar agora" roda a camada; estado "Parada" quando nenhum agendador chamou; 375 px sem rolagem lateral |

Nenhuma mensagem real foi enviada durante os testes; nenhum dado real de cliente foi alterado.

## 2. Cenários cobertos

### Relatório do Fernando

| Cenário | Onde |
|---|---|
| 09h e 16h no fuso de São Paulo; fora do horário não envia | `encaminhamento-advogado.test.ts` (disparo às 09h e às 16h; fora do horário) |
| Fim de semana e feriado nacional: nada, nem atrasado | `encaminhamento-advogado.test.ts` |
| Uma pendência; várias; de dias anteriores, da mais antiga para a mais recente | `encaminhamento-advogado.test.ts`, `reconciliacao-advogado.test.ts`, `automacoes-criticas.test.ts` |
| Concluída e respondida (botões Respondido/Concluir e resposta efetiva da equipe) ficam fora; o envio do relatório não conclui nada | `encaminhamento-advogado.test.ts`, `automacoes-criticas.test.ts` |
| Sem pendências: mensagem de nenhum cliente só com verificação completa | `reconciliacao-advogado.test.ts` |
| Verificação incompleta: espera no máximo 10 min e sai avisando (nunca "nenhum cliente") | `encaminhamento-advogado.test.ts`, `reconciliacao-advogado.test.ts` |
| 16h exige verificação nova (incremental, iniciada no horário); a passagem completa não recomeça | `reconciliacao-advogado.test.ts` |
| Passagem completa longa continua de onde parou até terminar | `reconciliacao-advogado.test.ts` |
| Execuções simultâneas (3 ao mesmo tempo): uma mensagem | `automacoes-criticas.test.ts` |
| Falha temporária: novas tentativas com intervalo progressivo; sucesso encerra | `encaminhamento-advogado.test.ts` |
| Falha sem resposta: conferência no UltraMsg; localizado não reenvia; "não saiu" libera uma tentativa | `encaminhamento-advogado.test.ts` |
| Falha definitiva (HTTP 400): sem nova tentativa | `encaminhamento-advogado.test.ts` |
| Relatório das 09h perdido sai até 11h; depois nunca | `automacoes-criticas.test.ts` |
| Número do responsável que é contato de cliente: bloqueado | `encaminhamento-advogado.test.ts` |
| Texto: modelo da Dra. + status + tempo aguardando | `encaminhamento-advogado.test.ts`, `automacoes-criticas.test.ts` |

### Confirmação 40 min antes

| Cenário | Onde |
|---|---|
| Normal; exemplos da Dra. (10h → 9h20 "Bom dia"; 14h → 13h20; 16h30 → 15h50); nunca antes | `confirmacao-consulta.test.ts` |
| Lembrete das 08h e confirmação às 9h20 para consulta às 10h (a regra dos 90 min não cala mais) | `confirmacao-consulta.test.ts` |
| Equipe atendendo (controle humano, Híbrido, Humano), mensagem recente da equipe | `confirmacao-consulta.test.ts`, `anne-secretaria-rotinas.test.ts`, `anne-monitor-operacional.test.ts` |
| Anne conversacional desligada no canal; Anne pausada na conversa; IA pausada | `confirmacao-consulta.test.ts`, `automacoes-criticas.test.ts` |
| Bloqueado definido pela equipe: não envia, aviso com texto pronto | `confirmacao-consulta.test.ts`, `anne-secretaria-rotinas.test.ts` |
| Cancelada, realizada, ausência; compromisso suspenso pelo ProJuris; cancelamento/remarcação em andamento ou falha de agenda | `confirmacao-consulta.test.ts`, `anne-secretaria-rotinas.test.ts`, `anne-monitor-operacional.test.ts`, `automacoes-criticas.test.ts` |
| Remarcada depois do envio (nova confirmação no horário novo); remarcada com tentativa pendente (tarefa antiga cancelada) | `confirmacao-consulta.test.ts`, `anne-monitor-operacional.test.ts` |
| Mesma consulta em duas conversas do mesmo telefone (ProJuris + Google): uma confirmação | `confirmacao-consulta.test.ts` |
| Sem recibo da agenda; sem contato liberado e vinculado; contato vinculado depois (reabre e envia uma vez) | `confirmacao-consulta.test.ts` |
| Já enviada; várias execuções; três execuções simultâneas | `confirmacao-consulta.test.ts` |
| Falha temporária do UltraMsg (nova tentativa em 1 min); sem resposta (conferência, sem reenvio às cegas); "não saiu" confirmado (uma tentativa); definitiva (sem repetição) | `confirmacao-consulta.test.ts`, `anne-secretaria-rotinas.test.ts` |
| Reinício no meio do envio: eco do webhook prova o envio, sem reenvio | `confirmacao-consulta.test.ts` |
| Várias consultas no mesmo horário: cada cliente recebe a sua, com intervalo | `confirmacao-consulta.test.ts` |
| Prazo perdido (25 min antes): nunca sai atrasada; aviso e auditoria uma vez | `confirmacao-consulta.test.ts` |
| WhatsApp desligado no Manager; modo de teste; automação desligada; permissão desligada/aprovação; instrução suspendendo | `confirmacao-consulta.test.ts`, `anne-secretaria-rotinas.test.ts`, `automacoes-criticas.test.ts` |
| "Entregue" só com recibo do WhatsApp gravado na mensagem | `confirmacao-consulta.test.ts` |
| Antecedência antiga gravada (120 min) ignorada; escolha nova na tela vale | `anne-secretaria-modos-motor.test.ts`, `anne-secretaria-rotinas.test.ts` |
| Navegador fechado: tudo roda pela rota do agendador, sem tela | `automacoes-rotas.test.ts`, `anne-monitor-operacional.test.ts` |

### Técnica

| Cenário | Onde |
|---|---|
| Estados, chaves, intervalo progressivo, classificação de falhas, conferência | `automacoes-criticas.test.ts` |
| Leitura tolerante da lista do UltraMsg (ausente só com cobertura total) e estado da instância | `automacoes-criticas.test.ts` |
| `waitUntil` da requisição (Nitro/Cloudflare); sem ele, roda dentro da requisição | `automacoes-criticas.test.ts` |
| Trava da camada (uma execução; trava de execução interrompida retomada em 90 s); parte travada ou com erro não para as outras; estado sem dado de cliente; auditoria só na transição | `automacoes-criticas.test.ts` |
| Atraso do agendador: 1 min com o job dedicado, 5 min só com o monitor; execução manual não conta | `automacoes-criticas.test.ts` |
| Rotas: 401 sem segredo; 202 com `waitUntil`; resultado e 503 sem `waitUntil`; monitor roda a camada crítica primeiro e respeita o orçamento | `automacoes-rotas.test.ts` |
| Regressão: bateria da Anne (82 cenários), monitor, secretaria, lembretes, encaminhamento, webhook | suíte completa |

## 2b. Ajuste de 30/11/2026 (relatório das 09h não chegou)

Relatório sem espera pela verificação (sai no horário com aviso), verificação curta com progresso salvo por página,
confirmações e relatório em paralelo, trava de 45 s, marca de início e "Execuções cortadas" no painel. Testes:
`automacoes-criticas.test.ts` (marca de início, execução cortada, partes em paralelo, trava de 45 s),
`encaminhamento-advogado.test.ts` e `reconciliacao-advogado.test.ts` (sai no horário sem espera),
`automacoes-rotas.test.ts` (rota informa `segundoPlano`). Suíte: 1444/1444, tsc ok.

## 3. Evidência em produção

| Item | Situação em 29/11/2026 |
|---|---|
| App publicado | versão `dbf0a1a` (redesenho), confirmada pelo bundle público (classe `faixa-indicadores`, que só existe nesse commit). Esta correção **ainda não está publicada**. |
| Rota `monitorar-ana` e segredo do agendador | `POST` sem segredo responde 401 (rota publicada e `LOVABLE_CRON_SECRET` configurado) |
| Job `monitorar-ana` (5 min) existe? | não verificado daqui (precisa de login no Lovable: More → Database → Manage → Jobs) |
| Estado real (`ana_monitoramento`: monitor, relatórios, reconciliação) | não lido daqui (tabela só do service role; precisa de login de sênior/admin no Manager ADV) |
| Job novo de 1 min | não existe ainda; precisa ser criado pelo chat do Lovable depois do Publish (texto pronto em `AUTOMATIONS_ARCHITECTURE.md`, seção 9) |
| Mensagens reais | nenhuma enviada por esta correção |

**Não declarar funcionando em produção** antes de: push + Publish, job de 1 min ativo, painel mostrando "Job de 1 min
ativo" e WhatsApp conectado, teste ao Fernando e ao número de teste recebidos, e o primeiro relatório das 09h e uma
confirmação real registrados como "Aceito pelo WhatsApp" (e "Entregue" quando o recibo chegar).

## 4. Checklist de ativação

- [ ] Push (GitHub Desktop → "Push origin").
- [ ] Publish no Lovable.
- [ ] Lovable → More → Database → Manage → Jobs: `monitorar-ana` ativo a cada 5 min.
- [ ] Criar o job de 1 min para `/api/public/atendimento/automacoes-operacionais` (pedido pronto na arquitetura).
- [ ] Integrações → Automações críticas: "Job de 1 min ativo", última execução recente, WhatsApp conectado.
- [ ] Configurar o número de teste (Automações do atendimento → Secretaria digital) e enviar os dois testes.
- [ ] Conferir no dia útil seguinte o relatório das 09h e as confirmações do dia no painel.

## 5. Limitações e decisões para a Dra.

- **Presença confirmada pelo lembrete das 08h**: a confirmação de 40 min agora sai mesmo assim (a lista de
  validações pedida não inclui essa exceção). Se preferir que não saia nesse caso, é uma linha a voltar.
- **Modo Bloqueado definido pela equipe** continua impedindo a confirmação (o rótulo do modo promete "nenhuma
  automação"); a equipe recebe aviso com texto pronto. Humano e Híbrido não impedem mais.
- **Compromissos do ProJuris sem vínculo seguro** com uma conversa continuam sem confirmação automática (nunca
  vincular por suposição); aparecem no painel do Atendimento para a equipe conferir.
- **"Entregue" do relatório do Fernando** não é verificável hoje (o recibo do WhatsApp só é ligado às conversas de
  clientes); o painel mostra "Aceito pelo WhatsApp".
- O formato dos itens de `GET /messages` do UltraMsg não está documentado; sem certeza, nada é reenviado e a equipe
  confere.
- A revisão de textos com `/humanizer` e a de interface com `/web-design-guidelines` não foram rodadas nesta rodada.
