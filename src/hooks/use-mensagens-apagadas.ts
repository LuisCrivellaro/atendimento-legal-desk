import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { conferirMensagensApagadas } from '@/lib/atendimento/exclusao-whatsapp.functions';
import { recarregarConversa } from '@/lib/atendimento/cache-casos';

/** Intervalo da conferência com a conversa aberta e a aba visível. */
export const INTERVALO_CONFERENCIA_APAGADAS_MS = 30_000;

/**
 * Conversa aberta (11/12/2026): o UltraMsg não avisa quando o cliente apaga uma mensagem para todos, então a tela pede
 * ao servidor uma leitura do chat ao abrir, a cada 30 s e ao voltar para a aba. O que for marcado chega pelo tempo real;
 * a releitura da conversa é só para o caso de o tempo real estar caído. Falha fica para a próxima volta, sem aviso.
 */
export function useMensagensApagadas(conversaId: string | undefined, ativo: boolean) {
  const qc = useQueryClient();
  const conferir = useServerFn(conferirMensagensApagadas);
  const ref = useRef(conferir);
  ref.current = conferir;
  useEffect(() => {
    if (!conversaId || !ativo) return;
    let vivo = true, rodando = false;
    const rodar = async () => {
      if (!vivo || rodando || document.visibilityState !== 'visible') return;
      rodando = true;
      try {
        const r = await ref.current({ data: { conversaId } });
        if (vivo && r.marcadas > 0) await recarregarConversa(qc, conversaId).catch(() => undefined);
      } catch { /* próxima volta */ } finally { rodando = false; }
    };
    void rodar();
    const intervalo = setInterval(() => void rodar(), INTERVALO_CONFERENCIA_APAGADAS_MS);
    const aoVoltar = () => { if (document.visibilityState === 'visible') void rodar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { vivo = false; clearInterval(intervalo); document.removeEventListener('visibilitychange', aoVoltar); };
  }, [conversaId, ativo, qc]);
}
