import { describe, expect, it } from 'vitest';
import { autorAutomatico, diasDesde, gargalos, pessoaDoAutor, produtividade } from '@/lib/produtividade';

/**
 * A45 (09/12/2026): gargalos e produtividade no Painel, só com dados gravados. As definições são proposta para a Dra.
 */

const agora = new Date('2026-12-20T12:00:00.000Z');

describe('gargalos por etapa', () => {
  it('conta casos, o mais antigo e os parados há mais de 7 dias; caso sem data fica à parte', () => {
    const linhas = gargalos(
      [
        { pipeline: 3, etapaDesde: '2026-12-01T12:00:00.000Z' },
        { pipeline: 3, etapaDesde: '2026-12-18T12:00:00.000Z' },
        { pipeline: 3 },
        { pipeline: 5, etapaDesde: 'data ruim' },
        { pipeline: 0, etapaDesde: '2026-11-01T12:00:00.000Z' },
        { pipeline: 9, etapaDesde: '2026-11-01T12:00:00.000Z' },
      ],
      agora,
    );
    const coleta = linhas.find((l) => l.etapa === 3);
    expect(coleta).toMatchObject({ casos: 3, semData: 1, maisAntigoDias: 19, parados: 1 });
    expect(linhas.find((l) => l.etapa === 5)).toMatchObject({ casos: 1, semData: 1, maisAntigoDias: undefined, parados: 0 });
    // A entrada (etapa 0) e o fim (etapa 9) não são gargalo.
    expect(linhas.map((l) => l.etapa)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('dias nunca negativos (relógio adiantado em outra máquina)', () => {
    expect(diasDesde('2026-12-21T12:00:00.000Z', agora)).toBe(0);
  });
});

describe('produtividade por pessoa (30 dias)', () => {
  it('aprovações por tipo, mensagens da equipe e devoluções; fora da janela e sem autor não contam', () => {
    const linhas = produtividade(
      {
        aprovacoes: [
          { pessoa: 'Dra. Carolina', kind: 'checklist', em: '2026-12-10T10:00:00.000Z' },
          { pessoa: 'Dra. Carolina', kind: 'draft', em: '2026-12-11T10:00:00.000Z' },
          { pessoa: 'Dra. Carolina', kind: 'audit', em: '2026-12-12T10:00:00.000Z' },
          { pessoa: 'Dra. Carolina', kind: 'protocol', em: '2026-11-01T10:00:00.000Z' },
          { pessoa: '', kind: 'checklist', em: '2026-12-12T10:00:00.000Z' },
        ],
        mensagens: [
          { de: 'escritorio', autor: 'Fernando', dataHora: '2026-12-15T10:00:00.000Z' },
          { de: 'escritorio', autor: 'Fernando · checklist oficial', dataHora: '2026-12-16T10:00:00.000Z' },
          { de: 'escritorio', autor: 'Anne', dataHora: '2026-12-16T10:00:00.000Z' },
          { de: 'escritorio', autor: 'Envio automático', dataHora: '2026-12-16T10:00:00.000Z' },
          { de: 'cliente', autor: 'Maria', dataHora: '2026-12-16T10:00:00.000Z' },
          { de: 'escritorio', dataHora: '2026-12-16T10:00:00.000Z' },
        ],
        revisoes: [
          { porNome: 'Fernando', acao: 'enviada', em: '2026-12-14T10:00:00.000Z' },
          { porNome: 'Dra. Carolina', acao: 'devolvida', em: '2026-12-14T10:00:00.000Z' },
          { porNome: 'Dra. Carolina', acao: 'documentos', em: '2026-12-15T10:00:00.000Z' },
        ],
      },
      agora,
    );
    expect(linhas).toEqual([
      { pessoa: 'Dra. Carolina', checklist: 1, minuta: 1, auditoria: 1, protocolo: 0, mensagens: 0, devolucoes: 2 },
      { pessoa: 'Fernando', checklist: 0, minuta: 0, auditoria: 0, protocolo: 0, mensagens: 2, devolucoes: 0 },
    ]);
  });
  it('a Anne, as regras e o importado do celular não contam como pessoa (autores que o sistema grava)', () => {
    for (const a of ['Ana · assistente virtual', 'ANA', 'Anne', 'regra', 'Equipe · importado do WhatsApp', 'Envio automático']) expect(autorAutomatico(a)).toBe(true);
    for (const a of ['Fernando', 'Dra. Carolina', 'Ana Paula Souza', 'Anabela', 'Fernando · checklist oficial']) expect(autorAutomatico(a)).toBe(false);
    expect(pessoaDoAutor('Fernando · checklist oficial')).toBe('Fernando');
  });
});
