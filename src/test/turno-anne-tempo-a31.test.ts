import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { analiseDepoisDaResposta, medidorEtapas, protegerTurno, turnoNoModoAnterior } from '@/lib/atendimento/turno-tempo';
import { avancarMontagem, ID_INDICE_TELEFONES, ID_MONTAGEM_INDICE, lerIndiceGravadoDe, manterIndiceTelefones, type MontagemIndice } from '@/lib/projuris/indice-persistido.server';
import { identificarClienteProjuris, indiceCompletoEmCache, limparIndiceProjuris } from '@/lib/projuris/indice.server';
import type { PessoaComTelefones } from '@/lib/projuris/identificacao';

const p = (codigo: number, numero: string): PessoaComTelefones => ({ codigo, nome: `Pessoa ${codigo}`, telefones: [{ numero, principal: true }] });
const pagina = (inicio: number, n: number) => Array.from({ length: n }, (_, i) => p(inicio + i, `11 3000-${String(inicio + i).padStart(4, '0')}`));

/** Banco em memória com só o que o índice usa de `ana_monitoramento`. */
function bancoFalso(inicial: Record<string, unknown> = {}) {
  const linhas = new Map<string, unknown>(Object.entries(inicial));
  const lidas: string[] = [];
  const db = {
    from: () => ({
      select: (cols: string) => ({
        eq: (_c: string, id: string) => ({
          maybeSingle: async () => {
            lidas.push(`${id}:${cols}`);
            const estado = linhas.get(id);
            if (estado === undefined) return { data: null, error: null };
            if (cols === 'em:estado->>em') return { data: { em: (estado as { em?: string }).em ?? null }, error: null };
            return { data: { estado }, error: null };
          },
        }),
      }),
      upsert: async (r: { id: string; estado: unknown }) => { linhas.set(r.id, JSON.parse(JSON.stringify(r.estado))); return { error: null }; },
      delete: () => ({ eq: async (_c: string, id: string) => { linhas.delete(id); return { error: null }; } }),
    }),
  };
  return { db: db as unknown as SupabaseClient<Database>, linhas, lidas };
}

/** ProJuris falso: cada página "leva" 1 s no relógio do teste. */
function projurisFalso(paginas: PessoaComTelefones[][], total: number | ((pagina: number) => number), relogio?: { t: number }) {
  const pedidas: number[] = [];
  return {
    pedidas,
    c: {
      pessoasCompletas: async (n: number) => {
        pedidas.push(n);
        if (relogio) relogio.t += 1000;
        return { pessoas: paginas[n] ?? [], total: typeof total === 'function' ? total(n) : total };
      },
    },
  };
}

