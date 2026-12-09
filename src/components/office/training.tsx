import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save, Plus, X, Sparkles, History, Loader2, AlertTriangle, CheckCircle2, RotateCcw, ScrollText, Ban, MessageSquareText, BookCheck, Send, Check, FileCode2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { confirmar } from '@/components/confirmar';
import { useAvisoSemSalvar } from '@/hooks/use-aviso-sem-salvar';
import { OfficePage, Bloco, Empty, type Office } from './shared';
import { SecaoRecolhivel, TextoExpansivel } from './blocos';
import { decidirTreinamento, lerPromptsDoSistema, salvarTreinamento, testarAnne } from '@/lib/treinamento.functions';
import { codigoVersao, desatualizada, idEmVigor, pendentes, semAutor, situacaoVersao, versaoEmVigor, type Exemplo, type Treinamento, type VersaoTreinamento } from '@/lib/treinamento';
import { defaultState } from '@/lib/office';
import { dataHoraCurta, forbiddenTopics } from '@/lib/atendimento';
import { situacaoInstrucao } from '@/lib/atendimento/instrucoes-operacionais';
import { lerInstrucoesOperacionaisAnne } from '@/lib/atendimento/instrucoes-operacionais.functions';
import { InstrucoesOperacionais } from './instrucoes-operacionais';
import { BaseJuridicaPainel } from './base-juridica-painel';
import { lerBase, pendentesBase } from '@/lib/base-juridica';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { supabase } from '@/integrations/supabase/client';

// Redesenho de 03/12/2026 (estrutura do Studio Admin, MIT: https://github.com/arhamkhnz/next-shadcn-admin-dashboard):
// cada aba é um conjunto de blocos com cabeçalho de 48px (`Bloco`), sem caixa dentro de caixa.
// A28 (09/12/2026): as orientações mudam só pelo servidor, com autor; quem não é sênior/admin propõe e a versão vale
// depois da aprovação. O teste usa a Anne de verdade (mesmo modelo e mesmas regras) sem salvar nem publicar o rascunho.
export function TrainingPage(){return <OfficePage title="Treinamento de IA" descricao="Orientações da Anne e base jurídica por área · versões com autor e aprovação">{(o)=><Training o={o}/>}</OfficePage>;}

type Aba = 'orientacoes' | 'avisos' | 'testes' | 'historico' | 'teses' | 'sistema';
const mesmaLista = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function usePodeAprovar() {
  const { user } = AuthRoute.useRouteContext();
  const roles = useQuery({ queryKey: ['attendance-roles', user.id], queryFn: async () => {
    const r = await supabase.from('user_roles').select('role').eq('user_id', user.id);
    if (r.error) throw r.error;
    return r.data.map(x => x.role);
  } });
  return roles.data?.some(x => x === 'admin' || x === 'advogada_senior') ?? false;
}

