import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useBlocker } from '@tanstack/react-router';
import { confirmar } from '@/components/confirmar';
import { useServerFn } from '@tanstack/react-start';
import { Sparkles, Save, Download, Upload, FileText, ShieldCheck, Loader2, CheckCircle2, Clock, AlertTriangle, Check, ArrowRight, ListChecks, FolderOpen, ScrollText, Calculator, BookMarked, Signpost, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { OfficePage, Empty, Bloco, CabecalhoBloco, action, AvisoNaoSalvo, avisarNaoLidos, type Office } from './shared';
import { finalAllowed, safeName, MAX_FINAL_BYTES, type Area, type CaseFile } from '@/lib/office';
import { saveFile, readFile, fileBase64, downloadBlob } from '@/lib/office-store';
import { analisarDocumento } from '@/lib/documentos.functions';
import { runLegalAI, approveLegal } from '@/lib/office.functions';
import { registrarRevisaoCaso } from '@/lib/revisao.functions';
import { devolucaoAberta } from '@/lib/revisao-caso';
import { AvisoDevolucao, FilaRevisao, casosNaSituacao } from './revisao-juridica';
import { MarcaPedido, PedidoCliente } from './pedido-cliente';
import { chaveDocumento } from '@/lib/pedido-documentos';
import { textosColeta } from '@/lib/respostas-prontas';
import { salvarCaso } from '@/lib/casos';
import { PIPELINE, type Conversa } from '@/lib/mock-data';
import { PipelineSync } from './pipeline-sync';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PetitionPreview } from './petition-preview';
import { TesesEProvasCaso } from './teses-caso';
import { ListaRequisitos, TempoDecorrido, type Requisito } from './blocos';
import { cn } from '@/lib/utils';

/*
 * Produção (redesenho de 03/12/2026). Estrutura das páginas do Studio Admin (Arham Khan,
 * https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptada: conteúdo em blocos com cabeçalho de 48px e
 * ações à direita, coluna principal com as abas do caso e, a partir de 1280px, uma coluna lateral de 20rem com o
 * próximo passo da produção. A lista do próximo passo segue as "Etapas verticais" de PriyanshuGupta28 no Uiverse
 * (https://uiverse.io/PriyanshuGupta28/orange-newt-23, MIT), reescritas com os tokens do projeto: `<ol>` com
 * `aria-current="step"`, sem botões Anterior/Próximo e sem largura fixa. Nenhuma regra mudou: cada requisito mostrado
 * espelha a condição que já trava o botão correspondente.
 */

