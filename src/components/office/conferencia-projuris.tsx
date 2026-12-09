import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, SearchCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TextoCopiavel } from '@/components/ui/copiar';
import { dataHoraCurta } from '@/lib/atendimento';
import type { Conversa } from '@/lib/mock-data';
import { conferirCadastroProjuris, conferirProcessoProjuris } from '@/lib/projuris-conversa.functions';
import { cnjValido, textoConferenciaCadastro, textoProcessoConferido, type ConferenciaCadastro } from '@/lib/projuris/conferencia';
import { cpfValido } from '@/lib/projuris/vinculo';
import { cn } from '@/lib/utils';

// A23 e A24 (09/12/2026). Com a D02 decidida como "só leitura", o MANAGER ADV confere no ProJuris e não grava nada lá:
// o cadastro do cliente e do processo continuam sendo feitos pela equipe no ProJuris.

const SEM_PAPEL = 'A conferência no ProJuris é da advogada sênior, do advogado júnior ou da administração.';

/** Mais recente entre a conferência gravada na conversa e a feita agora nesta tela (a lista recarrega depois). */
const maisRecente = <T extends { em: string }>(a: T | undefined, b: T | undefined) => (!a ? b : !b ? a : a.em >= b.em ? a : b);

/** A23, aba ProJuris do Atendimento: o cliente já está cadastrado no ProJuris? */
export function ConferenciaCadastroProjuris({ c }: { c: Conversa }) {
  const conferir = useServerFn(conferirCadastroProjuris);
  const [agora, setAgora] = useState<ConferenciaCadastro>();
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState('');
  const ultima = maisRecente(agora, c.cadastroProjuris);
  const cpfOk = Boolean(cpfValido(c.cpf));
  const rodar = async () => {
    setBusy(true);
    setAviso('');
    try {
      const r = await conferir({ data: { casoId: c.id } });
      if (r.situacao === 'ok') setAgora(r.conferencia);
      else setAviso(r.situacao === 'falha' ? r.motivo : r.situacao === 'sem_cpf' ? 'Sem CPF válido na conversa.' : SEM_PAPEL);
    } catch {
      setAviso('Não foi possível conferir agora. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };
  const extra = c as Conversa & { endereco?: string; rg?: string };
  const dados: [string, string | undefined][] = [['Nome', c.nome], ['CPF', c.cpf], ['Celular', c.telefone], ['E-mail', c.email], ['Endereço', extra.endereco], ['RG', extra.rg]];
  return (
    <section aria-labelledby={`conferencia-cpf-${c.id}`} className="space-y-2 px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`conferencia-cpf-${c.id}`} className="section-title">Conferência pelo CPF</h3>
        <Button size="sm" variant="outline" disabled={busy || !cpfOk} onClick={() => void rodar()}>
          {busy ? <Loader2 className="animate-spin" /> : <SearchCheck />}
          Conferir no ProJuris
        </Button>
      </div>
      {!cpfOk && <p className="text-muted-foreground">Sem CPF válido na conversa. A conferência fica disponível quando o CPF estiver no cadastro.</p>}
      {aviso && <p role="alert" className="text-destructive">{aviso}</p>}
      {ultima ? (
        <>
          <p className={cn(ultima.situacao === 'varios' || ultima.situacao === 'conferir' ? 'text-pending-foreground' : 'text-foreground')}>{textoConferenciaCadastro(ultima)}</p>
          <p className="tabular-nums text-muted-foreground">Conferido em {dataHoraCurta(ultima.em)} por {ultima.porNome}.</p>
          {ultima.situacao === 'nao_encontrado' && (
            <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2 pt-1">
              {dados.map(([rotulo, valor]) => (
                <div key={rotulo} className="contents">
                  <dt className="text-muted-foreground">{rotulo}</dt>
                  <dd className="min-w-0 break-words">{valor ? <TextoCopiavel valor={valor} rotulo={rotulo.toLowerCase()} className="tabular-nums" /> : <span className="text-muted-foreground">Não informado</span>}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      ) : cpfOk && <p className="text-muted-foreground">Ainda não conferido. A conferência roda sozinha no Trato feito.</p>}
      <p className="text-muted-foreground">Só leitura: o MANAGER ADV não cadastra nada no ProJuris.</p>
    </section>
  );
}

type Resultado = { tipo: 'aviso' | 'erro'; texto: string };

/** A24, Protocolo: o número do processo está na cópia do ProJuris? Achado, o caso fica ligado a ele. */
export function ConferenciaProcessoProjuris({ c, cnj, bloqueado }: { c: Conversa; cnj: string; bloqueado: boolean }) {
  const conferir = useServerFn(conferirProcessoProjuris);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [resultado, setResultado] = useState<Resultado>();
  const [agora, setAgora] = useState<NonNullable<Conversa['processoProjuris']>>();
  const ligado = maisRecente(agora, c.processoProjuris);
  const mesmoNumero = ligado && ligado.numero.replace(/\D/g, '') === cnj.replace(/\D/g, '');
  const rodar = async () => {
    setBusy(true);
    setResultado(undefined);
    try {
      const r = await conferir({ data: { casoId: c.id, cnj } });
      if (r.situacao === 'ok') {
        setAgora(r.processo);
        void qc.invalidateQueries({ queryKey: ['casos'] });
      } else if (r.situacao === 'sem_copia') setResultado({ tipo: 'aviso', texto: 'A cópia do ProJuris ainda não foi lida nesta conta. Ela é lida ao abrir Clientes (carteira ProJuris).' });
      else if (r.situacao === 'varios') setResultado({ tipo: 'aviso', texto: `Mais de um processo com o número ${cnj} na cópia do ProJuris lida em ${dataHoraCurta(r.copiaEm)}. Confira no ProJuris.` });
      else setResultado({ tipo: 'aviso', texto: `O número ${cnj} não está na cópia do ProJuris lida em ${dataHoraCurta(r.copiaEm)}. Cadastre o processo no ProJuris, atualize a carteira em Clientes e confira de novo.` });
    } catch (e) {
      setResultado({ tipo: 'erro', texto: e instanceof Error && e.message ? e.message : 'Não foi possível conferir agora. Tente de novo.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="outline" disabled={bloqueado || busy || !cnjValido(cnj)} onClick={() => void rodar()} title={cnjValido(cnj) ? undefined : 'Informe o CNJ completo para conferir'}>
        {busy ? <Loader2 className="animate-spin" /> : <SearchCheck />}
        Conferir no ProJuris
      </Button>
      {(resultado || ligado) && (
        <div className="order-last basis-full space-y-1 text-xs" aria-live="polite">
          {resultado && <p role={resultado.tipo === 'erro' ? 'alert' : undefined} className={resultado.tipo === 'erro' ? 'text-destructive' : 'text-pending-foreground'}>{resultado.texto}</p>}
          {ligado && (mesmoNumero
            ? <p className={ligado.cliente === 'sim' ? 'text-foreground' : 'text-pending-foreground'}>{textoProcessoConferido(ligado)} <span className="tabular-nums text-muted-foreground">Conferido em {dataHoraCurta(ligado.em)} por {ligado.porNome}; cópia lida em {dataHoraCurta(ligado.copiaEm)}.</span></p>
            : <p className="text-pending-foreground">O caso está ligado ao processo {ligado.numero} da cópia do ProJuris, diferente do número digitado. Confira de novo.</p>)}
        </div>
      )}
    </>
  );
}
