'use strict';
// Site (docs/index.html) à jour avec chaque version : rubrique « Quoi de neuf » tirée du CHANGELOG (scripts/build-site.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { versions, build } = require('../scripts/build-site');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replaceAll('\r\n', '\n');

test('page d’accueil à jour : dernière version et ses nouveautés (sinon : npm run site)', () => {
  const html = read('docs/index.html'), md = read('CHANGELOG.md');
  assert.equal(build(html, md) === html, true, 'docs/index.html en retard sur le CHANGELOG : lancer npm run site');
  if (!md.includes('## [Non publié]')) assert.equal(versions(md)[0].v, require('../package.json').version, 'version du CHANGELOG');
});
test('cartes courtes (240 caractères au plus), liens du guide valables : le détail va dans le guide', () => {
  const html = read('docs/index.html'), guide = read('docs/guide.html'), text = s => s.replace(/<[^>]*>/g, '');
  const cards = [...html.matchAll(/<div class="card"><h4>(.*?)<\/h4><p>(.*?)<\/p>/g)]; assert.ok(cards.length > 20);
  for (const [, h, p] of cards) assert.ok(text(p).length <= 240, `${h} : ${text(p).length} caractères`);
  for (const [, id] of html.matchAll(/href="guide\.html#([^"]+)"/g)) assert.ok(guide.includes(`id="${id}"`), 'ancre absente du guide : ' + id);
});
test('journal → nouveautés : non publié et auto-hébergement laissés de côté, texte échappé', () => {
  const v = versions('## [Non publié]\n### Ajouté\n- Futur\n## [2.0.0] — 2026-01-02\n### Corrigé\n- Bug <b>\n### Ajouté\n- `csm` **bien**\n- Auto-hébergement : x\n## [1.0.0] — 2026-01-01\n');
  assert.deepEqual(v, [{ v: '2.0.0', date: '2026-01-02', lines: ['`csm` **bien**', 'Bug <b>'] }]);
  assert.deepEqual(versions('## [1.0.0] — 2026-01-01\n### Ajouté\n- Court (3.5). Le détail suit.\n')[0].lines, ['Court (3.5).'], 'première phrase seulement');
  const page = '<!-- version : début -->x<!-- version : fin --><!-- quoi de neuf : début (npm run site) -->x<!-- quoi de neuf : fin -->';
  const out = build(page, '## [2.0.0] — 2026-01-02\n### Ajouté\n- `csm` **bien** <img>\n'); assert.match(out, /<code>csm<\/code> <b>bien<\/b> &lt;img&gt;/); assert.match(out, /Version 2\.0\.0/); assert.match(out, /2 janvier 2026/);
});
