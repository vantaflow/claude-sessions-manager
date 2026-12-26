'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');

test('sur GitHub, un test en échec est annoncé une fois, avec sa raison ; ailleurs, rien', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'annonce-'));
  try {
    const file = path.join(dir, 'x.test.js');
    fs.writeFileSync(file, `const { test } = require('node:test');
test('vert', () => {});
test('groupe', async t => { await t.test('dépasse : ici', () => { throw new Error('100% trop large\\nligne 2'); }); });`);
    const run = on => {
      const env = { ...process.env, GITHUB_ACTIONS: on };
      delete env.NODE_TEST_CONTEXT; // sinon Node se croit dans un test et ne lance rien
      return spawnSync(process.execPath, ['--test', '--test-reporter=./test/tools/annonce.js', '--test-reporter-destination=stdout', file], { cwd: path.join(__dirname, '..'), env, encoding: 'utf8' });
    };
    const lines = run('true').stdout.split('\n').filter(Boolean);
    assert.deepEqual(lines, ['::error title=dépasse %3A ici::100%25 trop large%0Aligne 2']);
    assert.equal(run('').stdout, '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
