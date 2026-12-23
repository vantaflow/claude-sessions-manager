'use strict';
// Faux outils de l'effacement (lib/wipe.js, CSM_WIPE_DEPS) : ni claude, ni trousseau, ni désinstalleur, ni arrêt de
// processus. Appels notés dans CSM_WIPE_LOG ; CSM_WIPE_LOG + '.json' règle les réponses : { crash: étape où le serveur meurt
// comme à une coupure de courant, slow: durée de la déconnexion (ms), app: réponse d'inspect }.
const fs = require('fs');
const LOG = process.env.CSM_WIPE_LOG;
const plan = () => { try { return JSON.parse(fs.readFileSync(LOG + '.json', 'utf8')); } catch { return {}; } };
const note = (what, arg) => {
  fs.appendFileSync(LOG, JSON.stringify([what, arg]) + '\n');
  if (plan().crash === what) { fs.writeFileSync(LOG + '.json', JSON.stringify({ ...plan(), crash: '' })); process.kill(process.pid, 'SIGKILL'); }
};
module.exports = {
  ownTmp: process.env.CSM_WIPE_OWNTMP === '1', // dossier temporaire du serveur testé à lui seul
  snapshot: async () => { note('relevé'); return [{ pid: 1, start: 'x' }]; },
  stopChildren: async before => { note('stop', before.length); return true; },
  logout: async () => { note('logout'); await new Promise(r => setTimeout(r, plan().slow || 0)); },
  keychain: { has: async () => false, purge: async s => { note('keychain', s); return true; } },
  program: async () => { note('programme'); return true; },
  inspect: async () => { note('inspect'); return plan().app || { ok: false, code: 'uninstall-admin' }; },
  profile: async () => { note('profil'); return true; },
  launch: ({ app }) => { note('launch', app.dir); return { pid: process.pid }; },
};
