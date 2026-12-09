import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MAX_FINAL_BYTES, newReview, revisionHash, revisionHashLegado, type CaseFile, type OfficeCase } from '@/lib/office';

/**
 * Travas jurídicas no servidor (plano de 08/12/2026, A43): `approveLegal` e `runLegalAI`.
 * Estes testes registram o que precisa continuar valendo quando as etapas e as aprovações forem corrigidas (A14/A15):
 * papel exigido, aprovação de checklist e minuta da versão atual, revisão pronta, auditoria humana antes do protocolo
 * e dados do protocolo externo. O erro do hash (A14) foi corrigido em 08/12/2026: o teste que o marcava virou `it`.
 */

const mocks = vi.hoisted(() => ({ legalAI: vi.fn(), adminInsert: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
    return builder;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/legal/ai.server', () => ({ legalAI: mocks.legalAI }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { from: () => ({ insert: (linha: unknown) => { mocks.adminInsert(linha); return Promise.resolve({ error: null }); } }) },
}));

import { approveLegal, runLegalAI } from '@/lib/office.functions';

const CASO = '0d6f4f1e-8a2b-4c6d-9e1f-2a3b4c5d6e7f';
const USUARIO = 'usuario-teste';
const arquivo: CaseFile = {
  id: 'f', nome: 'documento.pdf', path: `${USUARIO}/${CASO}/documento.pdf`, mime: 'application/pdf', bytes: 1000, hash: 'hash',
  revisado: true, contrato: false, classe: 'B', destino: 'copy',
  analise: { tipoDocumento: 'RG', itemChecklist: 'RG ou CNH', confianca: 'alta', nomeTitular: null, cpf: null, datas: [], detalhesCaso: [], observacoes: null },
};
const pronto: OfficeCase = {
  peticao: 'Minuta integral',
  arquivos: [arquivo],
  revisao: newReview().map(r => ({ ...r, status: 'SIM', constatacao: 'Conferido', localizacao: 'Documento, página 1' })),
  pendencias: [],
};

interface Cenario {
  papeis?: string[];
  status?: { checklist?: boolean; draft?: boolean };
  caso?: OfficeCase;
  auditorias?: { revision: string }[];
  erroAprovacaoMaterial?: string;
  /** A11: dona do caso (a conta do escritório); por padrão, a própria pessoa. */
  dono?: string;
  /** A27: base de teses, provas e conferência por área gravada na área de trabalho. */
  baseJuridica?: unknown;
}

