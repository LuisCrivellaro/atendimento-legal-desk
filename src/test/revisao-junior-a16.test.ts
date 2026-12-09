import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newReview, revisionHash, type OfficeCase, type OfficeState } from '@/lib/office';
import {
  devolucaoAberta,
  documentosParaChecklist,
  LIMITE_REVISOES,
  registrarRevisao,
  separarDocumentos,
  situacaoRevisao,
  type RevisaoCaso,
} from '@/lib/revisao-caso';
import { aguardandoRevisao, buildAssessor, devolvidoPelaAuditoria, type AssessorCase } from '@/lib/assessor';

/**
 * A16 (09/12/2026): revisão do advogado júnior com devolver, pedir documentos, histórico e fila. Aceite do plano: um
 * caso de teste passa por devolver → corrigir → aprovar, com histórico.
 */

const mocks = vi.hoisted(() => ({ adminInsert: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
    return builder;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { from: () => ({ insert: (linha: unknown) => { mocks.adminInsert(linha); return Promise.resolve({ error: null }); } }) },
}));

import { registrarRevisaoCaso } from '@/lib/revisao.functions';
import { approveLegal } from '@/lib/office.functions';

const CASO = '0d6f4f1e-8a2b-4c6d-9e1f-2a3b4c5d6e7f';
const CONTA = 'conta-escritorio';
const JUNIOR = 'junior-1';

const passo = (acao: RevisaoCaso['acao'], extra: Partial<RevisaoCaso> = {}): RevisaoCaso => ({ id: acao + (extra.em ?? ''), em: '2026-12-09T12:00:00.000Z', acao, porId: JUNIOR, porNome: 'Fernando', ...extra });

describe('situação e histórico da revisão', () => {
  it('fase e último passo dizem onde o caso está', () => {
    expect(situacaoRevisao({})).toBe('sem-revisao');
    expect(situacaoRevisao({ fase: 'Em auditoria' })).toBe('aguardando');
    expect(situacaoRevisao({ fase: 'Revisão concluída' })).toBe('validada');
    expect(situacaoRevisao({ fase: 'Em redação', revisoes: [passo('enviada'), passo('devolvida')] })).toBe('devolvida');
    expect(situacaoRevisao({ fase: 'Em redação', revisoes: [passo('documentos')] })).toBe('documentos');
    // A minuta refeita pela IA ("Em redação") continua devolvida até o reenvio.
    expect(devolucaoAberta({ fase: 'Em redação', revisoes: [passo('devolvida', { instrucoes: 'Corrigir o pedido' })] })?.instrucoes).toBe('Corrigir o pedido');
    expect(devolucaoAberta({ fase: 'Em auditoria', revisoes: [passo('devolvida'), passo('enviada')] })).toBeUndefined();
  });
  it('cada passo muda a fase e entra no histórico do caso', () => {
    let c: OfficeCase = { peticao: 'Minuta', fase: 'Em auditoria' };
    c = registrarRevisao(c, passo('devolvida', { instrucoes: 'Ajustar a qualificação' }));
    expect(c.fase).toBe('Em redação');
    expect(c.historico?.at(-1)?.evento).toBe('Devolvido com instruções por Fernando: Ajustar a qualificação');
    c = registrarRevisao(c, passo('enviada', { porNome: 'Produção' }));
    expect(c.fase).toBe('Em auditoria');
    c = registrarRevisao(c, passo('validada'));
    expect(c.fase).toBe('Revisão concluída');
    expect(c.revisoes?.map((r) => r.acao)).toEqual(['devolvida', 'enviada', 'validada']);
  });
  it('o histórico dentro do caso tem limite (o registro de auditoria guarda todos)', () => {
    let c: OfficeCase = {};
    for (let i = 0; i < LIMITE_REVISOES + 5; i++) c = registrarRevisao(c, passo('enviada', { em: String(i) }));
    expect(c.revisoes).toHaveLength(LIMITE_REVISOES);
    expect(c.revisoes?.[0]?.em).toBe('5');
  });
  it('o histórico não muda a versão do material que a validação confere', async () => {
    const c: OfficeCase = { peticao: 'Minuta', revisao: newReview() };
    expect(await revisionHash(registrarRevisao(c, passo('validada')))).toBe(await revisionHash(c));
  });
  it('documentos pedidos: sem duplicar o pendente; o recebido pedido de novo fica marcado', () => {
    const existentes = [{ nome: 'RG ou CNH', recebido: false }, { nome: 'Comprovante de residência', recebido: true }];
    expect(documentosParaChecklist(existentes, ['rg ou cnh', 'Comprovante de Residência', 'Extrato do FGTS', 'Extrato do  FGTS'])).toEqual([
      'Comprovante de Residência (novo pedido)',
      'Extrato do FGTS',
    ]);
  });
  it('lista digitada vira nomes (linhas, ";", marcadores e numeração)', () => {
    expect(separarDocumentos('- Extrato do FGTS\n2) CTPS digital; 2 vias do RG\n\n•  Laudo')).toEqual(['Extrato do FGTS', 'CTPS digital', '2 vias do RG', 'Laudo']);
  });
});

