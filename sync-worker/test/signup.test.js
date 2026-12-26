// Inscription sur invitation et approbation par machine (src/signup.js) sur une base en mémoire : le Worker entier
// (src/index.js) est appelé sans runtime. Serveur ouvert (SIGNUP absent) : rien ne change, vérifié aussi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { register } from 'node:module';
import { memoryDb } from './helpers-db.mjs';
register('data:text/javascript,' + encodeURIComponent(`export async function load(u, c, n) { return /\\.(html|txt)$/.test(u) ? { format: 'module', source: 'export default ""', shortCircuit: true } : n(u, c); }`));
globalThis.WebSocketRequestResponsePair ??= class { };
const { default: worker } = await import('../src/index.js');
const S = await import('../src/signup.js');

const hex = n => crypto.randomBytes(n).toString('hex'), sha = v => crypto.createHash('sha256').update(v).digest('hex');
const DAY = 864e5, raw = (e, q, ...a) => e.DB.raw.prepare(q).all(...a).map(r => ({ ...r }));
function server(vars = {}) {
  const env = { DB: memoryDb(), STORE: 's3', S3_ENDPOINT: 'https://s3.test', S3_BUCKET: 'b', S3_REGION: 'r', S3_KEY_ID: 'x', S3_SECRET: 'y', ADMIN_TOTP: 'JBSWY3DPEHPK3PXP', ...vars };
  const tasks = [], ctx = { waitUntil: p => tasks.push(p) };
  const send = async (method, p, h = {}, body, ip = hex(4)) => {
    const r = await worker.fetch(new Request('https://s.test' + p, { method, headers: { 'cf-connecting-ip': ip, ...h }, body: body && JSON.stringify(body) }), env, ctx);
    while (tasks.length) await Promise.all(tasks.splice(0));
    return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
  };
  // administration : session ouverte directement en base (la connexion est testée ailleurs)
  const id = hex(16), exp = Date.now() + 40 * DAY * 12, mac = crypto.createHmac('sha256', `csm-admin|${undefined}|${env.ADMIN_TOTP}`).update(`admin|${exp}|${id}`).digest('hex');
  env.DB.raw.exec(`INSERT INTO csm_admin_sessions (h, created, exp) VALUES ('${sha(id)}', 1, ${exp})`);
  const adm = (p, b) => send(b ? 'POST' : 'GET', '/admin/api/' + p, { cookie: `csm_admin=${exp}.${id}.${mac}` }, b);
  const invite = async (o = {}) => { const r = await adm('invite-create', { person: 'Alex', kind: 'ami', ...o }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const join = (code, { fp = hex(32), key = hex(32), ip, h = {} } = {}) => send('POST', '/spaces', { 'x-csm-fp': fp, ...h }, { auth: sha(key), invite: code }, ip).then(r => ({ ...r, key, fp, space: sha(key) }));
  // compte d'avant les invitations
  const older = (key = hex(32)) => { env.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${sha(key)}', 1, '')`); return { key, space: sha(key) }; };
  // une machine ; v : '129' (clé et empreinte), '128' (clé), '127' (rien)
  const machine = (acc, { fp = hex(32), dev = hex(6), v = '129', name = 'Machine' } = {}) => {
    const m = { fp, dev, key: '', state: '' };
    m.h = () => ({ authorization: 'Bearer ' + acc.key, 'x-csm-dev': m.dev, 'x-csm-machine': name, 'x-csm-version': `3.${v}.0`, ...(v === '129' ? { 'x-csm-fp': m.fp, 'x-csm-os': 'mac' } : {}), ...(m.key ? { 'x-csm-dev-key': m.key } : {}) });
    m.ask = async () => { const r = await send('POST', '/device', m.h(), {}); if (r.body.token) m.key = r.body.token; m.state = r.body.state; return r; };
    m.on = (method = 'GET', p = '/sessions', b) => send(method, p, m.h(), b);
    m.start = async () => { if (v !== '127') await m.ask(); return m.on(); };
    return m;
  };
  const known = (acc, m) => env.DB.raw.exec(`INSERT INTO csm_devices (space, dev, name, seen) VALUES ('${acc.space}', '${m.dev}', 'vue avant', 1)`);
  const spaceOf = async s => (await adm('spaces')).body.spaces.find(x => x.space === s);
  const approve = async (acc, m, o = {}) => { const w = (await spaceOf(acc.space)).waiting.find(x => x.dev === m.dev); return adm('device', { space: acc.space, dev: m.dev, approve: true, code: w?.code, ...o }); };
  return { env, send, adm, invite, join, older, machine, known, spaceOf, approve, sweep: () => worker.scheduled({ cron: '*/5 * * * *' }, env) };
}
const PRIV = { SIGNUP: 'invite' };

// ---------------------------------------------------------------- serveur ouvert
test('sans réglage : inscription libre, aucune empreinte demandée, machines et anciennes versions comme avant', async () => {
  const x = server();
  assert.deepEqual((await x.send('GET', '/signup')).body, { mode: 'open' });
  const key = hex(32), acc = { key, space: sha(key) };
  assert.equal((await x.send('POST', '/spaces', {}, { auth: sha(key) })).status, 200);
  for (const v of ['127', '128', '129']) { const m = x.machine(acc, { v }); assert.equal((await m.start()).status, 200, v); }
  assert.equal((await x.send('GET', '/sessions', { authorization: 'Bearer ' + key })).status, 200);
  assert.equal(raw(x.env, 'SELECT * FROM csm_machines').length + raw(x.env, 'SELECT * FROM csm_accounts').length, 0, 'rien d’enregistré');
  assert.equal(S.modeOf({ SIGNUP: 'invit' }), 'closed', 'faute de frappe : jamais ouvert');
});

// ---------------------------------------------------------------- invitations
test('invitation : exigée, message lisible par les anciennes versions, contact du serveur', async () => {
  const x = server({ ...PRIV, SIGNUP_CONTACT: 'contact@exemple.test' });
  const r = await x.send('POST', '/spaces', {}, { auth: hex(32) });
  assert.equal(r.status, 403); assert.match(r.body.error, /privé/); assert.match(r.body.error, /contact@exemple\.test/); assert.match(r.body.error, /3\.129/);
  const s = (await x.send('GET', '/signup')).body; assert.equal(s.mode, 'invite'); assert.equal(s.contact, 'contact@exemple.test'); assert.match(s.salt, /^[0-9a-f]{64}$/);
  assert.equal((await x.send('GET', '/signup')).body.salt, s.salt, 'sel stable');
  const y = server({ SIGNUP: 'closed' }), i = await y.invite(); assert.equal((await y.join(i.code)).status, 403, 'fermé : même avec un code');
});

test('invitation : 16 caractères sans ambiguïté, empreinte seule en base, usage unique même en parallèle', async () => {
  const x = server(PRIV), i = await x.invite();
  assert.match(i.code, /^([2-9A-HJ-NP-Z]{4}-){3}[2-9A-HJ-NP-Z]{4}$/);
  const all = JSON.stringify(raw(x.env, 'SELECT * FROM csm_invitations')) + JSON.stringify(raw(x.env, 'SELECT * FROM csm_audit'));
  assert.ok(!all.includes(i.code) && !all.includes(i.code.replaceAll('-', '')));
  const out = await Promise.all(Array.from({ length: 6 }, () => x.join(i.code.toLowerCase().replaceAll('-', ' '))));
  assert.deepEqual(out.map(r => r.status).sort(), [200, 403, 403, 403, 403, 403]);
  assert.equal(raw(x.env, 'SELECT * FROM csm_spaces').length, 1);
  const ok = out.find(r => r.status === 200), l = (await x.adm('invitations')).body.items[0];
  assert.deepEqual([l.state, l.space, l.person], ['used', ok.space, 'Alex']); assert.ok(!('h' in l));
  // réponse perdue : la même demande est confirmée ; pas une autre
  assert.equal((await x.join(i.code, { key: ok.key, fp: ok.fp })).status, 200); assert.equal((await x.join(i.code)).status, 403);
});

test('invitation : inconnue, expirée, révoquée, utilisée, réservée à une autre machine : exactement la même réponse', async () => {
  const x = server(PRIV), used = await x.invite(), old = await x.invite({ days: 1 }), gone = await x.invite(), other = await x.invite({ machine: hex(8) });
  await x.join(used.code); x.env.DB.raw.exec(`UPDATE csm_invitations SET exp = 5 WHERE id = '${old.id}'`);
  assert.equal((await x.adm('invite-revoke', { id: gone.id })).status, 200); assert.equal((await x.adm('invite-revoke', { id: used.id })).status, 409, 'déjà utilisée');
  const out = []; for (const c of ['ABCD-EFGH-JKLM-NPQR', used.code, old.code, gone.code, other.code]) { const r = await x.join(c); out.push(JSON.stringify([r.status, r.body])); }
  assert.equal(new Set(out).size, 1, out.join('\n'));
  assert.deepEqual((await x.adm('invitations')).body.items.map(i => i.state).sort(), ['expired', 'revoked', 'used', 'waiting']);
});

test('invitation : dix essais par heure et par adresse, comptés avant la vérification', async () => {
  const x = server(PRIV), i = await x.invite();
  const out = await Promise.all(Array.from({ length: 14 }, () => x.join('ABCD-EFGH-JKLM-NPQR', { ip: '10.0.0.1' })));
  assert.equal(out.filter(r => r.status === 429).length, 4);
  assert.equal((await x.join(i.code, { ip: '10.0.0.1' })).status, 429, 'même le bon code'); assert.equal((await x.join(i.code, { ip: '10.0.0.2' })).status, 200);
 
});

test('invitation réservée à une machine : seul son identifiant ouvre', async () => {
  const x = server(PRIV), fp = hex(32), id = sha('csm-fp|' + fp).slice(0, 16), i = await x.invite({ machine: id.toUpperCase().replace(/(.{4})(?=.)/g, '$1-') });
  assert.equal((await x.join(i.code)).status, 403); assert.equal((await x.join(i.code, { fp: '-' })).status, 403); assert.equal((await x.join(i.code, { fp })).status, 200);
  assert.equal((await x.adm('invite-create', { person: 'A', kind: 'ami', machine: 'zz' })).status, 400);
});

// ---------------------------------------------------------------- machines d'un compte sur invitation
test('compte sur invitation : lié à sa première machine ; une machine de plus attend l’administrateur, refus puis approbation', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite()).code);
  const thief = x.machine(acc); assert.equal((await thief.start()).status, 403, 'arrivée avant la première : la place est réservée');
  const a = x.machine(acc, { fp: acc.fp }); assert.equal((await a.start()).status, 200);
  const b = x.machine(acc, { name: 'Portable neuf' }), r = await b.start();
  assert.equal(b.state, 'pending'); assert.equal(r.status, 403); assert.deepEqual([r.body.pending, r.body.admin], [true, true]); assert.match(r.body.error, /propriétaire du serveur/);
  // le compte ne s'approuve pas lui-même, ni par la page ni par sa machine reconnue
  assert.equal((await a.on('POST', '/account/device-approve', { dev: b.dev })).status, 403); assert.equal((await b.on()).status, 403);
  const w = (await x.spaceOf(acc.space)).waiting.find(y => y.dev === b.dev);
  assert.deepEqual([w.name, w.os, w.fp, w.state], ['Portable neuf', 'macOS', sha('csm-fp|' + b.fp).slice(0, 6), 'pending']); assert.match(w.code, /^[0-9A-F]{4}-[0-9A-F]{4}$/); assert.equal(w.code, r.body.code);
  // refus
  assert.equal((await x.adm('device', { space: acc.space, dev: b.dev, refuse: true, code: w.code })).status, 200);
  const no = await b.on(); assert.equal(no.status, 403); assert.match(no.body.error, /refusé par le propriétaire/); assert.equal((await a.on()).status, 200, 'la première n’est pas touchée');
  assert.equal((await b.on('DELETE', '/space')).status, 403, 'une machine refusée ne supprime pas l’espace');
  const again = x.machine(acc, { fp: b.fp }); assert.equal((await again.ask()).status, 403, 'autre identifiant, même matériel : toujours refusée');
  // approbation : le code affiché est vérifié
  assert.equal((await x.approve(acc, b, { code: undefined })).status, 409); assert.equal((await x.approve(acc, b, { code: '0000-0000' })).status, 409); assert.equal((await b.on()).status, 403);
  assert.equal((await x.approve(acc, b)).status, 200); assert.equal((await b.on()).status, 200);
});

