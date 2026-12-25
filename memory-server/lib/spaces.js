'use strict';
// Espaces ouverts du service mémoire (D-1, D-1′) : fiches (store.js) et index par le sens (semantic.js index()) de
// chaque espace, ouverts à la demande et gardés en mémoire selon le plus récemment utilisé. Un espace est libéré
// après idleMs sans usage, quand plus de maxSpaces sont ouverts, ou quand la mémoire du processus (RSS) dépasse maxMb
// (le plus gros, un par requête, jamais celui en cours). Libérer = index arrêté et oublié, jamais le modèle (partagé) ;
// tout est relu du disque à l'usage suivant (index.bin : rien à recalculer).
//
// Un seul fil pour tous les comptes : chargement, index par mots et index par le sens avancent par petites tranches (pace.js),
// les autres comptes sont servis entre deux. Un chargement demandé plusieurs fois n'est fait qu'une fois ; son échec ne
// touche que ce compte.
//
// Effacer un espace (purge, S-06) : plus rien n'est lu ni écrit pour lui pendant l'effacement (409), et un envoi signé avant
// ou au même instant reste refusé ensuite (barrière) ; sinon une écriture déjà en route recréerait le dossier. Une lecture
// (find) ne crée jamais rien : seul un envoi accepté (get) ouvre un espace neuf.
//
// Quota (save, S-06) : octets des fiches et de leur index (spaceMb), nombre de fiches vivantes (spaceItems). L'index est
// compté d'après la fiche, qu'il soit déjà écrit ou non. Au quota, une fiche peut encore réduire, et une pierre tombale
// passe toujours : une session verrouillée doit pouvoir être retirée. L'index par mots, en mémoire, a ses propres bornes
// (revue sécurité de S-06, SEC-1), très au-dessus de textes ordinaires ; et plus rien ne grossit quand le disque est presque
// plein (SEC-5).
const fs = require('fs');
const path = require('path');
const storeLib = require('../../lib/memai/store');
const semantic = require('../../lib/memai/semantic');
const hybrid = require('../../lib/memai/hybrid');
const bm25 = require('../../lib/memai/bm25');
const { sliced } = require('../../lib/memai/pace');
const { SPACE, HttpError } = require('./validate');
const { SKEW_MS } = require('./sign');

// place d'un dossier d'espace, sans rien bloquer (fs.promises, STEP fichiers à la fois) ni charger les fiches : { bytes,
// items }, items = fiches vivantes de ai/. Une pierre tombale tient en moins de TOMB_MAX octets, une fiche vivante peut
// aussi être courte : seuls ces petits fichiers sont lus. Fichier retiré ou renommé pendant le parcours : ignoré
const STEP = 32, TOMB_MAX = 256;
async function measure(root) {
  const files = [], dirs = [root];
  while (dirs.length) {
    const dir = dirs.pop();
    for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.isDirectory()) dirs.push(path.join(dir, e.name));
      else if (e.isFile()) files.push(path.join(dir, e.name));
    }
  }
  const ai = path.join(root, 'ai'), out = { items: 0, bytes: 0 };
  const one = async p => {
    const { size } = await fs.promises.stat(p);
    out.bytes += size;
    if (path.dirname(p) !== ai || !p.endsWith('.json')) return;
    if (size > TOMB_MAX || !JSON.parse(await fs.promises.readFile(p, 'utf8')).forgotten) out.items++;
  };
  for (let i = 0; i < files.length; i += STEP) await Promise.all(files.slice(i, i + STEP).map(p => one(p).catch(() => { })));
  return out;
}
const USAGE_MS = 60e3; // place d'un espace gardée une minute

