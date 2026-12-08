'use strict';
// Coffre chargé dans une session déjà lancée (« charger le coffre ») : les variables d'environnement d'un processus en
// cours ne peuvent pas changer. Claude Code lit avant chaque commande Bash le script CLAUDE_ENV_FILE (server.js
// spawnSession), qui lit <DATA>/session-env/<CSM_ID>.sh s'il existe : ce fichier reçoit les variables du coffre de la
// session. PowerShell ne lit pas ce script : <CSM_ID>.ps1, à lire en tête d'une commande (`. 'chemin'`).
//
// Les valeurs sont écrites en clair dans ces fichiers (droits du seul utilisateur), seulement sur demande, et retirés à
// l'arrêt de la session, à son prochain lancement (l'environnement les a alors) et au démarrage du serveur.
const fs = require('fs');
const path = require('path');
const { safeEnvName } = require('../extensions');

const ID = /^[\w-]{1,64}$/;
const sh = v => `'${String(v).replaceAll("'", `'\\''`)}'`;
const ps = v => `'${String(v).replaceAll("'", "''")}'`;

module.exports = function live(DATA) {
  const DIR = path.join(DATA, 'session-env');
  const files = id => ({ sh: path.join(DIR, id + '.sh'), ps1: path.join(DIR, id + '.ps1') });
  const unload = id => {
    if (!ID.test(String(id || ''))) return;
    for (const f of Object.values(files(id))) { try { fs.unlinkSync(f); } catch { } }
  };
  // vars : { NOM: valeur } ; renvoie les chemins écrits et les noms des variables (jamais les valeurs)
  const load = (id, vars) => {
    if (!ID.test(String(id || ''))) throw new Error('session inconnue');
    const list = Object.entries(vars || {}).filter(([k, v]) => safeEnvName(k) && typeof v === 'string' && !/[\r\n\0]/.test(v));
    if (!list.length) { unload(id); return { names: [], ...files(id) }; }
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const f = files(id);
    const write = (file, body) => { fs.writeFileSync(file + '.tmp', body, { mode: 0o600 }); fs.renameSync(file + '.tmp', file); };
    write(f.sh, '# Claude Sessions Manager : coffre chargé dans la session (lib/vault/live.js)\n' + list.map(([k, v]) => `export ${k}=${sh(v)}\n`).join(''));
    write(f.ps1, '# Claude Sessions Manager : coffre chargé dans la session (lib/vault/live.js)\r\n' + list.map(([k, v]) => `$env:${k} = ${ps(v)}\r\n`).join(''));
    return { names: list.map(([k]) => k), ...f };
  };
  // démarrage du serveur : aucune session lancée, rien à garder
  const clear = () => { try { for (const n of fs.readdirSync(DIR)) fs.unlinkSync(path.join(DIR, n)); } catch { } };
  return { DIR, load, unload, clear };
};
