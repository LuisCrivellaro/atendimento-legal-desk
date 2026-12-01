import {
  Compass,
  MessageCircle,
  FileText,
  ShieldCheck,
  Landmark,
  Activity,
  Brain,
  Settings,
  ClipboardCheck,
  Users,
  Plug,
  Scale,
  ScrollText,
} from "lucide-react";

// Páginas do sistema, na ordem e nos grupos do menu lateral. Fonte única para o menu e para a paleta de comandos
// (busca rápida), para as duas nunca divergirem. "Fluxo do caso" segue a ordem real de trabalho do escritório.
export type ItemNavegacao = { title: string; url: string; icon: typeof Compass };
export type GrupoNavegacao = { label?: string; flow?: boolean; restrito?: boolean; items: ItemNavegacao[] };

export const NAVEGACAO: GrupoNavegacao[] = [
  { items: [{ title: "Painel", url: "/", icon: Compass }] },
  {
    label: "Fluxo do caso",
    flow: true,
    items: [
      { title: "Atendimento", url: "/atendimento", icon: MessageCircle },
      { title: "Produção", url: "/producao", icon: FileText },
      { title: "Aprovações", url: "/aprovacoes", icon: ClipboardCheck },
      { title: "Auditoria", url: "/auditoria", icon: ShieldCheck },
      { title: "Protocolo", url: "/protocolo", icon: Landmark },
      { title: "Andamentos", url: "/andamentos", icon: Activity },
    ],
  },
  { label: "Cadastros", items: [{ title: "Clientes", url: "/clientes", icon: Users }] },
  // Só advogada sênior e administração acessam o Contencioso (o servidor também barra os demais perfis).
  { label: "Contencioso", restrito: true, items: [{ title: "Processos", url: "/contencioso/processos", icon: Scale }, { title: "Andamentos processuais", url: "/contencioso/andamentos", icon: ScrollText }] },
  {
    label: "Escritório",
    items: [
      { title: "Treinamento de IA", url: "/treinamento", icon: Brain },
      { title: "Configurações", url: "/configuracoes", icon: Settings },
      { title: "Integrações", url: "/integracoes", icon: Plug },
    ],
  },
];

// Atalho do sistema operacional: ⌘ no Mac, Ctrl nos demais.
export const teclaModificadora = () => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl");
