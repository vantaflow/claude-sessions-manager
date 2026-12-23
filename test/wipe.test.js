'use strict';
// Effacement complet d'une machine (lib/wipe.js, lib/erase.js, lib/uninstall.js) : HOME et application factices, vrai code du
// serveur de synchro en mémoire. claude, trousseau, désinstalleur et arrêt de processus sont faux. Cage ou CI seulement.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { guard } = require('./wipe-guard');
const mark = require('../lib/wipemark');
const { createEraser, descendants, realDeps } = require('../lib/erase');
const U = require('../lib/uninstall');
const sync = require('../lib/sync');

const ROOT = path.join(__dirname, '..'), IS_WIN = process.platform === 'win32';
const TMP = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'csm-wipe-'));
guard({ home: path.join(TMP, 'home'), root: TMP });
const sleep = ms => new Promise(r => setTimeout(r, ms)), hex = n => crypto.randomBytes(n).toString('hex');
const put = (p, txt = 'x') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); return p; };
const link = (to, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(to, at, IS_WIN ? 'junction' : 'dir'); };
const has = p => fs.existsSync(p), ls = d => { try { return fs.readdirSync(d).sort(); } catch { return null; } };
const running = new Set();
after(async () => { for (const p of running) p.kill('SIGKILL'); await sleep(300); try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows : fichier encore ouvert */ } });
async function waitFor(fn, ms, what) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(120); } throw new Error('délai dépassé : ' + what + ' (' + JSON.stringify(last) + ')'); }

// ---------------------------------------------------------------- ce qui est effacé (lib/erase.js)
let n = 0;
const JSONL = '{"type":"user","sessionId":"11111111-1111-4111-8111-111111111111","message":{}}\n';
function machine() {
  const root = path.join(TMP, 'm' + ++n), home = path.join(root, 'home'), H = (...a) => path.join(home, ...a.flatMap(x => x.split('/'))), DATA = H('donnees', 'claude-sessions'), tmp = path.join(root, 'tmp');
  guard({ home, root: TMP, targets: [DATA, tmp] });
  for (const f of ['settings.json.tmp', 'settings.json.bad-1', 'vault.json', 'vault-values.json', 'secrets.env', 'sync-state.json', 'sessions.json', 'server.log', 'memory/f.json', 'bin/rtk', mark.FILE]) put(path.join(DATA, f), '{}');
  put(path.join(DATA, 'settings.json'), JSON.stringify({ syncCode: 'CODE-SECRET', shareDir: H('Kalyxo Drive'), userName: 'Alex' }));
  for (const f of ['.claude/projects/-p/22222222-bbbb.jsonl', '.claude/skills/s/SKILL.md', '.claude/settings.json', '.claude.json', '.claude.json.backup', 'Kalyxo Drive/a.txt', 'code/projet/a.js', '.autre/logiciel']) put(H(f));
  put(H('.claude/projects/-p/11111111-aaaa.jsonl'), JSONL); put(H('.claude/.credentials.json'), '{"claudeAiOauth":{"accessToken":"x"}}');
  put(path.join(tmp, 'csm-uploads', 'photo.png')); put(path.join(tmp, 'autre-logiciel', 'f'));
  const calls = [], deps = { stopChildren: async () => { calls.push('stop'); return true; }, logout: async () => { calls.push('logout'); }, keychain: { has: async () => false, purge: async s => { calls.push('trousseau ' + s); return true; } } };
  const make = (parts, o = {}) => createEraser({ home, DATA, tmp, share: H('Kalyxo Drive'), configDir: '', parts, deps, ...o });
  const all = async (parts, o, d) => { const E = make(parts, o); await E.access(); await E.data(d); await E.again(); return E.failed(); };
  return { root, home, H, DATA, tmp, calls, deps, make, all };
}
const ALL = { share: true, account: true, claude: true };

test('tout : données de Kalyxo, partage, ~/.claude et compte ; code, autres logiciels et programme RTK intacts', async () => {
  const m = machine(), E = m.make(ALL);
  await E.access();
  assert.deepEqual(m.calls, ['logout', 'trousseau Claude Code-credentials', 'trousseau Claude Code']);
  assert.ok(!has(m.H('.claude/.credentials.json')) && !has(path.join(m.DATA, 'vault-values.json')), 'les accès partent d’abord');
  const left = ls(m.DATA).filter(f => f.startsWith('settings')).map(f => fs.readFileSync(path.join(m.DATA, f), 'utf8')); assert.ok(!left.join().includes('CODE-SECRET')); assert.equal(JSON.parse(left[0]).shareDir, m.H('Kalyxo Drive'), 'dossier partagé réglé : gardé pour une reprise'); assert.deepEqual(Object.keys(JSON.parse(left[0])).sort(), ['shareDir', 'syncShare']); assert.equal(left.length, 1);
  assert.ok(has(m.H('Kalyxo Drive/a.txt')) && has(path.join(m.DATA, 'sessions.json')), 'les données ensuite');
  await E.data(); await E.again();
  assert.deepEqual(E.failed(), []);
  assert.deepEqual(ls(m.home), ['.autre', 'code', 'donnees']); assert.deepEqual(ls(m.DATA), ['bin', 'settings.json', mark.FILE], 'réglages réduits gardés jusqu’à la fin'); await E.csm(true); assert.deepEqual(ls(m.DATA), ['bin', mark.FILE]); assert.deepEqual(ls(m.tmp), ['autre-logiciel']);
});

test('programme Claude Code : retiré seulement avec « tout », jamais par un test ni une instance d’essai', async () => {
  for (const [parts, want] of [[{ ...ALL, uninstall: true }, 1], [ALL, 0], [{ uninstall: true }, 0], [{}, 0]]) { const m = machine(); let k = 0; m.deps.program = async () => { k++; return true; }; await m.all(parts); assert.equal(k, want, JSON.stringify(parts)); }
  const m = machine(); m.deps.program = async () => false; assert.deepEqual(await m.all({ ...ALL, uninstall: true }), ['claude-app']);
  let ran = 0; assert.equal(await require('../lib/erase').realDeps({ run: async () => { ran++; return { code: 0 }; } }).program(), true); assert.equal(ran, 0, 'sans feu vert de lib/wipe.js : rien');
});

test('programme Claude Code : installeur officiel, npm et nvm, Homebrew ; dépendance d’un projet et commande inconnue laissées', { skip: IS_WIN && 'liens symboliques' }, async () => {
  const { removeProgram } = require('../lib/claudeapp'), npm = d => { put(path.join(d, 'lib/node_modules/@anthropic-ai/claude-code/package.json'), '{"name":"@anthropic-ai/claude-code"}'); put(path.join(d, 'lib/node_modules/@anthropic-ai/claude-code/cli.js')); put(path.join(d, 'lib/node_modules/autre/package.json'), '{}'); put(path.join(d, 'bin/node')); fs.symlinkSync('../lib/node_modules/@anthropic-ai/claude-code/cli.js', path.join(d, 'bin/claude')); };
  const go = (m, dirs, run = async () => ({ code: 0 })) => removeProgram({ home: m.home, env: { PATH: dirs.join(path.delimiter) }, platform: 'darwin', system: false, run });
  const m = machine(); put(m.H('.local/share/claude/versions/2.1.0')); put(m.H('.local/share/autre/x')); put(m.H('.local/state/claude/locks/a')); put(m.H('.cache/claude/staging/a')); put(m.H('.local/bin/outil')); fs.symlinkSync(m.H('.local/share/claude/versions/2.1.0'), m.H('.local/bin/claude'));
  put(m.H('.nvm/.git/HEAD')); npm(m.H('.nvm/versions/node/v22')); npm(m.H('prefixe'));
  assert.equal(await go(m, [m.H('prefixe/bin'), m.H('.local/bin')]), true);
  assert.deepEqual([ls(m.H('.local/bin')), ls(m.H('.local/share')), ls(m.H('.local/state')), ls(m.H('.cache'))], [['outil'], ['autre'], [], []]);
  for (const d of ['prefixe', '.nvm/versions/node/v22']) { assert.deepEqual(ls(m.H(d, 'bin')), ['node'], d); assert.deepEqual(ls(m.H(d, 'lib/node_modules')), ['@anthropic-ai', 'autre']); assert.deepEqual(ls(m.H(d, 'lib/node_modules/@anthropic-ai')), []); }
  assert.equal(await go(m, [m.H('.local/bin')]), true, 'rien d’installé : rien à signaler');
  // Homebrew : retiré par brew, relu ensuite
  const b = machine(), bin = b.H('brew/bin/claude'); put(b.H('brew/Caskroom/claude-code/2.1.0/claude')); put(b.H('brew/bin/brew')); fs.symlinkSync(b.H('brew/Caskroom/claude-code/2.1.0/claude'), bin);
  const calls = []; assert.equal(await go(b, [b.H('brew/bin')]), false, 'brew n’a rien retiré : signalé');
  assert.equal(await go(b, [b.H('brew/bin')], async (c, a) => { calls.push([path.basename(c), ...a]); fs.unlinkSync(bin); return { code: 0 }; }), true); assert.deepEqual(calls, [['brew', 'uninstall', '--cask', '--force', 'claude-code']]);
  // laissés : dépendance d'un projet, script de l'utilisateur
  const p = machine(); put(p.H('code/projet/node_modules/@anthropic-ai/claude-code/package.json'), '{"name":"@anthropic-ai/claude-code"}'); put(p.H('code/projet/node_modules/@anthropic-ai/claude-code/cli.js')); fs.mkdirSync(p.H('code/projet/node_modules/.bin')); fs.symlinkSync('../@anthropic-ai/claude-code/cli.js', p.H('code/projet/node_modules/.bin/claude')); put(p.H('outils/claude'), '#!/bin/sh\n');
  assert.equal(await go(p, [p.H('code/projet/node_modules/.bin'), p.H('outils')]), false); assert.ok(has(p.H('code/projet/node_modules/@anthropic-ai/claude-code/cli.js')) && has(p.H('outils/claude')));
});

test('ordre de l’administrateur : données de Kalyxo et conversations de ses sessions, rien d’autre', async () => {
  const m = machine(), c = m.H('.claude/projects/-p/11111111-aaaa');
  assert.deepEqual(await m.all({}, {}, { conversations: [c + '.jsonl', c, m.H('code/projet/a.js'), m.H('.claude/projects')] }), ['conversations'], 'chemins hors des projets de Claude refusés');
  assert.deepEqual(m.calls, []); assert.deepEqual(ls(m.H('.claude/projects/-p')), ['22222222-bbbb.jsonl']);
  assert.ok(has(m.H('Kalyxo Drive/a.txt')) && has(m.H('.claude/.credentials.json')) && has(m.H('.claude.json')) && has(m.H('code/projet/a.js')));
});

test('lien à l’ancien nom « CSM Partage » : retiré avec le dossier ; gardé s’il mène ailleurs, ou si le partage n’est pas effacé', async () => {
  const a = machine(); link(a.H('Kalyxo Drive'), a.H('CSM Partage')); assert.deepEqual(await a.all({ share: true }), []); assert.ok(!has(a.H('CSM Partage')) && !has(a.H('Kalyxo Drive')));
  assert.ok(!ls(a.home).includes('CSM Partage'), 'pas de lien mort laissé');
  const b = machine(); put(b.H('ailleurs/garde.txt')); link(b.H('ailleurs'), b.H('CSM Partage')); await b.all({ share: true }); assert.ok(has(b.H('CSM Partage')) && has(b.H('ailleurs/garde.txt')));
  const c = machine(); link(c.H('Kalyxo Drive'), c.H('CSM Partage')); await c.all({}); assert.ok(has(c.H('CSM Partage')) && has(c.H('Kalyxo Drive/a.txt')));
});

