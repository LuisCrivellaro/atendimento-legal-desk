import type { CaseFile, OfficeCase, OfficeState } from '@/lib/office';

/**
 * Junta o salvamento da tela com o que outra pessoa (ou o servidor) gravou depois que a tela leu a área de trabalho
 * (A11, 08/12/2026). Com a equipe na mesma conta do escritório, cada tela gravava a área inteira por cima: quem salvava
 * a Produção de um caso apagava a correção que outra pessoa tinha acabado de salvar em outro caso.
 *
 * Regra, campo a campo (cada campo de cada caso e cada chave de fora dos casos):
 * - a tela não mexeu no campo: fica o que está gravado agora;
 * - só a tela mexeu: fica o da tela;
 * - os dois mexeram: arquivos se juntam (os da tela mais os que chegaram depois, como na A15); qualquer outro campo para
 *   o salvamento com um aviso, para ninguém perder trabalho sem saber.
 */
export class ConflitoSalvamento extends Error {
  constructor(public readonly casoId: string | undefined, public readonly campo: string) {
    super(casoId
      ? 'Outra pessoa alterou este caso no mesmo ponto enquanto você editava. Nada foi salvo: copie o que escreveu, atualize a tela e salve de novo.'
      : 'Outra pessoa alterou esta configuração enquanto você editava. Nada foi salvo: atualize a tela e salve de novo.');
    this.name = 'ConflitoSalvamento';
  }
}

/** JSON com as chaves em ordem, para comparar valores sem depender da ordem em que foram montados. */
function estavel(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(estavel).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${estavel(o[k])}`).join(',')}}`;
}
export const mesmoValor = (a: unknown, b: unknown) => estavel(a) === estavel(b);

function juntarArquivos(tela: CaseFile[] | undefined, lidos: CaseFile[] | undefined, banco: CaseFile[] | undefined): CaseFile[] {
  const atual = tela ?? [];
  const naTela = new Set(atual.map(f => f.id));
  const naLeitura = new Set((lidos ?? []).map(f => f.id));
  // Arquivo que chegou depois da leitura entra; arquivo que a tela tirou de propósito (estava na leitura) fica fora.
  return [...atual, ...(banco ?? []).filter(f => !naTela.has(f.id) && !naLeitura.has(f.id))];
}

function mesclarCaso(id: string, tela: OfficeCase | undefined, lido: OfficeCase | undefined, banco: OfficeCase | undefined): OfficeCase | undefined {
  if (mesmoValor(tela, lido)) return banco;
  if (mesmoValor(banco, lido)) return tela;
  if (!tela || !banco) throw new ConflitoSalvamento(id, 'caso');
  const saida: Record<string, unknown> = {};
  const t = tela as Record<string, unknown>, l = (lido ?? {}) as Record<string, unknown>, b = banco as Record<string, unknown>;
  for (const campo of new Set([...Object.keys(t), ...Object.keys(l), ...Object.keys(b)])) {
    let valor: unknown;
    if (mesmoValor(t[campo], l[campo])) valor = b[campo];
    else if (mesmoValor(b[campo], l[campo]) || mesmoValor(b[campo], t[campo])) valor = t[campo];
    else if (campo === 'arquivos') valor = juntarArquivos(tela.arquivos, lido?.arquivos, banco.arquivos);
    else throw new ConflitoSalvamento(id, campo);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida as OfficeCase;
}

/**
 * `tela`: o que a tela quer gravar; `lido`: a área de que a tela partiu; `banco`: a área gravada agora. As chaves em
 * `ignorar` (gravadas só pelo servidor) ficam de fora: quem salva repõe a cópia do banco depois.
 */
export function mesclarAreaDeTrabalho(tela: OfficeState, lido: OfficeState, banco: OfficeState, ignorar: readonly string[] = []): OfficeState {
  const t = tela as unknown as Record<string, unknown>, l = lido as unknown as Record<string, unknown>, b = banco as unknown as Record<string, unknown>;
  const saida: Record<string, unknown> = {};
  for (const chave of new Set([...Object.keys(t), ...Object.keys(l), ...Object.keys(b)])) {
    if (chave === 'casos' || ignorar.includes(chave)) continue;
    let valor: unknown;
    if (mesmoValor(t[chave], l[chave])) valor = b[chave];
    else if (mesmoValor(b[chave], l[chave]) || mesmoValor(b[chave], t[chave])) valor = t[chave];
    else throw new ConflitoSalvamento(undefined, chave);
    if (valor !== undefined) saida[chave] = valor;
  }
  const casos: Record<string, OfficeCase> = {};
  for (const id of new Set([...Object.keys(tela.casos ?? {}), ...Object.keys(lido.casos ?? {}), ...Object.keys(banco.casos ?? {})])) {
    const caso = mesclarCaso(id, tela.casos?.[id], lido.casos?.[id], banco.casos?.[id]);
    if (caso) casos[id] = caso;
  }
  return { ...(saida as unknown as OfficeState), casos };
}
