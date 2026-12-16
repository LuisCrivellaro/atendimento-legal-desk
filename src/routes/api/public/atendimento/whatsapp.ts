import { timestampWhatsApp } from '@/lib/atendimento/conversation-order';
import { createFileRoute } from '@tanstack/react-router';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Mensagem } from '@/lib/mock-data';
import { mascararContato } from '@/lib/atendimento/canal-envio';
import { classificarEntrada } from '@/lib/atendimento/intake-rules';
import { mesmoNumeroWhatsApp } from '@/lib/atendimento/telefone';
import { numeroWhatsApp } from '@/lib/atendimento/canais/ultramsg';
import { horarioDaRespostaNumerica, textoEscolhaHorario } from '@/lib/atendimento/botoes-horario';
import { iniciarAtendimentoAutomatico } from '@/lib/atendimento/initial-attendance';
import { anexoDoSistema, decidirEntradaWhatsApp, destinoIgnoradoWhatsApp, esperasEcoManual, mensagemDoSistema } from '@/lib/atendimento/entrada-whatsapp';
import type { Conversa } from '@/lib/mock-data';
import type { AIMode } from '@/lib/atendimento';
import { numeroWhatsAppAtendido } from '@/lib/atendimento/production-channel';
import { registrarEcoAgente } from '@/lib/atendimento/agente-confirmacao';
import { aplicarAck, ecoDaConfirmacao, statusDoAck, vincularEco, type StatusRecibo } from '@/lib/atendimento/recibos-whatsapp';
import { analisavel } from '@/lib/atendimento/arquivos-drive';
import { marcarArquivosPendentes, type ResultadoArquivoCliente } from '@/lib/atendimento/arquivo-conversa';
import { AUTOR_CELULAR, TEXTO_ANEXO_CELULAR, tipoAudioWhatsApp } from '@/lib/atendimento/audio';
import { emColeta } from '@/lib/atendimento/coleta';
import { exclusaoNoEvento } from '@/lib/atendimento/exclusao-whatsapp';
import { lerCanalAtivo } from '@/lib/atendimento/leitura-canal';
import { rastrear } from '@/lib/atendimento/rastreio';
import { analiseDepoisDaResposta, medidorEtapas, protegerTurno, turnoNoModoAnterior } from '@/lib/atendimento/turno-tempo';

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

type Admin = Parameters<typeof import('@/lib/atendimento/ana.server').atualizarConversa>[0];

/**
 * Resposta digitada no celular do escritório: registra na conversa e pausa a Ana só ali.
 * Mensagens do próprio sistema (Ana ou envio pelo Manager) também chegam aqui e são reconhecidas pelo texto;
 * como podem chegar antes de serem gravadas, a conferência é repetida uma vez após alguns segundos.
 */
async function registrarRespostaManual(admin: Admin, contato: { conversa_id: string | null; contato_externo: string; status: string } | undefined, data: { id: string; body?: string; type?: string; media?: string | undefined; timestamp?: string | number | undefined }, auditar: (acao: string, resumo: string, status: string) => unknown) {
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
    // Mesmo cuidado para as etapas do Agente de Confirmação (15/12/2026).
    if (registrarEcoAgente(conversa, texto, data.id)) await atualizarConversa(admin, conversaId, c => registrarEcoAgente(c, texto, data.id) ?? c).catch(() => undefined);
    return Response.json({ ok: true, sistema: true });
  }
  const agora = new Date(timestampWhatsApp(data.timestamp));
  const aviso = 'Equipe respondeu pelo celular do escritório; Ana pausada nesta conversa. Use "Retomar Ana" para devolver.';
  // Áudio mandado pelo celular (10/12/2026): a mensagem já nasce como áudio (o texto gravado continua o mesmo, que é o
  // que a Anne e o relatório leem) e o arquivo é guardado logo depois, para a equipe ouvir no MANAGER ADV.
  const audio = tipoAudioWhatsApp(data.type);
  await atualizarConversa(admin, conversaId, c => c.mensagens.some(m => m.id === msgId) ? c : {
    ...c,
    mensagens: [...c.mensagens, { id: msgId, de: 'escritorio', texto: texto || TEXTO_ANEXO_CELULAR, hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }), dataHora: agora.toISOString(), canal: 'ultramsg', idExterno: data.id, autor: AUTOR_CELULAR, status: 'enviada', ...(audio ? { tipo: 'audio' as const, tipoWhatsApp: data.type } : {}) }],
    agenteAna: { ...c.agenteAna, humano: true, controleHumanoEm: new Date().toISOString(), proximoPasso: aviso },
    timeline: [...(c.timeline ?? []), { data: agora.toISOString(), evento: aviso }],
  });
  await auditar('respostaManualWhatsApp', 'Resposta pelo celular do escritório; Ana pausada na conversa', 'sucesso');
  if (!audio) return Response.json({ ok: true, pausada: true });
  const { guardarAudioCelularDaMensagem } = await import('@/lib/atendimento/audio-celular.server');
  const r = await guardarAudioCelularDaMensagem(admin, conversaId, msgId, { idExterno: data.id, contato: contato.contato_externo, media: data.media }).catch(() => undefined);
  const guardado = r?.situacao === 'guardado';
  await auditar('anexoRecebido', guardado ? 'Áudio enviado pelo celular do escritório guardado para ouvir no MANAGER ADV' : 'Áudio enviado pelo celular do escritório não pôde ser guardado', guardado ? 'sucesso' : 'erro');
  return Response.json({ ok: true, pausada: true, audio: guardado ? 'guardado' : 'nao_guardado' });
}

