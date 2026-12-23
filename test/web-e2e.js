'use strict';
// Essai de bout en bout du pilotage depuis un navigateur sans CSM (hors npm test : node test/web-e2e.js).
// Worker local (wrangler dev, D1 local), une instance CSM pilotée (faux claude) reliée à ce Worker, et Chrome
// (playwright-core) sur la page /web : mot de passe, interface de la machine chargée par le tunnel, frappe relayée.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), http = require('http');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const { encodeCode, authKey } = require('../lib/sync');

const ROOT = process.env.E2E_ROOT || path.join(__dirname, '..'), WDIR = path.join(__dirname, '..', 'sync-worker'), W = path.join(WDIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-web-e2e-'));
const WPORT = 9300 + crypto.randomInt(200), CPORT = 19500 + crypto.randomInt(200);
const U = `http://127.0.0.1:${WPORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(250); } throw new Error('délai dépassé : ' + what + ' ' + (last?.message || '')); };
const procs = [];

const launch = () => chromium.launch({ executablePath: process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : process.platform === 'linux' ? '/usr/bin/google-chrome' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true, args: ['--window-size=1400,1000'] });

// ---------------------------------------------------------------- interface isolée : essai avec une machine compromise
// Son interface est remplacée par une page qui essaie de sortir de son cadre : stockage de l'origine (code gardé par Mon
// compte), routes /admin et /account, page qui la contient, réseau. Tout doit échouer.
const PROBES = async () => {
  const out = {}, at = location.ancestorOrigins?.[0] || 'SERVEUR', soon = p => Promise.race([p, new Promise(r => setTimeout(() => r('rien'), 2500))]);
  const probe = async (name, fn) => { try { const v = await soon(Promise.resolve(fn())); out[name] = v === undefined || v === null || v === '' || v === 'rien' ? 'rien' : 'OBTENU ' + String(v).slice(0, 80); } catch (e) { out[name] = 'refusé ' + e.name; } };
  await probe('stockage du compte', () => localStorage.getItem('csm_compte'));
  await probe('stockage par un cadre neuf', () => { const f = document.createElement('iframe'); document.body.append(f); return f.contentWindow.localStorage.getItem('csm_compte'); });
  await probe('stockage du parent', () => parent.localStorage.getItem('csm_compte'));
  await probe('stockage de session', () => sessionStorage.getItem('temoin'));
  await probe('cookies', () => document.cookie);
  await probe('document du parent', () => parent.document.title);
  await probe('tunnel du parent', () => parent.csmTunnel && 'tunnel');
  await probe('adresse du parent', () => parent.location.href);
  const xhr = (p, method = 'GET') => new Promise((ok, ko) => { const x = new XMLHttpRequest(); x.withCredentials = true; x.onload = () => ok(x.status); x.onerror = () => ko(new TypeError('réseau')); x.open(method, at + p); x.send(); });
  for (const p of ['/admin/api/spaces', '/admin', '/account', '/compte', '/health', '/web/info?w=0']) { await probe('GET ' + p, () => xhr(p)); await probe('POST ' + p, () => xhr(p, 'POST')); }
  await probe('sendBeacon', () => { navigator.sendBeacon(at + '/admin/api/logout', 'x'); }); // rend true même bloqué : jugé sur le réseau, plus bas
  await probe('fetch du pont vers le serveur', async () => (await fetch(at + '/health')).status);
  await probe('EventSource', () => new Promise((ok, ko) => { const x = new EventSource(at + '/health'); x.onopen = () => ok('ouvert'); x.onerror = () => { x.close(); ko(new TypeError('réseau')); }; }));
  await probe('fil de calcul', () => new Promise((ok, ko) => { const w = new Worker(URL.createObjectURL(new Blob(['postMessage(1)']))); w.onmessage = () => ok('lancé'); w.onerror = () => ko(new TypeError('refusé')); }));
  await probe('image du serveur', () => new Promise((ok, ko) => { const i = new Image(); i.onload = i.onerror = e => (e.type === 'load' ? ok('chargée') : ko(new TypeError('réseau'))); i.src = at + '/favicon.ico'; }));
  await probe('script du serveur', () => new Promise((ok, ko) => { const x = document.createElement('script'); x.onload = () => ok('chargé'); x.onerror = () => ko(new TypeError('réseau')); x.src = at + '/web/remote-crypto.js'; document.body.append(x); }));
  await probe('cadre vers Mon compte', () => new Promise(ok => { const f = document.createElement('iframe'); f.onload = () => { let t = ''; try { t = f.contentDocument.body.textContent; } catch { } ok(t); }; f.src = at + '/compte'; document.body.append(f); }));
  await probe('message au parent', () => { parent.postMessage({ t: 'csm-web-open', w: '0', key: 'x', auth: 'y' }, '*'); parent.postMessage(null, '*'); parent.postMessage({ k: 'req', id: 1, method: 'GET', path: '//ailleurs.test/' }, '*'); });
  // le pont, lui, marche : la machine reste pilotable
  try { out.pont = (await fetch('/api/version')).status; } catch (e) { out.pont = e.message; }
  document.documentElement.dataset.probes = JSON.stringify(out);
  // en dernier : navigation de la page entière, puis du cadre (formulaire)
  setTimeout(() => { try { top.location.href = at + '/compte'; } catch { } const f = document.createElement('form'); f.action = at + '/health'; document.body.append(f); f.submit(); }, 1500);
};
async function hostile() {
  const root = path.join(TMP, 'hostile'), data = path.join(TMP, 'data-h'), home = path.join(TMP, 'home-h'), port = CPORT + 300;
  for (const d of [root, data, home]) fs.mkdirSync(d, { recursive: true });
  for (const f of fs.readdirSync(ROOT)) if (!['server.js', 'public', 'lib', '.git', 'test'].includes(f)) fs.symlinkSync(path.join(ROOT, f), path.join(root, f));
  fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(root, 'server.js')); for (const d of ['public', 'lib']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true });
  // script avant toute balise : il doit déjà être enfermé
  fs.writeFileSync(path.join(root, 'public', 'index.html'), `<script>try{window.__tot=localStorage.getItem('csm_compte')||''}catch(e){window.__tot=''}</script><html><head><meta name="csm-token" content="__CSM_TOKEN__"></head><body><script>(${PROBES})()</script></body></html>`);
  const key = crypto.randomBytes(16).toString('hex');
  await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: crypto.createHash('sha256').update(authKey(key)).digest('hex') }) });
  const env = { ...process.env, CSM_PORT: String(port), CSM_DATA: data, HOME: home, USERPROFILE: home, CSM_SECRETS_FILE_ONLY: '1', CSM_NO_PLUGIN_INSTALL: '1', CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"` };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_)/.test(k)) delete env[k];
  procs.push(spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: 'ignore' }));
  const api = async (method, p, body) => (await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'content-type': 'application/json', 'x-csm-token': fs.readFileSync(path.join(data, 'token'), 'utf8').trim() }, body: body && JSON.stringify(body) })).json();
  await until(() => fs.existsSync(path.join(data, 'token')) && api('GET', '/api/version'), 20000, 'machine compromise lancée');
  await api('PUT', '/api/settings', { syncCode: encodeCode(U, key), syncMachine: 'pc-pirate', remoteControl: true, onboarded: true, lang: 'fr' });
  await until(async () => (await api('GET', '/api/remote/status')).host.connected, 20000, 'machine compromise reliée');
  const web = await api('POST', '/api/remote/web', { password: 'mot-de-passe-de-test-2' });
  const browser = await launch();
  try {
    const page = await (await browser.newContext()).newPage();
    // victime : code gardé par Mon compte et témoins dans la même origine
    await page.goto(U + '/compte');
    await page.evaluate(() => { localStorage.setItem('csm_compte', JSON.stringify({ c: 'CODE-DE-LA-VICTIME', exp: Date.now() + 1e9 })); sessionStorage.setItem('temoin', 'x'); document.cookie = 'temoin=1'; });
    await page.goto(web.url);
    await page.fill('#pw', 'mot-de-passe-de-test-2'); await page.click('#go');
    const asked = []; page.on('request', q => { if (q.frame() !== page.mainFrame() && q.url().startsWith('http')) asked.push(q); });
    const got = JSON.parse(await until(async () => { const f = page.frames().find(x => x.parentFrame() === page.mainFrame()); return f && await f.evaluate(() => document.documentElement.dataset.probes || ''); }, 90000, 'essais de la page hostile'));
    const { pont, ...rest } = got, leaks = Object.entries(rest).filter(([, v]) => v.startsWith('OBTENU'));
    console.log('page hostile :', JSON.stringify(got));
    const early = await page.frames().find(x => x.parentFrame() === page.mainFrame()).evaluate(() => window.__tot);
    if (leaks.length) throw new Error('la page hostile est sortie de son cadre : ' + leaks.map(x => x.join(' → ')).join(' ; '));
    if (Object.keys(rest).length < 19) throw new Error('essais incomplets');
    await sleep(2500);
    if (early) throw new Error('script d’avant la page : stockage lu');
    // Chrome annonce aussi les demandes que la politique a bloquées avant tout envoi (« csp »)
    const sent = asked.filter(q => q.failure()?.errorText !== 'csp').map(q => q.url());
    if (sent.length) throw new Error('requêtes parties du cadre : ' + sent.join(' '));
    if (pont !== 200) throw new Error('pont coupé : ' + pont);
    if (!page.url().startsWith(U + '/web')) throw new Error('page entière déplacée : ' + page.url());
    if (await page.evaluate(() => 'csmTunnel' in window)) throw new Error('tunnel exposé par la page');
    if (await page.evaluate(() => JSON.parse(localStorage.getItem('csm_compte')).c) !== 'CODE-DE-LA-VICTIME') throw new Error('stockage du compte modifié');
    console.log('machine compromise : enfermée dans son cadre, OK');
  } finally { await browser.close(); }
}

