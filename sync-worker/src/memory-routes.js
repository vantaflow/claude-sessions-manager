// Mémoire IA lisible par le serveur (chantier « mémoire IA centralisée ») : le Worker est la seule porte d'entrée du
// service mémoire (memory-server/, joint seulement en local). Configuration : MEMORY_URL (hôte local, ex.
// http://127.0.0.1:8790) et MEMORY_SECRET (32 caractères au moins) ; sans l'un des deux, toutes les routes /memory et
// /account/memory répondent 404 (Cloudflare, serveurs sans la fonction).
//
// Appels au service : src/memory-service.js (signature, espace imposé). Effacement : src/memory-purge.js.

import { audit, alert, devOf, blockedStop } from './security.js';
import { readBody } from './read-body.js';
import { listNotes, putNote, noteBody } from './notes.js';
import { memoryMcp } from './memory-mcp.js';
import { LOCAL, canonical, hubAllowed, hubSpace, memoryEnabled, serviceCall, signMemory } from './memory-service.js';
import { askPurgeStmt, eraseDocs, keySpaces, memoryLeft, pendingPurge, runPurge } from './memory-purge.js';
import { dropGrant, dropSpaceStmts, grantRow, grantsOf } from './oauth-store.js';

export { canonical, memoryEnabled, signMemory };
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- routes
// GET  /memory/status            { on, since, format }    (since : date d'activation ou null ; format : version des
//                                résultats, donnée par le service)
// PUT  /memory/items/<id>        fiche (JSON de lib/memai/store.js) → { ok, id, applied, updated } (2 Mo au plus)
// GET  /memory/items             [{ id, updated, forgotten }]   liste de comparaison (rattrapage de l'app)
// GET  /memory/items/<ref>       { text }   (« <id> » ou « <id>:<n> »)
// GET  /memory/timeline/<ref>    { text }
// POST /memory/search { q, project, type, since, limit }   termes dans le corps (jamais dans l'URL ni les journaux),
//                                16 Ko au plus (413), q de 1000 caractères au plus, project 400, type 20 (400)
// Option off (défaut) : status répond, toutes les autres 409, rien n'est relayé.
// Débit par espace (hors status) : 60 recherches ou lectures et 120 PUT par minute (MEMORY_RATE) ; au-delà, 429 avec
// retry-after (secondes jusqu'à la minute suivante), rien n'est lu ni relayé.
// POST /memory/mcp               MCP distant (src/memory-mcp.js), réservé aux jetons
// GET  /account/memory           { on, since }   ;  POST /account/memory { on: true|false } → { on, since, changed }
//      (titulaire seulement, avec sa clé ; jamais l'administrateur ; changement inscrit au journal csm_audit)
//      désactiver révoque aussi tous les jetons et toutes les applications connectées du compte, puis efface les fiches et
//      l'index du service : purged (false : service injoignable, effacement repris toutes les 5 minutes et la nuit ;
//      réactiver est refusé d'ici là, 503)
// POST /account/memory/tokens { label } → { id, token, label, created }   valeur du jeton rendue ici seulement
//      { label, write: true } : accès « Claude Code » (plugin/memoire), pour les fiches privées seulement (src/notes.js) ; sans l'option
// POST /account/memory/notes { since } ; /notes-put { id, updated, blob | gone }   fiches privées, chiffrées dans la page
// POST /account/memory/forget { id }, /title { id, title }, /export { offset }   tableau de bord : fiche retirée, titre corrigé, tout récupérer
// POST /account/memory/revoke { id }    → { ok }   jeton ou application connectée
//
// Jetons « lecture mémoire » (S-05), pour d'autres IA : « Authorization: Bearer mem_<64 hex> » (32 octets tirés au
// hasard), jamais dans l'adresse (400). Table csm_memory_tokens : empreinte SHA-256 seule ; 10 par compte. Un jeton ne
// permet que POST /memory/search, GET /memory/items/<ref>, GET /memory/timeline/<ref> et POST /memory/mcp, dans
// l'espace de son titulaire (403 ailleurs, 404 pour la fiche d'un autre espace) ; Origin étranger refusé (403), aucun
// en-tête CORS ; 60 requêtes par minute et par jeton, 120 pour tous les jetons du compte, à part du débit de l'espace ;
// 10 créations par heure et par compte.
// Accès OAuth (S-07, src/oauth-routes.js : ChatGPT, Claude.ai) : « mem_at_… », une heure, POST /memory/mcp seulement ;
// mêmes débits qu'un jeton.
// MEMORY_MCP_URL (facultative) : adresse publique du MCP montrée dans Mon compte, et origine de l'émetteur OAuth ; sinon
// celle de l'hôte servi.
// Erreurs du service : 400, 404, 409, 413 rendues telles quelles ; service injoignable, en panne, signature refusée
// ou redirection (jamais suivie) : 503 sans détail.