describe('A31: chave do modo anterior, proteção da chamada e ordem da análise', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('a chave ANNE_TURNO_MODO_ANTERIOR aceita 1 ou true e vem desligada', () => {
    expect(turnoNoModoAnterior({})).toBe(false);
    expect(turnoNoModoAnterior({ ANNE_TURNO_MODO_ANTERIOR: '1' })).toBe(true);
    expect(turnoNoModoAnterior({ ANNE_TURNO_MODO_ANTERIOR: ' TRUE ' })).toBe(true);
    expect(turnoNoModoAnterior({ ANNE_TURNO_MODO_ANTERIOR: '0' })).toBe(false);
  });

  it('protegerTurno registra o mesmo trabalho no waitUntil e devolve o resultado dele', async () => {
    const registrados: Promise<unknown>[] = [];
    const request = Object.assign(new Request('https://x.test/'), { waitUntil: (pr: Promise<unknown>) => { registrados.push(pr); } });
    expect(await protegerTurno(request, async () => 'resposta', {})).toBe('resposta');
    expect(registrados).toHaveLength(1);
    // Falha do trabalho chega a quem chamou; a cópia no waitUntil nunca vira rejeição solta.
    await expect(protegerTurno(request, async () => { throw new Error('x'); }, {})).rejects.toThrow('x');
    await expect(registrados[1]).resolves.toBeUndefined();
  });

  it('no modo anterior ou sem waitUntil, é só o trabalho (como antes)', async () => {
    const waitUntil = vi.fn();
    const request = Object.assign(new Request('https://x.test/'), { waitUntil });
    expect(await protegerTurno(request, async () => 1, { ANNE_TURNO_MODO_ANTERIOR: '1' })).toBe(1);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(await protegerTurno(new Request('https://x.test/'), async () => 2, {})).toBe(2);
  });

  it('a análise só vai para depois da resposta fora da coleta, com o checklist vazio e lido', () => {
    expect(analiseDepoisDaResposta({ emColeta: false, itensChecklist: 0, modoAnterior: false })).toBe(true);
    expect(analiseDepoisDaResposta({ emColeta: true, itensChecklist: 0, modoAnterior: false })).toBe(false);
    expect(analiseDepoisDaResposta({ emColeta: false, itensChecklist: 3, modoAnterior: false })).toBe(false);
    expect(analiseDepoisDaResposta({ emColeta: false, itensChecklist: null, modoAnterior: false })).toBe(false);
    expect(analiseDepoisDaResposta({ emColeta: false, itensChecklist: 0, modoAnterior: true })).toBe(false);
  });

  it('o medidor soma o tempo de cada etapa, também quando a etapa falha', async () => {
    let t = 0;
    const m = medidorEtapas(() => t);
    await m.medir('arquivo', async () => { t += 300; });
    await m.medir('anne', async () => { t += 1200; });
    await expect(m.medir('anne', async () => { t += 100; throw new Error('falhou'); })).rejects.toThrow('falhou');
    expect(m.etapas()).toEqual({ arquivo: 300, anne: 1300 });
  });

  it('o webhook protege a chamada inteira, mede as etapas e mantém a ordem da análise na coleta', () => {
    const webhook = readFileSync('src/routes/api/public/atendimento/whatsapp.ts', 'utf8');
    expect(webhook).toContain('POST: ({ request }) => protegerTurno(request, async () => {');
    expect(webhook).toContain("ordemAnalise = analiseDepoisDaResposta({ emColeta: coleta, itensChecklist, modoAnterior }) ? 'depois' : 'antes';");
    expect(webhook.indexOf("if (ordemAnalise === 'antes') await medidor.medir('analise', analisar);")).toBeLessThan(webhook.indexOf("if (!excesso) await medidor.medir('anne', () => anneDoTurno(nova.id, false));"));
    expect(webhook.indexOf("if (!excesso) await medidor.medir('anne'")).toBeLessThan(webhook.indexOf("if (analisar && ordemAnalise === 'depois') await medidor.medir('analise', analisar);"));
    expect(webhook).toContain('etapasMs: medidor.etapas()');
  });
});

