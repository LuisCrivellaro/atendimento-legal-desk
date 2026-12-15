/**
 * Nome dos contatos do WhatsApp do escritório no MANAGER ADV.
 *
 * Regra definitiva (pedido da equipe em 10/12/2026, `docs/WHATSAPP_NOMES_CONTATOS_2026-12-10.md`):
 * - contato salvo na agenda do WhatsApp do escritório aparece com o nome salvo pela equipe, exatamente como está
 *   (maiúsculas, acentos, sobrenomes, códigos como "439 – Tinia Regina" ou "Carlos – Trabalhista");
 * - contato não salvo aparece só com o número, no formato do país (`formatarTelefoneExibicao`);
 * - o nome de perfil do WhatsApp (pushname) fica guardado como dado auxiliar e nunca decide o nome mostrado. Antes
 *   (09/11 e 04/12) a ordem era agenda → ProJuris → nome dito pelo cliente → perfil → nome do caso → telefone, e por
 *   isso contatos não salvos apareciam como "Princesinha 💕" ou com o nome do caso;
 * - falha de leitura não é contato não salvo: só uma leitura bem-sucedida que traz o número com `isMyContact: false`
 *   tira o nome salvo; número que não veio na lista mantém o que estava.
 * O nome jurídico (cadastro, ProJuris, documentos) continua no caso e não é o nome de exibição. Módulo puro: tela,
 * servidor e testes usam as mesmas funções.
 */
import { formatarTelefoneExibicao, normalizarTelefone } from './telefone';
import { nomeDoCaso, nomeRegistrado } from './nome-cliente';

/** Mudança do nome salvo de um contato (renomeado ou tirado da agenda), guardada para conferência. */
export interface MudancaNomeContato { em: string; de?: string | undefined; para?: string | undefined }

export interface NomeContatoWhatsApp {
  /** Número internacional (só dígitos), lido do id do WhatsApp quando houver. */
  telefone: string;
  chatId?: string | undefined;
  /** Nome salvo na agenda do WhatsApp do escritório, como está lá. Só vem de `isMyContact: true`. */
  agenda?: string | undefined;
  /**
   * Situação confirmada pela última leitura que trouxe este número: true salvo, false não salvo. Ausente: ainda não
   * confirmado (registro de 09/11, ou número que não veio na lista); nesse caso um `agenda` antigo continua valendo.
   */
  salvo?: boolean | undefined;
  /** Nome de perfil do WhatsApp (pushname). Só dado auxiliar: nunca vira nome de exibição. */
  perfil?: string | undefined;
  /** Última leitura bem-sucedida que trouxe este número. */
  conferidoEm?: string | undefined;
  /** Legado de 09/11 (nunca preenchido); não entra mais na exibição. */
  interno?: string | undefined;
  foto?: string | undefined;
  fotoEm?: string | undefined;
  /** Últimas mudanças do nome salvo (no máximo 5), para a equipe conferir. */
  mudancas?: MudancaNomeContato[] | undefined;
}

/** Resultado de uma sincronização, mostrado no Canal e Agente. */
export interface ResumoSincronizacao {
  em: string;
  origem: 'manual' | 'automatica';
  /** ok: lido e aplicado; parcial: lido, mas algo ficou retido ou sem confirmação; erro: nada foi lido nem mudado. */
  status: 'ok' | 'parcial' | 'erro';
  motivo?: string | undefined;
  /** Números de conversas conferidos na lista do WhatsApp. */
  sincronizados: number;
  /** Conversas que agora mostram um nome salvo. */
  salvos: number;
  /** Confirmados como não salvos: mostram o número. */
  naoSalvos: number;
  /** Não vieram na lista (ou vieram sem a marca de contato salvo): ficaram como estavam. */
  semConfirmacao: number;
  novos: number;
  renomeados: number;
  removidos: number;
  /** Tirados da agenda ao mesmo tempo além do limite: nada removido até a equipe confirmar. */
  removidosRetidos: number;
  ambiguos: number;
  erros: string[];
}