test('partage gardé et signalé : lien, dossier personnel, dépôt au-dessus ou dedans, dossier synchronisé ; absent alors que des fichiers y étaient', async () => {
  const m = machine(); put(m.H('ailleurs/garde.txt')); link(m.H('ailleurs'), m.H('lien')); put(m.H('Documents/these.txt')); put(m.H('depot/.git/HEAD')); put(m.H('depot/partage/a.txt')); put(m.H('dev/projet/.git/HEAD')); put(m.H('dev/projet/code.js'));
  for (const s of ['Library/Mobile Documents/com~apple~CloudDocs', 'Library/CloudStorage/GoogleDrive-x@y/Mon Drive', 'Dropbox/Kalyxo Drive']) put(m.H(s, 'a.txt')); link(m.H('Dropbox/Kalyxo Drive'), m.H('lien-nuage'));
  for (const [dir, code, kept] of [['lien', ['share-link'], 'ailleurs/garde.txt'], ['Documents', ['share'], 'Documents/these.txt'], ['depot/partage', ['share-git'], 'depot/partage/a.txt'], ['dev', ['share-git'], 'dev/projet/code.js'], ['.', ['share'], 'code/projet/a.js'],
    ['Library/Mobile Documents/com~apple~CloudDocs', ['share-cloud'], 'Library/Mobile Documents/com~apple~CloudDocs/a.txt'], ['Library/CloudStorage/GoogleDrive-x@y/Mon Drive', ['share-cloud'], 'Library/CloudStorage/GoogleDrive-x@y/Mon Drive/a.txt'], ['Dropbox/Kalyxo Drive', ['share-cloud'], 'Dropbox/Kalyxo Drive/a.txt'], ['lien-nuage', ['share-cloud'], 'Dropbox/Kalyxo Drive/a.txt']]) {
    const E = m.make({ share: true }, { share: path.join(m.home, dir) }); await E.data(); assert.deepEqual(E.failed(), code, dir); assert.ok(has(m.H(kept)), dir);
  }
  assert.ok(!has(m.H('lien')) && !has(m.H('lien-nuage')), 'les liens partent');
  for (const [share, known, want] of [[m.H('jamais'), false, []], [m.H('jamais'), true, ['share-missing']], ['/Volumes/CleUSB-absente/Kalyxo Drive', false, ['share-missing']]]) { const E = m.make({ share: true }, { share }); await E.data({ shareKnown: known }); assert.deepEqual(E.failed(), want); }
});

const ID = '11111111-1111-4111-8111-111111111111';
test('~/.claude lié ou personnalisé : fichiers propres à Claude et conversations seulement ; tout le reste gardé et signalé', async () => {
  const mine = ['.git/HEAD', 'zshrc', 'config/nvim/init.lua', 'CLAUDE.md', 'settings.json', 'skills/perso/SKILL.md', 'agents/a.md', 'plans/p.md', 'todos/liste.txt', 'projects/mon-code/a.js', `projects/mon-code/${ID}.jsonl`, 'projects/-q/notes.txt', 'projects/-q/rapport.jsonl', 'projects/-r/memory/.git/HEAD', 'projects/-archive/memory/roman.docx', 'usage-data/clients.csv', 'statsig/export.csv', 'session-env/prod.env'], theirs = ['.credentials.json', 'history.jsonl', 'shell-snapshots/s.sh', 'projects/-s/memory/note.md', `projects/-q/${ID}.jsonl`, `projects/-q/${ID}/subagents/x.jsonl`, 'projects/-q/memory/MEMORY.md', `projects/C--code/${ID}.jsonl`];
  const fill = (m, d) => { for (const f of [...mine, ...theirs]) put(m.H(d, f), f === '.credentials.json' ? '{"claudeAiOauth":{}}' : JSONL); };
  const m = machine(); fs.rmSync(m.H('.claude'), { recursive: true }); fill(m, 'reglages'); link(m.H('reglages'), m.H('.claude'));
  assert.deepEqual(await m.all(ALL), ['claude-kept']); assert.ok(!has(m.H('.claude'))); for (const f of mine) assert.ok(has(m.H('reglages', f)), f); for (const f of theirs) assert.ok(!has(m.H('reglages', f)), f); assert.ok(!has(m.H('reglages/projects/C--code')), 'dossier vidé : retiré');
  const c = machine(); fill(c, 'cc'); assert.deepEqual(await c.all(ALL, { configDir: c.H('cc') }), ['claude-kept']); for (const f of mine) assert.ok(has(c.H('cc', f)), f);
  assert.ok(c.calls.some(x => /^trousseau Claude Code-credentials-[0-9a-f]{8}$/.test(x)));
  // même un dossier qui n'a que des noms de Claude : ce qui n'est pas sûr reste
  const g = machine(); put(g.H('cc', `projects/-x/${ID}.jsonl`), JSONL); put(g.H('cc/history.jsonl')); put(g.H('cc/plans/these.md')); put(g.H('cc/downloads/photo.jpg')); assert.deepEqual(await g.all(ALL, { configDir: g.H('cc') }), ['claude-kept']); assert.deepEqual(ls(g.H('cc')), ['downloads', 'plans']);
  const e = machine(); put(e.H('cc', `projects/-x/${ID}.jsonl`), JSONL); put(e.H('cc/history.jsonl')); assert.deepEqual(await e.all(ALL, { configDir: e.H('cc') }), []); assert.deepEqual(ls(e.H('cc')), [], 'rien d’autre : rien à signaler');
  const w = machine(); put(w.H('.claude/.git/HEAD')); assert.deepEqual(await w.all(ALL), []); assert.ok(!has(w.H('.claude')), 'vrai ~/.claude, suivi par git : effacé en entier');
  const p = machine(); fs.rmSync(p.H('.claude'), { recursive: true }); put(p.H('projects/-mien', ID + '.jsonl'), JSONL); link(p.home, p.H('.claude')); assert.ok((await p.all(ALL)).includes('claude-data')); assert.ok(has(p.H('projects/-mien', ID + '.jsonl')), 'dossier personnel : refusé en bloc');
});
test('quatre cas du relecteur : marque ou dossier illisible au fond ne gardent plus tout', { skip: IS_WIN }, async () => {
  const plug = machine(); put(plug.H('.claude/plugins/cache/x/.stignore')); put(plug.H('.claude/plugins/cache/y/a')); assert.deepEqual(await plug.all(ALL), ['claude-cloud']); assert.deepEqual(ls(plug.H('.claude')), ['plugins']); assert.deepEqual(ls(plug.H('.claude/plugins/cache')), ['x']);
  const part = machine(); put(part.H('Kalyxo Drive/projet/.stignore')); put(path.join(part.DATA, 'claude-sync-backup/partage/1/projet/.stignore')); put(path.join(part.DATA, 'claude-sync-backup/partage/1/secret.txt')); assert.deepEqual(await part.all(ALL), ['share-cloud']); assert.deepEqual(ls(part.H('Kalyxo Drive')), ['projet']); assert.ok(!has(path.join(part.DATA, 'claude-sync-backup')), 'copies de secours : effacées');
  const c0 = machine(); put(c0.H('.claude/debug/a')); fs.chmodSync(c0.H('.claude/debug'), 0); assert.deepEqual(await c0.all(ALL), []); assert.ok(!has(c0.H('.claude')));
  const d0 = machine(); put(path.join(d0.DATA, 'memory/z/a')); fs.chmodSync(path.join(d0.DATA, 'memory/z'), 0); assert.deepEqual(await d0.all(ALL), []); assert.ok(!has(path.join(d0.DATA, 'memory')));
});
test('clé d’API ou jeton resté dans un réglage gardé : signalé, jamais sa valeur ; tout effacé : rien à signaler', async t => {
  const logs = []; t.mock.method(console, 'error', (...a) => logs.push(a.join(' '))); const V = 'valeur-factice-9', J = (m, f, o) => put(m.H(f), JSON.stringify(o));
  for (const [f, o] of [['settings.json', { env: { ANTHROPIC_API_KEY: V } }], ['config.json', { primaryApiKey: V }], ['settings.local.json', { apiKeyHelper: V }], ['.mcp.json', { mcpServers: { a: { env: { GITHUB_TOKEN: V } } } }]]) { const m = machine(); fs.rmSync(m.H('.claude'), { recursive: true }); J(m, 'dot/' + f, o); link(m.H('dot'), m.H('.claude')); assert.deepEqual((await m.all(ALL)).sort(), ['claude-kept', 'claude-keys'], f); }
  const calm = machine(); fs.rmSync(calm.H('.claude'), { recursive: true }); J(calm, 'dot/settings.json', { permissions: { allow: ['Bash(echo TOKEN)'] }, env: { FOO_KEY: '' } }); link(calm.H('dot'), calm.H('.claude')); assert.deepEqual(await calm.all(ALL), ['claude-kept']);
  if (!IS_WIN) { const l = machine(); fs.rmSync(l.H('.claude.json')); J(l, 'dot/cj', { mcpServers: { a: { env: { API_SECRET: V } } } }); fs.symlinkSync(l.H('dot/cj'), l.H('.claude.json')); assert.deepEqual((await l.all(ALL)).sort(), ['claude-keys', 'claude-link']); }
  const s = machine(); J(s, '.claude.json', { primaryApiKey: V }); assert.deepEqual(await s.all({ account: true }), ['claude-keys'], 'case ~/.claude décochée'); const w = machine(); J(w, '.claude.json', { primaryApiKey: V }); J(w, '.claude/settings.json', { env: { X_KEY: V } }); assert.deepEqual(await w.all(ALL), []);
  const o = machine(); fs.rmSync(o.H('.claude/.credentials.json')); J(o, '.claude.json', { primaryApiKey: V }); o.deps.logout = async () => { throw new Error('absent'); }; assert.deepEqual((await o.all({ account: true })).sort(), ['claude-keys', 'claude-logout'], 'connecté par clé : déconnexion non confirmée');
  assert.ok(!logs.join().includes(V));
});
test('liens dont la cible est introuvable : signalés, identifiants compris', { skip: IS_WIN }, async () => {
  const m = machine(); fs.rmSync(m.H('.claude'), { recursive: true }); fs.symlinkSync('/Volumes/absent/claude', m.H('.claude')); assert.deepEqual((await m.all(ALL)).sort(), ['claude-account', 'claude-link']); assert.throws(() => fs.lstatSync(m.H('.claude')));
  const c = machine(); fs.rmSync(c.H('.claude/.credentials.json')); fs.symlinkSync('/Volumes/absent/cred.json', c.H('.claude/.credentials.json')); assert.deepEqual(await c.all({ account: true }), ['claude-account']);
});

test('liens dans ~/.claude : signalés ; identifiants effacés à la cible si c’est un fichier ordinaire, sinon signalés', async () => {
  const m = machine(); for (const f of ['skills', '.credentials.json']) fs.rmSync(m.H('.claude', f), { recursive: true }); put(m.H('ailleurs/skills/s/SKILL.md')); put(m.H('ailleurs/cred.json'), '{"claudeAiOauth":{}}'); link(m.H('ailleurs/skills'), m.H('.claude/skills'));
  if (!IS_WIN) fs.symlinkSync(m.H('ailleurs/cred.json'), m.H('.claude/.credentials.json'));
  assert.deepEqual(await m.all(ALL), ['claude-link']); assert.ok(has(m.H('ailleurs/skills/s/SKILL.md')) && !has(m.H('.claude'))); assert.equal(has(m.H('ailleurs/cred.json')), IS_WIN);
  if (IS_WIN) return;
  for (const [to, body] of [['Dropbox/cred.json', '{"claudeAiOauth":{}}'], ['notes.txt', 'mes notes']]) { const c = machine(); fs.rmSync(c.H('.claude/.credentials.json')); put(c.H(to), body); fs.symlinkSync(c.H(to), c.H('.claude/.credentials.json')); const f = await c.all({ account: true }); assert.deepEqual(f, ['claude-account'], to); assert.ok(has(c.H(to))); }
  const j = machine(); fs.rmSync(j.H('.claude.json')); put(j.H('ailleurs/c.json')); fs.symlinkSync(j.H('ailleurs/c.json'), j.H('.claude.json')); assert.deepEqual(await j.all(ALL), ['claude-link']); assert.ok(has(j.H('ailleurs/c.json')) && !has(j.H('.claude.json')));
});

test('~/.claude dans un dossier synchronisé : rien effacé dedans, le lien part, et tout est signalé', async () => {
  const m = machine(); fs.mkdirSync(m.H('Dropbox')); fs.renameSync(m.H('.claude'), m.H('Dropbox/claude')); link(m.H('Dropbox/claude'), m.H('.claude'));
  assert.deepEqual((await m.all(ALL)).sort(), ['claude-account', 'claude-cloud']); assert.ok(!has(m.H('.claude')) && has(m.H('Dropbox/claude/skills/s/SKILL.md')) && has(m.H('Dropbox/claude/.credentials.json')));
  const c = machine(); fs.mkdirSync(c.H('Dropbox')); fs.renameSync(c.H('.claude'), c.H('Dropbox/claude')); link(c.H('Dropbox/claude'), c.H('.claude')); const f = c.H('.claude/projects/-p/11111111-aaaa.jsonl');
  assert.deepEqual(await c.all({}, {}, { conversations: [f] }), ['conversations']); assert.ok(has(f));
});

