// Tests de la copie miroir (src/mirror.js) : base Turso factice (test/turso-mock.mjs, via src/turso.js) et faux Google.
// mirrorPut : copie après le serveur, idempotence (un seul fichier par clé), état broken, erreurs sans effet ;
// mirrorDrop : marquage del = 1 sans appel Google ; budget de sous-requêtes. Valeurs factices seulement.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGoogleMock } from './google-mock.mjs';
import { startTursoMock, openDb } from './turso-mock.mjs';
import { startS3Mock } from './s3-mock.mjs';
import { tursoDb } from '../src/turso.js';
import { sealToken, forgetToken } from '../src/gdrive.js';
import { mirrorPut, mirrorDrop, markBroken, mirrorCatchUp, mirrorStatus } from '../src/mirror.js';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const CLIENT_ID = 'client-factice.apps.googleusercontent.com', CLIENT_SECRET = 'secret-factice';
const KEY = 'cle-factice-de-test-0123456789abcdef-0123456789';
const V = c => c.repeat(32);
let g, turso, s3, file, env, db, n = 0;

before(async () => {
  g = await startGoogleMock({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'csm-mirror-')), 'db.sqlite');
  db = openDb(file);
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(DIR, 'migrations', '2026-12-21-gdrive-copie.sql'), 'utf8'));
  turso = await startTursoMock(file, 'jeton-factice');
  const base = { TURSO_URL: `http://127.0.0.1:${turso.port}`, TURSO_TOKEN: 'jeton-factice' };
  s3 = await startS3Mock('csm-test');
  base.STORE = 's3'; Object.assign(base, { S3_ENDPOINT: `http://127.0.0.1:${s3.port}`, S3_BUCKET: 'csm-test', S3_REGION: 'test', S3_KEY_ID: 'id', S3_SECRET: 'secret' });
  env = { ...base, GDRIVE_CLIENT_ID: CLIENT_ID, GDRIVE_CLIENT_SECRET: CLIENT_SECRET, GDRIVE_KEY: KEY, GDRIVE_TEST: '1', GDRIVE_TEST_BASE: g.base, DB: tursoDb(base), _url: new URL('http://127.0.0.1:8799/') }; // hôte servi local (SEC-3)
});
after(async () => { await g.close(); s3.close(); turso.close(); db.close(); });
beforeEach(() => { g.reset(); });

// espace branché : compte du faux Google, jeton scellé, dossier « CSM Sync »
async function branched() {
  const space = String(++n).padStart(64, 'e'), account = g.addAccount();
  const { refresh } = await grantRefresh(account);
  const tok = await sealToken(env, space, refresh);
  const folder = await createFolder(account, refresh);
  db.prepare("INSERT INTO csm_gdrive (space, tok, acct, folder, state, since, at) VALUES (?, ?, 'acct', ?, 'ok', 1, 1)").run(space, tok, folder);
  forgetToken(space);
  return { space, tok, folder, account };
}
// jeton de rafraîchissement obtenu par le parcours OAuth du faux Google
async function grantRefresh(account) {
  const redirect = 'https://sync.example.test/gdrive/callback';
  const verifier = 'v'.repeat(43);
  const challenge = (await import('node:crypto')).createHash('sha256').update(verifier).digest('base64url');
  const code = g.issueCode({ account, redirectUri: redirect, challenge, offline: true });
  const r = await fetch(g.base + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code_verifier: verifier }) });
  const j = await r.json();
  return { refresh: j.refresh_token, access: j.access_token };
}
async function createFolder(account, refresh) {
  const t = await (await fetch(g.base + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }) })).json();
  const r = await fetch(g.base + '/drive/v3/files?fields=id', { method: 'POST', headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'CSM Sync', mimeType: 'application/vnd.google-apps.folder' }) });
  return (await r.json()).id;
}
// ctx factice : waitUntil garde les promesses, run() les attend
const fakeCtx = () => { const ps = []; return { waitUntil: p => ps.push(p), run: () => Promise.all(ps) }; };
// ligne du morceau sur le serveur (ADV-1 : la copie n'écrit sa ligne que si le morceau existe encore)
const partRow = k => { const [space, uid, ver, n] = k.split('/'); db.prepare('INSERT OR IGNORE INTO csm_parts (space, uid, ver, n, size, at, ok) VALUES (?, ?, ?, ?, 1, 1, 0)').run(space, uid, ver, Number(n)); };
const put = async (space, key, body) => { partRow(key); const ctx = fakeCtx(); mirrorPut(env, ctx, space, key, body); await ctx.run(); };
const rows = space => db.prepare('SELECT k, fid, del FROM csm_gdrive_files WHERE space = ? ORDER BY k').all(space);
const inFolder = folder => [...g.files.values()].filter(f => f.parents.includes(folder));
const key = (space, i = 0, ver = V('a')) => `${space}/sess-aaaaaa/${ver}/${i}`;

