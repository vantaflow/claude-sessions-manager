'use strict';
// Import et mise à jour d'extensions depuis un lien : fichier GitHub (blob, raw), dossier ou dépôt GitHub (ses
// *.csm.json, à la racine ou dans csm/ ou extensions/), gist, fichier d'un dépôt Azure DevOps, ou n'importe quelle
// adresse https d'un fichier .csm.json (ou .csmx-ext, lib/extsign.js).
// Dépôt GitHub privé : on réessaie avec le jeton de la CLI GitHub (`gh auth token`) si elle est connectée ; ce jeton
// n'est envoyé qu'à l'API GitHub. Azure DevOps : PAT du coffre, envoyé seulement à dev.azure.com. Une requête qui
// porte un jeton ne suit aucune redirection.
//
// Garde-fous de toute requête : https, sans identifiants dans l'adresse, aucune adresse locale ou privée (vérifiée sur
// l'adresse IP réellement jointe, pas seulement sur le nom), redirection vers un autre hôte refusée, réponse bornée.
const { execFile } = require('child_process');
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');

const MAX_FILE = 256 * 1024;
const MAX_API = 1024 * 1024; // liste d'un dossier ou gist (JSON de l'API GitHub) ; chaque fichier reste à 256 Ko
const TIMEOUT = 15000, MAX_REDIRECTS = 3;
const GH_API = () => (process.env.CSM_GITHUB_API || 'https://api.github.com').replace(/\/$/, '');
const AZ_API = () => (process.env.CSM_AZDO_BASE || 'https://dev.azure.com').replace(/\/$/, '');
// tests seulement : cette machine (127.0.0.1, ::1) autorisée, en http aussi. Une extension ne peut pas poser cette
// variable (CSM_* refusé, lib/extensions.js), et l'application livrée l'ignore (lib/testenv.js)
const localOk = () => process.env.CSM_EXT_ALLOW_LOCAL === '1';

const PRIVATE = 'adresse locale ou privée refusée';
const TOO_BIG = 'fichier trop gros (256 Ko au plus)';
const err = (message, code) => Object.assign(new Error(message), { code });

// ---------------------------------------------------------------- adresses IP
const V4_BLOCKED = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) V4_BLOCKED.addSubnet(a, n, 'ipv4');
const words6 = ip => {
  const h = new URL(`http://[${String(ip).split('%')[0]}]/`).hostname.slice(1, -1); // forme canonique, tout en hexadécimal
  const [a, b] = h.split('::').map(x => (x ? x.split(':') : []));
  const list = b === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill('0'), ...b];
  return list.map(x => parseInt(x, 16));
};
const v4of = w => [w[6] >> 8, w[6] & 255, w[7] >> 8, w[7] & 255].join('.');
// adresse publique (ou locale quand les tests l'autorisent)
function publicAddress(ip, allowLocal = false) {
  const kind = net.isIP(ip);
  if (kind === 4) return (allowLocal && ip === '127.0.0.1') || !V4_BLOCKED.check(ip, 'ipv4');
  if (kind !== 6) return false;
  const w = words6(ip);
  if (w.slice(0, 5).every(x => !x) && w[5] === 0xffff) return publicAddress(v4of(w), allowLocal); // IPv4 dans IPv6
  if (w[0] === 0x64 && w[1] === 0xff9b && w.slice(2, 6).every(x => !x)) return publicAddress(v4of(w)); // NAT64
  if (allowLocal && w.slice(0, 7).every(x => !x) && w[7] === 1) return true;
  if (w[0] >> 13 !== 1) return false; // hors 2000::/3 : boucle locale, liaison, privées, multidiffusion…
  return !(w[0] === 0x2002 || (w[0] === 0x2001 && (w[1] < 0x200 || w[1] === 0xdb8)) || w[0] >= 0x3ff0); // 6to4, Teredo, documentation
}
// résolution contrôlée : toutes les adresses du nom doivent être publiques, et c'est l'une d'elles qui est jointe
const guardedLookup = (allowLocal, resolve = dns.lookup) => (host, opts, cb) => resolve(host, { ...opts, all: true }, (e, list) => {
  if (e) return cb(e);
  if (!list?.length || list.some(a => !publicAddress(a.address, allowLocal))) return cb(err(PRIVATE, 'CSM_PRIVATE'));
  return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});

