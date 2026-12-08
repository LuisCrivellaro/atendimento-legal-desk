// Identificação pelo telefone do canal: só conta o telefone marcado como principal no ProJuris.
// Duplicidade nunca escolhe uma pessoa: o servidor registra o motivo e passa para a equipe.
import { chaveIdentificacao, mesmoTelefoneEstrito, telefoneIdentificavel, telefoneProvavel } from './telefone';

export interface TelefonePessoa { numero: string; principal: boolean }
export interface PessoaComTelefones { codigo: number; nome: string; telefones: TelefonePessoa[] }

export type Identificacao =
  | { tipo: 'telefone_invalido' }
  | { tipo: 'nao_encontrado' }
  | { tipo: 'unico'; pessoa: { codigo: number; nome: string } }
  | { tipo: 'duplicado'; codigos: number[] };

/**
 * Índice telefone principal → códigos de pessoa. Fica só no servidor; nunca vai ao navegador. Desde 08/12/2026 o
 * número estrangeiro com DDI também entra (chave "+DDI…", só igual ao mesmo número completo).
 */
export function indiceTelefonesPrincipais(pessoas: PessoaComTelefones[]): Map<string, number[]> {
  const indice = new Map<string, number[]>();
  for (const p of pessoas) {
    for (const t of p.telefones) {
      const chave = t.principal ? chaveIdentificacao(t.numero) : undefined;
      if (!chave) continue;
      const codigos = indice.get(chave) ?? [];
      if (!codigos.includes(p.codigo)) codigos.push(p.codigo);
      indice.set(chave, codigos);
    }
  }
  return indice;
}

/**
 * Decide a identificação a partir das pessoas candidatas (já consultadas no ProJuris). Número estrangeiro com DDI
 * (08/12/2026) é procurado pelo número completo; ausente, é "nao_encontrado" como o brasileiro. Antes ele era sempre
 * "telefone_invalido", e o cliente novo do exterior ficava com a equipe em vez de receber a saudação com horários.
 * Exceção: número estrangeiro que só coincide com um cadastro sem DDI ("912 345 678") continua sem identificação
 * segura ("telefone_invalido"): pode ser cliente da casa, e a equipe confere.
 */
export function identificarPorTelefone(telefone: string, pessoas: PessoaComTelefones[]): Identificacao {
  const chave = chaveIdentificacao(telefone);
  if (!chave) return { tipo: 'telefone_invalido' };
  const codigos = indiceTelefonesPrincipais(pessoas).get(chave) ?? [];
  if (!codigos.length) {
    if (chave.startsWith('+') && pessoas.some(p => p.telefones.some(t => t.principal && telefoneProvavel(telefone, t.numero)))) return { tipo: 'telefone_invalido' };
    return { tipo: 'nao_encontrado' };
  }
  if (codigos.length > 1) return { tipo: 'duplicado', codigos: [...codigos].sort((a, b) => a - b) };
  const pessoa = pessoas.find(p => p.codigo === codigos[0]);
  return pessoa ? { tipo: 'unico', pessoa: { codigo: pessoa.codigo, nome: pessoa.nome } } : { tipo: 'nao_encontrado' };
}

/**
 * Telefone também cadastrado em outra pessoa (como principal ou secundário): ninguém é escolhido.
 * Provável (03/12/2026): número estrangeiro cadastrado sem DDI que coincide com o final do número do WhatsApp; a
 * identidade fica em dúvida (confirmação segura), nunca libera informação sozinha.
 */
export type IdentificacaoEstrita = Identificacao | { tipo: 'compartilhado'; codigos: number[] } | { tipo: 'provavel'; codigos: number[] };

/**
 * Identificação para liberar informação processual (30/11/2026): o número precisa ser o telefone principal de uma
 * única pessoa e não pode aparecer em nenhum outro cadastro, nem como secundário (telefone de família, empresa ou
 * recado). Comparação estrita (`mesmoTelefoneEstrito`), nunca por aproximação. `pessoas` traz todos os telefones.
 * Desde 03/12/2026 vale também para números estrangeiros com DDI (ex.: Portugal, +351); o número do WhatsApp chega
 * por `telefoneDoRemetente` (DDI sempre presente).
 */
export function identificarEstrito(telefone: string, pessoas: PessoaComTelefones[]): IdentificacaoEstrita {
  if (!telefoneIdentificavel(telefone)) return { tipo: 'telefone_invalido' };
  const principais = new Set<number>(), todos = new Set<number>(), provaveis = new Set<number>();
  for (const p of pessoas) {
    for (const t of p.telefones) {
      if (telefoneProvavel(telefone, t.numero)) { provaveis.add(p.codigo); continue; }
      if (!mesmoTelefoneEstrito(telefone, t.numero)) continue;
      todos.add(p.codigo);
      if (t.principal) principais.add(p.codigo);
    }
  }
  const ordenar = (s: Set<number>) => [...s].sort((a, b) => a - b);
  if (!principais.size) return provaveis.size ? { tipo: 'provavel', codigos: ordenar(provaveis) } : { tipo: 'nao_encontrado' };
  if (principais.size > 1) return { tipo: 'duplicado', codigos: ordenar(principais) };
  if (new Set([...todos, ...provaveis]).size > 1) return { tipo: 'compartilhado', codigos: ordenar(new Set([...todos, ...provaveis])) };
  const codigo = ordenar(principais)[0]!;
  const pessoa = pessoas.find(p => p.codigo === codigo);
  return pessoa ? { tipo: 'unico', pessoa: { codigo, nome: pessoa.nome } } : { tipo: 'nao_encontrado' };
}
