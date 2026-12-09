import { describe, expect, it } from 'vitest';
import { ConflitoSalvamento, mesclarAreaDeTrabalho, mesmoValor } from '@/lib/mesclar-area-trabalho';
import { defaultState, type CaseFile, type OfficeState } from '@/lib/office';

/**
 * A11: a equipe salva a mesma área de trabalho (conta do escritório). Cada salvamento leva só o que aquela tela mudou;
 * ninguém apaga, sem saber, o que outra pessoa salvou depois que a tela foi aberta.
 */
const arquivo = (id: string): CaseFile => ({ id, nome: `${id}.pdf`, path: `conta/c1/${id}.pdf`, mime: 'application/pdf', bytes: 10, hash: id, revisado: false, contrato: false });
const area = (casos: OfficeState['casos'], extra: Partial<OfficeState> = {}): OfficeState => ({ ...defaultState, ...extra, casos });

describe('salvamento da área de trabalho com a equipe', () => {
  const lido = area({ c1: { peticao: 'Minuta v1', fatos: 'Fatos' }, c2: { peticao: 'Outra minuta' } });
  it('pessoas em casos diferentes: cada uma grava só o seu caso', () => {
    const banco = area({ ...lido.casos, c2: { peticao: 'Outra minuta corrigida pelo júnior' } });
    const tela = area({ ...lido.casos, c1: { peticao: 'Minuta v2', fatos: 'Fatos' } });
    const r = mesclarAreaDeTrabalho(tela, lido, banco);
    expect(r.casos['c1']?.peticao).toBe('Minuta v2');
    expect(r.casos['c2']?.peticao).toBe('Outra minuta corrigida pelo júnior');
  });
  it('mesmo caso, campos diferentes: os dois ficam', () => {
    const banco = area({ ...lido.casos, c1: { peticao: 'Minuta v1', fatos: 'Fatos revistos' } });
    const tela = area({ ...lido.casos, c1: { peticao: 'Minuta v2', fatos: 'Fatos' } });
    expect(mesclarAreaDeTrabalho(tela, lido, banco).casos['c1']).toEqual({ peticao: 'Minuta v2', fatos: 'Fatos revistos' });
  });
  it('mesmo campo mudado pelas duas pessoas: nada é gravado e a tela avisa', () => {
    const banco = area({ ...lido.casos, c1: { peticao: 'Minuta da sênior', fatos: 'Fatos' } });
    const tela = area({ ...lido.casos, c1: { peticao: 'Minuta do júnior', fatos: 'Fatos' } });
    expect(() => mesclarAreaDeTrabalho(tela, lido, banco)).toThrow(ConflitoSalvamento);
    expect(() => mesclarAreaDeTrabalho(tela, lido, banco)).toThrow('Nada foi salvo');
  });
  it('mesma mudança feita pelos dois não é conflito', () => {
    const banco = area({ ...lido.casos, c1: { peticao: 'Minuta v2', fatos: 'Fatos' } });
    const tela = area({ ...lido.casos, c1: { fatos: 'Fatos', peticao: 'Minuta v2' } });
    expect(mesclarAreaDeTrabalho(tela, lido, banco).casos['c1']?.peticao).toBe('Minuta v2');
  });
  it('arquivos: os que chegaram depois entram; o que a tela tirou continua fora', () => {
    const l = area({ c1: { arquivos: [arquivo('a'), arquivo('b')] } });
    const banco = area({ c1: { arquivos: [arquivo('a'), arquivo('b'), arquivo('whatsapp')] } });
    const tela = area({ c1: { arquivos: [arquivo('a'), arquivo('novo')] } });
    expect(mesclarAreaDeTrabalho(tela, l, banco).casos['c1']?.arquivos?.map(f => f.id)).toEqual(['a', 'novo', 'whatsapp']);
  });
  it('caso criado por outra pessoa fica; caso que a tela não mexeu acompanha o banco', () => {
    const banco = area({ ...lido.casos, c3: { peticao: 'Caso novo' } });
    const tela = area({ ...lido.casos, c1: { peticao: 'Minuta v2', fatos: 'Fatos' } });
    const r = mesclarAreaDeTrabalho(tela, lido, banco);
    expect(Object.keys(r.casos).sort()).toEqual(['c1', 'c2', 'c3']);
  });
  it('configuração mudada por outra pessoa fica quando a tela só mexeu num caso', () => {
    const l = area(lido.casos, { training: { ...defaultState.training, instrucoes: 'Antes' } });
    const banco = area(lido.casos, { training: { ...defaultState.training, instrucoes: 'Depois' } });
    const tela = area({ ...lido.casos, c1: { peticao: 'Minuta v2', fatos: 'Fatos' } }, { training: { ...defaultState.training, instrucoes: 'Antes' } });
    expect(mesclarAreaDeTrabalho(tela, l, banco).training.instrucoes).toBe('Depois');
  });
  it('chaves gravadas só pelo servidor ficam de fora da junção', () => {
    const l = { ...area(lido.casos), secretaria: { ativa: false } } as OfficeState;
    const banco = { ...area(lido.casos), secretaria: { ativa: true } } as OfficeState;
    const tela = { ...area(lido.casos), secretaria: { ativa: 'forjado' } } as OfficeState;
    expect('secretaria' in mesclarAreaDeTrabalho(tela, l, banco, ['secretaria'])).toBe(false);
  });
  it('comparação não depende da ordem das chaves', () => {
    expect(mesmoValor({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
    expect(mesmoValor({ a: 1 }, { a: 1, b: undefined })).toBe(true);
    expect(mesmoValor([1, 2], [2, 1])).toBe(false);
  });
});
