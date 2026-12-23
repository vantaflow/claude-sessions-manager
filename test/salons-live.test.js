'use strict';
// Discussion entre deux utilisateurs avec le VRAI Worker de synchro (wrangler dev en local), deux Kalyxo et le faux claude :
// envois croisés, fichier, relais redémarré, départ. Demande les dépendances de sync-worker (npm --prefix sync-worker ci).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'sync-worker'), W = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-amis-')), STATE = path.join(TMP, 'relais');
const PORT = 21000 + Math.floor(Math.random() * 2000), U = `http://127.0.0.1:${PORT + 2}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, what) {
  let last; for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } }
  throw new Error(`délai dépassé : ${what} (${JSON.stringify(last)?.slice(0, 300)})`);
}
const stop = p => new Promise(r => { if (!p || p.exitCode !== null) return r(); p.once('exit', r); p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 5000).unref(); });

let relay = null, A, B;
async function startRelay() {
  relay = spawn(process.execPath, [W, 'dev', '--local', '--port', String(PORT + 2), '--ip', '127.0.0.1', '--persist-to', STATE, '--var', 'STORE:do', '--var', 'GDRIVE_CLIENT_ID:', '--show-interactive-dev-session=false'], { cwd: DIR, stdio: 'ignore' });
  await until(async () => (await fetch(U + '/health')).ok, 60000, 'relais prêt');
}
async function kalyxo(name, n) {
  const base = path.join(TMP, name), dirs = { home: path.join(base, 'home'), data: path.join(base, 'data'), work: path.join(base, 'work') };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  const env = {
    ...process.env, CSM_PORT: String(PORT + n), CSM_DATA: dirs.data, HOME: dirs.home, USERPROFILE: dirs.home, CSM_SECRETS_FILE_ONLY: '1', CSM_HARDWARE_FILE: path.join(base, 'materiel.txt'), CSM_SYNC_INTERVAL: '1500',
    CSM_MEM_DB: path.join(base, 'mem.db'), CSM_NO_PLUGIN_INSTALL: '1', CSM_NO_RTK: '1', CSM_SEMANTIC_FAKE: '1', CSM_WIPE_DEPS: path.join(__dirname, 'fake-wipe-deps.js'), CSM_WIPE_LOG: path.join(base, 'effacement.jsonl'),
    CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"`, CSM_SALON_PER_HOUR: '100', CSM_SALON_PING: '1000', CSM_SALON_LEAVE: '1500',
  };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|AZURE_|SYSTEM_ACCESSTOKEN)/.test(k)) delete env[k];
  const url = `http://127.0.0.1:${PORT + n}`, K = { dirs, proc: null };
  K.start = async () => { K.proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: 'ignore' }); await until(async () => (await fetch(url + '/')).status === 200, 20000, name + ' prêt'); };
  K.raw = async (method, p, body, headers = {}) => {
    const bin = Buffer.isBuffer(body);
    const r = await fetch(url + p, { method, headers: { 'X-CSM-Token': fs.readFileSync(path.join(dirs.data, 'token'), 'utf8').trim(), 'content-type': bin ? 'application/octet-stream' : 'application/json', ...headers }, body: bin || body === undefined ? body : JSON.stringify(body) });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { } return { status: r.status, body: j, text };
  };
  K.api = async (...a) => { const r = await K.raw(...a); assert.ok(r.status < 400, `${name} ${a[0]} ${a[1]} → ${r.status} ${r.text.slice(0, 300)}`); return r.body; };
  K.salon = async () => (await K.api('GET', '/api/salons')).list[0];
  K.log = async () => (await K.api('GET', `/api/salons/${(await K.salon()).id}/feed`)).log;
  K.say = (message, extra = {}) => K.raw('POST', '/api/salons/send', { message, ...extra }, { 'X-CSM-From': K.sess });
  await K.start();
  await K.api('PUT', '/api/settings', { friendMessages: true });
  await K.api('PUT', '/api/salons/identity', { name });
  K.sess = (await K.api('POST', '/api/sessions', { cwd: dirs.work, name: 'projet-' + name })).id;
  return K;
}

before(async () => {
  execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--file', 'schema.sql'], { cwd: DIR, stdio: 'ignore' });
  await startRelay();
  [A, B] = await Promise.all([kalyxo('Alex', 0), kalyxo('Karim', 1)]);
});
after(async () => { await Promise.all([stop(A?.proc), stop(B?.proc), stop(relay)]); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); });

