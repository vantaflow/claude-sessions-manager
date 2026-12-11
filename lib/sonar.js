'use strict';
// Analyse Sonar locale du code écrit par Claude (réglage « sonar », ou par session) : à la fin de chaque tour qui a
// modifié du code, les lignes ajoutées ou modifiées sont analysées avec les règles Sonar ; s'il y a des problèmes,
// la fin du tour est refusée (hook Stop, decision: block) et Claude les corrige. Au plus sonarMaxTries fois par tour,
// puis la session attend l'utilisateur avec la liste.
//
// Tout se passe sur la machine : pas de compte, pas de serveur, rien n'est envoyé.
//  - C# : règles Sonar pour Roslyn (paquet NuGet SonarAnalyzer.CSharp), ajoutées par CSM à la compilation du
//    projet qui contient le fichier (CustomBeforeMicrosoftCommonTargets : le projet n'est pas modifié) : dotnet build
//    pour les projets SDK, MSBuild de Visual Studio pour les projets .NET Framework. Les erreurs de compilation
//    comptent aussi, sauf quand le projet ne compile pas à cause de la machine (paquets, références).
//  - JavaScript, TypeScript, Python, Java, Go, PHP, HTML, XML : moteur de SonarQube for IDE (sonarlint-ls, Java
//    fourni), piloté en LSP. Un seul moteur pour toutes les sessions, lancé au besoin, en priorité basse, arrêté
//    après 5 min sans analyse (environ 570 Mo de mémoire tant qu'il tourne).
// Téléchargés une fois au premier usage (DATA/sonar), versions et empreintes SHA-256 fixées ici.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { pathToFileURL, fileURLToPath } = require('url');

const ENGINE = {
  version: '6.4.0',
  url: p => `https://open-vsx.org/api/SonarSource/sonarlint-vscode/${p}/6.4.0/file/SonarSource.sonarlint-vscode-6.4.0@${p}.vsix`,
  sha256: {
    'win32-x64': '7026781d16c4bdd64a27ac82e94d6f8248cd62f6341236f55ca39fe777e5354e',
    'darwin-arm64': '7d2910f28e8d99055180812fa8d5a83babe570ac0787acf99f8e0f3d9c649e41',
    'darwin-x64': '9f07a7beb605e93423fb728702b6314718fc2b8681252a395a1e44c4402c4788',
    'linux-x64': '71377e293f4db306e1c0712b3dad90f0fd1ed2f5932a4a78132f805fcb099ece',
  },
};
const CSHARP = {
  version: '10.37.0.15768',
  url: 'https://api.nuget.org/v3-flatcontainer/sonaranalyzer.csharp/10.37.0.15768/sonaranalyzer.csharp.10.37.0.15768.nupkg',
  sha256: '76550602647266bebad02d3d3eab5ce1732387a89b1a3842946213387265372f',
};
const ANALYZERS = ['sonargo.jar', 'sonarjava.jar', 'sonarjs.jar', 'sonarphp.jar', 'sonarpython.jar', 'sonarhtml.jar', 'sonarxml.jar', 'sonartext.jar', 'sonariac.jar'];
const LANG = { '.js': 'javascript', '.jsx': 'javascriptreact', '.mjs': 'javascript', '.cjs': 'javascript', '.ts': 'typescript', '.tsx': 'typescriptreact', '.py': 'python', '.java': 'java', '.go': 'go', '.php': 'php', '.html': 'html', '.htm': 'html', '.xml': 'xml' };
const MAX_FILE = 512 * 1024;     // fichiers plus gros : pas analysés (générés, minifiés)
const MAX_FILES = 40;            // fichiers analysés par tour au plus
const IDLE_STOP = Number(process.env.CSM_SONAR_IDLE_MS) || 5 * 60e3;
const CHECK_TIMEOUT = 8 * 60e3;  // le hook de fin de tour attend 10 min au plus
const platformKey = () => `${process.platform}-${process.arch}`;

