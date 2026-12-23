// Base des métadonnées sur Turso (libSQL) au lieu de D1, quand TURSO_URL est défini (secret TURSO_TOKEN) :
// l'offre gratuite de D1 bloque au-delà de 100 000 lignes écrites par jour ; celle de Turso compte au mois et
// bloque elle aussi sans rien facturer. Même interface que D1 (prepare / bind / first / all / run / batch) :
// le reste du Worker ne change pas. Protocole HTTP de libSQL (Hrana sur /v2/pipeline), sans dépendance.

const arg = v => {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) };
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const b = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return { type: 'blob', base64: btoa(s) };
  }
  return { type: 'text', value: String(v) };
};
const val = c => {
  switch (c?.type) {
    case 'integer': { const n = Number(c.value); return Number.isSafeInteger(n) ? n : BigInt(c.value); }
    case 'float': return Number(c.value);
    case 'text': return c.value;
    case 'blob': { const s = atob(c.base64 || ''); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; }
    default: return null;
  }
};
// résultat Hrana → résultat D1 ({ results, success, meta })
const toD1 = r => {
  const cols = (r.cols || []).map(c => c.name);
  const results = (r.rows || []).map(row => Object.fromEntries(cols.map((n, i) => [n, val(row[i])])));
  const last = r.last_insert_rowid == null ? 0 : Number(r.last_insert_rowid);
  return { results, success: true, meta: { changes: r.affected_row_count || 0, last_row_id: last, rows_read: r.rows_read || 0, rows_written: r.rows_written || 0 } };
};
// instructions d'un fichier SQL ; commentaires « -- » retirés d'abord : un « ; » en fin de commentaire n'en termine pas une
export const statements = sql => sql.replace(/'(?:[^']|'')*'|--[^\n]*/g, s => (s[0] === '-' ? '' : s)).split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean);
const fail = e => Object.assign(new Error(`TURSO_ERROR: ${e?.message || 'erreur'}`), { code: e?.code });

export function tursoDb(env, fetchImpl = fetch) {
  let base = String(env.TURSO_URL);
  if (base.startsWith('libsql://')) base = 'https://' + base.slice('libsql://'.length);
  while (base.endsWith('/')) base = base.slice(0, -1);
  async function pipeline(requests) {
    const r = await fetchImpl(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TURSO_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [...requests, { type: 'close' }] }), signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw fail({ message: `HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}` });
    const j = await r.json();
    return j.results;
  }
  const stmtOf = s => ({ sql: s.sql, args: s.args.map(arg), want_rows: true });
  async function one(s) {
    const [res] = await pipeline([{ type: 'execute', stmt: stmtOf(s) }]);
    if (res.type !== 'ok') throw fail(res.error);
    return toD1(res.response.result);
  }
  class Stmt {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...args) { return new Stmt(this.sql, args); }
    async first(col) {
      const { results } = await one(this);
      const row = results[0];
      if (!row) return null;
      return col === undefined ? row : (row[col] ?? null);
    }
    all() { return one(this); }
    run() { return one(this); }
    async raw() { const { results } = await one(this); return results.map(o => Object.values(o)); }
  }
  return {
    prepare: sql => new Stmt(sql),
    // comme D1 : tout ou rien (transaction), un résultat par requête
    async batch(stmts) {
      if (!stmts.length) return [];
      const steps = [{ stmt: { sql: 'BEGIN' } }];
      stmts.forEach((s, i) => steps.push({ condition: { type: 'ok', step: i }, stmt: stmtOf(s) }));
      const n = stmts.length;
      steps.push({ condition: { type: 'ok', step: n }, stmt: { sql: 'COMMIT' } });
      steps.push({ condition: { type: 'not', cond: { type: 'ok', step: n + 1 } }, stmt: { sql: 'ROLLBACK' } });
      const [res] = await pipeline([{ type: 'batch', batch: { steps } }]);
      if (res.type !== 'ok') throw fail(res.error);
      const { step_results: out = [], step_errors: errs = [] } = res.response.result;
      const err = errs.slice(0, n + 2).find(Boolean);
      if (err || !out[n + 1]) throw fail(err || { message: 'transaction annulée' });
      return out.slice(1, n + 1).map(toD1);
    },
    async exec(sql) {
      const parts = statements(sql);
      const res = await pipeline(parts.map(p => ({ type: 'execute', stmt: { sql: p } })));
      const bad = res.find(x => x.type !== 'ok');
      if (bad) throw fail(bad.error);
      return { count: parts.length, duration: 0 };
    },
  };
}

// env avec DB remplacée par Turso si configuré (sinon inchangé : D1)
export const withDb = env => (env && env.TURSO_URL && env.TURSO_TOKEN && !env.__turso ? { ...env, DB: tursoDb(env), __turso: true } : env);
