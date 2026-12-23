'use strict';
// Recherche par mots d'origine (index refait en entier à chaque changement), gardée telle quelle comme référence : l'index
// tenu à jour fiche par fiche (lib/memai/bm25.js) doit rendre exactement les mêmes résultats. Tests seulement.
const MAX_TERMS = 32;
const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = q => norm(q).split(/[^\p{L}\p{N}_./-]+/u).filter(w => w.length > 1);
// mots courants sans intérêt pour la recherche (français, anglais)
const STOP = new Set('le la les un une des du de d l et ou a au aux en dans pour par sur avec sans ce cet cette ces qui que quoi dont est sont etait ete pas ne plus on il elle ils se sa son ses leur the and or of to in on for with is are was be it this that'.split(' '));
// racine simple : pluriels et terminaisons courantes (français, anglais), mots de 5 lettres et plus
const stem = w => (w.length < 5 || /\d/.test(w) ? w : w.replace(/(ements|ement|ations|ation|euses|euse|eurs|eur|ions|ees|ee|ing|ed|es|s|x|e)$/, '') || w);
// termes d'un texte : mots découpés aussi sur . / - _ (chemins, noms de fichiers), sans les mots vides
const split = q => words(q).flatMap(w => [w, ...(/[./_-]/.test(w) ? w.split(/[./_-]+/) : [])]).filter(w => w.length > 1);
const terms = q => split(q).filter(w => !STOP.has(w)).map(stem);
// index : mots vides gardés (poids très faible en BM25), pour une recherche qui n'a que des mots vides
const docTerms = q => split(q).map(stem);


// entries : fiches dans l'ordre du magasin, pierres tombales comprises
module.exports = function reference(entries) {
  const live = () => entries.filter(e => !e.forgotten);
  let index = null;
  function buildIndex() {
    const docs = [], df = new Map();
    const add = (ref, fields) => {
      const tf = new Map(); let len = 0;
      for (const [text, w] of fields) for (const t of docTerms(text)) { tf.set(t, (tf.get(t) || 0) + w); len += w; }
      for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
      docs.push({ ref, tf, len });
    };
    for (const e of live()) {
      const s = e.summary, where = String(e.project || '').split(/[\\/]/).filter(Boolean).slice(-2).join(' ');
      add({ e, kind: 'resume' }, [[s.title, 3], [e.sessionName || '', 3], [[s.request, s.state, s.next].join(' '), 1], [where, 1]]);
      for (const o of e.obs) add({ e, o, kind: 'observation' }, [[o.title, 3], [o.keywords.join(' '), 2], [[o.body, ...(o.files || [])].join(' '), 1]]);
    }
    const avg = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length);
    return { docs, df, avg, vocab: [...df.keys()] };
  }
  // mots de la recherche → termes de l'index qui leur correspondent (même racine, ou commençant par le mot)
  function expand(ix, w) {
    const out = new Set(ix.df.has(w) ? [w] : []);
    if (w.length >= 4) for (const v of ix.vocab) if (v.length > w.length && v.startsWith(w)) out.add(v);
    return [...out];
  }
  function search(q, { project, type, since = 0, limit = 10 } = {}) {
    // que des mots vides (« sans », « pour ») : cherchés quand même plutôt que tout renvoyer
    // 32 termes au plus (les suivants ignorés) : chaque terme parcourt le vocabulaire (expand)
    const ws = [...new Set(terms(q).length ? terms(q) : docTerms(q))].slice(0, MAX_TERMS);
    const ix = index || (index = buildIndex());
    const N = ix.docs.length, K1 = 1.2, B = 0.75;
    const groups = ws.map(w => expand(ix, w)).filter(g => g.length);
    const hits = [];
    for (const d of ix.docs) {
      const { e, o, kind } = d.ref;
      if (project && e.project !== project) continue;
      if (type === 'resume' ? kind !== 'resume' : type ? kind !== 'observation' || o.type !== type : false) continue;
      const date = kind === 'resume' ? e.updated : o.createdAt || e.updated;
      if (e.updated < since) continue;
      let score = 0, matched = 0;
      for (const g of groups) {
        let best = 0;
        for (const t of g) {
          const f = d.tf.get(t);
          if (!f) continue;
          const idf = Math.log(1 + (N - ix.df.get(t) + 0.5) / (ix.df.get(t) + 0.5));
          best = Math.max(best, idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / ix.avg)) * (t.length === g[0].length ? 1 : 0.8));
        }
        if (best) { score += best; matched++; }
      }
      if (ws.length && !matched) continue;
      // tous les mots trouvés d'abord : la part des mots présents pèse fort
      if (ws.length) score *= (matched / ws.length) ** 2;
      hits.push(kind === 'resume'
        ? { id: e.id, kind, title: e.summary.title, date, machine: e.machine, project: e.project, score }
        : { id: o.id, kind, type: o.type, title: o.title, date, machine: e.machine, project: e.project, score });
    }
    // sans mots : les plus récents ; sinon le score, un peu baissé avec l'âge (−4 % par semaine, −30 % au plus)
    const now = Date.now(), age = h => 1 - Math.min(0.3, (now - h.date) / 6048e5 * 0.04);
    return hits.sort((a, b) => (ws.length ? b.score * age(b) - a.score * age(a) : 0) || b.date - a.date).slice(0, Math.max(1, Math.min(50, limit)));
  }
  return { search };
};
