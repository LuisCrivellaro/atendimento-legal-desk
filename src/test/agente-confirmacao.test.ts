import { describe, expect, it } from 'vitest';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import {
  ETAPAS_AGENTE, estadoAgente, etapaDevida, horaAgente, lerRespostaAgente, linkPerdido, marcadaEm, opcaoAgente, ordensDoDia, preencherAgente, registrarEcoAgente,
  remarcacaoPorSilencio, secaoDaLista, textoEtapaAgente, textoGrupoAgente, textoListaAgente, textoRemarcacaoAgente, textoRemarcadaAgente, versaoAgente, type EstadoAgenteConfirmacao,
} from '@/lib/atendimento/agente-confirmacao';
import { agenteConfirmacaoAtivo, lerConfigAgenteConfirmacao } from '@/lib/atendimento/agente-confirmacao-config';
import { TEXTOS_AGENTE } from '@/lib/atendimento/agente-confirmacao-textos';

// Dados fictícios. 16/12/2026 é quarta-feira; São Paulo = UTC-3.
const DIA = '2026-12-16';
const SP = (hhmm: string, dia = DIA) => new Date(`${dia}T${hhmm}:00-03:00`);
const iso = (hhmm: string, dia = DIA) => SP(hhmm, dia).toISOString();
const ONTEM = iso('15:00', '2026-12-15');
const LINK = 'https://meet.google.com/abc-defg-hij';
const base = conversas[0] as Conversa;

function conversa(inicio: string, estado?: Partial<EstadoAgenteConfirmacao>, extra: Partial<Conversa> = {}): Conversa {
  return { ...base, id: 'c1', consultaAgendada: inicio, mensagens: [], timeline: [], agenteAna: { reservaCalendar: { id: 'e1', inicio, fim: inicio, meetUrl: LINK }, ...(estado ? { agenteConfirmacao: { inicio, versao: 'A', etapas: {}, ...estado } } : {}) }, ...extra };
}
const msg = (de: Mensagem['de'], texto: string, dataHora: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id: `${de}-${dataHora}`, de, texto, hora: '', dataHora, canal: 'ultramsg', ...extra });

describe('chave do Agente de Confirmação', () => {
  it('desligada por padrão; só o booleano true liga; a chave mestra vence', () => {
    for (const v of [undefined, null, {}, { ativo: 'true' }, { ativo: 1 }, 'ligado']) expect(lerConfigAgenteConfirmacao(v).ativo).toBe(false);
    const ligado = lerConfigAgenteConfirmacao({ ativo: true, alteradoPor: 'Equipe', alteradoEm: ONTEM });
    expect(ligado).toEqual({ ativo: true, alteradoPor: 'Equipe', alteradoEm: ONTEM });
    expect(agenteConfirmacaoAtivo(ligado)).toBe(true);
    expect(agenteConfirmacaoAtivo(ligado, '1')).toBe(false);
    expect(agenteConfirmacaoAtivo(ligado, 'true')).toBe(false);
  });
});

describe('versão dos textos', () => {
  it('(dia do mês + ordem da consulta) mod 3: 0 = A, 1 = B, 2 = C', () => {
    // Dia 16: 1ª consulta (17 mod 3 = 2) = C; 2ª (18 mod 3 = 0) = A; 3ª (19 mod 3 = 1) = B.
    expect([1, 2, 3].map(n => versaoAgente(iso('11:00'), n))).toEqual(['C', 'A', 'B']);
    // O dia é o de São Paulo: 22h do dia 16 já é dia 17 em UTC.
    expect(versaoAgente(iso('22:00'), 1)).toBe('C');
  });
  it('a ordem recomeça a cada dia e segue o horário', () => {
    const o = ordensDoDia([{ id: 'b', inicio: iso('15:00') }, { id: 'a', inicio: iso('11:00') }, { id: 'c', inicio: iso('11:00', '2026-12-17') }]);
    expect([o.get('a'), o.get('b'), o.get('c')]).toEqual([1, 2, 1]);
  });
});

