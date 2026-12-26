// Lance les tests unitaires (sans wrangler), l'essai mémoire D-17 (Worker d'essai, test/memory-probe/), puis les tests du Worker quatre fois : stockage par défaut (Durable
// Objects), stockage de secours S3, métadonnées sur Turso (faux serveur libSQL, test/turso-mock.mjs) au lieu de D1, et
// passage « gdrive » (S3 + Turso + faux Google, test/google-mock.mjs : copie Google Drive configurée), et passage
// « memory » (vrai service mémoire local, MEMORY_URL et MEMORY_SECRET factices : mémoire IA lisible par le serveur).
import { spawnSync } from 'node:child_process';
// sur GitHub, la raison de chaque échec devient une annotation (test/tools/annonce.js, à la racine)
const SAY = ['--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=../test/tools/annonce.js', '--test-reporter-destination=stdout'];
{
  console.log('\n=== tests unitaires ===');
  const r = spawnSync(process.execPath, ['--test', ...SAY, 'test/google-mock.test.js', 'test/gdrive.test.js', 'test/gdrive-config.test.js', 'test/gdrive-schema.test.js', 'test/mirror.test.js', 'test/account-page.test.js', 'test/serve.test.js', 'test/memory-schema.test.js', 'test/memory-sign.test.js', 'test/memory-routes.test.js', 'test/memory-purge.test.js', 'test/memory-mcp.test.js', 'test/memory-hub.test.js', 'test/oauth.test.js', 'test/oauth-page.test.js', 'test/limits.test.js', 'test/devices.test.js', 'test/signup.test.js', 'test/billing.test.js', 'test/security-schema.test.js', 'test/turso-statements.test.js'], { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
}
{
  // entrée du propriétaire, propositions à approuver, et fichier du plugin « mémoire » (fait avec esbuild, installé seulement ici)
  const r = spawnSync(process.execPath, ['--test', ...SAY, '--test-force-exit', 'test/owner-entry.test.js', 'test/approve.test.js', '../test/memoireplugin.test.js'], { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
}
{
  // essai D-17 (mémoire IA centralisée) : Worker d'essai sous wrangler dev → service mémoire sur 127.0.0.1, MCP distant
  console.log('\n=== essai mémoire (D-17) ===');
  const r = spawnSync(process.execPath, ['--test', ...SAY, 'test/memory-probe.test.js'], { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
}
// contrôle d'accès (3.128.0) : machines, coupures, codes retirés, place, backoffice ; D1 avec mot de passe, puis Turso au code seul
for (const env of [{}, { CSM_TEST_DB: 'turso', CSM_TEST_CODE_SEUL: '1' }]) {
  console.log(`\n=== contrôle d'accès${env.CSM_TEST_DB ? ' (Turso, code TOTP seul)' : ''} ===`);
  const r = spawnSync(process.execPath, ['--test', ...SAY, 'test/security.test.js'], { stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status) process.exit(r.status);
}
// serveur privé (3.129.0) : invitations et machines à approuver, D1 puis Turso
for (const db of ['', 'turso']) {
  console.log(`\n=== serveur privé${db ? ' (Turso)' : ''} ===`);
  const r = spawnSync(process.execPath, ['--test', ...SAY, 'test/signup-live.test.js'], { stdio: 'inherit', env: { ...process.env, CSM_TEST_DB: db } });
  if (r.status) process.exit(r.status);
}
for (const [store, db, extra] of [['', '', ''], ['s3', '', ''], ['', 'turso', ''], ['s3', 'turso', 'gdrive'], ['', '', 'memory']]) {
  const name = extra === 'gdrive' ? 'gdrive (S3 + Turso + faux Google)' : extra === 'memory' ? 'memory (service mémoire local)' : (store || 'do (par défaut)') + (db ? ', base : ' + db : '');
  console.log(`\n=== stockage : ${name} ===`);
  const r = spawnSync(process.execPath, ['--test', ...SAY, 'test/worker.test.js'], { stdio: 'inherit', env: { ...process.env, CSM_TEST_STORE: store, CSM_TEST_DB: db, CSM_TEST_GDRIVE: extra === 'gdrive' ? '1' : '', CSM_TEST_MEMORY: extra === 'memory' ? '1' : '' } });
  if (r.status) process.exit(r.status);
}
