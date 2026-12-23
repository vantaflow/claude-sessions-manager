'use strict';
// Recherche par mots (BM25) de la mémoire IA : chaque résumé et chaque observation est un document ; un mot de la recherche
// trouve aussi ses variantes (pluriel, terminaisons courantes, début d'un mot plus long : « tuntrust » → « tuntrustapi »).
// Un document qui n'a qu'une partie des mots remonte quand même, après ceux qui les ont tous. Titre et mots-clés pèsent plus
// que le texte. L'index est tenu à jour fiche par fiche : termes numérotés, et par fiche un seul tableau d'entiers.
const MAX_TERMS = 32; // termes d'une recherche

const norm = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// découpage : d'abord sur la ponctuation ASCII (dix fois plus rapide), puis avec les classes Unicode pour les seuls morceaux qui
// ont encore un caractère non ASCII ; même résultat qu'en un seul découpage Unicode
const words = q => {
  const out = [];
  for (const w of norm(q).split(/[^a-z0-9_./\u0080-\uffff-]+/)) {
    if (/[\u0080-\uffff]/.test(w)) out.push(...w.split(/[^\p{L}\p{N}_./-]+/u)); else out.push(w);
  }
  return out.filter(w => w.length > 1);
};
// mots courants sans intérêt pour la recherche (français, anglais)
const STOP = new Set('le la les un une des du de d l et ou a au aux en dans pour par sur avec sans ce cet cette ces qui que quoi dont est sont etait ete pas ne plus on il elle ils se sa son ses leur the and or of to in on for with is are was be it this that'.split(' '));
// racine simple : pluriels et terminaisons courantes (français, anglais), mots de 5 lettres et plus
const stem = w => (w.length < 5 || /\d/.test(w) ? w : w.replace(/(ements|ement|ations|ation|euses|euse|eurs|eur|ions|ees|ee|ing|ed|es|s|x|e)$/, '') || w);
// un mot découpé dans un long texte garderait ce texte entier en mémoire (V8) : recopié
const own = t => (t.length < 13 ? t : Buffer.from(t).toString());
// termes d'un texte : mots découpés aussi sur . / - _ (chemins, noms de fichiers), sans les mots vides
const pieces = w => (/[./_-]/.test(w) ? [w, ...w.split(/[./_-]+/).filter(x => x.length > 1)] : [w]);
const split = q => words(q).flatMap(pieces);
const terms = q => split(q).filter(w => !STOP.has(w)).map(stem);
// index : mots vides gardés (poids très faible en BM25), pour une recherche qui n'a que des mots vides
// termes d'un mot gardés (les mêmes reviennent sans cesse) : MEMO mots au plus, puis tout est oublié
const MEMO = 50e3, memo = new Map();
function docTerms(q) {
  const out = [];
  for (const w of words(q)) {
    let ts = memo.get(w);
    if (!ts) {
      ts = pieces(w).map(stem);
      if (w.length <= 40) { if (memo.size >= MEMO) memo.clear(); memo.set(own(w), ts.map(own)); }
    }
    for (const t of ts) out.push(t);
  }
  return out;
}

// termes d'une fiche : un document { len, tf (terme → poids) } pour le résumé, puis un par observation. Générateur (une étape
// par document). pairs : couples document-terme ; au-delà de max, arrêt et { over: true }
function* analyze(e, max = Infinity) {
  const docs = []; let pairs = 0;
  const add = fields => {
    const tf = new Map(); let len = 0;
    for (const [text, w] of fields) for (const t of docTerms(text)) { tf.set(t, (tf.get(t) || 0) + w); len += w; }
    docs.push({ len, tf }); pairs += tf.size;
  };
  const s = e.summary, where = String(e.project || '').split(/[\\/]/).filter(Boolean).slice(-2).join(' ');
  add([[s.title, 3], [e.sessionName || '', 3], [[s.request, s.state, s.next].join(' '), 1], [where, 1]]);
  for (const o of e.obs) {
    yield;
    add([[o.title, 3], [o.keywords.join(' '), 2], [[o.body, ...(o.files || [])].join(' '), 1]]);
    if (pairs > max) return { docs: [], pairs, over: true };
  }
  return { docs, pairs, over: pairs > max };
}

