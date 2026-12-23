'use strict';
// Effacement d'un espace (S-06, DELETE /space signé par le Worker) : dossier retiré et jamais recréé, quoi qu'il arrive
// en même temps (calcul d'index, envoi déjà signé, lecture, second effacement, redémarrage) ; autres espaces intacts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { A, B, SECRET, card, start } = require('./helpers');

const wait = ms => new Promise(r => setTimeout(r, ms));
const dirOf = (s, space) => path.join(s.data, space);
const purge = (s, space, o = {}) => s.call('DELETE', '/space', { space, ...o });
const files = root => (fs.existsSync(root) ? fs.readdirSync(root, { recursive: true }).sort() : null);
// calcul de l'index retenu jusqu'à open()
function hold(app) {
  const embed = app.model.embed; let open, seen;
  const gate = new Promise(r => { open = r; }), reached = new Promise(r => { seen = r; });
  app.model.embed = async t => { seen(); await gate; return embed(t); };
  return { reached, open: () => { app.model.embed = embed; open(); } };
}
const run = (name, fn, opts) => test(name, { timeout: 20e3 }, async t => { const s = await start(opts); try { await fn(s, t); } finally { await s.close(); } });

run('fiches, index et dossier effacés ; autre espace et modèle intacts ; rejouable ; espace inconnu : 200', async s => {
  fs.mkdirSync(path.join(s.data, 'model')); fs.writeFileSync(path.join(s.data, 'model', 'model.i8'), 'x');
  for (const sp of [A, B]) { await s.put(sp, card('purge-0001', 'Certificat')); await s.search(sp, 'certificat'); }
  const other = files(dirOf(s, B));
  assert.ok(files(dirOf(s, A)).includes(path.join('semantic', 'index.bin')));
  assert.deepEqual(await purge(s, A), { status: 200, body: { ok: true } });
  assert.equal(files(dirOf(s, A)), null);
  assert.deepEqual(files(dirOf(s, B)), other);
  assert.equal((await s.search(B, 'certificat')).body.length, 1);
  assert.ok(fs.existsSync(path.join(s.data, 'model', 'model.i8')));
  assert.equal((await purge(s, A)).status, 200, 'rejouée');
  assert.equal((await purge(s, 'c'.repeat(64))).status, 200, 'espace jamais vu');
  assert.deepEqual(fs.readdirSync(s.data).sort(), [B, 'model'].sort());
});

run('confirmation signée : liée au compte et à l’instant de la demande, seulement pour un effacement réussi (SEC-6)', async (s, t) => {
  const sign = require('../lib/sign'), del = async (space, ts) => { const r = await fetch(s.U + '/space', { method: 'DELETE', headers: sign.headers(SECRET, { method: 'DELETE', path: '/space', space, ts }) }); return [r.status, r.headers.get('x-memory-confirm')]; };
  const now = Date.now();
  assert.deepEqual(await del(A, now), [200, sign.confirm(SECRET, { space: A, ts: now })]);
  assert.notEqual(sign.confirm(SECRET, { space: B, ts: now }), sign.confirm(SECRET, { space: A, ts: now }));
  t.mock.method(fs.promises, 'rm', () => Promise.reject(new Error('disque')));
  assert.deepEqual(await del(A, now), [500, null]);
});

run('place de l’espace à zéro aussitôt, même demandée juste avant ou pendant l’effacement', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  assert.equal((await s.call('GET', '/usage', { space: A })).body.items, 1);
  const during = s.app.spaces.usage(A), p = s.app.spaces.purge(A, Date.now()), inside = s.app.spaces.usage(A);
  await Promise.all([during, p, inside]);
  assert.deepEqual((await s.call('GET', '/usage', { space: A })).body, { items: 0, bytes: 0 });
});

run('lectures d’un espace absent : liste et recherche vides, détail et chronologie 404, rien de créé', async s => {
  await s.put(A, card('purge-0001', 'Certificat')); await purge(s, A);
  for (const sp of [A, 'c'.repeat(64)]) {
    assert.deepEqual(await s.call('GET', '/items', { space: sp }), { status: 200, body: [] });
    assert.deepEqual(await s.search(sp, 'certificat'), { status: 200, body: [] });
    assert.equal((await s.call('GET', '/items/purge-0001', { space: sp })).status, 404);
    assert.equal((await s.call('GET', '/timeline/purge-0001', { space: sp })).status, 404);
    assert.equal(files(dirOf(s, sp)), null);
  }
  assert.equal((await s.call('POST', '/search', { space: A, body: [] })).status, 400, 'recherche invalide : toujours refusée');
});

run('effacement pendant un calcul d’index : rien n’est recréé ensuite', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  const h = hold(s.app), hit = s.search(A, 'certificat'); await h.reached;
  const p = purge(s, A); await wait(50); h.open();
  assert.equal((await p).status, 200);
  await hit; await wait(100);
  assert.equal(files(dirOf(s, A)), null);
});

run('effacement après la libération d’un espace dont le calcul continue : rien n’est recréé ensuite', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  const h = hold(s.app), hit = s.search(A, 'certificat'); await h.reached;
  s.app.spaces.release(A);
  const p = purge(s, A); await wait(50); h.open();
  assert.equal((await p).status, 200);
  await hit; await wait(100);
  assert.equal(files(dirOf(s, A)), null);
});

