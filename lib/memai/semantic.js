'use strict';
// Recherche par le sens dans la mémoire IA (réglage memorySemantic, actif par défaut) : chaque résumé et chaque
// observation a un vecteur ; une recherche trouve aussi les fiches qui disent la même chose autrement, ou dans une
// autre langue (« slow startup » → « démarrage lent »). Combinée à la recherche par mots (store.js) dans memai.
//
// - Modèle : potion-multilingual-128M (minishlab, licence MIT), version figée, empreintes SHA-256 vérifiées ;
//   téléchargé une fois (512 Mo) puis réduit à 128 Mo (int8) dans <données>/memory/semantic. Tout reste sur la
//   machine : aucun texte n'est envoyé nulle part.
// - Calcul dans un fil à part (semantic-worker.js), arrêté après 2 min sans travail (mémoire rendue).
// - Index : un vecteur par document, gardé dans index.bin / index.json ; seuls les documents nouveaux ou changés
//   sont calculés (10 s pour 20 000 au premier passage).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');

const D = 256;
const REV = '73908c3438cf03b6a01bcb9611d62b23d0726f08';
const BASE = () => process.env.CSM_SEMANTIC_URL || `https://huggingface.co/minishlab/potion-multilingual-128M/resolve/${REV}`;
const FILES = [
  { name: 'tokenizer.json', sha: '19f1909063da3cfe3bd83a782381f040dccea475f4816de11116444a73e1b6a1' },
  { name: 'tokenizer_config.json', sha: 'bd0e8c3a56aeac5078a6445e6b04425cd17b41bcc8d382ae925b5dbca287f8eb' },
  { name: 'model.safetensors', sha: '14b5eb39cb4ce5666da8ad1f3dc6be4346e9b2d601c073302fa0a31bf7943397' },
];
const IDLE = 120e3;
const hashText = t => crypto.createHash('sha1').update(t).digest('base64').slice(0, 12);

async function download(url, dst, sha) {
  const r = await fetch(url, { headers: { 'User-Agent': 'claude-sessions-manager' }, signal: AbortSignal.timeout(30 * 60e3) });
  if (!r.ok || !r.body) throw new Error(`${path.basename(dst)} : HTTP ${r.status}`);
  const h = crypto.createHash('sha256'), out = fs.createWriteStream(dst + '.part');
  try {
    for await (const c of r.body) { h.update(c); if (!out.write(c)) await new Promise(ok => out.once('drain', ok)); }
  } finally { await new Promise(ok => out.end(ok)); }
  if (h.digest('hex') !== sha) { fs.rmSync(dst + '.part', { force: true }); throw new Error(`empreinte de ${path.basename(dst)} invalide : rien n'est installé`); }
  fs.renameSync(dst + '.part', dst);
}

