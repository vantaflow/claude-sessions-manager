// Pilote Google Drive (D-6, D-7, D-8, D-13) : jeton de rafraîchissement chiffré, jeton d'accès en mémoire par
// espace, opérations sur les fichiers du dossier « CSM Sync » de l'espace, classement des erreurs Google.
// Aucun accès base ni route ici. Jamais de jeton dans une adresse, un message d'erreur ou un journal.
import { googleUrls, gdriveEnabled, keyOk } from './gdrive-config.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const VERSION = 'v1.';
// taille maximale d'un morceau (même plafond que le Worker) : une lecture au-delà est refusée (tooLarge)
export const CHUNK_MAX = 1024 * 1024 + 64;
// réponse d'un lot de suppressions lue sur 1 Mio au plus
const BATCH_REPLY_MAX = 1024 * 1024;
// identifiants Drive (fichier, dossier) : jamais « . », « .. » ni séparateur dans une adresse
const ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const idOk = id => typeof id === 'string' && ID_RE.test(id);
function checkId(id, what) { if (!idOk(id)) throw new TypeError(`Google Drive : identifiant de ${what} invalide`); }
function checkSpace(space) { if (typeof space !== 'string' || !space) throw new TypeError('Google Drive : espace invalide'); }
function needEnabled(env) { if (!gdriveEnabled(env)) throw new Error('Google Drive non configuré (GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_KEY)'); }

// erreur classée : kind 'broken' | 'rate' | 'full' | 'notFound' | 'error' ; message figé, sans corps de réponse
export class GdriveError extends Error {
  constructor(kind, status, reason, op) {
    super(`Google Drive (${op}) : ${status}${reason ? ' ' + reason : ''}`);
    this.name = 'GdriveError';
    this.kind = kind;
    this.status = status;
    this.reason = reason;
    this.op = op;
  }
}

export const b64url = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = s => {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('base64url');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
};

// clé AES-GCM 256 dérivée de GDRIVE_KEY par HKDF-SHA-256 (sel vide, info csm-gdrive-v1)
async function tokenKey(env) {
  const secret = env && env.GDRIVE_KEY;
  if (typeof secret !== 'string' || !secret) throw new Error('Configuration : GDRIVE_KEY manquante');
  if (!keyOk(secret)) throw new Error('Configuration : GDRIVE_KEY trop courte (32 octets au moins : openssl rand -base64 32)');
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('csm-gdrive-v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// 'v1.' + base64url(IV ‖ chiffré) ; l'espace est la donnée associée (un jeton ne s'ouvre que pour son espace)
export async function sealToken(env, space, refreshToken) {
  checkSpace(space);
  const key = await tokenKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(String(space)) }, key, enc.encode(refreshToken)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return VERSION + b64url(out);
}

// rend le jeton de rafraîchissement ; tout échec → GdriveError 'broken' (la cause n'est jamais dite)
export async function openToken(env, space, sealed) {
  checkSpace(space);
  const key = await tokenKey(env);
  try {
    if (typeof sealed !== 'string' || !sealed.startsWith(VERSION)) throw new Error('format');
    const raw = unb64url(sealed.slice(VERSION.length));
    if (raw.length < 12 + 16 + 1) throw new Error('format');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: enc.encode(String(space)) }, key, raw.subarray(12));
    return dec.decode(pt);
  } catch {
    throw new GdriveError('broken', 0, 'sealedToken', 'openToken');
  }
}

// '<space>/<uid>/<ver>/<n>' → '<uid>-<ver>-<n>' (l'empreinte de l'espace n'apparaît jamais dans Drive)
const KEY_RE = /^[^/\s]+\/([\w-]{1,64})\/([0-9a-f]{1,64})\/(\d{1,9})$/;
export function fileName(key) {
  const m = typeof key === 'string' ? KEY_RE.exec(key) : null;
  if (!m) throw new Error('Google Drive : clé de morceau mal formée');
  return `${m[1]}-${m[2]}-${m[3]}`;
}

const MAX_BODY = 4096;
const REASON_RE = /^[A-Za-z_]{1,40}$/;
// seule la raison Google est gardée (OAuth : error ; Drive : error.errors[0].reason), jamais le reste du corps
function reasonOf(body) {
  let b = body;
  if (typeof b === 'string') {
    try { b = JSON.parse(b.slice(0, MAX_BODY)); } catch { return ''; }
  }
  const e = b && typeof b === 'object' ? b.error : null;
  const r = typeof e === 'string' ? e : e && typeof e === 'object' && Array.isArray(e.errors) ? e.errors[0]?.reason : null;
  return typeof r === 'string' && REASON_RE.test(r) ? r : '';
}

