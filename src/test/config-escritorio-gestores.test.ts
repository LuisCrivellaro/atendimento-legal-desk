import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { gestoresEntre } from '@/lib/atendimento/gestores.server';
import { configConsultaEscritorio } from '@/lib/atendimento/consulta-processual/fluxo.server';
import { destinatariosRelatorio, soConfigDeGestores } from '@/lib/atendimento/relatorio-advogado.server';
import { WHATSAPP_ENCAMINHAMENTO_PADRAO } from '@/lib/atendimento/secretaria/encaminhamento-config';

/**
 * Configurações que valem para o escritório inteiro (plano de 08/12/2026, A02). A tabela de áreas de trabalho aceita
 * gravação direta do próprio dono, então a chave da consulta processual, o número do responsável e a suspensão do
 * relatório só contam quando gravados por advogada sênior ou admin. A configuração que vale hoje não muda.
 */

const DRA = 'conta-dra';
const ATENDENTE = 'conta-atendente';
const papeis = [{ user_id: DRA, role: 'advogada_senior' }, { user_id: ATENDENTE, role: 'atendente' }];

/** Banco falso: devolve as linhas de `office_workspace` e de `user_roles` e anota as consultas feitas. */
function banco(workspaces: Record<string, unknown>[], opcoes: { falharPapeis?: boolean } = {}) {
  const consultas: string[] = [];
  const db = {
    from(tabela: string) {
      const filtros: unknown[] = [];
      const q = {
        select: () => q,
        in: (_campo: string, valores: unknown[]) => { filtros.push(...valores); return q; },
        then: (ok: (v: unknown) => unknown) => {
          consultas.push(tabela);
          if (tabela === 'user_roles') {
            if (opcoes.falharPapeis) return Promise.resolve({ data: null, error: { message: 'falha' } }).then(ok);
            return Promise.resolve({ data: papeis.filter(p => filtros.includes(p.user_id)), error: null }).then(ok);
          }
          return Promise.resolve({ data: workspaces, error: null }).then(ok);
        },
      };
      return q;
    },
  } as unknown as SupabaseClient<Database>;
  return { db, consultas };
}

const chave = (modo: string, alteradoEm: string) => ({ modo, telefonesTeste: [], janelaEquipeHoras: 24, alteradoPor: 'Alguém', alteradoEm });

describe('gestoresEntre', () => {
  it('devolve só advogada sênior e admin', async () => {
    const { db } = banco([]);
    expect([...(await gestoresEntre(db, [DRA, ATENDENTE]))!]).toEqual([DRA]);
  });
  it('lista vazia não consulta o banco', async () => {
    const { db, consultas } = banco([]);
    expect((await gestoresEntre(db, []))!.size).toBe(0);
    expect(consultas).toEqual([]);
  });
  it('falha na leitura dos papéis devolve null', async () => {
    const { db } = banco([], { falharPapeis: true });
    expect(await gestoresEntre(db, [DRA])).toBeNull();
  });
});

describe('chave da consulta processual', () => {
  const daDra = { owner_id: DRA, cfg: chave('revisao', '2026-12-05T10:00:00.000Z') };
  const estadoDra = { secretaria: { consultaProcessual: daDra.cfg } };

  it('gravação de uma conta atendente não muda a configuração que vale', async () => {
    const { db } = banco([daDra, { owner_id: ATENDENTE, cfg: chave('automatico', '2026-12-08T10:00:00.000Z') }]);
    const cfg = await configConsultaEscritorio(db, estadoDra, DRA);
    expect(cfg.modo).toBe('revisao');
  });
  it('a alteração mais recente de gestor continua valendo, como em 03/12', async () => {
    const outraGestora = 'conta-admin';
    papeis.push({ user_id: outraGestora, role: 'admin' });
    try {
      const { db } = banco([daDra, { owner_id: outraGestora, cfg: chave('automatico', '2026-12-08T10:00:00.000Z') }]);
      const cfg = await configConsultaEscritorio(db, estadoDra, DRA);
      expect(cfg).toMatchObject({ modo: 'automatico', origem: 'escritorio' });
    } finally {
      papeis.pop();
    }
  });
  it('a configuração própria de uma conta atendente vale como desligada', async () => {
    const estadoAtendente = { secretaria: { consultaProcessual: chave('automatico', '2026-12-08T10:00:00.000Z') } };
    const { db } = banco([{ owner_id: ATENDENTE, cfg: estadoAtendente.secretaria.consultaProcessual }]);
    const cfg = await configConsultaEscritorio(db, estadoAtendente, ATENDENTE);
    expect(cfg.modo).toBe('desligado');
  });
  it('falha na leitura dos papéis mantém o comportamento de falha de antes (vale a da conta)', async () => {
    const { db } = banco([daDra], { falharPapeis: true });
    const cfg = await configConsultaEscritorio(db, estadoDra, DRA);
    expect(cfg).toMatchObject({ modo: 'revisao', origem: 'propria' });
  });
});

describe('relatório do responsável', () => {
  const OUTRO_NUMERO = '5511988887777';
  const encaminhamento = { ativo: true, responsavel: 'Pessoa', whatsapp: OUTRO_NUMERO, relatorioAtivo: true, horarios: ['09:00'] };
  const suspensao = { instrucoesOperacionais: [{ id: 'i1', texto: 'Suspender o relatório do advogado', inicio: '2026-11-01T00:00:00.000Z', fim: null, status: 'ativa', regras: [{ tipo: 'suspender_automacao', automacao: 'relatorio_advogado' }] }] };
  const agora = new Date('2026-12-08T12:00:00.000Z');

  it('número gravado por conta atendente não recebe relatório; as conversas dela vão para o padrão', async () => {
    const ws = [{ owner_id: ATENDENTE, dados: { secretaria: { encaminhamento } } }];
    const { db } = banco([]);
    const { lista } = destinatariosRelatorio(await soConfigDeGestores(db, ws), agora);
    expect(lista.map(d => d.numero)).toEqual([WHATSAPP_ENCAMINHAMENTO_PADRAO]);
    expect([...lista[0]!.owners]).toEqual([ATENDENTE]);
  });
  it('número gravado pela Dra. continua recebendo', async () => {
    const ws = [{ owner_id: DRA, dados: { secretaria: { encaminhamento } } }];
    const { db } = banco([]);
    const { lista } = destinatariosRelatorio(await soConfigDeGestores(db, ws), agora);
    expect(lista.map(d => d.numero)).toContain(OUTRO_NUMERO);
  });
  it('suspensão gravada por conta atendente não suspende; a da Dra. suspende', async () => {
    const { db } = banco([]);
    const deAtendente = destinatariosRelatorio(await soConfigDeGestores(db, [{ owner_id: ATENDENTE, dados: suspensao }]), agora);
    expect(deAtendente.lista.map(d => d.numero)).toEqual([WHATSAPP_ENCAMINHAMENTO_PADRAO]);
    const daDra = destinatariosRelatorio(await soConfigDeGestores(db, [{ owner_id: DRA, dados: suspensao }]), agora);
    expect(daDra.lista).toEqual([]);
  });
  it('sem os papéis, o relatório não é montado', async () => {
    const { db } = banco([], { falharPapeis: true });
    await expect(soConfigDeGestores(db, [{ owner_id: DRA, dados: {} }])).rejects.toThrow('Papéis da equipe indisponíveis.');
  });
});
