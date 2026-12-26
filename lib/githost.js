'use strict';
// Hébergeur du dépôt d'une session (panneau Modifications, 3.106) : GitHub ou Azure DevOps, reconnu à l'adresse du
// remote « origin ». Page du dépôt, pull requests de la branche actuelle, état de la CI (GitHub Actions / checks,
// pipelines Azure) du dernier commit poussé, création d'une pull request (titre et description proposés par Haiku).
//
// Identifiants : GitHub, jeton GH_TOKEN / GITHUB_TOKEN ou celui de la CLI gh (gh auth token) ; sans jeton, lecture
// des dépôts publics seulement. Azure DevOps : le PAT du coffre donné à la session (lib/vault, selon l'organisation).
// Jamais pour une session partagée avec un contact.
const { execFile } = require('child_process');
const azure = require('./vault/azure');

const GH_API = () => (process.env.CSM_GITHUB_API || 'https://api.github.com').replace(/\/$/, '');
const AZ_BASE = () => (process.env.CSM_AZDO_BASE || 'https://dev.azure.com').replace(/\/$/, '');
const dec = s => { try { return decodeURIComponent(s); } catch { return s; } };

// { kind: 'github', owner, repo } | { kind: 'azure', org, project, repo } | null
function parseRemote(url) {
  const u = String(url || '').trim();
  let m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(u);
  if (m) return { kind: 'github', owner: m[1], repo: m[2] };
  m = /ssh\.dev\.azure\.com:v3\/([^/]+)\/([^/]+)\/([^/\s]+?)\/?$/i.exec(u);
  if (m) return { kind: 'azure', org: dec(m[1]), project: dec(m[2]), repo: dec(m[3]) };
  m = /dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/\s?#]+)/i.exec(u);
  if (m) return { kind: 'azure', org: dec(m[1]), project: dec(m[2]), repo: dec(m[3]) };
  m = /([A-Za-z0-9-]{1,100})\.visualstudio\.com\/(?:DefaultCollection\/)?([^/]+)\/_git\/([^/\s?#]+)/i.exec(u);
  if (m) return { kind: 'azure', org: m[1], project: dec(m[2]), repo: dec(m[3]) };
  m = /vs-ssh\.visualstudio\.com:v3\/([^/]+)\/([^/]+)\/([^/\s]+?)\/?$/i.exec(u);
  if (m) return { kind: 'azure', org: dec(m[1]), project: dec(m[2]), repo: dec(m[3]) };
  return null;
}

let ghToken; // undefined = pas encore demandé ; '' = aucun
function githubToken() {
  if (process.env.CSM_NO_GH_TOKEN) return Promise.resolve(process.env.CSM_TEST_GH_TOKEN || '');
  const env = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (env) return Promise.resolve(env);
  if (ghToken !== undefined) return Promise.resolve(ghToken);
  return new Promise(r => execFile('gh', ['auth', 'token'], { timeout: 8000, windowsHide: true, encoding: 'utf8' }, // NOSONAR CLI gh de l'utilisateur (son PATH)
    (e, out) => r(ghToken = e ? '' : String(out || '').trim())));
}

async function call(url, { method = 'GET', auth, body, timeout = 12000 } = {}) {
  const r = await fetch(url, { method, headers: { Accept: 'application/json', 'User-Agent': 'claude-sessions-manager', ...(auth ? { Authorization: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  if ([403, 429].includes(r.status) && r.headers.get('x-ratelimit-remaining') === '0') throw Object.assign(new Error('GitHub limite les lectures sans jeton (60 par heure) : réessaie plus tard'), { code: 403 });
  if ([203, 302, 401, 403].includes(r.status)) throw Object.assign(new Error('accès refusé par l’hébergeur (jeton ou PAT manquant, expiré ou sans ce droit)'), { code: 403 });
  let d = null; try { d = await r.json(); } catch { }
  if (!r.ok) throw Object.assign(new Error(d?.message || d?.errors?.[0]?.message || `HTTP ${r.status}`), { code: r.status });
  return d;
}

// ---------------------------------------------------------------- GitHub
// Sans jeton, GitHub n'accorde que 60 lectures par heure : ce qui ne bouge plus (dépôt, série finie, raisons) est gardé
const kept = new Map(); // adresse → { until, data }
async function keep(url, auth, msOf) {
  const k = kept.get(url); if (k && k.until > Date.now()) return k.data;
  const data = await call(url, { auth });
  if (kept.size > 200) kept.delete(kept.keys().next().value);
  kept.set(url, { until: Date.now() + msOf(data), data });
  return data;
}
const FAILED = new Set(['failure', 'timed_out', 'startup_failure', 'action_required']);
// vérifications d'un commit : { state, list, bad, pick } ; une série annulée (remplacée par un envoi plus récent) n'est pas un échec
async function checksOf(base, sha, auth) {
  const runs = await keep(`${base}/commits/${sha}/check-runs?per_page=50`, auth, d => ((d?.check_runs || []).length && d.check_runs.every(c => c.status === 'completed') ? 120e3 : 25e3)).catch(() => null);
  const list = runs?.check_runs || []; if (!list.length) return null;
  const bad = list.filter(c => FAILED.has(c.conclusion)), running = list.find(c => c.status !== 'completed'), stopped = list.find(c => c.conclusion === 'cancelled');
  let state = 'success';
  if (bad.length) state = 'failure'; else if (running) state = 'pending'; else if (stopped) state = 'cancelled';
  return { list, bad, pick: bad[0] || running || stopped || list[0], state };
}
// raisons des échecs : annotations laissées par les tests, sans la ligne « exit code » que GitHub ajoute toujours
async function reasonsOf(base, bad, auth) {
  const out = new Map();
  const checks = bad.filter(x => x.id).slice(0, 3);
  const notes = await Promise.all(checks.map(c => keep(`${base}/check-runs/${Number(c.id)}/annotations?per_page=30`, auth, () => 3600e3).catch(() => [])));
  for (const [i, c] of checks.entries()) {
    for (const a of Array.isArray(notes[i]) ? notes[i] : []) {
      const text = String(a.message || '').split('\n')[0].slice(0, 300), title = String(a.title || c.name).slice(0, 160);
      if (a.annotation_level === 'failure' && !text.startsWith('Process completed with exit code')) out.set(title + '|' + text, { title, text });
    }
  }
  return [...out.values()].slice(0, 8);
}
async function github(h, branch, sha) {
  const tok = await githubToken(), auth = tok ? 'Bearer ' + tok : '';
  const base = `${GH_API()}/repos/${encodeURIComponent(h.owner)}/${encodeURIComponent(h.repo)}`;
  const repo = await keep(base, auth, () => 600e3);
  const pulls = await call(`${base}/pulls?state=all&per_page=5&head=${encodeURIComponent(h.owner + ':' + branch)}`, { auth }).catch(() => []);
  let ci = null;
  const c = sha ? await checksOf(base, sha, auth) : null;
  if (c) ci = { state: c.state, name: `${c.list.length} ${c.list.length > 1 ? 'vérifications' : 'vérification'}`, detail: c.pick.name, url: c.pick.html_url || `${repo.html_url}/commit/${sha}`, reasons: await reasonsOf(base, c.bad, auth) };
  // propositions en attente, nées dans ce dépôt (jamais celles d'un autre compte)
  const waiting = await call(`${base}/pulls?state=open&per_page=20`, { auth }).catch(() => []), mine = `${h.owner}/${h.repo}`.toLowerCase();
  const open = await Promise.all((Array.isArray(waiting) ? waiting : []).filter(p => String(p.head?.repo?.full_name).toLowerCase() === mine).slice(0, 5)
    .map(async p => ({ id: p.number, title: p.title, url: p.html_url, draft: !!p.draft, branch: p.head.ref, ci: (await checksOf(base, p.head.sha, auth))?.state || '' })));
  return {
    kind: 'github', name: `${h.owner}/${h.repo}`, web: repo.html_url, defaultBranch: repo.default_branch, canWrite: !!tok,
    branchUrl: `${repo.html_url}/tree/${encodeURIComponent(branch)}`,
    prs: (pulls || []).map(p => ({ id: p.number, title: p.title, url: p.html_url, state: p.merged_at ? 'merged' : p.state, draft: !!p.draft, author: p.user?.login || '', target: p.base?.ref || '' })),
    ci, open, newPrUrl: `${repo.html_url}/compare/${encodeURIComponent(repo.default_branch)}...${encodeURIComponent(branch)}?expand=1`,
  };
}
async function githubCreate(h, o) {
  const tok = await githubToken();
  if (!tok) throw Object.assign(new Error('aucun jeton GitHub : connecte la CLI (gh auth login) ou range GH_TOKEN dans le Coffre'), { code: 403 });
  const p = await call(`${GH_API()}/repos/${encodeURIComponent(h.owner)}/${encodeURIComponent(h.repo)}/pulls`, { method: 'POST', auth: 'Bearer ' + tok, body: { title: o.title, body: o.body, head: o.branch, base: o.target, draft: !!o.draft } });
  return { id: p.number, url: p.html_url };
}

// ---------------------------------------------------------------- Azure DevOps
async function azureInfo(h, branch, sha, pat) {
  if (!pat) throw Object.assign(new Error(`aucun PAT Azure DevOps pour l’organisation ${h.org} (Coffre)`), { code: 403 });
  const auth = 'Basic ' + Buffer.from(':' + pat).toString('base64');
  const base = `${AZ_BASE()}/${encodeURIComponent(h.org)}/${encodeURIComponent(h.project)}`;
  const repo = await call(`${base}/_apis/git/repositories/${encodeURIComponent(h.repo)}?api-version=7.1`, { auth });
  const ref = 'refs/heads/' + branch, def = String(repo.defaultBranch || '').replace(/^refs\/heads\//, '');
  const prs = await call(`${base}/_apis/git/repositories/${repo.id}/pullrequests?searchCriteria.sourceRefName=${encodeURIComponent(ref)}&searchCriteria.status=all&$top=5&api-version=7.1`, { auth }).catch(() => null);
  const builds = await call(`${base}/_apis/build/builds?repositoryId=${repo.id}&repositoryType=TfsGit&branchName=${encodeURIComponent(ref)}&$top=3&queryOrder=queueTimeDescending&api-version=7.1`, { auth }).catch(() => null);
  const b = (builds?.value || []).find(x => !sha || x.sourceVersion === sha) || builds?.value?.[0];
  const ci = b ? {
    state: b.status !== 'completed' ? 'pending' : b.result === 'succeeded' ? 'success' : b.result === 'partiallySucceeded' ? 'warning' : 'failure',
    name: b.definition?.name || 'pipeline', detail: `#${b.buildNumber || b.id}${sha && b.sourceVersion !== sha ? ' (commit précédent)' : ''}`, url: b._links?.web?.href || '',
  } : null;
  // work items (lecture seule, 3.114) : ceux de la pull request de la branche, et celui dont le numéro est dans le nom
  // de branche (« feature/12345-… ») ; détails lus en un appel
  const openPr = (prs?.value || []).find(p => p.status === 'active') || (prs?.value || [])[0];
  const ids = new Set(branchWorkItems(branch));
  if (openPr) {
    const wi = await call(`${base}/_apis/git/repositories/${repo.id}/pullRequests/${openPr.pullRequestId}/workitems?api-version=7.1`, { auth }).catch(() => null);
    for (const w of wi?.value || []) if (Number(w.id) > 0) ids.add(Number(w.id));
  }
  const workItems = await workItemsOf(h, [...ids].slice(0, 20), auth);
  return {
    workItems,
    kind: 'azure', name: `${h.org}/${h.project}/${repo.name}`, web: repo.webUrl, defaultBranch: def, canWrite: true,
    branchUrl: `${repo.webUrl}?version=GB${encodeURIComponent(branch)}`,
    prs: (prs?.value || []).map(p => ({ id: p.pullRequestId, title: p.title, url: `${repo.webUrl}/pullrequest/${p.pullRequestId}`, state: p.status === 'active' ? 'open' : p.status === 'completed' ? 'merged' : 'closed', draft: !!p.isDraft, author: p.createdBy?.displayName || '', target: String(p.targetRefName || '').replace(/^refs\/heads\//, '') })),
    ci, newPrUrl: `${repo.webUrl}/pullrequestcreate?sourceRef=${encodeURIComponent(branch)}&targetRef=${encodeURIComponent(def)}`, repoId: repo.id,
  };
}
// numéros de work item dans un nom de branche : « feature/12345-titre », « bug/12345 », « 12345-x », « user/x/AB12345 »
function branchWorkItems(branch) {
  const out = [];
  for (const part of String(branch || '').split(/[/_-]/)) {
    const n = /^(?:ab#?)?(\d{3,7})$/i.exec(part);
    if (n) out.push(Number(n[1]));
  }
  return [...new Set(out)];
}
// détails des work items (titre, type, état, assigné), lecture seule ; inconnus ou sans droit : ignorés
async function workItemsOf(h, ids, auth) {
  if (!ids.length) return [];
  const fields = 'System.Title,System.WorkItemType,System.State,System.AssignedTo';
  const r = await call(`${AZ_BASE()}/${encodeURIComponent(h.org)}/_apis/wit/workitems?ids=${ids.join(',')}&fields=${fields}&errorPolicy=omit&api-version=7.1`, { auth }).catch(() => null);
  return (r?.value || []).filter(Boolean).map(w => ({
    id: w.id, title: String(w.fields?.['System.Title'] || ''), type: String(w.fields?.['System.WorkItemType'] || ''), state: String(w.fields?.['System.State'] || ''),
    assigned: String(w.fields?.['System.AssignedTo']?.displayName || ''), url: `https://dev.azure.com/${encodeURIComponent(h.org)}/${encodeURIComponent(h.project)}/_workitems/edit/${w.id}`,
  }));
}

async function azureCreate(h, o, pat) {
  if (!pat) throw Object.assign(new Error(`aucun PAT Azure DevOps pour l’organisation ${h.org} (Coffre)`), { code: 403 });
  const auth = 'Basic ' + Buffer.from(':' + pat).toString('base64');
  const base = `${AZ_BASE()}/${encodeURIComponent(h.org)}/${encodeURIComponent(h.project)}`;
  const repo = await call(`${base}/_apis/git/repositories/${encodeURIComponent(h.repo)}?api-version=7.1`, { auth });
  const p = await call(`${base}/_apis/git/repositories/${repo.id}/pullrequests?api-version=7.1`, { method: 'POST', auth,
    body: { sourceRefName: 'refs/heads/' + o.branch, targetRefName: 'refs/heads/' + o.target, title: o.title, description: o.body, isDraft: !!o.draft } });
  return { id: p.pullRequestId, url: `${repo.webUrl}/pullrequest/${p.pullRequestId}` };
}

module.exports = function (ctx) {
  const { route, json, readBody, sessions } = ctx;
  const git = ctx.gitRun, repoInfo = ctx.gitRepoInfo;
  const cache = new Map(); // session → { at, key, data }
  async function hostOf(s) {
    if (ctx.salonsOf?.(s.id)?.length) throw Object.assign(new Error('indisponible dans une session partagée avec un contact'), { code: 403 });
    const info = await repoInfo(s.cwd);
    if (!info) throw Object.assign(new Error('pas un dépôt git'), { code: 400 });
    const h = parseRemote(azure.remoteUrl(info.root));
    return { info, h };
  }
  const patFor = s => ctx.vaultEnv?.(s)?.AZURE_DEVOPS_PAT || '';
  const fail = (res, e) => json(res, [400, 403, 404].includes(e.code) ? e.code : 502, { error: e.message });

  route('GET', /^\/api\/sessions\/(\w+)\/git\/host$/, async ({ res, m, url }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    try {
      const { info, h } = await hostOf(s);
      if (!h) return json(res, 200, { kind: null });
      const sha = (await git(info.root, ['rev-parse', '@{upstream}'], { allowFail: true })).out.trim() || '';
      const key = `${info.branch}|${sha}`, c = cache.get(s.id);
      if (c && c.key === key && Date.now() - c.at < 30e3 && url.searchParams.get('fresh') !== '1') return json(res, 200, c.data);
      const data = h.kind === 'github' ? await github(h, info.branch, sha) : await azureInfo(h, info.branch, sha, patFor(s));
      data.branch = info.branch; data.pushed = !!sha;
      cache.set(s.id, { at: Date.now(), key, data });
      json(res, 200, data);
    } catch (e) { fail(res, e); }
  });
  // titre et description d'une pull request écrits par Haiku d'après les commits de la branche
  route('POST', /^\/api\/sessions\/(\w+)\/git\/pr-text$/, async ({ req, res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    try {
      const { info } = await hostOf(s);
      const b = await readBody(req) || {};
      const target = String(b.target || '').replace(/[^\w./-]/g, '');
      if (!ctx.askHaiku) return json(res, 503, { error: 'Haiku indisponible' });
      const range = target ? [`origin/${target}..HEAD`] : ['-n20'];
      const log = (await git(info.root, ['log', '--format=- %s%n%b', ...range], { allowFail: true })).out.slice(0, 8000);
      const stat = (await git(info.root, ['diff', '--stat', ...(target ? [`origin/${target}...HEAD`] : ['HEAD~1'])], { allowFail: true })).out.slice(0, 4000);
      const lang = b.lang === 'en' ? 'en anglais' : 'en français';
      const out = await ctx.askHaiku(`Écris le titre (70 caractères au plus) et la description (Markdown : résumé, puis puces sur les changements, puis comment tester) d'une pull request ${lang} pour la branche « ${info.branch} »${target ? ` vers « ${target} »` : ''}. Pas de mention d'IA, pas de ligne d'attribution.\n\nCommits :\n${log}\n\nFichiers :\n${stat}`,
        { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] });
      json(res, 200, { title: String(out?.title || '').trim(), body: String(out?.body || '').trim() });
    } catch (e) { fail(res, e); }
  });
  route('POST', /^\/api\/sessions\/(\w+)\/git\/pr$/, async ({ req, res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    try {
      const { info, h } = await hostOf(s);
      if (!h) return json(res, 400, { error: 'hébergeur non reconnu (GitHub ou Azure DevOps)' });
      const b = await readBody(req) || {};
      const title = String(b.title || '').trim().slice(0, 250), target = String(b.target || '').trim();
      if (!title) return json(res, 400, { error: 'titre manquant' });
      if (!/^[\w./-]{1,200}$/.test(target) || target === info.branch) return json(res, 400, { error: 'branche cible invalide' });
      const o = { title, body: String(b.body || '').slice(0, 60000), branch: info.branch, target, draft: !!b.draft };
      const pr = h.kind === 'github' ? await githubCreate(h, o) : await azureCreate(h, o, patFor(s));
      cache.delete(s.id);
      json(res, 200, pr);
    } catch (e) { fail(res, e); }
  });
};
module.exports.parseRemote = parseRemote;
module.exports.branchWorkItems = branchWorkItems;
// lectures d'un dépôt GitHub pour lib/topics.js
module.exports.reader = async h => {
  const tok = await githubToken(), auth = tok ? 'Bearer ' + tok : '', base = `${GH_API()}/repos/${encodeURIComponent(h.owner)}/${encodeURIComponent(h.repo)}`;
  return { repo: () => keep(base, auth, () => 600e3), pulls: async () => { const l = await call(`${base}/pulls?state=all&sort=updated&direction=desc&per_page=30`, { auth }); return Array.isArray(l) ? l : []; },
    checks: sha => checksOf(base, sha, auth), reasons: bad => reasonsOf(base, bad, auth) };
};
