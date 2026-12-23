// Page Mon compte (3.94, /compte) : chaque utilisateur gère son espace de synchro depuis n'importe quel navigateur,
// avec son code de synchro. Le code ne quitte jamais le navigateur : la page en tire la clé d'accès comme l'app
// (HKDF-SHA256, lib/sync.js authKey) et la garde en mémoire le temps de la visite. « Rester connecté » : le code est gardé
// chiffré dans ce navigateur, la clé qui l'ouvre reste sur le serveur derrière un cookie HttpOnly (src/devices.js). Autonome (aucune ressource
// externe ; CSP stricte), tout le texte venu du serveur est échappé. Routes : /account (src/security.js).
import { SYNC_CODE_JS } from './sync-code-script.js';

export const ACCOUNT_PAGE = String.raw`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Mon compte · Claude Sessions Manager</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
:root{--bg:#0d0f12;--panel:#15181d;--panel2:#1b1f26;--line:#262b33;--fg:#e8eaed;--mut:#8b93a1;--acc:#d9a441;--acc2:#f0c26b;--ok:#3fb27f;--warn:#e0a040;--bad:#e5534b;--focus:#6ea8fe;--r:12px;--sh:0 10px 30px rgba(0,0,0,.35)}
@media (prefers-color-scheme:light){:root{--bg:#f4f5f7;--panel:#fff;--panel2:#f7f8fa;--line:#e3e6ea;--fg:#16191d;--mut:#5f6773;--sh:0 10px 30px rgba(20,30,50,.10)}}
*{box-sizing:border-box}[hidden]{display:none!important}html,body{margin:0;color:var(--fg);font:14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}body{min-height:100vh;background:radial-gradient(1100px 560px at 12% -12%,rgba(224,172,74,.16),transparent 60%),radial-gradient(800px 460px at 110% 110%,rgba(224,172,74,.08),transparent 60%),var(--bg);background-attachment:fixed}.back{display:inline-flex;align-items:center;gap:6px;color:var(--mut);text-decoration:none;font-size:13px;font-weight:600;padding:6px 10px;border:1px solid var(--line);border-radius:9px}.back:hover{color:var(--fg);border-color:var(--acc)}.card,.box,.stat{backdrop-filter:blur(6px)}.logo{background:none!important;width:40px;height:40px}.logo img{width:40px;height:40px}
button,input{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:9px;border:1px solid var(--line);background:var(--panel2);cursor:pointer;font-weight:600;white-space:nowrap}
.btn:hover{border-color:var(--mut)}.btn:disabled{opacity:.5;cursor:not-allowed}
.btn.pri{background:var(--acc);border-color:var(--acc);color:#1a1405}.btn.pri:hover{background:var(--acc2)}
.btn.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 45%,var(--line))}.btn.bad:hover{background:color-mix(in srgb,var(--bad) 12%,transparent)}
.btn.badfill{background:var(--bad);border-color:var(--bad);color:#fff}
.btn.ghost{background:transparent}.btn.sm{padding:5px 10px;font-size:13px}
.field{display:grid;gap:6px}.field label{font-weight:600;font-size:13px}
.inp{width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--line);background:var(--panel2)}
.inp:focus{border-color:var(--focus);outline:none}
.code-in{font-family:ui-monospace,Consolas,monospace;letter-spacing:.06em;text-transform:uppercase}
.muted{color:var(--mut)}.small{font-size:12px}
#login{min-height:100vh;display:grid;place-items:center;padding:24px}
.card{width:100%;max-width:440px;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:28px;box-shadow:var(--sh)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:22px}.logo{width:40px;height:40px;border-radius:11px;background:linear-gradient(135deg,var(--acc),#a06d1a);display:grid;place-items:center;color:#1a1405;font-weight:800;flex:none}
.brand h1{font-size:18px;margin:0}.brand p{margin:0;font-size:12px;color:var(--mut)}
.err{display:none;margin-top:14px;padding:10px 12px;border-radius:9px;background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--bad);font-weight:600;font-size:13px}.err.on{display:block}
.stack{display:grid;gap:16px}
.note{margin-top:18px;font-size:12px;color:var(--mut)}
header.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:12px 20px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
header.top .grow{flex:1}
main{max-width:920px;margin:0 auto;padding:20px;display:grid;gap:16px}
.box{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.box h2{margin:0;font-size:15px;padding:14px 16px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px}
.box h2 .grow{flex:1}
.pad{padding:14px 16px}
.banner{padding:14px 16px;border-radius:var(--r);border:1px solid color-mix(in srgb,var(--bad) 50%,var(--line));background:color-mix(in srgb,var(--bad) 10%,var(--panel));display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.banner .grow{flex:1;min-width:220px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px}
.stat b{display:block;font-size:22px;line-height:1.2}.stat span{color:var(--mut);font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.06em}
.gauge{height:6px;border-radius:9px;background:var(--panel2);margin-top:8px;overflow:hidden}.gauge i{display:block;height:100%;background:var(--acc)}
.dev{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 16px;border-top:1px solid var(--line)}.dev:first-child{border-top:0}
.dot{width:9px;height:9px;border-radius:50%;background:var(--mut);flex:none}.dot.on{background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 25%,transparent)}
.dev .grow{flex:1;min-width:200px}.dev b{font-weight:600}
.tag{display:inline-flex;align-items:center;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;background:var(--panel2);color:var(--mut)}
.tag.bad{background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)}.tag.warn{background:color-mix(in srgb,var(--warn) 15%,transparent);color:var(--warn)}.tag.ok{background:color-mix(in srgb,var(--ok) 15%,transparent);color:var(--ok)}
.code{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:var(--mut)}
.log{list-style:none;margin:0;padding:0}.log li{display:flex;gap:12px;padding:8px 16px;border-top:1px solid var(--line);font-size:13px}.log li:first-child{border-top:0}.log time{color:var(--mut);white-space:nowrap;min-width:120px}
.empty{padding:20px 16px;color:var(--mut)}
.parts{display:grid;gap:4px;margin-top:10px;font-size:12px;color:var(--mut)}.parts div{display:flex;justify-content:space-between;gap:8px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 16px;border-top:1px solid var(--line)}.row:first-child{border-top:0}.row .grow{flex:1;min-width:200px}
.danger{border-color:color-mix(in srgb,var(--bad) 40%,var(--line))}
a.btn{text-decoration:none}
.linkbtn{border:0;background:transparent;color:var(--mut);cursor:pointer;font-size:12px;text-decoration:underline;padding:0 4px}
dialog{border:1px solid var(--line);border-radius:16px;background:var(--panel);color:var(--fg);padding:0;width:min(480px,94vw);box-shadow:var(--sh)}
dialog::backdrop{background:rgba(0,0,0,.55)}
.dlg{padding:22px;display:grid;gap:14px}.dlg h2{margin:0;font-size:17px}.dlg p{margin:0}
.dlg .row{display:flex;justify-content:flex-end;gap:10px;margin-top:4px}
#toasts{position:fixed;right:16px;bottom:16px;display:grid;gap:8px;z-index:50}
.toast{padding:11px 14px;border-radius:10px;background:var(--panel);border:1px solid var(--line);box-shadow:var(--sh);font-weight:600;font-size:13px}
.pill{padding:4px 10px;border-radius:99px;border:1px solid var(--line);font-size:12px;color:var(--mut);white-space:nowrap}.toast.ok{border-left:4px solid var(--ok)}.toast.bad{border-left:4px solid var(--bad)}
@media (max-width:700px){.stats{grid-template-columns:1fr}main{padding:12px}header.top{padding:10px 12px}}
:root{--glass:rgba(255,255,255,.04);--glassl:rgba(255,255,255,.09)}@media (prefers-color-scheme:light){:root{--glass:rgba(255,255,255,.7);--glassl:rgba(0,0,0,.08)}}.card,.box,.stat,dialog{background:var(--glass)!important;border-color:var(--glassl)!important;border-radius:18px!important;box-shadow:0 20px 60px rgba(0,0,0,.25)}.card{max-width:460px;padding:34px}.brand h1{font-size:22px;letter-spacing:-.3px}.btn{border-radius:11px;transition:.15s}.btn:hover{transform:translateY(-1px)}.btn.pri{background:linear-gradient(135deg,#e0ac4a,#b97f22)!important;border:0!important;color:#1a1205!important}.inp{border-radius:11px;background:var(--glass);border-color:var(--glassl)}header.top{background:rgba(10,12,16,.55)!important;border-bottom-color:var(--glassl)!important}@media (prefers-color-scheme:light){header.top{background:rgba(246,244,239,.7)!important}}.box h2{border-bottom-color:var(--glassl)!important}.stat b{font-size:26px}main{max-width:none!important;width:100%;padding:22px clamp(16px,3vw,48px)!important}.stats{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))!important}#login{background:radial-gradient(700px 380px at 50% 0%,rgba(224,172,74,.22),transparent 70%)}#login .card{max-width:480px;padding:40px 38px;text-align:left}#login .brand{flex-direction:column;align-items:flex-start;gap:14px;margin-bottom:26px}#login .logo,#login .logo img{width:56px;height:56px}#login .brand h1{font-size:28px;letter-spacing:-.6px;background:linear-gradient(90deg,#e0ac4a,#f5cd7c);-webkit-background-clip:text;background-clip:text;color:transparent}#login .brand p{font-size:14px}#login .btn.pri{width:100%;justify-content:center;padding:12px 16px;font-size:15px}#login .inp{padding:12px 14px;font-size:15px}</style></head><body>

<section id="login">
  <form class="card" id="loginForm" novalidate autocomplete="off">
    <a class="back" href="/" style="margin-bottom:18px">← Accueil du serveur</a><div class="brand"><div class="logo" aria-hidden="true"><img src="/favicon.svg" alt=""></div><div><h1>Mon compte</h1><p>Synchronisation · Claude Sessions Manager</p></div></div>
    <div class="stack">
      <div class="field"><label for="code">Code de synchro</label>
        <input class="inp code-in" id="code" type="password" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></div>
      <label class="check" style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="remember"> Rester connecté 30 jours sur cet appareil <span class="muted small">(pas sur un ordinateur partagé)</span></label><button class="btn pri" id="go" type="submit" style="justify-content:center">Ouvrir mon espace</button>
    </div>
    <div class="err" id="err" role="alert"></div>
    <p class="note">Ton code ne quitte pas ce navigateur : la page en tire la clé d'accès, comme l'app, et l'oublie quand tu fermes l'onglet (sauf « Rester connecté » : gardé ici chiffré, illisible sans le serveur). Tu le trouves dans CSM › Réglages › Synchronisation.</p>
  </form>
</section>

<section id="app" hidden>
  <header class="top"><a class="back" href="/">← Accueil</a>
    <img src="/favicon.svg" alt="" style="width:30px;height:30px">
    <b id="who">Mon compte</b><span class="grow"></span>
    <span class="pill" id="left" title="Durée pendant laquelle ce navigateur garde l'espace ouvert"></span>
    <button class="btn ghost sm" id="refresh">Actualiser</button>
    <button class="btn sm" id="logout">Fermer</button>
  </header>
  <main>
    <div id="banner"></div>
    <div class="stats" id="stats"></div>
    <section class="box" id="storageBox" hidden><h2><span class="grow">Stockage</span></h2><div class="pad stack" id="storage"></div></section>
    <section class="box" id="memoryBox" hidden><h2><span class="grow">Mémoire commune : toutes tes machines et tes autres IA</span></h2><div class="pad stack" id="memory"></div></section>
    <section class="box"><h2><span class="grow">Mes machines</span></h2><div id="devs"></div></section>
    <section class="box"><h2><span class="grow">Piloter une machine depuis ce navigateur</span></h2><div id="web"></div><p class="pad muted small" style="margin:0">« Ouvrir » affiche le CSM de cette machine dans un nouvel onglet (sessions, terminaux), chiffré de bout en bout, sans mot de passe : tu es déjà connecté avec ton code. « Créer l’accès web » choisit ici le mot de passe d’une machine : il ne quitte pas ce navigateur, et la machine reçoit sa clé chiffrée par ton code de synchro (le serveur ne la lit pas). Elle doit avoir « Autoriser le contrôle à distance » coché dans son CSM (Réglages › Synchronisation › Avancé), être allumée et CSM ouvert.</p></section>
    <section class="box"><h2><span class="grow">Mes salons</span><button class="btn sm" id="salonsLoad">Afficher</button></h2><div id="salons"><div class="empty" id="salonsNote"></div></div></section>
    <section class="box"><h2><span class="grow">Mon espace</span></h2><div class="pad stack">
      <p class="muted" style="margin:0">Une machine volée ou perdue ? <b>Coupe son accès</b> (réversible), puis <b>efface-la</b> : elle supprime les données de CSM à sa prochaine connexion. Elle connaît ton code : <b>change-le</b> aussi, surtout si un navigateur y était resté connecté à cette page. Tout perdu ? Bloque tout ton espace, le temps de reprendre la main.</p>
      <div id="spaceActs"></div>
      <p class="muted small" style="margin:0">Quelqu'un d'autre connaît ton code ? Seul un changement de code coupe vraiment l'accès : dans CSM, Réglages › Synchronisation › <b>Changer de code</b>, puis saisis le nouveau sur tes autres machines.</p>
    </div></section>
    <section class="box"><h2><span class="grow">Activité récente</span><button class="btn sm" id="export">Exporter (CSV)</button></h2><ul class="log" id="log"></ul></section>
    <section class="box danger"><h2><span class="grow">Supprimer mon espace</span></h2><div class="pad stack">
      <p class="muted" style="margin:0">Tout ce qui est en ligne est effacé (sessions, conversations, coffre, mémoire, chiffrés) et ton code de synchro ne marche plus, définitivement : tes machines gardent leurs données mais ne se synchronisent plus. Tes salons sont fermés. Pour repartir, crée un nouveau code dans CSM. <b>Irréversible.</b></p>
      <div><button class="btn bad" data-a="delspace">Supprimer mon espace…</button></div>
    </div></section>
  </main>
</section>

<dialog id="dlg"><form class="dlg" method="dialog" id="dlgForm"></form></dialog>
<div id="toasts" aria-live="polite"></div>

<script>/*REMOTE_CRYPTO*/</script>
<script>
var $ = function (s) { return document.querySelector(s); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var ONLINE = 15 * 60e3; // une machine se signale au plus toutes les 10 minutes
function ago(t) { if (!t) return 'jamais'; var s = Math.round((Date.now() - t) / 1000); if (s < 60) return "à l'instant"; var m = Math.round(s / 60); if (m < 60) return 'il y a ' + m + ' min'; var h = Math.round(m / 60); if (h < 48) return 'il y a ' + h + ' h'; return 'il y a ' + Math.round(h / 24) + ' j'; }
function when(t) { return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
var PARTS = { conversations: 'Conversations', config: 'Configuration de Claude', memory: 'Mémoire des sessions', claudemem: 'claude-mem', vault: 'Coffre' };
function older(a, b) { var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number); for (var k = 0; k < 3; k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) < (y[k] || 0); return false; }
function label(x) { return (x && (x.label || x.name)) || 'Machine'; }
function size(b) { b = b || 0; return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' Ko' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' Mo' : (b / 1073741824).toFixed(2) + ' Go'; }
function toast(msg, kind) { var t = document.createElement('div'); t.className = 'toast ' + (kind || 'ok'); t.textContent = msg; $('#toasts').append(t); setTimeout(function () { t.remove(); }, 4000); }

/* ---- clé d'accès : même dérivation que l'app (HKDF-SHA256, sel « csm-auth », info « v2 », 32 octets) ---- */
${SYNC_CODE_JS}
var key = '', data = null, wkey = null, ckey = null, webreqs = {}, storageErr = '', memToken = null; // memToken : jeton juste créé, gardé en mémoire tant qu'il est affiché
/* ---- 3.99.2 : « Ouvrir » sans mot de passe. La machine dépose sa clé web chiffrée par une clé tirée du code (sel
   « csm-webcode », info « v1 ») ; la page la déchiffre et la remet à l'onglet de pilotage (même origine) ---- */
async function codeKey(code) {
  var te = new TextEncoder();
  var base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('csm-webcode'), info: te.encode('v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
function openWeb(w) {
  var win = window.open('/web#' + w, '_blank'); // dans le clic (sinon bloqué) ; pas de noopener : la clé lui est remise
  if (!win) { toast('Fenêtre bloquée par le navigateur : autorise les fenêtres de cette page.', 'bad'); return; }
  var ready = false, payload = null;
  var send = function () { if (ready && payload) { win.postMessage(payload, location.origin); window.removeEventListener('message', onMsg); } };
  var onMsg = function (e) { if (e.origin === location.origin && e.source === win && e.data && e.data.t === 'csm-web-ready' && e.data.w === w) { ready = true; send(); } };
  window.addEventListener('message', onMsg);
  (async function () {
    try {
      var r = await fetch('/web-access/' + w + '/open', { method: 'POST', headers: { authorization: 'Bearer ' + key } });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || ('Erreur ' + r.status));
      var R = window.csmRemoteCrypto, e = R.unb64(j.envelope);
      var k = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: e.subarray(0, 12), additionalData: new TextEncoder().encode('csm-webcode|' + w) }, ckey, e.subarray(12)));
      payload = { t: 'csm-web-open', w: w, key: R.b64(k), auth: key };
    } catch (x) { payload = { t: 'csm-web-password', w: w, text: x.message + ' Saisis le mot de passe d’accès web.' }; }
    send();
  })();
}
/* ---- 3.99 : accès web créé d'ici. Clé tirée du code (sel « csm-webreq », info « v1 ») : chiffre la demande pour la
   machine (lib/remote/host.js), le serveur ne la lit pas ---- */
async function reqKey(code) {
  var te = new TextEncoder();
  var base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('csm-webreq'), info: te.encode('v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
}
async function wapi(method, body) {
  var r = await fetch('/web-request', { method: method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  var j = await r.json().catch(function () { return {}; });
  if (!r.ok) throw new Error(j.error || ('Erreur ' + r.status));
  return j;
}
async function loadReqs() { try { var j = await wapi('GET'); webreqs = {}; (j.requests || []).forEach(function (q) { webreqs[q.dev] = q; }); } catch (x) { } }
function askPassword(name) {
  return new Promise(function (resolve) {
    var dl = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = '<h2>Accès web à « ' + esc(name) + ' »</h2><p class="muted">Choisis le mot de passe qui sera demandé pour piloter cette machine depuis un navigateur. Il ne quitte pas ce navigateur. Un ancien mot de passe ne marchera plus.</p>'
      + '<div class="field"><label for="pw1">Mot de passe (12 caractères au moins)</label><input class="inp" id="pw1" type="password" autocomplete="new-password" minlength="12" maxlength="200"></div>'
      + '<div class="field"><label for="pw2">Encore une fois</label><input class="inp" id="pw2" type="password" autocomplete="new-password" maxlength="200"></div>'
      + '<div class="row"><button class="btn ghost" value="no">Annuler</button><button class="btn pri" id="dlgOk" value="ok" disabled>Créer l’accès web</button></div>';
    var a = f.querySelector('#pw1'), b = f.querySelector('#pw2'), ok = f.querySelector('#dlgOk');
    var check = function () { ok.disabled = a.value.length < 12 || a.value !== b.value; };
    a.addEventListener('input', check); b.addEventListener('input', check);
    dl.onclose = function () { var v = dl.returnValue === 'ok' ? a.value : null; a.value = b.value = ''; resolve(v); };
    dl.returnValue = ''; dl.showModal(); a.focus();
  });
}
async function createWeb(dev, name) {
  var pw = await askPassword(name); if (!pw) return;
  var R = window.csmRemoteCrypto, te = new TextEncoder(), link = data.web.find(function (l) { return l.dev === dev; });
  var K = R.rand(32), env = await R.webEnvelope(pw, K); pw = '';
  var plain = te.encode(JSON.stringify({ w: link ? link.w : '', key: R.b64(K), salt: env.salt, iter: env.iter, verifier: env.verifier, envelope: env.envelope }));
  var iv = R.rand(12), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode('csm-webreq|' + dev) }, wkey, plain));
  var box = new Uint8Array(iv.length + ct.length); box.set(iv); box.set(ct, iv.length);
  await wapi('POST', { dev: dev, box: R.b64(box) });
  webreqs[dev] = { dev: dev, state: 'pending', at: Date.now() }; render();
  toast('Demande envoyée à « ' + name + ' » : elle l’installe dès que CSM y est ouvert.');
  watchReq(dev, name, Date.now());
}
function watchReq(dev, name, since) {
  setTimeout(async function () {
    await loadReqs();
    var q = webreqs[dev];
    if (q && q.state === 'done') { toast('Accès web créé sur « ' + name + ' ».'); return load(); }
    if (q && q.state === 'refused') { render(); return toast('« ' + name + ' » a refusé : ' + (q.error || 'raison inconnue'), 'bad'); }
    render();
    if (Date.now() - since < 120e3) watchReq(dev, name, since);
  }, 3000);
}
async function api(p, body) {
  var r = await fetch('/account' + p, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  var j = await r.json().catch(function () { return {}; });
  if (!r.ok) { var e = new Error(j.error || ('Erreur ' + r.status)); e.status = r.status; e.body = j; throw e; }
  return j;
}

$('#loginForm').addEventListener('submit', async function (e) {
  e.preventDefault();
  var err = $('#err'), go = $('#go'), code = normalize($('#code').value);
  if (code.length < 16) { err.textContent = 'Saisis ton code de synchro (20 caractères).'; err.classList.add('on'); $('#code').focus(); return; }
  go.disabled = true; go.textContent = 'Ouverture…'; err.classList.remove('on');
  try {
    key = await accessKey(code);
    wkey = await reqKey(code);
    ckey = await codeKey(code);
    data = await api('');
    await loadReqs();
    until = 0;
    try { if ($('#remember').checked) until = kept && kept.c === code ? kept.exp : await remember(code); } catch (e) { }
    kept = null;
    tick();
    $('#code').value = ''; $('#login').hidden = true; $('#app').hidden = false; render();
    // ouverte depuis CSM pour la copie Drive : la carte est montrée, l'accord reste un clic de l'utilisateur
    if (toDrive && data.mirror) { toDrive = false; $('#storageBox').scrollIntoView({ block: 'center' }); var gb = $('#storage [data-a=gdconnect]'); if (gb) gb.focus(); }
  } catch (x) {
    key = '';
    err.textContent = x.status === 401 ? 'Code inconnu de ce serveur. Vérifie-le dans CSM › Réglages › Synchronisation.' : x.status === 410 ? 'Cet espace est en cours d’effacement.' : 'Ouverture impossible : ' + x.message;
    err.classList.add('on');
  } finally { go.disabled = false; go.textContent = 'Ouvrir mon espace'; }
});
async function load() { try { data = await api(''); await loadReqs(); render(); } catch (x) { toast(x.message, 'bad'); } }
$('#refresh').onclick = load;
// clés et données oubliées, retour à l'écran du code (déconnexion, départ vers Google)
function resetSession() { key = ''; data = null; wkey = null; ckey = null; webreqs = {}; storageErr = ''; memToken = null; $('#memory').innerHTML = ''; until = 0; $('#app').hidden = true; $('#login').hidden = false; }
// durée pendant laquelle ce navigateur garde l'espace ouvert (« Se souvenir de moi » : 30 jours)
var until = 0;
function leftText(ms) {
  var s = Math.max(0, Math.round(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? d + ' j ' + h + ' h' : h ? h + ' h ' + String(m).padStart(2, '0') : m + ':' + String(s % 60).padStart(2, '0');
}
function tick() {
  if (!key) return;
  if (until && until <= Date.now()) { forgetBrowser(); resetSession(); return; }
  $('#left').textContent = until ? 'Mémorisé · ' + leftText(until - Date.now()) : 'Jusqu’à la fermeture';
}
setInterval(tick, 1000);
$('#logout').onclick = function () { forgetBrowser(); resetSession(); $('#code').focus(); };
setInterval(function () { if (key && !document.hidden && !$('#dlg').open) load(); }, 60e3);

/* ---- « rester connecté » ---- */
// Ce navigateur garde le code chiffré (AES-256-GCM) ; la clé est sur le serveur, liée à un cookie HttpOnly. Couper ou effacer
// une machine retire ces clés : un ordinateur perdu ne rouvre plus l'espace. OLD_STORE : ancien format, repris une fois
var kept = null; // code relu au chargement { c, exp }
var STORE = 'csm_compte2', OLD_STORE = 'csm_compte', AAD = 'csm-compte|v1';
var unhex = function (h) { return new Uint8Array(h.match(/../g).map(function (x) { return parseInt(x, 16); })); };
async function boxKey(k) { return crypto.subtle.importKey('raw', unhex(k), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function remember(code) {
  var r = await fetch('/account/session', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: '{}', cache: 'no-store' });
  localStorage.removeItem(OLD_STORE);
  if (!r.ok) return 0;
  var j = await r.json(), R = window.csmRemoteCrypto, iv = R.rand(12), te = new TextEncoder();
  var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(AAD) }, await boxKey(j.k), te.encode(code)));
  localStorage.setItem(STORE, JSON.stringify({ iv: R.b64(iv), ct: R.b64(ct), exp: j.exp }));
  return j.exp;
}
function readStore(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
async function recall() {
  var old = readStore(OLD_STORE); // ancien format : repris une fois, puis remplacé
  if (old && old.c && old.exp > Date.now()) return { c: old.c, exp: 0 };
  var s = readStore(STORE);
  if (!s || !(s.exp > Date.now())) { forgetStore(); return null; }
  var r = await fetch('/account/session', { cache: 'no-store' });
  if (r.status === 404) forgetStore(); // session retirée (machine coupée ou effacée, navigateurs déconnectés)
  if (!r.ok) return null;
  var j = await r.json(), R = window.csmRemoteCrypto;
  var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: R.unb64(s.iv), additionalData: new TextEncoder().encode(AAD) }, await boxKey(j.k), R.unb64(s.ct));
  return { c: new TextDecoder().decode(pt), exp: Math.min(j.exp, s.exp) };
}
function forgetStore() { try { localStorage.removeItem(STORE); localStorage.removeItem(OLD_STORE); } catch (e) { } }
function forgetBrowser() { forgetStore(); fetch('/account/session', { method: 'DELETE' }).catch(function () { }); }
/* ---- fin « rester connecté » ---- */
/* ---- carte Stockage ---- */
// Fonction pure (testée hors navigateur, test/account-page.test.js) : m = mirror de GET /account ({ on, state, late, since, at }),
// err = message d'une action ratée (échappé). Une date invalide n'est jamais affichée telle quelle.
function day(t) { return typeof t === 'number' && t > 0 ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; }
function mirrorHtml(m, err) {
  var h, since = day(m && m.since);
  if (m && m.on === true) {
    var late = Math.max(0, Math.floor(Number(m.late)) || 0);
    h = (m.state === 'broken'
      ? '<div><span class="tag bad">Google Drive déconnecté, rebranchez-le</span></div><div><button class="btn pri" data-a="gdconnect">Rebrancher Google Drive</button></div>'
      : m.state === 'late' ? '<div><span class="tag warn">Copie en retard (' + late + ')</span></div>' : '<div><span class="tag ok">Copie à jour</span></div>')
      + (since ? '<p class="muted small" style="margin:0">Copie activée le ' + esc(since) + '.</p>' : '')
      + '<p class="muted" style="margin:0">Tes données restent sur ce serveur, qui sert la synchro. Une copie, chiffrée par tes machines (Google ne peut pas la lire), est rangée dans le dossier « CSM Sync » de ton Google Drive.</p>'
      + '<div class="stack"><label class="small" id="gdopt" hidden><input type="checkbox" id="gdtrash"> Mettre aussi le dossier « CSM Sync » à la corbeille de Google Drive</label>'
      + '<div><button class="btn bad" data-a="gdstop">Arrêter la copie</button></div>'
      + '<p class="muted small" style="margin:0">Arrêter la copie ne touche pas à tes données sur ce serveur ni à tes machines. Sans la case, le dossier reste dans ton Drive (il n’est plus mis à jour).</p></div>';
  } else {
    h = '<p class="muted" style="margin:0">Tes données (chiffrées par tes machines avant l’envoi) sont rangées sur ce serveur. Tu peux en garder aussi une copie dans ton Google Drive, toujours chiffrée : le serveur reste la référence, rien ne change pour tes machines.</p>'
      + '<div><button class="btn pri" data-a="gdconnect">Copier aussi dans mon Google Drive</button></div>'
      + '<p class="muted small" style="margin:0">Google affiche « Application non vérifiée » : clique sur <b>Paramètres avancés</b> › <b>Continuer</b>. L’application n’a accès qu’aux fichiers qu’elle crée dans ton Drive, rien d’autre. Tu reviens ensuite ici et tu devras ressaisir ton code.</p>';
  }
  return h + (err ? '<div class="err on" role="alert" style="margin:0">' + esc(err) + '</div>' : '');
}
/* ---- fin carte Stockage ---- */
/* ---- carte Mémoire IA ---- */
// Fonction pure (testée hors navigateur, test/account-page.test.js) : m = memory de GET /account ({ on, since, items, bytes,
// tokens, max, mcpUrl }), o = { host : serveur nommé, token : { label, token } juste créé, montré une seule fois }.
function memoryTokenRow(k) {
  var used = typeof k.lastUsed === 'number' ? 'dernier usage ' + ago(k.lastUsed) : 'jamais utilisé', made = day(k.created);
  return '<div class="row"><div class="grow"><b>' + esc(k.label) + '</b><div class="muted small">' + (made ? 'Créé le ' + esc(made) + ' · ' : '') + esc(used) + '</div></div>'
    + '<button class="btn bad sm" data-a="memrevoke" data-id="' + esc(k.id) + '">Révoquer</button></div>';
}
function memoryAppRow(k) {
  var used = typeof k.lastUsed === 'number' ? 'dernier usage ' + ago(k.lastUsed) : 'jamais utilisé', made = day(k.created);
  return '<div class="row"><div class="grow"><b><bdi>' + esc(k.label) + '</bdi></b> <span class="muted small">(nom donné par l’application) · ' + esc(k.host) + '</span><div class="muted small">' + (made ? 'Autorisée le ' + esc(made) + ' · ' : '') + esc(used) + '</div></div>'
    + '<button class="btn bad sm" data-a="memrevoke" data-id="' + esc(k.id) + '">Révoquer</button></div>';
}
function memoryNewToken(t) {
  return '<div class="stack" role="status" style="gap:8px"><div><b>Jeton « ' + esc(t.label) + ' » créé.</b> Copie-le maintenant : sa valeur ne sera plus montrée.</div>'
    + '<input class="inp code" id="memValue" readonly aria-label="Valeur du jeton" value="' + esc(t.token) + '">'
    + '<div><button class="btn pri sm" data-a="memcopy">Copier</button> <button class="btn sm" data-a="memdone">C’est noté, masquer</button></div></div>';
}
function memoryHtml(m, o) {
  var host = '<b>' + esc(o.host) + '</b>', warn = 'l’administrateur de ' + host + ' pourra lire la mémoire de ce compte';
  if (m && m.suspended) {
    return '<div><span class="tag warn">Fonction coupée sur ce serveur</span></div>'
      + '<p style="margin:0">La mémoire lisible est coupée sur ce serveur pour l’instant : rien n’y est envoyé ni cherché. ' + (m.on === true ? 'Les fiches déjà envoyées y sont encore.' : '<b>Effacement des fiches demandé : il sera fait au retour de la fonction.</b>') + '</p>'
      + (m.on === true ? '<div><button class="btn bad" data-a="memoff">Désactiver…</button></div>' : '');
  }
  if (!m || m.on !== true) {
    return '<div><span class="tag">Chiffrée de bout en bout</span></div>'
      + (m && m.purging ? '<p style="margin:0"><b>Effacement des fiches en cours sur le serveur.</b></p>' : '')
      + '<p class="muted" style="margin:0">Tes machines se partagent la mémoire IA (résumés et observations de tes sessions) chiffrée : ce serveur ne peut pas la lire. <b>En l’activant</b>, tu peux brancher ChatGPT, Claude.ai, Vibe ou un script pour qu’ils retrouvent ce que tu as fait et décidé (lecture seule), et la recherche par le sens se fait ici, sans modèle ni index sur chaque machine.</p>'
      + '<p style="margin:0">Si tu l’actives, ' + warn + '. L’activation doit ensuite être confirmée dans l’app, sur chaque machine.</p>'
      + '<div><button class="btn pri" data-a="memon">Activer…</button></div>';
  }
  var known = typeof m.items === 'number' && typeof m.bytes === 'number', since = day(m.since), tokens = m.tokens || [], apps = m.apps || [], full = tokens.length >= (Number(m.max) || 10);
  var count = m.busy ? 'Nombre de fiches pas relu : trop d’affichages, réessaie dans une minute.' : !known ? 'Nombre de fiches inconnu : le service mémoire ne répond pas.' : m.items ? m.items + (m.items > 1 ? ' fiches' : ' fiche') + ' · ' + size(m.bytes) + ' sur le serveur' : 'Aucune fiche sur le serveur pour l’instant.';
  return '<div><span class="tag warn">Lisible par ' + esc(o.host) + '</span></div>'
    + '<p style="margin:0"><b>' + count + '</b>' + (since ? ' <span class="muted small">Activée le ' + esc(since) + '.</span>' : '') + '</p>'
    + '<p class="muted" style="margin:0">L’administrateur de ' + host + ' peut lire la mémoire de ce compte. Une machine n’envoie ses fiches qu’après confirmation dans l’app : Réglages › Mémoire, case « Mémoire commune ».</p>'
    + '<div><button class="btn bad" data-a="memoff">Désactiver…</button></div>'
    + '<div><b>Applications connectées</b><p class="muted" style="margin:4px 0 0">ChatGPT ou Claude.ai, branchés par leur bouton d’ajout de connecteur : lecture seule de la mémoire. <b>Les résultats partent chez leur fournisseur.</b></p></div>'
    + (apps.length ? '<div>' + apps.map(memoryAppRow).join('') + '</div>' : '<p class="muted small" style="margin:0">Aucune application connectée.</p>')
    + '<details class="small"><summary>Brancher ChatGPT ou Claude.ai</summary><p class="muted" style="margin:6px 0">Ajoute un connecteur personnalisé (serveur MCP), selon ton offre, avec cette adresse exacte, sans barre à la fin : <span class="code">' + esc(m.mcpUrl) + '</span></p>'
    + '<p class="muted" style="margin:6px 0">Claude.ai : Paramètres › Connecteurs › Ajouter un connecteur personnalisé. ChatGPT : Plugins › « + » › Add custom MCP server. Une page de ce serveur s’ouvre : vérifie le nom et le site affichés, saisis ton code de synchro, puis « Autoriser ».</p></details>'
    + '<div><b>Accès pour d’autres IA</b><p class="muted" style="margin:4px 0 0">Un jeton donne la mémoire de ce compte en lecture seule (chercher, lire), rien d’autre. <b>Les résultats partent chez le fournisseur de cette IA</b> : ne le donne qu’à une IA à qui tu confierais ces notes.</p></div>'
    + (o.token ? memoryNewToken(o.token) : '')
    + (tokens.length ? '<div>' + tokens.map(memoryTokenRow).join('') + '</div>' : '<p class="muted small" style="margin:0">Aucun jeton.</p>')
    + '<div><button class="btn" data-a="memtok"' + (full ? ' disabled' : '') + '>Créer un jeton…</button>' + (full ? ' <span class="muted small">' + (Number(m.max) || 10) + ' jetons au plus : révoques-en un d’abord.</span>' : '') + '</div>'
    + '<details class="small"><summary>Brancher une IA (serveur MCP)</summary><p class="muted" style="margin:6px 0">Adresse du serveur MCP (Streamable HTTP) : <span class="code">' + esc(m.mcpUrl) + '</span><br>En-tête : <span class="code">Authorization: Bearer &lt;jeton&gt;</span> ; jamais le jeton dans l’adresse.</p>'
    + '<p class="muted" style="margin:6px 0">Vibe : dans <span class="code">~/.vibe/config.toml</span>, avec le jeton dans la variable d’environnement <span class="code">CSM_MEMOIRE_TOKEN</span> :</p>'
    + '<pre class="code" style="margin:0;overflow:auto">[[mcp_servers]]\nname = "csm-memoire"\ntransport = "streamable-http"\nurl = "' + esc(m.mcpUrl) + '"\napi_key_env = "CSM_MEMOIRE_TOKEN"</pre></details>';
}
/* ---- fin carte Mémoire IA ---- */
/* ---- adresse de Google ---- */
// La page ne suit que https://accounts.google.com (port par défaut, sans identifiants) ; servie sur localhost /
// 127.0.0.1 (tests), elle accepte aussi le faux Google local (http(s), hôte localhost / 127.0.0.1).
function googleAuthOk(u, here) {
  var x;
  if (typeof u !== 'string') return false;
  try { x = new URL(u); } catch (e) { return false; }
  if (x.username || x.password) return false;
  if (x.protocol === 'https:' && x.hostname === 'accounts.google.com' && x.port === '') return true;
  var local = function (h) { return h === 'localhost' || h === '127.0.0.1'; };
  return local(here) && local(x.hostname) && (x.protocol === 'http:' || x.protocol === 'https:');
}
/* ---- fin adresse de Google ---- */
// Copier : le serveur rend l'adresse de Google (et pose son cookie) ; la page s'y rend après avoir oublié les clés :
// au retour, le code est à ressaisir.
async function mirrorConnect() {
  storageErr = '';
  try {
    var g = await api('/gdrive/connect', {});
    if (!googleAuthOk(g.url, location.hostname)) throw new Error('Adresse de Google invalide : réessaie plus tard.');
    resetSession();
    location.assign(g.url);
  } catch (x) { storageErr = x.message; if (data) render(); }
}

// ADV-11 : boutons de la carte désactivés pendant un appel (pas de double envoi)
async function storageBusy(fn) {
  var bs = Array.prototype.slice.call(document.querySelectorAll('#storage button, #storage input'));
  bs.forEach(function (x) { x.disabled = true; });
  try { await fn(); } finally { bs.forEach(function (x) { x.disabled = false; }); }
}
// Arrêter : confirmation, puis le serveur retire la copie (le dossier part à la corbeille si la case est cochée)
async function mirrorStop() {
  var box = $('#gdtrash'), trash = !!(box && box.checked);
  if (!(await ask({ title: 'Arrêter la copie dans Google Drive ?', text: 'Tes données restent sur ce serveur et sur tes machines ; seule la copie s’arrête. ' + (trash ? 'Le dossier « CSM Sync » part à la corbeille de ton Google Drive (récupérable 30 jours).' : 'Le dossier « CSM Sync » reste dans ton Google Drive, sans mise à jour.') + ' L’accès de l’application à ton Drive est retiré. Tu pourras réactiver la copie plus tard.', ok: 'Arrêter la copie', danger: true }))) return;
  storageErr = '';
  await storageBusy(async function () {
    try { await api('/gdrive/disconnect', { trash: trash }); toast('Copie Google Drive arrêtée'); }
    catch (x) { storageErr = x.message; }
  });
  await load();
}

var ACTOR = { admin: 'Administrateur', compte: 'Page Mon compte', machine: 'Une machine', serveur: 'Serveur' };
function render() {
  var d = data, blocks = {}, wipes = {};
  d.deviceBlocks.forEach(function (b) { blocks[b.dev] = b; });
  d.wipes.forEach(function (w) { if (!wipes[w.dev]) wipes[w.dev] = w; });
  $('#who').textContent = d.user ? 'Espace de ' + d.user : 'Mon espace';
  $('#banner').innerHTML = d.blocked ? '<div class="banner"><div class="grow"><b>Espace bloqué</b> ' + (d.blocked.by === 'admin' ? 'par l’administrateur du serveur' : 'depuis cette page') + ' le ' + esc(when(d.blocked.at)) + '. Aucune de tes machines ne se synchronise.' + (d.blocked.by === 'admin' ? ' Contacte l’administrateur pour le lever.' : '') + '</div>'
    + (d.blocked.by === 'admin' ? '' : '<button class="btn pri sm" data-a="unblock">Débloquer</button>') + '</div>' : '';
  if (d.access) $('#banner').innerHTML += '<div class="banner"><div class="grow"><b>' + (d.access.readonly ? 'Accès terminé' : 'Accès à durée') + '</b> ' + (Date.now() > d.access.closes ? 'depuis le ' + esc(when(d.access.until)) + ' : synchro fermée' : d.access.readonly ? 'lecture seule jusqu’au ' + esc(when(d.access.closes)) : 'jusqu’au ' + esc(when(d.access.until))) + '. Pour prolonger, demande au propriétaire du serveur. Rien n’est effacé.</div></div>';
  var pct = d.max ? Math.min(100, Math.round((d.bytes + (d.rows || 0) + (d.files || 0)) / d.max * 100)) : 0, on = d.devices.filter(function (x) { return x.seen && Date.now() - x.seen < ONLINE; }).length;
  $('#stats').innerHTML = '<div class="stat"><b>' + d.devices.length + '</b><span>Machines · ' + on + ' en ligne</span></div>'
    + '<div class="stat"><b>' + d.sessions + '</b><span>Éléments synchronisés</span></div>'
    + '<div class="stat"><b>' + size(d.bytes + (d.rows || 0) + (d.files || 0)) + '</b><span>sur ' + (d.max ? size(d.max) : '—') + ' (' + pct + ' %)</span><div class="gauge"><i style="width:' + pct + '%"></i></div>'
    + (d.rows || d.files ? '<div class="muted small">dont ' + size((d.rows || 0) + (d.files || 0)) + ' de listes et de fichiers en transit</div>' : '')
    + '<div class="parts">' + Object.keys(d.parts || {}).sort(function (a, b) { return d.parts[b].bytes - d.parts[a].bytes; }).map(function (k) { return '<div><span>' + esc(PARTS[k] || k) + ' (' + d.parts[k].n + ')</span><span>' + size(d.parts[k].bytes) + '</span></div>'; }).join('') + '</div></div>';
  $('#storageBox').hidden = !d.mirror;
  $('#storage').innerHTML = d.mirror ? mirrorHtml(d.mirror, storageErr) : '';
  var help = $('#memory details'), open = !!(help && help.open); // aide gardée ouverte à l'actualisation
  $('#memoryBox').hidden = !d.memory;
  $('#memory').innerHTML = d.memory ? memoryHtml(d.memory, { host: location.host, token: memToken }) : '';
  if (open && $('#memory details')) $('#memory details').open = true;
  $('#devs').innerHTML = d.devices.length ? d.devices.map(function (x) {
    var online = x.seen && Date.now() - x.seen < ONLINE, b = blocks[x.dev], w = wipes[x.dev];
    var tags = (b ? '<span class="tag bad">Accès coupé' + (b.origin === 'admin' ? ' (administrateur)' : '') + '</span>' : '') + (w && !w.done ? '<span class="tag warn">Effacement en attente</span>' : '');
    var acts = (b ? (b.origin === 'admin' ? '' : '<button class="btn sm" data-a="restore" data-dev="' + esc(x.dev) + '">Rétablir l’accès</button>') : '<button class="btn bad sm" data-a="cut" data-dev="' + esc(x.dev) + '">Couper l’accès</button>')
      + (w && !w.done ? '<button class="btn sm" data-a="cancel" data-dev="' + esc(x.dev) + '">Annuler l’effacement</button>' : d.wipeHere === false ? '' : '<button class="btn bad sm" data-a="wipe" data-dev="' + esc(x.dev) + '">Effacer</button>');
    var old = x.ver && d.latest && older(x.ver, d.latest) ? ' <span class="tag warn">À mettre à jour</span>' : '';
    return '<div class="dev"><span class="dot' + (online ? ' on' : '') + '" title="' + (online ? 'En ligne' : 'Hors ligne') + '"></span><div class="grow"><b>' + esc(label(x)) + '</b> ' + tags
      + '<div class="muted small">' + (online ? 'En ligne' : 'Vue ' + ago(x.seen)) + (x.ver ? ' · CSM ' + esc(x.ver) + old : '') + (x.label && x.name && x.label !== x.name ? ' · nom d’origine : ' + esc(x.name) : '') + ' · <span class="code">' + esc(x.dev) + '</span>'
      + ' <button class="linkbtn" data-a="rename" data-dev="' + esc(x.dev) + '">Renommer</button>' + (online ? '' : '<button class="linkbtn" data-a="forget" data-dev="' + esc(x.dev) + '">Retirer de la liste</button>') + '</div></div>' + acts + '</div>';
  }).join('') : '<div class="empty">Aucune machine vue récemment.</div>';
  // machines qui attendent un accord, machines effacées gardées à l'écart, navigateurs restés connectés
  var here = d.devices.map(function (x) { return x.dev; });
  $('#devs').innerHTML += (d.pending || []).map(function (x) {
    return '<div class="dev"><span class="dot"></span><div class="grow"><b>' + esc(x.name || 'Machine') + '</b> <span class="tag warn">' + (x.joined ? 'Ajoutée : à confirmer dans CSM' : 'À approuver') + '</span><div class="muted small">Demande ' + ago(x.at) + ' · <span class="code">' + esc(x.dev) + '</span>. ' + (x.admin ? 'Nombre de machines atteint : elle attend l’accord du propriétaire du serveur.</div></div></div>' : 'N’approuve que si cette machine affiche le code <b class="code">' + esc(x.code || '?') + '</b> (Réglages › Synchronisation) ; sinon refuse-la et change de code.</div></div>'
      + '<button class="btn pri sm" data-a="approve" data-dev="' + esc(x.dev) + '">Approuver</button><button class="btn bad sm" data-a="cut" data-dev="' + esc(x.dev) + '">Refuser</button></div>');
  }).join('') + d.wipes.filter(function (w) { return w.done && here.indexOf(w.dev) < 0; }).map(function (w) {
    return '<div class="dev"><span class="dot"></span><div class="grow"><b>Machine effacée</b> <span class="code">' + esc(w.dev) + '</span><div class="muted small">Effacement déclaré par la machine le ' + esc(when(w.done)) + '. Elle reste refusée ; perdue ou volée : change aussi de code.</div></div><button class="btn sm" data-a="readmit" data-dev="' + esc(w.dev) + '">Oublier</button></div>';
  }).join('') + (d.wipeHere === false && d.devices.length ? '<div class="muted small" style="padding:10px 16px">Pour effacer une machine à distance : Claude Sessions, sur une de tes machines, Réglages › Sécurité. D’ici, tu peux couper son accès tout de suite.</div>' : '') + (d.browsers ? '<div class="dev"><span class="dot"></span><div class="grow"><b>Navigateurs restés connectés à cette page</b><div class="muted small">' + d.browsers + '</div></div><button class="btn sm" data-a="browsers">Tout déconnecter</button></div>' : '');
  var names = {}; d.devices.forEach(function (x) { names[x.dev] = label(x); });
  var REQ = { pending: 'Demande en attente : la machine l’installe dès que CSM y est ouvert', refused: 'Refusée par la machine', done: 'Accès web créé' };
  $('#web').innerHTML = d.devices.map(function (x) {
    var l = d.web.find(function (y) { return y.dev === x.dev; }), q = webreqs[x.dev];
    var st = q && q.state !== 'done' ? '<div class="muted small">' + esc(REQ[q.state] || q.state) + (q.error ? ' : ' + esc(q.error) : '') + ' · ' + ago(q.at) + '</div>' : '';
    if (!l) return '<div class="row"><div class="grow"><b>' + esc(label(x)) + '</b><div class="muted small">Pas d’accès web</div>' + st + '</div>'
      + '<button class="btn sm" data-a="webnew" data-dev="' + esc(x.dev) + '"' + (q && q.state === 'pending' ? ' disabled' : '') + '>Créer l’accès web…</button></div>';
    return '<div class="row"><div class="grow"><b>' + esc(label(x)) + '</b> <span class="code">' + esc(l.w.slice(0, 8)) + '…</span><div class="muted small">Mot de passe posé ' + ago(l.updatedAt) + (l.failsRecent ? ' · <b>' + l.failsRecent + ' mauvais mot(s) de passe dans l’heure</b>' : '') + '</div>' + st + '</div>'
      + '<button class="btn pri sm" data-a="webopen" data-w="' + esc(l.w) + '" data-dev="' + esc(x.dev) + '" title="Piloter cette machine depuis ce navigateur, sans mot de passe (tu es déjà connecté avec ton code)">Ouvrir</button>'
      + '<button class="btn sm" data-a="webnew" data-dev="' + esc(x.dev) + '"' + (q && q.state === 'pending' ? ' disabled' : '') + '>Changer le mot de passe…</button>'
      + '<button class="btn bad sm" data-a="revoke" data-w="' + esc(l.w) + '">Révoquer</button></div>';
  }).join('') || '<div class="empty">Aucune machine vue récemment.</div>';
  $('#salonsNote').textContent = d.salons ? d.salons + ' salon(s) créé(s) depuis cet espace (depuis la 3.94). Le serveur ne lit pas les messages.' : 'Aucun salon créé depuis cet espace (depuis la 3.94).';
  $('#salonsLoad').hidden = !d.salons;
  $('#spaceActs').innerHTML = d.blocked ? (d.blocked.by === 'admin' ? '<span class="tag bad">Bloqué par l’administrateur</span>' : '<button class="btn pri" data-a="unblock">Débloquer mon espace</button>') : '<button class="btn bad" data-a="block">Bloquer tout mon espace</button>';
  $('#log').innerHTML = d.log.length ? d.log.map(function (l) {
    var dev = l.dev ? names[l.dev] || l.detail || l.dev : '';
    return '<li><time>' + esc(when(l.at)) + '</time><span><b>' + esc(l.action) + '</b>' + (dev ? ' · ' + esc(dev) : '') + ' <span class="muted">(' + esc(ACTOR[l.actor] || l.actor) + ')</span></span></li>';
  }).join('') : '<li class="empty">Rien pour l’instant.</li>';
}

function askText(title, text, value) {
  return new Promise(function (resolve) {
    var dl = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = '<h2>' + esc(title) + '</h2><p class="muted">' + esc(text) + '</p><div class="field"><label for="dlgIn">Nom</label><input class="inp" id="dlgIn" maxlength="80" autocomplete="off" value="' + esc(value) + '"></div>'
      + '<div class="row" style="border:0;padding:0;justify-content:flex-end"><button class="btn ghost" value="no">Annuler</button><button class="btn pri" value="ok">Enregistrer</button></div>';
    var input = f.querySelector('#dlgIn');
    dl.onclose = function () { resolve(dl.returnValue === 'ok' ? input.value.trim() : null); };
    dl.returnValue = ''; dl.showModal(); input.focus(); input.select();
  });
}
async function loadSalons() {
  try {
    var j = await api('/salons');
    $('#salons').innerHTML = j.salons.length ? j.salons.map(function (r) {
      return '<div class="row"><div class="grow"><b>Salon du ' + esc(when(r.at)) + '</b> <span class="code">' + esc(r.id.slice(0, 8)) + '…</span><div class="muted small">' + (r.closed ? 'Fermé' : (r.messages || 0) + ' message(s)' + (r.last ? ', dernier ' + ago(r.last) : '') + ' · ' + (r.sockets || 0) + ' connecté(s)') + '</div></div>'
        + (r.closed ? '<span class="tag">Fermé</span>' : '<button class="btn bad sm" data-a="closesalon" data-id="' + esc(r.id) + '">Fermer</button>') + '</div>';
    }).join('') : '<div class="empty">Aucun salon.</div>';
    $('#salonsLoad').textContent = 'Actualiser';
  } catch (x) { toast(x.message, 'bad'); }
}
// cellule CSV : une valeur qui commence comme une formule de tableur (=, +, -, @, tabulation) est rendue inerte
function csvCell(v) { v = String(v == null ? '' : v); return '"' + (/^[\s]*[=+\-@]|^[\t\r]/.test(v) ? "'" : '') + v.replace(/"/g, '""') + '"'; }
$('#salonsLoad').onclick = loadSalons;
$('#export').onclick = async function () {
  try {
    var j = await api('/log'), names = {}; (data.devices || []).forEach(function (x) { names[x.dev] = label(x); });
    while (j.before) { var more = await api('/log?before=' + j.before); j = { items: j.items.concat(more.items), before: j.items.length < 20000 ? more.before : 0 }; }
    var q = csvCell;
    var csv = ['date;action;machine;par;détail'].concat(j.items.map(function (l) { return [new Date(l.at).toISOString(), l.action, names[l.dev] || l.dev, ACTOR[l.actor] || l.actor, l.detail].map(q).join(';'); })).join(String.fromCharCode(13, 10));
    var url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
    var link = document.createElement('a'); link.href = url; link.download = 'csm-activite-' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.append(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  } catch (x) { toast(x.message, 'bad'); }
};
function ask(o) {
  return new Promise(function (resolve) {
    var dl = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = '<h2>' + esc(o.title) + '</h2><p class="muted">' + o.text + '</p>'
      + (o.must ? '<div class="field"><label for="dlgIn">Tape ' + esc(o.must) + ' pour confirmer</label><input class="inp" id="dlgIn" autocomplete="off" placeholder="' + esc(o.must) + '"></div>' : '')
      + '<div class="row"><button class="btn ghost" value="no">Annuler</button><button class="btn ' + (o.danger ? 'badfill' : 'pri') + '" id="dlgOk" value="ok">' + esc(o.ok) + '</button></div>';
    var input = f.querySelector('#dlgIn'), ok = f.querySelector('#dlgOk');
    if (o.must) { ok.disabled = true; input.addEventListener('input', function () { ok.disabled = input.value.trim().toUpperCase() !== o.must; }); }
    dl.onclose = function () { resolve(dl.returnValue === 'ok'); };
    dl.returnValue = ''; dl.showModal(); (input || ok).focus();
  });
}
document.addEventListener('click', async function (e) {
  var b = e.target.closest('button[data-a]'); if (!b || !data) return;
  var a = b.dataset.a, dev = b.dataset.dev, x = dev && data.devices.find(function (d) { return d.dev === dev; }), name = x ? label(x) : dev;
  try {
    if (a === 'cut') { if (!(await ask({ title: 'Couper l’accès de « ' + name + ' » ?', text: 'Elle ne peut plus se synchroniser ni rien recevoir de tes autres machines, et les navigateurs restés connectés ici sont déconnectés. Ses données restent sur elle ; tu peux rétablir l’accès depuis Claude Sessions sur une autre machine (Réglages › Sécurité). Tes machines en version antérieure à la 3.128 attendent leur mise à jour tant que cet accès est coupé.', ok: 'Couper l’accès', danger: true }))) return; await api('/device', { dev: dev, blocked: true }); toast('Accès coupé pour ' + name); }
    if (a === 'approve') { await api('/device-approve', { dev: dev }); toast('Machine approuvée'); }
    if (a === 'readmit') { await api('/forget', { dev: dev }); toast('Machine oubliée'); }
    if (a === 'browsers') { await api('/browsers-close', {}); forgetStore(); until = 0; toast('Navigateurs déconnectés'); }
    if (a === 'restore') { await api('/device', { dev: dev, blocked: false }); toast('Accès rétabli pour ' + name); }
    if (a === 'wipe') { if (!(await ask({ title: 'Effacer « ' + name + ' » ?', text: 'À sa prochaine connexion, cette machine efface toutes les données de CSM et les conversations de ses sessions, puis repart vierge. <b>Irréversible.</b> Tes autres machines ne sont pas touchées. Perdue ou volée : change aussi de code, dans CSM (elle le connaît).', must: 'EFFACER', ok: 'Effacer la machine', danger: true }))) return; await api('/wipe', { dev: dev }); toast('Effacement demandé pour ' + name); }
    if (a === 'cancel') { await api('/wipe', { dev: dev, cancel: true }); toast('Effacement annulé'); }
    if (a === 'block') { if (!(await ask({ title: 'Bloquer tout ton espace ?', text: 'Toutes tes machines perdent aussitôt l’accès au serveur (synchro, salons). Rien n’est effacé ; tu pourras débloquer ici avec ton code.', ok: 'Bloquer', danger: true }))) return; await api('/block', { blocked: true }); toast('Espace bloqué'); }
    if (a === 'unblock') { await api('/block', { blocked: false }); toast('Espace débloqué'); }
    if (a === 'rename') { var nn = await askText('Renommer « ' + name + ' »', 'Visible ici, dans CSM (Réglages › Sécurité) et pour l’administrateur. Vide : nom d’origine.', (x && x.label) || ''); if (nn === null) return; await api('/device-name', { dev: dev, name: nn }); toast('Machine renommée'); }
    if (a === 'gdconnect') { await storageBusy(mirrorConnect); return; }
    if (a === 'gdstop') { var o = $('#gdopt'); if (o && o.hidden) { o.hidden = false; b.textContent = 'Confirmer l’arrêt'; return; } await mirrorStop(); return; }
    if (a === 'memon') { if (!(await ask({ title: 'Rendre la mémoire IA lisible par le serveur ?', text: 'L’administrateur de <b>' + esc(location.host) + '</b> pourra lire la mémoire de ce compte. Rien ne part tant que tu n’as pas confirmé dans l’app, sur chaque machine (Réglages › Mémoire).', ok: 'Activer' }))) return; await api('/memory', { on: true }); toast('Mémoire IA activée : confirme dans l’app, sur chaque machine'); }
    if (a === 'memoff') { if (!(await ask({ title: 'Désactiver la mémoire lisible par le serveur ?', text: '<b>Toutes les fiches et leur index sont effacés de ce serveur.</b> Tes machines arrêtent d’en envoyer, et tous les jetons et toutes les applications connectées sont révoqués. La mémoire reste sur tes machines, chiffrée entre elles.', must: 'DÉSACTIVER', ok: 'Désactiver', danger: true }))) return; var mo = await api('/memory', { on: false }); memToken = null; toast(mo && mo.purged === false ? 'Mémoire IA désactivée, accès révoqués. L’effacement des fiches est repris automatiquement.' : 'Mémoire IA désactivée, fiches effacées, accès révoqués'); }
    if (a === 'memtok') { var ml = await askText('Nouveau jeton de lecture', 'Nom de l’IA ou du script qui s’en servira, pour le reconnaître dans la liste. Les résultats de ses recherches partiront chez son fournisseur.', ''); if (ml === null) return; memToken = await api('/memory/tokens', { label: ml.slice(0, 60) }); }
    if (a === 'memcopy') { try { await navigator.clipboard.writeText(memToken.token); toast('Jeton copié'); } catch (x3) { $('#memValue').select(); toast('Copie refusée par le navigateur : le jeton est sélectionné, copie-le au clavier.', 'bad'); } return; }
    if (a === 'memdone') { memToken = null; render(); return; }
    if (a === 'memrevoke') { if (!(await ask({ title: 'Révoquer cet accès ?', text: 'L’IA qui s’en sert perd aussitôt l’accès à ta mémoire. Tu pourras le redonner plus tard.', ok: 'Révoquer', danger: true }))) return; await api('/memory/revoke', { id: b.dataset.id }); toast('Accès révoqué'); }
    if (a === 'forget') { if (!(await ask({ title: 'Retirer « ' + name + ' » de la liste ?', text: 'Pour une machine qui n’existe plus. Si elle se reconnecte, elle réapparaît (et tu seras prévenu) ; pour l’en empêcher, coupe plutôt son accès.', ok: 'Retirer' }))) return; await api('/forget', { dev: dev }); toast('Machine retirée'); }
    if (a === 'webnew') { await createWeb(dev, name); return; }
    if (a === 'webopen') { openWeb(b.dataset.w); return; }
    if (a === 'revoke') { if (!(await ask({ title: 'Révoquer ce lien ?', text: 'Plus personne ne pourra piloter cette machine par ce lien, même avec le mot de passe ; ceux qui l’utilisent sont déconnectés. Tu pourras en recréer un depuis CSM.', ok: 'Révoquer', danger: true }))) return; await api('/web', { w: b.dataset.w }); toast('Lien révoqué'); }
    if (a === 'closesalon') { if (!(await ask({ title: 'Fermer ce salon ?', text: 'Ses messages sont effacés et les deux personnes sont déconnectées. Irréversible.', ok: 'Fermer', danger: true }))) return; await api('/salon-close', { id: b.dataset.id }); toast('Salon fermé'); loadSalons(); }
    if (a === 'delspace') {
      if (!(await ask({ title: 'Supprimer tout ton espace ?', text: 'Données en ligne effacées et code de synchro désactivé pour toutes tes machines. <b>Irréversible.</b>', must: 'SUPPRIMER', ok: 'Supprimer mon espace', danger: true }))) return;
      await api('/delete-space', { confirm: 'SUPPRIMER' });
      resetSession();
      var er = $('#err'); er.textContent = 'Espace supprimé. Crée un nouveau code dans CSM pour repartir.'; er.classList.add('on'); return;
    }
    await load();
  } catch (x2) { toast(x2.message, 'bad'); }
});
// ouverte depuis CSM (« Mon compte ») : le code arrive dans le fragment #code=… (jamais envoyé au serveur), effacé
// aussitôt de l'adresse et de l'historique, puis l'espace s'ouvre tout seul
var toDrive = /[?&]drive=1(&|$)/.test(location.search);
var fromApp = (/^#code=([^&]+)$/.exec(location.hash) || [])[1];
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
if (fromApp) { try { $('#code').value = decodeURIComponent(fromApp); } catch (e) { } $('#loginForm').requestSubmit(); }
else recall().catch(function () { return null; }).then(function (r) { if (key || $('#code').value) return; if (r) { kept = r.exp ? r : null; $('#code').value = r.c; $('#remember').checked = true; $('#loginForm').requestSubmit(); } else $('#code').focus(); });
</script></body></html>`;
