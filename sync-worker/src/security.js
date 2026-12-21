// Sécurité (3.92) : ordinateur perdu ou volé.
// - Effacement à distance d'UNE machine : demandé depuis une autre machine de l'espace (POST /wipe { dev }) ou depuis
//   le backoffice. La machine visée reçoit 410 { wipe: true } à sa prochaine requête (toutes, /live compris) et
//   s'efface (données de CSM, conversations de ses sessions), puis le confirme (POST /wipe/done). Ses connexions
//   temps réel sont prévenues tout de suite (« wipe »). Les autres machines ne sont jamais touchées.
// - Espace bloqué (backoffice, ou par son utilisateur depuis la page Mon compte) : tout accès refusé (403 { blocked:
//   true, by }), salons compris. Machine coupée (3.94) : elle seule reçoit 403 { blocked, device }.
// - Page Mon compte (3.94, /compte) : l'utilisateur, avec son code de synchro, voit ses machines (version, dernière
//   connexion), coupe ou rétablit l'accès d'une machine, l'efface, bloque ou débloque son espace, voit l'activité.
// - Journal (csm_audit, 90 jours) et alertes (secret facultatif ALERT_WEBHOOK : webhook Discord ou Slack) : nouvelle
//   machine, connexions et échecs au backoffice, blocages, effacements.
// - Backoffice /admin : code TOTP à 6 chiffres (secret ADMIN_TOTP, base32), et mot de passe si le secret
//   ADMIN_PASSWORD_HASH (« pbkdf2$<itérations>$<sel hex>$<hash hex> ») est posé (3.93.4 : sans lui, TOTP seul) ;
//   session de 30 min (cookie HttpOnly, Secure, SameSite=Strict, signé) ; 5 échecs par 15 min et par adresse, 20 par heure en tout. Il voit les espaces (empreinte, machines vues,
//   place, activité), jamais leurs données (chiffrées par les apps). Sans ADMIN_TOTP : backoffice fermé.
//   Aussi (3.94) : couper une machine, place propre à un espace, journal, salons (fermer), espaces inactifs (effacer).
//   Mise en place : sync-worker/scripts/admin-setup.mjs.

import { ADMIN_PAGE } from './admin-page.js';
import { mirrorStatus } from './mirror.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const DEV = /^[0-9a-f]{12}$/;
const GDRIVE_PURGE_MAX = 3; // espaces branchés à Drive nettoyés par purge (budget de sous-requêtes)
const enc = new TextEncoder();
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array((h.match(/../g) || []).map(x => Number.parseInt(x, 16)));
export function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export const devOf = req => { const d = req.headers.get('x-csm-dev') || ''; return DEV.test(d) ? d : ''; };
const SPACE = /^[0-9a-f]{64}$|^[A-Za-z0-9_-]{16,128}$/;
const later = (ctx, p) => { const q = Promise.resolve(p).catch(() => { }); if (ctx?.waitUntil) ctx.waitUntil(q); return q; };
const ipOf = req => { const ip = req.headers.get('cf-connecting-ip') || ''; return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') + '::/64' : ip; };

// ---------------------------------------------------------------- journal et alertes (3.94)
// Journal : chaque action sensible (connexions au backoffice, blocages, effacements, place, salons), gardé 90 jours.
// Alertes : secret facultatif ALERT_WEBHOOK (adresse d'un webhook Discord ou Slack, ou toute adresse qui accepte un
// POST JSON { content, text }) ; sans lui, aucune alerte.
export function audit(env, ctx, req, actor, action, { space = '', dev = '', detail = '' } = {}) {
  const now = Date.now();
  const p = env.DB.prepare('INSERT INTO csm_audit (at, actor, ip, action, space, dev, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(now, actor, req ? ipOf(req) : '', action, space, dev, String(detail).slice(0, 300)).run()
    .then(() => Math.random() < 0.05 ? env.DB.prepare('DELETE FROM csm_audit WHERE at < ?').bind(now - 90 * 864e5).run() : null);
  return later(ctx, p);
}
export function alert(env, ctx, text) {
  const url = String(env.ALERT_WEBHOOK || '');
  if (!/^https:\/\//.test(url)) return Promise.resolve();
  const content = ('CSM · ' + text).slice(0, 1900);
  return later(ctx, fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, text: content }) }));
}
// nom lisible d'un espace pour les alertes : libellé de l'administrateur, sinon nom choisi dans CSM, sinon empreinte
async function spaceName(env, space) {
  const r = await env.DB.prepare(`SELECT (SELECT label FROM csm_admin_labels WHERE space = ?1) AS label,
    (SELECT name FROM csm_space_names WHERE space = ?1) AS user`).bind(space).first().catch(() => null);
  return r?.label || r?.user || space.slice(0, 12) + '…';
}
async function deviceName(env, space, dev) {
  const r = await env.DB.prepare(`SELECT COALESCE((SELECT label FROM csm_device_labels WHERE space = ?1 AND dev = ?2),
    (SELECT name FROM csm_devices WHERE space = ?1 AND dev = ?2)) AS name`).bind(space, dev).first().catch(() => null);
  return r?.name || dev;
}

