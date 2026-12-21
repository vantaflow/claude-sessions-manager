// Tests du faux Google (test/google-mock.mjs) : OAuth (code + PKCE, rafraîchissement, révocation), API Drive
// (about, dossier, envoi multipart, lecture, corbeille, suppression, lot), pannes injectées, quota, isolement par compte.
// Valeurs factices seulement.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startGoogleMock } from './google-mock.mjs';

const CLIENT_ID = 'client-factice.apps.googleusercontent.com', CLIENT_SECRET = 'secret-factice';
const REDIRECT = 'https://sync.example.test/gdrive/callback', REDIRECT2 = 'https://sync.example.test/gdrive/autre';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = 'application/vnd.google-apps.folder';
let g, alice, bob;

const b64url = b => Buffer.from(b).toString('base64url');
const pkce = () => { const verifier = b64url(crypto.randomBytes(32)); return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) }; };
const form = o => new URLSearchParams(o).toString();
const post = (p, body, headers = {}) => fetch(g.base + p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: form(body) });
const json = async r => ({ status: r.status, body: await r.json().catch(() => null) });

// parcours complet : page de consentement (302) puis échange du code
async function authorize({ offline = true, p = pkce(), state = 'etat-' + crypto.randomBytes(4).toString('hex') } = {}) {
  const q = { client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE, state, code_challenge: p.challenge, code_challenge_method: 'S256' };
  if (offline) Object.assign(q, { access_type: 'offline', prompt: 'consent' });
  const r = await fetch(`${g.base}/o/oauth2/v2/auth?${form(q)}`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, REDIRECT);
  assert.equal(loc.searchParams.get('state'), state);
  return { code: loc.searchParams.get('code'), error: loc.searchParams.get('error'), scope: loc.searchParams.get('scope'), verifier: p.verifier };
}
const exchange = (code, verifier, extra = {}) => post('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...extra });
async function login(account) {
  g.consent({ account });
  const a = await authorize();
  const t = await json(await exchange(a.code, a.verifier));
  assert.equal(t.status, 200);
  return t.body;
}
const api = (tok, method, p, body, headers = {}) => fetch(g.base + p, { method, headers: { authorization: 'Bearer ' + tok, ...(body && typeof body === 'object' && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && (Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body)) });
async function mkdir(tok, name, parents) { const r = await json(await api(tok, 'POST', '/drive/v3/files', { name, mimeType: FOLDER, ...(parents ? { parents } : {}) })); return r; }
async function upload(tok, name, parent, data) {
  const b = 'frontiere' + crypto.randomBytes(6).toString('hex');
  const body = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${b}\r\nContent-Type: application/octet-stream\r\n\r\n`),
    data, Buffer.from(`\r\n--${b}--\r\n`),
  ]);
  return json(await api(tok, 'POST', '/upload/drive/v3/files?uploadType=multipart&fields=id', body, { 'content-type': `multipart/related; boundary=${b}` }));
}
async function batchDelete(tok, ids) {
  const b = 'lot' + crypto.randomBytes(6).toString('hex');
  const body = ids.map((id, i) => `--${b}\r\nContent-Type: application/http\r\nContent-ID: <p${i}>\r\n\r\nDELETE /drive/v3/files/${id} HTTP/1.1\r\n\r\n`).join('') + `--${b}--\r\n`;
  const r = await api(tok, 'POST', '/batch/drive/v3', body, { 'content-type': `multipart/mixed; boundary=${b}` });
  const text = await r.text();
  const m = /boundary=([^;]+)/.exec(r.headers.get('content-type') || '');
  const parts = m ? text.split('--' + m[1]).slice(1, -1).map(p => ({ id: /Content-ID: <response-([^>]+)>/i.exec(p)?.[1], status: Number(/HTTP\/1\.1 (\d+)/.exec(p)?.[1]), body: p.slice(p.indexOf('{')) })) : [];
  return { status: r.status, parts, text };
}

before(async () => {
  g = await startGoogleMock({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUris: [REDIRECT, REDIRECT2] });
});
after(() => g.close());
beforeEach(() => {
  g.reset();
  alice = g.addAccount({ email: 'alice@example.test', name: 'Alice' });
  bob = g.addAccount({ email: 'bob@example.test', name: 'Bob' });
});

test('écoute 127.0.0.1 seulement, santé', async () => {
  assert.equal(g.address, '127.0.0.1');
  assert.equal(g.base, `http://127.0.0.1:${g.port}`);
  assert.equal((await fetch(g.base + '/__health')).status, 200);
});

test('OAuth : code + PKCE, jetons reconnaissables ; pas de refresh_token sans offline', async () => {
  g.consent({ account: alice });
  const a = await authorize();
  assert.equal(a.scope, SCOPE);
  const t = await json(await exchange(a.code, a.verifier));
  assert.equal(t.status, 200);
  assert.match(t.body.access_token, /^ya29\.mock-[0-9a-f]+$/);
  assert.match(t.body.refresh_token, /^1\/\/mock-[0-9a-f]+$/);
  assert.equal(t.body.token_type, 'Bearer');
  assert.equal(t.body.scope, SCOPE);
  assert.ok(t.body.expires_in > 0);

  const b = await authorize({ offline: false });
  const t2 = await json(await exchange(b.code, b.verifier));
  assert.equal(t2.status, 200);
  assert.equal(t2.body.refresh_token, undefined, 'sans access_type=offline');

  g.consent({ account: alice, noRefresh: true });
  const c = await authorize();
  assert.equal((await json(await exchange(c.code, c.verifier))).body.refresh_token, undefined, 'noRefresh');

  g.consent({ account: alice, denied: true });
  const d = await authorize();
  assert.equal(d.error, 'access_denied');
  assert.equal(d.code, null);

  g.consent({ account: alice, scope: 'openid' });
  assert.equal((await authorize()).scope, 'openid', 'portée décochée par l’utilisateur');
});

test('OAuth : rejeu, mauvais verifier, mauvais redirect → invalid_grant ; mauvais secret → invalid_client', async () => {
  g.consent({ account: alice });
  const a = await authorize();
  assert.equal((await exchange(a.code, a.verifier)).status, 200);
  const replay = await json(await exchange(a.code, a.verifier));
  assert.equal(replay.status, 400);
  assert.equal(replay.body.error, 'invalid_grant', 'code à usage unique');

  const b = await authorize();
  assert.equal((await json(await exchange(b.code, pkce().verifier))).body.error, 'invalid_grant', 'mauvais verifier');
  const c = await authorize();
  assert.equal((await json(await exchange(c.code, c.verifier, { redirect_uri: REDIRECT2 }))).body.error, 'invalid_grant', 'redirect autorisé mais différent de celui du code');
  const d = await authorize();
  const bad = await json(await exchange(d.code, d.verifier, { client_secret: 'autre' }));
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, 'invalid_client');
  assert.equal((await json(await exchange('inconnu', 'x'))).body.error, 'invalid_grant');

  // code émis directement (sans passer par la page)
  const p = pkce();
  const code = g.issueCode({ account: alice, redirectUri: REDIRECT, challenge: p.challenge, offline: true });
  assert.equal((await exchange(code, p.verifier)).status, 200);
});