export interface AgendaWhatsApp {
  contatos: Record<string, NomeContatoWhatsApp>;
  /** Última leitura bem-sucedida da agenda. */
  sincronizadoEm: string;
  ambiguos: number;
  ultimaSincronizacao?: ResumoSincronizacao | undefined;
  /** Remoções retidas na última leitura (muitas de uma vez): aplicadas só com a confirmação da equipe. */
  remocoesRetidas?: { em: string; chaves: string[] } | undefined;
  /** Cópia dos registros que a última sincronização com mudanças alterou, como estavam antes dela. */
  copiaAnterior?: { em: string; contatos: Record<string, NomeContatoWhatsApp> } | undefined;
}

/** Contato como vem no GET /contacts do UltraMsg (campos confirmados na resposta real de 09/11/2026). */
export interface ContatoUltraNome {
  id?: string | undefined; number?: string | undefined; name?: string | undefined; pushname?: string | undefined;
  isMyContact?: boolean | undefined; isGroup?: boolean | undefined; isMe?: boolean | undefined;
}

export const limparNomeContato = (s: string | undefined) => (s ?? '').replace(/\p{Cc}/gu, '').trim().slice(0, 200);

/** Country is retained: a foreign number must never collide with a Brazilian DDD. */
export function chaveNomeContato(s: string) {
  const valor = s.replace(/@.*$/, '');
  const n = s.includes('@') || s.trim().startsWith('+') ? valor.replace(/\D/g, '') : normalizarTelefone(valor);
  return /^\d{12,13}$/.test(n) && n.startsWith('55') ? `55${n.slice(2,4)}${n.slice(-8)}` : /^\d{8,15}$/.test(n) ? n : '';
}

/**
 * Número internacional da conversa. Conversa aberta pelo WhatsApp guarda o número do id do WhatsApp (já com o código
 * do país): nunca acrescentar 55 a ele (um número dos EUA ou da França de 11 dígitos viraria brasileiro). Número
 * digitado pela equipe segue `normalizarTelefone` (10 ou 11 dígitos = Brasil).
 */
export function telefoneInternacional(c: { telefone?: string | undefined; origem?: string | undefined }): string {
  const t = (c.telefone ?? '').trim();
  const d = t.replace(/\D/g, '');
  return c.origem === 'whatsapp' || t.startsWith('+') ? d : normalizarTelefone(t);
}

/** Chave da agenda para uma conversa (a mesma do registro lido do WhatsApp). */
export const chaveContatoConversa = (c: { telefone?: string | undefined; origem?: string | undefined }) => {
  const d = telefoneInternacional(c);
  return d ? chaveNomeContato(`${d}@c.us`) : '';
};

/**
 * O escritório salva os clientes da casa com o código do caso ("RT 031 - Isabel", "AC - 293- Kelly", "Ac 346 Claudia").
 * O código é prova de que a pessoa já é cliente, mesmo quando o telefone não está no cadastro do ProJuris.
 */
export const codigoDeCasoNoNome = (nome: string | undefined) => /^\s*(?:RT|AC)\s*[-–.:]?\s*\d{1,4}\b/i.test(nome ?? '');

/** Nome salvo que vale para a tela: o da agenda, se a última leitura não disse que o contato deixou de estar salvo. */
export const nomeSalvoContato = (contato: NomeContatoWhatsApp | undefined) =>
  contato && contato.salvo !== false ? limparNomeContato(contato.agenda) : '';

/** Rótulo automático gravado como nome do caso quando a conversa nasce pelo WhatsApp ("WhatsApp (11) •••••-0001"). */
const ROTULO_AUTOMATICO = /^whatsapp\s/i;

/**
 * Nome de exibição de um contato: o central, usado na lista, no cabeçalho, na ficha, na busca, nos avisos e nos
 * relatórios. Salvo na agenda do WhatsApp do escritório → o nome salvo; senão → o número no formato do país. Nunca o
 * perfil, o nome dito pelo cliente, o ProJuris ou o nome do caso. Só uma conversa sem número nenhum (aberta pelo
 * e-mail, por exemplo) mostra o nome do caso, porque não é um contato do WhatsApp.
 */