const ITEM = /^[\w-]{6,60}$/;                    // écriture (mêmes regex que lib/memai/index.js et le service)
const REF = /^[\w-]{6,60}(?::\d{1,6})?$/;        // lecture d'une fiche ou d'une observation
const BODY_MAX = 2 * 1024 * 1024;                // fiche (D-5′, comme le service)
const SEARCH_MAX = 16 * 1024, Q_MAX = 1000;      // recherche
// débit par espace (revue sécurité S-02, SEC-1) : service à un fil partagé entre les comptes
// jetons (revue sécurité de S-05, SEC-1 et SEC-2) : token par jeton, tokens pour tous ceux d'un compte (créer et révoquer ne
// remet rien à zéro), creations par heure ; usage : place demandée au service pour Mon compte
export const MEMORY_RATE = { read: 60, write: 120, docs: 600, token: 60, tokens: 120, usage: 10, creations: 10, windowMs: 60e3 };
const HOUR_MS = 3600e3;
const NO_STORE = { 'content-type': 'application/json', 'cache-control': 'no-store' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: NO_STORE });

export async function optionOf(env, space) {
  const r = await env.DB.prepare('SELECT enabled, since FROM csm_memory_opt WHERE space = ?').bind(space).first();
  return { on: !!r?.enabled, since: r?.enabled ? r.since : null };
}

// débit par espace (fenêtre fixe d'une minute, table csm_memory_rate, D1 ou Turso) : compteur de la sorte augmenté,
// remis à un à la fenêtre suivante ; au-delà de la borne : secondes jusqu'à la fenêtre suivante, sinon 0
export async function overRate(env, space, kind, max = MEMORY_RATE[kind], windowMs = MEMORY_RATE.windowMs) {
  const now = Date.now(), win = Math.floor(now / windowMs);
  const r = await env.DB.prepare(`INSERT INTO csm_memory_rate (space, kind, win, n) VALUES (?1, ?2, ?3, 1)
    ON CONFLICT(space, kind) DO UPDATE SET n = CASE WHEN win = ?3 THEN n + 1 ELSE 1 END, win = ?3 RETURNING n`).bind(space, kind, win).first();
  if (!r || r.n <= max) return 0;
  return Math.max(1, Math.ceil(((win + 1) * windowMs - now) / 1000));
}
const tooMany = (wait, error = 'trop de requêtes, réessaie dans une minute') => new Response(JSON.stringify({ error }), { status: 429, headers: { ...NO_STORE, 'retry-after': String(wait) } });
const OFF = 'mémoire IA désactivée pour ce compte', DOWN = 'service mémoire indisponible';

async function relay(env, space, method, path, body, o) {
  const r = await serviceCall(env, space, method, path, body, o);
  const wait = r?.headers.get('retry-after');
  return r ? new Response(r.body, { status: r.status, headers: { ...NO_STORE, ...(wait ? { 'retry-after': wait } : {}) } }) : json({ error: DOWN }, 503);
}

// recherche demandée (route ou outil MCP) → { body } à relayer, paramètres connus seulement (mêmes que les routes
// locales), ou { error }
function searchOf(b, more = {}) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'recherche invalide' };
  // types exacts : String() d'un objet piégé ({ toString: 1 }) lèverait une erreur (revue sécurité de S-05, SEC-4)
  if ([b.q, b.project, b.type].some(v => v != null && typeof v !== 'string') || [b.since, b.limit].some(v => v != null && !Number.isFinite(v))) return { error: 'recherche invalide' };
  const q = b.q ?? '', project = b.project ?? '', type = b.type ?? '';
  if (q.length > Q_MAX || project.length > 400 || type.length > 20) return { error: 'recherche trop longue' };
  return { body: JSON.stringify({ q, project, type, since: b.since || 0, limit: b.limit || 10, ...more }) };
}
// lectures communes à la clé de synchro et aux jetons (accès, option et débit vérifiés avant)
// again : accès revérifié une fois le corps arrivé (réponse de refus, ou null)
async function searchRoute(req, env, space, again = async () => null, more = {}) {
  const raw = await readBody(req, SEARCH_MAX);
  if (!raw) return json({ error: 'recherche trop longue' }, 413);
  let b;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: 'JSON invalide' }, 400); }
  const s = searchOf(b, more);
  if (s.error) return json({ error: s.error }, 400);
  return await again() || relay(env, space, 'POST', '/search', s.body);
}
const refOf = raw => { try { return decodeURIComponent(raw); } catch { return ''; } };
function readRoute(env, space, what, raw) {
  const ref = refOf(raw);
  return REF.test(ref) ? relay(env, space, 'GET', `/${what}/${ref}`) : json({ error: 'identifiant invalide' }, 400);
}

