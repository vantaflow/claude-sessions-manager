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

  return { search, update, _pattern: pattern, _messageText: messageText };
}

module.exports = { createConvSearch };