describe('A31: índice dos telefones do ProJuris montado aos poucos pelo monitor', () => {
  it('monta em mais de uma volta, guardando o progresso, e só termina com a contagem conferida', async () => {
    const paginas = [pagina(1, 100), pagina(101, 100), pagina(201, 100), pagina(301, 30)];
    const relogio = { t: 0 };
    const { c, pedidas } = projurisFalso(paginas, 330, relogio);
    const opcoes = { prazoMs: 2500, relogio: () => relogio.t, agora: new Date('2026-12-09T12:00:00Z') };
    const primeira = await avancarMontagem(undefined, c, opcoes);
    expect(primeira).toMatchObject({ situacao: 'em_andamento', paginas: 3 });
    const montagem = (primeira as { montagem: MontagemIndice }).montagem;
    expect(montagem).toMatchObject({ proximaPagina: 3, lidos: 300, total: 330 });
    const segunda = await avancarMontagem(montagem, c, opcoes);
    expect(segunda).toMatchObject({ situacao: 'completo', paginas: 1 });
    expect((segunda as { indice: { pessoas: unknown[] } }).indice.pessoas).toHaveLength(330);
    expect(pedidas).toEqual([0, 1, 2, 3]);
  });

  it('total exato em múltiplo de 100 termina sem pedir página vazia', async () => {
    const { c, pedidas } = projurisFalso([pagina(1, 100), pagina(101, 100)], 200);
    expect(await avancarMontagem(undefined, c, { prazoMs: 60000 })).toMatchObject({ situacao: 'completo' });
    expect(pedidas).toEqual([0, 1]);
  });

  it('leitura incompleta ou total que muda no meio recomeça do zero, nunca vira índice', async () => {
    const curta = projurisFalso([pagina(1, 100), pagina(101, 10)], 150);
    expect(await avancarMontagem(undefined, curta.c, { prazoMs: 60000 })).toMatchObject({ situacao: 'recomecar', motivo: 'leitura incompleta' });
    const mudou = projurisFalso([pagina(1, 100), pagina(101, 100), pagina(201, 5)], n => (n === 0 ? 205 : 206));
    expect(await avancarMontagem(undefined, mudou.c, { prazoMs: 60000 })).toMatchObject({ situacao: 'recomecar', motivo: 'o total de cadastros mudou durante a montagem' });
  });

  it('a etapa do monitor grava o progresso, depois o índice completo, e apaga a montagem', async () => {
    const { db, linhas } = bancoFalso();
    const relogio = { t: 0 };
    const { c } = projurisFalso([pagina(1, 100), pagina(101, 100), pagina(201, 7)], 207, relogio);
    const agora = new Date('2026-12-09T12:00:00Z');
    // 11 s de limite: 2 s de leitura (8 s de prazo da página + 1 s de folga reservados) = 2 páginas na volta.
    expect(await manterIndiceTelefones(db, agora, { limiteMs: 11000, consultas: c, relogio: () => relogio.t })).toMatchObject({ situacao: 'montando', paginas: 2, lidas: 2, total: 207 });
    expect(linhas.has(ID_MONTAGEM_INDICE)).toBe(true);
    expect(linhas.has(ID_INDICE_TELEFONES)).toBe(false);
    expect(await manterIndiceTelefones(db, agora, { limiteMs: 11000, consultas: c, relogio: () => relogio.t })).toMatchObject({ situacao: 'gravado', paginas: 1, cadastros: 207 });
    expect(linhas.has(ID_MONTAGEM_INDICE)).toBe(false);
    expect(lerIndiceGravadoDe(linhas.get(ID_INDICE_TELEFONES))?.pessoas).toHaveLength(207);
    // Versão nova: a próxima volta só confere a data (uma leitura pequena) e não chama o ProJuris.
    const nada = projurisFalso([], 0);
    expect(await manterIndiceTelefones(db, new Date('2026-12-09T12:10:00Z'), { limiteMs: 11000, consultas: nada.c })).toEqual({ situacao: 'em_dia', idadeMin: 10 });
    expect(nada.pedidas).toEqual([]);
  });

  it('sem tempo para uma página inteira não começa; ProJuris sem credenciais não vira falha; página que falha sobe', async () => {
    const { db } = bancoFalso();
    const nada = projurisFalso([], 0);
    expect(await manterIndiceTelefones(db, new Date(), { limiteMs: 9000, consultas: nada.c })).toEqual({ situacao: 'sem_tempo_no_ciclo' });
    expect(nada.pedidas).toEqual([]);
    const semCredencial = { pessoasCompletas: async () => { throw Object.assign(new Error('x'), { tipo: 'configuracao' }); } };
    expect(await manterIndiceTelefones(db, new Date(), { limiteMs: 15000, consultas: semCredencial })).toEqual({ situacao: 'projuris_nao_configurado' });
    const fora = { pessoasCompletas: async () => { throw Object.assign(new Error('x'), { tipo: 'tempo' }); } };
    await expect(manterIndiceTelefones(db, new Date(), { limiteMs: 15000, consultas: fora })).rejects.toThrow('continua no próximo ciclo');
  });
});

