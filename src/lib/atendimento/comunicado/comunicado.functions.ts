import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import type { Database } from '@/integrations/supabase/types';

/**
 * Comunicado de segurança (Integrações): montar a lista a partir do WhatsApp oficial, iniciar o envio (uma vez só),
 * pausar/retomar e acompanhar. Só advogada sênior ou admin. O painel nunca recebe telefone completo: só contagens e,
 * nos erros, os 4 últimos dígitos.
 */
type Db = SupabaseClient<Database>;

async function exigirGestor(supabase: Db, userId: string) {
  const [senior, admin] = await Promise.all([
    supabase.rpc('has_role', { _user_id: userId, _role: 'advogada_senior' }),
    supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }),
  ]);
  if (!senior.data && !admin.data) throw new Error('Seu perfil não permite ver ou enviar o comunicado.');
  const perfil = await supabase.from('profiles').select('nome').eq('id', userId).maybeSingle();
  return perfil.data?.nome ?? 'usuário';
}

/** Contatos bloqueados no Atendimento (página a página: o banco corta cada leitura em 1.000 linhas). */
async function lerBloqueados(db: Db): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < 50; i++) {
    const r = await db.from('atendimento_contatos_teste').select('contato_externo').eq('canal', 'ultramsg').eq('status', 'bloqueado').order('contato_externo').range(i * 1000, i * 1000 + 999);
    if (r.error) throw new Error('Não foi possível ler os contatos bloqueados.');
    const lote = (r.data ?? []).map(x => x.contato_externo).filter((x): x is string => typeof x === 'string');
    out.push(...lote);
    if (lote.length < 1000) break;
  }
  return out;
}

export const lerComunicado = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { lerCampanha } = await import('./comunicado.server');
    const m = await import('./comunicado');
    const c = await lerCampanha(db);
    const agora = new Date();
    const [camada, canal] = await Promise.all([
      db.from('ana_monitoramento').select('estado').eq('id', (await import('../operacional/camada-estado')).ID_CAMADA).maybeSingle(),
      db.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle(),
    ]);
    const estadoCamada = camada.data?.estado as { ultimaExecucao?: string; whatsapp?: { estado?: string }; partes?: Record<string, { ok?: boolean; erro?: string; resumo?: Record<string, unknown> }> } | null;
    const parte = estadoCamada?.partes?.['comunicado'];
    return {
      agora: agora.toISOString(),
      texto: m.TEXTO_COMUNICADO,
      janela: m.JANELA,
      dentroDaJanela: m.dentroDaJanela(agora),
      whatsapp: estadoCamada?.whatsapp?.estado ?? null,
      canalAtivo: canal.data?.canal_ativo === 'ultramsg',
      // Última execução das automações (é ela que envia) e o que a parte do comunicado fez nela.
      execucao: { em: estadoCamada?.ultimaExecucao ?? null, erro: parte && !parte.ok ? (parte.erro ?? 'falha') : null, pulado: typeof parte?.resumo?.['pulado'] === 'string' ? String(parte.resumo['pulado']) : null },
      campanha: c ? {
        status: c.status, preparadaEm: c.preparadaEm, preparadaPor: c.preparadaPor, resumo: c.resumo,
        opcoes: c.opcoes ?? null, iniciadaEm: c.iniciadaEm ?? null, iniciadaPor: c.iniciadaPor ?? null, concluidaEm: c.concluidaEm ?? null,
        total: c.fila.length, restantes: m.restantes(c), contagens: c.contagens, ultimoEnvioEm: c.ultimoEnvioEm ?? null, proximoEnvioEm: c.proximoEnvioEm ?? null,
        erros: c.erros.slice(-5).reverse(), historico: c.historico.slice(-8).reverse(),
        // Quantos entrariam em cada combinação (o painel mostra o total antes de confirmar).
        combinacoes: {
          conversas: m.filtrarDestinos(c.destinos, { incluirAgenda: false, incluirBloqueados: false }).length,
          conversasBloqueados: m.filtrarDestinos(c.destinos, { incluirAgenda: false, incluirBloqueados: true }).length,
          agenda: m.filtrarDestinos(c.destinos, { incluirAgenda: true, incluirBloqueados: false }).length,
          agendaBloqueados: m.filtrarDestinos(c.destinos, { incluirAgenda: true, incluirBloqueados: true }).length,
        },
      } : null,
    };
  });

