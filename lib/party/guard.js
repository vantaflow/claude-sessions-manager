'use strict';
// Mode party : ce qu'un agent du débat peut lire. Seuls les fichiers sous le dossier du débat, après résolution des
// liens (realpath : un lien ou une jonction qui sort du dossier est refusé), et jamais les fichiers protégés, même
// dans le dossier : .env*, *.pem, *.key, id_*, secrets*, node_modules/, .git/, .vibe/, .claude/. Claude ET Vibe
// travaillent sur une copie filtrée du dossier (prepareVibeDir), faite au lancement du débat ; Claude a en plus un hook
// PreToolUse (guard-hook.js) sur Read|Grep|Glob qui refuse toute lecture hors de la copie. Vibe n'a pas de hook par
// chemin : il refuse lui-même les chemins hors de son --workdir.
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const { nodeRunner } = require('../noderunner');
const { whichCmd, minimalEnv } = require('./adapters');

const IS_WIN = process.platform === 'win32';
const HOOK_JS = path.join(__dirname, 'guard-hook.js');
// .vibe, .claude, .codex, .agents… : configuration de projet d'une IA (elle la lirait et pourrait sortir du dossier)
const DENY_DIRS = new Set(['node_modules', '.git', '.vibe', '.claude', '.codex', '.agents', '.agent', '_agents', '_agent', '.gemini', '.antigravity', '.cursor', '.windsurf']);
const DENY_NAME = /^(?:\.env|id_|secrets)|\.(?:pem|key)$/i;
const norm = p => (IS_WIN ? p.toLowerCase() : p);

const expandHome = p => (p === '~' || /^~[\\/]/.test(p) ? path.join(os.homedir(), p.slice(1)) : p);
// realpath du chemin, ou de son plus proche parent existant suivi du reste (fichier pas encore créé)
function realish(p) {
  let cur = p; const rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(cur), ...rest); } catch { /* absent : on remonte */ }
    const up = path.dirname(cur);
    if (up === cur) return p;
    rest.unshift(path.basename(cur)); cur = up;
  }
}
// chemin relatif à root s'il est dedans (« » pour root lui-même), sinon null
function inside(root, p) {
  const rel = path.relative(norm(root), norm(p));
  return rel === '' || (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) ? rel : null;
}
// Windows ignore les points et espaces finaux d'un nom (« cle.pem. » ouvre « cle.pem ») : retirés avant la comparaison
const trimDotsSpaces = s => { let e = s.length; while (e > 0 && (s[e - 1] === '.' || s[e - 1] === ' ')) e--; return s.slice(0, e); };
const winName = s => (IS_WIN ? trimDotsSpaces(s) || s : s);
const protectedRel = rel => rel.split(/[\\/]+/).filter(Boolean).map(winName).some(s => DENY_DIRS.has(s.toLowerCase()) || DENY_NAME.test(s));

// Chemin réseau ou de périphérique (//hote/partage, \\?\…) : refusé avant tout accès disque (realpath ouvrirait une
// connexion SMB qui envoie l'empreinte NTLM, et un hook trop lent est ignoré par Claude).
const UNC = /^[\\/]{2}/;
// Nom court 8.3 de Windows (PRENOM~1) : seul cas où un chemin hors du dossier sur le papier peut y être en réalité
const SHORT = /~\d/;
// Dedans ? Comparaison brute d'abord, sans accès disque ; realpath ensuite (liens, jonctions, noms courts). Le refus
// brut est définitif, sauf nom court 8.3 sous Windows (chemin local : realpath sans accès réseau).
function within(root, abs) {
  if (UNC.test(root) || UNC.test(abs)) return null;
  const raw = inside(root, abs);
  if (raw === null && !(IS_WIN && SHORT.test(root + abs))) return null;
  const rel = inside(realish(root), realish(abs));
  return rel === null || (raw !== null && protectedRel(raw)) ? null : rel;
}

