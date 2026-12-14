import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pencil, Trash2, AlertCircle, UserRound } from 'lucide-react';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from '@/components/ui/dropdown-menu';
import { mensagemDaEquipe, motivoNaoApagaParaTodos, motivoNaoEdita, temMenuMensagem } from '@/lib/atendimento/apagar-mensagem';
import { APAGADA_PELO_WHATSAPP, textoMensagemApagada } from '@/lib/atendimento/exclusao-whatsapp';
import { cn } from '@/lib/utils';
import { agruparMensagens, horaMensagem, rotuloStatus } from '@/lib/atendimento';
import { readFile } from '@/lib/office-store';
import type { CaseFile } from '@/lib/office';
import type { Conversa, Mensagem, StatusMensagem } from '@/lib/mock-data';
import { Button } from '@/components/ui/button';
import { RotuloOrigem } from './anne-secretaria';
import { textoFiltroComercial } from '@/lib/atendimento/filtro-comercial';
import { ENVIO_EM_ANDAMENTO_MS } from '@/lib/atendimento/envio-equipe';
import { duracaoAudio, duracaoDaMensagem, ehAudio, marcacaoDeAnexo, motivoNaoBuscaAudioEscritorio } from '@/lib/atendimento/audio';
import { PlayerAudio, type FonteAudio } from './audio-player';
import { DocumentoConversa, ImagemConversa, TentarGuardarDeNovo } from './arquivo-conversa';
import { arquivoChegando, motivoNaoGuardaDeNovo } from '@/lib/atendimento/arquivo-conversa';
import { codigoVersao } from '@/lib/treinamento';

// Conversa no padrão visual do WhatsApp: balões com "rabinho" no início de cada bloco, horário e status dentro do
// balão, separador de dia, foto (ou iniciais) do cliente ao lado das mensagens dele, imagens como foto e documentos
// que abrem em prévia. O status só mostra o que o canal confirmou (ver statusDoEnvio/avancarStatus).

// Tons definidos no design system (src/styles.css, --avatar-1 a --avatar-8).
const CORES = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `var(--avatar-${n})`);
const corDoNome = (nome: string) => CORES[[...nome].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % CORES.length]!;
// Só palavras que começam com letra: "439 – Tinia Regina" vira "TR"; um número (contato não salvo) não tem iniciais.
const iniciais = (n: string) => n.split(/\s+/).filter(p => /^\p{L}/u.test(p)).slice(0, 2).map(p => [...p][0] ?? '').join('').toLocaleUpperCase('pt-BR');