test('échecs : trousseau refusé, déconnexion impossible, fichiers illisibles ; aucun chemin dans les codes', async t => {
  const m = machine(); m.deps.logout = async () => { throw new Error('hors ligne'); }; m.deps.keychain.purge = async () => false;
  const E = m.make({ account: true }); await E.access(); await E.step('vault', () => { throw new Error('/chemin/secret'); });
  assert.deepEqual(E.failed(), ['claude-logout', 'claude-account', 'vault']); assert.ok(!has(m.H('.claude/.credentials.json')));
  const o = machine(); fs.rmSync(o.H('.claude/.credentials.json')); o.deps.logout = m.deps.logout; assert.deepEqual(await o.all({ account: true }), [], 'pas connecté : rien à signaler');
  const u = machine(), real = fs.lstatSync; t.mock.method(fs, 'lstatSync', (p, ...a) => { if (p === u.H('Kalyxo Drive') || p === u.H('.claude')) throw Object.assign(new Error('x'), { code: 'EACCES' }); return real(p, ...a); });
  assert.deepEqual((await u.all({ share: true, claude: true })).sort(), ['claude-data', 'share'], 'illisible n’est pas absent');
});

test('échec enregistré dès qu’il arrive (repris après une coupure) ; données v1 dans le dossier du code', async () => {
  const m = machine(), seen = []; put(m.H('app/data/token')); put(m.H('app/data/sessions.json')); put(m.H('app/data/autre.txt')); put(m.H('app/.git/HEAD'));
  const E = m.make({}, { legacy: m.H('app/data'), failed: ['share'], onFail: l => seen.push(l) }); E.fail('vault'); await E.data();
  assert.deepEqual(E.failed(), ['share', 'vault']); assert.deepEqual(seen, [['share', 'vault']]); assert.deepEqual(ls(m.H('app/data')), ['autre.txt']);
});

// ---------------------------------------------------------------- vrais outils, fausses commandes (lib/erase.js, realDeps)
test('processus : seulement ceux lancés par Kalyxo, jamais lui-même ni son parent', () => {
  assert.deepEqual(descendants([[10, 1], [20, 10], [30, 20], [31, 30], [40, 1], [41, 40], [0, 0]], 20).sort(), [30, 31]);
  assert.deepEqual(descendants([[2, 3], [3, 2]], 2), [3], 'boucle');
});
test('arrêt des processus : relevés avant la fermeture des terminaux ; petit-fils détaché compris ; ni autre compte, ni numéro réutilisé ; ps illisible = échec', async () => {
  const me = process.pid, uid = process.getuid?.() ?? 0, T = 'Wed Dec 23 10:00:00 2026', T2 = 'Wed Dec 23 11:00:00 2026', killed = [];
  let table = [[me, 1, uid, T], [101, me, uid, T], [102, 101, uid, T], [103, me, uid + 1, T], [104, 101, uid, T], [900, 1, uid, T]];
  const isWin = IS_WIN, out = () => table.map(r => r.join(' ')).join('\n'), mk = o => realDeps({ claude: () => 'x', isMac: !isWin, isWin, sleep: async () => { }, run: async () => ({ code: 0, out: out(), err: '' }), kill: (p, s) => { if (s !== 0) { killed.push(p); table = table.filter(r => r[0] !== p); } else if (!table.some(r => r[0] === p)) throw new Error('ESRCH'); }, ...o });
  const d = mk(), before = await d.snapshot(); assert.deepEqual(before.map(x => x.pid).sort(), isWin ? [101, 102, 103, 104] : [101, 102, 104]);
  // terminal fermé : 101 disparaît, 102 est rattaché au système, 104 est mort et son numéro réutilisé par un autre programme
  table = [[me, 1, uid, T], [102, 1, uid, T], [104, 1, uid, T2], [900, 1, uid, T]];
  assert.equal(await d.stopChildren(before), true); assert.deepEqual(killed, [102]);
  assert.equal(await mk({ run: async () => ({ code: 1, out: '', err: '' }) }).stopChildren(before), false);
  assert.equal(await mk({ kill: () => { } }).stopChildren([]), true);
  table = [[me, 1, uid, T], [105, me, uid, T]]; assert.equal(await mk({ kill: () => { } }).stopChildren([]), false, 'résiste : signalé');
});
test('trousseau : effacé puis relu ; verrouillé, refusé ou toujours présent = échec', async () => {
  const calls = [], mk = codes => realDeps({ claude: () => 'x', isMac: true, run: async (c, a) => { calls.push([path.basename(c), a[0], a[2]]); return { code: codes[a[0]].length > 1 ? codes[a[0]].shift() : codes[a[0]][0], out: '', err: '' }; } }).keychain;
  assert.equal(await mk({ 'delete-generic-password': [0, 0, 44], 'find-generic-password': [44] }).purge('svc'), true); assert.deepEqual(calls.map(c => c[1]), [...Array(3).fill('delete-generic-password'), 'find-generic-password']); assert.ok(calls.every(c => c[0] === 'security' && c[2] === 'svc'));
  assert.equal(await mk({ 'delete-generic-password': [51], 'find-generic-password': [0] }).purge('svc'), false); assert.equal(await mk({ 'delete-generic-password': [44], 'find-generic-password': [0] }).purge('svc'), false, 'relu : encore là');
  assert.equal(await mk({ 'delete-generic-password': [44], 'find-generic-password': [36] }).purge('svc'), false, 'verrouillé'); assert.equal(await mk({ 'find-generic-password': [0] }).has('svc'), true);
});

test('coffre : relu après effacement ; ce qui reste, ou ne peut pas être relu, est un échec', async t => {
  const d = path.join(TMP, 'coffre'); fs.mkdirSync(d); const B = require('../lib/vault/backend').open(d, { fileOnly: true }); await B.put('a1', 'secret'); assert.equal(await B.left(['a1', 'b2']), 1); await B.drop('a1'); assert.equal(await B.left(['a1', 'b2']), 0);
  await B.put('a1', 'secret'); const k = require('../lib/devicekey')({ DATA: d, fileOnly: true, headers: () => ({}), machine: { id: () => '', renew() { } } }), real = fs.writeFileSync; await B.put(require('../lib/devicekey').ID, 'x');
  t.mock.method(fs, 'writeFileSync', (f, v, ...a) => real(f, String(f).includes('vault-values') ? '{"csmdevicekey":"eA=="}' : v, ...a)); await assert.rejects(k.wipe(), /non effacée/);
});
test('marqueur : abîmé → données de Kalyxo seulement ; illisible → rien ; désinstallation en cours reconnue, pas après un redémarrage', t => {
  const d = path.join(TMP, 'marque'); fs.mkdirSync(d);
  assert.equal(mark.read(d), null);
  put(path.join(d, mark.FILE), '{"parts":{"share":tr'); assert.equal(mark.read(d).damaged, true); assert.ok(!Object.values(mark.read(d).parts).some(Boolean));
  mark.write(d, { reason: 'remote', parts: { share: true, claude: 'oui' } }); assert.deepEqual(mark.read(d).parts, { share: true, account: false, claude: false, uninstall: false });
  const real = fs.readFileSync, m = t.mock.method(fs, 'readFileSync', (f, ...a) => { if (String(f).endsWith(mark.FILE)) throw Object.assign(new Error('x'), { code: 'EACCES' }); return real(f, ...a); });
  assert.equal(mark.read(d).unreadable, true); m.mock.restore();
  mark.write(d, { phase: 'uninstall', helper: { pid: 4242, at: 1000 }, parts: {} });
  assert.equal(mark.leaving(d, { isAlive: () => true, bootedAt: 500 }), true); assert.equal(mark.leaving(d, { isAlive: () => true, bootedAt: 2000 }), false); assert.equal(mark.leaving(d, { isAlive: () => false, bootedAt: 500 }), false);
});
test('marqueur ancien : 72 h pour un effacement sur place, jamais pour un ordre vérifié ; application réinstallée reconnue sans horloge', () => {
  const now = Date.now(), H = 3600e3, st = (o, app = 'a') => mark.stale({ at: now, app: 'a', reason: 'local', ...o }, { now, app });
  assert.equal(st({ at: now - 71 * H }), ''); assert.equal(st({ at: now - 73 * H }), 'scope-reduced'); assert.equal(st({ at: now + 25 * H }), 'scope-reduced'); assert.equal(st({ at: undefined }), 'scope-reduced');
  assert.equal(st({ reason: 'remote', verified: true, at: now - 400 * 24 * H }), ''); assert.equal(st({ reason: 'remote', verified: true, at: 0 }), '', 'horloge reculée');
  assert.equal(st({}, 'b'), 'reinstalled'); assert.equal(st({ reason: 'remote', verified: true }, 'b'), 'reinstalled'); assert.equal(st({ app: undefined }), 'reinstalled');
});

test('signature de l’ordre : cette machine, ce code, ce numéro ; horloge reculée acceptée ; la page web n’en fabrique qu’avec le code de secours', async () => {
  const key = 'k'.repeat(20), dev = 'abcdefabcdef', at = Date.now(), nonce = 'ab'.repeat(16), sig = sync.wipeSign(key, dev, at, nonce);
  assert.ok(sync.wipeSignOk(key, dev, { at, sig }, [nonce])); assert.ok(sync.wipeSignOk(key, dev, { at, sig }, ['cd'.repeat(16), nonce]), 'numéro précédent');
  const far = at + 400 * 864e5; assert.ok(sync.wipeSignOk(key, dev, { at: far, sig: sync.wipeSign(key, dev, far, nonce) }, [nonce]), 'horloge de cette machine reculée');
  for (const [k, d, o, ns] of [['z'.repeat(20), dev, { at, sig }], [key, 'abcdefabcdee', { at, sig }], [key, dev, { at: at + 1, sig }], [key, dev, { at, sig: 'é' }], [key, dev, null], [key, dev, { at, sig }, ['ef'.repeat(16)]], [key, dev, { at, sig }, []]]) assert.equal(sync.wipeSignOk(k, d, o, ns || [nonce]), false);
  const { ACCOUNT_PAGE: P } = await import('../sync-worker/src/account-page.js'); assert.equal(P.split('csm-wipe|').length, 2); assert.equal(P.split('signWipe(').length, 3, 'un seul appel'); assert.match(P, /async function wipeWithRescue[\s\S]*?askRescue\(name, inUse\); if \(!r\) return;[\s\S]*?signWipe\(dev, m\)/);
});

test('interface : tous les textes de l’effacement traduits ; chaque code d’échec a son texte partout', async () => {
  const vm = require('vm'), box = { document: { addEventListener() { } }, localStorage: { getItem: () => null, setItem() { } }, navigator: { language: 'fr' }, location: {} }, read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
  vm.runInNewContext(read('i18n.js') + '\nthis.EN = EN;', box);
  const js = read('wipe.js'), html = read('index.html'), fails = js.slice(js.indexOf('const FAILS'), js.indexOf('const fails')), labels = vm.runInNewContext('(' + fails.slice(fails.indexOf('{'), fails.lastIndexOf('}') + 1) + ')');
  const codes = require('../lib/erase').CODES, { WIPE_FAILS } = await import('../sync-worker/src/wipe-labels.js');
  assert.deepEqual(Object.keys(labels).sort(), [...codes].sort()); assert.deepEqual(Object.keys(WIPE_FAILS).sort(), [...codes].sort(), 'pages et serveur');
  const { ADMIN_PAGE } = await import('../sync-worker/src/admin-page.js'), pg = ADMIN_PAGE(true), fn = new Function(pg.slice(pg.indexOf('var FAILS ='), pg.indexOf('function pending(s)')) + '; return wipeText;'); // eslint-disable-line no-new-func
  global.ago = () => 'hier'; const txt = fn()({ state: 'partial', failed: 'share-cloud inconnu', done: 1 }); delete global.ago; assert.match(txt, /dans un dossier synchronisé/); assert.ok(!txt.includes('share-cloud'));
  const part = (from, to) => { const i = html.indexOf(from); return html.slice(i, html.indexOf(to, i)); };
  const nodes = [part('<dialog id="dlgWipe"', '</dialog>'), part('<h3>Ordinateur perdu ou volé', '</section>')].flatMap(h => h.replace(/<code[^>]*>[^<]*<\/code>/g, '<x>').split(/<[^>]+>/)).map(x => x.trim()).filter(x => /[a-zà-ÿ]{3}/i.test(x) && x !== 'EFFACER');
  const keys = [...js.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1].replace(/\\'/g, '\''));
  for (const k of new Set([...keys, ...Object.values(labels), ...nodes])) assert.ok(box.EN[k] || box.EN[k.trim()], 'traduction anglaise : ' + k);
});

