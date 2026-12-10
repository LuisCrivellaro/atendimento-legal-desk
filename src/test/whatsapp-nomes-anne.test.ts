// Nome do cliente para a Anne e para os textos enviados ao cliente (10/12/2026): nunca o perfil do WhatsApp; nome
// salvo na agenda do escritório só na parte que é nome de pessoa (sem código nem anotação da equipe).
import { describe, expect, it, vi } from 'vitest';
import { nomeDoCaso, nomePessoaDaAgenda, nomeParaCliente, primeiroNome } from '@/lib/atendimento/nome-cliente';
import { nomeVerificado } from '@/lib/atendimento/biblioteca/selecao';
import { nomeConhecido } from '@/lib/atendimento/ana-contexto';
import { nomeDoContato } from '@/lib/atendimento/consulta-processual/fluxo';
import { fillReply } from '@/lib/respostas-prontas';
import { formatarTelefoneExibicao } from '@/lib/atendimento/telefone';
import type { Conversa } from '@/lib/mock-data';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

const TEL = '5511999990001';
const nova = (perfil?: string) => ({ nome: `WhatsApp ${formatarTelefoneExibicao(TEL)}`, telefone: TEL, origem: 'whatsapp', ...(perfil ? { nomePerfilWhatsApp: perfil } : {}) });
const antiga = (perfil: string) => ({ nome: perfil, telefone: TEL, origem: 'whatsapp' });
const resposta = (c: object, nomeCliente?: string) =>
  fillReply('Olá, {nome}! Recebemos seus documentos.', { atendimento: 'IA', documentos: [], ...c } as unknown as Parameters<typeof fillReply>[1], nomeCliente);

describe('parte do nome salvo que é nome de pessoa', () => {
  it.each([
    ['Maria Silva', 'Maria Silva'],
    ['Carlos – Trabalhista', 'Carlos'],
    ['Daiane – Cliente', 'Daiane'],
    ['439 – Tinia Regina', 'Tinia Regina'],
    ['0012 - Zé Carlos (INSS)', 'Zé Carlos'],
    ['Lead João Pereira', 'João Pereira'],
    ['Maria Silva cliente', 'Maria Silva'],
  ])('"%s" → "%s"', (salvo, nome) => expect(nomePessoaDaAgenda(salvo)).toBe(nome));

  it.each(['Maria / João', '439', 'Sim, está ótimo', 'Pode ser', 'Boa tarde', 'Quero marcar', 'Tudo bem', '', '👍'])('"%s" não dá nome', salvo => {
    expect(nomePessoaDaAgenda(salvo)).toBe('');
  });
});

describe('nome para falar com o cliente', () => {
  it('nunca usa o perfil do WhatsApp, nem em conversa antiga em que o nome do caso é o perfil', () => {
    for (const c of [nova('Princesinha 💕'), nova('João'), antiga('Família abençoada'), antiga('Maria Souza'), nova()]) {
      expect(nomeParaCliente(c)).toBe('');
      expect(nomeVerificado(c as unknown as Conversa)).toBeUndefined();
      expect(resposta(c)).toBe('Olá! Recebemos seus documentos.');
    }
  });

  it('usa o nome salvo só na parte de pessoa, sem código nem anotação', () => {
    expect(nomeVerificado(nova('Tinia') as unknown as Conversa, '439 – Tinia Regina')).toBe('Tinia');
    expect(nomeVerificado(nova('Carlinhos') as unknown as Conversa, 'Carlos – Trabalhista')).toBe('Carlos');
    expect(resposta(nova('Dai'), nomeParaCliente(nova('Dai'), 'Daiane – Cliente'))).toBe('Olá, Daiane! Recebemos seus documentos.');
    expect(nomeParaCliente(nova('Mari ❤️'), 'Maria Silva')).toBe('Maria Silva');
    // Nome salvo que não é de pessoa não vai ao cliente.
    expect(nomeParaCliente(nova('Perfil'), 'Maria / João')).toBe('');
  });

  it('ordem: registrado → ProJuris confirmado → informado → agenda → nome do caso que não é perfil', () => {
    const base = { ...antiga('Mari ❤️') };
    const agenda = 'Maria Santos';
    expect(nomeParaCliente({ ...base, agenteAna: { dados: { nome: 'Maria Registrada' } } }, agenda)).toBe('Maria Registrada');
    expect(nomeParaCliente({ ...base, agenteAna: { vinculoProjuris: { status: 'confirmado', nome: 'RT - 00100 - MARIA PROJURIS' } } }, agenda)).toBe('MARIA PROJURIS');
    expect(nomeParaCliente({ ...base, agenteAna: { vinculoProjuris: { status: 'pendente', nome: 'MARIA PROJURIS' } } }, agenda)).toBe('Maria Santos');
    expect(nomeParaCliente({ ...base, nomeInformado: { nome: 'Maria Informada' } }, agenda)).toBe('Maria Informada');
    expect(nomeParaCliente(base, agenda)).toBe('Maria Santos');
    expect(nomeParaCliente({ nome: 'Maria do Cadastro' })).toBe('Maria do Cadastro');
  });

  it('frases de conversa nunca viram nome, venham de onde vierem', () => {
    for (const frase of ['Sim, está ótimo', 'Pode ser', 'Boa tarde', 'Quero marcar', 'Tudo bem', 'Siim está ótimo']) {
      expect(nomeParaCliente({ ...nova(), agenteAna: { dados: { nome: frase } } }, frase)).toBe('');
      expect(nomeParaCliente({ ...nova(), nomeInformado: { nome: frase } })).toBe('');
    }
  });

  it('primeiro nome com inicial maiúscula e sem prefixo jurídico', () => {
    expect(primeiroNome('MARIA DA SILVA')).toBe('Maria');
    expect(primeiroNome('RT - 00100 - MARIA')).toBe('');
    expect(primeiroNome('Dra. Paula')).toBe('');
    expect(primeiroNome('')).toBe('');
  });
});

describe('nome do caso', () => {
  it('descarta o rótulo automático, o nome igual ao perfil e o nome de conversa antiga sem perfil guardado', () => {
    expect(nomeDoCaso(nova('Mari'))).toBe('');
    expect(nomeDoCaso({ nome: 'Mari ❤️', nomePerfilWhatsApp: 'Mari ❤️' })).toBe('');
    expect(nomeDoCaso(antiga('Mari ❤️'))).toBe('');
    expect(nomeDoCaso({ nome: 'x'.repeat(100), nomePerfilWhatsApp: 'x'.repeat(100) })).toBe('');
    expect(nomeDoCaso({ nome: 'Maria Silva', nomePerfilWhatsApp: 'Mari' })).toBe('Maria Silva');
    expect(nomeDoCaso({ nome: 'Maria Silva' })).toBe('Maria Silva');
  });

  it('a Anne e a consulta processual não usam o perfil guardado como nome do caso', () => {
    const c = { ...antiga('Maria Souza'), tipoClienteAgenda: 'cadastrado' } as unknown as Conversa;
    expect(nomeConhecido(c, 'ultramsg')).toBe('');
    expect(nomeDoContato(c)).toBeUndefined();
    const cadastrado = { nome: 'Maria do Cadastro', telefone: TEL, tipoClienteAgenda: 'cadastrado' } as unknown as Conversa;
    expect(nomeConhecido(cadastrado, 'ultramsg')).toBe('Maria do Cadastro');
  });
});
