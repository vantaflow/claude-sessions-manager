// Découpage d'un fichier SQL en instructions pour Turso (src/turso.js) : chacune doit être complète à elle seule
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { statements } from '../src/turso.js';

const schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const objects = db => db.prepare("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all().map(x => ({ ...x }));

test('schema.sql : chaque instruction passe seule, deux fois, et donne la même base que le fichier entier', () => {
  const one = new DatabaseSync(':memory:'), all = new DatabaseSync(':memory:');
  for (let i = 0; i < 2; i++) for (const s of statements(schema)) one.exec(s);
  all.exec(schema);
  assert.deepEqual(objects(one), objects(all));
});
test('« ; » en fin de commentaire ignoré ; « -- » et « ; » dans un texte gardés', () => {
  assert.deepEqual(statements("-- a ;\nCREATE TABLE t (x, -- b ;\n y);\nINSERT INTO t VALUES ('c -- d', 'l''e; f');\n-- fin ;\n"), ['CREATE TABLE t (x, \n y)', "INSERT INTO t VALUES ('c -- d', 'l''e; f')"]);
});