test('nombre de machines : réglable ; les demandes en attente entrent quand il augmente ; jamais dépassé en parallèle', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 3 })).code), ms = Array.from({ length: 6 }, () => x.machine(acc));
  await Promise.all(ms.map(m => m.ask()));
  assert.equal(ms.filter(m => m.state === 'ok').length, 2, 'trois places, dont celle de la première machine');
  const a = x.machine(acc, { fp: acc.fp }); assert.equal((await a.start()).status, 200);
  const wait = ms.filter(m => m.state === 'pending'); assert.equal((await wait[0].on()).status, 403);
  assert.equal((await x.adm('machines', { space: acc.space, machines: 4 })).status, 200);
  const st = []; for (const m of wait) st.push((await m.on()).status); assert.deepEqual(st.sort(), [200, 403, 403, 403]);
});

// contrôle du 23/12 : remplacer un ordinateur perdu sans dépendre du propriétaire du serveur
test('ordinateur perdu : coupé, le nouveau s’approuve depuis une machine du compte ; retiré, sa place se libère ; jamais au code seul', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 3 })).code), a = x.machine(acc, { fp: acc.fp }), v = x.machine(acc); await a.start(); await v.start();
  await a.on('POST', '/account/device', { dev: v.dev, blocked: true });
  const n = x.machine(acc); await n.ask(); assert.equal(n.state, 'pending');
  const p = (await a.on('GET', '/wipe')).body.pending[0]; assert.equal(p.admin, undefined, 'il reste une place : pas d’accord du propriétaire');
  assert.equal((await a.on('POST', '/account/device-approve', { dev: n.dev, code: p.code })).status, 200); assert.equal((await n.on()).status, 200);
  // trois places prises : la suivante attend le propriétaire, jusqu'à ce que l'ancienne soit retirée
  const m = x.machine(acc); await m.ask(); assert.equal((await a.on('GET', '/wipe')).body.pending[0].admin, true);
  const page = b => x.send('POST', '/account/forget', { authorization: 'Bearer ' + acc.key }, b); assert.equal((await page({ dev: v.dev })).status, 403, 'code seul'); assert.equal((await page({ dev: n.dev })).status, 403);
  assert.equal((await a.on('POST', '/account/forget', { dev: v.dev })).status, 200); const w = (await a.on('GET', '/wipe')).body.pending[0]; assert.equal(w.admin, undefined, 'place libérée');
  assert.equal((await m.on()).status, 403, 'jamais d’office'); assert.equal((await a.on('POST', '/account/device-approve', { dev: m.dev, code: w.code })).status, 200); assert.equal((await m.on()).status, 200);
  assert.deepEqual([(await a.on('GET', '/account')).body.plan.used, (await a.on('GET', '/account')).body.plan.max], [3, 3]);
  assert.equal((await v.on()).status, 403, 'toujours coupée');
});
test('retrait d’un ordinateur, plusieurs demandes en attente : une seule place, une seule approuvée', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 2 })).code), a = x.machine(acc, { fp: acc.fp }), v = x.machine(acc); await a.start(); await v.start();
  const ms = [x.machine(acc), x.machine(acc), x.machine(acc)]; for (const m of ms) await m.ask();
  assert.equal((await a.on('POST', '/account/forget', { dev: v.dev })).status, 200);
  const st = []; for (const m of ms) { const w = (await a.on('GET', '/wipe')).body.pending.find(p => p.dev === m.dev); st.push((await a.on('POST', '/account/device-approve', { dev: m.dev, code: w.code })).status === 200); }
  assert.deepEqual(st, [true, false, false]); assert.ok((await a.on('GET', '/wipe')).body.pending.every(p => p.admin), 'les autres attendent une place');
  assert.deepEqual([(await a.on('GET', '/account')).body.plan.used, (await a.on('GET', '/account')).body.plan.max], [2, 2]);
});
test('deux installations sur le même ordinateur : la première apprend que sa clé ne sert plus, et en redemande une', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 2 })).code), a = x.machine(acc, { fp: acc.fp }); await a.start();
  const b = x.machine(acc, { fp: acc.fp }); assert.equal((await b.start()).status, 200);
  const r = await a.on(); assert.equal(r.status, 403); assert.equal(r.body.deviceKey, 'refused'); assert.equal((await a.start()).status, 200);
});

test('clé copiée sur une autre machine : refusée ; l’originale continue ; la copie peut seulement demander', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite()).code), a = x.machine(acc, { fp: acc.fp }); await a.start();
  const c = x.machine(acc, { dev: a.dev }); c.key = a.key;
  const r = await c.on(); assert.equal(r.status, 403); assert.equal(r.body.hardware, true); assert.ok(!r.body.pending);
  assert.equal((await a.on()).status, 200);
  const h = a.h(); delete h['x-csm-fp']; assert.equal((await x.send('GET', '/sessions', h)).status, 426, 'empreinte tue : refus aussi');
  h['x-csm-fp'] = '-'; assert.equal((await x.send('GET', '/sessions', h)).status, 403);
  const h2 = a.h(); delete h2['x-csm-dev-key']; assert.equal((await x.send('GET', '/sessions', h2)).status, 426, 'clé tue'); assert.equal((await x.send('GET', '/sessions', { authorization: h.authorization })).status, 426, 'aucun en-tête');
  c.dev = hex(6); c.key = ''; await c.start(); assert.equal(c.state, 'pending');
});

