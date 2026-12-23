// Tests du Worker de synchro sur un vrai runtime local (wrangler dev : D1 et Durable Objects locaux, dossier temporaire).
// CSM_TEST_STORE=s3 : mêmes tests avec le stockage de secours S3, contre un faux serveur S3 (test/s3-mock.mjs).
// CSM_TEST_GDRIVE=1 : passage « gdrive » : faux Google (test/google-mock.mjs) démarré, migration de la copie Drive
// appliquée et vérifiée, Worker lancé avec GDRIVE_TEST=1 vers le faux Google et des identifiants factices ; les tests
// propres à la copie Drive (ignorés dans les autres passages) tournent. Sans ce passage : fonction absente (404).
// GDRIVE_TEST / GDRIVE_TEST_BASE sont réservés aux tests (src/gdrive-config.js) : jamais dans wrangler.toml.
// CSM_TEST_MEMORY=1 : passage « memory » : vrai service mémoire (memory-server/server.js, vecteurs factices, dossier
// temporaire) lancé avant le Worker, MEMORY_URL et MEMORY_SECRET (factice) passés par --var ; tests de la mémoire IA
// lisible par le serveur (ignorés ailleurs). Sans ce passage : fonction absente (404).
// npm test (dans sync-worker/) ; aussi lancé par GitHub Actions avant chaque déploiement.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startS3Mock } from './s3-mock.mjs';
import { startTursoMock, openDb } from './turso-mock.mjs';
import { startGoogleMock } from './google-mock.mjs';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
// wrangler lancé par node directement : même commande sous Linux, macOS et Windows
const WRANGLER = process.execPath, W = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const PORT = 8800 + Math.floor(Math.random() * 500);
const U = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-worker-'));
let dev, s3, turso, tdb, google;
const devLog = [];
// CSM_TEST_DB=turso : métadonnées sur un faux serveur Turso (test/turso-mock.mjs) au lieu de D1
const TURSO = process.env.CSM_TEST_DB === 'turso', TFILE = path.join(STATE, 'turso.sqlite');
const GDRIVE = process.env.CSM_TEST_GDRIVE === '1', GDRIVE_MIGRATION = path.join('migrations', '2026-12-21-gdrive-copie.sql');
const GDRIVE_TABLES = ['csm_gdrive', 'csm_gdrive_files', 'csm_gdrive_states'];
// identifiants factices du faux Google (jamais de vrai secret)
const GDRIVE_CLIENT = { clientId: 'client-factice-test.apps.googleusercontent.com', clientSecret: 'secret-factice-test' };
const GDRIVE_KEY = Buffer.from('cle-factice-de-test-32-octets!!!').toString('base64');
const T = { skip: !GDRIVE }; // tests propres à la copie Drive
const MEMORY = process.env.CSM_TEST_MEMORY === '1', M = { skip: !MEMORY }; // tests propres à la mémoire IA serveur
const MEM_SECRET = 'secret-factice-memoire-worker-0123456789abcdef'; // jamais un vrai secret
const MEM_PORT = 9100 + Math.floor(Math.random() * 150), MEM = `http://127.0.0.1:${MEM_PORT}`;
const MEM_DATA = path.join(STATE, 'memoire');
const memSign = createRequire(import.meta.url)('../../memory-server/lib/sign.js');
let memSvc; const memLog = [];

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// empreinte d'un compte Google en base : HMAC du permissionId par GDRIVE_KEY
const acctOf = id => crypto.createHmac('sha256', GDRIVE_KEY).update('csm-gdrive-acct|' + id).digest('hex');
async function space() {
  const key = crypto.randomBytes(32).toString('hex'); // clé d'accès dérivée par l'app : 64 hex
  const r = await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': crypto.randomBytes(4).join('.') }, body: JSON.stringify({ auth: sha(key) }) });
  assert.equal(r.status, 200, 'espace créé');
  const H = { authorization: 'Bearer ' + key };
  const j = async (method, p, body) => {
    const res = await fetch(U + p, { method, headers: { ...H, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const putPart = (uid, ver, n, buf) => fetch(`${U}/transcripts/${uid}/${ver}/${n}`, { method: 'PUT', headers: H, body: buf });
  const getPart = (uid, ver, n) => fetch(`${U}/transcripts/${uid}/${ver}/${n}`, { headers: H });
  return { key, H, j, putPart, getPart };
}
// lecture synchrone de la base : bloque ce processus plusieurs secondes sur une machine lente. Une connexion gardée ouverte
// expire pendant ce temps ; la requête suivante laisse d'abord la boucle voir sa fermeture, au lieu de la réutiliser morte
let stalled = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (...a) => { if (stalled) { stalled = false; await new Promise(r => setTimeout(r, 50)); } return realFetch(...a); };
const readDb = cmd => TURSO ? (tdb || (tdb = openDb(TFILE))).prepare(cmd).all() : JSON.parse(execFileSync(WRANGLER, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--json', '--command', cmd], { cwd: DIR, encoding: 'utf8' }))[0].results;
const sql = cmd => { const rows = readDb(cmd); stalled = true; return rows; };
const usage = key => sql(`SELECT bytes FROM csm_usage WHERE space = '${sha(key)}'`)[0]?.bytes || 0;
// clé propre à une machine (3.128.0) : à envoyer dès qu'une machine de l'espace est coupée ou en cours d'effacement
async function deviceKey(s, dev) {
  const r = await fetch(U + '/device', { method: 'POST', headers: { ...s.H, 'x-csm-dev': dev } });
  assert.equal(r.status, 200);
  const h = { 'x-csm-dev': dev, 'x-csm-dev-key': (await r.json()).token };
  assert.equal((await fetch(U + '/usage', { headers: { ...s.H, ...h } })).status, 200);
  return h;
}
const V = c => c.repeat(32);
// backoffice (src/security.js) : mot de passe et secret TOTP de test
const ADMIN_PASS = 'mot-de-passe-admin-test', ADMIN_TOTP = 'JBSWY3DPEHPK3PXP', ADMIN_SALT = 'a1b2c3d4e5f6a7b8';
const ADMIN_HASH = `pbkdf2$1000$${ADMIN_SALT}$${crypto.pbkdf2Sync(ADMIN_PASS, Buffer.from(ADMIN_SALT, 'hex'), 1000, 32, 'sha256').toString('hex')}`;
const TOTP_ONLY = process.env.CSM_TEST_STORE === 's3';
function totpNow(secret = ADMIN_TOTP, t = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const ch of secret) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', key).update(msg).digest(), o = h[19] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// un code ne sert qu'une fois (3.128.0) : un pas neuf par connexion, trois pas étant valables à la fois
let lastStep = 0;
async function freshTotp() {
  const cur = () => Math.floor(Date.now() / 30000);
  lastStep = Math.max(lastStep + 1, cur() - 1);
  while (cur() + 1 < lastStep) await new Promise(r => setTimeout(r, 500));
  return totpNow(ADMIN_TOTP, lastStep * 30000);
}

// vrai service mémoire, lancé avant le Worker ; arrêté puis relancé par les essais de reprise
async function memUp() {
  memSvc = spawn(process.execPath, [path.join(DIR, '..', 'memory-server', 'server.js')], { env: { ...process.env, MEMORY_PORT: String(MEM_PORT), MEMORY_DATA: MEM_DATA, MEMORY_SECRET: MEM_SECRET, CSM_SEMANTIC_FAKE: '1', MEMORY_DISK_MB: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const st of [memSvc.stdout, memSvc.stderr]) st.on('data', d => memLog.push(String(d)));
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(MEM + '/health')).ok; } catch { await new Promise(r => setTimeout(r, 100)); } }
  if (!up) throw new Error('service mémoire muet :\n' + memLog.join(''));
}
const memDown = () => new Promise(r => { memSvc.once('exit', r); process.kill(memSvc.pid); });

before(async () => {
  execFileSync(WRANGLER, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--file', 'schema.sql'], { cwd: DIR, stdio: 'ignore' });
  if (TURSO) { const d = openDb(TFILE); d.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8')); d.close(); turso = await startTursoMock(TFILE, 'jeton-test'); }
  if (GDRIVE) {
    google = await startGoogleMock({ ...GDRIVE_CLIENT, redirectUris: [U + '/gdrive/callback'] });
    // migration datée appliquée à D1 locale (et au fichier Turso s'il sert), rejouable, puis tables vérifiées
    execFileSync(WRANGLER, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--file', GDRIVE_MIGRATION], { cwd: DIR, stdio: 'ignore' });
    const like = "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'csm_gdrive%' ORDER BY name";
    const d1 = JSON.parse(execFileSync(WRANGLER, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--json', '--command', like], { cwd: DIR, encoding: 'utf8' }))[0].results.map(r => r.name);
    const got = [['D1', d1]];
    if (TURSO) { const d = openDb(TFILE); d.exec(fs.readFileSync(path.join(DIR, GDRIVE_MIGRATION), 'utf8')); got.push(['Turso', d.prepare(like).all().map(r => r.name)]); d.close(); }
    for (const [where, t] of got) if (t.join() !== GDRIVE_TABLES.join()) throw new Error(`tables Drive absentes (${where}) : ${t.join(', ')}`);
  }
  // passage S3 : backoffice au code TOTP seul (sans ADMIN_PASSWORD_HASH)
  const vars = ['RELAY_STALE_MS:1500', 'STORE_EPOCH:test-epoch', `ADMIN_TOTP:${ADMIN_TOTP}`];
  if (!TOTP_ONLY) vars.push(`ADMIN_PASSWORD_HASH:${ADMIN_HASH}`);
  if (process.env.CSM_TEST_STORE !== 's3') vars.push('STORE:do'); // wrangler.toml peut viser S3 (production) : stockage choisi par le test
  if (TURSO) vars.push(`TURSO_URL:http://127.0.0.1:${turso.port}`, 'TURSO_TOKEN:jeton-test');
  if (GDRIVE) vars.push('GDRIVE_TEST:1', `GDRIVE_TEST_BASE:${google.base}`, `GDRIVE_CLIENT_SECRET:${GDRIVE_CLIENT.clientSecret}`, `GDRIVE_CLIENT_ID:${GDRIVE_CLIENT.clientId}`, `GDRIVE_KEY:${GDRIVE_KEY}`);
  // hors passage gdrive : identifiant public de wrangler.toml remplacé par rien (fonction absente, 404)
  else vars.push('GDRIVE_CLIENT_ID:');
  if (process.env.CSM_TEST_STORE === 's3') {
    s3 = await startS3Mock('csm-test');
    vars.push('STORE:s3', `S3_ENDPOINT:http://127.0.0.1:${s3.port}`, 'S3_BUCKET:csm-test', 'S3_REGION:test', 'S3_KEY_ID:id', 'S3_SECRET:secret');
  }
  if (MEMORY) {
    await memUp();
    vars.push(`MEMORY_URL:${MEM}`, `MEMORY_SECRET:${MEM_SECRET}`);
  }
  // sortie de wrangler dev capturée (aucun jeton du faux Google ne doit y paraître) ; CSM_TEST_LOG : copiée dans un fichier
  dev = spawn(WRANGLER, [W, 'dev', '--local', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', STATE, '--test-scheduled', ...vars.flatMap(v => ['--var', v]), '--show-interactive-dev-session=false'], { cwd: DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  const logFile = process.env.CSM_TEST_LOG ? fs.openSync(process.env.CSM_TEST_LOG, 'w') : null;
  for (const st of [dev.stdout, dev.stderr]) st.on('data', d => { devLog.push(String(d)); if (logFile !== null) fs.writeSync(logFile, d); });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(U + '/health')).ok) return; } catch { }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev ne répond pas');
});
after(async () => { dev?.kill(); if (memSvc && memSvc.exitCode === null) process.kill(memSvc.pid); s3?.close(); turso?.close(); tdb?.close(); await google?.close(); try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { } }); // Windows : fichiers encore verrouillés

test('conversation : envoi, relecture, nouvelle version, suppression de la session', async () => {
  const s = await space(), uid = 'sess-aaaaaa', blob = crypto.randomBytes(300000);
  for (const n of [0, 1]) assert.equal((await s.putPart(uid, V('a'), n, blob)).status, 200);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 3, updatedAt: 1 })).status, 409, 'morceau manquant');
  const ok = await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 2, size: 1, updatedAt: 1 });
  assert.equal(ok.body.applied, true);
  const listed = (await s.j('GET', '/transcripts')).body, list = listed.items;
  assert.equal(listed.epoch, 'test-epoch', 'époque du stockage annoncée (les apps renvoient tout quand elle change)');
  assert.equal(list[0].size, 600000, 'taille comptée par le serveur, pas celle annoncée');
  assert.ok(Buffer.from(await (await s.getPart(uid, V('a'), 1)).arrayBuffer()).equals(blob), 'morceau relu identique');
  assert.equal(usage(s.key), 600000);

  await s.putPart(uid, V('b'), 0, blob);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('b'), chunks: 1, updatedAt: 2 })).body.applied, true);
  assert.equal((await s.getPart(uid, V('a'), 0)).status, 404, 'ancienne version effacée du stockage');
  assert.equal(usage(s.key), 300000, 'place libérée');

  // version plus ancienne refusée : ses morceaux sont retirés
  await s.putPart(uid, V('c'), 0, blob);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('c'), chunks: 1, updatedAt: 1 })).body.applied, false);
  assert.equal((await s.getPart(uid, V('c'), 0)).status, 404);
  assert.equal(usage(s.key), 300000);

  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 5, deleted: true }] })).status, 200);
  assert.equal((await s.j('GET', '/transcripts')).body.items.length, 0);
  assert.equal((await s.getPart(uid, V('b'), 0)).status, 404, 'morceaux supprimés');
  assert.equal(usage(s.key), 0);
});

test('accès : clé inconnue refusée, espaces isolés, ancienne création de code retirée', async () => {
  const a = await space(), b = await space(), blob = crypto.randomBytes(1000);
  await a.putPart('sess-bbbbbb', V('d'), 0, blob);
  assert.equal((await b.getPart('sess-bbbbbb', V('d'), 0)).status, 404, 'un autre espace ne lit pas');
  assert.equal((await fetch(`${U}/transcripts`, { headers: { authorization: 'Bearer ' + 'z'.repeat(32) } })).status, 401);
  assert.equal((await fetch(U + '/spaces', { method: 'POST' })).status, 410);
  assert.equal((await fetch(`${U}/transcripts/..%2Fx/${V('d')}/0`, { headers: a.H })).status, 400, 'uid invalide');
});

test('accès : /spaces/link retiré (410, en-tête ni lu ni journalisé) ; un code brut n’ouvre plus aucun espace, même connu', async () => {
  const s = await space(), raw = 'code-brut-' + crypto.randomBytes(8).toString('hex'), sp = sha(raw);
  for (const m of ['POST', 'GET']) for (const k of [raw, s.key]) {
    const r = await fetch(U + '/spaces/link', { method: m, headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: m === 'POST' ? JSON.stringify({ auth: sha('x') }) : undefined });
    assert.equal(r.status, 410); assert.match((await r.json()).error, /mets à jour/);
  }
  // espace d'avant la 3.8 (empreinte du code brut), puis rattaché : la clé dérivée l'ouvre toujours, le code brut non
  const derived = crypto.randomBytes(32).toString('hex');
  sql(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${sp}', 1, 'x')`); sql(`INSERT INTO csm_auth (auth, space) VALUES ('${sha(derived)}', '${sp}')`); sql(`INSERT INTO csm_auth (auth, space) VALUES ('${sha(raw + 'b')}', '${sp}')`);
  await new Promise(r => setTimeout(r, 100));
  const get = k => fetch(U + '/sessions', { headers: { authorization: 'Bearer ' + k } });
  assert.equal((await get(derived)).status, 200); assert.equal((await get(raw)).status, 401); assert.equal((await get(raw + 'b')).status, 401);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM csm_auth WHERE auth = '${sha('x')}'`)[0].n, 0);
  await new Promise(r => setTimeout(r, 200)); assert.ok(!devLog.join('').includes(raw));
});

test('limites : morceaux en attente plafonnés, place comptée à la réception', async () => {
  const s = await space(), small = crypto.randomBytes(10);
  let last;
  for (let i = 0; i < 201; i++) last = await s.putPart('sess-' + String(i).padStart(6, '0'), V('e'), 0, small);
  assert.equal(last.status, 429, 'au-delà de 200 morceaux non validés');
  assert.equal(usage(s.key), 2000, 'les morceaux en attente comptent');
  // réécrire le même morceau ne compte pas deux fois
  await s.putPart('sess-000000', V('e'), 0, crypto.randomBytes(30));
  assert.equal(usage(s.key), 2020);
});

test('ménage nocturne : morceaux en attente depuis plus d’une heure retirés, place recalculée', async () => {
  const s = await space();
  await s.putPart('sess-cccccc', V('f'), 0, crypto.randomBytes(500));
  sql(`UPDATE csm_parts SET at = 0 WHERE space = '${sha(s.key)}'`);
  sql(`UPDATE csm_usage SET bytes = 99999 WHERE space = '${sha(s.key)}'`); // dérive simulée
  assert.equal((await fetch(U + '/__scheduled?cron=17+3+*+*+*')).status, 200);
  assert.equal((await s.getPart('sess-cccccc', V('f'), 0)).status, 404);
  assert.equal(usage(s.key), 0, 'recalculé depuis les morceaux présents');
});

test('sessions : pagination par 1000, plafond de lignes exact', async () => {
  const s = await space();
  for (let k = 0; k < 3; k++) {
    const items = Array.from({ length: 400 }, (_, i) => ({ uid: `row-${k}-${String(i).padStart(4, '0')}`, data: { i }, updatedAt: 1 }));
    assert.equal((await s.j('POST', '/sessions', { items })).status, 200);
  }
  const p1 = (await s.j('GET', '/sessions?since=0')).body;
  assert.equal(p1.items.length, 1000);
  assert.equal(p1.rev, p1.items.at(-1).rev, 'curseur = dernière ligne de la page');
  const p2 = (await s.j('GET', `/sessions?since=${p1.rev}`)).body;
  assert.equal(p2.items.length, 200, 'la suite arrive');
});

test('espace : place occupée, puis effacement complet (changement de code)', async () => {
  const s = await space(), blob = crypto.randomBytes(5000);
  await s.putPart('sess-dddddd', V('a'), 0, blob);
  await s.j('PUT', '/transcripts/sess-dddddd', { cid: 'c', ver: V('a'), chunks: 1, updatedAt: 1 });
  await s.j('POST', '/sessions', { items: [{ uid: 'sess-dddddd', data: {}, updatedAt: 1 }] });
  const u = (await s.j('GET', '/usage')).body;
  assert.deepEqual([u.bytes, u.sessions, u.transcripts], [5000, 1, 1]);
  assert.equal(u.max, (process.env.CSM_TEST_STORE === 's3' ? 1024 : 900) * 1024 * 1024, 'limite par espace, sous l’offre gratuite du stockage');
  assert.equal(u.store, process.env.CSM_TEST_STORE || 'do');
  assert.deepEqual(u.parts, { conversations: { n: 1, bytes: 5000 } }, 'détail par catégorie');
  const other = await space();
  await other.putPart('sess-eeeeee', V('a'), 0, blob);
  assert.equal((await s.j('DELETE', '/space')).status, 200);
  assert.equal((await s.j('GET', '/usage')).status, 401, 'ancien code refusé');
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_parts WHERE space = '${sha(s.key)}'`)[0].c, 0);
  assert.equal((await other.getPart('sess-eeeeee', V('a'), 0)).status, 200, 'les autres espaces ne bougent pas');
});