/** Lê conversas e agenda do WhatsApp oficial (só leitura) e grava a lista. Pode ser refeita até o envio começar. */
export const prepararComunicado = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const autor = await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { lerCampanha, salvarCampanha } = await import('./comunicado.server');
    const { montarDestinos, novaCampanha } = await import('./comunicado');
    const atual = await lerCampanha(db);
    if (atual && atual.status !== 'preparada') throw new Error('O comunicado já foi iniciado; ele sai uma vez só e a lista não muda mais.');
    const { lerChatsEContatosUltramsg } = await import('../canais/ultramsg');
    const [whats, bloqueados] = await Promise.all([lerChatsEContatosUltramsg(), lerBloqueados(db)]);
    const { destinos, resumo } = montarDestinos({ chats: whats.chats, contatos: whats.contatos, bloqueados, proprio: whats.proprio });
    if (!destinos.length) throw new Error('O WhatsApp não devolveu nenhum contato individual.');
    const agora = new Date();
    const nova = novaCampanha(destinos, resumo, autor, agora);
    const gravou = await salvarCampanha(db, atual, atual ? { ...nova, versao: atual.versao + 1 } : nova);
    if (!gravou) throw new Error('A lista mudou enquanto era montada. Atualize a página e tente de novo.');
    await db.rpc('registrar_audit_log', { p_ator: autor.slice(0, 80), p_perfil: 'gestor', p_acao: 'comunicadoGolpe', p_resumo: `Lista do comunicado montada: ${resumo.total} contatos (${resumo.conversas} com conversa, ${resumo.soAgenda} só na agenda, ${resumo.bloqueados} bloqueados)`, p_status: 'sucesso' });
    return resumo;
  });

/** Inicia o envio (uma vez só). `total` é o número que a pessoa viu na tela: se a lista mudou, nada começa. */
export const iniciarComunicado = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ incluirAgenda: z.boolean(), incluirBloqueados: z.boolean(), porMinuto: z.union([z.literal(1), z.literal(2)]), total: z.number().int().min(1) }))
  .handler(async ({ data, context }) => {
    const autor = await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { lerCampanha, salvarCampanha } = await import('./comunicado.server');
    const { filtrarDestinos, iniciarCampanha } = await import('./comunicado');
    const atual = await lerCampanha(db);
    if (!atual) throw new Error('Monte a lista de contatos antes de iniciar.');
    const opcoes = { incluirAgenda: data.incluirAgenda, incluirBloqueados: data.incluirBloqueados, porMinuto: data.porMinuto };
    if (atual.status === 'preparada' && filtrarDestinos(atual.destinos, opcoes).length !== data.total) throw new Error('A lista mudou desde que a tela foi aberta. Confira o total e confirme de novo.');
    const nova = iniciarCampanha(atual, opcoes, autor, new Date());
    if (!(await salvarCampanha(db, atual, nova))) throw new Error('O comunicado mudou enquanto era iniciado. Atualize a página.');
    await db.rpc('registrar_audit_log', { p_ator: autor.slice(0, 80), p_perfil: 'gestor', p_acao: 'comunicadoGolpe', p_resumo: `Envio do comunicado iniciado para ${nova.fila.length} contatos (${data.porMinuto} por minuto, agenda ${data.incluirAgenda ? 'incluída' : 'fora'}, bloqueados ${data.incluirBloqueados ? 'incluídos' : 'fora'})`, p_status: 'sucesso' });
    return { total: nova.fila.length };
  });

export const pausarComunicado = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ acao: z.enum(['pausar', 'retomar']) }))
  .handler(async ({ data, context }) => {
    const autor = await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { lerCampanha, salvarCampanha } = await import('./comunicado.server');
    const { pausarOuRetomar } = await import('./comunicado');
    for (let t = 0; t < 3; t++) {
      const atual = await lerCampanha(db);
      if (!atual) throw new Error('Nenhum comunicado em envio.');
      const nova = pausarOuRetomar(atual, data.acao, autor, new Date());
      if (await salvarCampanha(db, atual, nova)) {
        await db.rpc('registrar_audit_log', { p_ator: autor.slice(0, 80), p_perfil: 'gestor', p_acao: 'comunicadoGolpe', p_resumo: data.acao === 'pausar' ? 'Envio do comunicado pausado' : 'Envio do comunicado retomado', p_status: 'sucesso' });
        return { status: nova.status };
      }
    }
    throw new Error('O envio está avançando agora; tente de novo em alguns segundos.');
  });

