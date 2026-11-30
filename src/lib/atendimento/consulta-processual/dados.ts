/**
 * Consulta processual da Anne (30/11/2026), camadas 3 e 4: projeção e validação dos processos lidos do ProJuris.
 * Só campos documentados (Swagger oficial, docs.projurisadv.com.br/ui/swagger.json): número `processoNumeroWs`,
 * classe `classeCnj`, `assunto`, `area`, situação `situacaoProcesso`, sigilo `segredoJustica` e as partes em
 * `processoEnvolvidoSimplificadoWs` (`nomePessoaEnvolvido`, `participacao` PARTE_ATIVA/PARTE_PASSIVA, `flagCliente`).
 * Campo ausente nunca é preenchido: a linha correspondente simplesmente não aparece.
 */
import { podeDetalhar, type ProcessoPJ } from '../../projuris/processos';

export interface ProcessoConsultado {
  codigo: number;
  /** Número CNJ (só no formato oficial; outro formato não é mostrado). */
  numero?: string | undefined;
  tipoAcao?: string | undefined;
  partesContrarias: string[];
  situacao?: string | undefined;
  ativo: boolean;
  segredo: boolean;
}

export interface ProcessoLido { processo: ProcessoPJ; bruto: Record<string, unknown>; ativo: boolean }

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const CNJ = /^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/;

