// Pausa geral da Anne no servidor (07/12/2026). Regras puras em `pausa-geral.ts`; aqui ficam as leituras e gravações:
// - a chave `atendimento_canal_config.agente_ativo` (gravada com o login de quem pausa, como em Canal e Agente);
// - o registro de quem pausou e quando (`ana_monitoramento`, linha `anne-pausa-geral`, só pelo servidor);
// - a auditoria de cada pausa e retomada;
// - o aviso para a equipe quando um cliente escreve com a Anne pausada.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { defaultAutomations, type AIMode } from '../atendimento';
import type { Conversa } from '../mock-data';
import {
  duracaoPausa, estadoPausaGeral, ID_PAUSA_GERAL, idAvisoPausa, inicioDaPausa, lerRegistroPausaGeral, registrarMensagemNaPausa,
  registroAoPausar, registroAoRetomar, type ConfigCanalPausa, type EstadoPausaGeral, type OrigemPausa, type RegistroPausaGeral,
} from './pausa-geral';

type Db = SupabaseClient<Database>;

export interface Pessoa { id: string; nome: string; perfil: string }

/** Registro de quem pausou. Falha de leitura vale como "sem registro": o estado continua vindo da chave do servidor. */
export async function lerRegistroPausa(db: Db): Promise<RegistroPausaGeral | undefined> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_PAUSA_GERAL).maybeSingle();
  return r.error ? undefined : lerRegistroPausaGeral(r.data?.estado);
}

async function gravarRegistro(db: Db, registro: RegistroPausaGeral, agora: Date): Promise<boolean> {
  const r = await db.from('ana_monitoramento').upsert({ id: ID_PAUSA_GERAL, estado: registro as unknown as Json, verificado_em: agora.toISOString() });
  return !r.error;
}

async function lerConfig(db: Db): Promise<ConfigCanalPausa> {
  const r = await db.from('atendimento_canal_config').select('canal_ativo,agente_ativo,atualizado_em').eq('id', true).maybeSingle();
  if (r.error) throw new Error('Não foi possível ler o estado da Anne. Nada mudou.');
  return r.data ?? { canal_ativo: 'desligado', agente_ativo: false };
}

export async function lerEstadoPausa(db: Db): Promise<EstadoPausaGeral> {
  const [config, registro] = await Promise.all([lerConfig(db), lerRegistroPausa(db)]);
  return estadoPausaGeral(config, registro);
}

/** Grava a chave do agente com o login da pessoa (mesma permissão de Canal e Agente) e confere que a linha mudou. */
async function gravarChave(dbUsuario: Db, ativo: boolean, por: Pessoa, agora: Date) {
  const r = await dbUsuario.from('atendimento_canal_config').update({ agente_ativo: ativo, atualizado_por: por.id, atualizado_em: agora.toISOString() }).eq('id', true).select('id');
  if (r.error || !r.data?.length) throw new Error(ativo ? 'Não foi possível retomar a Anne. Ela continua pausada.' : 'Não foi possível pausar a Anne. Tente de novo ou desligue o agente em Canal e Agente.');
}

async function auditar(db: Db, por: Pessoa, acao: string, resumo: string): Promise<boolean> {
  const r = await db.rpc('registrar_audit_log', { p_ator: por.nome, p_perfil: por.perfil, p_acao: acao, p_resumo: resumo.slice(0, 300), p_status: 'sucesso' });
  return !r.error;
}

export type ResultadoPausa =
  | { ok: true; jaEstava: boolean; estado: EstadoPausaGeral; auditoria: boolean }
  | { ok: false; motivo: string; estado: EstadoPausaGeral };

const SEM_WHATSAPP = 'O WhatsApp está desligado: a Anne não responde ninguém. Não há o que pausar.';

/**
 * Pausa a Anne para todas as conversas. Imediata e idempotente: já pausada, nada muda. A chave vem primeiro (é ela que
 * para as respostas); o registro de quem pausou e a auditoria vêm depois e nunca desfazem a pausa.
 */
export async function pausarAnne(deps: { dbUsuario: Db; dbServidor: Db }, por: Pessoa, agora = new Date(), origem: OrigemPausa = 'botao'): Promise<ResultadoPausa> {
  const [config, registro] = await Promise.all([lerConfig(deps.dbServidor), lerRegistroPausa(deps.dbServidor)]);
  const antes = estadoPausaGeral(config, registro);
  if (antes.estado === 'sem_whatsapp') return { ok: false, motivo: SEM_WHATSAPP, estado: antes };
  if (antes.estado === 'pausada') return { ok: true, jaEstava: true, estado: antes, auditoria: true };
  await gravarChave(deps.dbUsuario, false, por, agora);
  const novo = registroAoPausar(por, agora, origem, registro);
  const gravado = await gravarRegistro(deps.dbServidor, novo, agora);
  const auditoria = await auditar(deps.dbUsuario, por, 'pausarAnneGeral',
    `Anne pausada para todas as conversas (${origem === 'botao' ? 'botão geral' : 'Canal e Agente'}). Confirmação 40 min antes e relatório do Fernando também param.${gravado ? '' : ' Registro de quem pausou não gravado.'}`);
  console.log(JSON.stringify({ evento: 'anne_pausa_geral', acao: 'pausar', origem, registro: gravado, auditoria }));
  return { ok: true, jaEstava: false, estado: estadoPausaGeral({ ...config, agente_ativo: false }, gravado ? novo : undefined), auditoria };
}

