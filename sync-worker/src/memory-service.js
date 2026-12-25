// Appels du Worker au service mémoire local (memory-server/) : fonction configurée, signature, requête. Utilisé par les
// routes (memory-routes.js) et par les effacements (memory-purge.js).
//
// Chaque appel est une requête neuve signée (HMAC-SHA256 de MEMORY_SECRET, chaîne ci-dessous, identique à
// memory-server/lib/sign.js) ; l'espace vient toujours de l'authentification du Worker (jamais d'un en-tête ni d'un
// paramètre du client) ; l'Authorization du client n'est jamais transmise.
//   csm-mem-v1\n<MÉTHODE>\n<chemin+requête>\n<espace>\n<horodatage ms>\n<sha256 hex du corps>
const VERSION = 'csm-mem-v1';
export const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]']);
const TIMEOUT_MS = 30e3; // premier chargement d'un compte au quota : 7 à 14 s mesurées, davantage sur un petit serveur
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const bytes = body => (body == null ? new Uint8Array(0) : typeof body === 'string' ? enc.encode(body) : body instanceof Uint8Array ? body : new Uint8Array(body));

// fonction configurée : URL http(s) vers un hôte local, secret de 32 caractères au moins
export function memoryEnabled(env) {
  if (String(env?.MEMORY_SECRET || '').length < 32) return false;
  let u;
  try { u = new URL(String(env?.MEMORY_URL || '')); } catch { return false; }
  return (u.protocol === 'http:' || u.protocol === 'https:') && LOCAL.has(u.hostname) && !u.username && !u.password;
}

// Hub de savoir en ligne (documents choisis par le titulaire) : espace à part du même service, dérivé de celui du compte, donc
// jamais mêlé à sa mémoire ni à un autre compte. HUB_SPACES : comptes qui y ont droit (empreintes séparées par des virgules, ou
// « * ») ; absente, la fonction n'existe pas
export const hubSpace = async space => hex(await crypto.subtle.digest('SHA-256', enc.encode('kalyxo-savoir\n' + space)));
export function hubAllowed(env, space) {
  const list = String(env?.HUB_SPACES || '').split(',').map(x => x.trim()).filter(Boolean);
  return memoryEnabled(env) && (list.includes('*') || list.includes(space));
}

export const canonical = ({ method, path, space, ts, bodyHash }) => [VERSION, method, path, space, ts, bodyHash].join('\n');

export async function signMemory(secret, { method, path, space, ts, body }) {
  const bodyHash = hex(await crypto.subtle.digest('SHA-256', bytes(body)));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(canonical({ method, path, space, ts, bodyHash }))));
}

// preuve signée d'un effacement (x-memory-confirm, memory-server/lib/sign.js) : seul le service qui connaît le secret la donne,
// pour ce compte et cette demande (comparaison à temps constant)
export async function confirmed(secret, { space, ts }, proof) {
  if (!/^[0-9a-f]{64}$/.test(proof || '')) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(proof.match(/../g), x => Number.parseInt(x, 16)), enc.encode(['csm-mem-v1-efface', space, ts].join('\n')));
}

// requête neuve vers le service : seulement le type du corps et les en-têtes signés (jamais l'Authorization ni un
// autre en-tête du client) ; l'espace est celui de l'authentification du Worker ; ts : instant signé
// 503 avec retry-after (trop d'envois en même temps) : rendu tel quel, l'app attend
// null : service injoignable, en panne, signature refusée ou redirection (jamais suivie : elle mènerait l'appel signé
// ailleurs)
export async function serviceCall(env, space, method, path, body, { timeout = TIMEOUT_MS, ts = Date.now() } = {}) {
  const sig = await signMemory(env.MEMORY_SECRET, { method, path, space, ts, body });
  const headers = { 'x-memory-space': space, 'x-memory-ts': String(ts), 'x-memory-sig': sig };
  if (body != null) headers['content-type'] = 'application/json';
  try {
    const r = await fetch(String(env.MEMORY_URL).replace(/\/+$/, '') + path, { method, headers, body: body ?? undefined, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    if (r.status === 503 && /^\d{1,4}$/.test(r.headers.get('retry-after') || '')) return r;
    if (r.status === 401 || (r.status >= 300 && r.status < 400) || r.status >= 500) { await r.body?.cancel(); return null; }
    return r;
  } catch { return null; }
}