/** Texto curto e limpo de um campo (string ou {valor|nome|descricao}); sem quebras, sem caracteres de controle. */
function texto(v: unknown, max = 80): string | undefined {
  const bruto = typeof v === 'string' ? v : ehObj(v) ? v['valor'] ?? v['nome'] ?? v['descricao'] : undefined;
  if (typeof bruto !== 'string') return undefined;
  const limpo = bruto.replace(/[\u0000-\u001f\u007f*_~`]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!limpo || /[{}[\]<>]/.test(limpo)) return undefined;
  return limpo.length > max ? `${limpo.slice(0, max - 1).trim()}…` : limpo;
}
function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : Number.NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

/** Tipo da ação: classe CNJ; sem ela, o assunto cadastrado; sem ele, a área. */
export function tipoAcaoDoProcesso(bruto: Obj, p?: Pick<ProcessoPJ, 'assunto'>): string | undefined {
  return texto(bruto['classeCnj']) ?? texto(p?.assunto) ?? texto(bruto['assunto']) ?? texto(bruto['area']);
}

type Polo = 'ativa' | 'passiva' | 'outra';
function polo(v: unknown): Polo {
  const t = typeof v === 'string' ? v : ehObj(v) ? String(v['chave'] ?? v['valor'] ?? '') : '';
  return /^PARTE_ATIVA$/i.test(t.trim()) ? 'ativa' : /^PARTE_PASSIVA$/i.test(t.trim()) ? 'passiva' : 'outra';
}

/**
 * Parte contrária: quem está no polo oposto ao do cliente (PARTE_ATIVA × PARTE_PASSIVA), sem `flagCliente`, com nome.
 * Polo do cliente desconhecido (outro tipo de participação, campo ausente) → nenhuma, nunca um palpite.
 */
export function partesContrarias(bruto: Obj, codigoCliente: number): string[] {
  const lista = Array.isArray(bruto['processoEnvolvidoSimplificadoWs']) ? (bruto['processoEnvolvidoSimplificadoWs'] as unknown[]).filter(ehObj) : [];
  const codigoDe = (e: Obj) => num(e['codigoPessoaEnvolvido'] ?? e['codigoPessoa'] ?? (ehObj(e['pessoa']) ? e['pessoa']['chave'] ?? e['pessoa']['codigo'] : undefined));
  const cliente = lista.find(e => codigoDe(e) === codigoCliente && e['flagCliente'] === true);
  const meu = cliente ? polo(cliente['participacao']) : 'outra';
  if (meu === 'outra') return [];
  const oposto: Polo = meu === 'ativa' ? 'passiva' : 'ativa';
  const nomes = lista.filter(e => e['flagCliente'] !== true && codigoDe(e) !== codigoCliente && polo(e['participacao']) === oposto)
    .map(e => texto(e['nomePessoaEnvolvido'] ?? (ehObj(e['pessoa']) ? e['pessoa']['valor'] : undefined)))
    .filter((n): n is string => !!n);
  return [...new Set(nomes)];
}

/** Processo como a Anne pode mostrá-lo. Segredo de justiça: só o código interno, nada de número, tipo ou partes. */
export function projetarProcesso(x: ProcessoLido, codigoCliente: number): ProcessoConsultado {
  const segredo = !podeDetalhar(x.processo);
  if (segredo) return { codigo: x.processo.codigo, partesContrarias: [], ativo: x.ativo, segredo: true };
  const numero = x.processo.numero && CNJ.test(x.processo.numero.trim()) ? x.processo.numero.trim() : undefined;
  const tipoAcao = tipoAcaoDoProcesso(x.bruto, x.processo);
  const situacao = texto(x.processo.situacao, 40);
  return { codigo: x.processo.codigo, ...(numero ? { numero } : {}), ...(tipoAcao ? { tipoAcao } : {}), partesContrarias: partesContrarias(x.bruto, codigoCliente), ...(situacao ? { situacao } : {}), ativo: x.ativo, segredo: false };
}

/**
 * Conferência dos processos lidos (camada 4): o cliente aparece como cliente (flagCliente) em cada um, códigos
 * únicos, e um mesmo número CNJ não aparece em dois processos diferentes. Qualquer falha bloqueia a resposta.
 */
export function validarProcessos(lidos: ProcessoLido[], codigoCliente: number): { ok: true } | { ok: false; motivo: string } {
  const codigos = new Set<number>();
  const numeros = new Map<string, number>();
  for (const x of lidos) {
    if (!Number.isSafeInteger(x.processo.codigo) || x.processo.codigo <= 0) return { ok: false, motivo: 'processo_sem_codigo' };
    if (codigos.has(x.processo.codigo)) return { ok: false, motivo: 'processo_repetido' };
    codigos.add(x.processo.codigo);
    if (!x.processo.envolvidos.some(e => e.codigoPessoa === codigoCliente && e.cliente)) return { ok: false, motivo: 'vinculo_cliente_nao_confirmado' };
    const n = x.processo.numero?.replace(/\D/g, '');
    if (n) {
      if (numeros.has(n) && numeros.get(n) !== x.processo.codigo) return { ok: false, motivo: 'numero_em_dois_processos' };
      numeros.set(n, x.processo.codigo);
    }
  }
  return { ok: true };
}

// ---------- Processo citado pelo cliente ----------
const GRUPOS: { cliente: RegExp; processo: RegExp; justica?: string }[] = [
  { cliente: /trabalh|clt|reclamat|rescis|fgts|empreg|demiss|patrao|carteira assinada|hora extra/, processo: /trabalh|reclamat|\btrt\b/, justica: '5' },
  { cliente: /pensao|aliment/, processo: /aliment|pensao/ },
  { cliente: /divorc|separac/, processo: /divorc|separac|dissoluc/ },
  { cliente: /guarda|visita|convivencia/, processo: /guarda|visita|convivencia|regulamentac/ },
  { cliente: /inventari|heranca|partilha/, processo: /inventari|heranca|partilha|arrolamento/ },
  { cliente: /indeniz|danos? mora|consumidor/, processo: /indeniz|danos?|consumidor/ },
  { cliente: /\binss\b|aposentad|beneficio|auxilio|\bbpc\b|\bloas\b|previdenc/, processo: /previdenc|aposentad|beneficio|auxilio|\binss\b|\bbpc\b|\bloas\b/, justica: '4' },
];
const PALAVRAS_GENERICAS = new Set(['ltda', 'eireli', 'empresa', 'comercio', 'servicos', 'industria', 'brasil', 'brasileira', 'nacional', 'grupo', 'associacao', 'filho', 'filha', 'junior', 'neto', 'santos', 'silva', 'souza', 'oliveira', 'pereira', 'costa', 'rodrigues', 'almeida', 'lima', 'ferreira', 'processo', 'acao', 'causa']);
const justicaCnj = (numero?: string) => /\d{7}-\d{2}\.\d{4}\.(\d)\.\d{2}\.\d{4}/.exec(numero ?? '')?.[1];

export type ProcessoCitado = { tipo: 'nenhum' } | { tipo: 'citados'; codigos: number[] } | { tipo: 'nao_vinculado' };

/**
 * O cliente apontou um processo? Número CNJ (todos precisam ser dele, senão "nao_vinculado" e nada é revelado),
 * assunto/área ou nome distintivo da parte contrária. Sem indicação clara: "nenhum" (vale a regra de quantidade).
 */
export function processoCitado(processos: ProcessoConsultado[], textoCliente: string): ProcessoCitado {
  const numeros = [...textoCliente.matchAll(/\b\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}\b/g)].map(m => m[0].replace(/\D/g, ''));
  if (numeros.length) {
    const achados = processos.filter(p => p.numero && numeros.includes(p.numero.replace(/\D/g, '')));
    return numeros.every(n => achados.some(p => p.numero?.replace(/\D/g, '') === n)) ? { tipo: 'citados', codigos: achados.map(p => p.codigo) } : { tipo: 'nao_vinculado' };
  }
  const publicos = processos.filter(p => !p.segredo);
  if (publicos.length <= 1) return { tipo: 'nenhum' };
  const t = fold(textoCliente);
  for (const g of GRUPOS) {
    if (!g.cliente.test(t)) continue;
    const achados = publicos.filter(p => g.processo.test(fold(p.tipoAcao ?? '')) || (g.justica !== undefined && justicaCnj(p.numero) === g.justica));
    if (achados.length && achados.length < publicos.length) return { tipo: 'citados', codigos: achados.map(p => p.codigo) };
  }
  const palavras = new Set(t.split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !PALAVRAS_GENERICAS.has(w)));
  const porParte = publicos.filter(p => p.partesContrarias.some(n => fold(n).split(/[^a-z0-9]+/).some(w => w.length >= 4 && !PALAVRAS_GENERICAS.has(w) && palavras.has(w))));
  if (porParte.length && porParte.length < publicos.length) return { tipo: 'citados', codigos: porParte.map(p => p.codigo) };
  return { tipo: 'nenhum' };
}
