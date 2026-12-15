// Tipos e constantes do sistema (conversa, mensagem, etapas). Apesar do nome, que ficou por histórico, este arquivo não
// tem mais dados fictícios: as conversas de exemplo usadas pelos testes estão em `src/test/dados-ficticios.ts` (A42,
// 09/12/2026). Exemplos sem uso (sugestões de resposta e frases proibidas de demonstração) saíram.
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
  /** Buscas automáticas no WhatsApp de um arquivo do cliente sem original (14/12/2026, `arquivo-conversa.ts`): no máximo 3. */
  buscaArquivo?: { tentativas: number; ultimaEm: string } | undefined;
  /** Figurinha do WhatsApp: fica na conversa, fora do Drive e da análise de documentos. */
  figurinha?: boolean | undefined;
  /** Situação da mensagem do escritório no canal: simulada (canal desligado), enviada, entregue ou lida. Só avança com confirmação do canal. */
  status?: StatusMensagem | undefined;
  /** Anexo da equipe: guardado até haver recibo do canal; reservado antes do envio para não duplicar. */
  envioAnexo?: { reservadoEm?: string | undefined; enviadoEm?: string | undefined; falhouEm?: string | undefined } | undefined;
  /** Anexo enviado ao cliente com outro nome (11/12/2026): o nome com que foi guardado. `arquivo` é o nome que o cliente recebeu. */
  arquivoOriginal?: string | undefined;
  /** Texto da equipe enviado pelo servidor: reservado com o id gerado no navegador antes de chamar o canal (nova tentativa nunca duplica). */
  envio?: { estado: 'enviando' | 'falhou'; reservadoEm: string; falhouEm?: string | undefined; erro?: string | undefined; ambiguo?: boolean | undefined } | undefined;
  /** Modelo da biblioteca oficial usado nesta mensagem (histórico de utilização). */
  modeloOficial?: { id: string; versao: number } | undefined;
  /** A28: resposta da Anne que saiu do modelo: qual modelo e qual versão do Treinamento estavam em uso. */
  geracaoIA?: { modelo: string; treinamento: string } | undefined;
  /**
   * Triagem antes de qualquer resposta da Anne (filtro comercial até 09/12/2026; `triagem-mensagem.ts` desde 10/12/2026):
   * `comercial` = ignorada (sem resposta, sem aviso); `duvida` = sem resposta, a equipe confere. `categoria` e `origem`
   * dizem o tipo (notificação, robô, propaganda...) e quem decidiu (texto, metadados, ciclo entre robôs, modelo).
   */
  filtroComercial?: {
    resultado: 'comercial' | 'duvida'; motivos: string[]; em: string;
    categoria?: import('./atendimento/filtro-comercial').ClasseAutomatica | 'ambigua' | undefined;
    origem?: import('./atendimento/triagem-mensagem').OrigemTriagem | undefined;
  } | undefined;
  /** WhatsApp: mensagem encaminhada (campo `isForwarded` do UltraMsg, quando vem). Quem encaminha é uma pessoa. */
  encaminhada?: boolean | undefined;
  /** WhatsApp: tipo original quando não é texto, áudio, imagem, vídeo ou documento (botões, lista, modelo de empresa). */
  tipoWhatsApp?: string | undefined;
  /** Chegou com a Anne pausada (início da pausa): fica com a equipe e nunca é respondida depois pela Anne (`pausa-geral.ts`). */
  recebidaNaPausaAnne?: string | undefined;
  /**
   * Buscada no chat do WhatsApp porque o webhook não a gravou (15/12/2026, `resgate-mensagens.ts`): quando entrou no
   * MANAGER ADV e se o escritório já tinha falado com este contato antes dela (então não é cliente novo).
   */
  resgatada?: { em: string; contatoAnterior?: boolean | undefined } | undefined;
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
  /** Arquivo do cliente ainda sem original guardado (só o servidor grava): quando o monitor de 5 min volta a buscar no WhatsApp. */
  arquivosPendentes?: { proxima: string } | undefined;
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


/** Transcrição/resumo da consulta anexados pela equipe (equipamento externo): recibo do armazenamento e do Drive. */
export interface ArquivoConsulta { tipo: 'transcricao' | 'resumo'; nome: string; mime: string; path: string; hash: string; em: string; por: string; driveUrl?: string | undefined; pendenciaDrive?: string | undefined; copiaDrive?: import('./atendimento/arquivos-drive').CopiaDrive | undefined }