test('mirrorPut : copie le morceau dans le dossier et retient son id', async () => {
  const s = await branched();
  await put(s.space, key(s.space), new Uint8Array([1, 2, 3]));
  const files = inFolder(s.folder);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, `sess-aaaaaa-${V('a')}-0`);
  assert.deepEqual([...files[0].data], [1, 2, 3]);
  assert.deepEqual(rows(s.space).map(r => ({ ...r })), [{ k: key(s.space), fid: files[0].id, del: 0 }]);
});

test('mirrorPut : sans ligne, sans jeton ou state broken → aucun appel Google', async () => {
  const s = await branched();
  db.prepare("UPDATE csm_gdrive SET state = 'broken' WHERE space = ?").run(s.space);
  const g0 = g.calls.length;
  await put(s.space, key(s.space), new Uint8Array([1]));
  await put('f'.repeat(64), key('f'.repeat(64)), new Uint8Array([1]));
  assert.equal(g.calls.length, g0);
  assert.equal(rows(s.space).length, 0);
  // sans configuration Drive : aucune requête du tout
  const t0 = turso.requests();
  const ctx = fakeCtx();
  mirrorPut({ DB: env.DB }, ctx, s.space, key(s.space), new Uint8Array([1]));
  await ctx.run();
  assert.equal(turso.requests(), t0);
});

test('mirrorPut : remplacement d’une clé → un seul fichier (l’ancien effacé)', async () => {
  const s = await branched();
  await put(s.space, key(s.space), new Uint8Array([1]));
  await put(s.space, key(s.space), new Uint8Array([2]));
  const files = inFolder(s.folder);
  assert.equal(files.length, 1);
  assert.deepEqual([...files[0].data], [2]);
  assert.equal(rows(s.space)[0].fid, files[0].id);
});

test('mirrorPut : deux écritures concurrentes de la même clé → un seul fichier, celui retenu en base', async () => {
  const s = await branched();
  const ctx = fakeCtx();
  partRow(key(s.space));
  mirrorPut(env, ctx, s.space, key(s.space), new Uint8Array([1]));
  mirrorPut(env, ctx, s.space, key(s.space), new Uint8Array([2]));
  await ctx.run();
  const files = inFolder(s.folder);
  assert.equal(files.length, 1, 'un seul fichier');
  assert.equal(rows(s.space).length, 1);
  assert.equal(rows(s.space)[0].fid, files[0].id);
});

test('mirrorPut : clé marquée effacée puis réécrite → del remis à 0, un seul fichier', async () => {
  const s = await branched();
  await put(s.space, key(s.space), new Uint8Array([1]));
  await mirrorDrop(env, [{ space: s.space, uid: 'sess-aaaaaa', ver: V('a'), n: 0 }]);
  await put(s.space, key(s.space), new Uint8Array([2]));
  assert.equal(inFolder(s.folder).length, 1);
  assert.equal(rows(s.space)[0].del, 0);
});

test('mirrorPut : invalid_grant → state broken (gardé sur le jeton) ; 429, quota plein, 500 → rien', async () => {
  for (const [inj, broken] of [[{ op: 'token', status: 400, reason: 'invalid_grant' }, true], [{ op: 'upload', status: 429, reason: 'rateLimitExceeded' }, false],
    [{ op: 'upload', status: 403, reason: 'storageQuotaExceeded' }, false], [{ op: 'upload', status: 500, reason: 'backendError' }, false]]) {
    const s = await branched();
    g.inject(inj);
    await put(s.space, key(s.space), new Uint8Array([1]));
    const st = db.prepare('SELECT state FROM csm_gdrive WHERE space = ?').get(s.space).state;
    assert.equal(st, broken ? 'broken' : 'ok', inj.reason);
    assert.equal(rows(s.space).length, 0, inj.reason);
    assert.equal(inFolder(s.folder).length, 0, inj.reason);
  }
});

