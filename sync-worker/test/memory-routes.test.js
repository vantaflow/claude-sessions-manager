// Routes /memory du Worker hors wrangler (revue sécurité de S-02, rapports/securite-S-02.md) : memoryRoutes appelé
// directement, base = schema.sql dans SQLite en mémoire (même SQL que D1 et Turso), service mémoire = petits serveurs
// HTTP locaux. Vérifie : débit par espace (429 + retry-after), corps lu en flux et abandonné au-delà de la borne (413),
// redirection du service jamais suivie (503).
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dropMemoryStmts } from '../src/memory-purge.js';
import { notesRoutes, memoryRoutes, memoryTokenRoutes, memoryToken, tokenInUrl, accountMemory, memoryAccount, MEMORY_RATE } from '../src/memory-routes.js';

const { confirm } = createRequire(import.meta.url)('../../memory-server/lib/sign.js'); // preuve d'effacement, comme le vrai service
const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const A = 'a'.repeat(64), B = 'b'.repeat(64);

// base au format D1 (prepare().bind().first()/run()/all()) sur node:sqlite ; paramètres numérotés « ?N » de D1
// réécrits en « ? » positionnels (node:sqlite ne lie pas ?N par position)
function d1(db) {
  const stmt = (raw, given = []) => {
    const order = [];
    const sql = raw.replace(/\?(\d+)/g, (_, n) => { order.push(Number(n) - 1); return '?'; });
    const args = order.length ? order.map(i => given[i]) : given;
    return {
      bind: (...a) => stmt(raw, a),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes } }; },
    };
  };
  // batch : une transaction, comme D1
  return { prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { const out = []; for (const x of list) out.push(await x.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

// service factice : compte les appels, répond 200 [] ; redirect : 302 vers le second serveur
let svc, other, hits = 0, otherHits = 0, mode = 'ok';
const seen = []; // appels reçus par le service factice (méthode, chemin, espace, en-têtes, corps)
const listen = h => new Promise(r => { const s = http.createServer(h); s.listen(0, '127.0.0.1', () => r(s)); });
const base = s => `http://127.0.0.1:${s.address().port}`;
before(async () => {
  other = await listen((req, res) => { otherHits++; req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end('[{"id":"fuite"}]'); });
  svc = await listen((req, res) => {
    hits++;
    let raw = ''; req.on('data', d => { raw += d; }); req.on('end', () => seen.push({ m: req.method, p: req.url, space: req.headers['x-memory-space'], headers: req.headers, body: raw }));
    if (mode === 'down') { res.writeHead(500); return res.end('panne interne'); }
    if (mode === 'busy') { res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '5' }); return res.end('{"error":"service occupé"}'); }
    if (mode === 'redirect') { res.writeHead(302, { location: base(other) + '/items' }); return res.end(); }
    const send = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.method === 'DELETE') { res.writeHead(200, { 'x-memory-confirm': confirm('s'.repeat(40), { space: req.headers['x-memory-space'], ts: req.headers['x-memory-ts'] }) }); return res.end('{"ok":true}'); }
    if (req.url === '/usage') return send(200, { items: 3, bytes: 4096 });
    // fiche-0001 n'existe que dans l'espace A
    const one = /^\/(items|timeline)\/(.+)$/.exec(req.url);
    if (one && req.method === 'GET') return req.headers['x-memory-space'] === A && one[2].startsWith('fiche-0001') ? send(200, { text: `${one[1]} de ${one[2]}` }) : send(404, { error: 'introuvable' });
    if (req.url === '/search' && mode === 'hits') return send(200, [{ id: 'fiche-0001', kind: 'resume', title: 'Titre trouvé', date: Date.UTC(2026, 0, 10), machine: 'pc', project: 'p' }]);
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.method === 'PUT' ? '{"ok":true,"applied":true}' : '[]');
  });
});
after(() => { svc.close(); other.close(); });

function envOn(...spaces) {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  for (const s of [A, B]) db.prepare("INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, 'x')").run(s);
  for (const s of spaces) db.prepare('INSERT INTO csm_memory_opt (space, enabled, since, at) VALUES (?, 1, 1, 1)').run(s);
  return { db, env: { DB: d1(db), MEMORY_URL: base(svc), MEMORY_SECRET: 's'.repeat(40) } };
}
const call = (env, space, method, p, body, headers = {}) => {
  const url = new URL('https://sync.test' + p);
  const init = { method, headers: { 'content-type': 'application/json', ...headers } };
  if (body !== undefined) Object.assign(init, { body, duplex: 'half' });
  return memoryRoutes(new Request(url, init), env, url, space);
};
const card = id => JSON.stringify({ v: 1, id, updated: 1, summary: { title: 't' }, obs: [] });

// débit compté par minute d'horloge : heure figée, sinon un test lancé au changement de minute verrait le compteur repartir
const steady = t => { mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 23, 12, 0, 30) }); t.after(() => mock.timers.reset()); };

