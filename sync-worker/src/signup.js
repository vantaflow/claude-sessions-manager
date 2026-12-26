// Inscription et machines d'un serveur privé (3.129.0).
// SIGNUP = open (défaut : rien de ce fichier ne s'applique) | invite (un code d'invitation par compte) | closed. Une valeur
// inconnue vaut closed. SIGNUP_CONTACT (facultatif) : à qui demander un code. OWNER_SPACE : empreinte de l'espace du
// propriétaire du serveur, jamais limité (sauf l'ancien code, une fois remplacé). MACHINE_SECRET (facultatif, hors base) : mêlé aux empreintes gardées.
//
// Hors « open », chaque compte a un nombre de machines ; au-delà, l'administrateur approuve. Une machine est reconnue à sa
// clé (src/devices.js) ET à son empreinte matérielle (x-csm-fp) : HMAC des numéros du matériel, fait par l'app avec le sel de
// GET /signup ; le serveur n'en garde que l'empreinte. Clé copiée ailleurs : empreinte différente, refus. Même machine
// réinstallée : acceptée, son ancienne clé tombe. Une empreinte se falsifie dans un client modifié : seule, elle n'ouvre rien.
//
// Comptes d'avant les invitations (sans ligne csm_accounts) : gardés ; leurs machines sont enregistrées à leur passage.
import { audit, alert, sha256 } from './security.js';
import { count, ipOf, plain } from './limits.js';
import { placesStmt, resumeStmt } from './billing.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const HOUR = 3600e3;
export const DAY = 864e5, GRACE_MS = 30 * DAY, READ_MS = 30 * DAY;
const HEX64 = /^[0-9a-f]{64}$/;
export const modeOf = env => { const v = String(env.SIGNUP ?? '').trim().toLowerCase(); return !v || v === 'open' ? 'open' : v === 'invite' ? 'invite' : 'closed'; };
export const managed = env => modeOf(env) !== 'open';
export const contactOf = env => String(env.SIGNUP_CONTACT || '').replace(/\p{C}/gu, ' ').trim().slice(0, 200);
// un seul propriétaire à la fois : OWNER_SPACE, ou le compte qui en est la suite par changement de code
const ownerOf = env => { const s = String(env.OWNER_SPACE || '').trim().toLowerCase(); return HEX64.test(s) ? s : ''; };
export const ownerSet = env => !!ownerOf(env);
export const isOwner = (env, space, row) => { const o = ownerOf(env); return !!o && !row?.replaced && (space === o || row?.owner === o); };

const hexOf = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
// forme gardée en base : la valeur seule, ou « s<marque>:HMAC » avec MACHINE_SECRET (une copie de la base ne permet alors pas de
// retrouver un numéro de série par essais). La marque désigne le secret : ajouté, changé ou retiré, une machine reconnue à sa
// clé est enregistrée de nouveau à son passage, sans approbation
async function sealed(env, v, secret = String(env.MACHINE_SECRET || '')) {
  if (secret.length < 16) return v;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 's' + (await sha256('csm-marque|' + secret)).slice(0, 6) + ':' + hexOf(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(v)));
}
const idForm = (env, id) => sealed(env, id);
// empreinte reçue → undefined (version qui n'en envoie pas), ou { cur : forme à garder ('' : aucune valeur utilisable), all :
// JSON des formes reconnues (entière et identifiant, avec et sans secret) }
export async function fpOf(req, env) {
  const v = req.headers.get('x-csm-fp');
  if (v === '-') return { cur: '', plain: '', all: '[]' };
  if (!HEX64.test(v || '')) return undefined;
  const plain = await sha256('csm-fp|' + v), id = plain.slice(0, 16), cur = await sealed(env, plain), old = String(env.MACHINE_SECRET_OLD || ''); // secret précédent (facultatif) : encore reconnu
  return { cur, plain, all: JSON.stringify([...new Set([cur, plain, await idForm(env, id), id, ...(old ? [await sealed(env, plain, old), await sealed(env, id, old)] : [])])]) };
}
const markOf = v => /^s[0-9a-f]{6}:/.exec(v || '')?.[0] || '';
// valeur gardée avec un secret qu'on n'a plus : illisible, donc à enregistrer de nouveau (jamais un refus)
const matches = (stored, fp) => stored === fp.cur || (!!fp.cur && fp.all.includes(`"${stored}"`));
const stale = (stored, fp) => stored === null || (!!fp?.cur && !!markOf(stored) && !fp.all.includes(`"${markOf(stored)}`));
export const osOf = req => ({ mac: 'macOS', win: 'Windows', linux: 'Linux' })[req.headers.get('x-csm-os')] || '';
// identifiant montré par l'app (« Identifiant de cette machine ») : 16 premiers caractères, même calcul (lib/machineid.js)
export const machineIdOf = v => { const s = String(v || '').toLowerCase().replace(/[\s-]/g, ''); return /^[0-9a-f]{16}$/.test(s) ? s : ''; };

async function serverValue(env, k, make) {
  const get = () => env.DB.prepare('SELECT v FROM csm_server WHERE k = ?').bind(k).first();
  const cur = await get();
  if (cur) return cur.v;
  await env.DB.prepare('INSERT OR IGNORE INTO csm_server (k, v) VALUES (?, ?)').bind(k, make()).run();
  return (await get()).v; // une autre requête a pu l'écrire en même temps : la valeur gardée est la même pour tous
}
const randomHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
export const sinceOf = async env => Number(await serverValue(env, 'since', () => String(Date.now())));

// GET /signup (public) : ce que l'app doit savoir avant de créer un code
export async function signupInfo(env) {
  const mode = modeOf(env);
  if (mode === 'open') return json({ mode });
  await sinceOf(env);
  return json({ mode, contact: contactOf(env), salt: await serverValue(env, 'salt', () => randomHex(32)) });
}

// ---------------------------------------------------------------- places d'un compte
// ?1 : espace, ?2 : machine, F : paramètre de ses empreintes (JSON). Prises : machines vues ou à clé (une machine coupée
// garde la sienne), machines attendues. Vrai s'il en reste une
const IN = (col, F) => `${col} IN (SELECT value FROM json_each(${F}))`;
const slot = F => `(COALESCE((SELECT held FROM csm_accounts WHERE space = ?1), 0) = 0
  AND (SELECT COUNT(*) FROM (SELECT dev FROM csm_devices WHERE space = ?1 AND dev <> ?2 UNION SELECT dev FROM csm_device_keys WHERE space = ?1 AND dev <> ?2 AND state = 'ok' AND h <> ''))
  + (SELECT COUNT(*) FROM csm_machines_ok o WHERE o.space = ?1 AND o.src <> 'admin' AND NOT ${IN('o.fp', F)}) < COALESCE((SELECT machines FROM csm_accounts WHERE space = ?1), 0))`;
