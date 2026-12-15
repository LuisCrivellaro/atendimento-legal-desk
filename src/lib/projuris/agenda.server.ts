// Agenda do ProJuris — parte de servidor: leitura de compromissos e criação com proteção de overbooking.
// Regras: bloqueio serializado no banco (projuris_claim, código 0, linha única do escritório), releitura da agenda
// (compromissos e audiências) antes de gravar,
// idempotência por codigoExterno, verificação por leitura após a criação e NENHUM retry automático de escrita
// (em timeout/resposta inconclusiva, consulta-se pelo codigoExterno antes de qualquer nova tentativa).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { projuris, ErroProjuris } from './cliente.server';
import type { ChamadaProjuris } from './cliente.server';
import type { IdOperacaoProjuris } from './operacoes';

/** Assinatura mínima do cliente: aceita a instância real e dublês simples nos testes. */
export type ClienteAgenda = { chamar: (op: IdOperacaoProjuris, c?: ChamadaProjuris) => Promise<unknown> };
import {
  compromissosDaResposta,
  lerRespostaCompromissos,
  corpoConsultaCompromissos,
  corpoCriacaoCompromisso,
  corpoAlteracaoCompromisso,
  eventoDeDto,
  sobrepoe,
  intervaloOcupado,
  audienciasDaResposta,
  corpoConsultaAudiencias,
  PREFIXO_EXTERNO_MANAGER,
  type AudienciaPJ,
  type CompromissoPJ,
} from './agenda';
import { reciboCompromisso } from './migracao';
import { RESPONSAVEL_PADRAO } from './agenda';

type Db = SupabaseClient<Database>;

/** Compromissos (não concluídos) cujo período ocupado (`intervaloOcupado`: dia inteiro, mínimo de 30 min) cruza o
 *  intervalo, já normalizados. A API ignora o filtro de período (confirmado em 04/11/2026: mesma resposta com e sem
 *  datas), então a filtragem por intervalo é feita aqui, depois da leitura completa.
 *  Resposta em formato desconhecido, ou com itens e nenhum legível, é falha da leitura (ErroProjuris 'resposta',
 *  11/12/2026): antes virava agenda vazia, com todos os horários livres. */
export async function listarCompromissos(
  inicioMs: number,
  fimMs: number,
  cliente: ClienteAgenda = projuris,
  espera: Pick<ChamadaProjuris, 'timeoutMs' | 'tentativas'> = {},
): Promise<CompromissoPJ[]> {
  const raw = await cliente.chamar('tarefa.compromissoConsulta', { corpo: corpoConsultaCompromissos(inicioMs, fimMs), ...espera });
  const lida = lerRespostaCompromissos(raw);
  if (!lida.formato) {
    console.error(JSON.stringify({ evento: 'projuris_agenda_resposta_invalida', tipo: Array.isArray(raw) ? 'lista' : typeof raw }));
    throw new ErroProjuris('resposta', 'A agenda do ProJuris respondeu em formato desconhecido.');
  }
  if (lida.itens > 0 && !lida.compromissos.length) {
    console.error(JSON.stringify({ evento: 'projuris_agenda_resposta_invalida', tipo: 'itens_ilegiveis', itens: lida.itens }));
    throw new ErroProjuris('resposta', 'Nenhum compromisso da agenda do ProJuris pôde ser lido.');
  }
  if (lida.ilegiveis) console.warn(JSON.stringify({ evento: 'projuris_agenda_itens_ilegiveis', itens: lida.itens, ilegiveis: lida.ilegiveis }));
  return lida.compromissos.filter(c => {
    const o = intervaloOcupado(c);
    return !c.concluido && sobrepoe(inicioMs, fimMs, o.inicioMs, o.fimMs);
  });
}

/** Audiências em aberto que cruzam o intervalo (consulta geral da agenda, só leitura). `itens` = itens lidos, para o log. */
export async function listarAudiencias(
  inicioMs: number,
  fimMs: number,
  cliente: ClienteAgenda = projuris,
): Promise<{ audiencias: AudienciaPJ[]; itens: number }> {
  const raw = await cliente.chamar('tarefa.calendario', { corpo: corpoConsultaAudiencias(inicioMs, fimMs) });
  const lidas = audienciasDaResposta(raw);
  return { audiencias: lidas.audiencias.filter(a => sobrepoe(inicioMs, fimMs, a.inicioMs, a.fimMs)), itens: lidas.itens };
}

