'use strict';
// Sortie standard fermée (app lancée sans console, terminal parent disparu) : une écriture lève EPIPE, qui
// deviendrait une « erreur JavaScript dans le processus principal ». Ces erreurs d'écriture sont ignorées.
for (const s of [process.stdout, process.stderr]) s?.on?.('error', () => { });
for (const k of ['log', 'info', 'warn', 'error']) {
  const orig = console[k].bind(console);
  console[k] = (...a) => { try { orig(...a); } catch { } };
}
require('../lib/tz').alignTimezone(); // avant tout usage de Date : suivre le fuseau du système
// Kalyxo Sessions — application de bureau (Windows / macOS).
// La fenêtre n'est qu'une vue : les sessions vivent dans le serveur local (processus séparé), qui continue
// de tourner quand on ferme ou quitte l'application.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, dialog, ipcMain, session, screen, Notification, nativeTheme, powerMonitor, powerSaveBlocker, systemPreferences } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execFile, execFileSync, spawnSync } = require('child_process');
const { ROOT, PORT, IS_WIN, IS_MAC, DATA } = require('../lib/config');

const ORIGIN = `http://127.0.0.1:${PORT}`;
const URL_ = `${ORIGIN}/`;
const SERVER = path.join(ROOT, 'server.js');
const ICON = path.join(ROOT, 'public', IS_WIN ? 'icon.ico' : 'icon.png');
const STATE = path.join(DATA, 'app-window.json');
const READY_MS = Number(process.env.CSM_READY_WATCH_MS) || 25000; // délai avant de vérifier qu'une page a démarré
const READY_MAX = Number(process.env.CSM_READY_MAX_MS) || 180e3;   // page qui tourne mais attend encore : recréée au-delà
// --hidden : démarrage de session ; hidden-once : relance après une mise à jour installée pendant que la fenêtre était cachée
const HIDDEN_ONCE = path.join(DATA, 'start-hidden-once');
// mise à jour installée seule pendant que la fenêtre était derrière une autre app : elle revient sans prendre le focus
const INACTIVE_ONCE = path.join(DATA, 'start-inactive-once');
const START_INACTIVE = (() => { try { fs.unlinkSync(INACTIVE_ONCE); return true; } catch { return false; } })();
const START_HIDDEN = process.argv.includes('--hidden') || (() => { try { fs.unlinkSync(HIDDEN_ONCE); return true; } catch { return false; } })();

app.setName('Kalyxo Sessions');
// Désinstallation (lib/uninstall.js) : lancée une dernière fois pour retirer son démarrage automatique, que seule l'app
// peut retirer ; ni fenêtre, ni serveur, ni verrou.
if (process.argv.includes('--csm-leave')) { app.dock?.hide?.(); if (IS_WIN) app.setAppUserModelId('com.claude-sessions.app'); void app.whenReady().then(() => { try { setLoginItem(false); } catch { } app.exit(0); }); return; }
// désinstallation en cours : l'app se ferme sans rien écrire ni relancer (le programme détaché attend sa fin)
const { leaving, PROFILE, read: readMark } = require('../lib/wipemark');
const leave = () => { if (!leaving(DATA)) return false; app.exit(0); return true; };
if (leave()) return;
// Autre port = instance séparée (tests, essais) : profil et verrou d'instance unique distincts.
if (PORT !== 7890) app.setPath('userData', path.join(DATA, 'electron'));
// profil de la fenêtre : dossier d'avant le changement de nom (3.129.4), gardé pour ne perdre ni réglages d'affichage ni verrou
// d'instance unique. Dossier des applications inconnu de Windows (profil abîmé, essais) : celui qu'Electron choisit
else try { app.setPath('userData', path.join(app.getPath('appData'), 'Claude Sessions')); } catch (e) { console.error('profil de la fenêtre :', e.message); }
const APP_ID = 'com.claude-sessions.app';
if (IS_WIN) app.setAppUserModelId(APP_ID); // notifications Windows rattachées à l'app
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let win = null;
let tray = null;
let quitting = false;
// Préférences de fenêtre transmises par la page (réglages du serveur) ; valeurs par défaut en attendant.
const prefs = { closeToTray: true };
let attention = 0;
let updates = null; // electron/updater.js
// Journal des mises à jour (DATA/update.log, 256 Ko max) : dit pourquoi une installation automatique attend.
let lastWhy = null;
// Erreur imprévue du processus principal : écrite dans le journal, l'app continue (sinon Electron ouvre une fenêtre
// d'erreur bloquante, vue sur un événement tardif d'une fenêtre détruite)
process.on('uncaughtException', e => updLog(`[erreur] ${e?.stack || e}`));
function updLog(m) {
  try { console.log(m); } catch { } // EPIPE possible, levé tout de suite sous Windows
  try {
    const f = path.join(DATA, 'update.log');
    try { if (fs.statSync(f).size > 256e3) fs.renameSync(f, f + '.1'); } catch { }
    fs.appendFileSync(f, `${new Date().toISOString()} ${m}\n`);
  } catch { }
}

// macOS : sans signature Apple (identifiant d'équipe), le centre de notifications refuse l'app
// (UNErrorDomain 1 « Notifications are not allowed ») et masque aussi la pastille du Dock — sans
// aucune erreur côté Electron. On le détecte une fois pour passer par des replis.
let macNative = null;
function macNotificationsAllowed() {
  if (macNative !== null) return macNative;
  if (!IS_MAC) return (macNative = true);
  try {
    const bundle = path.resolve(process.execPath, '..', '..', '..');
    const r = spawnSync('/usr/bin/codesign', ['-dv', bundle], { encoding: 'utf8', timeout: 3000 });
    const team = (/TeamIdentifier=(.+)/.exec(r.stderr || '') || [])[1];
    macNative = !!team && team.trim() !== 'not set';
  } catch { macNative = false; }
  return macNative;
}

// Notification système. Repli macOS (app non signée) : celle d'AppleScript, toujours autorisée, sans action au clic.
const liveNotes = new Set(); // référence gardée jusqu'au clic / à la fermeture (sinon l'événement « click » est perdu)
function notify(title, body, sessionId) {
  const clean = v => String(v || '').replace(/[\u0000-\u001f]+/g, ' ').slice(0, 300);
  title = clean(title) || 'Kalyxo Sessions'; body = clean(body);
  // instances de test (fenêtre cachée) : rien n'apparaît sur le bureau de l'utilisateur
  if (process.env.CSM_HIDE_WINDOW) return IS_MAC && !macNotificationsAllowed() ? 'applescript' : Notification.isSupported() ? 'native' : 'unsupported';
  if (IS_MAC && !macNotificationsAllowed()) {
    execFile('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', title, body], () => { }); // NOSONAR titre et texte passés en argv, jamais dans le script
    return 'applescript';
  }
  if (!Notification.isSupported()) return 'unsupported';
  const n = new Notification({ title, body, silent: true });
  liveNotes.add(n);
  n.on('click', () => { liveNotes.delete(n); if (sessionId) send(`select:${sessionId}`); else showWindow(); });
  n.on('close', () => liveNotes.delete(n));
  n.show();
  return 'native';
}

