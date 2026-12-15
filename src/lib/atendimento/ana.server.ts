import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { defaultState, type OfficeState } from '../office';
import { defaultAutomations, newMessage, chosenSlot, formatarHorarioCliente } from '../atendimento';
import { escolherReservaAna } from './calendar-booking';
import { avisarConsultaSemLink, avisarConfirmacaoNaoEnviada } from './situacao-consulta';
import { aplicarAtendimentoInicialAnne, registrarNomeInformado } from './contato-anne';
import { aplicarRegrasAna, expedienteAna, mensagemSemResposta, aceitarRespostaAna, respostaAgendaTeste, priorizarAgendamentoAna, saudacaoClienteNovo, pediuNomeInicialAna, nomePrimeiroContatoAna, nomeParaHorarioPendenteAna, saudacaoInicialAna, linhaDoisHorariosAna, PERGUNTA_HORARIO_ANA, PEDIDO_NOME_AGENDA_ANA, resumoTransbordoAna, validarNome, aceiteSemEscolhaAna, perguntaEscolhaHorarioAna, TEXTO_ENCAMINHAMENTO_AGENDA_ANA, ofertaHorariosAna, PERGUNTA_HORARIO_UNICO_ANA, MOTIVO_HORARIO_NAO_VERIFICADO, horarioNaoVerificadoAna, horariosCitadosAna, perguntaOpcoesAbertasAna, respostaPedidoHorariosAna } from './ana-rules';
import { avisosPendentes, registrarAviso } from './avisos-equipe';
import { rastrear, resumoAuditoriaSemResposta } from './rastreio';
import { agendaDaAnneLigada } from './canal-envio';
import { conferirNoUltramsg, enviarConferido, erroEnvioNaoSaiu } from './envio-conferido';
import { nomeConfiavel, nomeRegistrado, sanearNomesConversa, semVocativoNaoVerificado } from './nome-cliente';
import { classificarAgenda, etiquetaConversa, identificarTipoCliente } from './intake-rules';
import { telefoneRemetenteAna } from './telegram-intake';
import { horarioPermitido, REGRAS_AGENDA_CONTEXTO, REGRAS_AGENDA_RESUMO } from './schedule-rules';
import { decidirAlteracaoConsulta, decidirCancelamentoAna, operacaoExpirada } from './appointment-management';
import { solicitarEmailPendente } from './email-rules';
import { lembreteAtivo, respostaLembreteAna } from './lembrete-consulta';
import { confirmacao40Respondivel, registrarRespostaConfirmacao40, respostaConfirmacao40 } from './confirmacao-consulta';
import { emColeta, perguntaAvaliacaoDocumento, respostaDocumentoColeta } from './coleta';
import { encerramentoRespondivel, respostaEncerramento } from './acompanhamento';
import { textosColeta } from '../respostas-prontas';
import { hora } from './ana-scheduling';
import { pedidoInformacoesConsultaAna, aceiteConsultaAna } from './ana-rules';
import { gatilhoLandingInternacional, passoFunil, MSG_BOAS_VINDAS, REGRAS_REAGENDAMENTO } from './funil-internacional';
import { bloqueiaAgenda, pedidoHumano, pedidoHorarioEspecifico, horarioEspecificoLivre, selecionarOpcoesAmpliadasAna, janelaLeituraAgendaAna, linhaHorarioAna, listaHorariosAna, TEXTO_HORARIOS_MAIS_PROXIMOS_ANA, pedidoOutrasOpcoesAna, pedidoHorarioMaisProximoAna, pedidoHorariosAgoraAna, recusaOpcoesAna, frustracaoHorariosAna, temPreferenciaAna, limitarNomeAna, mensagemConfirmacaoAna } from './ana-scheduling';
import { juntarRespostaAna, MOTIVO_PROMESSA_AGENDA, pedidoAdvogadaAna, semPromessaAgendaAna, violacaoOfertaAna } from './oferta-horarios';
import { atendimentoIniciadoAntesDoTurno, baseAtendimentoInicialAna, decidirAtendimentoInicialAna, respostaAtendimentoInicialAna, soAgradecimentoInicial } from './atendimento-inicial';
import { apenasInsistencia, TEXTOS_CONSULTA } from './consulta-processo';
import { retornoIdentificadoAna, pedidoAgendaRetornoAna, mensagemRetornoAna } from './ana-retomada';
import { podeExecutarAna } from './ana-execution';
import { deveAdiarTurnoSemAgenda, ErroAgendaAdiada, falhaAntesDeGravar, erroAgendaAdiada, ERRO_AGENDA_ADIADA, detalheFalhaAgenda, ESPERA_AGENDA_ADIADA_MS, pontoExecucao, textoAvisoAgendaIndisponivel, type FalhaAgenda } from './agenda-adiada';
// A Anne nunca responde áudio nem fala dele (07/12/2026): para ela, o áudio do cliente não é a última mensagem.
import { registrarAvisoRespostaAudio, semMencaoAudio, ultimaParaAnne } from './audio-anne';
// Pausa geral (07/12/2026): com a Anne pausada nada sai; quem escreve vira aviso para a equipe.
import { anotarMensagemNaPausa } from './pausa-geral.server';
import { estacionarMensagem, falhaPausaIA, iaPausada, novaPausaIA, resultadoSemModelo } from './pausa-ia';
import { contextoPersistente, nomeConhecido, apresentacaoNome, atendimentoIniciado, cobraRetorno, registrarRetorno, resultadoRetorno, semReintroducao } from './ana-contexto';
import { aceiteConviteAtendimentoAna, permiteAgendaRelacionamento, protegerRelacionamentoAna } from './ana-relacionamento';
import { leituraMensagemAna, pedidoConsultaAna, saudacaoRepetidaAna } from './ana-demanda';
import { decidirEncaminhamento, encaminhamentoAberto, encaminhamentoSemModelo, intencaoDaAnne, primeiroNomeCliente, processoRelacionado, sinaisFluxoAnne } from './encaminhamento-advogado';
import { encaminharAoAdvogado } from './encaminhamento.server';
import { reconhecerRelacionamentoAna } from './ana-relacionamento.server';
// Secretaria digital: só age com a flag da área de trabalho ligada (padrão desligado = fluxo idêntico ao anterior).
import { configDoEstado, contextoSecretaria, portasSupabase, secretariaLigada } from './secretaria/secretaria.server';
import { aplicarModo, modoEfetivo, retornoAutomaticoDevido } from './secretaria/modos';
import { ultimaIntervencaoHumana } from './secretaria/origem';
import { encaminharInjecao, encerrarAutomacaoRespondida, iniciarReagendamentoAutomatico, registrarNaoComparecimento, reterRespostaNaoVerificada, tratarMensagemOperacional } from './secretaria/operacional';
import { conferirRespostaAtual, linksOficiais, possivelInjecao } from './secretaria/seguranca';
import { TEMPLATES_OFICIAIS } from './biblioteca/mensagens-oficiais';
import { memoriaEstruturada, REGRAS_MEMORIA } from './secretaria/memoria';
import { contextoFiltroComercial } from './filtro-comercial';
import { decisaoSilencioModelo, limitesCicloRobo, liberarCicloRobo, pedidoClaroDeAtendimento, pedidoDeHorarioValido, registrarTriagem, registroTriagem, triarMensagem, type DecisaoTriagem } from './triagem-mensagem';
import { lerBiblioteca, renderizarOficial } from './biblioteca/renderizar';
import { marcaModelo, nomeVerificado, pedidoRedeSocial, periodoForaExpediente, textoAgendamentoConfirmado, textoForaDoHorario } from './biblioteca/selecao';
// Instruções operacionais da equipe (Treinamento de IA): restrições aplicadas aqui no servidor, relidas na reserva.
import { automacaoSuspensa, ERRO_HORARIO_BLOQUEADO, instrucoesParaContexto, lerInstrucoes, TEXTO_AGENDA_SUSPENSA } from './instrucoes-operacionais';
import { ocupadosAgendaAnne, revalidarInstrucoes } from './instrucoes-operacionais.server';
// Turno do cliente (mensagens seguidas lidas como uma resposta) e estado persistente do agendamento (30/11/2026).
import { inserirRespostaAna, instanteMensagem, soltarAgrupadasCom, substitutaDaApagada, turnoAnteriorDoCliente, turnoDoCliente } from './turno-cliente';
import { pedidoAndamentoForte } from './consulta-processual/intencao';
import { consultaVigente, decidirComConsultaAgendada, lerMensagemComConsulta, linkEntregavel, mensagemEquipeConsultaAgendada, perguntaRemarcarCancelar, registrarDuvidaComAlteracao } from './intencao-consulta-agendada';
import { MODELO_PADRAO_ANA } from '@/lib/ana-claude/claude.server';
import { afirmaEscolhaDeHorario, escolhaDoTurno, opcoesDaPreferenciaDoTurno, escolhaMantida, estadoAgendamento, estadoParaContexto, nomeDoTurno, pedeEscolhaDeHorario, pedidoEspecificoDoTurno, recusaAgendamento, registrarFluxoAgendamento, retrocessoIndevido, semPedidoDeEscolha, type MotivoTransicao } from './fluxo-agendamento';
type Db=SupabaseClient<Database>;

async function assumirAlteracao(db:Db,id:string,messageId:string,eventoId:string,tipo:'cancelar'|'remarcar') {
  let claimed=false;
  await atualizarConversa(db,id,x=>{
    claimed=false;
    if((x.agenteAna?.operacaoConsulta&&!operacaoExpirada(x.agenteAna.operacaoConsulta))||x.agenteAna?.reservaCalendar?.id!==eventoId||ultimaParaAnne(x.mensagens)?.id!==messageId||x.agenteAna?.humano||x.agenteAna?.pausa)return x;
    claimed=true;
    return {...x,agenteAna:{...x.agenteAna,operacaoConsulta:{mensagemId:messageId,eventoId,tipo,desde:new Date().toISOString()}}};
  });
  if(!claimed)throw new Error('Alteração já em andamento ou consulta alterada; conferir antes de repetir.');
}

/** CAS: não substitui mensagens ou edições recebidas durante a geração. */
export async function atualizarConversa(db:Db,id:string,fn:(c:Conversa)=>Conversa) {
  for(let attempt=0;attempt<5;attempt++) {
    const row=await db.from('casos').select('dados,updated_at').eq('id',id).single();
    if(row.error)throw new Error('Conversa indisponível.');
    const next=fn(row.data.dados as unknown as Conversa);
    const result=await db.from('casos').update({dados:JSON.parse(JSON.stringify(next)) as Json,updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',row.data.updated_at).select('id');
    if(result.error)throw new Error('Não foi possível salvar o atendimento.');
    if(result.data?.length)return next;
  }
  throw new Error('Conversa alterada simultaneamente; confira o atendimento.');
}

/**
 * Responde ao turno do cliente que termina em `messageId`. Se o cliente apagou essa mensagem para todos (11/12/2026,
 * `exclusao-whatsapp.ts`) antes de a resposta sair, a Anne não a responde nem a usa: o turno que sobrou é respondido
 * a partir da mensagem real mais nova do cliente, ainda sem resposta (`substitutaDaApagada`).
 */
/**
 * `origem`: quem chama. Turno adiado por falta de leitura da agenda (14/12/2026, `agenda-adiada.ts`) só é retomado
 * pela recuperação do monitor; o webhook repetido não o executa de novo.
 */
export interface OpcoesProcessarAna { origem?: 'webhook' | 'recuperacao' }
interface SaidaTurno { substituta?: string; motivo?: string }

export async function processarAna(db:Db,id:string,messageId:string,request:Request,opcoes:OpcoesProcessarAna={}) {
  let alvo:string|undefined=messageId;
  for(let i=0;alvo&&i<3;i++){
    const saida:SaidaTurno={};
    await processarMensagemAna(db,id,alvo,request,saida,opcoes);
    // Nenhum turno termina sem registro (15/12/2026): caminho que não anotou o motivo aparece assim.
    if(!saida.motivo){saida.motivo='terminou_sem_motivo_anotado';rastrear({etapa:'decisao',motivo:saida.motivo,mensagem:alvo,conversa:id,origem:opcoes.origem??'webhook'});}
    const semResposta=resumoAuditoriaSemResposta(saida.motivo);
    if(semResposta)await Promise.resolve().then(()=>db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'anneSemResposta',p_resumo:semResposta,p_status:/^(?:nao_pede|saudacao)/.test(saida.motivo??'')?'sucesso':'erro'})).catch(()=>undefined);
    alvo=saida.substituta;
  }
}

/**
 * O cliente apagou para todos a mensagem deste turno antes de a resposta sair: devolve a vez às mensagens agrupadas
 * com ela e indica a mensagem real que sobrou, para o turno ser respondido de novo sem a apagada. Só grava quando há
 * o que devolver.
 */
async function turnoSemApagada(db:Db,id:string,canal:string,messageId:string,conhecida?:Conversa):Promise<string|undefined>{
  let c=conhecida;
  if(!c){const row=await db.from('casos').select('dados').eq('id',id).single();if(row.error)return undefined;c=row.data.dados as unknown as Conversa;}
  if(!c.mensagens.find(x=>x.id===messageId)?.apagadaParaTodos||!substitutaDaApagada(c,canal,messageId))return undefined;
  let outra:string|undefined;
  await atualizarConversa(db,id,x=>{outra=substitutaDaApagada(x,canal,messageId);return outra?soltarAgrupadasCom(x,messageId):x;});
  return outra;
}

/** Espera antes de reler o banco quando uma leitura falha no meio do turno (15/12/2026). */
const ESPERA_RELEITURA_MS=400;
const pausaCurta=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));

