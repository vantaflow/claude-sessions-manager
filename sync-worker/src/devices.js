// Identité des machines (3.128.0). Chaque machine reçoit du serveur une clé à elle (POST /device), gardée dans le stockage
// sûr de son système et envoyée avec chaque requête (x-csm-dev, x-csm-dev-key) ; ici, seulement son empreinte.
//
// Une version antérieure à la 3.128 n'a pas de clé : elle garde l'accès tant que l'espace n'a ni machine coupée ni effacement en
// cours. Dès qu'il y en a un, seule une clé valable passe (426 sinon) : retirer ou changer l'en-tête ne contourne plus rien,
// et une machine inconnue doit être approuvée par une machine autorisée. Un effacement déclaré terminé (jamais prouvé) n'y
// change rien : la machine visée reste refusée, et une clé reste exigée. Seul un compte qui n'a jamais eu de clé de machine
// rouvre alors aux anciennes versions déjà connues.
// Exception : supprimer l'ancien espace pour changer de code reste possible sans clé, sauf depuis une machine écartée.
//
// Serveur privé (SIGNUP=invite ou closed) : nombre de machines, empreinte matérielle et approbation, src/signup.js.
//
// Limite : qui a le code de synchro a aussi les clés de chiffrement. Machine perdue : changer de code reste la vraie coupure.
import { audit, alert, same, sha256, wipeAnswer, unfinished } from './security.js';
import { count, ipOf, plain } from './limits.js';
import { policy, checkMachine, standing, keyStmts, retireStmts, trimPending, activate, expired, replacedReply, READS, HELD_MS, ADMIT, ASKS_PER_IP, fpOf, osOf, accessFor, banReply, SLOT, logged } from './signup.js';

export const DEV = /^[0-9a-f]{12}$/, DEV_KEY = /^[0-9a-f]{64}$/;
export const DEVICES_MAX = 200; // machines par espace
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
export const devOf = req => { const d = req.headers.get('x-csm-dev') || ''; return DEV.test(d) ? d : ''; };
const keyOf = req => { const k = req.headers.get('x-csm-dev-key') || ''; return DEV_KEY.test(k) ? k : ''; };
const machineOf = req => { try { return decodeURIComponent(req.headers.get('x-csm-machine') || '').replace(/\p{C}/gu, ' ').slice(0, 80); } catch { return ''; } };
const randomHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

// requête acceptée par gate → { dev, verified } (verified : clé de machine valable)
const known = new WeakMap();
// trusted : verified, sauf une machine ajoutée sans approbation chez le propriétaire et pas encore confirmée (need = 'neuve') : elle
// synchronise, mais n'efface, n'approuve et ne change le code qu'au même titre que le code seul
export const whoIs = req => known.get(req) || { dev: '', verified: false, trusted: false, keyed: true };
// le compte a-t-il, ou a-t-il eu, une machine acceptée avec sa clé ? (une simple demande ne compte pas)
const KEYED = `EXISTS (SELECT 1 FROM csm_device_keys k WHERE k.space = ?1 AND (k.used IS NOT NULL OR (k.state = 'ok' AND k.h <> '')))`;
// court code montré sur la machine en attente et dans la liste d'approbation : le nom affiché, lui, est choisi par la machine.
// Tiré de l'empreinte de sa clé, même calcul dans l'app (lib/devicekey.js)
export const shortCode = async h => (await sha256('csm-machine|' + h)).slice(0, 8).toUpperCase().replace(/(.{4})/, '$1-');

