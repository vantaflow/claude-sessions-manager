'use strict';
// Reprise de l'autre machine (réglage resumeOther) : au démarrage de l'app, les sessions qui étaient ouvertes sur la
// dernière machine en ligne sont rouvertes ici, dans leur conversation. Chaque machine publie, dans sa fiche chiffrée
// (lib/sync.js), ses sessions ouvertes (open) et si elle s'est arrêtée proprement (off).
// Jamais tant que l'autre machine répond : deux Claude écriraient dans la même conversation. Une session après l'autre,
// et seulement s'il reste de la mémoire (22/12 : 20 claude relancés d'un coup, chutes en boucle).
const fs = require('node:fs');
const path = require('node:path');

const MAX_OPEN = 40;               // sessions annoncées dans la fiche
const MAX_RESUME = 12;             // sessions rouvertes au plus
const LOST_MS = 3 * 60e3;          // claude tué sans demande de l'utilisateur (ordinateur qui s'éteint) : encore annoncé
const STALE_MS = 2 * 3600e3;       // fiche plus vieille (elle est renvoyée chaque heure) : machine éteinte
const SEEN_MS = 7 * 86400e3;       // machine interrogée au démarrage : vue depuis moins d'une semaine
const ALIVE_MS = 60e3;
const OFFLINE = 'machine hors ligne ou pilotage non autorisé'; // réponse du relais (lib/remote/pilot.js)
const num = (name, def) => Number(process.env[name]) || def;
const wait = ms => new Promise(r => { setTimeout(r, ms).unref?.(); });

// sessions à annoncer : celles qui tournent, la dernière lancée d'abord (ordre stable : la fiche ne repart pas pour rien)
function openList(sessions, now = Date.now()) {
  return [...sessions].filter(s => s.syncId && !s.sleeping && !s.paused && (s.pty || s.wantRun === true || now - (s.lostAt || 0) < LOST_MS))
    .sort((a, b) => (b.spawnAt || 0) - (a.spawnAt || 0)).slice(0, MAX_OPEN).map(s => s.syncId);
}

// une autre machine y fait-elle tourner cette session ? (états rendus par /api/peers)
const REST = new Set(['arrêtée', 'en veille', 'en pause']);
const liveUids = list => (Array.isArray(list) ? list : []).filter(s => s?.uid && !REST.has(s.state)).map(s => s.uid);

// dernière machine en ligne : la fiche la plus récente, si elle est plus récente que le dernier arrêt de celle-ci
function lastMachine(machines, aliveAt) {
  const last = [...machines].sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  return last && (last.at || 0) > aliveAt ? last : null;
}

// sessions d'ici à rouvrir ; fiche d'une version sans « open » (avant 3.134) : au mieux, celles encore annoncées
// « ouverte sur » cette machine (arrêt brutal seulement)
function toResume(sessions, m) {
  const list = [...sessions].filter(s => s.syncId && !s.pty && !s.paused && !s.lock);
  if (!Array.isArray(m.open)) return list.filter(s => s.liveOn === m.name);
  const rank = new Map(m.open.map((uid, i) => [uid, i]));
  return list.filter(s => rank.has(s.syncId)).sort((a, b) => rank.get(a.syncId) - rank.get(b.syncId));
}

// L'autre machine est-elle éteinte ? Dans le doute : non. Le relais doit dire deux fois qu'elle est absente, à un moment
// d'écart : 20 s si elle a annoncé son arrêt (elle peut seulement redémarrer), sinon plus de 2 min (elle peut être en train
// de se reconnecter). « Ne répond pas » n'est pas une preuve (réseau lent, machine saturée). relayOk : cette machine-ci est
// elle-même reliée au relais (serveur sans relais : tout le monde paraîtrait absent).
const isOld = (m, now) => now() - (m.at || 0) > STALE_MS;
// un appel : 'on' (elle répond), 'absent' (le relais le dit) ou 'doubt'
async function probe(m, call, relayOk) {
  try { await call(m.dev); return 'on'; } catch (e) { return e.message === OFFLINE && relayOk() ? 'absent' : 'doubt'; }
}
async function isOff(m, call, { relayOk = () => true, card = () => m, gap = 20e3, longGap = 65e3, now = Date.now } = {}) {
  const said = () => card().off === true; // arrêt annoncé
  if (!m.peers) return said() || isOld(card(), now);
  let absent = 0;
  for (let i = 0; i < 5; i++) {
    if (i) await wait(said() ? gap : longGap);
    const state = await probe(m, call, relayOk);
    if (state === 'on') return false;
    if (state === 'absent') absent++;
    if (absent >= (said() ? 2 : 3)) return true;
  }
  return isOld(card(), now);
}

