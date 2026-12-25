'use strict';
// Isolement des espaces (D-10, D-10′) : chaque espace range et cherche dans DATA/<espace>/ seulement ; espaces et
// identifiants hors des regex refusés (400) ; une fiche dont l'id diffère de celui de l'adresse est refusée.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { A, B, card, start } = require('./helpers');

let s;
before(async () => { s = await start(); });
after(() => s.close());

test('deux espaces, même id : chacun ne trouve que sa fiche', async () => {
  assert.equal((await s.put(A, card('commune-01', 'Alpha certificat', [['Alpha renouvelé', 'certificat alpha']]))).status, 200);
  assert.equal((await s.put(B, card('commune-01', 'Beta synchro', [['Beta horloge', 'horloge beta']]))).status, 200);
  const a = await s.search(A, 'alpha'), b = await s.search(B, 'alpha');
  assert.equal(a.status, 200);
  assert.ok(a.body.some(h => h.id === 'commune-01'), 'A trouve sa fiche');
  assert.ok(a.body.every(h => h.title.startsWith('Alpha')), 'A ne voit que ses textes');
  assert.ok(b.body.every(h => !/alpha/i.test(h.title)), 'B ne voit jamais la fiche de A');
  assert.match((await s.call('GET', '/items/commune-01', { space: B })).body.text, /^# Beta synchro/);
  assert.match((await s.call('GET', '/items/commune-01:0', { space: A })).body.text, /^# \[fix\] Alpha renouvelé/);
  for (const sp of [A, B]) assert.ok(fs.existsSync(path.join(s.data, sp, 'ai', 'commune-01.json')), 'rangée sous DATA/<espace>/ai');
});

test('fiche d’un autre espace : 404 (détail et chronologie)', async () => {
  assert.equal((await s.put(A, card('seule-a-01', 'Seulement A'))).status, 200);
  for (const route of ['/items/seule-a-01', '/timeline/seule-a-01', '/items/seule-a-01:0']) {
    assert.equal((await s.call('GET', route, { space: B })).status, 404, route);
  }
  assert.equal((await s.call('GET', '/items/seule-a-01', { space: A })).status, 200);
  assert.equal((await s.call('GET', '/timeline/seule-a-01', { space: A })).status, 200);
});

test('espaces piégés : 400, rien d’écrit hors de DATA/<espace>', async () => {
  const before = fs.readdirSync(s.data).sort();
  for (const sp of [undefined, '', 'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), '../' + 'a'.repeat(61), 'a'.repeat(62) + '..', ' ' + 'a'.repeat(63)]) {
    const r = await s.put(sp, card('piege-001', 'x'));
    assert.equal(r.status, 400, `espace ${JSON.stringify(sp)}`);
    assert.equal(typeof r.body.error, 'string');
    assert.equal((await s.search(sp, 'x')).status, 400);
    assert.equal((await s.call('GET', '/items/piege-001', { space: sp })).status, 400);
  }
  assert.deepEqual(fs.readdirSync(s.data).sort(), before, 'aucun dossier créé');
});

test('identifiants piégés : 400 (écriture : [\\w-]{6,60} ; lecture : avec :n en plus)', async () => {
  for (const id of ['abc', 'a'.repeat(61), '..%2F..%2Fetc', 'fiche.json', 'fiche-01:1', 'fiche-01%3A1', 'fi che01', 'a/b/c/d/e/f']) {
    assert.equal((await s.call('PUT', '/items/' + id, { space: A, body: card('fiche-001', 'x') })).status, 400, `PUT ${id}`);
  }
  for (const ref of ['abc', 'fiche-01:1234567', 'fiche-01:x', '..%2Fseule-a-01', 'seule-a-01:', 'seule-a-01:1:2']) {
    assert.equal((await s.call('GET', '/items/' + ref, { space: A })).status, 400, `GET items ${ref}`);
    assert.equal((await s.call('GET', '/timeline/' + ref, { space: A })).status, 400, `GET timeline ${ref}`);
  }
});

test('corps refusés : id différent de l’adresse, fiche invalide, JSON invalide, trop gros', async () => {
  assert.equal((await s.call('PUT', '/items/fiche-0001', { space: A, body: card('autre-0001', 'x') })).status, 400, 'body.id ≠ id');
  assert.equal((await s.call('PUT', '/items/fiche-0001', { space: A, body: { id: 'fiche-0001', v: 2 } })).status, 400, 'fiche invalide');
  assert.equal((await s.call('PUT', '/items/fiche-0001', { space: A, raw: '{pas du json' })).status, 400, 'JSON invalide');
  assert.equal((await s.call('POST', '/search', { space: A, raw: '[' })).status, 400, 'recherche : JSON invalide');
  const big = card('fiche-0001', 'x', [['gros', 'y'.repeat(2 * 1024 * 1024)]]);
  // plus de 2 Mo : 413 puis connexion coupée (SEC-3) ; fetch, encore en train d'envoyer, peut ne voir que la coupure
  const r = await s.call('PUT', '/items/fiche-0001', { space: A, body: big }).catch(e => ({ status: e.cause?.code || 'erreur' }));
  assert.ok([413, 'EPIPE', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(r.status), `plus de 2 Mo : ${r.status}`);
  assert.equal((await s.call('GET', '/items/fiche-0001', { space: A })).status, 404, 'rien rangé');
});

test('routes : santé, statistiques, inconnues', async () => {
  assert.deepEqual((await s.call('GET', '/health')).body, { ok: true, format: 1 });
  const st = (await s.call('GET', '/stats')).body;
  assert.deepEqual(Object.keys(st).sort(), ['modelStarts', 'modelState', 'rss', 'spaces']);
  assert.equal((await s.call('GET', '/nulle-part', { space: A })).status, 404);
  // retrait sans pierre tombale (documents du Hub) : seulement dans l'espace signé ; un espace absent n'est pas créé
  assert.deepEqual((await s.call('DELETE', '/items/seule-a-01', { space: 'c'.repeat(64) })).body, { ok: true, removed: false });
  assert.equal((await s.call('DELETE', '/items/..%2fx', { space: A })).status, 400);
});