// ---------------------------------------------------------------- contrôle de chaque requête authentifiée
// Ordre : effacement (la machine doit l'apprendre même si elle ou l'espace est bloqué), puis blocage de l'espace
// (sauf la page Mon compte, /account : l'utilisateur doit pouvoir y voir son état, effacer une machine, débloquer
// s'il a lui-même bloqué), puis blocage de la machine. Machine vue : notée (au plus une écriture toutes les 10 min,
// ou quand son nom ou sa version change) pour le backoffice et la page Mon compte ; une nouvelle machine est
// journalisée et signalée.
export async function gate(req, env, space, ctx) {
  const dev = devOf(req), path = new URL(req.url).pathname;
  if (path === '/wipe/done') return null; // confirmation d'effacement : toujours acceptée (espace bloqué compris)
  if (dev) {
    const w = await env.DB.prepare('SELECT at FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL').bind(space, dev).first();
    if (w) return json({ error: 'effacement de cette machine demandé', wipe: true, at: w.at }, 410);
  }
  const account = path === '/account' || path.startsWith('/account/');
  if (!account) {
    const b = await env.DB.prepare('SELECT reason, origin FROM csm_blocked WHERE space = ?').bind(space).first();
    if (b) return json({ error: b.origin === 'compte' ? 'espace bloqué depuis la page Mon compte' : 'espace bloqué par l’administrateur', blocked: true, by: b.origin, reason: b.reason }, 403);
  }
  if (dev) {
    const d = await env.DB.prepare('SELECT origin FROM csm_device_blocks WHERE space = ? AND dev = ?').bind(space, dev).first();
    if (d) return json({ error: d.origin === 'compte' ? 'accès de cette machine coupé depuis la page Mon compte' : 'accès de cette machine coupé par l’administrateur', blocked: true, device: true, by: d.origin }, 403);
    const name = (() => { try { return decodeURIComponent(req.headers.get('x-csm-machine') || '').slice(0, 80); } catch { return ''; } })();
    const ver = /^\d+\.\d+\.\d+[\w.+-]{0,20}$/.test(req.headers.get('x-csm-version') || '') ? req.headers.get('x-csm-version') : '';
    const now = Date.now();
    void later(ctx, (async () => {
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO csm_devices (space, dev, name, seen, ver) VALUES (?, ?, ?, ?, ?)').bind(space, dev, name, now, ver).run();
      if (ins.meta?.changes) {
        const others = await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_devices WHERE space = ? AND dev <> ?').bind(space, dev).first();
        await audit(env, null, req, 'machine', 'nouvelle machine', { space, dev, detail: name });
        if (others?.n) {
          await alert(env, null, `nouvelle machine « ${name || dev} » dans l'espace « ${await spaceName(env, space)} » (${others.n + 1} machines)`);
          // 3.95 : les autres machines connectées de l'espace la signalent dans CSM
          if (env.HUB) await env.HUB.get(env.HUB.idFromName(space)).fetch(`https://hub/newdev?dev=${dev}&name=${encodeURIComponent(name)}`).catch(() => { });
        }
        return;
      }
      await env.DB.prepare(`UPDATE csm_devices SET name = CASE WHEN ?3 <> '' THEN ?3 ELSE name END, seen = ?4, ver = CASE WHEN ?5 <> '' THEN ?5 ELSE ver END
        WHERE space = ?1 AND dev = ?2 AND (seen < ?4 - 600000 OR (?3 <> '' AND name <> ?3) OR (?5 <> '' AND ver <> ?5))`).bind(space, dev, name, now, ver).run();
    })());
  }
  const user = (() => { try { return decodeURIComponent(req.headers.get('x-csm-user') || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60); } catch { return ''; } })();
  if (user) {
    // nom choisi dans CSM : écrit seulement s'il change, ou au plus toutes les 10 min (date de dernière vue)
    const p = env.DB.prepare(`INSERT INTO csm_space_names (space, name, seen) VALUES (?1, ?2, ?3)
      ON CONFLICT(space) DO UPDATE SET name = ?2, seen = ?3 WHERE name <> ?2 OR seen < ?3 - 600000`)
      .bind(space, user, Date.now()).run().catch(() => { });
    if (ctx?.waitUntil) ctx.waitUntil(p);
  }
  return null;
}

