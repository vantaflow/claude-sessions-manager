// Bornes communes du Worker : adresse d'un visiteur, corps JSON lus avec une borne, compteurs à fenêtre fixe (csm_rate),
// noms venus des utilisateurs dans les alertes, place d'un espace et du serveur.
import { LIMITS, storeKind } from './store.js';
import { readBody } from './read-body.js';

const DAY = 864e5, MiB = 1048576;

// ---------------------------------------------------------------- adresse
// IPv6 développée puis comptée par /64 (un visiteur dispose en général de tout un /64)
function prefix64(ip) {
  const [head, tail] = ip.split('%')[0].toLowerCase().split('::');
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...new Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '') || '0').join(':') + '::/64';
}
export const ipOf = req => {
  const ip = (req.headers.get('cf-connecting-ip') || '').trim(), v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return v4 ? v4[1] : ip.includes(':') ? prefix64(ip) : ip;
};

// ---------------------------------------------------------------- corps
// corps JSON borné → { b } (undefined si illisible), ou { big: true } au-delà de max octets (rien n'est gardé)
export async function jsonBody(req, max = 16 * 1024) {
  const raw = await readBody(req, max);
  if (!raw) return { big: true };
  try { return { b: JSON.parse(new TextDecoder().decode(raw)) }; } catch { return { b: undefined }; }
}

// ---------------------------------------------------------------- débits
// compteur k augmenté dans une seule écriture (demandes en parallèle comptées une à une) → sa valeur dans la fenêtre
export async function count(env, k, windowMs) {
  const now = Date.now(), win = Math.floor(now / windowMs);
  const r = await env.DB.prepare(`INSERT INTO csm_rate (k, win, n, at) VALUES (?1, ?2, 1, ?3)
    ON CONFLICT(k) DO UPDATE SET n = CASE WHEN win = ?2 THEN n + 1 ELSE 1 END, win = ?2, at = ?3 RETURNING n`).bind(k, win, now).first();
  return r?.n || 1;
}

// ---------------------------------------------------------------- noms
// nom choisi par un utilisateur, dans une alerte (Discord, Slack) : ni mention, ni lien, ni mise en forme
export const plain = v => String(v ?? '').replace(/\p{C}+/gu, ' ').replace(/:\/\//g, ':/ /').replace(/[<>@&#*_~`|\\[\]()]/g, c => ({ '<': '‹', '>': '›', '@': '＠', '&': '＆', '#': '＃', '[': '(', ']': ')', '(': '(', ')': ')' })[c] ?? ' ').slice(0, 120);

// ---------------------------------------------------------------- place
// Comptés : morceaux (csm_usage), lignes de session, suppressions comprises (csm_usage_rows), fichiers en transit de ses
// salons. SPACE_MAX_MB et TOTAL_MAX_MB (serveur auto-hébergé) remplacent les bornes du stockage.
export const NEW_MS = 30 * DAY; // espace récent
// marque des espaces créés depuis la 3.128 (csm_spaces.ipHash : marque, puis empreinte de l'adresse, vide si elle est inconnue).
// Ceux d'avant sont tous « en place », même créés la veille de la mise à jour
export const NEW_IP = '2:';
const NEW_SHARE = 0.5;          // part du serveur ouverte aux espaces récents : le reste est réservé aux comptes en place
const mb = v => (Number(v) > 0 ? Number(v) * MiB : 0);
export const spaceMax = env => mb(env.SPACE_MAX_MB) || LIMITS[storeKind(env)].space;
export const totalMax = env => mb(env.TOTAL_MAX_MB) || LIMITS[storeKind(env)].total;
// place propre à un espace (réglée dans le backoffice), sinon celle du stockage
export const spaceLimit = async (env, space) => (await env.DB.prepare('SELECT bytes FROM csm_quota WHERE space = ?').bind(space).first())?.bytes || spaceMax(env);
const FILES = 'COALESCE((SELECT SUM(f.size) FROM csm_salon_files f JOIN csm_salons c ON c.id = f.id WHERE c.space = ?1), 0)';
export const FILES_SHARE = 1 / 3; // fichiers de salons en transit : part de la place de l'espace, au plus
export const filesOf = async (env, space) => (await env.DB.prepare(`SELECT ${FILES} AS n`).bind(space).first()).n;
export const EXTRA = `(COALESCE((SELECT bytes FROM csm_usage_rows WHERE space = ?1), 0) + ${FILES})`; // hors morceaux
export const TOTAL = '((SELECT COALESCE(SUM(bytes), 0) FROM csm_usage) + (SELECT COALESCE(SUM(bytes), 0) FROM csm_usage_rows) + (SELECT COALESCE(SUM(size), 0) FROM csm_salon_files))';

// place pour delta octets de plus ? '' (oui), 'space' (espace plein), 'server' (serveur plein), 'new' (part des espaces
// récents prise, en tout ou par ceux créés depuis la même adresse). Un espace dont l'administrateur a réglé la place n'est
// jamais « récent »
export async function room(env, space, delta) {
  if (delta <= 0) return '';
  const now = Date.now();
  const r = await env.DB.prepare(`SELECT COALESCE((SELECT bytes FROM csm_usage WHERE space = ?1), 0) + ${EXTRA} AS used, ${TOTAL} AS total,
    (SELECT bytes FROM csm_quota WHERE space = ?1) AS quota, (SELECT createdAt FROM csm_spaces WHERE space = ?1) AS created, (SELECT ipHash FROM csm_spaces WHERE space = ?1) AS ip`).bind(space).first();
  const max = r.quota || spaceMax(env), all = totalMax(env);
  if (r.used + delta > max) return 'space';
  if (r.total + delta > all) return 'server';
  if (r.quota || !r.created || r.created < now - NEW_MS || !String(r.ip).startsWith(NEW_IP)) return '';
  const n = await env.DB.prepare(`SELECT COALESCE(SUM(b), 0) AS total, COALESCE(SUM(CASE WHEN ipHash = ?2 THEN b ELSE 0 END), 0) AS mine,
    COALESCE(SUM(CASE WHEN space = ?3 THEN b ELSE 0 END), 0) AS own FROM (SELECT s.space, s.ipHash, COALESCE((SELECT bytes FROM csm_usage u WHERE u.space = s.space), 0) + COALESCE((SELECT bytes FROM csm_usage_rows w WHERE w.space = s.space), 0) AS b
    FROM csm_spaces s WHERE s.createdAt >= ?1 AND s.ipHash LIKE '${NEW_IP}%' AND NOT EXISTS (SELECT 1 FROM csm_quota q WHERE q.space = s.space))`).bind(now - NEW_MS, r.ip || '', space).first();
  if (n.own + delta > max) return 'space'; // rempli entre-temps par un envoi parallèle
  return n.total + delta > all * NEW_SHARE || (r.ip !== NEW_IP && n.mine + delta > max) ? 'new' : '';
}
export const NO_ROOM = {
  space: ['space full', 413], server: ['server full', 507],
  new: ['serveur presque plein : place réservée aux comptes en place, demande à son administrateur', 507],
};

// place des lignes d'un espace : données et environ 200 octets de colonnes et d'index par ligne
export const ROW_COST = 200;
export const rowsStmt = (env, space) => env.DB.prepare(`INSERT INTO csm_usage_rows (space, bytes) SELECT ?1, COALESCE(SUM(LENGTH(data) + ${ROW_COST}), 0) FROM csm_sessions WHERE space = ?1
  ON CONFLICT(space) DO UPDATE SET bytes = excluded.bytes`).bind(space);