test('temps réel : les autres machines de l’espace sont prévenues, pas l’auteur ni les autres espaces', async () => {
  const s = await space(), other = await space();
  const cA = crypto.randomBytes(8).toString('hex'), cB = crypto.randomBytes(8).toString('hex');
  const live = (sp, c) => new Promise((res, rej) => {
    const ws = new WebSocket(U.replace('http', 'ws') + '/live', { headers: { ...sp.H, 'x-csm-client': c } });
    ws.got = 0; ws.onmessage = e => { if (e.data === 'changed') ws.got++; };
    ws.onopen = () => res(ws); ws.onerror = () => rej(new Error('connexion /live refusée'));
  });
  const a = await live(s, cA), b = await live(s, cB), o = await live(other, cA);
  const r = await fetch(U + '/sessions', { method: 'POST', headers: { ...s.H, 'content-type': 'application/json', 'x-csm-client': cA }, body: JSON.stringify({ items: [{ uid: 'live-aaaaaa', data: {}, updatedAt: 1 }] }) });
  assert.equal(r.status, 200);
  for (let i = 0; i < 50 && !b.got; i++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 300));
  assert.equal(b.got, 1, 'autre machine prévenue');
  assert.equal(a.got, 0, 'l’auteur ne l’est pas');
  assert.equal(o.got, 0, 'autre espace jamais prévenu');
  // rien d'appliqué (version plus ancienne) : personne n'est prévenu
  await fetch(U + '/sessions', { method: 'POST', headers: { ...s.H, 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ uid: 'live-aaaaaa', data: {}, updatedAt: 0 }] }) });
  await new Promise(r => setTimeout(r, 500));
  assert.equal(b.got, 1);
  await assert.rejects(live({ H: { authorization: 'Bearer ' + 'x'.repeat(32) } }, cB), /refusée/, 'code inconnu refusé');
  for (const w of [a, b, o]) w.close();
});

test('salons entre utilisateurs : création réservée à un espace, messages en direct et rattrapage, clé exigée, fermeture', async () => {
  const s = await space();
  const token = crypto.randomBytes(32).toString('hex');
  assert.equal((await fetch(U + '/salons', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: sha(token) }) })).status, 401, 'sans espace : refusé');
  const c = await s.j('POST', '/salons', { auth: sha(token) });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const id = c.body.id;
  const A = '0123456789abcdef', B = 'fedcba9876543210';
  const H = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const live = (m, after = 0, key = token) => new Promise((res, rej) => {
    const ws = new WebSocket(`${U.replace('http', 'ws')}/salon/live?id=${id}&m=${m}&after=${after}`, { headers: { authorization: 'Bearer ' + key } });
    ws.got = []; ws.onmessage = e => ws.got.push(JSON.parse(e.data));
    ws.onopen = () => res(ws); ws.onerror = () => rej(new Error('connexion refusée'));
  });
  const a = await live(A);
  const sent = await fetch(`${U}/salon/send?id=${id}&m=${B}`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'chiffre-1' }) });
  assert.equal(sent.status, 200);
  for (let i = 0; i < 50 && !a.got.length; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(a.got.map(x => [x.m, x.d]), [[B, 'chiffre-1']], 'reçu en direct');
  const seq = a.got[0].seq;
  // trame éphémère (activité) : relayée en direct, jamais gardée pour le rattrapage
  assert.equal((await fetch(`${U}/salon/send?id=${id}&m=${B}&e=1`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'activite' }) })).status, 200);
  for (let i = 0; i < 50 && a.got.length < 2; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(a.got.slice(1).map(x => [x.t, x.d]), [['eph', 'activite']]);
  a.got.length = 1;
  await fetch(`${U}/salon/send?id=${id}&m=${A}`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'chiffre-2' }) });
  const late = await live(B, seq); // arrivé hors connexion : rattrapé après « after »
  for (let i = 0; i < 50 && !late.got.length; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(late.got.map(x => x.d), ['chiffre-2']);
  await assert.rejects(live(A, 0, 'f'.repeat(64)), /refusée/, 'mauvaise clé');
  assert.equal((await fetch(`${U}/salon/send?id=${id}&m=${A}`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'x'.repeat(140000) }) })).status, 400, 'trop long');
  assert.equal((await fetch(`${U}/salon?id=${id}`, { method: 'DELETE', headers: H })).status, 200);
  assert.equal((await fetch(`${U}/salon/send?id=${id}&m=${A}`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'apres' }) })).status, 404, 'fermé');
  for (const w of [a, late]) w.close();
});

test('sécurité : effacement à distance d’une seule machine, espace bloqué, backoffice (mot de passe + TOTP, limite d’essais)', async () => {
  const s = await space();
  const A = 'aaaaaaaaaaaa', B = 'bbbbbbbbbbbb', keys = { [A]: await deviceKey(s, A), [B]: await deviceKey(s, B) };
  const as = (dev, method, p, body) => fetch(U + p, { method, headers: { ...s.H, 'content-type': 'application/json', ...keys[dev], 'x-csm-machine': encodeURIComponent(dev === A ? 'PC bureau' : 'Portable volé') }, body: body && JSON.stringify(body) });
  assert.equal((await as(A, 'GET', '/sessions')).status, 200);
  assert.equal((await as(B, 'GET', '/sessions')).status, 200);
  // 3.93 : nom choisi dans CSM (x-csm-user), montré dans le backoffice
  assert.equal((await fetch(U + '/sessions', { headers: { ...s.H, 'x-csm-dev': A, 'x-csm-user': encodeURIComponent('Alex é') } })).status, 200);
  const seen = await (await as(A, 'GET', '/wipe')).json();
  assert.deepEqual(seen.devices.map(d => d.name).sort(), ['PC bureau', 'Portable volé']);
  assert.equal((await as(A, 'POST', '/wipe', { dev: A })).status, 400, 'pas soi-même par cette voie');
  // depuis le PC : effacer le portable volé, et lui seul
  assert.equal((await as(A, 'POST', '/wipe', { dev: B })).status, 200);
  const w = await as(B, 'GET', '/sessions');
  assert.equal(w.status, 410);
  assert.equal((await w.json()).wipe, true);
  assert.equal((await as(A, 'GET', '/sessions')).status, 200, 'les autres machines ne sont pas touchées');
  assert.equal((await as(B, 'POST', '/wipe/done')).status, 200, 'confirmation d’effacement');
  assert.equal((await as(B, 'GET', '/sessions')).status, 403, 'ordre exécuté : plus de 410, mais la machine reste refusée (sa confirmation n’est qu’une déclaration)');
  // backoffice
  assert.equal((await fetch(U + '/admin')).status, 200);
  assert.equal((await fetch(U + '/admin/api/spaces')).status, 401, 'connexion requise');
  const login = (password, code, ip = '10.0.0.1') => fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ password, code }) });
  assert.equal((await login(ADMIN_PASS, '000000')).status, 401, 'mauvais code TOTP');
  if (TOTP_ONLY) assert.ok(!(await (await fetch(U + '/admin')).text()).includes('id="pwField">'), 'champ mot de passe caché');
  else assert.equal((await login('faux', totpNow())).status, 401, 'mauvais mot de passe');
  const ok = await login(TOTP_ONLY ? undefined : ADMIN_PASS, await freshTotp());
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  const adm = (p, body) => fetch(U + '/admin/api/' + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const sp = (await (await adm('spaces')).json()).spaces.find(x => x.space === sha(s.key));
  assert.ok(sp, 'espace listé');
  assert.equal(sp.user, 'Alex é', 'nom choisi dans CSM');
  assert.ok(sp.devices.some(d => d.dev === A));
  assert.ok(sp.wipes.find(x => x.dev === B)?.done, 'effacement du portable confirmé');
  assert.equal((await adm('block', { space: sp.space, blocked: true, reason: 'ordinateur volé' })).status, 200);
  const blocked = await as(A, 'GET', '/sessions');
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).blocked, true);
  assert.equal((await adm('wipe', { space: sp.space, dev: A })).status, 200, 'effacement depuis le backoffice');
  assert.equal((await as(A, 'GET', '/sessions')).status, 410, 'l’ordre passe avant le blocage');
  await as(A, 'POST', '/wipe/done');
  assert.equal((await adm('block', { space: sp.space, blocked: false })).status, 200);
  assert.equal((await as(A, 'GET', '/sessions')).status, 403, 'effacée : à réadmettre');
  assert.equal((await s.j('POST', '/account/forget', { dev: A })).status, 403, 'le code seul ne réadmet pas');
  const C = 'cccccccccccc', ask = await fetch(U + '/device', { method: 'POST', headers: { ...s.H, 'x-csm-dev': C } }), asked = await ask.json(), hC = { ...s.H, 'x-csm-dev': C, 'x-csm-dev-key': asked.token };
  assert.equal(asked.state, 'pending'); const wait = await fetch(U + '/sessions', { headers: hC }), { code } = await wait.json(); assert.equal(wait.status, 403);
  assert.equal((await adm('device', { space: sp.space, dev: C, approve: true, code })).status, 200, 'machine neuve approuvée par l’administrateur');
  assert.equal((await fetch(U + '/sessions', { headers: hC })).status, 200, 'débloqué');
  // trop d'essais : bloqué même avec le bon mot de passe
  for (let i = 0; i < 5; i++) await login('faux', '000000', '10.9.9.9');
  assert.equal((await login(ADMIN_PASS, totpNow(), '10.9.9.9')).status, 429);
});

// ---- audit synchro
test('suppression refusée (plus ancienne que la ligne en vigueur) : la conversation reste', async () => {
  const s = await space(), uid = 'sess-ffffff', blob = crypto.randomBytes(1000);
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 100 }] })).body.applied, 1);
  await s.putPart(uid, V('a'), 0, blob);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 1, updatedAt: 100 })).body.applied, true);
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 50, deleted: true }] })).body.applied, 0);
  assert.equal((await s.j('GET', '/transcripts')).body.items.length, 1, 'conversation gardée');
  assert.equal((await s.getPart(uid, V('a'), 0)).status, 200, 'morceaux gardés');
});

test('horloges : date à plus d’1 h dans le futur refusée ; une ligne déjà datée dans le futur peut être remplacée', async () => {
  const s = await space(), uid = 'sess-gggggg', far = Date.now() + 2 * 3600e3;
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: far }] })).body.applied, 0, 'session refusée');
  await s.putPart(uid, V('a'), 0, crypto.randomBytes(100));
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 1, updatedAt: far })).status, 400, 'conversation refusée');
  // ligne enregistrée avant cette règle (horloge en avance) : une écriture normale la remplace
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 1 }] })).body.applied, 1);
  sql(`UPDATE csm_sessions SET updatedAt = ${far * 10} WHERE space = '${sha(s.key)}' AND uid = '${uid}'`);
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: { x: 1 }, updatedAt: Date.now() }] })).body.applied, 1);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 1, updatedAt: Date.now() })).body.applied, true);
  sql(`UPDATE csm_transcripts SET updatedAt = ${far * 10} WHERE space = '${sha(s.key)}' AND uid = '${uid}'`);
  await s.putPart(uid, V('b'), 0, crypto.randomBytes(100));
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('b'), chunks: 1, updatedAt: Date.now() })).body.applied, true);
});

test('plafond de lignes : les suppressions ne comptent pas ; ménage : vieilles suppressions, versions périmées, conversations sans session', async () => {
  const s = await space(), sp = sha(s.key);
  // 5000 lignes supprimées + 2 en vigueur : passe (les suppressions ne comptent pas)
  for (let k = 0; k < 10; k++) {
    const items = Array.from({ length: 500 }, (_, i) => ({ uid: `del-${k}-${String(i).padStart(4, '0')}`, data: {}, updatedAt: 1, deleted: true }));
    assert.equal((await s.j('POST', '/sessions', { items })).status, 200);
  }
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid: 'vive-aaaaaa', data: {}, updatedAt: 1 }, { uid: 'vive-bbbbbb', data: {}, updatedAt: 1 }] })).status, 200);
  // version en vigueur + morceaux d'une ancienne version restés (ok = 1, plus d'une heure)
  await s.putPart('vive-aaaaaa', V('a'), 0, crypto.randomBytes(100));
  await s.j('PUT', '/transcripts/vive-aaaaaa', { cid: 'c', ver: V('a'), chunks: 1, updatedAt: 1 });
  sql(`INSERT INTO csm_parts (space, uid, ver, n, size, at, ok) VALUES ('${sp}', 'vive-aaaaaa', '${V('9')}', 0, 10, 0, 1)`);
  // conversation sans ligne de session ; mémoires (nm-, ob- : mémoire IA) jamais rattachée à une session : gardée
  for (const u of ['orphelin-aa', 'nm-memoire1', 'ob-memoireia1', 'sec-coffre0001']) {
    await s.putPart(u, V('c'), 0, crypto.randomBytes(100));
    await s.j('PUT', `/transcripts/${u}`, { cid: 'c', ver: V('c'), chunks: 1, updatedAt: 1 });
  }
  sql(`UPDATE csm_parts SET at = 0 WHERE space = '${sp}'`);
  assert.equal((await fetch(U + '/__scheduled?cron=17+3+*+*+*')).status, 200);
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_sessions WHERE space = '${sp}' AND deleted = 1`)[0].c, 0, 'suppressions de plus de 90 jours effacées');
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_parts WHERE space = '${sp}' AND ver = '${V('9')}'`)[0].c, 0, 'version périmée effacée');
  assert.equal((await s.getPart('vive-aaaaaa', V('a'), 0)).status, 200, 'version en vigueur gardée');
  const left = (await s.j('GET', '/transcripts')).body.items.map(x => x.uid).sort();
  assert.deepEqual(left, ['nm-memoire1', 'ob-memoireia1', 'sec-coffre0001', 'vive-aaaaaa'], 'conversation sans session effacée, mémoire gardée');
  assert.equal((await s.getPart('orphelin-aa', V('c'), 0)).status, 404);
});

test('ménage nocturne : un fichier du dossier partagé (fs-, jamais de session) reste sur le serveur', async () => {
  const s = await space(), uid = 'fs-' + crypto.randomBytes(16).toString('hex'), blob = crypto.randomBytes(80);
  assert.equal((await s.putPart(uid, V('d'), 0, blob)).status, 200);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'share', ver: V('d'), chunks: 1, updatedAt: Date.now() - 2 * 3600e3 })).body.applied, true);
  sql(`UPDATE csm_parts SET at = 0 WHERE space = '${sha(s.key)}'`);
  assert.equal((await fetch(U + '/__scheduled?cron=17+3+*+*+*')).status, 200);
  assert.deepEqual((await s.j('GET', '/transcripts')).body.items.map(x => x.uid), [uid], 'toujours listé');
  const r = await s.getPart(uid, V('d'), 0);
  assert.equal(r.status, 200);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(blob), 'toujours lisible');
});