// classement d'une réponse Google en erreur (pure) : broken (Drive à rebrancher), rate, full, notFound, error
export function classify(op, status, body) {
  const reason = reasonOf(body);
  let kind = 'error';
  if (reason === 'invalid_client') kind = 'error';
  else if (reason === 'invalid_grant' || status === 401) kind = 'broken';
  else if (status === 403 && (reason === 'insufficientPermissions' || reason === 'authError')) kind = 'broken';
  else if (status === 404 && (op === 'upload' || op === 'folder' || op === 'folderState')) kind = 'broken';
  else if (status === 404 && (op === 'get' || op === 'delete')) kind = 'notFound';
  else if (status === 429 || (status === 403 && (/RateLimitExceeded$/i.test(reason) || reason === 'dailyLimitExceeded'))) kind = 'rate';
  else if (status === 403 && reason === 'storageQuotaExceeded') kind = 'full';
  return new GdriveError(kind, status, reason, op);
}

const FOLDER_NAME = 'CSM Sync', FOLDER_MIME = 'application/vnd.google-apps.folder';
const MARGIN = 60_000, BATCH = 100, CACHE_MAX = 1000;
// jeton d'accès en mémoire de l'isolat, par espace, lié au jeton chiffré qui l'a obtenu : space -> { tok, token, exp }
const accessCache = new Map();
export function forgetToken(space, cache = accessCache) { cache.delete(space); }
// entrée posée en dernier ; au-delà de CACHE_MAX espaces, les plus anciens sont retirés
function remember(cache, space, entry) {
  cache.delete(space);
  cache.set(space, entry);
  for (const k of cache.keys()) { if (cache.size <= CACHE_MAX) break; cache.delete(k); }
}

// corps de réponse lu sur MAX_BODY octets au plus (seule la raison en sera gardée)
async function readCapped(r) {
  if (!r.body) return '';
  const reader = r.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (size < MAX_BODY) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  } finally { reader.cancel().catch(() => {}); }
  return dec.decode(concat(chunks).subarray(0, MAX_BODY));
}
// corps entier lu sur max octets au plus : Uint8Array, ou null au-delà (flux abandonné)
async function readLimited(r, max) {
  const len = Number(r.headers.get('content-length'));
  if (Number.isFinite(len) && len > max) { r.body?.cancel().catch(() => {}); return null; }
  if (!r.body) return new Uint8Array(0);
  const reader = r.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return concat(chunks);
}
const fail = async (op, r) => classify(op, r.status, await readCapped(r));
const toBytes = b => typeof b === 'string' ? enc.encode(b) : b instanceof ArrayBuffer ? new Uint8Array(b) : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : null;
const concat = parts => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
// hexadécimal local (pas d'import de security.js : il importe store.js, qui importe ce module)
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
// empreinte d'un compte Google (colonne acct : comparaisons de comptes entre espaces, jamais l'identifiant lui-même)
async function acctHex(env, id) {
  const key = await crypto.subtle.importKey('raw', enc.encode(env.GDRIVE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode('csm-gdrive-acct|' + id)));
}

// réponse d'un lot (multipart/mixed) : Content-ID -> statut et corps de la partie
function batchParts(contentType, text) {
  const b = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType || '');
  const out = new Map();
  if (!b) return out;
  for (const part of text.split('--' + (b[1] || b[2])).slice(1)) {
    const id = /Content-ID:\s*<response-([^>]+)>/i.exec(part)?.[1];
    const http = /HTTP\/1\.1 (\d{3})[^\r\n]*\r?\n/.exec(part);
    if (!id || !http) continue;
    const rest = part.slice(http.index + http[0].length);
    const sep = rest.indexOf('\r\n\r\n');
    out.set(id, { status: Number(http[1]), body: sep === -1 ? '' : rest.slice(sep + 4, sep + 4 + MAX_BODY) });
  }
  return out;
}

// jeton d'accès d'une réponse OAuth réussie : { token, exp } ; réponse sans jeton → GdriveError badToken
async function accessOf(r, op, now) {
  const t = await r.json().catch(() => null);
  if (!t || typeof t.access_token !== 'string' || !t.access_token) throw new GdriveError('error', r.status, 'badToken', op);
  return { t, access: { token: t.access_token, exp: now() + (Number(t.expires_in) || 0) * 1000 } };
}
// id rendu par Drive (création de fichier ou de dossier), validé comme tout id (il part en base puis dans des adresses) ;
// réponse sans id valide → GdriveError badResponse
async function idOf(r, op) {
  const j = await r.json().catch(() => null);
  if (!j || !idOk(j.id)) throw new GdriveError('error', r.status, 'badResponse', op);
  return j.id;
}

