# Anne: nenhuma mensagem legítima fica sem resposta em silêncio (15/12/2026)

Pedido (P0): em produção, a Anne não enviava a mensagem inicial, não continuava as conversas e deixava clientes sem
resposta. Este registro traz as causas encontradas, o que mudou e o que ainda depende de conferência.

## Causas

1. Banco pausado por falta de créditos no Lovable (confirmada). Entre a noite de 14/12 (último registro às 21h35) e
   14h59 de 15/12, banco, login e armazenamento responderam erro 530/521. O webhook do WhatsApp lia `canal_ativo`, recebia
   vazio e tratava como "WhatsApp desligado": respondia 200, o UltraMsg dava a mensagem por entregue e ela sumia. Os jobs e
   os avisos de rotina parada rodam dentro do mesmo banco, então ninguém foi avisado.
2. Falha de autenticação no ProJuris dentro do webhook (confirmada; motivo da recusa em aberto). Em 15/12, 15h01, um
   cliente novo escreveu e a leitura da agenda falhou com `autenticacao`; a recuperação leu a agenda e enviou a mensagem
   inicial às 15h02. O token compartilhado (14/12) tinha uma brecha: token obtido com o banco fora do ar ficava só na
   memória da instância, o monitor respondia "memoria" a cada ciclo e o registro nunca era gravado. Falta confirmar se o
   ProJuris recusa o pedido pelo local onde o servidor roda; o Log de auditoria passa a trazer status e local.
3. Pedido de andamento de cliente ativo sem resposta (achada no teste de ponta a ponta). `dados` da conversa não guarda o
   id; `consulta-processo.server.ts` usava esse id, falhava com "Conversa indisponível" e a conversa ia para a equipe como
   "a Anne parou no meio", sem nada para o cliente.
4. Oferta de horários presa a `modo_teste = true`. Com o campo falso, todo cliente novo recebia o encaminhamento à equipe,
   sem horário e sem aviso. Em produção o campo está verdadeiro; era um defeito à espera de uma troca de configuração.
5. Recusa passageira do UltraMsg encerrava o turno, e a recuperação só olhava mensagens de até 30 minutos.

Três defeitos apareceram na conferência em produção, depois da primeira publicação (15h29):

6. Reserva que falhava na hora da escolha (15h03). A cliente escolheu 11h30 e disse o nome; recebeu "Não consegui concluir a
   reserva na agenda". A conferência de 14/12 só garantia o token, e o ProJuris recusou a leitura feita dentro do webhook.
   A equipe confirmou a consulta à mão às 15h08.
7. Cliente da casa tratada como cliente nova (15h13). Contato salvo como "RT 031 - …" escreveu "Obrigado, ótima semana" e
   recebeu a mensagem inicial com horários. A equipe bloqueou a Anne na conversa às 15h15.
8. "Sim, pode cancelar" não valia como confirmação e a Anne repetia "Quer mesmo cancelar?" (achado no teste do item 6).

## O que mudou

| Ponto | Agora | Onde |
| --- | --- | --- |
| Leitura do canal | Duas tentativas com prazo. Falha vira 503 e registro, nunca "desligado" | `leitura-canal.ts`, `whatsapp.ts` |
| Banco fora do ar | O webhook avisa a equipe pelo UltraMsg, sem usar o banco (no máximo um aviso a cada 6 h) | `monitoramento/aviso-banco.server.ts` |
| Mensagem perdida | A cada 10 min o monitor compara os chats do WhatsApp com as conversas e grava o que falta (7 dias na volta de uma parada) | `resgate-mensagens.ts`, `resgate-mensagens.server.ts` |
| Cliente sem resposta | Cliente novo ou marcação em andamento: a Anne responde até 24 h depois, das 8h às 20h. Os demais: aviso prioritário | `sem-resposta.ts`, `ana-recovery.server.ts` |
| Envio recusado | Confere na lista do UltraMsg que não saiu e tenta de novo (3 vezes no turno, depois pelo monitor). Na dúvida, não reenvia | `envio-conferido.ts` |
| Leitura no meio do turno | Uma segunda tentativa no começo e antes do envio | `ana.server.ts` |
| Agenda | Ligada sempre que o WhatsApp está ligado | `agendaDaAnneLigada` em `canal-envio.ts` |
| Token do ProJuris | O monitor regrava o token que só existia na memória | `projuris/cliente.server.ts` |
| Andamento de processo | Usa o id da linha; a passagem para a equipe gera aviso | `ana.server.ts`, `consulta-processo.server.ts` |
| Reserva recusada antes de gravar | Nada vai ao cliente; a recuperação repete o turno, até 3 tentativas. Gravação incerta nunca é repetida | `falhaAntesDeGravar` em `agenda-adiada.ts` |
| Remarcar e cancelar | Leem o compromisso antes de mudar qualquer coisa; sem acesso, o turno volta para a recuperação | `projuris/acesso.server.ts` |
| Cliente da casa | Código RT ou AC no nome salvo do WhatsApp tira da captação; pedido claro de consulta nova continua atendido | `codigoDeCasoNoNome`, `ana-relacionamento.ts` |
| Agradecimento no começo da conversa | Não é atendimento novo; o próximo pedido recebe a mensagem inicial | `soAgradecimentoInicial` |
| Registros | Cada mensagem tem recebida, gravada, decisão e envio. Turno que termina sem motivo aparece como tal | `rastreio.ts` |
| Log de auditoria | Motivo da falta de resposta, e status e local da falha do ProJuris | `resumoAuditoriaSemResposta`, `detalheFalhaAgenda` |

