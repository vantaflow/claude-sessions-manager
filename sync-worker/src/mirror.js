// Copie miroir Google Drive (D-18 et suivantes) : le serveur reste la référence ; Drive reçoit une copie après coup.
// mirrorPut : après la réponse réussie du PUT d'un morceau (ctx.waitUntil), copie dans le dossier de l'espace ; un seul
//   fichier par clé (écriture gardée sur le fid lu : le perdant d'une course, ou l'ancien fichier, est effacé au mieux).
//   Erreur « broken » → markBroken ; toute autre erreur → rien (le rattrapage nocturne reprendra). Jamais d'exception.
// mirrorDrop : morceaux effacés du serveur → del = 1 (effacement réel sur Drive par le rattrapage) ; aucun appel Google.
// Budget d'un mirrorPut : 1 lecture + jeton (1, +1 sur 401) + envoi (1, +1 sur 401) + écriture (1) + effacement (1) ≤ 7.
import { closedSql } from './signup.js';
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
  // gardée sur le branchement (même jeton, même dossier), sur le fid lu avant l'envoi et sur l'existence du morceau
  // sur le serveur (ADV-1 : effacé entre-temps → aucune ligne, une ligne del = 1 n'est jamais remise à 0)
  const [, uid, ver, n] = key.split('/');
  const out = await env.DB.prepare(
    `INSERT INTO csm_gdrive_files (space, k, fid, del)
     SELECT ?1, ?2, ?3, 0 WHERE EXISTS (SELECT 1 FROM csm_gdrive WHERE space = ?1 AND tok = ?4 AND folder = ?5)
       AND EXISTS (SELECT 1 FROM csm_parts WHERE space = ?1 AND uid = ?7 AND ver = ?8 AND n = ?9)
     ON CONFLICT(space, k) DO UPDATE SET fid = excluded.fid, del = 0 WHERE csm_gdrive_files.fid IS ?6`,
  ).bind(space, key, fid, row.tok, row.folder, row.fid ?? null, uid ?? '', ver ?? '', Number(n)).run().catch(() => null);
  const won = !!out?.meta?.changes;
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
  try { return await status(env, space); } catch { return undefined; } // tables absentes, base en panne : /account reste 200
}
async function status(env, space) {
  const g = await env.DB.prepare('SELECT state, since, last_ok FROM csm_gdrive WHERE space = ? AND tok IS NOT NULL').bind(space).first();
  if (!g) return { on: false, state: 'ok', late: 0, since: 0, at: 0 };
  // une ligne del = 1 (suppression à reporter) ne vaut pas copie
  const late = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM csm_parts p JOIN csm_transcripts t ON t.space = p.space AND t.uid = p.uid AND t.ver = p.ver
    WHERE p.space = ?1 AND p.ok = 1 AND NOT EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = p.space AND f.k = ${PKEY} AND f.del = 0)`).bind(space).first())?.n || 0;
  return { on: true, state: g.state === 'broken' ? 'broken' : late ? 'late' : 'ok', late, since: g.since, at: g.last_ok || 0 };
}

// Rattrapage nocturne (dernier temps de scheduled) : au plus `spaces` espaces (ceux copiés il y a le plus longtemps
// d'abord : rotation par tried, daté à chaque tentative, réussie ou non, même si une étape échoue) et `calls` requêtes
// Google en tout (compteur dur sur fetch). Budget global `subs` : toutes les sous-requêtes (base, stockage, Google) ;
// un morceau n'est entrepris que s'il reste de quoi le finir (PART) plus la marge de fin (RESERVE). Par espace :
// suppressions marquées (del = 1, un /batch ; seules les réussites retirent les lignes), puis morceaux en vigueur
// manquants, lus dans le stockage du serveur ; chaque ligne écrite juste après son envoi (ADV-2), gardée comme
// copy() (branchement, absence de ligne, morceau encore présent) ; perdant → son fichier effacé (ADV-3).
// Sans hôte servi et avec GDRIVE_TEST (tests seulement) : rien (SEC-3, jamais l'adresse de test ni Google réel).
// Jamais d'exception.
const PART = 8; // lecture stockage + blocage relu + jeton (2) + envoi (2) + ligne + effacement du perdant
const RESERVE = 2; // datation de tried (+ markBroken)
export async function mirrorCatchUp(env, { spaces = 3, calls = 15, subs = 40 } = {}) {
  if (!gdriveEnabled(env)) return;
  if (env.GDRIVE_TEST === '1' && !env._url) return;
  let used = 0;
  const q = (sql, ...args) => { used++; return env.DB.prepare(sql).bind(...args); };
  try {
    const now = Date.now();
    const list = (await q(
      `SELECT g.space, g.tok, g.folder FROM csm_gdrive g WHERE g.tok IS NOT NULL AND g.folder IS NOT NULL AND g.state <> 'broken'
         AND NOT EXISTS (SELECT 1 FROM csm_blocked b WHERE b.space = g.space) AND NOT ${closedSql(env, 'g.space')}
         AND (EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = g.space AND f.del = 1)
           OR EXISTS (SELECT 1 FROM csm_parts p JOIN csm_transcripts t ON t.space = p.space AND t.uid = p.uid AND t.ver = p.ver
             WHERE p.space = g.space AND p.ok = 1 AND NOT EXISTS (SELECT 1 FROM csm_gdrive_files f WHERE f.space = p.space AND f.k = ${PKEY})))
       ORDER BY COALESCE(g.tried, 0), g.at LIMIT ?1`, spaces).all()).results || [];
    let left = calls;
    const budget = (url, init) => { if (left <= 0) return Promise.reject(new Error('budget')); left--; used++; return globalThis.fetch(url, init); };
    const st = store(env);
    const room = () => subs - used - RESERVE;
    for (const row of list) {
      if (left <= 0 || room() < 3) break;
      const { space, tok, folder } = row;
      const d = gdrive(env, { space, tok, folder, fetch: budget });
      let ok = true;
      try {
        const dels = (await q('SELECT k, fid FROM csm_gdrive_files WHERE space = ? AND del = 1 LIMIT 100', space).all()).results || [];
        const noFid = dels.filter(r => !r.fid).map(r => r.k);
        if (noFid.length) await q('DELETE FROM csm_gdrive_files WHERE space = ?1 AND del = 1 AND fid IS NULL AND k IN (SELECT value FROM json_each(?2))', space, JSON.stringify(noFid)).run();
        const fids = dels.filter(r => r.fid).map(r => r.fid);
        if (fids.length) {
          if (room() < 3) throw new Error('budget');
          const { deleted, error } = await d.del(fids);
          if (deleted.length) await q('DELETE FROM csm_gdrive_files WHERE space = ?1 AND del = 1 AND fid IN (SELECT value FROM json_each(?2))', space, JSON.stringify(deleted)).run();
          if (error) throw error;
        }
        const max = Math.min(left, Math.floor((room() - 1) / PART));
        const miss = max > 0 ? (await q(`SELECT ${PKEY} AS k, p.uid, p.ver, p.n ${MISSING} LIMIT ?2`, space, max).all()).results || [] : [];
        if (max <= 0) ok = false;
        for (const { k, uid, ver, n } of miss) {
          if (left <= 0 || room() < PART) { ok = false; break; }
          used++;
          const body = await st.get(k);
          if (await q(`SELECT 1 AS x FROM csm_blocked WHERE space = ?1 UNION SELECT 1 WHERE ${closedSql(env, '?1')}`, space).first()) { ok = false; break; } // bloqué pendant le passage : plus rien ne part
          if (!body) continue; // effacé entre-temps : le ménage du serveur le retirera
          const fid = await d.put(k, body);
          // gardée sur le branchement, l'absence de ligne (une copie concurrente de mirrorPut l'emporte) et le morceau
          const out = await q(
            `INSERT INTO csm_gdrive_files (space, k, fid, del) SELECT ?1, ?2, ?3, 0
               WHERE EXISTS (SELECT 1 FROM csm_gdrive WHERE space = ?1 AND tok = ?4 AND folder = ?5)
                 AND EXISTS (SELECT 1 FROM csm_parts WHERE space = ?1 AND uid = ?6 AND ver = ?7 AND n = ?8)
               ON CONFLICT(space, k) DO NOTHING`, space, k, fid, tok, folder, uid, ver, n).run().catch(() => null);
          if (!out?.meta?.changes) await d.del([fid]).catch(() => {});
        }
      } catch (e) {
        ok = false;
        if (e && e.kind === 'broken') { used++; await markBroken(env, space, tok).catch(() => {}); }
      } finally {
        // rotation : tentative datée quoi qu'il arrive (une étape en échec ne garde pas la place de l'espace)
        await q(ok ? 'UPDATE csm_gdrive SET last_ok = ?2, tried = ?2 WHERE space = ?1 AND tok = ?3' : 'UPDATE csm_gdrive SET tried = ?2 WHERE space = ?1 AND tok = ?3', space, now, tok).run().catch(() => {});
      }
    }
  } catch { } // une panne (base, stockage, Google) n'arrête jamais le reste du ménage nocturne
}
