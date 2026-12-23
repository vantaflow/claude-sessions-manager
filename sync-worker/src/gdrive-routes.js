// Copie Google Drive : brancher (ou rebrancher) le Google Drive d'un espace. Le serveur reste la référence ; Drive n'est
// qu'une copie, écrite après le serveur (src/mirror.js, plus tard).
// POST /account/gdrive/connect      (page Mon compte, espace authentifié) -> { url } + cookie __Host-csm_gd
//      état aléatoire à usage unique (32 octets), lié à l'espace et au navigateur (cookie) ; seules leurs empreintes
//      sont gardées (csm_gdrive_states, 10 min, 5 au plus par espace) ; PKCE S256, verifier = HMAC(GDRIVE_KEY, état).
// GET  /gdrive/callback?state=&code= (retour Google, routé avant le contrôle d'accès) -> page autonome sans script
//      même compte Google et dossier encore là : seul le jeton change ; sinon nouveau dossier « CSM Sync » (autre
//      compte : ancien dossier à la corbeille et ancien accès révoqué au mieux, sauf compte utilisé par un autre espace).
//      Écritures gardées : l'espace doit exister (SEC-C3) et la ligne ne pas avoir changé depuis sa lecture (since,
//      MIS-3) ; sinon rien n'est écrit, le dossier créé part à la corbeille et l'accès inutilisé est révoqué.
//      Premier branchement ou autre compte : alerte de l'administrateur et annonce aux machines (SEC-C1).
// Jamais de jeton, de code ni d'adresse Google dans une réponse JSON, un journal ou la base (adresse : page seulement).
import { gdrive, exchangeCode, revokeToken, sealToken, forgetToken, b64url } from './gdrive.js';
import { googleUrls, gdriveEnabled, isLocalHost } from './gdrive-config.js';
import { audit, alert, hex, same } from './security.js';

const enc = new TextEncoder();
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const COOKIE = '__Host-csm_gd';
const STATE_MS = 600e3, STATES_MAX = 5;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const notFound = () => json({ error: 'not found' }, 404);

const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const sha256Hex = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const isBlocked = async (env, space) => !!(await env.DB.prepare('SELECT 1 AS x FROM csm_blocked WHERE space = ?').bind(space).first());
const spaceExists = async (env, space) => !!(await env.DB.prepare('SELECT 1 AS x FROM csm_spaces WHERE space = ?').bind(space).first());
// verifier PKCE dérivé de l'état (jamais stocké) ; challenge = base64url(SHA-256(verifier))
async function pkceVerifier(env, state) {
  const key = await crypto.subtle.importKey('raw', enc.encode(env.GDRIVE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('csm-gdrive-pkce|' + state))));
}
const challengeOf = async v => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(v))));
// derrière un proxy TLS (Caddy sur le VPS), la requête arrive en http : l'adresse publique est toujours en https
const redirectOf = url => (isLocalHost(url.hostname) ? url.origin : 'https://' + url.host) + '/gdrive/callback';

// GDRIVE_TEST posé et hôte servi non local : ignoré (googleUrls rend les adresses Google réelles), signalé une fois
// par isolat, sans aucune valeur de configuration
let warned = false;
export function warnTestFlag(env, url) {
  if (warned || !env || env.GDRIVE_TEST === undefined || isLocalHost(url.hostname)) return;
  warned = true;
  console.warn('CSM : GDRIVE_TEST posé mais hôte servi non local : ignoré, adresses Google réelles');
}

// un autre espace utilise-t-il encore ce compte Google (jeton présent) ? Alors pas de révocation (elle couperait tout)
export async function sharedAcct(env, acct, space) {
  if (!acct) return false;
  return !!(await env.DB.prepare('SELECT 1 AS x FROM csm_gdrive WHERE acct = ? AND space <> ? AND tok IS NOT NULL LIMIT 1').bind(acct, space).first());
}
// ce compte Google sert-il à un espace, celui-ci compris (ligne relue) ?
const acctInUse = async (env, acct) => !!(await env.DB.prepare('SELECT 1 AS x FROM csm_gdrive WHERE acct = ? AND tok IS NOT NULL LIMIT 1').bind(acct).first());

