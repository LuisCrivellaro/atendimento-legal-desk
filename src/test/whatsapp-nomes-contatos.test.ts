// Nomes dos contatos do WhatsApp (pedido da equipe, 10/12/2026). Regra: contato salvo no WhatsApp do escritório =
// nome salvo, exatamente como está; não salvo = número no formato do país. O nome de perfil nunca decide o nome
// mostrado. Registro em docs/WHATSAPP_NOMES_CONTATOS_2026-12-10.md.
import { describe, expect, it } from 'vitest';
import {
  aplicarSincronizacao, chaveContatoConversa, chaveNomeContato, exibicaoEhNumero, exibidorDaAgenda, fotoContatoValida,
  indexarNomesContatos, nomeExibicaoContato, nomeInternoSemAgenda, registrarFalhaSincronizacao, telefoneInternacional,
  type AgendaWhatsApp, type ContatoUltraNome,
} from '@/lib/atendimento/nomes-contatos';
import { formatarTelefoneExibicao } from '@/lib/atendimento/telefone';
import { matchesConversation } from '@/lib/atendimento';

type Conv = { nome?: string; telefone: string; origem?: string; nomePerfilWhatsApp?: string; nomeInformado?: { nome: string }; agenteAna?: { dados?: { nome?: string } } };
const EM = '2026-12-10T12:00:00.000Z';
const DEPOIS = '2026-12-10T12:20:00.000Z';

/** Conversa como o webhook cria hoje (rótulo automático + perfil guardado à parte). */
const nova = (telefone: string, perfil?: string): Conv => ({ nome: `WhatsApp ${formatarTelefoneExibicao(telefone)}`, telefone, origem: 'whatsapp', ...(perfil ? { nomePerfilWhatsApp: perfil } : {}) });
/** Conversa antiga (antes de 09/11): o nome do caso é o perfil e o perfil não foi guardado à parte. */
const antiga = (telefone: string, perfil: string): Conv => ({ nome: perfil, telefone, origem: 'whatsapp' });

function sincronizar(lista: ContatoUltraNome[], conversas: Conv[], anterior?: AgendaWhatsApp, em = EM, confirmarRemocoes = false) {
  const { contatos, ambiguos } = indexarNomesContatos(lista);
  const telefones: Record<string, string> = {};
  for (const c of conversas) telefones[chaveContatoConversa(c)] = telefoneInternacional(c);
  return aplicarSincronizacao(anterior, contatos, ambiguos, Object.keys(telefones), em, { origem: 'manual', confirmarRemocoes, telefones });
}
const exibe = (c: Conv, agenda: AgendaWhatsApp | undefined) => exibidorDaAgenda(agenda)(c);
const salvo = (tel: string, name: string, pushname?: string): ContatoUltraNome => ({ id: `${tel}@c.us`, isMyContact: true, name, ...(pushname ? { pushname } : {}) });
const naoSalvo = (tel: string, pushname?: string): ContatoUltraNome => ({ id: `${tel}@c.us`, isMyContact: false, ...(pushname ? { name: pushname, pushname } : {}) });

