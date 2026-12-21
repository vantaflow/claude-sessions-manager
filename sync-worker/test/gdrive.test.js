// Tests du pilote Google Drive (src/gdrive.js) contre le faux Google (test/google-mock.mjs) : jetons chiffrés,
// classement des erreurs, jeton d'accès (cache, 401), opérations sur les fichiers, suppression par lots.
// Valeurs factices seulement.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startGoogleMock } from './google-mock.mjs';
import * as G from '../src/gdrive.js';

const CLIENT_ID = 'client-factice.apps.googleusercontent.com', CLIENT_SECRET = 'secret-factice';
const REDIRECT = 'https://sync.example.test/gdrive/callback';
const KEY = 'cle-factice-de-test-0123456789abcdef-0123456789'; // ≥ 43 caractères (SEC-3 de S-02)
const SPACE_A = 'a'.repeat(64), SPACE_B = 'b'.repeat(64);
const REFRESH = '1//mock-0123456789abcdef0123456789abcdef';
let g, env;

before(async () => {
  g = await startGoogleMock({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUris: [REDIRECT] });
  env = { GDRIVE_CLIENT_ID: CLIENT_ID, GDRIVE_CLIENT_SECRET: CLIENT_SECRET, GDRIVE_KEY: KEY, GDRIVE_TEST: '1', GDRIVE_TEST_BASE: g.base, _url: new URL('http://127.0.0.1:8799/') };
});
after(async () => { await g.close(); });
beforeEach(() => { g.reset(); });

// ---- tâche 1 : jeton de rafraîchissement chiffré (critère 1)

test('sealToken : préfixe v1, jeton absent, ouvert pour A seulement', async () => {
  const sealed = await G.sealToken(env, SPACE_A, REFRESH);
  assert.match(sealed, /^v1\.[A-Za-z0-9_-]+$/);
  assert.ok(!sealed.includes(REFRESH));
  assert.ok(!sealed.includes(Buffer.from(REFRESH).toString('base64')));
  assert.ok(!sealed.includes(Buffer.from(REFRESH).toString('base64url')));
  assert.equal(await G.openToken(env, SPACE_A, sealed), REFRESH);
  // deux chiffrements du même jeton diffèrent (IV aléatoire)
  assert.notEqual(await G.sealToken(env, SPACE_A, REFRESH), sealed);
});

test('openToken : échec pour un autre espace, une autre clé, un chiffré altéré ou mal formé', async () => {
  const sealed = await G.sealToken(env, SPACE_A, REFRESH);
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  raw[raw.length - 1] ^= 1;
  const altered = 'v1.' + raw.toString('base64url');
  const bad = [
    [SPACE_B, sealed, env],
    [SPACE_A, sealed, { ...env, GDRIVE_KEY: 'autre-cle-factice-de-test-0123456789abcdef-01' }],
    [SPACE_A, altered, env],
    [SPACE_A, 'v2' + sealed.slice(2), env],
    [SPACE_A, '', env],
    [SPACE_A, 'v1.', env],
    [SPACE_A, null, env],
  ];
  for (const [space, s, e] of bad) {
    await assert.rejects(G.openToken(e, space, s), err => {
      assert.ok(err instanceof G.GdriveError);
      assert.equal(err.kind, 'broken');
      assert.ok(!err.message.includes(REFRESH) && !err.message.includes(KEY));
      return true;
    });
  }
});

test('sealToken / openToken sans GDRIVE_KEY : erreur de configuration', async () => {
  const { GDRIVE_KEY: _k, ...noKey } = env;
  await assert.rejects(G.sealToken(noKey, SPACE_A, REFRESH), err => !(err instanceof G.GdriveError) && /GDRIVE_KEY/.test(err.message));
  await assert.rejects(G.openToken(noKey, SPACE_A, 'v1.AAAA'), err => !(err instanceof G.GdriveError) && /GDRIVE_KEY/.test(err.message));
});

// ---- tâche 2 : classement des erreurs Google, noms de fichiers (critères 4, 2)

const driveErr = (status, reason, message = 'Message Google ya29.mock-fuite 1//mock-fuite MARQUEUR-CORPS') =>
  ({ error: { code: status, message, errors: [{ domain: 'global', reason, message }], status: 'X' } });

test('classify : table de classement', () => {
  const cases = [
    ['token', 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked. 1//mock-fuite' }, 'broken', 'invalid_grant'],
    ['token', 401, { error: 'invalid_client' }, 'error', 'invalid_client'],
    ['token', 400, { error: 'unsupported_grant_type' }, 'error', 'unsupported_grant_type'],
    ['upload', 401, driveErr(401, 'authError'), 'broken', 'authError'],
    ['upload', 403, driveErr(403, 'insufficientPermissions'), 'broken', 'insufficientPermissions'],
    ['about', 403, driveErr(403, 'authError'), 'broken', 'authError'],
    ['upload', 404, driveErr(404, 'notFound'), 'broken', 'notFound'],
    ['folder', 404, driveErr(404, 'notFound'), 'broken', 'notFound'],
    ['folderState', 404, driveErr(404, 'notFound'), 'broken', 'notFound'],
    ['get', 404, driveErr(404, 'notFound'), 'notFound', 'notFound'],
    ['delete', 404, driveErr(404, 'notFound'), 'notFound', 'notFound'],
    ['upload', 429, driveErr(429, 'rateLimitExceeded'), 'rate', 'rateLimitExceeded'],
    ['get', 429, '', 'rate', ''],
    ['upload', 403, driveErr(403, 'rateLimitExceeded'), 'rate', 'rateLimitExceeded'],
    ['upload', 403, driveErr(403, 'userRateLimitExceeded'), 'rate', 'userRateLimitExceeded'],
    ['get', 403, driveErr(403, 'dailyLimitExceeded'), 'rate', 'dailyLimitExceeded'],
    ['upload', 403, driveErr(403, 'storageQuotaExceeded'), 'full', 'storageQuotaExceeded'],
    ['upload', 500, driveErr(500, 'backendError'), 'error', 'backendError'],
    ['batch', 503, 'Service Unavailable <html>ya29.mock-fuite</html>', 'error', ''],
    ['upload', 400, driveErr(400, 'badRequest'), 'error', 'badRequest'],
  ];
  for (const [op, status, body, kind, reason] of cases) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    for (const b of [body, text]) {
      const e = G.classify(op, status, b);
      assert.ok(e instanceof G.GdriveError, `${op} ${status}`);
      assert.equal(e.kind, kind, `${op} ${status} ${reason}`);
      assert.equal(e.reason, reason);
      assert.equal(e.status, status);
      assert.equal(e.op, op);
      assert.equal(e.message, `Google Drive (${op}) : ${status}${reason ? ' ' + reason : ''}`);
      for (const bad of ['ya29.', '1//', 'MARQUEUR', 'expired', '<html>']) {
        assert.ok(!e.message.includes(bad), e.message);
        assert.ok(!JSON.stringify(e).includes(bad));
      }
    }
  }
});

