'use strict';
// « Mes fichiers » du Kalyxo hébergé (CSM_SERVER=1), page /fichiers derrière la porte : ce que les sessions déposent dans
// ~/fichiers, à télécharger depuis n'importe quel appareil. Servi seulement en téléchargement (jamais affiché dans la page) et
// jamais hors du dossier. Un fichier retiré va dans ~/fichiers/.corbeille.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_LIST = 2000, BIN = '.corbeille';
const ROOT = path.join(os.homedir(), 'fichiers');
// page Mon compte (réglage du serveur) : seule adresse qui peut afficher cette page dans un cadre
const FRAME = /^https:\/\/[\w./-]+$/.test(process.env.KALYXO_COMPTE || '') ? new URL(process.env.KALYXO_COMPTE).origin : '';
const link = rel => '/fichiers/d/' + rel.split('/').map(encodeURIComponent).join('/');

// chemin demandé → vrai fichier du dossier, sinon ''. Noms commençant par un point (corbeille) et liens refusés
function resolve(root, rel) {
  const parts = rel.split('/');
  if (!rel || parts.some(p => !p || p.startsWith('.') || /[\\\0]/.test(p))) return '';
  const f = path.join(root, ...parts);
  try { return fs.lstatSync(f).isFile() && fs.realpathSync(f) === path.join(fs.realpathSync(root), ...parts) ? f : ''; } catch { return ''; }
}
function list(root) {
  const out = [];
  const go = rel => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.') || out.length >= MAX_LIST) continue;
      const f = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) go(f);
      else if (e.isFile()) { const st = fs.statSync(path.join(root, f)); out.push({ path: f, name: e.name, folder: rel, size: st.size, at: st.mtimeMs, url: link(f) }); }
    }
  };
  try { go(''); } catch { /* dossier pas encore créé */ }
  return out.sort((a, b) => b.at - a.at);
}

