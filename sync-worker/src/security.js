// Sécurité (3.92) : ordinateur perdu ou volé.
// - Effacement à distance d'UNE machine : demandé depuis une autre machine de l'espace (POST /wipe { dev }) ou depuis
//   le backoffice. La machine visée reçoit 410 { wipe: true } à sa prochaine requête (toutes, /live compris) et
//   s'efface (données de CSM, conversations de ses sessions), puis le déclare (POST /wipe/done) ; elle reste ensuite refusée.
//   3.130 : un ordre signé par le titulaire (clé tirée du code de synchro, que ce serveur n'a pas) efface tout, dossier partagé,
//   compte Claude et application compris ; celui de l'administrateur, jamais signé, les données de Kalyxo seulement. La machine
//   dépose l'empreinte d'une preuve, puis rend compte avec elle, une seule fois, sans clé d'accès (POST /wipe/report).
//   Ses connexions (temps réel, relais) sont fermées tout de suite. Les autres machines ne sont jamais effacées.
//   Identité des machines, anciennes versions, approbations : src/devices.js.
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
//   3.128 : essais comptés avant la vérification et dans la durée, code à usage unique, session retirée de la base à la
//   déconnexion, navigateur déjà connu jamais bloqué par les échecs des autres. Un mot de passe reste conseillé.
//   Aussi (3.94) : couper une machine, place propre à un espace, journal, salons (fermer), espaces inactifs (effacer).
//   Mise en place : sync-worker/scripts/admin-setup.mjs.

import { ADMIN_PAGE } from './admin-page.js';
import { mirrorStatus } from './mirror.js';
import { ipOf, jsonBody, count, plain } from './limits.js';
import { WIPE_FAILS } from './wipe-labels.js';
import { DEV, devOf, identify, mayLoosen, LOOSEN, ALONE, ALONE_BLOCK, isAlone, approveDevice, APPROVE, refuseDevice, mayAct, shortCode, cutSockets, dropBrowsers, whoIs, full } from './devices.js';
import { listBilling, billingCode, offerInfo, attachCode, billingOn, overUntil } from './billing.js';
import { ownerEntry, takeTicket, entryReady, entryOnly, entryUsable, linkSession, sessionStands, forgetBrowsers, isOwnerSpace, trustedBrowser } from './owner-entry.js';
import { approveReady } from './approve.js';
import { policy, overStop, isOwner as signupOwner, signupState, accountsState, listInvitations, goneAccounts, adminSignup, modeOf, planOf, SLOT_USED, contactOf } from './signup.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const GDRIVE_PURGE_MAX = 3; // espaces branchés à Drive nettoyés par purge (budget de sous-requêtes)
const enc = new TextEncoder();
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array((h.match(/../g) || []).map(x => Number.parseInt(x, 16)));
export function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export { devOf, ipOf };
export const sha256 = async v => hex(await crypto.subtle.digest('SHA-256', enc.encode(v)));
const SPACE = /^[0-9a-f]{64}$|^[A-Za-z0-9_-]{16,128}$/;
const later = (ctx, p) => { const q = Promise.resolve(p).catch(() => { }); if (ctx?.waitUntil) ctx.waitUntil(q); return q; };

