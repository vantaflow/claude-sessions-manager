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
//
// Deux pièces, pour le service mémoire du serveur (memory-server/) qui tient un index par espace : model() (dossier
// du modèle et fil de calcul, partagés ; gardé chaud avec idle: Infinity ; download: false = jamais téléchargé,
// état « missing » sans modèle) et index() (vecteurs d'un ensemble de documents, dans son dossier). L'app assemble
// les deux dans un même dossier (export par défaut, inchangé).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { atOnce, sliced } = require('./pace');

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

// ---------------------------------------------------------------- modèle et fil de calcul (partagés)
function model({ dir, idle = IDLE, fake = false, download: canDownload = true, log = () => { } }) {
  let worker = null, timer = null, seq = 0, started = 0;
  const pending = new Map();
  const st = { state: 'off', error: '' };
  const ready = () => fake || (fs.existsSync(path.join(dir, 'model.i8')) && fs.existsSync(path.join(dir, 'vocab.txt')));

  function call(msg) {
    if (!worker) {
      const w = new Worker(path.join(__dirname, 'semantic-worker.js'), { workerData: { dir, fake } });
      w.unref(); started++;
      w.on('message', m => { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); if (m.ok) p.ok(m); else p.ko(new Error(m.error)); });
      const dead = e => { if (worker === w) worker = null; for (const p of pending.values()) p.ko(e || new Error('calcul arrêté')); pending.clear(); };
      w.on('error', dead); w.on('exit', () => dead());
      worker = w;
    }
    clearTimeout(timer);
    const id = ++seq, w = worker;
    const done = () => {
      if (pending.size || idle === Infinity) return; // gardé chaud (service) : jamais arrêté faute de travail
      clearTimeout(timer);
      timer = setTimeout(() => { if (worker === w) { worker = null; w.terminate(); } }, idle); // plus rien à faire : mémoire rendue
      timer.unref?.();
    };
    return new Promise((ok, ko) => { pending.set(id, { ok, ko }); w.postMessage({ id, ...msg }); })
      .then(m => { done(); return m; }, e => { done(); throw e; });
  }
  async function embed(texts) {
    const { vectors } = await call({ op: 'embed', texts });
    return texts.map((_, i) => vectors.subarray(i * D, (i + 1) * D));
  }

  // préparation (téléchargement, conversion) : une seule à la fois ; sinks = états des index qui l'attendent
  let preparing = null;
  const sinks = new Set();
  const set = (state, error = '') => { st.state = state; st.error = error; for (const s of sinks) { s.state = state; s.error = error; } };
  function prepare(sink) {
    if (!preparing && ready()) return Promise.resolve(true);
    if (!preparing && !canDownload) { st.state = 'missing'; return Promise.resolve(false); }
    if (sink) { sinks.add(sink); if (preparing) { sink.state = st.state; sink.error = st.error; } }
    return preparing || (preparing = (async () => {
      fs.mkdirSync(dir, { recursive: true });
      set('downloading');
      for (const f of FILES) {
        const dst = path.join(dir, f.name);
        if (!fs.existsSync(dst)) await download(`${BASE()}/${f.name}`, dst, f.sha);
      }
      set('converting');
      await call({ op: 'convert', src: path.join(dir, 'model.safetensors'), dst: path.join(dir, 'model.i8'), tok: path.join(dir, 'tokenizer.json'), vocab: path.join(dir, 'vocab.txt') });
      for (const f of FILES) fs.rmSync(path.join(dir, f.name), { force: true }); // gardés : model.i8 (128 Mo) et vocab.txt
      st.state = 'ready';
      log('[mémoire] recherche par le sens : modèle installé');
    })().then(() => true).catch(e => { set('error', e.message); log('[mémoire] recherche par le sens : ' + e.message); return false; })
      .finally(() => { preparing = null; sinks.clear(); }));
  }
  return {
    call, embed, prepare, ready,
    tokenize: texts => call({ op: 'tokenize', texts }).then(m => m.ids), // vérification du découpage (tests)
    starts: () => started, // fils de calcul lancés depuis le début (service : 1 attendu)
    state: () => ({ state: preparing ? st.state : ready() ? 'ready' : !canDownload ? 'missing' : st.state, error: st.error }),
    stop: () => { clearTimeout(timer); worker?.terminate(); worker = null; },
  };
}

