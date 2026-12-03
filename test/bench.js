'use strict';
// Mesure de performance de l'application (pas un test : rien n'échoue). Lancer : npm run bench
// N sessions (faux claude) avec un long historique, puis :
//  1. relance de l'app : temps jusqu'à l'interface prête, puis jusqu'à la fin de la relecture des historiques ;
//  2. mémoire des processus (app au repos) ;
//  3. toutes les sessions écrivent en continu pendant S secondes : CPU de chaque processus, plus longue image
//     de l'interface (saccade) et temps de réponse d'un clic dans la liste.
// Variables : BENCH_SESSIONS (20), BENCH_HISTORY (lignes par session, 20000), BENCH_SECONDS (15), BENCH_OUT (fichier JSON).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { _electron: electron } = require('playwright-core');

const N = Number(process.env.BENCH_SESSIONS) || 20, HIST = Number(process.env.BENCH_HISTORY) || 20000, SECS = Number(process.env.BENCH_SECONDS) || 15;
const ROOT = path.join(__dirname, '..');
const PORT = 19000 + Math.floor(Math.random() * 900);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-bench-'));
const HOME = path.join(TMP, 'home'), DATA = path.join(TMP, 'data'), WORK = path.join(TMP, 'projet');
for (const d of [HOME, DATA, WORK]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ onboarded: true, lang: 'fr', autoUpdate: false, memoryAIWelcomed: true }));
const env = {
  ...process.env, CSM_PORT: String(PORT), CSM_DATA: DATA, CSM_SECRETS_FILE_ONLY: '1', CSM_SLEEP_PRESSURE: '0', CSM_SLEEP_RESTORE: '0', HOME, USERPROFILE: HOME,
  CSM_READY_WATCH_MS: '15000', CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"`,
};
for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|ELECTRON_RUN_AS_NODE)/.test(k)) delete env[k];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const mb = b => Math.round(b / 1024 / 1024);
let app, win;
async function launch() {
  const t0 = Date.now();
  app = await electron.launch({ args: [ROOT], env, timeout: 60000 });
  win = await app.firstWindow();
  await win.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60000 });
  await sleep(300);
  await win.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60000 });
  return t0;
}
async function quit() {
  try { await Promise.race([app.evaluate(({ app: a }) => { a.exit(0); }), sleep(3000)]); } catch { }
  try { app.process().kill(); } catch { }
  await sleep(1000);
}
const serverPid = () => Number(fs.readFileSync(path.join(DATA, 'server.pid'), 'utf8'));
// mémoire (Mo) et temps CPU cumulé (s) d'un processus et de ses descendants (Linux/macOS)
const HZ = 100;
function procSelf(pid) {
  if (process.platform === 'linux') {
    const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
    return { rss: Number(st[21]) * 4096, cpu: (Number(st[11]) + Number(st[12])) / HZ };
  }
  return procTree(pid, true);
}
function procTree(pid, self) {
  const rows = execFileSync(fs.existsSync('/bin/ps') ? '/bin/ps' : '/usr/bin/ps', ['-axo', 'pid=,ppid=,rss=,time='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/));
  const kids = new Map(); for (const [p, pp] of rows) (kids.get(pp) || kids.set(pp, []).get(pp)).push(p);
  const want = new Set([String(pid)]); if (!self) for (const p of want) for (const c of kids.get(p) || []) want.add(c);
  const sec = t => t.split(/[:-]/).map(Number).reduce((a, x) => a * 60 + x, 0);
  let rss = 0, cpu = 0; for (const [p, , r, t] of rows) if (want.has(p)) { rss += Number(r) * 1024; cpu += sec(t.replace(/\.\d+$/, '')); }
  return { rss, cpu };
}
// processus Electron : mémoire par type, CPU cumulé par type
const metrics = () => app.evaluate(({ app: a }) => a.getAppMetrics().map(m => ({ type: m.type, mem: m.memory.workingSetSize * 1024, cpu: m.cpu.cumulativeCPUUsage || 0 })));
function byType(list) { const o = {}; for (const m of list) { const k = m.type === 'Tab' ? 'Renderer' : m.type; o[k] = o[k] || { mem: 0, cpu: 0 }; o[k].mem += m.mem; o[k].cpu += m.cpu; } return o; }
const allIdle = async () => {
  try { await win.waitForFunction(n => { const l = [...sessions.values()]; return l.length >= n && l.every(s => s.status === 'idle'); }, N, { timeout: 180000, polling: 500 }); }
  catch (e) { throw new Error('sessions pas au repos : ' + JSON.stringify(await win.evaluate(() => [...sessions.values()].map(s => `${s.name}:${s.status}:${s.message}`)))); }
};

