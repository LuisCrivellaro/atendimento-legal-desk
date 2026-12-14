import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Loader2, RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { readFile } from '@/lib/office-store';
import type { CaseFile } from '@/lib/office';
import type { Mensagem } from '@/lib/mock-data';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { arquivoChegando, extensaoDoNome, lerDocx, lerXlsx, MIME_PREVIA, nomeProvisorio, rotuloArquivo, tipoDePrevia, type BlocoDocx, type Planilha, type TipoPrevia } from '@/lib/atendimento/arquivo-conversa';

// Arquivos na conversa (08/12/2026, docs/ARQUIVOS_RECEBIDOS_2026-12-08.md): todo arquivo guardado tem "Baixar" à vista
// e abre numa prévia dentro do sistema (PDF, foto, vídeo, áudio, texto, Word e Excel). Formato sem prévia no navegador
// mostra o motivo e o botão de baixar. O original é só lido, nunca alterado; HTML e programas nunca são exibidos.

const tamanho = (bytes?: number) => !bytes ? '' : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
const rotuloExtensao = (nome: string) => extensaoDoNome(nome).toUpperCase() || 'ARQ';

/** Baixa com o nome original (o caminho guardado usa uma versão sem acento). */
function baixarBlob(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  // Alguns navegadores ainda leem o endereço logo depois do clique.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Lê o original guardado uma vez por componente (abrir e baixar usam a mesma cópia). */
function useLeitura(path: string | undefined) {
  const cache = useRef<Promise<Blob> | null>(null);
  useEffect(() => { cache.current = null; }, [path]);
  return () => {
    if (!path) return Promise.reject(new Error('Arquivo sem conteúdo guardado.'));
    cache.current ??= readFile(path).catch(e => { cache.current = null; throw e; });
    return cache.current;
  };
}

type Conteudo =
  | { tipo: 'url'; url: string }
  | { tipo: 'texto'; texto: string; cortado: boolean }
  | { tipo: 'docx'; blocos: BlocoDocx[]; cortado: boolean }
  | { tipo: 'planilha'; planilhas: Planilha[] };

const LIMITE_TEXTO = 300000;

/** Bytes do arquivo (FileReader onde o navegador não tem Blob.arrayBuffer, como Safari antigo). */
function bytesDe(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer();
  return new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => falha(r.error); r.readAsArrayBuffer(b); });
}

async function prepararPrevia(tipo: TipoPrevia, blob: Blob): Promise<Conteudo | null> {
  if (tipo === 'nenhuma') return null;
  if (tipo === 'texto') {
    const texto = new TextDecoder('utf-8').decode(await bytesDe(blob));
    return { tipo: 'texto', texto: texto.slice(0, LIMITE_TEXTO), cortado: texto.length > LIMITE_TEXTO };
  }
  if (tipo === 'docx') return { tipo: 'docx', ...(await lerDocx(await bytesDe(blob))) };
  if (tipo === 'planilha') return { tipo: 'planilha', planilhas: await lerXlsx(await bytesDe(blob)) };
  // PDF guardado como arquivo genérico precisa do tipo certo para o navegador mostrar (e nunca como página HTML).
  const mime = MIME_PREVIA[tipo];
  return { tipo: 'url', url: URL.createObjectURL(mime && blob.type !== mime ? new Blob([blob], { type: mime }) : blob) };
}

const AVISO_SEM_FORMATACAO: Partial<Record<TipoPrevia, string>> = {
  docx: 'Prévia só do texto do Word, sem a formatação original. Baixe para ver o documento como foi enviado.',
  planilha: 'Prévia só dos valores da planilha. Baixe para abrir no Excel com fórmulas e formatação.',
};

function Tabela({ linhas }: { linhas: string[][] }) {
  return <div className="my-2 overflow-x-auto"><table className="w-full border-collapse text-xs">
    <tbody>{linhas.map((l, i) => <tr key={i}>{l.map((cel, j) => <td key={j} className="whitespace-pre-wrap border border-[var(--sx-line)] px-2 py-1 align-top">{cel}</td>)}</tr>)}</tbody>
  </table></div>;
}

/**
 * Prévia do arquivo guardado. Carrega só quando abre; "Baixar" fica sempre no rodapé, inclusive quando o formato não
 * tem prévia ou a leitura falha.
 */
