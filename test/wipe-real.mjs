// Essai réel de l'effacement complet, avec désinstallation, sur une machine jetable GitHub (macOS ou Windows).
// NE JAMAIS LANCER AILLEURS : il installe l'application construite, pose de fausses données Claude aux vrais emplacements et sous
// les vrais noms, demande « Tout effacer » avec toutes les cases, puis cherche ce qui reste (disque, trousseau, préférences,
// registre). Refus de démarrer : test/wipe-real-guard.mjs.
// Usage (étape de workflow, après « npm run dist:mac » ou « npm run dist:win ») : node test/wipe-real.mjs [chemin du .app ou de l'installeur]
// Sans argument : cherché dans dist/. Code de sortie : 0 si rien ne reste et que les témoins sont intacts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { refuseReal } from './wipe-real-guard.mjs';

const MAC = process.platform === 'darwin', HOME = os.homedir(), H = (...a) => path.join(HOME, ...a), ROOT = path.join(import.meta.dirname, '..');
const APPDATA = process.env.APPDATA || H('AppData', 'Roaming'), LOCAL = process.env.LOCALAPPDATA || H('AppData', 'Local');
const DATA = MAC ? H('Library', 'Application Support', 'claude-sessions') : path.join(APPDATA, 'claude-sessions');
const APP = MAC ? '/Applications/Kalyxo Sessions.app' : path.join(LOCAL, 'Programs', 'claude-sessions-manager'), EXE = MAC ? path.join(APP, 'Contents', 'MacOS', 'Kalyxo Sessions') : path.join(APP, 'Claude Sessions.exe');
const there = p => { try { fs.lstatSync(p); return true; } catch { return false; } };

const why = refuseReal({ env: process.env, user: os.userInfo().username, platform: process.platform, exists: () => [APP, DATA, H('.claude'), H('.claude.json'), H('Kalyxo Drive')].find(there) || '' });
if (why) { console.error('ESSAI RÉEL REFUSÉ : ' + why); process.exit(2); }

const sleep = ms => new Promise(r => setTimeout(r, ms)), step = t => console.log('\n=== ' + t);
const run = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 180e3, ...o }); return { code: r.status, out: String(r.stdout || '') + String(r.stderr || '') }; };
const put = (p, txt) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
const until = async (what, ms, fn) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(1000); } console.log(`délai dépassé : ${what}`); return false; };
const failures = [], check = (what, ok, detail = '') => { console.log(`${ok ? 'ok    ' : 'ÉCHEC '} ${what}${ok || !detail ? '' : ' : ' + detail}`); if (!ok) failures.push(what); };

// ---------------------------------------------------------------- installation
step('installation de l’application construite');
const dist = path.join(ROOT, 'dist'), found = process.argv[2] || (MAC
  ? ['mac-arm64', 'mac-universal', 'mac'].map(d => path.join(dist, d, 'Kalyxo Sessions.app')).find(there)
  : (there(dist) ? fs.readdirSync(dist) : []).filter(f => /^Kalyxo-Sessions-Setup-.*\.exe$/.test(f)).map(f => path.join(dist, f))[0]);
if (!found || !there(found)) { console.error('application construite introuvable dans dist/'); process.exit(3); }
if (MAC) execFileSync('/usr/bin/ditto', [found, APP]); else execFileSync(found, ['/S'], { timeout: 300e3 });
if (!(await until('application installée', 120e3, () => there(EXE)))) process.exit(3);
if (MAC) console.log(run('/usr/bin/codesign', ['-dv', APP]).out.split('\n').filter(l => /^(Identifier|Signature)/.test(l)).join(' ; '), '; vérification :', run('/usr/bin/codesign', ['--verify', APP]).code);

