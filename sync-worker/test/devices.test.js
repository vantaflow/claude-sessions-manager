// Règles de la clé de machine (src/devices.js, src/security.js) sur une base en mémoire : demandes en attente, après un
// effacement, changement de code, comptes sans aucune clé, bornes. Le parcours complet est dans security.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { memoryDb } from './helpers-db.mjs';
import { gate, accountRoutes, wipeRoutes, requestWipe, sha256 } from '../src/security.js';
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

// ---------------------------------------------------------------- effacement complet : ordre signé, compte rendu (3.130)
const { default: worker } = await import('./worker-node.mjs');
const order = () => ({ at: Date.now(), sig: hex(32) });
const rows = (x, q) => x.env.DB.raw.prepare(q).all().map(r => ({ ...r }));
const report = (x, body, ip = hex(4)) => worker.fetch(new Request('https://s/wipe/report', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), x.env, { waitUntil() { } }).then(async r => ({ status: r.status, body: await r.json() }));

test('ordre signé : transmis à la machine visée, jamais montré ailleurs ; celui de l’administrateur n’en a pas', async () => {
  const x = account(), a = await x.machine(), b = await x.machine(), c = await x.machine(), o = order();
  await x.on(a.h, 'POST', '/wipe', { dev: b.id, order: o });
  const r = await x.on(b.h); assert.equal(r.status, 410); assert.deepEqual(r.body.order, o);
  const list = await x.on(a.h, 'GET', '/wipe'); assert.equal(list.body.wipes[0].full, 1); assert.ok(!JSON.stringify([list.body, (await x.page('')).body]).includes(o.sig), 'signature jamais montrée');
  await requestWipe(x.env, x.space, c.id, 'admin'); assert.equal((await x.on(c.h)).body.order, undefined);
  for (const bad of [{ at: 1, sig: 'x' }, { at: 'x', sig: hex(32) }, 'texte', null]) { const y = account(), m = await y.machine(), n = await y.machine(); assert.equal((await y.on(m.h, 'POST', '/wipe', { dev: n.id, order: bad })).status, 200); assert.equal((await y.on(n.h)).body.order, undefined); }
});

test('ordre signé et ordre de l’administrateur ensemble : l’un n’efface pas l’autre ; annuler retire la signature', async () => {
  const x = account(), a = await x.machine(), b = await x.machine(), o = order();
  await x.on(a.h, 'POST', '/wipe', { dev: b.id, order: o }); await requestWipe(x.env, x.space, b.id, 'admin');
  assert.deepEqual((await x.on(b.h)).body.order, o);
  assert.equal((await x.on(a.h, 'DELETE', '/wipe/' + b.id)).status, 403, 'ordre de l’administrateur gardé');
  assert.equal((await x.on(b.h)).status, 410); assert.equal((await x.on(b.h)).body.order, undefined, 'reste celui de l’administrateur : données de Kalyxo');
});

test('compte rendu : preuve à usage unique, sans clé d’accès, codes connus seulement ; journal du compte', async () => {
  const x = account(), a = await x.machine(hex(6), 'Bureau'), b = await x.machine(hex(6), 'Portable'), proof = hex(32);
  await x.on(a.h, 'POST', '/wipe', { dev: b.id, order: order() });
  assert.deepEqual((await x.on(b.h, 'POST', '/wipe/done', { proof: await sha256(proof), scope: 'all' })).body, { ok: true, report: true });
  assert.equal((await x.on(a.h, 'GET', '/wipe')).body.wipes[0].state, 'started'); { const r = await x.on(b.h); assert.equal(r.status, 410, 'interrompue : son ordre tient toujours'); assert.ok(r.body.order); }
  assert.equal((await report(x, { proof: hex(32), state: 'done' })).status, 404); assert.equal((await report(x, { proof, state: 'autre' })).status, 400);
  assert.equal((await report(x, { proof, state: 'uninstalling', failed: ['share', 'share', '/Users/quelqu-un/secret', 'uninstall-admin'] })).status, 200);
  assert.equal((await report(x, { proof, state: 'done' })).status, 404, 'une seule fois');
  assert.equal((await x.on(b.h)).status, 403, 'compte rendu reçu : accès perdu'); const w = (await x.on(a.h, 'GET', '/wipe')).body.wipes[0]; assert.equal(w.state, 'uninstalling'); assert.equal(w.scope, 'all'); assert.equal(w.failed, 'share uninstall-admin'); assert.ok(w.reported);
  const log = rows(x, 'SELECT action, detail FROM csm_audit'); assert.ok(log.some(l => l.action === 'effacement complet demandé' && /Portable · depuis « Bureau »/.test(l.detail))); assert.ok(!JSON.stringify(log).includes('quelqu-un'));
  await x.on(a.h, 'POST', '/account/forget', { dev: b.id }); assert.equal(rows(x, 'SELECT * FROM csm_wipe_orders').length, 0);
});

