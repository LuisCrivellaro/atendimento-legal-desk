// Cópia dos arquivos do caso para "1- Start" no Google Drive (07/12/2026, docs/ARQUIVOS_DRIVE_2026-12-07.md). Usada
// pelo webhook (arquivo novo), pelo Trato feito/contrato assinado (arquivos recebidos antes da pasta existir), pelo
// botão da ficha e pelo monitor de 5 min (novas tentativas e conferência dos casos antigos). Cada chamada tem prazo
// curto: o que não couber fica marcado e o monitor continua depois (o agendador do Lovable corta chamadas longas).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '@/lib/mock-data';
import { aplicarCopiasDrive, arquivosParaDrive, AVISO_PASTA_PENDENTE_MS, ESPERA_NOVA_TENTATIVA_MS, MAX_TENTATIVAS_DRIVE, precisaPdfStart, tentaveis, textoPastaPendente, type ResultadoCopia } from './arquivos-drive';
import { registrarAviso } from './avisos-equipe';
import { pastaCliente } from './trato-feito';

type Db = SupabaseClient<Database>;
type Pasta = { id: string; url: string };

export interface PortasDrive {
  pastaUtilizavel(id: string): Promise<boolean>;
  garantirPastaCliente(caminho: string): Promise<Pasta>;
  enviarArquivo(pasta: string, nome: string, mime: string, bytes: Uint8Array, documento?: { chave: string; tipo: string; descricao: string }): Promise<Pasta>;
  baixar(path: string): Promise<{ bytes: Uint8Array; mime: string }>;
  /** Prepara o PDF identificado em Start (análise já feita; reaproveitada). */
  prepararPdf?(casoId: string, owner: string, mensagemId: string): Promise<unknown>;
}

async function portasPadrao(db: Db): Promise<PortasDrive> {
  const g = await import('./google-drive.server');
  return {
    pastaUtilizavel: g.pastaUtilizavel,
    garantirPastaCliente: g.garantirPastaCliente,
    enviarArquivo: g.enviarArquivo,
    baixar: async (path) => {
      const r = await db.storage.from('case-documents').download(path);
      if (r.error || !r.data) throw new Error('Original não encontrado no armazenamento do MANAGER ADV.');
      return { bytes: new Uint8Array(await r.data.arrayBuffer()), mime: (r.data.type.split(';')[0] || 'application/octet-stream').trim() };
    },
    prepararPdf: async (casoId, owner, mensagemId) => (await import('@/lib/documentos.server')).analisarAnexoDoCaso(db, casoId, owner, mensagemId),
  };
}

/**
 * Pasta do caso pronta para receber: a gravada, se ainda existe fora da lixeira; senão a do caminho padrão
 * (reaproveitada ou criada). Com `recriar: false` (conferência automática de casos antigos) devolve null: pasta apagada
 * pode ter sido limpeza de teste, então só arquivo novo ou a equipe criam outra.
 */
export async function pastaDoCaso(c: Conversa, portas: Pick<PortasDrive, 'pastaUtilizavel' | 'garantirPastaCliente'>, recriar = true): Promise<{ pasta: Pasta; recriada: boolean } | null> {
  if (c.pastaDrive?.id && (await portas.pastaUtilizavel(c.pastaDrive.id))) return { pasta: c.pastaDrive, recriada: false };
  if (c.pastaDrive?.id && !recriar) return null;
  const pasta = await portas.garantirPastaCliente(pastaCliente(c));
  return { pasta, recriada: !!c.pastaDrive?.id && pasta.id !== c.pastaDrive.id };
}

export type ResultadoSincroniaDrive =
  | { situacao: 'sem_pasta'; pendentes: number }
  | { situacao: 'pasta_na_lixeira'; pendentes: number }
  | { situacao: 'drive_indisponivel'; erro: string; pendentes: number }
  | { situacao: 'ok'; pasta: Pasta; recriada: boolean; copiados: number; falharam: number; restantes: number; falhasDefinitivas: number; pdfs: number };

/**
 * Copia para Start os arquivos do caso que ainda não têm cópia confirmada. Sem pasta e sem `criarPasta` nada é feito
 * (a pasta nasce no Trato feito ou no contrato assinado). Grava tudo numa só escrita com CAS (`atualizarConversa`).
 */