// ---------------------------------------------------------------- désinstallation (lib/uninstall.js)
function fakeApp(platform, o = {}) {
  const root = path.join(TMP, 'u' + ++n), home = path.join(root, 'home'), H = (...a) => path.join(home, ...a), tmp = path.join(root, 'tmp'), mac = platform === 'darwin';
  const dir = mac ? path.join(root, 'Applications', 'Claude Sessions.app') : H('AppData', 'Local', 'Programs', 'claude-sessions-manager');
  const exe = mac ? path.join(dir, 'Contents', 'MacOS', 'Kalyxo Sessions') : path.join(dir, 'Claude Sessions.exe'), appRoot = path.join(dir, ...(mac ? ['Contents', 'Resources', 'app'] : ['resources', 'app']));
  put(exe); put(path.join(appRoot, 'package.json'), '{"name":"claude-sessions-manager"}'); if (!mac) put(path.join(dir, 'Uninstall Kalyxo Sessions.exe'));
  const DATA = H('donnees', 'claude-sessions'); put(path.join(DATA, mark.FILE), '{}');
  const L = (...a) => H('Library', ...a);
  const ours = mac ? [L('Application Support', 'Claude Sessions', 'Cookies'), L('Application Support', 'Kalyxo Sessions', 'Cookies'), L('Caches', 'Kalyxo Sessions', 'x'), L('Caches', 'com.claude-sessions.app', 'x'), L('Preferences', 'com.claude-sessions.app.plist'), L('Saved Application State', 'com.claude-sessions.app.savedState', 'x'), L('LaunchAgents', 'com.claude-sessions.server.plist'), L('Logs', 'Claude Sessions', 'x')]
    : [H('AppData', 'Roaming', 'Claude Sessions', 'Cookies'), H('AppData', 'Roaming', 'Kalyxo Sessions', 'Cookies'), H('AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Kalyxo Sessions.lnk'), H('AppData', 'Local', 'claude-sessions-manager-updater', 'pending', 'x.exe')];
  const others = mac ? [L('Preferences', 'com.autre.plist'), L('Preferences', 'com.claude-sessions.application-voisine.plist'), L('LaunchAgents', 'com.autre.plist'), L('Application Support', 'Claude', 'x'), path.join(root, 'Applications', 'Autre.app', 'x'), H('Applications', 'Claude Sessions.app', 'Contents', 'Info.plist')] : [H('AppData', 'Roaming', 'Claude', 'x'), H('AppData', 'Local', 'Programs', 'autre', 'x.exe')];
  for (const f of [...ours, ...others]) put(f);
  fs.mkdirSync(tmp, { recursive: true });
  guard({ home, root: TMP, targets: [dir, DATA, tmp] });
  const calls = [], open = { n: o.open ?? 1 };
  const deps = {
    sleep: async () => { }, stop: p => { calls.push('arrêt ' + p); open.n = 0; }, detach: (cmd, args) => { calls.push('lancé ' + path.basename(cmd) + ' ' + args.join(' ')); return 77; },
    running: async () => ({ mine: open.n-- > 0 ? [55] : [], others: [] }),
    run: async (cmd, args) => { calls.push(path.basename(cmd) + ' ' + args[0]); if (cmd.endsWith('codesign')) return args[0] === '-dv' ? { code: 0, out: '', err: 'Executable=x\nIdentifier=' + (o.id || U.APP_ID) + '\nSignature=adhoc' } : { code: o.badSign ? 1 : 0, out: '', err: '' }; return { code: 0, out: '', err: '' }; },
  };
  return { root, home, tmp, dir, exe, appRoot, DATA, ours, others, calls, deps, env: { APPDATA: H('AppData', 'Roaming'), LOCALAPPDATA: H('AppData', 'Local') } };
}

for (const platform of IS_WIN ? ['win32'] : ['darwin', 'win32']) test(`désinstallation (${platform}) : application et restes de Kalyxo retirés, rien d’autre, le programme se supprime`, async () => {
  const a = fakeApp(platform), app = await U.inspect({ execPath: a.exe, appRoot: a.appRoot, platform, deps: a.deps });
  if (platform === 'win32' && !IS_WIN) assert.equal(app.ok, true, JSON.stringify(app));
  assert.equal(app.ok, true); assert.equal(app.dir, a.dir);
  const h = U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp });
  assert.deepEqual(ls(h.dir), ['plan.json', 'psenv.js', 'saferm.js', 'uninstall.js']); assert.equal(h.pid, 77);
  assert.equal(await U.finish(h.dir, { deps: a.deps, platform, env: a.env }), 'done');
  for (const f of a.ours) assert.ok(!has(f), f); for (const f of a.others) assert.ok(has(f), f);
  assert.ok(!has(a.DATA)); assert.deepEqual(ls(a.tmp), []);
  assert.ok(a.calls.includes((platform === 'win32' ? 'Claude Sessions.exe' : 'Kalyxo Sessions') + ' --csm-leave'), 'démarrage automatique');
  if (platform === 'darwin') assert.ok(!has(a.dir)); else { assert.ok(has(a.dir), 'laissée au désinstalleur'); assert.equal(a.calls.at(-1), 'lancé Uninstall Kalyxo Sessions.exe /S', 'en dernier'); }
});

test('macOS : préférences réécrites par le système après coup : effacées par « defaults » une fois l’app arrêtée, puis le fichier', { skip: IS_WIN }, async () => {
  const a = fakeApp('darwin'), P = path.join(a.home, 'Library', 'Preferences'), f = path.join(P, 'com.claude-sessions.app.plist'), g = path.join(P, 'ByHost', 'com.claude-sessions.app.ABC.plist'), mem = new Set(), base = a.deps.run;
  // cfprefsd : garde les réglages en mémoire et les réécrit, jusqu'à ce qu'on les lui fasse oublier
  a.deps.run = async (c, x) => { if (x[0] === '--csm-leave') { mem.add('app').add('hôte'); put(f); put(g); } if (c.endsWith('defaults') && x[0] === 'delete' && x[1] === U.APP_ID) mem.delete('app'); if (c.endsWith('defaults') && x[0] === '-currentHost' && x[1] === 'delete' && x[2] === U.APP_ID) mem.delete('hôte'); return base(c, x); };
  a.deps.sleep = async () => { if (mem.has('app')) put(f); if (mem.has('hôte')) put(g); };
  const app = await U.inspect({ execPath: a.exe, appRoot: a.appRoot, platform: 'darwin', deps: a.deps }); assert.equal(await U.finish(U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp }).dir, { deps: a.deps, platform: 'darwin', env: a.env }), 'done');
  await a.deps.sleep(); assert.ok(!has(f) && !has(g)); assert.ok(has(path.join(P, 'com.autre.plist')) && has(path.join(P, 'com.claude-sessions.application-voisine.plist')));
});
test('désinstallation refusée : identifiant, signature, droits, image disque, hors de l’application ; Kalyxo encore ouvert → rien n’est retiré', { skip: IS_WIN }, async () => {
  const why = async (o, f = a => a) => { const a = f(fakeApp('darwin', o)); return U.inspect({ execPath: a.exe, appRoot: a.appRoot, platform: 'darwin', deps: a.deps }); };
  assert.equal((await why({ id: 'com.autre.app' })).code, 'uninstall'); assert.equal((await why({ badSign: true })).code, 'uninstall');
  assert.equal((await why({}, a => { fs.chmodSync(path.dirname(a.dir), 0o500); return a; })).code, 'uninstall-admin');
  assert.equal((await why({}, a => ({ ...a, exe: '/usr/local/bin/node' }))).code, 'uninstall'); assert.equal((await why({}, a => ({ ...a, exe: '/Volumes/CSM/Claude Sessions.app/Contents/MacOS/x', appRoot: '/Volumes/CSM/Claude Sessions.app/Contents/Resources/app' }))).code, 'uninstall');
  assert.equal((await U.inspect({ execPath: '/x/WindowsApps/y/Claude Sessions.exe', appRoot: '/x', platform: 'win32' })).code, 'uninstall-store');
  const a = fakeApp('darwin'), app = await U.inspect({ execPath: a.exe, appRoot: a.appRoot, platform: 'darwin', deps: a.deps });
  a.deps.running = async () => ({ mine: [55], others: [] }); a.deps.sleep = () => sleep(5);
  const h = U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp });
  assert.equal(await U.finish(h.dir, { deps: a.deps, platform: 'darwin', env: a.env, waitMs: 60 }), 'encore-ouvert');
  assert.ok(has(a.dir) && has(path.join(a.DATA, mark.FILE)) && a.ours.every(has)); assert.deepEqual(ls(a.tmp), []);
  a.deps.running = async () => null; assert.equal(await U.finish(U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp }).dir, { deps: a.deps, platform: 'darwin', env: a.env, waitMs: 60 }), 'encore-ouvert', 'liste des processus illisible');
  a.deps.running = async () => ({ mine: [], others: [77] }); assert.equal(await U.finish(U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp }).dir, { deps: a.deps, platform: 'darwin', env: a.env, waitMs: 60 }), 'autre-compte'); assert.ok(has(a.dir) && a.ours.every(has)); assert.ok(!a.calls.includes('arrêt 77'));
  a.deps.running = async () => ({ mine: [], others: [] }); a.deps.run = async c => (c.endsWith('codesign') ? { code: 1, out: '', err: '' } : { code: 0, out: '', err: '' }); // remplacée entre-temps
  const h2 = U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp });
  assert.equal(await U.finish(h2.dir, { deps: a.deps, platform: 'darwin', env: a.env }), 'application'); assert.ok(has(a.dir) && has(path.join(a.DATA, mark.FILE)), 'marqueur gardé : nouvel essai');
});

test('désinstallation : vrais outils : ps illisible signalé, autres comptes séparés, soi-même exclu', { skip: IS_WIN }, async () => {
  const uid = process.getuid(), dir = '/Applications/Claude Sessions.app', mk = r => U.realDeps({ exec: async () => r }).running(dir);
  assert.equal(await mk({ code: 1, out: '', err: '' }), null);
  assert.deepEqual(await mk({ code: 0, err: '', out: [`${process.pid} ${uid} ${dir}/Contents/MacOS/Claude Sessions`, `41 ${uid} ${dir}/Contents/Frameworks/x`, `42 ${uid + 1} ${dir}/Contents/MacOS/Claude Sessions`, `43 ${uid} /Applications/Claude Sessions.app.autre/x`, `44 ${uid} /bin/zsh`].join('\n') }), { mine: [41], others: [42] });
});
test('désinstallation : données derrière un lien : la cible part aussi, le lien ensuite', { skip: IS_WIN }, async () => {
  const a = fakeApp('darwin'), app = await U.inspect({ execPath: a.exe, appRoot: a.appRoot, platform: 'darwin', deps: a.deps }), far = path.join(a.home, 'ailleurs', 'csm'); fs.mkdirSync(path.dirname(far)); fs.renameSync(a.DATA, far); fs.symlinkSync(far, a.DATA);
  assert.equal(await U.finish(U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp }).dir, { deps: a.deps, platform: 'darwin', env: a.env }), 'done'); assert.ok(!has(far)); assert.throws(() => fs.lstatSync(a.DATA));
});

