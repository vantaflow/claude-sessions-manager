'use strict';
// Environment Intelligence (lib/envintel.js) : sondes sûres et catalogue de la machine (chantier p1a-socle, S-01)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const E = require('../lib/envintel');

const IS_WIN = process.platform === 'win32';
const tmp = name => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));
// faux exécutable qui affiche une ligne (vrai système)
function fakeTool(dir, name, line) {
  if (IS_WIN) { const f = path.join(dir, name + '.cmd'); fs.writeFileSync(f, `@echo ${line}\r\n`); return f; }
  const f = path.join(dir, name); fs.writeFileSync(f, `#!/bin/sh\necho "${line}"\n`); fs.chmodSync(f, 0o700); return f;
}
// fichier exécutable vide (présence seulement : run est simulé)
function touchExe(dir, name) { const f = path.join(dir, name); fs.writeFileSync(f, ''); fs.chmodSync(f, 0o700); return f; }
const allTools = m => Object.entries(m).filter(([k]) => k !== 'system').flatMap(([, s]) => Object.entries(s.tools));
const baseOpts = (dir, extra = {}) => ({ env: { PATH: dir }, home: tmp('envintel-home-'), systemDirs: [], toolsDir: null, exists: async () => false, ...extra });

test('envintel : parseVersion garde la version seule', () => {
  assert.equal(E.parseVersion('v1.2.3'), '1.2.3');
  assert.equal(E.parseVersion('openjdk version "21.0.2" 2024-01-16'), '21.0.2');
  assert.equal(E.parseVersion('go version go1.22.1 darwin/arm64'), '1.22.1');
  assert.equal(E.parseVersion('pip 24.0 from /Users/x/lib/python3.12/site-packages/pip (python 3.12)'), '24.0');
  assert.equal(E.parseVersion('Redis server v=7.2.4 sha=00000000:0'), '7.2.4');
  assert.equal(E.parseVersion('rien de lisible'), null);
  assert.equal(E.parseVersion(''), null);
});

test('envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15)', () => {
  assert.equal(E.safeCmdPath(String.raw`C:\Users\Élo\AppData\Roaming\npm\pnpm.cmd`), true);
  assert.equal(E.safeCmdPath(String.raw`C:\Program Files (x86)\x\y.cmd`), true);
  for (const bad of [String.raw`C:\a%b\x.cmd`, String.raw`C:\a&b\x.cmd`, String.raw`C:\a^b\x.cmd`, String.raw`C:\a!b\x.cmd`, 'C:\\"x\\y.cmd', String.raw`C:\RUNNER~1\x.cmd`]) {
    assert.equal(E.safeCmdPath(bad), false, bad);
  }
});

test('envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21)', () => {
  assert.ok(Object.isFrozen(E.CATALOG));
  assert.ok(E.CATALOG.length >= 25);
  for (const t of E.CATALOG) {
    assert.ok(Object.isFrozen(t) && Object.isFrozen(t.versionArgs) && Object.isFrozen(t.bins), t.id);
    for (const a of t.versionArgs) assert.match(a, /^[\w.?-]+$/, t.id);
    assert.ok(E.SECTIONS.includes(t.section), t.id);
  }
  assert.ok(!E.CATALOG.some(t => /sonar/i.test(t.id + t.bins.join())));
  for (const id of ['java', 'dotnet', 'maven', 'gradle']) assert.equal(E.CATALOG.find(t => t.id === id).timeoutMs, 10000, id);
  assert.equal(E.CATALOG.find(t => t.id === 'node').timeoutMs, 3000);
});

test('envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d\'abord (D-13)', () => {
  const a = tmp('envintel-a-'), home = tmp('envintel-home-'), tools = tmp('envintel-tools-');
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  const p = E.probePath({ env: { PATH: [a, a].join(':') }, platform: 'darwin', home, toolsDir: tools, systemDirs: [] }).split(':');
  assert.deepEqual(p, [a, path.join(home, '.local', 'bin'), tools]);
  const w = E.probePath({ env: { Path: String.raw`C:\a;C:\A` }, platform: 'win32', home: 'Z:\\inexistant', toolsDir: null, systemDirs: [] });
  assert.equal(w, String.raw`C:\a`);
});

test('envintel : recherche asynchrone d\'un programme (D-19)', async () => {
  const dir = tmp('envintel-find-');
  touchExe(dir, 'outil');
  fs.writeFileSync(path.join(dir, 'pasexec'), '');
  if (!IS_WIN) fs.chmodSync(path.join(dir, 'pasexec'), 0o600);
  if (!IS_WIN) {
    assert.deepEqual(await E.findBin('outil', { dirs: [dir], platform: process.platform, env: {} }), { file: path.join(dir, 'outil'), kind: 'exe' });
    assert.equal(await E.findBin('pasexec', { dirs: [dir], platform: process.platform, env: {} }), null);
  }
  fs.writeFileSync(path.join(dir, 'pnpm.cmd'), '');
  fs.writeFileSync(path.join(dir, 'sansext'), '');
  const w = await E.findBin('pnpm', { dirs: [dir], platform: 'win32', env: { PATHEXT: '.EXE;.CMD' } });
  assert.deepEqual(w, { file: path.join(dir, 'pnpm.cmd'), kind: 'cmd' });
  assert.equal(await E.findBin('sansext', { dirs: [dir], platform: 'win32', env: { PATHEXT: '.EXE;.CMD' } }), null);
});

