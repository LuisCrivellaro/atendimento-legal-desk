// Núcleo do envio de mensagens: regras comuns a todo envio (equipe, Anne e rotinas), destino do WhatsApp, auditoria e
// conferência de quem pode gerenciar o canal. Saiu de envio.functions.ts na divisão do arquivo (A48, 09/12/2026), sem
// mudança de código; quem importava de envio.functions.ts continua importando de lá.
import { botoesHorarios } from '@/lib/atendimento/botoes-horario';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { configPadrao, decidirEnvio, resumoEnvio, sanitizarConfig, validarTextoEnvio, type CanalConfig } from '@/lib/atendimento/canal-envio';
import { numeroWhatsAppAtendido } from '@/lib/atendimento/production-channel';
import { concluirEnvioEquipe, falhaAmbigua, falharEnvioEquipe, reservarEnvioEquipe, type DecisaoReserva } from '@/lib/atendimento/envio-equipe';
import { resumoEnvioAudio } from '@/lib/atendimento/audio';
import { envioDaAnne } from '@/lib/atendimento/pausa-geral';
import { enviarVozUltramsg, ultramsgAdapter } from '@/lib/atendimento/canais/ultramsg';
import { autorizaEnvioAna } from '@/lib/atendimento/ana-execution';
import { ultimaParaAnne } from '@/lib/atendimento/audio-anne';
import { defaultAutomations, type AIMode } from '@/lib/atendimento';
import type { Conversa } from '@/lib/mock-data';

export type Db = SupabaseClient<Database>;

interface Ator {
  nome: string;
  perfil: string;
}

export async function carregarConfig(supabase: Db): Promise<CanalConfig> {
  const r = await supabase
    .from('atendimento_canal_config')
    .select('canal_ativo,modo_teste,agente_ativo,fonte_sugestoes')
    .eq('id', true)
    .maybeSingle();
  if (r.error) throw new Error('Configuração do canal indisponível.');
  return sanitizarConfig((r.data as CanalConfig | null) ?? configPadrao);
}

export async function auditar(
  supabase: Db,
  ator: Ator,
  acao: string,
  resumo: string,
  status: 'sucesso' | 'erro' | 'bloqueado',
  erro?: string,
): Promise<void> {
  await supabase.rpc('registrar_audit_log', {
    p_ator: ator.nome,
    p_perfil: ator.perfil,
    p_acao: acao,
    p_resumo: resumo,
    p_status: status,
    ...(erro ? { p_erro: erro } : {}),
  });
}

export async function atorDoUsuario(supabase: Db, userId: string): Promise<Ator> {
  const [perfil, roles] = await Promise.all([
    supabase.from('profiles').select('nome').eq('id', userId).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', userId),
  ]);
  return { nome: perfil.data?.nome ?? 'usuário', perfil: (roles.data ?? []).map((r) => r.role).join(', ') };
}

export async function exigirGestor(supabase: Db, userId: string): Promise<Ator> {
  const [senior, admin] = await Promise.all([
    supabase.rpc('has_role', { _user_id: userId, _role: 'advogada_senior' }),
    supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }),
  ]);
  if (!senior.data && !admin.data) throw new Error('Seu perfil não permite esta ação.');
  return atorDoUsuario(supabase, userId);
}

interface EnvioBase {
  mensagemOrigem?: string | undefined;
  controleHumanoEm?: string | undefined;
  permitirEncaminhamento?: boolean | undefined;
  conversaId: string;
  acao: string;
  texto: string;
  contatoEsperado?: string;
  /** Horários ofertados viram botões clicáveis no Telegram. */
  horarios?: string[] | undefined;
  /** Secretaria digital: envio de uma automação; só sai se a reserva dessa automação ainda valer (conferência final). */
  automacaoId?: string | undefined;
  /**
   * Camada operacional (confirmação de consulta, desde 27/11/2026): independe da Anne conversacional. A conferência
   * final exige só a reserva vigente desta automação e deste texto; modo da conversa e equipe atendendo não barram
   * (esses são bloqueios da conversa, não do envio). A Anne pausada barra (decisão da Dra. de 07/12/2026).
   */
  operacional?: boolean | undefined;
  /** Chave da tarefa operacional, enviada ao provedor para a conferência antes de nova tentativa. */
  referenceId?: string | undefined;
  /**
   * Mensagem de voz da equipe (07/12/2026): passa pelas mesmas checagens do texto; só a chamada final muda
   * (/messages/voice). A URL assinada é criada depois das checagens, imediatamente antes do provedor.
   */
  midia?: { tipo: 'voz'; duracaoSeg: number; url: () => Promise<string> } | undefined;
}

