// Coluna "ProJuris" do painel do cliente no Atendimento (A18, 08/12/2026). Regras puras, sem rede: monta o que a
// tela mostra a partir da cópia do ProJuris guardada no MANAGER ADV (`projuris_base` e `projuris_sync_processos`).
// Nada é inventado: campo ausente na cópia fica ausente, e cada processo traz a hora da última leitura que deu certo.
// A leitura (com as regras de acesso do banco) fica em `src/lib/projuris-conversa.functions.ts`.
import { identificarNaBase, type BaseProjuris } from './base';
import { processoDe } from './mapeamento';
import { andamentoLegivel, andamentosPublicosOrdenados, type AndamentoLegivel, type AndamentoPJ } from './processos';
import { cpfValido, mascararCpf, pessoaPorCpf, type VinculoProjuris } from './vinculo';

export interface LinhaSincronia { codigo_processo: number; ultimo_sucesso: string | null; erro: string | null; atuais: unknown }

export interface PessoaPainel {
  codigo: number;
  nome: string;
  cpfMascarado?: string;
  telefone?: string;
  email?: string;
  cidade?: string;
  habilitado: boolean;
}
export interface ProcessoPainel {
  codigo: number;
  numero?: string;
  orgao?: string;
  vara?: string;
  assunto?: string;
  situacao?: string;
  segredoJustica: boolean;
  /** Última leitura dos andamentos que deu certo; null = ainda não lidos. */
  lidoEm: string | null;
  falhaLeitura: boolean;
  /** Andamentos públicos mais recentes; `codigo` é o do ProJuris (identifica o aviso ao cliente na tela Andamentos). */
  andamentos: (AndamentoLegivel & { codigo: number })[];
}
export interface SugestaoVinculo { codigo: number; nome: string; origem: 'telefone' | 'cpf'; cpfMascarado?: string }

export type PainelProjuris =
  | { situacao: 'sem_permissao' }
  | { situacao: 'sem_copia' }
  | {
    situacao: 'ok';
    /** Quando a lista de clientes da cópia foi lida do ProJuris. */
    copiaEm: string;
    vinculo?: VinculoProjuris;
    pessoa?: PessoaPainel;
    /** O vínculo aponta para um código que não está mais na cópia. */
    pessoaAusente?: boolean;
    processos: ProcessoPainel[];
    sugestao?: SugestaoVinculo;
  };

const texto = (v: string | null | undefined) => (v && v.trim() ? v.trim() : undefined);

function pessoaDaBase(base: BaseProjuris, codigo: number): PessoaPainel | undefined {
  const p = base.lista.find(x => x.codigo === codigo);
  if (!p) return undefined;
  const cpf = cpfValido(p.cpfCnpj);
  const cidade = [texto(p.cidade), texto(p.estado)].filter(Boolean).join('/');
  return {
    codigo: p.codigo,
    nome: texto(p.nomeExibicao) ?? p.nome,
    ...(cpf ? { cpfMascarado: mascararCpf(cpf) } : {}),
    ...(texto(p.telefone) ? { telefone: texto(p.telefone)! } : {}),
    ...(texto(p.email) ? { email: texto(p.email)! } : {}),
    ...(cidade ? { cidade } : {}),
    habilitado: p.habilitado,
  };
}

/** Processos da cópia em que a pessoa aparece como cliente (mesma regra da consulta processual). */
export function processosDaPessoa(base: BaseProjuris, codigoPessoa: number, linhas: LinhaSincronia[], limite = 3): ProcessoPainel[] {
  const porCodigo = new Map(linhas.map(l => [l.codigo_processo, l]));
  const vistos = new Set<number>();
  const saida: ProcessoPainel[] = [];
  for (const bruto of base.processos[String(codigoPessoa)] ?? []) {
    const p = processoDe(bruto);
    if (!p || vistos.has(p.codigo) || !p.envolvidos.some(e => e.codigoPessoa === codigoPessoa && e.cliente)) continue;
    vistos.add(p.codigo);
    const l = porCodigo.get(p.codigo);
    const atuais = Array.isArray(l?.atuais) ? l.atuais as AndamentoPJ[] : [];
    saida.push({
      codigo: p.codigo,
      ...(p.numero ? { numero: p.numero } : {}),
      ...(p.orgao ? { orgao: p.orgao } : {}),
      ...(p.vara ? { vara: p.vara } : {}),
      ...(p.assunto ? { assunto: p.assunto } : {}),
      ...(p.situacao ? { situacao: p.situacao } : {}),
      segredoJustica: p.segredoJustica,
      lidoEm: l?.ultimo_sucesso ?? null,
      falhaLeitura: !!l?.erro,
      andamentos: andamentosPublicosOrdenados(atuais).slice(0, limite).map(a => ({ codigo: a.codigo, ...andamentoLegivel(a) })),
    });
  }
  return saida;
}

/**
 * Cadastro sugerido para uma conversa sem vínculo: o CPF da conversa que confere com um único cadastro, ou o telefone
 * que é o principal de um único cadastro. Nenhum ou mais de um não sugere ninguém. A sugestão só vira vínculo com a
 * confirmação de sênior/admin, e o servidor refaz esta conta antes de gravar.
 */
export function sugestaoDeVinculo(base: BaseProjuris, conversa: { cpf?: string | null; telefone?: string | null }): SugestaoVinculo | undefined {
  const cpf = cpfValido(conversa.cpf);
  if (cpf) {
    const p = pessoaPorCpf(cpf, base.lista.map(x => ({ codigo: x.codigo, nome: x.nome, ...(x.cpfCnpj ? { cpf: x.cpfCnpj } : {}) })));
    if (p) return { codigo: p.codigo, nome: p.nome, origem: 'cpf', cpfMascarado: mascararCpf(cpf) };
  }
  const t = texto(conversa.telefone);
  if (!t) return undefined;
  const id = identificarNaBase(base, t);
  return id.tipo === 'unico' ? { codigo: id.pessoa.codigo, nome: id.pessoa.nome, origem: 'telefone' } : undefined;
}

export function montarPainelProjuris(base: BaseProjuris, conversa: { cpf?: string | null; telefone?: string | null; vinculo?: VinculoProjuris | undefined }, linhas: LinhaSincronia[], limite = 3): PainelProjuris {
  const v = conversa.vinculo;
  if (!v) {
    const sugestao = sugestaoDeVinculo(base, conversa);
    return { situacao: 'ok', copiaEm: base.em, processos: [], ...(sugestao ? { sugestao } : {}) };
  }
  const pessoa = pessoaDaBase(base, v.codigoPessoa);
  return {
    situacao: 'ok',
    copiaEm: base.em,
    vinculo: v,
    ...(pessoa ? { pessoa } : { pessoaAusente: true }),
    processos: v.status === 'confirmado' ? processosDaPessoa(base, v.codigoPessoa, linhas, limite) : [],
  };
}

/** Vínculo gravado quando sênior/admin confirma a sugestão no painel. */
export function vinculoConfirmadoDaSugestao(s: SugestaoVinculo, por: string, agora: Date): VinculoProjuris {
  const em = agora.toISOString();
  return { codigoPessoa: s.codigo, nome: s.nome, status: 'confirmado', origem: s.origem, ...(s.cpfMascarado ? { cpfMascarado: s.cpfMascarado } : {}), desde: em, confirmadoPor: por, confirmadoEm: em };
}
