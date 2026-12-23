'use strict';
// Marqueur d'un effacement en cours (lib/wipe.js) : écrit avant de commencer, effacé en dernier. Une coupure, une extinction
// ou un plantage au milieu : le démarrage suivant le trouve et reprend, sans rien synchroniser ni relancer.
// Il ne contient aucun secret ni chemin : ce qu'il faut effacer, où en est l'effacement, et la preuve à usage unique du compte rendu
// (elle ne donne accès à rien d'autre). Lu aussi par l'app (electron/main.js).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILE = 'wipe-pending.json', REPORT = 'wipe-report.json', RESULT = 'wipe-result.json', PROFILE = 'wipe-profile';
// jamais balayés avec les données : programme RTK, marqueur, compte rendu à renvoyer, résultat à montrer, profil de fenêtre à vider
const KEEP = ['bin', FILE, REPORT, RESULT, PROFILE];
const PARTS = ['share', 'account', 'claude', 'uninstall'];

function read(DATA) {
  // illisible (fichier verrouillé, disque en erreur) : on ne sait pas quoi effacer, donc rien ; rien ne se synchronise non plus
  let raw; try { raw = fs.readFileSync(path.join(DATA, FILE), 'utf8'); } catch (e) { return e.code === 'ENOENT' ? null : { reason: 'local', parts: {}, unreadable: true }; }
  try {
    const m = JSON.parse(raw);
    return { ...m, reason: m.reason === 'remote' ? 'remote' : 'local', verified: m.reason === 'remote' && m.verified === true, parts: Object.fromEntries(PARTS.map(k => [k, m.parts?.[k] === true])) };
  } catch { return { reason: 'local', parts: {}, damaged: true }; } // abîmé : l'effacement reprend, données de Kalyxo seulement
}
// écriture complète ou rien, forcée sur le disque : elle doit survivre à une coupure de courant
function write(DATA, m) {
  const f = path.join(DATA, FILE), fd = fs.openSync(f + '.tmp', 'w', 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(m)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(f + '.tmp', f);
}
// Le marqueur vaut-il encore pour tout ce qu'il demande ? '' : oui ; sinon la raison, code d'échec montré à l'utilisateur.
// - 'reinstalled' : Kalyxo réinstallé depuis (app : empreinte du fichier installé, notée au début, sans horloge) : ordinateur vendu,
//   réutilisé. Aucune mise à jour de Kalyxo ne se fait tant que le marqueur existe (electron/updater.js) ;
// - 'scope-reduced' : effacement demandé sur place il y a plus de 72 h. Jamais pour un ordre à distance vérifié : une machine volée
//   reste éteinte des semaines, et son horloge se recule.
const MAX_AGE = 72 * 3600e3;
const stale = (m, { now = Date.now(), app = '' } = {}) => {
  if (!m.app || m.app !== app) return 'reinstalled';
  return m.verified === true || (Number.isFinite(m.at) && now - m.at <= MAX_AGE && m.at - now <= 24 * 3600e3) ? '' : 'scope-reduced';
};
const installed = root => { try { const s = fs.statSync(path.join(root, 'package.json')); return `${s.ino}-${Math.round(s.ctimeMs)}`; } catch { return ''; } };
// résultat gardé pour être montré une fois : codes d'échec seulement
const result = DATA => { try { const r = JSON.parse(fs.readFileSync(path.join(DATA, RESULT), 'utf8')); return Array.isArray(r?.failed) ? { at: Number(r.at) || 0, failed: r.failed.map(String).slice(0, 40) } : null; } catch { return null; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// désinstallation confiée au programme détaché, et ce programme tourne : Kalyxo doit seulement se fermer. Un numéro de processus
// noté avant le dernier démarrage de l'ordinateur ne compte pas (il peut désigner autre chose)
function leaving(DATA, { isAlive = alive, bootedAt = Date.now() - os.uptime() * 1000 } = {}) {
  const m = read(DATA), h = m?.phase === 'uninstall' ? m.helper : null;
  return !!h && Number.isInteger(h.pid) && h.pid > 1 && h.at > bootedAt && isAlive(h.pid);
}
module.exports = { FILE, REPORT, RESULT, PROFILE, KEEP, PARTS, read, write, stale, installed, result, leaving };