// ---------------------------------------------------------------- deux machines, vrai code du serveur de synchro
async function syncServer(old = false) {
  const { memoryDb } = await import('../sync-worker/test/helpers-db.mjs'), worker = (await import('../sync-worker/test/worker-node.mjs')).default, S = await import('../sync-worker/src/security.js');
  const blobs = new Map(), log = [], ctl = { down: null, answer: null };
  const BUCKET = { get: async k => (blobs.has(k) ? { arrayBuffer: async () => { const b = blobs.get(k); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } } : null), put: async (k, b) => { blobs.set(k, Buffer.from(b)); }, delete: async k => { for (const x of [k].flat()) blobs.delete(x); }, list: async ({ prefix }) => ({ objects: [...blobs.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }) };
  const env = { DB: memoryDb(), STORE: 'r2', BUCKET };
  const srv = http.createServer((q, r) => {
    const parts = []; q.on('data', c => parts.push(c)); q.on('end', async () => {
      const body = Buffer.concat(parts); log.push({ m: q.method, p: q.url, dev: q.headers['x-csm-dev'] || '', auth: !!q.headers.authorization, body: body.length < 5000 ? body.toString('utf8') : '' });
      if (ctl.down?.(q)) return q.socket.destroy();
      const forced = ctl.answer?.(q); if (forced) { r.writeHead(forced[0], { 'content-type': 'application/json' }); return r.end(JSON.stringify(forced[1])); }
      if (old && q.url === '/wipe/report') { r.writeHead(404); return r.end('{}'); }
      try {
        const res = await worker.fetch(new Request('http://127.0.0.1' + q.url, { method: q.method, headers: q.headers, body: ['GET', 'HEAD'].includes(q.method) ? undefined : body }), env, { waitUntil: p => p.catch(() => { }) });
        const h = Object.fromEntries(res.headers); delete h['content-length']; r.writeHead(res.status, h); r.end(Buffer.from(await res.arrayBuffer()));
      } catch (e) { r.writeHead(500); r.end(JSON.stringify({ error: e.message })); }
    });
  });
  srv.on('upgrade', (q, s) => s.destroy());
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const key = hex(16), space = crypto.createHash('sha256').update(sync.authKey(key)).digest('hex');
  env.DB.raw.exec(`INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES ('${space}', 1, '')`);
  const all = q => env.DB.raw.prepare(q).all().map(x => ({ ...x }));
  // tout ce que le serveur garde des utilisateurs : conversations, partage, réglages, sessions
  const kept = () => ({ tx: all('SELECT uid, ver, updatedAt FROM csm_transcripts ORDER BY uid'), sessions: all('SELECT uid, deleted, data FROM csm_sessions WHERE deleted = 1 ORDER BY uid'), blobs: [...blobs.keys()].sort() });
  return { env, log, ctl, space, key, url: `http://127.0.0.1:${srv.address().port}`, code: sync.encodeCode(`http://127.0.0.1:${srv.address().port}`, key), all, kept, admin: dev => S.requestWipe(env, space, dev, 'admin'), close: () => { srv.closeAllConnections(); srv.close(); } };
}
let port = 21000 + Math.floor(Math.random() * 2000);
function csm(name, { alias = false } = {}) {
  const real = path.join(TMP, name + ++n); let root = real; if (alias) { root = real + '-lien'; fs.mkdirSync(real); fs.symlinkSync(real, root); }
  const home = path.join(root, 'home'), H = (...a) => path.join(home, ...a), DATA = H('donnees', 'claude-sessions'), tmp = path.join(root, 'tmp'), LOG = path.join(root, 'appels.jsonl'), PORT = port += 2;
  for (const d of [home, DATA, tmp]) fs.mkdirSync(d, { recursive: true });
  guard({ home, root: TMP, targets: [DATA, tmp] });
  put(H('code', 'a.js')); put(H('.claude', 'skills', 'perso-' + name, 'SKILL.md'), '# ' + name); put(H('.claude', '.credentials.json'), '{"claudeAiOauth":{}}'); put(H('.claude.json'), '{}'); put(path.join(tmp, 'csm-uploads', 'x.png'));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: H('AppData', 'Roaming'), LOCALAPPDATA: H('AppData', 'Local'), TMPDIR: tmp, TMP: tmp, TEMP: tmp, CSM_PORT: String(PORT), CSM_DATA: DATA, CSM_SECRETS_FILE_ONLY: '1', CSM_HARDWARE_FILE: path.join(root, 'materiel.txt'),
    CSM_WIPE_DEPS: path.join(__dirname, 'fake-wipe-deps.js'), CSM_WIPE_LOG: LOG, CSM_WIPE_OWNTMP: '1', CSM_WIPE_NONCE_MS: '1', CSM_WIPE_OFFER_MS: '4000', CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"`, CSM_SYNC_INTERVAL: '500', CSM_SYNC_DELAY: '200', CSM_SYNC_NET_WAIT_MS: '50', CSM_NO_PLUGIN_INSTALL: '1', CSM_NO_RTK: '1', CSM_NO_GH_TOKEN: '1',
    CSM_SEMANTIC_FAKE: '1', CSM_TOKENOPT_DELAY: '86400000', CSM_SLEEP_PRESSURE: '0', CSM_DEFAULT_SYNC_SERVER: 'http://127.0.0.1:9', CSM_GITHUB_API: 'http://127.0.0.1:9', CSM_AZDO_BASE: 'http://127.0.0.1:9' };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_CONFIG_DIR)/.test(k)) delete env[k];
  let proc = null, token = '';
  const req = (m, p, b, headers = {}) => new Promise((res, rej) => { const d = b === undefined ? null : JSON.stringify(b), r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: m, headers: { 'X-CSM-Token': token, 'Content-Type': 'application/json', ...headers } }, x => { let t = ''; x.on('data', c => t += c); x.on('end', () => { let j = null; try { j = JSON.parse(t); } catch { /* page */ } res({ status: x.statusCode, body: j }); }); }); r.on('error', rej); r.end(d); });
  const me = {
    name, root, home, H, DATA, tmp, req, port: PORT,
    api: async (...a) => { const r = await req(...a); assert.ok(r.status < 400, `${a[0]} ${a[1]} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; },
    start: async (wait = true) => { const p = proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: 'ignore' }); running.add(p); p.on('exit', (c, s) => { running.delete(p); p.end = s || c; }); if (!wait) return; await waitFor(async () => (await req('GET', '/')).status === 200, 30000, name + ' démarré'); token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim(); },
    ended: () => waitFor(() => proc.end !== undefined && (proc.end === 0 ? 'fini' : String(proc.end)), 60000, name + ' arrêté'),
    kill: async () => { proc?.kill('SIGKILL'); await waitFor(() => proc.end !== undefined, 10000, 'arrêt forcé'); },
    dev: () => fs.readFileSync(path.join(DATA, 'machine-id'), 'utf8').trim(),
    // comme l'app (electron/main.js) : clé lue dans les données, ticket à usage unique
    ticket: async (kind = 'local', verified = false) => (await req('POST', '/api/wipe/ticket', { app: fs.readFileSync(path.join(DATA, 'app-key'), 'utf8').trim(), kind, verified })).body.ticket,
    wipe: async (o = {}) => req('POST', '/api/wipe', { confirm: 'EFFACER', ticket: await me.ticket(), ...o }),
    mark: f => { const m = JSON.parse(fs.readFileSync(path.join(DATA, mark.FILE), 'utf8')); f(m); fs.writeFileSync(path.join(DATA, mark.FILE), JSON.stringify(m)); },
    ws: async fn => { const w = new (require('ws'))(`ws://127.0.0.1:${PORT}/ws?token=${token}`, { headers: { host: `127.0.0.1:${PORT}` } }); w.on('message', d => { try { fn(JSON.parse(d)); } catch { /* autre */ } }); w.on('error', () => { }); await new Promise(r => w.on('open', r)); return w; },
    calls: () => { try { return fs.readFileSync(LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } },
    set: o => fs.writeFileSync(LOG + '.json', JSON.stringify(o)),
    join: async code => { await me.api('PUT', '/api/settings', { syncCode: code, syncMachine: name, claudeSyncReview: false }); await me.api('POST', '/api/sync/now'); },
    sync: () => me.api('POST', '/api/sync/now'), share: (...a) => H('Kalyxo Drive', ...a),
  };
  return me;
}
// deux machines d'un même compte, avec les mêmes fichiers partagés et les mêmes skills
async function pair(old) {
  const s = await syncServer(old), a = csm('bureau'), b = csm('portable'); await a.start(); await b.start(); await a.join(s.code); await b.join(s.code);
  put(a.share('notes', 'un.txt'), 'un'); put(a.share('deux.txt'), 'deux'); put(b.share('trois.txt'), 'trois');
  await waitFor(async () => { await a.sync(); await b.sync(); return ['notes/un.txt', 'deux.txt', 'trois.txt'].every(f => has(a.share(...f.split('/'))) && has(b.share(...f.split('/')))) && has(b.H('.claude', 'skills', 'perso-bureau', 'SKILL.md')) && has(a.H('.claude', 'skills', 'perso-portable', 'SKILL.md')); }, 60000, 'partage et skills échangés');
  for (const x of [a, b, a, b]) await x.sync();
  return { s, a, b, end: async () => { for (const x of [a, b]) await x.kill().catch(() => { }); s.close(); } };
}
// rien de supprimé ailleurs : le serveur a gardé chaque élément, l'autre machine aussi, après plusieurs tours
async function intact({ s, a }, before) {
  for (let i = 0; i < 3; i++) await a.sync();
  const now = s.kept(); for (const k of ['tx', 'blobs', 'sessions']) assert.deepEqual(now[k], before[k], 'serveur : ' + k);
  assert.equal(fs.readFileSync(a.share('notes', 'un.txt'), 'utf8'), 'un'); assert.ok(has(a.share('deux.txt')) && has(a.share('trois.txt')));
  assert.ok(has(a.H('.claude', 'skills', 'perso-bureau', 'SKILL.md')) && has(a.H('.claude', 'skills', 'perso-portable', 'SKILL.md')) && has(a.H('.claude', '.credentials.json')));
}
const wiped = b => { assert.ok(!has(b.share()) && !has(b.H('.claude')) && !has(b.H('.claude.json')) && !has(path.join(b.tmp, 'csm-uploads'))); assert.ok(has(b.H('code', 'a.js')), 'code intact'); };
const order = async (a, b, o = {}, verified = true) => a.req('POST', '/api/wipe/remote', { dev: b.dev(), confirm: 'EFFACER', all: true, name: 'portable', ticket: await a.ticket('remote', verified), ...o });
const EVERYTHING = { share: true, account: true, claude: true, uninstall: true };

const wipeOf = async (a, dev) => (await a.api('GET', '/api/wipe/machines')).wipes.find(x => x.dev === dev);

test('deux machines : effacement complet ordonné à distance ; le serveur et l’autre machine gardent tout ; compte rendu reçu', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const before = s.kept(); assert.ok(before.tx.length >= 3);
    // nom et dernière vue : fiches chiffrées des machines, pas ce que dit le serveur
    const dev = b.dev(); s.env.DB.raw.exec(`UPDATE csm_devices SET name = 'bureau', seen = 1 WHERE dev = '${dev}'`);
    const d = (await a.api('GET', '/api/wipe/machines')).devices.find(x => x.dev === dev); assert.equal(d.name, 'portable'); assert.ok(d.seen > Date.now() - 2 * 3600e3); assert.equal(d.full, true);
    for (const name of ['', 'bureau']) assert.equal((await order(a, b, { name })).status, 409, 'nom exact exigé');
    b.set({ app: { ok: true, dir: '/factice/Claude Sessions.app' } });
    const from = s.log.length; assert.equal((await order(a, b)).status, 200);
    assert.equal(await b.ended(), 'fini'); wiped(b); assert.deepEqual(ls(b.DATA), [mark.FILE], 'reste le marqueur, pour le désinstalleur');
    assert.deepEqual(b.calls().map(c => c[0]).filter((c, i, l) => c !== l[i - 1]), ['relevé', 'stop', 'keychain', 'logout', 'keychain', 'programme', 'inspect', 'launch'], 'processus relevés avant de fermer les terminaux'); assert.equal(b.calls().find(c => c[0] === 'stop')[1], 1, 'relevé transmis');
    await intact(t, before);
    const w = await wipeOf(a, dev); assert.equal(w.state, 'uninstalling'); assert.equal(w.failed, ''); assert.equal(w.full, 1); assert.equal(w.scope, 'all');
    // rien parti de la machine après l'ordre, hormis la réception et le compte rendu, qui ne portent pas de chemin
    const mine = s.log.slice(from).filter(q => q.dev === dev || q.p === '/wipe/report'), i = mine.findIndex(q => q.p === '/wipe/done');
    assert.deepEqual(mine.slice(i).map(q => q.p), ['/wipe/done', '/wipe/report']); assert.equal(mine.at(-1).auth, false); assert.deepEqual(Object.keys(JSON.parse(mine.at(-1).body)).sort(), ['failed', 'proof', 'scope', 'state']); assert.ok(!mine.at(-1).body.includes(path.basename(TMP)));
    // désinstallation interrompue : relancée au démarrage suivant, trois fois au plus, puis Kalyxo repart vierge
    for (let k = 0; k < 2; k++) { await b.start(false); assert.equal(await b.ended(), 'fini'); }
    assert.equal(b.calls().filter(c => c[0] === 'launch').length, 3); await b.start(false); await b.ended(); assert.ok(!has(path.join(b.DATA, mark.FILE)));
    await b.start(); assert.equal((await b.api('GET', '/api/settings')).syncCode || '', ''); assert.deepEqual((await b.api('GET', '/api/wipe/result')).failed, ['uninstall'], 'dit sur place');
  } finally { await t.end(); }
});