test('réinstallation : même matériel, nouvelle clé acceptée, ancienne révoquée ; machine virtuelle copiée : à approuver à la troisième fois', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite()).code), a = x.machine(acc, { fp: acc.fp }); await a.start();
  const b = x.machine(acc, { fp: acc.fp }); assert.equal((await b.start()).status, 200); assert.equal(b.state, 'ok');
  assert.notEqual((await a.on()).status, 200, 'ancienne clé révoquée');
  const c = x.machine(acc, { fp: acc.fp }); await c.start(); assert.equal(c.state, 'ok');
  const d = x.machine(acc, { fp: acc.fp }); await d.start(); assert.equal(d.state, 'pending'); assert.equal((await c.on()).status, 200, 'celle en service le reste');
  assert.equal((await x.approve(acc, d)).status, 200); assert.equal((await d.on()).status, 200); assert.equal((await c.on()).status, 200, 'les deux sont admises');
});

test('carte mère changée : nouvelle demande, admise d’avance par son identifiant ou approuvée', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite()).code), a = x.machine(acc, { fp: acc.fp }); await a.start();
  a.fp = hex(32); assert.equal((await a.on()).body.hardware, true);
  assert.equal((await x.adm('machine-allow', { space: acc.space, machine: sha('csm-fp|' + a.fp).slice(0, 16) })).status, 200);
  a.dev = hex(6); a.key = ''; assert.equal((await a.start()).status, 200);
  const other = x.machine(acc); await other.start(); assert.equal(other.state, 'pending', 'l’accord ne vaut que pour elle');
});

test('matériel sans numéro utilisable : reconnue à sa clé, compte dans le nombre, jamais prise pour une réinstallation', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite()).code, { fp: '-' }), a = x.machine(acc, { fp: '-' }); assert.equal((await a.start()).status, 200); assert.equal((await a.on()).status, 200);
  const b = x.machine(acc, { fp: '-' }); await b.start(); assert.equal(b.state, 'pending'); assert.equal((await a.on()).status, 200);
});

test('machine coupée : même matériel sous une autre identité refusé', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 2 })).code), a = x.machine(acc, { fp: acc.fp }), v = x.machine(acc); await a.start(); await v.start();
  assert.equal((await x.send('POST', '/account/device', { authorization: 'Bearer ' + acc.key }, { dev: v.dev, blocked: true })).status, 200, 'au code seul, depuis un navigateur');
  const w = x.machine(acc, { fp: v.fp }), r = await w.ask(); assert.equal(r.status, 403); assert.equal(r.body.by, 'compte');
  assert.equal((await a.on()).status, 200); assert.equal((await x.send('GET', '/account', { authorization: 'Bearer ' + acc.key })).status, 200, 'page Mon compte : pas une machine');
});

// ---------------------------------------------------------------- comptes d'avant
test('compte d’avant : machines vues enregistrées sans rien demander, versions 3.127 et 3.128 servies ; machine nouvelle à approuver', async () => {
  const x = server(PRIV), acc = x.older(), a = x.machine(acc), b = x.machine(acc, { v: '128' }), c = x.machine(acc, { v: '127' });
  for (const m of [a, b, c]) x.known(acc, m);
  for (const m of [a, b, c]) assert.equal((await m.start()).status, 200);
  assert.equal(raw(x.env, 'SELECT fp FROM csm_machines WHERE dev = ?', a.dev)[0].fp, sha('csm-fp|' + a.fp)); assert.equal(raw(x.env, 'SELECT fp FROM csm_machines WHERE dev = ?', b.dev)[0]?.fp ?? null, null);
  const up = x.machine(acc, { dev: b.dev }); up.key = b.key; assert.equal((await up.on()).status, 200, 'mise à jour : enregistrée à son passage'); up.fp = hex(32); assert.equal((await up.on()).status, 403);
  for (const v of ['129', '128']) { const n = x.machine(acc, { v }); assert.equal((await n.start()).body.admin, true, v); }
  assert.equal((await x.machine(acc, { v: '127' }).start()).status, 426, 'nouvelle machine en 3.127');
  assert.equal((await x.send('GET', '/live', { authorization: 'Bearer ' + acc.key })).status, 404, 'connexion sans en-tête d’une ancienne version : passe le contrôle (pas de temps réel ici)');
  // clé posée en 3.128, avant ce serveur : gardée, sans limite de temps
  const y = server(PRIV), o = y.older(), k = y.machine(o, { v: '128' }); y.env.SIGNUP = 'open'; await k.start(); y.env.SIGNUP = 'invite'; assert.equal((await k.on()).status, 200);
  const l = y.machine(o); l.dev = k.dev; l.key = k.key; assert.equal((await l.on()).status, 200); assert.equal((await y.send('POST', '/account/block', { authorization: 'Bearer ' + o.key }, { blocked: false })).status, 200);
});

test('machine inconnue passée par la page Mon compte : pas prise ensuite pour une machine déjà vue', async () => {
  for (const vars of [PRIV, {}]) {
    const x = server(vars), acc = x.older(), a = x.machine(acc); x.known(acc, a); await a.start();
    const n = x.machine(acc); assert.equal((await n.on('GET', '/account')).status, 200); assert.equal((await n.on('POST', '/account/block', { blocked: false })).status, 200);
    assert.deepEqual(raw(x.env, 'SELECT dev FROM csm_devices').map(d => d.dev), [a.dev]);
    if (vars === PRIV) { await n.start(); assert.equal(n.state, 'pending'); }
  }
});

test('versions 3.127 : trente jours après la mise en service, puis mise à jour exigée ; les 3.128 à clé continuent', async () => {
  const x = server(PRIV), acc = x.older(), c = x.machine(acc, { v: '127' }), b = x.machine(acc, { v: '128' }); x.known(acc, c); x.known(acc, b); assert.equal((await c.start()).status, 200); await b.start();
  x.env.DB.raw.exec(`UPDATE csm_server SET v = '${Date.now() - 31 * DAY}' WHERE k = 'since'`);
  const r = await c.on(); assert.equal(r.status, 426); assert.match(r.body.error, /mets à jour/i); assert.equal((await b.on()).status, 200);
  assert.equal((await x.send('GET', '/web-request', { authorization: 'Bearer ' + acc.key })).status, 404, 'navigateur : passe le contrôle');
  const u = x.machine(acc, { dev: c.dev }); assert.equal((await u.start()).body.pending, true, 'mise à jour après le délai : à approuver'); assert.equal((await x.approve(acc, u)).status, 200); assert.equal((await u.on()).status, 200);
});

test('compte d’avant : jamais de date de fin, même demandée', async () => {
  const x = server(PRIV), acc = x.older();
  assert.equal((await x.adm('access', { space: acc.space, until: Date.now() - 1 })).status, 409);
  await x.adm('machines', { space: acc.space, machines: 2 }); assert.equal((await x.adm('access', { space: acc.space, until: Date.now() - 1 })).status, 409);
});

// ---------------------------------------------------------------- propriétaire
test('propriétaire : machines ajoutées sans approbation, anciennes versions servies, aucune limite', async () => {
  const x = server(PRIV), acc = x.older(); x.env.OWNER_SPACE = acc.space.toUpperCase();
  const a = x.machine(acc); await a.start();
  for (let i = 0; i < 3; i++) assert.equal((await x.machine(acc).start()).status, 200);
  await x.send('GET', '/signup'); x.env.DB.raw.exec(`UPDATE csm_server SET v = '1' WHERE k = 'since'`);
  assert.equal((await x.machine(acc, { v: '127' }).start()).status, 200); a.fp = hex(32); assert.equal((await a.on()).status, 200, 'matériel changé');
  x.env.DB.raw.exec(`INSERT INTO csm_accounts (space, kind, until, at) VALUES ('${acc.space}', 'ami', 5, 1)`); assert.equal((await a.on('POST', '/sessions', { items: [] })).status, 200);
  assert.equal((await x.spaceOf(acc.space)).account.owner, true);
});

test('propriétaire : le changement de code emporte son statut, seulement depuis une machine reconnue', async () => {
  const x = server(PRIV), acc = x.older(); x.env.OWNER_SPACE = acc.space; const a = x.machine(acc); await a.start();
  const next = { key: hex(32) }; next.space = sha(next.key);
  assert.equal((await a.on('POST', '/spaces', { auth: next.space })).status, 200);
  assert.equal((await x.machine(next, { fp: a.fp }).start()).status, 200); for (let i = 0; i < 2; i++) assert.equal((await x.machine(next).start()).status, 200);
  const y = server(PRIV), o = y.older(); y.env.OWNER_SPACE = o.space; await y.machine(o).start(); const n2 = { key: hex(32) }; n2.space = sha(n2.key);
  assert.equal((await y.send('POST', '/spaces', { authorization: 'Bearer ' + o.key }, { auth: n2.space })).status, 200); assert.equal((await y.machine(n2).start()).body.admin, true);
});

