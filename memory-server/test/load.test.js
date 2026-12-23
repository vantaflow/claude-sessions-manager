'use strict';
// Un seul fil pour tous les comptes (revue sécurité de S-06, SEC-1 et SEC-5) : index par mots borné et tenu à jour fiche par
// fiche, chargement et calculs par tranches, demandes groupées, réponse par mots pendant le calcul du sens, disque presque plein.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { A, B, SECRET, tmp, card, start } = require('./helpers');
const sign = require('../lib/sign');

const wait = ms => new Promise(r => setTimeout(r, ms));
const FULL = { status: 413, body: { error: 'mémoire de ce compte pleine', code: 'quota' } };
const run = (name, opts, fn) => test(name, { timeout: 120e3 }, async t => { const s = await start(opts); try { await fn(s, t); } finally { await s.close(); } });
// mots tous différents, courts : le plus d'entrées d'index possible pour le moins d'octets
let seq = 0; const word = () => (seq++).toString(36).padStart(4, 'q');
const fill = n => { let s = ''; while (s.length + 5 <= n) s += word() + ' '; return s; };
const hostile = (id, obs, files = 20) => ({ v: 1, id, updated: Date.UTC(2026, 0, 10), project: 'p', machine: 'm', summary: { title: 'x', request: '', state: '', next: '' },
  obs: Array.from({ length: obs }, (_, i) => ({ id: `${id}:${i}`, type: 'fix', title: 't', body: fill(800), keywords: [], files: Array.from({ length: files }, () => fill(300)) })) });
// plus long blocage du fil principal pendant fn
async function blocked(fn) {
  let max = 0, last = performance.now(), on = true;
  const loop = (async () => { while (on) { await new Promise(r => setImmediate(r)); const n = performance.now(); max = Math.max(max, n - last); last = n; } })();
  const out = await fn(); on = false; await loop;
  return { max, out };
}

// vrai service dans un processus à part, avec peu de mémoire : un arrêt n'emporte pas les essais
async function child(t, heap) {
  const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }), data = tmp();
  const c = spawn(process.execPath, ['--max-old-space-size=' + heap, path.join(__dirname, '..', 'server.js')], { env: { ...process.env, MEMORY_SECRET: SECRET, MEMORY_PORT: String(port), MEMORY_DATA: data, MEMORY_DISK_MB: '1', MEMORY_NEW_MB: '300', CSM_SEMANTIC_FAKE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => c.kill());
  let err = ''; c.stderr.on('data', d => { err += d; });
  await new Promise(r => c.stdout.once('data', r)); c.stdout.resume();
  const call = async (space, method, p, body) => { const b = typeof body === 'string' ? body : body && JSON.stringify(body); const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { ...sign.headers(SECRET, { method, path: p, space, body: b }), 'content-type': 'application/json' }, body: b }); return { status: r.status, retry: r.headers.get('retry-after'), body: await r.json() }; };
  return { call, data, alive: () => assert.equal(c.exitCode, null, err.slice(0, 300)) };
}

test('SEC-1 : 60 fiches faites pour gonfler l’index : le service survit avec peu de mémoire, l’autre compte répond', { timeout: 120e3 }, async t => {
  const { call, alive } = await child(t, 600);
  assert.equal((await call(B, 'PUT', '/items/fiche-0001', card('fiche-0001', 'Certificat'))).status, 200);
  const seen = {};
  for (let i = 0; i < 60; i++) {
    const id = `hostile-${i}`; let r;
    // la plus grosse d'abord, puis juste sous la borne d'une fiche
    for (const n of [200, 60]) { r = await call(A, 'PUT', '/items/' + id, hostile(id, n)); if (r.status === 200) break; }
    seen[r.status] = (seen[r.status] || 0) + 1;
    if (i % 10 === 0) { await call(A, 'POST', '/search', { q: 'qqq1 qqq2' }); assert.equal((await call(B, 'POST', '/search', { q: 'certificat' })).body.length, 1, `autre compte, après ${i + 1}`); }
  }
  assert.equal((await call(A, 'POST', '/search', { q: 'x' })).status, 200);
  assert.equal((await call(B, 'POST', '/search', { q: 'certificat' })).body.length, 1);
  alive();
  assert.ok(seen[413] > 0, JSON.stringify(seen));
});