test('envintel : exécution sans shell, délai, programme introuvable (D-2)', async () => {
  const ok = await E.defaultRun(process.execPath, ['-e', 'console.log(process.argv[1])', 'a;echo pwned'], { timeoutMs: 5000, env: process.env });
  assert.equal(ok.code, 0);
  assert.equal(ok.stdout.trim(), 'a;echo pwned');
  const t0 = Date.now();
  const slow = await E.defaultRun(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], { timeoutMs: 200, env: process.env });
  assert.equal(slow.timedOut, true);
  assert.ok(Date.now() - t0 < 2500);
  const none = await E.defaultRun(path.join(os.tmpdir(), 'nexiste-pas-' + Date.now()), [], { timeoutMs: 1000, env: process.env });
  assert.equal(none.spawnError, 'ENOENT');
});

test('envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1)', async () => {
  const dir = tmp('envintel-real-');
  fakeTool(dir, 'just', 'just 1.2.3');
  const m = await E.createEnvIntel(baseOpts(dir)).machine();
  assert.deepEqual(m.build.tools.just, { present: true, version: '1.2.3', status: 'ok' });
  assert.ok(m.system.cores >= 1 && m.system.ramTotalGb > 0 && m.system.os && m.system.arch);
  const text = JSON.stringify(m);
  assert.ok(!text.includes(dir) && !text.includes(os.homedir()));
  for (const [, t] of allTools(m)) assert.deepEqual(Object.keys(t).filter(k => !['present', 'version', 'status'].includes(k)), []);
});

test('envintel : absent, délai, erreur, exception, budget dépassé → jamais d\'erreur (critère 2, D-16)', async () => {
  const dir = tmp('envintel-status-');
  for (const b of ['node', 'git', 'make', 'java', 'npm']) touchExe(dir, b);
  const seen = {};
  const run = async (file, args, o) => {
    const b = path.basename(file); seen[b] = o.timeoutMs;
    if (b === 'git') return { timedOut: true };
    if (b === 'make') return { code: 1, stdout: 'v9.9.9' };
    if (b === 'npm') throw new Error('boum');
    return { code: 0, stdout: 'v1.0.0', stderr: '' };
  };
  const m = await E.createEnvIntel(baseOpts(dir, { run })).machine();
  assert.equal(m.build.tools.git.status, 'timeout');
  assert.deepEqual(m.build.tools.make, { present: true, status: 'error' });
  assert.equal(m.packages.tools.npm.status, 'error');
  assert.deepEqual(m.runtimes.tools.go, { present: false, status: 'absent' });
  assert.equal(m.runtimes.tools.node.status, 'ok');
  assert.equal(seen.java, 10000); assert.equal(seen.node, 3000);
  // budget : la sonde ne finit qu'à l'interruption
  let aborted = false;
  const hang = (file, args, o) => new Promise(res => o.signal.addEventListener('abort', () => { aborted = true; res({ timedOut: true }); }));
  const m2 = await E.createEnvIntel(baseOpts(dir, { run: hang, budgetMs: 50 })).machine();
  assert.ok(aborted);
  assert.equal(m2.runtimes.status, 'incomplete');
  assert.equal(m2.runtimes.tools.node.status, 'timeout');
  assert.equal(m2.containers.status, 'complete'); // rien à sonder (docker absent)
});

test('envintel : aucune valeur d\'environnement dans le rapport (critère 3)', async () => {
  const dir = tmp('envintel-piege-path-');
  fakeTool(dir, 'just', IS_WIN ? '%CSM_PIEGE_SECRET% just 2.0.1' : '$CSM_PIEGE_SECRET $0 just 2.0.1');
  const env = { PATH: dir, CSM_PIEGE_SECRET: 'piege-7f3a9c', ANTHROPIC_API_KEY: 'piege-cle-41b2', ...(IS_WIN ? { SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT } : {}) };
  const envs = [];
  const run = (file, args, o) => { envs.push(o.env); return E.defaultRun(file, args, o); };
  const m = await E.createEnvIntel(baseOpts(dir, { env, run })).machine();
  const text = JSON.stringify(m);
  assert.ok(!/piege/.test(text), text.slice(0, 200));
  assert.ok(!text.includes(dir));
  assert.ok(envs.length && envs.every(e => !('CSM_PIEGE_SECRET' in e) && !('ANTHROPIC_API_KEY' in e)));
  assert.equal(m.build.tools.just.version, '2.0.1');
});

