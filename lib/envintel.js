'use strict';
// Environment Intelligence (lot P1a de la méthode Chantier) : ce qui est installé sur la machine — présence et
// version seulement — pour que les sessions, Chantier et les extensions lisent une seule source au lieu de
// redétecter chacun à sa façon.
//
// Sécurité (docs/chantiers/p1a-socle/conception.md, D-2, D-15) :
// - chaque sonde lance un programme trouvé dans le PATH avec des arguments CONSTANTS du catalogue, jamais un shell,
//   jamais une valeur venue de l'appelant ; environnement minimal (aucun jeton, aucun secret du coffre) ;
// - sous Windows, un .cmd / .bat n'est lancé (cmd.exe /d /s /c) que si son chemin n'a aucun caractère spécial de
//   cmd.exe (% & ^ ! ") ; sinon il est noté présent, sans version et sans être exécuté ;
// - le rapport ne contient ni chemin ni sortie brute : seulement la version extraite (32 caractères au plus).
// Coût : au plus 8 sondes en même temps, délai par outil (3 s, 10 s pour les plus lents), budget global de 15 s
// au-delà duquel les sections non finies sont rendues « incomplete » ; navigateurs repérés par leur emplacement,
// jamais lancés.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { killTree, pickEnv } = require('./proc');
const { availableMem } = require('./sysmem');

// environnement des sondes : seulement ce qu'il faut pour lancer un programme et lire sa version (aucun jeton, aucune
// variable propre aux CLI d'IA) ; JAVA_HOME et ProgramFiles pour que mvn / gradle / dotnet trouvent leur installation
const PROBE_ENV = new Set(['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR',
  'LANG', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES', 'JAVA_HOME', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA', 'LOCALAPPDATA', 'APPDATA']);

const T = 3000, SLOW = 10000;
// nom de commande cherché par hasCommand : jamais de chemin, ni de nom caché ou relatif (« . », « .. »)
const CMD_NAME = /^[\w+-][\w.+-]{0,39}$/;
const SECTIONS = Object.freeze(['runtimes', 'packages', 'build', 'quality', 'mutation', 'browsers', 'databases', 'containers']);
// noms acceptés par le filtre sections de la route et de l'outil MCP
const SECTION_NAMES = Object.freeze(['system', ...SECTIONS, 'project']);
const tool = (id, section, bins, versionArgs = ['--version'], timeoutMs = T) =>
  Object.freeze({ id, section, bins: Object.freeze(bins), versionArgs: Object.freeze(versionArgs), timeoutMs });
// catalogue déclaratif (Sonar exclu : détecté par lib/sonar.js jusqu'à sa migration, D-21)
const CATALOG = Object.freeze([
  tool('node', 'runtimes', ['node']),
  tool('python', 'runtimes', ['python3', 'python']),
  tool('dotnet', 'runtimes', ['dotnet'], ['--version'], SLOW),
  tool('java', 'runtimes', ['java'], ['-version'], SLOW),
  tool('go', 'runtimes', ['go'], ['version']),
  tool('rust', 'runtimes', ['rustc']),
  tool('ruby', 'runtimes', ['ruby']),
  tool('php', 'runtimes', ['php'], ['-v']),
  tool('npm', 'packages', ['npm']),
  tool('pnpm', 'packages', ['pnpm']),
  tool('yarn', 'packages', ['yarn']),
  tool('bun', 'packages', ['bun']),
  tool('pip', 'packages', ['pip3', 'pip']),
  tool('uv', 'packages', ['uv']),
  tool('poetry', 'packages', ['poetry']),
  tool('maven', 'packages', ['mvn'], ['-v'], SLOW),
  tool('gradle', 'packages', ['gradle'], ['--version'], SLOW),
  tool('cargo', 'packages', ['cargo']),
  tool('nuget', 'packages', ['nuget'], ['help']),
  tool('git', 'build', ['git']),
  tool('make', 'build', ['make']),
  tool('just', 'build', ['just']),
  tool('eslint', 'quality', ['eslint']),
  tool('oxlint', 'quality', ['oxlint']),
  tool('ruff', 'quality', ['ruff']),
  tool('shellcheck', 'quality', ['shellcheck']),
  tool('actionlint', 'quality', ['actionlint']),
  tool('mutmut', 'mutation', ['mutmut']),
  tool('sqlite', 'databases', ['sqlite3']),
  tool('postgres', 'databases', ['psql']),
  tool('sqlserver', 'databases', ['sqlcmd'], ['-?']),
  tool('mysql', 'databases', ['mysql']),
  tool('mongodb', 'databases', ['mongod']),
  tool('redis', 'databases', ['redis-server']),
  tool('docker', 'containers', ['docker']), // signalé seulement : jamais requis ni choisi par défaut
]);
for (const t of CATALOG) for (const a of t.versionArgs) if (!/^[\w.?-]+$/.test(a)) throw new Error(`envintel : argument non constant (${t.id})`);

