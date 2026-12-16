import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio } from '@/lib/escritorio';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../../mock-data';
import type { OfficeState } from '../../office';
import { nomeDoCaso, nomeRegistrado } from '../nome-cliente';

/**
 * Painel das automações críticas (Integrações): relatório do Fernando e confirmação 40 min antes.
 * Só advogada sênior ou admin. Leitura com o cliente privilegiado no servidor (as tabelas de estado são só do
 * service role); nada de dado de cliente além do primeiro nome e dos 4 últimos dígitos do telefone.
 * Com o Agente de Confirmação ligado, as consultas de hoje mostram as três mensagens dele no lugar da de 40 min.
 * Ações: executar agora (mesma camada, trava e tarefas idempotentes do agendador) e envio de TESTE marcado como teste,
 * só para destinatário autorizado (WhatsApp do responsável ou número de teste da administração), nunca para cliente.
 */
type Db = SupabaseClient<Database>;

async function exigirGestor(supabase: Db, userId: string) {
  const [senior, admin] = await Promise.all([
    supabase.rpc('has_role', { _user_id: userId, _role: 'advogada_senior' }),
    supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }),
  ]);
  if (!senior.data && !admin.data) throw new Error('Seu perfil não permite ver ou testar as automações críticas.');
  const perfil = await supabase.from('profiles').select('nome').eq('id', userId).maybeSingle();
  return perfil.data?.nome ?? 'usuário';
}

const primeiroNome = (n: string | undefined) => (n ?? '').trim().split(/\s+/)[0]?.slice(0, 30) || 'Cliente';
const ROTULO_EVENTO: Record<string, string> = { lista: 'lista do dia', nao_confirmou: 'não confirmou', pediu_remarcacao: 'pediu remarcação', remarcada: 'remarcada' };
const ROTULO_SECAO = { confirmados: 'presença confirmada', aguardando: 'aguardando confirmação', remarcacao: 'em remarcação', cancelada: 'cancelada' } as const;
const final4 = (t: string | null | undefined) => { const d = (t ?? '').replace(/\D/g, ''); return d ? `••••${d.slice(-4)}` : '—'; };

function partesSP(d: Date) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(d).map(p => [p.type, p.value]));
}

/** Próximos horários do relatório (dias úteis, sem feriado nacional), a partir de agora. */
export async function proximosRelatorios(horarios: string[], agora: Date, quantos = 4): Promise<string[]> {
  const { feriadoNacional } = await import('../schedule-rules');
  const out: string[] = [];
  for (let d = 0; d < 10 && out.length < quantos; d++) {
    const p = partesSP(new Date(agora.getTime() + d * 86400000));
    if (p['weekday'] === 'Sat' || p['weekday'] === 'Sun') continue;
    const dia = `${p['year']}-${p['month']}-${p['day']}`;
    if (feriadoNacional(dia)) continue;
    for (const h of [...horarios].sort()) {
      const t = new Date(`${dia}T${h}:00-03:00`);
      if (t.getTime() > agora.getTime() && out.length < quantos) out.push(t.toISOString());
    }
  }
  return out;
}

