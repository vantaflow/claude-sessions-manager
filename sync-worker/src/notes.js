// Fiches privées de « Mémoire pour Claude Code » (plugin/memoire) : chiffrées sur l'ordinateur du titulaire, avec une clé que ce
// serveur n'a jamais. Il ne voit que l'identifiant de la session, les dates et la taille ; il ne cherche rien et ne résume rien.
//   GET  /memory/notes?since=<n>      { items: [{ id, updated, gone, blob, seq }], more }   dans l'ordre d'écriture (seq)
//   PUT  /memory/notes/<id>           { updated, blob } ou { updated, gone: true } → { ok, applied }
// avec un accès « Claude Code » (jeton kind = 'notes', bon à rien d'autre) ; mêmes lectures et écritures depuis Mon compte, avec sa clé.
// La fiche la plus récente gagne ; une fiche supprimée ne revient jamais.
import { readBody } from './read-body.js';

export const NOTE_MAX = 256 * 1024, NOTES_MAX = 5000, SPACE_MAX = 60 * 1024 * 1024, PAGE_BYTES = 2 * 1024 * 1024;
const ID = /^[\w-]{6,60}$/, B64 = /^[A-Za-z0-9+/]{40,}={0,2}$/;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function listNotes(env, space, since) {
  const from = Number.isSafeInteger(since) && since >= 0 ? since : 0;
  const { results } = await env.DB.prepare('SELECT id, updated, gone, blob, seq, size FROM csm_notes WHERE space = ? AND seq > ? ORDER BY seq LIMIT 101').bind(space, from).all();
  const items = []; let bytes = 0;
  for (const r of results.slice(0, 100)) { if (items.length && bytes + r.size > PAGE_BYTES) break; bytes += r.size; items.push({ id: r.id, updated: r.updated, gone: !!r.gone, blob: r.blob, seq: r.seq }); }
  return json({ items, more: items.length < results.length });
}
export async function putNote(env, space, id, b, now = Date.now()) {
  const gone = b?.gone === true, blob = gone ? '' : b?.blob;
  if (!ID.test(id || '') || !Number.isSafeInteger(b?.updated) || b.updated < 1 || b.updated > now + 864e5 || (!gone && (typeof blob !== 'string' || !B64.test(blob)))) return json({ error: 'fiche invalide' }, 400);
  if (blob.length > NOTE_MAX) return json({ error: 'fiche trop grosse' }, 413);
  // tout d'un seul tenant : numéro d'ordre, version la plus récente, place du compte
  const out = await env.DB.prepare(`INSERT INTO csm_notes (space, id, updated, gone, blob, size, seq)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, (SELECT COALESCE(MAX(seq), 0) + 1 FROM csm_notes WHERE space = ?1)
    WHERE ?4 = 1 OR (SELECT COUNT(*) < ?7 AND COALESCE(SUM(size), 0) + ?6 <= ?8 FROM csm_notes WHERE space = ?1 AND id <> ?2)
    ON CONFLICT(space, id) DO UPDATE SET updated = MAX(excluded.updated, csm_notes.updated), gone = excluded.gone, blob = excluded.blob, size = excluded.size, seq = excluded.seq
      WHERE csm_notes.gone = 0 AND (excluded.gone = 1 OR excluded.updated > csm_notes.updated)`).bind(space, id, b.updated, gone ? 1 : 0, blob, blob.length, NOTES_MAX, SPACE_MAX).run();
  if (out.meta?.changes) return json({ ok: true, applied: true });
  const has = await env.DB.prepare('SELECT 1 AS x FROM csm_notes WHERE space = ? AND id = ?').bind(space, id).first();
  return has ? json({ ok: true, applied: false }) : json({ error: 'place pleine : supprime des fiches dans Mon compte' }, 413);
}
export async function noteBody(req) {
  const raw = await readBody(req, NOTE_MAX + 1024);
  if (!raw) return { big: json({ error: 'fiche trop grosse' }, 413) };
  try { return { b: JSON.parse(new TextDecoder().decode(raw)) }; } catch { return { b: null }; }
}
