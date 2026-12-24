'use strict';
// Écran Chantier (lib/chantiers.js) : lecture du journal et des décisions écrits par la méthode.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseJournal, parseDecisions, progress, STEPS } = require('../lib/chantiers');

const HEAD = '# Export PDF — journal\n\nformat: 2\nlancé par : utilisateur\nniveau : 2\n\n| date | étape | état | fait / décidé | preuve |\n|---|---|---|---|---|\n';
const row = (step, state, text = 'x') => `| 2026-12-24 10:00 | ${step} | ${state} | ${text} | — |\n`;
const states = (rows, n = 0) => progress(parseJournal(HEAD + rows.join('')).rows, n);

test('journal : titre, niveau, étapes et stories ; une ligne inconnue est ignorée', () => {
  const j = parseJournal(HEAD + row('cadrer', 'fait', 'a \\| b') + row('réaliser S-02', 'fait') + row('autre chose', 'fait'));
  assert.equal(j.title, 'Export PDF'); assert.equal(j.level, 2);
  assert.deepEqual(j.rows.map(r => [r.step, r.stories, r.state, r.text]), [['cadrer', [], 'fait', 'a | b'], ['realiser', [2], 'fait', 'x']]);
  assert.deepEqual(parseJournal('').rows, []);
});

test('avancement : la dernière ligne fait foi, un retour en arrière rouvre les étapes suivantes', () => {
  assert.equal(states([]).state, 'new');
  let p = states([row('cadrer', 'fait'), row('concevoir', 'fait'), row('decouper', 'fait'), row('realiser S-01', 'fait')], 3);
  assert.deepEqual(p.stories, { done: 1, total: 3 });
  assert.deepEqual(p.steps.map(s => s.state), ['done', 'done', 'done', 'now', 'todo', 'todo', 'todo', 'todo'], 'il reste des stories');
  assert.deepEqual(states([row('réaliser S-01, S-07', 'fait'), row('réaliser S-02 à S-06', 'fait')], 8).stories, { done: 7, total: 8 }, 'plages et listes');
  p = states([row('cadrer', 'fait'), row('concevoir', 'fait'), row('cadrer', 'repris')]);
  assert.deepEqual(p.steps.slice(0, 2).map(s => s.state), ['now', 'todo']);
  p = states([row('cadrer', 'suspendu')]); assert.equal(p.state, 'stopped'); assert.equal(p.steps[0].state, 'stopped');
  assert.equal(states(STEPS.map(s => row(s, 'fait'))).state, 'finished');
  assert.equal(states([row('cadrer', 'annulé')]).state, 'cancelled');
});

test('décisions : seules les lignes DC-n complètes', () => {
  const d = parseDecisions('| DC-n | question | choix | pourquoi | source | état |\n|---|---|---|---|---|---|\n| DC-1 | Format ? | A4 | usage | cahier p. 2 | par défaut |\n| DC-2 | court |\n| D-3 | a | b | c | d | e |');
  assert.deepEqual(d, [{ id: 'DC-1', question: 'Format ?', choice: 'A4', why: 'usage', source: 'cahier p. 2', label: 'par défaut', state: 'par defaut' }]);
  const st = x => { const y = parseDecisions(`| DC-1 | q | c | p | s | ${x} |`)[0]; return [y.state, y.label]; };
  assert.deepEqual(st('**bloquante**'), ['bloquante', 'bloquante']); assert.deepEqual(st('changé (avant : A4)'), ['change', 'changé (avant : A4)']); assert.deepEqual(st('À revoir'), ['', 'À revoir']);
});
