import { timestampWhatsApp } from '@/lib/atendimento/conversation-order';
import { createFileRoute } from '@tanstack/react-router';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Mensagem } from '@/lib/mock-data';
import { mascararContato } from '@/lib/atendimento/canal-envio';
import { classificarEntrada } from '@/lib/atendimento/intake-rules';
import { chaveTelefone } from '@/lib/atendimento/telefone';
import { numeroWhatsApp } from '@/lib/atendimento/canais/ultramsg';
import { horarioDaRespostaNumerica, textoEscolhaHorario } from '@/lib/atendimento/botoes-horario';
import { iniciarAtendimentoAutomatico } from '@/lib/atendimento/initial-attendance';
import { anexoDoSistema, decidirEntradaWhatsApp, destinoIgnoradoWhatsApp, esperasEcoManual, mensagemDoSistema } from '@/lib/atendimento/entrada-whatsapp';
import type { Conversa } from '@/lib/mock-data';
import type { AIMode } from '@/lib/atendimento';
import { numeroWhatsAppAtendido } from '@/lib/atendimento/production-channel';
import { aplicarAck, ecoDaConfirmacao, statusDoAck, vincularEco, type StatusRecibo } from '@/lib/atendimento/recibos-whatsapp';
import { analisavel, extensaoDoTipo, LIMITE_ARQUIVO_BYTES, tipoDoArquivo } from '@/lib/atendimento/arquivos-drive';

function seguroIgual(a: string, b: string) {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}


const Payload = z.object({
  event_type: z.string().max(60),
  instanceId: z.union([z.string(), z.number()]).optional(),
  data: z.object({
    id: z.string().max(300),
    from: z.string().max(80),
    to: z.string().max(80).optional(),
    body: z.string().max(16000).optional().default(''),
    type: z.string().max(30).optional().default('chat'),
    media: z.string().max(2000).optional(),
    filename: z.string().max(300).optional(),
    fromMe: z.boolean().optional(),
    timestamp: z.union([z.number(),z.string()]).optional(),
    pushname: z.string().max(200).optional(),
  }).passthrough(),
}).passthrough();

type MidiaBaixada = { bytes: Uint8Array; informado: string } | { erro: string; passageiro: boolean };

async function baixarMidia(url: string): Promise<MidiaBaixada> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok || !r.body) return { erro: 'o WhatsApp não entregou o arquivo', passageiro: r.status >= 500 || r.status === 429 };
    const reader = r.body.getReader(); const partes: Uint8Array[] = []; let total = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > LIMITE_ARQUIVO_BYTES) { await reader.cancel(); return { erro: 'arquivo acima de 16 MB', passageiro: false }; } partes.push(value); }
    const bytes = new Uint8Array(total); let o = 0; for (const p of partes) { bytes.set(p, o); o += p.length; }
    return { bytes, informado: r.headers.get('content-type') ?? '' };
  } catch { return { erro: 'falha de rede ao baixar o arquivo', passageiro: true }; }
}

/**
 * Baixa a mídia recebida (até 16 MB; PDF, imagem, vídeo, DOCX/XLSX/ODT e texto), guarda o original no caso e devolve o
 * motivo quando não guarda (a equipe vê na mensagem). A cópia ao Drive vem depois, por `sincronizarArquivosDrive`.
 */
