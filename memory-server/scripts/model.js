'use strict';
// Pose le modèle de la recherche par le sens dans <MEMORY_DATA>/model (au déploiement, une fois) : mêmes fichiers,
// même version figée et mêmes empreintes SHA-256 que l'app (lib/memai/semantic.js), réduit à 128 Mo. Le service ne
// télécharge jamais rien lui-même : sans modèle, il cherche par mots seulement.
//   npm run model            (dans memory-server/, sous le compte du service)
const path = require('path');
const semantic = require('../../lib/memai/semantic');

process.umask(0o077);
const dir = path.join(path.resolve(process.env.MEMORY_DATA || path.join(__dirname, '..', 'data')), 'model');
const m = semantic.model({ dir, download: true, log: l => console.log(l) });
if (m.ready()) { console.log(`[mémoire] modèle déjà présent : ${dir}`); process.exit(0); }
console.log(`[mémoire] téléchargement du modèle (512 Mo, réduit à 128 Mo) dans ${dir}…`);
m.prepare().then(ok => {
  m.stop();
  if (!ok) { console.error(`[mémoire] modèle non installé : ${m.state().error}`); process.exit(1); }
  console.log('[mémoire] modèle prêt ; redémarrer le service pour l’utiliser');
});
