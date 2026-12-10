// Backend falso, em memória, SÓ para a versão de demonstração no navegador.
// Substitui o Supabase: login, tabelas, funções (rpc) e arquivos. Dados fictícios.
import seed from './seed.json';

export const USER = '11111111-1111-4111-8111-111111111111';
const LAWYER2 = '22222222-2222-4222-8222-222222222222';
const caseId = (i: number) => `aaaaaaaa-0000-4000-8000-00000000000${i}`;
// v3 (07/12/2026): áudios fictícios na semente (mensagens de voz do Atendimento).
// v4 (10/12/2026): agenda fictícia do WhatsApp do escritório (nomes salvos e um contato não salvo).
const KEY = 'manager-adv-demo-db-v4';
const SESSION_KEY = 'manager-adv-demo-session-v1';
type Row = Record<string, any>;

const store = {
  get(k: string) { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set(k: string, v: string) { try { globalThis.localStorage?.setItem(k, v); } catch { /* sem armazenamento */ } },
  del(k: string) { try { globalThis.localStorage?.removeItem(k); } catch { /* sem armazenamento */ } },
};

/**
 * Áudio fictício para a demonstração (WAV 8 kHz, mono): notas suaves com subida e descida de volume, no ritmo de uma
 * fala curta. Nenhuma voz real; serve só para o player tocar, mostrar progresso e velocidade.
 */
function audioFicticio(segundos: number, notas: number[]): string {
  const taxa = 8000; const n = Math.round(segundos * taxa);
  const b = new Uint8Array(44 + n * 2); const v = new DataView(b.buffer);
  const txt = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVE'); txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, taxa, true); v.setUint32(28, taxa * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
  const porNota = n / notas.length;
  for (let i = 0; i < n; i++) {
    const k = Math.min(notas.length - 1, Math.floor(i / porNota)); const t = (i - k * porNota) / porNota;
    const envelope = Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 2;
    const amostra = Math.sin((2 * Math.PI * notas[k]! * i) / taxa) * 0.32 * envelope;
    v.setInt16(44 + i * 2, Math.round(amostra * 32767), true);
  }
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function seedDb(): Record<string, Row[]> {
  const now = new Date().toISOString();
  const db: Record<string, Row[]> = {
    profiles: [
      { id: USER, nome: 'Dra. Carolina Santos', cargo: 'Advogada Sênior' },
      { id: LAWYER2, nome: 'Dr. Rafael Costa', cargo: 'Advogado Júnior' },
    ],
    user_roles: [
      { user_id: USER, role: 'advogada_senior' },
      { user_id: USER, role: 'admin' },
      { user_id: LAWYER2, role: 'advogado_junior' },
    ],
    casos: [], checklist_itens: [], office_workspace: [], legal_approvals: [], draft_review_assignments: [], files: [],
  };
  (seed as any[]).forEach((d, i) => {
    const { documentos, ...dados } = d;
    db.casos.push({ id: caseId(i), owner_id: USER, nome: d.nome, etapa: d.etapa, dados, ordem: i, updated_at: now });
    (documentos as any[]).forEach((doc, j) =>
      db.checklist_itens.push({ id: `bbbbbbbb-0000-4000-8000-0000000${i}0${j}`, caso_id: caseId(i), owner_id: USER, nome: doc.nome, recebido: doc.recebido, ordem: j }),
    );
  });
  // Mensagens de voz fictícias: o áudio do Paulo (recebido) e uma nota de voz enviada pela equipe à Helena.
  const vozPaulo = `${USER}/${caseId(3)}/demo-voz/audio_2026-10-18-14-02-11.wav`;
  const vozEquipe = `${USER}/${caseId(2)}/demo-voz/audio-equipe_2026-12-03-10-15-00.wav`;
  db.files.push({ path: vozPaulo, type: 'audio/wav', b64: audioFicticio(6.4, [294, 330, 262, 349, 294, 247, 330, 262]) });
  db.files.push({ path: vozEquipe, type: 'audio/wav', b64: audioFicticio(4.2, [392, 440, 349, 392, 330]) });
  const paulo = db.casos[3]!.dados; paulo.mensagens = paulo.mensagens.map((m: Row) => m.tipo === 'audio' ? { ...m, arquivo: '[audio recebido pelo WhatsApp]', path: vozPaulo, duracaoSeg: 6.4 } : m);
  const helena = db.casos[2]!.dados; helena.mensagens = [...helena.mensagens, { id: 'm4', de: 'escritorio', texto: '', tipo: 'audio', arquivo: 'Áudio 0:04', path: vozEquipe, duracaoSeg: 4.2, hora: 'Ontem', autor: 'Dra. Carolina Santos', status: 'lida' }];
  // Áudios mandados pelo celular do escritório (10/12/2026): um guardado (toca), um anexo antigo sem o tipo gravado
  // ("Buscar áudio no WhatsApp") e um áudio que não foi guardado ("Tentar de novo"). Na demonstração não há WhatsApp,
  // então a busca responde que ele não está configurado.
  const vozCelular = `${USER}/${caseId(3)}/demo-voz/audio-celular_2026-10-18-18-30-00.wav`;
  db.files.push({ path: vozCelular, type: 'audio/wav', b64: audioFicticio(5.1, [330, 392, 349, 294, 330, 262]) });
  const doCelular = { de: 'escritorio', texto: '[arquivo enviado pelo celular do escritório]', canal: 'ultramsg', autor: 'Equipe · celular do escritório', status: 'lida' };
  paulo.mensagens = [...paulo.mensagens,
    { ...doCelular, id: 'cel-1', idExterno: 'true_demo@c.us_CEL1', tipo: 'audio', tipoWhatsApp: 'ptt', path: vozCelular, duracaoSeg: 5.1, hora: '18/10' },
    { ...doCelular, id: 'cel-2', idExterno: 'true_demo@c.us_CEL2', hora: '18/10' },
    { ...doCelular, id: 'cel-3', idExterno: 'true_demo@c.us_CEL3', tipo: 'audio', tipoWhatsApp: 'ptt', hora: '18/10', erroArquivo: 'Áudio não guardado (o WhatsApp não devolveu o arquivo do áudio). Use "Tentar de novo" ou ouça no celular do escritório.' },
  ];
  // Cópia do ProJuris fictícia (A18): a Helena tem vínculo confirmado, a Mariana tem cadastro sugerido pelo telefone.
  const lidoEm = new Date(Date.now() - 42 * 60000).toISOString();
  const pj = (codigo: number, nome: string, telefone: string) => ({ codigo, nome, tipo: 'FISICA', cpfCnpj: null, telefone, email: null, endereco: null, cidade: 'Belo Horizonte', estado: 'MG', nascimento: null, classificacoes: null, habilitado: true, incluidoEm: null });
  const pjProcesso = { codigoProcesso: 9001, processoNumeroWs: [{ numeroDoProcesso: '5004821-37.2026.4.03.6183', principal: true }], situacaoProcesso: { chave: 1, valor: 'Ativo' }, processoEnvolvidoSimplificadoWs: [{ codigoPessoaEnvolvido: 501, flagCliente: true }], orgaoJudicial: 'Justiça Federal - TRF3', vara: '3ª Vara Previdenciária', assunto: 'Auxílio por incapacidade temporária', segredoJustica: false };
  db.projuris_base = [{ owner_id: USER, sincronizado_em: lidoEm, carteira: { lista: [pj(501, 'Helena Cardoso Prado', '(31) 98455-2290'), pj(502, 'Mariana Albuquerque Teixeira', '(11) 98812-4471')], processos: { '501': [pjProcesso] }, nomes: {}, semData: 0, em: lidoEm } }];
  db.projuris_sync_processos = [{ owner_id: USER, codigo_processo: 9001, ultimo_sucesso: new Date(Date.now() - 18 * 60000).toISOString(), erro: null, falhas: 0, atuais: [
    { codigo: 1, data: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), tipo: 'Despacho', descricao: 'Designada perícia médica para 11/01/2027 às 14h30, no consultório do perito.', privado: false },
    { codigo: 2, data: new Date(Date.now() - 9 * 864e5).toISOString().slice(0, 10), tipo: 'Juntada', descricao: 'Juntada de procuração e documentos pessoais.', privado: false },
  ] }];
  helena.agenteAna = { ...(helena.agenteAna ?? {}), vinculoProjuris: { codigoPessoa: 501, nome: 'Helena Cardoso Prado', status: 'confirmado', origem: 'telefone', desde: lidoEm },
    eventosProcessuais: [{ chave: 'pericia:9001:2027-01-11', tipo: 'pericia', codigoProcesso: 9001, data: '11/01/2027', hora: '14h30', tipoPericia: 'médica', estado: 'rascunho', pedido: 'demo', criadoEm: lidoEm }] };
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  db.office_workspace.push({
    owner_id: USER, updated_at: now,
    dados: {
      demo: true,
      casos: {
        [caseId(0)]: { area: 'Previdenciário', fase: 'Em redação', pendencias: ['Solicitar laudo atualizado do ortopedista'], peticao: 'EXCELENTÍSSIMO SENHOR DOUTOR JUIZ FEDERAL DA ___ VARA PREVIDENCIÁRIA DE SÃO PAULO/SP\n\nMARIANA ALBUQUERQUE TEIXEIRA, brasileira, auxiliar de produção, inscrita no CPF sob o nº 412.887.330-15, vem, por seus advogados, propor\n\nAÇÃO DE RESTABELECIMENTO DE AUXÍLIO POR INCAPACIDADE TEMPORÁRIA\n\nem face do INSTITUTO NACIONAL DO SEGURO SOCIAL – INSS, pelos fatos e fundamentos a seguir.\n\nI – DOS FATOS\n\nA autora trabalhou por 9 anos como auxiliar de produção e encontra-se afastada por LER/DORT desde 03/2025. O benefício foi negado pelo INSS em 08/2026.\n\nII – DO DIREITO\n\n[Fundamentação a completar após revisão humana.]\n\nIII – DOS PEDIDOS\n\na) o restabelecimento do auxílio por incapacidade temporária;\nb) a conversão em aposentadoria por incapacidade permanente, se constatada a incapacidade definitiva.\n\nDá-se à causa o valor de R$ [a calcular].\n\nNestes termos, pede deferimento.' },
        [caseId(2)]: {
          area: 'Previdenciário', fase: 'Revisão concluída',
          movements: [
            { id: 'mv1', cnj: '5004821-37.2026.4.03.6183', data: day(0), texto: 'Designada perícia médica para 11/11/2026 às 14h30.', prazo: day(22), concluido: false, aviso: true, tipo: 'perícia', eventoData: '2026-11-11', nova: true },
            { id: 'mv2', cnj: '1012334-08.2025.8.26.0100', data: day(-6), texto: 'Intimação para manifestação sobre cálculos de liquidação.', prazo: day(3), concluido: false, fatal: true },
          ],
        },
        [caseId(4)]: { area: 'Trabalhista', fase: 'A preparar', pendencias: ['Comprovante de residência ilegível'] },
      },
      training: { instrucoes: 'Responda com clareza e acolhimento. Não prometa resultados. Encaminhe questões jurídicas à advogada responsável.', proibidos: ['garantia de resultado', 'prazo de pagamento', 'valor da causa', 'honorários', 'ganhar'], exemplos: [], versoes: [] },
    },
  });
  // Agenda fictícia do WhatsApp do escritório (10/12/2026): quatro contatos salvos (com código e anotação da equipe) e
  // um não salvo, que aparece pelo número. Os perfis são só referência e nunca viram o nome mostrado.
  const agendaDemo: [number, string | null, string][] = [
    [0, 'Mariana Albuquerque – Previdenciário', 'Mari 🌸'], [1, '0217 – Rogério Batista', 'Rogério B.'],
    [2, 'Helena Cardoso Prado', 'Lena'], [3, null, 'Paulinho ⚽'], [4, 'Juliana – Cliente', 'Ju'],
  ];
  const contatosDemo: Row = {};
  for (const [i, salvo, perfil] of agendaDemo) {
    const telefone = String(db.casos[i]!.dados.telefone ?? '').replace(/\D/g, '').replace(/^(?!55)/, '55');
    contatosDemo[`55${telefone.slice(2, 4)}${telefone.slice(-8)}`] = { telefone, chatId: `${telefone}@c.us`, perfil, conferidoEm: now, ...(salvo ? { agenda: salvo, salvo: true } : { salvo: false }) };
  }
  db.office_workspace[0]!.dados.agendaWhatsApp = {
    contatos: contatosDemo, sincronizadoEm: now, ambiguos: 0,
    ultimaSincronizacao: { em: now, origem: 'automatica', status: 'ok', sincronizados: 5, salvos: 4, naoSalvos: 1, semConfirmacao: 0, novos: 0, renomeados: 0, removidos: 0, removidosRetidos: 0, ambiguos: 0, erros: [] },
  };
  // Helena já tem checklist e minuta aprovadas (caso em andamento).
  db.legal_approvals.push({ caso_id: caseId(2), kind: 'checklist', revision: '*' }, { caso_id: caseId(2), kind: 'draft', revision: '*' });
  return db;
}

let db: Record<string, Row[]> = (() => { const s = store.get(KEY); if (s) { try { return JSON.parse(s); } catch { /* recria */ } } return seedDb(); })();
const persist = () => store.set(KEY, JSON.stringify(db));
export function resetDemo() { store.del(KEY); db = seedDb(); persist(); }

const user = { id: USER, email: 'carolina@cslawyers.com.br', user_metadata: { full_name: 'Dra. Carolina Santos' }, app_metadata: {}, aud: 'authenticated', created_at: new Date().toISOString() };
const session = () => ({ access_token: 'demo.preview.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
const loggedIn = () => store.get(SESSION_KEY) === '1';
const ok = (data: any) => ({ data, error: null });
const fail = (message: string) => ({ data: null, error: { message } });
const listeners = new Set<(e: string, s: any) => void>();
const emit = (e: string) => setTimeout(() => listeners.forEach((l) => l(e, loggedIn() ? session() : null)), 0);

class Query implements PromiseLike<any> {
  private filters: ((r: Row) => boolean)[] = [];
  private sort?: [string, boolean];
  private mode: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private payload: any;
  private one?: 'single' | 'maybe';
  /** Colunas lidas por caminho JSON (`apelido:coluna->chave`), como o painel faz; as demais colunas vêm inteiras. */
  private caminhos: [string, string, string][] = [];
  constructor(private table: string) { db[table] ??= []; }
  select(cols?: string) {
    for (const item of String(cols ?? '').split(',')) {
      const m = /^\s*(\w+):(\w+)->(\w+)\s*$/.exec(item);
      if (m) this.caminhos.push([m[1]!, m[2]!, m[3]!]);
    }
    return this;
  }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this; }
  in(c: string, v: any[]) { this.filters.push((r) => v.includes(r[c])); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  match(o: Row) { Object.entries(o).forEach(([c, v]) => this.eq(c, v)); return this; }
  filter(c: string, _op: string, v: any) { return this.eq(c, v); }
  not(c: string, op: string, v: any) { if (op === 'is') this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => r[c] != null && r[c] < v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => r[c] != null && r[c] > v); return this; }
  gte() { return this; } lte() { return this; } limit() { return this; } range() { return this; }
  order(c: string, o?: { ascending?: boolean }) { this.sort = [c, o?.ascending !== false]; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  insert(p: any) { this.mode = 'insert'; this.payload = p; return this; }
  update(p: any) { this.mode = 'update'; this.payload = p; return this; }
  upsert(p: any) { this.mode = 'upsert'; this.payload = p; return this; }
  delete() { this.mode = 'delete'; return this; }
  private run() {
    const t = db[this.table]!;
    const match = (r: Row) => this.filters.every((f) => f(r));
    let out: Row[];
    if (this.mode === 'insert') { const arr: Row[] = [].concat(this.payload); arr.forEach((r) => { r.id ??= crypto.randomUUID(); r.updated_at ??= new Date().toISOString(); r.ordem ??= t.length; }); t.push(...structuredClone(arr)); out = arr; }
    else if (this.mode === 'update') { out = t.filter(match); out.forEach((r) => Object.assign(r, structuredClone(this.payload))); }
    else if (this.mode === 'upsert') {
      out = [].concat(this.payload);
      out.forEach((p) => { const key = p.id ? 'id' : p.owner_id ? 'owner_id' : 'caso_id'; const ex = t.find((r) => r[key] === p[key]); ex ? Object.assign(ex, structuredClone(p)) : t.push(structuredClone(p)); });
    } else if (this.mode === 'delete') { out = t.filter(match); db[this.table] = t.filter((r) => !match(r)); }
    else out = t.filter(match).map((r) => structuredClone(r));
    if (this.mode === 'select') for (const r of out) for (const [apelido, col, chave] of this.caminhos) r[apelido] = r[col]?.[chave] ?? null;
    if (this.mode !== 'select') persist();
    if (this.sort) { const [c, asc] = this.sort; out.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
    if (this.one) {
      if (!out.length && this.one === 'single') return fail('Registro não encontrado');
      return ok(out[0] ?? null);
    }
    return ok(out);
  }
  then<A, B>(res?: ((v: any) => A) | null, rej?: ((e: any) => B) | null) { return Promise.resolve(this.run()).then(res, rej); }
}

// Revisão do material: editar checklist ou minuta invalida a aprovação (como no banco real).
const ws = () => db.office_workspace.find((w) => w.owner_id === USER)!.dados;
function revision(c: string, kind: string) {
  if (kind === 'checklist') return JSON.stringify(db.checklist_itens.filter((i) => i.caso_id === c).map((i) => [i.nome, i.recebido]));
  return String(ws().casos?.[c]?.peticao ?? '');
}
const approved = (c: string, kind: string) => db.legal_approvals.some((a) => a.caso_id === c && a.kind === kind && (a.revision === '*' || a.revision === revision(c, kind)));

function rpc(name: string, args: any = {}) {
  const r = (() => {
    if (name === 'material_status') return ok({ checklist: approved(args.p_case, 'checklist'), draft: approved(args.p_case, 'draft'), canApprove: true });
    if (name === 'approve_material') {
      const c = args.p_case;
      if (args.p_kind === 'checklist') { const itens = db.checklist_itens.filter((i) => i.caso_id === c); if (!itens.length || itens.some((i) => !i.recebido)) return fail('Checklist incompleto'); }
      if (args.p_kind === 'draft' && (!approved(c, 'checklist') || !String(ws().casos?.[c]?.peticao ?? '').trim())) return fail('A minuta exige checklist aprovado e texto salvo');
      db.legal_approvals.push({ caso_id: c, kind: args.p_kind, revision: revision(c, args.p_kind) });
      return ok(null);
    }
    if (name === 'draft_approval_queue') {
      const casos = ws().casos ?? {};
      const rows = db.casos.filter((c) => String(casos[c.id]?.peticao ?? '').trim()).sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => {
        const a = db.draft_review_assignments.find((x) => x.caso_id === c.id);
        return { id: c.id, name: c.nome, ownerId: c.owner_id, ownerName: 'Dra. Carolina Santos', lawyerId: a?.lawyer_id ?? null, dueDate: a?.due_date ?? null, draft: casos[c.id].peticao, checklistApproved: approved(c.id, 'checklist'), draftApproved: approved(c.id, 'draft'), previousApproval: db.legal_approvals.some((x) => x.caso_id === c.id && x.kind === 'draft'), updatedAt: c.updated_at, mine: true };
      });
      return ok({ entireOffice: true, rows, lawyers: [{ id: USER, name: 'Dra. Carolina Santos' }, { id: LAWYER2, name: 'Dr. Rafael Costa' }], updatedAt: new Date().toISOString() });
    }
    // Papéis da demonstração (mesma regra de `user_roles` do sistema): telas só de sênior/admin aparecem.
    if (name === 'has_role') return ok(db.user_roles.some((r: { user_id: string; role: string }) => r.user_id === args._user_id && r.role === args._role));
    if (name === 'schedule_draft_review') {
      db.draft_review_assignments = db.draft_review_assignments.filter((x) => x.caso_id !== args.p_case);
      db.draft_review_assignments.push({ caso_id: args.p_case, lawyer_id: args.p_lawyer ?? null, due_date: args.p_due ?? null });
      return ok(null);
    }
    return ok(null);
  })();
  persist();
  return Promise.resolve(r);
}

const toB64 = async (b: Blob) => { const bytes = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

// Qualquer outro método do construtor de consultas (or, ilike, contains, returns…) que o app passe a usar
// continua encadeando sem filtrar, para a demonstração não quebrar a cada versão nova do sistema.
function encadear(q: Query): Query {
  const proxy: any = new Proxy(q, {
    get(t: any, p) {
      if (typeof p === 'symbol' || p in t) {
        const v = Reflect.get(t, p, t);
        return typeof v === 'function' ? (...a: any[]) => { const out = v.apply(t, a); return out === t ? proxy : out; } : v;
      }
      return () => proxy;
    },
  });
  return proxy;
}
const canalFalso = () => { const ch: any = { on: () => ch, subscribe: () => ch, unsubscribe: async () => 'ok', send: async () => 'ok', track: async () => 'ok' }; return ch; };

export function createClient(..._a: any[]) {
  return {
    from: (t: string) => encadear(new Query(t)),
    rpc,
    auth: {
      getUser: async () => ok({ user: loggedIn() ? user : null }),
      getSession: async () => ok({ session: loggedIn() ? session() : null }),
      getClaims: async () => ok({ claims: { sub: USER, email: user.email } }),
      onAuthStateChange: (cb: any) => { listeners.add(cb); return { data: { subscription: { unsubscribe() { listeners.delete(cb); } } } }; },
      signInWithPassword: async () => { store.set(SESSION_KEY, '1'); emit('SIGNED_IN'); return ok({ user, session: session() }); },
      signUp: async () => { store.set(SESSION_KEY, '1'); emit('SIGNED_IN'); return ok({ user, session: session() }); },
      setSession: async () => { store.set(SESSION_KEY, '1'); emit('SIGNED_IN'); return ok({ session: session() }); },
      signOut: async () => { store.del(SESSION_KEY); emit('SIGNED_OUT'); return { error: null }; },
    },
    storage: {
      from: () => ({
        // Arquivos ficam só nesta sessão do navegador (base64 até ~2 MB para caber no armazenamento local).
        upload: async (path: string, file: Blob) => { const small = file.size < 2_000_000; db.files.push({ path, type: file.type, b64: small ? await toB64(file) : null }); persist(); return ok({ path }); },
        download: async (path: string) => {
          const f = db.files.find((x) => x.path === path);
          if (f?.b64) { const bin = atob(f.b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return ok(new Blob([u], { type: f.type })); }
          return ok(new Blob(['Arquivo de demonstração'], { type: f?.type || 'application/pdf' }));
        },
        remove: async () => ok([]),
        // URL "assinada" da demonstração: o próprio arquivo guardado, para o player tocar sem servidor.
        createSignedUrl: async (path: string) => { const f = db.files.find((x) => x.path === path); return ok({ signedUrl: f?.b64 ? `data:${f.type};base64,${f.b64}` : '#' }); },
      }),
    },
    functions: { invoke: async () => ok(null) },
    channel: canalFalso,
    removeChannel: () => {},
    removeAllChannels: () => {},
  };
}
export default { createClient };
