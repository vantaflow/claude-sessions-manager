// Connexions OAuth au MCP distant de la mémoire IA (S-07) : constantes, empreintes, requêtes sur les tables csm_oauth_*.
// Une connexion (csm_oauth_grants) = une application autorisée par le titulaire d'un compte. En base, empreintes SHA-256
// seulement : jamais la valeur d'un code, d'un accès ni d'un renouvellement. N'importe pas memory-routes.js (pas de cycle).
import { hex } from './security.js';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const OAUTH = {
  codeMs: 10 * MIN, accessMs: HOUR, refreshMs: 30 * DAY,
  replayMs: MIN,         // même renouvellement présenté deux fois : même réponse
  lostMs: DAY,           // réponse perdue (nouveaux jetons jamais utilisés) : nouvelle rotation permise
  graceMs: 5 * MIN,      // ancien accès toléré après une rotation
  grants: 10, codes: 5,  // connexions et codes en attente par compte
  clients: 5000, clientsOther: 4000, // clients en tout ; le dernier cinquième n'est ouvert qu'aux services connus (serviceOf)
  clientNeverMs: 7 * DAY, clientIdleMs: 400 * DAY, clientEvictMs: HOUR,
  // enregistrements par heure, par adresse et en tout : services connus (serviceOf, ci-dessous) et autres, comptés à part.
  // Risque restant : leurs adresses de retour sont publiques, plusieurs adresses IP peuvent donc épuiser aussi le total des
  // services connus, pour une heure ; il vaut cinq fois la borne par adresse : quatre n'y suffisent pas. Les connexions en place
  // ne sont jamais touchées
  registerIp: 20, registerAll: 60, knownIp: 40, knownAll: 200,
  // décisions par heure, par adresse et par compte ; /oauth/token par adresse
  decideIp: 30, decideSpace: 10, tokenIp: 600,
};
export const HOUR_MS = HOUR;
// compteurs de /oauth dans csm_memory_rate : « | » est impossible dans un vrai espace (src/security.js, SPACE)
export const RATE_SPACE = 'oauth|';

// adresses de retour des services connus (constante unique) : nom du service, '' sinon
const SERVICES = [
  ['Claude (Anthropic)', /^https:\/\/claude\.ai\/api\/mcp\/auth_callback$/],
  ['ChatGPT (OpenAI)', /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[\w-]{1,128})$/],
];
export const serviceOf = uri => SERVICES.find(([, re]) => re.test(uri))?.[0] || '';

export const sha256 = async v => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
export const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));

// ce qui a expiré, à l'instant donné : connexions (avec leur compteur de débit), codes, clients oubliés, bornes des heures
// passées. Les autres lignes de csm_memory_rate ne sont jamais touchées
export function purgeStmts(env, now) {
  const q = (sql, ...a) => env.DB.prepare(sql).bind(...a);
  return [
    q(`DELETE FROM csm_memory_rate WHERE kind LIKE 'jeton:%' AND EXISTS (SELECT 1 FROM csm_oauth_grants g
      WHERE g.exp <= ?1 AND g.space = csm_memory_rate.space AND csm_memory_rate.kind = 'jeton:' || g.id)`, now),
    q('DELETE FROM csm_oauth_grants WHERE exp <= ?1', now),
    q('DELETE FROM csm_oauth_codes WHERE exp <= ?1', now),
    q(`DELETE FROM csm_oauth_clients WHERE ((used IS NULL AND created <= ?1) OR used <= ?2)
      AND NOT EXISTS (SELECT 1 FROM csm_oauth_grants g WHERE g.client = csm_oauth_clients.id)
      AND NOT EXISTS (SELECT 1 FROM csm_oauth_codes c WHERE c.client = csm_oauth_clients.id)`, now - OAUTH.clientNeverMs, now - OAUTH.clientIdleMs),
    q('DELETE FROM csm_memory_rate WHERE substr(space, 1, 6) = ?1 AND win < ?2', RATE_SPACE, Math.floor(now / HOUR)),
  ];
}
export const purgeOauth = env => env.DB.batch(purgeStmts(env, Date.now()));