// SEC-2 (revue sécurité S-01) : redirect_uri hors liste, PKCE S256 et state exigés à l'autorisation ; échange sans
// code_verifier ou vers une adresse hors liste refusé (invalid_request)
test('OAuth : redirect_uri hors liste, sans PKCE S256 ou sans state → invalid_request, sans redirection', async () => {
  g.consent({ account: alice });
  const p = pkce();
  const base = { client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE, state: 'etat-1', code_challenge: p.challenge, code_challenge_method: 'S256' };
  const auth = async q => { const r = await fetch(`${g.base}/o/oauth2/v2/auth?${form(q)}`, { redirect: 'manual' }); return { status: r.status, location: r.headers.get('location'), body: await r.json().catch(() => null) }; };
  assert.equal((await auth(base)).status, 302, 'requête complète acceptée');
  const emitted = g.secrets().length;
  const without = k => { const q = { ...base }; delete q[k]; return q; };
  for (const [label, q] of [
    ['redirect_uri hors liste', { ...base, redirect_uri: 'https://pirate.example.test/cb' }],
    ['sans code_challenge', without('code_challenge')],
    ['sans code_challenge_method', without('code_challenge_method')],
    ['méthode plain', { ...base, code_challenge_method: 'plain' }],
    ['sans state', without('state')],
    ['state vide', { ...base, state: '' }],
  ]) {
    const r = await auth(q);
    assert.equal(r.status, 400, label);
    assert.equal(r.location, null, label + ' : aucune redirection');
    assert.equal(r.body.error, 'invalid_request', label);
  }
  assert.equal(g.secrets().length, emitted, 'aucun code émis pour les requêtes refusées');
});

