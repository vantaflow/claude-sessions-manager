'use strict';
// « CSM Partage » → « Kalyxo Drive » (lib/sharehome.js) : renommé une fois, lien à l'ancien nom, jamais au moindre doute.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { shareHome, oldLink, OLD, NEW } = require('../lib/sharehome');

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csm-drive-'));
const put = (...p) => { const f = path.join(...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };

test('ancien dossier renommé avec son contenu, ancien chemin toujours valable, plus rien au second passage', () => {
  const h = home(); put(h, OLD, 'a', 'b.txt');
  assert.deepEqual(shareHome(h), { dir: path.join(h, NEW), moved: true });
  assert.ok(fs.existsSync(path.join(h, NEW, 'a', 'b.txt'))); assert.ok(fs.lstatSync(path.join(h, OLD)).isSymbolicLink());
  put(h, OLD, 'par-ancien-chemin.txt'); assert.ok(fs.existsSync(path.join(h, NEW, 'par-ancien-chemin.txt')));
  assert.deepEqual(shareHome(h), { dir: path.join(h, NEW), moved: false });
  assert.equal(oldLink(h, path.join(h, NEW)), path.join(h, OLD)); assert.equal(oldLink(h, path.join(h, 'ailleurs')), '');
});

test('« Kalyxo Drive » supprimé à la main : le lien mort ne ramène pas à l’ancien nom', () => {
  const h = home(); put(h, OLD, 'a.txt'); shareHome(h); fs.rmSync(path.join(h, NEW), { recursive: true });
  assert.deepEqual(shareHome(h), { dir: path.join(h, NEW), moved: false }); assert.equal(oldLink(h, path.join(h, NEW)), path.join(h, OLD));
});

test('nouvelle installation : nouveau nom, rien créé ; aucun lien à retirer', () => {
  const h = home(); assert.deepEqual(shareHome(h), { dir: path.join(h, NEW), moved: false }); assert.deepEqual(fs.readdirSync(h), []); assert.equal(oldLink(h, path.join(h, NEW)), '');
});

test('doute → ancien dossier gardé : les deux existent, session dedans, lien vers un autre endroit', () => {
  const a = home(); put(a, OLD, 'mien.txt'); put(a, NEW, 'autre.txt'); assert.equal(shareHome(a).dir, path.join(a, OLD)); assert.ok(fs.existsSync(path.join(a, OLD, 'mien.txt')));
  const b = home(); put(b, OLD, 'projet', 'x'); assert.equal(shareHome(b, [undefined, path.join(b, OLD, 'projet')]).dir, path.join(b, OLD)); assert.equal(shareHome(b, [path.join(b, OLD + ' 2')]).moved, true, 'dossier voisin : sans effet');
  const c = home(), far = home(); put(far, 'f.txt'); fs.symlinkSync(far, path.join(c, OLD), 'junction'); assert.equal(shareHome(c).dir, path.join(c, OLD)); assert.ok(fs.existsSync(path.join(far, 'f.txt')));
});

test('renommage impossible (fichier ouvert, droits) : ancien dossier gardé', t => {
  const h = home(); put(h, OLD, 'a.txt'); t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('occupé'), { code: 'EBUSY' }); });
  assert.deepEqual(shareHome(h), { dir: path.join(h, OLD), moved: false }); assert.ok(fs.existsSync(path.join(h, OLD, 'a.txt')));
});
