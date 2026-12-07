import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, ChevronDown, Pencil, Trash2, AlertCircle } from 'lucide-react';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from '@/components/ui/dropdown-menu';
import { mensagemDaEquipe, motivoNaoApagaParaTodos, motivoNaoEdita, temMenuMensagem } from '@/lib/atendimento/apagar-mensagem';
import { cn } from '@/lib/utils';
import { agruparMensagens, horaMensagem, rotuloStatus } from '@/lib/atendimento';
import { readFile } from '@/lib/office-store';
import type { CaseFile } from '@/lib/office';
import type { Conversa, Mensagem, StatusMensagem } from '@/lib/mock-data';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RotuloOrigem } from './anne-secretaria';
import { TEXTO_FILTRO } from '@/lib/atendimento/filtro-comercial';
import { ENVIO_EM_ANDAMENTO_MS } from '@/lib/atendimento/envio-equipe';
import { duracaoAudio, duracaoDaMensagem, ehAudio } from '@/lib/atendimento/audio';
import { PlayerAudio, type FonteAudio } from './audio-player';

// Conversa no padrão visual do WhatsApp: balões com "rabinho" no início de cada bloco, horário e status dentro do
// balão, separador de dia, foto (ou iniciais) do cliente ao lado das mensagens dele, imagens como foto e documentos
// que abrem em prévia. O status só mostra o que o canal confirmou (ver statusDoEnvio/avancarStatus).

// Tons definidos no design system (src/styles.css, --avatar-1 a --avatar-8).
const CORES = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `var(--avatar-${n})`);
const corDoNome = (nome: string) => CORES[[...nome].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % CORES.length]!;
const iniciais = (n: string) => n.split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();

export function ClienteAvatar({ nome, foto, className }: { nome: string; foto?: string | undefined; className?: string }) {
  const [falhou, setFalhou] = useState('');
  if (foto && falhou !== foto) return <img src={foto} alt="" onError={() => setFalhou(foto)} referrerPolicy="no-referrer" className={cn('size-8 shrink-0 rounded-full object-cover', className)} />;
  return <span aria-hidden="true" style={{ backgroundColor: corDoNome(nome) }} className={cn('flex size-8 shrink-0 select-none items-center justify-center rounded-full text-2xs font-semibold text-avatar-ink', className)}>{iniciais(nome)}</span>;
}

/** Tiques do WhatsApp: relógio (simulada), um tique cinza (enviada), dois cinza (entregue), dois azuis (vista). */
export function StatusTique({ status }: { status: StatusMensagem }) {
  const label = rotuloStatus[status];
  if (status === 'simulada') return <svg role="img" aria-label={label} viewBox="0 0 16 16" className="inline size-3.5 shrink-0 text-[var(--zap-icon)]"><title>{label}</title><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M8 4.6V8l2.3 1.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;
  const duplo = status !== 'enviada';
  return <svg role="img" aria-label={label} viewBox="0 0 18 11" className={cn('inline h-[11px] w-[18px] shrink-0', status === 'lida' ? 'text-[var(--zap-read)]' : 'text-[var(--zap-icon)]')}><title>{label}</title>
    <path d="M1 6l3.2 3.2L11 2.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    {duplo && <path d="M7.6 8.6l.6.6L15 2.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
  </svg>;
}