/** Banco falso: só as consultas que `approveLegal` e `runLegalAI` fazem. */
function banco(c: Cenario) {
  const chamadas: { rpc: string[]; filtrosAprovacao: Record<string, unknown>[] } = { rpc: [], filtrosAprovacao: [] };
  const consulta = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    const resultado = () => {
      if (tabela === 'office_workspace') return { error: null, data: { dados: { casos: c.caso ? { [CASO]: c.caso } : {}, training: { instrucoes: '', exemplos: [] }, ...(c.baseJuridica ? { baseJuridica: c.baseJuridica } : {}) } } };
      if (tabela === 'casos') return { error: null, data: { id: CASO, owner_id: c.dono ?? USUARIO, nome: 'Cliente Fictício', dados: {} } };
      if (tabela === 'user_roles') return { error: null, data: (c.papeis ?? []).map(role => ({ role })) };
      if (tabela === 'legal_approvals') {
        chamadas.filtrosAprovacao.push({ ...filtros });
        const aceitas = filtros['revision'];
        return { error: null, data: (c.auditorias ?? []).filter(a => Array.isArray(aceitas) ? aceitas.includes(a.revision) : a.revision === aceitas).map((_, i) => ({ id: `a${i}` })) };
      }
      return { error: null, data: null };
    };
    const q = {
      select: () => q,
      eq: (campo: string, valor: unknown) => { filtros[campo] = valor; return q; },
      in: (campo: string, valores: unknown[]) => { filtros[campo] = valores; return q; },
      single: async () => resultado(),
      maybeSingle: async () => resultado(),
      then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => Promise.resolve(resultado()).then(ok, falha),
    };
    return q;
  };
  const supabase = {
    from: consulta,
    rpc: async (nome: string) => {
      chamadas.rpc.push(nome);
      if (nome === 'material_status') return { error: null, data: c.status ?? { checklist: true, draft: true } };
      if (nome === 'approve_material') return c.erroAprovacaoMaterial ? { error: { message: c.erroAprovacaoMaterial }, data: null } : { error: null, data: null };
      return { error: null, data: null };
    },
    storage: { from: () => ({ download: async () => ({ data: { size: 8, arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4').buffer }, error: null }) }) },
  };
  return { supabase, chamadas };
}

type Aprovar = (a: { data: { casoId: string; kind: 'audit' | 'protocol' | 'checklist' | 'draft' }; context: { supabase: unknown; userId: string } }) => Promise<{ ok: true }>;
type Rodar = (a: { data: { casoId: string; kind: 'petition' | 'audit' | 'training' }; context: { supabase: unknown; userId: string } }) => Promise<unknown>;
const aprovar = (c: Cenario, kind: 'audit' | 'protocol' | 'checklist' | 'draft') => {
  const b = banco(c);
  return { b, r: (approveLegal as unknown as Aprovar)({ data: { casoId: CASO, kind }, context: { supabase: b.supabase, userId: USUARIO } }) };
};
const rodar = (c: Cenario, kind: 'petition' | 'audit' | 'training') => {
  // A11: a IA jurídica é da equipe dos casos (quem é só atendente é barrado antes).
  const b = banco({ papeis: ['advogado_junior'], ...c });
  return { b, r: (runLegalAI as unknown as Rodar)({ data: { casoId: CASO, kind }, context: { supabase: b.supabase, userId: USUARIO } }) };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.legalAI.mockResolvedValue({ ok: true });
});

describe('runLegalAI: base jurídica da área (A27)', () => {
  const baseJuridica = {
    areas: { 'Civil / alimentos': { teses: [{ id: 't1', titulo: 'Tese de teste', quando: 'Quando houver holerite', fundamento: 'Norma de teste' }], provas: ['Holerites'], conferencia: ['Provas: Holerite do pai'] } },
    emVigor: { 'Civil / alimentos': 'v1' },
    versoes: [],
  };
  it('minuta recebe as teses e as provas aprovadas da área do caso, sem a conferência', async () => {
    const { r } = rodar({ caso: { ...pronto, area: 'Civil / alimentos' }, baseJuridica }, 'petition');
    await expect(r).resolves.toMatchObject({ conferenciaArea: [] });
    const contexto = JSON.parse((mocks.legalAI.mock.calls[0] as [string, string])[1]);
    expect(contexto.baseDaArea).toEqual({ teses: baseJuridica.areas['Civil / alimentos'].teses, provas: ['Holerites'] });
    expect(contexto.conferenciaDaArea).toBeUndefined();
  });
  it('auditoria recebe e devolve os itens de conferência da área', async () => {
    const { r } = rodar({ caso: { ...pronto, area: 'Civil / alimentos' }, baseJuridica }, 'audit');
    await expect(r).resolves.toMatchObject({ conferenciaArea: ['Provas: Holerite do pai'] });
    const contexto = JSON.parse((mocks.legalAI.mock.calls[0] as [string, string])[1]);
    expect(contexto.conferenciaDaArea).toEqual(['Provas: Holerite do pai']);
    expect(contexto.baseDaArea).toBeUndefined();
  });
  it('caso de outra área não recebe a base de Civil / alimentos', async () => {
    const { r } = rodar({ caso: { ...pronto, area: 'Trabalhista' }, baseJuridica }, 'petition');
    await r;
    const contexto = JSON.parse((mocks.legalAI.mock.calls[0] as [string, string])[1]);
    expect(contexto.baseDaArea).toEqual({ teses: [], provas: [] });
  });
});

describe('approveLegal: checklist e minuta', () => {
  it('aprova checklist e minuta só pela função do banco, que confere papel e material', async () => {
    const { b, r } = aprovar({}, 'checklist');
    await expect(r).resolves.toEqual({ ok: true });
    expect(b.chamadas.rpc).toEqual(['approve_material']);
  });
  it('recusa do banco chega à tela sem gravar aprovação', async () => {
    const { r } = aprovar({ erroAprovacaoMaterial: 'Checklist incompleto' }, 'draft');
    await expect(r).rejects.toThrow('Checklist incompleto');
    expect(mocks.adminInsert).not.toHaveBeenCalled();
  });
});

describe('approveLegal: auditoria humana', () => {
  it('exige checklist e minuta aprovados na versão atual', async () => {
    const { r } = aprovar({ papeis: ['advogado_junior'], caso: pronto, status: { checklist: true, draft: false } }, 'audit');
    await expect(r).rejects.toThrow('Checklist e minuta exigem aprovação jurídica');
    expect(mocks.adminInsert).not.toHaveBeenCalled();
  });
  it('atendente não valida a auditoria', async () => {
    const { r } = aprovar({ papeis: ['atendente'], caso: pronto }, 'audit');
    await expect(r).rejects.toThrow('Validação reservada ao Advogado Júnior ou à Advogada Sênior');
  });
  it('revisão incompleta ou pendência impede a validação', async () => {
    const { r } = aprovar({ papeis: ['advogado_junior'], caso: { ...pronto, pendencias: ['Procuração ausente'] } }, 'audit');
    await expect(r).rejects.toThrow('impedem a liberação');
  });
  it('júnior valida a versão pronta e a aprovação guarda a revisão atual', async () => {
    const { r } = aprovar({ papeis: ['advogado_junior'], caso: pronto }, 'audit');
    await expect(r).resolves.toMatchObject({ ok: true });
    expect(mocks.adminInsert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'audit', caso_id: CASO, approved_by: USUARIO, revision: await revisionHash(pronto) }));
  });
});

describe('approveLegal: confirmação do protocolo', () => {
  const comProtocolo: OfficeCase = { ...pronto, cnj: '0000000-00.2026.5.02.0001', recibo: 'Recibo 123', protocoloData: '2026-12-08' };
  it('só a advogada sênior confirma', async () => {
    const { r } = aprovar({ papeis: ['advogado_junior'], caso: comProtocolo }, 'protocol');
    await expect(r).rejects.toThrow('Confirmação reservada à Advogada Sênior');
  });
  it('sem auditoria humana da versão atual não confirma', async () => {
    const { r } = aprovar({ papeis: ['advogada_senior'], caso: comProtocolo, auditorias: [] }, 'protocol');
    await expect(r).rejects.toThrow('precisa de auditoria humana aprovada');
    expect(mocks.adminInsert).not.toHaveBeenCalled();
  });
  it('sem CNJ, recibo e data do protocolo externo não confirma', async () => {
    const { r } = aprovar({ papeis: ['advogada_senior'], caso: pronto, auditorias: [{ revision: await revisionHash(pronto) }] }, 'protocol');
    await expect(r).rejects.toThrow('Informe CNJ, data e recibo');
  });
  // A14 (08/12/2026): a auditoria é aprovada antes do protocolo externo, e o CNJ, o recibo e a data entram no caso depois.
  // O hash incluía esses campos, e a confirmação nunca encontrava a auditoria. Até a correção, este teste era `it.fails`.
  it('confirma depois de preencher CNJ, recibo e data na versão auditada', async () => {
    const auditada = await revisionHash(pronto);
    const { r } = aprovar({ papeis: ['advogada_senior'], caso: { ...comProtocolo, tribunal: 'TRT-2', vara: '1ª Vara', classe: 'Ação trabalhista' }, auditorias: [{ revision: auditada }] }, 'protocol');
    await expect(r).resolves.toEqual({ ok: true });
    expect(mocks.adminInsert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'protocol', revision: auditada }));
  });
  it('auditoria aprovada antes da A14 (conta antiga, com os dados do protocolo já preenchidos) continua valendo', async () => {
    const { r } = aprovar({ papeis: ['advogada_senior'], caso: comProtocolo, auditorias: [{ revision: await revisionHashLegado(comProtocolo) }] }, 'protocol');
    await expect(r).resolves.toEqual({ ok: true });
  });
  it('minuta ou revisão mudada depois da auditoria exige nova auditoria', async () => {
    const auditada = await revisionHash(pronto);
    for (const mudado of [{ ...comProtocolo, peticao: 'Minuta alterada' }, { ...comProtocolo, relatorio: 'Outro relatório' }, { ...comProtocolo, arquivos: [] }]) {
      const { r } = aprovar({ papeis: ['advogada_senior'], caso: mudado, auditorias: [{ revision: auditada }] }, 'protocol');
      await expect(r).rejects.toThrow(/precisa de auditoria humana aprovada|impedem a liberação/);
    }
  });
});

