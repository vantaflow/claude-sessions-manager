'use strict';
require('./lib/tz').alignTimezone(); // avant tout usage de Date : suivre le fuseau du système
// Kalyxo Sessions — serveur local : héberge N sessions Claude Code (PTY) et les expose à une UI web.
require('./lib/testenv').dropTestEnv(__dirname); // application livrée : variables de test ignorées
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { stripAnsi } = require('./lib/ansi');
const { trimEndChars } = require('./lib/strutil');
const { execFile } = require('child_process');
const { beforeLastCompaction } = require('./lib/history-render');
const { createConvSearch } = require('./lib/convsearch');
const pty = require('node-pty');
const { WebSocketServer } = require('ws');
const { ROOT, PORT, IS_WIN, IS_MAC, DATA, LEGACY_DATA, which, resolveClaude, stablePath, addBinDirToPath, claudeVersion, ptyColors } = require('./lib/config');

const HOST = '127.0.0.1';
const { createSessionTokens } = require('./lib/sessiontokens');
const VERSION = require('./package.json').version;
const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
// Fichiers déposés / images collées : le navigateur ne donne pas le chemin d'origine, on enregistre une copie
// et on colle son chemin dans Claude (qui l'attache comme dans un vrai terminal). Dossier temporaire sans espace
// (le dossier de données macOS « Application Support » en contient un, ce qui casse la détection du chemin).
const UPLOADS = path.join(os.tmpdir(), 'csm-uploads');
const UPLOAD_MAX = 30 * 1024 * 1024;
const SCROLLBACK_MAX = 2 * 1024 * 1024;

fs.mkdirSync(DATA, { recursive: true });

// Migration v1 : les données vivaient dans <code>/data. On reprend jeton + sessions une seule fois.
if (!process.env.CSM_DATA && PORT === 7890 && !fs.existsSync(path.join(DATA, 'sessions.json'))) {
  for (const f of ['token', 'sessions.json']) {
    try { fs.copyFileSync(path.join(LEGACY_DATA, f), path.join(DATA, f), fs.constants.COPYFILE_EXCL); } catch { }
  }
}

