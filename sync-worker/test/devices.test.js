// Règles de la clé de machine (src/devices.js, src/security.js) sur une base en mémoire : demandes en attente, après un
// effacement, changement de code, comptes sans aucune clé, bornes. Le parcours complet est dans security.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { memoryDb } from './helpers-db.mjs';
import { gate, accountRoutes, wipeRoutes, sha256 } from '../src/security.js';
import * as D from '../src/devices.js';

const hex = n => crypto.randomBytes(n).toString('hex');
function account() {
  const env = { DB: memoryDb() }, space = hex(32), tasks = [], ctx = { waitUntil: p => tasks.push(p) };
  env.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${space}', 1, '')`);
  const call = async (method, p, h = {}, body) => {
    const url = new URL('https://s' + p), req = new Request(url, { method, headers: h, body: body && JSON.stringify(body) });
    const r = await gate(req, env, space, ctx) || (p === '/device' ? await D.deviceKeyRoute(req, env, space, ctx) : p.startsWith('/account') ? await accountRoutes(req, env, url, space, ctx, {})
      : p.startsWith('/wipe') ? await wipeRoutes(req, env, url, space, ctx) : new Response('{"ok":true}'));
    await Promise.all(tasks.splice(0));
    return { status: r.status, body: await r.json() };
  };
  const H = (id, key, name = 'm') => ({ 'x-csm-dev': id, 'x-csm-machine': name, ...(key ? { 'x-csm-dev-key': key } : {}) });
  const on = (h, m = 'GET', p = '/sessions', b) => call(m, p, h, b);
  const ask = async (id = hex(6), name) => { const r = await call('POST', '/device', H(id, '', name)); return { id, h: H(id, r.body.token, name), key: r.body.token, state: r.body.state, status: r.status }; };
  const machine = async (id, name) => { const m = await ask(id, name); assert.equal((await on(m.h)).status, 200); return m; };
  const old = async (id = hex(6)) => { const h = H(id); await on(h); return { id, h }; }; // version sans clé, déjà vue
  const page = (p, b) => call(b ? 'POST' : 'GET', '/account' + p, {}, b);
  const actions = () => env.DB.raw.prepare('SELECT action FROM csm_audit ORDER BY id').all().map(x => x.action);
  return { env, space, call, on, H, ask, machine, old, page, actions };
}
const cutBy = (x, m, dev) => x.on(m.h, 'POST', '/account/device', { dev, blocked: true });

test('demande en attente : sa clé n’est jamais redonnée, ni avant ni juste après l’approbation', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(); await cutBy(x, a, v.id);
  const n = await x.ask(undefined, 'Portable neuf'); assert.equal(n.state, 'pending');
  assert.equal((await x.ask(n.id, 'Portable neuf')).status, 409, 'demande déjà faite');
  assert.equal((await x.on(a.h, 'POST', '/account/device-approve', { dev: n.id })).status, 200);
  assert.equal((await x.ask(n.id)).status, 409, 'approuvée, pas encore servie');
  assert.equal((await x.on(n.h)).status, 200, 'la vraie machine');
  const y = account(), id = hex(6), one = await y.ask(id), two = await y.ask(id); // réponse perdue, machine acceptée : redonnée
  assert.notEqual(one.key, two.key); assert.equal((await y.on(two.h)).status, 200);
});

test('demande en attente : même code court chez la machine et dans les listes d’approbation, propre à sa clé', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(); await cutBy(x, a, v.id);
  const n = await x.ask(undefined, 'Même nom'), o = await x.ask(undefined, 'Même nom'), h = await sha256(n.key);
  const code = crypto.createHash('sha256').update('csm-machine|' + h).digest('hex').slice(0, 8).toUpperCase().replace(/(.{4})/, '$1-'); // calcul de l'app (lib/devicekey.js)
  const list = (await x.page('')).body.pending, wipe = (await x.on(a.h, 'GET', '/wipe')).body.pending;
  for (const l of [list, wipe]) { assert.equal(l.find(y => y.dev === n.id).code, code); assert.notEqual(l.find(y => y.dev === o.id).code, code); assert.ok(!JSON.stringify(l).includes(h)); }
});