// maxPairs, maxTerms, maxChars : bornes de l'index (couples document-terme, termes distincts et leurs caractères)
function create({ maxPairs = Infinity, maxTerms = Infinity, maxChars = Infinity } = {}) {
  const ids = new Map(), names = [], free = [];
  let df = new Uint32Array(1024);
  const cards = new Map(); // fiche → { e, data } ; data, par document : nombre de termes, longueur, puis (terme, poids)…
  const total = { docs: 0, len: 0, pairs: 0, chars: 0 };

  function idOf(t) {
    const known = ids.get(t);
    if (known !== undefined) return known;
    const name = own(t), id = free.length ? free.pop() : names.length;
    names[id] = name; ids.set(name, id); total.chars += name.length;
    if (id >= df.length) { const more = new Uint32Array(df.length * 2); more.set(df); df = more; }
    df[id] = 0;
    return id;
  }
  function* pairsOf(data) { for (let p = 0; p < data.length;) { const n = data[p]; p += 2; for (let k = 0; k < n; k++, p += 2) yield data[p]; } }
  function drop(id) {
    const c = cards.get(id);
    if (!c) return;
    for (let p = 0; p < c.data.length;) {
      const n = c.data[p]; total.docs--; total.len -= c.data[p + 1]; total.pairs -= n; p += 2;
      for (let k = 0; k < n; k++, p += 2) {
        const t = c.data[p];
        if (--df[t] === 0) { ids.delete(names[t]); total.chars -= names[t].length; names[t] = undefined; free.push(t); }
      }
    }
    cards.delete(id);
  }
  function put(e, a) {
    const data = new Uint32Array(a.docs.reduce((n, d) => n + 2 + 2 * d.tf.size, 0));
    // nouveaux termes comptés avant de retirer l'ancienne version : ceux qu'elles partagent gardent leur numéro
    let p = 0;
    for (const d of a.docs) {
      data[p++] = d.tf.size; data[p++] = d.len;
      for (const [t, w] of d.tf) { const id = idOf(t); df[id]++; data[p++] = id; data[p++] = w; }
    }
    drop(e.id);
    total.docs += a.docs.length; total.pairs += a.pairs; for (const d of a.docs) total.len += d.len;
    cards.set(e.id, { e, data });
  }
  // la fiche tient-elle dans les bornes, à la place de sa version précédente ? Ce qui réduit l'index est toujours accepté
  function fits(id, a) {
    if (a.over) return false;
    const old = cards.get(id)?.data;
    let was = 0, freed = 0, freedChars = 0, added = 0, addedChars = 0;
    const next = new Set(); for (const d of a.docs) for (const t of d.tf.keys()) next.add(t);
    if (old) {
      const mine = new Map(); for (const t of pairsOf(old)) { was++; mine.set(t, (mine.get(t) || 0) + 1); }
      for (const [t, n] of mine) if (df[t] === n && !next.has(names[t])) { freed++; freedChars += names[t].length; }
    }
    for (const t of next) if (!ids.has(t)) { added++; addedChars += t.length; }
    return !((a.pairs > was && total.pairs - was + a.pairs > maxPairs) || (added > freed && ids.size - freed + added > maxTerms)
      || (addedChars > freedChars && total.chars - freedChars + addedChars > maxChars));
  }

  // mots de la recherche → groupes de termes de l'index (même racine, ou commençant par le mot) : mask[terme] = groupes (un
  // bit chacun), ref[groupe] = longueur du premier terme ; une variante d'une autre longueur compte pour 0,8
  function expand(ws, entries) {
    const mask = new Uint32Array(names.length), found = new Set(), ref = [], starts = new Map();
    ws.forEach((w, g) => {
      const id = ids.get(w);
      if (id !== undefined) { mask[id] |= 1 << g; found.add(g); ref[g] = w.length; }
      if (w.length >= 4) { const k = w.slice(0, 4); starts.set(k, [...(starts.get(k) || []), g]); }
    });
    if (starts.size) for (let t = 0; t < names.length; t++) {
      const v = names[t];
      if (v === undefined || v.length < 5) continue;
      const gs = starts.get(v.slice(0, 4));
      if (gs) for (const g of gs) if (v.length > ws[g].length && v.startsWith(ws[g])) { mask[t] |= 1 << g; found.add(g); }
    }
    // mot absent de l'index : son premier terme est celui qui apparaît en premier dans les fiches
    let left = 0; for (const g of found) if (ref[g] === undefined) left |= 1 << g;
    for (const e of left ? entries : []) {
      const data = cards.get(e.id)?.data || [];
      for (let p = 0; p < data.length && left;) {
        const n = data[p]; p += 2;
        for (let k = 0; k < n && left; k++, p += 2) {
          const m = mask[data[p]] & left;
          if (m) { for (const g of found) if (m & (1 << g)) ref[g] = names[data[p]].length; left &= ~m; }
        }
      }
      if (!left) break;
    }
    return { mask, ref, groups: [...found].sort((a, b) => a - b) };
  }

  // entries : fiches dans l'ordre du magasin (départage les égalités)
  function search(entries, q, { project, type, since = 0, limit = 10 } = {}) {
    // que des mots vides (« sans », « pour ») : cherchés quand même plutôt que tout renvoyer
    const ts = terms(q), ws = [...new Set(ts.length ? ts : docTerms(q))].slice(0, MAX_TERMS);
    const { mask, ref, groups } = expand(ws, entries);
    if (ws.length && !groups.length) return [];
    const N = total.docs, avg = total.len / Math.max(1, N), K1 = 1.2, B = 0.75, best = new Float64Array(MAX_TERMS);
    const max = Math.max(1, Math.min(50, limit)), top = [], now = Date.now();
    // sans mots : les plus récents ; sinon le score, un peu baissé avec l'âge (−4 % par semaine, −30 % au plus). Seuls les
    // meilleurs sont gardés, dans l'ordre d'un tri stable
    const after = (a, b) => ((ws.length ? b.key - a.key : 0) || b.date - a.date) <= 0; // b reste après a
    const keep = h => {
      if (top.length === max && after(top[max - 1], h)) return;
      let i = top.length; while (i && !after(top[i - 1], h)) i--;
      top.splice(i, 0, h); if (top.length > max) top.pop();
    };
    for (const entry of entries) {
      const c = cards.get(entry.id);
      if (!c) continue;
      const { e, data } = c;
      if ((project && e.project !== project) || e.updated < since) continue;
      for (let p = 0, i = -1; p < data.length; i++) {
        const n = data[p], len = data[p + 1], o = i < 0 ? null : e.obs[i], from = p + 2;
        p = from + 2 * n;
        if (type === 'resume' ? o : type ? !o || o.type !== type : false) continue;
        let score = 0, matched = 0;
        if (ws.length) {
          best.fill(0);
          for (let k = from; k < p; k += 2) {
            const m = mask[data[k]];
            if (!m) continue;
            const t = data[k], f = data[k + 1], idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
            for (const g of groups) if (m & (1 << g)) best[g] = Math.max(best[g], idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * len / avg)) * (names[t].length === ref[g] ? 1 : 0.8));
          }
          for (const g of groups) if (best[g]) { score += best[g]; matched++; }
          if (!matched) continue;
          // tous les mots trouvés d'abord : la part des mots présents pèse fort
          score *= (matched / ws.length) ** 2;
        }
        const date = o ? o.createdAt || e.updated : e.updated;
        keep({ e, o, score, date, key: score * (1 - Math.min(0.3, (now - date) / 6048e5 * 0.04)) });
      }
    }
    return top.map(({ e, o, score, date }) => (o
      ? { id: o.id, kind: 'observation', type: o.type, title: o.title, date, machine: e.machine, project: e.project, score }
      : { id: e.id, kind: 'resume', title: e.summary.title, date, machine: e.machine, project: e.project, score }));
  }
  return { put, drop, fits, search, has: id => cards.has(id), size: () => ({ ...total, terms: ids.size }) };
}

module.exports = { create, analyze, norm, words };