// documents du Hub (HUB_SPACES), avec l'option de la mémoire : GET /memory/docs (liste), PUT | GET | DELETE /memory/docs/<id>,
// POST /memory/docs/search (résultats avec leur passage)
const DOC = /^doc-[0-9a-f]{16}(?:-\d{1,2})?$/, DOC_REF = /^doc-[0-9a-f]{16}(?:-\d{1,2})?(?::\d{1,6})?$/;
const DOC_METHODS = { list: ['GET'], search: ['POST'], doc: ['GET', 'PUT', 'DELETE'] };
const docsWhat = sub => ({ '': 'list', '/search': 'search' })[sub] || 'doc';
async function docsRoutes(req, env, space, sub) {
  // droit retiré au compte : la liste et le retrait restent possibles, pour que l'app enlève ce qu'elle avait envoyé
  if (!hubAllowed(env, space) && !(sub === '' && req.method === 'GET') && req.method !== 'DELETE') return json({ error: 'not found' }, 404);
  const id = refOf(sub.slice(1)), what = docsWhat(sub), writes = req.method === 'PUT' || req.method === 'DELETE';
  if (what === 'doc' && !(writes ? DOC : DOC_REF).test(id)) return json({ error: 'identifiant invalide' }, 400);
  if (!DOC_METHODS[what].includes(req.method)) return json({ error: 'method not allowed' }, 405);
  if (!(await optionOf(env, space)).on) return json({ error: OFF }, 409);
  const wait = await overRate(env, space, writes ? 'docs' : 'read');
  if (wait) return tooMany(wait);
  const docs = await hubSpace(space);
  if (what === 'list') return relay(env, docs, 'GET', '/items');
  if (what === 'search') return searchRoute(req, env, docs, undefined, { full: true });
  return req.method === 'PUT' ? putDoc(req, env, space, docs, id) : relay(env, docs, req.method, '/items/' + id);
}
async function putDoc(req, env, space, docs, id) {
  const raw = await readBody(req, BODY_MAX);
  if (!raw) return json({ error: 'document trop gros' }, 413);
  // comme une fiche : option relue une fois le corps arrivé, après l'instant signé
  const ts = Date.now();
  if (!(await optionOf(env, space)).on) return json({ error: OFF }, 409);
  return relay(env, docs, 'PUT', '/items/' + id, raw, { ts });
}

// envoi d'une fiche. still : accès et option relus une fois le corps arrivé, après l'instant signé : coupés entre-temps, rien ne part ;
// coupés juste après, l'effacement est signé plus tard et le service refuse cet envoi
async function putItem(req, env, space, rawRef, still) {
  const ref = refOf(rawRef);
  if (!ITEM.test(ref)) return json({ error: 'identifiant invalide' }, 400);
  const raw = await readBody(req, BODY_MAX);
  if (!raw) return json({ error: 'fiche trop grosse' }, 413);
  const ts = Date.now();
  return await still() ? relay(env, space, 'PUT', '/items/' + ref, raw, { ts }) : json({ error: OFF }, 409);
}
const recentRoute = (env, space, b) => relay(env, space, 'POST', '/recent', JSON.stringify({ offset: Number(b?.offset) || 0, limit: Number(b?.limit) || 20 }));

export async function memoryRoutes(req, env, url, space) {
  const p = url.pathname, m = req.method;
  if (p === '/memory/status') {
    if (m !== 'GET') return json({ error: 'method not allowed' }, 405);
    const { on, since } = await optionOf(env, space);
    const h = await relay(env, space, 'GET', '/health');
    if (!h.ok) return h;
    const { format } = await h.json();
    return json({ on, since, format, ...(hubAllowed(env, space) ? { hub: true } : {}) });
  }
  if (p === '/memory/docs' || p.startsWith('/memory/docs/')) return docsRoutes(req, env, space, p.slice('/memory/docs'.length));
  const it = p.match(/^\/memory\/items\/([^/]*)$/), tl = p.match(/^\/memory\/timeline\/([^/]*)$/);
  const known = p === '/memory/items' || p === '/memory/search' || it || tl;
  if (!known) return json({ error: 'not found' }, 404);
  const allowed = p === '/memory/search' ? 'POST' : it ? ['GET', 'PUT'] : 'GET';
  if (![].concat(allowed).includes(m)) return json({ error: 'method not allowed' }, 405);
  if (!(await optionOf(env, space)).on) return json({ error: OFF }, 409);
  // débit compté avant de lire le corps ou de joindre le service (status, plus haut, n'est pas compté)
  const wait = await overRate(env, space, it && m === 'PUT' ? 'write' : 'read');
  if (wait) return tooMany(wait);

  if (p === '/memory/items') return relay(env, space, 'GET', '/items');
  if (p === '/memory/search') return searchRoute(req, env, space);
  if (it && m === 'PUT') return putItem(req, env, space, it[1], async () => (await optionOf(env, space)).on);
  return readRoute(env, space, it ? 'items' : 'timeline', (it || tl)[1]);
}