// ---------------------------------------------------------------- journal et alertes (3.94)
// Journal : chaque action sensible (connexions au backoffice, blocages, effacements, place, salons), gardé 90 jours.
// Alertes : secret facultatif ALERT_WEBHOOK (adresse d'un webhook Discord ou Slack, ou toute adresse qui accepte un
// POST JSON { content, text }), ou d'un sujet ntfy (hôte « ntfy.… », ou ALERT_FORMAT=ntfy : texte simple) ; sans lui, aucune alerte.
export function audit(env, ctx, req, actor, action, { space = '', dev = '', detail = '' } = {}) {
  const now = Date.now();
  const p = env.DB.prepare('INSERT INTO csm_audit (at, actor, ip, action, space, dev, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(now, actor, req ? ipOf(req) : '', action, space, dev, String(detail).slice(0, 300)).run()
    .then(() => Math.random() < 0.05 ? env.DB.prepare('DELETE FROM csm_audit WHERE at < ?').bind(now - 90 * 864e5).run() : null);
  return later(ctx, p);
}
// space : alerte due à un espace, au plus ALERTS_PER_HOUR par heure pour chacun (un espace ne noie ni les autres ni les
// connexions au backoffice, hors de cette borne). Les noms passent par plain() (src/limits.js) ; aucune mention Discord
const ALERTS_PER_HOUR = 20;
export function alert(env, ctx, text, space = '') {
  const url = String(env.ALERT_WEBHOOK || '');
  if (!/^https:\/\//.test(url)) return Promise.resolve();
  return later(ctx, (async () => {
    const n = space ? await count(env, 'alerte:' + space, 3600e3) : 0;
    if (n > ALERTS_PER_HOUR) return;
    const content = ('Kalyxo · ' + text + (n === ALERTS_PER_HOUR ? ' (alertes suivantes de cet espace tues pendant une heure : voir le journal)' : '')).slice(0, 1900);
    const ntfy = env.ALERT_FORMAT === 'ntfy' || /^https:\/\/ntfy\./.test(url);
    const r = await fetch(url, ntfy ? { method: 'POST', headers: { title: 'Kalyxo' }, body: content.replace(/^Kalyxo · /, '') }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, text: content, allowed_mentions: { parse: [] } }) });
    if (!r.ok) console.error('alerte refusée par le webhook : HTTP ' + r.status);
  })());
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
const blockedReply = b => json({ error: b.blockedBy === 'compte' ? 'espace bloqué depuis la page Mon compte' : 'espace bloqué par l’administrateur', blocked: true, by: b.blockedBy, reason: b.reason }, 403);
// espace bloqué ? → 403, sinon null (accès sans machine : jeton de la mémoire, application connectée, lien web)
export async function blockedStop(env, space) {
  const b = await env.DB.prepare('SELECT origin AS blockedBy, reason FROM csm_blocked WHERE space = ?').bind(space).first();
  return b ? blockedReply(b) : overStop(env, space);
}
export async function gate(req, env, space, ctx) {
  const dev = devOf(req), path = new URL(req.url).pathname;
  const stop = await identify(req, env, space, { account: path === '/account' || path.startsWith('/account/'), blocked: blockedReply, ctx });
  if (stop || path === '/wipe/done') return stop;
  // demande de clé, création ou suppression de l'espace : la machine est notée à sa requête suivante, une fois reconnue
  // (la page Mon compte s'ouvre au code seul : elle ne fait connaître aucune machine)
  const page = path === '/account' || path.startsWith('/account/');
  if (dev && !['/device', '/spaces', '/space'].includes(path) && (!page || whoIs(req).verified)) {
    const name = (() => { try { return decodeURIComponent(req.headers.get('x-csm-machine') || '').slice(0, 80); } catch { return ''; } })();
    const ver = /^\d+\.\d+\.\d+[\w.+-]{0,20}$/.test(req.headers.get('x-csm-version') || '') ? req.headers.get('x-csm-version') : '';
    const now = Date.now();
    void later(ctx, (async () => {
      const ins = await env.DB.prepare('INSERT OR IGNORE INTO csm_devices (space, dev, name, seen, ver) VALUES (?, ?, ?, ?, ?)').bind(space, dev, name, now, ver).run();
      if (ins.meta?.changes) {
        const others = await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_devices WHERE space = ? AND dev <> ?').bind(space, dev).first();
        await audit(env, null, req, 'machine', 'nouvelle machine', { space, dev, detail: name });
        if (others?.n) {
          await alert(env, null, `nouvelle machine « ${plain(name || dev)} » dans l'espace « ${plain(await spaceName(env, space))} » (${others.n + 1} machines)`, space);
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
const SALONS_CUT = 40; // salons suspendus ou fermés tout de suite (limite de sous-requêtes) ; les autres sont refusés à leur prochaine requête
export async function eachSalon(env, space, path) {
  if (!env.SALON) return;
  const { results } = await env.DB.prepare('SELECT id FROM csm_salons WHERE space = ? ORDER BY at DESC LIMIT ?').bind(space, SALONS_CUT).all();
  await Promise.all(results.map(r => env.SALON.get(env.SALON.idFromName(r.id)).fetch(`https://salon/${path}?sid=${r.id}`, { method: 'POST' }).catch(() => { })));
}
const KEEP_ADMIN = `origin = CASE WHEN excluded.origin = 'admin' OR origin = 'admin' THEN 'admin' ELSE excluded.origin END`;
export async function setSpaceBlock(env, space, blocked, origin, reason = '') {
  if (!blocked) {
    const r = await env.DB.prepare(`DELETE FROM csm_blocked WHERE space = ? AND (? = 'admin' OR origin = ?)`).bind(space, origin, origin).run();
    return r.meta?.changes > 0 || !(await env.DB.prepare('SELECT 1 FROM csm_blocked WHERE space = ?').bind(space).first());
  }
  await env.DB.prepare(`INSERT INTO csm_blocked (space, at, reason, origin) VALUES (?, ?, ?, ?)
    ON CONFLICT(space) DO UPDATE SET reason = excluded.reason, ${KEEP_ADMIN}`).bind(space, Date.now(), String(reason).slice(0, 200), origin).run();
  await Promise.all([cutSockets(env, space), eachSalon(env, space, 'suspend')]);
  return true;
}
export async function setDeviceBlock(env, space, dev, blocked, origin, reason = '') {
  if (!blocked) {
    const r = await env.DB.prepare(`DELETE FROM csm_device_blocks WHERE space = ? AND dev = ? AND (? = 'admin' OR origin = ?)`).bind(space, dev, origin, origin).run();
    return r.meta?.changes > 0 || !(await env.DB.prepare('SELECT 1 FROM csm_device_blocks WHERE space = ? AND dev = ?').bind(space, dev).first());
  }
  await env.DB.prepare(`INSERT INTO csm_device_blocks (space, dev, at, origin, reason) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(space, dev) DO UPDATE SET reason = CASE WHEN excluded.origin = 'admin' THEN excluded.reason ELSE reason END, ${KEEP_ADMIN}`).bind(space, dev, Date.now(), origin, String(reason).slice(0, 200)).run();
  await Promise.all([cutSockets(env, space, dev), dropBrowsers(env, space)]);
  return true;
}


// order : { at, sig } signé par le titulaire (lib/sync.js, wipeSign), gardé tel quel ; un ordre de l'administrateur n'en a pas
const orderOf = o => (o && Number.isSafeInteger(o.at) && /^[0-9a-f]{64}$/.test(String(o.sig || '')) ? { at: o.at, sig: o.sig } : null);
export async function requestWipe(env, space, dev, origin, order = null, code = null) {
  const o = orderOf(order);
  // un ancien ordre déjà exécuté n'est jamais rejoué ; un ordre complet encore en attente reste complet
  await env.DB.batch([env.DB.prepare("DELETE FROM csm_wipe_orders WHERE space = ?1 AND dev = ?2 AND NOT (secours <> '' AND state = 'started') AND NOT EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND dev = ?2 AND done IS NULL)").bind(space, dev),
    // donné avec un code de secours : ni un ordre ordinaire, ni un code plus récent ne le remplacent (une signature fausse le réduirait
    // aux données de Kalyxo). Un code plus ancien, si : le voleur a pu poser le sien et donner un ordre bidon le premier
    ...(o || code ? [env.DB.prepare(`INSERT INTO csm_wipe_orders (space, dev, at, sig, secours, codeAt) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(space, dev) DO UPDATE SET at = CASE WHEN excluded.sig <> '' THEN excluded.at ELSE at END, sig = CASE WHEN excluded.sig <> '' THEN excluded.sig ELSE sig END, secours = excluded.secours, codeAt = excluded.codeAt
      WHERE csm_wipe_orders.secours = '' OR (excluded.secours <> '' AND (excluded.secours = csm_wipe_orders.secours OR excluded.codeAt < csm_wipe_orders.codeAt))`).bind(space, dev, o?.at || 0, o?.sig || '', code?.h || '', code?.at || 0)] : [])]);
  await env.DB.prepare(`INSERT INTO csm_wipes (space, dev, at, origin, done) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(space, dev) DO UPDATE SET at = excluded.at, origin = CASE WHEN csm_wipes.origin = 'admin' AND csm_wipes.done IS NULL THEN 'admin' WHEN excluded.origin = '${ALONE}' THEN csm_wipes.origin ELSE excluded.origin END, done = NULL`)
    .bind(space, dev, Date.now(), origin).run();
  // temps réel et relais fermés : la machine visée se reconnecte et reçoit 410
  await Promise.all([cutSockets(env, space, dev), dropBrowsers(env, space)]);
}
const dropOrder = (env, space, dev) => env.DB.prepare('DELETE FROM csm_wipe_orders WHERE space = ?1 AND dev = ?2 AND NOT EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND dev = ?2 AND done IS NOT NULL)').bind(space, dev);
// réponse 410 à la machine visée ; l'ordre signé y est joint s'il existe. Ordre impossible à lire : 503, la machine redemandera ;
// sans cela, elle se croirait visée par un ordre limité, et ne pourrait plus en recevoir d'autre
export async function wipeAnswer(env, space, dev, at) {
  let o; try { o = await env.DB.prepare(`SELECT at, sig FROM csm_wipe_orders WHERE space = ? AND dev = ? AND sig <> ''`).bind(space, dev).first(); } catch (e) { console.error('ordre illisible : ' + e.message); return json({ error: 'ordre illisible, réessaie' }, 503, { 'retry-after': '30' }); }
  return json({ error: 'effacement de cette machine demandé', wipe: true, at, ...(o ? { order: { at: o.at, sig: o.sig } } : {}) }, 410);
}
// effacement commencé, compte rendu jamais reçu, et la machine se présente encore : elle a été interrompue, son ordre tient toujours
export const unfinished = (env, space, dev) => env.DB.prepare(`SELECT 1 AS x FROM csm_wipe_orders WHERE space = ? AND dev = ? AND state = 'started'`).bind(space, dev).first().then(r => !!r, () => false);
// ordres avec leur compte rendu : full (tout), state (started, done, partial, uninstalling), failed (codes), scope (portée annoncée par la machine), jamais la signature
const WIPE_COLS = `w.dev, w.at, w.origin, w.done, CASE WHEN o.sig <> '' THEN 1 ELSE 0 END AS full, COALESCE(o.state, '') AS state, COALESCE(o.failed, '') AS failed, COALESCE(o.scope, '') AS scope, o.reported, CASE WHEN COALESCE(o.secours, '') <> '' THEN 1 ELSE 0 END AS secours`;
const WIPE_FROM = 'csm_wipes w LEFT JOIN csm_wipe_orders o ON o.space = w.space AND o.dev = w.dev';
const FAILS = new Set(Object.keys(WIPE_FAILS));
const scopeOf = b => (['all', 'csm'].includes(b?.scope) ? b.scope : '');
const REPORTS_PER_HOUR = 30;
// compte rendu d'une machine effacée : elle n'a plus ni code ni clé, seulement sa preuve, bonne une seule fois. La réception de
// l'ordre n'est jamais passée (panne, coupure) : la machine joint les accès gardés en mémoire, et les deux sont faits ensemble
// (spaceOf : espace de la clé d'accès présentée, src/index.js)
export async function wipeReport(req, env, ctx, spaceOf) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (await count(env, 'effacement:' + await sha256('csm-ip:' + ipOf(req)), 3600e3) > REPORTS_PER_HOUR) return json({ error: 'trop de demandes' }, 429);
  const { b } = await jsonBody(req, 4096), proof = String(b?.proof || ''), state = String(b?.state || '');
  if (!/^[0-9a-f]{64}$/.test(proof) || !['done', 'partial', 'uninstalling'].includes(state)) return json({ error: 'demande invalide' }, 400);
  const failed = [...new Set((Array.isArray(b.failed) ? b.failed : []).slice(0, 30).map(String).filter(x => FAILS.has(x)))].join(' ');
  const h = await sha256(proof), scope = scopeOf(b);
  const put = () => env.DB.prepare(`UPDATE csm_wipe_orders SET state = ?, failed = ?, scope = CASE WHEN ? <> '' THEN ? ELSE scope END, reported = ?, proof = NULL WHERE proof = ? RETURNING space, dev`).bind(state, failed, scope, scope, Date.now(), h).first();
  let r = await put();
  if (!r && req.headers.get('authorization') && spaceOf) {
    const space = await spaceOf(req, env), asked = space && new Request(new URL('/wipe/done', req.url), { method: 'POST', headers: req.headers });
    if (asked && !(await gate(asked, env, space, ctx)) && (await markDone(asked, env, space, ctx, h, scope)) !== null) r = await put();
  }
  if (!r) return json({ error: 'compte rendu inconnu ou déjà reçu' }, 404);
  const what = (state === 'uninstalling' ? 'données effacées, désinstallation lancée (non confirmée)' : 'effacement terminé') + (failed ? ' ; échecs : ' + failed.replaceAll(' ', ', ') : '');
  void audit(env, ctx, req, 'machine', failed ? 'effacement incomplet' : 'effacement terminé', { space: r.space, dev: r.dev, detail: what });
  void alert(env, ctx, `machine ${r.dev} : ${what} (espace « ${plain(await spaceName(env, r.space))} »)`, r.space);
  return json({ ok: true });
}
// ordre pas encore exécuté annulé, sauf celui de l'administrateur → faux s'il en reste un
// proved : code de secours présenté. Sans lui, un ordre donné avec lui ne s'annule de nulle part : un voleur a le code de synchro, et peut
// s'inscrire comme machine
export const BY_RESCUE = 'effacement demandé avec le code de secours : il ne s’annule qu’avec lui, depuis la page Mon compte';
// code : { h, at } présenté ; → faux si l'ordre est à lui, à un code plus récent que lui, ou à personne
export const heldByRescue = async (env, space, dev, code = null) => { const o = await env.DB.prepare("SELECT o.secours, o.codeAt FROM csm_wipe_orders o JOIN csm_wipes w ON w.space = o.space AND w.dev = o.dev AND (w.done IS NULL OR o.state = 'started') WHERE o.space = ? AND o.dev = ? AND o.secours <> ''").bind(space, dev).first(); return !!o && !(code && (code.h === o.secours || code.at < o.codeAt)); };
export async function cancelWipe(env, space, dev) {
  await env.DB.prepare(`DELETE FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL AND origin <> 'admin'`).bind(space, dev).run();
  await dropOrder(env, space, dev).run(); // ordre complet du titulaire retiré, même si celui de l'administrateur reste
  return !(await env.DB.prepare('SELECT 1 AS x FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NULL').bind(space, dev).first());
}
// ordre d'effacement (il détruit des données) : d'une machine reconnue à sa clé, dès que le compte en a une. Le code seul
// peut toujours couper une machine volée
const wipeStop = req => (whoIs(req).keyed && !whoIs(req).trusted ? json({ error: 'effacer une machine se fait depuis Kalyxo Sessions (3.128 ou plus récent), sur une de tes machines reconnues : Réglages › Sécurité. D’ici, tu peux couper son accès tout de suite', fromMachine: true }, 403) : null);
// Code de secours (3.130) : posé depuis une machine reconnue, gardé hors de tout ordinateur. Avec lui, la page Mon compte peut effacer,
// même entièrement, quand il ne reste plus aucune machine. Le code de synchro seul ne le permet pas : un voleur peut le lire sur
// l'ordinateur volé. Reçu : la clé tirée du code (100 bits de hasard) ; gardé : son empreinte. Essais ratés bornés ; le bon code
// passe toujours, sinon un voleur bloquerait le titulaire en se trompant exprès.
// Remplacé ou retiré : chaque ancien code reste accepté 14 jours, et c'est dit partout. Sinon, quelqu'un sur l'ordinateur volé
// neutraliserait en silence celui du titulaire. Au plus OLD_MAX à la fois : au-delà, le changement est refusé, aucun n'est évincé.
const KEEP_OLD = 14 * 864e5, OLD_MAX = 5;
const rescueInfo = async (env, space) => {
  try {
    const r = await env.DB.prepare(`SELECT (SELECT at FROM csm_rescue WHERE space = ?1 AND h <> '') AS at, (SELECT MAX(until) FROM csm_rescue_old WHERE space = ?1 AND until > ?2) AS old`).bind(space, Date.now()).first();
    return { rescue: r?.at || 0, rescueOld: r?.old || 0 };
  } catch { return { rescue: 0, rescueOld: 0 }; } // tables pas encore créées
};
// → { code: { h, at } }, ou { stop : réponse de refus }. dev : le code qui a donné l'ordre de cette machine vaut encore pour lui, même expiré
async function rescueCheck(env, space, v, dev = '') {
  const good = (await env.DB.prepare(`SELECT h, at FROM csm_rescue WHERE space = ?1 AND h <> '' UNION SELECT h, at FROM csm_rescue_old WHERE space = ?1 AND until > ?2
    UNION SELECT secours, codeAt FROM csm_wipe_orders WHERE space = ?1 AND dev = ?3 AND secours <> ''`).bind(space, Date.now(), dev).all()).results;
  if (good.length && HEX64.test(String(v || ''))) { const h = await sha256(v), l = good.filter(x => same(x.h, h)); if (l.length) return { code: { h, at: Math.min(...l.map(x => x.at)) } }; }
  return { stop: await rescueNo(env, space, good.length) };
}
async function rescueNo(env, space, any) {
  if (await count(env, 'secours:' + space, 3600e3) > 10) return json({ error: 'trop d’essais, réessaie dans une heure' }, 429);
  return json({ error: any ? 'code de secours incorrect' : 'aucun code de secours pour ce compte', rescue: true }, 403);
}
const HEX64 = /^[0-9a-f]{64}$/;
async function setRescue(req, env, space, ctx) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const far = whoIs(req).trusted ? null : json({ error: 'le code de secours se règle depuis une de tes machines reconnues : Réglages › Sécurité', fromMachine: true }, 403); if (far) return far;
  const h = (await jsonBody(req, 4096)).b?.h ?? null; if (h !== null && !HEX64.test(String(h))) return json({ error: 'demande invalide' }, 400);
  const now = Date.now();
  const [, , put] = await env.DB.batch([
    env.DB.prepare('DELETE FROM csm_rescue_old WHERE space = ? AND until <= ?').bind(space, now),
    env.DB.prepare(`INSERT INTO csm_rescue_old (space, h, at, until) SELECT space, h, at, ?2 FROM csm_rescue WHERE space = ?1 AND h <> '' AND (SELECT COUNT(*) FROM csm_rescue_old WHERE space = ?1) < ${OLD_MAX} ON CONFLICT(space, h) DO UPDATE SET until = MAX(until, excluded.until)`).bind(space, now + KEEP_OLD),
    // seulement si le code en vigueur vient d'être gardé (ou s'il n'y en a pas)
    env.DB.prepare(`INSERT INTO csm_rescue (space, h, at) VALUES (?1, ?2, ?3) ON CONFLICT(space) DO UPDATE SET h = excluded.h, at = excluded.at WHERE csm_rescue.h = '' OR EXISTS (SELECT 1 FROM csm_rescue_old o WHERE o.space = ?1 AND o.h = csm_rescue.h)`).bind(space, h || '', now),
  ]);
  if (!put.meta?.changes) return json({ error: 'code de secours changé trop souvent : les précédents marchent encore, réessaie dans quelques jours' }, 409);
  void audit(env, ctx, req, 'machine', h ? 'code de secours créé' : 'code de secours retiré', { space, dev: devOf(req) });
  void alert(env, ctx, `code de secours ${h ? 'créé' : 'retiré'} (espace « ${plain(await spaceName(env, space))} »)`, space);
  return json({ ok: true, ...await rescueInfo(env, space) });
}
const BY_ADMIN = 'effacement ordonné par l’administrateur : lui seul peut l’annuler';
// confirmation de la machine : déclarée par elle, jamais prouvée ; refusée sans ordre en cours. Sa clé ne sert plus, et elle
// reste refusée (csm_wipes.done) jusqu'à ce qu'une machine autorisée la retire de la liste
export async function wipeDone(req, env, space, ctx) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!devOf(req)) return json({ error: 'machine inconnue' }, 400);
  const { b } = await jsonBody(req, 4096), proof = /^[0-9a-f]{64}$/.test(String(b?.proof || '')) ? b.proof : '';
  const r = await markDone(req, env, space, ctx, proof, scopeOf(b));
  return r === null ? json({ error: 'aucun effacement demandé pour cette machine' }, 409) : json({ ok: true, ...(proof ? { report: true } : {}) });
}
// null : aucun ordre en cours pour cette machine
async function markDone(req, env, space, ctx, proof, scope) {
  const dev = devOf(req), name = await deviceName(env, space, dev);
  const out = await env.DB.prepare('UPDATE csm_wipes SET done = ? WHERE space = ? AND dev = ? AND done IS NULL').bind(Date.now(), space, dev).run();
  // interrompue après avoir déjà répondu : elle recommence, avec une nouvelle preuve
  if (!out.meta?.changes) return proof && (await env.DB.prepare(`UPDATE csm_wipe_orders SET proof = ?, scope = ? WHERE space = ? AND dev = ? AND state = 'started'`).bind(proof, scope, space, dev).run()).meta?.changes ? true : null;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev),
    // used gardé pour une clé acceptée : le compte reste un compte à clés (src/devices.js, KEYED)
    env.DB.prepare(`UPDATE csm_device_keys SET used = CASE WHEN state = 'ok' AND h <> '' THEN COALESCE(used, at) ELSE used END, h = '', state = 'gone' WHERE space = ? AND dev = ?`).bind(space, dev),
    env.DB.prepare('DELETE FROM csm_machines WHERE space = ? AND dev = ?').bind(space, dev),
    // 3.130 : l'effacement commence, le compte rendu suivra avec cette preuve
    ...(proof ? [env.DB.prepare(`INSERT INTO csm_wipe_orders (space, dev, proof, state, scope) VALUES (?, ?, ?, 'started', ?) ON CONFLICT(space, dev) DO UPDATE SET proof = excluded.proof, state = 'started', scope = excluded.scope, failed = '', reported = NULL`).bind(space, dev, proof, scope)] : []),
  ]);
  void audit(env, ctx, req, 'machine', proof ? 'effacement commencé' : 'effacement déclaré par la machine', { space, dev, detail: name });
  void alert(env, ctx, `« ${plain(name)} » ${proof ? 'a reçu son ordre et commence son effacement' : 'déclare son effacement terminé'} (espace « ${plain(await spaceName(env, space))} ») ; machine perdue ou volée : changer aussi de code`, space);
  return true;
}

