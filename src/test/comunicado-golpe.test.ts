import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { comMonitoramento } from './helpers/ana-monitoramento-memoria';
import {
  chaveEnvio, dentroDaJanela, ehTextoComunicado, enviosPermitidos, filtrarDestinos, historicoTemComunicado, ID_LINHA_CAMPANHA,
  iniciarCampanha, montarDestinos, novaCampanha, pausarOuRetomar, TEXTO_COMUNICADO, type Campanha, type EnvioContato,
} from '@/lib/atendimento/comunicado/comunicado';
import { executarComunicado, type PortasComunicado } from '@/lib/atendimento/comunicado/comunicado.server';
import type { ResultadoEnvio } from '@/lib/atendimento/canais/tipos';

/** Horário de São Paulo em 02/12/2026. */
const SP = (hhmm: string, dia = '2026-12-02') => new Date(`${dia}T${hhmm}:00-03:00`);

const ORIGINAL_COLADO = '⚠️ **COMUNICADO IMPORTANTE**\n\nOlá! Tudo bem? 😊\n\nIdentificamos pessoas se passando pela Dra. Carolina Santos por meio do WhatsApp.\n\nPedimos que **não realizem pagamentos, PIX ou transferências solicitados por outros números**, sem antes confirmar com o escritório.';

describe('comunicado de segurança: texto', () => {
  it('é o texto pedido, com o negrito do WhatsApp (um asterisco) e sem asteriscos duplos', () => {
    expect(TEXTO_COMUNICADO).not.toContain('**');
    expect(TEXTO_COMUNICADO).toContain('⚠️ *COMUNICADO IMPORTANTE*');
    expect(TEXTO_COMUNICADO).toContain('*não realizem pagamentos, PIX ou transferências solicitados por outros números*');
    expect(TEXTO_COMUNICADO).toContain('*este é o número oficial da CS Advocacia*');
    expect(TEXTO_COMUNICADO.trim().endsWith('carolinasantos.com.br')).toBe(true);
  });
  it('reconhece o comunicado com qualquer formatação (enviado à mão pelo celular) e nada além dele', () => {
    expect(ehTextoComunicado(TEXTO_COMUNICADO)).toBe(true);
    expect(ehTextoComunicado(ORIGINAL_COLADO)).toBe(true);
    expect(ehTextoComunicado('identificamos pessoas se passando pela dra carolina santos')).toBe(true);
    expect(ehTextoComunicado('Olá! Tudo bem? Sua consulta é amanhã às 14h.')).toBe(false);
    expect(ehTextoComunicado('')).toBe(false);
    expect(historicoTemComunicado([{ fromMe: false, body: TEXTO_COMUNICADO }])).toBe(false); // o cliente encaminhou: não conta
    expect(historicoTemComunicado([{ fromMe: true, body: 'Oi' }, { fromMe: true, body: ORIGINAL_COLADO }])).toBe(true);
    expect(historicoTemComunicado({ error: 'x' })).toBe(false);
  });
});

