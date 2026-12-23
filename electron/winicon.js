'use strict';
// Icône de l'application sous Windows, rangée hors du dossier du programme. Une mise à jour retire puis remet le programme : si
// l'explorateur relit l'icône à ce moment-là, il garde une page blanche (bureau, menu Démarrer, barre des tâches). Les
// raccourcis de l'application visent donc une copie dans les données, que l'installeur ne touche pas ; son nom suit son
// contenu, ce qui fait aussi relire une icône déjà mémorisée blanche.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LINK = /^(Kalyxo|Claude) Sessions( \(\d+\))?\.lnk$/i;

function stableIcon(source, dataDir) {
  const body = fs.readFileSync(source), name = `kalyxo-${crypto.createHash('sha256').update(body).digest('hex').slice(0, 10)}.ico`;
  const dir = path.join(dataDir, 'icons'), file = path.join(dir, name);
  let same = false; try { same = fs.readFileSync(file).equals(body); } catch { }
  if (!same) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, body); }
  return file;
}

// dossiers où Windows range les raccourcis de l'application, épingles comprises
function linkDirs(desktop, appData) {
  const pinned = path.join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned');
  return [desktop, path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(pinned, 'TaskBar'), path.join(pinned, 'StartMenu')];
}

// Raccourcis de CE programme seulement (cible identique) ; rend ceux qui ont été corrigés
function repairLinks({ shell, dirs, exe, icon, appId, log = () => { } }) {
  const done = [];
  for (const dir of dirs) {
    let names = []; try { names = fs.readdirSync(dir).filter(n => LINK.test(n)); } catch { continue; }
    for (const n of names) {
      const file = path.join(dir, n);
      try {
        const l = shell.readShortcutLink(file);
        if (String(l.target).toLowerCase() !== exe.toLowerCase()) continue;
        if (String(l.icon).toLowerCase() === icon.toLowerCase() && l.appUserModelId === appId) continue;
        if (shell.writeShortcutLink(file, 'update', { target: l.target, icon, iconIndex: 0, appUserModelId: appId })) done.push(file);
        else log(`raccourci non corrigé : ${n}`);
      } catch (e) { log(`raccourci illisible : ${n} (${e.message})`); }
    }
  }
  return done;
}

module.exports = { stableIcon, linkDirs, repairLinks };