async function guardarMidia(admin: any, url: string, nomeOriginal: string | undefined, tipo: string, caso: { id: string; owner_id: string; dados: unknown }): Promise<{ nome: string; path: string; mime: string; bytes: number } | { erro: string }> {
  try {
    if (!/^https:\/\//.test(url)) return { erro: 'link do arquivo inválido' };
    let baixada = await baixarMidia(url);
    if ('erro' in baixada && baixada.passageiro) { await new Promise(r => setTimeout(r, 800)); baixada = await baixarMidia(url); }
    if ('erro' in baixada) return { erro: baixada.erro };
    const { bytes } = baixada; const total = bytes.length;
    const mime = tipoDoArquivo(bytes, baixada.informado, nomeOriginal);
    if (!mime || !total) return { erro: 'formato de arquivo não aceito' };
    const ext = extensaoDoTipo(mime) ?? 'bin';
    const nome = (nomeOriginal || `${tipo}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`).replace(/[\\/]/g, '_').slice(0, 200);
    const path = `${caso.owner_id}/${caso.id}/${crypto.randomUUID()}/${nome}`;
    const up = await admin.storage.from('case-documents').upload(path, bytes, { upsert: false, contentType: mime });
    if (up.error) return { erro: 'o armazenamento recusou o arquivo' };
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), b => b.toString(16).padStart(2, '0')).join('');
    // Gravação condicional (mesma versão lida): sem ela, uma alteração da área de trabalho feita ao mesmo tempo
    // (pausa da IA, configurações, outro anexo) era apagada por esta cópia antiga.
    const arquivo = { id: crypto.randomUUID(), nome, path, hash, mime, bytes: total, revisado: false, contrato: false };
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      const ws = await admin.from('office_workspace').select('dados,updated_at').eq('owner_id', caso.owner_id).maybeSingle();
      if (ws.error || !ws.data?.dados) break;
      const dados = ws.data.dados as { casos?: Record<string, { arquivos?: unknown[] }> };
      const casos = { ...(dados.casos ?? {}) }; const atual = casos[caso.id] ?? {};
      casos[caso.id] = { ...atual, arquivos: [...(atual.arquivos ?? []), arquivo] };
      const w = await admin.from('office_workspace').update({ dados: { ...dados, casos }, updated_at: new Date().toISOString() }).eq('owner_id', caso.owner_id).eq('updated_at', ws.data.updated_at).select('owner_id');
      if (w.error || w.data?.length) break;
    }
    return { nome, path, mime, bytes: total };
  } catch { return { erro: 'falha ao guardar o arquivo' }; }
}

type Admin = Parameters<typeof import('@/lib/atendimento/ana.server').atualizarConversa>[0];

/**
 * Resposta digitada no celular do escritório: registra na conversa e pausa a Ana só ali.
 * Mensagens do próprio sistema (Ana ou envio pelo Manager) também chegam aqui e são reconhecidas pelo texto;
 * como podem chegar antes de serem gravadas, a conferência é repetida uma vez após alguns segundos.
 */
