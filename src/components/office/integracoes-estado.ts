// Leituras e regras de exibição da tela Integrações (refinamento de 01/12/2026), separadas dos componentes.
// Tudo aqui só lê o que o servidor já devolve e traduz para ícone + palavra (`EstadoServico`): nenhum estado é presumido
// e nenhuma integração, rotina ou permissão muda. Sem leitura, a linha diz "Não verificado" ou "Carregando".
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { camadaAtrasada, execucaoCortada, ultimaAgendada } from '@/lib/atendimento/operacional/camada-estado';
import { lerAutomacoesCriticas } from '@/lib/atendimento/operacional/automacoes.functions';
import { lerSaudeAna } from '@/lib/monitoramento/saude.functions';
import type { EstadoServico as EstadoSaude } from '@/lib/monitoramento/saude';
import type { conferirMigracaoAgenda } from '@/lib/projuris-migracao.functions';
import { connectionCatalog, type ConnectionId } from '@/lib/integration-status';
import { readConnectionStatus } from '@/lib/integration-status.functions';
import type { EstadoServicoTipo } from './blocos';

// ---------- Formatos (horário de Brasília) ----------
export const fmt = (v?: string | null) => v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
export const hora = (v?: string | null) => v ? new Date(v).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—';

// ---------- Automações críticas ----------
export const ROTULO_RELATORIO = { enviando: 'Enviando', enviado: 'Aceito pelo WhatsApp', falhou: 'Falhou', incerto: 'Não confirmado (conferindo)', bloqueado: 'Bloqueado' } as const;
export type DadosAutomacoes = Awaited<ReturnType<typeof lerAutomacoesCriticas>>;
/** Mesma leitura para o painel e para a visão geral (sênior/admin; atualiza a cada minuto). */
export function useAutomacoesCriticas() {
  const ler = useServerFn(lerAutomacoesCriticas);
  return useQuery({ queryKey: ['automacoes-criticas'], queryFn: () => ler(), refetchInterval: 60000, retry: false });
}
/** Erro de permissão (perfil sem acesso): o painel não aparece. Qualquer outro erro é mostrado, nunca escondido. */
export const semPermissaoAutomacoes = (e: unknown) => e instanceof Error && /perfil não permite/i.test(e.message);
/** Estado geral da camada crítica, com as mesmas regras e palavras do selo que o painel já mostrava. */
export function estadoCamada(d: DadosAutomacoes | undefined): { estado: EstadoServicoTipo; rotulo?: string } {
  if (!d) return { estado: 'carregando' };
  const c = d.camada ?? null;
  const agora = new Date(d.agora);
  if (camadaAtrasada(c, agora)) return { estado: 'falha', rotulo: 'Parada' };
  if (execucaoCortada(d.inicio, c, agora)) return { estado: 'falha', rotulo: 'Execuções cortadas' };
  // Anne pausada pelo botão geral: confirmação e relatório não saem até a retomada (decisão da Dra. de 07/12/2026).
  if (d.canal.whatsapp === 'ultramsg' && !d.canal.anneConversacional) return { estado: 'atencao', rotulo: 'Pausadas com a Anne' };
  if ((c ? Object.values(c.partes).some(p => !p.ok) : false) || c?.whatsapp?.estado === 'desconectado') return { estado: 'atencao', rotulo: 'Com falhas' };
  return { estado: 'operacional', rotulo: 'Funcionando' };
}

// ---------- Monitor de 5 min da Anne ----------
export const ESTADO_SAUDE: Record<EstadoSaude, { estado: EstadoServicoTipo; rotulo: string }> = {
  ok: { estado: 'operacional', rotulo: 'Normal' },
  atencao: { estado: 'atencao', rotulo: 'Atenção' },
  falha: { estado: 'falha', rotulo: 'Falha' },
};
/** Último estado gravado pelo monitor (sênior/admin). Mesma consulta para o painel e a visão geral. */
export function useSaudeAna(opcoes?: { staleTime?: number }) {
  const ler = useServerFn(lerSaudeAna);
  // O cartão da Anne no menu lateral lê o mesmo estado em todas as telas: o staleTime evita uma leitura por troca de tela.
  return useQuery({ queryKey: ['ana-saude'], queryFn: () => ler({ data: {} }), ...(opcoes?.staleTime ? { staleTime: opcoes.staleTime } : {}) });
}

