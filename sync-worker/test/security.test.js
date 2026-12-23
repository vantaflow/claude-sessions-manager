// Contrôle d'accès du Worker , sur un vrai runtime local (wrangler dev, dossier temporaire) : clé
// propre à chaque machine, coupures, codes retirés, place, salons, backoffice, navigateurs. Les clients 3.127 (sans clé de
// machine, parfois sans en-tête du tout) gardent leur accès tant que rien n'est coupé ni effacé.
// CSM_TEST_DB=turso : métadonnées sur le faux serveur Turso ; CSM_TEST_CODE_SEUL=1 : backoffice au code TOTP seul.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WS from 'ws';
import { startTursoMock, openDb } from './turso-mock.mjs';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const W = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-securite-'));
const TURSO = process.env.CSM_TEST_DB === 'turso', CODE_ONLY = process.env.CSM_TEST_CODE_SEUL === '1';
const TFILE = path.join(STATE, 'turso.sqlite'), MiB = 1048576;
let dev, turso, tdb, PORT, U;
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const sha = s => crypto.createHash('sha256').update(s).digest('hex'), hex = n => crypto.randomBytes(n).toString('hex');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) { const v = await fn(); if (v) return v; } throw new Error('attente dépassée : ' + fn); };
const sql = cmd => TURSO ? (tdb || (tdb = openDb(TFILE))).prepare(cmd).all() : JSON.parse(execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--json', '--command', cmd], { cwd: DIR, encoding: 'utf8' }))[0].results;

// backoffice : codes TOTP à usage unique, donc un pas neuf à chaque connexion (trois pas valables à la fois)
const PASS = 'mot-de-passe-admin-test', TOTP = 'JBSWY3DPEHPK3PXP', SALT = 'a1b2c3d4e5f6a7b8';
const HASH = `pbkdf2$1000$${SALT}$${crypto.pbkdf2Sync(PASS, Buffer.from(SALT, 'hex'), 1000, 32, 'sha256').toString('hex')}`;
function totp(step) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', bits = [...TOTP].map(c => A.indexOf(c).toString(2).padStart(5, '0')).join('');
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))).update(msg).digest(), o = h[19] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
let lastStep = 0;
async function freshCode() {
  const cur = () => Math.floor(Date.now() / 30000);
  lastStep = Math.max(lastStep + 1, cur() - 1);
  while (cur() + 1 < lastStep) await wait(500);
  return totp(lastStep);
}
const login = (code, { ip = '10.1.' + crypto.randomBytes(2).join('.'), password = CODE_ONLY ? undefined : PASS, cookie, remember } = {}) => fetch(U + '/admin/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ password, code, remember }) });
const cookies = r => r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('=')).join('; ');
let admCookie = '';
const adm = async (p, body, cookie) => {
  if (!cookie && !admCookie) { const r = await login(await freshCode()); assert.equal(r.status, 200, await r.text()); admCookie = cookies(r); }
  const r = await fetch(U + '/admin/api/' + p, { method: body ? 'POST' : 'GET', headers: { cookie: cookie || admCookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

async function space(ip = crypto.randomBytes(4).join('.')) {
  const key = hex(32), auth = sha(key);
  const r = await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ auth }) });
  assert.equal(r.status, 200, 'espace créé');
  const H = { authorization: 'Bearer ' + key };
  const call = async (method, p, body, headers = {}) => {
    const bin = Buffer.isBuffer(body), res = await fetch(U + p, { method, headers: { ...H, 'content-type': bin ? 'application/octet-stream' : 'application/json', ...headers }, body: bin ? body : body && JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
  // machine d'une version à jour : clé demandée une fois, puis envoyée avec chaque requête
  const machine = async (id = hex(6), name = 'Machine ' + id.slice(0, 4)) => {
    const h = { 'x-csm-dev': id, 'x-csm-machine': encodeURIComponent(name), 'x-csm-version': '3.128.0' };
    const r1 = await call('POST', '/device', {}, h);
    if (r1.body?.token) h['x-csm-dev-key'] = r1.body.token;
    if (r1.body?.state === 'ok') assert.equal((await call('GET', '/usage', undefined, h)).status, 200);
    return { id, h, first: r1, j: (m, p, b) => call(m, p, b, h) };
  };
  // machine en 3.127 : nom et version, pas de clé
  const old = (id = hex(6)) => { const h = { 'x-csm-dev': id, 'x-csm-machine': 'Ancienne', 'x-csm-version': '3.127.7' }; return { id, h, j: (m, p, b) => call(m, p, b, h) }; };
  return { key, auth, H, j: call, machine, old, acc: (p, b) => call(b ? 'POST' : 'GET', '/account' + p, b) };
}
function socket(p, headers = {}) {
  return new Promise((res, rej) => {
    const ws = new WS(U.replace('http', 'ws') + p, { headers }), o = { ws, got: [], code: 0 }; // même client que l'app
    // trame de fermeture reçue : l'événement « close » attend la fin de la connexion TCP (jusqu'à 10 s sous wrangler dev)
    ws.on('message', d => o.got.push(String(d))); ws.on('close', c => { o.code ||= c || 1; });
    ws.once('open', () => ws._receiver.on('conclude', c => { o.code = c || 1; }));
    ws.on('open', () => res(o)); ws.on('error', rej);
  });
}
const upgrade = (p, headers = {}) => new Promise((res, rej) => {
  const rq = http.request(U + p, { headers: { ...headers, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': crypto.randomBytes(16).toString('base64') } });
  rq.on('upgrade', (r, s) => { s.destroy(); res(101); }); rq.on('response', r => { r.resume(); res(r.statusCode); }); rq.on('error', rej); rq.end();
});
const link = async (s, id, headers) => {
  const w = hex(16), proof = crypto.randomBytes(32);
  assert.equal((await s.j('PUT', '/web-access', { w, dev: id, salt: 'c2Vs', iter: 600000, verifier: crypto.createHash('sha256').update(proof).digest('hex'), envelope: 'ZW52' }, headers)).status, 200);
  const unlock = (p = proof.toString('hex'), ip = '10.2.0.1') => fetch(U + '/web/unlock', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ w, proof: p }) });
  return { w, unlock };
};
async function salon(s, headers) {
  const token = hex(32), r = await s.j('POST', '/salons', { auth: sha(token) }, headers), H = { authorization: 'Bearer ' + token };
  return { ...r, id: r.body?.id, H, send: d => fetch(`${U}/salon/send?id=${r.body.id}&m=0123456789abcdef`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ d }) }),
    put: (n, body, h = H, f = 'a'.repeat(32)) => fetch(`${U}/salon/file?id=${r.body.id}&m=0123456789abcdef&f=${f}&n=${n}`, { method: 'PUT', headers: h, body, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) }) };
}

