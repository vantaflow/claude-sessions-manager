// Faux serveur Turso pour les tests : protocole HTTP de libSQL (Hrana, POST /v2/pipeline : execute, batch, close)
// sur une base SQLite locale (node:sqlite). Le test lit la même base directement (openDb).
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const toArg = a => {
  switch (a?.type) {
    case 'integer': { const n = Number(a.value); return Number.isSafeInteger(n) ? n : BigInt(a.value); }
    case 'float': return Number(a.value);
    case 'text': return a.value;
    case 'blob': return Buffer.from(a.base64 || '', 'base64');
    default: return null;
  }
};
const toVal = v => {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (v instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(v).toString('base64') };
  return { type: 'text', value: String(v) };
};

export const openDb = file => new DatabaseSync(file);

export async function startTursoMock(file, token) {
  const db = openDb(file);
  const exec = stmt => {
    // node:sqlite lie mal les paramètres numérotés (?1, ?2 répété) : réécrits en « ? » avec la liste dépliée
    const given = (stmt.args || []).map(toArg), args = [];
    let numbered = false;
    const text = stmt.sql.replace(/\?(\d+)/g, (_, n) => { numbered = true; args.push(given[Number(n) - 1]); return '?'; });
    if (!numbered) args.push(...given);
    const st = db.prepare(text);
    const cols = st.columns().map(c => c.name);
    let rows = [];
    if (cols.length) { st.setReturnArrays?.(true); rows = st.all(...args); } else st.run(...args);
    const { c, l } = db.prepare('SELECT changes() AS c, last_insert_rowid() AS l').get();
    return {
      cols: cols.map(name => ({ name, decltype: null })),
      rows: rows.map(r => (Array.isArray(r) ? r : cols.map(n => r[n])).map(toVal)),
      affected_row_count: Number(c), last_insert_rowid: String(l), rows_read: 0, rows_written: 0,
    };
  };
  const cond = (c, ok) => !c || (c.type === 'ok' ? ok[c.step] === true : c.type === 'error' ? ok[c.step] === false
    : c.type === 'not' ? !cond(c.cond, ok) : c.type === 'and' ? c.conds.every(x => cond(x, ok)) : c.type === 'or' ? c.conds.some(x => cond(x, ok)) : false);
  let requests = 0; // requêtes HTTP reçues (budget de sous-requêtes)
  const server = http.createServer((req, res) => {
    requests++;
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401); return res.end('unauthorized'); }
      if (req.method !== 'POST' || req.url !== '/v2/pipeline') { res.writeHead(404); return res.end(); }
      const results = JSON.parse(body).requests.map(r => {
        try {
          if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
          if (r.type === 'execute') return { type: 'ok', response: { type: 'execute', result: exec(r.stmt) } };
          if (r.type === 'batch') {
            const ok = [], step_results = [], step_errors = [];
            for (const s of r.batch.steps) {
              if (!cond(s.condition, ok)) { ok.push(undefined); step_results.push(null); step_errors.push(null); continue; }
              try { step_results.push(exec(s.stmt)); step_errors.push(null); ok.push(true); } catch (e) { step_results.push(null); step_errors.push({ message: e.message }); ok.push(false); }
            }
            return { type: 'ok', response: { type: 'batch', result: { step_results, step_errors } } };
          }
          return { type: 'error', error: { message: 'requête inconnue' } };
        } catch (e) { return { type: 'error', error: { message: e.message } }; }
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ baton: null, base_url: null, results }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, requests: () => requests, close: () => { server.close(); db.close(); } };
}