// ---------------------------------------------------------------- pilotage à distance
const wsOpen = (p, headers = {}) => new Promise((resolve, reject) => {
  const ws = new WS(U.replace('http', 'ws') + p, { headers });
  const got = [];
  const closed = new Promise(r => ws.on('close', code => r(code)));
  ws.on('message', d => got.push(String(d)));
  ws.on('open', () => resolve({ ws, got, closed }));
  ws.on('error', reject);
});
import http from 'node:http';
import WS from 'ws';
// statut d'une demande d'ouverture de WebSocket (101 si acceptée)
const upgradeStatus = (p, headers = {}) => new Promise(resolve => {
  const r = http.request(U + p, { headers: { ...headers, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': crypto.randomBytes(16).toString('base64') } });
  r.on('response', res => { res.resume(); resolve(res.statusCode); });
  r.on('upgrade', (res, sock) => { sock.destroy(); resolve(101); });
  r.on('error', () => resolve(0));
  r.end();
});
const until = async (fn, ms = 5000) => { for (let i = 0; i < ms / 50; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } throw new Error('délai dépassé'); };

test('relais : trames entre pilote et hôte, hôte absent, plafond de pilotes', async () => {
  const s = await space(), dev = 'a1b2c3d4e5f6';
  const r0 = { status: await upgradeStatus(`/relay?role=pilot&to=${dev}&c=0011223344556677`, { ...s.H }) };
  assert.equal(r0.status, 404, 'hôte absent');
  assert.equal((await upgradeStatus(`/relay?role=host&dev=${dev}`, {  })), 401, 'sans clé : refusé');
  const host = await wsOpen(`/relay?role=host&dev=${dev}`, s.H);
  const pilot = await wsOpen(`/relay?role=pilot&to=${dev}&c=0011223344556677`, s.H);
  await until(() => host.got.find(x => JSON.parse(x).ev === 'open'));
  pilot.ws.send('trame-opaque-1');
  assert.equal(JSON.parse(await until(() => host.got.find(x => JSON.parse(x).d))).d, 'trame-opaque-1');
  host.ws.send(JSON.stringify({ c: '0011223344556677', d: 'réponse-opaque' }));
  assert.equal(await until(() => pilot.got[0]), 'réponse-opaque');
  // autre espace : ne voit pas cette machine
  const other = await space();
  assert.equal((await upgradeStatus(`/relay?role=pilot&to=${dev}&c=0011223344556699`, { ...other.H })), 404);
  const more = [];
  for (let i = 0; i < 3; i++) more.push(await wsOpen(`/relay?role=pilot&to=${dev}&c=00112233445566a${i}`, s.H));
  assert.equal((await upgradeStatus(`/relay?role=pilot&to=${dev}&c=00112233445566b0`, { ...s.H })), 429, '4 pilotes au plus');
  // l'hôte coupe un pilote, puis se déconnecte : les pilotes sont fermés
  host.ws.send(JSON.stringify({ c: '0011223344556677', ev: 'close' }));
  assert.equal(await pilot.closed, 4000);
  host.ws.close();
  assert.equal(await more[0].closed, 4404);
});

test('relais : hôte muet (veille, réseau perdu) vu hors ligne, connexion la plus récente choisie', async () => {
  const s = await space(), dev = 'c1b2c3d4e5f6';
  const old = await wsOpen(`/relay?role=host&dev=${dev}`, s.H);
  old.ws.send('ping');
  await until(() => old.got.includes('pong'));
  await new Promise(r => setTimeout(r, 2000)); // plus de ping : connexion morte pour le relais
  assert.equal(await upgradeStatus(`/relay?role=pilot&to=${dev}&c=1011223344556677`, { ...s.H }), 404, 'machine endormie : hors ligne tout de suite');
  // la machine se reconnecte : le pilote la joint
  const host = await wsOpen(`/relay?role=host&dev=${dev}`, s.H);
  host.ws.send('ping');
  const pilot = await wsOpen(`/relay?role=pilot&to=${dev}&c=1011223344556678`, s.H);
  await until(() => host.got.find(x => x !== 'pong' && JSON.parse(x).ev === 'open'));
  pilot.ws.send('trame');
  assert.equal(JSON.parse(await until(() => host.got.find(x => x !== 'pong' && JSON.parse(x).d))).d, 'trame');
  host.ws.close();
});
test('web : accès par mot de passe, limite d’essais, nouveau mot de passe déconnecte', async () => {
  const s = await space(), dev = 'b1b2c3d4e5f6', w = crypto.randomBytes(16).toString('hex');
  const proof = crypto.randomBytes(32), verifier = crypto.createHash('sha256').update(proof).digest('hex');
  assert.equal((await s.j('PUT', '/web-access', { w, dev, salt: 'c2Vs', iter: 600000, verifier, envelope: 'ZW52' })).status, 200);
  assert.deepEqual((await (await fetch(`${U}/web/info?w=${w}`)).json()), { salt: 'c2Vs', iter: 600000 });
  const unlock = p => fetch(`${U}/web/unlock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ w, proof: p }) });
  const host = await wsOpen(`/relay?role=host&dev=${dev}`, s.H);
  const ok = await (await unlock(proof.toString('hex'))).json();
  assert.equal(ok.envelope, 'ZW52'); assert.match(ok.ticket, /^[0-9a-f]{48}$/);
  const pilot = await wsOpen(`/web/relay?w=${w}&c=00aa11bb22cc33dd&ticket=${ok.ticket}`);
  const opened = JSON.parse(await until(() => host.got.find(x => JSON.parse(x).ev === 'open')));
  assert.equal(opened.web, true);
  assert.equal((await upgradeStatus(`/web/relay?w=${w}&c=00aa11bb22cc33de&ticket=${ok.ticket}`, {  })), 401, 'ticket à usage unique');
  // nouveau mot de passe : le pilote web de l'ancienne génération est déconnecté
  await s.j('PUT', '/web-access', { w, dev, salt: 'c2Vs', iter: 600000, verifier, envelope: 'ZW52' });
  assert.equal(await pilot.closed, 4403);
  // 10 mauvais essais dans l'heure : bloqué, même avec la bonne preuve
  for (let i = 0; i < 10; i++) assert.equal((await unlock(crypto.randomBytes(32).toString('hex'))).status, 403);
  assert.equal((await unlock(proof.toString('hex'))).status, 429);
  // un autre espace ne peut pas reprendre ce lien
  assert.equal((await (await space()).j('PUT', '/web-access', { w, dev, salt: 'c2Vs', iter: 600000, verifier, envelope: 'ZW52' })).status, 409);
  host.ws.close();
});

test('web : chargeur servi avec sa politique de sécurité, chiffrement identique à celui de l’app', async () => {
  const r = await fetch(`${U}/web`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  // interface de la machine pilotée isolée : essai complet dans test/web-e2e.js (Chrome)
  assert.match(r.headers.get('content-security-policy'), /frame-src 'none'/);
  const html = await r.text(), box = /<iframe id="app"[^>]* sandbox="([^"]+)"/.exec(html)?.[1].split(' ') || [];
  assert.ok(box.includes('allow-scripts') && !box.some(x => /same-origin|top-navigation/.test(x)), box.join(' '));
  assert.match(html, /default-src 'none'; script-src 'unsafe-inline';[^"]*connect-src 'none'/);
  assert.doesNotMatch(html, /window\.csmTunnel|parent\.csmTunnel/);
  assert.match(html, /csmRemoteCrypto/);
  const js = await (await fetch(`${U}/web/remote-crypto.js`)).text();
  assert.equal(js, fs.readFileSync(path.join(DIR, '..', 'public', 'remote-crypto.js'), 'utf8'), 'web/remote-crypto.txt = public/remote-crypto.js (copier après un changement)');
});

// ---- 3.94 : page Mon compte, machine coupée, journal, place propre, salons et nettoyage dans le backoffice
test('Mon compte et backoffice étendu : machine coupée, blocage par l’utilisateur, journal, place, salons, nettoyage', async () => {
  const s = await space();
  const A = 'cccccccccccc', B = 'dddddddddddd', keys = { [A]: await deviceKey(s, A), [B]: { 'x-csm-dev': B } }; // B : version sans clé de machine
  const as = (dev, method, p, body, ver = '3.94.0') => fetch(U + p, { method, headers: { ...s.H, 'content-type': 'application/json', ...keys[dev], 'x-csm-version': ver, 'x-csm-machine': encodeURIComponent(dev === A ? 'Bureau' : 'Portable') }, body: body && JSON.stringify(body) });
  // page Mon compte : clé seule, sans machine ; rétablir ou annuler : depuis la machine à clé (Réglages › Sécurité)
  const acc = async (p, body) => { if (!body || body.blocked !== false && !body.cancel || !body.dev) return s.j(body ? 'POST' : 'GET', '/account' + p, body); const r = await as(A, 'POST', '/account' + p, body); return { status: r.status, body: await r.json().catch(() => null) }; };
  assert.equal((await as(A, 'GET', '/sessions')).status, 200);
  assert.equal((await as(B, 'GET', '/sessions', undefined, '3.93.4')).status, 200);
  await new Promise(r => setTimeout(r, 300)); // machines notées après la réponse
  // page servie, autonome
  const page = await fetch(U + '/compte');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.doesNotMatch(await page.text(), /<script src=|https:\/\/cdn/, 'aucune ressource externe');
  let me = (await acc('')).body;
  assert.deepEqual(me.devices.map(d => d.ver).sort(), ['3.93.4', '3.94.0'], 'version de chaque machine');
  assert.ok(me.max > 0 && me.blocked === null);
  assert.ok(me.log.some(l => l.action === 'nouvelle machine'), 'machines nouvelles journalisées');
  // couper l'accès d'une seule machine
  assert.equal((await acc('/device', { dev: B, blocked: true })).status, 200);
  const cut = await as(B, 'GET', '/sessions');
  assert.equal(cut.status, 403);
  assert.deepEqual([(await cut.json()).device, (await as(A, 'GET', '/sessions')).status], [true, 200], 'l’autre machine continue');
  assert.equal((await acc('/device', { dev: B, blocked: false })).status, 200);
  assert.equal((await as(B, 'GET', '/sessions')).status, 200, 'accès rétabli');
  // effacement demandé puis annulé depuis la page
  assert.equal((await acc('/wipe', { dev: B })).status, 403, 'effacer : pas au code seul dans un compte à clés');
  assert.equal((await as(A, 'POST', '/account/wipe', { dev: B })).status, 200, 'depuis une machine reconnue');
  assert.equal((await as(B, 'GET', '/sessions')).status, 410);
  assert.equal((await acc('/wipe', { dev: B, cancel: true })).status, 200);
  assert.equal((await as(B, 'GET', '/sessions')).status, 200);
  // l'utilisateur bloque tout son espace : la page reste accessible, il débloque lui-même
  assert.equal((await acc('/block', { blocked: true })).status, 200);
  const blocked = await as(A, 'GET', '/sessions');
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).by, 'compte');
  me = (await acc('')).body;
  assert.equal(me.blocked.by, 'compte', 'page accessible malgré le blocage');
  assert.equal((await acc('/block', { blocked: false })).status, 200);
  assert.equal((await as(A, 'GET', '/sessions')).status, 200);

  // backoffice
  const ip = '10.7.7.' + (TOTP_ONLY ? 2 : 1);
  const ok = await fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ password: TOTP_ONLY ? undefined : ADMIN_PASS, code: await freshTotp() }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  const adm = async (p, body) => { const r = await fetch(U + '/admin/api/' + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const sp = sha(s.key);
  // blocage de l'administrateur : l'utilisateur ne peut pas le lever
  assert.equal((await adm('block', { space: sp, blocked: true, reason: 'test' })).status, 200);
  assert.equal((await acc('/block', { blocked: false })).status, 403, 'blocage de l’administrateur : pas levé depuis la page');
  assert.equal((await acc('')).body.blocked.by, 'admin');
  assert.equal((await adm('block', { space: sp, blocked: false })).status, 200);
  // machine coupée par l'administrateur : l'utilisateur ne la rétablit pas
  assert.equal((await adm('device', { space: sp, dev: B, blocked: true })).status, 200);
  assert.equal((await acc('/device', { dev: B, blocked: false })).status, 403);
  assert.equal((await adm('device', { space: sp, dev: B, blocked: false })).status, 200);
  assert.equal((await as(B, 'GET', '/sessions')).status, 200);
  // place propre à l'espace
  assert.equal((await adm('quota', { space: sp, mb: 1 })).status, 200);
  assert.equal((await s.j('GET', '/usage')).body.max, 1048576);
  assert.equal((await s.putPart('sess-quota', V('e'), 0, crypto.randomBytes(1048576 + 1))).status, 413, 'au-delà de la place propre');
  assert.equal((await adm('quota', { space: sp, mb: null })).status, 200);
  assert.ok((await s.j('GET', '/usage')).body.max > 1048576, 'place par défaut rétablie');
  // liste : version, plus récente connue, place par défaut
  const list = (await adm('spaces')).body;
  const mine = list.spaces.find(x => x.space === sp);
  assert.equal(list.latest, '3.94.0');
  assert.ok(list.defaultMax > 0);
  assert.equal(mine.devices.find(d => d.dev === B).ver, '3.94.0', 'version mise à jour (B est repassée en 3.94.0)');
  // journal
  const log = (await adm('audit')).body.items;
  for (const a of ['connexion', 'machine coupée', 'espace bloqué', 'place maximale', 'effacement annulé']) assert.ok(log.some(l => l.action === a), 'journal : ' + a);
  assert.ok(log.find(l => l.action === 'connexion').ip, 'adresse notée');
  // salons : listés, fermés par l'administrateur
  const c = await s.j('POST', '/salons', { auth: sha('jeton-salon-' + crypto.randomBytes(8).toString('hex')) });
  assert.equal(c.status, 200);
  const salons = (await adm('salons')).body;
  const sal = salons.salons.find(x => x.id === c.body.id);
  assert.ok(sal && sal.space === sp && sal.closed === false, 'salon listé avec son créateur');
  assert.equal((await adm('salon-close', { id: c.body.id })).status, 200);
  assert.equal((await adm('salons')).body.salons.find(x => x.id === c.body.id).closed, true);
  // nettoyage : un espace actif n'est jamais effacé, même demandé
  const inact = (await adm('inactive?days=30')).body;
  assert.ok(!inact.spaces.some(x => x.space === sp), 'espace actif absent des inactifs');
  assert.equal((await adm('purge', { spaces: [sp], days: 30 })).body.deleted, 0);
  assert.equal((await as(A, 'GET', '/sessions')).status, 200);
});

// ---- 3.95 : page Mon compte complétée
test('Mon compte (3.95) : place par catégorie, machines renommées et retirées, liens web révoqués, salons, export, suppression de l’espace', async () => {
  const s = await space();
  const A = 'eeeeeeeeeeee', B = 'ffffffffffff';
  const as = (dev, method, p, body, ver = '3.95.0') => fetch(U + p, { method, headers: { ...s.H, 'content-type': 'application/json', 'x-csm-dev': dev, 'x-csm-version': ver, 'x-csm-machine': encodeURIComponent(dev === A ? 'Fixe' : 'Vieux portable') }, body: body && JSON.stringify(body) });
  const acc = (p, body) => s.j(body ? 'POST' : 'GET', '/account' + p, body);
  assert.equal((await as(A, 'GET', '/sessions')).status, 200);
  assert.equal((await as(B, 'GET', '/sessions', undefined, '3.90.0')).status, 200);
  await new Promise(r => setTimeout(r, 300));
  // place par catégorie (mêmes chiffres que /usage des apps)
  const blob = crypto.randomBytes(2000);
  await s.putPart('cf-reglages', V('a'), 0, blob);
  assert.equal((await s.j('PUT', '/transcripts/cf-reglages', { cid: 'c', ver: V('a'), chunks: 1, size: 1, updatedAt: 1 })).body.applied, true);
  let me = (await acc('')).body;
  assert.equal(me.parts.config.bytes, 2000);
  assert.deepEqual(me.parts, (await s.j('GET', '/usage')).body.parts, '/usage inchangé');
  assert.ok(!newerThan(me.latest, '3.95.0') && me.latest, 'version la plus récente connue');
  // renommer : affiché partout (page, app, journal), vide = nom d'origine
  assert.equal((await acc('/device-name', { dev: B, name: 'Portable de Sara' })).status, 200);
  me = (await acc('')).body;
  assert.equal(me.devices.find(d => d.dev === B).label, 'Portable de Sara');
  assert.equal((await (await as(A, 'GET', '/wipe')).json()).devices.find(d => d.dev === B).name, 'Portable de Sara', 'nom vu par l’app');
  await as(B, 'GET', '/sessions'); // l'app renvoie son nom d'origine : le libellé reste
  assert.equal((await acc('')).body.devices.find(d => d.dev === B).label, 'Portable de Sara');
  // retirer de la liste ; un accès coupé reste coupé
  assert.equal((await acc('/device', { dev: B, blocked: true })).status, 200);
  assert.equal((await acc('/forget', { dev: B })).status, 200);
  me = (await acc('')).body;
  assert.ok(!me.devices.some(d => d.dev === B), 'retirée');
  assert.equal((await as(B, 'GET', '/sessions')).status, 403, 'toujours coupée');
  assert.equal((await acc('/device', { dev: B, blocked: false })).status, 200);
  // lien d'accès web : listé (sans secret), révoqué depuis la page
  const w = crypto.randomBytes(16).toString('hex');
  assert.equal((await s.j('PUT', '/web-access', { w, dev: A, salt: 'c2Vs', iter: 600000, verifier: sha('v'), envelope: 'ZW52' })).status, 200);
  me = (await acc('')).body;
  assert.deepEqual(Object.keys(me.web[0]).sort(), ['dev', 'failsRecent', 'updatedAt', 'w'], 'ni vérificateur ni enveloppe');
  assert.equal((await fetch(`${U}/web/info?w=${w}`)).status, 200);
  assert.equal((await acc('/web', { w })).status, 200);
  assert.equal((await fetch(`${U}/web/info?w=${w}`)).status, 404, 'lien mort');
  assert.equal((await acc('/web', { w })).status, 404);
  // mes salons : listés, fermés ; pas ceux d'un autre espace
  const c = await s.j('POST', '/salons', { auth: sha('salon-' + crypto.randomBytes(6).toString('hex')) });
  const other = await (await space()).j('POST', '/salons', { auth: sha('autre-' + crypto.randomBytes(6).toString('hex')) });
  assert.equal((await acc('')).body.salons, 1);
  const mine = (await acc('/salons')).body.salons;
  assert.deepEqual(mine.map(x => [x.id, x.closed]), [[c.body.id, false]]);
  assert.equal((await acc('/salon-close', { id: other.body.id })).status, 404, 'salon d’un autre espace');
  assert.equal((await acc('/salon-close', { id: c.body.id })).status, 200);
  assert.equal((await acc('/salons')).body.salons[0].closed, true);
  // export de l'activité
  const log = (await acc('/log')).body.items;
  for (const a of ['machine renommée', 'machine retirée de la liste', 'accès web révoqué', 'salon fermé']) assert.ok(log.some(l => l.action === a), 'activité : ' + a);
  // suppression de l'espace : confirmation exigée, puis tout disparaît, code refusé
  assert.equal((await acc('/delete-space', { confirm: 'oui' })).status, 400);
  assert.equal((await acc('/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal((await acc('')).status, 401, 'code refusé');
  assert.equal((await as(A, 'GET', '/sessions')).status, 401);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM csm_transcripts WHERE space = '${sha(s.key)}'`)[0].n, 0, 'données en ligne effacées');
});
function newerThan(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }

// ---- 3.96 : codes de contact courts (Collaboration)
test('codes de contact courts : dépôt par un espace, lecture une seule fois, essais limités', async () => {
  const s = await space();
  const h = sha('code-' + crypto.randomBytes(8).toString('hex')), blob = crypto.randomBytes(120).toString('base64url');
  assert.equal((await fetch(U + '/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ h, blob }) })).status, 401, 'dépôt réservé à un espace');
  assert.equal((await s.j('POST', '/invites', { h: 'pas-hex', blob })).status, 400);
  assert.equal((await s.j('POST', '/invites', { h, blob })).status, 200);
  const get = (hh, ip = '10.8.8.8') => fetch(`${U}/invites?h=${hh}`, { headers: { 'cf-connecting-ip': ip } });
  const r = await get(h);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).blob, blob, 'invitation rendue telle quelle (chiffrée par l’app)');
  assert.equal((await get(h)).status, 404, 'usage unique');
  // essais manqués limités par adresse
  for (let i = 0; i < 30; i++) await get(sha('x' + i), '10.8.8.9');
  assert.equal((await get(sha('y'), '10.8.8.9')).status, 429);
});

// ---- 3.97 : fichiers entre contacts (morceaux chiffrés par les apps, gardés 24 h)
test('salons : fichiers chiffrés déposés, lus par l’autre membre, protégés, effacés', async () => {
  const s = await space();
  const token = crypto.randomBytes(32).toString('hex');
  const id = (await s.j('POST', '/salons', { auth: sha(token) })).body.id;
  const A = '0123456789abcdef', B = 'fedcba9876543210', f = crypto.randomBytes(16).toString('hex');
  const auth = { authorization: 'Bearer ' + token };
  const url = (m, n, ff = f) => `${U}/salon/file?id=${id}&m=${m}&f=${ff}&n=${n}`;
  const c0 = crypto.randomBytes(1024 * 1024), c1 = crypto.randomBytes(5000);
  assert.equal((await fetch(url(A, 0), { method: 'PUT', headers: auth, body: c0 })).status, 200);
  assert.equal((await fetch(url(A, 1), { method: 'PUT', headers: auth, body: c1 })).status, 200);
  assert.equal((await fetch(url(B, 2), { method: 'PUT', headers: auth, body: c1 })).status, 403, 'fichier d’un autre membre');
  assert.equal((await fetch(url(A, 3), { method: 'PUT', headers: auth, body: crypto.randomBytes(1024 * 1024 + 100) })).status, 413, 'morceau trop gros');
  assert.equal((await fetch(url(B, 0), { headers: { authorization: 'Bearer ' + 'f'.repeat(64) } })).status, 401, 'clé du salon exigée');
  const got = Buffer.from(await (await fetch(url(B, 0), { headers: auth })).arrayBuffer());
  assert.ok(got.equals(c0), 'morceau relu tel quel');
  assert.equal((await fetch(`${U}/salon/file?id=${id}&m=${B}&f=${f}`, { method: 'DELETE', headers: auth })).status, 200);
  assert.equal((await fetch(url(B, 1), { headers: auth })).status, 404, 'effacé');
});

// ---- 3.99 : accès web créé depuis la page Mon compte (demande chiffrée par le code, prise par la machine)
test('Mon compte : accès web demandé pour une machine, prévenue en direct, résultat visible, espaces isolés', async () => {
  const s = await space(), other = await space();
  const A = 'eeeeeeeeeeee';
  assert.equal((await fetch(U + '/sessions', { headers: { ...s.H, 'x-csm-dev': A } })).status, 200);
  await new Promise(r => setTimeout(r, 300)); // machine notée après la réponse
  const page = await (await fetch(U + '/compte')).text();
  assert.match(page, /csmRemoteCrypto/, 'chiffrement de l’accès web intégré à la page (CSP : pas de script externe)');
  assert.doesNotMatch(page, /\/\*REMOTE_CRYPTO\*\//);
  const ws = await new Promise((res, rej) => {
    const w = new WebSocket(U.replace('http', 'ws') + '/live', { headers: { ...s.H, 'x-csm-client': 'c'.repeat(16) } });
    w.got = []; w.onmessage = e => w.got.push(e.data); w.onopen = () => res(w); w.onerror = () => rej(new Error('live refusé'));
  });
  const box = Buffer.from(crypto.randomBytes(80)).toString('base64');
  assert.equal((await s.j('POST', '/web-request', { dev: 'zz', box })).status, 400, 'machine invalide');
  assert.equal((await s.j('POST', '/web-request', { dev: 'ffffffffffff', box })).status, 404, 'machine inconnue de l’espace');
  assert.equal((await s.j('POST', '/web-request', { dev: A, box: 'pas du base64 !' })).status, 400);
  assert.equal((await other.j('POST', '/web-request', { dev: A, box })).status, 404, 'machine d’un autre espace');
  assert.equal((await s.j('POST', '/web-request', { dev: A, box })).status, 200);
  for (let i = 0; i < 30 && !ws.got.includes('webreq'); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(ws.got.includes('webreq'), 'machine prévenue en direct');
  ws.close();
  assert.deepEqual((await s.j('GET', '/web-request?dev=' + A)).body, { state: 'pending', box });
  assert.deepEqual((await s.j('GET', '/web-request')).body.requests.map(q => [q.dev, q.state]), [[A, 'pending']]);
  assert.deepEqual((await other.j('GET', '/web-request')).body.requests, [], 'autre espace : rien');
  assert.equal((await s.j('POST', '/web-request/done', { dev: A, ok: false, error: 'pilotage à distance désactivé' })).status, 200);
  assert.deepEqual((await s.j('GET', '/web-request?dev=' + A)).body, { state: 'refused' }, 'demande retirée une fois prise');
  const q = (await s.j('GET', '/web-request')).body.requests[0];
  assert.deepEqual([q.state, q.error], ['refused', 'pilotage à distance désactivé']);
  assert.equal((await s.j('POST', '/web-request/done', { dev: A, ok: true })).status, 404, 'pas de seconde réponse');
});

// ---- 3.99.2 : « Ouvrir » depuis Mon compte sans mot de passe (clé web chiffrée par le code, déposée par la machine)
test('accès web : enveloppe « code » déposée par la machine, ouverture par l’espace seulement, retirée à la révocation', async () => {
  const s = await space(), other = await space();
  const w = crypto.randomBytes(16).toString('hex'), dev = 'abababababab', verifier = 'a'.repeat(64);
  assert.equal((await s.j('PUT', '/web-access', { w, dev, salt: 'c2Vs', iter: 600000, verifier, envelope: 'ZW52' })).status, 200);
  assert.equal((await s.j('POST', `/web-access/${w}/open`)).status, 409, 'pas encore d’enveloppe : mot de passe');
  const envelope = crypto.randomBytes(60).toString('base64');
  assert.equal((await other.j('POST', `/web-access/${w}/code`, { envelope })).status, 404, 'lien d’un autre espace');
  assert.equal((await s.j('POST', `/web-access/${w}/code`, { envelope: 'court' })).status, 400);
  assert.equal((await s.j('POST', `/web-access/${w}/code`, { envelope })).status, 200);
  assert.equal((await other.j('POST', `/web-access/${w}/open`)).status, 404, 'autre espace : refusé');
  const o = (await s.j('POST', `/web-access/${w}/open`)).body;
  assert.equal(o.envelope, envelope); assert.equal(o.dev, dev); assert.match(o.ticket, /^[0-9a-f]{48}$/);
  assert.equal((await s.j('DELETE', `/web-access/${w}`)).status, 200);
  assert.equal((await s.j('POST', `/web-access/${w}/open`)).status, 404, 'lien révoqué');
});

// ---------------------------------------------------------------- copie Google Drive : branchement OAuth (S-02)
const SCOPE_FILE = 'https://www.googleapis.com/auth/drive.file';
const CB_PATH = '/gdrive/callback';
const noSecret = text => { for (const x of google.secrets()) assert.ok(!String(text).includes(x), 'secret du faux Google dans une réponse ou un journal'); };
// POST /account/gdrive/connect (page Mon compte : clé seule) → { status, body, setCookie, cookie }
async function gdConnect(s) {
  const r = await fetch(U + '/account/gdrive/connect', { method: 'POST', headers: { ...s.H, 'content-type': 'application/json' }, body: '{}' });
  const setCookie = r.headers.get('set-cookie') || '';
  return { status: r.status, body: await r.json().catch(() => null), setCookie, cookie: /__Host-csm_gd=([^;]*)/.exec(setCookie)?.[1] };
}
// le navigateur suit l'adresse Google (faux Google : consentement réglé par le test) → adresse de retour vers le Worker
async function gdAuthorize(url, consent) {
  google.consent(consent);
  const r = await fetch(url, { redirect: 'manual' });
  assert.equal(r.status, 302, await r.text());
  const loc = new URL(r.headers.get('location'));
  assert.equal(loc.pathname, CB_PATH);
  return U + loc.pathname + loc.search;
}
// retour Google, sans Authorization (cookie seulement)
async function gdCallback(url, cookie) {
  const r = await fetch(url, { headers: cookie ? { cookie: '__Host-csm_gd=' + cookie } : {}, redirect: 'manual' });
  return { status: r.status, text: await r.text(), headers: r.headers };
}
async function gdBranch(s, account = google.addAccount(), consent = {}) {
  const c = await gdConnect(s);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const r = await gdCallback(await gdAuthorize(c.body.url, { account, ...consent }), c.cookie);
  return { ...r, account };
}
const grow = sp => sql(`SELECT tok, acct, folder, state, since, at FROM csm_gdrive WHERE space = '${sp}'`)[0];
const folderCount = () => [...google.files.values()].filter(f => f.name === 'CSM Sync').length;

test('copie Drive : sans GDRIVE_* configurés, 404 partout et rien dans Mon compte', { skip: GDRIVE }, async () => {
  const s = await space();
  assert.equal((await gdConnect(s)).status, 404);
  assert.equal((await fetch(U + CB_PATH + '?state=x&code=y')).status, 404);
  assert.equal((await fetch(U + '/account/gdrive/connect', { method: 'POST' })).status, 404, 'même sans clé');
  const a = await s.j('GET', '/account');
  assert.equal(a.status, 200);
  assert.equal('mirror' in a.body, false);
});

test('copie Drive : connect — adresse Google (PKCE S256, drive.file, offline, consent), cookie, empreintes, 5 au plus, refus', T, async () => {
  const s = await space(), sp = sha(s.key), g0 = google.calls.length;
  assert.equal((await fetch(U + '/account/gdrive/connect', { method: 'POST' })).status, 401, 'clé exigée');
  assert.equal((await s.j('GET', '/account/gdrive/connect')).status, 405);
  const c = await gdConnect(s);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const u = new URL(c.body.url), q = u.searchParams;
  assert.equal(u.origin + u.pathname, google.base + '/o/oauth2/v2/auth');
  assert.deepEqual([q.get('client_id'), q.get('redirect_uri'), q.get('response_type'), q.get('scope'), q.get('access_type'), q.get('prompt'), q.get('code_challenge_method')],
    [GDRIVE_CLIENT.clientId, U + CB_PATH, 'code', SCOPE_FILE, 'offline', 'consent', 'S256']);
  assert.match(q.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(q.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.ok(!q.has('include_granted_scopes'), 'aucune portée héritée');
  assert.match(c.setCookie, /^__Host-csm_gd=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
  // seules les empreintes de l'état et du cookie sont gardées
  const rows = sql(`SELECT h, ck, exp FROM csm_gdrive_states WHERE space = '${sp}'`);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].h, rows[0].ck], [sha(q.get('state')), sha(c.cookie)]);
  assert.ok(rows[0].exp > Date.now() + 500e3 && rows[0].exp <= Date.now() + 600e3);
  const all = JSON.stringify(sql('SELECT * FROM csm_gdrive_states'));
  assert.ok(!all.includes(q.get('state')) && !all.includes(c.cookie));
  // 5 autorisations en cours au plus par espace ; les expirées sont purgées
  for (let i = 0; i < 4; i++) assert.equal((await gdConnect(s)).status, 200);
  const sixth = await gdConnect(s);
  assert.equal(sixth.status, 429);
  assert.equal(sixth.cookie, undefined);
  assert.equal((await gdConnect(await space())).status, 200, 'un autre espace n’est pas compté');
  sql(`UPDATE csm_gdrive_states SET exp = 1 WHERE space = '${sp}'`);
  assert.equal((await gdConnect(s)).status, 200);
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_gdrive_states WHERE space = '${sp}'`)[0].c, 1, 'expirées purgées');
  // espace bloqué : refusé
  assert.equal((await s.j('POST', '/account/block', { blocked: true })).status, 200);
  const b = await gdConnect(s);
  assert.equal(b.status, 403);
  assert.equal(b.cookie, undefined);
  assert.equal((await s.j('POST', '/account/block', { blocked: false })).status, 200);
  // aucun contrôle de version d'app : une machine ancienne ne bloque pas la copie
  assert.equal((await fetch(U + '/sessions', { headers: { ...s.H, 'x-csm-dev': 'a0a0a0a0a0a0', 'x-csm-version': '3.0.0', 'x-csm-machine': 'Vieux' } })).status, 200);
  await new Promise(r => setTimeout(r, 300));
  sql(`DELETE FROM csm_gdrive_states WHERE space = '${sp}'`);
  assert.equal((await gdConnect(s)).status, 200, 'pas de contrôle de version');
  assert.equal(google.calls.length, g0, 'aucun appel Google');
  assert.equal(grow(sp), undefined, 'rien de branché avant le retour');
  assert.deepEqual((await s.j('GET', '/account')).body.mirror, { on: false, state: 'ok', late: 0, since: 0, at: 0 });
});

test('copie Drive : retour Google — copie activée (dossier, jeton chiffré, acct HMAC), page sans script, alerte machines (SEC-C1)', T, async () => {
  const s = await space(), sp = sha(s.key);
  assert.equal((await fetch(U + '/sessions', { headers: { ...s.H, 'x-csm-user': encodeURIComponent('<b>Alex & "Co"</b>') } })).status, 200);
  await new Promise(r => setTimeout(r, 300)); // nom noté après la réponse
  const live = await wsOpen('/live', s.H);
  const account = google.addAccount({ email: 'alice<i>@example.test' }), f0 = folderCount();
  const r = await gdBranch(s, account);
  assert.equal(r.status, 200, r.text);
  assert.match(r.headers.get('content-type'), /^text\/html/);
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /script-src/);
  assert.deepEqual([r.headers.get('referrer-policy'), r.headers.get('cache-control'), r.headers.get('x-content-type-options'), r.headers.get('x-frame-options')], ['no-referrer', 'no-store', 'nosniff', 'DENY']);
  assert.match(r.headers.get('set-cookie'), /^__Host-csm_gd=; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=0$/, 'cookie effacé');
  assert.doesNotMatch(r.text, /<script|<link|<img|<iframe|src=|url\(|https?:\/\//i, 'ni script ni ressource externe');
  assert.match(r.text, /Copie activée/);
  assert.ok(r.text.includes('&lt;b&gt;Alex &amp; &quot;Co&quot;&lt;/b&gt;'), 'nom de l’espace échappé');
  assert.ok(r.text.includes('alice&lt;i&gt;@example.test'), 'adresse Google échappée');
  assert.ok(r.text.includes('href="/compte"'));
  noSecret(r.text);
  const row = grow(sp);
  assert.equal(row.state, 'ok');
  assert.match(String(row.tok), /^v1\./);
  noSecret(String(row.tok));
  assert.equal(row.acct, acctOf(account), 'empreinte HMAC du permissionId');
  assert.notEqual(row.acct, sha(account));
  assert.equal(google.files.get(row.folder)?.name, 'CSM Sync');
  assert.equal(google.files.get(row.folder).owner, account);
  assert.equal(folderCount(), f0 + 1);
  assert.ok(row.since > 0 && row.at >= row.since);
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_gdrive_states WHERE space = '${sp}'`)[0].c, 0, 'état consommé');
  // Mon compte : seulement { on, state, late, since, at } (ni jeton, ni compte, ni dossier)
  const a = await s.j('GET', '/account');
  assert.deepEqual(a.body.mirror, { on: true, state: 'ok', late: 0, since: row.since, at: 0 });
  const aj = JSON.stringify(a.body);
  noSecret(aj);
  for (const x of [row.folder, row.acct, String(row.tok), 'example.test']) assert.ok(!aj.includes(x), x);
  // SEC-C1 : premier branchement annoncé aux machines connectées, comme une nouvelle machine
  await until(() => live.got.some(m => m.startsWith('newdev:') && /Google Drive/.test(m)));
  live.ws.close();
  // l'adresse Google n'est gardée nulle part (journal compris) ; branchement journalisé
  assert.equal(sql("SELECT COUNT(*) c FROM csm_audit WHERE detail LIKE '%example.test%' OR action LIKE '%example.test%'")[0].c, 0);
  assert.ok(sql(`SELECT action FROM csm_audit WHERE space = '${sp}'`).some(x => /copie Google Drive activée/.test(x.action)), 'journalisé');
  await new Promise(res => setTimeout(res, 300));
  noSecret(devLog.join(''));
});

test('copie Drive : retour Google refusé sans rien changer (rejeu, expiré, sans cookie, autre navigateur, autre espace, refus, portée élargie, sans refresh)', T, async () => {
  const s = await space(), sp = sha(s.key), other = await space(), account = google.addAccount(), f0 = folderCount();
  const unchanged = () => { assert.equal(grow(sp), undefined, 'espace inchangé'); assert.equal(folderCount(), f0, 'aucun dossier créé'); };
  const flow = async (consent = {}) => { const c = await gdConnect(s); return { c, cb: await gdAuthorize(c.body.url, { account, ...consent }) }; };
  const texts = [];
  const cbk = async (url, cookie, status, msg) => { const r = await gdCallback(url, cookie); assert.equal(r.status, status, msg); texts.push(r.text); unchanged(); return r; };
  const stateRow = cb => sql(`SELECT COUNT(*) AS n FROM csm_gdrive_states WHERE h = '${sha(new URL(cb).searchParams.get('state'))}'`)[0].n;
  let { c, cb } = await flow();
  // SEC-2 : sans cookie, refus avant toute requête base ; SEC-1 : un autre navigateur ne consomme pas l'état
  await cbk(cb, undefined, 403, 'sans cookie');
  assert.equal(stateRow(cb), 1, 'état gardé (sans cookie)');
  await cbk(cb, (await gdConnect(s)).cookie, 400, 'cookie d’un autre navigateur');
  assert.equal(stateRow(cb), 1, 'état gardé (autre navigateur)');
  sql(`UPDATE csm_gdrive_states SET exp = 1 WHERE h = '${sha(new URL(cb).searchParams.get('state'))}'`);
  await cbk(cb, c.cookie, 400, 'expiré');
  assert.equal(stateRow(cb), 0, 'état consommé');
  await cbk(cb, c.cookie, 400, 'état déjà consommé');
  // état obtenu par un autre espace, présenté avec le cookie de la victime
  const co = await gdConnect(other), cbo = await gdAuthorize(co.body.url, { account });
  ({ c } = await flow());
  await cbk(cbo, c.cookie, 400, 'état d’un autre espace');
  assert.equal(grow(sha(other.key)), undefined);
  ({ c, cb } = await flow({ denied: true }));
  await cbk(cb, c.cookie, 400, 'refusé par l’utilisateur');
  // portée élargie, puis sans jeton de rafraîchissement : refusés, sans révocation (elle couperait un autre espace
  // branché sur le même compte Google)
  const n0 = google.grantsOf(account).length;
  ({ c, cb } = await flow({ scope: SCOPE_FILE + ' https://www.googleapis.com/auth/drive' }));
  await cbk(cb, c.cookie, 400, 'portée élargie');
  ({ c, cb } = await flow({ noRefresh: true }));
  await cbk(cb, c.cookie, 400, 'sans jeton de rafraîchissement');
  const gr = google.grantsOf(account).slice(n0);
  assert.equal(gr.length, 2);
  assert.ok(gr.every(x => !x.revoked), 'autorisations refusées non révoquées');
  // échange refusé par Google : 502
  ({ c, cb } = await flow());
  google.inject({ op: 'token', status: 500, reason: 'server_error' });
  await cbk(cb, c.cookie, 502, 'échange en échec');
  google.clearInjections();
  // état mal formé, méthode
  await cbk(U + CB_PATH + '?state=court&code=x', c.cookie, 400, 'état mal formé');
  assert.equal((await fetch(U + CB_PATH, { method: 'POST' })).status, 405);
  // rejeu d'un retour réussi
  ({ c, cb } = await flow());
  assert.equal((await gdCallback(cb, c.cookie)).status, 200);
  const row = grow(sp);
  const replay = await gdCallback(cb, c.cookie);
  assert.equal(replay.status, 400, 'rejeu');
  assert.deepEqual(grow(sp), row, 'rien ne change');
  for (const t of [...texts, replay.text]) { noSecret(t); assert.doesNotMatch(t, /<script/i); }
});

test('copie Drive : rebranchement — même compte (même dossier, dernier branchement affiché), autre compte (nouveau dossier, ancien à la corbeille et révoqué), compte partagé', T, async () => {
  const s = await space(), sp = sha(s.key), account = google.addAccount();
  assert.equal((await gdBranch(s, account)).status, 200);
  const r1 = grow(sp);
  await new Promise(res => setTimeout(res, 20));
  // même compte : seul le jeton change (même dossier, même date de début, aucune révocation)
  const again = await gdBranch(s, account);
  assert.equal(again.status, 200);
  assert.match(again.text, /Dernier branchement/, 'dernier branchement affiché (SEC-C1)');
  const r2 = grow(sp);
  assert.deepEqual([r2.since, r2.folder, r2.acct, r2.state], [r1.since, r1.folder, r1.acct, 'ok']);
  assert.notEqual(r2.tok, r1.tok);
  assert.ok(r2.at > r1.at);
  assert.ok(google.grantsOf(account).every(x => !x.revoked), 'pas de révocation au rebranchement');
  assert.equal([...google.files.values()].filter(f => f.owner === account && f.name === 'CSM Sync').length, 1);
  // dossier mis à la corbeille par l'utilisateur : nouveau dossier, même compte
  google.trash(r1.folder);
  assert.equal((await gdBranch(s, account)).status, 200);
  const r3 = grow(sp);
  assert.notEqual(r3.folder, r1.folder);
  assert.equal(r3.acct, r1.acct);
  assert.ok(google.grantsOf(account).every(x => !x.revoked));
  // autre compte : nouveau dossier ; ancien dossier à la corbeille et ancien accès révoqué en arrière-plan
  sql(`INSERT INTO csm_gdrive_files (space, k, fid, del) VALUES ('${sp}', '${sp}/sess-x/${V('a')}/0', 'fid-ancien-dossier', 0)`);
  const acc2 = google.addAccount();
  assert.equal((await gdBranch(s, acc2)).status, 200);
  const r4 = grow(sp);
  assert.equal(r4.acct, acctOf(acc2));
  assert.notEqual(r4.folder, r3.folder);
  assert.ok(r4.since > r3.since);
  assert.equal(google.files.get(r4.folder).owner, acc2);
  await until(() => google.files.get(r3.folder)?.trashed && google.grantsOf(account).at(-1).revoked);
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_gdrive_files WHERE space = '${sp}'`)[0].c, 0, 'copies de l’ancien dossier oubliées');
  // compte partagé : B quitte le compte C (aussi utilisé par D) → ancien dossier à la corbeille, sans révocation
  const b = await space(), d = await space(), shared = google.addAccount();
  assert.equal((await gdBranch(b, shared)).status, 200);
  assert.equal((await gdBranch(d, shared)).status, 200);
  const rb = grow(sha(b.key));
  assert.equal((await gdBranch(b, google.addAccount())).status, 200);
  await until(() => google.files.get(rb.folder)?.trashed);
  await new Promise(res => setTimeout(res, 300));
  assert.ok(google.grantsOf(shared).every(x => !x.revoked), 'compte partagé : pas de révocation');
});

test('copie Drive : espace disparu (SEC-C3) — avant le retour : refus sans appel Google ; pendant : dossier à la corbeille, accès révoqué, rien écrit', T, async () => {
  // supprimé avant le retour
  const s = await space(), sp = sha(s.key), account = google.addAccount();
  const c = await gdConnect(s), cb = await gdAuthorize(c.body.url, { account });
  assert.equal((await s.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  const g0 = google.calls.length;
  const r = await gdCallback(cb, c.cookie);
  assert.equal(r.status, 410, r.text);
  assert.equal(google.calls.length, g0, 'aucun appel Google');
  assert.equal(grow(sp), undefined);
  // supprimé pendant le retour (après la création du dossier) : rien écrit, dossier à la corbeille, accès révoqué
  const s2 = await space(), sp2 = sha(s2.key), acc2 = google.addAccount();
  const c2 = await gdConnect(s2), cb2 = await gdAuthorize(c2.body.url, { account: acc2 });
  google.onCall('create', () => sql(`DELETE FROM csm_spaces WHERE space = '${sp2}'`));
  const r2 = await gdCallback(cb2, c2.cookie);
  assert.equal(r2.status, 410, r2.text);
  assert.equal(grow(sp2), undefined, 'rien écrit');
  const f = [...google.files.values()].filter(x => x.owner === acc2 && x.name === 'CSM Sync');
  assert.equal(f.length, 1);
  assert.equal(f[0].trashed, true, 'dossier à la corbeille');
  assert.ok(google.grantsOf(acc2).every(x => x.revoked), 'accès révoqué');
  noSecret(r2.text);
});

test('copie Drive : écritures gardées sur since (MIS-3) — un branchement concurrent n’est pas écrasé', T, async () => {
  const s = await space(), sp = sha(s.key), account = google.addAccount();
  assert.equal((await gdBranch(s, account)).status, 200);
  const r1 = grow(sp);
  // pendant un rebranchement sur un autre compte, un autre branchement a changé la ligne (since nouveau)
  const acc2 = google.addAccount();
  const c = await gdConnect(s), cb = await gdAuthorize(c.body.url, { account: acc2 });
  google.onCall('create', () => sql(`UPDATE csm_gdrive SET since = since + 1000, folder = 'dossier-concurrent' WHERE space = '${sp}'`));
  const r = await gdCallback(cb, c.cookie);
  assert.equal(r.status, 409, r.text);
  const row = grow(sp);
  assert.deepEqual([row.since, row.folder, row.acct, row.tok], [r1.since + 1000, 'dossier-concurrent', r1.acct, r1.tok], 'ligne concurrente intacte');
  const mine = [...google.files.values()].filter(x => x.owner === acc2 && x.name === 'CSM Sync');
  assert.ok(mine.every(x => x.trashed), 'dossier créé pour rien à la corbeille');
  assert.ok(google.grantsOf(acc2).every(x => x.revoked), 'accès inutilisé révoqué');
});

// ---------------------------------------------------------------- copie miroir (S-03)
const mfiles = sp => sql(`SELECT k, fid, del FROM csm_gdrive_files WHERE space = '${sp}' ORDER BY k`).map(r => ({ ...r }));
const inFolder = folder => [...google.files.values()].filter(f => f.parents.includes(folder) && !f.trashed);
const pkey = (sp, uid, ver, n) => `${sp}/${uid}/${ver}/${n}`;

test('copie miroir : PUT réussi → copié dans Drive ; GET → 0 appel Google ; remplacement → un seul fichier', T, async () => {
  const s = await space(), sp = sha(s.key), uid = 'sess-miroir1';
  assert.equal((await gdBranch(s)).status, 200);
  const { folder } = grow(sp);
  const r = await s.putPart(uid, V('a'), 0, Buffer.from('morceau-1'));
  assert.deepEqual([r.status, await r.text()], [200, '{"ok":true}']);
  await until(() => mfiles(sp).length === 1);
  const f = inFolder(folder);
  assert.equal(f.length, 1);
  assert.equal(f[0].data.toString(), 'morceau-1');
  assert.deepEqual(mfiles(sp), [{ k: pkey(sp, uid, V('a'), 0), fid: f[0].id, del: 0 }]);
  const g0 = google.calls.length;
  assert.equal(await (await s.getPart(uid, V('a'), 0)).text(), 'morceau-1');
  await new Promise(res => setTimeout(res, 300));
  assert.equal(google.calls.length, g0, 'lecture : aucun appel Google');
  // remplacement de la clé, puis deux écritures concurrentes
  await s.putPart(uid, V('a'), 0, Buffer.from('morceau-2'));
  await until(() => inFolder(folder).length === 1 && inFolder(folder)[0].data.toString() === 'morceau-2');
  await Promise.all([s.putPart(uid, V('a'), 0, Buffer.from('morceau-3')), s.putPart(uid, V('a'), 0, Buffer.from('morceau-4'))]);
  await until(() => inFolder(folder).length === 1 && /morceau-[34]/.test(inFolder(folder)[0].data.toString()) && mfiles(sp)[0].fid === inFolder(folder)[0].id);
  await new Promise(res => setTimeout(res, 300));
  assert.equal(inFolder(folder).length, 1, 'un seul fichier par clé');
});

test('copie miroir : Drive en échec (429, quota plein, invalid_grant) → PUT inchangé, serveur intact, broken sur invalid_grant', T, async () => {
  const s = await space(), sp = sha(s.key), uid = 'sess-miroir2';
  assert.equal((await gdBranch(s)).status, 200);
  const { folder } = grow(sp);
  let n = 0;
  for (const inj of [{ op: 'upload', status: 429, reason: 'rateLimitExceeded' }, { op: 'upload', status: 403, reason: 'storageQuotaExceeded' }]) {
    google.inject(inj);
    const c0 = google.count('upload');
    const r = await s.putPart(uid, V('a'), n, Buffer.from('m' + n));
    assert.deepEqual([r.status, await r.text()], [200, '{"ok":true}'], inj.reason);
    await until(() => google.count('upload') > c0);
    await new Promise(res => setTimeout(res, 200));
    assert.equal(await (await s.getPart(uid, V('a'), n)).text(), 'm' + n, 'serveur intact');
    assert.equal(grow(sp).state, 'ok', inj.reason);
    n++;
  }
  assert.equal(inFolder(folder).length, 0);
  assert.equal(mfiles(sp).length, 0);
  // accès retiré : jeton d'accès expiré puis invalid_grant au rafraîchissement → broken, PUT inchangé
  google.expireAccessTokens();
  google.inject({ op: 'token', status: 400, reason: 'invalid_grant', times: 3 });
  const r = await s.putPart(uid, V('a'), n, Buffer.from('m' + n));
  assert.deepEqual([r.status, await r.text()], [200, '{"ok":true}']);
  await until(() => grow(sp).state === 'broken');
  assert.equal(await (await s.getPart(uid, V('a'), n)).text(), 'm' + n);
  google.clearInjections();
  // broken : plus aucun appel Google
  const g0 = google.calls.length;
  assert.equal((await s.putPart(uid, V('a'), n + 1, Buffer.from('x'))).status, 200);
  await new Promise(res => setTimeout(res, 300));
  assert.equal(google.calls.length, g0);
  const ok = await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: n + 2, updatedAt: 1 });
  assert.equal(ok.body.applied, true, 'conversation validée');
});

test('copie miroir : morceaux effacés du serveur → del = 1, rien effacé sur Drive', T, async () => {
  const s = await space(), sp = sha(s.key), uid = 'sess-miroir3';
  assert.equal((await gdBranch(s)).status, 200);
  const { folder } = grow(sp);
  await s.putPart(uid, V('a'), 0, Buffer.from('a0'));
  await until(() => mfiles(sp).length === 1);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 1, updatedAt: 1 })).body.applied, true);
  await s.putPart(uid, V('b'), 0, Buffer.from('b0'));
  await until(() => mfiles(sp).length === 2);
  const g0 = google.calls.length;
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('b'), chunks: 1, updatedAt: 2 })).body.applied, true);
  assert.deepEqual(mfiles(sp).map(r => [r.k, r.del]), [[pkey(sp, uid, V('a'), 0), 1], [pkey(sp, uid, V('b'), 0), 0]]);
  // session supprimée : ses morceaux aussi
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 5, deleted: true }] })).status, 200);
  assert.deepEqual(mfiles(sp).map(r => r.del), [1, 1]);
  await new Promise(res => setTimeout(res, 200));
  assert.equal(google.calls.length, g0, 'aucun appel Google');
  assert.equal(inFolder(folder).length, 2, 'effacement réel au rattrapage (S-04)');
});

test('copie miroir : budget d’un PUT de morceau ≤ 50 sous-requêtes (base, stockage, Google)', T, async () => {
  const s = await space(), sp = sha(s.key), uid = 'sess-miroir4';
  assert.equal((await gdBranch(s)).status, 200);
  await s.putPart(uid, V('a'), 0, Buffer.from('v1'));
  await until(() => mfiles(sp).length === 1);
  google.expireAccessTokens(); // pire cas : 401, rafraîchissement, nouvel essai
  const count = () => google.calls.length + turso.requests() + s3.requests();
  const c0 = count(), fid0 = mfiles(sp)[0].fid;
  assert.equal((await s.putPart(uid, V('a'), 0, Buffer.from('v2'))).status, 200);
  await until(() => mfiles(sp)[0].fid !== fid0 && !google.files.has(fid0));
  await new Promise(res => setTimeout(res, 200));
  const used = count() - c0;
  assert.ok(used <= 50, `sous-requêtes : ${used}`);
  console.log(`# budget PUT de morceau (copie miroir, pire cas 401) : ${used} sous-requêtes`);
});

// ---------------------------------------------------------------- rattrapage nocturne et état (S-04)
const nightly = async () => assert.equal((await fetch(U + '/__scheduled?cron=17+3+*+*+*')).status, 200);

test('rattrapage : /account late(n), tâche nocturne sans hôte servi → aucun appel au faux Google (SEC-3), ménage entier ≤ 50 sous-requêtes', T, async () => {
  sql("UPDATE csm_gdrive SET state = 'broken'"); // espaces des tests précédents mis à l'écart
  const s = await space(), sp = sha(s.key), uid = 'sess-rattr1';
  assert.equal((await gdBranch(s)).status, 200);
  assert.ok(grow(sp).folder, 'dossier créé');
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 1 }] })).status, 200); // session présente (le ménage garde sa conversation)
  // copie directe en échec (Drive en panne) : les morceaux restent à rattraper
  const u0 = google.count('upload');
  google.inject({ op: 'upload', status: 500, reason: 'backendError', times: 3 });
  for (const n of [0, 1, 2]) assert.equal((await s.putPart(uid, V('a'), n, Buffer.from('r' + n))).status, 200);
  await until(() => google.count('upload') >= u0 + 3);
  google.clearInjections();
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 3, updatedAt: 1 })).body.applied, true);
  await new Promise(res => setTimeout(res, 200));
  assert.deepEqual((await s.j('GET', '/account')).body.mirror.state, 'late');
  assert.equal((await s.j('GET', '/account')).body.mirror.late, 3);
  // une suppression marquée à reporter (fichier Drive réel)
  const old = 'sess-ancien';
  await s.putPart(old, V('a'), 0, Buffer.from('vieux'));
  await until(() => mfiles(sp).length === 1);
  const oldFid = mfiles(sp)[0].fid;
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid: old, data: {}, updatedAt: 5, deleted: true }] })).status, 200);
  assert.equal(mfiles(sp)[0].del, 1);
  const count = () => google.calls.filter(c => c.op !== 'batch.delete').length + turso.requests() + s3.requests();
  const c0 = count(), g0 = google.calls.length;
  await nightly();
  await new Promise(res => setTimeout(res, 200));
  const used = count() - c0;
  assert.ok(used <= 50, `sous-requêtes du ménage nocturne : ${used}`);
  console.log(`# budget ménage nocturne : ${used} sous-requêtes`);
  // SEC-3 : la tâche nocturne n'a pas d'hôte servi → jamais l'adresse de test ; avec GDRIVE_TEST, le rattrapage ne
  // fait rien (le rattrapage lui-même est couvert par test/mirror.test.js, hôte local fourni)
  assert.equal(google.calls.length, g0, 'aucun appel au faux Google la nuit');
  assert.ok(google.files.has(oldFid), 'suppression laissée au rattrapage');
  const m = (await s.j('GET', '/account')).body.mirror;
  assert.deepEqual([m.on, m.state, m.late], [true, 'late', 3]);
});

