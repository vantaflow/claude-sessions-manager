// Page d'autorisation du MCP distant (S-07, GET /oauth/authorize) : le titulaire y voit quelle application demande la
// lecture de sa mémoire et où elle renvoie, puis accepte avec son code de synchro. Le code ne quitte jamais le navigateur :
// le champ n'a pas de nom, la CSP interdit tout envoi de formulaire, seule la clé dérivée part (src/sync-code-script.js).
// Rien n'est mémorisé dans le navigateur. Le nom et l'adresse viennent de l'application : non fiables, toujours échappés.
import { SYNC_CODE_JS } from './sync-code-script.js';
import { OAUTH, serviceOf } from './oauth-store.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inScript = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const STYLE = `:root{--bg:#0d0f12;--panel:#15181d;--panel2:#1b1f26;--line:#262b33;--fg:#e8eaed;--mut:#8b93a1;--acc:#d9a441;--acc2:#f0c26b;--warn:#e0a040;--bad:#e5534b;--focus:#6ea8fe}
@media (prefers-color-scheme:light){:root{--bg:#f4f5f7;--panel:#fff;--panel2:#f7f8fa;--line:#d5d9df;--fg:#16191d;--mut:#5f6773;--warn:#9a6200;--bad:#c0362c}}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{min-height:100vh;display:grid;place-items:center;padding:24px 16px}
.card{width:100%;max-width:480px;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:24px;display:grid;gap:16px}
.card>*{min-width:0}h1{font-size:20px;line-height:1.3;margin:0;overflow-wrap:anywhere}p,ul,dl,dd{margin:0}ul{padding-left:18px;display:grid;gap:6px}
.mut{color:var(--mut);font-size:13px}dl{display:grid;gap:10px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--panel2)}dt{color:var(--mut);font-size:13px}dd{font-weight:600;overflow-wrap:anywhere}dd span{font-weight:400}
.uri{font-weight:400;font-size:14px;overflow-wrap:anywhere}.uri b{font-size:16px}.alert{border:2px solid var(--bad);border-radius:10px;padding:12px 14px;background:color-mix(in srgb,var(--bad) 14%,transparent)}.alert b:first-child{display:block;color:var(--bad);font-size:16px}
.warn{border-left:3px solid var(--warn);padding:2px 0 2px 12px}label{display:block;font-weight:600;font-size:14px;margin-bottom:6px}
input{width:100%;font:15px ui-monospace,Consolas,monospace;letter-spacing:.06em;color:inherit;padding:11px 12px;border-radius:9px;border:1px solid var(--line);background:var(--panel2)}
#hint{margin-top:6px}.act{display:flex;flex-wrap:wrap;gap:10px}button{font:inherit;font-weight:600;color:inherit;padding:10px 18px;border-radius:9px;border:1px solid var(--line);background:var(--panel2);cursor:pointer}button:hover{border-color:var(--mut)}button:disabled{opacity:.55;cursor:not-allowed}
.pri{background:var(--acc);border-color:var(--acc);color:#1a1405;flex:1}.pri:hover{background:var(--acc2)}#err{color:var(--bad);font-weight:600}#err:empty{display:none}:focus-visible{outline:2px solid var(--focus);outline-offset:2px}`;

// script de la page : ES5 comme Mon compte ; l'adresse de retour vient du serveur et reste vérifiée ici
const SCRIPT = String.raw`
${SYNC_CODE_JS}
var $ = function (s) { return document.querySelector(s); };
var D = JSON.parse($('#d').textContent), busy = false;
function back(u) {
  var x;
  try { x = new URL(u); } catch (e) { return false; }
  var here = x.hostname === 'localhost' || x.hostname === '127.0.0.1' || x.hostname === '[::1]';
  if (x.protocol !== 'https:' && !(x.protocol === 'http:' && here)) return false;
  location.assign(u);
  return true;
}
function wait(on, text) { busy = on; $('#ok').disabled = on; $('#no').disabled = on; $('#ok').textContent = text; }
$('#no').addEventListener('click', function () { if (!busy && !back(D.refuse)) $('#err').textContent = 'Adresse de retour refusée : ferme cette page.'; });
$('#f').addEventListener('submit', async function (e) {
  e.preventDefault();
  if (busy) return;
  var code = normalize($('#code').value), key = '';
  if (code.length < 16) { $('#err').textContent = 'Saisis ton code de synchro (20 caractères).'; $('#code').focus(); return; }
  wait(true, 'Autorisation…');
  $('#err').textContent = '';
  try {
    key = await accessKey(code);
    code = '';
    var r = await fetch('/oauth/authorize', { method: 'POST', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify({ request: D.request }) });
    key = '';
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.message || ('Erreur ' + r.status));
    if (!back(j.redirect)) throw new Error('adresse de retour refusée');
    $('#ok').textContent = 'Retour vers l’application…';
  } catch (x) {
    $('#err').textContent = 'Accès non autorisé : ' + x.message;
    wait(false, 'Autoriser');
    $('#code').focus();
  } finally { code = ''; key = ''; $('#code').value = ''; }
});
`;

function page(status, title, body, nonce) {
  const csp = `default-src 'none'; ${nonce.script ? `script-src 'nonce-${nonce.value}'; ` : ''}style-src 'nonce-${nonce.value}'; img-src 'self'; connect-src ${nonce.script ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Claude Sessions Manager</title>
<style nonce="${nonce.value}">${STYLE}</style></head><body><main>${body}</main></body></html>`, {
    status,
    // pas de cross-origin-opener-policy : ouverte en fenêtre surgissante, la page perdrait le lien avec l'application
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'content-security-policy': csp },
  });
}
const newNonce = script => ({ script, value: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))) });

