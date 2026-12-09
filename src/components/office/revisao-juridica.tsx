import { useEffect, useId, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CornerUpLeft, FileQuestion, Inbox, Loader2, Send, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Bloco, Empty } from './shared';
import { TextoExpansivel } from './blocos';
import { revisionHash, type OfficeCase } from '@/lib/office';
import { ROTULO_ACAO, separarDocumentos, situacaoRevisao, type AcaoRevisao, type RevisaoCaso } from '@/lib/revisao-caso';
import { cn } from '@/lib/utils';

/*
 * Revisão do advogado júnior (A16, 09/12/2026): diálogo de devolução e de pedido de documentos, histórico da revisão,
 * aviso de devolução na Produção e fila de revisão. Só componentes do projeto (Dialog do shadcn/Radix já usado aqui,
 * Bloco, TextoExpansivel); nenhuma dependência nova.
 */

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

const ICONE: Record<AcaoRevisao, typeof Send> = { enviada: Send, devolvida: CornerUpLeft, documentos: FileQuestion, validada: ShieldCheck };
const COR: Record<AcaoRevisao, string> = {
  enviada: 'bg-muted text-muted-foreground',
  devolvida: 'bg-pending text-pending-foreground',
  documentos: 'bg-pending text-pending-foreground',
  validada: 'bg-success-soft text-success-soft-foreground',
};

/** Código curto da versão do material, para comparar a revisão com a minuta de agora. */
export function useVersaoAtual(c: OfficeCase | undefined) {
  const [versao, setVersao] = useState<string>();
  useEffect(() => {
    let vivo = true;
    if (!c) return;
    void revisionHash(c).then((v) => vivo && setVersao(v));
    return () => {
      vivo = false;
    };
  }, [c]);
  return versao;
}

