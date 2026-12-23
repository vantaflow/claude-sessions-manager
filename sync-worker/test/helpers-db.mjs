// Base SQLite en mémoire (schema.sql) avec l'interface de D1, pour les tests unitaires.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));
export function memoryDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
  const run = (sql, args) => {
    // node:sqlite lie mal les paramètres numérotés (?1 répété) : dépliés en « ? » (comme test/turso-mock.mjs)
    const a = []; let numbered = false;
    const st = db.prepare(sql.replace(/\?(\d+)/g, (_, n) => { numbered = true; a.push(args[Number(n) - 1]); return '?'; }));
    if (!numbered) a.push(...args);
    if (/^\s*(SELECT|WITH)/i.test(sql) || /\bRETURNING\b/i.test(sql)) { const results = st.all(...a).map(r => ({ ...r })); return { results, meta: { changes: /RETURNING/i.test(sql) ? results.length : 0 } }; }
    return { results: [], meta: { changes: Number(st.run(...a).changes) } };
  };
  const stmt = (sql, args = []) => ({ bind: (...x) => stmt(sql, x), first: async () => run(sql, args).results[0] ?? null, all: async () => run(sql, args), run: async () => run(sql, args), now: () => run(sql, args) });
  return {
    raw: db, prepare: sql => stmt(sql),
    batch: async list => { db.exec('BEGIN'); try { const out = list.map(s => s.now()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
