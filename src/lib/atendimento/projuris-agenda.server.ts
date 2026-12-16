// Agenda oficial da Anne: exclusivamente o ProJuris ADV (decisão da Dra. Carolina em 04/11/2026).
// Disponibilidade, reserva, remarcação e cancelamento usam só compromissos do ProJuris.
// O Google Calendar NÃO é mais consultado para disponibilidade nem usado como agenda:
// resta apenas um evento mínimo para gerar o link do Google Meet (o Meet não existe sem evento do Google).
// Recibos antigos (id de evento do Google) continuam legíveis/canceláveis pelo módulo legado até a migração.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { idReservaCalendar, type ReservaCalendar } from './calendar-booking';
import { atualizarCopiaAgenda, ID_COPIA_AGENDA, lerCopiaAgenda, leituraParaCopia, ocupadosDaCopia, type CopiaAgenda, type LeituraCopia } from './copia-agenda';
import { registrarAviso } from './avisos-equipe';
import { ERRO_AGENDA_EM_USO } from './agenda-adiada';
import { DURACAO_REUNIAO, horarioPermitido } from './schedule-rules';
import { telefoneAgenda, type TipoCliente } from './intake-rules';
import {
  listarCompromissos,
  listarAudiencias,
  obterCompromisso,
  reservarCompromisso,
  alterarHorarioCompromisso,
  concluirCompromisso,
  type ClienteAgenda,
} from '../projuris/agenda.server';
import { codigoExternoConsulta, eventoDeDto, intervaloOcupado, PREFIXO_EXTERNO_MANAGER, type CompromissoPJ } from '../projuris/agenda';

type Db = SupabaseClient<Database>;

/** Portas externas substituíveis nos testes; em produção usam os módulos reais. */
export interface PortasAgenda {
  cliente?: ClienteAgenda;
  criarMeet?: (inicio: string, fim: string, titulo: string, descricao: string, chave?: string) => Promise<{ id: string; meetUrl?: string | undefined }>;
  apagarMeet?: (id: string) => Promise<void>;
  legado?: {
    ler: (conversaId: string, reserva: ReservaCalendar) => Promise<ReservaCalendar | undefined>;
    cancelar: (conversaId: string, reserva: ReservaCalendar, autorizado: boolean) => Promise<'cancelado' | 'ausente'>;
    remarcar: (conversaId: string, anterior: ReservaCalendar, inicio: string, autorizado: boolean, now: Date, cliente?: { nome: string; telefone: string; tipo: TipoCliente }) => Promise<ReservaCalendar>;
  };
  /** Conferência final antes de qualquer escrita (ex.: instruções operacionais vigentes); lança para recusar. */
  revalidar?: (inicio: string) => Promise<void>;
  /** Prazo total da leitura dos compromissos (testes); padrão `PRAZO_LEITURA_AGENDA_MS`. */
  prazoMs?: number;
  /**
   * Só leitura ao vivo (11/12/2026, regra da Dra. Carolina para tudo o que vai ao cliente: Anne, secretaria e
   * vendedor): falhou a leitura do ProJuris, null, sem a cópia da agenda. Até 11/12/2026 a Anne oferecia horários pela
   * cópia de até 15 min e, sem ela, pela agenda de reserva (cópia de até 7 dias + Google Agenda).
   */
  aoVivo?: boolean;
  /**
   * Recebe o tipo da falha quando a leitura da agenda não deu certo (14/12/2026): a Anne decide se adia o turno para a
   * recuperação (falha que pode passar) ou se passa o atendimento para a equipe.
   */
  aoFalhar?: (falha: { tipo: string; status: number | null; diagnostico?: string }) => void;
  /**
   * Sem reserva provisória (11/12/2026, Anne e secretaria): com o ProJuris fora na hora de gravar, a reserva falha e o
   * cliente não recebe confirmação; antes valia o evento do Google conferido pela cópia de até 7 dias (A06).
   */
  semProvisoria?: boolean;
  /** Testes: permite a reserva provisória com dublê do ProJuris (em produção ela vale sem dublê). */
  permitirProvisoria?: boolean;
  /** Eventos do Google no horário, sem o do próprio Meet (testes); padrão: `outrosEventosGoogle`. */
  eventosGoogle?: (inicio: string, fim: string, ignorarId: string) => Promise<number | null>;
}