// ---------------------------------------------------------------- lignes modifiées (git)
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true, ...opts }, (e, out, err) => (e && !opts.okCodes?.includes(e.code) ? reject(Object.assign(e, { stderr: err })) : resolve(String(out))));
});
// fichiers modifiés depuis le début du tour, avec leurs lignes ajoutées ou modifiées (Set) ou 'all' (nouveau fichier)
// Dossiers visés par une commande du tour (cd, pushd, Set-Location, git -C) : fichiers changés par sed, un script…
function commandDirs(cmd, base) {
  const out = [];
  const re = /(?:^|[;&|(]\s*)(?:cd|pushd|Set-Location|sl)\s+(?:-(?:Path|LiteralPath)\s+)?("[^"]+"|'[^']+'|[^\s;&|)]+)|\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/gi;
  for (const m of String(cmd || '').matchAll(re)) {
    let d = (m[1] || m[2] || '').replace(/^["']|["']$/g, '');
    if (!d || d === '-') continue;
    d = d.replace(/^~(?=$|[\\/])/, os.homedir());
    if (process.platform === 'win32') d = d.replace(/^\/([a-z])(?=\/|$)/i, (_, l) => l.toUpperCase() + ':');
    out.push(path.resolve(base || os.homedir(), d));
  }
  return out;
}
async function changedLines(cwd, since) {
  let top;
  // chemin du système (git renvoie des / même sous Windows)
  try { top = path.resolve((await run('git', ['rev-parse', '--show-toplevel'], { cwd })).trim()); } catch { return { top: null, files: new Map() }; }
  const files = new Map();
  let hasHead = true;
  try { await run('git', ['rev-parse', '--verify', 'HEAD'], { cwd: top }); } catch { hasHead = false; }
  if (hasHead) {
    // base : le commit qui était en tête au début du tour (les commits faits pendant le tour sont analysés aussi)
    let base = 'HEAD';
    if (since) { try { base = (await run('git', ['rev-list', '-1', `--before=${Math.floor(since / 1000)}`, 'HEAD'], { cwd: top })).trim() || 'HEAD'; } catch { base = 'HEAD'; } }
    const diff = await run('git', ['-c', 'core.quotepath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', base, '--'], { cwd: top });
    let cur = null;
    for (const line of diff.split('\n')) {
      if (line.startsWith('+++ ')) { cur = line.startsWith('+++ b/') ? path.join(top, line.slice(6)) : null; if (cur) files.set(cur, new Set()); continue; }
      const h = cur && /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (h) { const a = Number(h[1]), n = h[2] === undefined ? 1 : Number(h[2]); for (let i = 0; i < n; i++) files.get(cur).add(a + i); }
    }
  }
  const untracked = await run('git', ['-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard', ...(hasHead ? [] : ['--cached'])], { cwd: top });
  for (const f of untracked.split('\n').filter(Boolean)) files.set(path.join(top, f), 'all');
  // seulement ce qui a changé pendant ce tour (pas les modifications plus anciennes laissées de côté)
  for (const [f, lines] of [...files]) {
    let st; try { st = fs.statSync(f); } catch { files.delete(f); continue; }
    if (!st.isFile() || st.size > MAX_FILE || (since && st.mtimeMs < since - 2000) || (lines !== 'all' && !lines.size)) files.delete(f);
  }
  return { top, files };
}

// ---------------------------------------------------------------- téléchargement vérifié
async function download(url, file, sha256, onProgress) {
  const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'claude-sessions-manager' } });
  if (!r.ok) throw new Error(`téléchargement impossible (${r.status})`);
  const total = Number(r.headers.get('content-length')) || 0, hash = crypto.createHash('sha256'), out = fs.createWriteStream(file);
  let got = 0;
  for await (const chunk of r.body) {
    hash.update(chunk); got += chunk.length;
    if (!out.write(chunk)) await new Promise(res => out.once('drain', res));
    if (total) onProgress?.(got / total);
  }
  await new Promise((res, rej) => out.end(e => (e ? rej(e) : res())));
  if (hash.digest('hex') !== sha256) { fs.rmSync(file, { force: true }); throw new Error('fichier téléchargé altéré (empreinte différente)'); }
}
// extraction d'un zip (vsix, nupkg) : tar (bsdtar) sous Windows et macOS, unzip sous Linux
async function unzip(zip, dir, members = []) {
  fs.mkdirSync(dir, { recursive: true });
  if (process.platform === 'linux') await run('unzip', ['-q', '-o', zip, ...members.map(m => `${m}/*`), '-d', dir], { okCodes: [1] });
  else await run('tar', ['-xf', zip, '-C', dir, ...members]);
}
function findFile(dir, test, depth = 6) {
  let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) { const p = path.join(dir, e.name); if (e.isFile() && test(p)) return p; }
  if (depth) for (const e of entries) if (e.isDirectory()) { const f = findFile(path.join(dir, e.name), test, depth - 1); if (f) return f; }
  return null;
}