// Caso/Quadro fica no cabeçalho, à direita do título (é a forma de ver a tela, não um passo do caso). A barra do caso
// mostra só a etapa em texto: a trilha completa das 10 etapas está logo abaixo, na visão Caso.
const COLUNAS_QUADRO = [['Coleta de documentos', 2], ['Produção', 3], ['Auditoria IA', 4], ['Auditoria humana', 5]] as const;
export function ProductionPage() {
  const [view, setView] = useState('case');
  return (
    <OfficePage
      title="Produção"
      fio="texto"
      acoes={
        <Tabs value={view} onValueChange={setView}>
          <TabsList aria-label="Forma de visualização">
            <TabsTrigger value="case">Caso</TabsTrigger>
            <TabsTrigger value="board">Quadro</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      {(o, c) => (
        <>
          {view === 'board' ? (
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
              {COLUNAS_QUADRO.map(([label, stage]) => {
                const casos = o.cases.filter((k) => k.etapaPipeline === stage);
                return (
                  <section key={label} aria-label={`${label}: ${casos.length} ${casos.length === 1 ? 'caso' : 'casos'}`} className="min-w-0 rounded-lg bg-muted/60">
                    <div className="flex min-h-12 items-center justify-between gap-2 px-3">
                      <h2 className="section-title">{label}</h2>
                      <span aria-hidden className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-card px-1.5 text-2xs font-medium tabular-nums text-muted-foreground">{casos.length}</span>
                    </div>
                    {casos.length ? (
                      <ul className="space-y-2 px-2 pb-2">
                        {casos.map((k) => (
                          <li key={k.id}>
                            <ProductionCard c={k} atual={k.id === c.id} onOpen={() => setView('case')} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-3 pb-3 text-xs text-muted-foreground">Nenhum caso.</p>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <Production o={o} c={c} />
          )}
        </>
      )}
    </OfficePage>
  );
}

function ProductionCard({ c, atual, onOpen }: { c: Conversa; atual: boolean; onOpen: () => void }) {
  const received = c.documentos.filter((d) => d.recebido).length;
  const completas = received === c.documentos.length && received > 0;
  return (
    <Button asChild variant="outline" className={cn('h-auto w-full justify-start whitespace-normal p-3 text-left font-normal', atual && 'border-primary')}>
      <Link to="/producao" search={{ caseId: c.id }} onClick={onOpen} aria-current={atual ? 'true' : undefined}>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{c.nome}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{c.tituloCaso ?? c.atendimento}</span>
          <span
            className={
              completas
                ? 'mt-2 inline-flex h-5 items-center rounded-md border border-success-border bg-success-soft px-1.5 text-2xs font-medium text-success-soft-foreground'
                : 'mt-2 inline-flex h-5 items-center rounded-md border border-pending-border bg-pending px-1.5 text-2xs font-medium tabular-nums text-pending-foreground'
            }
          >
            {completas ? 'Provas completas' : `Provas ${received}/${c.documentos.length}`}
          </span>
        </span>
      </Link>
    </Button>
  );
}

/** Um passo da produção. `feito` vem só de dados reais do caso; `pendente` aparece apenas no passo atual. */
type Passo = { id: string; rotulo: string; feito: boolean; detalhe?: ReactNode; pendente?: ReactNode };

/**
 * Etapas verticais (Uiverse, PriyanshuGupta28, MIT; ver o topo do arquivo): o passo atual é o primeiro ainda não feito.
 * Feito = nó preenchido com tique; atual = nó contornado com o número; a fazer = nó claro. Estado também em texto para
 * leitor de tela, nunca só pela cor.
 */
function EtapasVerticais({ passos, rotulo }: { passos: Passo[]; rotulo: string }) {
  const atual = passos.findIndex((p) => !p.feito);
  return (
    <ol aria-label={rotulo} className="px-4 py-3">
      {passos.map((p, i) => {
        const estado = p.feito ? 'feito' : i === atual ? 'passo atual' : 'a fazer';
        return (
          <li key={p.id} aria-current={i === atual ? 'step' : undefined} className="relative grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 pb-4 last:pb-0">
            {i < passos.length - 1 && <span aria-hidden className={cn('absolute bottom-0 left-[11px] top-6 w-0.5', p.feito ? 'bg-brand-strong' : 'bg-border')} />}
            <span
              aria-hidden
              className={cn(
                'grid size-6 place-items-center rounded-full text-2xs font-semibold tabular-nums',
                p.feito && 'bg-brand-strong text-primary-foreground',
                !p.feito && i === atual && 'border-2 border-brand-strong bg-card text-primary',
                !p.feito && i !== atual && 'border border-input bg-card text-muted-foreground',
              )}
            >
              {p.feito ? <Check className="size-3.5" /> : i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn('text-sm leading-5', i === atual ? 'font-semibold text-foreground' : p.feito ? 'text-foreground' : 'text-muted-foreground')}>
                {p.rotulo}
                <span className="sr-only"> ({estado})</span>
              </p>
              {p.detalhe && <p className="mt-0.5 text-xs text-muted-foreground">{p.detalhe}</p>}
              {i === atual && p.pendente && <div className="mt-2">{p.pendente}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Production({ o, c }: { o: Office; c: Conversa }) {
  const work = o.state?.casos[c.id] ?? {};
  const [fatos, setFatos] = useState(work.fatos ?? c.consulta?.resumo ?? '');
  const [fontes, setFontes] = useState(work.fontes ?? '');
  const [peticao, setPeticao] = useState(work.peticao ?? '');
  const [memorial, setMemorial] = useState(work.memorial ?? '');
  const [tab, setTab] = useState('provas');
  const [editorMode, setEditorMode] = useState('edit');
  const [running, setRunning] = useState('');
  const [preview, setPreview] = useState<CaseFile>();
  const input = useRef<HTMLInputElement>(null);
  /* Soltar arquivos em 1 Start (referência: Dropzone do Kibo UI no 21st.dev, MIT, sem react-dropzone): o contador evita piscar ao passar sobre os filhos. */
  const [arrastando, setArrastando] = useState(false);
  const arrasto = useRef(0);
  const qc = useQueryClient();
  const ai = useServerFn(runLegalAI);
  const analyze = useServerFn(analisarDocumento);
  const files = work.arquivos ?? [];
  const approve = useServerFn(approveLegal);
  // A16: devolução da auditoria em aberto, casos devolvidos e reenvio registrado no histórico da revisão.
  const revisar = useServerFn(registrarRevisaoCaso);
  const devolucao = devolucaoAberta(work);
  // A17: pedir ao cliente os documentos pendentes do checklist.
  const [pedido, setPedido] = useState(false);
  const devolvidos = casosNaSituacao(o.state?.casos, o.cases, ['devolvida', 'documentos']);
  const status = o.approvals[c.id];
  const dirty = peticao !== (work.peticao ?? '') || memorial !== (work.memorial ?? '') || fatos !== (work.fatos ?? c.consulta?.resumo ?? '') || fontes !== (work.fontes ?? '');
  const idStart = useId();
  const idMinuta = useId();
  // PR-12: com texto não salvo, sair da tela pelo app pede confirmação; fechar/recarregar a aba usa o aviso do navegador
  // (enableBeforeUnload do bloqueio do roteador). A ida para /auth (sair da conta, sessão expirada) não é bloqueada.
  const sairSemSalvar = useCallback(
    ({ next }: { next: { pathname: string } }) =>
      next.pathname === '/auth' ? false : confirmar({ titulo: 'Sair sem salvar?', descricao: 'As alterações desta tela ainda não foram salvas.', confirmar: 'Sair sem salvar', perigo: true }).then((sair) => !sair),
    [],
  );
  useBlocker({ shouldBlockFn: sairSemSalvar, enableBeforeUnload: dirty, disabled: !dirty });
  const approvePart = (kind: 'checklist' | 'draft') =>
    action('Aprovar ' + (kind === 'checklist' ? 'checklist' : 'minuta'), async () => {
      if (kind === 'draft') await saveDraft();
      await approve({ data: { casoId: c.id, kind } });
      await o.refreshApprovals();
      if (kind === 'checklist') await o.avancarEtapa(c.id, 'checklist-aprovado');
    });
  const saveDraft = () => o.patch(c.id, { fatos, fontes, peticao, memorial });
  const upload = async (list: FileList | null) => {
    if (!list) return;
    setRunning('upload');
    await action('Guardar documentos', async () => {
      const additions: CaseFile[] = [];
      for (const file of Array.from(list)) {
        if (file.type !== 'application/pdf' && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Envie PDF, JPG, PNG ou WEBP.');
        if (file.size > 20 * 1024 * 1024) throw new Error('O arquivo ultrapassa 20 MB.');
        const result = await saveFile(o.user.id, c.id, file);
        additions.push({ id: crypto.randomUUID(), nome: file.name, path: result.path, hash: result.hash, mime: file.type, bytes: file.size, revisado: false, contrato: false, classe: files.some((f) => f.hash === result.hash) ? 'A' : 'E' });
      }
      await o.patch(c.id, { arquivos: [...files, ...additions] });
    });
    setRunning('');
  };
  const patchFile = (id: string, p: Partial<CaseFile>) => o.patch(c.id, { arquivos: files.map((f) => (f.id === id ? { ...f, ...p } : f)) });
  const analyseFile = async (f: CaseFile) => {
    setRunning(f.id);
    await action('Analisar conteúdo', async () => {
      if (f.bytes > 10 * 1024 * 1024) throw new Error('Análise de IA aceita até 10 MB. Preserve o original e envie uma cópia menor.');
      const blob = await readFile(f.path);
      const result = await analyze({ data: { filename: f.nome, mimeType: f.mime, base64: await fileBase64(blob), checklist: c.documentos.map((d) => d.nome) } });
      if (!result.ok) throw new Error(result.erro);
      const a = result.resultado;
      const contract = /contrato.*(honor|advoca|escrit|servi)/i.test(a.tipoDocumento);
      await patchFile(f.id, { analise: a, contrato: contract, classe: contract ? 'F' : files.some((other) => other.id !== f.id && other.hash === f.hash) ? 'A' : 'B' });
      if (a.itemChecklist && a.confianca === 'alta') {
        await salvarCaso(c, { ...c, documentos: c.documentos.map((d) => (d.nome === a.itemChecklist ? { ...d, recebido: true } : d)) });
        await qc.invalidateQueries({ queryKey: ['casos'] });
      }
    });
    setRunning('');
  };
  const copyFinal = async (f: CaseFile) => {
    if (!finalAllowed(f) || f.classe === 'A') throw new Error('Documento não liberado: confira conteúdo, contrato, tamanho e versão.');
    const blob = await readFile(f.path);
    const existing = files.filter((f) => f.destino).length;
    const name = `${String(existing + 1).padStart(2, '0')} ${safeName(f.analise?.tipoDocumento ?? f.nome).replace(/\.PDF$/, '')}.pdf`;
    const newFile = new File([blob], name, { type: 'application/pdf' });
    const saved = await saveFile(o.user.id, c.id, newFile);
    await patchFile(f.id, { destino: saved.path });
  };
  const generate = async () => {
    setRunning('ai');
    await action('Gerar minuta para revisão', async () => {
      await saveDraft();
      const r = await ai({ data: { casoId: c.id, kind: 'petition' } });
      setPeticao(r.texto);
      setMemorial(r.memorial);
      await o.patch(c.id, { peticao: r.texto, memorial: r.memorial, pendencias: r.pendencias, teses: r.teses, provasIndicadas: r.provas, fase: 'Em redação' });
      setTab('peticao');
      avisarNaoLidos(r.naoLidos);
    });
    setRunning('');
  };
  const exportDoc = async () => {
    const { exportPetition } = await import('@/lib/legal/export');
    await exportPetition(peticao, c.nome);
  };
  const exportPackage = async () => {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const f of files.filter((f) => f.destino)) {
      if (!f.destino) continue;
      const blob = await readFile(f.destino);
      zip.file(f.destino.split('/').pop() ?? f.nome, blob);
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), safeName(`3 UPLOAD ${c.nome}.zip`));
  };
  const recebidos = c.documentos.filter((d) => d.recebido).length;
  const todosRecebidos = c.documentos.length > 0 && c.documentos.every((d) => d.recebido);
  const minutaAprovada = !dirty && !!status?.draft;
  const etapa = Math.min(Math.max(Math.trunc(c.etapaPipeline) || 0, 0), PIPELINE.length - 1);

  // Requisitos de cada passo: espelham exatamente as condições que travam "Aprovar checklist", "Aprovar minuta" e
  // "Enviar à auditoria" (o "aguarde a operação em andamento" fica de fora). A permissão só aparece depois que a
  // situação da aprovação foi lida (antes disso o botão também fica travado, sem motivo a mostrar).
  const permissao: Requisito[] = status ? [{ rotulo: 'Perfil com permissão para aprovar', ok: status.canApprove }] : [];
  const irPara = (aba: string, rotulo: string) => (
    <Button type="button" variant="link" size="sm" className="mt-1 h-8 px-0 text-xs" onClick={() => setTab(aba)}>
      {rotulo}
      <ArrowRight aria-hidden className="size-3.5" />
    </Button>
  );
  const passos: Passo[] = [
    {
      id: 'checklist',
      rotulo: 'Checklist de provas aprovado',
      feito: !!status?.checklist,
      detalhe: `${recebidos} de ${c.documentos.length} provas recebidas`,
      pendente: (
        <>
          <ListaRequisitos itens={[{ rotulo: 'Todos os documentos marcados como recebidos', ok: todosRecebidos, detalhe: `${recebidos} de ${c.documentos.length}` }, ...permissao]} />
          {irPara('provas', 'Abrir Provas e documentos')}
        </>
      ),
    },
    {
      id: 'minuta',
      rotulo: 'Minuta escrita',
      feito: !!peticao,
      pendente: (
        <>
          <p className="text-xs text-muted-foreground">Use “Gerar minuta com IA” (precisa do checklist aprovado) ou escreva na aba Petição inicial.</p>
          {irPara('peticao', 'Abrir Petição inicial')}
        </>
      ),
    },
    {
      id: 'aprovacao',
      rotulo: 'Minuta aprovada',
      feito: minutaAprovada,
      detalhe: dirty && status?.draft ? 'Há alterações não salvas nesta tela' : undefined,
      pendente: (
        <>
          <ListaRequisitos itens={[{ rotulo: 'Minuta escrita', ok: !!peticao }, { rotulo: 'Checklist aprovado', ok: !!status?.checklist }, ...permissao]} />
          {irPara('peticao', 'Abrir Petição inicial')}
        </>
      ),
    },
    {
      id: 'auditoria',
      rotulo: 'Enviar à auditoria',
      feito: etapa >= 4 && !devolucao,
      detalhe: devolucao ? 'Devolvido pela auditoria: corrigir e enviar de novo' : etapa >= 4 ? `Caso na etapa ${PIPELINE[etapa]}` : undefined,
      pendente: (
        <>
          <ListaRequisitos
            itens={[
              { rotulo: 'Minuta escrita', ok: !!peticao },
              { rotulo: 'Alterações salvas', ok: !dirty },
              { rotulo: 'Checklist aprovado', ok: !!status?.checklist },
              { rotulo: 'Minuta aprovada', ok: !!status?.draft },
            ]}
          />
          {irPara('peticao', 'Abrir Petição inicial')}
        </>
      ),
    },
  ];

  return (
    <>
      <PipelineSync
        caseId={c.id}
        stage={c.etapaPipeline}
        syncs={c.syncs}
        onSync={async (i, s) => {
          const syncs = [...c.syncs];
          syncs[i] = s;
          await salvarCaso(c, { ...c, syncs });
          await qc.invalidateQueries({ queryKey: ['casos'] });
        }}
      />
      {devolucao && (
        <div className="mt-4">
          <AvisoDevolucao revisao={devolucao} />
        </div>
      )}
      {/* Linha de trabalho do caso: área e fase à esquerda; salvar e a ação principal à direita, com o motivo quando ela está travada. */}
      <div className="mb-4 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Select value={work.area ?? 'Previdenciário'} onValueChange={(v) => action('Salvar área', () => o.patch(c.id, { area: v as Area }))}>
            <SelectTrigger aria-label="Área jurídica" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['Previdenciário', 'Trabalhista', 'Civil / alimentos'] as Area[]).map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">
            Fase: <span className="font-medium text-foreground">{work.fase ?? 'A preparar'}</span>
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          {dirty && <AvisoNaoSalvo />}
          {!status?.checklist && <span className="text-xs text-muted-foreground">Para gerar a minuta, o checklist precisa estar aprovado.</span>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={o.busy || !!running} onClick={() => action('Salvar rascunho', saveDraft)}>
              <Save />
              Salvar
            </Button>
            <Button disabled={o.busy || !!running || !status?.checklist} onClick={generate}>
              {running === 'ai' ? (
                <>
                  <Loader2 className="animate-spin" />
                  Gerando minuta · <TempoDecorrido />
                </>
              ) : (
                <>
                  <Sparkles />
                  Gerar minuta com IA
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Coluna principal (abas do caso) e, a partir de 1280px, a coluna do próximo passo à direita. */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-4 flex h-auto flex-wrap justify-start">
              <TabsTrigger value="provas">
                Provas e documentos
                <span aria-hidden className="ml-1.5 text-2xs tabular-nums text-muted-foreground">
                  {recebidos}/{c.documentos.length}
                </span>
                <span className="sr-only">
                  {' '}
                  ({recebidos} de {c.documentos.length} recebidos)
                </span>
              </TabsTrigger>
              <TabsTrigger value="fatos">Fatos e fontes</TabsTrigger>
              <TabsTrigger value="peticao">
                Petição inicial
                {work.pendencias?.length ? (
                  <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-pending px-1 text-2xs font-semibold tabular-nums text-pending-foreground" aria-hidden>
                    {work.pendencias.length}
                  </span>
                ) : null}
                {work.pendencias?.length ? <span className="sr-only"> ({work.pendencias.length} pendências)</span> : null}
              </TabsTrigger>
              <TabsTrigger value="teses">
                Teses e provas
                {work.teses?.length ? <span aria-hidden className="ml-1.5 text-2xs tabular-nums text-muted-foreground">{work.teses.length}</span> : null}
                {work.teses?.length ? <span className="sr-only"> ({work.teses.length} {work.teses.length === 1 ? 'tese indicada' : 'teses indicadas'})</span> : null}
              </TabsTrigger>
              <TabsTrigger value="calculos">Memorial de cálculos</TabsTrigger>
            </TabsList>

            <TabsContent value="provas" className="mt-0">
              <div className="grid items-start gap-4 2xl:grid-cols-[20rem_minmax(0,1fr)]">
                <Bloco
                  titulo="Checklist de provas"
                  icone={ListChecks}
                  acoes={
                    <>
                      <span className="text-2xs tabular-nums text-muted-foreground">
                        {c.documentos.filter((d) => d.recebido).length} de {c.documentos.length} recebidos
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={o.busy || c.documentos.every((d) => d.recebido)}
                        title={c.documentos.every((d) => d.recebido) ? 'Nenhum documento pendente no checklist.' : undefined}
                        onClick={() => setPedido(true)}
                      >
                        <Send />
                        Pedir ao cliente
                      </Button>
                    </>
                  }
                >
                  {c.documentos.length ? (
                    <div className="divide-y divide-border/70">
                      {c.documentos.map((d) => (
                        <label key={d.nome} className="flex min-h-10 cursor-pointer items-center gap-3 px-4 py-2 text-sm transition-colors duration-[var(--motion-quick)] hover:bg-surface-subtle">
                          <Checkbox
                            checked={d.recebido}
                            disabled={o.busy}
                            onCheckedChange={(v) =>
                              action('Salvar checklist', async () => {
                                await salvarCaso(c, { ...c, documentos: c.documentos.map((x) => (x.nome === d.nome ? { ...x, recebido: v === true } : x)) });
                                await qc.invalidateQueries({ queryKey: ['casos'] });
                              })
                            }
                          />
                          <span className="min-w-0 flex-1">{d.nome}</span>
                          {!d.recebido && <MarcaPedido conversa={c} chave={chaveDocumento(d)} />}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum documento no checklist deste caso.</p>
                  )}
                  <div className="space-y-2 border-t bg-surface-subtle p-4">
                    <p className={status?.checklist ? 'flex items-center gap-1.5 text-xs font-medium text-success-soft-foreground' : 'flex items-center gap-1.5 text-xs font-medium text-pending-foreground'}>
                      {status?.checklist ? <CheckCircle2 className="size-4 shrink-0" /> : <Clock className="size-4 shrink-0 text-warning-600" />}
                      {status?.checklist ? 'Checklist aprovado pelo advogado' : 'Checklist aguardando aprovação jurídica'}
                    </p>
                    <Button
                      variant="outline"
                      className="w-full"
                      disabled={o.busy || !status?.canApprove || !c.documentos.length || !c.documentos.every((d) => d.recebido) || status.checklist}
                      onClick={() => approvePart('checklist')}
                    >
                      <ShieldCheck />
                      Aprovar checklist
                    </Button>
                    {!status?.checklist && c.documentos.length > 0 && !c.documentos.every((d) => d.recebido) && (
                      <p className="text-xs text-muted-foreground">Para aprovar, todos os documentos precisam estar marcados como recebidos.</p>
                    )}
                    {!status?.checklist && status && !status.canApprove && <p className="text-xs text-muted-foreground">A aprovação é feita por advogado com permissão.</p>}
                  </div>
                </Bloco>

                {/* 1 Start: o bloco inteiro recebe arquivos soltos (mesmo envio e mesmas validações de "Adicionar documentos"). */}
                <section
                  aria-labelledby={idStart}
                  className="superficie relative min-w-0"
                  onDragEnter={(e) => {
                    if (!e.dataTransfer.types.includes('Files')) return;
                    e.preventDefault();
                    arrasto.current++;
                    setArrastando(true);
                  }}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('Files')) e.preventDefault();
                  }}
                  onDragLeave={() => {
                    arrasto.current = Math.max(0, arrasto.current - 1);
                    if (!arrasto.current) setArrastando(false);
                  }}
                  onDrop={(e) => {
                    if (!e.dataTransfer.files.length) return;
                    e.preventDefault();
                    arrasto.current = 0;
                    setArrastando(false);
                    if (o.busy || running) {
                      toast.info('Aguarde a operação em andamento terminar e solte os arquivos de novo.');
                      return;
                    }
                    void upload(e.dataTransfer.files);
                  }}
                >
                  <CabecalhoBloco id={idStart} icone={FolderOpen} titulo="1 Start — originais" descricao="PDF, JPG, PNG ou WEBP, até 20 MB cada">
                    <input
                      ref={input}
                      type="file"
                      multiple
                      className="hidden"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        upload(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <Button variant="outline" size="sm" disabled={o.busy || !!running} onClick={() => input.current?.click()}>
                      <Upload />
                      Adicionar documentos
                    </Button>
                    <Button variant="outline" size="sm" disabled={!files.some((f) => f.destino) || !!running} onClick={() => action('Baixar 3 Upload', exportPackage)}>
                      <Download />
                      Pacote 3 Upload
                    </Button>
                  </CabecalhoBloco>
                  {!files.length ? (
                    <div className="p-4">
                      <Empty text="Nenhum arquivo guardado neste caso." dica="Arraste os arquivos do computador para cá ou use “Adicionar documentos”." />
                    </div>
                  ) : (
                    <div className="divide-y">
                      {files.map((f) => (
                        <article key={f.id} className="px-4 py-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="flex items-center gap-2 break-all text-sm font-medium">
                                <FileText className="size-4 shrink-0 text-primary" />
                                {f.nome}
                              </p>
                              <p className="mt-0.5 pl-6 text-xs text-muted-foreground">
                                {Math.round(f.bytes / 1024).toLocaleString('pt-BR')} KB · {f.analise?.tipoDocumento ?? 'Conteúdo não analisado'} · {f.classe ?? 'E'}
                              </p>
                              {f.bytes > MAX_FINAL_BYTES && (
                                <p className="ml-6 mt-1.5 flex w-fit items-center gap-1 rounded-md border border-destructive-border bg-destructive-soft px-1.5 py-0.5 text-2xs font-medium text-destructive-soft-foreground">
                                  <AlertTriangle className="size-3 shrink-0" />
                                  Acima de 10.000 KB — tratamento manual necessário
                                </p>
                              )}
                              {f.contrato && (
                                <p className="ml-6 mt-1.5 flex w-fit items-center gap-1 rounded-md border border-destructive-border bg-destructive-soft px-1.5 py-0.5 text-2xs font-medium text-destructive-soft-foreground">
                                  <AlertTriangle className="size-3 shrink-0" />
                                  NÃO COPIADO — CONTRATO CLIENTE/ADVOCACIA
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" variant="outline" onClick={() => setPreview(f)}>
                                Examinar
                              </Button>
                              <Button size="sm" variant="outline" disabled={!!running || o.busy} onClick={() => analyseFile(f)}>
                                {running === f.id ? <Loader2 className="animate-spin" /> : <Sparkles />}
                                Analisar
                              </Button>
                            </div>
                          </div>
                          {f.analise && (
                            <div className="ml-6 mt-3 space-y-2 border-t pt-3 text-sm">
                              <p>{f.analise.detalhesCaso.join(' · ')}</p>
                              <p className="text-xs text-muted-foreground">
                                {f.analise.nomeTitular ?? 'Titular não localizado'} · Confiança {f.analise.confianca}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                <label className="flex items-center gap-2">
                                  <Checkbox checked={f.revisado} disabled={o.busy} onCheckedChange={(v) => action('Registrar conferência', () => patchFile(f.id, { revisado: v === true }))} />
                                  Conteúdo e integridade conferidos
                                </label>
                                <label className="flex items-center gap-2">
                                  <Checkbox
                                    checked={f.contrato}
                                    disabled={o.busy}
                                    onCheckedChange={(v) => action('Classificar contrato', () => patchFile(f.id, { contrato: v === true, classe: v ? 'F' : 'E', destino: undefined }))}
                                  />
                                  Contrato cliente/advocacia
                                </label>
                                <Select value={f.classe ?? 'E'} onValueChange={(v) => action('Salvar classificação', () => patchFile(f.id, { classe: v }))}>
                                  <SelectTrigger className="h-8 w-60" aria-label={`Classificação ${f.nome}`}>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {[
                                      ['A', 'A — Já existe / duplicado'],
                                      ['B', 'B — Novo documento'],
                                      ['C', 'C — Versão mais completa'],
                                      ['D', 'D — Documento diferente'],
                                      ['E', 'E — Revisão manual'],
                                      ['F', 'F — Contrato advocatício'],
                                    ].map(([v, l]) => (
                                      <SelectItem key={v} value={v ?? 'E'}>
                                        {l}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <Button size="sm" disabled={!finalAllowed(f) || f.classe === 'A' || !!f.destino || o.busy} onClick={() => action('Criar cópia final', () => copyFinal(f))}>
                                  <ShieldCheck />
                                  {f.destino ? 'Cópia final guardada' : 'Copiar para 3 Upload'}
                                </Button>
                              </div>
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                  {arrastando && (
                    <div
                      aria-hidden
                      className="entrada-suave pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-lg border-2 border-dashed border-primary bg-info-soft/95 px-4 text-center text-sm font-medium text-info-soft-foreground"
                    >
                      Solte para guardar em 1 Start (PDF, JPG, PNG ou WEBP, até 20 MB cada)
                    </div>
                  )}
                </section>
              </div>
            </TabsContent>

            <TabsContent value="fatos" className="mt-0">
              <div className="grid items-start gap-4 2xl:grid-cols-2">
                <Bloco titulo="Descrição do caso" icone={FileText}>
                  <div className="p-4">
                    <Textarea aria-label="Descrição do caso" value={fatos} onChange={(e) => setFatos(e.target.value)} className="min-h-64 leading-relaxed" />
                  </div>
                </Bloco>
                <Bloco titulo="Fontes verificadas e referências" icone={BookMarked}>
                  <div className="p-4">
                    <Textarea
                      aria-label="Fontes verificadas"
                      value={fontes}
                      onChange={(e) => setFontes(e.target.value)}
                      className="min-h-64 leading-relaxed"
                      placeholder="Documento, página, fato relacionado e referência jurídica verificada"
                    />
                  </div>
                </Bloco>
              </div>
            </TabsContent>

            <TabsContent value="peticao" className="mt-0">
              <section aria-labelledby={idMinuta} className="superficie min-w-0 overflow-hidden">
                <CabecalhoBloco
                  id={idMinuta}
                  icone={ScrollText}
                  titulo="Minuta — revisão da patrona"
                  descricao={
                    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', minutaAprovada ? 'text-success-soft-foreground' : 'text-pending-foreground')}>
                      {minutaAprovada ? <CheckCircle2 className="size-4 shrink-0" /> : <Clock className="size-4 shrink-0 text-warning-600" />}
                      {minutaAprovada ? 'Minuta aprovada pelo advogado' : 'Minuta aguardando aprovação jurídica'}
                    </span>
                  }
                >
                  <Button variant="outline" size="sm" disabled={!peticao} onClick={() => action('Exportar DOCX', exportDoc)}>
                    <Download />
                    DOCX
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!peticao || o.busy || !status?.canApprove || !status.checklist || (!dirty && status.draft)}
                    onClick={() => approvePart('draft')}
                  >
                    <ShieldCheck />
                    Aprovar minuta
                  </Button>
                  <Button
                    size="sm"
                    disabled={!peticao || o.busy || dirty || !status?.checklist || !status.draft}
                    onClick={() =>
                      action('Encaminhar à auditoria', async () => {
                        await revisar({ data: { casoId: c.id, acao: 'enviada' } });
                        await o.retry();
                        await o.avancarEtapa(c.id, 'enviado-auditoria');
                        void qc.invalidateQueries({ queryKey: ['dashboard'] });
                      })
                    }
                  >
                    <ShieldCheck />
                    Enviar à auditoria
                  </Button>
                </CabecalhoBloco>
                {work.pendencias?.length ? (
                  <div className="border-b border-pending-border bg-pending px-4 py-3 text-pending-foreground">
                    <h3 className="flex items-center gap-2 text-sm font-semibold">
                      <AlertTriangle className="size-4 shrink-0 text-warning-700" />
                      Pendências da minuta
                    </h3>
                    <ul className="ml-6 mt-1.5 list-disc space-y-1 pl-4 text-sm">
                      {work.pendencias.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <Tabs value={editorMode} onValueChange={setEditorMode}>
                  <div className="border-b px-4 py-2">
                    <TabsList aria-label="Modo de exibição da minuta">
                      <TabsTrigger value="edit">Editar texto</TabsTrigger>
                      <TabsTrigger value="preview">Visual Law · CS Lawyers</TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent value="edit" className="mt-0 p-4">
                    <Textarea aria-label="Petição inicial" value={peticao} onChange={(e) => setPeticao(e.target.value)} className="min-h-[620px] bg-card p-6 font-doc text-base leading-relaxed" />
                  </TabsContent>
                  <TabsContent value="preview" className="mt-0 p-4">
                    <PetitionPreview text={peticao} />
                  </TabsContent>
                </Tabs>
              </section>
            </TabsContent>

            <TabsContent value="teses" className="mt-0">
              <TesesEProvasCaso o={o} work={work} />
            </TabsContent>

            <TabsContent value="calculos" className="mt-0">
              <Bloco
                titulo="Memorial de cálculos"
                icone={Calculator}
                acoes={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!memorial}
                    onClick={() =>
                      action('Exportar memorial', async () => {
                        const { exportTextPDF } = await import('@/lib/legal/export');
                        await exportTextPDF(memorial, 'MEMORIAL DE CALCULOS.pdf');
                      })
                    }
                  >
                    <Download />
                    Memorial PDF
                  </Button>
                }
              >
                <div className="p-4">
                  <Textarea aria-label="Memorial de cálculos" value={memorial} onChange={(e) => setMemorial(e.target.value)} className="min-h-96 font-doc text-base" />
                </div>
              </Bloco>
            </TabsContent>
          </Tabs>
        </div>

        {/* Próximo passo: o que já foi feito, o passo atual e o que falta para ele (mesmas condições dos botões). */}
        <div className="grid min-w-0 gap-4 xl:mt-[3.25rem]">
          <Bloco titulo="Próximo passo" icone={Signpost} descricao="Do checklist ao envio à auditoria">
            <EtapasVerticais rotulo="Passos da produção do caso" passos={passos} />
          </Bloco>
          {devolvidos.length > 0 && <FilaRevisao itens={devolvidos} atual={c.id} para="/producao" />}
        </div>
      </div>

      <PedidoCliente aberto={pedido} onFechar={() => setPedido(false)} conversa={c} modelo={textosColeta(o.state?.respostasProntas).lembreteFaltantes} />

      <Dialog
        open={!!preview}
        onOpenChange={(v) => {
          if (!v) setPreview(undefined);
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="break-all">{preview?.nome}</DialogTitle>
          </DialogHeader>
          {preview && <FilePreview file={preview} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function FilePreview({ file }: { file: CaseFile }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  importEffect(file.path, setUrl, setError);
  return error ? (
    <p className="text-destructive">{error}</p>
  ) : !url ? (
    <Loader2 className="animate-spin" />
  ) : file.mime === 'application/pdf' ? (
    <iframe title="Documento original" src={url} className="h-[60vh] w-full border" />
  ) : (
    <img src={url} alt="Documento original" className="max-h-[60vh] w-full object-contain" />
  );
}
function importEffect(path: string, set: (v: string) => void, error: (v: string) => void) {
  useEffect(() => {
    let url = '';
    let active = true;
    readFile(path)
      .then((blob) => {
        url = URL.createObjectURL(blob);
        if (active) set(url);
      })
      .catch(() => error('Não foi possível abrir o arquivo.'));
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
}