Antes de uma resposta atrasada, o chat do WhatsApp é relido: se a equipe respondeu pelo celular, a Anne não fala. Robô,
propaganda e notificação resgatados passam pela triagem e não viram aviso de cliente.

Chaves: `WHATSAPP_RESGATE_DESLIGADO=1` desliga o resgate; `ANNE_REENVIO_ESPERAS_MS` muda as esperas do reenvio;
`MANAGER_AVISO_ROTINAS_WHATSAPP` é o número que recebe o aviso de banco fora do ar (sem ele, o aviso não sai).

## Testes

`src/test/anne-ponta-a-ponta-2026-12-15.test.ts` roda o código real do webhook, da triagem, da Anne, do envio e da
recuperação. O banco, o UltraMsg (no nível do HTTP), a agenda, a identificação e o modelo são simulados. Nada sai do computador.

| Cenário | Resultado |
| --- | --- |
| 1 "Olá"; 2 consulta gratuita; 3 site; 4 anúncio; 5 problema direto | Mensagem inicial no padrão, com horários lidos da agenda, uma vez |
| 6 e 7 primeiro e segundo horário | Pede o nome, reserva o horário escolhido, confirma com recibo e link |
| 6b ProJuris recusa a reserva | Nada errado ao cliente; a reserva e a confirmação saem na recuperação, uma vez |
| 8 não pode nos horários | Outros horários reais, sem os recusados |
| 9 mensagens consecutivas | Uma resposta ao conjunto |
| 10 volta horas depois; 11 volta no dia seguinte; 22 mensagem depois da inicial | Continua do ponto em que parou, sem repetir a mensagem inicial |
| 12 cliente ativo pergunta do processo | Resposta sem captação e aviso à equipe |
| 13 consulta marcada e dúvida | Equipe, sem "remarcar ou cancelar"; consulta intacta |
| 14 áudio ou imagem | Nada é dito sobre o áudio; equipe avisada; o texto junto é respondido |
| 15 propaganda automática | Nenhuma resposta |
| 16 ProJuris fora do ar | Nada inventado; horários reais na recuperação |
| 17 UltraMsg instável | Sai uma vez, depois de conferir; sem certeza, a equipe confere |
| 18 webhook repetido | Uma mensagem gravada, uma resposta |
| 19 turno preso | O monitor retoma e responde |
| 20 equipe atendendo | A Anne não interfere |
| 21 fora do expediente | Mensagem inicial igual |

`src/test/anne-sem-silencio-2026-12-15.test.ts` cobre cada peça em separado.

## Conferir em produção

1. Integrações: etapa `resgate-whatsapp` do monitor sem falha.
2. Log de auditoria: `mensagemResgatada` com as mensagens da parada; `anaRetry` com status e local do ProJuris;
   `anneSemResposta` com o motivo.
   Às 15h30 o resgate gravou 1 mensagem de cliente perdida na parada.
3. Um cliente novo real: mensagem inicial com horários e reserva no ProJuris.

Na primeira passada depois da publicação, quem escreveu na parada pela primeira vez pode receber a mensagem inicial, se
ainda estiver nas 24 horas e ninguém tiver respondido pelo celular.

## Decisões e pendências da equipe

1. Alerta de saldo no Lovable (Limites de uso e alertas), para o banco não voltar a pausar sem aviso.
2. O Lovable mostra "Sua instância da Cloud está com poucos recursos" (tamanho Tiny, 0,5 GB de memória). Aumentar tem custo.
3. Cadastrar o segredo `MANAGER_AVISO_ROTINAS_WHATSAPP`.
4. Resposta atrasada da Anne até 24 h depois, das 8h às 20h: confirmar ou mudar os limites (`sem-resposta.ts`).

## Status

15/12/2026: testado localmente (3.062 testes, tipos, lint e build) e enviado à `main` do GitHub (publicação). Não testado com o WhatsApp nem o ProJuris reais.
