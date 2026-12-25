'use strict';
// Hub de savoir en ligne (lib/hub/online.js) : ce qui part, ce qui ne part jamais, ce qui est retiré du serveur. Faux serveur
// aux règles du vrai (la plus récente gagne, retrait sans pierre tombale) : sync-worker/test/memory-hub.test.js essaie le vrai.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { online, cardsOf, cut, companyRepo } = require('../lib/hub/online');

const tmp = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'csm-net-')));
const entry = (root, rel, body = 'texte', updated = 1000) => ({ id: 'f-' + rel, root, rel, project: path.basename(root), updated, obs: [{ title: '', body }] });
function server() {
  const docs = new Map(), calls = [], s = { docs, calls, hub: true, fail: null };
  s.central = { hub: () => s.hub, host: () => 'srv.test', request: async (m, p, b, o) => {
    if (o?.when && !o.when()) throw Object.assign(new Error('annulé'), { cancelled: true });
    const id = p.split('/')[3]; calls.push(`${m} ${id || ''}`.trim());
    if (s.fail) throw Object.assign(new Error('refus'), s.fail);
    if (p === '/memory/docs/search') return [...docs.values()].filter(d => d.obs.some(x => x.body.includes(b.q))).map(d => ({ id: d.id + ':0', kind: 'observation', title: '', doc: d.summary.request, text: d.obs[0].body, project: d.project, machine: d.machine, date: d.updated }));
    if (m === 'GET' && !id) return [...docs.values()].map(d => ({ id: d.id, updated: d.updated }));
    if (m === 'GET') return { text: '# titre\nsuite' };
    if (m === 'DELETE') return { removed: docs.delete(id) };
    if (!docs.has(id) || docs.get(id).updated < b.updated) docs.set(id, b);
    return { ok: true };
  } };
  return s;
}
const box = (s, dev = 'pc1', more = {}) => online({ dir: path.join(tmp(), 'hub'), central: () => s.central, dev: () => dev, machine: () => dev, share: () => '', log: () => { }, ...more });
const src = (entries, more = {}) => ({ entries: () => entries, hidden: () => () => false, missing: () => false, ...more });
const texts = s => [...s.docs.values()].map(d => d.obs[0].body).sort();

test('rien ne part sans dossier choisi ; décoché : retiré du serveur ; revenu : renvoyé', async () => {
  const s = server(), n = box(s), A = tmp(), B = tmp(), all = [entry(A, 'a.md', 'aa'), entry(B, 'b.md', 'bb')];
  await n.push(src(all)); assert.deepEqual(s.calls, []);
  n.set(A, true); await n.push(src(all)); assert.deepEqual(texts(s), ['aa']);
  s.calls.length = 0; await n.push(src(all)); assert.deepEqual(s.calls, ['GET'], 'rien de changé : rien d’envoyé');
  n.set(A, false); await n.push(src(all)); assert.equal(s.docs.size, 0);
  n.set(A, true); await n.push(src(all)); assert.deepEqual(texts(s), ['aa']);
  await n.push(src([])); assert.equal(s.docs.size, 0, 'fichier supprimé');
});

test('contenu changé sans date plus récente (secret masqué depuis, ancienne version remise) : remplacé quand même', async () => {
  const s = server(), n = box(s), A = tmp(); n.set(A, true);
  await n.push(src([entry(A, 'a.md', 'clé hunter', 2000)]));
  await n.push(src([entry(A, 'a.md', 'clé [masqué]', 2000)])); assert.deepEqual(texts(s), ['clé [masqué]']);
  await n.push(src([entry(A, 'a.md', 'ancienne', 500)])); assert.deepEqual(texts(s), ['ancienne']);
});

test('jamais envoyés : session verrouillée, dépôt Azure DevOps (et worktree), mots interdits sans accents ni casse', async () => {
  const s = server(), n = box(s), A = tmp(), git = (d, url) => { fs.mkdirSync(path.join(A, d, '.git'), { recursive: true }); fs.writeFileSync(path.join(A, d, '.git', 'config'), `[remote "origin"]\n\turl = ${url}\n`); };
  git('boite', 'https://x@dev.azure.com/org/p/_git/r'); git('ancien', 'https://org.visualstudio.com/p'); git('perso', 'https://github.com/moi/x');
  fs.mkdirSync(path.join(A, 'boite/.git/worktrees/w'), { recursive: true }); fs.writeFileSync(path.join(A, 'boite/.git/worktrees/w/commondir'), '../..\n');
  fs.mkdirSync(path.join(A, 'copie')); fs.writeFileSync(path.join(A, 'copie/.git'), `gitdir: ${path.join(A, 'boite/.git/worktrees/w')}\n`);
  fs.mkdirSync(path.join(A, 'casse')); fs.writeFileSync(path.join(A, 'casse/.git'), 'illisible');
  n.set(A, true); n.never(['Société Ébène']);
  const all = ['boite/doc/a.md', 'ancien/a.md', 'copie/a.md', 'casse/a.md', 'perso/a.md', 'libre.md', 'verrou.md'].map(r => entry(A, r, r)).concat(entry(A, 'n.md', 'contrat SOCIETE EBENE'), entry(A, 'societe ebene/x.md'));
  await n.push(src(all, { hidden: () => id => id === 'f-verrou.md' }));
  assert.deepEqual(texts(s), ['libre.md', 'perso/a.md']); assert.equal(n.view().kept, 6);
  n.never([]); await n.push(src(all)); assert.equal(s.docs.size, 5);
  n.never(['libre']); await n.push(src(all)); assert.ok(!texts(s).includes('libre.md'), 'mot ajouté ensuite : retiré du serveur');
  assert.equal(companyRepo()(path.join(A, 'perso')), false);
});

