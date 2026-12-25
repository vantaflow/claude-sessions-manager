'use strict';
// Désinstallation de l'application après l'effacement des données (lib/wipe.js).
// Ce fichier, lib/saferm.js et lib/psenv.js sont copiés dans un dossier temporaire, puis lancés à part (`node uninstall.js <dossier>`) :
// attendre la fin de Kalyxo, retirer ses réglages, caches, raccourcis et démarrages, puis l'application, et enfin lui-même.
// - macOS : le .app réellement lancé, après contrôle de son identifiant et de sa signature ; écarté d'un seul renommage, puis
//   effacé : une coupure ne laisse pas une moitié d'application dans Applications.
// - Windows : le désinstalleur installé avec l'application, en silencieux ; lancé en tout dernier.
// Jamais de droits administrateur : s'ils sont nécessaires, l'application reste et le compte rendu le dit (inspect).
// Les commandes du système passent par `deps` (fausses dans les tests).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { createRemover } = require('./saferm');
const { psEnv } = require('./psenv');

// deux noms : « Claude Sessions » jusqu'à la 3.129.3 (le profil de la fenêtre et le programme Windows le gardent), Kalyxo depuis
const APP_ID = 'com.claude-sessions.app', APPS = ['Claude Sessions', 'Kalyxo Sessions'], SERVER_LABEL = 'com.claude-sessions.server', TASK = 'Claude Sessions Manager';
const HELPER = /^csm-fin-[\w-]+$/, TMP_NAMES = /^csm-(uploads|engines|update\.log|update-\d+\.lock|quota-.+|idx-.+|envoi-.+|envintel-.+)$/;
const writable = p => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; } };
const text = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };

function realDeps({ exec = null } = {}) {
  const run = exec || ((cmd, args, { timeout = 30000, env = process.env } = {}) => new Promise(resolve => {
    execFile(cmd, args, { timeout, windowsHide: true, env: psEnv(env), cwd: os.tmpdir(), maxBuffer: 16 * 1024 * 1024 }, (e, out, err) => resolve({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out: String(out || ''), err: String(err || '') }));
  }));
  return {
    run, sleep: ms => new Promise(r => setTimeout(r, ms)),
    // processus dont l'exécutable est dans l'application, celui-ci excepté : { mine, others } (others : autres comptes de
    // l'ordinateur, jamais arrêtés) ; null : liste illisible, ne pas conclure que tout est arrêté
    async running(dir) {
      const win = process.platform === 'win32', uid = process.getuid?.();
      const r = win
        ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { "$($_.ProcessId) 0 $($_.ExecutablePath)" }'])
        : await run('/bin/ps', ['-axo', 'pid=,uid=,comm=']);
      if (r.code) return null;
      const l = r.out.split('\n').map(x => /^\s*(\d+)\s+(\d+)\s+(.*?)\s*$/.exec(x)).filter(m => m && Number(m[1]) !== process.pid && m[3].toLowerCase().startsWith((dir + path.sep).toLowerCase()));
      const ours = m => win || Number(m[2]) === uid;
      return { mine: l.filter(ours).map(m => Number(m[1])), others: l.filter(m => !ours(m)).map(m => Number(m[1])) };
    },
    stop: pid => { try { process.kill(pid, 'SIGTERM'); } catch { /* déjà sorti */ } },
    detach: (cmd, args, env) => { const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true, cwd: os.tmpdir(), env: env || process.env }); p.on('error', () => { }); p.unref(); return p.pid; },
  };
}
const owned = p => { try { return !process.getuid || fs.statSync(p).uid === process.getuid(); } catch { return false; } };