run('SEC-1 : index par mots borné par compte (413 quota) ; réduire et retirer restent possibles, un autre compte n’est pas touché', { spaceMb: 5 }, async s => {
  let n = 0, r;
  for (; n < 40; n++) { r = await s.put(A, hostile(`dense-${100 + n}`, 5)); if (r.status !== 200) break; }
  assert.deepEqual(r, FULL); assert.ok(n >= 2, `${n} acceptées`);
  assert.ok(await s.app.spaces.weight(A) < 4 * 1024 * 1024, 'refusée par l’index, pas par les octets');
  assert.equal((await s.put(B, hostile('dense-100', 5))).status, 200);
  assert.equal((await s.put(A, { ...hostile('dense-100', 2), updated: Date.UTC(2026, 0, 11) })).body.applied, true, 'réduite');
  assert.equal((await s.put(A, { v: 1, id: 'dense-101', updated: Date.UTC(2026, 0, 11), forgotten: true })).body.applied, true, 'pierre tombale');
  assert.equal((await s.put(A, hostile('dense-999', 3))).status, 200, 'place rendue');
});

run('SEC-1 : une seule fiche au vocabulaire démesuré : 413 sans « quota » (signalée, pas renvoyée), rien d’écrit', {}, async s => {
  const r = await s.put(A, hostile('dense-100', 200));
  assert.equal(r.status, 413); assert.equal(r.body.code, undefined);
  assert.deepEqual(fs.readdirSync(s.data), []);
});

run('SEC-1 : champ raccourci : le texte envoyé n’est pas gardé en mémoire', {}, async s => {
  require('v8').setFlagsFromString('--expose-gc'); const gc = require('vm').runInNewContext('gc');
  gc(); const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 60; i++) assert.equal((await s.put(A, { ...card(`long-0${100 + i}`, 'x'), summary: { title: 'mot '.repeat(450e3), request: '', state: '', next: '' } })).status, 200);
  gc(); const grown = (process.memoryUsage().heapUsed - before) / 1048576;
  assert.ok(grown < 30, `${Math.round(grown)} Mo gardés`);
});

// un compte de 3 000 fiches et 60 000 documents, écrit directement sur le disque
function big(data, space, cards = 3000, obs = 19) {
  const dir = path.join(data, space, 'ai'); fs.mkdirSync(dir, { recursive: true });
  const W = 'certificat serveur synchro session démarrage fenêtre jeton fiche recherche index mémoire disque service compte erreur correction'.split(' ');
  const text = (n, i) => Array.from({ length: n }, (_, k) => W[(i * 7 + k * 5) % W.length] + (k % 6 ? '' : (i * 31 + k) % 5000)).join(' ');
  for (let i = 0; i < cards; i++) { const id = `grosse-${10000 + i}`; fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(card(id, text(6, i), Array.from({ length: obs }, (_, o) => [text(6, i + o), text(60, i * 3 + o)])))); }
}
run('SEC-1 : gros compte chargé, cherché, complété sans bloquer le fil plus de 200 ms ; chargement unique pour des demandes simultanées ; autre compte servi pendant', { freshMs: 100 }, async (s, t) => {
  big(s.data, A);
  await s.put(B, card('petite-0001', 'Certificat'));
  let reads = 0; const readdir = fs.readdirSync; t.mock.method(fs, 'readdirSync', function (p, ...a) { if (String(p) === path.join(s.data, A, 'ai')) reads++; return readdir.call(this, p, ...a); });
  let small = 0;
  const { max } = await blocked(async () => {
    const all = Promise.all([...Array.from({ length: 5 }, () => s.search(A, 'certificat')), s.call('GET', '/items', { space: A }), s.put(A, card('grosse-neuve', 'Neuve'))]);
    let done = false; void all.then(() => { done = true; });
    while (!done) { const t0 = performance.now(); assert.equal((await s.search(B, 'certificat')).body.length, 1); small = Math.max(small, performance.now() - t0); await wait(5); }
    for (const r of await all) assert.equal(r.status, 200);
    assert.equal((await s.search(A, 'neuve')).body[0].id, 'grosse-neuve', 'trouvée par mots tout de suite');
    await s.put(A, card('grosse-neuve2', 'Encore neuve')); await s.search(A, 'certificat serveur');
  });
  assert.equal(reads, 3, 'un seul chargement (place, puis deux parcours du dossier)');
  assert.ok(max < 200, `fil bloqué ${Math.round(max)} ms`);
  assert.ok(small < 400, `autre compte : ${Math.round(small)} ms`);
});

