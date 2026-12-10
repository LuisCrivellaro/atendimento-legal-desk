/**
 * Nome informado pelo cliente e etiqueta "Atendimento inicial" (04/12/2026, pedido da equipe).
 *
 * A equipe pediu que a Anne trocasse o nome do contato pelo nome que o cliente manda e pusesse a etiqueta
 * "Atendimento inicial" do WhatsApp Business quando ele marca consulta. O UltraMsg não salva nem renomeia contatos
 * e não tem etiquetas, então as duas coisas ficam no MANAGER ADV:
 * - o nome que o próprio cliente escreveu (lido e validado pelo servidor, nunca sugerido pelo modelo) fica na
 *   conversa e na ficha ("Informado") e vale para falar com o cliente (`nomeParaCliente`). Desde 10/12/2026 ele não
 *   decide o nome da lista: lá vale o nome salvo no WhatsApp do escritório ou o número (`nomeExibicaoContato`,
 *   docs/WHATSAPP_NOMES_CONTATOS_2026-12-10.md);
 * - a consulta que a Anne marca para um cliente novo aplica a etiqueta "Atendimento inicial", uma vez; a equipe pode
 *   tirar ou pôr pela ficha, e a Anne não aplica de novo depois que a equipe mexeu.
 * O nome do caso (`conversa.nome`), a identidade jurídica e as aprovações nunca mudam por isso.
 * Módulo puro: usado pelo servidor (`ana.server.ts`), pelo simulador e pela tela.
 */
import type { Conversa } from '@/lib/mock-data';
import type { TipoCliente } from './intake-rules';

/** Nome que o cliente escreveu na conversa, com a mensagem de onde veio. */
export interface NomeInformado { nome: string; em: string; mensagem: string }
/** Etiqueta do MANAGER ADV equivalente à "Atendimento inicial" do WhatsApp Business. */
export interface EtiquetaAtendimentoInicial {
  ativa: boolean;
  em: string;
  origem: 'anne' | 'equipe';
  /** Início da consulta que levou a Anne a aplicar a etiqueta. */
  consulta?: string | undefined;
}

export const ROTULO_ATENDIMENTO_INICIAL = 'Atendimento inicial';

const limpar = (s: string) => s.replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * Guarda o nome que o cliente informou. Recebe só nome já validado pelo servidor (`validarNome`); vazio não muda
 * nada. Um nome novo (correção do cliente) substitui o anterior.
 */
export function registrarNomeInformado<T extends Pick<Conversa, 'nomeInformado'>>(c: T, nomeValidado: string, mensagem: string, agora = new Date()): T {
  const nome = limpar(nomeValidado);
  if (!nome || c.nomeInformado?.nome === nome) return c;
  return { ...c, nomeInformado: { nome, em: agora.toISOString(), mensagem } };
}

/**
 * Consulta marcada pela Anne (com recibo da agenda): cliente novo recebe a etiqueta. Cliente cadastrado (retorno de
 * sexta) não recebe, e uma etiqueta que a equipe já pôs ou tirou nunca é alterada.
 */
export function aplicarAtendimentoInicialAnne<T extends Pick<Conversa, 'atendimentoInicial'>>(c: T, reserva: { inicio: string }, tipo: TipoCliente | undefined, agora = new Date()): T {
  if (tipo !== 'novo' || c.atendimentoInicial) return c;
  return { ...c, atendimentoInicial: { ativa: true, em: agora.toISOString(), origem: 'anne', consulta: reserva.inicio } };
}

/** Escolha da equipe na ficha: pôr ou tirar a etiqueta. */
export function alternarAtendimentoInicial<T extends Pick<Conversa, 'atendimentoInicial'>>(c: T, ativa: boolean, agora = new Date()): T {
  if ((c.atendimentoInicial?.ativa === true) === ativa) return c;
  return { ...c, atendimentoInicial: { ativa, em: agora.toISOString(), origem: 'equipe' } };
}

export const temAtendimentoInicial = (c: Pick<Conversa, 'atendimentoInicial'>) => c.atendimentoInicial?.ativa === true;
