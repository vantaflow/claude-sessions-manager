// Migrations 3.128 (securite-comptes) et 3.129 (invitations) : tables nouvelles seulement, rejouable, mêmes tables que schema.sql.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
const MIGS = {
  'migrations/2026-12-22-securite-comptes.sql': ['csm_admin_sessions', 'csm_browser_sessions', 'csm_device_keys', 'csm_rate', 'csm_revoked', 'csm_usage_rows'],
  'migrations/2026-12-23-invitations.sql': ['csm_accounts', 'csm_invitations', 'csm_machines', 'csm_machines_ok', 'csm_server'],
};

for (const [MIG, TABLES] of Object.entries(MIGS)) test(MIG + ' : CREATE … IF NOT EXISTS seulement, rejouable, aucune table existante touchée', () => {
  const stmts = read(MIG).replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  for (const s of stmts) assert.match(s, /^CREATE (TABLE|INDEX) IF NOT EXISTS /i);
  const all = db => db.prepare('SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name').all().map(r => ({ ...r }));
  const full = new DatabaseSync(':memory:'), mig = new DatabaseSync(':memory:');
  full.exec(read('schema.sql'));
  const before = all(full);
  full.exec(read(MIG)); full.exec(read(MIG));
  assert.deepEqual(all(full), before);
  mig.exec(read(MIG));
  assert.deepEqual(all(mig).filter(r => TABLES.includes(r.name)).map(r => r.name), TABLES);
  assert.deepEqual(all(mig), before.filter(r => all(mig).some(x => x.name === r.name)), 'mêmes définitions que schema.sql');
  full.close(); mig.close();
});
