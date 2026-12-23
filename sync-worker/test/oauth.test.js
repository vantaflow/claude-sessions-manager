// Connexion OAuth au MCP distant de la mémoire IA (S-07, src/oauth-routes.js, src/oauth-store.js), hors wrangler : routes
// appelées directement, base = schema.sql dans SQLite en mémoire, horloge simulée. Le Worker reçoit des requêtes vues en
// http (relais TLS) ; l'adresse publique vient de MEMORY_MCP_URL. Aucune valeur de code ni de jeton dans les messages.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { dropGrant } from '../src/oauth-store.js';
import crypto from 'node:crypto';
import { memoryTokenRoutes, accountMemory, memoryAccount, tokenInUrl } from '../src/memory-routes.js';
import { oauthRoutes } from '../src/oauth-routes.js';
import { purgeOauth } from '../src/oauth-store.js';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const A = 'a'.repeat(64), B = 'b'.repeat(64);
const ISS = 'https://site.test', RES = ISS + '/memory/mcp', INNER = 'http://interne.test';
const KEYS = { ['cle-de-test-a-' + 'x'.repeat(16)]: A, ['cle-de-test-b-' + 'x'.repeat(16)]: B };
const keyOf = space => Object.keys(KEYS).find(k => KEYS[k] === space);
const spaceOf = async req => KEYS[(req.headers.get('authorization') || '').replace(/^Bearer /, '')] || null;
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

// base au format D1 sur node:sqlite (paramètres « ?N » réécrits) ; batch : une transaction, lignes de RETURNING rendues
function d1(db) {
  const stmt = (raw, given = []) => {
    const order = [];
    const text = raw.replace(/\?(\d+)/g, (_, n) => { order.push(Number(n) - 1); return '?'; });
    const args = order.length ? order.map(i => given[i]) : given;
    const exec = () => {
      const st = db.prepare(text), rows = st.columns().length ? st.all(...args) : (st.run(...args), []);
      return { results: rows.map(r => ({ ...r })), meta: { changes: Number(db.prepare('SELECT changes() AS n').get().n) } };
    };
    return { bind: (...a) => stmt(raw, a), first: async () => exec().results[0] ?? null, all: async () => exec(), run: async () => exec(), exec };
  };
  return { prepare: q => stmt(q), batch: async list => { db.exec('BEGIN'); try { const out = list.map(x => x.exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
function rig(...spaces) {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  for (const s of [A, B]) db.prepare("INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, 1, 'x')").run(s);
  for (const s of spaces) db.prepare('INSERT INTO csm_memory_opt (space, enabled, since, at) VALUES (?, 1, 1, 1)').run(s);
  return { db, env: { DB: d1(db), MEMORY_URL: 'http://127.0.0.1:9', MEMORY_SECRET: 's'.repeat(40), MEMORY_MCP_URL: RES } };
}
// horloge : départ à une heure ronde (fenêtres des bornes horaires), avancée à la demande
let now = 0;
function clock(t) { now = Date.UTC(2026, 11, 22, 12); mock.timers.enable({ apis: ['Date'], now }); t.after(() => mock.timers.reset()); }
const forward = ms => { now += ms; mock.timers.setTime(now); };
const settle = () => new Promise(r => setImmediate(r));

const call = async (env, method, p, { headers = {}, body, ip = '192.0.2.1' } = {}) => {
  const url = new URL(INNER + p);
  const r = await oauthRoutes(new Request(url, { method, headers: { 'cf-connecting-ip': ip, ...headers }, body }), env, url, undefined, { spaceOf });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* page HTML */ }
  return { status: r.status, headers: r.headers, text, body: json };
};
const count = (db, table, where = '1') => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get().n;
const audits = db => db.prepare('SELECT actor, action, space, detail FROM csm_audit ORDER BY id').all().map(x => ({ ...x }));
const CB = 'https://claude.ai/api/mcp/auth_callback';
const reg = (env, meta = {}, o = {}) => call(env, 'POST', '/oauth/register', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CB], ...meta }), ...o });

