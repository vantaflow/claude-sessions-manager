'use strict';
// Texte d'un PDF, dans un fil à part (lib/hub/pdf.js) : mémoire et temps bornés, un fichier piégé n'arrête que ce fil. pdf.js
// (Mozilla) sans affichage : ni script du document, ni police, ni image, ni adresse extérieure.
const { parentPort, workerData } = require('node:worker_threads');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MAX_PAGES = 500, MAX_TEXT = 2e6;
// objets du navigateur que pdf.js cherche au chargement, inutiles pour lire du texte
for (const n of ['DOMMatrix', 'Path2D', 'ImageData']) globalThis[n] ??= function absent() { /* jamais appelé pour lire du texte */ };

// lignes d'une page : un saut de ligne quand pdf.js en signale un ou quand la hauteur change
function lines(items) {
  let out = '', y = null;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const at = it.transform?.[5];
    if (y !== null && at !== undefined && Math.abs(at - y) > 2 && !out.endsWith('\n')) out += '\n';
    if (at !== undefined && it.str.trim()) y = at;
    out += it.str + (it.hasEOL ? '\n' : '');
  }
  return out.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}
async function read(data) { // cMapUrl : pdf.js exige un « / » à la fin, Windows compris
  const base = path.dirname(require.resolve('pdfjs-dist/package.json')), url = p => pathToFileURL(path.join(base, p)).href;
  const lib = await import(url('legacy/build/pdf.min.mjs'));
  lib.GlobalWorkerOptions.workerSrc = url('legacy/build/pdf.worker.min.mjs');
  const doc = await lib.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, stopAtErrors: false, verbosity: 0, cMapUrl: base.replaceAll('\\', '/') + '/cmaps/', cMapPacked: true }).promise;
  let text = '';
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && text.length < MAX_TEXT; n++) {
    const page = await doc.getPage(n), t = lines((await page.getTextContent()).items);
    if (t) text += `# Page ${n}\n${t}\n`;
    page.cleanup();
  }
  return text.slice(0, MAX_TEXT);
}
read(workerData).then(t => parentPort.postMessage(t), () => parentPort.postMessage(null));
