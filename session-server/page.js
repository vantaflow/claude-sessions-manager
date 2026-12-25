'use strict';
// Page d'entrée des sessions du serveur (session-server/porte.js), servie sur l'adresse de la synchro : le code de synchro
// ne se tape jamais sur la page des sessions, où tourne du code piloté par Claude. Comme la page Mon compte, elle tire du
// code la clé d'accès (lib/sync.js authKey) dans le navigateur ; le code lui-même n'est jamais envoyé.
const crypto = require('node:crypto');

const SCRIPT = String.raw`
function normalize(c) {
  var k = String(c || '').toUpperCase().replace(/[\s-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(k) ? k : String(c || '').trim();
}
async function accessKey(code) {
  var te = new TextEncoder();
  var base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveBits']);
  var bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('csm-auth'), info: te.encode('v2') }, base, 256);
  return Array.prototype.map.call(new Uint8Array(bits), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}
var $ = function (id) { return document.getElementById(id); };
var say = function (t, ok) { $('msg').textContent = t; $('msg').className = ok ? 'ok' : 'bad'; };
var ERR = { code: 'Ce code n’ouvre pas ce serveur.', essais: 'Trop d’essais. Réessaie dans 15 minutes.', synchro: 'Le serveur de synchro ne répond pas. Réessaie dans un instant.' };
async function send(action) {
  var code = normalize($('code').value);
  if (!code) { say('Tape ton code de synchro.'); return; }
  $('go').disabled = $('close').disabled = true;
  try {
    var r = await fetch('/serveur/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: await accessKey(code), remember: $('remember').checked, next: new URLSearchParams(location.search).get('vers') || '' }) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) { say(ERR[j.error] || 'Connexion impossible (' + r.status + ').'); return; }
    $('code').value = '';
    if (j.url) location.replace(j.url); else say('Tous les accès ouverts sont fermés.', true);
  } catch (e) { say('Connexion impossible. Vérifie ta connexion à Internet.'); }
  finally { $('go').disabled = $('close').disabled = false; }
}
$('f').addEventListener('submit', function (e) { e.preventDefault(); send('entrer'); });
$('close').addEventListener('click', function () { send('fermer'); });
`;

const STYLE = `:root{--bg:#0d0f12;--panel:#15181d;--line:#2a2f38;--fg:#e8eaed;--mut:#98a0ae;--acc:#e0ac4a;--ok:#3fb27f;--bad:#ef6a61}
@media (prefers-color-scheme:light){:root{--bg:#f4f5f7;--panel:#fff;--line:#d9dde3;--fg:#16191d;--mut:#59616d;--ok:#1c7a50;--bad:#b8322a}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--fg);font:15px/1.5 Inter,-apple-system,"Segoe UI",Roboto,sans-serif}
form{width:100%;max-width:440px;display:grid;gap:16px;padding:32px;background:var(--panel);border:1px solid var(--line);border-radius:16px}
h1{margin:0;font-size:22px}p{margin:0;color:var(--mut);font-size:13px}label{font-weight:600;font-size:13px}
input[type=password]{width:100%;margin-top:6px;padding:12px 14px;font:16px ui-monospace,Menlo,Consolas,monospace;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px}
.keep{display:flex;gap:8px;align-items:center;font-weight:400}button{font:inherit;font-weight:600;padding:12px 16px;border-radius:10px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}
#go{background:var(--acc);border-color:var(--acc);color:#1a1205}#close{font-size:13px;padding:8px 12px}button:disabled{opacity:.5}:focus-visible{outline:2px solid #6ea8fe;outline-offset:2px}
#msg:empty{display:none}.bad{color:var(--bad)}.ok{color:var(--ok)}`;

const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Mes sessions sur le serveur · Kalyxo Sessions</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>${STYLE}</style></head><body>
<form id="f" autocomplete="off"><h1>Mes sessions sur le serveur</h1>
<label>Code de synchro<input id="code" type="password" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autofocus></label>
<label class="keep"><input id="remember" type="checkbox"> Rester connecté 30 jours sur cet appareil</label>
<button id="go" type="submit">Ouvrir mes sessions</button><div id="msg" role="alert"></div>
<p>Ton code ne quitte pas ce navigateur. Tape-le seulement sur cette adresse, jamais sur la page des sessions.</p>
<button id="close" type="button">Fermer tous les accès ouverts</button></form>
<script>${SCRIPT}</script></body></html>`;

const hash = s => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': `default-src 'none'; script-src ${hash(SCRIPT)}; style-src ${hash(STYLE)}; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
};
module.exports = { PAGE, HEADERS, SCRIPT };
