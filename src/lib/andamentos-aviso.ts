// Aviso de andamento ao cliente pela tela Andamentos (A30, 08/12/2026). Regras puras, sem rede.
// O aviso sai pelo mesmo envio da equipe do Atendimento (`enviarMensagemEquipe`): reserva na conversa, envio pelo
// canal e "enviada" só com o aceite do UltraMsg. O id da mensagem é fixo para cada andamento, então o mesmo aviso
// nunca sai duas vezes (o servidor devolve o já enviado) e o estado mostrado na tela vem da própria conversa.
import type { Conversa, Mensagem } from './mock-data';

/** Chave do andamento: registro manual do MANAGER ADV ou andamento da cópia do ProJuris. */
export const chaveAvisoLocal = (movimentoId: string) => `local:${movimentoId}`;
export const chaveAvisoProjuris = (codigoProcesso: number, codigoAndamento: number) => `projuris:${codigoProcesso}:${codigoAndamento}`;

/** Hash de 128 bits (cyrb128), síncrono e estável entre navegador e servidor. */
function hash128(texto: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < texto.length; i++) {
    const k = texto.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Id da mensagem do aviso (formato UUID, versão 5 e variante RFC), o mesmo para o mesmo andamento do mesmo caso. */
export function idAvisoAndamento(casoId: string, chave: string): string {
  const hex = hash128(`aviso-andamento|${casoId}|${chave}`).map(n => n.toString(16).padStart(8, '0')).join('');
  const variante = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variante}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type EstadoAviso =
  | { tipo: 'nenhum' }
  | { tipo: 'enviado'; em?: string | undefined; status: 'enviada' | 'entregue' | 'lida' }
  | { tipo: 'simulado'; em?: string | undefined }
  | { tipo: 'enviando' }
  | { tipo: 'incerto'; erro?: string | undefined }
  | { tipo: 'falhou'; erro?: string | undefined; texto: string };

/** Estado do aviso lido da mensagem com o id fixo. Envio sem conclusão é tratado como incerto: pode ter saído. */
export function estadoAviso(c: Pick<Conversa, 'mensagens'>, id: string): EstadoAviso {
  const m: Mensagem | undefined = c.mensagens.find(x => x.id === id && x.de === 'escritorio');
  if (!m) return { tipo: 'nenhum' };
  if (m.status === 'simulada') return { tipo: 'simulado', em: m.dataHora };
  if (m.status) return { tipo: 'enviado', em: m.dataHora, status: m.status };
  if (m.envio?.estado === 'falhou') return m.envio.ambiguo ? { tipo: 'incerto', erro: m.envio.erro } : { tipo: 'falhou', erro: m.envio.erro, texto: m.texto };
  return { tipo: 'enviando' };
}

/** O botão "Avisar o cliente" fica livre só sem aviso ou depois de uma falha que com certeza não saiu. */
export const avisoLiberado = (e: EstadoAviso) => e.tipo === 'nenhum' || e.tipo === 'falhou';