test('débit par espace : 60 lectures par minute puis 429 avec retry-after ; écritures comptées à part (120) ; autre espace libre', async t => {
  steady(t);
  const { env } = envOn(A, B);
  assert.equal(MEMORY_RATE.read, 60); assert.equal(MEMORY_RATE.write, 120); assert.equal(MEMORY_RATE.windowMs, 60e3);
  const reads = [['GET', '/memory/items'], ['POST', '/memory/search', '{"q":"x"}'], ['GET', '/memory/items/fiche-0001'], ['GET', '/memory/timeline/fiche-0001']];
  for (let i = 0; i < 60; i++) {
    const [m, p, b] = reads[i % reads.length];
    assert.equal((await call(env, A, m, p, b)).status, 200, `lecture ${i + 1}`);
  }
  hits = 0;
  for (const [m, p, b] of reads) {
    const r = await call(env, A, m, p, b);
    assert.equal(r.status, 429, `${m} ${p}`);
    const ra = Number(r.headers.get('retry-after'));
    assert.ok(ra >= 1 && ra <= 60, `retry-after ${ra}`);
  }
  assert.equal(hits, 0, 'rien relayé au-delà du débit');
  assert.equal((await call(env, A, 'GET', '/memory/status')).status, 200, 'status jamais limité');
  assert.equal((await call(env, B, 'GET', '/memory/items')).status, 200, 'autre espace : libre');
  for (let i = 0; i < 120; i++) assert.equal((await call(env, A, 'PUT', '/memory/items/fiche-0001', card('fiche-0001'))).status, 200, `écriture ${i + 1}`);
  const w = await call(env, A, 'PUT', '/memory/items/fiche-0001', card('fiche-0001'));
  assert.equal(w.status, 429);
  assert.ok(Number(w.headers.get('retry-after')) >= 1);
});

test('débit : fenêtre suivante, compteur remis à un', async t => {
  steady(t);
  const { env, db } = envOn(A);
  for (let i = 0; i < 61; i++) await call(env, A, 'GET', '/memory/items');
  assert.equal((await call(env, A, 'GET', '/memory/items')).status, 429);
  db.prepare('UPDATE csm_memory_rate SET win = win - 1').run(); // fenêtre passée
  assert.equal((await call(env, A, 'GET', '/memory/items')).status, 200);
  assert.equal(db.prepare("SELECT n FROM csm_memory_rate WHERE space = ? AND kind = 'read'").get(A).n, 1);
});

// corps sans content-length, produit à la demande : octets réellement tirés du flux
function lazyBody(total, chunk = 64 * 1024) {
  const st = { pulled: 0 };
  st.stream = new ReadableStream({
    pull(c) { if (st.pulled >= total) return c.close(); st.pulled += chunk; c.enqueue(new Uint8Array(chunk).fill(120)); },
  }, { highWaterMark: 0 });
  return st;
}

// au-delà de la borne, plus rien n'est gardé ; le reste est lu et jeté 8 Mo (ou 1 s) au plus, puis la lecture s'arrête
const DRAIN = 8 * 1024 * 1024;
test('corps lu en flux : PUT au-delà de 2 Mo et recherche au-delà de 16 Ko arrêtés peu après la borne (413)', async () => {
  const { env } = envOn(A);
  hits = 0;
  const big = lazyBody(256 * 1024 * 1024);
  const t0 = Date.now();
  assert.equal((await call(env, A, 'PUT', '/memory/items/fiche-0001', big.stream)).status, 413);
  assert.ok(big.pulled <= 2 * 1024 * 1024 + DRAIN + 2 * 64 * 1024, `PUT : ${big.pulled} octets lus sur 256 Mo`);
  assert.ok(Date.now() - t0 < 1500, 'PUT : réponse en moins de 1,5 s');
  const q = lazyBody(256 * 1024 * 1024, 4096);
  assert.equal((await call(env, A, 'POST', '/memory/search', q.stream)).status, 413);
  assert.ok(q.pulled <= 16 * 1024 + DRAIN + 2 * 4096, `recherche : ${q.pulled} octets lus sur 256 Mo`);
  // envoi qui ne finit jamais (aucun morceau après la borne) : réponse au bout d'une seconde au plus
  let gave = 0;
  const stuck = new ReadableStream({ pull(c) { if (gave < 3 * 1024 * 1024) { gave += 1024 * 1024; c.enqueue(new Uint8Array(1024 * 1024)); } else return new Promise(() => { }); } }, { highWaterMark: 0 });
  const t1 = Date.now();
  assert.equal((await call(env, A, 'PUT', '/memory/items/fiche-0001', stuck)).status, 413);
  assert.ok(Date.now() - t1 < 1500, 'envoi bloqué : réponse en moins de 1,5 s');
  assert.equal(hits, 0, 'rien relayé');
  // annoncé trop gros : refusé sans lecture
  const ann = lazyBody(1024);
  assert.equal((await call(env, A, 'PUT', '/memory/items/fiche-0001', ann.stream, { 'content-length': String(3 * 1024 * 1024) })).status, 413);
  // sous la borne : relayé
  assert.equal((await call(env, A, 'PUT', '/memory/items/fiche-0001', card('fiche-0001'))).status, 200);
  assert.equal(hits, 1);
});

test('service qui redirige (3xx) : 503 sans détail, redirection jamais suivie', async () => {
  const { env } = envOn(A);
  mode = 'redirect'; otherHits = 0;
  try {
    for (const [m, p, b] of [['GET', '/memory/items'], ['POST', '/memory/search', '{"q":"x"}'], ['PUT', '/memory/items/fiche-0001', card('fiche-0001')], ['GET', '/memory/status']]) {
      const r = await call(env, A, m, p, b);
      assert.equal(r.status, 503, `${m} ${p}`);
      assert.deepEqual(await r.json(), { error: 'service mémoire indisponible' });
      assert.equal(r.headers.get('location'), null);
    }
    assert.equal(otherHits, 0, 'cible de la redirection jamais jointe');
  } finally { mode = 'ok'; }
});

