import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { aplicarCopiasDrive, arquivosParaDrive, MAX_TENTATIVAS_DRIVE, pastaDrivePendente, precisaPdfStart, tipoDoArquivo } from '@/lib/atendimento/arquivos-drive';
import { sincronizarArquivosDrive, sincronizarPendentesDrive, type PortasDrive } from '@/lib/atendimento/arquivos-drive.server';

/** Arquivos do caso → "1- Start" no Drive (07/12/2026). Dados fictícios; banco, armazenamento e Drive em memória. */
const base = conversas[0] as Conversa;
const msg = (id: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id, de: 'cliente', texto: '', hora: '10:00', tipo: 'documento', arquivo: `${id}.pdf`, path: `owner-1/${base.id}/${id}/${id}.pdf`, salvoStart: true, ...extra });
const conversa = (extra: Partial<Conversa> = {}): Conversa => ({ ...base, mensagens: [], timeline: [], avisosEquipe: [], ...extra });
const agora = new Date('2026-12-07T15:00:00Z');

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0x20)]);

describe('tipo do arquivo recebido', () => {
  it('reconhece pelos bytes, mesmo com o tipo informado errado', () => {
    expect(tipoDoArquivo(bytes(0x25, 0x50, 0x44, 0x46), 'application/octet-stream')).toBe('application/pdf');
    expect(tipoDoArquivo(bytes(0xff, 0xd8, 0xff), '')).toBe('image/jpeg');
    const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0]);
    expect(tipoDoArquivo(heic, 'application/octet-stream', 'IMG_0001.HEIC')).toBe('image/heic');
    const mp4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom'), 0, 0, 0, 0]);
    expect(tipoDoArquivo(mp4, 'video/mp4')).toBe('video/mp4');
  });
  it('aceita DOCX/XLSX/DOC pelo tipo informado ou pela extensão, só com a estrutura certa', () => {
    const zip = bytes(0x50, 0x4b, 0x03, 0x04);
    expect(tipoDoArquivo(zip, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(tipoDoArquivo(zip, 'application/octet-stream', 'Contrato.docx')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(tipoDoArquivo(zip, '', 'planilha.xlsx')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(tipoDoArquivo(bytes(0xd0, 0xcf, 0x11, 0xe0), '', 'antigo.doc')).toBe('application/msword');
    expect(tipoDoArquivo(new TextEncoder().encode('Olá, segue a lista'), 'text/plain')).toBe('text/plain');
  });
  it('recusa executável, tipo informado sem os bytes correspondentes e formato fora da lista', () => {
    expect(tipoDoArquivo(bytes(0x4d, 0x5a), 'application/pdf', 'documento.pdf')).toBeUndefined();
    expect(tipoDoArquivo(new TextEncoder().encode('não é pdf'), 'application/pdf')).toBeUndefined();
    expect(tipoDoArquivo(bytes(0x50, 0x4b, 0x03, 0x04), 'application/msword')).toBeUndefined();
    expect(tipoDoArquivo(bytes(1, 2, 3), 'application/x-msdownload', 'setup.exe')).toBeUndefined();
  });
});

describe('arquivos que faltam no Drive', () => {
  it('inclui documentos, fotos, vídeos e registros da consulta; deixa de fora áudio, figurinha e o que já tem cópia', () => {
    const c = conversa({
      mensagens: [
        msg('doc'), msg('foto', { tipo: 'imagem', arquivo: 'foto.jpg' }), msg('video', { tipo: 'video', arquivo: 'video.mp4' }),
        msg('audio', { tipo: 'audio' }), msg('figura', { tipo: 'imagem', figurinha: true }), msg('copiado', { driveUrl: 'https://drive.google.com/file/d/x/view' }),
        msg('sem-arquivo', { path: undefined }),
      ],
      consulta: { duracao: '', resumo: '', transcricao: '', arquivos: [{ tipo: 'resumo', nome: 'resumo.txt', mime: 'text/plain', path: 'owner-1/c/consulta/r.txt', hash: 'h1', em: agora.toISOString(), por: 'Equipe' }] },
    });
    expect(arquivosParaDrive(c).map(a => a.id)).toEqual(['doc', 'foto', 'video', 'h1']);
    // Pasta recriada: o link antigo não vale mais.
    expect(arquivosParaDrive(c, true).map(a => a.id)).toContain('copiado');
  });
  it('usa o nome do arquivo guardado quando a mensagem só tem o marcador do WhatsApp', () => {
    const c = conversa({ mensagens: [msg('x', { arquivo: '[imagem recebido pelo WhatsApp]', path: 'owner-1/c/uuid/imagem_2026-12-07.jpg' })] });
    expect(arquivosParaDrive(c)[0]?.nome).toBe('imagem_2026-12-07.jpg');
  });
});

describe('resultado das cópias no caso', () => {
  const pasta = { id: 'pasta-nova', url: 'https://drive.google.com/drive/folders/pasta-nova' };
  it('grava o link, limpa a pendência e registra na linha do tempo', () => {
    const c = conversa({ mensagens: [msg('a', { pendenciaDrive: 'pendente', copiaDrive: { tentativas: 1 } })] });
    const r = aplicarCopiasDrive(c, { pasta, recriada: false, resultados: [{ id: 'a', origem: 'mensagem', url: 'https://drive.google.com/file/d/a/view' }], nomes: {}, restantes: 0 }, agora);
    expect(r.mensagens[0]).toMatchObject({ driveUrl: 'https://drive.google.com/file/d/a/view' });
    expect(r.mensagens[0]?.pendenciaDrive).toBeUndefined();
    expect(r.mensagens[0]?.copiaDrive).toBeUndefined();
    expect(r.driveSincronia).toEqual({ verificadoEm: agora.toISOString() });
    expect(r.timeline.at(-1)?.evento).toBe('Google Drive: 1 arquivo copiado para 1- Start');
  });
  it('falha conta tentativa e marca nova tentativa; na última vira aviso único para a equipe', () => {
    let c = conversa({ mensagens: [msg('a')] });
    for (let i = 1; i <= MAX_TENTATIVAS_DRIVE; i++) {
      c = aplicarCopiasDrive(c, { pasta, recriada: false, resultados: [{ id: 'a', origem: 'mensagem', erro: 'Google Drive recusou [500]' }], nomes: { 'mensagem:a': 'a.pdf' }, restantes: i < MAX_TENTATIVAS_DRIVE ? 1 : 0 }, agora);
      expect(c.mensagens[0]?.copiaDrive?.tentativas).toBe(i);
    }
    expect(c.mensagens[0]?.pendenciaDrive).toMatch(/copiar à mão/);
    expect(c.avisosEquipe?.filter(a => a.id === 'drive:mensagem:a')).toHaveLength(1);
    expect(c.driveSincronia?.proxima).toBeUndefined();
    expect(c.driveSincronia?.falhas).toBe(1);
    // Nova falha (botão da equipe) não duplica o aviso.
    c = aplicarCopiasDrive(c, { pasta, recriada: false, resultados: [{ id: 'a', origem: 'mensagem', erro: 'x' }], nomes: {}, restantes: 0 }, agora);
    expect(c.avisosEquipe?.filter(a => a.id === 'drive:mensagem:a')).toHaveLength(1);
  });
  it('pasta recriada: troca a pasta, tira links antigos e prepara de novo o PDF identificado', () => {
    const c = conversa({
      pastaDrive: { id: 'pasta-na-lixeira', url: 'x' },
      mensagens: [msg('a', { driveUrl: 'antigo', pdfStart: { id: 'p', url: 'antigo', nome: 'RG_abc.pdf', tipoDocumento: 'RG', descricao: 'RG', bytes: 10 }, analiseDocumento: { tipoDocumento: 'RG' } as never })],
    });
    const r = aplicarCopiasDrive(c, { pasta, recriada: true, resultados: [], nomes: {}, restantes: 1, esperaMs: 0 }, agora);
    expect(r.pastaDrive).toEqual(pasta);
    expect(r.mensagens[0]?.driveUrl).toBeUndefined();
    expect(r.mensagens[0]?.pdfStart).toBeUndefined();
    expect(precisaPdfStart(r.mensagens[0] as Mensagem)).toBe(true);
    expect(r.driveSincronia?.proxima).toBe(agora.toISOString());
    expect(r.timeline.some(t => /pasta anterior do cliente estava na lixeira/.test(t.evento))).toBe(true);
  });
  it('não refaz PDF quando a dúvida é do tipo do documento', () => {
    expect(precisaPdfStart(msg('a', { analiseDocumento: {} as never, pendenciaPdf: 'Identificação incerta: conferir o tipo antes de preparar o PDF.' }))).toBe(false);
    expect(precisaPdfStart(msg('a', { analiseDocumento: {} as never, pendenciaPdf: 'Pasta do cliente ainda não criada; original preservado para preparar o PDF em Start.' }))).toBe(true);
  });
});

function criarDb(c: Conversa) {
  let dados = JSON.parse(JSON.stringify(c)) as Conversa;
  let rev = 0;
  let escritas = 0;
  const db = {
    from() {
      let patch: { dados: Conversa } | undefined;
      const exec = () => {
        if (patch) { dados = JSON.parse(JSON.stringify(patch.dados)) as Conversa; rev++; escritas++; return { error: null, data: [{ id: c.id }] }; }
        return { error: null, data: { owner_id: 'owner-1', dados: JSON.parse(JSON.stringify(dados)) as Conversa, updated_at: String(rev) } };
      };
      const q = { select: () => q, eq: () => q, update: (v: { dados: Conversa }) => { patch = v; return q; }, single: async () => exec(), maybeSingle: async () => exec(), then: (res: (v: unknown) => unknown) => Promise.resolve(exec()).then(res) };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient<Database>, ler: () => dados, escritas: () => escritas };
}

function portas(o: { utilizavel?: boolean | 'erro'; falhaEnvio?: string[]; falhaPasta?: boolean } = {}) {
  const enviados: string[] = [];
  const pastas: string[] = [];
  const pdfs: string[] = [];
  const p: PortasDrive = {
    pastaUtilizavel: async () => { if (o.utilizavel === 'erro') throw new Error('Google Drive recusou a leitura da pasta do cliente [503].'); return o.utilizavel ?? true; },
    garantirPastaCliente: async caminho => { if (o.falhaPasta) throw new Error('Google Drive recusou a criação de pasta [503].'); pastas.push(caminho); return { id: 'pasta-nova', url: 'https://drive.google.com/drive/folders/pasta-nova' }; },
    enviarArquivo: async (pasta, nome, _mime, _b, documento) => {
      if (o.falhaEnvio?.includes(nome)) throw new Error('Google Drive recusou o envio do arquivo [500].');
      enviados.push(`${pasta}|${nome}${documento ? `|${documento.chave}` : ''}`);
      return { id: nome, url: `https://drive.google.com/file/d/${encodeURIComponent(nome)}/view` };
    },
    baixar: async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: 'application/pdf' }),
    prepararPdf: async (_caso, _owner, id) => { pdfs.push(id); },
  };
  return { p, enviados, pastas, pdfs };
}

describe('cópia ao Drive no servidor', () => {
  it('sem pasta do cliente não cria nada nem grava (a pasta nasce no Trato feito)', async () => {
    const { db, escritas } = criarDb(conversa({ mensagens: [msg('a')] }));
    const { p, enviados, pastas } = portas();
    expect(await sincronizarArquivosDrive(db, base.id, { portas: p, agora })).toEqual({ situacao: 'sem_pasta', pendentes: 1 });
    expect(enviados).toEqual([]); expect(pastas).toEqual([]); expect(escritas()).toBe(0);
  });
  it('Trato feito: cria a pasta e copia os arquivos recebidos antes, com o registro da consulta', async () => {
    const { db, ler } = criarDb(conversa({
      mensagens: [msg('a'), msg('b', { tipo: 'imagem', arquivo: 'foto.jpg' }), msg('audio', { tipo: 'audio' })],
      consulta: { duracao: '', resumo: '', transcricao: '', arquivos: [{ tipo: 'resumo', nome: 'r.txt', mime: 'text/plain', path: 'owner-1/c/consulta/r.txt', hash: 'h1', em: agora.toISOString(), por: 'Equipe', pendenciaDrive: 'pasta do Drive ainda não criada (Trato feito/assinatura): copiar depois' }] },
    }));
    const { p, enviados, pastas } = portas();
    const r = await sincronizarArquivosDrive(db, base.id, { criarPasta: true, portas: p, agora });
    expect(r).toMatchObject({ situacao: 'ok', copiados: 3, falharam: 0, restantes: 0, recriada: false });
    expect(pastas).toHaveLength(1);
    expect(enviados).toEqual(['pasta-nova|a.pdf', 'pasta-nova|foto.jpg', 'pasta-nova|Resumo da consulta - r.txt|consulta:h1']);
    const c = ler();
    expect(c.pastaDrive?.id).toBe('pasta-nova');
    expect(c.mensagens.filter(m => m.driveUrl).map(m => m.id)).toEqual(['a', 'b']);
    expect(c.consulta?.arquivos?.[0]?.driveUrl).toMatch(/^https:\/\/drive\.google\.com/);
    expect(c.consulta?.arquivos?.[0]?.pendenciaDrive).toBeUndefined();
  });
  it('pasta gravada na lixeira: arquivo novo cria outra e copia tudo de novo', async () => {
    const { db, ler } = criarDb(conversa({ pastaDrive: { id: 'pasta-na-lixeira', url: 'x' }, mensagens: [msg('antigo', { driveUrl: 'link-na-lixeira' }), msg('novo')] }));
    const { p, enviados } = portas({ utilizavel: false });
    const r = await sincronizarArquivosDrive(db, base.id, { portas: p, agora });
    expect(r).toMatchObject({ situacao: 'ok', recriada: true, copiados: 2 });
    expect(enviados).toEqual(['pasta-nova|antigo.pdf', 'pasta-nova|novo.pdf']);
    expect(ler().pastaDrive?.id).toBe('pasta-nova');
    expect(ler().mensagens.every(m => m.driveUrl?.startsWith('https://drive.google.com/file/'))).toBe(true);
  });
  it('conferência automática de caso antigo não recria pasta apagada: marca para a equipe decidir', async () => {
    const { db, ler } = criarDb(conversa({ pastaDrive: { id: 'pasta-na-lixeira', url: 'x' }, mensagens: [msg('a', { driveUrl: 'link-na-lixeira' })] }));
    const { p, pastas, enviados } = portas({ utilizavel: false });
    expect(await sincronizarArquivosDrive(db, base.id, { portas: p, agora, recriarPasta: false })).toEqual({ situacao: 'pasta_na_lixeira', pendentes: 1 });
    expect(pastas).toEqual([]); expect(enviados).toEqual([]);
    expect(ler().driveSincronia?.pastaNaLixeiraEm).toBe(agora.toISOString());
    expect(ler().driveSincronia?.proxima).toBeUndefined();
    expect(ler().pastaDrive?.id).toBe('pasta-na-lixeira');
  });
  it('Drive fora do ar na conferência da pasta: não cria pasta nova e agenda nova tentativa', async () => {
    const { db, ler } = criarDb(conversa({ pastaDrive: { id: 'pasta-1', url: 'x' }, mensagens: [msg('a')] }));
    const { p, pastas } = portas({ utilizavel: 'erro' });
    const r = await sincronizarArquivosDrive(db, base.id, { portas: p, agora });
    expect(r.situacao).toBe('drive_indisponivel');
    expect(pastas).toEqual([]);
    expect(ler().pastaDrive?.id).toBe('pasta-1');
    expect(Date.parse(ler().driveSincronia?.proxima ?? '')).toBeGreaterThan(agora.getTime());
  });
  it('falha no envio fica escrita no anexo, com nova tentativa; os outros arquivos seguem', async () => {
    const { db, ler } = criarDb(conversa({ pastaDrive: { id: 'pasta-1', url: 'x' }, mensagens: [msg('a'), msg('b')] }));
    const { p, enviados } = portas({ falhaEnvio: ['a.pdf'] });
    const r = await sincronizarArquivosDrive(db, base.id, { portas: p, agora });
    expect(r).toMatchObject({ situacao: 'ok', copiados: 1, falharam: 1, restantes: 1 });
    expect(enviados).toEqual(['pasta-1|b.pdf']);
    const a = ler().mensagens.find(m => m.id === 'a');
    expect(a?.pendenciaDrive).toMatch(/nova tentativa automática/);
    expect(a?.copiaDrive?.tentativas).toBe(1);
    expect(ler().driveSincronia?.proxima).toBeDefined();
  });
  it('arquivo que esgotou as tentativas só volta pelo botão da equipe', async () => {
    const { db } = criarDb(conversa({ pastaDrive: { id: 'pasta-1', url: 'x' }, mensagens: [msg('a', { copiaDrive: { tentativas: MAX_TENTATIVAS_DRIVE } })] }));
    const auto = portas();
    expect(await sincronizarArquivosDrive(db, base.id, { portas: auto.p, agora })).toMatchObject({ copiados: 0 });
    expect(auto.enviados).toEqual([]);
    const botao = portas();
    expect(await sincronizarArquivosDrive(db, base.id, { portas: botao.p, agora, incluirEsgotados: true })).toMatchObject({ copiados: 1 });
  });
  it('prepara o PDF identificado que esperava a pasta, reaproveitando a análise', async () => {
    const { db } = criarDb(conversa({ pastaDrive: { id: 'pasta-1', url: 'x' }, mensagens: [msg('a', { driveUrl: 'https://drive.google.com/file/d/a/view', analiseDocumento: {} as never, pendenciaPdf: 'Pasta do cliente ainda não criada; original preservado para preparar o PDF em Start.' })] }));
    const { p, pdfs, enviados } = portas();
    await sincronizarArquivosDrive(db, base.id, { portas: p, agora });
    expect(enviados).toEqual([]);
    expect(pdfs).toEqual(['a']);
    const semPdf = portas();
    await sincronizarArquivosDrive(db, base.id, { portas: semPdf.p, agora, prepararPdfs: false });
    expect(semPdf.pdfs).toEqual([]);
  });
});

describe('etapa do monitor', () => {
  it('lê só ids filtrados no banco (nova tentativa vencida e casos com pasta nunca conferidos), poucos por ciclo', async () => {
    const filtros: string[] = [];
    const db = {
      from() {
        const q = {
          select: () => q,
          lte: (col: string, v: string) => { filtros.push(`lte ${col} ${v}`); return q; },
          not: (col: string, op: string) => { filtros.push(`not ${col} ${op}`); return q; },
          is: (col: string) => { filtros.push(`is ${col}`); return q; },
          order: () => q,
          limit: (n: number) => { filtros.push(`limit ${n}`); return Promise.resolve({ error: null, data: [] }); },
        };
        return q;
      },
    };
    const r = await sincronizarPendentesDrive(db as unknown as SupabaseClient<Database>, agora);
    expect(r).toMatchObject({ casos: 0, aguardando: 0 });
    expect(filtros).toContain(`lte dados->driveSincronia->>proxima ${agora.toISOString()}`);
    expect(filtros).toContain('not dados->pastaDrive->>id is');
    expect(filtros).toContain('is dados->driveSincronia');
    expect(filtros.filter(f => f.startsWith('limit')).every(f => Number(f.split(' ')[1]) <= 5)).toBe(true);
  });
});

// A19 (08/12/2026): Trato feito conclui com o Drive fora; a pasta fica pendente e o monitor cria depois.
describe('pasta pendente quando o Drive não responde', () => {
  it('Trato feito com o Drive fora marca a pasta como pendente; a sincronização seguinte cria e copia', async () => {
    const { db, ler } = criarDb(conversa({ mensagens: [msg('a')] }));
    const fora = portas({ falhaPasta: true });
    expect((await sincronizarArquivosDrive(db, base.id, { criarPasta: true, portas: fora.p, agora })).situacao).toBe('drive_indisponivel');
    expect(ler().pastaDrive).toBeUndefined();
    expect(ler().driveSincronia?.pastaPendenteDesde).toBe(agora.toISOString());
    expect(Date.parse(ler().driveSincronia?.proxima ?? '')).toBeGreaterThan(agora.getTime());
    // Monitor de 5 min (sem criarPasta): a marca basta para criar.
    const volta = portas();
    const r = await sincronizarArquivosDrive(db, base.id, { portas: volta.p, agora: new Date(agora.getTime() + 10 * 60000) });
    expect(r).toMatchObject({ situacao: 'ok', copiados: 1 });
    expect(volta.pastas).toHaveLength(1);
    expect(ler().pastaDrive?.id).toBe('pasta-nova');
    expect(ler().driveSincronia?.pastaPendenteDesde).toBeUndefined();
  });

  it('pendente há mais de 1 hora: um aviso prioritário para a equipe, e o sistema segue tentando', async () => {
    const { db, ler } = criarDb(conversa({ mensagens: [msg('a')] }));
    const fora = portas({ falhaPasta: true });
    for (const m of [0, 30, 61, 70]) await sincronizarArquivosDrive(db, base.id, { criarPasta: m === 0, portas: fora.p, agora: new Date(agora.getTime() + m * 60000) });
    const avisos = (ler().avisosEquipe ?? []).filter(a => a.id.startsWith('drive-pasta:'));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ prioridade: true, tipo: 'anexo' });
    expect(avisos[0]!.texto).toContain('o sistema segue tentando');
    expect(ler().driveSincronia?.pastaPendenteDesde).toBe(agora.toISOString());
  });

  it('a marca guarda o início da primeira falha e pede a próxima tentativa já', () => {
    const p = pastaDrivePendente(undefined, '2026-12-08T10:00:00.000Z');
    expect(p).toMatchObject({ pastaPendenteDesde: '2026-12-08T10:00:00.000Z', proxima: '2026-12-08T10:00:00.000Z' });
    expect(pastaDrivePendente(p, '2026-12-08T11:00:00.000Z')).toMatchObject({ pastaPendenteDesde: '2026-12-08T10:00:00.000Z', proxima: '2026-12-08T11:00:00.000Z' });
  });
});