// ---------------------------------------------------------------- jetons « lecture mémoire » (S-05)
export const TOKENS_MAX = 10;
const TOKEN = /^mem_[0-9a-f]{64}$/, TOKEN_ID = /^[0-9a-f]{16}$/; // identifiant montré : début de l'empreinte
const LABEL_MAX = 60;
const LAST_USED_MS = 60e3; // dernier usage écrit au plus une fois par minute
const sha256 = async v => hex(await crypto.subtle.digest('SHA-256', enc.encode(v)));

// jeton de l'en-tête Authorization (forme « mem_… », valable ou non) ; '' pour une clé de synchro ou rien
export const memoryToken = req => /^Bearer\s+(mem_\S*)\s*$/i.exec(req.headers.get('authorization') || '')?.[1] || '';
// jeton dans l'adresse (elle finit dans des journaux et des historiques) : la requête est refusée
export function tokenInUrl(url) {
  if (url.searchParams.has('access_token')) return true;
  let u = url.pathname + url.search;
  try { u = decodeURIComponent(u); } catch { /* adresse mal codée : cherchée telle quelle */ }
  return /mem_(?:at_|rt_)?[0-9a-f]{64}/i.test(u);
}

// adresse publique du MCP : MEMORY_MCP_URL si elle est valable et sans identifiants, sinon l'hôte servi. Le jeton y sera
// envoyé : https obligatoire, http pour un hôte local seulement (derrière un relais TLS, l'hôte servi est vu en http)
export function mcpUrlOf(env, url) {
  try {
    const u = new URL(String(env.MEMORY_MCP_URL || ''));
    if ((u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL.has(u.hostname))) && !u.username && !u.password) return u.href;
  } catch { /* absente ou invalide */ }
  return (LOCAL.has(url.hostname) ? url.origin : 'https://' + url.host) + '/memory/mcp';
}
// Origin (envoyé par les navigateurs) : absent, ou celui de l'hôte servi ou de l'adresse publique du MCP (derrière un
// relais TLS, l'hôte servi est vu en http). Sur /memory/mcp, aussi les sites des IA connues (S-07) : l'accès demande de
// toute façon un jeton en en-tête, sans cookie, et aucune réponse CORS n'est envoyée
const MCP_ORIGINS = new Set(['https://claude.ai', 'https://claude.com', 'https://chatgpt.com']);
function originOk(req, env, url) {
  const o = req.headers.get('origin');
  return o === null || o === url.origin || o === new URL(mcpUrlOf(env, url)).origin || (url.pathname === '/memory/mcp' && MCP_ORIGINS.has(o));
}
// 401 : sur /memory/mcp, mène un client MCP aux métadonnées OAuth (RFC 9728, S-07) ; ailleurs, comme avant
function unauthorized(req, env, url) {
  let auth = 'Bearer realm="csm-memoire"';
  if (url.pathname === '/memory/mcp') {
    const u = new URL(mcpUrlOf(env, url));
    auth += `, resource_metadata="${u.origin}/.well-known/oauth-protected-resource${u.pathname}", scope="memory:read"` + (req.headers.get('authorization') ? ', error="invalid_token"' : '');
  }
  return new Response(JSON.stringify({ error: 'jeton inconnu ou révoqué' }), { status: 401, headers: { ...NO_STORE, 'www-authenticate': auth } });
}