// client enregistré, au plus OAUTH.clients : au plafond, cède sa place le plus ancien jamais autorisé (plus d'une heure),
// sinon le moins récemment utilisé ; jamais un client qui a une connexion ou un code en attente. false s'il n'y en a pas
// (revue sécurité de S-07, SEC-1)
export async function addClient(env, { id, name, uris }, now) {
  const out = await env.DB.batch([
    ...purgeStmts(env, now),
    env.DB.prepare(`DELETE FROM csm_oauth_clients WHERE (SELECT COUNT(*) FROM csm_oauth_clients) >= ?1 AND id = (SELECT o.id FROM csm_oauth_clients o
      WHERE (o.used IS NOT NULL OR o.created < ?2) AND NOT EXISTS (SELECT 1 FROM csm_oauth_codes c WHERE c.client = o.id)
        AND NOT EXISTS (SELECT 1 FROM csm_oauth_grants g WHERE g.client = o.id)
      ORDER BY o.used IS NOT NULL, COALESCE(o.used, o.created), o.id LIMIT 1)`).bind(OAUTH.clients, now - OAUTH.clientEvictMs),
    env.DB.prepare(`INSERT INTO csm_oauth_clients (id, name, uris, created) SELECT ?1, ?2, ?3, ?4
      WHERE (SELECT COUNT(*) FROM csm_oauth_clients) < ?5`).bind(id, name, JSON.stringify(uris), now, uris.every(serviceOf) ? OAUTH.clients : OAUTH.clientsOther),
  ]);
  return !!out.at(-1).meta?.changes;
}

export const clientOf = async (env, id) => {
  const r = await env.DB.prepare('SELECT id, name, uris FROM csm_oauth_clients WHERE id = ?').bind(id).first();
  return r && { id: r.id, name: r.name, uris: JSON.parse(r.uris) };
};

// place d'un compte pour une nouvelle connexion : libre, ou prise à remplacer (même client, sinon même hôte de retour hors
// machine locale), la moins récemment utilisée d'abord
const VICTIM = `SELECT g.id FROM csm_oauth_grants g WHERE g.space = ?1 AND (g.client = ?2 OR g.host = ?3)
  ORDER BY g.client = ?2 DESC, COALESCE(g.last_used, g.created), g.id LIMIT 1`;
// hôte comparé ; '' (jamais égal) pour une application de cette machine : remplacement par le même client seulement
export const sameHost = uri => { const u = new URL(uri); return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? '' : u.host; };
export async function canConnect(env, space, client, uri, now) {
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_oauth_grants WHERE space = ? AND exp > ?').bind(space, now).first();
  return n < OAUTH.grants || !!await env.DB.prepare(VICTIM).bind(space, client, sameHost(uri)).first();
}
export const pendingCodes = async (env, space, now) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_oauth_codes WHERE space = ? AND used IS NULL AND exp > ?').bind(space, now).first()).n;

// code créé sous conditions vérifiées dans la même écriture (demandes en parallèle, option coupée entre-temps)
export async function addCode(env, c, now) {
  const out = await env.DB.batch([
    ...purgeStmts(env, now),
    env.DB.prepare(`INSERT INTO csm_oauth_codes (h, grant_id, client, space, label, uri, challenge, resource, scope, exp)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE EXISTS (SELECT 1 FROM csm_memory_opt WHERE space = ?4 AND enabled = 1)
        AND EXISTS (SELECT 1 FROM csm_oauth_clients WHERE id = ?3)
        AND (SELECT COUNT(*) FROM csm_oauth_codes WHERE space = ?4 AND used IS NULL) < ?11`)
      .bind(c.h, c.grantId, c.client, c.space, c.label, c.uri, c.challenge, c.resource, c.scope, now + OAUTH.codeMs, OAUTH.codes),
  ]);
  return !!out.at(-1).meta?.changes;
}

// ---------------------------------------------------------------- connexions
export const ACCESS = /^mem_at_[0-9a-f]{64}$/, REFRESH = /^mem_rt_[0-9a-f]{96}$/;
const FAMILY = 'mem_rt_'.length + 32; // partie fixe du renouvellement : prouve qu'un ancien jeton vient de cette connexion

