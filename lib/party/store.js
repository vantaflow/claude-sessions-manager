'use strict';
// Mode party : stockage d'un débat. Un dossier par débat <dir>/<id>/ : debate.json (définition), state.json (état,
// écriture atomique) et log.jsonl (journal, ajout seul : une ligne JSON par entrée, numérotée par le magasin).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ID_RE = /^[0-9a-f]{16}$/;
const RETRIES = 5; // sous Windows l'antivirus peut tenir la cible : rename en EPERM/EBUSY
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

const initState = agents => ({ phase: 'running', round: 0, order: (agents || []).map(a => a.key), queue: [], used: { claudeTokens: 0, vibeCalls: 0, vibeMs: 0 } });

// opts.rename / opts.sleep : injectables pour les tests
function createStore(dir, opts = {}) {
  const rename = opts.rename || fs.renameSync, sleep = opts.sleep || sleepSync;
  const pathOf = id => path.join(dir, id);
  const counters = new Map(); // id -> dernier numéro d'entrée attribué

  // fichier temporaire puis rename ; 5 essais (20, 40, 80… ms), puis écriture directe en dernier recours
  function writeAtomic(file, data) {
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, data);
    for (let i = 0; i < RETRIES; i++) {
      try { rename(tmp, file); return; } catch (e) {
        if (!/^(EPERM|EBUSY|EACCES)$/.test(e.code)) { try { fs.unlinkSync(tmp); } catch {} throw e; }
        if (i < RETRIES - 1) sleep(20 * 2 ** i);
      }
    }
    try { fs.writeFileSync(file, data); } finally { try { fs.unlinkSync(tmp); } catch {} }
  }

  // entrées complètes seulement : une dernière ligne coupée (arrêt brutal) est ignorée
  function log(id) {
    if (!ID_RE.test(id)) return [];
    let txt = '';
    try { txt = fs.readFileSync(path.join(pathOf(id), 'log.jsonl'), 'utf8'); } catch { return []; }
    const out = [];
    for (const l of txt.split('\n')) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch {} }
    return out;
  }

  function get(id) {
    if (!ID_RE.test(id)) return null;
    const d = readJson(path.join(pathOf(id), 'debate.json'));
    if (!d) return null;
    // state.json absent ou corrompu : état de départ (débat figé en pause plutôt que perdu)
    return { ...d, state: readJson(path.join(pathOf(id), 'state.json')) || { ...initState(d.agents), phase: 'paused' } };
  }

  function create(input) {
    const id = crypto.randomBytes(8).toString('hex');
    const state = initState(input.agents);
    // name (nom d'affichage), group (groupe de la liste des sessions), sessionId (session rattachée), sendToSession
    // (synthèse envoyée à la session à la fin) : spec 8.1, 8.2
    const d = { id, topic: input.topic, cwd: input.cwd, agents: input.agents || [], rounds: input.rounds, budget: input.budget, state, createdAt: Date.now(),
      name: input.name || '', group: input.group || '', sessionId: input.sessionId || null, sendToSession: !!input.sessionId && input.sendToSession !== false };
    fs.mkdirSync(pathOf(id), { recursive: true });
    const { state: _s, ...def } = d;
    writeAtomic(path.join(pathOf(id), 'debate.json'), JSON.stringify(def, null, 2));
    writeAtomic(path.join(pathOf(id), 'state.json'), JSON.stringify(state));
    fs.writeFileSync(path.join(pathOf(id), 'log.jsonl'), '');
    counters.set(id, 0);
    return d;
  }

  function append(id, entry) {
    if (!ID_RE.test(id) || !fs.existsSync(pathOf(id))) throw new Error('débat inconnu');
    if (!counters.has(id)) counters.set(id, log(id).reduce((m, e) => Math.max(m, e.n || 0), 0));
    const f = path.join(pathOf(id), 'log.jsonl');
    // si une ligne coupée termine le fichier, on repart d'une ligne neuve pour ne pas la souder à la nouvelle entrée
    let prefix = '';
    try {
      const fd = fs.openSync(f, 'r'), st = fs.fstatSync(fd), b = Buffer.alloc(1);
      if (st.size > 0) { fs.readSync(fd, b, 0, 1, st.size - 1); if (b[0] !== 10) prefix = '\n'; }
      fs.closeSync(fd);
    } catch {}
    const e = { ...entry, n: counters.get(id) + 1 };
    fs.appendFileSync(f, prefix + JSON.stringify(e) + '\n');
    counters.set(id, e.n);
    return e;
  }

  function list() {
    let ids = [];
    try { ids = fs.readdirSync(dir).filter(n => ID_RE.test(n)); } catch {}
    return ids.map(get).filter(Boolean).map(d => ({ id: d.id, topic: d.topic, cwd: d.cwd, rounds: d.rounds, phase: d.state.phase, round: d.state.round, createdAt: d.createdAt,
      name: d.name || '', group: d.group || '', sessionId: d.sessionId || null, sendToSession: !!d.sendToSession, pendingSend: d.state.pendingSend || null,
      stopReason: d.state.stopReason || null, pauseReason: d.state.pauseReason || null, endedAt: d.state.endedAt || 0 }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  function saveState(id, state) {
    if (!ID_RE.test(id) || !fs.existsSync(pathOf(id))) throw new Error('débat inconnu');
    writeAtomic(path.join(pathOf(id), 'state.json'), JSON.stringify(state));
  }

  // champs modifiables de la définition (nom, groupe, session rattachée, envoi de la synthèse)
  function updateDef(id, patch) {
    const f = path.join(pathOf(id), 'debate.json');
    const d = ID_RE.test(id) ? readJson(f) : null;
    if (!d) throw new Error('débat inconnu');
    const next = { ...d, ...patch };
    writeAtomic(f, JSON.stringify(next, null, 2));
    return next;
  }

  // suppression du débat et de son fil (la synthèse déjà envoyée reste dans la conversation de la session)
  function remove(id) {
    if (!ID_RE.test(id)) return;
    counters.delete(id);
    fs.rmSync(pathOf(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  return { create, get, list, append, log, saveState, updateDef, remove };
}

module.exports = { createStore };
