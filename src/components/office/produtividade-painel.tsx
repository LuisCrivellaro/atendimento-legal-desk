import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { gargalos, LIMITE_PARADO_DIAS, type CasoGargalo, type LinhaProdutividade } from '@/lib/produtividade';

/*
 * Gargalos e produtividade no Painel (A45, 09/12/2026). Definições em lib/produtividade.ts: proposta para a Dra.
 * aprovar, só com dados gravados pelo sistema. Tabela com as classes do projeto (`tabela-dados`, `sx-panel`).
 */

export interface ProdutividadePainel {
  linhas: LinhaProdutividade[];
  erro: boolean;
  janelaDias: number;
  semAutor?: number | undefined;
}

const dias = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

export function GargalosEProdutividade({ cases, produtividade, agora }: { cases: CasoGargalo[]; produtividade?: ProdutividadePainel | undefined; agora?: Date }) {
  const linhas = gargalos(cases, agora).filter((l) => l.casos > 0);
  const semData = linhas.reduce((s, l) => s + l.semData, 0);
  return (
    <section aria-labelledby="painel-gargalos" className="sx-panel" data-enter style={{ '--d': 640 } as CSSProperties}>
      <div className="min-w-0">
        <h2 id="painel-gargalos" className="sx-h2">
          Gargalos e produtividade
        </h2>
        <p className="mt-0.5 text-xs text-[var(--sx-muted)]">
          Proposta de definição para a Dra. aprovar. Números só do que o sistema grava; são contagens, não avaliação de desempenho.
        </p>
      </div>

      <h3 className="mt-4 text-sm font-semibold">Onde os casos estão parados</h3>
      {linhas.length ? (
        <div className="mt-2 overflow-x-auto">
          <table className="tabela-dados min-w-[560px]">
            <thead>
              <tr>
                <th scope="col">Etapa</th>
                <th scope="col" className="text-right">
                  Casos
                </th>
                <th scope="col" className="text-right">
                  Mais antigo na etapa
                </th>
                <th scope="col" className="text-right">
                  Parados há mais de {LIMITE_PARADO_DIAS} dias
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.etapa}>
                  <td className="font-medium">
                    {l.rotulo}
                  </td>
                  <td className="text-right tabular-nums">{l.casos}</td>
                  <td className="text-right tabular-nums">
                    {l.maisAntigoDias !== undefined ? dias(l.maisAntigoDias) : <span className="text-muted-foreground">sem data</span>}
                    {l.semData > 0 && l.maisAntigoDias !== undefined && <span className="ml-1 text-xs text-muted-foreground">(+{l.semData} sem data)</span>}
                  </td>
                  <td className={cn('text-right tabular-nums', l.parados > 0 ? 'font-semibold text-pending-foreground' : 'text-muted-foreground')}>{l.parados}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sx-empty-note mt-2">Nenhum caso entre o contrato assinado e o cadastro no ProJuris.</p>
      )}
      {semData > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          “Sem data”: o caso não mudou de etapa desde 09/12/2026, quando o sistema passou a gravar a data de entrada na etapa. A contagem de dias começa no próximo avanço.
        </p>
      )}

      {produtividade && (
        <>
          <h3 className="mt-5 text-sm font-semibold">Por pessoa, últimos {produtividade.janelaDias} dias</h3>
          {produtividade.erro ? (
            <p role="status" className="sx-empty-note mt-2">
              Não foi possível ler as aprovações agora. O Painel tenta de novo na próxima atualização.
            </p>
          ) : produtividade.linhas.length ? (
            <div className="mt-2 overflow-x-auto">
              <table className="tabela-dados min-w-[680px]">
                <thead>
                  <tr>
                    <th scope="col">Pessoa</th>
                    <th scope="col" className="text-right" title="Aprovações de checklist">
                      Checklists
                    </th>
                    <th scope="col" className="text-right" title="Aprovações de minuta">
                      Minutas
                    </th>
                    <th scope="col" className="text-right" title="Validações da auditoria">
                      Auditorias
                    </th>
                    <th scope="col" className="text-right" title="Aprovações de protocolo">
                      Protocolos
                    </th>
                    <th scope="col" className="text-right" title="Mensagens enviadas pela pessoa na conversa, sem a Anne nem envios automáticos">
                      Mensagens
                    </th>
                    <th scope="col" className="text-right" title="Devoluções e pedidos de documentos da auditoria">
                      Devoluções
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {produtividade.linhas.map((l) => (
                    <tr key={l.pessoa}>
                      <td className="font-medium">
                        {l.pessoa}
                      </td>
                      {[l.checklist, l.minuta, l.auditoria, l.protocolo, l.mensagens, l.devolucoes].map((n, i) => (
                        <td key={i} className={cn('text-right tabular-nums', !n && 'text-muted-foreground')}>
                          {n}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="sx-empty-note mt-2">Nenhuma aprovação, mensagem da equipe ou devolução nos últimos {produtividade.janelaDias} dias.</p>
          )}
          {!!produtividade.semAutor && (
            <p className="mt-2 text-xs text-muted-foreground">
              {produtividade.semAutor} {produtividade.semAutor === 1 ? 'aprovação sem registro de quem aprovou ficou' : 'aprovações sem registro de quem aprovou ficaram'} de fora.
            </p>
          )}
        </>
      )}
    </section>
  );
}
