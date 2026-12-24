'use strict';
// Variables réservées aux tests (serveurs simulés, adresses locales admises) : retirées de l'environnement dans
// l'application livrée. Aucun paquet (installeur, app Windows native, npm) ne contient le dossier test/ du dépôt.
const fs = require('fs');
const path = require('path');

const NAMES = ['CSM_EXT_ALLOW_LOCAL', 'CSM_GITHUB_API', 'CSM_AZDO_BASE', 'CSM_SHOP_URL', 'CSM_SHOP_SIGNER', 'CSM_HARDWARE_FILE', 'CSM_WIPE_DEPS', 'CSM_WIPE_NONCE_MS', 'CSM_WIPE_OFFER_MS'];
function dropTestEnv(root, env = process.env) {
  if (!fs.existsSync(path.join(root, 'test'))) for (const n of NAMES) delete env[n];
}
module.exports = { dropTestEnv };