// suppression d'une connexion et de son compteur ; false si elle n'existait plus
export async function dropGrant(env, space, id) {
  const out = await env.DB.batch([
    // avec les codes en attente de la même application
    env.DB.prepare('DELETE FROM csm_oauth_codes WHERE space = ?1 AND client = (SELECT client FROM csm_oauth_grants WHERE space = ?1 AND id = ?2)').bind(space, id),
    env.DB.prepare('DELETE FROM csm_oauth_grants WHERE space = ? AND id = ?').bind(space, id),
    env.DB.prepare('DELETE FROM csm_memory_rate WHERE space = ? AND kind = ?').bind(space, 'jeton:' + id),
  ]);
  return !!out[1].meta?.changes;
}
// tout ce qu'un compte a d'OAuth (option coupée, espace supprimé) ; les compteurs « jeton:… » sont effacés par l'appelant
export const dropSpaceStmts = (env, space) => ['csm_oauth_grants', 'csm_oauth_codes'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space));
export const grantsOf = async (env, space) => (await env.DB.prepare(`SELECT id, label, host, created, last_used AS lastUsed, exp FROM csm_oauth_grants
  WHERE space = ? AND exp > ? ORDER BY created DESC, id`).bind(space, Date.now()).all()).results.map(r => ({ ...r }));

export const codeRow = (env, h) => env.DB.prepare('SELECT * FROM csm_oauth_codes WHERE h = ?').bind(h).first();
// échange d'un code (preuve vérifiée avant) : code pris une seule fois, puis connexion créée dans la même transaction, si
// l'option est active et si le compte a une place, au besoin en remplaçant une connexion → { access, refresh, replaced } ou null
export async function takeCode(env, c, now) {
  const access = 'mem_at_' + randomHex(32), refresh = 'mem_rt_' + randomHex(48), ah = await sha256(access);
  const mine = 'EXISTS (SELECT 1 FROM csm_oauth_codes WHERE h = ?4 AND taken = ?5) AND EXISTS (SELECT 1 FROM csm_memory_opt WHERE space = ?1 AND enabled = 1)';
  const full = `${mine} AND (SELECT COUNT(*) FROM csm_oauth_grants WHERE space = ?1) >= ?6`;
  const args = [c.space, c.client, sameHost(c.uri), c.h, ah, OAUTH.grants];
  const out = await env.DB.batch([
    ...purgeStmts(env, now),
    env.DB.prepare('UPDATE csm_oauth_codes SET used = ?1, taken = ?2 WHERE h = ?3 AND used IS NULL AND exp > ?1').bind(now, ah, c.h),
    env.DB.prepare(`DELETE FROM csm_memory_rate WHERE space = ?1 AND kind = 'jeton:' || (${VICTIM}) AND ${full}`).bind(...args),
    env.DB.prepare(`DELETE FROM csm_oauth_grants WHERE id = (${VICTIM}) AND ${full} RETURNING id`).bind(...args),
    env.DB.prepare(`INSERT INTO csm_oauth_grants (id, space, client, label, host, resource, scope, created, access_h, access_exp, family_h, refresh_h, exp)
      SELECT c.grant_id, c.space, c.client, c.label, ?1, c.resource, c.scope, ?2, ?3, ?4, ?5, ?6, ?7 FROM csm_oauth_codes c
      WHERE c.h = ?8 AND c.taken = ?3 AND EXISTS (SELECT 1 FROM csm_memory_opt o WHERE o.space = c.space AND o.enabled = 1)
        AND (SELECT COUNT(*) FROM csm_oauth_grants g WHERE g.space = c.space) < ?9`)
      .bind(new URL(c.uri).host, now, ah, now + OAUTH.accessMs, await sha256(refresh.slice(0, FAMILY)), await sha256(refresh), now + OAUTH.refreshMs, c.h, OAUTH.grants),
    // client utilisé : seulement une fois la connexion créée (un accord sans échange ne le garde pas)
    env.DB.prepare('UPDATE csm_oauth_clients SET used = ?1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM csm_oauth_grants WHERE access_h = ?3)').bind(now, c.client, ah),
  ]);
  return out.at(-2).meta?.changes ? { access, refresh, replaced: out.at(-3).results?.[0]?.id || '' } : null;
}

