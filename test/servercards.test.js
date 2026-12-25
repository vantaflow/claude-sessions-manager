'use strict';
// Fiches de la mémoire IA écrites sur le serveur et reprises par l'ordinateur (lib/servercards.js) : ce qui est accepté, ou non.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { wanted, take, receive } = require('../lib/servercards');

const NOW = 1e12, none = () => false;
const card = (id, updated, more = {}) => ({ v: 1, id, updated, summary: { title: 'T' }, obs: [], ...more });
const want = (list, cards, sent = none) => wanted(list, id => cards[id], sent, NOW);

test('demandées : les nouvelles et les plus récentes ; rien d’ancien, ni du futur, ni d’identifiant abîmé', () => {
  const mine = { 'srv-aaa': card('srv-aaa', 5, { fromServer: true }), 'srv-bbb': card('srv-bbb', 9, { fromServer: true }) };
  assert.deepEqual(want([{ id: 'srv-aaa', updated: 6 }, { id: 'srv-bbb', updated: 9 }, { id: 'srv-new', updated: 1 }, { id: '../../x', updated: 7 }, { id: 'srv-fut', updated: NOW + 2 * 86400e3 }, null, { id: 'srv-nan', updated: 'x' }], mine), ['srv-aaa', 'srv-new']);
  assert.deepEqual(want('pas une liste', mine), []);
});
test('une fiche d’ici n’est jamais remplacée par le serveur, sauf celle d’une conversation envoyée là-bas', () => {
  const mine = { 'mac-aaa': card('mac-aaa', 5) };
  assert.deepEqual(want([{ id: 'mac-aaa', updated: 8 }], mine), []);
  assert.deepEqual(want([{ id: 'mac-aaa', updated: 8 }, { id: 'mac-aaa-p1', updated: 8 }], mine, id => id === 'mac-aaa'), ['mac-aaa', 'mac-aaa-p1']);
});
test('oubliée d’un côté : elle le reste partout', () => {
  const mine = { 'srv-aaa': { v: 1, id: 'srv-aaa', updated: 5, forgotten: true }, 'srv-bbb': card('srv-bbb', 9, { fromServer: true }) };
  assert.deepEqual(want([{ id: 'srv-aaa', updated: 99 }, { id: 'srv-bbb', updated: 7, forgotten: true }, { id: 'srv-ccc', updated: 7, forgotten: true }], mine), ['srv-bbb'], 'jamais connue ici : rien à oublier');
  assert.deepEqual(take({ v: 1, id: 'srv-bbb', updated: 7, forgotten: true }, mine['srv-bbb']), { v: 1, id: 'srv-bbb', updated: 10, forgotten: true });
});
test('deux ordinateurs reprennent la même fiche : contenu identique, une seule fiche publiée', () => {
  const e = card('srv-aaa', 5, { machine: 'serveur', project: 'x' });
  assert.equal(JSON.stringify(take(e, null)), JSON.stringify(take(JSON.parse(JSON.stringify(e)), null)));
  assert.deepEqual(want([{ id: 'srv-aaa', updated: 5 }], { 'srv-aaa': take(e, null) }), [], 'déjà reçue par la synchro : pas redemandée');
});
test('oubli croisé entre deux ordinateurs : la fiche du serveur ne revient pas, l’oubli atteint tout le monde', () => {
  const gone = { v: 1, id: 'srv-aaa', updated: 10, forgotten: true }, newer = card('srv-aaa', 20, { fromServer: true });
  // le PC a la version 20, l'oubli du Mac date de 10 : il s'applique quand même
  assert.deepEqual(receive(newer, gone), { keep: { ...gone, updated: 21 }, taken: true });
  // le Mac reçoit la version 20 : refusée, et son oubli repart plus récent qu'elle
  assert.deepEqual(receive(gone, newer), { keep: { ...gone, updated: 21 }, taken: false });
  // fiches ordinaires : la plus récente gagne, comme avant (« réanalyser » recrée des fiches oubliées)
  assert.equal(receive(gone, card('srv-aaa', 20)).taken, true); assert.equal(receive(card('srv-aaa', 20), gone).taken, false);
});
test('titre corrigé ici : gardé quand la fiche avance sur le serveur', () => {
  const e = take(card('srv-aaa', 9), card('srv-aaa', 5, { fromServer: true, titleHere: true, summary: { title: 'Mon titre' } }));
  assert.equal(e.summary.title, 'Mon titre'); assert.equal(e.titleHere, true); assert.equal(e.updated, 9);
  // corrigé deux fois sur le serveur : la dernière correction arrive
  const fixed = (n, title) => card('srv-aaa', n, { titleFixed: true, summary: { title } });
  assert.equal(take(fixed(9, 'Deuxième'), take(fixed(5, 'Première'), null)).summary.title, 'Deuxième');
});
test('fiche reçue : champs connus seulement, marquée comme venue du serveur', () => {
  const e = take({ ...card('srv-aaa-p1', 5), of: 'srv-aaa', project: '~/projets/x', intrus: 'x', fromServer: false }, null);
  assert.deepEqual(e, { v: 1, id: 'srv-aaa-p1', updated: 5, of: 'srv-aaa', summary: { title: 'T' }, project: '~/projets/x', obs: [], fromServer: true });
  assert.equal(take({ ...card('srv-aaa', 5), of: 'mac-autre' }, null).of, undefined, 'rattachée à sa propre conversation seulement');
});