test('copie : jeton révoqué côté Google → broken, /account broken, PUT toujours 200 ; panne Drive sans effet sur le ménage', T, async () => {
  sql("UPDATE csm_gdrive SET state = 'broken'");
  const s = await space(), sp = sha(s.key), uid = 'sess-rattr2', account = google.addAccount();
  assert.equal((await gdBranch(s, account)).status, 200);
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid, data: {}, updatedAt: 1 }] })).status, 200);
  const u0 = google.count('upload');
  google.inject({ op: 'upload', status: 500, reason: 'backendError' });
  assert.equal((await s.putPart(uid, V('a'), 0, Buffer.from('x'))).status, 200);
  await until(() => google.count('upload') >= u0 + 1);
  assert.equal((await s.j('PUT', `/transcripts/${uid}`, { cid: 'c', ver: V('a'), chunks: 1, updatedAt: 1 })).body.applied, true);
  // panne Drive pendant la nuit : le reste du ménage passe (morceau en attente depuis plus d'une heure retiré)
  google.inject({ op: 'upload', status: 500, reason: 'backendError', times: 5 });
  await s.putPart('sess-attente', V('c'), 0, Buffer.from('p'));
  sql(`UPDATE csm_parts SET at = 1 WHERE space = '${sp}' AND uid = 'sess-attente'`);
  await nightly();
  assert.equal(sql(`SELECT COUNT(*) c FROM csm_parts WHERE space = '${sp}' AND uid = 'sess-attente'`)[0].c, 0, 'ménage fait');
  assert.equal((await s.j('GET', '/account')).body.mirror.state, 'late', JSON.stringify([mfiles(sp), google.calls.slice(-8).map(c => c.op)]));
  google.clearInjections();
  // accès retiré côté Google : constaté à la copie suivante (la tâche nocturne n'appelle pas le faux Google, SEC-3)
  google.revokeAll(account);
  google.expireAccessTokens();
  assert.equal((await s.putPart(uid, V('a'), 0, Buffer.from('x'))).status, 200);
  await until(() => grow(sp).state === 'broken');
  const m = (await s.j('GET', '/account')).body.mirror;
  assert.deepEqual([m.on, m.state], [true, 'broken']);
  const r = await s.putPart(uid, V('b'), 0, Buffer.from('y'));
  assert.deepEqual([r.status, await r.text()], [200, '{"ok":true}'], 'rien ne change pour l’app');
});

