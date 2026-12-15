# Relatório de pendências do Fernando, 09h e 16h (15/12/2026)

Pedido: as notificações das 09h e das 16h mostravam telefone no lugar do nome, pendências antigas, propaganda, mensagens
automáticas e informação desnecessária. Corrigir servidor, filtros, consultas ao banco, integração com o UltraMsg e
agendador, e usar o modelo de texto novo.

## Causas

1. Nome: o relatório nunca lia a agenda do WhatsApp do escritório. Usava o nome do ProJuris, do cadastro ou do caso, só
   o primeiro nome, e o telefone quando não achava nenhum.
2. Pendência antiga: não havia limite de dias. O pedido só saía com resposta completa da equipe ou com "Concluir".
3. "+16 clientes na lista completa": o texto parava em 10 nomes e 1.500 caracteres e mandava um link para o resto.
4. Propaganda e robôs: só saía o que era claramente comercial. Mensagem duvidosa, a segunda mensagem de um robô ("Informe
   o número do pedido") e o resto da conversa não eram considerados.
5. Descrição ruim: documento com o nome do arquivo no texto virava o motivo, trechos saíam cortados e áudio virava
   "Mensagem de áudio".
6. Cliente já atendido: resposta curta ("Sim, pode"), nota de voz e arquivo enviados pela equipe não contavam como
   resposta.
7. Banco: o relatório lia todas as conversas com encaminhamento, sem filtro de data, e dependia da verificação da fila.
   Quando ela não terminava, saía "lista pode estar incompleta".
8. Contato salvo com código RT ou AC não era reconhecido como cliente da casa nessa verificação.

## O que mudou

| Ponto | Agora | Onde |
| --- | --- | --- |
| Nome | O salvo na agenda do WhatsApp do escritório, igual às telas. Sem contato salvo, o número. Nunca o perfil do WhatsApp | `relatorio-advogado.server.ts`, `nomes-contatos.ts` |
| Prazo | Até 5 dias corridos, pelo calendário de São Paulo, contados da mensagem que abriu o pedido | `relatorio-elegibilidade.ts` |
| Quem entra | Pessoa, com pedido sem resposta, que a Anne não resolveu e o cliente não encerrou | `relatorio-elegibilidade.ts` |
| Descrição | Assunto em poucas palavras. Nunca trecho da mensagem, nome de arquivo, número de processo ou relato sensível | `relatorio-descricao.ts` |
| Texto | Modelo aprovado, sem link nem rodapé, com todos os clientes | `relatorio-fernando.ts` |
| Leitura do banco | Só conversas com mensagem nos últimos dias (`last_message_at`), em lotes de 40, sem gravar nada nelas | `relatorio-advogado.server.ts` |
| Agendador | A etapa do relatório tem até 20 s em segundo plano (eram 15 s) | `operacional/camada.server.ts` |

Quem fica de fora do relatório continua no Atendimento e na fila do advogado, sem nenhuma alteração. A auditoria da fila
(Atendimento → Automações → Secretaria digital) mostra quem entrou e quem ficou de fora, com o motivo, e põe os casos ambíguos primeiro.

### Contagem dos 5 dias

- O pedido de 5 dias ainda entra; o de 6 dias sai.
- Cobrança ("alguma novidade?"), detalhe do mesmo dia e mensagem do mesmo assunto não mudam a data.
- Assunto diferente depois do primeiro dia abre um pedido novo, com a data dele. O mesmo vale para qualquer pedido feito
  depois que o anterior passou do prazo.
- Vários pedidos do mesmo cliente viram uma linha só, com a espera do mais antigo que ainda está no prazo. Duas conversas
  do mesmo número também. Clientes com o mesmo nome e números diferentes são linhas separadas.

### Pessoa, anúncio ou robô

- A decisão é pelo conteúdo e pela conversa inteira. Número comercial, conta Business ou contato não salvo não contam.
- Ficam de fora: propaganda, robô de outra empresa, entrega, código, fatura, renegociação, imóvel, pesquisa de satisfação,
  lembrete de clínica e quem oferece serviço ao escritório.
- Cliente da casa nunca é tratado como robô só pelo assunto ("pode mandar a 2ª via do boleto?" entra).
- Caso ambíguo não vai ao Fernando e aparece na auditoria para a equipe conferir.

### Envio

- A lista é montada antes, e a reserva só acontece no instante do envio. Falha de leitura não reserva nem envia: a
  próxima execução tenta de novo. Nunca sai "nenhum cliente" por falha.
- Uma mensagem por horário. Envio incerto é conferido no UltraMsg e nunca é repetido sem essa conferência.
- Acima de 3.500 caracteres o relatório sai em partes numeradas ("Parte 1/2"). Se parar no meio, só o que falta é
  enviado, com a lista conferida de novo.
- Às 16h tudo é lido outra vez: quem foi atendido depois das 09h não aparece.

## Modelo

```
📋 PENDÊNCIAS — CS LAWYERS | 16h
👨‍⚖️ Responsável: Dr. Fernando
Total: 2 clientes aguardando retorno.
🔴 Aguardando há 4 ou 5 dias
• Cliente Fictícia — Andamento do processo | 5 dias
🟢 Pendências recentes
• Cliente Fictício — Dúvida sobre agendamento | 1 dia
```

O modelo não dizia onde fica a pendência de 1 dia nem o singular. Ficou assim: 1 dia em "Pendências recentes" e "Total: 1
cliente aguardando retorno.".

## Testes

`src/test/relatorio-fernando-2026-12-15.test.ts`, com dados fictícios e UltraMsg substituído:

| Caso pedido | Coberto em |
| --- | --- |
| Contato salvo e não salvo | "nome salvo na agenda do escritório…" |
| Cliente real | "cliente real nunca some por falar de boleto…" |
| Anúncio, robô e mensagem automática | "anúncio, robô e aviso automático…" e "mais anúncios e robôs…" |
| 5 e 6 dias; nova solicitação de cliente antigo | "prazo: 5 dias entra, 6 não…" |
| Já atendido | "já atendido não entra…" |
| Várias mensagens | "várias mensagens e duas conversas do mesmo número…" |
| Áudio e documento | "áudio e documento dizem que precisam de análise…" |
| Mais de 10 clientes, lista vazia e partes | "vazio, mais de 10 clientes e partes numeradas…" |
| Disparos das 09h e das 16h | "só ao Fernando, uma vez por horário…" |
| Parte sem confirmação | "lista dividida: parte incerta é conferida…" |

Os testes antigos foram convertidos para o formato novo sem perder as regras que protegem: um envio por horário, envio
incerto nunca repetido, destinatário único, feriado nacional, fim de semana e o número do Fernando fora da própria lista.

Resultado em 15/12/2026: suíte completa com 3.077 testes aprovados (201 arquivos); tipos, lint dos arquivos alterados e build
sem erro.

## Limitações

- Não há transcrição de áudio no sistema: sai "Áudio precisa de análise". Documento só é descrito pelo tipo quando a
  análise que já existe reconheceu o tipo. Foto ou vídeo sem texto e sem tipo reconhecido não entra.
- Ligação telefônica ou conversa fora do WhatsApp do escritório não aparece como resposta: a equipe marca "Respondido".
- Cliente que só cobra o mesmo pedido sai do relatório no sexto dia e volta quando escrever de novo.
- O nome depende da leitura da agenda do WhatsApp, que o monitor atualiza. O nome se muda no celular do escritório.
- Se o cadastro do ProJuris não puder ser lido, o relatório sai assim mesmo e o registro diz que o vínculo não foi
  confirmado.
- Não testado com o WhatsApp, o UltraMsg nem o banco reais.

## Conferir em produção

1. Atendimento → Automações → Secretaria digital → auditoria da fila do advogado: prévia do relatório, nomes e lista de quem ficou de fora.
2. No primeiro horário depois da publicação: um relatório só, com nomes da agenda e total igual ao número de linhas.
3. Às 16h: sem os clientes respondidos depois das 09h.

## Decisão sobre os dias de envio

O pedido dizia "diariamente". Em 15/12/2026 o usuário decidiu: só em dia útil. Vale a regra que já existia, de segunda a
sexta, fora de feriado nacional.

## Status

15/12/2026: testado localmente e commitado, **não publicado**. Nenhuma mensagem foi enviada ao Fernando nem a clientes.
