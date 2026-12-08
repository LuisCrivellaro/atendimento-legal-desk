/**
 * Cadastro fechado (plano de 08/12/2026, A01). Uma conta nova só é criada se o e-mail estiver na lista
 * `acesso_liberado`, conferida no banco pelo gatilho `handle_new_user` (docs/sql/A01_cadastro_fechado.sql). Quando o
 * gatilho recusa, o servidor de login devolve um erro genérico ("Database error saving new user"); esta função o
 * transforma no aviso que a pessoa entende. Contas que já existem não passam pelo gatilho e entram como antes.
 */
export const AVISO_ACESSO_NAO_LIBERADO =
  'Este e-mail ainda não tem acesso ao MANAGER ADV. Peça ao escritório para liberar o seu acesso e tente de novo.';

const RECUSA_DO_GATILHO = ['database error saving new user', 'acesso não liberado'];

/** Texto do erro de login para a tela: recusa por falta de liberação, senha errada ou falha genérica. */
export function mensagemErroLogin(erro: string | null | undefined): string {
  const texto = (erro ?? '').toLowerCase();
  if (RECUSA_DO_GATILHO.some(t => texto.includes(t))) return AVISO_ACESSO_NAO_LIBERADO;
  if (texto.includes('invalid login')) return 'E-mail ou senha incorretos.';
  return 'Não foi possível entrar. Tente novamente.';
}

/**
 * Erro devolvido pelo servidor de login no endereço de retorno (`?error_description=` ou `#error_description=`), como
 * acontece quando o login com Google é recusado. Devolve null quando não há erro.
 */
export function erroNoRetorno(search: string, hash: string): string | null {
  for (const parte of [search, hash]) {
    const params = new URLSearchParams(parte.replace(/^[?#]/, ''));
    const descricao = params.get('error_description') ?? params.get('error');
    if (descricao) return descricao;
  }
  return null;
}
