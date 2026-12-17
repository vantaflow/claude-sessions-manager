// Applique schema.sql (uniquement des CREATE ... IF NOT EXISTS) à la base Turso du Worker.
// TURSO_URL : variable de wrangler.toml (lue ici) ; TURSO_TOKEN : variable d'environnement (secret GitHub en CI).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tursoDb } from '../src/turso.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (fs.readFileSync(path.join(DIR, 'wrangler.toml'), 'utf8').match(/^TURSO_URL\s*=\s*"([^"]+)"/m) || [])[1];
if (!url) { console.log('TURSO_URL absent de wrangler.toml : base D1, rien à faire'); process.exit(0); }
if (!process.env.TURSO_TOKEN) { console.error('TURSO_TOKEN manquant'); process.exit(1); }
await tursoDb({ TURSO_URL: url, TURSO_TOKEN: process.env.TURSO_TOKEN }).exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
console.log('schéma appliqué à Turso');
