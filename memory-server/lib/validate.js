'use strict';
// Validation des entrées du service mémoire (D-10′) : espace = hex de 64 caractères (empreinte de l'espace côté
// Worker, src/index.js HEX64) ; identifiants = mêmes regex que les routes locales (lib/memai/index.js) : écriture
// d'une fiche ITEM, lecture d'une fiche ou d'une observation REF (« <id>:<n> »).
const SPACE = /^[0-9a-f]{64}$/;
const ITEM = /^[\w-]{6,60}$/;
const REF = /^[\w-]{6,60}(?::\d{1,6})?$/;
const BODY_MAX = 2 * 1024 * 1024; // D-5′ : plafond par fiche (au-delà de ce que store.js garde d'une fiche)

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// corps brut, 2 Mo au plus : lu une fois, avant la vérification de la signature (sha256 du corps), puis analysé par
// parseJson. Au-delà (annoncé ou constaté en cours d'envoi, morceaux sans content-length compris) : 413 tout de suite,
// sans attendre la fin de l'envoi ; close : la connexion est coupée peu après la réponse (app.js)
function readBody(req, max = BODY_MAX) {
  return new Promise((ok, ko) => {
    const tooBig = () => Object.assign(new HttpError(413, 'corps trop gros'), { close: true });
    if (Number(req.headers['content-length']) > max) return ko(tooBig());
    const parts = []; let size = 0;
    const onData = c => {
      size += c.length;
      if (size <= max) return parts.push(c);
      req.off('data', onData); ko(tooBig());
    };
    req.on('data', onData);
    req.on('error', () => ko(new HttpError(400, 'corps illisible')));
    req.on('end', () => ok(Buffer.concat(parts)));
  });
}
// message d'erreur fixe : jamais celui de JSON.parse, qui recopie une partie de l'entrée
function parseJson(buf) {
  try { return JSON.parse(buf.toString('utf8') || 'null'); } catch { throw new HttpError(400, 'JSON invalide'); }
}

module.exports = { SPACE, ITEM, REF, BODY_MAX, HttpError, readBody, parseJson };
