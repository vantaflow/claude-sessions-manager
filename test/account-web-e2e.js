'use strict';
// Essai de bout en bout (3.99, hors npm test : node test/account-web-e2e.js) : accès web créé depuis la page Mon compte.
// Worker local (wrangler dev), une instance CSM (faux claude) reliée à ce Worker, et Chrome : la page Mon compte choisit
// le mot de passe, CSM installe l'accès, puis le navigateur pilote la machine avec ce mot de passe ; refus si le pilotage est coupé.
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

(async () => {
  const state = path.join(TMP, 'wrangler');
  execFileSync(process.execPath, [W, 'd1', 'execute', 'csm-sync', '--local', '--persist-to', state, '--file', 'schema.sql'], { cwd: WDIR, stdio: 'ignore' });
  procs.push(spawn(process.execPath, [W, 'dev', '--local', '--port', String(WPORT), '--ip', '127.0.0.1', '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: WDIR, stdio: 'ignore' }));
  await until(async () => (await fetch(U + '/health')).ok, 60000, 'wrangler dev');
  const key = crypto.randomBytes(16).toString('hex');
  await fetch(U + '/spaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: crypto.createHash('sha256').update(authKey(key)).digest('hex') }) });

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
  await api('PUT', '/api/settings', { syncCode: encodeCode(U, key), syncMachine: 'pc-compte', remoteControl: true, onboarded: true, lang: 'fr' });
  await api('PUT', '/api/salons/identity', { name: 'Testeur' });
  await until(async () => (await api('GET', '/api/remote/status')).host.connected, 20000, 'hôte connecté au relais');
  await until(async () => (await api('GET', '/api/sync')).live, 20000, 'synchro en direct');
  if ((await api('GET', '/api/remote/status')).web.url) throw new Error('accès web déjà présent');

  const browser = await chromium.launch({ executablePath: process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless: true });
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => console.log('[erreur page]', e.message));
    await page.goto(U + '/compte');
    await page.fill('#code', key);
    await page.click('#go');
    await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
    await page.click('.nv[data-v=machines]');
    await until(() => page.isVisible('#devs button[data-a=webnew]'), 20000, 'machine listée dans « Piloter »');
    const create = async pw => {
      await page.click('#devs button[data-a=webnew]');
      await page.fill('#pw1', pw); await page.fill('#pw2', pw);
      await page.click('#dlgOk');
    };
    // pilotage coupé sur la machine : refus, rien d'installé
    await api('PUT', '/api/settings', { remoteControl: false });
    await create('mot-de-passe-du-compte-0');
    await until(() => page.evaluate(() => /a refusé/.test(document.querySelector('#toasts').textContent) || /refusé par la machine/.test(document.querySelector('#devs').textContent)), 30000, 'refus affiché');
    if ((await api('GET', '/api/remote/status')).web.url) throw new Error('accès installé malgré le pilotage coupé');
    console.log('pilotage coupé : demande refusée, OK');
    // pilotage autorisé : accès créé, lien affiché sur la page
    await api('PUT', '/api/settings', { remoteControl: true });
    await until(async () => (await api('GET', '/api/remote/status')).host.connected, 20000, 'hôte reconnecté');
    await create('mot-de-passe-du-compte-1');
    const url = await until(async () => (await api('GET', '/api/remote/status')).web.url, 30000, 'accès web installé sur la machine');
    await until(() => page.isVisible('#devs button[data-a=webopen]'), 20000, 'bouton « Ouvrir » sur la page');
    console.log('accès web créé depuis la page Mon compte, OK');
    // le mot de passe choisi sur la page ouvre bien la machine
    const p2 = await browser.newPage();
    await p2.goto(url);
    await p2.fill('#pw', 'mot-de-passe-du-compte-1');
    await p2.click('#go');
    await until(async () => { const f = p2.frames().find(x => x !== p2.mainFrame()); return f && await f.evaluate(() => document.documentElement.dataset.ready === '1').catch(() => false); }, 60000, 'interface de la machine chargée');
    console.log('pilotage avec le mot de passe choisi sur la page, OK');
    // 3.99.2 : « Ouvrir » depuis la page Mon compte : interface de la machine sans mot de passe
    await page.reload(); await page.fill('#code', key); await page.click('#go'); // page rechargée : nouvelle ouverture, même rubrique (adresse)
    await page.waitForSelector('#devs button[data-a=webopen]', { timeout: 20000 });
    await sleep(4000); // enveloppe « code » déposée par la machine juste après l'installation
    const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#devs button[data-a=webopen]')]);
    pop.on('console', m => console.log('[onglet]', m.text())); pop.on('pageerror', e => console.log('[onglet erreur]', e.message));
    try { await until(async () => { const f = pop.frames().find(x => x !== pop.mainFrame()); return f && await f.evaluate(() => document.documentElement.dataset.ready === '1').catch(() => false); }, 60000, 'interface ouverte sans mot de passe'); } catch (e) { throw new Error(e.message + ' — message : ' + await pop.textContent('#msg').catch(() => '?') + ' — opener : ' + await pop.evaluate(() => !!window.opener).catch(() => '?') + ' — page : ' + await page.evaluate(() => document.querySelector('#toasts').textContent)); }
    if (await pop.inputValue('#pw')) throw new Error('mot de passe saisi ?');
    console.log('« Ouvrir » depuis Mon compte sans mot de passe, OK');
    // « Rester connecté » (3.128) : rien de lisible dans le navigateur, rouvert au rechargement, perdu quand le serveur retire la session
    await page.reload(); await page.fill('#code', key); await page.check('#remember'); await page.click('#go');
    await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    if (!/csm_compte2/.test(kept) || kept.toLowerCase().includes(key.toLowerCase())) throw new Error('code lisible, ou rien de gardé');
    await page.reload(); await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
    await page.click('.nv[data-v=securite]');
    await page.click('button[data-a=browsers]'); await until(() => page.evaluate(() => /déconnectés/.test(document.querySelector('#toasts').textContent)), 10000, 'déconnexion annoncée');
    await page.evaluate(k => { localStorage.setItem('csm_compte2', JSON.parse(k).csm_compte2); }, kept); // navigateur d'un autre ordinateur : sa copie reste, la clé non
    await page.reload(); await sleep(2500);
    if (await page.isVisible('#app')) throw new Error('rouvert après « Tout déconnecter »');
    console.log('« Rester connecté » : chiffré, rouvert, puis fermé par le serveur, OK');
  } finally {
    await browser.close();
  }
})().then(() => { console.log('ESSAI RÉUSSI'); }, e => { console.error('ÉCHEC :', e.message); process.exitCode = 1; }).finally(() => {
  for (const p of procs) try { p.kill('SIGTERM'); } catch { }
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { } process.exit(); }, 1500);
});