describe('textos aprovados', () => {
  it('troca só os campos e mantém o resto exatamente igual ao documento', () => {
    for (const etapa of ETAPAS_AGENTE) for (const v of ['A', 'B', 'C'] as const) {
      const t = textoEtapaAgente(etapa, v, { nome: 'Maria', inicio: iso('14:00'), link: LINK });
      expect(t).toBe(TEXTOS_AGENTE.etapas[etapa][v].replaceAll('{NOME}', 'Maria').replaceAll('{HORA}', '14h00').replaceAll('{LINK}', LINK));
      expect(t).not.toMatch(/[{}]/);
      expect(t).toContain('_Equipe CS Lawyers | Advocacia_ ⚖️🩵');
    }
  });
  it('sem nome ou sem link não existe texto (nada sai incompleto)', () => {
    expect(textoEtapaAgente('inicio_dia', 'A', { nome: undefined, inicio: iso('14:00') })).toBeUndefined();
    expect(textoEtapaAgente('trinta_min', 'A', { nome: 'Maria', inicio: iso('14:00') })).toBeUndefined();
    expect(textoEtapaAgente('inicio_dia', 'A', { nome: 'Maria', inicio: iso('14:00') })).toContain('Maria');
    expect(preencherAgente('{NOVO_CAMPO}', {})).toBeUndefined();
  });
  it('formatos de hora e de opção', () => {
    expect(horaAgente(iso('09:05'))).toBe('09h05');
    expect(opcaoAgente(iso('11:00', '2026-12-17'))).toBe('quinta-feira, 17/12, às 11h00');
  });
  it('oferta de remarcação com exatamente dois horários e a abertura certa', () => {
    const opcoes = [iso('11:00', '2026-12-17'), iso('11:30', '2026-12-17')];
    const r2 = textoRemarcacaoAgente({ versao: 'A', abertura: 'R2', nome: 'Maria', inicio: iso('14:00'), opcoes });
    expect(r2).toContain('Entendido! Vamos remarcar a sua consulta de hoje, às 14h00. 😊');
    expect(r2).toContain('1️⃣ quinta-feira, 17/12, às 11h00\n2️⃣ quinta-feira, 17/12, às 11h30');
    expect(textoRemarcacaoAgente({ versao: 'B', abertura: 'R1', nome: 'Maria', inicio: iso('14:00'), opcoes })).toContain('Ainda não recebemos a sua confirmação para a consulta de hoje, às 14h00.');
    expect(textoRemarcacaoAgente({ versao: 'A', abertura: 'R2', nome: 'Maria', inicio: iso('14:00'), opcoes: opcoes.slice(0, 1) })).toBeUndefined();
  });
  it('confirmação da remarcação só com o link', () => {
    expect(textoRemarcadaAgente({ nome: 'Maria', inicio: iso('11:00', '2026-12-17'), link: LINK })).toContain('📅 quinta-feira, 17/12, às 11h00\n⏱️ Duração: 30 minutos\n💻 Google Meet: ' + LINK);
    expect(textoRemarcadaAgente({ nome: 'Maria', inicio: iso('11:00', '2026-12-17') })).toBeUndefined();
  });
  it('avisos do grupo: a Dra. em negrito e, na remarcada, sem pedir lançamento manual no ProJuris', () => {
    expect(textoGrupoAgente('nao_confirmou', { nome: 'Maria Teste', inicio: iso('14:00') })).toBe(TEXTOS_AGENTE.grupo.nao_confirmou.replace('{MARCACAO}', '*Dra. Carolina Santos*').replace('{NOME}', 'Maria Teste').replace('{HORA}', '14h00'));
    const r = textoGrupoAgente('remarcada', { nome: 'Maria Teste', inicio: iso('14:00'), novoInicio: iso('11:00', '2026-12-17') });
    expect(r).toBe('✅ *Dra. Carolina Santos*\n*Maria Teste* remarcou para *quinta-feira, 17/12, às 11h00*.\n💻 Evento com Google Meet criado no Google Agenda.');
    expect(textoGrupoAgente('remarcada', { nome: 'Maria', inicio: iso('14:00') })).toBeUndefined();
  });
  it('lista do dia: só seções com nomes, em ordem de horário; sem consultas não há lista', () => {
    const texto = textoListaAgente({ confirmados: [{ inicio: iso('15:00'), nome: 'Bia' }, { inicio: iso('11:00'), nome: 'Ana' }], aguardando: [{ inicio: iso('16:00'), nome: 'Caio' }], remarcacao: [] }, SP('08:10'));
    expect(texto).toBe('📋 *Consultas de hoje — 16/12*\n👩‍⚖️ *Dra. Carolina Santos*, sua agenda atualizada:\n\n✅ *Confirmados*\n• 11h00 — Ana\n• 15h00 — Bia\n\n⏳ *Aguardando confirmação*\n• 16h00 — Caio\n\n💪 Excelente dia de atendimentos!');
    expect(textoListaAgente({ confirmados: [], aguardando: [], remarcacao: [] }, SP('08:10'))).toBeUndefined();
  });
});

