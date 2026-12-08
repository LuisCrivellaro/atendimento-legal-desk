import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ConexaoN8n, LogAuditoria } from './n8n-settings';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, LockKeyhole, CheckCircle2, Plug, RefreshCw, ArrowRight, UserRound, ShieldCheck, ScrollText, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAvisoSemSalvar } from '@/hooks/use-aviso-sem-salvar';
import { OfficePage, Bloco, action, type Office } from './shared';
import { EstadoServico } from './blocos';
import { supabase } from '@/integrations/supabase/client';
import { Integrations, useProntidaoIntegracoes } from './integrations';
export function SettingsPage(){return <OfficePage title="Configurações" descricao="Perfil, segurança documental, integrações e log de auditoria." semCaso>{o=><Settings o={o}/>}</OfficePage>;}

// Refinamento de 01/12/2026: perfil e segurança no topo; o que é técnico (credenciais, endpoints do n8n e log) fica
// recolhido a um clique, com um resumo de uma linha lido dos dados reais. Nenhuma permissão ou credencial muda aqui.
//
// Redesenho de 03/12/2026: seções em abas, com a navegação à esquerda a partir de 1024px e em cima nas telas menores.
// Referências: página de configurações do Studio Admin (https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT) e
// "Settings Tabbed Sections" de felipemenezes098 no 21st.dev (https://21st.dev/@felipemenezes098/components/settings-1,
// MIT), reescritas sobre o Tabs do Radix e os blocos do sistema. As três abas ficam montadas (só escondidas): o formulário
// do perfil não perde o que foi digitado e as leituras continuam as mesmas de antes. Erro na conferência das credenciais
// aparece como alerta na própria aba "Integrações", para não ficar escondido.
// Nomes dos papéis iguais aos do menu do perfil (src/routes/_authenticated/route.tsx); o código do papel fica na dica.
const ROTULO_PAPEL: Record<string, string> = { advogada_senior: 'Advogada Sênior', advogado_junior: 'Advogado Júnior', atendente: 'Atendente/Assessora', operacoes: 'Operações', admin: 'Administrador' };
// A12 (08/12/2026): ProJuris, Drive e Agenda apareciam como desconectados e de teste, mas são usados de verdade; o
// estado deles é lido do servidor em Integrações. Os outros três não têm integração no sistema.
const OUTROS_SERVICOS: { nome: string; emUso: boolean }[] = [
  { nome: 'n8n', emUso: false }, { nome: 'ProJuris', emUso: true }, { nome: 'Google Drive', emUso: true },
  { nome: 'Google Agenda', emUso: true }, { nome: 'Jusbrasil', emUso: false }, { nome: 'Tribunais', emUso: false },
];
type SecaoConfig = 'perfil' | 'integracoes' | 'auditoria';

/** Largura mínima da janela (para a orientação das abas: verticais a partir de 1024px). */
function useLarguraMinima(px: number) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(`(min-width: ${px}px)`);
    const mudar = () => setOk(m.matches);
    mudar();
    m.addEventListener('change', mudar);
    return () => m.removeEventListener('change', mudar);
  }, [px]);
  return ok;
}

