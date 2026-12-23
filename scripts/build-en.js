'use strict';
// Page d'accueil anglaise (docs/en.html) : contenu de scripts/site-en.html, style, icônes et scripts repris de docs/index.html.
// Usage : npm run site (écrit) ; node scripts/build-en.js --check (code 1 si la page est en retard ; test/site.test.js)
const fs = require('fs');
const path = require('path');

const { frame, versions, VERSIONS } = require('./build-site');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'en.html');
const TITLE = 'Kalyxo Sessions — all your Claude Code sessions in one window';
const DESC = 'Free app for Windows and macOS: run all your Claude Code sessions in one window. See which ones are working, done or waiting for you.';
// textes des scripts et de l'en-tête ; un texte absent de la page française arrête la construction
const WORDS = [
  ['<html lang="fr">', '<html lang="en">'], [/<title>[^<]*<\/title>/, `<title>${TITLE}</title>`], [/<meta name="description" content="[^"]*">/, `<meta name="description" content="${DESC}">`],
  [/<meta property="og:description" content="[^"]*">/, '<meta property="og:description" content="All your Claude Code sessions in one window. Windows & macOS, free.">'],
  ["'pour Windows'", "'for Windows'"], ["'pour macOS'", "'for macOS'"], ['(Apple Silicon et Intel)`', '(Apple Silicon and Intel)`'],
  ["'Précédent'", "'Previous'"], ["'Suivant'", "'Next'"], ["|| 'Fonctions'", "|| 'Features'"],
];

// nouveautés en anglais (scripts/news-en.json) : les mêmes versions et le même nombre de lignes que la page française
function news(body, md, en) {
  const list = versions(md).slice(0, VERSIONS).map(x => {
    if (en[x.v]?.length !== x.lines.length) throw new Error(`scripts/news-en.json : ${x.v} à traduire (${x.lines.length} lignes : ${x.lines.join(' | ')})`);
    return { ...x, lines: en[x.v] };
  });
  return frame(body, list, 'en-GB');
}
function build(fr, body) {
  const a = fr.indexOf('<header>'), b = fr.indexOf('</footer>') + '</footer>'.length;
  if (a < 0 || b < a) throw new Error('docs/index.html : en-tête ou pied de page introuvable');
  let head = fr.slice(0, a), tail = fr.slice(b);
  for (const [from, to] of WORDS) {
    const h = head.replace(from, () => to), t = tail.replace(from, () => to);
    if (h === head && t === tail) throw new Error(`docs/index.html : texte à traduire introuvable (${from})`);
    head = h; tail = t;
  }
  return head + body.trim() + tail;
}

module.exports = { build, news };
if (require.main === module) {
  const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replaceAll('\r\n', '\n');
  const html = build(read('docs', 'index.html'), news(read('scripts', 'site-en.html'), read('CHANGELOG.md'), JSON.parse(read('scripts', 'news-en.json'))));
  if (process.argv.includes('--check')) { if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== html) { console.error('docs/en.html en retard : npm run site'); process.exit(1); } }
  else { fs.writeFileSync(OUT, html); console.log('docs/en.html : page anglaise à jour'); }
}