// ---------- Migração da agenda (só roda quando alguém confere) ----------
type DadosMigracao = Awaited<ReturnType<typeof conferirMigracaoAgenda>>;
export interface ConferenciaMigracao { em: string; total?: number; aptos?: number; conflitos?: number; pendentes?: number; cancelados?: number; erro?: string }
export const CHAVE_CONFERENCIA = ['migracao-agenda-conferencia'] as const;
/** Resultado da última conferência feita nesta sessão, para a visão geral. */
export function useConferenciaMigracao() {
  return useQuery<ConferenciaMigracao | null>({ queryKey: CHAVE_CONFERENCIA, queryFn: () => null, initialData: null, staleTime: Infinity });
}
export const contagemMigracao = (d: DadosMigracao): ConferenciaMigracao => ({
  em: new Date().toISOString(), total: d.total, aptos: d.itens.filter(i => i.estado === 'pronto').length, conflitos: d.itens.filter(i => i.estado === 'conflito').length,
  pendentes: d.itens.filter(i => i.estado === 'pendente').length, cancelados: d.itens.filter(i => i.estado === 'cancelado').length,
});

// ---------- Acesso aos serviços ----------
export interface Verificacao { connected: boolean; message: string; checkedAt: string }
export type Verificacoes = Partial<Record<ConnectionId, Verificacao>>;
export const CHAVE_VERIFICACOES = ['verificacoes-acesso'] as const;
/** Credenciais salvas no servidor (todas as pessoas veem; só sênior/admin verificam). */
export function useConexoes() { const read = useServerFn(readConnectionStatus); return useQuery({ queryKey: ['connection-status'], queryFn: () => read() }); }
/** Verificações manuais desta sessão, compartilhadas entre o bloco "Acesso aos serviços" e a visão geral. */
export function useVerificacoes() { return useQuery<Verificacoes>({ queryKey: CHAVE_VERIFICACOES, queryFn: () => ({}), initialData: {}, staleTime: Infinity }); }
/** Credencial ausente, acesso verificado, verificação sem sucesso ou ainda não verificado. */
export function estadoAcesso(cred: { credentialsPresent: boolean } | undefined, v: Verificacao | undefined): { estado: EstadoServicoTipo; rotulo: string } {
  if (v?.connected) return { estado: 'operacional', rotulo: 'Acesso verificado' };
  if (!cred?.credentialsPresent) return { estado: 'desconectado', rotulo: 'Aguardando credenciais' };
  if (v) return { estado: 'falha', rotulo: 'Verificação sem sucesso' };
  return { estado: 'nao-verificado', rotulo: 'Credenciais salvas · não verificado' };
}

// ---------- Visão geral: uma linha por serviço ----------
export interface Linha { id: string; grupo: string; servico: string; estado: EstadoServicoTipo; rotulo?: string | undefined; detalhe?: string | undefined; em?: string | null | undefined; alvo: string }
type Estado = Pick<Linha, 'estado' | 'rotulo' | 'detalhe'>;
const G_AUTO = 'Automações críticas';
const G_ANNE = 'Anne e WhatsApp';
const G_EXT = 'Serviços externos e agenda';