test('markBroken : sans effet si le jeton a changé (rebranchement entre-temps)', async () => {
  const s = await branched();
  await markBroken(env, s.space, 'v1.autre-jeton');
  assert.equal(db.prepare('SELECT state FROM csm_gdrive WHERE space = ?').get(s.space).state, 'ok');
  await markBroken(env, s.space, s.tok);
  assert.equal(db.prepare('SELECT state FROM csm_gdrive WHERE space = ?').get(s.space).state, 'broken');
});

test('mirrorDrop : del = 1 pour les clés copiées, aucun appel Google, une requête par lot', async () => {
  const s = await branched();
  for (const i of [0, 1, 2]) await put(s.space, key(s.space, i), new Uint8Array([i]));
  const g0 = g.calls.length, t0 = turso.requests();
  await mirrorDrop(env, [0, 1].map(i => ({ space: s.space, uid: 'sess-aaaaaa', ver: V('a'), n: i })));
  assert.equal(g.calls.length, g0, 'aucun appel Google');
  assert.equal(turso.requests() - t0, 1, 'une seule requête');
  assert.deepEqual(rows(s.space).map(r => r.del), [1, 1, 0]);
  assert.equal(inFolder(s.folder).length, 3, 'rien effacé sur Drive (S-04)');
  // rien à faire ou Drive non configuré : aucune requête ; erreur de base avalée
  const t1 = turso.requests();
  await mirrorDrop(env, []);
  await mirrorDrop({ DB: env.DB }, [{ space: s.space, uid: 'sess-aaaaaa', ver: V('a'), n: 2 }]);
  assert.equal(turso.requests(), t1);
  await mirrorDrop({ ...env, DB: { prepare: () => { throw new Error('base en panne'); } } }, [{ space: s.space, uid: 'u', ver: V('a'), n: 0 }]);
});

test('budget : mirrorPut ≤ 8 sous-requêtes (remplacement, jeton à rafraîchir)', async () => {
  const s = await branched();
  await put(s.space, key(s.space), new Uint8Array([1]));
  forgetToken(s.space);
  const g0 = g.calls.length, t0 = turso.requests();
  await put(s.space, key(s.space), new Uint8Array([2]));
  const used = g.calls.length - g0 + turso.requests() - t0;
  assert.ok(used <= 8, `sous-requêtes : ${used}`);
});

// ---------------------------------------------------------------- rattrapage nocturne et état (S-04)
// morceau validé sur le serveur (version en vigueur), contenu dans le stockage S3 factice
function part(space, uid, ver, i, data = Buffer.from(`${uid}-${i}`), ok = 1) {
  db.prepare('INSERT OR REPLACE INTO csm_parts (space, uid, ver, n, size, at, ok) VALUES (?, ?, ?, ?, ?, 1, ?)').run(space, uid, ver, i, data.length, ok);
  s3.objects.set(`${space}/${uid}/${ver}/${i}`, data);
}
function current(space, uid, ver, chunks) {
  db.prepare("INSERT OR REPLACE INTO csm_transcripts (space, uid, cid, ver, chunks, size, updatedAt) VALUES (?, ?, 'c', ?, ?, 1, 1)").run(space, uid, ver, chunks);
}
const httpCalls = () => g.calls.filter(c => c.op !== 'batch.delete').length; // requêtes HTTP réelles (batch = 1)
const gstate = space => db.prepare('SELECT state, last_ok FROM csm_gdrive WHERE space = ?').get(space);
// les autres espaces branchés par les tests précédents ne gênent pas : on les met à l'écart
const isolate = () => db.prepare("UPDATE csm_gdrive SET state = 'broken'").run();

