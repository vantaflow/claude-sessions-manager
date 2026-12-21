// Page Mon compte (src/account-page.js) : carte « Stockage » (copie Google Drive). La fonction pure mirrorHtml est
// extraite de la page entre ses repères et évaluée avec node:vm (avec l'échappement esc de la page), sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { ACCOUNT_PAGE } from '../src/account-page.js';

const START = '/* ---- carte Stockage ---- */', END = '/* ---- fin carte Stockage ---- */';
function load() {
  const a = ACCOUNT_PAGE.indexOf(START), b = ACCOUNT_PAGE.indexOf(END);
  assert.ok(a > 0 && b > a, 'repères de la carte Stockage présents');
  const escLine = /^var esc = .*$/m.exec(ACCOUNT_PAGE)?.[0];
  assert.ok(escLine, 'échappement de la page trouvé');
  const ctx = {};
  vm.runInNewContext(escLine + '\n' + ACCOUNT_PAGE.slice(a, b) + '\nthis.mirrorHtml = mirrorHtml;', ctx);
  return ctx.mirrorHtml;
}
const T0 = Date.UTC(2026, 11, 20, 12);
const text = h => h.replace(/<[^>]*>/g, ' ');

test('carte Stockage : copie non activée — bouton « Copier aussi dans mon Google Drive », avertissement, code à ressaisir', () => {
  const h = load()({ on: false }, '');
  assert.match(h, /data-a="gdconnect"[^>]*>Copier aussi dans mon Google Drive</);
  assert.match(text(h), /serveur/);
  assert.match(h, /Application non vérifiée/);
  assert.match(text(h), /ressaisir ton code/);
});

test('carte Stockage : copie activée — date de branchement, pas de bouton de branchement', () => {
  const h = load()({ on: true, since: T0 }, '');
  assert.match(text(h), /Copie activée/);
  assert.match(text(h), /20 décembre 2026/);
  assert.doesNotMatch(h, /data-a="gdconnect"/);
});

test('carte Stockage : message d’erreur échappé, valeurs inconnues jamais injectées', () => {
  const f = load();
  const h = f({ on: false }, '<img src=x onerror=1>');
  assert.ok(h.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(!h.includes('<img'));
  const g = f({ on: true, since: '<b id="x">' }, '');
  assert.ok(!g.includes('id="x"'), 'date jamais injectée');
});

test('carte Stockage : état de la copie — à jour, en retard (n), déconnecté avec bouton rebrancher', () => {
  const f = load();
  const ok = text(f({ on: true, state: 'ok', late: 0, since: T0, at: T0 }, ''));
  assert.match(ok, /Copie à jour/);
  const late = text(f({ on: true, state: 'late', late: 7, since: T0, at: 0 }, ''));
  assert.match(late, /Copie en retard \(7\)/);
  const b = f({ on: true, state: 'broken', late: 2, since: T0, at: 0 }, '');
  assert.match(text(b), /Google Drive déconnecté, rebranchez-le/);
  assert.match(b, /data-a="gdconnect"/, 'bouton rebrancher = connect');
  assert.doesNotMatch(text(b), /Copie à jour/);
  assert.ok(!f({ on: true, state: 'late', late: '<i>', since: T0 }, '').includes('<i>'), 'nombre jamais injecté');
});

test('carte Stockage : copie activée — bouton « Arrêter la copie » ; non activée — absent', () => {
  const f = load();
  const on = f({ on: true, state: 'ok', late: 0, since: T0, at: T0 }, '');
  assert.match(on, /data-a="gdstop"[^>]*>Arrêter la copie</);
  const br = f({ on: true, state: 'broken', late: 0, since: T0, at: 0 }, '');
  assert.match(br, /data-a="gdstop"/);
  assert.doesNotMatch(f({ on: false }, ''), /data-a="gdstop"/);
});
