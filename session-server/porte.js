'use strict';
// Porte des sessions du serveur : seule entrée depuis Internet vers un Kalyxo qui tourne sur un serveur Linux et n'écoute
// que lui-même. Deux adresses, derrière un serveur web qui porte le HTTPS (deploy/Caddyfile.exemple) :
// - LOGIN_URL (page Mon compte) : seul endroit où se tape le code ; LOGIN_ALSO (adresse de la synchro) : même entrée pour les
//   applications installées. Sans accès, APP_URL y renvoie puis revient. APP_OLD : ancienne adresse des sessions, redirigée.
// - /serveur : page du code à part. La clé d'accès tirée du code est comparée aux empreintes
//   admises (KEYS_FILE) puis vérifiée auprès du serveur de synchro (code changé ou retiré : refusé) ; elle n'est jamais gardée.
// - APP_URL : les sessions. Ouvertes par un billet à usage unique, puis un cookie HttpOnly dont seule l'empreinte est écrite.
// Kalyxo ne voit ni la clé, ni le cookie. Autre compte Linux que Kalyxo : ce que Claude exécute là-bas ne peut pas la modifier.
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PAGE, HEADERS } = require('./page');

const HEX64 = /^[0-9a-f]{64}$/;
// page où revenir après le code : « Mes fichiers » et ses téléchargements seulement, jamais une autre adresse
const NEXT = /^\/fichiers(\/d(\/[\w%.~!'()*-]{1,600}){1,12})?$/;
const COOKIE = '__Host-kalyxo-porte';
const DAY = 86400e3, TICKET_MS = 60e3, TRY_MS = 15 * 60e3, TRY_MAX = 10, SESSIONS_MAX = 50, TRIES_KEPT = 20000;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);

// Jamais depuis la porte : arrêter Kalyxo, l'effacer, le brancher à la synchro du compte (toutes les sessions et le coffre
// y descendraient), le piloter par le relais.
function forbidden(method, rawPath) {
  let p; try { p = decodeURIComponent(rawPath).toLowerCase().replace(/\/{2,}/g, '/'); } catch { return true; }
  if (/^\/api\/(shutdown|wipe|transfer)/.test(p)) return true; // transfer : un export complet amènerait toutes les sessions, travail compris
  return !['GET', 'HEAD'].includes(method) && /^\/api\/(sync|claude-sync|remote|share)(\/|$)/.test(p);
}

function createPorte(o) {
  const login = new URL(o.loginUrl), app = new URL(o.appUrl), logins = new Map([o.loginUrl, o.loginAlso].filter(Boolean).map(u => [new URL(u).host, new URL(u).origin])), oldApp = o.appOld ? new URL(o.appOld).host : '', up = { host: o.upstreamHost, port: Number(o.upstreamPort) }, kalyxoHost = o.kalyxoHost || '127.0.0.1:7890';
  const now = o.now || Date.now, tickets = new Map(), tries = new Map(), live = new Map();
  let open = {};
  try { open = JSON.parse(fs.readFileSync(o.stateFile, 'utf8')); } catch { /* premier démarrage */ }
  const save = () => {
    const tmp = o.stateFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(open), { mode: 0o600 });
    fs.renameSync(tmp, o.stateFile);
  };
  const cut = id => {
    for (const s of live.get(id) || []) s.destroy();
    live.delete(id);
  };
  const prune = () => {
    const t = now();
    for (const [k, v] of Object.entries(open)) if (v.until <= t) { delete open[k]; cut(k); }
    for (const [k, v] of tickets) if (v.until <= t) tickets.delete(k);
    for (const [k, v] of tries) if (v.until <= t) tries.delete(k);
  };
  // page Mon compte : clé gardée dans ce navigateur, rien à taper ; sinon le code, puis retour ici
  const ask = to => `${login.origin}/compte?vers=${encodeURIComponent(to)}`;
  const allowed = () => fs.readFileSync(o.keysFile, 'utf8').split(/\s+/).filter(k => HEX64.test(k));
  // IPv6 : tout le /64 compte pour une adresse (écriture développée d'abord : « :: » peut être n'importe où)
  const ipOf = req => {
    const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');
    if (!net.isIPv6(ip)) return ip;
    const [a, b] = ip.split('::'), left = a ? a.split(':') : [], right = b ? b.split(':') : [];
    const all = b === undefined ? left : [...left, ...new Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
    return all.slice(0, 4).map(x => Number.parseInt(x, 16).toString(16)).join(':');
  };
  const reply = (res, code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }); res.end(JSON.stringify(body)); };
  const body = req => new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > 2048) { req.destroy(); reject(new Error('trop long')); } else parts.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8')) || {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
  // true : compte admis ; false : refusé ; null : serveur de synchro injoignable
  async function known(key) {
    if (!HEX64.test(key) || !allowed().includes(sha(key))) return false;
    try {
      const r = await fetch(o.checkUrl, { headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(8000) });
      await r.arrayBuffer();
      if (r.ok) return true;
      return r.status === 401 || r.status === 403 ? false : null;
    } catch { return null; }
  }
  async function loginRoute(req, res, p) {
    if (req.method === 'GET' && (p === '/serveur' || p === '/serveur/')) { res.writeHead(200, HEADERS); return res.end(PAGE); }
    if (req.method === 'GET' && p === '/serveur/info') return reply(res, 200, { app: app.origin }); // l'application y trouve l'adresse des sessions
    if (req.method !== 'POST' || !['/serveur/entrer', '/serveur/fermer'].includes(p)) return reply(res, 404, { error: 'introuvable' });
    if (req.headers.origin !== logins.get(String(req.headers.host).toLowerCase())) return reply(res, 403, { error: 'origine' });
    const ip = ipOf(req), t = tries.get(ip) || { n: 0, until: now() + TRY_MS };
    if (t.n >= TRY_MAX) return reply(res, 429, { error: 'essais' });
    if (tries.size >= TRIES_KEPT) tries.delete(tries.keys().next().value); // la plus ancienne : jamais tout le monde bloqué
    t.n++; tries.set(ip, t); // compté avant la vérification : des essais lancés ensemble ne passent pas à travers
    let b; try { b = await body(req); } catch { return res.destroyed ? undefined : reply(res, 400, { error: 'demande' }); }
    const ok = await known(String(b.key || ''));
    if (ok === null) return reply(res, 503, { error: 'synchro' });
    if (!ok) return reply(res, 403, { error: 'code' });
    tries.delete(ip);
    if (p === '/serveur/fermer') {
      Object.keys(open).forEach(cut);
      open = {};
      tickets.clear();
      save();
      return reply(res, 200, { ok: true });
    }
    const ticket = crypto.randomBytes(32).toString('hex');
    tickets.set(sha(ticket), { until: now() + TICKET_MS, days: b.remember === true ? 30 : 0 });
    return reply(res, 200, { url: `${app.origin}/__porte?t=${ticket}${NEXT.test(String(b.next || '')) ? '&vers=' + encodeURIComponent(b.next) : ''}` });
  }
  const sessionOf = req => {
    const m = String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
    const v = m ? m.slice(COOKIE.length + 1) : '';
    const id = HEX64.test(v) ? sha(v) : '';
    return id && Object.hasOwn(open, id) && open[id].until > now() ? id : '';
  };
  // billet échangé contre un cookie : 30 jours si demandé, sinon 12 h et oublié à la fermeture du navigateur
  function enter(res, url) {
    const k = sha(String(url.searchParams.get('t') || '')), t = tickets.get(k);
    tickets.delete(k);
    if (!t || t.until <= now()) { res.writeHead(302, { Location: ask('/'), 'Cache-Control': 'no-store' }); return res.end(); }
    const v = crypto.randomBytes(32).toString('hex'), ms = t.days ? t.days * DAY : DAY / 2;
    const old = Object.entries(open).sort((a, b) => a[1].at - b[1].at);
    while (old.length >= SESSIONS_MAX) { const [id] = old.shift(); delete open[id]; cut(id); }
    open[sha(v)] = { at: now(), until: now() + ms }; save();
    const age = t.days ? `; Max-Age=${ms / 1000}` : '';
    const next = String(url.searchParams.get('vers') || '');
    res.writeHead(302, { Location: NEXT.test(next) ? next : '/', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': `${COOKIE}=${v}; Path=/; Secure; HttpOnly; SameSite=Lax${age}` });
    return res.end();
  }
  // en-têtes transmis à Kalyxo : ni le cookie de la porte, ni l'adresse publique, ni les marques réservées à son relais
  const forward = req => {
    const h = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && !['host', 'cookie', 'origin', 'referer', 'x-real-ip'].includes(k) && !/^x-(csm-remote|forwarded)/.test(k)) h[k] = v;
    return { ...h, host: kalyxoHost };
  };
  const back = headers => Object.fromEntries(Object.entries(headers).filter(([k]) => !HOP.has(k) && !['set-cookie', 'service-worker-allowed', 'clear-site-data'].includes(k)));
  function proxy(req, res) {
    // adresse et port fixés par la configuration (up) : le visiteur ne choisit que le chemin, qui commence par « / » (vérifié plus haut)
    const r = http.request({ ...up, method: req.method, path: req.url, headers: { ...forward(req), ...(req.headers['transfer-encoding'] ? { 'transfer-encoding': 'chunked' } : {}) } }, u => { // NOSONAR destination fixe, pas choisie par le visiteur
      u.on('error', () => res.destroy());
      try { res.writeHead(u.statusCode, back(u.headers)); } catch { u.destroy(); return reply(res, 502, { error: 'réponse illisible de Kalyxo' }); }
      return u.pipe(res);
    });
    r.on('error', () => { if (res.headersSent) res.destroy(); else reply(res, 502, { error: 'Kalyxo ne répond pas sur le serveur' }); });
    res.on('close', () => r.destroy());
    req.pipe(r);
  }
  const foreign = req => (req.headers.origin && req.headers.origin !== app.origin) || req.headers['sec-fetch-site'] === 'cross-site';

  const handle = (req, res) => {
    prune();
    let url; try { url = new URL(req.url, app.origin); } catch { return reply(res, 400, { error: 'adresse' }); }
    if (!req.url.startsWith('/')) return reply(res, 400, { error: 'adresse' });
    const host = String(req.headers.host || '').toLowerCase();
    if (logins.has(host)) return void loginRoute(req, res, url.pathname).catch(e => { console.error('porte', e.message); if (!res.headersSent) reply(res, 500, { error: 'interne' }); });
    if (host === oldApp && req.method === 'GET' && !req.url.startsWith('//')) { res.writeHead(301, { Location: app.origin + req.url, 'Cache-Control': 'no-store' }); return res.end(); }
    if (host !== app.host) return reply(res, 421, { error: 'adresse' });
    // script de service worker : installé par une page piégée, il lirait les billets d'entrée suivants (Kalyxo n'en a aucun)
    if (req.headers['service-worker'] || req.headers['sec-fetch-dest'] === 'serviceworker') return reply(res, 403, { error: 'service worker' });
    if (req.method === 'GET' && url.pathname === '/__porte') return enter(res, url);
    // lien direct vers un fichier (lib/serverdrive.js) : adresse impossible à deviner, 24 h, créée par l'utilisateur ou à sa demande
    if (req.method === 'GET' && /^\/partage\/[0-9a-f]{48}$/.test(req.url)) return proxy(req, res);
    if (req.method === 'GET' && req.url === '/icon.png') return proxy(req, res); // icône de l'écran d'accueil : demandée sans cookie par les téléphones
    if (!sessionOf(req)) {
      if (req.method === 'GET' && (url.pathname === '/' || NEXT.test(url.pathname))) { res.writeHead(302, { Location: ask(url.pathname), 'Cache-Control': 'no-store' }); return res.end(); }
      return reply(res, 401, { error: 'porte' });
    }
    if (!['GET', 'HEAD'].includes(req.method) && foreign(req)) return reply(res, 403, { error: 'origine' });
    if (forbidden(req.method, url.pathname)) return reply(res, 403, { error: 'Impossible sur le serveur : la synchro et l’arrêt se règlent sur ton ordinateur.' });
    return proxy(req, res);
  };
  const server = http.createServer((req, res) => {
    // une erreur (disque plein, réponse invalide) ne ferme jamais la porte
    try { handle(req, res); } catch (e) { console.error('porte', e.message); if (res.headersSent) res.destroy(); else reply(res, 500, { error: 'interne' }); }
  });
  server.on('upgrade', (req, sock, head) => {
    prune();
    sock.on('error', () => sock.destroy());
    const id = sessionOf(req);
    if (String(req.headers.host || '').toLowerCase() !== app.host || !id || req.headers.origin !== app.origin || !req.url.startsWith('/ws?')) { sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    const u = net.connect(up, () => {
      const h = { ...forward(req), connection: 'Upgrade', upgrade: 'websocket' };
      const lines = Object.entries(h).map(([k, v]) => `${k}: ${v}`);
      u.write([`GET ${req.url} HTTP/1.1`, ...lines, '', ''].join('\r\n'));
      if (head.length) u.write(head);
      u.pipe(sock); sock.pipe(u);
    });
    if (!live.has(id)) live.set(id, new Set());
    live.get(id).add(sock);
    u.on('error', () => sock.destroy()); u.on('close', () => sock.destroy());
    sock.on('close', () => { u.destroy(); live.get(id)?.delete(sock); });
  });
  server.requestTimeout = 30 * 60e3; // envoi d'un projet (5 min par défaut)
  const timer = setInterval(prune, 60e3); timer.unref(); // connexions en direct coupées à la fin de leur accès
  server.on('close', () => clearInterval(timer));
  return server;
}

module.exports = { createPorte, forbidden, COOKIE };

if (require.main === module) {
  const e = process.env;
  for (const k of ['LOGIN_URL', 'APP_URL', 'CHECK_URL', 'KEYS_FILE', 'UPSTREAM_HOST', 'UPSTREAM_PORT']) if (!e[k]) { console.error(`variable manquante : ${k}`); process.exit(1); }
  createPorte({ loginUrl: e.LOGIN_URL, loginAlso: e.LOGIN_ALSO, appUrl: e.APP_URL, appOld: e.APP_OLD, checkUrl: e.CHECK_URL, keysFile: e.KEYS_FILE, upstreamHost: e.UPSTREAM_HOST, upstreamPort: e.UPSTREAM_PORT, stateFile: path.join(e.STATE_DIRECTORY || '.', 'acces.json') })
    .listen(Number(e.PORT) || 7891, '127.0.0.1', () => console.log('porte prête'));
}