// Lecture d'un réglage du serveur (le jeton est dans le dossier de données, lisible par l'utilisateur seul).
function serverGet(p) {
  return new Promise(resolve => {
    let token = ''; try { token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim(); } catch { }
    const req = http.get(`${ORIGIN}${p}`, { headers: { 'X-CSM-Token': token }, timeout: 2000 }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// ---------------------------------------------------------------- serveur
function isUp() {
  return new Promise(resolve => {
    const req = http.get(URL_, { timeout: 800 }, res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// Une app lancée depuis le Finder / le Dock n'a pas le PATH du shell (claude, git, node… introuvables).
function loginShellPath() {
  if (!IS_MAC) return process.env.PATH;
  try {
    const sh = process.env.SHELL || '/bin/zsh';
    const out = execFileSync(sh, ['-ilc', 'printf "__P__%s__P__" "$PATH"'], { encoding: 'utf8', timeout: 10000 });
    return (out.match(/__P__(.*)__P__/) || [])[1] || process.env.PATH;
  } catch { return process.env.PATH; }
}

// Un seul lancement à la fois (premier démarrage, page en échec de chargement, surveillance) : jamais deux serveurs.
let starting = null;
function ensureServer() {
  if (!starting) starting = startServer().finally(() => { starting = null; });
  return starting;
}
async function startServer() {
  if (leave()) return false;
  if (await isUp()) return true;
  fs.mkdirSync(DATA, { recursive: true });
  // Electron lui-même en mode Node : aucune installation de Node.js requise. Détaché = survit à l'app.
  // langue préférée du système (Node lancé depuis le Finder ne la connaît pas : il répondrait en-US)
  let sysLang = '';
  try { sysLang = (app.getPreferredSystemLanguages?.()[0] || app.getLocale() || '').slice(0, 2).toLowerCase(); } catch { }
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', PATH: loginShellPath(), CSM_SYS_LANG: sysLang };
  // sortie d'erreur gardée (3.94.1) : un plantage natif (module natif, mémoire) n'écrit rien dans server.log
  const errLog = path.join(DATA, 'server-stderr.log');
  let err = 'ignore';
  try {
    try { if (fs.statSync(errLog).size > 2e6) fs.renameSync(errLog, errLog + '.1'); } catch { }
    fs.appendFileSync(errLog, `--- ${new Date().toISOString()} lancement du serveur par l'app ---\n`);
    err = fs.openSync(errLog, 'a');
  } catch { }
  spawn(process.execPath, [SERVER, `--port=${PORT}`], { cwd: ROOT, env, detached: true, stdio: ['ignore', 'ignore', err], windowsHide: true }).unref();
  if (typeof err === 'number') try { fs.closeSync(err); } catch { }
  for (let i = 0; i < 150; i++) { if (await isUp()) return true; await new Promise(r => setTimeout(r, 200)); }
  return false;
}

// Surveillance (3.94.1) : le serveur est détaché ; s'il meurt, personne ne le voyait et la fenêtre restait figée
// sur des statuts périmés. Toutes les 5 s : s'il ne répond pas, on regarde si quelqu'un écoute encore sur le port.
// Personne (deux fois de suite) : mort, relancé ; la page se reconnecte seule et les sessions reviennent. Port
// occupé mais sans réponse : serveur figé (il arrive qu'il le soit une minute) : on attend, sans jamais tuer.
let serverPaused = 0; // arrêt ou relance volontaire en cours
function portTaken() {
  return new Promise(resolve => {
    const sock = require('net').connect({ port: PORT, host: '127.0.0.1' });
    const done = v => { sock.destroy(); resolve(v); };
    // un serveur figé accepte la connexion aussitôt (c'est le système qui répond) ; sous Windows, un refus met jusqu'à
    // ~2 s : délai dépassé = personne n'écoute
    sock.setTimeout(4000, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', e => done(e.code !== 'ECONNREFUSED'));
  });
}
function watchServer() {
  let dead = 0, frozenSince = 0, busy = false;
  setInterval(async () => {
    if (leave()) return;
    void resetProfile();
    if (busy || serverPaused || starting || quitting) return;
    busy = true;
    try {
      if (await isUp()) {
        if (frozenSince) updLog(`[serveur] répond de nouveau après ${Math.round((Date.now() - frozenSince) / 1000)} s sans réponse`);
        dead = 0; frozenSince = 0; return;
      }
      if (await portTaken()) {
        dead = 0;
        if (!frozenSince) { frozenSince = Date.now(); updLog('[serveur] ne répond plus mais tient toujours son port (figé) : on attend'); }
        return;
      }
      if (++dead < 2 || serverPaused) return;
      updLog('[serveur] arrêté sans prévenir (plus rien sur le port) : relance automatique ; détails dans server.log et server-stderr.log');
      dead = 0; frozenSince = 0;
      const ok = await ensureServer();
      updLog(ok ? '[serveur] relancé : la page se reconnecte' : '[serveur] relance impossible');
    } catch (e) { updLog(`[serveur] surveillance : ${e.message}`); } finally { busy = false; }
  }, Number(process.env.CSM_WATCH_MS) || 5000).unref();
}

const windowAway = () => !win || win.isDestroyed() || !win.isVisible() || win.isMinimized();
// en arrière-plan : réduite, cachée, ou derrière une autre app (sans le focus) — l'utilisateur fait autre chose
const inBackground = () => windowAway() || !win.isFocused();

// Arrêt propre : le serveur mémorise les sessions ouvertes et fait une dernière synchro (≤ 12 s) avant de sortir.
// Demandé par /api/shutdown (sous Windows, process.kill termine le processus net, sans synchro) ; serveur
// injoignable ou toujours là après 20 s : arrêt forcé.
function serverPost(p) {
  return new Promise(resolve => {
    let token = ''; try { token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim(); } catch { }
    const req = http.request(`${ORIGIN}${p}`, { method: 'POST', headers: { 'X-CSM-Token': token, 'Content-Length': 0 }, timeout: 3000 }, res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false)); req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end();
  });
}
async function stopServer() {
  serverPaused++;
  try { await stopServerNow(); } finally { setTimeout(() => { serverPaused--; }, 15000); } // le temps de la relance qui suit
}
async function stopServerNow() {
  let pid = 0; try { pid = Number(fs.readFileSync(path.join(DATA, 'server.pid'), 'utf8')); } catch { }
  if (await serverPost('/api/shutdown')) for (let i = 0; i < 100 && (await isUp()); i++) await new Promise(r => setTimeout(r, 200));
  if (!(await isUp())) return;
  try { if (pid) process.kill(pid, IS_WIN ? undefined : 'SIGTERM'); } catch { } // SIGTERM : les sessions ouvertes sont mémorisées
  for (let i = 0; i < 75 && (await isUp()); i++) await new Promise(r => setTimeout(r, 200));
}

// ---------------------------------------------------------------- fenêtre
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    const visible = screen.getAllDisplays().some(d => {
      const a = d.workArea;
      return s.x < a.x + a.width - 100 && s.x + s.width > a.x + 100 && s.y >= a.y - 10 && s.y < a.y + a.height - 100;
    });
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized };
  } catch { return { width: 1400, height: 900 }; }
}
function saveState() {
  if (!win || win.isDestroyed()) return;
  try { fs.writeFileSync(STATE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { }
}

const sameOrigin = url => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };
const external = url => { try { return ['http:', 'https:', 'mailto:'].includes(new URL(url).protocol); } catch { return false; } };

// Windows : icône hors du programme, pour la fenêtre et les raccourcis (voir winicon.js). Paquet du Store : géré par Windows
function windowsIcon(w) {
  if (!IS_WIN || !app.isPackaged || process.windowsStore) return;
  try {
    const { stableIcon, linkDirs, repairLinks } = require('./winicon');
    const icon = stableIcon(ICON, DATA), exe = process.execPath;
    w.setAppDetails({ appId: APP_ID, appIconPath: icon, appIconIndex: 0, relaunchCommand: `"${exe}"`, relaunchDisplayName: 'Kalyxo Sessions' });
    const done = PORT === 7890 ? repairLinks({ shell, dirs: linkDirs(app.getPath('desktop'), app.getPath('appData')), exe, icon, appId: APP_ID, log: m => console.error('icône :', m) }) : [];
    // l'explorateur relit ses icônes sans fermer la session Windows
    if (done.length) execFile(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'ie4uinit.exe'), ['-show'], { windowsHide: true }, () => { });
  } catch (e) { console.error('icône :', e.message); }
}

function createWindow({ hidden = false } = {}) {
  const st = loadState();
  win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width || 1400, height: st.height || 900, minWidth: 760, minHeight: 480,
    title: 'Kalyxo Sessions', icon: ICON, show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#16181c' : '#f4f1ec', autoHideMenuBar: true,
    // Windows : barre de titre fondue dans la barre de l'app (boutons Réduire / Agrandir / Fermer dessinés par Windows
    // dans la barre de session, à ses couleurs, mises à jour par la page : csm:titlebar)
    ...(IS_WIN ? { titleBarStyle: 'hidden', titleBarOverlay: { color: nativeTheme.shouldUseDarkColors ? '#16181c' : '#f4f1ec', symbolColor: nativeTheme.shouldUseDarkColors ? '#e8e6e3' : '#1f1d1a', height: 46 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      spellcheck: false, backgroundThrottling: false, // le terminal reste réactif quand la fenêtre est en arrière-plan
    },
  });
  if (st.maximized) win.maximize();
  windowsIcon(win);

  // Navigation verrouillée sur le serveur local ; tout lien externe part dans le navigateur par défaut.
  // page affichée au moment du clic (pas un état retenu) : celle d'une autre machine n'ouvre jamais rien dans le navigateur
  const atHome = () => { try { return sameOrigin(win.webContents.getURL()); } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => { if (external(url) && !sameOrigin(url) && atHome()) shell.openExternal(url); return { action: 'deny' }; });
  // pilotage à distance (lib/remote/pilot.js) : la fenêtre peut ouvrir le mandataire local d'une autre machine,
  // seulement à l'origine exacte annoncée par la page de cette machine (IPC csm:pilot-origin), y rester, puis
  // revenir ; les appels natifs (IPC) restent réservés à la page de cette machine (trusted), et la page d'une autre
  // machine n'ouvre pas de lien dans le navigateur
  win.webContents.on('will-navigate', (e, url) => {
    // une autre machine ne ramène la fenêtre que sur l'accueil de CSM (« Revenir sur cette machine »), sans rien y préremplir
    if (sameOrigin(url)) { if (!atHome() && !/^\/?$/.test(url.slice(ORIGIN.length))) e.preventDefault(); return; }
    let u = null; try { u = new URL(url); } catch { }
    if (u && pilotAllowed && u.origin === pilotAllowed) return;
    e.preventDefault();
    if (external(url) && atHome()) shell.openExternal(url);
  });
  win.webContents.on('will-attach-webview', e => e.preventDefault());

  win.once('ready-to-show', () => { if (process.env.CSM_HIDE_WINDOW || hidden) return; if (!START_HIDDEN || win.__forceShow) { if (START_INACTIVE && !win.__forceShow) win.showInactive(); else win.show(); } }); // CSM_HIDE_WINDOW : tests automatiques, rien à l'écran
  win.on('close', e => {
    saveState();
    if (quitting) return;
    if (prefs.closeToTray) { e.preventDefault(); toTray(); } // fermer = masquer (notifications, sessions continuent)
    else if (updates?.readyOnQuit?.()) { e.preventDefault(); quitApp().catch(() => { }); } // version prête : installée en quittant
    else { quitting = true; } // fermer = quitter l'app ; le serveur et les sessions continuent
  });
  // Réduire : dans la barre des tâches / le Dock, comme toute fenêtre ; la zone de notification se choisit dans
  // un menu (⋯, palette, icône de la zone de notification, Fenêtre sur macOS).
  for (const ev of ['resize', 'move']) win.on(ev, debounce(saveState, 500));
  // fenêtre détruite (recréée par recoverWindow) : un événement tardif ne touche plus l'objet détruit
  win.on('focus', () => { if (!win || win.isDestroyed()) return; win.flashFrame(false); updates?.onFocus?.(); });
  // F5 recharge la fenêtre (Windows n'a pas de barre de menus ; Ctrl+R reste à Claude : recherche dans l'historique)
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F5' && !i.control && !i.alt && !i.meta) { e.preventDefault(); reloadWindow(); }
  });
  win.on('show', () => { if (win && !win.isDestroyed()) updates?.onFocus?.(); });
  // fermeture de la session Windows ou extinction : synchro tout de suite (le serveur s'arrête avec)
  win.on('query-session-end', () => { serverPost('/api/sync/now?ending=1').catch(() => { }); });

  // Affichage tué (mémoire saturée, plantage) ou figé : la fenêtre resterait noire, et Cmd+R n'y peut
  // rien puisqu'il n'y a plus de page pour l'exécuter. On recrée la fenêtre ; serveur et sessions intacts.
  let frozen = null;
  win.webContents.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit') recoverWindow(`affichage arrêté (${d.reason})`); });
  win.on('unresponsive', () => { clearTimeout(frozen); frozen = setTimeout(() => recoverWindow('affichage figé depuis 20 s'), 20000); });
  win.on('responsive', () => clearTimeout(frozen));
  win.on('closed', () => { clearTimeout(frozen); clearTimeout(unready); });

  // Page restée inachevée (vu après un plantage du GPU : squelette affiché, script jamais lancé, aucune
  // connexion au serveur, sans que l'affichage soit « figé » au sens d'Electron) : on recrée la fenêtre.
  // Page encore en chargement, ou dont le script tourne et attend le serveur (premier lancement après l'allumage :
  // ouverture de session et sessions Claude relancées en même temps) : on la laisse finir, recréer ne ferait que
  // tout recommencer ; au-delà de READY_MAX seulement, elle est recréée.
  let unready = null;
  const w = win;
  const watchReady = () => {
    clearTimeout(unready);
    const since = Date.now();
    let noted = false;
    const check = async () => {
      if (w.isDestroyed()) return;
      const st = await Promise.race([
        w.webContents.executeJavaScript('[document.documentElement.dataset.boot || "", document.documentElement.dataset.ready || ""].join("|")', true).catch(() => ''),
        new Promise(r => setTimeout(() => r(''), 5000)),
      ]);
      if (w.isDestroyed() || w !== win || st.endsWith('|1')) return;
      // script lancé qui attend le serveur, ou page sans réponse parce que le serveur ne répond pas encore ;
      // page servie dont le script n'a jamais démarré (plantage du GPU) : recréée
      const waiting = st.startsWith('1|') || (!st && !(await isUp()));
      if (waiting && Date.now() - since < READY_MAX) {
        if (!noted) { noted = true; updLog(`[fenêtre] page lente à démarrer (${st ? 'attente du serveur' : 'serveur pas encore prêt'}) : on la laisse finir`); }
        unready = setTimeout(check, 5000);
        return;
      }
      recoverWindow(`page pas prête après ${Math.round((Date.now() - since) / 1000)} s (${!st ? 'page sans réponse' : st.startsWith('1|') ? 'attente du serveur' : 'script jamais lancé'})`);
    };
    unready = setTimeout(check, READY_MS);
  };
  win.webContents.on('did-start-loading', watchReady);

  win.webContents.on('did-fail-load', async (e, code, desc, url, isMain) => {
    if (!isMain) return;
    // Serveur pas encore prêt ou arrêté : on le relance puis on recharge.
    // fenêtre capturée (w) : le global win a pu être recréé ou remis à null entre-temps
    if (await ensureServer()) setTimeout(() => !w.isDestroyed() && w.loadURL(URL_), 300);
    else (process.env.CSM_HIDE_WINDOW ? (t, m) => console.error(m) : dialog.showErrorBox)('Kalyxo Sessions', `Le serveur local ne démarre pas.\n\nJournal : ${path.join(DATA, 'server.log')}`);
  });
  win.loadURL(URL_);
}

// Recrée la fenêtre après un plantage de l'affichage ou du GPU, en gardant son état (visible ou cachée).
// Machine encore saturée (3 reprises en 1 min) : on attend 15 s au lieu d'1 pour ne pas boucler.
let recoveries = [], recoverTimer = null;
function recoverWindow(why, delay) {
  if (quitting || recoverTimer) return;
  const now = Date.now();
  recoveries = recoveries.filter(t => now - t < 60000);
  delay ??= recoveries.length >= 3 ? 15000 : 1000;
  updLog(`[fenêtre] ${why} : recréation dans ${delay / 1000} s`);
  recoverTimer = setTimeout(() => {
    recoverTimer = null;
    if (quitting) return;
    recoveries.push(Date.now());
    const visible = !!win && !win.isDestroyed() && win.isVisible();
    if (win && !win.isDestroyed()) { saveState(); win.destroy(); }
    win = null;
    if (visible) showWindow(); else createWindow({ hidden: true });
  }, delay);
}

// Recharger : simple rechargement si la page vit, sinon recréation de la fenêtre.
function reloadWindow() {
  if (!win || win.isDestroyed() || win.webContents.isCrashed()) recoverWindow('rechargement demandé', 0);
  else win.webContents.reloadIgnoringCache();
}

// Masque la fenêtre (plus d'entrée dans la barre des tâches) ; la 1re fois, explique où elle est passée.
// macOS : fermer (Cmd+W) garde l'icône du Dock, comme toute app Mac (un clic la rouvre) ; seul le choix explicite
// « Réduire dans la barre des menus » l'enlève aussi du Dock.
function toTray(explicit = false) {
  if (!win || win.isDestroyed()) return;
  win.hide();
  if (IS_MAC && explicit) app.dock?.hide?.();
  const flag = path.join(DATA, 'app-tray-hint');
  if (tray && !fs.existsSync(flag)) {
    try { fs.writeFileSync(flag, new Date().toISOString()); } catch { }
    const msg = IS_WIN
      ? 'Kalyxo Sessions continue en arrière-plan, avec tes sessions. Clique sur son icône près de l’horloge pour la rouvrir (si elle n’est pas visible : flèche ^).'
      : 'Kalyxo Sessions continue en arrière-plan, avec tes sessions. Rouvre-la depuis le Dock ou son icône dans la barre des menus.';
    if (IS_WIN && tray.displayBalloon) tray.displayBalloon({ title: 'Kalyxo Sessions', content: msg, iconType: 'info' });
    else notify('Kalyxo Sessions', msg);
  }
}

function showWindow() {
  if (IS_MAC) app.dock?.show?.();
  if (!win || win.isDestroyed()) createWindow();
  win.__forceShow = true;
  if (win.isMinimized()) win.restore();
  if (process.env.CSM_HIDE_WINDOW) return;
  win.show(); win.focus();
}
const send = (action) => { showWindow(); win.webContents.send('csm:action', action); };

// ---------------------------------------------------------------- effacement de la machine (lib/wipe.js)
// Profil de la fenêtre (stockage local, cookies, cache) : vidé quand le serveur le demande par un fichier, retiré ensuite
let clearing = false;
async function resetProfile() {
  const f = path.join(DATA, PROFILE); if (clearing || !fs.existsSync(f)) return;
  clearing = true;
  try { const s = session.defaultSession; await s.clearStorageData(); await s.clearCache(); await s.clearAuthCache(); await s.clearCodeCaches({}); fs.unlinkSync(f); }
  catch (e) { updLog(`[effacement] profil de la fenêtre : ${e.message}`); } finally { clearing = false; }
}
const presence = require('./presence')({ prefs: systemPreferences });
// Ticket à usage unique, demandé au serveur avec la clé que seul ce compte peut lire (DATA/app-key) : le jeton de la page ne
// suffit pas pour effacer. bio : présence de l'utilisateur vérifiée ici, par le système
async function wipeTicket(kind, bio) {
  const read = f => { try { return fs.readFileSync(path.join(DATA, f), 'utf8').trim(); } catch { return ''; } };
  const verified = kind !== 'local' && bio && await presence.verify(kind === 'rescue' ? L('régler ton code de secours', 'set your recovery code') : L('effacer entièrement une autre de tes machines', 'completely erase another of your machines'));
  if (bio && !verified) return { error: 'identité non vérifiée' };
  try {
    const r = await fetch(`${ORIGIN}/api/wipe/ticket`, { method: 'POST', headers: { 'X-CSM-Token': read('token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ app: read('app-key'), kind, verified }), signal: AbortSignal.timeout(5000) });
    return await r.json();
  } catch (e) { return { error: e.message }; }
}

// ---------------------------------------------------------------- sécurité de la session web
function hardenSession() {
  const ses = session.defaultSession;
  const allowed = new Set(['notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed.has(perm) && sameOrigin(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && sameOrigin(origin + '/'));
  ses.on('will-download', e => e.preventDefault());
  // Aperçu (panneau latéral) : l'application en développement de la session, dans un cadre. Beaucoup interdisent
  // d'être affichées dans un cadre (X-Frame-Options, CSP frame-ancestors : ASP.NET, ABP…) et la page restait blanche ;
  // ces deux interdictions sont retirées, pour les adresses locales seulement, jamais pour CSM lui-même.
  ses.webRequest.onHeadersReceived((d, cb) => {
    // seulement dans la fenêtre de CSM : l'interface d'une autre machine (pilotage) n'encadre pas les serveurs d'ici
    if (d.resourceType !== 'subFrame' || !localDev(d.url) || !sameOrigin(win && !win.isDestroyed() ? win.webContents.getURL() : '')) return cb({});
    const h = {};
    for (const [k, v] of Object.entries(d.responseHeaders || {})) {
      const key = k.toLowerCase();
      if (key === 'x-frame-options') continue;
      if (key === 'content-security-policy') {
        const pol = [v].flat().map(p => p.split(';').filter(x => !/^\s*frame-ancestors\b/i.test(x)).join(';'));
        h[k] = pol;
        continue;
      }
      h[k] = v;
    }
    cb({ responseHeaders: h });
  });
}
// adresse locale d'une application en développement (pas le serveur de CSM)
function localDev(u) {
  try {
    const x = new URL(u);
    return ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname) && /^https?:$/.test(x.protocol) && Number(x.port || (x.protocol === 'https:' ? 443 : 80)) !== PORT;
  } catch { return false; }
}
// certificat de développement local (IIS Express, dotnet dev-certs) : accepté pour l'Aperçu seulement
app.on('certificate-error', (e, wc, url, err, cert, cb) => {
  if (localDev(url) && wc === win?.webContents) { e.preventDefault(); return cb(true); }
  cb(false);
});

// IPC : uniquement depuis la page du serveur local.
function trusted(e) { return sameOrigin(e.senderFrame?.url || ''); }
// pilotage à distance : origine du mandataire local annoncée par la page de cette machine
let pilotAllowed = '';
const pickedText = new Map(); // chemins .md choisis dans la boîte native, en attente d'écriture
const SAVE_TEXT_MAX = 50 * 1024 * 1024;
function registerIpc() {
  ipcMain.handle('csm:pick-folder', async (e, initial) => {
    if (!trusted(e)) return null;
    const r = await dialog.showOpenDialog(win, {
      title: 'Dossier de travail de la session Claude',
      defaultPath: typeof initial === 'string' && initial && fs.existsSync(initial) ? initial : undefined,
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    return r.canceled ? null : r.filePaths[0] || null;
  });
  // Réglages › Export / import : emplacement du fichier d'export (le serveur local l'écrit lui-même)
  // Export de conversation (.md) : même boîte native, filtre Markdown ; le chemin choisi est retenu pour csm:save-text.
  ipcMain.handle('csm:pick-save', async (e, name) => {
    if (!trusted(e)) return null;
    const base = typeof name === 'string' && name ? path.basename(name) : 'claude-sessions.csmx';
    const md = /\.md$/i.test(base);
    // dossier Téléchargements introuvable (déplacé, profil sans dossier connu) : getPath lève une erreur, la boîte ne
    // s'ouvrait jamais ; dossier personnel à la place
    const dir = (() => { try { return app.getPath('downloads'); } catch { return app.getPath('home'); } })();
    const r = await dialog.showSaveDialog(win, md
      ? { title: 'Enregistrer la conversation', defaultPath: path.join(dir, base), filters: [{ name: 'Markdown', extensions: ['md'] }] }
      : { title: 'Exporter les sessions', defaultPath: path.join(dir, base), filters: [{ name: 'Export Kalyxo Sessions', extensions: ['csmx'] }] });
    let file = r.canceled ? null : r.filePath || null;
    if (file && md && !/\.md$/i.test(file)) file += '.md'; // extension retirée dans la boîte : remise
    if (file && md) { pickedText.set(file, file); setTimeout(() => pickedText.delete(file), 10 * 60e3); }
    return file;
  });
  // Écriture d'un texte (.md) : uniquement vers un chemin rendu par la boîte native ci-dessus, une seule fois, taille bornée.
  ipcMain.handle('csm:save-text', async (e, file, text) => {
    if (!trusted(e) || typeof file !== 'string' || typeof text !== 'string') return false;
    if (!pickedText.has(file) || !/\.md$/i.test(file) || Buffer.byteLength(text) > SAVE_TEXT_MAX) return false;
    const target = pickedText.get(file); // chemin issu de la boîte native, jamais celui reçu par IPC
    pickedText.delete(file);
    try { await fs.promises.writeFile(target, text, 'utf8'); return true; } catch { return false; }
  });
  ipcMain.on('csm:attention', (e, n) => {
    if (!trusted(e)) return;
    n = Math.max(0, Math.min(99, Number(n) || 0));
    if (IS_MAC) { if (macNotificationsAllowed()) app.setBadgeCount(n); else setDockBadge(n); }
    if (IS_WIN && win) win.setOverlayIcon(n ? badgeIcon(n) : null, n ? `${n} session${n > 1 ? 's' : ''} en attente` : '');
    // macOS : un seul rebond du Dock par nouvelle attente (flashFrame rebondit sans fin jusqu'au retour dans l'app)
    if (IS_MAC) { if (n > attention && win && !win.isFocused()) app.dock?.bounce?.('informational'); }
    else if (n && win && !win.isFocused()) win.flashFrame(true);
    attention = n;
    refreshTrayIcon().catch(() => { });
  });
  ipcMain.on('csm:prefs', (e, p) => {
    if (!trusted(e) || !p || typeof p !== 'object') return;
    for (const k of Object.keys(prefs)) if (typeof p[k] === 'boolean') prefs[k] = p[k];
  });
  ipcMain.on('csm:focus', e => { if (trusted(e)) showWindow(); });
  // couleurs et hauteur de la barre de titre (Windows) : celles de la barre de l'app, suivies au changement de thème
  ipcMain.on('csm:titlebar', (e, o) => {
    if (!trusted(e) || !IS_WIN || !win || win.isDestroyed() || !o || typeof o !== 'object') return;
    const col = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
    const h = Math.round(Number(o.height));
    try { win.setTitleBarOverlay({ color: col(o.color), symbolColor: col(o.symbolColor), ...(h >= 28 && h <= 80 ? { height: h } : {}) }); } catch { }
  });
  ipcMain.on('csm:pilot-origin', (e, origin) => { if (trusted(e) && typeof origin === 'string' && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(origin)) pilotAllowed = origin; });
  // pas d'icône dans la zone de notification (création impossible) : réduite dans la barre des tâches plutôt que rien
  ipcMain.on('csm:to-tray', e => { if (!trusted(e)) return; if (tray) toTray(true); else if (win && !win.isDestroyed()) win.minimize(); });
  ipcMain.on('csm:notify', (e, o) => { if (trusted(e) && o && typeof o === 'object') notify(o.title, o.body, typeof o.id === 'string' ? o.id : ''); });
  // Réglages › Notifications › Tester : montre une notification et dit par quel moyen elle passe
  ipcMain.handle('csm:notify-test', e => {
    if (!trusted(e)) return null;
    const how = notify('Kalyxo Sessions', 'Notification de test : si tu la vois, tout fonctionne.', '');
    return { how, signed: macNotificationsAllowed() };
  });
  ipcMain.handle('csm:update', async (e, action) => {
    if (!trusted(e) || !updates) return updates?.state || null;
    if (action === 'check') await updates.check();
    else if (action === 'install') await updates.install();
    else if (action === 'later') updates.postpone?.();
    return updates.state;
  });
  // effacement : seulement depuis la page de cette machine
  ipcMain.handle('csm:wipe-ticket', (e, kind, bio) => (trusted(e) && ['local', 'remote', 'rescue'].includes(kind) ? wipeTicket(kind, bio === true) : null));
  ipcMain.handle('csm:presence', e => (trusted(e) ? presence.kind() : ''));
  ipcMain.on('csm:app-version', e => { e.returnValue = trusted(e) ? app.getVersion() : ''; });
  ipcMain.handle('csm:restart-server', async e => {
    if (!trusted(e)) return false;
    await stopServer();
    const ok = await ensureServer();
    if (ok && win && !win.isDestroyed()) win.loadURL(URL_);
    return ok;
  });
}

// zone de notification : dessin simplifié sous Windows, à la taille réelle de l'écran principal (16 px à 100 %, 24 à 150 %…)
function trayBase() {
  const size = IS_MAC ? 18 : Math.round(16 * (screen.getPrimaryDisplay().scaleFactor || 1));
  return nativeImage.createFromPath(path.join(ROOT, 'public', IS_WIN ? 'icon-petit.png' : 'icon.png')).resize({ width: size, height: size, quality: 'best' });
}
let trayImg = null, trayImgAlert = null;
function trayImages() {
  if (trayImg) return;
  trayImg = trayBase();
  // même icône + point rouge en bas à droite (toBitmap : pixels BGRA, Windows comme macOS)
  const s = trayImg.getSize(), bmp = Buffer.from(trayImg.toBitmap());
  const r = Math.round(s.width * 0.28), cx = s.width - r - 0.5, cy = s.height - r - 0.5;
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    const d = Math.hypot(x - cx, y - cy), i = (y * s.width + x) * 4;
    if (d <= r + 1) {
      const edge = d > r; // liseré sombre pour détacher le point
      const [R_, G, B] = edge ? [30, 27, 24] : [240, 86, 74];
      bmp[i] = B; bmp[i + 1] = G; bmp[i + 2] = R_;
      bmp[i + 3] = 255;
    }
  }
  trayImgAlert = nativeImage.createFromBitmap(bmp, { width: s.width, height: s.height });
}
async function refreshTrayIcon() {
  if (!tray) return;
  trayImages();
  tray.setImage(attention ? trayImgAlert : trayImg);
  const list = (await serverGet('/api/sessions')) || [];
  const alive = list.filter(s => s.alive).length;
  tray.setToolTip(`Kalyxo Sessions — ${alive} session${alive > 1 ? 's' : ''} active${alive > 1 ? 's' : ''}${attention ? ` · ${attention} en attente de réponse` : ''}`);
}

// ---------------------------------------------------------------- pastille avec le nombre
// Chiffres en police bitmap 5×7 (le processus principal n'a pas de canvas) : pastille rouge et nombre en blanc,
// dessinés sur l'icône du Dock (macOS sans signature Apple : la pastille native est masquée) et en overlay de la
// barre des tâches Windows.
const GLYPHS = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], 1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'], 3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], 5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], 7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], 9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
};
// Dessine dans un bitmap BGRA (w×h) une pastille centrée en (cx, cy), rayon r, avec le texte.
function paintBadge(bmp, w, h, cx, cy, r, text) {
  for (let y = Math.max(0, Math.floor(cy - r - 1)); y < Math.min(h, Math.ceil(cy + r + 1)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r - 1)); x < Math.min(w, Math.ceil(cx + r + 1)); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy), i = (y * w + x) * 4;
      if (d > r + 1) continue;
      const a = Math.min(1, r + 1 - d);
      [48, 59, 230].forEach((c, k) => { bmp[i + k] = Math.round(bmp[i + k] * (1 - a) + c * a); }); // rouge (BGRA)
      bmp[i + 3] = Math.max(bmp[i + 3], Math.round(255 * a));
    }
  }
  if (!text) return;
  const chars = String(text).split('');
  const gap = 1, cols = chars.length * 5 + (chars.length - 1) * gap;
  const scale = Math.max(1, Math.floor(Math.min((r * 1.25) / 7, (r * 1.5) / cols)));
  const tw = cols * scale, th = 7 * scale;
  const x0 = Math.round(cx - tw / 2), y0 = Math.round(cy - th / 2);
  chars.forEach((ch, n) => {
    const g = GLYPHS[ch]; if (!g) return;
    for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) {
      if (g[gy][gx] !== '1') continue;
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
        const x = x0 + (n * (5 + gap) + gx) * scale + sx, y = y0 + gy * scale + sy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = (y * w + x) * 4;
        bmp[i] = bmp[i + 1] = bmp[i + 2] = 255; bmp[i + 3] = 255;
      }
    }
  });
}
const badgeText = n => (n > 9 ? '9+' : String(n));

// macOS sans signature Apple : nombre dessiné sur l'icône du Dock.
let dockBase = null, dockShown = -1;
function setDockBadge(n) {
  if (!app.dock || n === dockShown) return;
  dockShown = n;
  if (!dockBase) dockBase = nativeImage.createFromPath(path.join(ROOT, 'public', 'icon.png'));
  if (!n) { app.dock.setIcon(dockBase); return; }
  const s = dockBase.getSize(), bmp = Buffer.from(dockBase.toBitmap());
  const r = s.width * 0.19;
  paintBadge(bmp, s.width, s.height, s.width - r - s.width * 0.02, r + s.height * 0.02, r, badgeText(n));
  app.dock.setIcon(nativeImage.createFromBitmap(bmp, { width: s.width, height: s.height }));
}

// Windows : overlay de la barre des tâches avec le nombre (32 px : net aussi sur écran haute densité).
const overlays = new Map();
function badgeIcon(n) {
  const t = badgeText(n);
  if (overlays.has(t)) return overlays.get(t);
  const size = 32, buf = Buffer.alloc(size * size * 4);
  paintBadge(buf, size, size, 16, 16, 15, t);
  const img = nativeImage.createFromBitmap(buf, { width: size, height: size });
  overlays.set(t, img);
  return img;
}

// ---------------------------------------------------------------- barre des tâches / de menus
function loginItem() { return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin; }
function setLoginItem(on) { app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true, args: ['--hidden'] }); }