test('mirrorCatchUp : copie les morceaux en vigueur manquants (ni ancienne version, ni en attente), last_ok mis à jour', async () => {
  isolate();
  const s = await branched(), u = 'sess-rattr1';
  current(s.space, u, V('b'), 2);
  part(s.space, u, V('b'), 0); part(s.space, u, V('b'), 1);
  part(s.space, u, V('a'), 0); // ancienne version
  part(s.space, 'sess-attente', V('c'), 0, undefined, 0); // jamais validé
  assert.deepEqual({ ...(await mirrorStatus(env, s.space)), since: 0, at: 0 }, { on: true, state: 'late', late: 2, since: 0, at: 0 });
  await mirrorCatchUp(env);
  const files = inFolder(s.folder).map(f => f.name).sort();
  assert.deepEqual(files, [`${u}-${V('b')}-0`, `${u}-${V('b')}-1`]);
  assert.equal(rows(s.space).length, 2);
  assert.ok(gstate(s.space).last_ok > 0, 'last_ok');
  const st = await mirrorStatus(env, s.space);
  assert.deepEqual([st.on, st.state, st.late, st.since, st.at], [true, 'ok', 0, 1, gstate(s.space).last_ok]);
  // rien à faire : aucun appel Google
  const g0 = g.calls.length;
  await mirrorCatchUp(env);
  assert.equal(g.calls.length, g0);
});

test('mirrorCatchUp : espace bloqué, rien ne part vers Drive ; la copie reprend au déblocage', async () => {
  isolate();
  const s = await branched(), u = 'sess-bloque';
  current(s.space, u, V('b'), 1); part(s.space, u, V('b'), 0);
  db.prepare("INSERT INTO csm_blocked (space, at, reason, origin) VALUES (?, 1, '', 'admin')").run(s.space);
  await mirrorCatchUp(env);
  assert.equal(inFolder(s.folder).length, 0);
  db.prepare('DELETE FROM csm_blocked WHERE space = ?').run(s.space);
  await mirrorCatchUp(env);
  assert.equal(inFolder(s.folder).length, 1);
});

test('mirrorCatchUp : suppressions marquées effacées dans Drive par lot, seules les réussites retirent les lignes', async () => {
  isolate();
  const s = await branched();
  for (const i of [0, 1, 2]) await put(s.space, key(s.space, i), new Uint8Array([i]));
  await mirrorDrop(env, [0, 1, 2].map(i => ({ space: s.space, uid: 'sess-aaaaaa', ver: V('a'), n: i })));
  g.inject({ op: 'batch', status: 500, reason: 'backendError' });
  await mirrorCatchUp(env);
  assert.equal(rows(s.space).length, 3, 'échec : lignes gardées');
  assert.equal(inFolder(s.folder).length, 3);
  g.clearInjections();
  const b0 = g.count('batch');
  await mirrorCatchUp(env);
  assert.equal(g.count('batch') - b0, 1, 'un seul /batch');
  assert.equal(inFolder(s.folder).length, 0, 'effacés dans Drive');
  assert.equal(rows(s.space).length, 0, 'lignes retirées');
});

test('mirrorCatchUp : 3 espaces et 15 appels Google au plus, rotation équitable, sous-requêtes bornées', async () => {
  isolate();
  const sp = [];
  for (let i = 0; i < 5; i++) {
    const s = await branched();
    current(s.space, 'sess-rot', V('a'), 3);
    for (const j of [0, 1, 2]) part(s.space, 'sess-rot', V('a'), j);
    sp.push(s);
  }
  const g0 = httpCalls(), t0 = turso.requests(), q0 = s3.requests();
  await mirrorCatchUp(env);
  const gUsed = httpCalls() - g0, used = gUsed + turso.requests() - t0 + s3.requests() - q0;
  assert.ok(gUsed <= 15, `appels Google : ${gUsed}`);
  assert.ok(used <= 40, `sous-requêtes : ${used}`);
  const done = () => sp.filter(s => rows(s.space).length > 0).length;
  // budget global avec marge (ADV-2) : pire cas réservé par morceau, donc au moins deux espaces servis par nuit
  assert.ok(done() >= 2 && done() <= 3, `espaces servis : ${done()}`);
  const full = () => sp.filter(s => rows(s.space).length === 3).length;
  for (let i = 0; i < 5 && full() < 5; i++) await mirrorCatchUp(env);
  assert.equal(full(), 5, 'les autres les nuits suivantes');
  for (const s of sp) assert.equal((await mirrorStatus(env, s.space)).state, 'ok');
  console.log(`# rattrapage (5 espaces en retard) : ${gUsed} appels Google, ${used} sous-requêtes`);
});