export function nomeExibicaoContato(
  c: { nome?: string | undefined; telefone?: string | undefined; origem?: string | undefined; nomePerfilWhatsApp?: string | undefined },
  contato?: NomeContatoWhatsApp,
): string {
  const salvo = nomeSalvoContato(contato);
  if (salvo) return salvo;
  const digitos = contato?.telefone && /^\d{8,15}$/.test(contato.telefone) ? contato.telefone : telefoneInternacional(c);
  if (/^\d{8,15}$/.test(digitos)) return formatarTelefoneExibicao(digitos);
  const nomeCaso = limparNomeContato(c.nome);
  const perfil = limparNomeContato(c.nomePerfilWhatsApp);
  if (nomeCaso && nomeCaso !== perfil && !ROTULO_AUTOMATICO.test(nomeCaso)) return nomeCaso;
  return limparNomeContato(c.telefone) || 'Contato sem número';
}

/** Resolvedor do nome de exibição com a agenda lida uma vez (telas e funções do servidor que listam conversas). */
export const exibidorDaAgenda = (agenda: AgendaWhatsApp | null | undefined) =>
  (c: Parameters<typeof nomeExibicaoContato>[0]) => nomeExibicaoContato(c, agenda?.contatos[chaveContatoConversa(c)]);

/**
 * Nome para textos internos que não têm a agenda à mão (título da consulta na agenda, relatório diário, lista de
 * consultas): nome registrado no atendimento → nome do caso que não veio do perfil → número no formato do país.
 */
export const nomeInternoSemAgenda = (c: Parameters<typeof nomeExibicaoContato>[0] & { agenteAna?: { dados?: { nome?: string | undefined } | undefined } | undefined }) =>
  nomeRegistrado(c) || nomeDoCaso(c) || nomeExibicaoContato(c);

/** O nome de exibição é o número (contato não salvo)? A tela usa para o avatar genérico. */
export const exibicaoEhNumero = (nome: string) => /^\+\d/.test(nome);

/** Registro lido do WhatsApp para um número. `salvo` ausente: a resposta não trouxe a marca de contato salvo. */
export interface ContatoLido { telefone: string; chatId: string; salvo?: boolean | undefined; agenda?: string | undefined; perfil?: string | undefined }

/**
 * Indexa a lista do UltraMsg pelo número. Ids aceitos: "…@c.us" e "…@s.whatsapp.net"; "…@lid" só quando `number`
 * traz o telefone. Grupos, transmissões, canais e a própria conta ficam de fora.
 * - `isMyContact: true` com `name` → salvo com esse nome; `isMyContact: false` → não salvo (o `name` não é usado);
 *   sem `isMyContact` → sem confirmação.
 * - Mesmo número em mais de um registro: salvo vale sobre não salvo; dois nomes salvos diferentes são ambíguos e
 *   nenhum é escolhido.
 */
export function indexarNomesContatos(lista: ContatoUltraNome[]) {
  const contatos: Record<string, ContatoLido> = {};
  const ambiguos = new Set<string>();
  for (const c of lista) {
    const id = typeof c.id === 'string' ? c.id.trim() : '';
    if (c.isGroup || c.isMe || !id) continue;
    let chave = '', telefone = '';
    if (/@(?:c\.us|s\.whatsapp\.net)$/.test(id)) {
      telefone = id.replace(/@.*$/, '').replace(/\D/g, '');
      chave = chaveNomeContato(`${telefone}@c.us`);
      // `number` divergente do id: registro inconsistente, não usado.
      if (c.number && chaveNomeContato(`${String(c.number).replace(/\D/g, '')}@c.us`) !== chave) continue;
    } else if (/@lid$/.test(id) && c.number) {
      telefone = String(c.number).replace(/\D/g, '');
      chave = chaveNomeContato(`${telefone}@c.us`);
    }
    if (!chave || ambiguos.has(chave)) continue;
    const nome = limparNomeContato(c.name);
    const salvo = c.isMyContact === true ? true : c.isMyContact === false ? false : undefined;
    const lido: ContatoLido = { telefone, chatId: id, salvo, ...(salvo && nome ? { agenda: nome } : {}) };
    const perfil = limparNomeContato(c.pushname);
    if (perfil) lido.perfil = perfil;
    const anterior = contatos[chave];
    if (!anterior) { contatos[chave] = lido; continue; }
    if (anterior.salvo && lido.salvo && anterior.agenda && lido.agenda && anterior.agenda !== lido.agenda) { delete contatos[chave]; ambiguos.add(chave); continue; }
    const melhor = lido.salvo && !anterior.salvo ? lido : anterior.salvo && !lido.salvo ? anterior : (lido.agenda && !anterior.agenda ? lido : anterior);
    contatos[chave] = { ...melhor, ...(melhor.perfil || anterior.perfil || lido.perfil ? { perfil: melhor.perfil || lido.perfil || anterior.perfil } : {}) };
  }
  return { contatos, ambiguos };
}