async function resolverPortas(p: PortasAgenda): Promise<Required<Omit<PortasAgenda, 'cliente' | 'revalidar' | 'prazoMs' | 'aoVivo' | 'aoFalhar' | 'semProvisoria' | 'permitirProvisoria' | 'eventosGoogle'>> & { cliente: ClienteAgenda | undefined }> {
  const google = await import('./google-calendar.server');
  return {
    cliente: p.cliente,
    criarMeet: p.criarMeet ?? google.criarEventoMeet,
    apagarMeet: p.apagarMeet ?? google.apagarEventoMeet,
    legado: p.legado ?? { ler: google.lerReservaGoogleCalendar, cancelar: google.cancelarGoogleCalendar, remarcar: google.remarcarGoogleCalendar },
  };
}

/** Recibos da agenda oficial têm id "pj:{código do compromisso}"; qualquer outro formato é recibo legado do Google. */
export const idReciboProjuris = (codigo: number) => `pj:${codigo}`;
const codigoDoRecibo = (id: string): number | undefined => {
  const m = /^pj:(\d+)$/.exec(id);
  const n = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

/** Prazo da leitura complementar das audiências: passou disso, a oferta segue só com os compromissos. */
export const PRAZO_AUDIENCIAS_MS = 8000;

/**
 * Audiências em aberto (leitura complementar, 07/12/2026). A consulta geral da agenda ainda não foi conferida contra
 * o ProJuris real; por isso falha, demora ou formato desconhecido não param a oferta (ficam no log
 * `anne_agenda_audiencias`) e a agenda segue com os compromissos, como antes desta leitura existir.
 * `ok` diz se a leitura terminou bem (só então ela entra na cópia da agenda).
 */
async function audienciasOcupadas(inicioMs: number, fimMs: number, cliente: ClienteAgenda | undefined): Promise<{ periodos: { inicioMs: number; fimMs: number }[]; ok: boolean }> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<'prazo'>(r => { relogio = setTimeout(() => r('prazo'), PRAZO_AUDIENCIAS_MS); });
  try {
    const lidas = await Promise.race([listarAudiencias(inicioMs, fimMs, cliente), prazo]);
    if (lidas === 'prazo') {
      console.warn(JSON.stringify({ evento: 'anne_agenda_audiencias', resultado: 'prazo' }));
      return { periodos: [], ok: false };
    }
    console.log(JSON.stringify({ evento: 'anne_agenda_audiencias', resultado: 'ok', itens: lidas.itens, audiencias: lidas.audiencias.length }));
    return { periodos: lidas.audiencias, ok: true };
  } catch (e) {
    console.warn(JSON.stringify({ evento: 'anne_agenda_audiencias', resultado: 'falha', tipo: (e as { tipo?: string }).tipo ?? 'erro', status: (e as { status?: number }).status ?? null }));
    return { periodos: [], ok: false };
  } finally {
    clearTimeout(relogio);
  }
}

/**
 * Prazo total da leitura dos compromissos para oferecer horários. A consulta devolve todos os compromissos em aberto
 * do escritório, sem paginação, e pode demorar. Até 07/12/2026 cada tentativa era cortada aos 15 s (limite padrão do
 * cliente HTTP) e recomeçava do zero; se a resposta leva mais que isso, nenhuma terminava (sem os logs de produção,
 * não confirmado). Agora uma tentativa longa (`TEMPO_RESPOSTA_AGENDA_MS`) cabe inteira no prazo. Passou do prazo,
 * vale a cópia da agenda.
 */
export const PRAZO_LEITURA_AGENDA_MS = 40000;
/** Espera pela resposta do ProJuris em cada tentativa da leitura da agenda (o padrão do cliente é 15 s). */
export const TEMPO_RESPOSTA_AGENDA_MS = 30000;
/** Rodadas de leitura quando a falha é passageira e ainda há tempo no prazo. */
export const RODADAS_LEITURA_AGENDA = 2;
export const ESPERA_NOVA_RODADA_MS = 1500;
const FALHAS_PASSAGEIRAS = new Set(['tempo', 'indisponivel', 'limite']);

