'use strict';
// Outils de processus partagés (sans dépendance à une fonctionnalité) : arrêt d'un arbre de processus, environnement
// réduit à une liste de variables. Utilisés par le mode party (lib/party/adapters.js) et par l'environnement détecté
// (lib/envintel.js), chacun avec sa propre liste de variables gardées.
const path = require('node:path');
const { execFile } = require('node:child_process');

const IS_WIN = process.platform === 'win32';
const SYS32 = path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32');

// processus et enfants : taskkill /T /F sous Windows (code 128 = déjà sorti, compté comme réussi), groupe ailleurs
function killTree(child) {
  if (!child?.pid) return;
  if (IS_WIN) execFile(path.join(SYS32, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* déjà sorti */ } } }
}
// environnement réduit aux variables de `keep` (noms en majuscules, comparés sans casse)
function pickEnv(base, keep) {
  const env = {};
  for (const [k, v] of Object.entries(base || {})) if (v != null && keep.has(k.toUpperCase())) env[k] = v;
  return env;
}

module.exports = { killTree, pickEnv };
