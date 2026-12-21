// Lance les tests unitaires (sans wrangler), puis les tests du Worker quatre fois : stockage par défaut (Durable
// Objects), stockage de secours S3, métadonnées sur Turso (faux serveur libSQL, test/turso-mock.mjs) au lieu de D1, et
// passage « gdrive » (S3 + Turso + faux Google, test/google-mock.mjs : copie Google Drive configurée).
import { spawnSync } from 'node:child_process';
{
  console.log('\n=== tests unitaires ===');
  const r = spawnSync(process.execPath, ['--test', 'test/google-mock.test.js', 'test/gdrive.test.js', 'test/gdrive-config.test.js', 'test/gdrive-schema.test.js', 'test/mirror.test.js', 'test/account-page.test.js'], { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
}
for (const [store, db, gdrive] of [['', '', ''], ['s3', '', ''], ['', 'turso', ''], ['s3', 'turso', 'gdrive']]) {
  console.log(`\n=== stockage : ${gdrive ? 'gdrive (S3 + Turso + faux Google)' : (store || 'do (par défaut)') + (db ? ', base : ' + db : '')} ===`);
  const r = spawnSync(process.execPath, ['--test', 'test/worker.test.js'], { stdio: 'inherit', env: { ...process.env, CSM_TEST_STORE: store, CSM_TEST_DB: db, CSM_TEST_GDRIVE: gdrive ? '1' : '' } });
  if (r.status) process.exit(r.status);
}
