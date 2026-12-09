import type { Conversa, DocItem } from '@/lib/mock-data';
import { preencherColeta } from '@/lib/atendimento/coleta';

/**
 * "Pedir ao cliente" pela Produção e pela Auditoria (A17, 09/12/2026). Antes, as pendências ficavam só no sistema e o
 * pedido de documentos só existia no Atendimento.
 *
 * O texto parte do "Lembrete de faltantes (proposto)" de Mensagens prontas (o mesmo da coleta, que espera a aprovação
 * da Dra., decisão D07) e quem envia confere e pode ajustar antes. Sai pelo envio da equipe (como no Atendimento e na
 * A30) e, com o envio confirmado pelo canal, cada item pedido fica com a data do pedido.
 */

export interface ItemPedido {
  /** Id do item do checklist, ou `pendencia:<texto>` para pendência da revisão. */
  chave: string;
  nome: string;
}

export const chaveDocumento = (d: Pick<DocItem, 'id' | 'nome'>) => d.id ?? `nome:${d.nome}`;
export const chavePendencia = (texto: string) => `pendencia:${texto.trim()}`.slice(0, 260);

/** Data do último pedido ao cliente para o item, se houver. */
export function dataPedido(c: Pick<Conversa, 'documentosPedidos'>, chave: string): string | undefined {
  return c.documentosPedidos?.[chave];
}

/** Campo entre chaves que ficou sem dado ({nome}, {documentos_faltantes}…): o texto não pode sair assim. */
export const campoSemDado = (texto: string) => /\{[^{}\n]{1,40}\}/.test(texto);

export function textoPedidoDocumentos(modelo: string, nome: string | undefined, itens: string[]) {
  return preencherColeta(modelo, { nome, faltantes: itens });
}

/**
 * Marca os itens com a data do pedido, atualiza o último pedido de documentos (a cadência dos lembretes da coleta conta
 * dele, como no pedido feito pelo Atendimento) e registra na linha do tempo. Repetir com a mesma data não duplica.
 */
export function registrarPedidoDocumentos(c: Conversa, p: { itens: ItemPedido[]; em: string; autor: string }): Conversa {
  const evento = `Documentos pedidos ao cliente por ${p.autor}: ${p.itens.map((i) => i.nome).join('; ')}`.slice(0, 500);
  const jaRegistrado = (c.timeline ?? []).some((t) => t.data === p.em && t.evento === evento);
  return {
    ...c,
    ultimoPedidoDocumentos: [c.ultimoPedidoDocumentos, p.em].filter((x): x is string => !!x).sort().at(-1),
    documentosPedidos: { ...c.documentosPedidos, ...Object.fromEntries(p.itens.map((i) => [i.chave, p.em])) },
    timeline: jaRegistrado ? c.timeline : [...(c.timeline ?? []), { data: p.em, evento }],
  };
}
