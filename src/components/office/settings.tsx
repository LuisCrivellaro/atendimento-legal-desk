import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ConexaoN8n, LogAuditoria } from './n8n-settings';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, LockKeyhole, CheckCircle2, Plug, RefreshCw, ArrowRight, CircleDot, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { OfficePage, Section, action, type Office } from './shared';
import { supabase } from '@/integrations/supabase/client';
import { Integrations } from './integrations';
export function SettingsPage(){return <OfficePage title="Configurações" semCaso>{o=><Settings o={o}/>}</OfficePage>;}

// Refinamento de 01/12/2026: perfil e segurança no topo; o que é técnico (credenciais, endpoints do n8n e log) fica
// recolhido a um clique, com um resumo de uma linha lido dos dados reais. Nenhuma permissão ou credencial muda aqui.
// Nomes dos papéis iguais aos do menu do perfil (src/routes/_authenticated/route.tsx); o código do papel fica na dica.
const ROTULO_PAPEL: Record<string, string> = { advogada_senior: 'Advogada Sênior', advogado_junior: 'Advogado Júnior', atendente: 'Atendente/Assessora', operacoes: 'Operações', admin: 'Administrador' };
const OUTROS_SERVICOS = ['n8n', 'ProJuris', 'Google Drive', 'Google Agenda', 'Jusbrasil', 'Tribunais'];

function Settings({o}:{o:Office}){
  const qc=useQueryClient();
  const perfil=useQuery({queryKey:['settings-profile',o.user.id],queryFn:async()=>{const [p,r]=await Promise.all([supabase.from('profiles').select('nome,cargo').eq('id',o.user.id).single(),supabase.from('user_roles').select('role').eq('user_id',o.user.id)]);if(p.error||r.error)throw new Error('Não foi possível carregar o perfil.');return {...p.data,roles:r.data.map(x=>x.role)};}});
  const data=perfil.data;
  const allowed=data?.roles.some(r=>r==='advogada_senior'||r==='admin')??false;
  return <>
    <div className="grid gap-x-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section title="Meu perfil">
        <div className="superficie p-4">
          {data?<ProfileForm key={data.nome+data.cargo} o={o} nome={data.nome} cargo={data.cargo} onSaved={()=>Promise.all([qc.invalidateQueries({queryKey:['settings-profile']}),qc.invalidateQueries({queryKey:['perfil']})])}/>
            :perfil.isError?<div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive-soft-foreground">Não foi possível carregar o perfil.<Button size="sm" variant="outline" disabled={perfil.isFetching} onClick={()=>void perfil.refetch()}><RefreshCw className={perfil.isFetching?'animate-spin':''}/>Tentar novamente</Button></div>
            :<p role="status" className="text-sm text-muted-foreground">Carregando perfil…</p>}
          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t pt-3 text-xs text-muted-foreground">
            <LockKeyhole aria-hidden="true" className="size-4 shrink-0"/>
            <span>Permissões:</span>
            {data?data.roles.length?data.roles.map(r=><Badge key={r} variant="secondary" title={r}>{ROTULO_PAPEL[r]??r}</Badge>):<span>nenhuma</span>:<span>{perfil.isError?'indisponíveis':'Carregando'}</span>}
            <span>· Não editáveis pelo perfil</span>
          </div>
        </div>
      </Section>
      <Section title="Segurança documental">
        <ul className="superficie divide-y text-sm">
          <li className="px-4 py-2.5"><span className="font-medium">1 Start:</span> <span className="text-muted-foreground">originais preservados</span> · <span className="font-medium">3 Upload:</span> <span className="text-muted-foreground">cópias finais separadas</span></li>
          <li className="px-4 py-2.5 text-muted-foreground">Documentos privados, com acesso restrito ao proprietário do caso.</li>
          <li className="px-4 py-2.5"><span className="font-medium">Auditoria humana:</span> <span className="text-muted-foreground">advogado júnior ou sênior</span> · <span className="font-medium">Confirmação de protocolo:</span> <span className="text-muted-foreground">advogada sênior</span>.</li>
        </ul>
      </Section>
    </div>
    <Section title="Modo das integrações">
      <div className="superficie flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4">
        <div className="min-w-0 space-y-2">
          {/* Texto inteiro e quebrável (o selo de estado corta em uma linha e estourava a largura no celular). */}
          <p className="flex items-start gap-2 text-sm font-medium text-info-soft-foreground"><FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0"/>Ações externas simuladas. Nenhum envio real aos serviços.</p>
          <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
            <p className="flex items-center gap-2"><CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success"/>Login, casos e documentos privados: Lovable Cloud</p>
            <p className="flex items-center gap-2"><CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success"/>Análises e minutas: Lovable AI</p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm"><Link to="/integracoes">Ver o estado real em Integrações<ArrowRight/></Link></Button>
      </div>
    </Section>
    <div className="mb-6 space-y-3">
      <Integrations userId={o.user.id}/>
      <ConexaoN8n/>
    </div>
    <Section title="Outros serviços">
      <ul className="faixa-indicadores [grid-template-columns:repeat(auto-fit,minmax(10rem,1fr))]">{OUTROS_SERVICOS.map(s=><li key={s} className="indicador py-3"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{s}</h3><Plug aria-hidden="true" className="size-4 text-muted-foreground"/></div><p className="text-2xs text-muted-foreground">Não conectado · Demonstração</p></li>)}</ul>
    </Section>
    <LogAuditoria allowed={allowed}/>
  </>;
}

function ProfileForm({o,nome,cargo,onSaved}:{o:Office;nome:string;cargo:string;onSaved:()=>Promise<unknown>}){
  const [name,setName]=useState(nome);const [job,setJob]=useState(cargo);
  const alterado=name.trim()!==nome.trim()||job.trim()!==(cargo??'').trim();
  return <form className="grid gap-x-4 gap-y-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();action('Salvar perfil',async()=>{const {error}=await supabase.from('profiles').update({nome:name.trim(),cargo:job.trim()}).eq('id',o.user.id);if(error)throw error;await onSaved();});}}>
    <label className="flex flex-col gap-1.5 text-xs font-medium">Nome completo<Input aria-label="Nome do perfil" name="nome" autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required/></label>
    <label className="flex flex-col gap-1.5 text-xs font-medium">Cargo informativo<Input aria-label="Cargo informativo" name="cargo" autoComplete="organization-title" value={job} onChange={e=>setJob(e.target.value)}/></label>
    <label className="flex flex-col gap-1.5 text-xs font-medium sm:col-span-2">E-mail<Input type="email" className="bg-surface-subtle text-muted-foreground" value={o.user.email??''} readOnly aria-describedby="perfil-email-dica"/><span id="perfil-email-dica" className="text-2xs font-normal text-muted-foreground">E-mail de acesso ao sistema; não muda por aqui.</span></label>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2">
      <Button type="submit" disabled={!name.trim()||o.busy}><Save/>Salvar perfil</Button>
      <span aria-live="polite">{alterado&&<span className="inline-flex items-center gap-1.5 text-xs font-medium text-pending-foreground"><CircleDot aria-hidden className="size-3.5 text-warning-600"/>Alterações não salvas</span>}</span>
    </div>
  </form>;
}
