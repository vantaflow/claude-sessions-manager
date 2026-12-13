'use strict';
// Aperçu de l'application en développement (panneau latéral, 3.113) : les adresses locales que la session affiche
// (« Local: http://localhost:5173/ » de Vite, Next, dotnet run…) sont retenues par session ; l'interface les ouvre
// dans un cadre isolé (sandbox, autre origine que CSM : aucun accès à CSM). Le port de CSM lui-même est ignoré.
// État « joignable » : simple connexion TCP au port, à la demande.
const net = require('net');

const URL_RE = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})(\/[^\s"'<>`)\]]*)?/g;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g; // NOSONAR codes de contrôle du terminal retirés avant la recherche : voulus
const MAX = 8;

function alive(port, ms = 600) {
  return new Promise(resolve => {
    const sock = net.connect({ host: '127.0.0.1', port }, () => { sock.destroy(); resolve(true); });
    sock.setTimeout(ms, () => { sock.destroy(); resolve(false); });
    sock.on('error', () => resolve(false));
  });
}
// adresses trouvées dans un morceau de sortie → [{ port, url }]
function urlsIn(text, ownPort) {
  const out = [];
  for (const m of String(text).replace(ANSI, '').matchAll(URL_RE)) {
    const port = Number(m[1]);
    if (!port || port === Number(ownPort) || port > 65535) continue;
    const pathPart = (m[2] || '/').replace(/[.,;:]+$/, '');
    out.push({ port, url: `http://localhost:${port}${pathPart}` });
  }
  return out;
}

module.exports = function (ctx) {
  const { route, json, sessions, PORT } = ctx;
  const seen = new Map(); // session → Map(port → { url, at })
  const tails = new Map(); // session → fin du morceau précédent (adresse coupée entre deux morceaux)
  ctx.on?.('data', (s, d) => {
    const prev = tails.get(s.id) || '', text = prev + d;
    tails.set(s.id, text.slice(-200));
    const found = urlsIn(text, PORT);
    if (!found.length) return;
    const m = seen.get(s.id) || seen.set(s.id, new Map()).get(s.id);
    let added = false;
    for (const f of found) { if (!m.has(f.port)) added = true; m.set(f.port, { url: f.url, at: Date.now() }); }
    while (m.size > MAX) m.delete(m.keys().next().value);
    if (added) ctx.broadcast?.({ t: 'preview', id: s.id });
  });
  ctx.on?.('removed', s => { seen.delete(s.id); tails.delete(s.id); });

  route('GET', /^\/api\/sessions\/(\w+)\/preview$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const list = [...(seen.get(s.id) || new Map()).entries()].map(([port, v]) => ({ port, url: v.url, at: v.at }));
    await Promise.all(list.map(async x => { x.alive = await alive(x.port); }));
    json(res, 200, list.sort((a, b) => Number(b.alive) - Number(a.alive) || b.at - a.at));
  });
};
module.exports.urlsIn = urlsIn;
