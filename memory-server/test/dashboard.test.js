'use strict';
// Tableau de bord (page Mon compte) : titre corrigé, tout récupérer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { start, card, A, B } = require('./helpers');

test('titre corrigé : gardé quand la session continue, rendu si le sujet change ; chacun chez soi', async t => {
  const s = await start(); t.after(() => s.close());
  const post = (space, p, body) => s.call('POST', p, { space, body }), titles = async sp => (await post(sp, '/export', {})).body.items.map(e => e.summary.title);
  await s.put(A, card('fiche-0001', 'Titre automatique', [['Cause', 'détail']])); await s.put(B, card('fiche-0001', 'Chez un autre'));
  assert.equal((await post(A, '/title', { id: 'fiche-0001', title: '  Mon   titre ' })).status, 200);
  const later = Date.now() + 5; await s.put(A, card('fiche-0001', 'Titre automatique 2', [], { updated: later })); assert.deepEqual(await titles(A), ['Mon titre']); assert.deepEqual(await titles(B), ['Chez un autre']);
  await s.put(A, card('fiche-0001', 'Nouveau sujet', [], { updated: later + 5, titleFixed: false })); assert.deepEqual(await titles(A), ['Nouveau sujet']);
  assert.equal((await post(A, '/title', { id: 'fiche-0001', title: 'x' })).status, 400); assert.equal((await post(A, '/title', { id: 'absente-01', title: 'Bon titre' })).status, 404); assert.equal((await post(A, '/title', { id: '../x', title: 'Bon titre' })).status, 400);
  await s.put(A, { v: 1, id: 'fiche-0001', updated: later + 9, forgotten: true }); assert.equal((await post(A, '/title', { id: 'fiche-0001', title: 'Revenue' })).status, 404); assert.deepEqual(await titles(A), []);
});
test('tout récupérer : fiches entières, par pages, sans les oubliées', async t => {
  const s = await start(); t.after(() => s.close());
  for (let i = 0; i < 53; i++) await s.put(A, card('fiche-' + String(1000 + i), 'Titre ' + i, [['Obs', 'corps ' + i]], { created: 1000 + i }));
  const a = (await s.call('POST', '/export', { space: A, body: {} })).body, b = (await s.call('POST', '/export', { space: A, body: { offset: 50 } })).body;
  assert.equal(a.total, 53); assert.equal(a.items.length, 50); assert.equal(b.items.length, 3); assert.equal(a.items[0].obs[0].body, 'corps 0'); assert.deepEqual((await s.call('POST', '/export', { space: B, body: {} })).body, { total: 0, items: [] });
});
