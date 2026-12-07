'use strict';
// Mode party : ce qu'un agent du débat peut lire. Seuls les fichiers sous le dossier du débat, après résolution des
// liens (realpath : un lien ou une jonction qui sort du dossier est refusé), et jamais les fichiers protégés, même
// dans le dossier : .env*, *.pem, *.key, id_*, secrets*, node_modules/, .git/. Claude : hook PreToolUse (guard-hook.js)
// sur Read|Grep|Glob. Vibe n'a pas de hook par chemin : il travaille sur une copie filtrée du dossier (prepareVibeDir).
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const { nodeRunner } = require('../noderunner');

const IS_WIN = process.platform === 'win32';
const HOOK_JS = path.join(__dirname, 'guard-hook.js');
const DENY_DIRS = new Set(['node_modules', '.git']);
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
const winName = s => (IS_WIN ? s.replace(/[. ]+$/, '') || s : s);
const protectedRel = rel => rel.split(/[\\/]+/).filter(Boolean).map(winName).some(s => DENY_DIRS.has(s.toLowerCase()) || DENY_NAME.test(s));

// Chemin réseau ou de périphérique (//hote/partage, \\?\…) : refusé avant tout accès disque (realpath ouvrirait une
// connexion SMB qui envoie l'empreinte NTLM, et un hook trop lent est ignoré par Claude).
const UNC = /^[\\/]{2}/;
// Nom court 8.3 de Windows (KHALIL~1) : seul cas où un chemin hors du dossier sur le papier peut y être en réalité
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

// Copie filtrée du dossier du débat pour Vibe (passée en --workdir) : fichiers autorisés seulement, node_modules/ et
// .git/ jamais parcourus, aucun lien ni jonction suivi (ignorés), copie partielle supprimée si une limite est dépassée.
// Fichier verrouillé ou illisible (antivirus, autre processus) : ignoré, comme s'il n'existait pas.
const SKIP_CODES = new Set(['EACCES', 'EBUSY', 'EPERM']);
const skippable = (fn) => { try { return fn(); } catch (e) { if (SKIP_CODES.has(e.code)) return null; throw e; } };
function prepareVibeDir(root, destDir, { maxBytes = 200 * 1024 * 1024, maxFiles = 20000, copy = fs.copyFileSync } = {}) {
  let real;
  try { real = fs.realpathSync.native(path.resolve(root)); if (!fs.statSync(real).isDirectory()) throw new Error(); } catch { return { ok: false, reason: 'introuvable' }; }
  const dest = path.resolve(destDir), existed = fs.existsSync(dest);
  if (existed && fs.readdirSync(dest).length) throw new Error(`dossier de copie non vide : ${dest}`);
  fs.mkdirSync(dest, { recursive: true });
  const destReal = norm(fs.realpathSync.native(dest));
  let files = 0, bytes = 0;
  const walk = (dir) => {
    for (const e of skippable(() => fs.readdirSync(dir, { withFileTypes: true })) || []) {
      const src = path.join(dir, e.name);
      if (e.isSymbolicLink() || DENY_DIRS.has(winName(e.name).toLowerCase())) continue;
      const st = skippable(() => fs.lstatSync(src)); // jonctions Windows : isSymbolicLink() vrai aussi via lstat
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (norm(src) !== destReal && allowedPath(real, src)) walk(src); continue; }
      if (!st.isFile() || !allowedPath(real, src)) continue;
      if (++files > maxFiles || (bytes += st.size) > maxBytes) throw Object.assign(new Error('trop gros'), { tooBig: true });
      const to = path.join(dest, path.relative(real, src));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (skippable(() => { copy(src, to); return true; }) === null) { files--; bytes -= st.size; }
    }
  };
  try { walk(real); } catch (e) {
    // copie partielle retirée ; un dossier cible fourni (vide) est gardé, vide
    if (existed) for (const n of fs.readdirSync(dest)) fs.rmSync(path.join(dest, n), { recursive: true, force: true });
    else fs.rmSync(dest, { recursive: true, force: true });
    if (e.tooBig) return { ok: false, reason: 'trop gros' };
    throw e;
  }
  return { ok: true, dir: dest, files, bytes };
}

module.exports = { allowedPath, guardSettings, prepareVibeDir, within };
