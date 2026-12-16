/**
 * Textos oficiais do Agente de Confirmação, aprovados pela Dra. Carolina no documento "Agente de Confirmação
 * Atendimento Inicial" (revisão 22, lida em 15/12/2026). Copiados por script, com os emojis do documento: não editar,
 * resumir nem corrigir aqui. Texto novo só com aprovação da Dra. e uma nova cópia do documento.
 * Campos: {NOME} primeiro nome · {HORA} "18h00" · {DATA} dd/mm · {DIA_SEMANA} por extenso · {LINK} do Google Meet ·
 * {OPCAO1}/{OPCAO2} "{dia da semana}, {dd/mm}, às {hora}" · {ABERTURA} R1/R2 · {MARCACAO} quem é avisado no grupo.
 */
export type VersaoAgente = 'A' | 'B' | 'C';
export type EtapaAgente = 'inicio_dia' | 'tres_horas' | 'trinta_min';
export type AberturaRemarcacao = 'R1' | 'R2';

export const TEXTOS_AGENTE: {
  readonly etapas: Readonly<Record<EtapaAgente, Readonly<Record<VersaoAgente, string>>>>;
  readonly abertura: Readonly<Record<AberturaRemarcacao, string>>;
  readonly remarcacao: Readonly<Record<VersaoAgente, string>>;
  readonly remarcada: string;
  readonly grupo: Readonly<Record<'nao_confirmou' | 'pediu_remarcacao' | 'remarcada' | 'lista', string>>;
} = {
  etapas: {
    inicio_dia: {
    A: `☀️ *Bom dia, {NOME}!*

Hoje é o dia da sua consulta com a *Dra. Carolina Santos* ⚖️

📅 *Hoje, às {HORA}*
💻 Online, pelo Google Meet

Este horário foi reservado *exclusivamente para você*. Confirme sua presença respondendo:

✅ *1* – Confirmo
🔄 *2* – Preciso remarcar

_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    B: `📌 *{NOME}, sua consulta é HOJE!*

🕐 *{HORA}* | 💻 Google Meet
👩‍⚖️ Com a Dra. Carolina Santos

A Dra. Carolina reservou este tempo só para o seu caso e vai se preparar para te atender.

👉 Responda *SIM* para confirmar
👉 Ou *REMARCAR*, se surgiu algum imprevisto

🔒 Sua confirmação garante a reserva do horário.
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    C: `🗓️ *Agenda de hoje — CS Lawyers*

Bom dia, {NOME}! 👋
Passando para lembrar do seu atendimento:

⚖️ Consulta com a *Dra. Carolina Santos*
⏰ *Hoje, às {HORA}*
📍 Google Meet (enviaremos o link 30 minutos antes)

Pode confirmar? É só responder *OK* 👍
Se precisar remarcar, avise agora para liberarmos a agenda.

_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
  },
    tres_horas: {
    A: `⏳ *Faltam 3 horas, {NOME}!*

Sua consulta com a *Dra. Carolina Santos* é *hoje às {HORA}* ⚖️

Para aproveitar bem o tempo, deixe à mão:
📄 Documentos do seu caso
📝 Suas dúvidas anotadas
🎧 Um lugar tranquilo e com boa internet

Tudo certo? Responda *✅ CONFIRMADO*
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    B: `🔔 *Lembrete importante*

{NOME}, às *{HORA}* a Dra. Carolina estará *dedicada exclusivamente ao seu caso* 👩‍⚖️

⏱️ A consulta começa pontualmente. Chegando no horário, você aproveita todo o tempo reservado.

Confirma com um 👍 que está tudo certo?
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    C: `📲 *{NOME}, tudo pronto para hoje?*

🕐 Sua consulta: *{HORA}*
💻 Formato: *Google Meet* (celular ou computador)

💡 *Dica:* se for usar o celular, instale o app *Google Meet* antes, para não perder tempo na hora.

Responda *1* para confirmar ou *2* se houver algum imprevisto 🙏
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
  },
    trinta_min: {
    A: `🚀 *Está quase na hora, {NOME}!*

Sua consulta com a *Dra. Carolina Santos* começa às *{HORA}*.

🔗 *Link da sala:*
{LINK}

⏰ Entre *5 minutos antes* para testar áudio e câmera.
A Dra. Carolina estará pronta no horário marcado ✨
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    B: `⏰ *Sua consulta começa às {HORA}!*

{NOME}, a sala já está reservada para você:
👉 {LINK}

✅ Áudio e câmera testados
✅ Documentos à mão
✅ Ambiente tranquilo

Começamos pontualmente. Até já! 👩‍⚖️
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    C: `💼 *Hora de se preparar, {NOME}!*

Daqui a pouco, às *{HORA}*, a Dra. Carolina Santos te espera na sala virtual 👩‍⚖️

🔗 Acesse por aqui: {LINK}

Se tiver dificuldade para entrar, responda esta mensagem *agora* que ajudamos a tempo 🙌
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
  },
  },
  abertura: {
    R1: `Ainda não recebemos a sua confirmação para a consulta de hoje, às {HORA}. Sem problemas! 😊`,
    R2: `Entendido! Vamos remarcar a sua consulta de hoje, às {HORA}. 😊`,
  },
  remarcacao: {
    A: `🌟 *{NOME}, vamos encontrar o melhor horário para você!*

{ABERTURA}

Escolha um destes horários com a Dra. Carolina Santos:
1️⃣ {OPCAO1}
2️⃣ {OPCAO2}

É só responder *1* ou *2* que já agendamos para você. ✅
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    B: `💬 *Oi, {NOME}! Tudo bem por aí?*

{ABERTURA}

Separamos dois novos horários para você seguir com o seu caso:
📅 *1* – {OPCAO1}
📅 *2* – {OPCAO2}

Responda com o número escolhido e garanta o seu horário! 🙌
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
    C: `🗓️ *{NOME}, o seu caso merece toda a atenção!*

{ABERTURA}

Separamos dois horários para você escolher:
👉 *1* – {OPCAO1}
👉 *2* – {OPCAO2}

Responda *1* ou *2* e a Dra. Carolina Santos te espera no Google Meet. ✨
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
  },
  remarcada: `✅ *Prontinho, {NOME}! Sua consulta está remarcada.*

📅 {DIA_SEMANA}, {DATA}, às {HORA}
⏱️ Duração: 30 minutos
💻 Google Meet: {LINK}

A Dra. Carolina Santos te espera! Até lá. 🙌
_Equipe CS Lawyers | Advocacia_ ⚖️🩵`,
  grupo: {
    nao_confirmou: `🔔 {MARCACAO}
⏳ *{NOME}* ainda não confirmou a consulta de hoje, às *{HORA}*.
✨ Esse horário pode ser usado para outra atividade.
📲 Já enviamos dois novos horários para remarcar e avisamos aqui assim que houver resposta.`,
    pediu_remarcacao: `🔄 {MARCACAO}
*{NOME}* pediu para remarcar a consulta de hoje, às *{HORA}*.
📲 Já enviamos dois novos horários e avisamos aqui assim que houver escolha.`,
    remarcada: `✅ {MARCACAO}
*{NOME}* remarcou para *{DIA_SEMANA}, {DATA}, às {HORA}*.
💻 Evento com Google Meet criado no Google Agenda.
📌 Equipe: lançar no ProJuris como tarefa CONSULTA JURÍDICA e, se quiser, apagar o evento antigo.`,
    lista: `📋 *Consultas de hoje — {DATA}*
👩‍⚖️ {MARCACAO}, sua agenda atualizada:

✅ *Confirmados*
• {HORA} — {NOME}

⏳ *Aguardando confirmação*
• {HORA} — {NOME}

🔄 *Remarcação em andamento*
• {HORA} — {NOME}

💪 Excelente dia de atendimentos!`,
  },
};
