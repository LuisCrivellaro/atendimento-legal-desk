// Painel do cliente do Atendimento, menu "Ações da etapa" e dicas (tooltips) da tela.
//
// Redesenho de 03/12/2026 (estrutura do Studio Admin, github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT): painel
// de 20rem à direita da conversa, abas numa faixa de 56px alinhada ao cabeçalho da conversa e conteúdo em seções
// separadas por divisória (sem cartão dentro de cartão). Mesmos dados, ações e textos de antes.
//
// Dicas: um TooltipProvider só para o Atendimento (`ProvedorDicas`), com 250 ms de espera na primeira dica e troca
// imediata entre dicas vizinhas por 300 ms (`skipDelayDuration` do Radix). Comportamento do "Warm Tooltip" do React Bits
// (https://reactbits.dev/micro/warm-tooltip, MIT + Commons Clause): só o comportamento, nenhum código copiado. Antes
// cada dica criava o próprio provider e passar de um ícone para o vizinho esperava de novo.
import { useId, type ReactElement, type ReactNode } from 'react';
import { RefreshCw, Upload, Check, ChevronRight, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { TextoCopiavel } from '@/components/ui/copiar';
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { AnaliseDocumento } from '@/components/analise-documento';
import { ChecklistCorrection } from './checklist-correction';
import { actionLabels, type AttendanceAction } from './attendance-actions';
import { dataHoraCurta, formatarHorarioCliente, type programmed } from '@/lib/atendimento';
import type { Conversa } from '@/lib/mock-data';
import type { OfficeCase } from '@/lib/office';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { etiquetaConversa, etiquetasAcao, type EtiquetaAcao, type TipoCliente } from '@/lib/atendimento/intake-rules';
import { ROTULO_ATENDIMENTO_INICIAL, alternarAtendimentoInicial, temAtendimentoInicial } from '@/lib/atendimento/contato-anne';
import { Checkbox } from '@/components/ui/checkbox';
import { AttendanceProjuris } from './attendance-projuris';
import { ReturnTasks } from './return-tasks';
import { AppointmentControls } from './appointment-controls';
import { SecaoRecolhivel, TextoExpansivel } from './blocos';
import { PastaDrive } from './pasta-drive';
import { ultimoAvisoGravacao } from '@/lib/lgpd';
import { exibicaoEhNumero, nomeSalvoContato, type NomeContatoWhatsApp } from '@/lib/atendimento/nomes-contatos';
import { nomeConfiavel, nomeDoCaso } from '@/lib/atendimento/nome-cliente';

/** Aba do painel do cliente: altura da faixa (56px), sublinhado na cor de ação (6,3:1), largura pelo texto (styles.css). */
const ABA = 'h-full rounded-none border-b-2 border-transparent text-xs font-medium text-muted-foreground transition-colors duration-[var(--motion-quick)] hover:text-foreground focus-visible:ring-inset focus-visible:ring-offset-0 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none';

/** Provedor único das dicas do Atendimento (ver comentário no topo do arquivo). */
/** A07: aviso de gravação registrado pelo servidor quando o link da videochamada saiu com recibo do WhatsApp. */
function AvisoGravacaoConsulta({ c }: { c: Conversa }) {
  const aviso = ultimoAvisoGravacao(c);
  if (!aviso) return <p className="text-xs text-muted-foreground">Aviso de gravação: não registrado. Ele sai com o link da videochamada (ação "Iniciar videochamada").</p>;
  const outraConsulta = aviso.consulta && c.consultaAgendada && aviso.consulta !== c.consultaAgendada;
  return (
    <p className="text-xs text-muted-foreground">
      Aviso de gravação enviado em <span className="tabular-nums text-foreground">{dataHoraCurta(aviso.em)}</span> por {aviso.porNome}, pelo WhatsApp{outraConsulta ? `, para a consulta de ${dataHoraCurta(aviso.consulta!)}` : ''}.
    </p>
  );
}

export function ProvedorDicas({ children }: { children: ReactNode }) {
  return <TooltipProvider delayDuration={250} skipDelayDuration={300}>{children}</TooltipProvider>;
}

/** Dica de um controle. Usa o provider da tela (`ProvedorDicas`); fora dele vale o provider do layout (SidebarProvider). */
export function Hint({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="max-w-72 whitespace-normal">{label}</TooltipContent>
    </Tooltip>
  );
}

export function AttendanceMenu({ open, onOpenChange, c, busy, primary, choose, initialSearch }: {
  open: boolean; onOpenChange: (open: boolean) => void; c: Conversa; busy: boolean;
  primary: AttendanceAction[]; choose: (key: string, content: string) => void; initialSearch: string;
}) {
  const actions = [...primary, ...(Object.keys(actionLabels) as AttendanceAction[]).filter(k => !primary.includes(k))];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-0 overflow-hidden p-0">
        <DialogHeader className="sr-only"><DialogTitle>Ações da etapa</DialogTitle></DialogHeader>
        <Command key={initialSearch}>
          <CommandInput aria-label="Buscar ação" placeholder="Buscar ação…" defaultValue={initialSearch} />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>Nenhuma ação encontrada.</CommandEmpty>
            <CommandGroup heading="Ações desta etapa">
              {actions.map(k => {
                const reason = busy ? 'Aguarde a ação atual' : k === 'retorno' && c.etapa !== 'ativo' ? 'Disponível para cliente ativo' : '';
                return (
                  <CommandItem key={k} value={`${k} ${actionLabels[k]}`} disabled={!!reason} onSelect={() => choose(k, '')}>
                    <ChevronRight />
                    <span className="min-w-0">
                      <span className="block">{k === 'provas' ? 'Pedir lista de provas' : actionLabels[k]}</span>
                      {reason && <span className="block text-xs text-muted-foreground">{reason}</span>}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Etiqueta "Atendimento inicial" (contato-anne.ts): a Anne aplica ao marcar a consulta de um cliente novo; a equipe
 * tira ou põe aqui. Fica só no MANAGER ADV (o UltraMsg não aplica etiquetas do WhatsApp Business).
 */
function EtiquetaAtendimentoInicial({ c, busy, update }: { c: Conversa; busy: boolean; update: (fn: (c: Conversa) => Conversa) => Promise<unknown> }) {
  const id = useId();
  const e = c.atendimentoInicial;
  const consulta = e?.consulta ? formatarHorarioCliente(e.consulta) : '';
  const origem = !e ? 'A Anne aplica quando marca a consulta de um cliente novo.'
    : !e.ativa ? `Retirada pela equipe em ${dataHoraCurta(e.em)}; a Anne não aplica de novo.`
    : e.origem === 'anne' ? `Aplicada pela Anne ao marcar a consulta${consulta ? `: ${consulta}` : ''}.`
    : `Aplicada pela equipe em ${dataHoraCurta(e.em)}.`;
  return (
    <div className="flex items-start gap-2.5">
      <Checkbox id={id} checked={temAtendimentoInicial(c)} disabled={busy} aria-describedby={`${id}-origem`} className="mt-0.5" onCheckedChange={v => { void update(x => alternarAtendimentoInicial(x, v === true)); }} />
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium leading-5">{ROTULO_ATENDIMENTO_INICIAL}</label>
        <p id={`${id}-origem`} className="text-xs text-muted-foreground">{origem} Vale só no MANAGER ADV; no WhatsApp do celular a etiqueta continua manual.</p>
      </div>
    </div>
  );
}

export function AttendanceDetails({ c, nomeExibicao, contato, update, summary, refreshSummary, busy, jobs, updateContract, initialTab = 'cliente', work, loadingRecords, recordsError, refreshRecords }: {
  c: Conversa; nomeExibicao?: string; /** Registro do número na agenda do WhatsApp do escritório. */ contato?: NomeContatoWhatsApp | undefined; update: (fn: (c: Conversa) => Conversa) => Promise<unknown>; summary: string; refreshSummary: () => void;
  busy: boolean; jobs: ReturnType<typeof programmed>; updateContract: () => void; initialTab?: string;
  work: OfficeCase; loadingRecords: boolean; recordsError: boolean; refreshRecords: () => Promise<unknown>;
}) {
  const recebidos = c.documentos.filter(d => d.recebido).length;
  const signedAt = c.timeline.find(t => /contrato assinado/i.test(t.evento))?.data;
  const signedDate = signedAt && (Number.isFinite(Date.parse(signedAt)) && signedAt.includes('T') ? new Date(signedAt).toLocaleDateString('pt-BR') : signedAt);
  const reserva = c.agenteAna?.reservaCalendar;
  // Ordem do painel "Cliente": pendências de retorno, quem é o cliente (com contrato e pasta), resumo, classificação,
  // processos e automações programadas.
  return (
    <aside aria-label="Detalhes do atendimento" className="attendance-painel flex h-full min-h-0 min-w-0 flex-col border-l bg-card">
      <Tabs defaultValue={initialTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <TabsList indicador={false} className="attendance-painel-abas h-14 w-full shrink-0 items-stretch justify-start gap-0 rounded-none border-b bg-transparent p-0">
          <TabsTrigger value="cliente" className={ABA}>Cliente</TabsTrigger>
          <TabsTrigger value="docs" className={ABA}>Documentos</TabsTrigger>
          <TabsTrigger value="consulta" className={ABA} title="Consulta e histórico">Consulta<span className="attendance-aba-extra">&nbsp;e histórico</span></TabsTrigger>
          <TabsTrigger value="projuris" className={ABA}>ProJuris</TabsTrigger>
        </TabsList>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
          <TabsContent value="cliente" className="m-0 divide-y">
            <ReturnTasks c={c} />
            <section className="px-4 py-4">
              <dl aria-label="Dados do cliente" className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 text-sm">
                <dt className="text-xs text-muted-foreground">Nome</dt>
                <dd className="font-medium">
                  {nomeExibicao ?? c.nome}
                  {/* Regra de 10/12/2026 (nomes-contatos.ts): nome salvo na agenda do WhatsApp do escritório ou o número. */}
                  {nomeSalvoContato(contato) ? <span className="block text-xs font-normal text-muted-foreground">Como está salvo no WhatsApp do escritório</span> : exibicaoEhNumero(nomeExibicao ?? '') && <span className="block text-xs font-normal text-muted-foreground">Não salvo no WhatsApp do escritório: aparece o número</span>}
                </dd>
                {/* Outros nomes, só como referência: nenhum deles muda o nome mostrado na lista. */}
                {nomeDoCaso(c) && nomeDoCaso(c) !== nomeExibicao && <>
                  <dt className="text-xs text-muted-foreground">Nome do caso</dt>
                  <dd>{nomeDoCaso(c)}</dd>
                </>}
                {nomeConfiavel(c.nomeInformado?.nome) && nomeConfiavel(c.nomeInformado?.nome) !== nomeExibicao && <>
                  <dt className="text-xs text-muted-foreground">Informado</dt>
                  <dd>{nomeConfiavel(c.nomeInformado?.nome)}<span className="block text-xs text-muted-foreground">Escrito pelo cliente na conversa</span></dd>
                </>}
                {(contato?.perfil || c.nomePerfilWhatsApp) && <>
                  <dt className="text-xs text-muted-foreground">Perfil</dt>
                  <dd className="text-muted-foreground">{contato?.perfil || c.nomePerfilWhatsApp}<span className="block text-xs">Nome público do WhatsApp; só referência</span></dd>
                </>}
                <dt className="text-xs text-muted-foreground">CPF</dt>
                <dd className="tabular-nums"><TextoCopiavel valor={c.cpf} rotulo="CPF" /></dd>
                <dt className="text-xs text-muted-foreground">Telefone</dt>
                <dd className="tabular-nums"><TextoCopiavel valor={c.telefone} rotulo="telefone" /></dd>
                <dt className="text-xs text-muted-foreground">E-mail</dt>
                <dd>{c.email || 'Não informado'}</dd>
                <dt className="text-xs text-muted-foreground">Atendimento</dt>
                <dd className="tabular-nums"><TextoCopiavel valor={c.atendimento} rotulo="código do atendimento" /></dd>
                <dt className="text-xs text-muted-foreground">Contrato</dt>
                <dd className="flex flex-wrap items-center gap-x-1.5">
                  <Hint label="Gerado → Enviado → Visualizado → Assinado">
                    <span className={c.contrato === 'assinado' ? 'text-success-soft-foreground' : 'text-muted-foreground'}>
                      {c.contrato === 'assinado'
                        ? <>Assinado{signedDate ? ` em ${signedDate}` : ''}<Check aria-hidden className="ml-1 inline size-3.5 align-[-2px]" /></>
                        : c.contrato ? c.contrato.charAt(0).toUpperCase() + c.contrato.slice(1) : 'Contrato não gerado'}
                    </span>
                  </Hint>
                  {c.contrato && c.contrato !== 'assinado' && <>
                    <span aria-hidden className="text-muted-foreground">·</span>
                    <Button variant="link" className="h-auto p-0 text-sm" onClick={updateContract}>Atualizar status</Button>
                  </>}
                </dd>
                <dt className="text-xs text-muted-foreground">Pasta</dt>
                <dd className="min-w-0">
                  <PastaDrive c={c} />
                </dd>
              </dl>
            </section>
            <section className="space-y-1.5 px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="section-title">Resumo da IA</h3>
                <Hint label="Atualizar resumo">
                  <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" aria-label="Atualizar resumo da IA" disabled={busy} onClick={refreshSummary}><RefreshCw className="size-3.5" /></Button>
                </Hint>
              </div>
              {/* Prévia de 3 linhas; "Ver mais" só aparece quando o resumo passa disso (antes aparecia sempre). */}
              <TextoExpansivel
                key={summary}
                texto={summary || `${nomeExibicao ?? c.nome} · ${c.documentos.filter(d => !d.recebido).length} documentos pendentes.`}
                rotuloAbrir="Ver mais"
                rotuloFechar="Ver menos"
                className="text-sm leading-relaxed text-graphite-700"
              />
            </section>
            <div className="space-y-3 px-4 py-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">Etiqueta da ação</span>
                <Select value={etiquetaConversa(c)} onValueChange={v => update(x => ({ ...x, etiquetaAcao: v as EtiquetaAcao }))}>
                  <SelectTrigger aria-label="Etiqueta da ação" disabled={busy}><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(etiquetasAcao).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </label>
              <EtiquetaAtendimentoInicial c={c} busy={busy} update={update} />
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">Carteira de agendamento</span>
                <Select value={c.tipoClienteAgenda ?? c.agenteAna?.tipoCliente ?? 'desconhecido'} onValueChange={v => update(x => ({ ...x, tipoClienteAgenda: v as TipoCliente, agenteAna: { ...x.agenteAna, horariosTeste: [], agendaReal: false } }))}>
                  <SelectTrigger aria-label="Carteira de agendamento" disabled={busy}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="desconhecido" disabled>A confirmar</SelectItem>
                    <SelectItem value="novo">Novo cliente · seg–qui</SelectItem>
                    <SelectItem value="cadastrado">Cadastrado · sexta à tarde</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </div>
            <section className="px-4 py-4">
              <h3 className="section-title mb-2">Processos ({c.processos.length})</h3>
              {!c.processos.length && <p className="text-sm text-muted-foreground">Nenhum processo vinculado.</p>}
              {c.processos.length > 0 && (
                <ul className="divide-y">
                  {c.processos.map(p => (
                    <li key={p.cnj} className="space-y-1 py-2.5 text-sm first:pt-0 last:pb-0">
                      <p className="flex items-start gap-1.5 font-mono"><FileText aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /><TextoCopiavel valor={p.cnj} rotulo="número do processo" /></p>
                      <p className="text-muted-foreground">{p.vara}</p>
                      <p>{p.status}</p>
                      <p className={p.homologado ? 'text-success-soft-foreground' : 'text-muted-foreground'}>{p.homologado ? 'Homologado' : 'Não homologado'}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <div className="px-4 py-2">
              <SecaoRecolhivel superficie={false} nivel={3} titulo="Automações" resumo={jobs.length === 1 ? '1 prevista' : `${jobs.length} previstas`}>
                <div className="space-y-2 pb-2">
                  {jobs.map(j => <p key={j.key} className="text-sm text-muted-foreground">{j.title} · previsto para {dataHoraCurta(j.when)}</p>)}
                  {!jobs.length && <p className="text-sm text-muted-foreground">Nenhum lembrete previsto.</p>}
                  {/* A12 (08/12/2026): é previsão feita na tela pelas regras de Automações, não a fila do servidor. */}
                  {jobs.length > 0 && <p className="text-xs text-muted-foreground">Previsão pelas regras de Automações. Quem envia é a rotina do servidor, que confere antes se pode enviar; o que foi enviado aparece na conversa.</p>}
                </div>
              </SecaoRecolhivel>
            </div>
          </TabsContent>
          <TabsContent value="docs" className="m-0 space-y-4 p-4">
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="section-title">Checklist</h3>
                <span className="text-xs tabular-nums text-muted-foreground">{recebidos} de {c.documentos.length} recebidos</span>
              </div>
              <Progress value={c.documentos.length ? recebidos / c.documentos.length * 100 : 0} className="h-1" />
            </div>
            <ChecklistCorrection c={c} update={update} />
            <AnaliseDocumento key={c.id} c={c} update={update} />
          </TabsContent>
          <TabsContent value="consulta" className="m-0 divide-y">
            {(c.consultaAgendada || reserva) && (
              <div className="space-y-3 px-4 py-4">
                <AppointmentControls c={c} />
                {reserva?.meetUrl && <a href={reserva.meetUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-primary underline underline-offset-2">Entrar no Google Meet</a>}
                <AvisoGravacaoConsulta c={c} />
                {reserva && (
                  <section aria-label="Reserva Google Calendar" className="space-y-1">
                    <h3 className="text-sm font-semibold text-success-soft-foreground">Consulta confirmada · Google Calendar</h3>
                    <p className="text-sm">{formatarHorarioCliente(reserva.inicio)}</p>
                    {reserva.url && <a className="text-sm text-primary underline underline-offset-2" href={reserva.url} target="_blank" rel="noreferrer">Abrir compromisso</a>}
                  </section>
                )}
              </div>
            )}
            {c.consulta ? (
              <div className="space-y-4 px-4 py-4">
                {/* A12 (08/12/2026): o tocador não tocava nada (não há gravação guardada aqui; a consulta é gravada no Plaud). */}
                {c.consulta.duracao && <p className="text-sm text-muted-foreground">Duração da consulta: <span className="tabular-nums">{c.consulta.duracao}</span></p>}
                <section>
                  <h3 className="section-title mb-1.5">Resumo da consulta</h3>
                  <p className="text-sm leading-relaxed">{c.consulta.resumo}</p>
                </section>
                <section>
                  <h3 className="section-title mb-1.5">Transcrição</h3>
                  <TextoExpansivel texto={c.consulta.transcricao} linhas={6} className="text-sm leading-relaxed" />
                </section>
              </div>
            ) : (
              <section className="space-y-2 px-4 py-4">
                <p className="text-sm text-muted-foreground">Consulta ainda não registrada.</p>
                <Button variant="outline" className="h-auto min-h-9 w-full whitespace-normal text-sm" disabled title="Manual por enquanto: anexe pelo clipe da conversa (fica guardado, não vai ao cliente)"><Upload />Enviar transcrição</Button>
                <Button variant="outline" className="h-auto min-h-9 w-full whitespace-normal text-sm" disabled title="Manual por enquanto: anexe pelo clipe da conversa (fica guardado, não vai ao cliente)"><Upload />Enviar sumarização</Button>
                <p className="text-xs text-muted-foreground">Manual por enquanto: anexe a transcrição e a sumarização pelo clipe da conversa e escolha "Só guardar".</p>
              </section>
            )}
            <section className="px-4 py-4">
              <h3 className="section-title mb-3">Histórico</h3>
              {!c.timeline.length && <p className="text-sm text-muted-foreground">Nenhum evento registrado.</p>}
              {c.timeline.length > 0 && (
                <ol className="ml-1 space-y-4 border-l pl-4">
                  {c.timeline.map(t => (
                    <li key={t.data + t.evento} className="relative">
                      <span aria-hidden className="absolute -left-5 top-1.5 size-2 rounded-full bg-graphite-300 ring-2 ring-card" />
                      <p className="text-2xs tabular-nums text-muted-foreground">{t.data}</p>
                      <p className="text-sm leading-relaxed">{t.evento}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </TabsContent>
          <TabsContent value="projuris" className="m-0">
            <AttendanceProjuris c={c} work={work} loading={loadingRecords} error={recordsError} refresh={refreshRecords} />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