// ---------------------------------------------------------------- POST /account/gdrive/connect
export async function gdriveConnect(req, env, url, space, ctx) {
  if (!gdriveEnabled(env)) return notFound();
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  warnTestFlag(env, url);
  if (await isBlocked(env, space)) return json({ error: 'espace bloqué : copie impossible' }, 403);
  const now = Date.now();
  const state = randomToken(), cookie = randomToken();
  const out = await env.DB.batch([
    env.DB.prepare('DELETE FROM csm_gdrive_states WHERE exp < ?').bind(now),
    env.DB.prepare(`INSERT INTO csm_gdrive_states (h, space, ck, exp) SELECT ?1, ?2, ?3, ?4
      WHERE (SELECT COUNT(*) FROM csm_gdrive_states WHERE space = ?2) < ${STATES_MAX}`).bind(await sha256Hex(state), space, await sha256Hex(cookie), now + STATE_MS),
  ]);
  if (!out[1]?.meta?.changes) return json({ error: 'trop de branchements en cours : réessayez dans 10 minutes' }, 429);
  const q = new URLSearchParams({
    client_id: env.GDRIVE_CLIENT_ID, redirect_uri: redirectOf(url), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', state, code_challenge: await challengeOf(await pkceVerifier(env, state)), code_challenge_method: 'S256',
  });
  void audit(env, ctx, req, 'compte', 'copie Google Drive demandée', { space });
  void alert(env, ctx, `copie Google Drive demandée pour l'espace ${space.slice(0, 12)}…`, space);
  return json({ url: `${googleUrls(env).auth}?${q}` }, 200, { 'set-cookie': `${COOKIE}=${cookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` });
}

