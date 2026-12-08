import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { avisoLiberado, chaveAvisoLocal, chaveAvisoProjuris, estadoAviso, idAvisoAndamento } from '@/lib/andamentos-aviso';
import { concluirEnvioEquipe, falharEnvioEquipe, reservarEnvioEquipe } from '@/lib/atendimento/envio-equipe';
import { processosDaPessoa } from '@/lib/projuris/painel-conversa';
import type { BaseProjuris } from '@/lib/projuris/base';
import type { Conversa, Mensagem } from '@/lib/mock-data';

/**
 * A30 (plano de 08/12/2026): a tela Andamentos mostra os andamentos da cópia do ProJuris e "Avisar o cliente" envia de
 * verdade, pelo envio da equipe, com id fixo por andamento. Antes o botão só simulava e dava erro com o canal ligado.
 */
const CASO = '11111111-1111-4111-8111-111111111111';
const conversa = (mensagens: Mensagem[] = []) => ({ id: CASO, nome: 'Ana', mensagens, agenteAna: {} }) as unknown as Conversa;
const msg = (id: string, extra: Partial<Mensagem>): Mensagem => ({ id, de: 'escritorio', texto: 'Aviso', hora: '10:00', dataHora: '2026-12-08T13:00:00.000Z', ...extra });

describe('A30: id do aviso', () => {
  it('é fixo para o mesmo andamento do mesmo caso, muda com o andamento ou o caso, e é aceito como UUID', () => {
    const a = idAvisoAndamento(CASO, chaveAvisoProjuris(10, 1));
    expect(idAvisoAndamento(CASO, chaveAvisoProjuris(10, 1))).toBe(a);
    expect(idAvisoAndamento(CASO, chaveAvisoProjuris(10, 2))).not.toBe(a);
    expect(idAvisoAndamento('22222222-2222-4222-8222-222222222222', chaveAvisoProjuris(10, 1))).not.toBe(a);
    expect(idAvisoAndamento(CASO, chaveAvisoLocal('mv1'))).not.toBe(a);
    for (const id of [a, idAvisoAndamento(CASO, chaveAvisoLocal('mv1'))]) expect(z.string().uuid().safeParse(id).success).toBe(true);
  });

  it('o envio da equipe com o mesmo id nunca manda o aviso duas vezes', () => {
    const id = idAvisoAndamento(CASO, chaveAvisoLocal('mv1'));
    const r1 = reservarEnvioEquipe(conversa(), { id, texto: 'Seu processo teve um andamento.', autor: 'Dra.', agora: new Date('2026-12-08T13:00:00Z') });
    expect(r1.acao).toBe('reservar');
    const enviada = concluirEnvioEquipe((r1 as { conversa: Conversa }).conversa, id, { status: 'enviada', canal: 'ultramsg', idExterno: 'x1' });
    expect(estadoAviso(enviada, id)).toMatchObject({ tipo: 'enviado', status: 'enviada' });
    expect(reservarEnvioEquipe(enviada, { id, texto: 'Outro texto', autor: 'Dra.', agora: new Date('2026-12-08T13:05:00Z') }).acao).toBe('jaEnviada');
  });
});