test('compte rendu : app 3.128 (sans preuve) comme avant ; débit borné par adresse', async () => {
  const x = account(), a = await x.machine(), b = await x.machine();
  await x.on(a.h, 'POST', '/wipe', { dev: b.id });
  assert.deepEqual((await x.on(b.h, 'POST', '/wipe/done', {})).body, { ok: true }); { const w = (await x.on(a.h, 'GET', '/wipe')).body.wipes[0]; assert.equal(w.state, ''); assert.equal(w.scope, '', 'portée jamais annoncée : les pages le signalent'); }
  const got = []; for (let i = 0; i < 32; i++) got.push((await report(x, { proof: hex(32), state: 'done' }, 'meme')).status);
  assert.equal(got[29], 404); assert.equal(got[30], 429);
});

test('page Mon compte : jamais d’ordre complet, même signé ; ordre illisible : 503, jamais un ordre réduit', async () => {
  const y = account(), o = await y.old(); assert.equal((await y.page('/wipe', { dev: o.id, order: order() })).status, 200); assert.equal((await y.on(o.h)).body.order, undefined); assert.equal(rows(y, 'SELECT * FROM csm_wipe_orders').length, 0);
  const x = account(), a = await x.machine(), b = await x.machine(); await x.on(a.h, 'POST', '/wipe', { dev: b.id, order: order() }); x.env.DB.raw.exec('ALTER TABLE csm_wipe_orders RENAME TO z');
  const r = await x.on(b.h); assert.equal(r.status, 503); assert.equal(r.body.wipe, undefined); x.env.DB.raw.exec('ALTER TABLE z RENAME TO csm_wipe_orders'); assert.ok((await x.on(b.h)).body.order);
});

test('compte rendu avec les accès : fait aussi la réception ; pas sans ordre, ni avec la clé d’une autre machine', async () => {
  const x = account(), a = await x.machine(), b = await x.machine(), key = hex(32); x.env.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${await sha256(key)}', 1, '')`); x.env.DB.raw.exec(`UPDATE csm_device_keys SET space = '${await sha256(key)}'; UPDATE csm_devices SET space = '${await sha256(key)}'`);
  const send = (h, body, p = '/wipe/report', method = 'POST') => worker.fetch(new Request('https://s' + p, { method, headers: { authorization: 'Bearer ' + key, 'cf-connecting-ip': hex(4), ...h }, body: method === 'GET' ? undefined : JSON.stringify(body) }), x.env, { waitUntil() { } }).then(async r => ({ status: r.status, body: await r.json() }));
  const proof = hex(32); assert.equal((await send(b.h, { proof, state: 'done', scope: 'all' })).status, 404, 'aucun ordre');
  await requestWipe(x.env, await sha256(key), b.id, 'machine', order()); assert.equal((await send({ ...b.h, 'x-csm-dev-key': a.key }, { proof, state: 'done' })).status, 404); assert.equal((await send(b.h, { proof, state: 'partial', scope: 'all', failed: ['share-cloud'] })).status, 200);
  const w = rows(x, 'SELECT w.done, o.state, o.scope, o.failed, o.proof FROM csm_wipes w JOIN csm_wipe_orders o ON o.dev = w.dev')[0]; assert.ok(w.done); assert.deepEqual([w.state, w.scope, w.failed, w.proof], ['partial', 'all', 'share-cloud', null]); assert.equal((await send(b.h, { proof, state: 'done' })).status, 404, 'une fois');
});