// ---------------------------------------------------------------- changement de code
const rotate = async (x, acc, m, extra = {}) => { const next = { key: hex(32) }; next.space = sha(next.key); const r = await x.send('POST', '/spaces', { ...m.h(), ...extra }, { auth: next.space }); return { ...next, status: r.status, body: r.body }; };
test('changement de code : sans invitation, garde la fin d’accès, le nombre et les machines du compte ; un seul compte à la fin', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 2, months: 6 })).code), a = x.machine(acc, { fp: acc.fp }), b = x.machine(acc); await a.start(); await b.start();
  const until = raw(x.env, 'SELECT until FROM csm_accounts')[0].until; assert.ok(until > Date.now() + 170 * DAY && until < Date.now() + 190 * DAY);
  const lost = await rotate(x, acc, a), n = await rotate(x, acc, a); assert.deepEqual([lost.status, n.status], [200, 200]);
  assert.equal((await x.machine(lost, { fp: acc.fp }).ask()).status, 401, 'un seul nouvel espace en attente');
  assert.equal((await a.on('POST', '/sessions', { items: [] })).status, 200, 'ancien code encore entier');
  const a2 = x.machine(n, { fp: a.fp }); assert.equal((await a2.start()).status, 200);
  assert.equal((await a.on()).status, 200, 'l’ancien se lit encore'); assert.equal((await a.on('POST', '/sessions', { items: [] })).status, 403, 'mais ne reçoit plus rien');
  assert.equal((await rotate(x, acc, a)).status, 409, 'ni de second nouveau compte');
  const c = x.machine(n); await c.start(); assert.equal(c.state, 'pending', 'la place de l’autre machine est gardée'); assert.equal((await x.machine(n, { fp: b.fp }).start()).status, 200);
  assert.equal(raw(x.env, 'SELECT until FROM csm_accounts WHERE space = ?', n.space)[0].until, until);
});

test('changement de code : ni machine coupée, ni machine refusée ; depuis une machine en attente, elle attend toujours', async () => {
  const x = server(PRIV), acc = await x.join((await x.invite({ machines: 2 })).code), a = x.machine(acc, { fp: acc.fp }), v = x.machine(acc); await a.start(); await v.start();
  const p = x.machine(acc); await p.start(); assert.equal(p.state, 'pending');
  const n = await rotate(x, acc, p); assert.equal(n.status, 200); const p2 = x.machine(n, { fp: p.fp }); await p2.start(); assert.equal(p2.state, 'pending'); assert.equal((await a.on('POST', '/sessions', { items: [] })).status, 200, 'le compte en service ne perd rien');
  await a.on('POST', '/account/device', { dev: v.dev, blocked: true }); assert.equal((await rotate(x, acc, v)).status, 403);
  // compte d'avant : ses machines passent, le nombre ne grandit pas
  const o = x.older(), m1 = x.machine(o), m2 = x.machine(o); x.known(o, m1); x.known(o, m2); await m1.start(); await m2.start();
  const k = await rotate(x, o, m1); assert.equal((await x.machine(k, { fp: m1.fp }).start()).status, 200); assert.equal((await x.machine(k, { fp: m2.fp }).start()).status, 200); assert.equal((await x.machine(k).start()).body.admin, true);
});

// ---------------------------------------------------------------- fin d'accès
test('fin d’accès : annoncée, lecture seule trente jours, puis fermée ; rien n’est effacé ; prolongée, tout repart', async t => {
  const sent = []; t.mock.method(globalThis, 'fetch', async (u, o) => { sent.push(JSON.parse(o.body).content); return new Response('ok'); });
  const x = server({ ...PRIV, ALERT_WEBHOOK: 'https://alerte.test/x' }), acc = await x.join((await x.invite({ kind: 'payant', months: 1 })).code), a = x.machine(acc, { fp: acc.fp }); await a.start();
  const put = () => a.on('POST', '/sessions', { items: [{ uid: 'sess-aaaa', data: { e: 'x' }, updatedAt: Date.now() }] }), end = d => x.env.DB.raw.exec(`UPDATE csm_accounts SET until = ${Date.now() + d * DAY}`);
  assert.equal((await put()).body.applied, 1); const acs = (await a.on()).body.access; assert.ok(acs.until > Date.now()); assert.equal(acs.readonly, false);
  end(-1); assert.equal((await a.on()).body.items.length, 1); assert.equal((await a.on()).body.access.readonly, true);
  const r = await put(); assert.equal(r.status, 403); assert.equal(r.body.readonly, true); assert.match(r.body.error, /lecture seule/);
  sent.length = 0; await x.sweep(); await x.sweep(); assert.equal(sent.filter(s => /lecture seule/.test(s)).length, 1, 'signalé une fois');
  end(-31); assert.equal((await a.on()).body.ended, true); assert.equal((await a.on('GET', '/account')).status, 200, 'page Mon compte ouverte');
  await x.sweep(); assert.ok(sent.some(s => /fermé/.test(s))); assert.equal(raw(x.env, 'SELECT * FROM csm_sessions').length, 1, 'rien d’effacé');
  assert.equal((await x.adm('access', { space: acc.space, until: Date.now() + 30 * DAY })).status, 200); assert.equal((await put()).status, 200);
  assert.equal((await x.adm('access', { space: acc.space, until: null })).status, 200); assert.equal((await a.on()).body.access ?? null, null);
});

// ---------------------------------------------------------------- effacement : machine reconnue
test('ordre d’effacement : exige une machine reconnue dès que le compte a une clé ; couper reste possible au code seul', async () => {
  const x = server(), acc = x.older(), page = { authorization: 'Bearer ' + acc.key }, a = x.machine(acc, { v: '128' }), o = x.machine(acc, { v: '127' }); await a.start(); await o.start();
  const r = await x.send('POST', '/account/wipe', page, { dev: a.dev }); assert.equal(r.status, 403); assert.equal(r.body.fromMachine, true);
  assert.equal((await o.on('POST', '/wipe', { dev: a.dev })).status, 403); assert.equal(raw(x.env, 'SELECT * FROM csm_wipes').length, 0);
  assert.equal((await a.on('POST', '/wipe', { dev: o.dev })).status, 200, 'machine reconnue');
  assert.equal((await x.send('POST', '/account/device', page, { dev: a.dev, blocked: true })).status, 200, 'couper : toujours'); assert.equal((await a.on()).status, 403);
  const y = server(), n = y.older(), p = y.machine(n, { v: '127' }); await p.start(); assert.equal((await y.send('POST', '/account/wipe', { authorization: 'Bearer ' + n.key }, { dev: p.dev })).status, 200, 'compte sans aucune clé : comme avant');
});

test('approbation entre ses propres machines : le code, s’il est envoyé, est vérifié', async () => {
  const x = server(), acc = x.older(), [a, v, n] = [0, 0, 0].map(() => x.machine(acc)); await a.start(); await v.start(); await a.on('POST', '/account/device', { dev: v.dev, blocked: true }); await n.start(); assert.equal(n.state, 'pending');
  assert.equal((await a.on('POST', '/account/device-approve', { dev: n.dev, code: '0000-0000' })).status, 409); assert.equal((await a.on('POST', '/account/device-approve', { dev: n.dev })).status, 200);
});

