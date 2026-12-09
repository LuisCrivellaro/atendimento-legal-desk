// A23 e A24 (09/12/2026), com a D02 decidida como "só leitura": o MANAGER ADV confere no ProJuris e não grava nada lá.
// Regras puras, sem rede. A leitura fica em `src/lib/projuris-conversa.functions.ts`.
//
// A23: o cliente já está cadastrado no ProJuris? Leitura ao vivo pela busca com o CPF (a cópia só guarda quem já tem
// processo ativo, então um cliente novo nunca aparece nela). "Não encontrado" só quando a busca não devolve nenhum
// cadastro; cadastros sem o CPF igual pedem conferência, para não levar a equipe a cadastrar a mesma pessoa duas vezes.
// A24: o número do processo registrado no Protocolo está na cópia do ProJuris? Achado um único processo, o caso fica
// ligado a ele (código, número, hora da cópia).
import { processosDaBase, type BaseProjuris } from './base';
import { processoDe } from './mapeamento';
import type { ProcessoPJ } from './processos';
import { cpfValido, type PessoaCpf, type VinculoProjuris } from './vinculo';

export type SituacaoCadastro = 'cadastrado' | 'nao_encontrado' | 'varios' | 'conferir';

/** Última conferência do cadastro no ProJuris, gravada na conversa (CPF só mascarado). */
export interface ConferenciaCadastro {
  em: string;
  porNome: string;
  situacao: SituacaoCadastro;
  cpfMascarado: string;
  codigo?: number | undefined;
  nome?: string | undefined;
}

export function conferirCpf(cpf: string, candidatos: PessoaCpf[]): { situacao: SituacaoCadastro; pessoa?: { codigo: number; nome: string } } {
  const alvo = cpfValido(cpf);
  if (!alvo) throw new Error('CPF inválido.');
  if (!candidatos.length) return { situacao: 'nao_encontrado' };
  const iguais = [...new Map(candidatos.filter(p => (p.cpf ?? '').replace(/\D/g, '') === alvo).map(p => [p.codigo, p])).values()];
  if (iguais.length > 1) return { situacao: 'varios' };
  const unico = iguais[0];
  return unico ? { situacao: 'cadastrado', pessoa: { codigo: unico.codigo, nome: unico.nome } } : { situacao: 'conferir' };
}

export function textoConferenciaCadastro(r: Pick<ConferenciaCadastro, 'situacao' | 'cpfMascarado' | 'codigo' | 'nome'>): string {
  switch (r.situacao) {
    case 'cadastrado': return `Já cadastrado no ProJuris: ${r.nome} (código ${r.codigo}), CPF ${r.cpfMascarado}. Não cadastre de novo.`;
    case 'nao_encontrado': return `Nenhum cadastro com o CPF ${r.cpfMascarado} no ProJuris. A equipe cadastra no ProJuris com os dados da conversa.`;
    case 'varios': return `Mais de um cadastro com o CPF ${r.cpfMascarado} no ProJuris. Confira lá antes de cadastrar ou vincular.`;
    case 'conferir': return `A busca pelo CPF ${r.cpfMascarado} trouxe cadastros do ProJuris, mas nenhum com o CPF igual. Confira lá antes de cadastrar.`;
  }
}

/** Formato CNJ completo: 0000000-00.0000.0.00.0000. */
export const cnjValido = (cnj: string) => /^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/.test(cnj.trim());
const digitosCnj = (v: string) => v.replace(/\D/g, '');

/** Processos da cópia com o mesmo número (comparando só os dígitos), sem repetir o mesmo código. */
export function processosPorCnj(base: BaseProjuris, cnj: string): ProcessoPJ[] {
  const alvo = digitosCnj(cnj);
  if (alvo.length !== 20) return [];
  const achados = new Map<number, ProcessoPJ>();
  for (const bruto of processosDaBase(base)) {
    const p = processoDe(bruto);
    if (p?.numero && digitosCnj(p.numero) === alvo) achados.set(p.codigo, p);
  }
  return [...achados.values()];
}

/** O processo achado tem o cliente desta conversa? Só dá para saber com o vínculo confirmado. */
export type ClienteNoProcesso = 'sim' | 'nao' | 'sem_vinculo';

/** Ligação do caso ao processo da cópia do ProJuris (A24), gravada na conversa. */
export interface ProcessoConferido {
  em: string;
  porNome: string;
  codigoProcesso: number;
  numero: string;
  /** Hora em que a lista da cópia foi lida do ProJuris. */
  copiaEm: string;
  cliente: ClienteNoProcesso;
}

export function clienteNoProcesso(p: ProcessoPJ, vinculo: VinculoProjuris | undefined): ClienteNoProcesso {
  if (!vinculo || vinculo.status !== 'confirmado') return 'sem_vinculo';
  return p.envolvidos.some(e => e.codigoPessoa === vinculo.codigoPessoa && e.cliente) ? 'sim' : 'nao';
}

export function textoProcessoConferido(r: Pick<ProcessoConferido, 'numero' | 'codigoProcesso' | 'cliente'>): string {
  const base = `Processo ${r.numero} encontrado na cópia do ProJuris (código ${r.codigoProcesso}) e ligado a este caso.`;
  if (r.cliente === 'nao') return `${base} O cliente vinculado a esta conversa não aparece como cliente neste processo no ProJuris: confira os envolvidos lá.`;
  if (r.cliente === 'sem_vinculo') return `${base} A conversa ainda não tem vínculo confirmado com o cadastro do ProJuris, então o cliente do processo não foi conferido.`;
  return base;
}