// ---------------------------------------------------------------- index d'un ensemble de documents
// vecteurs par blocs de BLOCK lignes : ni copie entière quand l'index grandit, ni second exemplaire pour l'écrire ou le lire
const BLOCK = 1024, ROW = D * 4;
function rows() {
  const at = new Map(), ids = [], hs = [], blocks = []; // document → ligne ; identifiant et empreinte par ligne
  const vec = i => blocks[Math.floor(i / BLOCK)].subarray((i % BLOCK) * D, (i % BLOCK + 1) * D);
  const push = (id, h) => { const i = ids.length; if (i === blocks.length * BLOCK) blocks.push(new Float32Array(BLOCK * D)); at.set(id, i); ids.push(id); hs.push(h); return i; };
  return {
    ids, hs, blocks, push, size: () => ids.length, hash: id => { const i = at.get(id); return i === undefined ? '' : hs[i]; },
    set(id, h, v) { let i = at.get(id); if (i === undefined) i = push(id, h); hs[i] = h; vec(i).set(v); },
    // la dernière ligne prend la place de celle retirée
    delete(id) {
      const i = at.get(id), last = ids.length - 1;
      if (i === undefined) return false;
      if (i !== last) { vec(i).set(vec(last)); ids[i] = ids[last]; hs[i] = hs[last]; at.set(ids[i], i); }
      at.delete(id); ids.pop(); hs.pop();
      if (ids.length <= (blocks.length - 1) * BLOCK) blocks.pop();
      return true;
    },
    clear() { at.clear(); ids.length = 0; hs.length = 0; blocks.length = 0; },
  };
}