export const lerAutomacoesCriticas = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const agora = new Date();
    const { ID_CAMADA } = await import('./camada-estado');
    const { listarTarefas } = await import('./tarefas.server');
    const { destinatariosRelatorio, soConfigDeGestores } = await import('../relatorio-advogado.server');
    const { lerConfigSecretaria } = await import('../secretaria/config');
    const { decidirConfirmacaoOperacional, impedimentoConfirmacao, previstaConfirmacao } = await import('./confirmacao');
    const { consultaNoDia } = await import('../confirmacao-consulta');
    const { etapasDoPainel, ROTULO_ETAPA, secaoDaLista } = await import('../agente-confirmacao');
    const { agenteConfirmacaoLigado } = await import('../secretaria/secretaria.server');
    const desde = new Date(agora.getTime() - 3 * 86400000).toISOString();
    const { ID_INICIO_CAMADA } = await import('./camada-estado');
    const [camada, relatorios, ws, lista, canal, inicio] = await Promise.all([
      db.from('ana_monitoramento').select('estado').eq('id', ID_CAMADA).maybeSingle(),
      db.from('ana_monitoramento').select('id,estado,verificado_em').like('id', 'relatorio-advogado:%').gte('verificado_em', desde).order('verificado_em', { ascending: false }).limit(20),
      db.from('office_workspace').select('owner_id,dados'),
      db.from('casos').select('id,consulta:dados->>consultaAgendada').not('dados->>consultaAgendada', 'is', null),
      db.from('atendimento_canal_config').select('canal_ativo,agente_ativo').eq('id', true).maybeSingle(),
      db.from('ana_monitoramento').select('estado').eq('id', ID_INICIO_CAMADA).maybeSingle(),
    ]);
    const tarefas = await listarTarefas(db, new Date(agora.getTime() - 36 * 3600000).toISOString(), 150).catch(() => []);
    const workspaces = (ws.data ?? []) as { owner_id: string; dados: unknown }[];
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    // Só para mostrar os próximos envios: sem os papéis, mostra o padrão (o envio de verdade para, em soConfigDeGestores).
    const { lista: destinatarios } = destinatariosRelatorio(await soConfigDeGestores(db, workspaces).catch(() => workspaces.map(w => ({ ...w, dados: null }))), agora);
    const proximos = await Promise.all(destinatarios.map(async d => ({ responsavel: d.responsavel, numero: final4(d.numero), horarios: d.horarios, proximos: await proximosRelatorios(d.horarios, agora) })));
    // Consultas de hoje ainda não começadas: quando a confirmação sai e se há impedimento conhecido agora.
    const hoje = ((lista.data ?? []) as unknown as { id: string; consulta: string | null }[]).filter(r => r.consulta && consultaNoDia(r.consulta, agora) && Date.parse(r.consulta) > agora.getTime());
    let consultas: { conversaId: string; nome: string; telefone: string; inicio: string; previstaPara: string; situacao: string; agente: { situacao: string; etapas: ReturnType<typeof etapasDoPainel> } | null }[] = [];
    if (hoje.length) {
      const ids = hoje.map(r => r.id);
      const [rows, contatos] = await Promise.all([
        db.from('casos').select('id,owner_id,nome,dados').in('id', ids),
        db.from('atendimento_contatos_teste').select('conversa_id,contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').in('conversa_id', ids),
      ]);
      const porConversa = new Map((contatos.data ?? []).filter(c => c.conversa_id).map(c => [c.conversa_id as string, c.contato_externo]));
      const estados = new Map(workspaces.map(w => [w.owner_id, w.dados as OfficeState]));
      const { bloqueadoPorTeste, nivelPermissao } = await import('../secretaria/config');
      const { automacaoSuspensa } = await import('../instrucoes-operacionais');
      const { defaultAutomations } = await import('../../atendimento');
      consultas = ((rows.data ?? []) as unknown as { id: string; owner_id: string; nome: string; dados: Conversa }[]).map(r => {
        const state = estados.get(r.owner_id);
        const cfg = lerConfigSecretaria((state as { secretaria?: unknown } | undefined)?.secretaria);
        const contato = porConversa.get(r.id);
        const inicio = r.dados.consultaAgendada ?? '';
        const entrada = {
          conversa: r.dados, antecedenciaMin: cfg.confirmacaoAntecedenciaMin,
          automacaoLigada: (state?.automations?.lembreteConsulta ?? defaultAutomations.lembreteConsulta) !== false,
          permissao: nivelPermissao(cfg, 'confirmacao_consulta'), suspensaPorInstrucao: !!automacaoSuspensa(state, 'confirmacoes', agora),
          contato, bloqueadoPorTeste: bloqueadoPorTeste(cfg, contato), canalAtivo: canal.data?.canal_ativo === 'ultramsg',
          annePausada: canal.data?.agente_ativo === false,
        };
        const d = decidirConfirmacaoOperacional(entrada, agora);
        const agente = agenteConfirmacaoLigado(state) ? { situacao: ROTULO_SECAO[secaoDaLista(r.dados) ?? 'cancelada'], etapas: etapasDoPainel(r.dados) } : null;
        const impedido = agente ? impedimentoConfirmacao(entrada, inicio, agora)?.motivo : undefined;
        const situacao = d.tipo === 'aguardar' ? 'prevista' : d.tipo === 'enviar' ? 'saindo agora' : d.tipo === 'ignorar' ? d.motivo : d.tipo === 'cancelar' ? `não sai: ${d.motivo}` : d.motivo === 'anne_pausada' ? 'não sai: Anne pausada' : `não sai: ${d.motivo.replace(/_/g, ' ')}`;
        return { conversaId: r.id, nome: primeiroNome(nomeRegistrado(r.dados) || nomeDoCaso({ ...r.dados, nome: r.nome })), telefone: final4(contato ?? r.dados.telefone), inicio, previstaPara: previstaConfirmacao(inicio, cfg.confirmacaoAntecedenciaMin), situacao: agente ? (impedido ? `não sai: ${impedido === 'sem_vinculo' ? 'sem número do WhatsApp vinculado' : impedido.replace(/_/g, ' ')}` : '') : situacao, agente };
      }).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
    }
    const cfgPrincipal = lerConfigSecretaria(((workspaces.find(w => w.owner_id === conta)?.dados) as { secretaria?: unknown } | undefined)?.secretaria);
    return {
      agora: agora.toISOString(),
      camada: (camada.data?.estado ?? null) as unknown as import('./camada-estado').EstadoCamada | null,
      inicio: (inicio.data?.estado ?? null) as unknown as import('./camada-estado').InicioCamada | null,
      canal: { whatsapp: canal.data?.canal_ativo ?? 'desconhecido', anneConversacional: canal.data?.agente_ativo === true },
      relatorios: ((relatorios.data ?? []) as { id: string; estado: unknown; verificado_em: string }[]).filter(r => r.id.startsWith('relatorio-advogado:')).map(r => {
        const [, , horario] = /^relatorio-advogado:(\d+):(.+)$/.exec(r.id) ?? [];
        const e = r.estado as import('../relatorio-advogado.server').EstadoRelatorioAdvogado;
        return { id: r.id.replace(/:\d{8,}(\d{4}):/, ':••••$1:'), horario: horario ?? '', estado: e.estado, tentativas: e.tentativas, pendentes: e.pendentes ?? null, verificacao: e.verificacao ?? null, enviadoEm: e.enviadoEm ?? null, erro: e.erro ?? null, definitiva: !!e.definitiva, teste: !!e.teste };
      }),
      proximosRelatorios: proximos,
      tarefas: tarefas.map(t => ({ id: t.id.replace(/:\d{4,}(\d{4}):/, ':••••$1:'), tipo: t.tipo, status: t.status, previstaPara: t.previstaPara, validaAte: t.validaAte, tentativas: t.tentativas, maxTentativas: t.maxTentativas, aceitaEm: t.aceitaEm ?? null, entregueEm: t.entregueEm ?? null, erro: t.erro ?? null, motivo: t.motivo ?? null, etapa: ROTULO_ETAPA[t.referencia.etapa as keyof typeof ROTULO_ETAPA] ?? ROTULO_EVENTO[t.referencia.evento ?? ''] ?? null, inicio: t.referencia.inicio ?? null, telefone: t.referencia.telefoneFinal ?? null, conversaId: t.referencia.conversaId ?? null, teste: !!t.teste, historico: t.historico.slice(-4) })),
      consultasHoje: consultas,
      antecedenciaMin: cfgPrincipal.confirmacaoAntecedenciaMin,
      agenteConfirmacao: agenteConfirmacaoLigado(workspaces.find(w => w.owner_id === conta)?.dados as OfficeState | undefined),
      teste: { numeroConfirmacao: cfgPrincipal.testeAutomacoes.numero ? final4(cfgPrincipal.testeAutomacoes.numero) : null, responsavel: cfgPrincipal.encaminhamento.responsavel, numeroResponsavel: final4(cfgPrincipal.encaminhamento.whatsapp) },
    };
  });

