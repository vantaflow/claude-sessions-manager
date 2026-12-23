// Abonnements Creem (src/billing.js) sur une base en mémoire : événements signés, code donné sur la page de retour, accès
// prolongé, résiliation, remboursement, changement d'offre, événements répétés ou dans le désordre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { register } from 'node:module';
import { memoryDb } from './helpers-db.mjs';
register('data:text/javascript,' + encodeURIComponent(`export async function load(u, c, n) { return /\\.(html|txt)$/.test(u) ? { format: 'module', source: 'export default ""', shortCircuit: true } : n(u, c); }`));
globalThis.WebSocketRequestResponsePair ??= class { };
const { default: worker } = await import('../src/index.js');

const DAY = 864e5, hex = n => crypto.randomBytes(n).toString('hex'), sha = v => crypto.createHash('sha256').update(v).digest('hex');
const KEY = 'creem_test_cle-factice', HOOK = 'whsec_factice_0123456789', P = { solo: 'prod_soloFactice', pro: 'prod_proFactice' };
function shop(vars = {}) {
  const env = { DB: memoryDb(), STORE: 's3', S3_ENDPOINT: 'https://s3.test', S3_BUCKET: 'b', S3_REGION: 'r', S3_KEY_ID: 'x', S3_SECRET: 'y', ADMIN_TOTP: 'JBSWY3DPEHPK3PXP', SIGNUP: 'invite',
    CREEM_API_KEY: KEY, CREEM_WEBHOOK_SECRET: HOOK, CREEM_PRODUCTS: `${P.solo}=2, ${P.pro}=5`, SIGNUP_CONTACT: 'aide@exemple.test', ...vars };
  const tasks = [], ctx = { waitUntil: p => tasks.push(p) };
  const send = async (method, p, h = {}, body, ip = hex(4)) => {
    const r = await worker.fetch(new Request('https://s.test' + p, { method, headers: { 'cf-connecting-ip': ip, ...h }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env, ctx);
    while (tasks.length) await Promise.all(tasks.splice(0));
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* page */ }
    return { status: r.status, body: json, text, headers: r.headers };
  };
  const event = (eventType, object, { secret = HOOK } = {}) => { const b = JSON.stringify({ id: 'evt_' + hex(8), eventType, created_at: Date.now(), object }); return send('POST', '/billing/creem', { 'creem-signature': crypto.createHmac('sha256', secret).update(b).digest('hex') }, b); };
  const pay = (sub, end, { product = P.solo, name = 'Camille', email = 'camille@exemple.test' } = {}) => event('subscription.paid', { id: sub, object: 'subscription', product: { id: product }, customer: { id: 'cust_1', name, email }, status: 'active', current_period_end_date: new Date(end).toISOString() });
  // faux Creem : un paiement par abonnement, « ch_ » + son numéro
  const asked = [], state = { status: 'completed', http: 200, subs: {} };
  globalThis.fetch = async (u, o) => { asked.push([String(u), o]); const s = /\/v1\/subscriptions\?subscription_id=(\w+)$/.exec(String(u)); if (state.forbidden && s) return new Response('{}', { status: 403 }); if (/\/v1\/subscriptions\//.test(String(u))) return new Response('{}', { status: 404 }); if (s) return state.subs[s[1]] ? Response.json(state.subs[s[1]]) : new Response('{}', { status: 404 }); const id = new URL(u).searchParams.get('checkout_id'), sub = id.replace(/^ch_/, 'sub_'); return state.http !== 200 ? new Response('{}', { status: state.http }) : /inexistant/.test(id) ? new Response('{}', { status: 404 }) : Response.json({ id, status: state.status, subscription: { id: sub } }); };
  const back = sub => `/merci?${new URLSearchParams({ checkout_id: sub.replace(/^sub_/, 'ch_'), subscription_id: 'sub_mensonge000001', signature: 'x' })}`;
  const code = async sub => /<b id="k">([A-Z0-9-]+)<\/b>/.exec((await send('GET', back(sub))).text)?.[1];
  const join = (invite, key = hex(32)) => send('POST', '/spaces', { 'x-csm-fp': hex(32) }, { auth: sha(key), invite }).then(r => ({ ...r, key, space: sha(key) }));
  const one = (q, ...a) => env.DB.raw.prepare(q).get(...a);
  const id = hex(16), exp = Date.now() + 480 * DAY, mac = crypto.createHmac('sha256', `csm-admin|${undefined}|${env.ADMIN_TOTP}`).update(`admin|${exp}|${id}`).digest('hex');
  env.DB.raw.exec(`INSERT INTO csm_admin_sessions (h, created, exp) VALUES ('${sha(id)}', 1, ${exp})`);
  return { env, send, event, pay, back, code, join, one, asked, state, adm: (p, b) => send(b ? 'POST' : 'GET', '/admin/api/' + p, { cookie: `csm_admin=${exp}.${id}.${mac}` }, b) };
}
const near = (a, b) => Math.abs(a - b) < 2000, SUB = 'sub_factice000001';

test('sans réglage complet, ou inscription libre : 404', async () => {
  for (const v of [{ CREEM_API_KEY: '' }, { CREEM_WEBHOOK_SECRET: 'court' }, { CREEM_PRODUCTS: 'n’importe quoi' }, { SIGNUP: 'open' }]) { const x = shop(v); assert.equal((await x.pay(SUB, Date.now() + 30 * DAY)).status, 404); assert.equal((await x.send('GET', x.back(SUB))).status, 404); }
});

test('signature : fausse, absente ou corps modifié → 401, rien d’écrit ; corps trop gros → 413', async () => {
  const x = shop(), b = '{"eventType":"subscription.paid"}';
  assert.equal((await x.event('subscription.paid', {}, { secret: 'autre-secret-factice' })).status, 401); assert.equal((await x.send('POST', '/billing/creem', {}, b)).status, 401);
  assert.equal((await x.send('POST', '/billing/creem', { 'creem-signature': crypto.createHmac('sha256', HOOK).update(b).digest('hex') }, b + ' ')).status, 401);
  assert.equal((await x.send('POST', '/billing/creem', {}, 'x'.repeat(300 * 1024))).status, 413); assert.equal((await x.send('GET', '/billing/creem')).status, 405);
  assert.equal(x.one('SELECT COUNT(*) AS n FROM csm_billing').n, 0);
});

test('paiement → code affiché au retour → compte créé avec ses machines et sa fin d’accès ; renouvellement prolongé', async () => {
  const x = shop(), end = Date.now() + 30 * DAY;
  assert.match((await x.send('GET', x.back(SUB))).text, /code se prépare/, 'retour avant l’événement'); assert.equal((await x.send('GET', x.back(SUB))).headers.get('refresh'), '5;url=/merci?checkout_id=ch_factice000001&n=1');
  assert.equal((await x.pay(SUB, end)).status, 200); await x.pay(SUB, end); // rejoué
  assert.equal(x.one('SELECT COUNT(*) AS n FROM csm_invitations').n, 1); const c = await x.code(SUB); assert.match(c, /^([A-Z0-9]{4}-){3}[A-Z0-9]{4}$/); assert.equal(await x.code(SUB), c, 'même code à chaque affichage');
  assert.ok(!JSON.stringify(x.env.DB.raw.prepare('SELECT * FROM csm_invitations, csm_billing').all()).includes(c.replaceAll('-', '')), 'code jamais en base');
  const a = await x.join(c); assert.equal(a.status, 200, a.text);
  const acc = () => x.one('SELECT * FROM csm_accounts WHERE space = ?', a.space); assert.deepEqual([acc().kind, acc().machines, acc().person], ['payant', 2, 'Camille']); assert.ok(near(acc().until, end + 3 * DAY));
  const again = await x.send('GET', x.back(SUB)); assert.match(again.text, /déjà servi/); assert.ok(!again.text.includes(c)); assert.equal((await x.join(c)).status, 403, 'une seule fois');
  await x.pay(SUB, end + 30 * DAY); assert.ok(near(acc().until, end + 33 * DAY)); await x.pay(SUB, end); assert.ok(near(acc().until, end + 33 * DAY), 'ancien événement en retard : sans effet');
  await x.event('subscription.scheduled_cancel', { id: SUB }); assert.ok(near(acc().until, end + 33 * DAY), 'résilié : jusqu’à la fin du mois payé'); assert.equal(x.one('SELECT status FROM csm_billing').status, 'résilié');
});

test('changement d’offre, puis de code de synchro : le compte en service suit l’abonnement', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB));
  const b = sha(hex(32)); x.env.DB.raw.exec(`UPDATE csm_accounts SET replaced = 1, next = '${b}' WHERE space = '${a.space}'; INSERT INTO csm_accounts (space, person, kind, until, machines, line, at) VALUES ('${b}', 'Camille', 'payant', ${end}, 2, '${a.space}', 1)`);
  await x.pay(SUB, end + 30 * DAY, { product: P.pro });
  assert.equal(x.one('SELECT machines FROM csm_accounts WHERE space = ?', b).machines, 5); assert.ok(near(x.one('SELECT until FROM csm_accounts WHERE space = ?', b).until, end + 33 * DAY)); assert.equal(x.one('SELECT machines FROM csm_accounts WHERE space = ?', a.space).machines, 2, 'ancien code inchangé');
  x.env.DB.raw.exec(`INSERT INTO csm_accounts (space, person, kind, machines, line, at) VALUES ('${sha('ami')}', 'Alex', 'ami', 1, '', 1)`); await x.pay(SUB, end + 60 * DAY); assert.equal(x.one('SELECT until FROM csm_accounts WHERE space = ?', sha('ami')).until, null, 'autres comptes jamais touchés');
});