// name : nom déclaré ; uri : adresse de retour ; request : demande vérifiée, renvoyée telle quelle à l'accord ; refuse :
// adresse suivie au refus
export function authorizePage({ name, uri, request, refuse }) {
  const u = new URL(uri), local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname), nonce = newNonce(true);
  const who = serviceOf(uri), app = `<bdi>${esc(name)}</bdi>`;
  // adresse réellement suivie, entière : l'hôte seul ne dit pas à qui elle est (sites où chacun publie ses pages ; SEC-3)
  const shown = `${esc(u.protocol)}//<b>${esc(u.host)}</b>${esc(u.pathname + u.search)}`;
  const own = 'N’autorise que si tu viens toi-même d’ajouter ce connecteur';
  const notice = who ? `<p class="warn">Cette adresse de retour appartient à ${esc(who)}. ${own} dans cette application.</p>`
    : `<p class="alert" role="note"><b>${local ? 'Application de cet ordinateur' : 'Adresse de retour inconnue'}</b>${local ? 'Ici, une application de cet ordinateur recevra l’accès, quel que soit le nom affiché.' : 'Ce n’est ni celle de Claude.ai ni celle de ChatGPT, quel que soit le nom affiché&nbsp;: la mémoire partira chez le propriétaire de cette adresse.'} ${own} et si tu reconnais ${local ? 'cette application' : 'l’adresse entière'}.</p>`;
  return page(200, 'Autoriser l’accès à la mémoire', `<div class="card">
<div><p class="mut">Claude Sessions Manager</p><h1>Donner ta mémoire IA en lecture à «&nbsp;${app}&nbsp;»&nbsp;?</h1></div>
<dl><div><dt>Application</dt><dd>${app} <span class="mut">(nom donné par l’application, non vérifié)</span></dd></div>
<div><dt>Renvoie vers</dt><dd class="uri">${shown}</dd></div>
<div><dt>Accès demandé</dt><dd>Lecture seule de la mémoire</dd></div></dl>
${notice}
<ul><li><b>Les résultats partent chez le fournisseur de cette IA</b>&nbsp;: elle peut chercher et lire les résumés et observations de tes sessions, rien d’autre.</li>
<li>Tu peux couper cet accès à tout moment dans Mon compte, carte «&nbsp;Mémoire IA&nbsp;».</li>
<li>${OAUTH.grants} applications au plus&nbsp;: au-delà, la moins récemment utilisée de la même application${local ? '' : ' ou du même site'} est remplacée.</li></ul>
<form id="f" autocomplete="off" novalidate><label for="code">Code de synchro</label><input id="code" type="password" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" aria-describedby="hint">
<p class="mut" id="hint">CSM › Réglages › Synchronisation. Il reste dans ce navigateur&nbsp;: il n’est ni envoyé ni gardé.</p></form>
<p id="err" role="alert"></p>
<div class="act"><button class="pri" id="ok" type="submit" form="f">Autoriser</button><button id="no" type="button">Refuser</button></div>
</div>
<script type="application/json" id="d">${inScript({ request, refuse })}</script>
<script nonce="${nonce.value}">${SCRIPT}</script>`, nonce);
}

// demande invalide : page seule, jamais de redirection (n'importe qui peut enregistrer une adresse de retour)
export function errorPage(why, status = 400) {
  return page(status, 'Demande refusée', `<div class="card"><h1>Demande d’autorisation refusée</h1><p>${esc(why)}</p><p class="mut">Rien n’a été autorisé. Ferme cette page et recommence depuis l’application.</p></div>`, newNonce(false));
}