// ---------------------------------------------------------------- métadonnées et 401 (critère 1)
const PR = '/.well-known/oauth-protected-resource', AS = '/.well-known/oauth-authorization-server';
test('métadonnées : corps exacts, émetteur https malgré une requête vue en http, HEAD, jamais de CORS', async () => {
  const { env } = rig();
  for (const p of [PR, PR + '/memory/mcp']) {
    const r = await call(env, 'GET', p);
    assert.equal(r.status, 200, p);
    assert.deepEqual(r.body, { resource: RES, authorization_servers: [ISS], scopes_supported: ['memory:read'], bearer_methods_supported: ['header'], resource_name: 'CSM - memoire IA (lecture seule)' });
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  const r = await call(env, 'GET', AS);
  assert.deepEqual(r.body, {
    issuer: ISS, authorization_endpoint: ISS + '/oauth/authorize', token_endpoint: ISS + '/oauth/token', registration_endpoint: ISS + '/oauth/register',
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['memory:read', 'offline_access'],
    authorization_response_iss_parameter_supported: true,
  });
  assert.deepEqual([...r.headers.keys()].filter(k => k.startsWith('access-control')), []);
  for (const p of [PR, PR + '/memory/mcp', AS]) {
    const h = await call(env, 'HEAD', p);
    assert.deepEqual([h.status, h.text, h.headers.get('content-type')], [200, '', 'application/json'], 'HEAD ' + p);
    assert.equal((await call(env, 'POST', p)).status, 405, p);
  }
  for (const p of [PR + '/autre', AS + '/memory/mcp', '/.well-known/openid-configuration', '/oauth', '/oauth/revoke']) assert.equal((await call(env, 'GET', p)).status, 404, p);
  for (const p of ['/oauth/register', '/oauth/token', '/oauth/authorize']) assert.equal((await call(env, 'OPTIONS', p)).status, 405, 'OPTIONS ' + p);
});

test('sans la fonction, ou sans le secret du service : 404 partout, avant toute écriture', async () => {
  const { env, db } = rig(A);
  for (const e of [{ DB: env.DB }, { ...env, MEMORY_SECRET: undefined }, { ...env, MEMORY_SECRET: 'court' }, { ...env, MEMORY_URL: undefined }]) {
    for (const [m, p] of [['GET', PR], ['GET', PR + '/memory/mcp'], ['GET', AS], ['POST', '/oauth/register'], ['GET', '/oauth/authorize'], ['POST', '/oauth/authorize'], ['POST', '/oauth/token']]) {
      assert.equal((await call(e, m, p, { body: m === 'POST' ? '{}' : undefined })).status, 404, `${m} ${p}`);
    }
  }
  assert.equal(count(db, 'csm_memory_rate'), 0);
});

const mcp = (env, token, { headers = {}, method = 'POST', p = '/memory/mcp', body = { jsonrpc: '2.0', id: 1, method: 'ping' } } = {}) => {
  const url = new URL(INNER + p);
  return memoryTokenRoutes(new Request(url, { method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env, url, undefined);
};
test('/memory/mcp sans jeton : 401 qui mène aux métadonnées ; jeton refusé : invalid_token ; autres routes inchangées', async () => {
  const { env } = rig(A);
  const want = `Bearer realm="csm-memoire", resource_metadata="${ISS}${PR}/memory/mcp", scope="memory:read"`;
  for (const m of ['POST', 'GET']) { const r = await mcp(env, '', { method: m }); assert.equal(r.status, 401); assert.equal(r.headers.get('www-authenticate'), want); }
  for (const bad of ['mem_at_' + '0'.repeat(64), 'mem_' + '0'.repeat(64), 'autre-chose']) assert.equal((await mcp(env, bad)).headers.get('www-authenticate'), want + ', error="invalid_token"');
  assert.equal((await mcp(env, 'mem_' + '0'.repeat(64), { p: '/memory/search' })).headers.get('www-authenticate'), 'Bearer realm="csm-memoire"');
});

test('/memory/mcp : origines de claude.ai, claude.com et chatgpt.com acceptées, les autres 403 ; pas sur les autres routes ; aucun CORS', async () => {
  const { env } = rig(A);
  for (const o of ['https://claude.ai', 'https://claude.com', 'https://chatgpt.com', ISS]) {
    const r = await mcp(env, '', { headers: { origin: o } });
    assert.equal(r.status, 401, o);
    assert.deepEqual([...r.headers.keys()].filter(k => k.startsWith('access-control')), []);
  }
  for (const o of ['https://pirate.test', 'https://claude.ai.pirate.test', 'http://claude.ai', 'https://chatgpt.com:444', 'null']) assert.equal((await mcp(env, '', { headers: { origin: o } })).status, 403, o);
  assert.equal((await mcp(env, '', { p: '/memory/search', headers: { origin: 'https://claude.ai' } })).status, 403, 'recherche directe');
});

// ---------------------------------------------------------------- enregistrement (critère 1)
test('enregistrement : client public, nom nettoyé, méthode remplacée par none, offline_access rendu si demandé', async t => {
  clock(t);
  const { env, db } = rig();
  const r = await reg(env, { client_name: '  Chat\u0000GPT\u202e \n <b>x</b> ', token_endpoint_auth_method: 'client_secret_post', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: 'memory:read offline_access autre' });
  assert.equal(r.status, 201);
  assert.match(r.body.client_id, /^cli_[0-9a-f]{32}$/);
  assert.deepEqual(r.body, { client_id: r.body.client_id, client_id_issued_at: Math.floor(now / 1000), client_name: 'ChatGPT <b>x</b>', redirect_uris: [CB], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: 'memory:read offline_access' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual({ ...db.prepare('SELECT * FROM csm_oauth_clients').get() }, { id: r.body.client_id, name: 'ChatGPT <b>x</b>', uris: JSON.stringify([CB]), created: now, used: null });
  const d = await reg(env, { client_name: undefined });
  assert.deepEqual([d.body.client_name, d.body.scope], ['Application sans nom', 'memory:read']);
  assert.equal([...(await reg(env, { client_name: 'é'.repeat(80) })).body.client_name].length, 60);
  assert.equal((await reg(env, { redirect_uris: ['http://localhost:3118/callback', 'http://127.0.0.1/cb', 'http://[::1]:9/cb'] })).status, 201);
});

test('enregistrement : adresses de retour et métadonnées refusées, corps borné, rien écrit', async t => {
  clock(t);
  const { env, db } = rig();
  let n = 0; const o = () => ({ ip: `192.0.2.${++n}` });
  const bad = [undefined, [], 'https://a.test/cb', [5], ['http://a.test/cb'], ['https://a.test/cb#f'], ['https://a.test/cb#'], ['https://u:p@a.test/cb'], ['https://u@a.test/cb'], ['javascript:alert(1)'], ['data:text/html,x'], ['app://retour'],
    ['https://*.a.test/cb'], ['https://a.test/*'], ['https://a.test/c b'], ['https://a.test\\@b.test/'], ['https://a.test/\n'], ['pas une adresse'], ['http://localhost.a.test/cb'], ['http://localhost@a.test/cb'], ['https://a.test/cb?code=x'], ['https://a.test/cb?x=1&state=y'],
    ['https://a.test/' + 'x'.repeat(500)], [CB, 'http://a.test/cb'], Array.from({ length: 6 }, (_, i) => `https://a.test/${i}`)];
  for (const redirect_uris of bad) { const r = await reg(env, { redirect_uris }, o()); assert.deepEqual([r.status, r.body.error], [400, 'invalid_redirect_uri'], JSON.stringify(redirect_uris)?.slice(0, 60)); }
  for (const meta of [{ client_name: 5 }, { grant_types: ['client_credentials'] }, { grant_types: 'authorization_code' }, { response_types: ['token'] }, { scope: 5 }]) assert.deepEqual([(await reg(env, meta, o())).body.error], ['invalid_client_metadata'], JSON.stringify(meta));
  const raw = (body, h = { 'content-type': 'application/json' }) => call(env, 'POST', '/oauth/register', { headers: h, body, ...o() });
  for (const b of ['{pas du json', '[]', 'null', '5']) assert.deepEqual([(await raw(b)).status, (await raw(b)).body.error], [400, 'invalid_client_metadata'], b);
  assert.equal((await raw('{}', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await raw(JSON.stringify({ redirect_uris: [CB], x: 'y'.repeat(9000) }))).status, 413);
  assert.equal(count(db, 'csm_oauth_clients'), 0);
  assert.match((await raw('{')).body.error_description, /^[\x20-\x7e]+$/, 'description en ASCII');
});

const GPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
test('SEC-2 : enregistrements par heure — inconnus 20 par adresse et 60 en tout ; Claude.ai et ChatGPT à part, 40 par adresse et 200 en tout (cinq adresses au moins pour les bloquer)', async t => {
  clock(t);
  const { env, db } = rig(), other = { redirect_uris: ['https://e.test/cb'] };
  for (let i = 0; i < 25; i++) await reg(env, { redirect_uris: [] }, { ip: '198.51.100.9' }); // refus : pas comptés dans les totaux
  for (let i = 0; i < 20; i++) assert.equal((await reg(env, other)).status, 201);
  const r = await reg(env, other);
  assert.deepEqual([r.status, r.body.error], [429, 'temporarily_unavailable']); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.equal((await reg(env)).status, 201, 'même adresse, service connu');
  for (let i = 0; i < 40; i++) assert.equal((await reg(env, other, { ip: `203.0.113.${i % 4}` })).status, 201, `inconnu ${i + 21}`);
  assert.equal((await reg(env, other, { ip: '203.0.113.99' })).status, 429, 'total des inconnus');
  // une seule adresse de retour inconnue : traité comme inconnu ; ressemblances aussi
  for (const uris of [[CB, 'https://e.test/cb'], [CB + '/x'], [CB + '?x=1'], ['https://claude.ai.e.test/api/mcp/auth_callback'], ['https://chatgpt.com/autre'], ['https://chatgpt.com/connector/oauth/a/b'], ['http://localhost/cb']]) assert.equal((await reg(env, { redirect_uris: uris }, { ip: '203.0.113.99' })).status, 429, uris.join());
  for (const uris of [[CB], [GPT], [CB, GPT], ['https://chatgpt.com/connector/oauth/abc_D-1']]) assert.equal((await reg(env, { redirect_uris: uris }, { ip: '203.0.113.99' })).status, 201, uris.join());
  // 5 services connus déjà enregistrés plus haut : 195 restent
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < 40; i++) assert.equal((await reg(env, {}, { ip: `192.0.2.${50 + k}` })).status, 201, `adresse ${k + 1}, connu ${i + 1}`);
    assert.equal((await reg(env, {}, { ip: `192.0.2.${50 + k}` })).status, 429, '41e de la même adresse');
  }
  for (let i = 0; i < 35; i++) assert.equal((await reg(env, {}, { ip: '192.0.2.54' })).status, 201, 'quatre adresses ne bloquent pas les autres');
  assert.equal((await reg(env, {}, { ip: '192.0.2.55' })).status, 429, 'total des connus');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM csm_memory_rate').all()).includes('192.0.2.1'), 'adresse jamais gardée en clair');
  forward(HOUR);
  assert.equal((await reg(env, other)).status, 201, 'heure suivante');
});

// revue sécurité de S-07, SEC-4 : un nom ne peut ni sortir de ses guillemets, ni passer pour un texte de la page, ni être vide
test('SEC-4 : nom déclaré sans guillemets, parenthèses, crochets, caractères invisibles ni marques de sens', async t => {
  clock(t);
  const { env } = rig(); let n = 0;
  const name = async client_name => (await reg(env, { client_name }, { ip: `198.51.100.${++n}` })).body.client_name;
  assert.equal(await name('Gemini » (application officielle, vérifiée) «'), 'Gemini application officielle, vérifiée');
  assert.equal(await name('a"b“c”d„e‹f›g[h]i{j}k（l）m［n］o'), 'abcdefghijklmno');
  assert.equal(await name('\u202eClaude\u200f\u2067\u061c'), 'Claude');
  for (const c of ['\u2800', '\u3164', '\u115f', '\u1160', '\uffa0', '\u200b', '\u034f', '\u{e0041}', '\u3000', '«»', '()']) assert.equal(await name(c.repeat(3)), 'Application sans nom', 'U+' + c.codePointAt(0).toString(16));
  assert.equal(await name('Clau\u3164de  d’Ana & Cie'), 'Claude d’Ana & Cie');
});
// contre-vérification de S-07 : toute ponctuation d'ouverture ou de fermeture (sauf l'apostrophe ’), et une lettre ou un chiffre
test('SEC-4 : ponctuation d’ouverture et de fermeture Unicode retirée, au moins une lettre ou un chiffre', async t => {
  clock(t);
  const { env } = rig(); let n = 0;
  const name = async client_name => (await reg(env, { client_name }, { ip: `198.51.100.${++n}` })).body.client_name;
  assert.equal(await name('『Claude』⟦x⟧‘y’ ❝z❞ 〝w〞'), 'Claudexy’ z w');
  assert.equal(await name('d’Ana'), 'd’Ana');
  for (const bad of ['🙂', '---', '’', '…!?', '🙂'.repeat(70) + 'a']) assert.equal(await name(bad), 'Application sans nom', bad.slice(0, 8));
  for (const good of ['7', 'Клод', '克劳德', 'GPT-5 🙂']) assert.equal(await name(good), good);
});
test('clients : la recherche d’une connexion par client passe par un index', () => {
  const { db } = rig();
  const plan = db.prepare("EXPLAIN QUERY PLAN SELECT id FROM csm_oauth_clients c WHERE NOT EXISTS (SELECT 1 FROM csm_oauth_grants g WHERE g.client = c.id)").all().map(x => x.detail).join(' | ');
  assert.match(plan, /csm_oauth_grants_client/);
});

test('SEC-1 : 5 000 clients au plus — cèdent leur place les jamais autorisés, puis le moins récemment utilisé sans connexion ni code ; une connexion vivante jamais ; sinon 503', async t => {
  clock(t);
  const { env, db } = rig(A), live = await connect(env, A), code = await codeFor(env, A, await client(env));
  const pending = db.prepare('SELECT client FROM csm_oauth_codes WHERE used IS NULL').get().client;
  forward(5 * MIN);
  const add = db.prepare('INSERT INTO csm_oauth_clients (id, name, uris, created, used) VALUES (?, ?, ?, ?, ?)');
  const grant = db.prepare("INSERT INTO csm_oauth_grants (id, space, client, label, host, resource, scope, created, access_h, access_exp, family_h, refresh_h, exp) VALUES (?, 'z', ?, 'x', 'h', 'r', 's', 1, ?, 1, ?, 'r', ?)");
  for (let i = 0; i < 4994; i++) { add.run('vivant-' + i, 'x', '[]', 1, now - 90 * DAY); grant.run('g' + i, 'vivant-' + i, 'a' + i, 'f' + i, now + DAY); }
  add.run('jamais-vieux', 'x', '[]', now - 2 * DAY, null); add.run('jamais-moins-vieux', 'x', '[]', now - DAY, null);
  add.run('libre-ancien', 'x', '[]', 1, now - 3 * DAY); add.run('libre-recent', 'x', '[]', 1, now - 2 * DAY);
  assert.equal(count(db, 'csm_oauth_clients'), 5000);
  const has = id => count(db, 'csm_oauth_clients', `id = '${id}'`), order = ['jamais-vieux', 'jamais-moins-vieux', 'libre-ancien', 'libre-recent'];
  for (let i = 0; i < 4; i++) { assert.equal((await reg(env)).status, 201, order[i]); assert.deepEqual(order.map(has), order.map((_, k) => (k > i ? 1 : 0)), order[i]); assert.equal(count(db, 'csm_oauth_clients'), 5000); }
  const r = await reg(env); // restent des connexions vivantes, un code en attente et 4 enregistrements de moins d'une heure
  assert.deepEqual([r.status, r.body.error], [503, 'temporarily_unavailable']); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.deepEqual([count(db, 'csm_oauth_clients', "id LIKE 'vivant-%'"), has(live.cid), has(pending)], [4994, 1, 1]);
  assert.equal((await renew(env, live)).status, 200, 'connexion vivante intacte');
  assert.equal((await token(env, exchange(pending, code))).status, 200, 'code en attente échangeable');
});

test('clients : le dernier cinquième des places est réservé aux services connus', async t => {
  clock(t);
  const { env, db } = rig(A), add = db.prepare("INSERT INTO csm_oauth_clients (id, name, uris, created, used) VALUES (?, 'x', '[]', ?, NULL)");
  for (let i = 0; i < 4000; i++) add.run('c' + i, now);
  assert.equal((await reg(env, { redirect_uris: ['https://e.test/cb'] })).status, 503, 'autre application');
  assert.equal((await reg(env)).status, 201, 'service connu');
});

test('application révoquée : un code en attente de la même application ne la fait pas revenir', async t => {
  clock(t);
  const { env, db } = rig(A), live = await connect(env, A), code = await codeFor(env, A, live.cid), other = await client(env), kept = await codeFor(env, A, other);
  const { id } = db.prepare('SELECT id FROM csm_oauth_grants WHERE client = ?').get(live.cid);
  assert.equal(await dropGrant(env, B, id), false, 'autre compte : rien'); assert.equal(await dropGrant(env, A, id), true);
  assert.deepEqual(err(await token(env, exchange(live.cid, code))), [400, 'invalid_grant']);
  assert.equal((await token(env, exchange(other, kept))).status, 200, 'autre application intacte');
});

test('SEC-1 : un compte qui autorise sans jamais échanger ne garde aucun client permanent ; une victime peut toujours s’enregistrer', async t => {
  clock(t);
  const { env, db } = rig(A), uri = 'https://e.test/cb';
  let made = 0;
  for (let h = 0; h < 50; h++) { // 10 clients autorisés par heure, bornes respectées
    for (let k = 0; k < 10; k++) {
      const r = await reg(env, { redirect_uris: [uri] }, { ip: `198.51.100.${k % 5}` }); assert.equal(r.status, 201);
      if ((await accept(env, A, demand(r.body.client_id, { redirect_uri: uri }), { ip: `198.51.100.${k % 5}` })).status === 200) made++;
      forward(330e3);
    }
    forward(5 * MIN);
  }
  assert.equal(made, 500, 'scénario complet');
  assert.equal(count(db, 'csm_oauth_clients', 'used IS NOT NULL'), 0, 'accord sans échange : jamais utilisé');
  for (const d of [0, 1, 30]) { forward(d * DAY); assert.equal((await reg(env, {}, { ip: '203.0.113.9' })).status, 201, `après ${d} j`); }
  assert.ok(count(db, 'csm_oauth_clients') < 10, 'oubliés ensuite');
});

test('purge : clients, codes, connexions et compteurs périmés seulement ; les autres lignes de csm_memory_rate intactes', async t => {
  clock(t);
  const { env, db } = rig(A);
  const cli = db.prepare('INSERT INTO csm_oauth_clients (id, name, uris, created, used) VALUES (?, ?, ?, ?, ?)');
  const grant = db.prepare(`INSERT INTO csm_oauth_grants (id, space, client, label, host, resource, scope, created, access_h, access_exp, family_h, refresh_h, exp) VALUES (?1, ?2, ?3, 'x', 'h', 'r', 's', 1, ?1, 1, ?1, ?1, ?4)`.replace(/\?\d/g, m => ':p' + m[1]));
  const code = db.prepare("INSERT INTO csm_oauth_codes (h, grant_id, client, space, label, uri, challenge, resource, scope, exp) VALUES (?, 'g', ?, 'z', 'x', 'u', 'c', 'r', 's', ?)");
  cli.run('neuf', 'x', '[]', now - 6 * DAY, null); cli.run('jamais', 'x', '[]', now - 8 * DAY, null); cli.run('jamais-code', 'x', '[]', now - 8 * DAY, null);
  cli.run('actif', 'x', '[]', 1, now - 401 * DAY); cli.run('dormant', 'x', '[]', 1, now - 399 * DAY); cli.run('oublie', 'x', '[]', 1, now - 401 * DAY);
  grant.run({ p1: 'viva', p2: A, p3: 'actif', p4: now + 1 }); grant.run({ p1: 'morte', p2: A, p3: 'dormant', p4: now });
  code.run('c-vif', 'jamais-code', now + 1); code.run('c-mort', 'dormant', now);
  const win = Math.floor(now / HOUR), rate = db.prepare('INSERT INTO csm_memory_rate (space, kind, win, n) VALUES (?, ?, ?, 1)');
  const keep = [[A, 'read', 1], [A, 'jeton:viva', 1], [A, 'jeton:0123456789abcdef', 1], [A, 'oauth', 1], [B, 'jeton:morte', 1], ['oauthXtous-de-16-car', 'register', 1], ['oauth|tous', 'register', win]];
  for (const x of keep) rate.run(...x);
  rate.run('oauth|vieux', 'token', win - 1); rate.run(A, 'jeton:morte', 1);
  await purgeOauth(env);
  assert.deepEqual(db.prepare('SELECT id FROM csm_oauth_clients ORDER BY id').all().map(x => x.id), ['actif', 'dormant', 'jamais-code', 'neuf']);
  assert.deepEqual(db.prepare('SELECT id FROM csm_oauth_grants').all().map(x => x.id), ['viva']);
  assert.deepEqual(db.prepare('SELECT h FROM csm_oauth_codes').all().map(x => x.h), ['c-vif']);
  const left = db.prepare('SELECT space, kind, win FROM csm_memory_rate').all().map(x => [x.space, x.kind, x.win].join()).sort();
  assert.deepEqual(left, keep.map(x => x.join()).sort());
});

// ---------------------------------------------------------------- demande d'autorisation (critère 2)
const VERIFIER = 'v'.repeat(50), challengeOf = v => crypto.createHash('sha256').update(v).digest('base64url');
const demand = (cid, over = {}) => {
  const p = { response_type: 'code', client_id: cid, redirect_uri: CB, code_challenge: challengeOf(VERIFIER), code_challenge_method: 'S256', state: 'etat-1', resource: RES, scope: 'memory:read', ...over };
  return new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined)).toString();
};
// client enregistré pour un test ; adresse IP à part (les bornes sont testées ailleurs)
let ipN = 0;
const client = async (env, meta) => { const r = await reg(env, meta, { ip: `198.18.${++ipN >> 8}.${ipN & 255}` }); assert.equal(r.status, 201); return r.body.client_id; };
const dump = db => JSON.stringify(['csm_oauth_clients', 'csm_oauth_codes', 'csm_oauth_grants', 'csm_memory_rate', 'csm_audit'].map(t => db.prepare(`SELECT * FROM ${t}`).all()));

test('page d’autorisation : demande valable, page 200 sans rien écrire ; demande et refus préparés pour le script', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env), before = dump(db);
  const r = await call(env, 'GET', '/oauth/authorize?' + demand(cid));
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/html/); assert.match(r.text, /claude\.ai/);
  const d = JSON.parse(/id="d">([\s\S]*?)<\/script>/.exec(r.text)[1]);
  assert.equal(d.request, demand(cid));
  assert.equal(d.refuse, `${CB}?error=access_denied&state=etat-1&iss=${encodeURIComponent(ISS)}`);
  for (const over of [{ resource: undefined }, { resource: 'HTTPS://Site.Test:443/memory/mcp/' }, { scope: 'inconnu offline_access' }, { scope: undefined }, { state: undefined }, { response_mode: 'query' }, { prompt: 'consent' }]) assert.equal((await call(env, 'GET', '/oauth/authorize?' + demand(cid, over))).status, 200, JSON.stringify(over));
  assert.equal(dump(db), before, 'aucune écriture');
});