// Contrôle de la machine (appelé par gate) : null si elle passe, sinon la réponse à renvoyer. blocked(row) : réponse si
// l'espace est bloqué (après l'effacement : la machine visée doit l'apprendre même si l'espace est bloqué)
export async function identify(req, env, space, { account, blocked, ctx }) {
  const url = new URL(req.url), p = url.pathname, key = keyOf(req);
  // hôte du relais d'une ancienne version : sa machine n'est donnée que dans l'adresse
  const dev = devOf(req) || (p === '/relay' && url.searchParams.get('role') === 'host' && DEV.test(url.searchParams.get('dev') || '') ? url.searchParams.get('dev') : '');
  const r = await env.DB.prepare(`SELECT
    (SELECT at FROM csm_wipes WHERE space = ?1 AND dev = ?2 AND done IS NULL) AS wipeAt,
    (SELECT done FROM csm_wipes WHERE space = ?1 AND dev = ?2 AND done IS NOT NULL) AS wiped,
    (SELECT origin FROM csm_blocked WHERE space = ?1) AS blockedBy, (SELECT reason FROM csm_blocked WHERE space = ?1) AS reason,
    (SELECT origin FROM csm_device_blocks WHERE space = ?1 AND dev = ?2) AS cut,
    (SELECT h FROM csm_device_keys WHERE space = ?1 AND dev = ?2) AS h, (SELECT state FROM csm_device_keys WHERE space = ?1 AND dev = ?2) AS state,
    (SELECT used FROM csm_device_keys WHERE space = ?1 AND dev = ?2) AS used,
    EXISTS (SELECT 1 FROM csm_devices WHERE space = ?1 AND dev = ?2) AS seen, (SELECT COUNT(*) FROM csm_devices WHERE space = ?1) AS machines,
    EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1) OR EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND done IS NULL) AS strict,
    (SELECT prev FROM csm_accounts WHERE space = ?1) AS prev, (SELECT replaced FROM csm_accounts WHERE space = ?1) AS replaced,
    EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND done IS NOT NULL) AS erased, ${KEYED} AS keyed`).bind(space, dev).first();
  const match = !!(r.h && key) && same(await sha256(key), r.h), verified = match && r.state === 'ok', wrong = !!(r.h && key) && !match;
  const fp = await fpOf(req, env); let P = await policy(env, space, dev, fp); // null : serveur ouvert
  const pass = async v => { known.set(req, { dev, verified: v, trusted: v && P?.need !== 'neuve', keyed: !!r.keyed, access: await accessFor(env, space, P) }); return null; };
  // confirmation d'un effacement : toujours reçue (espace bloqué compris), mais seulement de la machine elle-même
  if (p === '/wipe/done') return r.h && !match ? json({ error: 'clé de cette machine absente ou refusée' }, 403) : null;
  if (r.wipeAt) return wipeAnswer(env, space, dev, r.wipeAt);
  if (!account && r.blockedBy) return blocked(r);
  if (r.cut) return json({ error: r.cut === 'compte' ? 'accès de cette machine coupé depuis la page Mon compte' : 'accès de cette machine coupé par l’administrateur', blocked: true, device: true, by: r.cut }, 403);
  if (r.wiped && await unfinished(env, space, dev)) return wipeAnswer(env, space, dev, r.wiped);
  if (r.wiped) return json({ error: 'machine effacée à distance : une autre machine du compte doit la réadmettre', blocked: true, device: true, wiped: true, by: 'compte' }, 403);
  if (P && match && r.state === 'refused') return banReply('admin');
  // changement de code après un vol : l'ancien espace se supprime (et le nouveau se crée) aussi depuis une machine sans clé ou en attente
  if (p === '/device' || p === '/spaces' || (p === '/space' && req.method === 'DELETE')) return pass(verified);
  // serveur privé : demande retirée depuis (trop de demandes) ou clé oubliée : la machine redemande
  // « gone » : une autre installation sur le même ordinateur a pris sa place (réinstallation), ou elle a été retirée du compte
  if (P && key && dev && !r.h && (r.state === null || r.state === 'gone')) return json({ error: 'clé de cette machine inconnue : elle en redemande une', deviceKey: 'refused', again: true }, 403);
  if (wrong) return json({ error: 'clé de cette machine refusée', deviceKey: 'refused' }, 403);
  // demande devenue sans objet (plus rien de coupé ni d'effacé, place libre) : acceptée comme toute nouvelle machine
  let ok = verified;
  if (r.h && key && r.state === 'pending') {
    if (!r.strict && !r.erased && P?.need !== 'accord') ok = await approveDevice(env, space, dev, { P }) === 'ok';
    if (!ok) { const admin = !!P && !P.owner && ['place', 'accord'].includes(P.need) && !P.free; return json({ error: admin ? PENDING_ADMIN : PENDING, pending: true, admin, code: await shortCode(r.h) }, 403); }
  }
  if (!account && !ok) {
    const update = json({ error: 'une machine de ce compte est coupée, effacée ou en cours d’effacement : mets à jour l’application (3.128 ou plus récent) sur celle-ci pour qu’elle soit reconnue', update: true }, 426);
    if (r.strict || (r.erased && (r.keyed || (p !== '/live' && !(r.seen && !r.h))))) return update;
  }
  // nouveau code encore jamais utilisé : mis en service par une machine reconnue seulement (src/signup.js, activate)
  if (P?.prev && ok && !account) {
    const mismatch = await checkMachine(req, env, space, P, { path: p, dev, fp, verified: ok, seen: !!r.seen, h: r.h, keyed: !!r.keyed }); if (mismatch) return mismatch;
    const why = await activate(req, env, ctx, space, P.prev);
    P = await policy(env, space, dev, fp);
    if (why && P.prev) return why === 'bloqué' ? blocked({ blockedBy: 'admin', reason: '' }) : expired();
  }
  // serveur redevenu ouvert : un compte suivi change de code de la même façon, et l'ancien reste en lecture seule
  if (!P && !account && (r.prev || r.replaced)) {
    if (r.prev && await activate(req, env, ctx, space, r.prev) && (await env.DB.prepare('SELECT prev FROM csm_accounts WHERE space = ?').bind(space).first())?.prev) return expired();
    if (r.replaced && req.method !== 'GET' && !READS.test(p) && p !== '/memory/search') return replacedReply();
  }
  if (P && !account) { const no = await checkMachine(req, env, space, P, { path: p, dev, fp, verified: ok, seen: !!r.seen, h: r.h, keyed: !!r.keyed }); if (no) return no; }
  if (dev && !r.seen && r.machines >= DEVICES_MAX) return json({ error: `${DEVICES_MAX} machines au plus : retires-en depuis la page Mon compte` }, 429);
  if (ok && !r.used) await env.DB.prepare('UPDATE csm_device_keys SET used = ? WHERE space = ? AND dev = ? AND used IS NULL').bind(Date.now(), space, dev).run();
  return pass(ok);
}
const PENDING_ADMIN = 'machine à approuver par le propriétaire du serveur : la demande lui est envoyée';
const PENDING = 'machine à approuver depuis une machine déjà autorisée (Réglages › Sécurité) ; si aucune ne le peut, demande à l’administrateur du serveur, ou change de code';

