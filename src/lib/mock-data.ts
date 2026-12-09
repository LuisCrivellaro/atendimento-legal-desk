// Dados fictícios — nenhum dado real de cliente.
export type Etapa = "inicial" | "documentos" | "ativo";
export const etapaLabel: Record<Etapa, string> = { inicial: "Atendimento inicial", documentos: "Coleta de documentos", ativo: "Cliente ativo" };

export const PIPELINE = ["Atendimento inicial", "Contrato assinado", "Coleta de documentos", "Produção", "Auditoria IA", "Auditoria humana", "Autuação", "Protocolo", "Cadastro ProJuris", "Andamentos"];
export type Sync = "sincronizado" | "pendente" | "erro";

export interface Mensagem {
  iaExecucao?: import('./atendimento/ana-execution').ExecucaoAna;
  ocultaPara?: string[];
  apagadaParaTodos?: {em:string;por:string};
  /** Correção da equipe (07/12/2026, `apagar-mensagem.ts`): id da mensagem original que este texto substituiu. */
  correcaoDe?: string | undefined;
  /** Original corrigida: id da mensagem nova com o texto corrigido (o texto original continua guardado). */
  corrigidaPor?: string | undefined;
  pdfStart?: { id: string; url: string; nome: string; tipoDocumento: string; descricao: string; bytes: number } | undefined;
  pendenciaPdf?: string | undefined;
  analiseDocumento?: import('./documentos-rules').ResultadoAnalise | undefined; checklistAtualizado?: boolean | undefined; pendenciaChecklist?: string | undefined; erroAnalise?: string | undefined;
  canal?: string; idExterno?: string | undefined; respostaAnaDe?: string;
  /** Chegada ao servidor (relógio do servidor); base da janela de agrupamento de mensagens seguidas do cliente. */
  recebidaEm?: string | undefined;
  /** Mensagem do cliente respondida junto com outra do mesmo turno (id da mensagem que a Anne processou). */
  agrupadaCom?: string | undefined;
  id: string; de: "cliente" | "escritorio" | "sistema"; texto: string; hora: string;
  iaProcessada?: boolean; automacaoKey?: string; dataHora?: string | undefined; autor?: string | undefined; tipoIdentificado?: string | undefined; confirmarTipo?: boolean | undefined; path?: string | undefined; driveUrl?: string | undefined;
  tipo?: "texto" | "documento" | "audio" | "imagem" | "video"; arquivo?: string | undefined; salvoStart?: boolean | undefined;
  /** Áudio: duração em segundos lida do arquivo pelo servidor (OGG/Opus) ou da gravação conferida no servidor. */
  duracaoSeg?: number | undefined;
  /** Cópia ao Google Drive (só o servidor grava): tentativas automáticas e o aviso mostrado no anexo. */
  copiaDrive?: import('./atendimento/arquivos-drive').CopiaDrive | undefined;
  pendenciaDrive?: string | undefined;
  /** Arquivo do cliente que o servidor não conseguiu guardar (motivo para a equipe pedir de novo). */
  erroArquivo?: string | undefined;
  /** Recusa que outra tentativa não resolve (programa, acima de 16 MB): a conversa não oferece "Tentar de novo". */
  erroArquivoFinal?: boolean | undefined;
  /** Figurinha do WhatsApp: fica na conversa, fora do Drive e da análise de documentos. */
  figurinha?: boolean | undefined;
  /** Situação da mensagem do escritório no canal: simulada (canal desligado), enviada, entregue ou lida. Só avança com confirmação do canal. */
  status?: StatusMensagem | undefined;
  /** Anexo da equipe: guardado até haver recibo do canal; reservado antes do envio para não duplicar. */
  envioAnexo?: { reservadoEm?: string | undefined; enviadoEm?: string | undefined; falhouEm?: string | undefined } | undefined;
  /** Texto da equipe enviado pelo servidor: reservado com o id gerado no navegador antes de chamar o canal (nova tentativa nunca duplica). */
  envio?: { estado: 'enviando' | 'falhou'; reservadoEm: string; falhouEm?: string | undefined; erro?: string | undefined; ambiguo?: boolean | undefined } | undefined;
  /** Modelo da biblioteca oficial usado nesta mensagem (histórico de utilização). */
  modeloOficial?: { id: string; versao: number } | undefined;
  /** A28: resposta da Anne que saiu do modelo: qual modelo e qual versão do Treinamento estavam em uso. */
  geracaoIA?: { modelo: string; treinamento: string } | undefined;
  /** Filtro comercial (antes de qualquer resposta da Anne): comunicação comercial ignorada ou dúvida enviada à equipe. */
  filtroComercial?: { resultado: 'comercial' | 'duvida'; motivos: string[]; em: string } | undefined;
  /** Chegou com a Anne pausada (início da pausa): fica com a equipe e nunca é respondida depois pela Anne (`pausa-geral.ts`). */
  recebidaNaPausaAnne?: string | undefined;
  /** Id da mensagem no WhatsApp, lido do eco (message_create): liga os recibos de entrega e leitura à mensagem. */
  idWhatsApp?: string | undefined;
}
export type StatusMensagem = "simulada" | "enviada" | "entregue" | "lida";
export interface Processo { cnj: string; vara: string; status: string; homologado: boolean }
export interface DocItem { id?: string | undefined; nome: string; recebido: boolean }
export interface Conversa {
  nomePerfilWhatsApp?: string | undefined;
  /** Nome que o próprio cliente escreveu na conversa (servidor, `contato-anne.ts`); só nomeia a conversa na tela. */
  nomeInformado?: import('./atendimento/contato-anne').NomeInformado | undefined;
  /** Etiqueta "Atendimento inicial": a Anne aplica ao marcar consulta de cliente novo; a equipe tira ou põe. */
  atendimentoInicial?: import('./atendimento/contato-anne').EtiquetaAtendimentoInicial | undefined;
  tarefasRetorno?: import('./atendimento/ana-contexto').TarefaRetorno[] | undefined;
  /** Avisos operacionais para a equipe (Atendimento e Assessor); nunca vão ao cliente. */
  avisosEquipe?: import('./atendimento/avisos-equipe').AvisoEquipe[] | undefined;
  /** Fila do advogado responsável (Fernando): só o servidor grava; a tela nunca apaga nem reabre uma pendência. */
  encaminhamentos?: import('./atendimento/encaminhamento-advogado').EncaminhamentoAdvogado[] | undefined;
  lastMessageAt?: string | null;
  email?: string | undefined;
  etiquetaAcao?: import('./atendimento/intake-rules').EtiquetaAcao | undefined;
  pastaDrive?: { id: string; url: string } | undefined;
  /** Situação das cópias ao Drive (só o servidor grava; o monitor de 5 min tenta de novo enquanto houver `proxima`). */
  driveSincronia?: import('./atendimento/arquivos-drive').SincroniaDrive | undefined;
  tipoClienteAgenda?: import('./atendimento/intake-rules').TipoCliente;
  agenteAna?: import('./atendimento/ana-rules').AnaState;
  funilInternacional?: import('./atendimento/funil-internacional').FunilInternacional;
  id: string; nome: string; cpf: string; telefone: string; atendimento: string; etapa: Etapa;
  naoLidas: number; etapaPipeline: number; syncs: Sync[]; processos: Processo[];
  documentos: DocItem[]; mensagens: Mensagem[]; contrato?: "gerado" | "enviado" | "visualizado" | "assinado";
  consulta?: { duracao: string; resumo: string; transcricao: string; arquivos?: ArquivoConsulta[] | undefined };
  timeline: { data: string; evento: string }[];
  lidoAte?: string | undefined; modoIA?: import('./atendimento').AIMode | undefined; iaRetida?: string | undefined; horariosOfertados?: string[];
  /** A23: última conferência do cadastro no ProJuris pelo CPF (só leitura; nada é gravado lá). */ cadastroProjuris?: import('./projuris/conferencia').ConferenciaCadastro | undefined;
  /** A24: processo da cópia do ProJuris ligado a este caso pelo número do Protocolo. */ processoProjuris?: import('./projuris/conferencia').ProcessoConferido | undefined;
  /** A07: avisos de gravação que saíram com o link da videochamada (gravado só pelo servidor, com recibo). */ avisosGravacao?: import('./lgpd').AvisoGravacao[] | undefined;
  consultaAgendada?: string | undefined; retornoAgendado?: string | undefined; retornoDuracao?: number | undefined; contratoLink?: string | undefined; contratoEnviadoEm?: string | undefined;
  ultimoPedidoDocumentos?: string | undefined; /** A45: quando o caso entrou na etapa atual (gravado a cada avanço). */ etapaDesde?: string | undefined; /** A17: data do último pedido ao cliente por item (id do checklist ou `pendencia:<texto>`), só com envio aceito. */ documentosPedidos?: Record<string, string> | undefined; videoLink?: string | undefined; automacoesExecutadas?: string[]; tituloCaso?: string | undefined;
}

