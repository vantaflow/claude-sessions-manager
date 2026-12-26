// plugin/memoire/memoire.js : un seul fichier, tiré de plugin/memoire/src et de lib/memai (le plugin s'installe sans npm)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), { buildSync } = createRequire(root + 'sync-worker/package.json')('esbuild');
export const build = () => buildSync({ absWorkingDir: root, entryPoints: ['plugin/memoire/src/memoire.js'], bundle: true, platform: 'node', target: 'node20', format: 'cjs', write: false, charset: 'utf8', legalComments: 'none', banner: { js: '// Fichier produit par « npm run memoire-plugin » : modifier plugin/memoire/src' } }).outputFiles[0].text;
if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(root + 'plugin/memoire/memoire.js', build());
