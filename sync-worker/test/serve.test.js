// Lanceur sans wrangler (serve.mjs) : démarre, sert, garde les données d'un démarrage à l'autre, déclenche la minuterie, s'arrête proprement.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url))), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-serve-')), PORT = 24000 + Math.floor(Math.random() * 1000), U = `http://127.0.0.1:${PORT}`;
const cfg = path.join(TMP, 'c.json'), sha = v => crypto.createHash('sha256').update(v).digest('hex');
async function up() {
  const p = spawn(process.execPath, ['serve.mjs', cfg], { cwd: DIR, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(U + '/health')).ok) return p; } catch { /* démarre */ } await new Promise(r => setTimeout(r, 250)); }
  p.kill('SIGKILL'); throw new Error('serveur pas prêt');
}
const down = p => new Promise(r => { if (p.exitCode !== null || p.signalCode) return r(p.exitCode ?? p.signalCode); p.once('exit', (c, s) => r(c ?? s)); p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 8000).unref(); });

test('serve.mjs : mêmes données qu’avec wrangler, gardées d’un démarrage à l’autre ; minuterie ; arrêt propre', { timeout: 90000 }, async () => {
  const wr = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), id = /database_id = "([^"]+)"/.exec(fs.readFileSync(path.join(DIR, 'wrangler.toml'), 'utf8'))[1];
  execFileSync(process.execPath, [wr, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', TMP, '--file', 'schema.sql'], { cwd: DIR, stdio: 'ignore' }); // base créée par wrangler
  fs.writeFileSync(cfg, JSON.stringify({ data: TMP, port: PORT, db: id, date: '2026-09-01', vars: { STORE: 'do', STORE_EPOCH: 'essai' } }));
  const key = crypto.randomBytes(32).toString('hex'), H = { authorization: 'Bearer ' + key }, body = crypto.randomBytes(300000), uid = 'essai' + crypto.randomBytes(6).toString('hex'), ver = crypto.randomBytes(16).toString('hex');
  let p = await up();
  try {
    assert.equal((await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: sha(key) }) })).status, 200);
    assert.equal((await fetch(`${U}/transcripts/${uid}/${ver}/0`, { method: 'PUT', headers: H, body })).status, 200);
    assert.equal((await fetch(`${U}/transcripts/${uid}`, { method: 'PUT', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ cid: 'c', ver, chunks: 1, size: body.length, updatedAt: Date.now(), origin: 'essai' }) })).status, 200);
    assert.equal(await (await fetch(U + '/__scheduled?cron=*/5+*+*+*+*')).text(), 'Ran scheduled event');
    assert.equal(await down(p), 0, 'arrêt propre'); p = await up();
    assert.ok(Buffer.from(await (await fetch(`${U}/transcripts/${uid}/${ver}/0`, { headers: H })).arrayBuffer()).equals(body), 'relu à l’identique');
  } finally { await down(p); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
});
