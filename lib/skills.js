'use strict';
// Skills et commandes disponibles dans une session : ceux du dossier (.claude/skills, .claude/commands), les
// personnels (~/.claude/skills, ~/.claude/commands) et ceux des plugins activés. Pour chacun : la commande qui
// l'appelle (/nom ou /plugin:nom), sa description (en-tête du SKILL.md) et d'où il vient.
const fs = require('fs');
const path = require('path');
const os = require('os');

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const NAME = /^[\w.-]{1,80}$/;
// fichiers du dossier d'une session (dépôt cloné, non fiable) : lib/safefile.js readUntrusted ; texte ou null
const safefile = require('./safefile');
const readUntrusted = f => safefile.readUntrusted(f).text || null;
const readJsonUntrusted = f => { const t = readUntrusted(f); try { return t ? JSON.parse(t) : null; } catch { return null; } };

// En-tête YAML simple (clé: valeur, valeur entre guillemets, bloc « > » ou « | » sur plusieurs lignes).
function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([\w-]+):([^]*)$/.exec(lines[i]);
    if (!kv || /[\n\r\u2028\u2029]/.test(kv[2].trimStart())) continue;
    let v = kv[2].trim();
    if (/^[>|][+-]?$/.test(v) || v === '') {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S|^\s*$/.test(lines[i + 1]) && !/^[\w-]+:/.test(lines[i + 1])) block.push(lines[++i].trim());
      v = block.join(' ').trim();
    } else if (/^".*"$/.test(v)) v = v.slice(1, -1).replaceAll(/\\(["\\])/g, '$1'); // YAML entre guillemets doubles : \" et \\
    else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replaceAll("''", "'");
    out[kv[1]] = v;
  }
  return out;
}
// Sans en-tête : première ligne de texte (hors titre vide) comme description.
function firstLine(text) {
  const body = text.replace(/^---[\s\S]*?\n---\r?\n?/, '');
  const l = body.split(/\r?\n/).map(x => x.replace(/^#+\s*/, '').trim()).find(Boolean);
  return l || '';
}
const clip = s => (s.length > 600 ? s.slice(0, 597) + '…' : s);

function read(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } }
function dirs(d) { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() || e.isSymbolicLink()).map(e => e.name); } catch { return []; } }

// skills/<nom>/SKILL.md d'une racine.
function scanRoot(root, { source, plugin = '' }) {
  const out = [];
  const pre = plugin ? plugin + ':' : '';
  for (const d of dirs(path.join(root, 'skills'))) {
    const text = read(path.join(root, 'skills', d, 'SKILL.md'));
    if (text == null) continue;
    const fm = frontmatter(text);
    if (String(fm['user-invocable']) === 'false') continue; // réservé à Claude, pas appelable par /
    const name = NAME.test(fm.name || '') ? fm.name : d;
    out.push({ kind: 'skill', name, command: '/' + pre + name, description: clip(fm.description || firstLine(text)), source, plugin, args: fm['argument-hint'] || '' });
  }
  return out;
}

// commands/**/*.md d'une racine : /nom (le sous-dossier ne change pas le nom, comme dans Claude Code)
function scanCommands(root, { source, plugin = '' }) {
  const out = [], pre = plugin ? plugin + ':' : '';
  const walk = (dir, depth) => {
    let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(dir, e.name);
      if ((e.isDirectory() || e.isSymbolicLink()) && depth < 3 && !e.name.startsWith('.')) { walk(p, depth + 1); continue; }
      if (!/\.md$/i.test(e.name)) continue;
      const text = read(p); if (text == null) continue;
      const fm = frontmatter(text), name = e.name.replace(/\.md$/i, '');
      if (!NAME.test(name)) continue;
      out.push({ kind: 'command', name, command: '/' + pre + name, description: clip(fm.description || firstLine(text)), source, plugin, args: fm['argument-hint'] || '' });
    }
  };
  walk(path.join(root, 'commands'), 0);
  return out;
}

// Plugins activés : installés (installed_plugins.json) et non désactivés dans les réglages personnels ou du dossier.
function plugins(cwd, override = {}) {
  const dir = claudeDir();
  const inst = readJson(path.join(dir, 'plugins', 'installed_plugins.json')) || {};
  const enabled = { ...(readJson(path.join(dir, 'settings.json'))?.enabledPlugins || {}) };
  if (cwd) for (const f of ['settings.json', 'settings.local.json']) Object.assign(enabled, readJsonUntrusted(path.join(cwd, '.claude', f))?.enabledPlugins || {});
  Object.assign(enabled, override); // réglages passés par l'app à ses sessions (--settings)
  const out = [];
  for (const [key, list] of Object.entries(inst.plugins || {})) {
    if (enabled[key] === false) continue;
    const e = (Array.isArray(list) ? list : [list]).find(x => x?.installPath && (x.scope !== 'project' && x.scope !== 'local' || !x.projectPath || (cwd && path.resolve(x.projectPath) === path.resolve(cwd))));
    if (!e) continue;
    const name = readJson(path.join(e.installPath, '.claude-plugin', 'plugin.json'))?.name || key.split('@')[0];
    out.push({ key, name, root: e.installPath });
  }
  return out;
}