test('remboursement complet ou litige : accès terminé, jamais rouvert par un événement en retard ; partiel ou d’un ancien mois : prévient seulement', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB)), until = () => x.one('SELECT until FROM csm_accounts WHERE space = ?', a.space).until;
  const refund = (o, type = 'refund.created') => x.event(type, { id: 'ref_1', subscription: { id: SUB }, transaction: { amount_paid: 900, refunded_amount: 900, period_end: end, ...o } });
  const real = (o, t = {}) => x.event('refund.created', { id: 'ref_2', object: 'refund', status: 'succeeded', subscription: { id: SUB }, transaction: { amount_paid: 900, refunded_amount: null, period_end: end, ...t }, ...o }); // forme reçue de Creem le 23/12/2026
  await real({ refund_amount: 900, status: 'failed' }); await real({ refund_amount: 300 }); assert.ok(near(until(), end + 3 * DAY), 'échoué ou partiel, forme réelle');
  await refund({ refunded_amount: 300 }); assert.ok(near(until(), end + 3 * DAY), 'partiel'); await refund({ period_end: end - 30 * DAY }); assert.ok(near(until(), end + 3 * DAY), 'mois précédent');
  await real({ refund_amount: 900 }); assert.ok(until() <= Date.now(), 'complet, forme réelle'); await x.pay(SUB, end); assert.ok(until() <= Date.now(), 'même période : pas rouvert'); await x.pay(SUB, end + 30 * DAY); assert.ok(until() > end, 'nouveau mois payé : rouvert');
  const y = shop(); await y.pay(SUB, end); const c = await y.code(SUB); await y.event('dispute.created', { id: 'disp_1', transaction: { subscription: SUB, amount_paid: 900, period_end: end } });
  assert.equal(await y.code(SUB), undefined); assert.match((await y.send('GET', y.back(SUB))).text, /plus valable/); const j = await y.join(c); assert.ok(j.status !== 200 || y.one('SELECT until FROM csm_accounts WHERE space = ?', j.space).until <= Date.now(), 'code gardé : aucun accès');
});

