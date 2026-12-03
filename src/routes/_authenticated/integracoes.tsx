import { createFileRoute } from '@tanstack/react-router';
import { ConnectionStatusPage, VisaoGeralIntegracoes } from '@/components/office/connection-status';
import { AnaSaudePanel } from '@/components/office/ana-saude';
import { AutomacoesCriticasPanel } from '@/components/office/automacoes-criticas';
import { MigracaoAgendaPanel } from '@/components/office/migracao-agenda';
import { PageHeader, paginaClasse } from '@/components/office/shared';
// Central de monitoramento (refinamento de 01/12/2026): visão geral com uma linha por serviço e, abaixo, os blocos
// detalhados na ordem de urgência (automações críticas, monitor da Anne, acesso aos serviços, migração da agenda).
// Redesenho de 03/12/2026: o espaço entre os blocos (24px) fica aqui, e não em cada bloco.
export const Route=createFileRoute('/_authenticated/integracoes')({
  head:()=>({meta:[{title:'Integrações — Manager ADV'},{name:'description',content:'Status de acesso a ProJuris, ZapSign, Mercado Pago e UltraMsg no escritório CS Lawyers.'},{property:'og:title',content:'Integrações — Manager ADV'},{property:'og:description',content:'Status e verificação segura das integrações do escritório.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),
  component:()=>(
    <div className={paginaClasse}>
      <PageHeader title="Integrações" descricao="Estado de cada serviço e das automações, lido do servidor, com a última verificação."/>
      <div className="space-y-6">
        <VisaoGeralIntegracoes/>
        <AutomacoesCriticasPanel/>
        <AnaSaudePanel/>
        <ConnectionStatusPage/>
        <MigracaoAgendaPanel/>
      </div>
    </div>
  ),
});