test('code changé pendant un effacement interrompu : la machine reçoit encore son ordre, jusqu’au compte rendu', async () => {
  const x = account(), a = await x.machine(), b = await x.machine(), key = hex(32), h = await sha256(key), proof = hex(32), o = order(); await x.on(a.h, 'POST', '/wipe', { dev: b.id, order: o });
  await x.on(b.h, 'POST', '/wipe/done', { proof: await sha256(proof), scope: 'all' }); const cols = rows(x, 'PRAGMA table_info(csm_revoked)').map(c => c.name); x.env.DB.raw.prepare(`INSERT INTO csm_revoked (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => (c === 'h' ? h : c === 'space' ? x.space : 1)));
  const ask = () => worker.fetch(new Request('https://s/sessions', { headers: { authorization: 'Bearer ' + key, 'cf-connecting-ip': hex(4), ...b.h } }), x.env, { waitUntil() { } }).then(async r => ({ status: r.status, body: await r.json() }));
  const r = await ask(); assert.equal(r.status, 410); assert.deepEqual(r.body.order, o); assert.equal((await report(x, { proof, state: 'done', scope: 'all' })).status, 200); assert.equal((await ask()).status, 401, 'terminé : plus d’accès');
});

// ---------------------------------------------------------------- code de secours
const rescueOf = async () => { const auth = hex(32); return { auth, h: await sha256(auth) }; };
test('code de secours : posé par une machine reconnue seulement ; débloque l’effacement depuis Mon compte, jamais sans lui', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(), k = await rescueOf(), order = { at: 5, sig: hex(32) };
  assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth })).status, 403, 'aucun code posé');
  assert.equal((await x.call('POST', '/wipe/rescue', {}, { h: k.h })).status, 403, 'code de synchro seul'); assert.equal((await x.on(a.h, 'POST', '/wipe/rescue', { h: 'court' })).status, 400);
  assert.equal((await x.on(a.h, 'POST', '/wipe/rescue', { h: k.h })).status, 200); assert.ok((await x.on(a.h, 'GET', '/wipe')).body.rescue > 0); const acc = (await x.page('')).body; assert.ok(acc.rescue > 0); assert.ok(!JSON.stringify(acc).includes(k.h));
  assert.equal((await x.page('/wipe', { dev: v.id })).status, 403); assert.equal((await x.page('/wipe', { dev: v.id, rescue: hex(32) })).status, 403); assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.h })).status, 403, 'l’empreinte ne suffit pas');
  assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth, order })).status, 200); const w = await x.on(v.h); assert.equal(w.status, 410); assert.deepEqual(w.body.order, order);
  assert.ok(x.actions().includes('effacement complet demandé avec le code de secours'));
});
test('code de secours : ordre signé refusé sans lui ; essais bornés ; retiré ou remplacé, l’ancien vaut encore 14 jours', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(), k = await rescueOf(), n = await rescueOf(); await x.on(a.h, 'POST', '/wipe/rescue', { h: k.h }); await x.on(a.h, 'POST', '/wipe/rescue', { h: n.h });
  // remplacé puis retiré en douce : le premier code reste bon 14 jours, et c'est dit
  const m = await rescueOf(); await x.on(a.h, 'POST', '/wipe/rescue', { h: m.h }); await x.on(a.h, 'POST', '/wipe/rescue', { h: null }); const st = (await x.on(a.h, 'GET', '/wipe')).body; assert.equal(st.rescue, 0); assert.ok(st.rescueOld > Date.now() + 13 * 864e5); assert.ok((await x.page('')).body.rescueOld > 0);
  for (const c of [k, n, m]) assert.equal((await x.page('/wipe-card', { dev: v.id, rescue: c.auth })).status, 200, 'chacun garde ses 14 jours');
  // changements en rafale : refusés plutôt que d'évincer un code
  const more = []; for (let i = 0; i < 6; i++) { const c = await rescueOf(); const r = await x.on(a.h, 'POST', '/wipe/rescue', { h: c.h }); if (r.status === 200) more.push(c); else assert.equal(r.status, 409); } assert.ok(more.length < 6); for (const c of [k, n, m, ...more]) assert.equal((await x.page('/wipe-card', { dev: v.id, rescue: c.auth })).status, 200);
  x.env.DB.raw.exec("UPDATE csm_rescue_old SET until = 1; UPDATE csm_rescue SET h = ''"); assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth })).status, 403, 'après 14 jours'); assert.equal((await x.page('/wipe', { dev: v.id, rescue: '' })).status, 403, 'code retiré : rien n’ouvre');
  const y = account(), b = await y.machine(), z = await y.machine(); await y.on(b.h, 'POST', '/wipe/rescue', { h: n.h }); let last; for (let i = 0; i < 12; i++) last = await y.page('/wipe', { dev: z.id, rescue: hex(32) }); assert.equal(last.status, 429);
  assert.equal((await y.on(z.h)).status, 200, 'rien d’effacé');
  assert.equal((await y.page('/wipe', { dev: z.id, rescue: n.auth })).status, 200, 'bon code : jamais bloqué par les essais d’un autre');
  // compte sans clé : effacement permis comme avant, mais jamais complet sans le code
  const o = account(); await o.old(); const q = await o.old(); assert.equal((await o.page('/wipe', { dev: q.id, order: { at: 5, sig: hex(32) } })).status, 200); assert.equal((await o.on(q.h)).body.order, undefined);
});
test('code de secours : fiche chiffrée de la machine donnée avec le bon code seulement', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(), k = await rescueOf(); await x.on(a.h, 'POST', '/wipe/rescue', { h: k.h });
  x.env.DB.raw.prepare("INSERT INTO csm_sessions (space, uid, data, updatedAt, deleted, origin, rev) VALUES (?, ?, ?, 7, 0, 'm', 1)").run(x.space, 'csmcfg-machine-' + v.id, '{"e":"chiffre"}');
  assert.equal((await x.page('/wipe-card', { dev: v.id, rescue: hex(32) })).status, 403); const r = await x.page('/wipe-card', { dev: v.id, rescue: k.auth }); assert.equal(r.status, 200); assert.deepEqual(r.body.card, { uid: 'csmcfg-machine-' + v.id, data: { e: 'chiffre' }, updatedAt: 7 });
  assert.equal((await x.page('/wipe-card', { dev: a.id, rescue: k.auth })).body.card, null);
});
test('code de secours, dernière machine volée : le code de synchro seul n’annule, n’oublie ni ne réduit l’ordre ; le code de secours annule', async () => {
  for (const other of [false, true]) {
    const x = account(), v = await x.machine(), k = await rescueOf(), order = { at: 5, sig: hex(32) }; await x.on(v.h, 'POST', '/wipe/rescue', { h: k.h });
    assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth, order: { at: 'x' } })).status, 400, 'ordre mal formé'); assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth, order })).status, 200);
    const still = async why => { const r = await x.on(v.h); assert.equal(r.status, 410, why); assert.deepEqual(r.body.order, order, why); };
    assert.equal((await x.page('/wipe', { dev: v.id, cancel: true })).status, 403); assert.equal((await x.page('/forget', { dev: v.id })).status, 403); assert.equal((await x.page('/wipe', { dev: v.id, cancel: true, rescue: hex(32) })).status, 403); await still('code de synchro seul');
    if (other) { // voleur inscrit comme nouvelle machine, puis reconnue : ni annulation, ni fausse signature, ni oubli
      x.env.DB.raw.exec("UPDATE csm_device_keys SET state = 'ok'"); const t2 = await x.ask(); x.env.DB.raw.prepare("UPDATE csm_device_keys SET state = 'ok', used = 1 WHERE dev = ?").run(t2.id); assert.equal((await x.on(t2.h)).status, 200);
      assert.equal((await x.on(t2.h, 'DELETE', '/wipe/' + v.id)).status, 403); await x.on(t2.h, 'POST', '/wipe', { dev: v.id, order: { at: 6, sig: hex(32) } }); assert.equal((await x.on(t2.h, 'POST', '/account/forget', { dev: v.id })).status, 403); await still('machine inscrite par le voleur');
    }
    assert.equal((await x.page('/wipe', { dev: v.id, cancel: true, rescue: k.auth })).status, 200); assert.equal((await x.on(v.h)).status, 200, 'retrouvée : annulé');
  }
});
test('code de secours : compteurs épuisés au code de synchro seul, le titulaire passe quand même ; ordre de l’administrateur non réduit', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(), k = await rescueOf(), order = { at: 5, sig: hex(32) }; await x.on(a.h, 'POST', '/wipe/rescue', { h: k.h });
  for (let i = 0; i < 62; i++) { await x.page('/wipe', { dev: v.id }); await x.page('/device-name', { dev: v.id, name: 'n' + i }); await x.page('/wipe-card', { dev: v.id }); }
  assert.equal((await x.page('/wipe', { dev: v.id })).status, 429); assert.equal((await x.page('/wipe-card', { dev: v.id, rescue: k.auth })).status, 200); assert.equal((await x.page('/wipe', { dev: hex(6), rescue: k.auth })).status, 404, 'machine inconnue');
  await requestWipe(x.env, x.space, v.id, 'admin'); assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth, order })).status, 200); await x.page('/wipe', { dev: v.id, cancel: true }); assert.deepEqual((await x.on(v.h)).body.order, order);
});
test('code de secours : dernière machine effacée, le nouvel ordinateur entre avec lui ; jamais au code de synchro seul', async () => {
  for (const reported of [false, true]) {
    const x = account(), v = await x.machine(), k = await rescueOf(); await x.on(v.h, 'POST', '/wipe/rescue', { h: k.h }); assert.equal((await x.page('/wipe', { dev: v.id, rescue: k.auth })).status, 200);
    if (reported) assert.equal((await x.on(v.h, 'POST', '/wipe/done')).status, 200);
    const n = await x.ask(); assert.equal(n.state, 'pending'); const no = await x.page('/device-approve', { dev: n.id }); assert.equal(no.status, 403); assert.equal(no.body.rescue, true, 'la page demande le code');
    assert.equal((await x.page('/device-approve', { dev: n.id, rescue: hex(32) })).status, 403); assert.equal((await x.page('/device-approve', { dev: n.id, rescue: k.auth })).status, 200); assert.equal((await x.on(n.h)).status, 200);
    if (reported) { assert.equal((await x.page('/forget', { dev: v.id })).status, 403); assert.equal((await x.page('/forget', { dev: v.id, rescue: k.auth })).status, 200); }
  }
});
test('code de secours : effacement commencé puis interrompu, l’ordre tient toujours', async () => {
  const x = account(), a = await x.machine(), v = await x.machine(), k = await rescueOf(), order = { at: 5, sig: hex(32) }; await x.on(a.h, 'POST', '/wipe/rescue', { h: k.h }); await x.page('/wipe', { dev: v.id, rescue: k.auth, order });
  assert.equal((await x.on(v.h, 'POST', '/wipe/done', { proof: hex(32), scope: 'all' })).status, 200); assert.equal((await x.on(a.h, 'POST', '/account/forget', { dev: v.id })).status, 403); await x.on(a.h, 'POST', '/wipe', { dev: v.id });
  assert.equal((await x.on(a.h, 'DELETE', '/wipe/' + v.id)).status, 403); assert.deepEqual((await x.on(v.h)).body.order, order);
});
test('code de secours : un compte jetable n’impose pas le sien à un autre compte', async () => {
  const E = { DB: memoryDb(), STORE: 's3', S3_ENDPOINT: 'https://s3.test', S3_BUCKET: 'b', S3_REGION: 'r', S3_KEY_ID: 'x', S3_SECRET: 'y' }, tasks = [], was = globalThis.fetch; globalThis.fetch = async () => new Response('<ListBucketResult></ListBucketResult>', { status: 200 });
  const go = async (m, p, key, h = {}, b) => { const r = await worker.fetch(new Request('https://s.test' + p, { method: m, headers: { authorization: 'Bearer ' + key, 'cf-connecting-ip': hex(4), ...h }, body: b && JSON.stringify(b) }), E, { waitUntil: q => tasks.push(q) }); await Promise.all(tasks.splice(0)); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  try {
    const mk = async () => { const key = hex(32), space = await sha256(key), dev = hex(6); E.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${space}', 1, '')`); const h = { 'x-csm-dev': dev, 'x-csm-machine': 'm' }, r = await go('POST', '/device', key, h); h['x-csm-dev-key'] = r.body.token; assert.equal((await go('GET', '/wipe', key, h)).status, 200); return { key, space, dev, h }; };
    const cible = await mk(), jetable = await mk(), k = await rescueOf(), rows = () => E.DB.raw.prepare('SELECT space FROM csm_rescue').all().map(r => r.space);
    assert.equal((await go('POST', '/wipe/rescue', jetable.key, jetable.h, { h: k.h })).status, 200); assert.deepEqual(rows(), [jetable.space]);
    // même si le lien entre les deux est déjà noté (deux demandes qui se croisent) : la cible est en service
    E.DB.raw.exec(`INSERT INTO csm_accounts (space, prev, trusted, at, hold) VALUES ('${cible.space}', '${jetable.space}', 1, 1, ${Date.now() + 9e6})`);
    await go('DELETE', '/space', jetable.key, jetable.h, { why: 'changement', next: cible.space }); assert.deepEqual(rows(), [], 'rien chez la cible, rien de laissé');
    // migration oubliée : créer et supprimer un compte marchent toujours
    E.DB.raw.exec('DROP TABLE csm_rescue; DROP TABLE csm_rescue_old'); const seul = await mk(); assert.equal((await go('POST', '/spaces', seul.key, seul.h, { auth: hex(32) })).status, 200); assert.equal((await go('DELETE', '/space', seul.key, seul.h, { why: 'effacement' })).status, 200);
  } finally { globalThis.fetch = was; }
});
test('code de secours : le voleur pose le sien, avant ou après l’ordre → ni annulation, ni oubli, ni réduction ; le plus ancien l’emporte', async () => {
  for (const early of [false, true]) {
    const x = account(), a = await x.machine(), v = await x.machine(), voleur = await x.machine(), A = await rescueOf(), X = await rescueOf(), order = { at: 5, sig: hex(32) }, faux = { at: 6, sig: hex(32) };
    await x.on(a.h, 'POST', '/wipe/rescue', { h: A.h }); await new Promise(r => setTimeout(r, 3)); if (early) { await x.on(voleur.h, 'POST', '/wipe/rescue', { h: X.h }); assert.equal((await x.page('/wipe', { dev: v.id, rescue: X.auth, order: faux })).status, 200, 'ordre bidon donné le premier'); }
    assert.equal((await x.page('/wipe', { dev: v.id, rescue: A.auth, order })).status, 200, 'le titulaire passe'); if (!early) await x.on(voleur.h, 'POST', '/wipe/rescue', { h: X.h });
    assert.equal((await x.page('/wipe', { dev: v.id, cancel: true, rescue: X.auth })).status, 403); assert.equal((await x.page('/forget', { dev: v.id, rescue: X.auth })).status, 403); assert.equal((await x.page('/wipe', { dev: v.id, rescue: X.auth, order: faux })).status, 409);
    assert.deepEqual((await x.on(v.h)).body.order, order, 'ordre intact'); x.env.DB.raw.exec('UPDATE csm_rescue_old SET until = 1');
    assert.equal((await x.page('/wipe', { dev: v.id, cancel: true, rescue: A.auth })).status, 200, 'le code qui a donné l’ordre l’annule, même expiré'); assert.equal((await x.page('/wipe', { dev: v.id, rescue: A.auth })).status, 403, 'mais n’en donne plus d’autre');
  }
});