describe('quando cada mensagem é devida', () => {
  const inicio = iso('14:00');
  const devida = (hhmm: string, e: Partial<Parameters<typeof etapaDevida>[0]> = {}) => etapaDevida({ inicio, confirmada: false, marcadaEm: ONTEM, ...e }, SP(hhmm))?.etapa;
  it('início do dia: das 07h23 até antes das 09h00', () => {
    expect(devida('07:22')).toBeUndefined();
    expect(devida('07:23')).toBe('inicio_dia');
    expect(devida('08:59')).toBe('inicio_dia');
    expect(devida('09:00')).toBeUndefined();
  });
  it('início do dia: só marcada em dia anterior e com pelo menos 60 min até a consulta', () => {
    expect(devida('08:00', { marcadaEm: iso('07:50') })).toBeUndefined();
    expect(devida('08:00', { marcadaEm: undefined })).toBe('inicio_dia');
    expect(devida('08:10', { inicio: iso('09:00') })).toBeUndefined();
    expect(devida('08:00', { inicio: iso('09:00') })).toBe('inicio_dia');
  });
  it('3 horas: de 3h10 a 2h antes; não repete nem insiste com quem confirmou', () => {
    expect(devida('10:49')).toBeUndefined();
    expect(devida('10:50')).toBe('tres_horas');
    expect(devida('12:00')).toBe('tres_horas');
    expect(devida('12:01')).toBeUndefined();
    expect(devida('11:00', { confirmada: true })).toBeUndefined();
    expect(devida('11:00', { estado: { inicio, versao: 'A', etapas: { tres_horas: { enviadoEm: iso('10:55') } } } })).toBeUndefined();
  });
  it('3 horas: pulada se a do início do dia saiu há menos de 2 h ou se foi marcada há menos de 3 h', () => {
    const e = { inicio: iso('11:00') };
    const comManha = (em: string) => ({ ...e, estado: { inicio: e.inicio, versao: 'A' as const, etapas: { inicio_dia: { enviadoEm: em } } } });
    expect(devida('08:10', comManha(iso('07:30')))).toBeUndefined();
    expect(devida('11:00', { estado: { inicio, versao: 'A', etapas: { inicio_dia: { enviadoEm: iso('07:30') } } } })).toBe('tres_horas');
    expect(devida('11:00', { marcadaEm: iso('08:30') })).toBeUndefined();
    expect(devida('11:30', { marcadaEm: iso('08:30') })).toBe('tres_horas');
  });
  it('30 minutos: de 35 a 10 min antes, também para quem confirmou; pulada se marcada há menos de 45 min', () => {
    expect(devida('13:24')).toBeUndefined();
    expect(devida('13:25')).toBe('trinta_min');
    expect(devida('13:50')).toBe('trinta_min');
    expect(devida('13:51')).toBeUndefined();
    expect(devida('13:30', { confirmada: true })).toBe('trinta_min');
    expect(devida('13:30', { marcadaEm: iso('12:50') })).toBeUndefined();
    expect(devida('13:30', { marcadaEm: iso('12:40') })).toBe('trinta_min');
  });
  it('consulta que já começou não recebe nada', () => {
    expect(devida('14:00')).toBeUndefined();
    expect(devida('14:20')).toBeUndefined();
  });
  it('monitor de 5 em 5 minutos pega todas as etapas', () => {
    for (let fase = 0; fase < 5; fase++) {
      const etapas = new Set<string>();
      for (let m = fase; m < 24 * 60; m += 5) { const e = etapaDevida({ inicio, confirmada: false, marcadaEm: ONTEM }, new Date(SP('00:00').getTime() + m * 60000)); if (e) etapas.add(e.etapa); }
      expect([...etapas].sort()).toEqual(['inicio_dia', 'tres_horas', 'trinta_min']);
    }
  });
  it('link que não saiu: aviso a menos de 10 min, nunca depois do início', () => {
    expect(linkPerdido({ inicio, marcadaEm: ONTEM }, SP('13:50'))).toBeUndefined();
    expect(linkPerdido({ inicio, marcadaEm: ONTEM }, SP('13:52'))?.etapa).toBe('trinta_min');
    expect(linkPerdido({ inicio, marcadaEm: ONTEM }, SP('14:00'))).toBeUndefined();
    expect(linkPerdido({ inicio, marcadaEm: iso('13:20') }, SP('13:52'))).toBeUndefined();
    expect(linkPerdido({ inicio, estado: { inicio, versao: 'A', etapas: { trinta_min: { enviadoEm: iso('13:30') } } } }, SP('13:52'))).toBeUndefined();
  });
  it('lê a última marcação da linha do tempo, inclusive remarcação', () => {
    expect(marcadaEm({ timeline: [] })).toBeUndefined();
    expect(marcadaEm({ timeline: [
      { data: ONTEM, evento: 'Consulta confirmada na agenda do ProJuris · qua., 16/12, 14:00' },
      { data: iso('09:00'), evento: 'Consulta remarcada pela Anne (modo Híbrido) com recibo da agenda · x' },
      { data: iso('10:00'), evento: 'Consulta confirmada pelo cliente' },
    ] })).toBe(iso('09:00'));
  });
});