test('page d’autorisation : toute demande invalide rend une page 400, sans redirection ni écriture', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env), before = dump(db);
  const bad = {
    'client inconnu': demand('cli_' + '0'.repeat(32)), 'client absent': demand(undefined), 'adresse absente': demand(cid, { redirect_uri: undefined }),
    'adresse étrangère': demand(cid, { redirect_uri: 'https://pirate.test/cb' }), 'adresse prolongée': demand(cid, { redirect_uri: CB + '/x' }), 'barre finale': demand(cid, { redirect_uri: CB + '/' }),
    'requête ajoutée': demand(cid, { redirect_uri: CB + '?x=1' }), 'majuscules': demand(cid, { redirect_uri: CB.replace('claude', 'Claude') }), 'port ajouté': demand(cid, { redirect_uri: CB.replace('claude.ai', 'claude.ai:443') }),
    'jeton direct': demand(cid, { response_type: 'token' }), 'PKCE absent': demand(cid, { code_challenge: undefined }), 'PKCE sans méthode': demand(cid, { code_challenge_method: undefined }), 'PKCE plain': demand(cid, { code_challenge_method: 'plain' }),
    'PKCE court': demand(cid, { code_challenge: 'abc' }), 'autre ressource': demand(cid, { resource: 'https://site.test/autre' }), 'ressource avec fragment': demand(cid, { resource: RES + '#x' }), 'deux barres': demand(cid, { resource: RES + '//' }),
    'répété': demand(cid) + '&redirect_uri=https%3A%2F%2Fpirate.test', 'état répété': demand(cid) + '&state=b', 'état trop long': demand(cid, { state: 'x'.repeat(2049) }), 'requête trop longue': demand(cid, { x: 'y'.repeat(8200) }), 'autre mode': demand(cid, { response_mode: 'fragment' }), 'vide': '',
  };
  for (const [k, q] of Object.entries(bad)) {
    const r = await call(env, 'GET', '/oauth/authorize?' + q);
    assert.equal(r.status, 400, k); assert.equal(r.headers.get('location'), null, k); assert.match(r.headers.get('content-type'), /^text\/html/, k);
    assert.ok(!r.text.includes('pirate'), k + ' : valeur reçue jamais reprise');
  }
  assert.equal(dump(db), before);
});

