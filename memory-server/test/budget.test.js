'use strict';
// Place totale du service et équité des chargements : quelques comptes neufs ne remplissent pas le
// disque des autres ; une rotation de gros comptes est refusée avec retry-after au lieu de faire attendre tout le monde.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmp, card, start } = require('./helpers');
const { spaces } = require('../lib/spaces');

const sp = n => String(n).padStart(64, 'c'), MB = 1048576;
const big = id => card(id, 'x', Array.from({ length: 10 }, (_, i) => ['t' + i, 'mot '.repeat(200)])); // environ 20 Ko, index compris
// comptes déjà en place : date de création remplacée (bornOf)
const old = new Set();
const bornOf = root => (old.has(path.basename(root)) ? 1 : Date.now());
const fill = async (s, space, from, to) => { let n = 0; for (let i = from; i < to; i++) { const r = await s.put(space, big('fiche-' + String(i).padStart(4, '0'))); if (r.status !== 200) return { n, r }; n++; } return { n }; };

test('place totale : compte neuf borné, part réservée aux comptes en place, plafond du service', { timeout: 120e3 }, async () => {
  old.clear(); old.add(sp(1));
  const s = await start({ spaceMb: 100, newMb: 0.1, totalMb: 0.4, bornOf });
  try {
    const a = await fill(s, sp(2), 0, 50); assert.equal(a.r.status, 413); assert.equal(a.r.body.code, 'quota'); assert.ok(a.n >= 1);
    for (const k of [3, 4, 5]) await fill(s, sp(k), 0, 50);
    const used = async () => { let n = 0; for (const k of [1, 2, 3, 4, 5]) n += (await s.call('GET', '/usage', { space: sp(k) })).body.bytes; return n; };
    assert.ok(await used() < 0.34 * MB, 'les comptes neufs s’arrêtent avant la réserve');
    assert.equal((await fill(s, sp(1), 0, 1)).n, 1, 'compte en place : toujours servi');
    const last = await fill(s, sp(1), 1, 50); assert.equal(last.r.status, 413, 'plafond du service'); assert.ok(await used() < 0.42 * MB);
    assert.equal((await s.put(sp(1), { v: 1, id: 'fiche-0000', updated: Date.now(), forgotten: true })).status, 200, 'retirer reste possible');
    assert.equal((await s.call('DELETE', '/space', { space: sp(3) })).status, 200);
    assert.equal((await fill(s, sp(1), 60, 61)).n, 1, 'place rendue par un effacement');
  } finally { await s.close(); }
});

test('place totale : relue du disque au démarrage', async () => {
  const data = tmp(); old.clear();
  for (const k of [1, 2]) { const d = path.join(data, sp(k), 'ai'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'x.bin'), Buffer.alloc(3 * MB)); }
  const s = await start({ data, totalMb: 6, newMb: 50, spaceMb: 50, bornOf });
  try { await s.app.spaces.counted; assert.equal((await fill(s, sp(9), 0, 1)).r.status, 413); } finally { await s.close(); }
});

test('âge d’un compte : gardé dans ses données, pas lu sur le dossier (restauration, copie) ; absent, abîmé ou futur : récent ; effacé : repart de zéro', async () => {
  const opts = { spaceMb: 100, newMb: 0.05, bornOf: undefined }, day = 86400e3, file = (d, k) => path.join(d, sp(k), 'compte.json');
  const a = await start(opts), first = Date.now();
  try {
    assert.equal((await a.put(sp(1), big('fiche-0001'))).status, 200);
    const at = JSON.parse(fs.readFileSync(file(a.data, 1), 'utf8')).created; assert.ok(at >= first - 5 && at <= Date.now());
    assert.equal((await a.call('GET', '/usage', { space: sp(1) })).body.items, 1);
  } finally { await a.close(); }
  fs.writeFileSync(file(a.data, 1), JSON.stringify({ created: Date.now() - 40 * day }));
  const data = tmp(); fs.cpSync(a.data, data, { recursive: true }); // dossiers tout neufs, compte ancien
  for (const [k, v] of [[2, null], [3, 'abîmé'], [4, JSON.stringify({ created: Date.now() + 40 * day })]]) { fs.mkdirSync(path.join(data, sp(k), 'ai'), { recursive: true }); if (v) fs.writeFileSync(file(data, k), v); fs.utimesSync(path.join(data, sp(k)), 1, 1); }
  const b = await start({ ...opts, data });
  try {
    assert.equal((await fill(b, sp(1), 10, 16)).n, 6, 'ancien');
    for (const k of [2, 3, 4]) assert.equal((await fill(b, sp(k), 10, 16)).r?.status, 413, 'récent ' + k);
    assert.equal((await b.call('DELETE', '/space', { space: sp(1) })).status, 200); assert.equal((await fill(b, sp(1), 20, 26)).r?.status, 413, 'recréé : récent');
  } finally { await b.close(); }
});

test('disque : les comptes neufs s’arrêtent plus tôt que les autres', async () => {
  old.clear(); old.add(sp(1));
  const s = await start({ diskMb: 100, statfs: () => ({ bsize: MB, bavail: 150, blocks: 10000 }), bornOf });
  try { assert.equal((await s.put(sp(2), card('fiche-0001', 'x'))).status, 413); assert.equal((await s.put(sp(1), card('fiche-0001', 'x'))).status, 200); } finally { await s.close(); }
});

test('chargements : file bornée et rechargements répétés d’un gros compte refusés avec retry-after ; petits comptes servis', async () => {
  const data = tmp(), model = require('../../lib/memai/semantic').model({ dir: path.join(data, 'model'), idle: Infinity, fake: true, download: false, log() { } });
  for (let k = 0; k < 40; k++) { const d = path.join(data, sp(k), 'ai'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'fiche-0001.json'), JSON.stringify(card('fiche-0001', 'x', [['a', 'b'.repeat(k < 38 ? 3000 : 10)]]))); }
  const S = spaces({ data, model, smallMb: 0.002, statfs: () => ({ bsize: 4096, bavail: 1e9, blocks: 2e9 }) });
  const all = await Promise.allSettled(Array.from({ length: 38 }, (_, k) => S.find(sp(k))));
  const no = all.filter(x => x.status === 'rejected').map(x => x.reason);
  assert.ok(no.length >= 10, `${no.length} refusés`); assert.ok(no.every(e => e.status === 503 && e.retryAfter > 0));
  let refused = null; for (let i = 0; i < 25 && !refused; i++) { S.release(sp(0)); await S.find(sp(0)).catch(e => { refused = e; }); }
  assert.equal(refused?.status, 503); assert.ok(refused.retryAfter >= 5);
  for (let i = 0; i < 25; i++) { S.release(sp(39)); assert.ok(await S.find(sp(39))); }
  S.close(); model.stop();
});