// sur place, le serveur ne sait rien de l'effacement : seul l'arrêt de la synchro ici protège les autres machines
for (const far of [true, false]) test(`deux machines : coupure de courant au milieu (${far ? 'à distance' : 'sur place'}) ; la reprise ne propage rien et termine`, { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const before = s.kept(), dev = b.dev(); b.set({ crash: 'logout' });
    if (far) await order(a, b); else await b.wipe({ parts: EVERYTHING }).catch(() => { });
    assert.match(await b.ended(), /^(SIGKILL|1)$/);
    const m = mark.read(b.DATA); assert.deepEqual(m.parts, EVERYTHING); const raw = fs.readFileSync(path.join(b.DATA, mark.FILE), 'utf8'); assert.ok(!raw.includes(s.code) && !raw.includes(path.basename(TMP)), 'ni secret ni chemin');
    // pire cas : une partie du dossier partagé et des skills a déjà disparu, le code de synchro est encore là ; un échec déjà noté
    fs.rmSync(b.share('notes'), { recursive: true }); fs.rmSync(b.H('.claude', 'skills', 'perso-bureau'), { recursive: true }); assert.ok(fs.readFileSync(path.join(b.DATA, 'settings.json'), 'utf8').includes(s.code)); b.mark(x => { x.failed = ['vault']; });
    // reprise lente : plusieurs tours de synchro auraient le temps de partir avant que le code disparaisse
    b.set({ slow: 5000 }); const from = s.log.length;
    await b.start(false); await waitFor(async () => (await b.req('GET', '/')).status === 200, 15000, 'reprise');
    if (!far) { const r = await b.req('PUT', '/api/settings', { syncShare: true }); assert.equal(r.status, 409, 'plus rien ne se change pendant l’effacement'); }
    assert.equal(await b.ended(), 'fini'); wiped(b); assert.deepEqual(ls(b.DATA), [mark.RESULT]);
    assert.deepEqual(s.log.slice(from).filter(q => q.dev === dev && q.m !== 'GET').map(q => q.p).filter(p => p !== '/wipe/done'), [], 'rien envoyé pendant la reprise');
    await intact(t, before); assert.deepEqual(mark.result(b.DATA).failed.sort(), ['uninstall-admin', 'vault'], 'échec d’avant la coupure gardé');
    const w = await wipeOf(a, dev); if (!far) return assert.equal(w, undefined);
    assert.equal(w.state, 'partial'); assert.equal(w.failed.split(' ').sort().join(), 'uninstall-admin,vault');
  } finally { await t.end(); }
});

test('sur place, plus de 72 h après ou Kalyxo réinstallé : données de Kalyxo seulement, dit autrement dans chaque cas', { timeout: 240000 }, async () => {
  for (const [edit, code] of [[m => { m.at -= 80 * 3600e3; }, 'scope-reduced'], [m => { m.app = 'autre'; }, 'reinstalled']]) {
    const b = csm('portable'); await b.start(); put(b.share('un.txt')); b.set({ crash: 'logout' }); await b.wipe({ parts: EVERYTHING }).catch(() => { }); await b.ended(); b.mark(edit); put(b.share('nouveau.txt'));
    await b.start(false); assert.equal(await b.ended(), 'fini'); assert.ok(has(b.share('nouveau.txt')) && has(b.H('.claude', '.credentials.json')) && has(b.H('.claude.json')));
    await b.start(); assert.deepEqual((await b.api('GET', '/api/wipe/result')).failed, [code]); assert.equal((await b.req('DELETE', '/api/wipe/result')).status, 200); assert.equal((await b.api('GET', '/api/wipe/result')).failed, undefined); await b.kill();
  }
});
test('machine volée, interrompue, rallumée hors ligne des semaines après : tout est effacé quand même', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const dev = b.dev(); b.set({ crash: 'logout' }); await order(a, b); await b.ended(); assert.equal(mark.read(b.DATA).verified, true); b.mark(m => { m.at -= 40 * 864e5; }); s.ctl.down = () => true;
    await b.start(false); assert.equal(await b.ended(), 'fini'); wiped(b); assert.ok(b.calls().some(c => c[0] === 'logout'));
    s.ctl.down = null; await b.start(); await waitFor(async () => (await wipeOf(a, dev)).state === 'partial', 20000, 'compte rendu parti plus tard');
  } finally { await t.end(); }
});
test('machine volée puis Kalyxo réinstallé : compte Claude effacé tout de suite ; hors ligne, rien n’est réduit et rien ne se synchronise ; de retour en ligne, tout', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    b.set({ crash: 'relevé' }); await order(a, b); await b.ended(); b.mark(m => { m.app = 'autre'; }); s.ctl.down = () => true;
    await b.start(false); await waitFor(() => b.calls().some(c => c[0] === 'logout') && !has(b.H('.claude', '.credentials.json')), 20000, 'compte Claude effacé'); await sleep(2500);
    assert.ok(has(b.share('deux.txt')) && has(b.H('.claude', 'skills')) && fs.readFileSync(path.join(b.DATA, 'settings.json'), 'utf8').includes(s.code), 'rien d’autre'); const from = s.log.length; await sleep(1500); assert.ok(s.log.slice(from).every(q => q.p.startsWith('/sessions?since=0') || q.dev !== b.dev()), 'seulement la question');
    s.ctl.down = null; assert.equal(await b.ended(), 'fini'); wiped(b);
  } finally { await t.end(); }
});

const onlyCsm = x => assert.ok(has(x.share('notes', 'un.txt')) && has(x.H('.claude', '.credentials.json')) && has(x.H('.claude.json')) && has(x.H('.claude', 'skills', 'perso-portable', 'SKILL.md')) && !x.calls().some(c => ['logout', 'launch', 'inspect', 'keychain'].includes(c[0])));
test('signature refusée (forgée par le serveur) : données de Kalyxo seulement, signalé, jamais « terminé »', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const id = b.dev(); s.env.DB.raw.exec(`INSERT INTO csm_wipe_orders (space, dev, at, sig) VALUES ('${s.space}', '${id}', ${Date.now()}, '${hex(32)}')`); s.env.DB.raw.exec(`INSERT INTO csm_wipes (space, dev, at, origin) VALUES ('${s.space}', '${id}', ${Date.now()}, 'machine')`);
    assert.equal(await b.ended(), 'fini'); onlyCsm(b); const w = await wipeOf(a, id); assert.equal(w.state, 'partial'); assert.equal(w.failed, 'order-refused'); assert.equal(w.scope, 'csm');
  } finally { await t.end(); }
});
test('deux machines : ordre de l’administrateur → données de Kalyxo seulement ; compte rendu parti plus tard', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const before = s.kept(), dev = b.dev(); s.ctl.down = q => q.url === '/wipe/report'; await s.admin(dev);
    assert.equal(await b.ended(), 'fini'); onlyCsm(b);
    assert.deepEqual(ls(b.DATA), [mark.REPORT]); assert.equal(s.all('SELECT state FROM csm_wipe_orders')[0].state, 'started');
    s.ctl.down = null; await b.start(); await waitFor(() => s.all('SELECT state FROM csm_wipe_orders')[0].state === 'done', 15000, 'compte rendu renvoyé'); await waitFor(() => !has(path.join(b.DATA, mark.REPORT)), 5000, 'oublié');
    assert.equal((await wipeOf(a, dev)).scope, 'csm'); await intact(t, before);
  } finally { await t.end(); }
});

test('réception : 503, 429 et coupure ne valent pas « confirmé » ; les accès partent sans attendre ; la confirmation part avec le compte rendu', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const dev = b.dev(); let n503 = 0; s.ctl.answer = q => (q.url === '/wipe/done' ? [n503++ % 2 ? 429 : 503, {}] : null);
    const t0 = Date.now(); await order(a, b); assert.equal(await b.ended(), 'fini'); wiped(b); assert.ok(n503 >= 2); assert.ok(Date.now() - t0 < 40000);
    const w = await wipeOf(a, dev); assert.ok(w.done, 'reçu avec le compte rendu'); assert.equal(w.state, 'partial'); assert.equal(w.scope, 'all');
  } finally { await t.end(); }
});

test('ordre annulé puis rejoué par le serveur : refusé après renouvellement du numéro ; ordre illisible → 503, rien effacé', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const dev = b.dev(), q = `SELECT at, sig FROM csm_wipe_orders WHERE dev = '${dev}'`; s.ctl.down = r => r.headers['x-csm-dev'] === dev; assert.equal((await order(a, b)).status, 200); const old = s.all(q)[0]; assert.equal((await a.req('DELETE', '/api/wipe/remote/' + dev)).status, 200); assert.equal(s.all(q).length, 0); s.ctl.down = null;
    const nonce = () => JSON.parse(fs.readFileSync(path.join(b.DATA, 'wipe-nonce.json'), 'utf8')); const first = nonce().cur; await waitFor(async () => { await b.sync(); return nonce().prev !== first && nonce().cur !== first; }, 30000, 'numéro renouvelé deux fois'); await a.sync();
    s.env.DB.raw.exec(`ALTER TABLE csm_wipe_orders RENAME TO cassee`); s.env.DB.raw.exec(`INSERT INTO csm_wipes (space, dev, at, origin) VALUES ('${s.space}', '${dev}', 1, 'machine')`); await b.sync(); await sleep(1500); assert.ok(has(path.join(b.DATA, 'settings.json')) && !has(path.join(b.DATA, mark.FILE)), 'ordre illisible : attendre');
    s.env.DB.raw.exec(`ALTER TABLE cassee RENAME TO csm_wipe_orders`); s.env.DB.raw.exec(`INSERT INTO csm_wipe_orders (space, dev, at, sig) VALUES ('${s.space}', '${dev}', ${old.at}, '${old.sig}')`);
    assert.equal(await b.ended(), 'fini'); assert.ok(has(b.share('deux.txt')) && has(b.H('.claude', '.credentials.json'))); assert.equal((await wipeOf(a, dev)).failed, 'order-refused');
  } finally { await t.end(); }
});