test('OAuth : échange sans code_verifier, vers une adresse hors liste, ou d’un code sans défi → refusé', async () => {
  g.consent({ account: alice });
  const a = await authorize();
  const noVerifier = await json(await post('/token', { grant_type: 'authorization_code', code: a.code, redirect_uri: REDIRECT, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }));
  assert.equal(noVerifier.status, 400);
  assert.equal(noVerifier.body.error, 'invalid_request', 'code_verifier exigé');
  const outside = await json(await exchange(a.code, a.verifier, { redirect_uri: 'https://pirate.example.test/cb' }));
  assert.equal(outside.status, 400);
  assert.equal(outside.body.error, 'invalid_request', 'redirect_uri hors liste');
  assert.equal((await exchange(a.code, a.verifier)).status, 200, 'les refus invalid_request ne consomment pas le code');

  const code = g.issueCode({ account: alice, redirectUri: REDIRECT, offline: true });
  const r = await json(await exchange(code, pkce().verifier));
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'invalid_grant', 'code émis sans défi PKCE');
});

test('OAuth : requirePkce: false et sans liste d’adresses → mode permissif (option explicite)', async () => {
  const lax = await startGoogleMock({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, requirePkce: false });
  try {
    const acc = lax.addAccount();
    lax.consent({ account: acc });
    const r = await fetch(`${lax.base}/o/oauth2/v2/auth?${form({ client_id: CLIENT_ID, redirect_uri: 'https://ailleurs.example.test/cb', response_type: 'code', scope: SCOPE, state: 'e' })}`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    const code = new URL(r.headers.get('location')).searchParams.get('code');
    const t = await fetch(lax.base + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code, redirect_uri: 'https://ailleurs.example.test/cb', client_id: CLIENT_ID, client_secret: CLIENT_SECRET }) });
    assert.equal(t.status, 200);
  } finally { await lax.close(); }
});

test('OAuth : rafraîchissement, puis invalid_grant après révocation ; jetons d’accès expirés → authError', async () => {
  const t = await login(alice);
  const r = await json(await post('/token', { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }));
  assert.equal(r.status, 200);
  assert.match(r.body.access_token, /^ya29\.mock-/);
  assert.notEqual(r.body.access_token, t.access_token);
  assert.equal((await api(r.body.access_token, 'GET', '/drive/v3/about?fields=user')).status, 200);

  g.expireAccessTokens();
  const exp = await json(await api(r.body.access_token, 'GET', '/drive/v3/about?fields=user'));
  assert.equal(exp.status, 401);
  assert.equal(exp.body.error.errors[0].reason, 'authError');

  assert.equal((await post('/revoke', { token: t.refresh_token })).status, 200);
  const after = await json(await post('/token', { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }));
  assert.equal(after.status, 400);
  assert.equal(after.body.error, 'invalid_grant');
  assert.equal((await api(t.access_token, 'GET', '/drive/v3/about?fields=user')).status, 401, 'accès révoqué avec l’autorisation');
  assert.equal((await post('/revoke', { token: 'inconnu' })).status, 400);

  const t2 = await login(bob);
  g.revokeAll();
  assert.equal((await json(await post('/token', { grant_type: 'refresh_token', refresh_token: t2.refresh_token, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }))).body.error, 'invalid_grant');
});