/** Busca por codigoExterno (idempotência): devolve o compromisso já criado, se existir. */
export async function buscarPorCodigoExterno(
  codigoExterno: string,
  cliente: ClienteAgenda = projuris,
  espera: Pick<ChamadaProjuris, 'timeoutMs' | 'tentativas'> = {},
): Promise<CompromissoPJ | undefined> {
  const raw = await cliente.chamar('tarefa.compromissoConsulta', { corpo: { codigoExterno, flagCompromisso: true }, ...espera });
  return compromissosDaResposta(raw).find(c => c.codigoExterno === codigoExterno);
}

export interface PedidoReserva {
  titulo: string;
  inicioMs: number;
  fimMs: number;
  codigoExterno: string;
  descricao?: string;
  codigoUsuarioResponsavel?: number;
}

/**
 * Esperas entre novas tentativas de pegar a trava da agenda. Duas reservas quase simultâneas (dois clientes, ou
 * cliente e equipe) eram recusadas na hora como "agenda em uso"; a outra operação costuma terminar em 1 a 3 s.
 * Repete só o pedido da trava, nunca uma escrita no ProJuris.
 */
export const ESPERAS_TRAVA_AGENDA_MS: readonly number[] = [800, 1600];
let esperasTrava: readonly number[] = ESPERAS_TRAVA_AGENDA_MS;
/** Só para testes: troca as esperas entre tentativas da trava. */
export function definirEsperasTravaAgenda(ms: readonly number[]) { esperasTrava = ms; }

/**
 * Trava única da agenda do escritório (A06 do plano de 08/12/2026). A agenda do ProJuris é uma só, mas a trava era por
 * conta: a Anne travava a conta dona da conversa e a equipe, a conta de quem estava logado, e duas reservas no mesmo
 * horário feitas por contas diferentes podiam passar juntas. Agora toda operação de agenda usa a mesma linha de
 * `projuris_base`, com este id fixo, que não é de nenhuma conta (`projuris_claim` cria a linha na primeira vez). A
 * sincronização cadastral continua na linha de cada conta.
 */
export const TRAVA_AGENDA_ESCRITORIO = '00000000-0000-4000-8000-00000000a6e0';

async function travarAgenda(db: Db, token: string): Promise<boolean> {
  for (let i = 0; ; i++) {
    const claim = await db.rpc('projuris_claim', { p_owner: TRAVA_AGENDA_ESCRITORIO, p_codigo: 0, p_token: token });
    if (!claim.error && claim.data) return true;
    // Erro do banco (ex.: permissão) não é "agenda em uso": registra para não ficar silencioso.
    if (claim.error) console.error('Trava da agenda recusada pelo banco', claim.error.message);
    const espera = esperasTrava[i];
    if (espera === undefined) return false;
    await new Promise(r => setTimeout(r, espera));
  }
}

async function liberarAgenda(db: Db, token: string): Promise<void> {
  await db.from('projuris_base').update({ lease_token: null, lease_ate: null }).eq('owner_id', TRAVA_AGENDA_ESCRITORIO).eq('lease_token', token)
    .then(() => undefined);
}

/** Roda `fn` com a trava única da agenda; sem a trava (outra operação em andamento), não roda. */
export async function comTravaAgenda<T>(db: Db, fn: () => Promise<T>): Promise<{ ok: true; valor: T } | { ok: false }> {
  const token = crypto.randomUUID();
  if (!await travarAgenda(db, token)) return { ok: false };
  try {
    return { ok: true, valor: await fn() };
  } finally {
    await liberarAgenda(db, token);
  }
}

/**
 * Espera da releitura antes de gravar: a mesma da oferta de horários (30 s por tentativa e uma nova tentativa em falha
 * passageira). Antes era o padrão do cliente (15 s), e uma agenda que a oferta conseguia ler não era relida na reserva.
 */
export const ESPERA_RELEITURA_AGENDA: Pick<ChamadaProjuris, 'timeoutMs' | 'tentativas'> = { timeoutMs: 30000, tentativas: 2 };
/** Prazo da leitura das audiências na releitura (o mesmo da oferta). */
export const PRAZO_AUDIENCIAS_RELEITURA_MS = 8000;