const docsBase = (r: boolean[]): DocItem[] =>
  ["RG ou CNH", "CPF", "Comprovante de residência", "Carteira de trabalho (CTPS)", "Extrato CNIS", "Laudos médicos"].map((nome, i) => ({ nome, recebido: r[i] ?? false }));

export const conversas: Conversa[] = [
  {
    id: "c1", nome: "Mariana Albuquerque Teixeira", cpf: "412.887.330-15", telefone: "(11) 98812-4471", atendimento: "AT-2026-0418",
    etapa: "documentos", naoLidas: 2, etapaPipeline: 2, syncs: ["sincronizado", "sincronizado", "pendente"], contrato: "assinado",
    processos: [], documentos: docsBase([true, true, true, false, true, false]),
    consulta: { duracao: "38:12", resumo: "Cliente trabalhou 9 anos como auxiliar de produção, afastada por LER/DORT desde 03/2025. Benefício por incapacidade negado pelo INSS em 08/2026. Tese: restabelecimento de auxílio por incapacidade temporária com conversão em aposentadoria por incapacidade permanente.", transcricao: "Dra. Carolina: Boa tarde, Mariana. Pode me contar desde quando sente as dores?\nMariana: Desde o começo de 2025, doutora. Primeiro no punho, depois no ombro…" },
    timeline: [{ data: "02/10/2026", evento: "Primeiro contato via WhatsApp" }, { data: "06/10/2026", evento: "Consulta inicial realizada (gravada)" }, { data: "08/10/2026", evento: "Contrato assinado via ZapSign" }, { data: "09/10/2026", evento: "Pasta criada no Google Drive" }],
    mensagens: [
      { id: "m1", de: "escritorio", texto: "Olá, Mariana! Aqui é a assessora da Dra. Carolina Santos. Para darmos andamento ao seu caso, precisamos dos documentos da lista abaixo.", hora: "09:12" },
      { id: "m2", de: "cliente", texto: "Bom dia! Vou mandar agora o que eu tenho aqui", hora: "10:03" },
      { id: "m3", de: "cliente", texto: "", tipo: "documento", arquivo: "RG_Mariana.pdf", salvoStart: true, hora: "10:04" },
      { id: "m4", de: "cliente", texto: "", tipo: "documento", arquivo: "comprovante_residencia.jpg", salvoStart: true, hora: "10:05" },
      { id: "m5", de: "cliente", texto: "A carteira de trabalho tá com meu marido, mando amanhã. Os laudos preciso pegar no posto, pode ser?", hora: "10:07" },
    ],
  },
  {
    id: "c2", nome: "Rogério Batista Nunes", cpf: "305.119.428-60", telefone: "(21) 99731-0582", atendimento: "AT-2026-0425",
    etapa: "inicial", naoLidas: 1, etapaPipeline: 0, syncs: [], processos: [], documentos: docsBase([]), timeline: [{ data: "19/10/2026", evento: "Primeiro contato via WhatsApp" }],
    mensagens: [
      { id: "m1", de: "cliente", texto: "Boa tarde. Fui demitido semana passada e não pagaram minha rescisão. A doutora atende trabalhista?", hora: "16:41" },
    ],
  },
  {
    id: "c3", nome: "Helena Cardoso Prado", cpf: "198.204.557-02", telefone: "(31) 98455-2290", atendimento: "AT-2026-0377",
    etapa: "ativo", naoLidas: 0, etapaPipeline: 9, syncs: ["sincronizado", "sincronizado", "sincronizado", "sincronizado", "sincronizado", "sincronizado", "sincronizado", "sincronizado", "sincronizado"], contrato: "assinado",
    processos: [
      { cnj: "5004821-37.2026.4.03.6183", vara: "3ª Vara Previdenciária de São Paulo", status: "Aguardando perícia médica marcada pelo juiz", homologado: false },
      { cnj: "1012334-08.2025.8.26.0100", vara: "12ª Vara Cível do Foro Central", status: "Acordo aprovado pelo juiz, aguardando pagamento", homologado: true },
    ],
    documentos: docsBase([true, true, true, true, true, true]),
    timeline: [{ data: "14/07/2026", evento: "Contrato assinado" }, { data: "02/09/2026", evento: "Petição protocolada" }, { data: "15/10/2026", evento: "Perícia designada para 11/11/2026" }],
    mensagens: [
      { id: "m1", de: "escritorio", texto: "Helena, sua perícia foi marcada para 11/11/2026 às 14h30, no Fórum Previdenciário (Av. Paulista, 1682). Leve documento com foto e todos os laudos.", hora: "Ontem" },
      { id: "m2", de: "cliente", texto: "Obrigada! Posso levar acompanhante?", hora: "Ontem" },
      { id: "m3", de: "escritorio", texto: "Pode sim. 🙂", hora: "Ontem" },
    ],
  },
  {
    id: "c4", nome: "Paulo Henrique Siqueira", cpf: "667.903.214-88", telefone: "(41) 99120-7735", atendimento: "AT-2026-0421",
    etapa: "inicial", naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: docsBase([]), contrato: "enviado",
    timeline: [{ data: "15/10/2026", evento: "Primeiro contato" }, { data: "17/10/2026", evento: "Consulta inicial" }, { data: "18/10/2026", evento: "Contrato enviado para assinatura" }],
    consulta: { duracao: "24:50", resumo: "Revisão de aposentadoria — período rural de 1988 a 1996 não reconhecido.", transcricao: "Paulo: Trabalhei na roça com meu pai até 96…" },
    mensagens: [
      { id: "m1", de: "escritorio", texto: "Paulo, enviamos o contrato para assinatura digital. É só abrir o link e seguir as instruções.", hora: "18/10" },
      { id: "m2", de: "cliente", texto: "", tipo: "audio", arquivo: "Áudio 0:42", hora: "18/10" },
    ],
  },
  {
    id: "c5", nome: "Juliana Moreira Lacerda", cpf: "520.348.771-93", telefone: "(11) 97644-1308", atendimento: "AT-2026-0402",
    etapa: "documentos", naoLidas: 0, etapaPipeline: 2, syncs: ["sincronizado", "erro"], contrato: "assinado",
    processos: [], documentos: docsBase([true, true, false, false, false, true]),
    timeline: [{ data: "28/09/2026", evento: "Contrato assinado" }],
    mensagens: [{ id: "m1", de: "cliente", texto: "", tipo: "imagem", arquivo: "laudo_ortopedista.jpg", salvoStart: true, hora: "Sex" }],
  },
];

