// Sécurité (3.92) : ordinateur perdu ou volé.
// - Effacement à distance d'UNE machine : demandé depuis une autre machine de l'espace (POST /wipe { dev }) ou depuis
//   le backoffice. La machine visée reçoit 410 { wipe: true } à sa prochaine requête (toutes, /live compris) et
//   s'efface (données de CSM, conversations de ses sessions), puis le confirme (POST /wipe/done). Ses connexions
//   temps réel sont prévenues tout de suite (« wipe »). Les autres machines ne sont jamais touchées.
// - Espace bloqué (backoffice) : tout accès refusé (403 { blocked: true }), salons compris.
// - Backoffice /admin : mot de passe (secret ADMIN_PASSWORD_HASH, « pbkdf2$<itérations>$<sel hex>$<hash hex> ») et
//   code TOTP à 6 chiffres (secret ADMIN_TOTP, base32) ; session de 30 min (cookie HttpOnly, Secure, SameSite=Strict,
//   signé) ; 5 échecs par 15 min et par adresse, 20 par heure en tout. Il voit les espaces (empreinte, machines vues,
//   place, activité), jamais leurs données (chiffrées par les apps). Sans les deux secrets : backoffice fermé.
//   Mise en place : sync-worker/scripts/admin-setup.mjs.

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const DEV = /^[0-9a-f]{12}$/;
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export const devOf = req => { const d = req.headers.get('x-csm-dev') || ''; return DEV.test(d) ? d : ''; };

// ---------------------------------------------------------------- contrôle de chaque requête authentifiée
// Ordre : effacement (la machine doit l'apprendre même si l'espace est bloqué), puis blocage. Machine vue : notée
// (au plus une écriture toutes les 10 min) pour le backoffice et le choix de la machine à effacer.
export async function gate(req, env, space, ctx) {
  const dev = devOf(req), path = new URL(req.url).pathname;
  if (path === '/wipe/done') return null; // confirmation d'effacement : toujours acceptée (espace bloqué compris)
  if (dev) {
    const w = await env.DB.prepare('SELECT at FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL').bind(space, dev).first();
    if (w) return json({ error: 'effacement de cette machine demandé', wipe: true, at: w.at }, 410);
  }
  const b = await env.DB.prepare('SELECT reason FROM csm_blocked WHERE space = ?').bind(space).first();
  if (b) return json({ error: 'espace bloqué par l’administrateur', blocked: true, reason: b.reason }, 403);
  if (dev) {
    const name = (() => { try { return decodeURIComponent(req.headers.get('x-csm-machine') || '').slice(0, 80); } catch { return ''; } })();
    const p = env.DB.prepare(`INSERT INTO csm_devices (space, dev, name, seen) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(space, dev) DO UPDATE SET name = CASE WHEN ?3 <> '' THEN ?3 ELSE name END, seen = ?4 WHERE seen < ?4 - 600000 OR name <> ?3`)
      .bind(space, dev, name, Date.now()).run().catch(() => { });
    if (ctx?.waitUntil) ctx.waitUntil(p);
  }
  return null;
}

// prévient les connexions temps réel de l'espace (Hub) : la machine visée se resynchronise et reçoit 410
async function pushWipe(env, space, dev) {
  if (!env.HUB) return;
  await env.HUB.get(env.HUB.idFromName(space)).fetch('https://hub/wipe?dev=' + dev).catch(() => { });
}

export async function requestWipe(env, space, dev, origin) {
  await env.DB.prepare('INSERT INTO csm_wipes (space, dev, at, origin, done) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(space, dev) DO UPDATE SET at = excluded.at, origin = excluded.origin, done = NULL')
    .bind(space, dev, Date.now(), origin).run();
  await pushWipe(env, space, dev);
}