describe('fila de revisão no Painel', () => {
  const caso = (id: string, pipeline: number, revisao?: AssessorCase['revisao']): AssessorCase => ({ id, nome: `Cliente ${id}`, pipeline, mine: true, prazos: [], revisao });
  it('aguardando: enviado e não devolvido nem validado; casos antigos de etapa 4 ou 5 continuam contando', () => {
    expect(aguardandoRevisao(caso('a', 4, { situacao: 'aguardando' }))).toBe(true);
    expect(aguardandoRevisao(caso('b', 5))).toBe(true);
    expect(aguardandoRevisao(caso('c', 4, { situacao: 'devolvida' }))).toBe(false);
    expect(devolvidoPelaAuditoria(caso('c', 4, { situacao: 'documentos' }))).toBe(true);
  });
  it('menu e tarefas: auditoria conta só quem espera revisão; devolvido volta para a Produção', () => {
    const a = buildAssessor(
      [caso('a', 4, { situacao: 'aguardando', em: '2026-12-09T10:00:00Z' }), caso('b', 4, { situacao: 'devolvida', instrucoes: 'Refazer o cálculo' }), caso('c', 3)],
      '2026-12-09',
    );
    expect(a.badges['/auditoria']).toBe(1);
    expect(a.badges['/producao']).toBe(2);
    expect(a.metrics.audits).toBe(1);
    expect(a.tasks.find((t) => t.tipo === 'revisao')).toMatchObject({ to: '/auditoria', caseId: 'a' });
    expect(a.tasks.find((t) => t.tipo === 'devolvido')).toMatchObject({ to: '/producao', caseId: 'b', detalhe: 'Devolvido com instruções: Refazer o cálculo' });
  });
});

interface Cenario {
  papeis: string[];
  caso: OfficeCase;
  status?: { checklist?: boolean; draft?: boolean };
  itens?: { nome: string; recebido: boolean; ordem: number }[];
  /** Quantas gravações da área de trabalho encontram outra gravação no meio (conflito de updated_at). */
  conflitos?: number;
}