// agents/*.md d'une racine : @nom (@plugin:nom), comme les choisit Claude Code (sous-agents)
// untrusted : racine dans le dossier de la session (lecture bornée, liens refusés)
function scanAgents(root, { source, plugin = '', untrusted = false }) {
  const out = [], pre = plugin ? plugin + ':' : '', dir = path.join(root, 'agents');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.md')); } catch { return out; }
  for (const f of files) {
    const text = untrusted ? readUntrusted(path.join(dir, f)) : read(path.join(dir, f));
    if (text == null) continue;
    const fm = frontmatter(text), base = f.slice(0, -3);
    const name = NAME.test(fm.name || '') ? fm.name : base;
    out.push({ kind: 'agent', name, command: '@' + pre + name, description: clip(fm.description || firstLine(text)), source, plugin, args: '' });
  }
  return out;
}

// plugins livrés avec CSM et chargés par --plugin-dir (server.js) : méthode Chantier, skills et agents de CSM
function bundled(st = {}) {
  const root = path.join(__dirname, '..', 'plugin');
  return [['chantier', st.chantier !== false], ['kalyxo', st.csmTools !== false]]
    .filter(([n, on]) => on && fs.existsSync(path.join(root, n, '.claude-plugin', 'plugin.json'))).map(([name]) => ({ name, root: path.join(root, name) }));
}
// plugins coupés par l'app dans ses sessions (comme sessionSettings, server.js) : claude-mem quand la mémoire IA est active
const appOverride = (st = {}) => ({ 'claude-mem@thedotmack': (st.memoryEngine || 'native') === 'claude-mem' && st.memoryAI === false });
// Agents qu'une session de CSM de ce dossier peut appeler (« @nom », « @plugin:nom ») : dossier, personnels, plugins
// installés et activés, plugins livrés (Chantier, CSM) selon les réglages. Noms seulement.
// project: false → sans les agents du dossier (non fiables : agent d'une capacité, lib/engineering.js)
function listAgents(cwd, st = {}, { project = true } = {}) {
  const out = new Set();
  const add = (root, o) => { for (const a of scanAgents(root, o)) out.add(a.command); };
  if (cwd && project) add(path.join(cwd, '.claude'), { source: 'project', untrusted: true });
  add(claudeDir(), { source: 'user' });
  for (const p of [...plugins(cwd, appOverride(st)), ...bundled(st)]) add(p.root, { source: 'plugin', plugin: p.name });
  return [...out];
}
// Origine d'un plugin, pour l'expliquer dans la fenêtre : livré avec Kalyxo, extension de Kalyxo (dossier csm/ avec au
// moins une extension) ou simple plugin de Claude Code.
function originOf(root, own) {
  if (own) return 'kalyxo';
  try { return fs.readdirSync(path.join(root, 'csm')).some(f => f.endsWith('.csm.json')) ? 'extension' : 'plugin'; } catch { return 'plugin'; }
}
// Skills et agents apportés par un plugin (Réglages › Extensions).
const countsOf = root => ({ skills: scanRoot(root, { source: 'plugin' }).length, agents: scanAgents(root, { source: 'plugin' }).length });
function listSkills(cwd, override, extra = []) {
  const all = [];
  const both = (root, o) => [...scanRoot(root, o), ...scanCommands(root, o), ...scanAgents(root, o)];
  if (cwd) all.push(...both(path.join(cwd, '.claude'), { source: 'project' }));
  all.push(...both(claudeDir(), { source: 'user' }));
  for (const p of [...plugins(cwd, override), ...extra]) {
    const origin = originOf(p.root, extra.includes(p));
    all.push(...both(p.root, { source: 'plugin', plugin: p.name }).map(x => ({ ...x, origin })));
  }
  // même nom à deux endroits : le dossier passe avant le personnel, le skill avant la commande (comme Claude Code)
  const seen = new Set();
  return all.filter(s => !seen.has(s.command) && seen.add(s.command));
}

