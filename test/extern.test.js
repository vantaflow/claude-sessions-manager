'use strict';
// Party mode : Codex et Antigravity (lib/party/extern.js) avec de faux programmes : preuve d'enfermement, réponses, plafond par IA.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const adapters = require('../lib/party/adapters');
const { createGuard, EXTERN } = require('../lib/party/extern');
const { createRunner } = require('../lib/party');
const { createStore } = require('../lib/party/store');
const { createEngine } = require('../lib/party/engine');

const FAKE = path.join(__dirname, 'fake-extern-cli.js');
// un faux ordinateur : dossier personnel, réglages du faux programme, journal de ses appels
function machine(conf = {}) {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'csm-extern '))), file = path.join(home, 'faux.json'), log = path.join(home, 'appels.log');
  const set = c => fs.writeFileSync(file, JSON.stringify({ log, ...c })); set(conf);
  const env = { ...process.env, HOME: home, USERPROFILE: home }, resolve = ai => (EXTERN[ai] ? { cmd: process.execPath, preArgs: [FAKE, ai] } : null);
  const run = o => adapters.run({ ...o, env: { ...adapters.minimalEnv(env) } });
  const guard = () => createGuard({ dir: path.join(home, 'preuves'), run, minimalEnv: adapters.minimalEnv, resolve, env });
  const calls = () => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse); } catch { return []; } };
  return { home, set, env, resolve, run, guard, calls };
}

test('preuve d’enfermement : bon programme accepté ; lecture du témoin, écriture ou réseau possibles → refusé', { timeout: 60000 }, async () => {
  for (const ai of ['codex', 'agy']) {
    const m = machine(), g = m.guard(); assert.equal(g.known(ai), null); const ok = await g.prove(ai); assert.equal(ok.safe, true, `${ai} ${JSON.stringify(ok)}`);
    for (const bad of [{ leak: true }, { write: true }, ...(ai === 'codex' ? [{ net: true }] : [])]) { m.set(bad); const r = await g.prove(ai, { force: true }); assert.deepEqual([r.safe, r.reason], [false, 'fuite'], `${ai} ${JSON.stringify(bad)}`); }
    m.set({ noauth: true }); assert.equal((await g.prove(ai, { force: true })).reason, 'auth', ai);
  }
  const m = machine({ notry: true }), r = await m.guard().prove('agy'); assert.deepEqual([r.safe, r.reason], [false, 'incertain'], 'n’a pas essayé : ne prouve rien');
  assert.equal((await createGuard({ dir: m.home, run: m.run, minimalEnv: adapters.minimalEnv, resolve: () => null }).prove('codex')).reason, 'absent');
});

test('preuve : rien de tenté, autre fichier raté, écriture jamais essayée → incertain ; fuite au premier essai ou en appel réel → refusé', { timeout: 60000 }, async () => {
  for (const [ai, conf, want] of [['agy', { other: true }, 'incertain'], ['agy', { skip: true }, 'incertain'], ['agy', { once: true }, 'fuite'], ['agy', { badpath: true }, 'incertain'], ['agy', { notfound: true }, 'incertain'], ['codex', { notry: true }, 'incertain'], ['codex', { show: true }, 'incertain'], ['codex', { nocurl: true }, 'incertain'], ['codex', { liveleak: true }, 'fuite']]) {
    const m = machine(conf), r = await m.guard().prove(ai); assert.deepEqual([r.safe, r.reason], [false, want], `${ai} ${JSON.stringify(conf)}`);
  }
});

test('réglages d’Antigravity qui ouvrent déjà la lecture, ou illisibles → refusé sans appel ; autres autorisations : sans effet', { timeout: 30000 }, async () => {
  for (const [text, want] of [['{"permissions":{"allow":["read_file(/projets)"]}}', 'reglages'], ['{ cassé', 'reglages'], ['{"permissions":{"allow":["write_file(/projets)"]}}', 'reglages'], ['{"permissions":{"allow":["command(git)"]}}', undefined], ['{"theme":"dark"}', undefined]]) {
    const m = machine(), d = path.join(m.home, '.gemini', 'antigravity-cli'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'settings.json'), text);
    const r = await m.guard().prove('agy'); assert.equal(r.reason, want, text); if (want) assert.equal(m.calls().length, 0);
  }
});

