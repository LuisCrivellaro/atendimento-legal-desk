import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import type { Conversa } from '@/lib/mock-data';
import type { PainelProjuris } from '@/lib/projuris/painel-conversa';

// Coluna "ProJuris" do Atendimento (A18, 08/12/2026). A leitura usa o login de quem pede: as regras do banco deixam a
// cópia do ProJuris só para a advogada sênior e a administração, e esta função não muda isso. Só o vínculo é gravado
// com o acesso do servidor, depois de conferir o caso, o papel e a sugestão de novo.

type Contexto = { supabase: any; userId: string };

async function papelRevisor(context: Contexto) {
  const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
  return !r.error && (r.data ?? []).some((x: { role: string }) => x.role === 'admin' || x.role === 'advogada_senior');
}

/** O caso precisa ser visível para quem pede (regras de acesso do banco). */
async function casoVisivel(context: Contexto, casoId: string) {
  const row = await context.supabase.from('casos').select('id,owner_id,dados').eq('id', casoId).maybeSingle();
  if (row.error || !row.data) throw new Error('Caso indisponível para esta conta.');
  return { owner: row.data.owner_id as string, conversa: row.data.dados as Conversa };
}

/** A11: o advogado júnior também lê o cartão (sem vincular); atendente e operações não. */
async function papelLeitor(context: Contexto) {
  const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
  return !r.error && (r.data ?? []).some((x: { role: string }) => x.role === 'admin' || x.role === 'advogada_senior' || x.role === 'advogado_junior');
}

async function lerPainel(context: Contexto, casoId: string, limite = 3, exigeRevisor = false): Promise<{ painel: PainelProjuris; conversa?: Conversa }> {
  const caso = await casoVisivel(context, casoId);
  if (!(await (exigeRevisor ? papelRevisor(context) : papelLeitor(context)))) return { painel: { situacao: 'sem_permissao' } };
  const { lerBase } = await import('@/lib/projuris/base.server');
  const { montarPainelProjuris } = await import('@/lib/projuris/painel-conversa');
  const { base } = await lerBase(context.supabase, caso.owner);
  if (!base) return { painel: { situacao: 'sem_copia' }, conversa: caso.conversa };
  const vinculo = caso.conversa.agenteAna?.vinculoProjuris;
  let linhas: { codigo_processo: number; ultimo_sucesso: string | null; erro: string | null; atuais: unknown }[] = [];
  if (vinculo?.status === 'confirmado') {
    const { processosDaPessoa } = await import('@/lib/projuris/painel-conversa');
    const codigos = processosDaPessoa(base, vinculo.codigoPessoa, []).map(p => p.codigo);
    if (codigos.length) {
      const r = await context.supabase.from('projuris_sync_processos').select('codigo_processo,ultimo_sucesso,erro,atuais').eq('owner_id', caso.owner).in('codigo_processo', codigos);
      if (r.error) throw new Error('Andamentos da cópia do ProJuris indisponíveis.');
      linhas = r.data ?? [];
    }
  }
  return { painel: montarPainelProjuris(base, { cpf: caso.conversa.cpf, telefone: caso.conversa.telefone, vinculo }, linhas, limite), conversa: caso.conversa };
}

export const lerProjurisDaConversa = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), andamentos: z.number().int().min(1).max(20).optional() }))
  .handler(async ({ data, context }) => (await lerPainel(context, data.casoId, data.andamentos)).painel);

/**
 * Sênior/admin confirma o cadastro sugerido. O servidor refaz a sugestão com a cópia atual e só grava se o código for
 * o mesmo e a conversa continuar sem vínculo: nunca aceita um código qualquer vindo da tela.
 */
