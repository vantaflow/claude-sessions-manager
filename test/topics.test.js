'use strict';
// « Où en est-on » (lib/topics.js) : vrai dépôt git, faux GitHub.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { execFileSync } = require('node:child_process');

test('un sujet par proposition ou branche, à la bonne étape ; jamais celles d’un autre compte', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-sujets-'));
  const env = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig') };
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, ''); // un vrai fichier : git sous Windows refuse le périphérique nul
  const g = (...a) => execFileSync('git', a, { cwd: root, env, encoding: 'utf8' }).trim();
  const commit = m => { g('commit', '-q', '--allow-empty', '-m', m); return g('rev-parse', 'HEAD'); };
  g('init', '-q', '-b', 'main'); const live = commit('en ligne'), merged = commit('fusionné'); g('update-ref', 'refs/remotes/origin/main', merged);
  const branch = (name, sent) => { g('switch', '-q', '-c', name, 'main'); const sha = commit('Sujet ' + name); if (sent) g('update-ref', 'refs/remotes/origin/' + name, sha); return sha; };
  const red = branch('vps/rouge', true), wait = branch('vps/attente', true), ready = branch('vps/pret', true); branch('vps/ici', false); g('branch', 'vps/vide', 'main');
  const now = new Date().toISOString(), pr = (number, ref, sha, more) => ({ number, title: 'P' + number, html_url: 'https://github.com/o/r/pull/' + number, state: 'open', updated_at: now, head: { ref, sha, repo: { full_name: 'o/r' } }, ...more });
  const checks = { [red]: 'failure', [ready]: 'success' }, seen = [];
  const srv = http.createServer((q, r) => {
    seen.push(q.url); r.setHeader('content-type', 'application/json');
    const send = v => r.end(JSON.stringify(v)), sha = /commits\/([0-9a-f]{40})/.exec(q.url)?.[1];
    if (q.url === '/repos/o/r') return send({ html_url: 'https://github.com/o/r', default_branch: 'main' });
    if (q.url.startsWith('/repos/o/r/pulls?')) return send([pr(4, 'vps/pret', ready), pr(5, 'main', 'c'.repeat(40), { head: { ref: 'main', sha: 'c'.repeat(40), repo: { full_name: 'autre/r' } } }),
      pr(2, 'vps/a', 'a'.repeat(40), { state: 'closed', merged_at: now, merge_commit_sha: merged }), pr(1, 'vps/b', 'b'.repeat(40), { state: 'closed', merged_at: now, merge_commit_sha: live }), pr(3, 'vps/c', 'd'.repeat(40), { state: 'closed', merged_at: null })]);
    if (q.url.includes('/annotations')) return send([{ annotation_level: 'failure', title: 'téléphone', message: 'sleep is not defined' }]);
    return send({ check_runs: [checks[sha] ? { id: 9, name: 'tests', status: 'completed', conclusion: checks[sha] } : { id: 8, name: 'tests', status: 'in_progress' }] });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { CSM_GITHUB_API: `http://127.0.0.1:${srv.address().port}`, CSM_NO_GH_TOKEN: '1' });
  try {
    const { topicsOf, installedOf } = require('../lib/topics'), git = (cwd, a) => { try { return { code: 0, out: execFileSync('git', a, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) }; } catch (e) { return { code: e.status || 1, out: '' }; } };
    const r = await topicsOf({ git: async (...a) => git(...a), root, remote: { owner: 'o', repo: 'r' }, installed: live.slice(0, 12) });
    assert.equal(r.here, true);
    assert.deepEqual(r.topics.map(x => [x.state, x.n, x.branch]), [['fix', 0, 'vps/rouge'], ['approve', 4, 'vps/pret'], ['testing', 0, 'vps/attente'], ['work', 0, 'vps/ici'], ['merged', 2, 'vps/a'], ['live', 1, 'vps/b']]);
    assert.deepEqual(r.topics[0].reasons, [{ title: 'téléphone', text: 'sleep is not defined' }]); assert.equal(r.topics[0].title, 'Sujet vps/rouge');
    assert.ok(!seen.some(u => u.includes('c'.repeat(40))), 'rien lu d’un autre compte'); assert.ok(seen.length <= 7, 'peu de lectures : ' + seen.length); assert.ok(wait);
    assert.equal(installedOf('/opt/kalyxo/versions/main-0123456789ab/lib'), '0123456789ab'); assert.equal(installedOf('/home/x/kalyxo/lib'), '');
  } finally { srv.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
