// Relatório do Fernando refeito em 15/12/2026: nomes da agenda, prazo de 5 dias, robôs e anúncios fora, modelo novo.
// Dados fictícios; banco em memória e UltraMsg substituído: nada é enviado.
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { pendenciasFernando, TEXTO_SEM_PENDENCIAS, textoRelatorioFernando, type ConversaRelatorio, type PendenciaFernando } from '@/lib/atendimento/relatorio-fernando';
import { chaveContatoConversa, type NomeContatoWhatsApp } from '@/lib/atendimento/nomes-contatos';
import { enviarRelatoriosAdvogado, idRelatorio, type EstadoRelatorioAdvogado } from '@/lib/atendimento/relatorio-advogado.server';

const base = conversas[0];
if (!base) throw new Error('Fixture ausente');
const { contrato: _c, consultaAgendada: _a, ...limpa } = base;
const AGORA = new Date('2026-12-15T19:00:00Z'); // terça, 16h em São Paulo
const NOVE = new Date('2026-12-15T12:00:00Z');
const dia = (n: number, hora = '13:00') => new Date(Date.parse(`2026-12-15T${hora}:00Z`) - n * 86400000).toISOString();
let n = 0;
const msg = (de: Mensagem['de'], texto: string, quando: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id: `m${++n}`, de, texto, canal: 'ultramsg', hora: '', dataHora: quando, ...extra });
const EQUIPE = { autor: 'Fernando' };
const tel = (k: number) => `55119900${String(k).padStart(5, '0')}`;
const conv = (id: string, telefone: string, mensagens: Mensagem[], extra: Partial<Conversa> = {}): Conversa => ({ ...limpa, id, nome: `WhatsApp ${telefone}`, telefone, etapa: 'ativo', processos: [], timeline: [], agenteAna: {}, encaminhamentos: [], mensagens, ...extra });
const item = (id: string, k: number, mensagens: Mensagem[], extra: Partial<ConversaRelatorio> = {}): ConversaRelatorio => ({ id, conversa: conv(id, tel(k), mensagens), nome: id, situacao: 'ativo', ...extra });
const avaliar = (...itens: ConversaRelatorio[]) => pendenciasFernando(itens, AGORA);
const motivo = (x: ConversaRelatorio) => avaliar(x).fora[0]?.motivo;

