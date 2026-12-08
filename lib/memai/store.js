'use strict';
// Mémoire IA : fiches de session écrites par Haiku (résumé + observations), une par conversation, dans
// DATA/memory/ai/<id>.json. Ce dossier réunit les fiches de cette machine et celles reçues des autres (synchro).
// Recherche plein texte : mots sans accents ni casse, tous présents ; classement titre > mots-clés > texte, puis
// récence. Une fiche oubliée (forgotten) n'est plus ni listée ni cherchée, et n'est jamais recréée.
const fs = require('fs');
const path = require('path');

const ID = /^[\w-]{6,60}$/;
const MAX_OBS = 200; // observations gardées par session (les plus récentes)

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

// fiche lue (disque) ou reçue (synchro, autre version) : champs forcés au bon type, pour que la recherche et
// l'interface ne cassent jamais sur une fiche mal formée
const txt = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
function normalize(e) {
  if (e.forgotten) return { v: 1, id: e.id, updated: e.updated, forgotten: true };
  const s = e.summary || {};
  return { ...e, summary: { title: txt(s.title, 120) || e.id.slice(0, 8), request: txt(s.request, 600), state: txt(s.state, 800), next: txt(s.next, 400) },
    project: txt(e.project, 400), machine: txt(e.machine, 80), branch: txt(e.branch, 200),
    ...(e.sessionName ? { sessionName: txt(e.sessionName, 120) } : {}), ...(e.group ? { group: txt(e.group, 80) } : {}), // nom et groupe CSM de la session
    obs: e.obs.filter(o => o && typeof o === 'object').map(o => ({ ...o, id: txt(o.id, 80), type: txt(o.type, 20), title: txt(o.title, 80), body: txt(o.body, 800),
      files: Array.isArray(o.files) ? o.files.map(f => txt(f, 300)).slice(0, 20) : [], keywords: Array.isArray(o.keywords) ? o.keywords.map(k => txt(k, 40)).slice(0, 12) : [] })) };
}
function valid(e) {
  return !!e && typeof e === 'object' && e.v === 1 && ID.test(e.id || '') && Number.isFinite(e.updated)
    && (e.forgotten || (e.summary && typeof e.summary === 'object' && Array.isArray(e.obs)));
}

function open(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cache = new Map();
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try { const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (valid(e)) cache.set(e.id, normalize(e)); } catch { }
  }
  function save(e) {
    e = normalize(e);
    if (e.obs && e.obs.length > MAX_OBS) e.obs = e.obs.slice(-MAX_OBS);
    cache.set(e.id, e); dirty();
    const tmp = path.join(dir, e.id + '.json.tmp');
    fs.writeFileSync(tmp, JSON.stringify(e), { mode: 0o600 });
    fs.renameSync(tmp, path.join(dir, e.id + '.json'));
    return e;
  }
  const live = () => [...cache.values()].filter(e => !e.forgotten);

  // Recherche (BM25) : chaque résumé et chaque observation est un document ; un mot de la recherche trouve aussi ses
  // variantes (pluriel, terminaisons courantes, début d'un mot plus long : « tuntrust » → « tuntrustapi »). Un
  // document qui n'a qu'une partie des mots remonte quand même, après ceux qui les ont tous. Titre et mots-clés
  // pèsent plus que le texte. Index refait à la demande après un changement (fiche écrite, reçue ou retirée).
  let index = null;
  let version = 0; // change à chaque fiche écrite, reçue ou retirée (index de la recherche par le sens, semantic.js)
  const dirty = () => { index = null; version++; };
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
    const ws = [...new Set(terms(q).length ? terms(q) : docTerms(q))];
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
  function item(id) {
    const [cid, n] = String(id).split(':');
    const e = cache.get(cid);
    if (!e || e.forgotten) return null;
    if (n === undefined) return { kind: 'resume', entry: e };
    const o = e.obs.find(x => x.id === id);
    return o ? { kind: 'observation', entry: e, obs: o } : null;
  }
  // retirée d'ici seulement (réanalyse : la nouvelle version, plus récente, remplacera l'ancienne ailleurs)
  const remove = id => { cache.delete(id); dirty(); try { fs.rmSync(path.join(dir, id + '.json'), { force: true }); } catch { } };
  return { list: () => [...cache.values()], live, get: id => cache.get(id), save, search, item, remove, version: () => version };
}

module.exports = { open, valid, normalize, norm, words };