/** Leitura da agenda: espera longa pela resposta e uma nova tentativa do cliente HTTP (erro de rede, 5xx, 429). */
const ESPERA_LEITURA_AGENDA = { timeoutMs: TEMPO_RESPOSTA_AGENDA_MS, tentativas: 2 };

/** Compromissos com novas tentativas (só falha passageira: tempo, rede, 5xx, 429) e prazo total. */
async function compromissosComPrazo(inicioMs: number, fimMs: number, cliente: ClienteAgenda | undefined, prazoMs: number): Promise<CompromissoPJ[]> {
  const limite = Date.now() + prazoMs;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rejeitar) => { relogio = setTimeout(() => rejeitar(Object.assign(new Error('Prazo da leitura da agenda esgotado.'), { tipo: 'prazo' })), prazoMs); });
  const tentar = async () => {
    for (let rodada = 1; ; rodada++) {
      try {
        return await listarCompromissos(inicioMs, fimMs, cliente, ESPERA_LEITURA_AGENDA);
      } catch (e) {
        const tipo = (e as { tipo?: string }).tipo ?? 'erro';
        if (!FALHAS_PASSAGEIRAS.has(tipo) || rodada >= RODADAS_LEITURA_AGENDA || limite - Date.now() < ESPERA_NOVA_RODADA_MS + 2000) throw e;
        console.warn(JSON.stringify({ evento: 'anne_agenda_nova_tentativa', rodada: rodada + 1, tipo, status: (e as { status?: number }).status ?? null }));
        await new Promise(r => setTimeout(r, ESPERA_NOVA_RODADA_MS));
      }
    }
  };
  try {
    return await Promise.race([tentar(), prazo]);
  } finally {
    clearTimeout(relogio);
  }
}

async function copiaGravada(db: Db): Promise<CopiaAgenda | undefined> {
  try {
    const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_COPIA_AGENDA).maybeSingle();
    return r.error ? undefined : lerCopiaAgenda(r.data?.estado);
  } catch {
    return undefined;
  }
}

/** Grava a leitura bem-sucedida na cópia (só horários). Falha na gravação nunca atrapalha a oferta. */
async function gravarCopia(db: Db, nova: { compromissos?: LeituraCopia; audiencias?: LeituraCopia }): Promise<void> {
  try {
    const anterior = nova.compromissos && nova.audiencias ? undefined : await copiaGravada(db);
    const copia = atualizarCopiaAgenda(anterior, nova);
    const r = await db.from('ana_monitoramento').upsert({ id: ID_COPIA_AGENDA, estado: copia as unknown as Json, verificado_em: new Date().toISOString() });
    if (r.error) console.warn(JSON.stringify({ evento: 'anne_agenda_copia', resultado: 'nao_gravada' }));
  } catch {
    // Cliente sem acesso à tabela (telas da equipe) ou banco fora: a cópia fica como estava.
  }
}

/**
 * Compromissos lidos pelo monitor (sincronização de 5 min): a mesma leitura grava a cópia da agenda para uma janela
 * longa (o ProJuris devolve todos os compromissos em aberto; o filtro de período é local) e devolve só os do período
 * pedido, como antes.
 */
export async function listarCompromissosComCopia(db: Db, agora: Date, inicioMs: number, fimMs: number, cliente?: ClienteAgenda): Promise<CompromissoPJ[]> {
  const ateMs = Math.max(fimMs, agora.getTime() + JANELA_COPIA_MONITOR_DIAS * 86400000);
  const todos = await listarCompromissos(Math.min(inicioMs, agora.getTime()), ateMs, cliente, ESPERA_LEITURA_AGENDA);
  await gravarCopia(db, { compromissos: leituraParaCopia(agora, ateMs, todos.map(intervaloOcupado)) });
  return todos.filter(c => { const o = intervaloOcupado(c); return o.inicioMs < fimMs && inicioMs < o.fimMs; });
}
/** Janela da cópia gravada pelo monitor: cobre a maior janela da oferta (45 dias úteis, com feriados). */
export const JANELA_COPIA_MONITOR_DIAS = 75;