describe('comunicado de segurança: lista de contatos', () => {
  const chats = [
    { id: '5511911110000@c.us', name: 'Antiga', timestamp: 100 },
    { id: '120363000000@g.us', name: 'Grupo', isGroup: true, timestamp: 900 },
    { id: '5511922220000@c.us', name: 'Recente', timestamp: 800 },
    { id: '123456789012345@lid', timestamp: 700 },
    { id: 'status@broadcast', timestamp: 600 },
    { id: '5511900000000@c.us', name: 'Próprio número', timestamp: 500 },
    { id: '5511933330000@c.us', name: 'Bloqueado', timestamp: 300 },
  ];
  const contatos = [
    { id: '551122220000@c.us', isMyContact: true }, // mesmo contato de "Recente" sem o 9: não duplica
    { id: '5521944440000@c.us', isMyContact: true },
    { id: '5521955550000@c.us', isMyContact: false }, // não salvo na agenda: fica de fora
    { id: '5521966660000@c.us', isMyContact: true, isGroup: true },
  ];
  const { destinos, resumo } = montarDestinos({ chats, contatos, bloqueados: ['(11) 93333-0000'], proprio: '5511900000000' });

  it('conversas primeiro, da mais recente; depois só agenda; sem grupo, canal, status, @lid, próprio número nem duplicados', () => {
    expect(destinos.map(d => d.n)).toEqual(['5511922220000', '5511933330000', '5511911110000', '5521944440000']);
    expect(destinos.map(d => d.o)).toEqual(['c', 'c', 'c', 'a']);
    expect(destinos[1]).toMatchObject({ b: true });
    expect(resumo).toMatchObject({ total: 4, conversas: 3, soAgenda: 1, bloqueados: 1 });
  });
  it('as opções de quem recebe filtram a lista', () => {
    expect(filtrarDestinos(destinos, { incluirAgenda: false, incluirBloqueados: false })).toEqual(['5511922220000', '5511911110000']);
    expect(filtrarDestinos(destinos, { incluirAgenda: true, incluirBloqueados: false })).toEqual(['5511922220000', '5511911110000', '5521944440000']);
    expect(filtrarDestinos(destinos, { incluirAgenda: true, incluirBloqueados: true })).toHaveLength(4);
  });
  it('uma vez iniciada, a campanha não volta a ser iniciada', () => {
    const c = iniciarCampanha(novaCampanha(destinos, resumo, 'Dra. Carolina', SP('09:00')), { incluirAgenda: true, incluirBloqueados: false, porMinuto: 1 }, 'Dra. Carolina', SP('09:00'));
    expect(c).toMatchObject({ status: 'ativa', fila: ['5511922220000', '5511911110000', '5521944440000'], cursor: 0 });
    expect(() => iniciarCampanha(c, { incluirAgenda: true, incluirBloqueados: true, porMinuto: 1 }, 'x', SP('09:01'))).toThrow(/uma vez só/);
    expect(pausarOuRetomar(c, 'pausar', 'x', SP('09:02')).status).toBe('pausada');
  });
});

describe('comunicado de segurança: janela e ritmo', () => {
  it('só das 8h às 20h de São Paulo', () => {
    expect(dentroDaJanela(SP('07:59'))).toBe(false);
    expect(dentroDaJanela(SP('08:00'))).toBe(true);
    expect(dentroDaJanela(SP('19:59'))).toBe(true);
    expect(dentroDaJanela(SP('20:00'))).toBe(false);
  });
  it('1 por minuto: nada antes de 1 minuto do último; agendador atrasado não vira rajada (máximo 3)', () => {
    const base = { opcoes: { incluirAgenda: true, incluirBloqueados: false, porMinuto: 1 as const } };
    expect(enviosPermitidos(base, SP('09:00'))).toBe(1);
    expect(enviosPermitidos({ ...base, ultimoEnvioEm: SP('09:00').toISOString() }, new Date(SP('09:00').getTime() + 40000))).toBe(0);
    expect(enviosPermitidos({ ...base, ultimoEnvioEm: SP('09:00').toISOString() }, SP('09:01'))).toBe(1);
    expect(enviosPermitidos({ ...base, ultimoEnvioEm: SP('09:00').toISOString() }, SP('09:30'))).toBe(3);
    expect(enviosPermitidos({ ...base, ultimoEnvioEm: SP('09:00').toISOString(), proximoEnvioEm: SP('09:05').toISOString() }, SP('09:03'))).toBe(0);
    expect(enviosPermitidos({ opcoes: { ...base.opcoes, porMinuto: 2 }, ultimoEnvioEm: SP('09:00').toISOString() }, SP('09:01'))).toBe(2);
  });
});

// ---------------------------------------------------------------------------------------------------------------

