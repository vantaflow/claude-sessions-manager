'use strict';
// Fichier d'extension signé, et chiffré en option (`.csmx-ext`), pour un dépôt à une adresse publique : version, date,
// contenu, signature de l'ensemble. Le serveur qui l'héberge ne peut ni le lire (AES-256-GCM, clé `updateKey` donnée
// avec le fichier d'origine) ni le modifier (ed25519, clé publique `updateSigner`). La signature est vérifiée AVANT de
// déchiffrer ou de lire le contenu.
const crypto = require('crypto');

const MAX_ENVELOPE = 256 * 1024; // même borne que toute réponse (lib/extfetch.js)
const VERSION = /^[\w.+-]{1,20}$/, B64 = /^[A-Za-z0-9_-]+$/;
const FUTURE = 24 * 3600e3; // horloge de l'auteur en avance : un jour au plus (sinon ses versions suivantes seraient refusées)

// clé de 32 octets en base64 ou base64url → forme unique (base64url), ou '' si invalide
function normKey(v) {
  if (typeof v !== 'string' || !/^[A-Za-z0-9+/_-]{43}=?$/.test(v)) return '';
  const b = Buffer.from(v, 'base64url');
  return b.length === 32 ? b.toString('base64url') : '';
}
const newKey = () => crypto.randomBytes(32).toString('base64url');
// paire de signature : { secret (graine, à garder au coffre), signer (publique) }
function newSigner() {
  const j = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  return { secret: j.d, signer: j.x };
}
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex'); // en-tête DER d'une clé privée ed25519
function privateOf(secret) {
  const s = normKey(secret);
  if (!s) throw new Error('clé de signature invalide');
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(s, 'base64url')]), format: 'der', type: 'pkcs8' });
}
const signerOf = secret => crypto.createPublicKey(privateOf(secret)).export({ format: 'jwk' }).x;

const header = e => `csm-extension\n${e.csmx}\n${e.v}\n${e.at}\n${e.enc}\n${e.iv}\n`;
const signed = e => Buffer.from(header(e) + e.data);

function seal(text, { version, at = Date.now(), key = '', secret }) {
  if (!VERSION.test(version || '')) throw new Error('version invalide pour une publication (lettres, chiffres, « . », « - », « + »)');
  const e = { csmx: 1, v: version, at, enc: key ? 'aes-256-gcm' : 'none', iv: '', data: '' };
  if (key) {
    const iv = crypto.randomBytes(12);
    e.iv = iv.toString('base64url');
    const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
    c.setAAD(Buffer.from(header(e)));
    e.data = Buffer.concat([c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64url');
  } else e.data = Buffer.from(text, 'utf8').toString('base64url');
  e.sig = crypto.sign(null, signed(e), privateOf(secret)).toString('base64url');
  const out = JSON.stringify(e);
  if (Buffer.byteLength(out) > MAX_ENVELOPE) throw new Error('extension trop grosse pour être publiée (environ 190 Ko au plus)');
  return out;
}

// texte reçu → enveloppe, ou null (fichier ordinaire)
function parseEnvelope(text) {
  let e; try { e = JSON.parse(text); } catch { return null; }
  return e && typeof e === 'object' && !Array.isArray(e) && 'csmx' in e ? e : null;
}

// → { text, version, at }. after : date de la dernière version signée acceptée (rejeu d'une plus ancienne refusé)
function open(e, { signer, key = '', after = 0, now = Date.now() }) {
  if (!normKey(signer)) throw new Error('signataire inconnu : importe d’abord le fichier reçu de l’auteur');
  if (e.csmx !== 1) throw new Error('fichier signé d’un format non pris en charge : mets Kalyxo à jour');
  const str = (v, re) => typeof v === 'string' && re.test(v);
  if (!str(e.v, VERSION) || !Number.isSafeInteger(e.at) || e.at <= 0 || !['none', 'aes-256-gcm'].includes(e.enc)
    || !(e.enc === 'none' ? e.iv === '' : str(e.iv, /^[A-Za-z0-9_-]{16}$/)) || !str(e.data, B64) || !str(e.sig, /^[A-Za-z0-9_-]{86}$/)) throw new Error('fichier signé invalide');
  const pub = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: normKey(signer) }, format: 'jwk' });
  let ok = false; try { ok = crypto.verify(null, signed(e), pub, Buffer.from(e.sig, 'base64url')); } catch { }
  if (!ok) throw new Error('signature refusée : le fichier ne vient pas de l’auteur de cette extension');
  if (e.at < after) throw new Error('version plus ancienne refusée');
  if (e.at > now + FUTURE) throw new Error('date de publication dans le futur : refusée');
  const data = Buffer.from(e.data, 'base64url');
  if (e.enc === 'none') {
    if (key) throw new Error('fichier non chiffré alors qu’une clé est prévue : refusé');
    return { text: data.toString('utf8'), version: e.v, at: e.at };
  }
  if (!normKey(key)) throw new Error('clé de lecture absente : demande le fichier complet à l’auteur');
  if (data.length < 17) throw new Error('fichier signé invalide');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(normKey(key), 'base64url'), Buffer.from(e.iv, 'base64url'), { authTagLength: 16 });
    d.setAAD(Buffer.from(header(e))); d.setAuthTag(data.subarray(-16));
    return { text: Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).toString('utf8'), version: e.v, at: e.at };
  } catch { throw new Error('clé de lecture refusée : elle a changé, demande le nouveau fichier à l’auteur'); }
}

module.exports = { normKey, newKey, newSigner, signerOf, seal, open, parseEnvelope };