test('classify : raison piégée ou trop longue retirée, corps lu sur 4096 caractères au plus', () => {
  for (const reason of ['ya29.mock-fuite', '1//mock-fuite', 'a b', 'x'.repeat(41), '<script>', 42, null]) {
    const e = G.classify('upload', 403, driveErr(403, reason));
    assert.equal(e.reason, '');
    assert.equal(e.kind, 'error');
    assert.equal(e.message, 'Google Drive (upload) : 403');
    assert.equal(G.classify('token', 400, { error: reason }).reason, '');
  }
  // raison au-delà des 4096 premiers caractères : ignorée
  const long = JSON.stringify({ pad: 'x'.repeat(5000), error: { errors: [{ reason: 'storageQuotaExceeded' }] } });
  assert.equal(G.classify('upload', 403, long).kind, 'error');
  const s = JSON.parse(JSON.stringify(G.classify('upload', 403, driveErr(403, 'storageQuotaExceeded'))));
  assert.deepEqual(s, { name: 'GdriveError', kind: 'full', status: 403, reason: 'storageQuotaExceeded', op: 'upload' });
});

test('fileName : <uid>-<ver>-<n> sans l\'empreinte de l\'espace ; clé mal formée → erreur', () => {
  const ver = '0123456789abcdef0123456789abcdef';
  assert.equal(G.fileName(`${SPACE_A}/cf-config1/${ver}/0`), `cf-config1-${ver}-0`);
  assert.equal(G.fileName(`${SPACE_A}/abcdef12/${ver}/17`), `abcdef12-${ver}-17`);
  assert.ok(!G.fileName(`${SPACE_A}/abcdef12/${ver}/17`).includes('aaaa'));
  for (const bad of ['', 'x', `${SPACE_A}/abcdef12/${ver}`, `${SPACE_A}/abc/def/${ver}/0`, `${SPACE_A}/a b/${ver}/0`,
    `${SPACE_A}/abcdef12/${ver}/-1`, `${SPACE_A}/abcdef12/${ver}/x`, `/abcdef12/${ver}/0`, `${SPACE_A}/abcdef12/../0`, null]) {
    assert.throws(() => G.fileName(bad), /clé/, String(bad));
  }
});

// ---- outils : branchement par le parcours réel du faux Google (code → jeton de rafraîchissement → chiffré)

const VER = 'fedcba9876543210fedcba9876543210';
const keyOf = (uid, n = 0, space = SPACE_A) => `${space}/${uid}/${VER}/${n}`;
const bytes = s => new TextEncoder().encode(s);
const text = ab => Buffer.from(ab).toString();
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

