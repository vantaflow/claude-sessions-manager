'use strict';
// Session vide en double, venue d'une autre machine (lib/twins.js) : signalée seulement quand tout est sûr.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { planShells, hasUser } = require('../lib/twins');

const D = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-twins-')), J = o => JSON.stringify(o) + '\n';
const TECH = J({ type: 'custom-title', customTitle: 'UTV' }) + J({ type: 'attachment', attachment: { type: 'hook_success' } }) + J({ type: 'assistant', message: { content: 'No response requested.' } });
const file = (n, text) => { const f = path.join(D, n + '.jsonl'); fs.writeFileSync(f, text); return f; };
file('vide', TECH); file('vraie', TECH + J({ type: 'user', message: { content: 'bonjour' } })); file('coupee', TECH + '{"type":"custom-ti'); file('nulle', '');
const NOW = Date.now(), S = (id, cid, origin, o = {}) => ({ id, syncId: 's' + id, name: 'UTV', group: 'PERSO', cwd: '/p', claudeSessionId: cid, origin, status: 'idle', createdAt: NOW - 5 * 864e5, ...o });
const plan = (list, o = {}) => planShells(list, { filesOf: s => [path.join(D, s.claudeSessionId + '.jsonl')], now: NOW, ...o }).then(r => r.map(x => [x.shell.id, x.twin.id]));

test('la vide est signalée, quelle que soit la machine d’où elle vient ; la vraie jamais', async () => {
  assert.deepEqual(await plan([S('a', 'vide', 'MAC'), S('b', 'vraie', 'PC')]), [['a', 'b']]);
  assert.deepEqual(await plan([S('a', 'vraie', 'MAC'), S('b', 'vide', 'PC', { name: ' utv ' })]), [['b', 'a']]);
});

test('au moindre doute, rien n’est signalé', async () => {
  const real = S('b', 'vraie', 'PC'), none = async (a, b = real, o) => assert.deepEqual(await plan([a, b], o), [], JSON.stringify([a, b]));
  await none(S('a', 'vraie', 'MAC')); await none(S('a', 'vide', 'MAC'), S('b', 'vide', 'PC')); await none(S('a', 'coupee', 'MAC')); await none(S('a', 'nulle', 'MAC')); await none(S('a', 'absente', 'MAC')); await none(S('a', 'vide', 'PC'));
  for (const o of [{ group: 'AUTRE' }, { cwd: '/autre' }, { name: 'UTV 2' }, { status: 'working' }, { status: 'attention' }, { queue: [{ text: 'x' }] }, { initialPrompt: 'x' }, { lock: {} }, { worktree: {} }, { pinned: true }, { createdAt: NOW - 3600e3 }, { createdAt: undefined }, { inputAt: NOW - 60e3 }, { syncId: '' }, { origin: '' }, { closedElsewhere: 1 }, { pty: {} }, { liveOn: 'PC' }, { draftLen: 3 }, { noSleep: true }, { quotaWait: 1 }, { syncCwd: 'x' }]) await none(S('a', 'vide', 'MAC', o));
  await none(S('a', 'vide', 'MAC'), real, { settled: () => false }); await none(S('a', 'vide', 'MAC'), real, { settled: s => s.id === 'a' }); await none(S('a', 'vide', 'MAC'), real, { filesOf: s => [path.join(D, s.claudeSessionId + '.jsonl'), path.join(D, 'vraie.jsonl')] }); await none(S('a', 'vide', 'MAC'), real, { shared: () => true }); await none(S('a', 'vide', 'MAC'), S('b', 'absente', 'PC'));
});

test('conversation lue : écrite, vide, inconnue', async () => {
  assert.equal(await hasUser(path.join(D, 'vraie.jsonl')), true); assert.equal(await hasUser(path.join(D, 'vide.jsonl')), false);
  for (const n of ['coupee', 'nulle', 'absente']) assert.equal(await hasUser(path.join(D, n + '.jsonl')), null, n); assert.equal(await hasUser(null), null);
  assert.equal(await hasUser(file('grosse', 'x'.repeat(5 * 1024 * 1024))), true, 'trop grosse pour être une coquille');
});