/** E-mail do login, só como nome de autor quando o cadastro não tem nome. */
export const emailDoLogin = (context: { claims?: unknown }) => String((context.claims as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase();

/** Destino WhatsApp da conversa: contato liberado e vinculado, restrições de produção e credenciais. Mesmo para texto e anexo. */
export async function destinoUltramsg(supabase: Db, ator: Ator, entrada: Pick<EnvioBase, 'conversaId' | 'acao' | 'contatoEsperado'>) {
  const destino = await supabase.from('atendimento_contatos_teste').select('contato_externo,telefone_ficticio,status').eq('conversa_id',entrada.conversaId).eq('canal','ultramsg').eq('status','liberado').maybeSingle();
  if (destino.error) throw new Error('Destino indisponível ou ambíguo; nada foi enviado.');
  const contato = destino.data;
  if (entrada.contatoEsperado && contato?.contato_externo !== entrada.contatoEsperado) throw new Error('Vínculo do contato alterado; envio interrompido.');
  if (!contato) {
    await auditar(supabase, ator, entrada.acao, 'Envio recusado: contato WhatsApp não liberado', 'bloqueado');
    throw new Error('Contato de WhatsApp não liberado para esta conversa. Nada foi enviado.');
  }
  // Contato liberado e vinculado a esta conversa: atendido mesmo com a entrada de novos contatos fechada ("Entrada do
  // WhatsApp fechada: só contatos liberados"). Antes, com a lista de testes vazia, fechar a entrada (ou falhar a
  // leitura dela) cortava o envio para todos os clientes, inclusive confirmações de consulta.
  const entradaAberta = true;
  if (!numeroWhatsAppAtendido(contato.contato_externo, entradaAberta)) throw new Error('Número não autorizado nesta fase de produção.');
  if (!process.env['ULTRAMSG_TOKEN'] || !process.env['ULTRAMSG_INSTANCE_ID']) throw new Error('WhatsApp não configurado. Nada foi enviado.');
  return { contato, entradaAberta };
}

/** Núcleo do envio: vale para mensagens da equipe e do sistema. O destino é sempre buscado no servidor. */
export async function enviarComRegras(supabase: Db, ator: Ator, entrada: EnvioBase) {
  const problema = entrada.midia ? null : validarTextoEnvio(entrada.texto);
  if (problema) {
    await auditar(supabase, ator, entrada.acao, 'Texto bloqueado antes do envio', 'bloqueado', problema);
    throw new Error(problema);
  }
  const caso = await supabase.from('casos').select('id').eq('id', entrada.conversaId).maybeSingle();
  if (caso.error || !caso.data) throw new Error('Conversa indisponível.');
  const config = await carregarConfig(supabase);

  // Canal desligado: modo demonstração atual, sem chamada externa.
  if (decidirEnvio(config, null).simulado && config.canal_ativo === 'desligado') {
    await auditar(supabase, ator, entrada.acao, entrada.midia ? resumoEnvioAudio('simulado', entrada.midia.duracaoSeg) : `Simulado · ${entrada.texto.length} caracteres`, 'sucesso');
    return { ok: true as const, simulado: true as const, canal: 'simulador' as const };
  }

  // Telegram retirado do atendimento (A42, 09/12/2026): a decisão de envio já dizia isso, mas uma configuração antiga em
  // "telegram" ainda mandava a mensagem pelo bot. Agora nada sai por ele; as conversas antigas continuam legíveis.
  if (config.canal_ativo === 'telegram') {
    await auditar(supabase, ator, entrada.acao, 'Envio recusado: Telegram retirado do atendimento', 'bloqueado');
    throw new Error('Telegram retirado do atendimento. Nada foi enviado.');
  }

  if (config.canal_ativo === 'ultramsg') {
    // Anne pausada (botão geral ou "Agente de IA" desligado, 07/12/2026): nenhum envio automático dela sai, de rotina,
    // fila ou resposta já gerada, nem a confirmação 40 min antes (decisão da Dra. de 07/12/2026). Mensagens da equipe e
    // pedidos da equipe feitos pelo sistema continuam.
    const anne = envioDaAnne(entrada.acao);
    const barrarPausa = async () => {
      await auditar(supabase, ator, entrada.acao, 'Anne pausada: envio automático barrado', 'bloqueado');
      throw Object.assign(new Error('Anne pausada; nada foi enviado.'), { code: 'ana_envio_bloqueado' });
    };
    if (anne && !config.agente_ativo) await barrarPausa();
    const { contato, entradaAberta } = await destinoUltramsg(supabase, ator, entrada);
    if(entrada.acao==='sistema:ana'){
      const { atualizarConversa } = await import('./ana.server');
      const owner=await supabase.from('casos').select('owner_id').eq('id',entrada.conversaId).single();
      if(owner.error)throw new Error('Conversa indisponível.');
      const ws=await supabase.from('office_workspace').select('dados').eq('owner_id',owner.data.owner_id).maybeSingle();
      const state=ws.data?.dados as {automations?:{modoIA?:string}}|undefined;
      // A pausa da IA (chave recusada) não barra aqui: textos oficiais e respostas já geradas não dependem do modelo.
      if(ws.error||!config.agente_ativo)throw Object.assign(new Error('Ana desligada; envio interrompido.'),{code:'ana_envio_bloqueado'});
      let autorizada=false;
      await atualizarConversa(supabase,entrada.conversaId,c=>{
        autorizada=false;
        const origem=entrada.mensagemOrigem??ultimaParaAnne(c.mensagens)?.id;
        if(!origem||(c.modoIA??state?.automations?.modoIA??defaultAutomations.modoIA)!=='Automática'||!autorizaEnvioAna(c,origem,entrada.controleHumanoEm,entrada.permitirEncaminhamento))return c;
        autorizada=true;
        return {...c,agenteAna:{...c.agenteAna,envioAna:{mensagemId:origem,texto:entrada.texto,desde:new Date().toISOString()}},mensagens:c.mensagens.map(m=>m.id===origem&&m.iaExecucao?{...m,iaExecucao:{...m.iaExecucao,estado:'enviando' as const}}:m)};
      });
      if(!autorizada)throw Object.assign(new Error('Conversa assumida ou alterada; Ana não enviou.'),{code:'ana_envio_bloqueado'});
      const latest=await supabase.from('casos').select('dados').eq('id',entrada.conversaId).single();
      const c=latest.data?.dados as unknown as Conversa|undefined;
      const origem=entrada.mensagemOrigem??ultimaParaAnne(c?.mensagens)?.id;
      if(latest.error||!c||!origem||!autorizaEnvioAna(c,origem,entrada.controleHumanoEm,entrada.permitirEncaminhamento))throw Object.assign(new Error('Conversa assumida; Ana não enviou.'),{code:'ana_envio_bloqueado'});
    }
    if(entrada.automacaoId){
      // Secretaria digital: conferência final imediatamente antes do canal (reserva vigente, equipe não escreveu,
      // modo ainda permite e agente ligado). Qualquer dúvida: nada sai. A pausa da IA não barra automações (sem modelo).
      const owner=await supabase.from('casos').select('owner_id,dados').eq('id',entrada.conversaId).single();
      if(owner.error)throw new Error('Conversa indisponível.');
      const ws=await supabase.from('office_workspace').select('dados').eq('owner_id',owner.data.owner_id).maybeSingle();
      const state=ws.data?.dados as {automations?:{modoIA?:AIMode}}|undefined;
      const { conferirReservaEnvio, conferirReservaOperacional } = await import('./secretaria/operacional');
      const conferencia=entrada.operacional
        ? conferirReservaOperacional(owner.data.dados as unknown as Conversa,{automacaoId:entrada.automacaoId,texto:entrada.texto})
        : ws.error||!config.agente_ativo?{ok:false as const,motivo:'agente_desligado' as const}:conferirReservaEnvio(owner.data.dados as unknown as Conversa,{automacaoId:entrada.automacaoId,texto:entrada.texto},state?.automations?.modoIA??defaultAutomations.modoIA);
      if(!conferencia.ok){
        await auditar(supabase, ator, entrada.acao, 'Automação barrada na conferência final', 'bloqueado', conferencia.motivo);
        throw Object.assign(new Error('Automação barrada na conferência final; nada foi enviado.'),{code:'ana_envio_bloqueado'});
      }
    }
    // Pausa clicada enquanto este envio era conferido: a chave é relida imediatamente antes do WhatsApp.
    if (anne && !(await carregarConfig(supabase)).agente_ativo) await barrarPausa();
    const resultado = entrada.midia
      ? await enviarVozUltramsg(contato.contato_externo, await entrada.midia.url(), { instancia: process.env['ULTRAMSG_INSTANCE_ID'] ?? '', token: process.env['ULTRAMSG_TOKEN'] ?? '' }, entradaAberta)
      : await ultramsgAdapter.enviarTexto(contato.contato_externo, entrada.texto, { ...(entrada.horarios?.length ? { botoes: botoesHorarios(entrada.horarios) } : {}), entradaAberta, ...(entrada.referenceId ? { referenceId: entrada.referenceId } : {}) });
    if (!resultado.ok) {
      await auditar(supabase, ator, entrada.acao, 'Falha no envio pelo WhatsApp', 'erro', resultado.erro);
      // `ambiguo`: o provedor não respondeu (a mensagem pode ter saído) — quem chama nunca reenvia sem conferir.
      throw Object.assign(new Error('O envio pelo WhatsApp não foi concluído. Nada foi registrado como enviado.'), { code: 'envio_canal_falhou', ambiguo: resultado.ambiguo === true, erroProvedor: resultado.erro ?? '' });
    }
    await auditar(supabase, ator, entrada.acao, entrada.midia ? resumoEnvioAudio('whatsapp', entrada.midia.duracaoSeg) : resumoEnvio('whatsapp', contato.contato_externo, contato.telefone_ficticio, entrada.texto.length), 'sucesso');
    return { ok: true as const, simulado: false as const, canal: 'ultramsg' as const, idExterno: resultado.idExterno };
  }

  throw new Error('Canal indisponível.');
}

/**
 * Corpo de `enviarMensagemEquipe`, reutilizado pela correção de mensagem (`corrigirMensagemEquipe`, 07/12/2026): o texto
 * corrigido sai pelo mesmo caminho (reserva com o id do navegador, enviarComRegras e recibo do canal).
 */
export async function enviarTextoEquipe(
  context: { supabase: Db; userId: string; claims?: unknown },
  data: { conversaId: string; mensagemId: string; texto: string; automatico?: boolean | undefined; reenvioConferido?: boolean | undefined },
) {
    const t0 = Date.now();
    const problema = validarTextoEnvio(data.texto);
    if (problema) return { ok: false as const, erro: problema, ambiguo: false };
    const ator = await atorDoUsuario(context.supabase, context.userId);
    const autor = data.automatico ? 'IA (automático)' : (ator.nome !== 'usuário' ? ator.nome : emailDoLogin(context) || 'Atendente');
    const { atualizarConversa } = await import('./ana.server');
    let decisao: DecisaoReserva | undefined;
    try {
      await atualizarConversa(context.supabase, data.conversaId, c => {
        decisao = reservarEnvioEquipe(c, { id: data.mensagemId, texto: data.texto, autor, agora: new Date(), reenvioConferido: data.reenvioConferido });
        return decisao.acao === 'reservar' ? decisao.conversa : c;
      });
    } catch (e) {
      return { ok: false as const, erro: e instanceof Error ? e.message : 'Conversa indisponível.', ambiguo: false };
    }
    const d = decisao as DecisaoReserva | undefined;
    if (!d) return { ok: false as const, erro: 'Conversa indisponível.', ambiguo: false };
    if (d.acao === 'jaEnviada') return { ok: true as const, repetida: true, mensagem: d.mensagem };
    if (d.acao === 'emAndamento') return { ok: false as const, erro: 'Esta mensagem já está sendo enviada.', ambiguo: true };
    if (d.acao === 'conferir') return { ok: false as const, erro: 'O envio anterior não foi confirmado e pode ter chegado ao cliente. Confira o WhatsApp antes de reenviar.', ambiguo: true };
    const tReserva = Date.now();
    // O canal aceitou: daqui em diante qualquer falha é "pode ter chegado" (nunca oferecer reenvio sem conferir).
    let canalAceitou = false;
    try {
      const r = await enviarComRegras(context.supabase, ator, { conversaId: data.conversaId, acao: 'enviarMensagem', texto: data.texto });
      canalAceitou = r.simulado === false;
      const tCanal = Date.now();
      const final = await atualizarConversa(context.supabase, data.conversaId, c => concluirEnvioEquipe(c, data.mensagemId, { status: r.simulado === false ? 'enviada' : 'simulada', canal: r.canal, idExterno: 'idExterno' in r ? r.idExterno : undefined }));
      // Log estruturado sem texto nem telefone: onde o tempo foi gasto (banco, provedor, banco).
      console.log(JSON.stringify({ evento: 'envio_equipe', canal: r.canal, reservaMs: tReserva - t0, canalMs: tCanal - tReserva, conclusaoMs: Date.now() - tCanal, totalMs: Date.now() - t0 }));
      return { ok: true as const, repetida: false, mensagem: final.mensagens.find(m => m.id === data.mensagemId) };
    } catch (e) {
      const x = e as { code?: string; ambiguo?: boolean };
      // Falha do WhatsApp traz `ambiguo` do provedor (recusa clara não é "pode ter chegado"); depois do aceite do canal,
      // falha ao gravar é sempre ambígua (antes virava falha certa e o "Tentar de novo" mandava em dobro).
      const erro = canalAceitou ? 'A mensagem saiu pelo WhatsApp, mas não foi registrada aqui. Confira a conversa antes de reenviar.' : e instanceof Error ? e.message : 'O envio não foi concluído.';
      const ambiguo = canalAceitou || (x?.code === 'envio_canal_falhou' ? x.ambiguo === true : falhaAmbigua(erro));
      await atualizarConversa(context.supabase, data.conversaId, c => falharEnvioEquipe(c, data.mensagemId, erro, ambiguo, new Date())).catch(() => undefined);
      console.log(JSON.stringify({ evento: 'envio_equipe_falhou', ambiguo, totalMs: Date.now() - t0 }));
      return { ok: false as const, erro, ambiguo };
    }
}

/** Envio pelo sistema (agente/lembretes): só chamável no servidor, pronto para a fase 3. Ainda não usado. */
export async function enviarMensagemSistema(deps: { supabase: Db; conversaId: string; texto: string; motivo: string; contatoEsperado?:string; horarios?: string[]; mensagemOrigem?:string; controleHumanoEm?:string|undefined; permitirEncaminhamento?:boolean; automacaoId?:string; operacional?: boolean; referenceId?: string }) {
  return enviarComRegras(
    deps.supabase,
    { nome: 'agente', perfil: 'sistema' },
    { conversaId: deps.conversaId, acao: `sistema:${deps.motivo}`.slice(0, 60), texto: deps.texto,mensagemOrigem:deps.mensagemOrigem,controleHumanoEm:deps.controleHumanoEm,permitirEncaminhamento:deps.permitirEncaminhamento, ...(deps.contatoEsperado?{contatoEsperado:deps.contatoEsperado}:{}), ...(deps.horarios?.length?{horarios:deps.horarios}:{}), ...(deps.automacaoId?{automacaoId:deps.automacaoId}:{}), ...(deps.operacional?{operacional:true}:{}), ...(deps.referenceId?{referenceId:deps.referenceId}:{}) },
  );
}

/** Ponto único de envio ao cliente pelo sistema: escolhe o canal ativo (hoje Telegram, depois UltraMsg). */
export async function enviarAoCliente(supabase: Db, conversaId: string, texto: string) {
  return enviarComRegras(supabase, { nome: 'Ana', perfil: 'sistema' }, { conversaId, acao: 'sistema:ana', texto });
}