export const SLOT = slot;
// places prises : même calcul, sans machine mise à part
export const SLOT_USED = `((SELECT COUNT(*) FROM (SELECT dev FROM csm_devices WHERE space = ?1 UNION SELECT dev FROM csm_device_keys WHERE space = ?1 AND state = 'ok' AND h <> '')) + (SELECT COUNT(*) FROM csm_machines_ok o WHERE o.space = ?1 AND o.src <> 'admin'))`;
const NOT_OUT = `NOT EXISTS (SELECT 1 FROM csm_device_blocks b WHERE b.space = k.space AND b.dev = k.dev) AND NOT EXISTS (SELECT 1 FROM csm_wipes w WHERE w.space = k.space AND w.dev = k.dev)`;

// règles du compte pour cette machine → null si le serveur est ouvert
export async function policy(env, space, dev, fp) {
  if (!managed(env)) return null;
  const get = () => env.DB.prepare(`SELECT (SELECT v FROM csm_server WHERE k = 'since') AS since, a.space AS row, a.person, a.kind, a.until, a.owner, a.prev, a.replaced, a.trusted, m.dev AS mdev, m.fp AS fp, COALESCE(m.need, '') AS need, ${slot('?3')} AS free,
      EXISTS (SELECT 1 FROM csm_devices WHERE space = ?1) AS anyDev, EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1) AS anyKey,
      EXISTS (SELECT 1 FROM csm_devices d WHERE d.space = ?1 AND NOT EXISTS (SELECT 1 FROM csm_device_keys k WHERE k.space = d.space AND k.dev = d.dev AND k.h <> '')) AS legacy,
      (SELECT COALESCE((SELECT b.origin FROM csm_device_blocks b WHERE b.space = x.space AND b.dev = x.dev), CASE WHEN k.state = 'refused' THEN 'admin' END) FROM csm_machines x LEFT JOIN csm_device_keys k ON k.space = x.space AND k.dev = x.dev
        WHERE x.space = ?1 AND ${IN('x.fp', '?3')} AND x.dev <> ?2 AND (k.state = 'refused' OR EXISTS (SELECT 1 FROM csm_device_blocks b WHERE b.space = x.space AND b.dev = x.dev)) LIMIT 1) AS banned
    FROM (SELECT 1) LEFT JOIN csm_accounts a ON a.space = ?1 LEFT JOIN csm_machines m ON m.space = ?1 AND m.dev = ?2`).bind(space, dev, fp?.all || '[]').first();
  let r = await get();
  // pas encore en service : les droits sont ceux du compte remplacé, à cet instant
  if (r.prev) { await env.DB.prepare(`UPDATE csm_accounts SET ${RIGHTS} WHERE space = ?1 AND prev <> ''`).bind(space).run(); r = await get(); }
  const now = Date.now(), owner = isOwner(env, space, r), until = owner ? null : r.until;
  const since = Number(r.since) || await sinceOf(env);
  return { ...r, owner, fp: r.fp ?? null, existing: !r.row || r.kind === 'existant', first: !r.row && !r.anyDev && !r.anyKey, grace: now < since + GRACE_MS && !r.prev && (!r.row || r.trusted === 1),
    until, over: !!until && now > until + READ_MS, readonly: (!!until && now > until) || !!r.replaced };
}
const ROOT = c => `(SELECT p.${c} FROM csm_accounts p WHERE p.space = csm_accounts.prev)`;
const RIGHTS = `until = ${ROOT('until')}, machines = MAX(base, COALESCE(${ROOT('machines')}, 0)), person = COALESCE(${ROOT('person')}, person), kind = COALESCE(${ROOT('kind')}, kind)`;
const day = t => new Date(t).toISOString().slice(0, 10).split('-').reverse().join('/');
// abonnement du compte (et de sa suite, après un changement de code) → { status, machines }, null sinon
export const planOf = (env, space) => env.DB.prepare(`SELECT b.status, b.machines FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE i.space IS NOT NULL AND ${LINE('i.space')} = ${LINE('?1')} ORDER BY b.until DESC LIMIT 1`).bind(space).first();
// fin d'accès annoncée à l'app. Abonnement qui se renouvelle seul : rien à annoncer (sinon un rappel chaque mois, à tort)
export async function accessFor(env, space, P) {
  const a = accessOf(P);
  if (!a || P.kind !== 'payant' || (!P.readonly && P.until - Date.now() > 15 * 864e5)) return a;
  const plan = await planOf(env, space);
  if (!plan) return a;
  return plan.status === 'actif' && !P.readonly ? null : { ...a, plan: plan.status };
}
export const accessOf = P => (P?.until ? { until: P.until, readonly: P.readonly, closes: P.until + READ_MS } : null);
const overReply = P => json({ error: `accès à ce serveur terminé le ${day(P.until)} : demande une prolongation à son propriétaire (tes données sont gardées)`, ended: true, until: P.until }, 403);
export const banReply = by => json({ error: by === 'compte' ? 'accès de cette machine coupé depuis la page Mon compte' : 'accès de cette machine refusé par le propriétaire du serveur', blocked: true, device: true, by }, 403);
// compte dont l'accès est fermé ? (accès sans machine : jeton de la mémoire, application connectée, lien web)
export async function overStop(env, space) {
  if (!managed(env)) return null;
  const a = await env.DB.prepare('SELECT until, owner, replaced FROM csm_accounts WHERE space = ?').bind(space).first();
  return a?.until && !isOwner(env, space, a) && Date.now() > a.until + READ_MS ? overReply(a) : null;
}

// SQL : le compte sp (expression) est-il fermé ? (salons, copie Google Drive)
export const closedSql = (env, sp) => (managed(env) ? `EXISTS (SELECT 1 FROM csm_accounts z WHERE z.space = ${sp} AND z.until < ${Date.now() - READ_MS} AND NOT (z.replaced IS NULL AND '${ownerOf(env)}' IN (z.space, z.owner) AND '${ownerOf(env)}' <> ''))` : '0');

export const replacedReply = () => json({ error: 'ce code a été remplacé : lecture seule', readonly: true, until: 0 }, 403);
// requêtes encore admises en lecture seule : lire, et ce qui n'ajoute rien (effacer une machine, sa clé, pilotage)
export const READS = /^\/(wipe|web-request|web-access|device)(\/|$)/;
// Contrôle d'un serveur privé, une fois l'identité lue (src/devices.js, identify) : null si la requête passe, sinon la réponse
export async function checkMachine(req, env, space, P, { path, dev, fp, verified, seen, h, keyed }) {
  if (P.over && !path.startsWith('/wipe')) return overReply(P);
  if (!P.owner) {
    if (verified) {
      if (fp === undefined && P.fp && !stale(P.fp, fp)) return json({ error: 'mets à jour l’application (3.129 ou plus récent) sur cette machine', update: true, hardware: true }, 426);
      if (fp !== undefined && !stale(P.fp, fp) && !matches(P.fp, fp)) return json({ error: 'cette clé appartient à une autre machine', hardware: true }, 403);
    } else {
      if (P.banned) return banReply(P.banned);
      // page Mon compte ouverte dans un navigateur : pas une machine
      const page = !dev && (path === '/web-request' || /^\/web-access\/[0-9a-f]{32}\/open$/.test(path));
      const old = P.existing && P.grace && (dev ? !h && (seen || P.free || P.first) : P.legacy || !keyed);
      if (!page && !old) return json({ error: 'mets à jour l’application (3.129 ou plus récent) sur cette machine pour qu’elle soit reconnue par ce serveur', update: true }, 426);
    }
  }
  if (!P.owner || P.replaced) {
    if (P.readonly && req.method !== 'GET' && !READS.test(path) && path !== '/memory/search') {
      return P.replaced ? replacedReply() : json({ error: `accès terminé le ${day(P.until)} : lecture seule jusqu’au ${day(P.until + READ_MS)}`, readonly: true, until: P.until || 0 }, 403);
    }
  }
  if (verified && fp !== undefined && P.fp !== fp.cur) await saveMachine(env, space, dev, { fp: fp.cur, os: osOf(req) });
  return null;
}
// empreinte lue ou changée : l'accord attendu (need, was) ne bouge pas, seule une approbation le lève
const saveMachine = (env, space, dev, { fp, os }) => env.DB.prepare(`INSERT INTO csm_machines (space, dev, fp, os, need, was, at) VALUES (?1, ?2, ?3, ?4, '', '', ?5)
  ON CONFLICT(space, dev) DO UPDATE SET fp = excluded.fp, os = excluded.os, at = excluded.at`).bind(space, dev, fp, os, Date.now()).run();

