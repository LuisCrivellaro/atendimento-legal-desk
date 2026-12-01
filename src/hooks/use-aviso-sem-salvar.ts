import { useCallback } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { confirmar } from '@/components/confirmar';

// Alterações não salvas: o mesmo aviso da Produção (PR-12), usado também na Auditoria e no Protocolo (01/12/2026).
// Sair da tela pelo app pede confirmação; fechar ou recarregar a aba usa o aviso do navegador. A ida para /auth (sair da
// conta, sessão expirada) não é bloqueada.
export function useAvisoSemSalvar(sujo: boolean) {
  const sair = useCallback(
    ({ next }: { next: { pathname: string } }) =>
      next.pathname === '/auth'
        ? false
        : confirmar({ titulo: 'Sair sem salvar?', descricao: 'As alterações desta tela ainda não foram salvas.', confirmar: 'Sair sem salvar', perigo: true }).then((s) => !s),
    [],
  );
  useBlocker({ shouldBlockFn: sair, enableBeforeUnload: sujo, disabled: !sujo });
}
