// Consultas de leitura ao ProJuris, já filtradas pelas regras de processos.ts. Só no servidor.
// A ordem da API não é documentada: lê todas as páginas e ordena os movimentos públicos aqui.
import { projuris, type ClienteProjuris } from './cliente.server';
import { ErroProjuris } from './erros';
import { codigoSituacaoAtiva, pessoaDe, processoDe, registros, totalRegistros } from './mapeamento';
import { processosAtivosDoCliente, ultimosAndamentosPublicos, type AndamentoLegivel, type ProcessoPJ } from './processos';
import type { PessoaComTelefones } from './identificacao';

const CHAVES_PESSOA = ['pessoaConsultaCompleta', 'pessoaConsulta', 'pessoas', 'pessoaWs'];
const CHAVES_PROCESSO = ['processoConsultaCompleta', 'processoConsulta', 'processos', 'processoWs'];
const POR_PAGINA = 50;
const MAX_PAGINAS_PROCESSOS = 200;

const definido = <T>(v: T | undefined): v is T => v !== undefined;

export function criarConsultasProjuris(cliente: Pick<ClienteProjuris, 'chamar'> = projuris, agora: () => number = Date.now) {
  let situacaoAtiva: { codigo: number; ate: number } | undefined;

  /** Código da situação "Ativo" pela consulta tipo, sem número fixo; guardado por 6 horas. */
  async function codigoSituacaoAtivo(): Promise<number> {
    if (situacaoAtiva && agora() < situacaoAtiva.ate) return situacaoAtiva.codigo;
    const codigo = codigoSituacaoAtiva(await cliente.chamar('tipo.consulta', { consulta: { 'chave-tipo': 'processo-situacao' } }));
    if (!codigo) throw new ErroProjuris('resposta', 'Situação "Ativo" não encontrada nas consultas tipo do ProJuris.');
    situacaoAtiva = { codigo, ate: agora() + 6 * 3600000 };
    return codigo;
  }

  /** Uma página de pessoas com telefones (para o índice de telefones principais). */
  async function pessoasCompletas(pagina: number, quantidade = 100): Promise<{ pessoas: PessoaComTelefones[]; total: number }> {
    const raw = await cliente.chamar('pessoa.consultaCompleta', { consulta: { pagina, 'quan-registros': quantidade }, corpo: {} });
    const lote = registros(raw, CHAVES_PESSOA);
    const pessoas = lote.map(pessoaDe).filter(definido);
    if (pessoas.length !== lote.length) throw new ErroProjuris('resposta', 'Índice contém cadastro sem identificação válida.');
    return { pessoas, total: totalRegistros(raw, CHAVES_PESSOA) };
  }

  /** Processos ativos em que a pessoa é cliente. Confere de novo aqui, mesmo que a API já filtre. */
  async function processosAtivos(codigoPessoa: number): Promise<ProcessoPJ[]> {
    const ativo = await codigoSituacaoAtivo();
    const todos = new Map<number, ProcessoPJ>();
    let completa = false;
    for (let pagina = 0; pagina < MAX_PAGINAS_PROCESSOS; pagina++) {
      const raw = await cliente.chamar('processo.consultaCompleta', {
        consulta: { pagina, 'quan-registros': POR_PAGINA },
        corpo: { codigoPessoaEnvolvido: codigoPessoa, codigoSituacao: ativo },
      });
      const registrosPagina = registros(raw, CHAVES_PROCESSO);
      const lote = registrosPagina.map(processoDe).filter(definido);
      if (lote.length !== registrosPagina.length) throw new ErroProjuris('resposta', 'Processo sem identificação; consulta incompleta.');
      const antes = todos.size;
      for (const p of lote) todos.set(p.codigo, p);
      const informado = raw && typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as Record<string, unknown>)['totalRegistros'] === 'number';
      if (informado ? todos.size >= totalRegistros(raw, CHAVES_PROCESSO) : !lote.length) { completa = true; break; }
      if (!lote.length || antes === todos.size) throw new ErroProjuris('resposta', 'Paginação de processos sem avanço.');
    }
    if (!completa) throw new ErroProjuris('resposta', 'Consulta de processos incompleta; nenhuma seleção será divulgada.');
    const unicos = [...todos.values()];
    return processosAtivosDoCliente(unicos, codigoPessoa, ativo);
  }

  /**
   * Consulta processual da Anne (30/11/2026): processos em que a pessoa é cliente, com o registro bruto (tipo da ação e
   * partes vêm dele). Leitura nova a cada pedido, todas as páginas. Ativos por padrão; com `incluirEncerrados`, todas
   * as situações (só quando o cliente pede processo encerrado/arquivado).
   */
  async function processosDoCliente(codigoPessoa: number, opcoes: { incluirEncerrados?: boolean } = {}): Promise<{ processo: ProcessoPJ; bruto: Record<string, unknown>; ativo: boolean }[]> {
    const ativo = await codigoSituacaoAtivo();
    const todos = new Map<number, { processo: ProcessoPJ; bruto: Record<string, unknown> }>();
    let completa = false;
    for (let pagina = 0; pagina < MAX_PAGINAS_PROCESSOS; pagina++) {
      // Lotes de 20, como a carteira: a consulta completa de processos fica lenta (>15 s) com 50–100 registros.
      const raw = await cliente.chamar('processo.consultaCompleta', {
        consulta: { pagina, 'quan-registros': 20 },
        corpo: { codigoPessoaEnvolvido: codigoPessoa, ...(opcoes.incluirEncerrados ? {} : { codigoSituacao: ativo }) },
      });
      const registrosPagina = registros(raw, CHAVES_PROCESSO);
      const lote = registrosPagina.map(r => ({ processo: processoDe(r), bruto: r }));
      if (lote.some(x => !x.processo)) throw new ErroProjuris('resposta', 'Processo sem identificação; consulta incompleta.');
      const antes = todos.size;
      for (const x of lote) todos.set(x.processo!.codigo, { processo: x.processo!, bruto: x.bruto });
      const informado = raw && typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as Record<string, unknown>)['totalRegistros'] === 'number';
      if (informado ? todos.size >= totalRegistros(raw, CHAVES_PROCESSO) : !lote.length) { completa = true; break; }
      if (!lote.length || antes === todos.size) throw new ErroProjuris('resposta', 'Paginação de processos sem avanço.');
    }
    if (!completa) throw new ErroProjuris('resposta', 'Consulta de processos incompleta; nenhuma informação será divulgada.');
    return [...todos.values()]
      .filter(x => x.processo.envolvidos.some(e => e.codigoPessoa === codigoPessoa && e.cliente) && (opcoes.incluirEncerrados || x.processo.codigoSituacao === ativo))
      .map(x => ({ ...x, ativo: x.processo.codigoSituacao === ativo }));
  }

  /**
   * Uma página da busca leve de pessoas (`pessoa/consulta`, a mesma da sincronização de Clientes, que funciona em
   * produção): código, nome e telefone principal (`telefonePrincipal`). A consulta completa (`pessoa.consultaCompleta`,
   * todos os telefones) de todas as pessoas é pesada demais para caber no tempo de uma mensagem.
   */
  async function pessoasPrincipais(pagina: number, quantidade = 100): Promise<{ pessoas: PessoaComTelefones[]; total: number }> {
    const raw = await cliente.chamar('pessoa.consulta', { consulta: { pagina, 'quan-registros': quantidade } });
    const lote = registros(raw, ['pessoaConsulta', 'pessoas']);
    const pessoas = lote.flatMap(r => {
      const codigo = Number(r['codigoPessoa']);
      if (!Number.isSafeInteger(codigo) || codigo <= 0) return [];
      const nome = typeof r['nome'] === 'string' ? r['nome'].trim() : '';
      const tel = typeof r['telefonePrincipal'] === 'string' ? r['telefonePrincipal'].trim() : typeof r['telefonePrincipal'] === 'number' ? String(r['telefonePrincipal']) : '';
      return [{ codigo, nome, telefones: tel ? [{ numero: tel, principal: true }] : [] }];
    });
    return { pessoas, total: totalRegistros(raw, ['pessoaConsulta', 'pessoas']) };
  }

  /** Cadastro atual da pessoa (leitura nova): confirma que o telefone continua com ela antes de liberar informação. */
  async function pessoaAtual(codigo: number): Promise<PessoaComTelefones> {
    const raw = await cliente.chamar('pessoa.obter', { parametros: { codigo } });
    const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? pessoaDe(raw as Record<string, unknown>) : undefined;
    if (!p || p.codigo !== codigo) throw new ErroProjuris('resposta', 'Cadastro retornado não corresponde à pessoa consultada.');
    return p;
  }

  /** As n últimas movimentações não privadas do processo. */
  async function ultimosAndamentos(codigoProcesso: number, n = 3): Promise<AndamentoLegivel[]> {
    const { lerTodosAndamentos } = await import('./base.server');
    return ultimosAndamentosPublicos(await lerTodosAndamentos(codigoProcesso, cliente), n);
  }

  /** Pessoas pela busca geral com o CPF (só leitura). A escolha exata fica em vinculo.ts. */
  async function pessoasPorCpf(cpf: string): Promise<{ codigo: number; nome: string; cpf?: string }[]> {
    const raw = await cliente.chamar('pessoa.consulta', { consulta: { 'filtro-geral': cpf.replace(/\D/g, ''), pagina: 0, 'quan-registros': 20 } });
    return registros(raw, ['pessoaConsulta', 'pessoas']).flatMap(r => {
      const codigo = Number(r['codigoPessoa']), nome = typeof r['nome'] === 'string' ? r['nome'].trim() : '';
      const doc = typeof r['cpfOuCnpj'] === 'string' ? r['cpfOuCnpj'] : undefined;
      return Number.isSafeInteger(codigo) && codigo > 0 && nome ? [{ codigo, nome, ...(doc ? { cpf: doc } : {}) }] : [];
    });
  }

  return { codigoSituacaoAtivo, pessoasCompletas, pessoasPrincipais, processosAtivos, processosDoCliente, pessoaAtual, ultimosAndamentos, pessoasPorCpf };
}