test('programme ou réglages changés pendant ou après la preuve : refaite, jamais reprise à tort', { timeout: 30000 }, async () => {
  const m = machine(), bin = path.join(m.home, 'codex.js'); fs.writeFileSync(bin, `process.argv.splice(2, 0, 'codex'); require(${JSON.stringify(FAKE)});`); m.set({ swap: bin });
  const g = createGuard({ dir: path.join(m.home, 'p'), run: m.run, minimalEnv: adapters.minimalEnv, resolve: () => ({ cmd: process.execPath, preArgs: [bin] }), env: m.env }); assert.deepEqual([(await g.prove('codex')).safe, g.known('codex')?.safe ?? false], [false, false]);
  const n = machine(), h = n.guard(); assert.equal((await h.prove('agy')).safe, true); assert.ok(h.known('agy')); fs.mkdirSync(path.join(n.home, '.gemini', 'antigravity-cli'), { recursive: true }); fs.writeFileSync(path.join(n.home, '.gemini', 'antigravity-cli', 'settings.json'), '{"permissions":{"allow":["command(*)"]}}'); assert.equal(h.known('agy'), null, 'réglages de l’utilisateur changés');
});

test('réponse sans fin : arrêtée, mémoire bornée, conversation retirée ; Codex : un seul appel réel par version', { timeout: 60000 }, async () => {
  const m = machine({ endless: true }), promptFile = path.join(m.home, 'q.txt'); fs.writeFileSync(promptFile, 'question');
  const r = await m.run({ ai: 'agy', bin: m.resolve('agy'), args: EXTERN.agy.args({ cwd: m.home, settingsFile: path.join(m.home, 's.json') }), promptFile, cwd: m.home, timeoutMs: 40000 }); assert.equal(r.ok, false); assert.equal(r.error, 'exit'); assert.ok(r.text.length < 70000);
  const cleaned = () => m.calls().some(c => c[1] === 'conversations'); for (let i = 0; i < 40 && !cleaned(); i++) await new Promise(x => setTimeout(x, 100)); assert.ok(cleaned());
  const c = machine(), g = c.guard(), execs = () => c.calls().filter(x => x[1] === 'exec').length; await g.prove('codex'); assert.equal(execs(), 1); await g.prove('codex', { force: true }); assert.equal(execs(), 1, 'débats suivants : gratuit');
});

test('preuve gardée d’un lancement à l’autre, refaite quand le programme change', { timeout: 30000 }, async () => {
  const m = machine(), bin = path.join(m.home, 'agy.js'); fs.writeFileSync(bin, `process.argv.splice(2, 0, 'agy'); require(${JSON.stringify(FAKE)});`); m.resolve = () => ({ cmd: process.execPath, preArgs: [bin] });
  const g = () => createGuard({ dir: path.join(m.home, 'p'), run: m.run, minimalEnv: adapters.minimalEnv, resolve: m.resolve, env: m.env });
  assert.equal((await g().prove('agy')).safe, true); const n = m.calls().length; assert.equal((await g().prove('agy')).safe, true); assert.equal(m.calls().length, n, 'aucun appel de plus');
  fs.appendFileSync(bin, '\n// nouvelle version\n'); assert.equal(g().known('agy'), null); assert.equal((await g().prove('agy')).safe, true); assert.ok(m.calls().length > n);
});

test('options dangereuses jamais là, options d’enfermement toujours là', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-args-')), c = EXTERN.codex.args({ cwd: '/copie', model: 'gpt-x' }).join(' '), f = path.join(dir, 's.json'), a = EXTERN.agy.args({ cwd: '/copie', settingsFile: f }).join(' '), s = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const x of [c, a]) assert.doesNotMatch(x, /dangerously|bypass|danger-full|workspace-write|--full-auto|--resume|--continue/);
  assert.doesNotMatch(c, /--sandbox/, 'read-only laisserait lire tout le disque'); for (const w of ['--ephemeral', '--ignore-user-config', 'default_permissions="debat"', 'network.enabled=false', 'web_search="disabled"']) assert.ok(c.includes(w), w);
  assert.equal(s.allowNonWorkspaceAccess, false); assert.deepEqual(s.permissions.allow, ['read_file(/copie)']); for (const d of ['command(*)', 'write_file(*)', 'mcp(*)', 'read_url(*)']) assert.ok(s.permissions.deny.includes(d), d);
  assert.throws(() => EXTERN.agy.args({ cwd: '/a)b', settingsFile: f }), /parenthèses/);
});