const SCRIPT = `
var $ = function (id) { return document.getElementById(id); }, all = [];
var size = function (n) { return n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' Ko' : (n / 1e6).toFixed(1).replace('.', ',') + ' Mo'; };
var make = function (tag, props, kids) { var e = Object.assign(document.createElement(tag), props); (kids || []).forEach(function (k) { e.append(k); }); return e; };
function draw() {
  var q = $('q').value.trim().toLowerCase(), last = null, rows = [];
  all.filter(function (f) { return f.path.toLowerCase().includes(q); }).forEach(function (f) {
    if (f.folder !== last) { last = f.folder; rows.push(make('h2', { textContent: f.folder || 'Sans dossier' })); }
    var copy = make('button', { type: 'button', textContent: 'Copier un lien direct (24 h)', title: 'Sans code : toute personne qui a ce lien peut télécharger ce fichier pendant 24 heures' }), del = make('button', { type: 'button', textContent: 'Retirer', className: 'del' });
    copy.onclick = function () {
      fetch('/fichiers/lien', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: f.path }) }).then(function (r) { return r.json(); }).then(function (j) {
        var full = location.origin + j.url, ok = function () { copy.textContent = 'Lien copié'; setTimeout(function () { copy.textContent = 'Copier un lien direct (24 h)'; }, 2000); };
        navigator.clipboard.writeText(full).then(ok, function () { var i = make('input', { value: full, readOnly: true }); copy.replaceWith(i); i.select(); });
      });
    };
    del.onclick = function () {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Retirer pour de bon ?'; setTimeout(function () { del.dataset.sure = ''; del.textContent = 'Retirer'; }, 4000); return; }
      fetch('/fichiers/retirer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: f.path }) }).then(load);
    };
    rows.push(make('div', { className: 'f' }, [make('div', { className: 'n' }, [make('b', { textContent: f.name }), make('small', { textContent: size(f.size) + ' · ' + new Date(f.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) })]), make('a', { href: f.url, textContent: 'Télécharger', className: 'go' }), copy, del]));
  });
  $('list').replaceChildren.apply($('list'), rows.length ? rows : [make('p', { textContent: q ? 'Aucun fichier de ce nom.' : 'Rien pour l’instant. Demande à une session : « dépose le résultat dans Mes fichiers ».' })]);
}
function load() { return fetch('/fichiers/liste').then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(String(r.status))); }).then(function (l) { all = l.sort(function (a, b) { return a.folder.localeCompare(b.folder) || b.at - a.at; }); draw(); }).catch(function () { $('list').textContent = 'Liste indisponible. Recharge la page.'; }); }
// affichée dans Mon compte : sans en-tête, et la hauteur suit le contenu
if (window.parent !== window && ${JSON.stringify(FRAME)}) {
  document.documentElement.classList.add('cadre');
  new ResizeObserver(function () { window.parent.postMessage({ t: 'kalyxo-fichiers', h: Math.ceil(document.querySelector('main').getBoundingClientRect().height) }, ${JSON.stringify(FRAME)}); }).observe(document.querySelector('main'));
}
$('q').addEventListener('input', draw); load(); setInterval(function () { if (!document.hidden && !document.querySelector('[data-sure="1"]')) load(); }, 20000);
`;
const STYLE = `:root{color-scheme:light dark;--bg:#f6f5f2;--panel:#fff;--line:#dcd9d2;--fg:#1b1b1d;--mut:#66655f;--acc:#b5532c;--bad:#a5301f}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--panel:#1b1b1f;--line:#34343a;--fg:#ececee;--mut:#a09fa6;--acc:#d9774d;--bad:#f0816f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:860px;margin:0 auto;padding:24px 16px 60px}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}h1{margin:0;font-size:24px}h2{margin:26px 0 8px;font-size:14px;color:var(--mut)}
input{width:100%;margin-top:16px;padding:12px 14px;font-size:16px;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:10px}
.f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px 14px;margin-bottom:8px;background:var(--panel);border:1px solid var(--line);border-radius:12px}.n{flex:1 1 240px;min-width:0}.n b{display:block;overflow-wrap:anywhere}.n small{color:var(--mut)}
a,button{font:inherit;font-size:14px;color:inherit}button,.go,.back{min-height:40px;padding:8px 14px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}.go{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:600}.del{color:var(--bad)}.cadre{color-scheme:normal}.cadre body{background:transparent}.cadre main{max-width:none;padding:4px 4px 16px}.cadre header{display:none}.cadre input{margin-top:0}:focus-visible{outline:2px solid #6ea8fe;outline-offset:2px}`;
const hash = s => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
// retour vers la page du compte, sur l'adresse de la synchro (réglage du serveur)
const ACCOUNT = /^https:\/\/[\w./-]+$/.test(process.env.KALYXO_COMPTE || '') ? process.env.KALYXO_COMPTE : '';
const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Mes fichiers · Kalyxo</title><link rel="icon" href="/icon.png"><link rel="apple-touch-icon" href="/icon.png"><style>${STYLE}</style></head><body><main><header><h1>Mes fichiers</h1><nav>${ACCOUNT ? `<a class="back" href="${ACCOUNT}">Mon compte</a> ` : ''}<a class="back" href="/">Mes sessions</a></nav></header><input id="q" type="search" placeholder="Chercher un fichier" aria-label="Chercher un fichier"><div id="list" aria-live="polite"></div></main><script>${SCRIPT}</script></body></html>`;
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };
const PAGE_HEADERS = { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `default-src 'none'; script-src ${hash(SCRIPT)}; style-src ${hash(STYLE)}; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${FRAME || "'none'"}` };

function send(res, file) {
  const name = path.basename(file), plain = name.normalize('NFD').replace(/[^\x20-\x7e]|["\\]/g, '') || 'fichier';
  res.writeHead(200, { ...SAFE, 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Content-Security-Policy': 'sandbox', 'Content-Disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.codePointAt(0).toString(16).toUpperCase())}` });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
