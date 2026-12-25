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

const SCRIPT = String.raw`
var $ = function (id) { return document.getElementById(id); }, all = [];
var size = function (n) { return n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' Ko' : (n / 1e6).toFixed(1).replace('.', ',') + ' Mo'; };
var make = function (tag, props, kids) { var e = Object.assign(document.createElement(tag), props); (kids || []).forEach(function (k) { e.append(k); }); return e; };
function draw() {
  var q = $('q').value.trim().toLowerCase(), last = null, rows = [];
  all.filter(function (f) { return f.path.toLowerCase().includes(q); }).forEach(function (f) {
    if (f.folder !== last) { last = f.folder; rows.push(make('h2', { textContent: f.folder || 'Sans dossier' })); }
    var url = location.origin + f.url, copy = make('button', { type: 'button', textContent: 'Copier le lien' }), del = make('button', { type: 'button', textContent: 'Retirer', className: 'del' });
    copy.onclick = function () { navigator.clipboard.writeText(url).then(function () { copy.textContent = 'Copié'; setTimeout(function () { copy.textContent = 'Copier le lien'; }, 1500); }); };
    del.onclick = function () {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Retirer pour de bon ?'; setTimeout(function () { del.dataset.sure = ''; del.textContent = 'Retirer'; }, 4000); return; }
      fetch('/fichiers/retirer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: f.path }) }).then(load);
    };
    rows.push(make('div', { className: 'f' }, [make('div', { className: 'n' }, [make('b', { textContent: f.name }), make('small', { textContent: size(f.size) + ' · ' + new Date(f.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) })]), make('a', { href: f.url, textContent: 'Télécharger', className: 'go' }), copy, del]));
  });
  $('list').replaceChildren.apply($('list'), rows.length ? rows : [make('p', { textContent: q ? 'Aucun fichier de ce nom.' : 'Rien pour l’instant. Demande à une session : « dépose le résultat dans Mes fichiers ».' })]);
}
function load() { return fetch('/fichiers/liste').then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(String(r.status))); }).then(function (l) { all = l.sort(function (a, b) { return a.folder.localeCompare(b.folder) || b.at - a.at; }); draw(); }).catch(function () { $('list').textContent = 'Liste indisponible. Recharge la page.'; }); }
$('q').addEventListener('input', draw); load(); setInterval(function () { if (!document.hidden && !document.querySelector('[data-sure="1"]')) load(); }, 20000);
`;
const STYLE = `:root{color-scheme:light dark;--bg:#f6f5f2;--panel:#fff;--line:#dcd9d2;--fg:#1b1b1d;--mut:#66655f;--acc:#b5532c;--bad:#a5301f}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--panel:#1b1b1f;--line:#34343a;--fg:#ececee;--mut:#a09fa6;--acc:#d9774d;--bad:#f0816f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:860px;margin:0 auto;padding:24px 16px 60px}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}h1{margin:0;font-size:24px}h2{margin:26px 0 8px;font-size:14px;color:var(--mut)}
input{width:100%;margin-top:16px;padding:12px 14px;font-size:16px;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:10px}
.f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px 14px;margin-bottom:8px;background:var(--panel);border:1px solid var(--line);border-radius:12px}.n{flex:1 1 240px;min-width:0}.n b{display:block;overflow-wrap:anywhere}.n small{color:var(--mut)}
a,button{font:inherit;font-size:14px;color:inherit}button,.go,.back{min-height:40px;padding:8px 14px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}.go{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:600}.del{color:var(--bad)}:focus-visible{outline:2px solid #6ea8fe;outline-offset:2px}`;
const hash = s => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Mes fichiers · Kalyxo</title><link rel="icon" href="/icon.png"><link rel="apple-touch-icon" href="/icon.png"><style>${STYLE}</style></head><body><main><header><h1>Mes fichiers</h1><a class="back" href="/">Mes sessions</a></header><input id="q" type="search" placeholder="Chercher un fichier" aria-label="Chercher un fichier"><div id="list" aria-live="polite"></div></main><script>${SCRIPT}</script></body></html>`;
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };
const PAGE_HEADERS = { ...SAFE, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `default-src 'none'; script-src ${hash(SCRIPT)}; style-src ${hash(STYLE)}; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` };

function send(res, file) {
  const name = path.basename(file), plain = name.normalize('NFD').replace(/[^\x20-\x7e]|["\\]/g, '') || 'fichier';
  res.writeHead(200, { ...SAFE, 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(file).size, 'Content-Security-Policy': 'sandbox', 'Content-Disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}` });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
function remove(root, rel) {
  const f = resolve(root, rel);
  if (!f) return false;
  const bin = path.join(root, BIN); fs.mkdirSync(bin, { recursive: true });
  fs.renameSync(f, path.join(bin, `${Date.now()}-${path.basename(f)}`));
  return true;
}
const json = (res, code, v) => { res.writeHead(code, { ...SAFE, 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };

// requêtes /fichiers… ; rend false si elle ne le concerne pas. Appelée par server.js avant les routes à jeton : seule la porte y mène
async function handle(req, res, p, readBody, root = ROOT) {
  if (p !== '/fichiers' && !p.startsWith('/fichiers/')) return false;
  if (req.method === 'GET' && (p === '/fichiers' || p === '/fichiers/')) { res.writeHead(200, PAGE_HEADERS); res.end(PAGE); return true; }
  if (req.method === 'GET' && p === '/fichiers/liste') { json(res, 200, list(root)); return true; }
  if (req.method === 'GET' && p.startsWith('/fichiers/d/')) {
    let rel = ''; try { rel = decodeURIComponent(p.slice('/fichiers/d/'.length)); } catch { /* adresse abîmée */ }
    const f = resolve(root, rel);
    if (f) send(res, f); else json(res, 404, { error: 'fichier introuvable' });
    return true;
  }
  if (req.method === 'POST' && p === '/fichiers/retirer') { const b = await readBody(req).catch(() => ({})), ok = remove(root, String(b?.path || '')); json(res, ok ? 200 : 404, {}); return true; }
  json(res, 404, { error: 'introuvable' });
  return true;
}
// consigne donnée à chaque session du serveur (lib/csmcontext.js)
const hint = name => `- Tu tournes sur le serveur de l'utilisateur, qui te suit souvent depuis son téléphone. Fichier fini à lui remettre : copie-le dans \`${path.join(ROOT, String(name || 'session').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60) || 'session')}/\` (à créer), puis donne-lui le lien : ${process.env.KALYXO_URL || ''}/fichiers/d/<dossier>/<fichier> (chaque partie encodée pour une adresse). Tous ses fichiers : ${process.env.KALYXO_URL || ''}/fichiers. Jamais de secret dedans.`;
module.exports = { handle, list, resolve, remove, hint, link, ROOT, PAGE, SCRIPT };
