'use strict';
// Quota d'un espace (S-06), appliqué par le service lui-même : octets des fiches et de leur index, nombre de fiches. Une
// pierre tombale passe toujours (verrouiller une session doit pouvoir retirer sa fiche, même au quota).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { A, B, card, start } = require('./helpers');

const MB = 1024 * 1024, T = Date.UTC(2026, 0, 10);
const du = root => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
const big = (id, n, extra) => card(id, 'Fiche ' + id, Array.from({ length: n }, (_, i) => ['Observation ' + i, 'é'.repeat(700)]), extra);
const tomb = (id, updated = T + 1) => ({ v: 1, id, updated, forgotten: true });
const FULL = { status: 413, body: { error: 'mémoire de ce compte pleine', code: 'quota' } };
const run = (name, opts, fn) => test(name, { timeout: 30e3 }, async t => { const s = await start(opts); try { await fn(s, t); } finally { await s.close(); } });
const list = async (s, sp) => (await s.call('GET', '/items', { space: sp })).body;
// espace rempli jusqu'au premier refus : nombre de fiches acceptées
async function fill(s, sp, n = 50) { for (let i = 0; ; i++) { const r = await s.put(sp, big(`quota-${1000 + i}`, n)); if (r.status !== 200) { assert.deepEqual(r, FULL); return i; } assert.ok(i < 100); } }

run('octets : refus 413 « quota » avant de dépasser, index compté avant même d’être écrit, rien d’écrit au refus', { spaceMb: 1 }, async s => {
  const n = await fill(s, A);
  const ai = du(path.join(s.data, A, 'ai'));
  assert.ok(n >= 3 && ai < MB, `${n} fiches, ${ai} octets`);
  assert.ok(ai + n * 51 * 1024 <= MB, 'vecteurs compris');
  assert.equal(fs.readdirSync(path.join(s.data, A, 'ai')).length, n, 'fiche refusée jamais écrite');
  await s.search(A, 'observation');
  assert.ok(du(path.join(s.data, A)) <= MB, 'place réelle, index écrit : sous le quota');
  assert.equal((await s.put(B, big('quota-1000', 50))).status, 200, 'autre espace libre');
});

run('au quota : mise à jour plus petite et pierre tombale acceptées, plus grosse refusée ; la place rendue sert ensuite', { spaceMb: 1 }, async s => {
  const n = await fill(s, A), last = `quota-${1000 + n - 1}`;
  assert.deepEqual(await s.put(A, big(last, 199, { updated: T + 5 })), FULL);
  assert.equal((await list(s, A)).find(x => x.id === last).updated, T, 'version en place gardée');
  assert.equal((await s.put(A, big(last, 49, { updated: T + 6 }))).body.applied, true, 'plus petite');
  const r = await s.put(A, tomb('quota-1000'));
  assert.deepEqual([r.status, r.body.applied], [200, true]);
  assert.equal((await s.put(A, tomb('quota-jamais'))).status, 200, 'pierre tombale inconnue : quelques octets, acceptée');
  assert.equal((await s.put(A, big('quota-suite', 48))).status, 200, 'place rendue');
});

run('quota baissé sous la place déjà prise : rien ne grossit, mais on peut réduire et retirer', { spaceMb: 1 }, async s => {
  await fill(s, A); await s.close();
  const t = await start({ data: s.data, spaceMb: 0.3 });
  try {
    assert.deepEqual(await t.put(A, card('quota-neuve', 'x')), FULL);
    assert.equal((await t.put(A, big('quota-1000', 40, { updated: T + 1 }))).body.applied, true, 'réduite, toujours au-dessus du quota');
    assert.equal((await t.put(A, tomb('quota-1001'))).body.applied, true);
  } finally { await t.close(); }
});

run('nombre : fiches vivantes bornées ; pierres tombales des fiches connues toujours acceptées ; inconnues bornées au double', { spaceItems: 3 }, async s => {
  for (let i = 1; i <= 3; i++) assert.equal((await s.put(A, card(`nombre-0${i}`, 'x'))).status, 200);
  assert.deepEqual(await s.put(A, card('nombre-04', 'x')), FULL);
  assert.equal((await s.put(A, card('nombre-03', 'y', [], { updated: T + 1 }))).body.applied, true, 'mise à jour');
  for (let i = 5; i <= 7; i++) assert.equal((await s.put(A, tomb(`nombre-0${i}`))).status, 200, 'inconnue ' + i);
  assert.deepEqual(await s.put(A, tomb('nombre-08')), FULL, 'au-delà du double : un compte ne remplit pas le disque de pierres tombales');
  for (let i = 1; i <= 3; i++) assert.equal((await s.put(A, tomb(`nombre-0${i}`))).body.applied, true, 'connue ' + i);
  assert.deepEqual(await s.put(A, card('nombre-09', 'x')), FULL, 'double atteint : aucun nouvel identifiant');
  assert.equal((await list(s, A)).length, 6);
});

run('total juste : même refus après libération et relecture du disque ; estimation jamais sous la place réelle', { spaceMb: 1 }, async s => {
  const n = await fill(s, A);
  await s.put(A, big('quota-1001', 20, { updated: T + 1 })); await s.put(A, tomb('quota-1000')); await s.put(A, card('quota-é'.replace('é', 'e1'), 'Accents é 漢字 🙂', [['"guillemets"\n', '\u0001']]));
  const live = await s.app.spaces.weight(A);
  s.app.spaces.release(A);
  assert.equal(await s.app.spaces.weight(A), live, 'relu : même total');
  await s.search(A, 'observation'); // index écrit
  assert.ok(live >= du(path.join(s.data, A)), 'estimation au-dessus du réel');
  assert.ok(live < du(path.join(s.data, A)) * 1.05, 'mais proche');
  assert.ok(n >= 3);
});

run('fiche seule plus grosse que le quota : refusée sans créer l’espace ; lectures au quota : rien de créé', { spaceMb: 0.01 }, async s => {
  assert.deepEqual(await s.put(A, big('quota-1000', 50)), FULL);
  assert.deepEqual(fs.readdirSync(s.data), []);
  assert.deepEqual(await list(s, A), []);
  assert.deepEqual(fs.readdirSync(s.data), []);
});

run('après un effacement, la place repart de zéro', { spaceMb: 1 }, async s => {
  const n = await fill(s, A);
  assert.equal((await s.call('DELETE', '/space', { space: A })).status, 200);
  await new Promise(r => setTimeout(r, 5)); // signé après l'effacement
  assert.equal(await fill(s, A), n);
});

test('réglages du service : MEMORY_SPACE_MB et MEMORY_SPACE_ITEMS, 300 Mo et 10 000 fiches par défaut', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /spaceMb: num\(process\.env\.MEMORY_SPACE_MB, 300\)/);
  assert.match(src, /spaceItems: num\(process\.env\.MEMORY_SPACE_ITEMS, 10000\)/);
});