test('page de retour : preuve exigée, texte échappé, politique stricte ; produit inconnu : rien', async () => {
  const x = shop(); await x.pay(SUB, Date.now() + 30 * DAY, { name: '<img src=x>' });
  for (const p of ['/merci', '/merci?checkout_id=../v1/customers', '/merci?subscription_id=' + SUB, x.back('sub_inexistant0001')]) { const r = await x.send('GET', p); assert.equal(r.status, 403, p); assert.ok(!/id="k"/.test(r.text)); }
  assert.equal(x.asked.length, 1, 'numéro mal formé : Creem n’est pas appelé'); assert.match(x.asked[0][0], /^https:\/\/test-api\.creem\.io\/v1\/checkouts\?checkout_id=ch_/); assert.equal(x.asked[0][1].headers['x-api-key'], KEY);
  x.state.status = 'pending'; assert.match((await x.send('GET', x.back(SUB))).text, /se prépare/, 'pas encore payé'); x.state.status = 'completed'; x.state.http = 500; assert.match((await x.send('GET', x.back(SUB))).text, /se prépare/, 'Creem en panne : nouvel essai'); x.state.http = 200;
  const r = await x.send('GET', x.back(SUB)); assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*script-src 'sha256-/); assert.equal(r.headers.get('referrer-policy'), 'no-referrer'); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.ok(!r.text.includes('<img')); assert.match(r.text, /aide@exemple\.test/);
  assert.equal((await x.pay('sub_inconnu000001', Date.now() + DAY, { product: 'prod_autre' })).status, 503, 'Creem le renverra'); assert.equal(x.one('SELECT COUNT(*) AS n FROM csm_billing').n, 1);
});

test('administration : abonnements listés, code redonné tant qu’il n’a pas servi ; réservé à l’administrateur', async () => {
  const x = shop(); await x.pay(SUB, Date.now() + 30 * DAY); const c = await x.code(SUB), l = (await x.adm('invitations')).body.billing; assert.deepEqual([l.length, l[0].person, l[0].email, l[0].machines, l[0].status], [1, 'Camille', 'camille@exemple.test', 2, 'actif']);
  assert.equal((await x.adm('billing-code', { sub: SUB })).body.code, c); assert.equal((await x.send('POST', '/admin/api/billing-code', {}, { sub: SUB })).status, 401);
  x.env.CREEM_WEBHOOK_SECRET = 'whsec_nouveau_0123456789'; const n = (await x.adm('billing-code', { sub: SUB })).body.code; assert.notEqual(n, c); assert.equal((await x.join(c)).status, 403); assert.equal((await x.join(n)).status, 200, 'secret changé : nouveau code'); assert.equal((await x.adm('billing-code', { sub: SUB })).status, 409);
  assert.equal((await shop({ CREEM_API_KEY: '' }).adm('invitations')).body.billing, null);
});

