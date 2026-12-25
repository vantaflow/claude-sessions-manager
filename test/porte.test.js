'use strict';
// Porte des sessions du serveur (session-server/porte.js) : code vérifié, billet unique, cookie, relais, routes interdites.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const { WebSocketServer, WebSocket } = require('ws');
const { createPorte, forbidden, COOKIE } = require('../session-server/porte');
const { SCRIPT, PAGE, HEADERS } = require('../session-server/page');

const LOGIN = 'https://sync.exemple.test', APP = 'https://sessions.exemple.test';
const CODE = 'ABCD-EFGH-JKMN-PQRS-TVWX', KEY = Buffer.from(crypto.hkdfSync('sha256', CODE.replaceAll('-', ''), 'csm-auth', 'v2', 32)).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
let dir, kalyxo, sync, porte, port, syncStatus = 200, clock = Date.now(), seen, wss, opts;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'porte-'));
  kalyxo = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { if (req.url === '/abime') return req.socket.end('HTTP/1.1 099 x\r\nContent-Length: 0\r\n\r\n'); seen = { url: req.url, headers: req.headers, body: b }; res.writeHead(200, { 'Set-Cookie': 'x=1', 'X-Kalyxo': 'oui' }); res.end('bonjour'); }); });
  wss = new WebSocketServer({ server: kalyxo });
  wss.on('connection', (ws, req) => { seen = { headers: req.headers }; ws.on('message', m => ws.send('echo ' + m)); });
  sync = http.createServer((req, res) => { res.writeHead(req.headers.authorization === `Bearer ${KEY}` ? syncStatus : 401); res.end('{}'); });
  const [kp, sp] = [await listen(kalyxo), await listen(sync)];
  fs.writeFileSync(path.join(dir, 'cles'), sha(KEY) + '\n');
  opts = { loginUrl: LOGIN, appUrl: APP, checkUrl: `http://127.0.0.1:${sp}/memory/status`, keysFile: path.join(dir, 'cles'), stateFile: path.join(dir, 'acces.json'), upstreamHost: '127.0.0.1', upstreamPort: kp, now: () => clock };
  porte = createPorte(opts); port = await listen(porte);
});
after(() => { wss.close(); for (const s of [porte, kalyxo, sync]) { s.closeAllConnections(); s.close(); } fs.rmSync(dir, { recursive: true, force: true }); });

const ask = (host, method, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: new URL(host).host, ...headers } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); });
  r.on('error', reject); r.end(body);
});
const post = (action, key = KEY, ip = '192.0.2.1', extra = {}) => ask(LOGIN, 'POST', '/serveur/' + action, { headers: { origin: LOGIN, 'x-real-ip': ip }, body: JSON.stringify({ key, ...extra }) });
const enter = async extra => { const r = await post('entrer', KEY, '192.0.2.1', extra); const u = new URL(JSON.parse(r.body).url); const e = await ask(APP, 'GET', u.pathname + u.search); return { u, e, cookie: e.headers['set-cookie'][0].split(';')[0] }; };