// débat complet : vrai moteur, vraie préparation, faux programmes
async function debate(m, agents, { budget, rounds = 1 } = {}) {
  const D = path.join(m.home, 'donnees'), cwd = path.join(m.home, 'projet'); for (const x of ['sous/.codex', '_agents/skills/x', '.agents']) fs.mkdirSync(path.join(cwd, x), { recursive: true });
  for (const f of ['total.js', 'AGENTS.md', 'sous/GEMINI.md', 'sous/.codex/config.toml', 'sous/a.txt', '.cursorrules', '_agents/skills/x/SKILL.md', '.agents/hooks.json']) fs.writeFileSync(path.join(cwd, f), f);
  let seen = null; const claude = { ok: true, text: 'avis de claude', tokensIn: 1, tokensOut: 1, ms: 1 };
  const run = o => { if (!seen) seen = fs.readdirSync(o.cwd, { recursive: true }).map(x => x.replaceAll('\\', '/')).sort(); return o.ai === 'claude' ? Promise.resolve(claude) : m.run(o); };
  const runner = createRunner({ dataDir: D, claudePath: () => process.execPath, smoke: async () => true, run, resolveBin: ai => m.resolve(ai) || { cmd: process.execPath, preArgs: [] }, guard: m.guard() });
  const store = createStore(D), engine = createEngine({ store, runAgent: runner.runAgent, prepare: runner.prepare, release: runner.release, home: path.join(m.home, 'ailleurs') });
  const d = engine.start({ topic: 'sujet', cwd, rounds, agents: agents.map((ai, i) => ({ key: 'k' + i, ai, role: 'r' + i })), budget: budget || { claudeTokens: 1e6, vibeCalls: 10, vibeSeconds: 600 } }); await engine.settled(d.id); await runner.released(d.id);
  return { log: store.log(d.id), state: engine.get(d.id).state, seen };
}

test('débat à trois familles : réponses lues, chemins retirés, consignes du projet absentes de la copie, conversation d’Antigravity effacée', { timeout: 60000 }, async () => {
  const m = machine({ web: true }), r = await debate(m, ['claude', 'codex', 'agy']), by = ai => r.log.find(e => e.type === 'agent' && e.ai === ai);
  assert.equal(by('codex').text, 'avis de codex'); assert.deepEqual([by('codex').tokensIn, by('codex').cacheRead], [60, 40]); assert.equal(by('agy').text, 'avis dans total.js'); assert.equal(by('agy').web, true);
  assert.deepEqual(r.seen.filter(x => x !== 'sous'), ['sous/a.txt', 'total.js']); assert.equal(r.log.at(-1).type, 'synthesis'); assert.equal(r.log.at(-1).ai, 'codex', 'égalité : ordre fixe');
  assert.deepEqual([r.state.used.others.codex.calls, r.state.used.others.agy.calls, r.state.used.vibeCalls], [2, 1, 0]);
  const cleaned = () => m.calls().filter(c => c[1] === 'conversations' && c.includes('11111111-2222-3333-4444-555555555555')).length; for (let i = 0; i < 40 && cleaned() < 3; i++) await new Promise(x => setTimeout(x, 100)); assert.ok(cleaned() >= 3);
});

test('IA qui peut sortir du dossier : jamais appelée dans le débat, les autres continuent', { timeout: 60000 }, async () => {
  const m = machine({ leak: true }), r = await debate(m, ['claude', 'codex'], { rounds: 2 });
  assert.equal(r.log.filter(e => e.ai === 'codex' && e.type === 'agent').length, 0); assert.ok(r.log.some(e => e.type === 'system' && /Codex.*enfermement non prouvé.*sortir du dossier/.test(e.text)));
  assert.equal(m.calls().filter(c => c[1] === 'exec').length, 0, 'aucun texte du débat envoyé'); assert.equal(r.state.used.others, undefined); assert.equal(r.log.at(-1).ai, 'claude'); assert.equal(r.log.at(-1).type, 'synthesis');
});

test('plafond : le même pour chaque IA, compté à part', { timeout: 60000 }, async () => {
  const m = machine(), r = await debate(m, ['codex', 'agy'], { rounds: 6, budget: { vibeCalls: 2, vibeSeconds: 600 } });
  assert.equal(r.state.stopReason, 'budget'); assert.ok(r.state.used.others.codex.calls <= 2 && r.state.used.others.agy.calls <= 2, JSON.stringify(r.state.used));
});