describe('A31: o turno identifica o cliente pela versão gravada', () => {
  const telefone = '5511990000007';
  const gravado = (em: string) => ({ versao: 1, em, total: 1, pessoas: [p(7, '(11) 99000-0007')] });
  beforeEach(() => { limparIndiceProjuris(); vi.spyOn(console, 'log').mockImplementation(() => undefined); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('com a versão gravada válida, não lê o ProJuris e não alimenta a identificação estrita', async () => {
    const { db } = bancoFalso({ [ID_INDICE_TELEFONES]: gravado(new Date(Date.now() - 40 * 60000).toISOString()) });
    const { c, pedidas } = projurisFalso([], 0);
    expect(await identificarClienteProjuris(telefone, c, { db, prazoLeituraMs: 20000 })).toEqual({ tipo: 'unico', pessoa: { codigo: 7, nome: 'Pessoa 7' } });
    expect(pedidas).toEqual([]);
    expect(indiceCompletoEmCache()).toBeUndefined();
  });

  it('versão gravada vencida (mais de 2 h) volta à leitura ao vivo', async () => {
    const { db } = bancoFalso({ [ID_INDICE_TELEFONES]: gravado(new Date(Date.now() - 3 * 3600000).toISOString()) });
    const { c, pedidas } = projurisFalso([[p(7, '(11) 99000-0007')]], 1);
    expect(await identificarClienteProjuris(telefone, c, { db })).toMatchObject({ tipo: 'unico' });
    expect(pedidas).toEqual([0]);
  });

  it('leitura ao vivo que passa do prazo vira falha de tempo (quem chama usa a reserva de sempre)', async () => {
    const { db } = bancoFalso();
    const travada = { pessoasCompletas: () => new Promise<never>(() => undefined) };
    await expect(identificarClienteProjuris(telefone, travada, { db, prazoLeituraMs: 20 })).rejects.toMatchObject({ tipo: 'tempo' });
  });

  it('no modo anterior a versão gravada é ignorada e a leitura não tem prazo', async () => {
    vi.stubEnv('ANNE_TURNO_MODO_ANTERIOR', '1');
    const { db, lidas } = bancoFalso({ [ID_INDICE_TELEFONES]: gravado(new Date().toISOString()) });
    const { c, pedidas } = projurisFalso([[p(7, '(11) 99000-0007')]], 1);
    expect(await identificarClienteProjuris(telefone, c, { db, prazoLeituraMs: 1 })).toMatchObject({ tipo: 'unico' });
    expect(pedidas).toEqual([0]);
    expect(lidas).toEqual([]);
  });

  it('o registro diz só a fonte e o tempo, nunca o telefone', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { db } = bancoFalso({ [ID_INDICE_TELEFONES]: gravado(new Date().toISOString()) });
    await identificarClienteProjuris(telefone, projurisFalso([], 0).c, { db });
    const linha = String(log.mock.calls.at(-1)?.[0]);
    expect(JSON.parse(linha)).toMatchObject({ evento: 'projuris_indice', fonte: 'gravado', ok: true });
    expect(linha).not.toContain('99000');
  });
});

describe('A31: monitor e tela', () => {
  it('o monitor ganhou a etapa do índice, que recebe o próprio limite de tempo', () => {
    const monitor = readFileSync('src/lib/atendimento/monitor-operacional.server.ts', 'utf8');
    expect(monitor).toMatch(/nome: 'indice-telefones'[^\n]+manterIndiceTelefones\(db, agora, \{ limiteMs: limite \}\)/);
    expect(monitor).toContain('e.executar(limite)');
  });

  it('a lista de nomes do Atendimento lê só o vínculo de cada conversa, depois de conferir o papel', () => {
    const fonte = readFileSync('src/lib/projuris-clientes.functions.ts', 'utf8');
    const inicio = fonte.indexOf('export const nomesConversasProjuris');
    const trecho = fonte.slice(inicio, fonte.indexOf('});', inicio));
    expect(trecho).toContain("select('id,vinculo:dados->agenteAna->vinculoProjuris')");
    expect(trecho).not.toContain("select('id,dados')");
    expect(trecho.indexOf("from('user_roles')")).toBeLessThan(trecho.indexOf("from('casos')"));
  });
});
