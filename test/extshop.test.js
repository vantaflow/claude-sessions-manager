'use strict';
// Boutique (lib/extshop.js, docs/boutique) : catalogue publié cohérent avec ses fichiers, et lecture prudente.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanCatalogue, SIGNER } = require('../lib/extshop');
const { open, parseEnvelope } = require('../lib/extsign');
const { cleanExtension } = require('../lib/extensions');

const DIR = path.join(__dirname, '..', 'docs', 'boutique');
const read = f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const plain = (v, n) => String(v).slice(0, n);

test('boutique publiée : chaque extension est valide, à la même version, avec son lien de mise à jour et ses textes anglais', () => {
  const list = cleanCatalogue(read('catalogue.json'), plain);
  const files = fs.readdirSync(DIR).filter(f => f.endsWith('.csm.json')).map(f => f.replace('.csm.json', '')).sort();
  assert.deepEqual(list.map(x => x.id).sort(), files);
  for (const x of list) {
    const o = read(`${x.id}.csm.json`), ext = cleanExtension(o);
    assert.equal(ext.id, x.id); assert.equal(ext.version, x.version, x.id); assert.equal(ext.name, x.name); assert.equal(ext.description, x.description);
    assert.equal(ext.updateUrl, `https://kalyxo.cc/sessions/boutique/${x.id}.csmx-ext`); assert.equal(ext.updateSigner, SIGNER);
    const env = parseEnvelope(fs.readFileSync(path.join(DIR, `${x.id}.csmx-ext`), 'utf8')), signed = open(env, { signer: SIGNER });
    assert.deepEqual(JSON.parse(signed.text), o, `${x.id} : à signer de nouveau (node scripts/sign-boutique.js)`); assert.equal(signed.version, x.version);
    assert.throws(() => open({ ...env, data: Buffer.from(signed.text.replace('Kalyxo', 'Pirate')).toString('base64url') }, { signer: SIGNER }), /signature/i);
    assert.ok(ext.templates.length && x.en?.name && x.en.description, x.id);
    assert.ok(!ext.secrets?.length && !o.engineering, 'ni jeton ni expert dans une extension gratuite');
    assert.ok(ext.templates.every(m => m.mode === 'default'), 'chaque modification de fichier demande l’accord ; « plan » empêcherait aussi d’écrire l’affichage');
  }
});

test('catalogue reçu : entrées invalides ou en double écartées, textes bornés, format inconnu refusé', () => {
  const ok = { id: 'bonne', name: 'Bonne', version: '1' };
  const got = cleanCatalogue({ boutique: 1, extensions: [ok, ok, null, { id: '../x', name: 'x' }, { id: 'sans-nom' }, { id: 'longue', name: 'n'.repeat(500) }] }, plain);
  assert.deepEqual(got.map(x => x.id), ['bonne', 'longue']); assert.equal(got[1].name.length, 60);
  for (const o of [null, {}, { boutique: 2, extensions: [] }, { boutique: 1, extensions: 'x' }]) assert.throws(() => cleanCatalogue(o, plain), /illisible/);
});