test('adresse de retour locale : port libre, le reste à l’identique', async t => {
  clock(t);
  const { env } = rig(A), cid = await client(env, { redirect_uris: ['http://localhost/callback', 'http://127.0.0.1:3118/callback'] });
  const at = async redirect_uri => (await call(env, 'GET', '/oauth/authorize?' + demand(cid, { redirect_uri }))).status;
  for (const ok of ['http://localhost/callback', 'http://localhost:49152/callback', 'http://127.0.0.1:1/callback', 'http://127.0.0.1/callback']) assert.equal(await at(ok), 200, ok);
  for (const no of ['http://localhost:1/autre', 'http://localhost:1/callback?x=1', 'https://localhost:1/callback', 'http://[::1]:1/callback', 'http://localhost:1@pirate.test/callback', 'http://localhost:70000/callback', 'http://localhost.pirate.test:1/callback', 'http://127.0.0.2:1/callback', 'http://localhost:1/callback#x']) assert.equal(await at(no), 400, no);
});

// accord : appel de la page
const accept = (env, space, query, { headers = {}, body, ip } = {}) => call(env, 'POST', '/oauth/authorize', { ip: ip ?? `198.19.${++ipN >> 8}.${ipN & 255}`,
  headers: { origin: ISS, 'content-type': 'application/json', ...(space ? { authorization: 'Bearer ' + keyOf(space) } : {}), ...headers }, body: body ?? JSON.stringify({ request: query }) });

test('accord : code à usage unique vers l’adresse enregistrée, state et iss rendus, empreinte seule en base, au journal', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env, { redirect_uris: [CB, 'https://b.test/cb?a=1&b=%20'] });
  const r = await accept(env, A, demand(cid, { state: 'é&=#1' }), { headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(r.status, 200);
  const u = new URL(r.body.redirect);
  assert.equal(u.origin + u.pathname, CB);
  assert.deepEqual([...u.searchParams.keys()], ['code', 'state', 'iss']);
  assert.deepEqual([u.searchParams.get('state'), u.searchParams.get('iss')], ['é&=#1', ISS]);
  const code = u.searchParams.get('code');
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  const row = { ...db.prepare('SELECT * FROM csm_oauth_codes').get() };
  assert.match(row.grant_id, /^[0-9a-f]{16}$/);
  assert.deepEqual(row, { h: sha(code), grant_id: row.grant_id, client: cid, space: A, label: 'Claude', uri: CB, challenge: challengeOf(VERIFIER), resource: RES, scope: 'memory:read', exp: now + 10 * MIN, used: null, taken: null });
  assert.equal(db.prepare('SELECT used FROM csm_oauth_clients').get().used, null, 'client utilisé seulement une fois la connexion créée');
  await settle();
  assert.deepEqual(audits(db), [{ actor: 'compte', action: 'accès mémoire autorisé', space: A, detail: row.grant_id }]);
  assert.ok(!dump(db).includes(code) && !dump(db).includes(keyOf(A)), 'ni code ni clé en base');
  const b = await accept(env, A, demand(cid, { redirect_uri: 'https://b.test/cb?a=1&b=%20', state: undefined }));
  assert.match(b.body.redirect, /^https:\/\/b\.test\/cb\?a=1&b=%20&code=[\w-]{43}&iss=https%3A%2F%2Fsite\.test$/, 'requête d’origine intacte');
});

test('accord refusé : origine, type, corps, demande, clé inconnue, espace bloqué, option coupée ; aucun code, aucune redirection', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env), q = demand(cid);
  const s = async (...a) => { const r = await accept(env, ...a); assert.equal(r.headers.get('location'), null); assert.ok(!r.body?.redirect); return r.status; };
  for (const origin of ['https://pirate.test', 'null', INNER, 'https://claude.ai', ISS + ':444', '']) assert.equal(await s(A, q, { headers: { origin } }), 403, origin);
  const url = new URL(INNER + '/oauth/authorize');
  assert.equal((await oauthRoutes(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + keyOf(A) }, body: JSON.stringify({ request: q }) }), env, url, undefined, { spaceOf })).status, 403, 'origine absente');
  for (const site of ['cross-site', 'same-site', 'none']) assert.equal(await s(A, q, { headers: { 'sec-fetch-site': site } }), 403, site);
  assert.equal(await s(A, q, { headers: { 'content-type': 'text/plain' } }), 415);
  assert.equal(await s(A, q, { body: JSON.stringify({ request: q, x: 'y'.repeat(9000) }) }), 413);
  for (const body of ['{', 'null', '{}', '{"request":5}']) assert.equal(await s(A, q, { body }), 400, body);
  for (const over of [{ redirect_uri: 'https://pirate.test/cb' }, { code_challenge_method: 'plain' }, { client_id: 'cli_' + '0'.repeat(32) }, { resource: 'https://autre.test/' }]) assert.equal(await s(A, demand(cid, over)), 400, JSON.stringify(over));
  assert.equal(await s('', q), 401); assert.equal(await s('', q, { headers: { authorization: 'Bearer cle-inconnue-0123456789' } }), 401);
  assert.equal(await s(B, q), 409, 'option coupée');
  db.prepare("INSERT INTO csm_blocked (space, at, origin) VALUES (?, 1, 'compte')").run(A);
  assert.equal(await s(A, q), 403, 'espace bloqué');
  assert.equal(count(db, 'csm_oauth_codes'), 0);
  assert.equal(count(db, 'csm_devices'), 0);
  await settle(); assert.deepEqual(audits(db), []);
});