export function ClienteAvatar({ nome, foto, className }: { nome: string; foto?: string | undefined; className?: string }) {
  const [falhou, setFalhou] = useState('');
  if (foto && falhou !== foto) return <img src={foto} alt="" onError={() => setFalhou(foto)} referrerPolicy="no-referrer" className={cn('size-8 shrink-0 rounded-full object-cover', className)} />;
  const letras = iniciais(nome);
  // Contato não salvo aparece pelo número (10/12/2026): avatar genérico, como no WhatsApp.
  return <span aria-hidden="true" style={{ backgroundColor: corDoNome(nome) }} className={cn('flex size-8 shrink-0 select-none items-center justify-center rounded-full text-2xs font-semibold text-avatar-ink', className)}>{letras || <UserRound className="size-[55%]" />}</span>;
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
type PropsMensagens = { c: Conversa; /** Nome de exibição do contato (salvo na agenda ou número) e foto, para o avatar ao lado dos balões. */nomeCliente?: string | undefined; fotoCliente?: string | undefined; arquivos?: CaseFile[] | undefined;userId?:string;/** Advogada sênior ou administrador: apagar para todos e editar. */canDeleteForEveryone?:boolean;onDelete?:(m:Mensagem,paraTodos:boolean)=>void;/** Editar mensagem de texto da equipe (abre o texto no campo de resposta). */onEdit?:(m:Mensagem)=>void;onEnviarAnexo?:(m:Mensagem)=>void;onReenviar?:(m:Mensagem)=>void;/** URL assinada curta para tocar um áudio (o servidor confere o acesso). */obterUrlAudio?:(m:Mensagem)=>Promise<string>;/** Busca de novo no WhatsApp um arquivo do cliente que não foi guardado. */onGuardarDeNovo?:(m:Mensagem)=>Promise<unknown>;/** Busca no WhatsApp o áudio mandado pelo celular do escritório que ficou sem arquivo. */onBuscarAudio?:(m:Mensagem)=>Promise<unknown>;janela?:number;/** Secretaria digital: rótulo interno Anne / Automação / Equipe. */mostrarOrigem?:boolean };

// memo: digitar no campo de texto não redesenha a conversa (as props só mudam quando a conversa muda).
export const ChatMessages = memo(function ChatMessages({ c, nomeCliente, fotoCliente, arquivos = [],userId,canDeleteForEveryone=false,onDelete,onEdit,onEnviarAnexo,onReenviar,obterUrlAudio,onGuardarDeNovo,onBuscarAudio,janela=JANELA_MENSAGENS,mostrarOrigem=false }: PropsMensagens) {
  const todos = useMemo(() => agruparMensagens(c.mensagens.filter(m=>!userId||!m.ocultaPara?.includes(userId))), [c.mensagens, userId]);
  // Menu aberto (id da mensagem): um por vez, aberto pela seta ou pelo botão direito sobre o balão.
  const [menuAberto, setMenuAberto] = useState<string | null>(null);
  const [mostrar, setMostrar] = useState(janela);
  const ocultas = Math.max(0, todos.length - mostrar);
  const itens = ocultas ? todos.slice(ocultas) : todos;
  // Registro do arquivo (tamanho e tipo): pelo id da mensagem (anexo da equipe) ou pelo caminho (arquivo recebido).
  const porId = useMemo(() => new Map(arquivos.flatMap(a => [[a.id, a], [a.path, a]] as const)), [arquivos]);
  const raiz = useRef<HTMLDivElement>(null);
  const ancora = useRef<{ altura: number; topo: number } | null>(null);
  // Mensagens aparecem paradas, inclusive as que chegam com a conversa aberta: nada se move a cada mensagem nova nem a
  // cada atualização (padrão de movimento de 12/12/2026, docs/MOVIMENTO_2026-12-12.md).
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
    if (m.de === 'sistema') return <div key={m.id}>{sep}<div data-message="true" className={'flex justify-center py-1.5'}><p className="zap-pill max-w-[85%] text-center">{m.texto}{(m.dataHora || m.hora) && <span className="ml-1.5 opacity-80">· {horaMensagem(m)}</span>}</p></div></div>;
    const out = m.de === 'escritorio';
    const audio = ehAudio(m);
    // No balão do áudio o player já diz o que é: "[áudio]" e "[arquivo enviado pelo celular do escritório]" não aparecem.
    const texto = audio && marcacaoDeAnexo(m.texto) ? '' : m.texto;
    // Áudio do escritório sem arquivo (celular ou importado) e anexo antigo do celular: busca no WhatsApp. O áudio que
    // acabou de chegar fica sem o botão por 2 minutos, enquanto o servidor ainda o guarda.
    const recente = audio && !m.erroArquivo && Date.now() - Date.parse(m.dataHora ?? '') < 2 * 60000;
    const buscaAudio = !!onBuscarAudio && out && !recente && motivoNaoBuscaAudioEscritorio(m) === null;
    // Arquivo do cliente sem original (14/12/2026): com falha gravada ou sem motivo nenhum (foto que ficou só com
    // "[imagem recebido pelo WhatsApp]"), sempre há como buscar no WhatsApp, menos nos 2 min em que a chegada guarda.
    const buscaArquivo = !!onGuardarDeNovo && motivoNaoGuardaDeNovo(m) === null && !arquivoChegando(m);
    const imagem = !audio && !!m.arquivo && (m.tipo === 'imagem' || /\.(jpe?g|png|webp|heic|gif)$/i.test(m.arquivo));
    const arquivo = porId.get(m.id) ?? (m.path ? porId.get(m.path) : undefined);
    const status = out ? m.status : undefined;
    const envio = out && !status ? m.envio : undefined;
    // "Enviando" há mais que o prazo de um envio: o servidor caiu no meio. Pode ter chegado; a equipe confere e reenvia.
    const travada = envio?.estado === 'enviando' && Date.now() - Date.parse(envio.reservadoEm ?? '') > ENVIO_EM_ANDAMENTO_MS;
    const meta = <span className="inline-flex items-center gap-1">{m.correcaoDe && <span title="Texto corrigido pela equipe, enviado como mensagem nova no lugar da original">Corrigida</span>}<span>{horaMensagem(m)}</span>{status ? <StatusTique status={status} /> : envio?.estado === 'enviando' && !travada ? <Enviando /> : envio?.estado === 'falhou' || travada ? <AlertCircle role="img" aria-label="Não enviada" className="size-3.5 text-destructive" /> : null}</span>;
    const temMeta = !!(m.dataHora || m.hora || status || envio);
    const emissor = out ? nomeEmissor(m.autor) : undefined;
    // Apagada para todos (no WhatsApp ou aqui): fica no mesmo lugar, do mesmo lado, com remetente e horário, como no
    // WhatsApp. O texto original continua guardado, mas não aparece (11/12/2026).
    const origemApagada = m.apagadaParaTodos?.por === APAGADA_PELO_WHATSAPP ? 'Apagada para todos no WhatsApp' : 'Apagada para todos pelo MANAGER ADV';
    if (m.apagadaParaTodos) return <div key={m.id}>{sep}<div data-message="true" data-apagada="true" className={cn('flex items-start gap-2', out ? 'justify-end' : 'justify-start', inicio ? 'pt-2' : 'pt-0.5')}>
      {!out && (inicio ? <ClienteAvatar nome={nomeCliente ?? c.nome} foto={fotoCliente} className="mt-0.5" /> : <span className="w-8 shrink-0" aria-hidden="true" />)}
      <div title={origemApagada} className={cn('zap-bubble relative max-w-[78%] break-words px-2.5 pb-1.5 pt-1.5 text-sm leading-[1.45] lg:max-w-[65%]', out ? 'zap-out' : 'zap-in', inicio && 'zap-tail')}>
        {emissor && <p className={cn('px-0.5 text-xs font-bold', emissor === 'ANNE' ? 'text-primary' : 'text-foreground')}>{emissor}</p>}
        <p className="px-0.5 italic text-muted-foreground">{textoMensagemApagada(m)}<span className="sr-only">. {origemApagada}.</span><span className="ml-3 inline-block text-2xs not-italic text-[var(--zap-meta)]">{horaMensagem(m)}</span></p>
      </div>
    </div></div>;
    // Imagem sem legenda: horário vai por cima da foto, como no WhatsApp.
    const metaNaFoto = imagem && !m.texto && !!(m.path ?? arquivo?.path);
    const comMenu = !!onDelete && temMenuMensagem(m);
    // Botão direito abre o menu da mensagem; com texto selecionado fica o menu do navegador (copiar).
    const aoMenuContexto = comMenu ? (e: React.MouseEvent) => { if (window.getSelection()?.toString().trim()) return; e.preventDefault(); setMenuAberto(m.id); } : undefined;
    return <div key={m.id}>{sep}<div data-message="true" className={cn('flex items-start gap-2', out ? 'justify-end' : 'justify-start', inicio ? 'pt-2' : 'pt-0.5')}>
      {!out && (inicio ? <ClienteAvatar nome={nomeCliente ?? c.nome} foto={fotoCliente} className="mt-0.5" /> : <span className="w-8 shrink-0" aria-hidden="true" />)}
      <div onContextMenu={aoMenuContexto} className={cn('zap-bubble relative max-w-[78%] break-words text-sm leading-[1.45] lg:max-w-[65%]', imagem ? 'p-1' : 'px-2.5 pb-1.5 pt-1.5', out ? 'zap-out' : 'zap-in', inicio && 'zap-tail')}>
        {comMenu && onDelete && <MenuMensagem m={m} aberto={menuAberto === m.id} onAberto={v => setMenuAberto(v ? m.id : null)} gestor={canDeleteForEveryone} onDelete={onDelete} onEdit={onEdit} />}
        {emissor && <p title={m.geracaoIA ? `Resposta do modelo ${m.geracaoIA.modelo}, treinamento ${codigoVersao(m.geracaoIA.treinamento)}` : undefined} className={cn('px-0.5 text-xs font-bold', emissor === 'ANNE' ? 'text-primary' : 'text-foreground', imagem && 'px-1.5 pt-0.5')}>{emissor}{mostrarOrigem && <> <RotuloOrigem m={m} /></>}</p>}
        {audio ? <Audio m={m} obterUrl={obterUrlAudio} /> : imagem ? <ImagemConversa m={m} arquivo={arquivo} meta={meta} /> : m.arquivo && <DocumentoConversa m={m} arquivo={arquivo} />}
        {texto && <p className={cn('whitespace-pre-wrap px-0.5', m.arquivo && 'mt-1.5', imagem && 'px-1.5 pb-1')}>{texto}<span aria-hidden="true" className="invisible ml-3 inline-block text-2xs">{meta}</span></p>}
        {m.tipoIdentificado && <p className="mt-1 px-0.5 text-xs text-primary">{m.tipoIdentificado}</p>}
        {m.filtroComercial && <p className="mt-1 px-0.5 text-2xs italic text-muted-foreground" title={m.filtroComercial.motivos.join(', ')}>{textoFiltroComercial(m.filtroComercial)}</p>}
        {m.pdfStart && <div className="mt-1 min-w-0 px-0.5 text-2xs"><a href={m.pdfStart.url} target="_blank" rel="noreferrer" className="break-all text-primary underline">PDF em Start · {m.pdfStart.nome}</a><p className="text-muted-foreground">Tipo: {m.pdfStart.tipoDocumento} · Descrição: {m.pdfStart.descricao}</p></div>}
        {m.pendenciaPdf && <p className="mt-1 px-0.5 text-2xs text-pending-foreground">{m.pendenciaPdf}</p>}
        {m.pendenciaDrive && !m.driveUrl && <p className="mt-1 px-0.5 text-2xs text-pending-foreground">{m.pendenciaDrive}</p>}
        {(m.erroArquivo && !m.path || buscaAudio || buscaArquivo) && <div className={cn('mt-1 px-0.5 text-2xs text-pending-foreground', imagem && 'px-1.5')}>{m.erroArquivo && !m.path && <p>{m.erroArquivo}</p>}{buscaArquivo && onGuardarDeNovo && (m.erroArquivo
            ? <TentarGuardarDeNovo m={m} onTentar={onGuardarDeNovo} />
            : <TentarGuardarDeNovo m={m} onTentar={onGuardarDeNovo} rotulo="Buscar no WhatsApp" dica="Busca o arquivo de novo na conversa do cliente no WhatsApp e guarda no MANAGER ADV, para abrir e baixar aqui. Nada é enviado ao cliente." />)}
          {buscaAudio && onBuscarAudio && (audio
            ? <TentarGuardarDeNovo m={m} onTentar={onBuscarAudio} buscandoTexto="Buscando o áudio no WhatsApp…" />
            : <TentarGuardarDeNovo m={m} onTentar={onBuscarAudio} rotulo="Buscar áudio no WhatsApp" buscandoTexto="Buscando no WhatsApp…" dica="Se esta mensagem for um áudio, ele fica guardado para ouvir aqui. Foto, vídeo e documento continuam só no celular do escritório." />)}</div>}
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
        {temMeta && !metaNaFoto && <span className={cn('text-2xs text-[var(--zap-meta)]', texto && !buscaAudio && !buscaArquivo && !(m.erroArquivo && !m.path) && !m.tipoIdentificado && !m.confirmarTipo ? 'absolute bottom-1 right-2' : cn('mt-1 flex justify-end', imagem && 'px-1.5 pb-0.5'))}>{meta}</span>}
      </div>
    </div></div>;
  })}</div>;
});
