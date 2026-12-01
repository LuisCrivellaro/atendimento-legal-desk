import { useState, type FormEvent } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save, Plus, X, Sparkles, History, Loader2, AlertTriangle, CheckCircle2, CircleDot, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { confirmar } from '@/components/confirmar';
import { OfficePage, Empty, action, type Office } from './shared';
import { TextoExpansivel } from './blocos';
import { runLegalAI } from '@/lib/office.functions';
import type { Conversa } from '@/lib/mock-data';
import type { OfficeState } from '@/lib/office';
import { dataHoraCurta } from '@/lib/atendimento';
import { situacaoInstrucao } from '@/lib/atendimento/instrucoes-operacionais';
import { lerInstrucoesOperacionaisAnne } from '@/lib/atendimento/instrucoes-operacionais.functions';
import { InstrucoesOperacionais } from './instrucoes-operacionais';
export function TrainingPage(){return <OfficePage title="Treinamento de IA">{(o,c)=><Training o={o} c={c}/>}</OfficePage>;}

// Refinamento de 01/12/2026: abas por tipo de ajuste (orientações versionadas, avisos operacionais que valem na hora,
// teste e versões), estado de salvamento sempre visível e textos que dizem quando cada mudança passa a valer.
type Aba = 'orientacoes' | 'avisos' | 'testes' | 'historico';
type Versao = OfficeState['training']['versoes'][number];
const mesmaLista = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function Training({ o, c }: { o: Office; c: Conversa }) {
  const training = o.state?.training;
  const [instructions, setInstructions] = useState(training?.instrucoes ?? '');
  const [forbidden, setForbidden] = useState(training?.proibidos ?? []);
  const [term, setTerm] = useState('');
  const [repetido, setRepetido] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [aba, setAba] = useState<Aba>('orientacoes');
  const ai = useServerFn(runLegalAI);
  // Mesma consulta (mesma chave) da aba de avisos: só para o contador de instruções ativas na aba.
  const lerAvisos = useServerFn(lerInstrucoesOperacionaisAnne);
  const avisos = useQuery({ queryKey: ['instrucoes-operacionais-anne'], queryFn: () => lerAvisos(), staleTime: 30000, retry: false });
  const avisosAtivos = (avisos.data?.lista ?? []).filter(i => situacaoInstrucao(i) === 'ativa').length;
  const versoes = training?.versoes ?? [];
  const exemplos = training?.exemplos ?? [];
  const salvos = training?.proibidos ?? [];
  // Rascunho diferente do que está gravado (é o que a Anne lê): mostra "Alterações não salvas" até salvar uma versão.
  const alterado = instructions !== (training?.instrucoes ?? '') || !mesmaLista(forbidden, salvos);
  const proibidosNaResposta = forbidden.filter(t => answer.toLowerCase().includes(t.toLowerCase()));
  const save = () => o.save(s => ({ ...s, training: { ...s.training, instrucoes: instructions, proibidos: forbidden, versoes: [{ id: crypto.randomUUID(), data: new Date().toISOString(), instrucoes: instructions, proibidos: forbidden }, ...s.training.versoes] } }));
  const adicionarTermo = (e: FormEvent) => {
    e.preventDefault();
    const t = term.trim();
    if (!t) return;
    if (forbidden.includes(t)) { setRepetido(t); return; }
    setForbidden([...forbidden, t]);
    setTerm('');
    setRepetido('');
  };
  const restaurar = async (v: Versao, n: number) => {
    if (alterado && !(await confirmar({ titulo: `Restaurar a versão ${n} como rascunho?`, descricao: 'As alterações ainda não salvas nas orientações serão trocadas pelo texto desta versão.', confirmar: 'Restaurar versão' }))) return;
    setInstructions(v.instrucoes);
    setForbidden(v.proibidos);
    setAba('orientacoes');
    toast.info(`Versão ${n} restaurada como rascunho.`, { description: 'Revise e clique em “Salvar versão” para a Anne passar a usar este texto.' });
  };
  const estadoSalvamento = o.busy
    ? <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" />Salvando…</span>
    : alterado
      ? <span className="inline-flex items-center gap-1.5 text-xs font-medium text-pending-foreground"><CircleDot aria-hidden className="size-3.5 text-warning-600" />Alterações não salvas</span>
      : versoes[0]
        ? <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCircle2 aria-hidden className="size-3.5 text-success" />Versão {versoes.length} salva em {dataHoraCurta(versoes[0].data)}</span>
        : <span className="text-xs text-muted-foreground">Nenhuma versão salva</span>;
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="text-xs text-muted-foreground">Orientações pessoais · Modelo Lovable AI · {plural(versoes.length, 'versão salva', 'versões salvas')}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-live="polite">{estadoSalvamento}</span>
        <Button variant={alterado ? 'default' : 'outline'} disabled={o.busy || !instructions.trim()} onClick={() => action('Salvar nova versão', save)}><Save />Salvar versão</Button>
      </div>
    </div>
    <Tabs value={aba} onValueChange={v => setAba(v as Aba)}>
      <TabsList className="mb-5 flex h-auto flex-wrap justify-start">
        <TabsTrigger value="orientacoes" className="gap-1.5">Orientações{alterado && <span aria-hidden className="size-1.5 rounded-full bg-warning-600" />}</TabsTrigger>
        <TabsTrigger value="avisos" className="gap-1.5">Avisos operacionais{avisosAtivos > 0 && <span className={badgeVariants()}>{avisosAtivos}<span className="sr-only">{avisosAtivos === 1 ? ' ativo' : ' ativos'}</span></span>}</TabsTrigger>
        <TabsTrigger value="testes">Teste de respostas</TabsTrigger>
        <TabsTrigger value="historico" className="gap-1.5">Versões{versoes.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">{versoes.length}</span>}</TabsTrigger>
      </TabsList>

      <TabsContent value="orientacoes" className="mt-0">
        <div className="grid gap-x-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section className="mb-6 min-w-0">
            <div className="mb-3">
              <h2 className="section-title">Instruções de atendimento</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">A Anne segue estas orientações ao responder. As mudanças só valem depois de “Salvar versão”.</p>
            </div>
            <Textarea value={instructions} onChange={e => setInstructions(e.target.value)} aria-label="Instruções de IA" className="min-h-60 leading-relaxed lg:min-h-80" />
          </section>
          <section className="mb-6 min-w-0">
            <div className="mb-3">
              <h2 className="section-title">Não pode dizer <span className="font-normal tabular-nums text-muted-foreground">({forbidden.length})</span></h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Temas e expressões que a Anne não usa nas respostas. Também valem depois de “Salvar versão”.</p>
            </div>
            <form className="flex gap-2" onSubmit={adicionarTermo}>
              <Input aria-label="Novo tema proibido" value={term} onChange={e => { setTerm(e.target.value); setRepetido(''); }} placeholder="Tema ou expressão" autoComplete="off" />
              <Button type="submit" size="icon" className="shrink-0" aria-label="Adicionar tema proibido" title="Adicionar tema" disabled={!term.trim()}><Plus /></Button>
            </form>
            <p aria-live="polite" className={repetido ? 'mt-1.5 text-xs text-pending-foreground' : 'sr-only'}>{repetido && `“${repetido}” já está na lista.`}</p>
            <div className="mt-3">
              {forbidden.length ? <ul className="superficie divide-y">{forbidden.map((f, i) => <li key={i} className="flex min-h-10 items-center justify-between gap-3 py-1 pl-3 pr-1 text-sm"><span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 break-words">{f}</span>{!salvos.includes(f) && <span className={badgeVariants({ variant: 'warning' })}>Não salvo</span>}</span><Button size="icon-sm" variant="ghost" className="shrink-0" aria-label={`Remover ${f}`} title="Remover tema" onClick={() => setForbidden(forbidden.filter((_, x) => x !== i))}><X /></Button></li>)}</ul> : <Empty text="Nenhum tema cadastrado." dica="Adicione um tema e salve uma versão para a Anne passar a evitá-lo." />}
            </div>
          </section>
        </div>
      </TabsContent>

      {/* Montada sempre: trocar de aba não apaga uma instrução operacional que esteja sendo escrita. */}
      <TabsContent value="avisos" forceMount className="mt-0 data-[state=inactive]:hidden">
        <InstrucoesOperacionais />
      </TabsContent>

      <TabsContent value="testes" className="mt-0">
        <div className="grid gap-x-6 lg:grid-cols-2">
          <section className="mb-6 min-w-0">
            <h2 className="section-title mb-3">Mensagem de teste</h2>
            <Textarea aria-label="Mensagem de teste" value={question} onChange={e => setQuestion(e.target.value)} placeholder="Escreva como o cliente escreveria…" className="min-h-44" />
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button disabled={!question.trim() || busy || o.busy} onClick={async () => { setBusy(true); await action('Testar resposta de IA', async () => { await save(); const r = await ai({ data: { casoId: c.id, kind: 'training', question } }); setAnswer(r.texto); }); setBusy(false); }}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}{busy ? 'Testando…' : 'Testar resposta'}</Button>
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">Antes de testar, as orientações atuais são salvas como nova versão. Caso usado: {c.nome}.</p>
            </div>
          </section>
          <section className="mb-6 min-w-0">
            <h2 className="section-title mb-3">Resposta para revisão</h2>
            <Textarea aria-label="Resposta de teste" aria-busy={busy} value={answer} onChange={e => setAnswer(e.target.value)} placeholder={busy ? 'Gerando a resposta…' : 'A resposta aparece aqui para você revisar e corrigir.'} className="min-h-44" />
            {proibidosNaResposta.length > 0 && <p role="alert" className="mt-2 flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground"><AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />A resposta contém tema proibido ({proibidosNaResposta.join(', ')}). Revise antes de guardar.</p>}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant="outline" disabled={!answer || o.busy || proibidosNaResposta.length > 0} onClick={() => action('Guardar exemplo revisado', () => o.save(s => ({ ...s, training: { ...s.training, exemplos: [...s.training.exemplos, { pergunta: question, resposta: answer }] } })))}><Save />Guardar exemplo revisado</Button>
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">Fica salvo na hora; a Anne usa os exemplos revisados como referência.</p>
            </div>
          </section>
        </div>
        <section className="min-w-0">
          <h2 className="section-title mb-3">Exemplos revisados <span className="font-normal tabular-nums text-muted-foreground">({exemplos.length})</span></h2>
          {exemplos.length ? <ul className="superficie divide-y">{exemplos.map((e, i) => <li key={i} className="p-3 text-sm"><p className="break-words font-medium">{e.pergunta}</p><TextoExpansivel texto={e.resposta} linhas={3} className="mt-1 text-muted-foreground" /></li>)}</ul> : <Empty text="Nenhum exemplo revisado." dica="Teste uma mensagem, corrija a resposta e guarde como exemplo." />}
        </section>
      </TabsContent>

      <TabsContent value="historico" className="mt-0">
        <section className="min-w-0">
          <h2 className="section-title mb-3">Histórico de versões</h2>
          {!versoes.length ? <Empty text="Nenhuma versão registrada." dica="Cada “Salvar versão” e cada teste de resposta guardam uma versão aqui." /> : <ol className="superficie divide-y">{versoes.map((v, i) => {
            const n = versoes.length - i;
            const atual = i === 0 && v.instrucoes === training?.instrucoes && mesmaLista(v.proibidos, salvos);
            return <li key={v.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><History aria-hidden className="size-4 text-muted-foreground" />Versão {n}</h3>
                  <span className="text-xs tabular-nums text-muted-foreground">{dataHoraCurta(v.data)}</span>
                  {atual && <Badge variant="success">Versão atual</Badge>}
                </div>
                <Button size="sm" variant="outline" onClick={() => void restaurar(v, n)}><RotateCcw />Restaurar como rascunho</Button>
              </div>
              <TextoExpansivel texto={v.instrucoes} linhas={4} className="mt-2 max-w-4xl text-sm" />
              {v.proibidos.length > 0 && <p className="mt-2 max-w-4xl text-xs text-muted-foreground"><span className="font-medium text-foreground">Não pode dizer:</span> {v.proibidos.join(' · ')}</p>}
            </li>;
          })}</ol>}
        </section>
      </TabsContent>
    </Tabs>
  </>;
}