// /token sert aussi à l'échange du code : les rafraîchissements = appels /token moins les échanges de connect()
let exchanges = 0;
beforeEach(() => { exchanges = 0; });
const refreshes = () => g.count('token') - exchanges;
async function connect({ space = SPACE_A, account = g.addAccount() } = {}) {
  exchanges++;
  // PKCE exigé par le faux Google (requirePkce par défaut)
  const verifier = crypto.randomBytes(32).toString('base64url'), challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const code = g.issueCode({ account, redirectUri: REDIRECT, challenge, offline: true });
  const r = await fetch(g.base + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }) });
  const t = await r.json();
  assert.ok(t.refresh_token);
  return { account, space, refresh: t.refresh_token, tok: await G.sealToken(env, space, t.refresh_token) };
}
// pilote branché avec son dossier « CSM Sync » ; cache propre par test
async function drive(opts = {}) {
  const c = await connect(opts);
  const cache = opts.cache || new Map();
  const d0 = G.gdrive(env, { space: c.space, tok: c.tok, cache, now: opts.now });
  const folder = await d0.createFolder();
  return { ...c, cache, folder, d: G.gdrive(env, { space: c.space, tok: c.tok, folder, cache, now: opts.now }) };
}
// aucun secret (jetons émis, secret de l'application, clé) dans le message ni dans l'erreur sérialisée
function clean(err) {
  const all = err.message + ' ' + JSON.stringify(err) + ' ' + String(err.stack || '');
  for (const s of [...g.secrets(), KEY]) assert.ok(!all.includes(s), 'secret dans l\'erreur');
  assert.ok(!/ya29\.|1\/\/|\{"/.test(err.message), err.message);
  return true;
}
const kindIs = kind => err => { assert.ok(err instanceof G.GdriveError, String(err)); assert.equal(err.kind, kind, err.message); return clean(err); };
const noTokenInUrls = () => { for (const c of g.calls) assert.ok(!/ya29|1\/\/|mock-/.test(c.path), c.path); };

// ---- tâche 3 : jeton d'accès (critères 2, 4)

test('jeton d\'accès réutilisé : deux opérations = un rafraîchissement', async () => {
  const { d } = await drive();
  const before = refreshes();
  const fid = await d.put(keyOf('abcdef01'), bytes('un'));
  assert.equal(text(await d.get(fid)), 'un');
  assert.equal(refreshes() - before, 0); // déjà en cache depuis createFolder
  assert.equal(refreshes(), 1);
  noTokenInUrls();
});

test('jeton d\'accès : marge de 60 s avant expiration', async () => {
  let t = 1_000_000;
  const { d } = await drive({ now: () => t });
  assert.equal(refreshes(), 1);
  t += (3599 - 61) * 1000;
  await d.put(keyOf('abcdef02'), bytes('x'));
  assert.equal(refreshes(), 1);
  t += 2000; // à 59 s de l'expiration
  await d.put(keyOf('abcdef03'), bytes('y'));
  assert.equal(refreshes(), 2);
});

test('401 : un rafraîchissement et un seul nouvel essai', async () => {
  const { d } = await drive();
  g.expireAccessTokens();
  const uploads = g.count('upload');
  const fid = await d.put(keyOf('abcdef04'), bytes('z'));
  assert.ok(g.files.has(fid));
  assert.equal(refreshes(), 2);
  assert.equal(g.count('upload') - uploads, 2);
});

test('401 persistant → broken, sans troisième appel', async () => {
  const { d } = await drive();
  g.inject({ op: 'upload', status: 401, reason: 'authError', times: Infinity });
  await assert.rejects(d.put(keyOf('abcdef05'), bytes('z')), kindIs('broken'));
  assert.equal(g.count('upload'), 2);
  assert.equal(refreshes(), 2);
});

test('nouveau jeton chiffré pour l\'espace : le jeton d\'accès en cache n\'est pas réutilisé', async () => {
  const { d, cache, folder, space } = await drive();
  await d.get(await d.put(keyOf('abcdef06'), bytes('a')));
  assert.equal(refreshes(), 1);
  const c2 = await connect({ space });
  const d2 = G.gdrive(env, { space, tok: c2.tok, folder, cache });
  await assert.rejects(d2.put(keyOf('abcdef07'), bytes('b')), kindIs('broken')); // autre compte : dossier invisible
  assert.equal(refreshes(), 2);
  G.forgetToken(space, cache);
  await d.put(keyOf('abcdef08'), bytes('c'));
  assert.equal(refreshes(), 3);
});

test('jeton d\'accès amorcé (option access) puis 401 : rafraîchi', async () => {
  const c = await drive();
  const d = G.gdrive(env, { space: c.space, tok: c.tok, folder: c.folder, cache: new Map(), access: { token: 'ya29.mock-perime', exp: Date.now() + 3_600_000 } });
  await d.put(keyOf('abcdef09'), bytes('d'));
  assert.equal(refreshes(), 2);
  assert.equal(g.count('upload'), 2);
});

test('accès révoqué chez Google (invalid_grant) → broken, message propre', async () => {
  const { d, account } = await drive();
  g.revokeAll(account);
  await assert.rejects(d.put(keyOf('abcdef0a'), bytes('z')), err => kindIs('broken')(err) && err.reason === 'invalid_grant');
  await assert.rejects(d.about(), kindIs('broken'));
});

test('erreur du serveur de jetons ou réseau → error', async () => {
  const c = await connect();
  g.inject({ op: 'token', status: 500, reason: 'server_error' });
  const d = G.gdrive(env, { space: c.space, tok: c.tok, cache: new Map() });
  await assert.rejects(d.createFolder(), kindIs('error'));
  const offline = G.gdrive(env, { space: c.space, tok: c.tok, cache: new Map(), fetch: async () => { throw new TypeError('fetch failed ya29.mock-x'); } });
  await assert.rejects(offline.createFolder(), err => kindIs('error')(err) && !err.message.includes('ya29'));
  const wrongTok = G.gdrive(env, { space: SPACE_B, tok: c.tok, cache: new Map() });
  await assert.rejects(wrongTok.createFolder(), kindIs('broken'));
});

// ---- tâche 4 : opérations sur les fichiers (critères 2, 4)

test('createFolder : dossier « CSM Sync » à la racine du compte', async () => {
  const { folder, account } = await drive();
  const f = g.files.get(folder);
  assert.equal(f.name, 'CSM Sync');
  assert.equal(f.mimeType, 'application/vnd.google-apps.folder');
  assert.equal(f.owner, account);
});

test('put : un seul envoi multipart dans le dossier, nom <uid>-<ver>-<n>, contenu intact ; get : un seul appel alt=media', async () => {
  const { d, folder } = await drive();
  const data = crypto.randomBytes(3000);
  const calls = g.calls.length;
  const fid = await d.put(keyOf('cf-abcdef', 3), data);
  assert.equal(g.calls.length - calls, 1);
  assert.equal(g.count('upload'), 1);
  const f = g.files.get(fid);
  assert.deepEqual(f.parents, [folder]);
  assert.equal(f.name, `cf-abcdef-${VER}-3`);
  assert.ok(!f.name.includes(SPACE_A.slice(0, 8)));
  assert.ok(f.data.equals(data));
  const got = await d.get(fid);
  assert.ok(got instanceof ArrayBuffer);
  assert.ok(Buffer.from(got).equals(data));
  assert.equal(g.count('media'), 1);
  assert.equal(g.calls.length - calls, 2);
  // corps sous d'autres formes
  assert.equal(text(await d.get(await d.put(keyOf('cf-abcdef', 4), 'texte'))), 'texte');
  assert.equal(text(await d.get(await d.put(keyOf('cf-abcdef', 5), bytes('octets').buffer))), 'octets');
  noTokenInUrls();
});

test('get : fichier effacé dans Drive → null', async () => {
  const { d } = await drive();
  const fid = await d.put(keyOf('abcdef10'), bytes('x'));
  g.remove(fid);
  assert.equal(await d.get(fid), null);
  assert.equal(await d.get('1inconnu-factice'), null);
});

test('replace : nouvel id, ancien effacé, un seul fichier du nom ; échec d\'effacement → oldDeleted false', async () => {
  const { d } = await drive();
  const key = keyOf('abcdef11', 2), name = G.fileName(key);
  const fid1 = await d.put(key, bytes('v1'));
  const r = await d.replace(key, bytes('v2'), fid1);
  assert.notEqual(r.fid, fid1);
  assert.equal(r.oldDeleted, true);
  assert.ok(!g.files.has(fid1));
  assert.equal([...g.files.values()].filter(f => f.name === name).length, 1);
  assert.equal(text(await d.get(r.fid)), 'v2');
  // ancien déjà absent : effacé
  g.remove(r.fid);
  const r2 = await d.replace(key, bytes('v3'), r.fid);
  assert.equal(r2.oldDeleted, true);
  // échec d'effacement de l'ancien : pas d'erreur, oldDeleted false
  g.inject({ op: 'delete', status: 500, reason: 'backendError', ids: [r2.fid] });
  const r3 = await d.replace(key, bytes('v4'), r2.fid);
  assert.equal(r3.oldDeleted, false);
  assert.ok(g.files.has(r3.fid));
  // pas d'ancien
  assert.equal((await d.replace(keyOf('abcdef12'), bytes('n'), null)).oldDeleted, true);
});

test('folderState : dossier présent → ok ; à la corbeille ou effacé → broken ; envoi dedans → broken', async () => {
  const { d, folder } = await drive();
  assert.equal(await d.folderState(), 'ok');
  g.trash(folder);
  await assert.rejects(d.folderState(), kindIs('broken'));
  await assert.rejects(d.put(keyOf('abcdef13'), bytes('x')), kindIs('broken'));
  g.trash(folder, false);
  assert.equal(await d.folderState(), 'ok');
  g.remove(folder);
  await assert.rejects(d.folderState(), kindIs('broken'));
  await assert.rejects(d.put(keyOf('abcdef14'), bytes('x')), kindIs('broken'));
});

test('Drive plein → full ; débit (403 / 429) → rate ; panne → error ; messages propres', async () => {
  const { d, account } = await drive();
  g.setQuota(account, 10);
  await assert.rejects(d.put(keyOf('abcdef15'), crypto.randomBytes(20)), err => kindIs('full')(err) && err.status === 403);
  g.setQuota(account, null);
  g.inject({ op: 'upload', status: 403, reason: 'userRateLimitExceeded' });
  await assert.rejects(d.put(keyOf('abcdef16'), bytes('x')), kindIs('rate'));
  const fid = await d.put(keyOf('abcdef17'), bytes('x'));
  g.inject({ op: 'media', status: 429, reason: 'rateLimitExceeded' });
  await assert.rejects(d.get(fid), kindIs('rate'));
  g.inject({ op: 'media', status: 500, reason: 'backendError' });
  await assert.rejects(d.get(fid), kindIs('error'));
  g.inject({ op: 'upload', status: 403, reason: 'insufficientPermissions' });
  await assert.rejects(d.put(keyOf('abcdef18'), bytes('x')), kindIs('broken'));
});

test('about : empreinte du compte (HMAC de permissionId par GDRIVE_KEY, SEC-6 de S-04) et adresse', async () => {
  const account = g.addAccount({ email: 'personne@example.test' });
  const { d } = await drive({ account });
  const acct = crypto.createHmac('sha256', KEY).update('csm-gdrive-acct|' + account).digest('hex');
  assert.deepEqual(await d.about(), { acct, email: 'personne@example.test' });
  assert.notEqual(acct, sha256(account), 'empreinte non réidentifiable sans la clé');
});

// ---- tâche 5 : suppression par lots (critère 3)

test('del : 250 ids → 3 lots de 100 au plus ; déjà absents = effacés', async () => {
  const { d } = await drive();
  const real = [];
  for (let i = 0; i < 30; i++) real.push(await d.put(keyOf('abcdef20', i), bytes('p' + i)));
  const ids = [...real, ...Array.from({ length: 220 }, (_, i) => '1absent-' + String(i).padStart(4, '0'))];
  const calls = g.calls.length;
  const r = await d.del(ids);
  assert.equal(r.error, null);
  assert.deepEqual([...r.deleted].sort(), [...ids].sort());
  assert.equal(g.count('batch'), 3);
  assert.equal(g.count('batch.delete'), 250);
  assert.equal(g.calls.filter((c, i) => i >= calls && c.op !== 'batch.delete').length, 3); // budget ⌈N/100⌉
  for (const id of real) assert.ok(!g.files.has(id));
  noTokenInUrls();
});

test('del : réponses partielles → seules les réussites rendues, erreur classée (rate)', async () => {
  const { d } = await drive();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await d.put(keyOf('abcdef21', i), bytes('q' + i)));
  g.inject({ op: 'delete', status: 403, reason: 'userRateLimitExceeded', ids: [ids[1], ids[3]] });
  g.inject({ op: 'delete', status: 403, reason: 'userRateLimitExceeded', ids: [ids[3]] });
  const r = await d.del(ids);
  assert.deepEqual(r.deleted, [ids[0], ids[2], ids[4]]);
  kindIs('rate')(r.error);
  assert.ok(g.files.has(ids[1]) && g.files.has(ids[3]));
  // une partie en panne serveur : error
  g.inject({ op: 'delete', status: 500, reason: 'backendError', ids: [ids[1]] });
  const r2 = await d.del([ids[1], ids[3]]);
  assert.deepEqual(r2.deleted, [ids[3]]);
  kindIs('error')(r2.error);
});

test('del : liste vide → aucun appel', async () => {
  const { d } = await drive();
  const calls = g.calls.length;
  assert.deepEqual(await d.del([]), { deleted: [], error: null });
  assert.equal(g.calls.length, calls);
});

test('del : lot entier refusé (429) → arrêt, réussites des lots précédents gardées, rate', async () => {
  const c = await drive();
  const real = [await c.d.put(keyOf('abcdef22', 0), bytes('r0')), await c.d.put(keyOf('abcdef22', 1), bytes('r1'))];
  const ids = Array.from({ length: 300 }, (_, i) => '1absent-' + String(i).padStart(4, '0'));
  ids[10] = real[0];
  ids[150] = real[1];
  // le deuxième lot est refusé en entier par Google : le troisième n'est pas envoyé
  let batches = 0;
  const spy = async (url, init) => {
    if (String(url).includes('/batch/') && ++batches === 2) g.inject({ op: 'batch', status: 429, reason: 'rateLimitExceeded' });
    return fetch(url, init);
  };
  const d = G.gdrive(env, { space: c.space, tok: c.tok, folder: c.folder, cache: c.cache, fetch: spy });
  const r = await d.del(ids);
  assert.equal(batches, 2);
  assert.equal(g.count('batch'), 2);
  assert.deepEqual(r.deleted, ids.slice(0, 100));
  kindIs('rate')(r.error);
  assert.ok(!g.files.has(real[0]));
  assert.ok(g.files.has(real[1]));
});

test('del : réponse de lot avec frontière entre guillemets', async () => {
  const c = await drive();
  const ids = [await c.d.put(keyOf('abcdef23', 0), bytes('s0')), '1absent-factice'];
  const quoted = async (url, init) => {
    const r = await fetch(url, init);
    if (!String(url).includes('/batch/')) return r;
    const b = /boundary=([^;]+)/.exec(r.headers.get('content-type'))[1];
    return new Response(await r.text(), { status: r.status, headers: { 'content-type': `multipart/mixed; boundary="${b}"` } });
  };
  const d = G.gdrive(env, { space: c.space, tok: c.tok, folder: c.folder, cache: c.cache, fetch: quoted });
  assert.deepEqual(await d.del(ids), { deleted: ids, error: null });
});

// ---- corrections de la revue sécurité de S-02

test('SEC-1 : fid et dossier validés (lettres, chiffres, _ et -, 10 à 128) ; ids invalides ignorés par del', async () => {
  const { d, space, tok, cache } = await drive();
  const bad = ['.', '..', '../x', '1abc', 'a'.repeat(129), '1abc/def-ghij', '1abc%2Fdefgh', '1abcdefghi?x=1', '', null, 42];
  const calls = g.calls.length;
  for (const fid of bad) {
    await assert.rejects(d.get(fid), TypeError, String(fid));
    await assert.rejects(d.replace(keyOf('abcdef30'), bytes('x'), fid === null || fid === '' ? 'x' : fid), TypeError, String(fid));
  }
  const fid = await d.put(keyOf('abcdef31'), bytes('x'));
  const r = await d.del(['..', '.', '1abc', fid, '1abc/defghijk']);
  assert.deepEqual(r, { deleted: [fid], error: null }, 'seuls les ids valides partent');
  assert.equal(g.count('batch.delete'), 1);
  assert.deepEqual(await d.del(['..', '1abc']), { deleted: [], error: null });
  for (const folder of ['..', '1abc', 'x/yyyyyyyyyy']) {
    const df = G.gdrive(env, { space, tok, folder, cache });
    await assert.rejects(df.put(keyOf('abcdef32'), bytes('x')), TypeError, folder);
    await assert.rejects(df.folderState(), TypeError, folder);
  }
  assert.equal(g.calls.filter((c, i) => i >= calls && !['upload', 'batch', 'batch.delete'].includes(c.op)).length, 0, 'aucun appel pour un id invalide');
});

test('SEC-2 : lecture plafonnée à CHUNK_MAX (content-length ou flux) → error tooLarge', async () => {
  assert.equal(G.CHUNK_MAX, 1024 * 1024 + 64);
  const { d, space, tok, folder, cache } = await drive();
  const fid = await d.put(keyOf('abcdef33'), bytes('x'));
  g.files.get(fid).data = Buffer.alloc(G.CHUNK_MAX + 1); // fichier remplacé dans Drive par l'utilisateur
  await assert.rejects(d.get(fid), err => kindIs('error')(err) && err.reason === 'tooLarge' && err.op === 'get');
  g.files.get(fid).data = Buffer.alloc(G.CHUNK_MAX);
  assert.equal((await d.get(fid)).byteLength, G.CHUNK_MAX, 'taille maximale admise');
  // sans content-length : flux coupé au plafond
  let cancelled = false;
  const stream = async (url, init) => {
    if (!String(url).includes('alt=media')) return fetch(url, init);
    let sent = 0;
    const body = new ReadableStream({
      pull(c) { if (sent > 4 * G.CHUNK_MAX) { c.close(); return; } sent += 65536; c.enqueue(new Uint8Array(65536)); },
      cancel() { cancelled = true; },
    });
    return new Response(body, { status: 200 });
  };
  const ds = G.gdrive(env, { space, tok, folder, cache, fetch: stream });
  await assert.rejects(ds.get(fid), err => kindIs('error')(err) && err.reason === 'tooLarge');
  assert.ok(cancelled, 'flux abandonné');
  // option maxBytes
  const small = G.gdrive(env, { space, tok, folder, cache, maxBytes: 10 });
  g.files.get(fid).data = Buffer.alloc(11);
  await assert.rejects(small.get(fid), err => err.reason === 'tooLarge');
});

test('SEC-2 : réponse de lot plafonnée (1 Mio) → error, rien de compté comme effacé', async () => {
  const c = await drive();
  const fid = await c.d.put(keyOf('abcdef34'), bytes('x'));
  const huge = async (url, init) => {
    if (!String(url).includes('/batch/')) return fetch(url, init);
    return new Response(new Uint8Array(2 * 1024 * 1024 + 10).fill(65), { status: 200, headers: { 'content-type': 'multipart/mixed; boundary=zz' } });
  };
  const d = G.gdrive(env, { space: c.space, tok: c.tok, folder: c.folder, cache: c.cache, fetch: huge });
  const r = await d.del([fid]);
  assert.deepEqual(r.deleted, []);
  assert.equal(r.error.reason, 'tooLarge');
  kindIs('error')(r.error);
});

test('SEC-3 : GDRIVE_KEY trop courte refusée (moins de 32 octets)', async () => {
  for (const k of ['cle-courte', 'x'.repeat(42), Buffer.alloc(31, 7).toString('base64')]) {
    const e = { ...env, GDRIVE_KEY: k };
    await assert.rejects(G.sealToken(e, SPACE_A, REFRESH), err => /GDRIVE_KEY/.test(err.message) && !err.message.includes(k), k);
    await assert.rejects(G.openToken(e, SPACE_A, 'v1.AAAA'), err => /GDRIVE_KEY/.test(err.message), k);
  }
  const b64 = Buffer.alloc(32, 9).toString('base64');
  assert.equal(await G.openToken({ ...env, GDRIVE_KEY: b64 }, SPACE_A, await G.sealToken({ ...env, GDRIVE_KEY: b64 }, SPACE_A, REFRESH)), REFRESH);
});

test('durcissements : espace vide ou non chaîne refusé ; Drive non configuré → échec tôt ; cache plafonné à 1000', async () => {
  const sealed = await G.sealToken(env, SPACE_A, REFRESH);
  for (const sp of ['', null, undefined, 42, {}]) {
    await assert.rejects(G.sealToken(env, sp, REFRESH), TypeError, String(sp));
    await assert.rejects(G.openToken(env, sp, sealed), TypeError, String(sp));
    assert.throws(() => G.gdrive(env, { space: sp, tok: sealed }), TypeError, String(sp));
  }
  const { GDRIVE_CLIENT_SECRET: _s, ...noSecret } = env;
  assert.throws(() => G.gdrive(noSecret, { space: SPACE_A, tok: sealed }), /configur/i);
  assert.throws(() => G.gdrive({ ...env, GDRIVE_KEY: 'courte' }, { space: SPACE_A, tok: sealed }), /configur/i);

  const cache = new Map();
  for (let i = 0; i < 1000; i++) cache.set('e' + i, { tok: 'x', token: 't', exp: 0 });
  G.gdrive(env, { space: SPACE_A, tok: sealed, cache, access: { token: 'ya29.mock-amorce', exp: Date.now() + 3_600_000 } });
  assert.equal(cache.size, 1000, 'plafond tenu');
  assert.ok(!cache.has('e0'), 'le plus ancien retiré');
  assert.ok(cache.has(SPACE_A));
  // rafraîchissement : même plafond
  const c = await connect({ space: SPACE_B });
  const d = G.gdrive(env, { space: SPACE_B, tok: c.tok, cache });
  await d.createFolder();
  assert.equal(cache.size, 1000);
  assert.ok(cache.has(SPACE_B) && !cache.has('e1'));
});

// ---- S-04 : échange du code, révocation, corbeille du dossier (critères 2, 4)

// autorisation complète auprès du faux Google : rend le code et le verifier PKCE
async function authorizeCode({ account = g.addAccount(), scope, noRefresh = false } = {}) {
  const verifier = crypto.randomBytes(32).toString('base64url'), challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  g.consent({ account, scope, noRefresh });
  const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent', state: 'etat-factice', code_challenge: challenge, code_challenge_method: 'S256' });
  const r = await fetch(`${g.base}/o/oauth2/v2/auth?${q}`, { redirect: 'manual' });
  return { account, verifier, code: new URL(r.headers.get('location')).searchParams.get('code') };
}

test('exchangeCode : jeton de rafraîchissement, jeton d\'accès (expiration), portée rendue ; PKCE et adresse envoyés', async () => {
  const a = await authorizeCode();
  const t0 = Date.now();
  const out = await G.exchangeCode(env, { code: a.code, redirectUri: REDIRECT, verifier: a.verifier });
  assert.match(out.refresh, /^1\/\/mock-/);
  assert.match(out.access.token, /^ya29\.mock-/);
  assert.ok(out.access.exp >= t0 + 3500e3 && out.access.exp <= Date.now() + 3600e3);
  assert.equal(out.scope, 'https://www.googleapis.com/auth/drive.file');
  noTokenInUrls();
  // mauvais verifier, code rejoué ou autre adresse : GdriveError sans secret
  const b = await authorizeCode();
  await assert.rejects(G.exchangeCode(env, { code: b.code, redirectUri: REDIRECT, verifier: 'x'.repeat(43) }), err => err instanceof G.GdriveError && clean(err));
  await assert.rejects(G.exchangeCode(env, { code: a.code, redirectUri: REDIRECT, verifier: a.verifier }), err => err instanceof G.GdriveError && clean(err));
});

test('exchangeCode : sans jeton de rafraîchissement → refresh vide ; portée élargie rendue telle quelle', async () => {
  const a = await authorizeCode({ noRefresh: true });
  assert.equal((await G.exchangeCode(env, { code: a.code, redirectUri: REDIRECT, verifier: a.verifier })).refresh, '');
  const wide = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive';
  const b = await authorizeCode({ scope: wide });
  assert.equal((await G.exchangeCode(env, { code: b.code, redirectUri: REDIRECT, verifier: b.verifier })).scope, wide);
});

test('exchangeCode : réseau coupé ou réponse sans jeton → error ; Drive non configuré → échec tôt', async () => {
  await assert.rejects(G.exchangeCode(env, { code: '4/mock-x', redirectUri: REDIRECT, verifier: 'v'.repeat(43), fetch: async () => { throw new TypeError('fetch failed 4/mock-x'); } }),
    err => err instanceof G.GdriveError && err.kind === 'error' && !err.message.includes('mock'));
  await assert.rejects(G.exchangeCode(env, { code: '4/mock-x', redirectUri: REDIRECT, verifier: 'v'.repeat(43), fetch: async () => new Response('{}', { status: 200 }) }),
    err => err instanceof G.GdriveError && err.kind === 'error');
  const { GDRIVE_KEY: _k, ...noKey } = env;
  await assert.rejects(G.exchangeCode(noKey, { code: '4/mock-x', redirectUri: REDIRECT, verifier: 'v'.repeat(43) }), /configur/i);
});

test('revokeToken : 200 → true, déjà révoqué (400 invalid_token) → true, panne → false ; jeton jamais dans l\'adresse', async () => {
  const c = await connect();
  assert.equal(await G.revokeToken(env, c.refresh), true);
  assert.deepEqual(g.grantsOf(c.account).map(x => x.revoked), [true]);
  assert.equal(await G.revokeToken(env, c.refresh), true, 'déjà révoqué');
  g.inject({ op: 'revoke', status: 503, reason: 'server_error' });
  const c2 = await connect();
  assert.equal(await G.revokeToken(env, c2.refresh), false);
  assert.equal(await G.revokeToken(env, c2.refresh, { fetch: async () => { throw new TypeError('hors ligne'); } }), false);
  for (const x of g.calls.filter(k => k.op === 'revoke')) assert.ok(!/mock-/.test(x.path), x.path);
});

test('pilote : revoke() révoque l\'accès de l\'espace ; trashFolder() met le dossier à la corbeille (absent → true)', async () => {
  const { d, account, folder } = await drive();
  const fid = await d.put(keyOf('abcdef20'), bytes('x'));
  assert.equal(await d.trashFolder(), true);
  assert.equal(g.files.get(folder).trashed, true);
  assert.equal(await d.trashFolder(), true, 'déjà à la corbeille');
  assert.ok(g.files.has(fid), 'mis à la corbeille avec le dossier, pas effacé');
  assert.equal(await d.revoke(), true);
  assert.ok(g.grantsOf(account).every(x => x.revoked));
  await assert.rejects(d.trashFolder(), kindIs('broken'), 'jeton révoqué');
  const e = await drive();
  g.remove(e.folder);
  assert.equal(await e.d.trashFolder(), true, 'dossier effacé à la main');
  g.inject({ op: 'update', status: 500, reason: 'backendError' });
  const f = await drive();
  await assert.rejects(f.d.trashFolder(), kindIs('error'));
});

// ---- corrections : tests de mutation (MUT-1 à MUT-14, rapport mutation.md)

// fetch qui remplace la réponse des appels dont l'adresse (méthode comprise) vérifie match ; les autres vont au faux Google
const answering = (match, reply) => async (url, init = {}) => match(String(url), init.method || 'GET') ? reply(String(url), init) : fetch(url, init);
const jsonReply = (body, status = 200) => () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('MUT-7 : id rendu par Drive validé (création de dossier et envoi) → error badResponse, rien de rendu', async () => {
  const c = await drive();
  for (const id of ['../x', 'x/yyyyyyyyyyyy', 'court', 'a'.repeat(129), 42]) {
    const create = answering((u, m) => m === 'POST' && u.endsWith('/drive/v3/files?fields=id'), jsonReply({ id }));
    await assert.rejects(G.gdrive(env, { space: c.space, tok: c.tok, cache: c.cache, fetch: create }).createFolder(),
      err => kindIs('error')(err) && err.reason === 'badResponse' && err.op === 'folder', String(id));
    const upload = answering(u => u.includes('/upload/'), jsonReply({ id }));
    await assert.rejects(G.gdrive(env, { space: c.space, tok: c.tok, folder: c.folder, cache: c.cache, fetch: upload }).put(keyOf('abcdef40'), bytes('x')),
      err => kindIs('error')(err) && err.reason === 'badResponse' && err.op === 'upload', String(id));
  }
});

test('MUT-7 : createFolder et about classent les refus de Google (débit, accès) ; réponses incomplètes → badResponse', async () => {
  const c = await drive({ account: g.addAccount({ email: 'personne@example.test' }) });
  g.inject({ op: 'create', status: 429, reason: 'rateLimitExceeded' });
  await assert.rejects(c.d.createFolder(), err => kindIs('rate')(err) && err.op === 'folder');
  g.inject({ op: 'create', status: 403, reason: 'insufficientPermissions' });
  await assert.rejects(c.d.createFolder(), kindIs('broken'));
  for (const body of ['pas du json', {}, { kind: 'drive#file' }]) {
    const d = G.gdrive(env, { space: c.space, tok: c.tok, cache: c.cache, fetch: answering((u, m) => m === 'POST' && u.includes('/drive/v3/files'), jsonReply(body)) });
    await assert.rejects(d.createFolder(), err => kindIs('error')(err) && err.reason === 'badResponse', JSON.stringify(body));
  }
  g.inject({ op: 'about', status: 429, reason: 'userRateLimitExceeded' });
  await assert.rejects(c.d.about(), err => kindIs('rate')(err) && err.op === 'about');
  g.inject({ op: 'about', status: 500, reason: 'backendError' });
  await assert.rejects(c.d.about(), err => kindIs('error')(err) && err.reason === 'backendError');
  for (const body of ['pas du json', {}, { user: null }, { user: {} }, { user: { permissionId: '' } }, { user: { permissionId: 7 } }]) {
    const d = G.gdrive(env, { space: c.space, tok: c.tok, cache: c.cache, fetch: answering(u => u.includes('/about'), jsonReply(body)) });
    await assert.rejects(d.about(), err => kindIs('error')(err) && err.reason === 'badResponse' && err.op === 'about', JSON.stringify(body));
  }
  const d = G.gdrive(env, { space: c.space, tok: c.tok, cache: c.cache, fetch: answering(u => u.includes('/about'), jsonReply({ user: { permissionId: 'p1', emailAddress: 7 } })) });
  assert.equal((await d.about()).email, '', 'adresse non chaîne ignorée');
  assert.equal(g.calls.filter(k => k.op === 'about').every(k => k.path.includes('fields=user(permissionId,emailAddress)')), true);
});

test('MUT-1 / MUT-2 : folderState demande trashed (fields) ; débit ou panne → rate / error, jamais broken', async () => {
  const { d, space, tok, folder, cache } = await drive();
  assert.equal(await d.folderState(), 'ok');
  assert.match(g.calls.filter(k => k.op === 'get').at(-1).path, /[?&]fields=[^&]*trashed/);
  g.inject({ op: 'get', status: 429, reason: 'rateLimitExceeded' });
  await assert.rejects(d.folderState(), err => kindIs('rate')(err) && err.op === 'folderState');
  g.inject({ op: 'get', status: 403, reason: 'userRateLimitExceeded' });
  await assert.rejects(d.folderState(), kindIs('rate'));
  g.inject({ op: 'get', status: 500, reason: 'backendError' });
  await assert.rejects(d.folderState(), err => kindIs('error')(err) && err.reason === 'backendError');
  g.inject({ op: 'get', status: 403, reason: 'insufficientPermissions' });
  await assert.rejects(d.folderState(), kindIs('broken'));
  // réponse sans trashed, illisible ou à la corbeille : broken avec sa raison
  for (const [body, reason] of [[{ id: folder }, 'badResponse'], ['pas du json', 'badResponse'], [{ id: folder, trashed: true }, 'trashed']]) {
    const df = G.gdrive(env, { space, tok, folder, cache, fetch: answering((u, m) => m === 'GET' && u.includes(`/files/${folder}?`), jsonReply(body)) });
    await assert.rejects(df.folderState(), err => kindIs('broken')(err) && err.reason === reason, JSON.stringify(body));
  }
});

test('MUT-3 : classify — get / delete hors 404, autres opérations en 404, raisons absentes', () => {
  const cases = [
    ['get', 500, driveErr(500, 'backendError'), 'error'], ['delete', 500, driveErr(500, 'backendError'), 'error'],
    ['get', 403, driveErr(403, 'forbidden'), 'error'], ['delete', 400, driveErr(400, 'badRequest'), 'error'],
    ['about', 404, driveErr(404, 'notFound'), 'error'], ['batch', 404, driveErr(404, 'notFound'), 'error'],
    ['trash', 404, driveErr(404, 'notFound'), 'error'], ['token', 404, '', 'error'],
    ['get', 401, '', 'broken'], ['batch', 401, 'x', 'broken'], ['folderState', 429, '', 'rate'],
    ['upload', 403, driveErr(403, 'quotaExceeded'), 'error'], ['upload', 403, driveErr(403, 'storageQuotaExceededX'), 'error'],
    ['upload', 403, driveErr(403, 'RATELIMITEXCEEDED'), 'rate'], ['upload', 403, driveErr(403, 'rateLimitExceededX'), 'error'],
    ['upload', 500, driveErr(500, 'storageQuotaExceeded'), 'error'], ['upload', 500, driveErr(500, 'insufficientPermissions'), 'error'],
    ['upload', 400, driveErr(400, 'dailyLimitExceeded'), 'error'],
  ];
  for (const [op, status, body, kind] of cases) assert.equal(G.classify(op, status, body).kind, kind, `${op} ${status} ${JSON.stringify(body)}`);
  // corps sans raison lisible : raison vide
  for (const body of [null, undefined, 42, {}, { error: null }, { error: {} }, { error: { errors: [] } }, { error: { errors: 'x' } }, { error: { errors: [null] } }, { error: 7 }, '{"error":', '']) {
    assert.equal(G.classify('upload', 403, body).reason, '', JSON.stringify(body));
  }
});

test('MUT-4 : revokeToken — 400 autre que invalid_token, 401, 500 → false ; jeton vide ou non chaîne → false sans appel', async () => {
  const c = await connect();
  for (const [status, reason] of [[400, 'invalid_request'], [401, 'invalid_client'], [500, 'invalid_token'], [400, '']]) {
    g.inject({ op: 'revoke', status, reason });
    assert.equal(await G.revokeToken(env, c.refresh), false, `${status} ${reason}`);
  }
  assert.deepEqual(g.grantsOf(c.account).map(x => x.revoked), [false]);
  const calls = g.count('revoke');
  for (const t of ['', null, undefined, 42]) assert.equal(await G.revokeToken(env, t), false, String(t));
  assert.equal(g.count('revoke'), calls, 'aucun appel');
  // corps envoyé : formulaire, jeton dans le corps
  let seen;
  assert.equal(await G.revokeToken(env, c.refresh, { fetch: async (url, init) => { seen = { url: String(url), init }; return new Response('{}', { status: 200 }); } }), true);
  assert.equal(seen.url, g.base + '/revoke');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(new URLSearchParams(seen.init.body).get('token'), c.refresh);
  const { GDRIVE_KEY: _k, ...noKey } = env;
  await assert.rejects(G.revokeToken(noKey, c.refresh), /configur/i);
});

test('MUT-5 : revoke() du pilote passe par le fetch injecté (budget)', async () => {
  const { space, tok, folder, cache, account } = await drive();
  const urls = [];
  const spy = async (url, init) => { urls.push(String(url)); return fetch(url, init); };
  assert.equal(await G.gdrive(env, { space, tok, folder, cache, fetch: spy }).revoke(), true);
  assert.deepEqual(urls, [g.base + '/revoke']);
  assert.ok(g.grantsOf(account).every(x => x.revoked));
});

test('MUT-8 : exchangeCode — code rejoué (invalid_grant) → broken ; réponse 200 illisible ou sans jeton → error badToken ; formulaire complet', async () => {
  const a = await authorizeCode();
  await G.exchangeCode(env, { code: a.code, redirectUri: REDIRECT, verifier: a.verifier });
  await assert.rejects(G.exchangeCode(env, { code: a.code, redirectUri: REDIRECT, verifier: a.verifier }),
    err => kindIs('broken')(err) && err.reason === 'invalid_grant' && err.op === 'exchange');
  for (const body of ['pas du json', '{}', '{"access_token":""}', '{"access_token":7}', 'null']) {
    await assert.rejects(G.exchangeCode(env, { code: '4/mock-x', redirectUri: REDIRECT, verifier: 'v'.repeat(43), fetch: async () => new Response(body, { status: 200 }) }),
      err => kindIs('error')(err) && err.reason === 'badToken' && err.op === 'exchange', body);
  }
  let seen;
  const out = await G.exchangeCode(env, { code: '4/mock-x', redirectUri: REDIRECT, verifier: 'v'.repeat(43), now: () => 1000,
    fetch: async (url, init) => { seen = { url: String(url), init }; return new Response('{"access_token":"ya29.mock-a","scope":7}', { status: 200 }); } });
  assert.deepEqual(out, { refresh: '', access: { token: 'ya29.mock-a', exp: 1000 }, scope: '' }, 'sans expires_in : expiré tout de suite ; portée non chaîne ignorée');
  assert.equal(seen.url, g.base + '/token');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(seen.init.body)), { grant_type: 'authorization_code', code: '4/mock-x', code_verifier: 'v'.repeat(43), redirect_uri: REDIRECT, client_id: CLIENT_ID, client_secret: CLIENT_SECRET });
  // paramètres absents : chaînes vides, jamais « undefined »
  await G.exchangeCode(env, { fetch: async (url, init) => { seen = { init }; return new Response('{"access_token":"ya29.mock-b"}', { status: 200 }); } });
  const p = new URLSearchParams(seen.init.body);
  assert.deepEqual([p.get('code'), p.get('code_verifier'), p.get('redirect_uri')], ['', '', '']);
});

