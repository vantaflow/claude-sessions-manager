'use strict';
// Calcul des vecteurs de la recherche par le sens (lib/memai/semantic.js), dans un fil à part : le modèle (environ
// 250 Mo en mémoire) n'est chargé qu'ici, et ce fil s'arrête quand il n'a plus rien à faire.
//
// Modèle à vecteurs statiques (model2vec, potion-multilingual-128M, licence MIT) : le vecteur d'un texte est la
// moyenne des vecteurs de ses mots (table de 500 353 × 256, gardée en int8 avec une échelle par ligne), normalisée.
// Aucun réseau de neurones à faire tourner : 0,5 ms par fiche.
//
// Messages : { id, op: 'convert', src, dst, tok, vocab } (safetensors float32 → int8, tokenizer.json → vocab.txt) ;
// { id, op: 'embed', texts } → vecteurs ; { id, op: 'tokenize', texts } → identifiants (vérification).
// Tests (CSM_SEMANTIC_FAKE) : vecteurs tirés des mots eux-mêmes, sans modèle.
const fs = require('fs');
const path = require('path');
const { parentPort, workerData } = require('worker_threads');

const DIR = workerData.dir;
const FAKE = !!workerData.fake;
const D = 256;
let model = null; // { pool, off, len, score, table, mask, R, scale, q }
const MAXLEN = 24; // morceaux plus longs ignorés au découpage (rares : écart négligeable sur la moyenne des vecteurs)