function Settings({o}:{o:Office}){
  const qc=useQueryClient();
  const perfil=useQuery({queryKey:['settings-profile',o.user.id],queryFn:async()=>{const [p,r]=await Promise.all([supabase.from('profiles').select('nome,cargo').eq('id',o.user.id).single(),supabase.from('user_roles').select('role').eq('user_id',o.user.id)]);if(p.error||r.error)throw new Error('Não foi possível carregar o perfil.');return {...p.data,roles:r.data.map(x=>x.role)};}});
  const data=perfil.data;
  const allowed=data?.roles.some(r=>r==='advogada_senior'||r==='admin')??false;
  const [secao,setSecao]=useState<SecaoConfig>('perfil');
  const largo=useLarguraMinima(1024);
  // Mesma leitura (mesma chave) do bloco "Integrações preparadas": só para marcar a aba quando a conferência falha.
  const prontidao=useProntidaoIntegracoes(o.user.id);
  const aba='gap-2 [&_svg]:size-4 lg:h-9 lg:justify-start lg:px-3';
  return (
    <Tabs value={secao} onValueChange={v=>setSecao(v as SecaoConfig)} orientation={largo?'vertical':'horizontal'} className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="min-w-0 lg:sticky lg:top-[calc(var(--header-h)+1.5rem)]">
        <div>
          {/* No celular as três abas quebram linha em vez de rolar: nenhuma fica escondida fora da tela. */}
          <TabsList aria-label="Seções das configurações" className="h-auto max-w-full flex-wrap justify-start gap-y-1 lg:h-auto lg:w-full lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-0.5 lg:border-0 lg:bg-transparent lg:p-0">
            <TabsTrigger value="perfil" className={aba}><UserRound aria-hidden/>Perfil e segurança</TabsTrigger>
            <TabsTrigger value="integracoes" className={aba}>
              <Plug aria-hidden/>Integrações
              {prontidao.isError&&<><AlertTriangle aria-hidden className="text-destructive"/><span className="sr-only"> (falha ao conferir as credenciais)</span></>}
            </TabsTrigger>
            <TabsTrigger value="auditoria" className={aba}><ScrollText aria-hidden/>Log de auditoria</TabsTrigger>
          </TabsList>
        </div>
      </div>
      <div className="min-w-0">
        <TabsContent value="perfil" forceMount className="mt-0 data-[state=inactive]:hidden">
          <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Bloco titulo="Meu perfil" icone={UserRound}>
              <div className="p-4">
                {data?<ProfileForm key={data.nome+data.cargo} o={o} nome={data.nome} cargo={data.cargo} onSaved={()=>Promise.all([qc.invalidateQueries({queryKey:['settings-profile']}),qc.invalidateQueries({queryKey:['perfil']})])}/>
                  :perfil.isError?<div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive-soft-foreground">Não foi possível carregar o perfil.<Button size="sm" variant="outline" disabled={perfil.isFetching} onClick={()=>void perfil.refetch()}><RefreshCw className={perfil.isFetching?'animate-spin':''}/>Tentar novamente</Button></div>
                  :<p role="status" className="text-sm text-muted-foreground">Carregando perfil…</p>}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t bg-surface-subtle px-4 py-3 text-xs text-muted-foreground">
                <LockKeyhole aria-hidden="true" className="size-4 shrink-0"/>
                <span>Permissões:</span>
                {data?data.roles.length?data.roles.map(r=><Badge key={r} variant="secondary" title={r}>{ROTULO_PAPEL[r]??r}</Badge>):<span>nenhuma</span>:<span>{perfil.isError?'indisponíveis':'Carregando'}</span>}
                <span>· Não editáveis pelo perfil</span>
              </div>
            </Bloco>
            <Bloco titulo="Segurança documental" icone={ShieldCheck}>
              <ul className="divide-y text-sm">
                <li className="px-4 py-3"><span className="font-medium">1 Start:</span> <span className="text-muted-foreground">originais preservados</span> · <span className="font-medium">3 Upload:</span> <span className="text-muted-foreground">cópias finais separadas</span></li>
                <li className="px-4 py-3 text-muted-foreground">Documentos privados, com acesso restrito ao proprietário do caso.</li>
                <li className="px-4 py-3"><span className="font-medium">Auditoria humana:</span> <span className="text-muted-foreground">advogado júnior ou sênior</span> · <span className="font-medium">Confirmação de protocolo:</span> <span className="text-muted-foreground">advogada sênior</span>.</li>
              </ul>
            </Bloco>
          </div>
        </TabsContent>

        <TabsContent value="integracoes" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden">
          <Bloco titulo="Serviços do sistema" icone={Plug} acoes={<Button asChild variant="outline" size="sm"><Link to="/integracoes">Ver o estado real em Integrações<ArrowRight/></Link></Button>}>
            <div className="space-y-2 p-4">
              {/* Texto inteiro e quebrável (o selo de estado corta em uma linha e estourava a largura no celular). */}
              <p className="text-sm">Envios pelo WhatsApp (UltraMsg), leituras do ProJuris, pastas no Google Drive e consultas na Google Agenda são reais, não simulações. O estado de cada serviço, lido do servidor, fica em Integrações.</p>
              <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
                <p className="flex items-center gap-2"><CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success"/>Login, casos e documentos privados: Lovable Cloud</p>
                <p className="flex items-center gap-2"><CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success"/>Análises e minutas: Lovable AI</p>
              </div>
            </div>
          </Bloco>
          <Integrations userId={o.user.id}/>
          <ConexaoN8n/>
          <Bloco titulo="Outros serviços" icone={Plug}>
            {/* Linhas finas entre os serviços (fundo da borda aparecendo entre células brancas), sem cartão dentro do bloco. */}
            <ul className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-3">
              {OUTROS_SERVICOS.map(s=>(
                <li key={s.nome} className="flex min-w-0 flex-col gap-1 bg-card px-4 py-3">
                  <h3 className="text-sm font-semibold" translate="no">{s.nome}</h3>
                  {s.emUso ? <EstadoServico estado="nao-verificado" rotulo="Em uso · estado em Integrações" className="font-normal"/> : <EstadoServico estado="desconectado" rotulo="Não conectado" className="font-normal"/>}
                </li>
              ))}
            </ul>
          </Bloco>
        </TabsContent>

        <TabsContent value="auditoria" forceMount className="mt-0 data-[state=inactive]:hidden">
          <LogAuditoria allowed={allowed}/>
        </TabsContent>
      </div>
    </Tabs>
  );
}