module.exports = function semantic({ DATA, on, docs, log = () => { } }) {
  const DIR = path.join(DATA, 'memory', 'semantic');
  const FAKE = !!process.env.CSM_SEMANTIC_FAKE;
  const status = { state: 'off', error: '', docs: 0 };
  let worker = null, idle = null, seq = 0;
  const pending = new Map();
  const ready = () => FAKE || (fs.existsSync(path.join(DIR, 'model.i8')) && fs.existsSync(path.join(DIR, 'vocab.txt')));

  // ---------------------------------------------------------------- fil de calcul
  function call(msg) {
    if (!worker) {
      const w = new Worker(path.join(__dirname, 'semantic-worker.js'), { workerData: { dir: DIR, fake: FAKE } });
      w.unref();
      w.on('message', m => { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); if (m.ok) p.ok(m); else p.ko(new Error(m.error)); });
      const dead = e => { if (worker === w) worker = null; for (const p of pending.values()) p.ko(e || new Error('calcul arrêté')); pending.clear(); };
      w.on('error', dead); w.on('exit', () => dead());
      worker = w;
    }
    clearTimeout(idle);
    const id = ++seq, w = worker;
    const done = () => {
      if (pending.size) return;
      clearTimeout(idle);
      idle = setTimeout(() => { if (worker === w) { worker = null; w.terminate(); } }, IDLE); // plus rien à faire : mémoire rendue
      idle.unref?.();
    };
    return new Promise((ok, ko) => { pending.set(id, { ok, ko }); w.postMessage({ id, ...msg }); })
      .then(m => { done(); return m; }, e => { done(); throw e; });
  }
  async function embed(texts) {
    const { vectors } = await call({ op: 'embed', texts });
    return texts.map((_, i) => vectors.subarray(i * D, (i + 1) * D));
  }

  // ---------------------------------------------------------------- modèle
  let preparing = null;
  const prepare = () => preparing || (preparing = (async () => {
    if (ready()) return true;
    fs.mkdirSync(DIR, { recursive: true });
    status.state = 'downloading'; status.error = '';
    for (const f of FILES) {
      const dst = path.join(DIR, f.name);
      if (!fs.existsSync(dst)) await download(`${BASE()}/${f.name}`, dst, f.sha);
    }
    status.state = 'converting';
    await call({ op: 'convert', src: path.join(DIR, 'model.safetensors'), dst: path.join(DIR, 'model.i8'), tok: path.join(DIR, 'tokenizer.json'), vocab: path.join(DIR, 'vocab.txt') });
    for (const f of FILES) fs.rmSync(path.join(DIR, f.name), { force: true }); // gardés : model.i8 (128 Mo) et vocab.txt
    log('[mémoire] recherche par le sens : modèle installé');
    return true;
  })().catch(e => { status.state = 'error'; status.error = e.message; log('[mémoire] recherche par le sens : ' + e.message); return false; })
    .finally(() => { preparing = null; }));

  // ---------------------------------------------------------------- index
  const index = new Map(); // id → { h, v }
  const IDX = path.join(DIR, 'index.json'), BIN = path.join(DIR, 'index.bin');
  try {
    const meta = JSON.parse(fs.readFileSync(IDX, 'utf8')), bin = fs.readFileSync(BIN);
    if (meta.d === D && bin.length === meta.ids.length * D * 4) {
      const all = new Float32Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
      meta.ids.forEach(([id, h], i) => index.set(id, { h, v: all.subarray(i * D, (i + 1) * D) }));
    }
  } catch { }
  function saveIndex() {
    const ids = [...index.entries()], all = new Float32Array(ids.length * D);
    ids.forEach(([, x], i) => all.set(x.v, i * D));
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(BIN + '.tmp', Buffer.from(all.buffer)); fs.renameSync(BIN + '.tmp', BIN);
    fs.writeFileSync(IDX, JSON.stringify({ d: D, ids: ids.map(([id, x]) => [id, x.h]) }));
  }
  let running = null, again = false;
  async function refresh() {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        if (!on() || !(await prepare())) return;
        const list = docs(), seen = new Set();
        const todo = [];
        for (const d of list) { seen.add(d.id); const h = hashText(d.text); if (index.get(d.id)?.h !== h) todo.push({ ...d, h }); }
        let changed = false;
        for (const id of index.keys()) if (!seen.has(id)) { index.delete(id); changed = true; }
        if (todo.length) status.state = 'indexing';
        for (let i = 0; i < todo.length; i += 256) {
          const part = todo.slice(i, i + 256), vs = await embed(part.map(d => d.text));
          part.forEach((d, k) => index.set(d.id, { h: d.h, v: Float32Array.from(vs[k]) }));
          changed = true;
        }
        if (changed) saveIndex();
        status.state = 'ready'; status.error = ''; status.docs = index.size;
      } while (again);
    })().catch(e => { status.state = 'error'; status.error = e.message; log('[mémoire] recherche par le sens : ' + e.message); })
      .finally(() => { running = null; });
    return running;
  }
  let timer = null;
  const schedule = (ms = 30e3) => { clearTimeout(timer); timer = setTimeout(() => refresh().catch(() => { }), ms); timer.unref?.(); };

  // documents les plus proches d'une recherche : [{ id, score }] (cosinus), meilleurs d'abord
  async function search(q, { limit = 50, keep = () => true } = {}) {
    if (!on() || status.state !== 'ready' || !index.size || !String(q || '').trim()) return [];
    const [qv] = await embed([String(q)]);
    const out = [];
    for (const [id, x] of index) {
      if (!keep(id)) continue;
      let s = 0; for (let k = 0; k < D; k++) s += x.v[k] * qv[k];
      out.push({ id, score: s });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }
  const tokenize = texts => call({ op: 'tokenize', texts }).then(m => m.ids); // vérification du découpage (tests)
  return { search, schedule, tokenize, refresh, status: () => ({ ...status, on: on() }), stop: () => { worker?.terminate(); worker = null; } };
};
module.exports.FILES = FILES;
