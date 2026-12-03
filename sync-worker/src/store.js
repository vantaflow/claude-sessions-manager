// Stockage des morceaux chiffrés (conversations, configuration, mémoires, coffre), interchangeable :
//  - "do" (par défaut) : la base SQLite du Durable Object de l'espace (Hub). Inclus dans l'offre Workers gratuite,
//    sans moyen de paiement : au-delà des limites, l'écriture échoue, rien n'est facturé. Limites gratuites :
//    1 Go par espace (par objet), 5 Go au total.
//  - "s3" (plan de secours) : tout stockage compatible S3, par exemple Backblaze B2 (10 Go gratuits). Variables
//    S3_ENDPOINT (https://s3.<région>.backblazeb2.com), S3_BUCKET, S3_REGION ; secrets S3_KEY_ID et S3_SECRET.
//  - "r2" : Cloudflare R2 (binding BUCKET). Demande un moyen de paiement, facturé au-delà de l'offre gratuite.
// Choix : variable STORE (wrangler.toml). Changer de stockage = nouveau départ : incrémenter STORE_EPOCH ; les apps
// (3.84.3+) voient la nouvelle époque dans GET /transcripts et renvoient tout ce qu'elles ont.
// Le serveur ne lit jamais ces morceaux : ils sont chiffrés par l'app avant l'envoi.
import { AwsClient } from 'aws4fetch';

const GiB = 1024 ** 3, MiB = 1024 ** 2;
// place par espace et au total, sous les limites gratuites de chaque stockage
export const LIMITS = {
  do: { space: 900 * MiB, total: 4.5 * GiB },
  s3: { space: 1 * GiB, total: 9 * GiB },
  r2: { space: 1 * GiB, total: 8 * GiB },
};

export function storeKind(env) {
  const k = String(env.STORE || '').toLowerCase();
  if (k === 's3' || k === 'r2' || k === 'do') return k;
  return env.HUB ? 'do' : 'r2';
}

// key = <space>/<uid>/<ver>/<n>
const spaceOfKey = k => k.slice(0, k.indexOf('/'));

export function store(env) {
  const kind = storeKind(env);
  if (kind === 'do') return doStore(env);
  if (kind === 's3') return s3Store(env);
  return r2Store(env);
}

// ---------------------------------------------------------------- Durable Object (Hub de l'espace)
function doStore(env) {
  const hub = space => env.HUB.get(env.HUB.idFromName(space));
  const call = async (space, path, init) => {
    const r = await hub(space).fetch('https://hub/blob/' + path, init);
    if (!r.ok && r.status !== 404) throw new Error(`stockage : ${r.status} ${await r.text().catch(() => '')}`.trim());
    return r;
  };
  return {
    kind: 'do',
    async get(key) {
      const r = await call(spaceOfKey(key), 'get?k=' + encodeURIComponent(key));
      return r.status === 404 ? null : r.arrayBuffer();
    },
    async put(key, body) { await call(spaceOfKey(key), 'put?k=' + encodeURIComponent(key), { method: 'PUT', body }); },
    async del(keys) {
      const by = new Map();
      for (const k of keys) { const s = spaceOfKey(k); (by.get(s) || by.set(s, []).get(s)).push(k); }
      for (const [s, ks] of by) await call(s, 'del', { method: 'POST', body: JSON.stringify(ks) });
    },
    async clear(space) { await call(space, 'clear', { method: 'POST' }); },
  };
}

// Côté Durable Object : table « blobs » dans sa base SQLite (appelée par Hub.fetch pour /blob/*)
export function blobHandler(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS blobs (k TEXT PRIMARY KEY, v BLOB NOT NULL)');
  return async (req, url) => {
    const op = url.pathname.slice('/blob/'.length), k = url.searchParams.get('k') || '';
    if (op === 'get') {
      const row = sql.exec('SELECT v FROM blobs WHERE k = ?', k).toArray()[0];
      return row ? new Response(row.v, { headers: { 'content-type': 'application/octet-stream' } }) : new Response('not found', { status: 404 });
    }
    if (op === 'put' && req.method === 'PUT') {
      sql.exec('INSERT OR REPLACE INTO blobs (k, v) VALUES (?, ?)', k, await req.arrayBuffer());
      return new Response('ok');
    }
    if (op === 'del' && req.method === 'POST') {
      for (const key of (await req.json()) || []) sql.exec('DELETE FROM blobs WHERE k = ?', String(key));
      return new Response('ok');
    }
    if (op === 'clear' && req.method === 'POST') { sql.exec('DELETE FROM blobs'); return new Response('ok'); }
    return new Response('bad request', { status: 400 });
  };
}

// ---------------------------------------------------------------- S3 compatible (Backblaze B2, MinIO…)
function s3Store(env) {
  const aws = new AwsClient({ accessKeyId: env.S3_KEY_ID || '', secretAccessKey: env.S3_SECRET || '', service: 's3', region: env.S3_REGION || 'auto' });
  let endpoint = String(env.S3_ENDPOINT || '');
  while (endpoint.endsWith('/')) endpoint = endpoint.slice(0, -1);
  const base = `${endpoint}/${env.S3_BUCKET}`;
  const url = key => `${base}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const check = async (r, what) => { if (!r.ok) throw new Error(`stockage S3 (${what}) : ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`.trim()); return r; };
  const xmlEsc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const del = async keys => {
    // suppression groupée (1000 clés au plus par requête) : Content-MD5 exigé par la norme S3
    for (let i = 0; i < keys.length; i += 1000) {
      const body = '<?xml version="1.0" encoding="UTF-8"?><Delete><Quiet>true</Quiet>'
        + keys.slice(i, i + 1000).map(k => `<Object><Key>${xmlEsc(k)}</Key></Object>`).join('') + '</Delete>';
      const md5 = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('MD5', new TextEncoder().encode(body)))));
      await check(await aws.fetch(`${base}?delete`, { method: 'POST', body, headers: { 'content-type': 'application/xml', 'content-md5': md5 } }), 'suppression');
    }
  };
  return {
    kind: 's3',
    async get(key) {
      const r = await aws.fetch(url(key));
      if (r.status === 404) return null;
      return (await check(r, 'lecture')).arrayBuffer();
    },
    async put(key, body) { await check(await aws.fetch(url(key), { method: 'PUT', body }), 'écriture'); },
    del,
    async clear(space) {
      let token = '';
      do {
        const q = new URLSearchParams({ 'list-type': '2', prefix: space + '/', 'max-keys': '1000' });
        if (token) q.set('continuation-token', token);
        const xml = await (await check(await aws.fetch(`${base}?${q}`), 'liste')).text();
        const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map(m => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
        if (keys.length) await del(keys);
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/) || [])[1] || '' : '';
      } while (token);
    },
  };
}

// ---------------------------------------------------------------- Cloudflare R2
function r2Store(env) {
  return {
    kind: 'r2',
    async get(key) { const o = await env.BUCKET.get(key); return o ? o.arrayBuffer() : null; },
    async put(key, body) { await env.BUCKET.put(key, body); },
    async del(keys) { for (let i = 0; i < keys.length; i += 1000) await env.BUCKET.delete(keys.slice(i, i + 1000)); },
    async clear(space) {
      let cursor;
      do {
        const page = await env.BUCKET.list({ prefix: space + '/', cursor, limit: 1000 });
        if (page.objects.length) await env.BUCKET.delete(page.objects.map(o => o.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    },
  };
}
