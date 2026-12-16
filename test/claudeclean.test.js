'use strict';
// Nettoyage des historiques de sous-agents et sorties d'outils de Claude (lib/claudeclean.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clean } = require('../lib/claudeclean.js');

test('nettoyage : seuls subagents/ et tool-results/ anciens sont effacés, jamais les conversations', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-clean-'));
  const conv = path.join(root, '-Users-moi-projet', 'abc');
  const old = Date.now() / 1000 - 40 * 86400;
  const mk = (rel, ancient) => { const f = path.join(root, '-Users-moi-projet', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'.repeat(10)); if (ancient) fs.utimesSync(f, old, old); return f; };
  const transcript = mk('abc.jsonl', true);           // conversation : gardée même ancienne
  const oldAgent = mk('abc/subagents/agent-1.jsonl', true);
  const newAgent = mk('abc/subagents/agent-2.jsonl', false);
  const oldTool = mk('abc/tool-results/t1.txt', true);
  const other = mk('abc/autre/f.txt', true);          // autre dossier : jamais touché
  const r = await clean(root, 30);
  assert.deepStrictEqual(r.files, 2);
  assert.ok(fs.existsSync(transcript) && fs.existsSync(newAgent) && fs.existsSync(other));
  assert.ok(!fs.existsSync(oldAgent) && !fs.existsSync(oldTool));
  assert.ok(!fs.existsSync(path.join(conv, 'tool-results')), 'dossier vidé retiré');
  assert.deepStrictEqual(await clean(root, 0), { files: 0, bytes: 0 }, '0 = jamais');
  assert.deepStrictEqual((await clean(path.join(root, 'absent'), 30)).files, 0);
});