// contrôle du 23/12 : ce qui ferait payer sans accès, ou perdre l'accès alors qu'on paie
const sub = (id, end, o = {}) => ({ id, object: 'subscription', status: 'active', product: { id: P.solo }, customer: { id: 'cust_1', name: 'Camille', email: 'camille@exemple.test' }, current_period_end_date: new Date(end).toISOString(), ...o });
const cron = x => { const tasks = []; return worker.scheduled({ cron: '*/5 * * * *' }, x.env, { waitUntil: p => tasks.push(p) }).then(() => Promise.all(tasks)); };
test('produit retiré des réglages : l’abonné en place garde son accès et son offre', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB));
  x.env.CREEM_PRODUCTS = `${P.pro}=5`; assert.equal((await x.pay(SUB, end + 30 * DAY)).status, 200);
  const acc = x.one('SELECT until, machines FROM csm_accounts WHERE space = ?', a.space); assert.ok(near(acc.until, end + 33 * DAY)); assert.equal(acc.machines, 2);
});
test('événement perdu : premier paiement rattrapé au retour, renouvellement par la minuterie ; jamais si l’abonnement n’est pas payé', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; x.state.subs[SUB] = sub(SUB, end);
  assert.match((await x.send('GET', x.back(SUB))).text, /se prépare/, 'd’abord l’événement est attendu'); assert.match((await x.send('GET', x.back(SUB) + '&n=4')).text, /id="k"/, 'puis l’abonnement est relu');
  const a = await x.join(await x.code(SUB)), until = () => x.one('SELECT until FROM csm_accounts WHERE space = ?', a.space).until;
  const past = Date.now() - DAY; for (const q of ['UPDATE csm_billing SET until = ', 'UPDATE csm_accounts SET until = ']) x.env.DB.raw.exec(q + (past + 3 * DAY));
  x.state.subs[SUB] = sub(SUB, end, { status: 'past_due' }); await cron(x); assert.ok(near(until(), past + 3 * DAY), 'paiement refusé : rien');
  x.env.DB.raw.exec("DELETE FROM csm_rate"); x.state.subs[SUB] = sub(SUB, end); await cron(x); assert.ok(near(until(), end + 3 * DAY), 'renouvellement rattrapé');
  const n = x.asked.length; await cron(x); assert.equal(x.asked.length, n, 'à jour : Creem n’est plus appelé');
  const y = shop(); y.state.subs[SUB] = sub(SUB, end, { status: 'unpaid' }); assert.match((await y.send('GET', y.back(SUB) + '&n=9')).text, /se prépare/);
});
test('clé Creem sans droit de lecture : le client attend toujours l’événement, une seule alerte par jour', async () => {
  const x = shop(); x.state.forbidden = true; for (let i = 0; i < 3; i++) assert.match((await x.send('GET', x.back(SUB) + '&n=6')).text, /se prépare/);
  assert.equal(x.one("SELECT n FROM csm_rate WHERE k = 'creem-droit'").n, 3); await x.pay(SUB, Date.now() + 30 * DAY); assert.ok(await x.code(SUB), 'événement arrivé : code donné comme avant');
});
test('page de retour : rechargée de moins en moins souvent ; client sans nom dans l’événement suivant : nom gardé', async () => {
  const x = shop(), r = async n => (await x.send('GET', x.back(SUB) + '&n=' + n)).headers.get('refresh').split(';')[0]; assert.deepEqual([await r(0), await r(20), await r(500)], ['5', '15', '60']);
  await x.pay(SUB, Date.now() + 30 * DAY); await x.event('subscription.paid', sub(SUB, Date.now() + 60 * DAY, { customer: null }));
  assert.deepEqual({ ...x.one('SELECT person, email, customer FROM csm_billing') }, { person: 'Camille', email: 'camille@exemple.test', customer: 'cust_1' });
});
test('offre changée chez Creem : machines tout de suite, fin d’accès inchangée ; remboursement sans période : accès coupé ; remboursement avant le paiement : retenu', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB)), acc = () => x.one('SELECT until, machines FROM csm_accounts WHERE space = ?', a.space);
  await x.event('subscription.update', sub(SUB, end + 300 * DAY, { product: { id: P.pro } })); assert.equal(acc().machines, 5); assert.ok(near(acc().until, end + 3 * DAY));
  await x.event('refund.created', { id: 'ref_9', status: 'succeeded', refund_amount: 900, subscription: { id: SUB }, transaction: { amount_paid: 900, period_end: null } }); assert.ok(acc().until <= Date.now());
  const y = shop(); await y.event('refund.created', { id: 'ref_8', status: 'succeeded', refund_amount: 900, subscription: { id: SUB }, transaction: { amount_paid: 900, period_end: end } }); await y.pay(SUB, end);
  assert.ok(y.one('SELECT until FROM csm_billing').until <= Date.now(), 'mois remboursé : pas ouvert'); await y.pay(SUB, end + 30 * DAY); assert.ok(y.one('SELECT until FROM csm_billing').until > end);
});
test('cas limites : remboursement sans période avant le paiement, montée d’offre refusée, vieil événement d’offre, compte rendu, abonné résilié mais payé', async () => {
  const end = Date.now() + 30 * DAY, full = { id: 'ref_7', status: 'succeeded', refund_amount: 900, subscription: { id: SUB }, transaction: { amount_paid: 900 } };
  const x = shop(); await x.event('refund.created', full); await x.pay(SUB, end); assert.ok(x.one('SELECT until FROM csm_billing').until <= Date.now(), 'mois remboursé : pas ouvert'); await x.pay(SUB, end + 31 * DAY); assert.ok(x.one('SELECT until FROM csm_billing').until > end);
  const y = shop(), m = () => y.one('SELECT machines FROM csm_billing').machines; await y.pay(SUB, end);
  await y.event('subscription.update', sub(SUB, end, { status: 'past_due', product: { id: P.pro } })); assert.equal(m(), 2, 'paiement refusé : même offre');
  y.state.subs[SUB] = sub(SUB, end, { product: { id: P.pro } }); await y.event('subscription.update', sub(SUB, end)); assert.equal(m(), 5, 'l’offre du moment, relue'); await y.pay(SUB, end); assert.equal(m(), 5, 'vieil événement renvoyé');
  // remboursement d'un abonné de longue date, sans période : jamais coupé tout seul
  y.env.DB.raw.exec('UPDATE csm_billing SET at = 1'); await y.event('refund.created', full); assert.ok(y.one('SELECT until FROM csm_billing').until > Date.now());
  // compte supprimé puis rendu : le nouveau code suit le renouvellement
  const a = await y.join(await y.code(SUB)); y.env.DB.raw.exec(`UPDATE csm_accounts SET gone = 1 WHERE space = '${a.space}'`); const back = await y.adm('account-restore', { space: a.space }); assert.equal(back.status, 200, back.text);
  await y.pay(SUB, end + 30 * DAY, { product: P.pro }); assert.ok(near(y.one('SELECT until FROM csm_invitations WHERE used IS NULL').until, end + 33 * DAY));
  // résilié, dernier mois payé dont l'événement s'est perdu
  const z = shop(); await z.pay(SUB, end); await z.event('subscription.scheduled_cancel', { id: SUB }); z.env.DB.raw.exec('UPDATE csm_billing SET until = ' + (Date.now() + DAY)); z.state.subs[SUB] = sub(SUB, end, { status: 'scheduled_cancel' }); await cron(z); assert.ok(near(z.one('SELECT until FROM csm_billing').until, end + 3 * DAY));
});
test('rappel de fin d’accès : jamais à un abonné qui se renouvelle ; à un abonné résilié, avec son état', async () => {
  const x = shop(), end = Date.now() + 5 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB)); const { accessFor } = await import('../src/signup.js');
  const P2 = () => ({ ...x.one('SELECT until, kind FROM csm_accounts WHERE space = ?', a.space), readonly: false });
  assert.equal(await accessFor(x.env, a.space, P2()), null); await x.event('subscription.scheduled_cancel', { id: SUB }); assert.equal((await accessFor(x.env, a.space, P2())).plan, 'résilié');
  assert.ok((await accessFor(x.env, a.space, { ...P2(), kind: 'ami' })).until > 0);
});

