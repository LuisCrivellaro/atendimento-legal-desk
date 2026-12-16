import { z } from 'zod';
import type { AIMode } from '../atendimento';
import { forbiddenTopics, normalized, chosenSlot, formatarHorarioCliente } from '../atendimento';
import { gerarHorarios } from './schedule-rules';
import type { TipoCliente } from './intake-rules';
import { validarTextoEnvio } from './canal-envio';
import { bloqueiaAgenda, pedidoHumano, escolherHorarioAna, listaHorariosAna, pedidoOutrasOpcoesAna, pedidoHorariosAgoraAna, hora, dataAgenda, partesAgenda, QUANTIDADE_OPCOES_ANA } from './ana-scheduling';
import { semPerguntaTriagemAna } from './ana-demanda';
import { chaveTermo, nomeApresentado, nomeDePessoa, nomeNaResposta, pedidoDeNome } from './nome-cliente';

export const anaSchema = z.object({
  acao: z.enum(['enviar', 'rascunho', 'nenhuma']), mensagem: z.string(), motivo_aprovacao: z.string(),
  intencao: z.enum(['duvida_geral','novo_caso','agendamento','processo','consulta_processo','documento','reclamacao','outro']),
  urgente: z.boolean(), encaminhar_humano: z.boolean(),
  dados_coletados: z.object({ nome:z.string(), cpf:z.string(), assunto:z.string(), email:z.string() }),
  proximo_passo: z.string(),
  // Leitura do modelo sobre quem escreveu (10/12/2026, triagem-mensagem.ts). Opcional: sem ela, nada muda. Fora de
  // "atendimento", nada é enviado; contato conhecido ou com pedido próprio vai para a equipe conferir.
  classificacao_mensagem: z.enum(['atendimento','notificacao_automatica','codigo_verificacao','outro_robo','resposta_automatica','propaganda','oferta_comercial','spam']).optional(),
});
export type AnaResult = z.infer<typeof anaSchema>;
export interface AnaState {
  controleHumanoEm?: string;
  envioAna?: { mensagemId: string; texto: string; desde: string } | undefined;
  pedidosProcesso?: import('./consulta-processo').PedidoProcesso[] | undefined;
  aguardandoAssuntoProcesso?: boolean;
  processosOferecidos?: number[] | undefined;
  /** Vínculo com a pessoa do ProJuris (gravado pelo servidor; pendente até a equipe confirmar). */
  vinculoProjuris?: import('../projuris/vinculo').VinculoProjuris | undefined;
  aguardandoCpfProcesso?: boolean;
  /** Pergunta de processo guardada enquanto o cadastro é localizado pelo CPF. */
  perguntaProcessoPendente?: string | undefined;
  consultaProcessoEmCurso?: { mensagemId: string; desde: string } | undefined;
  /**
   * Disjuntor de conversa entre robôs (10/12/2026, `triagem-mensagem.ts`): aberto quando o contato responde como
   * máquina às respostas da Anne. Até `ate`, só um pedido claro de atendimento escrito por pessoa volta a ser respondido.
   */
  cicloRobo?: { desde: string; ate: string; motivo: string; mensagemId: string } | undefined;
  /** Consulta processual automática (30/11/2026): trava, lista de escolha, última movimentação informada, rastro. */
  consultaProcessual?: import('./consulta-processual/estado').EstadoConsultaProcessual | undefined;
  tipoCliente?: TipoCliente | undefined; telefone?: string | undefined;
  apresentado?: boolean; humano?: boolean; urgente?: boolean; motivo?: string; proximoPasso?: string;
  dados?: AnaResult['dados_coletados']; resultado?: AnaResult; erro?: string | undefined; pausa?: boolean;
  horariosTeste?: string[]; consultaTeste?: string | undefined; agendaReal?: boolean;
  horariosApresentados?: string[]; listasHorarios?: number; pedidosOutrasOpcoes?: number;
  confirmacaoCancelamento?: {eventoId:string;inicio:string;contato:string;expira:string} | undefined;
  lembreteConsulta?: {inicio:string;enviadoEm:string;confirmadoEm?:string | undefined} | undefined;
  /** Confirmação 40 minutos antes (rotina do servidor); reservada antes do envio, nunca reenviada. */
  confirmacao40?: import('./confirmacao-consulta').Confirmacao40 | undefined;
  /** Agente de Confirmação (15/12/2026): versão, etapas enviadas e oferta de remarcação desta consulta. */
  agenteConfirmacao?: import('./agente-confirmacao').EstadoAgenteConfirmacao | undefined;
  /** Lembretes de coleta (contrato e faltantes) enviados pela rotina do servidor; limite por pendência. */
  lembretesColeta?: import('./coleta').EstadoLembretesColeta | undefined;
  /** Pergunta de encerramento depois da notícia aprovada e entregue (uma vez por pedido). */
  encerramentoProcesso?: import('./acompanhamento').EncerramentoProcesso | undefined;
  /** Chaves (processo|tipo|data|hora) de avisos de audiência/perícia já criados para revisão. */
  avisosEventos?: string[] | undefined;
  /** Follow-up do vendedor: um por oferta de horários (reservado antes do envio). */
  followupVendedor?: { ofertaEm: string; enviadoEm?: string | undefined } | undefined;
  horarioPendente?: string | undefined; horarioPendenteDesde?: string | undefined;
  /** Estado do agendamento gravado pelo servidor (etapa, escolha, pendências, transições); ver fluxo-agendamento.ts. */
  fluxoAgendamento?: import('./fluxo-agendamento').FluxoAgendamento | undefined;
   reservaCalendar?: import('./calendar-booking').ReservaCalendar | undefined;
  alteracaoConsulta?: import('./appointment-management').AlteracaoConsulta | undefined;
  autorizacaoRemarcacao?: {eventoId:string;inicio:string;contato:string;expira:string} | undefined;
  operacaoConsulta?: {mensagemId:string;eventoId:string;tipo:'cancelar'|'remarcar';desde:string} | undefined;
  /** Situação registrada da consulta (presença confirmada, realizada, ausência, cancelada); ver situacao-consulta.ts. */
  situacaoConsulta?: import('./situacao-consulta').RegistroSituacao | undefined;
  /** Audiências e perícias do cliente (rascunho → comunicado → lembretes), ver eventos-processuais.ts. */
  eventosProcessuais?: import('./eventos-processuais').EventoProcessual[] | undefined;
  /** Checklist trabalhista oficial (T09): autorização da equipe (que confirma o caso trabalhista), reserva e recibo. */
  checklistTrabalhista?: { reservadoEm?: string | undefined; enviadoEm?: string | undefined; idExterno?: string | undefined; autorizadoPor: string; itens?: string[] | undefined; falhouEm?: string | undefined } | undefined;
  /** Compromisso concluído/inexistente no ProJuris antes do horário: automações suspensas até a equipe conferir. */
  consultaSuspensa?: { inicio: string; motivo: string; em: string } | undefined;
  /** Período fora do expediente em que o cliente ativo já recebeu a mensagem oficial 03 (uma vez por período). */
  foraHorarioAvisado?: string | undefined;
  /** Secretaria digital (modos, automações com ciclo de vida, histórico de decisões); só usada com a flag ligada. */
  secretaria?: import('./secretaria/estado').EstadoSecretaria | undefined;
}
export function horariosTesteAna(now = new Date(), tipo: TipoCliente = 'novo') {
 return gerarHorarios([], now, tipo, 3);
}
export function horariosLivresAna(ocupados: {start:string;end:string}[], now = new Date(), tipo: TipoCliente = 'novo', quantidade = 3) {
 return gerarHorarios(ocupados, now, tipo, quantidade);
}
export function respostaAgendaTeste(texto:string,offered:string[],now=new Date(),real=false,tipo:TipoCliente='novo',repetida=false){
 const selected=escolherHorarioAna(offered,texto)??chosenSlot(offered,texto);
 const slots=real?offered:offered.length?offered:horariosTesteAna(now,tipo);
 if(real&&!slots.length)return {slots,selected:undefined,mensagem:listaHorariosAna([],now,repetida)};
  if(real)return {slots,selected,mensagem:selected?`Vou verificar e reservar ${formatarHorarioCliente(selected)} na agenda.`:listaHorariosAna(slots,now,repetida)};
 return {slots,selected,mensagem:selected?`Para este teste, ficou combinado ${formatarHorarioCliente(selected)}. É uma simulação: não há reserva real no Google Calendar.`:`Podemos simular estes horários:\n${slots.map(s=>`• ${formatarHorarioCliente(s)}`).join('\n')}\nQual prefere? São horários fictícios de teste, sem reserva real.`};
}
function perguntaKey(s:string){
 const n=normalized(s);
 if(/(?:qual|informe|diga|pode).*(?:nome)|comosechama/.test(n))return 'nome';
 if(n.includes('cpf'))return 'cpf';
 if(n.includes('email'))return 'email';
 if(/assunto|comopossoajudar|como.*ajudar|oqueaconteceu/.test(n))return 'assunto';
 return n;
}
export function mensagemBreveAna(texto:string,ultimaResposta=''){
 texto=texto.replace(/\b\d{3}\.?\d{3}\.?\d{3}[-.]?\d{2}\b/g,cpf=>`••••••••${cpf.replace(/\D/g,'').slice(-3)}`);
 const previous=(ultimaResposta.match(/[^.!?\n]+\?/g)??[]).map(perguntaKey);
 let question=false;
 // "Dra.", "Dr.", "Sra." e "Sr." não encerram a frase (antes saía "com a Dra.\nCarolina", 07/12/2026).
 const sentences=texto.match(/(?:\b(?:Dra|Dr|Sra|Sr)\.(?=\s)|[^.!?\n])+[.!?]?/g)??[];
 const kept=sentences.map(s=>s.trim()).filter(Boolean).filter(s=>{
  if(!s.endsWith('?'))return true;
  if(question||previous.includes(perguntaKey(s)))return false;
  question=true;return true;
 });
 const result:string[]=[];let length=0;
 for(const s of kept){if(length+s.length>420)break;result.push(s);length+=s.length+1;}
 return result.join('\n').trim();
}
export function aceitarRespostaAna(messageId:string,lastId:string|undefined,state:AnaState|undefined){
  return lastId===messageId&&!state?.humano&&!state?.pausa;
}
export function expedienteAna(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone:'America/Sao_Paulo', weekday:'short', hour:'numeric', hourCycle:'h23' }).formatToParts(now);
  const weekday = parts.find(p=>p.type==='weekday')?.value;
  const hour = Number(parts.find(p=>p.type==='hour')?.value);
  return weekday !== 'Sat' && weekday !== 'Sun' && hour >= 8 && hour < 18;
}
export function mensagemSemResposta(texto: string, arquivo = false) {
  return !arquivo && ['', 'ok','obrigado','obrigada','recebi','beleza','certo','perfeito','combinado'].includes(normalized(texto));
}
/** A disponibilidade da Ana não depende do expediente da equipe. */
export function pedidoInformacoesConsultaAna(texto:string):boolean {
  const t=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  if(pedidoHumano(texto)||/processo|andamento|audiencia|documento|contrato|pagamento|boleto|prazo|honorari|direito|indeniza|reclam|ninguem|absurdo/.test(t))return false;
  return /^(?:(?:ola|oi|bom dia|boa tarde|boa noite)[,.!\s]*)?(?:(?:eu\s+)?(?:gostaria|queria|quero|preciso)(?:\s+de)?\s+(?:(?:umas?|algumas?|mais)\s+)?(?:informacoes|informacao)(?:\s+(?:se (?:for )?possivel|por favor))?[?.!\s]*|(?:pode|poderia)\s+me\s+(?:dar|passar)\s+(?:umas?\s+)?informacoes[?.!\s]*|(?:como funciona|(?:a )?consulta (?:e (?:online|gratuita)|tem custo)|(?:quanto custa|qual (?:e )?o valor d[ae]) (?:a )?consulta)\b)/.test(t);
}
export function aceiteConsultaAna(texto:string,anterior:string):boolean {
  return /^(?:sim|pode|pode sim|quero|quero sim|por favor|sim por favor|vamos|pode verificar)[.!\s]*$/i.test(texto.trim())&&/quer(?:ia)?|gostaria|deseja|posso|vamos/i.test(anterior)&&/agendar|marcar|verificar.{0,20}hor[aá]rios|consulta/i.test(anterior)&&!/cancelar|remarcar|equipe|transferir/i.test(anterior);
}
export function priorizarAgendamentoAna(r:AnaResult,texto:string,emAgendamento=false,anterior=''):AnaResult {
  const folded=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if(pedidoInformacoesConsultaAna(texto))return {...r,intencao:'duvida_geral',encaminhar_humano:false,mensagem:'Claro! Nossa consulta inicial com a Dra. Carolina é online e gratuita. Posso verificar os horários disponíveis para você?',motivo_aprovacao:''};
  if(aceiteConsultaAna(texto,anterior)&&!pedidoHumano(texto))return {...r,intencao:'agendamento',encaminhar_humano:false,motivo_aprovacao:''};
  // Pedido de reenvio, da lista ou de horário imediato (11/12/2026): é agendamento, mesmo que o modelo leia reclamação.
  const ofertaAnterior=horariosCitadosAna(anterior).length>0;
  if((pedidoOutrasOpcoesAna(texto)||pedidoHorariosAgoraAna(texto,{ofertaAnterior}))&&!pedidoHumano(texto))return {...r,intencao:'agendamento',encaminhar_humano:false};
  if(bloqueiaAgenda(texto,r.intencao,{ofertaAnterior}))return {...r,intencao:pedidoHumano(texto)?'outro':r.intencao==='agendamento'?'duvida_geral':r.intencao};
  const pedido=/\b(?:quero|gostaria|preciso|podemos|vamos)\b.{0,35}\b(?:agendar|marcar|consulta)\b|\b(?:quais|tem|outros?)\b.{0,25}\bhorarios?\b|\b(?:remarcar|cancelar|reagendar)\b/.test(folded);
  return pedido?{...r,intencao:'agendamento',encaminhar_humano:false}:r;
}
/**
 * Saudação oficial ao cliente novo (prompt da Dra. Carolina, 04/11/2026). Texto exato; o nome é pedido só após a escolha.
 * 10/12/2026 (pedido da equipe): "Seja bem vindo (a)😊" virou "Seja bem vindo 😊" e "Equipe CS Advocacia" virou
 * "À Equipe CS Advocacia"; o resto, quebras de linha incluídas, ficou igual.
 */
