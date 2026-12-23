'use strict';
// Durcissement après la revue sécurité de S-01 (rapports/securite-S-01.md) : entrées de la recherche bornées (SEC-1),
// fiche réduite à ses champs connus et un seul espace libéré par requête au-delà du plafond de mémoire (SEC-2), corps
// trop gros coupé sans attendre la fin de l'envoi et délais courts du serveur HTTP (SEC-3), dates invalides (SEC-4), champs d'une ligne sans retour à la
// ligne (SEC-5).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const storeLib = require('../../lib/memai/store');
const semantic = require('../../lib/memai/semantic');
const format = require('../../lib/memai/format');
const { spaces: openSpaces } = require('../lib/spaces');
const http = require('http');
const sign = require('../lib/sign');
const { A, SECRET, tmp, card, start } = require('./helpers');

let s;
before(async () => { s = await start(); });
after(() => s.close());

test('SEC-1 : q de plus de 1000 caractères, project ou type trop longs : 400', async () => {
  assert.equal((await s.put(A, card('borne-00001', 'Zebulon borne'))).status, 200);
  assert.equal((await s.search(A, 'z'.repeat(1001))).status, 400, 'q > 1000');
  assert.equal((await s.search(A, 'zebulon ' + 'x'.repeat(992))).status, 200, 'q = 1000');
  assert.equal((await s.search(A, 'zebulon', { project: 'p'.repeat(401) })).status, 400, 'project > 400');
  assert.equal((await s.search(A, 'zebulon', { type: 't'.repeat(21) })).status, 400, 'type > 20');
  assert.equal((await s.search(A, 'zebulon', { project: 'p', type: 'resume' })).status, 200);
});

test('SEC-1 : au plus 32 termes cherchés (les suivants ignorés)', () => {
  const st = storeLib.open(tmp('memsrv-terms-'));
  st.save(card('termes-0001', 'Zebulon'));
  const filler = Array.from({ length: 32 }, (_, i) => `mot${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}x`);
  assert.equal(st.search('zebulon').length, 1);
  assert.equal(st.search([...filler.slice(0, 31), 'zebulon'].join(' ')).length, 1, '32e terme : cherché');
  assert.equal(st.search([...filler, 'zebulon'].join(' ')).length, 0, '33e terme : ignoré');
});

test('SEC-2 : seuls les champs connus de la fiche et des observations sont gardés', async () => {
  const e = card('champs-0001', 'Champs', [['obs', 'texte']], { of: 'champs-0001', created: 5, sessionName: 'Nom', group: 'Groupe', branch: 'main',
    junk: 'j'.repeat(5000), nested: { deep: [1, 2, 3] } });
  e.obs[0] = { ...e.obs[0], createdAt: 7, evil: 'e'.repeat(5000) };
  e.summary.extra = 'x'.repeat(5000);
  assert.equal((await s.put(A, e)).status, 200);
  const disk = JSON.parse(fs.readFileSync(path.join(s.data, A, 'ai', 'champs-0001.json'), 'utf8'));
  assert.deepEqual(Object.keys(disk).sort(), ['branch', 'created', 'group', 'id', 'machine', 'obs', 'of', 'project', 'sessionName', 'summary', 'updated', 'v']);
  assert.deepEqual(Object.keys(disk.summary).sort(), ['next', 'request', 'state', 'title']);
  assert.deepEqual(Object.keys(disk.obs[0]).sort(), ['body', 'createdAt', 'files', 'id', 'keywords', 'title', 'type']);
  assert.equal(disk.created, 5); assert.equal(disk.obs[0].createdAt, 7);
  const odd = card('champs-0002', 'Dates', [['obs', 'x']], { created: 'hier' });
  odd.obs[0].createdAt = { $gt: 1 };
  assert.equal((await s.put(A, odd)).status, 200);
  const d2 = JSON.parse(fs.readFileSync(path.join(s.data, A, 'ai', 'champs-0002.json'), 'utf8'));
  assert.ok(!('created' in d2) && !('createdAt' in d2.obs[0]), 'dates non numériques retirées');
});

