// Page du backoffice d'administration (src/security.js) : autonome (aucune ressource externe ; CSP stricte), tout le
// texte venu du serveur est échappé. Connexion (mot de passe + code TOTP en 6 cases), puis tableau de bord : chiffres
// clés (filtres), recherche, espaces en cartes (machines en ligne / hors ligne, ordres d'effacement), actions avec
// fenêtres de confirmation, notifications, durée de session restante. Thème clair ou sombre selon le système.
export const ADMIN_PAGE = (configured, withPassword = true) => String.raw`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Administration · Claude Sessions Manager</title>
<style>
:root{--bg:#0d0f12;--panel:#15181d;--panel2:#1b1f26;--line:#262b33;--fg:#e8eaed;--mut:#8b93a1;--acc:#d9a441;--acc2:#f0c26b;--ok:#3fb27f;--warn:#e0a040;--bad:#e5534b;--focus:#6ea8fe;--r:12px;--sh:0 10px 30px rgba(0,0,0,.35)}
@media (prefers-color-scheme:light){:root{--bg:#f4f5f7;--panel:#fff;--panel2:#f7f8fa;--line:#e3e6ea;--fg:#16191d;--mut:#5f6773;--sh:0 10px 30px rgba(20,30,50,.10)}}
*{box-sizing:border-box}[hidden]{display:none!important}html,body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
button,input{font:inherit;color:inherit}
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
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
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
@media (max-width:760px){.stats{grid-template-columns:repeat(2,1fr)}header.top{padding:10px 12px;gap:8px}header.top>b,#refresh{display:none}main{padding:12px}.bar{flex-wrap:wrap}.stat b{font-size:22px}.sp-h,.meta,.dev,.acts{padding-left:12px;padding-right:12px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style></head><body>

<section id="login" hidden>
  <form class="card" id="loginForm" novalidate>
    <div class="brand"><div class="logo" aria-hidden="true">CS</div><div><h1>Administration</h1><p>Serveur de synchro · Claude Sessions Manager</p></div></div>
    <div class="stack">
      <div class="field" id="pwField"${withPassword ? '' : ' hidden'}><label for="pw">Mot de passe</label>
        <div class="pw"><input class="inp" id="pw" type="password" autocomplete="current-password"${withPassword ? ' required' : ''}><button type="button" class="eye" id="eye" aria-label="Afficher le mot de passe">Afficher</button></div></div>
      <div class="field"><label id="otpL">Code à 6 chiffres <span class="muted small">(application d'authentification)</span></label>
        <div class="otp" role="group" aria-labelledby="otpL"></div></div>
      <button class="btn pri" id="go" type="submit" style="justify-content:center">Se connecter</button>
    </div>
    <div class="err" id="err" role="alert"></div>
    <p class="note">Session de 30 minutes · 5 essais par quart d'heure</p>
  </form>
</section>

<section id="app" hidden>
  <header class="top">
    <div class="logo" aria-hidden="true" style="width:32px;height:32px;border-radius:9px;font-size:12px">CS</div>
    <b>Administration</b><span class="grow"></span>
    <span class="pill" aria-label="Temps de session restant" id="left" title="Temps restant avant déconnexion"></span>
    <button class="btn ghost sm" id="refresh" title="Actualiser">Actualiser</button>
    <button class="btn sm" id="logout">Se déconnecter</button>
  </header>
  <main>
    <div class="stats" id="stats"></div>
    <div class="bar"><label class="sr" for="q">Rechercher</label><input class="inp" id="q" type="search" placeholder="Rechercher un libellé, une machine, une empreinte…"><span class="muted small" id="count"></span></div>
    <div class="list" id="list" aria-live="polite"></div>
  </main>
</section>

<dialog id="dlg"><form class="dlg" method="dialog" id="dlgForm"></form></dialog>
<div id="toasts" aria-live="polite"></div>

<script>
var CONFIGURED = ${configured ? 'true' : 'false'}, WITH_PASSWORD = ${withPassword ? 'true' : 'false'};
var $ = function (s) { return document.querySelector(s); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var ONLINE = 5 * 60e3, DAY = 864e5;
function ago(t) { if (!t) return 'jamais'; var s = Math.round((Date.now() - t) / 1000); if (s < 60) return "à l'instant"; var m = Math.round(s / 60); if (m < 60) return 'il y a ' + m + ' min'; var h = Math.round(m / 60); if (h < 48) return 'il y a ' + h + ' h'; return 'il y a ' + Math.round(h / 24) + ' j'; }
function day(t) { return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; }
function size(b) { b = b || 0; return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' Ko' : (b / 1048576).toFixed(1) + ' Mo'; }
function toast(msg, kind) { var t = document.createElement('div'); t.className = 'toast ' + (kind || 'ok'); t.textContent = msg; $('#toasts').append(t); setTimeout(function () { t.remove(); }, 4000); }

var expires = 0, data = [], filter = 'all', loading = false;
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
cells.forEach(function (c, i) {
  c.addEventListener('input', function () { c.value = c.value.replace(/\D/g, '').slice(-1); if (c.value && i < 5) cells[i + 1].focus(); if (code().length === 6) $('#loginForm').requestSubmit(); });
  c.addEventListener('keydown', function (e) { if (e.key === 'Backspace' && !c.value && i) { cells[i - 1].focus(); cells[i - 1].value = ''; } if (e.key === 'ArrowLeft' && i) cells[i - 1].focus(); if (e.key === 'ArrowRight' && i < 5) cells[i + 1].focus(); });
  c.addEventListener('paste', function (e) { var d = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6); if (!d) return; e.preventDefault(); cells.forEach(function (x, k) { x.value = d[k] || ''; }); (cells[d.length] || cells[5]).focus(); if (d.length === 6) $('#loginForm').requestSubmit(); });
});
$('#eye').onclick = function () { var p = $('#pw'), show = p.type === 'password'; p.type = show ? 'text' : 'password'; this.textContent = show ? 'Masquer' : 'Afficher'; this.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'); };
function showLogin(msg) {
  $('#app').hidden = true; $('#login').hidden = false;
  var e = $('#err'); e.textContent = msg || ''; e.classList.toggle('on', !!msg);
  cells.forEach(function (c) { c.value = ''; });
  setTimeout(function () { (!WITH_PASSWORD || $('#pw').value ? cells[0] : $('#pw')).focus(); }, 30);
}
$('#loginForm').addEventListener('submit', async function (e) {
  e.preventDefault();
  var err = $('#err'), go = $('#go');
  if (WITH_PASSWORD && !$('#pw').value) { err.textContent = 'Saisis ton mot de passe.'; err.classList.add('on'); $('#pw').focus(); return; }
  if (code().length !== 6) { err.textContent = 'Saisis les 6 chiffres affichés par ton application.'; err.classList.add('on'); (cells.find(function (c) { return !c.value; }) || cells[0]).focus(); return; }
  go.disabled = true; go.textContent = 'Connexion…'; err.classList.remove('on');
  try {
    await api('login', WITH_PASSWORD ? { password: $('#pw').value, code: code() } : { code: code() });
    $('#pw').value = ''; expires = Date.now() + 30 * 60e3; enter();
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
  $('#left').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  $('#left').title = 'Déconnexion automatique dans ' + Math.floor(s / 60) + ' min';
  if (!s) showLogin('Session expirée : reconnecte-toi.');
}, 1000);
async function load() {
  if (loading) return; loading = true;
  if (!data.length) $('#list').innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  try { data = (await api('spaces')).spaces; if (!expires) expires = Date.now() + 30 * 60e3; render(); }
  catch (x) { if (x.message !== 'session') $('#list').innerHTML = '<div class="empty">Chargement impossible : ' + esc(x.message) + '</div>'; }
  finally { loading = false; }
}
function online(d) { return d.seen && Date.now() - d.seen < ONLINE; }
function pending(s) { return s.wipes.filter(function (w) { return !w.done; }); }
var FILTERS = {
  all: { label: 'Espaces', test: function () { return true; } },
  active: { label: 'Actifs (24 h)', test: function (s) { return s.seen && Date.now() - s.seen < DAY; } },
  blocked: { label: 'Bloqués', test: function (s) { return s.blocked !== null; } },
  wipes: { label: 'Effacements en attente', test: function (s) { return pending(s).length > 0; } },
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
      + (s.blocked !== null ? '<span class="tag bad">Bloqué</span>' : on ? '<span class="tag ok">' + on + ' en ligne</span>' : '')
      + (wait.length ? '<span class="tag warn">' + wait.length + ' effacement' + (wait.length > 1 ? 's' : '') + ' en attente</span>' : '') + '</div>';
    var meta = '<div class="meta"><span>Créé le ' + day(s.createdAt) + '</span><span>Vu ' + ago(s.seen) + '</span><span>' + s.sessions + ' éléments</span><span>' + size(s.bytes) + '</span>'
      + (s.blocked ? '<span>Raison du blocage : ' + esc(s.blocked) + '</span>' : '') + '</div>';
    var devs = s.devices.length ? '<div class="devs">' + s.devices.map(function (d) {
      var w = s.wipes.find(function (x) { return x.dev === d.dev; });
      var state = w && !w.done ? '<span class="tag warn">Effacement en attente</span>' : w && w.done ? '<span class="tag">Effacée ' + ago(w.done) + '</span>' : '<button class="btn bad sm" data-a="wipe" data-i="' + i + '" data-dev="' + esc(d.dev) + '">Effacer cette machine</button>';
      return '<div class="dev"><span class="dot' + (online(d) ? ' on' : '') + '" title="' + (online(d) ? 'En ligne' : 'Hors ligne') + '"></span><div class="grow"><b>' + esc(d.name || 'Machine') + '</b> <span class="code">' + esc(d.dev) + '</span><div class="muted small">' + (online(d) ? 'En ligne' : 'Vue ' + ago(d.seen)) + '</div></div>' + state + '</div>';
    }).join('') + '</div>' : '<div class="meta">Aucune machine vue récemment.</div>';
    var acts = '<div class="acts"><button class="btn sm" data-a="label" data-i="' + i + '">Renommer</button>'
      + (s.blocked !== null ? '<button class="btn sm" data-a="unblock" data-i="' + i + '">Débloquer</button>' : '<button class="btn bad sm" data-a="block" data-i="' + i + '">Bloquer</button>')
      + (s.devices.length ? '<button class="btn bad sm" data-a="wipeall" data-i="' + i + '">Effacer toutes ses machines</button>' : '') + '</div>';
    return '<article class="sp' + (s.blocked !== null ? ' blocked' : '') + '">' + head + meta + devs + acts + '</article>';
  }).join('');
}
$('#stats').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; filter = filter === b.dataset.f && b.dataset.f !== 'all' ? 'all' : b.dataset.f; render(); };
$('#q').oninput = render;
$('#refresh').onclick = function () { load(); };
$('#logout').onclick = async function () { try { await api('logout', {}); } catch (e) { } expires = 0; data = []; showLogin(''); toast('Déconnecté'); };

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
      var r = await ask({ title: 'Renommer l’espace', text: 'Un libellé pour le reconnaître (visible seulement ici).', input: { label: 'Libellé', value: s.label || s.user || '', placeholder: 'ex. Khalil, poste du bureau' }, ok: 'Enregistrer' });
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
    if (a === 'wipeall') {
      var r5 = await ask({ title: 'Effacer toutes les machines de « ' + name + ' » ?', text: 'Chacune de ses ' + s.devices.length + ' machines s’efface à sa prochaine connexion. <b>Irréversible.</b>', input: { label: 'Tape EFFACER TOUT pour confirmer', placeholder: 'EFFACER TOUT', must: 'EFFACER TOUT' }, check: 'Effacer aussi ses données en ligne (conversations, sessions, coffre chiffrés)', ok: 'Tout effacer', danger: true });
      if (!r5) return; await api('wipe', { space: s.space, dev: '*', online: r5.check }); toast('Effacement demandé pour ' + s.devices.length + ' machine(s)');
    }
    await load();
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};

/* ---- démarrage ---- */
if (!CONFIGURED) { showLogin('Backoffice pas encore configuré : lance sync-worker/scripts/admin-setup.mjs.'); $('#go').disabled = true; }
else api('spaces').then(function (j) { data = j.spaces; expires = Date.now() + 30 * 60e3; $('#login').hidden = true; $('#app').hidden = false; render(); }).catch(function (x) { if (x.message !== 'session') showLogin(''); });
setInterval(function () { if (!$('#app').hidden) load(); }, 60e3);
</script></body></html>`;
