'use strict';
// Versions des fiches (D-4′, critère 5) : PUT conditionnel sur updated (la plus récente gagne ; plus ancienne ou égale :
// 200 { applied: false }, rien d'écrit) ; date à plus d'1 h dans le futur : 400 ; oubli = pierre tombale
// { forgotten, updated } toujours appliquée (updated = le plus grand des deux), jamais recréée ; liste GET /items
// (id, updated, forgotten) pour le rattrapage de l'app. Rejouer un ancien appel signé ne remet jamais une vieille version.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { A, B, card, start } = require('./helpers');

let s;
before(async () => { s = await start(); });
after(() => s.close());

const T = Date.UTC(2026, 0, 10);
const v = (id, updated, title) => card(id, title, [['obs', title]], { updated });
const tomb = (id, updated) => ({ v: 1, id, updated, forgotten: true });
const title = async (sp, id) => { const r = await s.call('GET', '/items/' + id, { space: sp }); return r.status === 200 ? r.body.text.split('\n')[0] : r.status; };

test('plus récente gagne ; plus ancienne ou égale : 200 applied:false, rien d’écrit', async () => {
  let r = await s.put(A, v('version-001', T, 'Deux'));
  assert.deepEqual([r.status, r.body.applied, r.body.updated], [200, true, T]);
  r = await s.put(A, v('version-001', T - 1, 'Un'));
  assert.deepEqual([r.status, r.body.applied, r.body.updated], [200, false, T], 'plus ancienne');
  r = await s.put(A, v('version-001', T, 'Deux bis'));
  assert.deepEqual([r.status, r.body.applied], [200, false], 'égale');
  assert.equal(await title(A, 'version-001'), '# Deux');
  r = await s.put(A, v('version-001', T + 1, 'Trois'));
  assert.deepEqual([r.status, r.body.applied, r.body.updated], [200, true, T + 1]);
  assert.equal(await title(A, 'version-001'), '# Trois');
});

test('date à plus d’1 h dans le futur : 400, rien d’écrit', async () => {
  const far = Date.now() + 3600e3 + 60e3;
  assert.equal((await s.put(A, v('futur-0001', far, 'Futur'))).status, 400);
  assert.ok(!fs.existsSync(path.join(s.data, A, 'ai', 'futur-0001.json')));
  assert.equal((await s.put(A, v('futur-0001', Date.now() + 3600e3 - 60e3, 'Presque'))).body.applied, true, 'sous 1 h : accepté');
  assert.equal((await s.put(A, tomb('futur-0001', far))).status, 400, 'pierre tombale datée trop loin : refusée aussi');
});

test('pierre tombale : toujours appliquée (updated = max), fiche jamais recréée', async () => {
  assert.equal((await s.put(A, v('oubli-0001', T + 100, 'Avant oubli'))).body.applied, true);
  let r = await s.put(A, tomb('oubli-0001', T + 5)); // plus ancienne que la fiche : appliquée quand même
  assert.deepEqual([r.status, r.body.applied, r.body.updated], [200, true, T + 100]);
  assert.equal(await title(A, 'oubli-0001'), 404, 'plus lisible');
  assert.equal((await s.call('GET', '/timeline/oubli-0001', { space: A })).status, 404);
  assert.ok(!(await s.search(A, 'oubli')).body.some(h => h.id.startsWith('oubli-0001')), 'plus cherchée');
  r = await s.put(A, v('oubli-0001', T + 1e6, 'Recréée'));
  assert.deepEqual([r.status, r.body.applied], [200, false], 'jamais recréée, même plus récente');
  assert.equal(await title(A, 'oubli-0001'), 404);
  r = await s.put(A, tomb('oubli-0001', T + 200));
  assert.deepEqual([r.body.applied, r.body.updated], [true, T + 200], 'tombe plus récente : date avancée');
  r = await s.put(A, tomb('oubli-0001', T + 150));
  assert.deepEqual([r.body.applied, r.body.updated], [false, T + 200], 'tombe plus ancienne : rien à changer');
  const onDisk = JSON.parse(fs.readFileSync(path.join(s.data, A, 'ai', 'oubli-0001.json'), 'utf8'));
  assert.deepEqual(onDisk, { v: 1, id: 'oubli-0001', updated: T + 200, forgotten: true }, 'seule la tombe reste sur le disque');
  assert.equal((await s.put(A, tomb('oubli-0002', T))).body.applied, true, 'tombe d’une fiche jamais vue : gardée');
  assert.equal((await s.put(A, v('oubli-0002', T + 1, 'Jamais'))).body.applied, false);
});

test('rejeu d’un ancien appel signé : la version en place reste', async () => {
  const old = JSON.stringify(v('rejeu-00001', T, 'Ancienne'));
  const sign = require('../lib/sign');
  const { SECRET } = require('./helpers');
  const h = sign.headers(SECRET, { method: 'PUT', path: '/items/rejeu-00001', space: A, body: old });
  const send = () => fetch(s.U + '/items/rejeu-00001', { method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: old }).then(r => r.json());
  assert.equal((await send()).applied, true);
  assert.equal((await s.put(A, v('rejeu-00001', T + 10, 'Nouvelle'))).body.applied, true);
  assert.equal((await send()).applied, false, 'rejoué : refusé par la règle de version');
  assert.equal(await title(A, 'rejeu-00001'), '# Nouvelle');
});

test('liste GET /items : id, updated, forgotten de l’espace seulement', async () => {
  const r = await s.call('GET', '/items', { space: A });
  assert.equal(r.status, 200);
  const byId = Object.fromEntries(r.body.map(e => [e.id, e]));
  assert.deepEqual(byId['version-001'], { id: 'version-001', updated: T + 1, forgotten: false });
  assert.deepEqual(byId['oubli-0001'], { id: 'oubli-0001', updated: T + 200, forgotten: true });
  for (const e of r.body) assert.deepEqual(Object.keys(e).sort(), ['forgotten', 'id', 'updated'], 'aucun texte');
  assert.deepEqual((await s.call('GET', '/items', { space: B })).body, [], 'autre espace : vide');
  assert.equal((await s.call('GET', '/items', { space: 'zz' })).status, 400);
});