describe('quem entra', () => {
  it('prazo: 5 dias entra, 6 não; cobrança não reinicia a contagem; pedido novo de cliente antigo abre outra pendência', () => {
    expect(avaliar(item('A', 1, [msg('cliente', 'Como está meu processo?', dia(5))])).itens[0]).toMatchObject({ dias: 5 });
    expect(motivo(item('A', 1, [msg('cliente', 'Como está meu processo?', dia(6))]))).toBe('prazo');
    expect(avaliar(item('A', 1, [msg('cliente', 'Como está meu processo?', dia(4)), msg('cliente', 'Alguma novidade?', dia(0))])).itens[0]).toMatchObject({ dias: 4 });
    expect(avaliar(item('A', 1, [msg('cliente', 'Como está meu processo?', dia(20)), msg('cliente', 'Tenho uma dúvida sobre a documentação do inventário', dia(1))])).itens[0]).toMatchObject({ dias: 1 });
  });
  it('já atendido não entra (texto, resposta curta, nota de voz); promessa e reserva não contam como resposta', () => {
    const pede = () => msg('cliente', 'Como está meu processo?', dia(2));
    expect(motivo(item('A', 1, [pede(), msg('escritorio', 'O processo está aguardando a sentença; avisaremos assim que sair.', dia(1), EQUIPE)]))).toBe('respondida');
    for (const r of ['Sim, já foi protocolado', 'Está aguardando perícia', 'Pode vir amanhã às 14h']) expect(motivo(item('A', 1, [pede(), msg('escritorio', r, dia(1), EQUIPE)])), r).toBe('respondida');
    expect(motivo(item('A', 1, [pede(), msg('escritorio', '', dia(1), { ...EQUIPE, tipo: 'audio', status: 'enviada' } as Partial<Mensagem>)]))).toBe('respondida');
    for (const r of ['Bom dia! Vou verificar e te retorno', 'Um momento', 'Aguarde, por favor', 'Boa tarde']) expect(avaliar(item('A', 1, [pede(), msg('escritorio', r, dia(1), EQUIPE)])).itens, r).toHaveLength(1);
    expect(avaliar(item('A', 1, [pede(), msg('escritorio', 'O processo está aguardando a sentença; avisaremos assim que sair.', dia(1), { ...EQUIPE, envio: { estado: 'falhou' } } as unknown as Partial<Mensagem>)])).itens).toHaveLength(1);
  });
  it('anúncio, robô e aviso automático ficam de fora; pessoa com número não salvo entra', () => {
    for (const t of [
      'PROMOÇÃO IMPERDÍVEL! Curso online com 70% de desconto, clique no link e garanta sua vaga: https://bit.ly/curso',
      'Olá! Sou o assistente virtual da Loja X. Digite 1 para ofertas ou 2 para falar com vendas.',
      'Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã!',
      'Prezado cliente, sua fatura está disponível. Esta é uma mensagem automática, não responda.',
    ]) { const x = avaliar(item('B', 1, [msg('cliente', t, dia(1))], { situacao: 'novo_lead' })); expect(x.itens, t).toHaveLength(0); expect(['automatica', 'ambigua'], t).toContain(x.fora[0]?.motivo); }
    expect(avaliar(item('C', 1, [msg('cliente', 'Meu patrão não pagou minha rescisão, preciso de ajuda', dia(1))], { situacao: 'novo_lead' })).itens).toHaveLength(1);
  });
  it('mais anúncios e robôs: lembrete de clínica, fatura, código, imóvel, satisfação, número vendendo serviço ao escritório', () => {
    for (const t of [
      'Seu pedido nº 12345 saiu para entrega e chega hoje até as 18h.', 'Olá! Seu código de verificação é 482913. Não compartilhe.',
      'Olá, sou a Bia, assistente virtual do Banco X. Para continuar digite seu CPF.', 'Lembrete: sua consulta na Clínica Sorriso é amanhã às 14h. Responda SIM para confirmar.',
      'Sua fatura do cartão final 1234 vence amanhã. Pague pelo app.', 'Boa tarde, temos imóveis na planta a partir de R$ 199 mil, entrada facilitada. Quer conhecer?',
      'Sua avaliação é muito importante. De 0 a 10, quanto você recomendaria a nossa loja?', 'Limpe seu nome com até 90% de desconto no Serasa. Negocie agora.',
      'Olá, tudo bem? Trabalho com marketing digital para escritórios de advocacia, gostaria de agendar uma reunião de 15 min.',
      'Dra. Carolina, conheça nossa plataforma de gestão com 30% de desconto',
    ]) expect(avaliar(item('B', 1, [msg('cliente', t, dia(1))], { situacao: 'novo_lead' })).itens, t).toHaveLength(0);
  });
  it('cliente real nunca some por falar de boleto, fatura, compra, banco ou golpe; robô no mesmo número não esconde a pessoa', () => {
    for (const t of [
      'Dra, o boleto dos honorários venceu, pode mandar a 2ª via?', 'segunda via do boleto por favor dra', 'Comprei um produto pela internet e não entregaram, o que eu faço?',
      'O banco negativou meu nome no Serasa por uma dívida que não é minha', 'Chegou uma fatura de um cartão que eu nunca pedi, podem me ajudar?', 'Recebi essa mensagem do INSS, é golpe?',
      'Trabalhava com marketing digital e fui demitido sem receber nada',
    ]) expect(avaliar(item('C', 1, [msg('cliente', t, dia(1))])).itens, t).toHaveLength(1);
    expect(avaliar(item('C', 1, [msg('cliente', 'Seu pedido saiu para entrega', dia(1)), msg('cliente', 'Oi, aqui é a Joana, preciso falar com a Dra sobre meu processo', dia(1, '13:05'))], { situacao: 'novo_lead' })).itens).toMatchObject([{ descricao: 'Andamento do processo' }]);
  });
  it('a Anne: em atendimento não entra; conversa passada à equipe entra; nome salvo com RT/AC é cliente da casa', () => {
    const ANNE = { autor: 'Ana · assistente virtual' };
    const pede = () => msg('cliente', 'Gostaria de agendar uma consulta', dia(1));
    expect(motivo(item('L', 1, [pede(), msg('escritorio', 'Tenho estes horários livres: sexta às 14h. Qual horário fica melhor para você?', dia(1, '13:01'), ANNE)], { situacao: 'novo_lead' }))).toBe('anne_atende');
    expect(avaliar(item('L', 1, [pede(), msg('escritorio', 'Seu atendimento foi direcionado à nossa equipe, que continua por aqui.', dia(1, '13:01'), ANNE)], { situacao: 'novo_lead' })).itens).toMatchObject([{ descricao: 'Pedido de agendamento' }]);
    const processo = () => [msg('cliente', 'Como está meu processo?', dia(1)), msg('escritorio', 'Olá! Como posso ajudar?', dia(1, '13:01'), ANNE)];
    expect(avaliar(item('L', 1, processo(), { situacao: 'novo_lead', salvoComoCliente: true })).itens).toHaveLength(1);
  });
  it('agradecimento e "já resolvi" não entram', () => {
    expect(motivo(item('A', 1, [msg('cliente', 'Muito obrigada por tudo!', dia(1))]))).toBe('sem_pedido');
    expect(motivo(item('A', 1, [msg('cliente', 'Bom dia Dra, tudo bem com a senhora?', dia(1))]))).toBe('sem_pedido');
    expect(motivo(item('A', 1, [msg('cliente', 'Como está meu processo?', dia(2)), msg('cliente', 'Já resolvi, pode desconsiderar', dia(1))]))).toBe('encerrada_pelo_cliente');
  });
  it('áudio e documento dizem que precisam de análise, sem nome de arquivo', () => {
    expect(avaliar(item('A', 1, [msg('cliente', '', dia(1), { tipo: 'audio', arquivo: 'a.ogg' })])).itens[0]?.descricao).toBe('Áudio precisa de análise');
    expect(avaliar(item('A', 1, [msg('cliente', 'scan_0001.pdf', dia(1), { tipo: 'documento', arquivo: 'scan_0001.pdf' })])).itens[0]?.descricao).toBe('Documento precisa de análise');
  });
  it('várias mensagens e duas conversas do mesmo número: um cliente só, pedidos reunidos', () => {
    const r = avaliar(item('A', 1, [msg('cliente', 'Como está meu processo?', dia(3)), msg('cliente', 'Tenho uma dúvida sobre a perícia', dia(3, '13:05'))]), item('A2', 1, [msg('cliente', 'Alguma novidade do processo?', dia(1))]));
    expect(r.itens).toHaveLength(1);
    expect(r.itens[0]).toMatchObject({ dias: 3, descricao: 'Andamento do processo e dúvida sobre perícia' });
  });
});