// ---------------------------------------------------------------- arrêt de la copie et suppression d'espace (S-05)
const gdStop = (s, body) => s.j('POST', '/account/gdrive/disconnect', body);

test('arrêt de la copie : lignes retirées tout de suite, dossier gardé sans case, accès révoqué ; avec case : corbeille', T, async () => {
  const s = await space(), sp = sha(s.key);
  const { account } = await gdBranch(s);
  const { folder } = grow(sp);
  await s.putPart('sess-stop', V('a'), 0, Buffer.from('s0'));
  await until(() => mfiles(sp).length === 1);
  const r = await gdStop(s, { trash: false });
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  noSecret(JSON.stringify(r.body));
  assert.equal(grow(sp), undefined, 'ligne csm_gdrive retirée');
  assert.equal(mfiles(sp).length, 0, 'lignes csm_gdrive_files retirées');
  assert.equal((await s.j('GET', '/account')).body.mirror.on, false);
  await until(() => google.grantsOf(account).every(x => x.revoked));
  assert.ok(!google.files.get(folder).trashed, 'dossier gardé');
  assert.equal(await (await s.getPart('sess-stop', V('a'), 0)).text(), 's0', 'le serveur garde tout');
  // plus aucune copie
  const g0 = google.calls.length;
  assert.equal((await s.putPart('sess-stop', V('a'), 1, Buffer.from('s1'))).status, 200);
  await new Promise(res => setTimeout(res, 300));
  assert.equal(google.calls.length, g0);
  // avec la case : dossier à la corbeille
  const s2 = await space(), sp2 = sha(s2.key);
  await gdBranch(s2);
  const f2 = grow(sp2).folder;
  assert.equal((await gdStop(s2, { trash: true })).status, 200);
  await until(() => google.files.get(f2)?.trashed);
});