test('alerte vers ntfy : texte simple, pas du JSON', async t => {
  const sent = []; t.mock.method(globalThis, 'fetch', async (u, o) => { sent.push(o); return new Response('ok'); });
  const x = server({ ...PRIV, ALERT_WEBHOOK: 'https://ntfy.exemple.test/sujet' }), acc = await x.join((await x.invite()).code); await x.machine(acc, { fp: acc.fp }).start(); sent.length = 0;
  await x.machine(acc, { name: 'Neuf' }).start(); const m = sent.find(o => /Neuf/.test(o.body)); assert.ok(m); assert.ok(!/^\{/.test(m.body)); assert.match(m.body, /approuver/); assert.equal(m.headers.title, 'Kalyxo');
});

// ---------------------------------------------------------------- revue de sécurité de la 3.129.0
const code = a => ({ authorization: 'Bearer ' + a.key }), put = m => m.on('POST', '/sessions', { items: [{ uid: 'sess-' + hex(3), data: { e: 'x' }, updatedAt: Date.now() }] });
const succ = async (x, acc, h) => { const n = { key: hex(32) }; n.space = sha(n.key); const r = await x.send('POST', '/spaces', h, { auth: n.space }); return { ...n, status: r.status, body: r.body }; };
const invited = async (x, o) => { const acc = await x.join((await x.invite(o)).code), a = x.machine(acc, { fp: acc.fp }); assert.equal((await a.start()).status, 200); return [acc, a]; };
const active = x => raw(x.env, `SELECT * FROM csm_accounts WHERE prev = '' AND replaced IS NULL AND gone IS NULL`).length;
const writers = async ms => { let n = 0; for (const m of ms) if ((await put(m)).status === 200) n++; return n; };
const slow = x => { const db = x.env.DB, w = s => ({ ...s, bind: (...a) => w(s.bind(...a)), ...Object.fromEntries(['first', 'all', 'run'].map(k => [k, async () => { await new Promise(r => setTimeout(r, Math.random() * 3)); return s[k](); }])) }); x.env.DB = { raw: db.raw, prepare: q => w(db.prepare(q)), batch: async l => { await new Promise(r => setTimeout(r, Math.random() * 3)); return db.batch(l); } }; };

test('SEC-1 : au plus un compte actif par invitation, en chaîne et en parallèle', async () => {
  const x = server(PRIV), [O, a] = await invited(x), live = [a];
  for (let i = 0; i < 3; i++) {
    const N = await succ(x, O, a.h()), nk = x.machine(N, { fp: O.fp }); await nk.ask();
    const M = await succ(x, N, nk.h()), m = x.machine(M, { fp: O.fp }), k = x.machine(N, { fp: O.fp }); await m.start(); await k.start(); live.push(m, nk, k);
  }
  assert.equal(await writers(live), 1); assert.equal(active(x), 1);
  for (let i = 0; i < 8; i++) {
    const y = server(PRIV), [P, b] = await invited(y); slow(y);
    const ns = (await Promise.all([0, 1, 2, 3].map(async () => { const n = await succ(y, P, b.h()), m = y.machine(n, { fp: P.fp }); if (n.status === 200) await m.start().catch(() => { }); return m; })));
    assert.ok(await writers([b, ...ns]) <= 1); assert.equal(active(y), 1);
  }
});

test('SEC-2 : le code seul ne met pas l’ancien compte en lecture seule ; journal et alerte ; remplacement annulable', async t => {
  const sent = []; t.mock.method(globalThis, 'fetch', async (u, o) => { sent.push(JSON.parse(o.body).content); return new Response('ok'); });
  const x = server({ ...PRIV, ALERT_WEBHOOK: 'https://alerte.test/x' });
  for (const [O, a] of [await invited(x), await (async () => { const o = x.older(), m = x.machine(o); x.known(o, m); await m.start(); return [o, m]; })()]) {
    const n = await succ(x, O, code(O)); assert.equal(n.status, 200);
    for (const [m, p, b] of [['GET', '/web-request'], ['GET', '/sessions'], ['POST', '/sessions', { items: [] }], ['GET', '/live'], ['GET', '/account']]) await x.send(m, p, code(n), b);
    assert.equal((await x.send('POST', '/sessions', code(n), { items: [] })).status, 426, 'pas de délai pour un espace créé sans machine reconnue');
    assert.equal((await x.machine(n, { v: '127' }).start()).status, 426); const thief = x.machine(n); await thief.start(); assert.equal(thief.state, 'pending');
    assert.equal((await put(a)).status, 200, 'la victime écrit encore'); assert.ok(sent.some(s => /changement de code/.test(s)));
  }
  // machine reconnue : bascule, journalisée ; l'administrateur peut revenir en arrière
  const [O, a] = await invited(x), N = await succ(x, O, a.h()), n = x.machine(N, { fp: O.fp }); await n.start(); assert.equal((await put(a)).status, 403);
  assert.ok(raw(x.env, 'SELECT action FROM csm_audit WHERE space = ?', O.space).some(l => /remplacé/.test(l.action)));
  assert.equal((await x.adm('replace-undo', { space: O.space })).status, 200); assert.equal((await put(a)).status, 200); assert.equal((await put(n)).status, 403);
  assert.equal((await x.adm('replace-undo', { space: O.space })).status, 409, 'rien à annuler');
});

test('SEC-3 : ancien code du propriétaire remplacé : plus aucun droit ; un seul compte propriétaire ; dépannage depuis l’administration', async () => {
  const x = server(PRIV), O = x.older(); x.env.OWNER_SPACE = O.space; const a = x.machine(O); x.known(O, a); await a.start();
  const N = await succ(x, O, a.h()), n = x.machine(N, { fp: a.fp }); assert.equal((await n.start()).status, 200); assert.equal((await x.machine(N).start()).status, 200, 'propriétaire');
  const t = x.machine(O); await t.start(); assert.equal(t.state, 'pending'); assert.equal((await put(a)).status, 403); assert.equal((await succ(x, O, t.h())).status, 409);
  const owners = async () => (await x.adm('spaces')).body.spaces.filter(s => s.account.owner).map(s => s.space); assert.deepEqual(await owners(), [N.space]);
  assert.equal((await n.on('GET', '/account')).body.owner, true); const other = x.older(); assert.equal((await x.machine(other).on('GET', '/account')).body.owner, undefined, 'dit au propriétaire seulement');
  assert.equal((await x.adm('replace-undo', { space: O.space })).status, 200); assert.deepEqual(await owners(), [O.space]); assert.equal((await put(a)).status, 200);
  x.env.OWNER_SPACE = hex(32); assert.deepEqual(await owners(), []);
  // demandé sans machine reconnue : le statut suit seulement si l'administrateur approuve la machine
  const y = server(PRIV), o = y.older(); y.env.OWNER_SPACE = o.space; await y.machine(o).start(); const m = await succ(y, o, code(o)), k = y.machine(m); await k.start(); assert.equal(k.state, 'pending');
  assert.equal((await y.approve(m, k)).status, 200); assert.equal((await k.on()).status, 200); assert.equal((await y.machine(m).start()).status, 200);
});

test('SEC-4 : au premier usage, le nouveau code prend les droits du moment ; inutilisé, il expire', async () => {
  const x = server(PRIV), [O, a] = await invited(x, { kind: 'payant', months: 12, machines: 3 }), N = await succ(x, O, a.h()), n = x.machine(N, { fp: O.fp });
  await x.adm('machines', { space: O.space, machines: 1 }); await x.adm('access', { space: O.space, until: Date.now() - 40 * DAY }); assert.equal((await n.start()).status, 403);
  await x.adm('access', { space: O.space, until: Date.now() + 90 * DAY }); await x.adm('block', { space: O.space, blocked: true }); assert.equal((await n.start()).body.blocked, true);
  await x.adm('block', { space: O.space, blocked: false }); assert.equal((await n.start()).status, 200); const b = x.machine(N); await b.start(); assert.equal(b.state, 'pending');
  assert.ok(raw(x.env, 'SELECT until FROM csm_accounts WHERE space = ?', N.space)[0].until > Date.now() + 80 * DAY);
  const y = server(PRIV), [P, c] = await invited(y), M = await succ(y, P, c.h()); y.env.DB.raw.exec(`UPDATE csm_accounts SET hold = hold - ${2 * 3600e3} WHERE space = '${M.space}'`);
  assert.notEqual((await y.machine(M, { fp: P.fp }).start()).status, 200); assert.equal((await put(c)).status, 200); await y.sweep(); assert.equal(raw(y.env, 'SELECT * FROM csm_spaces WHERE space = ?', M.space).length, 0);
});

test('SEC-5 : suppression pour changer de code : rien n’est effacé si le nouvel espace n’existe plus', async () => {
  globalThis.fetch = async () => new Response('<ListBucketResult></ListBucketResult>');
  for (const vars of [PRIV, {}]) {
    const x = server(vars), O = x.older(), a = x.machine(O); await a.start(); await put(a); const del = next => a.on('DELETE', '/space', { why: 'changement', next });
    const N1 = await succ(x, O, vars === PRIV ? a.h() : {}); if (vars === PRIV) await succ(x, O, a.h()); else x.env.DB.raw.exec(`DELETE FROM csm_spaces WHERE space = '${N1.space}'`);
    const r = await del(N1.space); assert.equal(r.status, 409); assert.equal(r.body.next, 'absent'); assert.equal(raw(x.env, 'SELECT * FROM csm_sessions').length, 1);
    if (vars === PRIV) assert.equal((await del(x.older().space)).status, 409, 'espace d’un autre');
    const N = await succ(x, O, vars === PRIV ? a.h() : {}); assert.equal((await del(N.space)).status, 200); assert.equal((await a.on()).status, 401); assert.equal((await x.machine(N, { fp: a.fp }).start()).status, 200);
  }
  const y = server(), o = y.older(); assert.equal((await y.send('DELETE', '/space', code(o), { why: 'changement' })).status, 200, 'ancienne version, sans next');
});

test('SEC-6 : identifiant d’une machine sans clé : clé donnée pendant le délai seulement, et toujours signalée', async () => {
  const x = server(PRIV), O = x.older(), a = x.machine(O), old = x.machine(O), dead = x.machine(O); for (const m of [a, old, dead]) x.known(O, m); await a.start(); assert.equal((await old.start()).status, 200);
  assert.equal(raw(x.env, `SELECT dev FROM csm_audit WHERE action LIKE 'clé donnée%'`).length, 2);
  x.env.DB.raw.exec(`UPDATE csm_server SET v = '${Date.now() - 60 * DAY}' WHERE k = 'since'`); const t = x.machine(O, { dev: dead.dev }); await t.start(); assert.equal(t.state, 'pending');
});

test('SEC-7 : essais ratés des autres : un bon code passe toujours, l’administrateur est prévenu', async t => {
  const sent = []; t.mock.method(globalThis, 'fetch', async (u, o) => { sent.push(JSON.parse(o.body).content); return new Response('ok'); });
  const x = server({ ...PRIV, ALERT_WEBHOOK: 'https://alerte.test/x' }), i = await x.invite(); await x.join('AAAA-AAAA-AAAA-AAAA'); x.env.DB.raw.exec(`UPDATE csm_rate SET n = 499 WHERE k = 'invitations'`);
  const no = await x.join('AAAA-AAAA-AAAA-AAAA'); assert.equal(no.status, 403); assert.ok(sent.some(s => /essais/.test(s))); assert.equal((await x.join(i.code)).status, 200); assert.equal((await x.join('AAAA-AAAA-AAAA-AAAA')).status, 403);
});

test('SEC-8 : dix demandes en attente au plus par compte ; une demande chassée se voit et revient', async () => {
  const x = server(PRIV), [O, a] = await invited(x), v = x.machine(O, { name: 'La vraie' }); await v.start(); let last;
  for (let i = 0; i < 20; i++) last = await x.send('POST', '/device', { ...code(O), 'x-csm-dev': hex(6), 'x-csm-fp': hex(32) }, {}, '10.0.0.7'); assert.equal(last.status, 429, 'demandes bornées par adresse'); assert.equal((await x.machine(O).ask()).status, 200, 'pas pour les autres');
  assert.equal((await v.on()).body.pending, true, 'une seule adresse ne chasse pas les autres'); for (let i = 0; i < 12; i++) await x.machine(O).ask();
  const s = await x.spaceOf(O.space); assert.equal(s.waiting.length, 10); assert.ok(s.dropped > 0, 'visible dans l’administration'); assert.ok(raw(x.env, `SELECT detail FROM csm_audit WHERE action = 'demande de machine retirée'`).some(l => /La vraie/.test(l.detail)));
  const r = await v.on(); assert.equal(r.body.deviceKey, 'refused', 'elle sait qu’elle doit redemander'); assert.equal((await a.on()).status, 200);
  const [B] = await invited(x), w = x.machine(B); await w.start(); assert.equal((await x.spaceOf(B.space)).waiting.length, 1);
});

test('SEC-9 : espace supprimé au code seul : le droit au compte reste, l’administrateur le rend une fois', async () => {
  globalThis.fetch = async () => new Response('<ListBucketResult></ListBucketResult>');
  const x = server(PRIV), [O, a] = await invited(x, { kind: 'payant', months: 6, machines: 2 }), until = raw(x.env, 'SELECT until FROM csm_accounts')[0].until, p = x.machine(O); await p.start();
  assert.equal((await x.send('DELETE', '/space', code(O))).status, 200); assert.equal((await a.on()).status, 401);
  const g = (await x.adm('invitations')).body.gone; assert.equal(g.length, 1); assert.equal(g[0].person, 'Alex');
  const r = await x.adm('account-restore', { space: O.space }); assert.equal(r.status, 200); assert.equal((await x.adm('account-restore', { space: O.space })).status, 409, 'une seule fois');
  const N = await x.join(r.body.code, { fp: O.fp }); assert.equal(N.status, 200); const row = raw(x.env, 'SELECT * FROM csm_accounts WHERE space = ?', N.space)[0]; assert.deepEqual([row.until, row.machines, row.kind], [until, 2, 'payant']); assert.equal(active(x), 1);
  const o = x.older(), m = x.machine(o); await m.start(); await m.on('POST', '/account/delete-space', { confirm: 'SUPPRIMER' }); const q = await x.adm('account-restore', { space: o.space }), M = await x.join(q.body.code); assert.equal(raw(x.env, 'SELECT kind FROM csm_accounts WHERE space = ?', M.space)[0].kind, 'existant');
});

test('SEC-9 : ancien espace supprimé pendant que la machine attend : approuvée plus tard, elle reprend le compte, une seule fois', async () => {
  globalThis.fetch = async () => new Response('<ListBucketResult></ListBucketResult>');
  const x = server(PRIV), [O] = await invited(x), N = await succ(x, O, code(O)), n = x.machine(N); await n.start(); assert.equal(n.state, 'pending');
  assert.equal((await x.send('DELETE', '/space', code(O), { why: 'changement', next: N.space })).status, 200); x.env.DB.raw.exec(`UPDATE csm_accounts SET hold = hold - ${5 * 3600e3} WHERE prev <> ''`); await x.sweep();
  assert.equal((await x.approve(N, n)).status, 200); assert.equal((await n.on()).status, 200); assert.equal(active(x), 1); assert.equal((await x.adm('account-restore', { space: O.space })).status, 409, 'droit déjà repris');
});

test('SEC-10 : place réservée et réinstallation en parallèle : jamais plus de machines que prévu', async () => {
  for (let k = 0; k < 15; k++) {
    const x = server(PRIV), O = await x.join((await x.invite()).code), ms = [x.machine(O, { fp: O.fp }), ...Array.from({ length: 6 }, () => x.machine(O))]; slow(x);
    await Promise.all(ms.map(m => m.ask())); assert.deepEqual(ms.map(m => m.state === 'ok'), [true, false, false, false, false, false, false]);
    const r = [0, 1].map(() => x.machine(O, { fp: O.fp })); await Promise.all(r.map(m => m.ask())); assert.equal(raw(x.env, `SELECT * FROM csm_device_keys WHERE state = 'ok' AND h <> ''`).length, 1);
  }
});

test('SEC-11 : machines plus vues depuis longtemps : pas de places libres après un changement de code', async () => {
  const x = server(PRIV), O = x.older(), a = x.machine(O); x.known(O, a); for (let i = 0; i < 8; i++) x.known(O, { dev: hex(6) }); await a.start();
  const N = await succ(x, O, a.h()), n = x.machine(N, { fp: a.fp }); assert.equal((await n.start()).status, 200); const m = x.machine(N); await m.start(); assert.equal(m.state, 'pending');
});

test('SEC-12 : secret du serveur mêlé aux empreintes ; ajouté, changé ou retiré, les machines restent reconnues', async () => {
  const x = server(PRIV), [O, a] = await invited(x), stored = () => raw(x.env, 'SELECT fp FROM csm_machines WHERE dev = ?', a.dev)[0].fp, plain = sha('csm-fp|' + a.fp); assert.equal(stored(), plain);
  for (const secret of ['un-secret-hors-de-la-base-1', 'un-autre-secret-hors-base-22', undefined]) { x.env.MACHINE_SECRET = secret; assert.equal((await a.on()).status, 200); assert.equal(stored() === plain, !secret); assert.ok(secret ? !stored().includes(plain.slice(0, 16)) : true); const c = x.machine(O, { dev: a.dev }); c.key = a.key; assert.equal((await c.on()).status, 403, 'copie toujours refusée'); }
  x.env.MACHINE_SECRET = 'un-secret-hors-de-la-base-1'; const fp = hex(32), id = sha('csm-fp|' + fp).slice(0, 16), i = await x.invite({ machine: id }); assert.ok(!JSON.stringify(raw(x.env, 'SELECT * FROM csm_invitations')).includes(id));
  assert.equal((await x.join(i.code)).status, 403); assert.equal((await x.join(i.code, { fp })).status, 200); await x.adm('machine-allow', { space: O.space, machine: id }); assert.equal((await x.machine(O, { fp }).start()).status, 200);
});

test('SEC-13 : compte fermé : ni salons ni rattrapage Google Drive', async () => {
  const x = server(PRIV), [O] = await invited(x, { kind: 'payant', months: 1 }), id = hex(16), k = hex(32); x.env.SALON = { idFromName: i => i, get: () => ({ fetch: async () => new Response('{"ok":true}') }) };
  x.env.DB.raw.exec(`INSERT INTO csm_salons (id, space, at) VALUES ('${id}', '${O.space}', 1); INSERT INTO csm_salon_meta (id, k, v) VALUES ('${id}', 'auth', '${sha(k)}')`);
  const s = () => x.send('GET', `/salon?id=${id}&m=0123456789abcdef`, { authorization: 'Bearer ' + k }); assert.notEqual((await s()).status, 403); x.env.DB.raw.exec(`UPDATE csm_accounts SET until = ${Date.now() - 31 * DAY}`); assert.equal((await s()).status, 403);
  const { closedSql } = S, q = `SELECT ${closedSql(x.env, `'${O.space}'`)} AS x`; assert.equal(raw(x.env, q)[0].x, 1); x.env.SIGNUP = 'open'; assert.equal(raw(x.env, `SELECT ${closedSql(x.env, `'${O.space}'`)} AS x`)[0].x, 0);
});

test('administration : écriture demandée par une autre page refusée ; derrière un relais TLS, acceptée si le navigateur la certifie', async () => {
  const x = server(PRIV), go = h => worker.fetch(new Request('http://s.test/admin/api/invite-revoke', { method: 'POST', headers: h, body: '{}' }), x.env, {}).then(r => r.status);
  for (const h of [{ origin: 'https://autre.test' }, { origin: 'http://s.test' }, { origin: 'null' }, { origin: 'https://s.test', 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) assert.equal(await go(h), 403, JSON.stringify(h));
  for (const h of [{}, { origin: 'https://s.test' }, { origin: 'http://s.test', 'sec-fetch-site': 'same-origin' }]) assert.equal(await go(h), 401, JSON.stringify(h));
});

// ---------------------------------------------------------------- contre-vérification
const S3 = on => { globalThis.fetch = async () => (on ? new Response('<ListBucketResult></ListBucketResult>') : new Response('ko', { status: 403 })); };
const change = (m, next) => m.on('DELETE', '/space', { why: 'changement', next }).catch(() => ({ status: 0 })), later = (x, s, ms) => x.env.DB.raw.exec(`UPDATE csm_accounts SET at = at - ${ms}, hold = hold - ${ms} WHERE space = '${s}'`);

test('NEW-1 : bascule faite, effacement échoué : le nouveau code se confirme et l’effacement se reprend', async () => {
  const x = server(PRIV), [O, a] = await invited(x), N = await succ(x, O, a.h()); S3(false); await change(a, N.space); S3(true);
  assert.equal((await x.send('POST', '/spaces', a.h(), { auth: N.space })).status, 200); assert.equal((await change(a, N.space)).status, 200); assert.equal((await x.machine(N, { fp: O.fp }).start()).status, 200); assert.equal(active(x), 1);
  const o = await succ(x, O, a.h()); assert.equal(o.status, 409); assert.equal(o.body.changed, true);
});

test('NEW-2 : code de secours confirmé seulement s’il a vraiment remplacé l’ancien, serveur ouvert compris', async () => {
  for (const vars of [PRIV, {}]) {
    S3(true); const x = server(vars), O = x.older(), a = x.machine(O); await a.start(); const h = () => (vars === PRIV ? a.h() : {}), B = await succ(x, O, h()), A = await succ(x, O, h()); assert.equal((await change(a, A.space)).status, 200);
    const ask = n => x.send('POST', '/spaces', a.h(), { auth: n.space }); assert.equal((await ask(A)).status, 200); const r = await ask(B); assert.equal(r.status, 409); assert.equal(r.body.changed, true); assert.match(r.body.error, /autre machine/);
  }
});

test('NEW-3 : espace approuvé, ou dont l’ancien compte est supprimé : gardé trente jours', async () => {
  S3(true); const x = server(PRIV), [O, a] = await invited(x), N = await succ(x, O, code(O)), n = x.machine(N); await n.start(); await x.send('POST', '/account/delete-space', code(O), { confirm: 'SUPPRIMER' });
  later(x, N.space, 2 * DAY); await x.sweep(); assert.equal((await x.approve(N, n)).status, 200); later(x, N.space, 20 * DAY); await x.sweep(); assert.equal((await n.on()).status, 200); assert.equal(active(x), 1); void a;
  const y = server(PRIV), [P, b] = await invited(y), M = await succ(y, P, code(P)), m = y.machine(M); await m.start(); await y.approve(M, m); later(y, M.space, 2 * DAY); await y.sweep(); assert.equal((await m.on()).status, 200); assert.equal((await put(b)).status, 403);
});

test('NEW-4 : invite, open, invite : le compte suit, rien n’est retiré', async () => {
  S3(true); const x = server(PRIV), [O, a] = await invited(x); x.env.SIGNUP = 'open'; const N = await succ(x, O, a.h()), n = x.machine(N, { fp: O.fp }); await n.start(); assert.equal((await put(n)).status, 200); later(x, N.space, 40 * DAY); await x.sweep(); x.env.SIGNUP = 'invite'; await x.sweep();
  assert.equal((await n.on()).body.items.length, 1); assert.equal((await put(n)).status, 200); assert.equal((await put(a)).status, 403); assert.equal(active(x), 1);
  // client 3.128 en serveur ouvert : le compte suivi suit aussi
  const y = server(PRIV), [P, b] = await invited(y); y.env.SIGNUP = 'open'; const M = await succ(y, P, {}); assert.equal((await change(b, M.space)).status, 200); const m = y.machine(M, { v: '128' }); await m.start(); y.env.SIGNUP = 'invite'; assert.equal((await m.on()).status, 200); assert.equal(raw(y.env, 'SELECT kind FROM csm_accounts WHERE space = ?', M.space)[0].kind, 'ami'); assert.equal(active(y), 1);
  // espace préparé contenant des données : jamais retiré
  const z = server(PRIV), [Q, c] = await invited(z), K = await succ(z, Q, c.h()); z.env.DB.raw.exec(`INSERT INTO csm_sessions (space, uid, data, updatedAt, rev) VALUES ('${K.space}', 'sess-aaaaaa', '{}', 1, 1)`); later(z, K.space, 400 * DAY); await z.sweep(); await succ(z, Q, c.h());
  assert.equal(raw(z.env, 'SELECT * FROM csm_spaces WHERE space = ?', K.space).length, 1); assert.equal(raw(z.env, 'SELECT * FROM csm_sessions WHERE space = ?', K.space).length, 1);
});

test('NEW-5 : gestes de l’administrateur : jamais deux comptes actifs', async () => {
  S3(true); const pair = async () => { const x = server(PRIV), [O, a] = await invited(x), N = await succ(x, O, a.h()), n = x.machine(N, { fp: O.fp }); await n.start(); return { x, O, a, N, n }; };
  let { x, O, a, N, n } = await pair(); assert.equal((await x.adm('replace-undo', { space: O.space })).status, 200); assert.equal((await x.adm('replace-undo', { space: N.space })).status, 409); assert.equal(await writers([a, n]), 1);
  ({ x, O, a, N, n } = await pair()); await n.on('POST', '/account/delete-space', { confirm: 'SUPPRIMER' }); assert.equal((await x.adm('replace-undo', { space: O.space })).status, 200); assert.equal((await x.adm('account-restore', { space: N.space })).status, 409);
  ({ x, O, a, N, n } = await pair()); await n.on('POST', '/account/delete-space', { confirm: 'SUPPRIMER' }); const r = await x.adm('account-restore', { space: N.space }); assert.equal(r.status, 200); assert.equal((await x.adm('replace-undo', { space: O.space })).status, 200); assert.equal((await x.join(r.body.code)).status, 403, 'code rendu annulé'); assert.equal(active(x), 1);
  ({ x, O, a, N, n } = await pair()); const M = await succ(x, N, n.h()), m = x.machine(M, { fp: O.fp }); await m.start(); await x.send('DELETE', '/space', code(N)); assert.equal((await x.adm('replace-undo', { space: O.space })).status, 200, 'maillon supprimé'); assert.equal(await writers([a, m]), 1);
});

test('NEW-6 : ancien secret donné : réservations et contrôle des copies tenus', async () => {
  const s1 = 'a'.repeat(32), s2 = 'b'.repeat(32), x = server({ ...PRIV, MACHINE_SECRET: s1 }), O = await x.join((await x.invite()).code), [Q, b] = await invited(x); Object.assign(x.env, { MACHINE_SECRET: s2, MACHINE_SECRET_OLD: s1 });
  assert.equal((await x.machine(O, { fp: O.fp }).start()).status, 200); const c = x.machine(Q, { dev: b.dev }); c.key = b.key; assert.equal((await c.on()).status, 403); assert.equal((await b.on()).status, 200);
});

test('NEW-7 : administration derrière un relais, navigateur sans Sec-Fetch-Site : adresse publique réglée, sinon message clair', async () => {
  const x = server(PRIV), go = async h => { const r = await worker.fetch(new Request('http://s.test/admin/api/invite-revoke', { method: 'POST', headers: h, body: '{}' }), x.env, {}); return [r.status, (await r.json()).error]; };
  assert.match((await go({ origin: 'http://s.test' }))[1], /PUBLIC_URL/); x.env.PUBLIC_URL = 'https://s.test/'; assert.equal((await go({ origin: 'http://s.test' }))[0], 401); assert.equal((await go({ origin: 'http://autre.test' }))[0], 403); assert.equal((await go({ origin: 'http://s.test', 'sec-fetch-site': 'cross-site' }))[0], 403);
});

test('NEW-8 : une demande non reconnue n’écarte pas celle d’une machine reconnue ; machines comptées à la suppression', async () => {
  S3(true); const x = server(PRIV), [O, a] = await invited(x), N = await succ(x, O, a.h()); assert.equal((await succ(x, O, code(O))).status, 409); assert.equal((await x.machine(N, { fp: O.fp }).start()).status, 200);
  const y = server(PRIV), P = y.older(), ms = [0, 0, 0].map(() => y.machine(P)); for (const m of ms) { y.known(P, m); await m.start(); } await ms[0].on('POST', '/account/delete-space', { confirm: 'SUPPRIMER' });
  const Z = await y.join((await y.adm('account-restore', { space: P.space })).body.code, { fp: ms[0].fp }); for (const m of ms) assert.equal((await y.machine(Z, { fp: m.fp }).start()).status, 200); assert.equal((await y.machine(Z).start()).status, 403);
});

test('SEC-3 : compte du propriétaire : une machine neuve synchronise, mais ne change pas le code et n’efface rien avant un accord', async () => {
  const setup = async () => { const x = server(PRIV), O = x.older(); x.env.OWNER_SPACE = O.space; const a = x.machine(O); x.known(O, a); await a.start(); const t = x.machine(O); assert.equal((await t.start()).status, 200); return { x, O, a, t }; };
  let { x, O, a, t } = await setup(); const T = await succ(x, O, t.h()), v = x.machine(T, { fp: t.fp }); await v.start(); assert.equal(v.state, 'pending'); assert.equal((await put(a)).status, 200);
  assert.equal((await t.on('POST', '/wipe', { dev: a.dev })).status, 403); assert.equal((await t.on('POST', '/account/device-approve', { dev: t.dev })).status, 403);
  const p = (await a.on('GET', '/wipe')).body.pending; assert.deepEqual(p.map(q => [q.dev, q.joined]), [[t.dev, true]]);
  ({ x, O, a, t } = await setup()); assert.equal((await a.on('POST', '/account/device-approve', { dev: t.dev })).status, 200); const N = await succ(x, O, t.h()); assert.equal((await x.machine(N, { fp: t.fp }).start()).status, 200); assert.equal((await a.on('GET', '/wipe')).body.pending.length, 0);
});

test('compte du propriétaire : une machine à confirmer le reste quand son empreinte change ou arrive après coup', async () => {
  const x = server(PRIV), O = x.older(); x.env.OWNER_SPACE = O.space; const a = x.machine(O); x.known(O, a); await a.start();
  const need = m => raw(x.env, 'SELECT need FROM csm_machines WHERE dev = ?', m.dev)[0]?.need;
  const refused = async m => { assert.equal((await m.on()).status, 200, 'synchronise'); assert.equal(need(m), 'neuve'); assert.equal((await m.on('POST', '/wipe', { dev: a.dev })).status, 403); };
  const t = x.machine(O); await t.start(); await refused(t); t.fp = hex(32); await refused(t);
  const w = x.machine(O), h = w.h(); delete h['x-csm-fp']; w.key = (await x.send('POST', '/device', h, {})).body.token; await refused(w);
  assert.equal((await a.on('POST', '/account/device-approve', { dev: t.dev })).status, 200); assert.equal(need(t), ''); t.fp = hex(32); assert.equal((await t.on()).status, 200); assert.equal(need(t), '', 'accord gardé');
});

test('demandes de machines : 50 lignes de journal par heure et par compte, demandes suivantes servies quand même', async () => {
  const x = server(PRIV), [O] = await invited(x); let last;
  for (let i = 0; i < 20; i++) for (let j = 0; j < 6; j++) last = await x.send('POST', '/device', { ...code(O), 'x-csm-dev': hex(6), 'x-csm-fp': hex(32) }, {}, `10.2.0.${i}`);
  assert.deepEqual([last.status, last.body.state], [200, 'pending']); assert.equal(raw(x.env, `SELECT * FROM csm_audit WHERE action = 'machine à approuver'`).length, 50);
});

test('SEC-8 : demandes venues de nombreuses adresses : la vraie machine peut toujours redemander', async () => {
  const x = server(PRIV), [O] = await invited(x), w = x.machine(O, { name: 'La vraie' }); await w.start();
  for (let i = 0; i < 30; i++) for (let j = 0; j < 12; j++) await x.send('POST', '/device', { ...code(O), 'x-csm-dev': hex(6), 'x-csm-fp': hex(32) }, {}, `10.1.0.${i}`);
  const r = await w.on(); if (r.body.deviceKey) { assert.equal(r.body.again, true); w.key = ''; w.dev = hex(6); } assert.equal((await w.start()).body.pending, true); for (let j = 0; j < 9; j++) await x.send('POST', '/device', { ...code(O), 'x-csm-dev': hex(6), 'x-csm-fp': hex(32) }, {}, '10.9.0.1');
  assert.equal((await w.on()).body.pending, true, 'une seule adresse ne la chasse pas'); assert.ok(raw(x.env, `SELECT * FROM csm_audit WHERE action = 'demande de machine retirée'`).length <= 60, 'journal borné');
});

// Suites aléatoires à graine fixe, réponses perdues et stockage en panne compris : un utilisateur honnête (même suite de gestes que
// l'app, lib/sync.js), un voleur qui a son code, et l'administrateur
test('propriété : jamais deux comptes actifs, jamais zéro pour un utilisateur honnête, jamais de session perdue', { timeout: 60000 }, async () => {
  let seed = 20261223; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = l => l[Math.floor(rnd() * l.length)];
  for (let k = 0; k < 120; k++) {
    S3(true); const x = server(PRIV), owner = k % 4 === 0; let O, a; if (owner) { O = x.older(); x.env.OWNER_SPACE = O.space; a = x.machine(O); x.known(O, a); await a.start(); } else [O, a] = await invited(x, { machines: k % 3 === 2 ? 3 : 1 });
    const trace = [], me = { acc: O, m: a, fp: a.fp, spare: null }, uids = new Set(), thief = [], spaces = [O];
    const net = async p => { const r = await p.catch(() => ({ status: 0, body: {} })); return rnd() < 0.2 ? { status: 0, body: {} } : r; }; // réponse perdue
    const write = async () => { const uid = 'mine-' + hex(4), r = await me.m.on('POST', '/sessions', { items: [{ uid, data: { e: 'x' }, updatedAt: Date.now() }] }); if (r.status === 200) uids.add(uid); return r; };
    // un nouvel espace reçoit tout ce que la machine a déjà
    const adopt = async acc => { me.acc = acc; me.spare = null; me.m = x.machine(acc, { fp: me.fp }); await me.m.start(); for (const uid of uids) await me.m.on('POST', '/sessions', { items: [{ uid, data: { e: 'x' }, updatedAt: Date.now() }] }); };
    const rotateMe = async (calm = false) => {
      const go = p => (calm ? p.catch(() => ({ status: 0, body: {} })) : net(p)), ask = n => go(x.send('POST', '/spaces', me.m.h(), { auth: n.space })), pull = await go(me.m.on()), dead = pull.status === 401;
      if (dead && !me.spare) return; if (!dead && pull.status !== 200) return;
      let n = me.spare; if (!n) { n = { key: hex(32) }; n.space = sha(n.key); const r = await ask(n); if (r.status !== 200) return; me.spare = n; }
      if (dead) { const r = await ask(n); if (r.status === 200) await adopt(n); return; }
      const r = await go(me.m.on('DELETE', '/space', { why: 'changement', next: n.space }));
      if (r.status === 200 || (r.status === 401 && (await ask(n)).status === 200)) return adopt(n);
      if (r.status === 409) { const o = { key: hex(32) }; o.space = sha(o.key); if ((await ask(o)).status === 200) me.spare = o; }
    };
    for (let s = 0; s < 12; s++) {
      const op = Math.floor(rnd() * 9); trace.push(op);
      if (op < 2) await write(); else if (op < 5) { S3(rnd() > 0.25); await rotateMe(); S3(true); }
      else if (op === 5) { const from = pick([me.acc, ...thief]), n = { key: hex(32) }; n.space = sha(n.key); if ((await x.send('POST', '/spaces', code(from), { auth: n.space })).status === 200) { thief.push(n); spaces.push(n); } }
      else if (op === 6 && (owner || k % 3 !== 2)) { const t = x.machine(pick([me.acc, ...thief])); await t.start(); if (rnd() < 0.5) await succ(x, me.acc, t.h()); await put(t); await t.on('POST', '/wipe', { dev: me.m.dev }); }
      else if (op === 7) { if (rnd() < 0.3) x.env.DB.raw.exec(`UPDATE csm_accounts SET hold = hold - ${2 * 3600e3} WHERE prev <> ''`); await x.sweep(); }
      else if (op === 8) { const l = raw(x.env, 'SELECT space FROM csm_accounts WHERE replaced IS NOT NULL'); if (l.length) await x.adm('replace-undo', { space: pick(l).space }); }
      const act = raw(x.env, `SELECT space FROM csm_accounts WHERE prev = '' AND replaced IS NULL AND gone IS NULL`).length, gone = raw(x.env, 'SELECT space FROM csm_accounts WHERE gone IS NOT NULL').length, bare = owner && raw(x.env, `SELECT s.space FROM csm_spaces s WHERE s.space = ? AND NOT EXISTS (SELECT 1 FROM csm_accounts a WHERE a.space = s.space)`, O.space).length;
      assert.equal(act + gone + (bare ? 1 : 0), 1, `suite ${k} : ${trace} ${JSON.stringify(raw(x.env, 'SELECT * FROM csm_accounts'))}`);
    }
    // réseau revenu : l'utilisateur retrouve l'écriture, au besoin après « Annuler le remplacement »
    for (let i = 0; i < 4 && (await write()).status !== 200; i++) { if (i > 1) await x.adm('replace-undo', { space: me.acc.space }); else await rotateMe(true); }
    assert.equal((await write()).status, 200, `suite ${k} : ${trace} bloqué`); const got = new Set((await me.m.on()).body.items.map(q => q.uid)); for (const u of uids) assert.ok(got.has(u), `suite ${k} : ${trace} session perdue`);
  }
});
