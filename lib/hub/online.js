'use strict';
// Hub de savoir en ligne : documents des dossiers choisis, envoyés LISIBLES au serveur de synchro (routes /memory/docs), pour
// être cherchés depuis les autres ordinateurs du compte et depuis d'autres IA (MCP). Dossier par dossier, jamais par défaut,
// et seulement si la mémoire de ce compte est déjà lisible par le serveur (ctx.memoryCentral.hub : accord de cette machine,
// option du compte, fonction ouverte par le serveur). Ce qui part : les passages déjà lus par le Savoir (secrets masqués).
// Ne part jamais : dossier d'une session verrouillée, dépôt Azure DevOps (code d'entreprise), document qui contient un des
// mots interdits. Ce qui n'est plus à envoyer est retiré du serveur (DELETE, sans pierre tombale : il peut revenir).
// DATA/hub/online.json : { folders, never, sent: { id: empreinte du contenu envoyé } }.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PART = 780, PER_CARD = 200, MAX_CARDS = 20, HOUR = 3600e3; // bornes d'une fiche du service (lib/memai/store.js)
const COMPANY = /\b(?:dev\.azure\.com|visualstudio\.com)\b/i;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const fold = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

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
// ce qu'il faut envoyer et retirer. want : id → { hash, updated, shared } ; remote : liste du serveur ; sent : empreintes envoyées d'ici.
// Fichier du dossier partagé : la version la plus récente gagne, d'où qu'elle vienne ; autre fichier : cette machine seule décide
function plan(want, remote, sent) {
  const srv = new Map((Array.isArray(remote) ? remote : []).filter(r => typeof r?.id === 'string' && Number.isFinite(r.updated)).map(r => [r.id, r.updated]));
  const puts = [], drops = [];
  for (const [id, w] of want) {
    const at = srv.get(id), same = sent[id] === w.hash;
    if (at === undefined) { puts.push({ id, fresh: false }); continue; }
    if (w.shared && (at > w.updated || (at === w.updated && (same || !sent[id])))) continue;
    if (!w.shared && at === w.updated && same) continue;
    puts.push({ id, fresh: at >= w.updated }); // pas plus récent pour le serveur : retiré d'abord, sinon l'envoi serait ignoré
  }
  for (const id of srv.keys()) if (sent[id] && !want.has(id)) drops.push(id);
  return { puts, drops };
}

// dépôt d'entreprise au-dessus d'un fichier ; .git illisible : dans le doute, rien ne part
function companyRepo(seen = new Map()) {
  const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
  const repo = git => {
    let dir = git;
    try { if (fs.statSync(git).isFile()) { const m = /^gitdir:\s*(.+)$/m.exec(read(git) || ''); if (!m) return true; dir = path.resolve(path.dirname(git), m[1].trim()); const c = read(path.join(dir, 'commondir')); if (c) dir = path.resolve(dir, c.trim()); } } catch { return true; }
    const cfg = read(path.join(dir, 'config'));
    return cfg === null || COMPANY.test(cfg);
  };
  return function under(dir) {
    if (seen.has(dir)) return seen.get(dir);
    const git = path.join(dir, '.git'), up = path.dirname(dir);
    let out = false;
    if (fs.existsSync(git)) out = repo(git); else if (up !== dir) out = under(up);
    seen.set(dir, out);
    return out;
  };
}

