// Schéma de l'option « mémoire IA lisible par le serveur » (schema.sql + migrations/2026-12-21-memoire-option.sql) :
// table csm_memory_opt, CREATE IF NOT EXISTS seulement, aucune table existante touchée ; base SQLite en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
const MIG = 'migrations/2026-12-21-memoire-option.sql';
const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => ({ name: c.name, type: c.type, notnull: c.notnull, dflt: c.dflt_value, pk: c.pk }));

test('migration mémoire : CREATE TABLE IF NOT EXISTS csm_memory_opt uniquement', () => {
  const stmts = read(MIG).replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 1);
  assert.match(stmts[0], /^CREATE TABLE IF NOT EXISTS csm_memory_opt\b/i);
});

test('schema.sql : table csm_memory_opt (défaut off), migration rejouée deux fois sans rien changer', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(read('schema.sql'));
  const before = db.prepare("SELECT name, sql FROM sqlite_master WHERE name <> 'csm_memory_opt' AND name NOT LIKE 'sqlite_autoindex_csm_memory_opt%' ORDER BY name").all();
  db.exec(read(MIG)); db.exec(read(MIG));
  const after = db.prepare("SELECT name, sql FROM sqlite_master WHERE name <> 'csm_memory_opt' AND name NOT LIKE 'sqlite_autoindex_csm_memory_opt%' ORDER BY name").all();
  assert.deepEqual(after, before, 'aucune table existante touchée');
  assert.deepEqual(cols(db, 'csm_memory_opt'), [
    { name: 'space', type: 'TEXT', notnull: 0, dflt: null, pk: 1 },
    { name: 'enabled', type: 'INTEGER', notnull: 1, dflt: '0', pk: 0 },
    { name: 'since', type: 'INTEGER', notnull: 0, dflt: null, pk: 0 },
    { name: 'at', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 },
  ]);
  db.exec("INSERT INTO csm_memory_opt(space, at) VALUES ('s', 1)");
  assert.equal(db.prepare('SELECT enabled FROM csm_memory_opt').get().enabled, 0, 'désactivée par défaut');
  db.close();
});

// débit des routes /memory par espace (revue sécurité de S-02) : table csm_memory_rate
const RATE_MIG = 'migrations/2026-12-21-memoire-debit.sql';
test('migration débit mémoire : CREATE TABLE IF NOT EXISTS csm_memory_rate uniquement, même table que schema.sql, rejouable', () => {
  const stmts = read(RATE_MIG).replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 1);
  assert.match(stmts[0], /^CREATE TABLE IF NOT EXISTS csm_memory_rate\b/i);
  const fromSchema = new DatabaseSync(':memory:'), fromMig = new DatabaseSync(':memory:');
  fromSchema.exec(read('schema.sql'));
  const before = fromSchema.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%csm_memory_rate%' ORDER BY name").all();
  fromSchema.exec(read(RATE_MIG)); fromSchema.exec(read(RATE_MIG));
  assert.deepEqual(fromSchema.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%csm_memory_rate%' ORDER BY name").all(), before, 'aucune table existante touchée');
  fromMig.exec(read(RATE_MIG));
  const want = [
    { name: 'space', type: 'TEXT', notnull: 1, dflt: null, pk: 1 },
    { name: 'kind', type: 'TEXT', notnull: 1, dflt: null, pk: 2 },
    { name: 'win', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 },
    { name: 'n', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 },
  ];
  assert.deepEqual(cols(fromSchema, 'csm_memory_rate'), want);
  assert.deepEqual(cols(fromMig, 'csm_memory_rate'), want);
  fromSchema.close(); fromMig.close();
});

