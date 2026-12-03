// Carteira ProJuris em Clientes (redesenho de 03/12/2026). Estrutura de tabela do Studio Admin
// (https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptada: a barra de busca, a contagem e a paginação
// ficam dentro do próprio cartão da tabela, e o cadastro abre num painel lateral (Sheet do Radix) em vez de um diálogo
// no meio da tela, para a lista continuar à vista. Barra no padrão do "Data Table Toolbar" de Victor Mesquita
// (https://21st.dev/@skovhm/components/data-table-toolbar, MIT), reescrito sem dependência. Mesmos dados, mesma busca,
// mesma paginação e o mesmo link direto `/clientes?clientId=<código>` de antes.
import { useEffect, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Search, RefreshCw, ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { SkeletonTabela } from '@/components/skeletons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Sheet } from '@/components/ui/sheet';
import { listarClientesProjuris } from '@/lib/projuris-clientes.functions';
import type { ClienteProjurisDiretorio } from '@/lib/projuris/diretorio';
import { Empty } from './shared';
import { dataHoraCurta } from '@/lib/atendimento';
import { ProjurisCadastro, useFocoDeRetorno } from './projuris-cadastro';
import { useRouterState } from '@tanstack/react-router';
import { cn } from '@/lib/utils';

/**
 * `ignorarSelecionado`: a página já abriu um cliente do Manager com o mesmo `clientId` (antes a carteira nem aparecia
 * nesse caso); a carteira não abre o cadastro ProJuris por cima dele.
 */
export function ProjurisClientes({ ignorarSelecionado = false }: { ignorarSelecionado?: boolean }) {
  const selecionado = useRouterState({ select: s => new URLSearchParams(s.location.searchStr).get('clientId') });
  const codigoSelecionado = !ignorarSelecionado && selecionado && /^\d+$/.test(selecionado) ? Number(selecionado) : null;
  const [selecionadoFechado, setSelecionadoFechado] = useState<string | null>(null);
  const listar = useServerFn(listarClientesProjuris);
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(0);
  const [aberto, setAberto] = useState<ClienteProjurisDiretorio | null>(null);
  useEffect(() => { const t = setTimeout(() => { setBusca(texto); setPagina(0); }, 300); return () => clearTimeout(t); }, [texto]);
  const q = useQuery({ queryKey: ['projuris-clientes', busca, pagina], queryFn: () => listar({ data: { busca, pagina, atualizar: false } }), placeholderData: keepPreviousData, staleTime: 60000 });
  const [atualizando, setAtualizando] = useState(false);
  const atualizar = async () => { setAtualizando(true); try { await listar({ data: { busca, pagina: 0, atualizar: true } }); setPagina(0); await q.refetch(); } finally { setAtualizando(false); } };
  const d = q.data;
  const paginas = d?.ok ? Math.max(1, Math.ceil(d.total / 50)) : 1;
  // Cadastro aberto: o da linha clicada ou o do link direto (até ser fechado; reabre se o link mudar).
  const codigoAberto = aberto?.codigo ?? ((codigoSelecionado && selecionadoFechado !== selecionado) ? codigoSelecionado : null);
  const foco = useFocoDeRetorno();
  return (
    <section aria-label="Carteira ProJuris" className="superficie min-w-0 overflow-hidden">
      {/* Barra da tabela: busca e atualização do ProJuris dentro do cartão. */}
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <div className="relative min-w-0 flex-1 basis-64 sm:max-w-md">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Buscar no ProJuris" className="pl-9" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Nome, CPF/CNPJ, telefone, e-mail ou cidade…" />
        </div>
        <Button variant="outline" className="ml-auto" onClick={() => void atualizar()} disabled={atualizando || q.isFetching}>
          <RefreshCw className={atualizando ? 'animate-spin' : ''} />Atualizar do ProJuris
        </Button>
      </div>
      {q.isPending ? (
        <SkeletonTabela rotulo="Consultando a base CS.IA…" className="p-3" />
      ) : !d || !d.ok ? (
        <p role="alert" className="m-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">{d && !d.ok ? d.erro : 'Não foi possível consultar o ProJuris.'}</p>
      ) : (
        <>
          {/* Linha de resultado acima da tabela; a contagem do que a busca encontrou vem primeiro. */}
          <p aria-live="polite" className="border-b bg-surface-subtle px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium tabular-nums text-foreground">{d.total} encontrados</span> · {d.totalProjuris} clientes com processos ativos · cadastro desde 01/01/2025 · sincronizado {dataHoraCurta(d.atualizadoEm)}{d.semData > 0 ? ` · ${d.semData} cadastros sem data válida não incluídos` : ''}
          </p>
          {d.erroSync && <p role="alert" className="m-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">{d.erroSync} Dados anteriores preservados.</p>}
          {/* Nome com a coluna mais larga (sem quebrar o nome em três linhas); cidade, documento e telefone sem quebra. */}
          {!d.itens.length ? (
            <div className="flex justify-center px-4 py-8">
              <Empty compacto text="Nenhuma pessoa encontrada no ProJuris." dica={busca ? 'Confira a grafia ou busque pelo CPF/CNPJ, telefone ou e-mail.' : undefined} />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="tabela-dados min-w-[920px]">
                <thead>
                  <tr>
                    {['Nome', 'CPF / CNPJ', 'Telefone / E-mail', 'Cidade', 'Situação', ''].map((h, i) => (
                      <th key={i} scope="col" className={i === 5 ? 'w-28' : undefined}>{h || <span className="sr-only">Ações</span>}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.itens.map(c => (
                    <tr key={c.codigo} className={cn(codigoAberto === c.codigo && 'bg-accent hover:bg-accent')}>
                      <td className="min-w-64 font-medium">
                        {c.nomeExibicao ?? c.nome}
                        <p className="mt-0.5 text-2xs font-normal text-muted-foreground">{c.processosAtivos} {c.processosAtivos === 1 ? 'processo ativo' : 'processos ativos'}{!c.acoes ? ' · Classificação a conferir' : ''}</p>
                        {c.nomePendencia && <p className="mt-0.5 text-2xs font-normal text-pending-foreground">Nome incompleto: {c.nomePendencia}</p>}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">{c.cpfCnpj ?? <span className="text-muted-foreground">Não informado</span>}</td>
                      <td>
                        <div className="flex items-center gap-1 whitespace-nowrap tabular-nums">
                          {c.telefone ?? <span className="text-muted-foreground">Não informado</span>}
                          {c.telefone && <Button size="icon-sm" variant="ghost" className="-my-2 text-muted-foreground hover:text-accent-foreground" title="Copiar telefone" aria-label={`Copiar telefone de ${c.nome}`} onClick={() => void navigator.clipboard.writeText(c.telefone ?? '').then(() => toast.success('Telefone copiado.')).catch(() => toast.error('Não foi possível copiar o telefone.'))}><Copy className="size-3.5" /></Button>}
                        </div>
                        {c.email && <p className="whitespace-nowrap text-2xs text-muted-foreground">{c.email}</p>}
                      </td>
                      <td className="min-w-32">{[c.cidade, c.estado].filter(Boolean).join(' / ') || '—'}</td>
                      <td><Badge variant={c.habilitado ? 'success' : 'secondary'}>{c.habilitado ? 'Habilitado' : 'Desabilitado'}</Badge></td>
                      <td className="text-right">
                        <Button size="sm" variant="outline" aria-label={`Ver dados de ${c.nomeExibicao ?? c.nome}`} aria-haspopup="dialog" onClick={() => setAberto(c)}>Ver dados</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {/* Rodapé do cartão: paginação de 50 em 50, como antes. */}
          <div className="flex items-center justify-end gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
            <Button size="icon-sm" variant="outline" aria-label="Página anterior" disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}><ChevronLeft /></Button>
            <span className="tabular-nums">Página {pagina + 1} de {paginas}</span>
            <Button size="icon-sm" variant="outline" aria-label="Próxima página" disabled={pagina + 1 >= paginas} onClick={() => setPagina(p => p + 1)}><ChevronRight /></Button>
          </div>
        </>
      )}
      <Sheet open={codigoAberto !== null} onOpenChange={v => { if (!v) { setAberto(null); setSelecionadoFechado(selecionado); } }}>
        {codigoAberto !== null && <ProjurisCadastro key={codigoAberto} codigo={codigoAberto} foco={foco} />}
      </Sheet>
    </section>
  );
}
