'use strict';
// Aperçu de l'application en développement (panneau latéral, 3.113) : les adresses locales que la session affiche
// (« Local: http://localhost:5173/ » de Vite, Next, dotnet run…) sont retenues par session ; l'interface les ouvre
// dans un cadre isolé (sandbox, autre origine que CSM : aucun accès à CSM). Le port de CSM lui-même est ignoré.
// État « joignable » : simple connexion TCP au port, à la demande.
const net = require('node:net');

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g; // NOSONAR codes de contrôle du terminal retirés avant la recherche : voulus
const MAX = 8;

function alive(port, ms = 600) {
  return new Promise(resolve => {
    const sock = net.connect({ host: '127.0.0.1', port }, () => { sock.destroy(); resolve(true); });
    sock.setTimeout(ms, () => { sock.destroy(); resolve(false); });
    sock.on('error', () => resolve(false));
  });
}
// adresses trouvées dans un morceau de sortie → [{ port, url }] : « http(s)://hôte local:port/chemin »
const HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'];
const STOP = new Set([' ', '\t', '\n', '\r', '"', "'", '<', '>', '`', ')', ']']);
// adresse commençant à t[i] (après « :// ») → { port, url } ou null
function readUrl(t, i, ownPort) {
  const scheme = t.slice(Math.max(0, i - 5), i);
  if (!scheme.endsWith('http') && !scheme.endsWith('https')) return null;
  let j = i + 3;
  const host = HOSTS.find(h => t.startsWith(h + ':', j));
  if (!host) return null;
  j += host.length + 1;
  let digits = '';
  while (j < t.length && digits.length < 6 && t[j] >= '0' && t[j] <= '9') digits += t[j++];
  const port = Number(digits);
  if (digits.length < 2 || digits.length > 5 || port > 65535 || port === Number(ownPort)) return null;
  let rest = '';
  if (t[j] === '/') while (j < t.length && !STOP.has(t[j])) rest += t[j++];
  while (/[.,;:]$/.test(rest)) rest = rest.slice(0, -1);
  return { port, url: `${scheme.endsWith('https') ? 'https' : 'http'}://localhost:${port}${rest || '/'}` }; // https gardé (IIS Express 443xx…)
}
function urlsIn(text, ownPort) {
  const out = [], t = String(text).replace(ANSI, '');
  for (let i = t.indexOf('://'); i >= 0; i = t.indexOf('://', i + 3)) {
    const u = readUrl(t, i, ownPort);
    if (u) out.push(u);
  }
  return out;
}

module.exports = function preview(ctx) {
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
    for (const f of found) {
      if (!m.has(f.port)) added = true;
      m.set(f.port, { url: f.url, at: Date.now() });
    }
    while (m.size > MAX) m.delete(m.keys().next().value);
    if (added) ctx.broadcast?.({ t: 'preview', id: s.id });
  });
  ctx.on?.('removed', s => { seen.delete(s.id); tails.delete(s.id); });

  route('GET', /^\/api\/sessions\/(\w+)\/preview$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const list = [...(seen.get(s.id) || new Map()).entries()].map(([port, v]) => ({ port, url: v.url, at: v.at }));
    await Promise.all(list.map(async x => { x.alive = await alive(x.port); }));
    list.sort((a, b) => Number(b.alive) - Number(a.alive) || b.at - a.at); // joignables d'abord, puis les plus récentes
    json(res, 200, list);
  });
};
module.exports.urlsIn = urlsIn;
