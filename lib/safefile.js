'use strict';
// Lecture bornée d'un petit fichier venu d'un dossier non fiable (dépôt cloné) : fichier ordinaire seulement
// (jamais /dev/zero, FIFO, socket, dossier), taille bornée, lu sur le descripteur ouvert, jamais bloquant.
// follow: false refuse aussi les liens symboliques (lstat, puis O_NOFOLLOW à l'ouverture quand il existe).
const fs = require('fs');

// → { text } | { absent: true } (n'existe pas) | { refused: true } (lien refusé, pas un fichier ordinaire, trop gros, illisible)
function readBounded(file, max = 1e6, { follow = true } = {}) {
  if (!follow) {
    try { if (fs.lstatSync(file).isSymbolicLink()) return { refused: true }; } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? { absent: true } : { refused: true }; }
  }
  let fd = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (follow ? 0 : fs.constants.O_NOFOLLOW || 0));
    const s = fs.fstatSync(fd);
    if (!s.isFile() || s.size > max) return { refused: true };
    const buf = Buffer.alloc(s.size);
    const n = fs.readSync(fd, buf, 0, s.size, 0);
    return { text: buf.toString('utf8', 0, n) };
  } catch (e) {
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? { absent: true } : { refused: true };
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* déjà fermé */ } }
}
// texte du fichier, ou '' (absent, refusé)
const readSmall = (file, max = 1e6, opts) => readBounded(file, max, opts).text ?? '';
// fichier du dossier d'une session (dépôt cloné, non fiable) : fichier ordinaire de 256 Kio au plus, liens refusés
const UNTRUSTED_MAX = 256 * 1024;
const readUntrusted = file => readBounded(file, UNTRUSTED_MAX, { follow: false });

module.exports = { readBounded, readSmall, readUntrusted, UNTRUSTED_MAX };
