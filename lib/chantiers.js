'use strict';
// Écran Chantier (public/chantiers.js) : chantiers des dossiers de sessions, lus dans les documents que la méthode écrit
// (plugin/chantier) : journal.md (étapes), stories/, decisions.md (choix pris à la place de l'utilisateur). Lecture
// seule ; changer une décision ou reprendre = un message à une session. Dossiers cherchés : docs/chantiers du dépôt (et de
// ses worktrees) et ~/.csm-chantiers/<dépôt> (documents hors du dépôt). Un dépôt qui a une session verrouillée n'est pas
// lu du tout ; un nom de dépôt porté par deux projets connus non plus (on ne sait pas à qui sont ces documents).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { projectRoot } = require('./projectcard');

const STEPS = ['cadrer', 'concevoir', 'decouper', 'realiser', 'auditer', 'corriger', 'verifier', 'livrer'];
const MAX_READ = 512 * 1024, MAX_DIRS = 300, MAX_SHOWN = 60;
const SLUG = /^\w[\w.-]{0,79}$/;
const plain = v => String(v).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// lignes d'un tableau Markdown : cellules, « \| » compris, sans l'en-tête ni le séparateur
function tableRows(text) {
  return String(text).split('\n').filter(l => /^\s*\|.*\|\s*$/.test(l) && !/^[\s|:-]+$/.test(l))
    .map(l => l.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim().replaceAll(String.raw`\|`, '|')));
}

// « s-01 », « s-02 a s-06 », « s-01, s-07 » → numéros
function storiesIn(text) {
  const out = new Set();
  for (const m of text.matchAll(/s-(\d{1,3})(?: ?(?:a|-|–|\.\.|→) ?s-(\d{1,3}))?/g)) {
    const from = Number(m[1]), to = Math.min(Number(m[2] || m[1]), from + 99);
    for (let n = from; n <= to; n++) out.add(n);
  }
  return [...out];
}

function parseJournal(text) {
  const head = (text.split('\n').find(l => l.startsWith('# ')) || '').slice(2).trim(), cut = head.lastIndexOf('—');
  const title = cut > 0 && plain(head.slice(cut + 1)).trim() === 'journal' ? head.slice(0, cut).trim() : head;
  const level = /^niveau\s*:\s*([0-3])/m.exec(text)?.[1];
  const rows = tableRows(text).filter(c => c.length >= 4 && plain(c[0]) !== 'date').map(c => {
    const [step, ...more] = plain(c[1]).split(/\s+/);
    return { at: c[0], step, stories: storiesIn(more.join(' ')), state: plain(c[2]), text: c[3] };
  }).filter(r => STEPS.includes(r.step));
  return { title, level: level === undefined ? null : Number(level), rows };
}

// état de chaque étape : la dernière ligne du journal dit où on en est ; ce qui la suit est à refaire ou à venir
function progress(rows, stories) {
  const last = rows.at(-1), done = new Set(rows.filter(r => r.step === 'realiser' && r.state === 'fait').flatMap(r => r.stories));
  const total = Math.max(stories, done.size), at = last ? STEPS.indexOf(last.step) : -1;
  const steps = STEPS.map((id, i) => {
    if (i < at) return { id, state: 'done' };
    if (i > at) return { id, state: 'todo' };
    if (last.state === 'suspendu' || last.state === 'annule') return { id, state: 'stopped' };
    return { id, state: last.state === 'fait' && !(id === 'realiser' && done.size < total) ? 'done' : 'now' };
  });
  let state = 'running';
  if (!last) state = 'new';
  else if (last.state === 'annule') state = 'cancelled';
  else if (last.state === 'suspendu') state = 'stopped';
  else if (last.step === 'livrer' && last.state === 'fait') state = 'finished';
  return { steps, state, stories: { done: done.size, total }, last: last ? { at: last.at, step: last.step, text: last.text.slice(0, 600) } : null };
}

const DEC_STATES = ['par defaut', 'confirme', 'change', 'bloquante', 'attend un avis exterieur'];
function parseDecisions(text) {
  return tableRows(text).filter(c => c.length >= 6 && /^DC-\d{1,3}$/.test(c[0])).slice(0, 40)
    .map(([id, question, choice, why, source, raw]) => {
      const label = raw.replaceAll('*', '').trim(), low = plain(label); // « **bloquante** », « changé (avant : A4) »
      return { id, question, choice, why, source, label, state: DEC_STATES.find(s => low.startsWith(s)) || '' };
    });
}

// fichier ordinaire (jamais un lien), début seulement au-delà de MAX_READ
async function read(file) {
  try {
    const st = await fs.promises.lstat(file);
    if (!st.isFile()) return null;
    if (st.size <= MAX_READ) return { text: await fs.promises.readFile(file, 'utf8'), at: st.mtimeMs };
    const fh = await fs.promises.open(file, 'r');
    try { const b = Buffer.alloc(MAX_READ); await fh.read(b, 0, MAX_READ, st.size - MAX_READ); return { text: b.toString('utf8'), at: st.mtimeMs }; } finally { await fh.close(); }
  } catch { return null; }
}
async function readOne(dir, slug) {
  const base = path.join(dir, slug), j = await read(path.join(base, 'journal.md'));
  if (!j) return null;
  const { title, level, rows } = parseJournal(j.text);
  let stories = 0;
  try { stories = (await fs.promises.readdir(path.join(base, 'stories'))).filter(f => /^S-\d+\.md$/.test(f)).length; } catch { /* pas encore découpé */ }
  const d = await read(path.join(base, 'decisions.md'));
  return { slug, title: title || slug, level, at: Math.max(j.at, d?.at || 0), ...progress(rows, stories), decisions: d ? parseDecisions(d.text) : [] };
}