test('ticket de l’app, nom exact et mot de passe maître : exigés pour effacer, ordre limité compris, quels que soient les en-têtes', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const orders = () => s.all('SELECT * FROM csm_wipes').length, dev = a.dev();
    assert.equal((await b.req('POST', '/api/wipe', { confirm: 'EFFACER' })).status, 403, 'jeton de l’API seul'); assert.equal((await b.req('POST', '/api/wipe/ticket', { app: 'x', kind: 'local' })).status, 403); assert.equal((await b.req('POST', '/api/wipe', { confirm: 'EFFACER', ticket: 'x' })).status, 403);
    const one = await b.ticket(); assert.equal((await b.req('POST', '/api/wipe', { confirm: 'non', ticket: one })).status, 400); assert.equal((await b.req('POST', '/api/wipe', { confirm: 'EFFACER', ticket: one })).status, 403, 'un seul usage'); assert.equal((await b.req('POST', '/api/wipe', { confirm: 'EFFACER', ticket: await b.ticket('remote', true) })).status, 403, 'ticket d’un autre geste');
    // ordre limité (app native) : mêmes ticket et nom
    const small = async o => b.req('POST', '/api/wipe/remote', { dev, confirm: 'EFFACER', ...o });
    assert.equal((await small({ name: 'bureau' })).status, 403, 'sans ticket'); assert.equal((await small({ ticket: await b.ticket('remote'), name: 'portable' })).status, 409, 'autre nom'); assert.equal(orders(), 0);
    // sans mot de passe maître ni Touch ID ou Windows Hello : ordre complet refusé, avec la marche à suivre
    const no = await order(b, a, { name: 'bureau' }, false); assert.equal(no.status, 403); assert.match(no.body.error, /mot de passe maître/); assert.equal((await order(b, a, { name: 'bureau', ticket: '' })).status, 403);
    const M = await b.api('POST', '/api/master/set', { password: 'motdepasse-long-1' }), h = { 'x-csm-master': M.ticket };
    assert.equal((await order(b, a, { name: 'bureau', password: 'faux' }, false)).status, 423, 'verrouillée');
    for (const x of [{}, { 'sec-fetch-mode': 'cors' }]) assert.equal((await b.req('POST', '/api/wipe', { confirm: 'EFFACER', ticket: await b.ticket() }, x)).status, 423);
    assert.equal((await b.req('GET', '/api/wipe/plan')).status, 423);
    // mot de passe maître posé : demandé même si l'empreinte a été acceptée (un programme du même compte peut se dire vérifié)
    const go = async (o, v) => b.req('POST', '/api/wipe/remote', { dev, confirm: 'EFFACER', all: true, name: 'bureau', ticket: await b.ticket('remote', v), ...o }, h);
    assert.equal((await go({ password: 'faux' }, true)).status, 403); assert.equal((await go({}, true)).status, 403); assert.equal(orders(), 0);
    s.ctl.answer = q => (q.url.startsWith('/sessions') && q.method === 'GET' ? [500, {}] : null); const stale = await go({ password: 'motdepasse-long-1' }, false); assert.equal(stale.status, 503, 'fiches pas relues : rien n’est signé'); assert.equal(orders(), 0); s.ctl.answer = null;
    assert.equal((await go({ password: 'motdepasse-long-1' }, false)).status, 200); assert.equal(orders(), 1);
  } finally { await t.end(); }
});

test('fiches reçues par une version sans numéro d’effacement : relues au démarrage, ordre complet possible', { timeout: 240000 }, async () => {
  const t = await pair(), { a, b } = t;
  try {
    const dev = b.dev(), f = path.join(a.DATA, 'sync-state.json'), full = async () => (await a.api('GET', '/api/wipe/machines')).devices.find(x => x.dev === dev)?.full; assert.equal(await full(), true); await b.kill(); await a.sync(); await a.kill();
    const st = JSON.parse(fs.readFileSync(f, 'utf8')); for (const m of Object.values(st.machines)) { delete m.wipe; m.version = '3.130.0'; } fs.writeFileSync(f, JSON.stringify(st)); await a.start(); await a.sync(); await waitFor(full, 15000, 'fiche relue');
  } finally { await t.end(); }
});

test('reprise : dossier partagé réglé seulement ; réglages perdus → dossier par défaut jamais effacé à sa place', { timeout: 240000 }, async () => {
  for (const lost of [false, true]) {
    const b = csm('portable'), far = b.H('mes-partages', 'csm'); put(path.join(b.DATA, 'settings.json'), JSON.stringify({ shareDir: far })); put(path.join(far, 'a.txt')); put(b.share('autre-chose.txt')); await b.start();
    b.set({ crash: 'inspect' }); await b.wipe({ parts: EVERYTHING }).catch(() => { }); await b.ended(); assert.ok(!has(far)); const f = path.join(b.DATA, 'settings.json'); assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).shareDir, far, 'gardé jusqu’à la fin'); if (lost) fs.rmSync(f);
    await b.start(false); assert.equal(await b.ended(), 'fini'); assert.ok(has(b.share('autre-chose.txt'))); assert.deepEqual(mark.result(b.DATA).failed.sort(), lost ? ['share', 'uninstall-admin'] : ['uninstall-admin']); assert.ok(!has(f)); await b.kill();
  }
});

test('sur place avec désinstallation : échecs affichés, l’application attend « J’ai lu », même après une coupure', { timeout: 240000 }, async () => {
  const b = csm('portable'); await b.start(); put(b.share('projet', '.git', 'HEAD')); b.set({ app: { ok: true, dir: '/factice/Claude Sessions.app' } });
  const seen = []; let ws = await b.ws(m => { if (m.t === 'wipe') seen.push(m); }); b.wipe({ parts: EVERYTHING }).catch(() => { });
  await waitFor(() => seen.some(m => m.phase === 'confirm'), 40000, 'échecs affichés'); assert.deepEqual(seen.find(m => m.phase === 'confirm').failed, ['share-git']); await sleep(1500); assert.ok(!b.calls().some(c => c[0] === 'launch'));
  await b.kill(); await b.start(); seen.length = 0; ws = await b.ws(m => { if (m.t === 'wipe') seen.push(m); }); await waitFor(() => seen.some(m => m.phase === 'confirm'), 10000, 'affichés de nouveau'); assert.equal((await b.req('PUT', '/api/settings', {})).status, 409);
  put(b.H('.claude', 'nouveau.md')); put(b.H('.claude.json')); // Claude Code relancé pendant l'attente
  assert.equal((await b.req('POST', '/api/wipe/continue', {})).status, 200); assert.equal(await b.ended(), 'fini'); assert.ok(has(b.H('.claude', 'nouveau.md')) && has(b.H('.claude.json')), 'reprise : rien d’effacé après la confirmation'); assert.equal(b.calls().filter(c => c[0] === 'launch').length, 1); ws.close(); await b.kill();
});

test('après « J’ai lu », sans coupure : seule la désinstallation suit, un ~/.claude recréé pendant l’attente reste', { timeout: 120000 }, async () => {
  const b = csm('portable'); await b.start(); put(b.share('projet', '.git', 'HEAD')); b.set({ app: { ok: true, dir: '/factice/Claude Sessions.app' } }); let shown = false; const ws = await b.ws(m => { if (m.t === 'wipe' && m.phase === 'confirm') shown = true; }); b.wipe({ parts: EVERYTHING }).catch(() => { });
  await waitFor(() => shown, 40000, 'échecs affichés'); assert.ok(!has(b.H('.claude'))); put(b.H('.claude', 'nouveau.md')); await b.req('POST', '/api/wipe/continue', {}); assert.equal(await b.ended(), 'fini'); assert.ok(has(b.H('.claude', 'nouveau.md'))); assert.ok(b.calls().some(c => c[0] === 'launch')); ws.close();
});
test('Kalyxo réinstallé, serveur jamais joint : après un long délai, on peut finir seulement les données de Kalyxo', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    b.set({ crash: 'relevé' }); await order(a, b); await b.ended(); b.mark(m => { m.app = 'autre'; }); s.ctl.down = () => true; await b.start(); const seen = [], ws = await b.ws(m => { if (m.t === 'wipe') seen.push(m); });
    assert.equal((await b.req('POST', '/api/wipe/continue', { csm: true })).status, 409, 'pas tout de suite'); await waitFor(() => seen.some(m => m.phase === 'waiting' && m.offer), 20000, 'proposé'); assert.equal((await b.req('POST', '/api/wipe/continue', {})).status, 409, 'choix explicite'); assert.ok(has(path.join(b.DATA, 'sessions.json')) || has(path.join(b.DATA, 'settings.json')));
    assert.equal((await b.req('POST', '/api/wipe/continue', { csm: true })).status, 200); assert.equal(await b.ended(), 'fini'); assert.ok(has(b.share('deux.txt')) && has(b.H('.claude', 'skills')) && !has(b.H('.claude', '.credentials.json'))); assert.ok(mark.result(b.DATA).failed.includes('reinstalled')); assert.ok(!has(path.join(b.DATA, 'settings.json'))); ws.close();
  } finally { await t.end(); }
});
test('marqueur abîmé : données de Kalyxo seulement, avec son propre texte', { timeout: 60000 }, async () => {
  const b = csm('portable'); await b.start(); await b.kill(); put(b.share('a')); put(path.join(b.DATA, mark.FILE), '{"parts":{"sh'); await b.start(false); await b.ended(); assert.ok(has(b.share('a')) && has(b.H('.claude.json'))); assert.deepEqual(mark.result(b.DATA).failed, ['damaged']);
});

test('conversations : dossier d’une session effacé avant son fichier, pour qu’une reprise la retrouve ; profil vidé dès que l’application reste', { timeout: 240000 }, async () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'wipe.js'), 'utf8'); assert.match(src, /conversations\.push\(t\.replace\([^)]*\), t\)/);
  const b = csm('portable'); await b.start(); await b.wipe({ parts: EVERYTHING }); await b.ended(); assert.ok(b.calls().some(c => c[0] === 'profil'), 'désinstallation impossible');
  await b.start(); await b.wipe({}); await b.ended(); assert.equal(b.calls().filter(c => c[0] === 'profil').length, 2); await b.kill();
  // l'app ne vide le profil que si on le lui demande, et le dit si elle ne l'a pas fait
  const { profileDone } = require('../lib/wipe'), d = path.join(TMP, 'profil'); fs.mkdirSync(d); assert.equal(await profileDone(d, { tries: 2, wait: 5 }), false); assert.ok(has(path.join(d, mark.PROFILE)));
  const t0 = setTimeout(() => fs.rmSync(path.join(d, mark.PROFILE)), 30); assert.equal(await profileDone(d, { tries: 50, wait: 5 }), true); clearTimeout(t0);
});

test('dossier temporaire, personnel et de données atteints par un lien (macOS : /var → /private/var) : données effacées, à distance comme sur place', { timeout: 120000, skip: IS_WIN }, async () => {
  const s = await syncServer(), b = csm('portable', { alias: true });
  try {
    await b.start(); await b.join(s.code); put(b.share('a.txt')); await b.sync(); await s.admin(b.dev()); assert.equal(await b.ended(), 'fini'); assert.deepEqual(ls(b.DATA), []); assert.ok(has(b.share('a.txt'))); assert.ok(!has(path.join(b.tmp, 'csm-uploads')));
    await b.start(); assert.deepEqual((await b.wipe({ parts: { share: true, account: true, claude: true } })).body.failed, []); await b.ended(); wiped(b); assert.deepEqual(ls(b.DATA), []);
  } finally { await b.kill().catch(() => { }); s.close(); }
});
test('essai réel : refusé partout sauf sur une machine jetable de GitHub, encore vierge', async () => {
  const { refuseReal } = await import('./wipe-real-guard.mjs'), ok = { env: { CI: 'true', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }, user: 'runner', platform: 'darwin', exists: () => '' }, no = o => refuseReal({ ...ok, ...o });
  assert.equal(no({}), ''); assert.equal(no({ user: 'runneradmin', platform: 'win32' }), '');
  for (const o of [{ env: {} }, { env: { CI: 'true' } }, { env: { ...ok.env, GITHUB_ACTIONS: '' } }, { env: { ...ok.env, RUNNER_ENVIRONMENT: 'self-hosted' } }, { env: { ...ok.env, CSM_CAGE: '1' } }, { user: os.userInfo().username === 'runner' ? 'x' : os.userInfo().username }, { user: 'runneradmin' }, { user: 'runner', platform: 'win32' }, { platform: 'linux' }, { exists: () => '~/.claude' }]) assert.ok(no(o), JSON.stringify(o));
  const src = fs.readFileSync(path.join(__dirname, 'wipe-real.mjs'), 'utf8'); assert.ok(src.indexOf('refuseReal({') < src.indexOf('execFileSync(\'/usr/bin/ditto\'') && /if \(why\) \{[^}]*process\.exit\(2\)/.test(src), 'refus avant toute action'); assert.ok(!/rmSync|unlink|rm -/.test(src), 'le script lui-même n’efface rien');
});
test('désinstallation interrompue puis Kalyxo réinstallé : la nouvelle application reste, et c’est dit', { timeout: 60000 }, async () => {
  const b = csm('portable'); await b.start(); b.set({ app: { ok: true, dir: '/factice/Claude Sessions.app' } }); await b.wipe({ parts: EVERYTHING }); await b.ended(); assert.equal(b.calls().filter(c => c[0] === 'launch').length, 1); b.mark(m => { m.app = 'autre'; m.helper = null; });
  await b.start(false); await b.ended(); assert.equal(b.calls().filter(c => c[0] === 'launch').length, 1); assert.deepEqual(mark.result(b.DATA).failed, ['reinstalled']); assert.ok(has(path.join(b.DATA, mark.PROFILE)) && !has(path.join(b.DATA, mark.FILE)));
});
test('Claude Code lancé ailleurs réécrit ~/.claude pendant l’effacement : repassé, et signalé s’il revient encore ; données v1 seulement pour l’application installée', async t => {
  const m = machine(), E = m.make(ALL); await E.access(); await E.data(); put(m.H('.claude/settings.json')); await E.again(); assert.ok(!has(m.H('.claude'))); assert.deepEqual(E.failed(), []);
  const real = fs.rmdirSync; t.mock.method(fs, 'rmdirSync', p => { real(p); if (p === m.H('.claude')) fs.mkdirSync(p); }); put(m.H('.claude/x')); await E.again(); assert.deepEqual(E.failed(), ['claude-data']);
  assert.match(fs.readFileSync(path.join(ROOT, 'lib', 'wipe.js'), 'utf8'), /legacy: ctx\.PORT === 7890 && !process\.env\.CSM_DATA \? LEGACY_DATA : ''/);
});
test('désinstallation : programme ou plan appartenant à un autre compte → rien', { skip: IS_WIN }, async t => {
  const a = fakeApp('darwin'), app = await U.inspect({ execPath: a.exe, appRoot: a.appRoot, platform: 'darwin', deps: a.deps }), h = U.launch({ app, home: a.home, DATA: a.DATA, deps: a.deps, tmp: a.tmp }), real = fs.statSync;
  for (const bad of [h.dir, path.join(h.dir, 'plan.json')]) { const k = t.mock.method(fs, 'statSync', (p, ...x) => { const s = real(p, ...x); if (p === bad) s.uid = 12345; return s; }); assert.equal(await U.finish(h.dir, { deps: a.deps, platform: 'darwin', env: a.env }), 'dossier'); k.mock.restore(); }
  assert.ok(has(a.dir) && a.ours.every(has));
});

