'use strict';
require('../lib/tz').alignTimezone();
// « Continuer sur le serveur » de bout en bout : deux Kalyxo réels (faux claude), la vraie porte entre les deux.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { createPorte } = require('../session-server/porte');
const T = require('../lib/servertext');

const ROOT = path.join(__dirname, '..'), TMP = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'csm-lien-')));
const CODE = 'ABCDEFGHJKMNPQRSTVWX', KEY = Buffer.from(crypto.hkdfSync('sha256', CODE, 'csm-auth', 'v2', 32)).toString('hex');
const P = 21000 + Math.floor(Math.random() * 2000), GATE = P + 2, procs = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let porte, sync;

function start(name, port, more = {}) {
  const home = path.join(TMP, name, 'home'), data = path.join(TMP, name, 'data');
  for (const d of [home, data]) fs.mkdirSync(d, { recursive: true });
  const env = { ...process.env, CSM_SERVER: '', CSM_PORT: String(port), CSM_DATA: data, HOME: home, USERPROFILE: home, CSM_SECRETS_FILE_ONLY: '1', CSM_HARDWARE_FILE: path.join(TMP, name, 'materiel.txt'), CSM_NO_PLUGIN_INSTALL: '1', CSM_NO_RTK: '1', CSM_NO_DEVTOOLS: '1',
    CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"`, CSM_WIPE_DEPS: path.join(__dirname, 'fake-wipe-deps.js'), GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.com', ...more };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_)|^AZURE_DEVOPS/.test(k)) delete env[k];
  procs.push(spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: 'ignore' }));
  const token = () => fs.readFileSync(path.join(data, 'token'), 'utf8').trim();
  const api = (method, p, body) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `127.0.0.1:${port}`, 'X-CSM-Token': token(), 'Content-Type': 'application/json' } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { } resolve({ status: res.statusCode, body: j }); }); });
    r.on('error', reject); r.end(body ? JSON.stringify(body) : undefined);
  });
  return { home, data, api, list: async () => (await api('GET', '/api/sessions')).body };
}
async function until(fn, what, ms = 25000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(150); } throw new Error(`délai dépassé : ${what} (${last instanceof Error ? last.message : JSON.stringify(last)})`); }
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8' }).trim();
let mac, srv, repo;

before(async () => {
  fs.writeFileSync(path.join(TMP, 'cles'), crypto.createHash('sha256').update(KEY).digest('hex'));
  sync = http.createServer((q, r) => { r.writeHead(q.headers.authorization === `Bearer ${KEY}` ? 200 : 401); r.end('{}'); }); await new Promise(r => sync.listen(P + 3, '127.0.0.1', r));
  const cards = path.join(TMP, 'serveur', 'data', 'memory', 'ai'); fs.mkdirSync(cards, { recursive: true });
  fs.writeFileSync(path.join(cards, 'fiche-serveur.json'), JSON.stringify({ v: 1, id: 'fiche-serveur', updated: 1000, summary: { title: 'Fait sur le serveur' }, project: '~/projets/x', machine: 'serveur', obs: [] }));
  srv = start('serveur', P + 1, { CSM_SERVER: '1' }); mac = start('mac', P, { CSM_SERVER_PULL_MS: '400', CSM_REMOVED_SWEEP: '1000' });
  porte = createPorte({ loginUrl: `http://127.0.0.1:${GATE}`, appUrl: `http://localhost:${GATE}`, checkUrl: `http://127.0.0.1:${P + 3}/`, keysFile: path.join(TMP, 'cles'), stateFile: path.join(TMP, 'acces.json'), upstreamHost: '127.0.0.1', upstreamPort: P + 1, kalyxoHost: `127.0.0.1:${P + 1}` });
  await new Promise(r => porte.listen(GATE, '127.0.0.1', r));
  await until(async () => (await mac.list()) && (await srv.list()), 'démarrage');
  assert.equal((await mac.api('PUT', '/api/settings', { syncServer: `http://127.0.0.1:${GATE}`, syncCode: CODE })).status, 200);
  repo = path.join(mac.home, 'Projets', 'mon-site'); fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(repo, 'a.txt'), 'un\n'); fs.writeFileSync(path.join(repo, 'vieux.txt'), 'x\n'); fs.writeFileSync(path.join(repo, '.gitignore'), 'ignore\n'); fs.writeFileSync(path.join(repo, 'parti.txt'), 'le client Société X\n'); fs.writeFileSync(path.join(repo, 'c.txt'), 'c\n'); git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'histoire ancienne'); fs.writeFileSync(path.join(repo, 'a.txt'), 'deux\n'); git(repo, 'commit', '-qam', 'dernier');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'trois\n'); fs.writeFileSync(path.join(repo, 'neuf.txt'), 'neuf\n'); fs.writeFileSync(path.join(repo, 'ignore'), 'non\n'); fs.writeFileSync(path.join(repo, '.env'), 'CLE=1\n'); fs.rmSync(path.join(repo, 'vieux.txt'));
  // travail indexé (git add) : modifié, nouveau, supprimé ; il doit partir aussi
  fs.writeFileSync(path.join(repo, 'indexe.txt'), 'i\n'); fs.writeFileSync(path.join(repo, 'c.txt'), 'nouveau contenu\n'); git(repo, 'rm', '-q', 'parti.txt'); git(repo, 'add', 'indexe.txt', 'c.txt');
});
after(async () => { for (const p of procs) p.kill(); porte?.closeAllConnections(); porte?.close(); sync?.closeAllConnections(); sync?.close(); await sleep(800); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });

test('discussion nettoyée : passages interdits, messages ajoutés, outils et raisonnement restent ici', async () => {
  const f = path.join(TMP, 'c.jsonl'), L = [
    { type: 'user', message: { content: 'Bonjour\n\nParle du client ACMÉ demain\n\nMerci' } }, { type: 'user', message: { content: '<system-reminder>mémoire secrète</system-reminder>' } },
    { type: 'user', isMeta: true, message: { content: 'méta "text"' } }, { type: 'user', message: { content: [{ type: 'tool_result', content: 'résultat "text"' }] } },
    { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'raisonnement' }, { type: 'text', text: 'Réponse JETON' }, { type: 'tool_use', input: { x: 'outil' } }] } }];
  fs.writeFileSync(f, L.map(x => JSON.stringify(x)).join('\n'));
  const r = await T.clean(f, { words: ['acme'], mask: t => t.replace('JETON', '***') });
  assert.equal(r.removed, 1); assert.match(r.text, /Bonjour/); assert.match(r.text, /Merci/); assert.match(r.text, /Réponse \*\*\*/);
  assert.doesNotMatch(r.text, /ACM|secrète|méta|résultat|raisonnement|outil/);
});

let id;
test('envoi : projet sans historique ni secrets, session d’ici en pause ; retour : branche à part et suite', async () => {
  id = (await mac.api('POST', '/api/sessions', { cwd: repo, name: 'Mon site' })).body.id;
  const here = async () => (await mac.list()).find(s => s.id === id);
  await until(async () => (await here()).status === 'idle' && (await here()).claudeSessionId, 'session prête');
  const plan = (await mac.api('GET', `/api/serverlink/${id}/plan`)).body;
  assert.deepEqual(plan.repos.map(r => [r.name, r.company, r.first]), [['mon-site', false, true]]);
  // mot interdit dans le projet : averti, rien ne part sans confirmation
  const repos = plan.repos.map(r => r.dir), send = b => mac.api('POST', `/api/serverlink/${id}/send`, b);
  const no = await send({ repos, words: ['NEUF', 'societe x'] });
  assert.equal(no.status, 409); assert.equal((await srv.list()).length, 0);
  assert.deepEqual(no.body.warnings.map(w => [w.what, w.files.sort()]), [['mot interdit', ['neuf.txt', 'parti.txt']]], 'version retirée depuis le dernier commit comprise');
  // ce qui a été accepté ne vaut que pour ce qui a été montré
  fs.writeFileSync(path.join(repo, 'cle.txt'), 'AKIAABCDEFGHIJKLMNOP\n');
  const more = await send({ repos, accept: no.body.confirm });
  assert.equal(more.status, 409); assert.deepEqual(more.body.warnings.map(w => w.what), ['fichiers secrets', 'mot interdit']);
  fs.rmSync(path.join(repo, 'cle.txt'));
  const ok = await send({ repos, accept: no.body.confirm });
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.deepEqual(ok.body.skipped, ['mon-site/.env']);
  const s = await here(); assert.ok(s.onServer.id && s.paused && !s.alive);
  assert.equal((await mac.api('POST', `/api/serverlink/${id}/send`, { repos: [] })).status, 409, 'déjà là-bas');
  const far = await until(async () => (await srv.list()).find(x => x.id === s.onServer.id && x.status === 'idle'), 'session du serveur prête');
  assert.equal(far.name, 'Mon site');
  const there = path.join(far.cwd, 'depots', 'mon-site');
  assert.equal(fs.readFileSync(path.join(there, 'a.txt'), 'utf8'), 'trois\n'); assert.ok(fs.existsSync(path.join(there, 'neuf.txt')));
  assert.equal(fs.readFileSync(path.join(there, 'c.txt'), 'utf8'), 'nouveau contenu\n'); assert.ok(fs.existsSync(path.join(there, 'indexe.txt')));
  for (const f of ['.env', 'ignore', 'vieux.txt', 'parti.txt']) assert.ok(!fs.existsSync(path.join(there, f)), f);
  assert.doesNotMatch(git(there, 'log', '--format=%s'), /histoire ancienne/);
  assert.ok(!fs.readFileSync(path.join(there, '.git', 'config'), 'utf8').includes(mac.home));
  // travail là-bas : un commit, et un fichier pas commité
  fs.writeFileSync(path.join(there, 'a.txt'), 'quatre\n'); git(there, 'commit', '-qam', 'fait sur le serveur'); git(there, 'checkout', '-qb', 'piste'); fs.writeFileSync(path.join(there, 'd.txt'), 'd\n'); git(there, 'add', 'd.txt'); git(there, 'commit', '-qm', 'autre branche'); git(there, 'checkout', '-q', 'main'); fs.writeFileSync(path.join(there, 'b.txt'), 'b\n'); fs.writeFileSync(path.join(far.cwd, 'notes.txt'), 'n');
  await until(async () => (await srv.list())[0].status === 'idle', 'serveur au repos');
  const back = await mac.api('POST', `/api/serverlink/${id}/bring`, {});
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.deepEqual(back.body.branches.map(x => /^serveur\/\d{8}-\d{6}-mon-site(-1)?$/.test(x.branch)), [true, true]); assert.deepEqual(back.body.rest, []); assert.deepEqual(back.body.files.map(f => [f.added, /Mon site \(serveur /.test(f.dir)]), [[['notes.txt'], true]], 'fichier fait à côté');
  const b = back.body.branches[0].branch; assert.equal(git(repo, 'show', `${back.body.branches[1].branch}:d.txt`), 'd');
  assert.equal(git(repo, 'show', `${b}:a.txt`), 'quatre'); assert.equal(git(repo, 'show', `${b}:b.txt`), 'b');
  assert.match(git(repo, 'log', '--format=%s', b), /fait sur le serveur[^]*histoire ancienne/);
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'trois\n', 'travail d’ici intact'); assert.equal(git(repo, 'symbolic-ref', '--short', 'HEAD'), 'main');
  await until(async () => { const x = await here(); return x.alive && !x.onServer && !x.paused; }, 'session reprise ici');
await until(async () => (await srv.list()).length === 0, 'plus aucune copie là-bas'); assert.equal(fs.readdirSync(path.join(srv.home, 'projets', '.anciens')).length, 1, 'fichiers gardés');
  await until(async () => !(await here()).returned, 'consigne écrite'); await sleep(500);
  assert.equal((await here()).status, 'idle', 'jamais envoyée sans l’utilisateur');
});
test('conversation complète : même historique des deux côtés, puis reprise ici', async () => {
  const here = async () => (await mac.list()).find(s => s.id === id), post = (p, b = {}) => mac.api('POST', `/api/serverlink/${id}/${p}`, b);
  const conv = (await here()).claudeSessionId, dirC = path.join(mac.home, '.claude', 'projects', repo.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(dirC, { recursive: true });
  const file = path.join(dirC, `${conv}.jsonl`), first = JSON.stringify({ type: 'user', message: { role: 'user', content: 'Bonjour Société X' }, cwd: repo, sessionId: conv }) + '\n'; fs.writeFileSync(file, first);
  const warned = await post('send', { repos: [], full: true });
  assert.equal(warned.status, 409); assert.equal(warned.body.warnings[0].lines, 1, 'passages comptés');
  const r = await post('send', { repos: [], full: true, accept: warned.body.confirm });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const far = await until(async () => (await srv.list()).find(s => s.claudeSessionId === conv && s.alive), 'même conversation');
  const there = fs.readdirSync(path.join(srv.home, '.claude', 'projects'), { recursive: true }).map(f => path.join(srv.home, '.claude', 'projects', String(f))).find(f => f.endsWith(`${conv}.jsonl`));
  await until(async () => fs.readFileSync(there, 'utf8').includes('echo:'), 'réponse là-bas');
  await until(async () => fs.readFileSync(file, 'utf8') === fs.readFileSync(there, 'utf8'), 'historique suivi ici');
  assert.ok(fs.readFileSync(file, 'utf8').startsWith(first));
  assert.equal((await mac.api('POST', `/api/sessions/${id}/restart`)).status, 409, 'jamais deux Claude');
  await until(async () => (await srv.list()).find(s => s.id === far.id).status === 'idle', 'au repos');
  // écrit juste avant le retour : ramené aussi
  fs.appendFileSync(there, JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'dernier mot' }] } }) + '\n');
  const back = await post('bring'); assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.match(fs.readFileSync(file, 'utf8'), /dernier mot/);
  await until(async () => { const s = await here(); return s.alive && s.claudeSessionId === conv && !s.onServer; }, 'reprise ici');
});
test('historique d’ici modifié entre-temps : rien n’est écrasé, c’est signalé', async () => {
  const here = async () => (await mac.list()).find(s => s.id === id), conv = (await here()).claudeSessionId;
  await until(async () => (await here()).status === 'idle' && !(await here()).returned, 'au repos'); await sleep(400);
  const a = await mac.api('POST', `/api/serverlink/${id}/send`, { repos: [], full: true, words: [] }); assert.equal(a.status, 200, JSON.stringify(a.body));
  const file = fs.readdirSync(path.join(mac.home, '.claude', 'projects'), { recursive: true }).map(f => path.join(mac.home, '.claude', 'projects', String(f))).find(f => f.endsWith(`${conv}.jsonl`));
  fs.appendFileSync(file, JSON.stringify({ type: 'user', message: { role: 'user', content: 'ajout d’ici' } }) + '\n');
  await until(async () => (await here()).onServer?.split, 'divergence signalée');
  assert.match(fs.readFileSync(file, 'utf8'), /ajout d’ici"}}\n$/);
  // liaison perdue ici, puis nouvel envoi : la même session remplace sa copie, jamais une deuxième
  assert.equal((await srv.list()).length, 1);
  assert.equal((await mac.api('POST', `/api/serverlink/${id}/forget`)).status, 200); assert.equal((await here()).onServer, undefined);
  await until(async () => (await srv.list()).length === 0, 'copie retirée');
});
test('dossier ordinaire : proposé, envoyé à l’octet près, revenu sans rien remplacer', async () => {
  const dir = path.join(mac.home, 'Documents', 'raccourcis é'), bin = Buffer.from([0, 13, 10, 255, 10, 13]); fs.mkdirSync(path.join(dir, 'sous'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.shortcut'), bin); fs.writeFileSync(path.join(dir, 'sous', 'b.txt'), 'un\r\n'); fs.writeFileSync(path.join(dir, '.gitattributes'), '* text=auto\n'); fs.writeFileSync(path.join(dir, '.env'), 'x');
  const { foldersOf } = require('../lib/serverfiles'), isRepo = d => fs.existsSync(path.join(d, '.git'));
  assert.deepEqual(foldersOf([path.join(dir, 'a.shortcut'), path.join(mac.home, 'Documents'), repo, path.join(repo, 'a.txt')], mac.home, mac.home, isRepo), [dir]);
  const post = (p, b = {}) => mac.api('POST', `/api/serverlink/${id}/${p}`, b);
  assert.equal((await post('send', { repos: [mac.home] })).status, 400, 'dossier personnel entier refusé');
  const r = await post('send', { repos: [dir], words: [] }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.skipped.length, 1);
  const far = await until(async () => (await srv.list()).find(x => x.status === 'idle'), 'prête là-bas'), depots = path.join(far.cwd, 'depots'), there = path.join(depots, fs.readdirSync(depots)[0]);
  assert.ok(fs.readFileSync(path.join(there, 'a.shortcut')).equals(bin)); assert.equal(fs.readFileSync(path.join(there, 'sous', 'b.txt'), 'utf8'), 'un\r\n'); assert.ok(!fs.existsSync(path.join(there, '.env')));
  fs.writeFileSync(path.join(there, 'a.shortcut'), 'nouvelle version'); fs.writeFileSync(path.join(there, 'c.shortcut'), bin); fs.mkdirSync(path.join(there, '.claude')); fs.writeFileSync(path.join(there, '.claude', 'settings.json'), '{}');
  await sleep(2500); await until(async () => (await srv.list()).find(x => x.id === far.id).status === 'idle', 'au repos là-bas');
  const back = await post('bring'); assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.deepEqual(back.body.files[0].added.sort(), ['a (serveur).shortcut', 'c.shortcut']); assert.deepEqual(back.body.files[0].refused, ['.claude/settings.json']);
  assert.ok(fs.readFileSync(path.join(dir, 'a.shortcut')).equals(bin), 'original intact'); assert.ok(fs.readFileSync(path.join(dir, 'c.shortcut')).equals(bin)); assert.ok(!fs.existsSync(path.join(dir, '.claude')));
  await until(async () => !(await mac.list()).find(s => s.id === id).onServer, 'reprise ici');
});
test('retour piégé : types, noms et tailles inattendus refusés', async () => {
  const { writeArchive } = require('../lib/transfer'), { readReturn } = require('../lib/serverlink');
  const read = async recs => { const f = path.join(TMP, 'piege'); await writeArchive(f, '', (async function* () { yield* recs; })()); return readReturn(f, fs.mkdtempSync(path.join(TMP, 'r-')), ['a']); };
  const end = { h: { k: 'end' } }, d = Buffer.from('x');
  assert.equal((await read([{ h: { k: 'suite', rest: ['b\x1b[31m'] }, data: d }, { h: { k: 'code', name: 'a' }, data: d }, end])).rest[0], 'b31m');
  for (const bad of [[{ h: { k: 'code', name: '../b' }, data: d }], [{ h: { k: 'code', name: 'a' }, data: d }, { h: { k: 'code', name: 'a' }, data: d }], [{ h: { k: 'extension' }, data: d }], [{ h: { k: 'suite' }, data: Buffer.alloc(5e6) }]]) await assert.rejects(read([...bad, end]), /inattendu|abîmé/);
});

test('mémoire : une fiche écrite sur le serveur arrive ici ; corrigée ou oubliée là-bas, elle suit', async () => {
  const card = async () => (await mac.api('GET', '/api/memory/ai/cards/fiche-serveur')), change = b => srv.api('PATCH', '/api/memory/ai/cards/fiche-serveur', b);
  assert.equal((await mac.api('PUT', '/api/settings', { memoryAI: true })).status, 200);
  await until(async () => (await card()).body?.title === 'Fait sur le serveur', 'fiche reçue');
  assert.equal((await change({ title: 'Titre corrigé' })).status, 200);
  await until(async () => (await card()).body?.title === 'Titre corrigé', 'correction reçue');
  assert.equal((await change({ forget: true })).status, 200);
  await until(async () => (await card()).status === 404, 'oubliée ici aussi');
});
test('historique : une conversation née sur le serveur se lit ici, sans copie ; verrouillée ou déjà ici : pas montrée', async () => {
  const dirS = path.join(srv.home, '.claude', 'projects', 'ne-ici'), ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
  const lines = who => [{ type: 'user', message: { role: 'user', content: `Question ${who} \x1b]0;piege\x07` }, cwd: '/srv/x' }, { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Réponse complète' }, { type: 'tool_use', name: 'Bash', input: { command: 'ls -la' } }] } }].map(x => JSON.stringify(x)).join('\n') + '\n' + ' '.repeat(200) + '\n';
  fs.mkdirSync(dirS, { recursive: true }); ids.forEach((x, i) => fs.writeFileSync(path.join(dirS, `${x}.jsonl`), lines(i)));
  const dirM = path.join(mac.home, '.claude', 'projects', 'deja'); fs.mkdirSync(dirM, { recursive: true }); fs.writeFileSync(path.join(dirM, `${ids[1]}.jsonl`), lines('ici'));
  const locked = (await srv.api('POST', '/api/sessions', { cwd: srv.home, name: 'Secret', resume: ids[2] })).body;
  assert.equal((await srv.api('POST', `/api/sessions/${locked.id}/lock`, { password: 'motdepasse' })).status, 200);
  const before = (await mac.list()).length, r = await mac.api('GET', '/api/serverlink/talks');
  assert.equal(r.status, 200, JSON.stringify(r.body)); const found = r.body.talks.map(x => x.id);
  assert.ok(found.includes(ids[0])); assert.ok(!found.includes(ids[1]), 'déjà ici'); assert.ok(!found.includes(ids[2]), 'verrouillée');
  const talk = (await mac.api('GET', `/api/serverlink/talks/${ids[0]}`)).body;
  assert.match(talk.text, /❯ Question 0/); assert.match(talk.text, /● Réponse complète/); assert.match(talk.text, /Bash : ls -la/, 'outils montrés aussi');
  assert.equal(talk.text.replace(/[^\P{Cc}\n\t]/gu, ''), talk.text, 'aucune commande de terminal');
  assert.equal((await mac.api('GET', `/api/serverlink/talks/${ids[2]}`)).status, 404); assert.equal((await srv.api('GET', '/api/server/talks/44444444-4444-4444-8444-444444444444')).status, 404);
  assert.equal((await mac.list()).length, before, 'aucune session créée ici');
});
test('reprendre ici une session née sur le serveur : son dossier n’y bouge pas, un seul ordinateur, coupure sans perte', async () => {
  const far = path.join(srv.home, 'projets', 'ne-la-bas'), dir = path.join(mac.home, 'Projets', 'clone'); fs.mkdirSync(far, { recursive: true });
  git(far, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(far, 'a.txt'), 'un\n'); fs.writeFileSync(path.join(far, '.gitignore'), 'secret\n'); git(far, 'add', '-A'); git(far, 'commit', '-qm', 'depart');
  git(mac.home, 'clone', '-q', far, dir);
  git(far, 'checkout', '-qb', 'piste'); fs.writeFileSync(path.join(far, 'p.txt'), 'p\n'); git(far, 'add', '-A'); git(far, 'commit', '-qm', 'piste'); git(far, 'checkout', '-q', 'main');
  fs.writeFileSync(path.join(far, 'a.txt'), 'deux\n'); fs.writeFileSync(path.join(far, 'neuf.txt'), 'n\n'); fs.writeFileSync(path.join(far, 'secret'), 's'); fs.writeFileSync(path.join(far, 'indexe.txt'), 'i\n'); git(far, 'add', 'indexe.txt');
  const state = () => [git(far, 'status', '--porcelain'), git(far, 'for-each-ref'), git(far, 'count-objects'), git(far, 'stash', 'list')].join('|'), was = state();
  const born = (await srv.api('POST', '/api/sessions', { cwd: far, name: 'Née là-bas' })).body, one = async () => (await srv.list()).find(s => s.id === born.id);
  const cid = (await until(async () => { const s = await one(); return s?.status === 'idle' && s.claudeSessionId && s; }, 'prête là-bas')).claudeSessionId;
  const conv = path.join(srv.home, '.claude', 'projects', 'ne-la-bas'); fs.mkdirSync(conv, { recursive: true });
  const talk = JSON.stringify({ type: 'user', message: { role: 'user', content: 'Travail du serveur' }, cwd: far, pad: 'x'.repeat(300) }) + '\n'; fs.writeFileSync(path.join(conv, `${cid}.jsonl`), talk);
  const take = () => mac.api('POST', `/api/serverlink/talks/${cid}/take`, { dir }), here = async () => (await mac.list()).filter(s => s.claudeSessionId === cid);
  assert.equal((await mac.api('POST', `/api/serverlink/talks/${cid}/take`, { dir: mac.home })).status, 400, 'dossier personnel refusé');
  // un autre ordinateur est en train de la reprendre : refusé, rien n'est créé ici
  const other = await srv.api('POST', `/api/server/talks/${cid}/take`, { by: 'autre-ordinateur' }); assert.equal(other.status, 200, JSON.stringify(other.body));
  const no = await take(); assert.match(no.body.error, /autre ordinateur/); assert.deepEqual(await here(), []);
  assert.equal((await srv.api('POST', `/api/server/work/${other.body.id}/release`, {})).status, 200); assert.ok(await one(), 'toujours là-bas');
  // coupure pendant le retour : la session d'ici reste marquée « sur le serveur », arrêtée ; là-bas rien n'est perdu
  let cut = true; const stop = q => { if (cut && q.url.endsWith('/return')) q.socket.destroy(); }; porte.prependListener('request', stop);
  assert.notEqual((await take()).status, 200);
  const [half] = await here(); assert.ok(half.onServer.born && half.paused && !half.alive); assert.ok(await one());
  assert.equal((await mac.api('POST', `/api/sessions/${half.id}/restart`)).status, 409, 'jamais deux Claude');
  cut = false; porte.removeListener('request', stop);
  // relancée : la même session ; tant que le retour n'est pas fini, elle n'est jamais lancée ici
  let over = false; const bad = [], watch = (async () => { while (!over) { for (const s of await here()) if (s.alive && s.onServer) bad.push(s); await sleep(15); } })();
  const r = await take(); over = true; await watch;
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.id, half.id); assert.deepEqual(bad, []);
  assert.equal(r.body.branches.length, 2); const b = r.body.branches[0].branch;
  assert.equal(git(dir, 'show', `${b}:a.txt`), 'deux'); assert.equal(git(dir, 'show', `${b}:neuf.txt`), 'n'); assert.equal(git(dir, 'show', `${b}:indexe.txt`), 'i'); assert.equal(git(dir, 'show', `${r.body.branches[1].branch}:p.txt`), 'p');
  assert.throws(() => execFileSync('git', ['show', `${b}:secret`], { cwd: dir, stdio: 'ignore' }), 'ignoré par git : resté là-bas'); assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'un\n', 'travail d’ici intact');
  assert.equal(state(), was, 'dépôt du serveur inchangé'); assert.ok(fs.existsSync(path.join(far, 'neuf.txt')));
  await until(async () => { const [s] = await here(); return s.alive && !s.onServer && !s.paused; }, 'reprise ici'); assert.equal((await here()).length, 1);
  const got = fs.readdirSync(path.join(mac.home, '.claude', 'projects'), { recursive: true }).map(f => path.join(mac.home, '.claude', 'projects', String(f))).find(f => f.endsWith(`${cid}.jsonl`)); assert.ok(fs.readFileSync(got, 'utf8').startsWith(talk), 'même historique');
  await until(async () => !await one(), 'partie de là-bas'); assert.ok(!(await srv.api('GET', '/api/server/talks')).body.talks.some(x => x.id === cid), 'plus proposée aux autres ordinateurs');
});
test('reprendre ici : dossier ordinaire, session déjà fermée là-bas ; abandon : tout reste sur le serveur', async () => {
  const far = path.join(srv.home, 'projets', 'simple'), dir = path.join(mac.home, 'Documents', 'reprise'), cid = '55555555-5555-4555-8555-555555555555'; fs.mkdirSync(far, { recursive: true }); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(far, 'note.txt'), 'du serveur\n'); fs.writeFileSync(path.join(dir, 'note.txt'), 'd’ici\n');
  const conv = path.join(srv.home, '.claude', 'projects', 'simple'), file = path.join(conv, `${cid}.jsonl`); fs.mkdirSync(conv, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ type: 'user', message: { role: 'user', content: 'Bonjour' }, cwd: far, pad: 'x'.repeat(300) }) + '\n');
  const take = () => mac.api('POST', `/api/serverlink/talks/${cid}/take`, { dir }), here = async () => (await mac.list()).filter(s => s.claudeSessionId === cid), offered = async () => (await mac.api('GET', '/api/serverlink/talks')).body.talks.some(x => x.id === cid);
  const stop = q => { if (q.url.endsWith('/return')) q.socket.destroy(); }; porte.prependListener('request', stop); assert.notEqual((await take()).status, 200); porte.removeListener('request', stop);
  assert.equal((await mac.api('POST', `/api/serverlink/${(await here())[0].id}/forget`)).status, 200); assert.deepEqual(await here(), []); assert.ok(await offered(), 'encore proposée');
  const r = await take(); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body.files[0].added, ['note (serveur).txt']);
  assert.equal(fs.readFileSync(path.join(dir, 'note.txt'), 'utf8'), 'd’ici\n'); assert.equal(fs.readFileSync(path.join(far, 'note.txt'), 'utf8'), 'du serveur\n'); assert.ok(fs.existsSync(file)); assert.ok(!await offered());
});
// conversation écrite sur le serveur, sans session ouverte ; cut(fin) : coupe les demandes qui finissent ainsi, et rend de quoi arrêter
function bornTalk(n, extra = '') {
  const cid = `${String(n).repeat(8)}-6666-4666-8666-666666666666`, far = path.join(srv.home, 'projets', `t${n}`), dir = path.join(mac.home, 'Documents', `t${n}`), conv = path.join(srv.home, '.claude', 'projects', `t${n}`);
  for (const d of [far, dir, conv]) fs.mkdirSync(d, { recursive: true });
  const file = path.join(conv, `${cid}.jsonl`), line = text => JSON.stringify({ type: 'user', message: { role: 'user', content: text }, cwd: far, pad: 'x'.repeat(300) }) + '\n';
  fs.writeFileSync(file, line('Début') + extra + line('Fin'));
  return { cid, file, far, line, take: () => mac.api('POST', `/api/serverlink/talks/${cid}/take`, { dir }), here: async () => (await mac.list()).find(s => s.claudeSessionId === cid), offered: async () => (await mac.api('GET', '/api/serverlink/talks')).body.talks.some(x => x.id === cid),
    copy: () => { const root = path.join(mac.home, '.claude', 'projects'); return fs.readdirSync(root, { recursive: true }).map(f => path.join(root, String(f))).find(f => f.endsWith(`${cid}.jsonl`)); } };
}
const cutting = end => { const f = q => { if (q.url.endsWith(end)) { q.url = '/coupe'; q.socket.destroy(); } }; // n'arrive jamais au serveur
  porte.prependListener('request', f); return () => porte.removeListener('request', f); };