// jeton connu, de la bonne sorte et pas expiré → { id, space, last_used, oauth } ; sinon null. oauth : accès d'une
// application connectée (S-07, src/oauth-store.js), sinon jeton créé dans Mon compte
async function tokenRow(env, url, token, kind = 'jeton') {
  if (token.startsWith('mem_at_')) { const g = await grantRow(env, token, mcpUrlOf(env, url)); return g && { ...g, oauth: true }; }
  if (!TOKEN.test(token)) return null;
  return env.DB.prepare(`SELECT h, substr(h, 1, 16) AS id, space, last_used FROM csm_memory_tokens WHERE h = ? AND kind = ? AND (exp IS NULL OR exp > ?)`).bind(await sha256(token), kind, Date.now()).first();
}
// dernier usage, écrit au plus une fois par minute
async function touch(env, row) {
  const now = Date.now(), before = now - LAST_USED_MS;
  if (row.last_used && row.last_used > before) return;
  const [table, key, value] = row.oauth ? ['csm_oauth_grants', 'id', row.id] : ['csm_memory_tokens', 'h', row.h];
  await env.DB.prepare(`UPDATE ${table} SET last_used = ?1 WHERE ${key} = ?2 AND (last_used IS NULL OR last_used <= ?3)`).bind(now, value, before).run();
}
// lecture permise à un jeton : { mcp } | { search } | { what, ref } ; sinon null
function tokenRead(m, p) {
  if (p === '/memory/mcp') return { mcp: true };
  if (p === '/memory/search') return m === 'POST' ? { search: true } : null;
  const r = m === 'GET' && /^\/memory\/(items|timeline)\/([^/]+)$/.exec(p);
  return r ? { what: r[1], ref: r[2] } : null;
}
// lecture d'un outil MCP → { status, body } (memory-mcp.js) ; 503 si le service ne répond pas ou pas en JSON
async function mcpRead(env, space, what, arg) {
  let r;
  const docs = what === 'docs' || (what !== 'search' && DOC_REF.test(arg));
  if (docs && !hubAllowed(env, space)) return { status: 404, body: { error: 'introuvable' } };
  if (docs) space = await hubSpace(space);
  if (what === 'search' || what === 'docs') {
    const s = searchOf(arg, docs ? { full: true } : {});
    if (s.error) return { status: 400, body: { error: s.error } };
    r = await serviceCall(env, space, 'POST', '/search', s.body);
  } else r = await serviceCall(env, space, 'GET', `/${what === 'item' ? 'items' : 'timeline'}/${arg}`);
  try { return { status: r.status, body: await r.json() }; } catch { return { status: 503, body: null }; }
}

// fiches privées du plugin (src/notes.js) : accès « Claude Code » seulement, dans l'espace de son titulaire
export async function notesRoutes(req, env, url) {
  if (!originOk(req, env, url)) return json({ error: 'origine refusée' }, 403);
  const row = await tokenRow(env, url, memoryToken(req), 'notes');
  if (!row) return unauthorized(req, env, url);
  const stop = await blockedStop(env, row.space); if (stop) return stop;
  const id = /^\/memory\/notes\/([^/]+)$/.exec(url.pathname)?.[1], put = req.method === 'PUT' && id;
  if (!put && !(req.method === 'GET' && url.pathname === '/memory/notes')) return json({ error: 'not found' }, 404);
  const wait = await overRate(env, row.space, 'jeton:' + row.id, MEMORY_RATE.token) || await overRate(env, row.space, 'tokens'); if (wait) return tooMany(wait);
  await touch(env, row);
  if (!put) return listNotes(env, row.space, Number(url.searchParams.get('since')));
  const { b, big } = await noteBody(req); if (big) return big;
  // accès relu une fois le corps arrivé : révoqué entre-temps, rien n'est écrit
  return await tokenRow(env, url, memoryToken(req), 'notes') && !await blockedStop(env, row.space) ? putNote(env, row.space, id, b) : unauthorized(req, env, url);
}

// toute requête /memory portant un jeton, et /memory/mcp (réservé aux jetons : clé de synchro refusée)
export async function memoryTokenRoutes(req, env, url) {
  if (!originOk(req, env, url)) return json({ error: 'origine refusée' }, 403);
  const row = await tokenRow(env, url, memoryToken(req));
  if (!row) return unauthorized(req, env, url);
  const space = row.space;
  // espace bloqué : 403. Requête sans les en-têtes du client : un jeton n'enregistre ni machine ni nom
  const stop = await blockedStop(env, space);
  if (stop) return stop;
  const read = tokenRead(req.method, url.pathname);
  if (!read) return json({ error: 'ce jeton ne permet que de lire la mémoire' }, 403);
  if (row.oauth && !read.mcp) return json({ error: 'cet accès ne vaut que pour le serveur MCP' }, 403);
  const wait = await overRate(env, space, 'jeton:' + row.id, MEMORY_RATE.token) || await overRate(env, space, 'tokens');
  if (wait) return tooMany(wait);
  await touch(env, row);
  if (!(await optionOf(env, space)).on) return json({ error: OFF }, 409);
  // accès relu juste avant chaque appel au service : un corps gardé ouvert ne survit ni à la révocation, ni au blocage, ni à
  // l'option coupée entre-temps
  const still = async () => !!await tokenRow(env, url, memoryToken(req)) && !await blockedStop(env, space) && (await optionOf(env, space)).on;
  if (read.mcp) return memoryMcp(req, async (what, arg) => (await still() ? mcpRead(env, space, what, arg) : { status: 401, body: { error: 'jeton inconnu ou révoqué' } }), { hub: hubAllowed(env, space) });
  return read.search ? searchRoute(req, env, space, async () => (await still() ? null : unauthorized(req, env, url))) : readRoute(env, space, read.what, read.ref);
}