test('aucune mise à jour de Kalyxo tant qu’un effacement est en cours', () => {
  const src = fs.readFileSync(path.join(ROOT, 'electron', 'updater.js'), 'utf8'), main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
  assert.match(src, /async function doInstall\(auto, relaunch\) \{\n\s*if \(locked\(\)\) throw/); assert.match(src, /const silentOk = \(\) => !locked\(\) &&/); assert.match(main, /locked: \(\) => !!readMark\(DATA\)/);
});

test('marqueur et réglages impossibles à écrire (ordre reçu) : rien de plus n’est effacé ; partage déjà traité : son absence n’est pas une disparition', { timeout: 240000 }, async () => {
  const t = await pair(), { a, b } = t;
  try {
    if (IS_WIN) return; fs.chmodSync(b.DATA, 0o500);
    const dev = b.dev(); await order(a, b); await b.ended(); assert.ok(has(b.share('deux.txt')) && has(b.H('.claude', 'skills')), 'données gardées'); const w = await wipeOf(a, dev); assert.ok(w.failed.split(' ').includes('settings') && w.failed.split(' ').includes('csm-data')); assert.equal(w.state, 'partial'); assert.ok(has(b.H('.claude.json')));
  } finally { fs.chmodSync(b.DATA, 0o700); await t.end(); }
  const c = csm('portable'); await c.start(); put(c.share('a')); c.set({ crash: 'inspect' }); await c.wipe({ parts: EVERYTHING }).catch(() => { }); await c.ended(); c.mark(m => { m.shareKnown = true; }); await c.start(false); await c.ended(); assert.deepEqual(mark.result(c.DATA).failed, ['uninstall-admin']); await c.kill();
});

test('sur place : cases décochées gardées, sans précision = comme avant ; refusé à distance ; ancien serveur accepté ; marqueur impossible → rien', { timeout: 240000 }, async () => {
  const t = await pair(true), { s, a, b } = t;
  try {
    const before = s.kept(), plan = await b.api('GET', '/api/wipe/plan'); assert.equal(plan.machine, 'portable'); assert.equal(plan.share, b.share()); assert.equal(plan.app, ''); assert.equal(plan.appWhy, 'uninstall-admin'); assert.equal(plan.shareWhy, '');
    for (const [m, p] of [['GET', '/api/wipe/plan'], ['POST', '/api/wipe'], ['POST', '/api/wipe/remote'], ['POST', '/api/wipe/ticket']]) assert.equal((await b.req(m, p, m === 'POST' ? { confirm: 'EFFACER', dev: a.dev() } : undefined, { 'x-csm-remote': '1' })).status, 403, p);
    assert.equal((await b.wipe({ confirm: 'effacer', parts: { share: true } })).status, 400);
    fs.mkdirSync(path.join(b.DATA, mark.FILE + '.tmp')); const no = await b.wipe({ parts: { share: true } }); assert.equal(no.status, 500); assert.ok(has(b.share('deux.txt')) && has(path.join(b.DATA, 'settings.json')), 'sans marqueur, rien ne commence'); fs.rmdirSync(path.join(b.DATA, mark.FILE + '.tmp'));
    const r = await b.wipe({ parts: { share: true, claude: false, account: false } });
    assert.deepEqual(r.body, { ok: true, failed: [], uninstall: false }); assert.equal(await b.ended(), 'fini'); assert.deepEqual(ls(b.DATA), []);
    assert.ok(!has(b.share()) && has(b.H('.claude', '.credentials.json')) && has(b.H('.claude', 'skills', 'perso-portable', 'SKILL.md'))); assert.ok(!b.calls().some(c => c[0] === 'logout'));
    await intact(t, before);
    await b.start(); put(b.share('garde.txt')); assert.deepEqual((await b.wipe()).body.failed, []); await b.ended(); assert.ok(has(b.share('garde.txt')) && has(b.H('.claude.json')));
  } finally { await t.end(); }
});

// ---------------------------------------------------------------- code de secours : la page Mon compte refait les calculs de l'app
test('code de secours : même clé, même fiche lue et même signature dans la page que dans l’app', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'sync-worker', 'src', 'account-page.js'), 'utf8'), a = src.indexOf('async function hkdf('), b = src.indexOf('function askRescue('); assert.ok(a > 0 && b > a);
  const norm = fs.readFileSync(path.join(__dirname, '..', 'sync-worker', 'src', 'sync-code-script.js'), 'utf8'), normalize = new Function(norm.slice(norm.indexOf('function normalize'), norm.indexOf('async function accessKey')) + 'return normalize;')();
  const code = 'ABCDEFGHJKMNPQRSTVWX', dev = 'abcdefabcdef', nonce = 'ab'.repeat(16), uid = 'csmcfg-machine-' + dev, asked = [];
  const card = d => ({ uid, updatedAt: 7, data: sync.sealJson(code, d, `s|${uid}|7`) });
  const make = d => { const f = new Function('api', 'var skey = null;' + src.slice(a, b) + '; return { hkdf: hkdf, hexOf: hexOf, open: async function (c) { skey = await wipeKeys(c); }, card: wipeCard, signWipe: async function (d, r) { return signWipe(d, await wipeCard(d, r)); } };'); return f(async (p, x) => { asked.push([p, x]); return { card: d && card(d) }; }); };
  const p = make({ dev, wipe: nonce }); await p.open(code);
  const rescue = sync.rescueCode(); assert.match(rescue, /^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/); assert.notEqual(rescue, sync.rescueCode());
  assert.equal(p.hexOf(await p.hkdf(normalize(rescue.toLowerCase()), 'csm-secours', 'v1', 32)), sync.rescueAuth(rescue));
  const o = await p.signWipe(dev, 'x'); assert.deepEqual(asked[0], ['/wipe-card', { dev, rescue: 'x' }]); assert.ok(sync.wipeSignOk(code, dev, o, [nonce])); assert.ok(!sync.wipeSignOk(code, dev, o, ['cd'.repeat(16)]));
  for (const d of [null, { dev }, { dev: 'fedcbafedcba', wipe: nonce }]) { const q = make(d); await q.open(code); await assert.rejects(q.signWipe(dev, 'x'), d === null ? /introuvable/ : d.dev === dev ? /ne sait pas tout effacer/ : /ne correspond pas/); }
});
// la page Mon compte, sans navigateur : son vrai code, appelé sur le vrai serveur de synchro
async function webPage(s) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'sync-worker', 'src', 'account-page.js'), 'utf8'), auth = Buffer.from(require('crypto').hkdfSync('sha256', s.key, 'csm-auth', 'v2', 32)).toString('hex'), url = s.url;
  const api = async (p, b) => { const r = await fetch(url + '/account' + p, { method: b ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + auth, 'content-type': 'application/json' }, body: b && JSON.stringify(b) }), j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j; };
  const a = src.indexOf('async function hkdf('), z = src.indexOf('function askRescue('), page = new Function('api', 'var skey = null;' + src.slice(a, z) + '; return { open: async function (c) { skey = await wipeKeys(c); }, card: wipeCard, signWipe: async function (d, r) { return signWipe(d, await wipeCard(d, r)); } };')(api); await page.open(s.key); return { api, card: page.card, signWipe: page.signWipe };
}
test('dernière machine perdue : effacée entièrement depuis Mon compte avec le code de secours ; sans lui, rien', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const dev = b.dev(), make = async (o = {}, v = true) => a.req('POST', '/api/wipe/rescue', { ticket: await a.ticket('rescue', v), ...o });
    assert.equal((await a.req('POST', '/api/wipe/rescue', {})).status, 403, 'sans ticket'); assert.equal((await a.req('POST', '/api/wipe/rescue', { ticket: await a.ticket('remote', true) })).status, 403, 'ticket d’un autre geste'); assert.equal((await make({}, false)).status, 403, 'sans preuve de présence');
    const web = await webPage(s); await assert.rejects(web.api('/wipe', { dev }), e => e.status === 403);
    const r = await make(); assert.equal(r.status, 200); const code = r.body.code; assert.ok((await a.api('GET', '/api/wipe/machines')).rescue > 0);
    // le code n'est gardé nulle part : ni sur les machines, ni sur le serveur
    const files = d => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => fs.readFileSync(path.join(f.parentPath, f.name), 'latin1')).join('\n'); for (const x of [code, code.replaceAll('-', ''), sync.rescueAuth(code)]) { assert.ok(!files(a.DATA).includes(x)); assert.ok(!JSON.stringify(s.all('SELECT * FROM csm_rescue')).includes(x)); }
    await a.kill(); b.set({ app: { ok: true, dir: '/factice/Kalyxo Sessions.app' } });
    await assert.rejects(web.signWipe(dev, hex(32)), e => e.status === 403); await assert.rejects(web.api('/wipe', { dev, rescue: sync.rescueAuth(sync.rescueCode()) }), e => e.status === 403);
    // la liste ment sur le nom : la fiche chiffrée dit le vrai
    await web.api('/device-name', { dev, name: 'bureau' }); const rescue = sync.rescueAuth(code); assert.equal((await web.card(dev, rescue)).name, 'portable');
    const order = await web.signWipe(dev, rescue); await web.api('/wipe', { dev, rescue, order });
    assert.equal(await b.ended(), 'fini'); wiped(b); await waitFor(async () => { const w = (await web.api('')).wipes.find(x => x.dev === dev); return w.state === 'uninstalling' && w.scope === 'all' && w.failed === ''; }, 15000, 'compte rendu visible sur la page');
  } finally { await t.end(); }
});
test('code de secours : suit le compte quand le code de synchro change', { timeout: 240000 }, async () => {
  const t = await pair(), { s, a, b } = t;
  try {
    const r = await a.api('POST', '/api/wipe/rescue', { ticket: await a.ticket('rescue', true) }), at = async x => (await x.api('GET', '/api/wipe/machines')).rescue, had = await at(a); assert.ok(had > 0);
    const h = s.all('SELECT space, h FROM csm_rescue')[0]; await a.api('POST', '/api/sync/rotate', { confirm: true }); await waitFor(async () => { await a.sync().catch(() => { }); const l = s.all('SELECT space, h FROM csm_rescue'); return l.length === 1 && l[0].space !== h.space; }, 60000, 'code passé au nouveau compte');
    assert.equal(s.all('SELECT h FROM csm_rescue')[0].h, h.h); assert.equal(await at(a), had); assert.ok(r.code); assert.ok(b);
  } finally { await t.end(); }
});
