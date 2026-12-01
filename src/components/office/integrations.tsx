import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { integrationCatalog } from '@/lib/integration-readiness';
import { readIntegrationReadiness } from '@/lib/integrations.functions';
import { SecaoRecolhivel } from './blocos';

/**
 * Integrações preparadas (Configurações): só a presença das credenciais, lida no servidor; nada é ativado. Recolhida
 * com um resumo do estado real; abre sozinha quando a conferência falha (o erro nunca fica escondido).
 */
export function Integrations({ userId }: { userId: string }) {
  const read = useServerFn(readIntegrationReadiness);
  const query = useQuery({ queryKey: ['integration-readiness', userId], queryFn: () => read() });
  const [aberto, setAberto] = useState(false);
  useEffect(() => { if (query.isError) setAberto(true); }, [query.isError]);
  const comCredencial = query.data?.filter(s => s.credentialsPresent).length ?? 0;
  const resumo = query.isError ? <span className="font-medium text-destructive-soft-foreground">Não foi possível conferir as credenciais</span>
    : !query.data ? 'Conferindo credenciais…'
    : `${comCredencial} de ${integrationCatalog.length} com credencial · envios, cobranças e assinaturas reais bloqueados`;
  return (
    <SecaoRecolhivel
      titulo="Integrações preparadas"
      resumo={resumo}
      aberto={aberto}
      onAbertoChange={setAberto}
      acoes={<Button variant="outline" size="sm" aria-label="Atualizar situação" title="Atualizar situação" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className={query.isFetching ? 'animate-spin' : ''} /><span aria-hidden="true" className="hidden sm:inline">Atualizar situação</span></Button>}
    >
      <p className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-success" />Envios, cobranças e assinaturas reais: bloqueados</p>
      {query.isError && <p role="alert" className="mb-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Não foi possível conferir as credenciais. Nenhuma integração foi ativada.</p>}
      <div className="overflow-x-auto rounded-md border">
        <table className="tabela-dados min-w-[640px]">
          <thead><tr><th scope="col">Serviço</th><th scope="col">Situação</th><th scope="col">Pendências</th><th scope="col"><span className="sr-only">Documentação</span></th></tr></thead>
          <tbody>
            {integrationCatalog.map(service => {
              const status = query.data?.find(item => item.id === service.id);
              return <tr key={service.id}>
                <td className="min-w-48"><p className="text-sm font-medium" translate="no">{service.name}</p><p className="text-2xs text-muted-foreground">{service.purpose}{service.id === 'claude' && ' · Claude Sonnet 5 · IA atual mantida'}</p></td>
                <td><Badge variant={!status ? 'secondary' : status.credentialsPresent ? 'default' : 'warning'} className="h-auto min-h-5 whitespace-normal py-0.5 leading-4">{!status ? 'Situação não conferida' : status.credentialsPresent ? 'Credencial presente · ativação pendente' : 'Aguardando credenciais'}</Badge></td>
                <td className="text-2xs text-muted-foreground">{status?.missing.length ? status.missing.map(label => <p key={label}>Pendente: {label}</p>) : status ? '—' : ''}</td>
                <td className="text-right"><Button asChild variant="outline" size="sm"><a href={service.documentation} target="_blank" rel="noopener noreferrer"><ExternalLink />Documentação<span className="sr-only"> de {service.name} (abre em nova aba)</span></a></Button></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </SecaoRecolhivel>
  );
}