function cenario(numeros: string[], opcoes: { agenda?: string[] } = {}) {
  const destinos = [...numeros.map(n => ({ n, o: 'c' as const })), ...(opcoes.agenda ?? []).map(n => ({ n, o: 'a' as const }))];
  const resumo = { total: destinos.length, conversas: numeros.length, soAgenda: opcoes.agenda?.length ?? 0, bloqueados: 0, bloqueadosSoAgenda: 0, ignorados: 0 };
  const campanha = iniciarCampanha(novaCampanha(destinos, resumo, 'Dra. Carolina', SP('08:30')), { incluirAgenda: true, incluirBloqueados: false, porMinuto: 1 }, 'Dra. Carolina', SP('08:30'));
  const base = { from: (t: string) => { throw new Error(`tabela inesperada: ${t}`); }, rpc: async () => ({ error: null }) };
  const m = comMonitoramento(base as unknown as SupabaseClient<Database>, [{ id: ID_LINHA_CAMPANHA, estado: campanha, verificado_em: campanha.atualizadaEm }]);
  const enviados: { n: string; ref: string }[] = [];
  const historicos = new Map<string, unknown[]>();
  const portas = {
    historico: vi.fn(async (n: string): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string; semConversa?: boolean }> => ({ ok: true, corpo: historicos.get(n) ?? [] })),
    enviar: vi.fn(async (n: string, _t: string, ref: string): Promise<ResultadoEnvio> => { enviados.push({ n, ref }); return { ok: true, idExterno: `id-${n}` }; }),
    listaProvedor: vi.fn(async (): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string }> => ({ ok: true, corpo: [] })),
  } satisfies PortasComunicado;
  const camp = () => m.linhas.get(ID_LINHA_CAMPANHA)?.estado as Campanha;
  const envio = (n: string) => m.linhas.get(chaveEnvio(n))?.estado as EnvioContato | undefined;
  const rodar = (agora: Date, extra: Parameters<typeof executarComunicado>[2] = {}) => executarComunicado(m.db, agora, { portas, canalAtivo: true, ...extra });
  return { ...m, enviados, historicos, portas, camp, envio, rodar };
}