// pourquoi aucun jeton ne peut être créé ; '' sinon
async function noToken(env, space, write) {
  if (!write && !(await optionOf(env, space)).on) return OFF;
  const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM csm_memory_tokens WHERE space = ? AND kind IN ('jeton', 'notes')`).bind(space).first();
  return n >= TOKENS_MAX ? `${TOKENS_MAX} jetons au plus : révoques-en un d'abord` : '';
}
// création : plafond et option vérifiés dans la même écriture (créations en parallèle, option coupée entre-temps)
async function createToken(req, env, space, ctx, b) {
  if (typeof b?.label !== 'string') return json({ error: 'nom du jeton attendu' }, 400);
  const write = b.write === true, label = b.label.replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim() || 'Autre IA';
  if (label.length > LABEL_MAX) return json({ error: `nom du jeton trop long (${LABEL_MAX} caractères au plus)` }, 400);
  // refus connus d'avance : pas comptés parmi les créations de l'heure
  const why = await noToken(env, space, write);
  if (why) return json({ error: why }, 409);
  const wait = await overRate(env, space, 'creations', MEMORY_RATE.creations, HOUR_MS);
  if (wait) return tooMany(wait, 'trop de jetons créés, réessaie dans une heure');
  const token = 'mem_' + hex(crypto.getRandomValues(new Uint8Array(32)));
  const h = await sha256(token), id = h.slice(0, 16), created = Date.now();
  const out = await env.DB.prepare(`INSERT INTO csm_memory_tokens (h, space, label, created, kind) SELECT ?1, ?2, ?3, ?4, ?6
    WHERE (SELECT COUNT(*) FROM csm_memory_tokens WHERE space = ?2 AND kind IN ('jeton', 'notes')) < ?5
      AND (?6 = 'notes' OR EXISTS (SELECT 1 FROM csm_memory_opt WHERE space = ?2 AND enabled = 1))`).bind(h, space, label, created, TOKENS_MAX, write ? 'notes' : 'jeton').run();
  if (!out.meta?.changes) return json({ error: await noToken(env, space, write) || 'création refusée' }, 409);
  void audit(env, ctx, req, 'compte', write ? 'accès Claude Code à la mémoire créé' : 'jeton mémoire créé', { space, detail: id });
  void alert(env, ctx, `${write ? 'accès Claude Code à' : 'jeton de lecture de'} la mémoire IA créé dans l'espace ${space.slice(0, 12)}…`, space);
  return json({ id, token, label, created, ...(write ? { write } : {}) });
}
async function revokeToken(req, env, space, ctx, b) {
  const id = b?.id;
  if (typeof id !== 'string' || !TOKEN_ID.test(id)) return json({ error: 'jeton invalide' }, 400);
  const [gone] = await env.DB.batch([
    env.DB.prepare('DELETE FROM csm_memory_tokens WHERE space = ? AND substr(h, 1, 16) = ?').bind(space, id),
    env.DB.prepare('DELETE FROM csm_memory_rate WHERE space = ? AND kind = ?').bind(space, 'jeton:' + id),
  ]);
  if (!gone.meta?.changes) {
    // pas un jeton : application connectée (S-07) ; accès et renouvellement refusés aussitôt
    if (!await dropGrant(env, space, id)) return json({ error: 'accès inconnu' }, 404);
    void audit(env, ctx, req, 'compte', 'accès mémoire révoqué', { space, detail: id });
    return json({ ok: true });
  }
  void audit(env, ctx, req, 'compte', 'jeton mémoire révoqué', { space, detail: id });
  return json({ ok: true });
}