function remove(root, rel) {
  const f = resolve(root, rel);
  if (!f) return false;
  const bin = path.join(root, BIN); fs.mkdirSync(bin, { recursive: true });
  fs.renameSync(f, path.join(bin, `${Date.now()}-${path.basename(f)}`));
  return true;
}
// lien direct : sans code, adresse tirée au hasard (192 bits), 24 h, pour un seul fichier. Seule son empreinte est gardée ;
// fichier retiré ou remplacé par autre chose qu'un fichier : le lien ne donne plus rien
const LINKS = '.liens.json', LINK_MS = 24 * 3600e3, LINKS_MAX = 500;
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
function readLinks(root) {
  let all = {}; try { all = JSON.parse(fs.readFileSync(path.join(root, LINKS), 'utf8')) || {}; } catch { /* aucun */ }
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v?.until > Date.now()).slice(-LINKS_MAX));
}
function share(root, rel) {
  if (!resolve(root, rel)) return '';
  const token = crypto.randomBytes(24).toString('hex'), file = path.join(root, LINKS);
  fs.writeFileSync(file + '.tmp', JSON.stringify({ ...readLinks(root), [sha(token)]: { path: rel, until: Date.now() + LINK_MS } }), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
  return `/partage/${token}`;
}
function shared(res, p, root) {
  const v = readLinks(root)[sha(p.slice('/partage/'.length))], f = v ? resolve(root, v.path) : '';
  if (f) { send(res, f); return; }
  res.writeHead(404, { ...SAFE, 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Ce lien n’est plus valable. Demande un nouveau lien direct dans Mes fichiers.');
}
const json = (res, code, v) => { res.writeHead(code, { ...SAFE, 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };

// requêtes /fichiers… ; rend false si elle ne le concerne pas. Appelée par server.js avant les routes à jeton : seule la porte y mène
function download(res, p, root) {
  let rel = ''; try { rel = decodeURIComponent(p.slice('/fichiers/d/'.length)); } catch { /* adresse abîmée */ }
  const f = resolve(root, rel);
  if (f) send(res, f);
  else json(res, 404, { error: 'fichier introuvable' });
}
async function handle(req, res, p, readBody, root = ROOT) {
  if (req.method === 'GET' && /^\/partage\/[0-9a-f]{48}$/.test(p)) { shared(res, p, root); return true; }
  if (p !== '/fichiers' && !p.startsWith('/fichiers/')) return false;
  const what = `${req.method} ${p.replace(/\/$/, '')}`;
  if (what === 'GET /fichiers') { res.writeHead(200, PAGE_HEADERS); res.end(PAGE); }
  else if (what === 'GET /fichiers/liste') json(res, 200, list(root));
  else if (what.startsWith('GET /fichiers/d/')) download(res, p, root);
  else if (what === 'POST /fichiers/retirer') {
    const b = await readBody(req).catch(() => null);
    json(res, remove(root, String(b?.path || '')) ? 200 : 404, {});
  } else if (what === 'POST /fichiers/lien') {
    const b = await readBody(req).catch(() => null), url = share(root, String(b?.path || ''));
    json(res, url ? 200 : 404, { url });
  } else json(res, 404, { error: 'introuvable' });
  return true;
}
// consigne donnée à chaque session du serveur (lib/csmcontext.js)
const hint = name => `- Tu tournes sur le serveur de l'utilisateur, qui te suit souvent depuis son téléphone. Fichier fini à lui remettre : copie-le dans \`${path.join(ROOT, String(name || 'session').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60) || 'session')}/\` (à créer), puis donne-lui le lien : ${process.env.KALYXO_URL || ''}/fichiers/d/<dossier>/<fichier> (chaque partie encodée pour une adresse ; demande son code). Donne aussi un lien direct, sans code, valable 24 h, sauf si le contenu est privé : \`curl -s -X POST http://127.0.0.1:${process.env.CSM_PORT || 7890}/fichiers/lien -d '{"path":"<dossier>/<fichier>"}'\` rend la fin de l'adresse, à mettre après ${process.env.KALYXO_URL || ''}. Tous ses fichiers : ${process.env.KALYXO_URL || ''}/fichiers. Jamais de secret dedans.`;
if (FRAME) delete PAGE_HEADERS['X-Frame-Options']; // il interdirait aussi Mon compte ; frame-ancestors fait le tri
module.exports = { handle, list, resolve, remove, share, hint, link, ROOT, PAGE, SCRIPT };
