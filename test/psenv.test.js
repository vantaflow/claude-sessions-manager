'use strict';
// Windows PowerShell 5.1 lancé sans le PSModulePath d'un PowerShell 7 (lib/psenv.js), à chaque appel
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { psEnv } = require('../lib/psenv');

test('PSModulePath retiré quelle que soit la casse, le reste gardé', () => {
  assert.deepEqual(psEnv({ PATH: 'x', PSModulePath: 'y', psmodulepath: 'z' }), { PATH: 'x' });
});
test('tous les fichiers qui lancent PowerShell passent par psEnv', () => {
  const root = path.join(__dirname, '..');
  const files = [path.join(root, 'server.js'), ...['lib', 'electron', 'bin'].flatMap(d => fs.readdirSync(path.join(root, d), { recursive: true }).filter(f => f.endsWith('.js')).map(f => path.join(root, d, f)))];
  const calls = files.filter(f => /['"`]powershell(\.exe)?['"`]/.test(fs.readFileSync(f, 'utf8')));
  assert.ok(calls.length >= 7, String(calls.length));
  for (const f of calls) assert.match(fs.readFileSync(f, 'utf8'), /psEnv\(/, path.relative(root, f));
});