/**
 * Audiência em aberto no horário pedido, conferida junto com os compromissos (a oferta já as excluía; a reserva não).
 * Como na oferta, a leitura das audiências ainda não foi conferida contra o ProJuris real: falha, demora ou formato
 * desconhecido não param a reserva e ficam no log `anne_reserva_audiencias`.
 */
async function audienciaNoHorario(inicioMs: number, fimMs: number, cliente: ClienteAgenda): Promise<AudienciaPJ | undefined> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<'prazo'>(r => { relogio = setTimeout(() => r('prazo'), PRAZO_AUDIENCIAS_RELEITURA_MS); });
  try {
    const lidas = await Promise.race([listarAudiencias(inicioMs, fimMs, cliente), prazo]);
    if (lidas === 'prazo') {
      console.warn(JSON.stringify({ evento: 'anne_reserva_audiencias', resultado: 'prazo' }));
      return undefined;
    }
    return lidas.audiencias.find(a => sobrepoe(inicioMs, fimMs, a.inicioMs, a.fimMs));
  } catch (e) {
    console.warn(JSON.stringify({ evento: 'anne_reserva_audiencias', resultado: 'falha', tipo: (e as { tipo?: string }).tipo ?? 'erro' }));
    return undefined;
  } finally {
    clearTimeout(relogio);
  }
}

/** Releitura sob a trava: compromissos (exceto `ignorar`) e audiências que cruzam o horário. */
async function conflitoNaReleitura(inicioMs: number, fimMs: number, cliente: ClienteAgenda, ignorar?: number): Promise<string | undefined> {
  const [agenda, audiencia] = await Promise.all([
    listarCompromissos(inicioMs, fimMs, cliente, ESPERA_RELEITURA_AGENDA),
    audienciaNoHorario(inicioMs, fimMs, cliente),
  ]);
  const conflito = agenda.find(c => { const o = intervaloOcupado(c); return c.codigo !== ignorar && sobrepoe(inicioMs, fimMs, o.inicioMs, o.fimMs); });
  if (conflito) return `Horário ocupado por "${conflito.titulo || 'compromisso'}".`;
  if (audiencia) return 'Horário ocupado por uma audiência.';
  return undefined;
}

export type ResultadoReserva =
  | { ok: true; codigo: number; jaExistia: boolean }
  | { ok: false; motivo: 'conflito' | 'ocupado' | 'indisponivel' | 'inconclusivo'; detalhe?: string };

/**
 * Cria um compromisso com proteção de overbooking:
 * 1. Bloqueio exclusivo no banco (serializa reservas simultâneas e a sincronização cadastral).
 * 2. Releitura da agenda no período e verificação de sobreposição.
 * 3. Verificação de idempotência pelo codigoExterno (repetição segura após timeout).
 * 4. Criação e confirmação por leitura (GET) antes de declarar sucesso.
 * Nunca confirma sem evidência de registro; nunca tenta gravar duas vezes sem consultar antes.
 * Contrato (15/12/2026, `falhaAntesDeGravar`): `ErroProjuris` de autenticação, permissão, tempo, indisponibilidade ou
 * limite só é lançado quando nada foi gravado; gravação sem resposta volta como "inconclusivo".
 */