// o : { dir, central, dev, machine, share, on, log }
function online(o) {
  const FILE = path.join(o.dir, 'online.json');
  let st = { folders: [], never: [], sent: {} };
  try { const r = JSON.parse(fs.readFileSync(FILE, 'utf8')); st = { folders: [].concat(r.folders || []).filter(x => typeof x === 'string'), never: [].concat(r.never || []).filter(x => typeof x === 'string'), sent: r.sent && typeof r.sent === 'object' ? r.sent : {} }; } catch { /* rien en ligne */ }
  const save = () => { fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(st), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
  const status = { state: 'idle', docs: 0, kept: 0, left: 0 };
  let mine = new Set(), running = null, again = null, timer = null, stopped = false;

  const keyOf = e => {
    const full = path.join(e.root, e.rel), share = o.share?.(), rel = share ? path.relative(share, full) : '..';
    return rel.startsWith('..') || path.isAbsolute(rel) ? { key: `${o.dev()}\0${full}`, shared: false } : { key: `partage\0${rel.split(path.sep).join('/').normalize('NFC')}`, shared: true };
  };
  function wanted(entries, hidden) {
    const want = new Map(), company = companyRepo(), words = st.never.map(fold).filter(Boolean);
    let docs = 0, kept = 0;
    for (const e of entries) {
      if (!st.folders.includes(e.root) || hidden(e.id)) continue;
      const full = path.join(e.root, e.rel);
      if (company(path.dirname(full)) || (words.length && words.some(w => fold(full).includes(w) || e.obs.some(x => fold(x.title + '\n' + x.body).includes(w))))) { kept++; continue; }
      const { key, shared } = keyOf(e), cards = cardsOf(e, { key, machine: o.machine() });
      if (cards.length) docs++;
      for (const c of cards) want.set(c.id, { card: c, hash: sha(JSON.stringify([c.updated, c.summary, c.obs])).slice(0, 16), updated: c.updated, shared, file: e.id, root: e.root });
    }
    return { want, docs, kept };
  }
  const wait = s => { clearTimeout(timer); timer = setTimeout(() => { if (again) void push(again); }, s * 1000); timer.unref?.(); };
  // un tour : la liste du serveur est relue à chaque fois ; hidden revérifié juste avant chaque envoi (session verrouillée entre-temps)
  async function turn({ entries, hidden, missing }) {
    if (!st.folders.length && !Object.keys(st.sent).length) { status.state = 'idle'; status.docs = status.kept = status.left = 0; mine = new Set(); return; }
    if (!o.central()?.hub?.()) { status.state = 'off'; return; }
    const { want, docs, kept } = wanted(entries(), hidden());
    status.docs = docs; status.kept = kept; mine = new Set(want.keys());
    const req = (m, p, b) => o.central().request(m, p, b, { timeout: 40e3, maxJson: 4 * 1024 * 1024, when: () => !stopped && !!o.central()?.hub?.() });
    const { puts, drops } = plan(want, await req('GET', '/memory/docs'), st.sent);
    status.left = puts.length; status.state = puts.length || drops.length ? 'sending' : 'ok';
    // dossier introuvable (disque débranché) ou pas encore lu : rien n'est retiré tant qu'il n'est pas revenu
    const some = st.folders.some(missing);
    for (const id of some ? [] : drops) { await req('DELETE', '/memory/docs/' + id); delete st.sent[id]; save(); }
    for (const { id, fresh } of puts) {
      const w = want.get(id);
      if (stopped) return;
      if (!st.folders.includes(w.root) || hidden()(w.file)) continue; // décoché ou verrouillé depuis : le tour suivant le retire
      if (fresh) await req('DELETE', '/memory/docs/' + id);
      if (st.sent[id] !== w.hash) { st.sent[id] = w.hash; save(); } // noté avant : un envoi coupé sera quand même retiré un jour
      try { await req('PUT', '/memory/docs/' + id, w.card); } catch (e) {
        if (e.status === 400 || (e.status === 413 && e.reason !== 'quota')) continue; // ce document seulement
        throw e;
      } finally { status.left--; }
    }
    for (const id of some ? [] : Object.keys(st.sent)) if (!want.has(id)) delete st.sent[id];
    save(); status.state = 'ok';
  }
  function push(src) {
    again = src;
    if (stopped) return Promise.resolve();
    if (running) { running.more = true; return running.done; }
    const run = { more: false };
    running = run;
    run.done = (async () => {
      do { run.more = false; await turn(again); } while (run.more && !stopped);
    })().catch(e => {
      if (e.status === 413) status.state = 'full';
      else if (e.status === 429 || e.status === 503 || !e.status) { status.state = 'waiting'; wait(Math.min(HOUR / 1000, Math.max(5, e.retryAfter || 60))); }
      else status.state = 'error';
      if (!e.cancelled) o.log(`[savoir] en ligne : ${e.message}`);
    }).finally(() => { running = null; });
    return run.done;
  }

  // documents des autres ordinateurs : ceux d'ici sont déjà trouvés sur place
  async function search(q, limit) {
    if (!o.central()?.hub?.()) return [];
    let hits; try { hits = await o.central().request('POST', '/memory/docs/search', { q, limit: Math.min(50, limit * 2) }); } catch { return []; }
    return (Array.isArray(hits) ? hits : []).filter(h => ID.test(h?.id) && typeof h.text === 'string' && !mine.has(h.id.split(':')[0])).slice(0, limit)
      .map(h => ({ id: 'o-' + h.id, source: 'file', online: true, title: [h.doc, h.kind === 'resume' ? '' : h.title].filter(x => typeof x === 'string' && x).join(' › ').slice(0, 700), project: String(h.project || ''), machine: String(h.machine || ''), date: Number(h.date) || 0, text: h.text.slice(0, 4000) }));
  }
  async function item(id) {
    if (!ID.test(id) || !o.central()?.hub?.()) return null;
    const r = await o.central().request('GET', '/memory/docs/' + id).catch(() => null);
    return typeof r?.text === 'string' ? { title: r.text.split('\n')[0].replace(/^# /, '').slice(0, 600), text: r.text.slice(0, 200e3) } : null;
  }
  return {
    push, search, item, has: root => st.folders.includes(root),
    set(root, on) { st.folders = [...st.folders.filter(f => f !== root), ...(on ? [root] : [])]; save(); },
    never(words) { st.never = words; save(); },
    keep(roots) { const next = st.folders.filter(f => roots.includes(f)); if (next.length !== st.folders.length) { st.folders = next; save(); } },
    view: () => ({ offered: !!o.central()?.hub?.(), host: o.central()?.host?.() || '', never: st.never, ...status }),
    stop() { stopped = true; clearTimeout(timer); },
  };
}
const ID = /^doc-[0-9a-f]{16}(?:-\d{1,2})?(?::\d{1,6})?$/;

module.exports = { online, plan, cardsOf, cut, companyRepo };
