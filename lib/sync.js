'use strict';
// Synchronisation des sessions entre machines (#27) : nom, dossier, modèle et mode, groupe, épinglage, couleur,
// Remote Control, et leurs conversations (chiffrées de bout en bout, réglage syncTranscripts) ; aussi la liste
// des groupes (vides compris, dans l'ordre) et les modèles de session, chiffrés eux aussi.
//
// Désactivée tant qu'aucun code de synchro n'est saisi dans Réglages › Synchronisation. Le code est tiré sur
// cette machine et ne quitte jamais les machines : le serveur (Worker Cloudflare, voir sync-worker/) ne reçoit
// qu'une clé d'accès dérivée du code et n'en garde que l'empreinte. Tout le contenu (sessions, groupes, modèles,
// conversations) est chiffré avec une autre clé dérivée du code : le serveur ne peut ni le lire ni le modifier.
// Seules les machines qui partagent le même code se voient, chaque code est un espace isolé.
//
// Fusion par session, la modification la plus récente gagne. Une session venue d'une autre machine est
// ajoutée arrêtée : « Reprendre » continue sa conversation dans le dossier correspondant ici.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { trimEndChars } = require('./strutil');
const { shareHome, OLD } = require('./sharehome');
const { planShells, idle: shellIdle } = require('./twins');
const memsync = require('./memsync');
const claudesync = require('./claudesync');
const pluginsync = require('./pluginsync');
const storeLib = require('./memai/store');
const central = require('./memai/central');
const redact = require('./memai/redact');
const memFormat = require('./memai/format');
const usagelib = require('./usage');
const WebSocket = require('ws');
const { AsyncLocalStorage } = require('async_hooks');
const deviceKey = require('./devicekey');
const hardwareId = require('./machineid');
// Identifiant de ce processus auprès du serveur : il ne nous prévient pas de nos propres écritures (/live)
const CLIENT = crypto.randomBytes(8).toString('hex');
const VERSION = (() => { try { return require('../package.json').version; } catch { return ''; } })(); // en-tête x-csm-version (backoffice, page Mon compte)

const SYNCED = ['name', 'args', 'group', 'pinned', 'color', 'remote', 'named', 'type', 'paused', 'noSleep', 'liveOn', 'sharedOn', 'awayOn'];
// Intervalle entre deux synchronisations (réglage syncMinutes : 5, 10, 30 ou 60 min) ; les
// changements faits sur cette machine partent tout de suite (schedulePush), sans attendre.
const interval = minutes => Number(process.env.CSM_SYNC_INTERVAL) || (Number(minutes) || 5) * 60e3;
const CHUNK = 1024 * 1024, MAX_CHUNKS = 40;
const NET_TRIES = 4, NET_WAIT_MS = Number(process.env.CSM_SYNC_NET_WAIT_MS) || 3000; // coupures réseau : essais, attente (×1, ×2, ×3) // conversation chiffrée : morceaux de 1 Mo, 40 Mo au plus
const SYNC_MAX_MS = Number(process.env.CSM_SYNC_MAX_MS) || 10 * 60e3; // durée maximale d'un tour de synchro
const GUARD_TICK_MS = Math.min(15e3, Math.max(50, Math.floor(SYNC_MAX_MS / 4))); // pointage du garde-fou (veille exclue)
const MAX_RAW = Number(process.env.CSM_SYNC_MAX_RAW) || 200 * 1024 * 1024; // au-delà, même compressée (~40 %), elle dépasse 40 Mo : pas relue

// ---------------------------------------------------------------- code de synchro
// Code court « XXXX-XXXX-XXXX-XXXX-XXXX » (base32 de Crockford, 100 bits), tiré localement.
// L'ancien format « csm1.… » (adresse + clé encodées) reste accepté.
const DEFAULT_SERVER = process.env.CSM_DEFAULT_SYNC_SERVER || 'https://sync.kalyxo.cc'; // tests : jamais le serveur public
// Anciennes adresses du serveur public (Cloudflare jusqu'en 3.126.1, puis sync.ipitivi.com jusqu'en 3.127.1) :
// un réglage enregistré ou un code « csm1. » qui en contient une mène au serveur par défaut, rien à changer sur les machines.
// Empreintes SHA-256 (adresse sans « / » final) : Cloudflare, puis sync.ipitivi.com.
const OLD_SERVER_HASHES = new Set([
  'de09003892dce25171c849c29911d269bd7d9a24e0ebf2e056b228a5bdd58d0e',
  crypto.createHash('sha256').update('https://sync.ipitivi.com').digest('hex'),
]);
const moved = u => (OLD_SERVER_HASHES.has(sha256(trimEndChars(String(u || ''), '/'))) ? DEFAULT_SERVER : u);
// HTTPS obligatoire, sauf serveur local (tests, serveur auto-hébergé sur la machine).
const okUrl = u => /^https:\/\/[^\s/]\S*$/.test(u) || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/\S*)?$/.test(u);
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => [...crypto.randomBytes(20)].map(b => ALPHABET[b & 31]).join('');
const CROCKFORD = /^[0-9A-HJKMNP-TV-Z]{20}$/;
function shortKey(code) {
  const k = String(code || '').toUpperCase().replace(/[\s-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CROCKFORD.test(k) ? k : null;
}
const formatCode = k => k.match(/.{4}/g).join('-');
const CODE_PREFIX = 'csm1.';
function encodeCode(url, key) {
  return CODE_PREFIX + Buffer.from(JSON.stringify({ u: url, k: key })).toString('base64url');
}
function decodeCode(code, srv = DEFAULT_SERVER) {
  const server = moved(srv);
  const c = String(code || '').trim();
  const short = shortKey(c);
  if (short) return okUrl(server) ? { url: trimEndChars(server, '/'), key: short, code: formatCode(short) } : null;
  if (!c.startsWith(CODE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(c.slice(CODE_PREFIX.length), 'base64url').toString('utf8'));
    const u = moved(parsed.u), k = parsed.k;
    if (!okUrl(u) || typeof k !== 'string' || k.length < 16) return null;
    return { url: trimEndChars(u, '/'), key: k, code: c };
  } catch { return null; }
}

// ---------------------------------------------------------------- dossiers portables
// « {home}/Projets/app » est le même dossier sur Mac (/Users/x/Projets/app) et Windows (C:\Users\x\Projets\app).
// Réglage syncRoots : une racine par ligne « alias=chemin » (ex. code=D:\dev sur le PC, code=~/dev sur le Mac).
function parseRoots(text, home, isWin) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([\w-]{1,30})\s*=([^]*)$/), val = m && m[2].trim();
    if (!m || !val || /[\n\r\u2028\u2029]/.test(val) || m[1] === 'home') continue;
    out.push({ alias: m[1], dir: val.replace(/^~(?=$|[\\/])/, home) });
  }
  out.push({ alias: 'home', dir: home });
  return out.map(r => ({ ...r, dir: trimEndChars(r.dir, '\\/') || r.dir, isWin }));
}
const norm = (p, isWin) => {
  const s = p.replace(/[\\/]+/g, '/').replace(/\/$/, '');
  return isWin ? s.toLowerCase() : s;
};
function toPortable(cwd, roots) {
  if (!cwd) return '';
  let best = null;
  for (const r of roots) {
    const base = norm(r.dir, r.isWin), full = norm(cwd, r.isWin);
    if ((full === base || full.startsWith(base + '/')) && (!best || base.length > best.base.length)) best = { r, base };
  }
  if (!best) return cwd.replace(/\\/g, '/');
  const rest = cwd.replace(/[\\/]+/g, '/').replace(/\/$/, '').slice(best.base.length).replace(/^\//, '');
  return `{${best.r.alias}}` + (rest ? '/' + rest : '');
}
// null = dossier inconnu sur cette machine (alias non déclaré, chemin absolu d'un autre système).
function fromPortable(p, roots, isWin) {
  const m = String(p || '').match(/^\{([\w-]+)\}(?:\/(.*))?$/);
  const join = isWin ? path.win32.join : path.posix.join;
  if (m) {
    const r = roots.find(x => x.alias === m[1]);
    if (!r) return null;
    return m[2] ? join(r.dir, ...m[2].split('/')) : r.dir;
  }
  const absHere = isWin ? /^[a-z]:\//i.test(p) || p.startsWith('//') : p.startsWith('/');
  return absHere ? (isWin ? p.replace(/\//g, '\\') : p) : null;
}

// ---------------------------------------------------------------- clés et chiffrement
// Deux clés indépendantes dérivées du code : la clé d'accès (envoyée au serveur, qui n'en garde que l'empreinte)
// et les clés de chiffrement (jamais envoyées). Connaître la première ne permet pas de retrouver les autres.
// clés dérivées gardées par code (recalculées sinon à chaque requête, chaque morceau, chaque empreinte)
const derived = new Map();
const derive = (code, info, salt, len) => {
  const k = `${info}|${code}`;
  if (!derived.has(k)) { if (derived.size > 16) derived.clear(); derived.set(k, Buffer.from(crypto.hkdfSync('sha256', code, info, salt, len))); }
  return derived.get(k);
};
const authKey = code => derive(code, 'csm-auth', 'v2', 32).toString('hex');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
// Ordre d'effacement complet d'une machine, signé avec une clé tirée du code de synchro : le serveur le transmet sans pouvoir
// le fabriquer (il ne connaît que la clé d'accès). nonce : numéro tiré par la machine visée, publié dans sa fiche chiffrée et
// renouvelé ; un ordre annulé ne peut pas être rejoué plus tard. La date n'est pas contrôlée : l'horloge d'une machine volée se
// recule, et un ordre refusé pour cela n'effacerait presque rien.
// Limite : le numéro ne change que machine connectée, au plus une fois par heure, et le précédent reste accepté. Un ordre annulé
// reste donc rejouable par le serveur jusqu'à environ deux heures de connexion de la machine visée, pas deux heures d'horloge.
const wipeSign = (key, dev, at, nonce) => crypto.createHmac('sha256', derive(key, 'csm-wipe', 'v1', 32)).update(`csm-wipe|2|all|${dev}|${at}|${nonce}`).digest('hex');
const wipeSignOk = (key, dev, o, nonces) => {
  if (!o || !Number.isSafeInteger(o.at) || !/^[0-9a-f]{64}$/.test(String(o.sig || ''))) return false;
  return nonces.some(n => NONCE.test(n || '') && crypto.timingSafeEqual(Buffer.from(o.sig, 'hex'), Buffer.from(wipeSign(key, dev, o.at, n), 'hex')));
};
const NONCE = /^[0-9a-f]{32}$/;
// Code de secours (3.130) : 20 caractères tirés au hasard (100 bits), montrés une fois, gardés nulle part. Le serveur n'a que
// l'empreinte de la clé tirée du code ; la page Mon compte refait le même calcul (sync-worker/src/account-page.js).
const RESCUE_ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const rescueCode = () => Array.from(crypto.randomBytes(20), b => RESCUE_ABC[b & 31]).join('').match(/.{4}/g).join('-');
const rescueAuth = code => Buffer.from(crypto.hkdfSync('sha256', String(code).toUpperCase().replace(/[\s-]+/g, '').replaceAll('O', '0').replace(/[IL]/g, '1'), 'csm-secours', 'v1', 32)).toString('hex');
function txKeys(key) {
  const k = derive(key, 'csm-transcripts', 'aes-256-gcm-v2', 64);
  return { enc: k.subarray(0, 32), mac: k.subarray(32) };
}
const txVersion = (key, raw) => crypto.createHmac('sha256', txKeys(key).mac).update(raw).digest('hex').slice(0, 32);
// aad : identité de l'élément (session, version, date) liée au chiffré — le serveur ne peut ni échanger deux
// éléments, ni remettre une ancienne version sous une date récente.
// morceaux d'une conversation transférés 4 à la fois (au lieu d'un par un), résultats dans l'ordre
async function pool(count, fn, width = 4) {
  const out = new Array(count); let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, count) }, async () => { while (next < count) { const i = next++; out[i] = await fn(i); } }));
  return out;
}
// Compression des conversations : brotli (deux fois plus petit que gzip sur les conversations, et plus rapide),
// marqué par BR_MAGIC en tête du clair. Sans marque, c'est du gzip (versions jusqu'à 3.60, et les petits documents).
// Les anciennes versions ne lisent pas le brotli : n'est écrit que si toutes les machines vues depuis 30 jours
// sont en 3.61 ou plus (brotliOk).
const BR_MAGIC = Buffer.from('CSB1');
const BROTLI_SINCE = '3.61.0';
const atLeast = (v, min) => {
  const a = String(v || '').split('.').map(Number), b = min.split('.').map(Number);
  if (a.length < 3 || a.some(n => !Number.isInteger(n))) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
};
// étape en cours de la synchro, citée par server.js quand le serveur se fige (« lenteur serveur figé … pendant … »)
// Tranche de temps par étape et par tour : une étape lourde (renvoi complet de centaines de conversations ou de
// fichiers) s'arrête au bout de sa tranche et laisse passer les suivantes ; elle reprend au tour d'après, qui part
// aussitôt (rattrapage) au lieu d'attendre l'intervalle. Plus de tour coupé par le garde-fou, plus d'étape affamée.
const SLICE_MS = Number(process.env.CSM_SYNC_SLICE_MS) || 60e3;
const CATCHUP_MS = Number(process.env.CSM_SYNC_CATCHUP_MS) || 2000; // pause entre deux tours de rattrapage
let sliceStart = 0, behind = false;
// la tranche part du premier élément de l'étape (pas de la lecture de la liste) : au moins un élément par tour
const sliceOver = () => {
  if (!sliceStart) { sliceStart = Date.now(); return false; }
  if (Date.now() - sliceStart <= SLICE_MS) return false;
  behind = true; return true;
};
const phase = n => { globalThis.csmPhase = n ? 'synchro : ' + n : ''; sliceStart = 0; };
const BR_PARAMS = size => ({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
  ...(size > 0 ? { [zlib.constants.BROTLI_PARAM_SIZE_HINT]: size } : {}) } });
