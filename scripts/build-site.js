'use strict';
// Rubrique « Quoi de neuf » de la page d'accueil (docs/index.html), tirée du CHANGELOG : toujours celle des dernières versions.
// Usage : npm run site (écrit) ; node scripts/build-site.js --check (code 1 si la page est en retard ; test/site.test.js)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERSIONS = 8, LINES = 4; // versions montrées (elles défilent), lignes de chacune
const MARK = ['<!-- quoi de neuf : début (npm run site) -->', '<!-- quoi de neuf : fin -->'];
const PILL = ['<!-- version : début -->', '<!-- version : fin -->'];
const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
// texte d'une ligne du journal : code et gras seulement
const inline = s => esc(s).split('`').map((x, i) => (i % 2 ? `<code>${x}</code>` : x)).join('').split('**').map((x, i) => (i % 2 ? `<b>${x}</b>` : x)).join('');

// le journal dit souvent « CSM » : sur le site, le nom du produit (dossier « Kalyxo Drive », commandes /csm: et variables gardés)
const brand = s => s.replace(/(?<![\w/.:#-]|« )CSM(?! Partage| Sync|[\w/-])/g, 'Kalyxo');
// première phrase seulement : le détail est dans le journal complet
const first = s => { const i = s.search(/[.] [A-ZÀ-Ý«]/); return i > 0 ? s.slice(0, i + 1) : s; };

// versions publiées du journal (« Non publié » ignoré) : { v, date, lines } ; ajouts d'abord, puis changements et corrections.
// Lignes propres à l'auto-hébergement ou aux tests laissées au journal complet
function versions(md) {
  const out = [];
  let cur = null, part = '';
  for (const l of md.split('\n')) {
    const h = /^## \[(\d[\w.]*)\] — (\d{4}-\d{2}-\d{2})/.exec(l);
    if (h) { cur = { v: h[1], date: h[2], parts: {} }; out.push(cur); part = ''; }
    else if (l.startsWith('## ')) cur = null;
    else if (l.startsWith('### ')) part = l.slice(4).trim();
    else if (cur && l.startsWith('- ') && !/^- (Auto-hébergement|Tests?)\b/.test(l)) (cur.parts[part] ||= []).push(brand(first(l.slice(2).trim())));
  }
  return out.map(x => ({ v: x.v, date: x.date, lines: ['Ajouté', 'Modifié', 'Corrigé', 'Sécurité', 'Retiré'].flatMap(k => x.parts[k] || []).slice(0, LINES) })).filter(x => x.lines.length);
}
const day = (d, lang) => new Date(d + 'T12:00:00Z').toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
function between(html, [a, b], body) {
  const i = html.indexOf(a), j = html.indexOf(b);
  if (i < 0 || j < i) throw new Error('repère absent de docs/index.html : ' + a);
  return html.slice(0, i + a.length) + body + html.slice(j);
}
// list posée entre les repères d'une page ; lang : dates
function frame(html, list, lang) {
  const body = list.map((x, i) => `\n      <article class="rel${i ? '' : ' last'}"><h3>${x.v} <time datetime="${x.date}">${day(x.date, lang)}</time></h3><ul>${x.lines.map(l => `<li>${inline(l)}</li>`).join('')}</ul></article>`).join('');
  return between(between(html, MARK, body + '\n      '), PILL, `Version ${list[0].v}`);
}
const build = (html, md) => frame(html, versions(md).slice(0, VERSIONS), 'fr-FR');
module.exports = { versions, build, frame, VERSIONS };

if (require.main === module) {
  const file = path.join(ROOT, 'docs', 'index.html'), html = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const next = build(html, fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n'));
  if (process.argv.includes('--check')) { if (next !== html) { console.error('docs/index.html en retard : npm run site'); process.exitCode = 1; } }
  else { fs.writeFileSync(file, next); console.log('docs/index.html : quoi de neuf à jour'); }
}