// Échange du code d'autorisation (retour OAuth, PKCE) : { refresh ('' si Google n'en rend pas), access: { token, exp },
// scope (portée rendue par Google, telle quelle) }. Échec → GdriveError (message figé, sans corps ni jeton).
export async function exchangeCode(env, { code, redirectUri, verifier, fetch: doFetch = globalThis.fetch, now = Date.now } = {}) {
  needEnabled(env);
  let r;
  try {
    r = await doFetch(googleUrls(env).token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: String(code || ''), code_verifier: String(verifier || ''), redirect_uri: String(redirectUri || ''), client_id: env.GDRIVE_CLIENT_ID, client_secret: env.GDRIVE_CLIENT_SECRET }),
    });
  } catch { throw new GdriveError('error', 0, 'network', 'exchange'); }
  if (!r.ok) throw await fail('exchange', r);
  const { t, access } = await accessOf(r, 'exchange', now);
  return {
    refresh: typeof t.refresh_token === 'string' ? t.refresh_token : '',
    access,
    scope: typeof t.scope === 'string' ? t.scope : '',
  };
}

// Révocation d'un jeton (accès ou rafraîchissement) : tout l'accès de l'application au compte Google. true si révoqué
// ou déjà révoqué (400 invalid_token), false sinon (au mieux : jamais d'exception hors configuration).
export async function revokeToken(env, token, { fetch: doFetch = globalThis.fetch } = {}) {
  needEnabled(env);
  if (typeof token !== 'string' || !token) return false;
  let r;
  try {
    r = await doFetch(googleUrls(env).revoke, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
  } catch { return false; }
  if (r.ok) { r.body?.cancel().catch(() => {}); return true; }
  return r.status === 400 && reasonOf(await readCapped(r)) === 'invalid_token';
}

// pilote d'un espace branché : tok = jeton de rafraîchissement chiffré (sealToken), folder = id du dossier « CSM Sync »
// maxBytes : plafond d'une lecture (CHUNK_MAX par défaut). Échoue tôt si Drive n'est pas configuré (gdriveEnabled).
export function gdrive(env, { space, tok, folder, access, fetch: doFetch = globalThis.fetch, now = Date.now, cache = accessCache, maxBytes = CHUNK_MAX } = {}) {
  checkSpace(space);
  needEnabled(env);
  const urls = googleUrls(env);
  if (access && access.token && !cache.has(space)) remember(cache, space, { tok, token: access.token, exp: access.exp });

  const send = async (op, url, init) => {
    try { return await doFetch(url, init); } catch { throw new GdriveError('error', 0, 'network', op); }
  };

  async function refresh() {
    const refreshToken = await openToken(env, space, tok);
    const r = await send('token', urls.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: env.GDRIVE_CLIENT_ID, client_secret: env.GDRIVE_CLIENT_SECRET }),
    });
    if (!r.ok) throw await fail('token', r);
    const { access } = await accessOf(r, 'token', now);
    remember(cache, space, { tok, ...access });
    return access.token;
  }
  async function accessToken() {
    const e = cache.get(space);
    if (e && e.tok === tok && e.exp - MARGIN > now()) return e.token;
    return refresh();
  }
  // appel authentifié : un seul nouvel essai sur 401 (cache vidé, rafraîchissement) ; rend la réponse (ok ou non)
  async function call(op, url, init = {}) {
    const go = async token => send(op, url, { ...init, headers: { ...init.headers, authorization: 'Bearer ' + token } });
    let r = await go(await accessToken());
    if (r.status === 401) {
      r.body?.cancel().catch(() => {});
      cache.delete(space);
      r = await go(await refresh());
    }
    return r;
  }
  const fileUrl = (fid, q = '') => { checkId(fid, 'fichier'); return `${urls.api}/files/${encodeURIComponent(fid)}${q}`; };
  const needFolder = () => checkId(folder, 'dossier');

  async function put(key, body) {
    needFolder();
    const name = fileName(key), data = toBytes(body);
    if (!data) throw new TypeError('Google Drive : corps de morceau invalide');
    const b = 'csm' + randomHex(12);
    const payload = concat([
      enc.encode(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder] })}\r\n--${b}\r\nContent-Type: application/octet-stream\r\n\r\n`),
      data, enc.encode(`\r\n--${b}--\r\n`),
    ]);
    const r = await call('upload', `${urls.upload}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${b}` }, body: payload });
    if (!r.ok) throw await fail('upload', r);
    return idOf(r, 'upload');
  }

  // effacement d'un seul fichier : true si effacé (ou déjà absent)
  async function delOne(fid) {
    const r = await call('delete', fileUrl(fid), { method: 'DELETE' });
    if (r.ok || r.status === 404) { r.body?.cancel().catch(() => {}); return true; }
    throw await fail('delete', r);
  }

  return {
    async createFolder() {
      const r = await call('folder', `${urls.api}/files?fields=id`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME }) });
      if (!r.ok) throw await fail('folder', r);
      return idOf(r, 'folder');
    },
    // 'ok' si le dossier existe hors corbeille ; sinon GdriveError broken
    async folderState() {
      needFolder();
      const r = await call('folderState', fileUrl(folder, '?fields=id,trashed'));
      if (!r.ok) throw await fail('folderState', r);
      const j = await r.json().catch(() => null);
      if (!j || j.trashed !== false) throw new GdriveError('broken', r.status, j && j.trashed ? 'trashed' : 'badResponse', 'folderState');
      return 'ok';
    },
    put,
    // contenu (ArrayBuffer) ou null si le fichier n'existe plus
    async get(fid) {
      const r = await call('get', fileUrl(fid, '?alt=media'));
      if (r.ok) {
        const data = await readLimited(r, maxBytes);
        if (!data) throw new GdriveError('error', r.status, 'tooLarge', 'get');
        return data.buffer; // concat : tampon neuf, exactement le contenu
      }
      const e = await fail('get', r);
      if (e.kind === 'notFound') return null;
      throw e;
    },
    // nouvelle création puis effacement de l'ancien au mieux (son échec n'est pas une erreur)
    async replace(key, body, oldFid) {
      if (oldFid) checkId(oldFid, 'fichier');
      const fid = await put(key, body);
      if (!oldFid || oldFid === fid) return { fid, oldDeleted: true };
      const oldDeleted = await delOne(oldFid).catch(() => false);
      return { fid, oldDeleted };
    },
    // suppression par lots de 100 : { deleted: ids effacés (ou déjà absents), error: première erreur classée ou null }
    async del(fids) {
      const deleted = [];
      let error = null;
      const ids = [...new Set((fids || []).filter(idOk))]; // ids invalides ignorés
      for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        const b = 'csm' + randomHex(12);
        const body = chunk.map((id, n) => `--${b}\r\nContent-Type: application/http\r\nContent-ID: <i${n}>\r\n\r\nDELETE /drive/v3/files/${encodeURIComponent(id)} HTTP/1.1\r\n\r\n`).join('') + `--${b}--\r\n`;
        const r = await call('batch', urls.batch, { method: 'POST', headers: { 'content-type': `multipart/mixed; boundary=${b}` }, body });
        if (!r.ok) { error = error || await fail('batch', r); break; }
        const reply = await readLimited(r, BATCH_REPLY_MAX);
        if (!reply) { error = error || new GdriveError('error', r.status, 'tooLarge', 'batch'); break; }
        const parts = batchParts(r.headers.get('content-type'), dec.decode(reply));
        chunk.forEach((id, n) => {
          const p = parts.get('i' + n);
          if (p && (p.status === 204 || p.status === 200 || p.status === 404)) deleted.push(id);
          else if (!error) error = p ? classify('delete', p.status, p.body) : new GdriveError('error', r.status, 'missingPart', 'batch');
        });
      }
      return { deleted, error };
    },
    // dossier « CSM Sync » à la corbeille (son contenu avec lui) : true, ou déjà absent (404) ; sinon GdriveError
    async trashFolder() {
      needFolder();
      const r = await call('trash', fileUrl(folder, '?fields=id'), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
      if (r.ok || r.status === 404) { r.body?.cancel().catch(() => {}); return true; }
      throw await fail('trash', r);
    },
    // révocation de l'accès (jeton de rafraîchissement de l'espace) : true si révoqué ou déjà révoqué
    async revoke() {
      return revokeToken(env, await openToken(env, space, tok), { fetch: doFetch });
    },
    // compte Google : empreinte (HMAC-SHA256 du permissionId par GDRIVE_KEY, non réidentifiable sans la clé : SEC-6 de
    // S-04) et adresse (affichage seulement, jamais stockée)
    async about() {
      const r = await call('about', `${urls.api}/about?fields=user(permissionId,emailAddress)`);
      if (!r.ok) throw await fail('about', r);
      const j = await r.json().catch(() => null);
      const id = j && j.user && j.user.permissionId;
      if (typeof id !== 'string' || !id) throw new GdriveError('error', r.status, 'badResponse', 'about');
      return { acct: await acctHex(env, id), email: typeof j.user.emailAddress === 'string' ? j.user.emailAddress : '' };
    },
  };
}