/** Idade máxima da cópia na conferência da reserva provisória (A06, só telas da equipe desde 11/12/2026). */
export const VALIDADE_COPIA_RESERVA_MS = 7 * 86400000;

/**
 * Períodos ocupados da agenda oficial (ProJuris): compromissos (dia inteiro e mínimo de 30 min, `intervaloOcupado`)
 * e audiências. Nunca oferecer horário sem leitura:
 * 1. leitura ao vivo, com nova rodada em falha passageira e prazo total (`PRAZO_LEITURA_AGENDA_MS`); a leitura boa
 *    atualiza a cópia da agenda;
 * 2. se falhar, só nas telas da equipe: a cópia da última leitura bem-sucedida (da Anne ou do monitor de 5 min), se
 *    tiver até 15 minutos. Com `portas.aoVivo` (Anne, secretaria e vendedor, desde 11/12/2026) a cópia não vale;
 * 3. sem leitura, null: quem chama não oferece horário (a Anne passa o atendimento à equipe). A agenda de reserva da
 *    Anne (cópia de até 7 dias + Google Agenda, 07/12/2026) saiu em 11/12/2026: falha de integração nunca vira oferta
 *    de horário de antes.
 */
export async function ocupadosAgenda(db: Db, owner: string, now = new Date(), dias = 14, portas: PortasAgenda = {}): Promise<{ start: string; end: string }[] | null> {
  void owner; // a agenda oficial é uma só para o escritório
  const inicioMs = now.getTime(), fimMs = inicioMs + dias * 86400000;
  const audiencias = audienciasOcupadas(inicioMs, fimMs, portas.cliente);
  let compromissos: CompromissoPJ[];
  try {
    compromissos = await compromissosComPrazo(inicioMs, fimMs, portas.cliente, portas.prazoMs ?? PRAZO_LEITURA_AGENDA_MS);
  } catch (e) {
    const tipo = (e as { tipo?: string }).tipo ?? 'erro';
    const status = (e as { status?: number }).status ?? null;
    const diagnostico = (e as { diagnostico?: string }).diagnostico;
    portas.aoFalhar?.({ tipo, status, ...(diagnostico ? { diagnostico } : {}) });
    if (portas.aoVivo) {
      console.error(JSON.stringify({ evento: 'anne_agenda_indisponivel', tipo, status, ao_vivo: true, copia: null }));
      return null;
    }
    const copia = ocupadosDaCopia(await copiaGravada(db), new Date(), inicioMs, fimMs);
    console.error(JSON.stringify({ evento: 'anne_agenda_indisponivel', tipo, status, copia: copia ? { idade_s: Math.round(copia.idadeMs / 1000), audiencias: copia.audiencias } : null }));
    return copia ? copia.periodos : null;
  }
  const aud = await audiencias;
  const ocupados = compromissos.map(intervaloOcupado);
  await gravarCopia(db, { compromissos: leituraParaCopia(now, fimMs, ocupados), ...(aud.ok ? { audiencias: leituraParaCopia(now, fimMs, aud.periodos) } : {}) });
  return [...ocupados, ...aud.periodos].map(p => ({ start: new Date(p.inicioMs).toISOString(), end: new Date(p.fimMs).toISOString() }));
}

/** O compromisso pertence a este atendimento: origem Manager ADV e horários idênticos aos do recibo salvo na conversa. */
function compromissoDoAtendimento(dto: Record<string, unknown>, reserva: ReservaCalendar): boolean {
  const externo = typeof dto['codigoExterno'] === 'string' ? dto['codigoExterno'] : '';
  // Compromisso marcado pela equipe no ProJuris e vinculado pelo monitor: vale pelo código oficial (já conferido no
  // recibo) e pelos horários idênticos; criado pelo Manager ADV: exige ainda o prefixo do codigoExterno.
  if (!externo.startsWith(PREFIXO_EXTERNO_MANAGER) && reserva.origem !== 'projuris_sincronizado') return false;
  const ev = eventoDeDto(dto);
  return !!ev && ev['dataHoraInicio'] === Date.parse(reserva.inicio) && ev['dataHoraFim'] === Date.parse(reserva.fim);
}