test('about : compte Google', async () => {
  const t = await login(alice);
  const r = await json(await api(t.access_token, 'GET', '/drive/v3/about?fields=user'));
  assert.equal(r.status, 200);
  const { permissionId, emailAddress, displayName } = r.body.user;
  assert.deepEqual({ permissionId, emailAddress, displayName }, { permissionId: alice, emailAddress: 'alice@example.test', displayName: 'Alice' });
  assert.equal((await api('ya29.mock-faux', 'GET', '/drive/v3/about')).status, 401);
});

test('Drive : dossier, envoi multipart, relecture identique, métadonnées', async () => {
  const t = await login(alice);
  const dir = await mkdir(t.access_token, 'CSM');
  assert.equal(dir.status, 200);
  assert.equal(dir.body.mimeType, FOLDER);
  const data = crypto.randomBytes(200000);
  const up = await upload(t.access_token, 'sess-a-v-0', dir.body.id, data);
  assert.equal(up.status, 200);
  assert.ok(up.body.id);
  const got = await api(t.access_token, 'GET', `/drive/v3/files/${up.body.id}?alt=media`);
  assert.equal(got.status, 200);
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(data), 'contenu relu identique');
  const meta = await json(await api(t.access_token, 'GET', `/drive/v3/files/${up.body.id}?fields=name,parents,size`));
  assert.equal(meta.body.name, 'sess-a-v-0');
  assert.deepEqual(meta.body.parents, [dir.body.id]);
  assert.equal(Number(meta.body.size), data.length);
  assert.ok(g.files.get(up.body.id).data.equals(data));
  assert.equal((await upload(t.access_token, 'x', 'parent-inconnu', data)).status, 404, 'parent inconnu');
});

test('Drive : GET /files/{id} rend les champs demandés (fields) ; sans fields, kind, id, name et mimeType seulement', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  const f = (await upload(t.access_token, 'a', dir, Buffer.from('abc'))).body.id;
  const plain = await json(await api(t.access_token, 'GET', `/drive/v3/files/${f}`));
  assert.equal(plain.status, 200);
  assert.deepEqual(plain.body, { kind: 'drive#file', id: f, name: 'a', mimeType: 'application/octet-stream' }, 'trashed, parents et size absents sans fields');
  assert.deepEqual((await json(await api(t.access_token, 'GET', `/drive/v3/files/${f}?fields=id,trashed`))).body, { id: f, trashed: false });
  assert.deepEqual((await json(await api(t.access_token, 'GET', `/drive/v3/files/${dir}?fields=id, trashed`))).body, { id: dir, trashed: false }, 'espaces tolérés');
  assert.deepEqual((await json(await api(t.access_token, 'GET', `/drive/v3/files/${f}?fields=size,parents`))).body, { size: '3', parents: [dir] });
  const all = (await json(await api(t.access_token, 'GET', `/drive/v3/files/${f}?fields=*`))).body;
  assert.equal(all.trashed, false);
  assert.equal(all.size, '3');
});

test('Drive : création et mise à jour exigent un corps JSON (content-type application/json), sinon 400', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  const body = JSON.stringify({ name: 'X', mimeType: FOLDER });
  for (const ct of [null, 'text/plain', 'application/x-www-form-urlencoded']) {
    const headers = ct ? { 'content-type': ct } : {};
    const c = await json(await api(t.access_token, 'POST', '/drive/v3/files', body, headers));
    assert.equal(c.status, 400, 'création ' + ct);
    assert.equal(c.body.error.errors[0].reason, 'badRequest');
    const u = await json(await api(t.access_token, 'PATCH', `/drive/v3/files/${dir}`, JSON.stringify({ trashed: true }), headers));
    assert.equal(u.status, 400, 'mise à jour ' + ct);
  }
  assert.equal(g.files.get(dir).trashed, false, 'rien changé');
  assert.equal([...g.files.values()].filter(f => f.name === 'X').length, 0, 'rien créé');
  assert.equal((await api(t.access_token, 'POST', '/drive/v3/files', body, { 'content-type': 'application/json; charset=UTF-8' })).status, 200);
  assert.equal((await api(t.access_token, 'PATCH', `/drive/v3/files/${dir}`, JSON.stringify({ trashed: true }), { 'content-type': 'application/json' })).status, 200);
});