// ---------------------------------------------------------------- routes des apps (espace authentifié)
// GET /wipe : machines vues et ordres en cours ; POST /wipe { dev } : effacer cette machine ; DELETE /wipe/<dev> :
// annuler un ordre pas encore exécuté ; POST /wipe/done : la machine confirme son effacement.
export async function wipeRoutes(req, env, url, space, ctx) {
  if (url.pathname === '/wipe/rescue') return setRescue(req, env, space, ctx);
  const m = url.pathname.match(/^\/wipe(?:\/([0-9a-f]{12}|done))?$/);
  if (!m) return null;
  if (m[1] === 'done') return wipeDone(req, env, space, ctx);
  if (m[1]) {
    if (req.method !== 'DELETE') return json({ error: 'method not allowed' }, 405);
    if (await heldByRescue(env, space, m[1])) return json({ error: BY_RESCUE }, 403);
    if (!(await cancelWipe(env, space, m[1]))) return json({ error: BY_ADMIN }, 403);
    void audit(env, ctx, req, 'machine', 'effacement annulé', { space, dev: m[1] });
    return json({ ok: true });
  }
  if (req.method === 'GET') {
    const { results: devices } = await env.DB.prepare(`SELECT d.dev, COALESCE(l.label, d.name) AS name, d.seen, d.ver FROM csm_devices d
      LEFT JOIN csm_device_labels l ON l.space = d.space AND l.dev = d.dev WHERE d.space = ? ORDER BY d.seen DESC`).bind(space).all();
    const { results: wipes } = await env.DB.prepare(`SELECT ${WIPE_COLS} FROM ${WIPE_FROM} WHERE w.space = ? ORDER BY w.at DESC`).bind(space).all();
    const { results: blocks } = await env.DB.prepare('SELECT dev, at, origin FROM csm_device_blocks WHERE space = ?').bind(space).all();
    return json({ devices, wipes, blocks, pending: await pendingOf(env, space), ...await rescueInfo(env, space) });
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const { b } = await jsonBody(req), dev = b?.dev;
  if (!DEV.test(String(dev || ''))) return json({ error: 'machine invalide' }, 400);
  if (dev === devOf(req)) return json({ error: 'pour cette machine-ci, utilise « Tout effacer » dans ses réglages' }, 400);
  const far = wipeStop(req); if (far) return far;
  const no = await mayAct(req, env, space, dev, true); if (no) return no;
  await requestWipe(env, space, dev, 'machine', b.order);
  const name = await deviceName(env, space, dev), full = !!orderOf(b.order);
  void audit(env, ctx, req, 'machine', full ? 'effacement complet demandé' : 'effacement demandé', { space, dev, detail: `${name} · depuis « ${devOf(req) ? await deviceName(env, space, devOf(req)) : 'machine inconnue'} »` });
  void alert(env, ctx, `effacement de « ${plain(name)} » demandé depuis une autre machine de l'espace « ${plain(await spaceName(env, space))} »`, space);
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
// offre du compte, pour la page Mon compte : ordinateurs pris et permis, ancien code remplacé, abonnement, à qui écrire
// machine retirée de la liste : sa clé est révoquée et sa place se libère ; un accès coupé le reste. Rien n'est effacé dessus
export async function releaseDevice(env, space, dev, keyed) {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO csm_device_keys (space, dev, h, state, at) VALUES (?1, ?2, '', 'gone', ?3) ON CONFLICT(space, dev) DO UPDATE SET used = CASE WHEN state = 'ok' AND h <> '' THEN COALESCE(used, at) ELSE used END, h = '', state = 'gone'`).bind(space, dev, Date.now()),
    env.DB.prepare('DELETE FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev),
    // la place libérée ne revient pas d'office à une demande déjà en attente (quelqu'un qui aurait le code) : accord demandé
    ...(keyed ? [env.DB.prepare(`UPDATE csm_machines SET need = 'accord' WHERE space = ?1 AND need = 'place' AND dev IN (SELECT dev FROM csm_device_keys WHERE space = ?1 AND state = 'pending')`).bind(space)] : []),
    env.DB.prepare('DELETE FROM csm_wipes WHERE space = ? AND dev = ? AND done IS NOT NULL').bind(space, dev),
    env.DB.prepare('DELETE FROM csm_wipe_orders WHERE space = ?1 AND dev = ?2 AND NOT EXISTS (SELECT 1 FROM csm_wipes w WHERE w.space = ?1 AND w.dev = ?2)').bind(space, dev), // effacement en attente : son ordre reste entier
    env.DB.prepare('DELETE FROM csm_device_labels WHERE space = ? AND dev = ?').bind(space, dev),
    env.DB.prepare(`DELETE FROM csm_machines WHERE space = ?1 AND dev = ?2 AND NOT EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2 AND state = 'ok')`).bind(space, dev),
  ]);
  if (keyed) await cutSockets(env, space, dev);
}
// compte du propriétaire : jamais supprimé avec le code de synchro seul (il fermerait aussi l'administration) ; machine reconnue ou
// navigateur confirmé exigés
export const OWNER_KEEPS = 'compte du propriétaire du serveur : à supprimer depuis une de tes machines, ou après être entré dans l’administration avec ce navigateur';
export const ownerAlone = async (req, env, space) => await isOwnerSpace(env, space) && !whoIs(req).trusted && !(await trustedBrowser(req, env, space));
async function planInfo(env, space) {
  if (modeOf(env) === 'open') return undefined;
  const a = await env.DB.prepare(`SELECT kind, machines, owner, replaced, prev, until, ${SLOT_USED} AS used FROM csm_accounts WHERE space = ?1`).bind(space).first();
  if (!a) return { contact: contactOf(env) };
  // ancien code, remplacé : plus rien de l'abonnement (il a peut-être été changé parce que quelqu'un le connaissait)
  const mine = a.kind === 'payant' && !a.replaced, p = mine ? await planOf(env, space) : null, offer = mine ? await offerInfo(env, space) : null;
  return { contact: contactOf(env), ...(a.owner ? {} : { used: a.used, max: a.machines }), ...(a.replaced ? { replaced: true } : {}), ...(p ? { paid: p.status } : {}), ...(offer ? { sub: offer } : {}), ...(offer && a.used > a.machines ? { trim: await overUntil(env, space) } : {}), ...(billingOn(env) && a.until !== null && !a.replaced && !a.prev && !signupOwner(env, space, a) ? { attach: true, until: a.until } : {}) };
}
// machines qui attendent l'accord d'une machine autorisée (src/devices.js)
// admin : hors du nombre de machines du compte, à approuver par l'administrateur (src/signup.js)
const pendingOf = async (env, space) => Promise.all((await env.DB.prepare(`SELECT k.dev, k.name, k.at, k.h, COALESCE(m.need, '') AS need, k.state FROM csm_device_keys k LEFT JOIN csm_machines m ON m.space = k.space AND m.dev = k.dev WHERE k.space = ? AND (k.state = 'pending' OR (k.state = 'ok' AND m.need = 'neuve')) ORDER BY k.at DESC LIMIT 50`).bind(space).all()).results
  .map(async ({ h, need, state, ...r }) => {
    const out = { ...r, code: await shortCode(h) };
    if (state === 'ok') out.joined = true; else if (modeOf(env) !== 'open' && await full(env, space, r.dev, need)) out.admin = true;
    return out;
  }));
// lignes d'un espace supprimé (en plus de clearSpace) ; les effacements en attente restent : la machine perdue doit
// encore recevoir son ordre, avec l'ancien code (revokedRoute)
export const forgetSpaceStmts = (env, space) => [
  ...['csm_devices', 'csm_blocked', 'csm_device_blocks', 'csm_device_labels', 'csm_space_names', 'csm_admin_labels', 'csm_quota', 'csm_rescue', 'csm_rescue_old'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space)),
  env.DB.prepare('DELETE FROM csm_wipes WHERE space = ? AND done IS NOT NULL').bind(space),
  env.DB.prepare('DELETE FROM csm_wipe_orders WHERE space = ?1 AND proof IS NULL AND NOT EXISTS (SELECT 1 FROM csm_wipes w WHERE w.space = ?1 AND w.dev = csm_wipe_orders.dev)').bind(space),
];
const ACCOUNT_SALONS = 20; // une requête à chaque salon (limite de sous-requêtes d'un Worker gratuit : 50)
export async function accountRoutes(req, env, url, space, ctx, { spaceLimit, usageParts, revokeWeb, clearSpace, memoryAccount, extraBytes } = {}) {
  const sec = { 'cache-control': 'no-store' };
  if (url.pathname === '/account/admin' || url.pathname.startsWith('/account/admin/')) return ownerEntry(req, env, url, space, { samePage: samePage(req, url, env), log: action => void audit(env, ctx, req, 'admin', action), alert: text => void alert(env, ctx, text) });
  if (req.method === 'GET') {
    if (url.pathname === '/account') {
      const [devices, wipes, blocks, info, log, webs, vers, salons] = await env.DB.batch([
        env.DB.prepare(`SELECT d.dev, d.name, d.seen, d.ver, l.label FROM csm_devices d LEFT JOIN csm_device_labels l ON l.space = d.space AND l.dev = d.dev
          WHERE d.space = ? ORDER BY d.seen DESC`).bind(space),
        env.DB.prepare(`SELECT ${WIPE_COLS} FROM ${WIPE_FROM} WHERE w.space = ? ORDER BY w.at DESC`).bind(space),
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
      const browsers = (await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_browser_sessions WHERE space = ? AND exp > ?').bind(space, Date.now()).first()).n;
      const mirror = await mirrorStatus(env, space); // undefined si Drive n'est pas configuré
      return json({
        ...(signupOwner(env, space, await env.DB.prepare('SELECT owner, replaced FROM csm_accounts WHERE space = ?').bind(space).first()) ? { owner: true, entry: entryReady(env), approve: entryReady(env) && approveReady(env), dns: env.DNS_PAGE === '1' } : {}), // raccourcis de l'administration montrés ; n'ouvre aucun droit
        user: i.user || '', bytes: i.bytes || 0, max: spaceLimit ? await spaceLimit(env, space) : null, sessions: i.sessions || 0,
        parts: usageParts ? await usageParts(env, space) : {},
        blocked: i.blockedBy ? { by: i.blockedBy, at: i.blockedAt } : null,
        devices: devices.results, wipes: wipes.results, deviceBlocks: blocks.results,
        web: webs.results.map(r => ({ w: r.w, dev: r.dev, updatedAt: r.updatedAt, failsRecent: r.failAt > Date.now() - 3600e3 ? r.fails : 0 })),
        latest: vers.results.reduce((v, r) => newer(r.ver, v) ? r.ver : v, ''),
        salons: salons.results[0]?.n || 0,
        log: log.results.map(r => ({ ...r, detail: r.actor === 'admin' ? '' : r.detail })),
        access: whoIs(req).access || undefined, plan: await planInfo(env, space), wipeHere: !wipeStop(req), ...await rescueInfo(env, space), // effacer : pas au code seul si le compte a une clé
        mirror, browsers, pending: await pendingOf(env, space), ...(extraBytes ? await extraBytes(env, space) : {}),
        memory: memoryAccount ? await memoryAccount(env, url, space) : undefined, // carte Mémoire IA (absente sans la fonction)
      }, 200, sec);
    }
    if (url.pathname === '/account/log') {
      // before : identifiant de la dernière ligne lue (suite du journal : rien ne sort de vue parce que d'autres lignes s'ajoutent)
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      const { results } = await env.DB.prepare(`SELECT id, at, actor, action, dev, detail FROM csm_audit WHERE space = ? AND id < ? AND action <> 'libellé' ORDER BY id DESC LIMIT 1000`).bind(space, before).all();
      return json({ items: results.map(({ id, ...r }) => ({ ...r, detail: r.actor === 'admin' ? '' : r.detail })), ...(results.length === 1000 ? { before: results.at(-1).id } : {}) }, 200, sec);
    }
    if (url.pathname === '/account/salons') {
      const { results } = await env.DB.prepare('SELECT id, at FROM csm_salons WHERE space = ? ORDER BY at DESC LIMIT ?').bind(space, ACCOUNT_SALONS).all();
      const stats = env.SALON ? await Promise.all(results.map(r => env.SALON.get(env.SALON.idFromName(r.id)).fetch('https://salon/stats?sid=' + r.id).then(x => x.json()).catch(() => ({})))) : [];
      return json({ salons: results.map((r, k) => ({ ...r, ...(stats[k] || {}) })) }, 200, sec);
    }
    return json({ error: 'not found' }, 404, sec);
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, sec);
  const body = await jsonBody(req);
  if (body.big) return json({ error: 'requête trop grosse' }, 413, sec);
  const b = body.b && typeof body.b === 'object' ? body.b : {};
  const who = plain(await spaceName(env, space));
  if (url.pathname === '/account/block') {
    if (b.blocked) {
      await setSpaceBlock(env, space, true, 'compte', 'depuis la page Mon compte');
      void audit(env, ctx, req, 'compte', 'espace bloqué', { space });
      void alert(env, ctx, `espace « ${who} » bloqué par son utilisateur (page Mon compte)`, space);
      return json({ ok: true }, 200, sec);
    }
    if (!(await setSpaceBlock(env, space, false, 'compte'))) return json({ error: 'espace bloqué par l’administrateur : lui seul peut le débloquer' }, 403, sec);
    void audit(env, ctx, req, 'compte', 'espace débloqué', { space });
    void alert(env, ctx, `espace « ${who} » débloqué par son utilisateur (page Mon compte)`, space);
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
  if (url.pathname === '/account/plan-code') return attachCode(req, env, ctx, space, String(b.code || '').slice(0, 60)); // nouvel abonnement sur ce compte
  if (url.pathname === '/account/browsers-close') {
    await dropBrowsers(env, space);
    if (await isOwnerSpace(env, space)) await forgetBrowsers(env); // administration fermée partout, navigateurs à confirmer de nouveau
    void audit(env, ctx, req, 'compte', 'navigateurs déconnectés', { space });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/delete-space') {
    // bloqué par l'administrateur : ni supprimé ni recréé (la suppression lèverait le blocage). Serveur sur invitation : sans nouveau
    // code, rien ne se recrée ; la personne peut donc toujours effacer ce qui est à elle
    const by = await env.DB.prepare('SELECT origin FROM csm_blocked WHERE space = ?').bind(space).first();
    if (by?.origin === 'admin' && modeOf(env) === 'open') return json({ error: 'espace bloqué par l’administrateur : lui seul peut le supprimer' }, 403, sec);
    // tout l'espace : données en ligne et accès ; les machines reçoivent ensuite « code refusé »
    if (await ownerAlone(req, env, space)) return json({ error: OWNER_KEEPS }, 403, sec);
    if (b.confirm !== 'SUPPRIMER' || !clearSpace) return json({ error: 'confirmation manquante' }, 400, sec);
    // nom choisi par l'utilisateur seulement : le libellé de l'administrateur est privé
    const own = await env.DB.prepare('SELECT name FROM csm_space_names WHERE space = ?').bind(space).first();
    await audit(env, null, req, 'compte', 'espace supprimé', { space, detail: own?.name || '' });
    void alert(env, ctx, `espace « ${who} » supprimé par son utilisateur (page Mon compte)`, space);
    await clearSpace(env, space, { ctx, salons: 'close', keepRight: true });
    await env.DB.batch(forgetSpaceStmts(env, space));
    return json({ ok: true }, 200, sec);
  }
  const dev = String(b.dev || '');
  if (!DEV.test(dev)) return json({ error: 'machine invalide' }, 400, sec);
  const name = await deviceName(env, space, dev);
  const stopping = (url.pathname === '/account/device' && !!b.blocked) || (url.pathname === '/account/wipe' && !b.cancel);
  // code de secours vérifié d'abord : prouvé, le geste ne dépend plus des compteurs, qu'un voleur épuiserait au code de synchro seul
  const proof = b.rescue !== undefined && ['/account/wipe', '/account/wipe-card', '/account/forget', '/account/device-approve'].includes(url.pathname), got = proof ? await rescueCheck(env, space, b.rescue, url.pathname === '/account/device-approve' ? '' : dev) : {}, code = got.code || null;
  if (got.stop) return got.stop;
  const not = await mayAct(req, env, space, dev, stopping, proof);
  if (not) return not;
  const loosen = async who => (await mayLoosen(req, env, space, who) ? null : json({ error: LOOSEN, fromMachine: true, ...((await rescueInfo(env, space)).rescue || (await rescueInfo(env, space)).rescueOld ? { rescue: true } : {}) }, 403, sec));
  if (url.pathname === '/account/device-approve') {
    const no = proof ? null : await loosen(''); if (no) return no;
    const done = await approveDevice(env, space, dev, { P: await policy(env, space, dev, ''), code: b.code });
    if (done !== 'ok') return json({ error: APPROVE[done][0], ...(done === 'none' ? {} : { fromMachine: true }) }, APPROVE[done][1], sec);
    void audit(env, ctx, req, 'compte', 'machine approuvée', { space, dev, detail: name });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/device') {
    if (!b.blocked) { const no = await loosen(dev); if (no) return no; }
    if (!b.blocked && !(await setDeviceBlock(env, space, dev, false, 'compte'))) return json({ error: 'accès coupé par l’administrateur : lui seul peut le rétablir' }, 403, sec);
    if (b.blocked) await setDeviceBlock(env, space, dev, true, 'compte', await isAlone(env, space, dev) ? ALONE_BLOCK : 'depuis la page Mon compte');
    void audit(env, ctx, req, 'compte', b.blocked ? 'machine coupée' : 'machine rétablie', { space, dev, detail: name });
    void alert(env, ctx, `« ${plain(name)} » ${b.blocked ? 'coupée' : 'rétablie'} par l'utilisateur de l'espace « ${who} »`, space);
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/wipe') {
    if (b.cancel) {
      if (await heldByRescue(env, space, dev, code)) return json({ error: BY_RESCUE, rescue: true }, 403, sec);
      const no = proof ? null : await loosen(dev); if (no) return no;
      if (!(await cancelWipe(env, space, dev))) return json({ error: BY_ADMIN }, 403, sec);
      void audit(env, ctx, req, 'compte', 'effacement annulé', { space, dev, detail: name });
      return json({ ok: true }, 200, sec);
    }
    // code de secours : à la place d'une machine reconnue. Ordre complet : jamais sans lui
    const far = proof ? null : wipeStop(req); if (far) return far;
    if (code && await heldByRescue(env, space, dev, code)) return json({ error: 'effacement déjà demandé avec un code de secours plus ancien : il tient toujours', rescue: true }, 409, sec);
    const order = proof ? orderOf(b.order) : null; if (proof && b.order !== undefined && !order) return json({ error: 'ordre mal formé : rien n’est demandé' }, 400, sec);
    await requestWipe(env, space, dev, !proof && await isAlone(env, space, dev) ? ALONE : 'compte', order, code);
    void audit(env, ctx, req, 'compte', !proof ? 'effacement demandé' : `effacement ${order ? 'complet ' : ''}demandé avec le code de secours`, { space, dev, detail: name });
    void alert(env, ctx, `effacement de « ${plain(name)} » demandé par l'utilisateur de l'espace « ${who} » (page Mon compte)`, space);
    return json({ ok: true }, 200, sec);
  }
  // fiche chiffrée d'une machine : la page y lit le numéro à signer (elle seule a le code de synchro)
  if (url.pathname === '/account/wipe-card') {
    if (!proof) return json({ error: 'code de secours nécessaire', rescue: true }, 403, sec);
    const c = await env.DB.prepare('SELECT uid, data, updatedAt FROM csm_sessions WHERE space = ? AND uid = ? AND deleted = 0').bind(space, 'csmcfg-machine-' + dev).first();
    return json({ card: c ? { uid: c.uid, data: JSON.parse(c.data), updatedAt: c.updatedAt } : null }, 200, sec);
  }
  if (url.pathname === '/account/device-name') {
    const label = String(b.name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
    const cur = await env.DB.prepare('SELECT label FROM csm_device_labels WHERE space = ? AND dev = ?').bind(space, dev).first();
    if ((cur?.label || '') === label) return json({ ok: true }, 200, sec); // rien ne change : pas de ligne de journal
    if (label) await env.DB.prepare('INSERT INTO csm_device_labels (space, dev, label) VALUES (?, ?, ?) ON CONFLICT(space, dev) DO UPDATE SET label = excluded.label').bind(space, dev, label).run();
    else await env.DB.prepare('DELETE FROM csm_device_labels WHERE space = ? AND dev = ?').bind(space, dev).run();
    void audit(env, ctx, req, 'compte', 'machine renommée', { space, dev, detail: label || 'nom d’origine' });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/account/forget') {
    // retirée de la liste (ancienne machine) ; un accès coupé reste coupé. Si elle se reconnecte, elle réapparaît. Une machine
    // coupée, effacée ou en attente d'accord : seulement par qui peut rétablir (une machine effacée est réadmise). Gardée comme « gone » :
    // « effacer toutes les machines » (backoffice) la vise encore
    const held = await env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND dev = ?2) OR EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1 AND dev = ?2) AS x,
      EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2 AND state = 'pending') AS waiting,
      EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2 AND state = 'ok' AND h <> '') AS keyed`).bind(space, dev).first();
    if (await heldByRescue(env, space, dev, code)) return json({ error: BY_RESCUE, rescue: true }, 403, sec);
    if (!proof && (held.x || held.waiting)) { const no = await loosen(held.waiting ? '' : dev); if (no) return no; } // en attente : même règle que l'approbation
    // machine en service : sa place dans l'offre se libère, donc sa clé est révoquée. Jamais au code seul (il suffirait alors, volé, pour
    // prendre la place) : depuis une machine reconnue, ou avec le code de secours
    if (held.keyed && !proof && !whoIs(req).trusted) return json({ error: LOOSEN, fromMachine: true, ...((await rescueInfo(env, space)).rescue || (await rescueInfo(env, space)).rescueOld ? { rescue: true } : {}) }, 403, sec);
    await releaseDevice(env, space, dev, held.keyed);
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
// pas de 30 s auquel ce code correspond (précédent, actuel, suivant), sinon 0
async function totpStep(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return 0;
  const step = Math.floor(now / 30000);
  let hit = 0;
  for (const d of [-1, 0, 1]) if (same(await totp(secret, step + d), c)) hit = step + d;
  return hit;
}
// code accepté une seule fois : son pas doit dépasser le dernier accepté (une seule écriture, même en parallèle)
const useStep = async (env, step) => !!(await env.DB.prepare(`INSERT INTO csm_rate (k, win, n, at) VALUES ('admin-totp', ?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET win = ?1, at = ?2 WHERE csm_rate.win < ?1`).bind(step, Date.now()).run()).meta?.changes;
const cookieKey = env => crypto.subtle.importKey('raw', enc.encode('csm-admin|' + env.ADMIN_PASSWORD_HASH + '|' + env.ADMIN_TOTP), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const mac = async (env, v) => hex(await crypto.subtle.sign('HMAC', await cookieKey(env), enc.encode(v)));
const rand = () => hex(crypto.getRandomValues(new Uint8Array(16)));
// session du backoffice : identifiant au hasard, signé, et connu de la base (la déconnexion le retire)
async function openSession(env, exp) {
  const id = rand(), now = Date.now();
  await env.DB.batch([env.DB.prepare('DELETE FROM csm_admin_sessions WHERE exp < ?').bind(now),
    env.DB.prepare('INSERT INTO csm_admin_sessions (h, created, exp) VALUES (?, ?, ?)').bind(await sha256(id), now, exp)]);
  return `${exp}.${id}.${await mac(env, `admin|${exp}|${id}`)}`;
}
async function sessionOf(req, env) {
  // toutes les valeurs reçues sont essayées : un site voisin peut en poser une fausse, lue en premier
  const found = (req.headers.get('cookie') || '').split(';').map(v => /^csm_admin=(\d{1,15})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(v.trim())).filter(Boolean);
  for (const c of found.slice(0, 10)) {
    if (Number(c[1]) > Date.now() && same(c[3], await mac(env, `admin|${c[1]}|${c[2]}`))) return sha256(c[2]);
  }
  return '';
}
async function adminOk(req, env) {
  const h = await sessionOf(req, env);
  return !!h && !!(await env.DB.prepare('SELECT 1 AS x FROM csm_admin_sessions WHERE h = ? AND exp > ?').bind(h, Date.now()).first()) && sessionStands(env, h);
}
// navigateur d'où l'administrateur s'est déjà connecté (cookie signé, un an) : compté à part, jamais bloqué par les échecs
// des autres adresses
const KNOWN_S = 365 * 86400;
async function knownAdmin(req, env) {
  const c = (req.headers.get('cookie') || '').match(/(?:^|;\s*)csm_admin_connu=(\d+)\.([0-9a-f]{32})\.([0-9a-f]{64})(?:;|$)/);
  return c && Number(c[1]) > Date.now() && same(c[3], await mac(env, `connu|${c[1]}|${c[2]}`)) ? c[2] : '';
}
async function knownCookie(env) {
  const exp = Date.now() + KNOWN_S * 1000, id = rand();
  return `csm_admin_connu=${exp}.${id}.${await mac(env, `connu|${exp}|${id}`)}; Path=/admin/api/login; HttpOnly; Secure; SameSite=Strict; Max-Age=${KNOWN_S}`;
}
// Essais : par adresse, 5 par quart d'heure et 20 par jour ; en tout, 20 par heure, et sans mot de passe (code seul) 50 par
// jour et 200 en 30 jours, pour qu'un code à 6 chiffres ne se devine pas en insistant lentement. Essai inscrit AVANT la
// vérification, dans une seule écriture (des demandes en parallèle ne passent pas entre deux), retiré s'il réussit
const TRIES = { quarter: 5, day: 20, hourAll: 20, dayAll: 50, monthAll: 200 }, TRIES_MS = 30 * 864e5;
async function takeTry(env, who, isKnown, withPassword, now) {
  await env.DB.prepare('DELETE FROM csm_admin_tries WHERE at < ?').bind(now - TRIES_MS).run();
  const n = (where, i) => `(SELECT COUNT(*) FROM csm_admin_tries WHERE ${where}at > ?${i})`;
  return env.DB.prepare(`INSERT INTO csm_admin_tries (ip, at) SELECT ?1, ?2 WHERE ${n('ip = ?1 AND ', 3)} < ${TRIES.quarter} AND ${n('ip = ?1 AND ', 4)} < ${TRIES.day}
    AND (?5 = 1 OR (${n('', 6)} < ${TRIES.hourAll} AND (?7 = 1 OR (${n('', 4)} < ${TRIES.dayAll} AND ${n('', 8)} < ${TRIES.monthAll}))))
    RETURNING rowid AS id`)
    .bind(who, now, now - 900e3, now - 864e5, isKnown ? 1 : 0, now - 3600e3, withPassword ? 1 : 0, now - TRIES_MS).first();
}

// dernière activité connue d'un espace (machines vues, nom envoyé par l'app, morceaux reçus, sessions modifiées,
// création) : les apps d'avant la 3.92 n'envoient pas d'identifiant de machine, d'où les autres traces
const LAST_ACTIVITY = `MAX(s.createdAt,
  COALESCE((SELECT MAX(seen) FROM csm_devices d WHERE d.space = s.space), 0),
  COALESCE((SELECT seen FROM csm_space_names n WHERE n.space = s.space), 0),
  COALESCE((SELECT MAX(at) FROM csm_parts p WHERE p.space = s.space), 0),
  COALESCE((SELECT MAX(updatedAt) FROM csm_sessions x WHERE x.space = s.space), 0))`;
const SALONS_SHOWN = 40; // une requête à chaque salon (limite de sous-requêtes d'un Worker gratuit : 50)

// écriture demandée par la page elle-même, en plus du cookie SameSite=Strict. Derrière un relais TLS, wrangler dev réécrit en
// http l'Origin de l'hôte servi : acceptée alors si le navigateur certifie « same-origin »
// (comme src/oauth-routes.js), ou si l'adresse publique est réglée (PUBLIC_URL) : le cookie Secure et SameSite=Strict ne part de toute
// façon jamais d'une page en http
function samePage(req, url, env) {
  let pub = ''; try { pub = new URL(String(env.PUBLIC_URL)).host; } catch { /* non réglée */ }
  const o = req.headers.get('origin'), site = req.headers.get('sec-fetch-site'), local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (site !== null && site !== 'same-origin') return false;
  return o === null || o === 'https://' + url.host || (o === url.origin && (site === 'same-origin' || local || pub === url.host));
}
export async function adminRoutes(req, env, url, { clearSpace, spaceLimit, defaultLimit, ctx } = {}) {
  if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) return null; // /admina… : page inexistante (404)
  const configured = !!env.ADMIN_TOTP, withPassword = !!env.ADMIN_PASSWORD_HASH;
  const sec = { 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' };
  if (url.pathname === '/admin' || url.pathname === '/admin/') {
    return new Response(ADMIN_PAGE(configured, withPassword, await entryOnly(env), await entryUsable(env)), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'", ...sec } });
  }
  if (req.method !== 'GET' && !samePage(req, url, env)) return json({ error: 'demande refusée : venue d’une autre page, ou navigateur trop ancien derrière un relais (mets-le à jour, ou règle PUBLIC_URL sur le serveur)' }, 403, sec);
  if (!configured) return json({ error: 'backoffice non configuré (secret ADMIN_TOTP)' }, 503, sec);
  // entrée depuis Mon compte (src/owner-entry.js) : billet d'une minute échangé contre une session de 12 heures
  if (url.pathname === '/admin/api/enter') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, sec);
    if (await count(env, 'entree-billet:' + ipOf(req), 900e3) > 20) return json({ error: 'trop d’essais' }, 429, sec);
    const owner = await takeTicket(env, (await jsonBody(req, 1024)).b?.ticket);
    if (!owner) return json({ error: 'lien périmé : rouvre l’administration depuis Mon compte' }, 401, sec);
    const exp = Date.now() + 12 * 3600e3;
    const session = await openSession(env, exp);
    await linkSession(env, await sha256(session.split('.')[1]), owner, exp);
    void audit(env, ctx, req, 'admin', 'connexion depuis Mon compte');
    return json({ ok: true, exp }, 200, { ...sec, 'set-cookie': `csm_admin=${session}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200` }); // Path=/ : Cockpit, sur la même adresse, est gardé par cette session
  }
  // Cockpit (facultatif) : le serveur web demande ici, à chaque requête, si l'administration est ouverte (forward_auth). Une page
  // voisine ne peut rien y lancer ; une adresse ouverte sans accès mène à Mon compte.
  // ?vers=dns : même garde pour la page d'un DNS personnel posé à côté (facultatif, DNS_PAGE=1 montre son raccourci)
  if (url.pathname === '/admin/api/cockpit') {
    const go = req.headers.get('sec-fetch-mode') === 'navigate', site = req.headers.get('sec-fetch-site');
    if (!go && site !== null && site !== 'same-origin' && site !== 'none') return json({ error: 'demande refusée : venue d’une autre page' }, 403, sec);
    if (await adminOk(req, env)) return new Response(null, { status: 204, headers: sec });
    return go && url.hostname.startsWith('admin.') ? new Response(null, { status: 302, headers: { ...sec, location: `https://compte.${url.host.slice(6)}/?vers=${url.searchParams.get('vers') === 'dns' ? 'dns' : 'cockpit'}` } }) : json({ error: 'connexion requise' }, 401, sec);
  }
  // ADMIN_ENTRY=compte : mot de passe et application de codes retirés
  if (url.pathname === '/admin/api/login' && await entryOnly(env)) return json({ error: 'entre depuis Mon compte' }, 403, sec);
  if (url.pathname === '/admin/api/login') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405, sec);
    const now = Date.now(), ip = ipOf(req), known = await knownAdmin(req, env);
    const t = await takeTry(env, known ? 'connu:' + known.slice(0, 16) : ip, !!known, withPassword, now);
    if (!t) return json({ error: 'trop d’essais : réessaie plus tard, ou depuis un navigateur déjà connecté une fois' }, 429, sec);
    const { b: given } = await jsonBody(req, 4096), { password, code, remember } = given && typeof given === 'object' ? given : {};
    const pass = !withPassword || (await pbkdf2Check(String(password || '').slice(0, 1000), env.ADMIN_PASSWORD_HASH)), step = pass ? await totpStep(env.ADMIN_TOTP, code) : 0;
    if (!step || !(await useStep(env, step))) {
      void audit(env, ctx, req, 'admin', 'échec de connexion');
      // alertes : limite d'une adresse ou commune atteinte, et essais lents (10 puis 40 dans la journée)
      const n = await env.DB.prepare('SELECT SUM(ip = ?1 AND at > ?2) AS mine, SUM(at > ?3) AS hour, SUM(at > ?4) AS day FROM csm_admin_tries').bind(known ? 'connu:' + known.slice(0, 16) : ip, now - 900e3, now - 3600e3, now - 864e5).first();
      const what = n.mine === TRIES.quarter ? '5 échecs de connexion depuis ' + (ip || 'une adresse inconnue') + ' ; suspendue un quart d’heure' : n.hour === TRIES.hourAll ? '20 échecs de connexion en une heure (toutes adresses) ; navigateurs inconnus refusés une heure'
        : n.day === 10 || n.day === 40 ? `${n.day} échecs de connexion en 24 heures (toutes adresses)` : '';
      if (what) void alert(env, ctx, 'backoffice : ' + what);
      return json({ error: 'mot de passe ou code incorrect, ou code déjà utilisé (attends le suivant)' }, 401, sec);
    }
    await env.DB.prepare('DELETE FROM csm_admin_tries WHERE rowid = ?').bind(t.id).run();
    void audit(env, ctx, req, 'admin', 'connexion');
    void alert(env, ctx, `connexion au backoffice depuis ${ip || 'une adresse inconnue'}`);
    // « rester connecté » : 30 jours au lieu de 30 minutes (cookie HttpOnly signé, déconnexion possible à tout moment)
    const life = remember === true ? 30 * 86400 : 1800, exp = now + life * 1000;
    const out = json({ ok: true, exp }, 200, { ...sec, 'set-cookie': `csm_admin=${await openSession(env, exp)}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${life}` });
    if (!known) out.headers.append('set-cookie', await knownCookie(env));
    return out;
  }
  if (url.pathname === '/admin/api/logout') {
    // session retirée de la base : une copie du cookie ne sert plus ; { all: true } : toutes les sessions
    const h = req.method === 'POST' ? await sessionOf(req, env) : '', all = h && (await jsonBody(req, 1024)).b?.all === true && await adminOk(req, env);
    if (h) await (all ? env.DB.prepare('DELETE FROM csm_admin_sessions') : env.DB.prepare('DELETE FROM csm_admin_sessions WHERE h = ?').bind(h)).run();
    const out = json({ ok: true }, 200, sec);
    for (const p of ['/admin', '/']) out.headers.append('set-cookie', `csm_admin=; Path=${p}; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
    return out;
  }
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
      const { results: wipes } = await env.DB.prepare(`SELECT w.space, ${WIPE_COLS} FROM ${WIPE_FROM} ORDER BY w.at DESC LIMIT 2000`).all();
      const { results: blocks } = await env.DB.prepare('SELECT space, dev, at, origin, reason FROM csm_device_blocks LIMIT 2000').all();
      const of = (rows, s) => rows.filter(r => r.space === s.space);
      // comptes, machines en attente ou refusées (code court à comparer), empreintes (6 caractères)
      const st = await accountsState(env), signup = await signupState(env), waiting = await Promise.all(st.waiting.map(async ({ h, ...w }) => ({ ...w, code: h ? await shortCode(h) : '' })));
      const accOf = s => { const a = st.accounts.find(r => r.space === s.space); return { ...a, owner: signupOwner(env, s.space, a), kind: a?.kind || 'existant' }; };
      return json({
        defaultMax: defaultLimit ? defaultLimit(env) : null,
        latest: devices.reduce((v, d) => newer(d.ver, v) ? d.ver : v, ''), signup,
        spaces: results.map(s => ({ ...s, account: accOf(s), waiting: of(waiting, s), dropped: of(st.dropped, s)[0]?.n || 0, machines: of(st.machines, s), devices: of(devices, s), wipes: of(wipes, s), deviceBlocks: of(blocks, s) })),
      }, 200, sec);
    }
    if (url.pathname === '/admin/api/audit') {
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      const { results } = await env.DB.prepare('SELECT id, at, actor, ip, action, space, dev, detail FROM csm_audit WHERE id < ? ORDER BY id DESC LIMIT 200').bind(before).all();
      return json({ items: results }, 200, sec);
    }
    if (url.pathname === '/admin/api/invitations') return json({ items: await listInvitations(env), gone: await goneAccounts(env), signup: await signupState(env), billing: await listBilling(env) }, 200, sec);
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
  const got = await jsonBody(req, 64 * 1024), b = got.b && typeof got.b === 'object' ? got.b : {};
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
      await clearSpace(env, space, { ctx, salons: 'close' });
      await env.DB.batch(forgetSpaceStmts(env, space));
      void log('espace inactif effacé', { space, detail: `${who} (inactif depuis plus de ${days} jours)` });
      done++;
    }
    return json({ ok: true, deleted: done, more }, 200, sec);
  }
  if (url.pathname === '/admin/api/billing-code') {
    const code = await billingCode(env, b.sub);
    if (code) void log('code d’abonnement affiché', {});
    return code ? json({ code }, 200, sec) : json({ error: 'code déjà utilisé, ou abonnement terminé' }, 409, sec);
  }
  const did = await adminSignup(env, url.pathname.slice('/admin/api/'.length), b, log, sec); // invitations, fin d'accès, nombre de machines
  if (did) return did;
  const space = String(b.space || '');
  if (!SPACE.test(space)) return json({ error: 'espace invalide' }, 400, sec);
  if (url.pathname === '/admin/api/block') {
    await setSpaceBlock(env, space, !!b.blocked, 'admin', b.reason || '');
    void log(b.blocked ? 'espace bloqué' : 'espace débloqué', { space, detail: b.blocked ? String(b.reason || '') : '' });
    return json({ ok: true }, 200, sec);
  }
  // compte supprimé pour de bon : seulement une fois bloqué par l'administrateur, jamais celui du propriétaire, ni un abonnement en cours
  if (url.pathname === '/admin/api/account-delete') {
    if (b.confirm !== 'SUPPRIMER' || !clearSpace) return json({ error: 'confirmation manquante' }, 400, sec);
    if (await isOwnerSpace(env, space)) return json({ error: 'le compte du propriétaire ne se supprime pas ici' }, 403, sec);
    if ((await env.DB.prepare('SELECT origin FROM csm_blocked WHERE space = ?').bind(space).first())?.origin !== 'admin') return json({ error: 'révoque d’abord son accès' }, 409, sec);
    const acc = await env.DB.prepare('SELECT kind, until FROM csm_accounts WHERE space = ?').bind(space).first();
    if (acc?.kind === 'payant' && (!acc.until || acc.until > Date.now())) return json({ error: 'abonnement en cours : arrête-le d’abord' }, 409, sec);
    const who = await spaceName(env, space);
    await clearSpace(env, space, { ctx, salons: 'close' });
    await env.DB.batch(forgetSpaceStmts(env, space));
    await env.DB.prepare('DELETE FROM csm_invitations WHERE space = ? AND used IS NOT NULL').bind(space).run(); // servie, et son compte n'existe plus
    void log('compte supprimé', { space, detail: who });
    return json({ ok: true }, 200, sec);
  }
  if (url.pathname === '/admin/api/device') {
    const dev = String(b.dev || '');
    if (!DEV.test(dev)) return json({ error: 'machine invalide' }, 400, sec);
    // approve, refuse : machine en attente ; code : le code court affiché dans la liste, vérifié ici (la demande jugée est bien
    // celle qui est accordée)
    if (b.approve === true || b.refuse === true) {
      const name = (await env.DB.prepare('SELECT name FROM csm_device_keys WHERE space = ? AND dev = ?').bind(space, dev).first())?.name || dev;
      const done = b.approve === true ? await approveDevice(env, space, dev, { admin: true, code: b.code ?? '' }) : await refuseDevice(env, space, dev) ? 'ok' : 'none';
      if (done !== 'ok') return json({ error: APPROVE[done][0] }, APPROVE[done][1], sec);
      void log(b.approve === true ? 'machine approuvée' : 'machine refusée', { space, dev, detail: name });
      return json({ ok: true }, 200, sec);
    }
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
      ? (await env.DB.prepare('SELECT dev FROM csm_devices WHERE space = ?1 UNION SELECT dev FROM csm_device_keys WHERE space = ?1').bind(space).all()).results.map(r => r.dev) // retirées de la liste comprises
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
