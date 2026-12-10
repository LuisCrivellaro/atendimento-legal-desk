import { gerarHorarios, horarioPermitido, feriadoNacional, ANTECEDENCIA_MINIMA_MS } from './schedule-rules';
import { intervaloLivre } from './calendar-booking';
import type { TipoCliente } from './intake-rules';
import { formatarHorarioCliente } from '../atendimento';

const fold = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// Um formatador só (10/12/2026): criar um por chamada custava ~80 ms por seleção de horários. Mesmo resultado.
const FORMATO_AGENDA=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function partesAgenda(iso:string) {
  return Object.fromEntries(FORMATO_AGENDA.formatToParts(new Date(iso)).map(p=>[p.type,p.value]));
}
const dias = ['domingo','segunda','terca','quarta','quinta','sexta','sabado'];
export function pedidoHumano(texto:string) {
  const t=fold(texto);
  return /pessoa de verdade|(?:falar|conversar|passa\w*|atendimento).{0,65}(?:alguem|pessoa|humano|equipe|advogad|carolina|doutora|\bdra\b|responsavel|atendente)|(?:quero|preciso).{0,20}(?:atendente|responsavel|pessoa de verdade)|(?:pessoa|humano).{0,25}(?:falar|atender)/.test(t);
}
export function bloqueiaAgenda(texto:string,intencao:string) {
  const t=fold(texto).trim();
  return pedidoHumano(texto)||/\bnao\s+(?:quero|desejo|vou|preciso)\s+(?:mais\s+)?(?:agendar|marcar)\b/.test(t)||/^(?:ola|oi|bom dia|boa tarde|boa noite|tudo bem)[!?.,\s]*$/.test(t)||(['reclamacao','processo','documento','novo_caso'].includes(intencao)&&!pedidoOutrasOpcoesAna(texto));
}
/** Normaliza escolhas digitadas às pressas: "As9:30" → "as 9:30", "9.30"/"9 e meia" → "9:30", "9hs" → "9h". */
export function normalizarEscolhaHorario(texto:string) {
  return fold(texto).trim().replace(/\b(\d{1,2})\s*[vjg]\s*(\d{2})\b/g,'$1h$2').replace(/([a-gi-z])(\d)/g,'$1 $2').replace(/\b(\d{1,2})\s*horas?\b/g,'$1h').replace(/\b(as|pode ser|prefiro|quero|fico com)\s+(\d{1,2})(?![\d:h.,\/])\b/g,'$1 $2h').replace(/\b(\d{1,2})\s*(?:h|:)?\s*e\s+meia\b/g,'$1:30').replace(/\b(\d{1,2})[.,](\d{2})\b/g,'$1:$2').replace(/\b(\d{1,2})\s*hs?\b/g,'$1h').replace(/\b(\d{1,2})h\s+(\d{2})\b/g,'$1h$2').replace(/\s+/g,' ');
}
export function escolherHorarioAna(slots:string[],texto:string,now=new Date()) {
  const t=normalizarEscolhaHorario(texto);
  // Oferta oficial: um horário de manhã e um à tarde; "de manhã"/"à tarde" escolhe o respectivo.
  const per=t.match(/^(?:(?:o|a|pode ser|prefiro|quero|fico com|melhor)\s+)*(?:(?:de|da|a|pela|na|o da|o de)\s+)?(manha|tarde)[.!\s]*$/);
  if(per){const m=slots.filter(s=>per[1]==='manha'?Number(partesAgenda(s)['hour'])<12:Number(partesAgenda(s)['hour'])>=12);return m.length===1?m[0]:undefined;}
  // "Hoje"/"amanhã" são datas (30/11/2026: "14h" + "Hoje" não era lido; "hoje às 9h" pegava o 9h de outro dia).
  const hoje=/\bhoje\b/.test(t),amanha=/\bamanha\b/.test(t);
  const dia=dias.findIndex(d=>new RegExp(`\\b${d}(?:-feira)?\\b`).test(t));
  const dm=t.match(/\b(\d{1,2})\/(\d{1,2})\b/),day=t.match(/\bdia\s+(\d{1,2})\b/);
  const comDia=hoje||amanha||dia>=0||!!dm||!!day;
  // Dia + período ("terça de manhã", "amanhã à tarde") escolhe a opção daquele período; não é pedido de outras opções.
  const periodo=/\bmais\s+(?:tarde|cedo)\b/.test(t)?undefined:/\bmanha\b/.test(t)?(/\btarde\b/.test(t)?undefined:'manha' as const):/\btarde\b/.test(t)?'tarde' as const:undefined;
  const outrasExplicitas=/(?:outr[oa]s?.{0,25}(?:horario|opco|dia)|nenhum.{0,20}serve|nao posso nesses|mais tarde|mais cedo)/.test(t)||frustracaoHorariosAna(texto);
  if((comDia&&periodo?outrasExplicitas:pedidoOutrasOpcoesAna(texto))||/\?|\b(?:tem|livre|disponivel)\b/.test(t))return undefined;
  const temHorario=/\b\d{1,2}(?:h\d{0,2}|:\d{2})\b/.test(t)||/\b\d{1,2}\/\d{1,2}\b/.test(t);
  // Recusa ("hoje não dá", "quinta não posso") nunca vira escolha; correção com horário explícito continua valendo.
  if(hoje&&amanha||/\bnao\s+(?:posso|consigo|da|vou|quero|serve|tenho como)\b/.test(t)||/\bnao\b/.test(t)&&comDia&&!temHorario)return undefined;
  // Data/horário explícitos têm prioridade sobre a posição na lista: "Segunda-feira (09/11) às 17h30"
  // é dia da semana + horário, nunca "a segunda opção" (erro real de 05/11/2026: registrou 9h).
  const semFeira=t.replace(/\b(?:segunda|terca|quarta|quinta|sexta)\s*-?\s*feira\b/g,' ');
  let ordem=temHorario||hoje||amanha?null:semFeira.match(/\b(primeir[ao]|segund[ao]|terceir[ao]|ultim[ao])\b/);
  // "Segunda" sem artigo nem "opção", com uma segunda-feira entre as opções, é o dia da semana.
  if(ordem?.[1]==='segunda'&&!/\b(?:a|o)\s+segunda\b|\bsegunda\s+(?:opcao|alternativa)\b/.test(semFeira)&&slots.some(s=>new Date(`${dataAgenda(s)}T12:00:00Z`).getUTCDay()===1))ordem=null;
  if(ordem){const pos=ordem[1]?.startsWith('primeir')?0:ordem[1]?.startsWith('segund')?1:ordem[1]?.startsWith('terceir')?2:slots.length-1;return slots[pos];}
  const numero=t.match(/^(?:(?:a|o|opcao|numero|escolho|quero)(?:\s+(?:a|o|opcao))?\s*)?([1-9])\s*[.!]?$/);
  if(numero)return slots[Number(numero[1])-1];
  const time=t.match(/\b(?:as\s+)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))\b/);
  if(comDia||time) {
    const dataHoje=dataAgenda(now.toISOString()),dataAmanha=dataAgenda(new Date(now.getTime()+86400000).toISOString());
    const matches=slots.filter(s=>{const p=partesAgenda(s),h=Number(p['hour']);return (dia<0||new Date(`${dataAgenda(s)}T12:00:00Z`).getUTCDay()===dia)&&(!dm||Number(p['day'])===Number(dm[1])&&Number(p['month'])===Number(dm[2]))&&(!day||Number(p['day'])===Number(day[1]))&&(!time||h===Number(time[1])&&Number(p['minute'])===Number(time[2]??time[3]??0))&&(!hoje||dataAgenda(s)===dataHoje)&&(!amanha||dataAgenda(s)===dataAmanha)&&(!periodo||(periodo==='manha'?h<12:h>=12));});
    return matches.length===1?matches[0]:undefined;
  }
  return undefined;
}
export function dataAgenda(iso:string) {const p=partesAgenda(iso);return `${p['year']}-${p['month']}-${p['day']}`;}
export const hora=(iso:string)=>{const p=partesAgenda(iso);return `${Number(p['hour'])}h${p['minute']==='00'?'':p['minute']}`;};
export function linhaHorarioAna(iso:string,now=new Date()) {
  const p=partesAgenda(iso), data=dataAgenda(iso);
  const today=dataAgenda(now.toISOString());
  const tomorrow=dataAgenda(new Date(now.getTime()+86400000).toISOString());
  const day=new Date(`${data}T12:00:00Z`).getUTCDay();
  const short=['dom','seg','ter','qua','qui','sex','sáb'][day]??'';
  const date=`${p['day']}/${p['month']}`;
  const label=data===today?`Hoje (${short}, ${date})`:data===tomorrow?`Amanhã (${short}, ${date})`:`${short.charAt(0).toUpperCase()+short.slice(1)}, ${date}`;
  return `${label} · ${hora(iso)} às ${hora(new Date(Date.parse(iso)+30*60000).toISOString())}`;
}
/** "Segunda-feira, 09/11, às 14h" — formato do fluxo oficial de primeiro contato (Dra. Carolina, 03/11/2026). */
export function opcaoHorarioAna(iso:string) {
  const p=partesAgenda(iso),dia=new Date(`${dataAgenda(iso)}T12:00:00Z`).getUTCDay();
  const nome=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'][dia]??'';
  return `${nome}, ${p['day']}/${p['month']}, às ${hora(iso)}`;
}
/**
 * Regra dos 2 horários (Dra. Carolina, 04/11/2026): o mais próximo da manhã e o mais próximo da tarde,
 * cada um o mais próximo disponível. Sem um dos períodos (ex.: sexta de cadastrados, só tarde), os 2 primeiros.
 */
