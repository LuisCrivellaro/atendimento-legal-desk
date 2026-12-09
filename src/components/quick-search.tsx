import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Search, ArrowUpRight, Loader2, Keyboard, PanelLeft, UserRound } from 'lucide-react';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { useSidebar } from '@/components/ui/sidebar';
import { AtalhosTeclado } from '@/components/atalhos-teclado';
import { navegacaoVisivel, teclaModificadora } from '@/components/navegacao';
import { clientsQuery } from '@/lib/clients-query';
import { matchesClient, normalizeSearch } from '@/lib/clients';

/**
 * Busca rápida como paleta de comandos (componentes de 01/12/2026). Referências: "Command Menu with Global Search" de
 * Ephraim Duncan no 21st.dev (https://21st.dev/@ephraimduncan/components/command-menu-04, MIT) e o Command do shadcn,
 * reescritos sobre o `cmdk` que o projeto já tinha. Mantém tudo o que a busca antiga fazia (cliente por nome, CPF, RG,
 * celular, petição, protocolo ou CNJ, levando à ficha em Clientes) e acrescenta ir para qualquer página e duas ações.
 * Atalho: Ctrl/⌘+K em qualquer tela, menos no Atendimento, onde Ctrl+K continua buscando conversas (atalho de antes).
 */
export function QuickSearch({ podeContencioso = false, soConversas = false }: { podeContencioso?: boolean; soConversas?: boolean }) {
  const [open, setOpen] = useState(false);
  const [atalhos, setAtalhos] = useState(false);
  const [term, setTerm] = useState('');
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { toggleSidebar } = useSidebar();
  const noAtendimento = path === '/atendimento';
  // A11: a busca de clientes é da equipe dos casos; a atendente busca as conversas no próprio Atendimento.
  const query = useQuery({ ...clientsQuery(), enabled: open && !soConversas });
  const results = (query.data?.clients ?? []).filter((c) => matchesClient(c, term));
  const termo = normalizeSearch(term);
  const paginas = navegacaoVisivel(podeContencioso, soConversas).flatMap((g) => g.items.map((i) => ({ ...i, grupo: g.label })));
  const paginasVisiveis = termo ? paginas.filter((p) => normalizeSearch(`${p.title} ${p.grupo ?? ''}`).includes(termo)) : paginas;

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      const campo = !!alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (noAtendimento || e.defaultPrevented) return;
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (e.key === '?' && !campo && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setAtalhos(true);
      }
    };
    // O menu da pessoa (rodapé do menu lateral) também abre a lista de atalhos.
    const abrirAtalhos = () => setAtalhos(true);
    window.addEventListener('keydown', aoTeclar);
    window.addEventListener('manager:atalhos', abrirAtalhos);
    return () => { window.removeEventListener('keydown', aoTeclar); window.removeEventListener('manager:atalhos', abrirAtalhos); };
  }, [noAtendimento]);

  const fechar = () => { setOpen(false); setTerm(''); };
  const ir = (to: string, search?: Record<string, string>) => { fechar(); void navigate({ to, ...(search ? { search } : {}) } as never); };
  const mod = teclaModificadora();

  return (
    <>
      {/* Campo de busca do Váltrio (sx-search): abre a paleta. Abaixo de 1024px, com o menu aberto, a trilha e o campo
          não cabiam juntos (Andamentos processuais a 768px), então ali fica só o ícone. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="sx-search size-10 flex-none justify-center px-0 max-lg:pointer-coarse:size-11 lg:h-[42px] lg:w-full lg:max-w-[440px] lg:flex-1 lg:justify-start lg:px-3"
        aria-label="Abrir busca rápida"
        aria-keyshortcuts={noAtendimento ? undefined : 'Control+K Meta+K'}
      >
        <Search aria-hidden className="size-4 flex-none" />
        <span className="hidden min-w-0 flex-1 truncate lg:inline">Buscar cliente, CPF, processo…</span>
        {!noAtendimento && <span aria-hidden className="hidden items-center gap-0.5 xl:inline-flex"><Kbd>{mod}</Kbd><Kbd>K</Kbd></span>}
      </button>
      <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : fechar())}>
        <DialogContent className="top-[12vh] max-w-2xl translate-y-0 gap-0 overflow-hidden p-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:slide-in-from-top-2">
          <DialogTitle className="sr-only">Busca rápida</DialogTitle>
          <Command shouldFilter={false} loop className="rounded-lg">
            <CommandInput
              autoFocus
              value={term}
              onValueChange={setTerm}
              aria-label="Busca rápida"
              placeholder="Cliente, CPF, RG, celular, processo ou página…"
              className="h-12 pr-8 text-sm"
              spellCheck={false}
            />
            <CommandList className="max-h-[min(60vh,32rem)] p-1">
              {paginasVisiveis.length > 0 && (
                <CommandGroup heading="Páginas">
                  {paginasVisiveis.map((p) => (
                    <CommandItem key={p.url} value={`pagina ${p.url}`} onSelect={() => ir(p.url)} className="gap-3 py-2">
                      <p.icon className="text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{p.title}</span>
                      {p.grupo && <span className="text-2xs text-muted-foreground">{p.grupo}</span>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandSeparator className="my-1" />
              <CommandGroup heading="Clientes">
                {query.isPending ? (
                  <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Buscando clientes…</p>
                ) : query.isError ? (
                  <p role="alert" className="px-2 py-3 text-sm text-destructive-soft-foreground">Busca de clientes indisponível. Feche e tente de novo.</p>
                ) : !results.length ? (
                  <p className="px-2 py-3 text-sm text-muted-foreground">Nenhum cliente encontrado. Tente o CPF, o celular ou o número do processo.</p>
                ) : (
                  results.slice(0, 30).map((c) => (
                    <CommandItem key={c.id} value={`cliente ${c.id}`} onSelect={() => ir('/clientes', { clientId: c.id })} className="gap-3 py-2">
                      <UserRound className="text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{c.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{c.cpf || 'CPF não informado'} · {c.phone || 'Celular não informado'} · {c.cases.length} caso(s)</span>
                      </span>
                      <ArrowUpRight className="text-muted-foreground" />
                    </CommandItem>
                  ))
                )}
              </CommandGroup>
              {!termo && (
                <>
                  <CommandSeparator className="my-1" />
                  <CommandGroup heading="Ações">
                    <CommandItem value="acao atalhos" onSelect={() => { fechar(); setAtalhos(true); }} className="gap-3 py-2">
                      <Keyboard className="text-muted-foreground" /><span className="flex-1">Atalhos de teclado</span><Kbd>?</Kbd>
                    </CommandItem>
                    <CommandItem value="acao menu" onSelect={() => { fechar(); toggleSidebar(); }} className="gap-3 py-2">
                      <PanelLeft className="text-muted-foreground" /><span className="flex-1">Recolher ou abrir o menu lateral</span><Kbd>{mod}</Kbd><Kbd>B</Kbd>
                    </CommandItem>
                  </CommandGroup>
                </>
              )}
            </CommandList>
            <div className="flex items-center gap-3 border-t px-3 py-2 text-2xs text-muted-foreground" aria-hidden>
              <span className="inline-flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> escolher</span>
              <span className="inline-flex items-center gap-1"><Kbd>Enter</Kbd> abrir</span>
              <span className="inline-flex items-center gap-1"><Kbd>Esc</Kbd> fechar</span>
            </div>
          </Command>
        </DialogContent>
      </Dialog>
      <AtalhosTeclado open={atalhos} onOpenChange={setAtalhos} />
    </>
  );
}
