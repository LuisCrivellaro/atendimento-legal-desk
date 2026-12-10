// "Sincronizar contatos do WhatsApp" (Canal e Agente → WhatsApp do escritório), pedido da equipe em 10/12/2026.
// Regra: contato salvo no WhatsApp do escritório aparece com o nome salvo, como está; não salvo, com o número; o nome
// de perfil nunca é usado (src/lib/atendimento/nomes-contatos.ts). Mostra a última sincronização (automática ou
// manual), o resultado em números, o erro quando houver e as remoções em massa retidas, que só saem com confirmação.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { executar } from '@/lib/executar';
import { atualizarNomesWhatsApp, lerNomesWhatsApp } from '@/lib/atendimento/nomes-contatos.functions';
import { formatarTelefoneExibicao } from '@/lib/atendimento/telefone';
import type { AgendaWhatsApp, ResumoSincronizacao } from '@/lib/atendimento/nomes-contatos';

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function LinhaResumo({ r }: { r: ResumoSincronizacao }) {
  const atualizados = r.novos + r.renomeados + r.removidos;
  const situacao = r.status === 'erro' ? 'Falhou' : r.status === 'parcial' ? 'Concluída com pendência' : 'Concluída';
  return (
    <div className="mt-2 space-y-0.5 text-xs text-muted-foreground" role="status">
      <p>
        <span className="text-foreground">{situacao}</span> · {quando(r.em)} ({r.origem === 'manual' ? 'pelo botão' : 'automática'})
      </p>
      {r.status === 'erro'
        ? <p className="text-destructive">{r.motivo || 'Leitura da agenda indisponível.'} Os nomes anteriores continuam valendo.</p>
        : <p className="tabular-nums">
            {plural(r.sincronizados, 'número conferido', 'números conferidos')} · {plural(r.salvos, 'com nome salvo', 'com nome salvo')} ·{' '}
            {plural(r.naoSalvos, 'não salvo (mostra o número)', 'não salvos (mostram o número)')} ·{' '}
            {plural(atualizados, 'atualizado', 'atualizados')}{atualizados ? ` (${r.novos} novos, ${r.renomeados} renomeados, ${r.removidos} tirados da agenda)` : ''} ·{' '}
            {plural(r.erros.length, 'erro', 'erros')}
            {r.semConfirmacao > 0 && <> · {plural(r.semConfirmacao, 'número não veio na lista e ficou como estava', 'números não vieram na lista e ficaram como estavam')}</>}
            {r.ambiguos > 0 && <> · {plural(r.ambiguos, 'número com dois nomes salvos diferentes (ficou o anterior)', 'números com dois nomes salvos diferentes (ficou o anterior)')}</>}
          </p>}
    </div>
  );
}

export function SincronizarContatos({ podeGerenciar }: { podeGerenciar: boolean }) {
  const qc = useQueryClient();
  const lerNomes = useServerFn(lerNomesWhatsApp);
  const sincronizar = useServerFn(atualizarNomesWhatsApp);
  const agenda = useQuery({ queryKey: ['whatsapp-nomes'], queryFn: () => lerNomes() as Promise<AgendaWhatsApp | null> });
  const [ocupado, setOcupado] = useState(false);
  const [verRetidas, setVerRetidas] = useState(false);
  const dados = agenda.data ?? undefined;
  const resumo = dados?.ultimaSincronizacao;
  const retidas = (dados?.remocoesRetidas?.chaves ?? []).map(k => ({ chave: k, contato: dados?.contatos[k] })).filter(x => x.contato);

  const rodar = (confirmarRemocoes: boolean) => {
    setOcupado(true);
    void executar(confirmarRemocoes ? 'Tirar contatos da agenda' : 'Sincronizar contatos do WhatsApp', async () => {
      try {
        await sincronizar({ data: { confirmarRemocoes } });
        // A lista, o cabeçalho e a ficha leem a mesma agenda: tudo muda junto.
        await qc.invalidateQueries({ queryKey: ['whatsapp-nomes'] });
      } finally { setOcupado(false); }
    });
  };

  return (
    <div className="mb-4 border-b pb-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">Nomes dos contatos</p>
          <p className="text-xs text-muted-foreground">
            Contato salvo no WhatsApp do escritório aparece com o nome salvo, como está lá. Não salvo, aparece o número. O nome de perfil do WhatsApp não é usado.
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={!podeGerenciar || ocupado} onClick={() => rodar(false)}>
          {ocupado ? <Loader2 className="animate-spin" /> : <RefreshCw />}Sincronizar contatos do WhatsApp
        </Button>
      </div>
      {agenda.isError && <p className="mt-2 text-xs text-destructive">Não foi possível ler os nomes guardados.</p>}
      {resumo
        ? <LinhaResumo r={resumo} />
        : dados?.sincronizadoEm
          ? <p className="mt-2 text-xs text-muted-foreground">Última leitura: {quando(dados.sincronizadoEm)}</p>
          : !agenda.isLoading && <p className="mt-2 text-xs text-muted-foreground">Ainda não sincronizada.</p>}
      {resumo?.status === 'erro' && dados?.sincronizadoEm && <p className="text-xs text-muted-foreground">Última leitura boa: {quando(dados.sincronizadoEm)}</p>}
      {retidas.length > 0 && (
        <div role="alert" className="mt-2 rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
          <p>
            {plural(retidas.length, 'contato deixou', 'contatos deixaram')} de aparecer como salvo no WhatsApp de uma vez. Nada foi tirado: confira no celular do escritório antes de confirmar.
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setVerRetidas(v => !v)} aria-expanded={verRetidas}>{verRetidas ? 'Esconder lista' : 'Ver lista'}</Button>
            <Button size="sm" variant="outline" disabled={!podeGerenciar || ocupado} onClick={async () => {
              if (!(await confirmar({
                titulo: `Mostrar o número no lugar de ${plural(retidas.length, 'nome', 'nomes')}?`,
                descricao: 'Esses contatos passam a aparecer pelo número, como no WhatsApp. Conversas, mensagens, casos, vínculos e o cadastro jurídico não mudam, e o nome anterior fica guardado na cópia da sincronização.',
                confirmar: 'Confirmar',
              }))) return;
              rodar(true);
            }}>Confirmar</Button>
          </div>
          {verRetidas && <ul className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto text-foreground">
            {retidas.map(({ chave, contato }) => <li key={chave}>{contato?.agenda || 'Sem nome'} · <span className="tabular-nums">{contato?.telefone ? formatarTelefoneExibicao(contato.telefone) : chave}</span></li>)}
          </ul>}
        </div>
      )}
      {dados?.copiaAnterior && <p className="mt-1 text-xs text-muted-foreground">Cópia guardada antes da sincronização de {quando(dados.copiaAnterior.em)}: {plural(Object.keys(dados.copiaAnterior.contatos).length, 'registro alterado', 'registros alterados')}.</p>}
    </div>
  );
}