/** Banco falso com as consultas que a revisão faz. */
function banco(c: Cenario) {
  const estado = { workspace: { casos: { [CASO]: c.caso } } as unknown as OfficeState, updatedAt: 'v1', conflitos: c.conflitos ?? 0 };
  const gravado = { inseridos: [] as unknown[], auditoria: [] as Record<string, unknown>[], updates: 0 };
  const consulta = (tabela: string) => {
    let op: 'select' | 'update' | 'insert' = 'select';
    let payload: unknown;
    const filtros: Record<string, unknown> = {};
    const resultado = () => {
      if (tabela === 'user_roles') return { error: null, data: c.papeis.map((role) => ({ role })) };
      if (tabela === 'casos') return { error: null, data: { id: CASO, owner_id: CONTA } };
      if (tabela === 'profiles') return { error: null, data: { nome: 'Fernando' } };
      if (tabela === 'checklist_itens') {
        if (op === 'insert') {
          gravado.inseridos.push(...(payload as unknown[]));
          return { error: null, data: null };
        }
        return { error: null, data: c.itens ?? [] };
      }
      if (tabela === 'office_workspace') {
        if (op === 'update') {
          gravado.updates++;
          if (estado.conflitos > 0) {
            estado.conflitos--;
            estado.updatedAt += 'x';
            return { error: null, data: [] };
          }
          if (filtros['updated_at'] !== estado.updatedAt) return { error: null, data: [] };
          estado.workspace = (payload as { dados: OfficeState }).dados;
          estado.updatedAt += '+';
          return { error: null, data: [{ owner_id: CONTA }] };
        }
        return { error: null, data: { dados: estado.workspace, updated_at: estado.updatedAt } };
      }
      return { error: null, data: [] };
    };
    const q = {
      select: () => q,
      insert: (p: unknown) => ((op = 'insert'), (payload = p), q),
      update: (p: unknown) => ((op = 'update'), (payload = p), q),
      eq: (k: string, v: unknown) => ((filtros[k] = v), q),
      in: () => q,
      order: () => q,
      single: () => Promise.resolve(resultado()),
      maybeSingle: () => Promise.resolve(resultado()),
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(resultado()).then(ok, erro),
    };
    return q;
  };
  const supabase = {
    from: consulta,
    rpc: (nome: string, args: Record<string, unknown>) => {
      if (nome === 'registrar_audit_log') gravado.auditoria.push(args);
      const data = nome === 'material_status' ? { checklist: true, draft: true, ...c.status } : null;
      return { then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok, erro) };
    },
  };
  return { supabase, estado, gravado };
}