test('service occupé (503 avec retry-after) : rendu avec son délai ; panne sans délai : 503 simple, comme avant (SEC-7)', async () => {
  const { env } = envOn(A);
  try {
    mode = 'busy'; let r = await call(env, A, 'PUT', '/memory/items/fiche-0001', card('fiche-0001'));
    assert.deepEqual([r.status, r.headers.get('retry-after'), (await r.json()).error], [503, '5', 'service occupé']);
    assert.equal((await memoryAccount(env, new URL('https://sync.test/account'), A)).items, null, 'carte : inconnu');
    mode = 'down'; r = await call(env, A, 'PUT', '/memory/items/fiche-0001', card('fiche-0001'));
    assert.deepEqual([r.status, r.headers.get('retry-after')], [503, null]);
  } finally { mode = 'ok'; }
});

// ---------------------------------------------------------------- jetons « lecture mémoire » (S-05)
const sha = v => createHash('sha256').update(v).digest('hex');
const acct = async (env, space, method, p, body) => {
  const url = new URL('https://sync.test' + p);
  const r = await accountMemory(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), env, space, undefined, url);
  return { status: r.status, body: await r.json() };
};
const mint = async (env, space, label = 'Vibe') => (await acct(env, space, 'POST', '/account/memory/tokens', { label })).body;
const use = (env, token, method, p, body, headers = {}) => {
  const url = new URL('https://sync.test' + p);
  return memoryTokenRoutes(new Request(url, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, url, undefined);
};
const audits = db => db.prepare('SELECT actor, action, space, detail FROM csm_audit ORDER BY id').all().map(x => ({ ...x }));
const tick = () => new Promise(r => setTimeout(r, 20));

test('jeton : 32 octets, valeur rendue une seule fois, empreinte seule en base, journal sans valeur ni nom', async () => {
  const { env, db } = envOn(A);
  const t = await acct(env, A, 'POST', '/account/memory/tokens', { label: '  Vibe\u0000 du \n bureau ' });
  assert.equal(t.status, 200);
  assert.match(t.body.token, /^mem_[0-9a-f]{64}$/);
  assert.equal(t.body.id, sha(t.body.token).slice(0, 16));
  assert.equal(t.body.label, 'Vibe du bureau');
  const rows = db.prepare('SELECT * FROM csm_memory_tokens').all();
  assert.deepEqual(rows.map(r => ({ ...r })), [{ h: sha(t.body.token), space: A, label: 'Vibe du bureau', created: t.body.created, last_used: null, kind: 'jeton', exp: null }]);
  await tick();
  assert.deepEqual(audits(db), [{ actor: 'compte', action: 'jeton mémoire créé', space: A, detail: t.body.id }]);
  for (const tb of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    assert.ok(!JSON.stringify(db.prepare(`SELECT * FROM ${tb.name}`).all()).includes(t.body.token.slice(4)), `valeur absente de ${tb.name}`);
  }
  // relue nulle part : ni l'option, ni la carte de Mon compte (identifiant court, jamais l'empreinte entière)
  const v = JSON.stringify(await memoryAccount(env, new URL('https://sync.test/account'), A)) + JSON.stringify((await acct(env, A, 'GET', '/account/memory')).body);
  assert.ok(!v.includes(t.body.token) && !v.includes(sha(t.body.token)), 'ni valeur ni empreinte');
  const other = await mint(env, A);
  assert.notEqual(other.token, t.body.token);
});

test('jeton : nom invalide 400, nom vide remplacé, 10 au plus même en parallèle, option coupée 409', async () => {
  const { env, db } = envOn(A, B);
  for (const label of [undefined, 3, 'x'.repeat(61)]) assert.equal((await acct(env, A, 'POST', '/account/memory/tokens', { label })).status, 400, String(label).slice(0, 9));
  assert.equal((await mint(env, A, '   ')).label, 'Autre IA');
  for (let i = 0; i < 4; i++) await mint(env, A);
  // compteur horaire des créations remis à zéro : le plafond de 10 jetons tient seul, même en parallèle
  db.prepare("DELETE FROM csm_memory_rate WHERE kind = 'creations'").run();
  const rs = await Promise.all(Array.from({ length: 9 }, (_, i) => acct(env, A, 'POST', '/account/memory/tokens', { label: 'n' + i })));
  assert.equal(rs.filter(r => r.status === 200).length, 5);
  assert.ok(rs.filter(r => r.status !== 200).every(r => r.status === 409 && /10 jetons/.test(r.body.error)));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM csm_memory_tokens WHERE space = ?').get(A).n, 10);
  assert.equal((await acct(env, B, 'POST', '/account/memory/tokens', { label: 'b' })).status, 200, 'autre espace libre');
  const { env: off, db: dbOff } = envOn();
  const r = await acct(off, A, 'POST', '/account/memory/tokens', { label: 'x' });
  assert.equal(r.status, 409); assert.match(r.body.error, /désactivée/);
  assert.equal(dbOff.prepare('SELECT COUNT(*) AS n FROM csm_memory_tokens').get().n, 0);
  for (const p of ['/account/memory/tokens', '/account/memory/revoke']) assert.equal((await acct(env, A, 'GET', p)).status, 405, p);
});

test('jeton : révocation par le titulaire seulement (404 depuis un autre espace), effet immédiat, au journal', async () => {
  const { env, db } = envOn(A, B);
  const t = await mint(env, A);
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 200);
  assert.equal((await acct(env, B, 'POST', '/account/memory/revoke', { id: t.id })).status, 404, 'autre espace');
  for (const id of ['', 'zz', t.id + '0', '%', sha(t.token)]) assert.equal((await acct(env, A, 'POST', '/account/memory/revoke', { id })).status, 400, id);
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 200, 'toujours valable');
  assert.equal((await acct(env, A, 'POST', '/account/memory/revoke', { id: t.id })).status, 200);
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 401, 'refusé aussitôt');
  assert.equal((await acct(env, A, 'POST', '/account/memory/revoke', { id: t.id })).status, 404, 'déjà révoqué');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM csm_memory_rate WHERE kind LIKE 'jeton:%'").get().n, 0, 'compteur du jeton retiré');
  await tick();
  assert.deepEqual(audits(db).map(x => [x.action, x.detail]), [['jeton mémoire créé', t.id], ['jeton mémoire révoqué', t.id]]);
});