// navigateurs : emplacements standard, jamais lancés (H-6) ; Safari et safaridriver seulement sous macOS (D-23)
const BROWSERS = Object.freeze({
  chrome: { mac: 'Google Chrome.app', win: [String.raw`Google\Chrome\Application\chrome.exe`], linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'] },
  edge: { mac: 'Microsoft Edge.app', win: [String.raw`Microsoft\Edge\Application\msedge.exe`], linux: ['microsoft-edge', 'microsoft-edge-stable'] },
  firefox: { mac: 'Firefox.app', win: [String.raw`Mozilla Firefox\firefox.exe`], linux: ['firefox'] },
});
// souches de /usr/bin qui ouvrent l'installeur des outils de ligne de commande Xcode quand ils manquent
const XCODE_STUBS = new Set(['git', 'make', 'python3', 'pip3']);
// souches /usr/bin/java et javac de macOS : sans JDK, elles proposent d'en installer un (fenêtre système)
const JAVA_STUBS = new Set(['java', 'javac']);
const JDK_DIR = '/Library/Java/JavaVirtualMachines';
const XCODE_DIRS = ['/Library/Developer/CommandLineTools', '/Applications/Xcode.app'];

// première version lisible (1.2, 1.2.3, v1.2.3.4) ; la sortie brute n'est jamais gardée
function parseVersion(text) {
  const m = /(?<![\d.])v?(\d+(?:\.\d+){1,3})/.exec(String(text || ''));
  return m ? m[1].slice(0, 32) : null;
}
// chemin d'un .cmd / .bat sans caractère interprété par cmd.exe (D-15)
const safeCmdPath = p => /^[\p{L}\p{N} _\\:.()-]+$/u.test(String(p));

// PATH des sondes : celui du serveur, puis les dossiers usuels qui existent, puis les outils de CSM (D-13)
function probePath({ env = process.env, platform = process.platform, home = os.homedir(), toolsDir = null, systemDirs = [] }) {
  const win = platform === 'win32', P = win ? path.win32 : path.posix, sep = win ? ';' : ':';
  const base = String((win ? env.Path ?? env.PATH : env.PATH) || '').split(sep).filter(Boolean);
  const usual = [...systemDirs, P.join(home, '.local', 'bin'), P.join(home, '.dotnet', 'tools'), P.join(home, '.cargo', 'bin')]
    .filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
  const seen = new Set(), out = [];
  for (const d of [...base, ...usual, ...(toolsDir ? [toolsDir] : [])]) {
    if (!P.isAbsolute(d)) continue; // « . » ou dossier relatif : jamais (SEC-1)
    const k = win ? P.resolve(d).toLowerCase() : P.resolve(d);
    if (!seen.has(k)) { seen.add(k); out.push(d); }
  }
  return out.join(sep);
}

// premier programme du nom donné dans les dossiers, sans le lancer → { file, kind: 'exe' | 'cmd' } ou null (D-19)
async function findBin(name, { dirs, platform = process.platform, env = process.env }) {
  const win = platform === 'win32';
  let exts = win ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map(e => e.toLowerCase()).filter(e => ['.exe', '.cmd', '.bat'].includes(e)) : [''];
  // Windows : nom déjà suffixé (« psql.exe ») cherché tel quel, jamais « psql.exe.exe » (C-14)
  const own = win ? exts.find(e => name.toLowerCase().endsWith(e)) : undefined;
  if (own) exts = [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext); // dossiers réels de cette machine (plateforme simulée dans les tests)
      try {
        const st = await fs.promises.stat(file);
        if (!st.isFile()) continue;
        if (win) return { file, kind: (own || ext) === '.exe' ? 'exe' : 'cmd' };
        await fs.promises.access(file, fs.constants.X_OK);
        return { file, kind: 'exe' };
      } catch { /* absent ou non exécutable : dossier suivant */ }
    }
  }
  return null;
}

