'use strict';
// Tests du mode « party » (débat entre agents). Lancer : node --test test/party.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../lib/party/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csm-party-'));
const debate = () => ({
  topic: 'Choisir une base de données', cwd: os.tmpdir(), rounds: 3,
  agents: [{ key: 'a', ai: 'claude', role: 'archi', brief: 'Tu es architecte' }, { key: 'b', ai: 'vibe', role: 'dev', brief: 'Tu es dev' }],
  budget: { claudeTokens: 1000, vibeCalls: 5, vibeSeconds: 60 },
});

test('party store : création, ajout numéroté, relecture après rechargement', () => {
  const dir = tmp();
  const s = createStore(dir);
  const d = s.create(debate());
  assert.match(d.id, /^[0-9a-f]{16}$/);
  for (const text of ['un', 'deux', 'trois']) s.append(d.id, { round: 1, type: 'agent', agent: 'a', text, at: Date.now() });
  const s2 = createStore(dir);
  assert.deepEqual(s2.log(d.id).map(e => e.n), [1, 2, 3]);
  assert.equal(s2.get(d.id).state.phase, 'running');
  assert.equal(s2.list()[0].topic, 'Choisir une base de données');
  assert.equal(s2.append(d.id, { round: 2, type: 'user', text: 'quatre', at: 1 }).n, 4);
  assert.equal(s2.get('inconnu'), null);
  s2.saveState(d.id, { ...s2.get(d.id).state, phase: 'paused', round: 2 });
  assert.equal(createStore(dir).get(d.id).state.phase, 'paused');
});

test('party store : journal tronqué (ligne incomplète) relu sans erreur', () => {
  const dir = tmp();
  const s = createStore(dir);
  const d = s.create(debate());
  s.append(d.id, { round: 1, type: 'agent', text: 'ok', at: 1 });
  s.append(d.id, { round: 1, type: 'agent', text: 'ok2', at: 2 });
  fs.appendFileSync(path.join(dir, d.id, 'log.jsonl'), '{"n":3,"round":1,"type":"ag');
  const s2 = createStore(dir);
  assert.deepEqual(s2.log(d.id).map(e => e.text), ['ok', 'ok2']);
  assert.equal(s2.append(d.id, { round: 1, type: 'agent', text: 'suite', at: 3 }).n, 3);
  assert.deepEqual(s2.log(d.id).map(e => e.text), ['ok', 'ok2', 'suite']);
});

test('party store : rename refusé deux fois puis accepté → état écrit', () => {
  const dir = tmp();
  let calls = 0;
  const rename = (a, b) => { if (++calls <= 2) { const e = new Error('busy'); e.code = 'EPERM'; throw e; } fs.renameSync(a, b); };
  const s = createStore(dir, { rename, sleep: () => {} });
  const d = s.create(debate());
  calls = 0;
  s.saveState(d.id, { ...d.state, phase: 'done', round: 3 });
  assert.equal(calls, 3);
  assert.equal(createStore(dir).get(d.id).state.phase, 'done');
  assert.deepEqual(fs.readdirSync(path.join(dir, d.id)).sort(), ['debate.json', 'log.jsonl', 'state.json']);
});

test('party store : rename toujours refusé → écriture directe en dernier recours', () => {
  const dir = tmp();
  const rename = () => { const e = new Error('busy'); e.code = 'EBUSY'; throw e; };
  const s = createStore(dir, { rename, sleep: () => {} });
  const d = s.create(debate());
  s.saveState(d.id, { ...d.state, phase: 'stopped', stopReason: 'x' });
  assert.equal(createStore(dir).get(d.id).state.stopReason, 'x');
  assert.deepEqual(fs.readdirSync(path.join(dir, d.id)).sort(), ['debate.json', 'log.jsonl', 'state.json']);
});

test('party store : state.json absent → débat relu en pause, list() sans erreur', () => {
  const dir = tmp();
  const s = createStore(dir);
  const d = s.create(debate());
  fs.unlinkSync(path.join(dir, d.id, 'state.json'));
  assert.equal(s.get(d.id).state.phase, 'paused');
  assert.equal(s.list()[0].phase, 'paused');
});