test('reprendre ici : très long message, codes de terminal écrits en toutes lettres et ligne abîmée arrivent à l’octet près', async () => {
  const t = bornTalk(6, JSON.stringify({ type: 'user', message: { role: 'user', content: 'y'.repeat(9 * 1024 * 1024) } }) + '\n' + JSON.stringify({ type: 'user', message: { role: 'user', content: 'le code \\u001b[0m et \u001b[31m' } }) + '\n{"type":"user","mess\n'), all = fs.readFileSync(t.file);
  const r = await t.take(); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(fs.readFileSync(t.copy()).subarray(0, all.length).equals(all), 'rien ne manque');
});
test('reprendre ici : copie incomplète renommée entre-temps, puis relancée : la conversation entière, jamais un bout', async () => {
  const t = bornTalk(7), all = fs.readFileSync(t.file, 'utf8'); let stop = cutting('/return');
  assert.notEqual((await t.take()).status, 200); stop();
  const half = await t.here(); fs.appendFileSync(t.copy(), '{"type":"custom-title","customTitle":"Autre nom"}\n');
  const r = await t.take(); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.id, half.id);
  assert.ok(fs.readFileSync(t.copy(), 'utf8').startsWith(all));
});
test('reprendre ici : fin coupée, Claude ne démarre pas ici ; suite écrite là-bas entre-temps : ramenée, jamais perdue', async () => {
  const t = bornTalk(8), stop = cutting('/done');
  assert.notEqual((await t.take()).status, 200); stop();
  const half = await t.here(); assert.ok(half.onServer && !half.alive, 'pas lancée ici'); assert.ok(fs.existsSync(t.file));
  fs.appendFileSync(t.file, t.line('Suite écrite là-bas'));
  assert.match((await t.take()).body.error, /avancé/); assert.ok(!(await t.here()).alive);
  const r = await t.take(); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(fs.readFileSync(t.copy(), 'utf8'), /Suite écrite là-bas/);
});
test('reprendre ici : fin faite là-bas mais réponse perdue : relancer suffit', async () => {
  const t = bornTalk(9), stop = cutting('/done');
  assert.notEqual((await t.take()).status, 200); stop();
  const half = await t.here(); assert.equal((await srv.api('POST', `/api/server/work/${half.onServer.id}/done`, {})).status, 200);
  assert.equal((await t.take()).status, 200); await until(async () => { const s = await t.here(); return s.alive && !s.onServer; }, 'reprise ici');
});
test('reprendre ici : verrouillée là-bas après coup, même fermée : rien ne part ; fermée ici : l’original reste proposé', async () => {
  const t = bornTalk(4), stop = cutting('/return');
  assert.notEqual((await t.take()).status, 200); stop();
  const half = await t.here(), work = `/api/server/work/${half.onServer.id}`;
  const far = (await srv.api('POST', '/api/sessions', { cwd: t.far, name: 'Verrou', resume: t.cid })).body;
  assert.equal((await srv.api('POST', `/api/sessions/${far.id}/lock`, { password: 'motdepasse' })).status, 200);
  const refused = async () => { for (const [m, u] of [['GET', `${work}/conversation?id=x&from=0`], ['POST', `${work}/return`], ['POST', `${work}/done`]]) assert.equal((await srv.api(m, u, m === 'POST' ? {} : undefined)).status, 423, u); };
  await refused(); const unlock = await srv.api('POST', `/api/sessions/${far.id}/unlock-remove`, { password: 'motdepasse' }); assert.equal(unlock.status, 200, JSON.stringify(unlock.body));
  assert.equal((await mac.api('DELETE', `/api/sessions/${half.id}`)).status, 200);
  await until(async () => await t.offered() && !t.copy(), 'proposée de nouveau, sans copie incomplète ici');
});
test('reprendre ici : fini là-bas, réponse perdue, puis abandonnée ou fermée ici : la conversation complète reste ici', async () => {
  for (const [n, leave] of [[3, id => mac.api('POST', `/api/serverlink/${id}/forget`)], [2, id => mac.api('DELETE', `/api/sessions/${id}`)]]) {
    const t = bornTalk(n), all = fs.readFileSync(t.file, 'utf8'), stop = cutting('/done');
    assert.notEqual((await t.take()).status, 200); stop();
    const half = await t.here(); assert.equal((await srv.api('POST', `/api/server/work/${half.onServer.id}/done`, {})).status, 200);
    assert.equal((await leave(half.id)).status, 200); await sleep(1500);
    assert.equal(fs.readFileSync(t.copy(), 'utf8'), all); assert.ok((await mac.api('GET', '/api/history')).body.some(h => h.id === t.cid), 'dans l’Historique d’ici');
  }
});
test('reprendre ici : copie locale disparue, ou /clear sans message là-bas : le retour aboutit', async () => {
  const t = bornTalk(1), all = fs.readFileSync(t.file, 'utf8'), stop = cutting('/return');
  assert.notEqual((await t.take()).status, 200); stop(); fs.rmSync(t.copy());
  // /clear : la session a déjà un nouvel identifiant, dont le fichier n'existe pas encore
  const far = (await srv.api('POST', '/api/sessions', { cwd: t.far, name: 'Vidée', resume: t.cid })).body, fresh = '77777777-1111-4111-8111-777777777777', now = async () => (await srv.list()).find(s => s.id === far.id);
  const waiting = await t.here(); assert.equal((await srv.api('POST', `/api/server/work/${waiting.onServer.id}/release`, {})).status, 200);
  const cut = cutting('/return'); await until(async () => (await now()).status !== 'starting', 'lancée là-bas'); await srv.api('POST', '/api/hook', { csm: far.id, event: 'idle', data: { session_id: t.cid } }); assert.notEqual((await t.take()).status, 200); cut();
  assert.equal((await srv.api('POST', '/api/hook', { csm: far.id, event: 'idle', data: { session_id: fresh } })).status, 200); assert.equal((await now()).claudeSessionId, fresh);
  const r = await t.take(); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(fs.readFileSync(t.copy(), 'utf8').startsWith(all));
  await until(async () => !await now(), 'partie de là-bas');
});
test('les autres ordinateurs savent d’où la session a été envoyée', () => {
  const { cleanMeta } = require('../lib/sync');
  assert.equal(cleanMeta({ name: 'x', awayOn: 'Mac' }).awayOn, 'Mac'); assert.equal(cleanMeta({ name: 'x', awayOn: 3 }).awayOn, undefined);
});