type Handler = (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<Record<string, unknown>>;
const revisar = (b: ReturnType<typeof banco>, data: Record<string, unknown>) => (registrarRevisaoCaso as unknown as Handler)({ data: { casoId: CASO, ...data }, context: { supabase: b.supabase, userId: JUNIOR } });
const casoDe = (b: ReturnType<typeof banco>) => b.estado.workspace.casos[CASO] as OfficeCase;

const pronto: OfficeCase = {
  peticao: 'Minuta integral',
  fase: 'Em auditoria',
  revisao: newReview().map((r) => ({ ...r, status: 'SIM', constatacao: 'Conferido', localizacao: 'Documento, página 1' })),
  pendencias: [],
  arquivos: [{ id: 'f', nome: 'documento.pdf', path: `${CONTA}/${CASO}/documento.pdf`, mime: 'application/pdf', bytes: 1000, hash: 'h', revisado: true, contrato: false, classe: 'B', destino: 'copy' }],
};

describe('registrarRevisaoCaso (servidor)', () => {
  beforeEach(() => vi.clearAllMocks());
  it('júnior devolve com instruções: fase volta para a Produção, com autor, versão e registro de auditoria', async () => {
    const b = banco({ papeis: ['advogado_junior'], caso: pronto });
    const r = await revisar(b, { acao: 'devolvida', instrucoes: '  Corrigir o valor da causa.  ' });
    expect(r['fase']).toBe('Em redação');
    const ultima = casoDe(b).revisoes?.at(-1);
    expect(ultima).toMatchObject({ acao: 'devolvida', porId: JUNIOR, porNome: 'Fernando', instrucoes: 'Corrigir o valor da causa.' });
    expect(ultima?.versao).toBe(await revisionHash(pronto));
    expect(b.gravado.auditoria[0]).toMatchObject({ p_acao: 'revisao_devolvida', p_ator: 'Fernando' });
  });
  it('pedir documentos acrescenta ao checklist (sem duplicar) e devolve o caso', async () => {
    const b = banco({ papeis: ['advogada_senior'], caso: pronto, itens: [{ nome: 'RG ou CNH', recebido: false, ordem: 3 }] });
    const r = await revisar(b, { acao: 'documentos', documentos: ['RG ou CNH', 'Extrato do FGTS'] });
    expect(r['documentosNoChecklist']).toEqual(['Extrato do FGTS']);
    expect(b.gravado.inseridos).toEqual([{ caso_id: CASO, owner_id: CONTA, nome: 'Extrato do FGTS', recebido: false, ordem: 4 }]);
    expect(casoDe(b).fase).toBe('Em redação');
    expect(casoDe(b).revisoes?.at(-1)?.documentos).toEqual(['RG ou CNH', 'Extrato do FGTS']);
  });
  it('travas: atendente, admin sem papel jurídico, instruções vazias, documento vazio e caso fora da auditoria', async () => {
    await expect(revisar(banco({ papeis: [], caso: pronto }), { acao: 'devolvida', instrucoes: 'Ok ok' })).rejects.toThrow('reservada à equipe jurídica');
    await expect(revisar(banco({ papeis: ['admin'], caso: pronto }), { acao: 'devolvida', instrucoes: 'Ok ok' })).rejects.toThrow('Advogado Júnior ou da Advogada Sênior');
    await expect(revisar(banco({ papeis: ['advogado_junior'], caso: pronto }), { acao: 'devolvida', instrucoes: ' ' })).rejects.toThrow('instruções');
    await expect(revisar(banco({ papeis: ['advogado_junior'], caso: pronto }), { acao: 'documentos', documentos: [' '] })).rejects.toThrow('ao menos um documento');
    await expect(revisar(banco({ papeis: ['advogado_junior'], caso: { ...pronto, fase: 'Em redação' } }), { acao: 'devolvida', instrucoes: 'Corrigir' })).rejects.toThrow('não está aguardando auditoria');
  });
  it('reenviar exige checklist e minuta aprovados na versão atual', async () => {
    const devolvido = registrarRevisao(pronto, passo('devolvida', { instrucoes: 'Corrigir' }));
    await expect(revisar(banco({ papeis: ['operacoes'], caso: devolvido, status: { draft: false } }), { acao: 'enviada' })).rejects.toThrow('aprovados na versão atual');
    const b = banco({ papeis: ['operacoes'], caso: devolvido });
    await revisar(b, { acao: 'enviada' });
    expect(casoDe(b).fase).toBe('Em auditoria');
  });
  it('outra gravação no meio: relê e grava de novo, sem perder o que a outra pessoa salvou', async () => {
    const b = banco({ papeis: ['advogado_junior'], caso: pronto, conflitos: 2 });
    await revisar(b, { acao: 'devolvida', instrucoes: 'Corrigir a data' });
    expect(b.gravado.updates).toBe(3);
    expect(casoDe(b).revisoes).toHaveLength(1);
  });
  it('aceite: devolver → corrigir → reenviar → validar, com o histórico completo', async () => {
    const b = banco({ papeis: ['advogado_junior'], caso: pronto });
    await revisar(b, { acao: 'devolvida', instrucoes: 'Incluir o pedido de tutela.' });
    // Correção da Produção (a minuta muda) e reenvio.
    b.estado.workspace.casos[CASO] = { ...casoDe(b), peticao: 'Minuta corrigida com tutela' };
    await revisar(b, { acao: 'enviada' });
    const validar = (approveLegal as unknown as Handler)({ data: { casoId: CASO, kind: 'audit' }, context: { supabase: b.supabase, userId: JUNIOR } });
    await expect(validar).resolves.toEqual({ ok: true, historico: true });
    const c = casoDe(b);
    expect(c.fase).toBe('Revisão concluída');
    expect(c.revisoes?.map((r) => r.acao)).toEqual(['devolvida', 'enviada', 'validada']);
    expect(c.revisoes?.[0]?.versao).not.toBe(c.revisoes?.[2]?.versao);
    expect(c.revisoes?.[2]?.versao).toBe(await revisionHash(c));
    expect(mocks.adminInsert).toHaveBeenCalledWith(expect.objectContaining({ owner_id: CONTA, approved_by: JUNIOR, kind: 'audit' }));
  });
});
