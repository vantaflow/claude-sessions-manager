// Effacement de la mémoire d'un compte par le Worker (S-06, src/memory-purge.js), hors wrangler : base = schema.sql dans
// SQLite en mémoire, vrai service mémoire (memory-server/) dans le processus, dossier temporaire. Demande inscrite avant
// l'appel au service, reprise tant que le service n'a pas confirmé, suppression d'espace jamais bloquée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { accountMemory, memoryRoutes, memoryAccount, memoryTokenRoutes } from '../src/memory-routes.js';
import { dropMemoryStmts, dropSpaceRows, pendingPurge, runPurge, retryPurges, purgeRates, memoryLeft } from '../src/memory-purge.js';
import { addCode, addClient } from '../src/oauth-store.js';

const { createApp } = createRequire(import.meta.url)('../../memory-server/lib/app.js');
const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const A = 'a'.repeat(64), B = 'b'.repeat(64), SECRET = 'secret-factice-des-tests-purge-0123456789';
const BASE = ['csm_sessions', 'csm_auth', 'csm_spaces'];

function d1(db, hook = {}) {
  const stmt = (raw, given = []) => {
    const order = [], text = raw.replace(/\?(\d+)/g, (_, n) => { order.push(Number(n) - 1); return '?'; });
    const args = order.length ? order.map(i => given[i]) : given;
    const exec = () => { const st = db.prepare(text), rows = st.columns().length ? st.all(...args) : (st.run(...args), []); return { results: rows.map(r => ({ ...r })), meta: { changes: Number(db.prepare('SELECT changes() AS n').get().n) } }; };
    const seen = async () => { await hook.before?.(raw); return exec(); };
    return { raw, bind: (...a) => stmt(raw, a), first: async () => (await seen()).results[0] ?? null, all: seen, run: seen, exec };
  };
  return { prepare: q => stmt(q), batch: async list => { await hook.batch?.(list.map(x => x.raw)); db.exec('BEGIN'); try { const out = list.map(x => x.exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
// service arrêtable et relançable sur le même dossier et le même port
async function service() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-purge-')), logs = [], calls = [];
  const s = { data, logs, calls, port: 0, fail: 0 };
  s.up = async () => {
    s.app = createApp({ data, secret: SECRET, fake: true, log: l => logs.push(l) });
    s.srv = http.createServer(async (req, res) => { calls.push(`${req.method} ${req.url}`); await s.hold?.(req); if (s.fail) { res.writeHead(s.fail); return res.end('{}'); } return s.app.handle(req, res); });
    await new Promise(r => s.srv.listen(s.port, '127.0.0.1', r)); s.port = s.srv.address().port;
  };
  s.down = async () => { s.app.close(); s.srv.closeAllConnections(); await new Promise(r => s.srv.close(r)); };
  s.has = space => fs.existsSync(path.join(data, space));
  await s.up();
  return s;
}
const scene = (name, fn) => test(name, { timeout: 60e3 }, async t => {
  const db = new DatabaseSync(':memory:'), hook = {}, svc = await service();
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  for (const s of [A, B]) db.prepare('INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, ?)').run(s, 'x');
  const env = { DB: d1(db, hook), MEMORY_URL: `http://127.0.0.1:${svc.port}`, MEMORY_SECRET: SECRET };
  const n = (table, space, where = '1') => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE space = ? AND ${where}`).get(space).n;
  try { await fn({ db, env, hook, svc, n, t }); } finally { await svc.down().catch(() => { }); fs.rmSync(svc.data, { recursive: true, force: true }); }
});
const post = async (env, space, p, body) => {
  const url = new URL('https://sync.test/account/memory' + p);
  const r = await accountMemory(new Request(url, { method: 'POST', body: JSON.stringify(body) }), env, space, undefined, url);
  return { status: r.status, body: await r.json() };
};
const set = (env, space, on) => post(env, space, '', { on });
const card = (id, title = 'Certificat') => JSON.stringify({ v: 1, id, updated: Date.UTC(2026, 0, 10), summary: { title, request: '', state: '', next: '' }, obs: [] });
const mem = async (env, space, method, p, body) => {
  const url = new URL('https://sync.test/memory' + p);
  const r = await memoryRoutes(new Request(url, { method, body, ...(body && typeof body !== 'string' ? { duplex: 'half' } : {}) }), env, url, space);
  return { status: r.status, body: await r.json() };
};
const put = (env, space, id) => mem(env, space, 'PUT', '/items/' + id, card(id));
const fill = async (env, ...spaces) => { for (const s of spaces) { assert.equal((await set(env, s, true)).status, 200); assert.equal((await put(env, s, 'fiche-0001')).status, 200); assert.equal((await post(env, s, '/tokens', { label: 'x' })).status, 200); } };
const TABLES = ['csm_memory_opt', 'csm_memory_tokens', 'csm_oauth_grants', 'csm_oauth_codes', 'csm_memory_rate', 'csm_memory_purge'];

// ---------------------------------------------------------------- désactiver
scene('désactiver : option off et demande inscrite avant l’appel au service, fiches et jetons effacés, autre compte intact', async ({ db, env, svc, n }) => {
  await fill(env, A, B);
  let during = null;
  svc.hold = req => { if (req.method === 'DELETE') during = { on: db.prepare('SELECT enabled FROM csm_memory_opt WHERE space = ?').get(A).enabled, asked: n('csm_memory_purge', A), tokens: n('csm_memory_tokens', A) }; };
  assert.deepEqual(await set(env, A, false), { status: 200, body: { on: false, since: null, changed: true, purged: true } });
  assert.deepEqual(during, { on: 0, asked: 1, tokens: 0 });
  assert.equal(svc.has(A), false); assert.equal(n('csm_memory_purge', A), 0);
  assert.equal(svc.has(B), true); assert.deepEqual([n('csm_memory_tokens', B), n('csm_memory_opt', B, 'enabled = 1')], [1, 1]);
  assert.equal((await mem(env, B, 'GET', '/items')).body.length, 1);
  svc.hold = null;
  assert.equal((await put(env, A, 'fiche-0002')).status, 409);
  assert.equal((await mem(env, A, 'POST', '/search', '{"q":"x"}')).status, 409);
  assert.equal(svc.has(A), false);
});

scene('désactiver, service arrêté : purged false, reprise plus tard ; même demandé deux fois', async ({ env, svc, n }) => {
  await fill(env, A);
  await svc.down();
  assert.deepEqual((await set(env, A, false)).body, { on: false, since: null, changed: true, purged: false });
  assert.deepEqual([n('csm_memory_purge', A), n('csm_memory_tokens', A), svc.has(A)], [1, 0, true]);
  assert.deepEqual((await set(env, A, false)).body, { on: false, since: null, changed: false, purged: false });
  await retryPurges(env);
  assert.equal(n('csm_memory_purge', A), 1, 'toujours en attente');
  await svc.up();
  await retryPurges(env);
  assert.deepEqual([n('csm_memory_purge', A), svc.has(A)], [0, false]);
  assert.deepEqual((await set(env, A, false)).body, { on: false, since: null, changed: false }, 'plus rien à effacer');
});

scene('désactiver, service en erreur (500, 404 d’un ancien service) : demande gardée ; redemander off la termine', async ({ env, svc, n }) => {
  await fill(env, A);
  svc.fail = 500; assert.equal((await set(env, A, false)).body.purged, false);
  svc.fail = 404; assert.equal((await set(env, A, false)).body.purged, false);
  assert.equal(n('csm_memory_purge', A), 1);
  svc.fail = 0; assert.deepEqual((await set(env, A, false)).body, { on: false, since: null, changed: false, purged: true });
  assert.equal(svc.has(A), false);
});

// revue sécurité de S-06, SEC-6 : une réponse 200 venue d'un autre programme (service arrêté, port repris) n'est pas une preuve
scene('confirmation d’effacement signée par le service : absente, fausse, d’un autre compte ou d’une autre demande → demande gardée', async ({ env, svc, n, t }) => {
  await fill(env, A, B); svc.fail = 200;
  assert.equal((await set(env, A, false)).body.purged, false, 'réponse sans preuve');
  const sign = createRequire(import.meta.url)('../../memory-server/lib/sign.js'), real = globalThis.fetch;
  let proof = null;
  t.mock.method(globalThis, 'fetch', async (u, o) => (o?.method === 'DELETE' ? new Response('{"ok":true}', { headers: { 'x-memory-confirm': proof(o.headers) } }) : real(u, o)));
  for (const [why, f] of [['fausse', () => '0'.repeat(64)], ['mal formée', () => 'zz'], ['autre compte', h => sign.confirm(SECRET, { space: B, ts: h['x-memory-ts'] })], ['autre demande', h => sign.confirm(SECRET, { space: A, ts: Number(h['x-memory-ts']) - 1 })], ['autre secret', h => sign.confirm('x'.repeat(40), { space: A, ts: h['x-memory-ts'] })]]) {
    proof = f; assert.equal(await runPurge(env, A), false, why); assert.equal(n('csm_memory_purge', A), 1, why);
  }
  proof = h => sign.confirm(SECRET, { space: A, ts: h['x-memory-ts'] });
  assert.equal(await runPurge(env, A), false, 'documents du Hub pas confirmés'); assert.equal(n('csm_memory_purge', A), 1);
  proof = h => sign.confirm(SECRET, { space: h['x-memory-space'], ts: h['x-memory-ts'] });
  assert.equal(await runPurge(env, A), true);
});

// ---------------------------------------------------------------- fonction coupée sur le serveur (SEC-3)
scene('fonction coupée (MEMORY_URL retirée) : désactiver et supprimer restent possibles, demandes inscrites puis menées à bout au retour de la fonction', async ({ env, svc, n, db }) => {
  await fill(env, A, B);
  const off = { DB: env.DB }, url = new URL('https://sync.test/account');
  assert.equal(await memoryLeft(off, A), true); assert.equal(await memoryLeft(off, 'c'.repeat(64)), false);
  const card1 = await memoryAccount(off, url, A);
  assert.deepEqual([card1.on, card1.suspended, card1.items], [true, true, null]);
  assert.deepEqual((await set(off, A, false)).body, { on: false, since: null, changed: true, purged: false });
  assert.deepEqual([n('csm_memory_opt', A, 'enabled = 1'), n('csm_memory_tokens', A), n('csm_memory_purge', A)], [0, 0, 1]);
  assert.equal((await set(off, A, true)).status, 404, 'activer : pas sans la fonction');
  assert.equal((await post(off, B, '/tokens', { label: 'x' })).status, 404);
  assert.deepEqual([(await memoryAccount(off, url, A)).purging, (await memoryAccount(off, url, A)).suspended], [true, true]);
  await dropSpaceRows(off, B, BASE); assert.equal(n('csm_memory_purge', B), 1);
  await retryPurges(off); assert.deepEqual([svc.has(A), svc.has(B)], [true, true]);
  await retryPurges(env); assert.deepEqual([svc.has(A), svc.has(B), n('csm_memory_purge', A), n('csm_memory_purge', B)], [false, false, 0, 0]);
  assert.equal(await memoryAccount(off, url, A), undefined, 'plus rien : pas de carte');
  db.exec('DROP TABLE csm_memory_opt'); assert.equal(await memoryLeft(off, A), false, 'serveur sans les tables');
});

scene('espace supprimé, ou supprimé puis recréé, par un ancien Worker qui ignore la mémoire : repéré et effacé ; les autres intacts', async ({ db, env, svc, n }) => {
  const C = 'c'.repeat(64), key = 'cle-de-test-du-serveur-0123', K = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map(x => x.toString(16).padStart(2, '0')).join('');
  db.prepare("INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, 'x')").run(C); db.prepare('INSERT INTO csm_auth (auth, space) VALUES (?, ?)').run('e'.repeat(64), 'd'.repeat(64));
  const e = { ...env, SYNC_KEYS: key };
  await fill(e, A, B, C, K, 'd'.repeat(64));
  db.prepare('DELETE FROM csm_spaces WHERE space = ?').run(A);
  db.prepare('UPDATE csm_spaces SET createdAt = ? WHERE space = ?').run(Date.now() + 1000, C); // recréé avec la même clé
  await retryPurges(e);
  for (const s of [A, C]) assert.deepEqual([svc.has(s), n('csm_memory_opt', s), n('csm_memory_tokens', s), n('csm_memory_purge', s)], [false, 0, 0, 0]);
  for (const s of [B, K, 'd'.repeat(64)]) assert.deepEqual([svc.has(s), n('csm_memory_opt', s, 'enabled = 1'), n('csm_memory_tokens', s)], [true, 1, 1]);
});

// ---------------------------------------------------------------- réactiver
scene('réactiver : refusé tant que l’effacement précédent n’est pas terminé, puis repart sans aucune fiche', async ({ env, svc, n }) => {
  await fill(env, A);
  svc.fail = 500; await set(env, A, false);
  const r = await set(env, A, true);
  assert.equal(r.status, 503); assert.match(r.body.error, /effacement précédent/);
  assert.equal(n('csm_memory_opt', A, 'enabled = 1'), 0);
  svc.fail = 0;
  assert.equal((await set(env, A, true)).body.on, true, 'effacement terminé d’abord');
  assert.deepEqual((await mem(env, A, 'GET', '/items')).body, []);
  await new Promise(r2 => setTimeout(r2, 5));
  assert.equal((await put(env, A, 'fiche-0002')).status, 200);
});

scene('activation en vol pendant la suppression de l’espace : refusée ; clé de SYNC_KEYS acceptée sans ligne d’espace', async ({ db, env, hook, n }) => {
  hook.before = async raw => { if (/INSERT INTO csm_memory_opt/.test(raw)) { hook.before = null; await dropSpaceRows(env, A, BASE); } };
  const r = await set(env, A, true);
  assert.equal(r.status, 409);
  assert.equal(n('csm_memory_opt', A), 0);
  const key = 'cle-de-test-du-serveur-0123', h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map(x => x.toString(16).padStart(2, '0')).join('');
  assert.equal((await set(env, h, true)).status, 409, 'espace inconnu');
  assert.equal((await set({ ...env, SYNC_KEYS: ' autre-cle-de-test-xx , ' + key }, h, true)).status, 200);
  db.prepare('INSERT INTO csm_auth (auth, space) VALUES (?, ?)').run('c'.repeat(64), 'd'.repeat(64));
  assert.equal((await set(env, 'd'.repeat(64), true)).status, 200, 'espace d’avant la 3.8, rattaché');
});

// ---------------------------------------------------------------- envoi en vol
scene('envoi dont l’option est coupée pendant la lecture du corps : 409, rien relayé, dossier jamais recréé', async ({ env, svc }) => {
  await fill(env, A);
  let push; const body = new ReadableStream({ start(c) { push = c; } });
  const p = mem(env, A, 'PUT', '/items/fiche-0002', body);
  await new Promise(r => setTimeout(r, 30));
  await set(env, A, false); svc.calls.length = 0;
  push.enqueue(new TextEncoder().encode(card('fiche-0002'))); push.close();
  assert.equal((await p).status, 409);
  assert.deepEqual(svc.calls, []); assert.equal(svc.has(A), false);
});

scene('envoi déjà signé, arrivé au service après l’effacement : refusé, dossier jamais recréé', async ({ env, svc }) => {
  await fill(env, A);
  let go; const gate = new Promise(r => { go = r; });
  svc.hold = req => (req.method === 'PUT' ? gate : null);
  const p = put(env, A, 'fiche-0002');
  while (!svc.calls.includes('PUT /items/fiche-0002')) await new Promise(r => setTimeout(r, 5));
  assert.equal((await set(env, A, false)).body.purged, true);
  go();
  assert.equal((await p).status, 409);
  assert.equal(svc.has(A), false);
});

// ---------------------------------------------------------------- suppression d'un espace
scene('suppression d’un espace : option, compteurs, jetons, connexions et fiches effacés dans le même lot ; autre compte intact ; même clé : off et vide', async ({ db, env, svc, hook, n }) => {
  await fill(env, A, B);
  let lots = 0; hook.batch = list => { if (list.some(q => /csm_spaces/.test(q))) { lots++; assert.ok(list.some(q => /DELETE FROM csm_memory_opt/.test(q))); } };
  await dropSpaceRows(env, A, BASE);
  assert.equal(lots, 1);
  for (const t of [...TABLES, 'csm_spaces']) assert.equal(n(t, A), 0, t);
  assert.equal(svc.has(A), false);
  assert.deepEqual([svc.has(B), n('csm_memory_opt', B, 'enabled = 1'), n('csm_memory_tokens', B), n('csm_spaces', B)], [true, 1, 1, 1]);
  db.prepare("INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, 'x')").run(A);
  assert.equal((await put(env, A, 'fiche-0002')).status, 409, 'option off');
  assert.equal((await set(env, A, true)).status, 200);
  assert.deepEqual((await mem(env, A, 'GET', '/items')).body, []);
});

scene('suppression : jamais bloquée par le service (arrêté, muet, en erreur) ; effacement repris ensuite, même clé pas réactivable avant', async ({ db, env, svc, n }) => {
  await fill(env, A); await svc.down();
  await dropSpaceRows(env, A, BASE);
  assert.deepEqual([n('csm_spaces', A), n('csm_memory_opt', A), n('csm_memory_purge', A)], [0, 0, 1]);
  db.prepare("INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, 'x')").run(A);
  assert.equal((await set(env, A, true)).status, 503, 'anciennes fiches encore là');
  await svc.up(); await retryPurges(env);
  assert.deepEqual([n('csm_memory_purge', A), svc.has(A)], [0, false]);
});

scene('suppression sans la fonction, ou compte jamais activé : aucune demande inscrite, service pas joint', async ({ env, svc, n }) => {
  await dropSpaceRows(env, A, BASE);
  assert.deepEqual([n('csm_memory_purge', A), n('csm_spaces', A), svc.calls.length], [0, 0, 0]);
  await dropSpaceRows({ DB: env.DB }, B, BASE);
  assert.equal(n('csm_spaces', B), 0);
});

scene('suppression sur un serveur sans les tables de la mémoire (toutes, ou la dernière seulement) : réussie, ce qui existe est effacé', async ({ db, env, svc, n }) => {
  await fill(env, A, B);
  db.exec('DROP TABLE csm_memory_purge');
  await dropSpaceRows(env, A, BASE);
  for (const t of [...TABLES.slice(0, -1), 'csm_spaces']) assert.equal(n(t, A), 0, t);
  assert.equal(svc.has(A), false, 'fiches effacées quand même');
  assert.equal(svc.has(B), true);
  for (const t of [...TABLES.slice(0, -1), 'csm_oauth_clients']) db.exec('DROP TABLE ' + t);
  await dropSpaceRows({ DB: env.DB }, B, BASE);
  assert.equal(n('csm_spaces', B), 0);
  // autre erreur : jamais avalée
  db.exec('DROP TABLE csm_sessions');
  await assert.rejects(() => dropSpaceRows(env, A, BASE), /csm_sessions/);
});

scene('créations de jeton et de code en vol pendant la suppression : rien ne reste après', async ({ env, hook, n }) => {
  await fill(env, A);
  await addClient(env, { id: 'cli', name: 'x', uris: ['https://e.test/'] }, Date.now());
  const at = async (re, fn) => { hook.before = async raw => { if (re.test(raw)) { hook.before = null; await dropSpaceRows(env, A, BASE); } }; hook.batch = async l => { if (l.some(q => re.test(q)) && hook.before) { hook.before = null; hook.batch = null; await dropSpaceRows(env, A, BASE); } }; return fn(); };
  assert.equal((await at(/INSERT INTO csm_memory_tokens/, () => post(env, A, '/tokens', { label: 'tard' }))).status, 409);
  assert.equal(n('csm_memory_tokens', A), 0);
  await env.DB.prepare("INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, 'x')").bind(A).run();
  assert.equal((await set(env, A, true)).status, 200);
  assert.equal(await at(/INSERT INTO csm_oauth_codes/, () => addCode(env, { h: 'h', grantId: 'g', client: 'cli', space: A, label: 'x', uri: 'https://e.test/', challenge: 'c', resource: 'r', scope: 's' }, Date.now())), false);
  assert.equal(n('csm_oauth_codes', A), 0);
});

// ---------------------------------------------------------------- demandes et reprise
scene('demande renouvelée pendant l’appel : gardée, jamais confondue avec la précédente', async ({ env, svc, n }) => {
  await fill(env, A);
  svc.fail = 500; await set(env, A, false); svc.fail = 0;
  const first = await pendingPurge(env, A);
  svc.hold = async req => { if (req.method === 'DELETE') { svc.hold = null; await env.DB.batch(dropMemoryStmts(env, A, first)); } };
  assert.equal(await runPurge(env, A), false, 'nouvelle demande encore à faire');
  assert.ok(await pendingPurge(env, A) > first, 'identifiant toujours plus grand, même au même instant');
  assert.equal(await runPurge(env, A), true); assert.equal(n('csm_memory_purge', A), 0);
  assert.equal(await runPurge(env, A), true, 'rien en attente');
});

scene('reprise : 20 comptes au plus par passage, un compte en échec ne bloque pas les autres, rien sans la fonction', async ({ db, env, svc }) => {
  const hex = i => i.toString(16).padStart(64, '0');
  for (let i = 1; i <= 25; i++) db.prepare('INSERT INTO csm_memory_purge (space, at) VALUES (?, ?)').run(hex(i), i);
  const left = () => db.prepare('SELECT COUNT(*) AS n FROM csm_memory_purge').get().n;
  await retryPurges({ DB: env.DB }); assert.equal(left(), 25);
  await retryPurges(env); assert.equal(left(), 5);
  assert.equal(svc.calls.length, 40, 'mémoire et documents de chaque compte');
  const rm = svc.app.spaces.purge;
  svc.app.spaces.purge = (s, ts) => (s === hex(99) ? Promise.reject(new Error('disque')) : rm(s, ts));
  db.prepare('INSERT INTO csm_memory_purge (space, at) VALUES (?, 1)').run(hex(99));
  await retryPurges(env); assert.deepEqual(db.prepare('SELECT space FROM csm_memory_purge').all().map(x => x.space), [hex(99)]);
});

scene('compteurs périmés retirés la nuit ; ceux de la fenêtre en cours et ceux de /oauth intacts', async ({ db, env }) => {
  const min = Math.floor(Date.now() / 60e3), hour = Math.floor(Date.now() / 3600e3), add = db.prepare('INSERT INTO csm_memory_rate (space, kind, win, n) VALUES (?, ?, ?, 1)');
  const keep = [[A, 'read', min + 1], [A, 'jeton:0123456789abcdef', min + 1], [A, 'creations', hour + 1], [A, 'oauth', hour + 1], ['oauth|tous', 'register', hour - 1], ['oauth|x', 'token', 1]];
  for (const x of keep) add.run(...x);
  for (const x of [[B, 'read', min - 1], [B, 'write', min - 1], [B, 'tokens', min - 1], [B, 'usage', 1], [B, 'jeton:abc', min - 1], [B, 'creations', hour - 1], [B, 'oauth', hour - 1]]) add.run(...x);
  await purgeRates(env);
  assert.deepEqual(db.prepare('SELECT space, kind, win FROM csm_memory_rate').all().map(x => [x.space, x.kind, x.win].join()).sort(), keep.map(x => x.join()).sort());
});

// ---------------------------------------------------------------- carte de Mon compte
scene('Mon compte : « purging » tant qu’un effacement attend, « busy » au-delà de 10 affichages par minute', async ({ env, svc }) => {
  await fill(env, A);
  const url = new URL('https://sync.test/account'), now = await memoryAccount(env, url, A);
  assert.ok(!('busy' in now) && !('purging' in now));
  if (Date.now() % 60e3 > 55e3) await new Promise(r => setTimeout(r, 60e3 - (Date.now() % 60e3) + 50));
  for (let i = 0; i < 10; i++) await memoryAccount(env, url, A);
  const v = await memoryAccount(env, url, A);
  assert.deepEqual([v.busy, v.items], [true, null]);
  svc.fail = 500; await set(env, A, false);
  const w = await memoryAccount(env, url, A);
  assert.deepEqual([w.on, w.purging], [false, true]);
});

scene('jeton utilisé pendant l’effacement : 401 dès l’option coupée', async ({ env, svc }) => {
  await fill(env, A);
  const t = (await post(env, A, '/tokens', { label: 'y' })).body.token, url = new URL('https://sync.test/memory/items/fiche-0001');
  const use = () => memoryTokenRoutes(new Request(url, { headers: { authorization: 'Bearer ' + t } }), env, url, undefined);
  assert.equal((await use()).status, 200);
  let status = 0; svc.hold = async req => { if (req.method === 'DELETE') status = (await use()).status; };
  await set(env, A, false);
  assert.equal(status, 401);
});
