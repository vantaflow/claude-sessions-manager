// Effacement de la mémoire lisible d'un compte (S-06) : option coupée, ou espace supprimé.
// Ordre : 1. dans une même transaction, option coupée (ou retirée), accès retirés, demande inscrite dans csm_memory_purge ;
// plus aucun envoi, jeton ni code n'est alors accepté ; 2. DELETE /space signé au service mémoire ; 3. ligne retirée
// seulement s'il a confirmé, preuve signée à l'appui. Les étapes 1 marchent aussi quand la fonction est coupée sur le serveur
// (MEMORY_URL retirée) : l'effacement attend alors son retour. Sinon la demande est reprise (tâches planifiées, nouvelle demande, réactivation).
import { confirmed, hubSpace, memoryEnabled, serviceCall } from './memory-service.js';
import { RATE_SPACE, dropSpaceStmts, sha256 } from './oauth-store.js';

const PURGE_TIMEOUT_MS = 5000, BATCH = 20;
const MISSING = /no such table: csm_(?:memory_|oauth_|notes)/i;

// demande inscrite, seulement pour un compte qui a déjà activé l'option. at identifie la demande : toujours plus grand
export const askPurgeStmt = (env, space, now) => env.DB.prepare(`INSERT INTO csm_memory_purge (space, at) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM csm_memory_opt WHERE space = ?1)
  ON CONFLICT(space) DO UPDATE SET at = MAX(at + 1, ?2)`).bind(space, now);
// tout ce que la base a de la mémoire d'un compte ; la demande d'abord (elle lit l'option)
export const dropMemoryStmts = (env, space, now) => [
  askPurgeStmt(env, space, now),
  ...['csm_memory_opt', 'csm_memory_rate', 'csm_memory_tokens', 'csm_notes'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space)),
  ...dropSpaceStmts(env, space),
];

// demande en attente : son identifiant, sinon null
export const pendingPurge = async (env, space) => (await env.DB.prepare('SELECT at FROM csm_memory_purge WHERE space = ?').bind(space).first())?.at ?? null;

// reste-t-il quelque chose à désactiver ou à effacer pour ce compte ? (fonction coupée ; faux sans les tables)
export async function memoryLeft(env, space) {
  try {
    return !!await env.DB.prepare('SELECT 1 AS x FROM csm_memory_opt WHERE space = ?1 AND enabled = 1 UNION SELECT 1 FROM csm_memory_purge WHERE space = ?1').bind(space).first();
  } catch { return false; }
}
// espaces des clés SYNC_KEYS : pas de ligne dans csm_spaces
export const keySpaces = env => Promise.all(String(env.SYNC_KEYS || '').split(',').map(x => x.trim()).filter(Boolean).map(sha256));

// mémoire du compte, et ses documents du Hub (effacés même si le compte n'y a plus droit)
const erase = async (env, space) => await eraseOne(env, space) && eraseOne(env, await hubSpace(space));
// documents seulement (Mon compte) : la mémoire reste
export const eraseDocs = async (env, space) => eraseOne(env, await hubSpace(space));
async function eraseOne(env, space) {
  const ts = Date.now(), r = await serviceCall(env, space, 'DELETE', '/space', undefined, { timeout: PURGE_TIMEOUT_MS, ts });
  await r?.body?.cancel();
  return r?.status === 200 && confirmed(env.MEMORY_SECRET, { space, ts }, r.headers.get('x-memory-confirm'));
}
// effacement en attente mené à bout → true s'il n'en reste aucun pour ce compte
export async function runPurge(env, space) {
  const at = await pendingPurge(env, space);
  if (at === null) return true;
  if (!memoryEnabled(env) || !await erase(env, space)) return false;
  await env.DB.prepare('DELETE FROM csm_memory_purge WHERE space = ? AND at = ?').bind(space, at).run();
  return await pendingPurge(env, space) === null; // demande renouvelée pendant l'appel : gardée
}

// suppression d'un espace : mémoire et tables données dans la même transaction (un jeton, un code ou une activation en vol
// ne peut rien y remettre), puis fiches. Ni une panne du service ni une base sans les tables de la mémoire ne l'empêche
// more : autres écritures de la même transaction, avant le retrait des tables (codes retirés, lus dans csm_auth)
export async function dropSpaceRows(env, space, tables, more = []) {
  const memory = dropMemoryStmts(env, space, Date.now()), base = [...more, ...tables.map(t => env.DB.prepare(`DELETE FROM ${t} WHERE space = ?`).bind(space))];
  try { await env.DB.batch([...memory, ...base]); } catch (e) {
    if (!MISSING.test(e?.message || '')) throw e;
    // migrations de la mémoire absentes ou incomplètes : ce qui existe est effacé, une table à la fois
    for (const s of memory) try { await s.run(); } catch (x) { if (!MISSING.test(x?.message || '')) throw x; }
    await env.DB.batch(base);
  }
  try { await runPurge(env, space); } catch {
    // table des demandes absente : une seule tentative, sans reprise
    try { if (memoryEnabled(env)) await erase(env, space); } catch { }
  }
}

// reprise des demandes en attente : BATCH comptes au hasard par passage (un compte toujours en échec ne bloque pas les autres)
// Avant : option d'un espace supprimé (ou supprimé puis recréé avec la même clé) pendant qu'un ancien Worker, qui ignore la
// mémoire, était en service (installer.sh retour) ; son effacement est demandé maintenant
export async function retryPurges(env) {
  const known = new Set(await keySpaces(env));
  const lost = await env.DB.prepare(`SELECT space FROM csm_memory_opt o WHERE NOT EXISTS (SELECT 1 FROM csm_spaces s WHERE s.space = o.space AND s.createdAt <= o.at)
    AND NOT EXISTS (SELECT 1 FROM csm_auth a WHERE a.space = o.space) LIMIT ?`).bind(BATCH + known.size).all();
  for (const { space } of lost.results) if (!known.has(space)) await env.DB.batch(dropMemoryStmts(env, space, Date.now()));
  if (!memoryEnabled(env)) return;
  const { results } = await env.DB.prepare('SELECT space FROM csm_memory_purge ORDER BY RANDOM() LIMIT ?').bind(BATCH).all();
  await Promise.all(results.map(r => runPurge(env, r.space).catch(() => false)));
}

// compteurs de débit des fenêtres passées (la nuit) ; ceux de /oauth sont retirés par purgeOauth
export function purgeRates(env) {
  const now = Date.now(), min = Math.floor(now / 60e3), hour = Math.floor(now / 3600e3);
  const q = (where, win) => env.DB.prepare(`DELETE FROM csm_memory_rate WHERE substr(space, 1, 6) <> ? AND win < ? AND (${where})`).bind(RATE_SPACE, win);
  return env.DB.batch([q("kind IN ('read', 'write', 'docs', 'tokens', 'usage') OR kind LIKE 'jeton:%'", min), q("kind IN ('creations', 'oauth')", hour)]);
}
