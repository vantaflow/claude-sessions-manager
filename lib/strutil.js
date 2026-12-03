'use strict';
// Retire de la fin d'un texte tous les caractères appartenant à `chars` (équivalent de .replace(/[chars]+$/, ''),
// sans retour arrière quadratique sur les longues suites).
function trimEndChars(text, chars) {
  const s = String(text);
  let e = s.length;
  while (e > 0 && chars.includes(s[e - 1])) e--;
  return e === s.length ? s : s.slice(0, e);
}
module.exports = { trimEndChars };
