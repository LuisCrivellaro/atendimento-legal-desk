import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { mesmoNumeroWhatsApp } from '@/lib/atendimento/telefone';
import { excessoContatosNovos, inicioDoDiaSP, limitesContatosNovos, LIMITE_CONTATOS_DIA_PADRAO, LIMITE_CONTATOS_HORA_PADRAO, textoAvisoLimite } from '@/lib/atendimento/limites-whatsapp.server';

/** Webhook do WhatsApp (plano de 08/12/2026, A32): número comparado por inteiro e limite de contatos novos. */

describe('mesmo número de WhatsApp', () => {
  it('brasileiro continua igual com e sem o nono dígito, com e sem 55 e com formatação', () => {
    for (const gravado of ['5511999990001', '551199990001', '11999990001', '(11) 99999-0001', '+55 11 99999-0001']) {
      expect(mesmoNumeroWhatsApp(gravado, '5511999990001@c.us')).toBe(true);
    }
  });
  it('estrangeiro só com todos os dígitos iguais', () => {
    expect(mesmoNumeroWhatsApp('351912345678', '351912345678@c.us')).toBe(true);
    expect(mesmoNumeroWhatsApp('+351 912 345 678', '351912345678@c.us')).toBe(true);
    expect(mesmoNumeroWhatsApp('00351912345678', '351912345678@c.us')).toBe(true);
    expect(mesmoNumeroWhatsApp('351812345678', '351912345678@c.us')).toBe(false);
    expect(mesmoNumeroWhatsApp('912345678', '351912345678@c.us')).toBe(false);
  });
  it('número de Portugal e número brasileiro do DDD 35 com os mesmos finais não se confundem', () => {
    expect(mesmoNumeroWhatsApp('351912345678', '5535912345678@c.us')).toBe(false);
    expect(mesmoNumeroWhatsApp('5535912345678', '351912345678@c.us')).toBe(false);
  });
  it('remetente vazio ou curto nunca é igual a nada', () => {
    expect(mesmoNumeroWhatsApp('', '')).toBe(false);
    expect(mesmoNumeroWhatsApp('1234567', '1234567@c.us')).toBe(false);
  });
});

describe('limite de contatos novos', () => {
  const agora = new Date('2026-12-08T15:00:00.000Z');
  /** Banco falso de contagem: devolve `hora` para a janela de 1 h e `dia` para a de hoje. */
  const banco = (hora: number, dia: number, erro = false) => {
    const desdes: string[] = [];
    const db = {
      from: () => {
        let desde = '';
        const q = {
          select: () => q,
          eq: () => q,
          gte: (_c: string, v: string) => { desde = v; desdes.push(v); return q; },
          then: (ok: (v: unknown) => unknown) => Promise.resolve(erro ? { count: null, error: { message: 'falha' } } : { count: desde === inicioDoDiaSP(agora) ? dia : hora, error: null }).then(ok),
        };
        return q;
      },
    } as unknown as SupabaseClient<Database>;
    return { db, desdes };
  };

  it('padrões de 30 por hora e 150 por dia; segredos válidos mudam os valores', () => {
    expect(limitesContatosNovos({})).toEqual({ hora: LIMITE_CONTATOS_HORA_PADRAO, dia: LIMITE_CONTATOS_DIA_PADRAO });
    expect(LIMITE_CONTATOS_HORA_PADRAO).toBe(30);
    expect(LIMITE_CONTATOS_DIA_PADRAO).toBe(150);
    expect(limitesContatosNovos({ ANNE_LIMITE_CONTATOS_HORA: '10', ANNE_LIMITE_CONTATOS_DIA: '40' })).toEqual({ hora: 10, dia: 40 });
    expect(limitesContatosNovos({ ANNE_LIMITE_CONTATOS_HORA: '0', ANNE_LIMITE_CONTATOS_DIA: 'muitos' })).toEqual({ hora: 30, dia: 150 });
  });
  it('o dia começa à meia-noite de São Paulo', () => {
    expect(inicioDoDiaSP(new Date('2026-12-08T15:00:00.000Z'))).toBe('2026-12-08T03:00:00.000Z');
    expect(inicioDoDiaSP(new Date('2026-12-09T01:30:00.000Z'))).toBe('2026-12-08T03:00:00.000Z');
  });
  it('abaixo dos dois limites, ninguém é segurado', async () => {
    const { db, desdes } = banco(29, 149);
    expect(await excessoContatosNovos(db, agora)).toBeNull();
    expect(desdes).toContain('2026-12-08T14:00:00.000Z');
    expect(desdes).toContain('2026-12-08T03:00:00.000Z');
  });
  it('a hora cheia segura primeiro; depois, o dia', async () => {
    expect(await excessoContatosNovos(banco(30, 40).db, agora)).toEqual({ periodo: 'hora', limite: 30, total: 30 });
    expect(await excessoContatosNovos(banco(5, 150).db, agora)).toEqual({ periodo: 'dia', limite: 150, total: 150 });
  });
  it('falha na contagem não segura ninguém', async () => {
    expect(await excessoContatosNovos(banco(0, 0, true).db, agora)).toBeNull();
  });
  it('o aviso diz o limite e o que a equipe faz', () => {
    expect(textoAvisoLimite({ periodo: 'dia', limite: 150, total: 150 })).toBe('Limite de contatos novos atingido (150 hoje). A Anne não respondeu este contato, que ficou com a equipe em modo Humano. Confira se é cliente e responda ou devolva à Anne.');
  });
});
