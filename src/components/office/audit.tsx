import { useId, useState } from 'react';
import { toast } from 'sonner';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { Sparkles, Save, Download, ShieldCheck, Loader2, Plus, X, CheckCircle2, AlertTriangle, XCircle, ListChecks, ClipboardCheck, FileText, Lightbulb, CircleAlert, CornerUpLeft, FileQuestion, History, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { OfficePage, Bloco, CabecalhoBloco, action, AvisoNaoSalvo, avisarNaoLidos, type Office } from './shared';
import { useAvisoSemSalvar } from '@/hooks/use-aviso-sem-salvar';
import { ListaRequisitos, TempoDecorrido, type Requisito } from './blocos';
import { newReview, readiness, reviewReady, MAX_FINAL_BYTES, type ReviewItem, type ReviewStatus } from '@/lib/office';
import { runLegalAI, approveLegal } from '@/lib/office.functions';
import { registrarRevisaoCaso } from '@/lib/revisao.functions';
import { ROTULO_SITUACAO, situacaoRevisao } from '@/lib/revisao-caso';
import { DialogoRevisao, FilaRevisao, HistoricoRevisao, casosNaSituacao, useVersaoAtual } from './revisao-juridica';
import { MarcaPedido, PedidoCliente } from './pedido-cliente';
import { chavePendencia } from '@/lib/pedido-documentos';
import { textosColeta } from '@/lib/respostas-prontas';
import type { Conversa } from '@/lib/mock-data';
import { cn } from '@/lib/utils';
import { conteudoEmVigor, lerBase } from '@/lib/base-juridica';

/*
 * Auditoria (redesenho de 03/12/2026). Estrutura das páginas do Studio Admin (Arham Khan,
 * https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptada: abas e ações no alto da coluna principal,
 * cada aba num bloco com cabeçalho de 48px e, a partir de 1536px, uma coluna lateral de 20rem com a situação da
 * auditoria e o que falta para a validação humana, sempre aberto (antes ficava recolhido). Abaixo de 1536px a situação
 * e os requisitos ficam lado a lado acima do checklist: com a coluna lateral já em 1280px, os 16 itens perdiam a linha
 * única (título | três campos) e a página crescia ~600px em 1366px. Os itens se ajustam à largura do bloco (consulta
 * de contêiner), não à da tela.
 */

// Cor do status de cada item (só visual): SIM verde, NÃO vermelho, PENDENTE âmbar, N/A neutro.
const corStatus: Record<string, string> = {
  SIM: 'border-success-border bg-success-soft text-success-soft-foreground',
  'NÃO': 'border-destructive-border bg-destructive-soft text-destructive-soft-foreground',
  PENDENTE: 'border-pending-border bg-pending text-pending-foreground',
  'N/A': '',
};
// Campos do checklist: começam com uma linha e crescem com o texto (até ~7 linhas, depois rolam), para os 16 itens
// caberem na tela sem perder nenhum campo nem rótulo.
const campoCheck = 'mt-1 min-h-9 max-h-44 resize-y py-1.5 font-normal text-foreground field-sizing-content';
/** Um item da revisão (16 categorias fixas ou conferência da área, A27): status, constatação, providência e fonte. */
function ItemConferencia({ item, numero, rotulo, onChange }: { item: ReviewItem; numero: number; rotulo: string; onChange: (patch: Partial<ReviewItem>) => void }) {
  return (
    <article className="grid gap-3 px-4 py-3 @4xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] @4xl:gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2 @4xl:flex-col @4xl:justify-start">
        <h3 className="flex min-w-0 gap-1.5 text-sm font-medium leading-snug">
          <span className="shrink-0 tabular-nums text-muted-foreground">{numero}.</span> <span>{item.item}</span>
        </h3>
        <Select value={item.status} onValueChange={(v) => onChange({ status: v as ReviewStatus })}>
          <SelectTrigger className={`h-8 w-36 font-medium ${corStatus[item.status] ?? ''}`} aria-label={`Status ${rotulo}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['SIM', 'NÃO', 'N/A', 'PENDENTE'].map((v) => (
              <SelectItem key={v} value={v}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-3 @2xl:grid-cols-3">
        <label className="text-xs font-medium text-muted-foreground">
          Constatação
          <Textarea
            rows={1}
            aria-label={`Constatação ${rotulo}`}
            value={item.constatacao}
            onChange={(e) => onChange({ constatacao: e.target.value })}
            className={campoCheck}
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Providência
          <Textarea
            rows={1}
            aria-label={`Providência ${rotulo}`}
            value={item.providencia}
            onChange={(e) => onChange({ providencia: e.target.value })}
            className={campoCheck}
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Localização / fonte
          <Input
            aria-label={`Localização ${rotulo}`}
            value={item.localizacao}
            onChange={(e) => onChange({ localizacao: e.target.value })}
            className="mt-1 font-normal text-foreground"
            placeholder="Ex.: 3 Upload, doc. 04, p. 2"
          />
        </label>
      </div>
    </article>
  );
}

export function AuditPage() {
  return <OfficePage title="Auditoria" fio>{(o, c) => <Audit o={o} c={c} />}</OfficePage>;
}
function Audit({ o, c }: { o: Office; c: Conversa }) {
  const work = o.state?.casos[c.id] ?? {};
  const [items, setItems] = useState(work.revisao ?? newReview());
  // A27: conferência da área do caso (base jurídica aprovada). Entra na revisão e no PDF, sem travar a validação.
  const areaInicial = work.revisaoArea ?? conteudoEmVigor(lerBase(o.state?.baseJuridica), work.area ?? 'Previdenciário').conferencia.map((item) => ({ item, status: 'PENDENTE' as const, constatacao: '', providencia: '', localizacao: '' }));
  const [itensArea, setItensArea] = useState<ReviewItem[]>(areaInicial);
  const [notes, setNotes] = useState(work.relatorio ?? '');
  const [pending, setPending] = useState(work.pendencias ?? []);
  const [newPending, setNewPending] = useState('');
  const [busy, setBusy] = useState(false);
  const idChecklist = useId();
  // AU-02: progresso dos itens e filtro "Só pendentes". O filtro guarda os itens pendentes no momento em que foi ligado,
  // para o cartão não sumir enquanto a pessoa ainda preenche constatação e localização.
  const [soPendentes, setSoPendentes] = useState<string[] | null>(null);
  const conferidos = items.filter((i) => i.status !== 'PENDENTE').length;
  const ai = useServerFn(runLegalAI);
  const approve = useServerFn(approveLegal);
  // A16: devolver à Produção, pedir documentos, histórico e fila de revisão.
  const revisar = useServerFn(registrarRevisaoCaso);
  const qc = useQueryClient();
  // Menu e Painel contam a fila na hora (sem esperar a atualização de 1 minuto).
  const atualizarPainel = () => void qc.invalidateQueries({ queryKey: ['dashboard'] });
  const [dialogo, setDialogo] = useState<'devolvida' | 'documentos' | null>(null);
  // A17: pedir ao cliente os documentos pendentes do checklist e as pendências da revisão que ele pode resolver.
  const [pedido, setPedido] = useState(false);
  const situacao = situacaoRevisao(work);
  const emAuditoria = work.fase === 'Em auditoria';
  const versaoAtual = useVersaoAtual(o.state?.casos[c.id]);
  const fila = casosNaSituacao(o.state?.casos, o.cases, ['aguardando']);
  const revisoes = work.revisoes ?? [];
  const state = { ...work, revisao: items, pendencias: pending };
  const save = () => o.patch(c.id, { revisao: items, revisaoArea: itensArea, relatorio: notes, pendencias: pending });
  const run = async () => {
    setBusy(true);
    await action('Revisar com IA', async () => {
      await save();
      const r = await ai({ data: { casoId: c.id, kind: 'audit' } });
      const complete = newReview().map((base) => r.revisao.find((i) => i.item === base.item) ?? base);
      const area = r.conferenciaArea.map((item) => r.revisao.find((i) => i.item === item) ?? { item, status: 'PENDENTE' as const, constatacao: '', providencia: '', localizacao: '' });
      setItems(complete);
      setItensArea(area);
      setNotes(r.texto);
      setPending(r.pendencias);
      await o.patch(c.id, { revisao: complete, revisaoArea: area, relatorio: r.texto, pendencias: r.pendencias, novosFatos: r.novosFatos });
      await o.avancarEtapa(c.id, 'auditoria-ia');
      avisarNaoLidos(r.naoLidos);
    });
    setBusy(false);
  };
  const aprov = o.approvals[c.id];
  const pronta = reviewReady(state);
  // Revisão preenchida e ainda não salva (itens, relatório ou pendências diferentes do que está gravado).
  const sujo = JSON.stringify(items) !== JSON.stringify(work.revisao ?? newReview()) || JSON.stringify(itensArea) !== JSON.stringify(areaInicial) || notes !== (work.relatorio ?? '') || JSON.stringify(pending) !== JSON.stringify(work.pendencias ?? []);
  useAvisoSemSalvar(sujo);
  // Contagem por resposta, para o status geral ficar legível sem rolar os 16 itens.
  const contagem = (['SIM', 'NÃO', 'N/A', 'PENDENTE'] as const).map((s) => [s, items.filter((i) => i.status === s).length] as const);
  // O que falta para a validação humana: espelha exatamente reviewReady (lib/office.ts) e as aprovações exigidas pelo botão.
  const completos = items.filter((i) => (i.status === 'SIM' || i.status === 'N/A') && i.constatacao.trim() && i.localizacao.trim()).length;
  const finais = work.arquivos?.filter((f) => f.destino) ?? [];
  const requisitos: Requisito[] = [
    { rotulo: 'Checklist e minuta aprovados', ok: Boolean(aprov?.checklist && aprov?.draft), detalhe: !aprov?.checklist ? 'checklist aguardando' : !aprov?.draft ? 'minuta aguardando' : undefined },
    { rotulo: 'Minuta escrita', ok: Boolean(work.peticao?.trim()) },
    { rotulo: 'Itens com SIM ou N/A, constatação e localização', ok: completos === items.length && items.length > 0, detalhe: `${completos} de ${items.length}` },
    { rotulo: 'Nenhuma pendência aberta', ok: !pending.length, detalhe: pending.length ? `${pending.length} aberta${pending.length > 1 ? 's' : ''}` : undefined },
    {
      rotulo: 'Pacote final (3 Upload) conferido, em PDF, até 10.000 KB e sem contrato',
      ok: finais.length > 0 && finais.every((f) => f.revisado && !f.contrato && f.bytes <= MAX_FINAL_BYTES && f.mime === 'application/pdf'),
      detalhe: finais.length ? `${finais.length} documento${finais.length > 1 ? 's' : ''}` : 'nenhum documento',
    },
    { rotulo: 'Perfil com permissão para validar', ok: Boolean(aprov?.canApprove) },
  ];
  const faltam = requisitos.filter((r) => !r.ok).length;
  const selo = readiness(state);
  const devolver = async ({ instrucoes, documentos }: { instrucoes: string; documentos: string[] }) => {
    const modo = dialogo;
    if (!modo) return false;
    const r = await action(modo === 'documentos' ? 'Pedir documentos' : 'Devolver à Produção', async () => {
      await save();
      const feito = await revisar({ data: { casoId: c.id, acao: modo, instrucoes, documentos } });
      await o.retry();
      atualizarPainel();
      return feito;
    });
    return Boolean(r);
  };
  const motivoDevolver = !aprov?.canApprove ? 'Devolver e pedir documentos são do Advogado Júnior ou da Advogada Sênior.' : !emAuditoria ? 'Disponível quando a Produção envia o caso à auditoria.' : undefined;
  const adicionarPendencia = () => {
    setPending([...pending, newPending.trim()]);
    setNewPending('');
  };
  return (
    <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_20rem]">
      {/* Situação da auditoria e requisitos: primeiro no HTML (em telas menores ficam acima do checklist, lado a lado a
          partir de 768px); a partir de 1536px, na coluna da direita. */}
      <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 2xl:col-start-2 2xl:row-start-1 2xl:grid-cols-1">
        <Bloco titulo="Situação da auditoria" icone={ShieldCheck}>
          <div className="space-y-4 p-4">
            <p
              className={cn(
                'flex items-start gap-2 rounded-lg border px-3 py-2 text-sm font-medium',
                pronta ? 'border-success-border bg-success-soft text-success-soft-foreground' : 'border-pending-border bg-pending text-pending-foreground',
              )}
            >
              {pronta ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              ) : selo.startsWith('NÃO') ? (
                <XCircle className="mt-0.5 size-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-700" />
              )}
              <span>{selo}</span>
            </p>
            <p className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
              <span>Revisão</span>
              <span className={cn('font-semibold', situacao === 'aguardando' ? 'text-foreground' : situacao === 'validada' ? 'text-success-soft-foreground' : situacao === 'sem-revisao' ? '' : 'text-warning-700')}>{ROTULO_SITUACAO[situacao]}</span>
            </p>
            <div>
              <p className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                <span>Itens conferidos</span>
                <span className="tabular-nums">
                  <span className="font-semibold text-foreground">{conferidos}</span> de {items.length}
                </span>
              </p>
              <div
                role="progressbar"
                aria-label="Itens conferidos"
                aria-valuemin={0}
                aria-valuemax={items.length}
                aria-valuenow={conferidos}
                aria-valuetext={`${conferidos} de ${items.length}`}
                className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border"
              >
                <div
                  className="h-full origin-left bg-brand-strong transition-transform duration-[var(--motion-base)] ease-[var(--ease-out)]"
                  style={{ transform: `scaleX(${items.length ? conferidos / items.length : 0})` }}
                />
              </div>
            </div>
            {/* Respostas por tipo: dt antes do dd no HTML (leitor de tela ouve "SIM: 3"). */}
            <dl aria-label="Respostas" className="grid grid-cols-4 overflow-hidden rounded-md border text-center">
              {contagem.map(([s, n], i) => (
                <div key={s} className={cn('px-1 py-1.5', i > 0 && 'border-l')}>
                  <dt className="text-2xs font-medium text-muted-foreground">{s}</dt>
                  <dd className="text-md font-semibold tabular-nums">{n}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Bloco>
        <Bloco titulo="O que falta para a validação humana" icone={ClipboardCheck} descricao={faltam > 0 ? `${faltam} de ${requisitos.length} requisitos pendentes` : 'Todos os requisitos cumpridos'}>
          <div className="space-y-3 p-4">
            {faltam === 0 && (
              <p className="flex items-center gap-1.5 text-xs font-medium text-success-soft-foreground">
                <CheckCircle2 aria-hidden className="size-4 shrink-0" />
                Todos os requisitos da validação humana estão cumpridos.
              </p>
            )}
            <ListaRequisitos itens={requisitos} />
            {(!work.peticao || !aprov?.draft || !aprov?.checklist) && <p className="text-xs text-muted-foreground">A Auditoria IA também depende da minuta escrita e do checklist e da minuta aprovados.</p>}
          </div>
        </Bloco>
        <FilaRevisao itens={fila} atual={c.id} para="/auditoria" />
      </div>

      <div className="min-w-0 2xl:col-start-1 2xl:row-start-1">
        <Tabs defaultValue="checklist">
          {/* Abas à esquerda; as ações valem para a revisão inteira (todas as abas) e ficam à direita. */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <TabsList className="flex h-auto flex-wrap justify-start">
              <TabsTrigger value="checklist">Checklist individual</TabsTrigger>
              <TabsTrigger value="relatorio">Relatório e fatos novos</TabsTrigger>
              <TabsTrigger value="pendencias">
                Pendências
                <span aria-hidden className={cn('ml-1.5 tabular-nums', pending.length ? 'inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-pending px-1 text-2xs font-semibold text-pending-foreground' : 'text-2xs text-muted-foreground')}>
                  {pending.length}
                </span>
                <span className="sr-only"> ({pending.length})</span>
              </TabsTrigger>
              <TabsTrigger value="historico">
                Histórico
                <span aria-hidden className="ml-1.5 text-2xs tabular-nums text-muted-foreground">{revisoes.length}</span>
                <span className="sr-only"> ({revisoes.length})</span>
              </TabsTrigger>
            </TabsList>
            <div className="flex flex-wrap items-center gap-2">
              {sujo && <AvisoNaoSalvo />}
              <Button variant="outline" disabled={o.busy || busy} onClick={() => action('Salvar revisão', save)}>
                <Save />
                Salvar revisão
              </Button>
              <Button disabled={!work.peticao || busy || o.busy || !aprov?.draft || !aprov?.checklist} onClick={run}>
                {busy ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Auditando · <TempoDecorrido />
                  </>
                ) : (
                  <>
                    <Sparkles />
                    Auditoria IA
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                disabled={o.busy || busy || !pronta || !aprov?.canApprove || !aprov?.draft || !aprov?.checklist}
                onClick={() =>
                  action('Validar auditoria humana', async () => {
                    await save();
                    const r = await approve({ data: { casoId: c.id, kind: 'audit' } });
                    await o.retry();
                    await o.patch(c.id, { fase: 'Revisão concluída' });
                    await o.avancarEtapa(c.id, 'auditoria-validada');
                    atualizarPainel();
                    if (r && 'historico' in r && r.historico === false) toast.warning('Validação salva, mas o histórico da revisão não foi atualizado.');
                  })
                }
              >
                <ShieldCheck />
                Validação humana
              </Button>
              <Button variant="outline" disabled={o.busy || busy || !!motivoDevolver} title={motivoDevolver} onClick={() => setDialogo('documentos')}>
                <FileQuestion />
                Pedir documentos
              </Button>
              <Button variant="outline" disabled={o.busy || busy || !!motivoDevolver} title={motivoDevolver} onClick={() => setDialogo('devolvida')}>
                <CornerUpLeft />
                Devolver
              </Button>
            </div>
          </div>

          <TabsContent value="checklist" className="mt-0">
            <section aria-labelledby={idChecklist} className="superficie @container min-w-0 overflow-hidden">
              <CabecalhoBloco id={idChecklist} icone={ListChecks} titulo="Checklist individual" descricao={`${conferidos} de ${items.length} itens conferidos`}>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Switch checked={!!soPendentes} onCheckedChange={(v) => setSoPendentes(v ? [...items, ...itensArea].filter((i) => i.status === 'PENDENTE').map((i) => i.item) : null)} />
                  Só pendentes
                </label>
              </CabecalhoBloco>
              {soPendentes && !soPendentes.length ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum item pendente.</p>
              ) : (
                <div className="divide-y">
                  {items.map((item, index) =>
                    soPendentes && !soPendentes.includes(item.item) ? null : (
                      <ItemConferencia key={item.item} item={item} numero={index + 1} rotulo={`${index + 1}`} onChange={(patch) => setItems(items.map((r, i) => (i === index ? { ...r, ...patch } : r)))} />
                    ),
                  )}
                </div>
              )}
            </section>
            {itensArea.length > 0 && (
              <Bloco
                className="@container mt-4"
                titulo={`Conferência da área · ${work.area ?? 'Previdenciário'}`}
                icone={ClipboardCheck}
                descricao={`${itensArea.filter((i) => i.status !== 'PENDENTE').length} de ${itensArea.length} itens conferidos · da base jurídica da área, não trava a validação`}
              >
                <div className="divide-y">
                  {itensArea.map((item, index) =>
                    soPendentes && !soPendentes.includes(item.item) ? null : (
                      <ItemConferencia key={item.item} item={item} numero={index + 1} rotulo={`da área ${index + 1}`} onChange={(patch) => setItensArea(itensArea.map((r, i) => (i === index ? { ...r, ...patch } : r)))} />
                    ),
                  )}
                </div>
              </Bloco>
            )}
          </TabsContent>

          <TabsContent value="relatorio" className="mt-0">
            <div className="@container">
              <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <Bloco
                  titulo="Relatório de revisão"
                  icone={FileText}
                  acoes={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        action('Exportar revisão', async () => {
                          const { exportTextPDF } = await import('@/lib/legal/export');
                          await exportTextPDF(
                            `${c.nome}\n${readiness(state)}\n\n${[...items, ...itensArea].map((i) => `${i.item}: ${i.status}\n${i.constatacao}\nProvidência: ${i.providencia}\nFonte: ${i.localizacao}`).join('\n\n')}\n\n${notes}\n\nPendências:\n${pending.join('\n')}`,
                            'REVISAO FINAL CHECKLIST.pdf',
                          );
                        })
                      }
                    >
                      <Download />
                      Checklist e relatório PDF
                    </Button>
                  }
                >
                  <div className="p-4">
                    <Textarea value={notes} aria-label="Relatório de revisão" onChange={(e) => setNotes(e.target.value)} className="min-h-80 leading-relaxed" />
                  </div>
                </Bloco>
                <Bloco titulo="Fatos e documentos novos" icone={Lightbulb}>
                  {work.novosFatos?.length ? (
                    <ul className="list-disc space-y-2 py-3 pl-8 pr-4 text-sm">
                      {work.novosFatos.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhum fato novo registrado.</p>
                  )}
                </Bloco>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="pendencias" className="mt-0">
            <Bloco
              titulo="Pendências para resolução"
              icone={CircleAlert}
              descricao="As pendências entram na revisão ao clicar em Salvar revisão."
              acoes={
                <Button size="sm" variant="outline" disabled={o.busy || busy} onClick={() => setPedido(true)}>
                  <Send />
                  Pedir ao cliente
                </Button>
              }
            >
              <div className="flex gap-2 border-b p-4">
                <Input
                  value={newPending}
                  onChange={(e) => setNewPending(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newPending.trim()) {
                      e.preventDefault();
                      adicionarPendencia();
                    }
                  }}
                  placeholder="Gravidade, responsável e providência"
                  aria-label="Nova pendência"
                />
                <Button size="icon" className="shrink-0" aria-label="Adicionar pendência" disabled={!newPending.trim()} onClick={adicionarPendencia}>
                  <Plus />
                </Button>
              </div>
              {pending.length ? (
                <ul className="divide-y">
                  {pending.map((p, i) => (
                    <li key={i} className="flex items-center justify-between gap-3 py-1.5 pl-4 pr-2 text-sm">
                      <p className="min-w-0 flex-1 break-words">{p}</p>
                      <MarcaPedido conversa={c} chave={chavePendencia(p)} />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0"
                        title="Resolver pendência"
                        aria-label={`Resolver pendência ${i + 1}`}
                        onClick={() => {
                          /* Desfazer em vez de confirmação (referência: Fuse Undo Button do MicroKit e do React Bits): resolver é interno e reversível até salvar. */
                          setPending(pending.filter((_, x) => x !== i));
                          toast('Pendência resolvida', { description: p, action: { label: 'Desfazer', onClick: () => setPending((atual) => [...atual.slice(0, i), p, ...atual.slice(i)]) } });
                        }}
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma pendência registrada.</p>
              )}
            </Bloco>
          </TabsContent>

          <TabsContent value="historico" className="mt-0">
            <Bloco titulo="Histórico da revisão" icone={History} descricao="Envios, devoluções, pedidos de documentos e validações, com quem fez e a versão do material.">
              <HistoricoRevisao revisoes={revisoes} versaoAtual={versaoAtual} />
            </Bloco>
          </TabsContent>
        </Tabs>
      </div>
      <DialogoRevisao modo={dialogo} onFechar={() => setDialogo(null)} onConfirmar={devolver} />
      <PedidoCliente aberto={pedido} onFechar={() => setPedido(false)} conversa={c} modelo={textosColeta(o.state?.respostasProntas).lembreteFaltantes} pendencias={pending} />
    </div>
  );
}