/**
 * Reserva a consulta na agenda oficial (ProJuris) com lease, releitura, idempotência por codigoExterno
 * e confirmação por leitura (reservarCompromisso). O evento do Google é criado antes, só pelo link do Meet;
 * se a reserva oficial falhar, esse evento é removido. Se o Meet falhar, a reserva oficial continua e a
 * equipe é avisada para enviar o link — a confirmação nunca inventa link.
 */
export async function reservarAgenda(
  db: Db,
  owner: string,
  conversaId: string,
  inicio: string,
  now = new Date(),
  cliente?: { nome: string; telefone: string; tipo: TipoCliente },
  portas: PortasAgenda = {},
): Promise<ReservaCalendar> {
  if (!conversaId || !Number.isFinite(Date.parse(inicio)) || Date.parse(inicio) <= now.getTime()) throw new Error('Escolha um horário futuro disponível.');
  if (!cliente?.nome.trim() || !telefoneAgenda(cliente.telefone)) throw new Error('Informe nome e telefone do cliente antes de reservar.');
  if (!horarioPermitido(inicio, cliente.tipo)) throw new Error('Horário fora da carteira de atendimento permitida.');
  // Instruções operacionais (e outras conferências) relidas agora, antes do Meet e da reserva oficial.
  if (portas.revalidar) await portas.revalidar(inicio);
  inicio = new Date(inicio).toISOString();
  const fim = new Date(Date.parse(inicio) + DURACAO_REUNIAO * 60000).toISOString();
  const p = await resolverPortas(portas);

  const titulo = `Consulta CS Lawyers · ${cliente.nome.trim()}`;
  // 1. Link do Meet (evento mínimo no Google, só para o link). Falha aqui não impede a reserva oficial.
  let meet: { id: string; meetUrl?: string | undefined } | undefined;
  try {
    meet = await p.criarMeet(inicio, fim, titulo, `Reunião online da consulta agendada pela Anne.\nCliente: ${cliente.nome.trim()}\nTelefone: ${telefoneAgenda(cliente.telefone)}`, conversaId);
  } catch (e) {
    console.error('Meet indisponível; reserva oficial continua sem link', e);
  }

  // 2. Reserva oficial no ProJuris (com o link do Meet na descrição, quando gerado).
  const descricao = [
    `Nome: ${cliente.nome.trim()}`,
    `Telefone: ${telefoneAgenda(cliente.telefone)}`,
    `Reunião: ${DURACAO_REUNIAO} minutos`,
    meet?.meetUrl ? `Link da reunião (Google Meet): ${meet.meetUrl}` : 'Link da reunião: a equipe envia antes da consulta.',
    'Agendada pela Anne (assistente virtual) no Manager ADV.',
  ].join('\n');
  const codigoExterno = codigoExternoConsulta(conversaId, Date.parse(inicio));
  let resultado: Awaited<ReturnType<typeof reservarCompromisso>>;
  try {
    resultado = await reservarCompromisso(db, owner, { titulo, inicioMs: Date.parse(inicio), fimMs: Date.parse(fim), codigoExterno, descricao }, p.cliente);
  } catch (e) {
    // ProJuris fora (credencial/bloqueio/rede) antes de gravar: o evento do Google vale como reserva provisória, mas só
    // depois de conferir as outras provisórias, a cópia da agenda e o Google (A06, 08/12/2026). Antes não conferia nada.
    const tipo = (e as { tipo?: string }).tipo;
    if (meet && !portas.semProvisoria && (!portas.cliente || portas.permitirProvisoria) && (tipo === 'autenticacao' || tipo === 'configuracao' || tipo === 'indisponivel')) {
      const meetId = meet.id;
      const inicioMs = Date.parse(inicio), fimMs = Date.parse(fim);
      const { conferirProvisoria } = await import('./reservas-provisorias.server');
      const conferencia = await conferirProvisoria(db, { codigoExterno, conversaId, inicioMs, fimMs }, {
        copia: async () => ocupadosDaCopia(await copiaGravada(db), new Date(), inicioMs, fimMs, { compromissosMs: VALIDADE_COPIA_RESERVA_MS, audienciasMs: VALIDADE_COPIA_RESERVA_MS })?.periodos,
        google: async () => portas.eventosGoogle ? portas.eventosGoogle(inicio, fim, meetId) : (await import('./google-calendar.server')).outrosEventosGoogle(inicio, fim, meetId),
      }, now);
      console.warn(JSON.stringify({ evento: 'anne_reserva_provisoria', resultado: conferencia }));
      if (conferencia === 'livre') {
        console.error('ProJuris indisponível; consulta reservada no Google Agenda e pendente no ProJuris', e);
        return { id: meet.id, inicio, fim, ...(meet.meetUrl ? { meetUrl: meet.meetUrl } : {}), pendenteProjuris: { titulo, descricao, codigoExterno } };
      }
      await p.apagarMeet(meet.id).catch(() => undefined);
      if (conferencia === 'ocupado') throw new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.');
      throw e;
    }
    if (meet) await p.apagarMeet(meet.id).catch(() => undefined);
    throw e;
  }

  if (!resultado.ok) {
    // A reserva oficial falhou: remover o evento-companheiro do Meet para não deixar órfão na agenda do Google.
    if (meet) await p.apagarMeet(meet.id).catch(() => undefined);
    if (resultado.motivo === 'conflito') throw new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.');
    if (resultado.motivo === 'ocupado') throw new Error(ERRO_AGENDA_EM_USO);
    throw new Error(`Reserva não confirmada no ProJuris (${resultado.motivo})${resultado.detalhe ? `: ${resultado.detalhe}` : ''}`);
  }
  return { id: idReciboProjuris(resultado.codigo), inicio, fim, ...(meet?.meetUrl ? { meetUrl: meet.meetUrl } : {}), ...(meet ? { meetId: meet.id } : {}) };
}