before(async () => {
  execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--file', 'schema.sql'], { cwd: DIR, stdio: 'ignore' });
  PORT = await freePort(); U = `http://127.0.0.1:${PORT}`;
  const vars = ['RELAY_STALE_MS:60000', 'STORE:do', 'GDRIVE_CLIENT_ID:', `ADMIN_TOTP:${TOTP}`, 'SPACE_MAX_MB:8', 'TOTAL_MAX_MB:400'];
  if (!CODE_ONLY) vars.push(`ADMIN_PASSWORD_HASH:${HASH}`);
  if (TURSO) { const d = openDb(TFILE); d.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8')); d.close(); turso = await startTursoMock(TFILE, 'jeton-test'); vars.push(`TURSO_URL:http://127.0.0.1:${turso.port}`, 'TURSO_TOKEN:jeton-test'); }
  else vars.push('TURSO_URL:');
  dev = spawn(process.execPath, [W, 'dev', '--local', '--port', String(PORT), '--ip', '127.0.0.1', '--inspector-port', String(await freePort()), '--persist-to', STATE, '--test-scheduled', ...vars.flatMap(v => ['--var', v]), '--show-interactive-dev-session=false'], { cwd: DIR, stdio: process.env.CSM_TEST_LOG ? 'inherit' : 'ignore' });
  await until(() => { if (dev.exitCode !== null) throw new Error('wrangler dev arrêté : relancer avec CSM_TEST_LOG=1'); return fetch(U + '/health', { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false); }, 60000);
});
after(() => { dev?.kill(); turso?.close(); tdb?.close(); try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { } });

// ---------------------------------------------------------------- clé propre à chaque machine
test('client 3.127 : sans clé ni nouvel en-tête, tout marche tant que rien n’est coupé ni effacé', async () => {
  const s = await space(), a = s.old(), m = await s.machine();
  assert.equal((await a.j('POST', '/sessions', { items: [{ uid: 'sess-aaaa', data: { e: 'x' }, updatedAt: 1 }] })).body.applied, 1);
  assert.equal((await m.j('GET', '/sessions')).body.items.length, 1);
  assert.equal((await s.j('GET', '/sessions')).status, 200, 'sans aucun en-tête de machine (avant la 3.92, relais, page)');
  const live = await socket('/live', s.H), host = await socket(`/relay?role=host&dev=${a.id}`, s.H), pilot = await socket(`/relay?role=pilot&to=${a.id}&c=0011223344556677`, s.H);
  pilot.ws.send('trame'); await until(() => host.got.some(x => JSON.parse(x).d === 'trame'));
  const c = await salon(s); assert.equal(c.status, 200); assert.equal((await c.send('bonjour')).status, 200);
  assert.equal((await s.acc('')).status, 200); assert.equal((await s.acc('/device-name', { dev: a.id, name: 'Bureau' })).status, 200);
  assert.equal((await a.j('GET', '/wipe')).body.devices.find(d => d.dev === a.id).name, 'Bureau');
  const l = await link(s, a.id); assert.equal((await l.unlock()).status, 200);
  assert.deepEqual([live.code, host.code, pilot.code], [0, 0, 0]);
  for (const x of [live, host, pilot]) x.ws.close();
});

test('clé de machine : délivrée une fois, empreinte seule en base, redonnée seulement tant qu’elle n’a pas servi', async () => {
  const s = await space(), id = hex(6), h = { 'x-csm-dev': id };
  const r1 = await s.j('POST', '/device', {}, h), r2 = await s.j('POST', '/device', {}, h);
  assert.match(r1.body.token, /^[0-9a-f]{64}$/); assert.equal(r1.body.state, 'ok');
  assert.match(r2.body.token, /^[0-9a-f]{64}$/, 'réponse perdue : la machine redemande');
  assert.equal((await s.j('GET', '/usage', undefined, { ...h, 'x-csm-dev-key': r1.body.token })).status, 403, 'clé remplacée');
  assert.equal((await s.j('GET', '/usage', undefined, { ...h, 'x-csm-dev-key': r2.body.token })).status, 200);
  assert.equal((await s.j('POST', '/device', {}, h)).status, 409, 'identifiant pris');
  assert.deepEqual((await s.j('POST', '/device', {}, { ...h, 'x-csm-dev-key': r2.body.token })).body, { ok: true, state: 'ok' });
  const row = sql(`SELECT * FROM csm_device_keys WHERE space = '${s.auth}'`)[0];
  assert.equal(row.h, sha(r2.body.token)); assert.ok(!JSON.stringify(row).includes(r2.body.token));
  assert.equal((await s.j('POST', '/device', {})).status, 400, 'sans identifiant');
});

for (const how of ['coupure', 'effacement']) test(`${how} : en-tête retiré, changé ou emprunté, rien ne contourne plus`, async () => {
  const s = await space(), a = await s.machine(), b = await s.machine(), legacy = s.old();
  assert.equal((await legacy.j('GET', '/sessions')).status, 200); await wait(200);
  assert.equal((await (how === 'coupure' ? s.acc('/device', { dev: b.id, blocked: true }) : a.j('POST', '/wipe', { dev: b.id }))).status, 200);
  assert.equal((await b.j('GET', '/sessions')).status, how === 'coupure' ? 403 : 410);
  for (const [what, h] of [['sans en-tête', {}], ['identifiant neuf', { 'x-csm-dev': hex(6) }], ['identifiant d’une autre, sans clé', { 'x-csm-dev': a.id }], ['ancienne version', legacy.h]]) {
    for (const [m, p] of [['GET', '/sessions'], ['GET', '/transcripts'], ['GET', '/wipe'], ['GET', '/web-request']]) assert.equal((await s.j(m, p, undefined, h)).status, 426, `${what} : ${m} ${p}`);
  }
  assert.equal((await s.j('GET', '/sessions', undefined, { 'x-csm-dev': a.id, 'x-csm-dev-key': b.h['x-csm-dev-key'] })).status, 403, 'clé d’une autre machine');
  for (const p of ['/live', `/relay?role=host&dev=${a.id}`, `/relay?role=pilot&to=${a.id}&c=0011223344556677`]) assert.equal(await upgrade(p, s.H), 426, p);
  assert.equal((await a.j('GET', '/sessions')).status, 200, 'les autres machines à clé continuent');
  // annuler : jamais sans la clé d'une machine autorisée
  assert.equal((await s.j('DELETE', '/wipe/' + b.id)).status, 426);
  assert.equal((await s.acc('/device', { dev: b.id, blocked: false })).status, 403);
  assert.equal((await s.acc('/wipe', { dev: b.id, cancel: true })).status, 403);
  assert.equal((await s.acc('/forget', { dev: b.id })).status, 403);
  assert.equal((await b.j('POST', '/account/wipe', { dev: b.id, cancel: true })).status, how === 'coupure' ? 403 : 410);
  // machine inconnue : à approuver, par une machine autorisée seulement
  const n = await s.machine();
  assert.equal(n.first.body.state, 'pending');
  const refused = await n.j('GET', '/sessions'); assert.equal(refused.status, 403); assert.equal(refused.body.pending, true);
  assert.equal((await n.j('POST', '/account/device-approve', { dev: n.id })).status, 403, 'jamais par elle-même');
  assert.equal((await s.acc('/device-approve', { dev: n.id })).status, 403);
  assert.deepEqual((await s.acc('')).body.pending.map(x => x.dev), [n.id]);
  assert.equal((await a.j('POST', '/account/device-approve', { dev: n.id })).status, 200);
  assert.equal((await n.j('GET', '/sessions')).status, 200, 'approuvée');
  // levée par une machine autorisée : les anciennes versions reviennent
  assert.equal((await a.j('POST', how === 'coupure' ? '/account/device' : '/account/wipe', { dev: b.id, blocked: false, cancel: true })).status, 200);
  assert.equal((await b.j('GET', '/sessions')).status, 200); assert.equal((await legacy.j('GET', '/sessions')).status, 200); assert.equal((await s.j('GET', '/sessions')).status, 200);
});

test('compte sans machine à clé : la page Mon compte garde ses actions, la première machine connue mise à jour n’attend personne', async () => {
  const s = await space(), a = s.old(), b = s.old();
  for (const x of [a, b]) assert.equal((await x.j('GET', '/sessions')).status, 200);
  await wait(200);
  assert.equal((await s.acc('/device', { dev: b.id, blocked: true })).status, 200);
  assert.equal((await a.j('GET', '/sessions')).status, 426);
  assert.equal((await s.machine()).first.body.state, 'pending', 'inconnue : à approuver');
  const up = await s.machine(a.id); assert.equal(up.first.body.state, 'ok', 'machine connue, mise à jour');
  assert.equal((await up.j('POST', '/account/device', { dev: a.id, blocked: true })).status, 200); assert.equal((await s.acc('/device', { dev: a.id, blocked: false })).status, 200, 'coupée quand elle était la seule à clé : la page la rétablit');
  assert.equal((await s.acc('/device', { dev: b.id, blocked: false })).status, 200, 'coupée quand aucune n’avait de clé');
  const t = await space(), c = t.old(); await c.j('GET', '/sessions'); await wait(200);
  assert.equal((await t.acc('/device', { dev: c.id, blocked: true })).status, 200); assert.equal((await t.acc('/device', { dev: c.id, blocked: false })).status, 200);
});

for (const how of ['coupée', 'à effacer']) test(`machine perdue ${how} : couper d’abord les autres depuis la page, avec le code seul, ne la rétablit pas`, async () => {
  const s = await space(), mine = await s.machine(), lost = await s.machine();
  assert.equal((await (how === 'coupée' ? s.acc('/device', { dev: lost.id, blocked: true }) : mine.j('POST', '/wipe', { dev: lost.id }))).status, 200);
  // le voleur connaît le code : il coupe l'autre machine, recoupe la sienne, puis tente de la rétablir ou d'en faire entrer une neuve
  assert.equal((await s.acc('/device', { dev: mine.id, blocked: true })).status, 200);
  assert.equal((await s.acc(how === 'coupée' ? '/device' : '/wipe', { dev: lost.id, blocked: true })).status, how === 'coupée' ? 200 : 403);
  assert.equal((await s.acc('/device', { dev: lost.id, blocked: false })).status, 403);
  assert.equal((await s.acc('/wipe', { dev: lost.id, cancel: true })).status, 403);
  assert.equal((await s.acc('/forget', { dev: lost.id })).status, 403);
  const fresh = await s.machine(); assert.equal(fresh.first.body.state, 'pending');
  assert.equal((await s.acc('/device-approve', { dev: fresh.id })).status, 403);
  assert.ok([403, 410].includes((await lost.j('GET', '/sessions')).status)); assert.equal((await fresh.j('GET', '/sessions')).status, 403);
  // la machine du titulaire, coupée quand elle était seule, se rétablit depuis la page ; l'administrateur peut approuver
  assert.equal((await s.acc('/device', { dev: mine.id, blocked: false })).status, 200); assert.equal((await mine.j('GET', '/sessions')).status, 200);
  const code = (await adm('spaces')).body.spaces.find(x => x.space === s.auth).waiting.find(x => x.dev === fresh.id).code; assert.equal(code, (await fresh.j('GET', '/sessions')).body.code);
  assert.equal((await adm('device', { space: s.auth, dev: fresh.id, approve: true })).status, 409, 'code court exigé');
  assert.equal((await adm('device', { space: s.auth, dev: fresh.id, approve: true, code })).status, 200); assert.equal((await fresh.j('GET', '/sessions')).status, 200);
});

test('effacement confirmé : seulement un ordre en cours, machine toujours refusée ensuite, anciennes machines connues servies', async () => {
  const s = await space(), a = await s.machine(), b = await s.machine(), legacy = s.old();
  await legacy.j('GET', '/sessions'); await wait(200);
  assert.equal((await b.j('POST', '/wipe/done', {})).status, 409, 'aucun ordre');
  await a.j('POST', '/wipe', { dev: b.id });
  assert.equal((await s.j('POST', '/wipe/done', {}, { 'x-csm-dev': b.id })).status, 403, 'sans la clé de la machine');
  assert.equal((await b.j('POST', '/wipe/done', {})).status, 200);
  const r = await b.j('GET', '/sessions'); assert.equal(r.status, 403); assert.equal(r.body.wiped, true);
  assert.equal((await b.j('POST', '/device', {})).status, 403);
  assert.equal((await legacy.j('GET', '/sessions')).status, 426, 'compte à clés : une déclaration ne rouvre rien sans clé'); assert.equal(await upgrade('/live', s.H), 426);
  // compte sans aucune clé : l'ancienne version connue est de nouveau servie, temps réel compris
  const z = await space(), old = z.old(), gone = z.old(); for (const x of [old, gone]) await x.j('GET', '/sessions'); await wait(200);
  assert.equal((await z.acc('/wipe', { dev: gone.id })).status, 200); assert.equal((await old.j('GET', '/sessions')).status, 426); assert.equal((await gone.j('POST', '/wipe/done', {})).status, 200);
  assert.equal((await old.j('GET', '/sessions')).status, 200, 'plus d’ordre en cours : ancienne version connue servie'); assert.equal(await upgrade('/live', z.H), 101);
  assert.equal((await z.j('GET', '/sessions', undefined, { 'x-csm-dev': hex(6) })).status, 426);
  assert.equal((await s.j('GET', '/sessions', undefined, { 'x-csm-dev': hex(6) })).status, 426, 'inconnue sans clé');
  assert.equal((await s.j('GET', '/sessions', undefined, { 'x-csm-dev': a.id })).status, 426, 'identifiant d’une machine à clé, sans sa clé');
  assert.equal((await s.machine()).first.body.state, 'pending');
  assert.ok((await s.acc('')).body.log.some(l => l.action === 'effacement déclaré par la machine'));
  assert.equal((await a.j('POST', '/account/forget', { dev: b.id })).status, 200);
  assert.equal((await s.j('GET', '/sessions')).status, 200, 'réadmis : retour à l’état ordinaire');
});

test('effacement ordonné par l’administrateur : jamais annulé par l’espace ; « toutes les machines » comprend celles retirées de la liste', async () => {
  const s = await space(), a = await s.machine(), b = await s.machine(), gone = s.old();
  await gone.j('GET', '/sessions'); await wait(200);
  assert.equal((await adm('wipe', { space: s.auth, dev: b.id })).status, 200);
  assert.equal((await a.j('POST', '/account/wipe', { dev: b.id, cancel: true })).status, 403);
  assert.equal((await a.j('DELETE', '/wipe/' + b.id)).status, 403);
  assert.equal((await b.j('GET', '/sessions')).status, 410);
  assert.equal((await a.j('POST', '/account/forget', { dev: gone.id })).status, 200);
  assert.equal((await adm('wipe', { space: s.auth, dev: '*' })).body.devices, 3);
  assert.equal((await gone.j('GET', '/sessions')).status, 410); assert.equal((await a.j('GET', '/sessions')).status, 410);
});

// ---------------------------------------------------------------- coupures immédiates
test('coupure d’une machine : ses relais et son temps réel se ferment aussitôt, ceux des autres machines à clé restent', async () => {
  const s = await space(), a = await s.machine(), b = await s.machine(), c = await s.machine(), HA = { ...s.H, ...a.h }, HB = { ...s.H, ...b.h }, HC = { ...s.H, ...c.h };
  const hostA = await socket(`/relay?role=host&dev=${a.id}`, HA), hostB = await socket(`/relay?role=host&dev=${b.id}`, HB);
  assert.equal(await upgrade(`/relay?role=host&dev=${a.id}`, HB), 403, 'une machine ne se fait pas passer pour une autre');
  const good = await socket(`/relay?role=pilot&to=${a.id}&c=00000000000000a1`, HC), bad = await socket(`/relay?role=pilot&to=${a.id}&c=00000000000000b1`, HB), toB = await socket(`/relay?role=pilot&to=${b.id}&c=00000000000000c1`, HC);
  const liveB = await socket('/live', HB), liveC = await socket('/live', HC);
  assert.equal((await a.j('POST', '/account/device', { dev: b.id, blocked: true })).status, 200);
  await until(() => hostB.code && bad.code && toB.code && liveB.code);
  good.ws.send('encore'); await until(() => hostA.got.some(x => JSON.parse(x).d === 'encore'));
  assert.deepEqual([hostA.code, good.code, liveC.code], [0, 0, 0]);
  assert.equal(await upgrade(`/relay?role=pilot&to=${a.id}&c=00000000000000b2`, HB), 403);
  for (const x of [hostA, good, liveC]) x.ws.close();
});

for (const [how, act] of [['effacement', (s, a, b) => a.j('POST', '/wipe', { dev: b.id })], ['blocage de l’espace', s => s.acc('/block', { blocked: true })], ['suppression de l’espace', s => s.acc('/delete-space', { confirm: 'SUPPRIMER' })], ['changement de code', (s, a) => a.j('DELETE', '/space')]]) {
  test(`${how} : relais, pilotes web et temps réel fermés aussitôt`, async () => {
    const s = await space(), a = await s.machine(), b = await s.machine(), HB = { ...s.H, ...b.h };
    const { w, unlock } = await link(s, b.id, b.h);
    const host = await socket(`/relay?role=host&dev=${b.id}`, HB), live = await socket('/live', HB), t = await (await unlock()).json();
    const pilot = await socket(`/web/relay?w=${w}&c=00aa11bb22cc33dd&ticket=${t.ticket}`);
    assert.equal((await act(s, a, b)).status, 200);
    await until(() => host.code && live.code && pilot.code);
  });
}

test('accès web : refusé quand l’espace ou la machine est coupé, et ticket lié au lien et au mot de passe en vigueur', async () => {
  const s = await space(), a = await s.machine(), b = await s.machine(), { w, unlock } = await link(s, b.id, b.h);
  const host = await socket(`/relay?role=host&dev=${b.id}`, { ...s.H, ...b.h }), relay = (t, c) => upgrade(`/web/relay?w=${w}&c=${c}&ticket=${t}`);
  const t1 = (await (await unlock()).json()).ticket, t2 = (await (await unlock()).json()).ticket;
  assert.equal((await s.acc('/block', { blocked: true })).status, 200);
  assert.equal((await unlock()).status, 403, 'espace bloqué'); assert.equal(await relay(t1, '00aa11bb22cc3301'), 403);
  assert.equal((await s.acc('/block', { blocked: false })).status, 200);
  assert.equal((await a.j('POST', '/account/device', { dev: b.id, blocked: true })).status, 200);
  assert.equal((await unlock()).status, 403, 'machine coupée'); assert.equal(await relay(t2, '00aa11bb22cc3302'), 403);
  assert.equal((await a.j('POST', '/account/device', { dev: b.id, blocked: false })).status, 200);
  const host2 = await socket(`/relay?role=host&dev=${b.id}`, { ...s.H, ...b.h });
  const t3 = (await (await unlock()).json()).ticket, t4 = (await (await unlock()).json()).ticket;
  assert.equal(await relay(t3, '00aa11bb22cc3303'), 101, 'ordinaire : ouvert');
  await s.j('PUT', '/web-access', { w, dev: b.id, salt: 'c2Vs', iter: 600000, verifier: sha('autre'), envelope: 'ZW52' }, b.h);
  assert.equal(await relay(t4, '00aa11bb22cc3304'), 401, 'mot de passe changé depuis');
  for (const x of [host, host2]) x.ws.close();
});

test('accès web : les essais ratés d’une adresse ne bloquent pas les autres ; lien révoqué jamais repris par un autre espace', async () => {
  const s = await space(), id = hex(6), { w, unlock } = await link(s, id);
  for (let i = 0; i < 10; i++) assert.equal((await unlock(hex(32), '10.3.0.1')).status, 403);
  assert.equal((await unlock(undefined, '10.3.0.1')).status, 429); assert.equal((await unlock(undefined, '10.3.0.2')).status, 200);
  assert.equal((await s.acc('/web', { w })).status, 200);
  const put = x => x.j('PUT', '/web-access', { w, dev: id, salt: 'c2Vs', iter: 600000, verifier: sha('v'), envelope: 'ZW52' });
  assert.equal((await put(await space())).status, 409); assert.equal((await put(s)).status, 200, 'le même espace peut le reposer');
});

// ---------------------------------------------------------------- codes retirés, blocage de l'administrateur
for (const [how, end] of [['changé', s => s.j('DELETE', '/space')], ['supprimé', s => s.acc('/delete-space', { confirm: 'SUPPRIMER' })]]) test(`code ${how} : jamais réinscrit, ordre d’effacement en attente toujours transmis`, async () => {
  const s = await space(), a = await s.machine(), b = await s.machine(), extra = hex(32);
  sql("DELETE FROM csm_kv WHERE k LIKE 'ticket:%'"); assert.equal((await (await link(s, a.id, a.h)).unlock()).status, 200);
  sql(`INSERT INTO csm_auth (auth, space) VALUES ('${sha(extra)}', '${s.auth}')`); // seconde clé du même espace (rattachée avant la 3.8)
  await a.j('POST', '/wipe', { dev: b.id });
  assert.equal((await (how === 'changé' ? a.j('DELETE', '/space') : end(s))).status, 200);
  assert.equal((await a.j('GET', '/sessions')).status, 401);
  for (const auth of [s.auth, sha(extra)]) {
    const r = await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.4.0.' + (how === 'changé' ? 1 : 2) }, body: JSON.stringify({ auth }) });
    assert.equal(r.status, 409); assert.equal((await fetch(U + '/sessions', { headers: { authorization: 'Bearer ' + (auth === s.auth ? s.key : extra) } })).status, 401);
  }
  const w = await b.j('GET', '/sessions'); assert.equal(w.status, 410, 'machine perdue : effacée quand même'); assert.equal(w.body.wipe, true);
  assert.equal((await b.j('POST', '/wipe/done', {})).status, 200); assert.equal((await b.j('GET', '/sessions')).status, 401);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM csm_kv WHERE k LIKE 'ticket:%'`)[0].n, 0);
});

test('espace bloqué par l’administrateur : ni supprimé ni recréé par son utilisateur', async () => {
  const s = await space();
  assert.equal((await adm('label', { space: s.auth, label: 'Libellé privé' })).status, 200);
  assert.equal((await adm('block', { space: s.auth, blocked: true, reason: 'x' })).status, 200);
  assert.equal((await s.acc('/delete-space', { confirm: 'SUPPRIMER' })).status, 403);
  assert.equal((await s.j('DELETE', '/space')).status, 403); assert.equal((await s.acc('')).body.blocked.by, 'admin');
  assert.equal((await adm('block', { space: s.auth, blocked: false })).status, 200);
  assert.equal((await s.acc('/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  const row = sql(`SELECT detail FROM csm_audit WHERE space = '${s.auth}' AND action = 'espace supprimé'`)[0];
  assert.doesNotMatch(row.detail, /Libellé privé/, 'libellé de l’administrateur jamais dans le journal de l’espace');
});

test('changement de code : journalisé, salons suivis vers le nouvel espace ; suppression : salons fermés, invitations retirées', async () => {
  const s = await space(), n = await space(), c = await salon(s), h = sha(hex(8));
  assert.equal((await s.j('DELETE', '/space', { why: 'changement', next: n.auth })).status, 200);
  assert.ok(sql(`SELECT action FROM csm_audit WHERE space = '${s.auth}'`).some(r => r.action === 'espace effacé (changement de code)'));
  assert.equal((await c.send('toujours là')).status, 200); assert.equal((await n.acc('')).body.salons, 1);
  assert.equal((await n.j('POST', '/invites', { h, blob: 'b'.repeat(60) })).status, 200);
  const live = await socket(`/salon/live?id=${c.id}&m=0123456789abcdef`, c.H);
  assert.equal((await n.acc('/delete-space', { confirm: 'SUPPRIMER' })).status, 200);
  await until(() => live.code === 4410); assert.equal((await c.send('x')).status, 404);
  assert.equal((await fetch(`${U}/invites?h=${h}`, { headers: { 'cf-connecting-ip': '10.5.0.1' } })).status, 404);
});

test('création d’espaces : cinq par adresse et par jour, même en parallèle, même après suppression, IPv6 par /64', async () => {
  const mk = (auth, ip) => fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ auth }) }).then(r => r.status);
  const out = await Promise.all(Array.from({ length: 12 }, () => mk(sha(hex(8)), '10.6.0.1')));
  assert.equal(out.filter(x => x === 200).length, 5, out.join());
  for (let i = 0; i < 5; i++) { const key = hex(32); assert.equal(await mk(sha(key), `2001:db8:77::${i + 1}`), 200); await fetch(U + '/space', { method: 'DELETE', headers: { authorization: 'Bearer ' + key } }); }
  assert.equal(await mk(sha(hex(8)), '2001:db8:77::ffff'), 429);
  const flow = new ReadableStream({ start(c) { for (let i = 0; i < 200; i++) c.enqueue(new Uint8Array(1024)); c.close(); } });
  assert.equal((await fetch(U + '/spaces', { method: 'POST', headers: { 'cf-connecting-ip': '10.6.0.9' }, body: flow, duplex: 'half' })).status, 413);
});

// ---------------------------------------------------------------- place
test('place : suppressions sans données et plafonnées, lignes et fichiers de salons comptés, envois en parallèle', async () => {
  const s = await space('10.7.0.1'), big = 'x'.repeat(19000);
  const post = items => s.j('POST', '/sessions', { items });
  assert.equal((await post(Array.from({ length: 100 }, (_, i) => ({ uid: 'tombe-' + String(i).padStart(4, '0'), data: { big }, updatedAt: 1, deleted: true })))).status, 200);
  assert.equal(sql(`SELECT MAX(LENGTH(data)) AS n FROM csm_sessions WHERE space = '${s.auth}'`)[0].n, 2, 'aucune donnée gardée');
  assert.equal((await post(Array.from({ length: 200 }, (_, i) => ({ uid: 'ligne-' + String(i).padStart(4, '0'), data: { big }, updatedAt: 1 })))).status, 200);
  assert.ok((await s.j('GET', '/usage')).body.rows > 3.8e6, 'lignes annoncées');
  const put = (uid, v, n = 0) => s.j('PUT', `/transcripts/${uid}/${v.repeat(32)}/${n}`, crypto.randomBytes(MiB));
  const r = await Promise.all(Array.from({ length: 8 }, (_, i) => put('sess-par' + i, 'a')));
  assert.equal(r.filter(x => x.status === 200).length, 4, 'huit envois en parallèle, quatre places : ' + r.map(x => x.status));
  assert.ok(r.every(x => [200, 413].includes(x.status)));
  assert.equal((await post(Array.from({ length: 30 }, (_, i) => ({ uid: 'neuve-' + String(i).padStart(4, '0'), data: { big }, updatedAt: 1 })))).status, 413);
  assert.equal((await post([{ uid: 'ligne-0001', data: {}, updatedAt: 9, deleted: true }])).body.applied, 1, 'supprimer reste possible');
  const c = await salon(s); assert.equal((await c.put(0, crypto.randomBytes(MiB))).status, 507, 'fichier de salon compté dans l’espace');
  const t = await space('10.7.0.2'), d = await salon(t);
  // fichiers de salons : un tiers de la place au plus (8 Mo ici), pour que la synchro garde toujours le reste
  const e = await salon(t), mo = crypto.randomBytes(MiB), part = n => t.j('PUT', `/transcripts/sess-fic/${'a'.repeat(32)}/${n}`, mo);
  assert.deepEqual([(await d.put(0, mo)).status, (await e.put(0, mo)).status, (await d.put(1, mo)).status, (await e.put(1, mo)).status], [200, 200, 507, 507]);
  for (let i = 0; i < 6; i++) assert.equal((await part(i)).status, 200, 'synchro servie');
  assert.equal((await part(6)).status, 413, 'les fichiers en transit comptent');
});

test('place : suppressions simultanées décomptées une fois ; suppressions inconnues plafonnées', async () => {
  const s = await space('10.7.0.3'), used = () => sql(`SELECT bytes FROM csm_usage WHERE space = '${s.auth}'`)[0].bytes;
  for (const u of ['sess-un', 'sess-deux']) for (let i = 0; i < 3; i++) await s.j('PUT', `/transcripts/${u}/${'a'.repeat(32)}/${i}`, crypto.randomBytes(200000));
  assert.equal(used(), 1200000);
  await Promise.all(Array.from({ length: 8 }, (_, i) => s.j('POST', '/sessions', { items: [{ uid: 'sess-un', data: {}, updatedAt: i + 1, deleted: true }] })));
  assert.equal(used(), 600000);
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000) INSERT INTO csm_sessions (space, uid, data, updatedAt, deleted, origin, rev) SELECT '${s.auth}', 'plein-' || i, '{}', 1, 1, '', 100 + i FROM n`);
  assert.equal((await s.j('POST', '/sessions', { items: [{ uid: 'inconnue-1', data: {}, updatedAt: 1, deleted: true }, { uid: 'plein-7', data: {}, updatedAt: 5, deleted: true }] })).body.applied, 1);
});

test('réserve : les espaces récents ne prennent pas la place des comptes en place', async () => {
  const a = await space('10.8.0.1'), b = await space('10.8.0.1'), c = await space('10.8.0.2'), put = (s, n = 0) => s.j('PUT', `/transcripts/sess-res/${'a'.repeat(32)}/${n}`, crypto.randomBytes(MiB)), use = (s, mb) => sql(`INSERT OR REPLACE INTO csm_usage (space, bytes) VALUES ('${s.auth}', ${mb * MiB})`);
  use(a, 7.5); assert.equal((await put(b)).status, 507, 'une seule place par adresse'); assert.equal((await put(c)).status, 200);
  const full = sha('plein'); sql(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${full}', ${Date.now()}, '2:zz')`); use({ auth: full }, 200);
  assert.equal((await put(c, 1)).status, 507);
  sql(`UPDATE csm_spaces SET createdAt = 1 WHERE space = '${c.auth}'`); assert.equal((await put(c, 1)).status, 200, 'compte en place : réserve');
  sql(`DELETE FROM csm_spaces WHERE space = '${full}'`); sql(`DELETE FROM csm_usage WHERE space = '${full}'`);
});

// ---------------------------------------------------------------- salons
test('salons : nombre borné, suspendus avec leur espace, corps borné et clé vérifiée avant la lecture', async () => {
  const s = await space(), c = await salon(s), live = await socket(`/salon/live?id=${c.id}&m=fedcba9876543210`, c.H);
  const flow = n => new ReadableStream({ start(k) { for (let i = 0; i < n; i++) k.enqueue(new Uint8Array(65536)); k.close(); } });
  assert.equal((await c.put(0, flow(40))).status, 413, 'sans content-length'); assert.equal((await c.put(0, flow(40), { authorization: 'Bearer ' + hex(32) })).status, 401);
  assert.equal((await c.put(0, flow(2))).status, 200);
  const h = sha(hex(8)); assert.equal((await s.j('POST', '/invites', { h, blob: 'b'.repeat(60) })).status, 200);
  assert.equal((await adm('block', { space: s.auth, blocked: true })).status, 200);
  await until(() => live.code); assert.notEqual(live.code, 4410, 'suspendu, pas fermé');
  assert.equal((await c.send('x')).status, 403); assert.equal((await fetch(`${U}/salon/file?id=${c.id}&m=0123456789abcdef&f=${'a'.repeat(32)}&n=0`, { headers: c.H })).status, 403);
  assert.equal(await upgrade(`/salon/live?id=${c.id}&m=fedcba9876543210`, c.H), 403);
  assert.equal((await fetch(`${U}/invites?h=${h}`, { headers: { 'cf-connecting-ip': '10.5.0.2' } })).status, 404);
  assert.equal((await adm('block', { space: s.auth, blocked: false })).status, 200); assert.equal((await c.send('de retour')).status, 200);
  const out = []; for (let i = 0; i < 31; i++) out.push((await salon(s)).status);
  assert.equal(out.filter(x => x === 200).length, 29, '30 créations par jour'); assert.equal(out.at(-1), 429);
  const q = await space();
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100) INSERT INTO csm_salons (id, space, at) SELECT printf('%032x', i), '${q.auth}', 1 FROM n`);
  assert.equal((await salon(q)).status, 429, 'cent salons ouverts au plus');
});

// ---------------------------------------------------------------- navigateur resté connecté
test('« rester connecté » : le serveur garde la clé qui ouvre le code du navigateur, retirée avec une machine coupée ou effacée', async () => {
  const s = await space(), a = await s.machine(), b = await s.machine();
  const open = async () => { const r = await s.j('POST', '/account/session', {}); assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/); return { k: r.body.k, cookie: r.headers.get('set-cookie').split(';')[0] }; };
  const read = o => fetch(U + '/account/session', { headers: { cookie: o.cookie } });
  const x = await open(); assert.match(x.k, /^[0-9a-f]{64}$/); assert.equal((await (await read(x)).json()).k, x.k);
  assert.ok(!JSON.stringify(sql(`SELECT * FROM csm_browser_sessions WHERE space = '${s.auth}'`)).includes(x.cookie.split('=')[1]), 'empreinte seule du cookie');
  assert.equal((await fetch(U + '/account/session')).status, 404); assert.equal((await fetch(U + '/account/session', { method: 'POST' })).status, 401);
  assert.equal((await s.acc('')).body.browsers, 1);
  await s.acc('/device', { dev: b.id, blocked: true }); assert.equal((await read(x)).status, 404, 'machine coupée');
  await a.j('POST', '/account/device', { dev: b.id, blocked: false });
  const y = await open(); await a.j('POST', '/wipe', { dev: b.id }); assert.equal((await read(y)).status, 404, 'effacement demandé');
  const z = await open(); assert.equal((await fetch(U + '/account/session', { method: 'DELETE', headers: { cookie: z.cookie } })).status, 200); assert.equal((await read(z)).status, 404);
  const v = await open(); assert.equal((await s.acc('/browsers-close', {})).status, 200); assert.equal((await read(v)).status, 404);
});

// ---------------------------------------------------------------- backoffice
test('backoffice : essais comptés avant la vérification (en parallèle), code à usage unique, déconnexion réelle', async () => {
  sql('DELETE FROM csm_admin_tries');
  const r = (await Promise.all(Array.from({ length: 15 }, () => login('000000', { ip: '10.9.1.1' })))).map(x => x.status);
  assert.equal(r.filter(x => x === 401).length, 5, r.join()); assert.equal(r.filter(x => x === 429).length, 10);
  const code = await freshCode(), one = await login(code), again = await login(code);
  assert.deepEqual([one.status, again.status], [200, 401], 'même code refusé la seconde fois');
  const cookie = cookies(one); assert.equal((await adm('spaces', undefined, cookie)).status, 200);
  await fetch(U + '/admin/api/logout', { method: 'POST', headers: { cookie } });
  assert.equal((await adm('spaces', undefined, cookie)).status, 401, 'session fermée côté serveur');
});

test('backoffice : essais lents comptés dans la durée ; un navigateur déjà connu n’est pas bloqué par les échecs des autres', async () => {
  sql('DELETE FROM csm_admin_tries');
  const ok = await login(await freshCode()); assert.equal(ok.status, 200); const known = cookies(ok);
  const at = h => Date.now() - h * 3600e3, add = (ip, h, n) => sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n}) INSERT INTO csm_admin_tries (ip, at) SELECT '${ip}', ${at(h)} FROM n`);
  add('10.9.2.1', 5, 20); assert.equal((await login('000000', { ip: '10.9.2.1' })).status, 429, 'vingt échecs dans la journée depuis une adresse');
  if (CODE_ONLY) {
    for (let i = 0; i < 40; i++) add('10.9.3.' + i, 200, 5);
    assert.equal((await login(await freshCode(), { ip: '10.9.2.9' })).status, 429, 'code seul : 200 échecs en 30 jours');
  }
  add('10.9.4.1', 0.5, 25);
  assert.equal((await login('000000', { ip: '10.9.2.8' })).status, 429, 'limite commune');
  assert.equal((await login(await freshCode(), { ip: '10.9.2.8', cookie: known })).status, 200, 'navigateur connu');
  sql('DELETE FROM csm_admin_tries');
});
