'use strict';
// Dossier partagé par défaut : « ~/Kalyxo Drive » (avant la 3.131 : « ~/CSM Partage »). Au premier démarrage, l'ancien dossier est
// renommé d'un coup, jamais copié ni fusionné, et un lien à son ancien nom garde vivants les chemins déjà écrits quelque part.
// Au moindre doute, l'ancien dossier reste en service : les deux noms existent, une session y travaille, fichier ouvert (Windows).
const fs = require('fs');
const path = require('path');
const OLD = 'CSM Partage', NEW = 'Kalyxo Drive';

const look = p => { try { return fs.lstatSync(p); } catch (e) { return e.code === 'ENOENT' ? null : undefined; } }; // undefined : illisible
// notre lien, même si le dossier qu'il désigne a été supprimé à la main
const pointsTo = (link, dir) => { try { return path.resolve(path.dirname(link), fs.readlinkSync(link)).replace(/[\\/]+$/, '') === dir; } catch { return false; } };
const inside = (dir, p) => { const r = path.relative(dir, String(p || '')); return !!p && !r.startsWith('..') && !path.isAbsolute(r); };

// home : dossier personnel ; busy : dossiers de travail des sessions → { dir, moved }
function shareHome(home, busy = []) {
  const old = path.join(home, OLD), neu = path.join(home, NEW), o = look(old), n = look(neu);
  if (o === undefined || n === undefined) return { dir: o === null ? neu : old, moved: false };
  if (!o) return { dir: neu, moved: false };
  if (o.isSymbolicLink()) return { dir: pointsTo(old, neu) ? neu : old, moved: false };
  if (n) return { dir: old, moved: false };
  if (!o.isDirectory() || busy.some(c => inside(old, c))) return { dir: old, moved: false };
  try { fs.renameSync(old, neu); } catch { return { dir: old, moved: false }; } // ouvert ailleurs : nouvel essai au prochain démarrage
  try { fs.symlinkSync(neu, old, 'junction'); } catch { /* sans lien : seuls les anciens chemins écrits à la main ne marchent plus */ }
  return { dir: neu, moved: true };
}
// lien laissé à l'ancien nom, à retirer quand le dossier est effacé (lib/erase.js)
function oldLink(home, share) {
  const old = path.join(home, OLD);
  return share === path.join(home, NEW) && look(old)?.isSymbolicLink() && pointsTo(old, share) ? old : '';
}
module.exports = { shareHome, oldLink, OLD, NEW };