for (const how of ['révoqué', 'espace bloqué', 'option coupée']) test(`jeton ${how} pendant que le corps d’une recherche est gardé ouvert : rien n’est rendu`, async () => {
  for (const p of ['/memory/search', '/memory/mcp']) {
    const { env, db } = envOn(A), t = await mint(env, A), url = new URL('https://sync.test' + p), before = hits;
    let feed; const body = new ReadableStream({ start(c) { feed = c; } });
    const answer = memoryTokenRoutes(new Request(url, { method: 'POST', duplex: 'half', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + t.token }, body }), env, url, undefined);
    await new Promise(r => setTimeout(r, 30));
    if (how === 'révoqué') assert.equal((await acct(env, A, 'POST', '/account/memory/revoke', { id: t.id })).status, 200);
    else if (how === 'espace bloqué') db.prepare("INSERT INTO csm_blocked (space, at) VALUES (?, 1)").run(A);
    else db.prepare('UPDATE csm_memory_opt SET enabled = 0').run();
    const q = p === '/memory/mcp' ? { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'chercher', arguments: { q: 'certificat' } } } : { q: 'certificat' };
    feed.enqueue(new TextEncoder().encode(JSON.stringify(q))); feed.close();
    const r = await answer, text = await r.text();
    assert.equal(hits, before, `${p} : service jamais joint (${r.status} ${text.slice(0, 120)})`);
  }
});

test('jeton : option désactivée → tous les jetons du compte révoqués (pas ceux des autres), réactiver n’en rend aucun', async () => {
  const { env, db } = envOn(A, B);
  const a1 = await mint(env, A), a2 = await mint(env, A), b1 = await mint(env, B);
  assert.equal((await acct(env, A, 'POST', '/account/memory', { on: false })).body.on, false);
  for (const t of [a1, a2]) assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 401);
  assert.equal((await use(env, b1.token, 'GET', '/memory/items/fiche-0009')).status, 404, 'jeton de B intact');
  await acct(env, A, 'POST', '/account/memory', { on: true });
  assert.equal((await use(env, a1.token, 'GET', '/memory/items/fiche-0001')).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM csm_memory_tokens WHERE space = ?').get(A).n, 0);
  await tick();
  assert.equal(audits(db).find(x => x.action === 'mémoire IA désactivée').detail, '2 jetons révoqués');
});

test('jeton : lecture seule (recherche, détail, chronologie) ; tout le reste 403, rien relayé', async () => {
  const { env } = envOn(A);
  const t = await mint(env, A);
  assert.equal((await use(env, t.token, 'POST', '/memory/search', { q: 'x' })).status, 200);
  assert.deepEqual(await (await use(env, t.token, 'GET', '/memory/items/fiche-0001:0')).json(), { text: 'items de fiche-0001:0' });
  assert.deepEqual(await (await use(env, t.token, 'GET', '/memory/timeline/fiche-0001')).json(), { text: 'timeline de fiche-0001' });
  hits = 0;
  for (const [m, p, b] of [['PUT', '/memory/items/fiche-0001', { v: 1 }], ['DELETE', '/memory/items/fiche-0001'], ['GET', '/memory/items'], ['GET', '/memory/status'], ['GET', '/memory/search'], ['POST', '/memory/timeline/fiche-0001', {}], ['GET', '/memory/autre'], ['GET', '/memory']]) {
    assert.equal((await use(env, t.token, m, p, b)).status, 403, `${m} ${p}`);
  }
  assert.equal((await use(env, t.token, 'GET', '/memory/items/abc')).status, 400, 'identifiant invalide');
  assert.equal(hits, 0, 'rien relayé');
});

test('jeton : isolé dans son espace (fiche d’un autre espace 404, en-têtes forgés ignorés, aucune machine ni nom écrits)', async () => {
  const { env, db } = envOn(A, B);
  const b = await mint(env, B);
  seen.length = 0;
  const forged = { 'x-memory-space': A, 'x-memory-ts': String(Date.now()), 'x-memory-sig': '0'.repeat(64), 'x-csm-dev': 'abcdefabcdef', 'x-csm-machine': 'intrus', 'x-csm-user': 'intrus' };
  for (const p of ['/memory/items/fiche-0001', '/memory/timeline/fiche-0001', '/memory/items/fiche-0001:0']) assert.equal((await use(env, b.token, 'GET', p + '?space=' + A, undefined, forged)).status, 404, p);
  await tick();
  assert.ok(seen.length === 3 && seen.every(x => x.space === B), 'espace du jeton relayé');
  assert.ok(!JSON.stringify(seen).includes(b.token), 'jeton jamais transmis au service');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM csm_devices').get().n, 0, 'aucune machine enregistrée');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM csm_space_names').get().n, 0, 'aucun nom écrit');
});