function extensao(nome: string) { const e = /\.([a-z0-9]{2,5})$/i.exec(nome)?.[1]; return e ? e.toUpperCase() : 'ARQ'; }
const tamanho = (bytes?: number) => !bytes ? '' : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/** Lê o arquivo guardado (armazenamento privado do caso) só para exibir; nunca altera o original. */
function useArquivo(path: string | undefined) {
  const [estado, setEstado] = useState<{ url?: string; blob?: Blob; erro?: boolean }>({});
  useEffect(() => {
    if (!path) return;
    let vivo = true; let url = '';
    readFile(path).then(blob => { if (!vivo) return; url = URL.createObjectURL(blob); setEstado({ url, blob }); }).catch(() => { if (vivo) setEstado({ erro: true }); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return estado;
}

function baixar(url: string, nome: string) { const a = document.createElement('a'); a.href = url; a.download = nome; a.click(); }

/**
 * Mensagem de voz (recebida ou enviada): player com tocar/pausar, progresso, tempo e velocidade. O arquivo fica no
 * armazenamento privado do caso; a tela toca por URL assinada de curta duração pedida ao servidor só ao tocar
 * (`obterUrl`). Sem servidor (testes), lê o original com o login de quem está na tela.
 */
function Audio({ m, obterUrl }: { m: Mensagem; obterUrl?: ((m: Mensagem) => Promise<string>) | undefined }) {
  const dur = duracaoDaMensagem(m);
  const fonte = useMemo<FonteAudio | undefined>(() => {
    if (!m.path) return undefined;
    if (obterUrl) return () => obterUrl(m);
    const path = m.path;
    return () => readFile(path).then(b => URL.createObjectURL(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.path, obterUrl]);
  const rotulo = `Mensagem de voz${dur !== undefined ? ` de ${duracaoAudio(dur)}` : ''}${m.de === 'cliente' ? ' do cliente' : ''}`;
  return <PlayerAudio fonte={fonte} duracao={dur} rotulo={rotulo} className="w-64 max-w-full" />;
}

function Visualizador({ open, onOpenChange, nome, url, imagem }: { open: boolean; onOpenChange: (v: boolean) => void; nome: string; url: string; imagem: boolean }) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-4xl gap-3 p-4">
    <DialogHeader><DialogTitle className="truncate pr-8 font-sans text-base">{nome}</DialogTitle></DialogHeader>
    {imagem ? <img src={url} alt={nome} className="mx-auto max-h-[75vh] w-auto rounded-md object-contain" /> : <iframe title={nome} src={url} className="h-[75vh] w-full rounded-md border" />}
    <div className="flex items-center justify-between gap-3">{!imagem ? <p className="text-2xs text-muted-foreground">Se a prévia não aparecer no seu navegador, use Baixar.</p> : <span />}<Button variant="outline" size="sm" onClick={() => baixar(url, nome)}><Download />Baixar</Button></div>
  </DialogContent></Dialog>;
}

function Imagem({ m, arquivo, meta }: { m: Mensagem; arquivo?: CaseFile | undefined; meta: React.ReactNode }) {
  const nome = m.arquivo ?? '';
  const { url, erro } = useArquivo(m.path ?? arquivo?.path);
  const [aberto, setAberto] = useState(false);
  const semTexto = !m.texto;
  if (!url) return <div className="relative flex h-40 w-64 max-w-full flex-col items-center justify-center gap-1.5 rounded-md bg-[var(--zap-placeholder)] text-center text-[var(--zap-meta)]">
    <ImageIcon className="size-8 opacity-70" />
    <span className="px-3 text-2xs">{m.path || arquivo ? (erro ? 'Não foi possível abrir a imagem' : 'Carregando imagem…') : 'Pré-visualização indisponível'}</span>
    <span className="max-w-full truncate px-3 text-2xs font-medium" title={nome}>{nome}</span>
  </div>;
  return <>
    <button type="button" onClick={() => setAberto(true)} aria-label={`Abrir imagem ${nome}`} className="relative block overflow-hidden rounded-md focus-visible:outline-2">
      <img src={url} alt={nome} className="block max-h-80 w-full min-w-48 max-w-[300px] object-cover" />
      {semTexto && <span className="absolute inset-x-0 bottom-0 flex justify-end bg-gradient-to-t from-black/45 to-transparent px-2 pb-1 pt-6 text-2xs text-white">{meta}</span>}
    </button>
    <Visualizador open={aberto} onOpenChange={setAberto} nome={nome} url={url} imagem />
  </>;
}

function Documento({ m, arquivo }: { m: Mensagem; arquivo?: CaseFile | undefined }) {
  const nome = m.arquivo ?? '';
  const ext = extensao(nome);
  const { url, erro } = useArquivo(m.path ?? arquivo?.path);
  const [aberto, setAberto] = useState(false);
  // "Start" só com o recibo da cópia no Drive; antes disso o original está guardado no MANAGER ADV (07/12/2026).
  const detalhe = [ext, tamanho(arquivo?.bytes), m.driveUrl ? 'Na pasta Start do Drive' : m.salvoStart ? 'Guardado no MANAGER ADV' : ''].filter(Boolean).join(' · ');
  const corpo = <>
    <span aria-hidden="true" className={cn('flex size-10 shrink-0 items-center justify-center rounded-md text-avatar-ink', ext === 'PDF' ? 'bg-[var(--file-pdf)]' : 'bg-[var(--file-generic)]')}><FileText className="size-5" /></span>
    <span className="min-w-0 flex-1 text-left"><span className="block truncate font-medium" title={nome}>{nome}</span><span className="block text-2xs text-[var(--zap-meta)]">{detalhe}</span></span>
  </>;
  if (!url) return <div className="flex min-w-56 items-center gap-3 rounded-md bg-black/[0.045] px-2.5 py-2" title={m.path || arquivo ? (erro ? 'Não foi possível abrir o arquivo' : 'Carregando arquivo…') : 'Arquivo sem conteúdo guardado para abrir'}>{corpo}</div>;
  return <>
    <button type="button" onClick={() => setAberto(true)} aria-label={`Abrir ${nome}`} className="flex w-full min-w-56 items-center gap-3 rounded-md bg-black/[0.045] px-2.5 py-2 transition-colors hover:bg-black/[0.07] focus-visible:outline-2">{corpo}</button>
    {m.driveUrl && <a href={m.driveUrl} target="_blank" rel="noreferrer" className="mt-1 block text-2xs text-primary underline">Ver no Google Drive</a>}
    <Visualizador open={aberto} onOpenChange={setAberto} nome={nome} url={url} imagem={false} />
  </>;
}

/** Quem respondeu: mensagens da IA aparecem como ANNE; as humanas, com o nome do atendente. O autor gravado continua "ANA". */
export function nomeEmissor(autor?: string) {
  if (!autor) return undefined;
  return /^(ana|anne|ia)\b/i.test(autor.trim()) ? 'ANNE' : autor;
}

/** Relógio do WhatsApp enquanto o envio da equipe não tem recibo do canal. */
function Enviando() {
  return <svg role="img" aria-label="Enviando" viewBox="0 0 16 16" className="inline size-3.5 shrink-0 text-[var(--zap-icon)]"><title>Enviando</title><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M8 4.6V8l2.3 1.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>;
}

/** Opção travada com o motivo logo abaixo, em texto legível (o item desabilitado fica esmaecido; o motivo, não). */
function OpcaoComMotivo({ icone: Icone, rotulo, motivo, perigo, onSelect }: { icone: typeof Trash2; rotulo: string; motivo: string | null; perigo?: boolean; onSelect: () => void }) {
  return <>
    <DropdownMenuItem disabled={!!motivo} onSelect={onSelect} className={cn(perigo && !motivo && 'text-destructive focus:text-destructive')}><Icone />{rotulo}</DropdownMenuItem>
    {motivo && <p className="px-2 pb-1.5 pl-8 text-xs leading-snug text-muted-foreground">{motivo}</p>}
  </>;
}

/**
 * Menu da mensagem do escritório, como no WhatsApp: a seta aparece ao passar o mouse (ou no foco do teclado) e o botão
 * direito sobre o balão abre o mesmo menu. Na tela de toque a seta fica sempre à vista, com área de toque de 44px
 * (`.zap-opcoes` no styles.css). "Editar" só nas mensagens de texto da equipe; cada opção pede confirmação
 * na tela antes de qualquer mudança. Os prazos são conferidos na hora em que o menu abre (e de novo no servidor).
 */
function MenuMensagem({ m, aberto, onAberto, gestor, onDelete, onEdit }: { m: Mensagem; aberto: boolean; onAberto: (v: boolean) => void; gestor: boolean; onDelete: (m: Mensagem, paraTodos: boolean) => void; onEdit?: ((m: Mensagem) => void) | undefined }) {
  const equipe = mensagemDaEquipe(m);
  const agora = new Date();
  const soGestor = 'Só a advogada sênior ou o administrador.';
  // "Editar" leva o foco ao campo de resposta: o menu não devolve o foco à seta ao fechar (antes, o que se digitava em
  // seguida ia para a seta e reabria o menu).
  const focoNoCampo = useRef(false);
  return <DropdownMenu open={aberto} onOpenChange={onAberto}>
    <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="zap-opcoes float-right -mr-1 ml-2 size-6 text-[var(--zap-meta)] hover:text-foreground pointer-coarse:size-7" aria-label={equipe ? 'Opções da mensagem' : 'Opções da mensagem da Anne'}><ChevronDown className="size-4" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-64" onCloseAutoFocus={e => { if (focoNoCampo.current) { e.preventDefault(); focoNoCampo.current = false; } }}>
      {equipe && onEdit && <OpcaoComMotivo icone={Pencil} rotulo="Editar" motivo={gestor ? motivoNaoEdita(m, agora) : soGestor} onSelect={() => { focoNoCampo.current = true; onEdit(m); }} />}
      <DropdownMenuItem onSelect={() => onDelete(m, false)}><Trash2 />Apagar para mim</DropdownMenuItem>
      <OpcaoComMotivo icone={Trash2} rotulo="Apagar para todos" perigo motivo={gestor ? motivoNaoApagaParaTodos(m, agora) : soGestor} onSelect={() => onDelete(m, true)} />
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** Quantas mensagens desenhar de cada vez: conversas longas abrem rápido e carregam o histórico ao subir. */
const JANELA_MENSAGENS = 80;

/** `janela`: quantas mensagens desenhar ao abrir (padrão 80; as medições usam Infinity para reproduzir o comportamento antigo). */
type PropsMensagens = { c: Conversa; arquivos?: CaseFile[] | undefined;userId?:string;/** Advogada sênior ou administrador: apagar para todos e editar. */canDeleteForEveryone?:boolean;onDelete?:(m:Mensagem,paraTodos:boolean)=>void;/** Editar mensagem de texto da equipe (abre o texto no campo de resposta). */onEdit?:(m:Mensagem)=>void;onEnviarAnexo?:(m:Mensagem)=>void;onReenviar?:(m:Mensagem)=>void;/** URL assinada curta para tocar um áudio (o servidor confere o acesso). */obterUrlAudio?:(m:Mensagem)=>Promise<string>;janela?:number;/** Secretaria digital: rótulo interno Anne / Automação / Equipe. */mostrarOrigem?:boolean };

// memo: digitar no campo de texto não redesenha a conversa (as props só mudam quando a conversa muda).
export const ChatMessages = memo(function ChatMessages({ c, arquivos = [],userId,canDeleteForEveryone=false,onDelete,onEdit,onEnviarAnexo,onReenviar,obterUrlAudio,janela=JANELA_MENSAGENS,mostrarOrigem=false }: PropsMensagens) {
  const todos = useMemo(() => agruparMensagens(c.mensagens.filter(m=>!userId||!m.ocultaPara?.includes(userId))), [c.mensagens, userId]);
  // Menu aberto (id da mensagem): um por vez, aberto pela seta ou pelo botão direito sobre o balão.
  const [menuAberto, setMenuAberto] = useState<string | null>(null);
  const [mostrar, setMostrar] = useState(janela);
  const ocultas = Math.max(0, todos.length - mostrar);
  const itens = ocultas ? todos.slice(ocultas) : todos;
  const porId = useMemo(() => new Map(arquivos.map(a => [a.id, a])), [arquivos]);
  const raiz = useRef<HTMLDivElement>(null);
  const ancora = useRef<{ altura: number; topo: number } | null>(null);
  // Mensagens que já estavam na conversa ao abrir (inclusive as anteriores ainda não desenhadas) entram paradas; só as
  // que chegam ou são enviadas depois ganham a entrada suave (MOTION_GUIDELINES.md; movimento reduzido tratado no CSS).
  const iniciais = useRef<{ conversa: string; ids: Set<string> } | null>(null);
  if (!iniciais.current || iniciais.current.conversa !== c.id) iniciais.current = { conversa: c.id, ids: new Set(c.mensagens.map(m => m.id)) };
  const jaEstavam = iniciais.current.ids;
  const anteriores = () => { const el = raiz.current?.parentElement; if (el) ancora.current = { altura: el.scrollHeight, topo: el.scrollTop }; setMostrar(n => n + JANELA_MENSAGENS); };
  // Mantém na tela a mesma mensagem depois de inserir as anteriores acima (sem pulo na rolagem).
  useLayoutEffect(() => { const el = raiz.current?.parentElement; const a = ancora.current; if (el && a) { el.scrollTop = a.topo + (el.scrollHeight - a.altura); ancora.current = null; } }, [mostrar]);
  useEffect(() => {
    const el = raiz.current?.parentElement; if (!el || !ocultas) return;
    const rolar = () => { if (el.scrollTop < 120 && !ancora.current) anteriores(); };
    el.addEventListener('scroll', rolar, { passive: true });
    return () => el.removeEventListener('scroll', rolar);
  }, [ocultas]);
  return <div ref={raiz} className="space-y-0.5">{ocultas > 0 && <div className="flex justify-center py-2"><button type="button" className="zap-pill text-primary underline-offset-2 hover:underline" onClick={anteriores}>Mostrar {Math.min(ocultas, JANELA_MENSAGENS)} mensagens anteriores</button></div>}{itens.map(({ m, separador, inicio }) => {
    const sep = separador && <div className="flex justify-center py-2"><span className="zap-pill">{separador}</span></div>;
    const nova = !jaEstavam.has(m.id) && 'entrada-suave';
    if (m.de === 'sistema') return <div key={m.id}>{sep}<div data-message="true" className={cn('flex justify-center py-1.5', nova)}><p className="zap-pill max-w-[85%] text-center">{m.texto}{(m.dataHora || m.hora) && <span className="ml-1.5 opacity-80">· {horaMensagem(m)}</span>}</p></div></div>;
    const out = m.de === 'escritorio';
    const audio = ehAudio(m);
    const imagem = !audio && !!m.arquivo && (m.tipo === 'imagem' || /\.(jpe?g|png|webp|heic|gif)$/i.test(m.arquivo));
    const arquivo = porId.get(m.id);
    const status = out ? m.status : undefined;
    const envio = out && !status ? m.envio : undefined;
    // "Enviando" há mais que o prazo de um envio: o servidor caiu no meio. Pode ter chegado; a equipe confere e reenvia.
    const travada = envio?.estado === 'enviando' && Date.now() - Date.parse(envio.reservadoEm ?? '') > ENVIO_EM_ANDAMENTO_MS;
    const meta = <span className="inline-flex items-center gap-1">{m.correcaoDe && <span title="Texto corrigido pela equipe, enviado como mensagem nova no lugar da original">Corrigida</span>}<span>{horaMensagem(m)}</span>{status ? <StatusTique status={status} /> : envio?.estado === 'enviando' && !travada ? <Enviando /> : envio?.estado === 'falhou' || travada ? <AlertCircle role="img" aria-label="Não enviada" className="size-3.5 text-destructive" /> : null}</span>;
    const temMeta = !!(m.dataHora || m.hora || status || envio);
    const emissor = out ? nomeEmissor(m.autor) : undefined;
    if(m.apagadaParaTodos)return <div key={m.id}>{sep}<div data-message="true" className={cn('flex justify-end py-2', nova)}><p className="zap-bubble zap-out px-3 py-2 text-sm italic text-muted-foreground">{m.corrigidaPor ? 'Mensagem apagada (corrigida abaixo)' : 'Mensagem apagada'} <span className="ml-2 text-2xs">{horaMensagem(m)}</span></p></div></div>;
    // Imagem sem legenda: horário vai por cima da foto, como no WhatsApp.
    const metaNaFoto = imagem && !m.texto && !!(m.path ?? arquivo?.path);
    const comMenu = !!onDelete && temMenuMensagem(m);
    // Botão direito abre o menu da mensagem; com texto selecionado fica o menu do navegador (copiar).
    const aoMenuContexto = comMenu ? (e: React.MouseEvent) => { if (window.getSelection()?.toString().trim()) return; e.preventDefault(); setMenuAberto(m.id); } : undefined;
    return <div key={m.id}>{sep}<div data-message="true" className={cn('flex items-start gap-2', out ? 'justify-end' : 'justify-start', inicio ? 'pt-2' : 'pt-0.5', nova)}>
      {!out && (inicio ? <ClienteAvatar nome={c.nome} className="mt-0.5" /> : <span className="w-8 shrink-0" aria-hidden="true" />)}
      <div onContextMenu={aoMenuContexto} className={cn('zap-bubble relative max-w-[78%] break-words text-sm leading-[1.45] lg:max-w-[65%]', imagem ? 'p-1' : 'px-2.5 pb-1.5 pt-1.5', out ? 'zap-out' : 'zap-in', inicio && 'zap-tail')}>
        {comMenu && onDelete && <MenuMensagem m={m} aberto={menuAberto === m.id} onAberto={v => setMenuAberto(v ? m.id : null)} gestor={canDeleteForEveryone} onDelete={onDelete} onEdit={onEdit} />}
        {emissor && <p className={cn('px-0.5 text-xs font-bold', emissor === 'ANNE' ? 'text-primary' : 'text-foreground', imagem && 'px-1.5 pt-0.5')}>{emissor}{mostrarOrigem && <> <RotuloOrigem m={m} /></>}</p>}
        {audio ? <Audio m={m} obterUrl={obterUrlAudio} /> : imagem ? <Imagem m={m} arquivo={arquivo} meta={meta} /> : m.arquivo && <Documento m={m} arquivo={arquivo} />}
        {m.texto && <p className={cn('whitespace-pre-wrap px-0.5', m.arquivo && 'mt-1.5', imagem && 'px-1.5 pb-1')}>{m.texto}<span aria-hidden="true" className="invisible ml-3 inline-block text-2xs">{meta}</span></p>}
        {m.tipoIdentificado && <p className="mt-1 px-0.5 text-xs text-primary">{m.tipoIdentificado}</p>}
        {m.filtroComercial && <p className="mt-1 px-0.5 text-2xs italic text-muted-foreground" title={m.filtroComercial.motivos.join(', ')}>{TEXTO_FILTRO[m.filtroComercial.resultado]}</p>}
        {m.pdfStart && <div className="mt-1 min-w-0 px-0.5 text-2xs"><a href={m.pdfStart.url} target="_blank" rel="noreferrer" className="break-all text-primary underline">PDF em Start · {m.pdfStart.nome}</a><p className="text-muted-foreground">Tipo: {m.pdfStart.tipoDocumento} · Descrição: {m.pdfStart.descricao}</p></div>}
        {m.pendenciaPdf && <p className="mt-1 px-0.5 text-2xs text-pending-foreground">{m.pendenciaPdf}</p>}
        {m.pendenciaDrive && !m.driveUrl && <p className="mt-1 px-0.5 text-2xs text-pending-foreground">{m.pendenciaDrive}</p>}
        {m.erroArquivo && !m.path && <p className="mt-1 px-0.5 text-2xs text-pending-foreground">{m.erroArquivo}</p>}
        {m.confirmarTipo && <p className="mt-1 inline-block rounded-sm border border-pending-border bg-pending px-1.5 text-xs font-medium text-pending-foreground">Confirmar tipo de documento</p>}
        {/* Só anexos guardados pela equipe neste fluxo (Storage + "Start"), ainda sem recibo do canal. */}
        {out && m.arquivo && m.path && m.salvoStart && !m.idExterno && !m.status && <p className="mt-1 flex flex-wrap items-center gap-x-2 px-0.5 text-2xs">
          <span className="rounded-sm border border-pending-border bg-pending px-1.5 font-medium text-pending-foreground">{m.envioAnexo?.falhouEm ? 'Envio não confirmado' : m.envioAnexo?.reservadoEm ? 'Envio em andamento' : 'Guardado (não enviado ao cliente)'}</span>
          {m.envioAnexo?.falhouEm && <span className="text-destructive">O arquivo pode ter chegado ao cliente; confira a conversa no WhatsApp antes de reenviar.</span>}
          {onEnviarAnexo && (!m.envioAnexo?.reservadoEm || !!m.envioAnexo.falhouEm) && <button type="button" className="text-primary underline" onClick={() => onEnviarAnexo(m)}>{m.envioAnexo?.falhouEm ? 'Conferi, enviar de novo' : 'Enviar ao cliente'}</button>}
        </p>}
        {envio?.estado === 'falhou' && <p className="mt-1 flex flex-wrap items-center gap-x-2 px-0.5 text-2xs">
          <span className="text-destructive">Não enviada{envio.ambiguo ? ' · pode ter chegado ao cliente, confira antes' : ''}</span>
          {onReenviar && <button type="button" className="text-primary underline" onClick={() => onReenviar(m)}>{envio.ambiguo ? 'Conferi, enviar de novo' : 'Tentar de novo'}</button>}
        </p>}
        {travada && <p className="mt-1 flex flex-wrap items-center gap-x-2 px-0.5 text-2xs">
          <span className="text-destructive">Envio não confirmado · pode ter chegado ao cliente, confira antes</span>
          {onReenviar && <button type="button" className="text-primary underline" onClick={() => onReenviar({ ...m, envio: { ...m.envio!, ambiguo: true } })}>Conferi, enviar de novo</button>}
        </p>}
        {temMeta && !metaNaFoto && <span className={cn('text-2xs text-[var(--zap-meta)]', m.texto && !m.tipoIdentificado && !m.confirmarTipo ? 'absolute bottom-1 right-2' : cn('mt-1 flex justify-end', imagem && 'px-1.5 pb-0.5'))}>{meta}</span>}
      </div>
    </div></div>;
  })}</div>;
});