// Jetons d'une rotation : calculés (HMAC-SHA-256) avec une clé réservée à cet usage, tirée du secret partagé avec le service
// mémoire, depuis le renouvellement présenté lui-même. Une demande répétée reçoit ainsi la même réponse sans qu'aucun jeton
// soit gardé, en clair ou chiffré. Il faut à la fois la clé et l'ancien jeton : la base n'en a que l'empreinte, donc la
// base et le secret ensemble ne suffisent pas (revue sécurité de S-07, SEC-5).
async function derive(env, id, presented, rotated) {
  const te = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', te.encode(env.MEMORY_SECRET), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('csm-oauth-rotation'), info: te.encode('v1') }, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  const mac = async kind => hex(await crypto.subtle.sign('HMAC', key, te.encode([kind, id, presented, rotated].join('|'))));
  return { at: await mac('at'), rt: await mac('rt') };
}
export const grantOfRefresh = async (env, token, now) => env.DB.prepare('SELECT * FROM csm_oauth_grants WHERE family_h = ? AND exp > ?').bind(await sha256(token.slice(0, FAMILY)), now).first();

// renouvellement présenté par son client → { access, refresh, expiresIn, scope }, { replay: true } (connexion supprimée) ou null
export async function rotate(env, token, now) {
  const h = await sha256(token), family = token.slice(0, FAMILY);
  const build = async (g, at) => { const d = await derive(env, g.id, token, at), access = 'mem_at_' + d.at, refresh = family + d.rt; return { access, refresh, ah: await sha256(access), rh: await sha256(refresh) }; };
  // écriture perdue contre une demande simultanée : ligne relue, puis traitée comme un doublon
  for (let i = 0; i < 4; i++) {
    const g = await grantOfRefresh(env, token, now);
    if (!g) return null;
    const current = h === g.refresh_h, prev = h === g.prev_h;
    if (prev && now - g.rotated < OAUTH.replayMs) {
      const n = await build(g, g.rotated);
      if (n.ah !== g.access_h || n.rh !== g.refresh_h) return null; // secret changé depuis : réponse impossible à recalculer
      return { access: n.access, refresh: n.refresh, scope: g.scope, expiresIn: Math.max(0, Math.min(OAUTH.accessMs, g.access_exp - now)) };
    }
    // réponse perdue : les jetons de la dernière rotation n'ont jamais servi (le renouvellement non plus : prev_h aurait changé)
    const lost = prev && !g.access_seen && now - g.prev_at < OAUTH.lostMs;
    if (!current && !lost) return { replay: await dropGrant(env, g.space, g.id), space: g.space, id: g.id };
    const n = await build(g, now), next = [n.ah, now + OAUTH.accessMs, n.rh, now, now + OAUTH.refreshMs, g.id, h];
    const set = 'access_h = ?1, access_exp = ?2, access_seen = 0, refresh_h = ?3, rotated = ?4, exp = ?5';
    const [out] = await env.DB.batch([
      current
        ? env.DB.prepare(`UPDATE csm_oauth_grants SET prev_access_h = access_h, prev_access_exp = MIN(access_exp, ?8), prev_h = refresh_h, prev_at = ?4, ${set} WHERE id = ?6 AND refresh_h = ?7`).bind(...next, now + OAUTH.graceMs)
        : env.DB.prepare(`UPDATE csm_oauth_grants SET ${set} WHERE id = ?6 AND prev_h = ?7 AND rotated = ?8 AND access_seen = 0`).bind(...next, g.rotated),
      env.DB.prepare('UPDATE csm_oauth_clients SET used = ?1 WHERE id = ?2').bind(now, g.client),
    ]);
    if (out.meta?.changes) return { access: n.access, refresh: n.refresh, scope: g.scope, expiresIn: OAUTH.accessMs };
  }
  return null;
}

// connexion d'un accès présenté à la ressource : accès en vigueur (premier usage noté avant toute réponse : il distingue une
// réponse perdue d'un rejeu), ou précédent encore toléré ; sinon null
export async function grantRow(env, access, resource) {
  if (!ACCESS.test(access)) return null;
  const h = await sha256(access);
  for (let i = 0; i < 2; i++) {
    const now = Date.now();
    const g = await env.DB.prepare(`SELECT id, space, last_used, access_h, access_seen FROM csm_oauth_grants
      WHERE ((access_h = ?1 AND access_exp > ?2) OR (prev_access_h = ?1 AND prev_access_exp > ?2)) AND resource = ?3`).bind(h, now, resource).first();
    if (!g || g.access_h !== h || g.access_seen) return g;
    const seen = await env.DB.prepare('UPDATE csm_oauth_grants SET access_seen = 1 WHERE id = ? AND access_h = ?').bind(g.id, h).run();
    if (seen.meta?.changes) return g;
    // renouvelée entre la lecture et l'écriture : l'accès est peut-être annulé, relire
  }
  return null;
}