/**
 * Conversas atingidas pelo comunicado enviado antes do reconhecimento no webhook (`correcao-pausa.ts`): conferir
 * (`aplicar: false`, só leitura) ou corrigir. Procura no banco só conversas alteradas nos últimos 7 dias cujo
 * histórico tem a frase do comunicado; lê os dados em lotes pequenos. Idempotente: pode rodar de novo.
 */
export const corrigirPausasComunicado = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ aplicar: z.boolean() }))
  .handler(async ({ data, context }) => {
    const autor = await exigirGestor(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { analisarConversa, corrigirConversa, ROTULO_MANTIDA } = await import('./correcao-pausa');
    const { conversasPorIds, emLotes } = await import('../conversas-lote.server');
    const { atualizarConversa } = await import('../ana.server');
    const { final4 } = await import('./comunicado');
    const agora = new Date();
    const desde = new Date(agora.getTime() - 7 * 86400000).toISOString();
    const lerIds = async (comTexto: boolean) => {
      const ids: string[] = [];
      for (let de = 0; de < 50000; de += 1000) {
        let q = db.from('casos').select('id').gte('updated_at', desde);
        if (comTexto) q = q.ilike('dados->>mensagens', '%se passando pela Dra%');
        const r = await q.order('id').range(de, de + 999);
        if (r.error) throw new Error('Não foi possível procurar as conversas.');
        ids.push(...(r.data ?? []).map(x => x.id));
        if ((r.data ?? []).length < 1000) break;
      }
      return ids;
    };
    // Filtro pelo texto no banco; se o banco recusar o filtro, lê as alteradas no período (mais lento, mesmo resultado).
    const ids = await lerIds(true).catch(() => lerIds(false));
    const itens: { nome: string; telefone: string; retomar: boolean; motivo: string | null; clienteDepois: boolean; mensagens: number }[] = [];
    let mensagens = 0, retomar = 0, clienteDepois = 0, corrigidas = 0, falhas = 0;
    const mantidas: Record<string, number> = {};
    for (const lote of emLotes(ids, 25)) {
      const rows = await conversasPorIds<{ id: string; nome: string | null; dados: import('../../mock-data').Conversa }>(db, lote, 'id,nome,dados');
      for (const r of rows) {
        const a = r.dados && Array.isArray(r.dados.mensagens) ? analisarConversa(r.dados) : undefined;
        if (!a) continue;
        mensagens += a.mensagens;
        if (a.retomar) retomar++; else if (a.motivo) mantidas[ROTULO_MANTIDA[a.motivo]] = (mantidas[ROTULO_MANTIDA[a.motivo]] ?? 0) + 1;
        if (a.clienteDepois) clienteDepois++;
        itens.push({ nome: ((r.nome || r.dados.nome) ?? '').trim().split(/\s+/)[0]?.slice(0, 30) || 'Contato', telefone: final4(String(r.dados.telefone ?? '')), retomar: a.retomar, motivo: a.motivo ? ROTULO_MANTIDA[a.motivo] : null, clienteDepois: a.clienteDepois, mensagens: a.mensagens });
        if (data.aplicar) {
          try { await atualizarConversa(db, r.id, c => corrigirConversa(c, agora)); corrigidas++; } catch { falhas++; }
        }
      }
    }
    if (data.aplicar) {
      await db.rpc('registrar_audit_log', { p_ator: autor.slice(0, 80), p_perfil: 'gestor', p_acao: 'comunicadoGolpe', p_resumo: `Correção das conversas atingidas pelo comunicado: ${corrigidas} corrigidas (${mensagens} mensagens reclassificadas, Anne retomada em ${retomar})${falhas ? `, ${falhas} falharam` : ''}`, p_status: falhas ? 'erro' : 'sucesso' });
    }
    return {
      conversas: itens.length, mensagens, retomar, clienteDepois, mantidas, aplicado: data.aplicar, corrigidas, falhas,
      // Quem a Anne volta a atender primeiro; a lista mostra no máximo 60.
      itens: itens.sort((x, y) => Number(y.retomar) - Number(x.retomar)).slice(0, 60),
    };
  });

export type PainelComunicado = Awaited<ReturnType<typeof lerComunicado>>;
export type CorrecaoPausas = Awaited<ReturnType<typeof corrigirPausasComunicado>>;