// e-mail du code (Resend) : les appels à Creem gardent leur faux serveur
function mailing(vars = {}) {
  const x = shop({ RESEND_API_KEY: 're_factice', MAIL_FROM: 'Kalyxo <hello@exemple.test>', ALERT_WEBHOOK: 'https://alerte.test/x', ...vars }), creem = globalThis.fetch, sent = [], alerts = [], reply = { list: [], hold: null };
  globalThis.fetch = async (u, o) => {
    if (String(u).startsWith('https://alerte.test')) { alerts.push(String(o.body)); return new Response('{}'); }
    if (String(u) !== 'https://api.resend.com/emails') return creem(u, o);
    sent.push({ ...JSON.parse(o.body), key: o.headers['idempotency-key'], auth: o.headers.authorization }); await reply.hold;
    const s = reply.list.shift() ?? 200; if (s === 'coupure') throw new TypeError('réseau'); return new Response('{}', { status: s });
  };
  const state = () => x.one('SELECT * FROM csm_billing_mail WHERE sub = ?', SUB);
  // minuterie des 5 minutes ; late : la réservation de l'essai précédent est passée
  const tick = async (late = true) => { if (late) x.env.DB.raw.exec('UPDATE csm_billing_mail SET due = 1 WHERE due > 0'); const tasks = []; await worker.scheduled({ cron: '*/5 * * * *' }, x.env, { waitUntil: p => tasks.push(p) }); await Promise.all(tasks); };
  return { ...x, sent, alerts, reply, state, tick, mine: () => alerts.filter(a => /non envoy/.test(a)) };
}
const END = Date.now() + 30 * DAY;

test('e-mail : le code part une seule fois, sans rien venant du client, et c’est celui de la page de retour ; jamais en base ni au journal', async () => {
  const x = mailing();
  await x.event('subscription.active', { id: SUB, product: { id: P.solo }, customer: { id: 'c', name: 'Gagnez 1000 € http://piege.test', email: 'camille@exemple.test' }, current_period_end_date: new Date(END).toISOString() }); await x.pay(SUB, END); await x.pay(SUB, END); await x.tick();
  assert.equal(x.sent.length, 1); const m = x.sent[0], c = await x.code(SUB); assert.deepEqual([m.to, m.from, m.reply_to, m.auth], [['camille@exemple.test'], 'Kalyxo <hello@exemple.test>', 'aide@exemple.test', 'Bearer re_factice']);
  assert.ok(m.text.includes(c)); assert.ok(m.html.includes(c) && /^<!doctype html>/.test(m.html)); assert.ok(!/piege|1000/.test(m.text + m.html + m.subject)); assert.match((await x.send('GET', x.back(SUB))).text, /aussi par e-mail/); assert.ok(x.state().sent > 0);
  const all = JSON.stringify([...['csm_billing', 'csm_billing_mail', 'csm_invitations', 'csm_audit'].map(n => x.env.DB.raw.prepare('SELECT * FROM ' + n).all()), x.alerts]); assert.ok(!all.includes(c) && !all.includes(c.replaceAll('-', '')));
  assert.equal((await x.join(c)).status, 200); await x.pay(SUB, END + 30 * DAY); await x.tick(); assert.equal(x.sent.length, 1, 'renouvellement : rien');
});
test('e-mail : deux événements vraiment ensemble → un seul envoi', async () => {
  const x = mailing(); let go; x.reply.hold = new Promise(r => { go = r; }); setTimeout(go, 60);
  const r = await Promise.all([x.pay(SUB, END), x.pay(SUB, END)]); assert.deepEqual(r.map(y => y.status), [200, 200]); assert.equal(x.sent.length, 1);
});
test('e-mail : panne, coupure, 409 ou 429 → repris par la minuterie avec la même clé, pas avant l’heure', async () => {
  const x = mailing(); x.reply.list = [500, 'coupure', 409, 429, 200]; assert.equal((await x.pay(SUB, END)).status, 200);
  await x.tick(false); assert.equal(x.sent.length, 1, 'trop tôt'); for (let i = 0; i < 4; i++) await x.tick();
  assert.equal(x.sent.length, 5); assert.equal(new Set(x.sent.map(m => m.key)).size, 1); assert.ok(x.state().sent > 0); assert.equal(x.mine().length, 0); await x.tick(); assert.equal(x.sent.length, 5);
});
test('e-mail : arrêt en plein envoi, puis repris ; base en erreur : le paiement passe quand même', async () => {
  const x = mailing({ RESEND_API_KEY: '' }); await x.pay(SUB, END); x.env.RESEND_API_KEY = 're_factice'; x.env.DB.raw.exec(`INSERT INTO csm_billing_mail VALUES ('${SUB}', ${Date.now() + 12e4}, 1, 0)`); // réservé, jamais fini
  await x.tick(false); assert.equal(x.sent.length, 0); await x.tick(); assert.equal(x.sent.length, 1);
  const y = mailing(); y.env.DB.raw.exec('DROP TABLE csm_billing_mail'); assert.equal((await y.pay(SUB, END)).status, 200); assert.ok(await y.code(SUB), 'migration oubliée : code toujours donné');
});
test('e-mail : refus, adresse absente, liste ou essais épuisés → une seule alerte ; adresse connue gardée', async () => {
  const a = mailing(); a.reply.list = [403]; await a.pay(SUB, END); assert.equal(a.sent.length, 1); assert.equal(a.mine().length, 1); await a.tick(); await a.pay(SUB, END); assert.deepEqual([a.sent.length, a.mine().length], [1, 1]);
  for (const email of ['', 'a@b.test, autre@exemple.test', 'x'.repeat(190) + '@exemple.testlong']) { const z = mailing(); assert.equal((await z.pay(SUB, END, { email })).status, 200); assert.deepEqual([z.sent.length, z.mine().length], [0, 1]); assert.ok(!/par e-mail/.test((await z.send('GET', z.back(SUB))).text)); }
  const x = mailing(); x.reply.list = Array(9).fill(500); await x.pay(SUB, END); for (let i = 0; i < 8; i++) await x.tick(); assert.deepEqual([x.sent.length, x.mine().length], [5, 1]);
  const k = mailing(); k.reply.list = [500]; await k.pay(SUB, END); await k.pay(SUB, END, { email: '' }); await k.tick(); assert.deepEqual(k.sent[1].to, ['camille@exemple.test']);
});
test('e-mail : éteint sans réglage ; rien après un remboursement ; résilié mais payé : envoyé ; ancien abonnement jamais relancé', async () => {
  for (const v of [{ RESEND_API_KEY: '' }, { MAIL_FROM: '' }]) { const x = mailing(v); await x.pay(SUB, END); await x.tick(); assert.equal(x.sent.length, 0); assert.ok(!/par e-mail/.test((await x.send('GET', x.back(SUB))).text)); }
  const x = mailing(); x.reply.list = [500]; await x.pay(SUB, END); await x.event('refund.created', { id: 'ref_1', status: 'succeeded', refund_amount: 900, subscription: { id: SUB }, transaction: { amount_paid: 900, period_end: END } }); await x.tick(); await x.pay(SUB, END); assert.equal(x.sent.length, 1);
  const r = mailing(); r.reply.list = [500]; await r.pay(SUB, END); await r.event('subscription.scheduled_cancel', { id: SUB }); await r.tick(); assert.equal(r.sent.length, 2);
  const o = mailing({ RESEND_API_KEY: '' }); await o.pay(SUB, END); o.env.DB.raw.exec('UPDATE csm_billing SET at = 1'); o.env.RESEND_API_KEY = 're_factice'; await o.tick(); await o.pay(SUB, END + DAY); assert.equal(o.sent.length, 0);
});
test('e-mail : minuterie arrêtée trop longtemps → alerte ; minuterie et événement ensemble → un envoi ; offre changée entre deux essais', async () => {
  const x = mailing(); x.reply.list = [500]; await x.pay(SUB, END); x.env.DB.raw.exec('UPDATE csm_billing SET at = at - 90000000'); await x.tick(); assert.deepEqual([x.sent.length, x.mine().length], [1, 1]); await x.tick(); assert.equal(x.mine().length, 1);
  const y = mailing(); y.reply.list = [500]; await y.pay(SUB, END); y.env.DB.raw.exec('UPDATE csm_billing_mail SET due = 1'); await Promise.all([y.tick(false), y.pay(SUB, END)]); assert.equal(y.sent.length, 2);
  const z = mailing(); z.reply.list = [500]; await z.pay(SUB, END); await z.pay(SUB, END + DAY, { product: P.pro }); await z.tick(); assert.match(z.sent[1].text, /Pro \(5 ordinateurs\)/); assert.notEqual(z.sent[0].key, z.sent[1].key);
});