/** Confirmação e relatório: os mesmos sinais do painel das automações críticas (agendador, cortes, WhatsApp, partes). */
function linhasAutomacoes(d: DadosAutomacoes): Linha[] {
  const c = d.camada ?? null;
  const agora = new Date(d.agora);
  const impedimento = (parte: string): Estado | undefined => {
    if (camadaAtrasada(c, agora)) { const u = ultimaAgendada(c); return { estado: 'falha', rotulo: 'Parada', detalhe: u ? `O agendador não chama as automações críticas desde ${fmt(u)}.` : 'Nenhum agendador chamou as automações críticas ainda.' }; }
    if (execucaoCortada(d.inicio, c, agora)) return { estado: 'falha', rotulo: 'Execuções cortadas', detalhe: 'As execuções começam e não terminam: o agendador corta a chamada antes do fim.' };
    if (d.canal.whatsapp !== 'ultramsg') return { estado: 'falha', rotulo: 'Sem envio', detalhe: 'WhatsApp desligado no Manager: nada é enviado.' };
    const p = c?.partes[parte];
    if (p && !p.ok) return { estado: 'atencao', rotulo: 'Com falhas', detalhe: `Falha na última execução${p.erro ? `: ${p.erro}` : '.'}` };
    if (c?.whatsapp?.estado === 'desconectado') return { estado: 'atencao', rotulo: 'Com falhas', detalhe: 'WhatsApp desconectado no UltraMsg: não sai até reconectar.' };
    return undefined;
  };
  const proximaConfirmacao = d.consultasHoje.find(x => Date.parse(x.previstaPara) > agora.getTime());
  const confirmacao: Linha = {
    id: 'confirmacao', grupo: G_AUTO, servico: `Confirmação ${d.antecedenciaMin} min antes`, alvo: 'automacoes-criticas', em: c?.ultimaExecucao,
    ...(impedimento('confirmacoes') ?? { estado: 'operacional', rotulo: 'Funcionando', detalhe: d.consultasHoje.length ? `${d.consultasHoje.length} consulta(s) hoje${proximaConfirmacao ? ` · próxima confirmação às ${hora(proximaConfirmacao.previstaPara)}` : ''}` : 'Nenhuma consulta a começar hoje.' }),
  };
  const ultimo = d.relatorios.find(r => !r.teste);
  const proximo = d.proximosRelatorios.flatMap(p => p.proximos).sort()[0];
  const sufixo = proximo ? ` · próximo ${fmt(proximo)}` : '';
  const textoUltimo = ultimo ? `Último ${ultimo.horario.replace('T', ' às ')}: ${ROTULO_RELATORIO[ultimo.estado]}${ultimo.erro ? ` (${ultimo.erro})` : ''}${sufixo}` : `Nenhum relatório nos últimos 3 dias${sufixo}`;
  const estadoUltimo: Partial<Record<keyof typeof ROTULO_RELATORIO, Estado>> = {
    enviando: { estado: 'sincronizando', rotulo: 'Enviando' }, falhou: { estado: 'falha', rotulo: 'Último falhou' },
    incerto: { estado: 'atencao', rotulo: 'Não confirmado' }, bloqueado: { estado: 'falha', rotulo: 'Último bloqueado' },
  };
  const doUltimo = ultimo ? estadoUltimo[ultimo.estado] : undefined;
  const relatorio: Linha = {
    id: 'relatorio', grupo: G_AUTO, servico: 'Relatório do Fernando', alvo: 'automacoes-criticas', em: c?.ultimaExecucao,
    ...(impedimento('relatorio-fernando') ?? (doUltimo ? { ...doUltimo, detalhe: textoUltimo } : { estado: 'operacional', rotulo: 'Funcionando', detalhe: textoUltimo })),
  };
  return [confirmacao, relatorio];
}