// Journal fichier : le serveur tourne sans console (tâche planifiée / conhost --headless).
const LOG = path.join(DATA, 'server.log');
// au-delà de 5 Mo au démarrage : seul le dernier Mo est gardé (écriture synchrone conservée : les dernières
// lignes avant process.exit ne doivent pas se perdre)
try { if (fs.statSync(LOG).size > 5 * 1024 * 1024) fs.writeFileSync(LOG, fs.readFileSync(LOG).subarray(-1024 * 1024)); } catch { }
for (const k of ['log', 'error']) {
  const orig = console[k];
  console[k] = (...a) => {
    try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${a.map(x => x instanceof Error ? x.stack : String(x)).join(' ')}\n`); } catch { }
    orig.apply(console, a);
  };
}
process.on('uncaughtException', e => console.error('uncaught', e));
// Lenteurs : serveur figé plus d'1 s (terminaux et saisie en retard pendant ce temps) noté dans server.log, avec la
// mémoire du moment ; au plus une ligne par minute.
{
  let last = Date.now(), noted = 0;
  setInterval(() => {
    const now = Date.now(), lag = now - last - 500;
    last = now;
    if (lag > 1000 && now - noted > 60000) {
      noted = now;
      const m = process.memoryUsage();
      console.error(`lenteur serveur figé ${lag} ms (mémoire ${Math.round(m.rss / 1048576)} Mo, hors tas ${Math.round((m.external + m.arrayBuffers) / 1048576)} Mo)${globalThis.csmPhase ? ' pendant ' + globalThis.csmPhase : ''}`);
    }
  }, 500).unref();
}
process.on('unhandledRejection', e => console.error('unhandled', e));
// fin du processus toujours notée (3.94.1) : une mort sans cette ligne vient d'un arrêt forcé ou d'un plantage natif,
// dont la sortie d'erreur est gardée par l'app dans server-stderr.log
// (sauf autodestruction : rien ne doit être réécrit dans les données effacées)
process.on('exit', code => { if (!ctx.isWiping?.()) console.error(`arrêt du serveur (code ${code}, pid ${process.pid})`); });

// Jeton anti-CSRF : un site tiers ne peut pas lire la page, donc ne peut pas connaître le jeton.
const TOKEN_FILE = path.join(DATA, 'token');
const TOKEN = fs.existsSync(TOKEN_FILE)
  ? fs.readFileSync(TOKEN_FILE, 'utf8').trim()
  : (() => { const t = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 }); return t; })();
try { fs.chmodSync(TOKEN_FILE, 0o600); } catch { }
// clé des requêtes rejouées par le relais du pilotage à distance (lib/remote/host.js) : en mémoire seulement, jamais
// écrite ni donnée à la page ou aux sessions. Une requête marquée « autre machine » (X-CSM-Remote) sans elle est
// refusée : une session ne peut pas se faire passer pour une autre machine (saisie directe, lib/peers.js).
const REMOTE_KEY = crypto.randomBytes(24).toString('hex');
// Jetons donnés aux sessions (hooks, MCP csm-memoire) : un par session (S-06), dérivé d'un secret gardé en mémoire
// seulement (jamais écrit), stable pendant la vie du serveur, renouvelé à son redémarrage. Tout ce que Claude exécute
// (Bash, MCP, scripts d'un dépôt cloné) en hérite : il n'ouvre que les routes des sessions (sessionRoute), toujours
// au nom de la session à qui il a été donné (X-CSM-From ignoré) ; le jeton complet de l'API n'en fait jamais partie.
// Index jeton → session et purge à la suppression : lib/sessiontokens.js (C-9).
const HOOK_SECRET = crypto.randomBytes(32);
let sessionTokens = null; // créé avec la table des sessions
const tokenFor = id => sessionTokens.tokenFor(id);

// Claude Code installé après le démarrage du serveur (premier lancement sur une machine neuve) : cherché de
// nouveau tant qu'il est introuvable (le serveur survit à la fermeture de l'app, relancer l'app ne suffirait pas).
let CLAUDE = resolveClaude(), claudeAt = Date.now();
addBinDirToPath(CLAUDE);
const claudeFound = p => { try { return path.isAbsolute(p) && fs.statSync(p).isFile(); } catch { return false; } };
// Claude Code absent un instant (mise à jour en cours) : un autre est pris en attendant (le plus récent trouvé),
// puis on revient au meilleur dès qu'il est de nouveau là (relu toutes les minutes tant qu'on est sur un repli).
let claudeFallback = 0; // heure du repli (0 : aucun)
function claudeBin() {
  const now = Date.now();
  if (claudeFallback && now - claudeFallback > 3600e3) claudeFallback = 0; // au bout d'une heure : on garde celui-ci
  if (claudeFound(CLAUDE) && !(claudeFallback && now - claudeAt > 60e3)) return CLAUDE;
  if (!claudeFound(CLAUDE) && now - claudeAt < 3000) return CLAUDE;
  const wasMissing = !claudeFound(CLAUDE);
  claudeAt = now;
  const found = resolveClaude();
  if (found !== CLAUDE && claudeFound(found)) {
    console.log(`Claude Code ${wasMissing ? 'introuvable, remplacé par' : 'de retour :'} ${found}`);
    CLAUDE = found; addBinDirToPath(found);
    if (!wasMissing) claudeFallback = 0;
  }
  if (wasMissing) claudeFallback = now;
  return CLAUDE;
}
// commande d'installation officielle de Claude Code (affichée quand il est introuvable)
const CLAUDE_INSTALL = IS_WIN ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash';

// Hooks injectés via --settings : remontent l'état réel (travaille / attend / idle) et le session_id Claude.
// Lancement par Node (ou Electron en mode Node via un petit lanceur) : lib/noderunner.js
const fwd = p => p.replace(/\\/g, '/');
const nodeRunner = script => require('./lib/noderunner').nodeRunner(path.join(ROOT, script), { dataDir: DATA });
const HOOK_RUNNER = nodeRunner('hook.js');
const hookdata = require('./lib/hookdata');
// Windows : hooks appelés par curl.exe (fourni avec Windows 10 et 11) au lieu de lancer Node à chaque action de Claude
// (lancement de processus coûteux sous Windows, surtout avec l'antivirus). Le garde-fou des sessions partagées reste
// sur hook.js (il demande à l'utilisateur si CSM ne répond pas). Sans curl : hook.js comme ailleurs.
const CURL = process.env.CSM_HOOK_NODE === '1' ? '' // CSM_HOOK_NODE=1 : toujours hook.js ; CSM_HOOK_CURL=1 : curl partout (tests)
  : IS_WIN ? (() => { const f = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'curl.exe'); return fs.existsSync(f) ? f : ''; })()
  : process.env.CSM_HOOK_CURL === '1' ? which('curl') || '' : '';
const curlHook = (s, ev) => [{ hooks: [{ type: 'command', timeout: ev === 'idle' ? 600 : 15,
  command: `"${fwd(CURL)}" -s -m ${ev === 'idle' ? 590 : 8} -X POST -H "X-CSM-Token: ${tokenFor(s.id)}" -H "Content-Type: application/json" --data-binary @- "http://127.0.0.1:${PORT}/api/hook/raw?id=${s.id}&e=${ev}" || exit 0` }] }];
const hooksFor = s => (CURL && s ? { SessionStart: curlHook(s, 'start'), UserPromptSubmit: curlHook(s, 'working'), PreToolUse: curlHook(s, 'working'),
  Notification: curlHook(s, 'attention'), Stop: curlHook(s, 'idle'), SessionEnd: curlHook(s, 'end') } : null);
// fin de tour (idle) : jusqu'à 10 min, le temps d'une analyse Sonar (lib/sonar.js) ; réponse immédiate sinon
const hookCmd = (ev) => [{ hooks: [{ type: 'command', command: `${HOOK_RUNNER} ${ev}`, timeout: ev === 'idle' ? 600 : 15 }] }];
// garde-fou des sessions partagées avec un contact (3.96, lib/salons.js collabGuard) : chaque outil est soumis à CSM,
// qui autorise, demande à l'utilisateur ou refuse ; le délai couvre la réponse du serveur, jamais l'attente d'un humain
const GUARD_HOOK = { hooks: [{ type: 'command', command: `${HOOK_RUNNER} guard`, timeout: 20 }] };
const HOOKS = {
  SessionStart: hookCmd('start'),
  UserPromptSubmit: hookCmd('working'),
  PreToolUse: hookCmd('working'),
  Notification: hookCmd('attention'),
  Stop: hookCmd('idle'),
  SessionEnd: hookCmd('end'),
};
// Réglages passés à chaque session par --settings (prioritaires sur ceux de l'utilisateur, sans les modifier) :
// hooks, barre d'état de CSM (seulement si l'utilisateur n'a pas la sienne), claude-mem activé ou non selon
// le moteur de mémoire choisi, et fenêtre du compactage automatique.
const HOOK_SETTINGS = path.join(DATA, 'hooks-settings.json');
fs.writeFileSync(HOOK_SETTINGS, JSON.stringify({ hooks: HOOKS }, null, 2)); // version minimale (diagnostic, lib/tools.js)
const STATUS_LINE = { type: 'command', command: nodeRunner('statusline.js'), padding: 0 };
// l'utilisateur a sa barre d'état : la nôtre relève seulement les quotas (barre latérale, file d'attente) et
// affiche la sienne, inchangée (statusline.js --relay)
const STATUS_RELAY = { type: 'command', command: `${nodeRunner('statusline.js')} --relay`, padding: 0 };
// « model » : Claude Code borne la valeur à la fenêtre du modèle (min), donc 1M = fenêtre complète, et cette
// valeur prime sur un CLAUDE_CODE_AUTO_COMPACT_WINDOW trop bas dans ~/.claude/settings.json (compactage en boucle).
const COMPACT_WINDOW = { model: '1000000', '200000': '200000', '400000': '400000' };
const REPLY_LANGS = { fr: 'french', en: 'english', es: 'spanish', ar: 'arabic', de: 'german', it: 'italian', pt: 'portuguese' };
// Langue du système : celle transmise par l'app (Electron), sinon les langues préférées de macOS / Windows, sinon
// LANG. Pas Intl : Node lancé hors d'un terminal répond « en-US » quelle que soit la langue du système.
let SYS_LANG = null;
function systemLanguage() {
  if (SYS_LANG !== null) return SYS_LANG;
  let l = process.env.CSM_SYS_LANG || '';
  try {
    if (!l && IS_MAC) l = (require('child_process').execFileSync('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'], { encoding: 'utf8', timeout: 3000 }).match(/[a-z]{2}/i) || [''])[0];
    // Windows : langue des formats (= Get-Culture) lue dans le registre ; PowerShell figeait le serveur 2 à 20 s au lancement
    if (!l && IS_WIN) l = ((require('child_process').execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKCU\\Control Panel\\International', '/v', 'LocaleName'], { encoding: 'utf8', timeout: 3000, windowsHide: true }).match(/LocaleName\s+REG_SZ\s+([a-z]{2})/i) || [])[1] || '');
  } catch { }
  if (!l) l = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '').slice(0, 2);
  return (SYS_LANG = l.toLowerCase());
}
function replyLanguage(st) {
  const v = st.replyLanguage || 'app';
  if (v === 'claude') return ''; // laisser le réglage de Claude Code
  if (v !== 'app') return REPLY_LANGS[v] || '';
  // « Celle de l'interface » : même règle que l'interface (public/i18n.js : français si le système est en français,
  // anglais sinon) ; langue du système inconnue → rien imposé (réglage de Claude Code)
  const sys = systemLanguage();
  const ui = st.lang && st.lang !== 'auto' ? st.lang : sys ? (sys === 'fr' ? 'fr' : 'en') : '';
  return REPLY_LANGS[ui] || '';
}
// Astuces de CSM sous le message d'attente de Claude Code (réglage csmTips ; réglage spinnerTipsOverride de Claude
// Code), mêlées à ses propres astuces : ce que CSM sait faire et qu'on ne découvre pas seul
const CSM_TIPS = {
  fr: [
    'Kalyxo : /coffre charge dans la session un secret ajouté au Coffre, sans la relancer',
    'Kalyxo : clic sur un chemin « fichier:ligne » du terminal = ouvert dans ton éditeur à la ligne',
    'Kalyxo : panneau Modifications (Ctrl+Alt+G, ⌃⌥G sur Mac) : diff, historique en graphe, branches, pull request',
    'Kalyxo : « ✨ Proposer un message » écrit le message de commit d\'après le diff',
    'Kalyxo : ⚑ Party mode : fais débattre Claude et Mistral avant de trancher',
    'Kalyxo : la mémoire de toutes tes sessions se cherche avec l\'outil chercher (csm-memoire)',
    'Kalyxo : une session peut en réveiller une autre, même sur ton autre machine (outil reveiller)',
    'Kalyxo : /chantier <besoin> : cadrer, concevoir, découper, réaliser (barrière par story), auditer, corriger, vérifier, livrer, preuves dans docs/chantiers/',
    'Kalyxo : file d\'attente : écris la suite pendant que Claude travaille, elle part à la fin du tour',
    'Kalyxo : demandes programmées : une consigne envoyée chaque jour ou à une heure donnée',
    'Kalyxo : worktree par session : plusieurs Claude sur le même dépôt sans se gêner',
    'Kalyxo : Sonar relit le code écrit à chaque fin de tour (pastille radar de la barre)',
    'Kalyxo : Ctrl+K (⌘K sur Mac) ouvre la palette : sessions, actions, recherche dans tout',
    'Kalyxo : Ctrl+Alt+K (⌃⌥K sur Mac) liste les skills et commandes disponibles dans la session',
  ],
  en: [
    'Kalyxo: /coffre loads a secret added to the Vault into the session, without restarting it',
    'Kalyxo: click a « file:line » path in the terminal to open it in your editor at that line',
    'Kalyxo: Changes panel (Ctrl+Alt+G, ⌃⌥G on Mac): diff, history graph, branches, pull request',
    'Kalyxo: « ✨ Suggest a message » writes the commit message from the diff',
    'Kalyxo: ⚑ Party mode: let Claude and Mistral debate before you decide',
    'Kalyxo: search the memory of all your sessions with the chercher tool (csm-memoire)',
    'Kalyxo: a session can wake another one, even on your other machine (reveiller tool)',
    'Kalyxo: /chantier <need>: frame, design, split, build (gate per story), audit, fix, verify, ship — proof in docs/chantiers/',
    'Kalyxo: queue: type what comes next while Claude works, it is sent at the end of the turn',
    'Kalyxo: scheduled prompts: an instruction sent every day or at a given time',
    'Kalyxo: one worktree per session: several Claudes on the same repo without clashing',
    'Kalyxo: Sonar reviews the code written at the end of each turn (radar badge in the bar)',
    'Kalyxo: Ctrl+K (⌘K on Mac) opens the palette: sessions, actions, search everything',
    'Kalyxo: Ctrl+Alt+K (⌃⌥K on Mac) lists the skills and commands available in the session',
  ],
};
const CHANTIER_PLUGIN = path.join(__dirname, 'plugin', 'chantier');
const CSM_PLUGIN = path.join(__dirname, 'plugin', 'kalyxo'); // skills et agents de Kalyxo (/kalyxo:relire…)
// Messages d'attente en darija (écrits en lettres latines, comme sur un téléphone), affichés par Claude Code
// pendant qu'il travaille, suivis de « … »
const DARIJA_VERBS = [
  // Darija spéciale développeur
  "Kan-khemem a sahbi",
  "Sber m3aya chwia",
  "Ghadi njibha men lekher",
  "Allah yjib lkhir",
  "Kan9elleb 3la had lmosiba",
  "Aji tchouf had takhrbi9",
  "Rah 9rebna nsaliw... normalement",
  "Khallini nfehem ach wa9e3",
  "Hadchi ma dakhelch l rass",
  "Sber, mazal ma salinach",
  "Kan7fer f had lcode",
  "Lbug mkhebi m3a l3afarit",
  "Wa daba fhemt... chwia",
  "Allah y3tik se7a a Claude",
  "N3awdo men lwl, ma kayn mochkil",
  "Kan7awel nfehem chkon bda had l9adiya",
  "Lcode ma bghach y3aweni",
  "Hadi bghat liha atay",
  "Ma b9a ghir had lbug y7chem chwia",
  "Allah ykherrej had PR 3la khir",
  "Wach ana développeur wela mou9addem?",
  "Chkon 3ta had lcode l'autorisation?",
  "Hadchi fih ri7et l'incident",
  "Kan9elleb 3la l3a9el f had repo",
  "A sahbi, chno had takhrbi9?",
  "Lcode 3endo m3aya chi 7ssab",
  "Sber, 7ta ana mazal kanfhem",
  "CI kat3ayet, ma 3endich m3aha",
  "Wa daba chno bgha had lcode?",
  "Katban sahla, walakin katkhbi l3ar",
  "Khassni n3ayet lchi f9ih dyal debugging",
  "Had lbug 3endo contrat CDI",
  "Nchoufou wach ghadi t9ad wela nzido nkhserouha",
  "Ana w had repository, mazal ma tfahmnach",

  // Humour marocain
  "Aji nchoufou fin waslin",
  "Rassi ghadi ytfere9 m3a had code",
  "Chwiya dyal patience, rah kan7awel",
  "Had l9adiya twlat twila",
  "N9elleb chwia f les entrailles dyal projet",
  "Rah kayn chi 7aja machi hiya hadi",
  "Ma t7kemch 3lia, mazal kanbda",
  "Nchouf wach l7aja salka",
  "Daba ghadi n9elleb 3la l'origine dyal lmosiba",
  "Hadi ma kantch f plan",
  "A bug, 7chem chwia",
  "Kan9elleb 3la chi solution m3a9oula",
  "Chwiya w n3tiwha l'Git",
  "Rah l9adiya fiha w fiha",
  "Khassni ghi nfhem chno bgha had projet",
  "Had lbug sakn hna b contrat",
  "Lbug 3endo garantie dyal 10 snin",
  "Chkon khreb had repo?",
  "Hadchi machi bug, hadi personnalité",
  "Kolma nsla7 bug kayban wa7ed akhor",
  "Lcode bgha y7me9ni",
  "Wa hadchi khaso lajna dyal ta7qiq",
  "Git history fih aktar men les secrets dyal dawla",
  "Ila t9ad hadchi, n3tezel",
  "Ma 3reftch wach nfixi wela n3ayet l'assurance",
  "Had projet bgha lih chi ra9i",
  "Ana kansla7, howa kaykhrreb",
  "Khasni nbi3 had repo w nerta7",
  "Chwiya w n7etto f musée",
  "A sahbi, fin ghadi bina hadchi?",
  "Kolchi mzyan 7ta kayban lbug",
  "Hadi ma kantch 7asbani",
  "Wa9ila khassna nbdlo tari9a",
  "Daba ghadi tban l7e9i9a",
  "Ma tfer7ch, mazal ma salinach",
  "Nta tferrej, ana n3ani",
  "Wa chno had l7ala?",
  "Nchoufou wach l3a9el mazal khdam",
  "Ila khdmat mn lwla, rah chi 7aja machi normal",
  "Allah y3fo 3la had lcode",
  "Hadi bghat chi wa7ed ychofha b 3inih",
  "Wa daba chno lplan B?",
  "Nta ghir d3i m3aya",
  "Rah lfaraj 9rib... f chi version jay",
  "Kan9elleb 3la chi haja ma kaynach",
  "Hadchi bgha liya chwia dyal lwe9t",
  "Daba fhemt 3lach ma khdemch",
  "Chkon li bda had l9adiya?",
  "La la, mazal fiha chi 7aja",
  "Safi, l9it fin kant lghalta",
  "Allah ysehel, b9a ghir had lbug",
  "Hadi ma bghatch tsali",
  "Wa9ila lbug 3aref fin sakn",
  "Nchoufou wach zhar m3ana",
  "Daba ghadi njarbo wa7ed tari9a khra",
  "Hadchi kay7taj chwia dyal sber",
  "Safi, daba wlat wad7a",

  // Messages courts
  "Kan9elleb",
  "Kanfeker",
  "Sber chwia",
  "Nchoufou",
  "Aji daba",
  "Mazal",
  "3la khir",
  "Rah jay",
  "Kan7fer",
  "T9ad inchallah",
  "B9a m3aya",
  "Matkhafch",
  "Hani",
  "Wa9ila l9itha",
  "La mazal",
  "Daba daba",
  "Ghir chwia",
  "Allah y3lem",
  "Hadi hiya",
  "Nweli lik",
  "Ma t9le9ch",
  "Kan9ad l9adiya",
  "Fin mchaw les logs?",
  "Aji nchoufou",
  "Rah kayban",
  "Safi daba",
  "Mazal kanfeker",
  "Nchoufou daba",
  "B9a chwia",
  "Kolchi bikhir",

  // Humour IT : SQL, API, Git, Docker
  "Kan9elleb 3la chi variable day3a",
  "Nchouf ach gal SQL f had l9adiya",
  "API ma bghatch tjawb",
  "Dependency katdir fiya l3ar",
  "Build kaytchka menni",
  "N9elleb 3la hadchi f Stack Overflow... ah la, Claude",
  "Kan7awel n9ne3 compiler",
  "Had exception ma bghatch tfehem",
  "Nchouf wach Docker mazal 3a9el",
  "Database katkhbi 3lia chi 7aja",
  "Kan9elleb 3la chi commit m3a9oul",
  "Merge conflict? Allah yster",
  "Nchouf wach tests kaykdbou 3lia",
  "L'architecture wlat 3amra",
  "Refactoring bla ma n9iss chi 7aja... inchallah",
  "Compiler mazal ma 9ne3nach",
  "Docker mazal kayfeker",
  "SQL bgha ychre7 lia chi 7aja",
  "Had commit fih chi mofaja2a",
  "Nchoufou chno khba lina Git",
  "Tests kaygolo kolchi mzyan... wa9ila",
  "Cache 3ando mémoire 9weya",
  "CPU khdam aktar menni",
  "RAM 3emrat, ma b9a fiha fin tzid",
  "Nchouf wach server mazal khdam",
  "Had endpoint bgha lih chi tafahom",
  "Kan9elleb 3la chi réponse f had request",
  "L'exception bghat t3ref rasha",
  "Nchoufou chkon sabb had regression",
  "Database katfeker b chwia",
  "Git bgha ydir lina chi surprise",
  "Build kaydir fiha ma kayfhemch",
  "Wa9ila dependency ma bghatch t3awen",
  "Nchoufou wach production merta7a",
  "API mazal katjme3 rasha",
  "Had l'endpoint ma bghach ykhdem",
  "Nchoufou fin mchaw les données",
  "L'authentification 3andha chi mouchkil",
  "Nchouf wach l'API katjawb",
  "Database bghat chwia dyal lwe9t",

  // Autodérision
  "Ana tani kanstanna nchouf chno ghadi ytra",
  "Wa9ila khassni atay 9bel hadchi",
  "Lyoum ghadi nt3elmo chi 7aja jdida",
  "Hadi ma 9rithech f l'école",
  "Kan7awel ndir fiha fhemt",
  "Mab9itch 3aref wach ana wela lcode",
  "Daba ghadi ndir rassi expert",
  "Nta 3la balek, ana 3la bali",
  "Hadchi kay7taj wa7ed l9hwa",
  "Sber, rah kan7awel nban professionnel",
  "Kanfeker b tari9a scientifique",
  "Hadi bghat liha wa7ed lpause",
  "Nchoufou wach zhar m3ana",
  "Allah yjib chi solution mn 3endo",
  "Rah mazal 3andna l'espoir",
  "Kan9elleb 3la chi miracle technique",
  "Hadi ghadi tkoun wa7ed l9issa",
  "Nchoufou wach ghadi nfr7o lyoum",
  "Safi, daba bda l7amass",
  "Ana w had lcode mazal kan7awlo ntfahmo",
  "Chwiya, rah kan7awel nban calme",
  "Daba ghadi nwerikom l'expertise",
  "Wa9ila hadchi khassni n3awd n9rah",
  "Lmochkil machi fya... wa9ila",
  "Kan7awel n9elleb 3la l7al b l3a9el",
  "Nta tsenna, ana kan9elleb 3la lfikra",
  "Hadchi kaybghi wa7ed l9hwa w chwia dyal sabr",
  "Nchoufou wach lyoum nhar zwin",
  "Safi, ma b9a ghir ntestiw",
  "L7al kayn, ghir khassna nl9awh",

  // Darija dramatique
  "Wa9ila l9adia kberat",
  "Hadchi wla film twil",
  "Chwiya w n3eyto l'équipe",
  "L7ala ma katbcherch b lkhir",
  "Daba wlat 3andna 9adiya",
  "Kolchi wa9ef 3la had lbug",
  "Hadchi bgha lih réunion",
  "Nchoufou wach ghadi ndouzou had lmar7ala",
  "Lmochkil bda kayban",
  "Rah l7al mazel ma ban",
  "Daba wslna lmoment l7asem",
  "Hadi hiya sa3a dyal vérité",
  "Koulchi f yed Allah",
  "Nchoufou wach hadchi ghadi ydouz",
  "L9adiya mazal fiha chi dorof",
  "Sber, mazal kayn l7al",
  "Daba ghadi n3erfo chno wa9e3",
  "L7al kayn, ma khas ghir n9elbo 3lih",
  // Proverbes marocains
  "Lmzw9 mn bra ach khbark mn ldakhl",
  "Khdam rjal hwa sidhom",
  "Li fatek blila fatek b7ila",
  "Lfia9 bekri b dheb mechri",
  "Zreb t3tel",
  "Dkhoul l7mam machi b7al khrojo",
  "Blmhel ytkal boudnjal",
  "Li ma3ndo floss klamo mssous",
  "L7er blrmza wl3bd bdbza",
  "Lalla zina zadha nour l7mam",
  "Matdir khir maytra bass",
  "La zina la mji bekri",
  "Frkhsso tkheli nsso",
  "Koun kane lkhokh ydawi koun dawa rasso",
  "Tb3 lkdab tal bab dar",
  "Li bgha zin yssber l t9ib l wadnin",
  "Lhedra 3lik al hader 3inik",
  "Li bgha l3ssel yssber l9riss nhel",
  "Nass f nass ou l9re3 f mchit rass",
  "Hta kelb makayhreb mn dar l3erss",
  "Drebni ou bka, sbe9ni ou chka",
  "Ila mcha zin b9aw hrofou",
  "Alf takhmima ou takhmima wala derba bl m9ess",
  "Ila sahbek 3ssel matlehssouch kolou",
  "Dreb l hdid ma hdou skhoun",
  "Li darha bidih yfekha b snih",
];
function sessionSettings(withStatusLine, collab = false, s = null) {
  const st = ctx.getSettings?.() || {};
  const engine = st.memoryEngine || 'native';
  // RTK (lib/rtk.js) : hook « rtk hook claude » sur les commandes Bash, en plus de ceux de CSM
  const rtk = ctx.rtkHooks?.() || [];
  const base = hooksFor(s) || HOOKS; // Windows : hooks par curl, propres à la session
  const o = { hooks: rtk.length ? { ...base, PreToolUse: [...base.PreToolUse, ...rtk] } : base };
  if (collab) o.hooks = { ...o.hooks, PreToolUse: [GUARD_HOOK, ...o.hooks.PreToolUse] };
  if (withStatusLine) o.statusLine = withStatusLine === 'relay' ? STATUS_RELAY : STATUS_LINE;
  // claude-mem : coupé pour les sessions de l'app quand la mémoire IA est active (lib/memai)
  o.enabledPlugins = { 'claude-mem@thedotmack': engine === 'claude-mem' && st.memoryAI === false };
  // outils de recherche de la mémoire IA (MCP csm-memoire, lecture seule) : sans demande d'autorisation à chaque appel
  // et outils des sessions entre elles (voir et réveiller une autre session, lib/peers.js)
  // session partagée avec un contact (3.96) : seulement les outils de collaboration (ni mémoire, ni autres sessions)
  const allow = collab ? ['mcp__csm-memoire__ami', 'mcp__csm-memoire__amis']
    : ['mcp__csm-memoire__savoir', ...(st.memoryAI !== false ? ['mcp__csm-memoire__chercher', 'mcp__csm-memoire__details', 'mcp__csm-memoire__chronologie'] : []), ...(st.peerMessages !== false ? ['mcp__csm-memoire__sessions', 'mcp__csm-memoire__reveiller', 'mcp__csm-memoire__ami', 'mcp__csm-memoire__amis'] : [])];
  if (!collab) allow.push(...(ctx.typeAllow?.(s) || [])); // affichage d'une session d'extension
  if (allow.length) o.permissions = { allow };
  // Langue des réponses de Claude (réglage « language » de Claude Code) : par défaut celle de l'app
  const lang = replyLanguage(st);
  if (lang) o.language = lang;
  // signature de Claude dans les commits et les PR (Co-Authored-By, « Generated with Claude Code », lien de
  // session) : retirée sauf si l'utilisateur la veut (Réglages › Général) ; includeCoAuthoredBy pour les anciennes versions
  if (st.commitSignature !== true) { o.attribution = { commit: '', pr: '' }; o.includeCoAuthoredBy = false; }
  const w = COMPACT_WINDOW[st.autoCompactWindow || 'model'];
  if (w) o.env = { CLAUDE_CODE_AUTO_COMPACT_WINDOW: w };
  // Affichage plein écran de Claude Code (écran alternatif, souris prise) : plus de défilement dans le terminal de
  // l'app, ni d'historique gardé, ni de recherche. Classique par défaut (réglage classicTerminal). Aussi dans
  // l'environnement du lancement (spawnSession) ; ici, il fait proposer la relance des sessions ouvertes.
  if (st.classicTerminal !== false) o.env = { ...(o.env || {}), CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN: '1' };
  // Messages entre sessions (SendMessage) : acceptés quel que soit le mode d'autorisation de l'expéditeur
  // (réglage peerMessages). Sinon Claude Code retient ceux qui passent d'une session « bypass » à une autre
  // (auto, défaut…) ou l'inverse, jusqu'à expiration. Ce que demande un message reste soumis aux autorisations.
  if (st.peerMessages !== false) o.crossSessionInbound = 'accept';
  // Messages d'attente de Claude Code (« Polishing… ») remplacés par des messages en darija marocaine
  // (réglage spinnerDarija ; réglage spinnerVerbs de Claude Code)
  if (st.spinnerDarija !== false) o.spinnerVerbs = { mode: 'replace', verbs: DARIJA_VERBS };
  if (st.csmTips !== false) o.spinnerTipsOverride = { excludeDefault: false, tips: CSM_TIPS[st.lang === 'en' ? 'en' : 'fr'] };
  const txt = JSON.stringify(o, null, 2);
  const file = path.join(DATA, `session-settings-${crypto.createHash('sha1').update(txt).digest('hex').slice(0, 10)}.json`);
  try { if (fs.readFileSync(file, 'utf8') === txt) return file; } catch { }
  fs.writeFileSync(file, txt);
  return file;
}
function userHasStatusLine(cwd) {
  const files = [path.join(os.homedir(), '.claude', 'settings.json'), path.join(os.homedir(), '.claude', 'settings.local.json')];
  if (cwd) files.push(path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json'));
  return files.some(f => { try { return !!JSON.parse(fs.readFileSync(f, 'utf8')).statusLine; } catch { return false; } });
}
// session partagée avec un contact : garde-fous (lib/salons.js), gardés tant qu'un de ses messages est en cours ou dans la file,
// même s'il ferme le partage entre-temps
const FROM_CONTACT = 'Message de « ';
const collabOf = s => !!ctx.salonsOf?.(s.id)?.length || !!s.collabTurn || !!s.queue?.some(x => x.text.startsWith(FROM_CONTACT));
const settingsFor = s => sessionSettings(userHasStatusLine(s.cwd) ? 'relay' : ctx.getSettings?.().statusLine !== false, collabOf(s), s);

// ---------------------------------------------------------------- sessions gérées
const STORE = path.join(DATA, 'sessions.json');
/** @type {Map<string, any>} */
const sessions = new Map();
sessionTokens = createSessionTokens(HOOK_SECRET, sessions);
// session supprimée (ici ou par un module) : son jeton est oublié
sessions.delete = function (id) { sessionTokens.drop(id); return Map.prototype.delete.call(this, id); };

// Champs ajoutés par les modules (lib/*) : mémorisés et envoyés à l'interface tels quels.
const EXTRA_FIELDS = ['group', 'pinned', 'color', 'worktree', 'queue', 'quotaWait', 'alerts', 'remote', 'syncId', 'origin', 'syncCwd', 'type', 'paused', 'quotaStop', 'sleeping', 'noSleep', 'sonar', 'sonarState', 'usedAt', 'onServer', 'sendKey', 'returned', 'awayOn'];
const extra = s => Object.fromEntries(EXTRA_FIELDS.filter(k => s[k] !== undefined).map(k => [k, s[k]]));

// Appelés après chaque écriture de sessions.json (lib/sync : repère les changements à envoyer).
const persistHooks = [];
let storeSig = '';
function persist() {
  if (ctx.isWiping?.()) return; // autodestruction en cours (lib/wipe.js) : plus rien n'est écrit
  const list = [...sessions.values()].map(s => ({
    id: s.id, name: s.name, cwd: s.cwd, args: s.args, claudeSessionId: s.claudeSessionId,
    createdAt: s.createdAt, order: s.order, wantRun: s.wantRun !== false, named: !!s.named, titleFor: s.titleFor || null,
    ...extra(s), ...(s.lock ? { lock: s.lock } : {}),
  }));
  // fichier temporaire puis renommage : une extinction pendant l'écriture ne laisse pas un sessions.json tronqué
  // (renommage refusé, ex. antivirus sous Windows : écriture directe)
  const body = JSON.stringify(list, null, 2), tmp = STORE + '.tmp';
  try { fs.writeFileSync(tmp, body, { mode: 0o600, flush: true }); fs.renameSync(tmp, STORE); } // flush : écrit pour de bon avant de remplacer l'ancien (coupure de courant)
  catch { fs.writeFileSync(STORE, body, { mode: 0o600 }); try { fs.rmSync(tmp, { force: true }); } catch { } }
  // copie de secours (readStore) refaite dès qu'une session est ouverte, fermée, verrouillée ou déverrouillée : reprise, elle ne rend
  // ni une session fermée, ni une session sans son mot de passe
  const sig = list.map(s => s.id + (s.lock ? ':' + (s.lock.hash || s.lock.salt || 1) : '')).join();
  if (sig !== storeSig) { storeSig = sig; try { fs.writeFileSync(STORE + '.bak', body, { mode: 0o600 }); } catch { } }
  for (const fn of persistHooks) { try { fn(); } catch (e) { console.error('persist hook', e); } }
}

// Conversation d'une session verrouillée visée par une création : « resume », ou --resume / -r / --continue / -c
// glissés dans les arguments (--continue reprend la dernière conversation du dossier).
function lockedResume(b) {
  const ids = b.resume ? [String(b.resume)] : [];
  const a = splitArgs(String(b.args || ''));
  let cont = false;
  a.forEach((x, i) => {
    const m = x.match(/^--resume=(.+)$/);
    if (m) ids.push(m[1]);
    else if ((x === '--resume' || x === '-r') && a[i + 1]) ids.push(a[i + 1]);
    else if (x === '--continue' || x === '-c') cont = true;
  });
  for (const id of ids) { const lk = ctx.lockedByConversation?.(id); if (lk) return lk; }
  if (cont || ids.length) {
    const cwd = b.cwd ? path.resolve(String(b.cwd).replace(/^~(?=$|[\\/])/, os.homedir())) : os.homedir();
    const norm = p => (IS_WIN ? p.toLowerCase() : p);
    return [...sessions.values()].find(s => s.lock && norm(path.resolve(s.cwd)) === norm(cwd) && (cont || ids.includes(s.claudeSessionId)));
  }
  return null;
}

function publicView(s) {
  return {
    id: s.id, name: s.name, cwd: s.cwd, args: s.args, status: s.status, message: s.message,
    typedBy: s.typedBy || '', claudeSessionId: s.lock ? null : s.claudeSessionId, createdAt: s.createdAt, lastActivity: s.lastActivity,
    statusSince: s.statusSince, alive: !!s.pty, bgShells: s.pty && s.bgShells || undefined, order: s.order, ...extra(s),
    // copie d'une session ouverte ou partagée sur une autre machine (lib/sync.js) : affichée comme telle ici
    liveOn: !s.pty && s.liveOn && ctx.machineFresh?.(s.liveOn) ? s.liveOn : undefined, sharedOn: s.sharedOn || undefined, awayOn: !s.onServer && s.awayOn || undefined,
    typeInfo: s.type ? ctx.typeInfo?.(s) || null : undefined, // type de session d'une extension (lib/extensions.js)
    // verrouillée : ni message (peut citer une commande), ni texte des prompts en attente
    ...(s.lock ? { locked: true, lockHint: s.lock.hint || '', lockGroup: s.lock.group || undefined, message: '', queue: s.queue ? s.queue.map(q => ({ id: q.id, text: '' })) : undefined } : {}),
  };
}

const { fitContext } = require('./lib/csmcontext'); // contexte de démarrage sous 9 000 octets

function setStatus(s, status, message) {
  if (s.status === status && s.message === message) return;
  s.status = status;
  s.message = message || '';
  s.statusSince = Date.now();
  broadcast({ t: 'session', s: publicView(s) });
}

function splitArgs(str) {
  const out = []; const re = /"([^"]*)"|'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(str || ''))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

// Claude n'écrit le transcript qu'au premier message : une session jamais utilisée n'est pas reprenable.
// Chemin retenu par conversation (un transcript ne change pas de dossier) : évite de parcourir tous les
// dossiers de projets à chaque appel ; revérifié, et recherché de nouveau s'il a disparu.
const transcriptCache = new Map();
function transcriptPath(id) {
  if (!/^[\w-]+$/.test(id || '')) return null;
  const known = transcriptCache.get(id);
  if (known && fs.existsSync(known)) return known;
  transcriptCache.delete(id);
  try {
    for (const d of fs.readdirSync(PROJECTS)) { const f = path.join(PROJECTS, d, `${id}.jsonl`); if (fs.existsSync(f)) { transcriptCache.set(id, f); return f; } }
  } catch { }
  return null;
}
const transcriptExists = id => !!transcriptPath(id);

// Ctrl+C / Échap n'appellent aucun hook (pas de Stop) : Claude écrit seulement « [Request interrupted by user…] »
// dans le transcript. On le relit peu après la touche pour repasser la session à « prêt ».
function lastTurnInterrupted(id) {
  const f = transcriptPath(id);
  if (!f) return false;
  try {
    const size = fs.statSync(f).size, len = Math.min(size, 64 * 1024), buf = Buffer.alloc(len);
    const fd = fs.openSync(f, 'r'); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n').reverse();
    for (const l of lines) {
      let o; try { o = JSON.parse(l); } catch { continue; }
      if (o.type !== 'user' && o.type !== 'assistant') continue;
      if (o.type === 'assistant') return false;
      const c = o.message && o.message.content;
      const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x && x.text || '').join('') : '';
      return text.startsWith('[Request interrupted by user');
    }
  } catch { }
  return false;
}
function watchInterrupt(s) {
  for (const ms of [700, 2000, 4500]) setTimeout(() => { // 4,5 s : disque lent ou machine chargée
    if ((s.status === 'working' || s.status === 'attention') && lastTurnInterrupted(s.claudeSessionId)) setStatus(s, 'idle', 'interrompu');
  }, ms);
}

// Même enregistrement que /rename de Claude Code : le nom suit la conversation (historique, claude --resume) et
// sert de nom de session aux autres sessions (agent-name : ListAgents, messages entre sessions).
function writeCustomTitle(id, title) {
  const f = transcriptPath(id);
  if (!f || !title) return false;
  try {
    fs.appendFileSync(f, JSON.stringify({ type: 'custom-title', customTitle: title, sessionId: id }) + '\n'
      + JSON.stringify({ type: 'agent-name', agentName: title, sessionId: id }) + '\n');
    return true;
  } catch { return false; }
}
// Dernier nom donné à la conversation (/rename dans Claude Code, ou par l'app) : fin du transcript
function conversationName(id) {
  const f = transcriptPath(id);
  if (!f) return null;
  try {
    const size = fs.statSync(f).size, len = Math.min(size, 256 * 1024), buf = Buffer.alloc(len);
    const fd = fs.openSync(f, 'r'); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    for (const l of buf.toString('utf8').split('\n').reverse()) {
      if (!l.includes('"agent-name"') && !l.includes('"custom-title"')) continue;
      let o; try { o = JSON.parse(l); } catch { continue; }
      const n = o.type === 'agent-name' ? o.agentName : o.type === 'custom-title' ? o.customTitle : null;
      if (typeof n === 'string' && n.trim()) return n.trim();
    }
  } catch { }
  return null;
}
const cleanName = n => String(n || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
// Texte collé dans claude (collage entre crochets) : sans Échap ni caractères de contrôle (C0/C1, sauf \n et \t),
// sinon un « \x1b[201~ » glissé dans le texte fermerait le collage et le reste serait lu comme des touches.
const pasteSafe = t => String(t ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

function renameSession(s, name) {
  s.name = cleanName(name) || s.name;
  s.named = true;
  s.titleFor = s.claudeSessionId && writeCustomTitle(s.claudeSessionId, s.name) ? s.claudeSessionId : null;
  persist();
  broadcast({ t: 'session', s: publicView(s) });
  liveRename(s);
}
// Session ouverte : /rename la renomme aussitôt pour Claude Code (nom vu par les autres sessions), sans relance.
// Pas pendant une demande d'autorisation (le texte y répondrait) : dès qu'elle est réglée.
function liveRename(s) {
  delete s.renameOnIdle;
  const n = cleanName(s.name);
  if (!s.pty || !n || s.lock) return;
  if (s.status === 'attention' || s.status === 'starting') { s.renameOnIdle = true; return; } // dès qu'elle est prête
  s.pty.write(`\x1b[200~/rename ${pasteSafe(n)}\x1b[201~`);
  setTimeout(() => { if (s.pty) s.pty.write('\r'); }, 150);
}
// /rename tapé dans la session : le nom de l'app suit (et part sur les autres machines avec la synchro).
// Un nom donné dans l'app pas encore écrit dans la conversation (session neuve, nom reçu par la synchro) l'emporte.
function followName(s) {
  if (s.renameOnIdle) return liveRename(s);
  if (!s.claudeSessionId || s.lock || (s.named && s.titleFor !== s.claudeSessionId)) return;
  const n = cleanName(conversationName(s.claudeSessionId));
  if (!n || n === s.name) return;
  s.name = n; s.named = true; s.titleFor = s.claudeSessionId;
  persist(); broadcast({ t: 'session', s: publicView(s) });
}
// --name (nom de la session dès le lancement) : seulement si cette version de Claude Code le connaît
// --chrome (Claude in Chrome) : idem, lu dans la même aide
let nameFlag = { bin: '', ok: null, chrome: null, plugin: null, ready: null };
function checkNameFlag() {
  const bin = claudeBin();
  if (nameFlag.bin === bin && nameFlag.ready) return nameFlag.ready;
  nameFlag = { bin, ok: null, chrome: null, plugin: null, ready: null };
  const cur = nameFlag;
  cur.ready = new Promise(resolve => execFile(bin, [...splitArgs(process.env.CSM_CLAUDE_ARGS || ''), '--help'], { timeout: 8000, windowsHide: true, encoding: 'utf8' },
    (err, out) => { cur.ok = !err && /(^|\s)--name\b/.test(out || ''); cur.chrome = !err && /(^|\s)--chrome\b/.test(out || ''); cur.plugin = !err && /(^|\s)--plugin-dir\b/.test(out || ''); resolve(cur.ok); }));
  return cur.ready;
}

// Claude Code en cours de mise à jour : son exécutable disparaît un instant et claudeBin() se rabat sur un autre
// claude de la machine, souvent bien plus ancien (Homebrew, nvm) qui ne connaît pas les options d'aujourd'hui
// (--remote-control…) : la session s'arrêtait aussitôt et il fallait cliquer « Reprendre » plusieurs fois. Une
// session n'est donc jamais lancée avec un claude plus ancien que le meilleur déjà utilisé : elle attend son retour
// (au plus CLAUDE_WAIT_MS), puis part avec ce qui est là.
const CLAUDE_WAIT_MS = Number(process.env.CSM_CLAUDE_WAIT_MS) || 120e3;
let claudeBest = null; // version la plus récente avec laquelle une session a été lancée
const verCmp = (a, b) => { for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0); return 0; };
// Version du Claude Code réellement lancé. Installation npm sous Windows : claudeBin() est node.exe et cli.js est
// passé en argument (lib/config winClaude) ; c'est cli.js que sa mise à jour supprime ou remplace, pas node.exe.
function launchedVersion(bin) {
  const cli = /node(\.exe)?$/i.test(bin) && ((process.env.CSM_CLAUDE_ARGS || '').match(/"([^"]*[\\/]@anthropic-ai[\\/]claude-code[\\/]cli\.js)"/) || [])[1];
  if (cli) {
    try {
      const m = fs.existsSync(cli) && String(JSON.parse(fs.readFileSync(path.join(path.dirname(cli), 'package.json'), 'utf8')).version).match(/(?<!\d)(\d+)\.(\d+)\.(\d+)/);
      return m ? m.slice(1).map(Number) : null;
    } catch { return null; }
  }
  return claudeFound(bin) ? claudeVersion(bin) : null;
}
function claudeTooOld(bin) {
  const v = launchedVersion(bin);
  if (v && (!claudeBest || verCmp(v, claudeBest) > 0) && !claudeFallback) claudeBest = v;
  return !!claudeBest && (!v || verCmp(v, claudeBest) < 0);
}
function spawnSession(s, { resume, fork, restored } = {}, waitedSince = 0) {
  if (ctx.isWiping?.()) return; // effacement en cours (lib/wipe.js) : aucun claude n'est relancé
  // attendre la fin de la mise à jour de Claude Code : nouvel essai toutes les 3 s, au plus CLAUDE_WAIT_MS
  const waitClaude = () => {
    const since = waitedSince || Date.now();
    if (Date.now() - since >= CLAUDE_WAIT_MS) return false;
    if (!waitedSince) appendOut(s, '\r\n\x1b[90m[Kalyxo] Mise à jour de Claude Code en cours : la session démarre dès qu\'elle est finie…\x1b[0m\r\n');
    setStatus(s, 'starting', 'mise à jour de Claude Code…');
    clearTimeout(s.claudeWait);
    s.claudeWait = setTimeout(() => {
      if (!sessions.has(s.id) || s.pty) return;
      claudeAt = 0; // relit tout de suite les Claude Code installés (sinon une fois par minute pendant un repli)
      spawnSession(s, { resume, fork, restored }, since);
    }, 3000);
    s.claudeWait.unref?.();
    return true;
  };
  if (claudeTooOld(claudeBin()) && waitClaude()) return;
  clearTimeout(s.claudeWait);
  if (resume && !transcriptExists(resume)) resume = undefined;
  // CSM_CLAUDE_ARGS : arguments placés avant ceux de claude (tests : CSM_CLAUDE=node, CSM_CLAUDE_ARGS=faux-claude.js)
  s.settingsFile = settingsFor(s); // réglages de lancement (langue, mémoire, compactage…) : comparés après un changement
  const args = [...splitArgs(process.env.CSM_CLAUDE_ARGS || ''), '--settings', s.settingsFile, ...splitArgs(s.args)];
  if (resume) args.push('--resume', resume);
  if (resume && fork) args.push('--fork-session'); // ponctuel : jamais mémorisé dans s.args
  // nom de la session pour Claude Code (= nom dans l'app, /rename) : --name, sinon la conversation le porte
  const nm = cleanName(s.name);
  if (nm && !/(^|\s)(-n|--name)(\s|=|$)/.test(s.args || '')) {
    if (nameFlag.bin !== claudeBin()) checkNameFlag();
    if (nameFlag.ok) args.push('--name', nm);
    else if (resume && !fork && s.named && conversationName(resume) !== nm) writeCustomTitle(resume, nm);
  }
  // Claude in Chrome dans toutes les sessions (réglage chromeAll) : ajouté à chaque lancement, jamais mémorisé dans
  // s.args, donc aussi pour les sessions créées avant ; --no-chrome dans les arguments d'une session l'emporte
  if (ctx.getSettings?.().chromeAll !== false && !/(^|\s)--(no-)?chrome(\s|=|$)/.test(s.args || '')) {
    if (nameFlag.bin !== claudeBin()) checkNameFlag();
    if (nameFlag.chrome) args.push('--chrome');
  }
  // méthode Chantier (plugin fourni avec CSM, plugin/chantier) : chargée à chaque lancement, jamais mémorisée dans s.args
  // (seulement si ce Claude Code connaît --plugin-dir : un ancien refuserait de démarrer)
  if (ctx.getSettings?.().chantier !== false && fs.existsSync(CHANTIER_PLUGIN)) {
    if (nameFlag.bin !== claudeBin()) checkNameFlag();
    if (nameFlag.plugin) args.push('--plugin-dir', CHANTIER_PLUGIN);
  }
  // skills et agents de Kalyxo (plugin/kalyxo) : même chargement, réglage à part (csmTools)
  if (ctx.getSettings?.().csmTools !== false && fs.existsSync(CSM_PLUGIN)) {
    if (nameFlag.bin !== claudeBin()) checkNameFlag();
    if (nameFlag.plugin) args.push('--plugin-dir', CSM_PLUGIN);
  }
  args.push(...(ctx.remoteArgs?.(s) || [])); // accès depuis l'app Claude (lib/remote.js)
  args.push(...(ctx.typeArgs?.(s) || [])); // type de session d'une extension : consignes (lib/extensions.js)
  args.push(...(ctx.mcpArgs?.(s) || [])); // recherche dans la mémoire IA (MCP csm-memoire, lib/memai)
  const env = { ...process.env, CSM_ID: s.id, CSM_PORT: String(PORT), CSM_TOKEN: tokenFor(s.id), COLORTERM: 'truecolor' };
  const share = ctx.syncEnabled?.() && ctx.shareDir?.(); // dossier partagé entre machines (lib/sync.js)
  if (share) env.CSM_SHARE = share;
  // RTK (lib/rtk.js) : les commandes réécrites par son hook appellent « rtk » (dossier du programme en tête du PATH)
  const rtkDir = ctx.rtkDir?.();
  if (rtkDir) { const k = Object.keys(env).find(x => /^path$/i.test(x)) || 'PATH'; env[k] = rtkDir + path.delimiter + (env[k] || ''); }
  // outils de dev fournis avec CSM (lib/devtools.js) : en fin de PATH, un outil déjà installé sur la machine passe avant
  const toolsDir = ctx.devToolsDir?.();
  if (toolsDir) { const k = Object.keys(env).find(x => /^path$/i.test(x)) || 'PATH'; env[k] = (env[k] || '') + path.delimiter + toolsDir; }
  // Script CLAUDE_ENV_FILE, lu par l'outil Bash de Claude Code avant chaque commande :
  // - RTK : le profil de l'utilisateur est rechargé avant chaque commande (Git Bash : PATH refait, C:\ ou un vieux rtk
  //   passaient devant) : le RTK tenu à jour par CSM est remis en tête ;
  // - coffre chargé en cours de session (« charger le coffre », lib/vault/live.js) : variables de cette session (CSM_ID) ;
  // - un script CLAUDE_ENV_FILE de l'utilisateur est lu ensuite.
  try {
    const posix = p => IS_WIN ? p.replace(/^([A-Za-z]):/, (_m, d) => '/' + d.toLowerCase()).replaceAll('\\', '/') : p;
    const envFile = path.join(DATA, 'rtk-env.sh');
    const live = posix(ctx.vaultLiveDir?.() || path.join(DATA, 'session-env')).replaceAll('"', '');
    const body = '# Kalyxo Sessions : script lu avant chaque commande Bash (server.js spawnSession)\n'
      + (rtkDir ? `export PATH="${posix(rtkDir).replaceAll('"', '')}:$PATH"\n` : '')
      + (toolsDir ? `case ":$PATH:" in *":${posix(toolsDir).replaceAll('"', '')}:"*) ;; *) export PATH="$PATH:${posix(toolsDir).replaceAll('"', '')}" ;; esac\n` : '')
      + `[ -n "$CSM_ID" ] && [ -f "${live}/$CSM_ID.sh" ] && . "${live}/$CSM_ID.sh"\n`
      + '[ -n "$CSM_USER_ENV_FILE" ] && [ -f "$CSM_USER_ENV_FILE" ] && . "$CSM_USER_ENV_FILE"\n';
    if (!fs.existsSync(envFile) || fs.readFileSync(envFile, 'utf8') !== body) fs.writeFileSync(envFile, body);
    if (env.CLAUDE_ENV_FILE && path.resolve(env.CLAUDE_ENV_FILE) !== path.resolve(envFile)) env.CSM_USER_ENV_FILE = env.CLAUDE_ENV_FILE;
    env.CLAUDE_ENV_FILE = envFile;
  } catch (e) { console.error('[Kalyxo] script d’environnement :', e.message); }
  // Si le serveur a été lancé depuis une session Claude, ne pas propager son identité (sinon session "enfant" non persistée).
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID$|CLAUDE_EFFORT$|AI_AGENT$|ELECTRON_RUN_AS_NODE$)/i.test(k)) delete env[k];
  ptyColors(env);
  if (ctx.getSettings?.().classicTerminal !== false) env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1'; // affichage classique (voir sessionSettings)
  // message signalé par les garde-fous du modèle : pas de bascule automatique vers un autre modèle (Claude Code le fait
  // sinon en silence, la session continue sur un modèle que l'utilisateur n'a pas choisi) ; le refus s'affiche tel quel
  env.CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK = '1';
  // session partagée avec un contact (3.96) : ni coffre, ni mémoire des autres projets — même avec l'accord de l'utilisateur
  if (!collabOf(s)) {
    Object.assign(env, ctx.memEnv?.() || {}); // mémoire claude-mem synchronisée, séparée de celle du terminal
    Object.assign(env, ctx.vaultEnv?.(s) || {}); // PAT Azure DevOps de l'organisation du dossier (lib/vault)
  }
  ctx.vaultUnload?.(s.id); // coffre chargé pendant le lancement précédent : déjà dans l'environnement de celui-ci
  Object.assign(env, ctx.typeEnv?.(s) || {}); // type de session : fichier de la vue (CSM_VIEW_FILE)
  // un claude déjà lancé (double « Relancer », reprise automatique + clic…) : arrêté, jamais laissé orphelin
  if (s.pty) { const old = s.pty; s.pty = null; killPty(old); }
  // dossier de travail disparu (supprimé, disque débranché) : pas de claude lancé ailleurs (dossier personnel),
  // la session reste à relancer telle quelle (wantRun inchangé)
  if (!fs.existsSync(s.cwd)) {
    appendOut(s, `\r\n\x1b[31m[Kalyxo] Dossier de travail introuvable : ${s.cwd}\x1b[0m\r\n[Kalyxo] Rétablis-le puis clique « Relancer ».\r\n`);
    setStatus(s, 'exited', 'dossier introuvable');
    return;
  }
  // dossier approuvé d'avance pour Claude Code (réglage trustFolders) : pas de question « trust this folder »
  if (ctx.getSettings?.().trustFolders !== false) require('./lib/trust').trustFolder(s.cwd);
  let p;
  try {
    p = pty.spawn(claudeBin(), args, {
      name: 'xterm-256color', cols: s.cols || 120, rows: s.rows || 32, cwd: s.cwd, env,
    });
  } catch (e) {
    s.pty = null;
    // exécutable présent mais pas lançable (verrouillé pendant son remplacement par la mise à jour, surtout sous
    // Windows) : nouvel essai au lieu d'un « échec du lancement » qu'il fallait relancer à la main
    if (claudeFound(claudeBin()) && waitClaude()) return;
    appendOut(s, claudeFound(claudeBin())
      ? `\r\n\x1b[31m[Kalyxo] Échec du lancement : ${e.message}\x1b[0m\r\n`
      : `\r\n\x1b[31m[Kalyxo] Claude Code est introuvable sur cette machine.\x1b[0m\r\n[Kalyxo] Installe-le (${IS_WIN ? 'PowerShell' : 'Terminal'}) :  ${CLAUDE_INSTALL}\r\n[Kalyxo] puis clique « Relancer » : inutile de redémarrer l'app.\r\n`);
    setStatus(s, 'exited', 'échec du lancement');
    return;
  }
  if (s.paused || s.sleeping) { delete s.paused; delete s.sleeping; persist(); } // reprise : plus en pause ni en veille (lib/sleep.js)
  s.pty = p;
  if (s.wantRun !== true) { s.wantRun = true; persist(); }
  if (!restored) ctx.touchSession?.(s); // lib/lastuse.js : relancée par le démarrage de l'app = pas une utilisation
  s.spawnAt = Date.now(); s.spawnPos = bufEnd(s); // repères de ce lancement (lib/startwatch.js)
  setStatus(s, 'starting');
  p.onData(d => { if (s.pty !== p) return; s.lastActivity = Date.now(); appendOut(s, d); emit('data', s, d); }); // ancien claude : ignoré
  p.onExit(({ exitCode, signal }) => {
    if (s.pty !== p) return; // relancée entre-temps
    ctx.vaultUnload?.(s.id); // secrets chargés en cours de session : pas laissés sur le disque
    if (!sessions.has(s.id)) return; // fermée
    s.pty = null;
    // Sortie volontaire (/exit) => ne pas la relancer au prochain démarrage. Le délai évite de marquer
    // "arrêtées" les sessions tuées par l'extinction de Windows (le serveur meurt avant l'échéance).
    if (s.wantRun === true && !shuttingDown && (exitCode !== 0 || signal)) s.lostAt = Date.now(); // tué, pas quitté par /exit (lib/handover.js)
    setTimeout(() => {
      if (!shuttingDown && !s.pty && sessions.has(s.id)) { s.wantRun = false; persist(); }
    }, 8000);
    appendOut(s, `\r\n\x1b[90m[Kalyxo] session terminée (code ${exitCode})\x1b[0m\r\n`);
    setStatus(s, 'exited', s.paused ? 'en pause' : s.sleeping ? 'en veille' : `code ${exitCode}`);
    emit('exit', s);
  });
}

