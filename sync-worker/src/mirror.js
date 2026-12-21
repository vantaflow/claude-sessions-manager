// Copie miroir Google Drive (D-18 et suivantes) : le serveur reste la référence ; Drive reçoit une copie après coup.
// mirrorPut : après la réponse réussie du PUT d'un morceau (ctx.waitUntil), copie dans le dossier de l'espace ; un seul
//   fichier par clé (écriture gardée sur le fid lu : le perdant d'une course, ou l'ancien fichier, est effacé au mieux).
//   Erreur « broken » → markBroken ; toute autre erreur → rien (le rattrapage nocturne reprendra). Jamais d'exception.
// mirrorDrop : morceaux effacés du serveur → del = 1 (effacement réel sur Drive par le rattrapage) ; aucun appel Google.
// Budget d'un mirrorPut : 1 lecture + jeton (1, +1 sur 401) + envoi (1, +1 sur 401) + écriture (1) + effacement (1) ≤ 7.
import { gdriveEnabled } from './gdrive-config.js';
import { gdrive } from './gdrive.js';
import { store } from './store.js';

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

// ---------------------------------------------------------------- rattrapage nocturne et état (S-04)
// Clé d'un morceau en SQL (même forme que partKey d'index.js : <space>/<uid>/<ver>/<n>)
const PKEY = "p.space || '/' || p.uid || '/' || p.ver || '/' || p.n";
// morceaux de la version en vigueur (validés) sans fichier Drive retenu
const MISSING = `FROM csm_parts p JOIN csm_transcripts t ON t.space = p.space AND t.uid = p.uid AND t.ver = p.ver
  WHERE p.space = ?1 AND p.ok = 1 AND NOT EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = p.space AND f.k = ${PKEY})`;

// État de la copie pour Mon compte : undefined si Drive n'est pas configuré sur ce serveur.
// late = morceaux en vigueur pas encore copiés ; at = dernière copie réussie (rattrapage).
export async function mirrorStatus(env, space) {
  if (!gdriveEnabled(env)) return undefined;
  const g = await env.DB.prepare('SELECT state, since, last_ok FROM csm_gdrive WHERE space = ? AND tok IS NOT NULL').bind(space).first();
  if (!g) return { on: false, state: 'ok', late: 0, since: 0, at: 0 };
  // une ligne del = 1 (suppression à reporter) ne vaut pas copie
  const late = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM csm_parts p JOIN csm_transcripts t ON t.space = p.space AND t.uid = p.uid AND t.ver = p.ver
    WHERE p.space = ?1 AND p.ok = 1 AND NOT EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = p.space AND f.k = ${PKEY} AND f.del = 0)`).bind(space).first())?.n || 0;
  return { on: true, state: g.state === 'broken' ? 'broken' : late ? 'late' : 'ok', late, since: g.since, at: g.last_ok || 0 };
}

// Rattrapage nocturne (dernier temps de scheduled) : au plus `spaces` espaces (ceux copiés il y a le plus longtemps
// d'abord : rotation par tried, daté à chaque tentative, réussie ou non : un espace en erreur Drive ne garde pas sa place) et `calls` requêtes Google en tout (compteur dur sur fetch). Par espace : suppressions
// marquées (del = 1, un /batch ; seules les réussites retirent les lignes), puis morceaux en vigueur manquants, lus dans
// le stockage du serveur. Écritures en base groupées en un seul lot à la fin. Jamais d'exception.
// Sous-requêtes : base 2 + 2 par espace + 1 (+ 1 par espace broken), Google ≤ calls, stockage ≤ calls.
export async function mirrorCatchUp(env, { spaces = 3, calls = 15 } = {}) {
  if (!gdriveEnabled(env)) return;
  try {
    const now = Date.now();
    const list = (await env.DB.prepare(
      `SELECT g.space, g.tok, g.folder FROM csm_gdrive g WHERE g.tok IS NOT NULL AND g.folder IS NOT NULL AND g.state <> 'broken'
         AND (EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = g.space AND f.del = 1)
           OR EXISTS (SELECT 1 FROM csm_parts p JOIN csm_transcripts t ON t.space = p.space AND t.uid = p.uid AND t.ver = p.ver
             WHERE p.space = g.space AND p.ok = 1 AND NOT EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = p.space AND f.k = ${PKEY})))
       ORDER BY COALESCE(g.tried, 0), g.at LIMIT ?1`,
    ).bind(spaces).all()).results || [];
    if (!list.length) return;
    let left = calls;
    const budget = (url, init) => { if (left <= 0) return Promise.reject(new Error('budget')); left--; return globalThis.fetch(url, init); };
    const st = store(env), writes = [];
    for (const row of list) {
      if (left <= 0) break;
      const { space, tok, folder } = row;
      const d = gdrive(env, { space, tok, folder, fetch: budget });
      let ok = true;
      try {
        const dels = (await env.DB.prepare('SELECT k, fid FROM csm_gdrive_files WHERE space = ? AND del = 1 LIMIT 100').bind(space).all()).results || [];
        const noFid = dels.filter(r => !r.fid).map(r => r.k);
        if (noFid.length) writes.push(env.DB.prepare('DELETE FROM csm_gdrive_files WHERE space = ?1 AND del = 1 AND fid IS NULL AND k IN (SELECT value FROM json_each(?2))').bind(space, JSON.stringify(noFid)));
        const fids = dels.filter(r => r.fid).map(r => r.fid);
        if (fids.length) {
          const { deleted, error } = await d.del(fids);
          if (deleted.length) writes.push(env.DB.prepare('DELETE FROM csm_gdrive_files WHERE space = ?1 AND del = 1 AND fid IN (SELECT value FROM json_each(?2))').bind(space, JSON.stringify(deleted)));
          if (error) throw error;
        }
        const miss = left > 0 ? (await env.DB.prepare(`SELECT ${PKEY} AS k ${MISSING} LIMIT ?2`).bind(space, left).all()).results || [] : [];
        for (const { k } of miss) {
          if (left <= 0) { ok = false; break; }
          const body = await st.get(k);
          if (!body) continue; // effacé entre-temps : le ménage du serveur le retirera
          const fid = await d.put(k, body);
          // gardée sur le branchement et sur l'absence de ligne (une copie concurrente de mirrorPut l'emporte)
          writes.push(env.DB.prepare(
            `INSERT INTO csm_gdrive_files (space, k, fid, del) SELECT ?1, ?2, ?3, 0
               WHERE EXISTS (SELECT 1 FROM csm_gdrive WHERE space = ?1 AND tok = ?4 AND folder = ?5) ON CONFLICT(space, k) DO NOTHING`,
          ).bind(space, k, fid, tok, folder));
        }
      } catch (e) {
        ok = false;
        if (e && e.kind === 'broken') await markBroken(env, space, tok).catch(() => {});
      }
      writes.push(ok
        ? env.DB.prepare('UPDATE csm_gdrive SET last_ok = ?2, tried = ?2 WHERE space = ?1 AND tok = ?3').bind(space, now, tok)
        : env.DB.prepare('UPDATE csm_gdrive SET tried = ?2 WHERE space = ?1 AND tok = ?3').bind(space, now, tok));
    }
    if (writes.length) await env.DB.batch(writes);
  } catch { } // une panne (base, stockage, Google) n'arrête jamais le reste du ménage nocturne
}
