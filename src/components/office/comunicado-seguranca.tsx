import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, ChevronRight, ListChecks, Pause, Play, RefreshCw, Send, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { corrigirPausasComunicado, iniciarComunicado, lerComunicado, pausarComunicado, prepararComunicado, type CorrecaoPausas, type PainelComunicado } from '@/lib/atendimento/comunicado/comunicado.functions';
import { EstadoServico, type EstadoServicoTipo } from './blocos';
import { fmt, hora, semPermissaoAutomacoes } from './integracoes-estado';

const resumoClasse = 'inline-flex cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden';

type Campanha = NonNullable<PainelComunicado['campanha']>;

function estadoGeral(c: Campanha | null): { estado: EstadoServicoTipo; rotulo: string } {
  if (!c) return { estado: 'nao-verificado', rotulo: 'Não iniciado' };
  if (c.status === 'preparada') return { estado: 'nao-verificado', rotulo: 'Lista montada · nada enviado' };
  if (c.status === 'ativa') return { estado: 'sincronizando', rotulo: 'Enviando' };
  if (c.status === 'pausada') return { estado: 'atencao', rotulo: 'Pausado' };
  return { estado: 'operacional', rotulo: 'Concluído' };
}

/** Horas de envio (dentro da janela de 8h–20h) para `total` contatos no ritmo escolhido. */
const duracao = (total: number, porMinuto: 1 | 2) => {
  const min = Math.ceil(total / porMinuto);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
};

/**
 * Conversas atingidas pelo comunicado enviado antes desta versão: o eco virava "resposta da equipe pelo celular" e
 * pausava a Anne. Conferir só lê; corrigir reclassifica as mensagens e retoma a Anne onde a pausa veio só dele.
 */