export async function reservarCompromisso(
  db: Db,
  owner: string,
  pedido: PedidoReserva,
  cliente: ClienteAgenda = projuris,
): Promise<ResultadoReserva> {
  if (!pedido.codigoExterno.startsWith(PREFIXO_EXTERNO_MANAGER)) {
    throw new Error('codigoExterno fora do padrão do Manager ADV.');
  }
  if (!(pedido.fimMs > pedido.inicioMs)) throw new Error('Horário de término inválido.');
  void owner; // a trava é a do escritório (TRAVA_AGENDA_ESCRITORIO), não a da conta
  const token = crypto.randomUUID();
  if (!await travarAgenda(db, token)) return { ok: false, motivo: 'ocupado', detalhe: 'Outra operação de agenda em andamento.' };
  const liberar = () => liberarAgenda(db, token);
  try {
    // Idempotência: se uma tentativa anterior gravou sem resposta, reutiliza o registro existente.
    const existente = await buscarPorCodigoExterno(pedido.codigoExterno, cliente, ESPERA_RELEITURA_AGENDA);
    if (existente) {
      const raw = await cliente.chamar('tarefa.compromissoObter', { parametros: { codigo: existente.codigo } });
      if (eventoDeDto(raw)?.['concluido'] === true) {
        // Mesmo atendimento e horário já cancelado (concluído) antes: nunca devolver o concluído como reserva nova (a
        // consulta não apareceria ativa no ProJuris e as automações seriam suspensas). Cria outro, com código próprio.
        pedido = { ...pedido, codigoExterno: `${pedido.codigoExterno}:${Date.now()}` };
      } else {
        if (!reciboCompromisso(raw, pedido, RESPONSAVEL_PADRAO.chave)) return { ok: false, motivo: 'inconclusivo', detalhe: 'Registro de origem existente diverge; conferir na equipe.' };
        return { ok: true, codigo: existente.codigo, jaExistia: true };
      }
    }

    // Releitura da agenda já com o bloqueio: ninguém grava entre a verificação e a criação.
    const conflito = await conflitoNaReleitura(pedido.inicioMs, pedido.fimMs, cliente);
    if (conflito) return { ok: false, motivo: 'conflito', detalhe: conflito };

    let criado: unknown;
    try {
      criado = await cliente.chamar('tarefa.compromissoCriar', { corpo: corpoCriacaoCompromisso(pedido) });
    } catch (e) {
      // Timeout/5xx inconclusivo: a gravação pode ter ocorrido. Consulta antes de qualquer nova tentativa.
      if (e instanceof ErroProjuris && (e.tipo === 'tempo' || e.tipo === 'indisponivel' || e.tipo === 'limite')) {
        const gravado = await buscarPorCodigoExterno(pedido.codigoExterno, cliente).catch(() => undefined);
        if (gravado) {
          const raw = await cliente.chamar('tarefa.compromissoObter', { parametros: { codigo: gravado.codigo } }).catch(() => null);
          if (reciboCompromisso(raw, pedido, RESPONSAVEL_PADRAO.chave)) return { ok: true, codigo: gravado.codigo, jaExistia: true };
        }
        return { ok: false, motivo: 'inconclusivo', detalhe: 'Sem confirmação do ProJuris; conferir antes de qualquer nova tentativa.' };
      }
      throw e;
    }
    const chave = criado && typeof criado === 'object' ? (criado as Record<string, unknown>)['chave'] : undefined;
    const codigo = typeof chave === 'number' && Number.isSafeInteger(chave) && chave > 0 ? chave : undefined;
    if (codigo === undefined) return { ok: false, motivo: 'inconclusivo', detalhe: 'Criação sem código de retorno.' };

    // Confirmação real por leitura antes de declarar sucesso.
    const confirmacao = await cliente.chamar('tarefa.compromissoObter', { parametros: { codigo } }).catch(() => null);
    if (!reciboCompromisso(confirmacao, pedido, RESPONSAVEL_PADRAO.chave)) return { ok: false, motivo: 'inconclusivo', detalhe: 'Criado, mas horário, origem ou responsável não foram confirmados.' };
    return { ok: true, codigo, jaExistia: false };
  } finally {
    await liberar();
  }
}

/** Lê o DTO completo de um compromisso; devolve undefined quando inexistente ou incompleto. */
export async function obterCompromisso(
  codigo: number,
  cliente: ClienteAgenda = projuris,
): Promise<Record<string, unknown> | undefined> {
  const raw = await cliente.chamar('tarefa.compromissoObter', { parametros: { codigo } }).catch(() => undefined);
  return eventoDeDto(raw) ? (raw as Record<string, unknown>) : undefined;
}

/**
 * Situação de um compromisso distinguindo ausência de falha (o `obterCompromisso` acima não distingue):
 * só 'concluido' ou 'ausente' autorizam tratar a consulta como cancelada; 'erro' nunca muda nada.
 */