void (async () => {
  const res = { sessions: N, historyLines: HIST, streamSeconds: SECS, platform: process.platform };
  try {
    // ---------------------------------------------------------------- préparation : N sessions avec historique
    await launch();
    await win.evaluate(async ({ n, cwd }) => { for (let i = 0; i < n; i++) await api('POST', '/api/sessions', { cwd, name: `bench-${i}` }); }, { n: N, cwd: WORK });
    await allIdle();
    await win.evaluate(h => { for (const s of sessions.values()) send({ t: 'input', id: s.id, d: `flot ${h} 10\r` }); }, HIST);
    await sleep(3000); await allIdle();
    await quit();

    // ---------------------------------------------------------------- 1. relance avec N historiques
    const t0 = await launch();
    res.launchMs = Date.now() - t0;
    // fin de la relecture : plus aucun message pendant 1 s
    await win.evaluate(() => new Promise(done => {
      let last = performance.now();
      const on = () => { last = performance.now(); };
      addEventListener('csm:ws', on);
      const iv = setInterval(() => { if (performance.now() - last > 1000) { clearInterval(iv); removeEventListener('csm:ws', on); done(); } }, 50);
    }));
    res.replayDoneMs = Date.now() - t0 - 1000;
    await sleep(3000);
    // ---------------------------------------------------------------- 2. mémoire au repos
    const idle = byType(await metrics()), srvIdle = procSelf(serverPid());
    res.idleMemMB = Object.fromEntries(Object.entries(idle).map(([k, v]) => [k, mb(v.mem)]));
    res.idleMemMB.total = mb(Object.values(idle).reduce((a, v) => a + v.mem, 0));
    res.idleMemMB.server = mb(srvIdle.rss);
    res.terminals = await win.evaluate(() => terms.size);
    { const c = await win.context().newCDPSession(win); await c.send('HeapProfiler.collectGarbage'); res.idleJsHeapMB = mb((await c.send('Runtime.getHeapUsage')).usedSize); }

    // ---------------------------------------------------------------- 3. toutes les sessions écrivent
    const before = byType(await metrics()), srvBefore = procSelf(serverPid());
    await win.evaluate(() => {
      window.benchFrames = { max: 0, long: 0, n: 0 };
      let prev = performance.now();
      const f = now => { const d = now - prev; prev = now; const b = window.benchFrames; b.n++; if (d > b.max) b.max = d; if (d > 50) b.long++; if (!b.stop) requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
    await win.evaluate(s => { for (const x of sessions.values()) send({ t: 'input', id: x.id, d: `flot ${s * 200} ${s}\r` }); }, SECS);
    // pendant le flot : temps de réaction d'un clic dans la liste (changement de session affichée)
    await sleep(SECS * 500);
    const clicks = [];
    for (let i = 0; i < 5; i++) {
      const t0 = Date.now();
      await win.evaluate(i => { const li = document.querySelectorAll('#list li[data-id]')[i + 1]; li?.click(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }, i);
      clicks.push(Date.now() - t0);
      await sleep(300);
    }
    res.clickMs = { max: Math.max(...clicks), avg: Math.round(clicks.reduce((a, b) => a + b, 0) / clicks.length) };
    await sleep(SECS * 500 + 2000);
    const frames = await win.evaluate(() => { window.benchFrames.stop = true; return window.benchFrames; });
    res.frames = { maxGapMs: Math.round(frames.max), over50ms: frames.long, total: frames.n };
    const after = byType(await metrics()), srvAfter = procSelf(serverPid());
    res.streamCpuSec = Object.fromEntries(Object.keys(after).map(k => [k, +((after[k].cpu - (before[k]?.cpu || 0))).toFixed(1)]));
    res.streamCpuSec.server = +(srvAfter.cpu - srvBefore.cpu).toFixed(1);
    res.streamMemMB = mb(Object.values(after).reduce((a, v) => a + v.mem, 0));
    // ---------------------------------------------------------------- 4. toutes les sessions ouvertes une à une
    // (terminaux libérés au fur et à mesure : copies gardées) puis mémoire
    const ids = await win.evaluate(() => [...sessions.keys()]);
    for (const id of ids) { await win.evaluate(id => select(id), id); await sleep(400); }
    await sleep(3000);
    const cdp = await win.context().newCDPSession(win);
    const heap = async () => mb((await cdp.send('Runtime.getHeapUsage')).usedSize);
    const heapBefore = await heap();
    await cdp.send('HeapProfiler.collectGarbage'); await sleep(1000); await cdp.send('HeapProfiler.collectGarbage'); await sleep(2000);
    const tour = byType(await metrics());

    res.afterTour = {
      liveTerminals: await (async () => {
        const { result: proto } = await cdp.send('Runtime.evaluate', { expression: 'Terminal.prototype' });
        const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto.objectId });
        const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, functionDeclaration: 'function () { return this.length; }', returnByValue: true });
        return result.value;
      })(),
      jsHeapBeforeGcMB: heapBefore, jsHeapAfterGcMB: await heap(), rendererMB: mb(tour.Renderer?.mem || 0), totalMB: mb(Object.values(tour).reduce((a, v) => a + v.mem, 0)),
      ...(await win.evaluate(() => ({ terminals: terms.size, copies: typeof snaps === 'undefined' ? 0 : snaps.size, copiesMB: typeof snaps === 'undefined' ? 0 : Math.round([...snaps.values()].reduce((a, x) => a + x.d.length, 0) / 1048576) }))),
    };
    // décomposition : sans les copies, puis avec le seul terminal affiché
    const gcHeap = async () => { await cdp.send('HeapProfiler.collectGarbage'); await sleep(500); await cdp.send('HeapProfiler.collectGarbage'); return heap(); };
    res.afterTour.lines = await win.evaluate(() => [...terms.values()].map(t => t.term.buffer.active.length));
    await win.evaluate(() => snaps.clear());
    res.afterTour.heapWithoutCopiesMB = await gcHeap();
    await win.evaluate(() => { KEEP_TERMS = 0; recentTerms = []; syncTerms(); });
    await sleep(1500);
    res.afterTour.heapOneTerminalMB = await gcHeap();
    res.afterTour.terminalsLeft = await win.evaluate(() => terms.size);
  } catch (e) { res.error = String(e.stack || e); }
  finally {
    await quit();
    try { process.kill(serverPid()); } catch { }
    await sleep(800);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { }
  }
  const out = JSON.stringify(res, null, 2);
  console.log(out);
  if (process.env.BENCH_OUT) fs.writeFileSync(process.env.BENCH_OUT, out);
  process.exit(0);
})();
