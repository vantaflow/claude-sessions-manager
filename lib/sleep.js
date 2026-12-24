'use strict';
// Veille des sessions : une session au repos depuis « sleepMinutes » minutes est arrêtée (son claude libère sa
// mémoire), sa carte reste là, « en veille ». Elle se réveille dans sa conversation (claude --resume) dès qu'on
// l'affiche, qu'on lui envoie un message (file, envoi groupé, tâche planifiée) ou qu'on la reprend.
// Mémoire de l'ordinateur presque pleine (sleepOnPressure) : les sessions au repos depuis le plus longtemps sont
// mises en veille sans attendre le délai (au moins 5 min de repos).
// Jamais mises en veille : session qui travaille, attend une réponse ou démarre ; file non vide ; affichée dans
// une fenêtre (ici ou chez un pilote) ; verrouillée ; accès Remote Control ; « ne jamais mettre en veille » ;
// commande encore en cours en arrière-plan (shell lancé par Claude Code).
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { psEnv } = require('./psenv');

const TICK = Number(process.env.CSM_SLEEP_TICK_MS) || 60e3;
const MIN_PRESSURE_IDLE = Number(process.env.CSM_SLEEP_PRESSURE_IDLE_MS) || 5 * 60e3;
const run = (file, args, timeout = 15e3) => new Promise(res => execFile(file, args, { env: psEnv(), timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 16 << 20 },
  (err, out) => res(err ? '' : String(out || ''))));

// Windows : ce qui s'épuise est la mémoire engagée (commit = RAM + fichier d'échange), pas la RAM libre : à 25 Go
// engagés sur 32, les allocations échouent alors que la RAM libre paraît correcte (chutes du serveur, 22/12). Lue au
// plus une fois par minute ; une lecture impossible (processus non lancé, faute de mémoire) compte comme une pénurie.
// CSM_SLEEP_COMMIT="engagé/limite" en octets simule la lecture (tests).
const COMMIT_MIN_FREE = 0.15;
let commitCache = { at: 0, v: null };
async function commitFreeRatio(fresh) {
  if (process.env.CSM_SLEEP_COMMIT) { const [u, l] = process.env.CSM_SLEEP_COMMIT.split('/').map(Number); return l > 0 ? 1 - u / l : null; }
  if (!fresh && Date.now() - commitCache.at < 60e3) return commitCache.v;
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$o = Get-CimInstance Win32_OperatingSystem; "$($o.FreeVirtualMemory) $($o.TotalVirtualMemorySize)"'], 20e3);
  const [free, total] = out.trim().split(/\s+/).map(Number);
  commitCache = { at: Date.now(), v: total > 0 ? free / total : 0 };
  return commitCache.v;
}

// Mémoire presque pleine ? (macOS : niveau de mémoire libre du noyau ou swap plus grand que la moitié de la
// mémoire ; Linux : MemAvailable ; Windows : mémoire libre ou mémoire engagée). CSM_SLEEP_PRESSURE=1|0 force la
// réponse (tests).
async function underPressure(fresh = false) { // fresh : sans la lecture gardée une minute
  if (process.env.CSM_SLEEP_PRESSURE) return process.env.CSM_SLEEP_PRESSURE === '1';
  try {
    if (process.platform === 'win32' || process.env.CSM_SLEEP_COMMIT) {
      if (os.freemem() / os.totalmem() < 0.1) return true;
      const r = await commitFreeRatio(fresh);
      return r !== null && r < COMMIT_MIN_FREE;
    }
    if (process.platform === 'darwin') {
      const level = Number((await run('sysctl', ['-n', 'kern.memorystatus_level'])).trim());
      if (level > 0 && level < 20) return true;
      const m = (await run('sysctl', ['-n', 'vm.swapusage'])).match(/used = ([\d.]+)M/);
      return !!m && Number(m[1]) * 1048576 > os.totalmem() / 2;
    }
    if (process.platform === 'linux') {
      const t = fs.readFileSync('/proc/meminfo', 'utf8');
      const v = k => Number((t.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm')) || [])[1] || 0);
      return v('MemTotal') > 0 && v('MemAvailable') / v('MemTotal') < 0.12;
    }
    return os.freemem() / os.totalmem() < 0.1;
  } catch { return false; }
}

// pid des processus dont un ancêtre est dans « roots », avec leur commande
async function processTable() {
  if (process.platform === 'win32') {
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.CommandLine)" }'], 30e3);
    return out.split(/\r?\n/).map(l => l.split('\t')).filter(a => a.length >= 3).map(([p, pp, ...c]) => ({ pid: +p, ppid: +pp, cmd: c.join('\t') }));
  }
  const out = await run('ps', ['-axo', 'pid=,ppid=,command=']);
  return out.split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\S.*)$/)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], cmd: m[3] }));
}
// commande lancée par Claude Code (outil Bash, souvent en arrière-plan) encore en cours sous ce pid
const SHELL_CMD = /shell-snapshots|CSM_FAKE_BG/;
function busyBelow(table, rootPid) {
  const kids = new Map();
  for (const p of table) { if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid).push(p); }
  const stack = [...(kids.get(rootPid) || [])], seen = new Set();
  while (stack.length) {
    const p = stack.pop(); if (seen.has(p.pid)) continue; seen.add(p.pid);
    if (SHELL_CMD.test(p.cmd)) return true;
    stack.push(...(kids.get(p.pid) || []));
  }
  return false;
}