// ---------------------------------------------------------------- page de retour (autonome, sans script)
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// lines : HTML déjà échappé par l'appelant
export function callbackPage(status, title, lines) {
  const body = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#222}h1{font-size:1.3rem}a{color:#1a5fb4}</style></head>
<body><h1>${esc(title)}</h1>${lines.map(l => `<p>${l}</p>`).join('')}<p><a href="/compte">Retour à la page Mon compte</a></p></body></html>`;
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    },
  });
}
const refused = (status, why) => callbackPage(status, 'Copie Google Drive non activée', [esc(why), 'Rien n’a changé : relancez la copie depuis la page Mon compte.']);
const when = t => { const d = new Date(t); return Number.isFinite(d.getTime()) ? `${d.toISOString().slice(0, 10)} à ${d.toISOString().slice(11, 16)} (UTC)` : ''; };

// ancien compte Google (autre compte au retour) : dossier à la corbeille et accès révoqué au mieux, en arrière-plan
async function cleanOld(env, space, old) {
  try {
    const d = gdrive(env, { space, tok: String(old.tok), folder: old.folder || undefined, cache: new Map() });
    if (old.folder) await d.trashFolder().catch(() => {});
    if (!(await sharedAcct(env, old.acct, space))) await d.revoke().catch(() => {});
  } catch { }
}

// ---------------------------------------------------------------- GET /gdrive/callback
export async function gdriveCallback(req, env, url, ctx) {
  if (!gdriveEnabled(env)) return notFound();
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  warnTestFlag(env, url);
  const state = url.searchParams.get('state') || '';
  if (!TOKEN_RE.test(state)) return refused(400, 'Retour Google invalide.');
  // SEC-2 : sans cookie, refus avant toute requête base
  const cookie = /(?:^|;\s*)__Host-csm_gd=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('cookie') || '')?.[1];
  if (!cookie) return refused(403, 'Autorisation demandée depuis un autre navigateur.');
  // usage unique, gardé sur l'empreinte du cookie (SEC-1) : un autre navigateur ne consomme pas l'état
  const ck = await sha256Hex(cookie);
  const row = await env.DB.prepare('DELETE FROM csm_gdrive_states WHERE h = ? AND ck = ? RETURNING space, ck, exp').bind(await sha256Hex(state), ck).first();
  if (!row || !same(ck, row.ck)) return refused(400, 'Autorisation inconnue, déjà utilisée ou demandée depuis un autre navigateur.');
  if (row.exp < Date.now()) return refused(400, 'Autorisation expirée (10 minutes).');
  if (url.searchParams.has('error')) return refused(400, 'Autorisation refusée sur Google.');
  const space = row.space;
  // SEC-C3 : espace supprimé depuis la demande : aucun appel Google
  if (!(await spaceExists(env, space))) return refused(410, 'Cet espace n’existe plus.');
  if (await isBlocked(env, space)) return refused(403, 'Espace bloqué.');
  const code = url.searchParams.get('code') || '';
  if (!code || code.length > 1024) return refused(400, 'Retour Google invalide.');
  let t;
  try {
    t = await exchangeCode(env, { code, redirectUri: redirectOf(url), verifier: await pkceVerifier(env, state) });
  } catch { return refused(502, 'Google n’a pas confirmé l’autorisation, réessayez.'); }
  const scopes = new Set(t.scope.split(/\s+/).filter(Boolean));
  // refus sans révocation : elle retirerait l'accès de l'application à tout le compte Google, donc aussi aux autres
  // espaces branchés sur ce compte (inconnu à ce stade)
  if (scopes.size !== 1 || !scopes.has(SCOPE) || !t.refresh) {
    return refused(400, scopes.size === 1 && scopes.has(SCOPE) ? 'Google n’a pas donné d’accès durable : réessayez.' : 'Autorisation différente de « fichiers créés par Claude Sessions » (drive.file).');
  }
  let acct = null, email = '', info = null, tok, folder = null, created = false, written = false, kept = false;
  // échec : dossier créé pour rien à la corbeille, accès révoqué s'il ne sert à aucun espace (compte connu seulement)
  const undo = async () => {
    forgetToken(space);
    if (created) await gdrive(env, { space, tok, folder, access: t.access, cache: new Map() }).trashFolder().catch(() => {});
    const inUse = !acct || (await acctInUse(env, acct).catch(() => true));
    if (!inUse) await revokeToken(env, t.refresh).catch(() => false);
  };
  try {
    forgetToken(space);
    tok = await sealToken(env, space, t.refresh);
    info = await env.DB.prepare('SELECT tok, acct, folder, since, at FROM csm_gdrive WHERE space = ?').bind(space).first();
    const d = gdrive(env, { space, tok, folder: info?.folder || undefined, access: t.access });
    ({ acct, email } = await d.about());
    const now = Date.now();
    // même compte Google et dossier encore là : seul le jeton change
    let folderOk = false;
    if (info && info.acct === acct && info.folder) folderOk = await d.folderState().then(() => true, () => false);
    const exists = 'EXISTS (SELECT 1 FROM csm_spaces WHERE space = ?1)';
    let out;
    if (folderOk) {
      folder = info.folder;
      out = await env.DB.prepare(`UPDATE csm_gdrive SET tok = ?2, state = 'ok', at = ?3 WHERE space = ?1 AND since = ?4 AND acct = ?5 AND folder = ?6 AND ${exists}`)
        .bind(space, tok, now, info.since, acct, folder).run();
      kept = true;
    } else {
      folder = await gdrive(env, { space, tok, access: t.access }).createFolder();
      created = true;
      const write = info
        ? env.DB.prepare(`UPDATE csm_gdrive SET tok = ?2, acct = ?3, folder = ?4, state = 'ok', since = MAX(?5, since + 1), at = ?5 WHERE space = ?1 AND since = ?6 AND ${exists}`)
          .bind(space, tok, acct, folder, now, info.since)
        : env.DB.prepare(`INSERT INTO csm_gdrive (space, tok, acct, folder, state, since, at) SELECT ?1, ?2, ?3, ?4, 'ok', ?5, ?5 WHERE ${exists}
          ON CONFLICT(space) DO NOTHING`).bind(space, tok, acct, folder, now);
      // copies de l'ancien dossier oubliées, seulement si la nouvelle ligne a été écrite (même lot)
      out = (await env.DB.batch([write,
        env.DB.prepare('DELETE FROM csm_gdrive_files WHERE space = ?1 AND EXISTS (SELECT 1 FROM csm_gdrive WHERE space = ?1 AND folder = ?2 AND tok = ?3)').bind(space, folder, tok)]))[0];
    }
    written = !!out?.meta?.changes;
  } catch {
    if (!written) await undo().catch(() => {});
    return refused(502, 'Google Drive n’a pas pu être préparé, réessayez.');
  }
  if (!written) {
    // SEC-C3 : espace supprimé pendant le retour ; MIS-3 : ligne changée entre-temps (autre branchement)
    await undo().catch(() => {});
    return (await spaceExists(env, space).catch(() => true))
      ? refused(409, 'Un autre branchement a eu lieu en même temps : réessayez.')
      : refused(410, 'Cet espace n’existe plus.');
  }
  const first = !info || !info.tok, switched = !!(info && info.tok && info.acct && info.acct !== acct);
  if (switched) {
    const p = cleanOld(env, space, info);
    if (ctx?.waitUntil) ctx.waitUntil(p);
  }
  void audit(env, ctx, req, 'compte', kept ? 'copie Google Drive rebranchée' : switched ? 'copie Google Drive : autre compte Google' : first ? 'copie Google Drive activée' : 'copie Google Drive : nouveau dossier', { space });
  // SEC-C1 : premier branchement ou autre compte : alerte de l'administrateur et annonce aux machines de l'espace,
  // comme une nouvelle machine ; ni adresse ni identifiant du compte
  if (first || switched) {
    void alert(env, ctx, `copie Google Drive ${first ? 'activée' : 'branchée sur un autre compte Google'} pour un espace (${space.slice(0, 12)}…)`);
    if (env.HUB) {
      const label = first ? 'Google Drive : copie activée' : 'Google Drive : autre compte Google branché';
      const p = env.HUB.get(env.HUB.idFromName(space)).fetch(`https://hub/newdev?dev=gdrive&name=${encodeURIComponent(label)}`).catch(() => { });
      if (ctx?.waitUntil) ctx.waitUntil(p);
    }
  }
  const name = (await env.DB.prepare('SELECT name FROM csm_space_names WHERE space = ?').bind(space).first().catch(() => null))?.name || 'votre espace';
  const lines = [
    `L’espace « ${esc(name)} » est copié dans le Google Drive de ${esc(email || 'votre compte')}${kept ? ' (accès renouvelé, même dossier « CSM Sync »).' : ', dossier « CSM Sync ».'}`,
    'Le serveur reste la référence : la copie suit chaque envoi de vos machines, sans rien changer à leur synchro.',
  ];
  if (info?.at) lines.push(`Dernier branchement : ${esc(when(info.at))}.`);
  return callbackPage(200, 'Copie activée', lines);
}