describe('regra definitiva: salvo = nome salvo; não salvo = número', () => {
  const casos: [string, string, string][] = [
    ['5511999990001', 'Maria Silva', 'Mari ❤️'],
    ['5511999990002', 'Carlos – Trabalhista', 'Carlinhos'],
    ['5511999990003', 'Daiane – Cliente', 'Dai'],
    ['5511999990004', '439 – Tinia Regina', 'Tinia'],
  ];
  it.each(casos)('%s salvo como "%s" (perfil "%s") aparece com o nome salvo, exatamente', (tel, nome, perfil) => {
    const conversas = [nova(tel, perfil), antiga(tel, perfil)];
    const { agenda } = sincronizar([salvo(tel, nome, perfil)], conversas);
    for (const c of conversas) expect(exibe(c, agenda)).toBe(nome);
  });

  it.each(['Princesinha 💕', 'João', 'Família abençoada', ''])('não salvo com perfil "%s" aparece como número', perfil => {
    const tel = '5511999990005';
    const { agenda } = sincronizar([naoSalvo(tel, perfil || undefined)], [nova(tel, perfil || undefined)]);
    expect(exibe(nova(tel, perfil || undefined), agenda)).toBe('+55 11 99999-0005');
    if (perfil) expect(exibe(antiga(tel, perfil), agenda)).toBe('+55 11 99999-0005');
  });

  it('nunca cai no perfil: sem agenda, sem registro ou com registro só de perfil, mostra o número', () => {
    const tel = '5511988887777';
    expect(nomeExibicaoContato(antiga(tel, 'Princesinha 💕'))).toBe('+55 11 98888-7777');
    expect(nomeExibicaoContato(nova(tel, 'Princesinha 💕'))).toBe('+55 11 98888-7777');
    expect(nomeExibicaoContato(nova(tel), { telefone: tel, perfil: 'Princesinha 💕' })).toBe('+55 11 98888-7777');
    // Nome informado na conversa e nome registrado pela Anne não mudam o nome de exibição (ficam na ficha).
    const informado: Conv = { ...nova(tel), nomeInformado: { nome: 'Maria Souza' }, agenteAna: { dados: { nome: 'Maria Souza' } } };
    expect(nomeExibicaoContato(informado)).toBe('+55 11 98888-7777');
  });

  it('mantém maiúsculas, acentos, emojis, sobrenomes e códigos do nome salvo', () => {
    for (const nome of ['JOÃO DA SILVA', 'Márcia 🌸 Conceição', 'Ana Beatriz de Oliveira Souza', '0012 – Zé (INSS)', 'Dr. Paulo — parceiro']) {
      const tel = '5521977776666';
      const { agenda } = sincronizar([salvo(tel, nome, 'Perfil')], [nova(tel)]);
      expect(exibe(nova(tel), agenda)).toBe(nome);
    }
  });

  it('só tira espaços das pontas e caracteres de controle; o miolo do nome salvo fica como está', () => {
    const tel = '5511977770000';
    const { agenda } = sincronizar([salvo(tel, '  Maria\u0000 Silva ')], [nova(tel)]);
    expect(exibe(nova(tel), agenda)).toBe('Maria Silva');
    const { agenda: duplo } = sincronizar([salvo(tel, 'Maria  Silva')], [nova(tel)]);
    expect(exibe(nova(tel), duplo)).toBe('Maria  Silva');
  });

  it('o número aparece no formato do país e o avatar sabe que é número', () => {
    expect(exibicaoEhNumero('+55 11 99999-0005')).toBe(true);
    expect(exibicaoEhNumero('439 – Tinia Regina')).toBe(false);
    expect(exibicaoEhNumero('Maria Silva')).toBe(false);
  });
});