test('disque débranché : rien n’est retiré ; dossier décoché pendant l’envoi : l’envoi s’arrête', async () => {
  const s = server(), n = box(s), A = tmp(), all = [entry(A, 'a.md', 'a'), entry(A, 'b.md', 'b'), entry(A, 'c.md', 'c')];
  n.set(A, true); await n.push(src(all)); await n.push(src([], { missing: () => true })); assert.equal(s.docs.size, 3);
  await n.push(src([])); assert.equal(s.docs.size, 0);
  const real = s.central.request; s.central.request = async (...a) => { const r = await real(...a); if (a[0] === 'PUT') n.set(A, false); return r; };
  await n.push(src(all)); assert.equal(s.docs.size, 1);
  s.central.request = real; await n.push(src(all)); assert.equal(s.docs.size, 0, 'et ce qui était parti est retiré');
});

test('dossier partagé : même document pour deux ordinateurs, la version la plus récente reste ; autres dossiers : chacun le sien', async () => {
  const s = server(), S1 = tmp(), S2 = tmp(), a = box(s, 'mac', { share: () => S1 }), b = box(s, 'pc', { share: () => S2 });
  a.set(S1, true); b.set(S2, true);
  await a.push(src([entry(S1, 'x.md', 'neuf', 2000)])); await b.push(src([entry(S2, 'x.md', 'vieux', 1000)]));
  assert.deepEqual(texts(s), ['neuf']);
  await b.push(src([entry(S2, 'x.md', 'plus neuf', 3000)])); assert.deepEqual(texts(s), ['plus neuf']);
  await b.push(src([])); assert.equal(s.docs.size, 0); await a.push(src([entry(S1, 'x.md', 'plus neuf', 3000)])); assert.equal(s.docs.size, 1, 'remis par l’autre');
  const t = server(), A = tmp(), c = box(t, 'mac'), d = box(t, 'pc'); c.set(A, true); d.set(A, true);
  await c.push(src([entry(A, 'x.md', 'mac')])); await d.push(src([entry(A, 'x.md', 'pc')])); assert.deepEqual(texts(t), ['mac', 'pc']);
});

test('recherche : seulement les documents des autres ordinateurs ; serveur sans la fonction ou en panne : rien, sans erreur', async () => {
  const s = server(), A = tmp(), a = box(s, 'mac'), b = box(s, 'pc'); a.set(A, true); b.set(A, true);
  await a.push(src([entry(A, 'x.md', 'vidange mac')])); await b.push(src([entry(A, 'y.md', 'vidange pc')]));
  const [h, ...rest] = await a.search('vidange', 10);
  assert.equal(rest.length, 0); assert.deepEqual([h.text, h.title, h.machine, h.online], ['vidange pc', 'y.md', 'pc', true]); assert.match(h.id, /^o-doc-/);
  assert.equal((await a.item(h.id.slice(2))).title, 'titre'); assert.equal(await a.item('../x'), null);
  s.fail = { status: 503 }; assert.deepEqual(await a.search('vidange', 10), []);
  s.hub = false; s.calls.length = 0; assert.deepEqual(await a.search('vidange', 10), []); await a.push(src([])); assert.deepEqual(s.calls, []); assert.equal(a.view().state, 'off');
});

test('compte plein, serveur occupé, document refusé : état dit, le reste continue', async () => {
  const s = server(), n = box(s), A = tmp(); n.set(A, true);
  s.fail = { status: 429, retryAfter: 3600 }; await n.push(src([entry(A, 'a.md')])); assert.equal(n.view().state, 'waiting');
  s.fail = { status: 413, reason: 'quota' }; await n.push(src([entry(A, 'a.md')])); assert.equal(n.view().state, 'full');
  s.fail = null; const real = s.central.request; s.central.request = (m, p, b, o) => (m === 'PUT' && b.summary.request === 'a.md' ? Promise.reject(Object.assign(new Error('x'), { status: 400 })) : real(m, p, b, o));
  await n.push(src([entry(A, 'a.md'), entry(A, 'b.md', 'b')])); assert.deepEqual(texts(s), ['b']); assert.equal(n.view().state, 'ok'); n.stop();
});

test('fiches aux bornes du service : morceaux de 780, 200 par fiche, aucun texte perdu ; date jamais dans le futur', () => {
  const long = 'mot '.repeat(60e3), list = cardsOf(entry('/r', 'long.md', long, Date.now() + 1e9), { key: 'k', machine: 'm' });
  assert.ok(list.length > 1 && list.every(c => c.obs.length <= 200 && c.obs.every(o => o.body.length <= 780) && c.updated <= Date.now()));
  assert.equal(new Set(list.map(c => c.id)).size, list.length); assert.match(list[1].id, /^doc-[0-9a-f]{16}-1$/);
  assert.equal(list.flatMap(c => c.obs).map(o => o.body).join('').replace(/\s/g, ''), long.replace(/\s/g, ''));
  assert.equal(cut('x'.repeat(2000)).join('').length, 2000);
});