// ---------------------------------------------------------------- arrêt de la copie (S-05)
// Ordre (ADV-8) : jeton lu, lignes csm_gdrive* de l'espace effacées (la copie s'arrête aussitôt, le serveur garde
// tout), puis Google au mieux : dossier « CSM Sync » à la corbeille si trash, accès révoqué sauf si le compte sert
// encore à un autre espace. Rend { done } : la promesse du nettoyage Google, qui ne rejette jamais ; journal sans aucun secret.
export async function gdriveForget(env, space, { trash = false } = {}) {
  const row = await env.DB.prepare('SELECT tok, acct, folder FROM csm_gdrive WHERE space = ?').bind(space).first();
  await env.DB.batch(['csm_gdrive', 'csm_gdrive_files'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space)));
  forgetToken(space);
  if (!row || !row.tok || !gdriveEnabled(env)) return { done: Promise.resolve() };
  const done = (async () => {
    const miss = [];
    try {
      const d = gdrive(env, { space, tok: String(row.tok), folder: row.folder || undefined, cache: new Map() });
      if (trash && row.folder) await d.trashFolder().catch(() => miss.push('corbeille'));
      const shared = await sharedAcct(env, row.acct, space).catch(() => true);
      if (!shared && !(await d.revoke().catch(() => false))) miss.push('révocation');
    } catch { miss.push('nettoyage'); }
    if (miss.length) console.warn(`CSM : copie Google Drive arrêtée, ${miss.join(' et ')} non faite(s) (espace ${space.slice(0, 12)}…)`);
  })();
  return { done };
}

// POST /account/gdrive/disconnect { trash } : jamais refusé (copie non branchée ou Drive non configuré : rien à faire)
export async function gdriveDisconnect(req, env, space, ctx) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const b = await req.json().catch(() => ({}));
  const trash = !!(b && b.trash === true);
  const { done } = await gdriveForget(env, space, { trash });
  if (ctx?.waitUntil) ctx.waitUntil(done); else await done;
  void audit(env, ctx, req, 'compte', trash ? 'copie Google Drive arrêtée (dossier à la corbeille)' : 'copie Google Drive arrêtée', { space });
  return json({ ok: true });
}