// machines à clé en service, celle-ci exceptée
const ACTIVE = `EXISTS (SELECT 1 FROM csm_device_keys k WHERE k.space = ?1 AND k.dev <> ?2 AND k.state = 'ok' AND k.h <> '' AND k.used IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM csm_device_blocks b WHERE b.space = k.space AND b.dev = k.dev) AND NOT EXISTS (SELECT 1 FROM csm_wipes w WHERE w.space = k.space AND w.dev = k.dev))`;
// Rétablir, annuler, réadmettre, approuver : depuis une machine à clé en service. Le code seul (page Mon compte) ne suffit
// que pour ce qui a été coupé alors que le compte n'avait aucune autre machine à clé (« seule », noté à ce moment-là) : un
// ordinateur volé connaît le code, et rétablirait sinon son propre accès, au besoin en coupant d'abord les autres.
// dev : machine à rétablir ; sans dev (approuver une inconnue) : tout ce qui est coupé doit l'avoir été ainsi
export const ALONE = 'compte-seul', ALONE_BLOCK = 'seule machine du compte';
export const isAlone = async (env, space, dev) => !(await env.DB.prepare(`SELECT ${ACTIVE} AS x`).bind(space, dev).first()).x;
export async function mayLoosen(req, env, space, dev = '') {
  const me = whoIs(req);
  if (me.trusted) return true;
  // aucune clé dans ce compte : la page lève tout ce que l'utilisateur a posé ; jamais ce que l'administrateur a posé
  if (!me.keyed) return !(await env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1 AND (?2 = '' OR dev = ?2) AND origin = 'admin') OR EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND (?2 = '' OR dev = ?2) AND origin = 'admin') AS x`).bind(space, dev).first()).x;
  const r = await env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1 AND (?2 = '' OR dev = ?2) AND NOT (origin = 'compte' AND reason = ?3))
    OR EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND (?2 = '' OR dev = ?2) AND origin <> ?4) AS held`).bind(space, dev, ALONE_BLOCK, ALONE).first();
  return !r.held && (!!dev || await isAlone(env, space, ''));
}
export const LOOSEN = 'à faire depuis Kalyxo Sessions, sur une de tes machines autorisées : Réglages › Sécurité';

