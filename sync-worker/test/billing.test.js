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
  const asked = [], state = { status: 'completed', http: 200 };
  globalThis.fetch = async (u, o) => { asked.push([String(u), o]); const id = new URL(u).searchParams.get('checkout_id'), sub = id.replace(/^ch_/, 'sub_'); return state.http !== 200 ? new Response('{}', { status: state.http }) : /inexistant/.test(id) ? new Response('{}', { status: 404 }) : Response.json({ id, status: state.status, subscription: { id: sub } }); };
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
  assert.match((await x.send('GET', x.back(SUB))).text, /code se prépare/, 'retour avant l’événement'); assert.equal((await x.send('GET', x.back(SUB))).headers.get('refresh'), '5');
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
  assert.equal((await x.pay('sub_inconnu000001', Date.now() + DAY, { product: 'prod_autre' })).body.ignored, 'produit'); assert.equal(x.one('SELECT COUNT(*) AS n FROM csm_billing').n, 1);
});

test('administration : abonnements listés, code redonné tant qu’il n’a pas servi ; réservé à l’administrateur', async () => {
  const x = shop(); await x.pay(SUB, Date.now() + 30 * DAY); const c = await x.code(SUB), l = (await x.adm('invitations')).body.billing; assert.deepEqual([l.length, l[0].person, l[0].email, l[0].machines, l[0].status], [1, 'Camille', 'camille@exemple.test', 2, 'actif']);
  assert.equal((await x.adm('billing-code', { sub: SUB })).body.code, c); assert.equal((await x.send('POST', '/admin/api/billing-code', {}, { sub: SUB })).status, 401);
  x.env.CREEM_WEBHOOK_SECRET = 'whsec_nouveau_0123456789'; const n = (await x.adm('billing-code', { sub: SUB })).body.code; assert.notEqual(n, c); assert.equal((await x.join(c)).status, 403); assert.equal((await x.join(n)).status, 200, 'secret changé : nouveau code'); assert.equal((await x.adm('billing-code', { sub: SUB })).status, 409);
  assert.equal((await shop({ CREEM_API_KEY: '' }).adm('invitations')).body.billing, null);
});
