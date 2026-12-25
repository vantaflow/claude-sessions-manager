'use strict';
// Essai de bout en bout de la mémoire centrale (chantier « mémoire IA centralisée », S-04, critère 1) : le vrai Worker de
// synchro (wrangler dev, D1 et Durable Objects locaux), le vrai service mémoire (memory-server/server.js, vecteurs
// factices) et deux CSM (server.js) avec chacun son dossier de données : « PC » et « Mac », même code de synchro,
// consentement donné sur les deux, option du compte activée comme depuis Mon compte.
// Le PC écrit une fiche (session avec le faux claude, analyse par le faux Haiku) ; le Mac doit la trouver avec
// chercher, details et chronologie en moins d'une minute après son écriture, par le serveur (compteurs : résultats
// servis par le serveur dans l'app, requêtes vues par le service mémoire), sans index local par le sens.
// Hors de npm test (wrangler, plusieurs processus) : npm run test:memory-e2e. Valeurs factices seulement.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const WebSocket = require('ws');
const { authKey, encodeCode } = require('../lib/sync');

const ROOT = path.join(__dirname, '..');
const SW = path.join(ROOT, 'sync-worker');
const W = path.join(SW, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-mem-e2e-'));
const base = 21000 + Math.floor(Math.random() * 3000);
const WPORT = base, MPORT = base + 100, U = `http://127.0.0.1:${WPORT}`, MEM = `http://127.0.0.1:${MPORT}`;
const MEM_SECRET = 'secret-factice-memoire-e2e-0123456789abcdef'; // jamais un vrai secret
const KEY = crypto.randomBytes(16).toString('hex'); // code de synchro factice de l'essai
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
// Environnement des processus lancés (revue sécurité S-04) : liste blanche, jamais un jeton, un secret, une clé ou un PAT
// de la machine qui lance l'essai (wrangler, service mémoire et CSM n'en ont pas besoin). Chacun est lancé dans son
// groupe de processus (detached) et arrêté avec lui (kill(-pid)) : aucun workerd ne reste après l'essai.
const ENV_KEEP = /^(PATH|HOME|TMPDIR|TMP|TEMP|USER|LOGNAME|SHELL|LANG|LC_[A-Z_]+|TERM|NODE_[A-Z0-9_]+|CSM_SEMANTIC_FAKE)$/;
const ENV_DENY = /TOKEN|SECRET|KEY|(^|_)PAT($|_)|PASSWORD|CREDENTIAL|AUTH/i; // PAT : mot entier (pas PATH)
function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (ENV_KEEP.test(k) && !ENV_DENY.test(k)) env[k] = v;
  return { ...env, ...extra };
}
const memLog = [], devLog = [];

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(250); }
  throw new Error(`délai dépassé : ${what} (${last instanceof Error ? last.message : JSON.stringify(last)})`);
}
function track(p, log) {
  procs.push(p);
  p.on('error', () => { });
  for (const st of [p.stdout, p.stderr]) st?.on('data', d => log?.push(String(d)));
  return p;
}