export const SAUDACAO_CLIENTE_NOVO = 'Olá!\n\nSeja bem vindo 😊\nÀ Equipe CS Advocacia \nwww.carolinasantos.com.br\n\nVou te ajudar!\nNossa primeira consulta é on-line e gratuita.';
export const PERGUNTA_HORARIO_ANA = 'O que fica melhor para você?';
export const PEDIDO_NOME_AGENDA_ANA = 'Ótimo! Para registrar na agenda, qual é o seu nome completo?';
/**
 * Sem agenda conferida para oferecer (ProJuris fora e sem cópia recente, ou nenhum horário livre na janela ampliada):
 * o atendimento passa para a equipe no mesmo salvamento e a resposta diz isso. Substituiu em 07/12/2026 o texto "Vou
 * confirmar os horários livres na agenda e te retorno por aqui.", que prometia um retorno que a Anne não fazia
 * (registro em docs/ANNE_OFERTA_HORARIOS_2026-12-07.md).
 */
export const TEXTO_ENCAMINHAMENTO_AGENDA_ANA = 'Seu atendimento foi direcionado à nossa equipe, que vai continuar com você por aqui.';
/** Motivo da resposta retida por citar horário que o servidor não conferiu. */
export const MOTIVO_HORARIO_NAO_VERIFICADO = 'A resposta citava horário de consulta que a agenda do ProJuris não confirmou; revise antes de enviar.';

