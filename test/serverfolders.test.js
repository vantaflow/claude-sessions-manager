'use strict';
// Kalyxo hébergé : projets proposés par « Parcourir… » (lib/serverfolders.js)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('projets listés avec leur chemin complet, ceux des sessions en premier, jamais hors du dossier', async t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dossiers-'))), root = path.join(home, 'projets'), old = { ...process.env };
  t.after(() => { process.env = old; fs.rmSync(home, { recursive: true, force: true }); });
  Object.assign(process.env, { HOME: home, USERPROFILE: home, CSM_SERVER: '1' });
  for (const d of ['site/.git', 'site/node_modules/x', 'envoi/depots/outil/.git', 'envoi/depots/outil/sous/.git', '.anciens/vieux/.git', 'vide']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const routes = [], sessions = new Map([['a', { name: 'Mon envoi', cwd: path.join(root, 'envoi') }], ['b', { name: 'Ailleurs', cwd: os.tmpdir() }]]);
  require('../lib/serverfolders')({ sessions, readBody: async () => ({}), json: (res, code, v) => { res.v = v; }, route: (m, re, fn) => routes.push({ m, re, fn }) });
  const res = {}; await routes.find(r => r.m === 'GET' && r.re.test('/api/server/projects')).fn({ res });
  const p = (...a) => path.join(root, ...a);
  assert.deepStrictEqual([res.v[0].path, res.v[0].sessions], [p('envoi'), ['Mon envoi']]);
  assert.deepStrictEqual(res.v.map(x => x.path).sort(), [p('envoi'), p('envoi', 'depots', 'outil'), p('site'), p('vide')].sort());
  assert.strictEqual(res.v.find(x => x.git && x.path.endsWith('outil')).name, 'envoi › depots › outil');
  assert.ok(!res.v.some(x => x.sessions.includes('Ailleurs')));
});