test('mirrorCatchUp : jeton révoqué → broken, espace exclu ensuite ; panne Drive (500) → pas d’exception, les autres servis', async () => {
  isolate();
  const a = await branched(), b = await branched(), c = await branched();
  for (const s of [a, b, c]) { current(s.space, 'sess-x', V('a'), 1); part(s.space, 'sess-x', V('a'), 0); }
  g.revokeAll(a.account);
  forgetToken(a.space);
  forgetToken(b.space);
  g.inject({ op: 'upload', status: 500, reason: 'backendError', times: 3 });
  await mirrorCatchUp(env);
  assert.equal(gstate(a.space).state, 'broken');
  assert.deepEqual((await mirrorStatus(env, a.space)).state, 'broken');
  g.clearInjections();
  await mirrorCatchUp(env);
  assert.equal(rows(b.space).length + rows(c.space).length, 2, 'les autres copiés');
  const g0 = g.calls.length;
  await mirrorCatchUp(env);
  assert.equal(g.calls.length, g0, 'espace broken exclu');
  // base en panne ou Drive non configuré : jamais d'exception
  await mirrorCatchUp({ ...env, DB: { prepare: () => { throw new Error('base en panne'); } } });
  await mirrorCatchUp({ DB: env.DB });
});

test('mirrorStatus : non branché → on false ; Drive non configuré → undefined', async () => {
  assert.deepEqual(await mirrorStatus(env, 'd'.repeat(64)), { on: false, state: 'ok', late: 0, since: 0, at: 0 });
  assert.equal(await mirrorStatus({ DB: env.DB }, 'd'.repeat(64)), undefined);
});

test('mirrorCatchUp : un espace en erreur Drive (non broken) ne monopolise pas les places (rotation sur tried)', async () => {
  isolate();
  const sp = [];
  for (let i = 0; i < 4; i++) {
    const s = await branched();
    current(s.space, 'sess-tour', V('a'), 1);
    part(s.space, 'sess-tour', V('a'), 0);
    sp.push(s);
  }
  for (const s of sp.slice(1)) db.prepare('UPDATE csm_gdrive SET at = 2 WHERE space = ?').run(s.space); // le premier passe en tête
  // le premier échoue toujours (500 sur ses envois) ; les autres doivent être servis à leur tour
  const bad = sp[0];
  g.inject({ op: 'upload', status: 500, reason: 'backendError', times: 1000 });
  await mirrorCatchUp(env, { spaces: 1, calls: 15 });
  g.clearInjections();
  assert.equal(gstate(bad.space).state, 'ok', 'pas broken');
  assert.ok(db.prepare('SELECT tried FROM csm_gdrive WHERE space = ?').get(bad.space).tried > 0, 'tentative datée même en échec');
  for (let i = 0; i < 3; i++) await mirrorCatchUp(env, { spaces: 1, calls: 15 });
  for (const s of sp.slice(1)) assert.equal(rows(s.space).length, 1, 'servi malgré l’espace en erreur');
});

test('mirrorStatus : une ligne del = 1 sur un morceau en vigueur ne compte pas comme copiée (late)', async () => {
  isolate();
  const s = await branched();
  current(s.space, 'sess-del', V('a'), 1);
  part(s.space, 'sess-del', V('a'), 0);
  db.prepare('INSERT INTO csm_gdrive_files (space, k, fid, del) VALUES (?, ?, ?, 1)').run(s.space, `${s.space}/sess-del/${V('a')}/0`, 'fid-factice');
  const st = await mirrorStatus(env, s.space);
  assert.deepEqual([st.state, st.late], ['late', 1]);
});

// ---------------------------------------------------------------- corrections des audits (ADV-1 à ADV-3, statut protégé)
const dropPart = k => { const [space, uid, ver, n] = k.split('/'); db.prepare('DELETE FROM csm_parts WHERE space = ? AND uid = ? AND ver = ? AND n = ?').run(space, uid, ver, Number(n)); };

test('ADV-1 : morceau effacé du serveur pendant la copie → aucune ligne, aucun fichier restant', async () => {
  const s = await branched(), k = key(s.space, 7);
  partRow(k);
  g.onCall('upload', () => dropPart(k)); // dropParts pendant l'envoi
  const ctx = fakeCtx();
  mirrorPut(env, ctx, s.space, k, new Uint8Array([7]));
  await ctx.run();
  assert.equal(rows(s.space).length, 0, 'aucune ligne');
  assert.equal(inFolder(s.folder).length, 0, 'fichier envoyé effacé');
});

