'use strict';
// Mode party : hook PreToolUse de Claude (Read|Grep|Glob), lancé par `node guard-hook.js <dossier du débat>`.
// Entrée : JSON sur stdin (tool_name, tool_input.file_path / path / pattern). Refus : JSON hookSpecificOutput sur stdout
// (code 0) ; autorisation : aucune sortie. Entrée illisible ou dossier absent : refus (échec fermé).
const path = require('path');
const { allowedPath, realish, inside } = require('./guard');

const DENY = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'hors du dossier du débat ou fichier protégé' } };
const GLOB_CHAR = /[*?[\]{}]/;

// Glob : le motif seul ne porte pas de chemin, sauf s'il est absolu ou remonte (..) : sa partie fixe (avant le premier
// caractère joker) doit rester dans le dossier ; un « .. » après un joker est refusé d'office.
function globOk(root, base, pattern) {
  if (process.platform !== 'win32' && String(pattern).includes('\\')) return false; // POSIX : « \ » échappe (.\./ = ../)
  const segs = String(pattern).split(/[\\/]+/);
  const first = segs.findIndex(s => GLOB_CHAR.test(s));
  const fixed = first < 0 ? segs : segs.slice(0, first);
  if (first >= 0 && segs.slice(first).includes('..')) return false;
  if (!path.isAbsolute(pattern) && !fixed.includes('..')) return true;
  const prefix = path.isAbsolute(pattern) ? path.resolve(fixed.join('/') || '/') : path.resolve(base, ...fixed);
  return inside(realish(path.resolve(root)), realish(prefix)) !== null;
}

function decide(root, input) {
  if (!root || !input || typeof input !== 'object') return false;
  const t = input.tool_input || {}, name = input.tool_name;
  // dossier de travail de la session (base de Grep / Glob sans path) : doit être dans le dossier du débat
  if (input.cwd != null && (typeof input.cwd !== 'string' || inside(realish(path.resolve(root)), realish(path.resolve(input.cwd))) === null)) return false;
  if (name === 'Read') return typeof t.file_path === 'string' && allowedPath(root, t.file_path);
  const hasPath = t.path != null && t.path !== '';
  if (hasPath && !allowedPath(root, String(t.path))) return false;
  if (name === 'Glob' && t.pattern != null) return globOk(root, hasPath ? path.resolve(root, String(t.path)) : root, t.pattern);
  return name === 'Grep' || name === 'Glob';
}

// Claude Code ne bloque pas sur un code de sortie ≠ 0 (≠ 2) : toute erreur inattendue répond aussi par un refus
const refuse = () => { process.stdout.write(JSON.stringify(DENY)); process.exitCode = 0; };
process.on('uncaughtException', refuse);
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { buf += d; });
process.stdin.on('end', () => {
  let ok = false;
  try { ok = decide(process.argv[2] || process.env.CSM_PARTY_ROOT, JSON.parse(buf)); } catch { /* refus ci-dessous */ }
  if (!ok) refuse();
});
