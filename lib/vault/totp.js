'use strict';
// Code TOTP à 6 chiffres (RFC 6238 : HMAC-SHA1, pas de 30 s), calculé ici pour le raccourci « Back-office ↗ » : le
// secret du back-office reste dans le coffre, seul le code du moment part dans l'adresse ouverte (après le #).
// Même calcul que sync-worker/src/security.js (totp).
const crypto = require('crypto');

function base32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', clean = String(s || '').toUpperCase().replaceAll(/[^A-Z2-7]/g, '');
  let bits = '';
  const out = [];
  for (const c of clean) bits += A.indexOf(c).toString(2).padStart(5, '0');
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

function totp(secret, now = Date.now()) {
  const key = base32(secret);
  if (key.length < 10) return '';
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const h = crypto.createHmac('sha1', key).update(msg).digest(), o = h[19] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}

module.exports = { totp, base32 };