export function parManhaTardeAna(slots:string[]) {
  const ord=[...slots].sort((a,b)=>Date.parse(a)-Date.parse(b));
  const h=(s:string)=>Number(partesAgenda(s)['hour']);
  const dia=(s:string)=>dataAgenda(s);
  const manha=(s:string)=>h(s)<12,tarde=(s:string)=>h(s)>=13;
  // Sem manhã (ex.: sexta de cadastrados, só tarde): os 2 primeiros.
  if(!ord.some(manha))return ord.slice(0,2);
  const primeiro=ord[0];
  if(!primeiro)return [];
  const d1=ord.filter(s=>dia(s)===dia(primeiro));
  // Espaçamento amigo: manhã mais próxima + tarde mais para o final do dia.
  const m1=d1.find(manha),t1=[...d1].reverse().find(tarde);
  if(m1&&t1)return [m1,t1];
  // Dois dias: o horário restante do 1º dia + 1 do 2º dia, do outro período ("hoje às 14h ou amanhã às 10h"). Sempre 2
  // opções (pedido da equipe, 07/12/2026); de 04/11 até então eram 3 (o restante do 1º dia + manhã e fim de tarde do 2º).
  const d2=ord.filter(s=>dia(s)!==dia(primeiro));
  const outroDia=d2[0]?dia(d2[0]):undefined;
  const seg=d2.filter(s=>dia(s)===outroDia);
  const m2=seg.find(manha),t2=[...seg].reverse().find(tarde);
  const segundo=manha(primeiro)?t2??m2:m2??t2;
  return segundo?[primeiro,segundo]:ord.slice(0,2);
}
/** Primeira linha da lista quando o cliente pergunta por horário mais próximo (a agenda foi relida neste turno). */
export const TEXTO_HORARIOS_MAIS_PROXIMOS_ANA='Estes são os horários livres mais próximos na agenda:';
/** Uma única lista numerada; nunca duplica os horários em marcadores. */
export function listaHorariosAna(slots:string[],_now=new Date(),_repetida=false) {
  if(!slots.length)return 'Não encontrei novas opções livres nos próximos 15 dias úteis. Quer que a equipe entre em contato com você?';
  const linhas=slots.map(opcaoHorarioAna);
  return `Tenho estes horários livres na agenda:\n${linhas.map((l,i)=>`${i+1}. ${l}`).join('\n')}\nPara escolher um horário, responda com o número da opção desejada.`;
}
export function frustracaoHorariosAna(texto:string){return /(?:mesmos?\s+horarios?|de novo esses|esses.{0,15}nao servem|nao.{0,15}servem esses)/.test(fold(texto));}
/**
 * Recusa das opções oferecidas ("Nenhum desses horários funciona", "esses não dão", "não consigo nesses", "quero outro
 * dia"). Antes só "nenhum serve" era lido (08/12/2026: "Nenhum desses horários funciona" recebia a mesma lista).
 */