test('arrêt de la copie : compte Google partagé → pas de révocation ; Google en panne → 200 quand même ; non branché → 200', T, async () => {
  const shared = google.addAccount();
  const a = await space(), b = await space();
  await gdBranch(a, shared); await gdBranch(b, shared);
  const fa = grow(sha(a.key)).folder;
  assert.equal((await gdStop(a, { trash: true })).status, 200);
  await until(() => google.files.get(fa)?.trashed);
  await new Promise(res => setTimeout(res, 300));
  assert.ok(google.grantsOf(shared).every(x => !x.revoked), 'compte encore utilisé par un autre espace');
  // Google en panne : corbeille et révocation ratées, arrêt fait quand même
  const c = await space(), spc = sha(c.key);
  await gdBranch(c);
  google.inject({ op: 'trash', status: 500, reason: 'backendError', times: 5 });
  google.inject({ op: 'revoke', status: 500, reason: 'backendError', times: 5 });
  const r = await gdStop(c, { trash: true });
  assert.equal(r.status, 200);
  assert.equal(grow(spc), undefined);
  google.clearInjections();
  // jamais branché, corps absent ou invalide
  const d = await space();
  assert.equal((await gdStop(d, {})).status, 200);
  assert.equal((await d.j('POST', '/account/gdrive/disconnect')).status, 200);
  assert.equal((await d.j('GET', '/account/gdrive/disconnect')).status, 405);
});