run('mémoire estimée bornée : les comptes les moins récents sont libérés avant d’en charger un autre, calcul arrêté et repris de là ; un compte seul est toujours servi', { budgetMb: 12, smallMb: 0, freshMs: 50 }, async s => {
  const ids = ['1', '2', '3'].map(x => x.repeat(64));
  for (const x of ids) big(s.data, x, 400, 19); // environ 4 Mo de fichiers, donc 10 Mo estimés chacun
  const embed = s.app.model.embed; let seen = 0;
  s.app.model.embed = async t => { if (t.length > 1) { seen += t.length; await wait(20); } return embed(t); };
  const all = await Promise.all(ids.map(x => s.search(x, 'certificat')));
  assert.ok(all.every(r => r.status === 200 && r.body.length === 10));
  assert.equal(s.app.spaces.size(), 1);
  // calcul par le sens des comptes libérés : arrêté, partie faite écrite ; repris sans tout refaire
  for (let i = 0; i < 12; i++) for (const x of ids) { assert.equal((await s.search(x, 'certificat')).status, 200); await wait(60); }
  for (const x of ids) { await s.search(x, 'certificat'); await s.app.spaces.idle(x); }
  assert.ok(seen <= 3 * 8000 * 1.5, `${seen} documents calculés pour 24 000`);
});

run('chargement interrompu par un effacement : 409, rien de recréé ; chargement en échec : ce compte seulement, puis repris', {}, async (s, t) => {
  big(s.data, A, 800, 5);
  const hit = s.search(A, 'certificat'); await wait(5);
  assert.equal((await s.call('DELETE', '/space', { space: A })).status, 200);
  assert.equal((await hit).status, 409);
  assert.equal(fs.existsSync(path.join(s.data, A)), false);
  await s.put(B, card('petite-0001', 'Certificat')); s.app.spaces.release(B);
  const readdir = fs.readdirSync; let ko = true;
  t.mock.method(fs, 'readdirSync', function (p, ...a) { if (ko && String(p).includes(B)) throw new Error('disque'); return readdir.call(this, p, ...a); });
  assert.equal((await s.search(B, 'certificat')).status, 500);
  assert.equal((await s.put('c'.repeat(64), card('petite-0001', 'x'))).status, 200);
  ko = false; assert.equal((await s.search(B, 'certificat')).body.length, 1);
});

run('index par le sens en construction : réponse par mots sans attendre, puis par le sens', { freshMs: 50 }, async s => {
  const embed = s.app.model.embed; let open; const gate = new Promise(r => { open = r; });
  await s.put(A, card('sens-00001', 'Certificat')); await s.put(A, card('sens-00002', 'Autre chose'));
  s.app.model.embed = async t => { await gate; return embed(t); };
  const t0 = performance.now(), r = await s.search(A, 'certificat');
  assert.deepEqual([r.status, r.body.map(h => h.id)], [200, ['sens-00001']]); assert.ok(performance.now() - t0 < 1000);
  open(); s.app.model.embed = embed;
});

