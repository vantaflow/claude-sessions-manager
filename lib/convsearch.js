'use strict';
// Recherche dans le texte des conversations Claude Code (~/.claude/projects/<dossier>/<id>.jsonl), sessions
// synchronisées depuis les autres machines comprises (leur transcript est copié ici par la synchro).
// Les transcripts pèsent des Go (sorties d'outils) : on n'en garde qu'un extrait texte (demandes de
// l'utilisateur et réponses de Claude), une ligne par message, dans DATA/conv-text/<id>.txt. Un transcript ne fait
// que grandir : seule la partie ajoutée depuis la dernière fois est relue (position gardée dans <id>.pos).
// Format d'une ligne : « u|a <TAB> date ISO <TAB> texte » (blancs et retours à la ligne réduits à une espace).
const fs = require('fs');
const path = require('path');

const CHUNK = 4 * 1024 * 1024;
const MAX_RESULTS = 200;
const SKIP_DIR = /observer-sessions/i; // sessions internes de claude-mem
const ID = /^[\w-]{8,80}$/;

// accents ignorés : chaque lettre de la recherche accepte ses variantes accentuées
const VARIANTS = { a: 'aàâäáãå', c: 'cç', e: 'eéèêë', i: 'iîïíì', o: 'oôöóòõ', u: 'uùûüú', y: 'yÿý', n: 'nñ' };
const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function pattern(q) {
  let src = '';
  for (const ch of fold(q)) {
    if (VARIANTS[ch]) src += `[${VARIANTS[ch]}]`;
    else if (/\s/.test(ch)) src += '\\s+';
    else src += ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(src, 'giu');
}

// texte d'un message de transcript (null : rien à chercher dedans)
function messageText(o) {
  if (!o || o.isMeta || o.isSidechain || !o.message) return null;
  const role = o.type === 'user' ? 'u' : o.type === 'assistant' ? 'a' : null;
  if (!role) return null;
  const c = o.message.content;
  const parts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter(p => p && p.type === 'text' && typeof p.text === 'string').map(p => p.text) : [];
  let txt = parts.join(' ').replace(/\s+/g, ' ').trim();
  // messages ajoutés par Claude Code ou CSM (<system-reminder>, <command-name>…, « Caveat: ») : pas des demandes
  if (!txt || (role === 'u' && (txt.startsWith('<') || txt.startsWith('Caveat:')))) return null;
  if (txt.length > 20000) txt = txt.slice(0, 20000);
  return `${role}\t${o.timestamp || ''}\t${txt}\n`;
}

function createConvSearch({ projectsDir, dataDir }) {
  const dir = path.join(dataDir, 'conv-text');
  const meta = new Map(); // id → { file, cwd, title }

  // met à jour l'extrait d'un transcript (lecture de la partie ajoutée seulement)
  function refresh(file, id) {
    let st; try { st = fs.statSync(file); } catch { return false; }
    const txtFile = path.join(dir, `${id}.txt`), posFile = path.join(dir, `${id}.pos`);
    let pos = 0;
    try { pos = Number(fs.readFileSync(posFile, 'utf8')) || 0; } catch { }
    if (pos > st.size) { pos = 0; try { fs.rmSync(txtFile, { force: true }); } catch { } } // transcript remplacé
    if (pos === st.size) return fs.existsSync(txtFile) || pos === 0;
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(file, 'r');
    try {
      let rest = Buffer.alloc(0), out = '';
      const buf = Buffer.alloc(CHUNK);
      while (pos < st.size) {
        const n = fs.readSync(fd, buf, 0, Math.min(CHUNK, st.size - pos), pos);
        if (n <= 0) break;
        const data = Buffer.concat([rest, buf.subarray(0, n)]);
        const last = data.lastIndexOf(0x0a);
        if (last < 0) { rest = data; pos += n; continue; }
        for (const line of data.subarray(0, last).toString('utf8').split('\n')) {
          if (!line.startsWith('{')) continue;
          let o; try { o = JSON.parse(line); } catch { continue; }
          const m = meta.get(id);
          if (m && !m.cwd && o.cwd) m.cwd = o.cwd;
          if (m && o.type === 'custom-title' && o.customTitle) { m.title = o.customTitle; m.custom = true; }
          else if (m && o.type === 'ai-title' && o.aiTitle && !m.custom) m.title = o.aiTitle;
          const t = messageText(o); if (t) out += t;
        }
        rest = data.subarray(last + 1);
        pos += n;
      }
      pos -= rest.length; // ligne incomplète (Claude écrit encore) : relue la prochaine fois
      if (out) fs.appendFileSync(txtFile, out);
      fs.writeFileSync(posFile, String(pos));
    } finally { fs.closeSync(fd); }
    return true;
  }

  function transcripts() {
    const list = [];
    let dirs = []; try { dirs = fs.readdirSync(projectsDir); } catch { return list; }
    for (const d of dirs) {
      if (SKIP_DIR.test(d)) continue;
      let files; try { files = fs.readdirSync(path.join(projectsDir, d)); } catch { continue; }
      for (const f of files) {
        if (!f.endsWith('.jsonl')) continue;
        const id = f.slice(0, -6);
        if (ID.test(id)) list.push({ id, file: path.join(projectsDir, d, f) });
      }
    }
    return list;
  }

  // met à jour tous les extraits, en rendant la main entre deux fichiers (le serveur reste réactif)
  let indexing = null;
  function update() {
    if (indexing) return indexing;
    indexing = (async () => {
      for (const { id, file } of transcripts()) {
        if (!meta.has(id)) meta.set(id, { file, cwd: '', title: '' });
        else meta.get(id).file = file;
        try { refresh(file, id); } catch { }
        await new Promise(r => setImmediate(r));
      }
    })().finally(() => { indexing = null; });
    return indexing;
  }

  // titre et dossier d'une conversation déjà extraite avant ce lancement (meta non relue) : début du transcript
  function describe(id) {
    const m = meta.get(id);
    if (!m || (m.cwd && m.title)) return m;
    try {
      const fd = fs.openSync(m.file, 'r');
      try {
        const b = Buffer.alloc(256 * 1024), n = fs.readSync(fd, b, 0, b.length, 0);
        for (const line of b.subarray(0, n).toString('utf8').split('\n')) {
          if (!line.startsWith('{')) continue;
          let o; try { o = JSON.parse(line); } catch { continue; }
          if (!m.cwd && o.cwd) m.cwd = o.cwd;
          if (o.type === 'custom-title' && o.customTitle) { m.title = o.customTitle; m.custom = true; }
          else if (o.type === 'ai-title' && o.aiTitle && !m.custom) m.title = o.aiTitle;
          if (!m.title && o.type === 'user' && !o.isMeta) { const t = messageText(o); if (t) m.title = t.split('\t')[2].slice(0, 80); }
        }
      } finally { fs.closeSync(fd); }
    } catch { }
    return m;
  }

  async function search(q, { limit = MAX_RESULTS } = {}) {
    q = String(q || '').trim();
    if (q.length < 2) return { results: [], truncated: false };
    await update();
    const re = pattern(q);
    const results = [];
    for (const id of meta.keys()) {
      let txt; try { txt = fs.readFileSync(path.join(dir, `${id}.txt`), 'utf8'); } catch { continue; }
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(txt))) {
        const start = txt.lastIndexOf('\n', m.index) + 1, end = txt.indexOf('\n', m.index);
        const line = txt.slice(start, end < 0 ? txt.length : end);
        const t1 = line.indexOf('\t'), t2 = line.indexOf('\t', t1 + 1);
        const at = m.index - start - t2 - 1;
        if (t1 < 0 || t2 < 0 || at < 0) { re.lastIndex = (end < 0 ? txt.length : end) + 1; continue; } // dans l'en-tête
        const text = line.slice(t2 + 1);
        const from = Math.max(0, at - 60);
        results.push({
          conv: id, role: line.slice(0, t1) === 'u' ? 'user' : 'assistant', ts: line.slice(t1 + 1, t2),
          snippet: (from ? '…' : '') + text.slice(from, at + m[0].length + 100), at: at - from + (from ? 1 : 0), len: m[0].length,
        });
        re.lastIndex = (end < 0 ? txt.length : end) + 1; // une occurrence par message
      }
    }
    results.sort((a, b) => (b.ts > a.ts ? 1 : b.ts < a.ts ? -1 : 0));
    const out = results.slice(0, limit);
    for (const r of out) { const d = describe(r.conv) || {}; r.cwd = d.cwd || ''; r.title = d.title || ''; }
    return { results: out, truncated: results.length > limit };
  }

  // Recherche par mots pour le Savoir (lib/hub) : les messages qui réunissent le plus de mots de la question, les mots rares
  // d'abord, un par conversation, avec le message voisin (question ou réponse). Extraits relus à chaque demande : rien ne reste
  // en mémoire vive. hidden(id) : conversation d'une session verrouillée → [{ conv, at, ts, title, cwd, text }]
  const MAX_WORDS = 12, AROUND = 700;
  const read = id => fs.promises.readFile(path.join(dir, `${id}.txt`), 'utf8').catch(() => '');
  // un groupe par mot, reconnu au début d'un mot du texte
  function anyOf(list) {
    const groups = list.map(w => '(' + pattern(w).source + ')').join('|');
    return new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${groups})`, 'giu');
  }
  // le meilleur message de chaque conversation ; à égalité, le plus récent. Au moins la moitié des mots, les mots rares comptent plus
  function bestOf(found, count) {
    const seen = new Array(count).fill(0), best = new Map();
    for (const f of found) for (const w of f.set) seen[w]++;
    const weight = seen.map(n => Math.log(1 + found.length / (n || 1)));
    for (const f of found.filter(x => x.set.size >= Math.ceil(count / 2))) {
      f.score = [...f.set].reduce((n, w) => n + weight[w], 0);
      if (f.score >= (best.get(f.id)?.score ?? 0)) best.set(f.id, f);
    }
    return [...best.values()].sort((a, b) => b.score - a.score);
  }
  async function find(words, { limit = 10, hidden = () => false } = {}) {
    const list = [...new Set(words.map(fold))].filter(w => w.length > 1).slice(0, MAX_WORDS);
    if (!list.length) return [];
    await update();
    const re = anyOf(list), found = [], out = [];
    for (const id of meta.keys()) {
      const txt = hidden(id) ? '' : await read(id);
      for (const [at, set] of messagesWith(txt, re)) found.push({ id, at, set });
    }
    for (const f of bestOf(found, list.length).slice(0, limit)) {
      const p = passageAt(await read(f.id), f.at, re), d = describe(f.id) || {};
      if (p) out.push({ conv: f.id, at: f.at, title: d.title || '', cwd: d.cwd || '', ...p });
    }
    return out;
  }
  // messages d'un extrait qui contiennent un des mots → [[début de la ligne, numéros des mots]]
  function messagesWith(txt, re) {
    const lines = new Map(); let m;
    re.lastIndex = 0;
    while ((m = re.exec(txt))) {
      const at = txt.lastIndexOf('\n', m.index) + 1, n = m.findIndex((x, i) => i > 0 && x !== undefined) - 1;
      if (!lines.has(at)) lines.set(at, new Set());
      lines.get(at).add(n);
    }
    return lines;
  }
  const parse = line => { const [who, ts, ...rest] = line.split('\t'); return { who, ts, text: rest.join('\t') }; };
  // le message trouvé, autour de ses mots, et son voisin : la réponse après une question, la question avant une réponse
  function passageAt(txt, at, re) {
    const lineAt = i => { const end = txt.indexOf('\n', i); return txt.slice(i, end < 0 ? txt.length : end); };
    const line = lineAt(at), me = parse(line), next = at + line.length + 1;
    if (!me.text) return null;
    let other = null;
    if (me.who === 'u' && next < txt.length) other = parse(lineAt(next));
    else if (me.who !== 'u' && at) other = parse(lineAt(txt.lastIndexOf('\n', at - 2) + 1));
    re.lastIndex = 0;
    const from = Math.max(0, (re.exec(me.text)?.index || 0) - 150), mine = (from ? '…' : '') + me.text.slice(from, from + AROUND);
    const say = (who, text) => `${who === 'u' ? 'Toi' : 'Claude'} : ${text}`, near = other?.text && other.who !== me.who ? say(other.who, other.text.slice(0, AROUND)) : '';
    return { ts: Date.parse(me.ts) || 0, text: (me.who === 'u' ? [say('u', mine), near] : [near, say('a', mine)]).filter(Boolean).join('\n') };
  }

  // les messages autour d'un résultat (at : début de sa ligne dans l'extrait) ; null : inconnu
  async function around(id, at, { before = 2, after = 4, max = 3000 } = {}) {
    if (!ID.test(id) || !Number.isSafeInteger(at) || at < 0) return null;
    const txt = await fs.promises.readFile(path.join(dir, `${id}.txt`), 'utf8').catch(() => '');
    if (at >= txt.length || (at && txt[at - 1] !== '\n')) return null;
    let from = at;
    for (let i = 0; i < before && from > 0; i++) from = txt.lastIndexOf('\n', from - 2) + 1;
    const list = txt.slice(from, at).split('\n').filter(Boolean).concat(txt.slice(at, at + 200e3).split('\n').filter(Boolean).slice(0, after + 1)), d = describe(id) || {};
    return { title: d.title || '', cwd: d.cwd || '', text: list.map(parse).map(m => `${m.who === 'u' ? 'Toi' : 'Claude'} : ${m.text.slice(0, max)}${m.text.length > max ? '…' : ''}`).join('\n\n') };
  }

  const cwdOf = id => describe(id)?.cwd || '';

  return { search, find, around, cwdOf, update, _pattern: pattern, _messageText: messageText };
}

module.exports = { createConvSearch };