test('suppression d’espace : lignes Drive effacées, dossier à la corbeille et accès révoqué au mieux', T, async () => {
  const s = await space(), sp = sha(s.key);
  const { account } = await gdBranch(s);
  const { folder } = grow(sp);
  await s.putPart('sess-del', V('a'), 0, Buffer.from('d0'));
  await until(() => mfiles(sp).length === 1);
  assert.equal((await s.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal(grow(sp), undefined);
  assert.equal(mfiles(sp).length, 0);
  await until(() => google.files.get(folder)?.trashed);
  await until(() => google.grantsOf(account).every(x => x.revoked));
  // Google en panne : la suppression réussit quand même
  const s2 = await space(), sp2 = sha(s2.key);
  await gdBranch(s2);
  google.inject({ op: 'trash', status: 500, reason: 'backendError', times: 5 });
  google.inject({ op: 'token', status: 500, reason: 'backendError', times: 5 });
  google.inject({ op: 'revoke', status: 500, reason: 'backendError', times: 5 });
  assert.equal((await s2.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal(grow(sp2), undefined);
  google.clearInjections();
});

// ---------------------------------------------------------------- mémoire IA lisible par le serveur (S-02)
const MEMP = ['/memory', '/memory/status', '/memory/items', '/memory/items/fiche-0001', '/memory/timeline/fiche-0001', '/memory/search', '/memory/autre', '/memory/mcp', '/account/memory', '/account/memory/tokens', '/account/memory/revoke',
  '/oauth/register', '/oauth/authorize', '/oauth/token', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/memory/mcp', '/.well-known/oauth-authorization-server'];
test('mémoire IA : sans MEMORY_URL, 404 partout (avec ou sans clé, avant l’authentification)', { skip: MEMORY }, async () => {
  const s = await space();
  for (const p of MEMP) for (const m of ['GET', 'POST', 'PUT']) {
    assert.equal((await s.j(m, p, m === 'GET' ? undefined : {})).status, 404, `${m} ${p} (clé)`);
    assert.equal((await fetch(U + p, { method: m })).status, 404, `${m} ${p} (sans clé)`);
    assert.equal((await fetch(U + p, { method: m, headers: { authorization: 'Bearer mem_' + '0'.repeat(64) } })).status, 404, `${m} ${p} (jeton)`);
  }
  assert.ok(!('memory' in (await s.j('GET', '/account')).body), 'Mon compte : pas de carte');
  // SEC-3 : option restée active d'avant la coupure de la fonction → désactivation seule possible, demande inscrite
  const sp = sha(s.key);
  sql(`INSERT INTO csm_memory_opt (space, enabled, since, at) VALUES ('${sp}', 1, ${Date.now()}, ${Date.now()})`); await new Promise(r => setTimeout(r, 100));
  assert.equal((await s.j('GET', '/account')).body.memory.suspended, true);
  assert.equal((await fetch(U + '/account/memory', { method: 'POST', body: '{"on":false}' })).status, 404, 'sans clé');
  assert.equal((await s.j('POST', '/account/memory/tokens', { label: 'x' })).status, 404);
  assert.deepEqual((await s.j('POST', '/account/memory', { on: false })).body, { on: false, since: null, changed: true, purged: false });
  assert.equal(sql(`SELECT COUNT(*) AS n FROM csm_memory_purge WHERE space = '${sp}'`)[0].n, 1);
});

const MARK = 'marqueur-memoire-confidentiel-5c2e';
const mcard = (id, title, updated = Date.UTC(2026, 0, 10), obs = [['Observation', 'texte']]) => ({ v: 1, id, updated, project: 'p', machine: 'm', summary: { title, request: '', state: '', next: '' },
  obs: obs.map((o, i) => ({ id: `${id}:${i}`, type: 'fix', title: o[0], body: o[1], keywords: [], files: [] })) });
const memOn = async s => { const r = await s.j('POST', '/account/memory', { on: true }); assert.equal(r.status, 200); assert.equal(r.body.on, true); };

test('mémoire IA : service joint seulement par le Worker (appel direct non signé : 401)', M, async () => {
  assert.equal((await fetch(MEM + '/health')).status, 200);
  const sp = 'ab'.repeat(32);
  for (const [m, p, b] of [['PUT', '/items/fiche-0001', JSON.stringify(mcard('fiche-0001', 'x'))], ['POST', '/search', '{"q":"x"}'], ['GET', '/items'], ['GET', '/stats']]) {
    assert.equal((await fetch(MEM + p, { method: m, headers: { 'x-memory-space': sp, 'content-type': 'application/json' }, body: b })).status, 401, `${m} ${p}`);
  }
  assert.equal((await fetch(MEM + '/items', { headers: memSign.headers('autre-secret-factice-0123456789abcdef', { method: 'GET', path: '/items', space: sp }) })).status, 401, 'autre secret');
});

test('mémoire IA : option off par défaut (PUT 409, rien écrit), changée par le titulaire seul, journalisée', M, async () => {
  const s = await space(), b = await space(), sp = sha(s.key);
  assert.deepEqual((await s.j('GET', '/account/memory')).body, { on: false, since: null });
  assert.deepEqual((await s.j('GET', '/memory/status')).body, { on: false, since: null, format: 1 });
  assert.equal((await s.j('PUT', '/memory/items/fiche-off-01', mcard('fiche-off-01', 'Off'))).status, 409);
  for (const [m, p, body] of [['POST', '/memory/search', { q: 'off' }], ['GET', '/memory/items'], ['GET', '/memory/items/fiche-off-01'], ['GET', '/memory/timeline/fiche-off-01']]) {
    assert.equal((await s.j(m, p, body)).status, 409, `${m} ${p}`);
  }
  assert.ok(!fs.existsSync(path.join(MEM_DATA, sp)), 'rien écrit dans le service');
  // jamais l'administrateur : cookie du backoffice sans clé → 401 ; aucune route d'administration de l'option
  const ok = await fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.9.1' }, body: JSON.stringify({ password: TOTP_ONLY ? undefined : ADMIN_PASS, code: await freshTotp() }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(U + '/account/memory', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) })).status, 401, 'admin : 401');
  for (const p of ['/admin/api/memory', '/admin/api/space-memory']) assert.equal((await fetch(U + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ space: sp, on: true }) })).status, 404, p);
  assert.equal((await fetch(U + '/account/memory', { method: 'POST', headers: { authorization: 'Bearer ' + 'z'.repeat(32), 'content-type': 'application/json' }, body: '{"on":true}' })).status, 401, 'clé inconnue');
  assert.equal((await s.j('GET', '/account/memory')).body.on, false, 'toujours off');
  // titulaire : on, on (sans changement), off, on → trois lignes au journal
  for (const bad of [{}, { on: 'oui' }, { on: 1 }]) assert.equal((await s.j('POST', '/account/memory', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await s.j('PUT', '/account/memory', { on: true })).status, 405);
  await memOn(s);
  const r2 = await s.j('POST', '/account/memory', { on: true });
  assert.deepEqual([r2.body.on, r2.body.changed], [true, false]);
  assert.equal((await s.j('POST', '/account/memory', { on: false })).body.on, false);
  await memOn(s);
  const st = (await s.j('GET', '/account/memory')).body;
  assert.equal(st.on, true); assert.ok(st.since > 0);
  const actions = () => sql(`SELECT action, actor FROM csm_audit WHERE space = '${sp}' AND action LIKE 'mémoire IA%' ORDER BY id`);
  await until(() => actions().length >= 3);
  await new Promise(r => setTimeout(r, 300));
  assert.deepEqual(actions(), [{ action: 'mémoire IA activée', actor: 'compte' }, { action: 'mémoire IA désactivée', actor: 'compte' }, { action: 'mémoire IA activée', actor: 'compte' }]);
  assert.deepEqual((await s.j('GET', '/memory/status')).body, { on: true, since: st.since, format: 1 });
  // l'autre espace n'est pas touché
  assert.equal((await b.j('GET', '/account/memory')).body.on, false);
  assert.equal((await b.j('PUT', '/memory/items/fiche-off-01', mcard('fiche-off-01', 'B'))).status, 409);
  assert.ok(!fs.existsSync(path.join(MEM_DATA, sha(b.key))), 'espace B : rien dans le service');
});

test('mémoire IA : relais isolé par espace (en-têtes et paramètres forgés ignorés, 404 croisés, entrées bornées)', M, async () => {
  const a = await space(), b = await space();
  await memOn(a); await memOn(b);
  assert.equal((await a.j('PUT', '/memory/items/commune-0001', mcard('commune-0001', 'Alpha certificat', Date.UTC(2026, 0, 10), [['Alpha renouvelé', 'certificat alpha']]))).body.applied, true);
  assert.equal((await b.j('PUT', '/memory/items/commune-0001', mcard('commune-0001', 'Beta horloge', Date.UTC(2026, 0, 10), [['Beta horloge', 'horloge beta']]))).body.applied, true);
  assert.equal((await a.j('PUT', '/memory/items/seule-a-0001', mcard('seule-a-0001', 'Seulement A'))).status, 200);
  // le client tente d'imposer l'espace de B (en-têtes du service, paramètre) : jamais relayé
  const forged = { ...a.H, 'content-type': 'application/json', 'x-memory-space': sha(b.key), 'x-memory-ts': String(Date.now()), 'x-memory-sig': '0'.repeat(64) };
  const r = await fetch(U + '/memory/search?space=' + sha(b.key), { method: 'POST', headers: forged, body: JSON.stringify({ q: 'beta horloge alpha' }) });
  assert.equal(r.status, 200);
  const hits = await r.json();
  assert.ok(hits.length > 0 && hits.every(h => !/beta/i.test(h.title)), 'résultats de A seulement');
  assert.match(memLog.join(''), new RegExp(`POST search - ${sha(a.key).slice(0, 8)} `), 'espace de A relayé');
  assert.ok(!memLog.join('').includes(`POST search - ${sha(b.key).slice(0, 8)} `), 'jamais celui envoyé par le client');
  const gi = await fetch(U + '/memory/items/commune-0001', { headers: forged });
  assert.match((await gi.json()).text, /^# Alpha certificat/, 'détail : fiche de A');
  // fiches de A depuis B : 404
  for (const p of ['/memory/items/seule-a-0001', '/memory/timeline/seule-a-0001', '/memory/items/seule-a-0001:0']) assert.equal((await b.j('GET', p)).status, 404, p);
  assert.equal((await a.j('GET', '/memory/timeline/seule-a-0001')).status, 200);
  assert.deepEqual((await b.j('GET', '/memory/items')).body.map(e => e.id), ['commune-0001'], 'liste de B');
  // entrées invalides : 400 ; recherche > 16 Ko : 413 ; termes > 1000 caractères : 400
  for (const ref of ['abc', 'seule-a-0001:x', '..%2Fseule-a-0001', 'a'.repeat(61)]) assert.equal((await a.j('GET', '/memory/items/' + ref)).status, 400, ref);
  assert.equal((await a.j('PUT', '/memory/items/seule-a-0001:1', mcard('seule-a-0001', 'x'))).status, 400, 'ref en écriture');
  assert.equal((await a.j('POST', '/memory/search', { q: 'x', pad: 'y'.repeat(17 * 1024) })).status, 413);
  assert.equal((await a.j('POST', '/memory/search', { q: 'y'.repeat(1001) })).status, 400);
  assert.equal((await a.j('POST', '/memory/search', { q: 'y'.repeat(1000) })).status, 200);
  for (const bad of ['[1]', 'pas du json']) assert.equal((await fetch(U + '/memory/search', { method: 'POST', headers: { ...a.H, 'content-type': 'application/json' }, body: bad })).status, 400, bad);
  assert.equal((await a.j('DELETE', '/memory/items/seule-a-0001')).status, 405);
  assert.equal((await a.j('GET', '/memory/nulle-part')).status, 404);
});

test('mémoire IA : termes cherchés et titres absents des journaux du Worker et du service', M, async () => {
  const a = await space();
  await memOn(a);
  assert.equal((await a.j('PUT', '/memory/items/journal-0001', mcard('journal-0001', `Titre ${MARK}`, Date.UTC(2026, 0, 10), [[`Obs ${MARK}`, `corps ${MARK}`]]))).status, 200);
  const r = await a.j('POST', '/memory/search', { q: `${MARK} titre` });
  assert.ok(r.body.some(h => h.id.startsWith('journal-0001')), 'trouvée');
  assert.equal((await a.j('GET', '/memory/items/journal-0001')).status, 200);
  assert.equal((await a.j('GET', '/memory/timeline/journal-0001')).status, 200);
  await new Promise(res => setTimeout(res, 500));
  assert.ok(!devLog.join('').includes(MARK), 'journal du Worker (wrangler)');
  assert.ok(!memLog.join('').includes(MARK), 'journal du service');
  assert.match(memLog.join(''), /PUT items journal-0001 /, 'id journalisé');
});

test('mémoire IA : versions de bout en bout (plus ancienne, futur, pierre tombale, 2 Mo)', M, async () => {
  const a = await space(), T0 = Date.UTC(2026, 0, 10);
  await memOn(a);
  assert.deepEqual((await a.j('PUT', '/memory/items/version-0001', mcard('version-0001', 'Deux', T0 + 2))).body, { ok: true, id: 'version-0001', applied: true, updated: T0 + 2 });
  assert.equal((await a.j('PUT', '/memory/items/version-0001', mcard('version-0001', 'Un', T0 + 1))).body.applied, false, 'plus ancienne');
  assert.equal((await a.j('PUT', '/memory/items/version-0002', mcard('version-0002', 'Futur', Date.now() + 2 * 3600e3))).status, 400, 'futur');
  assert.equal((await a.j('PUT', '/memory/items/version-0001', { v: 1, id: 'version-0001', updated: T0, forgotten: true })).body.applied, true, 'pierre tombale');
  assert.equal((await a.j('PUT', '/memory/items/version-0001', mcard('version-0001', 'Trois', T0 + 9))).body.applied, false, 'jamais recréée');
  assert.equal((await a.j('GET', '/memory/items/version-0001')).status, 404);
  assert.deepEqual((await a.j('GET', '/memory/items')).body, [{ id: 'version-0001', updated: T0 + 2, forgotten: true }]);
  const big = mcard('version-0003', 'Gros', T0, [['gros', 'y'.repeat(2 * 1024 * 1024)]]);
  assert.equal((await a.j('PUT', '/memory/items/version-0003', big)).status, 413);
  assert.equal((await a.j('GET', '/memory/items/version-0003')).status, 404);
  const status = (await a.j('GET', '/memory/status')).body;
  assert.deepEqual(status, { on: true, since: status.since, format: 1 });
  assert.ok(Date.now() - status.since < 120e3, 'date d’activation');
});

test('mémoire IA : recherche bornée aussi par le Worker (q 1000, project 400, type 20 caractères)', M, async () => {
  const a = await space();
  await memOn(a);
  for (const [body, want] of [[{ q: 'y'.repeat(1001) }, 400], [{ q: 'x', project: 'p'.repeat(401) }, 400], [{ q: 'x', type: 't'.repeat(21) }, 400], [{ q: 'x', project: 'p'.repeat(400), type: 'resume' }, 200]]) {
    assert.equal((await a.j('POST', '/memory/search', body)).status, want, JSON.stringify(body).slice(0, 40));
  }
  assert.doesNotMatch(memLog.join(''), new RegExp(`POST search - ${sha(a.key).slice(0, 8)} \\d+/\\d+ 400`), 'refusées avant le service');
});

test('mémoire IA : débit par espace sur D1 (60 lectures par minute puis 429 + retry-after ; PUT et status à part)', M, async () => {
  const a = await space(), b = await space();
  await memOn(a); await memOn(b);
  // au début d'une minute pleine, pour ne pas changer de fenêtre en cours d'essai
  if (Date.now() % 60e3 > 50e3) await new Promise(r => setTimeout(r, 60e3 - (Date.now() % 60e3) + 50));
  const rs = await Promise.all(Array.from({ length: 60 }, () => a.j('GET', '/memory/items/abc')));
  assert.ok(rs.every(r => r.status === 400), 'identifiant invalide, compté quand même');
  const over = await fetch(U + '/memory/items', { headers: a.H });
  assert.equal(over.status, 429);
  const ra = Number(over.headers.get('retry-after'));
  assert.ok(ra >= 1 && ra <= 60, `retry-after ${ra}`);
  assert.equal((await a.j('POST', '/memory/search', { q: 'x' })).status, 429, 'recherche : même compteur');
  assert.equal((await a.j('PUT', '/memory/items/debit-00001', mcard('debit-00001', 'Débit'))).status, 200, 'écritures comptées à part');
  assert.equal((await a.j('GET', '/memory/status')).status, 200, 'status jamais limité');
  assert.equal((await b.j('GET', '/memory/items')).status, 200, 'autre espace libre');
});

// au-delà de 2 Mo, plus rien n'est gardé ; le reste (8 Mo au plus) est lu et jeté pour que le 413 arrive au client
test('mémoire IA : PUT envoyé par morceaux au-delà de 2 Mo : 413 reçu par le client (lecture en flux arrêtée)', M, async () => {
  const a = await space();
  await memOn(a);
  for (const total of [3 * 1024 * 1024, 9 * 1024 * 1024]) {
    const status = await new Promise((ok, ko) => {
      const rq = http.request(U + '/memory/items/flux-000001', { method: 'PUT', headers: { ...a.H, 'content-type': 'application/json', 'transfer-encoding': 'chunked' } }, r => { r.resume(); r.on('end', () => ok(r.statusCode)); });
      rq.on('error', () => { }); // le Worker peut couper la connexion pendant l'envoi : seul le statut compte
      const chunk = Buffer.alloc(64 * 1024, 120);
      let sent = 0;
      const feed = () => { if (rq.destroyed) return; if (sent >= total) return rq.end(); sent += chunk.length; rq.write(chunk, () => setImmediate(feed)); };
      feed();
      setTimeout(() => { rq.destroy(); ko(new Error('aucune réponse')); }, 20e3).unref();
    });
    assert.equal(status, 413, `${total} octets`);
  }
  assert.equal((await a.j('GET', '/memory/items/flux-000001')).status, 404);
});

// ---------------------------------------------------------------- jetons pour d'autres IA et MCP distant (S-05)
const mint = async (s, label = 'Vibe') => { const r = await s.j('POST', '/account/memory/tokens', { label }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const withTok = (tok, m, p, body, headers = {}) => fetch(U + p, { method: m, headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const mcp = async (tok, method, params, id = 1) => { const r = await withTok(tok, 'POST', '/memory/mcp', { jsonrpc: '2.0', id, method, params }); return { status: r.status, body: await r.json() }; };

test('mémoire IA, jeton : un client MCP sans état cherche et lit dans son espace seulement, jamais ailleurs dans le serveur', M, async () => {
  const a = await space(), b = await space();
  await memOn(a); await memOn(b);
  await a.j('PUT', '/memory/items/jeton-a-0001', mcard('jeton-a-0001', 'Certificat alpha', undefined, [['Alpha renouvelé', 'corps alpha']]));
  await b.j('PUT', '/memory/items/jeton-b-0001', mcard('jeton-b-0001', 'Certificat beta'));
  const t = await mint(a);
  assert.equal((await mcp(t.token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'essai', version: '1' } })).body.result.protocolVersion, '2025-06-18');
  assert.equal((await withTok(t.token, 'POST', '/memory/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.deepEqual((await mcp(t.token, 'tools/list')).body.result.tools.map(x => x.name), ['chercher', 'details', 'chronologie']);
  const found = (await mcp(t.token, 'tools/call', { name: 'chercher', arguments: { q: 'certificat' } })).body.result;
  assert.ok(!found.isError); assert.match(found.content[0].text, /id jeton-a-0001/); assert.doesNotMatch(found.content[0].text, /beta/);
  assert.match((await mcp(t.token, 'tools/call', { name: 'details', arguments: { id: 'jeton-a-0001:0' } })).body.result.content[0].text, /corps alpha/);
  assert.equal((await mcp(t.token, 'tools/call', { name: 'chronologie', arguments: { id: 'jeton-b-0001' } })).body.result.isError, true);
  // les trois lectures directes ; fiche d'un autre espace : 404
  assert.equal((await withTok(t.token, 'POST', '/memory/search', { q: 'certificat' })).status, 200);
  assert.equal((await withTok(t.token, 'GET', '/memory/items/jeton-a-0001')).status, 200);
  for (const p of ['/memory/items/jeton-b-0001', '/memory/timeline/jeton-b-0001', '/memory/items/jeton-b-0001:0']) assert.equal((await withTok(t.token, 'GET', p)).status, 404, p);
  // écriture, liste et état : 403 ; toutes les autres routes du serveur : jeton inconnu (401)
  for (const [m, p] of [['PUT', '/memory/items/jeton-a-0001'], ['GET', '/memory/items'], ['GET', '/memory/status']]) assert.equal((await withTok(t.token, m, p, m === 'GET' ? undefined : {})).status, 403, p);
  for (const [m, p] of [['GET', '/account'], ['GET', '/account/memory'], ['POST', '/account/memory'], ['POST', '/account/memory/tokens'], ['POST', '/account/memory/revoke'], ['GET', '/sessions'], ['GET', '/transcripts'], ['GET', '/usage'], ['DELETE', '/space']]) {
    assert.equal((await withTok(t.token, m, p, m === 'POST' ? { on: false, label: 'x' } : undefined)).status, 401, `${m} ${p}`);
  }
  // clé de synchro sur le MCP : refusée (réservé aux jetons)
  assert.equal((await fetch(U + '/memory/mcp', { method: 'POST', headers: { ...a.H, 'content-type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await fetch(U + '/memory/mcp', { method: 'POST' })).status, 401);
  assert.equal((await withTok(t.token, 'GET', '/memory/mcp')).status, 405, 'pas de flux SSE');
});

test('mémoire IA, jeton : jamais dans l’adresse (400), Origin étranger 403, aucun CORS, ni valeur ni termes dans les journaux', M, async () => {
  const a = await space();
  await memOn(a);
  const t = await mint(a, `Nom ${MARK}`), fake = 'mem_' + 'f'.repeat(64);
  for (const p of ['/memory/mcp?access_token=x', '/memory/mcp?t=' + fake, '/memory/search?token=' + fake, '/memory/items/' + fake]) {
    assert.equal((await withTok(t.token, 'POST', p, {})).status, 400, 'avec jeton');
    assert.equal((await fetch(U + p, { method: 'POST' })).status, 400, 'sans en-tête');
  }
  assert.equal((await withTok(t.token, 'POST', '/memory/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://pirate.test' })).status, 403);
  const same = await withTok(t.token, 'POST', '/memory/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: U });
  assert.equal(same.status, 200, 'même origine');
  assert.deepEqual([...same.headers.keys()].filter(k => k.startsWith('access-control')), []);
  const pre = await fetch(U + '/memory/mcp', { method: 'OPTIONS', headers: { origin: 'https://pirate.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' } });
  assert.ok(!pre.ok && !pre.headers.has('access-control-allow-origin'), 'préversion CORS refusée');
  await mcp(t.token, 'tools/call', { name: 'chercher', arguments: { q: MARK + ' termes' } });
  await until(() => sql(`SELECT action FROM csm_audit WHERE space = '${sha(a.key)}' AND action = 'jeton mémoire créé'`).length === 1);
  await new Promise(r => setTimeout(r, 400));
  for (const [where, log] of [['Worker', devLog.join('')], ['service', memLog.join('')], ['base', JSON.stringify(sql('SELECT * FROM csm_audit')) + JSON.stringify(sql('SELECT * FROM csm_memory_tokens')).replaceAll(`Nom ${MARK}`, '')]]) {
    assert.ok(!log.includes(t.token), `${where} : valeur du jeton`);
    assert.ok(!log.includes(MARK), `${where} : termes et noms`);
  }
});

test('mémoire IA, jeton : 60 requêtes par minute sur D1 puis 429 ; dernier usage visible dans Mon compte', M, async () => {
  const a = await space();
  await memOn(a);
  const t = await mint(a);
  if (Date.now() % 60e3 > 50e3) await new Promise(r => setTimeout(r, 60e3 - (Date.now() % 60e3) + 50));
  const rs = await Promise.all(Array.from({ length: 60 }, () => withTok(t.token, 'GET', '/memory/items/abc')));
  assert.ok(rs.every(r => r.status === 400));
  const over = await withTok(t.token, 'POST', '/memory/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' });
  assert.equal(over.status, 429); assert.ok(Number(over.headers.get('retry-after')) >= 1);
  assert.equal((await a.j('GET', '/memory/items')).status, 200, 'débit de l’app intact');
  const card = (await a.j('GET', '/account')).body.memory;
  assert.ok(Date.now() - card.tokens[0].lastUsed < 60e3);
});

test('mémoire IA, Mon compte : carte (fiches, place, jetons sans valeur), révocation, désactivation, suppression de l’espace', M, async () => {
  const a = await space(), sp = sha(a.key);
  assert.deepEqual((await a.j('GET', '/account')).body.memory, { on: false, since: null, items: null, bytes: null, tokens: [], apps: [], max: 10, mcpUrl: U + '/memory/mcp' });
  assert.equal((await a.j('POST', '/account/memory/tokens', { label: 'x' })).status, 409, 'option coupée');
  await memOn(a);
  const c0 = (await a.j('GET', '/account')).body.memory;
  assert.deepEqual([c0.items, c0.bytes], [0, 0]);
  assert.ok(!fs.existsSync(path.join(MEM_DATA, sp)), 'carte affichée sans créer de dossier');
  await a.j('PUT', '/memory/items/compte-0001', mcard('compte-0001', 'Une'));
  const t = await mint(a), u = await mint(a, 'Script');
  const res = await fetch(U + '/account', { headers: a.H }), raw = await res.text(), card = JSON.parse(raw).memory;
  assert.equal(card.items, 1); assert.ok(card.bytes > 0);
  assert.deepEqual(card.tokens.map(x => x.label).sort(), ['Script', 'Vibe']);
  assert.ok(!raw.includes(t.token) && !raw.includes(sha(t.token)), 'ni valeur ni empreinte');
  // autre compte : ne révoque rien ici
  const b = await space();
  assert.equal((await b.j('POST', '/account/memory/revoke', { id: t.id })).status, 404);
  // « Mes fiches » de la page, par le vrai aiguillage ; un jeton de lecture n'y a pas droit
  assert.deepEqual((await a.j('POST', '/account/memory/search', { q: '', limit: 50 })).body.filter(h => h.kind === 'resume').map(h => [h.id, h.title]), [['compte-0001', 'Une']]);
  const recent = (await a.j('POST', '/account/memory/recent', { offset: 0, limit: 20 })).body; assert.deepEqual([recent.total, recent.items.map(h => h.id)], [1, ['compte-0001']]); assert.equal((await withTok(t.token, 'POST', '/account/memory/recent', {})).status, 401);
  assert.match((await a.j('POST', '/account/memory/item', { id: 'compte-0001' })).body.text, /Une/); assert.equal((await b.j('POST', '/account/memory/item', { id: 'compte-0001' })).status, 409, 'option coupée');
  assert.equal((await withTok(t.token, 'POST', '/account/memory/search', { q: '' })).status, 401);
  assert.equal((await a.j('POST', '/account/memory/revoke', { id: t.id })).status, 200);
  assert.equal((await withTok(t.token, 'GET', '/memory/items/compte-0001')).status, 401);
  assert.equal((await withTok(u.token, 'GET', '/memory/items/compte-0001')).status, 200);
  // espace bloqué depuis Mon compte : jeton refusé, puis de nouveau accepté
  await a.j('POST', '/account/block', { blocked: true });
  assert.equal((await withTok(u.token, 'GET', '/memory/items/compte-0001')).status, 403);
  await a.j('POST', '/account/block', { blocked: false });
  assert.equal((await withTok(u.token, 'GET', '/memory/items/compte-0001')).status, 200);
  await a.j('POST', '/account/memory', { on: false });
  assert.equal((await withTok(u.token, 'GET', '/memory/items/compte-0001')).status, 401, 'désactiver révoque');
  // suppression de l'espace : aucun jeton ne survit
  await memOn(a);
  const v = await mint(a);
  const left = () => sql(`SELECT COUNT(*) AS n FROM csm_memory_tokens WHERE space = '${sp}'`)[0].n + sql(`SELECT COUNT(*) AS n FROM csm_memory_rate WHERE space = '${sp}'`)[0].n;
  assert.ok(left() > 0);
  assert.equal((await a.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal((await withTok(v.token, 'GET', '/memory/items/compte-0001')).status, 401);
  assert.equal(left(), 0);
});

// ---------------------------------------------------------------- connexion OAuth au MCP distant (S-07) : faux client complet
test('mémoire IA, OAuth : un client part du 401, s’enregistre, est autorisé, cherche, renouvelle, puis perd l’accès ; rien dans les journaux', M, async () => {
  const a = await space(), b = await space(), sp = sha(a.key), secrets = [a.key];
  await memOn(a); await memOn(b);
  await a.j('PUT', '/memory/items/oauth-a-0001', mcard('oauth-a-0001', 'Certificat alpha'));
  await b.j('PUT', '/memory/items/oauth-b-0001', mcard('oauth-b-0001', 'Certificat beta'));
  // découverte
  const r401 = await fetch(U + '/memory/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r401.status, 401);
  const metaUrl = /resource_metadata="([^"]+)"/.exec(r401.headers.get('www-authenticate'))[1];
  assert.equal(metaUrl, U + '/.well-known/oauth-protected-resource/memory/mcp');
  const res = await (await fetch(metaUrl)).json();
  assert.deepEqual([res.resource, res.authorization_servers], [U + '/memory/mcp', [U]]);
  const as = await (await fetch(res.authorization_servers[0] + '/.well-known/oauth-authorization-server')).json();
  assert.equal(as.issuer, res.authorization_servers[0]);
  assert.equal((await fetch(U + '/.well-known/openid-configuration')).status, 404);
  assert.equal((await fetch(metaUrl, { method: 'HEAD' })).status, 200);
  // enregistrement, page, accord
  const H = { 'cf-connecting-ip': crypto.randomBytes(4).join('.') }, back = 'https://client.test/retour';
  const cli = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Client <essai>', redirect_uris: [back] }) })).json();
  const authorize = async (s, verifier) => {
    const q = new URLSearchParams({ response_type: 'code', client_id: cli.client_id, redirect_uri: back, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 'etat', resource: res.resource, scope: 'memory:read offline_access' }).toString();
    const page = await fetch(as.authorization_endpoint + '?' + q, { redirect: 'manual' }), html = await page.text();
    assert.equal(page.status, 200); assert.ok(html.includes('Client &lt;essai&gt;') && html.includes('client.test'));
    assert.match(page.headers.get('content-security-policy'), /form-action 'none'/);
    const send = headers => fetch(as.authorization_endpoint, { method: 'POST', redirect: 'manual', headers: { ...H, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ request: q }) });
    assert.equal((await send({ ...s.H, origin: 'https://pirate.test' })).status, 403);
    assert.equal((await send({ authorization: 'Bearer ' + 'z'.repeat(64), origin: U })).status, 401);
    const ok = await send({ ...s.H, origin: U });
    assert.equal(ok.status, 200);
    const u = new URL((await ok.json()).redirect);
    assert.deepEqual([u.origin + u.pathname, u.searchParams.get('state'), u.searchParams.get('iss')], [back, 'etat', U]);
    secrets.push(u.searchParams.get('code'), verifier);
    return u.searchParams.get('code');
  };
  const tokenCall = async f => { const r = await fetch(as.token_endpoint, { method: 'POST', headers: H, body: new URLSearchParams({ client_id: cli.client_id, ...f }) }), j = await r.json(); if (r.ok) secrets.push(j.access_token, j.refresh_token); return { status: r.status, body: j }; };
  const connect = async s => { const v = crypto.randomBytes(32).toString('base64url'); return (await tokenCall({ grant_type: 'authorization_code', code: await authorize(s, v), code_verifier: v, redirect_uri: back, resource: res.resource })).body; };
  assert.equal((await fetch(as.authorization_endpoint + '?client_id=' + cli.client_id + '&redirect_uri=https%3A%2F%2Fpirate.test', { redirect: 'manual' })).status, 400);
  // échange en parallèle : un seul gagne
  const v0 = crypto.randomBytes(32).toString('base64url'), c0 = await authorize(a, v0);
  assert.equal((await tokenCall({ grant_type: 'authorization_code', code: c0, code_verifier: 'x'.repeat(43) })).body.error, 'invalid_grant');
  const race = await Promise.all(Array.from({ length: 4 }, () => tokenCall({ grant_type: 'authorization_code', code: c0, code_verifier: v0 })));
  assert.equal(race.filter(r => r.status === 200).length, 1);
  const t = await connect(a);
  assert.deepEqual([t.token_type, t.expires_in, t.scope], ['Bearer', 3600, 'memory:read offline_access']);
  // usage : lecture de son espace, par le MCP seulement
  assert.equal((await mcp(t.access_token, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'essai', version: '1' } })).status, 200);
  assert.ok((await mcp(t.access_token, 'tools/list')).body.result.tools.every(x => x.annotations.readOnlyHint));
  const found = (await mcp(t.access_token, 'tools/call', { name: 'chercher', arguments: { q: 'certificat' } })).body.result.content[0].text;
  assert.match(found, /id oauth-a-0001/); assert.doesNotMatch(found, /beta/);
  assert.equal((await withTok(t.access_token, 'POST', '/memory/search', { q: 'x' })).status, 403);
  for (const [m, p] of [['GET', '/account'], ['GET', '/sessions'], ['DELETE', '/space'], ['POST', '/account/memory']]) assert.equal((await withTok(t.access_token, m, p, m === 'POST' ? { on: false } : undefined)).status, 401, `${m} ${p}`);
  assert.equal((await withTok(t.access_token, 'POST', '/memory/mcp?t=' + 'mem_at_' + 'f'.repeat(64), {})).status, 400, 'jeton dans l’adresse');
  // renouvellement : doublons en parallèle, même réponse
  const rs = await Promise.all([0, 1, 2].map(() => tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token })));
  assert.ok(rs.every(r => r.status === 200 && r.body.access_token === rs[0].body.access_token && r.body.refresh_token === rs[0].body.refresh_token), 'réponses identiques');
  const n = rs[0].body;
  assert.equal((await mcp(n.access_token, 'ping')).status, 200);
  // Mon compte : listée avec son nom, révoquée d'un clic
  const card = async () => (await a.j('GET', '/account')).body.memory;
  const app = (await card()).apps[0];
  assert.deepEqual([app.label, app.host], ['Client <essai>', 'client.test']);
  assert.equal((await b.j('POST', '/account/memory/revoke', { id: app.id })).status, 404);
  for (const x of (await card()).apps) assert.equal((await a.j('POST', '/account/memory/revoke', { id: x.id })).status, 200);
  assert.equal((await mcp(n.access_token, 'ping')).status, 401);
  assert.equal((await tokenCall({ grant_type: 'refresh_token', refresh_token: n.refresh_token })).body.error, 'invalid_grant');
  // option coupée, puis espace supprimé : plus aucun accès ni ligne
  const t2 = await connect(a);
  await a.j('POST', '/account/memory', { on: false });
  assert.equal((await mcp(t2.access_token, 'ping')).status, 401);
  await memOn(a);
  const t3 = await connect(a), v4 = crypto.randomBytes(32).toString('base64url'), c4 = await authorize(a, v4);
  assert.equal((await mcp(t3.access_token, 'ping')).status, 200);
  await until(() => sql(`SELECT COUNT(*) AS n FROM csm_audit WHERE space = '${sp}' AND action = 'accès mémoire autorisé'`)[0].n === 5);
  assert.equal((await a.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal((await mcp(t3.access_token, 'ping')).status, 401);
  assert.equal((await tokenCall({ grant_type: 'refresh_token', refresh_token: t3.refresh_token })).body.error, 'invalid_grant');
  assert.equal((await tokenCall({ grant_type: 'authorization_code', code: c4, code_verifier: v4 })).body.error, 'invalid_grant');
  for (const tb of ['csm_oauth_grants', 'csm_oauth_codes', 'csm_memory_rate']) assert.equal(sql(`SELECT COUNT(*) AS n FROM ${tb} WHERE space = '${sp}'`)[0].n, 0, tb);
  // ni code, ni jeton, ni clé, ni vérificateur dans les journaux et la base
  await new Promise(r => setTimeout(r, 400));
  const logs = [['Worker', devLog.join('')], ['service', memLog.join('')], ...['csm_audit', 'csm_oauth_clients', 'csm_oauth_grants', 'csm_oauth_codes', 'csm_memory_rate'].map(x => [x, JSON.stringify(sql('SELECT * FROM ' + x))])];
  assert.ok(secrets.length > 20);
  for (const [where, log] of logs) assert.ok(!secrets.some(v => log.includes(v)), `${where} : aucune valeur secrète`);
});

test('mémoire IA, OAuth : purge de nuit (tâche 17 3 * * *) des codes expirés ; la minuterie de 5 minutes n’y touche pas', M, async () => {
  sql("INSERT INTO csm_oauth_codes (h, grant_id, client, space, label, uri, challenge, resource, scope, exp) VALUES ('vieux-code', 'g', 'c', 'z', 'x', 'u', 'c', 'r', 's', 1)");
  await new Promise(r => setTimeout(r, 100)); // sql() bloque la boucle : laisse voir les connexions gardées que wrangler a fermées
  const left = () => sql("SELECT COUNT(*) AS n FROM csm_oauth_codes WHERE h = 'vieux-code'")[0].n;
  assert.equal((await fetch(U + '/__scheduled?cron=*/5+*+*+*+*')).status, 200);
  await new Promise(r => setTimeout(r, 300)); assert.equal(left(), 1);
  await new Promise(r => setTimeout(r, 100));
  assert.equal((await fetch(U + '/__scheduled?cron=17+3+*+*+*')).status, 200);
  await until(() => left() === 0);
});

// ---------------------------------------------------------------- effacement complet (S-06)
const MEM_TABLES = ['csm_memory_opt', 'csm_memory_rate', 'csm_memory_tokens', 'csm_oauth_grants', 'csm_oauth_codes', 'csm_memory_purge'];
const memRows = sp => ({ ...sql('SELECT ' + MEM_TABLES.map(t => `(SELECT COUNT(*) FROM ${t} WHERE space = '${sp}') AS ${t}`).join(', '))[0] });
const NO_ROW = Object.fromEntries(MEM_TABLES.map(t => [t, 0]));
const memDir = sp => fs.existsSync(path.join(MEM_DATA, sp));
const memFull = async () => {
  const s = await space(), sp = sha(s.key);
  await memOn(s);
  assert.equal((await s.j('PUT', '/memory/items/purge-0001', mcard('purge-0001', 'Certificat'))).status, 200);
  assert.equal((await s.j('POST', '/memory/search', { q: 'certificat' })).body.length > 0, true);
  const t = await mint(s), at = 'mem_at_' + crypto.randomBytes(32).toString('hex'), h = sha(at);
  sql(`INSERT INTO csm_oauth_grants (id, space, client, label, host, resource, scope, created, access_h, access_exp, family_h, refresh_h, exp) VALUES ('${h.slice(0, 16)}', '${sp}', 'c', 'x', 'h', '${U}/memory/mcp', 'memory:read', 1, '${h}', ${Date.now() + 3600e3}, '${h}', '${h}', ${Date.now() + 3600e3})`);
  await new Promise(r => setTimeout(r, 100)); // sql() bloque la boucle : laisse voir les connexions gardées que wrangler a fermées
  assert.equal((await mcp(at, 'ping')).status, 200);
  assert.ok(memDir(sp));
  return { s, sp, t, at };
};
// code retiré : jamais réinscrit (3.128.0). Le reste de l'essai le force dans la base : même revenue, la clé repart de zéro
const recreate = async s => {
  assert.equal((await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': crypto.randomBytes(4).join('.') }, body: JSON.stringify({ auth: sha(s.key) }) })).status, 409);
  sql(`DELETE FROM csm_revoked WHERE h = '${sha(s.key)}'`); sql(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${sha(s.key)}', ${Date.now()}, 'x')`);
  await new Promise(r => setTimeout(r, 100));
};

test('mémoire IA : désactiver efface fiches, index et accès ; réactiver repart de zéro ; autre compte intact', M, async () => {
  const x = await memFull(), other = await memFull();
  const r = await x.s.j('POST', '/account/memory', { on: false });
  assert.deepEqual(r.body, { on: false, since: null, changed: true, purged: true });
  assert.equal(memDir(x.sp), false);
  assert.equal((await withTok(x.t.token, 'GET', '/memory/items/purge-0001')).status, 401); assert.equal((await mcp(x.at, 'ping')).status, 401);
  assert.equal((await x.s.j('PUT', '/memory/items/purge-0002', mcard('purge-0002', 'x'))).status, 409);
  await memOn(x.s);
  assert.deepEqual((await x.s.j('GET', '/memory/items')).body, []);
  assert.equal((await withTok(other.t.token, 'GET', '/memory/items/purge-0001')).status, 200);
  assert.equal((await other.s.j('GET', '/memory/items')).body.length, 1);
});

test('mémoire IA : suppression d’un espace (Mon compte, changement de code, administrateur, effacement à distance) : option, accès et fiches effacés ; même clé : off, vide', M, async () => {
  const ok = await fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.9.77' }, body: JSON.stringify({ password: ADMIN_PASS, code: await freshTotp() }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0], other = await memFull();
  const adm = async (p, body) => (await fetch(U + '/admin/api/' + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const ways = {
    'Mon compte': x => x.s.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' }),
    'changement de code': x => x.s.j('DELETE', '/space'),
    'inactifs (admin)': async x => { sql(`UPDATE csm_spaces SET createdAt = 1 WHERE space = '${x.sp}'`); await new Promise(r => setTimeout(r, 100)); assert.equal((await adm('purge', { spaces: [x.sp], days: 30 })).deleted, 1); },
    'effacement à distance (admin)': async x => { await fetch(U + '/sessions', { headers: { ...x.s.H, 'x-csm-dev': 'abcabcabcabc', 'x-csm-machine': 'pc' } }); await until(() => sql(`SELECT COUNT(*) AS n FROM csm_devices WHERE space = '${x.sp}'`)[0].n); await new Promise(r => setTimeout(r, 100)); assert.equal((await adm('wipe', { space: x.sp, dev: '*', online: true })).ok, true); },
  };
  for (const [name, go] of Object.entries(ways)) {
    const x = await memFull();
    await go(x);
    assert.deepEqual(memRows(x.sp), NO_ROW, name); await new Promise(r => setTimeout(r, 100));
    assert.equal(memDir(x.sp), false, name);
    assert.equal((await withTok(x.t.token, 'GET', '/memory/items/purge-0001')).status, 401, name); assert.equal((await mcp(x.at, 'ping')).status, 401, name);
    if (!/distance/.test(name)) await recreate(x.s);
    else {
      // ordre en cours : plus rien sans clé de machine ; confirmé, une machine neuve approuvée par l'administrateur continue
      assert.equal((await x.s.j('GET', '/memory/items')).status, 426);
      await fetch(U + '/wipe/done', { method: 'POST', headers: { ...x.s.H, 'x-csm-dev': 'abcabcabcabc' } });
      assert.equal((await x.s.j('POST', '/account/forget', { dev: 'abcabcabcabc' })).status, 403);
      const neuf = { 'x-csm-dev': 'dedededede01' }, k = await (await fetch(U + '/device', { method: 'POST', headers: { ...x.s.H, ...neuf } })).json();
      const { code } = await (await fetch(U + '/sessions', { headers: { ...x.s.H, ...neuf, 'x-csm-dev-key': k.token } })).json();
      assert.equal((await adm('device', { space: x.sp, dev: neuf['x-csm-dev'], approve: true, code })).ok, true);
      Object.assign(x.s.H, neuf, { 'x-csm-dev-key': k.token });
    }
    assert.deepEqual((await x.s.j('GET', '/account/memory')).body, { on: false, since: null }, name);
    await memOn(x.s);
    assert.deepEqual((await x.s.j('GET', '/memory/items')).body, [], name);
  }
  assert.equal((await withTok(other.t.token, 'GET', '/memory/items/purge-0001')).status, 200, 'autre compte intact');
});

test('mémoire IA : jetons, activation et envois lancés en même temps que la suppression : rien ne survit', M, async () => {
  for (let i = 0; i < 4; i++) {
    const x = await memFull();
    await Promise.all([
      ...[0, 1, 2].map(k => x.s.j('POST', '/account/memory/tokens', { label: 'n' + k })), ...[0, 1, 2].map(k => x.s.j('PUT', '/memory/items/course-000' + k, mcard('course-000' + k, 'x'))),
      x.s.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' }), x.s.j('POST', '/account/memory', { on: true }), x.s.j('POST', '/memory/search', { q: 'x' }), x.s.j('POST', '/account/memory', { on: true })]);
    const { csm_memory_rate: _compteurs, ...rows } = memRows(x.sp), { csm_memory_rate: _aussi, ...none } = NO_ROW;
    assert.deepEqual(rows, none); assert.equal(memDir(x.sp), false);
    await new Promise(r => setTimeout(r, 100));
  }
});

test('mémoire IA : service arrêté → désactivation et suppression réussies quand même, fiches effacées à son retour par les tâches planifiées', M, async () => {
  const x = await memFull(), y = await memFull();
  await memDown();
  assert.deepEqual((await x.s.j('POST', '/account/memory', { on: false })).body, { on: false, since: null, changed: true, purged: false });
  assert.equal((await x.s.j('GET', '/account')).body.memory.purging, true);
  assert.equal((await y.s.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal((await y.s.j('GET', '/sessions')).status, 401, 'espace supprimé');
  assert.equal((await x.s.j('POST', '/account/memory', { on: true })).status, 503);
  assert.deepEqual([memDir(x.sp), memDir(y.sp)], [true, true]);
  await memUp();
  assert.equal((await fetch(U + '/__scheduled?cron=*/5+*+*+*+*')).status, 200);
  await until(() => !memDir(x.sp) && !memDir(y.sp));
  await until(() => memRows(x.sp).csm_memory_purge + memRows(y.sp).csm_memory_purge === 0);
  // la tâche de nuit reprend aussi, et retire les compteurs périmés
  sql(`INSERT INTO csm_memory_purge (space, at) VALUES ('${x.sp}', 1)`); sql(`INSERT INTO csm_memory_rate (space, kind, win, n) VALUES ('${x.sp}', 'read', 1, 1) ON CONFLICT(space, kind) DO UPDATE SET win = 1`);
  await new Promise(r => setTimeout(r, 100));
  assert.equal((await fetch(U + '/__scheduled?cron=17+3+*+*+*')).status, 200);
  await until(() => memRows(x.sp).csm_memory_purge === 0 && sql(`SELECT COUNT(*) AS n FROM csm_memory_rate WHERE space = '${x.sp}' AND kind = 'read'`)[0].n === 0);
});

// en dernier : retire les tables de la mémoire de la base de ce passage (serveur mis à jour sans les migrations)
test('suppression d’un espace sur un serveur sans les tables de la mémoire : réussie', { skip: MEMORY }, async () => {
  const s = await space(), sp = sha(s.key);
  for (const t of [...MEM_TABLES, 'csm_oauth_clients']) sql(`DROP TABLE ${t}`);
  await new Promise(r => setTimeout(r, 100));
  assert.equal((await s.j('POST', '/account/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  assert.equal((await s.j('GET', '/sessions')).status, 401);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM csm_spaces WHERE space = '${sp}'`)[0].n, 0);
});