// Shells lancés en arrière-plan par Claude (« 1 shell still running », « · 2 shells · » dans le bas de l'écran) :
// la session travaille encore même au repos. Lu dans la fin de la sortie, au plus une fois par seconde.
function shellsSoon(s) {
  if (s.shellTimer) return;
  s.shellTimer = setTimeout(() => {
    s.shellTimer = null;
    const tail = stripAnsi(s.buf.slice(-4000)), m = [...tail.matchAll(/\b(\d{1,2}) (?:background )?shells?\b/g)].pop();
    const n = m && tail.length - m.index < 1500 ? Number(m[1]) : 0; // seulement dans le bas de l'écran actuel
    if ((s.bgShells || 0) !== n) { s.bgShells = n || undefined; broadcast({ t: 'session', s: publicView(s) }); }
  }, 1000);
  s.shellTimer.unref?.();
}
// Position de la fin de la sortie (nombre de caractères écrits depuis le démarrage du serveur) : la fenêtre la garde
// avec la copie d'un terminal libéré (public/app.js syncTerms) et ne redemande que la suite.
const bufEnd = s => (s.bufCut || 0) + s.buf.length;
function appendOut(s, d) {
  s.buf += d; s.bufDirty = true;
  shellsSoon(s);
  if (s.buf.length > SCROLLBACK_MAX) {
    // coupe au prochain saut de ligne pour limiter les séquences d'échappement tronquées
    let cut = s.buf.length - SCROLLBACK_MAX;
    const nl = s.buf.indexOf('\n', cut);
    cut = nl > 0 ? nl + 1 : cut;
    s.bufCut = (s.bufCut || 0) + cut; // position de s.buf[0] dans toute la sortie de la session (bufEnd)
    s.buf = s.buf.slice(cut);
  }
  const data = JSON.stringify({ t: 'out', id: s.id, d, p: bufEnd(s) });
  const now = Date.now();
  for (const c of clients) if (wsReady(c) && (!s.lock || ctx.wsCan?.(s, c))) {
    if (!c.lazy || c.sub.has(s.id)) c.send(data);
    // fenêtre qui n'affiche pas ce terminal : un signal d'activité (pastille « non lu »), au plus une fois par seconde
    else if (now - (c.actAt.get(s.id) || 0) >= 1000) { c.actAt.set(s.id, now); c.send(JSON.stringify({ t: 'act', id: s.id })); }
  }
}

