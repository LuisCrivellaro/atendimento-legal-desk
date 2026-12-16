/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase, como nos demais testes de servidor. */
// Peças da proteção contra silêncio da Anne (15/12/2026), uma a uma: leitura do canal, aviso de banco fora do ar,
// reenvio conferido, vigia de mensagem sem resposta, resgate pelo WhatsApp e rastreio. O caminho inteiro está em
// anne-ponta-a-ponta-2026-12-15.test.ts. Registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md. Dados fictícios.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lerCanalAtivo } from '@/lib/atendimento/leitura-canal';
import { agendaDaAnneLigada } from '@/lib/atendimento/canal-envio';
import { enviarConferido, ErroEnvioNaoSaiu, esperasReenvio, falhaDoCanal } from '@/lib/atendimento/envio-conferido';
import { avisarBancoForaDoAr, avisoBancoRecente, INICIO_AVISO_BANCO, reiniciarAvisoBanco, textoAvisoBanco } from '@/lib/monitoramento/aviso-banco.server';
import { avisarSemResposta, situacaoSemResposta } from '@/lib/atendimento/sem-resposta';
import { aplicarResgate, chatsParaConferir, mensagensFaltando, numeroDoChat, type MensagemChat } from '@/lib/atendimento/resgate-mensagens';
import { resgatarMensagensWhatsApp } from '@/lib/atendimento/resgate-mensagens.server';
import { chaveMensagem, registroRastreio, resumoAuditoriaSemResposta } from '@/lib/atendimento/rastreio';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { detalheFalhaAgenda, ERRO_AGENDA_EM_USO, falhaAntesDeGravar } from '@/lib/atendimento/agenda-adiada';
import { relacionamentoAna } from '@/lib/atendimento/ana-relacionamento';
import { decidirCancelamentoAna } from '@/lib/atendimento/appointment-management';
import { soAgradecimentoInicial } from '@/lib/atendimento/atendimento-inicial';
import { codigoDeCasoNoNome } from '@/lib/atendimento/nomes-contatos';
import { conferirAcessoProjuris } from '@/lib/projuris/acesso.server';
import { ErroProjuris } from '@/lib/projuris/erros';
import { bancoEmMemoria } from './helpers/ambiente-anne';

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));

const NUMERO = '5588900000000';
/** Terça-feira, 15/12/2026, 10h em São Paulo. */
const AGORA = new Date('2026-12-15T13:00:00Z');
const ha = (min: number) => new Date(AGORA.getTime() - min * 60000).toISOString();
const msg = (id: string, de: 'cliente' | 'escritorio', min: number, extra: Partial<Mensagem> = {}): Mensagem => ({ id: `ultramsg:${NUMERO}:${id}`, de, texto: 'Olá', hora: '10:00', dataHora: ha(min), canal: 'ultramsg', ...extra } as Mensagem);
const conversa = (mensagens: Mensagem[], extra: object = {}): Conversa => ({ id: 'c1', nome: 'WhatsApp', modoIA: 'Automática', telefone: NUMERO, etapa: 'inicial', mensagens, timeline: [], documentos: [], processos: [], syncs: [], ...extra } as unknown as Conversa);

describe('leitura do canal', () => {
  const db = (respostas: (() => Promise<unknown>)[]) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => respostas.shift()!() }) }) }) }) as any;
  it('falha de leitura nunca é lida como "WhatsApp desligado"', async () => {
    const erro = async () => ({ data: null, error: { message: 'error code: 530' } });
    expect(await lerCanalAtivo(db([erro, erro]), { esperaMs: 0 })).toEqual({ ok: false, motivo: 'erro' });
    expect(await lerCanalAtivo(db([erro, async () => ({ data: { canal_ativo: 'ultramsg' }, error: null })]), { esperaMs: 0 })).toEqual({ ok: true, canal: 'ultramsg' });
    expect(await lerCanalAtivo(db([async () => { throw new Error('rede'); }, erro]), { esperaMs: 0 })).toEqual({ ok: false, motivo: 'erro' });
  });
  it('banco que não responde tem prazo', async () => {
    expect(await lerCanalAtivo(db([() => new Promise(() => undefined)]), { tentativas: 1, prazoMs: 5 })).toEqual({ ok: false, motivo: 'tempo' });
  });
});