// ---------------------------------------------------------------- machine qui demande sa clé (POST /device)
const REINSTALLS_PER_DAY = 2, LEGACY_MS = 30 * DAY; // au-delà (deux machines au même matériel, machine virtuelle copiée) : à approuver
// Lecture seule : ce qui est pris (place, machine attendue, machine remplacée) l'est dans l'écriture même de la clé (keyStmts)
// → { yes : admise d'office, again : même matériel déjà en service (réinstallation), legacy : machine vue avant, sans clé }
export async function standing(env, space, dev, fp, P, seen) {
  if (!P) return { yes: true };
  const own = P.owner ? { yes: true, owner: true } : {}; // propriétaire : toujours admise, mais à confirmer si rien d'autre ne la fait connaître
  if (P.existing && seen && P.grace) return { ...own, yes: true, legacy: true };
  if (P.first) return { ...own, first: true };
  if (!fp?.cur) return own;
  const old = await env.DB.prepare(`SELECT 1 AS x ${SAME_HW}`).bind(space, dev, fp.all).first();
  return { ...own, again: !!old && await count(env, `reinstallation:${space}:${fp.cur}`, DAY) <= REINSTALLS_PER_DAY };
}
// autre machine en service au même matériel (?1 espace, ?2 machine, ?3 empreintes)
const SAME_HW = `FROM csm_machines m JOIN csm_device_keys k ON k.space = m.space AND k.dev = m.dev WHERE m.space = ?1 AND m.dev <> ?2 AND ${IN('m.fp', '?3')} AND k.state = 'ok' AND k.h <> '' AND ${NOT_OUT}`;
// admise ? (dans l'INSERT de la clé) : ?7 d'office, ?8 empreintes, ?9 réinstallation permise, ?10 première machine d'un compte
export const ADMIT = `(?7 = 1 OR EXISTS (SELECT 1 FROM csm_machines_ok o WHERE o.space = ?1 AND ${IN('o.fp', '?8')}) OR (?9 = 1 AND EXISTS (SELECT 1 ${SAME_HW.replaceAll('?3', '?8')}))
  OR (?10 = 1 AND NOT EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev <> ?2)))`;
// écritures qui accompagnent la clé h, dans la même transaction : fiche de la machine, attente consommée, ancienne clé révoquée
export function keyStmts(env, space, dev, h, fp, os, E, src = '') {
  const all = fp?.all || '[]', mine = `EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2 AND h = ?4)`, q = (sql, ...more) => env.DB.prepare(sql).bind(space, dev, all, h, ...more);
  const old = `space = ?1 AND ?5 = 1 AND EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2 AND h = ?4 AND state = 'ok') AND dev IN (SELECT m.dev ${SAME_HW})`;
  const again = E.again ? 1 : 0;
  return [
    q(`INSERT INTO csm_machines (space, dev, fp, os, src, need, was, at) SELECT ?1, ?2, ?6, ?7, ?11, CASE WHEN ?8 = 1 OR EXISTS (SELECT 1 FROM csm_machines_ok o WHERE o.space = ?1 AND ${IN('o.fp', '?3')}) OR (?5 = 1 AND EXISTS (SELECT 1 ${SAME_HW})) THEN '' ELSE ?10 END,
        CASE WHEN ?5 = 1 AND EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?1 AND dev = ?2 AND h = ?4 AND state = 'pending') THEN COALESCE((SELECT m.dev ${SAME_HW} LIMIT 1), '') ELSE '' END, ?9 WHERE ${mine}
      ON CONFLICT(space, dev) DO UPDATE SET fp = excluded.fp, os = excluded.os, need = excluded.need, was = excluded.was, src = excluded.src, at = excluded.at`, again, fp ? fp.cur : null, os, (E.yes && !E.owner) || E.legacy || E.first ? 1 : 0, Date.now(), E.owner ? 'neuve' : 'place', src),
    q(`DELETE FROM csm_machines_ok WHERE space = ?1 AND ${IN('fp', '?3')} AND ${mine}`),
    q(`DELETE FROM csm_devices WHERE ${old}`, again),
    q(`UPDATE csm_device_keys SET used = COALESCE(used, at), h = '', state = 'gone' WHERE ${old} RETURNING dev`, again),
  ];
}
// fiches des machines sans clé en vigueur (remplacées, retirées)
export const retireStmts = (env, space, dev) => [
  env.DB.prepare(`UPDATE csm_device_keys SET used = COALESCE(used, at), h = '', state = 'gone' WHERE space = ? AND dev = ?`).bind(space, dev),
  env.DB.prepare('DELETE FROM csm_devices WHERE space = ? AND dev = ?').bind(space, dev),
  env.DB.prepare('DELETE FROM csm_machines WHERE space = ? AND dev = ?').bind(space, dev),
];
// Demandes en attente : PENDING_MAX par compte, les plus anciennes cèdent la place (journal, alerte, et marque dans
// l'administration : personne ne chasse une demande sans que cela se voie) ; la machine chassée l'apprend et redemande
// ASKS_PER_IP : nouvelles demandes par heure et par adresse ; aucune borne commune (les demandes des autres n'empêchent jamais la
// vraie machine de redemander). PER_SRC : place d'une adresse dans la liste
export const PENDING_MAX = 10, ASKS_PER_IP = 12;
const PER_SRC = 3, DROPS_LOGGED = 50;
// demandes notées au journal : 50 par heure et par compte, au-delà la demande est servie sans ligne de plus
export const logged = async (env, space) => await count(env, 'demandes:' + space, HOUR) <= DROPS_LOGGED;
export async function trimPending(env, ctx, req, space, dev) {
  const { results } = await env.DB.prepare(`DELETE FROM csm_device_keys WHERE space = ?1 AND state = 'pending' AND dev <> ?2 AND dev NOT IN (SELECT dev FROM (SELECT k.dev, k.at, k.rowid AS r, ROW_NUMBER() OVER (PARTITION BY COALESCE(NULLIF(m.src, ''), k.dev) ORDER BY k.at DESC, k.rowid DESC) AS rk
      FROM csm_device_keys k LEFT JOIN csm_machines m ON m.space = k.space AND m.dev = k.dev WHERE k.space = ?1 AND k.state = 'pending' AND k.dev <> ?2) WHERE rk <= ?4 ORDER BY rk, at DESC, r DESC LIMIT ?3) RETURNING dev, name`).bind(space, dev, PENDING_MAX - 1, PER_SRC).all();
  for (const r of results) {
    await env.DB.prepare('DELETE FROM csm_machines WHERE space = ? AND dev = ?').bind(space, r.dev).run();
    if (await count(env, 'retirees:' + space, HOUR) <= DROPS_LOGGED) void audit(env, ctx, req, 'machine', DROPPED, { space, dev: r.dev, detail: r.name });
  }
  if (results.length) void alert(env, ctx, `plus de ${PENDING_MAX} machines en attente dans l'espace ${space.slice(0, 12)}… : les plus anciennes demandes sont retirées`, space);
}
const DROPPED = 'demande de machine retirée';

