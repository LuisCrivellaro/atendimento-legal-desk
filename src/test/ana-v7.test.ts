import { describe,expect,it } from 'vitest';
import { bloqueiaAgenda,escolherHorarioAna,horarioEspecificoLivre,pedidoHorarioEspecifico,selecionarOpcoesAna } from '@/lib/atendimento/ana-scheduling';
import { aplicarRegrasAna,priorizarAgendamentoAna,type AnaResult } from '@/lib/atendimento/ana-rules';
const now=new Date('2026-10-28T15:00:00Z');
const slots=['2026-10-28T17:00:00.000Z','2026-10-29T12:00:00.000Z','2026-11-03T13:00:00.000Z'];
const raw:AnaResult={acao:'enviar',mensagem:'Vou consultar a agenda.',intencao:'agendamento',motivo_aprovacao:'',urgente:false,encaminhar_humano:false,dados_coletados:{nome:'',cpf:'',assunto:'',email:''},proximo_passo:''};
const options={now,teste:true,agendaReal:true,tipoCliente:'novo' as const,nome:'Maria',telefone:'5511999600306',horarios:slots};
describe('regras Ana v7',()=>{
  it('cumprimento não entra em agendamento mesmo durante coleta',()=>{const r=priorizarAgendamentoAna(raw,'Olá',true);expect(r.intencao).toBe('duvida_geral');expect(bloqueiaAgenda('Olá',r.intencao)).toBe(true);});
  it('recusa impede agenda mesmo com classificação incorreta',()=>expect(priorizarAgendamentoAna(raw,'Mas eu não quero agendar.',true).intencao).toBe('duvida_geral'));
  it('pedido de pessoa pausa e não mantém intenção de agenda',()=>{const r=aplicarRegrasAna(raw,'Automática','Poderia me passar para eu falar com alguém por favor',[],options);expect(r.encaminhar_humano).toBe(true);expect(r.intencao).toBe('outro');});
  it.each(['falar com a doutora','falar com a Dra.','quero um atendente','pessoa de verdade','me passa para alguém'])('reconhece pedido humano %s',texto=>expect(aplicarRegrasAna(raw,'Automática',texto,[],options).encaminhar_humano).toBe(true));
  it('respeita encaminhamento humano classificado pela Ana',()=>expect(aplicarRegrasAna({...raw,intencao:'outro',encaminhar_humano:true},'Automática','Preciso tratar isso pessoalmente',[],options).encaminhar_humano).toBe(true));
  it.each(['1','a 2','opção 3'])('escolha %s usa posição da lista',texto=>expect(escolherHorarioAna(slots,texto)).toBe(slots[Number(texto.match(/\d/)?.[0])-1]));
  it('dia inequívoco seleciona apenas uma opção',()=>{expect(escolherHorarioAna(slots,'quinta')).toBe(slots[1]);expect(escolherHorarioAna([slots[1]??'', '2026-10-29T13:00:00Z'],'quinta')).toBeUndefined();});
  it('amanhã às 16h consulta o intervalo exato',()=>{const iso=pedidoHorarioEspecifico('tem amanhã às 16h?',now);expect(iso).toBe('2026-10-29T19:00:00.000Z');expect(horarioEspecificoLivre(iso??'',[], 'novo',now)).toBe(true);expect(horarioEspecificoLivre(iso??'',[{start:'2026-10-29T19:15:00Z',end:'2026-10-29T19:45:00Z'}],'novo',now)).toBe(false);});
  // Sexta é dia de cliente novo desde 10/12/2026; sábado nunca, e cadastrado continua só na sexta.
  it('dia fora da carteira nunca fica disponível',()=>{expect(horarioEspecificoLivre('2026-10-31T13:00:00Z',[],'novo',now)).toBe(false);expect(horarioEspecificoLivre('2026-10-29T19:00:00Z',[],'cadastrado',now)).toBe(false);expect(horarioEspecificoLivre('2026-10-30T19:00:00Z',[],'novo',now)).toBe(true);});
  it('tarde mostra opções diferentes a partir das 13h',()=>{const r=selecionarOpcoesAna([],now,'novo','e à tarde?',slots,true);expect(r.slots).toHaveLength(2);expect(r.slots.every(s=>!slots.includes(s)&&new Date(s).getUTCHours()>=16)).toBe(true);});
  it('primeira oferta usa os próximos horários e exclui feriado 02/11',()=>{const r=selecionarOpcoesAna([],now,'novo');expect(r.slots).toHaveLength(2);expect(new Date(r.slots[1]!).toISOString()).toBe('2026-10-29T12:00:00.000Z');expect(r.slots.some(s=>s.startsWith('2026-11-02'))).toBe(false);});
  it('sem disponibilidade nunca retorna horários inventados',()=>expect(selecionarOpcoesAna([{start:'2026-10-28T00:00:00Z',end:'2026-11-20T00:00:00Z'}],now,'novo').slots).toEqual([]));
});