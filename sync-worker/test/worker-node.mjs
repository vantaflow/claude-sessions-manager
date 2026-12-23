// Le Worker entier (src/index.js) appelé sans runtime Cloudflare : pages .html et .txt remplacées par du vide, stockage S3
// jamais appelé. Aussi utilisé par test/wipe.test.js (racine), où les dépendances du Worker ne sont pas installées.
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, n) { return s === 'aws4fetch' ? { url: 'data:text/javascript,export class AwsClient { }', shortCircuit: true } : n(s, c); }
export async function load(u, c, n) { return /\\.(html|txt)$/.test(u) ? { format: 'module', source: 'export default ""', shortCircuit: true } : n(u, c); }`));
globalThis.WebSocketRequestResponsePair ??= class { };
export default (await import('../src/index.js')).default;