function createSession({ name, cwd, args, resume, fork, ...more }) {
  cwd = cwd ? path.resolve(cwd.replace(/^~(?=$|[\\/])/, os.homedir())) : os.homedir();
  const id = crypto.randomBytes(6).toString('hex');
  const order = Math.max(0, ...[...sessions.values()].map(x => x.order || 0)) + 1;
  const s = {
    id, name: name || path.basename(cwd || '') || 'session', cwd: cwd || os.homedir(), args: args || '',
    claudeSessionId: resume || null, createdAt: Date.now(), lastActivity: Date.now(),
    status: 'starting', message: '', statusSince: Date.now(), buf: '', pty: null, order,
    ...Object.fromEntries(EXTRA_FIELDS.filter(k => more[k] !== undefined).map(k => [k, more[k]])),
  };
  if (more.initialPrompt) s.initialPrompt = String(more.initialPrompt).slice(0, 20000); // envoyé au premier SessionStart (lib/queue)
  ctx.inheritGroupLock?.(s); // groupe verrouillé : la nouvelle session l'est aussi (lib/lock.js)
  sessions.set(id, s);
  spawnSession(s, { resume, fork });
  persist();
  broadcast({ t: 'session', s: publicView(s) });
  return s;
}

// Une seule demande d'arrêt par processus : sous Windows, arrêter deux fois le même terminal (conpty) corrompt la
// mémoire du module natif et fait tomber tout le serveur (code 0xC0000374).
// Saisie longue (collage d'un long texte, 3.94.1) : écrite dans le terminal par morceaux, dans l'ordre. Écrite d'un
// coup, ConPTY (Windows) perdait ou mélangeait des caractères et le terminal se figeait. Une coupure ne tombe jamais
// au milieu d'une séquence d'échappement (un ESC seul serait lu comme la touche Échap) ni d'un caractère en deux parties.
const IN_CHUNK = 512, IN_GAP_MS = 6;
function splitInput(d) {
  const out = [];
  for (let i = 0; i < d.length;) {
    let j = Math.min(d.length, i + IN_CHUNK);
    if (j < d.length) {
      const esc = d.lastIndexOf('\x1b', j - 1);
      if (esc > i && j - esc < 16) j = esc;
      const c = d.charCodeAt(j - 1);
      if (c >= 0xd800 && c <= 0xdbff) j--;
    }
    out.push(d.slice(i, j));
    i = j;
  }
  return out;
}
// Longueur approchée du texte en cours de saisie dans l'invite de Claude : Entrée, Ctrl+C ou Ctrl+U la remettent à
// zéro, Retour arrière la réduit, une séquence d'échappement (flèches…) ne compte pas, un collage compte.
const ESC_CHAR = String.fromCharCode(27);
const PASTE_MARKS = new RegExp(`${ESC_CHAR}\\[20[01]~`, 'g'); // début / fin de collage
const ESC_SEQ = new RegExp(`${ESC_CHAR}(?:\\[[0-9;?]*[ -/]*[@-~]|O.|.)?`, 'g'); // séquence d'échappement (flèches…)
function draftAfter(len, d) {
  const sub = d.replace(PASTE_MARKS, '');
  const cut = Math.max(sub.lastIndexOf('\r'), sub.lastIndexOf('\x03'), sub.lastIndexOf('\x15'));
  if (cut >= 0) { len = 0; d = sub.slice(cut + 1); } else d = sub;
  d = d.replace(ESC_SEQ, '');
  for (const ch of d) {
    if (ch === '\x7f' || ch === '\b') len = Math.max(0, len - 1);
    else if (ch >= ' ' || ch === '\n') len++;
  }
  return len;
}
function ptyInput(s, d) {
  s.inputAt = Date.now(); // saisie récente : pas de relance pour réglages qui couperait le message (on('idle') plus bas)
  s.draftLen = draftAfter(s.draftLen || 0, d); // texte tapé et pas encore envoyé : la file d'attente l'attend (lib/queue.js)
  if (!s.inQ?.length && d.length <= IN_CHUNK) { s.pty.write(d); return; }
  (s.inQ ||= []).push(...splitInput(d));
  if (s.inBusy) return;
  s.inBusy = true;
  const p = s.pty;
  const next = () => {
    if (s.pty !== p || !s.inQ.length) { s.inBusy = false; s.inQ = []; return; } // claude relancé ou fini : on s'arrête
    try { p.write(s.inQ.shift()); } catch { }
    setTimeout(next, IN_GAP_MS);
  };
  next();
}

