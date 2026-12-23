// Code de synchro → clé d'accès, dans le navigateur (même dérivation que l'app, lib/sync.js authKey : HKDF-SHA256, sel
// « csm-auth », info « v2 », 32 octets). Le code ne quitte jamais le navigateur : seule la clé part. Script partagé par
// la page Mon compte (src/account-page.js) et la page d'autorisation du MCP (src/oauth-page.js).
export const SYNC_CODE_JS = String.raw`function normalize(c) {
  var k = String(c || '').toUpperCase().replace(/[\s-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(k) ? k : String(c || '').trim(); // codes d'avant la 3.8 : tels quels
}
async function accessKey(code) {
  var te = new TextEncoder();
  var base = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveBits']);
  var bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('csm-auth'), info: te.encode('v2') }, base, 256);
  return Array.prototype.map.call(new Uint8Array(bits), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}
`;
