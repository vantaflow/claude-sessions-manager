// Faux Google pour les tests : OAuth 2 (page de consentement, /token, /revoke) et API Drive v3 limitée à ce dont le
// pilote Drive a besoin (about, création de dossier, envoi multipart, lecture, corbeille, suppression, lot).
// N'écoute que 127.0.0.1. Jetons reconnaissables : accès « ya29.mock-<hex> », rafraîchissement « 1//mock-<hex> ».
// Isolement drive.file : un compte ne voit que les fichiers qu'il a créés (sinon 404, comme Google).
// Fidélité : GET /files/{id} ne rend que les champs demandés (fields ; sans fields, ni trashed ni parents) ; création
// et mise à jour exigent content-type application/json (400 sinon).
// Exigences OAuth (revue sécurité S-01) : redirectUris (liste ; adresse hors liste → 400 invalid_request à l'autorisation
// et à l'échange ; absente = toute adresse) et requirePkce (vraie par défaut : autorisation sans code_challenge S256 et
// échange sans code_verifier → 400 invalid_request, code émis sans défi → invalid_grant) ; state exigé à l'autorisation.
// Pilotage par le test : addAccount, consent, issueCode, inject, onCall, setQuota, revokeAll, expireAccessTokens, trash, remove ;
// état : files, calls, count(op), grantsOf(account), clearInjections(), reset(), secrets(), close().
import http from 'node:http';
import crypto from 'node:crypto';

const FOLDER = 'application/vnd.google-apps.folder';
const hex = (n = 16) => crypto.randomBytes(n).toString('hex');
const STATUS = { 400: 'BAD_REQUEST', 401: 'UNAUTHENTICATED', 403: 'PERMISSION_DENIED', 404: 'NOT_FOUND', 429: 'RESOURCE_EXHAUSTED', 500: 'INTERNAL', 503: 'UNAVAILABLE' };
const MESSAGES = {
  authError: 'Invalid Credentials',
  notFound: 'File not found.',
  rateLimitExceeded: 'Rate Limit Exceeded',
  userRateLimitExceeded: 'User Rate Limit Exceeded',
  storageQuotaExceeded: "The user's Drive storage quota has been exceeded.",
  backendError: 'Backend Error',
  badRequest: 'Bad Request',
  insufficientPermissions: 'Insufficient Permission',
};
const DOMAINS = { rateLimitExceeded: 'usageLimits', userRateLimitExceeded: 'usageLimits' };
// erreur au format de l'API Drive v3
export function googleError(status, reason, message = MESSAGES[reason] || reason) {
  return { error: { code: status, message, errors: [{ domain: DOMAINS[reason] || 'global', reason, message }], status: STATUS[status] || 'UNKNOWN' } };
}
const REASON_PHRASE = { 200: 'OK', 204: 'No Content', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable' };

// multipart (related ou mixed) : [{ headers, body: Buffer }]
function parseMultipart(buf, boundary) {
  const delim = Buffer.from('--' + boundary), parts = [];
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    let start = pos + delim.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    if (buf.slice(start, start + 2).toString() === '\r\n') start += 2;
    const next = buf.indexOf(delim, start);
    if (next === -1) break;
    let end = next;
    if (buf.slice(end - 2, end).toString() === '\r\n') end -= 2;
    const part = buf.slice(start, end), sep = part.indexOf('\r\n\r\n');
    const head = sep === -1 ? part.toString() : part.slice(0, sep).toString();
    const headers = {};
    for (const line of head.split('\r\n')) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
    parts.push({ headers, body: sep === -1 ? Buffer.alloc(0) : part.slice(sep + 4) });
    pos = next;
  }
  return parts;
}
const boundaryOf = ct => /boundary="?([^";]+)"?/i.exec(ct || '')?.[1];