let refreshTray = () => { };
function updateMenuItems() {
  const st = updates?.state; if (!st) return [];
  if (st.status === 'ready') return [{ label: `Redémarrer pour installer la version ${st.version}`, click: () => updates.install() }, { type: 'separator' }];
  if (st.status === 'available') return [{ label: `Télécharger la version ${st.version}…`, click: () => updates.install() }, { type: 'separator' }];
  if (st.status === 'downloading') return [{ label: `Téléchargement de la version ${st.version || ''}… ${st.progress ? st.progress + ' %' : ''}`, enabled: false }, { type: 'separator' }];
  return [];
}
function buildTray() {
  tray = new Tray(trayBase());
  tray.setToolTip('Kalyxo Sessions');
  const STATE = { working: '🟠', attention: '🔴', idle: '🟢', starting: '⚪', exited: '⚫' };
  const LABEL = { working: 'travaille', attention: 'attend ta réponse', idle: 'prête', starting: 'démarre', exited: 'arrêtée' };
  let lastSessions = [];
  const sessionItems = () => {
    const list = lastSessions.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    if (!list.length) return [];
    const items = list.slice(0, 12).map(s => ({
      label: `${STATE[s.status] || '•'}  ${s.name.length > 40 ? s.name.slice(0, 39) + '…' : s.name}   —  ${LABEL[s.status] || s.status}`,
      click: () => send(`select:${s.id}`),
    }));
    if (list.length > 12) items.push({ label: `… et ${list.length - 12} autre(s)`, click: showWindow });
    return [{ label: 'Sessions', enabled: false }, ...items, { type: 'separator' }];
  };
  const menu = () => Menu.buildFromTemplate([
    ...sessionItems(),
    { label: 'Ouvrir Kalyxo Sessions', click: showWindow },
    { label: IS_MAC ? 'Réduire dans la barre des menus' : 'Réduire dans la zone de notification', click: () => toTray(true), visible: !!win && win.isVisible() },
    ...updateMenuItems(),
    { label: 'Nouvelle session…', click: () => send('new') },
    { label: 'Historique…', click: () => send('history') },
    { label: 'Réglages…', click: () => send('settings') },
    { type: 'separator' },
    { label: 'Rechercher des mises à jour', click: () => updates?.check(), visible: !!updates && app.isPackaged },
    { label: 'Lancer au démarrage de l’ordinateur', type: 'checkbox', checked: loginItem(), click: i => setLoginItem(i.checked), visible: !process.windowsStore }, // version Store : non géré par l'app
    { label: 'Recharger la fenêtre', click: reloadWindow },
    { label: 'Redémarrer le serveur (les sessions reviennent)', click: async () => { await stopServer(); await ensureServer(); win?.loadURL(URL_); } },
    { type: 'separator' },
    updates?.readyOnQuit?.()
      ? { label: `Quitter et installer la version ${updates.state.version} (les sessions reprennent au prochain lancement)`, click: quitApp }
      : { label: 'Quitter (les sessions continuent)', click: quitApp },
  ]);
  // Menu reconstruit à chaque ouverture (état des sessions à jour).
  const popup = async () => { lastSessions = (await serverGet('/api/sessions')) || []; tray.popUpContextMenu(menu()); };
  refreshTray = () => { if (IS_MAC) tray.setContextMenu(menu()); };
  if (IS_MAC) { tray.setContextMenu(menu()); tray.on('mouse-enter', async () => { lastSessions = (await serverGet('/api/sessions')) || []; tray.setContextMenu(menu()); }); }
  else {
    tray.on('click', () => (win && win.isVisible() && win.isFocused() ? toTray() : showWindow())); // clic = afficher / masquer
    tray.on('right-click', popup);
  }
  tray.on('double-click', showWindow);
  refreshTrayIcon().catch(() => { });
  setInterval(refreshTrayIcon, 15000);
}

