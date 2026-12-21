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
import { tursoDb } from '../src/turso.js';
import { sealToken, forgetToken } from '../src/gdrive.js';
import { mirrorPut, mirrorDrop, markBroken } from '../src/mirror.js';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const CLIENT_ID = 'client-factice.apps.googleusercontent.com', CLIENT_SECRET = 'secret-factice';
const KEY = 'cle-factice-de-test-0123456789abcdef-0123456789';
const V = c => c.repeat(32);
let g, turso, file, env, db, n = 0;

before(async () => {
  g = await startGoogleMock({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'csm-mirror-')), 'db.sqlite');
  db = openDb(file);
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(DIR, 'migrations', '2026-12-21-gdrive-copie.sql'), 'utf8'));
  turso = await startTursoMock(file, 'jeton-factice');
  const base = { TURSO_URL: `http://127.0.0.1:${turso.port}`, TURSO_TOKEN: 'jeton-factice' };
  env = { GDRIVE_CLIENT_ID: CLIENT_ID, GDRIVE_CLIENT_SECRET: CLIENT_SECRET, GDRIVE_KEY: KEY, GDRIVE_TEST: '1', GDRIVE_TEST_BASE: g.base, DB: tursoDb(base) };
});
after(async () => { await g.close(); turso.close(); db.close(); });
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
const put = async (space, key, body) => { const ctx = fakeCtx(); mirrorPut(env, ctx, space, key, body); await ctx.run(); };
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