describe('agenda da Anne', () => {
  it('com o WhatsApp ligado, oferece horário com o modo de teste verdadeiro, falso ou ausente', () => {
    for (const modo_teste of [true, false, null, undefined]) expect(agendaDaAnneLigada({ canal_ativo: 'ultramsg', modo_teste })).toBe(true);
    expect(agendaDaAnneLigada({ canal_ativo: 'telegram', modo_teste: true })).toBe(true);
    expect(agendaDaAnneLigada({ canal_ativo: 'desligado', modo_teste: false })).toBe(false);
    expect(agendaDaAnneLigada(null)).toBe(false);
  });
});

describe('reenvio conferido', () => {
  const recusa = () => Object.assign(new Error('recusado'), { code: 'envio_canal_falhou', erroProvedor: 'HTTP 500', ambiguo: false });
  const semResposta = () => Object.assign(new Error('rede'), { code: 'envio_canal_falhou', erroProvedor: 'Falha de comunicação', ambiguo: true });
  const base = { esperas: [0, 0], dormir: async () => undefined };
  it('recusa passageira: confere que não saiu e tenta de novo, até três vezes', async () => {
    const enviar = vi.fn().mockRejectedValueOnce(recusa()).mockResolvedValue({ ok: true });
    await expect(enviarConferido(enviar, { ...base, conferir: async () => ({ estado: 'ausente' }) })).resolves.toEqual({ ok: true });
    expect(enviar).toHaveBeenCalledTimes(2);
    const sempre = vi.fn().mockRejectedValue(recusa());
    await expect(enviarConferido(sempre, { ...base, conferir: async () => ({ estado: 'ausente' }) })).rejects.toBeInstanceOf(ErroEnvioNaoSaiu);
    expect(sempre).toHaveBeenCalledTimes(3);
  });
  it('sem resposta do UltraMsg: conta como enviada se a lista mostra; senão nunca reenvia', async () => {
    const enviar = vi.fn().mockRejectedValue(semResposta());
    await expect(enviarConferido(enviar, { ...base, conferir: async () => ({ estado: 'encontrada', idExterno: '77' }) })).resolves.toEqual({ encontrada: true, idExterno: '77' });
    await expect(enviarConferido(enviar, { ...base, conferir: async () => ({ estado: 'ausente' }) })).rejects.toThrow('rede');
    await expect(enviarConferido(enviar, { ...base, conferir: async () => { throw new Error('lista fora'); } })).rejects.toThrow('rede');
    expect(enviar).toHaveBeenCalledTimes(3);
  });
  it('erro que não é do canal (conversa assumida, texto bloqueado) sobe na hora, sem nova tentativa', async () => {
    const enviar = vi.fn().mockRejectedValue(Object.assign(new Error('assumida'), { code: 'ana_envio_bloqueado' }));
    const conferir = vi.fn();
    await expect(enviarConferido(enviar, { ...base, conferir })).rejects.toThrow('assumida');
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(conferir).not.toHaveBeenCalled();
    expect(falhaDoCanal(new Error('x'))).toBeUndefined();
    expect(esperasReenvio({})).toEqual([1500, 4000]);
  });
});