// ---------------------------------------------------------------- une instance de CSM (dossier de données à part)
function csm(name, port) {
  const dir = path.join(TMP, name), HOME = path.join(dir, 'home'), DATA = path.join(dir, 'data'), WORK = path.join(dir, 'work');
  for (const d of [HOME, DATA, WORK, path.join(dir, 'mem')]) fs.mkdirSync(d, { recursive: true });
  const env = cleanEnv({
    CSM_PORT: String(port), CSM_DATA: DATA, CSM_SECRETS_FILE_ONLY: '1', HOME, USERPROFILE: HOME,
    CSM_SYNC_INTERVAL: '1000', CSM_SYNC_DELAY: '300', CSM_SYNC_NET_WAIT_MS: '100', CSM_MEM_DB: path.join(dir, 'mem', 'claude-mem.db'), CSM_NO_PLUGIN_INSTALL: '1', CSM_NO_RTK: '1',
    CSM_SEMANTIC_FAKE: '1', CSM_TOKENOPT_DELAY: '86400000', CSM_DEFAULT_SYNC_SERVER: 'http://127.0.0.1:9', CSM_SLEEP_PRESSURE: '0', CSM_SLEEP_RESTORE: '0', CSM_SYS_LANG: 'fr',
    CSM_GITHUB_API: `http://127.0.0.1:${port + 3}`, CSM_NO_GH_TOKEN: '1', CSM_AZDO_BASE: `http://127.0.0.1:${port + 7}`, CSM_SONAR_FAKE: path.join(dir, 'sonar-fake.json'),
    CSM_MEMAI_IDLE: '400', CSM_MEMAI_END_DELAY: '200', CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"`,
  });
  const me = { name, port, DATA, WORK, token: '' };
  me.req = (method, p, body) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `127.0.0.1:${port}`, 'X-CSM-Token': me.token, 'Content-Type': 'application/json' } }, res => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { } resolve({ status: res.statusCode, body: j, text: b }); });
    });
    r.on('error', e => reject(new Error(`${name} ${method} ${p} : ${e.message}`)));
    if (data) r.write(data); r.end();
  });
  me.api = async (m, p, b) => { const r = await me.req(m, p, b); if (r.status >= 400) throw new Error(`${name} ${m} ${p} → ${r.status} ${r.text}`); return r.body; };
  me.start = async () => {
    me.proc = track(spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: 'ignore', detached: true }));
    await waitFor(async () => (await me.req('GET', '/')).status === 200, 20000, name + ' démarré');
    me.token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
  };
  me.talk = async (id, ...msgs) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${me.token}`, { headers: { Host: `127.0.0.1:${port}` } });
    let out = '';
    ws.on('message', raw => { const m = JSON.parse(raw); if ((m.t === 'out' || m.t === 'replay') && m.id === id) out += m.d; });
    await new Promise(r => ws.on('open', r));
    for (const m of msgs) { ws.send(JSON.stringify({ t: 'input', id, d: m + '\r' })); await waitFor(() => out.includes('echo: ' + m), 15000, 'réponse ' + m); }
    ws.close();
  };
  return me;
}
const PC = csm('pc', base + 200), MAC = csm('mac', base + 300);
const memCount = re => memLog.join('').split('\n').filter(l => re.test(l)).length;

before(async () => {
  // service mémoire (127.0.0.1, vecteurs factices)
  track(spawn(process.execPath, [path.join(ROOT, 'memory-server', 'server.js')], { env: cleanEnv({ MEMORY_PORT: String(MPORT), MEMORY_DATA: path.join(TMP, 'memoire'), MEMORY_SECRET: MEM_SECRET, CSM_SEMANTIC_FAKE: '1' }), stdio: ['ignore', 'pipe', 'pipe'], detached: true }), memLog);
  await waitFor(async () => (await fetch(MEM + '/health')).ok, 15000, 'service mémoire');
  // Worker de synchro (schéma appliqué à la D1 locale)
  const STATE = path.join(TMP, 'worker');
  const wenv = cleanEnv({ WRANGLER_SEND_METRICS: 'false' });
  execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', STATE, '--file', 'schema.sql'], { cwd: SW, stdio: 'ignore', env: wenv });
  const vars = ['STORE:do', 'GDRIVE_CLIENT_ID:', `MEMORY_URL:${MEM}`, `MEMORY_SECRET:${MEM_SECRET}`, 'HUB_SPACES:*'];
  track(spawn(process.execPath, [W, 'dev', '--local', '--port', String(WPORT), '--ip', '127.0.0.1', '--persist-to', STATE, ...vars.flatMap(v => ['--var', v]), '--show-interactive-dev-session=false'], { cwd: SW, stdio: ['ignore', 'pipe', 'pipe'], env: wenv, detached: true }), devLog);
  await waitFor(async () => (await fetch(U + '/health')).ok, 90000, 'wrangler dev');
  // espace du compte, puis mémoire commune activée depuis l'app du PC
  const auth = authKey(KEY);
  const sp = await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: crypto.createHash('sha256').update(auth).digest('hex') }) });
  assert.equal(sp.status, 200, 'espace créé');
  await PC.start(); await MAC.start();
  for (const [m, name] of [[PC, 'PC'], [MAC, 'Mac']]) await m.api('PUT', '/api/settings', { syncCode: encodeCode(U, KEY), syncMachine: name, syncSessionMemory: true, memoryServer: true });
  await PC.api('POST', '/api/sync/memory-account'); // la case cochée dans l'app active l'option du compte
  const st = await fetch(U + '/memory/status', { headers: { authorization: 'Bearer ' + auth } });
  assert.equal((await st.json()).on, true, 'option du compte activée');
});

// groupe de processus encore vivant (kill(-pid, 0) : ESRCH quand il n'en reste aucun)
const alive = pid => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
after(async () => {
  // groupe entier (wrangler et ses workerd, service, CSM et leurs enfants), SIGTERM puis SIGKILL
  for (const p of procs.reverse()) { try { process.kill(-p.pid, 'SIGTERM'); } catch { } }
  const end = Date.now() + 3000;
  while (Date.now() < end && procs.some(p => alive(p.pid))) await sleep(100);
  for (const p of procs) if (alive(p.pid)) { try { process.kill(-p.pid, 'SIGKILL'); } catch { } }
  await sleep(300);
  const left = procs.filter(p => alive(p.pid)).map(p => p.pid);
  // aucun processus ne doit rester (ni dans les groupes lancés, ni ailleurs avec le dossier de l'essai)
  let stray = '';
  try { stray = execFileSync('pgrep', ['-f', TMP], { encoding: 'utf8' }).trim(); } catch { /* code 1 : aucun */ }
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { }
  assert.deepEqual(left, [], 'groupes de processus encore vivants');
  assert.equal(stray, '', 'processus restés avec le dossier de l’essai');
});

test('environnement des processus lancés : liste blanche, jamais de jeton, secret, clé ni PAT', () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { GITHUB_TOKEN: 'factice', CLOUDFLARE_API_TOKEN: 'factice', AZURE_DEVOPS_EXT_PAT: 'factice', AWS_SECRET_ACCESS_KEY: 'factice', NODE_AUTH_TOKEN: 'factice', OPENAI_API_KEY: 'factice', CLAUDECODE: '1', NODE_OPTIONS: '--no-warnings' });
    const env = cleanEnv({ MEMORY_SECRET: 'secret-factice' });
    for (const k of ['GITHUB_TOKEN', 'CLOUDFLARE_API_TOKEN', 'AZURE_DEVOPS_EXT_PAT', 'AWS_SECRET_ACCESS_KEY', 'NODE_AUTH_TOKEN', 'OPENAI_API_KEY', 'CLAUDECODE']) assert.equal(env[k], undefined, k);
    assert.equal(env.PATH, process.env.PATH, 'PATH gardé');
    assert.equal(env.HOME, process.env.HOME);
    assert.equal(env.NODE_OPTIONS, '--no-warnings');
    assert.equal(env.MEMORY_SECRET, 'secret-factice', 'valeurs de l’essai ajoutées');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test('mémoire centrale de bout en bout : fiche écrite sur le PC trouvée sur le Mac en moins d’une minute, par le serveur, sans index par le sens', { timeout: 240000 }, async (t) => {
  // les deux machines : consentement + option du compte lus, recherche centrale active
  for (const m of [PC, MAC]) await waitFor(async () => (await m.api('GET', '/api/sync')).memoryServer?.state === 'on', 30000, m.name + ' : envoi actif');
  await waitFor(async () => (await MAC.api('GET', '/api/memory/ai/status')).central?.active, 30000, 'Mac : recherche centrale active');

  // le PC écrit une fiche (session, deux échanges, analyse du faux Haiku)
  const word = 'quasarix' + crypto.randomBytes(3).toString('hex');
  const S = await PC.api('POST', '/api/sessions', { cwd: PC.WORK, name: 'Session e2e du PC' });
  const s = await waitFor(async () => { const x = (await PC.api('GET', '/api/sessions')).find(y => y.id === S.id); return x?.status === 'idle' && x.claudeSessionId ? x : null; }, 20000, 'session du PC prête');
  await PC.talk(S.id, `${word} choisir le port`, 'puis le documenter');
  const file = path.join(PC.DATA, 'memory', 'ai', s.claudeSessionId + '.json');
  const fiche = await waitFor(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')), 30000, 'fiche écrite sur le PC');
  const written = fiche.updated;
  t.diagnostic(`fiche ${fiche.id} écrite sur le PC à ${new Date(written).toISOString()} : « ${fiche.summary.title} »`);

  // le Mac la cherche : chercher (route des outils MCP), jusqu'à la trouver
  const before0 = (await MAC.api('GET', '/api/memory/ai/status')).central, memSearch0 = memCount(/\[mémoire\] POST search /);
  // trouvée par le serveur : dans les résultats, et aucun résultat ajouté depuis les fiches d'ici (lastFrom.local = 0 ;
  // la copie chiffrée ob- peut arriver sur le Mac en même temps, elle ne compte pas)
  let hit = null, tries = 0, localCopy = false, from = null;
  await waitFor(async () => {
    tries++;
    const hits = await MAC.api('GET', '/api/memory/ai/search?q=' + encodeURIComponent(word));
    from = (await MAC.api('GET', '/api/memory/ai/status')).central;
    hit = hits.find(h => h.id === fiche.id || h.id.startsWith(fiche.id + ':')) || null;
    if (hit) localCopy = fs.existsSync(path.join(MAC.DATA, 'memory', 'ai', fiche.id + '.json'));
    return hit && from.last === 'server' && from.lastFrom.local === 0 ? hit : null;
  }, 60000, 'fiche du PC trouvée sur le Mac par le serveur');
  const found = Date.now(), delay = found - written;
  const st1 = (await MAC.api('GET', '/api/memory/ai/status')).central;
  t.diagnostic(`trouvée sur le Mac ${delay} ms après l'écriture (${tries} recherche(s)) ; copie ob- déjà là : ${localCopy ? 'oui' : 'non'}`);
  t.diagnostic(`compteurs Mac : servies par le serveur ${before0.served} → ${st1.served}, repli local ${before0.fallback} → ${st1.fallback}, dernière source « ${st1.last} », résultats de la recherche qui l'a trouvée : ${from.lastFrom.server} du serveur, ${from.lastFrom.local} d'ici`);
  t.diagnostic(`service mémoire : recherches reçues ${memSearch0} → ${memCount(/\[mémoire\] POST search /)}`);
  assert.ok(delay < 60000, `trouvée en ${delay} ms`);
  assert.equal(st1.last, 'server', 'dernière recherche servie par le serveur');
  assert.equal(from.lastFrom.local, 0, 'aucun résultat venu des fiches d’ici');
  assert.ok(st1.served > before0.served, 'compteur « servies par le serveur » augmenté');
  assert.ok(memCount(/\[mémoire\] POST search /) > memSearch0, 'recherche vue par le service mémoire');
  assert.equal(hit.sessionName, 'Session e2e du PC', 'nom de la session');

  // details et chronologie, par le serveur
  const reads0 = memCount(/\[mémoire\] GET (items|timeline) [\w-]{6}/), served0 = st1.served;
  const d = await MAC.api('GET', `/api/memory/ai/item/${fiche.id}`);
  assert.match(d.text, new RegExp('^# ' + fiche.summary.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const c = await MAC.api('GET', `/api/memory/ai/timeline/${fiche.id}`);
  assert.match(c.text, /Choix fait/, 'observation dans la chronologie');
  const st2 = (await MAC.api('GET', '/api/memory/ai/status')).central;
  t.diagnostic(`details et chronologie : servies ${served0} → ${st2.served}, lectures vues par le service ${reads0} → ${memCount(/\[mémoire\] GET (items|timeline) [\w-]{6}/)}, dernière source « ${st2.last} »`);
  assert.equal(st2.last, 'server');
  assert.equal(st2.served, served0 + 2, 'details et chronologie servis par le serveur');
  assert.ok(memCount(/\[mémoire\] GET (items|timeline) [\w-]{6}/) >= reads0 + 2, 'lectures vues par le service mémoire');
  assert.ok((Date.now() - written) < 60000, 'chercher, details et chronologie en moins d’une minute après l’écriture');

  // aucun index local par le sens sur le Mac (ni modèle)
  const sem = (await MAC.api('GET', '/api/memory/ai/status')).semantic;
  const SEM = path.join(MAC.DATA, 'memory', 'semantic');
  const files = fs.existsSync(SEM) ? fs.readdirSync(SEM) : [];
  t.diagnostic(`Mac, recherche par le sens : en pause ${sem.paused}, état « ${sem.state} », fichiers ${JSON.stringify(files)}`);
  assert.equal(sem.paused, true, 'en pause');
  assert.ok(!files.includes('index.json') && !files.includes('index.bin'), 'aucun index');
  assert.ok(!files.some(f => /^model|tokenizer|vocab/.test(f)), 'aucun modèle');
  assert.doesNotMatch(memLog.join(''), new RegExp(word), 'termes absents du journal du service');
  assert.doesNotMatch(devLog.join(''), new RegExp(word), 'termes absents du journal du Worker');
});