run('calcul d’index bloqué : effacé quand même, sans attendre plus que le délai', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  const h = hold(s.app), hit = s.search(A, 'certificat'); await h.reached;
  const t0 = Date.now();
  assert.equal((await purge(s, A)).status, 200);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(files(dirOf(s, A)), null);
  h.open(); await hit; await wait(100);
  assert.equal(files(dirOf(s, A)), null, 'calcul terminé après coup : rien d’écrit');
}, { purgeWaitMs: 100 });

run('index programmé après un envoi (2 s) : annulé par l’effacement', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  await purge(s, A); await wait(2200);
  assert.equal(files(dirOf(s, A)), null);
});

run('envoi signé avant l’effacement ou au même instant : 409, rien d’écrit ; signé après : accepté, espace neuf', async (s, t) => {
  await s.put(A, card('purge-0001', 'Certificat'));
  const now = Date.now(), late = (ts, id) => s.call('PUT', '/items/' + id, { space: A, body: card(id, 'Retard'), ts });
  assert.equal((await purge(s, A, { ts: now })).status, 200);
  for (const ts of [now - 5000, now]) assert.equal((await late(ts, 'purge-0002')).status, 409);
  assert.equal(files(dirOf(s, A)), null);
  assert.equal((await s.call('PUT', '/items/purge-0002', { space: B, body: card('purge-0002', 'Autre'), ts: now - 5000 })).status, 200, 'autre espace libre');
  assert.equal((await late(now + 1, 'purge-0003')).status, 200);
  assert.deepEqual((await s.call('GET', '/items', { space: A })).body.map(x => x.id), ['purge-0003']);
  // barrière gardée tant qu'une signature peut encore valoir, un ménage entre-temps compris
  t.mock.method(Date, 'now', () => now + 55e3); s.app.spaces.sweep();
  assert.equal((await late(now, 'purge-0002')).status, 409);
});

run('pendant l’effacement : envois et lectures refusés (409)', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  const h = hold(s.app), hit = s.search(A, 'certificat'); await h.reached;
  const p = purge(s, A); await wait(50);
  assert.equal((await s.call('PUT', '/items/purge-0002', { space: A, body: card('purge-0002', 'x'), ts: Date.now() + 5000 })).status, 409);
  assert.equal((await s.call('GET', '/items', { space: A })).status, 409);
  assert.equal((await s.put(B, card('purge-0001', 'Certificat'))).status, 200, 'autre espace libre');
  h.open(); await Promise.all([p, hit]);
  assert.equal(files(dirOf(s, A)), null);
});

run('deux effacements en même temps : les deux réussissent', async s => {
  await s.put(A, card('purge-0001', 'Certificat'));
  assert.deepEqual((await Promise.all([purge(s, A), purge(s, A), purge(s, B)])).map(r => r.status), [200, 200, 200]);
  assert.equal(files(dirOf(s, A)), null);
});

run('échec du disque : 500, puis effacement repris', async (s, t) => {
  await s.put(A, card('purge-0001', 'Certificat'));
  const rm = fs.promises.rm; let fail = true;
  t.mock.method(fs.promises, 'rm', (...a) => (fail ? Promise.reject(Object.assign(new Error('disque : purge-0001'), { code: 'EIO' })) : rm(...a)));
  assert.deepEqual(await purge(s, A), { status: 500, body: { error: 'erreur interne' } });
  assert.ok(!s.logs.join().includes('disque'), 'message jamais journalisé');
  fail = false;
  assert.equal((await purge(s, A)).status, 200);
  assert.equal(files(dirOf(s, A)), null);
});

test('service redémarré : un envoi signé avant le démarrage est refusé (503), la barrière étant en mémoire', async () => {
  const now = Date.now(), s = await start({ startedAt: now });
  try {
    const put = ts => s.call('PUT', '/items/purge-0001', { space: A, body: card('purge-0001', 'x'), ts });
    assert.equal((await put(now - 1)).status, 503);
    assert.equal(files(dirOf(s, A)), null);
    assert.equal((await put(now)).status, 200);
  } finally { await s.close(); }
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), /startedAt: Date\.now\(\)/);
});

run('non signée 401, espace invalide 400, autre méthode 404 : rien d’effacé', async s => {
  await s.put(A, card('purge-0001', 'Certificat')); fs.mkdirSync(path.join(s.data, 'model'));
  assert.equal((await fetch(s.U + '/space', { method: 'DELETE', headers: { 'x-memory-space': A } })).status, 401);
  for (const bad of ['', '..', 'model', A.toUpperCase(), A + '/..', undefined]) assert.equal((await purge(s, bad)).status, 400, String(bad));
  assert.equal((await s.call('POST', '/space', { space: A })).status, 404);
  assert.deepEqual(fs.readdirSync(s.data).sort(), [A, 'model'].sort());
  await assert.rejects(async () => s.app.spaces.purge('..', Date.now()), 'garde-fou sous la route');
  await assert.rejects(async () => s.app.spaces.purge('', Date.now()));
});
