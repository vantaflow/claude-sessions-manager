// Serveur auto-hébergé sans « wrangler dev » : le même Worker, le même moteur (workerd, par Miniflare) et les mêmes fichiers de
// données, sans l'outil de développement autour (mandataire, surveillance des fichiers, journal de chaque requête).
//   node serve.mjs <config.json>
// config.json : { "data": dossier de --persist-to, "port": 8787, "host": "127.0.0.1", "db": database_id de wrangler.toml, "date":
//   compatibility_date, "vars": { STORE, STORE_EPOCH… } } ; secrets dans .dev.vars, à côté de ce fichier, comme avec wrangler.
// GET /__scheduled?cron=… déclenche la minuterie, comme « wrangler dev --test-scheduled » : à fermer dans le serveur web (README).
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const DIR = path.dirname(fileURLToPath(import.meta.url));
// chemin choisi par la personne qui installe le serveur (unité systemd), jamais par une requête : pas de traversée possible depuis le réseau
const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const k of ['data', 'port', 'db', 'date']) if (!cfg[k]) throw new Error(`réglage manquant : ${k}`);
const secrets = path.join(DIR, '.dev.vars');
const bindings = { ...cfg.vars, ...(fs.existsSync(secrets) ? parseEnv(fs.readFileSync(secrets, 'utf8')) : {}) };

const ENTRY = `import worker from './src/index.js';
export * from './src/index.js';
export default { ...worker, async fetch(req, env, ctx) {
  const url = new URL(req.url);
  if (url.pathname !== '/__scheduled') return worker.fetch(req, env, ctx);
  await worker.scheduled({ cron: url.searchParams.get('cron') || '', scheduledTime: Date.now() }, env, ctx);
  return new Response('Ran scheduled event');
} };`;
const built = buildSync({
  stdin: { contents: ENTRY, resolveDir: DIR, sourcefile: 'serve-entry.js', loader: 'js' }, bundle: true, write: false, format: 'esm', target: 'es2024', platform: 'neutral', mainFields: ['module', 'main'],
  conditions: ['workerd', 'worker', 'browser'], external: ['cloudflare:*', 'node:*'], loader: { '.html': 'text', '.txt': 'text' }, logLevel: 'warning',
});
const mf = new Miniflare(convertV4MiniflareOptions({
  name: 'csm-sync', host: cfg.host || '127.0.0.1', port: Number(cfg.port), modules: [{ type: 'ESModule', path: 'index.js', contents: built.outputFiles[0].text }], compatibilityDate: cfg.date,
  d1Databases: { DB: cfg.db }, durableObjects: { HUB: { className: 'Hub', useSQLite: true }, SALON: { className: 'Salon', useSQLite: true } },
  resourcePersistencePath: path.join(cfg.data, 'v3'), bindings, logRequests: false, telemetry: { enabled: false },
}));
await mf.ready;
console.log('serveur de synchro prêt');
let ending = false;
// à la place de l'arrêt immédiat de Miniflare : bases refermées d'abord
for (const s of ['SIGTERM', 'SIGINT']) process.removeAllListeners(s).on(s, () => { if (ending) return; ending = true; mf.dispose().then(() => process.exit(0), () => process.exit(1)); });