// ---------------------------------------------------------------- blocages (3.94 : espace entier ou une machine)
// origin « admin » (backoffice) ou « compte » (page Mon compte) : un blocage de l'administrateur l'emporte et ne se
// lève que depuis le backoffice. Les connexions temps réel de l'espace sont prévenues : elles refont une requête
// et reçoivent 403.
const kick = (env, space) => env.HUB ? env.HUB.get(env.HUB.idFromName(space)).fetch('https://hub/wipe?dev=blocked').catch(() => { }) : null;
const KEEP_ADMIN = `origin = CASE WHEN excluded.origin = 'admin' OR origin = 'admin' THEN 'admin' ELSE excluded.origin END`;
export async function setSpaceBlock(env, space, blocked, origin, reason = '') {
  if (!blocked) {
    const r = await env.DB.prepare(`DELETE FROM csm_blocked WHERE space = ? AND (? = 'admin' OR origin = ?)`).bind(space, origin, origin).run();
    return r.meta?.changes > 0 || !(await env.DB.prepare('SELECT 1 FROM csm_blocked WHERE space = ?').bind(space).first());
  }
  await env.DB.prepare(`INSERT INTO csm_blocked (space, at, reason, origin) VALUES (?, ?, ?, ?)
    ON CONFLICT(space) DO UPDATE SET reason = excluded.reason, ${KEEP_ADMIN}`).bind(space, Date.now(), String(reason).slice(0, 200), origin).run();
  await kick(env, space);
  return true;
}
export async function setDeviceBlock(env, space, dev, blocked, origin, reason = '') {
  if (!blocked) {
    const r = await env.DB.prepare(`DELETE FROM csm_device_blocks WHERE space = ? AND dev = ? AND (? = 'admin' OR origin = ?)`).bind(space, dev, origin, origin).run();
    return r.meta?.changes > 0 || !(await env.DB.prepare('SELECT 1 FROM csm_device_blocks WHERE space = ? AND dev = ?').bind(space, dev).first());
  }
  await env.DB.prepare(`INSERT INTO csm_device_blocks (space, dev, at, origin, reason) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(space, dev) DO UPDATE SET reason = excluded.reason, ${KEEP_ADMIN}`).bind(space, dev, Date.now(), origin, String(reason).slice(0, 200)).run();
  await kick(env, space);
  return true;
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
export async function wipeRoutes(req, env, url, space, ctx) {
  const m = url.pathname.match(/^\/wipe(?:\/([0-9a-f]{12}|done))?$/);
  if (!m) return null;
  if (m[1] === 'done') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    const dev = devOf(req); if (!dev) return json({ error: 'machine inconnue' }, 400);
    const name = await deviceName(env, space, dev);
    await env.DB.prepare('UPDATE csm_wipes SET done = ? WHERE space = ? AND dev = ?').bind(Date.now(), space, dev).run();
    await env.DB.prepare('DELETE FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev).run();
    void audit(env, ctx, req, 'machine', 'effacement confirmé', { space, dev, detail: name });
    return json({ ok: true });
  }
  if (m[1]) {
    if (req.method !== 'DELETE') return json({ error: 'method not allowed' }, 405);
    await env.DB.prepare('DELETE FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL').bind(space, m[1]).run();
    void audit(env, ctx, req, 'machine', 'effacement annulé', { space, dev: m[1] });
    return json({ ok: true });
  }
  if (req.method === 'GET') {
    const { results: devices } = await env.DB.prepare(`SELECT d.dev, COALESCE(l.label, d.name) AS name, d.seen, d.ver FROM csm_devices d
      LEFT JOIN csm_device_labels l ON l.space = d.space AND l.dev = d.dev WHERE d.space = ? ORDER BY d.seen DESC`).bind(space).all();
    const { results: wipes } = await env.DB.prepare('SELECT dev, at, origin, done FROM csm_wipes WHERE space = ? ORDER BY at DESC').bind(space).all();
    return json({ devices, wipes });
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const { dev } = await req.json().catch(() => ({}));
  if (!DEV.test(String(dev || ''))) return json({ error: 'machine invalide' }, 400);
  if (dev === devOf(req)) return json({ error: 'pour cette machine-ci, utilise « Tout effacer » dans ses réglages' }, 400);
  await requestWipe(env, space, dev, 'machine');
  const name = await deviceName(env, space, dev);
  void audit(env, ctx, req, 'machine', 'effacement demandé', { space, dev, detail: name });
  void alert(env, ctx, `effacement de « ${name} » demandé depuis une autre machine de l'espace « ${await spaceName(env, space)} »`);
  return json({ ok: true });
}

// ---------------------------------------------------------------- page Mon compte (3.94, complétée en 3.95)
// Chaque utilisateur gère son espace depuis un navigateur (/compte) avec son code de synchro : la page en tire la
// clé d'accès comme l'app (le code ne quitte jamais le navigateur) et appelle ces routes, avec la même autorisation
// qu'une machine de l'espace. Un espace bloqué y reste accessible (voir son état, effacer ou couper une machine,
// débloquer s'il l'a bloqué lui-même) ; un blocage de l'administrateur ne se lève pas d'ici.
// GET  /account : état (machines, place par catégorie, liens d'accès web, activité, dernière version connue) ;
//      mirror { on, since } si la copie Google Drive est configurée (jamais de jeton, de compte ni de dossier)
// GET  /account/log : activité complète (export, 1000 lignes) ; GET /account/salons : mes salons (à la demande)
// POST /account/block { blocked } ; /account/device { dev, blocked } ; /account/wipe { dev, cancel } ;
//      /account/device-name { dev, name } ; /account/forget { dev } ; /account/web { w } (révoquer un lien) ;
//      /account/salon-close { id } ; /account/delete-space { confirm: 'SUPPRIMER' }
const ACCOUNT_SALONS = 20; // une requête à chaque salon (limite de sous-requêtes d'un Worker gratuit : 50)
export async function accountRoutes(req, env, url, space, ctx, { spaceLimit, usageParts, revokeWeb, clearSpace } = {}) {
  const sec = { 'cache-control': 'no-store' };
  if (req.method === 'GET') {
    if (url.pathname === '/account') {
      const [devices, wipes, blocks, info, log, webs, vers, salons] = await env.DB.batch([
        env.DB.prepare(`SELECT d.dev, d.name, d.seen, d.ver, l.label FROM csm_devices d LEFT JOIN csm_device_labels l ON l.space = d.space AND l.dev = d.dev
          WHERE d.space = ? ORDER BY d.seen DESC`).bind(space),
        env.DB.prepare('SELECT dev, at, origin, done FROM csm_wipes WHERE space = ? ORDER BY at DESC').bind(space),
        env.DB.prepare('SELECT dev, at, origin FROM csm_device_blocks WHERE space = ?').bind(space),
        env.DB.prepare(`SELECT (SELECT bytes FROM csm_usage WHERE space = ?1) AS bytes,
          (SELECT COUNT(*) FROM csm_sessions WHERE space = ?1 AND deleted = 0) AS sessions,
          (SELECT name FROM csm_space_names WHERE space = ?1) AS user,
          (SELECT origin FROM csm_blocked WHERE space = ?1) AS blockedBy,
          (SELECT at FROM csm_blocked WHERE space = ?1) AS blockedAt`).bind(space),
        // activité de l'espace (sans les libellés privés de l'administrateur ni les adresses)
        env.DB.prepare(`SELECT at, actor, action, dev, detail FROM csm_audit WHERE space = ? AND action <> 'libellé' ORDER BY id DESC LIMIT 50`).bind(space),
        env.DB.prepare('SELECT w, dev, updatedAt, fails, failAt FROM csm_web WHERE space = ? ORDER BY updatedAt DESC').bind(space),
        // versions vues sur le serveur : la plus récente sert de repère « à mettre à jour »
        env.DB.prepare(`SELECT DISTINCT ver FROM csm_devices WHERE ver <> '' LIMIT 200`),
        env.DB.prepare('SELECT COUNT(*) AS n FROM csm_salons WHERE space = ?').bind(space),
      ]);
      const i = info.results[0] || {};
      // copie Google Drive (liste blanche) : { on, state ok | late | broken, late, since, at }
      const mirror = await mirrorStatus(env, space); // undefined si Drive n'est pas configuré
      return json({
        user: i.user || '', bytes: i.bytes || 0, max: spaceLimit ? await spaceLimit(env, space) : null, sessions: i.sessions || 0,
        parts: usageParts ? await usageParts(env, space) : {},
        blocked: i.blockedBy ? { by: i.blockedBy, at: i.blockedAt } : null,
        devices: devices.results, wipes: wipes.results, deviceBlocks: blocks.results,
        web: webs.results.map(r => ({ w: r.w, dev: r.dev, updatedAt: r.updatedAt, failsRecent: r.failAt > Date.now() - 3600e3 ? r.fails : 0 })),
        latest: vers.results.reduce((v, r) => newer(r.ver, v) ? r.ver : v, ''),
        salons: salons.results[0]?.n || 0,
        log: log.results.map(r => ({ ...r, detail: r.actor === 'admin' ? '' : r.detail })),
        mirror,
      }, 200, sec);
    }
    if (url.pathname === '/account/log') {
      const { results } = await env.DB.prepare(`SELECT at, actor, action, dev, detail FROM csm_audit WHERE space = ? AND action <> 'libellé' ORDER BY id DESC LIMIT 1000`).bind(space).all();
      return json({ items: results.map(r => ({ ...r, detail: r.actor === 'admin' ? '' : r.detail })) }, 200, sec);
    }
    if (url.pathname === '/account/salons') {
      const { results } = await env.DB.prepare('SELECT id, at FROM csm_salons WHERE space = ? ORDER BY at DESC LIMIT ?').bind(space, ACCOUNT_SALONS).all();
      const stats = env.SALON ? await Promise.all(results.map(r => env.SALON.get(env.SALON.idFromName(r.id)).fetch('https://salon/stats?sid=' + r.id).then(x => x.json()).catch(() => ({})))) : [];
      return json({ salons: results.map((r, k) => ({ ...r, ...(stats[k] || {}) })) }, 200, sec);
    }
    return json({ error: 'not found' }, 404, sec);
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, sec);
  const b = await req.json().catch(() => ({}));
  const who = await spaceName(env, space);
  if (url.pathname === '/account/block') {
    if (b.blocked) {
      await setSpaceBlock(env, space, true, 'compte', 'depuis la page Mon compte');
      void audit(env, ctx, req, 'compte', 'espace bloqué', { space });
      void alert(env, ctx, `espace « ${who} » bloqué par son utilisateur (page Mon compte)`);
      return json({ ok: true }, 200, sec);
    }
    if (!(await setSpaceBlock(env, space, false, 'compte'))) return json({ error: 'espace bloqué par l’administrateur : lui seul peut le débloquer' }, 403, sec);
    void audit(env, ctx, req, 'compte', 'espace débloqué', { space });
    void alert(env, ctx, `espace « ${who} » débloqué par son utilisateur (page Mon compte)`);
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/web') {
    const w = String(b.w || '');
    if (!/^[0-9a-f]{32}$/.test(w) || !revokeWeb) return json({ error: 'lien invalide' }, 400, sec);
    if (!(await revokeWeb(env, space, w))) return json({ error: 'lien inconnu' }, 404, sec);
    void audit(env, ctx, req, 'compte', 'accès web révoqué', { space, detail: w.slice(0, 8) });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/salon-close') {
    const id = String(b.id || '');
    const mine = /^[0-9a-f]{32}$/.test(id) && await env.DB.prepare('SELECT 1 FROM csm_salons WHERE id = ? AND space = ?').bind(id, space).first();
    if (!mine || !env.SALON) return json({ error: 'salon inconnu' }, 404, sec);
    await env.SALON.get(env.SALON.idFromName(id)).fetch('https://salon/admin-close?sid=' + id, { method: 'POST' });
    void audit(env, ctx, req, 'compte', 'salon fermé', { space, detail: id.slice(0, 8) });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/delete-space') {
    // tout l'espace : données en ligne et accès ; les machines reçoivent ensuite « code refusé »
    if (b.confirm !== 'SUPPRIMER' || !clearSpace) return json({ error: 'confirmation manquante' }, 400, sec);
    await audit(env, null, req, 'compte', 'espace supprimé', { space, detail: who });
    void alert(env, ctx, `espace « ${who} » supprimé par son utilisateur (page Mon compte)`);
    await clearSpace(env, space, { keepAccess: false, ctx });
    await env.DB.batch(['csm_devices', 'csm_wipes', 'csm_blocked', 'csm_device_blocks', 'csm_device_labels', 'csm_space_names', 'csm_admin_labels', 'csm_quota']
      .map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space)));
    await kick(env, space);
    return json({ ok: true }, 200, sec);
  }
  const dev = String(b.dev || '');
  if (!DEV.test(dev)) return json({ error: 'machine invalide' }, 400, sec);
  const name = await deviceName(env, space, dev);
  if (url.pathname === '/account/device') {
    if (!b.blocked && !(await setDeviceBlock(env, space, dev, false, 'compte'))) return json({ error: 'accès coupé par l’administrateur : lui seul peut le rétablir' }, 403, sec);
    if (b.blocked) await setDeviceBlock(env, space, dev, true, 'compte', 'depuis la page Mon compte');
    void audit(env, ctx, req, 'compte', b.blocked ? 'machine coupée' : 'machine rétablie', { space, dev, detail: name });
    void alert(env, ctx, `« ${name} » ${b.blocked ? 'coupée' : 'rétablie'} par l'utilisateur de l'espace « ${who} » (page Mon compte)`);
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/wipe') {
    if (b.cancel) {
      await env.DB.prepare('DELETE FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL').bind(space, dev).run();
      void audit(env, ctx, req, 'compte', 'effacement annulé', { space, dev, detail: name });
      return json({ ok: true }, 200, sec);
    }
    await requestWipe(env, space, dev, 'compte');
    void audit(env, ctx, req, 'compte', 'effacement demandé', { space, dev, detail: name });
    void alert(env, ctx, `effacement de « ${name} » demandé par l'utilisateur de l'espace « ${who} » (page Mon compte)`);
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/device-name') {
    const label = String(b.name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
    if (label) await env.DB.prepare('INSERT INTO csm_device_labels (space, dev, label) VALUES (?, ?, ?) ON CONFLICT(space, dev) DO UPDATE SET label = excluded.label').bind(space, dev, label).run();
    else await env.DB.prepare('DELETE FROM csm_device_labels WHERE space = ? AND dev = ?').bind(space, dev).run();
    void audit(env, ctx, req, 'compte', 'machine renommée', { space, dev, detail: label || 'nom d’origine' });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/forget') {
    // retirée de la liste (ancienne machine) ; un accès coupé reste coupé. Si elle se reconnecte, elle réapparaît.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev),
      env.DB.prepare('DELETE FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NOT NULL').bind(space, dev),
      env.DB.prepare('DELETE FROM csm_device_labels WHERE space = ? AND dev = ?').bind(space, dev),
    ]);
    void audit(env, ctx, req, 'compte', 'machine retirée de la liste', { space, dev, detail: name });
    return json({ ok: true }, 200, sec);
  }
  return json({ error: 'not found' }, 404, sec);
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
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(Number.parseInt(bits.slice(i, i + 8), 2));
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