const pend = (nome: string, dias: number, descricao = 'Andamento do processo'): PendenciaFernando => ({ conversaId: nome, conversas: [nome], nome, descricao, desde: dia(dias), dias });
describe('texto no modelo aprovado', () => {
  it('modelo com três faixas, "1 dia" em recentes e singular no total', () => {
    expect(textoRelatorioFernando([pend('Mariana Silva', 5), pend('Ricardo Santos', 4, 'Dúvida sobre documentação'), pend('Juliana Oliveira', 2, 'Dúvida sobre ação trabalhista'), pend('Fernanda Souza', 0, 'Dúvida sobre agendamento')], { horario: '16:00', responsavel: 'Fernando' }).partes.map(p => p.texto)).toEqual([[
      '📋 PENDÊNCIAS — CS LAWYERS | 16h', '👨‍⚖️ Responsável: Dr. Fernando', 'Total: 4 clientes aguardando retorno.',
      '🔴 Aguardando há 4 ou 5 dias', '• Mariana Silva — Andamento do processo | 5 dias', '• Ricardo Santos — Dúvida sobre documentação | 4 dias',
      '🟡 Aguardando há 2 ou 3 dias', '• Juliana Oliveira — Dúvida sobre ação trabalhista | 2 dias',
      '🟢 Pendências recentes', '• Fernanda Souza — Dúvida sobre agendamento | Hoje',
    ].join('\n')]);
    const um = textoRelatorioFernando([pend('Ana', 1)], { horario: '09:00', responsavel: 'Fernando' }).partes[0]!.texto;
    expect(um).toContain('Total: 1 cliente aguardando retorno.\n🟢 Pendências recentes\n• Ana — Andamento do processo | 1 dia');
    expect(um).not.toMatch(/🔴|🟡/);
  });
  it('vazio, mais de 10 clientes e partes numeradas sem omitir ninguém', () => {
    expect(textoRelatorioFernando([], { horario: '09:00', responsavel: 'Fernando' }).partes[0]!.texto).toBe(`📋 PENDÊNCIAS — CS LAWYERS | 09h\n${TEXTO_SEM_PENDENCIAS}`);
    const muitos = Array.from({ length: 26 }, (_, i) => pend(`Cliente ${i}`, 3));
    const uma = textoRelatorioFernando(muitos, { horario: '09:00', responsavel: 'Fernando' }).partes;
    expect(uma).toHaveLength(1);
    expect(uma[0]!.texto.match(/^• /gm)).toHaveLength(26);
    expect(uma[0]!.texto).not.toMatch(/https?:|Manager|lista completa/i);
    const { partes } = textoRelatorioFernando(muitos, { horario: '09:00', responsavel: 'Fernando', limite: 600 });
    expect(partes.length).toBeGreaterThan(1);
    expect(partes.every(p => p.texto.length <= 600)).toBe(true);
    expect(partes.flatMap(p => p.conversas)).toEqual(muitos.map(m => m.nome));
    expect(partes[1]!.texto).toContain(`Parte 2/${partes.length}`);
  });
});

