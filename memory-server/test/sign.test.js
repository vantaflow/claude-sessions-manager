'use strict';
// Signature vérifiée au point d'entrée du service (D-2, D-14′, critère 2) : tout appel sauf GET /health doit porter
// x-memory-space, x-memory-ts (60 s au plus d'écart) et x-memory-sig (HMAC-SHA256 hex de la chaîne de lib/sign.js) ;
// sinon 401, rien n'est lu ni écrit. Le service refuse de démarrer sans MEMORY_SECRET de 32 caractères au moins.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { A, B, SECRET, tmp, card, start } = require('./helpers');
const sign = require('../lib/sign');

let s;
before(async () => { s = await start(); });
after(() => s.close());

// appel brut : en-têtes choisis par le test (signature faite à part, éventuellement faussée)
const raw = async (method, p, headers = {}, body) => {
  const r = await fetch(s.U + p, { method, headers: { 'content-type': 'application/json', ...headers }, body });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const signed = (o, ts = Date.now(), secret = SECRET) => sign.headers(secret, { ts, ...o });
const fiche = card('signee-0001', 'Fiche signée'), BODY = JSON.stringify(fiche);
const PUT = { method: 'PUT', path: '/items/signee-0001', space: A, body: BODY };

test('vecteur figé (même valeur que sync-worker/test/memory-sign.test.js)', () => {
  assert.equal(sign.sign('secret-factice-de-test-0123456789abcdef', { method: 'PUT', path: '/items/fiche-0001', space: 'ab'.repeat(32), ts: 1766000000000, body: '{"id":"fiche-0001"}' }),
    '8578041d5e3fceb243421549f4c1ca64685a2bb7d0e4fb111f7e2300ff30ca87');
});

test('sans en-têtes de signature : 401 partout sauf GET /health', async () => {
  assert.deepEqual((await raw('GET', '/health')).body, { ok: true, format: 1 });
  for (const [m, p, b] of [['PUT', '/items/signee-0001', BODY], ['POST', '/search', '{"q":"x"}'], ['GET', '/items/signee-0001'], ['GET', '/timeline/signee-0001'], ['GET', '/items'], ['GET', '/stats'], ['GET', '/nulle-part'], ['POST', '/health', '{}']]) {
    const r = await raw(m, p, { 'x-memory-space': A }, b);
    assert.equal(r.status, 401, `${m} ${p}`);
    assert.equal(typeof r.body.error, 'string');
  }
  assert.ok(!fs.existsSync(path.join(s.data, A)), 'rien écrit');
});

test('horodatage : 59 s d’écart accepté, 61 s refusé (passé et futur)', async () => {
  for (const d of [-61e3, 61e3]) assert.equal((await raw('PUT', PUT.path, signed(PUT, Date.now() + d), BODY)).status, 401, `écart ${d}`);
  assert.ok(!fs.existsSync(path.join(s.data, A, 'ai', 'signee-0001.json')), 'rien écrit');
  for (const d of [-59e3, 59e3]) assert.equal((await raw('PUT', PUT.path, signed(PUT, Date.now() + d), BODY)).status, 200, `écart ${d}`);
});

test('signature d’un autre espace, d’un autre corps, chemin, méthode ou secret : 401', async () => {
  const h = signed(PUT);
  assert.equal((await raw('PUT', PUT.path, { ...h, 'x-memory-space': B }, BODY)).status, 401, 'autre espace');
  assert.equal((await raw('PUT', PUT.path, h, BODY.replace('Fiche signée', 'Fiche changée'))).status, 401, 'corps modifié');
  assert.equal((await raw('PUT', '/items/signee-0002', h, BODY.replace(/signee-0001/g, 'signee-0002'))).status, 401, 'chemin');
  assert.equal((await raw('PUT', PUT.path + '?x=1', h, BODY)).status, 401, 'requête ajoutée au chemin');
  assert.equal((await raw('POST', PUT.path, h, BODY)).status, 401, 'méthode');
  assert.equal((await raw('PUT', PUT.path, signed(PUT, Date.now(), SECRET.slice(1) + 'z'), BODY)).status, 401, 'autre secret');
  for (const bad of [h['x-memory-sig'].toUpperCase(), h['x-memory-sig'].slice(2), 'z'.repeat(64), h['x-memory-sig'] + '00']) {
    assert.equal((await raw('PUT', PUT.path, { ...h, 'x-memory-sig': bad }, BODY)).status, 401, `signature ${bad.slice(0, 6)}…`);
  }
  for (const ts of ['', 'abc', '1e12', String(Date.now()) + '.5']) assert.equal((await raw('PUT', PUT.path, { ...h, 'x-memory-ts': ts }, BODY)).status, 401, `ts ${ts}`);
  assert.equal((await raw('PUT', PUT.path, h, BODY)).status, 200, 'la bonne signature passe');
  assert.equal((await s.call('GET', '/items/signee-0001', { space: B })).status, 404, 'rien dans l’autre espace');
});

test('démarrage refusé sans MEMORY_SECRET de 32 caractères au moins (valeur jamais affichée)', () => {
  const server = path.join(__dirname, '..', 'server.js');
  for (const secret of [undefined, '', 'court-' + 'x'.repeat(25)]) {
    const env = { ...process.env, MEMORY_PORT: '0', MEMORY_DATA: tmp('memsrv-nosecret-'), CSM_SEMANTIC_FAKE: '1' };
    delete env.MEMORY_SECRET;
    if (secret !== undefined) env.MEMORY_SECRET = secret;
    const r = spawnSync(process.execPath, [server], { env, encoding: 'utf8', timeout: 10e3 });
    assert.notEqual(r.status, 0, `secret ${JSON.stringify(secret)} : arrêt`);
    assert.match(r.stderr, /MEMORY_SECRET/);
    if (secret) assert.ok(!(r.stdout + r.stderr).includes(secret), 'valeur absente de la sortie');
  }
});

test('adresse en forme absolue (« http://hôte/chemin ») refusée, même signée telle quelle', async () => {
  const http = require('http');
  const abs = s.U + '/items/signee-0001';
  const h = sign.headers(SECRET, { method: 'GET', path: abs, space: A });
  const status = await new Promise((ok, ko) => {
    const rq = http.request({ host: '127.0.0.1', port: new URL(s.U).port, method: 'GET', path: abs, headers: h }, r => { r.resume(); ok(r.statusCode); });
    rq.on('error', ko); rq.end();
  });
  assert.equal(status, 400);
});