function Training({ o }: { o: Office }) {
  const training: Treinamento = { ...defaultState.training, ...o.state?.training, versoes: o.state?.training?.versoes ?? [] };
  const gestor = usePodeAprovar();
  const qc = useQueryClient();
  const salvar = useServerFn(salvarTreinamento);
  const decidir = useServerFn(decidirTreinamento);
  const testar = useServerFn(testarAnne);
  const [instructions, setInstructions] = useState(training.instrucoes);
  const [forbidden, setForbidden] = useState(training.proibidos);
  // Versão em vigor de que o rascunho partiu: o servidor recusa salvar por cima de uma versão que a pessoa não viu.
  const [base, setBase] = useState(idEmVigor(training));
  const [nota, setNota] = useState('');
  const [term, setTerm] = useState('');
  const [repetido, setRepetido] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [teste, setTeste] = useState<{ acao: string; encaminharEquipe: boolean; proibidos: string[]; modelo: string } | null>(null);
  const [testando, setTestando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [recusando, setRecusando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [aba, setAba] = useState<Aba>('orientacoes');
  const [instrucaoPendente, setInstrucaoPendente] = useState(false);
  const lerAvisos = useServerFn(lerInstrucoesOperacionaisAnne);
  const avisos = useQuery({ queryKey: ['instrucoes-operacionais-anne'], queryFn: () => lerAvisos(), staleTime: 30000, retry: false });
  const avisosAtivos = (avisos.data?.lista ?? []).filter(i => situacaoInstrucao(i) === 'ativa').length;
  const versoes = training.versoes;
  const abertas = pendentes(training);
  const basePendentes = pendentesBase(lerBase(o.state?.baseJuridica)).length;
  const emVigor = versaoEmVigor(training);
  // Rascunho diferente do que está em vigor (é o que a Anne lê).
  const alterado = instructions !== training.instrucoes || !mesmaLista(forbidden, training.proibidos);
  useAvisoSemSalvar(alterado || instrucaoPendente);
  // Quando a versão em vigor muda (aprovação, ou outra pessoa salvou), o editor sem rascunho acompanha a nova versão;
  // um rascunho aberto fica como está, e o servidor recusa salvá-lo por cima de uma versão que a pessoa não viu.
  const vigorAnterior = useRef({ instrucoes: training.instrucoes, proibidos: training.proibidos });
  useEffect(() => {
    const antes = vigorAnterior.current;
    vigorAnterior.current = { instrucoes: training.instrucoes, proibidos: training.proibidos };
    if (instructions !== antes.instrucoes || !mesmaLista(forbidden, antes.proibidos)) return;
    setInstructions(training.instrucoes);
    setForbidden(training.proibidos);
    setBase(idEmVigor(training));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training.versaoAtual, training.instrucoes, training.proibidos.join('\n')]);
  const proibidosNaResposta = answer ? forbiddenTopics(answer, forbidden) : [];

  const atualizar = () => qc.invalidateQueries({ queryKey: ['office'] });
  const gravar = async (rascunho: { instrucoes: string; proibidos: string[]; exemplos: Exemplo[] }, opts: { nota?: string; base: string; sucesso: string }) => {
    setGravando(true);
    try {
      const r = await salvar({ data: { ...rascunho, base: opts.base, ...(opts.nota?.trim() ? { nota: opts.nota.trim() } : {}) } });
      if (!r.ok) {
        toast.error(r.erro);
        return null;
      }
      toast.success(r.aprovada ? opts.sucesso : 'Versão enviada para aprovação.', { description: r.aprovada ? 'A Anne passa a usar esta versão nas próximas respostas.' : 'A Anne continua com a versão em vigor até a advogada sênior ou a administração aprovar.' });
      return r;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o treinamento.');
      return null;
    } finally {
      await atualizar();
      setGravando(false);
    }
  };
  const salvarRascunho = async () => {
    const r = await gravar({ instrucoes: instructions, proibidos: forbidden, exemplos: training.exemplos }, { nota, base, sucesso: 'Versão salva e aprovada.' });
    if (!r) return;
    setNota('');
    // A proposta fica em Versões; o editor volta ao que está em vigor (é o que a Anne lê).
    setInstructions(r.training.instrucoes);
    setForbidden(r.training.proibidos);
    setBase(idEmVigor(r.training));
  };
  const adicionarTermo = (e: FormEvent) => {
    e.preventDefault();
    const t = term.trim();
    if (!t) return;
    if (forbidden.includes(t)) { setRepetido(t); return; }
    setForbidden([...forbidden, t]);
    setTerm('');
    setRepetido('');
  };
  const abrirComoRascunho = async (v: VersaoTreinamento, n: number) => {
    if (alterado && !(await confirmar({ titulo: `Abrir a versão ${n} como rascunho?`, descricao: 'As alterações ainda não salvas nas orientações serão trocadas pelo texto desta versão.', confirmar: 'Abrir como rascunho' }))) return;
    setInstructions(v.instrucoes);
    setForbidden(v.proibidos);
    setBase(idEmVigor(training));
    setAba('orientacoes');
    toast.info(`Versão ${n} aberta como rascunho.`, { description: gestor ? 'Revise e clique em “Salvar versão” para a Anne passar a usar este texto.' : 'Revise e clique em “Propor versão” para enviar à aprovação.' });
  };
  const decidirVersao = async (v: VersaoTreinamento, decisao: 'aprovar' | 'recusar') => {
    setGravando(true);
    try {
      const r = await decidir({ data: { versaoId: v.id, decisao, ...(decisao === 'recusar' && motivo.trim() ? { motivo: motivo.trim() } : {}) } });
      if (!r.ok) { toast.error(r.erro); return; }
      toast.success(decisao === 'aprovar' ? 'Versão aprovada.' : 'Versão recusada.', decisao === 'aprovar' ? { description: 'A Anne passa a usar esta versão nas próximas respostas.' } : undefined);
      setRecusando(null);
      setMotivo('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível registrar a decisão.');
    } finally {
      await atualizar();
      setGravando(false);
    }
  };
  const rodarTeste = async () => {
    setTestando(true);
    setAnswer('');
    setTeste(null);
    try {
      const r = await testar({ data: { instrucoes: instructions, proibidos: forbidden, exemplos: training.exemplos, mensagem: question } });
      setAnswer(r.mensagem);
      setTeste({ acao: r.acao, encaminharEquipe: r.encaminharEquipe, proibidos: r.proibidos, modelo: r.modelo });
    } catch (e) {
      toast.error('O teste não rodou.', { description: e instanceof Error ? e.message : undefined });
    } finally {
      setTestando(false);
    }
  };
  const guardarExemplo = () => gravar(
    { instrucoes: training.instrucoes, proibidos: training.proibidos, exemplos: [...training.exemplos, { pergunta: question, resposta: answer }] },
    { base: idEmVigor(training), nota: 'Exemplo revisado acrescentado', sucesso: 'Exemplo guardado.' },
  );

  const ocupado = gravando || o.busy;
  const estadoSalvamento = gravando
    ? <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 aria-hidden className="size-3.5 animate-spin" />Salvando…</span>
    : alterado
      ? <span className="inline-flex items-center gap-1.5 text-xs font-medium text-pending-foreground"><span aria-hidden className="size-1.5 rounded-full bg-pending-strong" />Alterações não salvas</span>
      : emVigor
        ? <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCircle2 aria-hidden className="size-3.5 text-success" />Em vigor desde {dataHoraCurta(emVigor.decididaEm ?? emVigor.data)}{emVigor.decididaPorNome ? `, aprovada por ${emVigor.decididaPorNome}` : ''}</span>
        : <span className="text-xs text-muted-foreground">Orientações iniciais, sem versão registrada</span>;

  return (
    <Tabs value={aba} onValueChange={v => setAba(v as Aba)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 max-w-full">
          <TabsList aria-label="Seções do treinamento" className="h-auto max-w-full flex-wrap justify-start gap-y-1">
            <TabsTrigger value="orientacoes" className="gap-1.5">Orientações{alterado && <span aria-hidden className="size-1.5 rounded-full bg-warning-600" />}</TabsTrigger>
            <TabsTrigger value="avisos" className="gap-1.5">Avisos operacionais{avisosAtivos > 0 && <span className={badgeVariants()}>{avisosAtivos}<span className="sr-only">{avisosAtivos === 1 ? ' ativo' : ' ativos'}</span></span>}</TabsTrigger>
            <TabsTrigger value="testes">Teste com a Anne</TabsTrigger>
            <TabsTrigger value="historico" className="gap-1.5">Versões{abertas.length > 0 ? <span className={badgeVariants({ variant: 'warning' })}>{abertas.length}<span className="sr-only">{abertas.length === 1 ? ' aguardando aprovação' : ' aguardando aprovação'}</span></span> : <span className="text-2xs tabular-nums text-muted-foreground">{versoes.length}<span className="sr-only">{versoes.length === 1 ? ' versão' : ' versões'}</span></span>}</TabsTrigger>
            <TabsTrigger value="teses" className="gap-1.5">Teses e provas{basePendentes > 0 && <span className={badgeVariants({ variant: 'warning' })}>{basePendentes}<span className="sr-only"> aguardando aprovação</span></span>}</TabsTrigger>
            <TabsTrigger value="sistema">Regras do sistema</TabsTrigger>
          </TabsList>
        </div>
        {aba !== 'teses' && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span aria-live="polite">{estadoSalvamento}</span>
          {alterado && <Input aria-label="O que mudou (opcional)" value={nota} onChange={e => setNota(e.target.value)} maxLength={300} placeholder="O que mudou (opcional)" className="h-9 w-56" />}
          <Button variant={alterado ? 'default' : 'outline'} disabled={ocupado || !alterado || !instructions.trim()} onClick={() => void salvarRascunho()}>{gestor ? <Save /> : <Send />}{gestor ? 'Salvar versão' : 'Propor versão'}</Button>
        </div>}
      </div>
      {abertas.length > 0 && aba !== 'teses' && (
        <p role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-pending-border bg-pending px-3 py-2 text-sm text-pending-foreground">
          <Clock aria-hidden className="size-4 shrink-0" />
          {plural(abertas.length, 'versão aguardando aprovação', 'versões aguardando aprovação')}. A Anne continua com a versão em vigor até a decisão.
          <Button size="sm" variant="link" className="h-auto p-0 text-pending-foreground underline" onClick={() => setAba('historico')}>{gestor ? 'Revisar' : 'Ver'}</Button>
        </p>
      )}

      <TabsContent value="orientacoes" className="mt-0">
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Bloco titulo="Instruções de atendimento" icone={ScrollText} descricao={gestor ? 'A Anne segue estas orientações ao responder. As mudanças valem depois de “Salvar versão”.' : 'A Anne segue estas orientações ao responder. As mudanças valem depois que a advogada sênior ou a administração aprovar a versão proposta.'}>
            <div className="p-4">
              <Textarea value={instructions} onChange={e => setInstructions(e.target.value)} aria-label="Instruções de IA" className="min-h-60 leading-relaxed lg:min-h-96" />
            </div>
          </Bloco>
          <Bloco
            titulo={<>Não pode dizer <span className="font-normal tabular-nums text-muted-foreground">({forbidden.length})</span></>}
            icone={Ban}
            descricao="Temas e expressões que a Anne não usa nas respostas. Valem junto com a versão."
          >
            <div className="border-b p-4">
              <form className="flex gap-2" onSubmit={adicionarTermo}>
                <Input aria-label="Novo tema proibido" value={term} onChange={e => { setTerm(e.target.value); setRepetido(''); }} placeholder="Tema ou expressão" autoComplete="off" />
                <Button type="submit" size="icon" className="shrink-0" aria-label="Adicionar tema proibido" title="Adicionar tema" disabled={!term.trim()}><Plus /></Button>
              </form>
              <p aria-live="polite" className={repetido ? 'mt-1.5 text-xs text-pending-foreground' : 'sr-only'}>{repetido && `“${repetido}” já está na lista.`}</p>
            </div>
            {forbidden.length ? (
              <ul className="max-h-[26rem] divide-y overflow-y-auto">
                {forbidden.map((f, i) => (
                  <li key={i} className="flex min-h-11 items-center justify-between gap-3 py-1.5 pl-4 pr-2 text-sm">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><span className="min-w-0 break-words">{f}</span>{!training.proibidos.includes(f) && <span className={badgeVariants({ variant: 'warning' })}>Não salvo</span>}</span>
                    <Button size="icon-sm" variant="ghost" className="shrink-0" aria-label={`Remover ${f}`} title="Remover tema" onClick={() => setForbidden(forbidden.filter((_, x) => x !== i))}><X /></Button>
                  </li>
                ))}
              </ul>
            ) : <div className="px-3 py-1"><Empty compacto text="Nenhum tema cadastrado." dica="Adicione um tema e salve a versão para a Anne passar a evitá-lo." /></div>}
          </Bloco>
        </div>
      </TabsContent>

      {/* Montada sempre: trocar de aba não apaga uma instrução operacional que esteja sendo escrita. */}
      <TabsContent value="avisos" forceMount className="mt-0 data-[state=inactive]:hidden">
        <InstrucoesOperacionais onPendenteChange={setInstrucaoPendente} />
      </TabsContent>

      <TabsContent value="testes" className="mt-0">
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Bloco titulo="Mensagem de teste" icone={MessageSquareText}>
            <div className="p-4">
              <Textarea aria-label="Mensagem de teste" value={question} onChange={e => setQuestion(e.target.value)} placeholder="Escreva como o cliente escreveria…" className="min-h-44" />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3">
              <Button disabled={!question.trim() || testando || !instructions.trim()} onClick={() => void rodarTeste()}>{testando ? <Loader2 className="animate-spin" /> : <Sparkles />}{testando ? 'Testando…' : 'Testar com a Anne'}</Button>
              <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">Usa o rascunho da tela{alterado ? ' (com as alterações não salvas)' : ''}, o mesmo modelo e as mesmas regras fixas da Anne, numa conversa de teste com cliente já atendido. Nada é salvo nem enviado; a agenda e as conferências finais do servidor não entram no teste.</p>
            </div>
          </Bloco>
          <Bloco titulo="Resposta para revisão" icone={Sparkles}>
            <div className="p-4">
              <Textarea aria-label="Resposta de teste" aria-busy={testando} value={answer} onChange={e => setAnswer(e.target.value)} placeholder={testando ? 'A Anne está respondendo…' : 'A resposta aparece aqui para você revisar e corrigir.'} className="min-h-44" />
              {teste && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Modelo {teste.modelo}.{teste.encaminharEquipe ? ' A Anne passaria a conversa para a equipe.' : ''}{teste.acao === 'rascunho' ? ' A Anne guardaria como rascunho para a equipe conferir, sem enviar.' : teste.acao === 'nenhuma' ? ' A Anne não responderia.' : ''}
                </p>
              )}
              {proibidosNaResposta.length > 0 && <p role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground"><AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />A resposta contém tema proibido ({proibidosNaResposta.join(', ')}). Revise antes de guardar.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3">
              <Button variant="outline" disabled={!answer.trim() || !question.trim() || ocupado || proibidosNaResposta.length > 0} onClick={() => void guardarExemplo()}>{gestor ? <Save /> : <Send />}{gestor ? 'Guardar exemplo revisado' : 'Propor exemplo revisado'}</Button>
              <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">{gestor ? 'Entra na versão em vigor na hora; a Anne usa os exemplos revisados como referência.' : 'Vai para aprovação junto com a versão em vigor; a Anne usa depois de aprovado.'}</p>
            </div>
          </Bloco>
        </div>
        <Bloco className="mt-4" titulo={<>Exemplos revisados <span className="font-normal tabular-nums text-muted-foreground">({training.exemplos.length})</span></>} icone={BookCheck}>
          {training.exemplos.length
            ? <ul className="divide-y">{training.exemplos.map((e, i) => <li key={i} className="px-4 py-3 text-sm"><p className="break-words font-medium">{e.pergunta}</p><TextoExpansivel texto={e.resposta} linhas={3} className="mt-1 max-w-4xl text-muted-foreground" /></li>)}</ul>
            : <div className="px-3 py-1"><Empty compacto text="Nenhum exemplo revisado." dica="Teste uma mensagem, corrija a resposta e guarde como exemplo." /></div>}
        </Bloco>
      </TabsContent>

      <TabsContent value="historico" className="mt-0">
        <Bloco titulo="Histórico de versões" icone={History} descricao={`${plural(versoes.length, 'versão', 'versões')}. Quem propôs, quem decidiu e quando ficam registrados.`}>
          {!versoes.length ? <div className="px-3 py-1"><Empty compacto text="Nenhuma versão registrada." dica={gestor ? 'Cada “Salvar versão” registra uma versão aqui.' : 'Cada “Propor versão” registra uma versão aqui, para aprovação.'} /></div> : <ol className="divide-y">{versoes.map((v, i) => {
            const n = versoes.length - i;
            const situacao = situacaoVersao(v);
            const atual = v.id === emVigor?.id;
            const antiga = desatualizada(training, v);
            return <li key={v.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="text-sm font-semibold">Versão {n}</h3>
                  <span className="text-xs tabular-nums text-muted-foreground">{dataHoraCurta(v.data)}</span>
                  {!semAutor(v) && <span className="font-mono text-xs text-muted-foreground" title="Código que aparece nas respostas da Anne feitas com esta versão">{codigoVersao(v.id)}</span>}
                  {atual ? <Badge variant="success">Em vigor</Badge> : situacao === 'proposta' ? <Badge variant="warning">Aguardando aprovação</Badge> : situacao === 'recusada' ? <Badge variant="outline">Recusada</Badge> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {situacao === 'proposta' && gestor && (
                    <>
                      <Button size="sm" disabled={ocupado || antiga} title={antiga ? 'Partiu de uma versão que não está mais em vigor' : undefined} onClick={() => void decidirVersao(v, 'aprovar')}><Check />Aprovar</Button>
                      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => { setRecusando(recusando === v.id ? null : v.id); setMotivo(''); }}><X />Recusar</Button>
                    </>
                  )}
                  <Button size="sm" variant="outline" onClick={() => void abrirComoRascunho(v, n)}><RotateCcw />Abrir como rascunho</Button>
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {semAutor(v) ? 'Versão anterior a 09/12/2026, sem registro de autor.'
                  : situacao === 'aprovada' && v.decididaEm === v.data ? <>Salva por <span className="text-foreground">{v.autorNome}</span>, já aprovada (sênior ou administração).</>
                  : <>Proposta por <span className="text-foreground">{v.autorNome}</span>{situacao !== 'proposta' && v.decididaPorNome ? <>; {situacao === 'recusada' ? 'recusada' : 'aprovada'} por <span className="text-foreground">{v.decididaPorNome}</span> em {dataHoraCurta(v.decididaEm ?? v.data)}</> : null}.</>}
                {v.nota && <> O que mudou: {v.nota}</>}
                {v.motivo && <> Motivo: {v.motivo}</>}
              </p>
              {antiga && <p className="mt-1 text-xs text-pending-foreground">Partiu de uma versão que não está mais em vigor: para aprovar, abra como rascunho, confira com a versão atual e proponha de novo.</p>}
              {recusando === v.id && (
                <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void decidirVersao(v, 'recusar'); }}>
                  <Input aria-label="Motivo da recusa (opcional)" value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} placeholder="Motivo (opcional)" className="h-9 max-w-md flex-1" />
                  <Button type="submit" size="sm" variant="destructive" disabled={ocupado}>Confirmar recusa</Button>
                </form>
              )}
              <TextoExpansivel texto={v.instrucoes} linhas={4} className="mt-2 max-w-4xl text-sm" />
              {v.proibidos.length > 0 && <p className="mt-2 max-w-4xl text-xs text-muted-foreground"><span className="font-medium text-foreground">Não pode dizer:</span> {v.proibidos.join(' · ')}</p>}
              {v.exemplos && <p className="mt-1 text-xs text-muted-foreground">{plural(v.exemplos.length, 'exemplo revisado', 'exemplos revisados')}</p>}
            </li>;
          })}</ol>}
        </Bloco>
      </TabsContent>

      <TabsContent value="teses" forceMount className="mt-0 data-[state=inactive]:hidden">
        <BaseJuridicaPainel o={o} gestor={gestor} />
      </TabsContent>
      <TabsContent value="sistema" className="mt-0">
        <PromptsDoSistema ativo={aba === 'sistema'} />
      </TabsContent>
    </Tabs>
  );
}

/** Prompts fixos do código, só leitura: o que a equipe ajusta aqui se soma a eles, sem substituí-los. */
function PromptsDoSistema({ ativo }: { ativo: boolean }) {
  const ler = useServerFn(lerPromptsDoSistema);
  const q = useQuery({ queryKey: ['prompts-do-sistema'], queryFn: () => ler(), enabled: ativo, staleTime: Infinity, retry: false });
  return (
    <Bloco titulo="Regras fixas do sistema" icone={FileCode2} descricao="Textos que a Anne e a IA jurídica sempre recebem. Só mudam com uma nova versão do sistema; as orientações das outras abas se somam a eles.">
      {q.isLoading ? (
        <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin" />Carregando…</p>
      ) : q.error ? (
        <p role="status" className="px-4 py-6 text-sm text-muted-foreground">Não foi possível abrir as regras do sistema agora.</p>
      ) : (
        <div className="grid gap-2 p-4">
          {(q.data ?? []).map(p => (
            <SecaoRecolhivel key={p.id} titulo={p.titulo} resumo={p.uso} nivel={3}>
              <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-subtle p-3 font-sans text-xs leading-relaxed">{p.texto}</pre>
            </SecaoRecolhivel>
          ))}
        </div>
      )}
    </Bloco>
  );
}