// carte « Mémoire IA » de Mon compte (GET /account) ; undefined sans la fonction. Fiches et place demandées au service
// (2 s et 10 fois par minute au plus) quand l'option est active ; null si elles ne sont pas connues. busy : trop
// d'affichages, service pas joint ; purging : effacement pas encore confirmé par le service
// suspended : fonction coupée sur le serveur alors que ce compte y a encore une option active ou des fiches (désactiver reste
// possible)
export async function memoryAccount(env, url, space) {
  const suspended = !memoryEnabled(env);
  if (suspended && !await memoryLeft(env, space)) return undefined;
  const opt = await optionOf(env, space);
  const { results } = await env.DB.prepare(`SELECT substr(h, 1, 16) AS id, label, created, last_used AS lastUsed, kind = 'notes' AS write FROM csm_memory_tokens
    WHERE space = ? AND kind IN ('jeton', 'notes') ORDER BY created DESC, h`).bind(space).all();
  let use = null;
  const busy = opt.on && !suspended && !!await overRate(env, space, 'usage');
  if (opt.on && !suspended && !busy) try { use = await (await serviceCall(env, space, 'GET', '/usage', undefined, { timeout: 2000 })).json(); } catch { /* service muet */ }
  let docs = null; // documents du Savoir en ligne : même s'il n'est plus permis, pour pouvoir les effacer
  if (opt.on && !suspended && !busy) try { docs = await (await serviceCall(env, await hubSpace(space), 'GET', '/usage', undefined, { timeout: 2000 })).json(); } catch { /* service muet */ }
  // effacement en attente : l'afficher ne doit jamais empêcher la page de s'ouvrir
  const purging = !opt.on && await pendingPurge(env, space).catch(() => null) !== null;
  const num = v => (Number.isFinite(v) ? v : null);
  return { ...opt, items: num(use?.items), bytes: num(use?.bytes), ...(num(docs?.items) || hubAllowed(env, space) ? { docs: { items: num(docs?.items), bytes: num(docs?.bytes) } } : {}), tokens: results.map(({ write, ...r }) => ({ ...r, ...(write ? { write: true } : {}) })), apps: await grantsOf(env, space), max: TOKENS_MAX, mcpUrl: mcpUrlOf(env, url), ...(busy ? { busy } : {}), ...(purging ? { purging } : {}), ...(suspended ? { suspended } : {}) };
}

// corps JSON des routes du compte, borné : { b } (null si illisible) ou { big : réponse 413 }
const ACCOUNT_MAX = 4 * 1024;
async function accountBody(req) {
  const raw = await readBody(req, ACCOUNT_MAX);
  if (!raw) return { big: json({ error: 'requête trop grosse' }, 413) };
  try { return { b: JSON.parse(new TextDecoder().decode(raw)) }; } catch { return { b: null }; }
}
// fiches lues dans la page Mon compte : { q, limit } → résultats ; { offset, limit } → { total, items } (les plus récentes) ; { id } → { text }
async function accountRead(env, space, sub, b) {
  if (!(await optionOf(env, space)).on) return json({ error: OFF }, 409);
  const wait = await overRate(env, space, 'read');
  if (wait) return tooMany(wait);
  if (sub === '/item') return readRoute(env, space, 'items', typeof b?.id === 'string' ? encodeURIComponent(b.id) : '');
  if (sub === '/recent') return recentRoute(env, space, b);
  if (sub === '/export') return relay(env, space, 'POST', '/export', JSON.stringify({ offset: Number(b?.offset) || 0 }));
  const s = searchOf(b);
  return s.error ? json({ error: s.error }, 400) : relay(env, space, 'POST', '/search', s.body);
}
// une fiche oubliée ici ne revient jamais (pierre tombale) ; un ordinateur qui a Kalyxo garde la sienne, hors ligne
async function accountEdit(req, env, space, ctx, sub, b) {
  if (!(await optionOf(env, space)).on) return json({ error: OFF }, 409);
  if (typeof b?.id !== 'string' || !ITEM.test(b.id)) return json({ error: 'identifiant invalide' }, 400);
  const wait = await overRate(env, space, 'write');
  if (wait) return tooMany(wait);
  if (sub === '/title') return relay(env, space, 'POST', '/title', JSON.stringify({ id: b.id, title: String(b.title || '').slice(0, 400) }));
  void audit(env, ctx, req, 'compte', 'fiche de mémoire oubliée', { space, detail: b.id });
  return relay(env, space, 'PUT', '/items/' + b.id, JSON.stringify({ v: 1, id: b.id, updated: Date.now(), forgotten: true }));
}
export async function accountMemory(req, env, space, ctx, url) {
  const sub = url.pathname.slice('/account/memory'.length); // '' | '/tokens' | '/revoke' | '/search' | '/recent' | '/item' | '/export' | '/forget' | '/title' | '/docs-clear'
  const enabled = memoryEnabled(env); // coupée : lire l'option et désactiver seulement
  if (sub) {
    if (!enabled) return json({ error: 'not found' }, 404);
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    // coupé par l'administrateur : ni lecture, ni écriture, ni nouvel accès depuis la page ; révoquer un accès reste possible
    const cut = sub === '/revoke' ? null : await blockedStop(env, space);
    if (cut) return cut;
    if (sub === '/notes' || sub === '/notes-put') {
      const slow = await overRate(env, space, sub === '/notes' ? 'read' : 'write'); if (slow) return tooMany(slow);
      const got = await noteBody(req); if (got.big) return got.big;
      return sub === '/notes' ? listNotes(env, space, got.b?.since) : putNote(env, space, got.b?.id, got.b);
    }
    const { b, big } = await accountBody(req);
    if (big) return big;
    if (sub === '/docs-clear') return await eraseDocs(env, space) ? json({ ok: true }) : json({ error: DOWN }, 503);
    if (['/forget', '/title'].includes(sub)) return accountEdit(req, env, space, ctx, sub, b);
    if (['/search', '/recent', '/item', '/export'].includes(sub)) return accountRead(env, space, sub, b);
    return sub === '/tokens' ? createToken(req, env, space, ctx, b) : revokeToken(req, env, space, ctx, b);
  }
  if (req.method === 'GET') return json(await optionOf(env, space));
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const { b, big } = await accountBody(req);
  if (big) return big;
  if (typeof b?.on !== 'boolean') return json({ error: 'on : true ou false attendu' }, 400);
  if (b.on && !enabled) return json({ error: 'not found' }, 404);
  return b.on ? turnOn(req, env, space, ctx) : turnOff(req, env, space, ctx);
}