test('SEC-2 : au-delà du plafond de mémoire, un seul espace libéré par requête', async () => {
  const model = semantic.model({ dir: tmp('memsrv-trim-'), idle: Infinity, fake: true });
  let rss = 0;
  const sp = openSpaces({ data: tmp('memsrv-trim-'), model, maxSpaces: 20, maxMb: 100, rss: () => rss });
  const get = space => sp.write(space, 'fiche-0001', Date.now(), cur => (cur ? null : card('fiche-0001', 'x')));
  try {
    const hex = i => String(i).repeat(64).slice(0, 64);
    for (let i = 1; i <= 4; i++) await get(hex(i));
    assert.equal(sp.size(), 4);
    rss = 1e12; // toujours au-dessus du plafond
    await get(hex(5));
    assert.equal(sp.size(), 4, 'un seul libéré (le moins récent)');
    assert.ok(!sp.has(hex(1)) && sp.has(hex(2)) && sp.has(hex(5)));
    await get(hex(5));
    assert.equal(sp.size(), 3);
  } finally { sp.close(); model.stop(); }
});

test('SEC-3 : corps envoyé par morceaux sans content-length, au-delà de 2 Mo : 413 tout de suite, connexion coupée', async () => {
  const h = sign.headers(SECRET, { method: 'PUT', path: '/items/gros-000001', space: A, body: 'x' });
  let closed;
  const status = await new Promise((ok, ko) => {
    const rq = http.request({ host: '127.0.0.1', port: new URL(s.U).port, method: 'PUT', path: '/items/gros-000001', headers: { ...h, 'transfer-encoding': 'chunked' } }, r => {
      r.resume(); r.on('end', () => ok(r.statusCode));
    });
    rq.on('error', () => { }); // coupure attendue pendant l'envoi
    closed = new Promise(c => rq.on('close', c));
    const chunk = Buffer.alloc(256 * 1024, 120);
    const feed = () => { if (!rq.destroyed) rq.write(chunk, () => setImmediate(feed)); }; // envoi sans fin (rq.end() jamais appelé)
    feed();
    setTimeout(() => { rq.destroy(); ko(new Error('aucune réponse sans fin d’envoi')); }, 3000).unref();
  });
  assert.equal(status, 413);
  await Promise.race([closed, new Promise((_, ko) => setTimeout(() => ko(new Error('connexion jamais coupée')), 3000).unref())]);
});

test('SEC-3 : délais courts du serveur HTTP (requête 30 s, en-têtes 10 s)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /srv\.requestTimeout = 30e3;/);
  assert.match(src, /srv\.headersTimeout = 10e3;/);
});

test('SEC-4 : createdAt forcé en nombre fini (sinon updated), day() rend « ? » pour une date invalide', async () => {
  const e = storeLib.normalize(card('dates-00001', 'Dates', [['a'], ['b'], ['c']]));
  const n = storeLib.normalize({ ...e, obs: [{ ...e.obs[0], createdAt: 'hier' }, { ...e.obs[1], createdAt: Infinity }, { ...e.obs[2], createdAt: 42 }] });
  assert.deepEqual(n.obs.map(o => o.createdAt), [e.updated, e.updated, 42]);
  for (const t of [8.64e15 + 1, -8.64e15 - 1, NaN, 'x', undefined, 0]) assert.equal(format.day(t), '?', String(t));
  assert.equal(format.day(Date.UTC(2026, 0, 10, 8, 5)), '2026-01-10 08:05');
  // date hors de l'intervalle de Date : le détail et la chronologie répondent quand même (jamais 500)
  const f = card('dates-00002', 'Date folle', [['obs', 'x']]);
  f.obs[0].createdAt = 8.64e15 + 1;
  assert.equal((await s.put(A, f)).status, 200);
  assert.equal((await s.call('GET', '/items/dates-00002:0', { space: A })).status, 200);
  assert.equal((await s.call('GET', '/timeline/dates-00002', { space: A })).status, 200);
});