// docs : documents [{ id, text }] ; ou entries (fiches vivantes) et docsOf (documents d'une fiche) : seules les fiches
// changées depuis le dernier passage sont relues (service mémoire).
// saveMs : délai entre deux écritures des fichiers (0 : à chaque changement) ; ce qui n'est pas écrit est recalculé au
// prochain chargement. early : vecteurs déjà connus utilisés dès le chargement et pendant un calcul.
// lazy : fichiers lus par load() (par tranches), pas ici.
function index({ dir, model: m, on, docs, entries, docsOf, saveMs = 0, early = false, lazy = false, log = () => { } }) {
  const status = { state: 'off', error: '', docs: 0 };
  const index = rows();
  const IDX = path.join(dir, 'index.json'), BIN = path.join(dir, 'index.bin');
  // closed : dossier en cours d'effacement (purge d'un espace, memory-server/) ; plus aucun calcul ni aucune écriture
  // halted : espace libéré ; le calcul s'arrête au lot suivant, ce qui est déjà calculé est écrit, la suite reprendra de là
  let running = null, again = false, closed = false, halted = false;
  // index.json lu par morceaux (12 Mo pour 200 000 documents) : « "],[" » ne peut pas se trouver dans une chaîne JSON, où un
  // guillemet est toujours précédé d'une barre oblique inverse
  function* readMeta() {
    const raw = fs.readFileSync(IDX, 'utf8'), head = `{"d":${D},"ids":[`;
    if (!raw.startsWith(head + '["') || !raw.endsWith('"]]}')) return JSON.parse(raw);
    const ids = [], end = raw.length - 2;
    for (let from = head.length; from < end;) {
      const cut = raw.indexOf('"],["', from + 256e3), to = cut < 0 ? end : cut + 2;
      for (const x of JSON.parse(`[${raw.slice(from, to)}]`)) ids.push(x);
      from = to + 1;
      yield;
    }
    return { d: D, ids };
  }
  function* read() {
    let fd;
    try {
      const meta = yield* readMeta();
      yield;
      fd = fs.openSync(BIN, 'r');
      if (meta.d !== D || fs.fstatSync(fd).size !== meta.ids.length * ROW) return;
      for (let i = 0; i < meta.ids.length; i += BLOCK) {
        if (closed) return;
        const part = meta.ids.slice(i, i + BLOCK);
        for (const [id, h] of part) index.push(id, h);
        const b = index.blocks.at(-1), want = part.length * ROW;
        for (let got = 0; got < want;) { const n = fs.readSync(fd, b, got, want - got, i * ROW + got); if (!n) throw new Error('index tronqué'); got += n; }
        yield;
      }
    } catch { index.clear(); } finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  if (!lazy) atOnce(read());
  // fichiers lisibles par le seul compte du service ou de l'app (0600), écrits à côté puis renommés ensemble ; closed vérifié
  // à chaque étape : une étape ne rend jamais la main au milieu d'une écriture
  let dirty = false, savedAt = 0;
  function* write() {
    if (closed) return;
    fs.mkdirSync(dir, { recursive: true });
    const n = index.size(), fds = [];
    const openTmp = f => { const fd = fs.openSync(f + '.tmp', 'w', 0o600); fds.push(fd); return fd; };
    const put = (fd, b) => { for (let o = 0; o < b.length;) o += fs.writeSync(fd, b, o, b.length - o); };
    try {
      const bin = openTmp(BIN), idx = openTmp(IDX);
      for (let i = 0; i < n; i += BLOCK) {
        const b = index.blocks[i / BLOCK];
        put(bin, new Uint8Array(b.buffer, 0, Math.min(BLOCK, n - i) * ROW));
        const part = []; for (let k = i; k < Math.min(n, i + BLOCK); k++) part.push(JSON.stringify([index.ids[k], index.hs[k]]));
        put(idx, Buffer.from((i ? ',' : `{"d":${D},"ids":[`) + part.join(',')));
        yield;
        if (closed) return;
      }
      put(idx, Buffer.from(n ? ']}' : `{"d":${D},"ids":[]}`));
    } finally { for (const fd of fds) fs.closeSync(fd); }
    fs.renameSync(BIN + '.tmp', BIN); fs.renameSync(IDX + '.tmp', IDX);
    dirty = false; savedAt = Date.now();
  }
  // documents à calculer, retirés ensuite ceux qui n'existent plus. Générateur : { id, text, h } ou rien (étape sans travail)
  const known = new Map(); // fiche → { e, ids } au dernier passage
  let whole = false;       // premier passage fait : lignes de l'index sans fiche retirées
  function* changes() {
    if (!entries) { for (const d of docs()) { const h = hashText(d.text); yield index.hash(d.id) === h ? null : { ...d, h }; } return; }
    for (const e of entries()) {
      const k = known.get(e.id);
      if (k?.e === e) continue;
      const ids = [];
      for (const d of docsOf(e)) { ids.push(d.id); const h = hashText(d.text); yield index.hash(d.id) === h ? null : { ...d, h }; }
      const now = new Set(ids);
      for (const id of k?.ids || []) if (!now.has(id) && index.delete(id)) dirty = true;
      known.set(e.id, { e, ids });
    }
  }
  function* clean() {
    if (entries && whole) {
      const live = new Set(entries().map(e => e.id));
      for (const [id, k] of known) if (!live.has(id)) { for (const d of k.ids) if (index.delete(d)) dirty = true; known.delete(id); yield; }
      return;
    }
    const seen = new Set(entries ? [...known.values()].flatMap(k => k.ids) : docs().map(d => d.id));
    for (let i = index.size() - 1; i >= 0; i--) { if (!seen.has(index.ids[i])) { index.delete(index.ids[i]); dirty = true; } if (i % 1000 === 0) yield; }
    whole = true;
  }
  // un lot : 256 documents ou LOT caractères (le fil de calcul est partagé : jamais retenu longtemps par un seul index)
  const LOT = 100e3;
  function* batch(it) {
    const out = []; let chars = 0;
    for (;;) {
      const s = it.next();
      if (s.done) return { out, end: true };
      if (s.value) { out.push(s.value); chars += s.value.text.length; if (out.length === 256 || chars > LOT) return { out, end: false }; }
      yield;
    }
  }
  async function pass() {
    const it = changes();
    for (let end = false; !end;) {
      const b = await sliced(batch(it));
      if (closed) return;
      end = b.end;
      if (!b.out.length) continue;
      status.state = 'indexing';
      const vs = await m.embed(b.out.map(d => d.text));
      if (closed) return;
      b.out.forEach((d, k) => index.set(d.id, d.h, vs[k]));
      dirty = true;
      if (halted) return;
    }
    await sliced(clean());
  }
  async function refresh() {
    if (closed) return running || undefined;
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false; halted = false;
        if (!on() || !(await m.prepare(status)) || closed) return;
        await pass();
        if (closed) return;
        status.state = halted ? 'off' : 'ready'; status.error = ''; status.docs = index.size();
        if (dirty && (halted || Date.now() - savedAt >= saveMs)) await sliced(write());
      } while (again && !closed && !halted);
    })().catch(e => { status.state = 'error'; status.error = e.message; known.clear(); whole = false; log('[mémoire] recherche par le sens : ' + e.message); })
      .finally(() => { running = null; });
    return running;
  }
  let timer = null;
  const schedule = (ms = 30e3) => { clearTimeout(timer); if (closed) return; timer = setTimeout(() => refresh().catch(() => { }), ms); timer.unref?.(); };

  // documents les plus proches d'une recherche : [{ id, score }] (cosinus), meilleurs d'abord. keep (coûteux) n'est appelé
  // que sur les meilleurs, par tranches de plus en plus grandes
  async function search(q, { limit = 50, keep = () => true } = {}) {
    if (!on() || (status.state !== 'ready' && !(early && m.ready())) || !index.size() || !String(q || '').trim()) return [];
    const [qv] = await m.embed([String(q)]);
    const n = index.size(), scores = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const b = index.blocks[Math.floor(i / BLOCK)], o = (i % BLOCK) * D;
      let s = 0; for (let k = 0; k < D; k++) s += b[o + k] * qv[k];
      scores[i] = s;
    }
    const out = [];
    for (let from = 0, want = limit * 4; from < n; want *= 8) {
      const top = best(scores, Math.min(n, want));
      for (; from < top.length; from++) { const id = index.ids[top[from]]; if (keep(id)) { out.push({ id, score: scores[top[from]] }); if (out.length === limit) return out; } }
    }
    return out;
  }
  // fermeture définitive avant effacement du dossier : rien n'est plus écrit dès le retour ; promesse finie quand le calcul en
  // cours, abandonné, est terminé
  const close = () => { closed = true; again = false; clearTimeout(timer); return running || Promise.resolve(); };
  // stop : minuteur retiré, vecteurs laissés au ramasse-miettes ; le modèle (partagé) n'est jamais arrêté ici
  // flush : ce que saveMs a retardé est écrit maintenant (espace libéré), si la dernière écriture date d'au moins min
  const flush = (min = 0) => { if (dirty && Date.now() - savedAt >= min && !running && !closed && status.state === 'ready') running = sliced(write()).catch(e => log('[mémoire] index non écrit : ' + e.message)).finally(() => { running = null; }); };
  const halt = () => { clearTimeout(timer); halted = true; again = false; flush(); };
  return { search, halt, schedule, tokenize: m.tokenize, refresh, load: () => sliced(read()), flush, status: () => ({ ...status, on: on() }), stop: () => { clearTimeout(timer); }, close, busy: () => !!running, idle: () => running || Promise.resolve() };
}
// lignes des k meilleurs scores, du meilleur au moins bon (à égalité, la plus ancienne ligne d'abord) : tas des k gardés, le
// moins bon en tête
function best(scores, k) {
  const heap = [], worse = (a, b) => scores[a] < scores[b] || (scores[a] === scores[b] && a > b);
  const down = i => { for (;;) { let c = 2 * i + 1; if (c >= heap.length) return; if (c + 1 < heap.length && worse(heap[c + 1], heap[c])) c++; if (!worse(heap[c], heap[i])) return; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } };
  for (let i = 0; i < scores.length; i++) {
    if (heap.length < k) { heap.push(i); for (let c = i, p; c && worse(heap[c], heap[p = (c - 1) >> 1]); c = p) [heap[c], heap[p]] = [heap[p], heap[c]]; }
    else if (worse(heap[0], i)) { heap[0] = i; down(0); }
  }
  return heap.sort((a, b) => scores[b] - scores[a] || a - b);
}

// index déjà construit dans ce dossier (mémoire centrale, D-8′ : gardé et tenu à jour s'il existe, jamais créé tant
// que la mémoire centrale cherche pour cette machine)
const hasIndex = dir => fs.existsSync(path.join(dir, 'index.json')) && fs.existsSync(path.join(dir, 'index.bin'));

// ---------------------------------------------------------------- app : modèle et index dans <données>/memory/semantic
module.exports = function semantic({ DATA, on, docs, log = () => { } }) {
  const DIR = path.join(DATA, 'memory', 'semantic');
  const m = model({ dir: DIR, idle: IDLE, fake: !!process.env.CSM_SEMANTIC_FAKE, download: true, log });
  const ix = index({ dir: DIR, model: m, on, docs, log });
  return { ...ix, model: m, stop: m.stop, exists: () => hasIndex(DIR) };
};
module.exports.hasIndex = hasIndex;
module.exports.FILES = FILES;
module.exports.model = model;
module.exports.index = index;