test('MUT-8 : rafraîchissement — réponse 200 illisible ou sans jeton → error badToken ; formulaire refresh_token', async () => {
  const c = await connect();
  for (const body of ['pas du json', '{}', '{"access_token":""}']) {
    const d = G.gdrive(env, { space: c.space, tok: c.tok, cache: new Map(), fetch: answering(u => u.endsWith('/token'), () => new Response(body, { status: 200 })) });
    await assert.rejects(d.createFolder(), err => kindIs('error')(err) && err.reason === 'badToken' && err.op === 'token', body);
  }
  let form;
  const d = G.gdrive(env, { space: c.space, tok: c.tok, cache: new Map(), fetch: async (url, init) => { if (String(url).endsWith('/token')) form = Object.fromEntries(new URLSearchParams(init.body)); return fetch(url, init); } });
  await d.createFolder();
  assert.deepEqual(form, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: CLIENT_ID, client_secret: CLIENT_SECRET });
});

test('MUT-9 : chiffrement figé — HKDF-SHA-256 (sel vide, info csm-gdrive-v1) puis AES-256-GCM, espace en donnée associée', async () => {
  const key = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(KEY), Buffer.alloc(0), Buffer.from('csm-gdrive-v1'), 32));
  // chiffré par le pilote, ouvert par node:crypto
  const sealed = await G.sealToken(env, SPACE_A, REFRESH);
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  assert.equal(raw.length, 12 + Buffer.byteLength(REFRESH) + 16, 'IV 12 octets ‖ chiffré ‖ étiquette 16 octets');
  const dc = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  dc.setAAD(Buffer.from(SPACE_A));
  dc.setAuthTag(raw.subarray(raw.length - 16));
  assert.equal(Buffer.concat([dc.update(raw.subarray(12, raw.length - 16)), dc.final()]).toString(), REFRESH);
  // chiffré par node:crypto (IV figé), ouvert par le pilote
  const iv = Buffer.alloc(12, 5), ci = crypto.createCipheriv('aes-256-gcm', key, iv);
  ci.setAAD(Buffer.from(SPACE_B));
  const ct = Buffer.concat([ci.update('1//mock-vecteur-fige'), ci.final(), ci.getAuthTag()]);
  const vector = 'v1.' + Buffer.concat([iv, ct]).toString('base64url');
  assert.equal(await G.openToken(env, SPACE_B, vector), '1//mock-vecteur-fige');
  await assert.rejects(G.openToken(env, SPACE_A, vector), kindIs('broken'));
  // chiffré trop court (IV + étiquette + 1 octet au moins)
  assert.equal(await G.openToken(env, SPACE_B, 'v1.' + Buffer.concat([iv, Buffer.alloc(0)]).toString('base64url')).catch(e => e.kind), 'broken');
  const one = crypto.createCipheriv('aes-256-gcm', key, iv);
  one.setAAD(Buffer.from(SPACE_B));
  const minimal = 'v1.' + Buffer.concat([iv, one.update('x'), one.final(), one.getAuthTag()]).toString('base64url');
  assert.equal(await G.openToken(env, SPACE_B, minimal), 'x', '29 octets : admis');
  // base64url strict
  for (const bad of ['v1.' + Buffer.concat([iv, ct]).toString('base64'), 'v1.' + Buffer.concat([iv, ct]).toString('base64url') + '=', 'v1.a b']) {
    if (/^v1\.[A-Za-z0-9_-]+$/.test(bad)) continue;
    await assert.rejects(G.openToken(env, SPACE_B, bad), kindIs('broken'), bad);
  }
  // longueurs de base64url sans remplissage (reste 2 ou 3) : relues exactement
  for (const s of ['1//a', '1//ab', '1//abc']) assert.equal(await G.openToken(env, SPACE_A, await G.sealToken(env, SPACE_A, s)), s);
});

