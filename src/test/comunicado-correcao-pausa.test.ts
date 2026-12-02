import { describe, expect, it } from 'vitest';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { origemMensagem } from '@/lib/atendimento/secretaria/origem';
import { statusEncaminhamento, type EncaminhamentoAdvogado } from '@/lib/atendimento/encaminhamento-advogado';
import { AUTOR_COMUNICADO, CHAVE_AUTOMACAO_COMUNICADO, TEXTO_COMUNICADO } from '@/lib/atendimento/comunicado/comunicado';
import { analisarConversa, AUTOR_CELULAR, AVISO_RESPOSTA_CELULAR, corrigirConversa, PROXIMO_PASSO_RETOMADA } from '@/lib/atendimento/comunicado/correcao-pausa';

const T = (hhmm: string, dia = '2026-12-02') => `${dia}T${hhmm}:00.000-03:00`;
const iso = (hhmm: string, dia?: string) => new Date(T(hhmm, dia)).toISOString();

const msg = (p: Partial<Mensagem> & Pick<Mensagem, 'de' | 'texto'>): Mensagem => ({ id: `m-${Math.random().toString(36).slice(2)}`, hora: '', canal: 'ultramsg', ...p }) as Mensagem;
/** Eco do comunicado como o webhook antigo gravava: resposta da equipe pelo celular. */
const eco = (hhmm: string, texto = TEXTO_COMUNICADO) => msg({ de: 'escritorio', texto, autor: AUTOR_CELULAR, dataHora: iso(hhmm), status: 'enviada' });
const pausadaPeloEco = (hhmm: string) => ({ humano: true, controleHumanoEm: new Date(Date.parse(T(hhmm)) + 8000).toISOString(), proximoPasso: AVISO_RESPOSTA_CELULAR });

function conversa(mensagens: Mensagem[], agenteAna: Conversa['agenteAna'], extra: Partial<Conversa> = {}): Conversa {
  return { id: 'c1', nome: 'Maria Souza', telefone: '5511999990001', mensagens, timeline: [], agenteAna, ...extra } as unknown as Conversa;
}

