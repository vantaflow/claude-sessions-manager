'use strict';
// Hub de savoir : secrets masqués dans un document AVANT son découpage (un jeton coupé en deux ne serait plus reconnu).
// Clés privées, valeurs du coffre, « clé: valeur » des fichiers de configuration (JSON, YAML, .ini…), puis les motifs de la
// mémoire (lib/memai/redact.js). Dans le doute, masqué. Aucune expression à retour en arrière non borné.
const { maskText, MASK, MAX_TEXT } = require('../memai/redact');

const PEM = /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[^]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g;
const NAMES = 'password|passwd|passphrase|pwd|mots? de passe|mot[-_]de[-_]passe|mdp|secret|token|jeton|api[-_ ]?key|access[-_ ]?key|private[-_ ]?key|connection[-_ ]?string';
// nom (avec ce qui l'entoure : DB_PASSWORD, apiKeyProd), séparateur, puis valeur entre guillemets ou premier mot
const PAIR = new RegExp(String.raw`((?:${NAMES})[\w-]{0,24}["']?\s{0,4}(?:[:=]|=>)\s{0,4})("[^"\n]{3,2000}"|'[^'\n]{3,2000}'|[^\s"',;{}()\[\]]{4,2000})`, 'gi');
const SLICE = MAX_TEXT - 384;

// où couper une tranche commencée en i, sans couper un mot : fin de ligne, sinon espace ou séparateur
function cutAt(text, i) {
  const end = i + SLICE;
  if (end >= text.length) return text.length;
  const nl = text.lastIndexOf('\n', end);
  if (nl > i) return nl + 1;
  for (let k = end; k > i + SLICE / 2; k--) if (/[\s,;"']/.test(text[k - 1])) return k;
  return end;
}
function* slices(text) {
  for (let i = 0; i < text.length;) {
    const end = cutAt(text, i);
    yield text.slice(i, end);
    i = end;
  }
}
function maskAll(text, values = []) {
  let s = text.replace(PEM, MASK);
  for (const v of values.filter(x => typeof x === 'string' && x.length >= 8).sort((a, b) => b.length - a.length)) if (s.includes(v)) s = s.split(v).join(MASK);
  let out = '';
  for (const part of slices(s)) out += maskText(part.replace(PAIR, `$1${MASK}`), []);
  return out;
}

// texte d'une page HTML, en un seul passage (une expression serait très lente sur une page piégée)
function htmlText(s) {
  const low = s.replace(/[A-Z]/g, c => c.toLowerCase()); // même longueur
  let out = '', i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) return out + s.slice(i);
    out += s.slice(i, lt) + ' ';
    const tag = ['script', 'style'].find(t => low.startsWith(t, lt + 1) && !/[a-z0-9-]/.test(low[lt + 1 + t.length] || ''));
    const from = tag ? low.indexOf('</' + tag, lt) : lt, gt = from < 0 ? -1 : s.indexOf('>', from);
    if (gt < 0) return out; // balise jamais fermée
    i = gt + 1;
  }
  return out;
}
module.exports = { maskAll, htmlText };
