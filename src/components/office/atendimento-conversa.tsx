// Atendimento: a conversa aberta (cabeçalho, mensagens, compositor, painel do cliente e ações).
// Saiu de src/routes/_authenticated/atendimento.tsx na divisão do arquivo (A48, 09/12/2026), sem mudança de código;
// a rota continua montando a lista e abrindo a conversa por aqui.
import { ultimaRecebida } from '@/lib/atendimento/conversation-order';
import { alterarNoCache, recarregarConversa } from '@/lib/atendimento/cache-casos';
import { registrarMedida } from '@/lib/atendimento/medicoes';
import { conferirCadastroProjuris } from '@/lib/projuris-conversa.functions';
import { textoConferenciaCadastro } from '@/lib/projuris/conferencia';
import { Handshake, Pencil, Trash2 } from 'lucide-react';
import { consultarDadosMensagem } from '@/lib/atendimento/quick-reply-calendar.functions';
import { useCalendarQuickReply } from '@/hooks/use-calendar-quick-reply';
import { pastaCliente, tratoFeitoOficial, comDocumentosBase, avisoProducao } from '@/lib/atendimento/trato-feito';
import { pastaDrivePendente } from '@/lib/atendimento/arquivos-drive';
import { lerBiblioteca } from '@/lib/atendimento/biblioteca/renderizar';
import { nomeVerificado } from '@/lib/atendimento/biblioteca/selecao';
import { nomeSalvoContato, type NomeContatoWhatsApp } from '@/lib/atendimento/nomes-contatos';
import { nomeParaCliente, primeiroNome } from '@/lib/atendimento/nome-cliente';
import { Link } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { enfileirarEnvio, reenviarMensagem, resolverPendentes, usePendentes, type ResultadoEnvioEquipe } from '@/lib/atendimento/fila-envio';
import { comPendentes, pendentesResolvidos, type MensagemPendente } from '@/lib/atendimento/sincronizacao';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { ArrowLeft, Paperclip, Send, Video, Sparkles, Loader2, Zap, ListChecks, ArrowRight, X, MoreHorizontal, ChevronDown, PanelRight, PanelRightClose, AlertTriangle, PauseCircle, Banknote, CheckCircle2, Check, Signpost } from 'lucide-react';
import { AlcaLargura } from '@/components/ui/resizable';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { PIPELINE, type Conversa, type Mensagem } from '@/lib/mock-data';
import { n8n } from '@/services/integracoes';
import { executar } from '@/lib/executar';
import { needsReply, nextStep, newMessage, programmed, defaultAutomations, mensagemPermitida, statusDoEnvio, type AIMode } from '@/lib/atendimento';
import { atendimentoAI } from '@/lib/atendimento.functions';
import { lerConfigCanal, enviarAnexoCanal, enviarAudioEquipe, enviarMensagemEquipe } from '@/lib/atendimento/envio.functions';
import { urlAudioConversa } from '@/lib/atendimento/audio.functions';
import { guardarArquivoDeNovo } from '@/lib/atendimento/arquivo-recebido.functions';
import { guardarAudioEscritorioDeNovo } from '@/lib/atendimento/audio-celular.functions';
import { ConfirmarTratoFeito } from '@/components/office/confirmar-trato-feito';
import { BUCKET_AUDIO, caminhoAudioEquipe } from '@/lib/atendimento/audio';
import { GravadorAudio, type AudioGravado } from '@/components/office/gravador-audio';
import { SeletorEmoji } from '@/components/office/seletor-emoji';
import { controlarAnaConversa } from '@/lib/atendimento/ana-control.functions';
import { confirmarPagamentoFunil } from '@/lib/atendimento/funil-internacional.functions';
import { consultaAprovacao, useOffice } from '@/hooks/use-office';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { supabase } from '@/integrations/supabase/client';
import { AgendaRapida } from '@/components/office/agenda-rapida';
import { AttendanceActions, actionLabels, type AttendanceAction } from '@/components/office/attendance-actions';
import { Automations } from '@/components/office/automations';
import { AnneModoSelector, AnneSecretariaPainel } from '@/components/office/anne-secretaria';
import { lerConfigSecretaria } from '@/lib/atendimento/secretaria/config';
import { PipelineSync } from '@/components/office/pipeline-sync';
import { saveFile, donoDoCaso } from '@/lib/office-store';
import { analisarAnexoSalvo } from '@/lib/documentos.functions';
import { criarPastaDrive, sincronizarDriveCaso } from '@/lib/drive.functions';
import { AttendanceAvisos } from '@/components/office/attendance-avisos';
import { EncaminhamentoAdvogado } from '@/components/office/encaminhamento-advogado';
import { registrarAviso, resolverAviso } from '@/lib/atendimento/avisos-equipe';
import { mergeReplies, suggestedReplies, fillReply, pendingFields, searchReplies, upsertReply, removeReply, restoreDefault, emptySaved, type QuickReply, type SavedReplies } from '@/lib/respostas-prontas';
import { QuickReplyBar, QuickReplyPanel, QuickReplyEditor, SlashList, type SlashItem } from '@/components/office/quick-replies';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Progress } from '@/components/ui/progress';
import { Hint, AttendanceMenu, AttendanceDetails } from '@/components/office/attendance-presentation';
import { etiquetaConversa, etiquetasAcao } from '@/lib/atendimento/intake-rules';
import { ChatMessages, ClienteAvatar } from '@/components/office/chat-messages';
import { ProcessReviews, VinculoPendente } from '@/components/office/process-reviews';
import { CentroAvisos } from '@/components/office/centro-avisos';
import { apagarMensagemAgente, corrigirMensagemEquipe } from '@/lib/atendimento/apagar-mensagem.functions';
import { useMensagensApagadas } from '@/hooks/use-mensagens-apagadas';
import { useArquivosSemOriginal } from '@/hooks/use-arquivos-sem-original';
import { anexoGuardadoSemEnvio, problemaTextoEdicao } from '@/lib/atendimento/apagar-mensagem';
import { NOME_ANEXO_MAX, nomeFinalAnexo, problemaNomeAnexo, separarNomeArquivo } from '@/lib/atendimento/nome-anexo';
import { lerPreferencia, guardarPreferencia, noCelular } from '@/components/office/atendimento-preferencias';

