// Triagem obrigatória antes de qualquer fluxo da Anne (10/12/2026, registro em docs/ANNE_TRIAGEM_ROBOS_2026-12-10.md).
//
// Caso real: "Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã!" recebeu "Esse
// horário não está disponível." e uma lista de horários. Causas: o filtro comercial não conhecia notificações de
// entrega, pagamento, rastreio ou código; ele rodava depois da camada operacional (reagendamento lia qualquer texto como
// escolha de horário); a resposta anterior da Anne fazia o robô passar por "contato conhecido"; e qualquer horário no
// texto virava "horário pedido" (`pedidoHorarioEspecifico`), mesmo sem intenção de agendar.
//
// Aqui fica a decisão pura (servidor e simulador): atender, ignorar em silêncio ou deixar sem resposta para a equipe
// conferir. Quem chama (`processarAna`) roda esta função antes da camada operacional, da consulta processual, da agenda
// e do modelo; com `ignorar` ou `equipe` nada é enviado, nenhuma agenda ou ProJuris é lida e nenhum fluxo começa.
import type { Conversa, Mensagem } from '../mock-data';
import { registrarAviso } from './avisos-equipe';
import { leituraMensagemAna, pedidoConsultaAna } from './ana-demanda';
import { pedidoHumano } from './ana-scheduling';
import { pedidoNoticiaProcesso } from './consulta-processo';
import { pedidoAndamentoForte } from './consulta-processual/intencao';
import { classificarMensagemComercial, contextoFiltroComercial, ROTULO_CLASSE, type ClasseAutomatica } from './filtro-comercial';
import { pedidoAdvogadaAna } from './oferta-horarios';
import { origemMensagem } from './secretaria/origem';
import { instanteMensagem } from './turno-cliente';
import { chaveMensagem } from './rastreio';

export type AcaoTriagem = 'atender' | 'ignorar' | 'equipe';
export type ClassificacaoTriagem = ClasseAutomatica | 'ambigua' | 'atendimento';
/** Quem decidiu: o texto, os metadados do WhatsApp, o ciclo entre robôs, o disjuntor já aberto ou o modelo. */
export type OrigemTriagem = 'texto' | 'metadados' | 'ciclo' | 'disjuntor' | 'modelo' | 'sem_finalidade';
/** Leitura da mensagem que segue para a Anne (só para o registro; os fluxos continuam decidindo como antes). */
export type IntencaoTriagem = 'agendamento' | 'alteracao_consulta' | 'consulta_processual' | 'documento' | 'atendimento_juridico' | 'contato' | 'continuacao' | 'outro';

/**
 * Decisão de silêncio, no formato pedido em 10/12/2026 (`acao`, `responder`, `classificacao`, `motivo`,
 * `permiteFerramentas`, `resposta: null`). `ignorar` e `equipe` nunca têm resposta ao remetente.
 */
export interface DecisaoTriagem {
  acao: AcaoTriagem;
  responder: boolean;
  classificacao: ClassificacaoTriagem;
  motivo: string;
  permiteFerramentas: boolean;
  resposta: null;
  origem: OrigemTriagem;
  /** Nomes dos sinais automáticos encontrados (sem trecho da mensagem). */
  sinais: string[];
  sinaisCliente: string[];
  pontos: number;
  intencao?: IntencaoTriagem | undefined;
  /** Atendimento com conteúdo automático citado (prova encaminhada): horários desse texto não são pedido de horário. */
  conteudoAutomatico: boolean;
  /** Ciclo entre robôs detectado agora: o disjuntor abre com este motivo. */
  abrirCiclo?: string | undefined;
  /** Disjuntor aberto e a pessoa voltou com pedido claro: a Anne volta a responder. */
  liberarCiclo?: boolean | undefined;
}

