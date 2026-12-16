/**
 * Chave do Agente de Confirmação (15/12/2026), em `office_workspace.dados.secretaria.agenteConfirmacao`, gravada só por
 * sênior/admin pelo servidor. Desligada por padrão. Chave mestra do servidor: `ANNE_AGENTE_CONFIRMACAO_DESLIGADA=1`.
 * Fica separada das regras para a configuração da secretaria não carregar o resto do módulo.
 */
export interface ConfigAgenteConfirmacao {
  ativo: boolean;
  alteradoPor?: string | undefined;
  alteradoEm?: string | undefined;
}
export const CONFIG_AGENTE_CONFIRMACAO_PADRAO: ConfigAgenteConfirmacao = { ativo: false };

/** Lê sem confiar no conteúdo: só o booleano `true` liga. */
export function lerConfigAgenteConfirmacao(v: unknown): ConfigAgenteConfirmacao {
  const s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    ativo: s['ativo'] === true,
    ...(typeof s['alteradoPor'] === 'string' ? { alteradoPor: s['alteradoPor'].slice(0, 80) } : {}),
    ...(typeof s['alteradoEm'] === 'string' && Number.isFinite(Date.parse(s['alteradoEm'])) ? { alteradoEm: s['alteradoEm'] } : {}),
  };
}

/** Recebe a chave mestra (não lê `process.env`) para continuar puro e testável. */
export function agenteConfirmacaoAtivo(config: ConfigAgenteConfirmacao, chaveMestra?: string | undefined) {
  return config.ativo && chaveMestra !== '1' && chaveMestra !== 'true';
}