test('Drive : corbeille (enfants compris), suppression → 404, actions de l’utilisateur', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  const f = (await upload(t.access_token, 'a', dir, Buffer.from('a'))).body.id;
  const r = await json(await api(t.access_token, 'PATCH', `/drive/v3/files/${dir}`, { trashed: true }));
  assert.equal(r.status, 200);
  assert.equal(r.body.trashed, true);
  assert.equal((await json(await api(t.access_token, 'GET', `/drive/v3/files/${f}?fields=trashed`))).body.trashed, true, 'enfant à la corbeille');
  const up = await upload(t.access_token, 'b', dir, Buffer.from('b'));
  assert.equal(up.status, 404, 'parent à la corbeille');
  assert.equal(up.body.error.errors[0].reason, 'notFound');
  await api(t.access_token, 'PATCH', `/drive/v3/files/${dir}`, { trashed: false });
  assert.equal((await json(await api(t.access_token, 'GET', `/drive/v3/files/${f}?fields=trashed`))).body.trashed, false);

  assert.equal((await api(t.access_token, 'DELETE', `/drive/v3/files/${f}`)).status, 204);
  assert.equal((await api(t.access_token, 'GET', `/drive/v3/files/${f}?alt=media`)).status, 404);
  assert.equal((await api(t.access_token, 'DELETE', `/drive/v3/files/${f}`)).status, 404);

  const f2 = (await upload(t.access_token, 'c', dir, Buffer.from('c'))).body.id;
  g.trash(dir);
  assert.equal((await upload(t.access_token, 'd', dir, Buffer.from('d'))).status, 404);
  g.remove(dir);
  assert.equal((await api(t.access_token, 'GET', `/drive/v3/files/${f2}`)).status, 404, 'dossier supprimé à la main, enfants compris');
});

test('Drive : fichier d’un autre compte → 404 (drive.file)', async () => {
  const ta = await login(alice), tb = await login(bob);
  const dir = (await mkdir(ta.access_token, 'CSM')).body.id;
  const f = (await upload(ta.access_token, 'a', dir, Buffer.from('secret'))).body.id;
  assert.equal((await api(tb.access_token, 'GET', `/drive/v3/files/${f}?alt=media`)).status, 404);
  assert.equal((await api(tb.access_token, 'DELETE', `/drive/v3/files/${f}`)).status, 404);
  assert.equal((await upload(tb.access_token, 'b', dir, Buffer.from('b'))).status, 404);
  assert.equal((await batchDelete(tb.access_token, [f])).parts[0].status, 404);
  assert.ok(g.files.has(f));
});

test('Drive : lot de suppressions, réponses partielles ; plus de 100 → 400', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  const ids = [];
  for (const n of ['a', 'b', 'c']) ids.push((await upload(t.access_token, n, dir, Buffer.from(n))).body.id);
  g.inject({ op: 'delete', status: 403, reason: 'userRateLimitExceeded', ids: [ids[1]] });
  const r = await batchDelete(t.access_token, ids);
  assert.equal(r.status, 200);
  assert.deepEqual(r.parts.map(p => p.status), [204, 403, 204]);
  assert.deepEqual(r.parts.map(p => p.id), ['p0', 'p1', 'p2']);
  assert.equal(JSON.parse(r.parts[1].body).error.errors[0].reason, 'userRateLimitExceeded');
  assert.ok(!g.files.has(ids[0]) && g.files.has(ids[1]) && !g.files.has(ids[2]));
  assert.equal((await batchDelete(t.access_token, ids)).parts.map(p => p.status).join(), '404,204,404');

  const big = await batchDelete(t.access_token, Array.from({ length: 101 }, (_, i) => 'id' + i));
  assert.equal(big.status, 400);
});