// adresse acceptée → URL ; sinon exception
function checkUrl(input, { allowLocal = localOk() } = {}) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch { throw err('lien invalide', 'CSM_URL'); }
  const host = u.hostname.replace(/^\[|\]$/g, ''), here = ['127.0.0.1', 'localhost', '::1'].includes(host);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && allowLocal && here)) throw err('lien https attendu', 'CSM_URL');
  if (u.username || u.password) throw err('lien refusé : il contient un identifiant ou un mot de passe', 'CSM_URL');
  if (u.href.length > 500) throw err('lien trop long (500 caractères au plus)', 'CSM_URL');
  if (net.isIP(host) ? !publicAddress(host, allowLocal) : /(^|\.)localhost\.?$/i.test(host) && !(allowLocal && here)) throw err(PRIVATE, 'CSM_PRIVATE');
  return u;
}

// ---------------------------------------------------------------- requête bornée
function once(u, { headers, max, allowLocal, resolve, deadline }) {
  return new Promise((done, fail) => {
    let over = false;
    const end = (fn, v) => { if (over) return; over = true; clearTimeout(timer); fn(v); };
    const stop = e => { end(fail, e); req.destroy(); };
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      headers: { 'User-Agent': 'claude-sessions', ...headers, 'Accept-Encoding': 'identity' },
      agent: false, lookup: guardedLookup(allowLocal, resolve), // agent: false : jamais une connexion déjà ouverte, sans contrôle
    }, res => {
      res.on('error', () => stop(err('réponse coupée', 'CSM_NET')));
      const out = { status: res.statusCode, headers: res.headers, etag: String(res.headers.etag || '').slice(0, 200), text: '' };
      if (res.statusCode !== 200) { end(done, out); req.destroy(); return; } // le corps d'une erreur ne sert pas
      if (!/^(identity)?$/i.test(String(res.headers['content-encoding'] || '').trim())) return stop(err('réponse compressée refusée', 'CSM_ENC'));
      if (Number(res.headers['content-length']) > max) return stop(err(TOO_BIG, 'CSM_BIG'));
      const parts = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > max) stop(err(TOO_BIG, 'CSM_BIG')); else parts.push(c); });
      res.on('end', () => (res.complete ? end(done, { ...out, text: Buffer.concat(parts).toString('utf8') }) : stop(err('réponse coupée', 'CSM_NET'))));
      res.on('close', () => stop(err('réponse coupée', 'CSM_NET')));
    });
    // délai total : un serveur qui envoie un octet de temps en temps ne tient pas la connexion ouverte
    const timer = setTimeout(() => stop(err('l’adresse ne répond pas', 'CSM_NET')), Math.max(1, deadline - Date.now()));
    req.on('error', e => stop(String(e.code || '').startsWith('CSM_') ? e : err('adresse injoignable', 'CSM_NET')));
    req.end();
  });
}
// follow faux (requête qui porte un jeton) : aucune redirection suivie
async function get(url, { headers = {}, max = MAX_FILE, follow = true, allowLocal = localOk(), resolve, timeout = TIMEOUT } = {}) {
  let u = checkUrl(url, { allowLocal });
  const deadline = Date.now() + timeout;
  for (let n = 0; ; n++) {
    const r = await once(u, { headers, max, allowLocal, resolve, deadline });
    if (![301, 302, 303, 307, 308].includes(r.status) || !follow) return r;
    if (n >= MAX_REDIRECTS) throw err('trop de redirections', 'CSM_REDIRECT');
    let to; try { to = new URL(String(r.headers.location || ''), u); } catch { throw err('redirection invalide', 'CSM_REDIRECT'); }
    if (to.protocol !== u.protocol || to.host !== u.host) throw err('redirection vers un autre hôte refusée', 'CSM_REDIRECT');
    u = checkUrl(to.href, { allowLocal });
  }
}

// ---------------------------------------------------------------- GitHub
let ghToken; // undefined = pas encore demandé ; '' = indisponible
function getGhToken() {
  if (process.env.CSM_NO_GH_TOKEN) return Promise.resolve('');
  if (ghToken !== undefined) return Promise.resolve(ghToken);
  return new Promise(r => execFile('gh', ['auth', 'token'], // NOSONAR gh de l'utilisateur, trouvé dans son PATH
    { timeout: 5000, windowsHide: true, encoding: 'utf8' },
    (e, out) => r(ghToken = e ? '' : String(out || '').trim())));
}