/**
 * Exclusão "para todos" avisada pelo webhook (11/12/2026, `exclusao-whatsapp.ts`). O UltraMsg não documenta esse
 * evento: quando chega uma mensagem com o tipo `revoked`, ela marca a mensagem já gravada com o mesmo id. Nunca grava
 * mensagem nova (antes, um `revoked` desconhecido virava um "documento" vazio do cliente) e nunca pausa a Anne.
 */
async function registrarExclusao(admin: Admin, lidos: { ok: true; c: { conversa_id: string | null } | undefined } | { ok: false }, data: { id: string; fromMe?: boolean | undefined; timestamp?: string | number | undefined }) {
  if (!lidos.ok) return Response.json({ error: 'Contatos indisponíveis' }, { status: 503 });
  if (!lidos.c?.conversa_id) return Response.json({ ok: true, ignorado: true });
  const { aplicarExclusoesNaConversa } = await import('@/lib/atendimento/exclusao-whatsapp.server');
  const t = Number(data.timestamp);
  const marcadas = await aplicarExclusoesNaConversa(admin, lidos.c.conversa_id, [{ id: data.id, fromMe: data.fromMe, timestamp: Number.isFinite(t) && t > 0 ? (t < 1e12 ? t * 1000 : t) : undefined }], 'webhook');
  return Response.json({ ok: true, apagada: marcadas > 0, ...(marcadas ? {} : { ignorado: true }) });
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
      // A31: a chamada inteira fica protegida pelo `waitUntil` (até 30 s depois de o UltraMsg desistir de esperar).
      POST: ({ request }) => protegerTurno(request, async () => {
        const secret = process.env['ULTRAMSG_WEBHOOK_SECRET'];
        if (!secret) return new Response('Não configurado', { status: 503 });
        if (!seguroIgual(new URL(request.url).searchParams.get('s') ?? '', secret)) return new Response('Unauthorized', { status: 401 });

        const parsed = Payload.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ ok: true, ignorado: true });
        const { event_type, instanceId, data } = parsed.data;
        const instancia = (process.env['ULTRAMSG_INSTANCE_ID'] ?? '').replace(/^instance/, '');
        // A instância do UltraMsg é obrigatória (A32, 08/12/2026): antes, um evento sem `instanceId` passava só com o
        // segredo da URL. `ULTRAMSG_INSTANCIA_OPCIONAL=1` volta ao comportamento anterior sem publicar código, caso o
        // UltraMsg mande algum evento sem ela; a recusa fica no registro de auditoria para isso ser notado.
        if (instanceId === undefined && !['1', 'true'].includes(process.env['ULTRAMSG_INSTANCIA_OPCIONAL'] ?? '')) {
          const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
          await supabaseAdmin.rpc('registrar_audit_log', { p_ator: 'canal', p_perfil: 'whatsapp', p_acao: 'webhookRecusado', p_resumo: `Evento ${event_type} sem a instância do UltraMsg: recusado`, p_status: 'bloqueado' });
          return new Response('Unauthorized', { status: 401 });
        }
        if (instanceId !== undefined && String(instanceId).replace(/^instance/, '') !== instancia) return new Response('Unauthorized', { status: 401 });
        if (destinoIgnoradoWhatsApp(data.from) || (data.to && destinoIgnoradoWhatsApp(data.to))) return Response.json({ ok: true, ignorado: true });
        // Mensagem apagada (11/12/2026, `exclusao-whatsapp.ts`): "para todos" marca a mensagem gravada; "para mim" não
        // muda nada aqui, como no WhatsApp do outro lado. Vale antes de tudo: um `revoked` nunca vira mensagem nova.
        const exclusao = exclusaoNoEvento(event_type, data);
        if (exclusao === 'para_mim') return Response.json({ ok: true, ignorado: true, exclusao: 'para_mim' });
        // Mensagem criada no próprio número do escritório (celular ou envio do sistema): só serve para pausar a Ana.
        const manual = !exclusao && event_type === 'message_create' && data.fromMe === true;
        // Recibo de entrega/leitura: só "entregue" e "lida" mudam algo (a mensagem já nasce "enviada").
        const ack = !exclusao && event_type === 'message_ack';
        const statusAck = ack ? statusDoAck((data as { ack?: unknown }).ack) : undefined;
        if (ack && (!statusAck || statusAck === 'enviada')) return Response.json({ ok: true, ignorado: true });
        if (!exclusao && !manual && !ack && (event_type !== 'message_received' || data.fromMe)) {
          // Evento que o sistema não trata: só o nome vai ao log (sem conteúdo), para saber o que o UltraMsg manda.
          if (!['message_received', 'message_create', 'message_ack'].includes(event_type)) console.log(JSON.stringify({ evento: 'webhook_whatsapp_evento_ignorado', tipo: event_type.slice(0, 60) }));
          return Response.json({ ok: true, ignorado: true });
        }
        // Mensagem do próprio número para ele mesmo (10/12/2026): nunca é cliente, e responder criaria um ciclo.
        if (!exclusao && !manual && !ack && data.to && numeroWhatsApp(data.from) && numeroWhatsApp(data.from) === numeroWhatsApp(data.to)) return Response.json({ ok: true, ignorado: true });

        const t0 = Date.now();
        const medidor = medidorEtapas();
        // A04: confere as duas rotinas agendadas depois da resposta (no máximo uma vez a cada 5 min). É o que avisa a
        // equipe quando o job de 1 min e o monitor de 5 min param juntos.
        void import('@/lib/monitoramento/aviso-rotinas.server').then(m => m.conferirRotinasPeloWebhook(request)).catch(() => undefined);
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        // Rastreio (15/12/2026): cada evento de mensagem diz no registro o que aconteceu com ele, pela chave do WhatsApp.
        const anotar = (etapa: 'recebida' | 'ignorada' | 'recusada' | 'gravada', motivo: string, detalhe: Record<string, string | number | boolean | undefined> = {}) => {
          if (!ack) rastrear({ etapa, motivo, mensagem: data.id, origem: 'webhook', detalhe: { tipo: data.type, tipoEvento: event_type, ...detalhe, ms: Date.now() - t0 } });
        };
        // Leitura do banco com erro: 503 (nunca 200), registro do motivo e aviso à equipe fora do banco. Responder 200 aqui
        // fazia o UltraMsg dar a mensagem por entregue, e ela sumia (parada do banco de 14–15/12/2026).
        const recusar = async (motivo: string, erro: string) => {
          rastrear({ etapa: 'recusada', motivo, mensagem: data.id, origem: 'webhook', detalhe: { tipo: data.type, tipoEvento: event_type, ms: Date.now() - t0 } });
          await import('@/lib/monitoramento/aviso-banco.server').then(m => m.avisarBancoPeloWebhook(request, supabaseAdmin)).catch(() => false);
          return Response.json({ error: erro }, { status: 503 });
        };
        anotar('recebida', manual ? 'celular_do_escritorio' : exclusao ? 'exclusao' : 'cliente');
        const auditar = (acao: string, resumo: string, status: string) =>
          supabaseAdmin.rpc('registrar_audit_log', { p_ator: 'canal', p_perfil: 'whatsapp', p_acao: acao, p_resumo: resumo, p_status: status });

        // Do escritório (eco, recibo ou exclusão feita no celular do escritório): o contato é o destino.
        const numero = numeroWhatsApp(manual || ack || (exclusao && data.fromMe === true) ? data.to ?? '' : data.from);
        const lerContatos = async () => {
          // Só os contatos que terminam com os mesmos 8 dígitos (a chave compara DDD + 8 finais). Antes lia a tabela
          // inteira, e acima de 1.000 contatos o banco corta a lista: o contato existente sumia e virava "novo".
          const fim = numero.slice(-8);
          if (fim.length < 8) return undefined;
          const lista = await supabaseAdmin.from('atendimento_contatos_teste').select('id,conversa_id,contato_externo,status').eq('canal', 'ultramsg').like('contato_externo', `%${fim}`);
          if (lista.error) throw new Error('Não foi possível verificar os contatos e bloqueios.');
          // Estrangeiro só com o número completo igual (A32): a chave de 8 finais juntava números diferentes de fora.
          return (lista.data ?? []).find(c => mesmoNumeroWhatsApp(c.contato_externo, numero));
        };
        // Leituras independentes em paralelo (antes: uma depois da outra, antes de gravar a mensagem). Só leituras:
        // nada é gravado se o canal estiver desligado ou o número não for atendido.
        // O canal é lido com prazo e segunda tentativa (`leitura-canal.ts`).
        const pCanal = lerCanalAtivo(supabaseAdmin);
        const pDona: Promise<{ ownerId?: string; motivo?: string; falha?: boolean }> = import('@/lib/atendimento/entrada-whatsapp.server')
          .then(m => m.donaEntradaWhatsApp(supabaseAdmin)).then(d => d ?? {}, () => ({ motivo: 'Configuração de entrada indisponível', falha: true }));
        const pContatos = lerContatos().then(c => ({ ok: true as const, c }), () => ({ ok: false as const }));
        // Número do advogado responsável pelo relatório (Fernando, ou o configurado na secretaria): é da equipe.
        // Só vale o número gravado por sênior/admin (A02, 08/12/2026): uma conta atendente que gravasse o número de um
        // cliente na própria área de trabalho faria a Anne ignorar esse cliente. Falha nos papéis: só o padrão.
        const pResponsaveis = import('@/lib/atendimento/secretaria/encaminhamento-config').then(async m => {
          const r = await supabaseAdmin.from('office_workspace').select('owner_id,enc:dados->secretaria->encaminhamento');
          const linhas = r.error ? [] : ((r.data ?? []) as unknown as { owner_id: string; enc: unknown }[]);
          const { gestoresEntre } = await import('@/lib/atendimento/gestores.server');
          const gestores = (await gestoresEntre(supabaseAdmin, linhas.map(w => w.owner_id))) ?? new Set<string>();
          const configurados = linhas.filter(w => gestores.has(w.owner_id)).map(w => m.lerConfigEncaminhamento(w.enc).whatsapp);
          return [m.WHATSAPP_ENCAMINHAMENTO_PADRAO, ...configurados].filter((n): n is string => !!n);
        }).catch(() => [] as string[]);

        // Erro de leitura não é "WhatsApp desligado" (15/12/2026): só a configuração lida diz que o canal está desligado.
        const leituraCanal = await pCanal;
        if (!leituraCanal.ok) return recusar(`banco_indisponivel_${leituraCanal.motivo}`, 'Banco de dados indisponível');
        if (leituraCanal.canal !== 'ultramsg') { if (!ack && !exclusao) await auditar('mensagemRecebida', 'WhatsApp desligado · mensagem ignorada', 'bloqueado'); anotar('ignorada', 'canal_desligado'); return Response.json({ ok: true, ignorado: true }); }
        if (ack && statusAck) return registrarRecibo(supabaseAdmin, await pContatos, data.id, statusAck);
        if (exclusao) return registrarExclusao(supabaseAdmin, await pContatos, data);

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
        // O número que recebe o aviso de rotina parada (A04) também é da equipe: uma resposta ao aviso não pode virar
        // conversa de cliente nem receber resposta da Anne.
        const { numerosAvisoRotinas } = await import('@/lib/monitoramento/aviso-rotinas');
        if ([...(await pResponsaveis), ...numerosAvisoRotinas(process.env)].some(n => mesmoNumeroWhatsApp(n, numero))) {
          if (!manual) await auditar('mensagemRecebida', 'Mensagem de número da equipe (relatório do advogado ou aviso de rotina): não entra no Atendimento', 'bloqueado');
          anotar('ignorada', 'numero_da_equipe');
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
            return recusar('entrada_ou_contatos_indisponiveis', 'Configuração indisponível');
          }
          await auditar('mensagemRecebida', 'Número fora da lista autorizada; nenhuma mensagem processada', 'bloqueado');
          anotar('ignorada', 'entrada_fechada');
          return Response.json({ ok: true, ignorado: true });
        }
        if (!lidos.ok) {
          await auditar('mensagemRecebida', 'Contatos indisponíveis; entrada interrompida sem liberar números', 'erro');
          return recusar('contatos_indisponiveis', 'Contatos indisponíveis');
        }
        let contato = lidos.c;
        if (manual) return registrarRespostaManual(supabaseAdmin, contato, data, auditar);

        // Celular próprio do escritório: com a entrada aberta, quem escrever ganha conversa; bloqueados nunca.
        const decisao = decidirEntradaWhatsApp(contato, !!dona.ownerId);
        // Contato novo acima do limite por hora ou por dia (A32): a conversa abre, mas fica com a equipe, sem a Anne.
        let excesso: import('@/lib/atendimento/limites-whatsapp.server').ExcessoContatos | null = null;
        if (decisao === 'criar' || decisao === 'liberar') {
          if (decisao === 'criar') excesso = await (await import('@/lib/atendimento/limites-whatsapp.server')).excessoContatosNovos(supabaseAdmin);
          try {
            await abrirConversaWhatsApp(supabaseAdmin, dona.ownerId ?? '', numero, data.pushname, contato, !!dona.ownerId);
            await auditar('novoContatoWhatsApp', `Nova conversa aberta · ${mascararContato(numero)}`, 'sucesso');
          } catch {
            // Outra mensagem do mesmo número pode ter aberto a conversa ao mesmo tempo: a releitura abaixo decide.
            await auditar('novoContatoWhatsApp', `Conversa não aberta nesta mensagem · ${mascararContato(numero)}`, 'erro');
          }
          try { contato = await lerContatos(); } catch {
            await auditar('mensagemRecebida', 'Não foi possível conferir o vínculo do contato', 'erro');
            return recusar('contatos_indisponiveis', 'Contatos indisponíveis');
          }
          if (excesso && contato?.status === 'liberado' && contato.conversa_id) {
            const e = excesso, conversaNova = contato.conversa_id, agoraLimite = new Date();
            try {
              const [{ atualizarConversa }, { aplicarModo }, { registrarAviso }, { textoAvisoLimite }] = await Promise.all([
                import('@/lib/atendimento/ana.server'), import('@/lib/atendimento/secretaria/modos'), import('@/lib/atendimento/avisos-equipe'), import('@/lib/atendimento/limites-whatsapp.server'),
              ]);
              await atualizarConversa(supabaseAdmin, conversaNova, c => registrarAviso(aplicarModo(c, 'humano', { tipo: 'sistema', autor: 'limite de contatos novos' }, agoraLimite, 'limite de contatos novos'), { id: `limite-contatos:${conversaNova}`, tipo: 'triagem', prioridade: true, criadoEm: agoraLimite.toISOString(), texto: textoAvisoLimite(e) }));
            } catch { /* A mensagem desta vez fica sem a Anne do mesmo jeito (abaixo); o registro mostra o motivo. */ }
            await auditar('limiteContatosNovos', `Contato novo acima do limite (${e.total}/${e.limite} por ${e.periodo}) · ${mascararContato(numero)} · com a equipe`, 'bloqueado');
          }
        }
        if (!contato || contato.status !== 'liberado' || !contato.conversa_id) {
          await auditar('mensagemRecebida', decisao === 'bloqueado' ? `Contato WhatsApp bloqueado · ${mascararContato(numero)}` : `Contato WhatsApp não liberado · ${mascararContato(numero)}${dona.motivo ? ` · ${dona.motivo}` : ''}`, 'bloqueado');
          anotar('ignorada', decisao === 'bloqueado' ? 'contato_bloqueado' : 'contato_nao_liberado');
          return Response.json({ ok: true, ignorado: true });
        }
        const caso = await supabaseAdmin.from('casos').select('id,owner_id,dados').eq('id', contato.conversa_id).maybeSingle();
        if (caso.error || !caso.data) return recusar(caso.error ? 'conversa_indisponivel' : 'conversa_inexistente', 'Conversa indisponível');
        const mensagens = (caso.data.dados as unknown as { mensagens?: Mensagem[] }).mensagens ?? [];
        // Mensagens seguidas do cliente ("14h" + "Hoje") viram um turno só: cada webhook espera o cliente parar de
        // escrever (janela renovada a cada mensagem, com limite) e só o da mensagem mais nova chama a Anne.
        const conversaId = caso.data.id;
        const contatoConversa = contato.contato_externo;
        const executarTurno = async (mensagemId: string, repetida: boolean) => {
          const { aguardarAgrupamento, janelaAgrupamento } = await import('@/lib/atendimento/turno-cliente');
          const ler = async () => {
            const r = await supabaseAdmin.from('casos').select('dados').eq('id', conversaId).maybeSingle();
            if (r.error) throw new Error('Conversa indisponível');
            return r.data?.dados as unknown as Conversa | undefined;
          };
          const ag = await aguardarAgrupamento({ ler, canal: 'ultramsg', mensagemId, opcoes: janelaAgrupamento() });
          console.log(JSON.stringify({ evento: 'anne_agrupamento', conversa: conversaId, decisao: ag.motivo, esperaMs: ag.esperouMs, mensagens: ag.mensagens, repetida }));
          // Outra mensagem do cliente chegou depois (é ela que responde ao turno inteiro) ou o turno já foi respondido.
          if (!ag.mensagemId) { rastrear({ etapa: 'decisao', motivo: `agrupada_${ag.motivo}`, mensagem: mensagemId, conversa: conversaId, origem: 'webhook' }); return; }
          // Mensagem apagada para todos durante a espera (11/12/2026): uma leitura curta do chat antes da Anne, para ela
          // nunca responder nem usar como contexto o que o cliente apagou. Falha ou demora não param a resposta.
          const { conferirExclusoesConversa } = await import('@/lib/atendimento/exclusao-whatsapp.server');
          const conferencia = await conferirExclusoesConversa(supabaseAdmin, conversaId, { contato: contatoConversa, limite: 20, timeoutMs: 2500, origem: 'antes da Anne' }).catch(() => undefined);
          if (conferencia?.marcadas) console.log(JSON.stringify({ evento: 'anne_mensagem_apagada', conversa: conversaId, marcadas: conferencia.marcadas }));
          const { processarAna } = await import('@/lib/atendimento/ana.server');
          await processarAna(supabaseAdmin, conversaId, ag.mensagemId, request);
        };
        // Erro antes de a Anne assumir: a mensagem está gravada e livre, e a recuperação do monitor a retoma. O motivo
        // fica no registro e o erro sobe como antes (HTTP 500).
        const anneDoTurno = (mensagemId: string, repetida: boolean) => executarTurno(mensagemId, repetida).catch((e: unknown) => {
          rastrear({ etapa: 'decisao', motivo: 'erro_antes_de_assumir', mensagem: mensagemId, conversa: conversaId, origem: 'webhook', detalhe: { erro: e instanceof Error ? e.name : 'erro' } });
          throw e;
        });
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
          // Metadados para a triagem da Anne (10/12/2026, triagem-mensagem.ts): encaminhada (`isForwarded`, quando o
          // UltraMsg manda) e o tipo original quando não é texto comum (botões, lista, modelo, evento do WhatsApp).
          ...((data as { isForwarded?: unknown }).isForwarded === true ? { encaminhada: true } : {}),
          ...(data.type && data.type !== 'chat' ? { tipoWhatsApp: data.type } : {}),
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
        // Arquivo do cliente (14/12/2026): a mensagem já nasce com a marca de busca automática. Se o arquivo não for
        // ligado a ela daqui a pouco (chamada cortada, conflito de gravação, aviso sem link), o monitor busca no WhatsApp.
        const arquivoCliente = tipo === 'imagem' || tipo === 'arquivo' || tipo === 'video';
        try {
          await atualizarConversa(supabaseAdmin, caso.data.id, c => {inserida=false;if(c.mensagens.some(m=>m.id===nova.id))return c;inserida=true;if(tipo==='audio'){const com={...c,mensagens:[...c.mensagens,nova]};return audioAnne?audioAnne.registrarAvisoAudio(com,nova.id,modoPadrao,new Date()):com;}const entrada=classificarEntrada({...iniciarAtendimentoAutomatico(c),mensagens:[...c.mensagens,nova]});return arquivoCliente?marcarArquivosPendentes(entrada,new Date()):entrada;});
        } catch {
          await auditar('mensagemRecebida', 'Falha ao gravar mensagem WhatsApp', 'erro');
          anotar('recusada', 'falha_ao_gravar', { conversa: conversaId });
          return Response.json({ error: 'Falha ao registrar' }, { status: 500 });
        }
        if(!inserida)return Response.json({ok:true,repetido:true});
        // Log estruturado (sem texto nem telefone): a partir daqui a mensagem já está no banco e chega à tela pelo tempo real.
        const tGravada = Date.now();
        anotar('gravada', excesso ? 'limite_de_contatos_novos' : tipo === 'audio' ? 'audio_com_a_equipe' : 'segue_para_a_anne', { conversa: conversaId });
        console.log(JSON.stringify({ evento: 'webhook_whatsapp', fase: 'gravada', tipo, ms: tGravada - t0 }));
        if (tipo === 'audio' && data.media) {
          // Áudio: original guardado na chegada (o link do provedor pode expirar), só para a equipe ouvir; nunca à Anne.
          const { guardarAudioRecebido } = await import('@/lib/atendimento/audio-recebido.server');
          const salvo = await medidor.medir('arquivo', () => guardarAudioRecebido(supabaseAdmin, data.media!, caso.data as { id: string; owner_id: string }));
          if (salvo) { nova.path = salvo.path; if (salvo.duracaoSeg !== undefined) nova.duracaoSeg = salvo.duracaoSeg; }
          await auditar('anexoRecebido', salvo ? 'Áudio WhatsApp guardado para a equipe ouvir' : 'Áudio WhatsApp não pôde ser baixado', salvo ? 'sucesso' : 'erro');
        }
        // Arquivo do cliente (documento, foto, vídeo; figurinha fica só na conversa): original guardado no caso e, com a
        // pasta do cliente criada, copiado para 1- Start no Drive. Falha nunca some: fica escrita na mensagem.
        let mimeGuardado: string | undefined; let bytesGuardados = 0;
        const figurinha = data.type === 'sticker';
        if (arquivoCliente && !data.media) {
          // Aviso sem o link do arquivo: nada a baixar agora; a mensagem já tem a marca e o monitor busca no WhatsApp.
          console.log(JSON.stringify({ evento: 'arquivo_recebido', fase: 'sem_link', tipo }));
          await auditar('anexoRecebido', 'Anexo WhatsApp chegou sem o link do arquivo; busca automática no WhatsApp em alguns minutos', 'erro');
        }
        if (arquivoCliente && data.media) {
          const { guardarArquivoRecebido } = await import('@/lib/atendimento/midia-recebida.server');
          const { gravarArquivoNaMensagem } = await import('@/lib/atendimento/arquivos-pendentes.server');
          const salvo = await medidor.medir('arquivo', () => guardarArquivoRecebido(supabaseAdmin, data.media!, data.filename, tipo, caso.data as { id: string; owner_id: string }));
          // O nome original ajuda a equipe a saber qual documento pedir de novo.
          const resultado: ResultadoArquivoCliente = 'erro' in salvo
            ? { situacao: 'falha', erro: salvo.erro, final: salvo.final, nome: data.filename }
            : { situacao: 'guardado', nome: salvo.nome, path: salvo.path, mime: salvo.mime };
          // Gravação com novas rodadas (várias fotos juntas disputam a mesma conversa). Antes, uma falha aqui deixava a
          // foto sem arquivo e sem motivo, só com "Pré-visualização indisponível".
          const gravado = await gravarArquivoNaMensagem(supabaseAdmin, caso.data.id, nova.id, resultado);
          if (gravado && !('erro' in salvo)) {
            mimeGuardado = salvo.mime; bytesGuardados = salvo.bytes;
            nova.arquivo = salvo.nome; nova.path = salvo.path; nova.salvoStart = true;
            nova.tipo = salvo.mime.startsWith('image/') ? 'imagem' : salvo.mime.startsWith('video/') ? 'video' : 'documento';
            if (figurinha) nova.figurinha = true;
          }
          await auditar('anexoRecebido', 'erro' in salvo ? `Anexo WhatsApp não guardado: ${salvo.erro}` : gravado ? 'Anexo WhatsApp guardado' : 'Anexo WhatsApp guardado, mas não ligado à mensagem; busca automática em alguns minutos', 'erro' in salvo || !gravado ? 'erro' : 'sucesso');
        }
        if (nova.path && tipo !== 'audio' && !nova.figurinha) {
          try {
            const { sincronizarArquivosDrive } = await import('@/lib/atendimento/arquivos-drive.server');
            const r = await medidor.medir('drive', () => sincronizarArquivosDrive(supabaseAdmin, caso.data!.id, { prazoMs: 15000, prepararPdfs: false }));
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
          await medidor.medir('email', () => registrarEmailConversa(supabaseAdmin, caso.data!.id, caso.data!.owner_id, nova.id));
        } catch {
          await auditar('emailRecebido', 'Falha ao cadastrar e-mail ou marcar checklist; repetir processamento necessário', 'erro');
          return Response.json({ error: 'Falha ao registrar e-mail' }, { status: 500 });
        }
        // Identificação por IA só para PDF e imagem comum de até 10 MB; DOCX, vídeo e HEIC ficam para a equipe conferir.
        const casoId = caso.data.id, ownerCaso = caso.data.owner_id;
        const analisar = nova.path && mimeGuardado && !nova.figurinha && analisavel(mimeGuardado, bytesGuardados) ? async () => {
          try {
            const { analisarAnexoDoCaso } = await import('@/lib/documentos.server');
            const result = await analisarAnexoDoCaso(supabaseAdmin, casoId, ownerCaso, nova.id);
            await auditar('analisarDocumento', result.ok ? 'Anexo identificado; dados extraídos guardados no atendimento' : result.erro, result.ok ? 'sucesso' : 'erro');
          } catch {
            await atualizarConversa(supabaseAdmin, casoId, c => ({ ...c, mensagens: c.mensagens.map(m => m.id === nova.id ? { ...m, erroAnalise: 'Não foi possível analisar o original. Confira em Documentos.' } : m) }));
            await auditar('analisarDocumento', 'Original preservado; análise pendente', 'erro');
          }
        } : undefined;
        // A31: antes da coleta e com o checklist vazio, nada do que a Anne lê depende da análise, que fica para depois
        // da resposta. Na coleta a Anne lista o que falta pelo checklist que a análise marca: a ordem é a de sempre.
        let ordemAnalise: 'antes' | 'depois' | undefined;
        if (analisar) {
          const modoAnterior = turnoNoModoAnterior();
          const coleta = emColeta(caso.data.dados as unknown as Conversa);
          const itensChecklist = modoAnterior || coleta ? null : await supabaseAdmin.from('checklist_itens').select('id', { count: 'exact', head: true }).eq('caso_id', casoId).then(r => (r.error ? null : r.count ?? null), () => null);
          ordemAnalise = analiseDepoisDaResposta({ emColeta: coleta, itensChecklist, modoAnterior }) ? 'depois' : 'antes';
          if (ordemAnalise === 'antes') await medidor.medir('analise', analisar);
        }
        if (!excesso) await medidor.medir('anne', () => anneDoTurno(nova.id, false));
        if (analisar && ordemAnalise === 'depois') await medidor.medir('analise', analisar);
        // Tempo de cada etapa (sem texto nem telefone), para medir o turno em produção.
        console.log(JSON.stringify({ evento: 'webhook_whatsapp', fase: 'concluida', tipo, gravacaoMs: tGravada - t0, posGravacaoMs: Date.now() - tGravada, etapasMs: medidor.etapas(), modo: turnoNoModoAnterior() ? 'anterior' : 'protegido', ...(ordemAnalise ? { analise: ordemAnalise } : {}) }));
        return Response.json({ ok: true });
      }),
    },
  },
});