export function recusaOpcoesAna(texto:string){return frustracaoHorariosAna(texto)||/(?:outr[oa]s?.{0,25}(?:horario|opco|dia)|nenhum.{0,25}(?:serve|funciona|da\b|consigo|posso|encaixa|bate|fica bom|e bom|ajuda)|nao (?:posso|consigo|da|vou conseguir)\s+(?:em\s+)?(?:nesses|nesse|esses|nenhum|nenhuma|neste|nestes|nessas|nessa)|(?:esses|estes|os dois|as duas)\s+(?:horarios?\s+|opcoes\s+|dias?\s+)?(?:nao|n)\s+(?:servem|serve|funcionam|funciona|dao|da|consigo|posso|fica|ficam)|nao (?:tenho|terei) (?:como|disponibilidade) (?:nesses|nesse|em nenhum))/.test(fold(texto));}
/** Pedido de outras opções: recusa, período ("à tarde", "mais tarde") ou horário mais próximo (que relê a agenda). */
export function pedidoOutrasOpcoesAna(texto:string){return recusaOpcoesAna(texto)||/(?:mais tarde|mais cedo|\b(?:a|de|pela)\s+(?:tarde|manha)\b)/.test(fold(texto))||pedidoHorarioMaisProximoAna(texto);}
// "amanhã" não é "manhã" e "boa tarde" não é "à tarde" (10/12/2026): antes os dois viravam preferência de período.
const PERIODO_MANHA=/(?<![a-z])manha\b|\bmais cedo\b/;
const PERIODO_TARDE=/(?<!\bboa )\btarde\b|\bmais tarde\b/;
export function temPreferenciaAna(texto:string){const t=fold(texto);return PERIODO_MANHA.test(t)||PERIODO_TARDE.test(t)||/\bdia\s+\d|\d{1,2}\/\d{1,2}/.test(t)||dias.some(d=>new RegExp(`\\b${d}(?:-feira)?\\b`).test(fold(texto)));}
/** Horizonte comum à leitura da agenda e à geração (em dias corridos); datas locais, sem confundir feriados com dias úteis. */
export function horizonteAgendaAna(now=new Date(),diasUteis=15) {
  const today=dataAgenda(now.toISOString()),day=new Date(`${today}T12:00:00Z`);
  let uteis=0;
  while(uteis<diasUteis){day.setUTCDate(day.getUTCDate()+1);const data=day.toISOString().slice(0,10);if(day.getUTCDay()>0&&day.getUTCDay()<6&&!feriadoNacional(data))uteis++;}
  return Math.round((day.getTime()-new Date(`${today}T12:00:00Z`).getTime())/86400000)+1;
}
/**
 * Janelas da oferta em dias úteis (07/12/2026): a Anne procura nos próximos 15; sem nenhum horário livre, amplia para 30
 * e depois 45 antes de passar o atendimento à equipe. A leitura da agenda cobre a maior delas.
 */