describe('aviso de banco fora do ar', () => {
  beforeEach(() => { reiniciarAvisoBanco(); vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  const fora = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: '530' } }) }) }) }) } as any;
  const env = { MANAGER_AVISO_ROTINAS_WHATSAPP: '5511911111111' };
  const deps = (o: object = {}) => ({ env, esperaMs: 0, agora: () => AGORA, listarEnvios: async () => ({ ok: true as const, corpo: { messages: [] } }), enviar: vi.fn(async () => ({ ok: true, id: '1' }) as any), ...o });
  it('avisa a equipe uma vez, pelo WhatsApp, sem depender do banco nem citar cliente', async () => {
    const d = deps();
    expect(await avisarBancoForaDoAr(fora, d)).toEqual({ situacao: 'enviado', enviados: 1 });
    expect(d.enviar).toHaveBeenCalledWith('5511911111111', textoAvisoBanco(AGORA));
    // As mensagens seguintes não repetem o aviso.
    expect((await avisarBancoForaDoAr(fora, d)).situacao).toBe('intervalo');
    reiniciarAvisoBanco();
    const jaSaiu = { listarEnvios: async () => ({ ok: true as const, corpo: { messages: [{ to: '5511911111111@c.us', body: `${INICIO_AVISO_BANCO} (…)`, status: 'sent', created_at: Math.floor(AGORA.getTime() / 1000) - 3600 }] } }) };
    expect((await avisarBancoForaDoAr(fora, deps(jaSaiu))).situacao).toBe('ja_avisado');
  });
  it('banco que voltou, número não configurado ou lista fora do ar: nada é enviado', async () => {
    const ok = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { canal_ativo: 'ultramsg' }, error: null }) }) }) }) } as any;
    const d = deps();
    expect((await avisarBancoForaDoAr(ok, d)).situacao).toBe('voltou');
    reiniciarAvisoBanco();
    expect((await avisarBancoForaDoAr(fora, { ...d, env: {} })).situacao).toBe('sem_numero');
    reiniciarAvisoBanco();
    expect((await avisarBancoForaDoAr(fora, { ...d, listarEnvios: async () => ({ ok: false as const, erro: 'x' }) })).situacao).toBe('nao_conferido');
    expect(d.enviar).not.toHaveBeenCalled();
    expect(avisoBancoRecente('texto', '5511911111111', AGORA)).toBeUndefined();
  });
});

describe('mensagem sem resposta', () => {
  it('cliente novo: a Anne responde até 24 h depois, das 8h às 20h; passou disso, aviso para a equipe', () => {
    expect(situacaoSemResposta(conversa([msg('A', 'cliente', 45)]), AGORA.getTime())).toMatchObject({ tipo: 'anne', motivo: 'cliente_novo' });
    expect(situacaoSemResposta(conversa([msg('A', 'cliente', 5)]), AGORA.getTime()).tipo).toBe('nenhuma');
    const madrugada = new Date('2026-12-15T06:00:00Z').getTime();
    expect(situacaoSemResposta(conversa([msg('A', 'cliente', 8 * 60)]), madrugada).tipo).toBe('esperar_horario');
    expect(situacaoSemResposta(conversa([msg('A', 'cliente', 26 * 60)]), AGORA.getTime())).toMatchObject({ tipo: 'equipe', motivo: 'nunca_assumida' });
  });
  it('quem já era atendido não recebe resposta atrasada: a equipe é avisada uma vez só', () => {
    const c = conversa([msg('A', 'escritorio', 600, { autor: 'Equipe' } as Partial<Mensagem>), msg('B', 'cliente', 90, { texto: 'Vocês receberam o documento?' })]);
    expect(situacaoSemResposta(c, AGORA.getTime())).toMatchObject({ tipo: 'equipe' });
    const avisada = avisarSemResposta(c, AGORA);
    expect(avisada.avisosEquipe).toHaveLength(1);
    expect(avisarSemResposta(avisada, AGORA)).toBe(avisada);
  });
  it('turno lido e encerrado sem resposta vira aviso; agradecimento, pausa, equipe e propaganda não', () => {
    const turno = (extra: object, m: Partial<Mensagem> = {}) => situacaoSemResposta(conversa([msg('A', 'cliente', 20, { texto: 'Quero saber da consulta', iaProcessada: true, iaExecucao: { estado: 'concluida', tentativas: 1, desde: ha(20) }, ...m } as Partial<Mensagem>)], extra), AGORA.getTime()).tipo;
    expect(turno({})).toBe('equipe');
    expect(turno({}, { texto: 'Muito obrigada!' })).toBe('nenhuma');
    expect(turno({ agenteAna: { humano: true } })).toBe('nenhuma');
    expect(turno({ modoIA: 'Desligada' })).toBe('nenhuma');
    expect(turno({}, { filtroComercial: true } as unknown as Partial<Mensagem>)).toBe('nenhuma');
    expect(turno({}, { iaExecucao: { estado: 'concluida', tentativas: 1, desde: ha(20), motivo: 'nao_pede_resposta' } } as Partial<Mensagem>)).toBe('nenhuma');
  });
});

