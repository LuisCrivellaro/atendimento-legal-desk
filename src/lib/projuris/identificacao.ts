// Identificação pelo telefone do canal: só conta o telefone marcado como principal no ProJuris.
// Duplicidade nunca escolhe uma pessoa: o servidor registra o motivo e passa para a equipe.
import { chaveTelefone, mesmoTelefoneEstrito } from './telefone';

export interface TelefonePessoa { numero: string; principal: boolean }
export interface PessoaComTelefones { codigo: number; nome: string; telefones: TelefonePessoa[] }

export type Identificacao =
  | { tipo: 'telefone_invalido' }
  | { tipo: 'nao_encontrado' }
  | { tipo: 'unico'; pessoa: { codigo: number; nome: string } }
  | { tipo: 'duplicado'; codigos: number[] };

/** Índice telefone principal → códigos de pessoa. Fica só no servidor; nunca vai ao navegador. */
export function indiceTelefonesPrincipais(pessoas: PessoaComTelefones[]): Map<string, number[]> {
  const indice = new Map<string, number[]>();
  for (const p of pessoas) {
    for (const t of p.telefones) {
      const chave = t.principal ? chaveTelefone(t.numero) : undefined;
      if (!chave) continue;
      const codigos = indice.get(chave) ?? [];
      if (!codigos.includes(p.codigo)) codigos.push(p.codigo);
      indice.set(chave, codigos);
    }
  }
  return indice;
}

/** Decide a identificação a partir das pessoas candidatas (já consultadas no ProJuris). */
export function identificarPorTelefone(telefone: string, pessoas: PessoaComTelefones[]): Identificacao {
  const chave = chaveTelefone(telefone);
  if (!chave) return { tipo: 'telefone_invalido' };
  const codigos = indiceTelefonesPrincipais(pessoas).get(chave) ?? [];
  if (!codigos.length) return { tipo: 'nao_encontrado' };
  if (codigos.length > 1) return { tipo: 'duplicado', codigos: [...codigos].sort((a, b) => a - b) };
  const pessoa = pessoas.find(p => p.codigo === codigos[0]);
  return pessoa ? { tipo: 'unico', pessoa: { codigo: pessoa.codigo, nome: pessoa.nome } } : { tipo: 'nao_encontrado' };
}

/** Telefone também cadastrado em outra pessoa (como principal ou secundário): ninguém é escolhido. */
export type IdentificacaoEstrita = Identificacao | { tipo: 'compartilhado'; codigos: number[] };

/**
 * Identificação para liberar informação processual (30/11/2026): o número precisa ser o telefone principal de uma
 * única pessoa e não pode aparecer em nenhum outro cadastro, nem como secundário (telefone de família, empresa ou
 * recado). Comparação estrita (`mesmoTelefoneEstrito`), nunca por aproximação. `pessoas` traz todos os telefones.
 */
export function identificarEstrito(telefone: string, pessoas: PessoaComTelefones[]): IdentificacaoEstrita {
  if (!chaveTelefone(telefone)) return { tipo: 'telefone_invalido' };
  const principais = new Set<number>(), todos = new Set<number>();
  for (const p of pessoas) {
    for (const t of p.telefones) {
      if (!mesmoTelefoneEstrito(telefone, t.numero)) continue;
      todos.add(p.codigo);
      if (t.principal) principais.add(p.codigo);
    }
  }
  const ordenar = (s: Set<number>) => [...s].sort((a, b) => a - b);
  if (!principais.size) return { tipo: 'nao_encontrado' };
  if (principais.size > 1) return { tipo: 'duplicado', codigos: ordenar(principais) };
  if (todos.size > 1) return { tipo: 'compartilhado', codigos: ordenar(todos) };
  const codigo = ordenar(principais)[0]!;
  const pessoa = pessoas.find(p => p.codigo === codigo);
  return pessoa ? { tipo: 'unico', pessoa: { codigo, nome: pessoa.nome } } : { tipo: 'nao_encontrado' };
}
