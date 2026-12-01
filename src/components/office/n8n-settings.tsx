import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { endpoints } from '@/services/integracoes';
import { lerAuditLog } from '@/lib/atendimento/envio.functions';
import { SecaoRecolhivel } from './blocos';
import { dataHoraCurta } from '@/lib/atendimento';

// Configurações (refinamento de 01/12/2026): os dois blocos técnicos ficam recolhidos, com o resumo de uma linha visível.

/** Conexão n8n: endpoints por ação (tabela longa, recolhida por padrão). */
export function ConexaoN8n() {
  const lista = Object.entries(endpoints);
  return (
    <SecaoRecolhivel titulo="Conexão n8n" resumo={`Ainda não conectada · ${lista.length} endpoints · ações externas simuladas`}>
      <p className="mb-3 text-sm text-muted-foreground">Integração n8n ainda não conectada · ações externas simuladas</p>
      <div className="overflow-x-auto rounded-md border"><table className="tabela-dados">
        <caption className="border-b px-3 py-2 text-left text-xs font-semibold text-foreground">Endpoints por ação</caption>
        <thead><tr><th scope="col">Ação</th><th scope="col">Caminho</th></tr></thead>
        <tbody>{lista.map(([action, path]) => <tr key={action}><td className="whitespace-nowrap">{action}</td><td className="break-all font-mono text-2xs text-muted-foreground" translate="no">{path}</td></tr>)}</tbody>
      </table></div>
    </SecaoRecolhivel>
  );
}

/** Log de auditoria do escritório (sênior/admin), atualizado a cada 30 s; recolhido com a contagem e o último registro. */
export function LogAuditoria({ allowed }: { allowed: boolean }) {
  const read = useServerFn(lerAuditLog);
  const log = useQuery({ queryKey: ['audit-log'], queryFn: () => read(), enabled: allowed, refetchInterval: 30000 });
  const linhas = log.data ?? [];
  const resumo = !allowed
    ? 'Seu perfil não permite esta ação.'
    : log.isError ? 'Não foi possível carregar o log.'
    : !log.data ? 'Carregando log…'
    : linhas.length ? `${linhas.length === 100 ? '100 mais recentes' : `${linhas.length} ${linhas.length === 1 ? 'registro' : 'registros'}`} · último em ${dataHoraCurta(linhas[0]?.criado_em)}`
    : 'Nenhuma ação registrada.';
  return (
    <SecaoRecolhivel
      titulo="Log de auditoria"
      resumo={resumo}
      acoes={<Button size="icon-sm" variant="outline" title="Atualizar log" aria-label="Atualizar log" disabled={!allowed || log.isFetching} onClick={() => void log.refetch()}><RefreshCw className={log.isFetching ? 'animate-spin' : ''} /></Button>}
    >
      <p className="mb-2 text-xs text-muted-foreground">Registros do escritório · ações mais recentes primeiro</p>
      {!allowed ? <p className="text-sm text-muted-foreground">Seu perfil não permite esta ação.</p>
        : log.isError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">Não foi possível carregar o log.<Button size="sm" variant="outline" disabled={log.isFetching} onClick={() => void log.refetch()}><RefreshCw className={log.isFetching ? 'animate-spin' : ''} />Tentar novamente</Button></div>
        : <div className="max-h-[28rem] overflow-auto rounded-md border"><table className="tabela-dados min-w-[650px]">
          <thead><tr>{['Data e hora', 'Usuário / perfil', 'Ação', 'Resumo', 'Resultado'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{linhas.map(row => <tr key={row.id}>
            <td className="whitespace-nowrap tabular-nums">{dataHoraCurta(row.criado_em)}</td>
            <td>{row.ator}<p className="text-2xs text-muted-foreground">{row.perfil}</p></td>
            <td>{row.acao}</td>
            <td className="break-words">{row.resumo || row.erro}</td>
            <td><Badge variant={row.status === 'sucesso' ? 'success' : 'destructive'} className="capitalize">{row.status}</Badge></td>
          </tr>)}</tbody>
        </table>{log.data && !linhas.length && <p className="border-t py-6 text-center text-sm text-muted-foreground">Nenhuma ação registrada.</p>}{log.isLoading && <p role="status" className="border-t py-6 text-center text-sm text-muted-foreground">Carregando log…</p>}</div>}
    </SecaoRecolhivel>
  );
}
