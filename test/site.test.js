'use strict';
// Site (docs/index.html) à jour avec chaque version : rubrique « Quoi de neuf » tirée du CHANGELOG (scripts/build-site.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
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

test('vente : prix identiques partout, liens de paiement, pages liées entre elles', () => {
  const tar = read('docs/tarifs.html'), con = read('docs/conditions.html'), idx = read('docs/index.html');
  const offers = [...tar.matchAll(/class="price">(\d+)&nbsp;€.*?<b>(\d+) (?:ordinateurs|computers).*?product\/(prod_\w+)"/g)].map(m => m.slice(1).join(' '));
  assert.equal(offers.length, 6); assert.deepEqual(offers.slice(0, 3), offers.slice(3), 'français et anglais'); assert.deepEqual(offers.slice(0, 3).map(o => o.split(' ').slice(0, 2).join('/')), ['9/2', '19/5', '45/10']);
  const home = [...idx.matchAll(/class="amount"><b>(\d+) €<\/b> par mois<\/p><p>(\d+) ordinateurs.*?product\/(prod_\w+)"/g)].map(m => m.slice(1).join(' ')); assert.deepEqual(home, offers.slice(0, 3), 'accueil : mêmes offres'); assert.match(idx, /href="conditions\.html"/);
  for (const h of [tar, con, idx]) assert.match(h, /mailto:hello@kalyxo\.cc/);
  for (const [h, n] of [[tar, 'tarifs'], [con, 'conditions'], [idx, 'index'], [read('docs/privacy.html'), 'privacy']]) for (const [, f, id] of h.matchAll(/href="((?:tarifs|conditions|privacy|guide)\.html)(?:#([^"]+))?"/g)) if (id) assert.ok(read('docs/' + f).includes(`id="${id}"`), `${n} → ${f}#${id}`);
});

test('nom du produit : Kalyxo Sessions partout, l’ancien seulement pour dire d’où il vient ; lien avec Anthropic démenti', () => {
  const old = /(s'appelait Claude Sessions|Claude Sessions Manager<\/a>)/g;
  for (const p of ['index', 'guide', 'tarifs', 'conditions', 'privacy']) { const h = read(`docs/${p}.html`); assert.ok(!h.replace(old, '').includes('Claude Sessions'), p); assert.match(h, /Kalyxo Sessions/); }
  for (const p of ['index', 'tarifs', 'conditions']) assert.match(read(`docs/${p}.html`), /sans lien avec Anthropic|aucun lien avec Anthropic/);
});

test('« CSM » : plus jamais le nom du produit sur le site, seulement des noms de dossiers, commandes ou variables', () => {
  for (const p of ['index', 'guide', 'tarifs', 'conditions', 'privacy']) assert.deepEqual([...read(`docs/${p}.html`).matchAll(/(?<![\w/.:#-])CSM(?! Partage| Sync|[\w/-])(?!\))/g)].map(m => m.input.slice(m.index - 30, m.index + 30)).filter(x => !/saisie directe dans CSM|au lieu de « CSM »/.test(x)), [], p);
});

test('chaque page secondaire a un retour visible vers l’accueil', () => {
  for (const f of ['tarifs', 'conditions', 'privacy']) assert.match(read(`docs/${f}.html`), /<a class="back" href="\.\/">← Retour à l’accueil<\/a>/, f);
  assert.match(read('docs/guide.html'), /<a class="keep" href="\.\/">← Accueil<\/a><a class="keep" href="aide\/">Aide simple<\/a>/); assert.match(read('docs/guide.html'), /<details class="mtoc">[\s\S]*?<\/details>/);
});

test('offre de lancement : vraie hausse datée, la même partout, jamais un ancien prix barré', () => {
  const tar = read('docs/tarifs.html'), con = read('docs/conditions.html'), idx = read('docs/index.html');
  assert.deepEqual([...tar.matchAll(/class="next">€?(\d+)/g)].map(m => m[1]), ['12', '25', '59', '12', '25', '59']);
  assert.deepEqual([...idx.matchAll(/(\d+) € pour les nouveaux abonnés dès le 1er février 2027/g)].map(m => m[1]), ['12', '25', '59']);
  assert.match(con, /12, 25 ou 59 € par mois/); assert.match(con, /€12, €25 or €59/);
  for (const h of [tar, con, idx]) { assert.match(h, /31 janvier 2027/); assert.doesNotMatch(h, /<(s|del|strike)>|line-through|au lieu de \d+/); }
});

test('page anglaise : à jour, même contenu que la française (parties, listes, images, liens, prix), sans français oublié', () => {
  const { build, news } = require('../scripts/build-en'), en = read('docs/en.html'), idx = read('docs/index.html');
  assert.equal(en, build(idx, news(read('scripts/site-en.html'), read('CHANGELOG.md'), JSON.parse(read('scripts/news-en.json')))), 'npm run site');
  const body = h => h.slice(h.indexOf('<header>'), h.indexOf('</footer>')), tags = h => [...body(h).matchAll(/<(section|h[1-4]|li|img|tr|a|article|nav|button)\b/g)].reduce((o, m) => ({ ...o, [m[1]]: (o[m[1]] || 0) + 1 }), {});
  assert.deepEqual(tags(en), tags(idx), 'rien ne manque');
  const plans = h => [...h.matchAll(/class="amount"><b>[€ ]*(\d+)[ €]*<\/b>.*?<p>(\d+) (?:ordinateurs|computers).*?(?:€(\d+) for new|(\d+) € pour les nouveaux).*?product\/(prod_\w+)"/g)].map(m => [m[1], m[2], m[3] || m[4], m[5]].join(' '));
  assert.equal(plans(en).length, 3); assert.deepEqual(plans(en), plans(idx));
  const text = body(en).replace(/<!--[\s\S]*?-->|<a [^>]*lang="fr"[^>]*>[^<]*<\/a>/g, '').replace(/href="[^"]*"/g, '');
  assert.doesNotMatch(text, /[àâéèêëîïôùûç]|\b(vos|votre|pour|avec|une)\b/i); assert.match(text, /not affiliated with Anthropic/);
  for (const [, src] of en.matchAll(/<img[^>]+src="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(__dirname, '..', 'docs', src)), src);
  for (const [, id] of body(en).matchAll(/href="#([\w-]+)"/g)) assert.ok(en.includes(`id="${id}"`), id);
  for (const id of body(en).matchAll(/href="((?:tarifs|conditions)\.html)#en"/g)) assert.match(read(`docs/${id[1]}`), /id="en"/);
});

test('choix de langue hors du menu, sur chaque page traduite', () => {
  for (const [p, to] of [['index', 'en.html'], ['en', './'], ['guide', 'guide-en.html'], ['guide-en', 'guide.html'], ['aide/index', 'en/'], ['aide/en/index', '../']]) {
    const h = read(`docs/${p}.html`); assert.ok(h.includes(`class="lang" href="${to}"`), p); for (const [nav] of h.matchAll(/<nav[\s\S]*?<\/nav>/g)) assert.doesNotMatch(nav, /English|Français|class="lang"/, p);
  }
});

test('guide : chaque chapitre commence par l’essentiel, détails repliés, rien de perdu, anciens liens vivants', () => {
  const g = read('docs/guide.html'), secs = g.split('<section id="').slice(1), body = read('README.md');
  assert.ok(secs.length > 20);
  for (const s of secs) if (!s.startsWith('g18-')) { assert.match(s, /<div class="brief"><ul><li>/, s.slice(0, 40)); assert.match(s, /<details class="more">/, s.slice(0, 40)); }
  assert.equal((g.match(/<details class="more">/g) || []).length, (g.match(/<\/div><\/details>/g) || []).length, 'volets fermés');
  for (const [, p] of g.matchAll(/href="aide\/([\w-]+\.html)"/g)) assert.ok(fs.existsSync(path.join(__dirname, '..', 'docs', 'aide', p)), p);
  for (const [, id] of body.slice(body.indexOf('## 1. '), body.indexOf('## Licence')).matchAll(/<a id="([^"]+)">/g)) assert.ok(g.includes(`id="${id}"`), id);
  for (const h of body.slice(body.indexOf('## 1. '), body.indexOf('## Licence')).matchAll(/^### ([^`*\[&<\n]+)$/gm)) assert.ok(g.includes(h[1].trim()), h[1]);
});

for (const lang of ['fr', 'en']) test(`aide simple (${lang}) : à jour, liens et ancres vivants, phrases courtes, rien d’interne`, () => {
  const { build } = require('../scripts/build-aide'), dir = path.join('docs', lang === 'en' ? 'aide/en' : 'aide'), files = build(lang), guide = read(lang === 'en' ? 'docs/guide-en.html' : 'docs/guide.html');
  const [back, all, end] = lang === 'en' ? ['← Back to home', '← All help', '← Back to all help'] : ['← Retour à l’accueil', '← Toute l’aide', '← Retour à toute l’aide'];
  assert.deepEqual(fs.readdirSync(path.join(__dirname, '..', dir)).filter(f => f.endsWith('.html')).sort(), [...files.keys()].sort()); assert.ok(files.size > 15);
  for (const [f, t] of files) {
    assert.equal(read(`${dir}/${f}`), t, `${f} : npm run guide`); assert.doesNotMatch(t, /open source|undefined/i, f);
    assert.ok(t.includes(back), f); if (f !== 'index.html') { assert.ok(t.includes(all), f); assert.ok(t.includes(end), f); }
    for (const [, a] of t.matchAll(/href="(?:\.\.\/)+guide(?:-en)?\.html#([^"]+)"/g)) assert.ok(guide.includes(`id="${a}"`), `${f} : ancre ${a}`);
    for (const [, p] of t.matchAll(/<(?:li|p)>([\s\S]*?)<\/(?:li|p)>/g)) for (const s of p.replace(/<[^>]+>/g, '').split(/(?<=[.!?:])\s/)) assert.ok(s.split(/\s+/).length <= 26, `${f} : phrase trop longue : ${s}`);
  }
});

test('aide et guide anglais : autant de pages, de titres et d’étapes que les français', () => {
  const { build } = require('../scripts/build-aide'), fr = build('fr'), en = build('en'), n = (t, re) => (t.match(re) || []).length;
  assert.deepEqual([...en.keys()].sort(), [...fr.keys()].sort());
  for (const [f, t] of fr) for (const re of [/<h2/g, /<li>/g, /<tr>/g]) assert.equal(n(en.get(f), re), n(t, re), `${f} ${re}`);
  assert.equal(n(read('docs/guide-en.html'), /<section id=/g), n(read('docs/guide.html'), /<section id=/g));
});

test('dépôt : aucun lien symbolique ni node_modules envoyé par erreur', t => {
  let list = ''; try { list = require('child_process').execFileSync('git', ['ls-files', '-s'], { cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }); } catch { return t.skip('hors dépôt git'); }
  // chemins personnels d'un vrai Mac : /Users/<compte>/Projects (les tests prennent des noms inventés)
  const own = os.userInfo().username, hit = own.length > 3 && !process.env.CI ? require('child_process').spawnSync('git', ['grep', '-lI', '/Users/' + own], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).stdout : '';
  assert.equal(hit, '', 'nom du compte de cet ordinateur');
  assert.deepEqual(list.split('\n').filter(l => l.startsWith('120000') || /(^|[\t/])node_modules(\/|$)/.test(l)), []);
});