// Libellés des menus natifs selon la langue du système (la page, elle, suit le réglage « Langue »).
const L = (fr, en) => (/^fr/i.test(app.getLocale() || '') ? fr : en);
function buildAppMenu() {
  if (!IS_MAC) { Menu.setApplicationMenu(null); return; } // Windows : pas de barre de menus
  // macOS : menu requis pour Cmd+C/V/X/A/Q dans les champs.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', submenu: [{ role: 'about', label: L('À propos de Kalyxo Sessions', 'About Kalyxo Sessions') }, { type: 'separator' }, { role: 'hide', label: L('Masquer Kalyxo Sessions', 'Hide Kalyxo Sessions') }, { role: 'hideOthers', label: L('Masquer les autres', 'Hide Others') }, { role: 'unhide', label: L('Tout afficher', 'Show All') }, { type: 'separator' },
      { label: L('Quitter (les sessions continuent)', 'Quit (sessions keep running)'), accelerator: 'Cmd+Q', click: quitApp }] },
    { label: L('Fichier', 'File'), submenu: [{ label: L('Nouvelle session…', 'New session…'), accelerator: 'Cmd+N', click: () => send('new') }, { label: L('Historique…', 'History…'), accelerator: 'Cmd+Shift+H', click: () => send('history') }, { label: L('Réglages…', 'Settings…'), accelerator: 'Cmd+,', click: () => send('settings') }, { type: 'separator' }, { role: 'close', label: L('Fermer la fenêtre', 'Close Window') }] },
    // Édition et Fenêtre construits à la main : les menus prédéfinis d'Electron restent en anglais
    { label: L('Édition', 'Edit'), submenu: [
      { role: 'undo', label: L('Annuler', 'Undo') }, { role: 'redo', label: L('Rétablir', 'Redo') }, { type: 'separator' },
      { role: 'cut', label: L('Couper', 'Cut') }, { role: 'copy', label: L('Copier', 'Copy') }, { role: 'paste', label: L('Coller', 'Paste') },
      { role: 'pasteAndMatchStyle', label: L('Coller et adapter le style', 'Paste and Match Style') }, { role: 'delete', label: L('Supprimer', 'Delete') },
      { role: 'selectAll', label: L('Tout sélectionner', 'Select All') }] },
    { label: L('Présentation', 'View'), submenu: [{ label: L('Recharger', 'Reload'), accelerator: 'Cmd+R', click: reloadWindow }, { role: 'togglefullscreen', label: L('Plein écran', 'Toggle Full Screen') }] },
    { label: L('Fenêtre', 'Window'), role: 'window', submenu: [
      { role: 'minimize', label: L('Réduire', 'Minimize') }, { label: L('Réduire dans la barre des menus', 'Hide to Menu Bar'), click: () => toTray(true) }, { role: 'zoom', label: L('Zoom', 'Zoom') }, { type: 'separator' },
      { role: 'front', label: L('Tout ramener au premier plan', 'Bring All to Front') }] },
  ]));
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------------------------------------------------------------- cycle de vie
// Quitter : une version prête s'installe au passage (le serveur est arrêté proprement, les sessions reprennent au
// prochain lancement, sur la nouvelle version) ; sinon l'app se ferme et les sessions continuent.
async function quitApp() {
  quitting = true;
  if (await updates?.installOnQuit?.()) return;
  app.quit();
}
// Pilotage à distance activé : la machine ne se met pas en veille d'elle-même (inactivité), sinon elle disparaît
// du relais et le pilote reçoit « la machine ne répond pas ». L'écran peut s'éteindre ; capot fermé, macOS
// endort quand même un portable (sauf sur secteur avec un écran externe).
let awakeId = null;
function keepAwakeForRemote() {
  const check = async () => {
    const st = await serverGet('/api/settings');
    if (!st) return; // serveur momentanément injoignable : état inchangé
    const on = st.remoteControl === true;
    if (on && awakeId === null) awakeId = powerSaveBlocker.start('prevent-app-suspension');
    else if (!on && awakeId !== null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
  };
  setTimeout(check, 5e3);
  setInterval(check, 60e3);
}
app.on('second-instance', showWindow);
app.on('activate', showWindow); // clic sur l'icône du Dock
app.on('before-quit', () => { quitting = true; saveState(); });
app.on('window-all-closed', e => e.preventDefault()); // reste dans la barre des tâches / de menus
// GPU tué (mémoire saturée) : Electron le relance, mais la fenêtre peut rester noire.
app.on('child-process-gone', (e, d) => { if (d.type === 'GPU' && d.reason !== 'clean-exit') recoverWindow(`GPU arrêté (${d.reason})`); });
app.on('web-contents-created', (e, wc) => { wc.on('will-attach-webview', ev => ev.preventDefault()); });

app.whenReady().then(async () => {
  // app renommée par la mise à jour (electron/macinstall.js) : ouverture au démarrage redemandée pour son nouveau chemin
  const relogin = path.join(app.getPath('userData'), 'relogin');
  if (fs.existsSync(relogin)) try { setLoginItem(true); fs.rmSync(relogin, { force: true }); } catch { /* à recocher dans le menu */ }
  // mise en veille (capot fermé) ou extinction : ce qui n'est pas encore parti est envoyé avant la coupure
  for (const ev of ['suspend', 'shutdown', 'lock-screen']) powerMonitor.on(ev, () => { serverPost(ev === 'shutdown' ? '/api/sync/now?ending=1' : '/api/sync/now').catch(() => { }); });
  // réveil : connexion temps réel refaite tout de suite, puis synchro (lib/sync.js)
  for (const ev of ['resume', 'unlock-screen']) powerMonitor.on(ev, () => { serverPost('/api/sync/wake').catch(() => { }); });
  await resetProfile(); // demandé pendant que l'app était fermée
  keepAwakeForRemote();
  hardenSession();
  registerIpc();
  buildAppMenu();
  if (!process.env.CSM_HIDE_WINDOW) buildTray();
  // Premier lancement : démarrage automatique activé (désactivable dans le menu de l'icône).
  const firstRun = path.join(DATA, 'app-first-run');
  if (app.isPackaged && !process.windowsStore && PORT === 7890 && !fs.existsSync(firstRun)) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(firstRun, new Date().toISOString()); setLoginItem(true); }
  if (!(await ensureServer())) {
    (process.env.CSM_HIDE_WINDOW ? (t, m) => console.error(m) : dialog.showErrorBox)('Kalyxo Sessions', `Le serveur local ne démarre pas.\n\nJournal : ${path.join(DATA, 'server.log')}`);
  }
  createWindow();
  watchServer();
  // module des mises à jour : s'il plante au lancement, l'erreur est écrite dans update.log (3.59.1 à 3.64.3, une
  // erreur silencieuse ici a bloqué toutes les mises à jour)
  try { updates = setupUpdates(); } catch (e) { updLog(`[maj] module des mises à jour indisponible : ${e.stack || e.message}`); }
});
const QUIET_MS = Number(process.env.CSM_UPDATE_QUIET_MS) || 15 * 60000; // calme exigé avant une installation automatique
function setupUpdates() {
  return require('./updater')({
    locked: () => !!readMark(DATA), // effacement en cours (lib/wipemark.js)
    enabled: async () => ((await serverGet('/api/settings')) || {}).autoUpdate !== false,
    // redémarrage automatique : réglage actif, aucune session au travail, et fenêtre en arrière-plan (réduite,
    // cachée ou derrière une autre app) ou ordinateur inactif depuis 5 min
    canRestart: async () => {
      const why = await (async () => {
        if (((await serverGet('/api/settings')) || {}).autoRestart === false) return 'réglage désactivé';
        if (!inBackground() && powerMonitor.getSystemIdleTime() < 300) return 'fenêtre au premier plan et ordinateur utilisé';
        const list = await serverGet('/api/sessions');
        if (!Array.isArray(list)) return 'serveur local injoignable';
        // jamais en plein travail : une session qui travaille, démarre, attend une réponse, a une file d'attente ou
        // attend son quota bloque l'installation ; et toutes doivent être calmes depuis QUIET_MS (une session au repos
        // depuis 30 s est souvent entre deux étapes d'un travail en cours)
        const now = Date.now();
        const busy = list.filter(s => s.alive && (['working', 'attention', 'starting'].includes(s.status) || s.queue?.length || s.quotaWait || s.bgShells > 0 || now - (s.statusSince || 0) < QUIET_MS));
        return busy.length ? `session active (ou depuis moins de ${QUIET_MS / 60000} min) : ${busy.map(s => s.name || s.id).join(', ').slice(0, 200)}` : '';
      })();
      if (why !== lastWhy) { lastWhy = why; if (why) updLog(`[maj] installation automatique en attente : ${why}`); }
      return !why;
    },
    beforeInstall: async ({ auto } = {}) => {
      // installée en arrière-plan : l'app revient cachée, sans passer devant ce que tu fais
      if (auto && windowAway()) { try { fs.writeFileSync(HIDDEN_ONCE, '1'); } catch { } } else if (auto && inBackground()) { try { fs.writeFileSync(INACTIVE_ONCE, '1'); } catch { } }
      let pid = 0; try { pid = Number(fs.readFileSync(path.join(DATA, 'server.pid'), 'utf8')); } catch { }
      await stopServer();
      // 3.95.2 : port libéré ne veut pas dire processus fini ; sous Windows, un serveur encore en train de sortir (ses
      // terminaux, ses modules natifs) garde des fichiers de l'app ouverts et l'installeur silencieux échoue sans rien
      // dire. On attend sa fin réelle (20 s au plus).
      if (IS_WIN && pid) {
        const alive = () => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
        const t0 = Date.now();
        while (alive() && Date.now() - t0 < 20000) await new Promise(r => setTimeout(r, 250));
        updLog(alive() ? `[maj] serveur (pid ${pid}) toujours là après 20 s : installation quand même` : `[maj] serveur arrêté en ${Math.round((Date.now() - t0) / 100) / 10} s, installation`);
        await new Promise(r => setTimeout(r, 1500)); // ses processus fils (terminaux) se ferment juste après lui
      }
    },
    onState: st => { refreshTray(); if (win && !win.isDestroyed()) win.webContents.send('csm:update-state', st); },
    log: updLog,
  });
}