/** Evento do Meet desta reserva: o id gravado no recibo; recibos antigos usam o id calculado pelo horário. */
async function idMeetDaReserva(reserva: ReservaCalendar) {
  return reserva.meetId ?? await idReservaCalendar(reserva.inicio);
}

/** Relê o recibo na agenda oficial; recibos legados do Google seguem pelo módulo antigo até a migração. */
export async function lerReservaAgenda(db: Db, owner: string, conversaId: string, reserva: ReservaCalendar, portas: PortasAgenda = {}): Promise<ReservaCalendar | undefined> {
  const codigo = codigoDoRecibo(reserva.id);
  const p = await resolverPortas(portas);
  if (codigo === undefined) return p.legado.ler(conversaId, reserva);
  const dto = await obterCompromisso(codigo, p.cliente);
  if (!dto || eventoDeDto(dto)!['concluido'] === true || !compromissoDoAtendimento(dto, reserva)) return undefined;
  return { id: reserva.id, inicio: reserva.inicio, fim: reserva.fim, ...(reserva.meetUrl ? { meetUrl: reserva.meetUrl } : {}), ...(reserva.meetId ? { meetId: reserva.meetId } : {}) };
}

/** Cancelamento = concluir o compromisso (exclusão é proibida no ProJuris). Exige autorização explícita. */
export async function cancelarAgenda(db: Db, owner: string, conversaId: string, reserva: ReservaCalendar, autorizado: boolean, portas: PortasAgenda = {}): Promise<'cancelado' | 'ausente'> {
  if (!autorizado) throw new Error('Cancelamento exige autorização explícita.');
  const codigo = codigoDoRecibo(reserva.id);
  const p = await resolverPortas(portas);
  if (codigo === undefined) {
    const r = await p.legado.cancelar(conversaId, reserva, autorizado);
    if (reserva.pendenteProjuris) await (await import('./reservas-provisorias.server')).removerProvisoria(db, reserva.pendenteProjuris.codigoExterno);
    return r;
  }
  const dto = await obterCompromisso(codigo, p.cliente);
  if (!dto || !compromissoDoAtendimento(dto, reserva)) throw new Error('Compromisso não pertence a este atendimento.');
  if (eventoDeDto(dto)!['concluido'] === true) return 'ausente';
  const resultado = await concluirCompromisso(db, owner, codigo, p.cliente);
  if (!resultado.ok) {
    if (resultado.motivo === 'ausente') return 'ausente';
    throw new Error(`Cancelamento não confirmado no ProJuris (${resultado.motivo})${resultado.detalhe ? `: ${resultado.detalhe}` : ''}`);
  }
  // Remove o evento-companheiro do Meet, sem bloquear o cancelamento.
  await p.apagarMeet(await idMeetDaReserva(reserva)).catch(() => undefined);
  return 'cancelado';
}

