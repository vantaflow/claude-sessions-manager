'use strict';
// Retire les séquences d'échappement ANSI (CSI, OSC, échappements à deux caractères) d'une sortie de terminal.
// Même résultat que /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|\x1b[@-_]/g, sans retour arrière
// quadratique : une séquence OSC se termine au premier BEL ; sans BEL, à la dernière ESC \ du texte.
const ESC = String.fromCharCode(27), BEL = String.fromCharCode(7);
const CSI = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'y');
const ST = ESC + '\\';

function stripAnsi(text) {
  const s = String(text);
  let i = s.indexOf(ESC);
  if (i < 0) return s;
  const lastST = s.lastIndexOf(ST);
  let out = '', from = 0, bel = -2; // bel : premier BEL à partir du début du corps de l'OSC courant (-1 : aucun)
  while (i >= 0) {
    let end = -1;
    CSI.lastIndex = i;
    const m = CSI.exec(s);
    if (m) end = i + m[0].length;
    else if (s[i + 1] === ']') {
      if (bel !== -1 && bel < i + 2) bel = s.indexOf(BEL, i + 2);
      if (bel !== -1) end = bel + 1;
      else if (lastST >= i + 2) end = lastST + 2;
    }
    if (end < 0) { const c = s.charCodeAt(i + 1); if (c >= 0x40 && c <= 0x5f) end = i + 2; }
    if (end < 0) { i = s.indexOf(ESC, i + 1); continue; }
    out += s.slice(from, i); from = end;
    i = s.indexOf(ESC, end);
  }
  return out + s.slice(from);
}

module.exports = { stripAnsi };