describe('resgate pelo WhatsApp', () => {
  const chat = (id: string, min: number, body: string, fromMe = false): MensagemChat => ({ id: `${fromMe}_${NUMERO}@c.us_${id}`, fromMe, type: 'chat', body, timestamp: Math.floor((AGORA.getTime() - min * 60000) / 1000) } as MensagemChat);
  const janela = { desde: AGORA.getTime() - 24 * 3600000, ate: AGORA.getTime() - 3 * 60000, agora: AGORA };
  it('só o que falta: mensagem já gravada (pelo id, pela hora ou pelo texto) nunca entra de novo', () => {
    const c = conversa([
      msg('X', 'cliente', 60, { idExterno: `false_${NUMERO}@c.us_A1`, texto: 'um' } as Partial<Mensagem>),
      msg('Y', 'cliente', 50, { texto: 'dois' }), msg('Z', 'cliente', 40, { texto: 'três' }),
    ]);
    const lido = [chat('A1', 60, 'um'), chat('A2', 50, 'dois'), chat('A3', 43, 'três'), chat('A4', 30, 'quatro'), chat('A5', 1, 'agora mesmo')];
    expect(mensagensFaltando(lido, c, janela).mensagens.map(m => m.body)).toEqual(['quatro']);
  });
  it('resposta da equipe pelo celular durante a parada volta junto e deixa a conversa com a equipe', () => {
    const r = aplicarResgate(conversa([]), [chat('B1', 60, 'Preciso de ajuda'), chat('B2', 40, 'Oi! Já te ligo.', true)], NUMERO, janela);
    expect(r).toMatchObject({ escritorio: 1 });
    expect(r.conversa.mensagens.map(m => m.de)).toEqual(['cliente', 'escritorio']);
    expect(r.conversa.agenteAna?.humano).toBe(true);
    // Segunda passada: nada a gravar.
    expect(aplicarResgate(r.conversa, [chat('B1', 60, 'Preciso de ajuda'), chat('B2', 40, 'Oi! Já te ligo.', true)], NUMERO, janela).conversa).toBe(r.conversa);
  });
  it('grupo, lista e status ficam fora; com a hora do chat, só os que se mexeram', () => {
    expect(numeroDoChat({ id: '12036300000@g.us' })).toBeUndefined();
    expect(numeroDoChat({ id: 'status@broadcast' })).toBeUndefined();
    expect(numeroDoChat({ id: `${NUMERO}@c.us`, isGroup: true })).toBeUndefined();
    const t = (min: number) => Math.floor((AGORA.getTime() - min * 60000) / 1000);
    expect(chatsParaConferir([{ id: '5511911111111@c.us', last_time: t(10) }, { id: '5511922222222@c.us', last_time: t(5000) }, { id: '5511933333333@c.us', last_time: t(90) }], { desde: AGORA.getTime() - 2 * 3600000, depoisDeParada: false })).toEqual(['5511933333333', '5511911111111']);
  });
  it('leitura que falha não perde o chat da fila; a chave mestra desliga tudo', async () => {
    const banco = bancoEmMemoria({ atendimento_canal_config: [{ id: true, canal_ativo: 'ultramsg' }], office_workspace: [{ owner_id: 'dono', dados: { entradaWhatsApp: { ativa: true } } }], user_roles: [{ user_id: 'dono', role: 'advogada_senior' }], casos: [], atendimento_contatos_teste: [], ana_monitoramento: [] });
    const o = { env: {}, relogio: () => 0, listar: async () => [{ id: `${NUMERO}@c.us`, last_time: Math.floor(AGORA.getTime() / 1000) - 3600 }] };
    // Nenhum chat lido: a etapa do monitor aparece com falha, e o chat continua na fila.
    await expect(resgatarMensagensWhatsApp(banco.cliente, AGORA, { ...o, ler: async () => { throw new Error('fora'); } })).rejects.toThrow('indisponível');
    expect(banco.tabelas['ana_monitoramento']![0]!['estado'].fila).toHaveLength(1);
    const ler = vi.fn(async () => [chat('C1', 60, 'Olá, preciso de ajuda')]);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await resgatarMensagensWhatsApp(banco.cliente, AGORA, { ...o, ler })).toMatchObject({ resgatadas: 1, novas: 1 });
    expect(banco.tabelas['ana_monitoramento']![0]!['estado'].fila).toHaveLength(0);
    expect(await resgatarMensagensWhatsApp(banco.cliente, AGORA, { ...o, ler, env: { WHATSAPP_RESGATE_DESLIGADO: '1' } })).toEqual({ desligada: true });
    expect(ler).toHaveBeenCalledTimes(1);
  });
});