// ---------------------------------------------------------------- fausses données
step('fausses données Claude, témoins à garder');
const ID = '11111111-1111-4111-8111-111111111111', CREDS = JSON.stringify({ claudeAiOauth: { accessToken: 'factice', refreshToken: 'factice', expiresAt: 1 } });
put(H('.claude', '.credentials.json'), CREDS); put(H('.claude', 'projects', '-essai', ID + '.jsonl'), JSON.stringify({ type: 'user', sessionId: ID }) + '\n'); put(H('.claude', 'skills', 'essai', 'SKILL.md'), '# essai\n'); put(H('.claude.json'), '{"oauthAccount":{}}'); put(H('.claude.json.backup'), '{}');
put(H('Kalyxo Drive', 'notes', 'essai.txt'), 'partage\n');
const code = H('code-temoin'), neighbour = MAC ? H('Library', 'Application Support', 'Claude', 'temoin.txt') : path.join(APPDATA, 'Claude', 'temoin.txt');
put(path.join(code, 'src', 'a.js'), '// témoin\n'); put(path.join(code, '.git', 'HEAD'), 'ref: x\n'); put(neighbour, 'autre logiciel\n'); put(H('Documents', 'temoin.txt'), 'document\n');
const inTrust = s => run('/usr/bin/security', ['find-generic-password', '-s', s]).code;
if (MAC) {
  const add = (s, v) => run('/usr/bin/security', ['add-generic-password', '-U', '-s', s, '-a', os.userInfo().username, '-w', v]).code;
  check('trousseau : faux élément posé sous le vrai nom', add('Claude Code-credentials', CREDS) === 0); add('Claude Code', 'factice'); add('temoin-autre-logiciel', 'garde');
}
// claude factice : note ses appels hors de tout ce qui est effacé
const calls = path.join(code, 'claude.log'), stub = path.join(code, 'claude-factice.js'); put(stub, `const a = process.argv.slice(2); require('fs').appendFileSync(${JSON.stringify(calls)}, a.join(' ') + '\\n'); if (a.includes('--version')) console.log('9.9.9 (Claude Code)'); if (a[0] === 'auth' && a[1] === 'status') console.log('{"loggedIn":true}');\n`);
const sum = () => [path.join(code, 'src', 'a.js'), path.join(code, '.git', 'HEAD'), neighbour, H('Documents', 'temoin.txt')].map(f => { try { return fs.readFileSync(f, 'utf8'); } catch { return f + ' DISPARU'; } }).join('|');
const others = () => (MAC ? fs.readdirSync('/Applications') : fs.readdirSync(path.join(LOCAL, 'Programs'))).filter(n => !/(claude|kalyxo).?sessions/i.test(n)).sort().join('|');
const before = { sum: sum(), others: others() };

