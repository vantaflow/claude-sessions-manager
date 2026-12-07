'use strict';
// Mode party : hook PreToolUse de Claude (Read|Grep|Glob), lancé par `node guard-hook.js <dossier du débat>`.
// Entrée : JSON sur stdin (tool_name, tool_input.file_path / path / pattern). Refus : JSON hookSpecificOutput sur stdout
// (code 0) ; autorisation : aucune sortie. Entrée illisible ou dossier absent : refus (échec fermé).
const path = require('path');
const { allowedPath, within } = require('./guard');

const DENY = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'hors du dossier du débat ou fichier protégé' } };
const GLOB_CHAR = /[*?[\]{}]/;

// Glob : le motif seul ne porte pas de chemin, sauf s'il est absolu. « .. » refusé partout, même caché dans des
// accolades ou un extglob ({..,x}, @(..)). Motif absolu : partie fixe (avant le premier joker) vérifiée d'abord sur le
// chemin brut, sans accès disque (within : UNC refusé d'office, realpath seulement pour un nom court 8.3 local).
function globOk(root, pattern) {
  pattern = String(pattern);
  if (pattern.includes('..')) return false;
  if (pattern.startsWith('~')) return false; // ~/… ou ~autre/… : dossier personnel, développé par certains globs
  if (process.platform !== 'win32' && pattern.includes('\\')) return false; // POSIX : « \ » échappe (.\./ = ../)
  if (/^[A-Za-z]:(?![\\/])/.test(pattern)) return false; // Windows : D:src/* = dossier courant du lecteur D, hors racine
  if (!path.isAbsolute(pattern)) return true;
  if (/^[\\/]{2}/.test(pattern)) return false; // UNC, \\?\ : jamais
  const segs = pattern.split(/[\\/]+/);
  const first = segs.findIndex(s => GLOB_CHAR.test(s));
  let fixed = first < 0 ? pattern : segs.slice(0, first).join('/') || '/';
  if (/^[A-Za-z]:$/.test(fixed)) fixed += '/'; // « C: » seul = dossier courant du lecteur : racine du lecteur voulue
  return within(path.resolve(root), path.resolve(fixed)) !== null;
}

function decide(root, input) {
  if (!root || !input || typeof input !== 'object') return false;
  const t = input.tool_input || {}, name = input.tool_name;
  // dossier de travail de la session (base de Grep / Glob sans path) : doit être dans le dossier du débat
  if (input.cwd != null && (typeof input.cwd !== 'string' || within(path.resolve(root), path.resolve(input.cwd)) === null)) return false;
  if (name === 'Read') return typeof t.file_path === 'string' && allowedPath(root, t.file_path);
  const hasPath = t.path != null && t.path !== '';
  if (hasPath && (!allowedPath(root, String(t.path)) || (name === 'Glob' && String(t.path).includes('..')))) return false;
  if (name === 'Glob' && t.pattern != null) return globOk(root, t.pattern);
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