async function registrarRespostaManual(admin: Admin, contato: { conversa_id: string | null; contato_externo: string; status: string } | undefined, data: { id: string; body?: string; type?: string; timestamp?: string | number | undefined }, auditar: (acao: string, resumo: string, status: string) => unknown) {
  if (!contato || contato.status !== 'liberado' || !contato.conversa_id) return Response.json({ ok: true, ignorado: true });
  const conversaId = contato.conversa_id;
  const msgId = `ultramsg:${contato.contato_externo}:${data.id}`;
  const ler = async () => (await admin.from('casos').select('dados').eq('id', conversaId).maybeSingle()).data?.dados as unknown as Conversa | undefined;
  const texto = data.body ?? '';
  const chat = (data.type ?? 'chat') === 'chat';
  const sistema = (c: Conversa) => chat ? mensagemDoSistema(texto, c) : anexoDoSistema(c);
  let conversa = await ler();
  if (!conversa || conversa.mensagens.some(m => m.id === msgId)) return Response.json({ ok: true, ignorado: true });
  // O envio do sistema só é gravado depois que o UltraMsg responde e o eco pode chegar antes: confere de novo após
  // alguns segundos antes de tratar como resposta pelo celular (que pausaria a Anne e duplicaria a mensagem).
  for (const espera of sistema(conversa) ? [] : esperasEcoManual()) {
    await new Promise(r => setTimeout(r, espera));
    const nova = await ler();
    if (!nova) break;
    conversa = nova;
    if (sistema(conversa) || conversa.mensagens.some(m => m.id === msgId)) break;
  }
  if (conversa.mensagens.some(m => m.id === msgId)) return Response.json({ ok: true, ignorado: true });
  const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
  if (sistema(conversa)) {
    // Eco de anexo enviado pelo Manager: guarda o id do WhatsApp no anexo (recibos), sem pausar nem duplicar.
    if (!chat) {
      await atualizarConversa(admin, conversaId, c => {
        const limite = Date.now() - 5 * 60000;
        const i = c.mensagens.findIndex(m => m.de === 'escritorio' && !m.idWhatsApp && Date.parse(m.envioAnexo?.reservadoEm ?? '') >= limite);
        return i < 0 ? c : { ...c, mensagens: c.mensagens.map((m, j) => j === i ? { ...m, idWhatsApp: data.id } : m) };
      }).catch(() => undefined);
      return Response.json({ ok: true, sistema: true });
    }
    // Resposta da Anne que saiu mas não foi gravada (a execução caiu depois do envio): o eco do texto reservado em
    // `envioAna` prova que chegou ao cliente; grava a mensagem para a conversa não ficar sem ela no Manager.
    const reservaAna = conversa.agenteAna?.envioAna;
    const semRegistroAna = (c: Conversa) => !!reservaAna && !c.mensagens.some(m => m.respostaAnaDe === reservaAna.mensagemId);
    if (reservaAna && mensagemDoSistema(texto, { mensagens: [], agenteAna: { envioAna: reservaAna } }) && semRegistroAna(conversa)) {
      // A execução normal grava a resposta logo depois de o UltraMsg confirmar: espera um pouco antes de concluir
      // que ela caiu (nos dois sentidos a gravação é idempotente, mas assim o eco quase nunca precisa gravar).
      for (const espera of esperasEcoManual()) {
        await new Promise(r => setTimeout(r, espera));
        const nova = await ler();
        if (!nova) break;
        conversa = nova;
        if (!semRegistroAna(conversa)) break;
      }
    }
    if (reservaAna && mensagemDoSistema(texto, { mensagens: [], agenteAna: { envioAna: reservaAna } }) && semRegistroAna(conversa)) {
      await atualizarConversa(admin, conversaId, c => {
        const r = c.agenteAna?.envioAna;
        if (!r || r.mensagemId !== reservaAna.mensagemId || c.mensagens.some(m => m.respostaAnaDe === r.mensagemId || m.idWhatsApp === data.id)) return c;
        const agora = new Date();
        return {
          ...c,
          agenteAna: { ...c.agenteAna, envioAna: undefined },
          mensagens: [...c.mensagens.map(m => m.id === r.mensagemId && m.iaExecucao ? { ...m, iaExecucao: { ...m.iaExecucao, estado: 'concluida' as const } } : m),
            { id: `ana-eco:${data.id}`, de: 'escritorio' as const, texto: r.texto, hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }), dataHora: agora.toISOString(), canal: 'ultramsg', idWhatsApp: data.id, autor: 'Ana · assistente virtual', respostaAnaDe: r.mensagemId, status: 'enviada' as const }],
        };
      }).catch(() => undefined);
      return Response.json({ ok: true, sistema: true });
    }
    // Eco de envio do sistema (equipe pelo Manager ou Anne): guarda o id do WhatsApp para os recibos de entrega/leitura.
    if (vincularEco(conversa, texto, data.id)) await atualizarConversa(admin, conversaId, c => vincularEco(c, texto, data.id) ?? c).catch(() => undefined);
    // Confirmação de consulta reservada e ainda sem recibo gravado: o eco prova que saiu (a execução pode ter caído
    // antes de gravar). A tarefa operacional usa isso para nunca reenviar.
    if (ecoDaConfirmacao(conversa, texto)) await atualizarConversa(admin, conversaId, c => {
      const c40 = c.agenteAna?.confirmacao40;
      return c40 && ecoDaConfirmacao(c, texto) ? { ...c, agenteAna: { ...c.agenteAna, confirmacao40: { ...c40, ecoEm: new Date().toISOString(), idWhatsApp: data.id } } } : c;
    }).catch(() => undefined);
    return Response.json({ ok: true, sistema: true });
  }
  const agora = new Date(timestampWhatsApp(data.timestamp));
  const aviso = 'Equipe respondeu pelo celular do escritório; Ana pausada nesta conversa. Use "Retomar Ana" para devolver.';
  await atualizarConversa(admin, conversaId, c => c.mensagens.some(m => m.id === msgId) ? c : {
    ...c,
    mensagens: [...c.mensagens, { id: msgId, de: 'escritorio', texto: texto || '[arquivo enviado pelo celular do escritório]', hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }), dataHora: agora.toISOString(), canal: 'ultramsg', idExterno: data.id, autor: 'Equipe · celular do escritório', status: 'enviada' }],
    agenteAna: { ...c.agenteAna, humano: true, controleHumanoEm: new Date().toISOString(), proximoPasso: aviso },
    timeline: [...(c.timeline ?? []), { data: agora.toISOString(), evento: aviso }],
  });
  await auditar('respostaManualWhatsApp', 'Resposta pelo celular do escritório; Ana pausada na conversa', 'sucesso');
  return Response.json({ ok: true, pausada: true });
}