export async function sincronizarArquivosDrive(db: Db, casoId: string, o: { criarPasta?: boolean; recriarPasta?: boolean; incluirEsgotados?: boolean; prazoMs?: number; agora?: Date; portas?: PortasDrive; prepararPdfs?: boolean } = {}): Promise<ResultadoSincroniaDrive> {
  const inicio = Date.now();
  const prazo = o.prazoMs ?? 20000;
  const agora = o.agora ?? new Date();
  const row = await db.from('casos').select('owner_id,dados').eq('id', casoId).single();
  if (row.error || !row.data) throw new Error('Caso indisponível.');
  const owner = row.data.owner_id;
  const c = row.data.dados as unknown as Conversa;
  // Pasta pendente (A19): o Trato feito pediu e o Drive não respondeu; qualquer sincronização cria.
  const criarPasta = !!o.criarPasta || !!c.driveSincronia?.pastaPendenteDesde;
  if (!c.pastaDrive?.id && !criarPasta) return { situacao: 'sem_pasta', pendentes: arquivosParaDrive(c).length };
  const portas = o.portas ?? (await portasPadrao(db));
  const { atualizarConversa } = await import('./ana.server');

  let pasta: Pasta;
  let recriada: boolean;
  try {
    const achada = await pastaDoCaso(c, portas, o.recriarPasta !== false);
    if (!achada) {
      const pendentes = arquivosParaDrive(c, true).length;
      await atualizarConversa(db, casoId, x => ({ ...x, driveSincronia: { verificadoEm: agora.toISOString(), pastaNaLixeiraEm: agora.toISOString(), ...(pendentes ? { pendentes } : {}) } }));
      return { situacao: 'pasta_na_lixeira', pendentes };
    }
    ({ pasta, recriada } = achada);
  } catch (e) {
    // Drive fora do ar ou recusando: nada muda além da marca de nova tentativa (o monitor volta em alguns minutos).
    const erro = e instanceof Error ? e.message : 'Google Drive indisponível.';
    const pendentes = tentaveis(arquivosParaDrive(c)).length;
    await atualizarConversa(db, casoId, x => {
      // Sem pasta gravada: a pasta fica pendente (A19) e, passada 1 h, a equipe recebe um aviso; o monitor segue tentando.
      const semPasta = !x.pastaDrive?.id;
      const pastaPendenteDesde = semPasta ? (x.driveSincronia?.pastaPendenteDesde ?? agora.toISOString()) : undefined;
      const y: Conversa = { ...x, driveSincronia: { ...(x.driveSincronia ?? {}), verificadoEm: agora.toISOString(), proxima: new Date(agora.getTime() + ESPERA_NOVA_TENTATIVA_MS).toISOString(), pendentes, ...(pastaPendenteDesde ? { pastaPendenteDesde } : {}) } };
      return pastaPendenteDesde && agora.getTime() - Date.parse(pastaPendenteDesde) >= AVISO_PASTA_PENDENTE_MS
        ? registrarAviso(y, { id: `drive-pasta:${pastaPendenteDesde}`, tipo: 'anexo', texto: textoPastaPendente(pastaPendenteDesde), criadoEm: agora.toISOString(), prioridade: true })
        : y;
    });
    return { situacao: 'drive_indisponivel', erro, pendentes };
  }

  // Botão da equipe tenta também os que esgotaram as tentativas automáticas.
  const todos = arquivosParaDrive(c, recriada);
  const fila = o.incluirEsgotados ? todos : tentaveis(todos);
  const resultados: ResultadoCopia[] = [];
  const nomes: Record<string, string> = {};
  let naoTentados = 0;
  let restantes = 0;
  for (const a of fila) {
    if (Date.now() - inicio > prazo) { naoTentados++; restantes++; continue; }
    nomes[`${a.origem}:${a.id}`] = a.nome;
    try {
      const { bytes, mime } = await portas.baixar(a.path);
      const documento = a.origem === 'consulta'
        ? { chave: `consulta:${a.id}`, tipo: a.tipo === 'transcricao' ? 'Transcrição da consulta' : 'Resumo da consulta', descricao: 'Registro da consulta enviado pela equipe' }
        : undefined;
      const recibo = await portas.enviarArquivo(pasta.id, a.nome, mime, bytes, documento);
      resultados.push({ id: a.id, origem: a.origem, url: recibo.url });
    } catch (e) {
      resultados.push({ id: a.id, origem: a.origem, erro: e instanceof Error ? e.message : 'falha na cópia' });
      if (a.tentativas + 1 < MAX_TENTATIVAS_DRIVE) restantes++;
    }
  }
  const falharam = resultados.filter(r => !r.url).length;
  // Faltou tempo: próxima volta já no ciclo seguinte do monitor; falha do Drive: espera alguns minutos.
  const esperaMs = naoTentados && !falharam ? 0 : ESPERA_NOVA_TENTATIVA_MS;
  const salvo = await atualizarConversa(db, casoId, x => aplicarCopiasDrive(x, { pasta, recriada, resultados, nomes, restantes, esperaMs }, agora));

  // PDF identificado que esperava a pasta (ou a pasta nova): a análise já feita é reaproveitada, nada é reanalisado.
  let pdfs = 0;
  if (o.prepararPdfs !== false && portas.prepararPdf) {
    for (const m of salvo.mensagens.filter(precisaPdfStart)) {
      if (Date.now() - inicio > prazo) break;
      try { await portas.prepararPdf(casoId, owner, m.id); pdfs++; } catch (e) { console.error('PDF em Start não preparado', e instanceof Error ? e.message : 'erro'); }
    }
  }
  const falhasDefinitivas = salvo.driveSincronia?.falhas ?? 0;
  if (resultados.length || recriada) console.log(JSON.stringify({ evento: 'drive_arquivos', copiados: resultados.length - falharam, falharam, restantes, recriada, pdfs }));
  return { situacao: 'ok', pasta, recriada, copiados: resultados.length - falharam, falharam, restantes, falhasDefinitivas, pdfs };
}