// dernière activité connue d'un espace (machines vues, nom envoyé par l'app, morceaux reçus, sessions modifiées,
// création) : les apps d'avant la 3.92 n'envoient pas d'identifiant de machine, d'où les autres traces
const LAST_ACTIVITY = `MAX(s.createdAt,
  COALESCE((SELECT MAX(seen) FROM csm_devices d WHERE d.space = s.space), 0),
  COALESCE((SELECT seen FROM csm_space_names n WHERE n.space = s.space), 0),
  COALESCE((SELECT MAX(at) FROM csm_parts p WHERE p.space = s.space), 0),
  COALESCE((SELECT MAX(updatedAt) FROM csm_sessions x WHERE x.space = s.space), 0))`;
const SALONS_SHOWN = 40; // une requête à chaque salon (limite de sous-requêtes d'un Worker gratuit : 50)

export async function adminRoutes(req, env, url, { clearSpace, spaceLimit, defaultLimit, ctx } = {}) {
  if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) return null; // /admina… : page inexistante (404)
  const configured = !!env.ADMIN_TOTP, withPassword = !!env.ADMIN_PASSWORD_HASH;
  const sec = { 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };
  if (url.pathname === '/admin' || url.pathname === '/admin/') {
    return new Response(ADMIN_PAGE(configured, withPassword), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'", ...sec } });
  }
  if (!configured) return json({ error: 'backoffice non configuré (secret ADMIN_TOTP)' }, 503, sec);
  if (url.pathname === '/admin/api/login') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, sec);
    const now = Date.now(), ip = ipOf(req);
    await env.DB.prepare('DELETE FROM csm_admin_tries WHERE at < ?').bind(now - 3600e3).run();
    const t = await env.DB.prepare('SELECT SUM(ip = ? AND at > ?) AS mine, COUNT(*) AS total FROM csm_admin_tries').bind(ip, now - 900e3).first();
    if ((t.mine || 0) >= 5 || (t.total || 0) >= 20) return json({ error: 'trop d’essais : réessaie plus tard' }, 429, sec);
    const { password, code, remember } = await req.json().catch(() => ({}));
    const ok = (!withPassword || (await pbkdf2Check(password, env.ADMIN_PASSWORD_HASH))) && (await totpCheck(env.ADMIN_TOTP, code));
    if (!ok) {
      await env.DB.prepare('INSERT INTO csm_admin_tries (ip, at) VALUES (?, ?)').bind(ip, now).run();
      void audit(env, ctx, req, 'admin', 'échec de connexion');
      // alerte une fois, quand l'adresse atteint la limite d'essais (ou le serveur la limite globale)
      if ((t.mine || 0) + 1 === 5 || (t.total || 0) + 1 === 20) void alert(env, ctx, `backoffice : ${(t.total || 0) + 1 === 20 ? '20 échecs de connexion en un quart d’heure (toutes adresses)' : '5 échecs de connexion depuis ' + ip} ; connexions suspendues un quart d’heure`);
      return json({ error: 'mot de passe ou code incorrect' }, 401, sec);
    }
    void audit(env, ctx, req, 'admin', 'connexion');
    void alert(env, ctx, `connexion au backoffice depuis ${ip || 'une adresse inconnue'}`);
    // « rester connecté » : 30 jours au lieu de 30 minutes (cookie HttpOnly signé, déconnexion possible à tout moment)
    const life = remember === true ? 30 * 86400 : 1800, exp = now + life * 1000;
    return json({ ok: true, exp }, 200, { ...sec, 'set-cookie': `csm_admin=${await signSession(env, exp)}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${life}` });
  }
  if (url.pathname === '/admin/api/logout') return json({ ok: true }, 200, { ...sec, 'set-cookie': 'csm_admin=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
  if (!(await adminOk(req, env))) return json({ error: 'connexion requise' }, 401, sec);
  const log = (action, o) => audit(env, ctx, req, 'admin', action, o);

  // ---- lectures (GET)
  if (req.method === 'GET') {
    if (url.pathname === '/admin/api/spaces') {
      const { results } = await env.DB.prepare(`SELECT s.space, s.createdAt,
          (SELECT bytes FROM csm_usage u WHERE u.space = s.space) AS bytes,
          (SELECT COUNT(*) FROM csm_sessions x WHERE x.space = s.space AND x.deleted = 0) AS sessions,
          (SELECT MAX(seen) FROM csm_devices d WHERE d.space = s.space) AS seen,
          (SELECT reason FROM csm_blocked b WHERE b.space = s.space) AS blocked,
          (SELECT origin FROM csm_blocked b WHERE b.space = s.space) AS blockedBy,
          (SELECT bytes FROM csm_quota q WHERE q.space = s.space) AS quota,
          (SELECT label FROM csm_admin_labels l WHERE l.space = s.space) AS label,
          (SELECT name FROM csm_space_names n WHERE n.space = s.space) AS user
        FROM csm_spaces s ORDER BY seen DESC NULLS LAST, s.createdAt DESC LIMIT 500`).all();
      const { results: devices } = await env.DB.prepare(`SELECT d.space, d.dev, COALESCE(l.label, d.name) AS name, d.seen, d.ver FROM csm_devices d
        LEFT JOIN csm_device_labels l ON l.space = d.space AND l.dev = d.dev ORDER BY d.seen DESC LIMIT 2000`).all();
      const { results: wipes } = await env.DB.prepare('SELECT space, dev, at, origin, done FROM csm_wipes ORDER BY at DESC LIMIT 2000').all();
      const { results: blocks } = await env.DB.prepare('SELECT space, dev, at, origin, reason FROM csm_device_blocks LIMIT 2000').all();
      const of = (rows, s) => rows.filter(r => r.space === s.space);
      return json({
        defaultMax: defaultLimit ? defaultLimit(env) : null,
        latest: devices.reduce((v, d) => newer(d.ver, v) ? d.ver : v, ''),
        spaces: results.map(s => ({ ...s, devices: of(devices, s), wipes: of(wipes, s), deviceBlocks: of(blocks, s) })),
      }, 200, sec);
    }
    if (url.pathname === '/admin/api/audit') {
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      const { results } = await env.DB.prepare('SELECT id, at, actor, ip, action, space, dev, detail FROM csm_audit WHERE id < ? ORDER BY id DESC LIMIT 200').bind(before).all();
      return json({ items: results }, 200, sec);
    }
    if (url.pathname === '/admin/api/salons') {
      if (!env.SALON) return json({ salons: [], total: 0 }, 200, sec);
      const { results } = await env.DB.prepare(`SELECT c.id, c.space, c.at, (SELECT label FROM csm_admin_labels l WHERE l.space = c.space) AS label,
        (SELECT name FROM csm_space_names n WHERE n.space = c.space) AS user FROM csm_salons c ORDER BY c.at DESC LIMIT ?`).bind(SALONS_SHOWN).all();
      const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_salons').first()).n;
      const stats = await Promise.all(results.map(r => env.SALON.get(env.SALON.idFromName(r.id)).fetch('https://salon/stats?sid=' + r.id).then(x => x.json()).catch(() => ({}))));
      return json({ total, salons: results.map((r, i) => ({ ...r, ...stats[i] })) }, 200, sec);
    }
    if (url.pathname === '/admin/api/inactive') {
      const days = Math.min(3650, Math.max(30, Number(url.searchParams.get('days')) || 180));
      const { results } = await env.DB.prepare(`SELECT * FROM (SELECT s.space, s.createdAt, ${LAST_ACTIVITY} AS last,
          (SELECT bytes FROM csm_usage u WHERE u.space = s.space) AS bytes,
          (SELECT label FROM csm_admin_labels l WHERE l.space = s.space) AS label,
          (SELECT name FROM csm_space_names n WHERE n.space = s.space) AS user
        FROM csm_spaces s) WHERE last < ? ORDER BY last LIMIT 200`).bind(Date.now() - days * 864e5).all();
      return json({ days, spaces: results }, 200, sec);
    }
    return json({ error: 'not found' }, 404, sec);
  }
  // ---- actions : jamais de GET (le cookie SameSite=Strict et la méthode POST écartent les requêtes forgées)
  if (req.method !== 'POST') return json({ error: 'not found' }, 404, sec);
  const b = await req.json().catch(() => ({}));
  if (url.pathname === '/admin/api/salon-close') {
    const id = String(b.id || '');
    if (!/^[0-9a-f]{32}$/.test(id) || !env.SALON) return json({ error: 'salon invalide' }, 400, sec);
    await env.SALON.get(env.SALON.idFromName(id)).fetch('https://salon/admin-close?sid=' + id, { method: 'POST' });
    void log('salon fermé', { detail: id });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/admin/api/purge') {
    // espaces inactifs effacés entièrement (accès compris) ; chacun revérifié inactif au moment de l'effacer
    const days = Math.min(3650, Math.max(30, Number(b.days) || 180));
    const list = (Array.isArray(b.spaces) ? b.spaces : []).map(String).filter(s => SPACE.test(s)).slice(0, 50);
    // ADV-4 : nettoyage Google (corbeille, révocation : 4 sous-requêtes au plus) borné à GDRIVE_PURGE_MAX espaces
    // branchés par appel ; les suivants restent dans la liste (more), effacés au clic suivant
    let done = 0, gd = 0, more = false;
    for (const space of list) {
      const r = await env.DB.prepare(`SELECT ${LAST_ACTIVITY} AS last, EXISTS (SELECT 1 FROM csm_gdrive g WHERE g.space = s.space AND g.tok IS NOT NULL) AS gd FROM csm_spaces s WHERE s.space = ?`).bind(space).first()
        .catch(() => env.DB.prepare(`SELECT ${LAST_ACTIVITY} AS last, 0 AS gd FROM csm_spaces s WHERE s.space = ?`).bind(space).first());
      if (!r || r.last >= Date.now() - days * 864e5) continue;
      if (r.gd && ++gd > GDRIVE_PURGE_MAX) { more = true; continue; }
      const who = await spaceName(env, space);
      await clearSpace(env, space, { keepAccess: false, ctx });
      await env.DB.batch(['csm_devices', 'csm_wipes', 'csm_blocked', 'csm_device_blocks', 'csm_device_labels', 'csm_space_names', 'csm_admin_labels', 'csm_quota']
        .map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space)));
      void log('espace inactif effacé', { space, detail: `${who} (inactif depuis plus de ${days} jours)` });
      done++;
    }
    return json({ ok: true, deleted: done, more }, 200, sec);
  }
  const space = String(b.space || '');
  if (!SPACE.test(space)) return json({ error: 'espace invalide' }, 400, sec);
  if (url.pathname === '/admin/api/block') {
    await setSpaceBlock(env, space, !!b.blocked, 'admin', b.reason || '');
    void log(b.blocked ? 'espace bloqué' : 'espace débloqué', { space, detail: b.blocked ? String(b.reason || '') : '' });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/admin/api/device') {
    const dev = String(b.dev || '');
    if (!DEV.test(dev)) return json({ error: 'machine invalide' }, 400, sec);
    await setDeviceBlock(env, space, dev, !!b.blocked, 'admin', b.reason || '');
    void log(b.blocked ? 'machine coupée' : 'machine rétablie', { space, dev, detail: await deviceName(env, space, dev) });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/admin/api/quota') {
    const mb = Number(b.mb);
    if (b.mb == null || b.mb === '' || !mb) await env.DB.prepare('DELETE FROM csm_quota WHERE space = ?').bind(space).run();
    else if (!(mb >= 1 && mb <= 10240)) return json({ error: 'place invalide (1 Mo à 10 Go)' }, 400, sec);
    else await env.DB.prepare('INSERT INTO csm_quota (space, bytes) VALUES (?, ?) ON CONFLICT(space) DO UPDATE SET bytes = excluded.bytes').bind(space, Math.round(mb * 1048576)).run();
    void log('place maximale', { space, detail: mb ? `${mb} Mo` : 'par défaut' });
    return json({ ok: true, max: spaceLimit ? await spaceLimit(env, space) : null }, 200, sec);
  }
  if (url.pathname === '/admin/api/wipe') {
    const devs = b.dev === '*'
      ? (await env.DB.prepare('SELECT dev FROM csm_devices WHERE space = ?').bind(space).all()).results.map(r => r.dev)
      : [String(b.dev || '')];
    if (!devs.length || devs.some(d => !DEV.test(d))) return json({ error: 'machine invalide' }, 400, sec);
    for (const d of devs) await requestWipe(env, space, d, 'admin');
    // tout l'espace : données en ligne effacées aussi (l'accès reste, pour que chaque machine reçoive son ordre)
    if (b.dev === '*' && b.online && clearSpace) await clearSpace(env, space, { keepAccess: true, ctx });
    void log(b.dev === '*' ? 'effacement de toutes les machines' : 'effacement demandé', { space, dev: b.dev === '*' ? '' : devs[0], detail: b.dev === '*' ? `${devs.length} machine(s)${b.online ? ', données en ligne comprises' : ''}` : await deviceName(env, space, devs[0]) });
    return json({ ok: true, devices: devs.length }, 200, sec);
  }
  if (url.pathname === '/admin/api/label') {
    const label = String(b.label || '').trim().slice(0, 80);
    if (label) await env.DB.prepare('INSERT INTO csm_admin_labels (space, label) VALUES (?, ?) ON CONFLICT(space) DO UPDATE SET label = excluded.label').bind(space, label).run();
    else await env.DB.prepare('DELETE FROM csm_admin_labels WHERE space = ?').bind(space).run();
    void log('libellé', { space, detail: label });
    return json({ ok: true }, 200, sec);
  }
  return json({ error: 'not found' }, 404, sec);
}

// versions « 3.94.0 » comparées nombre par nombre
function newer(a, b) {
  const x = String(a || '').split(/[.+-]/).map(Number), y = String(b || '').split(/[.+-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