function killPty(p) {
  if (!p || p.csmKilled) return;
  p.csmKilled = true;
  try { p.kill(); } catch { }
}
function killSession(s) { killPty(s.pty); }

// Sessions de la dernière exécution du serveur (reboot, crash, csm restart) : celles qui tournaient sont
// relancées automatiquement avec --resume ; celles arrêtées volontairement restent reprenables d'un clic.
let shuttingDown = false;
const toRestore = [];
// Contenu du terminal de chaque session, gardé sur disque (DATA/scrollback) : après un redémarrage de l'app (mise
// à jour, reboot), la discussion passée reste visible au-dessus de la conversation reprise. Sans lui, une
// conversation compactée ne montrait plus que « Conversation compacted ». Session verrouillée : rien d'écrit.
const SCROLL_DIR = path.join(DATA, 'scrollback'), SCROLL_KEEP = 1024 * 1024;
const scrollFile = id => path.join(SCROLL_DIR, `${id}.log`);
function saveScrollback(s, sync) {
  if (!s.bufDirty) return;
  s.bufDirty = false;
  const f = scrollFile(s.id);
  if (s.lock || !s.buf) { fs.rm(f, { force: true }, () => { }); return; }
  let b = s.buf;
  if (b.length > SCROLL_KEEP) { const nl = b.indexOf('\n', b.length - SCROLL_KEEP); b = b.slice(nl > 0 ? nl + 1 : b.length - SCROLL_KEEP); }
  try { fs.mkdirSync(SCROLL_DIR, { recursive: true, mode: 0o700 }); } catch { }
  if (sync) { try { fs.writeFileSync(f, b, { mode: 0o600 }); } catch { } }
  else fs.writeFile(f, b, { mode: 0o600 }, () => { });
}
function saveAllScrollback(sync) {
  for (const s of sessions.values()) saveScrollback(s, sync);
  // sessions supprimées : leur contenu ne reste pas sur le disque
  try { for (const f of fs.readdirSync(SCROLL_DIR)) if (!sessions.has(f.replace(/\.log$/, ''))) fs.rm(path.join(SCROLL_DIR, f), { force: true }, () => { }); } catch { }
}
setInterval(() => { if (!shuttingDown) saveAllScrollback(false); }, Number(process.env.CSM_SCROLL_SAVE_MS) || 60e3).unref?.();
const savedScrollback = id => { try { return fs.readFileSync(scrollFile(id), 'utf8'); } catch { return ''; } };
const restoredMark = what => `\r\n\x1b[90m[Kalyxo] ── ${what} ──\x1b[0m\r\n`;
// Liste illisible (coupure de courant, fichier retenu par un antivirus) : relue quelques fois, puis reprise de la copie faite au dernier
// démarrage réussi. sessionsLost : la synchro ne doit pas prendre les sessions manquantes pour des suppressions (lib/sync.js)
let sessionsLost = false;
function readStore() {
  const read = f => {
    const l = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!Array.isArray(l)) throw new Error('liste attendue');
    return l;
  };
  const copy = () => { try { fs.copyFileSync(STORE, STORE + '.bak'); fs.chmodSync(STORE + '.bak', 0o600); } catch { } };
  let err;
  for (let i = 0; i < 4; i++) {
    try {
      const l = read(STORE);
      if (l.length) copy();
      return l;
    } catch (e) { err = e; }
    if (err.code === 'ENOENT' || err instanceof SyntaxError) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
  }
  const bak = () => { try { return read(STORE + '.bak'); } catch { return []; } };
  if (err.code === 'ENOENT') {
    const l = bak();
    if (l.length) { sessionsLost = true; console.error('sessions.json absent : repris de la copie'); }
    return l;
  }
  sessionsLost = true;
  const bad = `${STORE}.bad-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  try { fs.renameSync(STORE, bad); } catch { }
  console.error(`sessions.json illisible (${err.message}) : mis de côté dans ${bad}, copie reprise`);
  return bak();
}
for (const x of readStore()) {
  const asleep = x.sleeping ? 'en veille' : 'arrêtée';
  const s = { ...x, status: 'exited', message: x.paused ? 'en pause' : asleep, statusSince: Date.now(), lastActivity: x.createdAt, buf: '', pty: null };
  sessions.set(x.id, s);
  const before = x.lock ? '' : savedScrollback(x.id);
  s.buf = before + (before ? restoredMark('avant le redémarrage de l\'app') : ''); // affiché dès l'ouverture de la fenêtre
  s.hasHistory = !!before;
  if (x.wantRun !== false) toRestore.push(s);
  else if (x.sleeping) s.buf += `\x1b[90m[Kalyxo] Session en veille : elle se réveille quand tu l'affiches.\x1b[0m\r\n`;
  else s.buf += `\x1b[90m[Kalyxo] Session arrêtée. Cliquer « Reprendre » pour la relancer.\x1b[0m\r\n`;
}

// Ménage au démarrage puis toutes les 6 h : réglages de lancement d'anciennes versions (un fichier par combinaison de
// réglages) qu'aucune session n'utilise plus, et relevés de quota de la barre d'état (statusline.js) de plus d'1 jour.
function cleanupFiles() {
  const day = Date.now() - 86400e3;
  const used = new Set([...sessions.values()].map(s => s.settingsFile && path.basename(s.settingsFile)).filter(Boolean));
  const old = f => { try { return fs.statSync(f).mtimeMs < day; } catch { return false; } };
  try { for (const f of fs.readdirSync(DATA)) if (/^session-settings-\w+\.json$/.test(f) && !used.has(f) && old(path.join(DATA, f))) fs.rmSync(path.join(DATA, f), { force: true }); } catch { }
  try { for (const f of fs.readdirSync(os.tmpdir())) if (f.startsWith('csm-quota-') && old(path.join(os.tmpdir(), f))) fs.rmSync(path.join(os.tmpdir(), f), { force: true, recursive: true }); } catch { }
}
cleanupFiles();
setInterval(cleanupFiles, 6 * 3600e3).unref?.();

function restoreSessions() {
  // --name vérifié d'abord (au plus 9 s) : les sessions restaurées gardent leur nom pour les autres sessions
  // et le réseau : sessions relancées avant lui = serveurs MCP en échec jusqu'à un /mcp à la main (lib/netwait.js)
  const NET_OK = { ok: true, missing: [] };
  const netReady = toRestore.length && ctx.waitNetwork ? ctx.waitNetwork().then(r => {
    if (r.waited > 1000 || !r.ok) console.error(`réseau : ${r.ok ? 'prêt' : `toujours injoignable (${r.missing.join(', ')})`} après ${Math.round(r.waited / 1000)} s`);
    return r;
  }).catch(() => NET_OK) : Promise.resolve(NET_OK);
  Promise.all([Promise.race([checkNameFlag(), new Promise(r => setTimeout(r, 9000))]).catch(() => { }), netReady])
    .then(([, netState]) => toRestore.forEach((s, i) => setTimeout(() => { restoreOne(s, netState).catch(() => { }); }, i * 1200)))
    .catch(() => { }); // échelonné : évite de lancer N claude + hooks en même temps
}

// mémoire presque pleine : relance différée jusqu'à ce qu'il en reste (« ne jamais mettre en veille » : attend le
// temps qu'il faut) ; sinon la session reste en veille au lieu de faire tomber la machine (lib/sleep.js)
async function memoryRoomFor(s) {
  if (!ctx.memoryRoom) return true;
  if (await ctx.memoryRoom(s.noSleep ? Infinity : undefined)) return true;
  if (!sessions.has(s.id) || s.pty) return false;
  s.sleeping = true; s.wantRun = false; s.message = 'en veille'; persist();
  appendOut(s, `\x1b[90m[Kalyxo] Mémoire presque pleine : session laissée en veille, elle se réveille quand tu l’affiches.\x1b[0m\r\n`);
  broadcast({ t: 'session', s: publicView(s) });
  return false;
}

async function restoreOne(s, netState) {
  if (!sessions.has(s.id) || s.pty || s.sleeping) return;
  // rouverte entre-temps sur une autre machine, allumée : laissée arrêtée ici (lib/handover.js)
  const there = await ctx.runningElsewhere?.(s).catch(() => '');
  if (!sessions.has(s.id) || s.pty || s.sleeping) return;
  if (there) {
    s.wantRun = false; s.liveOn = there; persist();
    appendOut(s, `\x1b[90m[Kalyxo] Ouverte sur ${there} : pas relancée ici. « Reprendre » pour continuer sur cette machine.\x1b[0m\r\n`);
    broadcast({ t: 'session', s: publicView(s) });
    return;
  }
  if (ctx.sleepOnRestore?.(s)) return; // au repos et pas affichée : en veille, relancée à l'affichage (lib/sleep.js)
  if (!(await memoryRoomFor(s))) return;
  // rien d'enregistré (première fois, ou conversation venue d'une autre machine) : discussion d'avant la compaction
  // d'abord la dernière version de la conversation (synchro, au plus 30 s) : relancée avec une copie ancienne,
  // la session aurait ensuite renvoyé cette copie par-dessus le travail fait sur une autre machine
  try { await Promise.race([ctx.prepareResume?.(s), new Promise(r => setTimeout(r, 30000))]); } catch { }
  try { await showCompacted(s); } catch { }
  if (!sessions.has(s.id) || s.pty || s.sleeping) return;
  appendOut(s, `\x1b[90m[Kalyxo] Session restaurée.\x1b[0m\r\n`);
  if (!netState.ok) appendOut(s, `\x1b[33m[Kalyxo] Réseau pas encore prêt (${netState.missing.join(', ')}) : des serveurs MCP peuvent manquer, tape /mcp pour les reconnecter.\x1b[0m\r\n`);
  try { followModel(s); } catch { } // changé juste avant l'arrêt : pas encore retenu
  spawnSession(s, { resume: s.claudeSessionId || undefined, restored: true });
}

// ---------------------------------------------------------------- historique (~/.claude/projects)
const histCache = new Map(); // file -> { mtime, entry }

function readSlice(fd, pos, len) {
  const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return b.slice(0, n).toString('utf8');
}

function parseTranscript(file, stat) {
  const fd = fs.openSync(file, 'r');
  try {
    const HEAD = 96 * 1024, TAIL = 96 * 1024;
    const head = readSlice(fd, 0, Math.min(HEAD, stat.size));
    const tail = stat.size > HEAD ? readSlice(fd, Math.max(0, stat.size - TAIL), Math.min(TAIL, stat.size)) : '';
    let cwd = null, title = null, customTitle = null, lastPrompt = null, firstPrompt = null, branch = null;
    for (const line of (head + '\n' + tail).split('\n')) {
      if (!line.startsWith('{')) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (!cwd && o.cwd) cwd = o.cwd;
      if (!branch && o.gitBranch && o.gitBranch !== 'HEAD') branch = o.gitBranch;
      if (o.type === 'ai-title' && o.aiTitle) title = o.aiTitle;
      if (o.type === 'custom-title' && o.customTitle) customTitle = o.customTitle;
      if (o.type === 'summary' && o.summary && !title) title = o.summary;
      if (o.type === 'last-prompt' && o.lastPrompt) lastPrompt = o.lastPrompt;
      if (!firstPrompt && o.type === 'user' && o.message && !o.isMeta) {
        const c = o.message.content;
        const txt = typeof c === 'string' ? c : Array.isArray(c) ? (c.find(p => p.type === 'text') || {}).text : null;
        if (txt && !txt.startsWith('<') && !txt.startsWith('Caveat:')) firstPrompt = txt;
      }
    }
    if (!cwd && !firstPrompt && !title) return null;
    return {
      id: path.basename(file, '.jsonl'), cwd, branch,
      title: customTitle || title || (firstPrompt || lastPrompt || '').slice(0, 120) || '(sans titre)',
      lastPrompt: (lastPrompt || firstPrompt || '').slice(0, 200),
      mtime: stat.mtimeMs, size: stat.size,
    };
  } finally { fs.closeSync(fd); }
}

function history() {
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(PROJECTS); } catch { return out; }
  const seen = new Set();
  for (const d of dirs) {
    if (/observer-sessions/i.test(d)) continue; // sessions internes de claude-mem
    const dir = path.join(PROJECTS, d);
    let files; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = path.join(dir, f);
      seen.add(file);
      let st; try { st = fs.statSync(file); } catch { continue; }
      if (st.size < 200) continue;
      const c = histCache.get(file);
      if (c && c.mtime === st.mtimeMs) { if (c.entry) out.push(c.entry); continue; }
      let entry = null; try { entry = parseTranscript(file, st); } catch { }
      histCache.set(file, { mtime: st.mtimeMs, entry });
      if (entry) out.push(entry);
    }
  }
  for (const f of histCache.keys()) if (!seen.has(f)) histCache.delete(f); // conversations supprimées : oubliées
  return out.sort((a, b) => b.mtime - a.mtime);
}

// ---------------------------------------------------------------- sélecteur de dossier natif
let picking = null;
function pickFolder(initial) {
  if (picking) return picking; // un seul dialogue à la fois
  const env = require('./lib/psenv').psEnv({ ...process.env, CSM_INITIAL: initial || '' });
  let cmd, args;
  if (IS_WIN) {
    // pwsh 7 = dialogue moderne ; Windows PowerShell 5.1 (toujours présent) en secours.
    cmd = process.env.CSM_PWSH || which('pwsh') || 'powershell.exe';
    args = ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'pick-folder.ps1')];
  } else if (IS_MAC) {
    // Le dialogue est rattaché à l'application au premier plan (la fenêtre csm) pour ne pas s'ouvrir derrière.
    cmd = 'osascript';
    args = ['-e', 'set p to system attribute "CSM_INITIAL"',
      '-e', 'tell application (path to frontmost application as text)',
      '-e', 'if p is not "" then',
      '-e', 'set f to choose folder with prompt "Dossier de travail de la session Claude" default location (POSIX file p)',
      '-e', 'else',
      '-e', 'set f to choose folder with prompt "Dossier de travail de la session Claude"',
      '-e', 'end if',
      '-e', 'end tell',
      '-e', 'POSIX path of f'];
    if (initial && !fs.existsSync(initial)) env.CSM_INITIAL = '';
  } else {
    cmd = 'zenity'; args = ['--file-selection', '--directory', ...(initial ? ['--filename', initial + '/'] : [])];
  }
  picking = new Promise(resolve => {
    execFile(cmd, args, { env, windowsHide: true, timeout: 10 * 60 * 1000, encoding: 'utf8' },
      (err, stdout) => {
        let p = err ? null : (stdout || '').trim() || null;
        if (p && p.length > 1 && !IS_WIN) p = p.replace(/\/$/, '');
        resolve(p);
      });
  }).finally(() => { picking = null; });
  return picking;
}

// ---------------------------------------------------------------- sessions ouvertes dans un terminal
// Claude Code tient un registre des sessions interactives en cours : ~/.claude/sessions/<pid>.json.
const REGISTRY = path.join(os.homedir(), '.claude', 'sessions');

function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// Plusieurs moteurs CSM peuvent tourner sur la machine (CSM normal, app native installée, copies portables), chacun
// avec ses données : chacun publie ici les sessions qu'il gère, et aucun ne présente celles d'un autre comme
// « ouvertes dans un terminal » (sinon « Déplacer » les arrêtait chez l'autre).
const ENGINES = path.join(os.tmpdir(), 'csm-engines');
function publishEngine() {
  try {
    fs.mkdirSync(ENGINES, { recursive: true });
    fs.writeFileSync(path.join(ENGINES, `${process.pid}.json`), JSON.stringify({
      pid: process.pid, port: PORT,
      ids: [...sessions.values()].map(s => s.claudeSessionId).filter(Boolean),
      pids: [...sessions.values()].filter(s => s.pty).map(s => s.pty.pid),
    }));
  } catch { }
}
function otherEngines() {
  const ids = new Set(), pids = new Set();
  let files = []; try { files = fs.readdirSync(ENGINES).filter(f => /^\d+\.json$/.test(f)); } catch { }
  for (const f of files) {
    const owner = Number(f.slice(0, -5));
    if (owner === process.pid) continue;
    if (!pidAlive(owner)) { try { fs.unlinkSync(path.join(ENGINES, f)); } catch { } continue; }
    try { const o = JSON.parse(fs.readFileSync(path.join(ENGINES, f), 'utf8')); (o.ids || []).forEach(x => ids.add(x)); (o.pids || []).forEach(x => pids.add(x)); } catch { }
  }
  return { ids, pids };
}
setInterval(publishEngine, 3000).unref?.();
process.on('exit', () => { try { fs.unlinkSync(path.join(ENGINES, `${process.pid}.json`)); } catch { } });