// ---------------------------------------------------------------- « Mon offre » (page Mon compte)
const me = (x, a, p = '', b) => x.send(b ? 'POST' : 'GET', '/account' + p, { authorization: 'Bearer ' + a.key }, b);
const SUB2 = 'sub_factice000002';
const row = (x, a) => x.one('SELECT kind, until, machines FROM csm_accounts WHERE space = ?', a.space);

test('mon offre : nom, places, prochain paiement, état, adresse masquée ; rien de l’abonnement d’un autre', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB));
  await x.pay(SUB2, end, { product: P.pro, email: 'autre@exemple.test' }); const other = await x.join(await x.code(SUB2));
  const p = (await me(x, a)).body.plan; assert.equal(p.sub.offer, 'Solo'); assert.equal(p.sub.status, 'actif'); assert.ok(near(p.sub.end, end)); assert.equal(p.max, 2); assert.equal(p.used, 1); assert.equal(p.attach, true); assert.equal(p.sub.twice, false);
  assert.equal(p.sub.mail, 'c•••@e•••.test'); assert.equal((await me(x, other)).body.plan.sub.offer, 'Pro'); assert.ok(!JSON.stringify(p).includes('camille@') && !JSON.stringify(p).includes('sub_'));
  await x.event('subscription.scheduled_cancel', { id: SUB }); assert.deepEqual([(await me(x, a)).body.plan.sub.status, (await me(x, a)).body.plan.sub.live], ['résilié', true]);
});

test('nouveau code sur un compte existant : réabonnement après la fin, autre offre, un code ne sert qu’une fois', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB));
  x.env.DB.raw.exec(`UPDATE csm_billing SET until = 1000, status = 'terminé'; UPDATE csm_accounts SET until = 1000`); // terminé depuis longtemps
  await x.pay(SUB2, end, { product: P.pro }); const c = await x.code(SUB2);
  assert.equal((await me(x, a, '/plan-code', { code: 'AAAA-BBBB-CCCC-DDDD' })).status, 403); assert.equal(row(x, a).until, 1000);
  assert.equal((await me(x, a, '/plan-code', { code: c })).status, 200); assert.ok(near(row(x, a).until, end + 3 * DAY)); assert.equal(row(x, a).machines, 5); assert.equal((await me(x, a)).body.plan.sub.offer, 'Pro');
  assert.equal((await me(x, a, '/plan-code', { code: c })).body.again, true, 'collé deux fois'); assert.equal((await x.join(c)).status, 403, 'ne crée plus de compte');
  await x.pay(SUB2, end + 30 * DAY, { product: P.pro }); assert.ok(near(row(x, a).until, end + 33 * DAY), 'les paiements suivants comptent');
  // l'ancien abonnement s'agite encore : il ne coupe pas le nouveau
  await x.event('refund.created', { id: 'r', status: 'succeeded', refund_amount: 900, subscription: { id: SUB }, transaction: { amount_paid: 900, period_end: 500 } }); assert.ok(near(row(x, a).until, end + 33 * DAY)); assert.equal(row(x, a).machines, 5);
});