/** Reserva o novo horário antes de concluir o anterior; falha na conclusão desfaz a nova reserva. */
export async function remarcarAgenda(
  db: Db,
  owner: string,
  conversaId: string,
  anterior: ReservaCalendar,
  inicio: string,
  autorizado: boolean,
  now = new Date(),
  cliente?: { nome: string; telefone: string; tipo: TipoCliente },
  portas: PortasAgenda = {},
): Promise<ReservaCalendar> {
  if (!autorizado) throw new Error('Remarcação exige autorização explícita.');
  const codigo = codigoDoRecibo(anterior.id);
  const p = await resolverPortas(portas);
  if (codigo === undefined) {
    if (portas.revalidar) await portas.revalidar(inicio);
    return p.legado.remarcar(conversaId, anterior, inicio, autorizado, now, cliente);
  }
  const dto = await obterCompromisso(codigo, p.cliente);
  if (!dto || eventoDeDto(dto)!['concluido'] === true || !compromissoDoAtendimento(dto, anterior)) throw new Error('Consulta original indisponível para remarcação.');
  if (Date.parse(anterior.inicio) === Date.parse(inicio)) return anterior;
  const nova = await reservarAgenda(db, owner, conversaId, inicio, now, cliente, portas);
  const conclusao = await concluirCompromisso(db, owner, codigo, p.cliente);
  if (!conclusao.ok) {
    // Reversão: concluir a nova reserva e remover o Meet novo; a original permanece como estava.
    const novoCodigo = codigoDoRecibo(nova.id);
    if (novoCodigo !== undefined) await concluirCompromisso(db, owner, novoCodigo, p.cliente).catch(() => undefined);
    await p.apagarMeet(await idMeetDaReserva(nova)).catch(() => undefined);
    throw new Error('Remarcação incompleta; equipe deve conferir ambos os compromissos.');
  }
  await p.apagarMeet(await idMeetDaReserva(anterior)).catch(() => undefined);
  return nova;
}

/**
 * Depois deste tempo do fim da consulta, a provisória não é mais lançada no ProJuris. Uma consulta de 01/12/2026, com o
 * horário ocupado lá, era tentada a cada 5 min e segurava a trava da agenda em que a Anne reserva (15/12/2026).
 */
export const LIMITE_LANCAMENTO_TARDIO_MS = 24 * 3600000;