function externalSessions() {
  publishEngine();
  const others = otherEngines();
  const managedIds = new Set([...sessions.values()].map(s => s.claudeSessionId).filter(Boolean).concat([...others.ids]));
  const managedPids = new Set([...sessions.values()].filter(s => s.pty).map(s => s.pty.pid).concat([...others.pids]));
  let files = []; try { files = fs.readdirSync(REGISTRY).filter(f => /^\d+\.json$/.test(f)); } catch { }
  let titles = null; // historique lu seulement s'il y a une session extérieure à nommer
  const out = [];
  for (const f of files) {
    let o; try { o = JSON.parse(fs.readFileSync(path.join(REGISTRY, f), 'utf8')); } catch { continue; }
    if (o.kind !== 'interactive' || o.entrypoint !== 'cli' || !o.sessionId) continue; // exclut SDK / observateurs
    if (managedIds.has(o.sessionId) || managedPids.has(o.pid) || !pidAlive(o.pid)) continue;
    out.push({
      pid: o.pid, sessionId: o.sessionId, cwd: o.cwd, status: o.status, startedAt: o.startedAt,
      title: (titles ||= new Map(history().map(h => [h.id, h.title]))).get(o.sessionId) || path.basename(o.cwd || '') || o.sessionId.slice(0, 8),
    });
  }
  return out.sort((a, b) => b.startedAt - a.startedAt);
}

// Modèle réellement utilisé par la conversation (dernier message de Claude dans le transcript),
// pour que « Déplacer » / « Copier » ne change pas de modèle ; sinon le modèle par défaut des réglages.
function conversationModelArgs(id) {
  const f = transcriptPath(id);
  if (f) {
    try {
      const size = fs.statSync(f).size, len = Math.min(size, 256 * 1024), buf = Buffer.alloc(len);
      const fd = fs.openSync(f, 'r'); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
      for (const l of buf.toString('utf8').split('\n').reverse()) {
        let o; try { o = JSON.parse(l); } catch { continue; }
        if (o.isSidechain) continue; // sous-agent : son modèle n'est pas celui de la conversation
        const m = o.type === 'assistant' && o.message && o.message.model;
        if (m && /^[\w.-]+$/.test(m) && m !== '<synthetic>') return `--model ${m}`;
      }
    } catch { }
  }
  const def = ctx.getSettings?.().defaultModel;
  return def ? `--model ${def}` : '';
}

// Déplace une session de terminal dans csm : arrête le processus du terminal puis reprend la conversation ici.
// mode 'copy' : le terminal continue, csm reprend une copie de la conversation (--fork-session, nouvel id).
// Dossier où la conversation a lieu (champ cwd de ses derniers messages). Claude Code n'en indique parfois pas
// le même dans ~/.claude/sessions (session passée dans un worktree, dossier changé en cours de route) ; or
// --resume ne cherche la conversation que dans le dossier courant : la reprise échouait et la session s'arrêtait.
function conversationCwd(id) {
  const f = transcriptPath(id);
  if (!f) return null;
  try {
    const size = fs.statSync(f).size, len = Math.min(size, 256 * 1024), buf = Buffer.alloc(len);
    const fd = fs.openSync(f, 'r'); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    for (const l of buf.toString('utf8').split('\n').reverse()) {
      let o; try { o = JSON.parse(l); } catch { continue; }
      if (typeof o.cwd === 'string' && o.cwd && fs.existsSync(o.cwd)) return o.cwd;
    }
  } catch { }
  return null;
}
async function importExternal(pid, sessionId, mode) {
  const ext = externalSessions().find(x => x.pid === pid && x.sessionId === sessionId);
  if (!ext) throw new Error('session introuvable (déjà fermée ou déjà dans csm)');
  const cwd = conversationCwd(sessionId) || ext.cwd;
  if (mode === 'copy') {
    const has = !!transcriptPath(sessionId);
    return createSession({ cwd, name: `${ext.title.slice(0, 34)} (copie)`, resume: has ? sessionId : undefined, args: conversationModelArgs(sessionId), fork: has });
  }
  try { process.kill(pid); } catch { }
  for (let i = 0; i < 50 && pidAlive(pid); i++) await new Promise(r => setTimeout(r, 100));
  if (pidAlive(pid)) throw new Error(`le processus ${pid} ne s'arrête pas`);
  await new Promise(r => setTimeout(r, 300)); // laisse le transcript se fermer
  // aucun message échangé dans le terminal : pas de conversation à reprendre (--resume échouerait), une neuve
  const has = !!transcriptPath(sessionId);
  // elle travaillait : la tâche interrompue par l'arrêt du terminal repart d'elle-même (« continue » dès que prête)
  return createSession({ cwd, name: ext.title.slice(0, 40), resume: has ? sessionId : undefined, args: conversationModelArgs(sessionId),
    initialPrompt: has && ext.status === 'busy' ? 'continue' : undefined });
}

// ---------------------------------------------------------------- HTTP
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const STATIC = {
  '/xterm.js': 'node_modules/@xterm/xterm/lib/xterm.js',
  '/xterm.css': 'node_modules/@xterm/xterm/css/xterm.css',
  '/addon-fit.js': 'node_modules/@xterm/addon-fit/lib/addon-fit.js',
  '/addon-web-links.js': 'node_modules/@xterm/addon-web-links/lib/addon-web-links.js',
  '/addon-webgl.js': 'node_modules/@xterm/addon-webgl/lib/addon-webgl.js',
  '/addon-serialize.js': 'node_modules/@xterm/addon-serialize/lib/addon-serialize.js',
  '/addon-search.js': 'node_modules/@xterm/addon-search/lib/addon-search.js',
};

// Aucun script inline ni ressource externe ; WebSocket limité au serveur local ; pas d'intégration dans un cadre.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", // xterm injecte des <style>
    "img-src 'self' data: blob:", "font-src 'self' data:",
    `connect-src 'self' ws://127.0.0.1:${PORT} ws://localhost:${PORT}`,
    // aperçu de l'application en développement (lib/preview.js) : seulement des serveurs locaux, dans un cadre isolé
    "frame-src http://localhost:* http://127.0.0.1:* https://localhost:* https://127.0.0.1:*",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

// Routes refusées à une requête venue d'un pilote (défense en profondeur : un pilote a aussi un terminal ici) :
// arrêt de l'app, code de synchro (changer, quitter, retirer une machine), réglages du pilotage lui-même,
// connexion de Claude Code, ce qui installe ou applique du code (extensions, plugins, règles et skills reçus, import
// .csmx), export vers un chemin de cette machine, verrouillage d'une session (priverait l'utilisateur d'ici),
// ouverture d'un éditeur sur cet écran ; un navigateur (accès web) ne lit pas non plus les valeurs du coffre.
// Le sélecteur de dossier ouvrirait une fenêtre sur cette machine : le chemin se saisit.
function remoteForbidden(method, rawPath, kind) {
  let p; try { p = trimEndChars(decodeURIComponent(rawPath).toLowerCase().replace(/\/{2,}/g, '/'), '/'); } catch { return 'path'; }
  if (p === '/api/pick-folder') return 'folder';
  if (p === '/api/shutdown' || p.startsWith('/api/wipe') || p === '/api/sync/rotate' || p === '/api/sync/code' || p === '/api/sync/account-link' || p.startsWith('/api/sync/machines')) return 'local';
  if (p.startsWith('/api/remote') && !(method === 'GET' && p === '/api/remote/status')) return 'local';
  if (method !== 'GET' && (p.startsWith('/api/transfer') || p.startsWith('/api/extensions') || p.startsWith('/api/shop') || p.startsWith('/api/hub/folders') || p === '/api/skills' || p.startsWith('/api/auth/') || p.startsWith('/api/secrets')
    || p === '/api/claude-sync/decide' || p === '/api/claude-sync/restore' || p === '/api/sync/plugins/decide' || /^\/api\/sessions\/\w+\/(open|lock)$/.test(p))) return 'local';
  if (kind === 'web' && /^\/api\/vault\/[0-9a-f]{12}\/reveal$/.test(p)) return 'local';
  return '';
}
function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// session à qui ce jeton a été donné (index, puis comparaison en temps constant) ; null sinon
const sessionOfToken = tk => sessionTokens.sessionOf(tk);
// Routes ouvertes au jeton d'une session (S-06) : 'collab' = aussi à une session partagée avec un contact (hooks, salons) ;
// 'own' = refusé à une session partagée (mémoire, autres sessions, coffre, environnement, capacités : rien de tout cela
// ne doit atteindre un contact, garde-fou de lib/salons.js contourné ou non)
function sessionRoute(method, p) {
  if (method === 'POST' && (p === '/api/hook' || p === '/api/hook/raw')) return 'collab';
  if ((method === 'GET' && p === '/api/salons/mine') || (method === 'POST' && p === '/api/salons/send')) return 'collab'; // salons entre utilisateurs (lib/salons.js)
  if (method === 'GET' && /^\/api\/memory\/ai\/(search|item|timeline)(\/|$)/.test(p)) return 'own'; // MCP csm-memoire (lib/memai/mcp.js)
  if (method === 'GET' && p === '/api/hub/search') return 'own'; // outil `savoir` (lib/hub)
  if ((method === 'GET' && p === '/api/peers') || (method === 'POST' && p === '/api/peers/wake')) return 'own'; // sessions entre elles (lib/peers.js)
  if (method === 'POST' && (p === '/api/vault/from-session' || p === '/api/vault/load-session')) return 'own'; // outils `coffre` (ajout seul) et `coffre_charger` (lib/vault)
  if (method === 'GET' && (p === '/api/engineering/environment' || p === '/api/engineering/capabilities')) return 'own'; // outils `environnement` et `capacites` (lib/engineering.js)
  return '';
}
function hostOk(req) {
  const h = (req.headers.host || '').toLowerCase();
  return h === `127.0.0.1:${PORT}` || h === `localhost:${PORT}`;
}

