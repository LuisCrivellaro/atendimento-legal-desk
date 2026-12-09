import { Link } from '@tanstack/react-router';
import { FileSearch, Scale } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Bloco, type Office } from './shared';
import { conteudoEmVigor, lerBase, type ProvaIndicada } from '@/lib/base-juridica';
import type { Area, OfficeCase } from '@/lib/office';

/**
 * Teses e provas que a IA indicou na última minuta do caso (A27). Só para revisão da advogada: nada aqui entra na peça
 * sozinho. Tese "da base" veio da base aprovada da área; "sugestão da IA" não está na base e precisa ser avaliada.
 */
const corSituacao: Record<ProvaIndicada['situacao'], 'success' | 'warning' | 'outline'> = { 'no caso': 'success', 'pedir ao cliente': 'warning', conferir: 'outline' };

export function TesesEProvasCaso({ o, work }: { o: Office; work: OfficeCase }) {
  const area: Area = work.area ?? 'Previdenciário';
  const naBase = conteudoEmVigor(lerBase(o.state?.baseJuridica), area).teses.length;
  const teses = work.teses ?? [];
  const provas = work.provasIndicadas ?? [];
  const aviso = (
    <p className="border-b px-4 py-2.5 text-xs text-muted-foreground">
      {naBase
        ? `A base aprovada de ${area} tem ${naBase} ${naBase === 1 ? 'tese' : 'teses'}.`
        : `A base de ${area} ainda não tem teses aprovadas: tudo o que a IA indicar entra como sugestão.`}{' '}
      <Link to="/treinamento" className="font-medium text-primary underline-offset-2 hover:underline">
        Base em Treinamento de IA → Teses e provas
      </Link>
    </p>
  );
  return (
    <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Bloco titulo="Teses indicadas pela IA" icone={Scale} descricao="Da última minuta gerada. Revise cada uma antes de manter na peça.">
        {aviso}
        {teses.length ? (
          <ol className="divide-y">
            {teses.map((t, i) => (
              <li key={i} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">{t.titulo}</h3>
                  {t.origem === 'base' ? <Badge variant="success">Da base</Badge> : <Badge variant="warning">Sugestão da IA</Badge>}
                </div>
                <dl className="grid gap-x-4 gap-y-1.5 text-sm md:grid-cols-[8rem_minmax(0,1fr)]">
                  {(
                    [
                      ['Fatos', t.fatos],
                      ['Provas', t.provas],
                      ['Fundamento', t.fundamento],
                      ['Pedido', t.pedido],
                    ] as const
                  ).map(([rotulo, texto]) =>
                    texto ? (
                      <div key={rotulo} className="contents">
                        <dt className="text-xs font-medium text-muted-foreground md:pt-0.5">{rotulo}</dt>
                        <dd className="min-w-0 whitespace-pre-wrap break-words">{texto}</dd>
                      </div>
                    ) : null,
                  )}
                </dl>
              </li>
            ))}
          </ol>
        ) : (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">Gere a minuta para a IA indicar as teses do caso.</p>
        )}
      </Bloco>
      <Bloco titulo="Provas indicadas" icone={FileSearch} descricao="O que sustenta cada tese e onde está.">
        {provas.length ? (
          <ul className="divide-y">
            {provas.map((p, i) => (
              <li key={i} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  {p.prova}
                  {p.tese && <span className="block text-xs text-muted-foreground">{p.tese}</span>}
                </span>
                <Badge variant={corSituacao[p.situacao] ?? 'outline'}>{p.situacao === 'no caso' ? 'No caso' : p.situacao === 'pedir ao cliente' ? 'Pedir ao cliente' : 'Conferir'}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma prova indicada ainda.</p>
        )}
      </Bloco>
    </div>
  );
}