test('accord derrière un relais qui réécrit l’Origin en http : accepté si le navigateur certifie la même origine, sinon 403', async t => {
  clock(t); const { env } = rig(A), cid = await client(env), url = new URL('http://site.test/oauth/authorize');
  const send = async (origin, site, at = url) => (await oauthRoutes(new Request(at, { method: 'POST', body: JSON.stringify({ request: demand(cid) }),
    headers: { 'cf-connecting-ip': '192.0.2.1', 'content-type': 'application/json', authorization: 'Bearer ' + keyOf(A), origin, ...(site ? { 'sec-fetch-site': site } : {}) } }), env, at, undefined, { spaceOf })).status;
  assert.equal(await send('http://site.test', 'same-origin'), 200);
  for (const site of ['', 'cross-site', 'same-site', 'none']) assert.equal(await send('http://site.test', site), 403, site || 'sans certificat');
  for (const o of ['https://pirate.test', 'http://site.test.pirate.test', 'http://site.test:81', 'null']) assert.equal(await send(o, 'same-origin'), 403, o);
  assert.equal(await send('http://interne.test', 'same-origin', new URL(INNER + '/oauth/authorize')), 403, 'hôte servi autre que l’adresse publique');
});
test('accord : 5 codes en attente même en parallèle, 10 décisions par heure et par compte, 30 par adresse', async t => {
  clock(t);
  const { env, db } = rig(A, B), cid = await client(env), q = demand(cid);
  const rs = await Promise.all(Array.from({ length: 8 }, () => accept(env, A, q)));
  assert.deepEqual(rs.map(r => r.status).sort(), [200, 200, 200, 200, 200, 409, 409, 409]);
  assert.equal(count(db, 'csm_oauth_codes'), 5);
  assert.equal((await accept(env, B, q)).status, 200, 'autre compte libre');
  forward(10 * MIN + 1); // codes expirés : place rendue
  while ((await accept(env, A, q)).status === 200) assert.ok(count(db, 'csm_oauth_codes', `space = '${A}'`) <= 5);
  forward(10 * MIN + 1);
  const over = await accept(env, A, q);
  assert.equal(over.status, 429); assert.ok(Number(over.headers.get('retry-after')) >= 1);
  assert.ok(db.prepare("SELECT n FROM csm_memory_rate WHERE space = ? AND kind = 'oauth'").get(A).n > 10);
  for (let i = 0; i < 30; i++) assert.equal((await accept(env, '', q, { ip: '192.0.2.77' })).status, 401);
  assert.equal((await accept(env, B, q, { ip: '192.0.2.77' })).status, 429, 'clés essayées depuis une adresse');
});

// ---------------------------------------------------------------- échange du code (critère 2)
const form = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined)).toString();
const token = (env, fields, { headers = {}, body, p = '/oauth/token', ip = '198.51.100.1' } = {}) => call(env, 'POST', p, { ip, headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: body ?? form(fields) });
const codeFor = async (env, space, cid, over = {}) => { const r = await accept(env, space, demand(cid, over)); assert.equal(r.status, 200, r.text); return new URL(r.body.redirect).searchParams.get('code'); };
const exchange = (cid, code, over = {}) => ({ grant_type: 'authorization_code', client_id: cid, code, code_verifier: VERIFIER, redirect_uri: CB, resource: RES, ...over });
// connexion complète ; jetons gardés en mémoire du test
async function connect(env, space, { cid, over = {} } = {}) {
  cid ||= await client(env);
  const r = await token(env, exchange(cid, await codeFor(env, space, cid, over), { redirect_uri: over.redirect_uri || CB }));
  assert.equal(r.status, 200, r.body?.error);
  return { cid, access: r.body.access_token, refresh: r.body.refresh_token };
}
const alive = async (env, access) => (await mcp(env, access)).status;
const err = r => [r.status, r.body.error];

test('échange : accès d’une heure et renouvellement, empreintes seules en base, accès valable sur le MCP', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env), code = await codeFor(env, A, cid, { scope: 'memory:read offline_access' });
  const r = await token(env, { ...exchange(cid, code), client_secret: 'ignoré' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body), ['access_token', 'token_type', 'expires_in', 'refresh_token', 'scope']);
  assert.deepEqual([r.body.token_type, r.body.expires_in, r.body.scope], ['Bearer', 3600, 'memory:read offline_access']);
  assert.ok(/^mem_at_[0-9a-f]{64}$/.test(r.body.access_token) && /^mem_rt_[0-9a-f]{96}$/.test(r.body.refresh_token), 'formes des jetons');
  assert.deepEqual([r.headers.get('cache-control'), r.headers.get('pragma')], ['no-store', 'no-cache']);
  const g = db.prepare('SELECT * FROM csm_oauth_grants').get();
  assert.deepEqual([g.space, g.client, g.label, g.host, g.resource, g.created, g.access_exp, g.exp, g.access_seen, g.last_used], [A, cid, 'Claude', 'claude.ai', RES, now, now + HOUR, now + 30 * DAY, 0, null]);
  const all = dump(db);
  for (const v of [code, VERIFIER, r.body.access_token.slice(7), r.body.refresh_token.slice(7), r.body.refresh_token.slice(7, 39), r.body.refresh_token.slice(39)]) assert.ok(!all.includes(v), 'aucune valeur en base');
  assert.equal(await alive(env, r.body.access_token), 200);
  assert.equal(db.prepare('SELECT used FROM csm_oauth_clients').get().used, now);
  // adresse de retour et ressource facultatives (PKCE lie déjà la demande)
  const d = await token(env, exchange(cid, await codeFor(env, A, cid), { redirect_uri: undefined, resource: undefined }));
  assert.deepEqual([d.status, d.body.scope], [200, 'memory:read']);
});

test('échange refusé : aucune connexion, code non consommé par une preuve fausse', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env), other = await client(env), code = await codeFor(env, A, cid);
  const cases = [
    [{ code_verifier: 'w'.repeat(50) }, 'invalid_grant'], [{ code_verifier: challengeOf(VERIFIER) }, 'invalid_grant'], [{ code_verifier: undefined }, 'invalid_request'], [{ code_verifier: 'court' }, 'invalid_grant'],
    [{ client_id: other }, 'invalid_grant'], [{ client_id: 'cli_' + '0'.repeat(32) }, 'invalid_client'], [{ client_id: undefined }, 'invalid_request'],
    [{ redirect_uri: CB + '/' }, 'invalid_grant'], [{ redirect_uri: 'https://pirate.test/cb' }, 'invalid_grant'], [{ redirect_uri: '' }, 'invalid_grant'], [{ resource: 'https://autre.test/memory/mcp' }, 'invalid_target'],
    [{ code: undefined }, 'invalid_request'], [{ code: 'A'.repeat(43) }, 'invalid_grant'], [{ grant_type: 'password' }, 'unsupported_grant_type'], [{ grant_type: undefined }, 'invalid_request'],
  ];
  for (const [over, want] of cases) assert.deepEqual(err(await token(env, exchange(cid, code, over))), [400, want], JSON.stringify(Object.keys(over)) + want);
  const good = form(exchange(cid, code));
  assert.deepEqual(err(await token(env, null, { body: good + '&code=x' })), [400, 'invalid_request'], 'paramètre répété');
  assert.deepEqual(err(await token(env, null, { body: good, p: '/oauth/token?code=x' })), [400, 'invalid_request'], 'paramètres dans l’adresse');
  assert.equal((await token(env, null, { body: good, headers: { 'content-type': 'application/json' } })).status, 415);
  assert.equal((await token(env, null, { body: good + '&x=' + 'y'.repeat(9000) })).status, 413);
  assert.equal((await call(env, 'GET', '/oauth/token')).status, 405);
  assert.equal(count(db, 'csm_oauth_grants'), 0);
  assert.equal((await token(env, null, { body: good })).status, 200, 'toujours échangeable');
  const late = await codeFor(env, A, cid);
  forward(10 * MIN);
  assert.deepEqual(err(await token(env, exchange(cid, late))), [400, 'invalid_grant'], 'expiré');
  assert.equal(count(db, 'csm_oauth_grants'), 1);
});

test('échange : en parallèle un seul réussit ; rejoué ensuite, la connexion est révoquée', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env), code = await codeFor(env, A, cid);
  const rs = await Promise.all(Array.from({ length: 5 }, () => token(env, exchange(cid, code))));
  assert.equal(rs.filter(r => r.status === 200).length, 1);
  assert.ok(rs.filter(r => r.status !== 200).every(r => r.body.error === 'invalid_grant'));
  assert.equal(count(db, 'csm_oauth_grants'), 1);
  const won = rs.find(r => r.status === 200).body;
  assert.equal(await alive(env, won.access_token), 200);
  assert.deepEqual(err(await token(env, exchange(cid, code, { code_verifier: 'w'.repeat(50) }))), [400, 'invalid_grant']);
  assert.equal(await alive(env, won.access_token), 200, 'rejeu sans la preuve : sans effet');
  assert.deepEqual(err(await token(env, exchange(cid, code))), [400, 'invalid_grant']);
  assert.equal(await alive(env, won.access_token), 401);
  assert.equal(count(db, 'csm_oauth_grants'), 0);
  assert.equal(count(db, 'csm_memory_rate', "kind LIKE 'jeton:%'"), 0, 'compteur de la connexion retiré');
  await settle();
  const last = audits(db).at(-1);
  assert.deepEqual([last.actor, last.action, last.space], ['serveur', 'accès mémoire révoqué (code rejoué)', A]);
});