async function processarMensagemAna(db:Db,id:string,messageId:string,request:Request,saida:SaidaTurno,opcoes:OpcoesProcessarAna={}) {
  const canal = messageId.startsWith('telegram:') ? 'telegram' as const : 'ultramsg' as const;
  // Rastreio (15/12/2026): todo caminho que termina sem resposta diz o motivo no registro do servidor.
  const inicioTurno=Date.now();
  const anotar=(motivo:string,detalhe:Record<string,string|number|boolean|null|undefined>={},etapa:'decisao'|'envio'='decisao')=>{saida.motivo=motivo;rastrear({etapa,motivo,mensagem:messageId,conversa:id,origem:opcoes.origem??'webhook',detalhe:{...detalhe,ms:Date.now()-inicioTurno}});};
  const lerInicio=()=>Promise.all([db.from('casos').select('owner_id,dados').eq('id',id).single(),db.from('atendimento_canal_config').select('*').eq('id',true).single(),db.from('atendimento_contatos_teste').select('contato_externo,telefone_ficticio').eq('conversa_id',id).eq('canal',canal).eq('status','liberado').maybeSingle()]);
  let [row,config,remetente]=await lerInicio();
  // Leitura com erro: mais uma tentativa; depois disso a mensagem continua livre e a recuperação do monitor a retoma.
  if(row.error||config.error||remetente.error){await pausaCurta(ESPERA_RELEITURA_MS);[row,config,remetente]=await lerInicio();}
  if(row.error||config.error||remetente.error){anotar('leitura_falhou',{conversaLida:!row.error,configLida:!config.error,contatoLido:!remetente.error});return;}
  if(config.data.canal_ativo!==canal){anotar('canal_desligado');return;}
  // Anne pausada (botão geral ou chave "Agente de IA"): nenhuma resposta, nem a determinística; a mensagem fica com a
  // equipe, com aviso na conversa, e não é respondida depois pela recuperação nem pela retomada.
  if(!config.data.agente_ativo){
    if(canal==='ultramsg')await anotarMensagemNaPausa(db,{ownerId:row.data.owner_id,conversaId:id,messageId,config:config.data,atualizar:atualizarConversa}).catch(e=>console.error('Aviso da pausa da Anne não gravado',e instanceof Error?e.message:'erro'));
    anotar('anne_pausada');
    return;
  }
  const telefone=telefoneRemetenteAna(canal,remetente.data??undefined,messageId);
  if(!telefone){anotar('contato_nao_liberado');return;}
  // O id vem da linha, nunca de `dados` (que não o guarda, ver `casos.ts`). Sem ele, o pedido de andamento de cliente
  // ativo falhava em `consulta-processo.server.ts` ("Conversa indisponível") e ficava sem resposta (15/12/2026).
  const c={...(row.data.dados as unknown as Conversa),id} as Conversa;
  const ws=await db.from('office_workspace').select('dados').eq('owner_id',row.data.owner_id).maybeSingle();
  if(ws.error)throw new Error('Treinamento indisponível.');
  const state=(ws.data?.dados as unknown as OfficeState)??defaultState;
  const instrucoes=lerInstrucoes(state);
  const mode=c.modoIA??state.automations?.modoIA??defaultAutomations.modoIA;
  const retomada=retornoIdentificadoAna(c,messageId,canal);
  const m=c.mensagens.find(m=>m.id===messageId);
  // Regra obrigatória: áudios/mensagens de voz (audio, ptt) ficam sem resposta da Anne.
  if(m?.tipo==='audio'){anotar('audio');return;}
  // Apagada para todos pelo cliente: nunca respondida; o resto do turno segue pela mensagem real mais nova.
  if(m?.apagadaParaTodos){
    const outra=await turnoSemApagada(db,id,canal,messageId,c);
    if(outra)saida.substituta=outra;
    anotar('mensagem_apagada');
    return;
  }
  // Turno: tudo o que o cliente mandou seguido desde a última mensagem do escritório ("14h" + "Hoje"), em ordem
  // cronológica. Com uma mensagem só, `texto` é exatamente o texto dela (comportamento anterior preservado).
  const turno=turnoDoCliente(c,canal,messageId);
  const texto=turno.ids.length>1?turno.texto:m?.texto??'';
  const textosTurno=turno.textos.length?turno.textos:[m?.texto??''];
  // Triagem obrigatória (10/12/2026, triagem-mensagem.ts), antes da camada operacional, da consulta processual, da
  // agenda e do modelo, em qualquer modo. Notificação automática (pedido, entrega, pagamento, código), outro robô,
  // propaganda, oferta, spam ou ciclo entre robôs não recebem nada: nenhuma chamada ao UltraMsg, à agenda ou ao
  // ProJuris e nenhum fluxo começa; a mensagem fica marcada na conversa. Encaminhada por pessoa, de contato conhecido
  // ou sem pedido aparente: também sem resposta, e a equipe confere. Caso real: "Pedido confirmado! ... será entregue
  // ... entre 07h00 e 08h00 de amanhã" recebeu "Esse horário não está disponível." com horários da agenda.
  let triagemTurno:DecisaoTriagem|undefined;
  if(m&&podeExecutarAna(m)){
    const limites=limitesCicloRobo(process.env);
    const triagem=triarMensagem({conversa:c,mensagemId:messageId,canal,texto,mensagens:turno.mensagens.length?turno.mensagens:[m],limites});
    triagemTurno=triagem;
    console.log(JSON.stringify(registroTriagem(id,messageId,triagem)));
    if(triagem.acao!=='atender'){
      await atualizarConversa(db,id,x=>{const alvo=x.mensagens.find(y=>y.id===messageId);return alvo&&podeExecutarAna(alvo)?registrarTriagem(x,messageId,turno.ids,triagem,new Date(),limites.horas):x;});
      await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'triagemMensagem',p_resumo:`${triagem.acao==='ignorar'?'Mensagem ignorada':'Sem resposta; a equipe confere'} · ${triagem.classificacao} · ${triagem.origem}${triagem.sinais.length?` · ${triagem.sinais.slice(0,2).join(', ')}`:''}`,p_status:'bloqueado'});
      anotar('triagem',{classificacao:triagem.classificacao,acao:triagem.acao});
      return;
    }
    if(triagem.liberarCiclo)await atualizarConversa(db,id,x=>liberarCicloRobo(x));
  }
  // Secretaria digital ligada: fora do Automático só a camada operacional age (respostas dentro de automações
  // ativas no Híbrido); Humano e Bloqueado não enviam nada. A regra de volta ao Automático é opcional e desligada.
  const secretaria=canal==='ultramsg'&&secretariaLigada(state);
  const modoPadrao=state.automations?.modoIA??defaultAutomations.modoIA;
  if(secretaria&&m&&podeExecutarAna(m)){
    if(retornoAutomaticoDevido(c,configDoEstado(state),modoPadrao,ultimaIntervencaoHumana(c))){
      await atualizarConversa(db,id,x=>retornoAutomaticoDevido(x,configDoEstado(state),modoPadrao,ultimaIntervencaoHumana(x))?aplicarModo(x,'automatico',{tipo:'sistema',autor:'regra'},new Date(),'regra configurada de volta ao Automático'):x);
      return processarAna(db,id,messageId,request);
    }
    // Fora do Automático a camada operacional decide sozinha; no Automático só trata a resposta a um reagendamento
    // em andamento (o restante segue a Anne conversacional abaixo).
    const ctx=await contextoSecretaria(db,id,canal);
    // Consulta processual (30/11/2026, só com a chave ligada): no Híbrido, sem mensagem da equipe dentro da janela
    // configurada e sem automação aguardando resposta, a Anne ainda responde pedido de andamento; Humano e Bloqueado
    // nunca (a função confere de novo). O que não for dela volta intacto para a camada operacional.
    if(modoEfetivo(c,modoPadrao).modo==='hibrido'){
      const {tentarConsultaProcessual}=await import('./consulta-processual/fluxo.server');
      const consulta=await tentarConsultaProcessual(db,{conversaId:id,owner:row.data.owner_id,mensagemId:messageId,telefone,contato:remetente.data?.contato_externo??'',texto,turnoIds:turno.ids.filter(x=>x!==messageId),fase:'hibrido',state}).catch(erro=>{console.error('Consulta processual (Híbrido) interrompida',erro instanceof Error?erro.message:'erro');return 'ignorada' as const;});
      if(consulta==='tratada'){anotar('consulta_processual');return;}
    }
    const operacional=await tratarMensagemOperacional(portasSupabase(db,row.data.owner_id,id),ctx,id,messageId);
    if(operacional.tratada||modoEfetivo(c,modoPadrao).modo!=='automatico'){anotar(operacional.tratada?'camada_operacional':'conversa_com_a_equipe',{modo:modoEfetivo(c,modoPadrao).modo});return;}
  }
  // A pausa da IA (chave recusada) não para o que vem antes do modelo: ela é conferida logo antes da geração.
  // Turno adiado por falta de leitura da agenda: só a recuperação o retoma (o webhook repetido falharia no mesmo ponto).
  const soRecuperacao=(x:{iaExecucao?:{adiadaAgenda?:string}})=>!!x.iaExecucao?.adiadaAgenda&&opcoes.origem!=='recuperacao';
  if(!m||!podeExecutarAna(m)||soRecuperacao(m)||c.agenteAna?.humano||c.agenteAna?.pausa){
    anotar(!m?'mensagem_nao_encontrada':c.agenteAna?.pausa?'anne_pausada_na_conversa':c.agenteAna?.humano?'conversa_com_a_equipe':soRecuperacao(m)?'espera_a_agenda':'ja_processada',{execucao:m?.iaExecucao?.estado,tentativas:m?.iaExecucao?.tentativas});
    return;
  }
  let claimed=false;
  // Número desta execução (1 = primeira): decide se a falha de leitura da agenda adia o turno ou vai para a equipe.
  let tentativaTurno=1;
  await atualizarConversa(db,id,current=>{
    claimed=false;
    const target=current.mensagens.find(m=>m.id===messageId);
    if(!target||!podeExecutarAna(target)||soRecuperacao(target)||ultimaParaAnne(current.mensagens)?.id!==messageId||current.agenteAna?.humano||current.agenteAna?.pausa)return current;
    claimed=true;
    tentativaTurno=(target.iaExecucao?.tentativas??0)+1;
    // As outras mensagens do turno são respondidas junto com esta: nunca viram uma segunda resposta.
    return {...current,mensagens:current.mensagens.map(m=>m.id===messageId?{...m,iaProcessada:true,iaExecucao:{estado:'executando' as const,tentativas:(m.iaExecucao?.tentativas??0)+1,desde:new Date().toISOString(),...(m.iaExecucao?.adiadaAgenda?{adiadaAgenda:m.iaExecucao.adiadaAgenda}:{})}}:turno.ids.includes(m.id)&&!m.iaExecucao&&!m.iaProcessada?{...m,iaProcessada:true,agrupadaCom:messageId}:m)};
  });
  if(!claimed){anotar('outra_execucao');return;}
  let efeitosIniciados=false;
  const marcarEfeito=()=>atualizarConversa(db,id,x=>({...x,mensagens:x.mensagens.map(m=>m.id===messageId&&m.iaExecucao?{...m,iaExecucao:{...m.iaExecucao,estado:'enviando' as const}}:m)}));
  const desmarcarEfeito=()=>atualizarConversa(db,id,x=>({...x,mensagens:x.mensagens.map(m=>m.id===messageId&&m.iaExecucao?.estado==='enviando'?{...m,iaExecucao:{...m.iaExecucao,estado:'executando' as const}}:m)}));
  // A Anne decidiu não responder (ou o envio foi barrado antes de sair): a mensagem fica concluída, sem ocupar a
  // recuperação com novas tentativas inúteis nem aparecer como "em andamento" para sempre.
  // O motivo fica na própria mensagem (15/12/2026): o que foi decidido não vira aviso; o resto avisa a equipe depois.
  const encerrarSemResposta=(motivo:string)=>{anotar(motivo);return atualizarConversa(db,id,x=>({...x,...(x.agenteAna?.envioAna?.mensagemId===messageId?{agenteAna:{...x.agenteAna,envioAna:undefined}}:{}),mensagens:x.mensagens.map(y=>y.id===messageId&&(y.iaExecucao?.estado==='executando'||y.iaExecucao?.estado==='enviando')?{...y,iaExecucao:{...y.iaExecucao,estado:'concluida' as const,motivo}}:y)})).then(()=>undefined,()=>undefined);};
  // Anne pausada no meio da resposta (o envio foi barrado antes de sair): encerra e avisa a equipe, nunca em silêncio.
  const avisarSePausada=async()=>{
    if(canal!=='ultramsg')return;
    const k=await db.from('atendimento_canal_config').select('canal_ativo,agente_ativo,atualizado_em').eq('id',true).maybeSingle();
    if(k.error||k.data?.canal_ativo!=='ultramsg'||k.data.agente_ativo!==false)return;
    await anotarMensagemNaPausa(db,{ownerId:row.data.owner_id,conversaId:id,messageId,config:k.data,atualizar:atualizarConversa}).catch(e=>console.error('Aviso da pausa da Anne não gravado',e instanceof Error?e.message:'erro'));
  };
  try {
  if(mode==='Automática'&&canal==='ultramsg'&&c.agenteAna?.pedidosProcesso?.some(p=>p.status==='pendente'&&!p.evento)&&apenasInsistencia(m.texto)) {
    efeitosIniciados=true;
    await marcarEfeito();
    const { enviarAvisoProcesso } = await import('./consulta-processo.server');
    await enviarAvisoProcesso(db,id,TEXTOS_CONSULTA.emConferencia,remetente.data?.contato_externo??'');
    return;
  }
  // Funil de consulta paga Brasil–Portugal: só a partir das mensagens da landing page.
  if(canal==='ultramsg'&&mode==='Automática'&&(c.funilInternacional?c.funilInternacional.etapa!=='pago':gatilhoLandingInternacional(m.texto)&&!c.mensagens.some(x=>x.de!=='cliente'))){
    const funil=c.funilInternacional;
    const passo=funil?passoFunil(funil,m.texto,!!m.arquivo):{mensagem:MSG_BOAS_VINDAS,funil:{etapa:'nome' as const,inicio:new Date().toISOString()}};
    if(!passo){await encerrarSemResposta('funil_sem_proximo_passo');return;}
    efeitosIniciados=true;
    await marcarEfeito();
    const {enviarMensagemSistema}=await import('./envio.functions');
    const sent=await enviarMensagemSistema({supabase:db,conversaId:id,texto:passo.mensagem,motivo:'ana-funil-internacional',contatoEsperado:remetente.data?.contato_externo??'',mensagemOrigem:messageId,controleHumanoEm:c.agenteAna?.controleHumanoEm});
    await atualizarConversa(db,id,x=>registrarNomeInformado({...x,funilInternacional:passo.funil,...(passo.funil.etapa==='conferencia'&&x.funilInternacional?.etapa!=='conferencia'?{timeline:[...x.timeline,{data:new Date().toISOString(),evento:'Funil internacional: comprovante recebido — conferir e clicar em PIX Confirmado.'}]}:{}),agenteAna:{...x.agenteAna,apresentado:true,...(passo.nome?{dados:{...(x.agenteAna?.dados??{nome:'',cpf:'',assunto:'',email:''}),nome:passo.nome}}:{})} as NonNullable<typeof x.agenteAna>,mensagens:[...x.mensagens,newMessage(passo.mensagem,{autor:'Ana · assistente virtual',canal,idExterno:sent.idExterno,respostaAnaDe:messageId,status:'enviada'})]},passo.nome??'',messageId));
    return;
  }
  // "ok" em resposta à confirmação de 40 min registra presença; fora disso, continua sem resposta.
  // No turno, só fica sem resposta quando todas as mensagens são desse tipo ("14h" + "ok" ainda é uma escolha).
  const semRespostaTurno=turno.mensagens.length>1?turno.mensagens.every(x=>mensagemSemResposta(x.texto,!!x.arquivo)):mensagemSemResposta(m.texto,!!m.arquivo);
  if(semRespostaTurno&&!(confirmacao40Respondivel(c,canal)&&respostaConfirmacao40(m.texto))){await encerrarSemResposta('nao_pede_resposta');return;}
  // Conversa que começa com um agradecimento ou uma despedida ("Obrigado, ótima semana") responde a algo dito fora do
  // MANAGER ADV; não é atendimento novo (15/12/2026: uma cliente da casa recebeu a saudação de cliente novo). A próxima
  // mensagem com pedido é atendida normalmente.
  if(canal==='ultramsg'&&soAgradecimentoInicial(c)){await encerrarSemResposta('nao_pede_resposta');return;}
  // Duas saudações seguidas na mesma sessão: o escritório já respondeu à primeira; uma resposta só, sem modelo.
  if(saudacaoRepetidaAna(c,messageId,canal)){await encerrarSemResposta('saudacao_repetida');return;}
  // O filtro comercial que ficava aqui (depois da camada operacional e da consulta processual) passou para a triagem
  // do início desta função em 10/12/2026: antes dele, a camada operacional já lia horários de qualquer mensagem.
  // Instruções dirigidas à IA no texto do cliente: sem chamada ao modelo; a equipe assume (Híbrido) e é avisada.
  if(secretaria&&possivelInjecao(texto)){
    await atualizarConversa(db,id,x=>encaminharInjecao(x,messageId,modoPadrao));
    await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'secretariaInjecao',p_resumo:'Mensagem com instruções para a IA passada à equipe sem resposta automática',p_status:'bloqueado'});
    return;
  }
  // Biblioteca oficial: textos determinísticos, enviados pela camada central (sem modelo, sem reescrita).
  const biblioteca=lerBiblioteca((state as {bibliotecaMensagens?:unknown}).bibliotecaMensagens);
  const responderOficial=async(sel:{texto:string;modelo:{id:string;versao:number}},extra:(x:Conversa)=>Conversa=x=>x)=>{
    efeitosIniciados=true;
    await marcarEfeito();
    const {enviarMensagemSistema}=await import('./envio.functions');
    const sent=await enviarMensagemSistema({supabase:db,conversaId:id,texto:sel.texto,motivo:'ana',contatoEsperado:remetente.data?.contato_externo??'',mensagemOrigem:messageId,controleHumanoEm:c.agenteAna?.controleHumanoEm});
    if(sent.simulado)throw new Error('Canal desligado; resposta não enviada.');
    await atualizarConversa(db,id,x=>extra({...x,agenteAna:{...x.agenteAna,envioAna:undefined},mensagens:inserirRespostaAna(x.mensagens.map(y=>y.id===messageId&&y.iaExecucao?{...y,iaExecucao:{...y.iaExecucao,estado:'concluida' as const}}:y),newMessage(sel.texto,{autor:'Ana · assistente virtual',canal,idExterno:sent.idExterno,respostaAnaDe:messageId,status:'enviada',modeloOficial:sel.modelo}),messageId)}));
    await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'mensagemOficial',p_resumo:`Modelo ${sel.modelo.id} v${sel.modelo.versao}`,p_status:'sucesso'});
  };
  // Pedido do Instagram/LinkedIn da doutora (modelos 10.1/10.2): link oficial, sem chamar o modelo.
  const social=mode==='Automática'&&canal==='ultramsg'?pedidoRedeSocial(m.texto):undefined;
  if(social){
    const oficial=renderizarOficial(social,{},{biblioteca});
    if(oficial.ok){await responderOficial({texto:oficial.texto,modelo:{id:oficial.id,versao:oficial.versao}});anotar('texto_oficial',{modelo:oficial.id},'envio');return;}
  }
  // "Não vou conseguir" à confirmação ou ao lembrete (modo Automático): registra e a Anne já oferece horários reais
  // (reagendamento automático com o modelo oficial 06 ou a lista aprovada), sem chamar o modelo. Sem permissão,
  // consulta sem recibo ou agenda indisponível, segue o fluxo anterior (pergunta remarcar/cancelar).
  if(secretaria&&mode==='Automática'&&!pedidoHumano(texto)&&!automacaoSuspensa(instrucoes,'reagendamento_automatico')){
    const nao40=confirmacao40Respondivel(c,canal)&&respostaConfirmacao40(m.texto)==='nao';
    const naoLembrete=!nao40&&lembreteAtivo(c.agenteAna?.lembreteConsulta,c.consultaAgendada)&&respostaLembreteAna(m.texto)==='nao';
    if(nao40||naoLembrete){
      await atualizarConversa(db,id,x=>registrarNaoComparecimento(x,nao40?'confirmacao_consulta':'lembrete_consulta'));
      const ctxReag=await contextoSecretaria(db,id,canal);
      const reag=await iniciarReagendamentoAutomatico(portasSupabase(db,row.data.owner_id,id),ctxReag,id,'cliente','cliente',{mensagemOrigem:m,controle:c.agenteAna?.controleHumanoEm});
      if(reag.ok){
        efeitosIniciados=true;
        await atualizarConversa(db,id,x=>({...x,mensagens:x.mensagens.map(y=>y.id===messageId&&y.iaExecucao?{...y,iaExecucao:{...y.iaExecucao,estado:'concluida' as const}}:y)}));
        return;
      }
    }
  }
  let modeloUsado:{id:string;versao:number}|undefined;
  // Consulta já reservada nesta execução: a confirmação precisa chegar ao cliente ou virar aviso para a equipe.
  let reservaFeita:{inicio:string}|undefined;
  // Mensagem do cliente respondida (a original ou a que chegou durante a reserva), concluída junto com a original.
  let origemFinal:string|undefined;
    const {gerarRespostaAna}=await import('./ana.functions');
    // Histórico exclusivamente deste contato/canal; nunca material jurídico do caso demonstrativo.
    const memoria=contextoPersistente(c,canal);
    const history=memoria.historico;
    const cobranca=cobraRetorno(texto);
    const etiqueta=etiquetaConversa(c);
    const lista=await db.from('checklist_itens').select('nome,recebido').eq('caso_id',id).eq('owner_id',row.data.owner_id);
    if(lista.error)throw new Error('Checklist indisponível.');
    const email=c.email||c.agenteAna?.dados?.email||'';
    const reconhecimento=await reconhecerRelacionamentoAna(db,row.data.owner_id,c,telefone,canal);
    const localIdentidade=reconhecimento.rel.situacao==='ativo'&&reconhecimento.identidade.tipo==='unico'?reconhecimento.identidade:reconhecimento.identidade.tipo==='duplicado'?reconhecimento.identidade:undefined;
    const rel=reconhecimento.rel;
    // Pergunta de encerramento (S3): "sim" explícito pede horários de retorno (sexta, cliente da casa).
    const enc=encerramentoRespondivel(c,canal)?respostaEncerramento(m.texto):undefined;
    // "Sim" ao convite de atendimento feito a cliente da casa com nova demanda: horários de cadastrado, como o S3.
    const conviteAceito=!rel.consultaInicial&&aceiteConviteAtendimentoAna(m.texto,c.mensagens.filter(x=>x.canal===canal&&x.de==='escritorio').at(-1)?.texto??'');
    const retornoSim=enc==='sim'||conviteAceito;
    const permiteAgenda=permiteAgendaRelacionamento(rel,texto,c)||retornoSim;
    // Cliente ativo com dúvida, questão jurídica ou pedido para falar com a Dra.: mensagem fixa + pendência para o
    // advogado responsável (Fernando), sem modelo (vale também com a IA pausada). Agenda, confirmações, notícias do
    // processo, coleta e mídia seguem com a Anne; com pendência aberta, a mensagem só atualiza a pendência.
    const cfgEncaminhamento=configDoEstado(state).encaminhamento;
    const decisaoEncaminhamento=canal==='ultramsg'?decidirEncaminhamento({ligado:cfgEncaminhamento.ativo&&!automacaoSuspensa(instrucoes,'encaminhamento_advogado'),modo:mode,situacao:rel.situacao,texto,material:!!m.arquivo||['video','imagem','documento'].includes(m.tipo??''),sinais:sinaisFluxoAnne(c,texto,canal,{retornoSim,encerramento:enc}),cobranca,aberto:!!encaminhamentoAberto(c,canal)}):undefined;
    // Saudação do encaminhamento (10/12/2026): também a parte de nome de pessoa do nome salvo na agenda do WhatsApp,
    // nunca o nome de perfil nem códigos da equipe (`nomeVerificado` → `nomeParaCliente`).
    const encaminhar=async(aviso:'enviando'|'fora_horario')=>{const salvoAgenda=await (await import('./nomes-contatos.server')).nomeSalvoDaConversa(db,row.data.owner_id,c);return encaminharAoAdvogado(db,{conversaId:id,messageId,canal,contato:remetente.data?.contato_externo??'',controleHumanoEm:c.agenteAna?.controleHumanoEm,aviso,cadastrado:reconhecimento.identidade.tipo==='unico',
      nomeSaudacao:primeiroNomeCliente(reconhecimento.nome,nomeVerificado(c,salvoAgenda)),marcarEfeito:async()=>{efeitosIniciados=true;await marcarEfeito();},
      dados:{texto,responsavel:cfgEncaminhamento.responsavel,nomeCliente:reconhecimento.nome||nomeConhecido(c,canal),telefone,processo:processoRelacionado(reconhecimento.processos??[],c.mensagens.filter(x=>x.de==='cliente'&&!x.apagadaParaTodos).slice(-5).map(x=>x.texto))}});};
    // Cliente ativo fora do expediente (modelo 03), só com a automação "Resposta fora do horário" ligada:
    // uma vez por período fora do expediente; nesse período a equipe responde (sem resposta gerada pelo modelo).
    if(mode==='Automática'&&canal==='ultramsg'&&state.automations?.foraHorario===true&&rel.situacao==='ativo'&&periodoForaExpediente()){
      const fora=textoForaDoHorario(c.agenteAna?.foraHorarioAvisado,new Date(),biblioteca);
      if(fora&&fora.id!=='anterior')await responderOficial({texto:fora.texto,modelo:{id:fora.id,versao:fora.versao??1}},x=>({...x,agenteAna:{...x.agenteAna,foraHorarioAvisado:fora.periodo}}));
      else await atualizarConversa(db,id,x=>({...x,mensagens:x.mensagens.map(y=>y.id===messageId&&y.iaExecucao?{...y,iaExecucao:{...y.iaExecucao,estado:'concluida' as const}}:y)}));
      // A pendência entra na fila do advogado mesmo fora do expediente (o modelo 03 já respondeu ao cliente).
      if(decisaoEncaminhamento)await encaminhar('fora_horario');
      return;
    }
    // Consulta processual automática (30/11/2026, chave em Automações): pedido de andamento, escolha na lista enviada
    // ou dúvida jurídica de cliente identificado, sem modelo (vale também com a IA pausada). Desligada: nada muda.
    if(canal==='ultramsg'&&mode==='Automática'){
      const {tentarConsultaProcessual}=await import('./consulta-processual/fluxo.server');
      const consulta=await tentarConsultaProcessual(db,{conversaId:id,owner:row.data.owner_id,mensagemId:messageId,telefone,contato:remetente.data?.contato_externo??'',texto,turnoIds:turno.ids.filter(x=>x!==messageId),fase:'antes_modelo',state,marcarEfeito:async()=>{efeitosIniciados=true;await marcarEfeito();}});
      if(consulta==='tratada'){anotar('consulta_processual',{fase:'antes_do_modelo'},'envio');return;}
    }
    // Consulta marcada não decide a intenção (10/12/2026, caso "Posso tirar uma dúvida ??" respondido com "Deseja
    // remarcar ou cancelar esse agendamento?"; docs/ANNE_INTENCAO_CONSULTA_2026-12-10.md). Com consulta vigente, o
    // servidor lê o turno antes do modelo e da pausa da IA (WhatsApp e canal de teste do Telegram): dúvida, pergunta ou
    // pedido de pessoa vai de fato para a equipe (texto fixo); data, horário ou link recebem os dados do recibo;
    // agradecimento e despedida, resposta curta.
    // Cancelar e remarcar seguem os fluxos de sempre, só com pedido explícito. Nada aqui toca na agenda.
    let avisoDuvidaConsulta=false;
    if(mode==='Automática'&&consultaVigente(c)&&!m.arquivo&&!['video','imagem','documento','audio'].includes(m.tipo??'')){
      const lerDecisao=(primeiroNome?:string)=>decidirComConsultaAgendada({textos:textosTurno,inicio:c.consultaAgendada??'',link:linkEntregavel(c),primeiroNome});
      let dc=lerDecisao();
      // Resposta a uma pergunta da Anne em aberto (confirmação de 40 min, lembrete, "Quer mesmo cancelar?", remarcação
      // em andamento, horário aguardando o nome): aqui só o pedido para a equipe; o resto segue o fluxo que perguntou.
      const consentimento=c.agenteAna?.confirmacaoCancelamento;
      const perguntaAberta=(confirmacao40Respondivel(c,canal)&&!!respostaConfirmacao40(m.texto))||(lembreteAtivo(c.agenteAna?.lembreteConsulta,c.consultaAgendada)&&!!respostaLembreteAna(m.texto))||(!!consentimento&&Date.parse(consentimento.expira)>Date.now())||!!c.agenteAna?.alteracaoConsulta||!!c.agenteAna?.horarioPendente;
      const tratar=dc.fluxo==='equipe'||!perguntaAberta&&(dc.fluxo==='dados'||dc.fluxo==='manter'||dc.fluxo==='cortesia');
      console.log(JSON.stringify({evento:'anne_intencao_consulta',conversa:id,fluxo:dc.fluxo,motivo:dc.motivo,tratada:tratar,pergunta_aberta:perguntaAberta}));
      if(tratar){
        // Cliente ativo com o encaminhamento ao advogado ligado: a passagem é a do Fernando (pendência na fila dele).
        if(dc.fluxo==='equipe'&&decisaoEncaminhamento){anotar('encaminhada_ao_advogado',{caso:'consulta_marcada'},'envio');await encaminhar('enviando');return;}
        if(dc.fluxo==='equipe'){
          // Nome só de `nomeParaCliente` (cadastro, registro conferido, apresentação, agenda do WhatsApp), nunca do perfil.
          const salvoAgenda=await (await import('./nomes-contatos.server')).nomeSalvoDaConversa(db,row.data.owner_id,c);
          dc=lerDecisao(nomeVerificado(c,salvoAgenda)??(reconhecimento.identidade.tipo==='unico'?primeiroNomeCliente(reconhecimento.nome):undefined));
        }
        if(!dc.resposta){await encerrarSemResposta('nao_pede_resposta');return;}
        const {responderComConsultaAgendada}=await import('./consulta-agendada.server');
        const enviado=await responderComConsultaAgendada(db,{conversaId:id,messageId,canal,contato:remetente.data?.contato_externo??'',controleHumanoEm:c.agenteAna?.controleHumanoEm,inicio:c.consultaAgendada??'',decisao:dc,textoCliente:texto,marcarEfeito:async()=>{efeitosIniciados=true;await marcarEfeito();}});
        // Envio barrado porque a Anne foi pausada no meio: anota a mensagem no aviso da pausa, como no caminho normal.
        if(enviado==='nao_enviado'||enviado==='conversa_mudou')await avisarSePausada();
        anotar('consulta_agendada',{fluxo:dc.fluxo,resultado:String(enviado)},'envio');
        return;
      }
      // Remarcar ou cancelar com uma dúvida junto: o pedido de alteração segue; a equipe é avisada da dúvida.
      if(dc.avisoDuvida)avisoDuvidaConsulta=true;
    }
    // Antes do modelo só o que é claramente do advogado; com a IA pausada, tudo o que não é agenda/processo (nada fica parado).
    if(decisaoEncaminhamento&&(iaPausada(state)||encaminhamentoSemModelo(texto,cobranca))){anotar('encaminhada_ao_advogado',{caso:'assunto_do_advogado'},'envio');await encaminhar('enviando');return;}
    // Vínculo ativo vem do cadastro (base local sincronizada), nunca do histórico da conversa.
    const classificacao=classificarAgenda({persistida:c.tipoClienteAgenda,local:localIdentidade,autodeclaracao:identificarTipoCliente(texto),contexto:c.agenteAna?.tipoCliente,padraoLead:c.etapa==='inicial'});
    // Funil internacional pago: os horários ofertados após o PIX valem como cliente novo (seg–sex desde 10/12/2026).
    // Lead confirmado pelo reconhecimento (ProJuris ou nova demanda) é cliente novo: a carteira nunca é perguntada.
    const tipoCliente=retornoSim?'cadastrado' as const:c.funilInternacional?.etapa==='pago'?'novo' as const:rel.situacao==='ativo'||rel.situacao==='em_atendimento'?'cadastrado':classificacao.tipo??(rel.consultaInicial?'novo' as const:undefined);
    const clienteLocal=reconhecimento.nome?{nome:reconhecimento.nome,telefone,email}:undefined;
    const identidade=nomeConhecido(c,canal,clienteLocal?.nome??'');
    const introducao=[...textosTurno].reverse().map(apresentacaoNome).find(Boolean)??'';
    // Atendimento inicial (08/12/2026): decisão do servidor, antes do modelo e da pausa da IA. Cliente novo no primeiro
    // turno, com pedido de consulta, de informações, cumprimento, relato ou dúvida jurídica, recebe a mensagem
    // institucional com os horários reais lidos agora; o modelo não escreve nem decide essa resposta. O nome com que o
    // cliente se apresenta neste turno não tira ninguém da saudação (antes tirava).
    const inicial=decidirAtendimentoInicialAna({modo:mode,consultaInicial:rel.consultaInicial,tipoCliente,consultaAgendada:!!c.consultaAgendada,iniciadoAntes:atendimentoIniciadoAntesDoTurno(c,canal,turno.ids.length?turno.ids:[messageId]),retomada:!!retomada,cobranca,textos:textosTurno});
    if(!inicial.inicial&&rel.consultaInicial&&mode==='Automática')console.log(JSON.stringify({evento:'anne_atendimento_inicial',conversa:id,inicial:false,motivo:inicial.motivo}));
    // IA pausada (chave ou conta recusada pelo provedor): segue só o que tem texto final fixo — "sim/ok" à confirmação
    // de presença ou ao lembrete, a cobrança de retorno e o atendimento inicial. O resto fica estacionado e volta para a
    // fila quando a chave for aceita de novo (monitor de 5 min ou botão no Atendimento).
    const pausada=iaPausada(state);
    const presencaFixa=pausada&&mode==='Automática'&&!!c.consultaAgendada&&!pedidoHumano(texto)&&(confirmacao40Respondivel(c,canal)?respostaConfirmacao40(m.texto)==='sim':lembreteAtivo(c.agenteAna?.lembreteConsulta,c.consultaAgendada)&&respostaLembreteAna(m.texto)==='sim');
    if(pausada&&!cobranca&&!presencaFixa&&!inicial.inicial){anotar('estacionada_ia_pausada');await atualizarConversa(db,id,x=>estacionarMensagem(x,messageId));return;}
    // Agenda do turno (07/12/2026). No primeiro contato de cliente novo a leitura começa já, junto com o modelo: a
    // resposta sai com os horários reais e a espera do cliente não soma as duas. Nas outras mensagens a leitura só
    // acontece quando o turno pede horários, como antes. `busyTurno`: undefined = não lida; null = sem leitura.
    // Leitura antecipada só quando a resposta vai usar a agenda: o atendimento inicial (08/12/2026).
    const leadPrimeiraVez=agendaDaAnneLigada(config.data)&&inicial.inicial;
    // Só leitura ao vivo do ProJuris (11/12/2026): falhou, null e nenhum horário é oferecido (a Anne passa o atendimento
    // para a equipe). Antes valiam a cópia de até 15 min e a agenda de reserva (cópia de até 7 dias + Google Agenda).
    // Tipo da falha da leitura deste turno (14/12/2026): decide entre adiar o turno e passar para a equipe.
    let falhaAgenda:FalhaAgenda|undefined;
    const anotarFalhaAgenda=(f:FalhaAgenda)=>{falhaAgenda=f;};
    const agendaAntecipada=leadPrimeiraVez&&tipoCliente?ocupadosAgendaAnne(db,row.data.owner_id,new Date(),janelaLeituraAgendaAna(),tipoCliente,anotarFalhaAgenda).catch(erro=>{console.error('Leitura antecipada da agenda falhou',erro instanceof Error?erro.message:'erro');falhaAgenda??={tipo:'erro'};return null;}):undefined;
    let busyTurno:{start:string;end:string}[]|null|undefined;
    const lerAgendaTurno=async(tipo:NonNullable<typeof tipoCliente>)=>{
      if(busyTurno!==undefined)return busyTurno;
      busyTurno=agendaAntecipada?await agendaAntecipada:await ocupadosAgendaAnne(db,row.data.owner_id,new Date(),janelaLeituraAgendaAna(),tipo,anotarFalhaAgenda).catch(erro=>{console.error(JSON.stringify({evento:'anne_agenda_indisponivel',conversa:id,origem:'leitura_turno',erro:erro instanceof Error?erro.message.slice(0,120):'erro'}));falhaAgenda??={tipo:'erro'};return null;});
      return busyTurno;
    };
    // Sem leitura da agenda neste turno e nada enviado ainda: adia para a recuperação em vez de passar o cliente para a
    // equipe (14/12/2026). Na última tentativa, ou com falha que não passa sozinha, segue o encaminhamento de sempre.
    const adiarSemAgenda=()=>{if(canal==='ultramsg'&&deveAdiarTurnoSemAgenda({tentativa:tentativaTurno,efeitosIniciados,falha:falhaAgenda}))throw new ErroAgendaAdiada(falhaAgenda);};
    // Estado gravado do agendamento, consultado antes de responder (o modelo nunca é a fonte da escolha).
    const agoraTurno=new Date();
    const fluxoAntes=estadoAgendamento(c,agoraTurno);
    const estadoCtx=estadoParaContexto(c,formatarHorarioCliente,agoraTurno);
    const gerada=cobranca?resultadoRetorno(c,canal):presencaFixa?resultadoSemModelo(c.agenteAna?.dados):inicial.inicial?baseAtendimentoInicialAna(c.agenteAna?.dados):await gerarRespostaAna(request,{relacionamento:rel,continuidade:memoria.continuidade,checklist:lista.data,email_cadastrado:email,solicitar_email:c.etapa==='documentos'&&solicitarEmailPendente(lista.data,email),data_hora_atual:new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),dentro_expediente:expedienteAna(),tipo_cliente_agenda:tipoCliente??'em conferência pela equipe; não perguntar ao cliente',area_origem:etiqueta,telefone_informado:telefone??'',regras_agenda:REGRAS_AGENDA_CONTEXTO,modo_ia:mode,vendedor_ativo:state.automations?.vendedor??false,cliente:{...(c.agenteAna?.dados??{}),nome:identidade,...(clienteLocal?{telefone:clienteLocal.telefone,email:clienteLocal.email}:{})},apresentado:atendimentoIniciado(c,canal,messageId),consulta_info:!rel.consultaInicial?{tipo:"acompanhamento",reserva_confirmada:c.consultaAgendada??null}:c.agenteAna?.reservaCalendar?{online:true,gratuita:true,duracao_minutos:30,reserva_confirmada:c.agenteAna.reservaCalendar.inicio}:{online:true,gratuita:true,duracao_minutos:30},horarios_oferecidos:permiteAgenda?c.agenteAna?.horariosTeste??[]:[],temas_proibidos_extra:state.training.proibidos,historico:history,ultima_mensagem:{texto,arquivo:m.arquivo??'',...(turno.ids.length>1?{mensagens_agrupadas:turno.ids.length}:{})},...(estadoCtx?{estado_agendamento:estadoCtx}:{}),exemplos:state.training.exemplos,...(secretaria?{memoria_estruturada:memoriaEstruturada(c,{checklist:lista.data}).resumo,regras_memoria:REGRAS_MEMORIA}:{}),...(instrucoesParaContexto(instrucoes).length?{instrucoes_operacionais:instrucoesParaContexto(instrucoes)}:{})},state.training.instrucoes);
    // A28: modelo e versão do treinamento usados quando a resposta saiu do modelo (texto fixo do servidor não leva).
    const geracaoIA=cobranca||presencaFixa||inicial.inicial?undefined:{modelo:process.env['ANA_MODELO']?.trim()||MODELO_PADRAO_ANA,treinamento:state.training.versaoAtual??'anterior a 09/12/2026'};
    // Segunda barreira (10/12/2026): o modelo leu a mensagem como automática, propaganda ou spam. Nada sai. Pedido claro
    // de atendimento ou sinal de cliente no texto prevalece sobre essa leitura (o modelo pode errar); contato conhecido
    // fica sem resposta e a equipe confere.
    const lidaComoAutomatica=geracaoIA&&gerada.classificacao_mensagem&&gerada.classificacao_mensagem!=='atendimento'?gerada.classificacao_mensagem:undefined;
    if(lidaComoAutomatica&&!pedidoClaroDeAtendimento(texto)&&!triagemTurno?.sinaisCliente.length){
      const d=decisaoSilencioModelo(triagemTurno,lidaComoAutomatica,contextoFiltroComercial(c,messageId,turno.ids).contatoConhecido);
      console.log(JSON.stringify(registroTriagem(id,messageId,d)));
      await atualizarConversa(db,id,x=>registrarTriagem(x,messageId,turno.ids,d));
      await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'triagemMensagem',p_resumo:`${d.acao==='ignorar'?'Mensagem ignorada':'Sem resposta; a equipe confere'} · ${d.classificacao} · modelo`,p_status:'bloqueado'});
      return;
    }
    if(lidaComoAutomatica)console.log(JSON.stringify({evento:'anne_triagem_modelo_descartada',conversa:id,classificacao:lidaComoAutomatica}));
    // Depois da classificação: notícia de processo e agendamento seguem com a Anne; o resto vai para o advogado.
    if(decisaoEncaminhamento&&!intencaoDaAnne(gerada.intencao)){anotar('encaminhada_ao_advogado',{caso:'lida_pelo_modelo',intencao:gerada.intencao},'envio');await encaminhar('enviando');return;}
    const respostaAnterior=c.mensagens.filter(x=>x.canal===canal&&x.de==='escritorio').at(-1)?.texto??'';
    const aceiteCaptacao=rel.consultaInicial&&aceiteConsultaAna(m.texto,respostaAnterior);
    // Pedido de informações de quem já tem consulta marcada fica com a resposta do modelo (07/12/2026): o atalho oferecia
    // "Posso verificar os horários disponíveis para você?" a quem já estava agendado.
    const infoComConsulta=!!c.consultaAgendada&&pedidoInformacoesConsultaAna(texto);
    const raw=rel.consultaInicial&&!infoComConsulta&&!inicial.inicial?priorizarAgendamentoAna(gerada,texto,!retomada&&c.agenteAna?.resultado?.intencao==='agendamento'&&!c.consultaAgendada,respostaAnterior):{...gerada};
    // Nome só do cadastro, do registro conferido ou da apresentação do cliente; o nome do modelo nunca entra (07/12/2026).
    raw.dados_coletados.nome=identidade||introducao||'';
    if(!rel.consultaInicial&&(m.arquivo||['video','imagem','documento'].includes(m.tipo??''))){raw.intencao='documento';}
    if(cobranca){raw.intencao='outro';raw.encaminhar_humano=true;}
    if(retomada){
      raw.dados_coletados.nome=identidade||introducao||'';
      if(!pedidoAgendaRetornoAna(texto)&&raw.intencao==='agendamento')raw.intencao='duvida_geral';
    }
    // Cadastro do e-mail só usa texto validado do cliente, nunca suposição do modelo.
    raw.dados_coletados.email=email;
    if(retornoSim){raw.intencao='agendamento';raw.encaminhar_humano=false;}
    // Aceite sem escolha ("Sim", "Pode ser") a horários reais em aberto responde à oferta, nunca pede a equipe (07/12/2026:
    // a saudação passou a trazer os horários; antes o "Sim" respondia a "Posso verificar os horários?" e era protegido ali).
    if(rel.consultaInicial&&c.agenteAna?.agendaReal===true&&(c.agenteAna.horariosTeste??[]).some(s=>Date.parse(s)>Date.now())&&!pedidoHumano(texto)&&textosTurno.every(aceiteSemEscolhaAna)){raw.encaminhar_humano=false;if(raw.intencao==='outro')raw.intencao='duvida_geral';}
    const consentCancel=c.agenteAna?.confirmacaoCancelamento;
    const pendenteCancel=!!consentCancel&&consentCancel.eventoId===c.agenteAna?.reservaCalendar?.id&&consentCancel.inicio===c.consultaAgendada&&consentCancel.contato===telefone&&Date.parse(consentCancel.expira)>Date.now();
    // Confirmação de 40 min (última mensagem do escritório): "ok" registra presença; "não" nunca cancela a partir desta mensagem.
    const ativa40=confirmacao40Respondivel(c,canal);
    const resposta40=ativa40?respostaConfirmacao40(m.texto):undefined;
    // Resposta ao lembrete das 8h: SIM mantém; NÃO cancela (consentimento gravado após o envio do lembrete) e oferece os novos horários mais próximos.
    const respostaLembrete=!ativa40&&lembreteAtivo(c.agenteAna?.lembreteConsulta,c.consultaAgendada)?respostaLembreteAna(m.texto):undefined;
    const confirmouLembrete=respostaLembrete==='sim'||resposta40==='sim';
    const cancelouLembrete=respostaLembrete==='nao'&&pendenteCancel;
    const decisaoCancel=cancelouLembrete?'confirmar' as const:confirmouLembrete?undefined:decidirCancelamentoAna(m.texto,pendenteCancel&&!ativa40);
    if(resposta40==='nao'&&!pedidoHumano(texto)){raw.intencao='agendamento';raw.encaminhar_humano=false;}
    const alteracao=decisaoCancel==='confirmar'?'cancelar':decisaoCancel==='remarcar'?'remarcar':decisaoCancel==='pedir'||decisaoCancel==='manter'?'perguntar':decidirAlteracaoConsulta(m.texto,!!c.consultaAgendada,c.agenteAna?.alteracaoConsulta);
    const semConsulta=decisaoCancel==='pedir'&&!c.consultaAgendada;
    if(decisaoCancel&&!pedidoHumano(texto)){raw.intencao='agendamento';raw.encaminhar_humano=false;}
    if(alteracao||c.agenteAna?.alteracaoConsulta==='remarcar')raw.intencao='agendamento';
    // Primeiro contato de cliente novo (07/12/2026): pedido de informações ("Gostaria de mais informações", "Como funciona
    // a consulta?") e pedido para falar com advogada também recebem a saudação oficial com os horários reais. Antes,
    // o pedido de informações recebia "Posso verificar os horários disponíveis para você?" e o de advogada ia para a equipe.
    const consultaComAdvogada=inicial.inicial&&pedidoAdvogadaAna(texto);
    const pedidoPessoa=pedidoHumano(texto)&&!consultaComAdvogada;
    // Primeiro contato = decisão determinística acima (08/12/2026); antes dependia também da leitura do modelo
    // (urgência) e de não haver nome no turno.
    const primeiroContato=inicial.inicial;
    if(primeiroContato){raw.intencao='agendamento';raw.encaminhar_humano=false;}
    // Horários já oferecidos nesta conversa: dão sentido a "não apareceu", "pode mandar novamente?" (11/12/2026).
    const ofertaAnteriorTurno=horariosCitadosAna(respostaAnterior).length>0||(c.agenteAna?.horariosTeste??[]).length>0||(c.agenteAna?.horariosApresentados??[]).length>0;
    let bloqueada=!permiteAgenda||cobranca||!primeiroContato&&bloqueiaAgenda(texto,raw.intencao,{ofertaAnterior:ofertaAnteriorTurno})||pedidoPessoa;
    const oferecidos=c.agenteAna?.horariosTeste??[];
    // Um horário só oferecido ("Esse horário fica bom para você?") e o cliente aceita ("Sim", "Pode ser"): é a escolha.
    const ofertaUnica=c.agenteAna?.agendaReal===true?oferecidos.filter(s=>Date.parse(s)>agoraTurno.getTime()):[];
    const aceitouUnico=ofertaUnica.length===1&&respostaAnterior.includes(PERGUNTA_HORARIO_UNICO_ANA)&&textosTurno.every(aceiteSemEscolhaAna)?ofertaUnica[0]:undefined;
    // Escolha lida no turno inteiro ("14h" + "Hoje" = hoje às 14h); com uma mensagem só, a mesma leitura de antes.
    const escolhaTurno=escolhaDoTurno(oferecidos,textosTurno,agoraTurno)??aceitouUnico;
    // Preferência que ainda deixa mais de uma opção oferecida ("Sexta" + "De manhã", "Amanhã", "À tarde"): a Anne pergunta
    // só entre elas, sem reler a agenda nem tirar da oferta os horários mais próximos que o cliente aceitou (11/12/2026).
    const opcoesPreferencia=!escolhaTurno&&!primeiroContato&&!bloqueada&&(!c.consultaAgendada||c.agenteAna?.alteracaoConsulta==='remarcar')?opcoesDaPreferenciaDoTurno(ofertaUnica,textosTurno,agoraTurno):[];
    if(opcoesPreferencia.length>1){raw.encaminhar_humano=false;if(raw.intencao==='outro')raw.intencao='duvida_geral';}
    if(!bloqueada&&(escolhaTurno??(turno.ids.length<=1?chosenSlot(oferecidos,m.texto):undefined)))raw.intencao='agendamento';
    const teste=agendaDaAnneLigada(config.data);
    const previous=c.mensagens.filter(m=>m.canal===canal&&m.de==='escritorio').at(-1)?.texto??'';
    // Resposta direta à saudação oficial ("Qual o seu nome?"): texto curto só com letras vale como nome.
    // Horário já escolhido aguardando o nome: vale mesmo se outra mensagem entrou no meio ou se passou mais
    // tempo; a reserva revalida a disponibilidade antes de confirmar.
    // Escolha não gravada antes do pedido do nome (o erro de 30/11/2026): recupera do turno inteiro do cliente que
    // levou a esse pedido ("14h" + "Hoje"), lido na data em que foi escrito.
    const turnoPedido=!c.agenteAna?.horarioPendente&&/nome completo/i.test(previous)?turnoAnteriorDoCliente(c,canal,messageId):undefined;
    const refPedido=turnoPedido?.mensagens.at(-1);
    const recuperado=turnoPedido?escolhaDoTurno(oferecidos,turnoPedido.textos,new Date(refPedido&&Number.isFinite(instanteMensagem(refPedido))?instanteMensagem(refPedido):Date.now())):undefined;
    const pendenteSalvo=c.agenteAna?.horarioPendente??recuperado;
    const aguardaNome=!!pendenteSalvo&&Date.parse(pendenteSalvo)>Date.now();
    // Pedido de horários (11/12/2026, regra da Dra. Carolina): reenvio ("Não apareceu a hora", "Não recebi os horários",
    // "Pode mandar novamente?", "Não consegui visualizar"), lista ("Quais são os horários?", "Qual horário tem
    // disponível?") ou atendimento imediato ("Pode ser agora", "Qualquer horário serve"). O servidor relê a agenda do
    // ProJuris agora e a resposta traz os horários reais mais próximos, em texto simples; nunca "Vou enviar novamente"
    // nem "Qual dos horários anteriores fica melhor?". Escolha feita ou gravada, consulta marcada (fora da remarcação),
    // pedido de pessoa, cobrança e o atendimento inicial seguem os fluxos de sempre.
    const pedidoHorarios=!primeiroContato&&permiteAgenda&&!cobranca&&!pedidoPessoa&&!escolhaTurno&&!aguardaNome&&!decisaoCancel&&alteracao!=='cancelar'&&(!c.consultaAgendada||alteracao==='remarcar'||c.agenteAna?.alteracaoConsulta==='remarcar')?pedidoHorariosAgoraAna(texto,{ofertaAnterior:ofertaAnteriorTurno}):undefined;
    if(pedidoHorarios){raw.intencao='agendamento';raw.encaminhar_humano=false;bloqueada=false;}
    // Pedido de horário específico no turno ("Amanhã" + "14h"), que pode não estar entre os oferecidos.
    const pedidoTurno=pedidoEspecificoDoTurno(textosTurno,agoraTurno);
    // O cliente trocou a escolha gravada neste turno (outro horário oferecido ou um horário específico diferente).
    const trocouEscolha=aguardaNome&&(!!escolhaTurno&&escolhaTurno!==pendenteSalvo||!!pedidoTurno&&Date.parse(pedidoTurno.iso)!==Date.parse(pendenteSalvo??''));
    // Nome no turno (inteiro ou em partes); fora do pedido de nome, só vale com escolha pendente ou feita neste turno.
    const podeNome=aguardaNome||!!escolhaTurno;
    const respostaNome=introducao||nomeDoTurno(textosTurno,t=>nomePrimeiroContatoAna(t,previous)||(podeNome?nomeParaHorarioPendenteAna(t):''));
    if(respostaNome&&!raw.dados_coletados.nome.trim()){raw.dados_coletados.nome=respostaNome;}
    // Nome que o cliente escreveu neste turno, validado aqui (nunca o do modelo): nomeia a conversa na lista (contato-anne.ts).
    const nomeCliente=nomeConfiavel(respostaNome);
    // Nome e escolha no mesmo turno ("14h" + "Hoje" + "Maria Souza"): segue para a reserva, como com escolha pendente.
    const nomeComEscolha=!!respostaNome&&!!escolhaTurno&&(!aguardaNome||trocouEscolha);
    // Com escolha pendente, o nome recebido conclui o agendamento: nunca transferir para a equipe nesse passo.
    if(permiteAgenda&&!cobranca&&!retomada&&respostaNome&&(aguardaNome||nomeComEscolha)&&!pedidoHumano(texto)){raw.intencao='agendamento';raw.encaminhar_humano=false;bloqueada=false;}
    const nome=raw.dados_coletados.nome.trim()||nomeRegistrado(c)||'';
    // Horário oferecido antes de uma instrução que o bloqueou: a reserva relê as instruções e oferece novas opções.
    let horarios=(c.agenteAna?.horariosTeste??[]).filter(s=>tipoCliente&&horarioPermitido(s,tipoCliente)&&Date.parse(s)>Date.now());
    let agendaReal=c.agenteAna?.agendaReal===true&&horarios.length>0;
    // Horário já escolhido aguardando o nome completo: o nome recebido autoriza reservar esse horário (revalidado na reserva).
    const pendenteNome=!!respostaNome&&aguardaNome&&!trocouEscolha;
    // No primeiro contato o nome ("Oi, sou a Maria Souza, quero agendar") só é guardado: a saudação com os horários sai
    // igual. Antes ele bloqueava a leitura da agenda e o cliente ficava sem saudação nem horários (07/12/2026).
    const recebeuNome=!primeiroContato&&!pendenteNome&&!nomeComEscolha&&!!respostaNome&&!cobranca&&!pedidoAgendaRetornoAna(texto);
    if(recebeuNome){raw.intencao='duvida_geral';raw.encaminhar_humano=false;bloqueada=true;}
    // Só horários da agenda real contam como já oferecidos; fictícios salvos antes da correção nunca foram mostrados.
    const historicoHorarios=[...new Set([...(c.agenteAna?.horariosApresentados??[]),...(c.agenteAna?.agendaReal===true?oferecidos:[]),...(c.horariosOfertados??[]),...(c.consultaAgendada?[c.consultaAgendada]:[])])];
    // Escolha resolvida no turno não é pedido de outras opções ("Terça" + "De manhã").
    const outras=!escolhaTurno&&!opcoesPreferencia.length&&pedidoOutrasOpcoesAna(texto)||decisaoCancel==='remarcar';
    // Recusa das opções já oferecidas ("Nenhum desses horários funciona", "esses não dão"): é pedido de novos horários,
    // lidos agora na agenda, mesmo que o modelo tenha lido outra intenção (08/12/2026).
    if(outras&&!bloqueada&&permiteAgenda&&!cobranca&&!c.consultaAgendada&&historicoHorarios.length&&recusaOpcoesAna(texto))raw.intencao='agendamento';
    // Pergunta por horário mais próximo ("tem algo mais cedo?", "nada antes de segunda?", "tem hoje?"): a agenda é relida
    // agora e a resposta traz os primeiros horários livres, mesmo que o modelo tenha lido outra intenção (10/12/2026).
    const maisProximo=outras&&!decisaoCancel&&pedidoHorarioMaisProximoAna(texto);
    if(maisProximo&&!bloqueada&&permiteAgenda&&!cobranca&&!c.consultaAgendada)raw.intencao='agendamento';
    const repetida=(c.agenteAna?.listasHorarios??0)>0||historicoHorarios.length>0;
    const pedidosOutras=(c.agenteAna?.pedidosOutrasOpcoes??0)+(outras&&!temPreferenciaAna(texto)?1:0);
    const aceitouPendente=!!c.agenteAna?.horarioPendente&&!!c.agenteAna.horarioPendenteDesde&&Date.now()-Date.parse(c.agenteAna.horarioPendenteDesde)<30*60000&&/^(?:sim|pode|pode marcar|sim pode|sim por favor|confirmo|confirmar)[.!\s]*$/i.test(m.texto.trim());
    // No atendimento inicial a resposta é sempre a mensagem institucional com 2 horários (08/12/2026): horário pedido no
    // primeiro turno é tratado na resposta seguinte do cliente.
    // Horário citado só vale como pedido com intenção de agendar (10/12/2026): proposta ou pergunta do cliente, mensagem
    // curta só com o horário ou agendamento em andamento. Aviso de terceiro ("será entregue entre 7h e 8h") e conteúdo
    // automático encaminhado nunca viram "Esse horário não está disponível".
    const agendaEmCurso=aguardaNome||ofertaUnica.length>0||!!alteracao||c.agenteAna?.alteracaoConsulta==='remarcar'||outras||retornoSim||pedidoConsultaAna(texto);
    const horarioCitadoValido=!triagemTurno?.conteudoAutomatico&&pedidoDeHorarioValido(turno.ids.length>1?pedidoTurno?.texto??'':m.texto,{contextoAgenda:agendaEmCurso});
    const especifico=!bloqueada&&!primeiroContato&&horarioCitadoValido?(turno.ids.length>1?pedidoTurno?.iso:pedidoHorarioEspecifico(m.texto)):undefined;
    // Uma pergunta de disponibilidade nunca autoriza uma reserva, mesmo em horário já oferecido.
    const consultaEspecifica=!!especifico&&(/\?|\b(?:tem|livre|disponivel|disponível)\b/i.test(turno.ids.length>1?pedidoTurno?.texto??'':m.texto)||!oferecidos.some(s=>Date.parse(s)===Date.parse(especifico)));
    const selecionado=pendenteNome?pendenteSalvo:!bloqueada&&!consultaEspecifica?(aceitouPendente?c.agenteAna?.horarioPendente:escolhaTurno??(turno.ids.length<=1?chosenSlot([...(c.agenteAna?.horariosTeste??[]),...(c.horariosOfertados??[])],m.texto):undefined)):undefined;
    if(!bloqueada&&(especifico||selecionado||aceitouPendente))raw.intencao='agendamento';
    if(!aceiteCaptacao&&!primeiroContato&&!pendenteNome&&!selecionado&&!especifico&&!aceitouPendente&&!outras&&!pedidoHorarios&&!alteracao&&!pedidoAgendaRetornoAna(texto)&&!retornoSim&&raw.intencao==='agendamento')raw.intencao='duvida_geral';
    const gerenciarExistente=!!c.consultaAgendada&&alteracao!=='remarcar'&&c.agenteAna?.alteracaoConsulta!=='remarcar';
    let horarioPendente:string|undefined;
    // Escolheu um dos horários oferecidos sem nome: guardar a escolha e pedir só o nome completo.
    const pedirNome=!!selecionado&&!pendenteNome&&!nome&&!!tipoCliente&&!!telefone&&mode==='Automática'&&!bloqueada;
    let semPeriodo=false;
    let indisponivel=false;
    // Telefone com mais de um cadastro na base: a Ana não classifica por conta própria; a equipe confirma o vínculo.
    if(classificacao.fonte==='duvida'&&!tipoCliente&&raw.intencao==='agendamento'){raw.encaminhar_humano=true;raw.motivo_aprovacao='Telefone vinculado a mais de um cadastro; a equipe confirma o vínculo antes de agendar.';bloqueada=true;}
    // Agenda do ProJuris sem leitura neste turno (nem cópia recente): nenhum horário é oferecido, o atendimento vai para
    // a equipe e ela é avisada (07/12/2026).
    let agendaIndisponivel=false;
    // Agenda lida, mas sem nenhum horário livre nem na janela ampliada (45 dias úteis): também vai para a equipe.
    let semHorario=false;
    // Janela (em dias úteis) em que a oferta deste turno foi procurada: 15, ampliada para 30 e 45 sem horário livre.
    let diasOferta=15;
    // Horários lidos agora na agenda (para conferir os horários citados na resposta).
    let horariosLidos:string[]=[];
    if(teste&&tipoCliente&&telefone&&raw.intencao==='agendamento'&&!bloqueada&&!selecionado&&!gerenciarExistente&&!semConsulta&&!recebeuNome&&(aceiteCaptacao||primeiroContato||nome||consultaEspecifica||retornoSim||outras||!!pedidoHorarios||/horarios|horários/.test(texto))){
      // Bloqueios e suspensões das instruções operacionais vigentes entram como ocupados (sem oferta).
      // Até 07/12/2026, com o ProJuris fora a Anne usava uma agenda vazia e oferecia como livres horários ocupados.
      const busy=await lerAgendaTurno(tipoCliente);
      if(!busy){
        adiarSemAgenda();
        agendaIndisponivel=true;agendaReal=false;horarios=[];
      }else{
        agendaReal=true;
        if(consultaEspecifica&&especifico&&horarioEspecificoLivre(especifico,busy,tipoCliente)){
          horarioPendente=especifico;horarios=[especifico];
        }else{
          indisponivel=consultaEspecifica;
          // Sempre do mais próximo para o mais distante (10/12/2026). Só a recusa ou o pedido de outras opções tira os
          // horários já oferecidos; antes, toda oferta depois da primeira tirava os dias já oferecidos e pulava hoje/amanhã.
          const opcoes=selecionarOpcoesAmpliadasAna(busy,new Date(),tipoCliente,primeiroContato?'':texto,primeiroContato?[]:historicoHorarios,!primeiroContato&&outras);
          horarios=opcoes.slots;semPeriodo=opcoes.semPeriodo;diasOferta=opcoes.diasUteis;
          semHorario=primeiroContato&&!horarios.length;
        }
        horariosLidos=horarios;
      }
    }
    // Atendimento inicial: a resposta é montada só pelo servidor (mensagem institucional com os horários lidos agora, ou
    // a saudação com o encaminhamento aprovado). Os filtros de tema e de urgência das respostas do modelo não trocam esse
    // texto, que não responde dúvida jurídica; a urgência continua marcada para a equipe.
    const r=primeiroContato?respostaAtendimentoInicialAna(raw,{horarios,agendaReal,agendaIndisponivel,semHorario,urgente:inicial.urgente}):saudacaoClienteNovo(aplicarRegrasAna(raw,mode,texto,state.training.proibidos,{teste,horarios,ultimaResposta:previous,agendaReal,tipoCliente,nome,telefone,emailPendente:c.etapa==='documentos'&&solicitarEmailPendente(lista.data,email),consultaInicial:rel.consultaInicial&&!infoComConsulta,consultaComAdvogada}),texto,{apresentado:!primeiroContato,tipoCliente,horarios,agendaReal,agendaIndisponivel,semHorario});
    if(canal==='ultramsg'&&mode==='Automática') {
      const {consultaProcessualLigada,tentarConsultaProcessual}=await import('./consulta-processual/fluxo.server');
      if(await consultaProcessualLigada(db,state,remetente.data?.contato_externo??telefone,row.data.owner_id)){
        // Consulta nova ligada: a classificação do modelo só reforça a leitura do pedido (o fluxo anterior não roda).
        if(raw.intencao==='consulta_processo'||raw.intencao==='processo'){
          const consulta=await tentarConsultaProcessual(db,{conversaId:id,owner:row.data.owner_id,mensagemId:messageId,telefone,contato:remetente.data?.contato_externo??'',texto,turnoIds:turno.ids.filter(x=>x!==messageId),intencaoModelo:raw.intencao,fase:'depois_modelo',state,marcarEfeito:async()=>{efeitosIniciados=true;await marcarEfeito();}});
          if(consulta==='tratada'){anotar('consulta_processual',{fase:'depois_do_modelo'},'envio');return;}
        }
      }else{
        const { fluxoProcessoReal } = await import('./consulta-processo.server');
        efeitosIniciados=true;
        await marcarEfeito();
        if(await fluxoProcessoReal(db,{conversa:c,owner:row.data.owner_id,telefone,contato:remetente.data?.contato_externo??'',texto:m.texto,intencao:raw.intencao,messageId})){anotar('consulta_processual',{fase:'fluxo_anterior'},'envio');return;}
        efeitosIniciados=false;
      }
      // Pedido de andamento que nenhum fluxo respondeu (03/12/2026): antes virava rascunho silencioso e o cliente
      // ficava sem resposta. Cliente ativo ou pedido claro recebe a mensagem fixa de encaminhamento e a pendência
      // do Fernando (sem dado do processo); o rascunho fica só para quem não é cliente nem pediu claramente.
      if(raw.intencao==='consulta_processo'&&!r.encaminhar_humano&&(rel.situacao==='ativo'||pedidoAndamentoForte(texto))){anotar('encaminhada_ao_advogado',{caso:'andamento_sem_resposta'},'envio');await encaminhar('enviando');return;}
    }
    // Caminhos excluídos ou outros modos nunca liberam conteúdo processual produzido pelo modelo.
    if(raw.intencao==='consulta_processo'&&!r.encaminhar_humano){r.acao='rascunho';r.motivo_aprovacao='Notícia processual exige revisão individual.';}
    const saudou=saudacaoInicialAna(r.mensagem);
    const opcoesAbertas=c.agenteAna?.agendaReal===true?(c.agenteAna.horariosTeste??[]).filter(s=>Date.parse(s)>Date.now()):[];
    // Com opções em aberto, a pergunta as escreve de novo (11/12/2026): "Qual das opções já apresentadas…" dependia de o
    // cliente ter visto a mensagem anterior.
    if(recebeuNome&&mode==='Automática'&&!r.encaminhar_humano&&!r.urgente){r.acao='enviar';r.motivo_aprovacao='';r.mensagem=opcoesAbertas.length?`Obrigada, ${nome}. ${perguntaOpcoesAbertasAna(opcoesAbertas)}`:`Obrigada, ${nome}. Vou manter o contexto do seu atendimento.`;r.proximo_passo='Nome recebido; manter solicitação e ofertas anteriores.';}
    // Aceite sem escolha ("Siim está ótimo", "Pode ser", "👍") depois de horários reais oferecidos (07/12/2026): a Anne
    // pergunta qual deles, sem ler a mensagem como nome e sem reapresentar a lista.
    if(!primeiroContato&&!pedidoHorarios&&mode==='Automática'&&permiteAgenda&&!cobranca&&!pedidoHumano(texto)&&!r.encaminhar_humano&&!r.urgente&&!recebeuNome&&!respostaNome&&!selecionado&&!especifico&&!aceitouPendente&&!pendenteSalvo&&!horarioPendente&&!c.consultaAgendada&&!alteracao&&!decisaoCancel&&!outras&&!agendaIndisponivel&&opcoesAbertas.length>=2&&textosTurno.every(aceiteSemEscolhaAna)){r.acao='enviar';r.motivo_aprovacao='';r.mensagem=perguntaEscolhaHorarioAna(opcoesAbertas);r.proximo_passo='Aceite sem escolha; aguardar qual dos horários oferecidos fica melhor.';}
    // Preferência com mais de uma opção oferecida (11/12/2026): "Perfeito! 😊 Qual horário fica melhor para você: amanhã
    // (sexta-feira, 30/10) às 9h30 ou às 10h?", só com os horários reais já oferecidos que a preferência aponta.
    if(opcoesPreferencia.length>1&&!pedidoHorarios&&mode==='Automática'&&permiteAgenda&&!cobranca&&!pedidoHumano(texto)&&!r.encaminhar_humano&&!r.urgente&&!recebeuNome&&!selecionado&&!especifico&&!aceitouPendente&&!horarioPendente&&!decisaoCancel&&!agendaIndisponivel){r.acao='enviar';r.motivo_aprovacao='';r.mensagem=`Perfeito! 😊 ${perguntaOpcoesAbertasAna(opcoesPreferencia)}`;r.proximo_passo='Preferência com mais de uma opção; aguardar qual dos horários oferecidos fica melhor.';}
    if(aceiteCaptacao&&agendaReal&&!nome&&!r.encaminhar_humano){r.acao=mode==='Automática'?'enviar':mode==='Sugerir'?'rascunho':'nenhuma';r.motivo_aprovacao='';}
    // ProJuris fora (e sem cópia recente): nem horários novos nem os oferecidos antes saem como livres (as regras
    // devolviam a lista antiga ou horários de simulação). Até 07/12/2026 o cliente recebia "Vou confirmar os horários
    // livres na agenda e te retorno por aqui." e ninguém retornava; agora o atendimento passa de fato para a equipe
    // (humano no mesmo salvamento, aviso prioritário) e a resposta diz só isso.
    if(agendaIndisponivel&&!saudacaoInicialAna(r.mensagem)&&r.intencao==='agendamento'&&!r.encaminhar_humano){r.acao=mode==='Automática'?'enviar':mode==='Sugerir'?'rascunho':'nenhuma';r.motivo_aprovacao='';r.encaminhar_humano=true;r.mensagem=TEXTO_ENCAMINHAMENTO_AGENDA_ANA;r.proximo_passo='Agenda do ProJuris sem leitura (nem cópia recente); nenhum horário oferecido. Equipe: oferecer horários conferidos no ProJuris.';}
    if(pedirNome&&selecionado&&!r.encaminhar_humano&&!r.urgente){horarioPendente=selecionado;r.acao='enviar';r.intencao='agendamento';r.motivo_aprovacao='';r.mensagem=PEDIDO_NOME_AGENDA_ANA;r.proximo_passo='Horário escolhido; aguardar nome completo para reservar.';}
    if(!saudou&&!recebeuNome&&agendaReal&&!selecionado&&!horarioPendente&&!gerenciarExistente&&r.acao==='enviar'&&r.intencao==='agendamento'&&!r.motivo_aprovacao){
      r.mensagem=listaHorariosAna(horarios,new Date(),repetida);
      if(frustracaoHorariosAna(texto)&&horarios.length)r.mensagem=r.mensagem.replace(/^[^\n]+/,'Desculpe! Aqui vão opções diferentes:');
      if(maisProximo&&horarios.length)r.mensagem=r.mensagem.replace(/^[^\n]+/,TEXTO_HORARIOS_MAIS_PROXIMOS_ANA);
      if(outras&&pedidosOutras>=2&&!temPreferenciaAna(texto)&&horarios.length)r.mensagem=r.mensagem.replace('Qual fica melhor para você? Se preferir, me diga outro dia ou horário.','Prefere algum dia da semana ou período, manhã ou tarde?');
    }
    // Pedido de horários (11/12/2026): a resposta é a oferta com os horários lidos agora, do mais próximo para o mais
    // distante, em texto simples (o UltraMsg não tem lista interativa). Lida sem horário livre na janela ampliada: o
    // atendimento passa para a equipe (nunca "não temos horários" sem leitura nem promessa de retorno).
    if(pedidoHorarios&&agendaReal&&!semPeriodo&&!horarioPendente&&!r.encaminhar_humano&&!r.urgente){
      if(horariosLidos.length){r.mensagem=respostaPedidoHorariosAna(horariosLidos);r.proximo_passo=horariosLidos.length===1?'Pedido de horários: único horário real livre reenviado; aguardar o aceite.':'Pedido de horários: horários reais mais próximos reenviados; aguardar a escolha.';}
      else{semHorario=true;r.mensagem=TEXTO_ENCAMINHAMENTO_AGENDA_ANA;r.encaminhar_humano=true;r.proximo_passo='Pedido de horários sem horário livre na agenda do ProJuris (45 dias úteis); atendimento com a equipe. Equipe: oferecer um horário ao cliente.';}
      r.intencao='agendamento';
      if(mode==='Automática'){r.acao='enviar';r.motivo_aprovacao='';}
    }
    if(pedidoHorarios)console.log(JSON.stringify({evento:'anne_pedido_horarios',conversa:id,tipo:pedidoHorarios,leitura:busyTurno===undefined?'nao_lida':busyTurno===null?'falha':'ok',horarios:horariosLidos.length,resultado:agendaIndisponivel||semHorario?'equipe':horariosLidos.length?'horarios_enviados':'outro'}));
    if(horarioPendente&&!pedirNome&&mode==='Automática'&&!r.encaminhar_humano&&!r.motivo_aprovacao){r.acao='enviar';r.mensagem=`${linhaHorarioAna(horarioPendente)} está livre. Posso marcar para você?`;r.proximo_passo='Aguardar aceite explícito e nome completo para reservar o horário consultado.';}
    // Nunca afirmar que anotou um horário (nem pedir o nome "para concluir a reserva") sem a escolha gravada: em
    // 30/11/2026 o modelo escreveu "então fica hoje às 14h" sem o servidor ter salvo nada, e com o nome tudo voltou.
    if(!selecionado&&!horarioPendente&&!pendenteNome&&!aguardaNome&&afirmaEscolhaDeHorario(r.mensagem)){r.mensagem=opcoesAbertas.length?perguntaOpcoesAbertasAna(opcoesAbertas):'Qual horário fica melhor para você?';r.proximo_passo='Escolha de horário não reconhecida; aguardar escolha.';}
    // Escolha gravada continua valendo: nenhuma resposta volta a pedir o horário. Só sai se o cliente trocar, pedir
    // outras opções, recusar, ou se o horário ficar indisponível ou passar.
    const escolhaVigente=aguardaNome&&!trocouEscolha&&!outras&&!recusaAgendamento(texto)&&!indisponivel&&!semPeriodo;
    let retrocessoBloqueado=false;
    if(escolhaVigente&&pendenteSalvo&&r.acao==='enviar'&&!r.encaminhar_humano&&pedeEscolhaDeHorario(r.mensagem)){
      const resto=semPedidoDeEscolha(r.mensagem);
      r.mensagem=nome?resto||`Seu horário continua anotado: ${formatarHorarioCliente(pendenteSalvo)}.`:[resto,'Para registrar na agenda, qual é o seu nome completo?'].filter(Boolean).join('\n\n');
      r.proximo_passo='Horário escolhido mantido; aguardar o nome completo para reservar.';
      retrocessoBloqueado=true;
    }
    if(indisponivel&&r.acao==='enviar')r.mensagem=`Esse horário não está disponível.\n\n${r.mensagem}`;
    if(identidade&&/qual (?:[ée] )?(?:o )?seu nome|como (?:você|voce) se chama/i.test(r.mensagem)){r.mensagem='Já tenho seu nome registrado. Vou continuar a partir da sua solicitação.';}
    if(semPeriodo&&r.acao==='enviar')r.mensagem=`Não encontrei novas opções livres nesse período nos próximos ${diasOferta} dias úteis. Quer que a equipe entre em contato com você?`;
    if(cobranca)Object.assign(r,resultadoRetorno(c,canal));
    const gerenciar=teste&&mode==='Automática'&&!r.encaminhar_humano&&!r.motivo_aprovacao&&!!c.consultaAgendada;
    const cancelar=gerenciar&&decisaoCancel==='confirmar'&&pendenteCancel;
    // "Não vou conseguir"/"vou atrasar" à confirmação de 40 min: pergunta explícita com data e hora, nunca cancelamento direto.
    const naoNaConfirmacao=resposta40==='nao'&&!pedidoHumano(texto)&&!decisaoCancel;
    // Só com pedido de alteração do cliente neste turno (10/12/2026): antes bastava a leitura "agendamento", e qualquer
    // pergunta de quem tinha consulta ("Posso tirar uma dúvida ??") recebia "Deseja remarcar ou cancelar?".
    const pedidoAlteracaoTurno=alteracao==='perguntar'||naoNaConfirmacao||!!selecionado||!!especifico||outras;
    const perguntar=gerenciar&&!confirmouLembrete&&!cancelar&&alteracao!=='remarcar'&&c.agenteAna?.alteracaoConsulta!=='remarcar'&&pedidoAlteracaoTurno;
    if(perguntar&&naoNaConfirmacao)r.acao='enviar';
    if(perguntar){r.mensagem=`Você já tem uma consulta marcada para ${formatarHorarioCliente(c.consultaAgendada??'')}. Deseja remarcar ou cancelar esse agendamento?`;r.proximo_passo='Aguardar autorização do cliente para cancelar ou remarcar.';}
    if(gerenciar&&decisaoCancel==='pedir'){r.mensagem=`Quer mesmo cancelar a sua consulta de ${formatarHorarioCliente(c.consultaAgendada??'').toLowerCase()}? Se preferir, posso remarcar para outro dia.`;r.proximo_passo='Aguardar confirmação explícita posterior para cancelar esta consulta.';}
    if(gerenciar&&decisaoCancel==='manter'){r.mensagem=`Combinado, sua consulta continua marcada para ${formatarHorarioCliente(c.consultaAgendada??'').toLowerCase()}.`;r.proximo_passo='Consulta mantida por escolha do cliente.';}
    if(semConsulta&&!primeiroContato&&mode==='Automática'&&!pedidoHumano(texto)){r.acao='enviar';r.motivo_aprovacao='';r.encaminhar_humano=false;r.mensagem='Não encontrei consulta marcada por aqui. Quer marcar uma?';r.proximo_passo='Aguardar interesse em novo agendamento.';}
    if(confirmouLembrete&&mode==='Automática'&&c.consultaAgendada&&!pedidoHumano(texto)){r.acao='enviar';r.motivo_aprovacao='';r.encaminhar_humano=false;r.mensagem=`Presença confirmada! Sua consulta continua hoje, às ${hora(c.consultaAgendada)}.`;r.proximo_passo='Cliente confirmou presença pelo lembrete do dia.';}
    if(cancelar){r.mensagem='';r.proximo_passo='Cancelar consulta somente após validar o recibo do atendimento.';}
    Object.assign(r,protegerRelacionamentoAna(r,rel,m,mode,permiteAgenda,c));
    // Concierge de coleta (depois do Trato feito): anexo só é "recebido" com recibo do servidor (arquivo guardado);
    // faltantes pelos nomes do checklist real; avaliação do documento ("serve?") fica com a equipe.
    if(mode==='Automática'&&emColeta(c)&&!r.urgente&&!pedidoHumano(texto)&&!cobranca){
      if(m.arquivo){const resp=respostaDocumentoColeta({temRecibo:!!m.path&&m.salvoStart===true,faltantes:lista.data.filter(i=>!i.recebido).map(i=>i.nome),textoCliente:m.texto,textos:textosColeta(state.respostasProntas)});Object.assign(r,{acao:'enviar',motivo_aprovacao:'',intencao:'documento',mensagem:resp.mensagem,encaminhar_humano:resp.humano,proximo_passo:resp.proximo});}
      else if(perguntaAvaliacaoDocumento(m.texto)){Object.assign(r,{acao:'enviar',motivo_aprovacao:'',intencao:'documento',encaminhar_humano:true,mensagem:'Quem confere se o documento atende é a equipe. Vou pedir para olharem e te retornam por aqui.',proximo_passo:'Cliente perguntou se o documento serve: equipe avaliar e responder.'});}
    }
    if(enc==='nao'&&mode==='Automática'&&!r.urgente){r.acao='nenhuma';r.mensagem='';r.encaminhar_humano=false;r.proximo_passo='Cliente respondeu à pergunta de encerramento; nada mais a enviar.';}
    // Trava da oferta (07/12/2026): nenhuma resposta sai prometendo voltar com horários ("Vou confirmar os horários
    // livres na agenda e te retorno por aqui"), narrando a consulta da agenda ou perguntando o horário sem opções.
    // Cliente novo sem consulta marcada recebe na mesma mensagem os horários reais lidos agora; sem leitura ou sem
    // horário livre, o atendimento passa de fato para a equipe. Nas outras conversas a resposta fica retida, com aviso.
    const leadSemConsulta=rel.consultaInicial&&tipoCliente==='novo'&&!c.consultaAgendada;
    const pediuConsultaTurno=!recusaAgendamento(texto)&&(pedidoConsultaAna(texto)||leituraMensagemAna(texto)==='nova_demanda');
    // Desde 11/12/2026 também: resposta sem horário a um pedido de horários e falta de horário afirmada sem leitura boa
    // da agenda neste turno (falha do ProJuris nunca é "não temos horários").
    const extraOferta={pediuHorarios:!!pedidoHorarios,...(busyTurno===null||busyTurno===undefined&&(r.intencao==='agendamento'||!!pedidoHorarios)?{agendaLida:false}:Array.isArray(busyTurno)?{agendaLida:true}:{})};
    const violacao=r.acao==='enviar'&&!r.encaminhar_humano&&!r.urgente?violacaoOfertaAna(r.mensagem,{lead:leadSemConsulta,opcoesAbertas:opcoesAbertas.length,pedido:pediuConsultaTurno,...extraOferta}):undefined;
    let ofertaGarantida=false;
    let promessaRetida=false;
    if(violacao){
      const resto=semPromessaAgendaAna(r.mensagem,leadSemConsulta,pediuConsultaTurno,extraOferta);
      const podeOferecer=(leadSemConsulta||!!pedidoHorarios&&!c.consultaAgendada)&&mode==='Automática'&&teste&&!!telefone&&permiteAgenda&&!cobranca&&!selecionado&&!horarioPendente&&!pendenteSalvo&&!gerenciar;
      if(podeOferecer&&tipoCliente){
        const busy=agendaReal&&horariosLidos.length?undefined:await lerAgendaTurno(tipoCliente);
        if(busy===null)adiarSemAgenda();
        const slots=busy===undefined?horariosLidos:busy?selecionarOpcoesAmpliadasAna(busy,new Date(),tipoCliente,'',historicoHorarios,false).slots:[];
        if(slots.length){
          r.mensagem=juntarRespostaAna(resto,ofertaHorariosAna(slots,new Date()));
          r.intencao='agendamento';r.motivo_aprovacao='';
          r.proximo_passo=slots.length===1?'Aguardar o aceite do único horário real oferecido; pedir o nome completo depois.':'Aguardar escolha de um dos horários reais oferecidos; pedir o nome completo depois.';
          horarios=slots;horariosLidos=slots;agendaReal=true;ofertaGarantida=true;
        }else{
          r.mensagem=juntarRespostaAna(resto,TEXTO_ENCAMINHAMENTO_AGENDA_ANA);
          r.intencao='agendamento';r.motivo_aprovacao='';r.encaminhar_humano=true;
          if(busy===null){agendaIndisponivel=true;agendaReal=false;}else semHorario=true;
          r.proximo_passo=busy===null?'Agenda do ProJuris sem leitura (nem cópia recente); atendimento com a equipe. Equipe: oferecer horários conferidos no ProJuris.':'Nenhum horário livre na agenda do ProJuris na janela ampliada; atendimento com a equipe. Equipe: oferecer um horário ao cliente.';
        }
      }else{
        r.acao='rascunho';r.motivo_aprovacao=MOTIVO_PROMESSA_AGENDA;promessaRetida=true;
        r.proximo_passo='Equipe: a resposta retida prometia retorno ou consulta da agenda sem horário; responder ao cliente.';
      }
      console.warn(JSON.stringify({evento:'anne_promessa_bloqueada',conversa:id,violacao,resultado:ofertaGarantida?'horarios_oferecidos':promessaRetida?'resposta_retida':'encaminhado_equipe'}));
    }
    // Horário de consulta na resposta que o servidor não conferiu (07/12/2026): a regra de não escrever horários era só
    // do prompt, e o modelo podia responder "quinta às 10h está livre" sem leitura da agenda. Valem só a agenda lida
    // agora, a escolha gravada, a consulta marcada e horários reais já oferecidos; o resto fica retido para a equipe.
    const horarioRetido=r.acao==='enviar'&&horarioNaoVerificadoAna(r.mensagem,[...horariosLidos,horarioPendente,pendenteSalvo,selecionado,c.consultaAgendada,c.agenteAna?.reservaCalendar?.inicio,...(c.agenteAna?.agendaReal===true?c.agenteAna.horariosTeste??[]:[]),...(c.agenteAna?.horariosApresentados??[]),...(c.horariosOfertados??[])]);
    if(horarioRetido){r.acao='rascunho';r.motivo_aprovacao=MOTIVO_HORARIO_NAO_VERIFICADO;r.proximo_passo='Equipe: conferir no ProJuris o horário citado na resposta retida antes de enviar.';}
    // Trava (10/12/2026): resposta que pergunta se o cliente quer remarcar ou cancelar só sai quando ele pediu alteração
    // neste turno. Caso contrário nada sai do modelo: a conversa passa de fato para a equipe com o texto fixo, e a
    // consulta continua como está.
    const alteracaoNoTurno=pedidoAlteracaoTurno||!!alteracao||!!decisaoCancel||c.agenteAna?.alteracaoConsulta==='remarcar'||!!c.agenteAna?.confirmacaoCancelamento;
    if(c.consultaAgendada&&mode==='Automática'&&r.acao==='enviar'&&!alteracaoNoTurno&&perguntaRemarcarCancelar(r.mensagem)){
      console.warn(JSON.stringify({evento:'anne_pergunta_alteracao_bloqueada',conversa:id,intencao:r.intencao}));
      const salvoAgenda=await (await import('./nomes-contatos.server')).nomeSalvoDaConversa(db,row.data.owner_id,c);
      const nomeTrava=nomeVerificado(c,salvoAgenda)??(reconhecimento.identidade.tipo==='unico'?primeiroNomeCliente(reconhecimento.nome):undefined);
      const {responderComConsultaAgendada}=await import('./consulta-agendada.server');
      await responderComConsultaAgendada(db,{conversaId:id,messageId,canal,contato:remetente.data?.contato_externo??'',controleHumanoEm:c.agenteAna?.controleHumanoEm,inicio:c.consultaAgendada,textoCliente:texto,marcarEfeito:async()=>{efeitosIniciados=true;await marcarEfeito();},
        decisao:{fluxo:'equipe',leitura:lerMensagemComConsulta(textosTurno),motivoEquipe:'modelo',resposta:mensagemEquipeConsultaAgendada(nomeTrava),motivo:'trava_pergunta_alteracao'}});
      return;
    }
    // Avisos do turno, gravados no mesmo salvamento da resposta.
    const avisosDoTurno=(x:Conversa):Conversa=>{
      let y=x;
      if(agendaIndisponivel&&!avisosPendentes(y).some(a=>a.id.startsWith('agenda-indisponivel:')))y=registrarAviso(y,{id:`agenda-indisponivel:${messageId}`,tipo:'projuris',prioridade:true,criadoEm:new Date().toISOString(),texto:textoAvisoAgendaIndisponivel(falhaAgenda,tentativaTurno)});
      if(semHorario&&!avisosPendentes(y).some(a=>a.id.startsWith('agenda-sem-horario:')))y=registrarAviso(y,{id:`agenda-sem-horario:${messageId}`,tipo:'projuris',prioridade:true,criadoEm:new Date().toISOString(),texto:'Cliente novo pediu atendimento e a agenda do ProJuris não tem horário livre nos próximos 45 dias úteis: a Anne passou o atendimento para a equipe. Oferecer um horário ao cliente.'});
      if(promessaRetida)y=registrarAviso(y,{id:`promessa-agenda:${messageId}`,tipo:'triagem',prioridade:true,criadoEm:new Date().toISOString(),texto:'Resposta da Anne retida: prometia retorno ou consulta da agenda sem oferecer horário. Conferir e responder ao cliente.'});
      if(horarioRetido)y=registrarAviso(y,{id:`horario-nao-verificado:${messageId}`,tipo:'triagem',prioridade:true,criadoEm:new Date().toISOString(),texto:'Resposta da Anne retida: citava horário de consulta que a agenda do ProJuris não confirmou. Conferir e enviar pela resposta retida.'});
      // Pedido de remarcar ou cancelar com uma dúvida junto (10/12/2026): a alteração segue com a Anne; a dúvida, com a equipe.
      if(avisoDuvidaConsulta)y=registrarDuvidaComAlteracao(y,messageId,texto);
      return y;
    };
    // Pedido de horários respondido com a oferta lida agora: nada é escolhido neste turno ("o primeiro que tiver" sem
    // oferta anterior só recebe os horários).
    const ofertaPedido=!!pedidoHorarios&&agendaReal&&horariosLidos.length>0&&!r.encaminhar_humano;
    const agendaBase=saudou||ofertaGarantida||ofertaPedido?{slots:horarios,selected:undefined}:!agendaIndisponivel&&!recebeuNome&&!horarioPendente&&!bloqueada&&!perguntar&&!cancelar&&!semConsulta&&teste&&tipoCliente&&telefone&&r.intencao==='agendamento'&&r.acao==='enviar'?respostaAgendaTeste(texto,horarios,new Date(),agendaReal,tipoCliente,repetida):undefined;
    // A escolha que vale é a do turno (lida acima), nunca uma releitura parcial do texto.
    const agenda=agendaBase&&!saudou&&turno.ids.length>1?{...agendaBase,selected:selecionado}:agendaBase;
    const resumoTransbordo=r.encaminhar_humano?resumoTransbordoAna(nome,telefone,texto):undefined;
    if(resumoTransbordo)r.proximo_passo=resumoTransbordo;
    // Escolha gravada (ou recuperada do turno que levou ao pedido do nome) que continua valendo depois deste turno:
    // antes, qualquer mensagem no meio (uma dúvida, "Hoje") apagava `horarioPendente` neste salvamento.
    const novaOferta=!!agenda&&agendaReal&&!pendenteNome;
    const recusou=recusaAgendamento(texto);
    const mantida=escolhaMantida({pendente:pendenteSalvo,desde:c.agenteAna?.horarioPendente?c.agenteAna.horarioPendenteDesde:agoraTurno.toISOString(),agora:agoraTurno,substituida:trocouEscolha||!!horarioPendente,descartada:outras||recusou||novaOferta||alteracao==='cancelar'||cancelar});
    const expirou=!!c.agenteAna?.horarioPendente&&Date.parse(c.agenteAna.horarioPendente)<=agoraTurno.getTime();
    const motivoFluxo:MotivoTransicao=horarioPendente&&!aguardaNome?'escolha':horarioPendente||trocouEscolha||outras||alteracao==='remarcar'||c.agenteAna?.alteracaoConsulta==='remarcar'||novaOferta&&aguardaNome?'alteracao_cliente':recusou?'recusa_cliente':expirou?'expirado':alteracao==='cancelar'||cancelar?'cancelamento':mantida.horario&&!c.agenteAna?.horarioPendente?'escolha_recuperada':respostaNome?'nome':agenda&&agendaReal?'oferta':'atualizacao';
    let accepted=false;
    const salvo=await atualizarConversa(db,id,current=>{
      accepted=false;
      if(!aceitarRespostaAna(messageId,ultimaParaAnne(current.mensagens)?.id,current.agenteAna))return current;
      accepted=true;
      const base=cobranca?registrarRetorno({...current,id},canal,messageId,row.data.owner_id):current;
      // Escolha alterada por outra execução ou pela equipe durante a geração: vale a gravada, nunca a lida antes.
      const concorrente=current.agenteAna?.horarioPendente!==c.agenteAna?.horarioPendente;
      const novoPendente=horarioPendente??(aceitouPendente?c.agenteAna?.horarioPendente:concorrente?current.agenteAna?.horarioPendente:mantida.horario);
      const novoDesde=horarioPendente?new Date().toISOString():aceitouPendente?c.agenteAna?.horarioPendenteDesde:concorrente?current.agenteAna?.horarioPendenteDesde:mantida.desde;
      return sanearNomesConversa(avisosDoTurno(registrarFluxoAgendamento(registrarNomeInformado({...base,...(current.etiquetaAcao||etiqueta==='sem'?{}:{etiquetaAcao:etiqueta}),...(rel.situacao==='ativo'&&reconhecimento.identidade.tipo==='unico'?{tipoClienteAgenda:'cadastrado' as const}:!current.tipoClienteAgenda&&classificacao.fonte==='cadastro'&&tipoCliente?{tipoClienteAgenda:tipoCliente}:{}),agenteAna:{...current.agenteAna,...(gerenciar&&alteracao==='remarcar'&&current.agenteAna?.reservaCalendar?{alteracaoConsulta:'remarcar' as const,autorizacaoRemarcacao:{eventoId:current.agenteAna.reservaCalendar.id,inicio:current.agenteAna.reservaCalendar.inicio,contato:telefone,expira:new Date(Date.now()+30*60000).toISOString()}}:{}),tipoCliente,telefone,horarioPendente:novoPendente,horarioPendenteDesde:novoPendente?novoDesde:undefined,...(horarioPendente?{horariosTeste:[horarioPendente],agendaReal:true}:{}),...(agenda&&agendaReal?{horariosTeste:agenda.slots,agendaReal}:{}),resultado:r,dados:{...(current.agenteAna?.dados??{nome:'',cpf:'',assunto:'',email:''}),...Object.fromEntries(Object.entries(r.dados_coletados).filter(([,v])=>v))},humano:r.encaminhar_humano,urgente:r.urgente||current.agenteAna?.urgente||false,motivo:r.motivo_aprovacao,proximoPasso:r.proximo_passo,erro:undefined},iaRetida:r.acao==='rascunho'?r.mensagem:current.iaRetida,...(resumoTransbordo?{timeline:[...base.timeline,{data:new Date().toISOString(),evento:resumoTransbordo}]}:{})},nomeCliente,messageId),motivoFluxo,new Date(),turno.ids.length,fluxoAntes.etapa)));
    });
    if(!accepted){
      await encerrarSemResposta('mensagem_mais_nova_ou_equipe');
      // Apagada para todos durante a geração: a resposta escrita com ela não sai; o que sobrou do turno é respondido.
      const outra=await turnoSemApagada(db,id,canal,messageId);
      if(outra)saida.substituta=outra;
      return;
    }
    // Log estruturado do estado do agendamento (sem nome, telefone ou texto do cliente).
    {
      const depois=estadoAgendamento(salvo,new Date()).etapa;
      const evento={evento:'anne_fluxo_agendamento',conversa:id,mensagens_turno:turno.ids.length,etapa_antes:fluxoAntes.etapa,etapa_depois:depois,motivo:motivoFluxo,acao:r.acao,intencao:r.intencao,escolha_no_turno:!!escolhaTurno,escolha_recuperada:!!recuperado&&!c.agenteAna?.horarioPendente,nome_no_turno:!!respostaNome,retrocesso_bloqueado:retrocessoBloqueado};
      if(retrocessoIndevido(fluxoAntes.etapa,depois,motivoFluxo))console.warn(JSON.stringify({...evento,alerta:'retrocesso_indevido'}));
      else if(fluxoAntes.etapa!=='sem_pedido'||depois!=='sem_pedido'||turno.ids.length>1)console.log(JSON.stringify(evento));
    }
    if(respostaLembrete==='sim')await atualizarConversa(db,id,x=>({...x,agenteAna:{...x.agenteAna,confirmacaoCancelamento:undefined,...(x.agenteAna?.lembreteConsulta?{lembreteConsulta:{...x.agenteAna.lembreteConsulta,confirmadoEm:new Date().toISOString()}}:{})},timeline:[...x.timeline,{data:new Date().toISOString(),evento:'Cliente confirmou presença pelo lembrete'}]}));
    if(resposta40)await atualizarConversa(db,id,x=>registrarRespostaConfirmacao40(x,resposta40));
    // Secretaria ligada: a automação respondida pelo fluxo Automático é encerrada (não fica "aguardando").
    if(secretaria&&(resposta40||respostaLembrete))await atualizarConversa(db,id,x=>resposta40?encerrarAutomacaoRespondida(x,'confirmacao_consulta',resposta40):encerrarAutomacaoRespondida(x,'lembrete_consulta',respostaLembrete==='sim'?'sim':'nao'));
    if(enc)await atualizarConversa(db,id,x=>({...x,agenteAna:{...x.agenteAna,...(x.agenteAna?.encerramentoProcesso?{encerramentoProcesso:{...x.agenteAna.encerramentoProcesso,respondidoEm:new Date().toISOString(),resposta:enc}}:{})},timeline:[...x.timeline,{data:new Date().toISOString(),evento:enc==='sim'?'Cliente pediu horários de retorno depois da notícia do processo':'Cliente respondeu que a dúvida foi esclarecida'}]}));
    if(decisaoCancel==='manter'||decisaoCancel==='remarcar')await atualizarConversa(db,id,x=>({...x,agenteAna:{...x.agenteAna,confirmacaoCancelamento:undefined,...(decisaoCancel==='manter'?{alteracaoConsulta:undefined,autorizacaoRemarcacao:undefined,horarioPendente:undefined,horarioPendenteDesde:undefined}:{})}}));
    if(r.acao==='enviar'&&(r.mensagem.trim()||cancelar)) {
      // Relê bloqueios imediatamente antes de enviar; alteração de modo/canal vence a geração.
      const lerFinal=()=>Promise.all([db.from('casos').select('dados').eq('id',id).single(),db.from('atendimento_canal_config').select('canal_ativo,agente_ativo,modo_teste').eq('id',true).single(),db.from('atendimento_contatos_teste').select('contato_externo,status').eq('conversa_id',id).eq('canal',canal).eq('status','liberado').maybeSingle(),db.from('office_workspace').select('dados').eq('owner_id',row.data.owner_id).maybeSingle()]);
      let [fresh,cfg,contact,freshWorkspace]=await lerFinal();
      if(fresh.error||cfg.error||contact.error||freshWorkspace.error){await pausaCurta(ESPERA_RELEITURA_MS);[fresh,cfg,contact,freshWorkspace]=await lerFinal();}
      const current=fresh.data?.dados as unknown as Conversa|undefined;
      const currentState=(freshWorkspace.data?.dados as unknown as OfficeState)??defaultState;
      // Leitura com erro: a mensagem fica para a recuperação. Bloqueio real (equipe, modo, mensagem nova): concluída.
      if(fresh.error||cfg.error||contact.error||freshWorkspace.error){anotar('leitura_falhou_antes_do_envio');return;}
      // Pausada durante a geração: a resposta não sai e a equipe é avisada.
      if(cfg.data?.canal_ativo===canal&&cfg.data.agente_ativo===false){await encerrarSemResposta('anne_pausada');await avisarSePausada();return;}
      if(!contact.data||!current||cfg.data?.canal_ativo!==canal||!cfg.data.agente_ativo||(current.modoIA??currentState.automations?.modoIA??defaultAutomations.modoIA)!=='Automática'||ultimaParaAnne(current.mensagens)?.id!==messageId||current.agenteAna?.pausa||current.agenteAna?.humano&&!r.encaminhar_humano||current.mensagens.some(x=>x.respostaAnaDe===messageId)){
        await encerrarSemResposta(!contact.data?'contato_nao_liberado':current?.mensagens.some(x=>x.respostaAnaDe===messageId)?'ja_respondida':current&&ultimaParaAnne(current.mensagens)?.id!==messageId?'mensagem_mais_nova':'conversa_com_a_equipe');
        // O cliente apagou a mensagem enquanto a resposta era escrita: ela não sai (foi escrita com o que ele apagou)
        // e o turno que sobrou é respondido de novo, sem a mensagem apagada.
        const outra=current?await turnoSemApagada(db,id,canal,messageId,current):undefined;
        if(outra)saida.substituta=outra;
        return;
      }
      if(!messageId.startsWith(`${canal}:${contact.data.contato_externo}:`)){await encerrarSemResposta('contato_mudou');return;}
      let novasLembrete:string[]=[];
      let origemEnvio=messageId;
      // Consulta reservada sem confirmação entregue: resposta retida + aviso prioritário (nunca silêncio).
      const avisarConfirmacaoPendente=async(motivo:string)=>{
        const rf=reservaFeita;
        if(!rf)return;
        await atualizarConversa(db,id,x=>({...avisarConfirmacaoNaoEnviada(x,rf,motivo),iaRetida:r.mensagem,agenteAna:{...x.agenteAna,envioAna:undefined,erro:'Consulta reservada; confirmação ao cliente não enviada. Revise a resposta retida e envie.'},mensagens:x.mensagens.map(mm=>mm.id===messageId&&mm.iaExecucao?{...mm,iaExecucao:{...mm.iaExecucao,estado:'concluida' as const}}:mm)}));
        await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'reservaCalendar',p_resumo:`Consulta reservada; confirmação não enviada (${motivo})`.slice(0,300),p_status:'erro'});
      };
      if(cancelar){
        // Mesma conferência da reserva (15/12/2026): sem acesso ao ProJuris aqui, o turno volta para a recuperação.
        if(canal==='ultramsg'){
          const {conferirAcessoProjuris}=await import('../projuris/acesso.server');
          const acesso=await conferirAcessoProjuris(undefined,current.agenteAna?.reservaCalendar?.id);
          if(acesso&&deveAdiarTurnoSemAgenda({tentativa:tentativaTurno,efeitosIniciados,falha:acesso}))throw new ErroAgendaAdiada(acesso,'cancelamento');
        }
        efeitosIniciados=true;
        await marcarEfeito();
        try {
        const reserva=current.agenteAna?.reservaCalendar;
        if(!reserva||reserva.inicio!==current.consultaAgendada)throw new Error('Consulta sem recibo verificável; equipe deve conferir antes de cancelar.');
        const consent=current.agenteAna?.confirmacaoCancelamento;
        if(!consent||consent.eventoId!==reserva.id||consent.inicio!==reserva.inicio||consent.contato!==telefone||Date.parse(consent.expira)<=Date.now())throw new Error('Confirmação de cancelamento inválida ou vencida.');
        const {cancelarAgenda}=await import('./projuris-agenda.server');
        await assumirAlteracao(db,id,messageId,reserva.id,'cancelar');
        const resultado=await cancelarAgenda(db,row.data.owner_id,id,reserva,true);
        r.mensagem=`Pronto, sua consulta de ${formatarHorarioCliente(reserva.inicio).toLowerCase()} foi cancelada. Se quiser marcar outro dia, é só me chamar.`;
        r.proximo_passo=resultado==='ausente'?'Consulta retirada do atendimento; o compromisso já não estava na agenda conectada. Equipe: conferir outras agendas.':'Consulta cancelada com autorização do cliente.';
        await atualizarConversa(db,id,x=>registrarFluxoAgendamento({...x,consultaAgendada:undefined,horariosOfertados:[],agenteAna:{...x.agenteAna,...(x.consultaAgendada?{situacaoConsulta:{inicio:x.consultaAgendada,estado:'cancelada' as const,em:new Date().toISOString(),por:'cliente (cancelamento confirmado com a Anne)'}}:{}),confirmacaoCancelamento:undefined,operacaoConsulta:undefined,reservaCalendar:undefined,alteracaoConsulta:undefined,autorizacaoRemarcacao:undefined,horarioPendente:undefined,horarioPendenteDesde:undefined,horariosTeste:[],agendaReal:false,resultado:r,proximoPasso:r.proximo_passo},timeline:[...x.timeline,{data:new Date().toISOString(),evento:r.proximo_passo}]},'cancelamento'));
        await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'cancelarCalendar',p_resumo:r.proximo_passo,p_status:'sucesso'});
        if(cancelouLembrete){
          const busy=await ocupadosAgendaAnne(db,row.data.owner_id,new Date(),janelaLeituraAgendaAna(),tipoCliente);
          novasLembrete=busy?selecionarOpcoesAmpliadasAna(busy,new Date(),tipoCliente??'novo','',[reserva.inicio],true).slots:[];
          // Sem leitura ou sem horário livre, a conversa passa de fato para a equipe (11/12/2026: antes "Vou pedir para a
          // equipe te passar novos horários." sem passar a conversa).
          r.mensagem=novasLembrete.length?`Tudo bem, cancelei sua consulta de hoje. Para reagendar:\n\n${listaHorariosAna(novasLembrete)}`:`Tudo bem, cancelei sua consulta de hoje. ${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`;
          // A passagem é gravada aqui: este trecho roda depois do salvamento do turno, que não veria o encaminhar_humano.
          if(!novasLembrete.length){r.encaminhar_humano=true;r.proximo_passo='Consulta cancelada pelo lembrete; agenda do ProJuris sem leitura ou sem horário livre. Equipe: oferecer novos horários conferidos no ProJuris.';
            const lida=!!busy;
            await atualizarConversa(db,id,x=>registrarAviso({...x,agenteAna:{...x.agenteAna,humano:true,resultado:r,proximoPasso:r.proximo_passo},timeline:[...x.timeline,{data:new Date().toISOString(),evento:r.proximo_passo}]},{id:`${lida?'agenda-sem-horario':'agenda-indisponivel'}:${messageId}`,tipo:'projuris',prioridade:true,criadoEm:new Date().toISOString(),texto:`Cliente respondeu NÃO ao lembrete e a consulta de hoje foi cancelada, mas ${lida?'a agenda do ProJuris não tem horário livre nos próximos 45 dias úteis':'a agenda do ProJuris não pôde ser lida'}: a Anne passou o atendimento para a equipe. Oferecer novos horários ao cliente.`},false));
          }
          if(novasLembrete.length)await atualizarConversa(db,id,x=>({...x,agenteAna:{...x.agenteAna,horariosTeste:novasLembrete,agendaReal:true}}));
        }
        }catch(error){
          console.error('Cancelamento na agenda ProJuris não concluído',error);
          r.mensagem='Não consegui cancelar agora. Deixei registrado e a equipe vai confirmar com você.';r.encaminhar_humano=true;r.proximo_passo='Equipe: conferir falha de cancelamento; consulta não confirmada como cancelada.';
          await atualizarConversa(db,id,x=>registrarAviso({...x,agenteAna:{...x.agenteAna,operacaoConsulta:undefined,humano:true,resultado:r,erro:'Falha ao cancelar; conferir agenda.',proximoPasso:r.proximo_passo},timeline:[...x.timeline,{data:new Date().toISOString(),evento:r.proximo_passo}]},{id:`falha-cancelamento:${messageId}`,tipo:'projuris',prioridade:true,criadoEm:new Date().toISOString(),texto:'A Anne não conseguiu cancelar a consulta na agenda e a conversa ficou com a equipe. O cliente recebeu que a equipe vai confirmar. Conferir a agenda do ProJuris e responder ao cliente.'},false));
          await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'cancelarCalendar',p_resumo:r.proximo_passo,p_status:'erro',p_erro:'Cancelamento não confirmado; conferir registros do servidor.'});
        }
      }
      const ofertasEquipe=(current.horariosOfertados??[]).filter(s=>tipoCliente&&horarioPermitido(s,tipoCliente)&&Date.parse(s)>Date.now());
      const escolhido=escolherReservaAna({texto:m.texto,selecionado,horarios:agendaReal?[...(c.agenteAna?.horariosTeste??[]),...ofertasEquipe]:ofertasEquipe,real:agendaReal||ofertasEquipe.length>0,tipoCliente,teste:agendaDaAnneLigada(cfg.data),modo:current.modoIA??currentState.automations?.modoIA??defaultAutomations.modoIA,bloqueado:!permiteAgenda||pedirNome||(bloqueada&&!pendenteNome)||consultaEspecifica||cancelar||perguntar||!tipoCliente||!nome||!telefone||(r.intencao!=='agendamento'&&!selecionado)||r.encaminhar_humano||!!r.motivo_aprovacao});
      if(escolhido){
        // Antes de marcar qualquer efeito (14/12/2026): sem acesso ao ProJuris neste ponto de execução, o turno é adiado
        // para a recuperação (que reserva de lá) em vez de virar "Não consegui concluir a reserva".
        if(canal==='ultramsg'&&!(current.consultaAgendada&&current.agenteAna?.alteracaoConsulta!=='remarcar')){
          const {conferirAcessoProjuris}=await import('../projuris/acesso.server');
          const acesso=await conferirAcessoProjuris(undefined,current.consultaAgendada?current.agenteAna?.reservaCalendar?.id:undefined);
          if(acesso&&deveAdiarTurnoSemAgenda({tentativa:tentativaTurno,efeitosIniciados,falha:acesso}))throw new ErroAgendaAdiada(acesso,'reserva');
        }
        const efeitosAntes=efeitosIniciados;
        efeitosIniciados=true;
        await marcarEfeito();
        if(current.consultaAgendada&&current.agenteAna?.alteracaoConsulta!=='remarcar'){
          r.mensagem=`Você já tem uma consulta marcada para ${formatarHorarioCliente(current.consultaAgendada)}. Deseja remarcar ou cancelar esse agendamento?`;
          r.proximo_passo='Aguardar autorização para alteração da consulta.';
        }else{
          try{
            const {reservarAgenda,remarcarAgenda}=await import('./projuris-agenda.server');
            const cliente={nome,telefone:telefone??'',tipo:tipoCliente??'novo'};
            if(current.consultaAgendada){
              const consent=current.agenteAna?.autorizacaoRemarcacao;
              if(!current.agenteAna?.reservaCalendar||!consent||consent.eventoId!==current.agenteAna.reservaCalendar.id||consent.inicio!==current.consultaAgendada||consent.contato!==telefone||Date.parse(consent.expira)<=Date.now())throw new Error('Remarcação sem autorização vigente para esta consulta.');
              await assumirAlteracao(db,id,messageId,current.agenteAna.reservaCalendar.id,'remarcar');
            }
            // Revalida as instruções operacionais imediatamente antes de reservar (horário oferecido antes de uma restrição).
            // Sem reserva provisória (11/12/2026): com o ProJuris fora na hora de gravar, nada é confirmado ao cliente e a
            // equipe é avisada (antes valia o evento do Google conferido pela cópia de até 7 dias).
            const portasReserva={revalidar:revalidarInstrucoes(db,row.data.owner_id,tipoCliente??'novo'),semProvisoria:true};
            const reserva=current.consultaAgendada&&current.agenteAna?.reservaCalendar?await remarcarAgenda(db,row.data.owner_id,id,current.agenteAna.reservaCalendar,escolhido,true,new Date(),cliente,portasReserva):await reservarAgenda(db,row.data.owner_id,id,escolhido,new Date(),cliente,portasReserva);
            // Modelo oficial 08.1 quando compatível (manhã, sem link do Meet a entregar); senão a confirmação aprovada anterior.
            const agendado=textoAgendamentoConfirmado(reserva,nome,new Date(),{funilInternacional:!!c.funilInternacional,biblioteca});
            modeloUsado=marcaModelo(agendado);
            r.mensagem=agendado.texto.replace(/(Horário: [^\n]+)/,c.funilInternacional?'$1 (horário de Brasília)':'$1')+(c.funilInternacional?`\n\n${REGRAS_REAGENDAMENTO}`:'');
            r.proximo_passo='Consulta reservada automaticamente na agenda do ProJuris.';
            // Mesmo se chegar nova mensagem, preservar o recibo da operação já concluída.
            // Sem link do Meet entregável, a confirmação sai sem link: a equipe recebe aviso prioritário no mesmo salvamento do recibo.
            // Cliente novo com consulta marcada recebe a etiqueta "Atendimento inicial" no mesmo salvamento do recibo.
            await atualizarConversa(db,id,x=>registrarFluxoAgendamento(avisarConsultaSemLink(aplicarAtendimentoInicialAnne({...x,consultaAgendada:reserva.inicio,horariosOfertados:[],agenteAna:{...x.agenteAna,operacaoConsulta:undefined,reservaCalendar:reserva,alteracaoConsulta:undefined,autorizacaoRemarcacao:undefined,horariosTeste:[],horarioPendente:undefined,horarioPendenteDesde:undefined,consultaTeste:undefined,resultado:r,proximoPasso:r.proximo_passo},timeline:x.agenteAna?.reservaCalendar?.id===reserva.id?x.timeline:[...x.timeline,{data:new Date().toISOString(),evento:`Consulta confirmada na agenda do ProJuris · ${formatarHorarioCliente(reserva.inicio)}`}]},reserva,cliente.tipo),reserva),'reserva',new Date(),turno.ids.length,fluxoAntes.etapa));
            console.log(JSON.stringify({evento:'anne_fluxo_agendamento',conversa:id,etapa_antes:fluxoAntes.etapa,etapa_depois:'agendado',motivo:'reserva',mensagens_turno:turno.ids.length}));
            reservaFeita=reserva;
            // Falha só da auditoria não desfaz a reserva nem vira "não consegui reservar" para o cliente.
            const audit=await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'reservaCalendar',p_resumo:`Compromisso confirmado · ${reserva.inicio}`,p_status:'sucesso'});
            if(audit.error)console.error('Reserva confirmada; auditoria não registrada',audit.error.message);
          }catch(error){
            // ProJuris recusou ou não respondeu antes de qualquer gravação: nada foi reservado nem enviado, e a
            // recuperação repete o turno (15/12/2026). Na última tentativa vale o aviso de falha, com a equipe.
            const semGravar=current.consultaAgendada?undefined:falhaAntesDeGravar(error);
            if(semGravar&&canal==='ultramsg'&&deveAdiarTurnoSemAgenda({tentativa:tentativaTurno,efeitosIniciados:efeitosAntes,falha:semGravar})){
              await desmarcarEfeito();
              efeitosIniciados=efeitosAntes;
              throw new ErroAgendaAdiada(semGravar,'reserva');
            }
            console.error('Reserva na agenda ProJuris não concluída',error);
            const porInstrucao=error instanceof Error&&error.message===ERRO_HORARIO_BLOQUEADO;
            if(error instanceof Error&&(error.message==='Esse horário acabou de ficar ocupado. Escolha outro horário.'||porInstrucao)){
              const busy=await ocupadosAgendaAnne(db,row.data.owner_id,new Date(),janelaLeituraAgendaAna(),tipoCliente??'novo');
              // Os mais próximos livres agora, sem o horário que falhou (10/12/2026: antes tirava todos os já oferecidos).
              const novas=busy?selecionarOpcoesAmpliadasAna(busy,new Date(),tipoCliente??'novo','',escolhido?[escolhido]:[],true).slots:[];
              // Sem releitura (ProJuris fora e sem cópia recente) ou sem nenhum outro horário livre: até 07/12/2026 a falha
              // de releitura virava erro e o cliente ficava sem resposta. Agora o atendimento passa para a equipe, que é
              // avisada; nenhum horário é inventado. Restrição da equipe sem outro horário mantém o texto fixo dela.
              const encaminhada=!novas.length&&!(porInstrucao&&busy);
              r.mensagem=porInstrucao&&busy&&!novas.length?TEXTO_AGENDA_SUSPENSA:`${porInstrucao?'Esse horário não está mais disponível.':'Esse horário acabou de ser ocupado.'}\n\n${novas.length?listaHorariosAna(novas):TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`;
              r.proximo_passo=novas.length?'Aguardar escolha das novas opções verificadas.':busy?'Horário escolhido ficou ocupado e não há outro livre na janela ampliada. Equipe: oferecer um horário ao cliente.':'Horário escolhido ficou ocupado e a agenda do ProJuris não pôde ser relida. Equipe: oferecer horários conferidos no ProJuris.';
              if(encaminhada)r.encaminhar_humano=true;
              const {enviarMensagemSistema}=await import('./envio.functions');
              const envio=await enviarMensagemSistema({supabase:db,conversaId:id,texto:r.mensagem,motivo:'ana',contatoEsperado:contact.data.contato_externo,mensagemOrigem:messageId,controleHumanoEm:c.agenteAna?.controleHumanoEm,...(novas.length?{horarios:novas}:{})});
              if(envio.simulado)throw new Error('Novas opções não enviadas.');
              // Horário que ficou indisponível sai da escolha (motivo registrado); as novas opções passam a valer.
              const avisoConflito=(x:Conversa):Conversa=>encaminhada?registrarAviso(x,{id:`${busy?'agenda-sem-horario':'agenda-indisponivel'}:${messageId}`,tipo:'projuris',prioridade:true,criadoEm:new Date().toISOString(),texto:busy?'O horário escolhido pelo cliente ficou ocupado e não há outro livre nos próximos 45 dias úteis: a Anne passou o atendimento para a equipe. Oferecer um horário ao cliente.':'O horário escolhido pelo cliente ficou ocupado e a agenda do ProJuris não pôde ser relida: a Anne passou o atendimento para a equipe. Oferecer horários conferidos no ProJuris.'}):x;
              await atualizarConversa(db,id,x=>registrarFluxoAgendamento(avisoConflito({...x,agenteAna:{...x.agenteAna,operacaoConsulta:undefined,horarioPendente:undefined,horarioPendenteDesde:undefined,horariosTeste:novas,agendaReal:novas.length>0,resultado:r,...(encaminhada?{humano:true,proximoPasso:r.proximo_passo}:{}),horariosApresentados:[...new Set([...(x.agenteAna?.horariosApresentados??[]),...novas])],listasHorarios:(x.agenteAna?.listasHorarios??0)+(novas.length?1:0)},mensagens:inserirRespostaAna(x.mensagens,newMessage(r.mensagem,{autor:'Ana · assistente virtual',canal,idExterno:envio.idExterno,respostaAnaDe:messageId,status:'enviada'}),messageId)}),'indisponivel'));
              console.log(JSON.stringify({evento:'anne_fluxo_agendamento',conversa:id,etapa_antes:'horario_escolhido',etapa_depois:novas.length?'horarios_apresentados':'sem_pedido',motivo:'indisponivel',por_instrucao:porInstrucao,encaminhado_equipe:encaminhada}));
              return;
            }
            // Nunca prometer reserva após falha, nem criar uma segunda tentativa automática.
            r.mensagem='Não consegui concluir a reserva na agenda. Deixei a situação registrada para a equipe verificar; não considere o horário confirmado por esta mensagem.';
            r.proximo_passo='Equipe: conferir a agenda e a falha de reserva antes de retomar.';
            // A conversa passa para a equipe; o aviso ao cliente precisa sair mesmo assim (senão ele fica sem resposta).
            r.encaminhar_humano=true;
            await atualizarConversa(db,id,x=>registrarAviso({...x,agenteAna:{...x.agenteAna,humano:true,erro:'Falha ao concluir a reserva; conferir a agenda do ProJuris.',resultado:{...r,encaminhar_humano:true},proximoPasso:r.proximo_passo}},{id:`falha-reserva:${messageId}`,tipo:'projuris',prioridade:true,criadoEm:new Date().toISOString(),texto:'A Anne não conseguiu concluir a reserva na agenda e a conversa ficou com a equipe. O cliente recebeu que o horário não está confirmado. Conferir a agenda do ProJuris e combinar o horário com o cliente.'}));
            await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'reservaCalendar',p_resumo:`Reserva não confirmada · revisão humana${semGravar?` · ProJuris: ${semGravar.tipo} · ${detalheFalhaAgenda(semGravar,request,opcoes.origem??'webhook')}`:''}`,p_status:'erro',p_erro:'Falha na reserva na agenda ProJuris; conferir registros do servidor.'});
          }
        }
        const latest=await db.from('casos').select('dados').eq('id',id).single();
        const x=latest.data?.dados as unknown as Conversa|undefined;
        const ultima=ultimaParaAnne(x?.mensagens);
        // A reserva leva alguns segundos: se o cliente escreveu de novo nesse meio (sem equipe no meio e sem resposta
        // ainda), a confirmação (ou o aviso de falha) sai como resposta à mensagem nova, em vez de se perder.
        if(!latest.error&&x&&ultima&&ultima.id!==messageId&&ultima.de==='cliente'&&ultima.id.startsWith(`${canal}:${contact.data.contato_externo}:`)&&!x.agenteAna?.pausa&&!x.mensagens.some(mm=>mm.respostaAnaDe===ultima.id))origemEnvio=ultima.id;
        else if(latest.error||!x||ultima?.id!==messageId||x.agenteAna?.pausa){await avisarConfirmacaoPendente('a conversa mudou durante a reserva');return;}
      }else if(!cancelar&&!perguntar&&agendaReal&&agenda?.selected){
        // Seleção vencida ou fora da autorização nunca vira confirmação.
        r.mensagem='Não posso reservar esse horário agora. Peça novos horários disponíveis para continuar.';
        r.proximo_passo='Consultar novos horários disponíveis.';
      }
      // Claim persistente antes do envio impede replay em falha de rede; nunca reenvia automaticamente.
      const {enviarMensagemSistema}=await import('./envio.functions');
      // Modelo oficial 07.1 ("Olá, [nome]!…", lead que já disse o nome) não substitui a mensagem institucional do
      // atendimento inicial (08/12/2026: a equipe pediu exatamente o texto institucional). Até aqui ele nunca saía: o nome
      // dito no turno tirava o cliente do primeiro contato. Continua na biblioteca; decisão da Dra. no registro do dia.
      if(!saudou)r.mensagem=limitarNomeAna(r.mensagem,nome,c.mensagens.filter(x=>x.canal===canal&&x.de==='escritorio').slice(-2).map(x=>x.texto));
      const novosOferecidos=cancelar?novasLembrete:!escolhido&&!cancelar&&!perguntar&&!semConsulta&&agendaReal&&!agenda?.selected?(horarioPendente?[horarioPendente]:agenda?.slots??[]):[];
      if(retomada&&!r.urgente)r.mensagem=mensagemRetornoAna(m.texto,r.mensagem);
      // No atendimento inicial a saudação institucional sai inteira, mesmo com o nome dito no turno (08/12/2026).
      r.mensagem=semReintroducao(r.mensagem,!primeiroContato&&(atendimentoIniciado(c,canal,messageId)||!!identidade));
      // Vocativo com nome não conferido sai da resposta ("Obrigada, Siim está ótimo." → "Obrigada.", 07/12/2026).
      r.mensagem=semVocativoNaoVerificado(r.mensagem,[nome,identidade,respostaNome,clienteLocal?.nome],textosTurno);
      // Áudio (07/12/2026, pedido da Dra.): nenhuma frase sobre áudio sai ("não respondo áudio por aqui", "pode me
      // mandar por escrito?"). Se a resposta inteira falava de áudio, nada sai e a equipe recebe um aviso.
      const semAudio=semMencaoAudio(r.mensagem);
      if(semAudio.removidas){
        console.warn(JSON.stringify({evento:'anne_mencao_audio_removida',conversa:id,frases:semAudio.removidas,vazia:!semAudio.texto}));
        r.mensagem=semAudio.texto;
        if(!r.mensagem.trim()){
          if(reservaFeita){await avisarConfirmacaoPendente('a resposta falava de áudio');return;}
          await encerrarSemResposta('resposta_falava_de_audio');
          await atualizarConversa(db,id,x=>registrarAvisoRespostaAudio(x,messageId,new Date())).catch(()=>undefined);
          await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'anneAudio',p_resumo:'Resposta que falava de áudio não enviada; equipe avisada',p_status:'bloqueado'});
          return;
        }
      }
      // Secretaria ligada: horário, data, valor, processo ou CPF fora das fontes desta conversa retém a resposta.
      if(secretaria){
        const faltando=await conferirRespostaAtual(r.mensagem,async()=>{
          const fonte=await db.from('casos').select('dados').eq('id',id).eq('owner_id',row.data.owner_id).single();
          if(fonte.error||!fonte.data)throw new Error('Não foi possível conferir o recibo atualizado da consulta.');
          return fonte.data.dados as unknown as Conversa;
        },{horarios:[...novosOferecidos,...(escolhido?[escolhido]:[]),...(horarioPendente?[horarioPendente]:[]),...historicoHorarios],textos:[REGRAS_AGENDA_RESUMO,REGRAS_REAGENDAMENTO,'Alguém responsável te responde no próximo dia útil, a partir das 8h.',...linksOficiais(Object.values(TEMPLATES_OFICIAIS).map(t=>t.texto))]});
        if(faltando.length){
          await atualizarConversa(db,id,x=>reterRespostaNaoVerificada(x,r.mensagem,faltando,messageId));
          await db.rpc('registrar_audit_log',{p_ator:'Anne',p_perfil:'sistema',p_acao:'secretariaFatos',p_resumo:`Resposta retida: dado sem fonte verificada (${faltando.length})`,p_status:'bloqueado'});
          anotar('resposta_retida',{dados:faltando.length});
          return;
        }
      }
      efeitosIniciados=true;
      let sent:{idExterno?:string|undefined};
      const destino=contact.data.contato_externo;
      try{
        // Recusa temporária do UltraMsg: nova tentativa no mesmo turno, só depois de conferir que a mensagem não saiu.
        const r1=await enviarConferido(()=>enviarMensagemSistema({supabase:db,conversaId:id,texto:r.mensagem,motivo:'ana',contatoEsperado:destino,mensagemOrigem:origemEnvio,controleHumanoEm:c.agenteAna?.controleHumanoEm,permitirEncaminhamento:r.encaminhar_humano,...(novosOferecidos.length&&!horarioPendente?{horarios:novosOferecidos}:{})}),
          {conferir:desde=>conferirNoUltramsg(destino,r.mensagem,desde),anotar:f=>anotar('tentativa_falhou',f,'envio')});
        if('encontrada' in r1)sent={idExterno:r1.idExterno};
        else{if(r1.simulado)throw new Error('Canal desligado; resposta não enviada.');sent={idExterno:r1.idExterno};}
        anotar('enviada',{intencao:r.intencao,equipe:r.encaminhar_humano,horarios:novosOferecidos.length},'envio');
      }catch(error){
        // Conferido que nada saiu, sem reserva nem cancelamento neste turno: nada aconteceu para o cliente, e o turno
        // volta para a fila da recuperação (até 3 tentativas) em vez de ir direto para a equipe.
        if(erroEnvioNaoSaiu(error)&&!reservaFeita&&!cancelar)efeitosIniciados=false;
        const bloqueado=(error as {code?:string})?.code==='ana_envio_bloqueado';
        await avisarConfirmacaoPendente(bloqueado?'envio barrado: equipe assumiu, pausa ou limite de respostas':'falha no envio pelo WhatsApp; conferir se chegou antes de reenviar');
        if(bloqueado&&reservaFeita)return;
        throw error;
      }
      await atualizarConversa(db,id,current=>({...current,iaRetida:undefined,agenteAna:{...current.agenteAna,apresentado:true,...(gerenciar&&decisaoCancel==='pedir'&&current.agenteAna?.reservaCalendar?.id===c.agenteAna?.reservaCalendar?.id&&current.agenteAna?.reservaCalendar?{confirmacaoCancelamento:{eventoId:current.agenteAna.reservaCalendar.id,inicio:current.agenteAna.reservaCalendar.inicio,contato:telefone,expira:new Date(Date.now()+30*60000).toISOString()}}:{}),...(novosOferecidos.length?{horariosApresentados:[...new Set([...(current.agenteAna?.horariosApresentados??[]),...historicoHorarios,...novosOferecidos])],listasHorarios:(current.agenteAna?.listasHorarios??0)+1,pedidosOutrasOpcoes:pedidosOutras}:{})},mensagens:current.mensagens.some(x=>x.respostaAnaDe===origemEnvio&&x.id.startsWith('ana-eco:'))?current.mensagens.map(x=>x.respostaAnaDe===origemEnvio&&x.id.startsWith('ana-eco:')?{...x,idExterno:sent.idExterno}:x):inserirRespostaAna(current.mensagens,newMessage(r.mensagem,{autor:'Ana · assistente virtual',canal,idExterno:sent.idExterno,respostaAnaDe:origemEnvio,status:'enviada',...(modeloUsado?{modeloOficial:modeloUsado}:{}),...(geracaoIA?{geracaoIA}:{})}),origemEnvio)}));
      origemFinal=origemEnvio;
    }
    await atualizarConversa(db,id,x=>({...x,agenteAna:{...x.agenteAna,envioAna:undefined},mensagens:x.mensagens.map(m=>(m.id===messageId||m.id===origemFinal)&&m.iaExecucao?{...m,iaExecucao:{...m.iaExecucao,estado:'concluida' as const}}:m)}));
    const audit=await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'agenteAna',p_resumo:`${mode} · ${r.acao} · ${r.intencao}${r.urgente?' · urgente':''}`,p_status:'sucesso'});
    if(audit.error)throw new Error('Falha ao registrar auditoria.');
    if(r.acao!=='enviar'||!origemFinal)anotar(r.acao==='rascunho'?'resposta_retida':'sem_resposta',{acao:r.acao,intencao:r.intencao,equipe:r.encaminhar_humano});
  } catch(error) {
    const e=error as {statusCode?:number;responseBody?:string;message?:string;retryable?:boolean;code?:string;name?:string};
    if(e.code==='ana_envio_bloqueado'){await encerrarSemResposta('envio_barrado');await avisarSePausada();const outra=await turnoSemApagada(db,id,canal,messageId).catch(()=>undefined);if(outra)saida.substituta=outra;return;}
    const semAgenda=erroAgendaAdiada(error)?error:undefined;
    if(!semAgenda)console.error('Ana interrompida',error);
    const temporaria=!efeitosIniciados&&(e.retryable===true||e.code==='cancelled'||e.name==='TimeoutError');
    if(temporaria){
      let agendada=false;
      await atualizarConversa(db,id,x=>{
        const target=x.mensagens.find(m=>m.id===messageId);
        agendada=false;
        if(!target?.iaExecucao||target.iaExecucao.tentativas>=3||x.agenteAna?.humano||x.agenteAna?.pausa)return x;
        agendada=true;
        // Agenda sem leitura (14/12/2026): a recuperação do monitor retoma logo na próxima verificação; nada vai ao cliente.
        const retryEm=new Date(Date.now()+(semAgenda?ESPERA_AGENDA_ADIADA_MS:target.iaExecucao.tentativas*60000)).toISOString();
        return {...x,agenteAna:{...x.agenteAna,...(x.agenteAna?.envioAna?.mensagemId===messageId?{envioAna:undefined}:{}),erro:semAgenda?ERRO_AGENDA_ADIADA:erroEnvioNaoSaiu(error)?'O WhatsApp recusou o envio por instabilidade; nova tentativa automática pendente.':'Falha temporária; nova tentativa automática pendente.'},mensagens:x.mensagens.map(m=>m.id===messageId&&m.iaExecucao?{...m,iaExecucao:{...m.iaExecucao,estado:'aguardando' as const,retryEm,...(semAgenda?{adiadaAgenda:semAgenda.falha.tipo}:{})}}:m)};
      });
      if(agendada&&semAgenda){
        console.warn(JSON.stringify({evento:'anne_turno_adiado',conversa:id,motivo:'agenda_sem_leitura',momento:semAgenda.momento,tipo:semAgenda.falha.tipo,status:semAgenda.falha.status??null,tentativa:tentativaTurno,origem:opcoes.origem??'webhook',...pontoExecucao(request)}));
        await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'anaRetry',p_resumo:`${semAgenda.momento==='oferta'?'Agenda do ProJuris sem leitura':semAgenda.momento==='reserva'?'ProJuris sem acesso para reservar; nada gravado':'ProJuris sem acesso para cancelar; nada alterado'} (${semAgenda.falha.tipo}); turno adiado para nova tentativa ${tentativaTurno+1} de 3 · ${detalheFalhaAgenda(semAgenda.falha,request,opcoes.origem??'webhook')}`,p_status:'erro'});
        anotar('adiada_agenda_sem_leitura',{tentativa:tentativaTurno,falha:semAgenda.falha.tipo});
        return;
      }
      if(agendada){await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'anaRetry',p_resumo:erroEnvioNaoSaiu(error)?'WhatsApp recusou o envio por instabilidade; conferido que não saiu; recuperação agendada':'Geração temporariamente indisponível; recuperação agendada',p_status:'erro'});anotar(erroEnvioNaoSaiu(error)?'adiada_envio_recusado':'adiada_falha_temporaria',{tentativa:tentativaTurno});return;}
    }
    let safe='Não foi possível concluir a resposta da Ana; atendimento encaminhado para a equipe.';
    // Mensagens internas curtas (sem corpo de provedor) ajudam a equipe a saber o motivo real.
    if(e.message&&!e.responseBody&&!/\[\d{3}\]/.test(e.message))safe=`${safe} Motivo: ${e.message}`;
    try {const body=JSON.parse(e.responseBody??'{}');safe=body.message??body.error?.message??safe;}catch {/* Não exibir corpo bruto. */}
    safe=safe.slice(0,400);
    // Motivo para o aviso da equipe: só mensagem interna curta, nunca o corpo do provedor.
    const detalhe=e.message&&!e.responseBody&&!/\[\d{3}\]/.test(e.message)?e.message.slice(0,200):'falha no serviço da IA ou no envio.';
    const pause=falhaPausaIA(e);
    anotar(pause&&!efeitosIniciados?'espera_a_ia_voltar':efeitosIniciados?'falhou_com_envio_incerto':'falhou_equipe_assumiu',{codigo:e.code??e.name??null,tentativa:tentativaTurno},efeitosIniciados?'envio':'decisao');
    if(pause&&!efeitosIniciados){
      // Chave/conta recusada antes de qualquer envio: a conversa não passa para a equipe; a mensagem espera a retomada.
      await atualizarConversa(db,id,current=>({...estacionarMensagem(current,messageId),agenteAna:{...current.agenteAna,operacaoConsulta:undefined}}));
    }else{
      // Libera a operação de agenda travada pela falha; sem isso a conversa ficaria impedida de cancelar/remarcar para sempre.
      // Nunca em silêncio (A05): a conversa passa para a equipe com aviso prioritário.
      await atualizarConversa(db,id,current=>registrarAviso({...current,mensagens:current.mensagens.map(m=>m.id===messageId&&m.iaExecucao?{...m,iaExecucao:{...m.iaExecucao,estado:efeitosIniciados?'incerta' as const:'concluida' as const}}:m),agenteAna:{...current.agenteAna,humano:true,pausa:pause||current.agenteAna?.pausa===true,erro:safe,operacaoConsulta:undefined,proximoPasso:'Equipe: conferir falha da Ana antes de retomar.'}},{id:`falha-anne:${messageId}`,tipo:'triagem',prioridade:true,criadoEm:new Date().toISOString(),texto:efeitosIniciados?`A Anne parou no meio do atendimento e a conversa ficou com a equipe. Antes de responder, confira na conversa o que já saiu para o cliente. Motivo: ${detalhe}`:`A Anne não conseguiu responder e a conversa ficou com a equipe. Responda ao cliente. Motivo: ${detalhe}`}));
    }
    if(pause) {
      // Pausa da IA para o escritório: só as respostas escritas pelo modelo esperam; o monitor testa a chave e retoma.
      for(let attempt=0;attempt<5;attempt++){
      const latest=await db.from('office_workspace').select('dados,updated_at').eq('owner_id',row.data.owner_id).maybeSingle();
      if(latest.error)throw new Error('Não foi possível salvar a pausa da IA.');
      const salvo=(latest.data?.dados as unknown as OfficeState)??defaultState;
      const next={...salvo,anaPausa:novaPausaIA(e,salvo.anaPausa,new Date())};
      const save=latest.data?await db.from('office_workspace').update({dados:next as unknown as Json,updated_at:new Date().toISOString()}).eq('owner_id',row.data.owner_id).eq('updated_at',latest.data.updated_at).select('owner_id'):await db.from('office_workspace').insert({owner_id:row.data.owner_id,dados:next as unknown as Json}).select('owner_id');
      if(save.error)throw new Error('Não foi possível salvar a pausa da IA.');
      if(save.data?.length)break;
      if(attempt===4)throw new Error('Não foi possível salvar a pausa da IA.');
      }
    }
    await db.rpc('registrar_audit_log',{p_ator:'Ana',p_perfil:'sistema',p_acao:'agenteAna',p_resumo:pause&&!efeitosIniciados?(e.code==='limite_consumo'?'IA da Anne pausada: limite diário de chamadas atingido · mensagem aguarda a retomada':'IA da Anne pausada: provedor recusou o acesso · mensagem aguarda a retomada'):'Resposta interrompida · atendimento humano',p_status:'erro',p_erro:safe});
  }
}