// Remote Control : gardée éveillée au repos (joignable depuis l'app Claude), mais mise en veille quand la mémoire
// manque (pressure) : une machine qui tombe ne sert plus personne
function candidate(s, shown, pressure = false) {
  return s.pty && !s.sleeping && s.status === 'idle' && !s.bgShells && !s.queue?.length && !s.noSleep && !s.lock && (pressure || !s.remote)
    && !s.quotaWait && !s.limitHit && !s.initialPrompt && !shown.has(s.id);
}

module.exports = function (ctx) {
  const { sessions, persist, broadcast, publicView, route, json, on } = ctx;
  const settings = () => ctx.getSettings?.() || {};
  const views = new Map(); // fenêtre (WebSocket) -> ids affichés
  const viewed = () => { const all = new Set(); for (const ids of views.values()) for (const id of ids) all.add(id); return all; };
  const idleSince = new Map(); // id -> repos depuis (statut « prêt » et pas affichée)

  function wake(s) {
    if (!s || !s.sleeping || s.pty) return false;
    idleSince.set(s.id, Date.now()); // compté depuis le réveil : la file a le temps de partir
    ctx.restartSession(s).catch(e => console.error('[veille] réveil', s.name, e.message));
    return true;
  }
  ctx.wakeSession = wake;

  // Redémarrage de l'app (mise à jour, reboot) : une session qui pourrait être mise en veille reste en veille au
  // lieu d'être relancée. Avant, toutes repartaient en même temps : des dizaines de claude et de hooks lancés d'un
  // coup saturaient la machine et des hooks SessionStart échouaient (« SessionStart:resume hook failed »). Les
  // sessions affichées, ou qui ont quelque chose à faire (file, premier prompt, Remote Control…), sont relancées.
  // Remote Control ne retient plus une session au redémarrage (22/12 : remoteAll + 19 sessions « remote » = 20 claude
  // relancés d'un coup, mémoire engagée épuisée, chutes en boucle) : elle repart en veille comme les autres.
  ctx.sleepOnRestore = s => {
    if (process.env.CSM_SLEEP_RESTORE === '0' || !(Number(settings().sleepMinutes) > 0)) return false;
    if (s.noSleep || s.lock || s.queue?.length || s.initialPrompt || s.quotaWait || s.limitHit || viewed().has(s.id)) return false;
    s.sleeping = true; s.wantRun = false; s.message = 'en veille'; persist();
    ctx.appendNote?.(s, '[Kalyxo] En veille depuis le redémarrage de l’app : elle se réveille quand tu l’affiches ou lui envoies un message.');
    broadcast({ t: 'session', s: publicView(s) });
    return true;
  };

  function sleep(s, why) {
    if (!s.pty || s.sleeping) return false;
    s.sleeping = true; s.wantRun = false; persist();
    ctx.appendNote?.(s, `[Kalyxo] Mise en veille (${why}) : la session se réveille quand tu l'affiches ou lui envoies un message.`);
    ctx.killSession(s);
    broadcast({ t: 'session', s: publicView(s) });
    console.log(`[veille] ${s.name} (${why})`);
    return true;
  }

  // fenêtres : sessions affichées ; une session en veille affichée se réveille
  const prevMsg = ctx.onWsMessage, prevClose = ctx.onWsClose;
  ctx.onWsMessage = (ws, m) => {
    if (m.t === 'shown' && Array.isArray(m.ids)) {
      const ids = m.ids.filter(id => typeof id === 'string').slice(0, 8);
      // quittées des yeux puis affichées, dans cet ordre : celle qu'on regarde passe devant (lib/lastuse.js)
      const now = Date.now(), before = (views.get(ws) || []).filter(id => !ids.includes(id));
      for (const id of before) ctx.touchSession?.(sessions.get(id), now - 1);
      views.set(ws, ids);
      for (const id of ids) { idleSince.delete(id); ctx.touchSession?.(sessions.get(id), now); wake(sessions.get(id)); }
      return true;
    }
    return prevMsg ? prevMsg(ws, m) : false;
  };
  ctx.onWsClose = ws => { const ids = views.get(ws) || []; views.delete(ws); for (const id of ids) if (sessions.get(id)?.status === 'idle') idleSince.set(id, Date.now()); prevClose?.(ws); };

  on('idle', s => idleSince.set(s.id, Date.now()));
  on('removed', s => idleSince.delete(s.id));

  let ticking = false;
  async function tick() {
    if (ticking) return; ticking = true;
    try {
      const st = settings(), now = Date.now(), shown = viewed();
      const delay = Number(st.sleepMinutes) * 60e3;
      const pressure = st.sleepOnPressure !== false && await underPressure();
      const since = s => Math.max(idleSince.get(s.id) || 0, s.statusSince || 0, s.promptAt || 0);
      const list = [...sessions.values()].filter(s => candidate(s, shown, pressure))
        .map(s => ({ s, since: since(s) }))
        .sort((a, b) => a.since - b.since);
      // file à envoyer à une session en veille (tâche planifiée…) : réveil, sauf mémoire presque pleine
      if (!pressure) for (const s of sessions.values()) if (s.sleeping && !s.pty && s.queue?.length) wake(s);
      if (!list.length) return;
      // au repos depuis le délai : sessions sans Remote Control seulement
      let due = delay > 0 ? list.filter(x => !x.s.remote && now - x.since >= delay) : [];
      let why = 'au repos';
      if (pressure) {
        const more = list.filter(x => !due.includes(x) && now - x.since >= MIN_PRESSURE_IDLE).slice(0, 3);
        if (more.length) { due = [...due, ...more]; why = 'mémoire presque pleine'; }
      }
      if (!due.length) return;
      const table = await processTable();
      for (const { s } of due) {
        if (!candidate(s, viewed(), pressure)) continue; // a changé pendant la lecture des processus
        if (table.length && busyBelow(table, s.pty.pid)) continue; // commande encore en cours
        sleep(s, delay > 0 && now - Math.max(idleSince.get(s.id) || 0, s.statusSince || 0) >= delay ? 'au repos' : why);
      }
    } catch (e) { console.error('[veille]', e.message); } finally { ticking = false; }
  }
  setInterval(tick, TICK).unref?.();

  // mise en veille à la main, et « ne jamais mettre en veille »
  route('POST', /^\/api\/sessions\/(\w+)\/sleep$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    if (!s.pty) return json(res, 409, { error: 'session arrêtée' });
    if (s.status === 'working' || s.status === 'attention') return json(res, 409, { error: 'session au travail' });
    sleep(s, 'à la main');
    json(res, 200, publicView(s));
  });
  route('POST', /^\/api\/sessions\/(\w+)\/wake$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    json(res, 200, { woken: wake(s) });
  });
  ctx.sleepTick = tick;
  // relance au démarrage (server.js) : attendre qu'il reste de la mémoire avant chaque session (« ne jamais mettre en
  // veille » compris : différée, jamais ignorée), au plus « max » ms ; renvoie false si la mémoire manque toujours
  ctx.memoryRoom = async (max = Number(process.env.CSM_RESTORE_WAIT_MS) || 10 * 60e3, fresh = false) => {
    const end = Date.now() + max;
    while (await underPressure(fresh)) {
      if (Date.now() >= end) return false;
      await new Promise(r => setTimeout(r, Math.min(15e3, Math.max(1, end - Date.now()))));
    }
    return true;
  };
};
module.exports.busyBelow = busyBelow;
module.exports.underPressure = underPressure;
