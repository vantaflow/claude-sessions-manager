// Tests du Worker de synchro sur un vrai runtime local (wrangler dev : D1 et Durable Objects locaux, dossier temporaire).
// CSM_TEST_STORE=s3 : mêmes tests avec le stockage de secours S3, contre un faux serveur S3 (test/s3-mock.mjs).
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

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
// wrangler lancé par node directement : même commande sous Linux, macOS et Windows
const WRANGLER = process.execPath, W = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const PORT = 8800 + Math.floor(Math.random() * 500);
const U = `http://127.0.0.1:${PORT}`;
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-worker-'));
let dev, s3, turso, tdb;
// CSM_TEST_DB=turso : métadonnées sur un faux serveur Turso (test/turso-mock.mjs) au lieu de D1
const TURSO = process.env.CSM_TEST_DB === 'turso', TFILE = path.join(STATE, 'turso.sqlite');

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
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
  // passage S3 : backoffice au code TOTP seul (sans ADMIN_PASSWORD_HASH)
  const vars = ['RELAY_STALE_MS:1500', 'STORE_EPOCH:test-epoch', `ADMIN_TOTP:${ADMIN_TOTP}`];
  if (!TOTP_ONLY) vars.push(`ADMIN_PASSWORD_HASH:${ADMIN_HASH}`);
  if (process.env.CSM_TEST_STORE !== 's3') vars.push('STORE:do'); // wrangler.toml peut viser S3 (production) : stockage choisi par le test
  if (TURSO) vars.push(`TURSO_URL:http://127.0.0.1:${turso.port}`, 'TURSO_TOKEN:jeton-test');
  if (process.env.CSM_TEST_STORE === 's3') {
    s3 = await startS3Mock('csm-test');
    vars.push('STORE:s3', `S3_ENDPOINT:http://127.0.0.1:${s3.port}`, 'S3_BUCKET:csm-test', 'S3_REGION:test', 'S3_KEY_ID:id', 'S3_SECRET:secret');
  }
  dev = spawn(WRANGLER, [W, 'dev', '--local', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', STATE, '--test-scheduled', ...vars.flatMap(v => ['--var', v]), '--show-interactive-dev-session=false'], { cwd: DIR, stdio: process.env.CSM_TEST_LOG ? ['ignore', fs.openSync(process.env.CSM_TEST_LOG, 'w'), fs.openSync(process.env.CSM_TEST_LOG + '.err', 'w')] : 'ignore' });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(U + '/health')).ok) return; } catch { }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev ne répond pas');
});
after(() => { dev?.kill(); s3?.close(); turso?.close(); tdb?.close(); try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { } }); // Windows : fichiers encore verrouillés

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