test('deux abonnements en même temps : la plus grande offre et la fin la plus lointaine ; remboursement de l’un, l’autre reste', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end + 10 * DAY); const a = await x.join(await x.code(SUB));
  await x.pay(SUB2, end, { product: P.pro }); assert.equal((await me(x, a, '/plan-code', { code: await x.code(SUB2) })).status, 200);
  assert.ok(near(row(x, a).until, end + 13 * DAY)); assert.equal(row(x, a).machines, 5); assert.equal((await me(x, a)).body.plan.sub.twice, true);
  await x.pay(SUB, end + 10 * DAY); assert.equal(row(x, a).machines, 5, 'événement du petit abonnement : la grande offre reste');
  await x.event('refund.created', { id: 'r', status: 'succeeded', refund_amount: 1900, subscription: { id: SUB2 }, transaction: { amount_paid: 1900, period_end: end } });
  assert.equal(row(x, a).machines, 2); assert.ok(near(row(x, a).until, end + 13 * DAY)); assert.equal((await me(x, a)).body.plan.sub.twice, false);
});

test('gestes de l’administrateur gardés au paiement suivant ; ami qui s’abonne : son temps gratuit reste ; compte sans fin : code refusé et gardé', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB)), later = end + 200 * DAY;
  assert.equal((await x.adm('access', { space: a.space, until: later })).status, 200); assert.equal((await x.adm('machines', { space: a.space, machines: 4 })).status, 200);
  await x.pay(SUB, end + 30 * DAY); assert.deepEqual([row(x, a).until, row(x, a).machines], [later, 4]); await x.adm('access', { space: a.space, until: null }); await x.pay(SUB, end + 60 * DAY); assert.equal(row(x, a).until, null, 'illimité');
  const y = shop(), inv = (await y.adm('invite-create', { person: 'Ami', kind: 'ami', months: 6, machines: 3 })).body.code, f = await y.join(inv), free = row(y, f).until;
  await y.pay(SUB, end); assert.equal((await me(y, f, '/plan-code', { code: await y.code(SUB) })).status, 200); assert.deepEqual([row(y, f).kind, row(y, f).until, row(y, f).machines], ['payant', free, 3]);
  const g = await y.join((await y.adm('invite-create', { person: 'Libre', kind: 'ami', machines: 1 })).body.code); await y.pay(SUB2, end); const c2 = await y.code(SUB2);
  assert.equal((await me(y, g, '/plan-code', { code: c2 })).status, 409); assert.equal(await y.code(SUB2), c2, 'le code n’est pas perdu'); assert.equal((await y.join(c2)).status, 200);
});

test('nouveau code : remboursé, invitation d’ami, compte remplacé ou trop d’essais → refusé, rien ne bouge', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB)), before = JSON.stringify(row(x, a)), post = c => me(x, a, '/plan-code', { code: c });
  await x.pay(SUB2, end, { product: P.pro }); const c = await x.code(SUB2); await x.event('dispute.created', { id: 'd', transaction: { subscription: SUB2, amount_paid: 1900, period_end: end } }); assert.equal((await post(c)).status, 403);
  assert.equal((await post((await x.adm('invite-create', { person: 'Ami', kind: 'ami', months: 6 })).body.code)).status, 403); assert.equal(JSON.stringify(row(x, a)), before);
  x.env.DB.raw.exec(`UPDATE csm_accounts SET replaced = 1 WHERE space = '${a.space}'`); assert.equal((await post(c)).status, 409);
  const ip = 'même', tries = []; for (let i = 0; i < 12; i++) tries.push((await x.send('POST', '/account/plan-code', { authorization: 'Bearer ' + a.key }, { code: 'ZZZZ' }, ip)).status); assert.equal(tries.at(-1), 429);
});