// Centro de avisos: "Notícias processuais" aparece para sênior/admin mesmo sem pedido; só conta com pedido a revisar ou erro.
const contaComoAviso=(faixa:Element)=>faixa.getAttribute('aria-label')!=='Revisão de notícias processuais'||!!faixa.querySelector('button,[role="alert"]');
export function Chat({c,nomeExibicao,contato,conversas,save,next,onLarguraPainel,onVoltar}:{c:Conversa;nomeExibicao:string;/** Registro do número na agenda do WhatsApp do escritório (nome salvo, foto). */contato?:NomeContatoWhatsApp|undefined;conversas:Conversa[];save:(c:Conversa,baseline?:Conversa)=>Promise<void>;next:()=>void;onLarguraPainel:(px:number|null,final:boolean)=>void;/** Celular: volta para a lista de conversas. */onVoltar:()=>void}){
 // Nome para falar com o cliente (10/12/2026): fonte confiável (registro, ProJuris, nome informado, parte de nome de
 // pessoa do nome salvo na agenda, nome do caso que não veio do perfil) ou nenhum; nunca o perfil nem códigos da agenda.
 const nomeCliente=useMemo(()=>nomeParaCliente(c,nomeSalvoContato(contato)),[c,contato]);
 const confirmarPagamento=useServerFn(confirmarPagamentoFunil);const controleAna=useServerFn(controlarAnaConversa);const controlar=async(estado:'ativa'|'humana'|'pausada')=>{await executar('Controle da Anne',async()=>{await controleAna({data:{conversaId:c.id,estado}});await recarregarConversa(qc,c.id);});};
 const apagar=useServerFn(apagarMensagemAgente);const [excluir,setExcluir]=useState<{m:Mensagem;paraTodos:boolean}|null>(null);const [apagando,setApagando]=useState(false);
 const o=useOffice();const {user}=AuthRoute.useRouteContext();const [text,setText]=useState('');const [action,setAction]=useState<AttendanceAction|null>(null);const [suggestion,setSuggestion]=useState(c.iaRetida??'');const [alerts,setAlerts]=useState<string[]>(c.iaRetida?['Tema proibido']:[]);const [busy,setBusy]=useState(false);const [summary,setSummary]=useState('');const [showQuick,setShowQuick]=useState(false);const [panelOpen,setPanelOpen]=useState(false);const [painelLargo,setPainelLargo]=useState(()=>lerPreferencia('atendimento-painel-detalhes')!=='oculto');const [narrow,setNarrow]=useState(false);const [panelTab,setPanelTab]=useState('cliente');const [automationsOpen,setAutomationsOpen]=useState(false);const [expandedSuggestion,setExpandedSuggestion]=useState(false);
 // Painel de detalhes: a partir de 1024px é a terceira coluna (mostrar/ocultar pelo cabeçalho, escolha guardada); abaixo
 // disso é uma gaveta que só abre sozinha se o usuário não a fechou da última vez. No celular ela nunca abre sozinha:
 // a conversa ocupa a tela e a gaveta abre pelo botão de detalhes do cabeçalho.
 useEffect(()=>{const media=window.matchMedia('(max-width: 1023px)');setPanelOpen(media.matches&&!noCelular()&&lerPreferencia('manager-adv-attendance-panel')!=='closed');const update=()=>setNarrow(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
 const [quickIndex,setQuickIndex]=useState(0);const [showMore,setShowMore]=useState(false);const [checklistWarning,setChecklistWarning]=useState(false);const [statusConfirm,setStatusConfirm]=useState(false);const [tratoPrevia,setTratoPrevia]=useState<string|null>(null);const file=useRef<HTMLInputElement>(null);const ai=useServerFn(atendimentoAI);const analyze=useServerFn(analisarAnexoSalvo);const qc=useQueryClient();const lastAI=useRef('');const jobsBusy=useRef(false);const a=o.state?.automations??defaultAutomations;const mode=c.modoIA??a.modoIA;const secretariaOn=lerConfigSecretaria((o.state as {secretaria?:unknown}|undefined)?.secretaria).ativa;
 const {data:roles=[]}=useQuery({queryKey:['attendance-roles',user.id],queryFn:async()=>{const r=await supabase.from('user_roles').select('role').eq('user_id',user.id);if(r.error)throw r.error;return r.data.map(r=>r.role);}});const canEdit=roles.some(r=>r==='admin'||r==='advogada_senior');
 const readCanal=useServerFn(lerConfigCanal);const {data:canalData}=useQuery({queryKey:['canal-config'],queryFn:()=>readCanal()});const fonteAgente=canalData?.config.fonte_sugestoes==='agente';
 useEffect(()=>{setSuggestion(c.iaRetida??'');setAlerts(c.iaRetida?[c.agenteAna?.motivo||'Revisão humana']:[]);/* Só a resposta retida muda a sugestão: o motivo da Anne mudava a cada mensagem processada e apagava a sugestão pedida à mão. */},[c.iaRetida]);
 const latest=useRef(c);useEffect(()=>{latest.current=c;},[c]);
 const messagesViewport=useRef<HTMLDivElement>(null);const follow=useRef(true);const firstScroll=useRef(true);const readBusy=useRef(false);
 // Conversa exibida = servidor + mensagens da equipe ainda a caminho (sem duplicar quando o servidor grava).
 const pendentes=usePendentes(c.id);const exibida=useMemo(()=>comPendentes(c,pendentes),[c,pendentes]);
 useEffect(()=>{resolverPendentes(pendentesResolvidos(c,pendentes));},[c,pendentes]);
 const messageKey=`${exibida.mensagens.length}|${exibida.mensagens.at(-1)?.id??''}`;
 // Botão "ir para a última mensagem": longe = a pessoa subiu mais de 240px; novas = mensagens do cliente que chegaram
 // depois da última que estava na tela (só conta o que entra no fim; carregar mensagens antigas no topo não conta).
 const [longe,setLonge]=useState(false);const [novas,setNovas]=useState(0);const ultimaVista=useRef(exibida.mensagens.at(-1)?.id);
 // Só a chegada de mensagem (messageKey) dispara a contagem; reler a lista a cada render recontaria as mesmas.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 useEffect(()=>{const lista=exibida.mensagens;const ultima=lista.at(-1)?.id;const anterior=ultimaVista.current;ultimaVista.current=ultima;if(!anterior||ultima===anterior)return;if(follow.current){setNovas(0);return;}const i=lista.findIndex(m=>m.id===anterior);if(i<0)return;const chegaram=lista.slice(i+1).filter(m=>m.de==='cliente').length;if(chegaram)setNovas(n=>n+chegaram);},[messageKey]);
 const markVisibleRead=async()=>{if(readBusy.current||document.visibilityState!=='visible'||!follow.current)return;const cur=latest.current;const seen=ultimaRecebida(cur);if(!seen||Date.parse(seen)<=Date.parse(cur.lidoAte??'1970-01-01'))return;readBusy.current=true;try{await save({...cur,lidoAte:seen},cur);}catch{/* Marcar como lida falhou: nada a avisar; tenta de novo na próxima mensagem. */}finally{readBusy.current=false;}};
 useEffect(()=>{const el=messagesViewport.current;if(!el)return;if(firstScroll.current||follow.current){el.scrollTop=el.scrollHeight;firstScroll.current=false;void markVisibleRead();}},[messageKey]);
 // Quem está no fim da conversa continua no fim quando a área muda de tamanho (aviso que aparece logo depois de abrir,
 // sugestão da IA, campo de texto que cresce, imagem que termina de carregar). Quem subiu para ler não é movido.
 useEffect(()=>{const el=messagesViewport.current;if(!el||typeof ResizeObserver==='undefined')return;const ro=new ResizeObserver(()=>{if(follow.current&&el.scrollHeight-el.scrollTop-el.clientHeight>1)el.scrollTop=el.scrollHeight;});ro.observe(el);if(el.firstElementChild)ro.observe(el.firstElementChild);return()=>ro.disconnect();},[]);

 const {data:meuNome}=useQuery({queryKey:['perfil-nome',user.id],queryFn:async()=>{const r=await supabase.from('profiles').select('nome').eq('id',user.id).maybeSingle();return r.data?.nome||user.email||'Atendente';}});
 // Envio otimista: a mensagem aparece na hora, o campo fica livre e a fila manda em ordem (uma chamada ao servidor,
 // que reserva, envia e grava o recibo). Nada de recarregar a conversa ou a lista depois.
 const enviarEquipe=useServerFn(enviarMensagemEquipe);
 const executarEnvio=async(p:MensagemPendente,conferido:boolean):Promise<ResultadoEnvioEquipe>=>{const t0=performance.now();const r=await enviarEquipe({data:{conversaId:p.conversaId,mensagemId:p.id,texto:p.texto,...(p.autor==='IA (automático)'?{automatico:true}:{}),...(conferido?{reenvioConferido:true}:{})}});registrarMedida(r.ok?'envio.ateRecibo':'envio.falha',performance.now()-t0);if(r.ok&&r.mensagem){const m=r.mensagem as Mensagem;alterarNoCache(qc,p.conversaId,x=>({...x,iaRetida:undefined,mensagens:x.mensagens.some(y=>y.id===m.id)?x.mensagens.map(y=>y.id===m.id?m:y):[...x.mensagens,m]}));}if(!r.ok)toast.error(r.erro);return r;};
 const execRef=useRef(executarEnvio);execRef.current=executarEnvio;
 // Mensagens de voz (07/12/2026): a tela toca por URL assinada curta pedida ao servidor (que confere o acesso) e envia
 // gravando primeiro no armazenamento privado do caso; o servidor confere o arquivo, reserva, envia pelas mesmas regras
 // do texto e grava o recibo. Falha depois da reserva fica na conversa ("Não enviada" com nova tentativa).
 const urlAudioFn=useServerFn(urlAudioConversa);const urlAudioRef=useRef(urlAudioFn);urlAudioRef.current=urlAudioFn;
 const obterUrlAudio=useCallback(async(m:Mensagem)=>(await urlAudioRef.current({data:{conversaId:c.id,mensagemId:m.id}})).url,[c.id]);
 /* Arquivo do cliente que não foi guardado: o servidor busca de novo no WhatsApp pelo id da mensagem (08/12/2026). */
 const guardarDeNovoFn=useServerFn(guardarArquivoDeNovo);const guardarDeNovoRef=useRef(guardarDeNovoFn);guardarDeNovoRef.current=guardarDeNovoFn;
 const guardarDeNovo=useCallback(async(m:Mensagem)=>{try{const r=await guardarDeNovoRef.current({data:{conversaId:c.id,mensagemId:m.id}});toast.success('Arquivo guardado: '+r.nome);}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível guardar o arquivo. Tente de novo.');}await recarregarConversa(qc,c.id).catch(()=>undefined);},[c.id,qc]);
 /* Áudio mandado pelo celular do escritório sem arquivo (10/12/2026): o servidor busca no WhatsApp pelo id da mensagem. */
 const buscarAudioFn=useServerFn(guardarAudioEscritorioDeNovo);const buscarAudioRef=useRef(buscarAudioFn);buscarAudioRef.current=buscarAudioFn;
 const buscarAudio=useCallback(async(m:Mensagem)=>{try{await buscarAudioRef.current({data:{conversaId:c.id,mensagemId:m.id}});toast.success('Áudio guardado. Já dá para ouvir na conversa.');}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível buscar o áudio. Tente de novo.');}await recarregarConversa(qc,c.id).catch(()=>undefined);},[c.id,qc]);
 const enviarAudioFn=useServerFn(enviarAudioEquipe);const [gravandoAudio,setGravandoAudio]=useState(false);
 const executarAudio=async(p:{id:string;path:string},conferido:boolean):Promise<boolean>=>{follow.current=true;const r=await enviarAudioFn({data:{conversaId:c.id,mensagemId:p.id,path:p.path,...(conferido?{reenvioConferido:true}:{})}}).catch((e:unknown)=>({ok:false as const,erro:e instanceof Error?e.message:'Sem resposta do servidor. O áudio pode ter saído; confira a conversa antes de reenviar.',ambiguo:true}));if(r.ok&&r.mensagem){const m=r.mensagem as Mensagem;alterarNoCache(qc,c.id,x=>({...x,iaRetida:undefined,mensagens:x.mensagens.some(y=>y.id===m.id)?x.mensagens.map(y=>y.id===m.id?m:y):[...x.mensagens,m]}));if(m.status==='simulada')toast.info('WhatsApp desligado: áudio registrado como simulado; nada saiu do sistema.');return true;}if(!r.ok)toast.error(r.erro);const atual=await recarregarConversa(qc,c.id).catch(()=>undefined);/* Reservado (enviado, com falha registrada ou incerto): já está na conversa e o gravador fecha. */return !!atual?.mensagens.some(m=>m.id===p.id);};
 const enviarAudioRef=useRef(executarAudio);enviarAudioRef.current=executarAudio;
 const enviarAudio=async(a:AudioGravado):Promise<boolean>=>{const path=caminhoAudioEquipe(await donoDoCaso(c.id,user.id),c.id);const up=await supabase.storage.from(BUCKET_AUDIO).upload(path,new Blob([a.bytes as BlobPart],{type:'audio/ogg'}),{upsert:false,contentType:'audio/ogg'}).catch(()=>({error:true}));if(up.error){toast.error('Não foi possível guardar o áudio no caso. Nada foi enviado; tente de novo.');return false;}return executarAudio({id:crypto.randomUUID(),path},false);};
 const send=(t:string,automatic=false)=>{if(!t.trim())return;if(!mensagemPermitida(t)){toast.error('Registre o link do contrato antes de enviar.');return;}const t0=performance.now();follow.current=true;enfileirarEnvio({conversaId:c.id,texto:t,autor:automatic?'IA (automático)':(meuNome||user.email||'Atendente')},(p,conf)=>execRef.current(p,conf));setText('');setSuggestion('');setAlerts([]);registrarMedida('envio.exibicaoLocal',performance.now()-t0);};
 const reenviar=useCallback(async(m:Mensagem)=>{const conferido=!!m.envio?.ambiguo;if(conferido&&!(await confirmar({titulo:'Reenviar a mensagem?',descricao:'O envio anterior pode ter chegado ao cliente. Confirme só se você conferiu a conversa no WhatsApp e a mensagem não chegou.',confirmar:'Conferi, reenviar'})))return;if(m.tipo==='audio'&&m.path){void enviarAudioRef.current({id:m.id,path:m.path},conferido);return;}reenviarMensagem({id:m.id,conversaId:c.id,texto:m.texto,autor:m.autor??'Atendente'},(p,conf)=>execRef.current(p,conf),conferido);},[c.id]);
 const aoApagar=useCallback((m:Mensagem,paraTodos:boolean)=>setExcluir({m,paraTodos}),[]);const aoEnviarAnexo=useCallback((m:Mensagem)=>setAnexoEnviar({m}),[]);
 // Editar mensagem da equipe (07/12/2026): o texto vai para o campo de resposta, a pessoa corrige e confirma numa
 // janela que diz o que acontece de fato (o UltraMsg não edita: a correção sai como mensagem nova e a original é
 // apagada para todos, só com a confirmação do WhatsApp). O rascunho que estava no campo volta ao sair da edição.
 const corrigir=useServerFn(corrigirMensagemEquipe);const [editando,setEditando]=useState<Mensagem|null>(null);const [confirmandoEdicao,setConfirmandoEdicao]=useState(false);const [corrigindo,setCorrigindo]=useState(false);const rascunhoAntes=useRef('');
 // O que a janela de confirmação mostra é exatamente o que vai ao servidor (e não muda enquanto ela fecha).
 const [pedidoEdicao,setPedidoEdicao]=useState<{original:Mensagem;corrigida:string}|null>(null);
 // Janela de apagar: mantém a última mensagem enquanto fecha (antes o título e o texto trocavam na animação).
 const ultimoExcluir=useRef(excluir);if(excluir)ultimoExcluir.current=excluir;const excluirVisivel=excluir??ultimoExcluir.current;
 const aoEditar=useCallback((m:Mensagem)=>{setEditando(atual=>{if(!atual)rascunhoAntes.current=textRef.current?.value??'';return m;});setText(m.texto);requestAnimationFrame(()=>{const el=textRef.current;if(!el)return;el.focus();el.setSelectionRange(el.value.length,el.value.length);});},[]);
 const sairDaEdicao=()=>{setEditando(null);setConfirmandoEdicao(false);setText(rascunhoAntes.current);rascunhoAntes.current='';requestAnimationFrame(()=>textRef.current?.focus());};
 const pedirEdicao=()=>{if(!editando)return;const problema=problemaTextoEdicao(editando.texto,text);if(problema){toast.warning(problema);textRef.current?.focus();return;}setPedidoEdicao({original:editando,corrigida:text.trim()});setConfirmandoEdicao(true);};
 const enviarCorrecao=async()=>{if(!pedidoEdicao||corrigindo)return;setCorrigindo(true);try{const r=await corrigir({data:{conversaId:c.id,mensagemId:pedidoEdicao.original.id,novaId:crypto.randomUUID(),texto:pedidoEdicao.corrigida}});follow.current=true;await recarregarConversa(qc,c.id).catch(()=>undefined);sairDaEdicao();if(!r.ok)toast.error(r.erro);else if(r.originalApagada)toast.success('Mensagem corrigida. O WhatsApp confirmou a exclusão da original.');else toast.warning(r.erro??'A correção foi enviada, mas a original não foi apagada.');}catch(e){/* Recusa antes de qualquer envio: nada mudou; a edição continua aberta. */setConfirmandoEdicao(false);toast.error(e instanceof Error?e.message:'Não foi possível editar a mensagem.');}finally{setCorrigindo(false);}};
 const suggest=async(auto=false)=>{setBusy(true);await executar('Sugerir resposta com IA',async()=>{const current=latest.current;const last=current.mensagens.at(-1);if(auto&&last)await save({...current,mensagens:current.mensagens.map(m=>m.id===last.id?{...m,iaProcessada:true}:m)});const r=await ai({data:{casoId:c.id,kind:'resposta'}});setSuggestion(r.texto);setAlerts(r.alertas);if(auto&&r.alertas.length){await save({...latest.current,iaRetida:r.texto});}else if(auto){await send(r.texto,true);}});setBusy(false);};
 useEffect(()=>{const m=c.mensagens.at(-1);if(!canalData||canalData.config.canal_ativo!=='desligado'||!o.state||mode==='Desligada'||!m?.dataHora||m.de!=='cliente'||m.iaProcessada||!needsReply(c)||lastAI.current===m.id)return;lastAI.current=m.id;void suggest(mode==='Automática');},[c.mensagens.at(-1)?.id,mode,!!o.state,canalData?.config.canal_ativo]);
 // Lembretes de contrato, faltantes e confirmação da consulta rodam no servidor (rotinas com segredo); o navegador não envia mais nada sozinho.
 const movement=(o.state?.casos[c.id]?.movements??[]).slice().sort((a,b)=>b.data.localeCompare(a.data))[0];const step=nextStep(c,movement?.texto);const alternarPainel=(abrir:boolean)=>{if(narrow){setPanelOpen(abrir);guardarPreferencia('manager-adv-attendance-panel',abrir?'open':'closed');}else{setPainelLargo(abrir);guardarPreferencia('atendimento-painel-detalhes',abrir?'visivel':'oculto');}};const detalhesVisiveis=narrow?panelOpen:painelLargo;const openProjuris=()=>{setPanelTab('projuris');alternarPainel(true);};
 // Mensagens prontas: biblioteca do usuário, sugestões da etapa e atalho "/".
 const textRef=useRef<HTMLTextAreaElement>(null);const [replyPanel,setReplyPanel]=useState(false);const [editing,setEditing]=useState<QuickReply|null>(null);const [editorOpen,setEditorOpen]=useState(false);const [slashClosed,setSlashClosed]=useState(false);
 const savedReplies:SavedReplies={...emptySaved,...o.state?.respostasProntas};const replies=mergeReplies(savedReplies);const suggested=suggestedReplies(c,replies);
 const saveReplies=(label:string,fn:(s:SavedReplies)=>SavedReplies)=>executar(label,()=>o.save(s=>({...s,respostasProntas:fn({...emptySaved,...s.respostasProntas})})),()=>setEditorOpen(false));
 const insertReply=(r:QuickReply)=>{const filled=fillReply(r.texto,c,nomeCliente);const base=text.startsWith('/')?'':text.trimEnd();const next=base?`${base}\n${filled}`:filled;setText(next);setReplyPanel(false);setSlashClosed(false);requestAnimationFrame(()=>{const el=textRef.current;if(!el)return;el.focus();const field=/\{[^{}\n]{1,40}\}/.exec(next.slice(base.length));const start=field?base.length+field.index:next.length;el.setSelectionRange(start,field?start+field[0].length:next.length);});};
 const loadReplyCalendar=useServerFn(consultarDadosMensagem);
 const calendarReply=useCalendarQuickReply(atalho=>loadReplyCalendar({data:{casoId:c.id,atalho:atalho as 'consulta'|'reagendar'|'confirmar'|'lembreteconsulta'}}),insertReply,aviso=>toast.warning(aviso));
 const pickReply=(r:QuickReply)=>{setReplyPanel(false);setSlashClosed(true);void calendarReply.pick(r);};
 const actionReason=(k:AttendanceAction)=>busy?'Aguarde a ação atual':k==='retorno'&&c.etapa!=='ativo'?'Disponível para cliente ativo':undefined;
 const slashQuery=/^\/(\S*)$/.exec(text)?.[1];const slashOpen=slashQuery!==undefined&&!slashClosed&&!calendarReply.loading;
 const slashItems:SlashItem[]=slashOpen?[...searchReplies(replies,slashQuery).slice(0,6).map(r=>({kind:'reply' as const,key:r.atalho,title:r.titulo,detail:fillReply(r.texto,c,nomeCliente)})),...(Object.keys(actionLabels) as AttendanceAction[]).filter(k=>slashQuery&&(k.startsWith(slashQuery.toLowerCase())||actionLabels[k].toLowerCase().includes(slashQuery.toLowerCase()))).slice(0,3).map(k=>({kind:'action' as const,key:k,title:actionLabels[k],detail:'Abre a ação com prévia antes de enviar',disabled:actionReason(k)}))]:[];
 const pickSlash=(it:SlashItem)=>{if(it.disabled)return;if(it.kind==='action'){setText('');setAction(it.key as AttendanceAction);return;}const r=replies.find(x=>x.atalho===it.key);if(r)pickReply(r);};
 const pending=pendingFields(text);
 const trySend=()=>{if(calendarReply.loading)return;if(pending.length){toast.warning(`Preencha ${pending.map(f=>`{${f}}`).join(', ')} antes de enviar.`);textRef.current?.focus();return;}/* Limite do envio (4.096): antes o servidor recusava e a tela dizia "sem resposta do servidor", sem fim. */if(text.trim().length>4096){toast.warning(`Mensagem longa demais para um envio (${text.trim().length.toLocaleString('pt-BR')} de 4.096 caracteres). Divida em duas.`);textRef.current?.focus();return;}void send(text);};
 const chooseQuick=(key:string,content:string)=>{if(key in actionLabels)setAction(key as AttendanceAction);else setText(fillReply(content,c,nomeCliente));setShowQuick(false);};
 const signed=async()=>{const now=new Date().toISOString();/* Base de cada salvamento = o objeto de que ele foi derivado: o envio do pedido de documentos marca no servidor que a equipe assumiu, e salvar com outra base devolvia o estado antigo da Anne. */const base=latest.current;let current={...base,contrato:'assinado' as const,etapa:'documentos' as const,etapaPipeline:Math.max(c.etapaPipeline,2)};await save(current,base);const salvo1=current;const done:string[]=[];const pendentes:string[]=[];if(a.criarPasta){try{const existia=!!current.pastaDrive;/* Sempre pelo servidor: confere se a pasta gravada não foi para a lixeira e copia os arquivos recebidos antes. */const drive=await criarPastaDriveFn({data:{casoId:c.id}});current={...current,pastaDrive:{id:drive.id,url:drive.url}};done.push(drive.recriada?'Pasta no Drive recriada (a anterior estava na lixeira)':existia?'Pasta no Drive (já existia)':'Pasta no Drive criada');if(drive.copiados)done.push(`${drive.copiados} arquivo${drive.copiados>1?'s':''} copiado${drive.copiados>1?'s':''} ao Drive`);if(drive.restantes)done.push(`${drive.restantes} arquivo${drive.restantes>1?'s':''} ainda a copiar (automático)`);}catch{if(current.pastaDrive)done.push('Pasta no Drive (já existia; cópia dos arquivos pendente, automática)');else{/* A19: a pasta fica pendente e o monitor de 5 min cria quando o Drive responder. */current={...current,driveSincronia:pastaDrivePendente(current.driveSincronia,now)};pendentes.push('pasta no Google Drive pendente: o sistema cria sozinho quando o Drive responder');}}}if(a.pedirDocumentos){const missing=current.documentos.filter(d=>!d.recebido).map(d=>d.nome);if(missing.length){const msg=`${primeiroNome(nomeCliente)?`Olá, ${primeiroNome(nomeCliente)}!`:'Olá!'} Recebemos a assinatura. Envie os documentos pendentes:\n${missing.join('\n')}`;const enviado=await n8n.enviarMensagem({conversaId:c.id,texto:msg});current={...current,ultimoPedidoDocumentos:now,mensagens:[...current.mensagens,newMessage(msg,{status:statusDoEnvio(enviado),canal:enviado.canal,idExterno:'idExterno' in enviado?enviado.idExterno:undefined})]};done.push(enviado.simulado?'Pedido de documentos (simulado: canal desligado)':'Pedido de documentos enviado');}}await save({...current,timeline:[...current.timeline,{data:now,evento:`Contrato assinado · ${[...done,...pendentes].join(' · ')||'Sem automações ligadas'}`}]},salvo1);if(pendentes.length)toast.warning(`Contrato assinado. Pendente: ${pendentes.join('; ')}.`);else toast.success(`Contrato assinado${done.length?`: ${done.join(', ')}`:''}.`);setStatusConfirm(false);};
 const criarPastaDriveFn=useServerFn(criarPastaDrive);const conferirCadastroFn=useServerFn(conferirCadastroProjuris);const sincronizarDriveFn=useServerFn(sincronizarDriveCaso);const oficialTrato=()=>tratoFeitoOficial(nomeVerificado(latest.current),lerBiblioteca((o.state as {bibliotecaMensagens?:unknown}|undefined)?.bibliotecaMensagens));const motivoTrato=(motivo:string)=>motivo==='variavel_ausente'?'Nome do cliente não está no cadastro: complete o nome antes do Trato feito (mensagem oficial 05).':'Mensagem oficial 05 indisponível; nada foi enviado.';/* Pedido da Dra. (10/12/2026): o clique só mostra a mensagem oficial 05 para aprovação; nada é criado, gravado ou enviado antes de "Enviar e registrar". */const pedirTratoFeito=()=>{const oficial=oficialTrato();if(!oficial.ok){toast.error('Trato feito: falhou',{description:motivoTrato(oficial.motivo)});return;}setTratoPrevia(oficial.texto);};const tratoFeito=(aprovada:string)=>{setBusy(true);void executar('Trato feito',async()=>{const now=new Date().toISOString();const x=latest.current;/* Mensagem oficial 05 (biblioteca): sem nome do cadastro nada é criado nem enviado. */const oficial=oficialTrato();if(!oficial.ok)throw new Error(motivoTrato(oficial.motivo));/* Sai só o texto aprovado: nome do cadastro ou biblioteca alterados depois da prévia param tudo antes de qualquer envio. */if(oficial.texto.trim()!==aprovada.trim())throw new Error('A mensagem mudou depois da prévia (nome do cadastro ou biblioteca alterados). Nada foi enviado: clique em Trato feito de novo para conferir.');const msg=oficial.texto;const pasta=pastaCliente(x);/* Pasta conferida no servidor (lixeira) e arquivos recebidos antes dela copiados para 1- Start. Drive fora do ar: com pasta já gravada, segue com ela; sem pasta, o Trato feito conclui e a pasta fica pendente para o monitor de 5 min criar (A19). */const pastaCriada=await criarPastaDriveFn({data:{casoId:x.id}}).catch(()=>x.pastaDrive?{...x.pastaDrive,copiados:0,restantes:0,recriada:false}:null);const drive=pastaCriada?{id:pastaCriada.id,url:pastaCriada.url}:undefined;/* A20: o servidor confere que é a mensagem oficial 05 e não marca "equipe assumiu": a Anne segue acusando os documentos. */const enviado=await n8n.enviarMensagem({conversaId:x.id,texto:msg,oficial:'T05'});const cur=latest.current;/* Contrato fica pendente: sem ZapSign configurado, a equipe gera no ProJuris, envia e registra o link (nada de link de demonstração). */await save({...cur,...(drive?{pastaDrive:drive}:{driveSincronia:pastaDrivePendente(cur.driveSincronia,now)}),etapa:'documentos',etapaPipeline:Math.max(cur.etapaPipeline,1),ultimoPedidoDocumentos:now,documentos:comDocumentosBase(cur.documentos),mensagens:[...cur.mensagens,newMessage(msg,{autor:'ANA',modeloOficial:{id:oficial.id,versao:oficial.versao},status:statusDoEnvio(enviado),canal:enviado.canal,idExterno:'idExterno' in enviado?enviado.idExterno:undefined})],timeline:[...cur.timeline,{data:now,evento:`Trato feito · pasta ${pasta} no Google Drive${drive?'':' pendente (o Drive não respondeu; o sistema cria sozinho)'} · documentos base pedidos${enviado.simulado?' (simulado: canal desligado)':''} · contrato pendente: gerar no ProJuris, enviar e registrar o link`}]});(drive?toast.success:toast.warning)(`Trato feito registrado e documentos base pedidos.${pastaCriada?.copiados?` ${pastaCriada.copiados} arquivo${pastaCriada.copiados>1?'s':''} copiado${pastaCriada.copiados>1?'s':''} ao Drive.`:''}${drive?'':' A pasta no Google Drive ficou pendente porque o Drive não respondeu: o sistema cria sozinho quando ele voltar.'} Contrato pendente: gere no ProJuris e use "Enviar contrato" com o link.`);/* A23 (D02 = só leitura): confere em segundo plano se o cliente já está no ProJuris pelo CPF; nada é gravado lá. Sem CPF ou sem papel, fica para o botão da aba ProJuris. */void conferirCadastroFn({data:{casoId:x.id}}).then(r=>{if(r.situacao==='ok')toast.info(textoConferenciaCadastro(r.conferencia));else if(r.situacao==='falha')toast.warning(`Conferência no ProJuris pelo CPF não concluída: ${r.motivo}`);}).catch(()=>undefined);}).finally(()=>{setBusy(false);setTratoPrevia(null);});};
 const upload=async(f:File)=>{setBusy(true);await executar('Guardar anexo',async()=>{if(f.size>10*1024*1024)throw new Error('Envie um arquivo com até 10 MB.');if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(f.type))throw new Error('Envie PDF, JPG, PNG ou WEBP.');const saved=await saveFile(user.id,c.id,f);/* Guardado, sem status: só vira "enviada" com o recibo do WhatsApp (prévia e confirmação abaixo). */const message=newMessage('',{arquivo:f.name,tipo:f.type.startsWith('image/')?'imagem':'documento',path:saved.path,salvoStart:true});await o.patch(c.id,{arquivos:[...(o.state?.casos[c.id]?.arquivos??[]),{id:message.id,nome:f.name,path:saved.path,hash:saved.hash,mime:f.type,bytes:f.size,revisado:false,contrato:false}]});let current={...latest.current,mensagens:[...latest.current.mensagens,message]};await save(current);/* Cópia ao Drive pelo servidor (pasta conferida, sem duplicar); falha fica escrita no anexo e o monitor tenta de novo. */if(latest.current.pastaDrive?.id){try{const r=await sincronizarDriveFn({data:{casoId:c.id}});if(r.falharam)toast.warning('Arquivo guardado; a cópia ao Google Drive falhou e será tentada de novo automaticamente.');await recarregarConversa(qc,c.id);}catch(e){toast.warning(e instanceof Error?e.message:'Arquivo guardado, mas a cópia ao Google Drive ficou pendente.');}}setAnexoEnviar({m:message,bytes:f.size});if(a.identificarDocumentos){/* Aprovação só deste caso, no momento do anexo (no máximo 1 min de idade, como a consulta antiga de todos os casos). */const aprovacao=await qc.fetchQuery({...consultaAprovacao(user.id,c.id),staleTime:60000}).catch(()=>undefined);if(aprovacao?.[c.id]?.checklist){setChecklistWarning(true);return;}const r=await analyze({data:{casoId:c.id,mensagemId:message.id}});await Promise.all([recarregarConversa(qc,c.id),...['office','material-approvals','clients-directory','dashboard'].map(key=>qc.invalidateQueries({queryKey:[key]}))]);if(!r.ok)throw new Error(r.erro);if(r.pendencia)toast.warning(r.pendencia);}});setBusy(false);};
 // Arrastar ou colar arquivo: mesmo fluxo do clipe (guarda o original, prévia e confirmação antes de enviar ao cliente).
 const [arrastando,setArrastando]=useState(false);const receberArquivos=(lista:FileList|File[]|null|undefined)=>{const arquivos=[...(lista??[])];const f=arquivos[0];if(!f)return false;if(arquivos.length>1)toast.info('Um arquivo por vez: guardando o primeiro.');if(busy){toast.warning('Aguarde a ação atual terminar.');return true;}void upload(f);return true;};
 const temArquivo=(e:React.DragEvent)=>[...e.dataTransfer.types].includes('Files');
 const [anexoEnviar,setAnexoEnviar]=useState<{m:Mensagem;bytes?:number}|null>(null);const [legendaAnexo,setLegendaAnexo]=useState('');const [reenvioConferido,setReenvioConferido]=useState(false);const enviarAnexoFn=useServerFn(enviarAnexoCanal);const canalReal=canalData?.config.canal_ativo==='ultramsg';
 /* Mensagem apagada para todos no WhatsApp (11/12/2026): o UltraMsg não avisa; com a conversa aberta, confere ao abrir e a cada 30 s. */
 useMensagensApagadas(c.id,canalReal);
 /* Arquivo do cliente sem original (14/12/2026): com a conversa aberta, busca no WhatsApp sem a equipe clicar. */
 useArquivosSemOriginal(c,canalReal);
 // Anexo como está agora na conversa (não a cópia de quando o diálogo abriu): depois de uma falha, o "envio não
 // confirmado" e a caixa "Conferi" aparecem; antes a nova tentativa era recusada pelo servidor sem fim.
 const anexoAtual=anexoEnviar?(c.mensagens.find(x=>x.id===anexoEnviar.m.id)??anexoEnviar.m):undefined;
 // Nome que o cliente recebe (11/12/2026): a equipe escreve o nome e a extensão do arquivo guardado é mantida. Foto não
 // tem nome no WhatsApp, por isso o campo só aparece em documento.
 // A janela mantém o último anexo enquanto fecha (como a de apagar), sem a prévia e o campo sumirem na animação.
 const ultimoAnexo=useRef(anexoEnviar);if(anexoEnviar)ultimoAnexo.current=anexoEnviar;const anexoVisivel=anexoEnviar??ultimoAnexo.current;
 const [nomeAnexo,setNomeAnexo]=useState('');
 const partesAnexo=separarNomeArquivo(anexoVisivel?.m.arquivo??'');
 const anexoDocumento=!!anexoVisivel?.m.arquivo&&anexoVisivel.m.tipo!=='imagem'&&!/\.(jpe?g|png|webp)$/i.test(anexoVisivel.m.arquivo);
 const problemaNome=anexoDocumento?problemaNomeAnexo(nomeAnexo,partesAnexo.extensao):null;
 const nomeAnexoCliente=anexoDocumento&&!problemaNome?nomeFinalAnexo(nomeAnexo,partesAnexo.extensao):anexoVisivel?.m.arquivo;
 // Cada abertura começa com o nome guardado; fechar não mexe no campo.
 useEffect(()=>{if(anexoEnviar)setNomeAnexo(separarNomeArquivo(anexoEnviar.m.arquivo??'').base);},[anexoEnviar]);
 const enviarAnexoAoCliente=()=>{const alvo=anexoEnviar;const reenvio=!!anexoAtual?.envioAnexo?.falhouEm;if(!alvo||!canalReal||(reenvio&&!reenvioConferido)||problemaNome)return;setBusy(true);void executar('Enviar anexo ao cliente',async()=>{await enviarAnexoFn({data:{conversaId:c.id,mensagemId:alvo.m.id,...(legendaAnexo.trim()?{legenda:legendaAnexo.trim()}:{}),...(anexoDocumento?{nome:nomeAnexo}:{}),...(reenvio?{reenvioConferido:true}:{})}});await recarregarConversa(qc,c.id);setAnexoEnviar(null);setLegendaAnexo('');setReenvioConferido(false);toast.success('Anexo enviado ao cliente; recibo do WhatsApp registrado.');}).finally(()=>{setBusy(false);void recarregarConversa(qc,c.id).catch(()=>{});});};
 const primary:AttendanceAction[]=c.etapa==='inicial'?['horarios','contrato','cobranca']:c.etapa==='documentos'?['docs','faltantes','provas']:['retorno','provas','cobranca'];
 const updateCase=async(fn:(c:Conversa)=>Conversa)=>{await save(fn(latest.current));};
 const refreshSummary=()=>void executar('Resumir conversa',async()=>{const r=await ai({data:{casoId:c.id,kind:'resumo'}});setSummary(r.texto);});
 const details=<AttendanceDetails key={c.id+panelTab} c={c} nomeExibicao={nomeExibicao} contato={contato} update={updateCase} summary={summary} refreshSummary={refreshSummary} busy={busy} jobs={programmed(c,a)} updateContract={()=>setStatusConfirm(true)} initialTab={panelTab} work={o.state?.casos[c.id]??{}} loadingRecords={o.loading} recordsError={!!o.error} refreshRecords={async()=>{const results=await o.retry();if(results.some(r=>r.error))throw new Error('Não foi possível atualizar os registros.');}}/>;
 const painelRef=useRef<HTMLDivElement>(null);
 // Faixa "Status da Anne" (mesmo texto de antes): só aparece com erro, prioridade ou Anne pausada nesta conversa, por isso
 // é sempre um aviso crítico e fica à vista mesmo com o centro de avisos recolhido.
 const anne=c.agenteAna;const textoAnne=anne?`${anne.urgente?'Prioridade · ':''}${secretariaOn?(anne.erro||anne.proximoPasso||anne.motivo||'Anne'):anne.humano?'Atendimento humano ativo — Anne pausada':anne.pausa?'Anne pausada':anne.erro?anne.erro:anne.proximoPasso||anne.motivo||'Anne'}`:'';const anneErro=!!anne?.erro;const anneParada=!secretariaOn&&!!(anne?.humano||anne?.pausa);
 const etiqueta=etiquetaConversa(c);
 // Trato feito já registrado (ou contrato assinado): o botão, que ficaria só desabilitado, vira um indicador compacto.
 const tratoRegistrado=c.contrato==='assinado'||c.timeline.some(t=>t.evento.startsWith('Trato feito'));
 const fecharAnexo=()=>{setAnexoEnviar(null);setLegendaAnexo('');setReenvioConferido(false);};
 return (
  <div className={cn('attendance-conversation min-h-0 min-w-0',painelLargo&&!narrow&&'attendance-with-panel')}>
   <section
    aria-label="Conversa"
    className="attendance-chat relative flex min-h-0 min-w-0 flex-col bg-chat-bg"
    onDragOver={e=>{if(!temArquivo(e))return;e.preventDefault();if(!arrastando)setArrastando(true);}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setArrastando(false);}}
    onDrop={e=>{if(!temArquivo(e))return;e.preventDefault();setArrastando(false);receberArquivos(e.dataTransfer.files);}}
   >
    {arrastando&&<div aria-hidden="true" className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/90 p-6 text-center text-sm font-medium">Solte para guardar o arquivo no caso (PDF, JPG, PNG ou WEBP, até 10 MB). Ele só vai ao cliente depois da prévia e da sua confirmação.</div>}
    {/* Cabeçalho da conversa (56px): contato e etapa do caso à esquerda; modo da Anne e ações à direita. */}
    <header className="attendance-chat-header flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3">
     <Button size="icon-sm" variant="ghost" className="-ml-1 shrink-0 text-graphite-700 hover:text-foreground md:hidden" aria-label="Voltar para a lista de conversas" title="Voltar para a lista de conversas" onClick={onVoltar}><ArrowLeft/></Button>
     <ClienteAvatar nome={nomeExibicao} foto={contato?.foto||undefined} className="size-9 text-xs"/>
     <Popover>
      <PopoverTrigger asChild>
       <Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start rounded-md px-1.5 py-1 text-left font-normal hover:bg-muted hover:text-foreground active:scale-100 [&_svg]:size-3.5">
        <span className="block min-w-0 flex-1">
         <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-md font-semibold leading-5 text-foreground" title={nomeExibicao}>{nomeExibicao}</span>
          {etiqueta!=='sem'&&<span title={etiquetasAcao[etiqueta]} className={cn('inline-flex h-4 shrink-0 items-center rounded-sm border px-1 text-2xs font-semibold leading-none',etiqueta==='AC'?'border-info-border bg-info-soft text-info-soft-foreground':'border-success-border bg-success-soft text-success-soft-foreground')}>{etiqueta}</span>}
         </span>
         <span className="flex items-center gap-1 text-2xs leading-4 text-muted-foreground"><span className="truncate">Etapa {c.etapaPipeline+1} de 10 · {PIPELINE[c.etapaPipeline]}</span><ChevronDown className="shrink-0"/></span>
         <Progress className="mt-0.5 h-0.5" value={(c.etapaPipeline+1)*10}/>
        </span>
       </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[90vw] p-0">
       <p className="border-b px-3 py-2 text-xs font-semibold">Etapas do atendimento</p>
       <PipelineSync caseId={c.id} stage={c.etapaPipeline} syncs={c.syncs} compact onSync={async(i,s)=>{const syncs=[...c.syncs];syncs[i]=s;await save({...c,syncs});}} onLancar={async(i,etapa)=>{const cur=latest.current;const agora=new Date();const syncs=[...cur.syncs];syncs[i]='pendente';await save(registrarAviso({...cur,syncs,timeline:[...cur.timeline,{data:agora.toISOString(),evento:`Etapa concluída registrada no Manager ADV: ${etapa}`}]},{id:`projuris-etapa:${i}`,tipo:'projuris',criadoEm:agora.toISOString(),texto:`Lançar no ProJuris: etapa "${etapa}" concluída em ${agora.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})}. A escrita automática no ProJuris depende de operação autorizada pela Dra.`},false));toast.success('Etapa registrada. Item "Lançar no ProJuris" criado para a equipe.');}}/>
      </PopoverContent>
     </Popover>
     <div className="attendance-chat-tools flex shrink-0 items-center gap-1">
      {secretariaOn
       ?<AnneModoSelector c={c} modoPadrao={a.modoIA} disabled={busy} onAlterado={()=>void recarregarConversa(qc,c.id)}/>
       :<DropdownMenu>
         <Hint label={`Modo da IA: ${mode}`}>
          <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" className="text-graphite-700 hover:text-foreground" aria-label="Modo da IA">{mode==='Automática'?<Zap/>:<Sparkles className={mode==='Desligada'?'text-muted-foreground':'text-primary'}/>}</Button></DropdownMenuTrigger>
         </Hint>
         <DropdownMenuContent align="end">{['Desligada','Sugerir','Automática'].map(m=><DropdownMenuItem key={m} onSelect={()=>void executar('Salvar modo da IA',()=>save({...c,modoIA:m as AIMode}))}>{m}{mode===m&&<Check aria-label="Selecionado" className="ml-auto text-primary"/>}</DropdownMenuItem>)}</DropdownMenuContent>
        </DropdownMenu>}
      <Hint label="Iniciar videochamada"><Button size="icon-sm" variant="ghost" className="text-graphite-700 hover:text-foreground" aria-label="Iniciar videochamada" disabled={busy} onClick={()=>setAction('video')}><Video/></Button></Hint>
      <DropdownMenu>
       <Hint label="Mais opções">
        <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" className="text-graphite-700 hover:text-foreground" aria-label="Mais opções do atendimento"><MoreHorizontal/></Button></DropdownMenuTrigger>
       </Hint>
       <DropdownMenuContent align="end">
        {!secretariaOn&&<><DropdownMenuItem onSelect={()=>void controlar('humana')}>Assumir atendimento</DropdownMenuItem><DropdownMenuItem onSelect={()=>void controlar('pausada')}>Pausar Anne</DropdownMenuItem><DropdownMenuItem onSelect={()=>void controlar('ativa')}>Reativar Anne</DropdownMenuItem><DropdownMenuSeparator/></>}
        <DropdownMenuItem onSelect={()=>setAutomationsOpen(true)}>Automações do Atendimento</DropdownMenuItem>
        <DropdownMenuItem onSelect={openProjuris}>Ver dados no ProJuris</DropdownMenuItem>
       </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border"/>
      {tratoRegistrado
       ?<Hint label={c.contrato==='assinado'?'Trato feito: contrato já assinado':'Trato feito já registrado'}><span role="img" aria-label={c.contrato==='assinado'?'Trato feito: contrato já assinado':'Trato feito já registrado'} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-success"><Handshake aria-hidden="true" className="size-4"/></span></Hint>
       :<Hint label="Trato feito: cliente aprovou iniciar o processo"><Button size="sm" className="attendance-acao-rotulada" disabled={busy} onClick={pedirTratoFeito}><Handshake/><span className="attendance-rotulo">Trato feito</span></Button></Hint>}
      <Hint label="Próxima: abrir a próxima conversa que aguarda resposta"><Button size="sm" variant="outline" className="attendance-acao-rotulada" onClick={next}><span className="attendance-rotulo">Próxima</span><ArrowRight/></Button></Hint>
      <Hint label={detalhesVisiveis?'Ocultar detalhes do cliente':'Mostrar detalhes do cliente'}><Button size="icon-sm" variant="ghost" className={cn('text-graphite-700 hover:text-foreground',detalhesVisiveis&&'bg-muted text-foreground')} aria-label={detalhesVisiveis?'Ocultar detalhes do cliente':'Mostrar detalhes do cliente'} aria-expanded={detalhesVisiveis} aria-controls={detalhesVisiveis&&!narrow?'atendimento-painel-cliente':undefined} onClick={()=>alternarPainel(!detalhesVisiveis)}>{detalhesVisiveis?<PanelRightClose/>:<PanelRight/>}</Button></Hint>
     </div>
    </header>
    {!(step.action==='ia'&&suggestion)&&(
     <section aria-label="Próximo passo" className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b bg-card px-3 py-1.5">
      <Hint label={step.reason}>
       <p className={cn('flex min-w-0 items-center gap-2 text-xs',step.action?'text-foreground':'text-muted-foreground')}>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs font-semibold text-info-soft-foreground"><Signpost aria-hidden="true" className="size-4 text-primary"/>Próximo passo</span>
        <span className="min-w-0 truncate"><span className="font-medium">{step.title}</span>{step.reason&&<span className="text-muted-foreground"> · {step.reason}</span>}</span>
       </p>
      </Hint>
      {step.action==='producao'
       ?<Button asChild size="sm" className="shrink-0"><Link to="/producao" search={{caseId:c.id}}>Abrir Produção<ArrowRight/></Link></Button>
       :step.action&&<Button size="sm" className="shrink-0" disabled={busy} onClick={()=>{if(step.action==='projuris')openProjuris();else if(step.action==='ia')void suggest();else if(step.action==='revisar'){setText(c.iaRetida??'');setSuggestion(c.iaRetida??'');}else setAction(step.action as AttendanceAction);}}>{step.action==='faltantes'?`Pedir ${c.documentos.filter(d=>!d.recebido).length} documentos`:step.action==='revisar'?'Revisar sugestão':step.title}</Button>}
     </section>
    )}
    <CentroAvisos conta={contaComoAviso}>
     {c.agenteAna&&(secretariaOn?(c.agenteAna.urgente||c.agenteAna.erro):(c.agenteAna.humano||c.agenteAna.pausa||c.agenteAna.urgente||c.agenteAna.erro))&&(
      <section aria-label="Status da Anne" data-critico="" data-tom={anneErro?'erro':'alerta'} data-resumo={textoAnne} className={cn('flex min-h-10 shrink-0 items-center gap-2 border-t px-3 py-1 text-xs',anneErro?'border-destructive-border bg-destructive-soft text-destructive-soft-foreground':'border-pending-border bg-pending text-pending-foreground')}>
       {anneParada?<PauseCircle aria-hidden="true" className="size-4 shrink-0"/>:<AlertTriangle aria-hidden="true" className={cn('size-4 shrink-0',anneErro?'text-destructive':'text-warning-700')}/>}
       <p className="min-w-0 flex-1 truncate font-medium" title={textoAnne}>{textoAnne}</p>
       {!secretariaOn&&c.agenteAna.humano&&!c.agenteAna.pausa&&<Button size="sm" variant="outline" className="shrink-0" onClick={()=>void controlar('ativa')}>Retomar Anne</Button>}
      </section>
     )}
     <EncaminhamentoAdvogado c={c}/>
     <AttendanceAvisos c={c} busy={busy} onUseText={t=>{setText(t);requestAnimationFrame(()=>textRef.current?.focus());}} onResolve={id=>void executar('Resolver aviso',()=>save(resolverAviso(latest.current,id,meuNome||user.email||'Equipe')))}/>
     {secretariaOn&&<AnneSecretariaPainel c={c} modoPadrao={a.modoIA} disabled={busy} onAlterado={()=>void recarregarConversa(qc,c.id)}/>}
     {c.funilInternacional&&c.funilInternacional.etapa!=='pago'&&(
      <section aria-label="Consulta internacional paga" data-tom={c.funilInternacional.etapa==='conferencia'?'alerta':'info'} data-resumo={`Consulta internacional paga · ${c.funilInternacional.etapa==='conferencia'?'comprovante recebido, conferir pagamento':'aguardando pagamento'}`} className="flex min-h-10 shrink-0 items-center gap-2 border-t bg-card px-3 py-1 text-xs">
       <Banknote aria-hidden="true" className={cn('size-4 shrink-0',c.funilInternacional.etapa==='conferencia'?'text-warning-600':'text-primary')}/>
       <p className="aviso-texto min-w-0 flex-1">Consulta internacional paga · {c.funilInternacional.etapa==='conferencia'?'comprovante recebido, conferir pagamento':'aguardando pagamento'}</p>
       <Button size="sm" disabled={busy} onClick={async()=>{if(!(await confirmar({titulo:'Confirmar que o pagamento foi recebido?',descricao:'A Anne enviará a confirmação junto com os horários disponíveis.',confirmar:'Pagamento recebido'})))return;setBusy(true);void executar('PIX Confirmado',async()=>{await confirmarPagamento({data:{conversaId:c.id}});toast.success('Pagamento confirmado; horários enviados ao cliente.');}).finally(()=>setBusy(false));}}>PIX Confirmado</Button>
      </section>
     )}
     {avisoProducao(c)&&(
      <section aria-label="Pronto para Produção" data-tom="info" data-resumo={avisoProducao(c)||'Pronto para Produção'} className="flex min-h-10 shrink-0 items-center gap-2 border-t bg-card px-3 py-1 text-xs">
       <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-primary"/>
       <p className="min-w-0 flex-1">{avisoProducao(c)} <span className="text-muted-foreground">(aviso registrado aqui; WhatsApp da Dra. ainda não conectado)</span></p>
       <Button asChild size="sm" variant="outline" className="shrink-0"><Link to="/producao" search={{caseId:c.id}}>Produção</Link></Button>
      </section>
     )}
     <VinculoPendente conversaId={c.id} vinculo={c.agenteAna?.vinculoProjuris}/>
     <ProcessReviews conversaId={c.id}/>
    </CentroAvisos>
    <Dialog open={!!anexoEnviar} onOpenChange={v=>{if(!v&&!busy)fecharAnexo();}}>
     <DialogContent>
      <DialogHeader><DialogTitle>Enviar anexo ao cliente?</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">O arquivo já está guardado no caso{c.pastaDrive?' e na pasta do Google Drive':''}. Ele só chega ao cliente se você confirmar o envio.</p>
      <section className="rounded-lg border bg-surface-subtle p-3 text-sm">
       <h3 className="mb-1 text-2xs font-semibold text-muted-foreground">Prévia</h3>
       <p className="break-all font-medium">{nomeAnexoCliente}</p>
       {anexoVisivel?.bytes?<p className="text-xs text-muted-foreground">{(anexoVisivel.bytes/1024/1024).toFixed(1).replace('.',',')} MB</p>:null}
       {legendaAnexo.trim()&&<p className="mt-1 whitespace-pre-wrap">{legendaAnexo.trim()}</p>}
      </section>
      {anexoDocumento&&<div className="space-y-1.5">
       <label htmlFor="nome-anexo" className="block text-sm font-medium">Nome do arquivo para o cliente</label>
       <div className="flex items-center gap-2">
        <Input id="nome-anexo" name="nome-anexo" value={nomeAnexo} maxLength={NOME_ANEXO_MAX+10} autoComplete="off" spellCheck={false} aria-invalid={!!problemaNome} aria-describedby="nome-anexo-ajuda" onChange={e=>setNomeAnexo(e.target.value)} className="min-w-0 flex-1"/>
        {partesAnexo.extensao&&<span className="shrink-0 text-sm text-muted-foreground">{partesAnexo.extensao}</span>}
       </div>
       <p id="nome-anexo-ajuda" aria-live="polite" className={cn('text-xs',problemaNome?'text-destructive':'text-muted-foreground')}>{problemaNome??'É o nome que o cliente vê no WhatsApp. Em Documentos, o arquivo continua com o nome original.'}</p>
      </div>}
      <label className="block text-sm font-medium">Legenda (opcional)<Textarea aria-label="Legenda do anexo" maxLength={1024} value={legendaAnexo} onChange={e=>setLegendaAnexo(e.target.value)} className="mt-1.5 min-h-16 font-normal"/></label>
      {anexoAtual?.envioAnexo?.falhouEm&&(
       <div className="space-y-1.5 rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
        <p>O envio anterior não foi confirmado pelo WhatsApp e o arquivo pode ter chegado ao cliente.</p>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={reenvioConferido} onChange={e=>setReenvioConferido(e.target.checked)}/>Conferi a conversa no WhatsApp do cliente e o arquivo não chegou.</label>
       </div>
      )}
      {!canalReal&&<p className="rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">WhatsApp não está ativo: o anexo fica só guardado (não enviado ao cliente).</p>}
      <DialogFooter>
       <Button variant="outline" disabled={busy} onClick={fecharAnexo}>Só guardar</Button>
       <Button disabled={busy||!canalReal||!!problemaNome||(!!anexoAtual?.envioAnexo?.falhouEm&&!reenvioConferido)} title={!canalReal?'WhatsApp não está ativo':problemaNome??(anexoAtual?.envioAnexo?.falhouEm&&!reenvioConferido?'Confirme que conferiu a conversa do cliente':undefined)} onClick={enviarAnexoAoCliente}>{busy?<Loader2 className="animate-spin"/>:<Send/>}Enviar ao cliente</Button>
      </DialogFooter>
     </DialogContent>
    </Dialog>
    <div className="relative flex min-h-0 flex-1 flex-col">
     <div ref={messagesViewport} onScroll={()=>{const el=messagesViewport.current;if(!el)return;const dist=el.scrollHeight-el.scrollTop-el.clientHeight;follow.current=dist<48;setLonge(dist>240);if(follow.current){setNovas(0);void markVisibleRead();}}} aria-label="Mensagens da conversa" className="attendance-messages min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-[4%]">
      <ChatMessages c={exibida} nomeCliente={nomeExibicao} fotoCliente={contato?.foto||undefined} arquivos={o.state?.casos[c.id]?.arquivos} userId={user.id} canDeleteForEveryone={canEdit} onDelete={aoApagar} onEdit={aoEditar} onEnviarAnexo={aoEnviarAnexo} onReenviar={reenviar} obterUrlAudio={obterUrlAudio} onGuardarDeNovo={guardarDeNovo} onBuscarAudio={buscarAudio} mostrarOrigem={secretariaOn}/>
     </div>
     {/* Ir para a última mensagem (como no WhatsApp Web): aparece ao subir na conversa e conta as mensagens do cliente que chegaram nesse meio-tempo. */}
     {(longe||novas>0)&&<button type="button" onClick={()=>{const el=messagesViewport.current;if(!el)return;el.scrollTo({top:el.scrollHeight,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}} aria-label={novas>0?`Ir para ${novas===1?'a mensagem nova':`as ${novas} mensagens novas`}`:'Ir para a última mensagem'} title="Ir para a última mensagem" className="entrada-suave absolute bottom-3 right-4 z-10 grid size-10 cursor-pointer place-items-center rounded-full border bg-card text-graphite-700 shadow-md transition-colors duration-(--motion-fast) hover:bg-surface-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ChevronDown aria-hidden className="size-5"/>{novas>0&&<span aria-hidden className="absolute -right-1 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-2xs font-semibold tabular-nums text-primary-foreground">{novas>99?'99+':novas}</span>}</button>}
    </div>
    <Dialog open={!!excluir} onOpenChange={v=>{if(!v&&!apagando)setExcluir(null);}}>
     <DialogContent>
      <DialogHeader><DialogTitle>{excluirVisivel?.paraTodos?'Apagar para todos?':'Apagar para mim?'}</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">{excluirVisivel?.paraTodos?`A exclusão será solicitada ao WhatsApp e pode ser recusada. Não cancela agendamentos nem impede que o cliente já tenha lido a mensagem.${excluirVisivel.m.arquivo?' O arquivo continua guardado em Documentos.':''}`:excluirVisivel&&anexoGuardadoSemEnvio(excluirVisivel.m)?'O arquivo não foi enviado ao cliente. Ele sai da conversa só para esta conta e continua guardado em Documentos.':'A mensagem desaparecerá apenas desta conta no Atendimento. Ela continuará no WhatsApp do cliente.'}</p>
      <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-surface-subtle p-3 text-sm">{[excluirVisivel?.m.arquivo,excluirVisivel?.m.texto].filter(Boolean).join('\n')||'Mensagem sem texto'}</p>
      <DialogFooter>
       <Button variant="outline" disabled={apagando} onClick={()=>setExcluir(null)}>Cancelar</Button>
       <Button variant="destructive" disabled={apagando} onClick={async()=>{if(!excluir)return;setApagando(true);try{await apagar({data:{conversaId:c.id,mensagemId:excluir.m.id,paraTodos:excluir.paraTodos}});await recarregarConversa(qc,c.id);setExcluir(null);toast.success(excluir.paraTodos?'Exclusão confirmada pelo WhatsApp.':'Mensagem apagada para esta conta.');}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível apagar a mensagem.');}finally{setApagando(false);}}}>{apagando?<Loader2 className="animate-spin"/>:<Trash2/>}Apagar</Button>
      </DialogFooter>
     </DialogContent>
    </Dialog>
    <Dialog open={confirmandoEdicao} onOpenChange={v=>{if(!v&&!corrigindo)setConfirmandoEdicao(false);}}>
     <DialogContent>
      <DialogHeader><DialogTitle>Editar mensagem?</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">O UltraMsg não permite editar uma mensagem já enviada. Ao confirmar, o texto corrigido é enviado como mensagem nova e a original é apagada para todos. O cliente vê "Mensagem apagada" no lugar da original e pode já ter lido a primeira versão.</p>
      <div className="grid gap-2 text-sm">
       <div><p className="mb-1 text-xs font-medium text-muted-foreground">Original</p><p className="max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-surface-subtle p-3 text-muted-foreground">{pedidoEdicao?.original.texto}</p></div>
       <div><p className="mb-1 text-xs font-medium text-muted-foreground">Corrigida</p><p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-3">{pedidoEdicao?.corrigida}</p></div>
      </div>
      <DialogFooter>
       <Button variant="outline" disabled={corrigindo} onClick={()=>setConfirmandoEdicao(false)}>Voltar</Button>
       <Button disabled={corrigindo} onClick={()=>void enviarCorrecao()}>{corrigindo?<Loader2 className="animate-spin"/>:<Check/>}Enviar correção e apagar a original</Button>
      </DialogFooter>
     </DialogContent>
    </Dialog>
    {/* Compositor fixo embaixo: rascunho da IA, sugestões, campos a preencher e a linha de ferramentas + campo + enviar. */}
    <footer className="shrink-0 border-t bg-card">
     {editando&&<section aria-label="Editando mensagem" className="entrada-suave flex items-start gap-2 border-b border-l-4 border-l-primary bg-surface-subtle px-3 py-2">
      <Pencil aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary"/>
      <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-foreground">Editando mensagem</p><p className="truncate text-xs text-muted-foreground" title={editando.texto}>{editando.texto}</p></div>
      <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-foreground" aria-label="Cancelar edição" disabled={corrigindo} onClick={sairDaEdicao}><X/></Button>
     </section>}
     {calendarReply.loading&&<p role="status" className="flex items-center gap-2 px-3 pt-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin"/>Consultando Google Calendar…</p>}
     {suggestion&&(
      <section aria-label="Rascunho da IA" className="entrada-suave border-b border-info-border bg-info-soft px-3 py-2">
       <div className="flex items-center gap-2">
        <Sparkles aria-hidden="true" className="size-4 shrink-0 text-primary"/>
        <h3 className="min-w-0 flex-1 text-2xs font-semibold text-info-soft-foreground">Sugestão da IA · revise antes de enviar</h3>
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-foreground" aria-label="Descartar sugestão" onClick={()=>setSuggestion('')}><X/></Button>
       </div>
       <p className={cn('mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground',!expandedSuggestion&&'line-clamp-3')}>{suggestion}</p>
       <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button variant="link" className="h-auto p-0 text-xs" aria-expanded={expandedSuggestion} onClick={()=>setExpandedSuggestion(v=>!v)}>{expandedSuggestion?'Ver menos':'Ver tudo'}</Button>
        <div className="ml-auto flex items-center gap-1.5">
         {alerts.length===0&&<Button size="sm" disabled={busy} onClick={()=>send(suggestion)}>Enviar</Button>}
         <Button size="sm" variant={alerts.length?'default':'outline'} onClick={()=>{setText(suggestion);setSuggestion('');}}>Editar</Button>
         {alerts.length>0&&<Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" disabled={busy} onClick={()=>send(suggestion)}>Enviar mesmo assim</Button>}
        </div>
       </div>
       {alerts.length>0&&<p className="mt-2 flex items-start gap-1.5 rounded-md border border-pending-border bg-pending px-2 py-1 text-xs text-pending-foreground"><AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0"/><span><b>Atenção:</b> toca em {alerts.join(', ')}</span></p>}
      </section>
     )}
     {!text.trim()&&<QuickReplyBar replies={suggested} c={c} onPick={pickReply} onOpenAll={()=>setReplyPanel(true)}/>}
     {pending.length>0&&<p className="px-3 pt-1.5 text-xs text-foreground"><span className="rounded-sm border border-pending-border bg-pending px-1 font-medium text-pending-foreground">Preencha antes de enviar:</span> {pending.map(f=>`{${f}}`).join(', ')}</p>}
     <div className="attendance-composer relative flex items-end gap-1 px-3 pb-2.5 pt-2">
      <div className={cn('compositor-campos',gravandoAudio?'hidden':'contents')}>
      {slashOpen&&<SlashList items={slashItems} index={quickIndex} onPick={pickSlash} onHover={setQuickIndex}/>}
      <input ref={file} type="file" aria-label="Anexo do atendimento" className="hidden" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value='';}}/>
      <Hint label="Anexar arquivo ou imagem"><Button size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Anexar arquivo ou imagem" disabled={busy||!!editando} onClick={()=>file.current?.click()}><Paperclip/></Button></Hint>
      <AgendaRapida c={c} disabled={busy} onOffer={()=>setAction('horarios')} onInsert={t=>{const base=text.trimEnd();setText(base?`${base}\n${t}`:t);requestAnimationFrame(()=>textRef.current?.focus());}}/>
      <Hint label="Ações da etapa: horários, documentos, contrato, cobrança…"><Button size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Ações da etapa" onClick={()=>setShowQuick(true)}><ListChecks/></Button></Hint>
      <QuickReplyPanel open={replyPanel} onOpenChange={setReplyPanel} replies={replies} c={c} onPick={pickReply} onEdit={r=>{setReplyPanel(false);setEditing(r);setEditorOpen(true);}} onCreate={()=>{setReplyPanel(false);setEditing(null);setEditorOpen(true);}}/>
      {!fonteAgente&&<Hint label="Sugerir com IA"><Button size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Sugerir com IA" disabled={busy} onClick={()=>suggest()}><Sparkles/></Button></Hint>}
      <Textarea ref={textRef} aria-label="Mensagem" disabled={calendarReply.loading} value={text} onPaste={e=>{if(e.clipboardData.files.length&&receberArquivos(e.clipboardData.files))e.preventDefault();}} onChange={e=>{setText(e.target.value);setSlashClosed(false);setQuickIndex(0);}} onKeyDown={e=>{if(slashOpen){if(e.key==='ArrowDown'){e.preventDefault();setQuickIndex(i=>Math.min(i+1,slashItems.length-1));return;}if(e.key==='ArrowUp'){e.preventDefault();setQuickIndex(i=>Math.max(i-1,0));return;}if(e.key==='Escape'){e.preventDefault();setSlashClosed(true);return;}if((e.key==='Enter'||e.key==='Tab')&&slashItems[quickIndex]){e.preventDefault();pickSlash(slashItems[quickIndex]);return;}/* Atalho sem resultado: Enter não envia "/texto" ao cliente. */if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();return;}}if(editando&&e.key==='Escape'){e.preventDefault();sairDaEdicao();return;}if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(editando)pedirEdicao();else trySend();}}} placeholder="Mensagem ou / para atalhos" className="min-h-10 max-h-40 flex-1 resize-none rounded-lg bg-card px-3 py-2.5 text-sm leading-5 shadow-none [field-sizing:content] md:text-sm" rows={1}/>
      <SeletorEmoji campo={textRef} valor={text} aoMudar={setText} desabilitado={calendarReply.loading}/>
      </div>
      <GravadorAudio nomeCliente={nomeExibicao} canalReal={canalReal} desabilitado={busy||calendarReply.loading||!!editando} aoEnviar={enviarAudio} onAtivo={setGravandoAudio}/>
      {!gravandoAudio&&(editando
       ?<Button size="icon" className="size-10 shrink-0" aria-label="Confirmar edição" title="Confirmar edição" disabled={corrigindo||!text.trim()||text.trim()===editando.texto.trim()} onClick={pedirEdicao}>{corrigindo?<Loader2 className="animate-spin"/>:<Check/>}</Button>
       :<Button size="icon" className="size-10 shrink-0" aria-label="Enviar mensagem" disabled={calendarReply.loading||!text.trim()} onClick={trySend}><Send/></Button>)}
     </div>
    </footer>
    <AttendanceMenu open={showQuick} onOpenChange={setShowQuick} c={c} busy={busy} primary={primary} choose={chooseQuick} initialSearch=''/>
    <QuickReplyEditor open={editorOpen} onOpenChange={setEditorOpen} reply={editing} all={replies} c={c} busy={o.busy} onSave={r=>saveReplies('Salvar mensagem pronta',s=>upsertReply(s,r))} onRemove={id=>saveReplies('Excluir mensagem pronta',s=>removeReply(s,id))} onRestore={id=>saveReplies('Restaurar mensagem pronta',s=>restoreDefault(s,id))}/>
    <Automations o={o} canEdit={canEdit} open={automationsOpen} onOpenChange={setAutomationsOpen} hideTrigger/>
    <AttendanceActions c={c} nomeCliente={nomeCliente} action={action} setAction={setAction} save={save}/>
    <ConfirmarTratoFeito texto={tratoPrevia} canalReal={canalReal} enviando={busy} onVoltar={()=>setTratoPrevia(null)} onConfirmar={()=>{if(tratoPrevia!==null)tratoFeito(tratoPrevia);}}/>
    <Dialog open={statusConfirm} onOpenChange={setStatusConfirm}>
     <DialogContent>
      <DialogHeader><DialogTitle>Atualizar status do contrato</DialogTitle></DialogHeader>
      <p className="text-sm">Confirme o status conferido. Alterações nos dados do caso podem exigir nova aprovação jurídica.</p>
      <DialogFooter><Button onClick={()=>executar('Atualizar contrato',async()=>{if(c.contrato==='enviado'){await save({...c,contrato:'visualizado'});setStatusConfirm(false);}else await signed();})}>{c.contrato==='enviado'?'Marcar visualizado':'Confirmar assinado'}</Button></DialogFooter>
     </DialogContent>
    </Dialog>
    <Dialog open={checklistWarning} onOpenChange={setChecklistWarning}>
     <DialogContent>
      <DialogHeader><DialogTitle>Checklist já aprovado</DialogTitle></DialogHeader>
      <p className="text-sm">A alteração dos documentos invalida a aprovação jurídica. O original foi guardado; confira o arquivo na Produção antes de alterar o checklist.</p>
      <DialogFooter><Button onClick={()=>setChecklistWarning(false)}>Entendi</Button></DialogFooter>
     </DialogContent>
    </Dialog>
   </section>
   {painelLargo&&!narrow&&<div ref={painelRef} id="atendimento-painel-cliente" className="relative min-h-0 min-w-0"><AlcaLargura alvo={painelRef} lado="esquerda" min={284} max={560} onMudar={onLarguraPainel} aria-label="Ajustar largura do painel do cliente" aria-controls="atendimento-painel-cliente"/>{details}</div>}
   {narrow&&<Sheet open={panelOpen} onOpenChange={v=>{setPanelOpen(v);guardarPreferencia('manager-adv-attendance-panel',v?'open':'closed');}}><SheetContent className="w-[360px] max-w-[95vw] gap-0 p-0 pt-10"><SheetHeader className="sr-only"><SheetTitle>Dados do atendimento</SheetTitle></SheetHeader>{details}</SheetContent></Sheet>}
  </div>
 );
}