/**
 * Etapa do monitor de 5 min: casos com nova tentativa vencida e casos com pasta ainda nunca conferidos (inclui os
 * antigos, cuja pasta pode estar na lixeira, e os que receberam arquivo antes da pasta existir). Lê só ids filtrados no
 * banco, poucos por ciclo, dentro do prazo.
 */
export async function sincronizarPendentesDrive(db: Db, agora = new Date(), o: { prazoMs?: number; porCiclo?: number } = {}) {
  const inicio = Date.now();
  const prazo = o.prazoMs ?? 9000;
  const porCiclo = o.porCiclo ?? 4;
  const [vencidos, nuncaConferidos] = await Promise.all([
    db.from('casos').select('id').lte('dados->driveSincronia->>proxima', agora.toISOString()).order('updated_at', { ascending: true }).limit(porCiclo),
    db.from('casos').select('id').not('dados->pastaDrive->>id', 'is', null).is('dados->driveSincronia', null).order('updated_at', { ascending: false }).limit(porCiclo),
  ]);
  // Cada busca vale sozinha: uma recusada não impede a outra (a etapa só falha se as duas falharem).
  if (vencidos.error && nuncaConferidos.error) throw new Error('Casos com arquivos para o Drive indisponíveis.');
  if (vencidos.error || nuncaConferidos.error) console.error('Busca de casos para o Drive recusada', (vencidos.error ?? nuncaConferidos.error)?.message);
  const ids = [...new Set([...(vencidos.data ?? []), ...(nuncaConferidos.data ?? [])].map(r => r.id))];
  // Nova tentativa vem de arquivo novo ou da equipe (pode recriar a pasta); conferência inicial de caso antigo não.
  const retentativas = new Set((vencidos.data ?? []).map(r => r.id));
  let casos = 0, copiados = 0, falharam = 0, restantes = 0, recriadas = 0, naLixeira = 0, erros = 0;
  for (const id of ids) {
    const sobra = prazo - (Date.now() - inicio);
    if (sobra < 2500) break;
    try {
      const r = await sincronizarArquivosDrive(db, id, { prazoMs: sobra - 2000, agora, recriarPasta: retentativas.has(id) });
      casos++;
      if (r.situacao === 'ok') { copiados += r.copiados; falharam += r.falharam; restantes += r.restantes; if (r.recriada) recriadas++; }
      else if (r.situacao === 'pasta_na_lixeira') naLixeira++;
      else if (r.situacao === 'drive_indisponivel') { erros++; break; }
    } catch { erros++; }
  }
  return { casos, copiados, falharam, restantes, recriadas, naLixeira, erros, aguardando: ids.length - casos };
}