/** Lança no ProJuris as consultas reservadas só no Google enquanto ele estava fora. Idempotente por codigoExterno. */
export async function sincronizarReservasPendentes(db: Db, agora = new Date()): Promise<number> {
  // 15/12/2026: a consulta abria o JSON de todas as conversas a cada 5 min, e esta etapa falhava com o banco lento. Agora
  // lê as conversas mexidas nos últimos 15 dias e, pelo id, as do registro de provisórias (nenhuma fica de fora).
  const recentes = await db.from('casos').select('id,owner_id,dados').gte('updated_at', new Date(agora.getTime() - 15 * 86400000).toISOString()).not('dados->agenteAna->reservaCalendar->pendenteProjuris', 'is', null);
  if (recentes.error) throw new Error('Pendências da agenda indisponíveis.');
  const registradas = await (await import('./reservas-provisorias.server')).conversasProvisorias(db);
  if (!registradas) throw new Error('Registro das reservas provisórias indisponível.');
  const faltam = registradas.filter(id => !(recentes.data ?? []).some(r => r.id === id));
  const antigas = faltam.length ? await db.from('casos').select('id,owner_id,dados').in('id', faltam.slice(0, 50)) : { data: [], error: null };
  if (antigas.error) throw new Error('Pendências da agenda indisponíveis.');
  const rows = [...(recentes.data ?? []), ...(antigas.data ?? [])];
  const { atualizarConversa } = await import('./ana.server');
  let feitas = 0;
  for (const row of rows) {
    const reserva = (row.dados as { agenteAna?: { reservaCalendar?: ReservaCalendar } } | null)?.agenteAna?.reservaCalendar;
    const pend = reserva?.pendenteProjuris;
    if (!reserva || !pend) continue;
    try {
      if (agora.getTime() > Date.parse(reserva.fim) + LIMITE_LANCAMENTO_TARDIO_MS) {
        const aviso = `pendencia-projuris:${pend.codigoExterno}`;
        if ((row.dados as { avisosEquipe?: { id: string }[] } | null)?.avisosEquipe?.some(a => a.id === aviso)) continue;
        const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(reserva.inicio));
        await atualizarConversa(db, row.id, x => registrarAviso(x, { id: aviso, tipo: 'projuris', prioridade: true, criadoEm: agora.toISOString(),
          texto: `Consulta de ${quando} confirmada ao cliente quando o ProJuris estava fora não entrou no ProJuris, e o horário já passou. O sistema não tenta mais; registrar no ProJuris, se for o caso.` }));
        continue;
      }
      const r = await reservarCompromisso(db, row.owner_id, { titulo: pend.titulo, inicioMs: Date.parse(reserva.inicio), fimMs: Date.parse(reserva.fim), codigoExterno: pend.codigoExterno, descricao: pend.descricao });
      if (!r.ok) {
        console.error('Pendência ProJuris não lançada', r.motivo);
        // Horário já ocupado no ProJuris ou gravação sem confirmação: não se resolve sozinho. Antes ficava só no log,
        // tentando a cada 5 min, com o cliente confirmado e a consulta fora do ProJuris. Agora a equipe é avisada.
        if (r.motivo === 'conflito' || r.motivo === 'inconclusivo') {
          const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(reserva.inicio));
          await atualizarConversa(db, row.id, x => registrarAviso(x, {
            id: `pendencia-projuris:${pend.codigoExterno}`,
            tipo: 'projuris',
            prioridade: true,
            criadoEm: new Date().toISOString(),
            texto: r.motivo === 'conflito'
              ? `Consulta de ${quando} confirmada ao cliente quando o ProJuris estava fora não entrou no ProJuris: o horário já está ocupado lá. Acertar a agenda com o cliente.`
              : `Consulta de ${quando} confirmada ao cliente quando o ProJuris estava fora: o lançamento no ProJuris não foi confirmado. Conferir no ProJuris antes de qualquer nova tentativa.`,
          }));
        }
        continue;
      }
      // O evento provisório do Google é o do Meet: o id dele fica no recibo para o cancelamento apagar o evento certo.
      const nova: ReservaCalendar = { id: idReciboProjuris(r.codigo), inicio: reserva.inicio, fim: reserva.fim, ...(reserva.meetUrl ? { meetUrl: reserva.meetUrl } : {}), meetId: reserva.meetId ?? reserva.id };
      await atualizarConversa(db, row.id, x => x.agenteAna?.reservaCalendar?.pendenteProjuris?.codigoExterno === pend.codigoExterno
        ? { ...x, agenteAna: { ...x.agenteAna, reservaCalendar: nova }, timeline: [...x.timeline, { data: new Date().toISOString(), evento: 'Consulta lançada no ProJuris após a volta do sistema.' }] }
        : x);
      await (await import('./reservas-provisorias.server')).removerProvisoria(db, pend.codigoExterno);
      feitas++;
    } catch (e) { console.error('ProJuris ainda indisponível para pendências', e); break; }
  }
  return feitas;
}
