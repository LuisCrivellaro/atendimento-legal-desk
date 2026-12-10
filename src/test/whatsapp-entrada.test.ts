import { afterEach, describe, expect, it, vi } from 'vitest';
import { decidirEntradaWhatsApp, destinoIgnoradoWhatsApp, mensagemDoSistema, novaConversaWhatsApp } from '@/lib/atendimento/entrada-whatsapp';

describe('regras da entrada do WhatsApp do escritório', () => {
  it('bloqueado nunca é atendido; entrada fechada só atende liberados', () => {
    expect(decidirEntradaWhatsApp({ status: 'bloqueado', conversa_id: 'c' }, true)).toBe('bloqueado');
    expect(decidirEntradaWhatsApp({ status: 'liberado', conversa_id: 'c' }, false)).toBe('atender');
    expect(decidirEntradaWhatsApp(undefined, false)).toBe('ignorar');
    expect(decidirEntradaWhatsApp(undefined, true)).toBe('criar');
    expect(decidirEntradaWhatsApp({ status: 'aguardando_liberacao', conversa_id: null }, true)).toBe('liberar');
    expect(decidirEntradaWhatsApp({ status: 'liberado', conversa_id: null }, true)).toBe('liberar');
  });
  it('grupos, transmissões e status são ignorados', () => {
    expect(destinoIgnoradoWhatsApp('1203630@g.us')).toBe(true);
    expect(destinoIgnoradoWhatsApp('status@broadcast')).toBe(true);
    expect(destinoIgnoradoWhatsApp('5511999600306@c.us')).toBe(false);
  });
  it('nova conversa nasce com o número, guarda o perfil só como dado auxiliar e começa na etapa inicial', () => {
    const n = novaConversaWhatsApp('12345678-aaaa-bbbb-cccc-000000000000', '5511999600306', 'Maria\u0007', new Date('2026-10-27T21:00:00Z'));
    // 10/12/2026: o nome de perfil nunca é o nome do caso nem o nome de exibição.
    expect(n.nome).toBe('WhatsApp +55 11 99960-0306');
    expect(n.dados).toMatchObject({ modoIA: 'Automática', telefone: '5511999600306', nomePerfilWhatsApp: 'Maria', etapa: 'inicial', etapaPipeline: 0, mensagens: [], origem: 'whatsapp' });
    expect(novaConversaWhatsApp('12345678-x', '33612345678', 'Princesinha 💕').nome).toBe('WhatsApp +33 6 12 34 56 78');
    expect(novaConversaWhatsApp('12345678-x', '11999990001', '').nome).toMatch(/^WhatsApp /);
  });
  it('reconhece mensagens do sistema, inclusive com a lista numerada do UltraMsg, e não confunde resposta curta', () => {
    const agora = new Date('2026-10-27T21:00:00Z');
    const conversa = { mensagens: [{ de: 'escritorio' as const, texto: 'Claro! Seguem os horários livres para a sua consulta online e gratuita:\n\n🗓️ Consulta online', dataHora: '2026-10-27T20:59:00Z' }] };
    expect(mensagemDoSistema('Claro! Seguem os horários livres para a sua consulta online e gratuita:\n\n🗓️ Consulta online\n\n1. Qua\n\nResponda com o número do horário escolhido.', conversa, agora)).toBe(true);
    expect(mensagemDoSistema('Claro', conversa, agora)).toBe(false);
    expect(mensagemDoSistema('Oi Maria, aqui é a Dra. Carolina. Posso te ligar?', conversa, agora)).toBe(false);
    expect(mensagemDoSistema('Resposta em preparo', { mensagens: [], agenteAna: { envioAna: { texto: 'Resposta em preparo', desde: agora.toISOString() } } }, agora)).toBe(true);
    expect(mensagemDoSistema('', { mensagens: [] }, agora)).toBe(false);
    expect(mensagemDoSistema('Resposta em preparo', { mensagens: [], agenteAna: { resultado: { mensagem: 'Resposta em preparo' } } }, agora)).toBe(false);
    expect(mensagemDoSistema('Claro! Seguem os horários livres para a sua consulta online e gratuita:\n\n🗓️ Consulta online', conversa, new Date('2026-10-27T22:00:00Z'))).toBe(false);
  });
});

