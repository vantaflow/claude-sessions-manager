'use strict';
// Longueur approchée du texte en cours de saisie dans l'invite de Claude : Entrée, Ctrl+C ou Ctrl+U la remettent à
// zéro, Retour arrière la réduit, une séquence d'échappement (flèches…) ne compte pas, un collage compte.
const ESC_CHAR = String.fromCodePoint(27);
const PASTE_MARKS = new RegExp(String.raw`${ESC_CHAR}\[20[01]~`, 'g'); // début / fin de collage
// flèches, souris (« [<35;10;20M »), et réponses du terminal à Claude (couleurs, version : « ]11;rgb:… », « P>|… ») : jamais du texte tapé
const ESC_SEQ = new RegExp(String.raw`${ESC_CHAR}(?:[\]P^_X][^\x07${ESC_CHAR}]*(?:\x07|${ESC_CHAR}\\)?|\[[0-9;:?<>=]*[ -/]*[@-~]|O.|.)?`, 'g');
function draftAfter(len, d) {
  const sub = d.replace(PASTE_MARKS, '');
  const cut = Math.max(sub.lastIndexOf('\r'), sub.lastIndexOf('\x03'), sub.lastIndexOf('\x15'));
  if (cut >= 0) { len = 0; d = sub.slice(cut + 1); } else d = sub;
  d = d.replace(ESC_SEQ, '');
  for (const ch of d) {
    if (ch === '\x7f' || ch === '\b') len = Math.max(0, len - 1);
    else if (ch >= ' ' || ch === '\n') len++;
  }
  return len;
}
module.exports = { draftAfter };
