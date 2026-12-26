// « À approuver » (src/approve.js) : ce qui se montre et ce qui se fusionne, avec un faux GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { list, merge, approveReady } from '../src/approve.js';
import { ACCOUNT_PAGE } from '../src/account-page.js';

const REPO = 'moi/depot', { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), hex = () => crypto.randomBytes(20).toString('hex');
const BODY = 'Tests verts.\n\n⚠️ **Publie la version 9.9.9 sur tes ordinateurs.**\n\n### Ce qui a été fait\n- Première chose\n- Seconde <b>chose</b>\n\n### Fichiers changés\n```\n- pas ça\n```\n';
let id = 0;
function github(t, { pulls = [], runs = {}, refs = [], refuse = 0 } = {}) {
  const env = { APPROVE_REPO: REPO, APPROVE_APP_ID: String(++id), APPROVE_KEY: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') }, merged = [], real = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    const p = new URL(u).pathname, ok = v => new Response(JSON.stringify(v)), auth = o.headers.authorization.slice(7);
    if (p.endsWith('/installation')) { const [h, b, s] = auth.split('.'); assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${b}`), publicKey, Buffer.from(s, 'base64url'))); return ok({ id: 7 }); }
    if (p.endsWith('/access_tokens')) { assert.deepEqual(JSON.parse(o.body).repositories, ['depot']); return ok({ token: 'jeton' }); }
    assert.equal(auth, 'jeton');
    if (p.endsWith('/merge')) { if (refuse) return new Response('{}', { status: refuse }); merged.push(JSON.parse(o.body)); return ok({ merged: true }); }
    if (/\/pulls\/\d+$/.test(p)) { const x = pulls.find(y => y.number === Number(p.split('/').pop())); return x ? ok(x) : new Response('{}', { status: 404 }); }
    if (p.endsWith('/pulls')) return ok(pulls);
    if (p.includes('/matching-refs/')) return ok(refs);
    return ok({ check_runs: runs[p.split('/').at(-2)] || [] });
  };
  t.after(() => { globalThis.fetch = real; }); return { env, merged };
}
const run = (name, conclusion, slug = 'github-actions') => ({ name, conclusion, app: { slug } }), GREEN = [run('tests', 'success'), run('proposition', 'success')];
const pull = (n, o = {}) => ({ number: n, state: 'open', title: 'Titre', body: BODY, created_at: '2026-12-26T10:00:00Z', base: { ref: 'main', repo: { full_name: REPO } }, head: { ref: 'vps/essai', sha: hex(), repo: { full_name: REPO } }, ...o });
const headed = (n, h) => pull(n, { head: { ref: 'vps/essai', sha: hex(), repo: { full_name: REPO }, ...h } });

test('montrées : branches du serveur seulement, résumé tiré du code, brouillons à part', async t => {
  const a = pull(1), fork = headed(2, { repo: { full_name: 'pirate/depot' } }), other = headed(3, { ref: 'autre' }), dev = pull(4, { base: { ref: 'autre', repo: { full_name: REPO } } }), d = hex();
  const g = github(t, { pulls: [a, fork, other, dev], runs: { [a.head.sha]: GREEN, [d]: [run('tests', 'failure')] }, refs: [{ ref: 'refs/heads/vps/essai', object: { sha: a.head.sha } }, { ref: 'refs/heads/vps/telephone', object: { sha: d } }] });
  const r = await list(g.env); assert.deepEqual(r.pulls.map(p => p.n), [1]); assert.deepEqual(r.pulls[0].done, ['Première chose', 'Seconde <b>chose</b>']); assert.deepEqual(r.pulls[0].warn, ['Publie la version 9.9.9 sur tes ordinateurs.']); assert.equal(r.pulls[0].state, 'vert');
  assert.deepEqual(r.drafts, [{ name: 'telephone', state: 'rouge' }]);
});
test('fusionnée : le commit affiché, tests verts ; tout le reste est refusé', async t => {
  const a = pull(1), wait = pull(2), red = pull(3), fake = pull(4), fork = headed(5, { repo: { full_name: 'pirate/depot' } }), shut = pull(6, { state: 'closed' });
  const g = github(t, { pulls: [a, wait, red, fake, fork, shut], runs: { [a.head.sha]: GREEN, [wait.head.sha]: [run('tests', null)], [red.head.sha]: [...GREEN, run('tests', 'failure')], [fake.head.sha]: [run('proposition', 'success', 'autre-application')], [fork.head.sha]: GREEN, [shut.head.sha]: GREEN } });
  for (const [n, s] of [[1, hex()], [2, wait.head.sha], [3, red.head.sha], [4, fake.head.sha], [5, fork.head.sha], [6, shut.head.sha], [0, a.head.sha], ['1', a.head.sha], [1, 'x']]) assert.ok((await merge(g.env, n, s)).error, String(n));
  assert.deepEqual(g.merged, []); assert.equal((await merge(g.env, 1, a.head.sha)).ok, true); assert.deepEqual(g.merged, [{ sha: a.head.sha, merge_method: 'merge' }]);
});
test('refus de GitHub dit clairement ; réglages absents : fonction éteinte', async t => {
  const a = pull(1), g = github(t, { pulls: [a], runs: { [a.head.sha]: GREEN }, refuse: 405 }); assert.match((await merge(g.env, 1, a.head.sha)).error, /GitHub refuse/);
  assert.equal(approveReady(g.env), true); for (const k of Object.keys(g.env)) assert.equal(approveReady({ ...g.env, [k]: '' }), false);
});
test('page : textes du dépôt échappés, bouton fermé tant que les tests ne sont pas verts', () => {
  const a = ACCOUNT_PAGE.indexOf('function pullsHtml('), b = ACCOUNT_PAGE.indexOf('function pullsDraw('), ctx = { esc: s => String(s).replace(/</g, '&lt;'), when: () => 'hier' }; vm.runInNewContext(ACCOUNT_PAGE.slice(a, b) + '\nthis.f = pullsHtml;', ctx);
  const h = ctx.f({ pulls: [{ n: 1, title: 'T', done: ['<img src=x>'], warn: [], state: 'en cours', at: 1 }], drafts: [] }); assert.doesNotMatch(h, /<img/); assert.match(h, /data-n="1" disabled/);
  assert.match(ctx.f({ pulls: [], drafts: [] }), /Rien à approuver/); assert.match(ctx.f(null), /pas encore confirmé/);
});
