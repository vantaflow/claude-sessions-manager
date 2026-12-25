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
  const docs = new Map(), calls = [], s = { docs, calls, hub: true, fail: null, target: 'compte-1', withdrawn: false };
  s.central = { hub: () => s.hub, host: () => 'srv.test', target: () => s.target, withdrawn: () => s.withdrawn, request: async (m, p, b, o) => {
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
const src = (entries, more = {}) => ({ entries: () => entries, hidden: () => () => false, missing: () => false, ready: () => true, ...more });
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
  git('boite', 'https://x@dev.azure.com/org/p/_git/r'); git('ancien', 'https://org.visualstudio.com/p'); git('perso', 'https://github.com/moi/x'); git('interne', 'https://tfs.societe.local/C/_git/r'); git('boite/sous', 'https://github.com/moi/y');
  fs.mkdirSync(path.join(A, 'boite/.git/worktrees/w'), { recursive: true }); fs.writeFileSync(path.join(A, 'boite/.git/worktrees/w/commondir'), '../..\n');
  fs.mkdirSync(path.join(A, 'copie')); fs.writeFileSync(path.join(A, 'copie/.git'), `gitdir: ${path.join(A, 'boite/.git/worktrees/w')}\n`);
  fs.mkdirSync(path.join(A, 'casse')); fs.writeFileSync(path.join(A, 'casse/.git'), 'illisible');
  n.set(A, true); n.never(['Société Ébène']);
  const all = ['boite/doc/a.md', 'boite/sous/a.md', 'interne/a.md', 'ancien/a.md', 'copie/a.md', 'casse/a.md', 'perso/a.md', 'libre.md', 'verrou.md'].map(r => entry(A, r, r)).concat(entry(A, 'n.md', 'contrat SOCIETE EBENE'), entry(A, 'societe ebene/x.md'));
  await n.push(src(all, { hidden: () => id => id === 'f-verrou.md' }));
  assert.deepEqual(texts(s), ['libre.md', 'perso/a.md']); assert.equal(n.view().kept, 8);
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
  assert.equal(await a.item([...s.docs.values()].find(d => d.obs[0].body === 'vidange mac').id), null, 'document d’ici, peut-être verrouillé : pas relu par le serveur');
  const real = s.central.request; s.central.request = async () => [{ id: 'doc-' + 'a'.repeat(16), text: 'x', doc: { toString: 1 }, title: 3, project: { toString: 1 }, machine: null, date: { valueOf: 1 } }];
  assert.deepEqual((await a.search('x', 5)).map(h => [h.title, h.project, h.machine, h.date]), [['', '', '', 0]], 'réponse piégée'); s.central.request = real;
  s.fail = { status: 503 }; assert.deepEqual(await a.search('vidange', 10), []);
  s.fail = null; s.hub = false; s.calls.length = 0; assert.deepEqual(await a.search('vidange', 10), []); await a.push(src([entry(A, 'z.md')])); assert.ok(!s.calls.some(c => c.startsWith('PUT'))); assert.equal(a.view().state, 'off');
});

test('compte plein, serveur occupé, document refusé : état dit, le reste continue', async () => {
  const s = server(), n = box(s), A = tmp(); n.set(A, true);
  s.fail = { status: 429, retryAfter: 3600 }; await n.push(src([entry(A, 'a.md')])); assert.equal(n.view().state, 'waiting');
  s.fail = { status: 413, reason: 'quota' }; await n.push(src([entry(A, 'a.md')])); assert.equal(n.view().state, 'full');
  s.fail = null; const real = s.central.request; s.central.request = (m, p, b, o) => (m === 'PUT' && b.summary.request === 'a.md' ? Promise.reject(Object.assign(new Error('x'), { status: 400 })) : real(m, p, b, o));
  await n.push(src([entry(A, 'a.md'), entry(A, 'b.md', 'b')])); assert.deepEqual(texts(s), ['b']); assert.equal(n.view().state, 'ok'); n.stop();
});

test('un dossier introuvable ne bloque pas les retraits des autres ; verrou et mot interdit passent toujours', async () => {
  const s = server(), n = box(s), A = tmp(), B = tmp(), all = [entry(A, 'a.md', 'a'), entry(B, 'b.md', 'b'), entry(B, 'c.md', 'secret'), entry(B, 'd.md', 'd')], miss = { missing: r => r === A };
  n.set(A, true); n.set(B, true); await n.push(src(all)); assert.equal(s.docs.size, 4);
  const b = all.slice(1);
  n.never(['secret']); await n.push(src(b, miss)); assert.deepEqual(texts(s), ['a', 'b', 'd']);
  await n.push(src(b, { ...miss, hidden: () => id => id === 'f-b.md' })); assert.deepEqual(texts(s), ['a', 'd']);
  n.set(B, false); await n.push(src(b, miss)); assert.deepEqual(texts(s), ['a']);
  await n.push(src(all, { missing: () => true, hidden: () => () => true })); assert.deepEqual(texts(s), [], 'verrouillé, dossier introuvable');
});