// place d'une fiche : octets de son fichier (JSON écrit par store.js) et de ses lignes d'index (semantic.js : un vecteur
// de 1024 octets et [identifiant, empreinte de 12 caractères] par document, résumé et observations)
const VECTOR = 1024, HEAD = 64;
const indexOf = e => (e.forgotten ? 0 : [e, ...e.obs].reduce((n, d) => n + VECTOR + Buffer.byteLength(JSON.stringify([d.id, 'x'.repeat(12)])) + 1, 0));
const FULL = (why = 'mémoire de ce compte pleine') => Object.assign(new HttpError(413, why), { reason: 'quota' });
// index par mots : couples document-terme (8 octets chacun) et termes distincts, par Mo de quota. Mesuré sur des fiches
// ordinaires : 35 000 à 50 000 couples et 400 termes par Mo (une fiche de 45 observations : 2 500 couples)
const PAIRS_MB = 60e3, TERMS_MB = 2000, CARD_PAIRS = 100e3;
const wordLimits = mb => ({ maxPairs: Math.max(CARD_PAIRS, mb * PAIRS_MB), maxTerms: Math.max(20e3, mb * TERMS_MB), maxChars: Math.max(20e3, mb * TERMS_MB) * 16 });
const LOADS = 2;          // comptes chargés en même temps, dans chaque file : petits comptes et autres
// mémoire d'un compte ouvert : jusqu'à 2,5 fois ses fichiers (textes en UTF-16, index par mots ; mesuré avec le vrai modèle)
const RAM = 2.5 / 1048576;
// équité : file de chargement bornée ; un gros compte rechargé sans cesse (libéré pour en charger
// d'autres, à tour de rôle) attend, au lieu de retarder tous les autres au-delà du délai du Worker
const QUEUE = 20, RELOADS = 20, RELOADS_MS = 10 * 60e3;
const BUSY = (why, s) => Object.assign(new HttpError(503, why), { retryAfter: s });
const NEW_MS = 30 * 86400e3; // compte récent : place réduite (newMb), et jamais la réserve des comptes en place
const RESERVE = 0.2;         // part de la place totale (totalMb) que les comptes récents ne prennent pas
// création d'un compte : gardée dans ses données (compte.json), pas lue sur son dossier, dont la date change avec une copie ou
// une restauration. Absente ou illisible : compte récent
const BORN = 'compte.json';
const born = root => { try { return Number(JSON.parse(fs.readFileSync(path.join(root, BORN), 'utf8')).created) || Infinity; } catch { return Infinity; } };
const SAVE_MS = 5 * 60e3; // index par le sens réécrit au plus toutes les 5 minutes (le reste est recalculé s'il est perdu)
const DISK_MS = 10e3;     // place libre du disque gardée 10 s
const BARRIER_MS = 2 * SKEW_MS; // au-delà, une signature d'avant l'effacement n'est plus acceptée de toute façon

