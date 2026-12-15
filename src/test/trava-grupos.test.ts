// Trava de grupos (15/12/2026): o sistema só escreve em conversa individual e no grupo EQUIPE CS. A trava fica na última
// camada antes do UltraMsg, então vale mesmo quando quem chama erra o destino.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { destinoColetivo, ERRO_DESTINO_COLETIVO, grupoEquipeNaLista, GRUPO_EQUIPE } from '@/lib/atendimento/canais/grupos';
import { enviarArquivoUltramsg, enviarTextoGrupoEquipe, enviarTextoTesteAutorizado, enviarTextoUltramsg, enviarVozUltramsg } from '@/lib/atendimento/canais/ultramsg';

const CRED = { instancia: 'instance1', token: 'token-de-teste' };
const ENV = { ULTRAMSG_INSTANCE_ID: CRED.instancia, ULTRAMSG_TOKEN: CRED.token };
const CLIENTE = '5511999990001';
const COLETIVOS = ['120363041234567890@g.us', '120363041234567890', '5511999990001-1612345678@g.us', '5511999990001-1612345678', 'status@broadcast', '1612345678@broadcast', '120363041234567890@newsletter', ' 120363041234567890@G.US '];
const INDIVIDUAIS = [CLIENTE, `${CLIENTE}@c.us`, '+55 (11) 99999-0001', '+351 912 345 678', '447911123456@c.us', '(11) 99999-0001'];

const fetchMock = vi.fn();
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const envios = () => fetchMock.mock.calls.filter(c => String(c[0]).includes('/messages/'));
const corpoEnvio = (i = 0) => new URLSearchParams(String((envios()[i]?.[1] as RequestInit).body));

beforeEach(() => { fetchMock.mockReset(); fetchMock.mockImplementation(async () => json({ sent: 'true', id: 'x1' })); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('destino coletivo', () => {
  it.each(COLETIVOS)('%s é grupo, lista ou canal', v => expect(destinoColetivo(v)).toBe(true));
  it.each(INDIVIDUAIS)('%s é conversa individual', v => expect(destinoColetivo(v)).toBe(false));
});

describe('trava na camada de envio', () => {
  it.each(COLETIVOS)('nenhum tipo de mensagem sai para %s, mesmo com a entrada aberta', async destino => {
    const r = await Promise.all([
      enviarTextoUltramsg(destino, 'Olá', CRED, true),
      enviarTextoTesteAutorizado(destino, 'Olá', ENV),
      enviarArquivoUltramsg(destino, { tipo: 'documento', url: 'https://exemplo.test/a.pdf', nome: 'a.pdf' }, CRED, true),
      enviarArquivoUltramsg(destino, { tipo: 'imagem', url: 'https://exemplo.test/a.jpg', nome: 'a.jpg' }, CRED, true),
      enviarVozUltramsg(destino, 'https://exemplo.test/a.ogg', CRED, true),
    ]);
    expect(r.every(x => !x.ok)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a conversa individual continua saindo, com o número completo', async () => {
    const r = await enviarTextoUltramsg(`${CLIENTE}@c.us`, 'Olá', CRED, true);
    expect(r).toMatchObject({ ok: true });
    expect(corpoEnvio().get('to')).toBe(`+${CLIENTE}`);
    expect(corpoEnvio().get('body')).toBe('Olá');
  });

  it('o erro diz por que nada saiu', async () => {
    expect(await enviarTextoTesteAutorizado(COLETIVOS[0]!, 'Olá', ENV)).toEqual({ ok: false, erro: ERRO_DESTINO_COLETIVO });
  });
});

describe('grupo EQUIPE CS', () => {
  const EQUIPE = { id: '120363000000000001@g.us', name: GRUPO_EQUIPE };
  const comLista = (lista: unknown, status = 200) => fetchMock.mockImplementation(async (url: string) => (String(url).includes('/groups') ? json(lista, status) : json({ sent: 'true', id: 'g1' })));

  it('acha o grupo pelo nome exato nos formatos conhecidos da lista', () => {
    for (const lista of [[EQUIPE], { groups: [EQUIPE] }, { data: [EQUIPE] }, [{ id: EQUIPE.id, subject: GRUPO_EQUIPE }], [{ id: { _serialized: EQUIPE.id }, groupMetadata: { subject: GRUPO_EQUIPE } }], [{ ...EQUIPE, name: '  EQUIPE  CS ' }], [EQUIPE, EQUIPE]])
      expect(grupoEquipeNaLista(lista)).toEqual({ ok: true, id: EQUIPE.id });
  });

  it('nome parecido, contato individual com o mesmo nome e lista estranha não servem', () => {
    for (const nome of ['Equipe CS', 'EQUIPE CS 2', 'EQUIPE CS - Clientes', 'EQUIPE', 'CS', ''])
      expect(grupoEquipeNaLista([{ ...EQUIPE, name: nome }]), nome).toEqual({ ok: false, motivo: 'nao_encontrado' });
    expect(grupoEquipeNaLista([{ id: `${CLIENTE}@c.us`, name: GRUPO_EQUIPE }])).toEqual({ ok: false, motivo: 'nao_encontrado' });
    for (const corpo of [null, undefined, 'erro', { error: 'x' }, [null, 3, 'a']]) expect(grupoEquipeNaLista(corpo)).toEqual({ ok: false, motivo: 'nao_encontrado' });
    expect(grupoEquipeNaLista([EQUIPE, { ...EQUIPE, id: '120363000000000002@g.us' }])).toEqual({ ok: false, motivo: 'repetido' });
  });

  it('o aviso sai só para o EQUIPE CS, entre vários grupos', async () => {
    comLista([{ id: '120363000000000009@g.us', name: 'Família' }, EQUIPE, { id: '120363000000000008@g.us', name: 'EQUIPE CS - Clientes' }]);
    expect(await enviarTextoGrupoEquipe('Aviso interno', ENV, 'tarefa:1')).toMatchObject({ ok: true });
    expect(envios()).toHaveLength(1);
    expect(corpoEnvio().get('to')).toBe(EQUIPE.id);
    expect(corpoEnvio().get('body')).toBe('Aviso interno');
  });

  it.each([
    ['sem o grupo', [{ id: '120363000000000009@g.us', name: 'Família' }], 200],
    ['com dois grupos de mesmo nome', [EQUIPE, { ...EQUIPE, id: '120363000000000002@g.us' }], 200],
    ['com a lista recusada', { error: 'x' }, 500],
  ])('nada é enviado %s', async (_n, lista, status) => {
    comLista(lista, status);
    expect((await enviarTextoGrupoEquipe('Aviso interno', ENV)).ok).toBe(false);
    expect(envios()).toHaveLength(0);
  });

  it('nada é enviado sem credencial nem com a rede fora do ar, e o erro não traz o token', async () => {
    expect((await enviarTextoGrupoEquipe('Aviso', {})).ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValue(new Error(`falha em https://x/groups?token=${CRED.token}`));
    const r = await enviarTextoGrupoEquipe('Aviso', ENV);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(CRED.token);
  });
});