// ---------------------------------------------------------------- routes des apps (espace authentifié)
// GET /wipe : machines vues et ordres en cours ; POST /wipe { dev } : effacer cette machine ; DELETE /wipe/<dev> :
// annuler un ordre pas encore exécuté ; POST /wipe/done : la machine confirme son effacement.
export async function wipeRoutes(req, env, url, space) {
  const m = url.pathname.match(/^\/wipe(?:\/([0-9a-f]{12}|done))?$/);
  if (!m) return null;
  if (m[1] === 'done') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    const dev = devOf(req); if (!dev) return json({ error: 'machine inconnue' }, 400);
    await env.DB.prepare('UPDATE csm_wipes SET done = ? WHERE space = ? AND dev = ?').bind(Date.now(), space, dev).run();
    await env.DB.prepare('DELETE FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev).run();
    return json({ ok: true });
  }
  if (m[1]) {
    if (req.method !== 'DELETE') return json({ error: 'method not allowed' }, 405);
    await env.DB.prepare('DELETE FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL').bind(space, m[1]).run();
    return json({ ok: true });
  }
  if (req.method === 'GET') {
    const { results: devices } = await env.DB.prepare('SELECT dev, name, seen FROM csm_devices WHERE space = ? ORDER BY seen DESC').bind(space).all();
    const { results: wipes } = await env.DB.prepare('SELECT dev, at, origin, done FROM csm_wipes WHERE space = ? ORDER BY at DESC').bind(space).all();
    return json({ devices, wipes });
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const { dev } = await req.json().catch(() => ({}));
  if (!DEV.test(String(dev || ''))) return json({ error: 'machine invalide' }, 400);
  if (dev === devOf(req)) return json({ error: 'pour cette machine-ci, utilise « Tout effacer » dans ses réglages' }, 400);
  await requestWipe(env, space, dev, 'machine');
  return json({ ok: true });
}

// ---------------------------------------------------------------- backoffice
async function pbkdf2Check(password, stored) {
  const [kind, iter, salt, want] = String(stored || '').split('$');
  if (kind !== 'pbkdf2' || !Number(iter) || !salt || !want) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: Number(iter) }, key, 256);
  return same(hex(bits), want);
}
function base32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', clean = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '', out = [];
  for (const c of clean) bits += A.indexOf(c).toString(2).padStart(5, '0');
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return new Uint8Array(out);
}
async function totp(secret, step) {
  const key = await crypto.subtle.importKey('raw', base32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8); let s = step; for (let i = 7; i >= 0; i--) { msg[i] = s & 0xff; s = Math.floor(s / 256); }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)), o = h[19] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