function spaces({ data, model, maxSpaces = 20, maxMb = 2000, budgetMb = 1600, smallMb = 20, idleMs = 10 * 60e3, purgeWaitMs = 3000, spaceMb = 300, spaceItems = 10000, freshMs = 500, diskMb = 5120, diskPct = 10, totalMb = 20480, newMb = 60, bornOf = born, statfs = fs.statfsSync, rss = () => process.memoryUsage().rss, log = () => { } }) {
  // espace → entrée ; ordre d'insertion = du moins au plus récemment utilisé (retirer pendant un parcours est sûr)
  const open = new Map();
  const leaving = new Map();  // espace → index libérés dont le calcul n'est pas fini
  const barriers = new Map(); // espace → { ts, at } : dernier effacement demandé (ts : instant de sa signature)
  const purges = new Map();   // espace → effacement en cours (promesse)
  const free = space => { if (purges.has(space)) throw new HttpError(409, 'mémoire de ce compte en cours d’effacement'); };
  const loading = new Map();  // espace → { stop, done } : chargement en cours
  const dirOf = space => path.join(data, space, 'ai');
  const limits = wordLimits(spaceMb);
  function entry(space) {
    const root = path.join(data, space), ai = path.join(root, 'ai'), sem = path.join(root, 'semantic');
    for (const d of [root, ai, sem]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    if (born(root) === Infinity) fs.writeFileSync(path.join(root, BORN), JSON.stringify({ created: Date.now() }), { mode: 0o600 });
    const store = storeLib.store(ai, limits);
    const ix = semantic.index({ dir: sem, model, on: () => true, entries: store.live, docsOf: hybrid.docsOf, saveMs: SAVE_MS, early: true, lazy: true, log });
    // échec de la recherche par le sens : la recherche par mots répond seule (message seulement, jamais de texte)
    const search = hybrid.searchBoth({ store, sem: ix, onError: e => log(`[mémoire] recherche par le sens : ${e.message}`) });
    return { store, sem: ix, search, size: empty(), seen: -1, used: 0, dead: false };
  }
  // place de tous les comptes (octets par espace) : mesurée au démarrage, puis suivie à chaque écriture et chargement
  const taken = new Map(); let sum = 0;
  const take = (space, bytes) => { sum += bytes - (taken.get(space) || 0); if (bytes) taken.set(space, bytes); else taken.delete(space); };
  const counted = (async () => {
    for (const e of await fs.promises.readdir(data, { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory() || !SPACE.test(e.name)) continue;
      const m = await measure(path.join(data, e.name));
      if (!taken.has(e.name) && !purges.has(e.name) && fs.existsSync(path.join(data, e.name))) take(e.name, m.bytes);
    }
  })().catch(e => log(`[mémoire] place totale : ${e.message}`));
  const young = space => !(bornOf(path.join(data, space)) < Date.now() - NEW_MS);
  const empty = () => ({ total: HEAD, live: 0, by: new Map() });
  // fiches d'un espace, une par étape : lues, comptées et rangées dans l'index par mots (hors des bornes : lisibles, mais pas
  // trouvées par mots)
  function* fill(space, e, job) {
    const ai = dirOf(space);
    for (const f of fs.readdirSync(ai)) if (!f.endsWith('.json')) count(e.size, null, fs.statSync(path.join(ai, f), { throwIfNoEntry: false })?.size || 0);
    let out = 0;
    for (const { bytes, e: card } of storeLib.readAll(ai)) {
      if (job.stop) throw new HttpError(409, 'mémoire de ce compte effacée');
      count(e.size, card, bytes + (card ? indexOf(card) : 0));
      if (card) {
        const a = card.forgotten ? null : yield* bm25.analyze(card, CARD_PAIRS);
        e.store.load(card, a);
        if (a && !e.store.indexed(card.id)) out++;
      }
      yield;
    }
    if (out) log(`[mémoire] ${space.slice(0, 8)} : ${out} fiches hors de l'index par mots`);
  }
  // au plus LOADS chargements à la fois par file, dans l'ordre des demandes
  const lane = () => {
    let busy = 0; const queue = [];
    return { turn: () => (busy < LOADS ? (busy++, Promise.resolve()) : queue.length >= QUEUE ? Promise.reject(BUSY('service occupé, réessaie dans quelques secondes', 5)) : new Promise(r => queue.push(r))), next: () => { const r = queue.shift(); if (r) r(); else busy--; } };
  };
  const lanes = { small: lane(), big: lane() };
  const loads = new Map(); // gros compte → instants de ses derniers chargements
  function mayReload(space) {
    const now = Date.now(), last = (loads.get(space) || []).filter(t => now - t < RELOADS_MS);
    if (last.length >= RELOADS) throw BUSY('mémoire de ce compte rechargée trop souvent, réessaie dans une minute', 60);
    loads.set(space, [...last, now]);
  }
  // le plus gros compte ouvert (à égalité, le moins récent) : le libérer rend le plus de mémoire, et les petits restent servis
  const biggest = keep => { let out, max = -1; for (const [k, e] of open) if (k !== keep && e.size.total > max) { out = k; max = e.size.total; } return out; };
  // place en mémoire avant un chargement : plus gros comptes ouverts libérés d'abord tant que l'estimation dépasse budgetMb (la
  // mémoire du processus, elle, ne baisse qu'après coup) ; s'il ne reste que des calculs ou un autre chargement, attend leur fin
  function* weigh(space) {
    let n = 0; const root = path.join(data, space);
    for (const d of ['ai', 'semantic']) for (const f of fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d)) : []) { n += fs.statSync(path.join(root, d, f), { throwIfNoEntry: false })?.size || 0; yield; }
    return n;
  }
  async function room(job) {
    for (;;) {
      const others = [...loading.values()].filter(j => j !== job && j.cost && !j.waits), sems = [...leaving.values()].flatMap(s => [...s]);
      const used = [...open.values()].reduce((n, e) => n + e.size.total * RAM, 0) + others.reduce((n, j) => n + j.cost, 0) + sems.reduce((n, s) => n + s.cost, 0);
      if (used + job.cost <= budgetMb) break;
      const old = biggest();
      if (old !== undefined) { release(old); continue; }
      if (job.small || (!others.length && !sems.length)) break; // petit : jamais en attente des gros ; seul : chargé quand même (le quota borne un compte)
      job.waits = true;
      await Promise.race([...others.map(j => j.done.catch(() => { })), ...sems.map(s => s.idle())]);
      job.waits = false;
    }
  }
  async function load(space, job) {
    let own = null;
    try {
      const bytes = await sliced(weigh(space));
      job.small = bytes < smallMb * 1024 * 1024; // sa propre file, jamais retenu par le chargement des gros (SEC-8)
      if (!job.small) mayReload(space);
      const l = job.small ? lanes.small : lanes.big;
      await l.turn(); own = l; job.cost = bytes * RAM;
      if (job.stop) throw new HttpError(409, 'mémoire de ce compte effacée');
      trim(space);
      await room(job);
      // effacé pendant l'attente : ouvrir l'espace recréerait son dossier (SEC-9)
      if (job.stop) throw new HttpError(409, 'mémoire de ce compte effacée');
      const e = entry(space);
      await sliced(fill(space, e, job));
      await e.sem.load();
      if (job.stop) throw new HttpError(409, 'mémoire de ce compte effacée');
      e.used = Date.now(); open.set(space, e); take(space, e.size.total);
      return e;
    } catch (x) {
      throw job.stop ? new HttpError(409, 'mémoire de ce compte effacée') : x;
    } finally { loading.delete(space); own?.next(); }
  }
  // fiche e (null : fichier sans fiche) notée dans la place de l'espace, à la place de sa version précédente
  function count(size, e, weight) {
    size.total += weight - ((e && size.by.get(e.id)?.weight) || 0);
    if (!e) return;
    size.live += (e.forgotten ? 0 : 1) - (size.by.get(e.id)?.live ? 1 : 0);
    size.by.set(e.id, { weight, live: !e.forgotten });
  }
  // place libre du disque : plus aucune fiche ne grossit sous diskMb, ou sous diskPct % d'un petit disque
  // tight : bientôt (moins du double) ; les comptes récents s'arrêtent là, le reste est gardé pour les comptes en place
  let disk = { at: -Infinity, low: false, tight: false };
  function diskLow(isNew) {
    if (Date.now() - disk.at < DISK_MS) return isNew ? disk.tight : disk.low;
    let low = false, tight = false;
    try { const f = statfs(data), left = f.bavail * f.bsize, floor = Math.min(diskMb * 1024 * 1024, f.blocks * f.bsize * diskPct / 100); low = left < floor; tight = left < 2 * floor; } catch { /* inconnue : ne bloque pas */ }
    if (low && !disk.low) log('[mémoire] disque presque plein : nouvelles fiches refusées');
    disk = { at: Date.now(), low, tight };
    return isNew ? tight : low;
  }
  // la fiche tient-elle dans l'espace (à la place de sa version précédente) ? sinon 413. a : ses termes (bm25.js)
  function admit(space, e, card, weight, a) {
    const size = e?.size || empty(), old = size.by.get(card.id), was = old?.weight || 0;
    // identifiants gardés (pierres tombales comprises) : deux fois le nombre de fiches au plus
    if (!old && size.by.size >= 2 * spaceItems) throw FULL();
    if (card.forgotten) return;
    if (!old?.live && size.live >= spaceItems) throw FULL();
    if (weight > was) {
      const isNew = young(space), all = totalMb * 1024 * 1024;
      if (size.total - was + weight > (isNew ? Math.min(newMb, spaceMb) : spaceMb) * 1024 * 1024) throw FULL();
      if (sum - was + weight > (isNew ? all * (1 - RESERVE) : all)) throw FULL('place du service mémoire épuisée');
      if (diskLow(isNew)) throw FULL('disque du serveur presque plein');
    }
    if (e ? !e.store.fits(card.id, a) : a.pairs > limits.maxPairs) throw FULL();
  }
  // envoi signé à l'instant ts. make(fiche en place) → fiche à écrire (déjà réduite à ses champs
  // connus), ou null. La préparation (chargement, termes) rend la
  // main ; ensuite, lecture, comparaison, contrôle et écriture se font sans attente : aucune autre requête ne s'intercale, et un
  // espace effacé ou libéré entre-temps fait recommencer. Rien n'est créé pour un refus. → { cur, saved }
  async function write(space, id, ts, make) {
    let ready = null;
    for (let i = 0; i < 5; i++) {
      admitTs(space, ts);
      const e = await find(space);
      let next = make(e?.store.get(id));
      if (next && !next.forgotten && !ready) {
        const card = next, a = await sliced(bm25.analyze(card, CARD_PAIRS));
        if (a.over) throw new HttpError(413, 'fiche trop grosse (trop de mots différents)');
        ready = { card, a };
      }
      admitTs(space, ts);
      if ((open.get(space) || null) !== e || (!e && fs.existsSync(dirOf(space)))) continue;
      const cur = e?.store.get(id);
      next = make(cur);
      if (!next) return { cur };
      const card = next.forgotten ? storeLib.clean(next) : ready?.card;
      if (!card) continue;
      const weight = Buffer.byteLength(JSON.stringify(card)) + indexOf(card);
      admit(space, e, card, weight, ready?.a);
      const to = e || entry(space), saved = to.store.save(card, ready?.a);
      if (!e) { to.used = Date.now(); open.set(space, to); trim(space); }
      count(to.size, saved, weight); take(space, to.size.total);
      to.sem.schedule(2000); // index par le sens complété bientôt
      return { cur, saved };
    }
    throw Object.assign(new HttpError(503, 'service occupé, réessaie dans quelques secondes'), { retryAfter: 5 });
  }
  // document retiré pour de bon (Hub de savoir) : sans pierre tombale, il pourra revenir. Un envoi plus ancien encore en route
  // peut le remettre ; l'app le retire alors au tour suivant. → true s'il existait
  async function remove(space, id, ts) {
    let e = null;
    for (let i = 0; i < 5; i++) {
      admitTs(space, ts);
      e = await find(space);
      admitTs(space, ts);
      if (!e || open.get(space) === e) break; // sinon libéré entre-temps : relu
      e = null;
      if (i === 4) throw BUSY('service occupé, réessaie dans quelques secondes', 5);
    }
    if (!e?.store.get(id)) return false;
    e.store.remove(id);
    const old = e.size.by.get(id);
    if (old) { e.size.total -= old.weight; e.size.live -= old.live ? 1 : 0; e.size.by.delete(id); }
    take(space, e.size.total);
    e.sem.schedule(2000);
    return true;
  }
  function release(space) {
    const e = open.get(space);
    if (!e) return;
    e.sem.stop(); e.sem.halt(); open.delete(space); e.sem.cost = e.size.total * RAM;
    // calcul ou écriture encore en cours : il écrira son index ; gardé à l'œil jusque-là, un effacement doit pouvoir l'arrêter
    if (!e.sem.busy()) return;
    const set = leaving.get(space) || new Set();
    leaving.set(space, set.add(e.sem));
    void e.sem.idle().then(() => { set.delete(e.sem); if (!set.size && leaving.get(space) === set) leaving.delete(space); });
  }
  function trim(keep) {
    for (const k of open.keys()) { if (open.size <= maxSpaces) break; if (k !== keep) release(k); }
    // au-delà du plafond de mémoire : un seul espace libéré par requête (le plus gros), jamais tous d'un coup
    if (rss() <= maxMb * 1024 * 1024) return;
    const k = biggest(keep); if (k !== undefined) release(k);
  }
  // espace existant, chargé au besoin, sinon null : rien n'est créé (lectures)
  async function find(space) {
    free(space);
    let e = open.get(space);
    if (!e) {
      if (!loading.has(space)) {
        if (!fs.existsSync(dirOf(space))) return null;
        const job = { stop: false }; loading.set(space, job); job.done = load(space, job);
      }
      e = await loading.get(space).done;
      // effacé, ou libéré puis rechargé, pendant l'attente
      free(space);
      if (e.dead) throw new HttpError(409, 'mémoire de ce compte effacée');
      e = open.get(space) || e;
    }
    open.delete(space); e.used = Date.now(); open.set(space, e);
    trim(space);
    return e;
  }
  // envoi signé à l'instant ts : refusé s'il date d'avant le dernier effacement
  function admitTs(space, ts) {
    free(space);
    if (ts <= (barriers.get(space)?.ts ?? -Infinity)) throw new HttpError(409, 'mémoire de ce compte effacée');
  }
  async function erase(space) {
    const e = open.get(space), ends = [...(leaving.get(space) || [])].map(ix => ix.close()), job = loading.get(space);
    if (job) { job.stop = true; ends.push(job.done); }
    if (e) { e.dead = true; ends.push(e.sem.close()); open.delete(space); }
    usages.delete(space);
    // close() interdit déjà toute écriture : un calcul bloqué ne retarde pas l'effacement plus que purgeWaitMs
    let timer;
    await Promise.race([Promise.allSettled(ends), new Promise(r => { timer = setTimeout(r, purgeWaitMs); })]);
    clearTimeout(timer);
    await fs.promises.rm(path.join(data, space), { recursive: true, force: true, maxRetries: 3 });
    usages.delete(space); take(space, 0); loads.delete(space);
  }
  // effacement demandé à l'instant ts (celui de sa signature) ; un seul à la fois par espace. Échec du disque : erreur, à
  // redemander (le Worker garde la demande)
  async function purge(space, ts) {
    if (!SPACE.test(space)) throw new HttpError(400, 'espace invalide'); // garde-fou : jamais un autre dossier
    barriers.set(space, { ts: Math.max(ts, barriers.get(space)?.ts ?? -Infinity), at: Date.now() });
    const before = purges.get(space), run = (async () => { await before?.catch(() => { }); await erase(space); })();
    purges.set(space, run);
    try { await run; } finally { if (purges.get(space) === run) purges.delete(space); }
  }
  // place d'un espace (Mon compte) : fiches vivantes et octets des fichiers (fiches + index), gardée une minute, un seul
  // calcul à la fois par espace. Un espace jamais utilisé ou purgé : zéro, ni ouvert ni créé
  const usages = new Map(); // espace → { at, value (promesse) }
  async function usage(space) {
    const root = path.join(data, space), last = barriers.get(space);
    try { await fs.promises.access(root); } catch { usages.delete(space); return { items: 0, bytes: 0 }; }
    // effacé (ou en cours) depuis le début de cet appel
    if (purges.has(space) || barriers.get(space) !== last) return { items: 0, bytes: 0 };
    const now = Date.now(), kept = usages.get(space);
    if (kept && now - kept.at < USAGE_MS) return kept.value;
    // espace déjà ouvert : ses fiches sont en mémoire
    const value = measure(root).then(m => ({ ...m, ...(open.has(space) ? { items: open.get(space).store.live().length } : {}) }));
    usages.set(space, { at: now, value });
    return value;
  }
  // index par le sens mis à jour avant une recherche, si une fiche a été rangée depuis le dernier passage. Attendu freshMs au
  // plus : au-delà, la recherche répond par mots, et par le sens avec ce qui est déjà calculé
  async function fresh(e) {
    const v = e.store.version();
    if (v === e.seen) return e;
    e.seen = v;
    let timer;
    await Promise.race([e.sem.refresh(), new Promise(r => { timer = setTimeout(r, freshMs); })]);
    clearTimeout(timer);
    return e;
  }
  function sweep() {
    const now = Date.now();
    for (const [k, e] of open) if (now - e.used >= idleMs) release(k); else e.sem.flush(SAVE_MS);
    for (const [k, u] of usages) if (now - u.at >= USAGE_MS) usages.delete(k);
    for (const [k, l] of loads) if (now - l.at(-1) >= RELOADS_MS) loads.delete(k);
    for (const [k, b] of barriers) if (now - b.at >= BARRIER_MS && !purges.has(k)) barriers.delete(k);
  }
  const timer = setInterval(sweep, Math.max(1000, Math.min(idleMs, 60e3)));
  timer.unref?.();
  // calcul par le sens d'un espace terminé (essais)
  const idle = async space => { await open.get(space)?.sem.idle(); };
  return { counted, find, write, remove, idle, weight: async space => (await find(space))?.size.total || 0, purge, usage, fresh, release, sweep, size: () => open.size, has: s => open.has(s), close: () => { clearInterval(timer); for (const k of open.keys()) release(k); } };
}

module.exports = { spaces };