function CorrecaoConversas() {
  const corrigir = useServerFn(corrigirPausasComunicado);
  const [previa, setPrevia] = useState<CorrecaoPausas | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const executar = useMutation({
    mutationFn: (aplicar: boolean) => corrigir({ data: { aplicar } }),
    onSuccess: r => {
      setConfirmar(false);
      setPrevia(r);
      if (r.aplicado) {
        if (r.falhas) toast.error(`${r.corrigidas} conversas corrigidas; ${r.falhas} não puderam ser gravadas agora. Confira de novo.`);
        else toast.success(`${r.corrigidas} conversas corrigidas. Anne retomada em ${r.retomar}.`);
      }
    },
    onError: e => { setConfirmar(false); toast.error((e as Error).message || 'Não foi possível conferir as conversas.'); },
  });
  const p = previa;
  const mantidas = p ? Object.entries(p.mantidas) : [];
  return (
    <section aria-labelledby="correcao-comunicado-titulo" className="space-y-3 border-t pt-4">
      <div>
        <h3 id="correcao-comunicado-titulo" className="text-sm font-semibold">Conversas pausadas por envios anteriores do comunicado</h3>
        <p className="mt-1 max-w-prose text-xs text-muted-foreground">Comunicados que saíram pelo número oficial antes desta versão ficaram registrados como resposta da equipe pelo celular e pausaram a Anne. A correção passa essas mensagens para aviso automático e retoma a Anne só onde a pausa veio apenas do comunicado. Na dúvida, a conversa continua com a equipe.</p>
      </div>
      {p && (
        <div role="status" className="space-y-2">
          {p.conversas ? (
            <>
              <p className="tabular-nums">
                {p.aplicado ? `Corrigido: ${p.corrigidas} de ${p.conversas} conversas` : `${p.conversas} conversas com o comunicado registrado como resposta da equipe`} · Anne {p.aplicado ? 'retomada' : 'volta'} em {p.retomar}
                {p.clienteDepois ? ` · ${p.clienteDepois} com mensagem do cliente depois do comunicado (confira no Atendimento)` : ''}
              </p>
              {!!mantidas.length && <p className="text-xs text-muted-foreground">Continuam com a equipe: {mantidas.map(([m, n]) => `${n} (${m})`).join(' · ')}</p>}
              <details className="group">
                <summary className={resumoClasse}><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-150 group-open:rotate-90" />Ver conversas{p.conversas > p.itens.length ? ` (primeiras ${p.itens.length})` : ''}</summary>
                <ul className="space-y-0.5 pt-2 text-xs">{p.itens.map((x, i) => <li key={`${x.telefone}-${i}`} className="tabular-nums">{x.nome} · {x.telefone} · {x.retomar ? 'Anne volta' : `continua com a equipe (${x.motivo})`}{x.clienteDepois ? ' · cliente escreveu depois' : ''}</li>)}</ul>
              </details>
            </>
          ) : <p className="text-muted-foreground">Nenhuma conversa com o comunicado registrado como resposta da equipe nos últimos 7 dias.</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={executar.isPending} onClick={() => executar.mutate(false)}><RefreshCw className={executar.isPending && !confirmar ? 'animate-spin' : ''} />{p ? 'Conferir de novo' : 'Conferir conversas'}</Button>
        {p && !p.aplicado && p.conversas > 0 && <Button disabled={executar.isPending} onClick={() => setConfirmar(true)}><Wrench />Corrigir {p.conversas} conversas</Button>}
      </div>
      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Corrigir {p?.conversas ?? 0} conversas?</AlertDialogTitle>
            <AlertDialogDescription>O comunicado deixa de contar como resposta da equipe nessas conversas, inclusive na fila do Fernando. A Anne volta a atender em {p?.retomar ?? 0} delas; as outras continuam com a equipe. Nenhuma mensagem é enviada.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={executar.isPending}>Voltar</AlertDialogCancel>
            <AlertDialogAction disabled={executar.isPending} onClick={e => { e.preventDefault(); executar.mutate(true); }}>{executar.isPending ? 'Corrigindo…' : 'Corrigir'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/**
 * Comunicado de segurança (golpe pelo WhatsApp), pedido de 02/12/2026. Sênior/admin. Três momentos: montar a lista
 * (só leitura do WhatsApp), conferir o total e confirmar (uma vez só), acompanhar e pausar. Nenhum telefone completo
 * aparece aqui.
 */
export function ComunicadoSegurancaPanel() {
  const ler = useServerFn(lerComunicado);
  const preparar = useServerFn(prepararComunicado);
  const iniciar = useServerFn(iniciarComunicado);
  const pausar = useServerFn(pausarComunicado);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['comunicado-seguranca'], queryFn: () => ler(), retry: false, refetchInterval: d => (d.state.data?.campanha?.status === 'ativa' ? 30000 : false) });
  const [incluirAgenda, setIncluirAgenda] = useState(true);
  const [incluirBloqueados, setIncluirBloqueados] = useState(false);
  const [porMinuto, setPorMinuto] = useState<1 | 2>(1);
  const [confirmar, setConfirmar] = useState(false);
  const atualizar = () => void qc.invalidateQueries({ queryKey: ['comunicado-seguranca'] });
  const montar = useMutation({
    mutationFn: () => preparar(),
    onSuccess: r => { toast.success(`Lista montada: ${r.total} contatos. Nada foi enviado.`); atualizar(); },
    onError: e => toast.error((e as Error).message || 'Não foi possível montar a lista.'),
  });
  const comecar = useMutation({
    mutationFn: (total: number) => iniciar({ data: { incluirAgenda, incluirBloqueados, porMinuto, total } }),
    onSuccess: r => { setConfirmar(false); toast.success(`Envio iniciado para ${r.total} contatos.`); atualizar(); },
    onError: e => { setConfirmar(false); toast.error((e as Error).message || 'O envio não começou.'); atualizar(); },
  });
  const alternar = useMutation({
    mutationFn: (acao: 'pausar' | 'retomar') => pausar({ data: { acao } }),
    onSuccess: r => { toast.success(r.status === 'pausada' ? 'Envio pausado.' : 'Envio retomado.'); atualizar(); },
    onError: e => toast.error((e as Error).message || 'Não foi possível mudar o envio.'),
  });

  if (q.error && semPermissaoAutomacoes(q.error)) return null;
  const d = q.data;
  const c = d?.campanha ?? null;
  const geral = estadoGeral(c);
  const total = c ? (incluirAgenda ? (incluirBloqueados ? c.combinacoes.agendaBloqueados : c.combinacoes.agenda) : (incluirBloqueados ? c.combinacoes.conversasBloqueados : c.combinacoes.conversas)) : 0;
  const tratados = c ? Math.max(0, c.total - c.restantes) : 0;
  // Por que nada está saindo agora (o envio é feito pelas automações críticas, a cada 1 ou 5 minutos).
  const parado = d?.execucao.em ? Date.now() - Date.parse(d.execucao.em) > 10 * 60000 : true;
  const aviso = !d ? null
    : !d.canalAtivo ? 'WhatsApp desligado no Manager: nada sai até ligar o canal.'
    : d.whatsapp === 'desconectado' ? 'WhatsApp desconectado no UltraMsg: o envio espera a reconexão.'
    : !d.dentroDaJanela ? `Fora do horário: o envio volta às ${d.janela.inicio}h.`
    : parado ? `As automações não rodam desde ${d.execucao.em ? fmt(d.execucao.em) : 'o início'}: confira os jobs no bloco "Automações críticas" abaixo.`
    : d.execucao.erro ? `Última execução com falha: ${d.execucao.erro}`
    : null;
  const avisoEl = aviso && (
    <p role="status" className="flex items-start gap-2 rounded-lg border border-pending-border bg-pending px-3 py-2 text-pending-foreground">
      <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-600" />
      {aviso}
    </p>
  );

  return (
    <section id="comunicado-seguranca" aria-labelledby="comunicado-seguranca-titulo" className="superficie mb-6 scroll-mt-20">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 id="comunicado-seguranca-titulo" className="section-title">Comunicado de segurança: golpe pelo WhatsApp</h2>
          <p className="text-xs text-muted-foreground">Sai uma única vez para cada contato do WhatsApp oficial, das {d?.janela.inicio ?? 8}h às {d?.janela.fim ?? 20}h. Quem já recebeu, inclusive pelo celular, fica de fora.</p>
        </div>
        {!q.error && <EstadoServico estado={d ? geral.estado : 'carregando'} rotulo={d ? geral.rotulo : undefined} className="text-sm" />}
      </header>
      <div className="grid gap-x-6 gap-y-5 p-4 text-sm lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0 space-y-4">
          {q.error ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-destructive-soft-foreground">
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-destructive" />
              <span className="min-w-0 flex-1">Não foi possível ler o comunicado. {(q.error as Error).message}</span>
              <Button size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw className={q.isFetching ? 'animate-spin' : ''} />Tentar novamente</Button>
            </div>
          ) : !d ? <p role="status" className="text-muted-foreground">Carregando…</p> : !c ? (
            <>
              <p className="max-w-prose text-muted-foreground">Primeiro a lista: o sistema lê as conversas e a agenda do WhatsApp oficial (só leitura) e mostra quantos contatos recebem. Nada é enviado nesta etapa.</p>
              <Button disabled={montar.isPending} onClick={() => montar.mutate()}><ListChecks />{montar.isPending ? 'Lendo o WhatsApp…' : 'Montar lista de contatos'}</Button>
            </>
          ) : c.status === 'preparada' ? (
            <>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
                <div><dt className="text-xs text-muted-foreground">Com conversa no WhatsApp</dt><dd className="font-medium tabular-nums">{c.resumo.conversas}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Só na agenda do celular</dt><dd className="font-medium tabular-nums">{c.resumo.soAgenda}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Bloqueados no Atendimento</dt><dd className="font-medium tabular-nums">{c.resumo.bloqueados}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Lista montada</dt><dd className="font-medium tabular-nums">{fmt(c.preparadaEm)} · {c.preparadaPor}</dd></div>
              </dl>
              <fieldset className="space-y-2.5">
                <legend className="mb-1 text-sm font-semibold">Quem recebe</legend>
                <label className="flex items-start gap-2">
                  <Checkbox className="mt-0.5" checked={incluirAgenda} onCheckedChange={v => setIncluirAgenda(v === true)} />
                  <span>Incluir os {c.resumo.soAgenda} contatos salvos na agenda que nunca conversaram com este número
                    <span className="block text-xs text-muted-foreground">Quem nunca falou com o número tem mais chance de marcar como spam, e isso pode fazer o WhatsApp limitar o número oficial.</span></span>
                </label>
                <label className="flex items-start gap-2">
                  <Checkbox className="mt-0.5" checked={incluirBloqueados} onCheckedChange={v => setIncluirBloqueados(v === true)} />
                  <span>Incluir os {c.resumo.bloqueados} contatos bloqueados no Atendimento
                    <span className="block text-xs text-muted-foreground">Bloqueados para a Anne (spam, robôs ou contatos pessoais). Ficam de fora se não marcar.</span></span>
                </label>
              </fieldset>
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">Ritmo</legend>
                <RadioGroup value={String(porMinuto)} onValueChange={v => setPorMinuto(v === '2' ? 2 : 1)} className="gap-2">
                  <label className="flex items-center gap-2"><RadioGroupItem value="1" />1 mensagem por minuto (recomendado)</label>
                  <label className="flex items-center gap-2"><RadioGroupItem value="2" />2 mensagens por minuto</label>
                </RadioGroup>
                <p className="mt-1.5 text-xs text-muted-foreground">Envio em massa rápido é o principal motivo de bloqueio de número pelo WhatsApp. {total} contatos levam cerca de {duracao(total, porMinuto)} de envio, só das {d.janela.inicio}h às {d.janela.fim}h.</p>
              </fieldset>
              {avisoEl}
              <div className="flex flex-wrap gap-2">
                <Button disabled={!total || comecar.isPending} onClick={() => setConfirmar(true)}><Send />Enviar para {total} contatos</Button>
                <Button variant="outline" disabled={montar.isPending} onClick={() => montar.mutate()}><RefreshCw className={montar.isPending ? 'animate-spin' : ''} />{montar.isPending ? 'Lendo o WhatsApp…' : 'Montar de novo'}</Button>
              </div>
              <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Enviar o comunicado para {total} contatos?</AlertDialogTitle>
                    <AlertDialogDescription>O envio começa na próxima execução das automações (em até 5 minutos), {porMinuto} por minuto, das {d.janela.inicio}h às {d.janela.fim}h. Cada contato recebe uma vez só e o envio não pode ser refeito depois. Dá para pausar a qualquer momento.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={comecar.isPending}>Voltar</AlertDialogCancel>
                    <AlertDialogAction disabled={comecar.isPending} onClick={e => { e.preventDefault(); comecar.mutate(total); }}>{comecar.isPending ? 'Iniciando…' : `Enviar para ${total}`}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium tabular-nums">{tratados} de {c.total} contatos tratados</span>
                  {c.status !== 'concluida' && <span className="text-xs text-muted-foreground tabular-nums">faltam {c.restantes} · cerca de {duracao(c.restantes, c.opcoes?.porMinuto ?? 1)} de envio</span>}
                </div>
                <Progress value={c.total ? (tratados / c.total) * 100 : 0} className="h-1.5" aria-label="Andamento do comunicado" />
              </div>
              {c.status === 'ativa' && avisoEl}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                <div><dt className="text-xs text-muted-foreground">Enviados</dt><dd className="font-medium tabular-nums">{c.contagens.enviada}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Já tinham recebido</dt><dd className="font-medium tabular-nums">{c.contagens.ja_tinha}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Conferindo envio</dt><dd className="font-medium tabular-nums">{c.contagens.incerta}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Não saíram</dt><dd className="font-medium tabular-nums">{c.contagens.falhou}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Conferir no celular</dt><dd className="font-medium tabular-nums" title="Não deu para provar se saiu; o sistema não reenvia sozinho">{c.contagens.nao_confirmada + c.contagens.nao_conferido}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Último envio</dt><dd className="font-medium tabular-nums">{c.ultimoEnvioEm ? fmt(c.ultimoEnvioEm) : '—'}</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">Iniciado {fmt(c.iniciadaEm)} por {c.iniciadaPor} · {c.opcoes?.porMinuto ?? 1} por minuto · agenda {c.opcoes?.incluirAgenda ? 'incluída' : 'fora'} · bloqueados {c.opcoes?.incluirBloqueados ? 'incluídos' : 'fora'}{c.concluidaEm ? ` · concluído ${fmt(c.concluidaEm)}` : ''}</p>
              {c.status !== 'concluida' && (
                <Button variant="outline" disabled={alternar.isPending} onClick={() => alternar.mutate(c.status === 'ativa' ? 'pausar' : 'retomar')}>
                  {c.status === 'ativa' ? <><Pause />Pausar envio</> : <><Play />Retomar envio</>}
                </Button>
              )}
              {!!c.erros.length && (
                <details className="group">
                  <summary className={resumoClasse}><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-150 group-open:rotate-90" />Últimos problemas: {c.erros.length}</summary>
                  <ul className="space-y-0.5 pt-2 text-xs">{c.erros.map(e => <li key={`${e.em}-${e.telefone}`} className="tabular-nums">{hora(e.em)} · {e.telefone} · {e.erro}</li>)}</ul>
                </details>
              )}
            </>
          )}
          {c && !!c.historico.length && (
            <details className="group">
              <summary className={resumoClasse}><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-150 group-open:rotate-90" />Registro do comunicado</summary>
              <ul className="space-y-0.5 pt-2 text-xs">{c.historico.map(h => <li key={`${h.em}-${h.evento}`} className="tabular-nums">{fmt(h.em)} · {h.evento}{h.por ? ` (${h.por})` : ''}</li>)}</ul>
            </details>
          )}
          {d && <CorrecaoConversas />}
        </div>
        {d && (
          <figure className="min-w-0">
            <figcaption className="mb-1.5 text-xs text-muted-foreground">Texto que sai (o negrito usa *asterisco*, como no WhatsApp)</figcaption>
            <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 font-sans text-sm leading-relaxed">{d.texto}</pre>
          </figure>
        )}
      </div>
    </section>
  );
}