// ---------------------------------------------------------------- lancement, puis effacement demandé comme le fait l'app
step('lancement de l’application');
const env = { ...process.env, CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${stub}"`, CSM_HIDE_WINDOW: '1' }; for (const k of ['ELECTRON_RUN_AS_NODE', 'CSM_DATA', 'CSM_PORT', 'CLAUDE_CONFIG_DIR']) delete env[k];
spawn(EXE, [], { detached: true, stdio: 'ignore', env }).unref();
const read = f => fs.readFileSync(path.join(DATA, f), 'utf8').trim(), URL_ = 'http://127.0.0.1:7890';
// en-têtes d'accès au serveur local : seul endroit à changer si l'authentification locale change
const headers = () => ({ 'x-csm-token': read('token'), 'content-type': 'application/json' });
const api = async (m, p, b) => { const r = await fetch(URL_ + p, { method: m, headers: headers(), body: b && JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) }; };
if (!(await until('serveur local', 120e3, async () => { try { return there(path.join(DATA, 'app-key')) && (await api('GET', '/api/version')).status === 200; } catch { return false; } }))) process.exit(3);
await sleep(8000); // premier lancement terminé : démarrage automatique posé, profil écrit
const secret = await api('POST', '/api/vault', { name: 'Essai', kind: 'secret', value: 'valeur-factice-essai' }); check('coffre : secret posé', secret.status < 300, JSON.stringify(secret.body));
if (MAC) check('coffre : présent dans le trousseau', inTrust('csm-coffre') === 0);
const REG = [String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`, String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall`, String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings`];
const inReg = k => run('reg.exe', ['query', k, '/s']).out.split(/\r?\n/).filter(l => /(claude|kalyxo).?sessions/i.test(l));
if (!MAC) console.log('registre avant :', REG.map(k => inReg(k).length).join(', '));
const plan = await api('GET', '/api/wipe/plan'); console.log('prévu :', JSON.stringify(plan.body)); check('l’application peut se retirer', !!plan.body?.app, plan.body?.appWhy);
const ticket = (await api('POST', '/api/wipe/ticket', { app: read('app-key'), kind: 'local' })).body?.ticket; check('ticket', !!ticket);

step('effacement complet, désinstallation comprise');
const wipe = api('POST', '/api/wipe', { confirm: 'EFFACER', ticket, parts: { share: true, account: true, claude: true, uninstall: true } }).catch(e => ({ error: e.message }));
// échecs éventuels : l'app attend « J'ai lu » ; affichés ici, puis confirmés
let answer = null; wipe.then(r => { answer = r; }); const t0 = Date.now(), H0 = headers();
while (!answer && Date.now() - t0 < 240e3) {
  await sleep(2000);
  try { const m = JSON.parse(read('wipe-pending.json')); if (m.phase === 'uninstall' && !m.read) { check('aucun échec avant la désinstallation', !m.failed?.length, (m.failed || []).join(', ')); await fetch(URL_ + '/api/wipe/continue', { method: 'POST', headers: H0, body: '{}' }); } } catch { /* pas encore, ou déjà parti */ }
}
console.log('réponse :', JSON.stringify(answer)); check('réponse sans échec', answer?.body?.ok === true && answer?.body?.uninstall === true, JSON.stringify(answer));
await until('application et données retirées', 240e3, () => !there(APP) && !there(DATA)); await sleep(15e3); // le programme détaché se supprime en dernier

// ---------------------------------------------------------------- ce qui reste
step('ce qui reste');
for (const [n, p] of [['application', APP], ['données', DATA], ['~/.claude', H('.claude')], ['~/.claude.json', H('.claude.json')], ['copie de ~/.claude.json', H('.claude.json.backup')], ['Kalyxo Drive', H('Kalyxo Drive')]]) check(n + ' supprimé', !there(p), there(p) && fs.statSync(p).isDirectory() ? fs.readdirSync(p).slice(0, 20).join(', ') : '');
const NAME = /(claude|kalyxo).?sessions/i, deep = (d, n) => { let out = []; let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return out; } for (const e of l) { const p = path.join(d, e.name); if (NAME.test(e.name)) out.push(p); else if (n > 0 && e.isDirectory()) out = out.concat(deep(p, n - 1)); } return out; };
const places = MAC ? [[H('Library'), 2], [H('Applications'), 0], ['/Applications', 0]] : [[APPDATA, 5], [LOCAL, 1], [H('Desktop'), 0]];
const left = places.flatMap(([d, n]) => deep(d, n)); check('aucun fichier au nom de Kalyxo', !left.length, left.join(', '));
const tmp = fs.readdirSync(os.tmpdir()).filter(n => /^csm-/.test(n)); check('dossier temporaire vide de Kalyxo', !tmp.length, tmp.join(', '));
if (MAC) {
  for (const s of ['Claude Code-credentials', 'Claude Code', 'csm-coffre', 'Claude Sessions Safe Storage', 'Kalyxo Sessions Safe Storage']) check(`trousseau : « ${s} » supprimé`, inTrust(s) === 44, 'code ' + inTrust(s));
  check('trousseau : élément d’un autre logiciel gardé', inTrust('temoin-autre-logiciel') === 0);
  check('préférences supprimées', run('/usr/bin/defaults', ['read', 'com.claude-sessions.app']).code !== 0);
  check('service arrêté', run('/bin/launchctl', ['print', `gui/${process.getuid()}/com.claude-sessions.server`]).code !== 0);
  console.log('élément d’ouverture (à lire) :', run('/usr/bin/osascript', ['-e', 'tell application "System Events" to get the name of every login item'], { timeout: 20e3 }).out.trim());
} else {
  for (const k of REG) { const l = inReg(k); check('registre : ' + k, !l.length, l.join(' ; ')); }
  check('tâche planifiée supprimée', run('schtasks.exe', ['/query', '/tn', 'Claude Sessions Manager']).code !== 0);
}
const procs = (MAC ? run('/bin/ps', ['-axo', 'comm=']) : run('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $_.ExecutablePath }'])).out.split(/\r?\n/).filter(l => /(Claude|Kalyxo) Sessions/.test(l)); check('plus aucun processus de Kalyxo', !procs.length, procs.join(', '));
check('claude auth logout appelé', there(calls) && /auth logout/.test(fs.readFileSync(calls, 'utf8')));
// vrai programme Claude Code, posé par le workflow (npm, sans compte) : retiré aussi
if (process.env.ESSAI_CLAUDE) { const w = run(MAC ? '/usr/bin/which' : 'where.exe', MAC ? ['-a', 'claude'] : ['claude']); check('programme Claude Code retiré', w.code !== 0, w.out.trim()); }
check('témoins intacts : code, documents, autre logiciel', sum() === before.sum); check('autres applications intactes', others() === before.others);
console.log(failures.length ? `\n${failures.length} ÉCHEC(S) :\n- ${failures.join('\n- ')}` : '\nTout est effacé, rien d’autre n’a bougé.');
process.exit(failures.length ? 1 : 0);