// ---------------------------------------------------------------- codes d'invitation
const CODE = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // ni 0, 1, I ni O : 32 signes, 80 bits pour 16
export const codeFrom = bytes => [...bytes.slice(0, 16)].map(x => CODE[x & 31]).join('');
const freshCode = () => codeFrom(crypto.getRandomValues(new Uint8Array(16)));
export const cleanCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
export const hashCode = v => sha256('csm-invitation|' + cleanCode(v));
const TRIES_IP = 10, TRIES_ALL = 500;
export const PRIVATE = 'Ce serveur est privé : demande un code d’invitation à son propriétaire';
const text = (v, n) => String(v ?? '').replace(/\p{C}/gu, ' ').trim().slice(0, n);
const whole = (v, min, max) => (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : null);

export const needInvite = env => { const c = contactOf(env), closed = modeOf(env) === 'closed';
  return json({ error: `${closed ? 'Ce serveur n’accepte pas de nouveau compte' : PRIVATE}${c ? ` (${c})` : ''}. Pour changer de code, mets d’abord à jour l’application (3.129 ou plus récent).`, signup: modeOf(env), contact: c }, 403); };
// essai compté avant toute lecture : 10 par heure et par adresse. En tout, au-delà de TRIES_ALL : alerte seulement (un refus
// laisserait n'importe qui bloquer les vrais codes ; 80 bits ne se devinent pas)
export async function inviteTries(req, env, ctx) {
  if (await count(env, 'invitation:' + await sha256('csm-ip:' + ipOf(req)), HOUR) > TRIES_IP) return json({ error: 'trop d’essais : réessaie dans une heure' }, 429);
  if (await count(env, 'invitations', HOUR) === TRIES_ALL) void alert(env, ctx, `${TRIES_ALL} essais de codes d'invitation en une heure (toutes adresses)`);
  return null;
}
// Compte créé avec un code : le code est pris et l'espace créé dans la même transaction. Même réponse pour un code inconnu,
// expiré, révoqué, déjà pris ou réservé à une autre machine
export async function joinWithInvite(req, env, ctx, auth, code, ipHash) {
  const h = await hashCode(code), now = Date.now(), fp = await fpOf(req, env);
  if (fp === undefined) return json({ error: 'mets à jour l’application (3.129 ou plus récent)' }, 426);
  const mine = 'FROM csm_invitations i WHERE i.h = ?1 AND i.space = ?2 AND i.used = ?3';
  const [took] = await env.DB.batch([
    env.DB.prepare(`UPDATE csm_invitations SET used = ?3, space = ?2 WHERE h = ?1 AND used IS NULL AND revoked IS NULL AND exp > ?3 AND (machine = '' OR ${IN('machine', '?4')})
      AND NOT EXISTS (SELECT 1 FROM csm_spaces WHERE space = ?2) AND NOT EXISTS (SELECT 1 FROM csm_revoked WHERE h = ?2) AND (line = '' OR NOT EXISTS (${ACTIVE_IN('csm_invitations.line')}))`).bind(h, auth, now, fp.all),
    env.DB.prepare(`INSERT INTO csm_spaces (space, createdAt, ipHash) SELECT ?2, ?3, ?4 ${mine} ON CONFLICT(space) DO NOTHING`).bind(h, auth, now, ipHash),
    env.DB.prepare(`INSERT INTO csm_accounts (space, line, person, kind, until, machines, owner, at) SELECT ?2, CASE WHEN i.line = '' THEN ?2 ELSE i.line END, i.person, i.kind, CASE WHEN i.until IS NOT NULL THEN i.until WHEN i.months > 0 THEN CAST(strftime('%s', ?3 / 1000, 'unixepoch', '+' || i.months || ' months') AS INTEGER) * 1000 END, i.machines, i.owner, ?3 ${mine} ON CONFLICT(space) DO NOTHING`).bind(h, auth, now),
    env.DB.prepare(`INSERT INTO csm_admin_labels (space, label) SELECT ?2, i.person ${mine} ON CONFLICT(space) DO NOTHING`).bind(h, auth, now),
    env.DB.prepare(`INSERT INTO csm_machines_ok (space, fp, src, at) SELECT ?2, ?4, 'invitation', ?3 ${mine} AND ?4 <> '' ON CONFLICT DO NOTHING`).bind(h, auth, now, fp.cur),
  ]);
  if (!took.meta?.changes) {
    // réponse perdue : le même code de synchro redemandé avec la même invitation
    const again = await env.DB.prepare('SELECT 1 AS x FROM csm_invitations i JOIN csm_spaces s ON s.space = i.space WHERE i.h = ? AND i.space = ? AND i.used > ?').bind(h, auth, now - 30 * 24 * HOUR).first();
    return again ? json({ ok: true }) : json({ error: 'code d’invitation refusé : inconnu, expiré, déjà utilisé ou réservé à une autre machine', signup: modeOf(env), contact: contactOf(env) }, 403);
  }
  const who = (await env.DB.prepare('SELECT person FROM csm_accounts WHERE space = ?').bind(auth).first())?.person || '';
  void audit(env, ctx, req, 'serveur', 'compte créé sur invitation', { space: auth });
  void alert(env, ctx, `invitation de « ${plain(who)} » utilisée : compte créé`);
  return json({ ok: true });
}