// Application lancée, et peut-elle être retirée d'ici ? → { ok, kind, dir, exe, uninstaller } ou { ok: false, code, why }
async function inspect({ execPath = process.execPath, appRoot, platform = process.platform, deps = realDeps() }) {
  const no = (code, why) => ({ ok: false, code, why });
  if (platform === 'darwin') {
    const dir = path.resolve(execPath, '..', '..', '..');
    if (!dir.endsWith('.app') || !(appRoot + path.sep).startsWith(dir + path.sep)) return no('uninstall', 'lancé hors de l’application');
    if (/(?:^\/Volumes\/)|(?:\/AppTranslocation\/)/.test(dir)) return no('uninstall', 'application lancée depuis une image disque');
    const id = await deps.run('/usr/bin/codesign', ['-dv', dir]), sig = await deps.run('/usr/bin/codesign', ['--verify', dir], { timeout: 60000 });
    if (id.code || sig.code || !new RegExp(`^Identifier=${APP_ID.replaceAll('.', String.raw`\.`)}$`, 'm').test(id.err + '\n' + id.out)) return no('uninstall', 'identifiant ou signature inattendus');
    if (!writable(path.dirname(dir)) || !writable(dir) || !owned(dir)) return no('uninstall-admin', 'droits administrateur nécessaires');
    return { ok: true, kind: 'mac', dir, exe: execPath };
  }
  if (platform === 'win32') {
    const dir = path.dirname(execPath), isFile = p => { try { return fs.lstatSync(p).isFile(); } catch { return false; } };
    const uninstaller = APPS.map(n => path.join(dir, `Uninstall ${n}.exe`)).reverse().find(isFile);
    if (/[\\/]WindowsApps[\\/]/i.test(execPath)) return no('uninstall-store', 'version du Microsoft Store');
    let name = ''; try { name = JSON.parse(text(path.join(appRoot, 'package.json'))).name; } catch { /* illisible */ }
    if (name !== 'claude-sessions-manager' || !(appRoot + path.sep).toLowerCase().startsWith((dir + path.sep).toLowerCase())) return no('uninstall', 'lancé hors de l’application');
    if (!uninstaller) return no('uninstall', 'programme de désinstallation introuvable');
    if (!writable(dir) || /^[a-z]:\\(Program Files|Windows)/i.test(dir)) return no('uninstall-admin', 'droits administrateur nécessaires');
    return { ok: true, kind: 'win', dir, exe: execPath, uninstaller };
  }
  return no('uninstall', 'système non géré');
}