export function VisualizadorArquivo({ open, onOpenChange, nome, mime, ler }: { open: boolean; onOpenChange: (v: boolean) => void; nome: string; mime?: string | undefined; ler: () => Promise<Blob> }) {
  const tipo = tipoDePrevia(nome, mime);
  const [estado, setEstado] = useState<{ fase: 'carregando' | 'pronto' | 'erro' | 'sem-previa'; conteudo?: Conteudo | null }>({ fase: 'carregando' });
  const [imagemFalhou, setImagemFalhou] = useState(false);
  const [baixando, setBaixando] = useState(false);
  useEffect(() => {
    if (!open) return;
    let vivo = true; let url = '';
    setEstado({ fase: tipo === 'nenhuma' ? 'sem-previa' : 'carregando' }); setImagemFalhou(false);
    if (tipo === 'nenhuma') return;
    ler().then(prepararPrevia.bind(null, tipo)).then(c => {
      if (c?.tipo === 'url') url = c.url;
      if (vivo) setEstado({ fase: 'pronto', conteudo: c });
      else if (url) URL.revokeObjectURL(url);
    }).catch(() => { if (vivo) setEstado({ fase: 'erro' }); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tipo, nome]);
  const baixar = async () => {
    setBaixando(true);
    try { baixarBlob(await ler(), nome); } catch { setEstado(e => ({ ...e, fase: e.fase === 'pronto' ? 'pronto' : 'erro' })); } finally { setBaixando(false); }
  };
  const c = estado.conteudo;
  const caixa = 'max-h-[70vh] min-h-40 overflow-auto rounded-md border border-[var(--sx-line)] bg-background';
  let corpo: React.ReactNode;
  if (estado.fase === 'carregando') corpo = <div className="flex h-60 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Abrindo o arquivo…</div>;
  else if (estado.fase === 'erro') corpo = <p className="rounded-md border border-pending-border bg-pending px-3 py-2 text-sm text-pending-foreground">Não foi possível abrir a prévia deste arquivo. Use Baixar para abrir no seu aparelho.</p>;
  else if (estado.fase === 'sem-previa' || !c) corpo = <div className="flex flex-col items-center gap-2 rounded-md bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground"><FileText className="size-8 opacity-70" /><p>Arquivo {rotuloExtensao(nome)} não tem prévia no navegador.</p><p>Baixe para abrir no programa do seu computador ou celular.</p></div>;
  else if (c.tipo === 'url' && tipo === 'imagem') corpo = imagemFalhou
    ? <p className="rounded-md bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground">Este navegador não mostra este formato de foto (por exemplo, HEIC do iPhone). Baixe para abrir.</p>
    : <img src={c.url} alt={nome} onError={() => setImagemFalhou(true)} className="mx-auto max-h-[70vh] w-auto rounded-md object-contain" />;
  else if (c.tipo === 'url' && tipo === 'video') corpo = <video src={c.url} controls className="mx-auto max-h-[70vh] w-full rounded-md bg-black" />;
  else if (c.tipo === 'url' && tipo === 'audio') corpo = <audio src={c.url} controls className="w-full" />;
  else if (c.tipo === 'url') corpo = <iframe title={nome} src={c.url} className="h-[70vh] w-full rounded-md border border-[var(--sx-line)]" />;
  else if (c.tipo === 'texto') corpo = <pre className={cn(caixa, 'whitespace-pre-wrap break-words p-3 font-mono text-xs leading-relaxed')}>{c.texto}{c.cortado && '\n…'}</pre>;
  else if (c.tipo === 'docx') corpo = <div className={cn(caixa, 'p-4 text-sm leading-relaxed')}>
    {c.blocos.map((b, i) => b.tipo === 'paragrafo' ? <p key={i} className="min-h-[1em] whitespace-pre-wrap">{b.texto}</p> : <Tabela key={i} linhas={b.linhas} />)}
    {c.cortado && <p className="mt-3 text-xs text-muted-foreground">Documento longo: a prévia mostra só o começo.</p>}
  </div>;
  else corpo = <div className={cn(caixa, 'p-3')}>
    {c.planilhas.length === 0 && <p className="text-sm text-muted-foreground">Planilha sem valores para mostrar.</p>}
    {c.planilhas.map((p, i) => <section key={i} className={cn(i > 0 && 'mt-4')}><h3 className="text-sm font-semibold">{p.nome}</h3>{p.linhas.length ? <Tabela linhas={p.linhas} /> : <p className="text-xs text-muted-foreground">Sem valores.</p>}{p.cortada && <p className="text-xs text-muted-foreground">Planilha grande: a prévia mostra só uma parte.</p>}</section>)}
  </div>;
  const aviso = estado.fase === 'pronto' ? AVISO_SEM_FORMATACAO[tipo] ?? (tipo === 'pdf' ? 'Se a prévia não aparecer no seu navegador, use Baixar.' : '') : '';
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-4xl gap-3 p-4">
    <DialogHeader><DialogTitle className="truncate pr-8 font-sans text-base" title={nome}>{nome}</DialogTitle><DialogDescription className="sr-only">Prévia do arquivo guardado no caso, com a opção de baixar.</DialogDescription></DialogHeader>
    {corpo}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">{aviso}</p>
      <Button variant="outline" size="sm" onClick={() => void baixar()} disabled={baixando} className="pointer-coarse:min-h-11">{baixando ? <Loader2 className="animate-spin" /> : <Download />}Baixar</Button>
    </div>
  </DialogContent></Dialog>;
}

/** Botão de baixar ao lado do arquivo, sem abrir a prévia. */
function BotaoBaixar({ nome, ler, className }: { nome: string; ler: () => Promise<Blob>; className?: string }) {
  const [estado, setEstado] = useState<'parado' | 'baixando' | 'erro'>('parado');
  const rotulo = estado === 'erro' ? `Não foi possível baixar ${nome}. Tentar de novo` : `Baixar ${nome}`;
  return <Button type="button" size="icon" variant="ghost" aria-label={rotulo} title={estado === 'erro' ? 'Não foi possível baixar. Clique para tentar de novo.' : 'Baixar'} disabled={estado === 'baixando'}
    onClick={async e => { e.stopPropagation(); setEstado('baixando'); try { baixarBlob(await ler(), nome); setEstado('parado'); } catch { setEstado('erro'); } }}
    className={cn('size-8 shrink-0 text-[var(--zap-meta)] hover:text-foreground pointer-coarse:size-11', estado === 'erro' && 'text-destructive', className)}>
    {estado === 'baixando' ? <Loader2 className="animate-spin" /> : <Download />}
  </Button>;
}

/** Documento, vídeo ou qualquer arquivo: o cartão abre a prévia e o botão ao lado baixa. */
export function DocumentoConversa({ m, arquivo }: { m: Mensagem; arquivo?: CaseFile | undefined }) {
  const nome = m.arquivo ?? '';
  const path = m.path ?? arquivo?.path;
  const ler = useLeitura(path);
  const [aberto, setAberto] = useState(false);
  const ext = rotuloExtensao(nome);
  // Sem original guardado (14/12/2026): o nome é o do tipo ("Documento do cliente"), nunca a marcação entre colchetes,
  // e o detalhe diz se a chegada ainda está guardando ou se falta buscar no WhatsApp (botão logo abaixo do cartão).
  const chegando = !path && arquivoChegando(m);
  const exibido = path ? nome : rotuloArquivo(m);
  // "Start" só com o recibo da cópia no Drive; antes disso o original está guardado no MANAGER ADV (07/12/2026).
  const detalhe = path
    ? [ext, tamanho(arquivo?.bytes), m.driveUrl ? 'Na pasta Start do Drive' : m.salvoStart ? 'Guardado no MANAGER ADV' : ''].filter(Boolean).join(' · ')
    : chegando ? 'Guardando o arquivo…' : m.erroArquivo ? 'Não guardado' : 'Ainda não guardado no MANAGER ADV';
  const icone = <span aria-hidden="true" className={cn('flex size-10 shrink-0 items-center justify-center rounded-md text-avatar-ink', ext === 'PDF' ? 'bg-[var(--file-pdf)]' : 'bg-[var(--file-generic)]')}>{chegando ? <Loader2 className="size-5 animate-spin" /> : <FileText className="size-5" />}</span>;
  const texto = <span className="min-w-0 flex-1 text-left"><span className="block truncate font-medium" title={exibido}>{exibido}</span><span className="block text-2xs text-[var(--zap-meta)]">{detalhe}</span></span>;
  if (!path) return <div className="flex min-w-56 items-center gap-3 rounded-md bg-black/[0.045] px-2.5 py-2">{icone}{texto}</div>;
  return <>
    <div className="flex w-full min-w-56 items-center gap-1 rounded-md bg-black/[0.045] p-1 pr-1">
      <button type="button" onClick={() => setAberto(true)} aria-label={`Abrir ${nome}`} title="Abrir" className="flex min-w-0 flex-1 items-center gap-3 rounded px-1.5 py-1 transition-colors hover:bg-black/[0.05] focus-visible:outline-2 pointer-coarse:min-h-11">{icone}{texto}</button>
      <BotaoBaixar nome={nome} ler={ler} />
    </div>
    {m.driveUrl && <a href={m.driveUrl} target="_blank" rel="noreferrer" className="mt-1 block text-2xs text-primary underline">Ver no Google Drive</a>}
    <VisualizadorArquivo open={aberto} onOpenChange={setAberto} nome={nome} mime={arquivo?.mime} ler={ler} />
  </>;
}

/** Foto na conversa: aparece direto no balão e abre maior; formato que o navegador não mostra vira cartão de arquivo. */
export function ImagemConversa({ m, arquivo, meta }: { m: Mensagem; arquivo?: CaseFile | undefined; meta: React.ReactNode }) {
  const nome = m.arquivo ?? '';
  const path = m.path ?? arquivo?.path;
  const ler = useLeitura(path);
  const [estado, setEstado] = useState<{ url?: string; erro?: boolean }>({});
  const [quebrada, setQuebrada] = useState(false);
  const [aberto, setAberto] = useState(false);
  // Foto guardada que não abriu (rede, sessão): "Tentar de novo" lê outra vez, sem recarregar a conversa.
  const [recarga, setRecarga] = useState(0);
  useEffect(() => {
    if (!path) return;
    let vivo = true; let url = '';
    setEstado({}); setQuebrada(false);
    ler().then(blob => { if (!vivo) return; url = URL.createObjectURL(blob); setEstado({ url }); }).catch(() => { if (vivo) setEstado({ erro: true }); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, recarga]);
  if (quebrada) return <DocumentoConversa m={m} arquivo={arquivo} />;
  if (!estado.url) {
    // Sem original guardado (14/12/2026): diz o que está acontecendo, sem a marcação "[imagem recebido pelo WhatsApp]";
    // "Buscar no WhatsApp" fica logo abaixo da foto.
    const chegando = !path && arquivoChegando(m);
    const situacao = path ? (estado.erro ? 'Não foi possível abrir a imagem' : 'Carregando imagem…') : chegando ? 'Guardando a foto…' : m.erroArquivo ? 'Foto não guardada' : 'Foto ainda não guardada no MANAGER ADV';
    return <div className="relative flex h-40 w-64 max-w-full flex-col items-center justify-center gap-1.5 rounded-md bg-[var(--zap-placeholder)] text-center text-[var(--zap-meta)]">
      {chegando || (path && !estado.erro) ? <Loader2 aria-hidden="true" className="size-7 animate-spin opacity-70" /> : <ImageIcon aria-hidden="true" className="size-8 opacity-70" />}
      <span className="px-3 text-2xs">{situacao}</span>
      {nome && !nomeProvisorio(nome) && <span className="max-w-full truncate px-3 text-2xs font-medium" title={nome}>{nome}</span>}
      {path && estado.erro && <button type="button" onClick={() => setRecarga(n => n + 1)} className="inline-flex items-center gap-1 text-2xs font-medium text-primary underline-offset-2 hover:underline pointer-coarse:min-h-11"><RotateCw aria-hidden="true" className="size-3" />Tentar de novo</button>}
    </div>;
  }
  return <>
    <div className="group/foto relative">
      <button type="button" onClick={() => setAberto(true)} aria-label={`Abrir imagem ${nome}`} className="relative block overflow-hidden rounded-md focus-visible:outline-2">
        <img src={estado.url} alt={nome} onError={() => setQuebrada(true)} className="block max-h-80 w-full min-w-48 max-w-[300px] object-cover" />
        {!m.texto && <span className="absolute inset-x-0 bottom-0 flex justify-end bg-gradient-to-t from-black/45 to-transparent px-2 pb-1 pt-6 text-2xs text-white">{meta}</span>}
      </button>
      <BotaoBaixar nome={nome || 'imagem'} ler={ler} className="absolute right-1 top-1 bg-black/40 text-white opacity-0 transition-opacity hover:bg-black/55 hover:text-white focus-visible:opacity-100 group-hover/foto:opacity-100 pointer-coarse:opacity-100" />
    </div>
    <VisualizadorArquivo open={aberto} onOpenChange={setAberto} nome={nome || 'imagem'} mime={arquivo?.mime ?? 'image/jpeg'} ler={ler} />
  </>;
}

/**
 * "Tentar de novo" num arquivo que o servidor não conseguiu guardar (do cliente, ou áudio do escritório). `rotulo` e
 * `dica` trocam o texto do botão, como em "Buscar áudio no WhatsApp" nos anexos antigos do celular do escritório.
 */
export function TentarGuardarDeNovo({ m, onTentar, rotulo = 'Tentar de novo', buscandoTexto = 'Buscando o arquivo no WhatsApp…', dica }: { m: Mensagem; onTentar: (m: Mensagem) => Promise<unknown>; rotulo?: string; buscandoTexto?: string; dica?: string }) {
  const [buscando, setBuscando] = useState(false);
  return <button type="button" disabled={buscando} title={dica} onClick={async () => { setBuscando(true); try { await onTentar(m); } finally { setBuscando(false); } }}
    className="mt-0.5 inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline disabled:cursor-wait disabled:no-underline disabled:opacity-70 pointer-coarse:min-h-11">
    {buscando ? <Loader2 className="size-3 animate-spin" /> : <RotateCw className="size-3" />}{buscando ? buscandoTexto : rotulo}
  </button>;
}