test('échange : option coupée ou espace supprimé entre-temps, espace bloqué, adresse publique changée → aucun jeton', async t => {
  clock(t);
  const { env, db } = rig(A), cid = await client(env);
  let code = await codeFor(env, A, cid);
  db.prepare("INSERT INTO csm_blocked (space, at, origin) VALUES (?, 1, 'compte')").run(A);
  assert.deepEqual(err(await token(env, exchange(cid, code))), [403, 'access_denied']);
  db.exec('DELETE FROM csm_blocked');
  assert.deepEqual(err(await token({ ...env, MEMORY_MCP_URL: 'https://autre.test/memory/mcp' }, exchange(cid, code, { resource: undefined }))), [400, 'invalid_grant']);
  db.exec('UPDATE csm_memory_opt SET enabled = 0');
  assert.deepEqual(err(await token(env, exchange(cid, code))), [400, 'invalid_grant']);
  db.exec('UPDATE csm_memory_opt SET enabled = 1');
  code = await codeFor(env, A, cid);
  const url = new URL(INNER + '/account/memory');
  await accountMemory(new Request(url, { method: 'POST', body: '{"on":false}' }), env, A, undefined, url);
  await accountMemory(new Request(url, { method: 'POST', body: '{"on":true}' }), env, A, undefined, url);
  assert.deepEqual(err(await token(env, exchange(cid, code))), [400, 'invalid_grant'], 'coupée puis rallumée');
  assert.equal(count(db, 'csm_oauth_grants'), 0);
});

// ---------------------------------------------------------------- plafond
test('plafond : à la onzième, la moins récente du même client, sinon du même hôte, est remplacée et journalisée ; sinon refus', async t => {
  clock(t);
  const { env, db } = rig(A, B), ids = () => db.prepare('SELECT id FROM csm_oauth_grants WHERE space = ? ORDER BY created, id').all(A).map(x => x.id);
  const fill = (n, o) => { for (let i = 0; i < n; i++) { const id = crypto.randomBytes(8).toString('hex'); db.prepare(`INSERT INTO csm_oauth_grants (id, space, client, label, host, resource, scope, created, last_used, access_h, access_exp, family_h, refresh_h, exp)
    VALUES (?, ?, ?, 'x', ?, ?, 'memory:read', ?, ?, ?, 1, ?, 'r', ?)`).run(id, o.space || A, o.client || 'autre-' + id, o.host, RES, now - 1000 + i, o.used?.[i] ?? null, 'a' + id, 'f' + id, now + DAY); (o.out || []).push(id); } };
  const cid = await client(env), same = [], mine = [];
  fill(7, { host: 'tiers.test' }); fill(2, { host: 'claude.ai', used: [now - 5, now - 9], out: same }); fill(1, { host: 'ailleurs.test', client: cid, used: [now - 1], out: mine });
  fill(10, { space: B, host: 'claude.ai' });
  await connect(env, A, { cid });
  assert.ok(!ids().includes(mine[0]), 'même client d’abord'); assert.equal(ids().length, 10);
  const c2 = await client(env); // autre client, même hôte : trois connexions de claude.ai, la moins récemment utilisée part
  await connect(env, A, { cid: c2 });
  assert.ok(!ids().includes(same[1]) && ids().includes(same[0])); assert.equal(ids().length, 10);
  await settle();
  const seen = audits(db).filter(x => x.action === 'accès mémoire remplacé (10 au plus)');
  assert.deepEqual(seen.map(x => [x.actor, x.space, x.detail]), [['serveur', A, mine[0]], ['serveur', A, same[1]]]);
  // aucun client ni hôte commun : refus dès l'accord, rien de remplacé
  const c3 = await client(env, { client_name: 'Autre', redirect_uris: ['https://nouveau.test/cb'] }), before = ids();
  const r = await accept(env, A, demand(c3, { redirect_uri: 'https://nouveau.test/cb' }));
  assert.equal(r.status, 409); assert.match(r.body.message, /10 applications/);
  assert.deepEqual(ids(), before);
  assert.equal(count(db, 'csm_oauth_grants', `space = '${B}'`), 10, 'autre compte intact');
});

test('plafond : atteint après l’accord → échange refusé sans dépasser ; applications locales remplacées par le même client seulement', async t => {
  clock(t);
  const { env, db } = rig(A), n = () => count(db, 'csm_oauth_grants');
  const local = ['http://localhost/cb'], c1 = await client(env, { redirect_uris: local }), c2 = await client(env, { redirect_uris: local });
  const at = { redirect_uri: 'http://localhost:4001/cb' };
  await connect(env, A, { cid: c1, over: at });
  const code = await codeFor(env, A, c2, { redirect_uri: 'http://localhost:4002/cb' });
  for (let i = 0; i < 9; i++) db.prepare(`INSERT INTO csm_oauth_grants (id, space, client, label, host, resource, scope, created, access_h, access_exp, family_h, refresh_h, exp) VALUES (?1, ?, 'z', 'x', 'localhost:4002', 'r', 's', 1, ?, 1, ?, 'r', ?)`.replace('?1', '?')).run('rempli-' + i, A, 'a' + i, 'f' + i, now + DAY);
  assert.deepEqual(err(await token(env, exchange(c2, code, { redirect_uri: 'http://localhost:4002/cb' }))), [400, 'invalid_grant'], 'hôte local commun : pas de remplacement');
  assert.equal(n(), 10);
  assert.deepEqual(err(await token(env, exchange(c1, await codeFor(env, A, c1, at), { redirect_uri: 'http://localhost:4003/cb' }))), [400, 'invalid_grant'], 'port différent de celui de la demande');
  await connect(env, A, { cid: c1, over: { redirect_uri: 'http://localhost:4009/cb' } });
  assert.equal(n(), 10); assert.equal(count(db, 'csm_oauth_grants', "id LIKE 'rempli-%'"), 9);
});

// ---------------------------------------------------------------- renouvellement (critère 3)
const renew = (env, c, refresh = c.refresh, over = {}) => token(env, { grant_type: 'refresh_token', client_id: c.cid, refresh_token: refresh, ...over });
const pair = r => [r.body.access_token, r.body.refresh_token];
const sameTokens = (a, b) => pair(a).join() === pair(b).join(); // jamais les valeurs dans un message d'échec

test('renouvellement : rotation, même famille, ancien accès toléré 5 minutes puis refusé, 30 jours à chaque fois', async t => {
  clock(t);
  const { env, db } = rig(A), c = await connect(env, A);
  forward(40 * MIN);
  const r = await renew(env, c, c.refresh, { scope: 'memory:read', resource: RES });
  assert.deepEqual([r.status, r.body.expires_in, r.body.token_type, r.body.scope], [200, 3600, 'Bearer', 'memory:read']);
  assert.ok(r.body.access_token !== c.access && r.body.refresh_token !== c.refresh && r.body.refresh_token.slice(0, 39) === c.refresh.slice(0, 39), 'nouveaux jetons, même famille');
  assert.deepEqual([await alive(env, c.access), await alive(env, r.body.access_token)], [200, 200]);
  const g = db.prepare('SELECT * FROM csm_oauth_grants').get();
  assert.deepEqual([g.exp, g.rotated, g.prev_at, g.access_seen], [now + 30 * DAY, now, now, 1]);
  assert.equal(db.prepare('SELECT used FROM csm_oauth_clients').get().used, now, 'client gardé tant qu’il sert');
  assert.ok(!pair(r).some(v => dump(db).includes(v.slice(7))), 'aucune valeur en base');
  forward(5 * MIN);
  assert.deepEqual([await alive(env, c.access), await alive(env, r.body.access_token)], [401, 200]);
  forward(55 * MIN);
  assert.equal(await alive(env, r.body.access_token), 401, 'accès expiré après une heure');
  forward(29 * DAY); const n = await renew(env, c, r.body.refresh_token); assert.equal(n.status, 200);
  forward(30 * DAY); assert.deepEqual(err(await renew(env, c, n.body.refresh_token)), [400, 'invalid_grant'], '30 jours sans usage');
});

test('renouvellement : l’ancien accès ne vit jamais plus longtemps que sa propre expiration', async t => {
  clock(t);
  const { env } = rig(A), c = await connect(env, A);
  forward(58 * MIN); await renew(env, c);
  assert.equal(await alive(env, c.access), 200);
  forward(2 * MIN); assert.equal(await alive(env, c.access), 401);
});

