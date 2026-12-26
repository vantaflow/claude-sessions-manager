'use strict';
// Rapporteur de `node --test` : sur GitHub, chaque test en échec devient une annotation, lisible sans ouvrir le journal.
// Le format par défaut de Node 22 hors terminal met « # » devant ce qu'un test écrit : GitHub n'y reconnaît plus ses annonces.
const clean = s => String(s).replace(/\x1b\[[0-9;]*m/g, '').replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A'); // eslint-disable-line no-control-regex
const title = s => clean(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

module.exports = async function* annonce(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:fail' || !process.env.GITHUB_ACTIONS) continue;
    const e = data.details?.error, cause = e?.cause;
    if (e?.failureType === 'subtestsFailed') continue; // le groupe ou le fichier : ses tests en échec sont déjà annoncés
    yield `\n::error title=${title(data.name.slice(0, 120))}::${clean(String(cause?.message || cause || e?.message || 'échec').slice(0, 3000))}\n`;
  }
};
