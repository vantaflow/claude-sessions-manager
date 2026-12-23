// Connexion OAuth au MCP distant de la mémoire IA (S-07), pour le bouton « Ajouter un connecteur » de ChatGPT et de
// Claude.ai : OAuth 2.1, code d'autorisation avec PKCE S256 obligatoire, clients publics enregistrés d'eux-mêmes (RFC 7591).
// GET  /.well-known/oauth-protected-resource[/memory/mcp], /.well-known/oauth-authorization-server   métadonnées (HEAD aussi)
// POST /oauth/register    enregistrement d'une application (JSON) → client_id, sans secret
// GET  /oauth/authorize   page d'autorisation (src/oauth-page.js) ; toute demande invalide : page 400, jamais de redirection
// POST /oauth/authorize   accord du titulaire (appel de la page, clé dérivée du code de synchro) → { redirect }
// POST /oauth/token       code ou renouvellement → accès d'une heure et renouvellement de 30 jours (formulaire)
// L'accès ne vaut que pour /memory/mcp (src/memory-routes.js), en lecture, dans l'espace du titulaire. Émetteur, page et
// ressource : origine de l'adresse publique du MCP (MEMORY_MCP_URL, sinon l'hôte servi), jamais url.origin (vue en http
// derrière un relais TLS). Aucun cookie, aucun en-tête CORS ; ni code, ni jeton, ni clé dans les journaux.
// Sans la fonction mémoire ou sans son secret : 404 partout.
import { audit, alert, blockedStop, ipOf, same } from './security.js';
import { readBody } from './read-body.js';
import { memoryEnabled, mcpUrlOf, optionOf, overRate } from './memory-routes.js';
import { authorizePage, errorPage } from './oauth-page.js';
import { OAUTH, HOUR_MS, RATE_SPACE, serviceOf, sha256, randomHex, addClient, clientOf, canConnect, pendingCodes, addCode, codeRow, takeCode, dropGrant, REFRESH, grantOfRefresh, rotate } from './oauth-store.js';

const SCOPE = 'memory:read', OFFLINE = 'offline_access';
const BODY_MAX = 8 * 1024;
const NO_STORE = { 'content-type': 'application/json', 'cache-control': 'no-store', pragma: 'no-cache' };
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...NO_STORE, ...extra } });
// erreur OAuth : description en ASCII (RFC 6749, § 5.2)
const fail = (status, error, error_description, extra) => json({ error, error_description }, status, extra);
const busy = wait => fail(429, 'temporarily_unavailable', 'too many requests, retry later', { 'retry-after': String(wait) });
const badMethod = allow => fail(405, 'invalid_request', 'method not allowed', { allow });

const JSON_TYPE = /^application\/json\s*(;|$)/i;
const issuerOf = (env, url) => new URL(mcpUrlOf(env, url)).origin;
// portée accordée : la lecture, et offline_access rendu seulement s'il est demandé (le renouvellement est toujours délivré)
const scopeOf = asked => (String(asked || '').split(/\s+/).includes(OFFLINE) ? `${SCOPE} ${OFFLINE}` : SCOPE);

// borne par heure et par adresse ; adresse gardée sous forme d'empreinte
const ipRate = async (env, req, kind, max) => overRate(env, RATE_SPACE + (await sha256('csm-oauth-ip|' + ipOf(req))).slice(0, 32), kind, max, HOUR_MS);

// ---------------------------------------------------------------- métadonnées
function metadata(req, env, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return badMethod('GET, HEAD');
  const resource = mcpUrlOf(env, url), iss = issuerOf(env, url);
  const body = url.pathname === '/.well-known/oauth-authorization-server' ? {
    issuer: iss, authorization_endpoint: iss + '/oauth/authorize', token_endpoint: iss + '/oauth/token', registration_endpoint: iss + '/oauth/register',
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE, OFFLINE],
    authorization_response_iss_parameter_supported: true,
  } : { resource, authorization_servers: [iss], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'CSM - memoire IA (lecture seule)' };
  const r = json(body);
  return req.method === 'HEAD' ? new Response(null, { status: 200, headers: r.headers }) : r;
}

