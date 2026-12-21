// Lance les tests du Worker deux fois : stockage par défaut (Durable Objects), puis stockage de secours S3.
import { spawnSync } from 'node:child_process';
// tests unitaires (sans wrangler) d'abord : pilote Google Drive, faux Google, configuration, schéma
{
  console.log('\n=== tests unitaires ===');
  const r = spawnSync(process.execPath, ['--test', 'test/google-mock.test.js', 'test/gdrive.test.js', 'test/gdrive-config.test.js', 'test/gdrive-schema.test.js'], { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
}
// puis métadonnées sur Turso (faux serveur libSQL, test/turso-mock.mjs) au lieu de D1
for (const [store, db] of [['', ''], ['s3', ''], ['', 'turso']]) {
  console.log(`\n=== stockage : ${store || 'do (par défaut)'}${db ? ', base : ' + db : ''} ===`);
  const r = spawnSync(process.execPath, ['--test', 'test/worker.test.js'], { stdio: 'inherit', env: { ...process.env, CSM_TEST_STORE: store, CSM_TEST_DB: db } });
  if (r.status) process.exit(r.status);
}