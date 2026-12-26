// Page du backoffice d'administration (src/security.js) : autonome (aucune ressource externe ; CSP stricte), tout le
// texte venu du serveur est échappé. Connexion (mot de passe + code TOTP en 6 cases), puis sept rubriques, comme la page Mon
// compte : Accueil (ce qui demande une action), Comptes (liste, puis détail avec empreinte et machines), Machines (toutes),
// Invitations, Salons, Journal, Entretien (comptes inactifs). Actions rangées dans « Gérer », avec fenêtre de confirmation.
// Thème clair ou sombre selon le système.
import { WIPE_FAILS } from './wipe-labels.js';
export const ADMIN_PAGE = (configured, withPassword = true, fromAccount = false, viaAccount = false) => String.raw`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Administration · Kalyxo Sessions</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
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
.shell{max-width:1120px;margin:0 auto;display:grid;grid-template-columns:210px minmax(0,1fr);gap:8px 24px;padding:20px}
.shell>main{display:grid;gap:16px;align-content:start;min-width:0;max-width:none!important;margin:0!important;padding:0!important}#banner:empty{display:none}.view{display:grid;gap:16px}.view[hidden]{display:none}
.side{position:sticky;top:76px;align-self:start;display:grid;gap:4px}.nv{display:flex;align-items:center;gap:12px;padding:11px 14px;border:1px solid transparent;border-radius:12px;background:transparent;color:var(--mut);font-weight:600;cursor:pointer;text-align:left;white-space:nowrap}
.nv:hover{color:var(--fg);background:var(--panel2)}.nv[aria-current=page]{color:var(--fg);background:var(--panel2);border-color:var(--line)}.nv[aria-current=page] svg{color:var(--acc)}
.nv svg{width:19px;height:19px;flex:none;fill:none;stroke:currentColor;stroke-width:1.700;stroke-linecap:round;stroke-linejoin:round}.nv span{flex:1}.nv i{font-style:normal;font-size:11px;font-weight:800;min-width:19px;text-align:center;padding:1px 6px;border-radius:99px;background:var(--warn);color:#1a1405}
.more{position:relative}.more>summary{list-style:none}.more>summary::-webkit-details-marker{display:none}.menu{position:absolute;right:0;top:calc(100% + 6px);z-index:4;display:grid;min-width:230px;padding:6px;border:1px solid var(--line);border-radius:12px;background:var(--panel);box-shadow:var(--sh)}
.menu button{border:0;background:transparent;text-align:left;padding:9px 12px;border-radius:8px;cursor:pointer;font-weight:600}.menu button:hover{background:var(--panel2)}.menu button.bad{color:var(--bad)}.menu hr{width:100%;border:0;border-top:1px solid var(--line);margin:4px 0}
@media (max-width:820px){.shell{grid-template-columns:minmax(0,1fr);padding:12px}.side{position:static;display:flex;overflow-x:auto;scrollbar-width:none;margin:0 -12px;padding:0 12px 4px}.nv{padding:9px 12px;gap:8px}}
.view{display:grid;gap:16px}.view[hidden]{display:none}.lead{margin:0;color:var(--mut);max-width:75ch}
.box{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);min-width:0}.box:has(.more[open]){position:relative;z-index:3}.box>h2{margin:0;font-size:15px;padding:14px 16px;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;align-items:center;gap:10px}.box>h2 .grow{flex:1}.pad{padding:14px 16px}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.stat{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;text-align:left;cursor:pointer}.stat:hover{border-color:var(--acc)!important}.stat b{display:block;font-size:24px;line-height:1.15}.stat span{color:var(--mut);font-size:12.5px;font-weight:600}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.bar .inp{flex:1;min-width:220px;max-width:460px}.chips{display:flex;flex-wrap:wrap;gap:6px}.chip{padding:5px 12px;border:1px solid var(--line);border-radius:99px;background:transparent;cursor:pointer;font-size:13px;font-weight:600;color:var(--mut)}.chip:hover{color:var(--fg)}.chip[aria-pressed=true]{color:var(--fg);border-color:var(--acc);background:color-mix(in srgb,var(--acc) 14%,transparent)}
.code{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:var(--mut)}
.tag{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:700;background:var(--panel2);color:var(--mut);white-space:nowrap}
.tag.bad{background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)}.tag.warn{background:color-mix(in srgb,var(--warn) 15%,transparent);color:var(--warn)}.tag.ok{background:color-mix(in srgb,var(--ok) 15%,transparent);color:var(--ok)}
.dev,.acct{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:12px 16px;border-top:1px solid var(--line)}.dev:first-child,.acct:first-child,h2+.dev{border-top:0}.dev .grow,.acct .grow{flex:1;min-width:190px}.dev b,.acct b{font-weight:600}
.acct{width:100%;border-left:0;border-right:0;border-bottom:0;background:transparent;text-align:left;cursor:pointer}.acct:hover{background:var(--panel2)}.acct:hover b{color:var(--acc)}.acct::after{content:'›';color:var(--mut);font-size:18px}.acct .use{width:120px}
.dot{width:9px;height:9px;border-radius:50%;background:var(--mut);flex:none}.dot.on{background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 25%,transparent)}
.gauge{height:6px;border-radius:9px;background:var(--panel2);margin-top:6px;overflow:hidden}.gauge i{display:block;height:100%;background:var(--acc)}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px 20px;margin:0;padding:16px}.facts div{min-width:0}.facts dt{font-size:12.5px;color:var(--mut)}.facts dd{margin:2px 0 0;font-weight:600}.facts .wide{grid-column:1/-1}.finger{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}.finger .code{overflow-wrap:anywhere;font-size:13px;color:var(--fg)}
.form{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;align-items:end;padding:16px}.form .inp{height:44px}.form details{grid-column:1/-1}.form summary{cursor:pointer;color:var(--mut);font-weight:600}.form details>div{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-top:12px}
.steps{margin:0;padding-left:20px;display:grid;gap:8px}
.empty{padding:22px 16px;color:var(--mut)}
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
.r{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:10px 16px;border-top:1px solid var(--line);font-size:13px}.r:first-child{border-top:0}
.r time{color:var(--mut);min-width:130px}.r .grow{flex:1;min-width:200px}
@media (max-width:760px){.stats{grid-template-columns:repeat(2,1fr)!important}.r time{min-width:0}header.top{padding:10px 12px;gap:8px}header.top>b,header.top .pill{display:none}.acct .use{width:auto}.acct .hide{display:none}.bar .inp{max-width:none}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
:root{--glass:rgba(255,255,255,.04);--glassl:rgba(255,255,255,.09)}@media (prefers-color-scheme:light){:root{--glass:rgba(255,255,255,.7);--glassl:rgba(0,0,0,.08)}}.card,.box,.stat,dialog{background:var(--glass)!important;border-color:var(--glassl)!important;border-radius:18px!important;box-shadow:0 20px 60px rgba(0,0,0,.25)}dialog{background:var(--panel)!important}.card{max-width:460px;padding:34px}.brand h1{font-size:22px;letter-spacing:-.3px}.btn{border-radius:11px;transition:.15s}.btn:hover{transform:translateY(-1px)}.btn.pri{background:linear-gradient(135deg,#e0ac4a,#b97f22)!important;border:0!important;color:#1a1205!important}.inp{border-radius:11px;background:var(--glass);border-color:var(--glassl)}header.top{background:rgba(10,12,16,.55)!important;border-bottom-color:var(--glassl)!important}@media (prefers-color-scheme:light){header.top{background:rgba(246,244,239,.7)!important}}.box h2{border-bottom-color:var(--glassl)!important}.stat b{font-size:26px}#login{background:radial-gradient(700px 380px at 50% 0%,rgba(224,172,74,.22),transparent 70%)}#login .card{max-width:480px;padding:40px 38px;text-align:left}#login .brand{flex-direction:column;align-items:flex-start;gap:14px;margin-bottom:26px}#login .logo,#login .logo img{width:56px;height:56px}#login .brand h1{font-size:28px;letter-spacing:-.6px;background:linear-gradient(90deg,#e0ac4a,#f5cd7c);-webkit-background-clip:text;background-clip:text;color:transparent}#login .brand p{font-size:14px}#login .btn.pri{width:100%;justify-content:center;padding:12px 16px;font-size:15px}#login .inp{padding:12px 14px;font-size:15px}
/* téléphone : tout le menu visible d'un coup, boutons au doigt, champs à 16 px (en dessous, Safari zoome sur la page) */
@media (max-width:700px){
.inp,input:not([type=checkbox]):not([type=radio]),select,textarea{font-size:16px!important}
.btn,.btn.sm,.chip{min-height:42px}.back{min-height:42px;display:inline-flex;align-items:center}
.card{padding:26px 20px!important}.check{flex-wrap:wrap}.check .small{flex-basis:100%;padding-left:26px}
header.top{gap:10px;padding:8px 12px}header.top .back,header.top .grow{display:none}header.top>b{display:block!important;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#refresh{width:42px;padding:0;justify-content:center;font-size:0}#refresh::before{content:"↻";font-size:20px;line-height:1}
.side{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(66px,1fr));gap:4px;margin:0;padding:0 0 4px;overflow:visible}
.nv{position:relative;flex-direction:column;justify-content:flex-start;gap:4px;min-height:60px;padding:8px 2px!important;font-size:11px;line-height:1.2;text-align:center;white-space:normal}
.nv i{position:absolute;top:4px;right:8px;margin:0}
dialog{width:calc(100vw - 24px)}
}
</style></head><body>

<section id="login" hidden>
  <form class="card" id="loginForm" novalidate>
    <a class="back" href="/" style="margin-bottom:18px">← Accueil du serveur</a><div class="brand"><div class="logo" aria-hidden="true"><img src="/favicon.svg" alt=""></div><div><h1>Administration</h1><p>Serveur de synchro · Kalyxo Sessions</p></div></div>
    <p id="viaAccount" hidden><a class="btn pri" id="viaLink" style="justify-content:center;text-decoration:none;display:flex">Entrer avec Mon compte</a><span class="muted small">Ton code de synchro suffit.</span></p>
    <div class="stack"${fromAccount ? ' hidden' : ''}>
      <div class="field" id="pwField"${withPassword ? '' : ' hidden'}><label for="pw">Mot de passe</label>
        <div class="pw"><input class="inp" id="pw" type="password" autocomplete="current-password"${withPassword ? ' required' : ''}><button type="button" class="eye" id="eye" aria-label="Afficher le mot de passe">Afficher</button></div></div>
      <div class="field"><label id="otpL">Code à 6 chiffres <span class="muted small">(application d'authentification)</span></label>
        <div class="otp" role="group" aria-labelledby="otpL"></div></div>
      <label class="check" style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="remember"> Rester connecté 30 jours sur cet appareil</label>
      <button class="btn pri" id="go" type="submit" style="justify-content:center">Se connecter</button>
    </div>
    <div class="err" id="err" role="alert"></div>
    <p class="note"${fromAccount ? ' hidden' : ''}>Session de 30 minutes (ou 30 jours si tu restes connecté) · 5 essais par quart d'heure</p>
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
  <div class="shell">
  <nav class="side" aria-label="Rubriques"><button type="button" class="nv" data-v="accueil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg><span>Accueil</span><i id="nb-accueil" hidden></i></button><button type="button" class="nv" data-v="comptes"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.500"/><path d="M3 20c0-3.500 2.700-6 6-6s6 2.500 6 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3 2.800 3 5.500"/></svg><span>Comptes</span><i id="nb-comptes" hidden></i></button><button type="button" class="nv" data-v="machines"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/></svg><span>Machines</span><i id="nb-machines" hidden></i></button><button type="button" class="nv" data-v="invitations"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/></svg><span>Invitations</span><i id="nb-invitations" hidden></i></button><button type="button" class="nv" data-v="salons"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg><span>Salons</span><i id="nb-salons" hidden></i></button><button type="button" class="nv" data-v="journal"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM9 9h6M9 13h6"/></svg><span>Journal</span><i id="nb-journal" hidden></i></button><button type="button" class="nv" data-v="entretien"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/></svg><span>Entretien</span><i id="nb-entretien" hidden></i></button></nav>
  <main>
    <div class="view" data-view="accueil">
      <section class="box"><h2>À traiter</h2><div id="todo" aria-live="polite"><div class="empty">Chargement…</div></div></section>
      <div class="stats" id="stats"></div>
      <section class="box"><h2><span class="grow">Dernière activité</span><button class="btn ghost sm" data-go="journal">Tout voir</button></h2><div id="auditShort"></div></section>
    </div>
    <div class="view" data-view="comptes" hidden>
      <div class="bar" id="spBar"><label class="sr" for="q">Rechercher un compte</label><input class="inp" id="q" type="search" placeholder="Nom, machine ou empreinte"><div class="chips" id="spFilters"></div></div>
      <div id="list"></div>
    </div>
    <div class="view" data-view="machines" hidden>
      <div class="bar"><label class="sr" for="qm">Rechercher une machine</label><input class="inp" id="qm" type="search" placeholder="Machine ou compte"><div class="chips" id="mFilters"></div></div>
      <section class="box" id="machines"></section>
    </div>
    <div class="view" data-view="invitations" hidden>
      <section class="box"><h2><span class="grow">Qui peut créer un compte ?</span><span id="signupTag"></span></h2><div class="pad" id="signupNote"></div></section>
      <section class="box"><h2>Nouvelle invitation</h2><form class="form" id="invForm">
        <div class="field"><label for="invWho">Nom de la personne</label><input class="inp" id="invWho" maxlength="80" autocomplete="off" required></div>
        <div class="field"><label for="invKind">Offre</label><select class="inp" id="invKind"></select></div>
        <div class="field"><label for="invMonths">Durée d’accès</label><select class="inp" id="invMonths"><option value="">Illimitée</option><option value="1">1 mois</option><option value="3">3 mois</option><option value="6">6 mois</option><option value="12">1 an</option><option value="24">2 ans</option></select></div>
        <div class="field"><label for="invMachines">Machines</label><input class="inp" id="invMachines" type="number" min="1" max="50" value="1"></div>
        <button class="btn pri" type="submit" style="justify-content:center">Créer l’invitation</button>
        <details><summary>Plus d’options</summary><div>
          <div class="field"><label for="invDays">Code valable (jours)</label><input class="inp" id="invDays" type="number" min="1" max="365" value="30"></div>
          <div class="field"><label for="invMachine">Réservée à une machine</label><input class="inp" id="invMachine" autocomplete="off" placeholder="Identifiant affiché par Kalyxo"></div>
          <div class="field"><label for="invNote">Note pour toi</label><input class="inp" id="invNote" maxlength="200" autocomplete="off"></div></div></details>
      </form></section>
      <section class="box"><h2>Invitations créées</h2><div id="invites"></div></section>
      <section class="box" id="billBox" hidden><h2>Abonnements</h2><div id="bills"></div></section>
      <section class="box" id="goneBox" hidden><h2>Comptes supprimés</h2><p class="muted small pad" style="margin:0">Leurs données en ligne sont effacées, mais leur droit au compte est gardé. Le rendre crée un code d’invitation, aux mêmes conditions.</p><div id="gone"></div></section>
    </div>
    <div class="view" data-view="salons" hidden><p class="lead" id="salonsNote"></p><section class="box" id="salons"></section></div>
    <div class="view" data-view="journal" hidden>
      <div class="bar"><label class="sr" for="qa">Filtrer le journal</label><input class="inp" id="qa" type="search" placeholder="Action, adresse, machine ou compte"><span class="muted small">90 derniers jours</span></div>
      <section class="box"><div id="audit"></div></section><div class="more-b" style="text-align:center"><button class="btn sm" id="auditMore" hidden>Voir plus ancien</button></div>
    </div>
    <div class="view" data-view="entretien" hidden>
      <p class="lead">Retrouve les comptes que plus personne n’utilise. Effacer un compte supprime ses données en ligne et son accès : ses machines reçoivent « code refusé ».</p>
      <section class="box"><h2><span class="grow">Comptes inactifs</span><button class="btn bad sm" id="purge" disabled>Effacer la sélection</button></h2>
        <div class="pad" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center"><label for="days">Sans activité depuis</label><input class="inp" id="days" type="number" min="30" max="3650" value="180" style="width:100px"><span>jours</span><button class="btn sm" id="find">Chercher</button></div><div id="inactive"></div></section>
    </div>
  </main></div>
</section>

<dialog id="dlg"><form class="dlg" method="dialog" id="dlgForm"></form></dialog>
<div id="toasts" aria-live="polite"></div>

<script>
var VIA_ACCOUNT = ${viaAccount ? 'true' : 'false'}, CONFIGURED = ${configured ? 'true' : 'false'}, WITH_PASSWORD = ${withPassword ? 'true' : 'false'};
var $ = function (s) { return document.querySelector(s); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
var ONLINE = 15 * 60e3, DAY = 864e5; // une machine se signale au plus toutes les 10 minutes
function ago(t) { if (!t) return 'jamais'; var s = Math.round((Date.now() - t) / 1000); if (s < 60) return "à l'instant"; var m = Math.round(s / 60); if (m < 60) return 'il y a ' + m + ' min'; var h = Math.round(m / 60); if (h < 48) return 'il y a ' + h + ' h'; return 'il y a ' + Math.round(h / 24) + ' j'; }
function day(t) { return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; }
function size(b) { b = b || 0; return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' Ko' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' Mo' : (b / 1073741824).toFixed(2) + ' Go'; }
function when(t) { return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function older(a, b) { var x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number); for (var k = 0; k < 3; k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) < (y[k] || 0); return false; }
function toast(msg, kind) { var t = document.createElement('div'); t.className = 'toast ' + (kind || 'ok'); t.textContent = msg; $('#toasts').append(t); setTimeout(function () { t.remove(); }, 4000); }

var expires = 0, data = [], filter = 'all', loading = false, meta = {}, view = 'accueil', opened = '', mFilter = 'all';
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
// code présaisi par Kalyxo Sessions (raccourci « Back-office ↗ », 3.99.8) : passé après le # (jamais envoyé au
// serveur), effacé de l'adresse aussitôt, valable le temps du code TOTP (30 s)
if (/^admin\./.test(location.hostname)) document.querySelectorAll('a.back').forEach(function (a) { a.href = 'https://' + location.hostname.slice(6) + '/'; a.textContent = '← Site'; }); // adresse réservée à l'administration
var preset = (/^#code=(\d{6})$/.exec(location.hash) || [])[1] || '';
if (VIA_ACCOUNT && /^admin\./.test(location.hostname)) { $('#viaAccount').hidden = false; $('#viaLink').href = 'https://compte.' + location.hostname.slice(6) + '/?vers=admin'; }
var ticket = (/^#entree=([0-9a-f]{64})(?:&vers=(?:cockpit|dns|invitations))?$/.exec(location.hash) || [])[1] || '', toPage = ticket && (/&vers=(cockpit|dns|invitations)$/.exec(location.hash) || [])[1]; // venu de Mon compte (src/owner-entry.js) : effacé de l'adresse aussitôt
var first = /^#(accueil|comptes|machines|invitations|salons|journal|entretien)$/.test(location.hash) ? location.hash.slice(1) : toPage === 'invitations' ? toPage : 'accueil';
var wasPreset = !!preset;
if (preset || ticket) history.replaceState(null, '', location.pathname + location.search);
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
function enter() { $('#login').hidden = true; $('#app').hidden = false; load(); show(first); }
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
  
  try { var j = await api('spaces'); data = j.spaces; meta = j; if (!expires) expires = Date.now() + 30 * 60e3; render(); }
  catch (x) { if (x.message !== 'session') $('#todo').innerHTML = '<div class="empty">Chargement impossible : ' + esc(x.message) + '</div>'; }
  finally { loading = false; }
}
function hard(s, dev) { var m = (s.machines || []).find(function (x) { return x.dev === dev; }); return m ? (m.os ? ' · ' + esc(m.os) : '') + (m.fp ? ' · matériel ' + esc(m.fp) : '') : ''; }
function online(d) { return d.seen && Date.now() - d.seen < ONLINE; }
function toApprove(s) { return (s.waiting || []).filter(function (w) { return w.state !== 'refused'; }); }
var KIND = { existant: 'Compte d’avant', ami: 'Ami', payant: 'Payant' };
// offres : un nombre de machines pour les comptes payants. Le nom d'une offre se déduit de ce nombre ; aucun paiement ne passe par ce serveur
var OFFERS = [{ id: 'solo', name: 'Solo', machines: 2 }, { id: 'pro', name: 'Pro', machines: 5 }, { id: 'equipe', name: 'Équipe', machines: 10 }];
function offerName(kind, machines) { if (kind !== 'payant') return KIND[kind] || ''; var o = OFFERS.find(function (x) { return x.machines === machines; }); return o ? 'Offre ' + o.name : 'Payant'; }
// n mois après la fin d'accès, ou après aujourd'hui si elle est passée ; fin de mois gardée (31 janvier + 1 mois : 28 février)
function addMonths(until, n) { var d = new Date(Math.max(until || 0, Date.now())), day0 = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day0, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); d.setHours(23, 59, 59, 0); return d.getTime(); }
function endTag(a) {
  if (!a.until || a.owner) return '';
  var left = a.until - Date.now();
  return left > 14 * DAY ? '' : left > 0 ? '<span class="tag warn">Accès jusqu’au ' + day(a.until) + '</span>' : left > -30 * DAY ? '<span class="tag bad">Lecture seule jusqu’au ' + day(a.until + 30 * DAY) + '</span>' : '<span class="tag bad">Accès terminé : à prolonger ou supprimer</span>';
}
// compte rendu de la machine (3.130) : état et codes, jamais de chemin ni de contenu
var FAILS = ${JSON.stringify(WIPE_FAILS)};
function wipeText(w) {
  var t = w.state === 'started' ? 'Effacement commencé ' + ago(w.done) + ', sans compte rendu' : w.state === 'uninstalling' ? 'Effacée ' + ago(w.done) + ', désinstallation lancée (non confirmée)' : w.state === 'partial' ? 'Effacement incomplet ' + ago(w.done) : 'Effacée ' + ago(w.done);
  if (w.full && w.scope !== 'all') t += ', tout effacer pas confirmé';
  return t + (w.failed ? ' (à vérifier : ' + w.failed.split(' ').map(function (c) { return FAILS[c] || 'autre'; }).join(', ') + ')' : '');
}
function pending(s) { return s.wipes.filter(function (w) { return !w.done; }); }
var DEV = {
  all: { label: 'Toutes', test: function () { return true; } },
  on: { label: 'En ligne', test: function (d) { return online(d); } },
  old: { label: 'À mettre à jour', test: function (d) { return isOld(d); } },
  cut: { label: 'Accès coupé', test: function (d, s) { return !!cutOf(s, d); } },
  away: { label: 'Pas vues depuis 30 jours', test: function (d) { return !d.seen || Date.now() - d.seen > 30 * DAY; } },
};
function isOld(d) { return !!(d.ver && meta.latest && older(d.ver, meta.latest)); }
function cutOf(s, d) { return (s.deviceBlocks || []).find(function (x) { return x.dev === d.dev; }); }
function endSoon(s) { return !s.account.owner && !(s.account.kind === 'payant' && s.account.until > Date.now()) && s.account.until && s.account.until - Date.now() < 14 * DAY; }
var FILTERS = {
  all: { label: 'Tous', test: function () { return true; } },
  active: { label: 'Actifs aujourd’hui', test: function (s) { return s.seen && Date.now() - s.seen < DAY; } },
  waiting: { label: 'Machine à approuver', test: function (s) { return toApprove(s).length > 0; } },
  blocked: { label: 'Bloqués', test: function (s) { return s.blocked !== null; } },
  wipes: { label: 'Effacement en attente', test: function (s) { return pending(s).length > 0; } },
  end: { label: 'Fin d’accès proche', test: function (s) { return !!endSoon(s); } },
};
// titre : ton libellé, sinon le nom choisi dans Kalyxo, sinon les noms des machines
function titleOf(s) { return s.label || s.user || s.devices.map(function (d) { return d.name; }).filter(Boolean).slice(0, 3).join(', ') || 'Compte sans nom'; }
function plural(n, one, many) { return n + ' ' + (n > 1 ? many : one); }
function chips(set, on, rows, attr) { return Object.keys(set).map(function (k) { var n = rows.filter(function (x) { return set[k].test(x[0], x[1]); }).length; return n || k === 'all' || k === on ? '<button type="button" class="chip" ' + attr + '="' + k + '" aria-pressed="' + (k === on) + '">' + set[k].label + ' · ' + n + '</button>' : ''; }).join(''); }
function menu(items, label) { return '<details class="more"><summary class="btn sm">' + (label || 'Gérer') + '</summary><div class="menu">' + items.join('') + '</div></details>'; }
function act(a, i, text, bad, dev) { return '<button type="button" data-a="' + a + '" data-i="' + i + '"' + (dev ? ' data-dev="' + esc(dev) + '"' : '') + (bad ? ' class="bad"' : '') + '>' + text + '</button>'; }
function tagsOf(s) {
  var on = s.devices.filter(online).length, a = s.account, w = pending(s).length;
  return (a.owner ? '<span class="tag ok">Ton compte</span>' : '') + (s.blocked !== null ? '<span class="tag bad">Bloqué' + (s.blockedBy === 'compte' ? ' par son utilisateur' : '') + '</span>' : on ? '<span class="tag ok">' + on + ' en ligne</span>' : '')
    + (w ? '<span class="tag warn">' + plural(w, 'effacement', 'effacements') + ' en attente</span>' : '') + (toApprove(s).length ? '<span class="tag warn">' + plural(toApprove(s).length, 'machine', 'machines') + ' à approuver</span>' : '')
    + (a.replaced ? '<span class="tag">Remplacé par un nouveau code</span>' : a.prev ? '<span class="tag warn">Nouveau code pas encore utilisé</span>' : endTag(a));
}
function waitHtml(s, w, i, who) {
  var no = w.state === 'refused', at = ' data-i="' + i + '" data-dev="' + esc(w.dev) + '" data-code="' + esc(w.code) + '"';
  return '<div class="dev"><span class="dot"></span><div class="grow"><b>' + esc(w.name || 'Machine') + '</b> ' + (no ? '<span class="tag bad">Refusée</span>' : w.state === 'ok' ? '<span class="tag warn">Ajoutée : à confirmer</span>' : '<span class="tag warn">À approuver</span>')
    + '<div class="muted small">' + (who ? 'Compte ' + esc(who) + ' · ' : '') + (w.os ? esc(w.os) + ' · ' : '') + 'demande ' + ago(w.at) + ' · code affiché sur la machine : <b class="code">' + esc(w.code) + '</b></div></div>'
    + (no || w.state === 'ok' ? '' : '<button class="btn bad sm" data-a="refuse"' + at + '>Refuser</button>') + '<button class="btn pri sm" data-a="approve"' + at + '>Approuver</button></div>';
}
function devHtml(s, d, i, who) {
  var w = s.wipes.find(function (x) { return x.dev === d.dev; }), cut = cutOf(s, d);
  var tags = (cut ? '<span class="tag bad">Accès coupé' + (cut.origin === 'compte' ? ' par son utilisateur' : '') + '</span> ' : '') + (w ? w.done ? '<span class="tag' + (w.failed || w.state === 'started' ? ' warn' : '') + '">' + esc(wipeText(w)) + '</span> ' : '<span class="tag warn">Effacement en attente</span> ' : '') + (isOld(d) ? '<span class="tag warn">À mettre à jour</span>' : '');
  return '<div class="dev"><span class="dot' + (online(d) ? ' on' : '') + '"></span><div class="grow"><b>' + esc(d.name || 'Machine') + '</b> ' + tags + '<div class="muted small">' + (who ? 'Compte ' + esc(who) + ' · ' : '') + (online(d) ? 'En ligne' : 'Vue ' + ago(d.seen)) + (d.ver ? ' · Kalyxo ' + esc(d.ver) : '') + (who ? '' : hard(s, d.dev) + ' · ' + esc(d.dev)) + '</div></div>'
    + menu([cut ? act('restore', i, 'Rétablir l’accès', 0, d.dev) : act('cut', i, 'Couper l’accès', 0, d.dev)].concat(w ? [] : ['<hr>', act('wipe', i, 'Effacer cette machine', 1, d.dev)])) + '</div>';
}
function use(s) { var max = s.quota || meta.defaultMax || 0; return { max: max, pct: max ? Math.min(100, Math.round((s.bytes || 0) / max * 100)) : 0 }; }
function detailHtml(s) {
  var i = data.indexOf(s), a = s.account, u = use(s), priv = meta.signup && meta.signup.mode !== 'open', fact = function (k, v, wide) { return '<div' + (wide ? ' class="wide"' : '') + '><dt>' + k + '</dt><dd>' + v + '</dd></div>'; };
  var items = [act('label', i, 'Renommer'), act('quota', i, 'Changer la place maximale')];
  if (priv && !a.owner && !a.replaced) items.push(act('machines', i, 'Nombre de machines'), act('allow', i, 'Admettre une machine d’avance')), a.kind === 'existant' || items.push(act('renew', i, 'Prolonger'), act('until', i, 'Changer la fin d’accès'));
  if (a.replaced) items.push(act('undo', i, 'Annuler le remplacement'));
  items.push('<hr>', s.blocked !== null ? act('unblock', i, 'Débloquer le compte') : act('block', i, 'Bloquer le compte', 1)); if (!a.owner) items.push(act('accdel', i, 'Supprimer le compte…', 1)); if (s.devices.length) items.push(act('wipeall', i, 'Effacer toutes ses machines', 1));
  return '<div style="display:grid;gap:16px"><div><button type="button" class="btn ghost sm" data-back>← Tous les comptes</button></div>'
    + '<section class="box"><h2><span>' + esc(titleOf(s)) + '</span>' + tagsOf(s) + '<span class="grow"></span>' + menu(items) + '</h2><dl class="facts">'
    + (s.blocked ? fact('Raison du blocage', esc(s.blocked), 1) : '') + (s.user && s.label && s.user !== s.label ? fact('Nom choisi dans Kalyxo', esc(s.user)) : '')
    + fact('Dernière activité', ago(s.seen)) + fact('Créé le', day(s.createdAt)) + fact('Stockage', size(s.bytes) + ' sur ' + size(u.max) + '<div class="gauge"><i style="width:' + u.pct + '%"></i></div>') + fact('Éléments synchronisés', Number(s.sessions || 0).toLocaleString('fr-FR'))
    + (priv ? fact('Accès', a.owner ? 'Sans limite' : offerName(a.kind, a.machines) + ', ' + (a.until ? 'jusqu’au ' + day(a.until) : 'illimité')) + (a.owner || (a.kind === 'existant' && !a.machines) ? '' : fact('Machines prévues', a.machines)) : '')
    + fact('Empreinte du compte', '<div class="finger"><span class="code">' + esc(s.space) + '</span><button type="button" class="btn sm" data-copy="' + esc(s.space) + '">Copier</button></div>', 1) + '</dl></section>'
    + (s.dropped ? '<section class="box"><div class="pad"><b>' + plural(s.dropped, 'demande retirée', 'demandes retirées') + ' en 7 jours.</b> Plus de 10 machines ont demandé l’accès en même temps : regarde le journal.</div></section>' : '')
    + ((s.waiting || []).length ? '<section class="box"><h2>Demandes de machines</h2>' + s.waiting.map(function (w) { return waitHtml(s, w, i); }).join('') + '</section>' : '')
    + '<section class="box"><h2>Machines (' + s.devices.length + ')</h2>' + (s.devices.map(function (d) { return devHtml(s, d, i); }).join('') || '<div class="empty">Aucune machine vue récemment.</div>') + '</section></div>';
}
function todoHtml() {
  var out = [], row = function (kind, tag, title, text, btn) { return '<div class="dev"><span class="tag ' + kind + '">' + tag + '</span><div class="grow"><b>' + title + '</b><div class="muted small">' + text + '</div></div>' + btn + '</div>'; };
  var see = function (s) { return '<button class="btn sm" data-open="' + esc(s.space) + '">Voir le compte</button>'; };
  data.forEach(function (s, i) { toApprove(s).forEach(function (w) { out.push(waitHtml(s, w, i, titleOf(s))); }); });
  data.forEach(function (s) {
    var n = esc(titleOf(s));
    if (s.dropped) out.push(row('bad', 'Important', n + ' : ' + plural(s.dropped, 'demande retirée', 'demandes retirées'), 'Trop de machines ont demandé l’accès à la fois.', see(s)));
    if (endSoon(s)) out.push(row('warn', 'À faire', n + ' : ' + (s.account.until > Date.now() ? 'accès jusqu’au ' + day(s.account.until) : 'accès terminé'), 'À prolonger, ou à laisser se fermer. Rien n’est effacé.', '<button class="btn pri sm" data-a="renew" data-i="' + data.indexOf(s) + '">Prolonger</button>' + see(s)));
    pending(s).length && out.push(row('', 'En cours', n + ' : ' + plural(pending(s).length, 'effacement', 'effacements') + ' en attente', 'Fait à la prochaine connexion de la machine.', see(s)));
  });
  var old = 0; data.forEach(function (s) { old += s.devices.filter(isOld).length; });
  if (old) out.push(row('', 'Conseil', plural(old, 'machine a', 'machines ont') + ' une ancienne version de Kalyxo', 'Version la plus récente vue ici : ' + esc(meta.latest) + '.', '<button class="btn sm" data-mf="old">Voir</button>'));
  return out.join('') || '<div class="pad" style="display:flex;gap:10px;align-items:center"><span class="dot on"></span><b>Rien à traiter.</b></div>';
}
var drawn = [];
function render() {
  var devs = []; data.forEach(function (s) { s.devices.forEach(function (d) { devs.push([d, s]); }); });
  var n = 0; data.forEach(function (s) { n += toApprove(s).length + (s.dropped ? 1 : 0) + (endSoon(s) ? 1 : 0); });
  $('#nb-accueil').textContent = n; $('#nb-accueil').hidden = !n;
  if (document.querySelector('.more[open]')) return; // menu ouvert : liste gardée jusqu'au prochain passage
  drawn = data; // les boutons visent la liste affichée, jamais celle qui vient d'arriver
  $('#todo').innerHTML = todoHtml();
  var sum = data.reduce(function (x, s) { return x + (s.bytes || 0); }, 0), st = function (go, big, small) { return '<button type="button" class="stat" ' + go + '><b>' + big + '</b><span>' + small + '</span></button>'; };
  $('#stats').innerHTML = st('data-go="comptes"', data.length, data.length > 1 ? 'Comptes' : 'Compte') + st('data-sf="active"', data.filter(FILTERS.active.test).length, 'Actifs aujourd’hui') + st('data-mf="on"', devs.filter(function (x) { return online(x[0]); }).length + ' / ' + devs.length, 'Machines en ligne') + st('data-go="comptes"', size(sum), 'Stockage utilisé');
  var one = opened && data.find(function (s) { return s.space === opened; }); $('#spBar').hidden = !!one;
  if (one) $('#list').innerHTML = detailHtml(one);
  else {
    opened = ''; var q = $('#q').value.trim().toLowerCase();
    $('#spFilters').innerHTML = chips(FILTERS, filter, data.map(function (s) { return [s]; }), 'data-f');
    var list = data.filter(FILTERS[filter].test).filter(function (s) { return !q || [s.label, s.user, s.space].concat(s.devices.map(function (d) { return d.name + ' ' + d.dev; })).join(' ').toLowerCase().indexOf(q) >= 0; });
    $('#list').innerHTML = '<section class="box">' + (list.map(function (s) {
      return '<button type="button" class="acct" data-open="' + esc(s.space) + '"><div class="grow"><b>' + esc(titleOf(s)) + '</b><div class="muted small">' + plural(s.devices.length, 'machine', 'machines') + ' · vu ' + ago(s.seen) + '</div></div>' + tagsOf(s) + '<div class="use hide"><span class="muted small">' + size(s.bytes) + '</span><div class="gauge"><i style="width:' + use(s).pct + '%"></i></div></div></button>';
    }).join('') || '<div class="empty">' + (data.length ? 'Aucun compte ne correspond.' : 'Aucun compte pour l’instant.') + '</div>') + '</section>';
  }
  var qm = $('#qm').value.trim().toLowerCase(); $('#mFilters').innerHTML = chips(DEV, mFilter, devs, 'data-mf');
  $('#machines').innerHTML = devs.filter(function (x) { return DEV[mFilter].test(x[0], x[1]) && (!qm || (x[0].name + ' ' + x[0].dev + ' ' + titleOf(x[1])).toLowerCase().indexOf(qm) >= 0); }).sort(function (a, b) { return (b[0].seen || 0) - (a[0].seen || 0); }).map(function (x) { return devHtml(x[1], x[0], data.indexOf(x[1]), titleOf(x[1])); }).join('') || '<div class="empty">Aucune machine ne correspond.</div>';
}

/* ---- rubriques ---- */
var VIEWS = ['accueil', 'comptes', 'machines', 'invitations', 'salons', 'journal', 'entretien'];
function show(v) {
  view = VIEWS.indexOf(v) < 0 ? 'accueil' : v;
  document.querySelectorAll('.view').forEach(function (x) { x.hidden = x.dataset.view !== view; });
  document.querySelectorAll('.nv').forEach(function (x) { if (x.dataset.v === view) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  history.replaceState(null, '', location.pathname + '#' + view); window.scrollTo(0, 0);
  if (view === 'invitations') loadInvites();
  if (view === 'journal' || view === 'accueil') loadAudit(true);
  if (view === 'salons') loadSalons();
}
document.addEventListener('click', async function (e) {
  var m = e.target.closest('.more'); document.querySelectorAll('.more[open]').forEach(function (x) { if (x !== m || e.target.closest('.menu')) x.open = false; });
  var b = e.target.closest('[data-v],[data-go],[data-open],[data-back],[data-f],[data-sf],[data-mf],[data-copy]'); if (!b) return; var d = b.dataset;
  if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast('Empreinte copiée'); } catch (x) { toast('Copie refusée par le navigateur.', 'bad'); } return; }
  if ('back' in d) { opened = ''; render(); return; }
  if (d.open) { opened = d.open; render(); show('comptes'); return; }
  if (d.f) { filter = d.f; render(); return; }
  if (d.sf) { filter = d.sf; opened = ''; render(); show('comptes'); return; }
  if (d.mf) { mFilter = d.mf; render(); if (view !== 'machines') show('machines'); return; }
  if (d.go === 'comptes' || d.v === 'comptes') { opened = ''; if (d.go) filter = 'all'; render(); }
  show(d.v || d.go);
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') document.querySelectorAll('.more[open]').forEach(function (m) { m.open = false; m.querySelector('summary').focus(); }); });
$('#qm').oninput = render;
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
document.querySelector('main').addEventListener('click', async function (e) {
  var b = e.target.closest('button[data-a]'); if (!b) return;
  var s = drawn[+b.dataset.i], a = b.dataset.a, name = s.label || s.user || 'ce compte';
  try {
    if (a === 'label') {
      var r = await ask({ title: 'Renommer le compte', text: 'Un libellé pour le reconnaître (visible seulement ici).', input: { label: 'Libellé', value: s.label || s.user || '', placeholder: 'ex. Alex, poste du bureau' }, ok: 'Enregistrer' });
      if (!r) return; await api('label', { space: s.space, label: r.value }); toast('Libellé enregistré');
    }
    if (a === 'block') {
      var r2 = await ask({ title: 'Bloquer « ' + name + ' » ?', text: 'Toutes ses machines perdent aussitôt l’accès au serveur (synchro, salons). Ses données ne sont pas effacées ; tu peux débloquer à tout moment.', input: { label: 'Raison (facultatif)', placeholder: 'ex. ordinateur volé' }, ok: 'Bloquer', danger: true });
      if (!r2) return; await api('block', { space: s.space, blocked: true, reason: r2.value }); toast('Compte bloqué');
    }
    if (a === 'accdel') { if (await dropAccount(s.space, name)) opened = ''; else return; }
    if (a === 'unblock') {
      var r3 = await ask({ title: 'Débloquer « ' + name + ' » ?', text: 'Ses machines retrouvent l’accès au serveur.', ok: 'Débloquer' });
      if (!r3) return; await api('block', { space: s.space, blocked: false }); toast('Compte débloqué');
    }
    if (a === 'wipe') {
      var dev = s.devices.find(function (d) { return d.dev === b.dataset.dev; }), dn = (dev && dev.name) || b.dataset.dev;
      var r4 = await ask({ title: 'Effacer « ' + dn + ' » ?', text: 'À sa prochaine connexion, cette machine efface toutes les données de Kalyxo et les conversations de ses sessions, puis repart vierge. Le dossier Kalyxo Drive, <span class="code">~/.claude</span>, le compte Claude et l’application restent : seul le titulaire du compte peut les faire effacer. <b>Irréversible.</b> Les autres machines ne sont pas touchées.', input: { label: 'Tape EFFACER pour confirmer', placeholder: 'EFFACER', must: 'EFFACER' }, ok: 'Effacer la machine', danger: true });
      if (!r4) return; await api('wipe', { space: s.space, dev: b.dataset.dev }); toast('Effacement demandé pour ' + dn);
    }
    if (a === 'cut') {
      var dc = s.devices.find(function (d) { return d.dev === b.dataset.dev; }), cn = (dc && dc.name) || b.dataset.dev;
      var r6 = await ask({ title: 'Couper l’accès de « ' + cn + ' » ?', text: 'Cette machine seule ne peut plus se synchroniser ; les autres machines du compte ne sont pas touchées. Réversible. Son utilisateur ne pourra pas rétablir un accès coupé ici.', input: { label: 'Raison (facultatif)', placeholder: 'ex. ordinateur volé' }, ok: 'Couper l’accès', danger: true });
      if (!r6) return; await api('device', { space: s.space, dev: b.dataset.dev, blocked: true, reason: r6.value }); toast('Accès coupé pour ' + cn);
    }
    if (a === 'restore') { await api('device', { space: s.space, dev: b.dataset.dev, blocked: false }); toast('Accès rétabli'); }
    if (a === 'approve') {
      var w1 = s.waiting.find(function (x) { return x.dev === b.dataset.dev; }) || {};
      if (!(await ask({ title: 'Approuver « ' + (w1.name || b.dataset.dev) + ' » ?', text: 'Demande à la personne le code affiché par Kalyxo sur cette machine (Réglages › Synchronisation). Il doit être exactement <b class="code">' + esc(b.dataset.code) + '</b>. Sinon, refuse.', ok: 'Le code est le même : approuver' }))) return;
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
      var r9 = await ask({ title: 'Admettre une machine d’avance', text: 'Elle entrera sans attendre, en plus du nombre prévu. Son identifiant est dans Kalyxo : Réglages › Synchronisation › « Identifiant de cette machine ».', input: { label: 'Identifiant de la machine', placeholder: 'XXXX-XXXX-XXXX-XXXX' }, ok: 'Admettre' });
      if (!r9) return; await api('machine-allow', { space: s.space, machine: r9.value }); toast('Machine admise d’avance');
    }
    if (a === 'renew') {
      var r11 = await ask({ title: 'Prolonger « ' + name + ' »', text: 'Accès actuel : ' + (s.account.until ? 'jusqu’au ' + day(s.account.until) : 'illimité') + '. Les mois s’ajoutent à cette date, ou à aujourd’hui si elle est passée.', input: { label: 'Nombre de mois (1 à 36)', value: '1' }, ok: 'Prolonger' });
      if (!r11) return; var mo = Number(r11.value); if (!(Number.isInteger(mo) && mo >= 1 && mo <= 36)) { toast('Nombre de mois invalide : 1 à 36', 'bad'); return; }
      var to = addMonths(s.account.until, mo); await api('access', { space: s.space, until: to }); toast('Accès jusqu’au ' + day(to));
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
      var r5 = await ask({ title: 'Effacer toutes les machines de « ' + name + ' » ?', text: 'Chacune de ses ' + s.devices.length + ' machines efface les données de Kalyxo à sa prochaine connexion. <b>Irréversible.</b>', input: { label: 'Tape EFFACER TOUT pour confirmer', placeholder: 'EFFACER TOUT', must: 'EFFACER TOUT' }, check: 'Effacer aussi ses données en ligne (conversations, sessions, coffre chiffrés)', ok: 'Tout effacer', danger: true });
      if (!r5) return; await api('wipe', { space: s.space, dev: '*', online: r5.check }); toast('Effacement demandé pour ' + plural(s.devices.length, 'machine', 'machines'));
    }
    await load();
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
});

/* ---- invitations ---- */
var INV = { waiting: ['warn', 'En attente'], used: ['ok', 'Utilisée'], expired: ['', 'Expirée'], revoked: ['bad', 'Révoquée'] };
async function loadInvites() {
  try {
    var j = await api('invitations'), g = j.signup;
    $('#signupTag').innerHTML = g.mode === 'open' ? '<span class="tag warn">Tout le monde</span>' : g.mode === 'invite' ? '<span class="tag ok">Sur invitation</span>' : '<span class="tag bad">Personne</span>';
    $('#signupNote').innerHTML = '<p style="margin:0">' + (g.mode === 'open' ? 'N’importe qui peut créer un compte sur ce serveur. Une invitation ne sert qu’une fois l’inscription réservée : règle <span class="code">SIGNUP=invite</span> sur le serveur.' : g.mode === 'invite' ? 'Il faut un code d’invitation pour créer un compte.' : 'Aucun nouveau compte n’est accepté, même avec un code.') + (g.grace > Date.now() ? ' Les versions 3.127 et plus anciennes sont acceptées jusqu’au ' + day(g.grace) + '.' : '') + '</p>'
      + (g.owner ? '' : '<p class="muted" style="margin:10px 0 0">Ton compte n’est pas déclaré propriétaire : il suit les mêmes règles que les autres. Ouvre-le dans Comptes, copie son empreinte, puis règle <span class="code">OWNER_SPACE</span> sur le serveur.</p>');
    $('#billBox').hidden = !j.billing;
    $('#bills').innerHTML = (j.billing || []).map(function (v) {
      var live = v.status === 'actif', acc = v.space && data.find(function (s) { return s.space === v.space; });
      return '<div class="dev"><div class="grow"><b>' + esc(v.person) + '</b> <span class="tag ' + (live ? 'ok' : v.status === 'résilié' ? '' : 'warn') + '">' + esc(live ? 'Actif' : v.status.charAt(0).toUpperCase() + v.status.slice(1)) + '</span><div class="muted small">' + esc(offerName('payant', v.machines)) + ' · payé jusqu’au ' + day(v.until - 3 * DAY) + (v.email ? ' · ' + esc(v.email) : '') + (v.used ? '' : ' · code pas encore utilisé') + '</div></div>'
        + (acc ? '<button class="btn sm" data-open="' + esc(v.space) + '">Voir le compte</button>' : v.used || v.status === 'remboursement' || v.status === 'litige' ? '' : '<button class="btn sm" data-bill="' + esc(v.sub) + '">Afficher le code</button>') + '</div>';
    }).join('') || '<div class="empty">Aucun abonnement pour l’instant.</div>';
    $('#goneBox').hidden = !(j.gone || []).length;
    $('#gone').innerHTML = (j.gone || []).map(function (v) { return '<div class="r"><time>' + esc(day(v.gone)) + '</time><div class="grow"><b>' + esc(v.person || v.space.slice(0, 12) + '…') + '</b><div class="muted small">' + esc(KIND[v.kind] || v.kind) + (v.until ? ' · accès jusqu’au ' + day(v.until) : '') + '</div></div><button class="btn sm" data-restore="' + esc(v.space) + '">Rendre le compte</button></div>'; }).join('');
    $('#invites').innerHTML = j.items.length ? j.items.map(function (v) {
      var lost = v.used && !data.some(function (x) { return x.space === v.space; }), st = lost ? ['', 'Compte supprimé'] : INV[v.state] || ['', v.state];
      return '<div class="r"><time>' + esc(day(v.created)) + '</time><div class="grow"><b>' + esc(v.person) + '</b> <span class="tag ' + st[0] + '">' + esc(st[1]) + (v.used && !lost ? ' le ' + day(v.used) : '') + '</span><div class="muted small">' + esc(offerName(v.kind, v.machines) || v.kind) + ' · ' + (v.months ? v.months + ' mois' : 'illimitée') + ' · ' + plural(v.machines, 'machine', 'machines')
        + (v.machine ? ' · réservée à ' + esc(v.machine.slice(0, 6)) : '') + (v.state === 'waiting' ? ' · à utiliser avant le ' + day(v.exp) : '') + (v.space && !lost ? ' · compte ' + esc(spaceLabel(v.space)) : '') + (v.note ? ' · ' + esc(v.note) : '') + '</div></div>'
        + (v.state === 'waiting' ? '<button class="btn bad sm" data-revoke="' + esc(v.id) + '">Révoquer</button>' : inviteActs(v)) + '</div>';
    }).join('') : '<div class="empty">Aucune invitation.</div>';
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
}
// invitation déjà utilisée : le compte qu'elle a ouvert. Révoquer se défait ; supprimer, non, et seulement après avoir révoqué
function inviteActs(v) {
  var s = v.space && data.find(function (x) { return x.space === v.space; }); if (!s) return '<button class="btn sm" data-invdrop="' + esc(v.id) + '">Retirer de la liste</button>'; if (s.account && s.account.owner) return '';
  var b = function (k, t, bad) { return '<button class="btn sm' + (bad ? ' bad' : '') + '" data-inv="' + k + '" data-space="' + esc(v.space) + '" data-who="' + esc(v.person) + '">' + t + '</button>'; };
  return (s.blocked === null ? b('off', 'Révoquer l’accès…', 1) : '<span class="tag bad">Accès révoqué</span>' + b('on', 'Rétablir')) + b('del', 'Supprimer…', 1);
}
// coupé d'abord, puis effacé : le serveur n'efface qu'un compte bloqué
async function dropAccount(space, who) {
  if (!(await ask({ title: 'Supprimer le compte de « ' + who + ' » ?', text: 'Son accès est coupé aussitôt, puis son compte et tout ce qu’il a en ligne sont effacés. <b>Irréversible.</b> Pour revenir, il faudra une nouvelle invitation.', input: { label: 'Tape SUPPRIMER pour confirmer', placeholder: 'SUPPRIMER', must: 'SUPPRIMER' }, ok: 'Supprimer', danger: true }))) return false;
  await api('block', { space: space, blocked: true, reason: 'accès révoqué' }); await api('account-delete', { space: space, confirm: 'SUPPRIMER' }); toast('Compte supprimé'); return true;
}
$('#invites').addEventListener('click', async function (e) {
  var x0 = e.target.closest('[data-invdrop]'); if (x0) { try { await api('invite-drop', { id: x0.dataset.invdrop }); loadInvites(); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); } return; }
  var b = e.target.closest('[data-inv]'); if (!b) return; var k = b.dataset.inv, who = esc(b.dataset.who), o = { space: b.dataset.space };
  try {
    if (k === 'off') { if (!(await ask({ title: 'Révoquer l’accès de « ' + b.dataset.who + ' » ?', text: 'Effet immédiat : ' + who + ' ne peut plus rien lire ni enregistrer, depuis sa page, son plugin ou ses ordinateurs. Rien n’est effacé, tu peux rétablir.', ok: 'Révoquer', danger: true }))) return; await api('block', Object.assign(o, { blocked: true, reason: 'accès révoqué' })); toast('Accès révoqué'); }
    if (k === 'on') { await api('block', Object.assign(o, { blocked: false })); toast('Accès rétabli'); }
    if (k === 'del' && !(await dropAccount(o.space, b.dataset.who))) return;
    await load(); loadInvites();
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
});
// offre choisie : machines remplies, et un mois par défaut pour une offre payante (modifiables)
$('#invKind').innerHTML = '<option value="ami">Ami (gratuit)</option>' + OFFERS.map(function (o) { return '<option value="' + o.id + '">' + o.name + ' · ' + o.machines + ' machines</option>'; }).join('') + '<option value="payant">Payant, sur mesure</option>';
$('#invKind').onchange = function () { var v = this.value, o = OFFERS.find(function (x) { return x.id === v; }); $('#invMachines').value = o ? o.machines : 1; $('#invMonths').value = v === 'ami' ? '' : '1'; };
$('#invForm').onsubmit = async function (e) {
  e.preventDefault();
  try {
    var j = await api('invite-create', { person: $('#invWho').value, kind: $('#invKind').value === 'ami' ? 'ami' : 'payant', months: Number($('#invMonths').value) || 0, machines: Number($('#invMachines').value), days: Number($('#invDays').value), machine: $('#invMachine').value.trim(), note: $('#invNote').value });
    loadInvites();
    await ask({ title: 'Code d’invitation', text: 'Affiché une seule fois : copie-le maintenant et donne-le à la personne.' + ($('#invKind').value === 'ami' ? ' Sans Kalyxo, elle ouvre ce lien. Dans Kalyxo, elle saisit le code à la fin du lien : <b>' + esc(j.code) + '</b>.' : ' Offre payante : attends d’avoir reçu le paiement.'), input: $('#invKind').value === 'ami' && location.host.indexOf('admin.') === 0 ? { label: 'Lien à envoyer', value: 'https://' + location.host.replace(/^admin/, 'compte') + '/#invitation=' + j.code } : { label: 'Code', value: j.code }, ok: 'C’est noté' });
    $('#invForm').reset();
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
$('#bills').onclick = async function (e) {
  var b = e.target.closest('[data-bill]'); if (!b) return;
  try { var j = await api('billing-code', { sub: b.dataset.bill }); await ask({ title: 'Code de ce client', text: 'À lui renvoyer s’il l’a perdu. Il sert une seule fois.', input: { label: 'Code', value: j.code }, ok: 'C’est noté' }); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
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
    $('#auditShort').innerHTML = auditItems.slice(0, 6).map(auditRow).join('') || '<div class="empty">Rien dans le journal.</div>';
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
}
function auditRow(l) {
  return '<div class="r"><time>' + esc(when(l.at)) + '</time><div class="grow"><b>' + esc(l.action) + '</b>' + (l.detail ? ' · ' + esc(l.detail) : '') + (l.space ? ' <span class="muted">· ' + esc(spaceLabel(l.space)) + '</span>' : '') + '</div><span class="muted small">' + esc(ACTOR[l.actor] || l.actor) + (l.ip ? ' · ' + esc(l.ip) : '') + '</span></div>';
}
function renderAudit() {
  var q = $('#qa').value.trim().toLowerCase();
  var rows = auditItems.filter(function (l) { return !q || [l.action, l.ip, l.dev, l.detail, l.space, spaceLabel(l.space), ACTOR[l.actor]].join(' ').toLowerCase().indexOf(q) >= 0; });
  $('#audit').innerHTML = rows.map(auditRow).join('') || '<div class="empty">Rien ne correspond.</div>';
}
$('#qa').oninput = renderAudit;
$('#auditMore').onclick = function () { loadAudit(false); };
var salons = [];
async function loadSalons() {
  try {
    var j = await api('salons'); salons = j.salons;
    $('#salonsNote').textContent = 'Les conversations entre utilisateurs de Kalyxo. Leurs messages sont chiffrés : le serveur ne peut pas les lire.' + (j.total > salons.length ? ' Les ' + salons.length + ' plus récents sur ' + j.total + '.' : '');
    $('#salons').innerHTML = salons.length ? salons.map(function (r, i) {
      var who = r.label || r.user || (r.space || '').slice(0, 12) + '…';
      return '<div class="r"><time>' + esc(when(r.at)) + '</time><div class="grow"><b>Créé par ' + esc(who) + '</b> <span class="code">' + esc(r.id.slice(0, 12)) + '…</span><div class="muted small">' + (r.closed ? 'Fermé' : plural(r.messages || 0, 'message', 'messages') + (r.last ? ', dernier ' + ago(r.last) : '') + ' · ' + plural(r.sockets || 0, 'connecté', 'connectés')) + '</div></div>'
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
      return '<label class="r"><input type="checkbox" data-k="' + i + '"><div class="grow"><b>' + esc(s.label || s.user || 'Compte sans nom') + '</b> <span class="code">' + esc(s.space.slice(0, 16)) + '…</span></div><span class="muted small">Dernière activité ' + ago(s.last) + ' · ' + size(s.bytes) + '</span></label>';
    }).join('') : '<div class="empty">Aucun compte inactif depuis ' + j.days + ' jours.</div>';
    $('#purge').disabled = true;
  } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};
$('#inactive').onchange = function () { $('#purge').disabled = !document.querySelector('#inactive input:checked'); };
$('#purge').onclick = async function () {
  var pick = Array.prototype.map.call(document.querySelectorAll('#inactive input:checked'), function (c) { return inactive[+c.dataset.k].space; });
  var r = await ask({ title: 'Effacer ' + plural(pick.length, 'compte', 'comptes') + ' ?', text: 'Données en ligne et accès supprimés. <b>Irréversible.</b>', input: { label: 'Tape EFFACER pour confirmer', placeholder: 'EFFACER', must: 'EFFACER' }, ok: 'Effacer', danger: true });
  if (!r) return;
  try { var j = await api('purge', { spaces: pick, days: Number($('#days').value) }); toast(plural(j.deleted, 'compte effacé', 'comptes effacés') + (j.more ? ' · il en reste : clique encore sur Effacer' : '')); $('#find').onclick(); load(); } catch (x) { if (x.message !== 'session') toast(x.message, 'bad'); }
};

/* ---- démarrage ---- */
// ouverte directement, sans session : passage par Mon compte, qui ramène ici
var direct = VIA_ACCOUNT && /^admin\./.test(location.hostname) && !ticket && (!wasPreset || ${fromAccount ? 'true' : 'false'}); // ancien raccourci de l'application (#code=…) : sans effet une fois l'entrée par mot de passe retirée
if (!CONFIGURED) { showLogin('Backoffice pas encore configuré : lance sync-worker/scripts/admin-setup.mjs.'); $('#go').disabled = true; }
else (direct ? fetch('/admin/api/cockpit', { credentials: 'same-origin' }).then(function (r) { if (r.status !== 401) return; location.replace($('#viaLink').href); return new Promise(function () { }); }) : ticket ? api('enter', { ticket: ticket }).then(function (r) { try { localStorage.setItem('csm_admin_exp', String(r.exp)); } catch (e) { } if (toPage && toPage !== 'invitations') { location.replace('/' + toPage + '/'); return new Promise(function () { }); } }) : Promise.resolve()).then(function () { return api('spaces'); }).then(function (j) { data = j.spaces; meta = j; expires = Number(localStorage.getItem('csm_admin_exp')) || Date.now() + 30 * 60e3; $('#login').hidden = true; $('#app').hidden = false; render(); show(first); }).catch(function (x) { if (x.message !== 'session') showLogin(''); });
setInterval(function () { if (!$('#app').hidden && ['accueil', 'comptes', 'machines'].indexOf(view) >= 0) load(); }, 60e3);
</script></body></html>`;