test('SEC-5 : jetons calculés depuis le renouvellement présenté lui-même ; la base et le secret du service ne suffisent pas', async t => {
  clock(t);
  const { env, db } = rig(A), c = await connect(env, A), id = db.prepare('SELECT id FROM csm_oauth_grants').get().id;
  const r = await renew(env, c), g = db.prepare('SELECT * FROM csm_oauth_grants').get();
  const key = Buffer.from(crypto.hkdfSync('sha256', env.MEMORY_SECRET, 'csm-oauth-rotation', 'v1', 32));
  const mac = (kind, from) => crypto.createHmac('sha256', key).update([kind, id, from, g.rotated].join('|')).digest('hex');
  assert.ok(pair(r).join() === ['mem_at_' + mac('at', c.refresh), c.refresh.slice(0, 39) + mac('rt', c.refresh)].join(), 'calcul attendu');
  for (const v of Object.values(g)) assert.ok('mem_at_' + mac('at', v) !== r.body.access_token, 'accès recalculable depuis la base et le secret');
  assert.ok(sameTokens(await renew(env, c), r), 'réponse répétée identique');
});

test('renouvellement : en parallèle ou répété dans la minute → même réponse, une seule rotation, temps restant réel', async t => {
  clock(t);
  const { env, db } = rig(A), c = await connect(env, A);
  const rs = await Promise.all(Array.from({ length: 5 }, () => renew(env, c)));
  assert.ok(rs.every(r => r.status === 200 && sameTokens(r, rs[0])), 'réponses identiques');
  assert.equal(await alive(env, rs[0].body.access_token), 200);
  const row = JSON.stringify(db.prepare('SELECT refresh_h, rotated, exp, prev_h FROM csm_oauth_grants').get());
  forward(59e3);
  const again = await renew(env, c);
  assert.ok(sameTokens(again, rs[0]), 'même réponse, accès déjà utilisé compris'); assert.equal(again.body.expires_in, 3541);
  assert.equal(JSON.stringify(db.prepare('SELECT refresh_h, rotated, exp, prev_h FROM csm_oauth_grants').get()), row, 'aucune nouvelle rotation');
});

test('renouvellement : réponse perdue (nouveaux jetons jamais utilisés) → nouvelle rotation, accès perdu annulé', async t => {
  clock(t);
  const { env } = rig(A), c = await connect(env, A), lost = await renew(env, c);
  forward(4 * HOUR);
  const rs = await Promise.all([renew(env, c), renew(env, c), renew(env, c)]);
  assert.ok(rs.every(r => r.status === 200 && sameTokens(r, rs[0])), 'en parallèle : même réponse');
  assert.ok(!sameTokens(rs[0], lost), 'autres jetons'); assert.equal(rs[0].body.expires_in, 3600);
  assert.equal(await alive(env, rs[0].body.access_token), 200);
  // le renouvellement perdu réapparaît : rejeu
  assert.deepEqual(err(await renew(env, c, lost.body.refresh_token)), [400, 'invalid_grant']);
  assert.equal(await alive(env, rs[0].body.access_token), 401);
  // accès perdu, encore dans son heure : annulé dès la nouvelle rotation
  const d = await connect(env, A), l2 = await renew(env, d);
  forward(2 * MIN); await renew(env, d);
  assert.equal(await alive(env, l2.body.access_token), 401);
});

test('renouvellement : courses entre lecture et écriture — perdante relue comme un doublon, accès utilisé entre-temps → rejeu, accès annulé refusé', async t => {
  clock(t);
  const { env } = rig(A);
  // action glissée juste avant la prochaine écriture (lot du renouvellement, ou marque du premier usage)
  const before = (name, match, act) => { const real = env.DB[name]; env.DB[name] = (...a) => {
    if (!match(...a)) return real(...a);
    env.DB[name] = real;
    if (name === 'batch') return act().then(() => real(...a));
    const st = real(...a); return { bind: (...b) => ({ run: async () => { await act(); return st.bind(...b).run(); } }) };
  }; };
  for (const wait of [0, 2 * MIN]) { // renouvellement en vigueur, puis réponse perdue
    const c = await connect(env, A);
    if (wait) { await renew(env, c); forward(wait); }
    let first; before('batch', () => true, async () => { forward(7); first = await renew(env, c); });
    const second = await renew(env, c);
    assert.ok(first.status === 200 && second.status === 200 && sameTokens(first, second), 'une seule rotation');
    assert.equal(await alive(env, second.body.access_token), 200);
  }
  const d = await connect(env, A), lost = await renew(env, d); forward(2 * MIN);
  before('batch', () => true, async () => { assert.equal(await alive(env, lost.body.access_token), 200); });
  assert.deepEqual(err(await renew(env, d)), [400, 'invalid_grant'], 'nouvel accès utilisé pendant la demande');
  assert.equal(await alive(env, lost.body.access_token), 401);
  const e = await connect(env, A), l2 = await renew(env, e); forward(2 * MIN);
  before('prepare', q => /SET access_seen = 1/.test(q), async () => { assert.equal((await renew(env, e)).status, 200); });
  assert.equal(await alive(env, l2.body.access_token), 401, 'accès annulé pendant son premier usage');
});

test('renouvellement : réponse perdue, 24 heures au plus depuis le remplacement, même en réessayant sans cesse', async t => {
  clock(t);
  const { env, db } = rig(A), c = await connect(env, A);
  await renew(env, c);
  for (let i = 0; i < 3; i++) { forward(7 * HOUR); assert.equal((await renew(env, c)).status, 200, `essai ${i + 1}`); }
  forward(3 * HOUR);
  assert.deepEqual(err(await renew(env, c)), [400, 'invalid_grant']);
  assert.equal(count(db, 'csm_oauth_grants'), 0);
});

test('renouvellement rejoué : nouvel accès déjà utilisé, jeton plus ancien ou forgé → connexion supprimée, au journal', async t => {
  clock(t);
  const { env, db } = rig(A);
  const gone = async (access, why) => {
    assert.equal(await alive(env, access), 401, why); assert.equal(count(db, 'csm_oauth_grants'), 0, why);
    await settle(); const last = audits(db).at(-1);
    assert.deepEqual([last.actor, last.action, last.space], ['serveur', 'accès mémoire révoqué (renouvellement rejoué)', A], why);
    db.exec('DELETE FROM csm_audit');
  };
  const c = await connect(env, A), n = await renew(env, c);
  assert.equal(await alive(env, n.body.access_token), 200);
  forward(MIN); assert.deepEqual(err(await renew(env, c)), [400, 'invalid_grant']);
  await gone(n.body.access_token, 'précédent après usage du nouveau');
  assert.deepEqual(err(await renew(env, c, n.body.refresh_token)), [400, 'invalid_grant'], 'le renouvellement en vigueur ne vaut plus rien');
  const d = await connect(env, A), d1r = await renew(env, d), d2 = await renew(env, d, d1r.body.refresh_token);
  assert.deepEqual(err(await renew(env, d)), [400, 'invalid_grant']); await gone(d2.body.access_token, 'plus ancien que le précédent, même dans la minute');
  const e = await connect(env, A);
  assert.deepEqual(err(await renew(env, e, e.refresh.slice(0, 39) + '0'.repeat(64))), [400, 'invalid_grant']); await gone(e.access, 'famille connue, fin forgée');
});

test('renouvellement refusé sans rien révoquer : autre client, famille inconnue, forme, ressource, espace bloqué, secret changé', async t => {
  clock(t);
  const { env, db } = rig(A), c = await connect(env, A), other = await client(env), before = JSON.stringify(db.prepare('SELECT * FROM csm_oauth_grants').all());
  assert.deepEqual(err(await renew(env, { cid: other }, c.refresh)), [400, 'invalid_grant']);
  assert.deepEqual(err(await renew(env, { cid: 'cli_' + '0'.repeat(32) }, c.refresh)), [400, 'invalid_client']);
  for (const v of ['mem_rt_' + '0'.repeat(96), 'x', c.access, c.refresh + '0', c.refresh.toUpperCase()]) assert.deepEqual(err(await renew(env, c, v)), [400, 'invalid_grant']);
  assert.deepEqual(err(await renew(env, c, undefined, { refresh_token: undefined })), [400, 'invalid_request']);
  assert.deepEqual(err(await renew(env, c, c.refresh, { resource: 'https://autre.test/' })), [400, 'invalid_target']);
  assert.deepEqual(err(await renew({ ...env, MEMORY_MCP_URL: 'https://autre.test/memory/mcp' }, c)), [400, 'invalid_grant']);
  db.prepare("INSERT INTO csm_blocked (space, at, origin) VALUES (?, 1, 'admin')").run(A);
  assert.deepEqual(err(await renew(env, c)), [403, 'access_denied']);
  db.exec('DELETE FROM csm_blocked');
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM csm_oauth_grants').all()), before);
  const n = await renew(env, c); assert.equal(n.status, 200);
  assert.deepEqual(err(await renew({ ...env, MEMORY_SECRET: 'z'.repeat(40) }, c)), [400, 'invalid_grant'], 'réponse impossible à recalculer');
  assert.equal(await alive(env, n.body.access_token), 200);
});