test('mot interdit : coupé par une ligne, une espace insécable, deux passages, une autre apostrophe', async () => {
  const s = server(), n = box(s), A = tmp(); n.set(A, true); n.never(['Banque Populaire', "l'Oréal", 'Sacré-Coeur', 'Saint-Gobain']);
  const two = entry(A, 'coupe.md'); two.obs = [{ title: '', body: 'contrat Banque Popu' }, { title: '', body: 'laire' }];
  await n.push(src([entry(A, 'a.md', 'banque\npopulaire'), entry(A, 'b.md', 'Banque\u00a0Populaire'), entry(A, 'c.md', 'chez L’Oreal'), two, entry(A, 'e.md', 'Sacré-Cœur'), entry(A, 'f.md', 'groupe Saint\u2011Gobain'), entry(A, 'ok.md', 'banque de sang')]));
  assert.deepEqual(texts(s), ['banque de sang']);
});

test('autre compte ou autre serveur : aucun dossier coché d’avance ; de retour, ce qui a été retiré du Savoir est bien effacé', async () => {
  const s = server(), n = box(s), A = tmp(), all = [entry(A, 'a.md', 'a')]; n.set(A, true); await n.push(src(all));
  const first = new Map(s.docs); s.docs.clear(); s.target = 'compte-2';
  assert.equal(n.has(A), false); await n.push(src(all)); assert.equal(s.docs.size, 0);
  n.set(A, true); await n.push(src(all)); assert.equal(s.docs.size, 1); n.keep([]); await n.push(src(all)); assert.equal(s.docs.size, 0);
  s.target = 'compte-1'; for (const [k, v] of first) s.docs.set(k, v); assert.equal(n.pending(), true); await n.push(src([])); assert.equal(s.docs.size, 0);
  s.target = 'compte-3'; n.set(A, true); // compte changé en plein envoi : rien ne part vers le nouveau
  const real = s.central.request; s.central.request = async (m, p, b, o) => { const r = await real(m, p, b, o); if (m === 'GET') s.target = 'compte-4'; return r; };
  await n.push(src(all)); assert.equal(s.docs.size, 0);
});

test('accord retiré : les documents sont retirés ; état inconnu au démarrage : rien ne bouge ; option du compte coupée : registre vidé', async () => {
  const s = server(), n = box(s), A = tmp(), all = [entry(A, 'a.md', 'a')]; n.set(A, true); await n.push(src(all));
  s.hub = false; await n.push(src(all)); assert.equal(s.docs.size, 1); s.withdrawn = true; await n.push(src(all)); assert.equal(s.docs.size, 0);
  s.hub = true; s.withdrawn = false; await n.push(src(all)); assert.equal(s.docs.size, 1); s.fail = { status: 409 }; await n.push(src(all)); assert.equal(n.pending(), false); assert.equal(n.view().state, 'off');
});

test('retrait pas encore sûr : gardé au registre ; envoi arrivé en retard : retiré au tour suivant', async t => {
  const s = server(), n = box(s), A = tmp(), all = [entry(A, 'a.md', 'a')]; n.set(A, true); await n.push(src(all)); const late = new Map(s.docs);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  n.set(A, false); await n.push(src(all)); assert.equal(s.docs.size, 0); assert.equal(n.pending(), true);
  for (const [k, v] of late) s.docs.set(k, v); await n.push(src(all)); assert.equal(s.docs.size, 0);
  t.mock.timers.tick(3 * 60e3); await n.push(src(all)); assert.equal(n.pending(), false);
});

test('choix changé ou session verrouillée pendant l’envoi : la suite ne part pas ; relecture en cours : rien', async () => {
  const s = server(), n = box(s), A = tmp(), all = ['a', 'b', 'zinzolin'].map(x => entry(A, x + '.md', x)); n.set(A, true);
  await n.push(src(all, { ready: () => false })); assert.deepEqual(s.calls, []);
  const real = s.central.request; let lock = ''; const after = fn => { s.central.request = async (...a) => { const r = await real(...a); if (a[0] === 'PUT') fn(); return r; }; };
  after(() => { lock = 'f-b.md'; }); await n.push(src(all, { hidden: () => id => id === lock })); assert.deepEqual(texts(s), ['a', 'zinzolin']);
  s.docs.clear(); after(() => n.never(['zinzolin'])); await n.push(src(all)); assert.equal(s.docs.size, 1); s.central.request = real; await n.push(src(all)); assert.deepEqual(texts(s), ['a', 'b']);
});