// jetons « lecture mémoire » d'un compte (S-05) : table csm_memory_tokens
const TOK_MIG = 'migrations/2026-12-22-memoire-jetons.sql';
test('migration jetons mémoire : table csm_memory_tokens et son index uniquement, mêmes que schema.sql, rejouable, empreinte seule', () => {
  const stmts = read(TOK_MIG).replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 2);
  assert.match(stmts[0], /^CREATE TABLE IF NOT EXISTS csm_memory_tokens\b/i);
  assert.match(stmts[1], /^CREATE INDEX IF NOT EXISTS csm_memory_tokens_space ON csm_memory_tokens\(space\)$/i);
  const fromSchema = new DatabaseSync(':memory:'), fromMig = new DatabaseSync(':memory:');
  fromSchema.exec(read('schema.sql'));
  const others = () => fromSchema.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%csm_memory_tokens%' ORDER BY name").all();
  const before = others();
  fromSchema.exec(read(TOK_MIG)); fromSchema.exec(read(TOK_MIG));
  assert.deepEqual(others(), before, 'aucune table existante touchée');
  fromMig.exec(read(TOK_MIG));
  const want = [
    { name: 'h', type: 'TEXT', notnull: 0, dflt: null, pk: 1 },
    { name: 'space', type: 'TEXT', notnull: 1, dflt: null, pk: 0 },
    { name: 'label', type: 'TEXT', notnull: 1, dflt: "''", pk: 0 },
    { name: 'created', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 },
    { name: 'last_used', type: 'INTEGER', notnull: 0, dflt: null, pk: 0 },
    { name: 'kind', type: 'TEXT', notnull: 1, dflt: "'jeton'", pk: 0 },
    { name: 'exp', type: 'INTEGER', notnull: 0, dflt: null, pk: 0 },
  ];
  assert.deepEqual(cols(fromSchema, 'csm_memory_tokens'), want);
  assert.deepEqual(cols(fromMig, 'csm_memory_tokens'), want);
  fromSchema.close(); fromMig.close();
});

// connexions OAuth au MCP distant (S-07) : clients, codes, connexions
const OAUTH_MIG = 'migrations/2026-12-22-memoire-oauth.sql';
test('migration OAuth : trois tables et leurs index uniquement, mêmes que schema.sql, rejouable, autres tables intactes', () => {
  const stmts = read(OAUTH_MIG).replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 8);
  for (const s of stmts) assert.match(s, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS csm_oauth_/);
  const fromSchema = new DatabaseSync(':memory:'), fromMig = new DatabaseSync(':memory:');
  fromSchema.exec(read('schema.sql'));
  const others = () => fromSchema.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%csm_oauth_%' ORDER BY name").all();
  const oauth = db => db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE name LIKE 'csm_oauth_%' ORDER BY name").all().map(x => ({ ...x }));
  const before = others();
  fromSchema.exec(read(OAUTH_MIG)); fromSchema.exec(read(OAUTH_MIG));
  assert.deepEqual(others(), before, 'aucune table existante touchée');
  fromMig.exec(read(OAUTH_MIG));
  assert.deepEqual(oauth(fromMig), oauth(fromSchema));
  const names = t => cols(fromMig, t).map(c => c.name + (c.notnull ? '!' : ''));
  for (const t of ['csm_oauth_clients', 'csm_oauth_codes', 'csm_oauth_grants']) assert.deepEqual(cols(fromSchema, t), cols(fromMig, t), t);
  assert.deepEqual(names('csm_oauth_clients'), ['id', 'name!', 'uris!', 'created!', 'used']);
  assert.deepEqual(names('csm_oauth_codes'), ['h', 'grant_id!', 'client!', 'space!', 'label!', 'uri!', 'challenge!', 'resource!', 'scope!', 'exp!', 'used', 'taken']);
  assert.deepEqual(names('csm_oauth_grants'), ['id', 'space!', 'client!', 'label!', 'host!', 'resource!', 'scope!', 'created!', 'last_used', 'access_h!', 'access_exp!', 'access_seen!', 'prev_access_h', 'prev_access_exp', 'family_h!', 'refresh_h!', 'prev_h', 'prev_at', 'rotated', 'exp!']);
  fromSchema.close(); fromMig.close();
});

// effacements en attente (S-06) : table csm_memory_purge
const PURGE_MIG = 'migrations/2026-12-22-memoire-purge.sql';
test('migration effacements : table csm_memory_purge uniquement, même que schema.sql, rejouable, autres tables intactes', () => {
  const stmts = read(PURGE_MIG).replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 1);
  assert.match(stmts[0], /^CREATE TABLE IF NOT EXISTS csm_memory_purge\b/i);
  const fromSchema = new DatabaseSync(':memory:'), fromMig = new DatabaseSync(':memory:');
  fromSchema.exec(read('schema.sql'));
  const all = () => fromSchema.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all(), before = all();
  fromSchema.exec(read(PURGE_MIG)); fromSchema.exec(read(PURGE_MIG));
  assert.deepEqual(all(), before);
  fromMig.exec(read(PURGE_MIG));
  const want = [{ name: 'space', type: 'TEXT', notnull: 0, dflt: null, pk: 1 }, { name: 'at', type: 'INTEGER', notnull: 1, dflt: null, pk: 0 }];
  assert.deepEqual(cols(fromSchema, 'csm_memory_purge'), want); assert.deepEqual(cols(fromMig, 'csm_memory_purge'), want);
  fromSchema.close(); fromMig.close();
});