describe('comunicado de segurança: envio (uma vez por contato)', () => {
  it('1 por minuto, na ordem; termina concluído e nunca repete', async () => {
    const s = cenario(['5511911110001', '5511911110002', '5511911110003']);
    await s.rodar(SP('09:00'));
    expect(s.enviados.map(e => e.n)).toEqual(['5511911110001']);
    await s.rodar(new Date(SP('09:00').getTime() + 30000)); // antes de 1 minuto: nada
    expect(s.enviados).toHaveLength(1);
    await s.rodar(SP('09:01'));
    await s.rodar(SP('09:02'));
    expect(s.enviados.map(e => e.n)).toEqual(['5511911110001', '5511911110002', '5511911110003']);
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { enviada: 3 } });
    expect(s.envio('5511911110002')).toMatchObject({ status: 'enviada', idExterno: 'id-5511911110002' });
    // Referência enviada ao provedor = chave do contato (para a conferência), sem dado do cliente além do telefone.
    expect(s.enviados[0]?.ref).toBe(chaveEnvio('5511911110001'));
    await s.rodar(SP('10:00'));
    expect(s.enviados).toHaveLength(3);
  });

  it('mesmo que a campanha volte para o início (falha ou erro de gravação), quem já tem registro não recebe de novo', async () => {
    const s = cenario(['5511911110001', '5511911110002']);
    await s.rodar(SP('09:00'));
    const c = s.camp();
    s.linhas.set(ID_LINHA_CAMPANHA, { id: ID_LINHA_CAMPANHA, estado: { ...c, cursor: 0, ultimoEnvioEm: undefined }, verificado_em: c.atualizadaEm });
    await s.rodar(SP('09:05'));
    await s.rodar(SP('09:06'));
    expect(s.enviados.map(e => e.n)).toEqual(['5511911110001', '5511911110002']);
  });

  it('mesmo contato com e sem o 9 na lista: uma mensagem só', async () => {
    const s = cenario(['5511922220000', '551122220000']);
    await s.rodar(SP('09:00'));
    await s.rodar(SP('09:01'));
    expect(s.enviados).toHaveLength(1);
  });

  it('quem já recebeu o comunicado pelo celular (outro envio, qualquer formatação) fica de fora', async () => {
    const s = cenario(['5511911110001', '5511911110002']);
    s.historicos.set('5511911110001', [{ fromMe: true, body: ORIGINAL_COLADO }]);
    await s.rodar(SP('09:00'));
    expect(s.enviados.map(e => e.n)).toEqual(['5511911110002']);
    expect(s.envio('5511911110001')).toMatchObject({ status: 'ja_tinha' });
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { enviada: 1, ja_tinha: 1 } });
  });

  it('sem resposta do WhatsApp (pode ter saído): nunca reenvia sem conferir; achou na lista do provedor → enviada', async () => {
    const s = cenario(['5511911110001', '5511911110002']);
    s.portas.enviar.mockImplementationOnce(async (n: string, _t: string, ref: string) => { s.enviados.push({ n, ref }); return { ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true } as never; });
    await s.rodar(SP('09:00'));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'incerta' });
    s.portas.listaProvedor.mockResolvedValueOnce({ ok: true, corpo: [{ id: 99, to: '+5511911110001', body: TEXTO_COMUNICADO, referenceId: chaveEnvio('5511911110001'), status: 'sent', created_at: Math.floor(SP('09:00').getTime() / 1000) }] });
    await s.rodar(SP('09:03'));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'enviada', idExterno: '99' });
    expect(s.enviados.filter(e => e.n === '5511911110001')).toHaveLength(1);
  });

  it('incerta e o provedor + a conversa confirmam que não saiu: tenta de novo (uma vez)', async () => {
    const s = cenario(['5511911110001']);
    s.portas.enviar.mockImplementationOnce(async (n: string, _t: string, ref: string) => { s.enviados.push({ n, ref }); return { ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true } as never; });
    await s.rodar(SP('09:00'));
    await s.rodar(SP('09:03')); // conferência: lista vazia (cobre o período) e histórico sem o comunicado
    expect(s.envio('5511911110001')).toMatchObject({ status: 'retentar' });
    await s.rodar(SP('09:04'));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'enviada', tentativas: 2 });
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { enviada: 1, incerta: 0 } });
  });

  it('incerta sem como conferir: depois de 5 conferências vira "conferir no celular", nunca reenvio', async () => {
    const s = cenario(['5511911110001']);
    s.portas.enviar.mockImplementationOnce(async () => ({ ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }));
    await s.rodar(SP('09:00'));
    s.portas.listaProvedor.mockResolvedValue({ ok: false, erro: 'fora do ar' });
    s.portas.historico.mockResolvedValue({ ok: false, erro: 'fora do ar' });
    for (let i = 1; i <= 6; i++) await s.rodar(new Date(SP('09:00').getTime() + i * 3 * 60000));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'nao_confirmada' });
    expect(s.portas.enviar).toHaveBeenCalledTimes(1);
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { nao_confirmada: 1, incerta: 0 } });
  });

  it('falha temporária (WhatsApp ocupado): espera 5 min, vai para o fim da fila e tenta até 3 vezes', async () => {
    const s = cenario(['5511911110001', '5511911110002']);
    s.portas.enviar.mockImplementationOnce(async () => ({ ok: false, erro: 'UltraMsg recusou o envio (HTTP 503).' }));
    await s.rodar(SP('09:00'));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'retentar', tentativas: 1 });
    await s.rodar(SP('09:02')); // dentro da espera de 5 min: nada sai
    expect(s.portas.enviar).toHaveBeenCalledTimes(1);
    await s.rodar(SP('09:05'));
    await s.rodar(SP('09:06'));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'enviada', tentativas: 2 });
    expect(s.envio('5511911110002')).toMatchObject({ status: 'enviada' });
    expect(s.camp().status).toBe('concluida');
  });

  it('número recusado de vez (HTTP 400): falhou, não repete, segue a fila', async () => {
    const s = cenario(['5511911110001', '5511911110002']);
    s.portas.enviar.mockImplementationOnce(async () => ({ ok: false, erro: 'UltraMsg recusou o envio (HTTP 400).' }));
    await s.rodar(SP('09:00'));
    await s.rodar(SP('09:01'));
    expect(s.envio('5511911110001')).toMatchObject({ status: 'falhou' });
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { falhou: 1, enviada: 1 } });
    expect(s.camp().erros[0]?.telefone).toBe('••••0001');
  });

  it('histórico ilegível: não envia (poderia repetir); depois de 3 tentativas fica para conferir', async () => {
    const s = cenario(['5511911110001']);
    s.portas.historico.mockResolvedValue({ ok: false, erro: 'HTTP 500' });
    for (const h of ['09:00', '09:06', '09:12', '09:18']) await s.rodar(SP(h));
    expect(s.portas.enviar).not.toHaveBeenCalled();
    expect(s.envio('5511911110001')).toMatchObject({ status: 'nao_conferido' });
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { nao_conferido: 1 } });
  });

  it('contato só da agenda sem conversa no WhatsApp: o "não há conversa" do provedor não impede o envio', async () => {
    const s = cenario([], { agenda: ['5521944440000'] });
    s.portas.historico.mockResolvedValue({ ok: false, erro: 'sem lista', semConversa: true });
    await s.rodar(SP('09:00'));
    expect(s.enviados.map(e => e.n)).toEqual(['5521944440000']);
  });

  it('não envia fora do horário, pausado, com o WhatsApp desligado no Manager ou desconectado', async () => {
    const s = cenario(['5511911110001']);
    expect(await s.rodar(SP('07:30'))).toMatchObject({ pulado: expect.stringMatching(/fora do horário/) });
    expect(await s.rodar(SP('20:10'))).toMatchObject({ pulado: expect.stringMatching(/fora do horário/) });
    expect(await s.rodar(SP('09:00'), { canalAtivo: false })).toMatchObject({ pulado: expect.stringMatching(/desligado/) });
    expect(await s.rodar(SP('09:00'), { whatsappDesconectado: true })).toMatchObject({ pulado: expect.stringMatching(/desconectado/) });
    const c = s.camp();
    s.linhas.set(ID_LINHA_CAMPANHA, { id: ID_LINHA_CAMPANHA, estado: pausarOuRetomar(c, 'pausar', 'Dra.', SP('09:00')), verificado_em: c.atualizadaEm });
    expect(await s.rodar(SP('09:01'))).toMatchObject({ pulado: 'pausada' });
    expect(s.portas.enviar).not.toHaveBeenCalled();
  });

  it('execução que caiu entre a reserva e o resultado: confere antes; nada sai em dobro', async () => {
    const s = cenario(['5511911110001']);
    // Reserva gravada às 09:00 por uma execução que caiu (o provedor aceitou, mas o resultado não foi gravado).
    s.linhas.set(chaveEnvio('5511911110001'), { id: chaveEnvio('5511911110001'), estado: { id: chaveEnvio('5511911110001'), status: 'reservado', versao: 0, tentativas: 1, conferencias: 0, reservadoEm: SP('09:00').toISOString(), atualizadoEm: SP('09:00').toISOString() }, verificado_em: SP('09:00').toISOString() });
    await s.rodar(SP('09:01')); // reserva recente: espera
    expect(s.portas.enviar).not.toHaveBeenCalled();
    s.historicos.set('5511911110001', [{ fromMe: true, body: TEXTO_COMUNICADO }]);
    await s.rodar(SP('09:03')); // o histórico mostra o comunicado: é o envio que caiu no meio, dado como enviado
    await s.rodar(SP('09:04'));
    expect(s.portas.enviar).not.toHaveBeenCalled();
    expect(s.envio('5511911110001')).toMatchObject({ status: 'enviada' });
    expect(s.camp()).toMatchObject({ status: 'concluida', contagens: { enviada: 1, incerta: 0 } });
  });

  it('o estado da campanha não guarda texto de conversa; erros só com os 4 finais do telefone', async () => {
    const s = cenario(['5511911110001']);
    s.portas.enviar.mockImplementationOnce(async () => ({ ok: false, erro: 'UltraMsg recusou o envio (HTTP 400).' }));
    await s.rodar(SP('09:00'));
    const json = JSON.stringify(s.camp().erros);
    expect(json).not.toContain('5511911110001');
    expect(json).toContain('••••0001');
  });
});