export interface LimitesCicloRobo {
  ativo: boolean;
  /** Resposta do contato até este número de segundos depois de uma mensagem da Anne conta como imediata. */
  segundosResposta: number;
  /** Respostas imediatas (em 30 min) que abrem o disjuntor. */
  respostasRapidas: number;
  /** Mesma mensagem já recebida este número de vezes (em 60 min), apesar das respostas da Anne. */
  repeticoes: number;
  /** Respostas da Anne em 10 min que, com 2 respostas imediatas, abrem o disjuntor. */
  respostas10min: number;
  /** Duração do disjuntor. */
  horas: number;
}

export const LIMITES_CICLO_PADRAO: LimitesCicloRobo = { ativo: true, segundosResposta: 5, respostasRapidas: 4, repeticoes: 2, respostas10min: 5, horas: 24 };

/** Limites configuráveis (segredos do servidor `ANNE_CICLO_*`); valor inválido fica no padrão. */
export function limitesCicloRobo(env: Record<string, string | undefined>): LimitesCicloRobo {
  const n = (nome: string, padrao: number, min: number, max: number) => {
    const v = Number(env[nome]);
    return Number.isFinite(v) && v >= min && v <= max ? v : padrao;
  };
  return {
    ativo: !['1', 'true'].includes((env['ANNE_CICLO_DESLIGADO'] ?? '').trim().toLowerCase()),
    segundosResposta: n('ANNE_CICLO_SEGUNDOS', LIMITES_CICLO_PADRAO.segundosResposta, 1, 60),
    respostasRapidas: n('ANNE_CICLO_RAPIDAS', LIMITES_CICLO_PADRAO.respostasRapidas, 2, 50),
    repeticoes: n('ANNE_CICLO_REPETIDAS', LIMITES_CICLO_PADRAO.repeticoes, 1, 50),
    respostas10min: n('ANNE_CICLO_RESPOSTAS_10MIN', LIMITES_CICLO_PADRAO.respostas10min, 2, 50),
    horas: n('ANNE_CICLO_HORAS', LIMITES_CICLO_PADRAO.horas, 1, 24 * 7),
  };
}

