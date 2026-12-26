// « À approuver » (page Mon compte) : propositions préparées par les sessions du serveur (session-server/brouillons.js), mises en ligne
// par le propriétaire. Une application GitHub à part fusionne ; sa clé reste ici. Réglages : APPROVE_REPO, APPROVE_APP_ID, APPROVE_KEY
// (PKCS8 DER en base64). Navigateur confirmé exigé (src/owner-entry.js). Tout est revérifié au moment de fusionner : branche « vps/… » du
// même dépôt, vers main, commit exactement affiché, tests verts.
// → list(env) : { pulls: [{ n, title, sha, at, done, warn, files, state }], drafts: [{ name, state }] } ; merge(env, n, sha) : { ok } ou { error }
const API = 'https://api.github.com', BRANCH = /^vps\/[a-z0-9][a-z0-9-]{0,48}$/, SHA = /^[0-9a-f]{40}$/, MAX = 10;
export const approveReady = env => /^[\w.-]+\/[\w.-]+$/.test(env.APPROVE_REPO || '') && /^\d+$/.test(env.APPROVE_APP_ID || '') && !!env.APPROVE_KEY;
const b64u = b => btoa(String.fromCodePoint(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

async function gh(token, method, path, body) {
  const r = await fetch(API + path, { method, redirect: 'manual', signal: AbortSignal.timeout(12000), body: body && JSON.stringify(body),
    headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'user-agent': 'kalyxo-serveur', ...(body ? { 'content-type': 'application/json' } : {}) } });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status}`), { status: r.status });
  return j;
}
let kept = { id: '', token: '', until: 0 }; // accès d'une heure, limité à ce dépôt ; en mémoire seulement
async function access(env) {
  if (kept.id === env.APPROVE_APP_ID && kept.until > Date.now()) return kept.token;
  const enc = new TextEncoder(), now = Math.floor(Date.now() / 1000), part = o => b64u(enc.encode(JSON.stringify(o)));
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(env.APPROVE_KEY), c => c.codePointAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const text = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: now - 60, exp: now + 540, iss: env.APPROVE_APP_ID })}`;
  const jwt = `${text}.${b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(text)))}`;
  const { id } = await gh(jwt, 'GET', `/repos/${env.APPROVE_REPO}/installation`);
  const t = await gh(jwt, 'POST', `/app/installations/${id}/access_tokens`, { repositories: [env.APPROVE_REPO.split('/')[1]], permissions: { contents: 'write', pull_requests: 'write', checks: 'read' } });
  kept = { id: env.APPROVE_APP_ID, token: t.token, until: Date.now() + 50 * 60e3 };
  return t.token;
}
// tests d'un commit, d'après GitHub Actions seul : verts quand la proposition a été faite (elle attend tous les autres). Une branche ne
// peut pas changer ces contrôles : .github est refusé au serveur
async function tests(token, repo, sha) {
  const runs = ((await gh(token, 'GET', `/repos/${repo}/commits/${sha}/check-runs?per_page=100`)).check_runs || []).filter(r => r.app?.slug === 'github-actions');
  if (runs.some(r => ['failure', 'timed_out'].includes(r.conclusion))) return 'rouge';
  return runs.some(r => r.name === 'proposition' && r.conclusion === 'success') ? 'vert' : 'en cours';
}
const mine = (p, repo) => p?.state === 'open' && !p.draft && p.base?.ref === 'main' && p.head?.repo?.full_name === repo && p.base?.repo?.full_name === repo && BRANCH.test(p.head?.ref || '') && SHA.test(p.head?.sha || '');
// résumé écrit par .github/workflows/brouillon.yml à partir du code
function summary(body) {
  const text = String(body || ''), part = (text.split('### Ce qui a été fait')[1] || '').split('\n### ')[0];
  return { done: part.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2, 202)).slice(0, 12), warn: text.split('\n').filter(l => l.startsWith('⚠️')).map(l => l.replace(/[*\u26A0]/g, '').replaceAll('\uFE0F', '').trim().slice(0, 200)).slice(0, 5) };
}
export async function list(env) {
  const repo = env.APPROVE_REPO, token = await access(env);
  const [all, refs] = await Promise.all([gh(token, 'GET', `/repos/${repo}/pulls?state=open&base=main&per_page=50`), gh(token, 'GET', `/repos/${repo}/git/matching-refs/heads/vps/`)]);
  const open = all.filter(p => mine(p, repo)).slice(0, MAX), has = new Set(open.map(p => p.head.ref));
  const pulls = await Promise.all(open.map(async p => ({ n: p.number, title: String(p.title || '').slice(0, 160), sha: p.head.sha, at: Date.parse(p.created_at) || 0, ...summary(p.body), state: await tests(token, repo, p.head.sha) })));
  const drafts = await Promise.all(refs.map(r => ({ name: r.ref.slice('refs/heads/'.length), sha: r.object?.sha })).filter(r => BRANCH.test(r.name) && !has.has(r.name)).slice(0, MAX).map(async r => ({ name: r.name.slice(4), state: await tests(token, repo, r.sha) })));
  return { pulls, drafts };
}
export async function merge(env, n, sha) {
  if (!Number.isInteger(n) || n < 1 || !SHA.test(sha || '')) return { status: 400, error: 'proposition inconnue' };
  const repo = env.APPROVE_REPO, token = await access(env), p = await gh(token, 'GET', `/repos/${repo}/pulls/${n}`);
  if (!mine(p, repo)) return { status: 409, error: 'cette proposition n’est plus ouverte' };
  if (p.head.sha !== sha) return { status: 409, error: 'elle a changé depuis l’affichage : relis-la' };
  if (await tests(token, repo, sha) !== 'vert') return { status: 409, error: 'ses tests ne sont pas verts' };
  try { await gh(token, 'PUT', `/repos/${repo}/pulls/${n}/merge`, { sha, merge_method: 'merge' }); } catch (e) {
    return { status: 502, error: e.status === 405 || e.status === 409 ? 'GitHub refuse la fusion : conflit avec le code officiel, ou droit manquant' : 'GitHub ne répond pas : réessaie dans un instant' };
  }
  return { ok: true, title: String(p.title || '').slice(0, 160) };
}