// → { status: 200, text, etag } ou { status: 304 }
async function gh(apiPath, raw, etag) {
  const url = GH_API() + apiPath, base = { max: raw ? MAX_FILE : MAX_API, allowLocal: !!process.env.CSM_GITHUB_API };
  const headers = { Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(etag ? { 'If-None-Match': etag } : {}) };
  let res = await get(url, { ...base, headers });
  if ([401, 403, 404, 429].includes(res.status)) {
    const tok = await getGhToken();
    if (tok) {
      res = await get(url, { ...base, headers: { ...headers, Authorization: `Bearer ${tok}` }, follow: false });
      if (res.status === 401) ghToken = undefined; // jeton renouvelé depuis : relu à la prochaine demande
    }
  }
  if (res.status === 404) throw err('introuvable sur GitHub (dépôt privé : connecte la CLI GitHub avec « gh auth login »)', 'CSM_404');
  if (res.status !== 200 && !(res.status === 304 && etag)) throw err(`GitHub a répondu ${res.status}`, 'CSM_HTTP');
  return res;
}
const parse = text => { try { return JSON.parse(text); } catch { throw err('réponse de GitHub illisible', 'CSM_HTTP'); } };

const enc = p => p.split('/').map(encodeURIComponent).join('/');
const contents = (o, r, p, ref) => `/repos/${encodeURIComponent(o)}/${encodeURIComponent(r)}/contents/${enc(p)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`;
const isExt = n => typeof n === 'string' && n.endsWith('.csm.json');

// validators : ETag des réponses précédentes, par chemin ; hit : dossier où les fichiers avaient été trouvés
async function ghFile(o, r, p, ref, { validators = {} } = {}) {
  const res = await gh(contents(o, r, p, ref), true, validators.file);
  if (res.status === 304) return { unchanged: true };
  return { files: [{ name: p.split('/').pop(), content: res.text }], validators: { file: res.etag } };
}
async function ghDir(o, r, p, ref, { validators = {}, file = '' } = {}) {
  const dirs = p ? [p] : ['', 'csm', 'extensions'], seen = {};
  for (const d of dirs) {
    const key = 'd:' + d;
    let res;
    try { res = await gh(contents(o, r, d, ref), false, validators[key]); } catch (e) { if (d && !p && e.code === 'CSM_404') continue; throw e; }
    if (res.status === 304) { if (validators.hit === key) return { unchanged: true }; seen[key] = validators[key]; continue; }
    if (res.etag) seen[key] = res.etag;
    const list = parse(res.text);
    const found = (Array.isArray(list) ? list : []).filter(f => f?.type === 'file' && isExt(f.name) && typeof f.path === 'string' && !f.path.split('/').some(x => x === '..' || x === '.'));
    if (!found.length) continue;
    const known = file && found.filter(f => f.name === file); // mise à jour d'une extension : son seul fichier
    const files = [];
    for (const f of (known?.length ? known : found).slice(0, 20)) files.push({ name: f.name, content: (await gh(contents(o, r, f.path, ref), true)).text });
    return { files, validators: { ...seen, hit: key } };
  }
  return { files: [] };
}
async function ghGist(id, { validators = {} } = {}) {
  const res = await gh(`/gists/${encodeURIComponent(id)}`, false, validators.file);
  if (res.status === 304) return { unchanged: true };
  const files = Object.values(parse(res.text).files || {}).filter(f => /\.(json|csmx-ext)$/.test(f?.filename || '') && !f.truncated)
    .map(f => ({ name: f.filename, content: String(f.content || '') }));
  if (files.some(f => Buffer.byteLength(f.content) > MAX_FILE)) throw err(TOO_BIG, 'CSM_BIG');
  return { files, validators: { file: res.etag } };
}

