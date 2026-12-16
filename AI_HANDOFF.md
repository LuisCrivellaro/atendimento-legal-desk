# Passagem de contexto do MANAGER ADV (15/12/2026)

Leia primeiro: `CLAUDE.md`, `AGENTS.md`, `src/lib/atendimento/AGENTS.md`, `docs/MANAGER_ADV_AUDITORIA_2026-12-15.md` e
`docs/AGENTE_CONFIRMACAO_2026-12-15.md`. Front-end: `docs/AI_HANDOFF.md`.

## O que a branch `feat/agente-confirmacao-24h` traz

- Trava de grupos na camada de envio: só o EQUIPE CS recebe mensagem (`canais/grupos.ts`).
- Cliente novo começa às 11h00, 11h30 e das 13h30 às 17h30 (`schedule-rules.ts`).
- Agente de Confirmação no servidor, desligado por padrão.
- Monitor: `reservas-pendentes` e `arquivos-recebidos` deixam de abrir o conteúdo de todas as conversas a cada 5 min.
- Painel: a aprovação jurídica só é perguntada dos casos que têm aprovação registrada. Antes era uma chamada por caso, a
  cada minuto, em toda tela aberta.
- Consulta provisória vencida há mais de 24 horas sai da fila do ProJuris e fica como aviso para a equipe.
- Testes e `roadmap.md` padronizados com dados fictícios.

Tudo isso está no `main` e publicado: `230a580` às 22h34 e `d2eb393` às 23h13 de 15/12/2026.

Validação em 15/12/2026, no computador: 3.230 testes aprovados em 204 arquivos, nenhum reprovado; tipos sem erro; lint sem
erro nos arquivos da branch (o projeto tem 61 erros antigos em outros arquivos); build concluído sem o plugin
`@lovable.dev/mcp-js`, que falha no Windows por causa do caminho. O que foi visto em produção está em
`docs/MANAGER_ADV_AUDITORIA_2026-12-15.md`. O Agente de Confirmação e o atendimento de um cliente novo na versão publicada
ainda não foram vistos com o WhatsApp real.

## Próximos passos

1. Acompanhar Integrações → Monitoramento 24h por um dia útil: `reservas-pendentes`, `arquivos-recebidos` e
   `resgate-whatsapp` sem falha. Conferir também o primeiro cliente novo atendido depois da publicação. A equipe precisa
   decidir se registra no ProJuris a consulta provisória de 01/12 às 13h30, cujo horário estava ocupado.
2. Agente de Confirmação: seguir o roteiro de `docs/AGENTE_CONFIRMACAO_2026-12-15.md`. Desligar a tarefa antiga do Claude no
   mesmo momento em que a nova for ligada, nunca antes.
3. Branch da Dra. com o Agente Clientes Ativos e a nova saudação: não estava no GitHub em 15/12 às 22h30. Quando chegar,
   comparar com o `main`, manter a regra de horários e a trava de grupos, e copiar a saudação exatamente como está na
   branch.
4. Cadastrar `MANAGER_AVISO_ROTINAS_WHATSAPP` no Lovable e publicar de novo. O número depende da equipe.
5. Decidir: índices do banco (`docs/sql/A32_indices_rotinas.sql`), repositório privado, alerta de saldo e tamanho da
   instância no Lovable.
6. Atualizar dependências com falha conhecida (`bun audit`), em branch separada e com a suíte completa.
7. Avaliar como recuperar o atendimento quando a agenda muda e o salvamento falha: as duas gravações não formam uma
   transação única.

## Cuidados

- Enviar ao `main` não publica o site.
- Mais de uma sessão trabalha neste repositório. Commitar só os próprios arquivos e nunca reescrever o histórico.
- Agendados em produção, vistos no painel em 15/12/2026: o monitor (5 min), `recuperar-ana` (1 min), o lembrete das 08h e
  o relatório diário das 08h. Não desligar o de 1 minuto: é ele que retoma a resposta da Anne quando o ProJuris recusa a
  leitura. A rota `automacoes-operacionais` não tem job próprio, então as automações críticas rodam a cada 5 minutos.

## Histórico: Atendimento (Anne) em 26/11/2026

O que segue descreve aquela data e já foi publicado ou substituído.

Leia primeiro: `AGENTS.md`, `src/lib/atendimento/AGENTS.md`, `docs/ATENDIMENTO-HOMOLOGACAO-FINAL.md`,
`docs/automacoes-operacionais.md`, `docs/rotinas-agendadas.md`.

### Estado

- Código local em `main` (Lovable sincroniza o que for enviado): commits `650dc7b`, `1a345f1`, `593ca3d`, `0b46032`,
  `160eb8f` e a documentação. **Nada publicado nem ativo em produção**; push é feito pelo usuário (GitHub Desktop →
  Push origin; a linha de comando não tem credencial).
- Testes: 1192/1192 (Vitest via Bun com a config de scratch que inlina o zod); `bun x tsc --noEmit -p .` limpo.
- Build no Windows falha só no plugin `@lovable.dev/mcp-js` (caminho com `\`); sem esse plugin o build Cloudflare conclui.
- Outra sessão ("Anne agent paused — API key issue") estava editando, sem commitar, `ana.server.ts`,
  `envio.functions.ts`, `secretaria/motor.ts` (`pausaGlobal` → `iaPausada`), `rotinas.ts`, `monitor-operacional.server.ts`
  (etapa `pausa-ia`), `coleta.server.ts`, `confirmacao-consulta*`, `office.ts`, docs e AGENTS. Não misturar commits.

### Próximos passos daquela data

1. Usuário: Push origin + Publish no Lovable; conferir o agendamento único `monitorar-ana` (5 min) e remover os antigos.
2. Dra.: aprovar os 3 textos de coleta/encerramento; ativar T04/T11.2/T12.2/T12.3 quando aprovar; decidir antecedências.
3. Homologação com o número de teste (modo de teste das automações), roteiro na seção 5 do relatório final.
4. Pendências técnicas: cópia retroativa de anexos para o Drive; captura automática da confirmação de recebimento
   (T11.2/T12.3); fixture independente dos textos originais (precisa do documento da advocacia); medir desempenho do
   WhatsApp de novo; bateria com o modelo real quando a chave voltar.

### Regras novas (resumo)

- Monitor: trava `monitor-operacional-trava`, limite por etapa, adiadas primeiro, estado gravado ou 503.
- Agenda: concluído/inexistente no ProJuris antes do horário suspende (`consultaSuspensa`), nunca cancela; reserva
  órfã da Anne vira pendência.
- Textos fora da biblioteca só com aprovação exata (`secretaria.aprovacoesTexto`).
- Eventos processuais: `agenteAna.eventosProcessuais`; redesignação/cancelamento invalidam; lembretes só com modelo ativo.
- Sincronização automática de andamentos: até 3 processos/30 min, prioridade por evento futuro.