test('après un effacement déclaré : compte à clés, identifiant connu sans clé refusé ; compte sans aucune clé, anciennes versions connues servies', async () => {
  const x = account(), o = await x.old(), a = await x.machine(), v = await x.machine();
  await x.on(a.h, 'POST', '/wipe', { dev: v.id }); assert.equal((await x.on(v.h, 'POST', '/wipe/done')).status, 200);
  assert.equal((await x.on(o.h)).status, 426); assert.equal((await x.on(o.h, 'POST', '/wipe', { dev: a.id })).status, 426); assert.equal((await x.on({}, 'GET', '/live')).status, 426);
  assert.equal((await x.on(a.h)).status, 200);
  const y = account(), p = await y.old(), w = await y.old();
  assert.equal((await y.page('/wipe', { dev: w.id })).status, 200); assert.equal((await y.on(w.h, 'POST', '/wipe/done')).status, 200);
  assert.equal((await y.on(p.h)).status, 200, 'connue'); assert.equal((await y.on({}, 'GET', '/live')).status, 200);
  assert.equal((await y.on(y.H(hex(6)))).status, 426, 'inconnue'); assert.equal((await y.ask()).state, 'pending');
});

test('changer de code : l’ancien espace se supprime sans clé ou en attente, jamais depuis une machine coupée, à effacer ou effacée', async () => {
  const x = account(), o = await x.old(), a = await x.machine(), v = await x.machine(), w = await x.machine(), e = await x.machine();
  await cutBy(x, a, v.id); await x.on(a.h, 'POST', '/wipe', { dev: w.id }); await x.on(a.h, 'POST', '/wipe', { dev: e.id }); await x.on(e.h, 'POST', '/wipe/done');
  const n = await x.ask(), del = h => x.on(h, 'DELETE', '/space');
  for (const h of [o.h, {}, n.h, a.h]) assert.equal((await del(h)).status, 200);
  assert.deepEqual([(await del(v.h)).status, (await del(w.h)).status, (await del(e.h)).status], [403, 410, 403]);
  assert.equal((await x.on(n.h)).status, 403, 'le reste attend toujours l’accord');
});

test('compte sans aucune clé : la page lève les coupures et les ordres de l’utilisateur, quelle que soit leur origine ; jamais ceux de l’administrateur', async () => {
  const x = account(), a = await x.old(), v = await x.old(), z = await x.old(), raw = s => x.env.DB.raw.exec(s);
  raw(`INSERT INTO csm_device_blocks (space, dev, at, origin, reason) VALUES ('${x.space}', '${v.id}', 1, 'compte', 'depuis la page Mon compte')`); // coupée avant la mise à jour du serveur
  assert.equal((await x.on(a.h)).status, 426); assert.equal((await x.page('/device', { dev: v.id, blocked: false })).status, 200); assert.equal((await x.on(a.h)).status, 200);
  assert.equal((await x.on(a.h, 'POST', '/wipe', { dev: v.id })).status, 200); assert.equal((await x.page('/wipe', { dev: v.id, cancel: true })).status, 200, 'ordre d’une autre machine');
  raw(`INSERT INTO csm_wipes (space, dev, at, origin) VALUES ('${x.space}', '${z.id}', 1, 'admin')`); assert.equal((await x.page('/wipe', { dev: z.id, cancel: true })).status, 403);
  // une demande en attente ne compte pas comme une clé du compte
  const y = account(), b = await y.old(); y.env.DB.raw.exec(`INSERT INTO csm_device_blocks (space, dev, at, origin, reason) VALUES ('${y.space}', '${b.id}', 1, 'compte', 'depuis la page Mon compte')`);
  assert.equal((await y.ask()).state, 'pending'); assert.equal((await y.page('/device', { dev: b.id, blocked: false })).status, 200);
});