// activation, dans une seule écriture : jamais avant la fin de l'effacement précédent (ses fiches reviendraient), ni pour un
// espace supprimé entre-temps. Une clé de SYNC_KEYS n'a pas de ligne d'espace
async function turnOn(req, env, space, ctx) {
  const cur = await optionOf(env, space);
  if (cur.on) return json({ ...cur, changed: false });
  const WAIT = 'l’effacement précédent n’est pas terminé, réessaie dans quelques minutes';
  if (!await runPurge(env, space)) return json({ error: WAIT }, 503);
  const known = (await keySpaces(env)).includes(space) ? 1 : 0;
  const now = Date.now();
  const out = await env.DB.prepare(`INSERT INTO csm_memory_opt (space, enabled, since, at) SELECT ?1, 1, ?2, ?2
    WHERE NOT EXISTS (SELECT 1 FROM csm_memory_purge WHERE space = ?1)
      AND (?3 = 1 OR EXISTS (SELECT 1 FROM csm_spaces WHERE space = ?1) OR EXISTS (SELECT 1 FROM csm_auth WHERE space = ?1))
    ON CONFLICT(space) DO UPDATE SET enabled = 1, since = ?2, at = ?2`).bind(space, now, known).run();
  if (!out.meta?.changes) return await pendingPurge(env, space) === null ? json({ error: 'ce compte n’existe plus' }, 409) : json({ error: WAIT }, 503);
  void audit(env, ctx, req, 'compte', 'mémoire IA activée', { space, dev: devOf(req), detail: '' });
  return json({ on: true, since: now, changed: true });
}

// désactivation : option coupée, accès révoqués et effacement demandé dans la même transaction, puis fiches effacées
async function turnOff(req, env, space, ctx) {
  const cur = await optionOf(env, space);
  if (!cur.on) return json({ ...cur, changed: false, ...(await pendingPurge(env, space) === null ? {} : { purged: await runPurge(env, space) }) });
  const now = Date.now();
  const [, , apps, , n] = (await env.DB.batch([
    env.DB.prepare('UPDATE csm_memory_opt SET enabled = 0, since = ?2, at = ?2 WHERE space = ?1').bind(space, now),
    askPurgeStmt(env, space, now),
    ...dropSpaceStmts(env, space), // connexions, puis codes
    env.DB.prepare("DELETE FROM csm_memory_tokens WHERE space = ? AND kind <> 'notes'").bind(space), // les fiches privées n'en dépendent pas
    env.DB.prepare("DELETE FROM csm_memory_rate WHERE space = ? AND kind LIKE 'jeton:%'").bind(space),
  ])).map(x => x.meta?.changes || 0), plural = k => (k > 1 ? 's' : '');
  const detail = [n && `${n} jeton${plural(n)} révoqué${plural(n)}`, apps && `${apps} application${plural(apps)} déconnectée${plural(apps)}`].filter(Boolean).join(', ');
  void audit(env, ctx, req, 'compte', 'mémoire IA désactivée', { space, dev: devOf(req), detail });
  return json({ on: false, since: null, changed: true, purged: await runPurge(env, space) });
}