export function useLinhasVisaoGeral(): { linhas: Linha[]; atualizar: () => Promise<unknown>; atualizando: boolean; lidoEm: number } {
  const auto = useAutomacoesCriticas();
  const saudeQ = useSaudeAna();
  const conexoes = useConexoes();
  const { data: verificacoes } = useVerificacoes();
  const { data: migracao } = useConferenciaMigracao();
  const linhas: Linha[] = [];
  const autoVisivel = !(auto.error && semPermissaoAutomacoes(auto.error));
  const d = auto.data;
  const saudeVisivel = saudeQ.isError || saudeQ.isPending || saudeQ.data?.autorizado === true;
  const saude = saudeQ.data?.autorizado ? saudeQ.data.saude : null;
  const servicosSaude = saude?.servicos ?? [];
  const svc = (nome: string) => servicosSaude.find(x => x.nome === nome);
  const lidoConexoes = conexoes.dataUpdatedAt ? new Date(conexoes.dataUpdatedAt).toISOString() : undefined;

  // Automações críticas (sênior/admin).
  if (autoVisivel) {
    if (d) linhas.push(...linhasAutomacoes(d));
    else if (auto.error) linhas.push({ id: 'automacoes', grupo: G_AUTO, servico: 'Automações críticas', estado: 'falha', rotulo: 'Sem leitura', detalhe: `Não foi possível ler o estado: ${(auto.error as Error).message}`, alvo: 'automacoes-criticas' });
    else linhas.push({ id: 'confirmacao', grupo: G_AUTO, servico: 'Confirmação 40 min antes', estado: 'carregando', alvo: 'automacoes-criticas' }, { id: 'relatorio', grupo: G_AUTO, servico: 'Relatório do Fernando', estado: 'carregando', alvo: 'automacoes-criticas' });
  }

  // WhatsApp: canal no Manager, instância no UltraMsg (camada crítica e monitor) e, sem leitura nenhuma, as credenciais.
  {
    const zap = d?.camada?.whatsapp;
    const doMonitor = svc('WhatsApp');
    const cred = conexoes.data?.services.find(s => s.id === 'ultramsg');
    const e: Estado =
      d && d.canal.whatsapp !== 'ultramsg' ? { estado: 'desativado', rotulo: 'Desligado no Manager', detalhe: 'Nada é enviado aos clientes nem ao Fernando.' }
      : zap?.estado === 'desconectado' ? { estado: 'desconectado', rotulo: 'Desconectado', detalhe: `UltraMsg: ${zap.bruto}` }
      : doMonitor?.estado === 'falha' ? { estado: 'falha', rotulo: 'Com falha', detalhe: doMonitor.detalhe }
      : zap?.estado === 'carregando' ? { estado: 'sincronizando', rotulo: 'Conectando', detalhe: `UltraMsg: ${zap.bruto}` }
      : zap?.estado === 'conectado' || doMonitor?.estado === 'ok' ? { estado: 'operacional', rotulo: 'Conectado', detalhe: doMonitor?.detalhe ?? 'Instância conectada no UltraMsg.' }
      : zap ? { estado: 'atencao', rotulo: 'Não confirmado', detalhe: `UltraMsg: ${zap.bruto}` }
      : (autoVisivel && auto.isPending) || saudeQ.isPending ? { estado: 'carregando' }
      : cred && !cred.credentialsPresent ? { estado: 'desconectado', rotulo: 'Aguardando credenciais', detalhe: `Pendente: ${cred.missing.join(' · ')}` }
      : { estado: 'nao-verificado', detalhe: 'Nenhuma verificação da instância registrada.' };
    linhas.push({ id: 'whatsapp', grupo: G_ANNE, servico: 'WhatsApp (UltraMsg)', alvo: d ? 'automacoes-criticas' : 'acesso-servicos', em: zap?.verificadoEm ?? (doMonitor ? saude?.verificadoEm : undefined), ...e });
  }

  // Monitor de 5 min da Anne (sênior/admin): estado geral e cada serviço que ele verifica.
  if (saudeVisivel) {
    const base = { id: 'anne', grupo: G_ANNE, servico: 'Monitoramento da Anne', alvo: 'monitor-anne' };
    if (saudeQ.isError) linhas.push({ ...base, estado: 'falha', rotulo: 'Sem leitura', detalhe: 'Não foi possível ler o monitoramento.' });
    else if (saudeQ.isPending) linhas.push({ ...base, estado: 'carregando' });
    else if (!saude) linhas.push({ ...base, estado: 'nao-verificado', rotulo: 'Sem verificação', detalhe: 'Nenhuma verificação registrada ainda.' });
    else {
      const n = saude.alertas.length;
      linhas.push({ ...base, ...ESTADO_SAUDE[saude.geral], detalhe: n ? `${saude.alertas[0]}${n > 1 ? ` (+${n - 1} alerta${n > 2 ? 's' : ''})` : ''}` : 'Sem alertas.', em: saude.verificadoEm });
      for (const x of servicosSaude) {
        if (x.nome === 'WhatsApp' || x.nome === 'Sincronização ProJuris') continue;
        linhas.push({ id: `saude-${x.nome}`, grupo: G_ANNE, servico: x.nome, ...ESTADO_SAUDE[x.estado], detalhe: x.detalhe, em: saude.verificadoEm, alvo: 'monitor-anne' });
      }
    }
  }

  // Serviços externos: credenciais, verificação manual desta sessão e, para o ProJuris, a sincronização do monitor.
  if (conexoes.isError) linhas.push({ id: 'conexoes', grupo: G_EXT, servico: 'ProJuris, ZapSign e Mercado Pago', estado: 'falha', rotulo: 'Sem leitura', detalhe: 'Não foi possível consultar as integrações.', alvo: 'acesso-servicos' });
  else for (const id of ['projuris', 'zapsign', 'mercadopago'] as const) {
    const cat = connectionCatalog.find(x => x.id === id);
    if (!cat) continue;
    const base = { id, grupo: G_EXT, servico: cat.name, alvo: 'acesso-servicos' };
    if (!conexoes.data) { linhas.push({ ...base, estado: 'carregando' }); continue; }
    const cred = conexoes.data.services.find(s => s.id === id);
    const v = verificacoes[id];
    const sync = id === 'projuris' ? svc('Sincronização ProJuris') : undefined;
    const acesso = estadoAcesso(cred, v);
    const e: Estado & { em?: string | null | undefined } =
      !cred?.credentialsPresent ? { ...acesso, detalhe: cred?.missing.length ? `Pendente: ${cred.missing.join(' · ')}` : cat.purpose, em: lidoConexoes }
      : v && !v.connected ? { ...acesso, detalhe: v.message, em: v.checkedAt }
      : sync ? { ...ESTADO_SAUDE[sync.estado], rotulo: sync.estado === 'ok' ? 'Sincronizado' : ESTADO_SAUDE[sync.estado].rotulo, detalhe: sync.detalhe, em: saude?.verificadoEm }
      : v ? { ...acesso, detalhe: v.message, em: v.checkedAt }
      : { ...acesso, detalhe: `${cat.purpose} · use “Verificar acesso” abaixo`, em: lidoConexoes };
    linhas.push({ ...base, ...e });
    if (id === 'projuris') {
      // Migração da agenda (Google Calendar → ProJuris): só roda quando alguém confere; mostra a última conferência.
      const m = migracao;
      linhas.push({
        id: 'migracao', grupo: G_EXT, servico: 'Migração da agenda (Google)', alvo: 'migracao-agenda', em: m?.em,
        ...(!m ? { estado: 'nao-verificado' as const, rotulo: 'Conferência manual', detalhe: 'Não roda sozinha: use “Conferir Google e ProJuris”.' }
          : m.erro ? { estado: 'falha' as const, rotulo: 'Conferência falhou', detalhe: m.erro }
          : { estado: m.conflitos ? 'atencao' as const : 'operacional' as const, rotulo: m.conflitos ? 'Com conflitos' : 'Conferida', detalhe: `${m.total ?? 0} eventos futuros · ${m.aptos ?? 0} aptos · ${m.conflitos ?? 0} conflitos · ${m.pendentes ?? 0} pendentes` }),
      });
    }
  }

  return {
    linhas,
    lidoEm: Math.max(auto.dataUpdatedAt, saudeQ.dataUpdatedAt, conexoes.dataUpdatedAt),
    atualizando: auto.isFetching || saudeQ.isFetching || conexoes.isFetching,
    atualizar: () => Promise.all([autoVisivel ? auto.refetch() : null, saudeQ.refetch(), conexoes.refetch()]),
  };
}