test('première clé donnée dans un compte restreint : au journal et signalée', async t => {
  const sent = []; t.mock.method(globalThis, 'fetch', async (u, o) => { sent.push(JSON.parse(o.body).content); return new Response('ok'); });
  const x = account(); x.env.ALERT_WEBHOOK = 'https://alerte.test/x';
  const a = await x.old(), v = await x.old(); await x.page('/device', { dev: v.id, blocked: true }); sent.length = 0;
  const k = await x.ask(a.id, 'Bureau'); assert.equal(k.state, 'ok');
  assert.ok(x.actions().includes('clé donnée à une machine connue (compte restreint)')); assert.ok(sent.some(s => /Bureau/.test(s) && s.includes('clé')), sent.join('|'));
  const y = account(); await y.old(a.id); await y.ask(a.id); assert.ok(!y.actions().some(s => /restreint/.test(s)), 'compte ordinaire : rien de plus');
});

test('gestes sur une machine : identifiant connu seulement, 60 par heure au code seul, à part de ceux d’une machine reconnue', async () => {
  const x = account(), a = await x.machine(), b = await x.machine();
  for (const [p, body] of [['/wipe', {}], ['/device', { blocked: true }], ['/device-name', { name: 'x' }], ['/forget', {}]]) assert.equal((await x.page(p, { dev: hex(6), ...body })).status, 404, p);
  assert.equal((await x.on(a.h, 'POST', '/wipe', { dev: hex(6) })).status, 404);
  assert.equal(x.env.DB.raw.prepare('SELECT COUNT(*) AS n FROM csm_wipes').get().n, 0); assert.equal((await x.on((await x.old()).h)).status, 200, 'aucun faux ordre ne restreint le compte');
  let last; for (let i = 0; i < 61; i++) last = await x.page('/device-name', { dev: b.id, name: 'n' + i }); assert.equal(last.status, 429);
  assert.equal((await cutBy(x, a, b.id)).status, 200, 'la machine reconnue garde ses gestes');
});

test('confirmation d’effacement : la clé de la machine suffit, même en attente d’approbation', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(); await cutBy(x, a, v.id);
  const n = await x.ask(); assert.equal((await x.on(a.h, 'POST', '/wipe', { dev: n.id })).status, 200);
  assert.equal((await x.on(x.H(n.id), 'POST', '/wipe/done')).status, 403, 'sans clé'); assert.equal((await x.on(x.H(n.id, v.key), 'POST', '/wipe/done')).status, 403, 'clé d’une autre');
  assert.equal((await x.on(n.h, 'POST', '/wipe/done')).status, 200);
});

test('demande en attente : retirée de la liste seulement par une machine reconnue, jamais au code seul', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(); await cutBy(x, a, v.id);
  const n = await x.ask(undefined, 'Portable neuf'); assert.equal(n.state, 'pending');
  assert.equal((await x.page('/forget', { dev: n.id })).status, 403);
  assert.equal((await x.ask(n.id, 'Portable neuf')).status, 409, 'identifiant toujours pris');
  assert.equal((await x.on(a.h, 'POST', '/account/device-approve', { dev: n.id })).status, 200);
  assert.equal((await x.on(n.h)).status, 200, 'la vraie machine entre');
  const m = await x.ask(undefined, 'Erreur'); assert.equal((await x.on(a.h, 'POST', '/account/forget', { dev: m.id })).status, 200, 'refus par une machine reconnue');
});

test('couper (et effacer, sans clé dans le compte) reste possible au code seul quand les autres gestes sont épuisés, avec leur propre limite', async () => {
  const x = account(), v = await x.machine(); await x.machine();
  for (let i = 0; i < 61; i++) await x.page('/device-name', { dev: v.id, name: 'n' + i });
  assert.equal((await x.page('/device-name', { dev: v.id, name: 'encore' })).status, 429);
  assert.equal((await x.page('/device', { dev: v.id, blocked: true })).status, 200);
  assert.equal((await x.page('/wipe', { dev: v.id })).status, 403, 'effacer : depuis une machine reconnue');
  let last; for (let i = 0; i < 61; i++) last = await x.page('/device', { dev: v.id, blocked: true });
  assert.equal(last.status, 429, 'borné aussi');
  const y = account(), o = await y.old(); for (let i = 0; i < 61; i++) await y.page('/device-name', { dev: o.id, name: 'n' + i });
  assert.equal((await y.page('/wipe', { dev: o.id })).status, 200, 'compte sans clé');
});