// POST /device : clé de cette machine → { token, state } (montrée une seule fois), ou { ok, state } si elle présente déjà la
// sienne. Redonnée tant qu'elle n'a jamais servi (réponse perdue), jamais pour une demande en attente ou approuvée : ce
// serait donner à une autre la place accordée à celle-ci. Sinon 409 : la machine prend un autre identifiant.
// Machine coupée ou effacement dans l'espace : à approuver, sauf une machine déjà connue tant qu'aucune n'a de clé
export async function deviceKeyRoute(req, env, space, ctx) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const dev = devOf(req), key = keyOf(req);
  if (!dev) return json({ error: 'machine invalide' }, 400);
  const cur = await env.DB.prepare('SELECT h, state, used FROM csm_device_keys WHERE space = ? AND dev = ?').bind(space, dev).first();
  if (cur?.h && key && same(await sha256(key), cur.h)) return json({ ok: true, state: cur.state });
  // serveur privé : empreinte d'une machine coupée ou refusée, compte fermé, version trop ancienne ; sinon, a-t-elle sa place ?
  const fp = await fpOf(req, env), P = await policy(env, space, dev, fp);
  if (P?.banned) return banReply(P.banned);
  if (P?.over) return json({ error: 'accès à ce serveur terminé', ended: true, until: P.until }, 403);
  if (P && !P.owner && !P.existing && fp === undefined) return json({ error: 'mets à jour l’application (3.129 ou plus récent)', update: true }, 426);
  const fresh = !cur?.h; // clé redonnée (réponse perdue) : à la même machine seulement, sans revoir sa place
  if (P && !fresh && P.mdev && P.fp !== (fp?.cur ?? null)) return json({ error: 'identifiant de machine déjà pris', taken: true }, 409);
  const seen = P && fresh ? !!(await env.DB.prepare('SELECT 1 AS x FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev).first()) : false;
  const E = fresh ? await standing(env, space, dev, fp, P, seen) : { yes: true };
  const src = P ? (await sha256('csm-ip:' + ipOf(req))).slice(0, 16) : '';
  if (P && !P.owner && !E.yes && await count(env, `demandes:${space}:${src}`, 3600e3) > ASKS_PER_IP) return json({ error: 'trop de demandes pour ce compte : réessaie dans une heure' }, 429);
  const token = randomHex(32), name = machineOf(req), h = await sha256(token);
  const [put, , , , dropped] = await env.DB.batch([env.DB.prepare(`INSERT INTO csm_device_keys (space, dev, h, state, name, at) SELECT ?1, ?2, ?3, CASE
      WHEN NOT ${ADMIT} AND NOT ${SLOT('?8')} THEN 'pending'
      WHEN NOT EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1) AND NOT EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1) THEN 'ok'
      WHEN EXISTS (SELECT 1 FROM csm_devices WHERE space = ?1 AND dev = ?2) AND NOT ${ACTIVE} THEN 'ok' ELSE 'pending' END, ?4, ?5
    WHERE (SELECT COUNT(*) FROM csm_device_keys WHERE space = ?1) < ?6 OR EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2)
    ON CONFLICT(space, dev) DO UPDATE SET h = excluded.h, state = CASE WHEN csm_device_keys.state = 'gone' THEN excluded.state ELSE csm_device_keys.state END, name = excluded.name, at = excluded.at, used = NULL
      WHERE csm_device_keys.h = '' OR (csm_device_keys.used IS NULL AND csm_device_keys.state = 'ok') RETURNING state, EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1) OR EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1) AS tight`)
    .bind(space, dev, h, name, Date.now(), DEVICES_MAX * 2, E.yes ? 1 : 0, fp?.all || '[]', E.again ? 1 : 0, E.first ? 1 : 0), ...(P && fresh ? keyStmts(env, space, dev, h, fp, osOf(req), E, ipOf(req) ? src : '') : [])]);
  const row = put.results?.[0];
  if (!row) return cur ? json({ error: 'identifiant de machine déjà pris', taken: true }, 409) : json({ error: 'trop de machines dans cet espace' }, 429);
  if (dropped?.results?.length) { // réinstallation : l'ancienne clé de cette machine ne sert plus
    for (const d of dropped.results) await cutSockets(env, space, d.dev);
    void audit(env, ctx, req, 'machine', 'machine réinstallée : ancienne clé révoquée', { space, dev, detail: name });
  }
  if (P && fresh && E.legacy && row.state === 'ok') {
    void audit(env, ctx, req, 'machine', 'clé donnée à une machine déjà vue', { space, dev, detail: name });
    void alert(env, ctx, `clé donnée à « ${plain(name || dev)} », machine déjà vue de l'espace ${space.slice(0, 12)}…`, space);
  }
  const need = row.state === 'pending' && P ? (await env.DB.prepare('SELECT need FROM csm_machines WHERE space = ? AND dev = ?').bind(space, dev).first())?.need : '';
  if (P && row.state === 'pending') await trimPending(env, ctx, req, space, dev);
  // compte restreint, première clé : acceptée sans accord (aucune machine n'aurait pu le donner), donc signalée
  if (row.state === 'ok' && row.tight) {
    void audit(env, ctx, req, 'machine', 'clé donnée à une machine connue (compte restreint)', { space, dev, detail: name });
    void alert(env, ctx, `première clé donnée à « ${plain(name || dev)} » dans l'espace restreint ${space.slice(0, 12)}…`, space);
    await announce(env, space, dev, name);
  }
  if (row.state === 'pending') {
    if (!P || await logged(env, space)) void audit(env, ctx, req, 'machine', 'machine à approuver', { space, dev, detail: name });
    void alert(env, ctx, `machine « ${plain(name || dev)} » (${await shortCode(await sha256(token))}) à approuver ${await full(env, space, dev, need) ? "dans l'administration (nombre de machines atteint), " : ''}dans l'espace ${plain(P?.person || space.slice(0, 12) + '…')}`, space);
    await announce(env, space, dev, name);
  }
  return json({ token, state: row.state }, 200, { 'cache-control': 'no-store' });
}
// attend une place libre dans l'offre ? (« place » dit seulement qu'il n'y en avait pas d'office : après une coupure, il peut en rester)
export async function full(env, space, dev, need) {
  if (need !== 'place' && need !== 'accord') return !!need; // « accord » : place libérée par un retrait, une machine du compte approuve
  return !(await env.DB.prepare(`SELECT ${SLOT('?3')} AS free`).bind(space, dev, '[]').first())?.free;
}
const announce = (env, space, dev, name) => (env.HUB ? env.HUB.get(env.HUB.idFromName(space)).fetch(`https://hub/newdev?dev=${dev}&name=${encodeURIComponent(name)}`).catch(() => { }) : null);
// Accord donné à une machine en attente → 'ok', 'none' (aucune demande), 'code' (code court différent de celui de la liste) ou
// 'admin' (hors du nombre de machines du compte : à l'administrateur). admin : lui seul relève aussi un refus.
// used : dès l'accord, la clé approuvée ne peut plus être remplacée
export async function approveDevice(env, space, dev, { P = null, admin = false, code } = {}) {
  const k = await env.DB.prepare('SELECT h, state FROM csm_device_keys WHERE space = ? AND dev = ?').bind(space, dev).first();
  const m = await env.DB.prepare('SELECT fp, was, need FROM csm_machines WHERE space = ? AND dev = ?').bind(space, dev).first(), joined = k?.state === 'ok' && m?.need === 'neuve';
  if (!k?.h || (k.state !== 'pending' && !joined && !(admin && k.state === 'refused'))) return 'none';
  if (code !== undefined && !same(String(code || '').toUpperCase(), await shortCode(k.h))) return 'code';
  // machine déjà admise chez le propriétaire : confirmée
  if (joined) { await env.DB.prepare(`UPDATE csm_machines SET need = '' WHERE space = ? AND dev = ?`).bind(space, dev).run(); return 'ok'; }
  const free = admin || !P || P.owner ? 1 : 0;
  const out = await env.DB.prepare(`UPDATE csm_device_keys SET state = 'ok', used = ?3 WHERE space = ?1 AND dev = ?2 AND h = ?4 AND state = ?5
    AND (?6 = 1 OR NOT EXISTS (SELECT 1 FROM csm_machines WHERE space = ?1 AND dev = ?2 AND need IN ('place', 'accord')) OR ${SLOT('?7')})`).bind(space, dev, Date.now(), k.h, k.state, free, JSON.stringify(m?.fp ? [m.fp] : [])).run();
  if (!out.meta?.changes) return 'admin';
  if (m) await env.DB.batch([...(m.was ? retireStmts(env, space, m.was) : []), env.DB.prepare(`UPDATE csm_machines SET need = '', was = '' WHERE space = ? AND dev = ?`).bind(space, dev),
    ...(admin ? [env.DB.prepare(`UPDATE csm_accounts SET hold = MAX(hold, ?), trusted = CASE WHEN trusted = 0 THEN 2 ELSE trusted END WHERE space = ? AND prev <> ''`).bind(Date.now() + HELD_MS, space)] : [])]);
  return 'ok';
}
export const APPROVE = { none: ['aucune demande pour cette machine', 404], code: ['code différent de celui de la liste : actualise, puis compare-le avec celui affiché par la machine', 409], admin: ['nombre de machines atteint : seul le propriétaire du serveur peut approuver celle-ci', 403] };
// refus de l'administrateur : cette machine seule, sans restreindre les autres machines du compte
export const refuseDevice = async (env, space, dev) => (await env.DB.prepare(`UPDATE csm_device_keys SET state = 'refused' WHERE space = ? AND dev = ? AND state = 'pending'`).bind(space, dev).run()).meta?.changes > 0;

// Geste sur une machine (couper, effacer, renommer, oublier…) : identifiant connu de l'espace, et nombre borné par heure ; au
// code seul (page Mon compte), un compteur à part de celui de chaque machine reconnue. null, ou la réponse à renvoyer
const ACTS_PER_HOUR = 60;
// couper et effacer (stop) ont un compteur par machine visée : les autres gestes ne peuvent pas les empêcher
export async function mayAct(req, env, space, dev, stop = false, proved = false) {
  const r = await env.DB.prepare(`SELECT ${['csm_devices', 'csm_device_keys', 'csm_device_blocks', 'csm_wipes'].map(t => `EXISTS (SELECT 1 FROM ${t} WHERE space = ?1 AND dev = ?2)`).join(' OR ')} AS x`).bind(space, dev).first();
  if (!r.x) return json({ error: 'machine inconnue de cet espace' }, 404);
  if (proved) return null; // code de secours vérifié (src/security.js)
  const me = whoIs(req);
  return await count(env, `gestes:${space}:${me.verified ? me.dev : ''}${stop ? ':arret:' + dev : ''}`, 3600e3) > ACTS_PER_HOUR ? json({ error: 'trop de changements cette heure-ci, réessaie plus tard' }, 429) : null;
}

// ---------------------------------------------------------------- coupure immédiate
// relais, pilotes web et temps réel fermés : tout l'espace (dev absent), ou tout sauf les autres machines à clé (Hub, /cut)
export const cutSockets = (env, space, dev = '') => (env.HUB ? env.HUB.get(env.HUB.idFromName(space)).fetch('https://hub/cut?dev=' + dev).catch(() => { }) : null);
// navigateurs « restés connectés » (page Mon compte) : celui d'un ordinateur perdu ne rouvre plus le code
export const dropBrowsers = (env, space) => env.DB.prepare('DELETE FROM csm_browser_sessions WHERE space = ?').bind(space).run();

// ---------------------------------------------------------------- « rester connecté » de la page Mon compte
// Le navigateur garde le code chiffré, le serveur garde la clé qui l'ouvre (k), derrière un cookie HttpOnly : ni l'un ni
// l'autre n'a le code. POST (clé d'accès) : nouvelle session ; GET (cookie) → { k, exp } ; DELETE (cookie) : oubliée
const COOKIE = /(?:^|;\s*)csm_compte=([0-9a-f]{64})(?:;|$)/, BROWSER_MS = 30 * 864e5, BROWSERS_MAX = 20;
const setCookie = (v, age) => `csm_compte=${v}; Path=/account/session; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
export async function browserSession(req, env, space) {
  const now = Date.now(), c = COOKIE.exec(req.headers.get('cookie') || '')?.[1], sec = { 'cache-control': 'no-store' };
  if (req.method === 'POST') {
    const id = randomHex(32), k = randomHex(32), exp = now + BROWSER_MS;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM csm_browser_sessions WHERE exp < ?').bind(now),
      env.DB.prepare('DELETE FROM csm_browser_sessions WHERE h IN (SELECT h FROM csm_browser_sessions WHERE space = ? ORDER BY created DESC LIMIT -1 OFFSET ?)').bind(space, BROWSERS_MAX - 1),
      env.DB.prepare('INSERT INTO csm_browser_sessions (h, space, k, created, exp) VALUES (?, ?, ?, ?, ?)').bind(await sha256(id), space, k, now, exp),
    ]);
    return json({ k, exp }, 200, { ...sec, 'set-cookie': setCookie(id, BROWSER_MS / 1000) });
  }
  if (req.method === 'DELETE') {
    if (c) await env.DB.prepare('DELETE FROM csm_browser_sessions WHERE h = ?').bind(await sha256(c)).run();
    return json({ ok: true }, 200, { ...sec, 'set-cookie': setCookie('', 0) });
  }
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  const row = c && await env.DB.prepare('SELECT k, exp FROM csm_browser_sessions WHERE h = ? AND exp > ?').bind(await sha256(c), now).first();
  return row ? json({ k: row.k, exp: row.exp }, 200, sec) : json({ error: 'pas de session' }, 404, sec);
}
