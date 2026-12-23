// Page du backoffice d'administration (src/security.js) : autonome (aucune ressource externe ; CSP stricte), tout le
// texte venu du serveur est échappé. Connexion (mot de passe + code TOTP en 6 cases), puis tableau de bord : chiffres
// clés (filtres), recherche, espaces en cartes (machines en ligne / hors ligne, version de CSM, ordres d'effacement,
// accès coupés), actions avec fenêtres de confirmation, notifications, durée de session restante. Onglets (3.94) :
// Espaces, Journal (actions et connexions), Salons (fermer un salon), Nettoyage (espaces inactifs). Thème clair ou
// sombre selon le système.
export const ADMIN_PAGE = (configured, withPassword = true) => String.raw`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Administration · Claude Sessions Manager</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
:root{--bg:#0d0f12;--panel:#15181d;--panel2:#1b1f26;--line:#262b33;--fg:#e8eaed;--mut:#8b93a1;--acc:#d9a441;--acc2:#f0c26b;--ok:#3fb27f;--warn:#e0a040;--bad:#e5534b;--focus:#6ea8fe;--r:12px;--sh:0 10px 30px rgba(0,0,0,.35)}
@media (prefers-color-scheme:light){:root{--bg:#f4f5f7;--panel:#fff;--panel2:#f7f8fa;--line:#e3e6ea;--fg:#16191d;--mut:#5f6773;--sh:0 10px 30px rgba(20,30,50,.10)}}
*{box-sizing:border-box}[hidden]{display:none!important}html,body{margin:0;color:var(--fg);font:14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}body{min-height:100vh;background:radial-gradient(1100px 560px at 12% -12%,rgba(224,172,74,.16),transparent 60%),radial-gradient(800px 460px at 110% 110%,rgba(224,172,74,.08),transparent 60%),var(--bg);background-attachment:fixed}.back{display:inline-flex;align-items:center;gap:6px;color:var(--mut);text-decoration:none;font-size:13px;font-weight:600;padding:6px 10px;border:1px solid var(--line);border-radius:9px}.back:hover{color:var(--fg);border-color:var(--acc)}.card,.box,.stat{backdrop-filter:blur(6px)}.logo{background:none!important;width:40px;height:40px}.logo img{width:40px;height:40px}
button,input,select{font:inherit;color:inherit}select option{background:var(--panel);color:var(--fg)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.btn{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:9px;border:1px solid var(--line);background:var(--panel2);cursor:pointer;font-weight:600;white-space:nowrap}
.btn:hover{border-color:var(--mut)}.btn:disabled{opacity:.5;cursor:not-allowed}
.btn.pri{background:var(--acc);border-color:var(--acc);color:#1a1405}.btn.pri:hover{background:var(--acc2)}
.btn.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 45%,var(--line))}.btn.bad:hover{background:color-mix(in srgb,var(--bad) 12%,transparent)}
.btn.badfill{background:var(--bad);border-color:var(--bad);color:#fff}
.btn.ghost{background:transparent}.btn.sm{padding:5px 10px;font-size:13px}
.field{display:grid;gap:6px}.field label{font-weight:600;font-size:13px}
.inp{width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--line);background:var(--panel2)}
.inp:focus{border-color:var(--focus);outline:none}
.muted{color:var(--mut)}.small{font-size:12px}
/* connexion */
#login{min-height:100vh;display:grid;place-items:center;padding:24px}
.card{width:100%;max-width:400px;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:28px;box-shadow:var(--sh)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:22px}.logo{width:40px;height:40px;border-radius:11px;background:linear-gradient(135deg,var(--acc),#a06d1a);display:grid;place-items:center;color:#1a1405;font-weight:800}
.brand h1{font-size:18px;margin:0}.brand p{margin:0;font-size:12px;color:var(--mut)}
.pw{position:relative}.pw .eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:transparent;color:var(--mut);cursor:pointer;padding:6px;font-size:12px;font-weight:600}
.otp{display:flex;gap:8px;justify-content:space-between}.otp input{width:100%;max-width:48px;height:52px;text-align:center;font-size:22px;font-weight:700;border-radius:10px;border:1px solid var(--line);background:var(--panel2)}
.otp input:focus{border-color:var(--focus);outline:none}
.err{display:none;margin-top:14px;padding:10px 12px;border-radius:9px;background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--bad);font-weight:600;font-size:13px}.err.on{display:block}
.stack{display:grid;gap:16px}
.note{margin-top:18px;font-size:12px;color:var(--mut);text-align:center}
/* tableau de bord */
header.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:12px 20px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
header.top .grow{flex:1}.pill{padding:4px 10px;border-radius:99px;background:var(--panel2);border:1px solid var(--line);font-size:12px;color:var(--mut)}
main{max-width:1180px;margin:0 auto;padding:20px}
.stats{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:18px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;cursor:pointer;text-align:left}
.stat b{display:block;font-size:26px;line-height:1.1}.stat span{color:var(--mut);font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.06em}
.stat.on{border-color:var(--acc);box-shadow:inset 0 0 0 1px var(--acc)}
.bar{display:flex;gap:10px;align-items:center;margin-bottom:14px}.bar .inp{max-width:420px}
.list{display:grid;gap:12px}
.sp{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.sp.blocked{border-color:color-mix(in srgb,var(--bad) 50%,var(--line))}
.sp-h{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 16px}
.sp-h h3{margin:0;font-size:15px}.sp-h .grow{flex:1;min-width:0}
.code{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:var(--mut)}
.tag{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.tag.bad{background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)}.tag.warn{background:color-mix(in srgb,var(--warn) 15%,transparent);color:var(--warn)}.tag.ok{background:color-mix(in srgb,var(--ok) 15%,transparent);color:var(--ok)}
.meta{display:flex;flex-wrap:wrap;gap:6px 16px;padding:0 16px 12px;color:var(--mut);font-size:12px}
.devs{border-top:1px solid var(--line)}
.dev{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid var(--line)}.dev:first-child{border-top:0}
.dot{width:9px;height:9px;border-radius:50%;background:var(--mut);flex:none}.dot.on{background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 25%,transparent)}
.dev .grow{flex:1;min-width:180px}.dev b{font-weight:600}
.acts{display:flex;flex-wrap:wrap;gap:8px;padding:12px 16px;border-top:1px solid var(--line);background:var(--panel2)}
.empty{padding:40px;text-align:center;color:var(--mut);background:var(--panel);border:1px dashed var(--line);border-radius:var(--r)}
.skel{height:92px;border-radius:var(--r);background:linear-gradient(90deg,var(--panel) 25%,var(--panel2) 50%,var(--panel) 75%);background-size:200% 100%;animation:sk 1.2s infinite}
@keyframes sk{to{background-position:-200% 0}}
/* fenêtres et notifications */
dialog{border:1px solid var(--line);border-radius:16px;background:var(--panel);color:var(--fg);padding:0;width:min(480px,94vw);box-shadow:var(--sh)}
dialog::backdrop{background:rgba(0,0,0,.55)}
.dlg{padding:22px;display:grid;gap:14px}.dlg h2{margin:0;font-size:17px}.dlg p{margin:0}
.dlg .row{display:flex;justify-content:flex-end;gap:10px;margin-top:4px}
.check{display:flex;gap:10px;align-items:flex-start;font-size:13px}.check input{margin-top:3px}
#toasts{position:fixed;right:16px;bottom:16px;display:grid;gap:8px;z-index:50}
.toast{padding:11px 14px;border-radius:10px;background:var(--panel);border:1px solid var(--line);box-shadow:var(--sh);font-weight:600;font-size:13px;animation:in .2s ease}
.toast.ok{border-left:4px solid var(--ok)}.toast.bad{border-left:4px solid var(--bad)}
@keyframes in{from{transform:translateY(8px);opacity:0}}
.pill{white-space:nowrap}
.tabs{display:flex;gap:4px;margin-bottom:16px;border-bottom:1px solid var(--line);overflow-x:auto}
.tab{padding:9px 14px;border:0;border-bottom:2px solid transparent;background:transparent;cursor:pointer;font-weight:600;color:var(--mut);white-space:nowrap}
.tab[aria-selected=true]{color:var(--fg);border-bottom-color:var(--acc)}
.rows{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.r{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:10px 16px;border-top:1px solid var(--line);font-size:13px}.r:first-child{border-top:0}
.r time{color:var(--mut);min-width:130px}.r .grow{flex:1;min-width:200px}
.more{display:flex;justify-content:center;padding:12px}
@media (max-width:760px){.stats{grid-template-columns:repeat(2,1fr)}.r time{min-width:0}header.top{padding:10px 12px;gap:8px}header.top>b,#refresh{display:none}main{padding:12px}.bar{flex-wrap:wrap}.stat b{font-size:22px}.sp-h,.meta,.dev,.acts{padding-left:12px;padding-right:12px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
:root{--glass:rgba(255,255,255,.04);--glassl:rgba(255,255,255,.09)}@media (prefers-color-scheme:light){:root{--glass:rgba(255,255,255,.7);--glassl:rgba(0,0,0,.08)}}.card,.box,.stat,dialog{background:var(--glass)!important;border-color:var(--glassl)!important;border-radius:18px!important;box-shadow:0 20px 60px rgba(0,0,0,.25)}.card{max-width:460px;padding:34px}.brand h1{font-size:22px;letter-spacing:-.3px}.btn{border-radius:11px;transition:.15s}.btn:hover{transform:translateY(-1px)}.btn.pri{background:linear-gradient(135deg,#e0ac4a,#b97f22)!important;border:0!important;color:#1a1205!important}.inp{border-radius:11px;background:var(--glass);border-color:var(--glassl)}header.top{background:rgba(10,12,16,.55)!important;border-bottom-color:var(--glassl)!important}@media (prefers-color-scheme:light){header.top{background:rgba(246,244,239,.7)!important}}.box h2{border-bottom-color:var(--glassl)!important}.stat b{font-size:26px}main{max-width:none!important;width:100%;padding:22px clamp(16px,3vw,48px)!important}.stats{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))!important}#login{background:radial-gradient(700px 380px at 50% 0%,rgba(224,172,74,.22),transparent 70%)}#login .card{max-width:480px;padding:40px 38px;text-align:left}#login .brand{flex-direction:column;align-items:flex-start;gap:14px;margin-bottom:26px}#login .logo,#login .logo img{width:56px;height:56px}#login .brand h1{font-size:28px;letter-spacing:-.6px;background:linear-gradient(90deg,#e0ac4a,#f5cd7c);-webkit-background-clip:text;background-clip:text;color:transparent}#login .brand p{font-size:14px}#login .btn.pri{width:100%;justify-content:center;padding:12px 16px;font-size:15px}#login .inp{padding:12px 14px;font-size:15px}</style></head><body>

<section id="login" hidden>
  <form class="card" id="loginForm" novalidate>
    <a class="back" href="/" style="margin-bottom:18px">← Accueil du serveur</a><div class="brand"><div class="logo" aria-hidden="true"><img src="/favicon.svg" alt=""></div><div><h1>Administration</h1><p>Serveur de synchro · Claude Sessions Manager</p></div></div>
    <div class="stack">
      <div class="field" id="pwField"${withPassword ? '' : ' hidden'}><label for="pw">Mot de passe</label>
        <div class="pw"><input class="inp" id="pw" type="password" autocomplete="current-password"${withPassword ? ' required' : ''}><button type="button" class="eye" id="eye" aria-label="Afficher le mot de passe">Afficher</button></div></div>
      <div class="field"><label id="otpL">Code à 6 chiffres <span class="muted small">(application d'authentification)</span></label>
        <div class="otp" role="group" aria-labelledby="otpL"></div></div>
      <label class="check" style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="remember"> Rester connecté 30 jours sur cet appareil</label>
      <button class="btn pri" id="go" type="submit" style="justify-content:center">Se connecter</button>
    </div>
    <div class="err" id="err" role="alert"></div>
    <p class="note">Session de 30 minutes (ou 30 jours si tu restes connecté) · 5 essais par quart d'heure</p>
  </form>
</section>

<section id="app" hidden>
  <header class="top"><a class="back" href="/">← Accueil</a>
    <img src="/favicon.svg" alt="" style="width:30px;height:30px">
    <b>Administration</b><span class="grow"></span>
    <span class="pill" aria-label="Temps de session restant" id="left" title="Temps restant avant déconnexion"></span>
    <button class="btn ghost sm" id="refresh" title="Actualiser">Actualiser</button>
    <button class="btn sm" id="logout">Se déconnecter</button>
  </header>
  <main>
    <nav class="tabs" role="tablist"><button class="tab" role="tab" data-t="spaces" aria-selected="true">Espaces</button><button class="tab" role="tab" data-t="invites" aria-selected="false">Invitations</button><button class="tab" role="tab" data-t="audit" aria-selected="false">Journal</button><button class="tab" role="tab" data-t="salons" aria-selected="false">Salons</button><button class="tab" role="tab" data-t="clean" aria-selected="false">Nettoyage</button></nav>
    <div id="pane-spaces">
      <div class="stats" id="stats"></div>
      <div class="bar"><label class="sr" for="q">Rechercher</label><input class="inp" id="q" type="search" placeholder="Rechercher un libellé, une machine, une empreinte…"><span class="muted small" id="count"></span></div>
      <div class="list" id="list" aria-live="polite"></div>
    </div>
    <div id="pane-invites" hidden>
      <p class="muted small" id="signupNote"></p>
      <form class="box" id="invForm" style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;padding:16px;margin-bottom:14px;border:1px solid var(--line)">
        <div class="field" style="flex:1;min-width:180px"><label for="invWho">Nom de la personne</label><input class="inp" id="invWho" maxlength="80" autocomplete="off" required></div>
        <div class="field"><label for="invKind">Type</label><select class="inp" id="invKind"><option value="ami">Ami</option><option value="payant">Payant</option></select></div>
        <div class="field"><label for="invMonths">Accès (mois, vide = illimité)</label><input class="inp" id="invMonths" type="number" min="1" max="120"></div>
        <div class="field"><label for="invMachines">Machines</label><input class="inp" id="invMachines" type="number" min="1" max="50" value="1" style="max-width:90px"></div>
        <div class="field"><label for="invDays">Code valable (jours)</label><input class="inp" id="invDays" type="number" min="1" max="365" value="30" style="max-width:110px"></div>
        <div class="field" style="flex:1;min-width:200px"><label for="invMachine">Réservée à la machine (facultatif)</label><input class="inp" id="invMachine" autocomplete="off" placeholder="Identifiant affiché par CSM"></div>
        <div class="field" style="flex:1;min-width:200px"><label for="invNote">Note (facultatif)</label><input class="inp" id="invNote" maxlength="200" autocomplete="off"></div>
        <button class="btn pri" type="submit">Créer l’invitation</button>
      </form>
      <div class="rows" id="invites"></div>
      <div id="goneBox" hidden><h3>Comptes supprimés</h3><p class="muted small">Leurs données en ligne sont effacées, mais leur droit au compte est gardé. Le rendre crée un code d’invitation, aux mêmes conditions.</p><div class="rows" id="gone"></div></div>
    </div>
    <div id="pane-audit" hidden>
      <div class="bar"><label class="sr" for="qa">Filtrer le journal</label><input class="inp" id="qa" type="search" placeholder="Filtrer : action, adresse, machine, espace…"><span class="muted small">90 derniers jours</span></div>
      <div class="rows" id="audit"></div><div class="more"><button class="btn sm" id="auditMore" hidden>Plus ancien</button></div>
    </div>
    <div id="pane-salons" hidden><p class="muted small" id="salonsNote"></p><div class="rows" id="salons"></div></div>
    <div id="pane-clean" hidden>
      <div class="bar"><label for="days" class="small" style="font-weight:600">Inactifs depuis</label><input class="inp" id="days" type="number" min="30" max="3650" value="180" style="max-width:100px"><span class="small">jours</span><button class="btn sm" id="find">Chercher</button><span class="grow"></span><button class="btn bad sm" id="purge" disabled>Effacer la sélection</button></div>
      <p class="muted small">Un espace effacé perd tout : données en ligne et accès (ses machines reçoivent « code refusé »). Dernière activité : machines vues, envois, modifications.</p>
      <div class="rows" id="inactive"></div>
    </div>
  </main>
</section>

<dialog id="dlg"><form class="dlg" method="dialog" id="dlgForm"></form></dialog>
<div id="toasts" aria-live="polite"></div>

<script>
var CONFIGURED = ${configured ? 'true' : 'false'}, WITH_PASSWORD = ${withPassword ? 'true' : 'false'};
var $ = function (s) { return document.querySelector(s); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var ONLINE = 15 * 60e3, DAY = 864e5; // une machine se signale au plus toutes les 10 minutes
function ago(t) { if (!t) return 'jamais'; var s = Math.round((Date.now() - t) / 1000); if (s < 60) return "à l'instant"; var m = Math.round(s / 60); if (m < 60) return 'il y a ' + m + ' min'; var h = Math.round(m / 60); if (h < 48) return 'il y a ' + h + ' h'; return 'il y a ' + Math.round(h / 24) + ' j'; }
function day(t) { return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; }
function size(b) { b = b || 0; return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' Ko' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' Mo' : (b / 1073741824).toFixed(2) + ' Go'; }
function when(t) { return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function older(a, b) { var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number); for (var k = 0; k < 3; k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) < (y[k] || 0); return false; }
function toast(msg, kind) { var t = document.createElement('div'); t.className = 'toast ' + (kind || 'ok'); t.textContent = msg; $('#toasts').append(t); setTimeout(function () { t.remove(); }, 4000); }

var expires = 0, data = [], filter = 'all', loading = false, meta = {}, tab = 'spaces';
async function api(p, body) {
  var r = await fetch('/admin/api/' + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  var j = await r.json().catch(function () { return {}; });
  // session terminée en cours d'usage (pas à l'ouverture de la page, où l'on n'était pas encore connecté)
  if (r.status === 401 && p !== 'login') { showLogin(expires ? 'Session expirée : reconnecte-toi.' : ''); expires = 0; throw new Error('session'); }
  if (!r.ok) { var e = new Error(j.error || ('Erreur ' + r.status)); e.status = r.status; throw e; }
  return j;
}

/* ---- connexion ---- */
var otpBox = document.querySelector('.otp');
for (var i = 0; i < 6; i++) { var inp = document.createElement('input'); inp.inputMode = 'numeric'; inp.maxLength = 1; inp.autocomplete = i ? 'off' : 'one-time-code'; inp.setAttribute('aria-label', 'Chiffre ' + (i + 1)); otpBox.append(inp); }
var cells = Array.prototype.slice.call(otpBox.querySelectorAll('input'));
function code() { return cells.map(function (c) { return c.value; }).join(''); }
// code présaisi par Claude Sessions (raccourci « Back-office ↗ », 3.99.8) : passé après le # (jamais envoyé au
// serveur), effacé de l'adresse aussitôt, valable le temps du code TOTP (30 s)
var preset = (/^#code=(\d{6})$/.exec(location.hash) || [])[1] || '';
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
cells.forEach(function (c, i) {
  c.addEventListener('input', function () { c.value = c.value.replace(/\D/g, '').slice(-1); if (c.value && i < 5) cells[i + 1].focus(); if (code().length === 6) $('#loginForm').requestSubmit(); });
  c.addEventListener('keydown', function (e) { if (e.key === 'Backspace' && !c.value && i) { cells[i - 1].focus(); cells[i - 1].value = ''; } if (e.key === 'ArrowLeft' && i) cells[i - 1].focus(); if (e.key === 'ArrowRight' && i < 5) cells[i + 1].focus(); });
  c.addEventListener('paste', function (e) { var d = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6); if (!d) return; e.preventDefault(); cells.forEach(function (x, k) { x.value = d[k] || ''; }); (cells[d.length] || cells[5]).focus(); if (d.length === 6) $('#loginForm').requestSubmit(); });
});
$('#eye').onclick = function () { var p = $('#pw'), show = p.type === 'password'; p.type = show ? 'text' : 'password'; this.textContent = show ? 'Masquer' : 'Afficher'; this.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'); };
function showLogin(msg) {
  $('#app').hidden = true; $('#login').hidden = false;
  var e = $('#err'); e.textContent = msg || ''; e.classList.toggle('on', !!msg);
  cells.forEach(function (c, k) { c.value = preset ? preset[k] : ''; });
  var auto = preset && !msg; preset = '';
  if (auto && !WITH_PASSWORD) { setTimeout(function () { $('#loginForm').requestSubmit(); }, 30); return; }
  setTimeout(function () { (!WITH_PASSWORD || $('#pw').value ? cells[auto ? 5 : 0] : $('#pw')).focus(); }, 30);
}
$('#loginForm').addEventListener('submit', async function (e) {
  e.preventDefault();
  var err = $('#err'), go = $('#go');
  if (WITH_PASSWORD && !$('#pw').value) { err.textContent = 'Saisis ton mot de passe.'; err.classList.add('on'); $('#pw').focus(); return; }
  if (code().length !== 6) { err.textContent = 'Saisis les 6 chiffres affichés par ton application.'; err.classList.add('on'); (cells.find(function (c) { return !c.value; }) || cells[0]).focus(); return; }
  go.disabled = true; go.textContent = 'Connexion…'; err.classList.remove('on');
  try {
    var rem = $('#remember').checked, lr = await api('login', WITH_PASSWORD ? { password: $('#pw').value, code: code(), remember: rem } : { code: code(), remember: rem });
    $('#pw').value = ''; expires = lr.exp || Date.now() + 30 * 60e3; try { localStorage.setItem('csm_admin_exp', String(expires)); } catch (e) { } enter();
  } catch (x) {
    err.textContent = x.status === 429 ? 'Trop d’essais : attends un quart d’heure avant de réessayer.' : x.status === 401 ? (WITH_PASSWORD ? 'Mot de passe ou code incorrect.' : 'Code incorrect.') + ' Le code change toutes les 30 secondes.' : x.status === 503 ? 'Backoffice pas encore configuré sur ce serveur.' : 'Connexion impossible : ' + x.message;
    err.classList.add('on'); cells.forEach(function (c) { c.value = ''; }); cells[0].focus();
  } finally { go.disabled = false; go.textContent = 'Se connecter'; }
});

/* ---- tableau de bord ---- */
function enter() { $('#login').hidden = true; $('#app').hidden = false; load(); }
setInterval(function () {
  if ($('#app').hidden || !expires) return;
  var s = Math.max(0, Math.round((expires - Date.now()) / 1000));
  var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  $('#left').textContent = d ? d + ' j ' + h + ' h' : h ? h + ' h ' + String(m).padStart(2, '0') : m + ':' + String(s % 60).padStart(2, '0');
  $('#left').title = 'Déconnexion automatique dans ' + Math.floor(s / 60) + ' min';
  if (!s) showLogin('Session expirée : reconnecte-toi.');
}, 1000);
async function load() {
  if (loading) return; loading = true;
  if (!data.length) $('#list').innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  try { var j = await api('spaces'); data = j.spaces; meta = j; if (!expires) expires = Date.now() + 30 * 60e3; render(); }
  catch (x) { if (x.message !== 'session') $('#list').innerHTML = '<div class="empty">Chargement impossible : ' + esc(x.message) + '</div>'; }
  finally { loading = false; }
}
function hard(s, dev) { var m = (s.machines || []).find(function (x) { return x.dev === dev; }); return m ? (m.os ? ' · ' + esc(m.os) : '') + (m.fp ? ' · matériel ' + esc(m.fp) : '') : ''; }
function online(d) { return d.seen && Date.now() - d.seen < ONLINE; }
function toApprove(s) { return (s.waiting || []).filter(function (w) { return w.state !== 'refused'; }); }
var KIND = { existant: 'Compte d’avant', ami: 'Ami', payant: 'Payant' };
function endTag(a) {
  if (!a.until || a.owner) return '';
  var left = a.until - Date.now();
  return left > 14 * DAY ? '' : left > 0 ? '<span class="tag warn">Accès jusqu’au ' + day(a.until) + '</span>' : left > -30 * DAY ? '<span class="tag bad">Lecture seule jusqu’au ' + day(a.until + 30 * DAY) + '</span>' : '<span class="tag bad">Accès terminé : à prolonger ou supprimer</span>';
}
function pending(s) { return s.wipes.filter(function (w) { return !w.done; }); }
var FILTERS = {
  all: { label: 'Espaces', test: function () { return true; } },
  active: { label: 'Actifs (24 h)', test: function (s) { return s.seen && Date.now() - s.seen < DAY; } },
  blocked: { label: 'Bloqués', test: function (s) { return s.blocked !== null; } },
  wipes: { label: 'Effacements en attente', test: function (s) { return pending(s).length > 0; } },
  waiting: { label: 'Machines à approuver', test: function (s) { return toApprove(s).length > 0; } },
  old: { label: 'À mettre à jour', test: function (s) { return s.devices.some(function (d) { return d.ver && meta.latest && older(d.ver, meta.latest); }); } },
};
function render() {
  $('#stats').innerHTML = Object.keys(FILTERS).map(function (k) {
    var n = data.filter(FILTERS[k].test).length;
    return '<button class="stat' + (filter === k ? ' on' : '') + '" data-f="' + k + '" aria-pressed="' + (filter === k) + '"><b>' + n + '</b><span>' + FILTERS[k].label + '</span></button>';
  }).join('');
  var q = $('#q').value.trim().toLowerCase();
  var list = data.filter(FILTERS[filter].test).filter(function (s) { return !q || [s.label, s.user, s.space].concat(s.devices.map(function (d) { return d.name + ' ' + d.dev; })).join(' ').toLowerCase().indexOf(q) >= 0; });
  $('#count').textContent = list.length + ' sur ' + data.length;
  if (!list.length) { $('#list').innerHTML = '<div class="empty">' + (data.length ? 'Aucun espace ne correspond.' : 'Aucun espace pour l’instant.') + '</div>'; return; }
  $('#list').innerHTML = list.map(function (s) {
    var i = data.indexOf(s), on = s.devices.filter(online).length, wait = pending(s);
    // titre : ton libellé, sinon le nom choisi dans CSM (3.93), sinon les noms des machines
    var title = s.label || s.user || s.devices.map(function (d) { return d.name; }).filter(Boolean).slice(0, 3).join(', ') || 'Espace sans libellé';
    var who = s.user && s.label && s.user !== s.label ? '<span class="muted small">Nom choisi : ' + esc(s.user) + '</span> ' : s.user && !s.label ? '<span class="muted small">Nom choisi dans CSM</span> ' : '';
    var head = '<div class="sp-h"><div class="grow"><h3>' + esc(title) + '</h3>' + who + '<span class="code" title="' + esc(s.space) + '">' + esc(s.space.slice(0, 20)) + '…</span></div>'
      + (s.blocked !== null ? '<span class="tag bad">Bloqué' + (s.blockedBy === 'compte' ? ' par son utilisateur' : '') + '</span>' : on ? '<span class="tag ok">' + on + ' en ligne</span>' : '')
      + (wait.length ? '<span class="tag warn">' + wait.length + ' effacement' + (wait.length > 1 ? 's' : '') + ' en attente</span>' : '')
      + (toApprove(s).length ? '<span class="tag warn">' + toApprove(s).length + ' machine(s) à approuver</span>' : '') + (s.dropped ? '<span class="tag bad" title="Plus de 10 demandes à la fois : voir le journal">' + s.dropped + ' demande(s) retirée(s) en 7 jours</span>' : '') + (s.account.owner ? '<span class="tag ok">Propriétaire</span>' : s.account.replaced ? '<span class="tag">Remplacé par un nouveau code</span>' : s.account.prev ? '<span class="tag warn">Nouveau code pas encore utilisé</span>' : endTag(s.account)) + '</div>';
    var priv = meta.signup && meta.signup.mode !== 'open', a = s.account;
    var infos = '<div class="meta"><span>Créé le ' + day(s.createdAt) + '</span><span>Vu ' + ago(s.seen) + '</span><span>' + s.sessions + ' éléments</span><span>' + size(s.bytes) + ' sur ' + size(s.quota || meta.defaultMax) + (s.quota ? ' (place propre)' : '') + '</span>'
      + (priv ? '<span>' + (KIND[a.kind] || '') + (a.owner ? '' : ' · ' + (a.until ? 'accès jusqu’au ' + day(a.until) : 'accès illimité') + (a.kind === 'existant' && !a.machines ? '' : ' · ' + a.machines + ' machine(s) prévue(s)')) + '</span>' : '')
      + (s.blocked ? '<span>Raison du blocage : ' + esc(s.blocked) + '</span>' : '') + '</div>';
    var waits = (s.waiting || []).length ? '<div class="devs">' + s.waiting.map(function (w) {
      var no = w.state === 'refused', at = ' data-i="' + i + '" data-dev="' + esc(w.dev) + '" data-code="' + esc(w.code) + '"';
      return '<div class="dev"><span class="dot"></span><div class="grow"><b>' + esc(w.name || 'Machine') + '</b> ' + (no ? '<span class="tag bad">Refusée</span>' : w.state === 'ok' ? '<span class="tag warn">Ajoutée : à confirmer</span>' : '<span class="tag warn">À approuver</span>') + ' <span class="code">' + esc(w.dev) + '</span>'
        + '<div class="muted small">' + (w.os ? esc(w.os) + ' · ' : '') + (w.fp ? 'matériel ' + esc(w.fp) + ' · ' : '') + 'demande ' + ago(w.at) + ' · code affiché sur la machine : <b class="code">' + esc(w.code) + '</b></div></div>'
        + '<button class="btn pri sm" data-a="approve"' + at + '>Approuver</button>' + (no || w.state === 'ok' ? '' : '<button class="btn bad sm" data-a="refuse"' + at + '>Refuser</button>') + '</div>';
    }).join('') + '</div>' : '';
    var devs = s.devices.length ? '<div class="devs">' + s.devices.map(function (d) {
      var w = s.wipes.find(function (x) { return x.dev === d.dev; });
      var cut = (s.deviceBlocks || []).find(function (x) { return x.dev === d.dev; });
      var state = w && !w.done ? '<span class="tag warn">Effacement en attente</span>' : w && w.done ? '<span class="tag">Effacée ' + ago(w.done) + '</span>' : '<button class="btn bad sm" data-a="wipe" data-i="' + i + '" data-dev="' + esc(d.dev) + '">Effacer cette machine</button>';
      var access = cut ? '<button class="btn sm" data-a="restore" data-i="' + i + '" data-dev="' + esc(d.dev) + '">Rétablir l’accès</button>' : '<button class="btn bad sm" data-a="cut" data-i="' + i + '" data-dev="' + esc(d.dev) + '">Couper l’accès</button>';
      var ver = d.ver ? ' · CSM ' + esc(d.ver) + (meta.latest && older(d.ver, meta.latest) ? ' <span class="tag warn">À mettre à jour</span>' : '') : '';
      return '<div class="dev"><span class="dot' + (online(d) ? ' on' : '') + '" title="' + (online(d) ? 'En ligne' : 'Hors ligne') + '"></span><div class="grow"><b>' + esc(d.name || 'Machine') + '</b> <span class="code">' + esc(d.dev) + '</span>' + (cut ? ' <span class="tag bad">Accès coupé' + (cut.origin === 'compte' ? ' par son utilisateur' : '') + '</span>' : '') + '<div class="muted small">' + (online(d) ? 'En ligne' : 'Vue ' + ago(d.seen)) + ver + hard(s, d.dev) + '</div></div>' + access + state + '</div>';
    }).join('') + '</div>' : '<div class="meta">Aucune machine vue récemment.</div>';
    var acts = '<div class="acts"><button class="btn sm" data-a="label" data-i="' + i + '">Renommer</button><button class="btn sm" data-a="quota" data-i="' + i + '">Place maximale</button>'
      + (a.replaced ? '<button class="btn sm" data-a="undo" data-i="' + i + '">Annuler le remplacement</button>' : '')
      + (priv && !a.owner && !a.replaced ? '<button class="btn sm" data-a="machines" data-i="' + i + '">Nombre de machines</button><button class="btn sm" data-a="allow" data-i="' + i + '">Admettre une machine</button>' + (a.kind === 'existant' ? '' : '<button class="btn sm" data-a="until" data-i="' + i + '">Fin d’accès</button>') : '')
      + (s.blocked !== null ? '<button class="btn sm" data-a="unblock" data-i="' + i + '">Débloquer</button>' : '<button class="btn bad sm" data-a="block" data-i="' + i + '">Bloquer</button>')
      + (s.devices.length ? '<button class="btn bad sm" data-a="wipeall" data-i="' + i + '">Effacer toutes ses machines</button>' : '') + '</div>';
    return '<article class="sp' + (s.blocked !== null ? ' blocked' : '') + '">' + head + infos + waits + devs + acts + '</article>';
  }).join('');
}
$('#stats').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; filter = filter === b.dataset.f && b.dataset.f !== 'all' ? 'all' : b.dataset.f; render(); };
$('#q').oninput = render;
$('#refresh').onclick = function () { load(); };
$('#logout').onclick = async function () { try { await api('logout', {}); } catch (e) { } try { localStorage.removeItem('csm_admin_exp'); } catch (e) { } expires = 0; data = []; showLogin(''); toast('Déconnecté'); };

/* ---- fenêtres de confirmation ---- */
function ask(o) {
  return new Promise(function (resolve) {
    var d = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = '<h2>' + esc(o.title) + '</h2><p class="muted">' + o.text + '</p>'
      + (o.input ? '<div class="field"><label for="dlgIn">' + esc(o.input.label) + '</label><input class="inp" id="dlgIn" autocomplete="off" value="' + esc(o.input.value || '') + '" placeholder="' + esc(o.input.placeholder || '') + '"></div>' : '')
      + (o.check ? '<label class="check"><input type="checkbox" id="dlgCk"><span>' + esc(o.check) + '</span></label>' : '')
      + '<div class="row"><button class="btn ghost" value="no">Annuler</button><button class="btn ' + (o.danger ? 'badfill' : 'pri') + '" id="dlgOk" value="ok">' + esc(o.ok) + '</button></div>';
    var input = f.querySelector('#dlgIn'), ok = f.querySelector('#dlgOk');
    var must = o.input && o.input.must;
    if (must) { ok.disabled = true; input.addEventListener('input', function () { ok.disabled = input.value.trim() !== must; }); }
    d.onclose = function () { resolve(d.returnValue === 'ok' ? { value: input ? input.value.trim() : '', check: !!(f.querySelector('#dlgCk') || {}).checked } : null); };
    d.returnValue = ''; d.showModal(); (input || ok).focus();
  });
}
$('#list').onclick = async function (e) {
  var b = e.target.closest('button[data-a]'); if (!b) return;
  var s = data[+b.dataset.i], a = b.dataset.a, name = s.label || s.user || 'cet espace';
  try {
    if (a === 'label') {
      var r = await ask({ title: 'Renommer l’espace', text: 'Un libellé pour le reconnaître (visible seulement ici).', input: { label: 'Libellé', value: s.label || s.user || '', placeholder: 'ex. Alex, poste du bureau' }, ok: 'Enregistrer' });
      if (!r) return; await api('label', { space: s.space, label: r.value }); toast('Libellé enregistré');
    }
    if (a === 'block') {
      var r2 = await ask({ title: 'Bloquer « ' + name + ' » ?', text: 'Toutes ses machines perdent aussitôt l’accès au serveur (synchro, salons). Ses données ne sont pas effacées ; tu peux débloquer à tout moment.', input: { label: 'Raison (facultatif)', placeholder: 'ex. ordinateur volé' }, ok: 'Bloquer', danger: true });
      if (!r2) return; await api('block', { space: s.space, blocked: true, reason: r2.value }); toast('Espace bloqué');
    }
    if (a === 'unblock') {
      var r3 = await ask({ title: 'Débloquer « ' + name + ' » ?', text: 'Ses machines retrouvent l’accès au serveur.', ok: 'Débloquer' });
      if (!r3) return; await api('block', { space: s.space, blocked: false }); toast('Espace débloqué');
    }
    if (a === 'wipe') {
      var dev = s.devices.find(function (d) { return d.dev === b.dataset.dev; }), dn = (dev && dev.name) || b.dataset.dev;
      var r4 = await ask({ title: 'Effacer « ' + dn + ' » ?', text: 'À sa prochaine connexion, cette machine efface toutes les données de CSM et les conversations de ses sessions, puis repart vierge. <b>Irréversible.</b> Les autres machines ne sont pas touchées.', input: { label: 'Tape EFFACER pour confirmer', placeholder: 'EFFACER', must: 'EFFACER' }, ok: 'Effacer la machine', danger: true });
      if (!r4) return; await api('wipe', { space: s.space, dev: b.dataset.dev }); toast('Effacement demandé pour ' + dn);
    }
    if (a === 'cut') {
      var dc = s.devices.find(function (d) { return d.dev === b.dataset.dev; }), cn = (dc && dc.name) || b.dataset.dev;
      var r6 = await ask({ title: 'Couper l’accès de « ' + cn + ' » ?', text: 'Cette machine seule ne peut plus se synchroniser ; les autres machines de l’espace ne sont pas touchées. Réversible. Son utilisateur ne pourra pas rétablir un accès coupé ici.', input: { label: 'Raison (facultatif)', placeholder: 'ex. ordinateur volé' }, ok: 'Couper l’accès', danger: true });
      if (!r6) return; await api('device', { space: s.space, dev: b.dataset.dev, blocked: true, reason: r6.value }); toast('Accès coupé pour ' + cn);
    }
    if (a === 'restore') { await api('device', { space: s.space, dev: b.dataset.dev, blocked: false }); toast('Accès rétabli'); }
    if (a === 'approve') {
      var w1 = s.waiting.find(function (x) { return x.dev === b.dataset.dev; }) || {};
      if (!(await ask({ title: 'Approuver « ' + (w1.name || b.dataset.dev) + ' » ?', text: 'Demande à la personne le code affiché par CSM sur cette machine (Réglages › Synchronisation). Il doit être exactement <b class="code">' + esc(b.dataset.code) + '</b>. Sinon, refuse.', ok: 'Le code est le même : approuver' }))) return;
      await api('device', { space: s.space, dev: b.dataset.dev, approve: true, code: b.dataset.code }); toast('Machine approuvée');
    }
    if (a === 'refuse') { await api('device', { space: s.space, dev: b.dataset.dev, refuse: true }); toast('Machine refusée'); }
    if (a === 'undo') {
      if (!(await ask({ title: 'Annuler le remplacement de « ' + name + ' » ?', text: 'L’ancien code redevient le compte. Le nouveau code passe en lecture seule. À faire si le changement de code n’a pas été demandé par la personne.', ok: 'Annuler le remplacement', danger: true }))) return;
      await api('replace-undo', { space: s.space }); toast('Remplacement annulé');
    }
    if (a === 'machines') {
      var r8 = await ask({ title: 'Machines de « ' + name + ' »', text: 'Nombre de machines admises sans ton approbation. Les suivantes attendent ton accord.', input: { label: 'Nombre (0 à 50)', value: String(s.account.machines || 0) }, ok: 'Enregistrer' });
      if (!r8) return; await api('machines', { space: s.space, machines: Number(r8.value) }); toast('Nombre de machines enregistré');
    }
    if (a === 'allow') {
      var r9 = await ask({ title: 'Admettre une machine d’avance', text: 'Elle entrera sans attendre, en plus du nombre prévu. Son identifiant est dans CSM : Réglages › Synchronisation › « Identifiant de cette machine ».', input: { label: 'Identifiant de la machine', placeholder: 'XXXX-XXXX-XXXX-XXXX' }, ok: 'Admettre' });
      if (!r9) return; await api('machine-allow', { space: s.space, machine: r9.value }); toast('Machine admise d’avance');
    }
    if (a === 'until') {
      var cur = s.account.until ? new Date(s.account.until).toISOString().slice(0, 10) : '';
      var r10 = await ask({ title: 'Fin d’accès de « ' + name + ' »', text: 'Après cette date : lecture seule pendant 30 jours, puis synchro fermée. Rien n’est jamais effacé. Vide : accès illimité.', input: { label: 'Dernier jour (AAAA-MM-JJ)', value: cur, placeholder: 'AAAA-MM-JJ' }, ok: 'Enregistrer' });
      if (!r10) return; var end = r10.value ? Date.parse(r10.value + 'T23:59:59') : null;
      if (end !== null && !(end > 0)) { toast('Date invalide : AAAA-MM-JJ', 'bad'); return; }
      await api('access', { space: s.space, until: end }); toast(end ? 'Accès jusqu’au ' + day(end) : 'Accès illimité');
    }
    if (a === 'quota') {
      var r7 = await ask({ title: 'Place maximale de « ' + name + ' »', text: 'Par défaut : ' + size(meta.defaultMax) + '. Laisse vide pour revenir à la valeur par défaut.', input: { label: 'Place en Mo (1 à 10240)', value: s.quota ? String(Math.round(s.quota / 1048576)) : '', placeholder: String(Math.round((meta.defaultMax || 0) / 1048576)) }, ok: 'Enregistrer' });
      if (!r7) return; await api('quota', { space: s.space, mb: r7.value ? Number(r7.value) : null }); toast('Place enregistrée');
    }
    if (a === 'wipeall') {
      var r5 = await ask({ title: 'Effacer toutes les machines de « ' + name + ' » ?', text: 'Chacune de ses ' + s.devices.length + ' machines s’efface à sa prochaine connexion. <b>Irréversible.</b>', input: { label: 'Tape EFFACER TOUT pour confirmer', placeholder: 'EFFACER TOUT', must: 'EFFACER TOUT' }, check: 'Effacer aussi ses données en ligne (conversations, sessions, coffre chiffrés)', ok: 'Tout effacer', danger: true });
      if (!r5) return; await api('wipe', { space: s.space, dev: '*', online: r5.check }); toast('Effacement demandé pour ' + s.devices.length + ' machine(s)');
    }
    await load();
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};

/* ---- onglets ---- */
$('.tabs').onclick = function (e) {
  var t = e.target.closest('[data-t]'); if (!t) return; tab = t.dataset.t;
  document.querySelectorAll('.tab').forEach(function (x) { x.setAttribute('aria-selected', String(x === t)); });
  ['spaces', 'invites', 'audit', 'salons', 'clean'].forEach(function (k) { $('#pane-' + k).hidden = k !== tab; });
  if (tab === 'invites') loadInvites();
  if (tab === 'audit') loadAudit(true);
  if (tab === 'salons') loadSalons();
};
/* ---- invitations ---- */
var INV = { waiting: ['warn', 'En attente'], used: ['ok', 'Utilisée'], expired: ['', 'Expirée'], revoked: ['bad', 'Révoquée'] };
async function loadInvites() {
  try {
    var j = await api('invitations'), g = j.signup;
    $('#signupNote').textContent = g.mode === 'open' ? 'Inscription libre sur ce serveur : les invitations ne servent que si SIGNUP=invite.' : (g.mode === 'invite' ? 'Inscription sur invitation.' : 'Inscription fermée : aucun code n’est accepté.')
      + (g.grace > Date.now() ? ' Versions 3.127 et plus anciennes acceptées jusqu’au ' + day(g.grace) + '.' : '') + (g.owner ? '' : ' OWNER_SPACE n’est pas réglé : ton propre compte suit les mêmes règles que les autres.');
    $('#goneBox').hidden = !(j.gone || []).length;
    $('#gone').innerHTML = (j.gone || []).map(function (v) { return '<div class="r"><time>' + esc(day(v.gone)) + '</time><div class="grow"><b>' + esc(v.person || v.space.slice(0, 12) + '…') + '</b><div class="muted small">' + esc(KIND[v.kind] || v.kind) + (v.until ? ' · accès jusqu’au ' + day(v.until) : '') + '</div></div><button class="btn sm" data-restore="' + esc(v.space) + '">Rendre le compte</button></div>'; }).join('');
    $('#invites').innerHTML = j.items.length ? j.items.map(function (v) {
      var st = INV[v.state] || ['', v.state];
      return '<div class="r"><time>' + esc(day(v.created)) + '</time><div class="grow"><b>' + esc(v.person) + '</b> <span class="tag ' + st[0] + '">' + esc(st[1]) + (v.used ? ' le ' + day(v.used) : '') + '</span><div class="muted small">' + esc(KIND[v.kind] || v.kind) + ' · ' + (v.months ? v.months + ' mois' : 'illimitée') + ' · ' + v.machines + ' machine(s)'
        + (v.machine ? ' · réservée à ' + esc(v.machine.slice(0, 6)) : '') + (v.state === 'waiting' ? ' · à utiliser avant le ' + day(v.exp) : '') + (v.space ? ' · compte ' + esc(spaceLabel(v.space)) : '') + (v.note ? ' · ' + esc(v.note) : '') + '</div></div>'
        + (v.state === 'waiting' ? '<button class="btn bad sm" data-revoke="' + esc(v.id) + '">Révoquer</button>' : '') + '</div>';
    }).join('') : '<div class="empty">Aucune invitation.</div>';
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
}
$('#invForm').onsubmit = async function (e) {
  e.preventDefault();
  try {
    var j = await api('invite-create', { person: $('#invWho').value, kind: $('#invKind').value, months: Number($('#invMonths').value) || 0, machines: Number($('#invMachines').value), days: Number($('#invDays').value), machine: $('#invMachine').value.trim(), note: $('#invNote').value });
    $('#invForm').reset(); loadInvites();
    await ask({ title: 'Code d’invitation', text: 'Affiché une seule fois : copie-le maintenant et donne-le à la personne.', input: { label: 'Code', value: j.code }, ok: 'C’est noté' });
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
$('#gone').onclick = async function (e) {
  var b = e.target.closest('[data-restore]'); if (!b) return;
  try { var j = await api('account-restore', { space: b.dataset.restore }); loadInvites(); await ask({ title: 'Code d’invitation', text: 'Affiché une seule fois : copie-le maintenant et donne-le à la personne.', input: { label: 'Code', value: j.code }, ok: 'C’est noté' }); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
$('#invites').onclick = async function (e) {
  var b = e.target.closest('[data-revoke]'); if (!b) return;
  if (!(await ask({ title: 'Révoquer cette invitation ?', text: 'Son code ne pourra plus servir.', ok: 'Révoquer', danger: true }))) return;
  try { await api('invite-revoke', { id: b.dataset.revoke }); toast('Invitation révoquée'); loadInvites(); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
var auditItems = [];
var ACTOR = { admin: 'Administrateur', compte: 'Page Mon compte', machine: 'Machine', serveur: 'Serveur' };
function spaceLabel(sp) { var x = data.find(function (s) { return s.space === sp; }); return x ? (x.label || x.user || sp.slice(0, 12) + '…') : sp ? sp.slice(0, 12) + '…' : ''; }
async function loadAudit(reset) {
  try {
    var before = reset || !auditItems.length ? '' : '?before=' + auditItems[auditItems.length - 1].id;
    var j = await api('audit' + before); auditItems = reset ? j.items : auditItems.concat(j.items);
    $('#auditMore').hidden = j.items.length < 200; renderAudit();
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
}
function renderAudit() {
  var q = $('#qa').value.trim().toLowerCase();
  var rows = auditItems.filter(function (l) { return !q || [l.action, l.ip, l.dev, l.detail, l.space, spaceLabel(l.space), ACTOR[l.actor]].join(' ').toLowerCase().indexOf(q) >= 0; });
  $('#audit').innerHTML = rows.length ? rows.map(function (l) {
    return '<div class="r"><time>' + esc(when(l.at)) + '</time><div class="grow"><b>' + esc(l.action) + '</b>' + (l.detail ? ' · ' + esc(l.detail) : '') + (l.space ? ' <span class="muted">· ' + esc(spaceLabel(l.space)) + '</span>' : '') + '</div><span class="muted small">' + esc(ACTOR[l.actor] || l.actor) + (l.ip ? ' · ' + esc(l.ip) : '') + '</span></div>';
  }).join('') : '<div class="empty">Rien dans le journal.</div>';
}
$('#qa').oninput = renderAudit;
$('#auditMore').onclick = function () { loadAudit(false); };
var salons = [];
async function loadSalons() {
  try {
    var j = await api('salons'); salons = j.salons;
    $('#salonsNote').textContent = j.total + ' salon(s) créé(s) depuis la 3.94' + (j.total > salons.length ? ' ; les ' + salons.length + ' plus récents ci-dessous' : '') + '. Le serveur ne lit pas les messages (chiffrés).';
    $('#salons').innerHTML = salons.length ? salons.map(function (r, i) {
      var who = r.label || r.user || (r.space || '').slice(0, 12) + '…';
      return '<div class="r"><time>' + esc(when(r.at)) + '</time><div class="grow"><b>Créé par ' + esc(who) + '</b> <span class="code">' + esc(r.id.slice(0, 12)) + '…</span><div class="muted small">' + (r.closed ? 'Fermé' : (r.messages || 0) + ' message(s)' + (r.last ? ', dernier ' + ago(r.last) : '') + ' · ' + (r.sockets || 0) + ' connecté(s)') + '</div></div>'
        + (r.closed ? '<span class="tag">Fermé</span>' : '<button class="btn bad sm" data-close="' + i + '">Fermer</button>') + '</div>';
    }).join('') : '<div class="empty">Aucun salon.</div>';
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
}
$('#salons').onclick = async function (e) {
  var b = e.target.closest('[data-close]'); if (!b) return; var r = salons[+b.dataset.close];
  var ok = await ask({ title: 'Fermer ce salon ?', text: 'Ses messages sont effacés et les deux personnes sont déconnectées. Irréversible.', ok: 'Fermer le salon', danger: true });
  if (!ok) return;
  try { await api('salon-close', { id: r.id }); toast('Salon fermé'); loadSalons(); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
var inactive = [];
$('#find').onclick = async function () {
  try {
    var j = await api('inactive?days=' + encodeURIComponent($('#days').value)); inactive = j.spaces;
    $('#inactive').innerHTML = inactive.length ? inactive.map(function (s, i) {
      return '<label class="r"><input type="checkbox" data-k="' + i + '"><div class="grow"><b>' + esc(s.label || s.user || 'Espace sans libellé') + '</b> <span class="code">' + esc(s.space.slice(0, 16)) + '…</span></div><span class="muted small">Dernière activité ' + ago(s.last) + ' · ' + size(s.bytes) + '</span></label>';
    }).join('') : '<div class="empty">Aucun espace inactif depuis ' + j.days + ' jours.</div>';
    $('#purge').disabled = true;
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
$('#inactive').onchange = function () { $('#purge').disabled = !document.querySelector('#inactive input:checked'); };
$('#purge').onclick = async function () {
  var pick = Array.prototype.map.call(document.querySelectorAll('#inactive input:checked'), function (c) { return inactive[+c.dataset.k].space; });
  var r = await ask({ title: 'Effacer ' + pick.length + ' espace(s) ?', text: 'Données en ligne et accès supprimés. <b>Irréversible.</b>', input: { label: 'Tape EFFACER pour confirmer', placeholder: 'EFFACER', must: 'EFFACER' }, ok: 'Effacer', danger: true });
  if (!r) return;
  try { var j = await api('purge', { spaces: pick, days: Number($('#days').value) }); toast(j.deleted + ' espace(s) effacé(s)' + (j.more ? ' · il en reste : clique encore sur Effacer' : '')); $('#find').onclick(); load(); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};

/* ---- démarrage ---- */
if (!CONFIGURED) { showLogin('Backoffice pas encore configuré : lance sync-worker/scripts/admin-setup.mjs.'); $('#go').disabled = true; }
else api('spaces').then(function (j) { data = j.spaces; meta = j; expires = Number(localStorage.getItem('csm_admin_exp')) || Date.now() + 30 * 60e3; $('#login').hidden = true; $('#app').hidden = false; render(); }).catch(function (x) { if (x.message !== 'session') showLogin(''); });
setInterval(function () { if (!$('#app').hidden && tab === 'spaces') load(); }, 60e3);
</script></body></html>`;