describe('runLegalAI: portão jurídico antes da IA', () => {
  it('minuta exige checklist aprovado', async () => {
    const { r } = rodar({ caso: pronto, status: { checklist: false, draft: false } }, 'petition');
    await expect(r).rejects.toThrow('Avanço bloqueado');
    expect(mocks.legalAI).not.toHaveBeenCalled();
  });
  it('auditoria por IA exige minuta aprovada', async () => {
    const { r } = rodar({ caso: pronto, status: { checklist: true, draft: false } }, 'audit');
    await expect(r).rejects.toThrow('Avanço bloqueado');
    expect(mocks.legalAI).not.toHaveBeenCalled();
  });
  it('teste do Treinamento não passa pelo portão nem lê arquivos do caso', async () => {
    const { b, r } = rodar({ caso: pronto, status: { checklist: false, draft: false } }, 'training');
    await expect(r).resolves.toEqual({ ok: true, naoLidos: [], conferenciaArea: [] });
    expect(b.chamadas.rpc).not.toContain('material_status');
    expect(mocks.legalAI.mock.calls[0]?.[4]).toEqual([]);
  });
  it('arquivo fora da pasta do próprio usuário e do caso não é lido', async () => {
    const alheio: CaseFile = { ...arquivo, id: 'g', nome: 'outro.pdf', path: `outra-conta/${CASO}/outro.pdf` };
    const { r } = rodar({ caso: { ...pronto, arquivos: [arquivo, alheio] } }, 'petition');
    await r;
    const [, contexto, , , midia] = mocks.legalAI.mock.calls[0] as [string, string, string, string, { nome: string }[]];
    expect(midia.map(m => m.nome)).toEqual(['documento.pdf']);
    expect(JSON.parse(contexto).limitacoes).toContain('outro.pdf: acesso indisponível');
  });
  it('arquivo acima de 10 MB não vai para a IA e fica como limitação', async () => {
    const grande: CaseFile = { ...arquivo, id: 'h', nome: 'grande.pdf', path: `${USUARIO}/${CASO}/grande.pdf`, bytes: MAX_FINAL_BYTES + 1024 * 1024 };
    const { r } = rodar({ caso: { ...pronto, arquivos: [grande] } }, 'petition');
    await r;
    const [, contexto] = mocks.legalAI.mock.calls[0] as [string, string];
    expect(JSON.parse(contexto).limitacoes[0]).toMatch(/grande\.pdf: não examinado/);
  });
});