describe('resposta do cliente', () => {
  it.each(['1', '1️⃣', '1.', 'SIM', 'sim!', 'ok', 'Ok 👍', '👍', '✅', 'confirmo', 'CONFIRMADO', 'Confirmada', 'estarei', 'Vou sim', 'combinado', 'pode deixar', 'Estarei lá', 'Sim, obrigada'])('"%s" confirma', t => expect(lerRespostaAgente(t, true)).toBe('confirmar'));
  it.each(['2', '2️⃣', 'REMARCAR', 'quero remarcar', 'não posso', 'Não vou conseguir', 'preciso de outro horário', 'não', 'Não posso hoje', 'tive um imprevisto', 'podemos mudar o horário?', 'tem outro dia?'])('"%s" pede para remarcar', t => expect(lerRespostaAgente(t, true)).toBe('remarcar'));
  it.each(['não consigo entrar', 'o link não abre', 'deu erro no link', 'como eu entro?', 'estou com dificuldade para acessar a sala', 'o áudio não funciona'])('"%s" é pedido de ajuda, nunca remarcação', t => expect(lerRespostaAgente(t, false)).toBe('ajuda'));
  it.each(['vou me atrasar', 'estou um pouco atrasada'])('"%s" é atraso', t => expect(lerRespostaAgente(t, true)).toBe('atraso'));
  it.each(['quero cancelar a consulta', 'pode desmarcar'])('"%s" é cancelamento', t => expect(lerRespostaAgente(t, true)).toBe('cancelar'));
  it.each(['Bom dia', 'Posso tirar uma dúvida?', 'como está meu processo?', 'qual o valor da consulta?', 'Quem vai me atender?', '3', '12', 'minha audiência é dia 2'])('"%s" não decide nada', t => expect(lerRespostaAgente(t, true)).toBeUndefined());
  it('na mensagem do link, números e "não" soltos não valem; por extenso, sim', () => {
    for (const t of ['1', '2', 'não']) expect(lerRespostaAgente(t, false)).toBeUndefined();
    expect(lerRespostaAgente('preciso remarcar', false)).toBe('remarcar');
    expect(lerRespostaAgente('ok', false)).toBe('confirmar');
  });
  it('"não quero remarcar" não vira remarcação', () => {
    expect(lerRespostaAgente('não quero remarcar, estarei lá', true)).not.toBe('remarcar');
  });
});

