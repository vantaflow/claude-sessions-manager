'use strict';
// Hub de savoir en ligne : documents des dossiers choisis, envoyés LISIBLES au serveur de synchro (routes /memory/docs), pour
// être cherchés depuis les autres ordinateurs du compte et depuis d'autres IA (MCP). Dossier par dossier, jamais par défaut,
// et seulement si la mémoire de ce compte est déjà lisible par le serveur (ctx.memoryCentral.hub : accord de cette machine,
// option du compte, fonction ouverte par le serveur). Ce qui part : les passages déjà lus par le Savoir (secrets masqués).
// Ne part jamais : dossier d'une session verrouillée, dépôt Azure DevOps (code d'entreprise), document qui contient un des
// mots interdits. Ce qui n'est plus à envoyer est retiré du serveur (DELETE, sans pierre tombale : il peut revenir), même quand
// l'accord de cette machine a été retiré depuis.
// DATA/hub/online.json : { never, targets: { cible: { folders, sent: { id: { h, root, gone } } } } }. Cible : serveur et compte ;
// un autre serveur ou un autre code de synchro commence sans aucun dossier coché. h : empreinte du contenu envoyé ; gone : retiré à
// cette date, oublié seulement quand une liste lue bien plus tard ne le contient plus (un envoi lent a pu le remettre).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PART = 780, PER_CARD = 200, MAX_CARDS = 20, HOUR = 3600e3; // bornes d'une fiche du service (lib/memai/store.js)
const COMPANY = /\b(?:dev\.azure\.com|visualstudio\.com)\b|\/_git\//i; // « /_git/ » : serveur Azure DevOps interne
const GONE_MS = 2 * 60e3;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// mots interdits : sans accents, casse, espaces ni caractères invisibles, apostrophes unifiées ; un nom coupé par un retour à la
// ligne ou entre deux passages est donc reconnu
const fold = s => String(s).normalize('NFKD').replace(/[\p{M}\p{Cf}\s]/gu, '').replace(/[’‘ʼ`´]/g, "'").replace(/\p{Pd}/gu, '-').toLowerCase().replaceAll('œ', 'oe').replaceAll('æ', 'ae');

// un texte en morceaux de PART caractères au plus, coupés à une fin de ligne ou une espace quand c'est possible
function cut(text) {
  const out = []; let rest = text;
  while (rest.length > PART) {
    const at = Math.max(rest.lastIndexOf('\n', PART), rest.lastIndexOf(' ', PART)), n = at > PART / 2 ? at : PART;
    out.push(rest.slice(0, n)); rest = rest.slice(n).trimStart();
  }
  out.push(rest);
  return out;
}
// document lu par le Savoir → fiches à envoyer ; key : identité du fichier, la même sur chaque ordinateur pour le dossier partagé
function cardsOf(e, { key, machine, now = Date.now() }) {
  const id = 'doc-' + sha(key).slice(0, 16), updated = Math.floor(Math.min(e.updated, now));
  const parts = e.obs.flatMap(o => cut(o.body).map(body => ({ title: o.title, body }))), cards = [];
  for (let i = 0; i < parts.length && cards.length < MAX_CARDS; i += PER_CARD) {
    const cid = cards.length ? `${id}-${cards.length}` : id;
    cards.push({ v: 1, id: cid, updated, project: e.project, machine, summary: { title: e.rel.slice(-120), request: e.rel.slice(-600), state: '', next: '' },
      obs: parts.slice(i, i + PER_CARD).map((p, n) => ({ id: `${cid}:${n}`, type: 'passage', title: p.title, body: p.body, keywords: [], files: [] })) });
  }
  return cards;
}
// ce qu'il faut envoyer. want : id → { hash, updated, shared } ; srv : id → date sur le serveur ; sent : registre d'ici. Fichier
// du dossier partagé : la version la plus récente gagne, d'où qu'elle vienne ; autre fichier : cette machine seule décide
function plan(want, srv, sent) {
  const puts = [];
  for (const [id, w] of want) {
    const at = srv.get(id), mine = sent[id] && !sent[id].gone ? sent[id].h : '';
    if (at === undefined) { puts.push({ id, fresh: false }); continue; }
    if (w.shared && (at > w.updated || (at === w.updated && (!mine || mine === w.hash)))) continue;
    if (!w.shared && at === w.updated && mine === w.hash) continue;
    puts.push({ id, fresh: at >= w.updated }); // pas plus récent pour le serveur : retiré d'abord, sinon l'envoi serait ignoré
  }
  return puts;
}

// dépôt d'entreprise au-dessus d'un fichier ; .git illisible : dans le doute, rien ne part
function companyRepo(seen = new Map()) {
  const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
  // dossier git réel : « .git » peut être un fichier (worktree, sous-module) qui y mène ; '' : illisible
  const gitDir = git => {
    try { if (!fs.statSync(git).isFile()) return git; } catch { return ''; }
    const line = (read(git) || '').split('\n').find(l => l.startsWith('gitdir:'));
    if (!line) return '';
    const dir = path.resolve(path.dirname(git), line.slice('gitdir:'.length).trim()), common = read(path.join(dir, 'commondir'));
    return common ? path.resolve(dir, common.trim()) : dir;
  };
  const repo = git => {
    const dir = gitDir(git), cfg = dir ? read(path.join(dir, 'config')) : null;
    return cfg === null || COMPANY.test(cfg);
  };
  return function under(dir) {
    if (seen.has(dir)) return seen.get(dir);
    const git = path.join(dir, '.git'), up = path.dirname(dir);
    const out = (fs.existsSync(git) && repo(git)) || (up !== dir && under(up)); // dépôt imbriqué dans un dépôt d'entreprise compris
    seen.set(dir, out);
    return out;
  };
}

// registre lu du disque, types forcés
function readState(file) {
  const strings = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : []), object = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  let r = {};
  try { r = object(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { /* rien en ligne */ }
  const targets = {};
  for (const [id, x] of Object.entries(object(r.targets))) targets[id] = { folders: strings(x?.folders), sent: Object.fromEntries(Object.entries(object(x?.sent)).filter(([k, v]) => ID.test(k) && v && typeof v.h === 'string')) };
  return { never: strings(r.never), targets };
}
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

// o : { dir, central, dev, machine, share, log }
function online(o) {
  const FILE = path.join(o.dir, 'online.json');
  const st = readState(FILE);
  const save = () => { fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(st), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
  const status = { state: 'idle', docs: 0, kept: 0, left: 0 };
  let running = null, again = null, timer = null, stopped = false, rev = 0; // rev : change à chaque choix de l'utilisateur
  const target = () => o.central()?.target?.() || '';
  const NONE = Object.freeze({ folders: Object.freeze([]), sent: Object.freeze({}) });
  const here = (id = target()) => st.targets[id] || NONE;
  const hereW = id => (st.targets[id] ||= { folders: [], sent: {} });

  const keyOf = e => {
    const full = path.join(e.root, e.rel), share = o.share?.(), rel = share ? path.relative(share, full) : '..';
    return rel.startsWith('..') || path.isAbsolute(rel) ? { key: `${o.dev()}\0${full}`, shared: false } : { key: `partage\0${rel.split(path.sep).join('/').normalize('NFC')}`, shared: true };
  };
  // une fiche du Savoir ne change jamais sur place : son texte replié et ses empreintes sont calculés une fois
  const folded = new WeakMap(), sums = new WeakMap();
  function foldedOf(e) {
    if (!folded.has(e)) folded.set(e, [path.join(e.root, e.rel), e.obs.map(x => x.title).join('\n'), e.obs.map(x => x.body).join('')].map(fold));
    return folded.get(e);
  }
  function sumsOf(e) {
    const { key, shared } = keyOf(e), machine = o.machine(), old = sums.get(e);
    if (old?.key === key && old.machine === machine) return old;
    const list = cardsOf(e, { key, machine }).map(c => ({ id: c.id, updated: c.updated, hash: sha(JSON.stringify([c.updated, c.summary, c.obs])).slice(0, 16) })), out = { key, shared, machine, list };
    sums.set(e, out);
    return out;
  }
  // e.dirs : dossiers d'où vient une page (lib/hub/wiki.js) ; vide ou inconnu ici : dans le doute, elle ne part pas
  // want : à envoyer ; refused : à retirer même si son dossier est introuvable (verrou, mot interdit, dépôt d'entreprise)
  function wanted(entries, hidden, folders) {
    const want = new Map(), refused = new Set(), company = companyRepo(), words = st.never.map(fold).filter(Boolean);
    let docs = 0, kept = 0;
    for (const e of entries) {
      if (!folders.includes(e.root)) continue;
      const locked = hidden(e.id), no = locked || (e.dirs || [path.dirname(path.join(e.root, e.rel))]).some(d => !d || company(d)) || words.some(w => foldedOf(e).some(x => x.includes(w)));
      const { list, shared } = sumsOf(e);
      if (no) {
        if (!locked) kept++;
        for (const c of list) refused.add(c.id);
        continue;
      }
      if (list.length) docs++;
      for (const [n, c] of list.entries()) want.set(c.id, { ...c, n, shared, entry: e });
    }
    return { want, refused, docs, kept };
  }
  const wait = s => { clearTimeout(timer); timer = setTimeout(() => { if (again) void push(again); }, s * 1000); timer.unref?.(); };

  // ---------------------------------------------------------------- un tour
  // T : { id, box, rev, hidden, req } ; tout appel est annulé dès que le serveur, le compte ou un choix de l'utilisateur a changé
  function open(hidden) {
    const T = { id: target(), rev, hidden };
    T.box = hereW(T.id);
    T.same = () => !stopped && T.rev === rev && target() === T.id;
    T.req = (m, p, b, when = () => true) => o.central().request(m, p, b, { timeout: 40e3, maxJson: 4 * 1024 * 1024, when: () => T.same() && when() });
    return T;
  }
  // retraits : ce qui est sur le serveur, vient d'ici et n'a plus à y être. Dossier coché mais introuvable (disque débranché) ou pas
  // encore lu : gardé, sauf ce qui est refusé
  // Fichier du dossier partagé décoché ici seulement : retiré une fois, puis laissé à l'autre ordinateur qui l'a remis
  async function removals(T, srv, { want, refused }, missing) {
    const now = Date.now();
    for (const [id, s] of Object.entries(T.box.sent)) {
      if (want.has(id)) continue;
      if (!refused.has(id) && T.box.folders.includes(s.root) && missing(s.root)) continue;
      const old = s.gone && now - s.gone > GONE_MS;
      if (old && (!srv.has(id) || (s.shared && !refused.has(id)))) { delete T.box.sent[id]; save(); }
      else if (srv.has(id)) { await T.req('DELETE', '/memory/docs/' + id); s.gone = now; save(); }
      else if (!s.gone) { s.gone = now; save(); }
    }
  }
  async function send(T, w, fresh) {
    const url = '/memory/docs/' + w.id, ok = () => o.central().hub() && !T.hidden()(w.entry.id);
    T.box.sent[w.id] = { h: w.hash, root: w.entry.root, ...(w.shared ? { shared: true } : {}) }; save(); // noté avant : un envoi coupé sera quand même retiré un jour
    const { key, machine } = sumsOf(w.entry);
    try {
      if (fresh) await T.req('DELETE', url, undefined, ok);
      await T.req('PUT', url, { ...cardsOf(w.entry, { key, machine })[w.n], updated: w.updated }, ok);
    } catch (e) {
      const alone = e.status === 400 || (e.status === 413 && e.reason !== 'quota') || (e.cancelled && T.same() && o.central().hub()); // refusé ou verrouillé entre-temps : ce document seulement
      if (!alone) throw e;
    }
  }
  // liste du serveur : id → date ; null : option du compte coupée, le serveur a déjà tout effacé
  async function listed(T) {
    let list;
    try { list = await T.req('GET', '/memory/docs'); } catch (e) {
      if (e.status !== 409) throw e;
      T.box.sent = {}; save(); return null;
    }
    return new Map((Array.isArray(list) ? list : []).filter(r => typeof r?.id === 'string' && Number.isFinite(r.updated)).map(r => [r.id, r.updated]));
  }
  // locked : dossier entier d'une session verrouillée, retiré même s'il est introuvable
  async function turn({ entries, hidden, missing, ready, locked = () => false }) {
    const id = target(), old = here(id);
    if (!old.folders.length && !Object.keys(old.sent).length) { Object.assign(status, { state: 'idle', docs: 0, kept: 0, left: 0 }); return; }
    const T = open(hidden), gone = !!o.central().withdrawn?.(); // accord retiré ici, ou fonction retirée au compte : tout est retiré
    // relecture en cours ou coffre illisible : aucun envoi, et seulement les retraits qui ne dépendent pas de la lecture
    const known = ready(), found = wanted(gone || !known ? [] : entries(), hidden(), T.box.folders);
    if (known) { status.docs = found.docs; status.kept = found.kept; }
    if (!known && !Object.values(T.box.sent).some(s => gone || !T.box.folders.includes(s.root) || locked(s.root))) return;
    const srv = await listed(T);
    if (!srv) { status.state = 'off'; return; }
    await removals(T, srv, found, root => !gone && !locked(root) && (!known || missing(root)));
    if (!known) return;
    if (!o.central().hub()) { status.state = 'off'; return; }
    const puts = plan(found.want, srv, T.box.sent);
    status.left = puts.length; status.state = puts.length ? 'sending' : 'ok';
    for (const { id: doc, fresh } of puts) { await send(T, found.want.get(doc), fresh); status.left--; }
    status.state = 'ok';
  }
  function failed(e) {
    if (e.cancelled) { status.state = 'idle'; return; } // un choix a changé : la relecture qui suit relance un tour
    if (e.status === 413) status.state = 'full';
    else if (e.status === 404) status.state = 'off';
    else if (e.status === 429 || e.status === 503 || !e.status) { status.state = 'waiting'; wait(Math.min(HOUR / 1000, Math.max(5, e.retryAfter || 60))); }
    else status.state = 'error';
    o.log(`[savoir] en ligne : ${e.status || e.code || e.name}`); // jamais le texte d'une erreur
  }
  // un seul tour à la fois ; un changement pendant un tour en relance un autre
  async function loop(run) {
    while (run.more) {
      run.more = false;
      try { await turn(again); } catch (e) { failed(e); }
      if (stopped) return;
    }
  }
  function push(src) {
    again = src;
    if (stopped) return Promise.resolve();
    if (running) { running.more = true; return running.done; }
    const run = { more: true };
    running = run;
    run.done = loop(run).finally(() => { running = null; });
    return run.done;
  }

  // documents des autres ordinateurs : ceux envoyés d'ici sont trouvés sur place (ou cachés ici : session verrouillée)
  async function search(q, limit) {
    if (!o.central()?.hub?.()) return [];
    let hits; try { hits = await o.central().request('POST', '/memory/docs/search', { q, limit: Math.min(50, limit * 2) }); } catch { return []; }
    const mine = here().sent;
    return (Array.isArray(hits) ? hits : []).filter(h => ID.test(h?.id) && typeof h.text === 'string' && !mine[h.id.split(':')[0]]).slice(0, limit)
      .map(h => ({ id: 'o-' + h.id, source: 'file', online: true, title: [str(h.doc, 600), h.kind === 'resume' ? '' : str(h.title, 200)].filter(Boolean).join(' › '), project: str(h.project, 400), machine: str(h.machine, 80), date: Number.isFinite(h.date) ? h.date : 0, text: h.text.slice(0, 4000) }));
  }
  async function item(id) {
    if (!ID.test(id) || !o.central()?.hub?.() || here().sent[id.split(':')[0]]) return null;
    const r = await o.central().request('GET', '/memory/docs/' + id).catch(() => null);
    return typeof r?.text === 'string' ? { title: r.text.split('\n')[0].replace(/^# /, '').slice(0, 600), text: r.text.slice(0, 200e3) } : null;
  }
  return {
    push, search, item, has: root => here().folders.includes(root),
    // des documents d'ici restent à retirer du serveur
    pending: () => Object.keys(here().sent).length > 0,
    set(root, on) {
      const id = target();
      if (!id) return;
      const box = hereW(id);
      rev++;
      box.folders = [...box.folders.filter(f => f !== root), ...(on ? [root] : [])];
      save();
    },
    // valeurs du coffre changées : un envoi en cours, préparé avec les anciennes, s'arrête
    changed() { rev++; },
    never(words) { rev++; st.never = words; save(); },
    // dossiers sortis du Savoir : plus en ligne non plus, pour aucun serveur
    keep(roots) {
      let changed = false;
      for (const box of Object.values(st.targets)) { const next = box.folders.filter(f => roots.includes(f)); if (next.length !== box.folders.length) { box.folders = next; changed = true; } }
      if (changed) { rev++; save(); }
    },
    view: () => ({ offered: !!o.central()?.hub?.(), host: o.central()?.host?.() || '', never: st.never, ...status }),
    stop() { stopped = true; clearTimeout(timer); },
  };
}
const ID = /^doc-[0-9a-f]{16}(?:-\d{1,2})?(?::\d{1,6})?$/;

module.exports = { online, plan, cardsOf, cut, companyRepo };
