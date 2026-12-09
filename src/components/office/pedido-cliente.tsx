import { useEffect, useId, useMemo, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { Info, Loader2, RotateCcw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { pedirDocumentosCliente } from '@/lib/pedido-documentos.functions';
import { campoSemDado, chaveDocumento, chavePendencia, dataPedido, textoPedidoDocumentos, type ItemPedido } from '@/lib/pedido-documentos';
import { nomeVerificado } from '@/lib/atendimento/biblioteca/selecao';
import type { Conversa } from '@/lib/mock-data';

/*
 * "Pedir ao cliente" (A17, 09/12/2026), na Produção e na Auditoria. Mesmo desenho do "Avisar o cliente" da A30: prévia
 * editável, conferência explícita e envio pela porta da equipe, com o estado vindo do servidor. Só componentes do
 * projeto (Dialog do shadcn/Radix, Checkbox, Textarea); nenhuma dependência nova.
 */

const dia = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

/** "pedido em 09/12" ao lado do item, quando o cliente já recebeu o pedido. */
export function MarcaPedido({ conversa, chave }: { conversa: Conversa; chave: string }) {
  const em = dataPedido(conversa, chave);
  if (!em) return null;
  return (
    <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={`Pedido ao cliente em ${new Date(em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`}>
      pedido em {dia(em)}
    </span>
  );
}

interface Opcao extends ItemPedido {
  pendencia: boolean;
}

export function PedidoCliente({
  aberto,
  onFechar,
  conversa,
  modelo,
  pendencias = [],
}: {
  aberto: boolean;
  onFechar: () => void;
  conversa: Conversa;
  /** "Lembrete de faltantes (proposto)", com a edição salva em Mensagens prontas. */
  modelo: string;
  /** Pendências da revisão (texto interno): aparecem desmarcadas. */
  pendencias?: string[];
}) {
  const enviar = useServerFn(pedirDocumentosCliente);
  const qc = useQueryClient();
  const idTexto = useId();
  const opcoes = useMemo<Opcao[]>(
    () => [
      ...conversa.documentos.filter((d) => !d.recebido).map((d) => ({ chave: chaveDocumento(d), nome: d.nome, pendencia: false })),
      ...pendencias.filter((p) => p.trim()).map((p) => ({ chave: chavePendencia(p), nome: p.trim(), pendencia: true })),
    ],
    [conversa.documentos, pendencias],
  );
  const [marcados, setMarcados] = useState<string[]>([]);
  const [texto, setTexto] = useState('');
  const [editado, setEditado] = useState(false);
  const [conferido, setConferido] = useState(false);
  const [mensagemId, setMensagemId] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const nome = nomeVerificado(conversa);
  const escolhidos = opcoes.filter((o) => marcados.includes(o.chave));
  const textoAuto = textoPedidoDocumentos(modelo, nome, escolhidos.map((o) => o.nome));

  // Ao abrir: documentos pendentes do checklist marcados, pendências desmarcadas, texto montado e um id novo (o mesmo
  // id em "Tentar de novo" faz o servidor devolver o pedido já enviado em vez de mandar outro).
  useEffect(() => {
    if (!aberto) return;
    const iniciais = opcoes.filter((o) => !o.pendencia).map((o) => o.chave);
    setMarcados(iniciais);
    setTexto(textoPedidoDocumentos(modelo, nome, opcoes.filter((o) => iniciais.includes(o.chave)).map((o) => o.nome)));
    setEditado(false);
    setConferido(false);
    setErro('');
    setMensagemId(crypto.randomUUID());
    // Só ao abrir: mudanças da lista enquanto o diálogo está aberto não apagam o que a pessoa escreveu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);
  // Sem edição manual, o texto acompanha a lista marcada.
  useEffect(() => {
    if (aberto && !editado) setTexto(textoAuto);
  }, [aberto, editado, textoAuto]);

  const alternar = (chave: string, v: boolean) => {
    setMarcados((p) => (v ? [...p, chave] : p.filter((c) => c !== chave)));
    setConferido(false);
  };
  const semDado = campoSemDado(texto);
  const pode = escolhidos.length > 0 && texto.trim().length > 0 && !semDado && conferido && !enviando;
  const telefone = conversa.telefone?.trim();
  const fechar = () => !enviando && onFechar();

  const confirmar = async () => {
    if (!pode) return;
    setEnviando(true);
    setErro('');
    try {
      const r = await enviar({ data: { casoId: conversa.id, mensagemId, texto, itens: escolhidos.map(({ chave, nome: n }) => ({ chave, nome: n })) } });
      if (!r.ok) {
        setErro(r.ambiguo ? `${r.erro} O pedido pode ter chegado ao cliente: confira a conversa no Atendimento antes de enviar de novo.` : r.erro);
        return;
      }
      const status = r.mensagem?.status;
      if (status === 'simulada') toast.info('Canal desligado: o pedido ficou registrado na conversa e nada foi enviado ao cliente.');
      else if (!r.registrado) toast.warning('Pedido enviado, mas a data do pedido não foi marcada nos itens. Confira a conversa.');
      else toast.success(r.repetida ? 'Este pedido já tinha sido enviado.' : 'Pedido enviado pelo WhatsApp do escritório.');
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível enviar o pedido.');
    } finally {
      await qc.invalidateQueries({ queryKey: ['casos'] });
      setEnviando(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-h-[85vh] max-w-2xl gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pedir ao cliente</DialogTitle>
          <DialogDescription>Marque o que pedir, confira o texto e envie. O pedido fica na conversa e cada item recebe a data do pedido.</DialogDescription>
        </DialogHeader>
        {opcoes.length ? (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 text-sm font-semibold">O que pedir</legend>
            {opcoes.map((o) => (
              <label key={o.chave} className="flex cursor-pointer items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={marcados.includes(o.chave)} disabled={enviando} onCheckedChange={(v) => alternar(o.chave, v === true)} />
                <span className="min-w-0 flex-1">
                  {o.nome}
                  {o.pendencia && <span className="ml-1.5 text-xs text-muted-foreground">(pendência da revisão)</span>}
                </span>
                <MarcaPedido conversa={conversa} chave={o.chave} />
              </label>
            ))}
            {opcoes.some((o) => o.pendencia) && <p className="text-xs text-muted-foreground">Pendências da revisão são texto interno: marque só as que o cliente pode resolver e ajuste a redação.</p>}
          </fieldset>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum documento pendente no checklist deste caso.</p>
        )}
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={idTexto} className="text-sm font-semibold">
              Texto
            </label>
            {editado && texto !== textoAuto && (
              <Button size="sm" variant="ghost" disabled={enviando} onClick={() => setEditado(false)}>
                <RotateCcw />
                Montar de novo com a lista
              </Button>
            )}
          </div>
          <Textarea
            id={idTexto}
            className="min-h-40"
            value={texto}
            disabled={enviando}
            onChange={(e) => {
              setTexto(e.target.value);
              setEditado(true);
              setConferido(false);
            }}
          />
          {semDado && <p className="text-xs text-destructive">Há um campo entre chaves sem dado. Ajuste o texto antes de enviar.</p>}
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            Texto proposto, ainda sem aprovação da Dra. (decisão D07). A equipe ajusta o modelo em Mensagens prontas, no item “Lembrete de faltantes (proposto)”.
          </p>
        </section>
        <section className="space-y-2 rounded-md border bg-surface-subtle px-3 py-2.5 text-sm">
          <p>
            Vai para <b>{conversa.nome}</b>
            {telefone ? (
              <>
                {' '}
                · <span className="tabular-nums">{telefone}</span>
              </>
            ) : null}
            , pelo WhatsApp do escritório, como mensagem da equipe. Como em todo envio da equipe, a conversa passa para a equipe e a Anne fica pausada.
          </p>
          <label className="flex cursor-pointer items-start gap-2">
            <Checkbox className="mt-0.5" checked={conferido} disabled={enviando} onCheckedChange={(v) => setConferido(v === true)} />
            Conferi a lista e o texto.
          </label>
        </section>
        {erro && (
          <p role="alert" className="text-sm text-destructive">
            {erro}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={enviando} onClick={fechar}>
            Cancelar
          </Button>
          <Button disabled={!pode} onClick={confirmar}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />}
            Enviar pedido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
