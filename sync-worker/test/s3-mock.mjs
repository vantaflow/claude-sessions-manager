// Faux serveur S3 minimal (en mémoire) pour tester le stockage de secours « s3 » du Worker : GET / PUT / DELETE
// d'objets, suppression groupée (POST ?delete, Content-MD5 vérifié) et liste (ListObjectsV2), en adressage par chemin
// (<endpoint>/<bucket>/<clé>). La signature AWS n'est pas vérifiée, seulement sa présence.
import http from 'node:http';
import crypto from 'node:crypto';

export function startS3Mock(bucket) {
  const objects = new Map();
  let requests = 0; // requêtes HTTP reçues (budget de sous-requêtes)
  const server = http.createServer(async (req, res) => {
    requests++;
    const u = new URL(req.url, 'http://x');
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = (code, data = '', type = 'application/xml') => { res.writeHead(code, { 'content-type': type }); res.end(data); };
    if (!String(req.headers.authorization || '').startsWith('AWS4-HMAC-SHA256')) return send(403, '<Error><Code>AccessDenied</Code></Error>');
    const parts = u.pathname.split('/').slice(1);
    if (parts[0] !== bucket) return send(404, '<Error><Code>NoSuchBucket</Code></Error>');
    const key = parts.slice(1).map(decodeURIComponent).join('/');
    if (req.method === 'POST' && u.searchParams.has('delete')) {
      // MD5 imposé par le protocole S3 : l'en-tête Content-MD5 de la suppression groupée est un condensat MD5 (pas un usage de sécurité)
      const md5 = crypto.createHash('md5').update(body).digest('base64');
      if (req.headers['content-md5'] !== md5) return send(400, '<Error><Code>InvalidDigest</Code></Error>');
      for (const m of body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)) objects.delete(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
      return send(200, '<DeleteResult/>');
    }
    if (req.method === 'GET' && !key && u.searchParams.get('list-type') === '2') {
      const prefix = u.searchParams.get('prefix') || '', max = Number(u.searchParams.get('max-keys')) || 1000;
      const all = [...objects.keys()].filter(k => k.startsWith(prefix)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const start = Number(u.searchParams.get('continuation-token') || 0), page = all.slice(start, start + max), more = start + max < all.length;
      return send(200, `<ListBucketResult>${page.map(k => `<Contents><Key>${k}</Key></Contents>`).join('')}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + max}</NextContinuationToken>` : ''}</ListBucketResult>`);
    }
    if (req.method === 'PUT' && key) { objects.set(key, body); return send(200); }
    if (req.method === 'GET' && key) return objects.has(key) ? send(200, objects.get(key), 'application/octet-stream') : send(404, '<Error><Code>NoSuchKey</Code></Error>');
    if (req.method === 'DELETE' && key) { objects.delete(key); return send(204); }
    send(400, '<Error><Code>BadRequest</Code></Error>');
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ port: server.address().port, objects, requests: () => requests, close: () => server.close() })));
}
