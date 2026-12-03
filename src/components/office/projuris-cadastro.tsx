// Cadastro ProJuris de um cliente (redesenho de 03/12/2026): abre num painel lateral à direita (Sheet do Radix, padrão de
// detalhe do Studio Admin, https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT) em vez de um diálogo no meio
// da tela, para a lista de clientes continuar à vista. Cabeçalho fixo com o nome e as abas; o conteúdo rola por baixo.
// Mesma leitura, mesmas abas, mesmos campos e a mesma edição confirmada no ProJuris de antes.
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Pencil, Loader2, Save, X, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { obterClienteProjuris, atualizarClienteProjuris } from '@/lib/projuris-clientes.functions';
import { CAMPOS_CADASTRO, CAMPOS_ENDERECO, registroCadastro, colecaoCadastro, type AlteracaoCadastro } from '@/lib/projuris/cadastro';
import { dataCadastro } from '@/lib/projuris/diretorio';
import { cn } from '@/lib/utils';

/**
 * Painel lateral aberto sem `SheetTrigger` (pela URL ou por estado): o Radix só devolve o foco ao gatilho dele, então
 * aqui o painel guarda o controle que estava focado quando abriu (o link ou o botão da linha) e volta para ele ao fechar.
 */
export function useFocoDeRetorno() {
  const origem = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const el = typeof document === 'undefined' ? null : document.activeElement;
      origem.current = el instanceof HTMLElement && el !== document.body ? el : null;
    },
    onCloseAutoFocus: (e: Event) => {
      const el = origem.current;
      if (el?.isConnected) {
        e.preventDefault();
        el.focus();
      }
    },
  };
}
export type FocoDeRetorno = ReturnType<typeof useFocoDeRetorno>;

/** Classes dos painéis laterais de Clientes: largura por tela, sem margem própria e animação de 150–200 ms. */
export const gavetaClasse = (largura: string) =>
  cn('flex w-full flex-col gap-0 p-0 data-[state=closed]:duration-150 data-[state=open]:duration-200', largura);

const rotulo = (s: string) => s.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
function Valor({ valor }: { valor: unknown }) {
  if (valor === null || valor === undefined || valor === '') return <span className="text-muted-foreground">Não informado</span>;
  if (typeof valor === 'boolean') return <>{valor ? 'Sim' : 'Não'}</>;
  if (Array.isArray(valor)) return valor.length ? <div className="space-y-2">{valor.map((v, i) => <div key={i} className="border-l pl-3"><Valor valor={v}/></div>)}</div> : <span className="text-muted-foreground">Nenhum registro</span>;
  if (typeof valor === 'object') {
    const r = registroCadastro(valor);
    if (typeof r['valor'] === 'string') return <>{r['valor']}</>;
    return <dl className="space-y-2">{Object.entries(r).map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{rotulo(k)}</dt><dd className="break-words"><Valor valor={v}/></dd></div>)}</dl>;
  }
  return <>{String(valor)}</>;
}