// Anciens noms des skills et agents livrés (« csm:relire », avant la 3.130.3) encore présents dans un prompt, une tâche
// programmée, une file d'attente ou une extension : convertis au moment de servir.
const OLD_NAMES = /(?<![\w.:-])csm:(relire|commit|pr|tests|publier|reprise|debat|memoire|relecteur|explorateur|testeur|securite|transactions)(?!\w)/g;
const renamed = v => (typeof v === 'string' ? v.replaceAll(OLD_NAMES, 'kalyxo:$1') : v);

module.exports = function (ctx) {
  const { route, json, sessions } = ctx;
  route('GET', /^\/api\/skills$/, async ({ res, url }) => {
    let cwd = url.searchParams.get('cwd') || '';
    const sid = url.searchParams.get('session');
    if (sid && sessions.get(sid)) cwd = sessions.get(sid).cwd || cwd;
    if (cwd && !fs.existsSync(cwd)) cwd = '';
    // comme sessionSettings (server.js) : claude-mem coupé dans les sessions de l'app quand la mémoire IA est active
    const st = ctx.getSettings?.() || {};
    json(res, 200, listSkills(cwd, appOverride(st), bundled(st)));
  });
  // création d'un skill (skills/<nom>/SKILL.md) ou d'un agent (agents/<nom>.md), personnel (~/.claude) ou du dossier
  // de la session (.claude/) ; jamais d'écrasement ; route réservée à la machine (remoteForbidden, server.js)
  route('POST', /^\/api\/skills$/, async ({ req, res }) => {
    const b = await ctx.readBody(req).catch(() => null) || {};
    const r = createItem(b, id => sessions.get(id));
    json(res, r.code, r.code === 200 ? { command: r.command, file: r.file } : { error: r.error });
  });
};
const NEW_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const yamlStr = v => '"' + v.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
function createItem(b, sessionOf) {
  const kind = b.kind, scope = b.scope || 'user', name = String(b.name || '');
  if (kind !== 'skill' && kind !== 'agent') return { code: 400, error: 'type inconnu (skill ou agent)' };
  if (!NEW_NAME.test(name)) return { code: 400, error: 'nom : minuscules, chiffres et tirets, 63 caractères au plus' };
  const description = String(b.description || '').replaceAll(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').split(/\s+/).filter(Boolean).join(' ').slice(0, 300); // eslint-disable-line no-control-regex -- caractères de contrôle retirés exprès (YAML)
  if (!description) return { code: 400, error: 'description vide' };
  const body = String(b.body || '');
  if (Buffer.byteLength(body) > 64 * 1024) return { code: 400, error: 'consignes trop longues (64 Ko au plus)' };
  let base;
  if (scope === 'user') base = claudeDir();
  else if (scope === 'project') {
    const cwd = sessionOf(b.session)?.cwd;
    if (!cwd || !fs.existsSync(cwd)) return { code: 400, error: 'session ou dossier introuvable' };
    base = path.join(cwd, '.claude');
    // .claude venu d'un dépôt cloné peut être un lien vers ailleurs : l'écriture doit rester dans le dossier
    try { if (fs.lstatSync(base).isSymbolicLink()) return { code: 400, error: '.claude du dossier est un lien : création refusée' }; } catch { /* absent : créé plus bas */ }
  } else return { code: 400, error: 'portée inconnue (user ou project)' };
  const file = kind === 'skill' ? path.join(base, 'skills', name, 'SKILL.md') : path.join(base, 'agents', name + '.md');
  if (fs.existsSync(file) || (kind === 'skill' && fs.existsSync(path.dirname(file)))) return { code: 409, error: 'existe déjà à cet endroit' };
  const head = ['---', 'name: ' + name, 'description: ' + yamlStr(description), '---', ''].join('\n');
  const madeDir = kind === 'skill' ? path.dirname(file) : '';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, head + '\n' + body.replaceAll('\r\n', '\n').trim() + '\n', { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') return { code: 409, error: 'existe déjà à cet endroit' };
    if (madeDir) fs.rmSync(madeDir, { recursive: true, force: true }); // pas de dossier vide qui bloquerait un nouvel essai
    return { code: 500, error: e.message };
  }
  return { code: 200, command: (kind === 'skill' ? '/' : '@') + name, file };
}
module.exports.listSkills = listSkills;
module.exports.listAgents = listAgents;
module.exports.countsOf = countsOf;
module.exports.renamed = renamed;
module.exports.plugins = plugins;
module.exports.appOverride = appOverride;
module.exports.readJsonUntrusted = readJsonUntrusted;
module.exports.claudeDir = claudeDir;
module.exports.createItem = createItem;
module.exports.frontmatter = frontmatter;