/**
 * A11 (equipe com login próprio): o caso é da conta do escritório e cada pessoa aprova com o próprio login. A aprovação
 * fica presa ao caso (dona do caso) e guarda quem aprovou; a atendente não chega à IA jurídica.
 */
describe('A11: aprovação presa ao caso da conta do escritório', () => {
  const CONTA = 'conta-escritorio';
  const doEscritorio: OfficeCase = { ...pronto, arquivos: [{ ...arquivo, path: `${CONTA}/${CASO}/documento.pdf` }] };
  it('júnior aprova a auditoria de um caso do escritório: dona = conta, quem aprovou = o júnior', async () => {
    const { r } = aprovar({ papeis: ['advogado_junior'], caso: doEscritorio, dono: CONTA }, 'audit');
    await expect(r).resolves.toMatchObject({ ok: true });
    expect(mocks.adminInsert).toHaveBeenCalledWith(expect.objectContaining({ owner_id: CONTA, approved_by: USUARIO, kind: 'audit', caso_id: CASO }));
  });
  it('a confirmação do protocolo procura a auditoria na dona do caso', async () => {
    const caso: OfficeCase = { ...doEscritorio, cnj: '0000000-00.2026.5.02.0001', recibo: 'R1', protocoloData: '2026-12-08' };
    const { b, r } = aprovar({ papeis: ['advogada_senior'], caso, dono: CONTA, auditorias: [{ revision: await revisionHash(caso) }] }, 'protocol');
    await expect(r).resolves.toEqual({ ok: true });
    expect(b.chamadas.filtrosAprovacao[0]).toMatchObject({ owner_id: CONTA, kind: 'audit' });
    expect(mocks.adminInsert).toHaveBeenCalledWith(expect.objectContaining({ owner_id: CONTA, approved_by: USUARIO, kind: 'protocol' }));
  });
  it('a IA jurídica lê os arquivos da pasta da dona do caso', async () => {
    const { r } = rodar({ caso: doEscritorio, dono: CONTA }, 'petition');
    await r;
    const [, , , , midia] = mocks.legalAI.mock.calls[0] as [string, string, string, string, { nome: string }[]];
    expect(midia.map(m => m.nome)).toEqual(['documento.pdf']);
  });
  it('quem é só atendente não usa a IA jurídica', async () => {
    const { b, r } = rodar({ papeis: ['atendente'], caso: pronto }, 'petition');
    await expect(r).rejects.toThrow('Ação reservada à equipe jurídica');
    expect(mocks.legalAI).not.toHaveBeenCalled();
    expect(b.chamadas.rpc).not.toContain('material_status');
  });
});
