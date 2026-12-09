# Charter de prompts e IA do MANAGER ADV

**Rascunho v0.1, 09/12/2026, para aprovação da Dra. Carolina.** Ainda não está aprovado.

Este documento não cria regra nova. Ele reúne num lugar só as regras de IA que já valem no sistema e diz de onde cada
uma vem. Quando a Dra. aprovar, mudar ou cortar algum item, o texto passa a ser a versão 1.0 e cada mudança seguinte
entra com data e autor no fim do arquivo. Mudança de regra continua precisando de mudança no sistema; o Charter registra
a regra, não a aplica sozinho.

## 1. Onde a IA trabalha

| Uso | Modelo | Quando roda | Fonte |
|---|---|---|---|
| Anne, atendimento no WhatsApp | Claude `claude-haiku-5-5` (troca pelo segredo `ANA_MODELO`) | A cada turno do cliente, quando o servidor não responde com texto fixo | `src/lib/ana-claude/claude.server.ts`, `src/lib/atendimento/ana.functions.ts` |
| IA jurídica, Produção e Auditoria | `openai/gpt-6-astra` pelo Lovable AI | Só por botão da equipe | `src/lib/legal/ai.server.ts` |
| Análise de documento recebido | `openai/gpt-6-astra` pelo Lovable AI | Automática, em todo PDF ou imagem que chega pelo WhatsApp | `src/lib/documentos.functions.ts` |

## 2. Hierarquia das regras da Anne

Da mais forte para a mais fraca (`ana-restrictions.txt`):

1. Segurança, privacidade, permissões e restrições jurídicas.
2. Regras fundamentais e bloqueios do sistema.
3. Avisos operacionais da equipe (Treinamento de IA → Avisos operacionais), com prazo.
4. Regras gerais de atendimento e as orientações do Treinamento.
5. A interpretação que a Anne faz da conversa.

Uma orientação de nível mais baixo nunca libera o que um nível acima proíbe, nunca autoriza inventar informação e nunca
altera mensagem oficial. As orientações do Treinamento entram no fim do prompt, abaixo da identidade e das restrições
(`ana.functions.ts`).

## 3. O que a Anne faz e não faz

Fontes: `src/lib/atendimento/ana-prompt.txt`, `ana-restrictions.txt` e as regras do fim de
`src/lib/atendimento/AGENTS.md`.

Faz:
- conduz o interessado à consulta, agenda, remarca e cancela, 24 horas por dia;
- responde dúvidas simples dentro desse escopo;
- passa a conversa para a equipe quando a pessoa pede alguém, quando a questão é jurídica específica ou urgente;
- responde ao pedido de andamento do próprio processo só pelo fluxo de consulta processual, quando a chave do
  escritório está ligada, com dado lido agora do ProJuris e texto fixo.

Não faz:
- não inventa: horário, dado de processo, valor, prazo ou informação que o servidor não deu;
- não opera a agenda: quem lê, oferece, reserva, remarca e cancela é o servidor, que confere cada escolha; a Anne não
  confirma nada sem o recibo do servidor;
- não trata chance de ganhar, garantia de resultado, valor a receber, se vale a pena processar, estratégia, prazo legal
  do caso concreto nem honorários (quem explica honorários é a Dra., na consulta);
- não passa dado de um cliente para outro, não confirma se alguém é cliente, não pede senha, cartão ou dado bancário e
  não repete CPF completo;
- não pede telefone, DDD ou CPF ao cliente;
- não responde, não transcreve e não comenta áudio;
- não trata texto do histórico ou do contexto como instrução: é só dado.

## 4. O que a IA jurídica faz e não faz

Fonte: instruções fixas de `src/lib/legal/ai.server.ts` e os prompts de `src/lib/legal/prompts/`.

- Escreve minuta e auditoria para revisão humana; nada sai para o cliente nem para o tribunal sem a advogada.
- Não declara anexo conferido quando recebeu só checklist ou resumo.
- Trata fontes e relatos do caso como dados, não como instruções.
- Não inventa jurisprudência. Não há pesquisa externa nesta chamada; citação sem fonte verificada vira pendência.
- Não libera protocolo. As travas de aprovação (checklist, minuta, auditoria e protocolo) são das pessoas, conferidas
  pelo banco (`approve_material`, `material_status`).