/**
 * Retoma a Anne para todas as conversas (a tela pede confirmação antes). Ela volta a responder as mensagens novas; as
 * que chegaram durante a pausa ficam com a equipe (aviso em cada conversa), como registrado na decisão do dia.
 */
export async function retomarAnne(deps: { dbUsuario: Db; dbServidor: Db }, por: Pessoa, agora = new Date(), origem: OrigemPausa = 'botao'): Promise<ResultadoPausa> {
  const [config, registro] = await Promise.all([lerConfig(deps.dbServidor), lerRegistroPausa(deps.dbServidor)]);
  const antes = estadoPausaGeral(config, registro);
  if (antes.estado === 'sem_whatsapp') return { ok: false, motivo: 'O WhatsApp está desligado. Ligue o canal em Canal e Agente antes de retomar a Anne.', estado: antes };
  if (antes.estado === 'ativa') return { ok: true, jaEstava: true, estado: antes, auditoria: true };
  await gravarChave(deps.dbUsuario, true, por, agora);
  const novo = registroAoRetomar(por, agora, registro ?? (antes.desde ? { versao: 1, pausada: true, desde: antes.desde } : undefined));
  const gravado = await gravarRegistro(deps.dbServidor, novo, agora);
  const duracao = duracaoPausa(antes.desde, agora);
  const auditoria = await auditar(deps.dbUsuario, por, 'retomarAnneGeral',
    `Anne retomada para todas as conversas (${origem === 'botao' ? 'botão geral' : 'Canal e Agente'})${antes.porNome ? `; pausada por ${antes.porNome}` : ''}${duracao ? `, durante ${duracao}` : ''}. Mensagens recebidas na pausa ficam com a equipe.`);
  console.log(JSON.stringify({ evento: 'anne_pausa_geral', acao: 'retomar', origem, registro: gravado, auditoria }));
  return { ok: true, jaEstava: false, estado: estadoPausaGeral({ ...config, agente_ativo: true }, gravado ? novo : undefined), auditoria };
}

/**
 * Chave do agente mudada em Canal e Agente (`salvarConfigCanal`): o registro acompanha, para a tela dizer quem e quando.
 * Só registra; a chave já foi gravada por quem chamou.
 */
export async function registrarMudancaPeloCanal(dbServidor: Db, antes: { canal_ativo: string; agente_ativo: boolean }, depois: { canal_ativo: string; agente_ativo: boolean }, por: Pessoa, agora = new Date()) {
  if (depois.canal_ativo !== 'ultramsg' || antes.agente_ativo === depois.agente_ativo) return;
  const registro = await lerRegistroPausa(dbServidor);
  await gravarRegistro(dbServidor, depois.agente_ativo ? registroAoRetomar(por, agora, registro) : registroAoPausar(por, agora, 'canal', registro), agora);
}

/**
 * Cliente escreveu com a Anne pausada (webhook, recuperação do monitor ou resposta barrada no meio): a mensagem fica
 * marcada e a equipe recebe um aviso prioritário na conversa (um por pausa). Nada é enviado ao cliente.
 */
export async function anotarMensagemNaPausa(db: Db, e: {
  ownerId: string; conversaId: string; messageId: string; config: ConfigCanalPausa;
  atualizar: (db: Db, id: string, fn: (c: Conversa) => Conversa) => Promise<Conversa>;
}, agora = new Date()): Promise<{ aviso: boolean }> {
  const [registro, ws] = await Promise.all([lerRegistroPausa(db), db.from('office_workspace').select('dados').eq('owner_id', e.ownerId).maybeSingle()]);
  const modoPadrao = ((ws.data?.dados as { automations?: { modoIA?: AIMode } } | null | undefined)?.automations?.modoIA) ?? defaultAutomations.modoIA;
  const desde = inicioDaPausa(e.config, registro) ?? `dia-${agora.toISOString().slice(0, 10)}`;
  let aviso = false;
  await e.atualizar(db, e.conversaId, c => {
    const antes = (c.avisosEquipe ?? []).some(a => a.id === idAvisoPausa(desde));
    const depois = registrarMensagemNaPausa(c, e.messageId, { desde, modoPadrao }, agora);
    aviso = !antes && (depois.avisosEquipe ?? []).some(a => a.id === idAvisoPausa(desde));
    return depois;
  });
  if (aviso) await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'anneMensagemNaPausa', p_resumo: 'Cliente escreveu com a Anne pausada: sem resposta automática, aviso para a equipe', p_status: 'bloqueado' });
  console.log(JSON.stringify({ evento: 'anne_pausa_geral', acao: 'mensagem_na_pausa', conversa: e.conversaId, aviso }));
  return { aviso };
}
