import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, ClipboardCheck, Clock, FileInput, FileSearch, History, Plus, Save, Scale, Send, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { confirmar } from '@/components/confirmar';
import { useAvisoSemSalvar } from '@/hooks/use-aviso-sem-salvar';
import { Bloco, type Office } from './shared';
import { SecaoRecolhivel } from './blocos';
import { decidirBaseJuridica, pontoDePartidaArea, salvarBaseJuridica } from '@/lib/base-juridica.functions';
import {
  AREAS_BASE,
  areaVazia,
  baseDesatualizada,
  conteudoEmVigor,
  idEmVigorArea,
  LIMITES_BASE,
  lerBase,
  limparConteudo,
  pendentesBase,
  versoesDaArea,
  type ConteudoArea,
  type TeseBase,
  type VersaoBase,
} from '@/lib/base-juridica';
import type { Area } from '@/lib/office';
import { dataHoraCurta } from '@/lib/atendimento';

/**
 * Base de teses, provas e conferência por área (A27). Conteúdo do escritório, com versão, autor e aprovação; a IA
 * jurídica usa a versão em vigor da área do caso. Nada aqui vem pronto: o único ponto de partida é o prompt de Civil /
 * alimentos que já existe, trazido como rascunho para a sênior revisar.
 */
interface Rascunho {
  teses: TeseBase[];
  provas: string;
  conferencia: string;
}
const paraRascunho = (c: ConteudoArea): Rascunho => ({ teses: c.teses, provas: c.provas.join('\n'), conferencia: c.conferencia.join('\n') });
const paraConteudo = (r: Rascunho): ConteudoArea => limparConteudo({ teses: r.teses, provas: r.provas.split('\n'), conferencia: r.conferencia.split('\n') });
const mesmo = (a: ConteudoArea, b: ConteudoArea) => JSON.stringify(limparConteudo(a)) === JSON.stringify(limparConteudo(b));
const novaTese = (): TeseBase => ({ id: crypto.randomUUID(), titulo: '', quando: '', fundamento: '' });
const contagem = (c: ConteudoArea) => `${c.teses.length} ${c.teses.length === 1 ? 'tese' : 'teses'} · ${c.provas.length} ${c.provas.length === 1 ? 'prova' : 'provas'} · ${c.conferencia.length} ${c.conferencia.length === 1 ? 'item' : 'itens'} de conferência`;