// Tout ce que Kalyxo laisse hors de ses données et de l'application : liste attendue de lib/saferm.js
function leftovers({ home, platform, env = process.env, tmp = os.tmpdir() }) {
  const temp = { path: tmp, match: TMP_NAMES, local: true };
  if (platform === 'darwin') {
    const L = (...a) => path.join(home, 'Library', ...a), mine = /^com\.claude-sessions\.app(\.[\w.-]+)?$/;
    const launchers = APPS.map(n => path.join(home, 'Applications', `${n}.app`)).filter(p => text(path.join(p, 'Contents', 'Info.plist')).includes(`<string>${SERVER_LABEL}.launcher</string>`));
    return [
      ...APPS.map(n => ({ path: L('Application Support', n), profile: true })), ...APPS.flatMap(n => [{ path: L('Logs', n) }, { path: L('Caches', n) }]),
      { path: L('Caches'), match: mine }, { path: L('HTTPStorages'), match: mine }, { path: L('WebKit'), match: mine },
      { path: L('Preferences'), match: mine }, { path: L('Preferences', 'ByHost'), match: mine },
      { path: L('Saved Application State', APP_ID + '.savedState') }, { path: L('LaunchAgents', SERVER_LABEL + '.plist') },
      // petit lanceur créé par « kalyxo install », reconnu à son identifiant : jamais une vraie application du même nom
      ...launchers.map(p => ({ path: p })), temp,
    ];
  }
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming'), local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  return [...APPS.map(n => ({ path: path.join(roaming, n), profile: true })), { path: path.join(local, 'claude-sessions-manager-updater') },
    ...APPS.map(n => ({ path: path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${n}.lnk`) })), temp];
}

// Copie du programme dans un dossier temporaire à lui, puis lancement détaché → pid
function launch({ app, home = os.homedir(), DATA, server = process.pid, deps = realDeps(), tmp = os.tmpdir() }) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(tmp), 'csm-fin-')), real = fs.realpathSync(DATA); // 0700, à ce compte
  for (const f of ['uninstall.js', 'saferm.js', 'psenv.js']) fs.copyFileSync(path.join(__dirname, f), path.join(dir, f));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ home, data: real, link: real === DATA ? '' : DATA, server, app: { ...app } }), { mode: 0o600 });
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  return { dir, pid: deps.detach(app.exe, [path.join(dir, 'uninstall.js'), dir], env) };
}

// Programme détaché. → 'done', ou l'étape qui a échoué (le marqueur reste : Kalyxo réessaie à son prochain lancement)
async function finish(dir, { deps = realDeps(), platform = process.platform, env = process.env, tmp = path.dirname(dir), waitMs = 90000 } = {}) {
  if (!HELPER.test(path.basename(dir)) || !owned(dir) || !owned(path.join(dir, 'plan.json'))) return 'dossier';
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')), { home, data, link, app } = plan;
  const list = leftovers({ home, platform, env, tmp });
  const rm = createRemover({ home, tmp, expected: [...list.map(e => ({ local: true, ...e })), { path: data, repo: true, anyVolume: true }, ...(link ? [{ path: link, local: true }] : []), { path: dir, local: true }, ...(platform === 'darwin' ? [{ path: app.dir, local: true }] : [])] });
  const fail = async why => { await rm.remove(dir); return why; };
  // 1. fin de Kalyxo : attendue, puis demandée, aux seuls processus de l'application
  const t0 = Date.now(); let asked = 0;
  for (;;) {
    const r = await deps.running(app.dir), l = r?.mine;
    if (r && !l.length) { if (r.others.length) return fail('autre-compte'); break; }
    const t = Date.now() - t0;
    if (t > waitMs) return fail('encore-ouvert');
    if (l && t > waitMs / 3 && asked < 3) { asked++; for (const p of l) deps.stop(p); }
    await deps.sleep(500);
  }
  // 2. réglages, caches, journaux, raccourcis
  const sweep = async entries => {
    for (const e of entries) {
      if (!e.match) { await rm.remove(e.path); continue; }
      let names = []; try { names = fs.readdirSync(e.path); } catch { /* absent */ }
      for (const n of names) if (e.match.test(n)) await rm.remove(path.join(e.path, n));
    }
  };
  await sweep(list);
  // 3. ce que seul le système retire : service, tâche, trousseau, notifications
  if (platform === 'darwin') {
    await deps.run('/bin/launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${SERVER_LABEL}`]);
    for (const n of APPS) await deps.run('/usr/bin/security', ['delete-generic-password', '-s', `${n} Safe Storage`]);
  } else {
    await deps.run('schtasks.exe', ['/delete', '/tn', TASK, '/f']);
    await deps.run('reg.exe', ['delete', String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings` + '\\' + APP_ID, '/f']);
  }
  // 4. démarrage automatique : retiré par l'application elle-même (electron/main.js, --csm-leave), le plus tard possible ;
  // jusque-là, une coupure la fait revenir à l'ouverture de session, et elle reprend
  const own = { ...env }; delete own.ELECTRON_RUN_AS_NODE;
  await deps.run(app.exe, ['--csm-leave'], { timeout: 30000, env: own });
  if (platform !== 'darwin') for (const k of ['Run', String.raw`Explorer\StartupApproved\Run`]) for (const v of [APP_ID, ...APPS.map(n => `electron.app.${n}`)]) await deps.run('reg.exe', ['delete', String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion` + '\\' + k, '/v', v, '/f']);
  for (const e of list) if (e.profile) await rm.remove(e.path); // profils de fenêtre, recréés par --csm-leave
  // préférences macOS : gardées en mémoire par le système, qui réécrit le fichier. L'app ne tourne plus : oubliées par « defaults »,
  // puis le fichier est effacé ; refait une fois, une écriture déjà partie pouvant arriver après
  if (platform === 'darwin') for (let i = 0; i < 2; i++) {
    await deps.run('/usr/bin/defaults', ['delete', APP_ID]); await deps.run('/usr/bin/defaults', ['-currentHost', 'delete', APP_ID]);
    await deps.sleep(1500); await sweep(list.filter(e => e.match && path.basename(e.path).match(/^(Preferences|ByHost)$/)));
  }
  // 5. l'application, le reste des données (marqueur compris), puis ce programme
  if (platform === 'darwin') {
    const again = await inspect({ execPath: app.exe, appRoot: path.join(app.dir, 'Contents'), platform, deps });
    if (!again.ok || again.dir !== app.dir || rm.check(app.dir)) return fail('application');
    try { fs.renameSync(app.dir, path.join(dir, 'app')); } catch (e) { if (e.code !== 'EXDEV' || !(await rm.remove(app.dir)).ok) return fail('application'); }
    await rm.remove(data); if (link) await rm.remove(link); await rm.remove(dir);
    return 'done';
  }
  let file = false; try { file = path.dirname(app.uninstaller) === path.dirname(app.exe) && fs.lstatSync(app.uninstaller).isFile(); } catch { /* absent */ }
  if (!file) return fail('application');
  await rm.remove(data); if (link) await rm.remove(link); await rm.remove(dir);
  deps.detach(app.uninstaller, ['/S'], own);
  return 'done';
}

module.exports = { inspect, leftovers, launch, finish, realDeps, APP_ID, TMP_NAMES };
if (require.main === module) finish(process.argv[2] || '').then(r => process.exit(r === 'done' ? 0 : 1), () => process.exit(1));
