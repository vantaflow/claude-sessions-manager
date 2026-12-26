'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { packagesOf, check, CADDY } = require('../session-server/failles');

test('contrôle des failles : une alerte par faille, sans doublon ni faille faible, et rien de perdu si l’alerte échoue', async t => {
  const vulns = { 'GHSA-a': { aliases: ['CVE-1', 'GO-1'], database_specific: { severity: 'HIGH' } }, 'GO-1': { aliases: ['CVE-1', 'GHSA-a'] }, 'GHSA-b': { database_specific: { severity: 'LOW' } }, 'GHSA-c': { database_specific: { severity: 'MODERATE' } } };
  let down = false, hit = { [CADDY]: ['GO-1', 'GHSA-a'], ws: ['GHSA-b'] };
  const srv = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (down) { res.writeHead(503).end(); return; }
    res.end(JSON.stringify(req.url === '/querybatch' ? { results: JSON.parse(b).queries.map(q => (hit[q.package.name] ? { vulns: hit[q.package.name].map(id => ({ id })) } : {})) } : vulns[req.url.split('/').pop()]));
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalyxo-failles-')), said = [];
  t.after(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const npm = packagesOf({ packages: { '': { version: '1.0.0' }, 'node_modules/ws': { version: '8.0.0' }, 'node_modules/a/node_modules/ws': { version: '8.0.0' }, 'node_modules/@x/y': { version: '2.0.0' } } });
  assert.deepEqual(npm.map(p => `${p.name} ${p.version}`), ['ws 8.0.0', '@x/y 2.0.0']);
  let mute = true;
  const run = () => check({ list: () => [{ name: CADDY, ecosystem: 'Go', version: '2.6.2' }, ...npm], file: path.join(dir, 'etat.json'), api: `http://127.0.0.1:${srv.address().port}`, say: (a, b) => { if (mute) throw new Error('alerte non partie'); said.push(`${a} ${b}`); } });
  await assert.rejects(run(), /non partie/);
  mute = false;
  await run(); await run();
  assert.equal(said.length, 1); assert.match(said[0], /une faille publiée À mettre à jour : Caddy 2\.6\.2\./);
  hit = { ...hit, '@x/y': ['GHSA-c'] };
  await run();
  assert.equal(said.length, 2); assert.match(said[1], /@x\/y 2\.0\.0\. Rien/);
  down = true;
  for (let i = 0; i < 4; i++) await assert.rejects(run(), /503/);
  assert.equal(said.length, 3); assert.match(said[2], /en panne/);
  down = false; await run();
  assert.equal(said.length, 3);
});