test('/oauth/token : 600 appels par heure et par adresse, puis 429', async t => {
  clock(t);
  const { env } = rig(A);
  for (let i = 0; i < 600; i++) assert.equal((await token(env, {})).status, 400);
  const r = await token(env, {});
  assert.deepEqual(err(r), [429, 'temporarily_unavailable']); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.equal((await token(env, {}, { ip: '198.51.100.2' })).status, 400);
});

// ---------------------------------------------------------------- usage de l'accès (critère 3)
test('accès OAuth : /memory/mcp seulement, dans l’espace de son titulaire, adresse et en-têtes forgés sans effet', async t => {
  const seen = [], svc = http.createServer((req, res) => { req.resume(); seen.push([req.headers['x-memory-space'], JSON.stringify(req.headers)]); res.writeHead(200, { 'content-type': 'application/json' }); res.end('[]'); });
  await new Promise(r => svc.listen(0, '127.0.0.1', r)); t.after(() => svc.close());
  clock(t);
  const { env, db } = rig(A, B); env.MEMORY_URL = `http://127.0.0.1:${svc.address().port}`;
  const a = await connect(env, A), b = await connect(env, B);
  const search = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'chercher', arguments: { q: 'x' } } };
  for (const [c, forged] of [[a, B], [b, A]]) assert.equal((await mcp(env, c.access, { body: search, p: '/memory/mcp?space=' + forged, headers: { 'x-memory-space': forged, 'x-csm-dev': 'abcdefabcdef', 'x-csm-user': 'intrus' } })).status, 200);
  assert.deepEqual(seen.map(x => x[0]), [A, B]);
  assert.ok(!seen.some(x => x[1].includes('mem_at_')), 'accès jamais transmis au service');
  assert.deepEqual([count(db, 'csm_devices'), count(db, 'csm_space_names')], [0, 0]);
  for (const [method, p] of [['POST', '/memory/search'], ['GET', '/memory/items/fiche-0001'], ['GET', '/memory/timeline/fiche-0001'], ['PUT', '/memory/items/fiche-0001'], ['GET', '/memory/items'], ['GET', '/memory/status']]) assert.equal((await mcp(env, a.access, { method, p, body: { q: 'x' } })).status, 403, `${method} ${p}`);
  assert.equal(seen.length, 2, 'rien relayé');
  for (const bad of [a.refresh, a.access + '0', a.access.slice(0, -1), a.access.toUpperCase()]) assert.equal(await alive(env, bad), 401);
  assert.equal(await alive({ ...env, MEMORY_MCP_URL: 'https://autre.test/memory/mcp' }, a.access), 401, 'adresse publique changée');
  db.prepare("INSERT INTO csm_blocked (space, at, origin) VALUES (?, 1, 'compte')").run(A);
  assert.deepEqual([await alive(env, a.access), await alive(env, b.access)], [403, 200], 'espace bloqué');
});

test('accès OAuth : 60 appels par minute et par connexion, rotation comprise ; 120 par compte avec les jetons ; dernier usage une fois par minute', async t => {
  clock(t);
  const { env, db } = rig(A), c = await connect(env, A), d = await connect(env, A), e = await connect(env, A);
  const last = () => db.prepare('SELECT last_used FROM csm_oauth_grants ORDER BY rowid LIMIT 1').get().last_used;
  let writes = 0; const prep = env.DB.prepare; env.DB.prepare = q => { if (/SET last_used/.test(q)) writes++; return prep(q); };
  for (let i = 0; i < 50; i++) assert.equal(await alive(env, c.access), 200);
  assert.deepEqual([writes, last()], [1, now]);
  const n = await renew(env, c);
  for (let i = 0; i < 10; i++) assert.equal(await alive(env, n.body.access_token), 200);
  const r = await mcp(env, n.body.access_token); assert.equal(r.status, 429); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  for (let i = 0; i < 60; i++) assert.equal(await alive(env, d.access), 200, `autre connexion ${i + 1}`);
  assert.equal(await alive(env, e.access), 429, 'compte : 120 en tout');
  forward(MIN); assert.equal(await alive(env, n.body.access_token), 200); assert.equal(last(), now);
});

test('accès ou renouvellement OAuth dans l’adresse : repéré', () => {
  for (const v of ['mem_at_' + 'a'.repeat(64), 'mem_rt_' + 'b'.repeat(96), 'mem_' + 'c'.repeat(64)]) for (const p of ['/memory/mcp?t=' + v, '/memory/items/' + v, '/memory/mcp?t=' + v.replace('_', '%5F')]) assert.ok(tokenInUrl(new URL(INNER + p)), 'forme ' + v.slice(0, 7));
});

// ---------------------------------------------------------------- Mon compte (critères 3 et 4)
const account = async (env, space, p, body) => { const url = new URL(INNER + '/account/memory' + p); const r = await accountMemory(new Request(url, { method: 'POST', body: JSON.stringify(body) }), env, space, undefined, url); return { status: r.status, body: await r.json() }; };
const card = (env, space) => memoryAccount(env, new URL(INNER + '/account'), space);
test('Mon compte : applications listées sans jeton ni empreinte ; révocation par le titulaire seul, immédiate, renouvellement compris', async t => {
  clock(t);
  const { env, db } = rig(A, B), c = await connect(env, A), d = await connect(env, A), b = await connect(env, B);
  await alive(env, c.access);
  const v = await card(env, A), row = db.prepare('SELECT * FROM csm_oauth_grants WHERE space = ? ORDER BY rowid LIMIT 1').get(A);
  assert.equal(v.apps.length, 2);
  assert.deepEqual(v.apps.find(x => x.id === row.id), { id: row.id, label: 'Claude', host: 'claude.ai', created: now, lastUsed: now, exp: now + 30 * DAY });
  assert.deepEqual(v.tokens, []);
  for (const k of ['access_h', 'refresh_h', 'family_h', 'client']) assert.ok(!JSON.stringify(v).includes(row[k]), k);
  assert.equal((await card(env, B)).apps.length, 1);
  assert.equal((await account(env, B, '/revoke', { id: row.id })).status, 404, 'autre compte');
  assert.equal(await alive(env, c.access), 200);
  assert.deepEqual((await account(env, A, '/revoke', { id: row.id })).body, { ok: true });
  assert.equal(await alive(env, c.access), 401);
  assert.deepEqual(err(await renew(env, c)), [400, 'invalid_grant']);
  assert.deepEqual([await alive(env, d.access), await alive(env, b.access)], [200, 200], 'les autres restent');
  assert.equal((await account(env, A, '/revoke', { id: row.id })).status, 404, 'déjà révoquée');
  assert.equal(count(db, 'csm_memory_rate', `kind = 'jeton:${row.id}'`), 0);
  await settle();
  assert.deepEqual(audits(db).filter(x => /révoqué/.test(x.action)), [{ actor: 'compte', action: 'accès mémoire révoqué', space: A, detail: row.id }]);
  // révoquée pendant la tolérance d'une rotation : ancien et nouvel accès tombent ensemble
  const n = await renew(env, d); await account(env, A, '/revoke', { id: (await card(env, A)).apps[0].id });
  assert.deepEqual([await alive(env, d.access), await alive(env, n.body.access_token)], [401, 401]);
  forward(31 * DAY); assert.deepEqual((await card(env, B)).apps, [], 'connexion expirée plus montrée');
});

test('option désactivée : connexions, codes et compteurs du compte effacés ; réactiver ne rend rien ; autre compte intact', async t => {
  clock(t);
  const { env, db } = rig(A, B), c = await connect(env, A), b = await connect(env, B), code = await codeFor(env, A, c.cid);
  await alive(env, c.access); await alive(env, b.access);
  assert.equal((await account(env, A, '/tokens', { label: 'Vibe' })).status, 200);
  await account(env, A, '', { on: false });
  assert.equal(await alive(env, c.access), 401);
  for (const [tb, n] of [['csm_oauth_grants', 0], ['csm_oauth_codes', 0], ['csm_memory_tokens', 0]]) assert.equal(count(db, tb, `space = '${A}'`), n, tb);
  assert.equal(count(db, 'csm_memory_rate', `space = '${A}' AND kind LIKE 'jeton:%'`), 0);
  await account(env, A, '', { on: true });
  assert.equal(await alive(env, c.access), 401); assert.deepEqual(err(await renew(env, c)), [400, 'invalid_grant']);
  assert.deepEqual(err(await token(env, exchange(c.cid, code))), [400, 'invalid_grant']);
  assert.equal(await alive(env, b.access), 200);
  await settle();
  assert.equal(audits(db).find(x => x.action === 'mémoire IA désactivée').detail, '1 jeton révoqué, 1 application déconnectée');
});