/** Executa agora a camada crítica (mesma trava e mesmas tarefas idempotentes: nunca duplica nada). */
export const executarAutomacoesAgora = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const autor = await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { executarCamadaOperacional } = await import('./camada.server');
    const r = await executarCamadaOperacional(supabaseAdmin, new Date(), { origem: 'manual' });
    await supabaseAdmin.rpc('registrar_audit_log', { p_ator: autor.slice(0, 80), p_perfil: 'gestor', p_acao: 'automacoesCriticas', p_resumo: 'Execução manual das automações críticas pelo painel', p_status: 'sucesso' });
    return 'ignorado' in r ? { ok: false as const, motivo: r.ignorado } : { ok: r.ok, falhas: r.historico[0]?.falhas ?? [] };
  });

const INTERVALO_TESTE_MS = 2 * 60000;

/**
 * Envio de teste, marcado como TESTE no texto e no registro:
 * - relatório: o relatório real do momento (só leitura da fila) para o WhatsApp do responsável configurado;
 * - confirmação: o modelo oficial preenchido com um horário fictício para o número de teste da administração;
 * - Agente de Confirmação: a mensagem oficial de 3 horas antes, com nome e horário fictícios, para o mesmo número;
 * - grupo: um aviso de teste no grupo EQUIPE CS, que confere se o sistema acha o grupo e consegue escrever nele.
 * O teste da confirmação nunca vai para número de contato de cliente; o do relatório vai para o WhatsApp do
 * responsável (da equipe). No máximo um teste de cada tipo a cada 2 minutos.
 */
