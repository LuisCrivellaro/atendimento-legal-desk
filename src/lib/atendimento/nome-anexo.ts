// Nome do arquivo que o cliente recebe pelo WhatsApp (11/12/2026, pedido da Dra.: escolher o nome antes de enviar).
// A equipe escreve só o nome; a extensão do arquivo guardado é mantida, para o celular do cliente abrir o arquivo
// com o programa certo. Tela e servidor usam as mesmas regras.

/** Limite do nome (sem a extensão); o UltraMsg aceita até 255 caracteres no `filename`. */
export const NOME_ANEXO_MAX = 120;

/** Caracteres que o Windows não aceita em nome de arquivo: o cliente não conseguiria salvar o arquivo com esse nome. */
const PROIBIDOS = /[\\/:*?"<>|]/;
// Caracteres de controle (quebra de linha, tabulação...) nunca entram no nome.
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u001f\u007f]/;

/** Separa o nome guardado em nome e extensão (".pdf"). Extensão só com letras e números, até 8 caracteres. */
export function separarNomeArquivo(nome: string): { base: string; extensao: string } {
  const limpo = nome.trim();
  const ponto = limpo.lastIndexOf('.');
  const extensao = ponto > 0 ? limpo.slice(ponto) : '';
  return /^\.[A-Za-z0-9]{1,8}$/.test(extensao) ? { base: limpo.slice(0, ponto), extensao: extensao.toLowerCase() } : { base: limpo, extensao: '' };
}

/** Nome sem espaços sobrando e sem a extensão repetida ("Contrato.pdf" + ".pdf" vira "Contrato"). */
function baseLimpa(base: string, extensao: string): string {
  const b = base.normalize('NFC').replace(/\s+/g, ' ').trim();
  return extensao && b.toLowerCase().endsWith(extensao) ? b.slice(0, -extensao.length).trim() : b;
}

/** Por que o nome não pode ser usado (null = pode). Texto curto, mostrado embaixo do campo. */
export function problemaNomeAnexo(base: string, extensao = ''): string | null {
  const b = baseLimpa(base, extensao);
  if (!b) return 'Escreva o nome do arquivo.';
  if (CONTROLE.test(base)) return 'O nome não pode ter quebra de linha.';
  if (PROIBIDOS.test(b)) return 'O nome não pode ter \\ / : * ? " < > |.';
  if (/^\.+$/.test(b)) return 'Escreva o nome do arquivo.';
  if (b.length > NOME_ANEXO_MAX) return `Nome longo demais (${b.length} de ${NOME_ANEXO_MAX} caracteres).`;
  return null;
}

/** Nome final enviado ao cliente: o nome escrito pela equipe mais a extensão do arquivo guardado. */
export function nomeFinalAnexo(base: string, extensao: string): string {
  return `${baseLimpa(base, extensao)}${extensao}`;
}