// Ligne de diagnostic MSBuild « fichier(12,5): warning S1234: message [projet.csproj] » → [ligne, fichier, n°, type, règle,
// message] (même résultat que /^\s*(.+?)\((\d+),\d+\): (warning|error) ((?:S|CS)\d+): (.*?)(?: \[[^\]]*\])?$/, sans
// retour arrière quadratique sur les lignes longues).
const DIAG_HEAD = /\((\d+),\d+\): (warning|error) ((?:S|CS)\d+): /g;
const DIAG_NL = /[\n\r\u2028\u2029]/;
function diagMessage(rest) { // suffixe « [projet.csproj] » retiré (le plus long possible)
  if (rest.endsWith(']')) {
    const k = rest.indexOf(' [', rest.lastIndexOf(']', rest.length - 2) + 1);
    if (k >= 0 && k + 2 <= rest.length - 1) return rest.slice(0, k);
  }
  return rest;
}
function parseDiagnostic(line) {
  const t = String(line);
  let lead = 0;
  while (lead < t.length && /\s/.test(t[lead])) lead++;
  // même ordre d'essai que la regex : tous les blancs de tête d'abord, puis le chemin le plus court
  DIAG_HEAD.lastIndex = lead + 1; // au moins un caractère de chemin avant la parenthèse
  for (let h = DIAG_HEAD.exec(t); h; h = DIAG_HEAD.exec(t)) {
    const file = t.slice(lead, h.index);
    if (DIAG_NL.test(file)) return null; // un chemin plus long contiendrait aussi ce saut de ligne
    const message = diagMessage(t.slice(h.index + h[0].length));
    if (!DIAG_NL.test(message)) return [t, file, h[1], h[2], h[3], message];
    DIAG_HEAD.lastIndex = h.index + 1;
  }
  // sinon, le chemin réduit au dernier blanc de tête, si l'en-tête suit immédiatement les blancs
  if (lead === 0 || DIAG_NL.test(t[lead - 1])) return null;
  DIAG_HEAD.lastIndex = lead;
  const h = DIAG_HEAD.exec(t);
  if (!h || h.index !== lead) return null;
  const message = diagMessage(t.slice(h.index + h[0].length));
  return DIAG_NL.test(message) ? null : [t, t[lead - 1], h[1], h[2], h[3], message];
}
module.exports = function (ctx) {
  const { route, on, json, readBody, sessions, publicView, persist, broadcast, setStatus, DATA } = ctx;
  const ROOT = path.join(DATA, 'sonar');
  const ENGINE_DIR = path.join(ROOT, `engine-${ENGINE.version}`), CS_DIR = path.join(ROOT, `csharp-${CSHARP.version}`);
  const TARGETS = path.join(ROOT, 'csm-sonar.targets');
  const settings = () => ctx.getSettings?.() || {};
  const state = { installing: false, progress: 0, error: '' };
  const supported = () => !!ENGINE.sha256[platformKey()];
  const engineOk = () => fs.existsSync(path.join(ENGINE_DIR, '.ok'));
  const csharpOk = () => fs.existsSync(path.join(CS_DIR, '.ok'));
  const installed = () => !!process.env.CSM_SONAR_FAKE || (engineOk() && csharpOk()); // tests : résultats simulés
  const view = () => ({ supported: supported(), installed: installed(), installing: state.installing, progress: Math.round(state.progress * 100), error: state.error, version: ENGINE.version, csharp: CSHARP.version, dotnet: !!which('dotnet') });
  const tellState = () => broadcast({ t: 'sonar', status: view() });

  function which(cmd) {
    for (const d of (process.env.PATH || '').split(path.delimiter)) for (const ext of process.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']) {
      const f = path.join(d, cmd + ext); try { if (fs.statSync(f).isFile()) return f; } catch { }
    }
    return null;
  }

  // ---------------------------------------------------------------- installation (une fois)
  let installing = null;
  function install() {
    if (installed()) return Promise.resolve();
    if (installing) return installing;
    state.installing = true; state.error = ''; state.progress = 0; tellState();
    installing = (async () => {
      fs.mkdirSync(ROOT, { recursive: true });
      if (!csharpOk()) {
        const tmp = path.join(ROOT, 'csharp.nupkg');
        await download(CSHARP.url, tmp, CSHARP.sha256);
        fs.rmSync(CS_DIR, { recursive: true, force: true });
        await unzip(tmp, CS_DIR, ['analyzers']);
        fs.rmSync(tmp, { force: true });
        if (!findFile(CS_DIR, f => path.basename(f) === 'SonarAnalyzer.CSharp.dll')) throw new Error('règles C# introuvables dans le paquet');
        fs.writeFileSync(path.join(CS_DIR, '.ok'), CSHARP.version);
      }
      if (!engineOk()) {
        const p = platformKey(), tmp = path.join(ROOT, 'engine.vsix');
        await download(ENGINE.url(p), tmp, ENGINE.sha256[p], f => { state.progress = f; tellState(); });
        fs.rmSync(ENGINE_DIR, { recursive: true, force: true });
        await unzip(tmp, ENGINE_DIR, ['extension/jre', 'extension/server', 'extension/analyzers', 'extension/eslint-bridge']);
        fs.rmSync(tmp, { force: true });
        if (process.platform !== 'win32') for (const f of walk(path.join(ENGINE_DIR, 'extension', 'jre'))) if (/[/\\]bin[/\\][^/\\]+$|jspawnhelper$/.test(f)) fs.chmodSync(f, 0o700);
        if (!javaPath()) throw new Error('Java du moteur introuvable');
        fs.writeFileSync(path.join(ENGINE_DIR, '.ok'), ENGINE.version);
      }
      // anciennes versions retirées
      for (const d of fs.readdirSync(ROOT)) if (/^(engine|csharp)-/.test(d) && ![path.basename(ENGINE_DIR), path.basename(CS_DIR)].includes(d)) fs.rmSync(path.join(ROOT, d), { recursive: true, force: true });
    })().catch(e => { state.error = e.message; throw e; }).finally(() => { state.installing = false; installing = null; tellState(); });
    return installing;
  }
  function* walk(dir) { let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(dir, e.name); if (e.isDirectory()) yield* walk(p); else yield p; } }
  const javaPath = () => findFile(path.join(ENGINE_DIR, 'extension', 'jre'), f => /[/\\]bin[/\\]java(\.exe)?$/.test(f), 8);

  // ---------------------------------------------------------------- moteur SonarQube for IDE (LSP)
  let ls = null, starting = null, idleTimer = null, seq = 0, buf = Buffer.alloc(0);
  const pending = new Map(), diags = new Map(), folders = new Set();
  let progress = 0, lastEvent = 0;
  const send = m => { const s = JSON.stringify({ jsonrpc: '2.0', ...m }); ls.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); };
  const request = (method, params) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); send({ id, method, params }); });
  const notify = (method, params) => send({ method, params });
  const lsConfig = () => ({ sonarlint: { rules: {}, pathToNodeExecutable: process.execPath, output: { showVerboseLogs: false }, disableTelemetry: true, focusOnNewCode: false, automaticAnalysis: true, testFilePattern: '' } });
  const key = uri => { try { return path.resolve(fileURLToPath(uri)).toLowerCase(); } catch { return uri; } };
  function onMessage(msg) {
    if (msg.id !== undefined && !msg.method) { const p = pending.get(msg.id); pending.delete(msg.id); return p?.res(msg.result); }
    if (msg.method === 'textDocument/publishDiagnostics') { diags.set(key(msg.params.uri), msg.params.diagnostics || []); lastEvent = Date.now(); return; }
    if (msg.method === '$/progress') { const k = msg.params?.value?.kind; if (k === 'begin') progress++; else if (k === 'end') progress = Math.max(0, progress - 1); lastEvent = Date.now(); return; }
    if (msg.method === 'workspace/configuration') return send({ id: msg.id, result: msg.params.items.map(it => (it.section === 'sonarlint' ? lsConfig().sonarlint : it.section ? null : lsConfig())) });
    if (msg.id !== undefined && msg.method) {
      // questions du moteur : réponses de VS Code pour un fichier ouvert dans l'éditeur, jamais exclu
      const answers = { 'sonarlint/isOpenInEditor': true, 'sonarlint/listFilesInFolder': { foundFiles: [] }, 'sonarlint/shouldAnalyseFile': { shouldBeAnalysed: true }, 'sonarlint/filterOutExcludedFiles': { fileUris: msg.params?.fileUris || [] }, 'sonarlint/isIgnoredByScm': false };
      return send({ id: msg.id, result: answers[msg.method] ?? null });
    }
  }
  function start() {
    if (ls) return Promise.resolve();
    if (starting) return starting;
    starting = (async () => {
      const E = path.join(ENGINE_DIR, 'extension');
      const args = ['-Xmx768m', '-XX:+UseSerialGC', '-jar', path.join(E, 'server', 'sonarlint-ls.jar'), '-stdio', '-analyzers', ...ANALYZERS.map(a => path.join(E, 'analyzers', a))];
      // Electron en mode Node pour l'analyseur JavaScript (eslint-bridge), sinon il ouvrirait une fenêtre
      const child = spawn(javaPath(), args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
      try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { }
      ls = child; buf = Buffer.alloc(0); folders.clear(); diags.clear(); progress = 0;
      child.on('exit', () => { if (ls === child) ls = null; for (const p of pending.values()) p.rej(new Error('moteur Sonar arrêté')); pending.clear(); });
      child.stdout.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        for (;;) {
          const h = buf.indexOf('\r\n\r\n'); if (h < 0) return;
          const len = Number((/Content-Length: (\d+)/i.exec(buf.subarray(0, h).toString()) || [])[1]);
          if (!len || buf.length < h + 4 + len) return;
          let msg; try { msg = JSON.parse(buf.subarray(h + 4, h + 4 + len).toString()); } catch { msg = null; }
          buf = buf.subarray(h + 4 + len);
          if (msg) try { onMessage(msg); } catch { }
        }
      });
      await Promise.race([request('initialize', {
        processId: process.pid, rootUri: null, workspaceFolders: [],
        capabilities: { workspace: { configuration: true, workspaceFolders: true }, textDocument: { publishDiagnostics: {} }, window: { workDoneProgress: true } },
        initializationOptions: { productKey: 'csm', productName: 'Claude Sessions Manager', productVersion: ctx.VERSION || '', platform: process.platform, architecture: process.arch, workspaceName: 'csm', firstSecretDetected: false, showVerboseLogs: false, enableNotebooks: false, clientNodePath: process.execPath, eslintBridgeServerPath: path.join(E, 'eslint-bridge'), connections: { sonarqube: [], sonarcloud: [] }, rules: {}, focusOnNewCode: false, automaticAnalysis: true, additionalAttributes: {} },
      }), new Promise((_, rej) => setTimeout(() => rej(new Error('le moteur Sonar ne démarre pas')), 120e3))]);
      notify('initialized', {});
      notify('workspace/didChangeConfiguration', { settings: lsConfig() });
    })().catch(e => { stop(); throw e; }).finally(() => { starting = null; });
    return starting;
  }
  function stop() {
    const c = ls; if (!c) return;
    try { const s = JSON.stringify({ jsonrpc: '2.0', method: 'exit' }); c.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); } catch { }
    ls = null;
    setTimeout(() => { try { c.kill(); } catch { } }, 2000).unref?.();
  }
  function touch() { clearTimeout(idleTimer); idleTimer = setTimeout(stop, IDLE_STOP); idleTimer.unref?.(); }

  async function analyzeWithEngine(top, files) {
    await start();
    touch();
    if (!folders.has(top)) { folders.add(top); notify('workspace/didChangeWorkspaceFolders', { event: { added: [{ uri: pathToFileURL(top).href, name: path.basename(top) }], removed: [] } }); }
    const out = [];
    for (const f of files) {
      const uri = pathToFileURL(f).href, k = key(uri), t0 = Date.now();
      diags.delete(k);
      notify('textDocument/didOpen', { textDocument: { uri, languageId: LANG[path.extname(f).toLowerCase()], version: 1, text: fs.readFileSync(f, 'utf8') } });
      // fin de l'analyse : résultat publié, plus d'analyse en cours, rien de nouveau depuis un moment
      // (le moteur peut publier une liste vide avant la vraie)
      for (;;) {
        await new Promise(r => setTimeout(r, 300));
        const quiet = Date.now() - lastEvent;
        if (diags.has(k) && progress === 0 && quiet > (diags.get(k).length ? 800 : 2500)) break;
        if (Date.now() - t0 > 90e3) break;
      }
      notify('textDocument/didClose', { textDocument: { uri } });
      for (const d of diags.get(k) || []) out.push({ file: f, line: d.range.start.line + 1, rule: String(d.code || ''), message: d.message });
      touch();
    }
    return out;
  }

  // ---------------------------------------------------------------- C# : règles Sonar pour Roslyn via dotnet build
  function nearestProject(file, top) {
    const inTop = d => d.toLowerCase().startsWith(top.toLowerCase());
    for (let d = path.dirname(file); inTop(d); d = path.dirname(d)) {
      let es; try { es = fs.readdirSync(d); } catch { es = []; }
      const p = es.find(e => /\.csproj$/i.test(e));
      if (p) return path.join(d, p);
      if (d === path.dirname(d)) break;
    }
    return null;
  }
  // Projets .NET Framework (ancien format, sans « Sdk= ») : dotnet build ne sait pas les compiler, MSBuild de
  // Visual Studio oui (trouvé par vswhere). Les projets récents (SDK) passent par dotnet build.
  let msbuildPath;
  async function msbuild() {
    if (msbuildPath !== undefined) return msbuildPath;
    msbuildPath = null;
    if (process.platform !== 'win32') return null;
    const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    try {
      const out = await run(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.Component.MSBuild', '-find', 'MSBuild\\**\\Bin\\MSBuild.exe']);
      msbuildPath = out.split(/\r?\n/).map(x => x.trim()).find(x => x && fs.existsSync(x)) || null;
    } catch { }
    return msbuildPath;
  }
  const sdkStyle = proj => { try { return /<Project[^>]*\bSdk\s*=/i.test(fs.readFileSync(proj, 'utf8').slice(0, 2000)); } catch { return true; } };
  const runBuild = (exe, args, cwd) => new Promise(resolve => {
    const c = spawn(exe, args, { cwd, windowsHide: true, env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', MSBUILDDISABLENODEREUSE: '1' } });
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { }
    let out = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    const t = setTimeout(() => { try { c.kill(); } catch { } }, 5 * 60e3);
    c.on('close', () => { clearTimeout(t); resolve(out); });
    c.on('error', () => { clearTimeout(t); resolve(out); });
  });
  let lastCsNote = ''; // ce qui n'a pas pu être vérifié en C# (bilan dans la pastille)
  async function analyzeCsharp(top, files) {
    lastCsNote = '';
    if (!files.length) return [];
    const dotnet = which('dotnet');
    const dir = path.dirname(findFile(CS_DIR, f => path.basename(f) === 'SonarAnalyzer.CSharp.dll'));
    fs.writeFileSync(TARGETS, '<Project>\n  <!-- ajouté par Claude Sessions Manager pendant l\'analyse : le projet n\'est pas modifié -->\n  <ItemGroup><Analyzer Include="$(CsmSonarDir)\\*.dll" /></ItemGroup>\n  <PropertyGroup><RunAnalyzers>true</RunAnalyzers><TreatWarningsAsErrors>false</TreatWarningsAsErrors></PropertyGroup>\n</Project>\n');
    const byProj = new Map();
    for (const f of files) { const p = nearestProject(f, top); if (p) (byProj.get(p) || byProj.set(p, []).get(p)).push(f); }
    const wanted = new Set(files.map(f => path.resolve(f).toLowerCase())), out = [], seen = new Set(), notes = [];
    for (const proj of byProj.keys()) {
      const props = ['-nologo', '-v:q', `-p:CustomBeforeMicrosoftCommonTargets=${TARGETS}`, `-p:CsmSonarDir=${dir}`, '-p:WarningsAsErrors='];
      let text;
      if (sdkStyle(proj)) {
        if (!dotnet) { notes.push(`${path.basename(proj)} : SDK .NET (dotnet) introuvable`); continue; }
        text = await runBuild(dotnet, ['build', proj, '-nodeReuse:false', ...props], path.dirname(proj));
      } else {
        const mb = await msbuild();
        if (!mb) { notes.push(`${path.basename(proj)} : projet .NET Framework, Visual Studio (MSBuild) introuvable`); continue; }
        text = await runBuild(mb, [proj, '-nr:false', ...props], path.dirname(proj));
      }
      const found = [], errorsElsewhere = [];
      for (const line of text.split(/\r?\n/)) {
        const m = parseDiagnostic(line);
        if (!m || (m[3] === 'warning' && m[4].startsWith('CS'))) continue; // avertissements du compilateur : pas des règles Sonar
        const file = path.resolve(path.dirname(proj), m[1]);
        if (!wanted.has(file.toLowerCase())) { if (m[3] === 'error') errorsElsewhere.push(file); continue; }
        const k = `${file}|${m[2]}|${m[4]}`; if (seen.has(k)) continue; seen.add(k);
        found.push({ file, line: Number(m[2]), rule: m[4], message: m[5].trim(), error: m[3] === 'error' });
      }
      // le projet ne compile pas à cause de son environnement (paquets non restaurés, références absentes) : des
      // erreurs dans des fichiers que Claude n'a pas touchés. Ses erreurs ne lui sont pas reprochées (il ne peut pas
      // les corriger), seules les règles Sonar comptent.
      if (errorsElsewhere.length) { notes.push(`${path.basename(proj)} : ne compile pas sur cette machine (paquets ou références manquants)`); out.push(...found.filter(i => !i.error)); }
      else if (!found.length && /error MSB|error NU\d+|: error /.test(text)) notes.push(`${path.basename(proj)} : compilation impossible`);
      else out.push(...found);
    }
    lastCsNote = notes.join(' ; ');
    return out;
  }

  // ---------------------------------------------------------------- analyse d'un tour
  let chain = Promise.resolve(); // une analyse à la fin, toutes sessions confondues
  // dépôts à analyser : celui du dossier de la session et ceux des fichiers écrits pendant le tour. Retourne aussi la
  // raison quand rien n'a pu être analysé (affichée au lieu d'un « ok » trompeur).
  let lastNothing = '';
  const turns = new Map(); // session → { paths : fichiers écrits pendant le tour, orig : leur contenu avant }
  // lignes nouvelles ou changées entre deux versions (sans git) : lignes de la nouvelle absentes de l'ancienne
  const newLines = (before, after) => {
    const old = new Map(); for (const l of before.split(/\r?\n/)) old.set(l, (old.get(l) || 0) + 1);
    const out = new Set(); after.split(/\r?\n/).forEach((l, i) => { const n = old.get(l) || 0; if (n > 0) old.set(l, n - 1); else if (l.trim()) out.add(i + 1); });
    return out;
  };
  async function check(cwd, since, turn) {
    turn ||= { paths: [], orig: new Map(), dirs: [] };
    lastNothing = '';
    if (process.env.CSM_SONAR_FAKE) return JSON.parse(fs.readFileSync(process.env.CSM_SONAR_FAKE, 'utf8')); // tests
    const paths = turn.paths;
    // 1) dépôts git : celui du dossier de la session et ceux des fichiers écrits (tout ce qui a changé pendant le
    //    tour, y compris par une commande)
    const dirs = [cwd, ...(turn.dirs || []), ...new Set(paths.map(p => path.dirname(p)))].filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
    const found = [], tops = [];
    for (const d of dirs) {
      const { top, files } = await changedLines(d, since);
      if (!top || tops.includes(top.toLowerCase())) continue;
      tops.push(top.toLowerCase());
      if (files.size) found.push(...await checkRepo(top, files));
    }
    // 2) hors git : les fichiers écrits par Claude, lignes nouvelles ou changées depuis le début du tour
    const inRepo = f => tops.some(t => f.toLowerCase().startsWith(t + path.sep) || f.toLowerCase().startsWith(t + '/'));
    const byDir = new Map(); let outside = 0;
    for (const f of paths.filter(p => !inRepo(path.resolve(p)))) {
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (!st.isFile() || st.size > MAX_FILE || !(/\.cs$/i.test(f) || LANG[path.extname(f).toLowerCase()])) continue;
      const before = turn.orig.get(f);
      if (before === undefined) continue; // trop gros avant : pas de comparaison fiable
      const lines = before === null ? 'all' : newLines(before, fs.readFileSync(f, 'utf8'));
      if (lines !== 'all' && !lines.size) continue;
      outside++;
      // C# : dossier de son projet (.csproj cherché en remontant jusqu'à la racine du disque), sinon son dossier
      const proj = /\.cs$/i.test(f) ? nearestProject(path.resolve(f), path.parse(path.resolve(f)).root) : null;
      const dir = proj ? path.dirname(proj) : path.dirname(path.resolve(f));
      (byDir.get(dir) || byDir.set(dir, new Map()).get(dir)).set(path.resolve(f), lines);
    }
    for (const [dir, files] of byDir) found.push(...await checkRepo(dir, files));
    if (!tops.length && !outside) lastNothing = paths.length ? 'aucun fichier de code écrit dans un langage analysé' : 'aucun fichier écrit par Claude pendant ce tour';
    return found;
  }
  async function checkRepo(top, files) {
    const list = [...files.keys()].slice(0, MAX_FILES);
    const cs = list.filter(f => /\.cs$/i.test(f)), other = list.filter(f => LANG[path.extname(f).toLowerCase()]);
    const found = [...await analyzeCsharp(top, cs), ...(other.length ? await analyzeWithEngine(top, other) : [])];
    const ignored = new Set(String(settings().sonarIgnore || '').split(/[\s,;]+/).filter(Boolean).map(r => r.toUpperCase()));
    // seulement les lignes écrites pendant le tour (le code existant autour n'est pas reproché à Claude)
    return found.filter(i => {
      const lines = files.get(i.file) || [...files].find(([f]) => f.toLowerCase() === i.file.toLowerCase())?.[1];
      if (!lines || (lines !== 'all' && !lines.has(i.line))) return false;
      const rule = i.rule.split(':').pop().toUpperCase();
      return i.error || !ignored.has(rule);
    }).map(i => ({ ...i, file: path.relative(top, i.file).replace(/\\/g, '/') }));
  }

  const enabledFor = s => (s.sonar === true || s.sonar === false ? s.sonar : settings().sonar === true);
  const tell = s => { persist(); broadcast({ t: 'session', s: publicView(s) }); };
  const reasonFor = issues => [
    `Analyse Sonar (qualité du code, sur cette machine) : ${issues.length} problème${issues.length > 1 ? 's' : ''} dans le code que tu viens d'écrire. `
    + 'Corrige-les sans changer le comportement, puis termine. Si l\'un d\'eux est un faux positif, ne le contourne pas : explique pourquoi en une ligne.',
    ...issues.slice(0, 40).map(i => `- ${i.file}:${i.line} [${i.rule}] ${i.message}`),
    ...(issues.length > 40 ? [`… et ${issues.length - 40} autres`] : []),
  ].join('\n');

  // début d'un tour (prompt envoyé) : compteur d'essais remis à zéro, date de référence des fichiers modifiés
  // fichiers écrits par Claude pendant le tour (Edit, Write… : hook PreToolUse) : leurs dépôts git sont analysés aussi,
  // même hors du dossier de la session (session ouverte dans le dossier personnel qui travaille dans un projet)
  // hors git aussi : avant la première écriture d'un fichier dans le tour (hook PreToolUse, donc avant le changement),
  // son contenu est gardé en mémoire ; à la fin du tour, seules les lignes nouvelles ou changées sont reprochées
  on('working', (s, data) => {
    if (data && typeof data.prompt === 'string') { s.sonarTurnAt = Date.now(); s.sonarTries = 0; turns.set(s.id, { paths: [], orig: new Map(), dirs: [] }); }
    // dossier où Claude travaille (cwd des hooks : change avec un « cd ») : son dépôt git est analysé aussi, pour les
    // fichiers changés par une commande (sed, script…) hors du dossier de la session
    const wd = typeof data?.cwd === 'string' && path.isAbsolute(data.cwd) ? data.cwd : '';
    if (wd && path.resolve(wd) !== path.resolve(s.cwd || '')) {
      const t = turns.get(s.id) || turns.set(s.id, { paths: [], orig: new Map(), dirs: [] }).get(s.id);
      t.dirs ||= [];
      if (!t.dirs.includes(wd) && t.dirs.length < 20) t.dirs.push(wd);
    }
    if (/^(Bash|PowerShell)$/.test(String(data?.tool_name || '')) && data.tool_input?.command) {
      const t = turns.get(s.id) || turns.set(s.id, { paths: [], orig: new Map(), dirs: [] }).get(s.id);
      t.dirs ||= [];
      for (const d of commandDirs(data.tool_input.command, wd || s.cwd)) if (!t.dirs.includes(d) && t.dirs.length < 20) t.dirs.push(d);
    }
    const f = data?.tool_input && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(String(data.tool_name || '')) ? String(data.tool_input.file_path || data.tool_input.notebook_path || '') : '';
    if (!f || !path.isAbsolute(f)) return;
    const t = turns.get(s.id) || turns.set(s.id, { paths: [], orig: new Map() }).get(s.id);
    if (t.paths.includes(f) || t.paths.length >= 200) return;
    t.paths.push(f);
    try { const st = fs.statSync(f); t.orig.set(f, st.size <= MAX_FILE ? fs.readFileSync(f, 'utf8') : undefined); } catch { t.orig.set(f, null); } // null : fichier créé
  });

  // fin d'un tour (hook Stop, server.js) : { block, reason } pour que Claude corrige, sinon bilan éventuel
  ctx.sonarStop = async (s, data) => {
    if (!enabledFor(s) || !supported()) return null;
    if (!installed()) {
      install().catch(() => { });
      return { message: 'Analyse Sonar : installation en cours (une seule fois, environ 250 Mo), active au prochain tour.' };
    }
    if (!data.stop_hook_active) s.sonarTries = 0;
    s.sonarState = { state: 'running', at: Date.now() };
    setStatus(s, 'working', 'analyse Sonar…');
    tell(s);
    let issues;
    try {
      const turn = turns.get(s.id) || { paths: [], orig: new Map(), dirs: [] };
      if (typeof data.cwd === 'string' && path.isAbsolute(data.cwd) && !(turn.dirs ||= []).includes(data.cwd)) turn.dirs.push(data.cwd); // dossier de fin du tour
      const job = chain.then(() => check(s.cwd, s.sonarTurnAt || 0, turn));
      chain = job.catch(() => { });
      issues = await Promise.race([job, new Promise((_, rej) => setTimeout(() => rej(new Error('trop longue')), CHECK_TIMEOUT))]);
    } catch (e) {
      s.sonarState = { state: 'error', at: Date.now(), message: String(e.message).slice(0, 200) };
      tell(s);
      return { message: `Analyse Sonar impossible : ${s.sonarState.message}` };
    }
    const keep = issues.slice(0, 30).map(i => ({ f: i.file, l: i.line, r: i.rule, m: String(i.message).slice(0, 300) }));
    // rien d'analysé (pas de dépôt git, aucun fichier écrit) : dit tel quel, pas de « ok » trompeur
    if (!issues.length && lastNothing) { s.sonarState = { state: 'none', at: Date.now(), message: lastNothing }; tell(s); return null; }
    if (!issues.length) { s.sonarState = { state: 'ok', at: Date.now(), ...(lastCsNote ? { note: lastCsNote } : {}) }; tell(s); return null; }
    const max = Math.max(1, Number(settings().sonarMaxTries) || 3);
    s.sonarTries = (s.sonarTries || 0) + 1;
    s.sonarState = { state: 'issues', at: Date.now(), n: issues.length, issues: keep, ...(lastCsNote ? { note: lastCsNote } : {}) };
    tell(s);
    if (s.sonarTries > max) {
      return { attention: `Sonar : ${issues.length} problème${issues.length > 1 ? 's' : ''} restant${issues.length > 1 ? 's' : ''}`, message: `Analyse Sonar : ${issues.length} problème(s) restant(s) après ${max} correction(s) demandée(s). Détail dans CSM (pastille Sonar).` };
    }
    return { block: true, reason: reasonFor(issues) };
  };

  route('GET', /^\/api\/sonar$/, async ({ res }) => json(res, 200, view()));
  route('POST', /^\/api\/sonar\/install$/, async ({ res }) => {
    if (!supported()) return json(res, 400, { error: 'système non pris en charge' });
    install().catch(() => { });
    json(res, 200, view());
  });
  // fichiers modifiés analysés à la demande (bouton « Analyser maintenant ») : bilan sans rien demander à Claude
  route('POST', /^\/api\/sessions\/(\w+)\/sonar$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    if (!installed()) { install().catch(() => { }); return json(res, 409, { error: 'installation en cours' }); }
    s.sonarState = { state: 'running', at: Date.now() }; tell(s);
    try {
      const job = chain.then(() => check(s.cwd, 0, turns.get(s.id))); chain = job.catch(() => { });
      const issues = await job;
      s.sonarState = issues.length ? { state: 'issues', at: Date.now(), n: issues.length, issues: issues.slice(0, 30).map(i => ({ f: i.file, l: i.line, r: i.rule, m: String(i.message).slice(0, 300) })) }
        : lastNothing ? { state: 'none', at: Date.now(), message: lastNothing } : { state: 'ok', at: Date.now() };
    } catch (e) { s.sonarState = { state: 'error', at: Date.now(), message: String(e.message).slice(0, 200) }; }
    tell(s);
    json(res, 200, publicView(s));
  });
  // moteur arrêté avec le serveur
  process.on('exit', () => { try { ls?.kill(); } catch { } });
};
module.exports.changedLines = changedLines; // tests
module.exports.commandDirs = commandDirs;