export const enviarTesteAutomacao = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ tipo: z.enum(['relatorio_fernando', 'confirmacao_consulta', 'agente_confirmacao', 'agente_grupo']) }))
  .handler(async ({ data, context }) => {
    const autor = await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const agora = new Date();
    const { chaveTeste, novaTarefa, avancar, classificarFalha } = await import('./tarefas');
    const { listarTarefas, obterOuCriarTarefa, salvarTarefa } = await import('./tarefas.server');
    const recentes = (await listarTarefas(db, new Date(agora.getTime() - INTERVALO_TESTE_MS).toISOString(), 20)).filter(t => t.teste && t.tipo === data.tipo);
    if (recentes.length) throw new Error('Já houve um teste deste tipo há menos de 2 minutos. Aguarde para não lotar o WhatsApp.');
    const ws = await db.from('office_workspace').select('owner_id,dados');
    if (ws.error) throw new Error('Configuração indisponível.');
    const workspaces = (ws.data ?? []) as { owner_id: string; dados: unknown }[];
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    const { lerConfigSecretaria } = await import('../secretaria/config');
    const cfg = lerConfigSecretaria(((workspaces.find(w => w.owner_id === conta)?.dados) as { secretaria?: unknown } | undefined)?.secretaria);
    let numero: string, texto = '';
    let partes: { texto: string }[] = [];
    if (data.tipo === 'relatorio_fernando') {
      // O WhatsApp do responsável é da equipe (03/12/2026): configurado por sênior/admin e ignorado pelo webhook. Uma
      // conversa com esse número no Atendimento (o próprio Fernando escrevendo ao escritório) não faz dele cliente;
      // antes, ela bloqueava o teste com "pertence a um contato de cliente".
      if (!cfg.encaminhamento.whatsapp) throw new Error('WhatsApp do responsável não configurado.');
      numero = cfg.encaminhamento.whatsapp;
      const { destinatariosRelatorio, pendenciasDoDestinatario, soConfigDeGestores } = await import('../relatorio-advogado.server');
      const { horaSP } = await import('../encaminhamento-advogado');
      const { textoRelatorioFernando } = await import('../relatorio-fernando');
      const { lista, configPorOwner } = destinatariosRelatorio(await soConfigDeGestores(db, workspaces), agora);
      const d = lista.find(x => x.numero === numero) ?? lista[0];
      if (!d) throw new Error('Relatório do responsável desligado na configuração.');
      numero = d.numero;
      const { itens } = await pendenciasDoDestinatario(db, d, configPorOwner, agora);
      partes = textoRelatorioFernando(itens, { horario: horaSP(agora), responsavel: d.responsavel }).partes.map(p => ({ texto: `🧪 TESTE DO MANAGER ADV — não substitui o relatório das 09h/16h\n\n${p.texto}` }));
    } else if (data.tipo === 'agente_grupo') {
      numero = '';
      texto = '🧪 TESTE DO MANAGER ADV\n\nAviso de teste do Agente de Confirmação. Nenhuma consulta foi alterada.';
    } else {
      if (!cfg.testeAutomacoes.numero) throw new Error('Configure o número de teste em Automações do atendimento → Secretaria digital (modo de teste) para testar a confirmação.');
      numero = cfg.testeAutomacoes.numero.startsWith('55') ? cfg.testeAutomacoes.numero : `55${cfg.testeAutomacoes.numero}`;
      // A confirmação de teste simula uma mensagem a cliente: nunca para o número de alguém do Atendimento.
      const { mesmoTelefone } = await import('../../projuris/telefone');
      const telefones = await db.from('casos').select('telefone:dados->>telefone').like('dados->>telefone', `%${numero.slice(-8)}`);
      if (telefones.error) throw new Error('Não foi possível conferir o número de teste.');
      if (((telefones.data ?? []) as unknown as { telefone: string | null }[]).some(t => mesmoTelefone(t.telefone, numero))) throw new Error('O número de teste pertence a um contato de cliente; teste não enviado.');
      const { textoConfirmacao40 } = await import('../confirmacao-consulta');
      const { lerBiblioteca } = await import('../biblioteca/renderizar');
      const ficticio = new Date(Math.ceil((agora.getTime() + 40 * 60000) / (10 * 60000)) * 10 * 60000).toISOString();
      const estado = workspaces.find(w => w.owner_id === conta)?.dados as { bibliotecaMensagens?: unknown } | undefined;
      const { textoEtapaAgente, versaoAgente } = await import('../agente-confirmacao');
      const modelo = data.tipo === 'agente_confirmacao' ? textoEtapaAgente('tres_horas', versaoAgente(agora.toISOString(), 1), { nome: 'Cliente Teste', inicio: new Date(Math.ceil((agora.getTime() + 180 * 60000) / (10 * 60000)) * 10 * 60000).toISOString() })
        : textoConfirmacao40(ficticio, agora, lerBiblioteca(estado?.bibliotecaMensagens)).texto;
      if (!modelo) throw new Error('Modelo da mensagem indisponível.');
      texto = `🧪 TESTE DO MANAGER ADV — não é uma consulta real\n\n${modelo}`;
    }
    const destino = data.tipo === 'agente_grupo' ? 'grupo EQUIPE CS' : final4(numero);
    const tarefa = await obterOuCriarTarefa(db, novaTarefa({ id: chaveTeste(data.tipo, agora), tipo: data.tipo, previstaPara: agora.toISOString(), validaAte: new Date(agora.getTime() + 10 * 60000).toISOString(), maxTentativas: 1, referencia: { ...(numero ? { telefoneFinal: final4(numero) } : {}), destinatario: autor.slice(0, 40) }, teste: true }, agora));
    const reservada = avancar(tarefa, 'processando', agora, { tentativas: 1, processandoDesde: agora.toISOString() });
    if (!(await salvarTarefa(db, tarefa, reservada))) throw new Error('Teste já em andamento.');
    const ultramsg = await import('../canais/ultramsg');
    const r = data.tipo === 'relatorio_fernando' ? await (await import('../relatorio-advogado.server')).enviarPartesRelatorio(numero, partes, (n, t) => ultramsg.enviarTextoResponsavel(n, t)) : data.tipo === 'agente_grupo' ? await ultramsg.enviarTextoGrupoEquipe(texto) : await ultramsg.enviarTextoTesteAutorizado(numero, texto);
    const final = r.ok ? avancar(reservada, 'enviada', agora, { aceitaEm: agora.toISOString(), ...(r.idExterno ? { idExterno: r.idExterno } : {}), processandoDesde: undefined }, 'teste aceito pelo WhatsApp')
      : avancar(reservada, classificarFalha(r) === 'ambigua' ? 'incerta' : 'falhou', agora, { erro: (r.erro ?? 'Envio recusado.').slice(0, 160), processandoDesde: undefined }, 'teste não confirmado');
    await salvarTarefa(db, reservada, final);
    await db.rpc('registrar_audit_log', { p_ator: autor.slice(0, 80), p_perfil: 'gestor', p_acao: 'testeAutomacao', p_resumo: `Teste de ${{ relatorio_fernando: 'relatório do Fernando', confirmacao_consulta: 'confirmação de consulta', agente_confirmacao: 'mensagem do Agente de Confirmação', agente_grupo: 'aviso do Agente de Confirmação' }[data.tipo]} para ${destino}: ${r.ok ? 'aceito pelo WhatsApp' : 'não enviado'}`, p_status: r.ok ? 'sucesso' : 'erro', ...(r.ok ? {} : { p_erro: (r.erro ?? '').slice(0, 160) }) });
    return { ok: r.ok, destino, erro: r.ok ? null : r.erro ?? 'Envio recusado.' };
  });

export type PainelAutomacoesCriticas = Awaited<ReturnType<typeof lerAutomacoesCriticas>>;