test('jeton : inconnu, mal formé, expiré ou d’une autre sorte 401 ; espace bloqué 403 ; option coupée 409', async () => {
  const { env, db } = envOn(A);
  const t = await mint(env, A);
  for (const bad of ['mem_' + '0'.repeat(64), 'mem_court', t.token.slice(0, -1), t.token + '0', t.token.toUpperCase(), sha(t.token)]) {
    const r = await use(env, bad, 'GET', '/memory/items/fiche-0001');
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate'), /^Bearer/);
  }
  const set = (sql, ...a) => db.prepare(sql).run(...a);
  set('UPDATE csm_memory_tokens SET exp = ?', Date.now() - 1);
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 401, 'expiré');
  set('UPDATE csm_memory_tokens SET exp = ?', Date.now() + 60e3);
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 200, 'pas encore expiré');
  set("UPDATE csm_memory_tokens SET exp = NULL, kind = 'autre'");
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 401, 'autre sorte (réservée)');
  set("UPDATE csm_memory_tokens SET kind = 'jeton'");
  set("INSERT INTO csm_blocked (space, at, origin) VALUES (?, 1, 'compte')", A);
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 403, 'espace bloqué');
  set('DELETE FROM csm_blocked');
  set('UPDATE csm_memory_opt SET enabled = 0');
  assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 409, 'option coupée');
});

test('jeton : reconnu dans l’Authorization seulement ; dans l’adresse, repéré (400 par le Worker)', () => {
  const h = v => new Request('https://sync.test/memory/search', { headers: v ? { authorization: v } : {} });
  const T = 'mem_' + 'a'.repeat(64);
  assert.equal(memoryToken(h('Bearer ' + T)), T);
  assert.equal(memoryToken(h('bearer   ' + T)), T);
  assert.equal(memoryToken(h('Bearer ' + 'a'.repeat(64))), '', 'clé de synchro');
  assert.equal(memoryToken(h()), '');
  const u = x => new URL('https://sync.test' + x);
  for (const x of ['/memory/mcp?access_token=x', '/memory/mcp?token=' + T, '/memory/mcp?k=' + T, '/memory/items/' + T, '/memory/mcp?k=%6Dem_' + 'A'.repeat(64)]) assert.equal(tokenInUrl(u(x)), true, x.slice(0, 40));
  for (const x of ['/memory/mcp', '/memory/items/mem_notes-01', '/memory/search?x=1', '/memory/items/%']) assert.equal(tokenInUrl(u(x)), false, x);
});