/** Recibo de entrega/leitura de mensagem do escritório: uma leitura e, só se o status avançar, uma gravação. */
async function registrarRecibo(admin: Admin, lidos: { ok: true; c: { conversa_id: string | null; status: string } | undefined } | { ok: false }, idWhatsApp: string, status: StatusRecibo) {
  if (!lidos.ok || !lidos.c || lidos.c.status !== 'liberado' || !lidos.c.conversa_id) return Response.json({ ok: true, ignorado: true });
  const conversaId = lidos.c.conversa_id;
  const row = await admin.from('casos').select('dados').eq('id', conversaId).maybeSingle();
  const c = row.data?.dados as unknown as Conversa | undefined;
  if (!c || !aplicarAck(c, idWhatsApp, status)) return Response.json({ ok: true, ignorado: true });
  const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
  await atualizarConversa(admin, conversaId, x => aplicarAck(x, idWhatsApp, status) ?? x);
  return Response.json({ ok: true, recibo: status });
}

export const Route = createFileRoute('/api/public/atendimento/whatsapp')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env['ULTRAMSG_WEBHOOK_SECRET'];
        if (!secret) return new Response('Não configurado', { status: 503 });
        if (!seguroIgual(new URL(request.url).searchParams.get('s') ?? '', secret)) return new Response('Unauthorized', { status: 401 });

        const parsed = Payload.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ ok: true, ignorado: true });
        const { event_type, instanceId, data } = parsed.data;
        const instancia = (process.env['ULTRAMSG_INSTANCE_ID'] ?? '').replace(/^instance/, '');
        if (instanceId !== undefined && String(instanceId).replace(/^instance/, '') !== instancia) return new Response('Unauthorized', { status: 401 });
        if (destinoIgnoradoWhatsApp(data.from) || (data.to && destinoIgnoradoWhatsApp(data.to))) return Response.json({ ok: true, ignorado: true });
        // Mensagem criada no próprio número do escritório (celular ou envio do sistema): só serve para pausar a Ana.
        const manual = event_type === 'message_create' && data.fromMe === true;
        // Recibo de entrega/leitura: só "entregue" e "lida" mudam algo (a mensagem já nasce "enviada").
        const ack = event_type === 'message_ack';
        const statusAck = ack ? statusDoAck((data as { ack?: unknown }).ack) : undefined;
        if (ack && (!statusAck || statusAck === 'enviada')) return Response.json({ ok: true, ignorado: true });
        if (!manual && !ack && (event_type !== 'message_received' || data.fromMe)) return Response.json({ ok: true, ignorado: true });

        const t0 = Date.now();
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        const auditar = (acao: string, resumo: string, status: string) =>
          supabaseAdmin.rpc('registrar_audit_log', { p_ator: 'canal', p_perfil: 'whatsapp', p_acao: acao, p_resumo: resumo, p_status: status });

        const numero = numeroWhatsApp(manual || ack ? data.to ?? '' : data.from);
        const lerContatos = async () => {
          // Só os contatos que terminam com os mesmos 8 dígitos (a chave compara DDD + 8 finais). Antes lia a tabela
          // inteira, e acima de 1.000 contatos o banco corta a lista: o contato existente sumia e virava "novo".
          const fim = numero.slice(-8);
          if (fim.length < 8) return undefined;
          const lista = await supabaseAdmin.from('atendimento_contatos_teste').select('id,conversa_id,contato_externo,status').eq('canal', 'ultramsg').like('contato_externo', `%${fim}`);
          if (lista.error) throw new Error('Não foi possível verificar os contatos e bloqueios.');
          return (lista.data ?? []).find(c => chaveTelefone(c.contato_externo) === chaveTelefone(numero));
        };
        // Leituras independentes em paralelo (antes: uma depois da outra, antes de gravar a mensagem). Só leituras:
        // nada é gravado se o canal estiver desligado ou o número não for atendido.
        // `.then` dispara a consulta agora (o construtor do Supabase só executa quando alguém a aguarda).
        const pConfig = supabaseAdmin.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle().then(r => r);
        const pDona: Promise<{ ownerId?: string; motivo?: string; falha?: boolean }> = import('@/lib/atendimento/entrada-whatsapp.server')
          .then(m => m.donaEntradaWhatsApp(supabaseAdmin)).then(d => d ?? {}, () => ({ motivo: 'Configuração de entrada indisponível', falha: true }));
        const pContatos = lerContatos().then(c => ({ ok: true as const, c }), () => ({ ok: false as const }));
        // Número do advogado responsável pelo relatório (Fernando, ou o configurado na secretaria): é da equipe.
        const pResponsaveis = import('@/lib/atendimento/secretaria/encaminhamento-config').then(async m => {
          const r = await supabaseAdmin.from('office_workspace').select('enc:dados->secretaria->encaminhamento');
          const configurados = r.error ? [] : ((r.data ?? []) as unknown as { enc: unknown }[]).map(w => m.lerConfigEncaminhamento(w.enc).whatsapp);
          return [m.WHATSAPP_ENCAMINHAMENTO_PADRAO, ...configurados].filter((n): n is string => !!n);
        }).catch(() => [] as string[]);

        const config = await pConfig;
        if (config.data?.canal_ativo !== 'ultramsg') { if (!ack) await auditar('mensagemRecebida', 'WhatsApp desligado · mensagem ignorada', 'bloqueado'); return Response.json({ ok: true, ignorado: true }); }
        if (ack && statusAck) return registrarRecibo(supabaseAdmin, await pContatos, data.id, statusAck);

        const { respostaAutorizada } = await import('@/lib/atendimento/consulta-processo');
        if (respostaAutorizada({ canal: 'whatsapp', contato: numero }, process.env['REVISORA_WHATSAPP'])) {
          // Ecos de envio à revisora nunca pausam uma conversa; comandos nunca passam à Ana.
          if (manual) return Response.json({ ok: true, revisora: true });
          try {
            const { receberRevisora } = await import('@/lib/atendimento/consulta-processo.server');
            await receberRevisora(supabaseAdmin, numero, data.body);
            return Response.json({ ok: true, revisora: true });
          } catch {
            await auditar('comandoRevisora', 'Comando não concluído; conferir revisão no Manager ADV', 'erro');
            return Response.json({ error: 'Revisão não concluída' }, { status: 503 });
          }
        }
        // Advogado responsável pelo relatório: nunca vira conversa de cliente nem recebe resposta da Anne, e o eco do
        // relatório enviado a ele não entra em conversa nenhuma. Antes, quando ele respondia um relatório, abria-se uma
        // "conversa de cliente" com o número dele e a trava de segurança bloqueava todos os relatórios seguintes.
        if ((await pResponsaveis).some(n => chaveTelefone(n) === chaveTelefone(numero))) {
          if (!manual) await auditar('mensagemRecebida', 'Mensagem do advogado responsável pelo relatório: não entra no Atendimento', 'bloqueado');
          return Response.json({ ok: true, ignorado: true, responsavel: true });
        }
        // Checagem única de produção: entrada aberta atende qualquer número; fechada, só contatos já liberados com
        // conversa ("Entrada do WhatsApp fechada: só contatos liberados"). Antes, com a lista de testes vazia, fechar a
        // entrada, ou uma falha ao lê-la, descartava em silêncio as mensagens de todos os clientes.
        const { abrirConversaWhatsApp } = await import('@/lib/atendimento/entrada-whatsapp.server');
        const [dona, lidos] = await Promise.all([pDona, pContatos]);
        const contatoLiberado = lidos.ok && lidos.c?.status === 'liberado' && !!lidos.c.conversa_id;
        if (!numeroWhatsAppAtendido(numero, !!dona.ownerId || contatoLiberado)) {
          if (dona.falha || !lidos.ok) {
            // Leitura falhou: nada gravado e 503, para a mensagem não sumir como "número fora da lista".
            await auditar('mensagemRecebida', 'Configuração da entrada ou contatos indisponíveis; mensagem não processada', 'erro');
            return Response.json({ error: 'Configuração indisponível' }, { status: 503 });
          }
          await auditar('mensagemRecebida', 'Número fora da lista autorizada; nenhuma mensagem processada', 'bloqueado');
          return Response.json({ ok: true, ignorado: true });
        }
        if (!lidos.ok) {
          await auditar('mensagemRecebida', 'Contatos indisponíveis; entrada interrompida sem liberar números', 'erro');
          return Response.json({ error: 'Contatos indisponíveis' }, { status: 503 });
        }
        let contato = lidos.c;
        if (manual) return registrarRespostaManual(supabaseAdmin, contato, data, auditar);

        // Celular próprio do escritório: com a entrada aberta, quem escrever ganha conversa; bloqueados nunca.
        const decisao = decidirEntradaWhatsApp(contato, !!dona.ownerId);
        if (decisao === 'criar' || decisao === 'liberar') {
          try {
            await abrirConversaWhatsApp(supabaseAdmin, dona.ownerId ?? '', numero, data.pushname, contato, !!dona.ownerId);
            await auditar('novoContatoWhatsApp', `Nova conversa aberta · ${mascararContato(numero)}`, 'sucesso');
          } catch {
            // Outra mensagem do mesmo número pode ter aberto a conversa ao mesmo tempo: a releitura abaixo decide.
            await auditar('novoContatoWhatsApp', `Conversa não aberta nesta mensagem · ${mascararContato(numero)}`, 'erro');
          }
          try { contato = await lerContatos(); } catch {
            await auditar('mensagemRecebida', 'Não foi possível conferir o vínculo do contato', 'erro');
            return Response.json({ error: 'Contatos indisponíveis' }, { status: 503 });
          }
        }
        if (!contato || contato.status !== 'liberado' || !contato.conversa_id) {
          await auditar('mensagemRecebida', decisao === 'bloqueado' ? `Contato WhatsApp bloqueado · ${mascararContato(numero)}` : `Contato WhatsApp não liberado · ${mascararContato(numero)}${dona.motivo ? ` · ${dona.motivo}` : ''}`, 'bloqueado');
          return Response.json({ ok: true, ignorado: true });
        }
        const caso = await supabaseAdmin.from('casos').select('id,owner_id,dados').eq('id', contato.conversa_id).maybeSingle();
        if (caso.error || !caso.data) return Response.json({ error: 'Conversa indisponível' }, { status: 503 });
        const mensagens = (caso.data.dados as unknown as { mensagens?: Mensagem[] }).mensagens ?? [];
        // Mensagens seguidas do cliente ("14h" + "Hoje") viram um turno só: cada webhook espera o cliente parar de
        // escrever (janela renovada a cada mensagem, com limite) e só o da mensagem mais nova chama a Anne.
        const conversaId = caso.data.id;
        const anneDoTurno = async (mensagemId: string, repetida: boolean) => {
          const { aguardarAgrupamento, janelaAgrupamento } = await import('@/lib/atendimento/turno-cliente');
          const ler = async () => {
            const r = await supabaseAdmin.from('casos').select('dados').eq('id', conversaId).maybeSingle();
            if (r.error) throw new Error('Conversa indisponível');
            return r.data?.dados as unknown as Conversa | undefined;
          };
          const ag = await aguardarAgrupamento({ ler, canal: 'ultramsg', mensagemId, opcoes: janelaAgrupamento() });
          console.log(JSON.stringify({ evento: 'anne_agrupamento', conversa: conversaId, decisao: ag.motivo, esperaMs: ag.esperouMs, mensagens: ag.mensagens, repetida }));
          if (!ag.mensagemId) return;
          const { processarAna } = await import('@/lib/atendimento/ana.server');
          await processarAna(supabaseAdmin, conversaId, ag.mensagemId, request);
        };
        const jaGravada = mensagens.find(m => m.id === `ultramsg:${contato.contato_externo}:${data.id}`);
        // Áudio repetido: a Anne nunca responde áudio (07/12/2026), nem pela repetição do webhook.
        if (jaGravada && jaGravada.de === 'cliente' && jaGravada.tipo === 'audio') return Response.json({ ok: true, repetido: true, ignorado: 'audio' });
        if (jaGravada) {
          const { registrarEmailConversa } = await import('@/lib/atendimento/email.server');
          await registrarEmailConversa(supabaseAdmin, caso.data.id, caso.data.owner_id, `ultramsg:${contato.contato_externo}:${data.id}`);
          // Webhook repetido: a mensagem já está gravada; a execução da Anne é reivindicada uma vez só.
          await anneDoTurno(`ultramsg:${contato.contato_externo}:${data.id}`, true);
          return Response.json({ ok: true, repetido: true });
        }

        // Resposta numérica a uma lista de horários vira escolha explícita do horário correspondente (nunca quando a
        // lista de processos da consulta processual é a última mensagem do escritório).
        let texto = data.body ?? '';
        const escolhido = horarioDaRespostaNumerica(caso.data.dados as unknown as Conversa, texto);
        if (escolhido) texto = textoEscolhaHorario(escolhido);

        const tipo = data.type === 'chat' ? 'texto' : data.type === 'ptt' || data.type === 'audio' ? 'audio' : data.type === 'image' ? 'imagem' : data.type === 'video' ? 'video' : 'arquivo';
        const agora = new Date(timestampWhatsApp(data.timestamp));
        const nova: Mensagem = {
          id: `ultramsg:${contato.contato_externo}:${data.id}`,
          de: 'cliente',
          tipo: tipo === 'arquivo' ? 'documento' : tipo,
          texto: tipo === 'texto' ? texto : data.body ?? '',
          arquivo: tipo === 'texto' ? undefined : `[${tipo} recebido pelo WhatsApp]`,
          hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }),
          dataHora: agora.toISOString(),
          // Relógio do servidor: base da janela de agrupamento (o horário do WhatsApp pode chegar atrasado).
          recebidaEm: new Date().toISOString(),
          canal: 'ultramsg',
          idExterno: data.id,
        };
        const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
        // Áudio (07/12/2026): a Anne não fala nada; a conversa ganha um aviso interno para a equipe ouvir e responder.
        // O modo padrão do escritório decide se a conversa já está com a equipe (sem leitura, o aviso sai mesmo assim).
        const audioAnne = tipo === 'audio' ? await import('@/lib/atendimento/audio-anne') : undefined;
        const donoConversa = caso.data.owner_id;
        const modoPadrao: AIMode = tipo !== 'audio' ? 'Automática' : await (async () => {
          try {
            const r = await supabaseAdmin.from('office_workspace').select('modo:dados->automations->>modoIA').eq('owner_id', donoConversa).maybeSingle();
            const modo = (r.data as { modo?: unknown } | null)?.modo;
            return modo === 'Desligada' || modo === 'Sugerir' || modo === 'Automática' ? modo : 'Automática';
          } catch { return 'Automática'; }
        })();
        let inserida=false;
        try {
          await atualizarConversa(supabaseAdmin, caso.data.id, c => {inserida=false;if(c.mensagens.some(m=>m.id===nova.id))return c;inserida=true;if(tipo==='audio'){const com={...c,mensagens:[...c.mensagens,nova]};return audioAnne?audioAnne.registrarAvisoAudio(com,nova.id,modoPadrao,new Date()):com;}return classificarEntrada({...iniciarAtendimentoAutomatico(c),mensagens:[...c.mensagens,nova]});});
        } catch {
          await auditar('mensagemRecebida', 'Falha ao gravar mensagem WhatsApp', 'erro');
          return Response.json({ error: 'Falha ao registrar' }, { status: 500 });
        }
        if(!inserida)return Response.json({ok:true,repetido:true});
        // Log estruturado (sem texto nem telefone): a partir daqui a mensagem já está no banco e chega à tela pelo tempo real.
        const tGravada = Date.now();
        console.log(JSON.stringify({ evento: 'webhook_whatsapp', fase: 'gravada', tipo, ms: tGravada - t0 }));
        if (tipo === 'audio' && data.media) {
          // Áudio: original guardado na chegada (o link do provedor pode expirar), só para a equipe ouvir; nunca à Anne.
          const { guardarAudioRecebido } = await import('@/lib/atendimento/audio-recebido.server');
          const salvo = await guardarAudioRecebido(supabaseAdmin, data.media, caso.data as { id: string; owner_id: string });
          if (salvo) { nova.path = salvo.path; if (salvo.duracaoSeg !== undefined) nova.duracaoSeg = salvo.duracaoSeg; }
          await auditar('anexoRecebido', salvo ? 'Áudio WhatsApp guardado para a equipe ouvir' : 'Áudio WhatsApp não pôde ser baixado', salvo ? 'sucesso' : 'erro');
        }
        // Arquivo do cliente (documento, foto, vídeo; figurinha fica só na conversa): original guardado no caso e, com a
        // pasta do cliente criada, copiado para 1- Start no Drive. Falha nunca some: fica escrita na mensagem.
        let mimeGuardado: string | undefined; let bytesGuardados = 0;
        const figurinha = data.type === 'sticker';
        if ((tipo === 'imagem' || tipo === 'arquivo' || tipo === 'video') && data.media) {
          const salvo = await guardarMidia(supabaseAdmin, data.media, data.filename, tipo, caso.data as { id: string; owner_id: string; dados: unknown });
          if ('erro' in salvo) nova.erroArquivo = `Arquivo não guardado (${salvo.erro}). Peça ao cliente para reenviar ou mandar em PDF.`;
          else {
            mimeGuardado = salvo.mime; bytesGuardados = salvo.bytes;
            nova.arquivo = salvo.nome; nova.path = salvo.path; nova.salvoStart = true;
            nova.tipo = salvo.mime.startsWith('image/') ? 'imagem' : salvo.mime.startsWith('video/') ? 'video' : 'documento';
            if (figurinha) nova.figurinha = true;
          }
          await auditar('anexoRecebido', 'erro' in salvo ? `Anexo WhatsApp não guardado: ${salvo.erro}` : 'Anexo WhatsApp guardado', 'erro' in salvo ? 'erro' : 'sucesso');
        }
        if(nova.path||nova.erroArquivo)await atualizarConversa(supabaseAdmin,caso.data.id,c=>({...c,mensagens:c.mensagens.map(m=>m.id===nova.id?{...m,...nova}:m)}));
        if (nova.path && tipo !== 'audio' && !nova.figurinha) {
          try {
            const { sincronizarArquivosDrive } = await import('@/lib/atendimento/arquivos-drive.server');
            const r = await sincronizarArquivosDrive(supabaseAdmin, caso.data.id, { prazoMs: 15000, prepararPdfs: false });
            if (r.situacao === 'ok') await auditar('anexoDrive', r.falharam ? 'Cópia ao Google Drive falhou; nova tentativa automática' : `Anexo copiado ao Google Drive${r.recriada ? ' (pasta do cliente recriada: a anterior estava na lixeira)' : ''}`, r.falharam ? 'erro' : 'sucesso');
            else if (r.situacao === 'drive_indisponivel') await auditar('anexoDrive', 'Google Drive indisponível; nova tentativa automática', 'erro');
          } catch (e) {
            console.error('Cópia ao Drive não concluída', e instanceof Error ? e.message : 'erro');
          }
        }
        await auditar('mensagemRecebida', `WhatsApp ← ${mascararContato(numero)} · ${tipo}`, 'sucesso');
        if (tipo === 'audio') {
          // Sem texto nem número: só a conversa, para conferir em produção que a Anne ficou em silêncio.
          console.log(JSON.stringify({ evento: 'anne_audio_sem_resposta', conversa: caso.data.id }));
          return Response.json({ ok: true, ignorado: 'audio' });
        }
        try {
          const { registrarEmailConversa } = await import('@/lib/atendimento/email.server');
          await registrarEmailConversa(supabaseAdmin, caso.data.id, caso.data.owner_id, nova.id);
        } catch {
          await auditar('emailRecebido', 'Falha ao cadastrar e-mail ou marcar checklist; repetir processamento necessário', 'erro');
          return Response.json({ error: 'Falha ao registrar e-mail' }, { status: 500 });
        }
        // Identificação por IA só para PDF e imagem comum de até 10 MB; DOCX, vídeo e HEIC ficam para a equipe conferir.
        if (nova.path && mimeGuardado && !nova.figurinha && analisavel(mimeGuardado, bytesGuardados)) {
          try {
            const { analisarAnexoDoCaso } = await import('@/lib/documentos.server');
            const result = await analisarAnexoDoCaso(supabaseAdmin, caso.data.id, caso.data.owner_id, nova.id);
            await auditar('analisarDocumento', result.ok ? 'Anexo identificado; dados extraídos guardados no atendimento' : result.erro, result.ok ? 'sucesso' : 'erro');
          } catch {
            await atualizarConversa(supabaseAdmin, caso.data.id, c => ({ ...c, mensagens: c.mensagens.map(m => m.id === nova.id ? { ...m, erroAnalise: 'Não foi possível analisar o original. Confira em Documentos.' } : m) }));
            await auditar('analisarDocumento', 'Original preservado; análise pendente', 'erro');
          }
        }
        await anneDoTurno(nova.id, false);
        console.log(JSON.stringify({ evento: 'webhook_whatsapp', fase: 'concluida', tipo, gravacaoMs: tGravada - t0, posGravacaoMs: Date.now() - tGravada }));
        return Response.json({ ok: true });
      },
    },
  },
});