describe('sincronização: mudanças, remoções e falhas', () => {
  const tel = '5511999990010';
  const c = nova(tel, 'Perfil');

  it('renomeação no WhatsApp troca o nome, com registro do antes e cópia do registro anterior', () => {
    const um = sincronizar([salvo(tel, 'Maria')], [c]);
    expect(um.resumo).toMatchObject({ novos: 1, renomeados: 0, salvos: 1 });
    const dois = sincronizar([salvo(tel, 'Maria Silva – Cliente')], [c], um.agenda, DEPOIS);
    expect(exibe(c, dois.agenda)).toBe('Maria Silva – Cliente');
    expect(dois.resumo).toMatchObject({ renomeados: 1, novos: 0 });
    const k = chaveContatoConversa(c);
    expect(dois.agenda.contatos[k]?.mudancas?.at(-1)).toEqual({ em: DEPOIS, de: 'Maria', para: 'Maria Silva – Cliente' });
    expect(dois.agenda.copiaAnterior).toEqual({ em: DEPOIS, contatos: { [k]: um.agenda.contatos[k] } });
  });

  it('contato apagado do WhatsApp volta a aparecer como número', () => {
    const um = sincronizar([salvo(tel, 'Maria Silva')], [c]);
    const dois = sincronizar([naoSalvo(tel, 'Mari')], [c], um.agenda, DEPOIS);
    expect(exibe(c, dois.agenda)).toBe('+55 11 99999-0010');
    expect(dois.resumo).toMatchObject({ removidos: 1, naoSalvos: 1, status: 'ok' });
    expect(dois.agenda.contatos[chaveContatoConversa(c)]?.mudancas?.at(-1)).toEqual({ em: DEPOIS, de: 'Maria Silva' });
  });

  it('cliente muda o perfil: o nome salvo continua, o perfil fica só como referência', () => {
    const um = sincronizar([salvo(tel, 'Maria Silva', 'Mari')], [c]);
    const dois = sincronizar([salvo(tel, 'Maria Silva', 'Mari 🌻 Deus é fiel')], [c], um.agenda, DEPOIS);
    expect(exibe(c, dois.agenda)).toBe('Maria Silva');
    expect(dois.agenda.contatos[chaveContatoConversa(c)]?.perfil).toBe('Mari 🌻 Deus é fiel');
    expect(dois.resumo).toMatchObject({ renomeados: 0, novos: 0 });
  });

  it('número fora da lista lida ou sem a marca de salvo fica como estava (leitura parcial não apaga nome)', () => {
    const um = sincronizar([salvo(tel, 'Maria Silva')], [c]);
    const ausente = sincronizar([salvo('5511900000000', 'Outro')], [c], um.agenda, DEPOIS);
    expect(exibe(c, ausente.agenda)).toBe('Maria Silva');
    expect(ausente.resumo.semConfirmacao).toBe(1);
    const semMarca = sincronizar([{ id: `${tel}@c.us`, name: 'Nome sem marca', pushname: 'Mari' }], [c], um.agenda, DEPOIS);
    expect(exibe(c, semMarca.agenda)).toBe('Maria Silva');
    const salvoSemNome = sincronizar([{ id: `${tel}@c.us`, isMyContact: true }], [c], um.agenda, DEPOIS);
    expect(exibe(c, salvoSemNome.agenda)).toBe('Maria Silva');
  });

  it('remoção em massa fica retida até a confirmação da equipe', () => {
    const tels = Array.from({ length: 10 }, (_, i) => `55119888800${String(i).padStart(2, '0')}`);
    const conversas = tels.map(t => nova(t));
    const um = sincronizar(tels.map((t, i) => salvo(t, `Cliente ${i} Souza`)), conversas);
    const lista2 = tels.map((t, i) => (i < 6 ? naoSalvo(t) : salvo(t, `Cliente ${i} Souza`)));
    const retida = sincronizar(lista2, conversas, um.agenda, DEPOIS);
    expect(retida.resumo).toMatchObject({ status: 'parcial', removidosRetidos: 6, removidos: 0 });
    expect(retida.resumo.motivo).toContain('nada foi removido');
    expect(retida.agenda.remocoesRetidas?.chaves).toHaveLength(6);
    for (const conv of conversas) expect(exibe(conv, retida.agenda)).toMatch(/Souza$/);
    const confirmada = sincronizar(lista2, conversas, retida.agenda, DEPOIS, true);
    expect(confirmada.resumo).toMatchObject({ status: 'ok', removidos: 6, removidosRetidos: 0 });
    expect(confirmada.agenda.remocoesRetidas).toBeUndefined();
    expect(conversas.filter(conv => exibicaoEhNumero(exibe(conv, confirmada.agenda)))).toHaveLength(6);
  });

  it('poucas remoções de uma vez não precisam de confirmação', () => {
    const tels = Array.from({ length: 10 }, (_, i) => `55119777700${String(i).padStart(2, '0')}`);
    const conversas = tels.map(t => nova(t));
    const um = sincronizar(tels.map(t => salvo(t, 'Fulano de Tal')), conversas);
    const dois = sincronizar(tels.map((t, i) => (i < 2 ? naoSalvo(t) : salvo(t, 'Fulano de Tal'))), conversas, um.agenda, DEPOIS);
    expect(dois.resumo).toMatchObject({ status: 'ok', removidos: 2 });
  });

  it('dois nomes salvos diferentes para o mesmo número: nenhum é escolhido e o anterior continua', () => {
    const um = sincronizar([salvo(tel, 'Maria Silva')], [c]);
    const dois = sincronizar([salvo(tel, 'A'), { id: `${tel}@s.whatsapp.net`, isMyContact: true, name: 'B' }], [c], um.agenda, DEPOIS);
    expect(exibe(c, dois.agenda)).toBe('Maria Silva');
    expect(dois.resumo.ambiguos).toBe(1);
  });

  it('falha de leitura não muda nenhum nome: só o resumo registra o erro', () => {
    const um = sincronizar([salvo(tel, 'Maria Silva')], [c]);
    const falha = registrarFalhaSincronizacao(um.agenda, DEPOIS, 'automatica', 'O UltraMsg não devolveu a agenda (HTTP 503).');
    expect(falha.contatos).toEqual(um.agenda.contatos);
    expect(falha.sincronizadoEm).toBe(EM);
    expect(falha.ultimaSincronizacao).toMatchObject({ status: 'erro', origem: 'automatica', erros: ['O UltraMsg não devolveu a agenda (HTTP 503).'] });
    expect(exibe(c, falha)).toBe('Maria Silva');
    expect(registrarFalhaSincronizacao(undefined, DEPOIS, 'manual', 'x').contatos).toEqual({});
  });

  it('conversa nova entra na agenda já na primeira leitura; contato sem conversa não é gravado', () => {
    const { agenda } = sincronizar([salvo(tel, 'Maria Silva'), salvo('5511900000001', 'Sem conversa')], [c]);
    expect(Object.keys(agenda.contatos)).toEqual([chaveContatoConversa(c)]);
    const semLeitura = sincronizar([], [c]);
    expect(semLeitura.agenda.contatos[chaveContatoConversa(c)]).toEqual({ telefone: tel });
    expect(exibe(c, semLeitura.agenda)).toBe('+55 11 99999-0010');
  });

  it('base antiga (registro sem a marca de salvo) continua mostrando o nome salvo; campo interno antigo é ignorado', () => {
    const k = chaveContatoConversa(c);
    const legado = { contatos: { [k]: { telefone: tel, agenda: 'Nome antigo da agenda', perfil: 'Perfil', interno: 'Apelido interno' } }, sincronizadoEm: '2026-11-09T10:00:00Z', ambiguos: 0 } as AgendaWhatsApp;
    expect(exibe(c, legado)).toBe('Nome antigo da agenda');
    const { agenda } = sincronizar([naoSalvo(tel)], [c], legado, DEPOIS);
    expect(exibe(c, agenda)).toBe('+55 11 99999-0010');
  });

  it('cópia anterior só muda quando algum nome muda', () => {
    const um = sincronizar([salvo(tel, 'Maria Silva')], [c]);
    const igual = sincronizar([salvo(tel, 'Maria Silva')], [c], um.agenda, DEPOIS);
    expect(igual.agenda.copiaAnterior).toEqual(um.agenda.copiaAnterior);
  });
});