describe('rastreio', () => {
  it('a chave da mensagem nunca leva o telefone, e o detalhe não troca os campos fixos', () => {
    expect(chaveMensagem(`ultramsg:${NUMERO}:false_${NUMERO}@c.us_3EB0AA`)).toBe('3EB0AA');
    const r = registroRastreio({ etapa: 'recebida', motivo: 'cliente', mensagem: `false_${NUMERO}@c.us_3EB0AA`, detalhe: { evento: 'message_received', tipo: 'chat' } });
    expect(r).toMatchObject({ evento: 'anne_rastreio', etapa: 'recebida', mensagem: '3EB0AA', tipo: 'chat' });
    expect(JSON.stringify(r)).not.toContain(NUMERO);
  });
  it('turno adiado registra o status do ProJuris e onde o servidor rodou', () => {
    const r = Object.assign(new Request('http://localhost'), { cf: { colo: 'FRA', country: 'DE' } });
    expect(detalheFalhaAgenda({ tipo: 'autenticacao', status: 403 }, r, 'webhook')).toBe('HTTP 403 · webhook · servidor FRA/DE');
    expect(detalheFalhaAgenda({ tipo: 'tempo' }, undefined, 'recuperacao')).toBe('recuperacao');
  });
  it('motivo inesperado aparece no Log de auditoria; rotina (equipe atendendo, áudio, enviada) não', () => {
    expect(resumoAuditoriaSemResposta('envio_barrado')).toMatch(/^Mensagem sem resposta da Anne: /);
    expect(resumoAuditoriaSemResposta('terminou_sem_motivo_anotado')).toBeTruthy();
    for (const m of ['enviada', 'conversa_com_a_equipe', 'audio', 'triagem', 'outra_execucao', undefined]) expect(resumoAuditoriaSemResposta(m)).toBeUndefined();
  });
});

