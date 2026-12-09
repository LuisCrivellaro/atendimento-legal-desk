import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowUpRight, Check, FileText, Link2, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { attendanceProcesses, savedDate } from '@/lib/attendance-projuris';
import { dataHoraCurta } from '@/lib/atendimento';
import type { Conversa } from '@/lib/mock-data';
import type { OfficeCase } from '@/lib/office';
import { rotuloEvento } from '@/lib/assessor';
import { lerProjurisDaConversa, vincularProjurisConversa } from '@/lib/projuris-conversa.functions';
import type { PainelProjuris, ProcessoPainel, SugestaoVinculo } from '@/lib/projuris/painel-conversa';
import type { EventoProcessual } from '@/lib/atendimento/eventos-processuais';
import { TextoExpansivel } from './blocos';
import { ConferenciaCadastroProjuris } from './conferencia-projuris';

// Aba "ProJuris" do painel do cliente. Desde 08/12/2026 (A18) mostra primeiro o que a cópia do ProJuris guardada no
// MANAGER ADV tem para esta conversa (cadastro vinculado, processos, últimos andamentos e a hora de cada leitura) e as
// audiências e perícias registradas; depois, separados, os registros lançados no próprio MANAGER ADV. A cópia só
// aparece para a advogada sênior e a administração (regra de acesso do banco, que não mudou).
export function AttendanceProjuris({ c, work, loading, error, refresh }: {
  c: Conversa; work: OfficeCase; loading: boolean; error: boolean; refresh: () => Promise<unknown>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const ler = useServerFn(lerProjurisDaConversa);
  const copia = useQuery({ queryKey: ['projuris-conversa', c.id], queryFn: () => ler({ data: { casoId: c.id } }), staleTime: 60_000, retry: 1 });
  const processes = attendanceProcesses(c, work);
  const movements = work.movements ?? [];
  const reload = async () => {
    setRefreshing(true); setRefreshError(false);
    try { await Promise.all([refresh(), copia.refetch({ throwOnError: true })]); } catch { setRefreshError(true); } finally { setRefreshing(false); }
  };
  return (
    <div className="divide-y text-xs">
      <section className="space-y-1.5 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="section-title">ProJuris</h3>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" aria-label="Atualizar dados do cliente" title="Ler de novo a cópia do ProJuris e os registros locais" disabled={loading || refreshing || copia.isFetching} onClick={reload}>
            <RefreshCw className={refreshing || copia.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
          </Button>
        </div>
        <p className="text-sm font-medium">{c.nome}</p>
        <p className="tabular-nums text-muted-foreground">{c.cpf} · {c.atendimento}</p>
        {refreshError && <p role="alert" className="text-destructive">Não foi possível atualizar tudo. Tente novamente.</p>}
      </section>
      <CopiaProjuris casoId={c.id} consulta={copia} />
      {/* A23: conferência ao vivo pelo CPF para quem lê a cópia, enquanto não há vínculo confirmado. */}
      {copia.data && copia.data.situacao !== 'sem_permissao' && !(copia.data.situacao === 'ok' && copia.data.vinculo?.status === 'confirmado') && <ConferenciaCadastroProjuris c={c} />}
      <EventosRegistrados eventos={c.agenteAna?.eventosProcessuais ?? []} numeros={copia.data?.situacao === 'ok' ? Object.fromEntries(copia.data.processos.flatMap(p => p.numero ? [[p.codigo, p.numero]] : [])) : {}} />
      <section className="space-y-1.5 px-4 pt-4">
        <h3 className="section-title">Registros do MANAGER ADV</h3>
        <p className="text-muted-foreground">Processos e andamentos lançados ou importados no MANAGER ADV. Esta parte não consulta o ProJuris.</p>
      </section>
      {loading ? <p className="px-4 py-4 text-muted-foreground">Carregando registros do cliente…</p>
        : error ? <p role="alert" className="px-4 py-4 text-destructive">Não foi possível carregar os registros locais. Tente novamente.</p>
        : <>
          <dl className="grid grid-cols-3 divide-x">
            <div className="px-3 py-3"><dt className="text-muted-foreground">Processos</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{processes.length}</dd></div>
            <div className="px-3 py-3"><dt className="text-muted-foreground">Andamentos</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{movements.length}</dd></div>
            <div className="px-3 py-3"><dt className="text-muted-foreground">Prazos abertos</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{movements.filter(m => m.prazo && !m.concluido).length}</dd></div>
          </dl>
          <section className="space-y-3 px-4 py-4">
            <h3 className="section-title">Processos e andamentos</h3>
            {!processes.length && <p className="text-muted-foreground">Nenhum processo registrado para esta conversa.</p>}
            {processes.map(p => (
              <details key={p.cnj} open className="border-b pb-3 last:border-b-0 last:pb-0">
                <summary className="cursor-pointer rounded-sm font-mono leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{p.cnj}</summary>
                <div className="space-y-2 pt-2">
                  <p className="text-muted-foreground">{p.vara || 'Vara não informada'}</p>
                  <p>{p.status || 'Status não informado'}</p>
                  {p.homologado !== undefined && <p className={p.homologado ? 'text-success-soft-foreground' : 'text-muted-foreground'}>{p.homologado ? 'Homologado' : 'Não homologado'}</p>}
                  {!p.movements.length && <p className="text-muted-foreground">Nenhum andamento registrado.</p>}
                  <ol className="space-y-3">
                    {p.movements.map(m => (
                      <li key={m.id} className="space-y-1 border-l pl-3">
                        <p className="tabular-nums text-muted-foreground">{savedDate(m.data)}{m.tipo ? ` · ${m.tipo}` : ''}</p>
                        <TextoExpansivel texto={m.texto} linhas={4} className="leading-relaxed" />
                        {m.eventoData && <p>Evento: {rotuloEvento(m.eventoData)}</p>}
                        {m.prazo && <p className={m.concluido ? 'text-success-soft-foreground' : 'text-pending-foreground'}>Prazo: {savedDate(m.prazo)}{m.fatal ? ' · fatal' : ''}</p>}
                        <p className={m.concluido ? 'text-success-soft-foreground' : 'text-muted-foreground'}>{m.concluido ? 'Providência concluída' : 'Providência pendente'}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </details>
            ))}
          </section>
          <section className="space-y-3 px-4 py-4">
            <h3 className="section-title">Informações do caso</h3>
            <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2">
              <dt className="text-muted-foreground">Área</dt><dd>{work.area || 'Não informada'}</dd>
              <dt className="text-muted-foreground">Tribunal</dt><dd>{work.tribunal || 'Não informado'}</dd>
              <dt className="text-muted-foreground">Classe</dt><dd>{work.classe || 'Não informada'}</dd>
              <dt className="text-muted-foreground">Protocolo</dt><dd>{work.recibo || 'Não registrado'}</dd>
              <dt className="text-muted-foreground">Data</dt><dd>{savedDate(work.protocoloData)}</dd>
            </dl>
          </section>
          <section className="space-y-2 px-4 py-4">
            <h3 className="section-title">Arquivos locais ({work.arquivos?.length ?? 0})</h3>
            {work.arquivos?.length
              ? work.arquivos.map(f => <p key={f.id} className="flex items-start gap-2"><FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /><span>{f.nome}</span></p>)
              : <p className="text-muted-foreground">Nenhum arquivo salvo neste caso.</p>}
          </section>
          <div className="space-y-2 px-4 py-4">
            <Button asChild variant="outline" className="w-full"><Link to="/andamentos">Abrir Andamentos<ArrowUpRight className="size-3.5" /></Link></Button>
            <Button asChild variant="link" className="h-auto w-full p-0 text-xs"><Link to="/integracoes">Ver conexão com o ProJuris<ArrowUpRight className="size-3" /></Link></Button>
          </div>
        </>}
    </div>
  );
}

function CopiaProjuris({ casoId, consulta }: { casoId: string; consulta: { data?: PainelProjuris | undefined; isLoading: boolean; isError: boolean } }) {
  const p = consulta.data;
  return (
    <section aria-label="Dados da cópia do ProJuris" className="space-y-3 px-4 py-4">
      <h3 className="section-title">Cadastro no ProJuris</h3>
      {consulta.isLoading ? <p className="text-muted-foreground">Lendo a cópia do ProJuris…</p>
        : consulta.isError || !p ? <p role="alert" className="text-destructive">Não foi possível ler a cópia do ProJuris. Tente novamente.</p>
        : p.situacao === 'sem_permissao' ? <p className="text-muted-foreground">Os dados do ProJuris aparecem só para a advogada sênior e a administração.</p>
        : p.situacao === 'sem_copia' ? <p className="text-muted-foreground">A cópia do ProJuris ainda não foi lida nesta conta. Ela é lida ao abrir Clientes (carteira ProJuris).</p>
        : <>
          <p className="tabular-nums text-muted-foreground">Lista de clientes lida do ProJuris em {dataHoraCurta(p.copiaEm) || 'data não registrada'}.</p>
          {!p.vinculo
            ? p.sugestao ? <Sugestao casoId={casoId} sugestao={p.sugestao} /> : <p>Sem vínculo com o ProJuris. Nenhum cadastro único tem o CPF ou o telefone principal desta conversa.</p>
            : <>
              {p.vinculo.status === 'pendente'
                ? <p className="text-pending-foreground">Vínculo pendente: {p.vinculo.nome} (código {p.vinculo.codigoPessoa}), encontrado pelo CPF {p.vinculo.cpfMascarado}. Confirme no aviso “Vínculo pendente” da conversa.</p>
                : <p>Vínculo confirmado {p.vinculo.origem === 'cpf' ? 'pelo CPF' : 'pelo telefone'}{p.vinculo.confirmadoEm ? ` em ${dataHoraCurta(p.vinculo.confirmadoEm)}` : ''}.</p>}
              {p.pessoaAusente
                ? <p role="alert" className="text-destructive">O cadastro vinculado (código {p.vinculo.codigoPessoa}) não está na cópia atual do ProJuris. Confira no ProJuris.</p>
                : p.pessoa && <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2">
                  <dt className="text-muted-foreground">Nome</dt><dd>{p.pessoa.nome}</dd>
                  <dt className="text-muted-foreground">Código</dt><dd className="tabular-nums">{p.pessoa.codigo}</dd>
                  <dt className="text-muted-foreground">CPF</dt><dd className="tabular-nums">{p.pessoa.cpfMascarado ?? 'Não informado'}</dd>
                  <dt className="text-muted-foreground">Telefone</dt><dd className="tabular-nums">{p.pessoa.telefone ?? 'Não informado'}</dd>
                  <dt className="text-muted-foreground">E-mail</dt><dd className="break-all">{p.pessoa.email ?? 'Não informado'}</dd>
                  <dt className="text-muted-foreground">Cidade</dt><dd>{p.pessoa.cidade ?? 'Não informada'}</dd>
                  {!p.pessoa.habilitado && <><dt className="text-muted-foreground">Situação</dt><dd className="text-pending-foreground">Cadastro desabilitado no ProJuris</dd></>}
                </dl>}
              {p.vinculo.status === 'confirmado' && <ProcessosCopia processos={p.processos} />}
            </>}
        </>}
    </section>
  );
}

function ProcessosCopia({ processos }: { processos: ProcessoPainel[] }) {
  if (!processos.length) return <p className="text-muted-foreground">Nenhum processo deste cadastro na cópia do ProJuris.</p>;
  return (
    <div className="space-y-3">
      <h4 className="font-medium">Processos no ProJuris ({processos.length})</h4>
      {processos.map(p => (
        <details key={p.codigo} open className="border-b pb-3 last:border-b-0 last:pb-0">
          <summary className="cursor-pointer rounded-sm font-mono leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{p.numero ?? `Código ${p.codigo}`}</summary>
          <div className="space-y-1.5 pt-2">
            {(p.orgao || p.vara) && <p className="text-muted-foreground">{[p.orgao, p.vara].filter(Boolean).join(' · ')}</p>}
            {p.assunto && <p>{p.assunto}</p>}
            <p>{p.situacao ?? 'Situação não informada'}{p.segredoJustica ? ' · segredo de justiça' : ''}</p>
            <p className="tabular-nums text-muted-foreground">{p.lidoEm ? `Andamentos lidos do ProJuris em ${dataHoraCurta(p.lidoEm)}` : 'Andamentos ainda não lidos do ProJuris'}</p>
            {p.falhaLeitura && <p role="alert" className="text-pending-foreground">A última leitura dos andamentos falhou; o monitor tenta de novo.</p>}
            {p.andamentos.length > 0 && <ol className="space-y-2 pt-1">
              {p.andamentos.map((a, i) => (
                <li key={`${a.data}-${i}`} className="space-y-1 border-l pl-3">
                  <p className="tabular-nums text-muted-foreground">{a.data}{a.hora ? ` · ${a.hora}` : ''}{a.tipo ? ` · ${a.tipo}` : ''}</p>
                  <TextoExpansivel texto={a.descricao} linhas={4} className="leading-relaxed" />
                </li>
              ))}
            </ol>}
            {p.lidoEm && !p.andamentos.length && <p className="text-muted-foreground">Nenhum andamento público na última leitura.</p>}
          </div>
        </details>
      ))}
      <p className="text-muted-foreground">Andamentos marcados como privados no ProJuris não aparecem aqui.</p>
    </div>
  );
}

const ESTADO_EVENTO: Record<EventoProcessual['estado'], string> = {
  rascunho: 'Aviso ao cliente em revisão',
  comunicado: 'Cliente avisado',
  redesignado: 'Redesignada',
  cancelado: 'Cancelada',
};

function EventosRegistrados({ eventos, numeros }: { eventos: EventoProcessual[]; numeros: Record<number, string> }) {
  if (!eventos.length) return null;
  return (
    <section aria-label="Audiências e perícias registradas" className="space-y-2 px-4 py-4">
      <h3 className="section-title">Audiências e perícias</h3>
      <ul className="space-y-2">
        {eventos.map(e => (
          <li key={e.chave} className="space-y-0.5 border-l pl-3">
            <p className="font-medium">{e.tipo === 'audiencia' ? 'Audiência' : `Perícia${e.tipoPericia ? ` ${e.tipoPericia}` : ''}`}{e.data ? ` · ${e.data}` : ' · data não registrada'}{e.hora ? ` às ${e.hora}` : ''}</p>
            <p className="text-muted-foreground">{ESTADO_EVENTO[e.estado]}{e.comunicadoEm ? ` em ${dataHoraCurta(e.comunicadoEm)}` : ''} · {numeros[e.codigoProcesso] ? `processo ${numeros[e.codigoProcesso]}` : `processo de código ${e.codigoProcesso} no ProJuris`}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Sugestao({ casoId, sugestao }: { casoId: string; sugestao: SugestaoVinculo }) {
  const vincular = useServerFn(vincularProjurisConversa);
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [busy, setBusy] = useState(false);
  const origem = sugestao.origem === 'cpf' ? `pelo CPF da conversa (${sugestao.cpfMascarado})` : 'pelo telefone da conversa, que é o principal do cadastro';
  async function executar() {
    setBusy(true);
    try {
      await vincular({ data: { casoId, codigoPessoa: sugestao.codigo } });
      toast.success('Vínculo com o ProJuris confirmado.');
      setAberto(false);
    } catch (e) { toast.error((e as Error).message); }
    finally {
      setBusy(false);
      await Promise.all([qc.invalidateQueries({ queryKey: ['projuris-conversa', casoId] }), qc.invalidateQueries({ queryKey: ['casos'] })]);
    }
  }
  return (
    <div className="space-y-2">
      <p>Sem vínculo com o ProJuris. Cadastro encontrado {origem}: <b>{sugestao.nome}</b> (código {sugestao.codigo}).</p>
      <Button size="sm" variant="outline" onClick={() => setAberto(true)}><Link2 />Vincular cadastro</Button>
      <Dialog open={aberto} onOpenChange={v => { if (!busy) setAberto(v); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vincular ao cadastro do ProJuris?</DialogTitle>
            <DialogDescription>Cadastro encontrado {origem}. Confira se é a mesma pessoa da conversa.</DialogDescription>
          </DialogHeader>
          <p className="text-sm"><b>{sugestao.nome}</b><br />Código no ProJuris: {sugestao.codigo}</p>
          <p className="text-sm text-muted-foreground">Com o vínculo, este cadastro passa a valer para a consulta processual e para os avisos de audiência e perícia desta conversa. Nada é enviado ao cliente agora.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setAberto(false)}>Cancelar</Button>
            <Button disabled={busy} onClick={executar}>{busy ? <Loader2 className="animate-spin" /> : <Check />}Vincular</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