export async function situacaoCompromisso(
  codigo: number,
  cliente: ClienteAgenda = projuris,
): Promise<'ativo' | 'concluido' | 'ausente' | 'erro'> {
  try {
    const raw = await cliente.chamar('tarefa.compromissoObter', { parametros: { codigo } });
    const ev = eventoDeDto(raw);
    if (!ev) return 'ausente';
    return ev['concluido'] === true ? 'concluido' : 'ativo';
  } catch (e) {
    return e instanceof ErroProjuris && e.status === 404 ? 'ausente' : 'erro';
  }
}

export type ResultadoAlteracao =
  | { ok: true }
  | { ok: false; motivo: 'conflito' | 'ausente' | 'ocupado' | 'inconclusivo'; detalhe?: string };

/**
 * Altera o horário de um compromisso com o mesmo bloqueio serializado da reserva:
 * releitura do DTO sob o lease, verificação de conflito no novo intervalo (excluindo o próprio),
 * PUT do objeto do compromisso direto (formato confirmado na API real em 04/11/2026) e confirmação por leitura.
 * Nunca repete a escrita automaticamente: resposta inconclusiva fica para conferência humana.
 */
export async function alterarHorarioCompromisso(
  db: Db,
  owner: string,
  codigo: number,
  inicioMs: number,
  fimMs: number,
  cliente: ClienteAgenda = projuris,
): Promise<ResultadoAlteracao> {
  if (!(fimMs > inicioMs)) throw new Error('Horário de término inválido.');
  void owner;
  const token = crypto.randomUUID();
  if (!await travarAgenda(db, token)) return { ok: false, motivo: 'ocupado', detalhe: 'Outra operação de agenda em andamento.' };
  const liberar = () => liberarAgenda(db, token);
  try {
    const dto = await obterCompromisso(codigo, cliente);
    if (!dto) return { ok: false, motivo: 'ausente', detalhe: 'Compromisso não encontrado no ProJuris.' };
    const evento = eventoDeDto(dto)!;
    if (evento['concluido'] === true) return { ok: false, motivo: 'ausente', detalhe: 'Compromisso já concluído.' };
    const conflito = await conflitoNaReleitura(inicioMs, fimMs, cliente, codigo);
    if (conflito) return { ok: false, motivo: 'conflito', detalhe: conflito };
    await cliente.chamar('tarefa.compromissoAlterar', { corpo: corpoAlteracaoCompromisso(dto, { inicioMs, fimMs }) });
    const confirmacao = await obterCompromisso(codigo, cliente);
    const ev = confirmacao ? eventoDeDto(confirmacao) : undefined;
    if (!ev || ev['dataHoraInicio'] !== inicioMs || ev['dataHoraFim'] !== fimMs)
      return { ok: false, motivo: 'inconclusivo', detalhe: 'Alteração não confirmada na leitura; conferir no ProJuris antes de repetir.' };
    return { ok: true };
  } finally {
    await liberar();
  }
}

/**
 * Conclui um compromisso (cancelamento autorizado; exclusão é proibida e desligada no ProJuris).
 * Endpoint dedicado sem corpo (swagger.json oficial), sob o mesmo lease, com confirmação por leitura.
 */
export async function concluirCompromisso(
  db: Db,
  owner: string,
  codigo: number,
  cliente: ClienteAgenda = projuris,
): Promise<ResultadoAlteracao> {
  void owner;
  const token = crypto.randomUUID();
  if (!await travarAgenda(db, token)) return { ok: false, motivo: 'ocupado', detalhe: 'Outra operação de agenda em andamento.' };
  const liberar = () => liberarAgenda(db, token);
  try {
    const dto = await obterCompromisso(codigo, cliente);
    if (!dto) return { ok: false, motivo: 'ausente', detalhe: 'Compromisso não encontrado no ProJuris.' };
    if (eventoDeDto(dto)!['concluido'] === true) return { ok: true }; // já concluído: estado desejado
    await cliente.chamar('tarefa.compromissoConcluir', { parametros: { codigo } });
    const confirmacao = await obterCompromisso(codigo, cliente);
    if (!confirmacao || eventoDeDto(confirmacao)!['concluido'] !== true)
      return { ok: false, motivo: 'inconclusivo', detalhe: 'Conclusão não confirmada na leitura; conferir no ProJuris antes de repetir.' };
    return { ok: true };
  } finally {
    await liberar();
  }
}
