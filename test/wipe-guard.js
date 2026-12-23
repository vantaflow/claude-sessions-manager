'use strict';
// Garde commune des tests qui peuvent supprimer : ils ne démarrent que dans la cage locale (CSM_CAGE) ou en CI, jamais
// avec le vrai dossier personnel, et seulement sous le dossier temporaire du test.
const os = require('os');
const fs = require('fs');
const path = require('path');

const real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const accountHome = () => { try { return os.userInfo().homedir; } catch { return ''; } }; // celui du compte, quelle que soit HOME
const under = (p, dir) => real(p).startsWith(real(dir) + path.sep);
function refuse({ home, targets = [], root, env = process.env }) {
  if (!env.CSM_CAGE && !env.CI) return 'hors de la cage et de la CI';
  if (!root || !under(root, os.tmpdir())) return 'dossier du test hors du dossier temporaire';
  if (!home || real(home) === real(accountHome())) return 'HOME est le vrai dossier personnel';
  for (const p of [home, ...targets]) if (!under(p, root)) return 'cible hors du dossier du test : ' + p;
  return '';
}
function guard(o) { const why = refuse(o); if (why) throw new Error('test d’effacement refusé : ' + why); }
module.exports = { guard, refuse };
