import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Db = SupabaseClient<Database>;

/**
 * Limite de contatos novos do WhatsApp (plano de 08/12/2026, A32). Com a entrada aberta, qualquer número que escreve
 * ganha conversa e resposta automática; uma enxurrada de números (robô, golpe, lista comprada) esgotaria a cota diária
 * de IA e faria o número do escritório mandar centenas de mensagens a desconhecidos, o que pode bloquear o WhatsApp.
 * Acima do limite, a conversa é aberta do mesmo jeito (a mensagem nunca se perde), mas vai para a equipe em modo
 * Humano, com aviso, e a Anne não responde.
 *
 * Os padrões ficam bem acima do movimento normal do escritório; `ANNE_LIMITE_CONTATOS_HORA` e
 * `ANNE_LIMITE_CONTATOS_DIA` (segredos do servidor) mudam os valores sem publicar código.
 */
export const LIMITE_CONTATOS_HORA_PADRAO = 30;
export const LIMITE_CONTATOS_DIA_PADRAO = 150;

export interface LimitesContatos { hora: number; dia: number }
export interface ExcessoContatos { periodo: 'hora' | 'dia'; limite: number; total: number }

function inteiroPositivo(valor: string | undefined, padrao: number): number {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : padrao;
}

export function limitesContatosNovos(env: Record<string, string | undefined> = process.env): LimitesContatos {
  return {
    hora: inteiroPositivo(env['ANNE_LIMITE_CONTATOS_HORA'], LIMITE_CONTATOS_HORA_PADRAO),
    dia: inteiroPositivo(env['ANNE_LIMITE_CONTATOS_DIA'], LIMITE_CONTATOS_DIA_PADRAO),
  };
}

/** Meia-noite de hoje em São Paulo (sem horário de verão desde 2019), em ISO. */
export function inicioDoDiaSP(agora: Date): string {
  const dia = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  return new Date(`${dia}T00:00:00-03:00`).toISOString();
}

/**
 * O próximo contato novo passaria do limite? Conta os contatos do WhatsApp criados na última hora e desde a meia-noite.
 * Falha na contagem não segura ninguém (devolve null): um cliente de verdade nunca fica sem resposta por causa dela.
 */
export async function excessoContatosNovos(db: Db, agora = new Date(), limites = limitesContatosNovos()): Promise<ExcessoContatos | null> {
  const contar = async (desde: string) => {
    const r = await db.from('atendimento_contatos_teste').select('id', { count: 'exact', head: true }).eq('canal', 'ultramsg').gte('criado_em', desde);
    if (r.error || typeof r.count !== 'number') throw new Error('Contagem indisponível');
    return r.count;
  };
  try {
    const [naHora, noDia] = await Promise.all([contar(new Date(agora.getTime() - 3600000).toISOString()), contar(inicioDoDiaSP(agora))]);
    if (naHora >= limites.hora) return { periodo: 'hora', limite: limites.hora, total: naHora };
    if (noDia >= limites.dia) return { periodo: 'dia', limite: limites.dia, total: noDia };
    return null;
  } catch {
    console.log(JSON.stringify({ evento: 'limite_contatos_indisponivel' }));
    return null;
  }
}

/** Texto do aviso para a equipe quando um contato novo chega acima do limite. */
export function textoAvisoLimite(e: ExcessoContatos): string {
  const periodo = e.periodo === 'hora' ? 'na última hora' : 'hoje';
  return `Limite de contatos novos atingido (${e.limite} ${periodo}). A Anne não respondeu este contato, que ficou com a equipe em modo Humano. Confira se é cliente e responda ou devolva à Anne.`;
}