// ---------------------------------------------------------------- enregistrement
const URIS_MAX = 5, URI_MAX = 512, NAME_MAX = 60;
const LOCAL_HOST = new Set(['localhost', '127.0.0.1', '[::1]']);
// adresse de retour acceptable : https, ou http vers cette machine ; ni identifiants, ni fragment, ni joker, ni paramètre
// que la réponse ajoutera
function uriOk(v) {
  if (typeof v !== 'string' || v.length > URI_MAX || !/^https?:\/\/[\x21-\x7e]+$/.test(v) || /[\\#*]/.test(v)) return false;
  let u;
  try { u = new URL(v); } catch { return false; }
  if (u.username || u.password || /^https?:\/\/[^/?]*@/.test(v)) return false;
  if (['code', 'state', 'iss', 'error'].some(k => u.searchParams.has(k))) return false;
  return u.protocol === 'https:' || LOCAL_HOST.has(u.hostname);
}
// nom déclaré, montré entre guillemets au titulaire : aucune ponctuation d'ouverture ou de fermeture (guillemets,
// parenthèses, crochets de toute écriture, ornements ❛ à ❠ ; il passerait pour un texte de la page), sauf l'apostrophe ’ ;
// ni caractère invisible ou marque de sens d'écriture ; une lettre ou un chiffre au moins (revue sécurité de S-07, SEC-4)
const NAME_DROP = /(?!’)[\p{C}\p{Default_Ignorable_Code_Point}\p{Ps}\p{Pe}\p{Pi}\p{Pf}\u2800\u275b-\u2760"＂]/gu;
function cleanName(v) {
  const name = [...v.replace(/\s+/g, ' ').replace(NAME_DROP, '').replace(/ +/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  return /[\p{L}\p{N}]/u.test(name) ? name : 'Application sans nom';
}

async function register(req, env) {
  if (req.method !== 'POST') return badMethod('POST');
  const wait = await ipRate(env, req, 'register', OAUTH.knownIp); // toutes demandes, avant de lire le corps
  if (wait) return busy(wait);
  if (!JSON_TYPE.test(req.headers.get('content-type') || '')) return fail(415, 'invalid_client_metadata', 'application/json expected');
  const raw = await readBody(req, BODY_MAX);
  if (!raw) return fail(413, 'invalid_client_metadata', 'request too large');
  let b;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { b = null; }
  const meta = why => fail(400, 'invalid_client_metadata', why);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return meta('JSON object expected');
  if (!Array.isArray(b.redirect_uris) || !b.redirect_uris.length || b.redirect_uris.length > URIS_MAX || !b.redirect_uris.every(uriOk)) {
    return fail(400, 'invalid_redirect_uri', '1 to 5 https redirect URIs expected (http for localhost only)');
  }
  if (b.client_name != null && typeof b.client_name !== 'string') return meta('client_name must be a string');
  if (b.scope != null && typeof b.scope !== 'string') return meta('scope must be a string');
  if (b.grant_types != null && !(Array.isArray(b.grant_types) && b.grant_types.includes('authorization_code'))) return meta('grant_types must include authorization_code');
  if (b.response_types != null && !(Array.isArray(b.response_types) && b.response_types.includes('code'))) return meta('response_types must include code');
  // services connus à part (SEC-2) : des inconnus ne peuvent pas prendre leur place. Totaux comptés après les contrôles : une
  // adresse qui n'envoie que des demandes refusées n'use pas celui des autres
  const known = b.redirect_uris.every(serviceOf);
  const late = (!known && await ipRate(env, req, 'register-autres', OAUTH.registerIp))
    || await overRate(env, RATE_SPACE + 'tous', known ? 'register' : 'register-autres', known ? OAUTH.knownAll : OAUTH.registerAll, HOUR_MS);
  if (late) return busy(late);
  const now = Date.now(), id = 'cli_' + randomHex(16), name = cleanName(b.client_name || '');
  if (!await addClient(env, { id, name, uris: b.redirect_uris }, now)) return fail(503, 'temporarily_unavailable', 'too many registered clients, retry later', { 'retry-after': '3600' });
  return json({
    client_id: id, client_id_issued_at: Math.floor(now / 1000), client_name: name, redirect_uris: b.redirect_uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: scopeOf(b.scope),
  }, 201);
}

// ---------------------------------------------------------------- autorisation
const STATE_MAX = 2048, CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const repeated = q => [...q.keys()].length !== new Set(q.keys()).size;

// ressource demandée = la nôtre, à la casse du schéma et de l'hôte, au port par défaut et à une barre finale près
function sameResource(v, resource) {
  const norm = x => {
    const m = /^(https?):\/\/([^/?#@\\]+)([^#]*)$/i.exec(x);
    if (!m) return null;
    const scheme = m[1].toLowerCase(), host = m[2].toLowerCase().replace(scheme === 'https' ? /:443$/ : /:80$/, '');
    return `${scheme}://${host}${m[3].replace(/\/$/, '')}`;
  };
  return norm(v) !== null && norm(v) === norm(resource);
}
// adresse de retour enregistrée : à l'identique ; http vers cette machine : port libre (RFC 8252, § 7.3), le reste à l'identique
const noPort = v => { const m = /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d{1,5})?((?:[/?].*)?)$/.exec(v); return m && m[1] + m[2]; };
const uriKnown = (v, uris) => uris.includes(v) || (uriOk(v) && noPort(v) !== null && uris.some(x => noPort(x) === noPort(v)));

// demande d'autorisation (adresse de la page, puis corps de l'accord) → { client, uri, state, challenge, scope }, ou { error }
async function parseAuthRequest(env, url, query) {
  if (typeof query !== 'string' || query.length > BODY_MAX) return { error: 'Demande trop longue ou illisible.' };
  const q = new URLSearchParams(query), get = k => q.get(k) || '';
  if (repeated(q)) return { error: 'Un paramètre de la demande est répété.' };
  const client = get('client_id') && await clientOf(env, get('client_id'));
  if (!client) return { error: 'Application inconnue de ce serveur : retire le connecteur de l’application, puis ajoute-le de nouveau.' };
  const uri = get('redirect_uri');
  if (!uriKnown(uri, client.uris)) return { error: 'L’adresse de retour n’est pas celle que l’application a enregistrée.' };
  if (get('response_type') !== 'code' || !['', 'query'].includes(get('response_mode'))) return { error: 'Type de réponse non pris en charge.' };
  if (get('code_challenge_method') !== 'S256' || !CHALLENGE.test(get('code_challenge'))) return { error: 'L’application doit protéger sa demande (PKCE S256).' };
  if (q.has('resource') && !sameResource(get('resource'), mcpUrlOf(env, url))) return { error: 'La demande vise une autre adresse que la mémoire de ce serveur.' };
  if (get('state').length > STATE_MAX) return { error: 'Demande trop longue ou illisible.' };
  return { client, uri, state: q.get('state'), challenge: get('code_challenge'), scope: scopeOf(get('scope')) };
}
// retour vers l'application : paramètres ajoutés à la suite, requête d'origine intacte ; iss (RFC 9207) toujours
function returnTo(a, iss, params) {
  const all = Object.entries({ ...params, ...(a.state === null ? {} : { state: a.state }), iss });
  return a.uri + (a.uri.includes('?') ? '&' : '?') + all.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

async function showPage(req, env, url) {
  const query = url.search.slice(1), a = await parseAuthRequest(env, url, query);
  if (a.error) return errorPage(a.error);
  return authorizePage({ name: a.client.name, uri: a.uri, request: query, refuse: returnTo(a, issuerOf(env, url), { error: 'access_denied' }) });
}

// accord : aucune autorité ambiante (pas de cookie) ; clé dérivée du code de synchro en en-tête, Origin exacte
const no = (status, error, message, extra) => json({ error, message }, status, extra);
// Derrière un relais TLS, wrangler dev réécrit en http l'Origin de l'hôte servi : acceptée seulement si le navigateur certifie
// « same-origin » (Sec-Fetch-Site), ce qu'une vraie page en http n'obtient jamais vers une adresse https
function sameOrigin(origin, site, iss, url) {
  if (origin === iss) return site === null || site === 'same-origin';
  return site === 'same-origin' && url.protocol === 'http:' && iss === 'https://' + url.host && origin === url.origin;
}
async function decide(req, env, url, ctx, spaceOf) {
  const iss = issuerOf(env, url), site = req.headers.get('sec-fetch-site');
  if (!sameOrigin(req.headers.get('origin'), site, iss, url)) return no(403, 'access_denied', 'page ouverte depuis une autre adresse que celle du serveur.');
  if (!JSON_TYPE.test(req.headers.get('content-type') || '')) return no(415, 'invalid_request', 'JSON attendu.');
  const late = wait => no(429, 'temporarily_unavailable', 'trop d’essais, réessaie dans une heure.', { 'retry-after': String(wait) });
  const wait = await ipRate(env, req, 'decide', OAUTH.decideIp);
  if (wait) return late(wait);
  const raw = await readBody(req, BODY_MAX);
  if (!raw) return no(413, 'invalid_request', 'demande trop longue.');
  let b;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { b = null; }
  const a = await parseAuthRequest(env, url, b?.request);
  if (a.error) return no(400, 'invalid_request', a.error);
  const space = await spaceOf(req, env);
  if (!space) return no(401, 'access_denied', 'code inconnu de ce serveur. Vérifie-le dans CSM › Réglages › Synchronisation.');
  // requête sans les en-têtes du client : n'enregistre ni machine ni nom
  if (await blockedStop(env, space)) return no(403, 'access_denied', 'cet espace est bloqué.');
  const now = Date.now();
  const why = async () => {
    if (!(await optionOf(env, space)).on) return 'la mémoire IA n’est pas activée pour ce compte. Active-la dans Mon compte, puis recommence.';
    if (!await canConnect(env, space, a.client.id, a.uri, now)) return `${OAUTH.grants} applications sont déjà connectées. Retires-en une dans Mon compte, puis recommence.`;
    return await pendingCodes(env, space, now) >= OAUTH.codes ? 'trop de demandes en attente, réessaie dans 10 minutes.' : '';
  };
  const first = await why();
  if (first) return no(409, 'access_denied', first);
  const mine = await overRate(env, space, 'oauth', OAUTH.decideSpace, HOUR_MS);
  if (mine) return late(mine);
  const code = b64url(crypto.getRandomValues(new Uint8Array(32))), grantId = randomHex(8);
  const ok = await addCode(env, { h: await sha256(code), grantId, client: a.client.id, space, label: a.client.name, uri: a.uri, challenge: a.challenge, resource: mcpUrlOf(env, url), scope: a.scope }, now);
  if (!ok) return no(409, 'access_denied', await why() || 'demande refusée, recommence depuis l’application.');
  void audit(env, ctx, req, 'compte', 'accès mémoire autorisé', { space, detail: grantId });
  void alert(env, ctx, `application connectée à la mémoire IA de l'espace ${space.slice(0, 12)}…`, space);
  return json({ redirect: returnTo(a, iss, { code }) });
}

// ---------------------------------------------------------------- jetons
const FORM_TYPE = /^application\/x-www-form-urlencoded\s*(;|$)/i, VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const invalid = why => fail(400, 'invalid_request', why), badGrant = why => fail(400, 'invalid_grant', why);
const tokens = (t, scope, ms) => json({ access_token: t.access, token_type: 'Bearer', expires_in: Math.floor(ms / 1000), refresh_token: t.refresh, scope });
// espace bloqué : rien n'est délivré, rien n'est révoqué non plus (la connexion reprend au déblocage)
const blocked = async (env, space) => !!await blockedStop(env, space);
const BLOCKED = () => fail(403, 'access_denied', 'this account is blocked');

async function fromCode(req, env, url, ctx, f, client) {
  const code = f.get('code'), verifier = f.get('code_verifier');
  if (!code || !verifier) return invalid('code and code_verifier are required');
  const c = await codeRow(env, await sha256(code)), now = Date.now();
  if (!c || c.exp <= now || c.client !== client.id || c.resource !== mcpUrlOf(env, url)) return badGrant('unknown or expired code');
  if (f.has('redirect_uri') && f.get('redirect_uri') !== c.uri) return badGrant('redirect_uri does not match');
  // preuve fausse : code pas consommé, un tiers sans le vérificateur ne peut pas le brûler
  const proof = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  if (!VERIFIER.test(verifier) || !same(proof, c.challenge)) return badGrant('code_verifier does not match');
  if (await blocked(env, c.space)) return BLOCKED();
  if (c.used) {
    if (await dropGrant(env, c.space, c.grant_id)) void audit(env, ctx, req, 'serveur', 'accès mémoire révoqué (code rejoué)', { space: c.space, detail: c.grant_id });
    return badGrant('code already used');
  }
  const t = await takeCode(env, c, now);
  if (!t) return badGrant('code already used, or access no longer allowed');
  if (t.replaced) void audit(env, ctx, req, 'serveur', `accès mémoire remplacé (${OAUTH.grants} au plus)`, { space: c.space, detail: t.replaced });
  return tokens(t, c.scope, OAUTH.accessMs);
}

async function fromRefresh(req, env, url, ctx, f, client) {
  const token = f.get('refresh_token');
  if (!token) return invalid('refresh_token is required');
  const now = Date.now(), dead = () => badGrant('unknown, expired or revoked refresh token');
  const g = REFRESH.test(token) ? await grantOfRefresh(env, token, now) : null;
  if (!g || g.client !== client.id || g.resource !== mcpUrlOf(env, url)) return dead();
  if (await blocked(env, g.space)) return BLOCKED();
  const t = await rotate(env, token, now);
  if (t?.replay) void audit(env, ctx, req, 'serveur', 'accès mémoire révoqué (renouvellement rejoué)', { space: t.space, detail: t.id });
  return t?.access ? tokens(t, t.scope, t.expiresIn) : dead();
}

async function issue(req, env, url, ctx) {
  if (req.method !== 'POST') return badMethod('POST');
  const wait = await ipRate(env, req, 'token', OAUTH.tokenIp);
  if (wait) return busy(wait);
  // jamais de code ni de jeton dans l'adresse (elle finit dans des journaux)
  if (url.search) return invalid('parameters must be sent in the body');
  if (!FORM_TYPE.test(req.headers.get('content-type') || '')) return fail(415, 'invalid_request', 'application/x-www-form-urlencoded expected');
  const raw = await readBody(req, BODY_MAX);
  if (!raw) return fail(413, 'invalid_request', 'request too large');
  const f = new URLSearchParams(new TextDecoder().decode(raw));
  if (repeated(f)) return invalid('repeated parameter');
  const type = f.get('grant_type'), run = { authorization_code: fromCode, refresh_token: fromRefresh };
  if (!type) return invalid('grant_type is required');
  if (!Object.hasOwn(run, type)) return fail(400, 'unsupported_grant_type', 'authorization_code or refresh_token expected');
  if (!f.get('client_id')) return invalid('client_id is required');
  const client = await clientOf(env, f.get('client_id'));
  if (!client) return fail(400, 'invalid_client', 'unknown client');
  if (f.has('resource') && !sameResource(f.get('resource'), mcpUrlOf(env, url))) return fail(400, 'invalid_target', 'unknown resource');
  return run[type](req, env, url, ctx, f, client);
}

// ---------------------------------------------------------------- aiguillage
export const oauthPath = p => /^\/(oauth(\/.*)?|\.well-known\/oauth-(protected-resource|authorization-server)(\/.*)?)$/.test(p);
export async function oauthRoutes(req, env, url, ctx, { spaceOf }) {
  const p = url.pathname, none = () => json({ error: 'not found' }, 404);
  if (!memoryEnabled(env)) return none();
  const pr = '/.well-known/oauth-protected-resource';
  if (p === '/.well-known/oauth-authorization-server' || p === pr || p === pr + new URL(mcpUrlOf(env, url)).pathname) return metadata(req, env, url);
  if (p === '/oauth/register') return register(req, env);
  if (p === '/oauth/authorize') return req.method === 'GET' ? showPage(req, env, url) : req.method === 'POST' ? decide(req, env, url, ctx, spaceOf) : badMethod('GET, POST');
  if (p === '/oauth/token') return issue(req, env, url, ctx);
  return none();
}