test('Savoir en ligne : dossier coché sur le Mac, trouvé et lu depuis le PC, puis retiré du serveur ; mot interdit gardé', { timeout: 120000 }, async () => {
  const docs = path.join(TMP, 'mac', 'home', 'Documents', 'Notes'), word = 'vidangeur' + crypto.randomBytes(3).toString('hex');
  fs.mkdirSync(docs, { recursive: true }); fs.writeFileSync(path.join(docs, 'garage.md'), `# Scooter\nLe ${word} passe en mars.\n`); fs.writeFileSync(path.join(docs, 'prive.md'), `${word} et Société Ébène\n`);
  const find = async m => (await m.api('GET', '/api/hub/search?src=file&full=1&q=' + word)).filter(h => h.source === 'file');
  const hub = await waitFor(async () => { const h = await MAC.api('GET', '/api/hub'); return h.online.offered && h; }, 30000, 'Savoir en ligne proposé');
  assert.equal(hub.online.host, `127.0.0.1:${WPORT}`);
  const p = (await MAC.api('POST', '/api/hub/folders/check', { path: docs })).path;
  await MAC.api('POST', '/api/hub/folders/add', { path: p }); await waitFor(async () => (await find(MAC)).length === 2, 15000, 'lu sur le Mac');
  await sleep(1500); assert.deepEqual(await find(PC), [], 'pas coché : rien ne part');
  await MAC.api('POST', '/api/hub/folders/never', { words: ['societe ebene'] });
  await MAC.api('POST', '/api/hub/folders/online', { path: p, on: true });
  const [h] = await waitFor(async () => { const l = await find(PC); return l.length && l; }, 30000, 'trouvé depuis le PC');
  assert.equal((await find(PC)).length, 1, 'document au mot interdit resté sur le Mac'); assert.deepEqual([h.online, h.machine, h.project], [true, 'Mac', 'Notes']); assert.match(h.text, /passe en mars/);
  assert.match((await PC.api('GET', '/api/hub/item/' + h.id)).text, /Scooter[^]*passe en mars/);
  assert.equal((await find(MAC)).filter(x => x.online).length, 0, 'pas en double sur le Mac');
  const v = (await MAC.api('GET', '/api/hub')).online; assert.deepEqual([v.docs, v.kept], [1, 1]);
  await MAC.api('POST', '/api/hub/folders/online', { path: p, on: false });
  await waitFor(async () => !(await find(PC)).length, 30000, 'retiré du serveur'); assert.equal((await find(MAC)).length, 2, 'toujours là sur le Mac');
});