describe('correção das conversas pausadas pelo comunicado (envios antes desta versão)', () => {
  it('conversa só com Anne e cliente, pausada pelo eco: reclassifica e retoma a Anne', () => {
    const c = conversa([
      msg({ de: 'cliente', texto: 'Oi, quero agendar', dataHora: iso('09:00') }),
      msg({ de: 'escritorio', texto: 'Olá! Temos horário amanhã às 10h.', autor: 'Ana · assistente virtual', respostaAnaDe: 'x', dataHora: iso('09:01') }),
      eco('10:00'),
    ], pausadaPeloEco('10:00'));
    expect(analisarConversa(c)).toMatchObject({ mensagens: 1, retomar: true, clienteDepois: false });
    const r = corrigirConversa(c, new Date(T('15:00')));
    expect(r.agenteAna).toMatchObject({ humano: false, proximoPasso: PROXIMO_PASSO_RETOMADA });
    const m = r.mensagens.at(-1)!;
    expect(m).toMatchObject({ autor: AUTOR_COMUNICADO, automacaoKey: CHAVE_AUTOMACAO_COMUNICADO });
    expect(origemMensagem(m)).toBe('automacao');
    expect(r.timeline?.at(-1)?.evento).toBe(PROXIMO_PASSO_RETOMADA);
    // Idempotente: rodar de novo não muda nada.
    expect(analisarConversa(r)).toBeUndefined();
    expect(corrigirConversa(r)).toBe(r);
  });

  it('comunicado com dois asteriscos (enviado como foi colado) também é reconhecido', () => {
    const c = conversa([eco('10:00', '⚠️ **COMUNICADO IMPORTANTE**\n\nIdentificamos pessoas se passando pela Dra. Carolina Santos por meio do WhatsApp.')], pausadaPeloEco('10:00'));
    expect(analisarConversa(c)).toMatchObject({ retomar: true });
  });

  it('a equipe já estava conduzindo antes do comunicado (sem retomada depois): continua com a equipe, só reclassifica', () => {
    const c = conversa([
      msg({ de: 'cliente', texto: 'Preciso falar com a doutora', dataHora: iso('08:00') }),
      msg({ de: 'escritorio', texto: 'Oi Maria, a Dra. vai te ligar à tarde.', autor: AUTOR_CELULAR, dataHora: iso('08:30') }),
      eco('10:00'),
    ], pausadaPeloEco('10:00'));
    expect(analisarConversa(c)).toMatchObject({ retomar: false, motivo: 'pausada_antes_do_comunicado' });
    const r = corrigirConversa(c);
    expect(r.agenteAna).toMatchObject({ humano: true, proximoPasso: AVISO_RESPOSTA_CELULAR });
    expect(r.mensagens.at(-1)).toMatchObject({ automacaoKey: CHAVE_AUTOMACAO_COMUNICADO });
    expect(r.mensagens[1]).toMatchObject({ autor: AUTOR_CELULAR });
    expect(r.mensagens[1]).not.toHaveProperty('automacaoKey');
  });

  it('equipe interveio antes, mas a Anne voltou a responder depois: retoma', () => {
    const c = conversa([
      msg({ de: 'escritorio', texto: 'Oi Maria, a Dra. vai te ligar à tarde.', autor: AUTOR_CELULAR, dataHora: iso('08:30', '2026-12-01') }),
      msg({ de: 'cliente', texto: 'Quero remarcar', dataHora: iso('09:00') }),
      msg({ de: 'escritorio', texto: 'Claro! Temos quinta às 14h.', autor: 'Ana · assistente virtual', respostaAnaDe: 'y', dataHora: iso('09:01') }),
      eco('10:00'),
    ], pausadaPeloEco('10:00'));
    expect(analisarConversa(c)).toMatchObject({ retomar: true });
  });

  it('a equipe escreveu depois do comunicado: continua com a equipe', () => {
    const c = conversa([eco('10:00'), msg({ de: 'escritorio', texto: 'Maria, pode me mandar o RG?', autor: AUTOR_CELULAR, dataHora: iso('10:30') })], { ...pausadaPeloEco('10:00'), controleHumanoEm: new Date(T('10:30')).toISOString() });
    expect(analisarConversa(c)).toMatchObject({ retomar: false });
  });

  it('modo definido pela equipe, bloqueio, falha, pausa por outro motivo ou decisão depois: nada retoma', () => {
    const base = [eco('10:00')];
    expect(analisarConversa(conversa(base, { ...pausadaPeloEco('10:00'), secretaria: { modo: { modo: 'humano', definidoEm: iso('09:00'), definidoPor: 'equipe' } } } as never))).toMatchObject({ retomar: false, motivo: 'modo_definido_pela_equipe' });
    expect(analisarConversa(conversa(base, { ...pausadaPeloEco('10:00'), pausa: true }))).toMatchObject({ retomar: false, motivo: 'pausa_bloqueio_ou_falha' });
    expect(analisarConversa(conversa(base, { ...pausadaPeloEco('10:00'), proximoPasso: 'Equipe assumiu esta conversa. Retomar Ana exige ação explícita.' }))).toMatchObject({ retomar: false, motivo: 'pausa_de_outro_motivo' });
    expect(analisarConversa(conversa(base, { ...pausadaPeloEco('10:00'), controleHumanoEm: new Date(T('12:00')).toISOString() }))).toMatchObject({ retomar: false, motivo: 'decisao_depois_do_comunicado' });
    expect(analisarConversa(conversa(base, { humano: false }))).toMatchObject({ retomar: false, motivo: 'nao_pausada' });
    expect(analisarConversa(conversa(base, pausadaPeloEco('10:00'), { modoIA: 'Sugerir' }))).toMatchObject({ retomar: false, motivo: 'modo_ia_restrito' });
  });

  it('conversa importada (Anne pausada na importação) sem retomada depois: continua com a equipe', () => {
    const c = conversa([eco('10:00')], pausadaPeloEco('10:00'), { timeline: [{ data: iso('08:00', '2026-11-20'), evento: 'Conversa importada do WhatsApp; Ana pausada. Use "Retomar Ana" para ativar.' }] } as Partial<Conversa>);
    expect(analisarConversa(c)).toMatchObject({ retomar: false, motivo: 'pausada_antes_do_comunicado' });
  });

  it('cliente escreveu depois do comunicado: marcado para a equipe conferir', () => {
    const c = conversa([eco('10:00'), msg({ de: 'cliente', texto: 'Recebi uma mensagem de outro número pedindo PIX', dataHora: iso('10:05') })], pausadaPeloEco('10:00'));
    expect(analisarConversa(c)).toMatchObject({ retomar: true, clienteDepois: true });
  });

  it('mensagem comum da equipe pelo celular não é tocada', () => {
    const c = conversa([msg({ de: 'escritorio', texto: 'Oi Maria, tudo bem?', autor: AUTOR_CELULAR, dataHora: iso('10:00') })], pausadaPeloEco('10:00'));
    expect(analisarConversa(c)).toBeUndefined();
    expect(corrigirConversa(c)).toBe(c);
  });

  it('fila do Fernando: o comunicado gravado como equipe resolvia a pendência; depois da correção ela volta a aguardar', () => {
    const pedido = msg({ id: 'p1', de: 'cliente', texto: 'Doutora, preciso saber do meu processo de aposentadoria', dataHora: iso('09:00') });
    const enc = { id: 'e1', mensagemOrigemId: 'p1', criadoEm: iso('09:00'), status: 'aguardando' } as unknown as EncaminhamentoAdvogado;
    const antes = conversa([pedido, eco('10:00')], pausadaPeloEco('10:00'), { encaminhamentos: [enc] } as Partial<Conversa>);
    expect(statusEncaminhamento(enc, antes)).toBe('respondido');
    expect(statusEncaminhamento(enc, corrigirConversa(antes))).toBe('aguardando');
  });
});