export const naoPodeDizer = ["garantia de resultado", "prazo de pagamento", "valor da causa", "honorários", "ganhar"];
export const sugestoesIA: Record<string, string> = {
  c1: "Pode sim, Mariana! Envie a carteira de trabalho assim que possível. Os laudos são essenciais para comprovar a incapacidade — quando conseguir no posto, é só fotografar todas as páginas e mandar por aqui.",
  c2: "Boa tarde, Rogério! Sim, a Dra. Carolina atende casos trabalhistas. Vou te enviar alguns horários para uma conversa inicial com ela, tudo bem?",
  c3: "Fique tranquila, Helena. Qualquer dúvida antes da perícia, estou à disposição.",
  c4: "Paulo, recebi seu áudio. Você consegue garantia de que vai ganhar esse caso, o período rural é bem aceito.",
  c5: "Juliana, recebemos o laudo. Ainda faltam o comprovante de residência e a carteira de trabalho.",
};

/** Transcrição/resumo da consulta anexados pela equipe (equipamento externo): recibo do armazenamento e do Drive. */
export interface ArquivoConsulta { tipo: 'transcricao' | 'resumo'; nome: string; mime: string; path: string; hash: string; em: string; por: string; driveUrl?: string | undefined; pendenciaDrive?: string | undefined; copiaDrive?: import('./atendimento/arquivos-drive').CopiaDrive | undefined }