export interface EntradaTriagem {
  conversa: Conversa;
  /** Mensagem que a Anne processaria (a mais nova do turno). */
  mensagemId: string;
  canal: string;
  /** Texto do turno do cliente (`turnoDoCliente`). */
  texto: string;
  /** Mensagens do turno (metadados: encaminhada, tipo original do WhatsApp, arquivo). */
  mensagens: Mensagem[];
  agora?: Date | undefined;
  limites?: Partial<LimitesCicloRobo> | undefined;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Tipos do WhatsApp que só empresas mandam (botões, listas, modelos aprovados, catálogo, enquete). */
export const TIPOS_DE_EMPRESA = new Set(['buttons', 'list', 'template', 'interactive', 'hsm', 'order', 'product', 'poll_creation', 'native_flow']);
/** Eventos do próprio WhatsApp, sem conteúdo de pessoa (mensagem apagada, aviso de criptografia, protocolo). */
const EVENTOS_WHATSAPP = new Set(['revoked', 'e2e_notification', 'notification_template', 'notification', 'protocol', 'ciphertext', 'gp2']);

/** Pedido claro de atendimento escrito por pessoa: consulta, advogada, equipe, processo ou relato jurídico. */
export function pedidoClaroDeAtendimento(texto: string): boolean {
  if (!texto.trim()) return false;
  return pedidoConsultaAna(texto) || leituraMensagemAna(texto) === 'nova_demanda' || pedidoHumano(texto) || pedidoAdvogadaAna(texto)
    || pedidoNoticiaProcesso(texto) || pedidoAndamentoForte(texto);
}

const PRIMEIRA_PESSOA = /\b(?:eu|meu|minha|meus|minhas|me|comigo|preciso|precisava|quero|queria|gostaria|tenho|estou|estava|fui|posso|consigo|sou)\b/;
const ESCRITORIO = /\b(?:dra|doutora|doutor|carolina|advogad\w*|escritorio|voces|vcs|consulta|anne|ana)\b/;
const CUMPRIMENTO = /^(?:ola|oi+|opa|bom dia|boa tarde|boa noite|tudo bem|e ai)\b/;
const GANCHO_DE_AVISO = /\b\d{1,2}\s?(?:h\d{0,2}|:\d{2})\b|\b(?:hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b|\b\d{1,2}\/\d{1,2}\b|r\$|https?:|www\./;

/**
 * Aviso de terceiro sem nenhum traço de pessoa falando com o escritório: tem horário, data, valor ou link, e nenhum
 * cumprimento, pergunta, primeira pessoa, menção ao escritório, pedido ou assunto jurídico. Ex.: "O evento começa às
 * 15h.", "Nossa loja abre às 9h.". Só vale para contato novo, no lugar da mensagem institucional com horários.
 */
export function semFinalidadeAparente(texto: string): boolean {
  const t = fold(texto);
  if (!t || !GANCHO_DE_AVISO.test(t)) return false;
  if (CUMPRIMENTO.test(t) || texto.includes('?') || PRIMEIRA_PESSOA.test(t) || ESCRITORIO.test(t)) return false;
  return !pedidoClaroDeAtendimento(texto) && leituraMensagemAna(texto) === 'conteudo';
}

/** Leitura da mensagem que segue (registro). */
function intencaoDoTurno(c: Conversa, canal: string, texto: string, mensagens: Mensagem[]): IntencaoTriagem {
  const t = fold(texto);
  if (mensagens.some(m => m.arquivo && m.tipo !== 'audio')) return 'documento';
  if (pedidoNoticiaProcesso(texto) || pedidoAndamentoForte(texto)) return 'consulta_processual';
  if (/\b(?:remarc|reagend|cancel|desmarc)\w*/.test(t)) return 'alteracao_consulta';
  if (pedidoConsultaAna(texto)) return 'agendamento';
  const leitura = leituraMensagemAna(texto);
  if (leitura === 'nova_demanda') return 'atendimento_juridico';
  if (leitura === 'saudacao' || leitura === 'indefinida') return 'contato';
  return c.mensagens.some(m => m.de === 'escritorio' && (!m.canal || m.canal === canal)) ? 'continuacao' : 'outro';
}

function disjuntorAberto(c: Conversa, agora: Date) {
  const d = c.agenteAna?.cicloRobo;
  return d && Date.parse(d.ate) > agora.getTime() ? d : undefined;
}

const normalRepeticao = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Conversa entre robôs: o contato responde como máquina às mensagens da Anne. Três sinais, cada um suficiente:
 * respostas imediatas repetidas, a mesma mensagem de novo apesar das respostas, ou muitas respostas da Anne em 10 min
 * com respostas imediatas. Só lê o que está gravado na conversa (sem leitura extra).
 */
export function detectarCicloRobo(c: Conversa, canal: string, texto: string, turnoIds: string[], agora: Date, limites: LimitesCicloRobo): { motivo: string } | undefined {
  if (!limites.ativo) return undefined;
  const tAgora = agora.getTime();
  const linha = c.mensagens
    .filter(m => (!m.canal || m.canal === canal) && m.de !== 'sistema' && !m.apagadaParaTodos)
    .map(m => ({ m, t: instanteMensagem(m) }))
    .filter(x => Number.isFinite(x.t) && tAgora - x.t <= 60 * 60000 && x.t <= tAgora + 60000)
    .sort((a, b) => a.t - b.t);
  const daAnne = (m: Mensagem) => m.de === 'escritorio' && (origemMensagem(m) === 'anne' || origemMensagem(m) === 'automacao');
  let rapidas = 0;
  linha.forEach((x, i) => {
    if (!daAnne(x.m) || tAgora - x.t > 30 * 60000) return;
    const proxima = linha[i + 1];
    if (proxima && proxima.m.de === 'cliente' && proxima.m.tipo !== 'audio' && proxima.t >= x.t && proxima.t - x.t <= limites.segundosResposta * 1000) rapidas++;
  });
  if (rapidas >= limites.respostasRapidas) return { motivo: `${rapidas} respostas em até ${limites.segundosResposta} s depois das mensagens da Anne` };
  const atual = normalRepeticao(texto);
  if (atual.length >= 12) {
    const iguais = linha.filter(x => x.m.de === 'cliente' && !turnoIds.includes(x.m.id) && normalRepeticao(x.m.texto ?? '') === atual);
    const primeira = iguais[0]?.t;
    if (iguais.length >= limites.repeticoes && primeira !== undefined && linha.some(x => daAnne(x.m) && x.t > primeira)) {
      return { motivo: `mesma mensagem recebida ${iguais.length + 1} vezes apesar das respostas da Anne` };
    }
  }
  const respostas10 = linha.filter(x => daAnne(x.m) && tAgora - x.t <= 10 * 60000).length;
  if (respostas10 >= limites.respostas10min && rapidas >= 2) return { motivo: `${respostas10} respostas da Anne em 10 min, com respostas imediatas do contato` };
  return undefined;
}

/** Pontos a partir dos quais o texto do turno traz conteúdo automático (o mesmo corte de "comercial" do filtro). */
const PONTOS_CONTEUDO_AUTOMATICO = 5;

/** Fala de pessoa: primeira pessoa, pergunta ou menção ao escritório, sem nenhum sinal automático. */
function falaDePessoa(texto: string): boolean {
  const t = fold(texto);
  if (!t || !(texto.includes('?') || PRIMEIRA_PESSOA.test(t) || ESCRITORIO.test(t))) return false;
  return classificarMensagemComercial(texto, { contatoConhecido: false }).pontos === 0;
}

const decisao = (acao: AcaoTriagem, classificacao: ClassificacaoTriagem, origem: OrigemTriagem, motivo: string, extra: Partial<DecisaoTriagem> = {}): DecisaoTriagem => ({
  acao, responder: acao === 'atender', classificacao, motivo, permiteFerramentas: acao === 'atender', resposta: null, origem,
  sinais: [], sinaisCliente: [], pontos: 0, conteudoAutomatico: false, ...extra,
});

/**
 * Triagem do turno do cliente. Ordem: disjuntor de ciclo já aberto → evento do WhatsApp → mensagem interativa de
 * empresa → texto (notificação, robô, propaganda, oferta, golpe) → ciclo entre robôs → aviso sem finalidade (contato
 * novo) → atender. Quem encaminha conteúdo automático é uma pessoa: nunca é descartado em silêncio (vai à equipe).
 */
export function triarMensagem(e: EntradaTriagem): DecisaoTriagem {
  const agora = e.agora ?? new Date();
  const limites = { ...LIMITES_CICLO_PADRAO, ...e.limites };
  const c = e.conversa;
  const turnoIds = e.mensagens.map(m => m.id);
  const contexto = contextoFiltroComercial(c, e.mensagemId, turnoIds);
  const cls = classificarMensagemComercial(e.texto, contexto);
  const base = { sinais: cls.sinaisComerciais, sinaisCliente: cls.sinaisCliente, pontos: cls.pontos };
  const encaminhada = e.mensagens.some(m => m.encaminhada === true);
  const tipos = e.mensagens.map(m => (m.tipoWhatsApp ?? '').toLowerCase()).filter(Boolean);
  const legitimo = cls.sinaisCliente.length > 0 || pedidoClaroDeAtendimento(e.texto);
  const aberto = disjuntorAberto(c, agora);

  // 1. Disjuntor aberto: só um pedido claro, sem sinal automático, volta a ser atendido.
  if (aberto) {
    if (legitimo && cls.resultado === 'atender' && !tipos.some(t => TIPOS_DE_EMPRESA.has(t)))
      return decisao('atender', 'atendimento', 'disjuntor', 'Pedido claro de atendimento depois de mensagens automáticas: a Anne volta a responder.', { ...base, liberarCiclo: true, intencao: intencaoDoTurno(c, e.canal, e.texto, e.mensagens), conteudoAutomatico: cls.pontos >= PONTOS_CONTEUDO_AUTOMATICO });
    return decisao('ignorar', 'outro_robo', 'disjuntor', `Conversa com outro robô desde ${aberto.desde}: sem resposta automática até um pedido claro de atendimento.`, base);
  }
  // 2. Evento do próprio WhatsApp (mensagem apagada, aviso de criptografia): nada a responder.
  if (tipos.length && tipos.length === e.mensagens.length && tipos.every(t => EVENTOS_WHATSAPP.has(t)))
    return decisao('ignorar', 'notificacao_automatica', 'metadados', 'Evento do WhatsApp sem mensagem de pessoa.', base);
  // 3. Botões, lista ou modelo aprovado: só empresa manda. Sem pedido próprio, não é atendimento.
  if (tipos.some(t => TIPOS_DE_EMPRESA.has(t)) && !legitimo) {
    const motivo = 'Mensagem interativa de empresa (botões, lista ou modelo do WhatsApp Business).';
    return contexto.contatoConhecido || encaminhada
      ? decisao('equipe', 'outro_robo', 'metadados', motivo, { ...base, sinais: [...base.sinais, 'mensagem interativa de empresa'] })
      : decisao('ignorar', 'outro_robo', 'metadados', motivo, { ...base, sinais: [...base.sinais, 'mensagem interativa de empresa'] });
  }
  // 4. Texto.
  if (cls.resultado === 'comercial') {
    const classe = cls.classe ?? 'propaganda';
    const motivo = `${ROTULO_CLASSE[classe]} (${cls.sinaisComerciais.slice(0, 2).join(', ')}).`;
    // Encaminhada, ou com fala de pessoa em outra mensagem do mesmo turno: quem mandou é uma pessoa (prova, dúvida); a
    // equipe vê, sem a Anne responder ao conteúdo de outro.
    if (encaminhada) return decisao('equipe', classe, 'texto', `${motivo} Mensagem encaminhada por uma pessoa.`, base);
    if (e.mensagens.length > 1 && e.mensagens.some(m => falaDePessoa(m.texto ?? ''))) return decisao('equipe', classe, 'texto', `${motivo} No mesmo turno há fala de pessoa.`, base);
    return decisao('ignorar', classe, 'texto', motivo, base);
  }
  if (cls.resultado === 'duvida') {
    const classe = cls.classe ?? 'ambigua';
    return decisao('equipe', classe, 'texto', `Parece ${ROTULO_CLASSE[classe].toLowerCase()} (${cls.sinaisComerciais.slice(0, 2).join(', ')}); a equipe confere.`, base);
  }
  // 5. Ciclo entre robôs (só sem pedido claro: pessoa com pedido nunca é cortada por velocidade).
  if (!legitimo) {
    const ciclo = detectarCicloRobo(c, e.canal, e.texto, turnoIds, agora, limites);
    if (ciclo) return decisao('ignorar', 'outro_robo', 'ciclo', `Possível conversa entre robôs: ${ciclo.motivo}.`, { ...base, abrirCiclo: ciclo.motivo });
  }
  // 6. Contato novo com aviso de terceiro (horário, data, valor ou link sem nenhum traço de pessoa): sem a mensagem
  // institucional com horários; a equipe confere.
  const soArquivo = e.mensagens.some(m => m.arquivo && m.tipo !== 'audio');
  if (!contexto.contatoConhecido && !soArquivo && semFinalidadeAparente(e.texto))
    return decisao('equipe', 'ambigua', 'sem_finalidade', 'Aviso sem pedido de atendimento (horário, data, valor ou link, sem cumprimento nem pergunta); a equipe confere.', base);
  return decisao('atender', 'atendimento', 'texto', legitimo ? 'Pedido de atendimento.' : 'Mensagem de pessoa; segue o fluxo da Anne.', {
    ...base, intencao: intencaoDoTurno(c, e.canal, e.texto, e.mensagens), conteudoAutomatico: cls.pontos >= PONTOS_CONTEUDO_AUTOMATICO,
  });
}

/**
 * O modelo leu a mensagem como automática, propaganda ou spam (`classificacao_mensagem`). Contato desconhecido sem
 * pedido próprio: ignorada. Contato conhecido ou com pedido próprio: nada sai, e a equipe confere (o modelo pode errar).
 */
export function decisaoSilencioModelo(triagem: DecisaoTriagem | undefined, categoria: ClasseAutomatica, contatoConhecido: boolean): DecisaoTriagem {
  const base = { sinais: triagem?.sinais ?? [], sinaisCliente: triagem?.sinaisCliente ?? [], pontos: triagem?.pontos ?? 0 };
  const rotulo = ROTULO_CLASSE[categoria];
  if (contatoConhecido || base.sinaisCliente.length) return decisao('equipe', categoria, 'modelo', `O modelo leu como ${rotulo.toLowerCase()}; contato conhecido ou com pedido próprio: a equipe confere.`, base);
  return decisao('ignorar', categoria, 'modelo', `O modelo leu como ${rotulo.toLowerCase()}.`, base);
}

/** Aviso interno de triagem (sem conteúdo da mensagem). */
export function textoAvisoTriagem(d: DecisaoTriagem): string {
  const rotulo = d.classificacao === 'atendimento' ? 'Mensagem' : ROTULO_CLASSE[d.classificacao];
  return `${rotulo}: a Anne não respondeu. Conferir se é cliente.${d.sinais.length ? ` Sinais: ${d.sinais.slice(0, 2).join(', ')}.` : ''}`;
}

export const PREFIXO_AVISO_CICLO = 'ciclo-robo:';

/**
 * Grava a decisão de silêncio: marca as mensagens do turno (fora da fila de respostas quando ignoradas), encerra a
 * execução da Anne para elas (a recuperação do monitor e o webhook repetido não voltam a processar), abre o disjuntor
 * quando houve ciclo e, só quando a equipe precisa conferir, registra um aviso interno sem prioridade.
 */
export function registrarTriagem(c: Conversa, mensagemId: string, turnoIds: string[], d: DecisaoTriagem, agora = new Date(), horasCiclo = LIMITES_CICLO_PADRAO.horas): Conversa {
  if (d.acao === 'atender') return c;
  const em = agora.toISOString();
  const marca: NonNullable<Mensagem['filtroComercial']> = {
    resultado: d.acao === 'ignorar' ? 'comercial' : 'duvida', motivos: d.sinais.slice(0, 4), em,
    ...(d.classificacao !== 'atendimento' ? { categoria: d.classificacao } : {}), origem: d.origem,
  };
  const ids = new Set([mensagemId, ...turnoIds]);
  let x: Conversa = {
    ...c,
    mensagens: c.mensagens.map(m => {
      if (!ids.has(m.id) || m.de !== 'cliente') return m;
      if (m.id === mensagemId) return { ...m, filtroComercial: m.filtroComercial ?? marca, iaProcessada: true, ...(m.iaExecucao ? { iaExecucao: { ...m.iaExecucao, estado: 'concluida' as const } } : {}) };
      // Outra mensagem do turno: marcada junto; a execução em andamento de outra chamada não é mexida.
      return { ...m, filtroComercial: m.filtroComercial ?? marca, ...(!m.iaExecucao && !m.iaProcessada ? { iaProcessada: true, agrupadaCom: mensagemId } : {}) };
    }),
  };
  if (d.abrirCiclo && !disjuntorAberto(x, agora)) {
    const ate = new Date(agora.getTime() + horasCiclo * 3600000).toISOString();
    x = { ...x, agenteAna: { ...x.agenteAna, cicloRobo: { desde: em, ate, motivo: d.abrirCiclo, mensagemId } } as NonNullable<Conversa['agenteAna']> };
    x = registrarAviso(x, {
      id: `${PREFIXO_AVISO_CICLO}${em}`, tipo: 'triagem', criadoEm: em,
      texto: `Possível conversa entre robôs (${d.abrirCiclo}): a Anne parou de responder sozinha nesta conversa. Ela volta quando a pessoa escrever um pedido claro de atendimento.`,
    });
  }
  if (d.acao === 'equipe') x = registrarAviso(x, { id: `filtro-comercial:${mensagemId}`, tipo: 'triagem', criadoEm: em, texto: textoAvisoTriagem(d) }, false);
  return x;
}

/** Pessoa voltou com pedido claro: fecha o disjuntor e resolve o aviso do ciclo. */
export function liberarCicloRobo(c: Conversa, agora = new Date()): Conversa {
  const d = c.agenteAna?.cicloRobo;
  if (!d) return c;
  const em = agora.toISOString();
  return {
    ...c,
    agenteAna: { ...c.agenteAna, cicloRobo: undefined } as NonNullable<Conversa['agenteAna']>,
    avisosEquipe: (c.avisosEquipe ?? []).map(a => a.id === `${PREFIXO_AVISO_CICLO}${d.desde}` && !a.resolvidoEm ? { ...a, resolvidoEm: em } : a),
    timeline: [...(c.timeline ?? []), { data: em, evento: 'Anne voltou a responder: pedido claro de atendimento depois de mensagens automáticas.' }],
  };
}

/** Campos do registro estruturado (sem texto, nome nem número: só o id da mensagem no provedor). */
export function registroTriagem(conversaId: string, mensagemId: string, d: DecisaoTriagem) {
  return {
    evento: 'anne_triagem', conversa: conversaId, mensagem: chaveMensagem(mensagemId), acao: d.acao, classificacao: d.classificacao,
    origem: d.origem, ...(d.intencao ? { intencao: d.intencao } : {}), sinais: d.sinais.slice(0, 3), pontos: d.pontos,
    ...(d.abrirCiclo ? { ciclo: 'aberto' } : d.liberarCiclo ? { ciclo: 'liberado' } : {}),
  };
}

// ---------- Horário citado não é pedido de horário ----------

const AVISO_DE_TERCEIRO = /\b(?:entreg\w*|vence|vencera|vencimento|abre|abrimos|fecha|fechamos|funciona\w*|comeca|comecara|inicia|iniciara|termina|terminara|acaba|encerra\w*|previst[oa]|previsao|embarque|voo|evento|promocao|oferta|reserva|pedido|chega|chegara|chegarao|saiu|postad\w*|rastre\w*|frete|loja|show|jogo|culto|missa|festa|sessao)\b/;
const PROPOSTA = /\b(?:pode\s+ser|podemos|posso\s+(?:ir|ser|as|a|na|no|nesse|hoje|amanha)|poderia|consigo\s+(?:ir|as|a|na|no|nesse|hoje|amanha)|conseguiria|da\s+(?:pra|para)|daria|tem\s+(?:horario|vaga|disponibilidade|algum)|teria|seria\s+possivel|prefiro|preferia|marcar|agendar|remarcar|reagendar|fica\s+bom|ficaria|melhor\s+(?:pra|para)\s+mim|estou\s+livre|estarei\s+livre|tenho\s+disponibilidade|(?:esta|estaria|ta|fica|horario)\s+(?:disponivel|livre)|encaixe|(?:um|algum|outro|esse|nesse|este|neste)\s+horario|(?:uma|minha|a|na)\s+consulta)\b/;

/**
 * Um horário no texto só vale como pedido de horário quando há intenção de agendar: proposta ou pergunta do contato
 * ("Pode ser amanhã às 9h?"), mensagem curta só com o horário ("Amanhã às 9h"), ou agendamento em andamento (opções
 * abertas, escolha aguardando o nome, remarcação). Aviso de terceiro com horário ("será entregue entre 7h e 8h", "o
 * evento começa às 15h", "a loja abre às 9h") nunca é, mesmo com agendamento em andamento.
 */
export function pedidoDeHorarioValido(texto: string, o: { contextoAgenda: boolean }): boolean {
  const t = fold(texto);
  if (!t) return false;
  // Primeira pessoa só conta sem aviso de terceiro: "Meu pedido será entregue entre 7h e 8h" é relato, não pedido.
  const aviso = AVISO_DE_TERCEIRO.test(t);
  const proposta = PROPOSTA.test(t) || !aviso && PRIMEIRA_PESSOA.test(t);
  if (aviso && !proposta) return false;
  if (proposta || o.contextoAgenda) return true;
  return t.replace(/[^a-z0-9:/ ]+/g, ' ').trim().split(/\s+/).filter(Boolean).length <= 6;
}