test('jeton : Origin étranger 403 (avant tout), même origine ou adresse MCP publique acceptée, aucun en-tête CORS', async () => {
  const { env } = envOn(A);
  const t = await mint(env, A);
  env.MEMORY_MCP_URL = 'https://site.test/memory/mcp';
  for (const o of ['https://pirate.test', 'null', 'http://sync.test', 'https://sync.test.pirate.test', 'https://sync.test:444']) {
    assert.equal((await use(env, t.token, 'POST', '/memory/search', { q: 'x' }, { origin: o })).status, 403, o);
    assert.equal((await use(env, t.token, 'POST', '/memory/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: o, accept: 'application/json, text/event-stream' })).status, 403, 'mcp ' + o);
  }
  for (const h of [{}, { origin: 'https://sync.test' }, { origin: 'https://site.test' }]) {
    const r = await use(env, t.token, 'POST', '/memory/search', { q: 'x' }, h);
    assert.equal(r.status, 200);
    assert.deepEqual([...r.headers.keys()].filter(k => k.startsWith('access-control')), []);
  }
});

test('jeton : 60 requêtes par minute puis 429 + retry-after, par jeton et à part du débit de l’espace', async ctx => {
  steady(ctx);
  const { env } = envOn(A);
  assert.equal(MEMORY_RATE.token, 60);
  const t = await mint(env, A), u = await mint(env, A);
  if (Date.now() % 60e3 > 57e3) await new Promise(r => setTimeout(r, 60e3 - (Date.now() % 60e3) + 50));
  for (let i = 0; i < 60; i++) assert.equal((await use(env, t.token, 'GET', '/memory/items/fiche-0001')).status, 200, `requête ${i + 1}`);
  hits = 0;
  for (const [m, p, b] of [['GET', '/memory/items/fiche-0001'], ['POST', '/memory/search', { q: 'x' }], ['POST', '/memory/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }]]) {
    const r = await use(env, t.token, m, p, b, { accept: 'application/json, text/event-stream' });
    assert.equal(r.status, 429, p);
    const ra = Number(r.headers.get('retry-after')); assert.ok(ra >= 1 && ra <= 60);
  }
  assert.equal(hits, 0);
  assert.equal((await use(env, u.token, 'GET', '/memory/items/fiche-0001')).status, 200, 'autre jeton libre');
  assert.equal((await call(env, A, 'GET', '/memory/items')).status, 200, 'l’app garde son débit');
});

test('jeton : dernier usage écrit au plus une fois par minute', async () => {
  const { env, db } = envOn(A);
  const t = await mint(env, A), last = () => db.prepare('SELECT last_used FROM csm_memory_tokens').get().last_used;
  let writes = 0;
  const prep = env.DB.prepare; env.DB.prepare = q => { if (/UPDATE csm_memory_tokens SET last_used/.test(q)) writes++; return prep(q); };
  await use(env, t.token, 'GET', '/memory/items/fiche-0001');
  const first = last();
  assert.ok(Date.now() - first < 5000);
  for (let i = 0; i < 5; i++) await use(env, t.token, 'GET', '/memory/items/fiche-0001');
  assert.equal(writes, 1); assert.equal(last(), first);
  db.prepare('UPDATE csm_memory_tokens SET last_used = ?').run(Date.now() - 61e3);
  await use(env, t.token, 'GET', '/memory/items/fiche-0001');
  assert.equal(writes, 2); assert.ok(last() >= first);
  assert.equal((await memoryAccount(env, new URL('https://sync.test/account'), A)).tokens[0].lastUsed, last());
});

test('carte de Mon compte : état, fiches et place du service, jetons, adresse MCP (variable ou hôte servi) ; service en panne : inconnus', async () => {
  const { env } = envOn(A);
  const url = new URL('https://sync.test/account');
  const t = await mint(env, A);
  assert.deepEqual(await memoryAccount(env, url, A), { on: true, since: 1, items: 3, bytes: 4096, docs: { items: 3, bytes: 4096 }, tokens: [{ id: t.id, label: 'Vibe', created: t.created, lastUsed: null }], apps: [], max: 10, mcpUrl: 'https://sync.test/memory/mcp' });
  assert.deepEqual(await memoryAccount(env, url, B), { on: false, since: null, items: null, bytes: null, tokens: [], apps: [], max: 10, mcpUrl: 'https://sync.test/memory/mcp' }, 'option coupée : service pas joint');
  env.MEMORY_MCP_URL = 'https://site.test/memory/mcp';
  assert.equal((await memoryAccount(env, url, A)).mcpUrl, 'https://site.test/memory/mcp');
  for (const bad of ['pas une adresse', 'javascript:alert(1)', 'https://u:p@site.test/x', 'http://site.test/memory/mcp', 'http://127.0.0.1.site.test/memory/mcp']) { env.MEMORY_MCP_URL = bad; assert.equal((await memoryAccount(env, url, A)).mcpUrl, 'https://sync.test/memory/mcp', bad); }
  mode = 'down';
  try { const v = await memoryAccount(env, url, A); assert.deepEqual([v.on, v.items, v.bytes], [true, null, null]); } finally { mode = 'ok'; }
  assert.equal(await memoryAccount({ DB: env.DB }, url, B), undefined, 'fonction absente, compte jamais activé');
  assert.equal((await memoryAccount({ DB: env.DB }, url, A)).suspended, true, 'fonction coupée après usage');
});

// ---------------------------------------------------------------- revue sécurité de S-05
const minuteStart = async () => { if (Date.now() % 60e3 > 55e3) await new Promise(r => setTimeout(r, 60e3 - (Date.now() % 60e3) + 50)); };
test('SEC-1 : débit commun à tous les jetons du compte (120 par minute), gardé à la révocation et à la désactivation', async () => {
  const { env, db } = envOn(A, B);
  await minuteStart();
  // rotation : créer, épuiser, révoquer, recommencer
  let ok = 0, last;
  for (let i = 0; i < 4; i++) {
    const t = await mint(env, A);
    for (let k = 0; k < 60; k++) { last = await use(env, t.token, 'GET', '/memory/items/fiche-0001'); if (last.status === 200) ok++; }
    await acct(env, A, 'POST', '/account/memory/revoke', { id: t.id });
  }
  assert.equal(ok, 120, 'jamais plus de 120 lectures dans la minute');
  assert.equal(last.status, 429); assert.ok(Number(last.headers.get('retry-after')) >= 1);
  await acct(env, A, 'POST', '/account/memory', { on: false });
  await acct(env, A, 'POST', '/account/memory', { on: true });
  const again = await mint(env, A);
  assert.equal((await use(env, again.token, 'GET', '/memory/items/fiche-0001')).status, 429, 'désactiver ne remet pas à zéro');
  assert.equal((await call(env, A, 'GET', '/memory/items')).status, 200, 'l’app garde son débit');
  const b = await mint(env, B);
  assert.equal((await use(env, b.token, 'GET', '/memory/items/fiche-0009')).status, 404, 'autre compte libre');
  db.prepare('UPDATE csm_memory_rate SET win = win - 1').run();
  assert.equal((await use(env, again.token, 'GET', '/memory/items/fiche-0001')).status, 200, 'minute suivante');
});

test('SEC-1 : 10 créations de jeton par heure et par compte, révocations et désactivation comprises', async () => {
  const { env, db } = envOn(A, B);
  if (Date.now() % 3600e3 > 3595e3) await new Promise(r => setTimeout(r, 5050));
  for (let i = 0; i < 10; i++) { const t = await mint(env, A); assert.ok(t.token, `création ${i + 1}`); await acct(env, A, 'POST', '/account/memory/revoke', { id: t.id }); }
  await acct(env, A, 'POST', '/account/memory', { on: false }); await acct(env, A, 'POST', '/account/memory', { on: true });
  const url = new URL('https://sync.test/account/memory/tokens');
  const r = await accountMemory(new Request(url, { method: 'POST', body: '{"label":"x"}' }), env, A, undefined, url);
  assert.equal(r.status, 429);
  const ra = Number(r.headers.get('retry-after')); assert.ok(ra >= 1 && ra <= 3600);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM csm_memory_tokens WHERE space = ?').get(A).n, 0);
  assert.ok((await mint(env, B)).token, 'autre compte libre');
  // refus sans création (option coupée, plafond, nom invalide) : pas comptés
  const { env: e2, db: d2 } = envOn();
  for (let i = 0; i < 12; i++) assert.equal((await acct(e2, A, 'POST', '/account/memory/tokens', { label: 'x' })).status, 409);
  assert.equal(d2.prepare('SELECT COUNT(*) AS n FROM csm_memory_rate').get().n, 0);
});

test('SEC-2 : place demandée au service 10 fois par minute au plus ; au-delà, fiches et place inconnues, service pas joint', async () => {
  const { env } = envOn(A, B), url = new URL('https://sync.test/account');
  await minuteStart();
  for (let i = 0; i < 10; i++) assert.equal((await memoryAccount(env, url, A)).items, 3, `appel ${i + 1}`);
  hits = 0;
  const v = await memoryAccount(env, url, A);
  assert.deepEqual([v.on, v.items, v.bytes], [true, null, null]);
  assert.equal(hits, 0);
  assert.equal((await memoryAccount(env, url, B)).items, 3, 'autre compte libre');
});

test('SEC-3 : adresse MCP affichée jamais en http vers un hôte distant (variable ignorée, repli en https)', async () => {
  const { env } = envOn(A);
  const at = async (origin, v) => { if (v === undefined) delete env.MEMORY_MCP_URL; else env.MEMORY_MCP_URL = v; return (await memoryAccount(env, new URL(origin + '/account'), B)).mcpUrl; };
  assert.equal(await at('http://sync.test'), 'https://sync.test/memory/mcp', 'derrière un relais TLS');
  assert.equal(await at('http://sync.test', 'http://site.test/memory/mcp'), 'https://sync.test/memory/mcp');
  assert.equal(await at('http://sync.test', 'https://site.test/memory/mcp'), 'https://site.test/memory/mcp');
  for (const h of ['127.0.0.1:8799', 'localhost:8799', '[::1]:8799']) {
    assert.equal(await at('http://' + h), `http://${h}/memory/mcp`);
    assert.equal(await at('https://sync.test', `http://${h}/memory/mcp`), `http://${h}/memory/mcp`);
  }
});

test('SEC-4 : champs d’un mauvais type (objets piégés) : 400 en HTTP, -32602 en MCP, rien relayé', async () => {
  const { env } = envOn(A);
  const t = await mint(env, A), trap = { toString: 1, valueOf: 1 };
  hits = 0;
  for (const b of [{ q: trap }, { q: 5 }, { q: 'x', project: trap }, { q: 'x', type: ['fix'] }, { q: 'x', since: trap }, { q: 'x', limit: trap }, { q: 'x', limit: '5' }]) {
    assert.equal((await use(env, t.token, 'POST', '/memory/search', b)).status, 400, JSON.stringify(b));
    assert.equal((await call(env, A, 'POST', '/memory/search', JSON.stringify(b))).status, 400, 'clé ' + JSON.stringify(b));
  }
  const r = await use(env, t.token, 'POST', '/memory/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'chercher', arguments: { q: trap } } }, { accept: 'application/json, text/event-stream' });
  assert.equal((await r.json()).error.code, -32602);
  for (const id of [trap, 5, [t.id]]) assert.equal((await acct(env, A, 'POST', '/account/memory/revoke', { id })).status, 400);
  assert.equal((await acct(env, A, 'POST', '/account/memory/tokens', { label: trap })).status, 400);
  assert.equal(hits, 0);
  // champs absents ou nuls : comme avant
  assert.equal((await call(env, A, 'POST', '/memory/search', '{"q":"x","project":null,"since":null}')).status, 200);
});

test('corps de /account/memory, /tokens et /revoke bornés : 413, lecture arrêtée', async () => {
  const { env, db } = envOn(A);
  for (const p of ['/account/memory', '/account/memory/tokens', '/account/memory/revoke']) {
    const big = lazyBody(64 * 1024 * 1024), url = new URL('https://sync.test' + p);
    const r = await accountMemory(new Request(url, { method: 'POST', body: big.stream, duplex: 'half' }), env, A, undefined, url);
    assert.equal(r.status, 413, p);
    assert.ok(big.pulled <= DRAIN + 4 * 64 * 1024, `${p} : ${big.pulled} octets lus`);
    assert.equal((await acct(env, A, 'POST', p, null)).status, 400, 'corps nul');
  }
  assert.equal(db.prepare('SELECT enabled FROM csm_memory_opt').get().enabled, 1);
});

test('Mon compte, « Mes fiches » : recherche et lecture relayées, option active seulement, entrées contrôlées, même débit que la synchro', async t => {
  steady(t);
  const { env } = envOn(A); hits = 0;
  assert.equal((await acct(env, B, 'POST', '/account/memory/search', { q: '' })).status, 409, 'option coupée'); assert.equal((await acct(env, B, 'POST', '/account/memory/item', { id: 'fiche-0001' })).status, 409);
  for (const id of [undefined, '', '../usage', 'a/b', 'é', { toString: 1 }]) assert.equal((await acct(env, A, 'POST', '/account/memory/item', { id })).status, 400, String(JSON.stringify(id)));
  assert.equal((await acct(env, A, 'POST', '/account/memory/search', { q: { a: 1 } })).status, 400); assert.equal((await acct(env, A, 'POST', '/account/memory/search', { q: 'x'.repeat(2000) })).status, 400);
  assert.equal(hits, 0, 'rien relayé pour une entrée refusée');
  assert.equal((await acct(env, A, 'POST', '/account/memory/search', { q: '', limit: 30 })).status, 200); assert.equal((await acct(env, A, 'POST', '/account/memory/item', { id: 'fiche-0001:0' })).status, 200); assert.equal(hits, 2);
  assert.equal((await acct(env, B, 'POST', '/account/memory/recent', {})).status, 409); assert.equal((await acct(env, A, 'GET', '/account/memory/recent')).status, 405); assert.equal((await acct(env, A, 'POST', '/account/memory/recent', { offset: 20, limit: 20 })).status, 200); assert.equal(hits, 3);
  assert.equal((await acct(env, A, 'GET', '/account/memory/search')).status, 405);
  let last; for (let i = 0; i < 70; i++) last = await acct(env, A, 'POST', '/account/memory/search', { q: '' }); assert.equal(last.status, 429);
});

test('fiches privées : accès « Claude Code » seulement, chacun chez soi, sans l’option ; le jeton de lecture n’y entre pas', async () => {
  const { env, db } = envOn(A), mk = async (space, body) => (await acct(env, space, 'POST', '/account/memory/tokens', body)).body, blob = n => Buffer.alloc(60, n).toString('base64');
  const a = await mk(A, { label: 'Portable', write: true }), b = await mk(B, { label: 'Autre', write: true }), r = await mk(A, { label: 'ChatGPT' }); assert.equal(a.write, true); assert.ok(b.token, 'sans activer la mémoire lisible'); assert.equal(r.write, undefined);
  const go = async (token, m, p, body) => { const url = new URL('https://sync.test' + p), x = await notesRoutes(new Request(url, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: body === undefined ? undefined : JSON.stringify(body) }), env, url); return [x.status, await x.json()]; };
  const from = seen.length, now = Date.now(), put = (t, id, o) => go(t, 'PUT', '/memory/notes/' + id, o), list = async (t, since = 0) => (await go(t, 'GET', '/memory/notes?since=' + since))[1].items;
  assert.deepEqual(await put(a.token, 'session-0001', { updated: now, blob: blob(1) }), [200, { ok: true, applied: true }]); assert.deepEqual((await put(a.token, 'session-0001', { updated: now - 5, blob: blob(2) }))[1], { ok: true, applied: false }, 'plus ancienne : ignorée'); await put(b.token, 'session-0001', { updated: now, blob: blob(3) });
  assert.deepEqual((await list(a.token)).map(x => x.blob), [blob(1)]); assert.deepEqual((await list(b.token)).map(x => x.blob), [blob(3)]); const [{ seq }] = await list(a.token); assert.deepEqual(await list(a.token, seq), []);
  assert.equal((await acct(env, A, 'POST', '/account/memory/notes', { since: 0 })).body.items.length, 1); assert.equal((await acct(env, A, 'POST', '/account/memory/notes-put', { id: 'session-0001', updated: now, gone: true })).body.applied, true);
  assert.deepEqual((await put(a.token, 'session-0001', { updated: now + 1000, blob: blob(4) }))[1], { ok: true, applied: false }, 'supprimée : ne revient jamais'); assert.deepEqual((await list(a.token, seq)).map(x => [x.gone, x.blob]), [[true, '']]); assert.equal((await list(b.token)).length, 1);
  for (const [id, o] of [['../x', { updated: now, blob: blob(1) }], ['session-0002', { updated: now, blob: 'en clair !' }], ['session-0002', { updated: now + 9e8, blob: blob(1) }], ['session-0002', { blob: blob(1) }]]) assert.ok([400, 404].includes((await put(a.token, id, o))[0]), JSON.stringify(o)); assert.equal((await put(a.token, 'session-0002', { updated: now, blob: 'A'.repeat(300 * 1024) }))[0], 413);
  assert.equal((await go(r.token, 'GET', '/memory/notes'))[0], 401); assert.equal((await use(env, a.token, 'POST', '/memory/search', { q: 'x' })).status, 401, 'n’ouvre pas la mémoire commune'); assert.equal((await use(env, a.token, 'POST', '/memory/mcp', {})).status, 401); assert.equal((await use(env, r.token, 'PUT', '/memory/items/fiche-0009', {})).status, 403);
  assert.equal(seen.length, from, 'le service mémoire n’est jamais joint'); await acct(env, A, 'POST', '/account/memory', { on: false }); assert.equal((await go(a.token, 'GET', '/memory/notes'))[0], 200, 'mémoire commune coupée : accès gardé'); await acct(env, A, 'POST', '/account/memory/revoke', { id: a.id }); assert.equal((await go(a.token, 'GET', '/memory/notes'))[0], 401);
  // compte bloqué par l'administrateur : plus rien, ni par le plugin, ni par la page ; débloqué, tout revient
  db.prepare("INSERT INTO csm_blocked (space, at, origin, reason) VALUES (?, 1, 'admin', '')").run(B); assert.equal((await go(b.token, 'GET', '/memory/notes'))[0], 403); assert.equal((await put(b.token, 'session-0003', { updated: now, blob: blob(5) }))[0], 403);
  for (const [p, o] of [['notes', {}], ['notes-put', { id: 'session-0003', updated: now, blob: blob(5) }], ['tokens', { label: 'x', write: true }], ['search', { q: 'x' }]]) assert.equal((await acct(env, B, 'POST', '/account/memory/' + p, o)).status, 403, p);
  db.prepare('DELETE FROM csm_blocked').run(); assert.equal((await list(b.token)).length, 1);
  await env.DB.batch(dropMemoryStmts(env, B, now)); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM csm_notes WHERE space = ?').get(B).n, 0, 'compte supprimé : effacées');
});
test('tableau de bord : oublier, corriger, récupérer ; option coupée : refusé', async () => {
  const { env } = envOn(A), from = seen.length;
  assert.equal((await acct(env, A, 'POST', '/account/memory/forget', { id: 'fiche-0001' })).status, 200); const put = seen.slice(from).find(x => x.m === 'PUT'); assert.equal(JSON.parse(put.body).forgotten, true); assert.equal(put.space, A);
  assert.equal((await acct(env, A, 'POST', '/account/memory/title', { id: 'fiche-0001', title: 'Bon titre' })).status, 200); assert.equal((await acct(env, A, 'POST', '/account/memory/export', { offset: 50 })).status, 200); assert.equal(JSON.parse(seen.at(-1).body).offset, 50);
  assert.equal((await acct(env, A, 'POST', '/account/memory/forget', { id: '../x' })).status, 400); for (const p of ['/forget', '/title', '/export']) assert.equal((await acct(env, B, 'POST', '/account/memory' + p, { id: 'fiche-0001', title: 'Bon titre' })).status, 409, p);
});