/** Mais de 5 contatos e mais de 20% dos salvos saindo da agenda de uma vez: a leitura retém e a equipe confirma. */
export const LIMITE_REMOCOES = { minimo: 5, fracao: 0.2 } as const;

const MAX_MUDANCAS = 5;
const comMudanca = (anterior: NomeContatoWhatsApp | undefined, m: MudancaNomeContato) => [...(anterior?.mudancas ?? []), m].slice(-MAX_MUDANCAS);

/**
 * Aplica uma leitura bem-sucedida aos números das conversas (`chaves`). Só muda o registro desses números; os outros
 * ficam como estavam. Devolve a agenda nova, o resumo e a cópia dos registros alterados (como estavam antes).
 * - salvo com nome → nome salvo (renomeação substitui, com registro em `mudancas`);
 * - não salvo (confirmado) → tira o nome salvo e mostra o número, salvo se forem muitas remoções de uma vez
 *   (`LIMITE_REMOCOES`): aí nada é removido e as chaves ficam em `remocoesRetidas` até `confirmarRemocoes`;
 * - não veio na lista, veio sem a marca de salvo ou ambíguo → fica como estava.
 */
export function aplicarSincronizacao(
  anterior: AgendaWhatsApp | undefined,
  lidos: Record<string, ContatoLido>,
  ambiguos: Set<string>,
  chaves: Iterable<string>,
  em: string,
  opcoes: { origem: 'manual' | 'automatica'; confirmarRemocoes?: boolean; telefones?: Record<string, string> } = { origem: 'automatica' },
): { agenda: AgendaWhatsApp; resumo: ResumoSincronizacao; alterados: Record<string, NomeContatoWhatsApp> } {
  const contatos: Record<string, NomeContatoWhatsApp> = { ...anterior?.contatos };
  const alterados: Record<string, NomeContatoWhatsApp> = {};
  const resumo: ResumoSincronizacao = { em, origem: opcoes.origem, status: 'ok', sincronizados: 0, salvos: 0, naoSalvos: 0, semConfirmacao: 0, novos: 0, renomeados: 0, removidos: 0, removidosRetidos: 0, ambiguos: 0, erros: [] };
  const remocoes: string[] = [];
  const unicas = [...new Set([...chaves].filter(Boolean))];
  for (const chave of unicas) {
    const antes = contatos[chave];
    const lido = lidos[chave];
    if (ambiguos.has(chave)) resumo.ambiguos++;
    if (!lido || ambiguos.has(chave)) {
      // Sem confirmação: o registro continua; número novo ganha um registro vazio (mostra o número).
      if (!antes) contatos[chave] = { telefone: opcoes.telefones?.[chave] ?? '' };
      if (!ambiguos.has(chave)) resumo.semConfirmacao++;
      continue;
    }
    resumo.sincronizados++;
    const base: NomeContatoWhatsApp = { ...antes, telefone: lido.telefone || antes?.telefone || '', chatId: lido.chatId, conferidoEm: em, ...(lido.perfil ? { perfil: lido.perfil } : {}) };
    const nomeAntes = nomeSalvoContato(antes);
    if (lido.salvo === true && lido.agenda) {
      if (nomeAntes !== lido.agenda) {
        alterados[chave] = antes ?? { telefone: base.telefone };
        if (nomeAntes) resumo.renomeados++; else resumo.novos++;
        base.mudancas = comMudanca(antes, { em, ...(nomeAntes ? { de: nomeAntes } : {}), para: lido.agenda });
      }
      contatos[chave] = { ...base, agenda: lido.agenda, salvo: true };
    } else if (lido.salvo === false) {
      if (nomeAntes) { remocoes.push(chave); contatos[chave] = base; continue; }
      contatos[chave] = { ...base, salvo: false, agenda: undefined };
    } else if (lido.salvo === true) {
      // Salvo sem nome na resposta: sem nome para mostrar além do número, mas um nome conhecido não é apagado.
      contatos[chave] = nomeAntes ? base : { ...base, salvo: true, agenda: undefined };
      if (nomeAntes) resumo.semConfirmacao++;
    } else {
      contatos[chave] = base;
      resumo.semConfirmacao++;
    }
  }
  const salvosAntes = unicas.filter(k => nomeSalvoContato(anterior?.contatos[k])).length;
  const emMassa = remocoes.length > LIMITE_REMOCOES.minimo && remocoes.length > salvosAntes * LIMITE_REMOCOES.fracao;
  if (emMassa && !opcoes.confirmarRemocoes) {
    resumo.removidosRetidos = remocoes.length;
  } else {
    for (const chave of remocoes) {
      const antes = contatos[chave]!;
      alterados[chave] = anterior?.contatos[chave] ?? antes;
      contatos[chave] = { ...antes, salvo: false, agenda: undefined, mudancas: comMudanca(antes, { em, de: nomeSalvoContato(anterior?.contatos[chave]) }) };
      resumo.removidos++;
    }
  }
  for (const chave of unicas) {
    if (nomeSalvoContato(contatos[chave])) resumo.salvos++;
    else if (contatos[chave]?.salvo === false) resumo.naoSalvos++;
  }
  // Números sem confirmação e ambíguos são informação (ficaram como estavam); só a remoção retida pede a equipe.
  if (resumo.removidosRetidos) {
    resumo.status = 'parcial';
    resumo.motivo = `${resumo.removidosRetidos} contatos deixaram de aparecer como salvos de uma vez; nada foi removido até a confirmação da equipe.`;
  }
  const mudou = Object.keys(alterados).length > 0;
  const agenda: AgendaWhatsApp = {
    ...anterior,
    contatos,
    sincronizadoEm: em,
    ambiguos: resumo.ambiguos,
    ultimaSincronizacao: resumo,
    remocoesRetidas: resumo.removidosRetidos ? { em, chaves: remocoes } : undefined,
    copiaAnterior: mudou ? { em, contatos: alterados } : anterior?.copiaAnterior,
  };
  return { agenda, resumo, alterados };
}

/** Falha de leitura: os nomes ficam como estavam; só o resumo registra o erro. */
export function registrarFalhaSincronizacao(anterior: AgendaWhatsApp | undefined, em: string, origem: 'manual' | 'automatica', motivo: string): AgendaWhatsApp {
  const resumo: ResumoSincronizacao = { em, origem, status: 'erro', motivo, sincronizados: 0, salvos: 0, naoSalvos: 0, semConfirmacao: 0, novos: 0, renomeados: 0, removidos: 0, removidosRetidos: 0, ambiguos: 0, erros: [motivo] };
  return { ...anterior, contatos: { ...anterior?.contatos }, sincronizadoEm: anterior?.sincronizadoEm ?? '', ambiguos: anterior?.ambiguos ?? 0, ultimaSincronizacao: resumo };
}

/** Only an HTTPS URL returned by UltraMsg for this exact chat id is a real photo; anything else means no photo. */
export function fotoContatoValida(resposta: unknown) {
  const u = resposta && typeof resposta === 'object' ? (resposta as { success?: unknown }).success : undefined;
  return typeof u === 'string' && /^https:\/\/[^\s"']+$/.test(u) && u.length < 2000 ? u : '';
}
