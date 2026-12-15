import { describe, it, expect } from 'vitest';
import { classificarEntrada, detectarOrigem, etiquetaConversa, identificarTipoCliente, telefoneAgenda, telefoneCanalAgenda } from '@/lib/atendimento/intake-rules';
import { gerarHorarios, horarioPermitido, DURACAO_REUNIAO } from '@/lib/atendimento/schedule-rules';
import { aplicarRegrasAna, type AnaResult } from '@/lib/atendimento/ana-rules';
import { perguntaTriagemAna } from '@/lib/atendimento/ana-demanda';
import { escolherReservaAna } from '@/lib/atendimento/calendar-booking';
import { conversas } from '@/test/dados-ficticios';
const base=conversas[0];
if(!base)throw new Error('Fixture missing');
const ac='Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.';
const rt='Olá Dra. Carolina! Gostaria de mais informações.';
describe('origem da landing page',()=>{
 it('AC identifica exclusivamente a mensagem cível fornecida',()=>{expect(detectarOrigem(ac)).toBe('AC');expect(detectarOrigem('Gostaria de mais informações sobre meu caso')).toBeUndefined();});
 it('RT identifica a mensagem trabalhista fornecida',()=>expect(detectarOrigem(rt)).toBe('RT'));
 it('classifica a entrada e mantém ajuste manual inclusive sem etiqueta',()=>{const c={...base,etiquetaAcao:undefined,mensagens:[{id:'1',de:'cliente' as const,texto:ac,hora:''}]};expect(classificarEntrada(c).etiquetaAcao).toBe('AC');expect(etiquetaConversa({...c,etiquetaAcao:'RT'})).toBe('RT');expect(etiquetaConversa({...c,etiquetaAcao:'sem'})).toBe('sem');});
 it('não herda a origem de mensagens fictícias do caso Telegram',()=>expect(etiquetaConversa({...base,mensagens:[{id:'1',de:'cliente',texto:ac,hora:''},{id:'2',de:'cliente',texto:'Olá',hora:'',canal:'telegram'}]})).toBe('sem'));
 it('autodeclaração diferencia carteiras sem usar cadastro fictício',()=>{expect(identificarTipoCliente('Já sou cliente do escritório')).toBe('cadastrado');expect(identificarTipoCliente('Não sou cliente')).toBe('novo');expect(identificarTipoCliente(ac)).toBe('novo');expect(identificarTipoCliente('Olá')).toBeUndefined();});
 it('telefone não é inferido do chat_id nem de horário escolhido',()=>{expect(telefoneAgenda('839854097')).toBeUndefined();expect(telefoneAgenda('23/10 às 14h')).toBeUndefined();expect(telefoneAgenda('(11) 98765-4321')).toBe('11987654321');});
 it('agenda usa o telefone fornecido pelo remetente WhatsApp sem coleta na mensagem',()=>expect(telefoneCanalAgenda('5511999600306','ultramsg:5511999600306:mensagem-1')).toBe('5511999600306'));
 it('telefone de outro contato ou canal nunca identifica o remetente desta consulta',()=>{expect(telefoneCanalAgenda('5511999600306','ultramsg:5511987654321:mensagem-1')).toBeUndefined();expect(telefoneCanalAgenda('5511999600306','telegram:5511999600306:mensagem-1')).toBeUndefined();});
});
describe('agenda por carteira',()=>{
 it('todas as reuniões duram 30 min',()=>expect(DURACAO_REUNIAO).toBe(30));
 // Sexta para cliente novo desde 10/12/2026 (pedido da Dra. Carolina); de 03/11 até então, segunda a quinta.
 // Inícios às 11h00, 11h30 e das 13h30 às 17h30 desde 15/12/2026; antes, das 9h às 17h30 com pausa das 12h30 às 13h30.
 it('novos de segunda a sexta às 11:00, 11:30 e das 13:30 às 17:30',()=>{for(const date of ['2026-10-23','2026-10-26','2026-10-27','2026-10-28','2026-10-29'])expect(horarioPermitido(`${date}T17:00:00-03:00`,'novo')).toBe(true);expect(horarioPermitido('2026-10-23T11:00:00-03:00','novo')).toBe(true);for(const date of ['2026-10-24','2026-10-25'])expect(horarioPermitido(`${date}T14:00:00-03:00`,'novo')).toBe(false);for(const t of ['11:00','11:30','13:30','17:30'])expect(horarioPermitido(`2026-10-26T${t}:00-03:00`,'novo'),t).toBe(true);for(const t of ['08:30','09:00','09:30','10:00','10:30','11:15','12:00','12:30','13:00','18:00'])expect(horarioPermitido(`2026-10-26T${t}:00-03:00`,'novo'),t).toBe(false);});
 it('o dia inteiro do cliente novo, de meia em meia hora: só os inícios da regra, na conferência e na lista de horários',()=>{
  const permitidos=['11:00','11:30','13:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00','17:30'];
  const dia=Array.from({length:48},(_,i)=>`${String(Math.floor(i/2)).padStart(2,'0')}:${i%2?'30':'00'}`);
  expect(dia.filter(t=>horarioPermitido(`2026-10-26T${t}:00-03:00`,'novo'))).toEqual(permitidos);
  expect(gerarHorarios([],new Date('2026-10-25T15:00:00Z'),'novo',permitidos.length)).toEqual(permitidos.map(t=>new Date(`2026-10-26T${t}:00-03:00`).toISOString()));
 });
 it('cadastrados sexta 13:30–17:30, último início 17:30',()=>{expect(horarioPermitido('2026-10-23T13:30:00-03:00','cadastrado')).toBe(true);expect(horarioPermitido('2026-10-23T17:00:00-03:00','cadastrado')).toBe(true);expect(horarioPermitido('2026-10-23T17:30:00-03:00','cadastrado')).toBe(true);for(const time of ['13:00','18:00','14:20'])expect(horarioPermitido(`2026-10-23T${time}:00-03:00`,'cadastrado')).toBe(false);for(const date of ['2026-10-26','2026-10-27','2026-10-28','2026-10-29','2026-10-24','2026-10-25'])expect(horarioPermitido(`${date}T14:00:00-03:00`,'cadastrado')).toBe(false);});
 it('feriados nacionais e bloqueios extras não podem ser oferecidos nem reservados',()=>{expect(horarioPermitido('2026-11-02T11:00:00-03:00','novo')).toBe(false);expect(horarioPermitido('2027-01-01T14:00:00-03:00','cadastrado')).toBe(false);expect(horarioPermitido('2026-10-26T11:00:00-03:00','novo',['2026-10-26'])).toBe(false);expect(gerarHorarios([],new Date('2026-10-30T21:00:00Z'),'novo')[0]).toBe('2026-11-03T14:00:00.000Z');});
 it('candidatos livres usam intervalos de 30 min e excluem ocupado',()=>{const slots=gerarHorarios([{start:'2026-10-23T16:30:00Z',end:'2026-10-23T17:00:00Z'}],new Date('2026-10-22T20:00:00Z'),'cadastrado');expect(slots).toEqual(['2026-10-23T17:00:00.000Z','2026-10-23T17:30:00.000Z','2026-10-23T18:00:00.000Z']);});
 it('oferta antiga fora da carteira não permite reserva',()=>expect(escolherReservaAna({texto:'23/10 às 11h',horarios:['2026-10-23T14:00:00Z'],real:true,teste:true,modo:'Automática',bloqueado:false,tipoCliente:'cadastrado',now:new Date('2026-10-22')})).toBeUndefined());
});
describe('coleta antes de agendar',()=>{
 const r:AnaResult={acao:'enviar',mensagem:'Informe seu CPF?',motivo_aprovacao:'',intencao:'agendamento',urgente:false,encaminhar_humano:false,dados_coletados:{nome:'',cpf:'12345678901',assunto:'',email:''},proximo_passo:''};
 // 26/11/2026: sem carteira, a equipe confere; o cliente nunca é perguntado se é o primeiro contato ou se já é cliente.
 it('não coleta CPF no agendamento e não oferece sem carteira nome telefone',()=>{const result=aplicarRegrasAna(r,'Automática','Quero marcar',[],{teste:true});expect(result.dados_coletados.cpf).toBe('');expect(result.proximo_passo).toContain('confirmar a carteira');expect(result.encaminhar_humano).toBe(true);expect(perguntaTriagemAna(result.mensagem)).toBe(false);expect(result.mensagem).not.toMatch(/hor[aá]rios? livres|🗓️/);});
 it('sem telefone ainda não oferece horários',()=>expect(aplicarRegrasAna(r,'Automática','Quero marcar',[],{teste:true,tipoCliente:'novo',nome:'Maria'}).proximo_passo).toContain('Coletar carteira'));
});