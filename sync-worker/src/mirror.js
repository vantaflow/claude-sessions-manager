// Copie miroir Google Drive (D-18 et suivantes) : le serveur reste la référence ; Drive reçoit une copie après coup.
// mirrorPut : après la réponse réussie du PUT d'un morceau (ctx.waitUntil), copie dans le dossier de l'espace ; un seul
//   fichier par clé (écriture gardée sur le fid lu : le perdant d'une course, ou l'ancien fichier, est effacé au mieux).
//   Erreur « broken » → markBroken ; toute autre erreur → rien (le rattrapage nocturne reprendra). Jamais d'exception.
// mirrorDrop : morceaux effacés du serveur → del = 1 (effacement réel sur Drive par le rattrapage) ; aucun appel Google.
// Budget d'un mirrorPut : 1 lecture + jeton (1, +1 sur 401) + envoi (1, +1 sur 401) + écriture (1) + effacement (1) ≤ 7.
import { gdriveEnabled } from './gdrive-config.js';
import { gdrive } from './gdrive.js';

// state = 'broken' si le jeton est toujours celui qui a échoué (un rebranchement entre-temps n'est pas touché)
export async function markBroken(env, space, tok) {
  await env.DB.prepare("UPDATE csm_gdrive SET state = 'broken' WHERE space = ? AND tok = ?").bind(space, tok).run();
}

async function copy(env, space, key, body) {
  const row = await env.DB.prepare(
    `SELECT g.tok, g.folder, g.state, f.fid FROM csm_gdrive g LEFT JOIN csm_gdrive_files f ON f.space = g.space AND f.k = ?2
     WHERE g.space = ?1`,
  ).bind(space, key).first();
  if (!row || !row.tok || !row.folder || row.state === 'broken') return;
  const d = gdrive(env, { space, tok: row.tok, folder: row.folder });
  let fid;
  try {
    fid = await d.put(key, body);
  } catch (e) {
    if (e && e.kind === 'broken') await markBroken(env, space, row.tok);
    return;
  }
  // gardée sur le branchement (même jeton, même dossier) et sur le fid lu avant l'envoi
  const out = await env.DB.prepare(
    `INSERT INTO csm_gdrive_files (space, k, fid, del)
     SELECT ?1, ?2, ?3, 0 WHERE EXISTS (SELECT 1 FROM csm_gdrive WHERE space = ?1 AND tok = ?4 AND folder = ?5)
     ON CONFLICT(space, k) DO UPDATE SET fid = excluded.fid, del = 0 WHERE csm_gdrive_files.fid IS ?6`,
  ).bind(space, key, fid, row.tok, row.folder, row.fid ?? null).run();
  const won = !!out.meta?.changes;
  const drop = won ? row.fid : fid;
  if (drop) await d.del([drop]).catch(() => {});
}

export function mirrorPut(env, ctx, space, key, body) {
  if (!gdriveEnabled(env)) return;
  const p = copy(env, space, key, body).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(p);
}

// rows = [{ space, uid, ver, n }] : un lot, une requête par espace (clés passées en JSON)
export async function mirrorDrop(env, rows) {
  if (!rows.length || !gdriveEnabled(env)) return;
  try {
    const by = new Map();
    for (const r of rows) {
      if (!by.has(r.space)) by.set(r.space, []);
      by.get(r.space).push(`${r.space}/${r.uid}/${r.ver}/${r.n}`);
    }
    const st = env.DB.prepare('UPDATE csm_gdrive_files SET del = 1 WHERE space = ?1 AND k IN (SELECT value FROM json_each(?2))');
    await env.DB.batch([...by].map(([sp, keys]) => st.bind(sp, JSON.stringify(keys))));
  } catch { } // le serveur a effacé ses morceaux quoi qu'il arrive ; les fichiers Drive restent (rattrapage)
}
