// Regras puras da entrada do WhatsApp do escritório: quem a Ana atende e como reconhecer resposta manual pelo celular.
import type { Mensagem } from '@/lib/mock-data';
import { formatarTelefoneExibicao, mascararTelefone, telefoneDoWhatsApp } from './telefone';

/** Grupos, listas de transmissão, status e canais nunca entram no Atendimento. */
export function destinoIgnoradoWhatsApp(remetente: string) {
  return /@(?:g\.us|broadcast|newsletter)$/.test(remetente) || remetente.startsWith('status@');
}

export interface EntradaWhatsApp { ativa: boolean; atualizadoEm?: string }

/**
 * Entrada já aberta em outra conta (11/12/2026, A11b). O webhook só cria conversa nova quando a entrada está aberta em
 * exatamente uma conta de gestão (`donaEntradaWhatsApp`); abrir numa segunda conta fecharia a entrada para todo cliente
 * novo ("Entrada aberta em mais de uma conta"). Com a A11 aplicada, sênior e administração gravam na conta do
 * escritório e nunca entram aqui; a regra protege o caso de uma conta de gestão sem a A11.
 */
export function entradaAbertaEmOutraConta(donosComEntradaAberta: readonly string[], conta: string) {
  return donosComEntradaAberta.some(dono => dono !== conta);
}

/** Contato bloqueado nunca é atendido; com a entrada aberta, os demais ganham conversa liberada. */
export function decidirEntradaWhatsApp(contato: { status: string; conversa_id: string | null } | undefined, entradaAberta: boolean) {
  if (contato?.status === 'bloqueado') return 'bloqueado' as const;
  if (contato?.status === 'liberado' && contato.conversa_id) return 'atender' as const;
  if (!entradaAberta) return 'ignorar' as const;
  return contato ? 'liberar' as const : 'criar' as const;
}

/**
 * Dados iniciais de uma conversa aberta por quem escreveu no WhatsApp do escritório. Desde 10/12/2026 o nome do caso
 * nasce com o número ("WhatsApp +55 11 99999-0001"), nunca com o nome de perfil: o perfil fica só em
 * `nomePerfilWhatsApp`, como dado auxiliar, e a tela mostra o nome salvo na agenda ou o número (`nomes-contatos.ts`).
 */
export function novaConversaWhatsApp(id: string, numero: string, nomePerfil: string | undefined, agora = new Date()) {
  const telefone = telefoneDoWhatsApp(numero);
  const rotulo = `WhatsApp ${/^\d{8,15}$/.test(telefone) ? formatarTelefoneExibicao(telefone) : mascararTelefone(telefone)}`;
  return {
    nome: rotulo,
    dados: {
      modoIA: 'Automática', nome: rotulo, nomePerfilWhatsApp: (nomePerfil ?? '').replace(/\p{Cc}/gu, '').trim().slice(0, 200), cpf: '', telefone, origem: 'whatsapp',
      atendimento: `AT-${agora.getUTCFullYear()}-${id.slice(0, 8).toUpperCase()}`,
      etapa: 'inicial', etapaPipeline: 0, naoLidas: 0, syncs: [], processos: [], documentos: [], mensagens: [],
      timeline: [{ data: agora.toISOString(), evento: 'Novo contato pelo WhatsApp do escritório' }],
    },
  };
}

const normalizar = (t: string) => t.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Mensagem enviada pelo próprio número do escritório: é do sistema (Ana ou envio pelo Manager) quando o texto
 * coincide com uma mensagem do escritório registrada nos últimos 30 minutos ou com a resposta que a Ana está enviando.
 * O UltraMsg pode acrescentar ao final, com marcadores, horários que faltavam no texto; por isso o início também vale.
 */
export function mensagemDoSistema(texto: string, conversa: { mensagens: Pick<Mensagem, 'de' | 'texto' | 'dataHora'>[]; agenteAna?: { resultado?: { mensagem?: string }; envioAna?: { texto: string; desde: string } | undefined } }, agora = new Date()) {
  const corpo = normalizar(texto);
  if (!corpo) return false;
  const limite = agora.getTime() - 30 * 60000;
  const candidatos = [
    ...conversa.mensagens.filter(m => m.de === 'escritorio' && (!m.dataHora || Date.parse(m.dataHora) >= limite)).map(m => m.texto),
    ...(conversa.agenteAna?.envioAna && Date.parse(conversa.agenteAna.envioAna.desde) >= limite ? [conversa.agenteAna.envioAna.texto] : []),
  ].map(normalizar).filter(Boolean);
  // Mensagem manual curta ("Olá", "ok") nunca é confundida com o começo de uma mensagem do sistema; e uma mensagem
  // curta do sistema ("Ok") não faz uma resposta manual que comece igual ("Ok, vou ver") passar por eco.
  return candidatos.some(c => corpo === c || (c.length >= 20 && corpo.startsWith(c)) || (corpo.length >= 40 && c.startsWith(corpo)));
}

/**
 * Eco de anexo enviado pelo Manager (documento/imagem): o UltraMsg devolve o arquivo pelo próprio número, sem o texto
 * para comparar. É do sistema quando há anexo do escritório reservado para envio nos últimos 5 minutos ainda sem eco.
 */
export function anexoDoSistema(conversa: { mensagens: Pick<Mensagem, 'de' | 'envioAnexo' | 'idWhatsApp'>[] }, agora = new Date()) {
  const limite = agora.getTime() - 5 * 60000;
  return conversa.mensagens.some(m => m.de === 'escritorio' && !m.idWhatsApp && Date.parse(m.envioAnexo?.reservadoEm ?? '') >= limite);
}

/**
 * Esperas antes de tratar um eco como resposta manual pela equipe: o envio do sistema só é gravado depois que o
 * UltraMsg responde, e o eco pode chegar antes. `WHATSAPP_ESPERA_MANUAL_MS` (0 nos testes) muda a primeira espera.
 */
export function esperasEcoManual(env: Record<string, string | undefined> = process.env): number[] {
  const base = Number(env['WHATSAPP_ESPERA_MANUAL_MS'] ?? 2500);
  if (!Number.isFinite(base) || base <= 0) return [];
  return [base, Math.round(base * 1.6)];
}