test('SEC-5 : disque presque plein : plus rien ne grossit (413 quota), réduire et retirer passent ; place relue toutes les 10 s', async () => {
  const GB = 1024 ** 3; let left = 100 * GB, asked = 0; const total = 200 * GB;
  const s = await start({ statfs: () => { asked++; return { bsize: 1, bavail: left, blocks: total }; } });
  const now = Date.now(); let shift = 0; const real = Date.now; Date.now = () => real() + shift;
  try {
    assert.equal((await s.put(A, card('disque-001', 'Un titre assez long'))).status, 200);
    await s.put(A, card('disque-002', 'x')); assert.equal(asked, 1, 'gardée');
    left = 4 * GB; assert.equal((await s.put(A, card('disque-003', 'x'))).status, 200, 'pas encore relue');
    shift = 11e3;
    assert.deepEqual(await s.put(A, card('disque-004', 'x')), { status: 413, body: { error: 'disque du serveur presque plein', code: 'quota' } });
    assert.equal((await s.put(B, card('disque-001', 'x'))).status, 413); assert.equal(fs.existsSync(path.join(s.data, B)), false);
    assert.equal((await s.put(A, card('disque-001', 'Court', [], { updated: now }))).body.applied, true, 'réduite');
    assert.equal((await s.put(A, { v: 1, id: 'disque-002', updated: now, forgotten: true })).body.applied, true);
    left = 6 * GB; shift = 22e3; assert.equal((await s.put(A, card('disque-005', 'x'))).status, 200);
  } finally { Date.now = real; await s.close(); }
  // petit disque : 10 % ; place inconnue : n'empêche rien
  const p = await start({ statfs: () => ({ bsize: 1, bavail: 3 * GB, blocks: 20 * GB }) }); assert.equal((await p.put(A, card('disque-001', 'x'))).status, 200); await p.close();
  const q = await start({ statfs: () => { throw new Error('inconnu'); } }); assert.equal((await q.put(A, card('disque-001', 'x'))).status, 200); await q.close();
});

// ---------------------------------------------------------------- contre-vérification de S-06 (SEC-7 à SEC-9)
test('SEC-7 : 100 envois simultanés de 2 Mo pendant le chargement d’un gros compte : le service survit, refuse avec retry-after, sert les autres', { timeout: 120e3 }, async t => {
  const { call, data, alive } = await child(t, 400);
  big(data, A, 2500, 19);
  await call(B, 'PUT', '/items/fiche-0001', card('fiche-0001', 'Certificat'));
  // texte hors des champs connus : tout doit être jeté avant la moindre attente
  // (des centaines de milliers de petits tableaux : 2 Mo reçus, dix fois plus une fois lus)
  const pad = `"liste":[${'[],'.repeat(650e3)}[]],`, rs = [];
  const all = Promise.all(Array.from({ length: 100 }, (_, i) => call(A, 'PUT', '/items/envoi-' + (1000 + i), '{' + pad + JSON.stringify(card('envoi-' + (1000 + i), 'Envoi')).slice(1)).then(r => rs.push(r), e => rs.push({ status: 'coupé ' + e.cause?.code }))));
  assert.equal((await call(B, 'POST', '/search', { q: 'certificat' })).body.length, 1, 'autre compte');
  await call(B, 'PUT', '/items/fiche-0002', card('fiche-0002', 'Autre')).then(r => assert.ok(r.status === 200 || r.retry, String(r.status)));
  await all; alive();
  const n = {}; for (const r of rs) n[r.status] = (n[r.status] || 0) + 1;
  assert.deepEqual(Object.keys(n).sort(), ['200', '503'], JSON.stringify(n));
  assert.ok(n[200] >= 4 && n[503] >= 50, JSON.stringify(n));
  for (const r of rs) if (r.status === 503) { assert.ok(Number(r.retry) >= 1); assert.match(r.body.error, /réessaie/); }
  assert.equal((await call(A, 'PUT', '/items/envoi-9999', card('envoi-9999', 'Après'))).status, 200, 'accepté ensuite');
});

