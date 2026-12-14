import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { buscarArquivosConversa } from '@/lib/atendimento/arquivo-recebido.functions';
import { recarregarConversa } from '@/lib/atendimento/cache-casos';
import { arquivoChegando, buscaAutomaticaPendente, ESPERA_ARQUIVO_MS, ESPERA_NOVA_BUSCA_MS } from '@/lib/atendimento/arquivo-conversa';
import type { Conversa } from '@/lib/mock-data';

/** Última busca pedida por conversa nesta aba: trocar de conversa e voltar não repete a busca antes de 5 min. */
const pedidas = new Map<string, number>();

/**
 * Conversa aberta (14/12/2026, docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md): arquivo do cliente que ficou sem o original
 * (foto com "Pré-visualização indisponível") é buscado no WhatsApp sem a equipe clicar. O servidor confere tudo de novo
 * e segue as mesmas regras do monitor (no máximo 3 buscas automáticas por arquivo). O resultado chega pelo tempo real; a
 * releitura é só para o caso de ele estar caído. Falha fica para o botão "Buscar no WhatsApp" ou para o monitor.
 */
export function useArquivosSemOriginal(c: Pick<Conversa, 'id' | 'mensagens'> | undefined, ativo: boolean) {
  const qc = useQueryClient();
  const buscar = useServerFn(buscarArquivosConversa);
  const ref = useRef(buscar);
  ref.current = buscar;
  // Arquivo que acabou de chegar: a tela volta a olhar quando terminam os 2 min da chegada.
  const [, setTique] = useState(0);
  const agora = Date.now();
  const mensagens = c?.mensagens ?? [];
  const chave = mensagens.filter(m => buscaAutomaticaPendente(m, agora)).map(m => m.id).join('|');
  const chegando = mensagens.filter(m => arquivoChegando(m, agora)).map(m => Date.parse(m.recebidaEm ?? m.dataHora ?? '') + ESPERA_ARQUIVO_MS);
  const proximo = chegando.length ? Math.min(...chegando) : 0;
  useEffect(() => {
    if (!ativo || !proximo) return;
    const t = setTimeout(() => setTique(n => n + 1), Math.max(1000, proximo - Date.now() + 1000));
    return () => clearTimeout(t);
  }, [ativo, proximo]);
  const id = c?.id;
  useEffect(() => {
    if (!id || !ativo || !chave) return;
    if (Date.now() - (pedidas.get(id) ?? 0) < ESPERA_NOVA_BUSCA_MS) return;
    pedidas.set(id, Date.now());
    void ref.current({ data: { conversaId: id } })
      .then(async r => { if (r.guardados || r.falhas) await recarregarConversa(qc, id).catch(() => undefined); })
      .catch(() => undefined);
  }, [id, ativo, chave, qc]);
}
