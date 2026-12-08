import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw, ScrollText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { endpoints } from '@/services/integracoes';
import { lerAuditLog } from '@/lib/atendimento/envio.functions';
import { SecaoRecolhivel } from './blocos';
import { Bloco } from './shared';
import { dataHoraCurta } from '@/lib/atendimento';

// Configurações (refinamento de 01/12/2026): os blocos técnicos ficam recolhidos, com o resumo de uma linha visível.
// Redesenho de 03/12/2026: as tabelas vão de ponta a ponta do bloco (sem caixa dentro da caixa) e o log, que ganhou aba
// própria nas Configurações, virou um bloco aberto com o mesmo resumo no cabeçalho.

/** Conexão n8n: endpoints por ação (tabela longa, recolhida por padrão). */
export function ConexaoN8n() {
  const lista = Object.entries(endpoints);
  return (
    <SecaoRecolhivel titulo="Conexão n8n" resumo={`Não conectada · ${lista.length} endpoints reservados · nenhuma ação usa o n8n`}>
      <p className="mb-3 text-sm text-muted-foreground">Não conectada: nenhuma ação do sistema passa pelo n8n. Mensagens, Drive, agenda e ProJuris são chamados direto pelo servidor; as ações ainda sem integração só rodam simuladas com o canal do Atendimento desligado.</p>
      <div className="-mx-4 -mb-4 overflow-x-auto border-t"><table className="tabela-dados">
        <caption className="border-b px-4 py-2 text-left text-xs font-semibold text-foreground">Endpoints por ação</caption>
        <thead><tr><th scope="col" className="pl-4">Ação</th><th scope="col" className="pr-4">Caminho</th></tr></thead>
        <tbody>{lista.map(([action, path]) => <tr key={action}><td className="whitespace-nowrap pl-4">{action}</td><td className="break-all pr-4 font-mono text-2xs text-muted-foreground" translate="no">{path}</td></tr>)}</tbody>
      </table></div>
    </SecaoRecolhivel>
  );
}

/** Log de auditoria do escritório (sênior/admin), atualizado a cada 30 s; a contagem e o último registro no cabeçalho. */
export function LogAuditoria({ allowed }: { allowed: boolean }) {
  const read = useServerFn(lerAuditLog);
  const log = useQuery({ queryKey: ['audit-log'], queryFn: () => read(), enabled: allowed, refetchInterval: 30000 });
  const linhas = log.data ?? [];
  const resumo = linhas.length
    ? `${linhas.length === 100 ? '100 mais recentes' : `${linhas.length} ${linhas.length === 1 ? 'registro' : 'registros'}`} · último em ${dataHoraCurta(linhas[0]?.criado_em)}`
    : '';
  return (
    <Bloco
      titulo="Log de auditoria"
      icone={ScrollText}
      descricao="Registros do escritório · ações mais recentes primeiro"
      acoes={<>
        {/* O mesmo resumo de antes (contagem e último registro); sem permissão, com erro, carregando ou vazio, a
            mensagem aparece uma vez só, no corpo do bloco. */}
        {allowed && !log.isError && linhas.length > 0 && <span className="text-2xs tabular-nums text-muted-foreground">{resumo}</span>}
        <Button size="icon-sm" variant="outline" title="Atualizar log" aria-label="Atualizar log" disabled={!allowed || log.isFetching} onClick={() => void log.refetch()}><RefreshCw className={log.isFetching ? 'animate-spin' : ''} /></Button>
      </>}
    >
      {!allowed ? <p className="px-4 py-4 text-sm text-muted-foreground">Seu perfil não permite esta ação.</p>
        : log.isError ? <div className="p-4"><div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">Não foi possível carregar o log.<Button size="sm" variant="outline" disabled={log.isFetching} onClick={() => void log.refetch()}><RefreshCw className={log.isFetching ? 'animate-spin' : ''} />Tentar novamente</Button></div></div>
        : <div tabIndex={0} role="region" aria-label="Registros do log de auditoria" className="max-h-[36rem] overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"><table className="tabela-dados min-w-[650px]">
          <thead><tr>{['Data e hora', 'Usuário / perfil', 'Ação', 'Resumo', 'Resultado'].map((h, i) => <th key={h} scope="col" className={i === 0 ? 'pl-4' : i === 4 ? 'pr-4' : undefined}>{h}</th>)}</tr></thead>
          <tbody>{linhas.map(row => <tr key={row.id}>
            <td className="whitespace-nowrap pl-4 tabular-nums">{dataHoraCurta(row.criado_em)}</td>
            <td>{row.ator}<p className="text-2xs text-muted-foreground">{row.perfil}</p></td>
            <td>{row.acao}</td>
            <td className="break-words">{row.resumo || row.erro}</td>
            <td className="pr-4"><Badge variant={row.status === 'sucesso' ? 'success' : 'destructive'} className="capitalize">{row.status}</Badge></td>
          </tr>)}</tbody>
        </table>{log.data && !linhas.length && <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma ação registrada.</p>}{log.isLoading && <p role="status" className="py-6 text-center text-sm text-muted-foreground">Carregando log…</p>}</div>}
    </Bloco>
  );
}