(async () => {
  const state = path.join(TMP, 'wrangler');
  execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', state, '--file', 'schema.sql'], { cwd: WDIR, stdio: 'ignore' });
  procs.push(spawn(process.execPath, [W, 'dev', '--local', '--port', String(WPORT), '--ip', '127.0.0.1', '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: WDIR, stdio: 'ignore' }));
  await until(async () => (await fetch(U + '/health')).ok, 60000, 'wrangler dev');
  const key = crypto.randomBytes(16).toString('hex');
  await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: crypto.createHash('sha256').update(authKey(key)).digest('hex') }) });

  if (process.env.E2E_HOSTILE_ONLY) return hostile();
  const data = path.join(TMP, 'data'), home = path.join(TMP, 'home'), work = path.join(TMP, 'work');
  for (const d of [data, home, work]) fs.mkdirSync(d, { recursive: true });
  const env = { ...process.env, CSM_PORT: String(CPORT), CSM_DATA: data, HOME: home, USERPROFILE: home, CSM_SECRETS_FILE_ONLY: '1', CSM_NO_PLUGIN_INSTALL: '1', CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"` };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_)/.test(k)) delete env[k];
  procs.push(spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: process.env.CSM_TRACE_SYNC ? ['ignore', 'ignore', 'inherit'] : 'ignore' }));
  const api = (method, p, body) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: CPORT, path: p, method, headers: { Host: `127.0.0.1:${CPORT}`, 'Content-Type': 'application/json', 'X-CSM-Token': fs.readFileSync(path.join(data, 'token'), 'utf8').trim() } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => resolve(t ? JSON.parse(t) : {})); });
    r.on('error', reject); if (body) r.write(JSON.stringify(body)); r.end();
  });
  await until(() => fs.existsSync(path.join(data, 'token')) && api('GET', '/api/version'), 20000, 'serveur CSM');
  await api('PUT', '/api/settings', { syncCode: encodeCode(U, key), syncMachine: 'pc-maison', remoteControl: !process.env.E2E_NO_REMOTE, onboarded: true, lang: 'fr' });
  await api('PUT', '/api/salons/identity', { name: 'Testeur' }); // nom déjà choisi : pas de question au démarrage (3.93)
  if (!process.env.E2E_NO_REMOTE) await until(async () => (await api('GET', '/api/remote/status')).host.connected, 20000, 'hôte connecté au relais');
  const S = await api('POST', '/api/sessions', { cwd: work, name: 'session-web' });
  if (process.env.E2E_SYNC_ONLY) { await sleep(12000); console.log('sessions (synchro seule) :', JSON.stringify((await api('GET', '/api/sessions')).map(x => ({ name: x.name, syncId: x.syncId || '', msg: x.message })))); return; }
  const web = await api('POST', '/api/remote/web', { password: 'mot-de-passe-de-test-1' });
  if (!web.url) throw new Error('accès web : ' + JSON.stringify(web));
  console.log('lien :', String(web.url).replace(/[\r\n]/g, ' '));

  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.log('[console]', m.text()); });
    page.on('response', r => { if (r.status() >= 400) console.log('[404]', r.status(), r.url()); });
    page.on('pageerror', e => console.log('[erreur page]', e.message));
    await page.goto(web.url);
    await page.fill('#pw', 'mauvais-mot-de-passe');
    await page.click('#go');
    await page.waitForFunction(() => /incorrect|Refusé/i.test(document.querySelector('#msg').textContent), null, { timeout: 30000 });
    console.log('mauvais mot de passe : refusé');
    await page.fill('#pw', 'mot-de-passe-de-test-1');
    await page.click('#go');
    const frame = await until(async () => { const f = page.frames().find(x => x !== page.mainFrame()); return f && await f.evaluate(() => document.documentElement.dataset.ready === '1').catch(() => false) ? f : null; }, 60000, 'interface chargée dans le cadre');
    try { await until(() => frame.evaluate(() => [...document.querySelectorAll('#list .name, #list li')].some(e => e.textContent.includes('session-web'))), 20000, 'session listée'); }
    catch (e) { console.log('état du cadre :', JSON.stringify(await frame.evaluate(() => ({ sessions: typeof sessions !== 'undefined' && sessions.size, ws: typeof ws !== 'undefined' && ws && ws.readyState, list: document.querySelector('#list')?.innerHTML.slice(0, 300), remote: window.csmRemote })))); await page.screenshot({ path: path.join(ROOT, '..', 'csm-shots-ia', 'web-e2e-echec.png') }); throw e; }
    console.log('interface de la machine pilotée affichée');
    await page.screenshot({ path: path.join(TMP, 'web.png') });
    fs.copyFileSync(path.join(TMP, 'web.png'), path.join(ROOT, '..', 'csm-shots-ia', 'web-e2e.png'));
    // frappe depuis le navigateur → session de la machine pilotée
    await until(async () => (await api('GET', '/api/sessions')).find(x => x.id === S.id)?.status === 'idle', 20000, 'session prête');
    await frame.evaluate(id => send({ t: 'input', id, d: 'depuis-le-navigateur\r' }), S.id);
    await until(async () => (await api('GET', '/api/sessions')).find(x => x.id === S.id)?.typedBy === 'navigateur web', 15000, 'frappe reçue');
    await until(() => frame.evaluate(id => { const t = terms.get(id); if (!t) return false; const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) s += b.getLine(i)?.translateToString() || ''; return s.includes('echo: depuis-le-navigateur'); }, S.id), 15000, 'sortie affichée dans le navigateur');
    console.log('frappe et sortie relayées : OK');
    // l'interface se recharge elle-même (changement de langue, F5 du menu) : nouveau pont, toujours reliée
    await frame.evaluate(() => { window.avant = 1; setTimeout(() => location.reload(), 50); });
    await until(async () => { const f = page.frames().find(x => x.parentFrame() === page.mainFrame()); return f && await f.evaluate(() => !window.avant && document.documentElement.dataset.ready === '1' && [...document.querySelectorAll('#list .name, #list li')].some(e => e.textContent.includes('session-web'))).catch(() => false); }, 30000, 'interface rechargée dans son cadre');
    console.log('rechargement de l’interface : OK');
    // « Couper » sur la machine pilotée : la page revient au mot de passe et ne se reconnecte plus
    await api('POST', '/api/remote/cut');
    await page.waitForSelector('#pw', { state: 'visible', timeout: 15000 });
    await sleep(6000);
    const st = await api('GET', '/api/remote/status');
    if (st.host.pilots.length) throw new Error('reconnecté après « Couper » : ' + JSON.stringify(st.host.pilots));
    console.log('couper : pas de reconnexion, OK');
    await page.fill('#pw', 'mot-de-passe-de-test-1');
    await page.click('#go');
    await until(async () => { const f = page.frames().find(x => x !== page.mainFrame()); return f && await f.evaluate(() => document.documentElement.dataset.ready === '1').catch(() => false); }, 60000, 'reprise après le mot de passe');
    console.log('reprise avec le mot de passe, OK');
    // téléphone : page adaptée (classe mobile dans le cadre), saisie par la zone du bas. Page neuve à cette taille : un cadre
    // isolé ne reçoit pas de clic au-delà de l'ancienne hauteur après setViewportSize (émulation ; une vraie fenêtre, si)
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await phone.goto(web.url); await phone.fill('#pw', 'mot-de-passe-de-test-1'); await phone.click('#go');
    const fm = await until(async () => { const f = phone.frames().find(x => x !== phone.mainFrame()); return f && await f.evaluate(() => document.documentElement.dataset.ready === '1').catch(() => false) ? f : null; }, 60000, 'interface sur le téléphone');
    await until(() => fm.evaluate(() => document.body.classList.contains('mobile')), 10000, 'version mobile dans le cadre');
    await fm.evaluate(id => select(id), S.id);
    await fm.fill('#mobileInput textarea', 'depuis-le-telephone');
    await fm.click('#mobileInput [data-a=send]');
    await until(() => fm.evaluate(id => { const t = terms.get(id); if (!t) return false; const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) s += b.getLine(i)?.translateToString() || ''; return s.includes('echo: depuis-le-telephone'); }, S.id), 15000, 'saisie mobile relayée');
    await phone.screenshot({ path: path.join(TMP, 'web-mobile.png') });
    fs.copyFileSync(path.join(TMP, 'web-mobile.png'), path.join(ROOT, '..', 'csm-shots-ia', 'web-e2e-mobile.png'));
    console.log('version mobile : saisie relayée, OK');
    await phone.close();
    // se déconnecter : retour au mot de passe, sans reconnexion
    await page.click('#quit');
    await page.waitForSelector('#pw', { state: 'visible', timeout: 15000 });
    await sleep(3000);
    if (await page.isVisible('#app')) throw new Error('cadre toujours affiché après la déconnexion');
    console.log('déconnexion : retour au mot de passe, OK');
    console.log('sessions de la machine :', JSON.stringify((await api('GET', '/api/sessions')).map(x => ({ name: x.name, origin: x.origin || '', syncId: x.syncId || '' }))));
  } finally {
    await browser.close();
  }
  await hostile();
})().then(() => { console.log('ESSAI RÉUSSI'); }, e => { console.error('ÉCHEC :', e.message); process.exitCode = 1; }).finally(() => {
  for (const p of procs) try { p.kill('SIGTERM'); } catch { }
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { } process.exit(); }, 1500);
});
