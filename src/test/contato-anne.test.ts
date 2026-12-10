// Pedido da equipe (04/12/2026): o nome que o cliente manda nomeia o contato e a consulta marcada pela Anne aplica a
// etiqueta "Atendimento inicial". Tudo no MANAGER ADV (o UltraMsg não renomeia contatos nem aplica etiquetas).
import { describe, expect, it, vi } from 'vitest';
import { alternarAtendimentoInicial, aplicarAtendimentoInicialAnne, registrarNomeInformado, temAtendimentoInicial } from '@/lib/atendimento/contato-anne';
import { nomeExibicaoContato } from '@/lib/atendimento/nomes-contatos';
import { nomeParaCliente } from '@/lib/atendimento/nome-cliente';
import { validarNome } from '@/lib/atendimento/ana-rules';
import { mesclarCampos } from '@/lib/casos';
import type { Conversa } from '@/lib/mock-data';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

const AGORA = new Date('2026-12-04T13:00:00.000Z');
const CONSULTA = '2026-12-07T13:00:00.000Z';
const base: Pick<Conversa, 'nome' | 'telefone' | 'nomePerfilWhatsApp' | 'nomeInformado' | 'atendimentoInicial'> = { nome: 'Mari 💕', telefone: '5511988887777', nomePerfilWhatsApp: 'Mari 💕' };

describe('nome informado pelo cliente', () => {
  it('guarda o nome validado com a mensagem de origem', () => {
    const c = registrarNomeInformado({ ...base }, validarNome('Maria Souza Lima'), 'msg-1', AGORA);
    expect(c.nomeInformado).toEqual({ nome: 'Maria Souza Lima', em: AGORA.toISOString(), mensagem: 'msg-1' });
    expect(c.nome).toBe('Mari 💕');
  });
  it('texto que não é nome (horário, saudação, número) não muda nada', () => {
    for (const t of ['14h', 'Hoje', 'boa tarde', '11 98888-7777', 'quero marcar consulta']) {
      const c = { ...base };
      expect(registrarNomeInformado(c, validarNome(t), 'msg', AGORA)).toBe(c);
    }
  });
  it('o mesmo nome não regrava; a correção do cliente substitui', () => {
    const c = registrarNomeInformado({ ...base }, 'Maria Souza', 'msg-1', AGORA);
    expect(registrarNomeInformado(c, 'Maria Souza', 'msg-2', AGORA)).toBe(c);
    expect(registrarNomeInformado(c, 'Maria Souza Lima', 'msg-2', AGORA).nomeInformado?.nome).toBe('Maria Souza Lima');
  });
  it('não decide o nome da lista (10/12/2026): salvo no WhatsApp do escritório = nome salvo; senão, o número', () => {
    const c = { ...base, nomeInformado: { nome: 'Maria Souza Lima', em: AGORA.toISOString(), mensagem: 'm' } };
    expect(nomeExibicaoContato(c, { telefone: c.telefone, perfil: 'Mari 💕' })).toBe('+55 11 98888-7777');
    expect(nomeExibicaoContato(c)).toBe('+55 11 98888-7777');
    expect(nomeExibicaoContato(c, { telefone: c.telefone, agenda: 'Maria (salvo no celular)', salvo: true })).toBe('Maria (salvo no celular)');
    expect(nomeExibicaoContato({ ...base }, { telefone: base.telefone, perfil: 'Mari 💕' })).toBe('+55 11 98888-7777');
    // O nome informado continua valendo para falar com o cliente (respostas prontas, saudações).
    expect(nomeParaCliente(c)).toBe('Maria Souza Lima');
  });
});

describe('etiqueta Atendimento inicial', () => {
  it('consulta marcada pela Anne para cliente novo aplica a etiqueta', () => {
    const c = aplicarAtendimentoInicialAnne({ ...base }, { inicio: CONSULTA }, 'novo', AGORA);
    expect(c.atendimentoInicial).toEqual({ ativa: true, em: AGORA.toISOString(), origem: 'anne', consulta: CONSULTA });
    expect(temAtendimentoInicial(c)).toBe(true);
  });
  it('cliente cadastrado (retorno de sexta) não recebe', () => {
    const c = { ...base };
    expect(aplicarAtendimentoInicialAnne(c, { inicio: CONSULTA }, 'cadastrado', AGORA)).toBe(c);
    expect(aplicarAtendimentoInicialAnne(c, { inicio: CONSULTA }, undefined, AGORA)).toBe(c);
  });
  it('remarcação não troca a etiqueta já aplicada', () => {
    const c = aplicarAtendimentoInicialAnne({ ...base }, { inicio: CONSULTA }, 'novo', AGORA);
    expect(aplicarAtendimentoInicialAnne(c, { inicio: '2026-12-08T13:00:00.000Z' }, 'novo', AGORA)).toBe(c);
  });
  it('depois que a equipe tira, a Anne não aplica de novo', () => {
    const tirada = alternarAtendimentoInicial(aplicarAtendimentoInicialAnne({ ...base }, { inicio: CONSULTA }, 'novo', AGORA), false, AGORA);
    expect(tirada.atendimentoInicial).toEqual({ ativa: false, em: AGORA.toISOString(), origem: 'equipe' });
    expect(temAtendimentoInicial(tirada)).toBe(false);
    expect(aplicarAtendimentoInicialAnne(tirada, { inicio: CONSULTA }, 'novo', AGORA)).toBe(tirada);
  });
  it('a equipe pode pôr à mão; repetir a mesma escolha não regrava', () => {
    const posta = alternarAtendimentoInicial({ ...base }, true, AGORA);
    expect(posta.atendimentoInicial).toEqual({ ativa: true, em: AGORA.toISOString(), origem: 'equipe' });
    expect(alternarAtendimentoInicial(posta, true, AGORA)).toBe(posta);
    const c = { ...base };
    expect(alternarAtendimentoInicial(c, false, AGORA)).toBe(c);
  });
});

describe('salvamento pelo navegador', () => {
  it('uma tela aberta antes não apaga o nome nem a etiqueta gravados pelo servidor', () => {
    const antes = { nome: 'Mari', etiquetaAcao: 'sem' };
    const depois = { nome: 'Mari', etiquetaAcao: 'AC' };
    const banco = { ...antes, nomeInformado: { nome: 'Maria Souza', em: 'x', mensagem: 'm' }, atendimentoInicial: { ativa: true, em: 'x', origem: 'anne' } };
    const salvo = mesclarCampos(antes, depois, banco);
    expect(salvo['nomeInformado']).toEqual(banco.nomeInformado);
    expect(salvo['atendimentoInicial']).toEqual(banco.atendimentoInicial);
    expect(salvo['etiquetaAcao']).toBe('AC');
  });
});
