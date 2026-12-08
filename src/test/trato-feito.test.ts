import { describe, expect, it } from 'vitest';
import { avisoProducao, comDocumentosBase, ehMensagemTratoFeito, faseTrato, parteNomePasta, pastaCliente, requisitosProducao, tratoFeitoOficial } from '@/lib/atendimento/trato-feito';

const base = (r: boolean) => ['RG ou CNH', 'CPF', 'Comprovante de endereço', 'E-mail'].map(nome => ({ nome, recebido: r }));
describe('Trato feito', () => {
  it('pasta segue a categoria RT', () => { expect(pastaCliente({ nome: 'Ana', atendimento: 'AT-1', etiquetaAcao: 'RT', mensagens: [] })).toBe('RT - Trabalhista/Ana – AT-1'); });
  // A19 (08/12/2026): "/" no nome criava subpastas no Drive.
  it('nome com barra, quebra de linha ou espaço repetido não cria subpasta', () => {
    expect(pastaCliente({ nome: 'Empresa S/A', atendimento: 'AT-1', etiquetaAcao: 'RT', mensagens: [] })).toBe('RT - Trabalhista/Empresa S-A – AT-1');
    expect(pastaCliente({ nome: 'Ana\\ Maria\n  Souza', atendimento: 'AT/1', etiquetaAcao: 'AC', mensagens: [] })).toBe('AC - Ação Cível/Ana- Maria Souza – AT-1');
    expect(pastaCliente({ nome: '  ', atendimento: '', etiquetaAcao: 'RT', mensagens: [] }).split('/')).toEqual(['RT - Trabalhista', 'Cliente sem nome – sem código']);
    expect(parteNomePasta('x'.repeat(300), 'p')).toHaveLength(150);
  });
  it('não duplica documentos já existentes', () => { expect(comDocumentosBase([{ nome: 'CPF', recebido: true }]).filter(d => d.nome === 'CPF')).toHaveLength(1); });
  it('pede base antes do contrato', () => { expect(faseTrato({ documentos: base(false), contrato: 'enviado' })).toBe('documentos_base'); });
  const pronto = { nome: 'Ana Souza', atendimento: 'X', cpf: '412.887.330-15', documentos: base(true), contrato: 'assinado' as const, pastaDrive: { id: 'p', url: 'u' } };
  it('sem contrato assinado não avisa Produção', () => { expect(avisoProducao({ ...pronto, contrato: 'enviado' })).toBeUndefined(); });
  it('com tudo juntado avisa a Dra.', () => { expect(avisoProducao(pronto)).toContain('Produção'); });
  // A20 (08/12/2026): o aviso aparecia com o checklist vazio, enquanto o painel do caso dizia que faltava.
  it('um indicador só: o aviso segue os requisitos do painel do caso', () => {
    for (const c of [pronto, { ...pronto, documentos: [] }, { ...pronto, pastaDrive: undefined }, { ...pronto, cpf: '' }, { ...pronto, documentos: base(false) }]) {
      expect(!!avisoProducao(c)).toBe(requisitosProducao(c).pronto);
    }
    expect(avisoProducao({ ...pronto, documentos: [] })).toBeUndefined();
  });
  it('mensagem oficial do Trato feito: só o texto montado com o nome do cadastro conta', () => {
    const oficial = tratoFeitoOficial('Rogério Teste');
    if (!oficial.ok) throw new Error('modelo T05 indisponível');
    const nome = () => 'Rogério Teste';
    expect(ehMensagemTratoFeito(oficial.texto, {}, undefined, nome)).toBe(true);
    expect(ehMensagemTratoFeito(`${oficial.texto}\nQualquer dúvida, me chame.`, {}, undefined, nome)).toBe(false);
    expect(ehMensagemTratoFeito('Olá! Pode mandar os documentos por aqui?', {}, undefined, nome)).toBe(false);
    expect(ehMensagemTratoFeito(oficial.texto, {}, undefined, () => undefined)).toBe(false);
  });
});

import { mensagemTratoFeito as msgTF } from '@/lib/atendimento/trato-feito';
describe('mensagem do TRATO FEITO', () => {
  it('usa o primeiro nome e o texto padrão', () => {
    const m = msgTF('MARIA DA SILVA');
    expect(m.startsWith('Oi, Maria! Tudo bem? 😊')).toBe(true);
    expect(m).toContain('📍 Comprovante de residência atualizado');
    expect(m.endsWith('Equipe CS Advocacia\ncarolinasantos.com.br')).toBe(true);
  });
  it('ignora o prefixo RT/AC do nome exibido', () => {
    expect(msgTF('RT - 00034 - LUIS FILIPE').startsWith('Oi, Luis!')).toBe(true);
  });
});
