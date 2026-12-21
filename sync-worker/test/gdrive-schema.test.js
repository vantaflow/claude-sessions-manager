// Schéma de la copie Google Drive (schema.sql + migrations/2026-12-21-gdrive-copie.sql) : tables csm_gdrive*,
// CREATE IF NOT EXISTS seulement, aucune table existante touchée ; exécuté sur une base SQLite en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
const MIG = 'migrations/2026-12-21-gdrive-copie.sql';
const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => ({ name: c.name, type: c.type, notnull: c.notnull, dflt: c.dflt_value, pk: c.pk }));

test('migration gdrive : CREATE … IF NOT EXISTS uniquement, aucune autre instruction', () => {
  const sql = read(MIG).replace(/--.*$/gm, '');
  const stmts = sql.split(';').map(s => s.trim()).filter(Boolean);
  assert.ok(stmts.length >= 4);
  for (const s of stmts) assert.match(s, /^CREATE (TABLE|INDEX) IF NOT EXISTS csm_gdrive/i, s);
});

test('schema.sql : contient les tables gdrive, et la migration rejouée deux fois ne change rien', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(read('schema.sql'));
  const before = db.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'csm_gdrive%' ORDER BY name").all();
  db.exec(read(MIG)); db.exec(read(MIG));
  const after = db.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'csm_gdrive%' ORDER BY name").all();
  assert.deepEqual(after, before, 'aucune table existante touchée');
  assert.deepEqual(cols(db, 'csm_gdrive'), [
    { name: 'space', type: 'TEXT', notnull: 0, dflt: null, pk: 1 },
    { name: 'tok', type: 'BLOB', notnull: 0, dflt: null, pk: 0 },
    { name: 'acct', type: 'TEXT', notnull: 0, dflt: null, pk: 0 },
    { name: 'folder', type: 'TEXT', notnull: 0, dflt: null, pk: 0 },
    { name: 'state', type: 'TEXT', notnull: 1, dflt: "'ok'", pk: 0 },
    { name: 'since', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 },
    { name: 'at', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 },
    { name: 'last_ok', type: 'INTEGER', notnull: 0, dflt: null, pk: 0 },
    { name: 'tried', type: 'INTEGER', notnull: 0, dflt: null, pk: 0 },
  ]);
  assert.deepEqual(cols(db, 'csm_gdrive_files').map(c => [c.name, c.pk]), [['space', 1], ['k', 2], ['fid', 0], ['del', 0]]);
  assert.deepEqual(cols(db, 'csm_gdrive_files').find(c => c.name === 'del'), { name: 'del', type: 'INTEGER', notnull: 1, dflt: '0', pk: 0 });
  assert.deepEqual(cols(db, 'csm_gdrive_states').map(c => [c.name, c.pk]), [['h', 1], ['space', 0], ['ck', 0], ['exp', 0]]);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND tbl_name='csm_gdrive_states'").get(), 'index sur csm_gdrive_states');
  db.exec("INSERT INTO csm_gdrive(space, since, at) VALUES ('s', 1, 1)");
  assert.equal(db.prepare("SELECT state FROM csm_gdrive").get().state, 'ok');
  db.close();
});

test('acct : commenté comme HMAC du permissionId, jamais l’identifiant', () => {
  for (const f of ['schema.sql', MIG]) {
    const line = read(f).split('\n').find(l => /^\s*acct\b/.test(l));
    assert.ok(line && /HMAC/.test(line) && /permissionId/.test(line), f);
  }
});
