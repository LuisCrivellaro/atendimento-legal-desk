// Erro do ProJuris sem dados do cliente nem credenciais. Arquivo neutro: usado pelo servidor e pelo simulador.
export type TipoErroProjuris = 'configuracao' | 'autenticacao' | 'sem_permissao' | 'limite' | 'indisponivel' | 'tempo' | 'resposta';

/** "sem_permissao" (403) deve ser registrado e avisado, nunca contornado. */
export class ErroProjuris extends Error {
  readonly tipo: TipoErroProjuris;
  readonly status: number | undefined;
  /** Quem recusou, só com dados técnicos da resposta (servidor, ponto da Cloudflare, título da página). */
  readonly diagnostico: string | undefined;
  constructor(tipo: TipoErroProjuris, mensagem: string, status?: number, diagnostico?: string) {
    super(mensagem);
    this.name = 'ErroProjuris';
    this.tipo = tipo;
    this.status = status;
    this.diagnostico = diagnostico;
  }
}
