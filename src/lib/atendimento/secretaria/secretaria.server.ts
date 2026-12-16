import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../../mock-data';
import type { OfficeState } from '../../office';
import { defaultAutomations } from '../../atendimento';
import { horarioEspecificoLivre, horizonteAgendaAna, selecionarOpcoesAna } from '../ana-scheduling';
import { lerConfigSecretaria, secretariaAtiva, type ConfigSecretaria } from './config';
import { lerBiblioteca } from '../biblioteca/renderizar';
import type { ContextoOperacional, PortasOperacionais } from './operacional';
import { lerInstrucoes } from '../instrucoes-operacionais';
import { nomeInternoSemAgenda } from '../nomes-contatos';
import { agenteConfirmacaoAtivo } from '../agente-confirmacao-config';

type Db = SupabaseClient<Database>;

/** Configuração da secretaria lida da área de trabalho do dono (nunca do navegador nem do modelo). */
export function configDoEstado(state: unknown): ConfigSecretaria {
  return lerConfigSecretaria((state as { secretaria?: unknown } | null | undefined)?.secretaria);
}

/** Flag efetiva: área de trabalho + chave mestra do servidor `ANNE_SECRETARIA_DESLIGADA`. */
export function secretariaLigada(state: unknown) {
  return secretariaAtiva(configDoEstado(state), process.env['ANNE_SECRETARIA_DESLIGADA']);
}

/**
 * Agente de Confirmação ligado para esta conta. Depende da secretaria (as respostas do cliente são lidas por ela) e da
 * chave mestra `ANNE_AGENTE_CONFIRMACAO_DESLIGADA`.
 */
export function agenteConfirmacaoLigado(state: unknown) {
  return secretariaLigada(state) && agenteConfirmacaoAtivo(configDoEstado(state).agenteConfirmacao, process.env['ANNE_AGENTE_CONFIRMACAO_DESLIGADA']);
}

/**
 * Monta o contexto da camada operacional para uma conversa: configuração, ambiente (canal, agente, pausa
 * global), contato liberado e vinculado, modo padrão. Qualquer falha de leitura fecha (secretaria inativa).
 */
export async function contextoSecretaria(db: Db, conversaId: string, canal = 'ultramsg'): Promise<ContextoOperacional & { ownerId: string; state: OfficeState | undefined }> {
  const caso = await db.from('casos').select('owner_id').eq('id', conversaId).single();
  if (caso.error) throw new Error('Conversa indisponível.');
  const ownerId = caso.data.owner_id;
  const [ws, cfg, contato] = await Promise.all([
    db.from('office_workspace').select('dados').eq('owner_id', ownerId).maybeSingle(),
    db.from('atendimento_canal_config').select('canal_ativo,agente_ativo').eq('id', true).maybeSingle(),
    db.from('atendimento_contatos_teste').select('contato_externo').eq('conversa_id', conversaId).eq('canal', canal).eq('status', 'liberado').maybeSingle(),
  ]);
  const state = ws.error ? undefined : (ws.data?.dados as unknown as OfficeState | undefined);
  const config = configDoEstado(state);
  const ativa = !ws.error && !cfg.error && !contato.error && secretariaAtiva(config, process.env['ANNE_SECRETARIA_DESLIGADA']);
  return {
    ownerId, state, config, ativa, canal,
    biblioteca: lerBiblioteca((state as { bibliotecaMensagens?: unknown } | undefined)?.bibliotecaMensagens),
    instrucoes: lerInstrucoes(state),
    ambiente: { agenteAtivo: cfg.data?.agente_ativo === true, canalAtivo: cfg.data?.canal_ativo === canal, iaPausada: !!state?.anaPausa?.ativa },
    contato: contato.data?.contato_externo ?? undefined,
    modoPadrao: state?.automations?.modoIA ?? defaultAutomations.modoIA,
  };
}

function clienteAgenda(c: Conversa) {
  const tipo = c.tipoClienteAgenda ?? c.agenteAna?.tipoCliente ?? 'novo';
  // Nunca o nome de perfil do WhatsApp (10/12/2026): registrado → nome do caso que não veio do perfil → número.
  return { nome: nomeInternoSemAgenda(c).trim(), telefone: c.agenteAna?.telefone || c.telefone || '', tipo };
}

/** Portas reais: banco com CAS, envio pela camada central (com conferência final) e agenda oficial. */
export function portasSupabase(db: Db, ownerId: string, conversaId: string): PortasOperacionais {
  const ler = async (id: string) => {
    const r = await db.from('casos').select('dados').eq('id', id).maybeSingle();
    if (r.error) throw new Error('Conversa indisponível.');
    return (r.data?.dados as unknown as Conversa | undefined) ?? undefined;
  };
  return {
    agora: () => new Date(),
    ler,
    atualizar: async (id, fn) => {
      const { atualizarConversa } = await import('../ana.server');
      return atualizarConversa(db, id, fn);
    },
    enviar: async ({ conversaId: id, texto, automacaoId, contatoEsperado }) => {
      const { enviarMensagemSistema } = await import('../envio.functions');
      const sent = await enviarMensagemSistema({ supabase: db, conversaId: id, texto, motivo: 'automacao', contatoEsperado, automacaoId });
      if (sent.simulado) throw new Error('Canal desligado; nada foi enviado.');
      return { idExterno: sent.idExterno };
    },
    agenda: {
      // Instruções operacionais vigentes (bloqueios/suspensões) entram como ocupados e são relidas antes de remarcar.
      opcoes: async evitar => {
        const c = await ler(conversaId);
        if (!c) return null;
        const { ocupadosAgendaAnne } = await import('../instrucoes-operacionais.server');
        const agora = new Date();
        const busy = await ocupadosAgendaAnne(db, ownerId, agora, horizonteAgendaAna(agora), clienteAgenda(c).tipo);
        if (!busy) return null;
        return selecionarOpcoesAna(busy, agora, clienteAgenda(c).tipo, '', evitar, true).slots;
      },
      horarioLivre: async iso => {
        const c = await ler(conversaId);
        if (!c) return null;
        const { ocupadosAgendaAnne } = await import('../instrucoes-operacionais.server');
        const agora = new Date();
        const busy = await ocupadosAgendaAnne(db, ownerId, agora, horizonteAgendaAna(agora), clienteAgenda(c).tipo);
        if (!busy) return null;
        return horarioEspecificoLivre(iso, busy, clienteAgenda(c).tipo, agora);
      },
      remarcar: async (atual, novo) => {
        const c = await ler(conversaId);
        if (!c) throw new Error('Conversa indisponível.');
        const [{ remarcarAgenda }, { revalidarInstrucoes }] = await Promise.all([import('../projuris-agenda.server'), import('../instrucoes-operacionais.server')]);
        // Reserva o novo antes de concluir o anterior, confirma por leitura e desfaz se a conclusão falhar.
        return remarcarAgenda(db, ownerId, conversaId, atual, novo, true, new Date(), clienteAgenda(c), { revalidar: revalidarInstrucoes(db, ownerId, clienteAgenda(c).tipo), semProvisoria: true });
      },
    },
    avisoGrupo: async aviso => {
      const { enfileirarAvisoGrupo } = await import('../agente-confirmacao.server');
      await enfileirarAvisoGrupo(db, aviso);
    },
    auditar: async (acao, resumo, status) => {
      await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: acao, p_resumo: resumo.slice(0, 300), p_status: status });
    },
  };
}