run('SEC-7 : au plus 4 envois en attente par compte ; place rendue après une réponse, une erreur ou une signature refusée', {}, async s => {
  await s.put(A, card('place-0001', 'x')); s.app.spaces.release(A);
  let open; const gate = new Promise(r => { open = r; }), write = s.app.spaces.write;
  s.app.spaces.write = async (...a) => { await gate; return write(...a); };
  const four = Array.from({ length: 4 }, (_, i) => s.put(A, card('place-000' + (2 + i), 'x'))); await wait(100);
  assert.equal((await s.put(A, card('place-0009', 'x'))).status, 503);
  const other = s.put(B, card('place-0001', 'x')); open();
  assert.deepEqual((await Promise.all([...four, other])).map(r => r.status), [200, 200, 200, 200, 200]);
  for (let i = 0; i < 6; i++) {
    assert.equal((await s.call('PUT', '/items/place-0010', { space: A, raw: '{' })).status, 400);
    assert.equal((await fetch(s.U + '/items/place-0010', { method: 'PUT', headers: { ...sign.headers('autre'.repeat(10), { method: 'PUT', path: '/items/place-0010', space: A, body: '{}' }) }, body: '{}' })).status, 401);
  }
  assert.equal((await s.put(A, card('place-0011', 'x'))).status, 200);
});

run('SEC-8 : les plus gros comptes sont libérés d’abord ; un petit compte se charge pendant que de gros chargements occupent le service', { budgetMb: 45, smallMb: 1 }, async s => {
  const [G1, G2, G3, P1, P2] = ['1', '2', '3', '4', '5'].map(x => x.repeat(64));
  big(s.data, G1, 700, 19); big(s.data, G2, 500, 19); for (const p of [P1, P2]) big(s.data, p, 5, 2);
  for (const x of [P1, G2, P2]) await s.search(x, 'certificat'); // P1 : le moins récent
  await s.search(G1, 'certificat');
  assert.deepEqual([P1, P2, G1, G2].map(x => s.app.spaces.has(x)), [true, true, true, false], 'gros compte libéré, petits gardés');
  s.app.spaces.release(P1); s.app.spaces.release(G1);
  big(s.data, G3, 700, 19);
  let done = 0; const bigs = [G1, G2, G3].map(x => s.search(x, 'certificat').then(r => { done++; return r; }));
  await wait(20);
  const r = await s.search(P1, 'certificat');
  assert.equal(r.body.length, 10); assert.equal(done, 0, 'servi avant la fin des gros');
  assert.ok((await Promise.all(bigs)).every(x => x.status === 200));
});

run('SEC-9 : effacement pendant qu’un chargement attend de la place : dossier jamais recréé', { budgetMb: 12, smallMb: 0, purgeWaitMs: 50 }, async s => {
  // le premier compte garde la place (calcul retenu), le second attend
  big(s.data, A, 400, 19); big(s.data, B, 400, 19);
  const embed = s.app.model.embed; let open; const gate = new Promise(r => { open = r; });
  s.app.model.embed = async t => { await gate; return embed(t); };
  const first = s.search(A, 'certificat'); while (!s.app.spaces.has(A)) await wait(5);
  await wait(50); const second = s.search(B, 'certificat'); await wait(100);
  assert.equal((await s.call('DELETE', '/space', { space: B })).status, 200);
  assert.equal(fs.existsSync(path.join(s.data, B)), false);
  open(); s.app.model.embed = embed;
  assert.equal((await second).status, 409); await first; await wait(200);
  assert.equal(fs.existsSync(path.join(s.data, B)), false, 'pas de dossier après coup');
});
