// Tests du Worker de synchro sur un vrai runtime local (wrangler dev : D1 et Durable Objects locaux, dossier temporaire).
// CSM_TEST_STORE=s3 : mêmes tests avec le stockage de secours S3, contre un faux serveur S3 (test/s3-mock.mjs).
// CSM_TEST_GDRIVE=1 : passage « gdrive » : faux Google (test/google-mock.mjs) démarré, migration de la copie Drive
// appliquée et vérifiée, Worker lancé avec GDRIVE_TEST=1 vers le faux Google et des identifiants factices ; les tests
// propres à la copie Drive (ignorés dans les autres passages) tournent. Sans ce passage : fonction absente (404).
// GDRIVE_TEST / GDRIVE_TEST_BASE sont réservés aux tests (src/gdrive-config.js) : jamais dans wrangler.toml.
// npm test (dans sync-worker/) ; aussi lancé par GitHub Actions avant chaque déploiement.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// empreinte d'un compte Google en base : HMAC du permissionId par GDRIVE_KEY
const acctOf = id => crypto.createHmac('sha256', GDRIVE_KEY).update('csm-gdrive-acct|' + id).digest('hex');
async function space() {
  const key = crypto.randomBytes(16).toString('hex');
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
const sql = cmd => TURSO ? (tdb || (tdb = openDb(TFILE))).prepare(cmd).all() : JSON.parse(execFileSync(WRANGLER, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--json', '--command', cmd], { cwd: DIR, encoding: 'utf8' }))[0].results;
const usage = key => sql(`SELECT bytes FROM csm_usage WHERE space = '${sha(key)}'`)[0]?.bytes || 0;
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
after(async () => { dev?.kill(); s3?.close(); turso?.close(); tdb?.close(); await google?.close(); try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { } }); // Windows : fichiers encore verrouillés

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
  assert.equal((await fetch(`${U}/salon/send?id=${id}&m=${A}`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'x'.repeat(60000) }) })).status, 400, 'trop long');
  assert.equal((await fetch(`${U}/salon?id=${id}`, { method: 'DELETE', headers: H })).status, 200);
  assert.equal((await fetch(`${U}/salon/send?id=${id}&m=${A}`, { method: 'POST', headers: H, body: JSON.stringify({ d: 'apres' }) })).status, 404, 'fermé');
  for (const w of [a, late]) w.close();
});

test('sécurité : effacement à distance d’une seule machine, espace bloqué, backoffice (mot de passe + TOTP, limite d’essais)', async () => {
  const s = await space();
  const A = 'aaaaaaaaaaaa', B = 'bbbbbbbbbbbb';
  const as = (dev, method, p, body) => fetch(U + p, { method, headers: { ...s.H, 'content-type': 'application/json', 'x-csm-dev': dev, 'x-csm-machine': encodeURIComponent(dev === A ? 'PC bureau' : 'Portable volé') }, body: body && JSON.stringify(body) });
  assert.equal((await as(A, 'GET', '/sessions')).status, 200);
  assert.equal((await as(B, 'GET', '/sessions')).status, 200);
  // 3.93 : nom choisi dans CSM (x-csm-user), montré dans le backoffice
  assert.equal((await fetch(U + '/sessions', { headers: { ...s.H, 'x-csm-dev': A, 'x-csm-user': encodeURIComponent('Khalil é') } })).status, 200);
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
  assert.equal((await as(B, 'GET', '/sessions')).status, 200, 'ordre exécuté : plus de 410');
  // backoffice
  assert.equal((await fetch(U + '/admin')).status, 200);
  assert.equal((await fetch(U + '/admin/api/spaces')).status, 401, 'connexion requise');
  const login = (password, code, ip = '10.0.0.1') => fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ password, code }) });
  assert.equal((await login(ADMIN_PASS, '000000')).status, 401, 'mauvais code TOTP');
  if (TOTP_ONLY) assert.ok(!(await (await fetch(U + '/admin')).text()).includes('id="pwField">'), 'champ mot de passe caché');
  else assert.equal((await login('faux', totpNow())).status, 401, 'mauvais mot de passe');
  const ok = await login(TOTP_ONLY ? undefined : ADMIN_PASS, totpNow());
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  const adm = (p, body) => fetch(U + '/admin/api/' + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const sp = (await (await adm('spaces')).json()).spaces.find(x => x.space === sha(s.key));
  assert.ok(sp, 'espace listé');
  assert.equal(sp.user, 'Khalil é', 'nom choisi dans CSM');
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
  assert.equal((await as(A, 'GET', '/sessions')).status, 200, 'débloqué');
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
  assert.match(await r.text(), /csmRemoteCrypto/);
  const js = await (await fetch(`${U}/web/remote-crypto.js`)).text();
  assert.equal(js, fs.readFileSync(path.join(DIR, '..', 'public', 'remote-crypto.js'), 'utf8'), 'web/remote-crypto.txt = public/remote-crypto.js (copier après un changement)');
});

// ---- 3.94 : page Mon compte, machine coupée, journal, place propre, salons et nettoyage dans le backoffice
test('Mon compte et backoffice étendu : machine coupée, blocage par l’utilisateur, journal, place, salons, nettoyage', async () => {
  const s = await space();
  const A = 'cccccccccccc', B = 'dddddddddddd';
  const as = (dev, method, p, body, ver = '3.94.0') => fetch(U + p, { method, headers: { ...s.H, 'content-type': 'application/json', 'x-csm-dev': dev, 'x-csm-version': ver, 'x-csm-machine': encodeURIComponent(dev === A ? 'Bureau' : 'Portable') }, body: body && JSON.stringify(body) });
  const acc = (p, body) => s.j(body ? 'POST' : 'GET', '/account' + p, body); // page Mon compte : clé seule, sans machine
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
  assert.equal((await acc('/wipe', { dev: B })).status, 200);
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
  const ok = await fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ password: TOTP_ONLY ? undefined : ADMIN_PASS, code: totpNow() }) });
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
  assert.equal((await fetch(U + '/sessions', { headers: { ...s.H, 'x-csm-user': encodeURIComponent('<b>Khalil & "Co"</b>') } })).status, 200);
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
  assert.ok(r.text.includes('&lt;b&gt;Khalil &amp; &quot;Co&quot;&lt;/b&gt;'), 'nom de l’espace échappé');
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