describe('casos reais de 15/12/2026 em produção', () => {
  const conversa = (textos: string[], o: Partial<Conversa> = {}) => ({ id: 'c', telefone: '5588900000000', etapa: 'inicial', timeline: [], mensagens: textos.map((texto, i) => ({ id: `ultramsg:5588900000000:${i}`, de: 'cliente', canal: 'ultramsg', texto, hora: '', dataHora: new Date().toISOString() })), ...o }) as unknown as Conversa;
  const FORA = { tipo: 'nao_encontrado' } as never;

  it('só falha anterior à gravação devolve o turno à recuperação', () => {
    for (const tipo of ['autenticacao', 'sem_permissao', 'tempo', 'indisponivel', 'limite'] as const) expect(falhaAntesDeGravar(new ErroProjuris(tipo, 'x', 403))).toMatchObject({ tipo });
    expect(falhaAntesDeGravar(new Error(ERRO_AGENDA_EM_USO))).toMatchObject({ tipo: 'em_uso' });
    for (const e of [new ErroProjuris('resposta', 'x', 200), new ErroProjuris('configuracao', 'x'), new Error('Reserva não confirmada no ProJuris (inconclusivo)'), undefined]) expect(falhaAntesDeGravar(e)).toBeUndefined();
  });
  it('a conferência antes de remarcar ou cancelar lê o compromisso de verdade; inexistente não é falta de acesso', async () => {
    const ok = async () => 'memoria', negado = async () => { throw new ErroProjuris('sem_permissao', 'x', 403, 'cloudflare FRA'); };
    await expect(conferirAcessoProjuris(ok, 'pj:321', negado)).resolves.toEqual({ tipo: 'sem_permissao', status: 403, diagnostico: 'cloudflare FRA' });
    await expect(conferirAcessoProjuris(ok, 'pj:321', async () => { throw new ErroProjuris('resposta', 'x', 404); })).resolves.toBeUndefined();
    await expect(conferirAcessoProjuris(ok, undefined, negado)).resolves.toBeUndefined();
  });
  it('código de caso no nome salvo identifica o cliente da casa', () => {
    for (const n of ['RT 001 - Fulana', 'AC 102 - Beltrana', 'Ac 203 Sicrana', 'AC - 304- Fulana', 'RT - 005 - BELTRANA', 'RT 06 + AC 407- Sicrano', 'AC 108 /409 - Fulana']) expect(codigoDeCasoNoNome(n)).toBe(true);
    for (const n of ['Fulana', 'Beltrano 31', 'Academia 24h', 'Dra. Fulana', '', undefined, '+55 11 90000-0000']) expect(codigoDeCasoNoNome(n)).toBe(false);
    const rel = (texto: string, salvo: boolean) => relacionamentoAna(conversa([texto]), '5588900000000', 'ultramsg', FORA, 0, salvo);
    expect(rel('Bom dia', true)).toMatchObject({ situacao: 'incerto', consultaInicial: false });
    expect(rel('Bom dia', false)).toMatchObject({ situacao: 'novo_lead', consultaInicial: true });
    expect(rel('Gostaria de agendar uma consulta gratuita', true).consultaInicial).toBe(true);
  });
  it('agradecimento abre conversa sem ser atendimento novo; cumprimento e pedido continuam sendo', () => {
    for (const t of ['Obrigado, ótima semana', 'Muito obrigada Dra', 'Tchau, até mais', 'Valeu 🙏']) expect(soAgradecimentoInicial(conversa([t]))).toBe(true);
    for (const t of ['Olá', 'Bom dia', 'Boa tarde, tudo bem?', 'Bom dia Dra Carolina', 'Obrigado por aceitar, quero uma consulta', '???', 'Olá! Obrigado pelo contato, gostaria de informações']) expect(soAgradecimentoInicial(conversa([t]))).toBe(false);
    expect(soAgradecimentoInicial(conversa(['Quero marcar uma consulta', 'Obrigada']))).toBe(false);
  });
  it('"Sim, pode cancelar" confirma; ressalva ou negativa não', () => {
    for (const t of ['Sim, pode cancelar', 'sim', 'Sim, por favor', 'Pode cancelar sim', 'Quero cancelar', 'Confirmo']) expect(decidirCancelamentoAna(t, true)).toBe('confirmar');
    expect(decidirCancelamentoAna('Não, vou manter', true)).toBe('manter');
    expect(decidirCancelamentoAna('Sim, mas queria ver outro dia antes', true)).not.toBe('confirmar');
    expect(decidirCancelamentoAna('Quero cancelar', false)).toBe('pedir');
  });
});
