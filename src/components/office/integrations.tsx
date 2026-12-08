import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { integrationCatalog } from '@/lib/integration-readiness';
import { readIntegrationReadiness } from '@/lib/integrations.functions';
import { EstadoServico, SecaoRecolhivel } from './blocos';

/**
 * Conferência das credenciais das integrações preparadas (só a presença, lida no servidor; nada é ativado). A mesma
 * consulta (mesma chave) serve o bloco abaixo e a marca de erro na aba "Integrações" das Configurações.
 */
export function useProntidaoIntegracoes(userId: string) {
  const read = useServerFn(readIntegrationReadiness);
  return useQuery({ queryKey: ['integration-readiness', userId], queryFn: () => read() });
}

/**
 * Integrações preparadas (Configurações): só a presença das credenciais, lida no servidor; nada é ativado. Recolhida
 * com um resumo do estado real; abre sozinha quando a conferência falha (o erro nunca fica escondido).
 *
 * Redesenho de 03/12/2026: a situação de cada serviço usa `EstadoServico` (ícone + palavra, o mesmo desenho da tela
 * Integrações), com as mesmas palavras de antes, e a tabela vai de ponta a ponta do bloco (sem caixa dentro da caixa).
 * Referência: "Connect Integration Cards" de Oliver no 21st.dev (https://21st.dev/@olewandowski1/components/integrations-1,
 * MIT-0), só a ideia de estado real ao lado do nome do serviço.
 */
export function Integrations({ userId }: { userId: string }) {
  const query = useProntidaoIntegracoes(userId);
  const [aberto, setAberto] = useState(false);
  useEffect(() => { if (query.isError) setAberto(true); }, [query.isError]);
  const comCredencial = query.data?.filter(s => s.credentialsPresent).length ?? 0;
  const resumo = query.isError ? <span className="font-medium text-destructive-soft-foreground">Não foi possível conferir as credenciais</span>
    : !query.data ? 'Conferindo credenciais…'
    : `${comCredencial} de ${integrationCatalog.length} com credencial · assinaturas e cobranças reais não ativadas`;
  return (
    <SecaoRecolhivel
      titulo="Integrações preparadas"
      resumo={resumo}
      aberto={aberto}
      onAbertoChange={setAberto}
      acoes={<Button variant="outline" size="sm" aria-label="Atualizar situação" title="Atualizar situação" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className={query.isFetching ? 'animate-spin' : ''} /><span aria-hidden="true" className="hidden sm:inline">Atualizar situação</span></Button>}
    >
      <p className="mb-3 flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-success" />Assinaturas (ZapSign) e cobranças (Mercado Pago) reais: não ativadas. O WhatsApp envia de verdade; o estado do canal fica em Integrações.</p>
      {query.isError && <p role="alert" className="mb-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Não foi possível conferir as credenciais. Nenhuma integração foi ativada.</p>}
      <div className="-mx-4 -mb-4 overflow-x-auto border-t">
        <table className="tabela-dados min-w-[640px]">
          <thead><tr><th scope="col" className="pl-4">Serviço</th><th scope="col">Situação</th><th scope="col">Pendências</th><th scope="col" className="pr-4"><span className="sr-only">Documentação</span></th></tr></thead>
          <tbody>
            {integrationCatalog.map(service => {
              const status = query.data?.find(item => item.id === service.id);
              return <tr key={service.id}>
                <td className="min-w-48 pl-4"><p className="text-sm font-medium" translate="no">{service.name}</p><p className="text-2xs text-muted-foreground">{service.purpose}</p></td>
                <td className="max-w-64">
                  {!status ? <EstadoServico estado="nao-verificado" rotulo="Situação não conferida" />
                    : status.credentialsPresent && service.id === 'ultramsg' ? <EstadoServico estado="nao-verificado" rotulo="Credencial presente · estado do canal em Integrações" className="[&>span]:whitespace-normal" />
                    : status.credentialsPresent && service.id === 'ia' ? <EstadoServico estado="nao-verificado" rotulo="Credencial presente · em uso na Produção e na Auditoria" className="[&>span]:whitespace-normal" />
                    : status.credentialsPresent ? <EstadoServico estado="desativado" rotulo="Credencial presente · ativação pendente" className="[&>span]:whitespace-normal" />
                    : <EstadoServico estado="desconectado" rotulo="Aguardando credenciais" />}
                </td>
                <td className="text-2xs text-muted-foreground">{status?.missing.length ? status.missing.map(label => <p key={label}>Pendente: {label}</p>) : status ? '—' : ''}</td>
                <td className="pr-4 text-right"><Button asChild variant="outline" size="sm"><a href={service.documentation} target="_blank" rel="noopener noreferrer"><ExternalLink />Documentação<span className="sr-only"> de {service.name} (abre em nova aba)</span></a></Button></td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </SecaoRecolhivel>
  );
}
