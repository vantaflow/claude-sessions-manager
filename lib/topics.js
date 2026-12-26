'use strict';
// « Où en est-on » (haut du tableau des sessions, public/board.js) : un sujet par branche ou proposition GitHub des dépôts où une
// session travaille. États : fix (tests en échec, avec la raison), approve (proposition prête), testing, work (pas encore envoyé),
// merged (fusionné), live (dans la version de Kalyxo qui tourne ici). Seulement les propositions nées dans le dépôt lui-même.
// Lecture seule. Sans jeton, GitHub accorde 60 lectures par heure : un dépôt est relu au plus toutes les 8 minutes, ou sur demande.
const path = require('node:path');
const host = require('./githost');
const azure = require('./vault/azure');

const KEEP_MS = 8 * 60e3, FRESH_MS = 60e3, WEEK = 7 * 86400e3, MAX = 6;
const ORDER = ['fix', 'approve', 'testing', 'work', 'merged', 'live'];
const FROM_CI = { failure: 'fix', pending: 'testing', success: 'approve' };
// installateur du serveur : /opt/kalyxo/versions/main-<commit> ; ailleurs : ''
const installedOf = dir => /[\\/]main-([0-9a-f]{12})(?:[\\/]|$)/.exec(dir)?.[1] || '';

// o : { git, root, remote, installed, now }
async function topicsOf(o) {
  const { git, root, remote } = o, now = o.now || Date.now(), gh = await host.reader(remote);
  const run = async (...a) => { const r = await git(root, a, { allowFail: true }); return { ok: !r.code, out: String(r.out || '').trim() }; };
  const [repo, all] = await Promise.all([gh.repo(), gh.pulls()]);
  const mine = all.filter(p => String(p.head?.repo?.full_name).toLowerCase() === `${remote.owner}/${remote.repo}`.toLowerCase());
  const checked = async (sha, none) => { const c = await gh.checks(sha); return { state: FROM_CI[c?.state] || none, reasons: c?.state === 'failure' ? await gh.reasons(c.bad) : [] }; };
  const open = mine.filter(p => p.state === 'open').slice(0, MAX), merged = mine.filter(p => p.merged_at && now - Date.parse(p.merged_at) < WEEK).slice(0, MAX);
  const here = !!o.installed && (await run('cat-file', '-e', o.installed + '^{commit}')).ok; // ce dépôt est celui de Kalyxo
  const base = p => ({ n: p.number, title: p.title, branch: p.head.ref, url: p.html_url });

  const waiting = open.map(async p => ({ ...base(p), at: Date.parse(p.updated_at) || 0, ...(p.draft ? { state: 'work', reasons: [] } : await checked(p.head.sha, 'testing')) }));
  const done = merged.map(async p => ({ ...base(p), at: Date.parse(p.merged_at), reasons: [], state: here && (await run('merge-base', '--is-ancestor', p.merge_commit_sha, o.installed)).ok ? 'live' : 'merged' }));
  // branches d'ici sans proposition : en avance sur la branche principale, de moins d'une semaine
  const refs = (await run('for-each-ref', '--sort=-committerdate', '--format=%(refname:short)%09%(objectname)%09%(committerdate:unix)%09%(contents:subject)', 'refs/heads')).out.split('\n').filter(Boolean).map(l => l.split('\t'));
  const known = new Set(open.map(p => p.head.ref)), shas = new Set(mine.map(p => p.head.sha)), main = repo.default_branch;
  const local = refs.filter(([name, sha, at]) => name !== main && !known.has(name) && !shas.has(sha) && now - at * 1000 < WEEK).slice(0, MAX).map(async ([name, sha, at, subject]) => {
    if (Number((await run('rev-list', '--count', `origin/${main}..${sha}`)).out) <= 0) return null;
    const sent = (await run('rev-parse', '--verify', '-q', `refs/remotes/origin/${name}`)).out === sha, c = sent ? await checked(sha, 'testing') : { state: 'work', reasons: [] };
    return { n: 0, title: subject || name, branch: name, url: sent ? `${repo.html_url}/tree/${encodeURIComponent(name)}` : '', at: at * 1000, ...c, state: c.state === 'approve' ? 'testing' : c.state }; // tests verts, proposition pas encore créée
  });
  const topics = (await Promise.all([...waiting, ...done, ...local])).filter(Boolean);
  topics.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.at - a.at);
  let live = 0; // déjà en ligne : les trois derniers suffisent
  return { repo: `${remote.owner}/${remote.repo}`, here, topics: topics.filter(x => x.state !== 'live' || ++live <= 3) };
}

module.exports = function topics(ctx) {
  const { route, json, sessions } = ctx, kept = new Map(), installed = installedOf(path.resolve(__dirname, '..')) || installedOf(require('node:fs').realpathSync(__dirname));
  async function read(root, remote, fresh) {
    const key = `${remote.owner}/${remote.repo}`.toLowerCase(), k = kept.get(key), age = k ? Date.now() - k.at : Infinity;
    if (k && age < (fresh ? FRESH_MS : KEEP_MS)) return k.data;
    const data = topicsOf({ git: ctx.gitRun, root, remote, installed }).then(d => ({ ...d, at: Date.now() }), e => ({ repo: `${remote.owner}/${remote.repo}`, here: false, topics: [], at: Date.now(), error: e.message }));
    kept.set(key, { at: Date.now(), data }); // la promesse : deux écrans ouverts ensemble, une seule lecture
    return data;
  }
  route('GET', /^\/api\/topics$/, async ({ res, url }) => {
    const repos = new Map();
    const free = [...sessions.values()].filter(s => !s.lock && !ctx.salonsOf?.(s.id)?.length); // ni verrouillée, ni partagée avec un contact
    for (const info of await Promise.all(free.map(s => ctx.gitRepoInfo(s.cwd).catch(() => null)))) {
      const h = info && host.parseRemote(azure.remoteUrl(info.root));
      if (h?.kind === 'github') repos.set(`${h.owner}/${h.repo}`.toLowerCase(), { root: info.root, h });
    }
    const fresh = url.searchParams.get('fresh') === '1', list = await Promise.all([...repos.values()].slice(0, 5).map(r => read(r.root, r.h, fresh)));
    json(res, 200, list.filter(r => r.topics.length || r.error));
  });
};
Object.assign(module.exports, { topicsOf, installedOf });