export async function startGoogleMock({ clientId, clientSecret, redirectUris = null, requirePkce = true } = {}) {
  const redirectOk = uri => !!uri && (!redirectUris || redirectUris.includes(uri));
  const st = {};
  const reset = () => Object.assign(st, {
    accounts: new Map(), // permissionId -> { id, email, name, quota }
    codes: new Map(), // code -> { account, redirectUri, challenge, scope, offline, noRefresh, used }
    grants: new Map(), // id -> { account, scope, refresh, revoked }
    access: new Map(), // jeton -> { grant, expired }
    refresh: new Map(), // jeton -> grant id
    files: new Map(),
    calls: [],
    injections: [],
    consent: null,
    issued: [],
  });
  reset();

  const addAccount = ({ email, name } = {}) => {
    const id = String(10 ** 19 + Math.floor(Math.random() * 1e15)).slice(0, 20);
    st.accounts.set(id, { id, email: email || `compte-${id}@example.test`, name: name || 'Compte ' + id, quota: null });
    return id;
  };
  const consent = ({ account, scope, denied = false, noRefresh = false } = {}) => { st.consent = { account, scope, denied, noRefresh }; };
  const issueCode = ({ account, redirectUri, challenge, scope = 'https://www.googleapis.com/auth/drive.file', offline = false, noRefresh = false } = {}) => {
    const code = '4/mock-' + hex();
    st.codes.set(code, { account, redirectUri, challenge, scope, offline, noRefresh, used: false });
    st.issued.push(code);
    return code;
  };
  // panne programmée : op (auth, token, revoke, about, create, upload, get, media, delete, update, batch), status, reason,
  // times (1 par défaut, Infinity possible), ids (limite aux fichiers cités ; « delete » s'applique aussi aux parties d'un lot)
  const inject = ({ op, status, reason, times = 1, ids } = {}) => { st.injections.push({ op, status, reason, times, ids }); };
  // crochet à usage unique, synchrone, appelé juste avant de traiter le prochain appel « op » (course simulée)
  const hooks = [];
  const onCall = (op, fn) => { hooks.push({ op, fn }); };
  const takeInjection = (op, id) => {
    const i = st.injections.findIndex(x => x.op === op && x.times > 0 && (!x.ids || (id && x.ids.includes(id))));
    if (i === -1) return null;
    const inj = st.injections[i];
    inj.times--;
    if (inj.times <= 0) st.injections.splice(i, 1);
    return inj;
  };
  const setQuota = (account, bytes) => { st.accounts.get(account).quota = bytes; };
  const revokeGrant = gid => {
    const g = st.grants.get(gid);
    if (g) g.revoked = true;
  };
  const revokeAll = account => { for (const [gid, g] of st.grants) if (!account || g.account === account) revokeGrant(gid); };
  const expireAccessTokens = () => { for (const a of st.access.values()) a.expired = true; };
  const children = id => [...st.files.values()].filter(f => f.parents.includes(id));
  const descendants = id => { const out = []; for (const c of children(id)) out.push(c, ...descendants(c.id)); return out; };
  const isTrashed = f => { const seen = new Set(); for (let x = f; x && !seen.has(x.id); x = st.files.get(x.parents[0])) { if (x.trashed) return true; seen.add(x.id); } return false; };
  const trash = (id, value = true) => { st.files.get(id).trashed = value; };
  const remove = id => { for (const d of descendants(id)) st.files.delete(d.id); st.files.delete(id); };
  const used = account => [...st.files.values()].filter(f => f.owner === account).reduce((s, f) => s + f.data.length, 0);

  const newGrant = (account, scope, withRefresh) => {
    const gid = hex(8);
    const grant = { account, scope, revoked: false, refresh: null };
    st.grants.set(gid, grant);
    if (withRefresh) { grant.refresh = '1//mock-' + hex(); st.refresh.set(grant.refresh, gid); st.issued.push(grant.refresh); }
    return gid;
  };
  const newAccess = gid => { const t = 'ya29.mock-' + hex(); st.access.set(t, { grant: gid, expired: false }); st.issued.push(t); return t; };

  const send = (res, status, body, headers = {}) => {
    if (body === undefined || status === 204) { res.writeHead(status, headers); return res.end(); }
    if (Buffer.isBuffer(body)) { res.writeHead(status, { 'content-type': 'application/octet-stream', 'content-length': body.length, ...headers }); return res.end(body); }
    const s = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json; charset=UTF-8', ...headers });
    return res.end(s);
  };
  const oauthError = (res, status, error, description) => send(res, status, { error, ...(description ? { error_description: description } : {}) });
  const fileMeta = f => ({ kind: 'drive#file', id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, trashed: isTrashed(f), ...(f.mimeType === FOLDER ? {} : { size: String(f.data.length) }) });
  // GET /files/{id} comme Google : champs demandés (fields, premier niveau) ; sans fields, kind, id, name et mimeType
  // seulement (trashed absent) ; « * » = tout
  const pickFields = (meta, fields) => {
    if (fields === '*') return meta;
    const names = fields === null ? ['kind', 'id', 'name', 'mimeType'] : fields.split(',').map(x => x.trim().replace(/\(.*$/, '')).filter(Boolean);
    return Object.fromEntries(names.filter(k => k in meta).map(k => [k, meta[k]]));
  };
  // création et mise à jour : corps JSON exigé (Google répond 400 à un autre type)
  const jsonBody = req => /^application\/json(\s*;|$)/i.test(req.headers['content-type'] || '');

  // jeton d'accès → compte, ou null
  const who = req => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    const a = m && st.access.get(m[1]);
    const g = a && st.grants.get(a.grant);
    if (!a || a.expired || !g || g.revoked) return null;
    return { account: g.account, scope: g.scope };
  };
  const visible = (account, id) => { const f = st.files.get(id); return f && f.owner === account ? f : null; };
  const notFound = (res, id) => send(res, 404, googleError(404, 'notFound', `File not found: ${id}.`));

  function clientOk(params, req) {
    let id = params.get('client_id'), secret = params.get('client_secret');
    const basic = /^Basic (.+)$/.exec(req.headers.authorization || '');
    if (basic) [id, secret] = Buffer.from(basic[1], 'base64').toString().split(':');
    return id === clientId && secret === clientSecret;
  }

  function token(req, res, params) {
    const inj = takeInjection('token');
    if (inj) return oauthError(res, inj.status, inj.reason);
    if (!clientOk(params, req)) return oauthError(res, 401, 'invalid_client', 'The OAuth client was not found.');
    const type = params.get('grant_type');
    if (type === 'authorization_code') {
      if (!redirectOk(params.get('redirect_uri'))) return oauthError(res, 400, 'invalid_request', 'redirect_uri non autorisée');
      if (requirePkce && !params.get('code_verifier')) return oauthError(res, 400, 'invalid_request', 'Missing code verifier.');
      const c = st.codes.get(params.get('code') || '');
      if (!c || c.used) return oauthError(res, 400, 'invalid_grant', 'Malformed auth code.');
      c.used = true;
      if (requirePkce && !c.challenge) return oauthError(res, 400, 'invalid_grant', 'Bad Request');
      if (params.get('redirect_uri') !== c.redirectUri) return oauthError(res, 400, 'invalid_grant', 'Bad Request');
      if (c.challenge) {
        const v = params.get('code_verifier') || '';
        if (crypto.createHash('sha256').update(v).digest('base64url') !== c.challenge) return oauthError(res, 400, 'invalid_grant', 'Bad Request');
      }
      const gid = newGrant(c.account, c.scope, c.offline && !c.noRefresh);
      const g = st.grants.get(gid);
      return send(res, 200, { access_token: newAccess(gid), expires_in: 3599, scope: c.scope, token_type: 'Bearer', ...(g.refresh ? { refresh_token: g.refresh } : {}) });
    }
    if (type === 'refresh_token') {
      const gid = st.refresh.get(params.get('refresh_token') || '');
      const g = gid && st.grants.get(gid);
      if (!g || g.revoked) return oauthError(res, 400, 'invalid_grant', 'Token has been expired or revoked.');
      return send(res, 200, { access_token: newAccess(gid), expires_in: 3599, scope: g.scope, token_type: 'Bearer' });
    }
    return oauthError(res, 400, 'unsupported_grant_type', 'Invalid grant_type: ' + type);
  }

  function revoke(req, res, params) {
    const inj = takeInjection('revoke');
    if (inj) return oauthError(res, inj.status, inj.reason);
    const t = params.get('token') || '';
    const gid = st.refresh.get(t) || st.access.get(t)?.grant;
    if (!gid || st.grants.get(gid)?.revoked) return oauthError(res, 400, 'invalid_token', 'Token expired or revoked');
    revokeGrant(gid);
    return send(res, 200, {});
  }

  function authPage(res, url) {
    const q = url.searchParams, redirect = q.get('redirect_uri');
    if (q.get('client_id') !== clientId || !redirectOk(redirect)) return send(res, 400, { error: 'invalid_request' });
    if (requirePkce && (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge'))) return send(res, 400, { error: 'invalid_request', error_description: 'PKCE S256 exigé' });
    if (!q.get('state')) return send(res, 400, { error: 'invalid_request', error_description: 'state exigé' });
    const c = st.consent;
    if (!c || !c.account) return send(res, 400, { error: 'no_consent', error_description: 'consent() non réglé par le test' });
    const loc = new URL(redirect);
    if (c.denied) loc.searchParams.set('error', 'access_denied');
    else {
      const scope = c.scope || q.get('scope');
      const code = issueCode({ account: c.account, redirectUri: redirect, challenge: q.get('code_challenge_method') === 'S256' ? q.get('code_challenge') : null, scope, offline: q.get('access_type') === 'offline', noRefresh: c.noRefresh });
      loc.searchParams.set('code', code);
      loc.searchParams.set('scope', scope);
    }
    loc.searchParams.set('state', q.get('state'));
    res.writeHead(302, { location: loc.toString() });
    return res.end();
  }

  function createFile(res, account, meta, data) {
    const parents = Array.isArray(meta.parents) && meta.parents.length ? meta.parents : ['root'];
    for (const p of parents) {
      if (p === 'root') continue;
      const pf = visible(account, p);
      if (!pf || isTrashed(pf)) return notFound(res, p);
    }
    const a = st.accounts.get(account);
    if (a.quota !== null && a.quota !== undefined && used(account) + data.length > a.quota) return send(res, 403, googleError(403, 'storageQuotaExceeded'));
    const id = '1' + crypto.randomBytes(16).toString('base64url');
    const f = { id, name: String(meta.name || 'Untitled'), mimeType: meta.mimeType || 'application/octet-stream', parents, owner: account, trashed: false, data };
    st.files.set(id, f);
    return send(res, 200, { kind: 'drive#file', id, name: f.name, mimeType: f.mimeType });
  }

  function deleteOne(account, id) {
    const inj = takeInjection('delete', id);
    if (inj) return { status: inj.status, body: googleError(inj.status, inj.reason) };
    if (!visible(account, id)) return { status: 404, body: googleError(404, 'notFound', `File not found: ${id}.`) };
    remove(id);
    return { status: 204 };
  }

  function batch(req, res, account, body) {
    const b = boundaryOf(req.headers['content-type']);
    if (!b || !/^multipart\/mixed/i.test(req.headers['content-type'])) return send(res, 400, googleError(400, 'badRequest'));
    const parts = parseMultipart(body, b);
    if (parts.length > 100) return send(res, 400, googleError(400, 'badRequest', 'A batch request may not contain more than 100 calls.'));
    const out = 'batch_mock_' + hex(8);
    let text = '';
    for (const p of parts) {
      const cid = (p.headers['content-id'] || '').replace(/^<|>$/g, '');
      const line = p.body.toString().split('\r\n')[0];
      const m = /^(\w+) (?:https?:\/\/[^/]+)?\/drive\/v3\/files\/([^/?\s]+)\S* HTTP\/1\.1$/.exec(line);
      let r;
      if (!m || m[1] !== 'DELETE') r = { status: 400, body: googleError(400, 'badRequest') };
      else {
        st.calls.push({ op: 'batch.delete', method: 'DELETE', path: `/drive/v3/files/${m[2]}`, account });
        r = deleteOne(account, m[2]);
      }
      text += `--${out}\r\nContent-Type: application/http\r\nContent-ID: <response-${cid}>\r\n\r\nHTTP/1.1 ${r.status} ${REASON_PHRASE[r.status] || ''}\r\n`;
      text += r.body ? `Content-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(r.body)}\r\n` : '\r\n\r\n';
    }
    text += `--${out}--\r\n`;
    res.writeHead(200, { 'content-type': `multipart/mixed; boundary=${out}` });
    return res.end(text);
  }

  // aiguillage : opération (pour compteurs et pannes) et traitement
  function route(req, url) {
    const p = url.pathname, m = req.method;
    if (m === 'GET' && p === '/o/oauth2/v2/auth') return 'auth';
    if (m === 'POST' && p === '/token') return 'token';
    if (m === 'POST' && p === '/revoke') return 'revoke';
    if (m === 'GET' && p === '/drive/v3/about') return 'about';
    if (m === 'POST' && p === '/drive/v3/files') return 'create';
    if (m === 'POST' && p === '/upload/drive/v3/files') return 'upload';
    if (m === 'POST' && p === '/batch/drive/v3') return 'batch';
    if (/^\/drive\/v3\/files\/[^/]+$/.test(p)) {
      if (m === 'GET') return url.searchParams.get('alt') === 'media' ? 'media' : 'get';
      if (m === 'DELETE') return 'delete';
      if (m === 'PATCH') return 'update';
    }
    return null;
  }

  function handle(req, res, body) {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/__health') return send(res, 200, { ok: true });
    const op = route(req, url);
    if (!op) return send(res, 404, googleError(404, 'notFound', 'Not Found'));
    const fid = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    const call = { op, method: req.method, path: url.pathname + url.search };
    st.calls.push(call);
    const hk = hooks.findIndex(x => x.op === op);
    if (hk !== -1) hooks.splice(hk, 1)[0].fn(call);
    if (op === 'auth') return authPage(res, url);
    if (op === 'token' || op === 'revoke') {
      const params = new URLSearchParams(body.toString());
      for (const [k, v] of url.searchParams) if (!params.has(k)) params.set(k, v);
      return op === 'token' ? token(req, res, params) : revoke(req, res, params);
    }
    const w = who(req);
    if (!w) return send(res, 401, { error: { ...googleError(401, 'authError').error, errors: [{ domain: 'global', reason: 'authError', message: 'Invalid Credentials', locationType: 'header', location: 'Authorization' }] } });
    call.account = w.account;
    if (!w.scope.split(' ').includes('https://www.googleapis.com/auth/drive.file')) return send(res, 403, googleError(403, 'insufficientPermissions'));
    if (op !== 'delete') {
      const inj = takeInjection(op, fid);
      if (inj) return send(res, inj.status, googleError(inj.status, inj.reason));
    }
    const acc = st.accounts.get(w.account);
    switch (op) {
      case 'about':
        return send(res, 200, { kind: 'drive#about', user: { kind: 'drive#user', displayName: acc.name, me: true, permissionId: acc.id, emailAddress: acc.email } });
      case 'create': {
        if (!jsonBody(req)) return send(res, 400, googleError(400, 'badRequest'));
        let meta;
        try { meta = JSON.parse(body.toString() || '{}'); } catch { return send(res, 400, googleError(400, 'badRequest')); }
        return createFile(res, w.account, meta, Buffer.alloc(0));
      }
      case 'upload': {
        const b = boundaryOf(req.headers['content-type']);
        if (url.searchParams.get('uploadType') !== 'multipart' || !b || !/^multipart\/related/i.test(req.headers['content-type'])) return send(res, 400, googleError(400, 'badRequest'));
        const parts = parseMultipart(body, b);
        if (parts.length !== 2) return send(res, 400, googleError(400, 'badRequest'));
        let meta;
        try { meta = JSON.parse(parts[0].body.toString()); } catch { return send(res, 400, googleError(400, 'badRequest')); }
        return createFile(res, w.account, meta, Buffer.from(parts[1].body));
      }
      case 'get': case 'media': {
        const f = visible(w.account, fid);
        if (!f) return notFound(res, fid);
        return op === 'media' ? send(res, 200, f.data) : send(res, 200, pickFields(fileMeta(f), url.searchParams.get('fields')));
      }
      case 'delete': {
        const r = deleteOne(w.account, fid);
        return send(res, r.status, r.body);
      }
      case 'update': {
        const f = visible(w.account, fid);
        if (!f) return notFound(res, fid);
        if (!jsonBody(req)) return send(res, 400, googleError(400, 'badRequest'));
        let meta;
        try { meta = JSON.parse(body.toString() || '{}'); } catch { return send(res, 400, googleError(400, 'badRequest')); }
        if (typeof meta.trashed === 'boolean') f.trashed = meta.trashed;
        if (typeof meta.name === 'string') f.name = meta.name;
        return send(res, 200, fileMeta(f));
      }
      case 'batch':
        return batch(req, res, w.account, body);
    }
    return send(res, 404, googleError(404, 'notFound'));
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', d => chunks.push(d));
    req.on('end', () => {
      try { handle(req, res, Buffer.concat(chunks)); } catch (e) { send(res, 500, googleError(500, 'backendError', String(e && e.message))); }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port, address } = server.address();

  return {
    port, address, base: `http://127.0.0.1:${port}`,
    get files() { return st.files; },
    get calls() { return st.calls; },
    count: op => st.calls.filter(c => c.op === op).length,
    // autorisations d'un compte, sans jeton : [{ scope, revoked, refresh (jeton de rafraîchissement émis) }]
    grantsOf: account => [...st.grants.values()].filter(x => x.account === account).map(x => ({ scope: x.scope, revoked: x.revoked, refresh: !!x.refresh })),
    addAccount, consent, issueCode, inject, onCall, setQuota, revokeAll, expireAccessTokens, trash, remove,
    clearInjections: () => { st.injections = []; hooks.length = 0; },
    // secrets émis (secret de l'application, codes, jetons) : pour vérifier qu'aucun ne fuit dans les réponses ou journaux
    secrets: () => [clientSecret, ...st.issued].filter(Boolean),
    reset: () => reset(),
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}
