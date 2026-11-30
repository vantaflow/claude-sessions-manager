// Lance les tests du Worker deux fois : stockage par défaut (Durable Objects), puis stockage de secours S3.
import { spawnSync } from 'node:child_process';
for (const store of ['', 's3']) {
  console.log(`\n=== stockage : ${store || 'do (par défaut)'} ===`);
  const r = spawnSync(process.execPath, ['--test', 'test/worker.test.js'], { stdio: 'inherit', env: { ...process.env, CSM_TEST_STORE: store } });
  if (r.status) process.exit(r.status);
}