// Découpage du tokenizer du modèle (Unigram, celui de bge-m3), refait ici : le tokenizer de Hugging Face prend 500 Mo
// de mémoire pour ses 500 353 morceaux. Ici, les morceaux sont rangés à la suite dans un tableau de caractères, avec
// une table de hachage (adressage ouvert) : environ 30 Mo. Normalisation : NFKC, ponctuation ASCII isolée par des
// espaces, espaces regroupés ; « ▁ » au début de chaque mot (Metaspace) ; découpage le plus probable (Viterbi).
const normalize = t => String(t).normalize('NFKC').replaceAll(/[!-/:-@[-`{-~]/g, c => ` ${c} `).replaceAll(/\s+/g, ' ').trim();
const FNV = 2166136261;
function find(s, i, l, h) {
  const { pool, off, len, table, mask } = model;
  for (let slot = (h >>> 0) & mask; ; slot = (slot + 1) & mask) {
    const id = table[slot];
    if (id < 0) return -1;
    if (len[id] !== l) continue;
    let k = 0; const o = off[id];
    while (k < l && pool[o + k] === s.charCodeAt(i + k)) k++;
    if (k === l) return id;
  }
}
function tokenize(text) {
  const { score } = model;
  const s = '▁' + normalize(text).slice(0, 4000).replaceAll(' ', '▁');
  const n = s.length, best = new Float64Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), tok = new Int32Array(n + 1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === -Infinity) continue;
    let one = false, h = FNV;
    for (let l = 1; l <= MAXLEN && i + l <= n; l++) {
      h = Math.imul(h ^ s.charCodeAt(i + l - 1), 16777619);
      const id = find(s, i, l, h);
      if (id < 0) continue;
      if (l === 1) one = true;
      const c = best[i] + score[id];
      if (c > best[i + l]) { best[i + l] = c; from[i + l] = i; tok[i + l] = id; }
    }
    if (!one && best[i] - 20 > best[i + 1]) { best[i + 1] = best[i] - 20; from[i + 1] = i; tok[i + 1] = 1; } // caractère inconnu : [UNK]
  }
  const ids = [];
  for (let j = n; j > 0; j = from[j]) ids.push(tok[j]);
  return ids.reverse();
}

function load() {
  if (model) return model;
  const text = fs.readFileSync(path.join(DIR, 'vocab.txt'), 'utf8');
  const R = text.split('\n').length;
  const off = new Int32Array(R), len = new Int32Array(R), score = new Float32Array(R);
  const pool = new Uint16Array(text.length); // un peu trop grand : recopié à la bonne taille à la fin
  let size = 1; while (size < R * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1), mask = size - 1;
  let p = 0, id = 0;
  for (let a = 0; a <= text.length && id < R; id++) {
    let b = text.indexOf('\n', a); if (b < 0) b = text.length;
    const t = text.lastIndexOf('\t', b);
    off[id] = p; len[id] = Math.max(0, t - a); score[id] = Number(text.slice(t + 1, b));
    let h = FNV;
    for (let k = a; k < t; k++) { const c = text.charCodeAt(k); pool[p++] = c; h = Math.imul(h ^ c, 16777619); }
    if (len[id] > 0) { let slot = (h >>> 0) & mask; while (table[slot] >= 0) slot = (slot + 1) & mask; table[slot] = id; }
    a = b + 1;
  }
  // vecteurs du modèle : lus à la demande (seuls les morceaux rencontrés), pas les 128 Mo d'un coup
  const fd = fs.openSync(path.join(DIR, 'model.i8'), 'r');
  const head = Buffer.alloc(8); fs.readSync(fd, head, 0, 8, 0);
  const rows = head.readUInt32LE(0), dim = head.readUInt32LE(4);
  if (dim !== D) { fs.closeSync(fd); throw new Error(`modèle inattendu (${dim} dimensions)`); }
  const sb = Buffer.alloc(rows * 4); fs.readSync(fd, sb, 0, rows * 4, 8);
  const scale = new Float32Array(sb.buffer, sb.byteOffset, rows);
  model = { pool: pool.slice(0, p), off, len, score, table, mask, R: rows, scale, fd, rowsAt: 8 + rows * 4, cache: new Map() };
  return model;
}

// tokenizer.json → vocab.txt : une ligne par morceau (morceau, tabulation, score), dans l'ordre des identifiants
function vocabFile(src, dst) {
  const m = JSON.parse(fs.readFileSync(src, 'utf8')).model;
  if (m?.type !== 'Unigram' || !Array.isArray(m.vocab)) throw new Error('tokenizer inattendu');
  fs.writeFileSync(dst + '.tmp', m.vocab.map(([p, sc]) => `${/[\t\n]/.test(p) ? '' : p}\t${sc}`).join('\n'));
  fs.renameSync(dst + '.tmp', dst);
}

// safetensors (8 octets de longueur d'en-tête, en-tête JSON, données float32) → model.i8 : R, D, échelles, int8.
// Lu par morceaux : jamais les 512 Mo en mémoire d'un coup.
function convert(src, dst) {
  const fd = fs.openSync(src, 'r');
  try {
    const len = Buffer.alloc(8); fs.readSync(fd, len, 0, 8, 0);
    const hl = Number(len.readBigUInt64LE(0));
    const hb = Buffer.alloc(hl); fs.readSync(fd, hb, 0, hl, 8);
    const meta = JSON.parse(hb.toString()).embeddings;
    if (!meta || meta.dtype !== 'F32' || meta.shape[1] !== D) throw new Error('format du modèle inattendu');
    const R = meta.shape[0], base = 8 + hl + meta.data_offsets[0];
    const scale = new Float32Array(R), q = new Int8Array(R * D);
    const ROWS = 4096, chunk = Buffer.alloc(ROWS * D * 4);
    for (let r0 = 0; r0 < R; r0 += ROWS) {
      const n = Math.min(ROWS, R - r0);
      fs.readSync(fd, chunk, 0, n * D * 4, base + r0 * D * 4);
      const f = new Float32Array(chunk.buffer, chunk.byteOffset, n * D);
      for (let i = 0; i < n; i++) {
        let m = 0; for (let k = 0; k < D; k++) m = Math.max(m, Math.abs(f[i * D + k]));
        const s = m / 127 || 1; scale[r0 + i] = s;
        for (let k = 0; k < D; k++) q[(r0 + i) * D + k] = Math.round(f[i * D + k] / s);
      }
    }
    const head = Buffer.alloc(8); head.writeUInt32LE(R, 0); head.writeUInt32LE(D, 4);
    fs.writeFileSync(dst + '.tmp', Buffer.concat([head, Buffer.from(scale.buffer), Buffer.from(q.buffer)]));
    fs.renameSync(dst + '.tmp', dst);
  } finally { fs.closeSync(fd); }
}

function row(id) {
  const { cache, fd, rowsAt } = model;
  let r = cache.get(id);
  if (!r) { const b = Buffer.alloc(D); fs.readSync(fd, b, 0, D, rowsAt + id * D); r = new Int8Array(b.buffer, b.byteOffset, D); cache.set(id, r); }
  return r;
}
function fakeVector(text) {
  const a = new Float32Array(D);
  for (const w of String(text).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(x => x.length > 2)) {
    let h = 2166136261; for (const c of w.slice(0, 5)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); // 5 premières lettres : variantes proches
    a[(h >>> 0) % D] += 1;
  }
  return a;
}
function embed(text) {
  let a;
  if (FAKE) a = fakeVector(text);
  else {
    const { R, scale } = load();
    a = new Float32Array(D);
    for (const id of tokenize(text).slice(0, 512)) {
      if (id < 0 || id >= R) continue;
      const r = row(id), s = scale[id];
      for (let k = 0; k < D; k++) a[k] += r[k] * s;
    }
  }
  let n = 0; for (let k = 0; k < D; k++) n += a[k] * a[k];
  n = Math.sqrt(n) || 1; for (let k = 0; k < D; k++) a[k] /= n;
  return a;
}

parentPort.on('message', m => {
  try {
    if (m.op === 'convert') { convert(m.src, m.dst); vocabFile(m.tok, m.vocab); parentPort.postMessage({ id: m.id, ok: true }); return; }
    if (m.op === 'tokenize') { load(); parentPort.postMessage({ id: m.id, ok: true, ids: m.texts.map(tokenize) }); return; }
    if (m.op === 'embed') {
      const out = new Float32Array(m.texts.length * D);
      m.texts.forEach((t, i) => out.set(embed(t), i * D));
      parentPort.postMessage({ id: m.id, ok: true, vectors: out }, [out.buffer]);
      return;
    }
    parentPort.postMessage({ id: m.id, ok: false, error: 'opération inconnue' });
  } catch (e) { parentPort.postMessage({ id: m.id, ok: false, error: e.message }); }
});
