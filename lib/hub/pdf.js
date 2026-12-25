'use strict';
// Texte d'un PDF (Hub de savoir), une section par page ; null : illisible, protégé par un mot de passe, trop long ou trop lourd.
// « » : pages sans texte (numérisation). Un seul à la fois.
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const TIMEOUT = 30e3, MEMORY_MB = 512;
let last = Promise.resolve();
const one = (data, timeout) => new Promise(ok => {
  const w = new Worker(path.join(__dirname, 'pdf-worker.js'), { workerData: new Uint8Array(data), resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB }, stdout: true, stderr: true });
  const timer = setTimeout(() => end(null), timeout);
  const end = v => { clearTimeout(timer); ok(v); void w.terminate(); };
  w.once('message', end); w.once('error', () => end(null)); w.once('exit', () => end(null));
});
function pdfText(data, { timeout = TIMEOUT } = {}) {
  if (data.subarray(0, 1024).indexOf('%PDF-') < 0) return Promise.resolve(null);
  const run = last.then(() => one(data, timeout));
  last = run;
  return run;
}
module.exports = { pdfText };