function ProfileForm({o,nome,cargo,onSaved}:{o:Office;nome:string;cargo:string;onSaved:()=>Promise<unknown>}){
  const [name,setName]=useState(nome);const [job,setJob]=useState(cargo);
  const alterado=name.trim()!==nome.trim()||job.trim()!==(cargo??'').trim();
  // Sair da tela com o perfil alterado e não salvo pede confirmação (mesmo aviso da Produção, Auditoria e Protocolo).
  useAvisoSemSalvar(alterado);
  return <form className="grid gap-x-4 gap-y-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();action('Salvar perfil',async()=>{const {error}=await supabase.from('profiles').update({nome:name.trim(),cargo:job.trim()}).eq('id',o.user.id);if(error)throw error;await onSaved();});}}>
    <label className="flex flex-col gap-1.5 text-xs font-medium">Nome completo<Input aria-label="Nome do perfil" name="nome" autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required/></label>
    <label className="flex flex-col gap-1.5 text-xs font-medium">Cargo informativo<Input aria-label="Cargo informativo" name="cargo" autoComplete="organization-title" value={job} onChange={e=>setJob(e.target.value)}/></label>
    <label className="flex flex-col gap-1.5 text-xs font-medium sm:col-span-2">E-mail<Input type="email" className="bg-surface-subtle text-muted-foreground" value={o.user.email??''} readOnly aria-describedby="perfil-email-dica"/><span id="perfil-email-dica" className="text-2xs font-normal text-muted-foreground">E-mail de acesso ao sistema; não muda por aqui.</span></label>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2">
      <Button type="submit" disabled={!name.trim()||o.busy}><Save/>Salvar perfil</Button>
      <span aria-live="polite">{alterado&&<span className="inline-flex items-center gap-1.5 text-xs font-medium text-pending-foreground"><span aria-hidden className="size-1.5 rounded-full bg-pending-strong"/>Alterações não salvas</span>}</span>
    </div>
  </form>;
}
