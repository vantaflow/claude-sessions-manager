'use strict';
// Critère 4 (D-14′) : sur le corpus figé, le service rend les mêmes 10 premiers résultats que searchBoth local (même
// moteur, même module de formatage). Référence : test/fixtures/expected-fake.json, produite par le code d'origine de
// l'app (test/tools/make-reference.js, vecteurs factices). MEMORY_TEST_MODEL_DIR (dossier avec model.i8 et
// vocab.txt) : même comparaison avec le vrai modèle, la référence étant alors calculée par l'app à l'instant.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { A, start } = require('./helpers');
const corpus = require('./fixtures/corpus.json');
const queries = require('./fixtures/queries.json');
const expected = require('./fixtures/expected-fake.json');

async function compare(ref, opts) {
  const s = await start(opts);
  try {
    for (const e of corpus) assert.equal((await s.put(A, e)).status, 200, e.id);
    for (const [i, q] of queries.entries()) {
      const { q: text, ...o } = q;
      const r = await s.search(A, text, o);
      assert.equal(r.status, 200);
      const want = ref.queries[i];
      assert.deepEqual(r.body.slice(0, 10).map(h => h.id), want.results.slice(0, 10).map(h => h.id), `10 premiers ids : ${JSON.stringify(q)}`);
      assert.deepEqual(r.body, want.results, `résultats identiques (format partagé) : ${JSON.stringify(q)}`);
    }
    for (const ref2 of Object.keys(ref.items)) {
      assert.equal((await s.call('GET', '/items/' + ref2, { space: A })).body.text, ref.items[ref2], `détail ${ref2}`);
      assert.equal((await s.call('GET', '/timeline/' + ref2, { space: A })).body.text, ref.timelines[ref2], `chronologie ${ref2}`);
    }
    return (await s.call('GET', '/stats')).body;
  } finally { await s.close(); }
}

test('référence figée (vecteurs factices) : mêmes résultats que searchBoth local', async () => {
  assert.equal(expected.queries.length, queries.length);
  await compare(expected, { fake: true });
});

test('vrai modèle (MEMORY_TEST_MODEL_DIR) : mêmes résultats que l’app, mémoire sous le plafond', { skip: !process.env.MEMORY_TEST_MODEL_DIR && 'MEMORY_TEST_MODEL_DIR absent' }, async () => {
  const { reference } = require(path.join(__dirname, '..', '..', 'test', 'tools', 'make-reference'));
  const dir = process.env.MEMORY_TEST_MODEL_DIR;
  const ref = await reference({ modelDir: dir });
  const st = await compare(ref, { fake: false, modelDir: dir });
  assert.equal(st.modelStarts, 1);
  assert.equal(st.modelState, 'ready');
  assert.ok(st.rss < 768 * 1024 * 1024, `RSS ${Math.round(st.rss / 1048576)} Mo`);
});
