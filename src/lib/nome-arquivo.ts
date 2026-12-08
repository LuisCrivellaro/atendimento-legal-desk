// Nome de arquivo no armazenamento do caso (08/12/2026, docs/ARQUIVOS_RECEBIDOS_2026-12-08.md). O armazenamento só
// aceita no caminho letras sem acento, números e poucos símbolos: "Procuração.pdf" ou "Contrato nº 3.pdf" eram recusados
// ("Arquivo não guardado (o armazenamento recusou o arquivo)"). O caminho usa uma versão segura do nome; o nome original
// continua no registro do arquivo (mensagem, Documentos, Drive) e é o que a equipe vê e baixa.

/** Nome seguro para o caminho: sem acento, só A–Z, 0–9, ponto, hífen e sublinhado, extensão preservada. */
export function nomeParaArmazenamento(nome: string, padrao = 'arquivo'): string {
  const base = nome.split(/[\\/]/).pop() ?? '';
  const ascii = base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_');
  const partes = /^(.*?)(\.[A-Za-z0-9]{1,8})?$/.exec(ascii);
  const raiz = (partes?.[1] ?? '').replace(/^[._-]+/, '').slice(0, 90).replace(/[._-]+$/, '');
  const ext = (partes?.[2] ?? '').toLowerCase();
  return `${raiz || padrao}${ext}`;
}

/** Caminho do arquivo no armazenamento privado: pasta do dono, do caso e uma pasta única por arquivo. */
export function caminhoArquivoCaso(ownerId: string, casoId: string, nome: string, id: string = crypto.randomUUID()): string {
  return `${ownerId}/${casoId}/${id}/${nomeParaArmazenamento(nome)}`;
}

/** Nome para mostrar e baixar: o original, sem barras nem caracteres de controle, com até 200 caracteres. */
export function nomeDeExibicao(nome: string | undefined, padrao: string): string {
  const semControle = [...(nome ?? '')].filter(ch => { const c = ch.charCodeAt(0); return c > 31 && c !== 127; }).join('');
  const limpo = semControle.replace(/[\\/]/g, '_').trim().slice(0, 200);
  return limpo || padrao;
}