test('pannes injectées : une seule fois, puis normal ; erreurs au format Google', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  g.inject({ op: 'upload', status: 503, reason: 'backendError' });
  const a = await upload(t.access_token, 'a', dir, Buffer.from('a'));
  assert.equal(a.status, 503);
  assert.deepEqual(Object.keys(a.body.error).sort(), ['code', 'errors', 'message', 'status']);
  assert.equal(a.body.error.code, 503);
  assert.equal(a.body.error.errors[0].reason, 'backendError');
  assert.equal((await upload(t.access_token, 'a', dir, Buffer.from('a'))).status, 200, 'panne unique');

  g.inject({ op: 'media', status: 429, reason: 'rateLimitExceeded', times: 2 });
  const f = [...g.files.values()].find(x => x.name === 'a').id;
  assert.equal((await api(t.access_token, 'GET', `/drive/v3/files/${f}?alt=media`)).status, 429);
  assert.equal((await api(t.access_token, 'GET', `/drive/v3/files/${f}?alt=media`)).status, 429);
  assert.equal((await api(t.access_token, 'GET', `/drive/v3/files/${f}?alt=media`)).status, 200);

  g.inject({ op: 'token', status: 400, reason: 'invalid_grant' });
  const r = await json(await post('/token', { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }));
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'invalid_grant', 'erreur OAuth au format OAuth');
});

test('quota : storageQuotaExceeded au-delà de la place', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  g.setQuota(alice, 1000);
  assert.equal((await upload(t.access_token, 'a', dir, crypto.randomBytes(600))).status, 200);
  const r = await upload(t.access_token, 'b', dir, crypto.randomBytes(600));
  assert.equal(r.status, 403);
  assert.equal(r.body.error.errors[0].reason, 'storageQuotaExceeded');
  g.setQuota(alice, null);
  assert.equal((await upload(t.access_token, 'b', dir, crypto.randomBytes(600))).status, 200);
});

test('compteurs d’appels, secrets émis, remise à zéro', async () => {
  const t = await login(alice);
  const dir = (await mkdir(t.access_token, 'CSM')).body.id;
  await upload(t.access_token, 'a', dir, Buffer.from('a'));
  await upload(t.access_token, 'b', dir, Buffer.from('b'));
  await api(t.access_token, 'GET', '/drive/v3/about');
  assert.equal(g.count('auth'), 1);
  assert.equal(g.count('token'), 1);
  assert.equal(g.count('create'), 1);
  assert.equal(g.count('upload'), 2);
  assert.equal(g.count('about'), 1);
  assert.equal(g.calls.length, 6);
  assert.ok(g.calls.every(c => c.op && c.method && c.path));
  const s = g.secrets();
  for (const v of [CLIENT_SECRET, t.access_token, t.refresh_token]) assert.ok(s.includes(v), 'secret listé');
  g.reset();
  assert.equal(g.calls.length, 0);
  assert.equal(g.files.size, 0);
  assert.equal((await api(t.access_token, 'GET', '/drive/v3/about')).status, 401, 'jetons oubliés');
});

test('grantsOf : autorisations d’un compte (portée, révocation, jeton de rafraîchissement), sans jeton', async () => {
  assert.deepEqual(g.grantsOf(alice), []);
  const t = await login(alice);
  await login(bob);
  assert.deepEqual(g.grantsOf(alice), [{ scope: SCOPE, revoked: false, refresh: true }]);
  assert.equal((await post('/revoke', { token: t.refresh_token })).status, 200);
  assert.deepEqual(g.grantsOf(alice).map(x => x.revoked), [true]);
  assert.deepEqual(g.grantsOf(bob).map(x => x.revoked), [false]);
  assert.ok(!JSON.stringify(g.grantsOf(alice)).includes('mock-'));
});