// changement de code de synchro mené à son terme : le nouveau espace reprend le compte, la ligne de l'ancien disparaît
const change = (x, from, lineOf) => { const key = hex(32), space = sha(key); x.env.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${space}', 1, ''); INSERT INTO csm_accounts (space, person, kind, until, machines, line, at) SELECT '${space}', person, kind, until, machines, '${lineOf}', 1 FROM csm_accounts WHERE space = '${from}'; DELETE FROM csm_accounts WHERE space = '${from}'`); return { key, space }; };

test('abonnement ajouté après un changement de code, puis nouveau changement : paiements et remboursement suivent toujours le compte', async () => {
  const x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const s0 = await x.join(await x.code(SUB)), s1 = change(x, s0.space, s0.space);
  await x.pay(SUB2, end, { product: P.pro }); const c = await x.code(SUB2); assert.equal((await me(x, s1, '/plan-code', { code: c })).status, 200); assert.equal((await me(x, s1, '/plan-code', { code: c })).body.again, true);
  const s2 = change(x, s1.space, s0.space); await x.pay(SUB2, end + 30 * DAY, { product: P.pro }); assert.ok(near(row(x, s2).until, end + 33 * DAY), 'renouvellement'); assert.equal(row(x, s2).machines, 5); assert.equal((await me(x, s2)).body.plan.sub.offer, 'Pro');
  await x.pay(SUB, end); assert.equal(row(x, s2).machines, 5, 'l’ancien abonnement n’efface pas le nouveau');
  await x.event('refund.created', { id: 'r', status: 'succeeded', refund_amount: 1900, subscription: { id: SUB2 }, transaction: { amount_paid: 1900, period_end: end + 30 * DAY } }); assert.equal(row(x, s2).machines, 2, 'remboursement'); assert.ok(near(row(x, s2).until, end + 3 * DAY));
});

test('compte vendu à la main, déjà réglé par l’administrateur : ajouter un abonnement ne fait perdre ni temps ni places', async () => {
  for (const [what, v] of [['machines', { machines: 4 }], ['access', { until: Date.now() + 300 * DAY }]]) {
    const x = shop(), end = Date.now() + 30 * DAY, a = await x.join((await x.adm('invite-create', { person: 'Main', kind: 'payant', months: 12, machines: 5 })).body.code);
    assert.equal((await x.adm(what, { space: a.space, ...v })).status, 200); const was = row(x, a); await x.pay(SUB, end); assert.equal((await me(x, a, '/plan-code', { code: await x.code(SUB) })).status, 200);
    assert.deepEqual([row(x, a).until, row(x, a).machines], [was.until, was.machines], what);
  }
});

test('remplacement de code annulé par l’administrateur : le compte redevenu actif suit l’abonnement ajouté entre-temps', async () => {
  const x = shop(), end = Date.now() + 30 * DAY, s0 = await x.join((await x.adm('invite-create', { person: 'Ami', kind: 'ami', months: 1, machines: 1 })).body.code), key = hex(32), b = { key, space: sha(key) };
  x.env.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${b.space}', 1, ''); INSERT INTO csm_accounts (space, person, kind, until, machines, line, at) SELECT '${b.space}', person, kind, until, machines, '${s0.space}', 1 FROM csm_accounts WHERE space = '${s0.space}'; UPDATE csm_accounts SET replaced = 1, next = '${b.space}' WHERE space = '${s0.space}'`);
  await x.pay(SUB, end, { product: P.pro }); assert.equal((await me(x, b, '/plan-code', { code: await x.code(SUB) })).status, 200); assert.equal((await me(x, s0)).body.plan.sub, undefined, 'l’ancien code ne voit plus l’abonnement');
  assert.equal((await x.adm('replace-undo', { space: s0.space })).status, 200); await x.pay(SUB, end + 60 * DAY, { product: P.pro }); assert.deepEqual([row(x, s0).kind, row(x, s0).machines], ['payant', 5]); assert.ok(near(row(x, s0).until, end + 63 * DAY));
});

test('remplacement annulé alors que le compte suivant a disparu : l’abonnement est retrouvé', async () => {
  const x = shop(), end = Date.now() + 30 * DAY, s0 = await x.join((await x.adm('invite-create', { person: 'Ami', kind: 'ami', months: 1, machines: 1 })).body.code); await x.pay(SUB, end + 60 * DAY, { product: P.pro }); assert.equal((await me(x, s0, '/plan-code', { code: await x.code(SUB) })).status, 200);
  x.env.DB.raw.exec(`UPDATE csm_accounts SET kind = 'ami', until = 1000, machines = 1, replaced = 1, next = 'disparu' WHERE space = '${s0.space}'`); assert.equal((await x.adm('replace-undo', { space: s0.space })).status, 200);
  assert.deepEqual([row(x, s0).kind, row(x, s0).machines], ['payant', 5]); assert.ok(near(row(x, s0).until, end + 63 * DAY));
});

test('grande offre finie, petite encore payée : les places reviennent à la petite sans attendre un paiement ; compte bloqué par l’administrateur : code gardé', async () => {
  const { accessSweep } = await import('../src/signup.js'), x = shop(), end = Date.now() + 30 * DAY; await x.pay(SUB, end); const a = await x.join(await x.code(SUB)); await x.pay(SUB2, end, { product: P.pro }); await me(x, a, '/plan-code', { code: await x.code(SUB2) }); assert.equal(row(x, a).machines, 5);
  await accessSweep(x.env); assert.equal(row(x, a).machines, 5); x.env.DB.raw.exec(`UPDATE csm_billing SET until = 1000, status = 'terminé' WHERE sub = '${SUB2}'`); await accessSweep(x.env); assert.equal(row(x, a).machines, 2);
  const y = shop(); await y.pay(SUB, end); const b = await y.join(await y.code(SUB)); await y.pay(SUB2, end); const c = await y.code(SUB2); assert.equal((await y.adm('block', { space: b.space, blocked: true })).status, 200);
  assert.equal((await me(y, b, '/plan-code', { code: c })).status, 403); assert.equal(await y.code(SUB2), c);
});

test('même code envoyé en même temps par deux comptes : un seul l’obtient', async () => {
  const x = shop(), end = Date.now() + 30 * DAY, mk = async p => x.join((await x.adm('invite-create', { person: p, kind: 'ami', months: 1, machines: 1 })).body.code), a = await mk('A'), b = await mk('B'); await x.pay(SUB, end); const c = await x.code(SUB);
  const r = await Promise.all([me(x, a, '/plan-code', { code: c }), me(x, b, '/plan-code', { code: c })]); assert.deepEqual(r.map(z => z.status).sort(), [200, 403]); assert.equal(x.one(`SELECT COUNT(*) AS n FROM csm_accounts WHERE kind = 'payant'`).n, 1);
});