test('envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4)', async () => {
  const dir = path.join(tmp('envintel-win-'), 'a%b&c');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'pnpm.cmd'), '');
  const calls = [];
  const run = async (file, args) => { calls.push([file, ...args].join(' ')); return { code: 0, stdout: 'v1.0.0' }; };
  const m = await E.createEnvIntel(baseOpts(dir, { platform: 'win32', env: { Path: dir, PATHEXT: '.EXE;.CMD', SystemRoot: String.raw`C:\Windows` }, run })).machine();
  assert.deepEqual(m.packages.tools.pnpm, { present: true, status: 'ok' });
  assert.ok(!calls.some(c => c.includes('a%b&c')), calls.join('\n'));
  const allowed = new Set(E.CATALOG.flatMap(t => t.versionArgs));
  for (const c of calls) for (const a of c.split(' ').slice(1)) assert.ok(allowed.has(a) || /^\/[dsc]$/.test(a) || a.startsWith('"'), a);
});

test('envintel : Windows réel, .cmd sûr exécuté par cmd.exe', { skip: !IS_WIN }, async () => {
  const dir = tmp('envintel-cmd-');
  fakeTool(dir, 'just', 'just 3.4.5');
  const m = await E.createEnvIntel(baseOpts(dir, { env: { Path: dir, PATHEXT: '.EXE;.CMD', SystemRoot: process.env.SystemRoot } })).machine();
  assert.deepEqual(m.build.tools.just, { present: true, version: '3.4.5', status: 'ok' });
});

test('envintel : au plus 8 sondes en même temps (critère 5)', async () => {
  const dir = tmp('envintel-par-');
  for (const b of new Set(E.CATALOG.flatMap(t => t.bins))) if (!b.includes('/')) touchExe(dir, b);
  let now = 0, max = 0;
  const run = async () => { now++; max = Math.max(max, now); await new Promise(r => setTimeout(r, 20)); now--; return { code: 0, stdout: 'v1.0.0' }; };
  await E.createEnvIntel(baseOpts(dir, { run })).machine();
  assert.ok(max <= 8 && max >= 2, String(max));
});

test('envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23)', async () => {
  const dir = tmp('envintel-nav-');
  const calls = [], asked = [];
  const run = async file => { calls.push(file); return { code: 0, stdout: 'v1.0.0' }; };
  const mac = await E.createEnvIntel(baseOpts(dir, { platform: 'darwin', run, exists: async p => { asked.push(p); return p === '/Applications/Google Chrome.app'; } })).machine();
  assert.deepEqual(mac.browsers.tools.chrome, { present: true, status: 'ok' });
  assert.equal(mac.browsers.tools.safari.present, false);
  assert.ok(!calls.some(f => /chrome/i.test(f)));
  asked.length = 0; calls.length = 0;
  const lin = await E.createEnvIntel(baseOpts(dir, { platform: 'linux', run, exists: async p => { asked.push(p); return false; } })).machine();
  assert.deepEqual(lin.browsers.tools.safari, { present: false, status: 'absent' });
  assert.deepEqual(lin.browsers.tools.safaridriver, { present: false, status: 'absent' });
  assert.ok(!asked.some(p => /safari/i.test(p)) && !calls.some(f => /safari/i.test(f)));
  const pf86 = String.raw`C:\Program Files (x86)`;
  const win = await E.createEnvIntel(baseOpts(dir, { platform: 'win32', run, env: { Path: dir, 'ProgramFiles(x86)': pf86 }, exists: async p => p === path.win32.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') })).machine();
  assert.deepEqual(win.browsers.tools.edge, { present: true, status: 'ok' });
});

test('envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande', async () => {
  const calls = [];
  const run = async file => { calls.push(file); return { code: 0, stdout: 'git version 2.39.0' }; };
  const m = await E.createEnvIntel({ env: { PATH: '/usr/bin' }, home: tmp('envintel-home-'), systemDirs: [], platform: 'darwin', run, exists: async () => false }).machine();
  assert.deepEqual(m.build.tools.git, { present: false, status: 'absent' });
  assert.ok(!calls.includes('/usr/bin/git'));
});

test('envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1)', async () => {
  const cwd = await E.defaultRun(process.execPath, ['-e', 'console.log(process.cwd())'], { timeoutMs: 5000, env: process.env });
  assert.match(path.basename(cwd.stdout.trim()), /^csm-envintel-/);
  assert.equal(fs.readdirSync(cwd.stdout.trim()).length, 0);
  assert.equal(E.probePath({ env: { PATH: ['.', 'node_modules/.bin'].join(':') }, platform: 'darwin', home: '/nexiste/pas', systemDirs: [] }), '');
  const dir = tmp('envintel-env-');
  touchExe(dir, 'go');
  let seen = null;
  await E.createEnvIntel(baseOpts(dir, { run: async (f, a, o) => { if (path.basename(f) === 'go') seen = o.env; return { code: 0, stdout: 'go1.22.0' }; } })).machine();
  assert.equal(seen.GOTOOLCHAIN, 'local');
  assert.equal(seen.COREPACK_ENABLE_NETWORK, '0');
});