test('la page tire du code la même clé que l’application, et ne laisse passer que son script', async () => {
  const box = vm.createContext({ TextEncoder, Uint8Array, crypto: crypto.webcrypto, document: { getElementById: () => ({ addEventListener() { } }) } });
  vm.runInContext(SCRIPT, box);
  assert.equal(await vm.runInContext(`accessKey(normalize('${CODE.toLowerCase()}'))`, box), KEY);
  assert.ok(PAGE.includes(SCRIPT) && HEADERS['Content-Security-Policy'].includes("default-src 'none'"));
});
test('sans entrée : rien de Kalyxo n’est visible', async () => {
  const r = await ask(APP, 'GET', '/');
  assert.equal(r.status, 302); assert.equal(r.headers.location, LOGIN + '/compte?vers=%2F');
  for (const p of ['/app.js', '/api/sessions']) assert.equal((await ask(APP, 'GET', p)).status, 401);
  assert.equal((await ask('https://autre.test', 'GET', '/')).status, 421);
});
test('mauvais code, autre site, code retiré, synchro en panne : refusés', async () => {
  assert.equal((await post('entrer', 'a'.repeat(64), '192.0.2.2')).status, 403);
  assert.equal((await ask(LOGIN, 'POST', '/serveur/entrer', { headers: { origin: 'https://pirate.test' }, body: JSON.stringify({ key: KEY }) })).status, 403);
  syncStatus = 401; assert.equal((await post('entrer', KEY, '192.0.2.3')).status, 403);
  syncStatus = 500; assert.equal((await post('entrer', KEY, '192.0.2.4')).status, 503);
  syncStatus = 200;
});
test('dix essais ratés : bloqué 15 minutes, même lancés ensemble', async () => {
  const rs = await Promise.all(Array.from({ length: 14 }, () => post('entrer', 'b'.repeat(64), '192.0.2.9')));
  assert.equal(rs.filter(r => r.status === 403).length, 10);
  assert.equal((await post('entrer', KEY, '192.0.2.9')).status, 429);
  clock += 16 * 60e3; assert.equal((await post('entrer', KEY, '192.0.2.9')).status, 200);
});
test('entrée : billet à usage unique, cookie protégé, Kalyxo relayé sans rien apprendre', async () => {
  const { u, e, cookie } = await enter();
  assert.match(e.headers['set-cookie'][0], /Secure; HttpOnly; SameSite=Lax$/);
  assert.equal((await ask(APP, 'GET', u.pathname + u.search)).headers.location, LOGIN + '/compte?vers=%2F', 'billet déjà utilisé');
  const r = await ask(APP, 'POST', '/api/sessions', { headers: { cookie, origin: APP, 'x-csm-token': 't', 'x-csm-remote': 'moi' }, body: '{"a":1}' });
  assert.equal(r.status, 200); assert.equal(r.body, 'bonjour'); assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(seen.body, '{"a":1}'); assert.equal(seen.headers.host, '127.0.0.1:7890'); assert.equal(seen.headers['x-csm-token'], 't');
  for (const k of ['cookie', 'origin', 'x-csm-remote', 'x-real-ip']) assert.equal(seen.headers[k], undefined, k);
  assert.equal((await ask(APP, 'POST', '/api/sessions', { headers: { cookie, origin: 'https://pirate.test' } })).status, 403);
  assert.ok(!fs.readFileSync(opts.stateFile, 'utf8').includes(cookie.slice(COOKIE.length + 1)), 'cookie jamais écrit en clair');
});
test('la synchro, l’effacement et l’arrêt restent impossibles', async () => {
  const { cookie } = await enter();
  assert.equal((await ask(APP, 'POST', '/api/sync/code', { headers: { cookie, origin: APP } })).status, 403);
  for (const [m, p] of [['POST', '/api/shutdown'], ['GET', '/api/wipe/plan'], ['POST', '//api//sync/code'], ['POST', '/API/sync/rotate'], ['POST', '/api/%73ync/code'], ['POST', '/api/remote/web'], ['POST', '/api/transfer/import'], ['POST', '/%']]) assert.ok(forbidden(m, p), p);
  for (const [m, p] of [['GET', '/api/sync'], ['POST', '/api/sessions'], ['POST', '/api/synchrone']]) assert.ok(!forbidden(m, p), p);
});
test('service worker refusé, réponse illisible de Kalyxo sans arrêter la porte', async () => {
  const { cookie } = await enter();
  assert.equal((await ask(APP, 'GET', '/sw.js', { headers: { cookie, 'service-worker': 'script' } })).status, 403);
  assert.equal((await ask(APP, 'GET', '/abime', { headers: { cookie } })).status, 502);
  assert.equal((await ask(APP, 'GET', '/', { headers: { cookie } })).status, 200);
});
test('IPv6 : tout le /64 compte pour une adresse, sans bloquer le voisin', async () => {
  for (let i = 1; i <= 10; i++) await post('entrer', 'c'.repeat(64), i % 2 ? `2001:db8::${i}:1` : `2001:0db8:0:0:${i}::1`);
  assert.equal((await post('entrer', KEY, '2001:db8::ffff')).status, 429);
  assert.equal((await post('entrer', KEY, '2001:db8:0:1::1')).status, 200);
});
test('Kalyxo hébergé : le code de synchro n’y entre pas, même écrit dans le fichier', () => {
  const run = `const m=require('./lib/settings');const R=[];const x={DATA:process.argv[1],route:(a,b,f)=>R.push([a,String(b),f]),json:(r,c,v)=>console.log(JSON.stringify([c,v.syncCode,v.theme])),readBody:async q=>q.b,sessions:new Map(),publicView(){},persist(){},broadcast(){},on(){}};
m(x);const f=(M)=>R.find(z=>z[0]===M&&z[1].endsWith('settings$/'))[2];(async()=>{await f('GET')({req:{headers:{}},res:{}});await f('PUT')({req:{headers:{},b:{syncCode:'X'}},res:{}});await f('PUT')({req:{headers:{},b:{theme:'dark'}},res:{}});process.exit(0)})()`;
  const go = CSM_SERVER => { const d = fs.mkdtempSync(path.join(dir, 's-')); fs.writeFileSync(path.join(d, 'settings.json'), '{"syncCode":"SECRET"}'); return spawnSync(process.execPath, ['-e', run, d], { cwd: path.join(__dirname, '..'), env: { ...process.env, CSM_SERVER }, encoding: 'utf8' }); };
  const on = go('1'), off = go('');
  const [read, refused, changed] = on.stdout.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(read.slice(0, 2), [200, ''], on.stderr); assert.equal(refused[0], 403); assert.deepEqual(changed, [200, '', 'dark']);
  assert.equal(JSON.parse(off.stdout.split('\n')[0])[1], 'SECRET', off.stderr);
});
test('dossiers du serveur : liste et création dans les projets, jamais en dehors', () => {
  const home = fs.mkdtempSync(path.join(dir, 'h-'));
  fs.mkdirSync(path.join(home, 'secret')); fs.mkdirSync(path.join(home, 'projets')); fs.symlinkSync(home, path.join(home, 'projets', 'lien'), 'junction');
  const run = `const os=require('os');os.homedir=()=>process.argv[1];const R={};require('./lib/serverfolders')({route:(m,b,f)=>R[m]=f,json:(r,c,v)=>console.log(JSON.stringify([c,v.dir?require('path').basename(v.dir):v.error,v.folders])),readBody:async q=>q});
(async()=>{const g=d=>R.GET({url:new URL('http://x/?dir='+encodeURIComponent(d))});await R.POST({req:{name:'Mon site'}});await R.POST({req:{name:'../dehors'}});await g('..');await g('lien/secret');await g('/etc');await g('Mon site');await g('')})()`;
  const r = spawnSync(process.execPath, ['-e', run, home], { cwd: path.join(__dirname, '..'), env: { ...process.env, CSM_SERVER: '1' }, encoding: 'utf8' });
  assert.deepEqual(r.stdout.trim().split('\n').map(l => JSON.parse(l).slice(0, 2)), [[200, 'Mon site'], [400, 'nom de dossier invalide'], [200, 'projets'], [200, 'projets'], [200, 'projets'], [200, 'Mon site'], [200, 'projets']], r.stderr);
});
test('Mes fichiers : liste, téléchargement, retrait, jamais hors du dossier ; retour au bon lien après le code', async () => {
  const D = require('../lib/serverdrive'), root = path.join(dir, 'fichiers'), out = path.join(dir, 'secret.txt'); fs.mkdirSync(path.join(root, 'Été 1'), { recursive: true });
  fs.writeFileSync(out, 'secret'); fs.writeFileSync(path.join(root, 'Été 1', 'a b.shortcut'), 'x'); fs.symlinkSync(dir, path.join(root, 'lien'), 'junction');
  const srv = http.createServer((q, r) => { D.handle(q, r, new URL(q.url, 'http://x').pathname, async x => { let b = ''; for await (const c of x) b += c; return JSON.parse(b); }, root).then(ok => { if (!ok) r.writeHead(418).end(); }); }), p = await listen(srv), get = (u, o) => fetch(`http://127.0.0.1:${p}${u}`, o);
  const l = await (await get('/fichiers/liste')).json(); assert.deepEqual(l.map(f => f.path), ['Été 1/a b.shortcut']);
  const r = await get(l[0].url); assert.equal(await r.text(), 'x'); assert.match(r.headers.get('content-disposition'), /^attachment; filename="Ete 1|^attachment; filename="a b\.shortcut"/); assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  for (const u of ['..%2Fsecret.txt', '%2e%2e%2fsecret.txt', 'lien/secret.txt', '.corbeille/x', 'absent', '%']) assert.equal((await get('/fichiers/d/' + u)).status, 404, u);
  const direct = await (await get('/fichiers/lien', { method: 'POST', body: JSON.stringify({ path: l[0].path }) })).json(); assert.match(direct.url, /^\/partage\/[0-9a-f]{48}$/);
  assert.equal(await (await get(direct.url)).text(), 'x'); assert.equal((await get('/partage/' + '0'.repeat(48))).status, 404); assert.ok(!fs.readFileSync(path.join(root, '.liens.json'), 'utf8').includes(direct.url.slice(9)));
  assert.equal((await get('/fichiers/lien', { method: 'POST', body: JSON.stringify({ path: '../secret.txt' }) })).status, 404);
  assert.equal((await ask(APP, 'GET', direct.url)).status, 200, 'la porte laisse passer un lien direct'); for (const u of [direct.url + '/x', direct.url + '?a', '/partage/abc', '/partage/../api/sessions']) assert.equal((await ask(APP, 'GET', u)).status, 401, u);
  assert.equal((await get('/fichiers/retirer', { method: 'POST', body: JSON.stringify({ path: '../secret.txt' }) })).status, 404);
  assert.equal((await get('/fichiers/retirer', { method: 'POST', body: JSON.stringify({ path: l[0].path }) })).status, 200); assert.deepEqual(await (await get('/fichiers/liste')).json(), []); assert.equal((await get(direct.url)).status, 404, 'fichier retiré');
  assert.equal((await get('/autre')).status, 418); assert.ok(D.PAGE.includes(D.SCRIPT)); srv.closeAllConnections(); srv.close();
  const back = await ask(APP, 'GET', l[0].url); assert.equal(back.headers.location, `${LOGIN}/compte?vers=${encodeURIComponent(l[0].url)}`);
  const go = async next => { const u = new URL(JSON.parse((await post('entrer', KEY, '192.0.2.1', { next })).body).url); return (await ask(APP, 'GET', u.pathname + u.search)).headers.location; };
  assert.equal(await go(l[0].url), l[0].url); for (const bad of ['//pirate.test', 'https://pirate.test', '/fichiers/../api', '/fichiers/d//pirate']) assert.equal(await go(bad), '/', bad);
});
test('texte en cours de saisie : les réponses automatiques du terminal n’en sont pas (la file partait avec 10 min de retard)', () => {
  const { draftAfter } = require('../lib/draft'), E = '\x1b';
  for (const d of [`${E}[?1;2c`, `${E}[>0;276;0c`, `${E}]11;rgb:fafa/fafa/f9f9${E}\\`, `${E}]10;rgb:1b1b/1b1b/1d1d\x07`, `${E}[I`, `${E}[?2026;2$y`, `${E}P>|xterm.js(6.0.0)${E}\\`, `${E}[<35;10;20M`, `${E}[A`, `${E}OA`]) assert.equal(draftAfter(0, d), 0, JSON.stringify(d));
  assert.equal(draftAfter(0, 'bonjour'), 7); assert.equal(draftAfter(7, '\x7f'), 6); assert.equal(draftAfter(6, '\r'), 0); assert.equal(draftAfter(0, `${E}[200~salut${E}[201~`), 5); assert.equal(draftAfter(2, `${E}]11;rgb:0/0/0\x07abc`), 5);
});
const socket = (cookie, origin = APP) => new Promise(resolve => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=x`, { headers: { host: new URL(APP).host, cookie }, origin });
  ws.on('open', () => resolve(ws)); ws.on('error', () => resolve(null));
});
test('temps réel : ouvert avec le cookie seulement, coupé par « Fermer tous les accès »', async () => {
  const { cookie } = await enter();
  assert.equal(await socket(''), null); assert.equal(await socket(cookie, 'https://pirate.test'), null);
  const ws = await socket(cookie);
  ws.send('salut'); assert.equal(String(await new Promise(r => ws.once('message', r))), 'echo salut');
  assert.equal(seen.headers.cookie, undefined);
  const closed = new Promise(r => ws.once('close', r));
  assert.equal((await post('fermer')).status, 200); await closed;
  assert.equal((await ask(APP, 'GET', '/api/sessions', { headers: { cookie } })).status, 401);
});
test('durée : 12 heures, ou 30 jours si demandé, gardée après un redémarrage', async () => {
  const short = (await enter()).cookie, long = await enter({ remember: true });
  assert.match(long.e.headers['set-cookie'][0], /Max-Age=2592000/);
  clock += 13 * 3600e3;
  const state = async c => (await ask(APP, 'GET', '/api/sessions', { headers: { cookie: c } })).status;
  assert.equal(await state(short), 401); assert.equal(await state(long.cookie), 200);
  const again = createPorte(opts), keep = port; port = await listen(again);
  assert.equal(await state(long.cookie), 200); clock += 31 * 86400e3; assert.equal(await state(long.cookie), 401);
  again.closeAllConnections(); again.close(); port = keep;
});
test('adresses : entrée aussi par la synchro pour les applications, ancienne adresse des sessions renvoyée', async () => {
  const SYNC = 'https://synchro.exemple.test', OLD = 'https://ancien.exemple.test', first = port;
  const p2 = createPorte({ ...opts, loginAlso: SYNC, appOld: OLD, stateFile: path.join(dir, 'acces2.json') });
  port = await listen(p2);
  try {
    const go = (host, origin) => ask(host, 'POST', '/serveur/entrer', { headers: { origin, 'x-real-ip': '192.0.2.77' }, body: JSON.stringify({ key: KEY }) });
    assert.equal(JSON.parse((await ask(SYNC, 'GET', '/serveur/info')).body).app, APP);
    assert.ok(JSON.parse((await go(SYNC, SYNC)).body).url.startsWith(APP + '/__porte?')); assert.equal((await go(LOGIN, LOGIN)).status, 200);
    assert.equal((await go(LOGIN, SYNC)).status, 403); assert.equal((await go(SYNC, OLD)).status, 403);
    const r = await ask(OLD, 'GET', '/partage/' + 'a'.repeat(48)); assert.equal(r.status, 301); assert.equal(r.headers.location, APP + '/partage/' + 'a'.repeat(48));
    for (const bad of ['//pirate.test/', 'http://pirate.test/']) assert.ok(!String((await ask(OLD, 'GET', bad)).headers.location || '').includes('//pirate'));
    assert.equal((await ask(OLD, 'POST', '/api/sessions')).status, 421);
  } finally { p2.closeAllConnections(); p2.close(); port = first; }
});
