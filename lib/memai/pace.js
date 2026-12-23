'use strict';
// Long travail écrit une seule fois comme générateur (un yield par petite étape), puis mené d'une traite (app, qui attend le
// résultat) ou par tranches qui rendent la main (service mémoire du serveur : un gros compte ne bloque pas les autres).
const SLICE_MS = 12;
function atOnce(gen) { for (;;) { const s = gen.next(); if (s.done) return s.value; } }
async function sliced(gen, ms = SLICE_MS) {
  for (;;) {
    const end = performance.now() + ms;
    do { const s = gen.next(); if (s.done) return s.value; } while (performance.now() < end);
    await new Promise(r => setImmediate(r));
  }
}
module.exports = { atOnce, sliced };