export function BaseJuridicaPainel({ o, gestor }: { o: Office; gestor: boolean }) {
  const qc = useQueryClient();
  const salvar = useServerFn(salvarBaseJuridica);
  const decidir = useServerFn(decidirBaseJuridica);
  const partida = useServerFn(pontoDePartidaArea);
  const base = lerBase(o.state?.baseJuridica);
  const [area, setArea] = useState<Area>(AREAS_BASE[0]!);
  const emVigor = conteudoEmVigor(base, area);
  const [rascunho, setRascunho] = useState<Rascunho>(() => paraRascunho(emVigor));
  const [baseId, setBaseId] = useState(() => idEmVigorArea(base, area));
  const [nota, setNota] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [fontePartida, setFontePartida] = useState('');
  const [recusando, setRecusando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const conteudo = paraConteudo(rascunho);
  const alterado = !mesmo(conteudo, emVigor);
  useAvisoSemSalvar(alterado);

  // Versão em vigor que muda (aprovação, ou outra pessoa salvou) entra no editor quando não há rascunho aberto.
  const vigorAnterior = useRef(emVigor);
  useEffect(() => {
    const antes = vigorAnterior.current;
    vigorAnterior.current = emVigor;
    if (!mesmo(paraConteudo(rascunho), antes)) return;
    setRascunho(paraRascunho(emVigor));
    setBaseId(idEmVigorArea(base, area));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base.emVigor[area]]);

  const trocarArea = async (nova: Area) => {
    if (nova === area) return;
    if (alterado && !(await confirmar({ titulo: 'Trocar de área sem salvar?', descricao: `O rascunho de ${area} ainda não foi salvo.`, confirmar: 'Trocar sem salvar', perigo: true }))) return;
    const c = conteudoEmVigor(base, nova);
    vigorAnterior.current = c;
    setArea(nova);
    setRascunho(paraRascunho(c));
    setBaseId(idEmVigorArea(base, nova));
    setNota('');
    setFontePartida('');
    setRecusando(null);
  };
  const abrirComoRascunho = (v: VersaoBase) => {
    setRascunho(paraRascunho(v.conteudo));
    setBaseId(idEmVigorArea(base, area));
    setFontePartida('');
    toast.info('Versão aberta como rascunho. Revise e salve para valer.');
  };
  const trazerPartida = async () => {
    setOcupado(true);
    try {
      const r = await partida({ data: { area } });
      if (!r) return void toast.info('Não há material desta área nos prompts atuais.');
      setRascunho((atual) => paraRascunho({ teses: atual.teses, provas: r.conteudo.provas, conferencia: r.conteudo.conferencia }));
      setFontePartida(r.fonte);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível ler o prompt.');
    } finally {
      setOcupado(false);
    }
  };
  const gravar = async () => {
    setOcupado(true);
    try {
      const r = await salvar({ data: { area, conteudo, nota: nota.trim() || undefined, base: baseId } });
      if (!r.ok) return void toast.error(r.erro);
      await qc.invalidateQueries({ queryKey: ['office'] });
      setNota('');
      setFontePartida('');
      if (r.aprovada) {
        toast.success('Base salva e aprovada.', { description: `A IA jurídica passa a usar esta versão nos casos de ${area}.` });
        vigorAnterior.current = conteudo;
        setBaseId(r.versaoId);
      } else {
        toast.success('Base enviada para aprovação.', { description: 'A IA jurídica continua com a versão em vigor até a advogada sênior ou a administração aprovar.' });
        const c = conteudoEmVigor(r.base, area);
        vigorAnterior.current = c;
        setRascunho(paraRascunho(c));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar a base.');
    } finally {
      setOcupado(false);
    }
  };
  const decidirVersao = async (versaoId: string, decisao: 'aprovar' | 'recusar', e?: FormEvent) => {
    e?.preventDefault();
    setOcupado(true);
    try {
      const r = await decidir({ data: { versaoId, decisao, motivo: decisao === 'recusar' ? motivo.trim() || undefined : undefined } });
      if (!r.ok) return void toast.error(r.erro);
      await qc.invalidateQueries({ queryKey: ['office'] });
      setRecusando(null);
      setMotivo('');
      toast.success(decisao === 'aprovar' ? 'Versão aprovada.' : 'Versão recusada.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível registrar a decisão.');
    } finally {
      setOcupado(false);
    }
  };

  const versoes = versoesDaArea(base, area);
  const abertas = pendentesBase(base, area);
  const idVigor = idEmVigorArea(base, area);
  const vigor = versoes.find((v) => v.id === idVigor);
  const mudarTese = (id: string, patch: Partial<TeseBase>) => setRascunho((r) => ({ ...r, teses: r.teses.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            Área
            <Select value={area} onValueChange={(v) => void trocarArea(v as Area)}>
              <SelectTrigger className="h-9 w-56" aria-label="Área da base jurídica">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AREAS_BASE.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span aria-live="polite" className="text-xs text-muted-foreground">
              {alterado ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-pending-foreground">
                  <span aria-hidden className="size-1.5 rounded-full bg-pending-strong" />
                  Alterações não salvas
                </span>
              ) : vigor ? (
                `Em vigor desde ${dataHoraCurta(vigor.decididaEm ?? vigor.em)}${vigor.decididaPorNome ? `, aprovada por ${vigor.decididaPorNome}` : ''}`
              ) : (
                'Sem versão aprovada nesta área'
              )}
            </span>
            {alterado && <Input aria-label="O que mudou na base (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={LIMITES_BASE.nota} placeholder="O que mudou (opcional)" className="h-9 w-56" />}
            <Button variant={alterado ? 'default' : 'outline'} disabled={ocupado || o.busy || !alterado} onClick={() => void gravar()}>
              {gestor ? <Save /> : <Send />}
              {gestor ? 'Salvar versão da área' : 'Propor versão da área'}
            </Button>
          </div>
        </div>

        {abertas.length > 0 && (
          <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-pending-border bg-pending px-3 py-2 text-sm text-pending-foreground">
            <Clock aria-hidden className="size-4 shrink-0" />
            {abertas.length === 1 ? '1 versão desta área aguarda aprovação.' : `${abertas.length} versões desta área aguardam aprovação.`} A IA jurídica continua com a versão em vigor até a decisão.
          </p>
        )}

        {areaVazia(conteudo) && area === 'Civil / alimentos' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
            <p className="min-w-0 max-w-prose text-muted-foreground">
              O prompt de Civil / alimentos já traz uma lista de provas e uma auditoria final. Dá para começar por elas; teses continuam com a Dra.
            </p>
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => void trazerPartida()}>
              <FileInput />
              Trazer do prompt atual
            </Button>
          </div>
        )}
        {fontePartida && (
          <p role="status" className="text-xs text-muted-foreground">
            Rascunho com provas e conferência copiadas de “{fontePartida}”, sem alteração. Revise antes de salvar.
          </p>
        )}

        <Bloco
          titulo={`Teses de ${area}`}
          icone={Scale}
          descricao="A IA usa estas teses só quando os fatos e as provas do caso as sustentam. Outras entram como sugestão."
          acoes={
            <Button size="sm" variant="outline" disabled={rascunho.teses.length >= LIMITES_BASE.teses} onClick={() => setRascunho((r) => ({ ...r, teses: [...r.teses, novaTese()] }))}>
              <Plus />
              Nova tese
            </Button>
          }
        >
          {rascunho.teses.length ? (
            <ol className="divide-y">
              {rascunho.teses.map((t, i) => (
                <li key={t.id} className="grid gap-3 px-4 py-3">
                  <div className="flex items-end gap-2">
                    <label className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
                      Tese {i + 1}
                      <Input value={t.titulo} maxLength={LIMITES_BASE.titulo} onChange={(e) => mudarTese(t.id, { titulo: e.target.value })} placeholder="Nome da tese" className="mt-1 font-normal text-foreground" />
                    </label>
                    <Button size="icon" variant="ghost" aria-label={`Tirar a tese ${i + 1}`} onClick={() => setRascunho((r) => ({ ...r, teses: r.teses.filter((x) => x.id !== t.id) }))}>
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="text-xs font-medium text-muted-foreground">
                      Quando se aplica
                      <Textarea rows={3} value={t.quando} maxLength={LIMITES_BASE.quando} onChange={(e) => mudarTese(t.id, { quando: e.target.value })} className="mt-1 font-normal text-foreground" />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Fundamento conferido (lei e jurisprudência)
                      <Textarea rows={3} value={t.fundamento} maxLength={LIMITES_BASE.fundamento} onChange={(e) => mudarTese(t.id, { fundamento: e.target.value })} className="mt-1 font-normal text-foreground" />
                    </label>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma tese cadastrada. Enquanto isso, toda tese que a IA indicar nesta área entra como sugestão.</p>
          )}
        </Bloco>

        <div className="grid items-start gap-4 2xl:grid-cols-2">
          <Bloco titulo="Provas por área" icone={FileSearch} descricao="Uma por linha. A IA considera esta lista ao indicar as provas de cada tese.">
            <div className="p-4">
              <Textarea aria-label={`Provas de ${area}`} value={rascunho.provas} onChange={(e) => setRascunho((r) => ({ ...r, provas: e.target.value }))} className="min-h-48 leading-relaxed" />
            </div>
          </Bloco>
          <Bloco titulo="Conferência da área na auditoria" icone={ClipboardCheck} descricao="Um item por linha. A IA confere cada item na auditoria; os itens não travam a validação.">
            <div className="p-4">
              <Textarea aria-label={`Conferência de ${area}`} value={rascunho.conferencia} onChange={(e) => setRascunho((r) => ({ ...r, conferencia: e.target.value }))} className="min-h-48 leading-relaxed" />
            </div>
          </Bloco>
        </div>
      </div>

      <Bloco titulo={`Versões de ${area}`} icone={History} descricao={versoes.length ? `${versoes.length} ${versoes.length === 1 ? 'versão' : 'versões'}` : 'Nenhuma versão ainda'}>
        {versoes.length ? (
          <ol className="divide-y">
            {versoes.map((v) => {
              const desat = baseDesatualizada(base, v);
              return (
                <li key={v.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-muted-foreground">{dataHoraCurta(v.em)}</span>
                    {v.id === idVigor ? <Badge variant="success">Em vigor</Badge> : v.situacao === 'proposta' ? <Badge variant="warning">Aguardando aprovação</Badge> : v.situacao === 'recusada' ? <Badge variant="outline">Recusada</Badge> : <Badge variant="outline">Anterior</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {v.situacao === 'aprovada' && v.decididaEm === v.em ? `Salva por ${v.autorNome}, já aprovada.` : `Proposta por ${v.autorNome}${v.situacao !== 'proposta' && v.decididaPorNome ? `; ${v.situacao === 'recusada' ? 'recusada' : 'aprovada'} por ${v.decididaPorNome}` : ''}.`}
                    {v.nota ? ` O que mudou: ${v.nota}` : ''}
                    {v.motivo ? ` Motivo: ${v.motivo}` : ''}
                  </p>
                  <p className="text-xs">{contagem(v.conteudo)}</p>
                  {desat && <p className="text-xs text-pending-foreground">Feita sobre uma versão que não está mais em vigor: abra como rascunho, revise e salve de novo.</p>}
                  <div className="flex flex-wrap gap-2">
                    {gestor && v.situacao === 'proposta' && (
                      <>
                        <Button size="sm" disabled={ocupado || desat} onClick={() => void decidirVersao(v.id, 'aprovar')}>
                          <Check />
                          Aprovar
                        </Button>
                        <Button size="sm" variant="outline" disabled={ocupado} onClick={() => setRecusando(recusando === v.id ? null : v.id)}>
                          <X />
                          Recusar
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => abrirComoRascunho(v)}>
                      Abrir como rascunho
                    </Button>
                  </div>
                  {recusando === v.id && (
                    <form className="flex flex-wrap gap-2" onSubmit={(e) => void decidirVersao(v.id, 'recusar', e)}>
                      <Input aria-label="Motivo da recusa" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={LIMITES_BASE.nota} placeholder="Motivo (opcional)" className="h-9 min-w-0 flex-1" />
                      <Button size="sm" type="submit" variant="destructive" disabled={ocupado}>
                        Recusar versão
                      </Button>
                    </form>
                  )}
                  <SecaoRecolhivel titulo="Ver conteúdo">
                    <div className="space-y-2 text-xs">
                      {v.conteudo.teses.map((t, i) => (
                        <p key={t.id}>
                          <span className="font-medium">Tese {i + 1}: {t.titulo}</span>
                          {t.quando && <span className="block text-muted-foreground">Quando: {t.quando}</span>}
                          {t.fundamento && <span className="block text-muted-foreground">Fundamento: {t.fundamento}</span>}
                        </p>
                      ))}
                      {v.conteudo.provas.length > 0 && <p><span className="font-medium">Provas:</span> {v.conteudo.provas.join(' · ')}</p>}
                      {v.conteudo.conferencia.length > 0 && <p><span className="font-medium">Conferência:</span> {v.conteudo.conferencia.join(' · ')}</p>}
                    </div>
                  </SecaoRecolhivel>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">As versões salvas e propostas aparecem aqui, com quem fez e quem aprovou.</p>
        )}
      </Bloco>
    </div>
  );
}