describe('oferta de remarcação por falta de confirmação', () => {
  const inicio = iso('14:00');
  const enviadas = { etapas: { tres_horas: { enviadoEm: iso('11:00') }, trinta_min: { enviadoEm: iso('13:26') } } };
  it('de 30 a 10 min antes, pelo menos 4 min depois do último lembrete, uma vez por consulta', () => {
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas), SP('13:29')).tipo).toBe('nada');
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas), SP('13:30')).tipo).toBe('oferecer');
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas), SP('13:51')).tipo).toBe('nada');
    expect(remarcacaoPorSilencio(conversa(inicio, { etapas: { trinta_min: { enviadoEm: iso('13:31') } } }), SP('13:33')).tipo).toBe('nada');
    expect(remarcacaoPorSilencio(conversa(inicio, { ...enviadas, remarcacao: { em: iso('13:30'), abertura: 'R1' } }), SP('13:36')).tipo).toBe('nada');
  });
  it('sem nenhum lembrete enviado, não oferece nada', () => {
    expect(remarcacaoPorSilencio(conversa(inicio), SP('13:35')).tipo).toBe('nada');
    expect(remarcacaoPorSilencio(conversa(inicio, {}), SP('13:35')).tipo).toBe('nada');
  });
  it('quem confirmou não recebe, mesmo se a confirmação não chegou a ser tratada', () => {
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas, { mensagens: [msg('cliente', 'Confirmado', iso('11:20'))] }), SP('13:35')).tipo).toBe('nada');
    const c = conversa(inicio, { ...enviadas, confirmadoEm: iso('11:20') });
    expect(remarcacaoPorSilencio(c, SP('13:35')).tipo).toBe('nada');
  });
  it('cliente ou equipe escreveram depois do lembrete: quem decide é uma pessoa', () => {
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas, { mensagens: [msg('cliente', 'Posso levar meu marido?', iso('11:20'))] }), SP('13:35')).tipo).toBe('avisar');
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas, { mensagens: [msg('escritorio', 'Oi, tudo certo para hoje?', iso('12:00'), { autor: 'Dra. Carolina' })] }), SP('13:35')).tipo).toBe('avisar');
    expect(remarcacaoPorSilencio(conversa(inicio, enviadas, { mensagens: [msg('cliente', 'obrigada', iso('09:00'))] }), SP('13:35')).tipo).toBe('oferecer');
  });
});

describe('estado na conversa', () => {
  const inicio = iso('14:00');
  it('consulta em outro horário recomeça do zero', () => {
    const c = conversa(inicio, { confirmadoEm: iso('10:00') });
    expect(estadoAgente(c, inicio)?.confirmadoEm).toBeTruthy();
    expect(estadoAgente(c, iso('15:00'))).toBeUndefined();
  });
  it('seção da lista do grupo', () => {
    expect(secaoDaLista(conversa(inicio))).toBe('aguardando');
    expect(secaoDaLista(conversa(inicio, { confirmadoEm: iso('10:00') }))).toBe('confirmados');
    expect(secaoDaLista(conversa(inicio, { remarcacao: { em: iso('10:00'), abertura: 'R2' } }))).toBe('remarcacao');
    const c = conversa(inicio);
    expect(secaoDaLista({ ...c, agenteAna: { ...c.agenteAna, situacaoConsulta: { inicio, estado: 'cancelada', em: iso('10:00'), por: 'equipe' } } })).toBeUndefined();
  });
  it('eco do WhatsApp prova o envio de uma etapa sem recibo; outro texto não', () => {
    const c = conversa(inicio, { etapas: { tres_horas: { reservadoEm: iso('11:00'), texto: 'Olá,\n\nMaria', tarefa: 't1' } } });
    expect(registrarEcoAgente(c, 'outra coisa', 'w1')).toBeUndefined();
    const e = registrarEcoAgente(c, 'Olá, Maria', 'w1', SP('11:01'));
    expect(e?.agenteAna?.agenteConfirmacao?.etapas.tres_horas).toMatchObject({ ecoEm: iso('11:01'), idExterno: 'w1' });
    expect(registrarEcoAgente(e as Conversa, 'Olá, Maria', 'w2')).toBeUndefined();
  });
});