test('SEC-5 : retours à la ligne remplacés par des espaces dans les champs d’une ligne', async () => {
  const NL = 'a\r\n## Faux\rb\nc';
  const e = card('lignes-0001', NL, [[NL, 'corps\nsur deux lignes']], { sessionName: NL, group: NL, machine: NL, project: NL, branch: NL });
  e.obs[0].type = 'fix\n# x';
  const n = storeLib.normalize(e);
  for (const v of [n.summary.title, n.obs[0].title, n.obs[0].type, n.sessionName, n.group, n.machine, n.project, n.branch]) assert.doesNotMatch(v, /[\r\n]/, v);
  assert.equal(n.summary.title, 'a  ## Faux b c');
  assert.equal(n.obs[0].body, 'corps\nsur deux lignes', 'texte libre inchangé');
  assert.equal((await s.put(A, e)).status, 200);
  const text = (await s.call('GET', '/items/lignes-0001', { space: A })).body.text;
  assert.equal(text.split('\n').filter(l => l.startsWith('#')).length, 1, 'une seule ligne de titre');
});

// ---------------------------------------------------------------- revue sécurité de S-02 (rapports/securite-S-02.md)
test('S-02 : champ of borné (chaîne au format d’un identifiant de fiche, sinon retiré)', async () => {
  const ok = card('borneof-0001', 'Of valide', [], { of: 'conv-abc-123' });
  assert.equal((await s.put(A, ok)).status, 200);
  const read = id => JSON.parse(fs.readFileSync(path.join(s.data, A, 'ai', id + '.json'), 'utf8'));
  assert.equal(read('borneof-0001').of, 'conv-abc-123');
  for (const [i, of] of [['2', 'o'.repeat(5000)], ['3', 'a/../b-c'], ['4', 'abc'], ['5', 42], ['6', 'x'.repeat(61)]]) {
    assert.equal((await s.put(A, card('borneof-000' + i, 'Of', [], { of }))).status, 200, String(of).slice(0, 20));
    assert.ok(!('of' in read('borneof-000' + i)), 'of retiré : ' + String(of).slice(0, 20));
  }
});

// envoi par morceaux sans fin : statut reçu, puis connexion fermée par le service en moins de 2,5 s (le test ne coupe
// lui-même qu'au bout de 4 s, et échoue alors)
async function endless(headers, p = '/items/gros-000001') {
  const t0 = Date.now();
  let gaveUp = false, closedAt = 0;
  const status = await new Promise((ok, ko) => {
    const rq = http.request({ host: '127.0.0.1', port: new URL(s.U).port, method: 'PUT', path: p, headers: { ...headers, 'transfer-encoding': 'chunked' } }, r => {
      r.resume(); r.on('end', () => ok(r.statusCode));
    });
    rq.on('error', () => { }); // coupure attendue pendant l'envoi
    rq.on('close', () => { closedAt = Date.now() - t0; ok(0); });
    const chunk = Buffer.alloc(64 * 1024, 120);
    const feed = () => { if (!rq.destroyed) rq.write(chunk, () => setImmediate(feed)); };
    feed();
    setTimeout(() => { gaveUp = true; rq.destroy(); ko(new Error('aucune réponse sans fin d’envoi')); }, 4000).unref();
  });
  while (!closedAt) await new Promise(r => setTimeout(r, 20));
  assert.ok(!gaveUp && closedAt < 2500, `connexion coupée par le service (${closedAt} ms)`);
  return status;
}

test('S-02 : 401 (signature absente ou fausse) : réponse puis connexion coupée, corps jamais lu jusqu’au bout', async () => {
  assert.equal(await endless({ 'x-memory-space': A }), 401, 'sans signature');
  const bad = { ...sign.headers(SECRET, { method: 'PUT', path: '/items/gros-000001', space: A, body: 'x' }), 'x-memory-ts': '1' };
  assert.equal(await endless(bad), 401, 'horodatage expiré');
});