const mocks = vi.hoisted(() => ({ ana: vi.fn(), save: vi.fn(), dona: vi.fn(), abrir: vi.fn(), erroContatos: false, contagemContatos: 0, workspaces: null as Record<string, unknown>[] | null, papeis: [] as Record<string, unknown>[], contatos: [] as Record<string, unknown>[], conversa: { mensagens: [] as Record<string, unknown>[], timeline: [] as unknown[], agenteAna: {} as Record<string, unknown> }, rpc: vi.fn() }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.save, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', () => ({ donaEntradaWhatsApp: mocks.dona, abrirConversaWhatsApp: mocks.abrir }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: mocks.rpc,
  from: (table: string) => {
    const value = () => ({ count: table === 'atendimento_contatos_teste' ? mocks.contagemContatos : undefined, error: table === 'atendimento_contatos_teste' && mocks.erroContatos ? { message: 'unavailable' } : null, data: table === 'office_workspace' ? mocks.workspaces : table === 'user_roles' ? mocks.papeis : table === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : table === 'atendimento_contatos_teste' ? mocks.contatos : table === 'casos' ? { id: 'caso', owner_id: 'dona', dados: mocks.conversa } : null });
    const q: Record<string, unknown> = { select: () => q, eq: () => q, like: () => q, in: () => q, gte: () => q, maybeSingle: async () => value(), then: (resolve: (v: unknown) => unknown) => Promise.resolve(value()).then(resolve) };
    return q;
  },
} }));
import { Route } from '@/routes/api/public/atendimento/whatsapp';

const post = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
const enviar = (corpo: unknown) => post({ request: new Request('http://localhost:8080/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', ...(corpo as object) }) }) });

