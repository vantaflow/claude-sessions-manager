// Page Mon compte (3.94, /compte) : chaque utilisateur gère son espace de synchro depuis n'importe quel navigateur,
// avec son code de synchro. Le code ne quitte jamais le navigateur : la page en tire la clé d'accès comme l'app
// (HKDF-SHA256, lib/sync.js authKey) et la garde en mémoire le temps de la visite. « Rester connecté » : le code est gardé
// chiffré dans ce navigateur, la clé qui l'ouvre reste sur le serveur derrière un cookie HttpOnly (src/devices.js). Autonome (aucune ressource
// externe ; CSP stricte), tout le texte venu du serveur est échappé. Routes : /account (src/security.js).
import { SYNC_CODE_JS } from './sync-code-script.js';

import { WIPE_FAILS } from './wipe-labels.js';
// adresses que la page peut afficher dans un cadre (« Mes fichiers ») : les voisines de la sienne, en https ; aucune sans nom de domaine
export const framesOf = host => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/.test(host) && host.split('.').length > 2 ? `https://*.${host.slice(host.indexOf('.') + 1)}` : "'none'";
export const ACCOUNT_PAGE = String.raw`<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Mon compte · Kalyxo Sessions</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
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
.shell{max-width:1120px;margin:0 auto;display:grid;grid-template-columns:210px minmax(0,1fr);gap:8px 24px;padding:20px}
.shell>main{display:grid;gap:16px;align-content:start;min-width:0;max-width:none!important;margin:0!important;padding:0!important}#banner:empty{display:none}.view{display:grid;gap:16px}.view[hidden]{display:none}
.side{position:sticky;top:76px;align-self:start;display:grid;gap:4px}.nv{display:flex;align-items:center;gap:12px;padding:11px 14px;border:1px solid transparent;border-radius:12px;background:transparent;color:var(--mut);font-weight:600;cursor:pointer;text-align:left;white-space:nowrap}
.nv:hover{color:var(--fg);background:var(--panel2)}.nv[aria-current=page]{color:var(--fg);background:var(--panel2);border-color:var(--line)}.nv[aria-current=page] svg{color:var(--acc)}
.nv svg{width:19px;height:19px;flex:none;fill:none;stroke:currentColor;stroke-width:1.700;stroke-linecap:round;stroke-linejoin:round}.nv span{flex:1}.nv i{font-style:normal;font-size:11px;font-weight:800;min-width:19px;text-align:center;padding:1px 6px;border-radius:99px;background:var(--warn);color:#1a1405}
.lead{margin:0;color:var(--mut)}.help{color:var(--mut);font-size:13px}.help summary{cursor:pointer}.help p{margin:8px 0 0}.steps{margin:0;padding-left:20px;display:grid;gap:8px}
button.stat{text-align:left;cursor:pointer;color:inherit}button.stat:hover{border-color:var(--acc)!important}
.okline{display:flex;align-items:center;gap:10px;padding:14px 16px}
.more{position:relative}.more>summary{list-style:none}.more>summary::-webkit-details-marker{display:none}.menu{position:absolute;right:0;top:calc(100% + 6px);z-index:4;display:grid;min-width:230px;padding:6px;border:1px solid var(--line);border-radius:12px;background:var(--panel);box-shadow:var(--sh)}
.menu button{border:0;background:transparent;text-align:left;padding:9px 12px;border-radius:8px;cursor:pointer;font-weight:600}.menu button:hover{background:var(--panel2)}.menu button.bad{color:var(--bad)}.menu hr{width:100%;border:0;border-top:1px solid var(--line);margin:4px 0}
.box:has(.more[open]){overflow:visible}.find{display:flex;gap:10px}.find .inp{flex:1;min-width:0}
.cardrow{display:block;width:100%;text-align:left;border:0;border-top:1px solid var(--line);background:transparent;padding:12px 4px;cursor:pointer}.cardrow:first-child{border-top:0}.cardrow:hover b{color:var(--acc)}.cardrow b{display:block;font-weight:600}
.cardrow .tag{margin-right:8px;vertical-align:1px}.cardrow b{display:inline}.cardrow .muted{display:block;margin-top:2px}.daysep{margin:18px 0 4px;font-size:12px;font-weight:700;color:var(--mut)}.daysep:first-child{margin-top:0}.daysep+.cardrow{border-top:0}
.pager{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}.pager .grow{flex:1;min-width:110px}.pager .btn{min-width:34px;justify-content:center}.pager [aria-current]{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,transparent)}#cardsBox{scroll-margin-top:76px}
.fiche{display:grid;gap:16px;margin:2px 0 16px;padding:16px 18px;border:1px solid var(--line);border-radius:12px;background:var(--panel2);overflow-wrap:anywhere;line-height:1.6}.fiche h3{margin:0 0 4px;font-size:12px;font-weight:700;color:var(--mut)}.fiche p{margin:0;max-width:75ch}.fiche ul{margin:0;padding-left:18px;display:grid;gap:4px;max-width:75ch}
.fiche .next{padding:12px 14px;border:1px solid color-mix(in srgb,var(--acc) 35%,var(--line));border-radius:10px;background:color-mix(in srgb,var(--acc) 8%,transparent)}.fiche .next h3{color:var(--fg)}
body:not(.seul) .solo,body.seul .app,body.seul .nv:not([data-v=memoire]):not([data-v=securite]){display:none!important}
.fiche .pts{display:grid;gap:2px}.fiche .pt{display:flex;gap:10px;align-items:baseline;width:100%;padding:6px 8px;margin-left:-8px;border:0;border-radius:8px;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}.fiche .pt:hover{background:color-mix(in srgb,var(--mut) 12%,transparent)}.fiche .pt::before{content:'›';color:var(--mut);transition:transform .15s}.fiche .pt[aria-expanded=true]::before{transform:rotate(90deg)}
.fiche .ptx{margin:0 0 8px 12px;padding:2px 0 2px 14px;border-left:2px solid var(--line);display:grid;gap:8px}.fiche .files{display:flex;flex-wrap:wrap;gap:6px}.fiche .files code{padding:1px 7px;border-radius:6px;background:var(--panel);border:1px solid var(--line);font-size:12px}.fiche details summary{cursor:pointer;color:var(--mut);font-size:13px;padding:4px 0}.fiche .foot{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;color:var(--mut);font-size:12px}.fiche .foot .grow{flex:1;min-width:160px}
.box{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.box h2{margin:0;font-size:15px;padding:14px 16px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px}
.box h2 .grow{flex:1}
.pad{padding:14px 16px}
.banner{padding:14px 16px;border-radius:var(--r);border:1px solid color-mix(in srgb,var(--bad) 50%,var(--line));background:color-mix(in srgb,var(--bad) 10%,var(--panel));display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.banner .grow{flex:1;min-width:220px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}#pass{min-height:100vh;place-items:center;padding:20px}#pass:not([hidden]){display:grid}body.passing #app{display:none!important}.duo{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}.duo .btn{justify-content:center;min-height:42px}.alts{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px;margin-top:14px}.alts button{padding:6px 0;border:0;background:transparent;color:var(--mut);font:inherit;font-size:13px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}.alts button:hover{color:var(--fg)}.links{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}.links a,.links button{display:block;text-align:left;background:transparent;cursor:pointer;font:inherit;padding:12px 14px;border:1px solid var(--line);border-radius:12px;color:inherit;text-decoration:none}.links a:hover,.links button:hover{border-color:var(--acc)}.links small{display:block;color:var(--mut)}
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
.memtop,.memaddr{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px}.memtop .grow,.memaddr .grow{flex:1;min-width:200px}.memn{font-size:18px;font-weight:700;line-height:1.3}
.memaddr{padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}.memaddr .code{overflow-wrap:anywhere;margin-top:2px}
.memcols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:14px}.mempane{display:grid;gap:12px;align-content:start;padding:14px;border:1px solid var(--line);border-radius:12px;min-width:0}
.memlist .row{padding:10px 0}.memnone{margin:0;padding:10px 12px;border:1px dashed var(--line);border-radius:9px;color:var(--mut);font-size:13px}.mempane summary{cursor:pointer}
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
@media (max-width:820px){.shell{grid-template-columns:minmax(0,1fr);padding:12px}.side{position:static;display:flex;overflow-x:auto;scrollbar-width:none;margin:0 -12px;padding:0 12px 4px}.nv{padding:9px 12px;gap:8px}}
@media (max-width:700px){.stats{grid-template-columns:1fr}header.top{padding:10px 12px}header.top .pill{display:none}}
:root{--glass:rgba(255,255,255,.04);--glassl:rgba(255,255,255,.09)}@media (prefers-color-scheme:light){:root{--glass:rgba(255,255,255,.7);--glassl:rgba(0,0,0,.08)}}.card,.box,.stat,dialog{background:var(--glass)!important;border-color:var(--glassl)!important;border-radius:18px!important;box-shadow:0 20px 60px rgba(0,0,0,.25)}dialog{background:var(--panel)!important}.card{max-width:460px;padding:34px}.brand h1{font-size:22px;letter-spacing:-.3px}.btn{border-radius:11px;transition:.15s}.btn:hover{transform:translateY(-1px)}.btn.pri{background:linear-gradient(135deg,#e0ac4a,#b97f22)!important;border:0!important;color:#1a1205!important}.inp{border-radius:11px;background:var(--glass);border-color:var(--glassl)}header.top{background:rgba(10,12,16,.55)!important;border-bottom-color:var(--glassl)!important}@media (prefers-color-scheme:light){header.top{background:rgba(246,244,239,.7)!important}}.box h2{border-bottom-color:var(--glassl)!important}.stat b{font-size:26px}main{max-width:none!important;width:100%;padding:22px clamp(16px,3vw,48px)!important}.stats{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))!important}#login{background:radial-gradient(700px 380px at 50% 0%,rgba(224,172,74,.22),transparent 70%)}#login .card{max-width:480px;padding:40px 38px;text-align:left}#login .brand{flex-direction:column;align-items:flex-start;gap:14px;margin-bottom:26px}#login .logo,#login .logo img{width:56px;height:56px}#login .brand h1{font-size:28px;letter-spacing:-.6px;background:linear-gradient(90deg,#e0ac4a,#f5cd7c);-webkit-background-clip:text;background-clip:text;color:transparent}#login .brand p{font-size:14px}#login .btn.pri{width:100%;justify-content:center;padding:12px 16px;font-size:15px}#login .inp{padding:12px 14px;font-size:15px}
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
@media (max-width:700px){.stats{grid-template-columns:repeat(3,1fr)!important;gap:8px}.stat{padding:12px 10px!important;min-width:0;overflow-wrap:anywhere}.alts button{min-height:40px}}
</style></head><body>

<section id="login">
  <form class="card" id="loginForm" novalidate autocomplete="off">
    <a class="back app" href="/" style="margin-bottom:18px">← Accueil du serveur</a><div class="brand"><div class="logo" aria-hidden="true"><img src="/favicon.svg" alt=""></div><div><h1 class="app">Mon compte</h1><h1 class="solo">Ma mémoire</h1><p class="app">Synchronisation · Kalyxo Sessions</p><p class="solo">Mémoire pour Claude Code</p></div></div>
    <div class="stack">
      <div class="field"><label for="code"><span class="app">Code de synchro</span><span class="solo">Code personnel</span></label>
        <input class="inp code-in" id="code" type="password" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></div>
      <label class="check" style="display:flex;gap:10px;align-items:flex-start;font-size:13px;flex-wrap:nowrap"><input type="checkbox" id="remember" style="margin-top:3px;flex:none"><span>Rester connecté 30 jours sur cet appareil<br><span class="muted">Pas sur un ordinateur partagé</span></span></label><button class="btn pri" id="go" type="submit" style="justify-content:center">Ouvrir mon espace</button>
      <button class="btn" type="button" id="invOpen" style="justify-content:center">J’ai une invitation : créer mon compte</button>
    </div>
    <div class="err" id="err" role="alert"></div>
    <p class="note">Ton code ne quitte pas ce navigateur : la page en tire la clé d'accès et l'oublie quand tu fermes l'onglet (sauf « Rester connecté » : gardé ici chiffré, illisible sans le serveur).<span class="app"> Tu le trouves dans Kalyxo › Réglages › Synchronisation.</span></p>
  </form>
  <form class="card" id="invForm" novalidate autocomplete="off" hidden>
    <div class="brand"><div class="logo" aria-hidden="true"><img src="/favicon.svg" alt=""></div><div><h1>Créer mon compte</h1><p>Mémoire pour Claude Code · gratuit</p></div></div>
    <div class="stack" id="invAsk"><div class="field"><label for="invCode">Code d’invitation</label><input class="inp code-in" id="invCode" maxlength="40" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX"></div>
      <p class="muted small" style="margin:0">Les résumés de tes sessions sont chiffrés sur ton ordinateur avant de venir ici : la personne qui gère ce serveur ne peut pas les lire. Tu peux tout récupérer ou tout supprimer quand tu veux.</p>
      <div id="invTrust"></div>
      <button class="btn pri" id="invGo" type="submit" style="justify-content:center">Créer mon compte</button><button class="btn ghost" type="button" id="invBack" style="justify-content:center">J’ai déjà un code</button></div>
    <div class="stack" id="invDone" hidden><p style="margin:0"><b>Voici ton code personnel.</b> C’est ta seule clé : le serveur ne le connaît pas et ne peut pas te le rendre. Perdu, ta mémoire est illisible pour toujours. Garde-le dans ton gestionnaire de mots de passe.</p>
      <input class="inp code-in" id="invMine" readonly aria-label="Ton code personnel"><button class="btn" type="button" id="invCopy" style="justify-content:center">Copier mon code</button>
      <label class="check" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="invKept"> Je l’ai gardé en lieu sûr</label><button class="btn pri" type="button" id="invEnter" disabled style="justify-content:center">Ouvrir mon espace</button></div>
    <div class="err" id="invErr" role="alert"></div>
  </form>
</section>

<section id="pass" hidden><div class="card" style="text-align:center"><div class="logo" aria-hidden="true" style="margin:0 auto 14px"><img src="/favicon.svg" alt=""></div><h1 id="passName" style="font-size:22px"></h1><p class="muted" id="passMsg" role="status"></p>
  <div class="duo" id="passActs" hidden><button class="btn" type="button" id="passHome">Mon compte</button><button class="btn pri" type="button" id="passRetry">Réessayer</button></div></div></section>
<section id="app" hidden>
  <header class="top"><a class="back app" href="/" title="Page d’accueil du serveur" style="white-space:nowrap">← Site</a>
    <img src="/favicon.svg" alt="" style="width:30px;height:30px">
    <b id="who">Mon compte</b><span class="grow"></span>
    <span class="pill" id="left" title="Durée pendant laquelle ce navigateur garde l'espace ouvert"></span>
    <button class="btn ghost sm" id="refresh">Actualiser</button>
    <button class="btn sm" id="logout">Fermer</button>
  </header>
  <div class="shell">
  <nav class="side" aria-label="Rubriques"><button type="button" class="nv" data-v="accueil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg><span>Accueil</span><i id="nb-accueil" hidden></i></button><button type="button" class="nv" data-v="machines"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/></svg><span>Mes machines</span><i id="nb-machines" hidden></i></button><button type="button" class="nv" data-v="offre" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg><span>Mon offre</span></button><button type="button" class="nv" data-v="memoire"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11l3 3v13H5zM9 9h6M9 13h6M9 17h4"/></svg><span>Mémoire</span><i id="nb-memoire" hidden></i></button><button type="button" class="nv" id="navSessions" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg><span>Mes sessions</span></button><button type="button" class="nv" id="navFiles" data-v="fichiers" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg><span>Mes fichiers</span></button><button type="button" class="nv" id="navPulls" data-v="approuver" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg><span>À approuver</span><i id="nb-approuver" hidden></i></button><button type="button" class="nv" data-v="stockage"><svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/></svg><span>Stockage</span><i id="nb-stockage" hidden></i></button><button type="button" class="nv" data-v="salons"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg><span>Salons</span><i id="nb-salons" hidden></i></button><button type="button" class="nv" data-v="securite"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.300-7-4.500-7-9V6z"/></svg><span>Sécurité</span><i id="nb-securite" hidden></i></button><button type="button" class="nv" id="navLinks" data-v="raccourcis" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg><span>Raccourcis</span></button></nav>
  <main>
    <div id="banner"></div>
    <div class="view" data-view="accueil">
      <section class="box"><h2><span class="grow" id="todoTitle">À traiter</span></h2><div id="todo"></div></section>
      <div class="stats" id="stats"></div>
      <section class="box"><h2><span class="grow">Dernière activité</span><button class="btn ghost sm" data-go="securite">Tout voir</button></h2><ul class="log" id="logShort"></ul></section>
    </div>
    <div class="view" data-view="machines" hidden>
      <p class="lead">« Ouvrir » affiche le Kalyxo d’une machine dans un nouvel onglet : ses sessions et ses terminaux, chiffrés de bout en bout.</p>
      <p id="places" class="muted small" hidden></p>
      <section class="box"><div id="devs"></div></section>
      <details class="help"><summary>Une machine ne s’ouvre pas ?</summary><p>Elle doit être allumée, avec Kalyxo ouvert et « Autoriser le contrôle à distance » coché (Réglages › Synchronisation › Avancé). « Créer l’accès web » choisit ici son mot de passe : il ne quitte pas ce navigateur, et le serveur ne peut pas le lire.</p></details>
    </div>
    <div class="view" data-view="offre" hidden>
      <section class="box" id="offerBox"><h2><span class="grow">Mon offre</span></h2><div class="pad stack" id="offer"></div></section>
      <section class="box" id="attachBox" hidden><h2><span class="grow">J’ai un nouveau code d’accès</span></h2><form class="pad stack" id="attachForm">
        <p class="muted small" style="margin:0">Tu viens de te réabonner ou de prendre une autre offre ? Colle ici le code reçu par e-mail : il s’ajoute à ce compte, avec tes sessions et tes ordinateurs.</p>
        <div class="find"><input class="inp code" id="attachCode" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" aria-label="Nouveau code d’accès"><button class="btn pri" id="attachGo">Ajouter</button></div></form></section>
    </div>
    <div class="view" data-view="memoire" hidden>
      <p class="lead" id="memNone" hidden>Ce serveur ne propose pas la mémoire commune.</p>
      <section class="box" id="cardsBox" hidden><h2><span class="grow">Mes fiches</span></h2><div class="pad stack">
        <form id="cardsForm" role="search" class="find"><input class="inp" id="cardsQ" type="search" maxlength="300" placeholder="Chercher : une décision, un bug, un projet…" aria-label="Chercher dans mes fiches"><button class="btn pri">Chercher</button></form>
        <div id="cards" aria-live="polite"></div><div><button class="btn sm" id="cardsSave" type="button">Tout récupérer (fichier)</button></div></div></section>
      <section class="box" id="notesBox" hidden><h2><span class="grow"><span class="app">Mémoire de Claude Code, sans l’application</span><span class="solo">Ma mémoire Claude Code</span></span><span class="tag ok">Chiffrée</span></h2><div class="pad stack"><div class="stack" id="notesTop"></div>
        <form id="notesForm" role="search" class="find" hidden><input class="inp" id="notesQ" type="search" maxlength="200" placeholder="Chercher : une décision, un bug, un projet…" aria-label="Chercher dans mes fiches privées"></form>
        <div id="notes" aria-live="polite"></div><div><button class="btn sm" id="notesSave" type="button" hidden>Tout récupérer (fichier)</button></div></div></section>
      <section class="box" id="memoryBox" hidden><h2><span class="grow">Mémoire commune : toutes tes machines et tes autres IA</span></h2><div class="pad stack" id="memory"></div></section>
    </div>
    <div class="view" data-view="fichiers" hidden>
      <p class="lead">Ce que tes sessions du serveur ont préparé pour toi.</p>
      <div id="files"></div>
    </div>
    <div class="view" data-view="approuver" hidden>
      <p class="lead">Ce que les sessions du serveur ont préparé. Rien n’est mis en ligne sans toi.</p>
      <div id="pulls" class="stack" aria-live="polite"></div>
    </div>
    <div class="view" data-view="raccourcis" hidden>
      <p class="lead">Tes autres pages Kalyxo, à portée de clic.</p>
      <section class="box"><div class="pad links" id="links"></div></section>
      <section class="box" id="entryBox" hidden><h2><span class="grow">Entrer dans l’administration</span></h2><div class="pad stack"><p class="muted" style="margin:0">Ton code de synchro suffit. Sur un nouveau navigateur, un code arrive en plus par mail, une seule fois.</p>
        <div><button class="btn sm" data-a="adminmail">Changer d’adresse mail…</button> <button class="btn sm" data-a="adminrescue">Nouveaux codes de secours…</button></div></div></section>
    </div>
    <div class="view" data-view="stockage" hidden>
      <section class="box"><h2><span class="grow">Place utilisée</span></h2><div class="pad" id="usage"></div></section>
      <section class="box" id="storageBox" hidden><h2><span class="grow">Copie dans Google Drive</span></h2><div class="pad stack" id="storage"></div></section>
    </div>
    <div class="view" data-view="salons" hidden>
      <section class="box"><h2><span class="grow">Mes salons</span><button class="btn sm" id="salonsLoad">Afficher</button></h2><div id="salons"><div class="empty" id="salonsNote"></div></div></section>
    </div>
    <div class="view" data-view="securite" hidden>
      <section class="box app"><h2><span class="grow">Machine perdue ou volée ?</span></h2><div class="pad stack">
        <ol class="steps"><li><b>Coupe son accès</b> dans « Mes machines » : elle ne reçoit plus rien, tout de suite. C’est réversible.</li><li><b>Efface-la</b> : elle supprime les données de Kalyxo à sa prochaine connexion.</li><li><b>Change ton code</b> : Kalyxo › Réglages › Synchronisation › Changer de code. Elle connaît l’ancien.</li></ol>
        <div><button class="btn pri" data-go="machines">Aller à mes machines</button></div></div></section>
      <section class="box" id="browsersBox" hidden><h2><span class="grow">Navigateurs restés connectés</span></h2><div id="browsers"></div></section>
      <section class="box"><h2><span class="grow">Activité</span><button class="btn sm" id="export">Exporter (CSV)</button></h2><ul class="log" id="log"></ul></section>
      <section class="box danger"><h2><span class="grow">Zone sensible</span></h2>
        <div class="row app"><div class="grow"><b>Bloquer tout mon espace</b><div class="muted small">Plus aucune machine ne se synchronise, le temps de reprendre la main. Rien n’est effacé.</div></div><div id="spaceActs"></div></div>
        <div class="row"><div class="grow"><b>Supprimer mon espace</b><div class="muted small solo">Ton compte et toute ta mémoire en ligne sont effacés, et ton code ne marche plus. <b>Irréversible.</b></div><div class="muted small app">Tout ce qui est en ligne est effacé et ton code ne marche plus. Tes machines gardent leurs données. <b>Irréversible.</b></div></div><button class="btn bad" data-a="delspace">Supprimer mon espace…</button></div></section>
    </div>
  </main>
  </div>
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
var key = '', data = null, wkey = null, ckey = null, skey = null, webreqs = {}, storageErr = '', memToken = null; // memToken : jeton juste créé, gardé en mémoire tant qu'il est affiché
/* ---- 3.99.2 : « Ouvrir » sans mot de passe. La machine dépose sa clé web chiffrée par une clé tirée du code (sel
   « csm-webcode », info « v1 ») ; la page la déchiffre et la remet à l'onglet de pilotage (même origine) ---- */
async function codeKey(code) {
  var te = new TextEncoder();
  var base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('csm-webcode'), info: te.encode('v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
/* ---- compte rendu d'effacement ---- */
var FAILS = ${JSON.stringify(WIPE_FAILS)};
function wipeState(w) {
  var f = String(w.failed || '').split(' ').filter(Boolean).map(function (c) { return FAILS[c] || 'autre'; });
  var s = w.state === 'started' ? 'Effacement commencé le ' + when(w.done) + ', pas encore de compte rendu (il ira jusqu’au bout, même après « Oublier »)' : w.state === 'uninstalling' ? 'Données effacées, désinstallation lancée (non confirmée) le ' + when(w.reported)
    : w.state === 'done' ? 'Effacement terminé le ' + when(w.reported) : w.state === 'partial' ? 'Effacement incomplet le ' + when(w.reported) : 'Effacement déclaré par la machine le ' + when(w.done);
  // ordre complet donné depuis l'app, et la machine n'a pas dit tout effacer
  if (w.full && w.scope !== 'all') s += '. Elle n’a pas confirmé tout effacer : considère son dossier partagé, ~/.claude et le compte Claude comme toujours là';
  if (w.full) s += '. Déconnecte-la aussi dans les réglages de ton compte Claude : une connexion copiée avant l’effacement resterait valable';
  return s + (f.length ? '. À vérifier : ' + f.join(', ') : '');
}
/* ---- fin compte rendu d'effacement ---- */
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
// Effacement avec le code de secours. Clés tirées du code de synchro, non exportables : lire la fiche chiffrée d'une machine (même
// format que lib/sync.js, seal) et signer un ordre complet (lib/sync.js, wipeSign). Le serveur n'a ni l'une ni l'autre.
async function hkdf(code, salt, info, bytes) {
  var te = new TextEncoder(), base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(salt), info: te.encode(info) }, base, bytes * 8));
}
function hexOf(b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
async function wipeKeys(code) {
  return { card: await crypto.subtle.importKey('raw', (await hkdf(code, 'csm-transcripts', 'aes-256-gcm-v2', 64)).slice(0, 32), 'AES-GCM', false, ['decrypt']),
    sign: await crypto.subtle.importKey('raw', await hkdf(code, 'csm-wipe', 'v1', 32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), sync: hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))) };
}
async function openCard(c) {
  var bin = atob(c.data.e), n = bin.length, b = new Uint8Array(n); for (var i = 0; i < n; i++) b[i] = bin.charCodeAt(i);
  var ct = new Uint8Array(n - 12); ct.set(b.subarray(28)); ct.set(b.subarray(12, 28), n - 28); // iv, étiquette, chiffré → chiffré, étiquette
  var gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: new TextEncoder().encode('s|' + c.uid + '|' + c.updatedAt) }, skey.card, ct);
  return JSON.parse(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
// fiche chiffrée de la machine : son vrai nom, que le serveur ne peut pas changer (celui de la liste se renomme au code de synchro seul)
async function wipeCard(dev, rescue) {
  var c = (await api('/wipe-card', { dev: dev, rescue: rescue })).card, m = c ? await openCard(c) : null;
  if (m && m.dev !== dev) throw new Error('La fiche de cette machine ne correspond pas : rien n’est demandé.');
  return m;
}
async function signWipe(dev, m) {
  if (!m) throw new Error('Fiche de cette machine introuvable : l’effacement complet ne peut pas être signé. « Données de Kalyxo seulement » reste possible, et tu peux couper son accès.');
  if (!/^[0-9a-f]{32}$/.test(m.wipe || '')) throw new Error('Cette machine ne sait pas tout effacer (Kalyxo 3.130 ou plus récent). Choisis « Données de Kalyxo seulement ».');
  var at = Date.now();
  return { at: at, sig: hexOf(await crypto.subtle.sign('HMAC', skey.sign, new TextEncoder().encode('csm-wipe|2|all|' + dev + '|' + at + '|' + m.wipe))) };
}
function askRescue(name, inUse) {
  return new Promise(function (resolve) {
    var dl = $('#dlg'), f = $('#dlgForm'), must = inUse ? 'EFFACER ' + name.trim().toUpperCase() : 'EFFACER';
    f.innerHTML = '<h2>Effacer « ' + esc(name) + ' » ?</h2>' + (inUse ? '<p><b>Cette machine est allumée en ce moment : vérifie que ce n’est pas celle que tu utilises.</b></p>' : '')
      + '<p class="muted">À sa prochaine connexion à internet, elle s’efface. Ses sessions en cours s’arrêtent. <b>Irréversible.</b> Tes dossiers de code et tes autres machines ne sont pas touchés.</p>'
      + '<div class="field"><label><input type="radio" name="scope" value="all" checked> <b>Tout</b> : données de Kalyxo, dossier Kalyxo Drive, <span class="code">~/.claude</span>, compte Claude, Claude Code et l’application</label></div>'
      + '<div class="field"><label><input type="radio" name="scope" value="csm"> <b>Données de Kalyxo seulement</b></label></div>'
      + '<div class="field"><label for="rsc">Code de secours</label><input class="inp" id="rsc" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></div>'
      + '<div class="field"><label for="dlgIn">Tape ' + esc(must) + ' pour confirmer</label><input class="inp" id="dlgIn" autocomplete="off"></div>'
      + '<div class="row"><button class="btn ghost" value="no">Annuler</button><button class="btn badfill" id="dlgOk" value="ok" disabled>Effacer la machine</button></div>';
    var code = f.querySelector('#rsc'), word = f.querySelector('#dlgIn'), ok = f.querySelector('#dlgOk');
    var check = function () { ok.disabled = !/^[0-9A-Z]{20}$/.test(normalize(code.value)) || word.value.trim().toUpperCase() !== must; };
    code.addEventListener('input', check); word.addEventListener('input', check);
    dl.onclose = function () { var v = dl.returnValue === 'ok' && !ok.disabled ? { code: normalize(code.value), all: f.querySelector('[name=scope]:checked').value === 'all' } : null; code.value = ''; resolve(v); };
    dl.returnValue = ''; dl.showModal(); code.focus();
  });
}
function rescueKey(code) { return hkdf(code, 'csm-secours', 'v1', 32).then(hexOf); }
function askCode(title, text) {
  return new Promise(function (resolve) {
    var dl = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = '<h2>' + esc(title) + '</h2><p class="muted">' + esc(text) + '</p><div class="field"><label for="rsc">Code de secours</label><input class="inp" id="rsc" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></div>'
      + '<div class="row"><button class="btn ghost" value="no">Retour</button><button class="btn pri" value="ok">Continuer</button></div>';
    var i = f.querySelector('#rsc'); dl.onclose = function () { var v = dl.returnValue === 'ok' && i.value.trim() ? normalize(i.value) : null; i.value = ''; resolve(v); };
    dl.returnValue = ''; dl.showModal(); i.focus();
  });
}
// geste permis à une machine autorisée ; sans elle, avec le code de secours. now : le demander d'emblée. → fait ?
async function orRescue(path, body, title, text, now) {
  if (!now) { try { await api(path, body); return true; } catch (er) { if (!(er.body && er.body.rescue) && !(er.status === 429 && (data.rescue || data.rescueOld))) throw er; } }
  var c = await askCode(title, text); if (!c) return false;
  await api(path, Object.assign({}, body, { rescue: await rescueKey(c) })); return true;
}
async function wipeWithRescue(dev, name, inUse) {
  var r = await askRescue(name, inUse); if (!r) return;
  if (hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(r.code))) === skey.sync) throw new Error('C’est ton code de synchro. Le code de secours est l’autre code, créé dans Réglages › Sécurité.');
  var rescue = await rescueKey(r.code), m = await wipeCard(dev, rescue), order = r.all ? await signWipe(dev, m) : undefined, real = m && m.name ? String(m.name) : '';
  var other = real && real.trim().toLowerCase() !== name.trim().toLowerCase();
  if (!(await ask({ title: 'C’est bien cette machine ?', text: (real ? 'Nom donné par la machine elle-même : <b>' + esc(real) + '</b>' : '<b>Nom non vérifié</b> : ' + esc(name)) + '<br>Identifiant : <span class="code">' + esc(dev) + '</span>' + (m && m.seen ? '<br>Vue ' + ago(m.seen) : '')
    + (other ? '<br><br><b>Attention : la liste l’appelle « ' + esc(name) + ' ». Elle a été renommée, ou quelqu’un a échangé les noms.</b>' : ''), ok: 'Oui, l’effacer', danger: true }))) return;
  await api('/wipe', { dev: dev, rescue: rescue, order: order }); toast((r.all ? 'Effacement complet' : 'Effacement') + ' demandé pour ' + name);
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
  toast('Demande envoyée à « ' + name + ' » : elle l’installe dès que Kalyxo y est ouvert.');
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

var goText = 'Ouvrir mon espace';
$('#loginForm').addEventListener('submit', async function (e) {
  e.preventDefault();
  var err = $('#err'), go = $('#go'), code = normalize($('#code').value);
  if (code.length < 16) { err.textContent = 'Saisis ton code de synchro (20 caractères).'; err.classList.add('on'); $('#code').focus(); return; }
  go.disabled = true; go.textContent = 'Ouverture…'; err.classList.remove('on');
  try {
    key = await accessKey(code);
    wkey = await reqKey(code);
    ckey = await codeKey(code);
    skey = await wipeKeys(code);
    notes = { raw: await hkdf(code, 'kalyxo-memoire', 'fiches-v1', 32), items: {}, since: 0, busy: false, ready: false }; notes.key = await crypto.subtle.importKey('raw', notes.raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    data = await api('');
    await loadReqs();
    until = 0;
    try { if ($('#remember').checked) { until = kept && kept.c === code ? kept.exp : await remember(code); if (!until) throw 0; } } catch (e) { until = 0; toast('Ce navigateur n’a pas pu te garder connecté : il bloque peut-être les données des sites.', 'bad'); }
    kept = null;
    tick();
    $('#code').value = ''; $('#login').hidden = true; $('#app').hidden = false; render();
    // ouverte depuis Kalyxo pour la copie Drive : la carte est montrée, l'accord reste un clic de l'utilisateur
    if (toDrive && data.mirror) { toDrive = false; $('#storageBox').scrollIntoView({ block: 'center' }); var gb = $('#storage [data-a=gdconnect]'); if (gb) gb.focus(); }
  } catch (x) {
    key = '';
    err.textContent = x.status === 401 ? 'Code inconnu de ce serveur. Vérifie-le dans Kalyxo › Réglages › Synchronisation.' : x.status === 410 ? 'Cet espace est en cours d’effacement.' : 'Ouverture impossible : ' + x.message;
    err.classList.add('on');
  } finally { go.disabled = false; go.textContent = goText; }
});
async function load() { try { data = await api(''); await loadReqs(); render(); } catch (x) { toast(x.message, 'bad'); } }
$('#refresh').onclick = load;
// clés et données oubliées, retour à l'écran du code (déconnexion, départ vers Google)
function resetSession() { $('#pass').hidden = true; key = ''; filesReset(); data = null; wkey = null; ckey = null; skey = null; webreqs = {}; storageErr = ''; memToken = null; notes = null; $('#notes').innerHTML = ''; $('#notesTop').innerHTML = ''; $('#memory').innerHTML = ''; $('#cards').innerHTML = ''; cards = { q: null, busy: false }; until = 0; $('#app').hidden = true; $('#login').hidden = false; }
// durée pendant laquelle ce navigateur garde l'espace ouvert (« Se souvenir de moi » : 30 jours)
var until = 0;
function leftText(ms) {
  var s = Math.max(0, Math.round(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? d + ' j ' + h + ' h' : h ? h + ' h ' + String(m).padStart(2, '0') : m + ':' + String(s % 60).padStart(2, '0');
}
function tick() {
  if (!key) return;
  if (until && until <= Date.now()) { forgetBrowser(); resetSession(); return; }
  $('#logout').textContent = until ? 'Se déconnecter' : 'Fermer';
  $('#left').textContent = until ? 'Mémorisé · ' + leftText(until - Date.now()) : 'Jusqu’à la fermeture';
}
setInterval(tick, 1000);
// mémorisé ici : se déconnecter l'oublie, donc le bouton le dit et le demande. Sinon : fermé, sans toucher à un autre compte mémorisé
$('#logout').onclick = async function () {
  if (until) { if (!(await ask({ title: 'Te déconnecter de ce navigateur ?', text: 'Il ne te gardera plus connecté : il faudra retaper ton code la prochaine fois. Pour rester connecté, ferme simplement l’onglet.', ok: 'Me déconnecter' }))) return; forgetBrowser(); }
  resetSession(); $('#code').focus();
};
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
/* ---- Mes fichiers ---- */
// Ce que les sessions du serveur ont déposé (session-server/, lib/serverdrive.js) ; seulement pour un compte qui a droit au Kalyxo
// hébergé, si la porte répond. La page des fichiers s'affiche dans un cadre isolé : elle ne lit rien d'ici et n'annonce que sa hauteur.
// Accès pas encore ouvert dans ce navigateur : demandé à la porte avec la clé de la page. Cadre impossible : bouton vers la page seule.
var files = { app: '', frame: null, ready: false };
// venu d'une autre page sans accès (?vers=…) : une étape à son nom, jamais l'espace du compte. Reste sur cette adresse : le code de
// synchro ne se tape qu'ici
var INADMIN = { admin: '', invitations: '&vers=invitations', cockpit: '&vers=cockpit', dns: '&vers=dns' }; // pages gardées par l'administration → suite de l'adresse du billet
var PASS = { admin: 'Administration', cockpit: 'Cockpit', dns: 'DNS', '/': 'Mes sessions' }, passTo = '';
function passStart(to) {
  passTo = to; var name = PASS[to] || 'Mes fichiers';
  document.body.classList.add('passing'); document.title = name + ' · Kalyxo'; $('#passName').textContent = name; $('#go').textContent = goText = 'Ouvrir ' + name;
  document.querySelector('#login h1').textContent = name; document.querySelector('#login .brand p').textContent = 'Ton code de synchro suffit';
}
function passShow(msg, acts) { $('#pass').hidden = false; $('#passMsg').textContent = msg; $('#passActs').hidden = !acts; }
function passEnd(msg) { if (passTo) passShow(msg || 'Pas ouvert.', true); }
async function passGo() {
  passShow('Ouverture…');
  if (!Object.hasOwn(INADMIN, passTo)) return sessionsOpen(passTo);
  if (!data.owner || !data.entry) return passEnd('Réservé au propriétaire du serveur.');
  try { var r = await adminKnown(); if (r && r.url) location.assign(r.url + INADMIN[passTo]); else passEnd(); } catch (x) { passEnd(x.message); }
}
$('#passRetry').onclick = function () { passGo(); };
$('#passHome').onclick = function () { passTo = toApp = ''; document.body.classList.remove('passing'); $('#pass').hidden = true; document.title = 'Mon compte · Kalyxo Sessions'; history.replaceState(null, '', location.pathname); };
function filesLink(d) {
  var a = $('#navFiles'), s = $('#navSessions');
  if (!(d.memory && d.memory.docs)) { a.hidden = s.hidden = true; if (toApp) { toApp = ''; passEnd('Ce compte n’a pas de sessions en ligne.'); } if (view === 'fichiers') show('accueil'); return; }
  if (files.app) { a.hidden = s.hidden = false; if (view === 'fichiers') filesOpen(); return; }
  fetch('/serveur/info').then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
    if (!/^https:\/\/[\w.-]+$/.test(j.app || '')) throw new Error('pas de Kalyxo hébergé');
    files.app = j.app; a.hidden = s.hidden = false; if (toApp) { toApp = ''; passGo(); } else if (view === 'fichiers') filesOpen();
  }).catch(function () { if (toApp) { toApp = ''; passEnd('Le serveur des sessions ne répond pas.'); } if (view === 'fichiers') show('accueil'); });
}
function filesReset() { files.frame = null; files.ready = false; $('#files').replaceChildren(); }
function filesAlone() {
  filesReset();
  $('#files').innerHTML = '<div class="empty"><p>Tes fichiers ne peuvent pas s’afficher ici pour l’instant.</p><a class="btn pri" style="text-decoration:none" target="_blank" rel="noopener" href="' + esc(files.app) + '/fichiers">Ouvrir Mes fichiers</a></div>';
}
function filesFrame(src, next) {
  var f = document.createElement('iframe'), done = false;
  var check = function () { if (done || files.ready || files.frame !== f) return; done = true; next(); };
  f.title = 'Mes fichiers'; f.allow = 'clipboard-write'; f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-downloads');
  f.style.cssText = 'display:block;width:100%;height:60px;border:0';
  f.onload = function () { setTimeout(check, 2000); };
  setTimeout(check, 15000);
  files.ready = false; files.frame = f; f.src = src; $('#files').replaceChildren(f);
}
// entrée demandée à la porte avec la clé de la page : adresse à usage unique, ou '' (refus, porte injoignable)
async function serverEnter(next, remember) {
  try {
    var r = await fetch('/serveur/entrer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: key, remember: remember, next: next }) });
    var url = String((await r.json()).url || '');
    return r.ok && url.indexOf(files.app + '/__porte?') === 0 ? url : '';
  } catch (e) { return ''; }
}
async function filesEnter() {
  var url = await serverEnter('/fichiers', false);
  if (!key) return;
  if (url) filesFrame(url, filesAlone); else filesAlone();
}
// « Mes sessions » : même onglet. Venu de l'adresse des sessions sans accès (?vers=…) : ouvertes dès que l'espace l'est
var toApp = new URLSearchParams(location.search).get('vers') || '';
async function sessionsOpen(next) {
  toApp = '';
  var url = await serverEnter(next, until > Date.now());
  if (!key) return;
  if (!url && passTo) return passEnd('Tes sessions ne s’ouvrent pas pour l’instant.');
  if (url) location.assign(url); else toast('Tes sessions ne s’ouvrent pas pour l’instant. Réessaie dans un instant.', 'bad');
}
$('#navSessions').onclick = function () { sessionsOpen('/'); };
function filesOpen() { if (key && files.app && !files.frame) filesFrame(files.app + '/fichiers', filesEnter); }
window.addEventListener('message', function (e) {
  if (!files.frame || e.origin !== files.app || e.source !== files.frame.contentWindow || !e.data || e.data.t !== 'kalyxo-fichiers') return;
  files.ready = true; files.frame.style.height = Math.min(Math.max(Number(e.data.h) || 0, 200), 200000) + 'px';
});
document.addEventListener('securitypolicyviolation', function (e) { if (files.frame && e.effectiveDirective === 'frame-src') filesAlone(); });
/* ---- fin Mes fichiers ---- */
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
var PLUGIN = '/plugin install memoire --marketplace vantaflow/kalyxo-sessions';
var PROMPT = 'Qu’est-ce que ma mémoire sait déjà de ce projet, et où on en était ?';
var TRUST = '<details class="small trust"><summary>Que voit la personne qui m’a envoyé l’invitation ?</summary><div class="stack" style="gap:8px;margin-top:8px"><div><b>Elle n’a pas accès à :</b><ul style="margin:4px 0 0;padding-left:18px"><li>ton compte Claude, ni son mot de passe</li><li>tes conversations et tes fichiers : ils ne sont jamais envoyés ici</li><li>ton ordinateur : rien ne permet de le piloter</li><li>tes résumés : ils arrivent chiffrés, et ce serveur n’a pas la clé</li></ul></div><div><b>Elle voit :</b> le nom écrit sur ton invitation, le nom donné à tes ordinateurs sur cette page, le nombre, la taille et les dates de tes résumés, et les dates et adresses Internet de tes connexions. Elle peut bloquer ou supprimer ton compte.</div><div class="muted">« Connecter Claude Code » donne à ton Claude un accès à <b>ta</b> mémoire, jamais l’inverse. Tu peux le couper ici à tout moment. Le code du plugin est public : <a href="https://github.com/vantaflow/kalyxo-sessions/tree/main/plugin/memoire" target="_blank" rel="noopener" style="color:inherit">le lire</a>.</div></div></details>';
var HOW = '<details class="small how"><summary>Comment ça marche au quotidien ?</summary><div class="stack" style="gap:10px;margin-top:8px"><ol style="margin:0;padding-left:20px;display:grid;gap:6px"><li>Tu travailles comme d’habitude dans Claude Code. Rien à lancer.</li><li>À la fin de la session, ton Claude écrit un court résumé : ce qui a été fait, décidé, et ce qui reste. Pendant une longue session, un résumé toutes les 15 minutes au plus. Cela compte un peu dans ton abonnement Claude.</li><li>Le résumé est chiffré sur ton ordinateur, puis rangé ici.</li><li>À la session suivante dans le même projet, Claude reçoit les derniers résumés et sait où tu en étais. Pareil sur tes autres ordinateurs connectés à ce compte.</li></ol>'
  + '<div><b>À taper dans Claude Code, si tu veux :</b><ul style="margin:4px 0 0;padding-left:18px;display:grid;gap:4px"><li><span class="code">/memoire:memoire</span> : voir si la mémoire marche</li><li><span class="code">/memoire:memoire facture de mars</span> : chercher dans tes anciennes sessions</li><li><span class="code">/memoire:memoire exclure</span> : ne plus rien garder du projet ouvert (« inclure » pour le remettre)</li></ul></div>'
  + '<div><b>Rien n’apparaît ici ?</b> Termine une session d’au moins deux échanges, attends une ou deux minutes, puis actualise cette page. Toujours rien : tape <span class="code">/memoire:memoire</span>, Claude te dira ce qui bloque.</div></div></details>';
function memoryNewToken(t) {
  if (t.write) return '<div class="stack" role="status" style="gap:10px"><div><b>Accès « ' + esc(t.label) + ' » créé.</b> Il ouvre <b>ta</b> mémoire : à coller sur ton ordinateur, jamais à donner. Il ne sera plus montré.</div>'
    + '<ol style="margin:0;padding-left:20px;display:grid;gap:10px"><li>Dans Claude Code, colle cette ligne, puis confirme :<div class="find" style="margin-top:6px"><input class="inp code" readonly aria-label="Commande d’installation" value="' + PLUGIN + '"><button class="btn sm" data-a="memaddr" data-url="' + PLUGIN + '">Copier</button></div></li>'
    + '<li>Claude Code demande « Accès à ta mémoire » : colle ceci. S’il ne demande rien, tape <span class="code">/plugin configure memoire@kalyxo</span>.<div class="find" style="margin-top:6px"><input class="inp code" id="memValue" readonly aria-label="Accès à ta mémoire" value="' + esc(t.token) + '"><button class="btn pri sm" data-a="memcopy">Copier</button></div></li>'
    + '<li>Ferme et rouvre Claude Code. C’est tout.</li></ol><div><button class="btn sm" data-a="memdone">C’est fait, masquer</button></div></div>';
  return '<div class="stack" role="status" style="gap:8px"><div><b>Jeton « ' + esc(t.label) + ' » créé.</b> Copie-le maintenant : sa valeur ne sera plus montrée.</div>'
    + '<input class="inp code" id="memValue" readonly aria-label="Valeur du jeton" value="' + esc(t.token) + '">'
    + '<div><button class="btn pri sm" data-a="memcopy">Copier</button> <button class="btn sm" data-a="memdone">C’est noté, masquer</button></div></div>';
}
// documents du Savoir mis sur le serveur depuis l'app (dossiers cochés)
function memoryDocs(d) {
  if (!d) return '';
  var n = typeof d.items === 'number' ? d.items : null, text = n === null ? 'Nombre de documents inconnu : le service ne répond pas.' : n ? n + (n > 1 ? ' documents' : ' document') + ' de ton Savoir · ' + size(d.bytes) : 'Aucun document de ton Savoir sur le serveur.';
  return '<div class="memtop"><div class="grow"><div class="memn">' + text + '</div><div class="muted small">Dossiers cochés « Aussi sur mon serveur » dans l’app</div></div>' + (n ? '<button class="btn bad sm" data-a="docsclear">Effacer les documents…</button>' : '') + '</div>';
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
  var known = typeof m.items === 'number' && typeof m.bytes === 'number', since = day(m.since), tokens = m.tokens || [], apps = m.apps || [], full = tokens.length >= (Number(m.max) || 10), others = tokens.filter(function (k) { return !k.write; });
  var count = m.busy ? 'Nombre de fiches pas relu : trop d’affichages, réessaie dans une minute.' : !known ? 'Nombre de fiches inconnu : le service mémoire ne répond pas.' : m.items ? m.items + (m.items > 1 ? ' fiches' : ' fiche') + ' · ' + size(m.bytes) + ' sur le serveur' : 'Aucune fiche sur le serveur pour l’instant.';
  return '<div class="memtop"><div class="grow"><div class="memn">' + count + '</div><div class="muted small">' + (since ? 'Activée le ' + esc(since) + ' · ' : '') + 'mise à jour par tes machines</div></div>'
    + '<span class="tag warn">Lisible par ' + esc(o.host) + '</span><button class="btn bad sm" data-a="memoff">Désactiver…</button></div>'
    + memoryDocs(m.docs)
    + '<div class="memaddr"><div class="grow"><b>Adresse à donner à tes autres IA</b><div class="code">' + esc(m.mcpUrl) + '</div></div><button class="btn sm" data-a="memaddr" data-url="' + esc(m.mcpUrl) + '">Copier</button></div>'
    + '<div class="memcols">'
    + '<div class="mempane"><div><b>ChatGPT et Claude.ai</b><p class="muted small" style="margin:4px 0 0">Applications connectées par leur bouton d’ajout de connecteur.</p></div>'
    + (apps.length ? '<div class="memlist">' + apps.map(memoryAppRow).join('') + '</div>' : '<p class="memnone">Aucune application connectée.</p>')
    + '<details class="small"><summary>Comment les brancher</summary><p class="muted" style="margin:6px 0">Ajoute un connecteur personnalisé (serveur MCP), selon ton offre, avec l’adresse ci-dessus, sans barre à la fin.</p>'
    + '<p class="muted" style="margin:6px 0">Claude.ai : Paramètres › Connecteurs › Ajouter un connecteur personnalisé. ChatGPT : Plugins › « + » › Add custom MCP server. Une page de ce serveur s’ouvre : vérifie le nom et le site affichés, saisis ton code de synchro, puis « Autoriser ».</p></details></div>'
    + '<div class="mempane"><div><b>Vibe, un script, une autre IA</b><p class="muted small" style="margin:4px 0 0">Un jeton par IA, en lecture seule : chercher et lire, rien d’autre.</p></div>'
    + (o.token && !o.token.write ? memoryNewToken(o.token) : '')
    + (others.length ? '<div class="memlist">' + others.map(memoryTokenRow).join('') + '</div>' : '<p class="memnone">Aucun jeton.</p>')
    + '<div><button class="btn sm" data-a="memtok"' + (full ? ' disabled' : '') + '>Créer un jeton…</button>' + (full ? ' <span class="muted small">' + (Number(m.max) || 10) + ' jetons au plus : révoques-en un d’abord.</span>' : '') + '</div>'
    + '<details class="small"><summary>Comment s’en servir</summary><p class="muted" style="margin:6px 0">Serveur MCP (Streamable HTTP), avec l’en-tête <span class="code">Authorization: Bearer &lt;jeton&gt;</span> ; jamais le jeton dans l’adresse.</p>'
    + '<p class="muted" style="margin:6px 0">Vibe : dans <span class="code">~/.vibe/config.toml</span>, avec le jeton dans la variable d’environnement <span class="code">CSM_MEMOIRE_TOKEN</span> :</p>'
    + '<pre class="code" style="margin:0;overflow:auto">[[mcp_servers]]\nname = "csm-memoire"\ntransport = "streamable-http"\nurl = "' + esc(m.mcpUrl) + '"\napi_key_env = "CSM_MEMOIRE_TOKEN"</pre></details></div>'
    + '</div>'
    + '<p class="muted small" style="margin:0">L’administrateur de ' + host + ' peut lire la mémoire de ce compte, et <b>ce qu’une autre IA y trouve part chez son fournisseur</b>. Une machine n’envoie ses fiches qu’avec ton accord : Réglages › Mémoire, case « Mémoire commune ».</p>';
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

// raccourcis vers les autres pages du même domaine (page servie sur compte.<domaine> seulement) ; ceux du serveur : au propriétaire
function linksHtml(host, owner, entry, dns) {
  if (!/^compte\.[a-z0-9.-]+$/.test(host)) return '';
  var base = host.slice(7), one = function (u, t, d) { return '<a href="https://' + u + '" target="_blank" rel="noopener"><b>' + t + '</b><small>' + d + '</small></a>'; };
  return (owner ? (entry ? '<button type="button" data-a="adminopen"><b>Administration</b><small>Comptes, invitations et ventes</small></button>' : one('admin.' + base + '/', 'Administration', 'Comptes, invitations et ventes')) + (entry ? '<button type="button" data-a="adminopen" data-to="cockpit"><b>Cockpit</b><small>État et réglages du serveur</small></button>' : one('admin.' + base + '/cockpit/', 'Cockpit', 'État et réglages du serveur'))
    + (entry ? '<button type="button" data-a="adminopen" data-to="invitations"><b>Inviter un ami</b><small>Son propre compte, séparé du tien</small></button>' : '')
    + (entry && dns ? '<button type="button" data-a="adminopen" data-to="dns"><b>DNS</b><small>Publicités bloquées, statistiques et réglages</small></button>' : '') : '')
    + one(base + '/sessions/aide/', 'Aide', 'Une page courte par besoin') + one(base + '/sessions/', 'Site', 'Présentation et téléchargement')
    + one(base + '/sessions/roadmap', 'Feuille de route', 'Ce qui arrive bientôt') + one('status.' + base + '/', 'État du service', 'La synchro fonctionne-t-elle ?');
}
var ACTOR = { admin: 'Administrateur', compte: 'Page Mon compte', machine: 'Une machine', serveur: 'Serveur' };
function render() {
  if (document.body.classList.contains('seul') !== isSolo(data)) { solo(isSolo(data)); show(view, true); }
  var d = data, blocks = {}, wipes = {};
  d.deviceBlocks.forEach(function (b) { blocks[b.dev] = b; });
  d.wipes.forEach(function (w) { if (!wipes[w.dev]) wipes[w.dev] = w; });
  if (Object.hasOwn(INADMIN, toApp)) { toApp = ''; setTimeout(passGo, 0); }
  $('#links').innerHTML = linksHtml(location.hostname, d.owner === true, d.entry === true, d.dns === true); $('#entryBox').hidden = !(d.owner && d.entry); $('#navPulls').hidden = !d.approve; if (d.approve) pullsLoad(true); else if (view === 'approuver') show('accueil');
  $('#navLinks').hidden = !$('#links').innerHTML; if (view === 'raccourcis' && $('#navLinks').hidden) show('accueil');
  $('#who').textContent = d.user ? 'Espace de ' + d.user : 'Mon espace';
  var off = d.blocked && d.blocked.by === 'admin' && document.body.classList.contains('seul');
  $('#banner').innerHTML = off ? '<div class="banner"><div class="grow"><b>Accès à ta mémoire coupé</b> par la personne qui gère ce serveur, le ' + esc(when(d.blocked.at)) + '. Ni cette page ni Claude Code ne peuvent plus la lire ou y enregistrer. Tes résumés ne sont pas effacés : pour les retrouver, contacte la personne qui t’a envoyé l’invitation. Tu peux aussi tout supprimer, dans Sécurité.</div></div>' : d.blocked ? '<div class="banner"><div class="grow"><b>Espace bloqué</b> ' + (d.blocked.by === 'admin' ? 'par l’administrateur du serveur' : 'depuis cette page') + ' le ' + esc(when(d.blocked.at)) + '. Aucune de tes machines ne se synchronise.' + (d.blocked.by === 'admin' ? ' Contacte l’administrateur pour le lever.' : '') + '</div>'
    + (d.blocked.by === 'admin' ? '' : '<button class="btn pri sm" data-a="unblock">Débloquer</button>') + '</div>' : '';
  if (d.access) $('#banner').innerHTML += '<div class="banner"><div class="grow"><b>' + (d.access.readonly ? 'Accès terminé' : 'Accès à durée') + '</b> ' + (Date.now() > d.access.closes ? 'depuis le ' + esc(when(d.access.until)) + ' : synchro fermée' : d.access.readonly ? 'lecture seule jusqu’au ' + esc(when(d.access.closes)) : 'jusqu’au ' + esc(when(d.access.until))) + '. ' + (d.plan && d.plan.attach ? 'Pour continuer, ouvre « Mon offre ».' : 'Pour prolonger, demande au propriétaire du serveur.') + ' Rien n’est effacé.</div>' + (d.plan && d.plan.attach ? '<button type="button" class="btn pri sm" data-go="offre">Mon offre</button>' : '') + '</div>';
  var pct = d.max ? Math.min(100, Math.round((d.bytes + (d.rows || 0) + (d.files || 0)) / d.max * 100)) : 0, on = d.devices.filter(function (x) { return x.seen && Date.now() - x.seen < ONLINE; }).length;
  var used = size(d.bytes + (d.rows || 0) + (d.files || 0));
  $('#stats').innerHTML = '<button type="button" class="stat" data-go="machines"><b>' + d.devices.length + '</b><span>Machines · ' + on + ' en ligne</span></button>'
    + '<button type="button" class="stat" data-go="stockage"><b>' + used + '</b><span>Stockage' + (d.max ? ' · ' + pct + ' %' : '') + '</span></button>'
    + '<button type="button" class="stat" data-go="memoire"><b>' + (d.memory && d.memory.on ? (typeof d.memory.items === 'number' ? d.memory.items : '—') : 'Non') + '</b><span>' + (d.memory && d.memory.on ? 'Fiches de mémoire' : 'Mémoire commune') + '</span></button>';
  $('#usage').innerHTML = '<div class="memn">' + used + (d.max ? ' <span class="muted small">sur ' + size(d.max) + ' (' + pct + ' %)</span>' : '') + '</div><div class="gauge"><i style="width:' + pct + '%"></i></div>'
    + '<div class="parts" style="font-size:13px;gap:8px;margin-top:16px">' + Object.keys(d.parts || {}).sort(function (a, b) { return d.parts[b].bytes - d.parts[a].bytes; }).map(function (k) { return '<div><span>' + esc(PARTS[k] || k) + ' (' + d.parts[k].n + ')</span><span>' + size(d.parts[k].bytes) + '</span></div>'; }).join('')
    + (d.rows || d.files ? '<div><span>Listes et fichiers en transit</span><span>' + size((d.rows || 0) + (d.files || 0)) + '</span></div>' : '') + '<div><span>Éléments synchronisés</span><span>' + d.sessions + '</span></div></div>';
  $('#storageBox').hidden = !d.mirror;
  $('#storage').innerHTML = d.mirror ? mirrorHtml(d.mirror, storageErr) : '';
  var open = Array.prototype.map.call(document.querySelectorAll('#memory details'), function (x) { return x.open; }); // aides gardées ouvertes à l'actualisation
  $('#memoryBox').hidden = !d.memory || (!d.devices.length && d.memory.on !== true); $('#notesBox').hidden = !(d.memory && d.memory.tokens) || !!off; if (off && notes) { notes.items = {}; notes.since = 0; $('#notes').innerHTML = ''; } notesTop(); $('#memNone').hidden = !!d.memory; $('#cardsBox').hidden = !(d.memory && d.memory.on === true && !d.memory.suspended);
  $('#memory').innerHTML = d.memory ? memoryHtml(d.memory, { host: location.host, token: memToken }) : '';
  document.querySelectorAll('#memory details').forEach(function (x, n) { x.open = !!open[n]; });
  var REQ = { pending: 'Accès web demandé : la machine l’installe dès que Kalyxo y est ouvert', refused: 'Accès web refusé par la machine', done: 'Accès web créé' };
  $('#devs').innerHTML = d.devices.length ? d.devices.map(function (x) {
    var online = x.seen && Date.now() - x.seen < ONLINE, b = blocks[x.dev], w = wipes[x.dev], at = ' data-dev="' + esc(x.dev) + '"';
    var l = d.web.find(function (y) { return y.dev === x.dev; }), q = webreqs[x.dev], wait = q && q.state === 'pending';
    var tags = (b ? '<span class="tag bad">Accès coupé' + (b.origin === 'admin' ? ' (administrateur)' : '') + '</span>' : '') + (w && !w.done ? '<span class="tag warn">Effacement en attente</span>' : '') + (x.ver && d.latest && older(x.ver, d.latest) ? '<span class="tag warn">À mettre à jour</span>' : '');
    var info = (online ? 'En ligne' : 'Vue ' + ago(x.seen)) + (x.ver ? ' · Kalyxo ' + esc(x.ver) : '') + (x.label && x.name && x.label !== x.name ? ' · nom d’origine : ' + esc(x.name) : '')
      + (l && l.failsRecent ? ' · <b>' + l.failsRecent + ' mauvais mot(s) de passe dans l’heure</b>' : '');
    var st = q && q.state !== 'done' ? '<div class="muted small">' + esc(REQ[q.state] || q.state) + (q.error ? ' : ' + esc(q.error) : '') + ' · ' + ago(q.at) + '</div>' : '';
    var main = b ? (b.origin === 'admin' ? '' : '<button class="btn pri sm" data-a="restore"' + at + '>Rétablir l’accès</button>')
      : l ? '<button class="btn pri sm" data-a="webopen" data-w="' + esc(l.w) + '"' + at + ' title="Piloter cette machine depuis ce navigateur, sans mot de passe (tu es déjà connecté avec ton code)">Ouvrir</button>'
      : '<button class="btn sm" data-a="webnew"' + at + (wait ? ' disabled' : '') + '>Créer l’accès web…</button>';
    var menu = '<button data-a="rename"' + at + '>Renommer…</button>'
      + (l ? '<button data-a="webnew"' + at + (wait ? ' disabled' : '') + '>Changer le mot de passe web…</button><button data-a="revoke" data-w="' + esc(l.w) + '">Retirer l’accès web…</button>' : '')
      + (online ? '' : '<button data-a="forget"' + at + '>Retirer de la liste…</button>') + '<hr>'
      + (b ? '' : '<button class="bad" data-a="cut"' + at + '>Couper l’accès…</button>')
      + (w && !w.done ? '<button data-a="cancel"' + at + '>Annuler l’effacement</button>' : d.wipeHere === false && !d.rescue && !d.rescueOld ? '' : '<button class="bad" data-a="wipe"' + at + '>Effacer cette machine…</button>');
    return '<div class="dev"><span class="dot' + (online ? ' on' : '') + '" title="' + (online ? 'En ligne' : 'Hors ligne') + '"></span><div class="grow"><b>' + esc(label(x)) + '</b> ' + tags + '<div class="muted small" title="Identifiant : ' + esc(x.dev) + '">' + info + '</div>' + st + '</div>'
      + main + '<details class="more"><summary class="btn sm" aria-label="Gérer ' + esc(label(x)) + '">Gérer</summary><div class="menu">' + menu + '</div></details></div>';
  }).join('') : '<div class="empty">Aucune machine vue récemment.</div>';
  var pl = d.plan || {}; $('#places').hidden = !pl.max;
  $('#places').textContent = pl.max ? pl.used + ' ordinateur(s) sur ' + pl.max + ' dans ton offre.' + (pl.used >= pl.max ? ' Pour en ajouter un autre, retire celui qui ne sert plus (Gérer › Retirer de la liste)' + (pl.contact ? ', ou écris à ' + pl.contact : '') + '.' : '') : '';
  filesLink(d);
  $('.nv[data-v=offre]').hidden = !!pl.replaced || !(pl.max || pl.sub || pl.attach); $('#offer').innerHTML = offerHtml(pl); $('#attachBox').hidden = !pl.attach;
  // machines qui attendent un accord, machines effacées gardées à l'écart, navigateurs restés connectés
  var here = d.devices.map(function (x) { return x.dev; });
  $('#devs').innerHTML += (d.pending || []).map(function (x) {
    return '<div class="dev"><span class="dot"></span><div class="grow"><b>' + esc(x.name || 'Machine') + '</b> <span class="tag warn">' + (x.joined ? 'Ajoutée : à confirmer dans Kalyxo' : 'À approuver') + '</span><div class="muted small">Demande ' + ago(x.at) + ' · <span class="code">' + esc(x.dev) + '</span>. ' + (x.admin ? 'Nombre de machines atteint : elle attend l’accord du propriétaire du serveur.</div></div></div>' : 'N’approuve que si cette machine affiche le code <b class="code">' + esc(x.code || '?') + '</b> (Réglages › Synchronisation) ; sinon refuse-la et change de code.</div></div>'
      + '<button class="btn pri sm" data-a="approve" data-dev="' + esc(x.dev) + '">Approuver</button><button class="btn bad sm" data-a="cut" data-dev="' + esc(x.dev) + '">Refuser</button></div>');
  }).join('') + d.wipes.filter(function (w) { return w.done && here.indexOf(w.dev) < 0; }).map(function (w) {
    return '<div class="dev"><span class="dot"></span><div class="grow"><b>Machine effacée</b> <span class="code">' + esc(w.dev) + '</span><div class="muted small">' + esc(wipeState(w)) + '. Elle reste refusée ; perdue ou volée : change aussi de code.</div></div><button class="btn sm" data-a="readmit" data-dev="' + esc(w.dev) + '">Oublier</button></div>';
  }).join('') + (d.rescueOld ? '<div class="muted small" style="padding:10px 16px">Le code de secours a été remplacé ou retiré. Le précédent marche encore jusqu’au ' + esc(when(d.rescueOld)) + '. Si ce n’est pas toi, sers-t’en maintenant.</div>' : '') + (d.wipeHere === false && !d.rescue && !d.rescueOld && d.devices.length ? '<div class="muted small" style="padding:10px 16px">Pour effacer une machine d’ici, il faut un code de secours, créé à l’avance dans Kalyxo Sessions, Réglages › Sécurité. Sans lui, tu peux couper son accès tout de suite.</div>' : '');
  var names = {}; d.devices.forEach(function (x) { names[x.dev] = label(x); });
  $('#browsersBox').hidden = !d.browsers;
  $('#browsers').innerHTML = d.browsers ? '<div class="row"><div class="grow"><b>' + d.browsers + '</b> <span class="muted">navigateur(s) ouvrent cette page sans ressaisir le code</span></div><button class="btn sm" data-a="browsers">Tout déconnecter</button></div>' : '';
  // accueil : seulement ce qui demande une action
  var todo = [], add = function (kind, title, text, go, act) { todo.push('<div class="row"><span class="tag ' + kind + '">' + (kind === 'bad' ? 'Important' : 'À faire') + '</span><div class="grow"><b>' + title + '</b><div class="muted small">' + text + '</div></div><button class="btn sm" data-go="' + go + '">' + act + '</button></div>'); };
  (d.pending || []).forEach(function (x) { add('bad', esc(x.name || 'Une machine') + ' demande l’accès', 'Vérifie que c’est bien la tienne avant d’approuver.', 'machines', 'Voir'); });
  d.devices.forEach(function (x) { if (x.ver && d.latest && older(x.ver, d.latest) && x.seen && Date.now() - x.seen < 14 * 864e5) add('warn', esc(label(x)) + ' n’est pas à jour', 'Kalyxo ' + esc(x.ver) + ' ; dernière version : ' + esc(d.latest) + '. La mise à jour se fait dans Kalyxo, sur cette machine.', 'machines', 'Voir'); });
  if (pl.replaced) add('bad', 'Ce code de synchro a été remplacé', 'Il ne sert plus qu’à lire. Dans Kalyxo, saisis le nouveau code : Réglages › Synchronisation.', 'machines', 'Voir');
  if (pl.max && pl.used > pl.max) add('bad', 'Trop d’ordinateurs pour ton offre', 'Ton offre en permet ' + pl.max + ', tu en as ' + pl.used + '. Retire ceux qui ne servent plus.' + (pl.trim ? ' Sans choix de ta part, les moins utilisés perdent, le ' + day(pl.trim) + ', la synchro, la mémoire commune et l’accès à distance. Rien n’y est effacé.' : ''), 'machines', 'Voir');
  if (pl.sub && pl.sub.status === 'paiement refusé') add('bad', 'Ton paiement a été refusé', 'Mets ta carte à jour chez Creem pour garder la synchro.', 'offre', 'Voir');
  if (pl.sub && pl.sub.twice) add('bad', 'Tu paies deux abonnements', 'Arrête celui qui ne te sert plus chez Creem.', 'offre', 'Voir');
  if (pct >= 85) add('bad', 'Stockage bientôt plein', pct + ' % utilisés.', 'stockage', 'Voir');
  if (d.mirror && d.mirror.on && d.mirror.state === 'broken') add('warn', 'La copie Google Drive a besoin de toi', 'Elle ne se met plus à jour.', 'stockage', 'Voir');
  $('#todoTitle').textContent = todo.length ? 'À traiter' : 'État de ton espace';
  $('#todo').innerHTML = todo.join('') || '<div class="okline"><span class="dot on"></span><b>Tout va bien.</b> <span class="muted">Rien à faire pour l’instant.</span></div>';
  var badge = function (v, n) { var x = $('#nb-' + v); x.hidden = !n; x.textContent = n; };
  badge('machines', (d.pending || []).length);
  $('#salonsNote').textContent = d.salons ? d.salons + ' salon(s) créé(s) depuis cet espace (depuis la 3.94). Le serveur ne lit pas les messages.' : 'Aucun salon créé depuis cet espace (depuis la 3.94).';
  $('#salonsLoad').hidden = !d.salons;
  $('#spaceActs').innerHTML = d.blocked ? (d.blocked.by === 'admin' ? '<span class="tag bad">Bloqué par l’administrateur</span>' : '<button class="btn pri" data-a="unblock">Débloquer mon espace</button>') : '<button class="btn bad" data-a="block">Bloquer…</button>';
  var logRows = d.log.map(function (l) {
    var dev = l.dev ? names[l.dev] || l.detail || l.dev : '';
    return '<li><time>' + esc(when(l.at)) + '</time><span><b>' + esc(l.action) + '</b>' + (dev ? ' · ' + esc(dev) : '') + ' <span class="muted">(' + esc(ACTOR[l.actor] || l.actor) + ')</span></span></li>';
  }), none = '<li class="empty">Rien pour l’instant.</li>';
  $('#log').innerHTML = logRows.join('') || none; $('#logShort').innerHTML = logRows.slice(0, 5).join('') || none;
  if (view === 'memoire') { loadCards(); loadNotes(); }
}

/* ---- mon offre ---- */
var PAID = { actif: ['ok', 'Actif'], 'résilié': ['warn', 'Arrêt demandé'], 'paiement refusé': ['bad', 'Paiement refusé'], 'en pause': ['warn', 'En pause'], 'terminé': ['bad', 'Terminé'], remboursement: ['bad', 'Remboursé'], litige: ['bad', 'Terminé'] };
function offerText(s) {
  if (!s.live) return 'Accès terminé le ' + day(s.end) + '. Rien n’est effacé sur tes ordinateurs.';
  if (s.status === 'résilié') return 'Ton accès reste ouvert jusqu’au ' + day(s.end) + '. Il n’y aura plus de paiement.';
  if (s.status === 'paiement refusé') return 'Creem n’a pas pu encaisser. Mets ta carte à jour pour garder la synchro.';
  if (s.status === 'en pause') return 'Abonnement en pause. Période payée jusqu’au ' + day(s.end) + '.';
  return 'Prochain paiement le ' + day(s.end) + '.';
}
function changeHtml(pl) {
  var s = pl.sub, now = s.max;
  return '<details class="small" id="offerChange"><summary>Changer d’offre</summary><div class="stack" style="margin-top:10px">'
    + s.plans.map(function (p) { return '<div class="row"><div class="grow"><b>' + esc(p.offer) + '</b> <span class="muted">' + p.max + ' ordinateurs</span>' + (p.max < pl.used && !(pl.max > now) ? '<div class="muted small">Tu en utilises ' + pl.used + ' : tu auras 3 jours pour en retirer ' + (pl.used - p.max) + '. Sinon, les moins utilisés perdent la synchro, la mémoire commune et l’accès à distance. Rien n’y est effacé.</div>' : '') + '</div>' + (p.max === now ? '<span class="tag ok">Ton offre</span>' : '') + '</div>'; }).join('')
    + '<ol style="margin:0;padding-left:20px"><li>Clique sur <b>Gérer mon abonnement</b>.</li><li>Connecte-toi avec l’adresse du paiement.</li><li>Choisis <b>Change plan</b>, puis ton offre.</li></ol><p class="muted small" style="margin:0">Creem affiche le montant avant de confirmer. Tes sessions, ton code de synchro et tes ordinateurs restent. Ne reprends pas un abonnement depuis la page des tarifs : tu paierais deux fois.</p></div></details>';
}
function offerHtml(pl) {
  var s = pl.sub, places = pl.max ? '<div class="row"><div class="grow"><b>' + pl.used + ' ordinateur(s) sur ' + pl.max + '</b><div class="gauge" style="margin-top:8px"><i style="width:' + Math.min(100, Math.round(pl.used / pl.max * 100)) + '%"></i></div></div><button type="button" class="btn sm" data-go="machines">Mes machines</button></div>' : '';
  if (!s) return '<p style="margin:0">' + (pl.until ? 'Accès offert jusqu’au <b>' + day(pl.until) + '</b>.' : 'Ce compte n’a pas de date de fin : rien à payer.') + '</p>' + places + (pl.attach ? '<p class="muted small" style="margin:0"><a href="https://kalyxo.cc/sessions/tarifs.html" target="_blank" rel="noopener">Voir les offres</a></p>' : '');
  var st = PAID[s.status] || ['', s.status];
  return '<div class="memn">' + esc(s.offer) + ' <span class="tag ' + st[0] + '">' + esc(st[1]) + '</span></div><p style="margin:0">' + esc(offerText(s)) + '</p>'
    + (pl.until > s.end + 4 * 864e5 ? '<p style="margin:0">Cadeau : ton accès est ouvert jusqu’au <b>' + day(pl.until) + '</b>.</p>' : '') + places
    + '<div><a class="btn pri" href="https://creem.io/portal/login" target="_blank" rel="noopener noreferrer">Gérer mon abonnement</a></div>'
    + (s.plans ? changeHtml(pl) : '')
    + '<p class="muted small" style="margin:0">Factures, carte bancaire et arrêt : tout se fait chez Creem, qui encaisse le paiement. Connecte-toi avec l’adresse du paiement' + (s.mail ? ' (<b>' + esc(s.mail) + '</b>)' : '') + '.' + (pl.contact && !s.plans ? ' Pour changer d’offre, écris à ' + esc(pl.contact) + '.' : '') + '</p>';
}
$('#attachForm').onsubmit = async function (e) {
  e.preventDefault();
  var i = $('#attachCode'), b = $('#attachGo'), code = i.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 16) { toast('Le code d’accès a 16 caractères. Le code de synchro, lui, en a 20.', 'bad'); i.focus(); return; }
  b.disabled = true;
  try { var r = await api('/plan-code', { code: code }); i.value = ''; toast(r.again ? 'Ce code est déjà sur ton compte' : 'Abonnement ajouté à ton compte'); await load(); }
  catch (x) { toast(x.message, 'bad'); }
  finally { b.disabled = false; }
};

/* ---- rubriques ---- */
var VIEWS = ['accueil', 'machines', 'offre', 'memoire', 'fichiers', 'approuver', 'stockage', 'salons', 'securite', 'raccourcis'], view = 'accueil';
// compte ouvert seulement pour la mémoire de Claude Code (invitation, jamais d'application) : rien d'autre à montrer ici. Retenu dans ce
// navigateur pour l'écran du code ; dès qu'un ordinateur avec Kalyxo s'y relie, toutes les rubriques reviennent
var isSolo = function (d) { return !!(d.memory && d.memory.tokens) && d.memory.on !== true && !d.owner && !d.devices.length && !d.bytes && !(d.plan && d.plan.paid); };
function solo(on) { document.body.classList.toggle('seul', on); try { if (on) localStorage.setItem('kalyxo-memoire', '1'); else localStorage.removeItem('kalyxo-memoire'); } catch (e) { } }
function show(v, keep) {
  view = VIEWS.indexOf(v) < 0 ? 'accueil' : v;
  if (document.body.classList.contains('seul') && view !== 'securite') view = 'memoire';
  document.querySelectorAll('.view').forEach(function (x) { x.hidden = x.dataset.view !== view; });
  document.querySelectorAll('.nv').forEach(function (x) { if (x.dataset.v === view) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  if (!keep) { history.replaceState(null, '', location.pathname + '#' + view); window.scrollTo(0, 0); }
  if (view === 'memoire') { loadCards(); loadNotes(); }
  if (view === 'fichiers') filesOpen();
  if (view === 'approuver') pullsLoad();
  if (view === 'salons' && data && data.salons) loadSalons();
}
document.addEventListener('click', function (e) {
  var go = e.target.closest('[data-v],[data-go]'); if (go) show(go.dataset.v || go.dataset.go);
  document.querySelectorAll('.more[open]').forEach(function (m) { if (!m.contains(e.target) || e.target.closest('.menu')) m.open = false; }); // menu refermé
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') document.querySelectorAll('.more[open]').forEach(function (m) { m.open = false; m.querySelector('summary').focus(); }); });

/* ---- mise en forme d'une fiche ---- */
// texte de lib/memai/format.js (résumé de session, ou un seul point) → blocs. Ligne inconnue : gardée telle quelle
var KIND = { resume: 'Session', decision: 'Décision', fix: 'Correction', discovery: 'Découverte', change: 'Changement', todo: 'À faire', preference: 'Préférence' };
var KINDS = { todo: 'À faire', decision: 'Décisions', preference: 'Préférences', fix: 'Corrections', discovery: 'Découvertes', change: 'Changements' };
function ficheRead(text) {
  var f = { title: '', type: '', where: '', body: '', files: [], obs: [], Demande: '', 'État': '', Ensuite: '' }, at = 'body';
  String(text || '').split('\n').forEach(function (l, i) {
    var m;
    if (!i && (m = /^# (?:\[(\w+)\] )?(.*)$/.exec(l))) { f.type = m[1] || ''; f.title = m[2]; return; }
    if (!f.where && /^Session .* · id [\w-]{6,60}/.test(l)) { f.where = l.replace(/^.* · id [\w-]+(?: — | · )?/, ''); return; }
    if (!f.type && (m = /^(Demande|État|Ensuite) : (.*)$/.exec(l))) { at = m[1]; f[at] = m[2]; return; }
    if (!f.type && l === 'Observations :') { at = 'obs'; return; }
    if (at === 'obs' && (m = /^- \[(\w+)\] (.*) \(([\w-]+:\d+)\)$/.exec(l))) { f.obs.push({ type: m[1], title: m[2], id: m[3] }); return; }
    if (f.type && (m = /^Fichiers : (.*)$/.exec(l))) { f.files = m[1].split(', '); return; }
    if (at === 'obs') at = 'body';
    f[at] += (f[at] ? '\n' : '') + l;
  });
  return f;
}
// long texte : une phrase par puce ; court : un paragraphe
function ficheText(s) {
  var l = String(s).replace(/([.!?]) (?=[A-ZÀ-Ý«0-9])/g, '$1\n').split('\n').map(function (x) { return x.replace(/^[-•] /, '').trim(); }).filter(Boolean);
  return l.length > 2 ? '<ul>' + l.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p>' + esc(l.join(' ')) + '</p>';
}
function pointHtml(text) {
  var f = ficheRead(text);
  return (f.body ? ficheText(f.body) : '<p class="muted">Pas de détail.</p>') + (f.files.length ? '<div class="files">' + f.files.map(function (x) { return '<code>' + esc(x) + '</code>'; }).join('') + '</div>' : '');
}
function ficheHtml(text) {
  var f = ficheRead(text), part = function (h, s, c) { return s && s !== 'undefined' ? '<div' + (c ? ' class="' + c + '"' : '') + '><h3>' + h + '</h3>' + ficheText(s) + '</div>' : ''; };
  if (f.type) return pointHtml(text) + '<div class="foot"><span class="grow">' + esc(f.where.replace('{home}', '~')) + '</span></div>';
  var pt = function (o) { return '<button type="button" class="pt" aria-expanded="false" data-point="' + esc(o.id) + '"><span>' + esc(o.title) + '</span></button>'; };
  var types = Object.keys(KINDS).concat(f.obs.map(function (o) { return o.type; })).filter(function (k, i, l) { return l.indexOf(k) === i; });
  return part('Demande', f.Demande) + part('Où on en est', f['État']) + part('Ensuite', f.Ensuite, 'next') + (f.body ? ficheText(f.body) : '')
    + types.map(function (k) {
      var l = f.obs.filter(function (o) { return o.type === k; }); if (!l.length) return '';
      return '<div><h3>' + esc(KINDS[k] || k) + ' (' + l.length + ')</h3><div class="pts">' + l.slice(0, l.length > 6 ? 5 : 6).map(pt).join('') + (l.length > 6 ? '<details><summary>Voir les ' + (l.length - 5) + ' autres</summary>' + l.slice(5).map(pt).join('') + '</details>' : '') + '</div></div>';
    }).join('')
    + '<div class="foot"><span class="grow">' + esc(f.where.replace(/ · HEAD$/, '').replace('{home}', '~')) + '</span><button type="button" class="btn sm" data-cardcopy>Copier le texte</button><button type="button" class="btn sm" data-cardtitle>Corriger le titre…</button><button type="button" class="btn bad sm" data-cardforget>Supprimer…</button></div>';
}
// « ‹ 1 … 4 5 6 … 41 › » et la place dans la liste ; rien pour une seule page
function pagerHtml(page, total, size) {
  var n = Math.ceil(total / size); if (n < 2) return '';
  var b = function (p, label, name, off) { return '<button type="button" class="btn sm" data-page="' + p + '"' + (name ? ' aria-label="' + name + '"' : '') + (p === page && !name ? ' aria-current="page"' : '') + (off ? ' disabled' : '') + '>' + label + '</button>'; };
  var out = [], last = -1;
  for (var p = 0; p < n; p++) if (!p || p === n - 1 || Math.abs(p - page) < 2) { if (p > last + 1) out.push('<span class="muted">…</span>'); out.push(b(p, p + 1)); last = p; }
  return '<nav class="pager" aria-label="Pages"><span class="muted small grow">' + (page * size + 1) + ' à ' + Math.min(total, (page + 1) * size) + ' sur ' + total + '</span>' + b(page - 1, '‹', 'Page précédente', !page) + out.join('') + b(page + 1, '›', 'Page suivante', page === n - 1) + '</nav>';
}
/* ---- fin mise en forme d'une fiche ---- */

/* ---- fiches privées du plugin Claude Code : déchiffrées dans ce navigateur, avec une clé tirée du code ; le serveur n'a que du texte illisible ---- */
var notes = null;
var B = { to: function (u) { var o = ''; for (var i = 0; i < u.length; i += 8192) o += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(o); }, from: function (t) { return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); }); } };
var bound = function (id, updated) { return new TextEncoder().encode(id + '|' + updated); };
async function noteOpen(n) {
  var b = B.from(n.blob), z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: bound(n.id, n.updated) }, notes.key, b.subarray(12));
  return JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
async function noteSave(e) {
  var z = await new Response(new Blob([JSON.stringify(e)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(), iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: bound(e.id, e.updated) }, notes.key, z)), out = new Uint8Array(12 + c.length);
  out.set(iv); out.set(c, 12); return api('/memory/notes-put', { id: e.id, updated: e.updated, blob: B.to(out) });
}
function notesTop() {
  var d = data; if (!d || !d.memory) return;
  var codes = (d.memory.tokens || []).filter(function (k) { return k.write; }), full = (d.memory.tokens || []).length >= (Number(d.memory.max) || 10), app = d.devices.length > 0;
  var prompt = codes.length ? '<div class="mempane"><div><b>Ensuite, rien à faire : c’est automatique</b><p class="muted small" style="margin:4px 0 0">Claude reçoit ta mémoire au début de chaque session et enregistre un résumé à la fin. Ta première fiche arrive ici après une session d’au moins deux échanges.</p></div><div><p class="small" style="margin:0 0 6px">Pour vérifier, demande-lui dans un de tes projets :</p><div class="find"><input class="inp" id="memPrompt" readonly aria-label="Question à poser à Claude" value="' + esc(PROMPT) + '"><button class="btn sm" data-a="promptcopy">Copier</button></div></div></div>' : '';
  var panel = (memToken && memToken.write ? memoryNewToken(memToken) : '') + (codes.length ? '<div class="memlist">' + codes.map(memoryTokenRow).join('') + '</div>' : '') + '<div><button class="btn' + (app ? ' sm' : ' pri') + '" data-a="memcc"' + (full ? ' disabled' : '') + '>Connecter Claude Code…</button></div>' + prompt;
  $('#notesTop').innerHTML = app
    ? '<p style="margin:0">Tu as l’application Kalyxo : <b>tu n’as pas besoin de ce plugin</b>, ta mémoire est déjà gardée.</p>' + (d.owner && d.entry ? '<p class="muted small" style="margin:0"><b>Pour un ami</b> qui n’a pas Kalyxo : invite-le. Il aura son compte à lui, et tu ne pourras pas lire sa mémoire.</p><div><button class="btn pri sm" data-a="invitefriend">Inviter un ami</button></div>' : '')
      + '<details class="small"' + (codes.length || (memToken && memToken.write) ? ' open' : '') + '><summary>Relier un autre ordinateur à moi, sans Kalyxo</summary><div class="stack" style="margin-top:10px">' + panel + '</div></details>'
    : '<p class="muted small" style="margin:0">Un plugin gratuit garde le résumé de chaque session et le redonne à la suivante, sur tous tes ordinateurs. <b>Les résumés sont chiffrés sur ton ordinateur : la personne qui gère ce serveur ne peut pas les lire.</b> Sans ton code personnel, ils sont perdus.</p>' + HOW + TRUST + panel;
}
async function loadNotes() {
  if (!key || !data || !notes || notes.busy || $('#notesBox').hidden) return;
  var n = notes; n.busy = true;
  try {
    for (var r = { more: true }; r.more && n === notes;) {
      r = await api('/memory/notes', { since: n.since });
      for (var i = 0; i < r.items.length; i++) { var x = r.items[i]; n.since = x.seq; if (x.gone) delete n.items[x.id]; else try { var e = await noteOpen(x); if (e.id === x.id && e.summary) n.items[x.id] = Object.assign(e, { updated: x.updated }); } catch (y) { n.bad = (n.bad || 0) + 1; } }
      if (!r.items.length) break;
    }
    n.ready = true;
  } catch (x) { if (n === notes) $('#notes').innerHTML = '<div class="empty">' + esc(x.message) + '</div>'; }
  n.busy = false; if (n === notes && n.ready) notesDraw();
}
var plainText = function (v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
function notesDraw() {
  var all = Object.keys(notes.items).map(function (k) { return notes.items[k]; }).sort(function (a, b) { return b.updated - a.updated; }), ws = plainText($('#notesQ').value).split(/\s+/).filter(Boolean);
  var list = all.filter(function (e) { if (!ws.length) return true; var t = plainText(JSON.stringify([e.summary, e.project, e.obs])); return ws.every(function (w) { return t.indexOf(w) >= 0; }); });
  $('#notesForm').hidden = $('#notesSave').hidden = !all.length;
  $('#notes').innerHTML = (notes.bad ? '<p class="muted small">' + notes.bad + ' fiche(s) illisible(s) avec ce code.</p>' : '') + (list.slice(0, 100).map(function (e) { return '<button type="button" class="cardrow" aria-expanded="false" data-note="' + esc(e.id) + '"><b>' + esc(e.summary.title) + '</b><span class="muted small">' + esc([String(e.project || '').split('/').pop(), String(e.machine || '').replace(/\.local$/, ''), day(e.updated)].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') || (all.length ? '<div class="empty">Aucune fiche pour cette recherche.</div>' : data.devices.length ? '' : '<div class="empty">Aucune fiche pour l’instant.</div>')) + (list.length > 100 ? '<p class="muted small">Les 100 plus récentes : cherche pour voir les autres.</p>' : '');
}
function noteHtml(e) {
  var part = function (h, t, c) { return t ? '<div' + (c ? ' class="' + c + '"' : '') + '><h3>' + h + '</h3><p>' + esc(t) + '</p></div>' : ''; };
  return part('Demande', e.summary.request) + part('Où on en est', e.summary.state) + part('Ensuite', e.summary.next, 'next') + (e.obs || []).map(function (o) { return '<details><summary>' + esc((KINDS[o.type] || o.type) + ' · ' + o.title) + '</summary><p>' + esc(o.body) + '</p></details>'; }).join('')
    + '<div class="foot"><span class="grow">' + esc(e.project) + '</span><button type="button" class="btn sm" data-notetitle>Corriger le titre…</button><button type="button" class="btn bad sm" data-notegone>Supprimer…</button></div>';
}
$('#notesForm').onsubmit = function (e) { e.preventDefault(); }; $('#notesQ').oninput = function () { notesDraw(); };
$('#notes').addEventListener('click', async function (ev) {
  var edit = ev.target.closest('[data-notetitle],[data-notegone]');
  if (edit) {
    var e = notes.items[edit.closest('.fiche').previousElementSibling.dataset.note];
    try {
      if (edit.hasAttribute('data-notegone')) { if (!(await ask({ title: 'Supprimer cette fiche ?', text: 'Elle disparaît de tous tes ordinateurs. <b>Irréversible.</b>', ok: 'Supprimer', danger: true }))) return; await api('/memory/notes-put', { id: e.id, updated: Date.now(), gone: true }); toast('Fiche supprimée'); }
      else { var t = await askText('Corriger le titre', 'Il sera gardé quand la session continue.', e.summary.title); if (t === null || t === e.summary.title || t.length < 3) return; if (!(await noteSave(Object.assign({}, e, { updated: Math.max(Date.now(), e.updated + 1), titleFixed: true, summary: Object.assign({}, e.summary, { title: t.slice(0, 120) }) }))).applied) throw new Error('Cette fiche vient de changer : réessaie.'); toast('Titre corrigé'); }
    } catch (x) { toast(x.message, 'bad'); }
    await loadNotes(); return;
  }
  var b = ev.target.closest('[data-note]'); if (!b) return; var open = b.getAttribute('aria-expanded') === 'true'; b.setAttribute('aria-expanded', String(!open));
  if (open) { b.nextElementSibling.remove(); return; } var box = document.createElement('div'); box.className = 'fiche'; box.innerHTML = noteHtml(notes.items[b.dataset.note]); b.after(box);
});
function saveFile(all) { var a = document.createElement('a'), u = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' })); a.href = u; a.download = 'ma-memoire-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(u); }, 60e3); }
$('#notesSave').onclick = function () { saveFile(Object.keys(notes.items).map(function (k) { return notes.items[k]; })); };

/* ---- mes fiches ---- */
// les plus récentes, ou une recherche par mots et par le sens ; le texte d'une fiche est lu à l'ouverture. Lecture seule
var PAGE = 20, cards = { q: null, busy: false, moved: false, found: null };
async function loadCards(q, page) {
  if (!key || !data || !data.memory || data.memory.on !== true || cards.busy) return;
  if (q === undefined && cards.q !== null) return; // déjà affichées
  cards.busy = true; cards.q = q || ''; page = page || 0;
  if (!page) $('#cards').innerHTML = '<div class="empty">' + (q ? 'Recherche…' : 'Chargement…') + '</div>';
  try {
    var list, total;
    if (q) { if (!page || cards.found === null) cards.found = await api('/memory/search', { q: q, limit: 50 }); total = cards.found.length; list = cards.found.slice(page * PAGE, (page + 1) * PAGE); }
    else { var r = await api('/memory/recent', { offset: page * PAGE, limit: PAGE }); total = r.total; list = r.items; }
    $('#cards').innerHTML = (list.length ? '<div class="muted small" style="margin-bottom:6px">' + (q ? total + (total > 1 ? ' résultats' : ' résultat') : 'Une fiche par session, les plus récentes d’abord') + '</div>' : '') + (list.map(function (h, i) {
      var head = !q && (!i || day(list[i - 1].date) !== day(h.date)) ? '<div class="daysep">' + esc(day(h.date) === day(Date.now()) ? 'Aujourd’hui' : day(h.date)) + '</div>' : '';
      var where = String(h.project || '').replace(/^\{home\}/, '').split(/[\\\\/]/).filter(Boolean).pop();
      var bits = [h.sessionName, where !== h.sessionName ? where : '', String(h.machine || '').replace(/\.local$/, ''), q ? day(h.date) : ''].filter(Boolean).map(esc).join(' · ');
      return head + '<button type="button" class="cardrow" aria-expanded="false" data-card="' + esc(h.id) + '">' + (q ? '<span class="tag">' + esc(KIND[h.type || h.kind] || 'Fiche') + '</span>' : '') + '<b>' + esc(h.title || 'Sans titre') + '</b><span class="muted small">' + bits + '</span></button>';
    }).join('') || '<div class="empty">' + (q ? 'Aucune fiche pour cette recherche.' : 'Aucune fiche pour l’instant : tes machines les envoient peu à peu.') + '</div>') + pagerHtml(page, total, PAGE);
    if (cards.moved) $('#cardsBox').scrollIntoView({ block: 'start' });
  } catch (x) { if (cards.moved) toast(x.message, 'bad'); else { cards.q = null; $('#cards').innerHTML = '<div class="empty">' + esc(x.message) + '</div>'; } }
  cards.busy = cards.moved = false;
}
async function cardEdit(box, forget) {
  var row = box.previousElementSibling, id = row.dataset.card, b = row.querySelector('b');
  try {
    if (forget) {
      if (!(await ask({ title: 'Supprimer cette fiche ?', text: 'Elle disparaît d’ici et de tes autres IA. <b>Irréversible.</b> Un ordinateur qui a l’application Kalyxo garde sa propre copie.', ok: 'Supprimer', danger: true }))) return;
      await api('/memory/forget', { id: id }); box.remove(); row.remove(); cards.found = null; toast('Fiche supprimée'); return;
    }
    var t = await askText('Corriger le titre', 'Il sera gardé quand la session continue.', b.textContent); if (t === null || t === b.textContent) return;
    await api('/memory/title', { id: id, title: t.slice(0, 120) }); b.textContent = t; cards.found = null; toast('Titre corrigé');
  } catch (x) { toast(x.message, 'bad'); }
}
// toutes les fiches dans un fichier, fait dans ce navigateur
$('#cardsSave').onclick = async function () {
  var b = this, all = [], r; b.disabled = true;
  try {
    do { r = await api('/memory/export', { offset: all.length }); all = all.concat(r.items); b.textContent = all.length + ' sur ' + r.total + '…'; } while (r.items.length && all.length < r.total);
    if (!all.length) { toast('Aucune fiche à récupérer'); return; }
    saveFile(all);
  } catch (x) { toast(x.message, 'bad'); } finally { b.disabled = false; b.textContent = 'Tout récupérer (fichier)'; }
};
$('#cardsForm').onsubmit = function (e) { e.preventDefault(); loadCards($('#cardsQ').value.trim()); };
$('#cardsQ').addEventListener('search', function () { if (!this.value) loadCards(''); });
$('#cards').addEventListener('click', async function (e) {
  var copy = e.target.closest('[data-cardcopy]');
  if (copy) { try { await navigator.clipboard.writeText(copy.closest('.fiche').fiche); toast('Copié'); } catch (x) { toast('Copie refusée par le navigateur.', 'bad'); } return; }
  var edit = e.target.closest('[data-cardtitle],[data-cardforget]');
  if (edit) { await cardEdit(edit.closest('.fiche'), edit.hasAttribute('data-cardforget')); return; }
  var to = e.target.closest('[data-page]');
  if (to) { cards.moved = true; await loadCards(cards.q, Number(to.dataset.page)); cards.moved = false; return; }
  // une fiche, ou un de ses points : ouvert juste dessous, refermé au second clic
  var b = e.target.closest('[data-card],[data-point]'); if (!b) return;
  var point = b.hasAttribute('data-point'), open = b.getAttribute('aria-expanded') === 'true', next = b.nextElementSibling;
  b.setAttribute('aria-expanded', String(!open));
  if (open) { if (next && /^(fiche|ptx)$/.test(next.className)) next.remove(); return; }
  var box = document.createElement('div'); box.className = point ? 'ptx' : 'fiche'; box.innerHTML = '<p class="muted">Chargement…</p>'; b.after(box);
  try {
    box.fiche = String((await api('/memory/item', { id: point ? b.dataset.point : b.dataset.card })).text);
    box.innerHTML = (point ? pointHtml : ficheHtml)(box.fiche);
    var title = !point && ficheRead(box.fiche).title; if (title) b.querySelector('b').textContent = title; // fiche mise à jour depuis la liste
  } catch (x) { box.innerHTML = '<p class="muted">' + esc(x.message) + '</p>'; }
});
/* ---- fin rubriques ---- */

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
/* ---- entrée dans l'administration (src/owner-entry.js) ---- */
// une valeur à taper ; alt : autres boutons [valeur, libellé]. → { v } , { alt } ou null (fermé)
function askEntry(o) {
  return new Promise(function (resolve) {
    var dl = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = '<h2>' + esc(o.title) + '</h2><p class="muted">' + esc(o.text) + '</p>' + (o.err ? '<div class="err on" role="alert">' + esc(o.err) + '</div>' : '')
      + '<div class="field"><label for="dlgIn">' + esc(o.label) + '</label><input class="inp" id="dlgIn" autocomplete="' + (o.auto || 'off') + '" inputmode="' + (o.mode || 'text') + '" spellcheck="false" maxlength="200"></div>'
      + '<div class="duo"><button class="btn" type="button" data-alt="">Annuler</button><button class="btn pri" value="ok">' + esc(o.ok) + '</button></div>'
      + (o.alt ? '<div class="alts">' + o.alt.map(function (a) { return '<button type="button" data-alt="' + a[0] + '">' + esc(a[1]) + '</button>'; }).join('') + '</div>' : '');
    var input = f.querySelector('#dlgIn'), alt = null;
    f.querySelectorAll('[data-alt]').forEach(function (b) { b.onclick = function () { alt = b.dataset.alt; dl.close(''); }; });
    dl.onclose = function () { var v = input.value.trim(); input.value = ''; resolve(dl.returnValue === 'ok' ? { v: v } : alt ? { alt: alt } : null); };
    dl.returnValue = ''; dl.showModal(); input.focus();
  });
}
async function showRescue(list) {
  await ask({ title: 'Tes codes de secours', ok: 'Je les ai enregistrés', text: 'Garde-les dans ton gestionnaire de mots de passe : <b>ils ne seront plus montrés.</b> Si tu perds ta boîte mail, un de ces codes la remplace. Chacun marche une fois.<br><br><textarea class="inp code" rows="8" readonly aria-label="Codes de secours">' + esc(list.join('\n')) + '</textarea>' });
}
// navigateur confirmé, par mail ou par un code de secours → true
async function adminConfirm(mail) {
  var err = '', byRescue = false, sent = false, at = '';
  for (;;) {
    if (!byRescue && !sent) { try { await api('/admin/mail', {}); err = ''; at = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); } catch (x) { err = x.message; } sent = true; }
    var a = await askEntry(byRescue ? { title: 'Code de secours', text: 'Un des codes gardés dans ton gestionnaire de mots de passe.', label: 'Code de secours', ok: 'Entrer', err: err, alt: [['mail', 'Recevoir un mail']] }
      : { title: (PASS[passTo] ? PASS[passTo] + ' : nouveau' : 'Nouveau') + ' navigateur', text: 'Tape le code envoyé à ' + mail + (at ? ' à ' + at : '') + ' : il est dans le titre du mail. Seul le dernier reçu marche. Regarde aussi dans les indésirables.', label: 'Code à 6 chiffres', ok: 'Entrer', mode: 'numeric', auto: 'one-time-code', err: err, alt: [['again', 'Renvoyer le mail'], ['rescue', 'Je n’ai plus cette boîte mail']] });
    if (!a) return false;
    err = '';
    if (a.alt) { byRescue = a.alt === 'rescue'; if (!byRescue) sent = false; continue; }
    try {
      var r = await api('/admin/open', byRescue ? { rescue: a.v } : { code: a.v });
      if (r.rescue) await showRescue(r.rescue);
      if (r.change) await adminMail();
      return true;
    } catch (x) { err = x.message; }
  }
}
async function adminKnown() { var r = await api('/admin', {}); return r.url ? r : (await adminConfirm(r.mail)) ? api('/admin', {}) : null; }
async function adminOpen(to) { var r = await adminKnown(); if (r && r.url) location.assign(r.url + (INADMIN[to || 'admin'] || '')); }
async function adminMail() {
  var err = '', to = null;
  for (;;) {
    var a = await askEntry(to ? { title: 'Confirme ta nouvelle adresse', text: 'Tape le code envoyé à ' + to + '.', label: 'Code à 6 chiffres', ok: 'Confirmer', mode: 'numeric', auto: 'one-time-code', err: err, alt: [['back', 'Autre adresse']] }
      : { title: 'Adresse mail de l’administration', text: 'Les codes d’entrée partiront vers cette adresse.', label: 'Nouvelle adresse mail', ok: 'Envoyer un code', mode: 'email', auto: 'email', err: err });
    if (!a) return;
    err = '';
    if (a.alt) { to = null; continue; }
    try {
      if (!to) { await api('/admin/address', { mail: a.v }); to = a.v; } else { await api('/admin/address-confirm', { code: a.v }); toast('Adresse mail changée'); return; }
    } catch (x) { err = x.message; }
  }
}
async function adminAct(what, to) {
  try {
    if (what === 'adminopen') return void await adminOpen(to);
    if (!(await adminKnown())) return;
    if (what === 'adminmail') return void await adminMail();
    if (await ask({ title: 'Refaire les codes de secours ?', text: 'Les anciens ne marcheront plus.', ok: 'Refaire' })) await showRescue((await api('/admin/rescue', {})).rescue);
  } catch (x) { toast(x.message, 'bad'); }
}
/* ---- à approuver (src/approve.js) ---- */
var pulls = null, pullsBusy = false;
function pullsHtml(p) {
  if (!p) return '<section class="box"><div class="pad"><p class="muted">Ce navigateur n’est pas encore confirmé.</p><button class="btn pri" data-a="pullsopen">Confirmer ce navigateur</button></div></section>';
  var STATE = { vert: ['ok', 'Tests verts'], rouge: ['bad', 'Tests rouges'], 'en cours': ['warn', 'Tests en cours'] }, tag = function (s) { var t = STATE[s] || STATE['en cours']; return '<span class="tag ' + t[0] + '">' + t[1] + '</span>'; };
  var cards = p.pulls.map(function (x) {
    var first = x.done.length ? x.done[0] : x.title;
    return '<section class="box"><h2><span class="grow">' + esc(first) + '</span>' + tag(x.state) + '</h2><div class="pad stack">'
      + (x.done.length > 1 ? '<ul style="margin:0;padding-left:20px">' + x.done.slice(1).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' : '')
      + x.warn.map(function (w) { return '<p class="muted" style="margin:0"><b>À savoir :</b> ' + esc(w) + '</p>'; }).join('')
      + '<p class="muted small" style="margin:0">Proposition n° ' + x.n + ' · ' + esc(when(x.at)) + '</p>'
      + '<div class="duo" style="margin-top:0"><button class="btn" data-a="pulllater">Pas maintenant</button><button class="btn pri" data-a="pullmerge" data-n="' + x.n + '"' + (x.state === 'vert' ? '' : ' disabled') + '>Mettre en ligne</button></div></div></section>';
  }).join('');
  var next = p.drafts.length ? '<section class="box"><h2><span class="grow">En préparation</span></h2><div>' + p.drafts.map(function (x) { return '<div class="row"><div class="grow"><b>' + esc(x.name.replace(/-/g, ' ')) + '</b></div>' + tag(x.state) + '</div>'; }).join('') + '</div></section>' : '';
  return (cards || '<section class="box"><div class="empty">Rien à approuver pour l’instant.</div></section>') + next;
}
function pullsDraw() { $('#pulls').innerHTML = pullsHtml(pulls); var n = pulls ? pulls.pulls.filter(function (x) { return x.state === 'vert'; }).length : 0, b = $('#nb-approuver'); b.textContent = n || ''; b.hidden = !n; }
// quiet : au chargement de l'espace, pour le nombre dans le menu ; un navigateur pas encore confirmé ne demande rien
async function pullsLoad(quiet) {
  if (pullsBusy) return; pullsBusy = true;
  if (!quiet && !pulls) $('#pulls').innerHTML = '<div class="empty">Chargement…</div>';
  try { pulls = await api('/admin/pulls', {}); pullsDraw(); } catch (x) {
    if (x.body && x.body.need) { pulls = null; pullsDraw(); } else if (!quiet) $('#pulls').innerHTML = '<div class="empty">' + esc(x.message) + '</div>';
  } finally { pullsBusy = false; }
}
async function pullMerge(n) {
  var x = pulls && pulls.pulls.find(function (p) { return p.n === n; }); if (!x) return;
  if (!(await ask({ title: 'Mettre en ligne ?', text: esc(x.done[0] || x.title) + '<br><br>Le serveur l’installe dans environ 30 minutes, après un dernier passage des tests, quand aucune session ne travaille.', ok: 'Mettre en ligne' }))) return;
  try { await api('/admin/pull-merge', { n: x.n, sha: x.sha }); toast('Accepté : le serveur s’en occupe'); } catch (e) { toast(e.message, 'bad'); }
  await pullsLoad();
}
/* ---- fin à approuver ---- */
/* ---- fin entrée ---- */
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
  if (b.dataset.a === 'pullmerge') return pullMerge(Number(b.dataset.n));
  if (b.dataset.a === 'pulllater') return show('accueil');
  if (b.dataset.a === 'pullsopen') { try { if (await adminKnown()) await pullsLoad(); } catch (x) { toast(x.message, 'bad'); } return; }
  if (/^admin(open|mail|rescue)$/.test(b.dataset.a)) return adminAct(b.dataset.a, b.dataset.to);
  var a = b.dataset.a, dev = b.dataset.dev, x = dev && data.devices.find(function (d) { return d.dev === dev; }), name = x ? label(x) : dev;
  try {
    if (a === 'cut') { if (!(await ask({ title: 'Couper l’accès de « ' + name + ' » ?', text: 'Elle ne peut plus se synchroniser ni rien recevoir de tes autres machines, et les navigateurs restés connectés ici sont déconnectés. Ses données restent sur elle ; tu peux rétablir l’accès depuis Kalyxo Sessions sur une autre machine (Réglages › Sécurité). Tes machines en version antérieure à la 3.128 attendent leur mise à jour tant que cet accès est coupé.', ok: 'Couper l’accès', danger: true }))) return; await api('/device', { dev: dev, blocked: true }); toast('Accès coupé pour ' + name); }
    if (a === 'approve') { if (await orRescue('/device-approve', { dev: dev }, 'Approuver cette machine ?', 'Seulement si c’est la tienne. Sans autre machine autorisée, il faut ton code de secours.')) toast('Machine approuvée'); else return; }
    if (a === 'readmit') { if (await orRescue('/forget', { dev: dev }, 'Oublier cette machine effacée ?', 'Elle pourra de nouveau rejoindre ton compte. Sans autre machine autorisée, il faut ton code de secours.')) toast('Machine oubliée'); else return; }
    if (a === 'browsers') { await api('/browsers-close', {}); forgetStore(); until = 0; toast('Navigateurs déconnectés'); }
    if (a === 'restore') { await api('/device', { dev: dev, blocked: false }); toast('Accès rétabli pour ' + name); }
    if (a === 'wipe') {
      var inUse = !!(x && x.seen && Date.now() - x.seen < 75 * 60e3);
      if (data.rescue || data.rescueOld) { await wipeWithRescue(dev, name, inUse); await load(); return; }
      if (!(await ask({ title: 'Effacer « ' + name + ' » ?', text: (inUse ? '<b>Cette machine est allumée en ce moment : vérifie que ce n’est pas celle que tu utilises.</b><br><br>' : '')
        + 'À sa prochaine connexion, elle efface les données de Kalyxo (sessions, coffre, mémoire, code de synchro) et les conversations de ses sessions. Ses sessions en cours s’arrêtent : le travail non enregistré est perdu. <b>Irréversible.</b><br><br>'
        + 'D’ici, son dossier Kalyxo Drive, <span class="code">~/.claude</span>, le compte Claude et l’application restent : pour tout effacer, passe par Kalyxo Sessions sur une autre de tes machines (Réglages › Sécurité). Pas touchés non plus : tes dossiers de code et tes autres machines. Perdue ou volée : change aussi de code, dans Kalyxo (elle le connaît).', must: inUse ? 'EFFACER ' + name.toUpperCase() : 'EFFACER', ok: 'Effacer la machine', danger: true }))) return;
      await api('/wipe', { dev: dev }); toast('Effacement demandé pour ' + name);
    }
    if (a === 'cancel') {
      var held = data.wipes.some(function (w) { return w.dev === dev && w.secours; });
      if (!(await orRescue('/wipe', { dev: dev, cancel: true }, 'Annuler l’effacement de « ' + name + ' » ?', held ? 'Il a été demandé avec le code de secours : il ne s’annule qu’avec lui.' : 'Sans autre machine, il faut ton code de secours.', held))) return;
      toast('Effacement annulé');
    }
    if (a === 'block') { if (!(await ask({ title: 'Bloquer tout ton espace ?', text: 'Toutes tes machines perdent aussitôt l’accès au serveur (synchro, salons). Rien n’est effacé ; tu pourras débloquer ici avec ton code.', ok: 'Bloquer', danger: true }))) return; await api('/block', { blocked: true }); toast('Espace bloqué'); }
    if (a === 'unblock') { await api('/block', { blocked: false }); toast('Espace débloqué'); }
    if (a === 'rename') { var nn = await askText('Renommer « ' + name + ' »', 'Visible ici, dans Kalyxo (Réglages › Sécurité) et pour l’administrateur. Vide : nom d’origine.', (x && x.label) || ''); if (nn === null) return; await api('/device-name', { dev: dev, name: nn }); toast('Machine renommée'); }
    if (a === 'gdconnect') { await storageBusy(mirrorConnect); return; }
    if (a === 'gdstop') { var o = $('#gdopt'); if (o && o.hidden) { o.hidden = false; b.textContent = 'Confirmer l’arrêt'; return; } await mirrorStop(); return; }
    if (a === 'memon') { if (!(await ask({ title: 'Rendre la mémoire IA lisible par le serveur ?', text: 'L’administrateur de <b>' + esc(location.host) + '</b> pourra lire la mémoire de ce compte. Rien ne part tant que tu n’as pas confirmé dans l’app, sur chaque machine (Réglages › Mémoire).', ok: 'Activer' }))) return; await api('/memory', { on: true }); toast('Mémoire IA activée : confirme dans l’app, sur chaque machine'); }
    if (a === 'memoff') { if (!(await ask({ title: 'Désactiver la mémoire lisible par le serveur ?', text: '<b>Toutes les fiches et leur index sont effacés de ce serveur.</b> Tes machines arrêtent d’en envoyer, et tous les jetons et toutes les applications connectées sont révoqués. La mémoire reste sur tes machines, chiffrée entre elles.', must: 'DÉSACTIVER', ok: 'Désactiver', danger: true }))) return; var mo = await api('/memory', { on: false }); memToken = null; toast(mo && mo.purged === false ? 'Mémoire IA désactivée, accès révoqués. L’effacement des fiches est repris automatiquement.' : 'Mémoire IA désactivée, fiches effacées, accès révoqués'); }
    if (a === 'docsclear') { if (!(await ask({ title: 'Effacer les documents de ton Savoir de ce serveur ?', text: 'Tes fichiers restent sur tes ordinateurs, et ta mémoire n’est pas touchée. Un dossier encore coché dans l’app sera renvoyé : décoche-le d’abord si tu ne le veux plus ici.', ok: 'Effacer', danger: true }))) return; await api('/memory/docs-clear', {}); toast('Documents effacés du serveur'); }
    if (a === 'memcc') { var mc = await askText('Connecter Claude Code', 'Nom de TON ordinateur, pour le reconnaître dans la liste. Cet accès ouvre ta mémoire : pour quelqu’un d’autre, il faut l’inviter, il aura son propre compte.', ''); if (mc === null) return; memToken = await api('/memory/tokens', { label: (mc || 'Claude Code').slice(0, 60), write: true }); memToken.token += '.' + btoa(String.fromCharCode.apply(null, notes.raw)).split('+').join('-').split('/').join('_').replace(/=+$/, ''); }
    if (a === 'invitefriend') { await adminOpen('invitations'); return; }
    if (a === 'memtok') { var ml = await askText('Nouveau jeton de lecture', 'Nom de l’IA ou du script qui s’en servira, pour le reconnaître dans la liste. Les résultats de ses recherches partiront chez son fournisseur.', ''); if (ml === null) return; memToken = await api('/memory/tokens', { label: ml.slice(0, 60) }); }
    if (a === 'promptcopy') { try { await navigator.clipboard.writeText(PROMPT); toast('Copié : colle-le dans Claude Code'); } catch (x4) { $('#memPrompt').select(); toast('Copie refusée par le navigateur : le texte est sélectionné, copie-le au clavier.', 'bad'); } return; }
    if (a === 'memcopy') { try { await navigator.clipboard.writeText(memToken.token); toast('Jeton copié'); } catch (x3) { $('#memValue').select(); toast('Copie refusée par le navigateur : le jeton est sélectionné, copie-le au clavier.', 'bad'); } return; }
    if (a === 'memaddr') { try { await navigator.clipboard.writeText(b.dataset.url); toast('Adresse copiée'); } catch (x4) { toast('Copie refusée par le navigateur : sélectionne l’adresse.', true); } return; }
    if (a === 'memdone') { memToken = null; render(); return; }
    if (a === 'memrevoke') { if (!(await ask({ title: 'Révoquer cet accès ?', text: 'L’IA qui s’en sert perd aussitôt l’accès à ta mémoire. Tu pourras le redonner plus tard.', ok: 'Révoquer', danger: true }))) return; await api('/memory/revoke', { id: b.dataset.id }); toast('Accès révoqué'); }
    if (a === 'forget') { if (!(await ask({ title: 'Retirer « ' + name + ' » de la liste ?', text: 'Pour un ordinateur qui ne sert plus. Sa place dans ton offre se libère. S’il se reconnecte, il redemande sa place ; pour l’en empêcher, coupe d’abord son accès.', ok: 'Retirer' }))) return; if (!(await orRescue('/forget', { dev: dev }, 'Retirer cet ordinateur ?', 'Depuis cette page, il faut ton code de secours. Sans lui, fais-le dans Kalyxo, sur une de tes machines : Réglages › Sécurité.'))) return; toast('Machine retirée'); }
    if (a === 'webnew') { await createWeb(dev, name); return; }
    if (a === 'webopen') { openWeb(b.dataset.w); return; }
    if (a === 'revoke') { if (!(await ask({ title: 'Révoquer ce lien ?', text: 'Plus personne ne pourra piloter cette machine par ce lien, même avec le mot de passe ; ceux qui l’utilisent sont déconnectés. Tu pourras en recréer un depuis Kalyxo.', ok: 'Révoquer', danger: true }))) return; await api('/web', { w: b.dataset.w }); toast('Lien révoqué'); }
    if (a === 'closesalon') { if (!(await ask({ title: 'Fermer ce salon ?', text: 'Ses messages sont effacés et les deux personnes sont déconnectées. Irréversible.', ok: 'Fermer', danger: true }))) return; await api('/salon-close', { id: b.dataset.id }); toast('Salon fermé'); loadSalons(); }
    if (a === 'delspace') {
      if (!(await ask({ title: 'Supprimer tout ton espace ?', text: 'Données en ligne effacées et code de synchro désactivé pour toutes tes machines. <b>Irréversible.</b>' + ((data.plan || {}).paid ? ' <b>Ton abonnement, lui, continue</b> : arrête-le à part, avec le lien reçu de Creem.' : '') + ((data.plan || {}).contact ? ' Pour revenir ensuite, il faudra demander un nouveau code à ' + esc(data.plan.contact) + '.' : ''), must: 'SUPPRIMER', ok: 'Supprimer mon espace', danger: true }))) return;
      var askTo = (data.plan || {}).contact || '';
      await api('/delete-space', { confirm: 'SUPPRIMER' });
      resetSession();
      var er = $('#err'); er.textContent = askTo ? 'Espace supprimé. Ton accès est gardé : pour repartir, demande un nouveau code à ' + askTo + '.' : document.body.classList.contains('seul') ? 'Ton compte et ta mémoire en ligne sont supprimés.' : 'Espace supprimé. Crée un nouveau code dans Kalyxo pour repartir.'; er.classList.add('on'); return;
    }
    await load();
  } catch (x2) { toast(x2.message, 'bad'); }
});
// ouverte depuis Kalyxo (« Mon compte ») : le code arrive dans le fragment #code=… (jamais envoyé au serveur), effacé
// aussitôt de l'adresse et de l'historique, puis l'espace s'ouvre tout seul
// l'utilisateur tape ou colle un code : ne pas le remplacer. Un champ rempli par le gestionnaire de mots de passe ne compte pas
var typing = false;
['keydown', 'paste'].forEach(function (n) { $('#code').addEventListener(n, function () { typing = true; }); });
if (/^compte\./.test(location.hostname)) document.querySelectorAll('a.back').forEach(function (a) { a.href = 'https://' + location.hostname.slice(7) + '/'; a.textContent = '← Site'; }); // adresse réservée au compte : pas d'accueil ici
/* ---- compte créé ici avec une invitation, sans l'application : code tiré dans ce navigateur, seule la clé d'accès part ---- */
var invMine = '';
$('#invTrust').innerHTML = TRUST;
async function digestHex(v) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
function invShow(on) { $('#loginForm').hidden = on; $('#invForm').hidden = !on; if (on) $('#invCode').focus(); }
$('#invOpen').onclick = function () { invShow(true); }; $('#invBack').onclick = function () { invShow(false); };
$('#invForm').onsubmit = async function (e) {
  e.preventDefault(); var er = $('#invErr'), inv = $('#invCode').value.trim(); er.classList.remove('on'); if (!inv) return; $('#invGo').disabled = true;
  try {
    invMine = invMine || Array.from(crypto.getRandomValues(new Uint8Array(20)), function (b) { return '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[b & 31]; }).join(''); // gardé si la réponse se perd : le même code est redemandé
    var r = await fetch('/spaces', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csm-fp': '-' }, body: JSON.stringify({ auth: await digestHex(await accessKey(invMine)), invite: inv }) }), j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || 'Réponse ' + r.status);
    $('#invMine').value = invMine.match(/.{4}/g).join('-'); $('#invAsk').hidden = true; $('#invDone').hidden = false;
  } catch (x) { er.textContent = x.message; er.classList.add('on'); }
  $('#invGo').disabled = false;
};
$('#invCopy').onclick = async function () { try { await navigator.clipboard.writeText($('#invMine').value); toast('Copié'); } catch (x) { $('#invMine').select(); } };
$('#invKept').onchange = function () { $('#invEnter').disabled = !this.checked; };
$('#invEnter').onclick = function () { $('#code').value = invMine; invMine = ''; $('#invMine').value = ''; invShow(false); first = 'memoire'; show('memoire', true); $('#loginForm').requestSubmit(); };

if (toApp) { $('#invOpen').hidden = true; passStart(toApp); } // étape vers une autre page : rien d'autre à proposer
try { if (localStorage.getItem('kalyxo-memoire') || /^#(memoire$|invitation=)/.test(location.hash)) document.body.classList.add('seul'); } catch (e) { }
var invited = (/^#invitation=([\w-]{8,40})$/.exec(location.hash) || [])[1];
if (invited) { $('#invCode').value = invited; invShow(true); }
var toDrive = /[?&]drive=1(&|$)/.test(location.search);
var fromApp = (/^#code=([^&]+)$/.exec(location.hash) || [])[1];
var first = location.hash.slice(1);
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
show(toDrive ? 'stockage' : first, true);
if (fromApp) { try { $('#code').value = decodeURIComponent(fromApp); } catch (e) { } $('#loginForm').requestSubmit(); }
else recall().catch(function () { return null; }).then(function (r) { if (key || typing) return; if (r) { kept = r.exp ? r : null; $('#code').value = r.c; $('#remember').checked = true; $('#loginForm').requestSubmit(); } else $('#code').focus(); });
</script></body></html>`;
