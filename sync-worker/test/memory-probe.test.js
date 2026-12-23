// Essai D-17 (chantier « mémoire IA centralisée ») : le Worker d'essai (test/memory-probe/), lancé sous wrangler dev,
// joint un service mémoire sur 127.0.0.1 et sert un MCP distant en Streamable HTTP (sans état, réponses JSON).
// Tant que cet essai ne passe pas, les routes /memory/* du vrai Worker ne sont pas écrites.
// Service : le vrai (memory-server/server.js, vecteurs factices, dossier temporaire), une fiche factice rangée avant.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const W = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const PORT = 9300 + Math.floor(Math.random() * 400);
const U = `http://127.0.0.1:${PORT}`;
const SPACE = 'ab'.repeat(32); // espace factice (hex 64)
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-probe-'));
const MEM_PORT = 9700 + Math.floor(Math.random() * 90), MEM = `http://127.0.0.1:${MEM_PORT}`;
const MARK = 'marqueur-secret-essai';
const SECRET = 'secret-factice-essai-memoire-0123456789abcdef'; // jamais un vrai secret
const sign = createRequire(import.meta.url)('../../memory-server/lib/sign.js');
let dev, svc;
const devLog = [], svcLog = [];
const ACCEPT = 'application/json, text/event-stream';
const rpc = async (body, accept = ACCEPT) => {
  const r = await fetch(U + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept }, body: JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, type: r.headers.get('content-type') || '', body: text ? JSON.parse(text) : null };
};

// vrai service mémoire, lancé comme en production (127.0.0.1 seulement)
async function startService() {
  const p = spawn(process.execPath, [path.join(DIR, '..', 'memory-server', 'server.js')], { env: { ...process.env, MEMORY_PORT: String(MEM_PORT), MEMORY_DATA: path.join(STATE, 'memoire'), MEMORY_SECRET: SECRET, CSM_SEMANTIC_FAKE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const st of [p.stdout, p.stderr]) st.on('data', d => svcLog.push(String(d)));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(MEM + '/health')).ok) break; } catch { }
    await new Promise(r => setTimeout(r, 100));
  }
  const card = { v: 1, id: 'fiche-essai-1', updated: Date.UTC(2026, 0, 10), project: 'p', machine: 'm', summary: { title: `Essai ${MARK}`, request: '', state: '', next: '' }, obs: [] };
  const body = JSON.stringify(card);
  const r = await fetch(MEM + '/items/fiche-essai-1', { method: 'PUT', headers: { 'content-type': 'application/json', ...sign.headers(SECRET, { method: 'PUT', path: '/items/fiche-essai-1', space: SPACE, body }) }, body });
  if (r.status !== 200) throw new Error('fiche factice non rangée : ' + r.status + '\n' + svcLog.join(''));
  return p;
}

before(async () => {
  svc = await startService();
  const memUrl = MEM;
  console.log(`# wrangler ${execFileSync(process.execPath, [W, '--version'], { cwd: DIR, encoding: 'utf8' }).trim()}, node ${process.version}, MEMORY_URL=${memUrl}`);
  dev = spawn(process.execPath, [W, 'dev', '--local', '-c', 'test/memory-probe/wrangler.toml', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', STATE,
    '--var', `MEMORY_URL:${memUrl}`, '--var', `MEMORY_SECRET:${SECRET}`, '--var', `MEMORY_PROBE_SPACE:${SPACE}`, '--show-interactive-dev-session=false'], { cwd: DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const st of [dev.stdout, dev.stderr]) st.on('data', d => devLog.push(String(d)));
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(U + '/health')).ok) return; } catch { }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler dev (essai mémoire) ne répond pas :\n' + devLog.join(''));
});
after(() => { dev?.kill(); if (svc && svc.exitCode === null) process.kill(svc.pid); try { fs.rmSync(STATE, { recursive: true, force: true }); } catch { } });

test('D-17 : initialize répond 200 en JSON', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'essai', version: '1' } } });
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/json/);
  assert.equal(r.body.id, 1);
  assert.ok(r.body.result.capabilities.tools, 'outils annoncés');
});

test('D-17 : notifications/initialized répond 202 sans corps', async () => {
  const r = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(r.status, 202);
  assert.equal(r.body, null);
});

test('D-17 : tools/list annonce « chercher »', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.result.tools.map(t => t.name), ['chercher']);
});

test('D-17 : tools/call relaie au service sur 127.0.0.1 et renvoie sa réponse', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: 'appel-7', method: 'tools/call', params: { name: 'chercher', arguments: { query: MARK, limit: 3 } } });
  assert.equal(r.status, 200);
  assert.equal(r.body.id, 'appel-7', 'id JSON-RPC rendu');
  assert.equal(r.body.result.isError, undefined, JSON.stringify(r.body));
  assert.deepEqual(r.body.result.structuredContent.results.map(h => h.id), ['fiche-essai-1'], 'fiche de l’espace trouvée');
  assert.match(svcLog.join(''), new RegExp(`\\[mémoire\\] POST search - ${SPACE.slice(0, 8)} \\d+/\\d+ 200`), 'service joint, espace relayé en en-tête');
});

test('D-17 : Accept incomplet → 406', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, 'application/json');
  assert.equal(r.status, 406);
});

test('D-17 : id JSON-RPC et méthode journalisés seulement s’ils sont courts et sûrs', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: `x ${MARK}\n[essai] faux`, method: `tools/list ${MARK}` });
  assert.equal(r.status, 200);
  assert.equal((await rpc({ jsonrpc: '2.0', id: 'appel-8', method: 'tools/list' })).status, 200);
  await new Promise(res => setTimeout(res, 300));
  const log = devLog.join('');
  assert.ok(!log.includes(MARK), 'ni id ni méthode du client recopiés');
  assert.match(log, /\[essai\] tools\/list id=appel-8/, 'id court journalisé');
  assert.match(log, /\[essai\] \? id=\?/, 'méthode et id inconnus remplacés');
});

test('D-17 : journaux du Worker et du service sans titre ni termes cherchés', async () => {
  await new Promise(r => setTimeout(r, 300));
  const log = devLog.join('');
  assert.match(log, /tools\/call chercher id=appel-7 octets=\d+\/\d+ statut=200/, 'appel journalisé (id, tailles)');
  assert.ok(!log.includes(MARK), 'Worker : termes et titres absents du journal');
  assert.ok(!svcLog.join('').includes(MARK), 'service : termes et titres absents du journal');
  assert.match(svcLog.join(''), /PUT items fiche-essai-1 /, 'service : id journalisé');
});