const real = async p => { try { return await fs.promises.realpath(p); } catch { return ''; } };
// sous-dossiers d'un dossier de chantiers, s'il est vraiment dans « base » (docs/chantiers peut être un lien vers ailleurs)
async function slugsOf(dir, base) {
  const [d, b] = await Promise.all([real(dir), real(base)]);
  if (!d || !b || !d.startsWith(b + path.sep)) return [];
  try { return (await fs.promises.readdir(d, { withFileTypes: true })).filter(e => e.isDirectory() && SLUG.test(e.name)).map(e => ({ dir: d, slug: e.name })); } catch { return []; }
}

const readText = f => { try { return fs.readFileSync(f, 'utf8').slice(0, 64 * 1024); } catch { return ''; } };
// dépôt d'un dossier : le principal pour un worktree, et les noms sous lesquels la méthode a pu ranger ses documents
function repoOf(root) {
  const link = /^gitdir:\s*(\S.*)$/m.exec(readText(path.join(root, '.git')))?.[1]?.trim();
  const at = link ? path.resolve(root, link) : '', cut = at.lastIndexOf(path.join(path.sep, '.git', 'worktrees') + path.sep);
  const main = cut > 0 ? at.slice(0, cut) : root;
  const url = readText(path.join(main, '.git', 'config')).split('\n').map(x => x.split('=')).find(x => x.length > 1 && x[0].trim() === 'url')?.slice(1).join('=').trim() || '';
  const remote = path.posix.basename(url.replaceAll('\\', '/')).replace(/\.git$/, '');
  return { main, names: [...new Set([path.basename(main), remote])].filter(n => SLUG.test(n)) };
}

module.exports = function chantiers(ctx) {
  const { route, json, readBody, sessions } = ctx;
  const home = () => process.env.CSM_CHANTIERS_HOME || path.join(os.homedir(), '.csm-chantiers');
  const rootOf = s => { try { return projectRoot(s.cwd); } catch { return s.cwd; } };
  // dépôts des sessions : { main, names, roots, sessions, locked }
  function repos() {
    const out = new Map();
    for (const s of sessions.values()) {
      if (!s.cwd) continue;
      const root = rootOf(s), { main, names } = repoOf(root);
      if (!out.has(main)) out.set(main, { main, names, roots: new Set(), sessions: [], locked: false });
      const r = out.get(main);
      r.roots.add(root); r.sessions.push(s); r.locked ||= !!s.lock;
    }
    return [...out.values()];
  }
  async function list() {
    const all = repos(), owners = new Map();
    for (const r of all) for (const n of r.names) owners.set(n, (owners.get(n) || 0) + 1);
    const lists = await Promise.all(all.filter(r => !r.locked).map(async repo => {
      const inside = [...repo.roots].map(root => slugsOf(path.join(root, 'docs', 'chantiers'), root));
      const outside = repo.names.filter(n => owners.get(n) === 1).map(n => slugsOf(path.join(home(), n), home()));
      return (await Promise.all([...inside, ...outside])).flat().map(x => ({ ...x, repo }));
    }));
    const read1 = await Promise.all(lists.flat().slice(0, MAX_DIRS).map(async f => {
      const c = await readOne(f.dir, f.slug);
      return c && { ...c, key: `${f.repo.main}|${f.slug}`, project: path.basename(f.repo.main), sessions: f.repo.sessions.map(s => ({ id: s.id, name: s.name })) };
    }));
    // même chantier vu depuis plusieurs worktrees : le plus récent
    const best = new Map();
    for (const c of read1.filter(Boolean)) if (!best.has(c.key) || best.get(c.key).at < c.at) best.set(c.key, c);
    return [...best.values()].sort((a, b) => b.at - a.at).slice(0, MAX_SHOWN);
  }
  route('GET', /^\/api\/chantiers$/, async ({ res }) => json(res, 200, await list()));

  // message à une session du même projet : reprendre, ou changer une décision (une ligne, tapée par l'utilisateur)
  route('POST', /^\/api\/chantiers\/say$/, async ({ req, res }) => {
    const b = await readBody(req) || {}, s = sessions.get(String(b.session || '')), slug = String(b.slug || '');
    if (!s || s.lock) return json(res, 404, { error: 'session inconnue' });
    if (!SLUG.test(slug)) return json(res, 400, { error: 'chantier inconnu' });
    if (ctx.getSettings?.().chantier === false) return json(res, 409, { error: 'méthode Chantier désactivée' });
    if (!(await list()).some(c => c.slug === slug && c.sessions.some(x => x.id === s.id))) return json(res, 404, { error: 'ce chantier n’est pas dans le projet de cette session' });
    let text = `/chantier ${slug}`;
    if (b.decision !== undefined) {
      const choice = String(b.choice || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!/^DC-\d{1,3}$/.test(String(b.decision)) || !choice) return json(res, 400, { error: 'décision ou choix manquant' });
      text = `Chantier ${slug} — ${b.decision} : ${choice}`;
    }
    if (!s.pty && !s.sleeping) return json(res, 409, { error: 'session arrêtée : reprends-la d’abord' });
    ctx.enqueue(s, text);
    json(res, 200, { ok: true });
  });
};
Object.assign(module.exports, { parseJournal, parseDecisions, progress, STEPS });