// ---------------------------------------------------------------- changement de code
// Deux temps. succeed : espace préparé, rattaché au compte en service (jamais à un autre espace préparé), un seul à la fois,
// inutilisable sans machine reconnue. activate : à son premier usage par une machine reconnue, il prend les droits du moment
// et l'ancien passe en lecture seule, dans la même transaction : un compte n'en devient jamais deux.
// À la suppression de l'ancien espace, la même bascule a lieu avant l'effacement (removable).
// préparé et jamais utilisé : gardé une heure ; trente jours une fois une machine approuvée, ou l'ancien compte supprimé
const HOLD_MS = HOUR; export const HELD_MS = 30 * DAY;
// lignée du compte R (expression SQL) et compte actif d'une lignée K : un seul à la fois
export const LINE = R => `COALESCE((SELECT NULLIF(l.line, '') FROM csm_accounts l WHERE l.space = ${R}), ${R})`;
// geste de l'administrateur sur un compte payant (relu à chaque paiement, src/billing.js) : { until } (null : illimité) ou { machines }
const giftStmt = (env, space, g) => (g.machines === undefined
  ? env.DB.prepare(`INSERT INTO csm_gifts (line, until) SELECT ${LINE('?1')}, ?2 FROM csm_accounts WHERE space = ?1 AND kind = 'payant' AND replaced IS NULL AND prev = '' AND gone IS NULL ON CONFLICT(line) DO UPDATE SET until = excluded.until`).bind(space, g.until)
  : env.DB.prepare(`INSERT INTO csm_gifts (line, machines) SELECT ${LINE('?1')}, ?2 FROM csm_accounts WHERE space = ?1 AND kind = 'payant' AND replaced IS NULL AND prev = '' AND gone IS NULL ON CONFLICT(line) DO UPDATE SET machines = excluded.machines, mend = 0`).bind(space, g.machines));