function inflate(buf, maxOutputLength) {
  return buf.subarray(0, 4).equals(BR_MAGIC) ? zlib.brotliDecompressSync(buf.subarray(4), { maxOutputLength }) : zlib.gunzipSync(buf, { maxOutputLength });
}
function seal(key, raw, aad = '') {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', txKeys(key).enc, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(zlib.gzipSync(raw)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
// Versions non bloquantes (compression dans le pool de threads de Node) pour les données synchronisées volumineuses
// (mémoire, conversations de claudesync) : avec gzipSync, le serveur se figeait jusqu'à 20 s au premier passage de la
// synchro après le lancement (Windows, conversations de plus de 100 Mo).
const gzipA = require('util').promisify(zlib.gzip), gunzipA = require('util').promisify(zlib.gunzip), brotliDA = require('util').promisify(zlib.brotliDecompress);
const inflateA = (buf, maxOutputLength) => buf.subarray(0, 4).equals(BR_MAGIC) ? brotliDA(buf.subarray(4), { maxOutputLength }) : gunzipA(buf, { maxOutputLength });
async function sealAsync(key, raw, aad = '') {
  const z = await gzipA(raw);
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', txKeys(key).enc, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(z), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
async function unsealAsync(key, blob, aad = '') {
  const d = crypto.createDecipheriv('aes-256-gcm', txKeys(key).enc, blob.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(blob.subarray(12, 28));
  return inflateA(Buffer.concat([d.update(blob.subarray(28)), d.final()]), 512 * 1024 * 1024);
}function unseal(key, blob, aad = '') {
  const d = crypto.createDecipheriv('aes-256-gcm', txKeys(key).enc, blob.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(blob.subarray(12, 28));
  return inflate(Buffer.concat([d.update(blob.subarray(28)), d.final()]), 512 * 1024 * 1024); // borne contre une bombe de décompression
}
// Conversations en flux, morceau par morceau : une conversation de 100-200 Mo n'est jamais chargée d'un bloc (chez
// un utilisateur, la compression d'un bloc a échoué faute de mémoire, « Failed to allocate memory », et l'erreur,
// hors de portée de la synchro, la laissait bloquée). Même format que seal / unseal : iv, étiquette, chiffré.
const { pipeline } = require('stream/promises');
const { Readable, Writable, Transform } = require('stream');
// version (HMAC) des `size` premiers octets d'un fichier
async function fileVersion(key, file, size) {
  const h = crypto.createHmac('sha256', txKeys(key).mac);
  if (size > 0) for await (const b of fs.createReadStream(file, { start: 0, end: size - 1 })) h.update(b);
  return h.digest('hex').slice(0, 32);
}
// compressé puis chiffré, découpé en morceaux de `chunk` octets ; null si le résultat dépasse `max`.
// ver = version (HMAC) des octets lus dans ce même flux : différente de celle calculée avant (fichier réécrit
// entre les deux lectures), l'envoi est abandonné (la version annoncée ne serait pas celle du contenu).
async function sealFileParts(key, file, size, aad, chunk, max, brotli = false) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', txKeys(key).enc, iv);
  c.setAAD(Buffer.from(aad));
  const h = crypto.createHmac('sha256', txKeys(key).mac);
  const pieces = []; let total = 28, tooBig = false;
  const src = size > 0 ? fs.createReadStream(file, { start: 0, end: size - 1 }) : Readable.from([]);
  const mac = new Transform({ transform(b, e, cb) { h.update(b); cb(null, b); } });
  if (brotli) c.write(BR_MAGIC); // hors du flux : même tampon que le reste du chiffré (pieces) via c
  await pipeline(src, mac, brotli ? zlib.createBrotliCompress(BR_PARAMS(size)) : zlib.createGzip(), c, new Writable({
    write(b, e, cb) { total += b.length; if (total > max) { tooBig = true; return cb(new Error('trop grosse')); } pieces.push(b); cb(); },
  })).catch(e => { if (!tooBig) throw e; });
  if (tooBig) return null;
  const parts = []; let cur = [], len = 0;
  for (let b of [iv, c.getAuthTag(), ...pieces]) {
    while (b.length) {
      const take = Math.min(chunk - len, b.length);
      cur.push(b.subarray(0, take)); len += take; b = b.subarray(take);
      if (len === chunk) { parts.push(Buffer.concat(cur)); cur = []; len = 0; }
    }
  }
  if (len) parts.push(Buffer.concat(cur));
  return { parts, size: total, ver: h.digest('hex').slice(0, 32) };
}
// morceaux reçus : déchiffrés et décompressés vers `out` ; renvoie la version (HMAC) du contenu écrit
async function openPartsTo(key, parts, aad, out, maxOut) {
  const head = parts[0];
  if (!head || head.length < 28) throw new Error('incomplète');
  const d = crypto.createDecipheriv('aes-256-gcm', txKeys(key).enc, head.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(head.subarray(12, 28));
  const h = crypto.createHmac('sha256', txKeys(key).mac); let n = 0;
  // format lu sur les 4 premiers octets du clair (déchiffrement à part, sans vérification : le flux complet la fait)
  const peek = crypto.createDecipheriv('aes-256-gcm', txKeys(key).enc, head.subarray(0, 12));
  const first = Buffer.concat([head.subarray(28, 32), ...(head.length < 32 && parts[1] ? [parts[1].subarray(0, 32 - head.length)] : [])]);
  const br = peek.update(first).equals(BR_MAGIC);
  let skip = br ? 4 : 0;
  const strip = new Transform({ transform(b, e, cb) { if (skip) { const k = Math.min(skip, b.length); skip -= k; b = b.subarray(k); } cb(null, b); } });
  await pipeline(Readable.from([head.subarray(28), ...parts.slice(1)]), d, strip, br ? zlib.createBrotliDecompress() : zlib.createGunzip(), new Transform({
    transform(b, e, cb) { n += b.length; if (n > maxOut) return cb(new Error('trop grosse')); h.update(b); cb(null, b); }, // borne contre une bombe de décompression
  }), fs.createWriteStream(out, { mode: 0o600 }));
  return h.digest('hex').slice(0, 32);
}
const sealJson = (key, obj, aad) => ({ e: seal(key, Buffer.from(JSON.stringify(obj)), aad).toString('base64') });
const openJson = (key, data, aad) => JSON.parse(unseal(key, Buffer.from(String(data?.e || ''), 'base64'), aad).toString('utf8'));
const metaAad = (uid, updatedAt) => `s|${uid}|${updatedAt}`;
const txAad = (uid, cid, ver, updatedAt) => `t|${uid}|${cid}|${ver}|${updatedAt}`;

// ---------------------------------------------------------------- données reçues : validées
// Arguments de claude repris d'une autre machine : seulement le modèle, le mode (hors bypassPermissions)
// et l'effort. Tout le reste (--settings, --dangerously-skip-permissions, --mcp-config…) pourrait exécuter
// des commandes ici ; il n'est ni envoyé ni appliqué.
const MODES = ['default', 'acceptEdits', 'plan'];
function safeArgs(args) {
  const t = String(args || '').match(/"[^"]*"|'[^']*'|\S+/g) || [];
  const out = [];
  for (let i = 0; i < t.length; i++) {
    const inline = /^--[\w-]+=/.test(t[i]);
    const [k, v] = inline ? [t[i].slice(0, t[i].indexOf('=')), t[i].slice(t[i].indexOf('=') + 1)] : [t[i], t[i + 1]];
    if (k === '--model' || k === '--fallback-model') { if (/^[\w.[][\w.:[\]-]{0,59}$/.test(v || '')) out.push(k, v); } // jamais « -… » (autre option)
    else if (k === '--permission-mode') { if (MODES.includes(v)) out.push(k, v); }
    else if (k === '--effort') { if (/^(low|medium|high|xhigh|max)$/.test(v || '')) out.push(k, v); }
    else continue;
    if (!inline) i++;
  }
  return out.join(' ');
}
// texte d'une ligne : ni caractère de contrôle ni séparateur de ligne (le nom d'une session ouverte est tapé dans son terminal)
const line = (v, max) => v.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').slice(0, max);
function cleanMeta(d) {
  d = d && typeof d === 'object' ? d : {};
  const o = { cwd: typeof d.cwd === 'string' ? line(d.cwd, 1000) : '' };
  if (typeof d.name === 'string' && line(d.name, 80).trim()) o.name = line(d.name, 80);
  const a = safeArgs(d.args); if (a) o.args = a;
  if (typeof d.group === 'string' && line(d.group, 120).trim()) o.group = line(d.group, 120);
  if (typeof d.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(d.color)) o.color = d.color;
  for (const k of ['pinned', 'remote', 'named', 'paused', 'noSleep']) if (d[k] === true) o[k] = true;
  // machine où elle est ouverte, machine où elle est partagée avec un autre utilisateur (3.117.1) : affichage seulement
  for (const k of ['liveOn', 'sharedOn', 'awayOn']) if (typeof d[k] === 'string' && line(d[k], 80).trim()) o[k] = line(d[k], 80);
  // type de session d'une extension (« extension/type ») : sans l'extension ici, la session reste ordinaire
  if (typeof d.type === 'string' && /^[a-z0-9][a-z0-9-]{1,39}\/[a-z0-9][a-z0-9-]{1,39}$/.test(d.type)) o.type = d.type;
  return o;
}

// Fusion des doublons (même conversation Claude, origines différentes) : on garde la plus petite identité, et la
// session d'ici qui tourne (sinon en veille, sinon créée ici). Même règle sur toutes les machines : elles convergent.
// Deux copies ouvertes en même temps ne sont jamais touchées ; les copies d'une même machine (sessions copiées) non plus.
function planTwins(list, me) {
  const groups = new Map();
  for (const s of list) {
    if (!s.syncId || !s.claudeSessionId || s.closedElsewhere) continue;
    if (!groups.has(s.claudeSessionId)) groups.set(s.claudeSessionId, []);
    groups.get(s.claudeSessionId).push(s);
  }
  const changes = [];
  for (const g of groups.values()) {
    if (g.length < 2 || new Set(g.map(s => s.origin || '')).size < 2 || g.filter(s => s.pty).length > 1) continue;
    const keep = g.map(s => s.syncId).sort()[0];
    const rank = s => (s.pty ? 0 : s.sleeping ? 1 : s.origin === me ? 2 : s.syncId === keep ? 3 : 4);
    const survivor = [...g].sort((a, b) => rank(a) - rank(b))[0];
    changes.push({ keep, survivor, remove: g.filter(s => s !== survivor), drop: [...new Set(g.map(s => s.syncId))].filter(u => u !== keep) });
  }
  return { changes };
}

// dossier partagé déplacé, renommé, débranché ou remplacé depuis le dernier passage : rien n'y a été supprimé. Ce qui était connu
// est oublié, et le dossier est rempli de nouveau depuis le serveur
function shareRoot(dir, st) {
  const moved = st.root !== undefined && st.root !== dir, missing = !fs.existsSync(dir);
  if ((moved || missing) && Object.keys(st.local).length) { st.got = {}; st.put = {}; st.local = {}; st.at = {}; }
  fs.mkdirSync(dir, { recursive: true });
  st.root = dir;
}

module.exports = function (ctx) {
  ctx.safeArgs = safeArgs; // arguments sûrs (aussi pour les demandes programmées, lib/schedule.js)
  const { route, json, readBody, sessions, publicView, persist, persistHooks, broadcast, DATA, IS_WIN } = ctx;
  const STATE = path.join(DATA, 'sync-state.json');
  const home = os.homedir();

  let state = { cursor: 0, known: {}, outbox: {}, tx: {}, docsPulled: false };
  try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) }; } catch { }
  // Identité de cette machine (claude-mem, fiche machine, usage) : gardée à part (DATA/machine-id), elle survit à
  // une remise à zéro de sync-state.json ; reprise de celle qui y était si le fichier n'existe pas encore.
  const MACHINE_ID = path.join(DATA, 'machine-id');
  let devId = null;
  const machineId = () => {
    if (devId) return devId;
    try { const v = fs.readFileSync(MACHINE_ID, 'utf8').trim(); if (/^[0-9a-f]{12}$/.test(v)) return (devId = v); } catch { }
    devId = /^[0-9a-f]{12}$/.test(state.mem?.dev || '') ? state.mem.dev : memsync.randomDev();
    try { fs.writeFileSync(MACHINE_ID, devId + '\n', { mode: 0o600 }); } catch { }
    return devId;
  };
  machineId();
  // clé propre à cette machine (lib/devicekey.js), par espace
  const spaceId = c => sha256(authKey(c.key)) + '@' + c.url;
  const hw = hardwareId(); // empreinte matérielle, seulement si le serveur en demande une (lib/machineid.js)
  const baseHeaders = c => ({ authorization: `Bearer ${authKey(c.key)}`, ...hw.headers(c.url), 'x-csm-dev': machineId(), 'x-csm-machine': encodeURIComponent(machine()), ...(VERSION ? { 'x-csm-version': VERSION } : {}), ...(ctx.userName?.() ? { 'x-csm-user': encodeURIComponent(ctx.userName()) } : {}) });
  const devKey = deviceKey({ DATA, isMac: ctx.IS_MAC, isWin: IS_WIN, fileOnly: !!process.env.CSM_SECRETS_FILE_ONLY, headers: () => baseHeaders(config()),
    machine: { id: machineId, renew: () => { devId = memsync.randomDev(); fs.writeFileSync(MACHINE_ID, devId + '\n', { mode: 0o600 }); if (state.mem) state.mem.dev = devId; } } });
  const identity = async c => { await hw.prepare(c.url); await devKey.ensure(c.url, spaceId(c)); };
  const identified = c => hw.ready(c.url) && devKey.ready(spaceId(c));
  const keyHeader = c => { const k = devKey.value(spaceId(c)); return k ? { 'x-csm-dev-key': k } : {}; };
  // en-têtes d'une requête vers l'espace (salons, relais, accès web), clé de machine comprise
  ctx.syncHeaders = async () => { const c = config(); if (!c) return {}; if (!ctx.isWiping?.()) await identity(c); return { ...baseHeaders(c), ...keyHeader(c) }; };
  ctx.wipeDeviceKey = () => devKey.wipe();
  // effacement d'une machine (lib/wipe.js) : ordre complet signé ici, ou reçu et vérifié (adressé à cette machine)
  const NONCE_FILE = path.join(DATA, 'wipe-nonce.json'), NONCE_MS = Number(process.env.CSM_WIPE_NONCE_MS) || 3600e3;
  let nonce = null; try { nonce = JSON.parse(fs.readFileSync(NONCE_FILE, 'utf8')); } catch { /* premier lancement */ }
  const saveNonce = n => { fs.writeFileSync(NONCE_FILE + '.tmp', JSON.stringify(n), { mode: 0o600 }); fs.renameSync(NONCE_FILE + '.tmp', NONCE_FILE); nonce = n; };
  const wipeNonce = () => { if (!NONCE.test(nonce?.cur || '')) try { saveNonce({ cur: crypto.randomBytes(16).toString('hex'), prev: '', at: Date.now() }); } catch { return ''; } return nonce.cur; };
  // après une synchro réussie et la fiche publiée : numéro suivant ; le précédent reste accepté le temps que les autres le lisent
  const turnNonce = () => {
    const uid = myMachineUid(); if (state.outbox[uid] || !state.known[uid]?.fp || !nonce || Date.now() - nonce.at < NONCE_MS || nonce.sent !== nonce.cur) return;
    try { saveNonce({ cur: crypto.randomBytes(16).toString('hex'), prev: nonce.cur, at: Date.now() }); } catch { /* disque plein : gardé */ }
  };
  const nonceSent = () => { if (nonce && nonce.sent !== nonce.cur && !state.outbox[myMachineUid()] && state.known[myMachineUid()]?.fp === fp(localDocs().get(myMachineUid()) || {})) try { saveNonce({ ...nonce, sent: nonce.cur }); } catch { /* au tour suivant */ } };
  // fiches relues à l'instant ? (un ordre signé avec un ancien numéro serait refusé par la machine visée)
  let cardsAt = 0;
  // ordinateur qui s'éteint (electron/main.js) : annoncé avant la coupure ; extinction annulée : oublié après 90 s
  let ending = null;
  const setEnding = () => { clearTimeout(ending); ending = setTimeout(() => { ending = null; if (!scanTimer) scanTimer = setTimeout(scan, 300); }, 90e3); ending.unref?.(); };
  ctx.syncClock = () => now();
  ctx.cardsAt = () => cardsAt;
  ctx.cardDate = uid => Number(state.known[uid]?.updatedAt) || 0; // dernier signe de vie d'une machine
  ctx.freshCards = async () => { const t0 = Date.now(); await ctx.syncNow(); return cardsAt >= t0; };
  ctx.machineCard = dev => Object.values(state.machines || {}).find(m => m.dev === dev) || null; // fiche chiffrée : le serveur ne peut pas l'écrire
  ctx.wipeOrder = dev => { const c = config(), n = ctx.machineCard(dev)?.wipe, at = Date.now(); return c && n ? { at, sig: wipeSign(c.key, dev, at, n) } : null; };
  ctx.wipeOrderOk = o => { const c = config(); return !!c && wipeSignOk(c.key, machineId(), o, [nonce?.cur, nonce?.prev]); };
  // des fichiers partagés sont connus sur cette machine (un dossier introuvable n'est alors pas un dossier vide)
  ctx.shareKnown = () => Object.keys(state.fs?.local || {}).length > 0;
  // pour le pilotage à distance (lib/remote) : serveur, clé de synchro, clé d'accès et identité de cette machine
  ctx.syncMachines = () => state.machines || {}; // fiches des autres machines (pilotables : remote)
  ctx.syncInfo = () => { const c = config(); return c ? { url: c.url, key: c.key, auth: authKey(c.key), dev: machineId(), ready: identified(c), headers: { ...baseHeaders(c), ...keyHeader(c) } } : null; };
  // serveur de synchro à utiliser même sans synchronisation active (codes de contact courts, lib/salons.js)
  ctx.syncServerUrl = () => config()?.url || server();
  // 3.8 : nouveau format (clés v2, sessions chiffrées) — tout est renvoyé une fois
  // liste locale perdue (fichier illisible, mis de côté) : ce qui y manque n'a pas été supprimé. Oublié ici, et relu du serveur. Les
  // vraies suppressions, elles, restent (et partent si elles attendaient)
  function forget(pred) {
    for (const [uid, k] of Object.entries(state.known)) if (pred(uid) && !k.deleted) { delete state.known[uid]; delete state.outbox[uid]; }
    state.cursor = 0; saveState();
  }
  if (state.format !== 2) state = { cursor: 0, known: {}, outbox: {}, tx: {}, docsPulled: false, format: 2 };
  // 3.72.2 : les cartes fermées ici (Fermer) mais reprises depuis sur une autre machine reviennent. Celles déjà
  // fermées sont réexaminées une fois : leur dernier état est relu (curseur remis à zéro, les autres déjà connues
  // sont sautées sans rien changer).
  // fiches d'une machine 3.130 ou plus reçues par une version qui n'en gardait pas le numéro d'effacement : relues une fois
  for (const [uid, m] of Object.entries(state.machines || {})) if (!m.wipe && atLeast(m.version, '3.130.0')) { delete state.known[uid]; state.cursor = 0; }
  if (!state.detachRecheck) {
    for (const uid of Object.keys(state.detached || {})) delete state.known[uid];
    if (Object.keys(state.detached || {}).length) state.cursor = 0;
    state.detachRecheck = 1;
  }
  // Tour de synchro dépassé (garde-fou SYNC_MAX_MS) : il n'écrit plus rien (état, réseau), un seul tour actif.
  const cycleCtx = new AsyncLocalStorage();
  let gen = 0;
  const stale = () => { const c = cycleCtx.getStore(); return !!c && c.gen !== gen; };
  const abandoned = () => new Error('synchro abandonnée (trop longue)');
  const saveState = () => {
    if (stale()) throw abandoned();
    const tmp = STATE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 }); fs.renameSync(tmp, STATE);
  };
  const status = { enabled: false, lastOk: 0, lastError: '', pulled: 0, pushed: 0, busy: false, txUp: 0, txDown: 0, memUp: 0, memDown: 0, memAvailable: null, nmUp: 0, nmDown: 0, obUp: 0, obDown: 0, secUp: 0, secDown: 0, cfUp: 0, cfDown: 0, cfFiles: 0 };

  const settings = () => ctx.getSettings?.() || {};
  const server = () => String(settings().syncServer || '').trim() || DEFAULT_SERVER;
  const config = () => decodeCode(settings().syncCode, server());
  const machine = () => String(settings().syncMachine || '').trim() || os.hostname();
  const roots = () => parseRoots(settings().syncRoots, home, IS_WIN);
  const payload = s => {
    const d = { cwd: s.syncCwd || toPortable(s.cwd, roots()) };
    for (const k of SYNCED) if (s[k] !== undefined && s[k] !== null && s[k] !== '') d[k] = s[k];
    // ouverte ici → « ouverte sur <cette machine> » ; arrêtée ici → celle annoncée par une autre machine, jamais la nôtre
    const me = machine();
    d.liveOn = s.pty ? me : s.liveOn && s.liveOn !== me ? s.liveOn : undefined;
    d.sharedOn = ctx.salonShared?.(s) ? me : s.sharedOn && s.sharedOn !== me ? s.sharedOn : undefined;
    const away = s.awayOn && s.awayOn !== me ? s.awayOn : undefined;
    d.awayOn = s.onServer ? me : away; // continue sur le serveur, envoyée par cette machine (lib/serverlink.js)
    return cleanMeta(d);
  };
  const fp = d => crypto.createHash('sha1').update(JSON.stringify(d)).digest('hex'); // NOSONAR empreinte de changement (pas de sécurité) ; la changer forcerait une resynchronisation complète
  // empreinte sans « ouverte sur » ni « partagée sur » : ces deux-là changent seules (ouvrir, arrêter), et ne doivent pas faire passer
  // toute la fiche (nom, groupe, couleur) devant un changement fait ailleurs entre-temps
  const core = d => fp({ ...d, liveOn: undefined, sharedOn: undefined, awayOn: undefined });
  const bySyncId = uid => [...sessions.values()].find(s => s.syncId === uid);
  // jamais plus de 55 min dans le futur (le serveur refuse au-delà d'1 h) : une date d'une horloge très en avance
  // déjà enregistrée ne fige plus la ligne
  const soon = t => Math.min(t, now() + 55 * 60e3);
  // heure du serveur (en-tête Date de ses réponses) : une horloge en avance ou en retard d'ici ne fausse pas l'ordre des changements
  let skew = 0;
  const now = () => Date.now() + (Math.abs(skew) > 120e3 ? skew : 0);
  const clockFrom = r => { const d = Date.parse(r.headers?.get?.('date') || ''); if (d) { skew = d - Date.now(); status.clock = Math.abs(skew) > 5 * 60e3 ? Math.round(-skew / 60e3) : 0; } };
  const stamp = uid => Math.max(now(), soon((state.known[uid]?.updatedAt || 0) + 1));
  // date d'une conversation distante pour les comparaisons : à plus d'un jour dans le futur (horloge déréglée),
  // elle est ignorée — sinon elle l'emporterait sur tout ce qui s'écrit ici pendant des jours
  const rAt = R => { const t = Number(R?.updatedAt) || 0; return t > Date.now() + 86400e3 ? 0 : t; };
  // conversations envoyées en brotli seulement si toutes les machines vues depuis 30 jours savent le lire
  // (3.61 ou plus) ; sinon gzip, comme avant. CSM_SYNC_BROTLI=0 le désactive.
  const brotliOk = () => process.env.CSM_SYNC_BROTLI !== '0' && atLeast(ctx.VERSION, BROTLI_SINCE)
    && Object.values(state.machines || {}).every(m => (Number(m.seen) || 0) < Date.now() - 30 * 86400e3 || atLeast(m.version, BROTLI_SINCE));

  // Doublons laissés par un changement de code avant 3.116.7 : même conversation Claude, identités différentes venues
  // de deux machines. Fusionnés partout de la même façon (planTwins) ; les identités abandonnées sont ignorées ensuite.
  function mergeTwins() {
    const plan = planTwins([...sessions.values()], machine());
    if (!plan.changes.length) return false;
    state.alias = state.alias || {};
    for (const c of plan.changes) {
      for (const uid of c.drop) { state.alias[uid] = c.keep; delete state.outbox[uid]; delete state.known[uid]; delete state.tx[uid]; }
      c.survivor.syncId = c.keep;
      for (const o of c.remove) { sessions.delete(o.id); broadcast({ t: 'removed', id: o.id }); }
      broadcast({ t: 'session', s: publicView(c.survivor) });
    }
    saveState();
    return true;
  }

  // ---------------------------------------------------------------- changements locaux
  let applying = false, scanTimer = null;
  function scan() {
    scanTimer = null;
    if (!config()) return;
    // code changé depuis le dernier passage : on repart de zéro AVANT d'attribuer des identités (sinon une session
    // créée juste après la saisie du code partait deux fois : avant et après la remise à zéro, d'où un doublon)
    if (codeId() !== lastCode) return checkCode();
    let changed = false, assigned = false;
    // 3.75 : Fermer retire la session partout. Rattrapage, une fois : les cartes fermées ici avant (gardées en
    // pause sur les autres machines) y sont retirées aussi, sauf celles modifiées ailleurs depuis la fermeture.
    // Une machine où elle tourne encore la garde (voir apply).
    if (!state.closeEverywhere) {
      for (const [uid, at] of Object.entries(state.detached || {})) {
        if (bySyncId(uid) || state.known[uid]?.deleted) { delete state.detached[uid]; continue; }
        if ((state.known[uid]?.updatedAt || 0) > at) continue; // modifiée ailleurs depuis : gardée là-bas, toujours absente d'ici
        delete state.detached[uid];
        const updatedAt = stamp(uid);
        state.known[uid] = { deleted: true, updatedAt };
        state.outbox[uid] = { uid, data: {}, updatedAt, deleted: true, origin: machine() };
        delete state.tx[uid];
      }
      state.closeEverywhere = 1;
      changed = true;
    }
    if (mergeTwins()) assigned = true;
    if (ctx.sessionsLost) {
      // fiches reprises d'une copie : gardées comme anciennes (date 0), celles du serveur passent devant
      ctx.sessionsLost = false;
      // fermée depuis la copie : ne revient pas
      for (const s of [...sessions.values()]) if (state.known[s.syncId]?.deleted) { sessions.delete(s.id); broadcast({ t: 'removed', id: s.id }); assigned = true; }
      const kept = [...sessions.values()].filter(s => s.syncId && state.known[s.syncId] && !state.known[s.syncId].deleted);
      forget(uid => !isDoc(uid));
      for (const s of kept) state.known[s.syncId] = { fp: fp(payload(s)), core: core(payload(s)), updatedAt: 0 };
      saveState();
    }
    const present = new Set();
    for (const s of [...sessions.values()]) {
      // reçue par erreur d'une ancienne version (un document de synchro pris pour une session) : retirée
      if (s.syncId && isDoc(s.syncId)) { if (!s.pty) { sessions.delete(s.id); broadcast({ t: 'removed', id: s.id }); assigned = true; } continue; }
      if (s.closedElsewhere) continue; // fermée ailleurs, retrait en attente de la fin de la réponse
      if (!s.syncId) { s.syncId = crypto.randomBytes(9).toString('hex'); s.origin = machine(); assigned = true; }
      if (!s.syncCwd) { s.syncCwd = toPortable(s.cwd, roots()); assigned = true; }
      present.add(s.syncId);
      const d = payload(s), f = fp(d), k = state.known[s.syncId];
      if (k && !k.deleted && k.fp === f) continue;
      const c = core(d); let updatedAt = stamp(s.syncId);
      if (k?.resend) updatedAt = k.updatedAt; else if (k && !k.deleted && k.core === c) updatedAt = soon(k.updatedAt + 1);
      state.known[s.syncId] = { fp: f, core: c, updatedAt };
      state.outbox[s.syncId] = { uid: s.syncId, data: sealJson(config().key, d, metaAad(s.syncId, updatedAt)), updatedAt, deleted: false, origin: s.origin || machine() };
      changed = true;
    }
    // groupes et modèles : seulement après un premier pull dans cet espace (sinon une machine sans groupes
    // effacerait ceux des autres) ; une liste de groupes vide n'est envoyée que si elle a déjà été partagée.
    if (state.docsPulled) {
      const cfg = config();
      for (const [uid, d] of localDocs()) {
        if (uid === GROUPS_UID && !d.list.length && !state.known[uid]) continue;
        present.add(uid);
        const f = fp(d), k = state.known[uid];
        if (k && !k.deleted && k.fp === f) continue;
        const updatedAt = stamp(uid);
        state.known[uid] = { fp: f, updatedAt };
        state.outbox[uid] = { uid, data: sealJson(cfg.key, d, metaAad(uid, updatedAt)), updatedAt, deleted: false, origin: machine() };
        changed = true;
      }
    }
    if (ctx.templatesLost) { ctx.templatesLost = false; forget(uid => uid.startsWith(TPL)); }
    for (const [uid, k] of Object.entries(state.known)) {
      // le choix de la mémoire n'est jamais effacé : il n'est simplement publié qu'après un choix fait ici
      // fermée ici seulement (Fermer avant 3.75, modifiée ailleurs depuis) : aucune suppression envoyée
      if (state.detached?.[uid]) continue;
      if (present.has(uid) || keptExt.has(uid) || k.deleted || k.ignored || uid === MEM_UID || uid === COLLAB_UID || (uid.startsWith(MACHINE) && uid !== myMachineUid()) || (uid.startsWith(USAGE) && uid !== myUsageUid()) || (isDoc(uid) && (!state.docsPulled || !docOn(uid)))) continue;
      const updatedAt = stamp(uid);
      state.known[uid] = { deleted: true, updatedAt };
      state.outbox[uid] = { uid, data: {}, updatedAt, deleted: true, origin: machine() };
      delete state.tx[uid];
      changed = true;
    }
    if (assigned) { applying = true; try { persist(); } finally { applying = false; } }
    if (changed) { saveState(); schedulePush(); }
  }
  persistHooks.push(() => { if (!applying && !scanTimer) scanTimer = setTimeout(scan, 300); });

  // ---------------------------------------------------------------- groupes et modèles
  // Lignes spéciales de la même table que les sessions (uid préfixé), contenu chiffré avec la clé du code.
  // MEM_UID : la mémoire choisie (intégrée ou claude-mem), la même sur toutes les machines.
  // MACHINE : une fiche par machine (nom, système, version, dernière synchro à l'heure près), pour la liste
  // Réglages › Synchronisation › Machines.
  // EXT : extensions importées (lib/extensions.js), installées sur toutes les machines de l'espace (la plus
  // récente modification gagne). Celles d'un plugin ne voyagent qu'avec leur plugin (PLUG, lib/pluginsync.js).
  const GROUPS_UID = 'csmcfg-groups', MEM_UID = 'csmcfg-memory', COLLAB_UID = 'csmcfg-collab', TPL = 'csmtpl-', MACHINE = 'csmcfg-machine-', EXT = 'csmext-', USAGE = 'csmcfg-usage-';
  const PLUG = pluginsync.PREFIX || 'csmplug-'; // plugins Claude Code installés (lib/pluginsync.js)
  const isDoc = uid => uid === GROUPS_UID || uid === MEM_UID || uid === COLLAB_UID || uid.startsWith(TPL) || uid.startsWith(MACHINE) || uid.startsWith(USAGE) || uid.startsWith(EXT) || uid.startsWith(PLUG);
  const myMachineUid = () => MACHINE + memState().dev;
  const myUsageUid = () => USAGE + memState().dev;
  // Usage de Claude de cette machine (agrégats seulement, lib/usage.js) : recalculé au plus toutes les 10 minutes ;
  // ceux des autres machines sont gardés dans state.usages pour la vue « toutes les machines ».
  let usageCache = null, usageAt = 0;
  const usageDoc = () => {
    // recalcul aussi si la machine a été renommée entre-temps
    if (usageCache && usageCache.name === machine() && Date.now() - usageAt < (Number(process.env.CSM_USAGE_EVERY) || 10 * 60e3)) return usageCache;
    const d = ctx.usageDoc?.();
    if (!d) return usageCache;
    usageCache = { ...d, name: machine(), platform: process.platform }; usageAt = Date.now();
    return usageCache;
  };
  ctx.remoteUsage = () => (!config() || settings().syncUsage === false ? [] : Object.entries(state.usages || {}).filter(([uid]) => uid !== myUsageUid())
    .map(([uid, u]) => ({ id: uid.slice(USAGE.length), ...u })));
  // Réglages › Synchronisation : ce qui est synchronisé en plus de la liste des sessions.
  const DOC_OPT = [[u => u.startsWith(USAGE), 'syncUsage'], [u => u.startsWith(EXT), 'syncExtensions'], [u => u.startsWith(PLUG), 'syncPlugins'],
    [u => u === GROUPS_UID, 'syncGroups'], [u => u === MEM_UID, 'syncSessionMemory']];
  const docOn = uid => {
    if (uid.startsWith(MACHINE) || uid === COLLAB_UID) return true;
    const opt = DOC_OPT.find(([is]) => is(uid))?.[1] || 'syncTemplates';
    return settings()[opt] !== false;
  };
  const groupList = () => String(settings().groupList || '').split('\n').map(x => x.trim()).filter(Boolean);
  let keptExt = new Set(), plugSync = null;
  function localDocs() {
    const out = new Map();
    if (docOn(GROUPS_UID)) out.set(GROUPS_UID, { list: groupList() });
    // collaboration (lib/salons.js) : identité, contacts, interrupteur ; rien tant que l'identité d'ici ne sert pas
    const collab = ctx.collabDoc?.();
    if (collab) out.set(COLLAB_UID, collab);
    // choix de la mémoire : publié seulement après un choix fait ici, plus récent que celui déjà partagé
    if (docOn(MEM_UID) && ['native', 'claude-mem'].includes(settings().memoryEngine)
      && (settings().memoryEngineChosenAt || 0) > (state.known[MEM_UID]?.updatedAt || 0)) out.set(MEM_UID, { engine: settings().memoryEngine });
    if (docOn(TPL)) for (const t of ctx.getTemplates?.() || []) out.set(TPL + t.id, { ...t, cwd: t.cwd ? toPortable(t.cwd, roots()) : '' });
    keptExt = new Set();
    if (docOn(EXT)) for (const e of ctx.listSyncExtensions?.() || []) {
      const uid = EXT + e.id;
      if (e.kind === 'imported') out.set(uid, { ext: e.ext, enabled: e.enabled, kind: 'imported' });
      // extension d'un plugin : pas publiée seule (une copie déjà publiée par la 3.27 est effacée)
    }
    // plugins installés ici ; ceux reçus mais absents d'ici ne sont jamais effacés (keptExt)
    if (docOn(PLUG) && plugSync) for (const [uid, d] of plugSync.docs(keptExt)) out.set(uid, d);
    if (docOn(USAGE)) { const u = usageDoc(); if (u) out.set(myUsageUid(), u); }
    out.set(myMachineUid(), { name: machine(), platform: process.platform, version: ctx.VERSION || '', engine: settings().memoryEngine || 'native',
      seen: Math.floor(Date.now() / 3600e3) * 3600e3, ...(settings().remoteControl === true ? { remote: true } : {}),
      // joignable par les sessions des autres machines (lib/peers.js, relais lib/remote/host.js)
      ...(settings().peerMessages !== false && settings().peerMachines !== false ? { peers: true } : {}), dev: machineId(), ...(wipeNonce() ? { wipe: wipeNonce() } : {}),
      // salons de collaboration ouverts ici (noms seulement), montrés aux autres machines (lib/salons.js)
      ...(ctx.collabSummary?.().length ? { salons: ctx.collabSummary() } : {}),
      // sessions ouvertes ici, et arrêt propre : reprises par l'autre machine à son démarrage (lib/handover.js)
      ...(ctx.openSessions ? { open: ctx.openSessions() } : {}), ...(ctx.shuttingDown || ending ? { off: true } : {}) });
    return out;
  }
  function applyDoc(it) {
    if (!docOn(it.uid)) return false; // ignoré ici ; relu depuis le début si l'option est réactivée
    const k = state.known[it.uid];
    if (k && k.updatedAt >= it.updatedAt) return false;
    let d = null;
    if (!it.deleted) {
      try { d = openJson(config().key, it.data, metaAad(it.uid, it.updatedAt)); } catch { return false; }
    }
    let f = null;
    if (it.uid === GROUPS_UID) {
      const remote = Array.isArray(d?.list) ? d.list.map(x => String(x).trim().slice(0, 60)).filter(Boolean) : [];
      // première rencontre : on réunit les deux listes (la réunion repart ensuite vers les autres machines)
      const next = k ? remote : [...new Set([...remote, ...groupList()])];
      ctx.patchSettings?.({ groupList: next.join('\n').slice(0, 4000) });
      f = fp({ list: remote });
    } else if (it.uid.startsWith(MACHINE)) {
      const machines = state.machines || (state.machines = {});
      if (it.uid === myMachineUid()) f = d ? fp(d) : null; // la nôtre : republiée au prochain envoi si retirée ailleurs
      else if (d) {
        machines[it.uid] = { name: String(d.name || '?').slice(0, 80), platform: String(d.platform || '').slice(0, 20), version: String(d.version || '').slice(0, 20),
          engine: String(d.engine || '').slice(0, 20), seen: Number(d.seen) || it.updatedAt, remote: d.remote === true, peers: d.peers === true,
          salons: Array.isArray(d.salons) ? d.salons.slice(0, 20).map(x => ({ name: String(x?.name || '').slice(0, 60), peer: String(x?.peer || '').slice(0, 60) })) : [], dev: /^[0-9a-f]{12}$/.test(d.dev || '') ? d.dev : it.uid.slice(MACHINE.length), ...(NONCE.test(d.wipe || '') ? { wipe: d.wipe } : {}),
          ...(Array.isArray(d.open) ? { open: d.open.filter(x => typeof x === 'string').slice(0, 40).map(x => x.slice(0, 80)) } : {}), ...(d.off === true ? { off: true } : {}) };
        f = fp(d);
      } else delete machines[it.uid];
    } else if (it.uid.startsWith(USAGE)) {
      const usages = state.usages || (state.usages = {});
      const u = d ? usagelib.cleanDoc(d) : null;
      if (d && !u) return false;
      if (it.uid === myUsageUid()) f = u ? fp(d) : null; // le nôtre : republié au prochain envoi si retiré ailleurs
      else if (u) { usages[it.uid] = { ...u, at: it.updatedAt }; f = fp(d); }
      else delete usages[it.uid];
    } else if (it.uid.startsWith(PLUG)) {
      const p = d ? pluginsync.clean(d) : null;
      if (d && !p) return false;
      plugSync?.receive(it.uid, p, it.origin);
      f = p ? fp(p) : null;
    } else if (it.uid.startsWith(EXT)) {
      const id = it.uid.slice(EXT.length);
      if (d?.kind === 'plugin') {
        // extension d'un plugin publiée par une machine en 3.27 : ignorée (elle viendra avec le plugin)
        state.known[it.uid] = { fp: null, ignored: true, updatedAt: it.updatedAt };
        delete state.outbox[it.uid];
        return true;
      }
      if (d) {
        try { ctx.putExtension?.(d.ext, d.enabled !== false, it.origin); } catch { return false; } // fichier invalide : ignoré
        f = fp(localDocs().get(it.uid) || {});
      } else ctx.dropExtension?.(id); // effacée ailleurs : retirée ici (une extension de plugin installé ici reste)
    } else if (it.uid === COLLAB_UID) {
      // la nôtre (même identité) : réunion des contacts ; une autre identité n'est reprise que si celle d'ici ne sert pas
      // appliquée : empreinte de la version reçue (la réunion, si elle diffère, repart vers les autres machines) ;
      // refusée (deux identités en service) : rien de renvoyé, sinon les deux machines se répondraient sans fin
      const ok = d ? ctx.collabApply?.(d) : false;
      f = ok ? fp(d) : fp(localDocs().get(it.uid) || {});
    } else if (it.uid === MEM_UID) {
      const engine = d?.engine === 'claude-mem' ? 'claude-mem' : 'native';
      status.memSuggest = '';
      // mémoire désactivée ici : elle le reste (seul un choix fait sur cette machine la réactive)
      // mémoire IA active ici : claude-mem (choisi par une version d'avant la 3.62) n'est plus repris
      if (engine === 'claude-mem' && settings().memoryAI !== false) { /* ignoré */ }
      else if (d && settings().memoryEngine !== 'off' && engine !== (settings().memoryEngine || 'native')) {
        // claude-mem pas encore installé ici : on propose (Réglages), sans rien installer sans accord
        if (engine === 'claude-mem' && !memsync.pluginRoot()) status.memSuggest = engine;
        else ctx.patchSettings?.({ memoryEngine: engine });
      }
      f = fp({ engine });
    } else {
      const id = it.uid.slice(TPL.length);
      const list = [...(ctx.getTemplates?.() || [])];
      const i = list.findIndex(t => t.id === id);
      if (d) {
        const found = typeof d.cwd === 'string' && d.cwd ? fromPortable(d.cwd, roots(), IS_WIN) : '';
        // mêmes limites que pour une session : pas d'arguments hors modèle / mode / effort, pas de bypass
        const t = { ...d, id, cwd: found || '', extra: safeArgs(d.extra), mode: MODES.includes(d.mode) ? d.mode : '' };
        if (i >= 0) list[i] = t; else list.push(t);
      } else if (i >= 0) list.splice(i, 1);
      ctx.setTemplates?.(list);
      f = d ? fp(localDocs().get(it.uid) || {}) : null;
    }
    state.known[it.uid] = d ? { fp: f, updatedAt: it.updatedAt } : { deleted: true, updatedAt: it.updatedAt };
    delete state.outbox[it.uid];
    return true;
  }

  // ---------------------------------------------------------------- réseau
  // body Buffer = octets (morceau de conversation) ; raw = réponse en octets.
  // Seule la clé d'accès dérivée part au serveur, quelle que soit sa réponse : jamais le code, dont dérivent aussi les clés de
  // chiffrement. Une redirection n'est jamais suivie : elle enverrait la requête à un autre hôte.
  // timeout / tries : recherche dans la mémoire centrale (S-04), un seul essai court ; sinon les valeurs habituelles.
  // quiet (revue sécurité S-04) : requête sans effet de bord (recherche d'un outil MCP, hors tour de synchro) : un 401
  // ou un 410 n'y est qu'une erreur (repli local), jamais un effacement de la machine ;
  // le tour de synchro suivant les traite comme d'habitude.
  // maxJson : réponse JSON plafonnée (octets ; recherche centrale : 1 Mo), lue en flux ; au-delà, erreur (repli local)
  // when : relu juste avant l'envoi, une fois la clé de machine prête ; faux = rien ne part (accord retiré, serveur changé)
  async function call(method, p, body, raw, { force = false, timeout = 0, tries: maxTries = 0, quiet = false, maxJson = 0, when = null } = {}) {
    const cfg = config();
    if (!cfg) throw new Error('synchronisation non configurée');
    if (ctx.isWiping?.() && !force) throw new Error('effacement en cours');
    if (stale()) throw abandoned();
    // clé de cette machine : demandée à la première requête ; pas pendant un effacement ni pour une recherche (délai court)
    if (!force && !quiet) await identity(cfg);
    if (ctx.isWiping?.() && !force) throw new Error('effacement en cours');
    if (when && !when()) throw Object.assign(new Error('envoi annulé'), { cancelled: true });
    const bin = Buffer.isBuffer(body);
    // accès terminé (compte à durée) : le serveur ne prend plus rien, inutile d'envoyer des conversations entières ; relu à
    // chaque relevé de la liste (GET /sessions), donc levé dès une prolongation
    if (status.access?.readonly && method === 'PUT') throw new Error(readOnlyText());
    const go = () => fetch(cfg.url + p, {
      method, headers: { ...baseHeaders(cfg), ...keyHeader(cfg), 'x-csm-client': CLIENT, 'content-type': bin ? 'application/octet-stream' : 'application/json' },
      body: bin ? body : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout || (bin || raw ? 60000 : 15000)), redirect: 'manual',
    });
    // coupure réseau (« fetch failed », connexion réinitialisée, délai dépassé) : jusqu'à 4 essais espacés. Un gros
    // envoi (conversations après un changement de code : des centaines de morceaux de 1 Mo) ne doit pas échouer en
    // entier pour une coupure de quelques secondes. Pas pour POST (non idempotent) ; une réponse HTTP n'est jamais
    // réessayée ici.
    const tries = maxTries || (method === 'POST' || ctx.shuttingDown ? 1 : NET_TRIES); // arrêt de l'app : un seul essai
    let sent = 0; // essais partis : une réponse perdue a pu suivre une requête exécutée
    const send = async () => {
      for (let i = 1; ; i++) {
        sent = i;
        try { return await go(); } catch (e) {
          if (i >= tries || stale() || ctx.shuttingDown) throw e;
          await new Promise(res => setTimeout(res, NET_WAIT_MS * i));
        }
      }
    };
    const r = await send();
    clockFrom(r);
    // code gardé (échecs durables : attente) ; retry-after en secondes (429 de la mémoire centrale)
    const fail = msg => Object.assign(new Error(msg), { status: r.status, retried: sent > 1, retryAfter: Number(r.headers?.get?.('retry-after')) || 0 });
    if (r.status >= 300 && r.status < 400) throw fail('le serveur de synchro renvoie vers une autre adresse : redirection refusée');
    if (r.status === 401) throw fail('code de synchro refusé par le serveur');
    // sécurité (lib/wipe.js, sync-worker/src/security.js) : effacement de cette machine demandé, espace bloqué
    if (r.status === 410 && !quiet) { const j = await r.json().catch(() => ({})); if (j.wipe) { cycleCtx.exit(() => ctx.remoteWipe?.(j)); throw fail('effacement de cette machine demandé'); } }
    if (r.status === 426 && hw.unreadable(cfg.url)) throw fail('le serveur demande l’identifiant matériel de cette machine, illisible pour l’instant : nouvel essai automatique');
    const said = async () => { const j = await r.json().catch(() => null); return typeof j?.error === 'string' ? j.error.replace(/\p{C}/gu, ' ').slice(0, 300) : ''; };
    if (r.status === 426) throw fail(await said() || 'une machine de ce compte est coupée, effacée ou en cours d’effacement, et celle-ci n’est pas reconnue : nouvel essai automatique');
    if (r.status === 403) { const j = await r.json().catch(() => ({})); r.said = typeof j.error === 'string' ? j.error.slice(0, 300) : ''; if (j.deviceKey) devKey.refused(spaceId(cfg), j.again ? 60e3 : 0);
      if (j.hardware) { hw.forget(); devKey.moved(spaceId(cfg)); throw fail('le matériel de cette machine a changé, ou ses données viennent d’une autre : elle se présente de nouveau au serveur'); }
      if (j.pending && j.admin) throw fail(`demande envoyée au propriétaire du serveur : il doit approuver cette machine. Donne-lui ce code : ${devKey.code(spaceId(cfg)) || '?'}${hw.id(cfg.url) ? ` (identifiant de cette machine : ${hw.id(cfg.url)})` : ''}`);
      if (j.ended || j.readonly) throw fail(String(j.error || 'accès terminé').slice(0, 200));
      if (j.pending) throw fail(`machine à approuver depuis une autre de tes machines (Réglages › Sécurité), qui doit y lire le code ${devKey.code(spaceId(cfg)) || '?'}. Aucune ne le peut ? Demande à l’administrateur du serveur, ou change de code (Réglages › Synchronisation)`); if (j.wiped) throw fail('cette machine a été effacée à distance : une autre de tes machines doit la réadmettre (Réglages › Sécurité)'); if (j.fromMachine) throw fail(String(j.error || 'refusé').slice(0, 200)); if (j.blocked) throw fail(j.device && j.by === 'admin' ? 'accès de cette machine refusé ou coupé par le propriétaire du serveur' : j.device ? 'accès de cette machine coupé (page Mon compte ou administrateur du serveur)' : j.by === 'compte' ? 'espace de synchro bloqué depuis la page Mon compte' : 'espace de synchro bloqué par l’administrateur'); }
    if (r.status === 404 && p === '/transcripts') throw fail('le serveur de synchro ne gère pas encore les conversations (à mettre à jour)');
    // mémoire centrale : reason « quota » (compte plein) ou rien (fiche trop grosse) ; pas « code », déjà pris
    if (r.status === 413 && p.startsWith('/memory/')) { const j = await r.json().catch(() => ({})); throw Object.assign(fail('refusé par le service mémoire (trop gros)'), { reason: j?.code === 'quota' ? 'quota' : '' }); }
    if (r.status === 413) throw fail('espace de synchro plein');
    if (!r.ok) throw fail((r.status < 500 || r.status === 507 ? r.said || await said() : '') || `serveur de synchro : HTTP ${r.status}`); // l'explication du serveur, quand il en donne une
    if (maxJson && !raw) return readJson(r, maxJson);
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  }
  const readOnlyText = () => { const d = t => new Date(t).toLocaleDateString(); const a = status.access || {}; return `accès à ce serveur terminé le ${d(a.until)} : lecture seule jusqu’au ${d(a.closes)}`; };
  async function readJson(r, max) {
    const big = () => Object.assign(new Error('réponse trop grosse'), { code: 'too-big' });
    if (Number(r.headers?.get?.('content-length')) > max) { await r.body?.cancel().catch(() => { }); throw big(); }
    const parts = [];
    let size = 0;
    if (r.body) {
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > max) { await reader.cancel().catch(() => { }); throw big(); }
        parts.push(value);
      }
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }

  // ---------------------------------------------------------------- temps réel
  // Connexion WebSocket au serveur (/live) : « changed » = une autre machine vient d'écrire (session, conversation,
  // mémoire, configuration) ; synchro complète aussitôt, sans attendre le relevé de 30 s ni la synchro en minutes.
  // Serveur sans /live (auto-hébergé, ancien) ou hors ligne : nouvel essai de plus en plus espacé (5 s à 5 min),
  // les relevés habituels continuent.
  let liveWs = null, liveId = '', liveRetry = 0, liveTimer = null, livePing = null, liveSync = null;
  function live() {
    const cfg = config(), id = cfg ? cfg.url + ' ' + cfg.key : '';
    if (id === liveId && (liveWs || liveTimer)) return;
    closeLive();
    liveId = id;
    if (!cfg || process.env.CSM_SYNC_LIVE === '0' || ctx.isWiping?.()) return;
    // première connexion : une fois la clé de cette machine connue (ou refusée par un ancien serveur)
    if (!identified(cfg)) { liveId = ''; identity(cfg).then(() => { if (config()) live(); }).catch(() => { }); return; }
    let ws;
    try {
      ws = new WebSocket(cfg.url.replace(/^http/, 'ws') + '/live', { headers: { ...baseHeaders(cfg), ...keyHeader(cfg), 'x-csm-client': CLIENT }, handshakeTimeout: 15000 });
    } catch { return retryLive(); }
    liveWs = ws;
    ws.on('open', () => {
      liveRetry = 0; status.live = true; broadcast({ t: 'sync', status: view() });
      // garde la connexion ouverte (proxys), et repère une connexion morte en silence (veille, Wi-Fi changé) : sans réponse au
      // signe précédent, elle est refaite
      let asked = false; ws.alive = true;
      livePing = setInterval(() => {
        if (asked && !ws.alive) return ws.terminate();
        asked = true; ws.alive = false; try { ws.send('ping'); } catch { }
      }, Number(process.env.CSM_SYNC_PING) || 45e3);
      livePing.unref?.();
      kick(); // changements faits pendant la coupure
      ctx.onWebRequest?.(); // demande d'accès web faite pendant la coupure
    });
    ws.on('message', m => {
      ws.alive = true;
      const t = String(m);
      if (t === 'changed' || t === 'wipe') { status.liveAt = Date.now(); kick(); } // « wipe » : la requête suivante apprend l'ordre (410) ou le blocage
      else if (t === 'webreq') ctx.onWebRequest?.(); // 3.99 : accès web demandé depuis la page Mon compte (lib/remote/host.js)
      // 3.95 : une nouvelle machine a rejoint l'espace (code de synchro saisi ailleurs) : signalée dans CSM
      else if (t.startsWith('newdev:')) {
        let d = null; try { d = JSON.parse(t.slice(7)); } catch { }
        if (d && d.dev !== machineId()) broadcast({ t: 'newdev', dev: String(d.dev || ''), name: String(d.name || '').slice(0, 80) });
      }
    });
    ws.on('close', () => {
      if (liveWs !== ws) return;
      liveWs = null; clearInterval(livePing);
      if (status.live) { status.live = false; broadcast({ t: 'sync', status: view() }); }
      retryLive();
    });
    ws.on('error', () => { });
  }
  function retryLive() {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { liveTimer = null; liveId = ''; live(); }, Math.min(5 * 60e3, 5000 * 2 ** liveRetry++));
    liveTimer.unref?.();
  }
  function closeLive() {
    clearTimeout(liveTimer); liveTimer = null; clearInterval(livePing);
    const w = liveWs; liveWs = null; status.live = false;
    try { w?.terminate(); } catch { }
  }
  // synchro bientôt (signaux rapprochés regroupés) ; si une synchro tourne déjà, une autre suit
  function kick() {
    clearTimeout(liveSync);
    liveSync = setTimeout(() => { (running || leftover || Promise.resolve()).catch(() => { }).finally(() => sync().catch(() => { })); }, 800);
    liveSync.unref?.();
  }

  let pushTimer = null;
  function schedulePush() { if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; sync().catch(() => { }); }, 1500); }

  const ITEM_MAX = 20000;
  async function push() {
    // le serveur prend 500 fiches par envoi et 20 000 caractères par fiche, et ignore le reste sans le dire : par lots, et une fiche
    // trop grosse est gardée ici et signalée (extension importée très longue)
    const size = it => JSON.stringify(it.data || {}).length, all = Object.values(state.outbox);
    status.tooBig = all.filter(it => !it.deleted && size(it) > ITEM_MAX).length;
    const items = all.filter(it => it.deleted || size(it) <= ITEM_MAX);
    for (let i = 0; i < items.length; i += 400) {
      const lot = items.slice(i, i + 400);
      await call('POST', '/sessions', { items: lot });
      for (const it of lot) if (state.outbox[it.uid]?.updatedAt === it.updatedAt) delete state.outbox[it.uid];
      status.pushed += lot.length;
      saveState();
    }
  }

  // ---------------------------------------------------------------- changements distants
  function insertRemote(it, d) {
    const found = fromPortable(d.cwd, roots(), IS_WIN);
    const cwd = found && fs.existsSync(found) ? found : home;
    const from = String(it.origin || '').slice(0, 80) || 'une autre machine';
    const note = cwd === found ? '' : ` Dossier « ${d.cwd} » introuvable ici : ouverte dans le dossier personnel (Réglages › Synchronisation › racines).`;
    const order = Math.max(0, ...[...sessions.values()].map(x => x.order || 0)) + 1;
    const s = {
      id: crypto.randomBytes(6).toString('hex'), name: d.name || path.basename(cwd) || 'session', cwd, args: d.args || '',
      claudeSessionId: null, createdAt: Date.now(), lastActivity: Date.now(), status: 'exited', message: `créée sur ${from}`,
      statusSince: Date.now(), pty: null, order, wantRun: false, named: !!d.named,
      syncId: it.uid, origin: from, syncCwd: d.cwd || '',
      buf: `\x1b[90m[Kalyxo] Session synchronisée depuis « ${from} ». « Reprendre » ${txOn() ? 'continue sa conversation' : 'ouvre une nouvelle conversation'} dans ${cwd}.${note}\x1b[0m\r\n`,
    };
    for (const k of ['group', 'pinned', 'color', 'remote', 'type', 'paused', 'noSleep', 'liveOn', 'sharedOn', 'awayOn']) if (d[k] !== undefined) s[k] = d[k];
    if (s.paused) s.message = `en pause sur ${from}`;
    sessions.set(s.id, s);
    return s;
  }

  // Fermée sur une autre machine alors qu'elle tourne ici : retirée aussi, sans couper Claude au milieu d'une
  // réponse (attente de la fin du tour, 15 min au plus). Avant 3.76, elle restait ouverte ici et était renvoyée
  // aux autres machines, où elle réapparaissait.
  const CLOSE_WAIT_MS = Number(process.env.CSM_CLOSE_WAIT_MS) || 15 * 60e3;
  function closeElsewhere(s) {
    if (s.closedElsewhere) return;
    s.closedElsewhere = Date.now();
    const done = () => {
      if (!sessions.has(s.id)) return;
      s.wantRun = false; ctx.killSession?.(s); sessions.delete(s.id);
      applying = true; try { persist(); } finally { applying = false; }
      broadcast({ t: 'removed', id: s.id }); ctx.emit?.('removed', s);
    };
    const tick = () => {
      if (!sessions.has(s.id)) return;
      if (s.status !== 'working' || Date.now() - s.closedElsewhere > CLOSE_WAIT_MS) return done();
      setTimeout(tick, 2000).unref?.();
    };
    if (s.status === 'working') ctx.appendNote?.(s, 'Fermée sur une autre machine : retirée d’ici à la fin de cette réponse.');
    tick();
  }

  function apply(it) {
    if (isDoc(it.uid)) return applyDoc(it);
    if (state.alias?.[it.uid]) return false; // identité abandonnée à la fusion d'un doublon (mergeTwins)
    const k = state.known[it.uid];
    if (k && k.updatedAt >= it.updatedAt) return false; // déjà vu, ou modification locale plus récente en attente
    const local = bySyncId(it.uid);
    if (it.deleted) {
      state.known[it.uid] = { deleted: true, updatedAt: it.updatedAt };
      if (local && local.pty) { // 3.76 : encore ouverte ici, fermée ici aussi (à la fin de la réponse en cours)
        delete state.outbox[it.uid];
        if (state.detached?.[it.uid]) delete state.detached[it.uid];
        closeElsewhere(local);
        return false;
      }
      delete state.outbox[it.uid];
      if (state.detached?.[it.uid]) delete state.detached[it.uid]; // supprimée partout : plus rien à garder
      if (local) { sessions.delete(local.id); broadcast({ t: 'removed', id: local.id }); return true; }
      return false;
    }
    // seules les lignes chiffrées par une machine du compte sont appliquées ; une autre, si la session est ici, est remplacée
    // par la nôtre, chiffrée
    let d;
    if (!it.data?.e) { if (local) { state.known[it.uid] = { fp: '', updatedAt: it.updatedAt }; if (!scanTimer) scanTimer = setTimeout(scan, 300); } return false; }
    try { d = openJson(config().key, it.data, metaAad(it.uid, it.updatedAt)); } catch { return false; }
    d = cleanMeta(d);
    let s = local;
    // fermée ici (Fermer) : elle continue de vivre sur les autres machines, on ne la remet pas dans la liste d'ici…
    // sauf si elle y a été reprise depuis (plus en pause, changement postérieur à la fermeture) : elle revient,
    // avec sa conversation. Avant, une carte fermée ici restait invisible pour toujours, même renommée et
    // utilisée tous les jours sur l'autre machine (une « UTV » du PC jamais vue sur le Mac).
    const closedAt = state.detached?.[it.uid];
    if (!s && closedAt && !d.paused && it.updatedAt > closedAt) delete state.detached[it.uid];
    else if (!s && closedAt) { state.known[it.uid] = { fp: '', updatedAt: it.updatedAt }; delete state.outbox[it.uid]; return false; }
    if (!s) s = insertRemote(it, d);
    else {
      const renamed = !!d.name && d.name !== s.name;
      const argsBefore = safeArgs(s.args);
      if (renamed) s.titleFor = null; // nom repris dans la conversation (claude --resume)
      for (const f of SYNCED) {
        if (f === 'name' && !d.name) continue;
        // arguments : on garde ceux d'ici qui ne se synchronisent pas (ex. bypassPermissions) si le reste est identique
        if (f === 'args' && safeArgs(s.args) === (d.args || '')) continue;
        s[f] = d[f] ?? (f === 'args' ? '' : f === 'named' || f === 'pinned' || f === 'remote' ? false : undefined);
        // en pause sur une autre machine : affichée « en pause » ici aussi (si elle ne tourne pas ici)
        if (f === 'paused' && !s.pty) s.message = s.paused ? 'en pause' : s.message === 'en pause' ? 'arrêtée' : s.message;
      }
      if (d.cwd) s.syncCwd = d.cwd;
      if (renamed) ctx.liveRename?.(s); // ouverte ici : renommée aussitôt pour Claude Code (/rename)
      if (safeArgs(s.args) !== argsBefore) ctx.relaunchForArgs?.(s); // modèle, mode ou effort changé ailleurs
    }
    // ouverte ici alors que la fiche reçue ne dit « ouverte » nulle part : la différence repart (jamais si une autre machine
    // l'annonce déjà : les deux se répondraient sans fin)
    const mine = payload(s), seen = cleanMeta({ ...mine, liveOn: d.liveOn ? mine.liveOn : undefined, sharedOn: d.sharedOn ? mine.sharedOn : undefined, awayOn: d.awayOn ? mine.awayOn : undefined });
    state.known[it.uid] = { fp: fp(seen), core: core(mine), updatedAt: it.updatedAt };
    delete state.outbox[it.uid];
    if (fp(seen) !== fp(mine) && !scanTimer) scanTimer = setTimeout(scan, 300);
    broadcast({ t: 'session', s: publicView(s) });
    return true;
  }

  async function pull() {
    let changed = false, back = null; // back : uid → date chez le serveur, quand tout est relu
    for (let page = 0; page < 20; page++) {
      const r = await call('GET', `/sessions?since=${state.cursor}`);
      // le serveur est revenu en arrière (base restaurée) : tout est relu, et ce qu'il n'a plus repart d'ici
      if (!back && Number.isFinite(r.rev) && r.rev < state.cursor) { back = new Map(); state.cursor = 0; continue; }
      status.access = r.access?.until > 0 ? { until: Number(r.access.until), closes: Number(r.access.closes) || 0, readonly: r.access.readonly === true, plan: String(r.access.plan || '').slice(0, 40) } : null; // compte à durée (serveur privé)
      for (const it of r.items || []) {
        // un élément illisible ou inattendu n'arrête pas les suivants
        try { if (apply(it)) changed = true; } catch (e) { console.error(`synchro : ${it?.uid} ignoré (${e.message})`); }
        back?.set(it.uid, it.updatedAt);
        state.cursor = Math.max(state.cursor, it.rev || 0);
      }
      status.pulled += (r.items || []).length;
      if (!r.items?.length || state.cursor >= r.rev) break;
    }
    if (back) for (const [uid, k] of Object.entries(state.known)) {
      if (k.ignored || (back.get(uid) ?? -1) >= k.updatedAt) continue;
      // à la date d'origine : ne passe pas devant un changement plus récent d'une autre machine, pas encore renvoyé
      if (!k.deleted) { k.fp = null; k.resend = true; } else if (back.has(uid)) state.outbox[uid] = { uid, data: {}, updatedAt: k.updatedAt, deleted: true, origin: machine() };
    }
    if (changed) { applying = true; try { persist(); } finally { applying = false; } }
    state.docsPulled = true;
    saveState();
  }

  // ---------------------------------------------------------------- conversations (#27, chiffrées)
  // Le transcript (~/.claude/projects/…/<id>.jsonl) est compressé puis chiffré (AES-256-GCM, clé dérivée du
  // code de synchro) avant l'envoi : le serveur ne voit que des octets opaques. Découpé en morceaux de 1 Mo.
  // Version = HMAC du contenu : même conversation sur deux machines = même version, rien à transférer.
  // La plus récente gagne ; une session ouverte ici n'est jamais écrasée.
  const txOn = () => settings().syncTranscripts !== false;
  // Dossier où Claude Code cherche les conversations d'un dossier de travail.
  // (Claude Code part du chemin réel : /var → /private/var sur macOS.)
  const projectFile = (cwd, cid) => {
    let real = cwd; try { real = fs.realpathSync(cwd); } catch { }
    return path.join(home, '.claude', 'projects', real.replace(/[^a-zA-Z0-9]/g, '-'), `${cid}.jsonl`);
  };

  async function upload(cfg, s, file, st, R) {
    // déjà trop grosse à cette taille : inutile de la relire et de la recompresser à chaque synchro
    const T = state.tx[s.syncId];
    if (T?.tooBig && T.cid === s.claudeSessionId && st.size >= T.size) return;
    if (st.size > MAX_RAW) { state.tx[s.syncId] = { cid: s.claudeSessionId, ver: null, size: st.size, mtime: st.mtimeMs, at: Date.now(), tooBig: true }; return; }
    // lue en flux, bornée à la taille relevée (Claude peut écrire pendant l'envoi : la suite partira au tour suivant)
    const ver = await fileVersion(cfg.key, file, st.size);
    const rec = { cid: s.claudeSessionId, ver, size: st.size, mtime: st.mtimeMs, at: Date.now() };
    if (R && R.ver === ver) { state.tx[s.syncId] = rec; return; } // identique des deux côtés
    // suite de la version reçue (rien n'a changé ailleurs depuis) : datée après elle, même si l'horloge d'ici
    // retarde sur celle de la machine qui l'a envoyée (sinon le serveur la refusait comme plus ancienne)
    const after = R && T?.ver === R.ver;
    let updatedAt = Math.max(Math.round(st.mtimeMs), after ? soon((R.updatedAt || 0) + 1) : 0);
    // seulement des lignes techniques depuis (relance, arrêt) : datée juste après la version reçue (ou au dernier
    // envoi d'ici s'il est plus ancien), jamais à l'heure de la relance — de vrais messages écrits entre-temps sur
    // une autre machine, pas encore envoyés, gardent la priorité
    if (after && T.cid === s.claudeSessionId && !(await realChangeSince(file, st, T, s.claudeSessionId))) {
      updatedAt = Math.max(R.updatedAt || 0, Math.min(soon((R.updatedAt || 0) + 1), Math.round(T.at || Infinity)));
    }
    const sealed = await sealFileParts(cfg.key, file, st.size, txAad(s.syncId, s.claudeSessionId, ver, updatedAt), CHUNK, MAX_CHUNKS * CHUNK, brotliOk());
    if (!sealed) { state.tx[s.syncId] = { ...rec, ver: null, tooBig: true }; return; }
    if (sealed.ver !== ver) return; // réécrite entre les deux lectures : renvoyée au prochain tour
    const chunks = sealed.parts.length;
    await pool(chunks, n => call('PUT', `/transcripts/${s.syncId}/${ver}/${n}`, sealed.parts[n]), 2); // 2 à la fois : moins de mémoire pendant un renvoi complet
    const res = await call('PUT', `/transcripts/${s.syncId}`, { cid: s.claudeSessionId, ver, chunks, size: sealed.size, updatedAt, origin: machine() });
    // refusée (une autre machine a envoyé une version plus récente entre-temps) : pas marquée envoyée, le tour
    // suivant voit le conflit et copie la version d'ici avant de la remplacer
    if (res && res.applied === false) return;
    state.tx[s.syncId] = rec;
    status.txUp++;
  }

  // Copies des conversations remplacées (DATA/transcript-backup/<date>/<heure>-[machine-]<conversation>.jsonl).
  // Jamais deux fois la même version d'une conversation, au plus BACKUP_KEEP par conversation, 30 jours, et
  // BACKUP_MAX en tout (la copie la plus récente de chaque conversation est toujours gardée). Sans ces limites, une
  // conversation qui ne pouvait plus partir (trop grosse) était recopiée en entier à chaque synchro : 50 Go en 3 jours.
  const BACKUP = path.join(DATA, 'transcript-backup');
  const BACKUP_KEEP = 3, BACKUP_MAX = Number(process.env.CSM_BACKUP_MAX) || 1024 ** 3;
  // identifiant de la conversation (fin du nom : <heure>-[machine-]<conversation>.jsonl)
  const backupCid = name => (name.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i) || name.match(/^\d{6}-(?:.+-)?([\w]{8,64})\.jsonl$/) || [])[1] || name;
  function backupFiles() {
    const out = [];
    let days = []; try { days = fs.readdirSync(BACKUP); } catch { return out; }
    for (const d of days) {
      const dir = path.join(BACKUP, d);
      let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (!n.endsWith('.jsonl')) continue;
        try { const st = fs.statSync(path.join(dir, n)); out.push({ p: path.join(dir, n), cid: backupCid(n), size: st.size, mtime: st.mtimeMs }); } catch { }
      }
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  }
  function pruneBackups() {
    const all = backupFiles(), seen = new Map(), keep = [];
    for (const f of all) {
      const n = (seen.get(f.cid) || 0) + 1; seen.set(f.cid, n);
      const newest = n === 1;
      if (!newest && (n > BACKUP_KEEP || Date.now() - f.mtime > 30 * 86400e3)) { fs.rmSync(f.p, { force: true }); continue; }
      keep.push({ ...f, newest });
    }
    // plafond total : les plus anciennes d'abord, jamais la plus récente d'une conversation
    let total = keep.reduce((n, f) => n + f.size, 0);
    for (const f of [...keep].reverse()) {
      if (total <= BACKUP_MAX) break;
      if (f.newest) continue;
      fs.rmSync(f.p, { force: true }); total -= f.size;
    }
    try { for (const d of fs.readdirSync(BACKUP)) { const dir = path.join(BACKUP, d); if (!fs.readdirSync(dir).length) fs.rmdirSync(dir); } } catch { }
  }
  async function sameFile(a, b) {
    const hash = async f => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(f)) h.update(c); return h.digest('hex'); };
    return (await hash(a)) === (await hash(b));
  }
  // garde `src` en copie (move : déplacé au lieu de copié), sauf si la dernière copie de cette conversation est identique
  async function keepBackup(src, label, move) {
    try {
      const cid = backupCid(path.basename(src).replace(/\.csm-dl$/, '')), size = fs.statSync(src).size;
      const last = backupFiles().find(f => f.cid === cid);
      if (last && last.size === size && await sameFile(last.p, src)) { if (move) fs.rmSync(src, { force: true }); return false; }
      const day = new Date().toISOString().slice(0, 10), dir = path.join(BACKUP, day);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const dest = path.join(dir, `${new Date().toISOString().slice(11, 19).replace(/:/g, '')}-${label ? label + '-' : ''}${cid}.jsonl`);
      if (move) fs.renameSync(src, dest); else fs.copyFileSync(src, dest);
      return true;
    } finally { pruneBackups(); }
  }
  setTimeout(() => { try { pruneBackups(); } catch { } }, Number(process.env.CSM_BACKUP_PRUNE_DELAY) || 5000).unref?.(); // copies accumulées par les versions précédentes
  // version d'une autre machine, déchiffrée et vérifiée, écrite dans `dest` (fichier temporaire puis renommage :
  // rien n'est remplacé si elle est incomplète)
  // morceaux d'une version listée par le serveur ; null si l'un manque (404 : version remplacée par une autre machine
  // pendant la lecture, ou retirée) : l'élément est repris au prochain tour au lieu d'arrêter toute la réception
  async function remoteParts(uid, R) {
    const parts = [];
    for (let n = 0; n < R.chunks; n++) {
      try { parts.push(await call('GET', `/transcripts/${uid}/${R.ver}/${n}`, undefined, true)); } catch (e) { if (e.status === 404) return null; throw e; }
    }
    return parts;
  }
  async function fetchRemoteTo(cfg, s, R, dest) {
    // identifiants venus du serveur : vérifiés avant tout usage (le cid devient un nom de fichier)
    if (!/^[\w-]{1,64}$/.test(String(R.cid)) || !/^[0-9a-f]{32}$/.test(String(R.ver)) || !(Number.isInteger(R.chunks) && R.chunks >= 1 && R.chunks <= MAX_CHUNKS)) {
      throw new Error('conversation reçue incomplète');
    }
    const parts = await pool(R.chunks, n => call('GET', `/transcripts/${s.syncId}/${R.ver}/${n}`, undefined, true));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = dest + '.csm-dl';
    try {
      if (await openPartsTo(cfg.key, parts, txAad(s.syncId, R.cid, R.ver, R.updatedAt), tmp, 512 * 1024 * 1024) !== R.ver) throw new Error('version');
      fs.renameSync(tmp, dest);
    } catch { fs.rmSync(tmp, { force: true }); throw new Error('conversation reçue incomplète'); }
  }
  // Nouveaux messages ici depuis la dernière synchro ? Une relance (reprise, arrêt) ajoute seulement des lignes
  // techniques (titre, mode, coût…) : ce n'est pas un travail à faire passer avant celui d'une autre machine.
  async function realChangeSince(file, st, T, cid) {
    if (!T || T.cid !== cid || !T.size || st.size < T.size) return true;
    if (st.size - T.size > 64 * 1024 * 1024) return true;
    const fh = await fs.promises.open(file, 'r');
    try {
      const buf = Buffer.alloc(st.size - T.size);
      await fh.read(buf, 0, buf.length, T.size);
      return buf.toString('utf8').split('\n').some(l => {
        if (!l.includes('"user"') && !l.includes('"assistant"')) return false;
        try { const o = JSON.parse(l); return o.type === 'user' || o.type === 'assistant'; } catch { return false; }
      });
    } finally { await fh.close(); }
  }
  async function download(cfg, s, R, { live = false } = {}) {
    const targets = [...new Set([projectFile(s.cwd, R.cid), ctx.transcriptPath(R.cid)].filter(Boolean))];
    const got = path.join(DATA, `transcript-${s.syncId}.csm-in`);
    await fetchRemoteTo(cfg, s, R, got); // reçue entière et vérifiée avant de toucher aux fichiers d'ici
    ctx.touchSession?.(s, rAt(R)); // utilisée ailleurs à cette date (lib/lastuse.js)
    let st;
    const T = state.tx[s.syncId], files = {};
    // état laissé ici par la dernière synchro, pour chaque fichier (une conversation peut être à deux endroits :
    // seul le dernier était retenu, et l'autre était recopié en sauvegarde à chaque téléchargement)
    const syncedHere = (f, cur) => (T?.files?.[f] ? T.files[f][0] === cur.size && T.files[f][1] === cur.mtimeMs : !!T && T.size === cur.size && T.mtime === cur.mtimeMs);
    try {
      // conversation qui a aussi avancé ici sans être partie (machine éteinte ou hors ligne) : copiée avant d'être
      // remplacée par la version la plus récente (DATA/transcript-backup)
      for (const f of targets) {
        try {
          const cur = fs.statSync(f);
          if (!syncedHere(f, cur)) await keepBackup(f, '', false);
        } catch { }
      }
      // session démarrée pendant le téléchargement : on ne touche plus à sa conversation (rien d'enregistré,
      // le prochain tour verra les deux versions)
      if (s.pty && !live) return;
      for (const f of targets) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.copyFileSync(got, f + '.csm-tmp'); fs.renameSync(f + '.csm-tmp', f);
        const now = fs.statSync(f); files[f] = [now.size, now.mtimeMs];
        if (!st || f === ctx.transcriptPath(R.cid)) st = now; // celui que la synchro relira
      }
    } finally { fs.rmSync(got, { force: true }); }
    state.tx[s.syncId] = { cid: R.cid, ver: R.ver, size: st.size, mtime: st.mtimeMs, at: Date.now(), files };
    if (s.claudeSessionId !== R.cid) {
      s.claudeSessionId = R.cid;
      applying = true; try { persist(); } finally { applying = false; }
      broadcast({ t: 'session', s: publicView(s) });
    }
    status.txDown++;
  }

  // Une session : envoie si modifiée ici, télécharge si modifiée ailleurs (et arrêtée ici).
  async function reconcile(cfg, s, R, force) {
    let T = state.tx[s.syncId];
    const file = s.claudeSessionId && ctx.transcriptPath(s.claudeSessionId);
    let st = null; try { st = file && fs.statSync(file); } catch { }
    // envoyée un jour, absente du serveur maintenant (effacée : suppression ailleurs alors qu'elle était ouverte
    // ici, ménage du serveur) : renvoyée
    if (!R && T?.ver && st) { delete state.tx[s.syncId]; T = undefined; }
    let localChanged = !!st && !(T && T.cid === s.claudeSessionId && T.size === st.size && T.mtime === st.mtimeMs);
    const remoteChanged = !!R && !(T && T.ver === R.ver);
    const rat = rAt(R);
    // les deux ont changé : des lignes techniques ici (relance) ne l'emportent jamais sur l'autre machine ; de vrais
    // messages des deux côtés : la plus récente gagne, et l'autre version est d'abord copiée (transcript-backup)
    if (localChanged && remoteChanged && T?.ver && !s.pty && !(await realChangeSince(file, st, T, s.claudeSessionId))) localChanged = false;
    // (pas pour sa propre version encore sur le serveur, ni pour une conversation trop grosse pour partir d'ici :
    // rien ne la remplacerait, et elle était recopiée à chaque synchro)
    // (une seule fois par version distante : backedVer, sinon retéléchargée à chaque tour tant que l'envoi échoue)
    else if (localChanged && remoteChanged && st.mtimeMs >= rat && R.origin !== machine() && !T?.tooBig && T?.backedVer !== R.ver) {
      try {
        fs.mkdirSync(BACKUP, { recursive: true, mode: 0o700 });
        const tmp = path.join(BACKUP, `${R.cid}.jsonl.csm-dl`);
        await fetchRemoteTo(cfg, s, R, tmp);
        await keepBackup(tmp, String(R.origin || 'autre').replace(/[^\w.-]/g, '_'), true);
        status.lastConflict = { name: s.name, from: R.origin || '', at: Date.now() };
        state.tx[s.syncId] = { ...(state.tx[s.syncId] || {}), backedVer: R.ver };
      } catch (e) {
        // copie impossible (disque plein, version remplacée, réseau) : la conversation de l'autre machine n'est pas remplacée sans
        // copie, nouvel essai au tour suivant. Version illisible pour tout le monde : la nôtre la remplace
        if (e.syscall || e.status || stale()) throw e;
      }
    }
    // session qui tourne ici sur la conversation reçue de l'autre machine : sa relance n'ajoute que des lignes
    // techniques, qui ne repartent pas (sinon l'autre machine la recevait, se relançait à son tour, et ainsi de suite)
    if (localChanged && !remoteChanged && s.pty && T?.ver && !(await realChangeSince(file, st, T, s.claudeSessionId))) return;
    if (localChanged && (!remoteChanged || st.mtimeMs >= rat)) {
      // pendant que Claude écrit : au plus un envoi toutes les 2 minutes (10 pour une longue conversation)
      if (!force && s.status === 'working' && T && Date.now() - T.at < (st.size > 20 * 1024 * 1024 ? 600000 : 120000)) return;
      await upload(cfg, s, file, st, R);
    } else if (remoteChanged && !s.pty && !(T?.tooBig && st && st.mtimeMs >= rat)) await download(cfg, s, R);
    // Session lancée ici sur une conversation NEUVE et vide (aucun message : pas de fichier), alors que l'autre machine
    // a la vraie conversation (relancée avant la fin de son téléchargement, ou conversation pas encore reçue) : elle
    // restait bloquée sur l'écran d'accueil, le téléchargement étant sauté tant qu'elle tourne. Rien à perdre ici :
    // la conversation reçue est écrite (autre fichier que celle qui tourne), puis la session est relancée dessus.
    else if (remoteChanged && s.pty && !st && R.cid && R.cid !== s.claudeSessionId && s.status !== 'working' && !s.queue?.length) {
      await download(cfg, s, R, { live: true });
      if (s.claudeSessionId === R.cid) ctx.restartSession?.(s).catch(e => console.error('[synchro] reprise de la conversation reçue', s.name, e.message));
    }
    // Session ouverte ici et au repos, sur la même conversation que l'autre machine, qui l'a fait avancer depuis :
    // la suite n'arrivait jamais (téléchargement sauté tant qu'elle tourne). Reçue puis session relancée dessus ;
    // ce qui aurait été écrit ici sans partir est d'abord copié (transcript-backup).
    else if (remoteChanged && s.pty && st && R.cid === s.claudeSessionId && R.origin !== machine() && rat > st.mtimeMs
      && s.status === 'idle' && !s.queue?.length && !s.quotaWait && !(s.bgShells > 0) && !T?.tooBig) {
      await download(cfg, s, R, { live: true });
      ctx.restartSession?.(s).catch(e => console.error('[synchro] reprise de la suite reçue', s.name, e.message));
    }
  }
  // Une session à la fois : le tour de synchro et « Reprendre » ne la traitent jamais en même temps.
  const locks = new Map();
  function locked(uid, fn) {
    const p = (locks.get(uid) || Promise.resolve()).then(fn);
    const tail = p.catch(() => { }).finally(() => { if (locks.get(uid) === tail) locks.delete(uid); });
    locks.set(uid, tail);
    return p;
  }
  // Échecs durables (espace plein, trop de requêtes, serveur plein) : nouvel essai de plus en plus espacé
  // (2 min, 4, 8… 6 h au plus) au lieu de tout renvoyer à chaque tour.
  const DURABLE = [413, 429, 507];
  const waiting = T => !!T?.failedAt && Date.now() - T.failedAt < Math.min(6 * 3600e3, 120e3 * 2 ** Math.max(0, (T.fails || 1) - 1));
  function failed(uid, e) {
    if (!DURABLE.includes(e?.status)) return;
    const T = state.tx[uid] || {};
    state.tx[uid] = { ...T, failedAt: Date.now(), fails: (T.fails || 0) + 1, error: String(e.message).slice(0, 200) };
  }

  // Liste lue une seule fois par synchro (conversations, mémoires et configuration de Claude la partagent :
  // chaque partie ne touche que ses propres uid) ; hors synchro (« Reprendre »), relue à chaque fois.
  let cycleList = null;
  const fetchList = async () => {
    const r = await call('GET', '/transcripts');
    storeEpoch(r.epoch);
    return new Map((r.items || []).map(x => [x.uid, x]));
  };
  // Époque du stockage du serveur : elle change quand le serveur repart de zéro (changement de stockage, 3.84.3).
  // Ce qu'on croyait déjà envoyé n'y est plus : conversations, configuration de Claude, mémoires et coffre sont
  // oubliés comme « envoyés » et repartent tous au tour suivant. Rien n'est effacé ici.
  function storeEpoch(epoch) {
    if (typeof epoch !== 'string' || !epoch || state.storeEpoch === epoch) return;
    const first = state.storeEpoch === undefined && !Object.keys(state.tx || {}).length;
    state.storeEpoch = epoch;
    if (!first) {
      state.tx = {};
      state.cf = { files: {}, got: {}, paths: {}, at: {} };
      for (const k of ['nm', 'ob', 'sec', 'msv']) state[k] = { got: {}, put: {} };
      if (state.fs) state.fs = { got: {}, put: {}, local: state.fs.local || {} }; // dossier partagé : tout repart
      if (state.mem) { state.mem.wm = {}; state.mem.applied = {}; }
      console.error(`synchro : nouveau stockage côté serveur (${epoch}), tout est renvoyé`);
    }
    saveState();
  }
  const remoteTranscripts = () => cycleList || (running ? (cycleList = fetchList().catch(e => { cycleList = null; throw e; })) : fetchList());
  async function syncTranscripts() {
    const cfg = config();
    if (!cfg || !txOn()) return;
    const remote = await remoteTranscripts();
    // progression enregistrée au fil de l'eau (au plus toutes les 5 s) : un arrêt brutal pendant un renvoi complet ne
    // fait plus tout relire et rehacher au démarrage suivant ; courte pause après une conversation qui a demandé du
    // travail (serveur réactif), jamais pour celles déjà à jour et jamais comptée dans la tranche de l'étape
    let savedAt = Date.now(), busy = false;
    for (const s of [...sessions.values()]) {
      if (busy) {
        busy = false;
        const t = Date.now();
        await new Promise(r => setTimeout(r, 20));
        if (sliceStart) sliceStart += Date.now() - t;
      }
      if (sliceOver()) break; // suite au tour suivant
      if (Date.now() - savedAt > 5000) { saveState(); savedAt = Date.now(); }
      if (!s.syncId || s.onServer?.born) continue; // retour du serveur pas fini : copie incomplète
      if (waiting(state.tx[s.syncId])) { status.lastError = 'conversations : ' + state.tx[s.syncId].error; continue; } // toujours visible
      // une conversation en échec (introuvable, illisible) n'empêche pas les suivantes
      const t0 = Date.now();
      try { await locked(s.syncId, () => reconcile(cfg, s, remote.get(s.syncId))); busy = Date.now() - t0 > 5; } catch (e) {
        if (stale()) throw e;
        // 404 : version remplacée par une autre machine pendant la lecture (renvoi en cours) : relue au tour suivant,
        // sans attente ni message d'erreur
        if (e.status === 404) { behind = true; continue; }
        failed(s.syncId, e);
        if (!/conversation reçue/.test(e.message)) status.lastError = 'conversations : ' + e.message;
      }
    }
    saveState();
    if (!sliceOver() && Date.now() - shellsAt >= (Number(process.env.CSM_SHELLS_EVERY) || 10 * 60e3)) { shellsAt = Date.now(); shells = await findShells(remote); }
  }
  // Session vide restée à côté de la vraie (même nom, autre machine : lib/twins.js) : seulement signalée (view, barre latérale).
  // Jamais retirée sans l'utilisateur : ce qu'une autre machine hors ligne n'a pas encore envoyé est inconnu ici
  let shells = [], shellsAt = 0;
  const shellShared = s => !!s.sharedOn || !!ctx.salonsOf?.(s.id)?.length || !!ctx.scheduledFor?.(s.id);
  const findShells = remote => planShells([...sessions.values()], {
    filesOf: s => [projectFile(s.cwd, s.claudeSessionId), ctx.transcriptPath(s.claudeSessionId)],
    shared: shellShared,
    settled: s => { const T = state.tx[s.syncId], R = remote.get(s.syncId); return !!R?.ver && R.cid === s.claudeSessionId && T?.ver === R.ver; },
  });
  const shellsView = () => shells.filter(x => sessions.has(x.shell.id) && sessions.has(x.twin.id)).map(x => ({ id: x.shell.id, name: x.shell.name, origin: x.shell.origin, twin: x.twin.id, twinOrigin: x.twin.origin }));
  // l'utilisateur a confirmé : tout est revérifié avec la liste du serveur relue à l'instant
  route('POST', /^\/api\/sync\/shells\/(\w+)\/remove$/, async ({ res, m }) => {
    if (!config()) return json(res, 409, { error: 'synchronisation désactivée' });
    const s = sessions.get(m[1]), cid = s?.claudeSessionId;
    // verrou de la conversation : aucun tour de synchro ne la télécharge pendant la vérification
    const removed = !!s?.syncId && await locked(s.syncId, async () => {
      shells = await findShells(await fetchList());
      // rejoué sans attente juste avant le retrait : elle a pu être reprise ou recevoir une demande pendant les lectures
      if (!shells.some(x => x.shell === s) || !sessions.has(s.id) || s.claudeSessionId !== cid || shellShared(s) || !shellIdle(s, Date.now())) return false;
      s.wantRun = false; sessions.delete(s.id); persist(); // la synchro publie le retrait ; le fichier de la conversation reste
      return true;
    });
    if (!removed) return json(res, 409, { error: 'Cette session n’est plus vide ou est utilisée : elle est gardée.' });
    broadcast({ t: 'removed', id: s.id }); ctx.emit?.('removed', s);
    json(res, 200, {});
    broadcast({ t: 'sync', status: view() });
  });
  // ---------------------------------------------------------------- mémoire claude-mem (lib/memsync.js)
  const usesMem = () => settings().memoryEngine === 'claude-mem';
  const memOn = () => usesMem() && settings().syncSessionMemory !== false;
  // claude-mem choisi comme moteur de mémoire mais absent : installation automatique, en arrière-plan
  status.memInstall = '';
  let installing = null, installAt = 0;
  function ensureClaudeMem() {
    if (!usesMem() || installing || memsync.pluginRoot() || process.env.CSM_NO_PLUGIN_INSTALL) return installing;
    installAt = Date.now();
    status.memInstall = 'installing'; broadcast({ t: 'sync', status: view() });
    installing = memsync.install(ctx.CLAUDE)
      .then(() => { status.memInstall = 'installed'; })
      .catch(e => { status.memInstall = 'error: ' + e.message; console.error('claude-mem : ' + e.message); })
      .finally(() => { installing = null; broadcast({ t: 'sync', status: view() }); });
    return installing;
  }
  ctx.memoryEngineChanged = ensureClaudeMem;
  setTimeout(ensureClaudeMem, 3000).unref?.();
  const memState = () => {
    const m = state.mem || (state.mem = {});
    if (m.dev !== machineId()) m.dev = machineId();
    m.wm = m.wm || {}; m.applied = m.applied || {}; m.seq = m.seq || 0;
    return m;
  };
  const memAad = (uid, ver, updatedAt) => `m|${uid}|${ver}|${updatedAt}`;
  // variables des sessions lancées par l'application : leur mémoire claude-mem = l'espace synchronisé
  ctx.memEnv = () => {
    if (!config() || !memOn()) return {};
    try { return memsync.prepare(DATA); } catch { return {}; }
  };
  async function syncMemory() {
    const cfg = config();
    if (!cfg || !memOn()) { status.memAvailable = null; return; }
    await memsync.ensureDb(DATA, memsync.prepare(DATA));
    let M;
    try { M = memsync.open(DATA); } catch (e) {
      // base créée par un claude-mem trop ancien : mise à jour et migration automatiques (au plus toutes les 6 h)
      const m = memState();
      if (e.code !== 'CLAUDE_MEM_OLD' || Date.now() - (m.repairAt || 0) < 6 * 3600e3) throw e;
      m.repairAt = Date.now(); saveState();
      const say = msg => { status.lastError = 'mémoire : ' + msg; broadcast({ t: 'sync', status: view() }); };
      await memsync.repair(DATA, ctx.CLAUDE, say);
      M = memsync.open(DATA);
      status.lastError = '';
    }
    status.memAvailable = !!M;
    if (!M) return;
    try {
      const m = memState(), remote = await remoteTranscripts(), mine = memsync.PREFIX + m.dev + '-';
      // d'abord recevoir : une machine qui rejoint l'espace charge la mémoire des autres tout de suite
      for (const [uid, R] of remote) {
        if (sliceOver()) break;
        if (!uid.startsWith(memsync.PREFIX) || uid.startsWith(mine) || m.applied[uid] === R.ver) continue;
        const dev = uid.slice(memsync.PREFIX.length).split('-')[0];
        if (!/^[0-9a-f]{12}$/.test(dev) || !/^[0-9a-f]{32}$/.test(String(R.ver)) || !(Number.isInteger(R.chunks) && R.chunks >= 1 && R.chunks <= MAX_CHUNKS)) continue;
        const parts = await remoteParts(uid, R);
        if (!parts) continue; // version remplacée ou retirée entre-temps : les autres passent quand même
        let raw;
        try { raw = await unsealAsync(cfg.key, Buffer.concat(parts), memAad(uid, R.ver, R.updatedAt)); } catch { continue; }
        if (txVersion(cfg.key, raw) !== R.ver) continue;
        let b; try { b = JSON.parse(raw.toString('utf8')); } catch { continue; }
        if (!b || b.v !== 1 || b.dev !== dev) continue;
        status.memDown += memsync.importBatch(M, dev, b);
        m.applied[uid] = R.ver;
        saveState();
      }
      // puis envoyer ce qui est né ici depuis le dernier lot
      for (let i = 0; i < memsync.MAX_BATCHES; i++) {
        const { batch, next, count } = memsync.exportBatch(M, m.wm);
        if (!count) break;
        const uid = `${memsync.PREFIX}${m.dev}-${m.seq + 1}`;
        const raw = Buffer.from(JSON.stringify({ v: 1, dev: m.dev, ...batch })), ver = txVersion(cfg.key, raw), updatedAt = Date.now();
        const blob = await sealAsync(cfg.key, raw, memAad(uid, ver, updatedAt));
        const chunks = Math.ceil(blob.length / CHUNK) || 1;
        if (chunks > MAX_CHUNKS) throw new Error('lot trop gros');
        for (let n = 0; n < chunks; n++) await call('PUT', `/transcripts/${uid}/${ver}/${n}`, blob.subarray(n * CHUNK, (n + 1) * CHUNK));
        await call('PUT', `/transcripts/${uid}`, { cid: 'claude-mem', ver, chunks, size: blob.length, updatedAt, origin: machine() });
        m.seq++; m.wm = next; m.applied[uid] = ver;
        status.memUp += count;
        saveState();
      }
    } finally { M.db.close(); }
  }

  // ---------------------------------------------------------------- mémoire native (lib/memory.js)
  // Une fiche par session, uid « nm-<id de la conversation> » : la plus récente (champ updated) gagne.
  // got[uid] = dernière version reçue, put[uid] = version de la fiche locale déjà envoyée (ou reçue).
  const NM = 'nm-';
  const nmOn = () => !!ctx.memory && ctx.memory.on() && settings().syncSessionMemory !== false;
  const nmAad = (uid, ver, updatedAt) => `n|${uid}|${ver}|${updatedAt}`;
  async function syncNativeMemory() {
    const cfg = config();
    if (!cfg || !nmOn()) return;
    const st = state.nm || (state.nm = { got: {}, put: {} });
    const mem = ctx.memory, remote = await remoteTranscripts();
    const local = e => Buffer.from(JSON.stringify(mem.shared(e)));
    for (const [uid, R] of remote) {
      if (sliceOver()) break;
      if (!uid.startsWith(NM) || st.got[uid] === R.ver || st.put[uid] === R.ver) continue;
      if (!/^[0-9a-f]{32}$/.test(String(R.ver)) || !(Number.isInteger(R.chunks) && R.chunks >= 1 && R.chunks <= 4)) continue;
      const cur = mem.get(uid.slice(NM.length));
      if (cur && cur.updated >= R.updatedAt) { st.got[uid] = R.ver; continue; } // la nôtre est plus récente : elle partira
      const parts = await remoteParts(uid, R);
      if (!parts) continue; // version remplacée ou retirée entre-temps : les autres passent quand même
      let e;
      try {
        const raw = await gunzipA(await unsealAsync(cfg.key, Buffer.concat(parts), nmAad(uid, R.ver, R.updatedAt)), { maxOutputLength: 8 * 1024 * 1024 });
        if (txVersion(cfg.key, raw) !== R.ver) continue;
        e = JSON.parse(raw.toString('utf8'));
      } catch { continue; }
      st.got[uid] = R.ver;
      if (!e || NM + e.id !== uid || !mem.put(e)) continue;
      st.put[uid] = txVersion(cfg.key, local(mem.get(e.id)));
      status.nmDown++;
      saveState();
    }
    for (const e of mem.list()) {
      if (sliceOver()) break;
      const uid = NM + e.id, raw = local(e), ver = txVersion(cfg.key, raw);
      if (st.put[uid] === ver) continue;
      const updatedAt = e.updated || Date.now();
      const blob = await sealAsync(cfg.key, await gzipA(raw), nmAad(uid, ver, updatedAt));
      const chunks = Math.ceil(blob.length / CHUNK) || 1;
      if (chunks > 4) continue;
      for (let n = 0; n < chunks; n++) await call('PUT', `/transcripts/${uid}/${ver}/${n}`, blob.subarray(n * CHUNK, (n + 1) * CHUNK));
      const res = await call('PUT', `/transcripts/${uid}`, { cid: 'memory', ver, chunks, size: blob.length, updatedAt, origin: machine() });
      if (res && res.applied === false) { delete st.got[uid]; continue; } // version plus récente ailleurs : relue au prochain cycle
      st.put[uid] = ver; st.got[uid] = ver;
      status.nmUp++;
      saveState();
    }
  }

  // ---------------------------------------------------------------- dossier partagé (3.117)
  // « ~/Kalyxo Drive » (réglage shareDir) : tout fichier qui s'y trouve se retrouve au même endroit sur les autres
  // machines (scripts générés sur le Mac, ouverts sur le PC). Chiffré avec le code de synchro comme les conversations ;
  // le chemin du fichier est dans le contenu chiffré, l'uid n'en est qu'une empreinte. Le plus récent gagne ; une
  // version remplacée ou supprimée ici est d'abord copiée dans claude-sync-backup/partage. Suppression propagée.
  const FS = 'fs-';
  const SHARE_MAX = 30 * 1024 * 1024, SHARE_FILES = 2000;
  const shareOn = () => settings().syncShare !== false;
  let shareDefault = ''; // choisi une fois par démarrage (lib/sharehome.js)
  function defaultShare() {
    if (shareDefault) return shareDefault;
    const r = shareHome(home, [...sessions.values()].flatMap(s => [s.cwd, s.worktree?.path]));
    // même contenu, autre nom : rien n'est à renvoyer ni à reprendre (shareRoot)
    if (r.moved && state.fs?.root === path.join(home, OLD)) { state.fs.root = r.dir; saveState(); }
    shareDefault = r.dir;
    return shareDefault;
  }
  const shareDir = () => String(settings().shareDir || process.env.CSM_SHARE_DIR || defaultShare());
  const fsAad = (uid, ver, updatedAt) => `f|${uid}|${ver}|${updatedAt}`;
  const fsUid = (key, rel) => FS + crypto.createHmac('sha256', txKeys(key).mac).update('fs|' + rel).digest('hex').slice(0, 32);
  // chemin relatif sûr (« / » partout) : jamais absolu, jamais « .. », pas de nom réservé
  const safeRel = rel => {
    const r = String(rel || '').replaceAll('\\', '/');
    if (!r || r.length > 400 || r.startsWith('/') || /^[a-z]:/i.test(r)) return '';
    const parts = r.split('/');
    if (parts.some(x => !x || x === '.' || x === '..' || /[\u0000-\u001f<>:"|?*]/.test(x))) return ''; // eslint-disable-line no-control-regex -- noms de fichiers : caractères de contrôle refusés exprès
    return parts.join('/');
  };
  // → { files, big } ; big : trop gros pour être partagés (Réglages le dit)
  function listShare(dir) {
    const files = [], big = [];
    const one = (full, r) => {
      let st; try { st = fs.statSync(full); } catch { return; } // disparu ou illisible : jamais pris pour une suppression (goneShare)
      if (st.size > SHARE_MAX) big.push(r); else files.push({ rel: r, full, size: st.size, mtime: Math.floor(st.mtimeMs) });
    };
    const walk = (d, rel) => {
      let ents = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (files.length >= SHARE_FILES) return;
        if (e.name === '.DS_Store' || e.name === 'Thumbs.db' || e.name === 'desktop.ini' || e.name.startsWith('~$') || e.name.endsWith('.partage-tmp')) continue;
        const r = rel ? rel + '/' + e.name : e.name, full = path.join(d, e.name);
        if (e.isDirectory()) walk(full, r); else if (e.isFile()) one(full, r);
      }
    };
    walk(dir, '');
    return { files, big };
  }
  // vraiment supprimé : le système répond « n'existe pas » pour le fichier, et le dossier partagé, lui, se lit. Trop gros,
  // illisible, renommé avec d'autres majuscules (même fichier sur Mac et Windows) : pas une suppression
  function goneShare(dir, rel) {
    try { fs.lstatSync(path.join(dir, ...rel.split('/'))); return false; } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR'; }
  }
  // nom exact sur le disque ? (« Rapport.txt » et « rapport.txt » désignent le même fichier sur Mac et Windows)
  function exactName(full) { try { return fs.readdirSync(path.dirname(full)).includes(path.basename(full)); } catch { return false; } }
  // copie avant remplacement ou suppression ; impossible (disque plein) : erreur, le fichier d'ici n'est pas touché
  const SHARE_COPIES = () => path.join(ctx.DATA, 'claude-sync-backup', 'partage');
  function shareBackup(full, rel) {
    const dst = path.join(SHARE_COPIES(), new Date().toISOString().replaceAll(/[:.]/g, '-'), rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(full, dst);
  }
  // copies gardées : 5 par fichier, 30 jours, 1 Go en tout, la plus récente de chaque fichier en dernier recours
  let sharePruned = 0;
  function pruneShare(force) {
    if (!force && Date.now() - sharePruned < 3600e3) return;
    sharePruned = Date.now();
    const root = SHARE_COPIES(), seen = new Map(), keep = [];
    const each = (d, rel, at) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) each(p, r, at); else one(p, r, at); } };
    const one = (p, rel, at) => {
      const n = (seen.get(rel) || 0) + 1; seen.set(rel, n);
      if (n > 5 || Date.now() - at > 30 * 86400e3) fs.rmSync(p, { force: true }); else keep.push({ p, size: fs.statSync(p).size, first: n === 1 });
    };
    try {
      const days = fs.readdirSync(root).sort().reverse(), dateOf = n => Date.parse(n.replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d).*$/, '$1T$2:$3:$4Z')) || Date.now();
      for (const n of days) each(path.join(root, n), '', dateOf(n));
      let total = keep.reduce((n, f) => n + f.size, 0);
      for (const f of [...keep.filter(x => !x.first).reverse(), ...keep.filter(x => x.first).reverse()]) {
        if (total <= BACKUP_MAX) break;
        fs.rmSync(f.p, { force: true });
        total -= f.size;
      }
      const empty = d => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) empty(path.join(d, e.name));
        if (d !== root && !fs.readdirSync(d).length) fs.rmdirSync(d);
      };
      empty(root);
    } catch (e) { if (e.code !== 'ENOENT') console.error('copies du dossier partagé :', e.message); }
  }
  ctx.pruneShare = pruneShare;
  let shareWatch = null;
  const shareRetry = new Map(); // uid → { ver, rel, n, next } : écriture refusée, réessayée plus tard
  function watchShare() {
    const dir = shareDir();
    if (shareWatch?.dir === dir) return;
    try { shareWatch?.w.close(); } catch { /* déjà fermé */ }
    shareWatch = null;
    try {
      let t = null;
      const w = fs.watch(dir, { recursive: true }, () => { clearTimeout(t); t = setTimeout(() => { if (!applying) schedulePush(); }, 2000); });
      w.on('error', () => { shareWatch = null; });
      shareWatch = { dir, w };
    } catch { /* recursive indisponible (Linux ancien) : rattrapé au cycle suivant */ }
  }
  async function syncShare() {
    const cfg = config();
    if (!cfg || !shareOn()) return;
    const dir = shareDir();
    const st = state.fs || (state.fs = { got: {}, put: {}, local: {} });
    shareRoot(dir, st);
    pruneShare();
    watchShare();
    const stuck = []; // reçus mais impossibles à écrire (fichier ouvert dans Excel, droits) : réessayés, et dits
    const remote = await remoteTranscripts();
    // 1) reçus
    for (const [uid, R] of remote) {
      if (sliceOver()) break;
      if (!uid.startsWith(FS) || st.got[uid] === R.ver || st.put[uid] === R.ver) continue;
      // plus ancienne que la dernière appliquée ou envoyée ici (date liée au chiffré) : le serveur ne peut pas revenir en arrière
      if ((Number(R.updatedAt) || 0) < (st.at?.[uid] || 0)) continue;
      const late = shareRetry.get(uid);
      if (late?.ver === R.ver && late.next > Date.now()) { stuck.push(late.rel); continue; }
      if (!/^[0-9a-f]{32}$/.test(String(R.ver)) || !(Number.isInteger(R.chunks) && R.chunks >= 1 && R.chunks <= MAX_CHUNKS)) continue;
      const parts = await remoteParts(uid, R);
      if (!parts) continue; // version remplacée ou retirée entre-temps : les autres passent quand même
      let h, body;
      try {
        const raw = await gunzipA(await unsealAsync(cfg.key, Buffer.concat(parts), fsAad(uid, R.ver, R.updatedAt)), { maxOutputLength: SHARE_MAX + 65536 });
        if (txVersion(cfg.key, raw) !== R.ver) continue;
        const nl = raw.indexOf(10);
        h = JSON.parse(raw.subarray(0, nl).toString('utf8')); body = raw.subarray(nl + 1);
      } catch { continue; }
      // noté reçu seulement une fois écrit : sinon un échec n'était jamais réessayé, et l'ancienne copie repartait ensuite
      const done = () => {
        st.got[uid] = R.ver;
        st.at ||= {};
        st.at[uid] = Number(R.updatedAt) || 0;
        shareRetry.delete(uid);
      };
      const rel = safeRel(h?.path);
      if (!rel || fsUid(cfg.key, rel) !== uid) { done(); saveState(); continue; }
      const full = path.join(dir, ...rel.split('/'));
      let cur = null; try { cur = fs.statSync(full); } catch { /* absent */ }
      const known = st.local[rel];
      const changedHere = cur && !(known && known.size === cur.size && known.mtime === Math.floor(cur.mtimeMs));
      // modifié ici depuis le dernier passage et plus récent : le nôtre gagne (il part à l'étape 2)
      if (changedHere && Math.floor(cur.mtimeMs) > (Number(h.mtime) || 0)) { done(); saveState(); continue; }
      // une copie par version reçue, pas une par essai ; sautée seulement si elle a déjà réussi
      let saved = late?.ver === R.ver && late.saved === true;
      const keep = () => { if (cur && !saved) { shareBackup(full, rel); saved = true; } };
      applying = true;
      try {
        if (h.deleted) {
          if (cur && exactName(full)) { keep(); fs.rmSync(full, { force: true }); }
          delete st.local[rel];
        } else {
          keep();
          fs.mkdirSync(path.dirname(full), { recursive: true });
          const tmp = full + '.partage-tmp';
          fs.writeFileSync(tmp, body);
          const mt = new Date(Number(h.mtime) || Date.now());
          fs.utimesSync(tmp, mt, mt);
          fs.renameSync(tmp, full);
          const now = fs.statSync(full);
          st.local[rel] = { size: now.size, mtime: Math.floor(now.mtimeMs), ver: R.ver };
        }
      } catch (e) {
        const n = (late?.ver === R.ver ? late.n : 0) + 1;
        shareRetry.set(uid, { ver: R.ver, rel, n, saved, next: Date.now() + Math.min(n * 60e3, 15 * 60e3) });
        console.error('dossier partagé :', rel, e.message); stuck.push(rel);
        try { fs.rmSync(full + '.partage-tmp', { force: true }); } catch { /* rien */ }
        continue;
      } finally { applying = false; }
      done();
      st.put[uid] = R.ver;
      status.fsDown = (status.fsDown || 0) + 1;
      saveState();
    }
    // 2) envoyés : nouveaux ou modifiés ici, puis supprimés ici
    const { files, big } = listShare(dir), seen = new Set(), blocked = uid => shareRetry.has(uid) && shareRetry.get(uid).ver === remote.get(uid)?.ver;
    status.fsBig = big; status.fsStuck = stuck;
    for (const f of files) {
      if (sliceOver()) return; // pas d'étape « supprimés ici » : la liste vue est incomplète
      const rel = safeRel(f.rel);
      if (!rel) continue;
      seen.add(rel);
      const k = st.local[rel], uid = fsUid(cfg.key, rel);
      if (blocked(uid)) continue; // version reçue pas encore écrite (fichier ouvert) : l'ancienne d'ici ne passe pas devant
      if (k && k.size === f.size && k.mtime === f.mtime && st.put[uid] === k.ver) continue;
      let body; try { body = fs.readFileSync(f.full); } catch { continue; }
      const raw = Buffer.concat([Buffer.from(JSON.stringify({ path: rel, mtime: f.mtime, size: body.length }) + '\n'), body]);
      const ver = txVersion(cfg.key, raw);
      st.local[rel] = { size: f.size, mtime: f.mtime, ver };
      if (st.put[uid] === ver) { saveState(); continue; }
      await pushShare(cfg, uid, ver, raw, st);
    }
    const gone = Object.keys(st.local).filter(rel => !seen.has(rel) && !blocked(fsUid(cfg.key, rel)) && goneShare(dir, rel)), many = gone.length > 10 && gone.length > Object.keys(st.local).length / 2;
    // plus de la moitié du dossier disparue d'un coup : demandé avant d'effacer sur les autres machines (Réglages)
    if (many && st.sure !== gone.length) { status.fsGone = gone.length; saveState(); return; }
    status.fsGone = 0; delete st.sure;
    for (const rel of gone) {
      const uid = fsUid(cfg.key, rel);
      const raw = Buffer.from(JSON.stringify({ path: rel, mtime: Date.now(), deleted: true }) + '\n');
      const ver = txVersion(cfg.key, raw);
      if (await pushShare(cfg, uid, ver, raw, st)) delete st.local[rel]; // après l'envoi : une coupure ne fait pas perdre la suppression
    }
  }
  async function pushShare(cfg, uid, ver, raw, st) {
    const updatedAt = Math.max(now(), soon((st.at?.[uid] || 0) + 1));
    const blob = await sealAsync(cfg.key, await gzipA(raw), fsAad(uid, ver, updatedAt));
    const chunks = Math.ceil(blob.length / CHUNK) || 1;
    if (chunks > MAX_CHUNKS) return false;
    for (let n = 0; n < chunks; n++) await call('PUT', `/transcripts/${uid}/${ver}/${n}`, blob.subarray(n * CHUNK, (n + 1) * CHUNK));
    const res = await call('PUT', `/transcripts/${uid}`, { cid: 'file', ver, chunks, size: blob.length, updatedAt, origin: machine() });
    if (res?.applied === false) { delete st.got[uid]; saveState(); return false; }
    st.put[uid] = ver; st.got[uid] = ver; (st.at ||= {})[uid] = updatedAt;
    status.fsUp = (status.fsUp || 0) + 1;
    saveState();
    return true;
  }
  // disparition en masse : l'utilisateur confirme (supprimés partout), ou les fait revenir depuis le serveur
  route('POST', /^\/api\/share\/gone$/, async ({ req, res }) => {
    const b = await readBody(req) || {}, st = state.fs;
    if (!st || !status.fsGone) return json(res, 409, { error: 'rien à décider' });
    if (b.ok === true) st.sure = status.fsGone;
    else for (const rel of Object.keys(st.local)) if (goneShare(shareDir(), rel)) { const uid = fsUid(config().key, rel); delete st.local[rel]; delete st.got[uid]; delete st.put[uid]; if (st.at) delete st.at[uid]; }
    status.fsGone = 0; saveState(); sync().catch(() => { });
    json(res, 200, { ok: true });
  });
  ctx.shareDir = () => (shareOn() ? shareDir() : '');
  route('POST', /^\/api\/share\/open$/, async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    const dir = shareDir();
    fs.mkdirSync(dir, { recursive: true });
    const { spawn } = require('child_process');
    const [cmd, args] = IS_WIN ? ['explorer.exe', [dir]] : process.platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]];
    try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* pas d'explorateur */ }
    json(res, 200, { dir });
  });

  // ---------------------------------------------------------------- mémoire IA (lib/memai)
  // Même principe que les fiches natives : une fiche par session (résumé + observations de Haiku), uid
  // « ob-<id de la conversation> », chiffrée, la plus récente (updated) gagne ; une fiche oubliée (forgotten) part
  // aussi et fait oublier la session ailleurs. Suit la case « Mémoire des sessions » (syncSessionMemory).
  const OB = 'ob-';
  const obOn = () => !!ctx.memai && ctx.memai.on() && settings().syncSessionMemory !== false;
  const obAad = (uid, ver, updatedAt) => `o|${uid}|${ver}|${updatedAt}`;
  async function syncAiMemory() {
    const cfg = config();
    if (!cfg || !obOn()) return;
    const st = state.ob || (state.ob = { got: {}, put: {} });
    const mem = ctx.memai, remote = await remoteTranscripts();
    const local = e => Buffer.from(JSON.stringify(e));
    for (const [uid, R] of remote) {
      if (sliceOver()) break;
      if (!uid.startsWith(OB) || st.got[uid] === R.ver || st.put[uid] === R.ver) continue;
      if (!/^[0-9a-f]{32}$/.test(String(R.ver)) || !(Number.isInteger(R.chunks) && R.chunks >= 1 && R.chunks <= 4)) continue;
      const cur = mem.get(uid.slice(OB.length));
      if (cur && cur.updated >= R.updatedAt && !cur.fromServer) { st.got[uid] = R.ver; continue; } // la nôtre est plus récente : elle partira
      const parts = await remoteParts(uid, R);
      if (!parts) continue; // version remplacée ou retirée entre-temps : les autres passent quand même
      let e;
      try {
        const raw = await unsealAsync(cfg.key, Buffer.concat(parts), obAad(uid, R.ver, R.updatedAt));
        if (txVersion(cfg.key, raw) !== R.ver) continue;
        e = JSON.parse(raw.toString('utf8'));
      } catch { continue; }
      st.got[uid] = R.ver;
      if (!e || OB + e.id !== uid || !mem.put(e)) continue;
      st.put[uid] = txVersion(cfg.key, local(mem.get(e.id)));
      status.obDown++;
      saveState();
    }
    for (const e of mem.list()) {
      if (sliceOver()) break;
      const uid = OB + e.id, raw = local(e), ver = txVersion(cfg.key, raw);
      // déjà envoyée et toujours sur le serveur ; effacée entre-temps (Worker pas encore à jour) : renvoyée
      if (st.put[uid] === ver && remote.has(uid)) continue;
      const updatedAt = e.updated || Date.now();
      const blob = await sealAsync(cfg.key, raw, obAad(uid, ver, updatedAt));
      const chunks = Math.ceil(blob.length / CHUNK) || 1;
      if (chunks > 4) continue;
      for (let n = 0; n < chunks; n++) await call('PUT', `/transcripts/${uid}/${ver}/${n}`, blob.subarray(n * CHUNK, (n + 1) * CHUNK));
      const res = await call('PUT', `/transcripts/${uid}`, { cid: 'memory', ver, chunks, size: blob.length, updatedAt, origin: machine() });
      if (res && res.applied === false) { delete st.got[uid]; continue; }
      st.put[uid] = ver; st.got[uid] = ver;
      status.obUp++;
      saveState();
    }
  }

  // ---------------------------------------------------------------- mémoire IA centralisée (chantier, S-03)
  // Fiches envoyées LISIBLES au service mémoire du serveur (routes /memory du Worker), en plus du canal chiffré ob-,
  // seulement avec le double accord : consentement de cette machine (Réglages › Mémoire, memoryServer, jamais changé à
  // distance) ET option du compte côté serveur (GET /memory/status → { on: true }), et seulement si la mémoire IA est
  // partagée (obOn). Seules les fiches visibles ici (ctx.memai.list : sessions verrouillées exclues) partent, secrets
  // masqués (lib/memai/redact.js). Plan d'envoi : lib/memai/central.js, contre la liste du serveur lue à chaque tour.
  // Réponses : 404 (fonction absente : Cloudflare, serveur sans MEMORY_URL) et 503 (service en panne) signalés sans
  // erreur ; { on: false } ou 409 (option coupée) : arrêt et état d'envoi vidé ; 413 : fiche signalée, renvoyée
  // seulement quand elle change ; 413 « quota » (compte plein) : état « full », un essai par tour, les pierres tombales
  // passent toujours ; 429 (débit du Worker) : en attente jusqu'à retry-after, état gardé, sans erreur.
  const MSV = 'msv-consent';
  const msvAad = (uid, ver, updatedAt) => `v|${uid}|${ver}|${updatedAt}`;
  // consentement lié à l'hôte (revue sécurité S-04) : donné pour l'hôte du serveur de synchro d'alors (memoryServerHost) ;
  // serveur changé depuis : « à confirmer », rien n'y part et rien n'y est cherché tant que la case n'est pas recochée
  const msHostOk = () => !!settings().memoryServerHost && settings().memoryServerHost === msHost();
  const msMoved = () => !!config() && settings().memoryServer === true && !msHostOk();
  const msWanted = () => !!config() && settings().memoryServer === true && msHostOk() && obOn();
  const msEmpty = () => ({ put: {}, big: {}, bad: {} });
  const msStatus = { state: 'local-off', retryAt: 0, at: 0 };
  let msTimer = null, aiPending = false;
  const msClear = () => { msSrv.clear(); if (['put', 'big', 'bad'].some(k => Object.keys(state.ms?.[k] || {}).length)) { state.ms = msEmpty(); saveState(); } };
  // S-04 : fiches présentes sur le serveur (id → updated, -1 pour une pierre tombale), d'après la dernière liste lue et
  // les envois réussis depuis ; en mémoire seulement (le premier tour la remplit)
  const msSrv = new Map();
  // dernier état connu de l'option du compte (gardé entre deux démarrages : la recherche centrale répond dès le
  // lancement) et version du format des résultats annoncée par le serveur
  // (msAcctHost : hôte qui l'a dit ; un autre hôte n'en hérite pas)
  function msAccount(on, fmt, hub) {
    if (hub !== undefined && state.msHub !== hub) { state.msHub = hub; saveState(); }
    const fmtv = fmt === undefined ? state.msFmt : fmt, host = msHost();
    if (state.msAcct === on && state.msFmt === fmtv && state.msAcctHost === host) return;
    state.msAcct = on; state.msFmt = fmtv; state.msAcctHost = host; saveState();
    ctx.memaiCentralChanged?.();
  }
  const msHost = () => { try { return new URL(config()?.url || '').host; } catch { return ''; } };
  // raison d'un « à confirmer » (S-05) : « serveur » (hôte changé depuis la confirmation), « machine » (« oui » reçu d'une
  // autre machine) ou « compte » (option activée dans Mon compte) ; absente des autres états
  const msView = () => ({ state: msMoved() ? 'à confirmer' : msStatus.state, ...(msMoved() ? { why: 'serveur' } : msStatus.state === 'à confirmer' && msStatus.why ? { why: msStatus.why } : {}), host: msHost(), sent: Object.keys(state.ms?.put || {}).length, big: Object.keys(state.ms?.big || {}).length, retryAt: msStatus.retryAt, at: msStatus.at });
  // « oui » reçu d'une autre machine, en attente de la confirmation de cette machine (plus récent que son dernier choix)
  const msAsk = () => { const p = state.msv?.ask; return !!p && settings().memoryServer !== true && p.at > (Number(settings().memoryServerChosenAt) || 0); };
  // Option activée dans Mon compte (S-05) alors que cette machine n'a pas donné son accord : vue ici sans rien envoyer
  // (GET /memory/status seul), pour demander la confirmation. Un choix fait ici après l'activation est respecté. Réponse
  // gardée en mémoire : relue au plus chaque minute, chaque heure si le serveur n'a pas la fonction (404), toutes les 5 min
  // après une panne ; oubliée quand un réglage de synchro change (ctx.syncChanged). Jamais une erreur de synchro.
  let msOffer = { next: 0, on: false, since: 0 };
  async function msOffered() {
    if (Date.now() >= msOffer.next) {
      const o = { next: Date.now() + 60e3, on: false, since: 0 };
      try {
        const r = await call('GET', '/memory/status', undefined, false, { timeout: 2500, tries: 1, quiet: true });
        o.on = r?.on === true; o.since = Number(r?.since) || 0;
      } catch (e) {
        if (stale()) throw e;
        o.next = Date.now() + (e.status === 404 ? 3600e3 : 300e3);
      }
      msOffer = o;
    }
    const mine = Number(settings().memoryServerChosenAt) || 0;
    return msOffer.on && (!mine || msOffer.since > mine);
  }
  // pourquoi cette machine est « à confirmer » ; '' si rien n'est demandé
  async function msWhy() {
    if (msMoved()) return 'serveur';
    if (msAsk()) return 'machine';
    return obOn() && settings().memoryServer !== true && await msOffered() ? 'compte' : '';
  }
  const MSV_OLDER_OFF = 3600e3; // « non » reçu appliqué même s'il est plus ancien que le choix d'ici d'au plus 1 h
  // Consentement partagé entre les machines (D-3″) : élément chiffré « msv-consent » { v, on, at } sur le canal des
  // conversations (comme le coffre ; les anciennes versions l'ignorent). Sécurité (revue S-03, SEC-1 et SEC-4) : un
  // « oui » reçu n'est JAMAIS appliqué tout seul (un serveur hostile pourrait rejouer un ancien « oui » à une machine
  // neuve, une horloge en avance réécrire un « non ») : il met cette machine « à confirmer », l'utilisateur confirme
  // ici (case de Réglages, boîte qui nomme le serveur). Un « non » reçu s'applique toujours (sens sûr), même un peu
  // plus ancien que le choix d'ici, et coupe l'envoi. Le choix explicite fait ici le plus récent est renvoyé aux autres.
  async function syncConsent(cfg) {
    const st = state.msv || (state.msv = { got: {}, put: {} });
    const remote = await remoteTranscripts(), R = remote.get(MSV);
    if (R && st.got[MSV] !== R.ver && st.put[MSV] !== R.ver && /^[0-9a-f]{32}$/.test(String(R.ver)) && R.chunks === 1) {
      try {
        const raw = await unsealAsync(cfg.key, await call('GET', `/transcripts/${MSV}/${R.ver}/0`, undefined, true), msvAad(MSV, R.ver, R.updatedAt));
        const d = txVersion(cfg.key, raw) === R.ver ? JSON.parse(raw.toString('utf8')) : null;
        const mine = Number(settings().memoryServerChosenAt) || 0;
        if (d && d.v === 1 && typeof d.on === 'boolean' && Number.isFinite(d.at) && d.at === R.updatedAt && d.at <= Date.now() + 3600e3) {
          if (d.on) { if (d.at > mine && settings().memoryServer !== true) st.ask = { at: d.at }; }
          else {
            if (st.ask && st.ask.at <= d.at) delete st.ask;
            if (settings().memoryServer === true ? d.at > mine - MSV_OLDER_OFF : d.at > mine) ctx.patchSettings?.({ memoryServer: false, memoryServerChosenAt: Math.max(mine, d.at) });
          }
        }
        st.got[MSV] = R.ver; saveState();
      } catch (e) { if (stale()) throw e; }
    }
    const at = Number(settings().memoryServerChosenAt) || 0;
    if (!at) return; // aucun choix explicite fait ici ni reçu : rien à partager
    const raw = Buffer.from(JSON.stringify({ v: 1, on: settings().memoryServer === true, at })), ver = txVersion(cfg.key, raw);
    if (R && (R.ver === ver || (Number(R.updatedAt) || 0) > at)) return; // déjà là, ou plus récent ailleurs (lu au tour suivant)
    const blob = await sealAsync(cfg.key, raw, msvAad(MSV, ver, at));
    await call('PUT', `/transcripts/${MSV}/${ver}/0`, blob);
    const res = await call('PUT', `/transcripts/${MSV}`, { cid: 'memory', ver, chunks: 1, size: blob.length, updatedAt: at, origin: machine() });
    if (res && res.applied === false) return;
    st.put[MSV] = ver; st.got[MSV] = ver; saveState();
  }
  // attente (429, ou 503 avec retry-after) : le tour qui suit retry-after reprend l'envoi
  function msWait(e) {
    msStatus.state = 'waiting';
    msStatus.retryAt = Date.now() + Math.min(3600, Math.max(1, e.retryAfter || 60)) * 1000;
    clearTimeout(msTimer);
    msTimer = setTimeout(() => { msTimer = null; schedulePush(); }, msStatus.retryAt - Date.now() + 200);
    msTimer.unref?.();
  }
  async function syncCentral() {
    const cfg = config();
    if (!cfg) return;
    await syncConsent(cfg);
    if (!msWanted()) {
      msStatus.retryAt = 0; msClear();
      msStatus.why = await msWhy(); msStatus.state = msStatus.why ? 'à confirmer' : 'local-off';
      return;
    }
    if (msStatus.retryAt > Date.now()) { msStatus.state = 'waiting'; return; } // 429 : pas avant retry-after
    msStatus.retryAt = 0;
    const st = state.ms || (state.ms = msEmpty());
    for (const k of ['put', 'big', 'bad']) st[k] = st[k] || {};
    // réponse attendue (404, 503, 409, 429) : état de la ligne de Réglages, jamais une erreur de synchro
    const handled = e => {
      if (stale()) throw e;
      if (e.status === 404) { msStatus.state = 'absent'; msAccount(false); }
      else if (e.status === 409) { msStatus.state = 'off'; msClear(); msAccount(false); }
      else if (e.status === 429 || (e.status === 503 && e.retryAfter)) msWait(e); // 503 avec retry-after : service occupé
      else if (e.status === 503 || e.status === 502 || !e.status) msStatus.state = 'unavailable';
      else throw e;
    };
    // accord et serveur du début du tour, revérifiés juste avant chaque fiche lisible : retiré ou changé entre-temps, rien ne part
    const same = () => { const c = config(); return msWanted() && c?.url === cfg.url && c?.key === cfg.key; };
    let srv;
    try {
      const s = await call('GET', '/memory/status');
      if (!s || s.on !== true) { msStatus.state = 'off'; msClear(); msAccount(false, s?.format); return; }
      msAccount(true, s.format, s.hub === true); // hub : documents en ligne permis à ce compte (lib/hub/online.js)
      srv = await call('GET', '/memory/items');
    } catch (e) { return handled(e); }
    if (!Array.isArray(srv)) { msStatus.state = 'unavailable'; return; }
    msSrv.clear();
    for (const r of srv) if (r && typeof r.id === 'string' && Number.isFinite(r.updated)) msSrv.set(r.id, r.forgotten ? -1 : r.updated);
    const values = ctx.vault ? ctx.vault.maskValues?.() : [];
    if (!values) { msStatus.state = 'vault'; return; } // coffre pas encore relu (Windows lent) : tour suivant
    msStatus.state = 'on';
    const mem = ctx.memai, hidden = mem.hidden || (() => false);
    const { puts, tombs } = central.plan({ local: mem.list(), remote: srv, hidden });
    for (const e of [...tombs, ...puts.filter(x => st.big[x.id] !== x.updated && st.bad[x.id] !== x.updated)]) {
      if (sliceOver()) break;
      // revérifié juste avant l'envoi : session verrouillée entre-temps → seule une pierre tombale part
      if (!e.forgotten && hidden(e.id)) continue;
      const body = e.forgotten ? e : redact.maskEntry(storeLib.normalize(e), values);
      try {
        await call('PUT', `/memory/items/${encodeURIComponent(e.id)}`, body, false, { when: () => same() && (e.forgotten || !hidden(e.id)) });
      } catch (err) {
        if (stale()) throw err;
        if (err.cancelled) { if (same()) continue; msStatus.state = 'local-off'; schedulePush(); return; } // session verrouillée : fiche suivante ; accord ou serveur changé : fin du tour
        if (err.status === 413 && err.reason === 'quota') { msStatus.state = 'full'; if (e.forgotten) continue; break; }
        if (err.status === 413) { st.big[e.id] = e.updated; saveState(); continue; }
        if (err.status === 400) { st.bad[e.id] = e.updated; saveState(); continue; } // refusée (date dans le futur…)
        return handled(err);
      }
      // pierre tombale : rien à suivre ensuite (sinon une session verrouillée relancerait la synchro à chaque persist)
      if (e.forgotten) delete st.put[e.id]; else st.put[e.id] = e.updated;
      msSrv.set(e.id, e.forgotten ? -1 : e.updated);
      delete st.big[e.id]; delete st.bad[e.id];
      status.msUp = (status.msUp || 0) + 1;
      saveState();
    }
    msStatus.at = Date.now();
  }
  // fiche écrite, reçue ou oubliée : envoyée tout de suite (pas d'attente de l'intervalle) ; un changement pendant un
  // tour déjà passé par cette étape en relance un autre à la fin
  ctx.memaiChanged = () => { if (msWanted()) { aiPending = true; schedulePush(); } };
  ctx.syncServerHost = () => msHost();
  ctx.syncAccess = () => { const c = config(); return c ? { url: c.url, auth: authKey(c.key) } : null; }; // entrée du Kalyxo hébergé (lib/serverlink.js) : clé d'accès, jamais le code
  ctx.memoryServerChanged = () => { if (config()) schedulePush(); ctx.memaiCentralChanged?.(); };
  // Recherche dans la mémoire centrale (S-04, lib/memai/remote.js). active : consentement de cette machine, partage de
  // la mémoire (obOn), dernier état connu de l'option du compte, et pas « à confirmer » (un « oui » reçu d'une autre
  // machine n'active jamais rien ici). request : un seul essai de 2,5 s au plus (la recherche locale répond sinon).
  // report : 409 (option coupée) et 404 (fonction absente) retenus jusqu'au tour suivant.
  ctx.memoryCentral = {
    active: () => msWanted() && state.msAcct === true && state.msAcctHost === msHost() && !msAsk(),
    // consentement donné ici, état du compte (de cet hôte) pas encore lu (premier tour) : l'index par le sens attend (D-8′)
    pending: () => msWanted() && (state.msAcct === undefined || state.msAcctHost !== msHost()) && !msAsk(),
    formatOk: () => state.msFmt === memFormat.FORMAT_VERSION,
    onServer: (id, updated) => { const v = msSrv.get(id); return v !== undefined && v >= 0 && (!Number.isFinite(updated) || v >= updated); },
    // Hub en ligne (lib/hub/online.js) : envoi permis ; cible (serveur et compte) ; accord retiré ici, ou fonction retirée au compte
    hub: () => ctx.memoryCentral.active() && state.msHub === true,
    target: () => { const c = config(); return c ? sha256(spaceId(c)).slice(0, 24) : ''; },
    withdrawn: () => !!config() && (!msWanted() || (ctx.memoryCentral.active() && state.msHub === false)),
    host: () => msHost(),
    request: (method, p, body, o = {}) => call(method, p, body, false, { timeout: 2500, tries: 1, quiet: true, maxJson: 1024 * 1024, ...o }),
    report: e => { if (e?.status === 409 || e?.status === 404) msAccount(false); },
  };
  // session verrouillée (persist) dont la fiche est sur le serveur : retirée tout de suite
  persistHooks.push(() => { if (msWanted() && Object.keys(state.ms?.put || {}).some(id => ctx.memai?.hidden?.(id))) schedulePush(); });

  // ---------------------------------------------------------------- coffre (lib/vault)
  // Un élément par secret (« sec-<id> », avec sa valeur) et un pour les associations PAT ↔ organisation / dossier
  // (« sec-map »), chiffrés, par le canal des conversations : les versions d'avant la 3.63 l'ignorent (une ligne de
  // session inconnue y deviendrait une session fantôme). Les conflits sont tranchés par lib/vault (receive).
  const SEC = 'sec-';
  const secOn = () => !!ctx.vault && ctx.vault.on();
  const secAad = (uid, ver, updatedAt) => `k|${uid}|${ver}|${updatedAt}`;
  async function syncVault() {
    const cfg = config();
    if (!cfg || !secOn()) return;
    await ctx.vault.refreshFromTargets(); // valeur changée hors de l'app : nouvelle valeur à diffuser
    const st = state.sec || (state.sec = { got: {}, put: {} });
    const remote = await remoteTranscripts();
    for (const [uid, R] of remote) {
      if (!uid.startsWith(SEC) || st.got[uid] === R.ver || st.put[uid] === R.ver) continue;
      if (!/^[0-9a-f]{32}$/.test(String(R.ver)) || !(Number.isInteger(R.chunks) && R.chunks === 1)) continue;
      let d;
      try {
        const raw = await unsealAsync(cfg.key, await call('GET', `/transcripts/${uid}/${R.ver}/0`, undefined, true), secAad(uid, R.ver, R.updatedAt));
        if (txVersion(cfg.key, raw) !== R.ver) continue;
        d = JSON.parse(raw.toString('utf8'));
      } catch { continue; }
      // version marquée reçue seulement une fois appliquée : un échec (trousseau verrouillé…) est retenté au cycle suivant
      try { if (await ctx.vault.receive(uid, d)) status.secDown++; st.got[uid] = R.ver; saveState(); } catch (e) { console.error('coffre : réception', e.message); }
    }
    for (const [uid, d] of ctx.vault.docs()) {
      const raw = Buffer.from(JSON.stringify(d)), ver = txVersion(cfg.key, raw);
      if ((st.put[uid] === ver || st.got[uid] === ver) && remote.has(uid)) continue;
      const updatedAt = Number(d.updated) || Date.now();
      const blob = await sealAsync(cfg.key, raw, secAad(uid, ver, updatedAt));
      if (blob.length > CHUNK) continue;
      await call('PUT', `/transcripts/${uid}/${ver}/0`, blob);
      const res = await call('PUT', `/transcripts/${uid}`, { cid: 'vault', ver, chunks: 1, size: blob.length, updatedAt, origin: machine() });
      if (res && res.applied === false) { delete st.got[uid]; continue; } // version plus récente ailleurs : relue au prochain cycle
      st.put[uid] = ver; st.got[uid] = ver;
      ctx.vault.sent(uid);
      status.secUp++;
      saveState();
    }
  }
  ctx.vaultChanged = () => { if (config() && secOn()) schedulePush(); }; // secret ajouté, modifié ou supprimé : envoyé tout de suite

  // ---------------------------------------------------------------- règles, skills, agents, mémoire de Claude (lib/claudesync.js)
  plugSync = pluginsync({ ctx, settings, getState: () => state, saveState, broadcastStatus: () => broadcast({ t: 'sync', status: view() }) });
  route('GET', /^\/api\/sync\/plugins$/, async ({ res }) => json(res, 200, plugSync.view()));
  route('POST', /^\/api\/sync\/plugins\/decide$/, async ({ req, res }) => {
    const { uid, apply } = await ctx.readBody(req);
    const r = await plugSync.decide(String(uid || ''), !!apply);
    json(res, r.error ? 400 : 200, r);
  });
  const syncClaude = claudesync({ DATA, settings, call, seal: sealAsync, unseal: unsealAsync, gzip: gzipA, gunzip: gunzipA, txVersion, remote: () => remoteTranscripts(), machine, getState: () => state, saveState, status });
  const cfOn = () => Object.values(claudesync.KINDS).some(k => settings()[k.setting] !== false);

  // « Reprendre » : récupérer la dernière version de la conversation avant de relancer claude.
  ctx.prepareResume = async s => {
    const cfg = config();
    if (!cfg || !txOn() || !s.syncId || s.pty) return;
    try {
      const R = (await fetchList()).get(s.syncId); // liste fraîche, jamais celle d'un cycle en cours
      await locked(s.syncId, () => reconcile(cfg, s, R, true));
      saveState();
    } catch (e) { status.lastError = 'conversations : ' + e.message; }
  };

  // leftover : tour abandonné par le garde-fou qui n'a pas encore fini (il n'écrit plus rien) ; aucun autre tour
  // ne démarre avant sa fin (au plus SYNC_MAX_MS de plus)
  let running = null, leftover = null;
  function sync() {
    if (ctx.isWiping?.()) return Promise.resolve(); // effacement en cours ou repris : rien ne part, rien n'arrive
    if (running) return running;
    if (leftover) return leftover.then(() => sync());
    const my = ++gen;
    const mine = () => gen === my;
    // erreur d'une étape : retenue seulement par le tour en cours (pas par un tour abandonné)
    const fail = (what, e) => { if (stale()) throw e; status.lastError = what + e.message; };
    const cycle = cycleCtx.run({ gen: my }, async () => {
      status.enabled = !!config();
      if (!status.enabled) return;
      status.busy = true;
      behind = false;
      if (state.joining && config().key === decodeCode(state.joining.code, server())?.key) keepJoining(null); // code bien enregistré ici
      // étape suivante : état diffusé (Réglages et barre latérale à jour pendant un long tour de rattrapage)
      const step = n => { phase(n); if (mine()) broadcast({ t: 'sync', status: view() }); };
      try {
        // installation de claude-mem en échec : nouvel essai toutes les 30 min
        if (status.memInstall.startsWith('error') && Date.now() - installAt > 30 * 60e3) ensureClaudeMem();
        if (scanTimer) { clearTimeout(scanTimer); scan(); }
        step('réception'); await pull(); cardsAt = Date.now();
        scan(); // groupes et modèles locaux, maintenant que ceux des autres machines sont connus
        // liste des sessions refusée (espace plein…) : les conversations, mémoires et réglages passent quand même
        let pushError = '';
        step('envoi'); try { await push(); } catch (e) { if (stale()) throw e; pushError = 'sessions : ' + e.message; }
        status.lastOk = Date.now(); status.lastError = pushError;
        if (!pushError) { turnNonce(); nonceSent(); }
        cycleList = null;
        step('conversations'); try { await syncTranscripts(); } catch (e) { fail('conversations : ', e); }
        step('mémoire'); try { await syncMemory(); } catch (e) { fail('mémoire : ', e); }
        step('mémoire partagée'); try { await syncNativeMemory(); } catch (e) { fail('mémoire partagée : ', e); }
        step('mémoire IA'); aiPending = false; try { await syncAiMemory(); } catch (e) { fail('mémoire IA : ', e); }
        step('mémoire centrale'); try { await syncCentral(); } catch (e) { fail('mémoire centrale : ', e); }
        step('coffre'); try { await syncVault(); } catch (e) { fail('coffre : ', e); }
        step('dossier partagé'); try { await syncShare(); } catch (e) { fail('dossier partagé : ', e); }
        step('règles, skills et agents'); try { await syncClaude(config()); } catch (e) { fail('règles, skills et agents : ', e); }
        status.rounds = (status.rounds || 0) + 1; // tours complets (diagnostic, tests)
        // une étape a manqué de temps : tour suivant tout de suite (rattrapage), sans attendre l'intervalle
        status.catchingUp = behind;
        if (behind && mine()) setTimeout(() => sync().catch(() => { }), CATCHUP_MS).unref?.();
        else if (aiPending && mine()) { aiPending = false; schedulePush(); } // fiche changée pendant le tour
      } catch (e) {
        if (mine()) status.lastError = e.message;
        throw e;
      } finally { phase(''); if (mine()) { cycleList = null; status.busy = false; broadcast({ t: 'sync', status: view() }); } }
    });
    // garde-fou : un tour qui ne finit jamais (erreur hors de portée, réseau figé) ne bloque plus la synchro
    // jusqu'au redémarrage de l'app : il est abandonné (plus aucune écriture), le suivant repart après lui
    // Seul le temps où la machine est éveillée compte : une mise en veille en pleine synchro (17 h vues sur le PC)
    // déclenchait le garde-fou au réveil, avec un faux « trop longue ». Un écart entre deux pointages > 1 min = veille.
    let guard;
    const stuck = new Promise(resolve => {
      let active = 0, last = Date.now();
      guard = setInterval(() => {
        const now = Date.now(), d = now - last; last = now;
        active += d > GUARD_TICK_MS + 60e3 ? GUARD_TICK_MS : d;
        if (active >= SYNC_MAX_MS) resolve();
      }, GUARD_TICK_MS);
      guard.unref?.();
    }).then(() => {
      if (!mine()) return;
      gen++;
      cycleList = null;
      status.lastError = 'synchro interrompue (trop longue), nouvel essai'; status.busy = false; broadcast({ t: 'sync', status: view() });
      let cap;
      leftover = Promise.race([cycle.catch(() => { }), new Promise(r => { cap = setTimeout(r, SYNC_MAX_MS); cap.unref?.(); })])
        .then(() => { clearTimeout(cap); leftover = null; });
    });
    running = Promise.race([cycle, stuck]).finally(() => { clearInterval(guard); running = null; });
    return running;
  }

  // « Synchroniser maintenant », Pause : une synchro complète qui commence maintenant (celle qui tournait, lancée
  // avant, peut avoir manqué les derniers changements ou visé un ancien code)
  async function syncFresh() { if (running) await running.catch(() => { }); if (leftover) await leftover; return sync(); }

  // Code changé : autre espace, on repart de zéro (les sessions locales seront envoyées au nouvel espace).
  const codeId = () => { const c = config(); return c ? c.url + ' ' + c.key : settings().syncCode || ''; };
  let lastCode = codeId();
  function checkCode() {
    const code = codeId();
    if (code === lastCode) return;
    lastCode = code;
    cycleList = null; status.access = null;
    state = { cursor: 0, known: {}, outbox: {}, tx: {}, docsPulled: false, format: 2, mem: { dev: state.mem?.dev }, nm: { got: {}, put: {} }, cf: { files: {}, got: {}, paths: {}, at: {} } };
    // identités des sessions GARDÉES (3.116.7) : elles sont déjà communes à toutes les machines. Avant, chaque machine en
    // tirait de nouvelles au hasard après un changement de code, et chacune recevait les sessions des autres en double.
    saveState();
    scan();
  }

  // codeTag : change avec le code, sans rien en dire (public/settings.js)
  const view = () => ({
    enabled: !!config(), invalid: !!settings().syncCode && !config(), codeTag: config() ? sha256(spaceId(config())).slice(0, 12) : '', server: config()?.url || server(), machine: machine(), lastOk: status.lastOk, lastError: status.lastError, rounds: status.rounds || 0, catchingUp: !!status.catchingUp,
    live: !!status.live, liveAt: status.liveAt || 0, access: status.access || null,
    pending: Math.max(0, Object.keys(state.outbox).length - (status.tooBig || 0)), busy: status.busy, pluginsPending: Object.keys(state.plugins?.pending || {}).length, transcripts: txOn(), groups: docOn(GROUPS_UID), templates: docOn(TPL), sent: status.txUp, received: status.txDown,
    memory: memOn(), memEngine: settings().memoryEngine || 'native', memInstall: status.memInstall || '', memInstalled: !!memsync.pluginRoot(), memAvailable: status.memAvailable ?? null, memSent: status.memUp, memReceived: status.memDown,
    nativeMemory: nmOn(), nmSent: status.nmUp, nmReceived: status.nmDown, aiSent: status.obUp, aiReceived: status.obDown, memoryServer: msView(), secretsSent: status.secUp, secretsReceived: status.secDown, memSuggest: status.memSuggest || '',
    cfPending: status.cfPending || 0, cfWarning: status.cfWarning || 0,
    share: shareOn(), shareDir: shareDir(), clock: status.clock || 0, tooBig: status.tooBig || 0, shareGone: status.fsGone || 0, shareBig: (status.fsBig || []).slice(0, 5), shareStuck: (status.fsStuck || []).slice(0, 5), shareSent: status.fsUp || 0, shareReceived: status.fsDown || 0,
    shells: shellsView(),
    claude: cfOn(), cfSent: status.cfUp, cfReceived: status.cfDown, cfFiles: status.cfFiles,
  });

  // le code de synchro n'est donné qu'à une requête de cette machine : jamais à un pilote (lib/remote), ni dans les états
  // diffusés aux fenêtres (un pilote les reçoit aussi)
  const viewFor = req => { const code = config()?.code || ''; return { ...view(), code: code && req.headers['x-csm-remote'] ? '••••' : code }; };
  route('GET', /^\/api\/sync$/, async ({ req, res }) => json(res, 200, viewFor(req)));
  // lien de la page « Mon compte » qui s'ouvre directement sur l'espace : le code est dans le fragment (#code=…), que
  // le navigateur n'envoie jamais au serveur ; la page l'efface aussitôt de l'adresse. Réservé à cette machine.
  route('GET', /^\/api\/sync\/account-link$/, async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    const c = config(); if (!c) return json(res, 404, { error: 'synchro non configurée' });
    const drive = new URL(req.url, 'http://x').searchParams.has('drive') ? '?drive=1' : ''; // ouvre sur la carte Google Drive
    json(res, 200, { url: `${c.url}/compte${drive}#code=${encodeURIComponent(c.code)}` });
  });
  // Mémoire commune : la case de Réglages › Mémoire et la carte de la page Mon compte règlent la même option du compte.
  // Activée d'ici seulement après l'accord de cette machine (boîte qui nomme le serveur). Jamais depuis une autre machine.
  // GET : { memory } de la page Mon compte (fiches, applications connectées, jetons sans leur valeur, adresse MCP)
  const memAccount = fn => async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    if (!config()) return json(res, 404, { error: 'synchro non configurée' });
    const b = req.method === 'POST' ? await readBody(req) || {} : {};
    try { json(res, 200, await fn(b)); } catch (e) { json(res, e.local || 502, { error: e.message }); }
  };
  const memText = v => String(v ?? '').trim().slice(0, 80);
  route('GET', /^\/api\/sync\/memory-account$/, memAccount(async () => ({ memory: (await call('GET', '/account'))?.memory || null })));
  route('POST', /^\/api\/sync\/memory-account$/, memAccount(async b => {
    const on = b.on !== false;
    if (on && !msWanted()) throw Object.assign(new Error('coche d’abord la case « Mémoire commune » sur cette machine'), { local: 409 });
    const r = await call('POST', '/account/memory', { on });
    if (!on) { msStatus.state = 'off'; msClear(); msAccount(false); }
    ctx.memoryServerChanged?.();
    return { ok: true, purged: r?.purged };
  }));
  route('POST', /^\/api\/sync\/memory-account\/tokens$/, memAccount(b => call('POST', '/account/memory/tokens', { label: memText(b.label) })));
  route('POST', /^\/api\/sync\/memory-account\/revoke$/, memAccount(b => call('POST', '/account/memory/revoke', { id: memText(b.id) })));
  // Copie de l'espace dans le Google Drive de l'utilisateur (facultative, faite par le serveur) : état et arrêt ici ;
  // l'activation passe par le navigateur (accord de Google, lié au navigateur qui l'a demandé).
  // mirror absent : serveur sans cette option.
  route('GET', /^\/api\/sync\/drive$/, async ({ res }) => {
    if (!config()) return json(res, 200, { available: false });
    try {
      const m = (await call('GET', '/account')).mirror;
      json(res, 200, m ? { available: true, on: m.on === true, state: String(m.state || ''), late: Number(m.late) || 0, since: Number(m.since) || 0 } : { available: false });
    } catch (e) { json(res, 502, { error: e.message }); }
  });
  route('POST', /^\/api\/sync\/drive\/stop$/, async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    const b = await readBody(req);
    if (!config()) return json(res, 400, { error: 'synchro non configurée' });
    try { await call('POST', '/account/gdrive/disconnect', { trash: b?.trash === true }); json(res, 200, { ok: true }); } catch (e) { json(res, 502, { error: e.message }); }
  });
  // configuration de Claude reçue : fichiers à valider, journal des changements, restauration d'une copie
  route('GET', /^\/api\/claude-sync$/, async ({ res }) => json(res, 200, { pending: syncClaude.pending(), log: syncClaude.log(), warning: status.cfWarning || 0 }));
  route('POST', /^\/api\/claude-sync\/decide$/, async ({ req, res }) => {
    const b = await readBody(req);
    const uids = Array.isArray(b?.uids) ? b.uids.filter(u => typeof u === 'string' && /^cf-[0-9a-f]{32}$/.test(u)) : [];
    let done;
    try { done = syncClaude.decide(uids, b?.apply === true); } catch (e) { return json(res, 409, { error: e.message }); }
    broadcast({ t: 'sync', status: view() });
    json(res, 200, { done });
  });
  route('POST', /^\/api\/claude-sync\/restore$/, async ({ req, res }) => {
    const b = await readBody(req);
    try { json(res, 200, syncClaude.restore(String(b?.id || ''))); } catch (e) { json(res, 400, { error: e.message }); }
  });
  // « Synchroniser » d'une session (menu de la session) : envoie ou récupère tout de suite sa conversation, même
  // si elle tourne (règle d'une conversation vide ici : reprise sur celle de l'autre machine) ; force = sans délai
  route('POST', /^\/api\/sessions\/(\w+)\/sync$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const cfg = config();
    if (!cfg) return json(res, 400, { error: 'synchronisation non configurée (Réglages › Synchronisation)' });
    if (!txOn()) return json(res, 400, { error: 'synchro des conversations désactivée (Réglages › Synchronisation)' });
    if (!s.syncId) return json(res, 400, { error: 'session pas encore synchronisée : elle part au prochain tour' });
    try {
      const R = (await fetchList()).get(s.syncId);
      const before = s.claudeSessionId;
      await locked(s.syncId, () => reconcile(cfg, s, R, true));
      saveState();
      json(res, 200, { ok: true, switched: s.claudeSessionId !== before, remote: R ? { origin: R.origin || '', at: rAt(R) } : null });
    } catch (e) { json(res, 502, { error: e.message }); }
  });
  route('POST', /^\/api\/sync\/wake$/, async ({ res }) => { closeLive(); liveId = ''; liveRetry = 0; live(); kick(); json(res, 200, { ok: true }); });
  route('POST', /^\/api\/sync\/now$/, async ({ req, res }) => {
    if (/[?&]ending=1\b/.test(req.url || '')) setEnding();
    checkCode(); live();
    try { await syncFresh(); } catch { }
    json(res, 200, viewFor(req));
  });
  // ---------------------------------------------------------------- machines de l'espace, place occupée
  route('GET', /^\/api\/sync\/machines$/, async ({ res }) => {
    if (!config()) return json(res, 200, { enabled: false, machines: [] });
    const me = { id: myMachineUid(), name: machine(), platform: process.platform, version: ctx.VERSION || '', engine: settings().memoryEngine || 'native', seen: status.lastOk || 0, me: true };
    const others = Object.entries(state.machines || {}).map(([id, m]) => ({ id, ...m })).sort((a, b) => b.seen - a.seen);
    let usage = null;
    try { usage = await call('GET', '/usage'); } catch { }
    json(res, 200, { enabled: true, machines: [me, ...others], usage });
  });
  // Retirer une machine de la liste (elle y revient si elle se synchronise encore : pour couper son accès,
  // changer de code).
  route('DELETE', /^\/api\/sync\/machines\/(csmcfg-machine-[0-9a-f]{12})$/, async ({ res, m }) => {
    const uid = m[1];
    if (!config() || uid === myMachineUid()) return json(res, 400, { error: 'impossible' });
    delete (state.machines || {})[uid];
    const updatedAt = stamp(uid);
    state.known[uid] = { deleted: true, updatedAt };
    state.outbox[uid] = { uid, data: {}, updatedAt, deleted: true, origin: machine() };
    saveState(); schedulePush();
    json(res, 200, { ok: true });
  });
  // Changer de code : tout est d'abord récupéré ici, puis l'ancien espace est effacé sur le serveur (les machines
  // restées sur l'ancien code reçoivent « code refusé »), et tout repart d'ici vers le nouvel espace. Les autres
  // machines saisissent le nouveau code ; elles y renvoient alors ce qu'elles ont.
  // Changement de code : annulable (POST /api/sync/rotate/cancel) tant que l'ancien espace n'est pas effacé ; l'ancien
  // code reste alors valable et rien n'a changé (un nouvel espace déjà créé reste vide, sans code connu de personne).
  // spare : espace déjà créé par un changement resté inachevé, repris au suivant (le serveur borne les créations par jour).
  // Machine que l'ancien espace ne reconnaît pas (403, 426 : après un vol) : elle n'a pas pu tout y lire. Le nouveau code est
  // pris quand même, et l'ancien espace n'est pas effacé : c'est à l'utilisateur de le supprimer (kept, old, account). Même
  // chose si la synchro d'avant n'a pas tout récupéré ou envoyé (partial) : rien n'est effacé tant que tout n'est pas ici.
  // Suppression faite mais réponse perdue : l'ancien code est refusé (401) à l'essai suivant, et le changement se termine
  // (asked, gardé dans l'état : aussi après un redémarrage)
  let rotating = null, spare = state.spare?.code ? { ...state.spare } : null;
  const keepSpare = v => { spare = v; if (v?.asked) state.spare = v; else delete state.spare; saveState(); };
  route('POST', /^\/api\/sync\/rotate\/cancel$/, async ({ res }) => {
    if (!rotating || rotating.past) return json(res, 409, { error: rotating ? 'trop tard : l’ancien espace est déjà effacé' : 'aucun changement de code en cours' });
    rotating.cancel = true; json(res, 200, { ok: true });
  });
  route('POST', /^\/api\/sync\/rotate$/, async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    const b = await readBody(req) || {};
    const cur = config();
    if (!cur) return json(res, 400, { error: 'synchronisation non configurée' });
    if (rotating) return json(res, 409, { error: 'changement de code déjà en cours' });
    const url = cur.url; // le serveur de l'espace actuel (celui du code, ou du réglage)
    const R = rotating = { cancel: false, past: false };
    const stop = () => { rotating = null; json(res, 409, { error: 'annulé : rien n’a changé, l’ancien code reste valable', cancelled: true }); };
    try {
    let kept = false, partial = false, deleted = false;
    const mine = sha256(spaceId(cur));
    const unknown = e => e.status === 403 || e.status === 426;
    try { await syncFresh(); if (status.lastError || status.catchingUp) kept = partial = true; } catch (e) { if (unknown(e)) kept = true; else if (e.status === 401 && spare?.asked && spare.old === mine) deleted = true; else { rotating = null; return json(res, 502, { error: 'synchronisation impossible avant le changement : ' + e.message }); } }
    if (R.cancel) return stop();
    let code = spare?.url === url ? spare.code : '';
    // code de secours : confirmé auprès du serveur avant d'être adopté. changed : l'ancien code a été remplacé par un autre (fait
    // sur une autre machine) ; l'adopter ouvrirait un espace mort, ou séparé
    const confirmCode = () => createSpace(url, { from: cur, code });
    const failed = e => { if (e.changed) keepSpare(null); return json(res, e.changed ? 409 : 502, { error: e.message }); };
    if (deleted) try { await confirmCode(); } catch (e) { rotating = null; return failed(e); }
    if (!code) try { code = await createSpace(url, { from: cur }); keepSpare({ url, code }); } catch (e) { rotating = null; return failed(e); }
    if (R.cancel) return stop();
    R.past = true;
    // le serveur n'efface l'ancien espace que si le nouveau existe toujours (409 sinon : expiré, ou remplacé par le changement
    // d'une autre machine) : un autre est alors créé, une fois
    const remove = () => { keepSpare({ url, code, old: mine, asked: true }); return call('DELETE', '/space', { why: 'changement', next: sha256(authKey(code)) }); };
    const another = async e => { if (e.changed) throw e; code = await createSpace(url, { from: cur }); keepSpare({ url, code }); };
    if (b.wipe !== false && !kept && !deleted) {
      try { await remove().catch(async e => { if (e.status !== 409) throw e; await another(e); await remove(); }); }
      catch (e) {
        if (unknown(e)) kept = true;
        else if (e.status === 401 && e.retried) try { await confirmCode(); } catch (x) { return failed(x); } // effacé, réponse perdue
        else if (e.changed) return failed(e);
        else return json(res, 502, { error: 'ancien espace non effacé : ' + e.message });
      }
    }
    // ancien espace gardé : le nouveau n'a pas été vérifié par la suppression
    if (kept && !deleted) try { await confirmCode().catch(e => { if (!e.status) throw e; return another(e); }); } catch (e) { return failed(e); }
    // code court si le serveur est celui du réglage, sinon code complet (avec l'adresse du serveur)
    const next = url === trimEndChars(server(), '/') ? formatCode(code) : encodeCode(url, code);
    ctx.patchSettings?.({ syncCode: next });
    checkCode(); // repart d'un état neuf, sans le code de secours : il est enregistré
    spare = null;
    sync().catch(() => { });
    json(res, 200, { code: next, ...(kept ? { kept: true, partial, old: cur.code, account: url + '/compte' } : {}) });
    } finally { if (rotating === R) rotating = null; }
  });
  // invite : code d'invitation d'un serveur privé ; from : espace actuel, dont la clé d'accès prouve le changement de code (le
  // compte garde son invitation). Demande sans réponse : le même code repart avec la même invitation, déjà prise peut-être
  let joining = state.joining?.code ? { ...state.joining } : null;
  function keepJoining(v) {
    joining = v;
    if (v) state.joining = v; else delete state.joining;
    saveState();
  }
  async function createSpace(url, { invite = '', from = null, code: again = '' } = {}) { // again : code déjà préparé, confirmé auprès du serveur
    await hw.prepare(url, { fresh: true });
    // gardé sur le disque jusqu'à ce que le code soit enregistré : une réponse perdue puis un redémarrage laissaient un compte créé
    // dont personne n'avait le code, et une invitation déjà prise
    const code = again || (invite && joining?.url === url && joining.invite === invite ? joining.code : newCode());
    if (invite) keepJoining({ url, invite, code });
    let r;
    try {
      r = await fetch(url + '/spaces', {
        method: 'POST', headers: { ...hw.headers(url), ...(from ? { ...baseHeaders(from), ...keyHeader(from) } : {}), 'content-type': 'application/json' },
        body: JSON.stringify({ auth: sha256(authKey(code)), ...(invite ? { invite } : {}) }), signal: AbortSignal.timeout(15000), redirect: 'manual',
      });
    } catch (e) { throw new Error('serveur de synchro injoignable : ' + e.message); }
    const b = await r.json().catch(() => ({}));
    if ((r.status === 403 && b.signup) || r.status === 400) keepJoining(null); // invitation refusée pour de bon
    if (again && r.status === 409 && (b.exists || /déjà existant/.test(b.error || ''))) return code; // serveur ouvert : toujours là
    if (!r.ok || b.ok !== true) throw Object.assign(new Error(b.error || (r.ok ? 'serveur de synchro à mettre à jour' : `serveur de synchro : HTTP ${r.status}`)), { status: r.status, changed: b.changed === true });
    return code;
  }

  // Nouveau code : tiré sur cette machine ; le serveur n'enregistre que l'empreinte de la clé d'accès.
  // L'interface l'enregistre ensuite dans syncCode.
  // serveur du réglage : inscription libre, sur invitation ou fermée ; identifiant de cette machine à donner à son propriétaire
  route('GET', /^\/api\/sync\/signup$/, async ({ req, res }) => {
    const url = config()?.url || trimEndChars(server(), '/');
    if (!okUrl(url)) return json(res, 200, { mode: 'open', contact: '', machineId: '' });
    json(res, 200, { ...await hw.info(url), machineId: req.headers['x-csm-remote'] ? '' : hw.id(url) });
  });
  route('POST', /^\/api\/sync\/code$/, async ({ req, res }) => {
    const invite = String((await readBody(req))?.invite || '').trim().slice(0, 40);
    const url = trimEndChars(server(), '/');
    if (!okUrl(url)) return json(res, 400, { error: 'adresse du serveur invalide (https exigé)' });
    try { json(res, 200, { code: formatCode(await createSpace(url, { invite })) }); } catch (e) { json(res, 502, { error: e.message }); }
  });

  const optsOf = () => ['syncGroups', 'syncTemplates', 'syncUsage', 'syncExtensions', 'syncPlugins', 'syncTranscripts', 'syncSessionMemory', ...Object.values(claudesync.KINDS).map(k => k.setting)].map(k => settings()[k] !== false);
  let lastOpts = optsOf();
  // synchro complète tout de suite (mise en pause) ; false si la synchro n'est pas configurée ou a échoué
  ctx.syncEnabled = () => !!config();
  // effacement de cette machine : connexion fermée, dossier partagé plus surveillé, tour en cours terminé (chacune de ses
  // requêtes suivantes est refusée par call) avant la première suppression : aucune n'est vue comme faite par l'utilisateur
  ctx.stopSync = async () => {
    closeLive(); clearTimeout(tickTimer); clearTimeout(pushTimer); clearTimeout(scanTimer);
    try { shareWatch?.w.close(); } catch { /* déjà fermé */ }
    shareWatch = null;
    let t; await Promise.race([Promise.all([running, leftover]).catch(() => { }), new Promise(r => { t = setTimeout(r, 20000); })]); clearTimeout(t);
    gen++; // un tour qui n'a pas fini n'écrit plus rien
  };
  ctx.sharePath = () => shareDir(); // réglé, même si sa synchro est coupée
  // machine vue récemment par la synchro (3 h) : « ouverte sur BUREAU » n'est pas affiché pour une machine éteinte depuis
  ctx.machineFresh = name => !!name && Object.values(state.machines || {}).some(m => m.name === name && Date.now() - (Number(m.seen) || 0) < 3 * 3600e3);
  ctx.syncApi = (method, p, body, opts) => call(method, p, body, false, opts || {}); // routes de sécurité (lib/wipe.js)
  ctx.syncNow = async () => { live(); if (!config()) return null; checkCode(); try { await syncFresh(); return !status.lastError; } catch { return false; } };
  ctx.syncChanged = () => {
    checkCode(); // nouveau code : remise à zéro tout de suite, pas au prochain cycle
    msOffer.next = 0; // option du compte relue au prochain tour
    live();
    const now = optsOf();
    if (now.some((on, i) => on && !lastOpts[i])) { state.cursor = 0; saveState(); }
    lastOpts = now;
    if (!scanTimer) scanTimer = setTimeout(scan, 300);
    if (settings().syncMinutes !== lastMinutes) planTick();
  };
  let tickTimer = null, lastMinutes;
  const planTick = () => {
    clearTimeout(tickTimer);
    lastMinutes = settings().syncMinutes;
    tickTimer = setTimeout(tick, interval(lastMinutes));
    tickTimer.unref?.();
  };
  const tick = () => { planTick(); checkCode(); live(); sync().catch(() => { }); };
  // Noms, groupes, épinglage… des autres machines : relevés toutes les 30 s (liste des sessions seulement,
  // quelques octets), sans attendre la synchro complète (conversations, mémoire) réglée en minutes.
  const quick = setInterval(() => {
    if (ctx.isWiping?.()) return;
    live(); // code saisi, changé ou retiré : connexion temps réel suivie
    if (running || leftover || !config()) return;
    running = (async () => { await pull(); if (Object.keys(state.outbox).length) await push(); })()
      .catch(() => { }).finally(() => { running = null; });
  }, Number(process.env.CSM_SYNC_QUICK) || 30e3);
  quick.unref?.();
  setTimeout(tick, Number(process.env.CSM_SYNC_DELAY) || 2000);
};

module.exports.planTwins = planTwins;
module.exports.decodeCode = decodeCode;
module.exports.encodeCode = encodeCode;
module.exports.DEFAULT_SERVER = DEFAULT_SERVER;
module.exports.OLD_SERVER_HASHES = OLD_SERVER_HASHES;
module.exports.parseRoots = parseRoots;
module.exports.toPortable = toPortable;
module.exports.fromPortable = fromPortable;
module.exports.seal = seal;
module.exports.unseal = unseal;
module.exports.sealAsync = sealAsync;
module.exports.unsealAsync = unsealAsync;
module.exports.txVersion = txVersion;
module.exports.fileVersion = fileVersion;
module.exports.sealFileParts = sealFileParts;
module.exports.openPartsTo = openPartsTo;
module.exports.atLeast = atLeast;
module.exports.authKey = authKey;
module.exports.wipeSign = wipeSign;
module.exports.wipeSignOk = wipeSignOk;
module.exports.rescueCode = rescueCode;
module.exports.rescueAuth = rescueAuth;
module.exports.sealJson = sealJson;
module.exports.openJson = openJson;
module.exports.safeArgs = safeArgs;
module.exports.cleanMeta = cleanMeta;