// dossier courant des sondes : vide et neutre, jamais un projet (sa configuration — .yarnrc.yml, rust-toolchain.toml,
// go.mod, packageManager — pourrait faire télécharger ou exécuter autre chose que l'outil visé, SEC-1)
// Dans les données de CSM quand elles sont connues (dossier 0700 de l'utilisateur), sinon sous le dossier temporaire ;
// réutilisé seulement s'il est toujours un vrai dossier, à cet utilisateur, sans droits pour les autres (SEC-1 du
// chantier : /tmp partagé, dossier supprimé puis recréé par un autre compte)
let neutral = null;
function ownedDir(d) {
  try {
    const s = fs.lstatSync(d);
    if (!s.isDirectory() || s.isSymbolicLink()) return false;
    if (process.platform !== 'win32' && (s.uid !== process.getuid() || (s.mode & 0o077))) return false;
    return fs.readdirSync(d).length === 0;
  } catch { return false; }
}
function neutralDir(base) {
  if (base) {
    const d = path.join(base, 'cwd');
    try { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); } catch { /* vérifié juste après */ }
    if (ownedDir(d)) return d;
  }
  if (!neutral || !ownedDir(neutral)) neutral = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-envintel-'));
  return neutral;
}
// variables qui empêchent les outils de télécharger une autre version d'eux-mêmes pendant une sonde
const NO_DOWNLOAD = Object.freeze({ GOTOOLCHAIN: 'local', COREPACK_ENABLE_NETWORK: '0', COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', RUSTUP_AUTO_INSTALL: '0', YARN_IGNORE_PATH: '1' });

// lance un programme sans shell ; ne rejette jamais → { code, stdout, stderr, timedOut, spawnError }
function defaultRun(file, args, { timeoutMs = T, env = process.env, signal, windowsVerbatimArguments = false, cwd = neutralDir() } = {}) {
  return new Promise(resolve => {
    let done = false, timer = null, child = null;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); resolve(r); };
    const onAbort = () => { if (child) killTree(child); finish({ timedOut: true }); };
    if (signal?.aborted) return finish({ timedOut: true });
    try {
      child = execFile(file, args, { shell: false, windowsHide: true, encoding: 'utf8', maxBuffer: 256 * 1024, env, cwd,
        detached: process.platform !== 'win32', windowsVerbatimArguments },
      (err, stdout, stderr) => {
        if (err && err.code === 'ENOENT') return finish({ spawnError: 'ENOENT' });
        if (err && typeof err.code !== 'number' && !err.killed) return finish({ spawnError: String(err.code || 'error') });
        finish({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
      });
      child.stdin?.end();
    } catch (e) { return finish({ spawnError: String(e.code || 'error') }); }
    timer = setTimeout(() => { killTree(child); finish({ timedOut: true }); }, timeoutMs);
    timer.unref?.();
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

// au plus n tâches en cours
function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const { fn, ok } = queue.shift();
    void Promise.resolve().then(fn).then(ok, ok).finally(() => { active--; next(); });
  };
  return fn => new Promise(ok => { queue.push({ fn, ok }); next(); });
}

const defaultExists = async p => { try { await fs.promises.access(p); return true; } catch { return false; } };
const ABSENT = Object.freeze({ present: false, status: 'absent' });

// ---------------------------------------------------------------- projet, cache, recommandations (S-02)
const ENGINEERING_API = 1; // version du contrat docs/schemas/environment.schema.json
// noms rendus (affichage) : lettres, chiffres, espace et ponctuation simple, jamais de saut de ligne ni de contrôle
const SAFE_NAME = /^[\p{L}\p{N} _.+()[\]-]{1,100}$/u;
const DETECT_VERSION = 2; // change quand tests.detect change : invalide les commandes de test en cache
const MAX_SHOWN = 50, HASH_BUDGET = 100e6, MAX_KEYS = 500;
const MACHINE_TTL = 3600e3, REFRESH_MIN = 60e3, HASH_MAX = 20e6, PIT_MAX = 1e6, STRYKER_MB = 60, PLAYWRIGHT_MB = 10, FIREFOX_MB = 80, MAX_PENDING = 8;
// fichiers de configuration rendus (présence + empreinte, jamais le contenu, D-4)
const PROJECT_FILES = Object.freeze(['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock',
  'pyproject.toml', 'poetry.lock', 'uv.lock', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.sum']);
const PROJECT_PATTERNS = Object.freeze([/\.(sln|slnx|csproj|fsproj)$/i, /^playwright\.config\./, /^stryker\.(conf|config)\./, /^docker-compose\./, /^compose\.ya?ml$/]);
// fichiers lus par tests.detect : comptés dans l'empreinte (sinon commande de test périmée), non rendus
const DETECT_FILES = Object.freeze(['justfile', 'Makefile', 'pytest.ini', 'setup.cfg', 'tox.ini', 'gradlew', 'gradlew.bat', 'pubspec.yaml', 'tests']);
// outils du projet, repérés par présence (jamais lancés)
const PROJECT_TOOLS = Object.freeze({
  stryker: ['node_modules/@stryker-mutator/core/package.json', 'node_modules/.bin/stryker', 'node_modules/.bin/stryker.cmd'],
  playwright: ['node_modules/@playwright/test/package.json'],
  mutmut: ['.venv/bin/mutmut', 'venv/bin/mutmut', '.venv/Scripts/mutmut.exe', 'venv/Scripts/mutmut.exe'],
});
const sha1 = s => crypto.createHash('sha1').update(s).digest('hex'); // NOSONAR nom de fichier de cache, pas une protection
// lecture d'un fichier ordinaire sans suivre de lien ni bloquer sur un tube, contrôlé sur le descripteur ouvert
// (le fichier a pu être remplacé depuis le lstat, SEC-2 de S-02) ; null si refusé
async function readRegular(f, max) {
  let fh;
  try {
    fh = await fs.promises.open(f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const s = await fh.stat();
    if (!s.isFile() || s.size > max) return null;
    return await fh.readFile();
  } catch { return null; } finally { await fh?.close().catch(() => { }); }
}
const sha256File = async (f, max) => { const b = await readRegular(f, max); return b ? crypto.createHash('sha256').update(b).digest('hex').slice(0, 16) : null; };

// écriture atomique au mieux (cache) : fichier 0600, dossier 0700
function writeAtomic(file, obj) {
  const tmpf = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmpf, JSON.stringify(obj), { mode: 0o600 });
    fs.renameSync(tmpf, file);
  } catch { try { fs.rmSync(tmpf, { force: true }); } catch { /* rien à nettoyer */ } }
}
function readCache(file) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j && j.v === 1 && typeof j.at === 'number' && (j.stats === undefined || j.dv === DETECT_VERSION) ? j : null; } catch { return null; }
}

// agents en parallèle d'après la machine (D-22) : RAM totale, stable
const parallelAgents = ({ cores = 1, ramTotalGb = 0 } = {}) => Math.max(1, Math.min(Math.floor(cores / 2), 4, Math.floor(ramTotalGb / 4)));
const isOn = (m, s, id) => !!m?.[s]?.tools?.[id]?.present;
// base de test : moteurs installés en local, sans lire aucun fichier (D-14)
function testDbOf(m) {
  const local = Object.entries(m?.databases?.tools || {}).filter(([, t]) => t.present).map(([id]) => id);
  return { local, fallback: 'sqlite', note: 'choisir le même moteur que la production, à confirmer d\'après le projet ; SQLite seulement pour les tests indépendants du moteur' };
}
// outil nécessaire à une commande de test (premier mot) → identifiant du catalogue ; les autres (gradlew, flutter, dart,
// pytest) ne sont pas vérifiés ici
const TEST_TOOL = Object.freeze({ npm: ['packages', 'npm'], pnpm: ['packages', 'pnpm'], yarn: ['packages', 'yarn'], bun: ['packages', 'bun'],
  just: ['build', 'just'], make: ['build', 'make'], cargo: ['packages', 'cargo'], go: ['runtimes', 'go'], dotnet: ['runtimes', 'dotnet'],
  mvn: ['packages', 'maven'], pytest: ['runtimes', 'python'] });
// commande de test du projet, utilisable seulement si son outil est installé (installé → limitation expliquée)
function testRecommendation(m, p) {
  if (!p?.test) return { kind: 'limitation', reason: p ? 'aucune commande de test reconnue' : 'aucun projet' };
  const need = TEST_TOOL[p.test.command.split(' ')[0]];
  if (need && m?.[need[0]] && !isOn(m, need[0], need[1])) return { kind: 'limitation', reason: `outil absent : ${need[1]} (commande ${p.test.command})` };
  return { kind: 'installed', command: p.test.command, why: p.test.why };
}
// commande PIT : wrapper Gradle du projet d'abord, sinon Maven ou Gradle installés ; null si rien ne peut la lancer
function pitCommand(m, p, has) {
  if (has('pom.xml')) return isOn(m, 'packages', 'maven') ? 'mvn org.pitest:pitest-maven:mutationCoverage' : null;
  if (p?.test?.why === 'Gradle') return p.test.command.replace(/ test$/, ' pitest');
  return isOn(m, 'packages', 'gradle') ? 'gradle pitest' : null;
}
const E2E_ORDER = Object.freeze([['chrome', 'chrome'], ['edge', 'msedge'], ['firefox', null], ['webkit', null]]);
// recommandations : fonction pure, ne lance rien (D-7)
function recommendFrom(m, p, { platform = m?.system?.os } = {}) {
  const has = (f) => !!p?.files?.some(x => x.name === f);
  const js = has('package.json'), py = has('pyproject.toml');
  const out = {};
  out.test = testRecommendation(m, p);
  const pit = p?.tools?.pit?.present && pitCommand(m, p, has);
  if (p?.tools?.stryker?.present) out.mutation = { kind: 'installed', tool: 'stryker', command: 'npx stryker run' };
  else if (py && (p.tools.mutmut?.present || isOn(m, 'mutation', 'mutmut'))) out.mutation = { kind: 'installed', tool: 'mutmut', command: 'mutmut run' };
  else if (pit) out.mutation = { kind: 'installed', tool: 'pit', command: pit };
  else if (js && isOn(m, 'runtimes', 'node') && isOn(m, 'packages', 'npm')) {
    out.mutation = { kind: 'propose', tool: 'stryker', command: 'npx -p @stryker-mutator/core stryker run', downloadMb: STRYKER_MB, consent: true,
      note: 'téléchargement soumis à ton accord ; un plugin de lanceur de tests peut être nécessaire' };
  } else out.mutation = { kind: 'limitation', reason: p ? 'aucun outil de mutation installé ni proposable pour ce projet' : 'aucun projet' };
  const browser = E2E_ORDER.find(([id]) => isOn(m, 'browsers', id));
  if (p?.tools?.playwright?.present && browser?.[0] === 'firefox') {
    // le Firefox du système ne sert pas à Playwright : sa propre version se télécharge (accord)
    out.e2e = { kind: 'propose', tool: 'playwright', browser: 'firefox', channel: null, command: 'npx playwright install firefox', downloadMb: FIREFOX_MB, consent: true };
  } else if (p?.tools?.playwright?.present && browser) {
    out.e2e = { kind: 'installed', tool: 'playwright', browser: browser[0], channel: browser[1] };
  } else if (p?.tools?.playwright?.present) out.e2e = { kind: 'limitation', reason: 'aucun navigateur utilisable par Playwright' };
  else if (js && ['chrome', 'edge'].includes(browser?.[0])) {
    out.e2e = { kind: 'propose', tool: 'playwright', command: 'npm i -D @playwright/test', downloadMb: PLAYWRIGHT_MB, consent: true, browser: browser[0] };
  } else out.e2e = { kind: 'limitation', reason: p ? 'aucun lanceur E2E ni navigateur utilisable' : 'aucun projet' };
  if (platform === 'darwin' && isOn(m, 'browsers', 'safaridriver')) out.safari = 'safaridriver présent, à activer (safaridriver --enable) ; jamais choisi par défaut';
  out.testDb = testDbOf(m);
  out.parallelAgents = parallelAgents(m?.system);
  if (typeof m?.system?.ramFreeGb === 'number') out.ramFreeGb = m.system.ramFreeGb;
  out.docker = isOn(m, 'containers', 'docker') ? 'présent, jamais par défaut' : 'absent';
  return out;
}

// limitations du rapport, dans un ordre stable : une seule liste pour le lecteur
function limitationsOf(m, p, rec) {
  const out = [];
  if (!m || m.status === 'error') out.push({ area: 'machine', reason: 'détection impossible' });
  else for (const s of SECTIONS) if (m[s]?.status === 'incomplete') out.push({ area: s, reason: 'délai dépassé : section incomplète' });
  if (p?.status === 'error') out.push({ area: 'project', reason: p.error || 'analyse impossible' });
  for (const k of ['test', 'mutation', 'e2e']) if (rec?.[k]?.kind === 'limitation') out.push({ area: k, reason: rec[k].reason || 'indisponible' });
  return out;
}

// résumé lisible d'un rapport (outil MCP `environnement`) : aucun chemin, seulement ce que le rapport contient
const toolLabel = ([id, t]) => {
  const name = t.version ? id + ' ' + t.version : id;
  return t.status === 'ok' ? name : name + ' (' + t.status + ')';
};
function machineLines(r) {
  const sys = r?.machine?.system || {};
  const out = [sys.status === 'error' ? 'Machine : détection impossible.'
    : `Machine : ${sys.os} ${sys.arch}, ${sys.cores} cœurs, ${sys.ramTotalGb} Go de RAM (${sys.ramFreeGb} Go libres).`];
  for (const s of SECTIONS) {
    const sec = r?.machine?.[s];
    if (!sec) continue;
    const tools = Object.entries(sec.tools || {});
    const on = tools.filter(([, x]) => x.present).map(toolLabel).join(', ') || 'rien';
    const off = tools.filter(([, x]) => !x.present).map(([id]) => id);
    const head = sec.status === 'incomplete' ? s + ' (incomplet)' : s;
    out.push(`${head} : ${on}` + (off.length ? ' — absent : ' + off.join(', ') : ''));
  }
  return out;
}
function projectLines(p) {
  if (!p) return [];
  const test = p.test ? p.test.command + ' (' + p.test.why + ')' : 'aucune reconnue';
  const out = [`Projet : ${p.files.map(f => f.name).join(', ') || 'aucun fichier de configuration connu'}`, `Commande de test : ${test}`];
  const tools = Object.entries(p.tools || {}).filter(([, x]) => x.present).map(([id]) => id);
  if (tools.length) out.push(`Outils du projet : ${tools.join(', ')}`);
  return out;
}
function recLine(label, x) {
  if (!x) return [];
  if (x.kind === 'installed') return [`${label} : ${x.command || x.tool}` + (x.browser ? ' (navigateur ' + x.browser + ')' : '')];
  if (x.kind === 'propose') return [`${label} : à proposer avec ton accord — ${x.command} (≈ ${x.downloadMb} Mo à télécharger)`];
  return [`${label} : limitation — ${x.reason}`];
}
function recommendationLines(rec = {}) {
  const out = [...recLine('Tests', rec.test), ...recLine('Mutation', rec.mutation), ...recLine('E2E', rec.e2e)];
  if (rec.safari) out.push(`Safari : ${rec.safari}`);
  if (rec.testDb) {
    const local = rec.testDb.local.length ? 'installées : ' + rec.testDb.local.join(', ') : 'aucune base locale';
    out.push(`Base de test : ${local} ; repli ${rec.testDb.fallback} (${rec.testDb.note})`);
  }
  if (rec.parallelAgents) out.push(`Agents en parallèle : ${rec.parallelAgents}`);
  if (rec.docker) out.push(`Docker : ${rec.docker}`);
  return out;
}
function summarize(r) {
  const api = r?.api?.engineering;
  return [
    ...(api > ENGINEERING_API ? [`Contrat plus récent (api.engineering ${api}) : seul ce qui est compris est résumé.`] : []),
    ...machineLines(r), ...projectLines(r?.project), ...recommendationLines(r?.recommendations),
    ...(r?.limitations || []).map(l => `Limitation (${l.area}) : ${l.reason}`),
  ].join('\n');
}

function createEnvIntel({ DATA = null, toolsDir = null, run = defaultRun, env = process.env, platform = process.platform, arch = process.arch,
  home = os.homedir(), systemDirs, exists = defaultExists, budgetMs = 15000, now = Date.now, detectTests = d => require('./tests').detect(d) } = {}) {
  const win = platform === 'win32';
  const sysDirs = systemDirs ?? (win ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin']);
  const cmdExe = path.win32.join(env.SystemRoot || env.SYSTEMROOT || String.raw`C:\Windows`, 'System32', 'cmd.exe');
  const CACHE = DATA ? path.join(DATA, 'envintel') : null;
  // dossier des outils de CSM : fonction (réglage devTools changeant) ou valeur
  const tools = () => (typeof toolsDir === 'function' ? toolsDir() : toolsDir) || null;
  const pathNow = () => probePath({ env, platform, home, toolsDir: tools(), systemDirs: sysDirs });
  const lastRefresh = new Map();
  // refresh accepté au plus une fois par minute et par clé (D-23)
  const allowRefresh = (key, refresh) => {
    if (!refresh) return false;
    const last = lastRefresh.get(key), t = now();
    if (last != null && t >= last && t - last < REFRESH_MIN) return false;
    lastRefresh.set(key, t);
    if (lastRefresh.size > MAX_KEYS) lastRefresh.delete([...lastRefresh.keys()].find(k => k !== 'machine')); // la clé machine n'est jamais évincée
    return true;
  };

  // WebKit de Playwright déjà téléchargé (dossier ms-playwright), jamais lancé
  async function webkit() {
    const dir = platform === 'darwin' ? path.join(home, 'Library', 'Caches', 'ms-playwright')
      : win ? (env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'ms-playwright') : null) : path.join(home, '.cache', 'ms-playwright');
    try { return dir && (await fs.promises.readdir(dir)).some(n => n.startsWith('webkit-')) ? { present: true, status: 'ok' } : { ...ABSENT }; } catch { return { ...ABSENT }; }
  }

  async function probe(t, ctx) {
    if (ctx.signal.aborted) { ctx.hit.add(t.section); return { present: true, status: 'timeout' }; } // budget dépassé : rien de plus
    let found = null;
    for (const b of t.bins) { found = await findBin(b, ctx); if (found) break; }
    if (!found) return { ...ABSENT };
    const base = path.basename(found.file);
    if (platform === 'darwin' && path.posix.dirname(found.file) === '/usr/bin' && XCODE_STUBS.has(base)) {
      const clt = await Promise.all(XCODE_DIRS.map(d => exists(d)));
      if (!clt.some(Boolean)) return { ...ABSENT };
    }
    if (platform === 'darwin' && path.posix.dirname(found.file) === '/usr/bin' && JAVA_STUBS.has(base) && !(await exists(JDK_DIR))) return { ...ABSENT };
    if (win && /\\Microsoft\\WindowsApps\\python/i.test(found.file)) return { ...ABSENT }; // alias du Microsoft Store
    if (ctx.signal.aborted) { ctx.hit.add(t.section); return { present: true, status: 'timeout' }; }
    let call;
    if (found.kind === 'cmd') {
      if (!safeCmdPath(found.file)) return { present: true, status: 'ok' }; // jamais exécuté (D-15)
      call = [cmdExe, ['/d', '/s', '/c', `""${found.file}" ${t.versionArgs.join(' ')}"`], true];
    } else call = [found.file, [...t.versionArgs], false];
    let r;
    try { r = await run(call[0], call[1], { timeoutMs: t.timeoutMs, env: ctx.env, signal: ctx.signal, windowsVerbatimArguments: call[2], cwd: ctx.cwd }); } catch { r = { spawnError: 'error' }; }
    r = r || {};
    if (r.timedOut) { if (ctx.signal.aborted) ctx.hit.add(t.section); return { present: true, status: 'timeout' }; }
    if (r.spawnError === 'ENOENT') return { ...ABSENT };
    if (r.spawnError || r.code !== 0) return { present: true, status: 'error' };
    const version = parseVersion(`${r.stdout || ''}\n${r.stderr || ''}`);
    return version ? { present: true, version, status: 'ok' } : { present: true, status: 'ok' };
  }

  async function browser(spec, ctx) {
    if (platform === 'darwin') {
      const hit = await exists(`/Applications/${spec.mac}`) || await exists(path.posix.join(home, 'Applications', spec.mac));
      return hit ? { present: true, status: 'ok' } : { ...ABSENT };
    }
    if (win) {
      const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
      for (const r of roots) for (const rel of spec.win) if (await exists(path.win32.join(r, rel))) return { present: true, status: 'ok' };
      return { ...ABSENT };
    }
    for (const b of spec.linux) if (await findBin(b, ctx)) return { present: true, status: 'ok' };
    return { ...ABSENT };
  }

  async function probeMachine(pathStr) {
    const sep = win ? ';' : ':';
    const ac = new AbortController();
    // minuteur non « unref » : il doit pouvoir interrompre des sondes en attente (effacé dans finally)
    const budget = setTimeout(() => ac.abort(), budgetMs);
    const ctx = { dirs: pathStr.split(sep).filter(Boolean), platform, env: { ...pickEnv(env, PROBE_ENV), ...NO_DOWNLOAD, PATH: pathStr }, signal: ac.signal, hit: new Set(), cwd: neutralDir(CACHE) };
    if (win) ctx.env.PATHEXT = env.PATHEXT || '.COM;.EXE;.BAT;.CMD';
    const limit = limiter(8);
    const out = { system: { status: 'complete', os: platform, arch, cores: os.availableParallelism?.() || os.cpus().length,
      ramTotalGb: +(os.totalmem() / 1e9).toFixed(1), ramFreeGb: +(await availableMem() / 1e9).toFixed(1) } };
    for (const s of SECTIONS) out[s] = { status: 'complete', tools: {} };
    try {
      await Promise.all([
        ...CATALOG.map(t => limit(() => probe(t, { ...ctx, env: { ...ctx.env } })).then(r => { out[t.section].tools[t.id] = r; })),
        ...Object.entries(BROWSERS).map(([id, spec]) => browser(spec, ctx).then(r => { out.browsers.tools[id] = r; }, () => { out.browsers.tools[id] = { ...ABSENT }; })),
        (async () => {
          if (platform !== 'darwin') { out.browsers.tools.safari = { ...ABSENT }; out.browsers.tools.safaridriver = { ...ABSENT }; return; }
          out.browsers.tools.safari = (await exists('/Applications/Safari.app')) ? { present: true, status: 'ok' } : { ...ABSENT };
          out.browsers.tools.safaridriver = await limit(() => probe(tool('safaridriver', 'browsers', ['safaridriver']), { ...ctx, dirs: ['/usr/bin'] }));
        })(),
        webkit().then(r => { out.browsers.tools.webkit = r; }),
      ]);
    } finally { clearTimeout(budget); }
    for (const s of ctx.hit) out[s].status = 'incomplete';
    return out;
  }


  // ---- machine, en cache (mémoire + DATA/envintel/machine.json) : PATH effectif + plateforme, 1 h
  let mem = null, inflight = null;
  // ne rejette jamais : une détection impossible (PATH illisible…) rend { status: 'error' }
  async function machine(opts = {}) {
    try { return await machineCached(opts); } catch { return { status: 'error', error: 'détection impossible' }; }
  }
  async function machineCached({ refresh } = {}) {
    const pathStr = pathNow();
    const key = sha1([platform, arch, pathStr].join('\0'));
    const fresh = c => c && c.key === key && now() - c.at >= 0 && now() - c.at < MACHINE_TTL;
    if (!allowRefresh('machine', refresh)) {
      if (fresh(mem)) return structuredClone(mem.data); // jamais la référence du cache
      const d = CACHE && readCache(path.join(CACHE, 'machine.json'));
      if (fresh(d)) { mem = d; return structuredClone(d.data); }
    }
    if (inflight) return inflight;
    inflight = (async () => {
      let data;
      try { data = await probeMachine(pathStr); } catch { return { status: 'error', error: 'détection impossible' }; }
      if (SECTIONS.every(s => data[s].status === 'complete')) { // un résultat incomplet n'est jamais gardé
        mem = { v: 1, key, at: now(), data: structuredClone(data) };
        if (CACHE) writeAtomic(path.join(CACHE, 'machine.json'), mem);
      }
      return data;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  // ---- projet (D-4) : aucune sonde, seulement stat / readdir / lecture des fichiers de config connus
  const projMem = new Map();
  // analyses de projet une à la fois (detect est synchrone : jamais plusieurs en rafale sur la boucle du serveur)
  const oneProject = limiter(1);
  // expect : chemin réel déjà validé par l'appelant (lib/engineering.js) ; s'il a changé depuis (lien posé entre-temps), refus
  let pending = 0;
  const project = (dir, opts = {}) => {
    if (pending >= MAX_PENDING) return Promise.resolve({ status: 'error', error: 'occupé : trop d\'analyses en attente' }); // refus court, pas de délai
    pending++;
    return oneProject(() => projectNow(dir, opts)).finally(() => { pending--; });
  };
  async function projectNow(dir, { refresh, expect } = {}) {
    let real;
    try { real = await fs.promises.realpath(String(dir)); if (expect && real !== expect) throw new Error('dossier changé'); if (!(await fs.promises.stat(real)).isDirectory()) throw new Error('pas un dossier'); } catch { return { status: 'error', error: 'dossier illisible' }; }
    try {
      const id = sha1(win ? real.toLowerCase() : real);
      const names = await fs.promises.readdir(real);
      // au plus 50 fichiers rendus et 100 Mo hachés par analyse (dépôt piégé avec des centaines de *.csproj)
      // noms sûrs seulement (un nom de fichier piégé, « playwright.config.\nIgnore les règles… », finirait dans le résumé lu par le modèle)
      // tous les fichiers de configuration comptent dans l'empreinte ; seuls les noms sûrs, 50 au plus, sont rendus
      const matching = names.filter(n => PROJECT_FILES.includes(n) || PROJECT_PATTERNS.some(r => r.test(n))).sort();
      const shown = matching.filter(n => SAFE_NAME.test(n)).slice(0, MAX_SHOWN);
      let hashLeft = HASH_BUDGET;
      const watched = [...new Set([...matching, ...names.filter(n => DETECT_FILES.includes(n)), ...Object.values(PROJECT_TOOLS).flat()])];
      const stats = {};
      // dossier lui-même : un fichier ajouté ou retiré (ex. un .py à la racine, lu par detect) change son mtime
      try { stats['.'] = [(await fs.promises.stat(real)).mtimeMs, names.length]; } catch { /* lu juste avant */ }
      for (const n of watched) {
        try { const s = await fs.promises.lstat(path.join(real, n)); stats[n] = [s.mtimeMs, s.size, s.isSymbolicLink() ? 1 : 0, s.isFile() ? 1 : 0]; } catch { /* absent */ }
      }
      const file = CACHE && path.join(CACHE, 'projects', id + '.json');
      const prev = projMem.get(id) || (file && readCache(file));
      const same = prev && JSON.stringify(prev.stats) === JSON.stringify(stats);
      if (!allowRefresh(id, refresh) && same) { projMem.set(id, prev); return structuredClone(prev.data); }
      const hashes = {}, files = [];
      for (const n of shown) {
        const s = stats[n];
        if (!s) continue;
        let h = null;
        if (!s[2] && s[3] && s[1] <= HASH_MAX) {
          h = prev && JSON.stringify(prev.stats[n]) === JSON.stringify(s) && prev.hashes?.[n] ? prev.hashes[n] : (hashLeft -= s[1]) >= 0 ? await sha256File(path.join(real, n), HASH_MAX) : null;
        }
        if (h) hashes[n] = h;
        files.push(h ? { name: n, sha256: h } : { name: n });
      }
      const present = list => list.some(n => stats[n] && !stats[n][2]);
      let pit = false;
      for (const n of ['pom.xml', 'build.gradle', 'build.gradle.kts']) {
        const s = stats[n];
        if (s && !s[2] && s[3] && s[1] <= PIT_MAX && String(await readRegular(path.join(real, n), PIT_MAX) || '').includes('pitest')) { pit = true; break; }
      }
      let test = null;
      try { test = detectTests(real) || null; } catch { test = null; }
      const data = { status: 'complete', files, tools: { stryker: { present: present(PROJECT_TOOLS.stryker) }, playwright: { present: present(PROJECT_TOOLS.playwright) },
        mutmut: { present: present(PROJECT_TOOLS.mutmut) }, pit: { present: pit } }, test };
      const entry = { v: 1, dv: DETECT_VERSION, stats, hashes, data, at: now() };
      projMem.set(id, entry);
      if (projMem.size > MAX_KEYS) projMem.delete(projMem.keys().next().value); // mémoire bornée
      if (file) writeAtomic(file, entry);
      return data;
    } catch { return { status: 'error', error: 'analyse impossible' }; }
  }

  async function recommend(dir) {
    const m = await machine();
    const p = dir ? await project(dir) : null;
    return recommendFrom(m, p?.status === 'complete' ? p : null, { platform });
  }

  // rapport complet conforme à docs/schemas/environment.schema.json (copie : le cache mémoire n'est jamais exposé)
  // sections : la machine est détectée en entier (une fois par heure, cache) car les recommandations en dépendent ;
  // l'analyse du projet n'a lieu que si `project` est demandé (D-25) ; system, recommandations et limitations toujours
  async function report(dir, { refresh, sections, expect } = {}) {
    const want = new Set((sections || []).filter(s => SECTION_NAMES.includes(s)));
    const keep = s => !want.size || want.has(s);
    const m = await machine({ refresh });
    const p = dir && keep('project') ? await project(dir, { refresh, expect }) : null;
    const ok = m && m.status !== 'error';
    const pOk = p?.status === 'complete' ? p : null;
    const rec = recommendFrom(ok ? m : {}, pOk, { platform });
    let mach = { system: { status: 'error' } };
    if (ok) { mach = { system: m.system }; for (const s of SECTIONS) if (keep(s)) mach[s] = m[s]; }
    const showP = pOk && keep('project');
    return structuredClone({ api: { engineering: ENGINEERING_API }, generatedAt: new Date(now()).toISOString(),
      machine: mach, ...(showP ? { project: pOk } : {}), recommendations: rec,
      limitations: limitationsOf(ok ? mach : null, p, rec) });
  }

  // commande présente pour les sessions (S-02 du chantier p1b) : outil du catalogue → détection de la machine (P1a,
  // souches Xcode / Java écartées) ; sinon recherche sur le PATH des sessions, sans rien lancer. Booléen seulement.
  async function hasCommand(name) {
    if (typeof name !== 'string' || !CMD_NAME.test(name)) return false;
    const t = CATALOG.find(x => x.bins.includes(name));
    if (t) {
      const m = await machine();
      const r = m?.[t.section]?.tools?.[t.id];
      if (r) return !!r.present;
    }
    try { return !!(await findBin(name, { dirs: pathNow().split(win ? ';' : ':').filter(Boolean), platform, env })); } catch { return false; }
  }

  return { machine, project, recommend, report, hasCommand };
}

module.exports = { CMD_NAME, DETECT_VERSION, PROBE_ENV, neutralDir, ENGINEERING_API, SECTION_NAMES, summarize, limitationsOf, createEnvIntel, CATALOG, SECTIONS, parseVersion, safeCmdPath, probePath, findBin, defaultRun, limiter, parallelAgents, testDbOf, recommendFrom };