describe('webhook do WhatsApp do escritório', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); mocks.erroContatos = false; mocks.contagemContatos = 0; mocks.workspaces = null; mocks.papeis = []; mocks.contatos = []; mocks.conversa = { mensagens: [], timeline: [], agenteAna: {} }; });
  const preparar = () => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'segredo'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('WHATSAPP_ESPERA_MANUAL_MS', '0'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.save.mockImplementation(async (_db: unknown, _id: string, fn: (x: unknown) => typeof mocks.conversa) => { mocks.conversa = fn(mocks.conversa); return mocks.conversa; });
  };

  it('falha ao ler bloqueios não cria nem libera contatos ou aciona Ana', async () => {
    preparar();
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.erroContatos = true;
    const r = await enviar({ event_type: 'message_received', data: { id: 'falha', from: '5511942074361@c.us', body: 'oi' } });
    expect(r.status).toBe(503);
    expect(mocks.abrir).not.toHaveBeenCalled();
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('número novo com a entrada aberta ganha conversa e a Ana responde', async () => {
    preparar();
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.abrir.mockImplementation(async () => { mocks.contatos = [{ id: 'novo', conversa_id: 'caso', contato_externo: '5511942074361', status: 'liberado' }]; return { conversaId: 'caso' }; });
    expect((await enviar({ event_type: 'message_received', data: { id: 'm1', from: '5511942074361@c.us', body: 'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.', pushname: 'Joana' } })).status).toBe(200);
    expect(mocks.abrir).toHaveBeenCalledWith(expect.anything(), 'dona', '5511942074361', 'Joana', undefined, true);
    expect(mocks.ana).toHaveBeenCalledWith(expect.anything(), 'caso', 'ultramsg:5511942074361:m1', expect.anything());
  });

  it('entrada aberta: número fora da lista ganha conversa e a Ana responde', async () => {
    preparar(); mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.abrir.mockImplementation(async () => { mocks.contatos = [{ id: 'novo', conversa_id: 'caso', contato_externo: '5511900000000', status: 'liberado' }]; return { conversaId: 'caso' }; });
    expect((await enviar({ event_type: 'message_received', data: { id: 'fora', from: '5511900000000@c.us', body: 'oi', pushname: 'Cliente Novo' } })).status).toBe(200);
    expect(mocks.abrir).toHaveBeenCalledWith(expect.anything(), 'dona', '5511900000000', 'Cliente Novo', undefined, true);
    expect(mocks.ana).toHaveBeenCalledWith(expect.anything(), 'caso', 'ultramsg:5511900000000:fora', expect.anything());
  });

  it('entrada fechada ou configuração indisponível: número fora da lista é ignorado', async () => {
    preparar(); mocks.dona.mockResolvedValue({ motivo: 'Entrada de novos contatos fechada' });
    await enviar({ event_type: 'message_received', data: { id: 'fora1', from: '5511900000000@c.us', body: 'oi' } });
    mocks.dona.mockRejectedValue(new Error('Configuração de entrada indisponível'));
    await enviar({ event_type: 'message_received', data: { id: 'fora2', from: '5511900000000@c.us', body: 'oi' } });
    expect(mocks.abrir).not.toHaveBeenCalled(); expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('entrada fechada ou contato bloqueado: nada é criado e a Ana não responde', async () => {
    preparar();
    mocks.dona.mockResolvedValue({ motivo: 'Entrada de novos contatos fechada' });
    await enviar({ event_type: 'message_received', data: { id: 'm2', from: '5511999990003@c.us', body: 'oi' } });
    mocks.contatos = [{ id: 'b', conversa_id: 'caso', contato_externo: '5511999990004', status: 'bloqueado' }];
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    await enviar({ event_type: 'message_received', data: { id: 'm3', from: '5511999990004@c.us', body: 'oi' } });
    expect(mocks.abrir).not.toHaveBeenCalled();
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('resposta da equipe pelo celular pausa a Ana só naquela conversa', async () => {
    preparar();
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    const r = await enviar({ event_type: 'message_create', data: { id: 'eu1', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, body: 'Oi, aqui é a Dra. Carolina. Te ligo em 5 minutos.' } });
    expect(await r.json()).toMatchObject({ pausada: true });
    expect(mocks.conversa.agenteAna).toMatchObject({ humano: true });
    expect(mocks.conversa.mensagens.at(-1)).toMatchObject({ de: 'escritorio', autor: 'Equipe · celular do escritório', id: 'ultramsg:5511999600306:eu1' });
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('mensagem enviada pela própria Ana não pausa nada', async () => {
    preparar();
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    mocks.conversa = { mensagens: [{ de: 'escritorio', texto: 'Qual é seu nome completo?', dataHora: new Date().toISOString() }], timeline: [], agenteAna: {} };
    const r = await enviar({ event_type: 'message_create', data: { id: 'eu2', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, body: 'Qual é seu nome completo?' } });
    expect(await r.json()).toMatchObject({ sistema: true });
    // Só guarda o id do WhatsApp (para os recibos); não pausa, não duplica e não aciona a Ana.
    expect(mocks.conversa.agenteAna).not.toMatchObject({ humano: true });
    expect(mocks.conversa.mensagens).toHaveLength(1);
    expect(mocks.conversa.mensagens[0]).toMatchObject({ idWhatsApp: 'eu2' });
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('recibos de entrega e leitura avançam o status da mensagem do escritório, nunca para trás', async () => {
    preparar();
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    mocks.conversa = { mensagens: [{ id: 'x', de: 'escritorio', texto: 'Bom dia', dataHora: new Date().toISOString(), status: 'enviada', canal: 'ultramsg', idWhatsApp: 'wa1' }], timeline: [], agenteAna: {} };
    const ack = (v: unknown) => enviar({ event_type: 'message_ack', data: { id: 'wa1', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, ack: v } });
    expect(await (await ack('device')).json()).toMatchObject({ recibo: 'entregue' });
    expect(mocks.conversa.mensagens[0]).toMatchObject({ status: 'entregue' });
    expect(await (await ack('read')).json()).toMatchObject({ recibo: 'lida' });
    mocks.save.mockClear();
    expect(await (await ack('device')).json()).toMatchObject({ ignorado: true });
    expect(mocks.conversa.mensagens[0]).toMatchObject({ status: 'lida' });
    expect(mocks.save).not.toHaveBeenCalled();
    // "server" não muda nada e nem consulta o banco; valores desconhecidos são ignorados.
    expect(await (await ack('server')).json()).toMatchObject({ ignorado: true });
    expect(await (await ack('qualquer')).json()).toMatchObject({ ignorado: true });
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('recibo de mensagem desconhecida ou contato não liberado não grava nada', async () => {
    preparar();
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    mocks.conversa = { mensagens: [{ id: 'x', de: 'escritorio', texto: 'Bom dia', status: 'simulada', idWhatsApp: 'wa2' }], timeline: [], agenteAna: {} };
    await enviar({ event_type: 'message_ack', data: { id: 'wa2', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, ack: 'read' } });
    await enviar({ event_type: 'message_ack', data: { id: 'nenhum', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, ack: 'read' } });
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'bloqueado' }];
    await enviar({ event_type: 'message_ack', data: { id: 'wa2', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, ack: 'read' } });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.conversa.mensagens[0]).toMatchObject({ status: 'simulada' });
  });

  it('mensagem repetida pelo provedor não duplica', async () => {
    preparar();
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511942074361', status: 'liberado' }];
    for (const id of ['s1', 's2', 's1', 's3', 's2']) await enviar({ event_type: 'message_received', data: { id, from: '5511942074361@c.us', body: `mensagem ${id}` } });
    expect(mocks.conversa.mensagens.map(m => m['id'])).toEqual(['ultramsg:5511942074361:s1', 'ultramsg:5511942074361:s2', 'ultramsg:5511942074361:s3']);
  });

  it('mensagem do escritório para número fora do Manager é ignorada sem registro', async () => {
    preparar();
    const r = await enviar({ event_type: 'message_create', data: { id: 'eu3', from: '5511900000000@c.us', to: '5511988887777@c.us', fromMe: true, body: 'Oi!' } });
    expect(await r.json()).toMatchObject({ ignorado: true });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  // Revisão de 30/11/2026.
  it('entrada de novos contatos fechada: cliente já liberado continua sendo atendido', async () => {
    preparar(); mocks.dona.mockResolvedValue({ motivo: 'Entrada de novos contatos fechada' });
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    expect((await enviar({ event_type: 'message_received', data: { id: 'fechada1', from: '5511999600306@c.us', body: 'Bom dia, alguma novidade?' } })).status).toBe(200);
    expect(mocks.ana).toHaveBeenCalledWith(expect.anything(), 'caso', 'ultramsg:5511999600306:fechada1', expect.anything());
    expect(mocks.abrir).not.toHaveBeenCalled();
  });

  it('falha ao ler a configuração da entrada com número desconhecido: 503, nada descartado em silêncio', async () => {
    preparar(); mocks.dona.mockResolvedValue({ motivo: 'Configuração de entrada indisponível', falha: true });
    const r = await enviar({ event_type: 'message_received', data: { id: 'cfg1', from: '5511977776666@c.us', body: 'oi' } });
    expect(r.status).toBe(503);
    expect(mocks.abrir).not.toHaveBeenCalled(); expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('eco de anexo enviado pelo Manager não pausa a Anne nem duplica a mensagem', async () => {
    preparar();
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    mocks.conversa = { mensagens: [{ id: 'anexo', de: 'escritorio', texto: '', arquivo: 'contrato.pdf', envioAnexo: { reservadoEm: new Date().toISOString() } }], timeline: [], agenteAna: {} };
    const r = await enviar({ event_type: 'message_create', data: { id: 'eco-doc', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, type: 'document', body: '' } });
    expect(await r.json()).toMatchObject({ sistema: true });
    expect(mocks.conversa.mensagens).toHaveLength(1);
    expect(mocks.conversa.mensagens[0]).toMatchObject({ idWhatsApp: 'eco-doc' });
    expect(mocks.conversa.agenteAna).not.toMatchObject({ humano: true });
  });

  it('Fernando (responsável pelo relatório) escrevendo ou recebendo o relatório: nada entra no Atendimento — 01/12/2026', async () => {
    preparar(); mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    const r = await enviar({ event_type: 'message_received', data: { id: 'f1', from: '5511991737442@c.us', body: 'Ok, obrigado pelo relatório', pushname: 'Fernando' } });
    expect(await r.json()).toMatchObject({ ignorado: true, responsavel: true });
    const eco = await enviar({ event_type: 'message_create', data: { id: 'f2', from: '5511900000000@c.us', to: '5511991737442@c.us', fromMe: true, body: '📋 PENDÊNCIAS — CS LAWYERS | 09h' } });
    expect(await eco.json()).toMatchObject({ ignorado: true, responsavel: true });
    expect(mocks.abrir).not.toHaveBeenCalled(); expect(mocks.ana).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
  });

  it('resposta da Anne que saiu mas não foi gravada: o eco grava a mensagem uma vez', async () => {
    preparar();
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }];
    const texto = 'Sua consulta está agendada para segunda-feira, 26/10, às 9h.';
    mocks.conversa = { mensagens: [{ id: 'ultramsg:5511999600306:c1', de: 'cliente', texto: 'pode ser segunda', iaExecucao: { estado: 'enviando', tentativas: 1, desde: new Date().toISOString() } }], timeline: [], agenteAna: { envioAna: { mensagemId: 'ultramsg:5511999600306:c1', texto, desde: new Date().toISOString() } } };
    const r = await enviar({ event_type: 'message_create', data: { id: 'eco-ana', from: '5511900000000@c.us', to: '5511999600306@c.us', fromMe: true, body: texto } });
    expect(await r.json()).toMatchObject({ sistema: true });
    expect(mocks.conversa.mensagens).toHaveLength(2);
    expect(mocks.conversa.mensagens[1]).toMatchObject({ de: 'escritorio', respostaAnaDe: 'ultramsg:5511999600306:c1', idWhatsApp: 'eco-ana', texto });
    expect(mocks.conversa.mensagens[0]).toMatchObject({ iaExecucao: { estado: 'concluida' } });
    expect(mocks.conversa.agenteAna).not.toMatchObject({ humano: true });
  });

  // A02 (08/12/2026): o número do responsável só é da equipe quando gravado por advogada sênior ou admin.
  const comoResponsavel = (papel: string) => {
    preparar();
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511942074361', status: 'liberado' }];
    mocks.workspaces = [{ owner_id: 'outra-conta', enc: { ativo: true, responsavel: 'Pessoa', whatsapp: '5511942074361', relatorioAtivo: true, horarios: ['09:00'] } }];
    mocks.papeis = [{ user_id: 'outra-conta', role: papel }];
    return enviar({ event_type: 'message_received', data: { id: 'r1', from: '5511942074361@c.us', body: 'Bom dia, alguma novidade do meu processo?' } });
  };
  it('número de cliente gravado como responsável por conta atendente continua sendo atendido', async () => {
    const r = await comoResponsavel('atendente');
    expect(await r.json()).not.toMatchObject({ responsavel: true });
    expect(mocks.ana).toHaveBeenCalledWith(expect.anything(), 'caso', 'ultramsg:5511942074361:r1', expect.anything());
  });
  it('número gravado como responsável pela Dra. é da equipe e não entra no Atendimento', async () => {
    const r = await comoResponsavel('advogada_senior');
    expect(await r.json()).toMatchObject({ ignorado: true, responsavel: true });
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  // A04 (08/12/2026): o número que recebe o aviso de rotina parada é da equipe.
  it('resposta ao aviso de rotina parada não entra no Atendimento nem recebe resposta da Anne', async () => {
    preparar(); mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    vi.stubEnv('MANAGER_AVISO_ROTINAS_WHATSAPP', '5511977776666');
    const r = await enviar({ event_type: 'message_received', data: { id: 'av1', from: '5511977776666@c.us', body: 'Vi o aviso, vou conferir os jobs' } });
    expect(await r.json()).toMatchObject({ ignorado: true, responsavel: true });
    expect(mocks.abrir).not.toHaveBeenCalled(); expect(mocks.ana).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
  });

  // A32 (08/12/2026): instância obrigatória, limite de contatos novos e número estrangeiro comparado por inteiro.
  const semInstancia = (corpo: unknown) => post({ request: new Request('http://localhost:8080/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }) });
  it('evento sem a instância do UltraMsg é recusado e fica no registro', async () => {
    preparar();
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    const r = await semInstancia({ event_type: 'message_received', data: { id: 'x1', from: '5511942074361@c.us', body: 'oi' } });
    expect(r.status).toBe(401);
    expect(mocks.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'webhookRecusado', p_status: 'bloqueado' }));
    expect(mocks.abrir).not.toHaveBeenCalled();
    expect(mocks.ana).not.toHaveBeenCalled();
  });
  it('instância de outra conta do UltraMsg é recusada', async () => {
    preparar();
    const r = await semInstancia({ instanceId: 'outra', event_type: 'message_received', data: { id: 'x2', from: '5511942074361@c.us', body: 'oi' } });
    expect(r.status).toBe(401);
  });
  it('ULTRAMSG_INSTANCIA_OPCIONAL=1 volta a aceitar evento sem instância', async () => {
    preparar();
    vi.stubEnv('ULTRAMSG_INSTANCIA_OPCIONAL', '1');
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.contatos = [{ id: 'c', conversa_id: 'caso', contato_externo: '5511942074361', status: 'liberado' }];
    const r = await semInstancia({ event_type: 'message_received', data: { id: 'x3', from: '5511942074361@c.us', body: 'oi' } });
    expect(r.status).toBe(200);
    expect(mocks.ana).toHaveBeenCalled();
  });

  const contatoNovo = async (contagem: number) => {
    preparar();
    mocks.contagemContatos = contagem;
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.abrir.mockImplementation(async () => { mocks.contatos = [{ id: 'novo', conversa_id: 'caso', contato_externo: '5511942074361', status: 'liberado' }]; return { conversaId: 'caso' }; });
    return enviar({ event_type: 'message_received', data: { id: 'n1', from: '5511942074361@c.us', body: 'Oi, quero saber mais', pushname: 'Contato' } });
  };
  it('contato novo acima do limite: a conversa abre, fica com a equipe em modo Humano, com aviso, e a Anne não responde', async () => {
    expect((await contatoNovo(30)).status).toBe(200);
    expect(mocks.abrir).toHaveBeenCalled();
    expect(mocks.ana).not.toHaveBeenCalled();
    const c = mocks.conversa as unknown as { agenteAna?: Record<string, unknown>; avisosEquipe?: { id: string; prioridade?: boolean; texto: string }[]; mensagens: unknown[] };
    expect(c.agenteAna).toMatchObject({ humano: true, secretaria: { modo: { modo: 'humano' } } });
    expect(c.avisosEquipe?.[0]).toMatchObject({ id: 'limite-contatos:caso', prioridade: true });
    expect(c.avisosEquipe?.[0]?.texto).toContain('Limite de contatos novos atingido (30 na última hora)');
    expect(c.mensagens).toHaveLength(1);
    expect(mocks.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'limiteContatosNovos', p_status: 'bloqueado' }));
  });
  it('contato novo abaixo do limite segue como antes: a Anne responde', async () => {
    expect((await contatoNovo(29)).status).toBe(200);
    expect(mocks.ana).toHaveBeenCalledWith(expect.anything(), 'caso', 'ultramsg:5511942074361:n1', expect.anything());
    expect((mocks.conversa as unknown as { avisosEquipe?: unknown[] }).avisosEquipe ?? []).toHaveLength(0);
  });
  it('número de Portugal não cai na conversa de outro número de Portugal com os mesmos 8 finais', async () => {
    preparar();
    mocks.dona.mockResolvedValue({ ownerId: 'dona' });
    mocks.contatos = [{ id: 'outro', conversa_id: 'caso-outro', contato_externo: '351812345678', status: 'liberado' }];
    mocks.abrir.mockImplementation(async () => { mocks.contatos = [...mocks.contatos, { id: 'novo', conversa_id: 'caso', contato_externo: '351912345678', status: 'liberado' }]; return { conversaId: 'caso' }; });
    await enviar({ event_type: 'message_received', data: { id: 'pt1', from: '351912345678@c.us', body: 'Olá' } });
    expect(mocks.abrir).toHaveBeenCalledWith(expect.anything(), 'dona', '351912345678', undefined, undefined, true);
    expect(mocks.ana).toHaveBeenCalledWith(expect.anything(), 'caso', 'ultramsg:351912345678:pt1', expect.anything());
  });
});

import { telefoneDoWhatsApp } from '@/lib/atendimento/telefone';
describe('número estrangeiro e eco curto (revisão de 30/11/2026)', () => {
  it('número estrangeiro do WhatsApp nunca ganha 55 (seria o número de outra pessoa)', () => {
    expect(telefoneDoWhatsApp('33612345678@c.us')).toBe('33612345678');
    expect(telefoneDoWhatsApp('12025550123')).toBe('12025550123');
    expect(novaConversaWhatsApp('12345678-x', '33612345678', 'Ana').dados.telefone).toBe('33612345678');
  });
  it('mensagem curta do sistema não faz resposta manual que começa igual passar por eco', () => {
    const agora = new Date('2026-10-27T21:00:00Z');
    const conversa = { mensagens: [{ de: 'escritorio' as const, texto: 'Ok', dataHora: '2026-10-27T20:59:00Z' }] };
    expect(mensagemDoSistema('Ok', conversa, agora)).toBe(true);
    expect(mensagemDoSistema('Ok, vou verificar com a Dra. e te retorno', conversa, agora)).toBe(false);
  });
});