/** Banco em memória com os filtros que o relatório usa. */
function banco(casos: { id: string; dados: Conversa }[], contatos: Record<string, unknown> = {}) {
  const monitor = new Map<string, EstadoRelatorioAdvogado>();
  const falhar = { agenda: false };
  const db = {
    from(tabela: string) {
      let op = 'select'; let campos = ''; let desde = ''; let ids: string[] | undefined; let valor: { id?: string; estado?: EstadoRelatorioAdvogado } = {}; const eq: [string, string][] = [];
      const exec = () => {
        if (tabela === 'office_workspace') return campos.includes('contatos:') ? (falhar.agenda ? { data: null, error: { message: 'x' } } : { data: [{ owner_id: 'dona', contatos }], error: null }) : { data: [{ owner_id: 'dona', dados: {} }], error: null };
        if (tabela === 'user_roles') return { data: [{ user_id: 'dona', role: 'advogada_senior' }], error: null };
        if (tabela === 'projuris_base') return { data: { carteira: null }, error: null };
        if (tabela === 'casos') { if (op !== 'select') throw new Error('o relatório não grava conversas'); return { data: casos.map(c => ({ ...c, owner_id: 'dona', ultima: c.dados.mensagens.at(-1)?.dataHora ?? '' })).filter(c => (!desde || c.ultima >= desde) && (!ids || ids.includes(c.id))), error: null }; }
        const id = eq.find(f => f[0] === 'id')?.[1] ?? '';
        if (op === 'insert') { if (monitor.has(valor.id!)) return { error: { message: 'duplicate key' } }; monitor.set(valor.id!, valor.estado!); return { error: null }; }
        if (op === 'update') { const a = monitor.get(id) as unknown as Record<string, unknown> | undefined; if (!a || !eq.every(([k, v]) => !k.startsWith('estado->>') || String(a[k.slice(9)]) === v)) return { data: [], error: null }; monitor.set(id, valor.estado!); return { data: [{ id }], error: null }; }
        return { data: monitor.has(id) ? { estado: monitor.get(id) } : null, error: null };
      };
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(exec).then(ok, no), maybeSingle: async () => exec() };
      Object.assign(q, { select: (s = '') => { if (op === 'select') campos = s; return q; }, eq: (k: string, v: unknown) => { eq.push([k, String(v)]); return q; }, gte: (_k: string, v: string) => { desde = v; return q; }, in: (k: string, v: string[]) => { if (k === 'id') ids = v; return q; }, not: () => q, like: () => q, order: () => q, range: () => q, insert: (v: typeof valor) => { op = 'insert'; valor = v; return q; }, update: (v: typeof valor) => { op = 'update'; valor = v; return q; } });
      return q;
    },
    rpc: async () => ({ error: null }),
  } as unknown as SupabaseClient<Database>;
  return { db, monitor, falhar };
}
const FERNANDO = '5511991737442';
describe('disparos das 09h e das 16h', () => {
  it('só ao Fernando, uma vez por horário; o das 16h lê de novo e tira quem foi atendido', async () => {
    const a = { id: 'a', dados: conv('a', tel(1), [msg('cliente', 'Como está meu processo?', dia(2))]) };
    const b = { id: 'b', dados: conv('b', tel(2), [msg('cliente', 'Tenho uma dúvida sobre a perícia', dia(1))]) };
    const x = banco([a, b]);
    const enviar = vi.fn(async (_n: string, _t: string) => ({ ok: true, idExterno: 'w' }));
    await enviarRelatoriosAdvogado(x.db, NOVE, { enviar });
    await enviarRelatoriosAdvogado(x.db, new Date(NOVE.getTime() + 300000), { enviar });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0]?.[0]).toBe(FERNANDO);
    expect(enviar.mock.calls[0]?.[1]).toContain('| 09h\n👨‍⚖️ Responsável: Dr. Fernando\nTotal: 2 clientes');
    a.dados.mensagens.push(msg('escritorio', 'O processo está aguardando a sentença; avisaremos assim que sair.', dia(0, '15:00'), EQUIPE));
    await enviarRelatoriosAdvogado(x.db, AGORA, { enviar });
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar.mock.calls[1]?.[1]).toContain('| 16h\n👨‍⚖️ Responsável: Dr. Fernando\nTotal: 1 cliente aguardando retorno.');
  });
  it('nome salvo na agenda do escritório; sem contato salvo, o número; nunca o perfil do WhatsApp', async () => {
    const salvo = conv('a', tel(1), [msg('cliente', 'Como está meu processo?', dia(2))], { nomePerfilWhatsApp: 'Perfil Salvo' });
    const naoSalvo = conv('b', tel(2), [msg('cliente', 'Como está meu processo?', dia(2))], { nomePerfilWhatsApp: 'Perfil Solto' });
    const x = banco([{ id: 'a', dados: salvo }, { id: 'b', dados: naoSalvo }], { [chaveContatoConversa(salvo)]: { telefone: tel(1), agenda: 'Mariana Fictícia RT', salvo: true } as NomeContatoWhatsApp });
    const enviar = vi.fn(async (_n: string, _t: string) => ({ ok: true }));
    await enviarRelatoriosAdvogado(x.db, NOVE, { enviar });
    const texto = enviar.mock.calls[0]![1];
    expect(texto).toContain('• Mariana Fictícia RT — Andamento do processo | 2 dias');
    expect(texto).toContain('• +55 11 99000-0002 — Andamento do processo | 2 dias');
    expect(texto).not.toMatch(/Perfil/);
  });
  it('agenda de nomes fora: nada reservado nem enviado; volta na execução seguinte', async () => {
    const x = banco([{ id: 'a', dados: conv('a', tel(1), [msg('cliente', 'Como está meu processo?', dia(2))]) }]);
    const enviar = vi.fn(async () => ({ ok: true }));
    x.falhar.agenda = true;
    await enviarRelatoriosAdvogado(x.db, NOVE, { enviar });
    expect(enviar).not.toHaveBeenCalled();
    expect(x.monitor.size).toBe(0);
    x.falhar.agenda = false;
    await enviarRelatoriosAdvogado(x.db, new Date(NOVE.getTime() + 300000), { enviar });
    expect(enviar).toHaveBeenCalledTimes(1);
  });
  it('lista dividida: parte incerta é conferida no UltraMsg e só o que falta sai depois', async () => {
    const casos = Array.from({ length: 70 }, (_, i) => ({ id: `c${i}`, dados: conv(`c${i}`, tel(100 + i), [msg('cliente', 'Como está meu processo? Tenho também uma dúvida sobre a perícia', dia(2))]) }));
    const x = banco(casos);
    const textos: string[] = [];
    let queda = true;
    const enviar = vi.fn(async (_n: string, t: string) => { if (queda && t.includes('Parte 2/')) { textos.push(t); queda = false; return { ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }; } textos.push(t); return { ok: true }; });
    await enviarRelatoriosAdvogado(x.db, NOVE, { enviar });
    const id = idRelatorio(FERNANDO, '2026-12-15', '09:00');
    expect(x.monitor.get(id)).toMatchObject({ estado: 'incerto', partesAceitas: 1 });
    const conferir = vi.fn(async () => ({ estado: 'encontrada' as const }));
    for (const min of [6, 12, 18]) await enviarRelatoriosAdvogado(x.db, new Date(NOVE.getTime() + min * 60000), { enviar, conferir });
    expect(conferir).toHaveBeenCalledWith(expect.objectContaining({ referencia: `${id}:p2` }));
    expect(x.monitor.get(id)).toMatchObject({ estado: 'enviado' });
    const linhas = textos.flatMap(t => t.split('\n').filter(l => l.startsWith('• ')));
    expect(linhas).toHaveLength(70);
    expect(new Set(linhas).size).toBe(70);
  });
});
