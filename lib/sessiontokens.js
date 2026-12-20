'use strict';
// Jetons donnés aux sessions (hooks, MCP csm-memoire), un par session (S-06) : HMAC de l'id avec un secret gardé en
// mémoire seulement. Index jeton → id (C-9) : une recherche par requête au lieu d'une comparaison par session ;
// entrée purgée quand la session n'existe plus (à la suppression, ou à la première lecture qui la trouve absente).
const crypto = require('node:crypto');

const TOKEN = /^[0-9a-f]{64}$/;

function createSessionTokens(secret, sessions) {
  const byId = new Map(), byToken = new Map();
  function tokenFor(id) {
    let t = byId.get(id);
    if (!t) {
      t = crypto.createHmac('sha256', secret).update('csm-session\0' + id).digest('hex');
      byId.set(id, t); byToken.set(t, id);
    }
    return t;
  }
  function drop(id) {
    const t = byId.get(id);
    if (t !== undefined) { byId.delete(id); byToken.delete(t); }
  }
  // session à qui ce jeton a été donné, ou null ; jeton de 64 caractères hexadécimaux, comparé en temps constant
  // au jeton recalculé (l'index ne fait que trouver le candidat)
  function sessionOf(tk) {
    if (typeof tk !== 'string' || !TOKEN.test(tk)) return null;
    const id = byToken.get(tk);
    if (id === undefined) return null;
    const s = sessions.get(id);
    if (!s) { drop(id); return null; }
    const want = crypto.createHmac('sha256', secret).update('csm-session\0' + id).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(tk), Buffer.from(want)) ? s : null;
  }
  return { tokenFor, sessionOf, drop, size: () => byId.size };
}

module.exports = { createSessionTokens };