test('ADV-1 : ligne del = 1 dont le morceau n’existe plus → jamais remise à 0, fichier envoyé effacé', async () => {
  const s = await branched(), k = key(s.space, 8);
  await put(s.space, k, new Uint8Array([1]));
  const fid0 = rows(s.space)[0].fid;
  await mirrorDrop(env, [{ space: s.space, uid: 'sess-aaaaaa', ver: V('a'), n: 8 }]);
  dropPart(k);
  const ctx = fakeCtx();
  mirrorPut(env, ctx, s.space, k, new Uint8Array([2]));
  await ctx.run();
  assert.deepEqual(rows(s.space).map(r => ({ ...r })), [{ k, fid: fid0, del: 1 }]);
  assert.deepEqual(inFolder(s.folder).map(f => f.id), [fid0], 'seul l’ancien fichier (à effacer la nuit)');
});

test('ADV-2 : écritures en lot en échec pendant le rattrapage → aucun doublon la nuit suivante, tried daté', async () => {
  isolate();
  const s = await branched(), u = 'sess-adv2';
  current(s.space, u, V('a'), 3);
  for (const i of [0, 1, 2]) part(s.space, u, V('a'), i);
  // base dont les lots échouent (les requêtes simples passent)
  const flaky = { ...env, DB: { prepare: (...a) => env.DB.prepare(...a), batch: async () => { throw new Error('lot en échec'); } } };
  await mirrorCatchUp(flaky);
  assert.ok(db.prepare('SELECT tried FROM csm_gdrive WHERE space = ?').get(s.space).tried > 0, 'tried écrit malgré l’échec');
  await mirrorCatchUp(env);
  assert.equal(inFolder(s.folder).length, 3, 'un fichier par morceau, sans orphelin');
  assert.equal(rows(s.space).length, 3);
});

test('ADV-2 : budget du rattrapage (base + stockage + Google) respecté avec marge', async () => {
  isolate();
  const s = await branched(), u = 'sess-budget';
  current(s.space, u, V('a'), 12);
  for (let i = 0; i < 12; i++) part(s.space, u, V('a'), i);
  forgetToken(s.space);
  const t0 = turso.requests(), q0 = s3.requests(), g0 = httpCalls();
  await mirrorCatchUp(env, { subs: 20 });
  const used = turso.requests() - t0 + s3.requests() - q0 + httpCalls() - g0;
  assert.ok(used <= 20, `sous-requêtes : ${used}`);
  assert.ok(rows(s.space).length > 0, 'du travail fait');
});

test('ADV-3 : rattrapage perdant une course (ligne écrite entre-temps) → son fichier effacé', async () => {
  isolate();
  const s = await branched(), u = 'sess-adv3';
  current(s.space, u, V('a'), 1);
  part(s.space, u, V('a'), 0);
  const k = `${s.space}/${u}/${V('a')}/0`;
  g.onCall('upload', () => db.prepare('INSERT INTO csm_gdrive_files (space, k, fid, del) VALUES (?, ?, ?, 0)').run(s.space, k, 'fid-gagnant-factice'));
  await mirrorCatchUp(env);
  assert.deepEqual(rows(s.space).map(r => r.fid), ['fid-gagnant-factice']);
  assert.equal(inFolder(s.folder).length, 0, 'fichier perdant effacé');
});

test('mirrorStatus : tables absentes ou base en panne → undefined, jamais d’exception', async () => {
  assert.equal(await mirrorStatus({ ...env, DB: { prepare: () => { throw new Error('no such table: csm_gdrive'); } } }, 'd'.repeat(64)), undefined);
});

test('SEC-3 : rattrapage sans hôte servi avec GDRIVE_TEST → aucun appel au faux Google', async () => {
  isolate();
  const s = await branched();
  current(s.space, 'sess-sec3', V('a'), 1);
  part(s.space, 'sess-sec3', V('a'), 0);
  const { _url, ...noHost } = env;
  const g0 = g.calls.length;
  await mirrorCatchUp(noHost);
  assert.equal(g.calls.length, g0);
});