// ---------------------------------------------------------------- Azure DevOps
const AZ_LINK = 'lien Azure DevOps non reconnu : ouvre le fichier dans le dépôt et copie son adresse (…/_git/…?path=/…)';
// https://dev.azure.com/org/projet/_git/depot?path=/x.csm.json&version=GBmain (ou l'ancien org.visualstudio.com)
function azureFile(u, parts) {
  const old = /^([a-z0-9-]+)\.visualstudio\.com$/i.exec(u.hostname);
  const [org, ...rest] = old ? [old[1], ...(parts[0] === 'DefaultCollection' ? parts.slice(1) : parts)] : parts;
  const i = rest.indexOf('_git'), repo = rest[i + 1], project = i > 0 ? rest[i - 1] : repo;
  const file = u.searchParams.get('path') || '', v = /^(GB|GT|GC)(\S+)$/.exec(u.searchParams.get('version') || '');
  if (i < 0 || i > 1 || rest.length !== i + 2 || !repo || !/^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/.test(org || '') || !file) throw err(AZ_LINK, 'CSM_URL');
  const q = new URLSearchParams({ path: file, 'api-version': '7.0', $format: 'octetStream',
    ...(v ? { 'versionDescriptor.version': v[2], 'versionDescriptor.versionType': { GB: 'branch', GT: 'tag', GC: 'commit' }[v[1]] } : {}) });
  return { org, name: file.split('/').pop(), path: `/${encodeURIComponent(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repo)}/items?${q}` };
}
async function azGet(f, { validators = {}, azurePat } = {}) {
  const pat = await azurePat?.(f.org);
  if (!pat) throw err(`aucun PAT du coffre accepté par l’organisation Azure DevOps ${f.org}`, 'CSM_AUTH');
  const res = await get(AZ_API() + f.path, { follow: false, allowLocal: !!process.env.CSM_AZDO_BASE,
    headers: { Authorization: 'Basic ' + Buffer.from(':' + pat).toString('base64'), Accept: 'application/octet-stream', ...(validators.file ? { 'If-None-Match': validators.file } : {}) } });
  if (res.status === 304 && validators.file) return { unchanged: true };
  if ([203, 302, 401, 403].includes(res.status)) throw err('accès refusé par Azure DevOps (PAT expiré ou sans droit de lecture du code)', 'CSM_AUTH');
  if (res.status === 404) throw err('fichier introuvable sur Azure DevOps', 'CSM_404');
  if (res.status !== 200) throw err(`Azure DevOps a répondu ${res.status}`, 'CSM_HTTP');
  return { files: [{ name: f.name, content: res.text }], validators: { file: res.etag } };
}

// ---------------------------------------------------------------- lien → fichiers
// opts : validators (ETag gardés de la dernière fois), file (nom du fichier déjà suivi dans un dossier),
// azurePat (org → PAT). → { unchanged: true } ou { files: [{ name, content }], validators }
async function fetchLink(input, opts = {}) {
  const u = checkUrl(input);
  let parts;
  try { parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { throw err('lien invalide', 'CSM_URL'); }
  const known = ['github.com', 'raw.githubusercontent.com', 'gist.github.com', 'dev.azure.com'].includes(u.hostname) || u.hostname.endsWith('.visualstudio.com');
  // segments décodés réassemblés dans une autre adresse : « .. » en sortirait
  if (known && parts[1]) parts[1] = parts[1].replace(/\.git$/, ''); // avant le contrôle : « ...git » deviendrait « .. »
  if (known && parts.some(p => p.split(/[\\/]/).some(x => x === '..' || x === '.'))) throw err('lien invalide', 'CSM_URL');
  if (u.hostname === 'github.com') {
    const [o, r, kind, ref, ...p] = parts;
    if ((kind === 'blob' || kind === 'raw') && ref && p.length) return ghFile(o, r, p.join('/'), ref, opts);
    if (kind === 'tree' && ref) return ghDir(o, r, p.join('/'), ref, opts);
    if (r && !kind) return ghDir(o, r, '', '', opts);
    throw err('lien GitHub non reconnu : fichier, dossier ou dépôt attendu', 'CSM_URL');
  }
  if (u.hostname === 'raw.githubusercontent.com' && parts.length >= 4) {
    const [o, r, ref, ...p] = parts;
    return ghFile(o, r, p.join('/'), ref, opts);
  }
  if (u.hostname === 'gist.github.com' && parts.length) return ghGist(parts.at(-1), opts);
  if (u.hostname === 'dev.azure.com' || u.hostname.endsWith('.visualstudio.com')) return azGet(azureFile(u, parts), opts);
  const etag = opts.validators?.file;
  const res = await get(u.href, { headers: etag ? { 'If-None-Match': etag } : {} });
  if (res.status === 304 && etag) return { unchanged: true };
  if (res.status !== 200) throw err(`l'adresse a répondu ${res.status}`, 'CSM_HTTP');
  return { files: [{ name: parts.pop() || u.hostname, content: res.text }], validators: { file: res.etag } };
}
const fetchExtensions = async (input, opts) => (await fetchLink(input, opts)).files;

module.exports = { fetchExtensions, fetchLink, checkUrl, publicAddress, get, MAX_FILE, _resetToken: () => { ghToken = undefined; } };