test('MUT-11 : forgetToken (cache donné ou cache du module) ; cache LRU : un espace rafraîchi repasse en dernier', async () => {
  const c = await connect();
  const cache = new Map([['x'.repeat(64), { tok: 't', token: 'ya29.mock-x', exp: Date.now() + 3_600_000 }]]);
  const d = G.gdrive(env, { space: c.space, tok: c.tok, cache });
  await d.createFolder();
  assert.equal(refreshes(), 1);
  G.forgetToken(c.space, cache);
  assert.ok(!cache.has(c.space) && cache.has('x'.repeat(64)), 'seul l\'espace oublié');
  await d.createFolder();
  assert.equal(refreshes(), 2);
  // cache du module (sans option cache)
  const m = G.gdrive(env, { space: c.space, tok: c.tok });
  await m.createFolder();
  await m.createFolder();
  assert.equal(refreshes(), 3, 'jeton du module réutilisé');
  G.forgetToken(c.space);
  await m.createFolder();
  assert.equal(refreshes(), 4, 'oublié dans le cache du module');
  G.forgetToken(c.space);
  // LRU : l'espace (le plus ancien, jeton périmé) est rafraîchi puis repasse en dernier ; l'espace suivant pousse e0 dehors
  const lru = new Map([[c.space, { tok: c.tok, token: 'ya29.mock-vieux', exp: 0 }]]);
  for (let i = 0; i < 999; i++) lru.set('e' + i, { tok: 'x', token: 't', exp: 0 });
  await G.gdrive(env, { space: c.space, tok: c.tok, cache: lru }).createFolder();
  assert.equal([...lru.keys()].at(-1), c.space);
  G.gdrive(env, { space: SPACE_B, tok: c.tok, cache: lru, access: { token: 'ya29.mock-b', exp: Date.now() + 3_600_000 } });
  assert.equal(lru.size, 1000);
  assert.ok(lru.has(c.space) && !lru.has('e0') && lru.has('e1'));
});

