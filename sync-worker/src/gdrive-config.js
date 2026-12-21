// Adresses Google (OAuth et API Drive) et garde-fou des adresses de test.
// GDRIVE_TEST et GDRIVE_TEST_BASE sont réservés aux tests (faux Google, test/google-mock.mjs) : jamais dans
// wrangler.toml. L'adresse de test n'est prise qu'avec GDRIVE_TEST === '1' et un hôte exactement 127.0.0.1 ou
// localhost (http/https, sans identifiants), et seulement si l'hôte servi (url, sinon env._url posé par le Worker pour
// chaque requête) est lui-même local (SEC-4 de S-04) ; sinon, les adresses Google réelles, sans exception. Sans hôte
// servi (copie hors requête, tâche nocturne) : adresses Google réelles, jamais l'adresse de test (SEC-3).

export const GOOGLE = Object.freeze({
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  api: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
  batch: 'https://www.googleapis.com/batch/drive/v3',
});

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
// hôte local exact (adresses de test, avertissement GDRIVE_TEST hors local)
export const isLocalHost = h => LOCAL_HOSTS.has(h);

function testBase(env) {
  if (!env || env.GDRIVE_TEST !== '1' || typeof env.GDRIVE_TEST_BASE !== 'string') return null;
  let u;
  try { u = new URL(env.GDRIVE_TEST_BASE); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!LOCAL_HOSTS.has(u.hostname) || u.username || u.password || u.search || u.hash) return null;
  return u.origin + u.pathname.replace(/\/+$/, '');
}

// adresses de test : mêmes chemins que les adresses Google, sur l'adresse de test
export function googleUrls(env, url = env?._url) {
  const base = testBase(env);
  if (!base || !url || !LOCAL_HOSTS.has(url.hostname)) return GOOGLE;
  return Object.fromEntries(Object.entries(GOOGLE).map(([k, v]) => [k, base + new URL(v).pathname]));
}

const filled = v => typeof v === 'string' && v.length > 0;
// GDRIVE_KEY d'au moins 32 octets : en base64 (standard ou url), 32 octets une fois décodée ; sinon 43 caractères au moins.
// À générer avec `openssl rand -base64 32`.
const B64_RE = /^[A-Za-z0-9+/_-]+={0,2}$/;
export function keyOk(v) {
  if (typeof v !== 'string' || !v) return false;
  if (B64_RE.test(v)) return Math.floor(v.replace(/=+$/, '').length * 3 / 4) >= 32;
  return v.length >= 43;
}
// la fonction Drive n'existe que si l'application Google (identifiant, secret) et une clé de chiffrement des jetons assez
// longue sont posées
export const gdriveEnabled = env => !!env && filled(env.GDRIVE_CLIENT_ID) && filled(env.GDRIVE_CLIENT_SECRET) && keyOk(env.GDRIVE_KEY);
