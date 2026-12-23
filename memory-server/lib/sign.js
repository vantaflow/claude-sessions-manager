'use strict';
// Signature des appels du Worker au service mémoire (D-2, D-14′). Chaîne signée (identique à
// sync-worker/src/memory-service.js) :
//   csm-mem-v1\n<MÉTHODE>\n<chemin+requête>\n<espace>\n<horodatage ms>\n<sha256 hex du corps>
// HMAC-SHA256 par le secret partagé MEMORY_SECRET, en hex, dans x-memory-sig ; espace dans x-memory-space,
// horodatage dans x-memory-ts. Refusé : en-tête absent ou mal formé, horodatage à plus de 60 s, signature différente
// (comparaison à temps constant). L'espace retenu est celui qui a été signé. Un appel rejoué dans les 60 s passe
// (service joint seulement en local par le Worker).
const crypto = require('crypto');

const VERSION = 'csm-mem-v1';
const SKEW_MS = 60e3;
const SIG = /^[0-9a-f]{64}$/, TS = /^\d{1,16}$/;

const sha256 = body => crypto.createHash('sha256').update(body == null ? '' : body).digest('hex');
const canonical = ({ method, path, space, ts, bodyHash }) => [VERSION, method, path, space, ts, bodyHash].join('\n');
const sign = (secret, { method, path, space, ts, body }) =>
  crypto.createHmac('sha256', secret).update(canonical({ method, path, space, ts, bodyHash: sha256(body) })).digest('hex');
// preuve d'un effacement réussi (x-memory-confirm), liée au compte et à l'instant de la demande : le Worker n'oublie une
// demande que sur cette preuve (revue sécurité de S-06, SEC-6 ; même chaîne dans sync-worker/src/memory-service.js)
const confirm = (secret, { space, ts }) => crypto.createHmac('sha256', secret).update(['csm-mem-v1-efface', space, ts].join('\n')).digest('hex');
// en-têtes d'un appel signé (Worker d'essai, tests)
function headers(secret, { method, path, space, body, ts = Date.now() }) {
  return { 'x-memory-space': space, 'x-memory-ts': String(ts), 'x-memory-sig': sign(secret, { method, path, space, ts, body }) };
}

// en-têtes lisibles avant de lire le corps : rien n'est lu d'un appel sans signature ni horodatage valides
function precheck(h, now = Date.now()) {
  const space = h['x-memory-space'] ?? '', ts = h['x-memory-ts'], sig = h['x-memory-sig'];
  if (typeof space !== 'string' || typeof ts !== 'string' || typeof sig !== 'string') return false;
  if (!TS.test(ts) || !SIG.test(sig)) return false;
  return Math.abs(now - Number(ts)) <= SKEW_MS;
}
// appel complet (corps lu) : espace signé si tout concorde, sinon null
function verify(secret, { method, path, headers: h, body, now = Date.now() }) {
  if (!precheck(h, now)) return null;
  const space = h['x-memory-space'] ?? ''; // absent : chaîne vide signée (refusée ensuite comme espace invalide)
  const want = Buffer.from(sign(secret, { method, path, space, ts: h['x-memory-ts'], body }), 'hex');
  const got = Buffer.from(h['x-memory-sig'], 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? space : null;
}

module.exports = { VERSION, SKEW_MS, sha256, canonical, sign, confirm, headers, precheck, verify };