const ACTIVE_IN = K => `SELECT c.space FROM csm_accounts c WHERE (c.line = ${K} OR c.space = ${K}) AND c.prev = '' AND c.replaced IS NULL AND c.gone IS NULL`;
// machines d'un compte : à clé, ou vues depuis 30 jours (les autres ne sont pas des places)
const LIVE = sp => `FROM csm_device_keys k LEFT JOIN csm_machines m ON m.space = k.space AND m.dev = k.dev WHERE k.space = ${sp} AND k.state = 'ok' AND k.h <> '' AND ${NOT_OUT}`;
const LIVE_N = sp => `(SELECT COUNT(*) FROM (SELECT k.dev ${LIVE(sp)} UNION SELECT k.dev FROM csm_devices k WHERE k.space = ${sp} AND k.seen > ${Date.now() - LEGACY_MS} AND ${NOT_OUT}))`;
export const CHANGED = () => json({ error: 'le code a été changé sur une autre machine : saisis le nouveau ici (Réglages › Synchronisation › J’ai déjà un code)', changed: true }, 409);
const alive = (env, sp) => env.DB.prepare('SELECT 1 AS x FROM csm_spaces s WHERE s.space = ?1 AND NOT EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?1 AND replaced IS NOT NULL)').bind(sp).first();
// ancien code déjà retiré (h) : l'app demande si le nouveau qu'elle garde de côté l'a bien remplacé → réponse, ou null (code inconnu)
export async function confirmNext(env, h, auth) {
  const r = await env.DB.prepare(`SELECT (SELECT v FROM csm_server WHERE k = 'suite:' || ?1) AS next, EXISTS (SELECT 1 FROM csm_revoked WHERE h = ?1) AS gone`).bind(h).first();
  return !r.gone ? null : r.next === auth && await alive(env, auth) ? json({ ok: true }) : CHANGED();
}
// un espace qui contient des sessions, des conversations ou une mémoire n'est jamais retiré
const NO_DATA = S => `NOT EXISTS (SELECT 1 FROM csm_sessions d WHERE d.space = ${S}) AND NOT EXISTS (SELECT 1 FROM csm_parts d WHERE d.space = ${S}) AND NOT EXISTS (SELECT 1 FROM csm_memory_opt d WHERE d.space = ${S})`;
// le compte R (expression SQL) peut encore être remplacé : ni remplacé, ni supprimé (sauf droit gardé), ni rendu
const USABLE = R => `NOT EXISTS (SELECT 1 FROM csm_accounts u WHERE u.space = ${R} AND u.replaced IS NOT NULL) AND (NOT EXISTS (SELECT 1 FROM csm_revoked WHERE h = ${R}) OR EXISTS (SELECT 1 FROM csm_accounts u WHERE u.space = ${R} AND u.gone IS NOT NULL))`;
export async function succeed(req, env, ctx, old, auth, ipHash, { verified }) {
  const now = Date.now(), a = await env.DB.prepare('SELECT * FROM csm_accounts WHERE space = ?').bind(old).first(), root = a?.prev || old;
  // déjà remplacé : par ce nouvel espace (effacement à reprendre), ou par un autre
  if (a?.replaced) return a.next === auth && await alive(env, auth) ? json({ ok: true }) : CHANGED();
  const again = await env.DB.prepare('UPDATE csm_accounts SET hold = MAX(hold, ?) WHERE space = ? AND prev = ?').bind(now + HOLD_MS, auth, root).run();
  if (again.meta?.changes) return json({ ok: true });
  // serveur ouvert : le code suffit à tout, comme avant
  const trusted = !managed(env) || verified && (!a?.prev || a.trusted === 1) ? 1 : 0, live = LIVE;
  const n = (await env.DB.prepare(`SELECT ${LIVE_N('?1')} AS n`).bind(root).first()).n;
  const made = 'EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?2 AND prev = ?1 AND at = ?3)', q = sql => env.DB.prepare(sql).bind(root, auth, now, old);
  const drop = t => env.DB.prepare(`DELETE FROM ${t} WHERE space IN (SELECT space FROM csm_accounts WHERE prev = ?1 AND space <> ?2) AND ${NO_DATA(`${t}.space`)} AND EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?2 AND prev = ?1)`).bind(root, auth);
  const out = await env.DB.batch([
    env.DB.prepare(`INSERT INTO csm_spaces (space, createdAt, ipHash) SELECT ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM csm_revoked WHERE h = ?2) AND ${USABLE('?1')}
      AND (?5 = 1 OR NOT EXISTS (SELECT 1 FROM csm_accounts w WHERE w.prev = ?1 AND w.trusted > 0 AND w.hold > ?3)) ON CONFLICT(space) DO NOTHING`).bind(root, auth, now, ipHash, trusted), // demande non reconnue : n'écarte pas celle d'une machine reconnue
    env.DB.prepare(`INSERT INTO csm_accounts (space, prev, base, machines, held, trusted, at, hold) SELECT ?2, ?1, ?4, ?4, ?5, ?6, ?3, ?7 WHERE changes() > 0 ON CONFLICT(space) DO NOTHING`).bind(root, auth, now, Math.max(n, a?.prev ? a.base : 0), trusted ? 0 : 1, trusted, now + HOLD_MS),
    env.DB.prepare(`UPDATE csm_accounts SET ${RIGHTS} WHERE space = ? AND prev <> ''`).bind(auth),
    // machines du compte et de l'espace préparé dont on part, celles qu'ils attendent
    q(`INSERT INTO csm_machines_ok (space, fp, src, at) SELECT DISTINCT ?2, m.fp, 'suite', ?3 ${live('k.space')} AND k.space IN (?1, ?4) AND m.fp <> '' AND m.need <> 'neuve' AND ${made} ON CONFLICT DO NOTHING`),
    q(`INSERT INTO csm_machines_ok (space, fp, src, at) SELECT ?2, fp, src, at FROM csm_machines_ok WHERE space IN (?1, ?4) AND ${made} ON CONFLICT DO NOTHING`),
    q(`INSERT INTO csm_admin_labels (space, label) SELECT ?2, label FROM csm_admin_labels WHERE space = ?1 AND ?4 = ?4 AND ${made} ON CONFLICT(space) DO NOTHING`),
    // préparé avant et jamais utilisé : retiré
    ...['csm_spaces', 'csm_devices', 'csm_device_keys', 'csm_machines', 'csm_machines_ok', 'csm_admin_labels', 'csm_accounts'].map(drop),
  ]);
  if (!out[1].meta?.changes) return json({ error: 'un changement de code est déjà en cours depuis une machine reconnue, ou vient de se terminer : réessaie dans une heure' }, 409);
  void audit(env, ctx, req, 'machine', `changement de code demandé${trusted ? '' : ' (sans machine reconnue)'}`, { space: root });
  void alert(env, ctx, `changement de code demandé${trusted ? '' : ' sans machine reconnue'} pour le compte ${plain(a?.person || root.slice(0, 12) + '…')}`, root);
  return json({ ok: true });
}
// mise en service de l'espace préparé → '' (faite), 'bloqué', ou 'expiré'
export async function activate(req, env, ctx, space, root) {
  const now = Date.now(), act = randomHex(12), on = 'EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?1 AND act = ?3)';
  const [done] = await env.DB.batch([
    env.DB.prepare(`UPDATE csm_accounts SET ${RIGHTS}, owner = CASE WHEN ?5 <> '' AND trusted > 0 AND (prev = ?5 OR ${ROOT('owner')} = ?5) THEN ?5 ELSE '' END, act = ?3, line = ${LINE('?2')}
      WHERE space = ?1 AND prev = ?2 AND hold > ?4 AND NOT EXISTS (SELECT 1 FROM csm_blocked WHERE space = ?2) AND ${USABLE('?2')}`).bind(space, root, act, managed(env) ? now : -1, ownerOf(env)),
    env.DB.prepare(`INSERT INTO csm_quota (space, bytes) SELECT ?1, bytes FROM csm_quota WHERE space = ?2 AND ${on} ON CONFLICT(space) DO UPDATE SET bytes = excluded.bytes`).bind(space, root, act),
    env.DB.prepare(`DELETE FROM csm_accounts WHERE space = ?2 AND gone IS NOT NULL AND ${on}`).bind(space, root, act),
    env.DB.prepare(`INSERT INTO csm_accounts (space, replaced, next, at, line) SELECT ?2, ?4, ?1, ?4, ${LINE('?1')} WHERE ${on} AND NOT EXISTS (SELECT 1 FROM csm_revoked WHERE h = ?2) ON CONFLICT(space) DO UPDATE SET replaced = excluded.replaced, next = excluded.next, line = excluded.line`).bind(space, root, act, now),
    env.DB.prepare(`UPDATE csm_accounts SET prev = '' WHERE space = ?1 AND ?2 = ?2 AND act = ?3`).bind(space, root, act),
  ]);
  if (!done.meta?.changes) return await env.DB.prepare('SELECT 1 AS x FROM csm_blocked WHERE space = ?').bind(root).first() ? 'bloqué' : 'expiré';
  void audit(env, ctx, req, 'machine', 'code remplacé par un nouveau', { space: root }); void audit(env, ctx, req, 'machine', 'nouveau code en service', { space });
  void alert(env, ctx, `changement de code terminé pour le compte ${space.slice(0, 12)}… (l'ancien passe en lecture seule ; annulable dans l'administration)`, root);
  return '';
}
export const expired = () => json({ error: 'ce nouveau code n’est plus valable (jamais utilisé, ou remplacé) : remets l’ancien code, puis recommence le changement', ended: true }, 403);
// DELETE /space avec next : l'ancien espace ne s'efface que si le nouveau existe et le remplace bien. verified : la bascule
// est faite avant l'effacement ; sans machine reconnue, le droit au compte reste (gone) jusqu'à ce qu'une machine l'utilise
export async function removable(req, env, ctx, space, next, verified) {
  const n = await env.DB.prepare('SELECT prev, (SELECT next FROM csm_accounts WHERE space = ?2) AS by, (SELECT 1 FROM csm_spaces WHERE space = ?1) AS made FROM (SELECT 1) LEFT JOIN csm_accounts a ON a.space = ?1').bind(next, space).first();
  if (!n.made) return false;
  if (n.by === next) return true;
  if (n.prev === null && !managed(env)) {
    // serveur ouvert, app d'avant la 3.129 : un compte suivi l'est encore après le changement
    const now = Date.now(), t = await env.DB.prepare(`INSERT INTO csm_accounts (space, prev, base, trusted, at, hold) SELECT ?1, ?2, ${LIVE_N('?2')}, 1, ?3, ?3 WHERE EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?2 AND replaced IS NULL) ON CONFLICT(space) DO NOTHING`).bind(next, space, now).run();
    return !t.meta?.changes || await activate(req, env, ctx, next, space) === '';
  }
  if (n.prev !== space) return false;
  return verified || !managed(env) ? await activate(req, env, ctx, next, space) === '' : true;
}
// lignes d'un compte supprimé (clearSpace) ; keep : le droit au compte reste, à rendre par l'administrateur
export const ACCOUNT_TABLES = ['csm_machines', 'csm_machines_ok'];
// suite : espace qui remplace celui-ci. Une lignée reste d'un seul tenant : le maillon retiré est sauté
export const accountGone = (env, space, keep, suite = '') => [
  env.DB.prepare(`INSERT OR REPLACE INTO csm_server (k, v) SELECT 'suite:' || ?1, x FROM (SELECT COALESCE(NULLIF(?2, ''), (SELECT next FROM csm_accounts WHERE space = ?1), '') AS x) WHERE x <> ''`).bind(space, suite),
  env.DB.prepare(`UPDATE csm_accounts SET next = COALESCE((SELECT x.next FROM csm_accounts x WHERE x.space = ?1), '') WHERE next = ?1 AND EXISTS (SELECT 1 FROM csm_accounts x WHERE x.space = ?1 AND x.next <> '')`).bind(space),
  ...(keep ? keepRight(env, space) : [env.DB.prepare('DELETE FROM csm_accounts WHERE space = ?').bind(space)]),
];
const keepRight = (env, space) => [
  env.DB.prepare(`INSERT INTO csm_accounts (space, gone, at, owner, machines) SELECT ?1, ?2, ?2, ?3, ${LIVE_N('?1')} WHERE ?4 = 1 OR EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?1) ON CONFLICT(space) DO UPDATE SET gone = excluded.gone, machines = MAX(machines, excluded.machines), owner = CASE WHEN excluded.owner <> '' THEN excluded.owner ELSE owner END WHERE prev = ''`).bind(space, Date.now(), ownerOf(env) === space ? space : '', managed(env) ? 1 : 0),
  env.DB.prepare('UPDATE csm_accounts SET hold = MAX(hold, ?) WHERE prev = ?').bind(Date.now() + HELD_MS, space),
  env.DB.prepare(`DELETE FROM csm_accounts WHERE space = ? AND (replaced IS NOT NULL OR prev <> '')`).bind(space),
];

