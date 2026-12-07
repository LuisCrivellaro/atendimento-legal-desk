/**
 * Conferência dos nomes gravados nas conversas (07/12/2026, correção do "Siim está ótimo").
 *
 * Lê só os campos de nome das conversas da conta, em páginas de 200 (nunca a conversa inteira nem todas de uma vez),
 * e aponta os que não são nome de pessoa:
 * - 'conversa': comprovadamente resposta de conversa (confirmação, saudação, agradecimento, horário, frase com verbo);
 *   só estes podem ser corrigidos, e só com o pedido explícito da equipe (`corrigir`);
 * - 'duvidoso': não passa na leitura de nome, mas não há prova; fica na lista para a equipe conferir e nunca é alterado.
 * A correção relê a conversa sob a trava de versão (`atualizarConversa`), remove apenas o nome e registra na linha do
 * tempo o que saiu. Nenhum cliente, caso, mensagem, processo ou agendamento é apagado, e o nome do caso não muda.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { diagnosticoNome, sanearNomesConversa } from './nome-cliente';

type Db = SupabaseClient<Database>;
const PAGINA = 200;
const MAX_PAGINAS = 100;

export interface NomeSuspeito {
  conversaId: string;
  /** Nome do caso na lista (rótulo), só para a equipe localizar a conversa. */
  rotulo: string;
  campo: 'registrado' | 'informado';
  valor: string;
  diagnostico: 'conversa' | 'duvidoso';
  corrigido: boolean;
}

interface LinhaNomes { id: string; rotulo: string | null; registrado: string | null; informado: string | null }

/** Pura: suspeitos de uma página de conversas (campo vazio ou nome válido fica de fora). */
export function suspeitosDaPagina(linhas: LinhaNomes[]): Omit<NomeSuspeito, 'corrigido'>[] {
  const saida: Omit<NomeSuspeito, 'corrigido'>[] = [];
  for (const l of linhas) {
    for (const [campo, valor] of [['registrado', l.registrado], ['informado', l.informado]] as const) {
      const d = diagnosticoNome(valor ?? '');
      if (d === 'conversa' || d === 'duvidoso') saida.push({ conversaId: l.id, rotulo: (l.rotulo ?? '').slice(0, 80), campo, valor: (valor ?? '').slice(0, 80), diagnostico: d });
    }
  }
  return saida;
}

export async function conferirNomesClientes(db: Db, owner: string, corrigir: boolean) {
  const suspeitos: NomeSuspeito[] = [];
  let conferidas = 0;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const r = await db.from('casos')
      .select('id, rotulo:dados->>nome, registrado:dados->agenteAna->dados->>nome, informado:dados->nomeInformado->>nome')
      .eq('owner_id', owner).order('id').range(pagina * PAGINA, pagina * PAGINA + PAGINA - 1);
    if (r.error) throw new Error('Não foi possível ler as conversas para conferir os nomes.');
    const linhas = (r.data ?? []) as unknown as LinhaNomes[];
    conferidas += linhas.length;
    for (const s of suspeitosDaPagina(linhas)) suspeitos.push({ ...s, corrigido: false });
    if (linhas.length < PAGINA) break;
  }
  if (corrigir) {
    const { atualizarConversa } = await import('./ana.server');
    const ids = [...new Set(suspeitos.filter(s => s.diagnostico === 'conversa').map(s => s.conversaId))];
    for (const id of ids) {
      // Relê sob a trava: só sai o que continuar comprovadamente errado no instante da gravação.
      const salvo = await atualizarConversa(db, id, x => sanearNomesConversa(x, new Date(), 'conferência de nomes pela equipe'));
      const restantes = suspeitosDaPagina([{ id, rotulo: '', registrado: salvo.agenteAna?.dados?.nome ?? '', informado: salvo.nomeInformado?.nome ?? '' }]);
      for (const s of suspeitos) if (s.conversaId === id && s.diagnostico === 'conversa' && !restantes.some(x => x.campo === s.campo && x.diagnostico === 'conversa')) s.corrigido = true;
    }
  }
  return { conferidas, suspeitos, corrigidos: suspeitos.filter(s => s.corrigido).length };
}