export function HistoricoRevisao({ revisoes, versaoAtual }: { revisoes: RevisaoCaso[]; versaoAtual: string | undefined }) {
  if (!revisoes.length)
    return <Empty compacto text="Nenhum passo de revisão registrado." dica="Envio à auditoria, devolução, pedido de documentos e validação aparecem aqui, com quem fez e quando." />;
  return (
    <ol className="divide-y">
      {[...revisoes].reverse().map((r) => {
        const Icone = ICONE[r.acao];
        const mesma = !!versaoAtual && r.versao === versaoAtual;
        return (
          <li key={r.id} className="flex gap-3 px-4 py-3">
            <span aria-hidden className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full', COR[r.acao])}>
              <Icone className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold">{ROTULO_ACAO[r.acao]}</span>
                <span className="text-muted-foreground">por {r.porNome}</span>
                <time dateTime={r.em} className="text-xs tabular-nums text-muted-foreground">
                  {dataHora(r.em)}
                </time>
              </p>
              {r.instrucoes && <TextoExpansivel texto={r.instrucoes} linhas={3} className="text-sm" />}
              {r.documentos?.length ? (
                <ul className="ml-4 list-disc text-sm">
                  {r.documentos.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              ) : null}
              {r.versao && (
                <p className="text-xs text-muted-foreground">
                  Versão <span className="font-mono">{r.versao.slice(0, 8)}</span>
                  {versaoAtual ? (mesma ? ' · igual ao material de agora' : ' · o material mudou depois') : ''}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Aviso no alto da Produção quando a auditoria devolveu o caso ou pediu documentos. */
export function AvisoDevolucao({ revisao }: { revisao: RevisaoCaso }) {
  return (
    <div role="status" className="rounded-lg border border-pending-border bg-pending px-4 py-3 text-pending-foreground">
      <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
        <CornerUpLeft aria-hidden className="size-4 shrink-0" />
        {revisao.acao === 'documentos' ? 'A auditoria pediu documentos' : 'A auditoria devolveu o caso com instruções'}
        <span className="font-normal">
          · {revisao.porNome}, {dataHora(revisao.em)}
        </span>
      </p>
      {revisao.instrucoes && <TextoExpansivel texto={revisao.instrucoes} linhas={4} className="mt-1.5 text-sm" />}
      {revisao.documentos?.length ? (
        <>
          <p className="mt-1.5 text-sm">Documentos pedidos (já estão no checklist do caso como pendentes):</p>
          <ul className="ml-5 list-disc text-sm">
            {revisao.documentos.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="mt-1.5 text-xs">Depois de corrigir, refaça as aprovações que a tela pedir e use "Enviar à auditoria" na aba da petição.</p>
    </div>
  );
}

export interface ItemFila {
  id: string;
  nome: string;
  desde?: string | undefined;
}

/** Fila de revisão: casos enviados à auditoria e ainda não validados nem devolvidos. */
export function FilaRevisao({ itens, atual, para }: { itens: ItemFila[]; atual: string; para: '/auditoria' | '/producao' }) {
  return (
    <Bloco
      titulo={para === '/auditoria' ? 'Fila de revisão' : 'Devolvidos pela auditoria'}
      icone={Inbox}
      descricao={itens.length ? `${itens.length} caso${itens.length > 1 ? 's' : ''}` : undefined}
    >
      {itens.length ? (
        <ul className="divide-y">
          {itens.map((i) => (
            <li key={i.id}>
              <Link
                to={para}
                search={{ caseId: i.id }}
                aria-current={i.id === atual ? 'page' : undefined}
                className={cn('flex items-baseline justify-between gap-2 px-4 py-2 text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring', i.id === atual && 'bg-muted font-semibold')}
              >
                <span className="min-w-0 truncate">{i.nome}</span>
                {i.desde && (
                  <time dateTime={i.desde} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    desde {dataHora(i.desde).slice(0, 5)}
                  </time>
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">{para === '/auditoria' ? 'Nenhum caso aguardando revisão.' : 'Nenhum caso devolvido aguardando correção.'}</p>
      )}
    </Bloco>
  );
}

/** Casos da área de trabalho numa situação, do mais antigo para o mais novo (quem espera há mais tempo primeiro). */
export function casosNaSituacao(casos: Record<string, OfficeCase> | undefined, nomes: { id: string; nome: string }[], situacoes: string[]): ItemFila[] {
  return nomes
    .flatMap((n) => {
      const w = casos?.[n.id];
      if (!w || !situacoes.includes(situacaoRevisao(w))) return [];
      return [{ id: n.id, nome: n.nome, desde: w.revisoes?.at(-1)?.em }];
    })
    .sort((a, b) => (a.desde ?? '').localeCompare(b.desde ?? ''));
}

/** Diálogo de "Devolver à Produção" e "Pedir documentos". */
export function DialogoRevisao({
  modo,
  onFechar,
  onConfirmar,
}: {
  modo: 'devolvida' | 'documentos' | null;
  onFechar: () => void;
  onConfirmar: (dados: { instrucoes: string; documentos: string[] }) => Promise<boolean>;
}) {
  const idInstr = useId();
  const idDocs = useId();
  const [instrucoes, setInstrucoes] = useState('');
  const [docs, setDocs] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (modo) {
      setInstrucoes('');
      setDocs('');
    }
  }, [modo]);
  const documentos = separarDocumentos(docs);
  const pode = modo === 'devolvida' ? instrucoes.trim().length >= 3 : documentos.length > 0;
  const confirmar = async () => {
    if (!modo || !pode) return;
    setEnviando(true);
    const ok = await onConfirmar({ instrucoes: instrucoes.trim(), documentos: modo === 'documentos' ? documentos : [] });
    setEnviando(false);
    if (ok) onFechar();
  };
  return (
    <Dialog open={modo !== null} onOpenChange={(v) => !v && !enviando && onFechar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{modo === 'documentos' ? 'Pedir documentos' : 'Devolver à Produção'}</DialogTitle>
          <DialogDescription>
            {modo === 'documentos'
              ? 'Os documentos entram no checklist do caso como pendentes e o caso volta para a Produção. Nada é enviado ao cliente por aqui.'
              : 'O caso volta para a Produção com as suas instruções. A revisão salva continua no caso.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {modo === 'documentos' && (
            <div className="space-y-1.5">
              <Label htmlFor={idDocs}>Documentos (um por linha)</Label>
              <Textarea id={idDocs} value={docs} onChange={(e) => setDocs(e.target.value)} rows={4} placeholder={'Ex.: Extrato do FGTS\nCTPS digital atualizada'} />
              <p className="text-xs text-muted-foreground">{documentos.length ? `${documentos.length} documento${documentos.length > 1 ? 's' : ''}` : 'Informe ao menos um documento.'}</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor={idInstr}>{modo === 'documentos' ? 'Instruções para a Produção (opcional)' : 'Instruções para a Produção'}</Label>
            <Textarea id={idInstr} value={instrucoes} onChange={(e) => setInstrucoes(e.target.value)} rows={5} maxLength={4000} placeholder="O que corrigir, onde e por quê." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={enviando} onClick={onFechar}>
            Cancelar
          </Button>
          <Button disabled={!pode || enviando} onClick={confirmar}>
            {enviando ? <Loader2 className="animate-spin" /> : modo === 'documentos' ? <FileQuestion /> : <CornerUpLeft />}
            {modo === 'documentos' ? 'Pedir e devolver' : 'Devolver'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
