'use strict';
// Commande qui lance un script avec Node, pour les hooks et la ligne d'état de Claude. Chemin absolu de node : le PATH
// d'un service (launchd, tâche planifiée) ne le contient pas forcément. Barres obliques : valables pour le shell des
// hooks sous Windows (bash ou cmd) comme sous macOS. Les arguments ajoutés après la commande sont transmis au script.
// Dans l'application (Electron lancé en mode Node), l'exécutable n'est pas « node » : il faut ELECTRON_RUN_AS_NODE=1,
// qu'on ne laisse pas fuiter dans l'environnement de claude (il casserait les applications Electron lancées depuis
// une session, ex. `code`). Un petit lanceur le pose pour le script seul.
const fs = require('fs');
const path = require('path');

const IS_WIN = process.platform === 'win32';
const fwd = p => p.replace(/\\/g, '/');

// Node du système (stablePath : chemin réel des dossiers temporaires de fnm)
function systemNode() {
  const { which, stablePath } = require('./config');
  return stablePath(which(IS_WIN ? 'node.exe' : 'node')) || null;
}

// js : chemin absolu du script ; dataDir : dossier du lanceur ; electron / sysNode / execPath / rename : injectables (tests)
function nodeRunner(js, { dataDir, electron = !!process.versions.electron, sysNode, execPath = process.execPath, rename = fs.renameSync } = {}) {
  if (!electron) return `"${fwd(execPath)}" "${fwd(js)}"`;
  // Node du système s'il est installé : démarre bien plus vite qu'Electron (un hook par action de Claude).
  const node = sysNode === undefined ? systemNode() : sysNode;
  if (node) return `"${fwd(node)}" "${fwd(js)}"`;
  const file = path.join(dataDir, path.basename(js, '.js') + (IS_WIN ? '.cmd' : '.sh'));
  const body = IS_WIN
    ? `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${execPath}" "${js}" %*\r\n`
    : `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${execPath}" "${js}" "$@"\n`;
  // écriture puis renommage : un hook lancé pendant la réécriture ne lit jamais un lanceur partiel. Renommage refusé
  // (Windows : lanceur ouvert par un hook en cours, antivirus) → écriture directe ; échec complet → journal, jamais
  // d'exception (appelé au chargement du serveur : CSM doit démarrer ; un lanceur d'une version précédente peut rester).
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    try {
      fs.writeFileSync(tmp, body, { mode: 0o700 });
      rename(tmp, file);
    } catch {
      try { fs.rmSync(tmp, { force: true }); } catch { /* rien à retirer */ }
      fs.writeFileSync(file, body, { mode: 0o700 });
    }
  } catch (e) { console.error(`lanceur Node ${file} impossible à écrire : ${e.message}`); }
  return `"${fwd(file)}"`;
}

module.exports = { nodeRunner };