export function ProjurisCadastro({ codigo, foco }: { codigo: number; foco: FocoDeRetorno }) {
  const ler = useServerFn(obterClienteProjuris);
  const salvar = useServerFn(atualizarClienteProjuris);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['projuris-cadastro', codigo], queryFn: async () => { const r = await ler({ data: { codigo } }); return { ...r, cadastro: registroCadastro(JSON.parse(r.cadastroJson)), processos: (JSON.parse(r.processosJson) as unknown[]).map(registroCadastro) }; }, retry: false });
  const [edicao, setEdicao] = useState<{ titulo: string; alteracao: AlteracaoCadastro } | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  const editar = (titulo: string, alteracao: AlteracaoCadastro) => setEdicao({ titulo, alteracao });
  const comando = (titulo: string, alteracao: AlteracaoCadastro) => <Button size="icon-sm" variant="ghost" className="-my-1.5 shrink-0 text-muted-foreground hover:text-accent-foreground" title={`Editar ${titulo}`} aria-label={`Editar ${titulo}`} disabled={busy} onClick={() => editar(titulo, alteracao)}><Pencil className="size-3.5"/></Button>;
  const telefones = d ? colecaoCadastro(d.cadastro, 'pessoaTelefonesWs', 'pessoaTelefoneWs') : [];
  const emails = d ? colecaoCadastro(d.cadastro, 'pessoaEmailsWs', 'pessoaEmailWs') : [];
  const enderecos = d ? colecaoCadastro(d.cadastro, 'pessoaEnderecosWs', 'pessoaEnderecoWs') : [];
  return (
    <SheetContent side="right" aria-describedby={undefined} onOpenAutoFocus={foco.onOpenAutoFocus} onCloseAutoFocus={foco.onCloseAutoFocus} className={gavetaClasse('sm:max-w-2xl')}>
      <SheetHeader className="space-y-0 border-b px-4 py-4 pr-14 text-left sm:px-6">
        <SheetTitle>{d?.cliente.nomeExibicao ?? 'Cadastro ProJuris'}</SheetTitle>
        {d?.cliente.nomeExibicao && <p className="mt-0.5 text-xs text-muted-foreground">Cadastro ProJuris</p>}
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        {q.isPending ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin"/>Consultando cadastro…</p> : q.error || !d ? <p role="alert" className="flex flex-wrap items-center gap-x-1 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-1.5 text-sm text-destructive-soft-foreground">Não foi possível abrir o cadastro do ProJuris. <Button variant="link" className="h-8 px-1" onClick={() => void q.refetch()}>Tentar novamente</Button></p> : <>
          {edicao && <form className="mb-4 space-y-2 rounded-lg border border-info-border bg-info-soft p-3" onSubmit={e => { e.preventDefault(); if (busy) return; setBusy(true); void (async () => {
            try { await salvar({ data: { codigo, revisao: d.revisao, alteracao: edicao.alteracao } }); setEdicao(null); await Promise.all([qc.invalidateQueries({ queryKey: ['projuris-clientes'] }), qc.invalidateQueries({ queryKey: ['projuris-cadastro', codigo] }), qc.invalidateQueries({ queryKey: ['projuris-nomes-conversas'] })]); toast.success('Alteração confirmada no ProJuris.'); }
            catch (erro) { toast.error(erro instanceof Error ? erro.message : 'Não foi possível confirmar a alteração.'); }
            finally { setBusy(false); }
          })(); }}><label className="block text-xs font-medium text-foreground" htmlFor="projuris-edicao">{edicao.titulo}</label><Input id="projuris-edicao" autoFocus value={edicao.alteracao.valor} type={edicao.alteracao.tipo === 'email' ? 'email' : 'text'} disabled={busy} onChange={e => setEdicao({ ...edicao, alteracao: { ...edicao.alteracao, valor: e.target.value } })}/><div className="flex justify-end gap-2"><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setEdicao(null)}><X/>Cancelar</Button><Button size="sm" disabled={busy}>{busy ? <Loader2 className="animate-spin"/> : <Save/>}Salvar no ProJuris</Button></div></form>}
          <Tabs defaultValue="cadastro">
            <TabsList className="mb-3 h-auto flex-wrap justify-start"><TabsTrigger value="cadastro">Cadastro</TabsTrigger><TabsTrigger value="contatos">Telefones e endereços</TabsTrigger><TabsTrigger value="processos">Processos ({d.processos.length})</TabsTrigger><TabsTrigger value="todos">Demais dados</TabsTrigger></TabsList>
            <TabsContent value="cadastro">
              <dl className="grid gap-x-6 sm:grid-cols-2">
                {Object.entries(CAMPOS_CADASTRO).map(([k, titulo]) => (
                  <div key={k} className="min-w-0 border-b py-2">
                    <dt className="flex min-h-5 items-center justify-between text-2xs text-muted-foreground">{titulo}{comando(titulo, { tipo: 'cadastro', campo: k as keyof typeof CAMPOS_CADASTRO, valor: String(d.cadastro[k] ?? '') })}</dt>
                    <dd className="break-words text-sm"><Valor valor={d.cadastro[k]}/></dd>
                  </div>
                ))}
                <div className="py-2"><dt className="flex min-h-5 items-center text-2xs text-muted-foreground">Cadastrado em</dt><dd className="text-sm tabular-nums">{dataCadastro(d.cadastro['dataInclusao'])?.split('-').reverse().join('/') ?? 'Não informado'}</dd></div>
              </dl>
            </TabsContent>
            <TabsContent value="contatos" className="space-y-5">
              <section>
                <h3 className="section-title mb-1">Telefones</h3>
                {telefones.map((r, i) => { const t = registroCadastro(r['telefone']); return <div key={i} className="flex min-h-10 items-center justify-between border-b py-2 text-sm"><span>{String(t['numeroTelefone'] ?? '')}{r['principal'] === true ? ' · Principal' : ''}</span>{typeof r['codigoPessoaTelefone'] === 'number' && comando('Telefone', { tipo: 'telefone', codigo: r['codigoPessoaTelefone'], valor: String(t['numeroTelefone'] ?? '') })}</div>; })}
                <p className="text-sm text-muted-foreground">{!telefones.length ? String(d.cadastro['telefone'] ?? 'Nenhum telefone cadastrado.') : ''}</p>
              </section>
              <section>
                <h3 className="section-title mb-1">E-mails</h3>
                {emails.map((r, i) => <div key={i} className="flex min-h-10 items-center justify-between border-b py-2 text-sm"><span className="break-all">{String(r['email'] ?? '')}{r['principal'] === true ? ' · Principal' : ''}</span>{typeof r['codigoEmail'] === 'number' && comando('E-mail', { tipo: 'email', codigo: r['codigoEmail'], valor: String(r['email'] ?? '') })}</div>)}
                {!emails.length && <p className="text-sm text-muted-foreground">{String(d.cadastro['email'] ?? 'Nenhum e-mail cadastrado.')}</p>}
              </section>
              <section>
                <h3 className="section-title mb-1">Endereços</h3>
                {enderecos.map((r, i) => { const e = registroCadastro(r['enderecoWs']); return <dl key={i} className="mb-3 grid gap-x-6 gap-y-2 border-b pb-3 sm:grid-cols-2">{Object.entries(CAMPOS_ENDERECO).map(([k, titulo]) => <div key={k} className="min-w-0"><dt className="flex min-h-5 items-center justify-between text-2xs text-muted-foreground">{titulo}{typeof r['codigoPessoaEndereco'] === 'number' && comando(titulo, { tipo: 'endereco', codigo: r['codigoPessoaEndereco'], campo: k as keyof typeof CAMPOS_ENDERECO, valor: String(e[k] ?? '') })}</dt><dd className="text-sm"><Valor valor={e[k]}/></dd></div>)}<div><dt className="flex min-h-5 items-center text-2xs text-muted-foreground">Cidade / Estado</dt><dd className="text-sm"><Valor valor={e['cidadeEndereco']}/> / <Valor valor={e['estadoEndereco']}/></dd></div></dl>; })}
                {!enderecos.length && <p className="text-sm text-muted-foreground">Nenhum endereço cadastrado.</p>}
              </section>
            </TabsContent>
            <TabsContent value="processos">{d.processos.map((p, i) => <details key={i} className="group border-b py-2.5"><summary className="flex cursor-pointer list-none items-start gap-1.5 rounded-md text-sm font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 transition-transform duration-150 group-open:rotate-90"/><span>Processo {String(p['codigoProcesso'])} · <Valor valor={p['situacaoProcesso']}/> · {String(p['assunto'] ?? 'Assunto não informado')}</span></summary><div className="mt-3 pl-5 text-sm"><Valor valor={p}/></div></details>)}</TabsContent>
            <TabsContent value="todos"><div className="text-sm"><Valor valor={d.cadastro}/></div></TabsContent>
          </Tabs>
        </>}
      </div>
    </SheetContent>
  );
}
