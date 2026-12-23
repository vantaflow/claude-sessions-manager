'use strict';
// Modèle partagé (D-1′) : un seul fil de calcul pour tous les index, gardé chaud côté service, jamais téléchargé
// par le service ; un index par espace, libérable sans toucher au modèle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const semantic = require('../../lib/memai/semantic');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'memsrv-model-'));
const docsOf = list => () => list;
const wait = ms => new Promise(r => setTimeout(r, ms));

test('modèle partagé : un seul fil pour deux index, chacun ses documents', async () => {
  const m = semantic.model({ dir: tmp(), idle: Infinity, fake: true });
  const a = semantic.index({ dir: tmp(), model: m, on: () => true, docs: docsOf([{ id: 'aaaaaa01', text: 'certificat expiré en recette' }]) });
  const b = semantic.index({ dir: tmp(), model: m, on: () => true, docs: docsOf([{ id: 'bbbbbb01', text: 'party mode vibe' }]) });
  try {
    await a.refresh(); await b.refresh();
    assert.equal(a.status().state, 'ready'); assert.equal(b.status().state, 'ready');
    assert.deepEqual((await a.search('certificat')).map(x => x.id), ['aaaaaa01']);
    assert.deepEqual((await b.search('certificat')).map(x => x.id), ['bbbbbb01'], 'b ne voit que ses documents');
    assert.equal(m.starts(), 1, 'un seul fil de calcul');
    a.stop();
    assert.deepEqual((await b.search('vibe')).map(x => x.id), ['bbbbbb01'], 'libérer un index ne coupe pas le modèle');
    assert.equal(m.starts(), 1);
  } finally { m.stop(); }
});

test('modèle partagé : gardé chaud avec idle Infinity, arrêté après inactivité sinon', async () => {
  const docs = docsOf([{ id: 'aaaaaa01', text: 'un texte' }]);
  const hot = semantic.model({ dir: tmp(), idle: Infinity, fake: true }), cold = semantic.model({ dir: tmp(), idle: 30, fake: true });
  try {
    for (const m of [hot, cold]) {
      const ix = semantic.index({ dir: tmp(), model: m, on: () => true, docs });
      await ix.refresh(); await wait(200); await ix.search('texte');
    }
    assert.equal(hot.starts(), 1, 'chaud : jamais relancé');
    assert.equal(cold.starts(), 2, 'inactif : arrêté puis relancé');
  } finally { hot.stop(); cold.stop(); }
});

test('modèle absent et téléchargement interdit : aucun appel réseau, état « missing », index vide', async () => {
  const prev = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('réseau interdit'); };
  const m = semantic.model({ dir: tmp(), idle: Infinity, fake: false, download: false });
  try {
    assert.equal(await m.prepare(), false);
    assert.equal(m.state().state, 'missing');
    const ix = semantic.index({ dir: tmp(), model: m, on: () => true, docs: docsOf([{ id: 'aaaaaa01', text: 'x' }]) });
    await ix.refresh();
    assert.deepEqual(await ix.search('x'), [], 'recherche par le sens vide : la recherche par mots répond seule');
    assert.equal(calls, 0, 'aucun téléchargement');
    assert.equal(m.starts(), 0, 'aucun fil lancé');
  } finally { globalThis.fetch = prev; m.stop(); }
});

test('index gardé en 0600 et relu après libération', { skip: process.platform === 'win32' }, async () => {
  const m = semantic.model({ dir: tmp(), idle: Infinity, fake: true }), dir = tmp();
  const docs = docsOf([{ id: 'aaaaaa01', text: 'certificat' }, { id: 'aaaaaa02', text: 'vibe' }]);
  try {
    const ix = semantic.index({ dir, model: m, on: () => true, docs });
    await ix.refresh(); ix.stop();
    for (const f of ['index.bin', 'index.json']) assert.equal(fs.statSync(path.join(dir, f)).mode & 0o777, 0o600, f);
    const m2 = semantic.model({ dir: tmp(), idle: Infinity, fake: true });
    const again = semantic.index({ dir, model: m2, on: () => true, docs });
    await again.refresh();
    assert.equal(again.status().docs, 2);
    assert.equal(m2.starts(), 0, 'index relu du disque : rien à recalculer');
    m2.stop();
  } finally { m.stop(); }
});