describe('formatos de número e de id', () => {
  it('formata o número no padrão de cada país', () => {
    expect(formatarTelefoneExibicao('5511999990001')).toBe('+55 11 99999-0001');
    expect(formatarTelefoneExibicao('551133334444')).toBe('+55 11 3333-4444');
    expect(formatarTelefoneExibicao('15551234567')).toBe('+1 (555) 123-4567');
    expect(formatarTelefoneExibicao('351912345678')).toBe('+351 912 345 678');
    expect(formatarTelefoneExibicao('33612345678')).toBe('+33 6 12 34 56 78');
    expect(formatarTelefoneExibicao('447911123456')).toBe('+44 7911 123456');
    expect(formatarTelefoneExibicao('34612345678')).toBe('+34 612 34 56 78');
    expect(formatarTelefoneExibicao('393123456789')).toBe('+39 312 345 6789');
    expect(formatarTelefoneExibicao('5491123456789')).toBe('+54 9 11 2345-6789');
    expect(formatarTelefoneExibicao('123')).toBe('123');
  });

  it('número estrangeiro vindo do WhatsApp não ganha o 55 e casa com o id lido', () => {
    for (const tel of ['33612345678', '351912345678', '15551234567', '5491123456789']) {
      const c = nova(tel, 'Perfil');
      expect(chaveContatoConversa(c)).toBe(chaveNomeContato(`${tel}@c.us`));
      const { agenda } = sincronizar([salvo(tel, 'Cliente Exterior')], [c]);
      expect(exibe(c, agenda)).toBe('Cliente Exterior');
      expect(exibe(c, sincronizar([naoSalvo(tel)], [c]).agenda)).toBe(formatarTelefoneExibicao(tel));
    }
  });

  it('DDI, DDD e nono dígito convergem; países e DDDs diferentes não', () => {
    expect(chaveNomeContato('+55 (11) 99999-0001')).toBe(chaveNomeContato('11 9999-0001'));
    expect(chaveNomeContato('5521999990001')).not.toBe(chaveNomeContato('5511999990001'));
    expect(chaveNomeContato('4411999990001')).not.toBe(chaveNomeContato('5511999990001'));
    // Conversa cadastrada à mão, sem DDI, casa com o id do WhatsApp.
    expect(chaveContatoConversa({ telefone: '(11) 99999-0001' })).toBe(chaveContatoConversa(nova('5511999990001')));
  });

  it('aceita @c.us, @s.whatsapp.net e @lid com número; ignora grupos, a própria conta e ids sem número', () => {
    const r = indexarNomesContatos([
      { id: '5511999990001@s.whatsapp.net', isMyContact: true, name: 'Pelo s.whatsapp.net' },
      { id: '123456789012345@lid', number: '5511999990002', isMyContact: true, name: 'Pelo lid' },
      { id: '987654321@lid', isMyContact: true, name: 'Lid sem número' },
      { id: '120363000000@g.us', isGroup: true, name: 'Grupo' },
      { id: '5511999990003@c.us', isMe: true, name: 'Escritório' },
      { id: 'status@broadcast', name: 'Status' },
      { id: '5511999990004@c.us', number: '5511999990999', isMyContact: true, name: 'Número divergente' },
    ]);
    expect(r.contatos[chaveNomeContato('5511999990001@c.us')]?.agenda).toBe('Pelo s.whatsapp.net');
    expect(r.contatos[chaveNomeContato('5511999990002@c.us')]?.agenda).toBe('Pelo lid');
    expect(Object.keys(r.contatos)).toHaveLength(2);
  });

  it('só isMyContact: true faz do name um nome salvo', () => {
    const r = indexarNomesContatos([naoSalvo('5511999990001', 'Nunca chamar de agenda')]);
    const k = chaveNomeContato('5511999990001@c.us');
    expect(r.contatos[k]?.agenda).toBeUndefined();
    expect(r.contatos[k]?.salvo).toBe(false);
    expect(r.contatos[k]?.perfil).toBe('Nunca chamar de agenda');
  });

  it('registros repetidos do mesmo número não duplicam o contato; salvo vale sobre não salvo', () => {
    const x = salvo('5511999990001', 'Maria Silva');
    expect(Object.keys(indexarNomesContatos([x, x]).contatos)).toHaveLength(1);
    const r = indexarNomesContatos([naoSalvo('5511999990001', 'Mari'), { ...x, id: '5511999990001@s.whatsapp.net' }]);
    expect(r.contatos[chaveNomeContato('5511999990001@c.us')]).toMatchObject({ salvo: true, agenda: 'Maria Silva', perfil: 'Mari' });
  });

  it('duas conversas com o mesmo número usam um só registro', () => {
    const { agenda } = sincronizar([salvo('5511999990001', 'Maria Silva')], [nova('5511999990001'), { nome: 'Maria', telefone: '11 99999-0001' }]);
    expect(Object.keys(agenda.contatos)).toHaveLength(1);
    expect(exibe({ nome: 'Maria', telefone: '11 99999-0001' }, agenda)).toBe('Maria Silva');
  });
});