test('MUT-12 : lecture du lot — sans frontière, partie manquante → missingPart ; 200 = effacé ; corps de partie classé', async () => {
  const c = await drive();
  const ids = ['1fichier-aaaa', '1fichier-bbbb', '1fichier-cccc'];
  const reply = (ct, text) => answering(u => u.includes('/batch/'), () => new Response(text, { status: 200, headers: { 'content-type': ct } }));
  const part = (b, n, status, body = '') => `--${b}\r\nContent-Type: application/http\r\nContent-ID: <response-i${n}>\r\n\r\nHTTP/1.1 ${status} X\r\nContent-Type: application/json\r\n\r\n${body}\r\n`;
  const pilot = f => G.gdrive(env, { space: c.space, tok: c.tok, folder: c.folder, cache: c.cache, fetch: f });
  // sans frontière : aucune partie lue
  let r = await pilot(reply('multipart/mixed', part('zz', 0, 204) + '--zz--\r\n')).del(ids);
  assert.deepEqual(r.deleted, []);
  assert.equal(r.error.reason, 'missingPart');
  kindIs('error')(r.error);
  // partie i1 absente ; i0 en 200 ; i2 en 404
  r = await pilot(reply('multipart/mixed; boundary=zz', part('zz', 0, 200) + part('zz', 2, 404) + '--zz--\r\n')).del(ids);
  assert.deepEqual(r.deleted, [ids[0], ids[2]]);
  assert.equal(r.error.reason, 'missingPart');
  // statuts autres : erreur classée sur le corps de la partie (première erreur gardée)
  r = await pilot(reply('multipart/mixed; boundary=zz', part('zz', 0, 403, JSON.stringify(driveErr(403, 'userRateLimitExceeded'))) + part('zz', 1, 500, '') + part('zz', 2, 204) + '--zz--\r\n')).del(ids);
  assert.deepEqual(r.deleted, [ids[2]]);
  assert.equal(r.error.kind, 'rate');
  assert.equal(r.error.reason, 'userRateLimitExceeded');
  assert.equal(r.error.op, 'delete');
  // fins de ligne LF seules dans la ligne d'état, partie sans corps
  r = await pilot(reply('multipart/mixed; boundary=zz', `--zz\nContent-ID: <response-i0>\n\nHTTP/1.1 204 No Content\n--zz--`)).del([ids[0]]);
  assert.deepEqual(r, { deleted: [ids[0]], error: null });
  // requête envoyée : une partie DELETE par id, frontière annoncée
  let sent;
  await pilot(async (url, init) => { if (String(url).includes('/batch/')) sent = init; return fetch(url, init); }).del([ids[0], ids[0], ids[1]]);
  const b = /boundary=(\S+)/.exec(sent.headers['content-type'])[1];
  assert.match(sent.headers['content-type'], /^multipart\/mixed; boundary=csm[0-9a-f]{24}$/);
  assert.equal(sent.body.split(`--${b}\r\n`).length - 1, 2, 'doublons retirés');
  assert.ok(sent.body.includes(`DELETE /drive/v3/files/${ids[1]} HTTP/1.1`) && sent.body.endsWith(`--${b}--\r\n`));
});

test('MUT-14 : fetch par défaut du pilote = fetch global au moment de l\'appel', async () => {
  const c = await connect();
  const orig = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (...a) => { n++; return orig(...a); };
  try {
    await G.gdrive(env, { space: c.space, tok: c.tok, cache: new Map() }).createFolder();
    assert.equal(await G.revokeToken(env, c.refresh), true);
  } finally { globalThis.fetch = orig; }
  assert.equal(n, 3, 'rafraîchissement, dossier, révocation');
});