/**
 * Horários de consulta citados num texto, em minutos do dia. Só a faixa em que existe consulta (9h às 17h30) conta:
 * "das 8h às 18h" (horário da equipe), "24 horas" ou "48h" nunca são oferta de consulta.
 */
export function horariosCitadosAna(texto:string):number[] {
  const t=texto.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  const saida:number[]=[];
  const add=(h:number,m:number)=>{if(h>23||m>59)return;const min=h*60+m;if(min>=9*60&&min<=17*60+30)saida.push(min);};
  // "10h", "10h30", "10 h", "10hs", "10:30"
  for(const x of t.matchAll(/\b(\d{1,2})\s*(?:hs?|:)\s*(\d{2})?(?![\d:])/g))if(!/^\d{1,2}\s*hs?[a-z]/.test(t.slice(x.index??0)))add(Number(x[1]),Number(x[2]??0));
  // "10 horas", "às 10 da manhã", "às 2 da tarde"
  for(const x of t.matchAll(/\b(\d{1,2})\s*horas?\b/g))add(Number(x[1]),0);
  for(const x of t.matchAll(/\b(\d{1,2})\s*(?:h\s*)?da\s+(manha|tarde)\b/g)){const h=Number(x[1]);add(x[2]==='tarde'&&h<12?h+12:h,0);}
  return saida;
}