test('dossier partagé décoché sur un seul ordinateur : retiré une fois, puis laissé à l’autre ; mot interdit ici : retiré à chaque fois', async t => {
  const s = server(), S1 = tmp(), S2 = tmp(), a = box(s, 'mac', { share: () => S1 }), b = box(s, 'pc', { share: () => S2 }), A = src([entry(S1, 'x.md', 'x')]), B = src([entry(S2, 'x.md', 'x')]);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  a.set(S1, true); b.set(S2, true); await a.push(A); await b.push(B); a.set(S1, false); s.calls.length = 0;
  for (let i = 0; i < 4; i++) { await a.push(A); await b.push(B); t.mock.timers.tick(10 * 60e3); }
  assert.equal(s.calls.filter(c => c.startsWith('DELETE')).length, 1); assert.equal(s.docs.size, 1); assert.equal(a.pending(), false);
  const Z = src([entry(S1, 'x.md', 'zinzolin', 5000)]); a.set(S1, true); await a.push(Z); assert.deepEqual(texts(s), ['zinzolin']); a.never(['zinzolin']);
  for (let i = 0; i < 2; i++) { await a.push(Z); assert.equal(s.docs.size, 0); await b.push(src([entry(S2, 'x.md', 'zinzolin', 5000)])); assert.equal(s.docs.size, 1); t.mock.timers.tick(10 * 60e3); }
});

test('coffre illisible ou relecture en cours : décoché, accord retiré et verrou sont quand même retirés, rien d’autre ne bouge', async () => {
  const s = server(), n = box(s), A = tmp(), B = tmp(), all = [entry(A, 'a.md', 'a'), entry(B, 'b.md', 'b')], not = { ready: () => false };
  n.set(A, true); n.set(B, true); await n.push(src(all)); s.calls.length = 0;
  await n.push(src([], not)); assert.deepEqual(s.calls, []);
  n.set(A, false); await n.push(src([], not)); assert.deepEqual(texts(s), ['b']);
  await n.push(src([], { ...not, locked: r => r === B })); assert.deepEqual(texts(s), []);
  await n.push(src(all)); assert.deepEqual(texts(s), ['b']); s.hub = false; s.withdrawn = true; await n.push(src([], not)); assert.equal(s.docs.size, 0);
});

test('coffre changé pendant l’envoi : les anciens textes ne partent plus ; verrou juste avant un remplacement : les autres continuent', async () => {
  const s = server(), n = box(s), A = tmp(), mk = (x, u) => ['1', '2', '3'].map(i => entry(A, i + '.md', x + i, u)); n.set(A, true);
  const real = s.central.request; let once = () => n.changed(); s.central.request = async (...a) => { const r = await real(...a); if (a[0] === 'PUT') { once(); once = () => { }; } return r; };
  await n.push(src(mk('secret'))); assert.deepEqual(texts(s), ['secret1']); await n.push(src(mk('masqué'))); assert.deepEqual(texts(s), ['masqué1', 'masqué2', 'masqué3']);
  let lock = ''; once = () => { lock = 'f-2.md'; }; await n.push(src(mk('autre'), { hidden: () => id => id === lock })); assert.deepEqual(texts(s).filter(x => x.startsWith('autre')), ['autre1', 'autre3']);
});

test('page du Savoir : dossiers d’origine vérifiés ; inconnu ici ou dépôt d’entreprise : ne part pas', async () => {
  const s = server(), n = box(s), P = tmp(), C = tmp(); fs.mkdirSync(path.join(C, '.git')); fs.writeFileSync(path.join(C, '.git', 'config'), 'url = https://dev.azure.com/o/p/_git/r');
  const page = (slug, dirs) => ({ ...entry('wiki:' + slug, slug, slug), id: 'w:' + slug, dirs }), all = [page('perso', [P]), page('boite', [P, C]), page('inconnu', ['']), page('non-coche', [P])];
  for (const x of ['perso', 'boite', 'inconnu']) n.set('wiki:' + x, true);
  await n.push(src(all)); assert.deepEqual(texts(s), ['perso']); assert.equal(n.view().kept, 2);
});

test('fiches aux bornes du service : morceaux de 780, 200 par fiche, aucun texte perdu ; date jamais dans le futur', () => {
  const long = 'mot '.repeat(60e3), list = cardsOf(entry('/r', 'long.md', long, Date.now() + 1e9), { key: 'k', machine: 'm' });
  assert.ok(list.length > 1 && list.every(c => c.obs.length <= 200 && c.obs.every(o => o.body.length <= 780) && c.updated <= Date.now()));
  assert.equal(new Set(list.map(c => c.id)).size, list.length); assert.match(list[1].id, /^doc-[0-9a-f]{16}-1$/);
  assert.equal(list.flatMap(c => c.obs).map(o => o.body).join('').replace(/\s/g, ''), long.replace(/\s/g, ''));
  assert.equal(cut('x'.repeat(2000)).join('').length, 2000);
});