export const JANELAS_OFERTA_UTEIS=[15,30,45] as const;
export function janelaLeituraAgendaAna(now=new Date()) {
  return horizonteAgendaAna(now,JANELAS_OFERTA_UTEIS[JANELAS_OFERTA_UTEIS.length-1]);
}
export function limitarNomeAna(texto:string,nome:string,recentes:string[]) {
  const primeiro=nome.trim().split(/\s+/)[0];
  if(!primeiro)return texto;
  const escaped=primeiro.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),pattern=new RegExp(`\\b${escaped}\\b`,'i');
  if(!recentes.slice(-2).some(t=>pattern.test(t)))return texto;
  return texto.replace(new RegExp(`(?:,\\s*)?\\b${nome.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b(?:,\\s*)?`,'gi'),' ').replace(new RegExp(`(?:,\\s*)?\\b${escaped}\\b(?:,\\s*)?`,'gi'),' ').replace(/ +([!?.,])/g,'$1').replace(/ {2,}/g,' ').trim();
}
export function pedidoHorarioEspecifico(texto:string,now=new Date()) {
  const t=fold(texto);
  const time=t.match(/\b(?:as\s+)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))\b/);
  if(!time)return undefined;
  const h=Number(time[1]),min=Number(time[2]??time[3]??0);
  if(h>23||min>59)return undefined;
  let date=dataAgenda(now.toISOString());
  const dm=t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/),day=t.match(/\bdia\s+(\d{1,2})\b/);
  // Sem ano (ou sem mês, "dia 2"): data que já passou é a próxima ocorrência. Antes, "dia 2" pedido em 30/11 virava
  // 02/11 (passado) e "05/01" pedido em dezembro virava janeiro deste ano; o cliente ouvia "não está disponível".
  const hoje=date,fmt=(y:number|string,m:number|string,d:number|string)=>`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  if(dm){const p=partesAgenda(now.toISOString());const y=Number(dm[3]??p['year']);date=fmt(y,dm[2]!,dm[1]!);if(!dm[3]&&date<hoje)date=fmt(y+1,dm[2]!,dm[1]!);}
  else if(day){const p=partesAgenda(now.toISOString());let y=Number(p['year']),mo=Number(p['month']);date=fmt(y,mo,day[1]!);if(date<hoje){mo++;if(mo>12){mo=1;y++;}date=fmt(y,mo,day[1]!);}}
  else if(t.includes('amanha'))date=dataAgenda(new Date(now.getTime()+86400000).toISOString());
  else if(!t.includes('hoje')){
    const weekday=dias.findIndex(d=>new RegExp(`\\b${d}(?:-feira)?\\b`).test(t));
    if(weekday<0)return undefined;
    const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+(weekday-d.getUTCDay()+7)%7);date=d.toISOString().slice(0,10);
  }
  const iso=`${date}T${String(h).padStart(2,'0')}:${String(min).padStart(2,'0')}:00-03:00`;
  const parsed=new Date(iso);
  if(!Number.isFinite(parsed.getTime())||dataAgenda(parsed.toISOString())!==date)return undefined;
  return parsed.toISOString();
}
export function horarioEspecificoLivre(iso:string,busy:{start:string;end:string}[],tipo:TipoCliente,now=new Date()) {
  return Date.parse(iso)>=now.getTime()+ANTECEDENCIA_MINIMA_MS&&Date.parse(iso)<now.getTime()+horizonteAgendaAna(now)*86400000&&horarioPermitido(iso,tipo)&&intervaloLivre(busy,iso,new Date(Date.parse(iso)+30*60000).toISOString());
}
/**
 * Pedido de horário mais próximo (10/12/2026, pedido da Dra. Carolina: "Caso o cliente pergunte se existem horários
 * mais próximos, consultar novamente a agenda antes de responder"): "tem algo mais próximo?", "mais cedo?", "nada
 * antes?", "antes de segunda?", "tem hoje?", "essa semana?", "só tem segunda?", "o quanto antes". O servidor relê a
 * agenda e oferece os primeiros horários livres, sem tirar os já oferecidos. Com horário citado ("tem hoje às 16h?") é
 * pedido de horário específico, lido por `pedidoHorarioEspecifico`. "Mais pra frente" é o contrário e não entra.
 */
export function pedidoHorarioMaisProximoAna(texto:string) {
  const t=fold(texto).replace(/[!?.,;]+/g,' ').replace(/\b(?:bom dia|boa tarde|boa noite)\b/g,' ').replace(/\s+/g,' ').trim();
  if(!t||pedidoHorarioEspecifico(texto))return false;
  // Fora de assunto de agenda ("preciso resolver o mais rápido possível", "tem como enviar o documento hoje?") não é
  // pedido de horário: só mensagem curta ou com palavra de agenda.
  const deAgenda=/\b(?:horarios?|vagas?|consultas?|agenda|atendimento|atender|reuniao|disponive(?:l|is)|disponibilidade|livres?|marcar|agendar|encaix\w*|datas?|dias?|opcao|opcoes)\b/.test(t)||t.split(' ').length<=5;
  if(/\bmais (?:proxim[oa]s?|pert[oa]s?|cedo)\b|\bmais (?:pra|para) perto\b/.test(t))return true;
  if(deAgenda&&/\bmais (?:rapido|breve)\b|\bquanto antes\b/.test(t))return true;
  if(/\b(?:nada|algo|alguma coisa|algum horario|algum dia|alguma vaga|alguma data|nenhum horario|nenhuma vaga|horario|vaga|opcao|data)s? (?:mais )?antes\b/.test(t))return true;
  if(/\bantes (?:diss[oa]|dess[ea]|dest[ea]|d[eao] (?:segunda|terca|quarta|quinta|sexta)|do dia \d)/.test(t))return true;
  if(/\b(?:primeir[oa]|proxim[oa]) (?:horario|data|vaga|dia)s? (?:livre|disponivel|vag[oa]|que (?:tem|tiver|houver))/.test(t))return true;
  if(/\bso (?:tem|teria|ha|tinha|sobrou|existe)\b.{0,25}\b(?:segunda|terca|quarta|quinta|sexta|semana que vem|proxima semana|dia \d)/.test(t))return true;
  // "Tem hoje?", "hoje tem?", "consegue ainda hoje?", "tem essa semana?"; sem negação ("hoje não posso" é recusa).
  const verbo='(?:tem|teria|tera|existe|ha|haveria|consegue|conseguiria|rola|sobrou|sobra|abriu)',quando='(?:ainda hoje|hoje|ess[ae] semana|est[ae] semana|ness[ae] semana|nest[ae] semana)';
  return deAgenda&&!/\bnao\b/.test(t)&&(new RegExp(`\\b${verbo}\\b.{0,40}\\b${quando}\\b`).test(t)||new RegExp(`\\b${quando}\\b.{0,15}\\b${verbo}\\b`).test(t));
}
/** Recusa que fala do dia ("quero outro dia", "outra data", "esses dias não dão"): os dias já oferecidos saem da oferta. */
export function pedidoOutroDiaAna(texto:string) {
  return /\boutr[oa]s? (?:dia|data)s?\b|\bdias? diferentes?\b|\bdata diferente\b|\b(?:nenhum|nenhuma) (?:desses|destes|dessas|destas) (?:dias|datas)\b|\b(?:esses|estes|essas|estas) (?:dias|datas) (?:nao|n)\b/.test(fold(texto).replace(/\s+/g,' '));
}
/**
 * Trava da ordem (10/12/2026): a oferta nunca pula dia. O 1º horário oferecido é o primeiro livre e os dias oferecidos
 * são os primeiros dias com horário livre, em ordem (hoje, amanhã, próximo dia com horário...). Dentro do dia vale a
 * regra dos 2 horários (`parManhaTardeAna`). `disponiveis`: os horários aptos depois dos filtros do pedido.
 */
export function ofertaSemPularDiaAna(oferta:string[],disponiveis:string[]) {
  const ord=[...disponiveis].sort((a,b)=>Date.parse(a)-Date.parse(b));
  if(!oferta.length)return !ord.length;
  if(!oferta.every(s=>ord.some(d=>Date.parse(d)===Date.parse(s))))return false;
  if(Math.min(...oferta.map(s=>Date.parse(s)))!==Date.parse(ord[0]!))return false;
  const diasOferta=[...new Set(oferta.map(dataAgenda))].sort();
  // Primeiros dias com horário livre, em ordem; basta ler até um dia além dos dias da oferta.
  const diasLivres:string[]=[];
  for(const s of ord){if(diasLivres.length>diasOferta.length)break;const d=dataAgenda(s);if(diasLivres[diasLivres.length-1]!==d)diasLivres.push(d);}
  return diasOferta.every((d,i)=>d===diasLivres[i]);
}
/**
 * Opções da Anne, sempre da mais próxima para a mais distante (10/12/2026). A lista começa no restante de hoje (a partir
 * de agora + `ANTECEDENCIA_MINIMA_MS`, horário de Brasília) e segue dia a dia, sexta incluída para cliente novo. Filtros
 * só do que o cliente pediu (período, dia da semana, dia do mês). `evitarRepeticao` (recusa ou pedido de outras opções)
 * tira só os horários já oferecidos; os dias deles só saem quando o cliente pede outro dia (`pedidoOutroDiaAna`). Antes,
 * qualquer oferta depois da primeira tirava todos os dias já oferecidos e a Anne pulava hoje, amanhã e a sexta livres.
 * Pedido de horário mais próximo nunca tira nada nem lê "mais cedo" como manhã.
 */
export function selecionarOpcoesAna(busy:{start:string;end:string}[],now:Date,tipo:TipoCliente,texto='',anteriores:string[]=[],evitarRepeticao=false,diasUteis=15) {
  // `gerarHorarios` começa no dia seguinte ao que recebe: a véspera faz a lista começar hoje.
  const horizonte=horizonteAgendaAna(now,diasUteis);
  const all=gerarHorarios(busy,new Date(now.getTime()-86400000),tipo,5000,horizonte+1).filter(s=>Date.parse(s)>=now.getTime()+ANTECEDENCIA_MINIMA_MS&&Date.parse(s)<=now.getTime()+horizonte*86400000).sort((a,b)=>Date.parse(a)-Date.parse(b));
  const proximo=pedidoHorarioMaisProximoAna(texto);
  const evitar=evitarRepeticao&&!proximo;
  const t=fold(texto),tPeriodo=proximo?t.replace(/\bmais cedo\b/g,' '):t;
  const periodo=PERIODO_TARDE.test(tPeriodo)?'tarde':PERIODO_MANHA.test(tPeriodo)?'manha':undefined;
  const weekday=dias.findIndex(d=>new RegExp(`\\b${d}(?:-feira)?\\b`).test(t));
  // "Antes de segunda" e "só tem segunda?" pedem algo antes desse dia, não esse dia.
  const filtraDiaSemana=weekday>=0&&!proximo;
  const day=t.match(/\bdia\s+(\d{1,2})\b/),dm=t.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  const ofertados=new Set(anteriores.map(a=>Date.parse(a)));
  const pedidos=all.filter(s=>(!evitar||!ofertados.has(Date.parse(s)))&&(!periodo||(periodo==='tarde'?Number(partesAgenda(s)['hour'])>=13:Number(partesAgenda(s)['hour'])<12))&&(!filtraDiaSemana||new Date(`${dataAgenda(s)}T12:00:00Z`).getUTCDay()===weekday)&&(proximo||!day||Number(partesAgenda(s)['day'])===Number(day[1]))&&(proximo||!dm||Number(partesAgenda(s)['day'])===Number(dm[1])&&Number(partesAgenda(s)['month'])===Number(dm[2])));
  const semPeriodo=!!periodo&&!pedidos.length;
  // "Outro dia": tira os dias já oferecidos; sem horário em outro dia, ficam os horários ainda não oferecidos.
  const diasOferecidos=new Set(anteriores.map(dataAgenda));
  const outroDia=evitar&&pedidoOutroDiaAna(texto)?pedidos.filter(s=>!diasOferecidos.has(dataAgenda(s))):[];
  const disponiveis=outroDia.length?outroDia:pedidos;
  // Regra dos 2 horários (1 manhã + 1 tarde, ou o restante do 1º dia + 1 do dia seguinte), conferida pela trava da ordem.
  const par=parManhaTardeAna(disponiveis);
  return {slots:ofertaSemPularDiaAna(par,disponiveis)?par:disponiveis.slice(0,2),semPeriodo};
}
/**
 * Mesma seleção, ampliando a janela (15, 30 e 45 dias úteis) até achar as 2 opções que a Anne sempre oferece
 * (pedido da equipe, 07/12/2026). Os ocupados precisam cobrir a maior janela (`janelaLeituraAgendaAna`).
 * `diasUteis` diz em qual janela a oferta foi encontrada. Só um horário livre em 45 dias úteis: esse um.
 */
export function selecionarOpcoesAmpliadasAna(busy:{start:string;end:string}[],now:Date,tipo:TipoCliente,texto='',anteriores:string[]=[],evitarRepeticao=false) {
  let melhor={slots:[] as string[],semPeriodo:false,diasUteis:JANELAS_OFERTA_UTEIS[0] as number};
  for(const diasUteis of JANELAS_OFERTA_UTEIS){
    const r={...selecionarOpcoesAna(busy,now,tipo,texto,anteriores,evitarRepeticao,diasUteis),diasUteis};
    if(r.slots.length>=2)return r;
    if(r.slots.length>melhor.slots.length||!melhor.slots.length)melhor=r;
  }
  return melhor;
}

/**
 * Formato oficial da confirmação de consulta, determinado pela Dra. Carolina:
 * a linha do horário e a linha do link da reunião, separadas por uma linha em branco.
 * O link só sai quando a agenda devolveu um endereço Meet real; nunca é inventado.
 */
export function mensagemConfirmacaoAna(inicio:string,meetUrl?:string,nome?:string) {
  const link=meetUrl&&/^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(meetUrl)?meetUrl:undefined;
  const d=new Date(inicio);
  const p=Object.fromEntries(new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value])) as {day:string;month:string;year:string;hour:string;minute:string};
  const horario=p.minute==='00'?`${Number(p.hour)}h`:`${Number(p.hour)}h${p.minute}`;
  const primeiro=(nome??'').trim().split(/\s+/)[0]??'';
  const ola=primeiro?`Olá, ${primeiro.charAt(0).toUpperCase()}${primeiro.slice(1).toLowerCase()}!`:'Olá!';
  return `${ola} 😊 Sua consulta inicial com a Dra. Carolina está agendada!\n\n📅 Data: ${p.day}/${p.month}/${p.year}\n🕒 Horário: ${horario}${link?`\n🔗 Link: ${link}`:''}\n\nPedimos que entre alguns minutos antes. Até lá!`;
}