// modèle dont chaque calcul attend le feu vert du test : rafraîchissement arrêté en plein milieu
function gated(m) {
  let go, seen; const st = { gate: new Promise(r => { go = r; }), reached: new Promise(r => { seen = r; }) };
  return { ...m, embed: async texts => { seen(); await st.gate; return m.embed(texts); }, reached: st.reached, open: () => go() };
}
test('index : close() pendant un calcul → promesse finie, plus rien d’écrit, schedule et refresh sans effet', async () => {
  const m = semantic.model({ dir: tmp(), idle: Infinity, fake: true }), g = gated(m), dir = tmp();
  try {
    const ix = semantic.index({ dir, model: g, on: () => true, docs: docsOf([{ id: 'aaaaaa01', text: 'certificat' }]) });
    assert.equal(ix.busy(), false);
    void ix.refresh(); await g.reached;
    void ix.refresh(); // second passage demandé : abandonné aussi
    assert.equal(ix.busy(), true);
    const end = ix.close();
    fs.rmSync(dir, { recursive: true, force: true }); // purge : dossier retiré
    g.open(); await end;
    assert.equal(ix.busy(), false);
    ix.schedule(1); await ix.refresh(); await wait(50);
    assert.equal(fs.existsSync(dir), false, 'dossier jamais recréé');
    await ix.close(); // rejouable
  } finally { m.stop(); }
});
test('index relu par morceaux : identifiants piégés, nombreux ou absents : mêmes documents, rien à recalculer', async () => {
  const m = semantic.model({ dir: tmp(), idle: Infinity, fake: true });
  try {
    for (const n of [0, 1, 9000]) {
      const dir = tmp(), docs = docsOf([...(n ? [{ id: 'a"],["b', text: 'certificat' }, { id: 'é\\"],["', text: 'autre' }] : []), ...Array.from({ length: n }, (_, i) => ({ id: 'document-numero-' + i + '-'.repeat(40), text: 'texte ' + i }))]);
      await semantic.index({ dir, model: m, on: () => true, docs }).refresh();
      if (n) assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).ids.length, n + 2);
      let calls = 0; const count = { ...m, embed: t => { calls += t.length; return m.embed(t); } };
      for (const lazy of [false, true]) {
        const ix = semantic.index({ dir, model: count, on: () => true, docs, lazy });
        if (lazy) await ix.load();
        await ix.refresh(); assert.equal(calls, 0, `${n} documents`); assert.equal(ix.status().docs, n ? n + 2 : 0);
      }
    }
  } finally { m.stop(); }
});
test('index : close() annule un passage programmé ; stop() laisse finir et écrire le calcul en cours', async () => {
  const m = semantic.model({ dir: tmp(), idle: Infinity, fake: true }), docs = docsOf([{ id: 'aaaaaa01', text: 'certificat' }]);
  try {
    const d1 = tmp(), a = semantic.index({ dir: d1, model: m, on: () => true, docs });
    a.schedule(20); await a.close(); await wait(80);
    assert.deepEqual(fs.readdirSync(d1), []);
    const d2 = tmp(), g = gated(m), b = semantic.index({ dir: d2, model: g, on: () => true, docs });
    const run = b.refresh(); await g.reached; b.stop(); g.open(); await run;
    assert.ok(fs.existsSync(path.join(d2, 'index.bin')));
  } finally { m.stop(); }
});

// ---------------------------------------------------------------- service : N espaces, un modèle, mémoire bornée
const { card, start } = require('./helpers');
const hex = n => n.toString(16).padStart(2, '0').repeat(32);
const stats = async s => (await s.call('GET', '/stats')).body;
async function fill(s, n) {
  for (let i = 1; i <= n; i++) {
    assert.equal((await s.put(hex(i), card(`fiche-${i}-000`, `Certificat espace ${i}`, [['Renouvelé', `certificat numéro ${i}`]]))).status, 200);
    const r = await s.search(hex(i), 'certificat');
    assert.equal(r.status, 200);
    assert.ok(r.body.length && r.body.every(h => h.id.startsWith(`fiche-${i}-`)), `espace ${i} : ses fiches seulement`);
  }
}

test('service : 5 espaces actifs, modèle chargé une fois, mémoire sous le plafond', async () => {
  const s = await start({ maxMb: 768, maxSpaces: 20 });
  try {
    await fill(s, 5);
    const st = await stats(s);
    assert.equal(st.modelStarts, 1, 'un seul fil de calcul');
    assert.equal(st.spaces, 5);
    assert.equal(st.modelState, 'ready');
    assert.ok(st.rss < 768 * 1024 * 1024, `RSS ${Math.round(st.rss / 1048576)} Mo sous 768 Mo`);
  } finally { await s.close(); }
});

test('service : au plus MAX_SPACES espaces ouverts, les moins récents libérés', async () => {
  const s = await start({ maxSpaces: 2 });
  try {
    await fill(s, 5);
    assert.equal((await stats(s)).spaces, 2);
    assert.ok(s.app.spaces.has(hex(5)) && s.app.spaces.has(hex(4)) && !s.app.spaces.has(hex(1)), 'les deux plus récents gardés');
    assert.equal((await stats(s)).modelStarts, 1, 'libérer un espace ne touche pas au modèle');
  } finally { await s.close(); }
});

test('service : espaces inactifs libérés, index relu du disque ensuite', async () => {
  const s = await start({ idleMs: 50 });
  try {
    await fill(s, 3);
    const before = (await s.search(hex(2), 'certificat renouvelé')).body;
    await wait(80); s.app.spaces.sweep();
    assert.equal((await stats(s)).spaces, 0, 'tous libérés');
    assert.ok(fs.existsSync(path.join(s.data, hex(2), 'semantic', 'index.bin')), 'index gardé sur le disque');
    assert.deepEqual((await s.search(hex(2), 'certificat renouvelé')).body, before, 'mêmes résultats après relecture');
    assert.equal((await stats(s)).modelStarts, 1);
  } finally { await s.close(); }
});

test('service : au-delà du plafond de mémoire, seul l’espace en cours reste ouvert', async () => {
  const s = await start({ maxMb: 1 });
  try {
    await fill(s, 3);
    assert.equal((await stats(s)).spaces, 1);
    assert.ok(s.app.spaces.has(hex(3)));
  } finally { await s.close(); }
});
