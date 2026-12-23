'use strict';
// GET /usage (S-05, carte Mémoire IA de Mon compte) : nombre de fiches vivantes et place (fiches + index) d'un espace,
// sans jamais créer le dossier d'un espace qui n'existe pas.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { A, B, card, start } = require('./helpers');

let s;
before(async () => { s = await start(); });
after(() => s.close());
const usage = space => s.call('GET', '/usage', { space });
// octets de tous les fichiers sous un dossier
const du = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);

test('espace sans mémoire : zéro, aucun dossier créé', async () => {
  assert.deepEqual(await usage(A), { status: 200, body: { items: 0, bytes: 0 } });
  assert.ok(!fs.existsSync(path.join(s.data, A)), 'pas de dossier');
  assert.equal(s.app.spaces.has(A), false, 'espace pas ouvert');
});

test('fiches vivantes seulement (pierres tombales exclues), place = fiches et index, isolée par espace', async () => {
  await s.put(A, card('usage-0001', 'Une', [['obs', 'texte']]));
  await s.put(A, card('usage-0002', 'Deux'));
  await s.put(A, { v: 1, id: 'usage-0002', updated: Date.UTC(2026, 0, 11), forgotten: true });
  await s.search(A, 'une'); // index écrit
  const r = await usage(A);
  assert.equal(r.body.items, 1);
  assert.ok(fs.existsSync(path.join(s.data, A, 'semantic', 'index.bin')), 'index présent');
  assert.equal(r.body.bytes, du(path.join(s.data, A)));
  assert.deepEqual((await usage(B)).body, { items: 0, bytes: 0 });
  // espace libéré de la mémoire : mêmes chiffres, relus du disque
  s.app.spaces.release(A);
  assert.equal((await usage(A)).body.items, 1);
});

test('signature obligatoire, espace invalide refusé, méthode GET seulement', async () => {
  assert.equal((await fetch(s.U + '/usage', { headers: { 'x-memory-space': A } })).status, 401);
  assert.equal((await usage('../' + 'a'.repeat(61))).status, 400);
  assert.equal((await s.call('POST', '/usage', { space: A, body: {} })).status, 404);
});

// revue sécurité de S-05, SEC-2 : le fil unique du service n'est jamais bloqué par la carte de Mon compte
const C = 'c'.repeat(64), D = 'd'.repeat(64);
test('SEC-2 : espace pas ouvert : compté sans charger ses fiches ni l’ouvrir, pierres tombales exclues', async () => {
  await s.put(C, card('usage-c001', 'Une')); await s.put(C, card('usage-c002', 'Deux'));
  await s.put(C, { v: 1, id: 'z'.repeat(60), updated: Date.UTC(2026, 0, 11), forgotten: true });
  s.app.spaces.release(C);
  assert.deepEqual((await usage(C)).body, { items: 2, bytes: du(path.join(s.data, C)) });
  assert.equal(s.app.spaces.has(C), false, 'espace pas ouvert');
});

test('SEC-2 : aucun accès disque synchrone, appels simultanés groupés, résultat gardé une minute', async (t) => {
  const root = path.join(s.data, D);
  await s.put(D, card('usage-d001', 'Une'));
  s.app.spaces.release(D);
  const under = p => String(p).startsWith(root);
  let sync = 0, reads = 0;
  for (const k of ['readdirSync', 'statSync', 'readFileSync', 'existsSync']) { const f = fs[k]; t.mock.method(fs, k, function (p, ...a) { if (under(p)) sync++; return f.call(this, p, ...a); }); }
  const rd = fs.promises.readdir; t.mock.method(fs.promises, 'readdir', function (p, ...a) { if (String(p) === root) reads++; return rd.call(this, p, ...a); });
  const all = await Promise.all(Array.from({ length: 8 }, () => usage(D)));
  assert.ok(all.every(r => r.body.items === 1));
  assert.equal(sync, 0, 'rien de synchrone'); assert.equal(reads, 1, 'un seul parcours');
  await usage(D);
  assert.equal(reads, 1, 'gardé');
  t.mock.restoreAll();
  // expiré : recalculé
  await s.put(D, card('usage-d002', 'Deux'));
  assert.equal((await usage(D)).body.items, 1, 'valeur gardée');
  const now = Date.now(); t.mock.method(Date, 'now', () => now + 30e3); // signature encore valable
  assert.equal((await usage(D)).body.items, 1);
  t.mock.restoreAll();
  t.mock.method(Date, 'now', () => now + 61e3);
  assert.equal((await s.app.spaces.usage(D)).items, 2, 'recalculé après une minute');
});

test('SEC-2 : espace purgé : zéro tout de suite, dossier jamais recréé', async () => {
  s.app.spaces.release(D);
  fs.rmSync(path.join(s.data, D), { recursive: true });
  assert.deepEqual((await usage(D)).body, { items: 0, bytes: 0 });
  assert.ok(!fs.existsSync(path.join(s.data, D)));
});

test('/recent : une fiche par session, de la plus récente à la plus ancienne, par pages ; oubliées et autres espaces exclus', async () => {
  const C = 'e'.repeat(64), t0 = Date.UTC(2026, 5, 1);
  for (let i = 0; i < 7; i++) await s.put(C, { ...card('page-000' + i, 'Fiche ' + i, [['obs', 'texte']]), updated: t0 + i * 1000 });
  await s.put(C, { v: 1, id: 'page-0003', updated: t0 + 9e6, forgotten: true });
  const page = async body => (await s.call('POST', '/recent', { space: C, body })).body;
  const a = await page({ offset: 0, limit: 4 }), b = await page({ offset: 4, limit: 4 });
  assert.deepEqual([a.total, ...a.items.map(x => x.title)], [6, 'Fiche 6', 'Fiche 5', 'Fiche 4', 'Fiche 2']); assert.deepEqual(b.items.map(x => x.id), ['page-0001', 'page-0000']);
  assert.ok(a.items.every(x => x.kind === 'resume' && !('score' in x) && Number.isFinite(x.date)));
  assert.deepEqual((await page({ offset: 50 })).items, []); assert.equal((await page({ offset: -1, limit: 'x' })).items.length, 6, 'valeurs invalides : première page');
  assert.equal((await page({ limit: 5000 })).items.length, 6);
  assert.deepEqual((await s.call('POST', '/recent', { space: 'd'.repeat(64), body: {} })).body, { total: 0, items: [] }); assert.ok(!fs.existsSync(path.join(s.data, 'd'.repeat(64))));
});