// ---------------------------------------------------------------- fin d'accès (tâche planifiée)
// Jamais de suppression : l'administrateur est prévenu au passage en lecture seule, puis à la fermeture
export async function accessSweep(env) {
  if (!managed(env)) { await env.DB.prepare(`DELETE FROM csm_server WHERE k = 'since'`).run(); return []; } // rouvert : le délai repartira de zéro
  const now = Date.now();
  // codes préparés et jamais utilisés, demandes en attente depuis 7 jours
  const idle = `SELECT a.space FROM csm_accounts a WHERE a.prev <> '' AND a.hold < ${now} AND ${NO_DATA('a.space')} AND (a.at < ${now - 7 * DAY} OR NOT EXISTS (SELECT 1 FROM csm_device_keys k WHERE k.space = a.space AND k.state = 'pending'))`;
  await env.DB.batch([env.DB.prepare(`DELETE FROM csm_device_keys WHERE state = 'pending' AND at < ? AND space IN (SELECT space FROM csm_accounts)`).bind(now - 7 * DAY),
    ...['csm_spaces', 'csm_devices', 'csm_device_keys', 'csm_machines', 'csm_machines_ok', 'csm_admin_labels', 'csm_accounts'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space IN (${idle})`))]);
  const { results } = await env.DB.prepare(`SELECT space, person, until, owner, told, replaced FROM csm_accounts WHERE until IS NOT NULL AND prev = '' AND replaced IS NULL AND gone IS NULL AND ((until < ?1 AND told < 1) OR (until < ?2 AND told < 2)) LIMIT 50`).bind(now, now - READ_MS).all();
  await env.DB.prepare(`DELETE FROM csm_gifts WHERE NOT EXISTS (SELECT 1 FROM csm_accounts a WHERE a.space = csm_gifts.line OR a.line = csm_gifts.line) AND NOT EXISTS (SELECT 1 FROM csm_invitations i WHERE i.line = csm_gifts.line AND i.used IS NULL)`).run(); // comptes disparus
  await placesStmt(env, now).run();
  const closed = [];
  for (const a of results) {
    if (isOwner(env, a.space, a)) continue;
    const over = a.until < now - READ_MS, who = plain(a.person || a.space.slice(0, 12) + '…');
    await env.DB.prepare('UPDATE csm_accounts SET told = ? WHERE space = ? AND until = ?').bind(over ? 2 : 1, a.space, a.until).run();
    await audit(env, null, null, 'serveur', over ? 'accès terminé : synchro fermée' : 'accès terminé : lecture seule', { space: a.space });
    await alert(env, null, over ? `accès de « ${who} » fermé depuis la fin de ses 30 jours de lecture : à prolonger ou à supprimer (rien n'est effacé)` : `accès de « ${who} » terminé le ${day(a.until)} : lecture seule pendant 30 jours`);
    if (over) closed.push(a.space);
  }
  return closed;
}

// ---------------------------------------------------------------- administration
export async function signupState(env) {
  const mode = modeOf(env);
  return { mode, contact: contactOf(env), owner: ownerSet(env), ...(mode === 'open' ? {} : { grace: await sinceOf(env) + GRACE_MS }) };
}
// par espace : compte, machines en attente ou refusées (code court calculé par l'appelant)
export async function accountsState(env) {
  const [acc, mach, wait, drops] = await env.DB.batch([
    env.DB.prepare('SELECT space, person, kind, until, machines, owner, replaced, prev, next FROM csm_accounts WHERE gone IS NULL LIMIT 5000'),
    env.DB.prepare(`SELECT space, dev, substr(fp, instr(fp, ':') + 1, 6) AS fp, os FROM csm_machines LIMIT 5000`),
    env.DB.prepare(`SELECT * FROM (SELECT k.space, k.dev, k.name, k.at, k.h, k.state, m.os, substr(m.fp, instr(m.fp, ':') + 1, 6) AS fp, COALESCE(m.need, '') AS need, ROW_NUMBER() OVER (PARTITION BY k.space, k.state ORDER BY k.at DESC) AS rank FROM csm_device_keys k LEFT JOIN csm_machines m ON m.space = k.space AND m.dev = k.dev WHERE k.state IN ('pending', 'refused') OR (k.state = 'ok' AND m.need = 'neuve')) WHERE rank <= ${PENDING_MAX} ORDER BY at DESC LIMIT 5000`),
    env.DB.prepare('SELECT space, COUNT(*) AS n FROM csm_audit WHERE action = ? AND at > ? GROUP BY space').bind(DROPPED, Date.now() - 7 * DAY),
  ]);
  return { accounts: acc.results, machines: mach.results, waiting: wait.results, dropped: drops.results };
}
const stateOf = (i, now) => (i.used ? 'used' : i.revoked ? 'revoked' : i.exp <= now ? 'expired' : 'waiting');
export async function listInvitations(env) {
  const now = Date.now(), { results } = await env.DB.prepare(`SELECT id, person, kind, months, note, machine, machines, created, exp, used, space, revoked FROM csm_invitations ORDER BY created DESC LIMIT 500`).all();
  return results.map(i => ({ ...i, state: stateOf(i, now) }));
}
// comptes dont l'espace a été supprimé : droit gardé, à rendre
export const goneAccounts = async env => (await env.DB.prepare('SELECT space, person, kind, until, machines, gone FROM csm_accounts WHERE gone IS NOT NULL ORDER BY gone DESC LIMIT 200').all()).results;
export async function adminSignup(env, p, b, log, sec) {
  const out = (o, s = 200) => { const r = json(o, s); for (const [k, v] of Object.entries(sec)) r.headers.set(k, v); return r; };
  if (p === 'invite-create') {
    const person = text(b.person, 80), kind = b.kind === 'payant' ? 'payant' : b.kind === 'ami' ? 'ami' : '', months = whole(b.months || 0, 0, 120), machines = whole(b.machines ?? 1, 1, 50), days = whole(b.days ?? 30, 1, 365);
    const machine = machineIdOf(b.machine);
    if (!person || !kind || months === null || machines === null || days === null) return out({ error: 'invitation incomplète : nom, type, durée, nombre de machines' }, 400);
    if (b.machine && !machine) return out({ error: 'identifiant de machine invalide (16 caractères, affiché par CSM)' }, 400);
    const code = freshCode(), id = randomHex(8), now = Date.now();
    await env.DB.prepare('INSERT INTO csm_invitations (id, h, person, kind, months, note, machine, machines, created, exp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, await hashCode(code), person, kind, months, text(b.note, 200), machine && await idForm(env, machine), machines, now, now + days * DAY).run();
    void log('invitation créée', { detail: `${person} (${kind}, ${months ? months + ' mois' : 'illimitée'}, ${machines} machine(s))` });
    return out({ id, code: code.match(/.{4}/g).join('-') }); // seule fois où le code existe en clair
  }
  if (p === 'invite-revoke') {
    const r = await env.DB.prepare('UPDATE csm_invitations SET revoked = ? WHERE id = ? AND used IS NULL AND revoked IS NULL RETURNING person').bind(Date.now(), String(b.id || '')).first();
    if (!r) return out({ error: 'invitation inconnue, déjà utilisée ou déjà révoquée' }, 409);
    void log('invitation révoquée', { detail: r.person });
    return out({ ok: true });
  }
  // ligne qui ne sert plus à rien : révoquée, expirée, ou compte disparu. En attente, ou compte en service : gardée
  if (p === 'invite-drop') {
    const r = await env.DB.prepare(`DELETE FROM csm_invitations WHERE id = ?1 AND ((used IS NULL AND (revoked IS NOT NULL OR exp <= ?2)) OR (used IS NOT NULL AND NOT EXISTS (SELECT 1 FROM csm_spaces s WHERE s.space = csm_invitations.space))) RETURNING person`).bind(String(b.id || ''), Date.now()).first();
    if (!r) return out({ error: 'cette invitation sert encore' }, 409);
    void log('invitation retirée de la liste', { detail: r.person });
    return out({ ok: true });
  }
  const space = String(b.space || '');
  if (p === 'account-restore') {
    // compte supprimé : son droit devient une invitation (mêmes conditions), et ne peut être rendu qu'une fois
    const code = freshCode(), id = randomHex(8), now = Date.now();
    const [made] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO csm_invitations (id, h, person, kind, months, note, machines, until, owner, line, created, exp) SELECT ?2, ?3, CASE WHEN person = '' THEN 'Compte rendu' ELSE person END, kind, 0, 'compte rendu', MAX(machines, 1), until, owner, ${LINE('?1')}, ?4, ?5 FROM csm_accounts WHERE space = ?1 AND gone IS NOT NULL AND NOT EXISTS (${ACTIVE_IN(LINE('?1'))})`).bind(space, id, await hashCode(code), now, now + 30 * DAY),
      env.DB.prepare('DELETE FROM csm_accounts WHERE space = ? AND gone IS NOT NULL AND EXISTS (SELECT 1 FROM csm_invitations WHERE id = ?)').bind(space, id),
    ]);
    if (!made.meta?.changes) return out({ error: 'aucun compte à rendre : déjà rendu, ou un autre code de ce compte est en service' }, 409);
    void log('compte rendu', { space });
    return out({ id, code: code.match(/.{4}/g).join('-') });
  }
  if (p === 'replace-undo') {
    // l'ancien code redevient le compte, avec les droits du moment ; le nouveau (et sa suite) passe en lecture seule
    const chain = []; let at = space, last = null;
    for (let i = 0; i < 20; i++) { const a = await env.DB.prepare('SELECT * FROM csm_accounts WHERE space = ?').bind(at).first(); if (!a) break; if (i) { chain.push(at); last = a; } if (!a.next) break; at = a.next; }
    // un autre compte de la lignée, hors de cette suite, est en service : refus. Ce qui restait à rendre ne peut plus l'être
    const line = (await env.DB.prepare(`SELECT ${LINE('?1')} AS l`).bind(space).first()).l, list = JSON.stringify(chain), now = Date.now(), back = 'EXISTS (SELECT 1 FROM csm_accounts WHERE space = ?1 AND replaced IS NULL AND gone IS NULL)';
    const [done] = await env.DB.batch([
      env.DB.prepare(`UPDATE csm_accounts SET replaced = NULL, next = '', kind = CASE WHEN ?2 = 1 THEN ?7 ELSE kind END, until = CASE WHEN ?2 = 1 THEN ?3 ELSE until END, machines = CASE WHEN ?2 = 1 THEN ?4 ELSE machines END WHERE space = ?1 AND replaced IS NOT NULL AND NOT EXISTS (${ACTIVE_IN('?5')} AND c.space NOT IN (SELECT value FROM json_each(?6)))`).bind(space, last ? 1 : 0, last?.until ?? null, last?.machines ?? 0, line, list, last?.kind ?? 'existant'),
      env.DB.prepare(`UPDATE csm_accounts SET replaced = ?2, next = '' WHERE space IN (SELECT value FROM json_each(?3)) AND gone IS NULL AND ${back}`).bind(space, now, list),
      env.DB.prepare(`DELETE FROM csm_accounts WHERE line = ?2 AND space <> ?1 AND gone IS NOT NULL AND ${back}`).bind(space, line),
      env.DB.prepare(`UPDATE csm_invitations SET revoked = ?3 WHERE line = ?2 AND used IS NULL AND ${back}`).bind(space, line, now),
      resumeStmt(env, space, now),
    ]);
    if (!done.meta?.changes) return out({ error: 'ce compte n’a pas été remplacé, ou un autre code de ce compte est en service' }, 409);
    void log('remplacement de code annulé', { space });
    return out({ ok: true });
  }
  if (!await env.DB.prepare('SELECT 1 AS x FROM csm_spaces WHERE space = ?1 UNION SELECT 1 FROM csm_devices WHERE space = ?1').bind(space).first()) return out({ error: 'compte inconnu' }, 404);
  if (p === 'access') {
    // date de fin d'un compte sur invitation : until (ms), ou null (illimité). Un compte d'avant n'en reçoit jamais
    const until = b.until === null ? null : whole(b.until, 1, 1e14);
    if (b.until !== null && until === null) return out({ error: 'date invalide' }, 400);
    const [r] = await env.DB.batch([env.DB.prepare(`UPDATE csm_accounts SET until = ?, told = 0 WHERE space = ? AND kind <> 'existant'`).bind(until, space), giftStmt(env, space, { until })]); // compte payant : le prochain paiement ne l'efface pas
    if (!r.meta?.changes) return out({ error: 'compte d’avant les invitations : sans date de fin' }, 409);
    void log('fin d’accès', { space, detail: until ? day(until) : 'illimité' });
    return out({ ok: true });
  }
  if (p === 'machines') {
    const n = whole(b.machines, 0, 50);
    if (n === null) return out({ error: 'nombre invalide (0 à 50)' }, 400);
    await env.DB.batch([env.DB.prepare('INSERT INTO csm_accounts (space, machines, at) VALUES (?, ?, ?) ON CONFLICT(space) DO UPDATE SET machines = excluded.machines, base = 0, held = 0').bind(space, n, Date.now()), giftStmt(env, space, { machines: n })]);
    void log('nombre de machines', { space, detail: String(n) });
    return out({ ok: true });
  }
  if (p === 'machine-allow') {
    const machine = machineIdOf(b.machine);
    if (!machine) return out({ error: 'identifiant de machine invalide (16 caractères, affiché par CSM)' }, 400);
    await env.DB.prepare(`INSERT INTO csm_machines_ok (space, fp, src, at) VALUES (?, ?, 'admin', ?) ON CONFLICT DO NOTHING`).bind(space, await idForm(env, machine), Date.now()).run();
    void log('machine admise d’avance', { space, detail: machine.slice(0, 6) });
    return out({ ok: true });
  }
  return null;
}