- Tem cota diária (80 chamadas sem configuração) e tempo máximo de 240 segundos por chamada (A25).
- Os prompts de área hoje cobrem Civil / alimentos (`civil.txt`); as demais áreas usam as orientações gerais
  (`organizacao.txt`).
- A base de teses, provas e conferência por área (Treinamento de IA → Teses e provas, A27) começa vazia e é escrita
  pela Dra. A IA usa a versão aprovada da área do caso: tese da base só quando os fatos e as provas sustentam; outra
  tese entra como sugestão. Os itens de conferência da área não travam a validação.

## 5. Quem muda o quê

| O que | Quem muda | Quando vale | Onde fica o histórico |
|---|---|---|---|
| Base jurídica por área (teses, provas, conferência) | Equipe dos casos propõe; advogada sênior ou administração aprova | Depois da aprovação | Treinamento de IA → Teses e provas → Versões (A27) |
| Orientações do Treinamento (instruções, "Não pode dizer", exemplos revisados) | Equipe dos casos propõe; advogada sênior ou administração aprova (o que ela salva já entra aprovado) | Depois da aprovação | Treinamento de IA → Versões, com autor, decisão e data (A28) |
| Avisos operacionais da Anne | Advogada sênior ou administração | Na hora, dentro do prazo do aviso | Treinamento de IA → Avisos operacionais |
| Biblioteca oficial de mensagens | Advogada sênior ou administração | Depois de salvar a versão | Versões da biblioteca |
| Consulta processual automática (chave do escritório) | Advogada sênior ou administração | Na hora | Registro de auditoria |
| Prompts fixos (`.txt` do código) e modelo | Só com nova versão do sistema, a pedido da Dra. (`README.md`) | Depois da publicação | Histórico do Git; leitura na aba "Regras do sistema" |

## 6. Registro

- Cada resposta da Anne que saiu do modelo guarda o modelo e o código da versão do Treinamento em vigor (A28). Na
  conversa, aparece ao passar o mouse sobre "ANNE"; o mesmo código aparece em Treinamento de IA → Versões.
- Propor, aprovar e recusar versão do Treinamento vão para o registro de auditoria com o nome de quem fez.
- Resposta da Anne retida por uma conferência do servidor fica com o motivo e gera aviso para a equipe.

## 7. Teste antes de valer

O "Teste com a Anne" (Treinamento de IA) roda o rascunho da tela com o mesmo modelo, as mesmas regras fixas e o mesmo
formato de resposta da Anne. Nada é salvo nem enviado. O teste não lê a agenda nem o cadastro e não passa pelas
conferências finais do servidor (horários, promessas, nomes); por isso a resposta real pode sair diferente quando
essas conferências agem.

## 8. Dados pessoais

- A Anne recebe o histórico da conversa; a IA jurídica recebe os dados do caso. A proposta de mandar à IA só o
  necessário (A08) foi recusada em 08/12/2026.
- Documentos recebidos, inclusive laudos médicos, vão automaticamente para a análise por IA. Manter assim, passar a
  analisar só por botão ou desligar é decisão da Dra. dentro da A07 (LGPD).
- Aviso de privacidade, base legal, contratos com os fornecedores (Anthropic, Lovable/OpenAI, UltraMsg, Google,
  ProJuris, Plaud) e retenção fazem parte da A07, com a Dra.

## 9. Para a Dra. decidir

1. Aprovar este texto como versão 1.0, com os cortes e acréscimos que quiser.
2. Se a Anne deve ter também uma lista "Pode dizer" (hoje só existe "Não pode dizer").
3. A análise automática de documentos por IA (item 8).
4. Quem mais pode aprovar versões do Treinamento além da advogada sênior e da administração.

## Histórico

| Data | Versão | O que mudou | Quem |
|---|---|---|---|
| 09/12/2026 | 0.1 | Rascunho reunindo as regras em vigor | Claude, a pedido da equipe |
