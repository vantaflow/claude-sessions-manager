'use strict';
// Mémoire IA : fiches de session écrites par Haiku (résumé + observations), une par conversation, dans
// DATA/memory/ai/<id>.json. Ce dossier réunit les fiches de cette machine et celles reçues des autres (synchro).
// Recherche plein texte : mots sans accents ni casse, tous présents ; classement titre > mots-clés > texte, puis
// récence. Une fiche oubliée (forgotten) n'est plus ni listée ni cherchée, et n'est jamais recréée.
const fs = require('fs');
const path = require('path');
const bm25 = require('./bm25');
const { atOnce } = require('./pace');
const { norm, words } = bm25;

const ID = /^[\w-]{6,60}$/;
const MAX_OBS = 200; // observations gardées par session (les plus récentes)

// fiche lue (disque) ou reçue (synchro, autre version) : champs forcés au bon type, pour que la recherche et
// l'interface ne cassent jamais sur une fiche mal formée
const txt = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
// champ d'une ligne (titres, type, nom, groupe, machine, dossier, branche) : retours à la ligne remplacés par des
// espaces, pour qu'aucun ne crée de fausse section dans les textes rendus (format.js)
const line = (v, n) => txt(v, n).replace(/[\r\n]/g, ' ');
function normalize(e) {
  if (e.forgotten) return { v: 1, id: e.id, updated: e.updated, forgotten: true };
  const s = e.summary || {};
  return { ...e, summary: { title: line(s.title, 120) || e.id.slice(0, 8), request: txt(s.request, 600), state: txt(s.state, 800), next: txt(s.next, 400) },
    project: line(e.project, 400), machine: line(e.machine, 80), branch: line(e.branch, 200),
    ...(e.sessionName ? { sessionName: line(e.sessionName, 120) } : {}), ...(e.group ? { group: line(e.group, 80) } : {}), // nom et groupe CSM de la session
    // createdAt (date d'une observation) : nombre fini, sinon la date de la fiche
    obs: e.obs.filter(o => o && typeof o === 'object').map(o => ({ ...o, ...('createdAt' in o ? { createdAt: Number.isFinite(o.createdAt) ? o.createdAt : e.updated } : {}), id: txt(o.id, 80), type: line(o.type, 20), title: line(o.title, 80), body: txt(o.body, 800),
      files: Array.isArray(o.files) ? o.files.map(f => txt(f, 300)).slice(0, 20) : [], keywords: Array.isArray(o.keywords) ? o.keywords.map(k => txt(k, 40)).slice(0, 12) : [] })) };
}
function valid(e) {
  return !!e && typeof e === 'object' && e.v === 1 && ID.test(e.id || '') && Number.isFinite(e.updated)
    && (e.forgotten || (e.summary && typeof e.summary === 'object' && Array.isArray(e.obs)));
}

// fiche telle qu'elle est écrite sur le disque : champs forcés, MAX_OBS observations au plus
function clean(e) {
  e = normalize(e);
  if (e.obs && e.obs.length > MAX_OBS) e.obs = e.obs.slice(-MAX_OBS);
  return e;
}

// fiches d'un dossier, une par étape (générateur)
function* readAll(dir) {
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    let e = null, bytes = 0;
    try { const raw = fs.readFileSync(path.join(dir, f)); bytes = raw.length; const v = JSON.parse(raw.toString('utf8')); if (valid(v)) e = normalize(v); } catch { }
    yield { f, bytes, e };
  }
}

function open(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const st = store(dir);
  for (const { e } of readAll(dir)) if (e) st.load(e);
  return st;
}

// fiches en mémoire et leur recherche. limits : bornes de l'index par mots (service mémoire ; aucune dans l'app)
function store(dir, limits) {
  const cache = new Map();
  let version = 0; // change à chaque fiche écrite, reçue ou retirée (index de la recherche par le sens, semantic.js)
  // index par mots : construit à la première recherche dans l'app, au chargement (fiche par fiche) dans le service ; tenu à jour ensuite
  let index = null;
  const put = (e, a) => { if (e.forgotten) index.drop(e.id); else index.put(e, a || atOnce(bm25.analyze(e))); };
  const indexed = () => {
    if (!index) { index = bm25.create(limits); for (const e of cache.values()) put(e); }
    return index;
  };
  // fiche déjà sur le disque ; a : ses termes, si l'index est construit au fil du chargement (null : hors des bornes)
  function load(e, a) {
    cache.set(e.id, e);
    if (a === undefined) return;
    if (!index) index = bm25.create(limits);
    if (a && index.fits(e.id, a)) put(e, a); else index.drop(e.id);
  }
  function save(e, a) {
    e = clean(e);
    cache.set(e.id, e); version++;
    if (index) put(e, a);
    const tmp = path.join(dir, e.id + '.json.tmp');
    fs.writeFileSync(tmp, JSON.stringify(e), { mode: 0o600 });
    fs.renameSync(tmp, path.join(dir, e.id + '.json'));
    return e;
  }
  const live = () => [...cache.values()].filter(e => !e.forgotten);
  const search = (q, o) => { const ix = indexed(); return ix.search([...cache.values()], q, o); };
  function item(id) {
    const [cid, n] = String(id).split(':');
    const e = cache.get(cid);
    if (!e || e.forgotten) return null;
    if (n === undefined) return { kind: 'resume', entry: e };
    const o = e.obs.find(x => x.id === id);
    return o ? { kind: 'observation', entry: e, obs: o } : null;
  }
  // retirée d'ici seulement (réanalyse : la nouvelle version, plus récente, remplacera l'ancienne ailleurs)
  const remove = id => { cache.delete(id); version++; index?.drop(id); try { fs.rmSync(path.join(dir, id + '.json'), { force: true }); } catch { } };
  return { list: () => [...cache.values()], live, get: id => cache.get(id), save, load, search, item, remove, version: () => version, fits: (id, a) => indexed().fits(id, a), indexed: id => indexed().has(id), indexSize: () => indexed().size() };
}

module.exports = { open, store, readAll, valid, normalize, clean, norm, words };
