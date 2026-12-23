// Serveur privé (SIGNUP=invite) sur un vrai runtime local (wrangler dev, dossier temporaire) : le parcours complet, avec D1 ou
// (CSM_TEST_DB=turso) le faux serveur Turso. Les règles une à une : signup.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTursoMock, openDb } from './turso-mock.mjs';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url))), W = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-invitation-')), TFILE = path.join(STATE, 'turso.sqlite'), TURSO = process.env.CSM_TEST_DB === 'turso';
const hex = n => crypto.randomBytes(n).toString('hex'), sha = v => crypto.createHash('sha256').update(v).digest('hex');
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
let dev, turso, U, cookie = '';
const send = async (method, p, h = {}, body) => { const r = await fetch(U + p, { method, headers: { 'content-type': 'application/json', ...h }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
const adm = (p, b) => send(b ? 'POST' : 'GET', '/admin/api/' + p, { cookie }, b);
function totp() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', bits = [...'JBSWY3DPEHPK3PXP'].map(c => A.indexOf(c).toString(2).padStart(5, '0')).join(''), msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))).update(msg).digest(), o = h[19] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
before(async () => {
  execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--file', 'schema.sql'], { cwd: DIR, stdio: 'ignore' });
  const port = await freePort(); U = `http://127.0.0.1:${port}`;
  const vars = ['STORE:do', 'GDRIVE_CLIENT_ID:', 'ADMIN_TOTP:JBSWY3DPEHPK3PXP', 'SIGNUP:invite', 'SIGNUP_CONTACT:contact@exemple.test'];
  if (TURSO) { const d = openDb(TFILE); d.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8')); d.close(); turso = await startTursoMock(TFILE, 'jeton-test'); vars.push(`TURSO_URL:http://127.0.0.1:${turso.port}`, 'TURSO_TOKEN:jeton-test'); } else vars.push('TURSO_URL:');
  dev = spawn(process.execPath, [W, 'dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(await freePort()), '--persist-to', STATE, '--test-scheduled', ...vars.flatMap(v => ['--var', v]), '--show-interactive-dev-session=false'], { cwd: DIR, stdio: process.env.CSM_TEST_LOG ? 'inherit' : 'ignore' });
  for (const end = Date.now() + 60000; ; await new Promise(r => setTimeout(r, 100))) { if (dev.exitCode !== null || Date.now() > end) throw new Error('wrangler dev arrêté ou trop lent'); if (await fetch(U + '/health', { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false)) break; }
});
after(() => { dev?.kill(); turso?.close(); fs.rmSync(STATE, { recursive: true, force: true }); });

test('serveur privé : invitation, machine de plus approuvée, changement de code, fin d’accès', async () => {
  assert.equal((await send('POST', '/spaces', {}, { auth: hex(32) })).status, 403);
  const info = (await send('GET', '/signup')).body; assert.deepEqual([info.mode, info.contact, info.salt.length], ['invite', 'contact@exemple.test', 64]);
  const r = await send('POST', '/admin/api/login', {}, { code: totp() }); assert.equal(r.status, 200); cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const invite = async () => (await adm('invite-create', { person: 'Alex', kind: 'payant', months: 3 })).body.code, code = await invite(), race = await invite(), fp = hex(32), k = hex(32);
  const tries = await Promise.all(Array.from({ length: 5 }, () => send('POST', '/spaces', { 'x-csm-fp': hex(32) }, { auth: sha(hex(32)), invite: race })));
  assert.deepEqual(tries.map(t => t.status).sort(), [200, 403, 403, 403, 403]);
  assert.equal((await send('POST', '/spaces', { 'x-csm-fp': fp }, { auth: sha(k), invite: code })).status, 200);
  const machine = (K, f) => { const m = { dev: hex(6), key: '' }; m.h = () => ({ authorization: 'Bearer ' + K, 'x-csm-dev': m.dev, 'x-csm-machine': 'Machine', 'x-csm-version': '3.129.0', 'x-csm-fp': f, 'x-csm-os': 'mac', ...(m.key ? { 'x-csm-dev-key': m.key } : {}) }); m.on = (a = 'GET', p = '/sessions', b) => send(a, p, m.h(), b); m.start = async () => { const q = await m.on('POST', '/device', {}); m.key = q.body.token; return m.on(); }; return m; };
  const a = machine(k, fp), b = machine(k, hex(32)); assert.equal((await a.start()).status, 200); const wait = await b.start(); assert.equal(wait.body.admin, true);
  const w = (await adm('spaces')).body.spaces.find(s => s.space === sha(k)).waiting[0]; assert.equal(w.code, wait.body.code);
  assert.equal((await adm('device', { space: sha(k), dev: b.dev, approve: true, code: w.code })).status, 200); assert.equal((await b.on()).status, 200);
  const next = hex(32); assert.equal((await a.on('POST', '/spaces', { auth: sha(next) })).status, 200); assert.equal((await a.on('DELETE', '/space', { why: 'changement', next: sha(next) })).status, 200);
  assert.equal((await a.on()).status, 401); for (const f of [a, b]) { const m = machine(next, f.h()['x-csm-fp']); assert.equal((await m.start()).status, 200); }
  const until = (await adm('spaces')).body.spaces.find(s => s.space === sha(next)).account.until; assert.ok(until > Date.now() + 80 * 864e5 && until < Date.now() + 100 * 864e5);
  assert.equal((await adm('access', { space: sha(next), until: Date.now() - 1000 })).status, 200); const c = machine(next, fp); await c.start();
  assert.equal((await c.on('POST', '/sessions', { items: [] })).status, 403); assert.equal((await c.on()).body.access.readonly, true);
  assert.equal((await fetch(U + '/__scheduled?cron=*/5+*+*+*+*')).status, 200); assert.ok((await adm('audit')).body.items.some(l => /lecture seule/.test(l.action)));
});
