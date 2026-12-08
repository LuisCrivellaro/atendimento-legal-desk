import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, Plus, RefreshCw, Webhook } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { executar } from '@/lib/executar';
import { etiquetaAcao, type CanalConfig } from '@/lib/atendimento/canal-envio';
import { actionLabels, type AttendanceAction } from './attendance-actions';
import {
  lerConfigCanal, salvarConfigCanal, listarContatosTeste, salvarContatoTeste,
  registrarWebhookUltramsg, verificarUltramsg,
  lerEntradaWhatsApp, salvarEntradaWhatsApp,
} from '@/lib/atendimento/envio.functions';
import type { Conversa } from '@/lib/mock-data';
import { atualizarNomesWhatsApp, conferirNomesClientes, lerNomesWhatsApp } from '@/lib/atendimento/nomes-contatos.functions';

type ContatoLista = Awaited<ReturnType<typeof listarContatosTeste>>[number];

function Cartao({ title, children }: { title: string; children: React.ReactNode }) {
  // Seções do diálogo separadas por divisória, sem cartão dentro do diálogo.
  return <section className="border-t pt-4 first:border-t-0 first:pt-0"><h3 className="section-title mb-3">{title}</h3>{children}</section>;
}

export function CanalAgente({ open, onOpenChange, conversas, onConfig, podeGerenciar = false }: {
  open: boolean; onOpenChange: (v: boolean) => void; conversas: Conversa[]; onConfig?: (c: CanalConfig) => void; podeGerenciar?: boolean;
}) {
  const qc = useQueryClient();
  const lerNomes=useServerFn(lerNomesWhatsApp);
  const atualizarNomes=useServerFn(atualizarNomesWhatsApp);
  const agenda=useQuery({queryKey:['whatsapp-nomes'],queryFn:()=>lerNomes(),enabled:open});
  const [nomesBusy,setNomesBusy]=useState(false);
  const [nomesInfo,setNomesInfo]=useState('');
  // Conferência dos nomes gravados nas conversas (07/12/2026): lista e corrige só o que é resposta de conversa.
  const conferirNomes=useServerFn(conferirNomesClientes);
  const [conferencia,setConferencia]=useState<Awaited<ReturnType<typeof conferirNomesClientes>>|null>(null);
  const [conferindo,setConferindo]=useState(false);
  const corrigiveis=conferencia?conferencia.suspeitos.filter(x=>x.diagnostico==='conversa'&&!x.corrigido).length:0;
  const rodarConferencia=(corrigir:boolean)=>{setConferindo(true);void executar(corrigir?'Corrigir nomes':'Conferir nomes',async()=>{try{const r=await conferirNomes({data:{corrigir}});setConferencia(r);if(r.corrigidos)await qc.invalidateQueries();}finally{setConferindo(false);}});};
  const read = useServerFn(lerConfigCanal);
  const saveConfig = useServerFn(salvarConfigCanal);
  const readContatos = useServerFn(listarContatosTeste);
  const saveContato = useServerFn(salvarContatoTeste);
  const registrarWa = useServerFn(registrarWebhookUltramsg);
  const verificarWa = useServerFn(verificarUltramsg);
  const lerEntrada = useServerFn(lerEntradaWhatsApp);
  const salvarEntrada = useServerFn(salvarEntradaWhatsApp);
  const [webhookInfo, setWebhookInfo] = useState<string>('');
  const [form, setForm] = useState({ nome: '', chatId: '', telefone: '' });

  const config = useQuery({ queryKey: ['canal-config'], queryFn: () => read(), enabled: open });
  const contatos = useQuery({ queryKey: ['contatos-teste'], queryFn: () => readContatos(), enabled: open });
  const entrada = useQuery({ queryKey: ['entrada-whatsapp'], queryFn: () => lerEntrada(), enabled: open });
  // O botão geral da Anne (cabeçalho e Painel) lê a mesma chave do agente: relê junto.
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['canal-config'] }), qc.invalidateQueries({ queryKey: ['contatos-teste'] }), qc.invalidateQueries({ queryKey: ['anne-estado'] })]);

  const cfg = config.data?.config;
  const mudarCanal = (canal: string) => void executar('Salvar canal', async () => {
    const salvo = await saveConfig({ data: { canal_ativo: canal as 'desligado' | 'ultramsg' | 'telegram', fonte_sugestoes: cfg?.fonte_sugestoes ?? 'ia_manager' } });
    onConfig?.(salvo); await refresh();
  });
  const mudarFonte = (fonte: string) => void executar('Salvar fonte das sugestões', async () => {
    const salvo = await saveConfig({ data: { canal_ativo: cfg?.canal_ativo ?? 'desligado', fonte_sugestoes: fonte as 'ia_manager' | 'agente' } });
    onConfig?.(salvo); await refresh();
  });
  const canalContato = 'ultramsg' as const;
  const adicionar = () => void executar('Adicionar contato', async () => {
    await saveContato({ data: { canal: canalContato, contatoExterno: form.chatId, nome: form.nome, telefoneFicticio: form.telefone, status: 'aguardando_liberacao' } });
    setForm({ nome: '', chatId: '', telefone: '' }); await refresh();
  });
  const atualizar = (c: ContatoLista, patch: { status?: 'aguardando_liberacao' | 'liberado' | 'bloqueado'; conversaId?: string | null }) =>
    void executar('Atualizar contato de teste', async () => {
      await saveContato({ data: { id: c.id, canal: 'ultramsg', nome: c.nome, telefoneFicticio: c.telefone_ficticio, status: (patch.status ?? c.status) as 'aguardando_liberacao' | 'liberado' | 'bloqueado', conversaId: patch.conversaId === undefined ? c.conversa_id : patch.conversaId } });
      await refresh();
    });

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
    <DialogHeader><DialogTitle>Canal e Agente</DialogTitle></DialogHeader>
    {config.isLoading ? <p className="text-sm text-muted-foreground"><Loader2 className="inline animate-spin" /> Carregando…</p> : <div className="space-y-4">
      <Cartao title="Canal">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1 text-sm">Canal de mensagens
            <Select value={cfg?.canal_ativo ?? 'desligado'} onValueChange={mudarCanal}>
              <SelectTrigger aria-label="Canal de mensagens" className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="desligado">Desligado (nada é enviado)</SelectItem>
                <SelectItem value="ultramsg" disabled={!config.data?.segredos.ultramsg}>WhatsApp (UltraMsg)</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <p className="text-xs text-muted-foreground">Restrito a (11) 99960-0306 e (11) 94207-4361.</p>
        </div>
        <div className="mt-3 space-y-1 border-t pt-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">WhatsApp · UltraMsg</p>
          <p>Credenciais: {config.data?.segredos.ultramsg ? 'configuradas' : 'não configuradas'}</p>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!config.data?.segredos.ultramsg}
            onClick={() => void executar('Registrar recebimento do WhatsApp', async () => { const r = await registrarWa(); setWebhookInfo(r.descricao); })}>
            <Webhook />Registrar recebimento do WhatsApp</Button>
          <Button variant="outline" size="sm" disabled={!config.data?.segredos.ultramsg}
            onClick={() => void executar('Verificar WhatsApp', async () => { const r = await verificarWa(); setWebhookInfo(`WhatsApp: ${r.status}${r.substatus ? ` · ${r.substatus}` : ''}${r.webhook ? ` · ${r.webhook.correto ? `recebimento em ${r.webhook.host}` : r.webhook.motivo ?? 'recebimento não confere'}` : ' · recebimento ilegível'}`); })}>
            <RefreshCw />Verificar WhatsApp</Button>
        </div>
        {webhookInfo && <p className="mt-2 text-xs text-muted-foreground">{webhookInfo}</p>}
      </Cartao>

      <Cartao title="WhatsApp do escritório">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <div className="text-sm"><p className="font-medium">Nomes da agenda</p><p className="text-xs text-muted-foreground">{agenda.data?.sincronizadoEm?`Última atualização: ${new Date(agenda.data.sincronizadoEm).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}`:'Ainda não sincronizada'}</p>{nomesInfo&&<p role="status" className="text-xs text-muted-foreground">{nomesInfo}</p>}</div>
          <Button size="sm" variant="outline" disabled={!podeGerenciar||nomesBusy} onClick={()=>{setNomesBusy(true);void executar('Atualizar nomes da agenda',async()=>{try{const r=await atualizarNomes();setNomesInfo(`${r.atualizados} nomes da agenda sincronizados${r.ambiguos?`; ${r.ambiguos} números com nomes conflitantes, preservados`:''}.`);await qc.invalidateQueries({queryKey:['whatsapp-nomes']});}finally{setNomesBusy(false);}});}}>{nomesBusy?<Loader2 className="animate-spin"/>:<RefreshCw/>}Atualizar nomes</Button>
        </div>
        <div className="mb-4 border-b pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm"><p className="font-medium">Nomes informados na conversa</p><p className="text-xs text-muted-foreground">Confere se algum nome gravado é resposta de conversa, como “Siim está ótimo”.</p></div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!podeGerenciar||conferindo} onClick={()=>rodarConferencia(false)}>{conferindo?<Loader2 className="animate-spin" />:<RefreshCw />}Conferir nomes</Button>
              {corrigiveis>0&&<Button size="sm" variant="outline" disabled={!podeGerenciar||conferindo} onClick={async()=>{if(!(await confirmar({titulo:`Corrigir ${corrigiveis} ${corrigiveis===1?'nome':'nomes'}?`,descricao:'Sai só o nome que é resposta de conversa. Conversas, mensagens, casos e agendamentos ficam como estão, e a linha do tempo de cada conversa registra o que saiu. Os nomes marcados “conferir” não mudam.',confirmar:'Corrigir'})))return;rodarConferencia(true);}}>Corrigir {corrigiveis}</Button>}
            </div>
          </div>
          {conferencia&&<div role="status" className="mt-2 text-xs text-muted-foreground">
            <p>{conferencia.conferidas} conversas conferidas: {conferencia.suspeitos.length?`${conferencia.suspeitos.length} ${conferencia.suspeitos.length===1?'nome para olhar':'nomes para olhar'}`:'nenhum nome errado'}{conferencia.corrigidos?`, ${conferencia.corrigidos} corrigidos`:''}.</p>
            {conferencia.suspeitos.length>0&&<ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">{conferencia.suspeitos.map(x=><li key={`${x.conversaId}-${x.campo}`}><span className="text-foreground">{x.rotulo||'Conversa sem nome'}</span>: “{x.valor}” · {x.corrigido?'corrigido':x.diagnostico==='conversa'?'resposta de conversa':'conferir'}</li>)}</ul>}
          </div>}
        </div>
        <label className="flex items-center justify-between gap-4 text-sm">Atender todo mundo que escrever
          <Switch checked={entrada.data?.ativa ?? false} disabled={!podeGerenciar} aria-label="Atender todo mundo que escrever no WhatsApp do escritório"
            onCheckedChange={async ativa => {
              if (ativa && !(await confirmar({ titulo: 'Atender todo mundo que escrever?', descricao: 'A Anne vai responder qualquer pessoa que escrever no WhatsApp do escritório, não só os contatos liberados.', confirmar: 'Atender todo mundo' }))) return;
              void executar(ativa ? 'Abrir entrada do WhatsApp' : 'Fechar entrada do WhatsApp', async () => { await salvarEntrada({ data: { ativa } }); await qc.invalidateQueries({ queryKey: ['entrada-whatsapp'] }); });
            }} />
        </label>
        <p className="mt-1 text-xs text-muted-foreground">{entrada.data?.ativa
          ? 'Ligado: quem escrever no número do escritório ganha uma conversa na sua conta e é atendido pela Anne. Para a Anne não responder alguém, use Bloquear na lista de contatos.'
          : 'Desligado: a Anne responde só os contatos liberados na lista abaixo.'}</p>
        <p className="mt-1 text-xs text-muted-foreground">Se a equipe responder pelo celular do escritório, a Anne para naquela conversa até alguém tocar em “Retomar Anne”. Para isso funcionar, toque em “Registrar recebimento do WhatsApp” uma vez depois de publicar.</p>
      </Cartao>

      <Cartao title="Contatos">
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
          <Input aria-label="Nome do contato" name="contato-nome" autoComplete="off" placeholder="Nome" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} />
          <Input aria-label="Número de WhatsApp" name="contato-whatsapp" autoComplete="off" spellCheck={false} placeholder="WhatsApp com DDD" value={form.chatId} onChange={e => setForm({ ...form, chatId: e.target.value })} />
          <Input aria-label="Telefone fictício" name="contato-telefone-ficticio" type="tel" inputMode="tel" autoComplete="off" placeholder="Telefone fictício com DDD" value={form.telefone} onChange={e => setForm({ ...form, telefone: e.target.value })} />
          <Button size="icon" aria-label="Adicionar contato" disabled={!form.chatId.trim() || !form.telefone.trim()} onClick={adicionar}><Plus /></Button>
        </div>
        <div className="divide-y">{(contatos.data ?? []).filter(c => c.canal === canalContato).map(c => <div key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
          <span className="min-w-28 font-medium">{c.nome || 'Sem nome'}</span>
          <span className="text-muted-foreground">{c.contato_externo} · {c.telefone_ficticio}</span>
          <span className={c.status === 'liberado' ? 'text-success' : c.status === 'bloqueado' ? 'text-destructive' : 'text-pending-foreground'}>
            {c.status === 'liberado' ? 'Liberado' : c.status === 'bloqueado' ? 'Bloqueado' : 'Aguardando liberação'}</span>
          <span className="ml-auto flex flex-wrap items-center gap-1">
            <Select value={c.conversa_id ?? 'nenhuma'} onValueChange={v => atualizar(c, { conversaId: v === 'nenhuma' ? null : v })}>
              <SelectTrigger aria-label={`Conversa vinculada de ${c.nome || 'contato'}`} className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="nenhuma">Sem conversa</SelectItem>
                {conversas.map(cv => <SelectItem key={cv.id} value={cv.id}>{cv.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            {c.status !== 'liberado' && <Button size="sm" variant="outline" onClick={() => atualizar(c, { status: 'liberado' })}>Liberar</Button>}
            {c.status !== 'bloqueado' && <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={() => atualizar(c, { status: 'bloqueado' })}>Bloquear</Button>}
          </span>
        </div>)}
        {contatos.data && !contatos.data.length && <p className="py-3 text-xs text-muted-foreground">Nenhum contato de teste cadastrado.</p>}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">O telefone fictício é o que o sistema enxerga: fila e agente funcionam como se fosse WhatsApp.</p>
      </Cartao>

      <Cartao title="Agente">
        <label className="flex items-center justify-between gap-4 border-b pb-3 text-sm">Agente de IA
          <Switch checked={cfg?.agente_ativo??false} disabled={!cfg||cfg.canal_ativo==='desligado'} aria-label="Agente de IA" onCheckedChange={ativo=>void executar('Salvar agente Anne',async()=>{const salvo=await saveConfig({data:{canal_ativo:'ultramsg',fonte_sugestoes:'agente',agente_ativo:ativo}});onConfig?.(salvo);await refresh();})} />
        </label>
        <p className="mt-1 text-xs text-muted-foreground">Anne · assistente virtual CS Lawyers. Desligar aqui é o mesmo que o botão “Pausar a Anne” do topo: ela para em todas as conversas.</p>
        <label className="mt-3 block text-sm">Fonte das sugestões
          <Select value={cfg?.fonte_sugestoes ?? 'ia_manager'} onValueChange={mudarFonte}>
            <SelectTrigger aria-label="Fonte das sugestões" className="mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ia_manager">IA do Manager ADV</SelectItem>
              <SelectItem value="agente">Agente</SelectItem>
            </SelectContent>
          </Select>
        </label>
      </Cartao>

      <Cartao title="Ações do Atendimento">
        <div className="grid gap-1 text-xs sm:grid-cols-2">{(Object.keys(actionLabels) as AttendanceAction[]).map(k => (
          <p key={k} className="flex items-center justify-between gap-2 border-b py-1.5">
            <span>{actionLabels[k]}</span>
            <span className={cfg && etiquetaAcao(k === 'retorno' || k === 'confirmar' || k === 'video' || k === 'contrato' || k === 'cobranca' || k === 'registrarContrato' ? 'enviarMensagem' : k, cfg) .startsWith('Real') ? 'text-success' : 'text-muted-foreground'}>
              {etiquetaAcao(k === 'retorno' || k === 'confirmar' || k === 'video' || k === 'contrato' || k === 'cobranca' || k === 'registrarContrato' ? 'enviarMensagem' : k, cfg ?? { canal_ativo: 'desligado', modo_teste: true, agente_ativo: false, fonte_sugestoes: 'ia_manager' })}
            </span>
          </p>))}
        </div>
      </Cartao>
    </div>}
  </DialogContent></Dialog>;
}
