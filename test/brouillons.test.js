'use strict';
// Facteur des brouillons (session-server/brouillons.js) : ce qui part vers GitHub, et ce qui est refusé
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { run } = require('../session-server/brouillons');

const ME = 'moi@exemple.test';
function setup(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'brouillons-')), p = n => path.join(d, n);
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: p('gitconfig') };
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, `[user]\n\tname = moi\n\temail = ${ME}\n[init]\n\tdefaultBranch = main\n`);
  const git = (...a) => execFileSync('git', a, { cwd: fs.existsSync(p('w')) ? p('w') : d, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  for (const n of ['github', 'recu']) git('init', '-q', '--bare', p(n));
  fs.mkdirSync(p('w')); fs.mkdirSync(p('etat'));
  git('init', '-q');
  const commit = (file, text, ...more) => { fs.mkdirSync(path.dirname(path.join(p('w'), file)), { recursive: true }); fs.writeFileSync(path.join(p('w'), file), text); git('add', '-A'); git('commit', '-q', '-m', file, ...more); };
  commit('a.txt', '1'); git('push', '-q', p('github'), 'main');
  const branch = (name, ...c) => { git('checkout', '-q', '-B', name, 'main'); commit(...c); git('push', '-q', '-f', p('recu'), name); };
  const pass = () => run({ state: p('etat'), inbox: p('recu'), source: p('github'), target: p('github'), email: ME });
  const heads = () => git('ls-remote', '--heads', p('github')).split('\n').map(l => l.split('refs/heads/')[1]).sort();
  return { git, branch, pass, heads, p };
}

test('un brouillon correct part, une seule fois ; main ne bouge jamais', async t => {
  const x = setup(t), before = x.git('rev-parse', 'main');
  x.branch('vps/essai', 'lib/b.js', 'x');
  assert.deepStrictEqual((await x.pass()).map(r => [r.name, r.envoye]), [['vps/essai', true]]);
  assert.deepStrictEqual(x.heads(), ['main', 'vps/essai']);
  assert.deepStrictEqual((await x.pass()), []);
  assert.strictEqual(x.git('ls-remote', x.p('github'), 'refs/heads/main').split('\t')[0], before);
});

test('refusés : publication, porte d’entrée, autre auteur, lien, mauvais nom, autre branche', async t => {
  const x = setup(t);
  x.branch('vps/actions', '.github/workflows/z.yml', 'x');
  x.branch('vps/porte', 'session-server/porte.js', 'x');
  x.branch('vps/auteur', 'c.js', 'x', '--author=Autre <autre@exemple.test>');
  x.branch('vps/Mauvais_Nom', 'd.js', 'x');
  x.git('checkout', '-q', '-B', 'vps/lien', 'main'); x.git('update-index', '--add', '--cacheinfo', `120000,${x.git('rev-parse', 'main:a.txt')},lien`);
  x.git('commit', '-q', '-m', 'lien'); x.git('push', '-q', x.p('recu'), 'vps/lien');
  x.git('push', '-q', x.p('recu'), 'vps/porte:main'); // une session qui vise main : jamais regardée
  const r = Object.fromEntries((await x.pass()).map(b => [b.name, b.raison]));
  assert.match(r['vps/actions'], /ordinateur/); assert.match(r['vps/porte'], /ordinateur/);
  assert.match(r['vps/auteur'], /vantaflow/); assert.match(r['vps/lien'], /lien/); assert.match(r['vps/Mauvais_Nom'], /nom de branche/);
  assert.deepStrictEqual(x.heads(), ['main']);
});

test('mise en ligne : seulement des commits de vantaflow, fusionnés par GitHub ou non', () => {
  const { strangers, touches } = require('../session-server/enligne');
  assert.deepStrictEqual(strangers(`${ME} ${ME}\n${ME} noreply@github.com`, ME), []);
  assert.strictEqual(strangers(`${ME} ${ME}\nautre@exemple.test noreply@github.com\n${ME} autre@exemple.test`, ME).length, 2);
  const APP = '1+appro[bot]@users.noreply.github.com';
  assert.deepStrictEqual(strangers(`${APP} noreply@github.com aa bb\n${ME} ${ME} aa`, ME, APP), []);
  // la même application hors d'une fusion, un autre auteur, ou aucune application réglée : refusés
  for (const l of [`${APP} noreply@github.com aa`, `${APP} ${APP} aa bb`, 'autre@exemple.test noreply@github.com aa bb']) assert.strictEqual(strangers(l, ME, APP).length, 1);
  assert.strictEqual(strangers(`${APP} noreply@github.com aa bb`, ME).length, 1); assert.strictEqual(strangers(`${APP} noreply@github.com aa bb`, ME, '').length, 1);
  assert.ok(touches(['lib/a.js'], ['lib'])); assert.ok(!touches(['library/a.js', 'docs/x'], ['lib', 'server.js']));
});