export async function totpCheck(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  const step = Math.floor(now / 30000);
  for (const d of [-1, 0, 1]) if (same(await totp(secret, step + d), c)) return true;
  return false;
}
const cookieKey = env => crypto.subtle.importKey('raw', enc.encode('csm-admin|' + env.ADMIN_PASSWORD_HASH + '|' + env.ADMIN_TOTP), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
async function signSession(env, exp) { return exp + '.' + hex(await crypto.subtle.sign('HMAC', await cookieKey(env), enc.encode('admin|' + exp))); }
async function adminOk(req, env) {
  const c = (req.headers.get('cookie') || '').match(/(?:^|;\s*)csm_admin=([0-9]+\.[0-9a-f]{64})/);
  if (!c) return false;
  const exp = Number(c[1].split('.')[0]);
  return exp > Date.now() && same(c[1], await signSession(env, exp));
}
const ipOf = req => { const ip = req.headers.get('cf-connecting-ip') || ''; return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') + '::/64' : ip; };

export async function adminRoutes(req, env, url, { deleteSpace } = {}) {
  if (!url.pathname.startsWith('/admin')) return null;
  const configured = !!(env.ADMIN_PASSWORD_HASH && env.ADMIN_TOTP);
  const sec = { 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };
  if (url.pathname === '/admin' || url.pathname === '/admin/') {
    return new Response(ADMIN_PAGE(configured), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'", ...sec } });
  }
  if (!configured) return json({ error: 'backoffice non configuré (secrets ADMIN_PASSWORD_HASH et ADMIN_TOTP)' }, 503, sec);
  if (url.pathname === '/admin/api/login') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, sec);
    const now = Date.now(), ip = ipOf(req);
    await env.DB.prepare('DELETE FROM csm_admin_tries WHERE at < ?').bind(now - 3600e3).run();
    const t = await env.DB.prepare('SELECT SUM(ip = ? AND at > ?) AS mine, COUNT(*) AS total FROM csm_admin_tries').bind(ip, now - 900e3).first();
    if ((t.mine || 0) >= 5 || (t.total || 0) >= 20) return json({ error: 'trop d’essais : réessaie plus tard' }, 429, sec);
    const { password, code } = await req.json().catch(() => ({}));
    const ok = (await pbkdf2Check(password, env.ADMIN_PASSWORD_HASH)) && (await totpCheck(env.ADMIN_TOTP, code));
    if (!ok) {
      await env.DB.prepare('INSERT INTO csm_admin_tries (ip, at) VALUES (?, ?)').bind(ip, now).run();
      return json({ error: 'mot de passe ou code incorrect' }, 401, sec);
    }
    const exp = now + 30 * 60e3;
    return json({ ok: true }, 200, { ...sec, 'set-cookie': `csm_admin=${await signSession(env, exp)}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=1800` });
  }
  if (url.pathname === '/admin/api/logout') return json({ ok: true }, 200, { ...sec, 'set-cookie': 'csm_admin=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
  if (!(await adminOk(req, env))) return json({ error: 'connexion requise' }, 401, sec);
  // actions : jamais de GET (le cookie SameSite=Strict et la méthode POST écartent les requêtes forgées)
  if (url.pathname === '/admin/api/spaces' && req.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT s.space, s.createdAt,
        (SELECT bytes FROM csm_usage u WHERE u.space = s.space) AS bytes,
        (SELECT COUNT(*) FROM csm_sessions x WHERE x.space = s.space AND x.deleted = 0) AS sessions,
        (SELECT MAX(seen) FROM csm_devices d WHERE d.space = s.space) AS seen,
        (SELECT reason FROM csm_blocked b WHERE b.space = s.space) AS blocked,
        (SELECT label FROM csm_admin_labels l WHERE l.space = s.space) AS label
      FROM csm_spaces s ORDER BY seen DESC NULLS LAST, s.createdAt DESC LIMIT 500`).all();
    const { results: devices } = await env.DB.prepare('SELECT space, dev, name, seen FROM csm_devices ORDER BY seen DESC LIMIT 2000').all();
    const { results: wipes } = await env.DB.prepare('SELECT space, dev, at, origin, done FROM csm_wipes ORDER BY at DESC LIMIT 2000').all();
    return json({ spaces: results.map(s => ({ ...s, devices: devices.filter(d => d.space === s.space), wipes: wipes.filter(w => w.space === s.space) })) }, 200, sec);
  }
  if (req.method !== 'POST') return json({ error: 'not found' }, 404, sec);
  const b = await req.json().catch(() => ({}));
  const space = String(b.space || '');
  if (!/^[0-9a-f]{64}$/.test(space) && !/^[A-Za-z0-9_-]{16,128}$/.test(space)) return json({ error: 'espace invalide' }, 400, sec);
  if (url.pathname === '/admin/api/block') {
    if (b.blocked) await env.DB.prepare('INSERT INTO csm_blocked (space, at, reason) VALUES (?, ?, ?) ON CONFLICT(space) DO UPDATE SET reason = excluded.reason').bind(space, Date.now(), String(b.reason || '').slice(0, 200)).run();
    else await env.DB.prepare('DELETE FROM csm_blocked WHERE space = ?').bind(space).run();
    if (b.blocked && env.HUB) await env.HUB.get(env.HUB.idFromName(space)).fetch('https://hub/wipe?dev=blocked').catch(() => { });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/admin/api/wipe') {
    const devs = b.dev === '*'
      ? (await env.DB.prepare('SELECT dev FROM csm_devices WHERE space = ?').bind(space).all()).results.map(r => r.dev)
      : [String(b.dev || '')];
    if (!devs.length || devs.some(d => !DEV.test(d))) return json({ error: 'machine invalide' }, 400, sec);
    for (const d of devs) await requestWipe(env, space, d, 'admin');
    // tout l'espace : données en ligne effacées aussi (l'accès reste, pour que chaque machine reçoive son ordre)
    if (b.dev === '*' && b.online && deleteSpace) await deleteSpace(env, space);
    return json({ ok: true, devices: devs.length }, 200, sec);
  }
  if (url.pathname === '/admin/api/label') {
    const label = String(b.label || '').trim().slice(0, 80);
    if (label) await env.DB.prepare('INSERT INTO csm_admin_labels (space, label) VALUES (?, ?) ON CONFLICT(space) DO UPDATE SET label = excluded.label').bind(space, label).run();
    else await env.DB.prepare('DELETE FROM csm_admin_labels WHERE space = ?').bind(space).run();
    return json({ ok: true }, 200, sec);
  }
  return json({ error: 'not found' }, 404, sec);
}

// page du backoffice : autonome (aucune ressource externe), tout le texte affiché est échappé
const ADMIN_PAGE = configured => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>CSM · administration</title>
<style>
:root{color-scheme:dark;--bg:#111;--fg:#eee;--mut:#999;--line:#333;--acc:#d9a441;--bad:#e05050}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif}main{max-width:1100px;margin:0 auto;padding:20px}
h1{font-size:20px}input,button{font:inherit;padding:7px 10px;border-radius:6px;border:1px solid var(--line);background:#1b1b1b;color:var(--fg)}
button{cursor:pointer}button.bad{border-color:var(--bad);color:var(--bad)}button.acc{border-color:var(--acc);color:var(--acc)}
.card{border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:10px 0}.mut{color:var(--mut)}code{font-size:12px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.dev{padding:6px 0;border-top:1px dashed var(--line)}.tag{color:var(--bad);font-weight:600}
form.login{max-width:320px;display:grid;gap:10px}
</style></head><body><main>
<h1>Claude Sessions Manager · administration</h1>
${configured ? '' : '<p class="tag">Backoffice non configuré : lance sync-worker/scripts/admin-setup.mjs.</p>'}
<form class="login" id="login" hidden><input name="password" type="password" placeholder="Mot de passe" autocomplete="current-password" required>
<input name="code" inputmode="numeric" pattern="[0-9 ]{6,7}" placeholder="Code à 6 chiffres" autocomplete="one-time-code" required><button class="acc">Se connecter</button><p id="err" class="tag"></p></form>
<section id="app" hidden><div class="row"><span class="mut" id="sum"></span><input id="q" placeholder="Filtrer (libellé, machine, empreinte)"><button id="out">Se déconnecter</button></div><div id="list"></div></section>
</main><script>
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const when=t=>t?new Date(t).toLocaleString():'—',mb=b=>b?(b/1048576).toFixed(1)+' Mo':'0';
async function api(p,b){const r=await fetch('/admin/api/'+p,{method:b?'POST':'GET',headers:{'content-type':'application/json'},body:b?JSON.stringify(b):undefined,credentials:'same-origin'});const j=await r.json().catch(()=>({}));if(r.status===401&&p!=='login'){show(false);throw new Error('connexion requise')}if(!r.ok)throw new Error(j.error||r.status);return j}
function show(app){$('#login').hidden=app;$('#app').hidden=!app}
let data=[];
async function load(){try{data=(await api('spaces')).spaces;show(true);render()}catch(e){if(e.message!=='connexion requise')alert(e.message)}}
function render(){const q=$('#q').value.toLowerCase();const list=data.filter(s=>!q||[s.label,s.space,...s.devices.map(d=>d.name)].join(' ').toLowerCase().includes(q));
$('#sum').textContent=data.length+' espaces · '+data.filter(s=>s.blocked!==null).length+' bloqués';
$('#list').innerHTML=list.map((s,i)=>'<div class="card" data-i="'+data.indexOf(s)+'"><div class="row"><b>'+esc(s.label||'Sans libellé')+'</b><code>'+esc(s.space.slice(0,16))+'…</code>'+(s.blocked!==null?'<span class="tag">BLOQUÉ</span>':'')+'<span class="mut">créé '+when(s.createdAt)+' · vu '+when(s.seen)+' · '+s.sessions+' lignes · '+mb(s.bytes)+'</span></div>'
+'<div class="row"><button data-a="label">Libellé</button>'+(s.blocked!==null?'<button data-a="unblock">Débloquer</button>':'<button class="bad" data-a="block">Bloquer</button>')+'<button class="bad" data-a="wipeall">Effacer toutes ses machines…</button></div>'
+s.devices.map(d=>{const w=s.wipes.find(x=>x.dev===d.dev);return '<div class="row dev"><span>'+esc(d.name||'machine')+' <code>'+esc(d.dev)+'</code> <span class="mut">vue '+when(d.seen)+'</span></span>'+(w&&!w.done?'<span class="tag">effacement en attente ('+esc(w.origin)+')</span>':w&&w.done?'<span class="mut">effacée '+when(w.done)+'</span>':'<button class="bad" data-a="wipe" data-dev="'+esc(d.dev)+'">Effacer cette machine</button>')+'</div>'}).join('')+'</div>').join('')||'<p class="mut">Aucun espace.</p>'}
$('#list').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const s=data[+b.closest('.card').dataset.i],a=b.dataset.a;
try{if(a==='label'){const l=prompt('Libellé de cet espace',s.label||'');if(l===null)return;await api('label',{space:s.space,label:l})}
if(a==='block'){const r=prompt('Bloquer cet espace (tout accès refusé). Raison :','');if(r===null)return;await api('block',{space:s.space,blocked:true,reason:r})}
if(a==='unblock'){if(!confirm('Débloquer cet espace ?'))return;await api('block',{space:s.space,blocked:false})}
if(a==='wipe'){if(prompt('Effacer cette machine à sa prochaine connexion (données de CSM et conversations de ses sessions). Tape EFFACER pour confirmer.')!=='EFFACER')return;await api('wipe',{space:s.space,dev:b.dataset.dev})}
if(a==='wipeall'){if(prompt('Effacer TOUTES les machines de cet espace à leur prochaine connexion. Tape EFFACER TOUT pour confirmer.')!=='EFFACER TOUT')return;const online=confirm('Effacer aussi ses données en ligne (conversations, sessions, coffre chiffrés) ?');await api('wipe',{space:s.space,dev:'*',online})}
await load()}catch(err){alert(err.message)}};
$('#q').oninput=render;$('#out').onclick=async()=>{await api('logout',{});show(false)};
$('#login').onsubmit=async e=>{e.preventDefault();$('#err').textContent='';try{await api('login',{password:e.target.password.value,code:e.target.code.value});e.target.reset();await load()}catch(err){$('#err').textContent=err.message}};
${configured ? 'load();' : ''}
</script></body></html>`;
