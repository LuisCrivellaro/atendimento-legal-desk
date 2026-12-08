import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { Save, Landmark, Link2, ShieldCheck, Lock, CheckCircle2, AlertTriangle, XCircle, FileText, FlaskConical, FileStack, History, Stamp, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { OfficePage, Bloco, Empty, action, AvisoNaoSalvo, type Office } from './shared';
import { useAvisoSemSalvar } from '@/hooks/use-aviso-sem-salvar';
import { ListaRequisitos } from './blocos';
import { readiness, reviewReady } from '@/lib/office';
import { approveLegal } from '@/lib/office.functions';
import { n8n } from '@/services/integracoes';
import { lerConfigCanal } from '@/lib/atendimento/envio.functions';
import { simulacaoPermitida } from '@/lib/atendimento/trava-simulacao';
import type { Conversa } from '@/lib/mock-data';
import { dataHoraCurta, rotuloDia } from '@/lib/atendimento';
import { cn } from '@/lib/utils';

/*
 * Protocolo (redesenho de 03/12/2026). Estrutura das páginas do Studio Admin (Arham Khan,
 * https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptada: os dois formulários e o pacote final na
 * coluna principal, em blocos com cabeçalho de 48px; a partir de 1280px, a situação do protocolo e o registro de
 * operações numa coluna lateral de 20rem. O registro de operações segue o "Audit Log With Icon Tiles" de Oliver
 * (@olewandowski1, https://21st.dev/@olewandowski1/components/activity-3, MIT-0), reescrito com lucide e os tokens do
 * projeto: lista agrupada por dia, data relativa junto da absoluta, `<time datetime>` e um ícone por operação.
 * Mesmas travas de antes em todos os botões.
 */
export function ProtocolPage() {
  return <OfficePage title="Protocolo" fio>{(o, c) => <Protocol o={o} c={c} />}</OfficePage>;
}
// Nota de simulação: sempre visível junto da ação, com ícone, para nenhuma simulação parecer protocolo real.
function NotaSimulacao({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <FlaskConical aria-hidden className="mt-px size-3.5 shrink-0 text-info-soft-foreground" />
      <span>{children}</span>
    </p>
  );
}

// Como as coisas acontecem de verdade quando não há simulação (canal real ligado): sem ícone de teste.
function NotaProtocolo({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <Info aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

type Operacao = { data: string; evento: string };
/** Registro de operações por dia (São Paulo), da mais recente para a mais antiga. Só mostra o que está gravado no caso. */
function RegistroOperacoes({ historico }: { historico: Operacao[] }) {
  if (!historico.length)
    return (
      <div className="px-3 py-1">
        <Empty compacto text="Nenhuma operação registrada." dica="As operações do protocolo gravadas no caso aparecem aqui." />
      </div>
    );
  const grupos: { dia: string; itens: Operacao[] }[] = [];
  for (const e of [...historico].reverse()) {
    const dia = dataHoraCurta(e.data).split(' · ')[0] ?? '';
    const grupo = grupos.find((g) => g.dia === dia);
    if (grupo) grupo.itens.push(e);
    else grupos.push({ dia, itens: [e] });
  }
  return (
    <div tabIndex={0} role="region" aria-label="Registro de operações" className="max-h-[28rem] overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <ol aria-label="Operações, da mais recente para a mais antiga" className="divide-y divide-border/70">
        {grupos.map((g) => {
          const relativo = g.itens[0] ? rotuloDia(g.itens[0].data) : '';
          return (
            <li key={g.dia || 'sem-data'} className="py-2">
              <h3 className="px-4 pb-1 text-2xs font-semibold text-muted-foreground">
                {g.dia ? (
                  <time dateTime={g.dia.split('/').reverse().join('-')}>
                    {relativo && relativo !== g.dia ? `${relativo} · ${g.dia}` : g.dia}
                  </time>
                ) : (
                  'Data não informada'
                )}
              </h3>
              <ol>
                {g.itens.map((e, i) => {
                  const simulada = /simulad/i.test(e.evento);
                  const Icone = simulada ? FlaskConical : History;
                  return (
                    <li key={i} className="flex items-start gap-3 px-4 py-1.5">
                      <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-md', simulada ? 'bg-info-soft text-info-soft-foreground' : 'bg-muted text-graphite-700')}>
                        <Icone className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm leading-snug">{e.evento}</p>
                        <p className="mt-0.5 text-2xs tabular-nums text-muted-foreground">
                          <time dateTime={e.data}>{dataHoraCurta(e.data).split(' · ')[1] ?? ''}</time>
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Protocol({ o, c }: { o: Office; c: Conversa }) {
  const work = o.state?.casos[c.id] ?? {};
  const [form, setForm] = useState({ tribunal: work.tribunal ?? '', vara: work.vara ?? '', classe: work.classe ?? '', cnj: work.cnj ?? '', recibo: work.recibo ?? '', protocoloData: work.protocoloData ?? '' });
  const [busy, setBusy] = useState(false);
  const approve = useServerFn(approveLegal);
  // A12 (08/12/2026): as ações simuladas só aparecem com o canal do Atendimento desligado (a mesma condição que as
  // deixa rodar); com o canal real ligado ou sem leitura, ficam escondidas e a tela diz como é feito de verdade.
  const lerCanal = useServerFn(lerConfigCanal);
  const canal = useQuery({ queryKey: ['canal-config'], queryFn: () => lerCanal() });
  const simular = canal.isSuccess && simulacaoPermitida(canal.data.config.canal_ativo);
  const approved = Boolean(o.approvals[c.id]?.checklist && o.approvals[c.id]?.draft);
  const finais = work.arquivos?.filter((f) => f.destino) ?? [];
  // Com CNJ, recibo e data salvos depois da auditoria validada, o caso passa a esperar a confirmação da sênior (A14).
  const save = async () => {
    await o.patch(c.id, form);
    if (form.cnj && form.recibo && form.protocoloData) await o.avancarEtapa(c.id, 'protocolo-registrado');
  };
  const execute = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    await action(label, fn);
    setBusy(false);
  };
  const pronta = reviewReady(work);
  // Campos digitados e ainda não salvos (mesmo aviso de saída da Produção e da Auditoria).
  const sujo = (['tribunal', 'vara', 'classe', 'cnj', 'recibo', 'protocoloData'] as const).some((k) => form[k] !== (work[k] ?? ''));
  useAvisoSemSalvar(sujo);
  // Campos obrigatórios ainda vazios de cada ação (os mesmos que travam o botão).
  const faltaAutuacao = [!form.tribunal && 'Tribunal', !form.classe && 'Classe processual'].filter(Boolean).join(', ');
  const faltaRegistro = [!form.cnj && 'Número CNJ', !form.recibo && 'Recibo', !form.protocoloData && 'Data do protocolo'].filter(Boolean).join(', ');
  const situacao = !approved ? 'Avanço bloqueado — checklist e minuta aguardando aprovação jurídica' : readiness(work);
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
      {/* Situação do protocolo: o aviso de sempre e o que já está cumprido e o que falta (mesmas condições dos botões).
          Primeiro no HTML (em telas menores fica acima dos formulários); a partir de 1280px, no alto da coluna da direita. */}
      <Bloco titulo="Situação do protocolo" icone={Stamp} className="xl:col-start-2 xl:row-start-1">
        <p
          className={cn(
            'flex items-start gap-2.5 border-b px-4 py-3 text-sm font-medium',
            !approved ? 'bg-pending text-pending-foreground' : pronta ? 'bg-success-soft text-success-soft-foreground' : 'bg-pending text-pending-foreground',
          )}
        >
          {!approved ? (
            <Lock className="mt-0.5 size-4 shrink-0 text-warning-700" />
          ) : pronta ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          ) : readiness(work).startsWith('NÃO') ? (
            <XCircle className="mt-0.5 size-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-700" />
          )}
          <span>{situacao}</span>
        </p>
        <div className="p-4">
          <ListaRequisitos
            itens={[
              { rotulo: 'Checklist aprovado', ok: Boolean(o.approvals[c.id]?.checklist) },
              { rotulo: 'Minuta aprovada', ok: Boolean(o.approvals[c.id]?.draft) },
              { rotulo: 'Revisão apta na Auditoria', ok: pronta },
              { rotulo: 'Pacote final', ok: finais.length > 0, detalhe: `${finais.length} documento${finais.length === 1 ? '' : 's'}` },
            ]}
          />
        </div>
      </Bloco>

      <div className="grid min-w-0 gap-4 xl:col-start-1 xl:row-span-2 xl:row-start-1">
        {/* Os dois formulários são salvos juntos por "Salvar dados" (mesmo registro do caso). */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-xs text-muted-foreground">Os dados da autuação e do registro são salvos juntos.</p>
          <div className="flex flex-wrap items-center gap-2">
            {sujo && <AvisoNaoSalvo />}
            <Button variant="outline" disabled={o.busy || busy} onClick={() => execute('Salvar autuação', save)}>
              <Save />
              Salvar dados
            </Button>
          </div>
        </div>
        <div className="grid items-start gap-4 2xl:grid-cols-2">
          <Bloco titulo="Autuação preliminar" icone={Landmark}>
            <div className="grid items-end gap-3 p-4 sm:grid-cols-2">
              {(
                [
                  ['tribunal', 'Tribunal', 'Ex.: TRT-2'],
                  ['vara', 'Vara / comarca', 'Ex.: 1ª Vara Cível'],
                  ['classe', 'Classe processual', 'Ex.: Procedimento comum'],
                ] as const
              ).map(([k, l, ex]) => (
                <label key={k} className="text-xs font-medium">
                  {l}
                  <Input className="mt-1" aria-label={l} placeholder={ex} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                </label>
              ))}
            </div>
            <div className="space-y-3 border-t bg-surface-subtle px-4 py-3">
              {simular && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button
                  disabled={!approved || !pronta || !form.tribunal || !form.classe || busy || o.busy}
                  onClick={() =>
                    execute('Simular autuação sem envio', async () => {
                      await save();
                      await n8n.autuar({ casoId: c.id });
                      await o.patch(c.id, { historico: [...(work.historico ?? []), { data: new Date().toISOString(), evento: 'Autuação simulada — sem envio ao tribunal' }] });
                    })
                  }
                >
                  <Landmark />
                  Simular autuação
                </Button>
                {faltaAutuacao && <span className="text-xs text-muted-foreground">Falta preencher: {faltaAutuacao}</span>}
              </div>}
              {simular
                ? <NotaSimulacao>Tribunais: não conectados · Nenhum envio real · A simulação só roda com o canal do Atendimento desligado</NotaSimulacao>
                : <NotaProtocolo>Os tribunais não estão conectados ao MANAGER ADV: a autuação é feita no portal do tribunal. Depois, registre o número CNJ, o recibo e a data em Registro do protocolo externo.</NotaProtocolo>}
            </div>
          </Bloco>
          <Bloco titulo="Registro do protocolo externo" icone={ShieldCheck}>
            <div className="grid items-end gap-3 p-4 sm:grid-cols-2">
              {(
                [
                  ['cnj', 'Número CNJ', '0000000-00.0000.0.00.0000'],
                  ['recibo', 'Recibo / referência do comprovante', 'Nº do recibo do tribunal'],
                  ['protocoloData', 'Data do protocolo', ''],
                ] as const
              ).map(([k, l, ex]) => (
                <label key={k} className="text-xs font-medium">
                  {l}
                  <Input
                    className="mt-1 tabular-nums"
                    aria-label={l}
                    placeholder={ex || undefined}
                    type={k === 'protocoloData' ? 'date' : 'text'}
                    value={form[k]}
                    onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <div className="space-y-3 border-t bg-surface-subtle px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button
                  disabled={o.busy || busy || !form.cnj || !form.recibo || !form.protocoloData || !pronta || !approved}
                  onClick={() =>
                    execute('Confirmar registro sênior', async () => {
                      if (!/^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/.test(form.cnj)) throw new Error('Informe o CNJ no formato 0000000-00.0000.0.00.0000.');
                      await save();
                      await approve({ data: { casoId: c.id, kind: 'protocol' } });
                      await o.avancarEtapa(c.id, 'protocolo-confirmado');
                    })
                  }
                >
                  <ShieldCheck />
                  Confirmação da sênior
                </Button>
                {simular && <Button variant="outline" disabled={!form.cnj || busy || !approved} onClick={() => execute('Simular vínculo ProJuris', () => n8n.vincularProcessoProjuris({ casoId: c.id, cnj: form.cnj }))}>
                  <Link2 />
                  Simular vínculo
                </Button>}
                {faltaRegistro && <span className="text-xs text-muted-foreground">Falta preencher: {faltaRegistro}</span>}
              </div>
              {simular
                ? <NotaSimulacao>Vínculo simulado: nada é gravado no ProJuris · A confirmação não realiza protocolo no tribunal · O vínculo simulado só roda com o canal do Atendimento desligado</NotaSimulacao>
                : <NotaProtocolo>A confirmação da sênior não protocola nada no tribunal e não grava no ProJuris: o processo é cadastrado no ProJuris pela equipe.</NotaProtocolo>}
            </div>
          </Bloco>
        </div>
        <Bloco
          titulo="Documentos do pacote final"
          icone={FileStack}
          acoes={finais.length ? <span className="text-2xs tabular-nums text-muted-foreground">{finais.length === 1 ? '1 documento' : `${finais.length} documentos`}</span> : undefined}
        >
          {finais.length === 0 ? (
            <div className="p-4">
              <Empty text="Nenhum pacote final preparado." dica="Os documentos aparecem aqui depois de copiados para a 3 Upload na Produção (Provas e documentos)." />
            </div>
          ) : (
            <ul className="divide-y">
              {finais.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2 break-all">
                    <FileText className="size-4 shrink-0 text-primary" />
                    {f.destino?.split('/').pop()}
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">{Math.round(f.bytes / 1024)} KB</span>
                    <Badge variant={f.revisado ? 'success' : 'warning'}>{f.revisado ? 'Conferido' : 'Pendente'}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Bloco>
      </div>

      <Bloco titulo="Registro de operações" icone={History} className="xl:col-start-2 xl:row-start-2">
        <RegistroOperacoes historico={work.historico ?? []} />
      </Bloco>
    </div>
  );
}