/**
 * O texto cita horário de consulta que não está entre os conferidos pelo servidor (agenda lida, escolha gravada,
 * recibo). O fim de cada horário conferido (início + 30 min, "16h às 16h30") também vale.
 */
export function horarioNaoVerificadoAna(texto:string,verificados:(string|undefined)[]):boolean {
  const minutos=(iso:string)=>{const p=partesAgenda(iso);return Number(p['hour'])*60+Number(p['minute']);};
  const ok=new Set(verificados.filter((s):s is string=>!!s&&Number.isFinite(Date.parse(s))).flatMap(s=>[minutos(s),minutos(new Date(Date.parse(s)+30*60000).toISOString())]));
  return horariosCitadosAna(texto).some(m=>!ok.has(m));
}
const horaOferta=(iso:string)=>`às ${hora(iso)}`;
/** "Temos horários  às 10h ou às 14h30 " — 1 manhã e 1 tarde, mesmo espaçamento do modelo oficial. */
const SEMANA=['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
function diaOferta(data:string,hoje:string,amanha?:string){
  const d=new Date(`${data}T12:00:00Z`),dm=`${data.slice(8,10)}/${data.slice(5,7)}`,sem=SEMANA[d.getUTCDay()];
  return data===hoje?`hoje (${sem}, ${dm})`:data===amanha?`amanhã (${sem}, ${dm})`:`${sem} (${dm})`;
}
function diaSeguinte(data:string){const d=new Date(`${data}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
/** "a", "a ou b", "a, b ou c". */
function ouLista(itens:string[]) {
  return itens.length<=2?itens.join(' ou '):`${itens.slice(0,-1).join(', ')} ou ${itens.at(-1)}`;
}
/** Horários agrupados por dia, em ordem: "amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12) às 10h30 ou às 17h". */
function opcoesPorDia(horarios:string[],now:Date,comAmanha=true) {
  const hoje=dataAgenda(now.toISOString()),amanha=comAmanha?diaSeguinte(hoje):undefined;
  const grupos:{data:string;horas:string[]}[]=[];
  for(const s of [...horarios].sort((a,b)=>Date.parse(a)-Date.parse(b)).slice(0,QUANTIDADE_OPCOES_ANA)){const data=dataAgenda(s);const g=grupos.find(x=>x.data===data);if(g)g.horas.push(s);else grupos.push({data,horas:[s]});}
  return ouLista(grupos.map(g=>`${diaOferta(g.data,hoje,amanha)} ${ouLista(g.horas.map(horaOferta))}`));
}
/**
 * Linha dos horários, até `QUANTIDADE_OPCOES_ANA`, do mais próximo para o mais distante, agrupados por dia. Exemplo da
 * Dra. Carolina (11/12/2026): "Temos horários amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12) às 10h30 ou
 * às 17h". Mesmo dia: "hoje (quinta-feira, 10/12) às 15h, às 15h30 ou às 16h". Com um horário só: "Temos horário amanhã
 * (terça-feira, 08/12) às 10h". Até 10/12/2026 os dias se separavam por ", ou ".
 */
export function linhaDoisHorariosAna(horarios:string[],now=new Date()) {
  return `Temos ${horarios.length===1?'horário':'horários'} ${opcoesPorDia(horarios,now)}`;
}
/**
 * Pergunta com as opções em aberto escritas na própria mensagem (11/12/2026): "Qual horário fica melhor para você:
 * amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12) às 10h30?". Substitui "Qual dos horários enviados fica
 * melhor para você?" e "Qual das opções já apresentadas…", que dependiam de o cliente ter visto a mensagem anterior.
 */
export function perguntaOpcoesAbertasAna(horarios:string[],now=new Date()) {
  return horarios.length===1?`O horário livre é ${opcoesPorDia(horarios,now)}. ${PERGUNTA_HORARIO_UNICO_ANA}`:`Qual horário fica melhor para você: ${opcoesPorDia(horarios,now)}?`;
}
/**
 * Resposta ao pedido de horários (11/12/2026): reenvio ("não apareceu a hora", "pode mandar novamente?"), lista ("quais
 * são os horários?") ou atendimento imediato ("pode ser agora", "qualquer horário serve"). Os horários são os lidos agora
 * no ProJuris, em texto simples na própria mensagem (o UltraMsg não tem lista interativa; o texto é o que o cliente vê).
 */
export function respostaPedidoHorariosAna(horarios:string[],now=new Date()) {
  return `Claro! 😊 ${ofertaHorariosAna(horarios,now)}`;
}
/** Pergunta depois dos horários: "O que fica melhor para você?" (com um horário só, "Esse horário fica bom para você?"). */
export const PERGUNTA_HORARIO_UNICO_ANA = 'Esse horário fica bom para você?';
/** Linha dos horários reais e a pergunta, como no modelo oficial (07/12/2026). */
export function ofertaHorariosAna(horarios:string[],now=new Date()) {
  return `${linhaDoisHorariosAna(horarios,now)}.\n\n${horarios.length===1?PERGUNTA_HORARIO_UNICO_ANA:PERGUNTA_HORARIO_ANA}`;
}
export function primeiraMensagemAna(horarios:string[],now=new Date()) {
  return `${SAUDACAO_CLIENTE_NOVO}\n${ofertaHorariosAna(horarios,now)}`;
}
/**
 * Aceite sem escolha depois dos horários oferecidos (07/12/2026): "Perfeito! 😊 Qual horário fica melhor para você:
 * às 9h ou às 17h?" (mesmo dia) ou com o dia de cada horário quando são dias diferentes. Só horários reais já oferecidos.
 */
export function perguntaEscolhaHorarioAna(horarios:string[],now=new Date()) {
  const hoje=dataAgenda(now.toISOString());
  const grupos:{data:string;horas:string[]}[]=[];
  for(const s of [...horarios].sort((a,b)=>Date.parse(a)-Date.parse(b)).slice(0,3)){const data=dataAgenda(s);const g=grupos.find(x=>x.data===data);if(g)g.horas.push(s);else grupos.push({data,horas:[s]});}
  const ou=(xs:string[])=>xs.length<=2?xs.join(' ou '):`${xs.slice(0,-1).join(', ')} ou ${xs.at(-1)}`;
  const opcoes=grupos.length===1?ou(grupos[0]!.horas.map(horaOferta)):ou(grupos.map(g=>`${diaOferta(g.data,hoje)} ${g.horas.map(horaOferta).join(' ou ')}`));
  return `Perfeito! 😊 Qual horário fica melhor para você: ${opcoes}?`;
}
const ACEITE_FORTE=new Set(['sim','s','ok','okay','oki','okey','okei','blz','beleza','pode','perfeito','perfeita','perfeitamente','otimo','otima','combinado','combinada','claro','certo','certinho','bom','boa','bem','show','top','quero','fechado','fechou','isso','legal','excelente','maravilha','joia','confirmo','uhum','aham','serve','acordo','certeza','ctz','exato'].map(chaveTermo));
const ACEITE=new Set([...ACEITE_FORTE,...['ss','ser','esta','ta','tah','fica','ficaria','tudo','gostaria','marcar','agendar','agenda','marca','esse','essa','horario','horarios','por','favor','pf','pfv','gentileza','entao','demais','opa','vamos','bora','tambem','tb','obrigado','obrigada','obg','e','muito','pra','mim','me','servem','sera','seria','de','com','manda','ai','sim'].map(chaveTermo)]);
/**
 * A mensagem só aceita a consulta, sem escolher horário nem perguntar nada: "Sim", "Siim está ótimo", "Pode ser",
 * "Esse horário está bom", "Pode marcar", "Ok 👍". Lida pelo vocabulário normalizado (letras repetidas reduzidas);
 * "não", número, data ou pergunta tiram do aceite. "Obrigada" sozinho é agradecimento, não aceite.
 */
export function aceiteSemEscolhaAna(texto:string):boolean {
  if(/\d|\?/.test(texto))return false;
  const semEmoji=texto.replace(/(?:\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}]|\u{200D}|\u{FE0F})/gu,' ');
  const tokens=semEmoji.split(/[^\p{L}]+/u).map(chaveTermo).filter(Boolean);
  if(!tokens.length)return /👍|👌|✅|🤝/u.test(texto);
  return tokens.every(t=>ACEITE.has(t))&&tokens.some(t=>ACEITE_FORTE.has(t));
}
// A saudação atual (10/12/2026) e a anterior: conversas que já receberam "Seja bem vindo (a)😊" continuam reconhecidas
// como saudadas, para a Anne não saudar de novo nem ler a resposta seguinte de outro jeito.
const INICIOS_SAUDACAO_ANA=['Olá!\n\n','Olá , \n\n','Olá,\n\n'];
const BEM_VINDO_ANA=['Seja bem vindo 😊','Seja bem vindo (a)😊'];
export function saudacaoInicialAna(texto:string) {
  return INICIOS_SAUDACAO_ANA.some(inicio=>BEM_VINDO_ANA.some(bemVindo=>texto.startsWith(inicio+bemVindo)));
}
/**
 * A mensagem do escritório pediu o nome (07/12/2026). Até então qualquer saudação inicial contava como pedido, porque a
 * saudação antiga terminava com "Qual o seu nome?"; a atual termina com os horários e "O que fica melhor para você?",
 * e "Siim está ótimo" virou nome. Agora só a pergunta do nome conta (a saudação antiga continua contando por ter a
 * pergunta). Detalhes em `nome-cliente.ts`.
 */
export function pediuNomeInicialAna(texto:string) {
  return pedidoDeNome(texto);
}

/** Texto que é outra coisa (cumprimento, pedido de opções ou de pessoa, horário): nunca é lido como nome. */
function outraIntencaoAna(texto:string) {
  return apenasCumprimentoAna(texto)||pedidoOutrasOpcoesAna(texto)||pedidoHumano(texto)||horariosCitadosAna(texto).length>0;
}

/**
 * Nome completo lido sem pedido explícito do nome (escolha de horário no mesmo turno, cadastro do funil): apresentação
 * ("meu nome é…") ou nome e sobrenome. Respostas de conversa, horários, datas, números, e-mails e saudações nunca viram
 * nome (`nomeDePessoa`).
 */
export function validarNome(texto:string):string {
  if(outraIntencaoAna(texto))return '';
  return nomeApresentado(texto)||nomeDePessoa(texto,{minPalavras:2});
}
/**
 * Nome na resposta à mensagem anterior do escritório:
 * - pergunta do nome ("qual é o seu nome completo?"): aceita também só o primeiro nome ("Maria");
 * - saudação oficial (pergunta o horário): só a mensagem inteira com nome e sobrenome ("Mariana Souza Lima"), como a
 *   cliente que se apresenta ao responder; "Siim está ótimo", "Pode ser" e "Maria" sozinha não viram nome;
 * - qualquer outra mensagem: nada (só a apresentação explícita, lida à parte).
 */
export function nomePrimeiroContatoAna(texto:string,anterior:string) {
  if(outraIntencaoAna(texto))return '';
  if(pedidoDeNome(anterior))return nomeNaResposta(texto);
  if(saudacaoInicialAna(anterior))return validarNome(texto);
  return '';
}
/** Nome enviado enquanto um horário escolhido aguarda o nome completo, mesmo se outra mensagem entrou no meio. */
export function nomeParaHorarioPendenteAna(texto:string) {
  return validarNome(texto);
}

/** Mensagem só de cumprimento ("oi", "boa tarde, tudo bem?"), sem pedido. */
export function apenasCumprimentoAna(texto:string):boolean {
  const t=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();
  return t.length>0&&/^(?:(?:ola|oi|oie|opa|alo|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem|e ai|eai|como vai|hello|hey|ei)\s*)+$/.test(t);
}

/**
 * Primeiro contato de cliente novo: o servidor envia sempre a saudação oficial exata, uma única vez.
 * Fica como agendamento para que a resposta com o nome dispare a consulta real da agenda.
 */
export function saudacaoClienteNovo(r:AnaResult,_texto:string,o:{apresentado:boolean;tipoCliente?:TipoCliente | undefined;horarios?:string[];agendaReal?:boolean;agendaIndisponivel?:boolean;semHorario?:boolean}):AnaResult {
  if(o.apresentado||o.tipoCliente==='cadastrado'||r.acao!=='enviar'||r.encaminhar_humano||r.urgente)return r;
  // Sem horário conferido (07/12/2026): ProJuris fora e sem cópia recente, nenhum horário livre na janela ampliada ou
  // agenda não lida. Antes saía "Vou confirmar os horários livres na agenda e te retorno por aqui." (ou nada, deixando
  // o cliente sem resposta); agora a saudação oficial diz que o atendimento foi para a equipe, e ele vai de fato.
  if(o.agendaIndisponivel||o.semHorario||!o.agendaReal||!o.horarios?.length)return {...r,acao:'enviar',mensagem:`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`,intencao:'agendamento',encaminhar_humano:true,motivo_aprovacao:'',proximo_passo:o.semHorario?'Nenhum horário livre na agenda do ProJuris na janela ampliada; atendimento com a equipe. Equipe: oferecer um horário ao cliente.':'Agenda do ProJuris sem leitura (nem cópia recente); atendimento com a equipe. Equipe: oferecer horários conferidos no ProJuris.'};
  return {...r,mensagem:primeiraMensagemAna(o.horarios),intencao:'agendamento',proximo_passo:o.horarios.length===1?'Aguardar o aceite do único horário real oferecido; pedir o nome completo depois.':'Aguardar escolha de um dos horários reais oferecidos; pedir o nome completo depois.'};
}

/** Assunto urgente no texto do cliente (risco, ameaça, citação, prazo, demissão recente, audiência próxima): prioridade para a equipe. */
export function urgenciaAna(texto:string):boolean{
  const t=texto.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  return /(?:risco.{0,15}vida|suicid|me matar|violencia|ameaca|perigo|citacao|oficial de justica|carta do forum|prazo.{0,25}(?:venc|amanha|hoje)|demitid.{0,30}(?:hoje|ontem|semana)|audiencia.{0,35}(?:hoje|amanha|semana))/.test(t);
}
/** Violência doméstica é área de atuação da Dra. Carolina: acolhimento jurídico, nunca encaminhamento genérico nem 190 espontâneo. */
export function violenciaDomesticaAna(texto:string):boolean{
  const t=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return /violencia (?:domestica|familiar)|agressao|me agride|me agrediu|me bate|me bateu|abuso|ameac[ao]|medida protetiva|protetiva|assedio/.test(t);
}
export function riscoImediatoAna(texto:string):boolean{
  const t=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return /(?:neste|nesse) momento|agora mesmo|me ameac|vai me (?:matar|bater|pegar)|risco.{0,15}vida|suicid|me matar/.test(t);
}
const ACOLHIMENTO_VD='Entendi. Vamos verificar os horários disponíveis para você conversar com a Dra. Carolina.';
const ACOLHIMENTO_VD_RISCO='Sinto muito que você esteja passando por isso. Você está em um local seguro agora?\nSe quiser, posso te ajudar a contatar os serviços de emergência ou a rede de proteção. E posso verificar os horários disponíveis para você conversar com a Dra. Carolina.';
/** Frases fora do escopo da Anne: investigação do relato, regras internas da agenda e promessas de encaminhamento/avaliação. */
const FORA_ESCOPO=/(?:est[aá] acontecendo agora|j[aá] aconteceu\?|medida protetiva ou processo|j[aá] tem (?:alguma )?medida|me contar (?:mais|brevemente)|mais detalhes|h[aá] quanto tempo|tem provas|s[oó] [aà]s sextas|clientes? j[aá] cadastrad|encaix|registrad[oa] como urgente|poder[aá] avaliar|encaminhar (?:seu|o seu) caso|para an[aá]lise|entrar[aá] em contato para avaliar|equipe (?:j[aá] )?foi (?:avisada|priorizada))/i;
export function limparForaEscopoAna(msg:string):string{
  if(!FORA_ESCOPO.test(msg))return msg;
  const partes=msg.split(/(?<!\b(?:Dra|Dr|Sra|Sr)\.)(?<=[.!?])\s+|\n/).filter(p=>!FORA_ESCOPO.test(p));
  return partes.join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
export function aplicarRegrasAna(r:AnaResult, mode:AIMode, texto:string, proibidos:string[],options:{teste?:boolean;horarios?:string[];ultimaResposta?:string;now?:Date;agendaReal?:boolean;tipoCliente?:TipoCliente | undefined;nome?:string;telefone?:string | undefined;emailPendente?:boolean;consultaInicial?:boolean;consultaComAdvogada?:boolean}={}):AnaResult {
  if(options.consultaInicial!==false&&pedidoInformacoesConsultaAna(texto))r=priorizarAgendamentoAna(r,texto);
  let result = { ...r, dados_coletados:{...r.dados_coletados} };
  const folded = texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  // O nome do cliente nunca dispara o filtro ético: "Maria Vitória" não é "chance de vitória"
  // (erro real de 06/11/2026: o nome Vitória forçou transferência no meio do agendamento).
  const nomeLimpo = options.nome?.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
  const foldedSemNome = nomeLimpo ? texto.replace(new RegExp(nomeLimpo,'gi'),' ').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase() : folded;
  // "Preciso falar com uma advogada" no primeiro contato de cliente novo é pedido de consulta, não de atendente (07/12/2026).
  const pessoa = pedidoHumano(texto)&&!options.consultaComAdvogada;
  const humano = pessoa||(r.encaminhar_humano&&r.intencao==='outro'&&!options.consultaComAdvogada&&!/agendar|marcar|consulta/.test(folded));
  const etico = /honorari|ganhar|chance|vitoria|tenho direito|prescri|recorrer|estrategia|desistir|parte contraria|devo assinar/.test(foldedSemNome);
  const urgent = urgenciaAna(texto);
  const prohibited = etico || forbiddenTopics(texto,proibidos).length > 0 || forbiddenTopics(r.mensagem,proibidos).length > 0;
  // Tema delicado pede revisão, não uma tomada humana completa da conversa.
  if(prohibited||r.intencao==='reclamacao')result={...result,acao:'enviar',mensagem:r.intencao==='reclamacao'&&!prohibited?'Sinto muito por isso. Deixei registrado para a equipe olhar com cuidado.':'Entendo. Essa dúvida precisa da avaliação da Dra. Carolina, então vou transferir seu atendimento para a equipe, que te responde por aqui.',encaminhar_humano:true,motivo_aprovacao:'',proximo_passo:prohibited?'Equipe assume a dúvida jurídica; Ana pausada até devolução.':'Equipe assume a reclamação; Ana pausada até devolução.'};
  else if(!humano)result.encaminhar_humano=false;
  if(humano){const now=options.now??new Date();const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',weekday:'short',hour:'numeric',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));const dentro=expedienteAna(now)&&Number(p['hour'])<17;result={...result,acao:'enviar',intencao:'outro',mensagem:`${pedidoHumano(texto)?'Claro! Já passei sua conversa para a equipe.':'Por aqui eu cuido só dos agendamentos, então passei sua conversa para a equipe.'}\n${dentro?'Alguém responsável te responde por aqui ainda hoje.':'Alguém responsável te responde no próximo dia útil, a partir das 8h.'}`,encaminhar_humano:true,motivo_aprovacao:'',proximo_passo:'Equipe assume a conversa; Ana pausada até devolução.'};}
  result.urgente ||= urgent;
  const perigo=/risco.{0,15}vida|suicid|me matar|violencia|ameaca|perigo/.test(folded);
  const testAgenda=options.teste&&r.intencao==='agendamento'&&!prohibited&&!humano&&!bloqueiaAgenda(texto,r.intencao);
  const dadosAgenda = testAgenda && (options.tipoCliente === undefined || !options.nome?.trim()&&!/quais\s+hor[aá]rios|hor[aá]rios\s+(?:livres|dispon[ií]veis)/i.test(texto) || !options.telefone);
  if(testAgenda&&!dadosAgenda){const ag=respostaAgendaTeste(texto,options.horarios??[],options.now,options.agendaReal,options.tipoCliente,/🗓️ (?:Horários livres|Consulta online|Outras opções)/.test(options.ultimaResposta??''));result={...result,acao:'enviar',mensagem:ag.mensagem,encaminhar_humano:false,motivo_aprovacao:'',proximo_passo:options.agendaReal?(ag.selected?'Equipe: confirmar reserva do horário escolhido no Google Calendar.':'Horários livres reais oferecidos pelo Google Calendar.'):'Agenda fictícia de teste; nenhuma reserva real.'};}
  // Carteira (cliente novo ou cadastrado) é classificação interna: sem ela, a equipe confere; nunca se pergunta ao cliente.
  if(dadosAgenda)result={...result,acao:'enviar',mensagem:options.tipoCliente===undefined?'Vou confirmar com a equipe a agenda certa para o seu atendimento. Alguém responsável te responde por aqui.':!options.nome?.trim()?'Qual é seu nome completo?':'Não consegui identificar o contato da conversa para o agendamento. Deixei a situação registrada para a equipe verificar.',encaminhar_humano:options.tipoCliente===undefined||!!options.nome?.trim()&&!options.telefone,motivo_aprovacao:'',proximo_passo:options.tipoCliente===undefined?'Equipe: confirmar a carteira (cliente novo ou cadastrado) antes de oferecer horários; nada foi perguntado ao cliente.':'Coletar carteira, nome e telefone do canal antes de oferecer ou reservar horários.'};
  if(/cpf/i.test(result.mensagem)&&/\?/.test(result.mensagem)){result.mensagem='Para o agendamento não precisamos de CPF. Qual é seu nome completo?';}
  const sensitive = !prohibited&&!humano&&r.intencao!=='reclamacao'&&(['processo'].includes(r.intencao)||r.intencao==='agendamento'&&!testAgenda||/documentos? (?:faltantes|pendentes)/i.test(result.mensagem));
  if (sensitive || validarTextoEnvio(result.mensagem) && result.mensagem.trim()) result = {...result, acao:'rascunho',motivo_aprovacao:r.motivo_aprovacao || 'Revisão da equipe obrigatória; agenda real indisponível.'};
  if(options.emailPendente&&!humano&&!prohibited&&!urgent&&['documento','outro','duvida_geral'].includes(r.intencao)&&!perguntaKey(options.ultimaResposta??'').includes('email'))result={...result,acao:'enviar',mensagem:'Para completar seu cadastro, qual é o seu e-mail? Pode escrevê-lo aqui, sem anexar documento.',motivo_aprovacao:'',intencao:'documento',proximo_passo:'Aguardar e-mail do cliente para cadastro e checklist.'};
  if (mode==='Sugerir' && result.mensagem.trim()) result.acao='rascunho';
  if (mode==='Desligada') result = {...result,acao:'nenhuma',mensagem:''};
  if(!testAgenda&&!humano)result.mensagem=mensagemBreveAna(result.mensagem,options.ultimaResposta);
  // Violência doméstica: a Dra. Carolina atua nesses casos. Acolhimento jurídico com prioridade URGENTE,
  // sem 190 espontâneo e sem encaminhamento genérico; a Anne segue qualificando e a equipe é avisada pela urgência.
  if(violenciaDomesticaAna(texto)&&mode!=='Desligada'){
    result.urgente=true;
    const risco=riscoImediatoAna(texto);
    result.mensagem=limparForaEscopoAna(result.mensagem);
    if(/\b190\b/.test(result.mensagem)||!/hor[aá]rio/i.test(result.mensagem)||risco&&!/local seguro/i.test(result.mensagem))result.mensagem=risco?ACOLHIMENTO_VD_RISCO:ACOLHIMENTO_VD;
    result.encaminhar_humano=false;
    result.proximo_passo=`URGENTE — violência doméstica${risco?' com risco imediato informado':''}: priorizar retorno humano da equipe e da Dra. Carolina. ${result.proximo_passo}`.trim();
    if(mode==='Automática'){result.acao='enviar';result.motivo_aprovacao='';}
  }else if(perigo&&mode!=='Desligada'&&/\b190\b/.test(result.mensagem)){
    // A Anne nunca menciona o 190 espontaneamente, mesmo fora de violência doméstica.
    result.mensagem=result.mensagem.replace(/[^.\n]*\b190\b[^.\n]*\.?/g,'').replace(/\n{3,}/g,'\n\n').trim();
  }
  // Classificação do atendimento é interna: nenhuma variação de "atendimento em andamento ou nova demanda?" sai.
  if(mode!=='Desligada'&&result.mensagem.trim())result.mensagem=semPerguntaTriagemAna(result.mensagem);
  if(mode!=='Desligada'&&result.mensagem.trim()){const limpa=limparForaEscopoAna(result.mensagem);result.mensagem=limpa||'Entendi. Vamos verificar os horários disponíveis para você conversar com a Dra. Carolina.';}
  if(!result.mensagem.trim())result.acao='nenhuma';
  // Nunca exibir CPF completo, inclusive um CPF recém-coletado.
  result.mensagem = result.mensagem.replace(/📅/g,'🗓️').replace(/\b\d{3}\.?\d{3}\.?\d{3}[-.]?\d{2}\b/g, cpf=>`••••••••${cpf.replace(/\D/g,'').slice(-3)}`);
  result.dados_coletados.cpf = '';
  if (result.dados_coletados.cpf && !/^\d{11}$/.test(result.dados_coletados.cpf.replace(/\D/g,''))) result.dados_coletados.cpf='';
  return result;
}
/** Resumo do transbordo exibido no sistema para a Dra. Carolina (não é enviado por WhatsApp). */
export function resumoTransbordoAna(nome:string,telefone:string|undefined,duvida:string) {
  const d=duvida.replace(/\s+/g,' ').trim().slice(0,300);
  return `Resumo para a Dra. Carolina — Nome: ${nome.trim()||'não informado'} · Telefone: ${telefone?.trim()||'não informado'} · Dúvida: ${d||'não informada'}`;
}