describe('nome de exibição em busca, textos internos e conversas sem WhatsApp', () => {
  it('nome exibido é pesquisável sem acento e o número continua pesquisável', () => {
    const tel = '5511999990001';
    const { agenda } = sincronizar([salvo(tel, 'Márcia trabalho')], [nova(tel)]);
    const c = { ...nova(tel), nome: exibe(nova(tel), agenda) } as unknown as Parameters<typeof matchesConversation>[0];
    expect(matchesConversation(c, 'marcia')).toBe(true);
    expect(matchesConversation(c, '99999')).toBe(true);
  });

  it('conversa sem número (cadastro manual) mostra o nome do caso', () => {
    expect(nomeExibicaoContato({ nome: 'Cliente Cadastrado', telefone: '' })).toBe('Cliente Cadastrado');
    expect(nomeExibicaoContato({ nome: 'WhatsApp (11) •••••-0001', telefone: '' })).toBe('Contato sem número');
  });

  it('textos internos sem agenda: nome registrado → nome do caso que não é perfil → número', () => {
    const tel = '5511999990001';
    expect(nomeInternoSemAgenda({ ...antiga(tel, 'Mari ❤️'), agenteAna: { dados: { nome: 'Maria Silva' } } })).toBe('Maria Silva');
    expect(nomeInternoSemAgenda({ nome: 'Maria Silva', telefone: tel })).toBe('Maria Silva');
    expect(nomeInternoSemAgenda(antiga(tel, 'Mari ❤️'))).toBe('+55 11 99999-0001');
    expect(nomeInternoSemAgenda(nova(tel, 'Mari ❤️'))).toBe('+55 11 99999-0001');
    // Resposta de conversa gravada como nome nunca vira nome.
    expect(nomeInternoSemAgenda({ ...nova(tel), agenteAna: { dados: { nome: 'Sim, está ótimo' } } })).toBe('+55 11 99999-0001');
  });
});

describe('foto do contato', () => {
  it('aceita só URL HTTPS devolvida pela UltraMsg', () => {
    expect(fotoContatoValida({ success: 'https://s3.amazonaws.com/x.jpg' })).toBe('https://s3.amazonaws.com/x.jpg');
    expect(fotoContatoValida({ error: "user don't have picture" })).toBe('');
    expect(fotoContatoValida({ success: 'http://x/y.jpg' })).toBe('');
  });
});