// réponse JSON (nommée ainsi pour la route des hooks, où « json » est remplacé pour la variante curl)
const jsonReply = (res, code, body) => json(res, code, body);
function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function saveUpload(req, rawName) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > UPLOAD_MAX) { reject(new Error('fichier trop gros (30 Mo max)')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        fs.mkdirSync(UPLOADS, { recursive: true });
        let name = decodeURIComponent(rawName || '') || 'image.png';
        name = path.basename(name).replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(-80) || 'fichier';
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const file = path.join(UPLOADS, `${stamp}-${crypto.randomBytes(3).toString('hex')}-${name}`);
        fs.writeFileSync(file, Buffer.concat(chunks));
        resolve(file);
      } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

// Ménage : copies de plus de 7 jours.
try {
  for (const f of fs.readdirSync(UPLOADS)) {
    const full = path.join(UPLOADS, f);
    if (Date.now() - fs.statSync(full).mtimeMs > 7 * 86400e3) fs.unlinkSync(full);
  }
} catch { }

function readBody(req) {
  return new Promise((resolve, reject) => {
    // morceaux bruts réunis à la fin : un caractère UTF-8 à cheval sur deux morceaux reste entier
    const chunks = []; let n = 0;
    req.on('data', c => { chunks.push(c); n += c.length; if (n > 1e6) req.destroy(); });
    req.on('end', () => { try { const b = Buffer.concat(chunks).toString('utf8'); resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

// Routes des modules (lib/*.js) : route('GET', /^/api/x$/, async ({ req, res, m, url }) => …)
const ROUTES = [];
function route(method, re, fn) { ROUTES.push({ method, re, fn }); }

const server = http.createServer(async (req, res) => {
  if (!hostOk(req)) { res.writeHead(403); return res.end('bad host'); }
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8').replace('__CSM_TOKEN__', TOKEN)
      .replace('<html ', process.env.CSM_SERVER === '1' ? '<html data-serveur ' : '<html ') // hébergé (session-server/) : sans la page Synchronisation
      // version des fichiers sur disque (relue à chaque fois) : diffère de VERSION si le code a changé depuis le démarrage
      .replace('__CSM_VERSION__', (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { return ''; } })());
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    return res.end(html);
  }
  if (req.method === 'GET' && (STATIC[p] || /^\/[\w.-]+\.(js|css|svg|png)$/.test(p) || /^\/fonts\/[\w.-]+\.woff2$/.test(p))) { // polices embarquées (public/fonts, licence OFL)
    const file = STATIC[p] ? path.join(ROOT, STATIC[p]) : path.join(ROOT, 'public', p.slice(1));
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res); // lecture impossible : réponse coupée
  }

  if (process.env.CSM_SERVER === '1' && await require('./lib/serverdrive').handle(req, res, p, readBody)) return; // « Mes fichiers » du serveur
  if (!p.startsWith('/api/')) { res.writeHead(404); return res.end(); }
  const tk = String(req.headers['x-csm-token'] || '');
  // jeton de l'app (fenêtre, relais) : X-CSM-From pris tel quel. Sinon, jeton d'une session (S-06) : seulement ses
  // routes ; la session est celle du jeton (req.csmSession, X-CSM-From réécrit à son identifiant pour les modules)
  const isApp = safeEqual(tk, TOKEN);
  if (!isApp) {
    const kind = sessionRoute(req.method, p);
    const own = kind ? sessionOfToken(tk) : null;
    if (!own) return json(res, 401, { error: 'token' });
    if (kind === 'own' && collabOf(own)) return json(res, 403, { error: 'indisponible dans une session partagée avec un contact' });
    req.csmSession = own;
    req.headers['x-csm-from'] = own.id;
  }
  // mot de passe maître (lib/master.js) : fenêtre de cette machine non déverrouillée
  if (isApp && ctx.masterBlocked?.(req, p)) {
    await new Promise(r => { req.on('end', r); req.on('error', r); req.resume(); });
    return json(res, 423, { error: 'csm-master' });
  }
  // effacement en cours (lib/wipe.js) : plus rien ne se crée ni ne se change
  if (ctx.isWiping?.() && req.method !== 'GET' && !['/api/shutdown', '/api/wipe/continue'].includes(p)) return json(res, 409, { error: 'effacement en cours' });
  // pilotage à distance (lib/remote/host.js) : ce qui reste réservé à la machine elle-même
  if (req.headers['x-csm-remote'] || req.headers['x-csm-remote-kind'] || req.headers['x-csm-remote-key']) {
    if (!safeEqual(String(req.headers['x-csm-remote-key'] || ''), REMOTE_KEY)) return json(res, 403, { error: 'requête à distance non signée par le relais' });
    const why = remoteForbidden(req.method, p, String(req.headers['x-csm-remote-kind'] || ''));
    if (why) return json(res, why === 'folder' ? 409 : 403, { error: why === 'folder' ? 'choix du dossier impossible à distance : saisis son chemin' : 'réservé à la machine elle-même (pas à distance)' });
  }

  // Session verrouillée : routes refusées sans ticket de déverrouillage de cette fenêtre (lib/lock.js).
  const lockOf = (() => {
    const sm = p.match(/^\/api\/sessions\/(\w+)(\/[\w-]+(?:\/[\w-]+)*)?$/);
    if (sm) { const ls = sessions.get(sm[1]); if (ls?.lock && !['/lock', '/unlock-remove'].includes(sm[2] || '')) return ls; }
    const hx = p.match(/^\/api\/history\/([\w-]+)\//);
    if (hx) return ctx.lockedByConversation?.(hx[1]);
    return null;
  })();
  if (lockOf && !ctx.canAccess?.(lockOf, req)) {
    // lire le corps jusqu'au bout avant de répondre : sinon la connexion (keep-alive) est coupée
    await new Promise(r => { req.on('end', r); req.on('error', r); req.resume(); });
    return json(res, 423, { error: 'session verrouillée' });
  }

  try {
    if (p === '/api/version' && req.method === 'GET') return json(res, 200, { version: VERSION, pid: process.pid, runtime: process.versions.electron ? 'electron' : 'node' });
    if (p === '/api/upload' && req.method === 'POST') {
      const file = await saveUpload(req, String(req.headers['x-filename'] || ''));
      return json(res, 200, { path: file });
    }
    if ((p === '/api/hook' || p === '/api/hook/raw') && req.method === 'POST') {
      // /api/hook/raw : hook appelé directement par curl (sans lancer Node, bien plus rapide sous Windows) ; l'entrée est
      // celle de Claude Code, la réponse le texte qu'il attend sur la sortie du hook (même mise en forme que hook.js)
      const rawHook = p === '/api/hook/raw';
      const q = rawHook ? new URL(req.url, 'http://x').searchParams /* NOSONAR base factice pour lire la requête, aucun appel réseau */ : null;
      // jeton d'une session : seulement ses propres hooks (réponse JSON, même pour la route directe)
      if (rawHook && req.csmSession && q.get('id') !== req.csmSession.id) return jsonReply(res, 403, { error: 'session' });
      const { csm, event, data } = rawHook ? { csm: q.get('id'), event: q.get('e'), data: hookdata.shape(q.get('e'), await readBody(req)) } : await readBody(req);
      if (req.csmSession && csm !== req.csmSession.id) return jsonReply(res, 403, { error: 'session' });
      // eslint-disable-next-line no-shadow
      const json = rawHook ? (r, code, v) => { r.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); r.end(hookdata.output(event, v)); } : jsonReply;
      let hookOut = {};
      const s = sessions.get(csm);
      if (!s) return json(res, 404, {});
      if (data && data.session_id && s.claudeSessionId !== data.session_id) { s.claudeSessionId = data.session_id; persist(); }
      // garde-fou d'une session partagée (3.96) : décision pour l'outil demandé, sans toucher à l'état de la session
      if (event === 'guard') { const g = ctx.collabGuard?.(s, data?.tool_name, data?.tool_input); return json(res, 200, g?.decision ? g : { none: true }); }
      // tour ouvert par le message d'un contact (lib/salons.js) : les garde-fous « demander » s'appliquent jusqu'à sa fin
      if (event === 'working' && typeof data?.prompt === 'string') s.collabTurn = data.prompt.startsWith(FROM_CONTACT);
      // demande envoyée : copie des fichiers du dépôt avant que Claude commence (« Revenir avant cette demande »,
      // lib/checkpoints.js) ; Claude Code attend la réponse du hook, la copie est donc faite avant ses modifications
      if (event === 'working' && typeof data?.prompt === 'string' && s.pty) await ctx.checkpointTake?.(s, data.prompt);
      const contactTurn = s.collabTurn;
      if (event === 'idle' || event === 'end') s.collabTurn = false;
      if (event === 'idle' && contactTurn && ctx.settingsStale(s)) s.applyOnIdle = true; // partage retiré pendant ce tour : relancée avec ses réglages habituels
      // hooks d'un claude déjà arrêté (arrivés après sa fin) : l'état de la session n'en dépend plus
      if (!s.pty && (event === 'working' || event === 'idle' || event === 'attention')) return json(res, 200, {});
      if (event === 'start') {
        // compactage (automatique en plein tour) ou /clear : même processus, la session ne repasse pas « prête »
        // si elle travaille ; les modules ignorent ces sources (file d'attente, premier prompt, plafond de quota)
        const src = data && data.source;
        if (!((src === 'compact' || src === 'clear') && (s.status === 'working' || s.status === 'attention'))) setStatus(s, 'idle');
        emit('start', s, data || {});
        // mémoire native (lib/memory.js) : contexte des sessions précédentes du dossier, affiché à Claude par hook.js.
        // Pas après un compactage : le résumé l'inclut déjà, le réinjecter remplirait le contexte pour rien.
        // + contexte CSM (lib/csmcontext.js) : à chaque démarrage, compactage compris (le résumé ne le garde pas toujours)
        // Session partagée avec un contact (S-06) : jamais la mémoire, ni dans le contexte ni à l'écran
        const noMemory = (data && data.source === 'compact') || collabOf(s);
        const context = fitContext(ctx.csmContext?.(s) || '', noMemory ? '' : ctx.memoryContext?.(s, data && data.session_id) || '');
        // résumé visible dans le terminal (mémoire IA), aux mêmes moments : pas après un compactage
        const display = noMemory ? '' : ctx.memoryDisplay?.(s, data && data.session_id) || '';
        broadcast({ t: 'session', s: publicView(s) });
        return json(res, 200, { ...(context ? { context } : {}), ...(display ? { display: require('./lib/memory').colorDisplay(display) } : {}) }); // en couleurs dans le terminal
      }
      else if (event === 'end') emit('end', s);
      else if (event === 'quota') { emit('quota', s, data || {}); return json(res, 200, {}); } // barre d'état : quotas (lib/queue.js)
      else if (event === 'working') {
        setStatus(s, 'working', data && data.tool_name ? data.tool_name : ''); emit('working', s, data || {});
        // une autre session ouverte vient d'écrire ce fichier : Claude Code demande avant d'écrire (lib/conflicts.js)
        const clash = data?.tool_input?.file_path ? ctx.fileWrite?.(s, data.tool_input.file_path) : null;
        if (clash) hookOut = clash;
      }
      // « Claude is waiting for your input » : simple rappel de Claude Code après ~1 min d'inactivité (idle_prompt),
      // pas une question. La session reste prête ; seules les vraies demandes (autorisation…) la font attendre.
      else if (event === 'attention' && (data?.notification_type === 'idle_prompt' || /waiting for your input/i.test(data?.message || ''))) {
        if (s.status === 'attention' || s.status === 'working') setStatus(s, 'idle', 'terminé');
      }
      else if (event === 'attention') setStatus(s, 'attention', (data && data.message) || 'attend une réponse');
      else if (event === 'idle') {
        // analyse Sonar du code écrit pendant le tour (lib/sonar.js) : problèmes trouvés, Claude continue et les corrige
        const verdict = ctx.sonarStop ? await ctx.sonarStop(s, data || {}).catch(() => null) : null;
        if (verdict?.block) { s.collabTurn = contactTurn; broadcast({ t: 'session', s: publicView(s) }); return json(res, 200, { block: true, reason: verdict.reason }); }
        setStatus(s, 'idle', 'terminé');
        if (verdict?.attention) setStatus(s, 'attention', verdict.attention);
        if (verdict?.message) hookOut = { message: verdict.message }; // bilan Sonar affiché dans le terminal
        emit('idle', s);
        // Nom donné avant que le transcript existe (ou nouvel id après /clear) : on l'écrit maintenant.
        if (s.named && s.claudeSessionId && s.titleFor !== s.claudeSessionId && writeCustomTitle(s.claudeSessionId, s.name)) {
          s.titleFor = s.claudeSessionId; persist();
        }
      }
      broadcast({ t: 'session', s: publicView(s) });
      return json(res, 200, hookOut);
    }
    if (p === '/api/sessions' && req.method === 'GET') return json(res, 200, [...sessions.values()].map(publicView));
    if (p === '/api/sessions' && req.method === 'POST') {
      const b = await readBody(req);
      const lk = lockedResume(b);
      if (lk && !ctx.canAccess(lk, req)) return json(res, 423, { error: 'conversation d\u2019une session verrouillée' });
      // dépôt Azure DevOps : PAT de son organisation vérifié avant le lancement (4 s au plus, lib/vault)
      if (b && typeof b.cwd === 'string') await ctx.vaultPrepare?.(b.cwd);
      return json(res, 200, publicView(createSession(b)));
    }
    const hm = p.match(/^\/api\/history\/([\w-]+)\/rename$/);
    if (hm && req.method === 'POST') {
      const title = String((await readBody(req)).name || '').trim().slice(0, 80);
      if (!title) return json(res, 400, { error: 'nom vide' });
      const managed = [...sessions.values()].find(s => s.claudeSessionId === hm[1]);
      if (managed) renameSession(managed, title);
      else if (!writeCustomTitle(hm[1], title)) return json(res, 404, { error: 'conversation introuvable' });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/history' && req.method === 'GET') {
      const managed = new Set([...sessions.values()].map(s => s.claudeSessionId).filter(Boolean));
      return json(res, 200, history().slice(0, 400).map(h => {
        const lk = ctx.lockedByConversation?.(h.id);
        return lk ? { ...h, managed: true, locked: true, title: `🔒 ${lk.name}`, lastPrompt: '' } : { ...h, managed: managed.has(h.id) };
      }));
    }
    if (p === '/api/external' && req.method === 'GET') return json(res, 200, externalSessions());
    if (p === '/api/import' && req.method === 'POST') {
      const { items, mode } = await readBody(req);
      const done = [], errors = [];
      for (const it of items || []) {
        try { done.push(publicView(await importExternal(Number(it.pid), String(it.sessionId), mode))); }
        catch (e) { errors.push(`${it.title || it.sessionId}: ${e.message}`); }
      }
      return json(res, 200, { done, errors });
    }
    if (p === '/api/pick-folder' && req.method === 'POST') {
      const { initial } = await readBody(req);
      const picked = await pickFolder(initial);
      return json(res, 200, { path: picked });
    }
    if (p === '/api/order' && req.method === 'POST') {
      const { ids } = await readBody(req);
      (ids || []).forEach((id, i) => { const s = sessions.get(id); if (s) s.order = i + 1; });
      persist(); broadcastAll();
      return json(res, 200, {});
    }
    const m = p.match(/^\/api\/sessions\/(\w+)(?:\/(\w+))?$/);
    const s = m && sessions.get(m[1]);
    if (m && !s) return json(res, 404, { error: 'session inconnue' });
    // Fermer : retirée de la liste, ici et sur les autres machines par la synchro (la conversation reste dans
    // l'Historique ; une machine où elle tourne encore la garde). Synchronisée (?here=1, le bouton Fermer), elle
    // est d'abord mise en pause : mémoire et conversation enregistrées et envoyées avant le retrait (3.75 : avant,
    // elle restait « en pause » sur les autres machines).
    if (s && req.method === 'DELETE' && !m[2]) {
      let saved = {};
      if (url.searchParams.get('here') === '1' && s.syncId && ctx.syncEnabled?.()) saved = await pauseAndSave(s);
      killSession(s); sessions.delete(s.id); persist();
      broadcast({ t: 'removed', id: s.id }); emit('removed', s);
      return json(res, 200, { kept: !!saved.synced, ...saved });
    }
    if (s && m[2] === 'rename' && req.method === 'POST') {
      const { name } = await readBody(req);
      renameSession(s, name);
      return json(res, 200, publicView(s));
    }
    if (s && m[2] === 'kill' && req.method === 'POST') { s.wantRun = false; persist(); killSession(s); return json(res, 200, {}); }
    // Pause : la session s'arrête mais reste dans la liste, ici et sur les autres machines (synchro) ;
    // « Reprendre » continue la même conversation, ici ou ailleurs.
    // Avant de répondre : la session est arrêtée, sa mémoire à jour et tout est synchronisé (conversation comprise),
    // pour la reprendre aussitôt sur une autre machine.
    if (s && m[2] === 'pause' && req.method === 'POST') {
      const saved = await pauseAndSave(s);
      return json(res, 200, { ...publicView(s), ...saved });
    }
    if (s && m[2] === 'restart' && req.method === 'POST') {
      if (s.onServer) return json(res, 409, { error: 'cette session continue sur le serveur : « Reprendre ici » la ramène' }); // jamais deux Claude sur la même
      if (s.awayOn && !s.pty) return json(res, 409, { error: `cette session continue sur le serveur : reprends-la depuis « ${s.awayOn} »` });
      await restartSession(s);
      return json(res, 200, publicView(s));
    }
    if (s && m[2] === 'seen' && req.method === 'POST') {
      // « attention » reste tant que Claude attend (permission, question) : seul le hook suivant le lève.
      if (s.status === 'idle' && s.message === 'terminé') setStatus(s, 'idle', '');
      return json(res, 200, {});
    }
    for (const r of ROUTES) {
      if (r.method !== req.method) continue;
      const mm = p.match(r.re);
      if (mm) return await r.fn({ req, res, m: mm, url });
    }
    return json(res, 404, { error: 'route' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
});

// ---------------------------------------------------------------- WebSocket
const wss = new WebSocketServer({ noServer: true });
const clients = new Set();

// fenêtre qui ne lit plus (onglet gelé, machine en veille) : plus rien ne lui est envoyé au-delà de ~8 Mo en
// attente, sinon la mémoire du serveur grossit sans fin
const WS_BACKLOG = 8 * 1024 * 1024;
const wsReady = c => c.readyState === 1 && c.bufferedAmount < WS_BACKLOG;
// pilotes (lib/remote/host.js) : le code de synchro n'est jamais envoyé (réglages diffusés)
const hideCode = msg => (msg && msg.t === 'settings' && msg.settings?.syncCode ? { ...msg, settings: { ...msg.settings, syncCode: '••••' } } : msg);
function broadcast(msg) {
  const data = JSON.stringify(msg);
  let masked = null;
  for (const c of clients) if (wsReady(c)) c.send(c.csmRemote ? (masked = masked || JSON.stringify(hideCode(msg))) : data);
}
// diffusion aux fenêtres de cette machine seulement (pas aux pilotes distants) : mode party (lib/party.js)
function broadcastLocal(msg) {
  const data = JSON.stringify(msg);
  for (const c of clients) if (wsReady(c) && !c.csmRemote) c.send(data);
}
function broadcastAll() { broadcast({ t: 'sessions', list: [...sessions.values()].map(publicView) }); }

if (process.env.CSM_SERVER === '1') server.requestTimeout = 30 * 60e3; // projet reçu d'un ordinateur (lib/serverwork.js) : 5 min par défaut
server.on('upgrade', (req, sock, head) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (!hostOk(req) || url.pathname !== '/ws' || !safeEqual(String(url.searchParams.get('token') || ''), TOKEN)) { sock.destroy(); return; }
  wss.handleUpgrade(req, sock, head, ws => {
    if (ctx.masterWsBlocked?.(req, url)) { ws.close(4001, 'csm-master'); return; } // mot de passe maître (lib/master.js)
    clients.add(ws);
    ws.csmRemote = url.searchParams.get('remote') ? decodeURIComponent(url.searchParams.get('remote')).slice(0, 80) : ''; // pilote (lib/remote/host.js)
    // fenêtre « à la demande » (lazy=1, public/app.js) : ne reçoit le texte que des terminaux qu'elle demande (message
    // « sub ») et un signal d'activité pour les autres. Sans ce paramètre (client natif, pilote, anciennes
    // versions) : tout, comme avant.
    ws.lazy = url.searchParams.get('lazy') === '1'; ws.sub = new Set(); ws.actAt = new Map();
    ws.send(JSON.stringify({ t: 'sessions', list: [...sessions.values()].map(publicView) }));
    if (ctx.isWiping?.()) ws.send(JSON.stringify(ctx.wipeState?.() || { t: 'wipe', phase: 'start' }));
    if (!ws.lazy) for (const s of sessions.values()) if (s.buf && !s.lock) ws.send(JSON.stringify({ t: 'replay', id: s.id, d: s.buf }));
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return; // « null », « 5 »… : ignorés
      if (m.t === 'sub' && Array.isArray(m.ids)) {
        // terminaux demandés par la fenêtre : relecture de ceux qui s'ajoutent, puis leur sortie en direct
        // from[id] : position jusqu'où la fenêtre a déjà ce terminal (copie gardée) → seulement la suite (delta) ;
        // position plus ancienne que la sortie gardée ici → tout, signalé (gap) ; sinon tout.
        const next = new Set(m.ids.filter(id => typeof id === 'string').slice(0, 64));
        for (const id of next) {
          const s = sessions.get(id);
          if (ws.sub.has(id) || !s || (s.lock && !ctx.wsCan?.(s, ws))) continue;
          const from = Number(m.from?.[id]), start = s.bufCut || 0, end = bufEnd(s);
          if (m.from?.[id] != null && from >= start && from <= end) ws.send(JSON.stringify({ t: 'replay', id, d: s.buf.slice(from - start), p: end, delta: true }));
          else if (m.from?.[id] != null && from < start) ws.send(JSON.stringify({ t: 'replay', id, d: s.buf, p: end, gap: true }));
          else if (s.buf) ws.send(JSON.stringify({ t: 'replay', id, d: s.buf, p: end }));
        }
        ws.sub = next;
        return;
      }
      if (ctx.onWsMessage?.(ws, m)) return;
      const s = sessions.get(m.id);
      if (!s) return;
      if (s.lock && !ctx.wsCan?.(s, ws)) return; // verrouillée : ni saisie ni redimensionnement
      if (m.t === 'input' && s.pty && typeof m.d === 'string') {
        ptyInput(s, m.d);
        // qui a tapé en dernier (pilotage à distance : « ici » ou le nom du pilote), signalé aux fenêtres s'il change
        const by = ws.csmRemote || '';
        if ((s.typedBy || '') !== by && (by || s.typedBy)) { s.typedBy = by; broadcast({ t: 'session', s: publicView(s) }); }
        if (m.d.includes('\r')) s.fromQueue = false; // demande tapée par l'utilisateur (tableau d'usage)
        if ((m.d === '\x03' || m.d === '\x1b') && (s.status === 'working' || s.status === 'attention')) watchInterrupt(s);
      }
      else if (m.t === 'resize' && m.cols > 10 && m.rows > 3) {
        s.cols = m.cols; s.rows = m.rows;
        if (s.pty) try { s.pty.resize(m.cols, m.rows); } catch { }
      }
    });
    ws.on('close', () => { clients.delete(ws); ctx.onWsClose?.(ws); });
  });
});

// ---------------------------------------------------------------- modules
const listeners = {};
function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); }
function emit(ev, ...a) { for (const fn of listeners[ev] || []) { try { fn(...a); } catch (e) { console.error('module', ev, e); } } }
// Pause (et Fermer d'une session synchronisée) : arrêt, puis mémoire et synchro complète avant de rendre la main
async function pauseAndSave(s) {
  s.wantRun = false; s.paused = true; persist();
  if (s.pty) {
    killSession(s);
    for (let i = 0; i < 50 && s.pty; i++) await new Promise(r => setTimeout(r, 100)); // fin du processus (≤ 5 s)
  } else { setStatus(s, 'exited', 'en pause'); broadcast({ t: 'session', s: publicView(s) }); }
  const memory = s.claudeSessionId && ctx.memory?.on() ? ctx.memory.captureNow(s.claudeSessionId) : null;
  const synced = ctx.syncNow ? await ctx.syncNow() : null;
  return { memory, synced };
}
// Une relance à la fois par session : un second appel pendant la première (double clic, reprise automatique,
// apply-settings) attend celle en cours au lieu de lancer un second claude.
const restarting = new Map();
const PREPARE_MAX_MS = Number(process.env.CSM_PREPARE_MAX_MS) || 20000;
function restartSession(s) {
  if (restarting.has(s.id)) return restarting.get(s.id);
  const run = (async () => {
    // conversation modifiée sur une autre machine (lib/sync) ; un échec n'empêche pas la relance
    // conversation récupérée de l'autre machine : au plus PREPARE_MAX_MS (réseau lent, synchro en cours sur la
    // même session…), puis relance avec celle d'ici ; visible pendant ce temps (sinon on recliquait « Reprendre »)
    if (!s.pty && ctx.prepareResume) {
      setStatus(s, 'starting', 'récupération de la conversation…');
      try { await Promise.race([ctx.prepareResume(s), new Promise(r => { const t = setTimeout(r, PREPARE_MAX_MS); t.unref?.(); })]); }
      catch (e) { console.error('relance : préparation', e); }
    }
    delete s.applyOnIdle; delete s.argsChanged;
    killSession(s);
    s.buf += '\x1b[2J\x1b[H';
    broadcast({ t: 'clear', id: s.id });
    s.hasHistory = false; // écran remis à zéro : Claude Code réaffiche la conversation, sauf avant une compaction
    await showCompacted(s);
    if (sessions.has(s.id)) spawnSession(s, { resume: s.claudeSessionId || undefined }); // pas si supprimée entre-temps
  })().finally(() => restarting.delete(s.id));
  restarting.set(s.id, run);
  return run;
}
// Discussion d'avant la dernière compaction, affichée avant la reprise (Claude Code ne montre que la suite)
async function showCompacted(s) {
  if (s.hasHistory || s.lock || !s.claudeSessionId) return;
  s.hasHistory = true;
  try { const t = await beforeLastCompaction(transcriptPath(s.claudeSessionId)); if (t) appendOut(s, t); } catch { }
}
// Recherche dans la sortie des sessions dont la fenêtre n'a pas de terminal (public/palette.js : celles qui en ont
// un y cherchent elles-mêmes) ; jamais dans une session verrouillée
route('GET', /^\/api\/search$/, async ({ res, url }) => {
  const q = (url.searchParams.get('q') || '').toLowerCase(), skip = new Set((url.searchParams.get('skip') || '').split(','));
  const out = [];
  if (q.length >= 2) for (const s of sessions.values()) {
    if (skip.has(s.id) || s.lock || !s.buf) continue;
    for (const raw of stripAnsi(s.buf).split(/\r?\n/)) {
      const line = trimEndChars(raw, '\r').split('\r').pop(), i = line.toLowerCase().indexOf(q);
      if (i >= 0) { out.push({ id: s.id, line, i }); if (out.length >= 300) return json(res, 200, out); }
    }
  }
  json(res, 200, out);
});
// Recherche dans le texte de toutes les conversations (lib/convsearch.js), sessions des autres machines comprises ;
// jamais dans celle d'une session verrouillée. Extraits préparés en arrière-plan 2 min après le lancement.
const convSearch = createConvSearch({ projectsDir: PROJECTS, dataDir: DATA });
setTimeout(() => convSearch.update().catch(() => { }), 120000).unref();
route('GET', /^\/api\/search-conv$/, async ({ res, url }) => {
  const { results, truncated } = await convSearch.search(url.searchParams.get('q') || '');
  const locked = new Set([...sessions.values()].filter(s => s.lock && s.claudeSessionId).map(s => s.claudeSessionId));
  const out = results.filter(r => !locked.has(r.conv)).map(r => {
    const s = [...sessions.values()].find(x => x.claudeSessionId === r.conv);
    return { ...r, session: s && !s.lock ? s.id : null };
  });
  json(res, 200, { results: out, truncated });
});
// Réglages de lancement changés (langue des réponses, mémoire, compactage…) : Claude Code ne les lit qu'au
// démarrage. Sessions ouvertes avec d'anciens réglages : relancées dans leur conversation, tout de suite si elles
// sont au repos, sinon dès qu'elles ont fini leur tour.
const staleSessions = () => [...sessions.values()].filter(s => s.pty && s.settingsFile && !s.lock && s.settingsFile !== settingsFor(s));
route('GET', /^\/api\/apply-settings$/, async ({ res }) => {
  const list = staleSessions();
  json(res, 200, { count: list.length, busy: list.filter(s => s.status === 'working' || s.status === 'attention').length });
});
route('POST', /^\/api\/apply-settings$/, async ({ res }) => {
  let now = 0, later = 0;
  for (const s of staleSessions()) {
    if (s.status === 'working' || s.status === 'attention') { s.applyOnIdle = true; later++; }
    else { await restartSession(s); now++; }
  }
  json(res, 200, { now, later });
});
// Modèle changé en cours de session (/model dans Claude Code) : repris dans les arguments de la session, pour qu'une
// relance, une reprise et les autres machines (synchro) utilisent le même. Un alias (« opus ») et l'identifiant
// complet du même modèle (« claude-opus-5-5 », « …[1m] ») ne changent rien ; une autre version (5.5 → 5.6), si.
// retire un suffixe « [1m] » : équivalent de .replace(/\[.*\]$/, '') sans retour arrière quadratique
function dropBracketSuffix(t) {
  if (!t.endsWith(']')) return t;
  let from = 0;
  for (let k = t.length - 1; k >= 0; k--) if ('\n\r\u2028\u2029'.includes(t[k])) { from = k + 1; break; }
  const i = t.indexOf('[', from);
  return i >= 0 && i < t.length - 1 ? t.slice(0, i) : t;
}
const modelFamily = m => (String(m || '').toLowerCase().match(/opus|sonnet|haiku|fable/) || [dropBracketSuffix(String(m || '').toLowerCase())])[0];
// modèle d'une session, dans ses arguments ; '' : retiré (modèle par défaut de Claude Code)
function setModel(s, model) {
  const parts = splitArgs(s.args || ''), i = parts.indexOf('--model');
  if (i >= 0) parts.splice(i, 2);
  if (model) parts.splice(Math.max(i, 0), 0, '--model', model);
  s.args = parts.map(x => (/\s/.test(x) ? `"${x}"` : x)).join(' ');
}
function followModel(s) {
  if (!s.claudeSessionId || s.lock) return;
  const used = (conversationModelArgs(s.claudeSessionId).match(/^--model (\S+)$/) || [])[1];
  if (!used || used === ctx.getSettings?.().defaultModel) return; // rien lu dans la conversation (modèle par défaut)
  const parts = splitArgs(s.args || ''), i = parts.indexOf('--model');
  const cur = i >= 0 ? parts[i + 1] : '';
  const pinned = /\d/.test(cur); // identifiant complet : une version précise ; un alias suit toujours la dernière
  if (cur && modelFamily(cur) === modelFamily(used) && (!pinned || dropBracketSuffix(cur.toLowerCase()) === used.toLowerCase())) return;
  const same = pinned && modelFamily(cur) === modelFamily(used);
  setModel(s, used + (same ? cur.slice(dropBracketSuffix(cur).length) : '')); // « [1m] » gardé
  persist(); broadcast({ t: 'session', s: publicView(s) });
}
on('idle', s => { try { followModel(s); } catch { } try { followName(s); } catch { } });
on('start', s => { if (s.renameOnIdle) setTimeout(() => liveRename(s), 1500); }); // renommée pendant le démarrage
// /rename tapé dans une session ouverte ne finit pas de tour : conversation relue quand son fichier change (5 s)
const nameSeen = new Map();
setInterval(() => {
  for (const s of sessions.values()) {
    if (!s.pty || !s.claudeSessionId || s.renameOnIdle) continue;
    let m = 0; try { m = fs.statSync(transcriptPath(s.claudeSessionId) || '').mtimeMs; } catch { continue; }
    if (nameSeen.get(s.id) === m) continue;
    nameSeen.set(s.id, m);
    try { followName(s); } catch { }
  }
}, Number(process.env.CSM_NAME_POLL) || 5000).unref?.();
// Session supprimée : ses entrées dans les tables du serveur sont retirées. Les sessions retirées par un autre
// chemin (synchro) sont repérées en comparant la liste toutes les minutes.
on('removed', s => { nameSeen.delete(s.id); restarting.delete(s.id); if (s.claudeSessionId) transcriptCache.delete(s.claudeSessionId); });
{
  let known = new Map();
  setInterval(() => {
    for (const [id, x] of known) if (!sessions.has(id)) emit('removed', x);
    known = new Map([...sessions.values()].map(s => [s.id, { id: s.id, claudeSessionId: s.claudeSessionId }]));
  }, Number(process.env.CSM_REMOVED_SWEEP) || 60e3).unref?.();
}
// relance différée de 800 ms : un message arrivé entre-temps a déjà relancé un tour, que la relance couperait (message
// perdu) ; la session est alors relancée à la fin de ce tour-là
const pendingRelaunch = s => (s.applyOnIdle && s.settingsFile !== settingsFor(s)) || s.argsChanged;
on('idle', s => {
  if (!pendingRelaunch(s)) { delete s.applyOnIdle; return; }
  const idleAt = Date.now();
  setTimeout(() => {
    if (!s.pty || !pendingRelaunch(s)) return;
    // un tour vient de commencer, ou un message a été tapé ou envoyé depuis (Claude ne l'a pas encore signalé) : repris au prochain « idle »
    if (s.status === 'working' || s.status === 'attention' || s.status === 'starting' || Math.max(s.inputAt || 0, s.promptAt || 0) >= idleAt) return; // promptAt : file d'attente, envoi groupé (lib/queue.js)
    restartSession(s).catch(() => { });
  }, 800);
});

const ctx = {
  convs: convSearch, // Savoir (lib/hub)
  sessionsLost,
  ptyInput, sessionOut: appendOut, route, on, emit, json, readBody, sessions, publicView, persist, persistHooks, broadcast, broadcastLocal, createSession, killSession, spawnSession,
  renameSession, history, transcriptPath, setStatus, pauseAndSave, restartSession, liveRename, lockedResume, splitArgs, DATA, ROOT, PORT, VERSION, IS_WIN, IS_MAC, TOKEN_FILE, CLAUDE_INSTALL, TOKEN, REMOTE_KEY,
};
// réglages de lancement changés sans passer par l'interface (RTK installé) : chaque session ouverte est relancée
// dans sa conversation à la fin de son prochain tour
ctx.appendNote = (s, text) => appendOut(s, `\r\n\x1b[90m${text}\x1b[0m\r\n`);
ctx.applySettingsOnIdle = () => { for (const s of staleSessions()) s.applyOnIdle = true; };
// modèle, mode ou effort changé sur une autre machine (lib/sync.js) : Claude Code ne les lit qu'au lancement. Session
// ouverte ici : relancée dans sa conversation, tout de suite au repos, sinon à la fin de son tour
ctx.setModel = setModel;
ctx.relaunchForArgs = s => {
  if (!s.pty || s.lock) return;
  if (s.status === 'working' || s.status === 'attention' || s.status === 'starting') { s.argsChanged = true; return; }
  restartSession(s).catch(e => console.error('relance (modèle changé ailleurs)', s.name, e.message));
};
// session lancée avec d'autres réglages que ceux qu'elle doit avoir maintenant (ex. garde-fous de collaboration, lib/salons.js)
ctx.settingsStale = s => !!(s.pty && s.settingsFile && s.settingsFile !== settingsFor(s));
Object.defineProperty(ctx, 'CLAUDE', { get: claudeBin, enumerable: true }); // chemin toujours à jour (installé après coup)
ctx.claudePath = () => claudeBin(); ctx.sysNode = () => stablePath(which(IS_WIN ? 'node.exe' : 'node')) || ''; // exclusions Defender (lib/windefender.js)
// effacement interrompu (lib/wipemark.js) : connu avant tout module, rien n'est synchronisé, relancé ni écrit
if (require('./lib/wipemark').read(DATA)) ctx.isWiping = () => true;
for (const mod of ['csmcontext', 'lock', 'master', 'git', 'checkpoints', 'settings', 'auth', 'extensions', 'secrets', 'usage', 'tools', 'skills', 'queue', 'quotastop', 'remote', 'memory', 'memai', 'vault', 'githost', 'sync', 'remote/host', 'remote/pilot', 'schedule', 'transfer', 'rtk', 'devtools', 'conflicts', 'projectcard', 'tests', 'preview', 'board', 'tokenopt-remove', 'sleep', 'startwatch', 'sonar', 'peers', 'salons', 'wipe', 'windefender', 'party', 'netwait', 'claudeclean', 'engineering', 'handover', 'lastuse', 'chantiers', 'hub/index', 'serverfolders', 'serverwork', 'serverlink']) {
  const t = Date.now();
  try { require(`./lib/${mod}`)(ctx); } catch (e) { console.error(`module ${mod} :`, e); }
  // démarrage lent (Windows : serveur figé 16 s) : le module coupable est nommé dans server.log
  if (Date.now() - t > 300) console.error(`démarrage lent : module ${mod} ${Date.now() - t} ms`);
}
if (process.uptime() > 3) console.error(`démarrage lent : modules chargés après ${Math.round(process.uptime() * 1000)} ms`);

server.on('error', e => { console.error('écoute impossible', e.message); process.exit(1); }); // ex. déjà lancé
server.listen(PORT, HOST, () => {
  fs.writeFileSync(path.join(DATA, 'server.pid'), String(process.pid));
  console.log(`Kalyxo Sessions -> http://${HOST}:${PORT}  (claude: ${CLAUDE})`);
  if (ctx.isWiping?.()) ctx.resumeWipe?.(); else restoreSessions();
});

// Arrêt (mise à jour, Quitter et arrêter, Redémarrer le serveur, extinction) : dernière synchro avant de sortir,
// sinon ce qui n'était pas encore parti (renommage, mise en pause, fin de conversation) attendait le prochain
// démarrage de cette machine. Au plus SHUTDOWN_SYNC_MS : hors ligne, l'arrêt ne traîne pas.
const SHUTDOWN_SYNC_MS = Number(process.env.CSM_SHUTDOWN_SYNC_MS) || 12000;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  ctx.shuttingDown = true; // synchro finale : pas de nouvel essai réseau (lib/sync.js), l'arrêt reste rapide
  if (ctx.isWiping?.()) process.exit(0); // autodestruction : ni sauvegarde ni dernière synchro
  persist(); // avant de tuer : les sessions ouvertes seront restaurées au prochain démarrage
  ctx.partyShutdown?.(); // débats du mode party en cours : mis en pause (lib/party.js)
  for (const s of sessions.values()) killSession(s);
  // fin des processus : la conversation est entièrement écrite avant l'envoi (≤ 3 s)
  for (let i = 0; i < 30 && [...sessions.values()].some(s => s.pty); i++) await new Promise(r => setTimeout(r, 100));
  for (const s of sessions.values()) s.pty = null; // ne pas relancer ni écrire pendant la synchro
  persist();
  saveAllScrollback(true); // contenu des terminaux, réaffiché au prochain démarrage
  if (ctx.syncEnabled?.()) await Promise.race([ctx.syncNow().catch(() => { }), new Promise(r => setTimeout(r, SHUTDOWN_SYNC_MS))]);
  process.exit(0);
}
// Electron sous Windows : pas de SIGTERM (process.kill y termine le processus net), il passe par cette route.
route('POST', /^\/api\/shutdown$/, async ({ res }) => { json(res, 200, {}); setImmediate(shutdown); });
// hébergé (session-server/) : bouton « Redémarrer » ; systemd relance Kalyxo aussitôt (Restart=always), les sessions reviennent
if (process.env.CSM_SERVER === '1') route('POST', /^\/api\/server\/restart$/, async ({ res }) => { json(res, 200, {}); setImmediate(shutdown); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
