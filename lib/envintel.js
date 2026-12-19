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
const { execFile } = require('node:child_process');
const { minimalEnv, killTree } = require('./party/adapters');

const T = 3000, SLOW = 10000;
const SECTIONS = Object.freeze(['runtimes', 'packages', 'build', 'quality', 'mutation', 'browsers', 'databases', 'containers']);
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
  const exts = win ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map(e => e.toLowerCase()).filter(e => ['.exe', '.cmd', '.bat'].includes(e)) : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext); // dossiers réels de cette machine (plateforme simulée dans les tests)
      try {
        const st = await fs.promises.stat(file);
        if (!st.isFile()) continue;
        if (win) return { file, kind: ext === '.exe' ? 'exe' : 'cmd' };
        await fs.promises.access(file, fs.constants.X_OK);
        return { file, kind: 'exe' };
      } catch { /* absent ou non exécutable : dossier suivant */ }
    }
  }
  return null;
}

// dossier courant des sondes : vide et neutre, jamais un projet (sa configuration — .yarnrc.yml, rust-toolchain.toml,
// go.mod, packageManager — pourrait faire télécharger ou exécuter autre chose que l'outil visé, SEC-1)
let neutral = null;
const neutralDir = () => { if (!neutral || !fs.existsSync(neutral)) neutral = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-envintel-')); return neutral; };
// variables qui empêchent les outils de télécharger une autre version d'eux-mêmes pendant une sonde
const NO_DOWNLOAD = Object.freeze({ GOTOOLCHAIN: 'local', COREPACK_ENABLE_NETWORK: '0', COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', RUSTUP_AUTO_INSTALL: '0' });

// lance un programme sans shell ; ne rejette jamais → { code, stdout, stderr, timedOut, spawnError }
function defaultRun(file, args, { timeoutMs = T, env = process.env, signal, windowsVerbatimArguments = false } = {}) {
  return new Promise(resolve => {
    let done = false, timer = null, child = null;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); resolve(r); };
    const onAbort = () => { if (child) killTree(child); finish({ timedOut: true }); };
    if (signal?.aborted) return finish({ timedOut: true });
    try {
      child = execFile(file, args, { shell: false, windowsHide: true, encoding: 'utf8', maxBuffer: 256 * 1024, env, cwd: neutralDir(),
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
  const next = () => { if (active >= n || !queue.length) return; active++; const { fn, ok } = queue.shift(); Promise.resolve().then(fn).then(ok, ok).finally(() => { active--; next(); }); };
  return fn => new Promise(ok => { queue.push({ fn, ok }); next(); });
}

const defaultExists = async p => { try { await fs.promises.access(p); return true; } catch { return false; } };
const ABSENT = Object.freeze({ present: false, status: 'absent' });

function createEnvIntel({ DATA = null, toolsDir = null, run = defaultRun, env = process.env, platform = process.platform, arch = process.arch,
  home = os.homedir(), systemDirs, exists = defaultExists, budgetMs = 15000 } = {}) {
  void DATA; // cache disque : S-02
  const win = platform === 'win32';
  const sysDirs = systemDirs ?? (win ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin']);
  const cmdExe = path.win32.join(env.SystemRoot || env.SYSTEMROOT || String.raw`C:\Windows`, 'System32', 'cmd.exe');

  async function probe(t, ctx) {
    let found = null;
    for (const b of t.bins) { found = await findBin(b, ctx); if (found) break; }
    if (!found) return { ...ABSENT };
    const base = path.basename(found.file);
    if (platform === 'darwin' && path.posix.dirname(found.file) === '/usr/bin' && XCODE_STUBS.has(base)) {
      const clt = await Promise.all(XCODE_DIRS.map(d => exists(d)));
      if (!clt.some(Boolean)) return { ...ABSENT };
    }
    if (win && /\\Microsoft\\WindowsApps\\python/i.test(found.file)) return { ...ABSENT }; // alias du Microsoft Store
    if (ctx.signal.aborted) { ctx.hit.add(t.section); return { present: true, status: 'timeout' }; }
    let call;
    if (found.kind === 'cmd') {
      if (!safeCmdPath(found.file)) return { present: true, status: 'ok' }; // jamais exécuté (D-15)
      call = [cmdExe, ['/d', '/s', '/c', `""${found.file}" ${t.versionArgs.join(' ')}"`], true];
    } else call = [found.file, [...t.versionArgs], false];
    let r;
    try { r = await run(call[0], call[1], { timeoutMs: t.timeoutMs, env: ctx.env, signal: ctx.signal, windowsVerbatimArguments: call[2] }); } catch { r = { spawnError: 'error' }; }
    r = r || {};
    if (r.timedOut) { if (ctx.signal.aborted) ctx.hit.add(t.section); return { present: true, status: 'timeout' }; }
    if (r.spawnError === 'ENOENT') return { ...ABSENT };
    if (r.spawnError || r.code !== 0) return { present: true, status: 'error' };
    const version = parseVersion(`${r.stdout || ''}\n${r.stderr || ''}`);
    return version ? { present: true, version, status: 'ok' } : { present: true, status: 'ok' };
  }

  async function browser(id, spec, ctx) {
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

  async function machine() {
    const sep = win ? ';' : ':';
    const pathStr = probePath({ env, platform, home, toolsDir, systemDirs: sysDirs });
    const ac = new AbortController();
    const budget = setTimeout(() => ac.abort(), budgetMs);
    budget.unref?.();
    const ctx = { dirs: pathStr.split(sep).filter(Boolean), platform, env: { ...minimalEnv(env), ...NO_DOWNLOAD, PATH: pathStr }, signal: ac.signal, hit: new Set() };
    if (win) ctx.env.PATHEXT = env.PATHEXT || '.COM;.EXE;.BAT;.CMD';
    const limit = limiter(8);
    const out = { system: { status: 'complete', os: platform, arch, cores: os.availableParallelism?.() || os.cpus().length,
      ramTotalGb: +(os.totalmem() / 1e9).toFixed(1), ramFreeGb: +(os.freemem() / 1e9).toFixed(1) } };
    for (const s of SECTIONS) out[s] = { status: 'complete', tools: {} };
    try {
      await Promise.all([
        ...CATALOG.map(t => limit(() => probe(t, { ...ctx, env: { ...ctx.env } })).then(r => { out[t.section].tools[t.id] = r; })),
        ...Object.entries(BROWSERS).map(([id, spec]) => browser(id, spec, ctx).then(r => { out.browsers.tools[id] = r; }, () => { out.browsers.tools[id] = { ...ABSENT }; })),
        (async () => {
          if (platform !== 'darwin') { out.browsers.tools.safari = { ...ABSENT }; out.browsers.tools.safaridriver = { ...ABSENT }; return; }
          out.browsers.tools.safari = (await exists('/Applications/Safari.app')) ? { present: true, status: 'ok' } : { ...ABSENT };
          out.browsers.tools.safaridriver = await limit(() => probe(tool('safaridriver', 'browsers', ['safaridriver']), { ...ctx, dirs: ['/usr/bin'] }));
        })(),
      ]);
    } finally { clearTimeout(budget); }
    for (const s of ctx.hit) out[s].status = 'incomplete';
    return out;
  }

  return { machine: async () => { try { return await machine(); } catch { return { error: 'détection impossible' }; } } };
}

module.exports = { createEnvIntel, CATALOG, SECTIONS, parseVersion, safeCmdPath, probePath, findBin, defaultRun, limiter };