test('discussion entre amis avec le vrai relais : rien de perdu, rien en double', { timeout: 170000 }, async () => {
  for (const K of [A, B]) await K.api('PUT', '/api/settings', { syncServer: U });
  await A.api('PUT', '/api/settings', { syncCode: (await A.api('POST', '/api/sync/code', {})).code, syncMachine: 'essai' }); // l'invité, lui, n'a pas besoin de compte
  const inv = await A.api('POST', '/api/salons', { name: 'Contact', sessionIds: [A.sess] });
  assert.match(inv.short, /^\w{4}-\w{4}$/, 'code court');
  await B.api('POST', '/api/salons/join', { code: inv.short, sessionIds: [B.sess] });
  await until(async () => (await A.salon()).peer?.joined, 15000, 'demande de contact');
  await A.api('POST', '/api/salons/contacts', { fp: (await B.api('GET', '/api/salons')).identity.fp });
  await until(async () => (await A.salon()).peer.sessions.length && (await B.salon()).peer.sessions.length, 20000, 'sessions partagées');
  await until(async () => (await A.salon()).peer.here && (await B.salon()).peer.here, 20000, 'présence des deux côtés');

  const received = async (K, re) => (await K.log()).filter(e => e.dir === 'in').map(e => e.text).filter(x => re.test(x)).sort();
  const names = (tag, n) => Array.from({ length: n }, (_, i) => `${tag}-${String(i).padStart(2, '0')}`);
  // les deux écrivent en même temps, en rafale
  const N = 12, sent = await Promise.all([...names('de-alex', N).map(x => A.say(x)), ...names('de-karim', N).map(x => B.say(x))]);
  assert.deepEqual(sent.map(r => r.status).filter(s => s !== 200), [], sent.find(r => r.status !== 200)?.text);
  await until(async () => (await received(B, /^de-alex/)).length >= N && (await received(A, /^de-karim/)).length >= N, 30000, 'rafales reçues');
  await sleep(1500);
  assert.deepEqual(await received(B, /^de-alex/), names('de-alex', N)); assert.deepEqual(await received(A, /^de-karim/), names('de-karim', N));
  await until(async () => (await A.log()).filter(e => e.dir === 'out' && /^de-alex/.test(e.text)).every(e => e.state === 'delivered'), 30000, 'accusés de réception');

  // fichier de 5 Mo : intact
  const file = crypto.randomBytes(5 * 1048576), id = (await A.salon()).id;
  assert.equal((await A.api('POST', `/api/salons/${id}/file?name=plan.bin`, file)).size, file.length);
  const offer = await until(async () => (await B.salon()).incoming[0], 20000, 'fichier proposé');
  const got = await B.api('POST', `/api/salons/${id}/files/${offer.f}`, { ok: true, dir: B.dirs.work });
  assert.ok(fs.readFileSync(got.path).equals(file), 'fichier intact');

  // relais arrêté : envoi refusé clairement ; redémarré : les deux se reconnectent seuls
  await stop(relay);
  const off = await A.say('pendant-la-panne'); assert.ok(off.status >= 500, `${off.status} ${off.text}`);
  await until(async () => !(await A.salon()).online, 15000, 'panne vue');
  await startRelay();
  await until(async () => (await A.salon()).online && (await B.salon()).online, 40000, 'reconnexion');
  assert.equal((await A.say('apres-la-panne')).status, 200);
  await until(async () => (await received(B, /^apres-la-panne$/)).length === 1, 20000, 'message après la panne');
  assert.equal((await received(B, /pendant-la-panne/)).length, 0, 'refusé : jamais reçu');

  // Kalyxo de Karim fermé : reçu à son retour, une fois
  await stop(B.proc);
  assert.equal((await A.say('karim-absent')).status, 200);
  await B.start();
  await until(async () => (await received(B, /^karim-absent$/)).length === 1, 25000, 'rattrapage');

  // Alex retire le contact : Karim le voit fermé, et ses envois sont refusés
  await A.api('DELETE', `/api/salons/${id}`);
  await until(async () => (await B.salon()).closed, 15000, 'contact fermé');
  assert.ok((await B.say('trop-tard')).status >= 400);
});
