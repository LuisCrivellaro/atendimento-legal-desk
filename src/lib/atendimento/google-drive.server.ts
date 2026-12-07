/** Google Drive (conta do escritório) via gateway de conectores. Somente servidor. */
const GATEWAY = 'https://connector-gateway.lovable.dev/google_drive';
export const RAIZ_DRIVE = 'Manager ADV – CS Lawyers';

function headers(extra: Record<string, string> = {}) {
  const lovable = process.env['LOVABLE_API_KEY'];
  const drive = process.env['GOOGLE_DRIVE_API_KEY'];
  if (!lovable || !drive) throw new Error('Google Drive não conectado.');
  return { Authorization: `Bearer ${lovable}`, 'X-Connection-Api-Key': drive, ...extra };
}

async function ok<T>(r: Response, acao: string): Promise<T> {
  if (!r.ok) {
    const body = await r.text();
    console.error(`Drive ${acao} [${r.status}]: ${body}`);
    throw new Error(`Google Drive recusou ${acao} [${r.status}].`);
  }
  return r.json() as Promise<T>;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export async function garantirPasta(nome: string, pai?: string): Promise<string> {
  const q = `name='${esc(nome)}' and mimeType='application/vnd.google-apps.folder' and trashed=false` + (pai ? ` and '${esc(pai)}' in parents` : '');
  const busca = await ok<{ files: { id: string }[] }>(
    await fetch(`${GATEWAY}/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' })}`, { headers: headers() }),
    'a busca de pasta',
  );
  if (busca.files[0]) return busca.files[0].id;
  const criada = await ok<{ id: string }>(
    await fetch(`${GATEWAY}/drive/v3/files?fields=id`, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder', ...(pai ? { parents: [pai] } : {}) }),
    }),
    'a criação de pasta',
  );
  return criada.id;
}

/** Garante a estrutura também em pastas antigas, sem mover ou alterar arquivos. */
export async function garantirSubpastasCliente(pastaCliente: string) {
  const nomes = ['1- Start', '2- Revisao', '3- Upload', '4- Andamento processual'] as const;
  const ids = await Promise.all(nomes.map(nome => garantirPasta(nome, pastaCliente)));
  const start = ids[0];
  if (!start) throw new Error('Pasta Start indisponível.');
  return { start };
}

/** Cria (ou reaproveita) Raiz / Categoria / Cliente e as quatro subpastas. */
export async function garantirPastaCliente(caminho: string) {
  let pai = await garantirPasta(RAIZ_DRIVE);
  for (const parte of caminho.split('/').filter(Boolean)) pai = await garantirPasta(parte.slice(0, 200), pai);
  await garantirSubpastasCliente(pai);
  return { id: pai, url: `https://drive.google.com/drive/folders/${pai}` };
}

/**
 * A pasta gravada no caso ainda serve? Falso só quando o Drive responde que ela não existe (404) ou está na lixeira
 * (`trashed` também vale para pasta dentro de outra apagada). Qualquer outra falha sobe como erro: pasta nova só com
 * certeza, nunca por uma falha passageira (evita pastas duplicadas). Em 19/11 duas fotos foram para pastas na lixeira.
 */
export async function pastaUtilizavel(id: string): Promise<boolean> {
  const r = await fetch(`${GATEWAY}/drive/v3/files/${encodeURIComponent(id)}?${new URLSearchParams({ fields: 'id,trashed,mimeType' })}`, { headers: headers() });
  if (r.status === 404) return false;
  const f = await ok<{ id: string; trashed?: boolean; mimeType?: string }>(r, 'a leitura da pasta do cliente');
  return !f.trashed && f.mimeType === 'application/vnd.google-apps.folder';
}

async function sha256Hex(bytes: Uint8Array) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Original já está em Start? Confere pelo conteúdo: a marca `origemSha256` (cópias feitas a partir de 07/12/2026) ou o
 * MD5 que o próprio Drive calcula (cópias antigas, sem marca). Nome de arquivo nunca decide.
 */
async function originalExistente(start: string, bytes: Uint8Array, sha: string) {
  const { createHash } = await import('node:crypto');
  const md5 = createHash('md5').update(bytes).digest('hex');
  const q = `'${esc(start)}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
  const lista = await ok<{ files?: { id: string; webViewLink?: string; md5Checksum?: string; appProperties?: Record<string, string> }[] }>(
    await fetch(`${GATEWAY}/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id,webViewLink,md5Checksum,appProperties)', pageSize: '1000' })}`, { headers: headers() }),
    'a busca de arquivo já copiado',
  );
  return (lista.files ?? []).find(f => f.appProperties?.['origemSha256'] === sha || f.md5Checksum === md5);
}

/** Recebe o ID da pasta do cliente; todo original recebido entra em Start (uma vez só por conteúdo). */
export async function enviarArquivo(pasta: string, nome: string, mime: string, bytes: Uint8Array, documento?: { chave: string; tipo: string; descricao: string }) {
  const { start } = await garantirSubpastasCliente(pasta);
  let sha: string | undefined;
  if (documento) {
    const q = `'${esc(start)}' in parents and trashed=false and appProperties has { key='pdfOrigem' and value='${esc(documento.chave)}' }`;
    const existentes = await ok<{ files: { id: string; webViewLink?: string }[] }>(await fetch(`${GATEWAY}/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id,webViewLink)', pageSize: '1' })}`, { headers: headers() }), 'a busca de PDF preparado');
    const existente = existentes.files[0];
    if (existente) return { id: existente.id, url: existente.webViewLink ?? `https://drive.google.com/file/d/${existente.id}/view` };
  } else {
    sha = await sha256Hex(bytes);
    const existente = await originalExistente(start, bytes, sha);
    if (existente) return { id: existente.id, url: existente.webViewLink ?? `https://drive.google.com/file/d/${existente.id}/view` };
  }
  const limite = 'cslawyers' + crypto.randomUUID();
  const meta = JSON.stringify({ name: nome, parents: [start], ...(documento ? { description: `Tipo de Documento: ${documento.tipo}\nDescrição: ${documento.descricao}\nCópia de organização; exige revisão jurídica antes do protocolo.`, appProperties: { pdfOrigem: documento.chave } } : { appProperties: { origemSha256: sha } }) });
  const enc = new TextEncoder();
  const partes = [enc.encode(`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: ${mime}\r\n\r\n`), bytes, enc.encode(`\r\n--${limite}--`)];
  const corpo = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of partes) { corpo.set(p, o); o += p.length; }
  const r = await ok<{ id: string; webViewLink?: string }>(
    await fetch(`${GATEWAY}/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink`, {
      method: 'POST', headers: headers({ 'Content-Type': `multipart/related; boundary=${limite}` }), body: corpo,
    }),
    'o envio do arquivo',
  );
  return { id: r.id, url: r.webViewLink ?? `https://drive.google.com/file/d/${r.id}/view` };
}
