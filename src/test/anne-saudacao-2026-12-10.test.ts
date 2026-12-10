// Saudação de primeiro atendimento da Anne (10/12/2026, pedido da equipe): "Seja bem vindo (a)😊" virou
// "Seja bem vindo 😊" e "Equipe CS Advocacia" virou "À Equipe CS Advocacia". Só essas duas linhas mudaram.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SAUDACAO_CLIENTE_NOVO, TEXTO_ENCAMINHAMENTO_AGENDA_ANA, nomePrimeiroContatoAna, primeiraMensagemAna, saudacaoClienteNovo,
  saudacaoInicialAna, type AnaResult,
} from '@/lib/atendimento/ana-rules';
import { SAUDACAO_RETORNO_ANA } from '@/lib/atendimento/ana-retomada';
import prompt from '@/lib/atendimento/ana-prompt.txt?raw';

const r = (extra: Partial<AnaResult> = {}): AnaResult => ({ acao: 'enviar', mensagem: 'texto do modelo', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '', ...extra });
const SAUDACAO_ANTIGA = 'Olá!\n\nSeja bem vindo (a)😊\nEquipe CS Advocacia \nwww.carolinasantos.com.br\n\nVou te ajudar!\nNossa primeira consulta é on-line e gratuita.';

describe('saudação de primeiro atendimento no formato de 10/12/2026', () => {
  it('texto exato do modelo; datas e horários vêm da agenda lida', () => {
    // Quinta, 10/12/2026, 15h em São Paulo; livres segunda (14/12) às 9h e às 17h30.
    const agora = new Date('2026-12-10T18:00:00Z');
    const texto = primeiraMensagemAna(['2026-12-14T12:00:00.000Z', '2026-12-14T20:30:00.000Z'], agora);
    expect(texto).toBe('Olá!\n\nSeja bem vindo 😊\nÀ Equipe CS Advocacia \nwww.carolinasantos.com.br\n\nVou te ajudar!\nNossa primeira consulta é on-line e gratuita.\nTemos horários segunda-feira (14/12) às 9h ou às 17h30.\n\nO que fica melhor para você?');
  });

  it('"À" maiúsculo com crase e emoji colado ao texto anterior por um espaço', () => {
    expect(SAUDACAO_CLIENTE_NOVO.split('\n')[2]).toBe('Seja bem vindo 😊');
    expect(SAUDACAO_CLIENTE_NOVO.split('\n')[3]!.trim()).toBe('À Equipe CS Advocacia');
    expect(SAUDACAO_CLIENTE_NOVO.split('\n')[3]!.codePointAt(0)).toBe(0xc0);
    expect(SAUDACAO_CLIENTE_NOVO).not.toContain('(a)');
  });

  it('só as duas linhas mudaram: o resto e as quebras de linha são os de antes', () => {
    const antes = SAUDACAO_ANTIGA.split('\n'), depois = SAUDACAO_CLIENTE_NOVO.split('\n');
    expect(depois).toHaveLength(antes.length);
    expect(depois.filter((linha, i) => linha !== antes[i])).toEqual(['Seja bem vindo 😊', 'À Equipe CS Advocacia ']);
  });

  it('sem horário conferido, a saudação com o encaminhamento também sai no formato novo', () => {
    const x = saudacaoClienteNovo(r(), 'oi', { apresentado: false, agendaReal: false, horarios: [] });
    expect(x.mensagem).toBe(`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`);
    expect(x.mensagem).not.toContain('(a)');
  });

  it('o prompt da Anne e a saudação antiga de retorno usam o formato novo', () => {
    expect(prompt.replace(/\r\n/g, '\n')).toContain('  Seja bem vindo 😊\n  À Equipe CS Advocacia\n  www.carolinasantos.com.br');
    expect(prompt).not.toContain('bem vindo (a)');
    expect(SAUDACAO_RETORNO_ANA).toContain('Seja bem vindo 😊\n\nÀ Equipe CS Advocacia');
    expect(SAUDACAO_RETORNO_ANA).not.toContain('(a)');
  });
});

describe('conversas já saudadas continuam reconhecidas', () => {
  it('saudação nova e antiga contam como saudação inicial', () => {
    expect(saudacaoInicialAna(primeiraMensagemAna(['2026-12-14T12:00:00.000Z', '2026-12-14T20:30:00.000Z']))).toBe(true);
    expect(saudacaoInicialAna(`${SAUDACAO_ANTIGA}\nTemos horários X.\n\nO que fica melhor para você?`)).toBe(true);
    expect(saudacaoInicialAna('Olá,\n\nSeja bem vindo 😊\n\nÀ Equipe CS Advocacia')).toBe(true);
    expect(saudacaoInicialAna('Olá! Como posso ajudar com seu atendimento?')).toBe(false);
  });

  it('a resposta à saudação nova é lida como antes: aceite não vira nome, nome completo vira', () => {
    const saudacao = primeiraMensagemAna(['2026-12-14T12:00:00.000Z', '2026-12-14T20:30:00.000Z']);
    expect(nomePrimeiroContatoAna('Siim está ótimo', saudacao)).toBe('');
    expect(nomePrimeiroContatoAna('Mariana Souza Lima', saudacao)).toBe(nomePrimeiroContatoAna('Mariana Souza Lima', SAUDACAO_ANTIGA));
    expect(nomePrimeiroContatoAna('Mariana Souza Lima', saudacao)).not.toBe('');
  });
});

// Nenhuma cópia do formato antigo no código da Anne, no prompt nem no simulador (a única é a da lista de compatibilidade).
const RAIZ = process.cwd();
function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = path.join(dir, n); return statSync(p).isDirectory() ? arquivos(p) : /\.(?:ts|tsx|txt)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : []; });
}
describe('sem cópia do formato antigo', () => {
  it('"bem vindo (a)" só na lista que reconhece conversas já saudadas', () => {
    const achados = ['src/lib', 'src/routes', 'src/components', 'tools/simulador-ana']
      .flatMap(d => arquivos(path.join(RAIZ, d)))
      .flatMap(a => (readFileSync(a, 'utf8').match(/bem vindo \(a\)/gi) ?? []).map(() => path.relative(RAIZ, a).replace(/\\/g, '/')));
    expect([...new Set(achados)]).toEqual(['src/lib/atendimento/ana-rules.ts']);
  });
});