describe('A30: estado do aviso lido da conversa', () => {
  const id = idAvisoAndamento(CASO, chaveAvisoLocal('mv1'));
  it('nenhum, enviado (com entregue/lida), canal desligado e em andamento', () => {
    expect(estadoAviso(conversa(), id)).toEqual({ tipo: 'nenhum' });
    expect(estadoAviso(conversa([msg(id, { status: 'enviada' })]), id)).toEqual({ tipo: 'enviado', em: '2026-12-08T13:00:00.000Z', status: 'enviada' });
    expect(estadoAviso(conversa([msg(id, { status: 'lida' })]), id)).toMatchObject({ tipo: 'enviado', status: 'lida' });
    expect(estadoAviso(conversa([msg(id, { status: 'simulada' })]), id)).toMatchObject({ tipo: 'simulado' });
    expect(estadoAviso(conversa([msg(id, { envio: { estado: 'enviando', reservadoEm: '2026-12-08T13:00:00.000Z' } })]), id)).toEqual({ tipo: 'enviando' });
  });

  it('falha que pode ter saído trava o botão; falha certa libera "Tentar de novo" com o mesmo texto', () => {
    const base = conversa([msg(id, { texto: 'Texto revisado', envio: { estado: 'enviando', reservadoEm: '2026-12-08T13:00:00.000Z' } })]);
    const incerta = falharEnvioEquipe(base, id, 'Tempo esgotado.', true, new Date('2026-12-08T13:01:00Z'));
    expect(estadoAviso(incerta, id)).toEqual({ tipo: 'incerto', erro: 'Tempo esgotado.' });
    expect(avisoLiberado(estadoAviso(incerta, id))).toBe(false);
    const certa = falharEnvioEquipe(base, id, 'Número inválido.', false, new Date('2026-12-08T13:01:00Z'));
    expect(estadoAviso(certa, id)).toEqual({ tipo: 'falhou', erro: 'Número inválido.', texto: 'Texto revisado' });
    expect(avisoLiberado(estadoAviso(certa, id))).toBe(true);
    expect(avisoLiberado({ tipo: 'enviado', status: 'enviada' })).toBe(false);
    expect(avisoLiberado({ tipo: 'simulado' })).toBe(false);
  });

  it('mensagem do cliente com o mesmo id não conta como aviso', () => {
    expect(estadoAviso(conversa([msg(id, { de: 'cliente', status: 'enviada' })]), id)).toEqual({ tipo: 'nenhum' });
  });
});

describe('A30: andamentos da cópia com código e limite por processo', () => {
  const atuais = Array.from({ length: 12 }, (_, i) => ({ codigo: i + 1, data: `2026-11-${String(i + 1).padStart(2, '0')}`, descricao: `Andamento ${i + 1}`, privado: i === 11 }));
  const base: BaseProjuris = {
    lista: [], nomes: {}, semData: 0, em: '2026-12-08T13:00:00.000Z',
    processos: { '7': [{ codigoProcesso: 10, situacaoProcesso: { chave: 1, valor: 'Ativo' }, processoEnvolvidoSimplificadoWs: [{ codigoPessoaEnvolvido: 7, flagCliente: true }], segredoJustica: false }] },
  };
  const linhas = [{ codigo_processo: 10, ultimo_sucesso: '2026-12-08T12:00:00.000Z', erro: null, atuais }];
  it('aba do Atendimento: 3 mais recentes; tela Andamentos: até 10, sem os privados, com o código do ProJuris', () => {
    expect(processosDaPessoa(base, 7, linhas)[0]!.andamentos.map(a => a.codigo)).toEqual([11, 10, 9]);
    const dez = processosDaPessoa(base, 7, linhas, 10)[0]!.andamentos;
    expect(dez).toHaveLength(10);
    expect(dez[0]).toEqual({ codigo: 11, data: '11/11/2026', descricao: 'Andamento 11' });
    expect(dez.some(a => a.codigo === 12)).toBe(false);
  });
});

describe('A30: telas', () => {
  const ler = (p: string) => readFileSync(`src/${p}`, 'utf8');
  it('o aviso sai pelo envio da equipe, com id fixo e conferência; nada de simulação nem "demonstração"', () => {
    const aviso = ler('components/office/movement-notice.tsx');
    expect(aviso).toContain('enviar({ data: { conversaId: conversa.id, mensagemId: id, texto: text } })');
    expect(aviso).toContain('const id = alvo ? idAvisoAndamento(conversa.id, alvo.chave)');
    expect(aviso).toContain("disabled={busy || !text.trim() || !conferido}");
    expect(aviso).not.toContain('n8n');
    const tela = ler('components/office/movements.tsx');
    for (const f of ['Cliente avisado · demonstração', 'ProJuris / WhatsApp: demonstração', 'n8n']) expect(tela).not.toContain(f);
    expect(tela).toContain("queryKey: ['projuris-conversa', c.id, 10]");
    expect(ler('services/integracoes.ts')).not.toMatch(/enviarAvisoAndamento: \(p/);
  });
});