function allowedPath(root, p) {
  if (typeof root !== 'string' || typeof p !== 'string' || !root.trim() || !p.trim() || p.includes('\0') || root.includes('\0')) return false;
  if (UNC.test(p)) return false;
  const r = path.resolve(root), abs = path.resolve(r, expandHome(p));
  const rel = within(r, abs);
  return rel !== null && !protectedRel(rel);
}

// Citation d'un chemin dans la commande du hook. Claude Code passe la commande à un shell (bash, ou Git Bash sous
// Windows) : chemins en barres obliques entre guillemets doubles sous Windows (valables pour bash et cmd), entre
// apostrophes ailleurs. Sous Windows, tout caractère que bash ou cmd interpréterait entre guillemets est refusé.
function quote(p) {
  if (!IS_WIN) return `'${p.replace(/'/g, `'\\''`)}'`;
  if (/["$`%!^\n\r]/.test(p)) throw new Error(`chemin impossible à citer sans risque : ${p}`);
  return `"${p.replace(/\\/g, '/')}"`;
}

// Écrit les réglages Claude du débat (un seul hook) et renvoie leur chemin, à passer à claudeArgs({ guardSettings }).
// Le dossier (chemin réel : noms longs, comme le dossier de travail que voit Claude) est passé en argument du hook
// (aucune variable d'environnement ajoutée à celle de la CLI) ; le hook lit aussi CSM_PARTY_ROOT si l'argument manque.
// Node lancé comme les autres hooks de CSM (lib/noderunner.js) : dans l'application, process.execPath est l'exécutable
// Electron, qui sans ELECTRON_RUN_AS_NODE=1 ouvrirait l'appli sans répondre (lecture alors autorisée).
// runner : options de nodeRunner (electron, sysNode, execPath : tests).
function guardSettings(root, dataDir, runner = {}) {
  let r = path.resolve(root);
  try { r = fs.realpathSync.native(r); } catch { /* absent : le hook refusera tout */ }
  const data = path.resolve(dataDir);
  for (const p of [HOOK_JS, data, runner.execPath || process.execPath]) quote(p); // chemins citables sans risque
  fs.mkdirSync(data, { recursive: true });
  const command = `${nodeRunner(HOOK_JS, { ...runner, dataDir: data })} ${quote(r)}`;
  const settings = { hooks: { PreToolUse: [{ matcher: 'Read|Grep|Glob', hooks: [{ type: 'command', command, timeout: 15 }] }] } };
  // un fichier par dossier de débat (deux débats dans le même dossier de données ne s'écrasent pas), écrit puis renommé
  const file = path.join(data, `guard-settings-${crypto.createHash('sha256').update(norm(r)).digest('hex').slice(0, 16)}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
  fs.renameSync(tmp, file);
  return file;
}

// Copie filtrée du dossier du débat, où travaillent Claude et Vibe (cwd et --workdir) : fichiers autorisés seulement,
// aucun lien ni jonction suivi (ignorés), copie partielle supprimée si une limite est dépassée. Dossier avec .git :
// fichiers listés par git (suivis + non suivis non ignorés : .gitignore respecté) ; sinon (ou git en échec) parcours
// sans les dossiers de dépendances et de build (BUILD_DIRS). Asynchrone : le serveur reste disponible pendant la copie.
// Fichier verrouillé ou illisible (antivirus, autre processus) : ignoré, comme s'il n'existait pas.
const SKIP_CODES = new Set(['EACCES', 'EBUSY', 'EPERM', 'ENOENT']);
const BUILD_DIRS = new Set(['.venv', 'venv', '__pycache__', 'target', 'build', 'dist', 'bin', 'obj', '.gradle', 'pods', '.next',
  '.dart_tool', '.idea', '.vs', 'coverage']);
const skippable = async (fn) => { try { return await fn(); } catch (e) { if (SKIP_CODES.has(e.code)) return null; throw e; } };

// fichiers listés par git (chemins relatifs), ou null (pas un dépôt, git absent, délai de 30 s dépassé)
// git lancé par chemin ABSOLU (which / where.exe) : jamais le nom nu, donc jamais un git.exe placé dans le dossier débattu ;
// fsmonitor et hooks désactivés (la config du dépôt débattu ne lance rien), environnement minimal. Git introuvable : null.
function gitFiles(dir, { which = whichCmd, spawnFn = spawn } = {}) {
  return new Promise(resolve => {
    let child;
    const out = [];
    const bin = which('git');
    if (!bin || !path.isAbsolute(bin)) return resolve(null);
    try {
      child = spawnFn(bin, ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: dir, env: minimalEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { return resolve(null); }
    const timer = setTimeout(() => { try { child.kill(); } catch { /* déjà sorti */ } resolve(null); }, 30000);
    child.stdout.on('data', b => out.push(b));
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', code => { clearTimeout(timer); resolve(code === 0 ? Buffer.concat(out).toString('utf8').split('\0').filter(Boolean) : null); });
  });
}

async function prepareVibeDir(root, destDir, { maxBytes = 200 * 1024 * 1024, maxFiles = 20000, copy = fsp.copyFile, git = gitFiles } = {}) {
  let real;
  try { real = await fsp.realpath(path.resolve(root)); if (!(await fsp.stat(real)).isDirectory()) throw new Error(); } catch { return { ok: false, reason: 'introuvable' }; }
  const dest = path.resolve(destDir), existed = fs.existsSync(dest);
  if (existed && (await fsp.readdir(dest)).length) throw new Error(`dossier de copie non vide : ${dest}`);
  await fsp.mkdir(dest, { recursive: true });
  const destReal = norm(await fsp.realpath(dest));
  let files = 0, bytes = 0;
  const intoDest = src => { const r = path.relative(destReal, norm(src)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  // un fichier : jamais un lien, toujours autorisé, compté dans les limites puis copié
  const take = async (src) => {
    const st = await skippable(() => fsp.lstat(src)); // jonctions Windows : isSymbolicLink() vrai aussi via lstat
    if (!st || !st.isFile() || intoDest(src) || !allowedPath(real, src)) return;
    if (++files > maxFiles || (bytes += st.size) > maxBytes) throw Object.assign(new Error('trop gros'), { tooBig: true });
    const to = path.join(dest, path.relative(real, src));
    await fsp.mkdir(path.dirname(to), { recursive: true });
    if ((await skippable(async () => { await copy(src, to); return true; })) === null) { files--; bytes -= st.size; }
  };
  const walk = async (dir) => {
    for (const e of (await skippable(() => fsp.readdir(dir, { withFileTypes: true }))) || []) {
      const src = path.join(dir, e.name), low = winName(e.name).toLowerCase();
      if (e.isSymbolicLink() || DENY_DIRS.has(low) || (e.isDirectory() && BUILD_DIRS.has(low))) continue;
      if (e.isDirectory()) {
        const st = await skippable(() => fsp.lstat(src));
        if (st && !st.isSymbolicLink() && st.isDirectory() && !intoDest(src) && allowedPath(real, src)) await walk(src);
      } else await take(src);
    }
  };
  try {
    const listed = fs.existsSync(path.join(real, '.git')) ? await git(real) : null;
    if (listed) {
      for (const rel of listed) {
        // un chemin de git qui sortirait du dossier (« .. », absolu) est ignoré ; allowedPath vérifie aussi
        if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) continue;
        await take(path.join(real, rel));
      }
    } else await walk(real);
  } catch (e) {
    // copie partielle retirée ; un dossier cible fourni (vide) est gardé, vide
    if (existed) for (const n of await fsp.readdir(dest)) await fsp.rm(path.join(dest, n), { recursive: true, force: true });
    else await fsp.rm(dest, { recursive: true, force: true });
    if (e.tooBig) return { ok: false, reason: 'trop gros' };
    throw e;
  }
  return { ok: true, dir: dest, files, bytes };
}

module.exports = { allowedPath, guardSettings, prepareVibeDir, within, gitFiles };