module.exports = function handover(ctx) {
  const { sessions, persist, DATA } = ctx;
  const FILE = path.join(DATA, 'last-alive.json');
  const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  // dernier moment où cette machine tournait (première fois : dernière synchro enregistrée)
  let aliveAt = 0;
  try { aliveAt = Number(JSON.parse(fs.readFileSync(FILE, 'utf8')).at) || 0; } catch { aliveAt = mtime(path.join(DATA, 'sync-state.json')); }
  // à l'heure du serveur, comme les fiches ; pas avant la fin de la reprise (app relancée entre-temps : elle recommence)
  let ready = false;
  const alive = () => { if (ready && !ctx.isWiping?.()) try { fs.writeFileSync(FILE, JSON.stringify({ at: ctx.syncClock?.() || Date.now() }), { mode: 0o600 }); } catch { /* disque plein : au prochain passage */ } };
  const enabled = () => ctx.getSettings?.().resumeOther !== false;

  ctx.openSessions = () => openList([...sessions.values()].filter(s => s.wantRun === true || !ctx.shuttingDown));

  // Retour de cette machine : une session rouverte entre-temps sur une autre, allumée, n'est pas relancée ici (deux
  // Claude sur la même conversation). Demandé une fois par démarrage, à chaque machine vue ces derniers jours.
  let elsewhere = null;
  const askOthers = async () => {
    const out = new Map();
    await Promise.all((ctx.peerMachines?.() || []).filter(m => Date.now() - (Number(m.seen) || 0) < SEEN_MS).map(async m => {
      try {
        const r = await ctx.peerCall(m.dev, 'GET', '/api/peers', undefined, num('CSM_HANDOVER_ASK_MS', 12e3));
        for (const uid of liveUids(r.data)) out.set(uid, m.name);
      } catch { /* éteinte ou injoignable */ }
    }));
    return out;
  };
  ctx.runningElsewhere = async s => {
    if (!s.syncId || !ctx.syncEnabled?.()) return '';
    elsewhere ||= askOthers();
    return (await elsewhere).get(s.syncId) || '';
  };

  async function resume(m) {
    const all = toResume(sessions.values(), m), list = all.slice(0, num('CSM_HANDOVER_MAX', MAX_RESUME));
    let done = 0;
    for (const s of list) {
      if (ctx.memoryRoom && !(await ctx.memoryRoom(num('CSM_HANDOVER_ROOM_MS', 60e3), true))) break;
      // vérifié après l'attente : app en train de s'arrêter, session ouverte, mise en pause, verrouillée ou fermée entre-temps
      if (ctx.shuttingDown || ctx.isWiping?.()) return done;
      if (!sessions.has(s.id) || s.pty || s.status === 'starting' || s.paused || s.lock) continue;
      ctx.appendNote?.(s, `[Kalyxo] Rouverte ici : elle était ouverte sur ${m.name}.`);
      delete s.liveOn;
      try { await ctx.restartSession(s); done++; } catch (e) { console.error('[reprise]', s.name, e.message); }
      await wait(num('CSM_HANDOVER_GAP_MS', 4000)); // sa mémoire se voit avant de décider de la suivante
    }
    console.log(`[reprise] ${done} session(s) sur ${all.length} rouvertes, ouvertes avant sur ${m.name}`);
    persist();
    return done;
  }

  async function start() {
    if (!ctx.syncEnabled?.() || !enabled()) return;
    const end = Date.now() + 10 * 60e3;
    while (!ctx.cardsAt?.()) { // fiches des machines relues
      if (Date.now() > end || ctx.shuttingDown) return;
      await wait(500);
    }
    const card = (uid, m) => ({ ...m, uid, at: ctx.cardDate(uid) });
    const m = lastMachine(Object.entries(ctx.syncMachines()).map(([uid, x]) => card(uid, x)), aliveAt);
    if (!m || !toResume(sessions.values(), m).length) return;
    const linked = () => ctx.remote?.hostStatus?.().connected === true;
    for (let i = 0; m.peers && !linked() && i < 60; i++) await wait(500); // cette machine-ci d'abord reliée au relais (≤ 30 s)
    const off = await isOff(m, dev => ctx.peerCall(dev, 'GET', '/api/peers', undefined, 20e3), {
      relayOk: linked, card: () => card(m.uid, ctx.syncMachines()[m.uid] || m),
      gap: num('CSM_HANDOVER_PAUSE_MS', 20e3), longGap: num('CSM_HANDOVER_LONG_MS', 65e3),
    });
    if (!off) { console.log(`[reprise] ${m.name} est peut-être encore allumée : rien rouvert ici`); return; }
    if (enabled()) await resume(m);
  }

  // plus annoncée une fois le délai passé (fiche renvoyée)
  ctx.on?.('exit', s => { if (s.lostAt) setTimeout(() => { if (!s.pty && sessions.has(s.id)) persist(); }, LOST_MS + 1000).unref?.(); });

  setInterval(alive, ALIVE_MS).unref?.();
  process.on('exit', alive);
  setTimeout(() => { start().catch(e => console.error('[reprise]', e.message)).finally(() => { ready = true; alive(); }); }, num('CSM_HANDOVER_DELAY', 3000)).unref?.();
};
Object.assign(module.exports, { openList, lastMachine, toResume, isOff, liveUids });