export const vincularProjurisConversa = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), codigoPessoa: z.number().int().positive() }))
  .handler(async ({ data, context }) => {
    const { painel } = await lerPainel(context, data.casoId, 3, true);
    if (painel.situacao === 'sem_permissao') throw new Error('Vínculo reservado à advogada sênior ou administração.');
    if (painel.situacao === 'sem_copia') throw new Error('Cópia do ProJuris indisponível para esta conta.');
    if (painel.vinculo) throw new Error('Esta conversa já tem vínculo com o ProJuris.');
    if (!painel.sugestao || painel.sugestao.codigo !== data.codigoPessoa) throw new Error('O cadastro sugerido mudou. Atualize a aba e confira de novo.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
    const { vinculoConfirmadoDaSugestao } = await import('@/lib/projuris/painel-conversa');
    const sugestao = painel.sugestao;
    let gravado = false;
    await atualizarConversa(supabaseAdmin, data.casoId, c => {
      if (c.agenteAna?.vinculoProjuris) return c;
      gravado = true;
      const vinculo = vinculoConfirmadoDaSugestao(sugestao, context.userId, new Date());
      return { ...c, agenteAna: { ...c.agenteAna, vinculoProjuris: vinculo }, timeline: [...(c.timeline ?? []), { data: new Date().toISOString(), evento: `Vínculo com o ProJuris confirmado pela equipe: ${sugestao.nome} (código ${sugestao.codigo}).` }] } as Conversa;
    });
    if (!gravado) throw new Error('Esta conversa já tem vínculo com o ProJuris.');
    const { auditarProcesso } = await import('@/lib/atendimento/consulta-processo.server');
    await auditarProcesso(supabaseAdmin, sugestao.origem === 'cpf' ? 'vinculo_cpf_confirmado_painel' : 'vinculo_telefone_confirmado_painel').catch(() => undefined);
    return { codigoPessoa: sugestao.codigo, nome: sugestao.nome };
  });

// ── A23 e A24 (09/12/2026, D02 = só leitura): conferências no ProJuris que não gravam nada lá ─────────────────────

const ERRO_LEITURA: Record<string, string> = {
  configuracao: 'O ProJuris não está configurado neste ambiente.',
  autenticacao: 'O ProJuris recusou o acesso da integração. Avise a Dra.',
  sem_permissao: 'O usuário da integração não tem permissão para esta consulta no ProJuris. Avise a Dra.',
  limite: 'O ProJuris pediu para esperar. Tente de novo em alguns minutos.',
  indisponivel: 'O ProJuris não respondeu. Tente de novo.',
  tempo: 'O ProJuris demorou demais para responder. Tente de novo.',
  resposta: 'O ProJuris respondeu num formato inesperado. Confira lá.',
};

/**
 * A23: o cliente desta conversa já está cadastrado no ProJuris? Busca ao vivo pelo CPF (só leitura, a mesma da
 * consulta processual), grava o resultado na conversa (CPF mascarado) e na linha do tempo. Roda no Trato feito e pelo
 * botão da aba ProJuris. Nada é cadastrado no ProJuris: a equipe cadastra lá à mão.
 */
export const conferirCadastroProjuris = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const caso = await casoVisivel(context, data.casoId);
    if (!(await papelLeitor(context))) return { situacao: 'sem_permissao' as const };
    const { cpfValido, mascararCpf } = await import('@/lib/projuris/vinculo');
    const cpf = cpfValido(caso.conversa.cpf);
    if (!cpf) return { situacao: 'sem_cpf' as const };
    const { criarConsultasProjuris } = await import('@/lib/projuris/consultas.server');
    const { projuris } = await import('@/lib/projuris/cliente.server');
    const { ErroProjuris } = await import('@/lib/projuris/erros');
    // Prazo curto: a pessoa espera na tela. Duas tentativas de 12 s, só leitura.
    const chamar = ((id, c = {}) => projuris.chamar(id, { ...c, timeoutMs: 12_000, tentativas: 2 })) as typeof projuris.chamar;
    let candidatos;
    try {
      candidatos = await criarConsultasProjuris({ chamar }).pessoasPorCpf(cpf);
    } catch (e) {
      return { situacao: 'falha' as const, motivo: e instanceof ErroProjuris ? ERRO_LEITURA[e.tipo] ?? ERRO_LEITURA['indisponivel']! : ERRO_LEITURA['indisponivel']! };
    }
    const { conferirCpf, textoConferenciaCadastro } = await import('@/lib/projuris/conferencia');
    const { nomeDe, auditar } = await import('@/lib/treinamento.functions');
    const r = conferirCpf(cpf, candidatos);
    const porNome = await nomeDe(context.supabase, context.userId);
    const em = new Date().toISOString();
    const conferencia = { em, porNome, situacao: r.situacao, cpfMascarado: mascararCpf(cpf), ...(r.pessoa ? { codigo: r.pessoa.codigo, nome: r.pessoa.nome } : {}) };
    const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
    await atualizarConversa(context.supabase, data.casoId, c => ({ ...c, cadastroProjuris: conferencia, timeline: [...(c.timeline ?? []), { data: em, evento: `Conferência no ProJuris pelo CPF: ${textoConferenciaCadastro(conferencia)}` }] }) as Conversa);
    await auditar(context.supabase, porNome, 'projuris.cadastro_conferido', `Cadastro conferido no ProJuris pelo CPF (caso ${data.casoId}): ${r.situacao}${r.pessoa ? `, código ${r.pessoa.codigo}` : ''}`);
    return { situacao: 'ok' as const, conferencia };
  });

/**
 * A24: o número do processo do Protocolo está na cópia do ProJuris? Achado um único processo, o caso fica ligado a ele
 * (conversa e linha do tempo). Só leitura da cópia, com o login de quem pede; nada é gravado no ProJuris.
 */
export const conferirProcessoProjuris = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), cnj: z.string().trim().max(40) }))
  .handler(async ({ data, context }) => {
    const caso = await casoVisivel(context, data.casoId);
    if (!(await papelLeitor(context))) throw new Error('A conferência no ProJuris é da advogada sênior, do advogado júnior ou da administração.');
    const { cnjValido, processosPorCnj, clienteNoProcesso, textoProcessoConferido } = await import('@/lib/projuris/conferencia');
    if (!cnjValido(data.cnj)) throw new Error('Informe o CNJ no formato 0000000-00.0000.0.00.0000.');
    const { lerBase } = await import('@/lib/projuris/base.server');
    const { base } = await lerBase(context.supabase, caso.owner);
    if (!base) return { situacao: 'sem_copia' as const };
    const achados = processosPorCnj(base, data.cnj);
    if (achados.length !== 1) return { situacao: achados.length ? 'varios' as const : 'nao_encontrado' as const, copiaEm: base.em };
    const p = achados[0]!;
    const { nomeDe, auditar } = await import('@/lib/treinamento.functions');
    const porNome = await nomeDe(context.supabase, context.userId);
    const em = new Date().toISOString();
    const processo = { em, porNome, codigoProcesso: p.codigo, numero: p.numero ?? data.cnj.trim(), copiaEm: base.em, cliente: clienteNoProcesso(p, caso.conversa.agenteAna?.vinculoProjuris) };
    const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
    await atualizarConversa(context.supabase, data.casoId, c => ({ ...c, processoProjuris: processo, timeline: [...(c.timeline ?? []), { data: em, evento: textoProcessoConferido(processo) }] }) as Conversa);
    await auditar(context.supabase, porNome, 'projuris.processo_conferido', `Processo conferido na cópia do ProJuris (caso ${data.casoId}): código ${p.codigo}`);
    return { situacao: 'ok' as const, processo };
  });
