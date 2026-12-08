// Linha "Pasta" da ficha do cliente no Atendimento: link da pasta no Google Drive e, quando há arquivo do caso ainda
// fora do Drive (falha, pasta na lixeira, arquivo recebido antes do Trato feito), a contagem e o botão "Copiar agora".
// A cópia é do servidor (`sincronizarDriveCaso`); o monitor de 5 min também tenta sozinho (07/12/2026).
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { FolderOpen, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { sincronizarDriveCaso } from '@/lib/drive.functions';
import { arquivosParaDrive, MAX_TENTATIVAS_DRIVE } from '@/lib/atendimento/arquivos-drive';
import { recarregarConversa } from '@/lib/atendimento/cache-casos';
import type { Conversa } from '@/lib/mock-data';

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function PastaDrive({ c }: { c: Conversa }) {
  const qc = useQueryClient();
  const sincronizar = useServerFn(sincronizarDriveCaso);
  const [copiando, setCopiando] = useState(false);
  const naLixeira = !!c.driveSincronia?.pastaNaLixeiraEm;
  // A19: o Trato feito pediu a pasta e o Drive não respondeu; o monitor cria sozinho, e o botão tenta agora.
  const pastaPendente = !c.pastaDrive && !!c.driveSincronia?.pastaPendenteDesde;
  const pendentes = arquivosParaDrive(c, naLixeira);
  const esgotados = pendentes.filter(a => a.tentativas >= MAX_TENTATIVAS_DRIVE).length;
  const copiar = async () => {
    setCopiando(true);
    try {
      const r = await sincronizar({ data: { casoId: c.id } });
      await recarregarConversa(qc, c.id);
      if (r.falharam) toast.warning(`${plural(r.copiados, 'arquivo copiado', 'arquivos copiados')}; ${plural(r.falharam, 'falhou', 'falharam')} e ${r.falharam === 1 ? 'será tentado' : 'serão tentados'} de novo automaticamente.`);
      else if (r.restantes) toast.info(`${plural(r.copiados, 'arquivo copiado', 'arquivos copiados')}; ${plural(r.restantes, 'continua', 'continuam')} em alguns minutos.`);
      else toast.success(r.copiados ? `${plural(r.copiados, 'arquivo copiado', 'arquivos copiados')} para 1- Start${r.recriada ? ' (pasta nova criada)' : ''}.` : pastaPendente ? 'Pasta criada no Google Drive.' : 'Todos os arquivos já estão no Drive.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível copiar ao Google Drive.');
    } finally {
      setCopiando(false);
    }
  };
  return (
    <div className="min-w-0 space-y-1">
      <a
        href={c.pastaDrive?.url ?? '#'}
        target={c.pastaDrive ? '_blank' : undefined}
        rel="noreferrer"
        onClick={e => { if (!c.pastaDrive) { e.preventDefault(); toast.info(pastaPendente ? 'A pasta no Google Drive está pendente: o Drive não respondeu no Trato feito, e o sistema tenta de novo a cada 5 minutos.' : 'A pasta no Google Drive é criada ao apertar Trato feito.'); } }}
        title={`${c.nome} – ${c.atendimento} › Start`}
        className="flex min-w-0 items-center gap-1.5 rounded-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <FolderOpen aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{c.nome} – {c.atendimento} › Start</span>
      </a>
      {pastaPendente && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="text-pending-foreground">Pasta pendente: o Google Drive não respondeu no Trato feito. O sistema tenta de novo a cada 5 minutos.</span>
          <Button variant="link" className="h-auto p-0 text-xs" disabled={copiando} onClick={() => void copiar()}>
            {copiando && <Loader2 aria-hidden className="mr-1 size-3 animate-spin" />}
            Criar pasta agora
          </Button>
        </div>
      )}
      {!c.pastaDrive && !pastaPendente && pendentes.length > 0 && (
        <p className="text-xs text-muted-foreground">{plural(pendentes.length, 'arquivo guardado vai', 'arquivos guardados vão')} para o Drive no Trato feito.</p>
      )}
      {c.pastaDrive && (naLixeira || pendentes.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="text-pending-foreground">
            {naLixeira ? 'A pasta do Drive está na lixeira. ' : ''}
            {pendentes.length ? `${plural(pendentes.length, 'arquivo ainda fora', 'arquivos ainda fora')} do Drive${esgotados ? ` (${esgotados} com falha)` : ''}.` : ''}
          </span>
          <Button variant="link" className="h-auto p-0 text-xs" disabled={copiando} onClick={() => void copiar()}>
            {copiando && <Loader2 aria-hidden className="mr-1 size-3 animate-spin" />}
            {naLixeira ? 'Criar pasta nova e copiar' : 'Copiar agora'}
          </Button>
        </div>
      )}
    </div>
  );
}
