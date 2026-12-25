'use strict';
// Dossiers ordinaires (sans git) d'une session envoyée sur le serveur (lib/serverlink.js, lib/serverwork.js). Pour le voyage, un
// dossier devient un petit dépôt git à un seul commit : mêmes contrôles et même retour que les projets. Au retour, rien n'est
// jamais remplacé ici : un fichier nouveau est ajouté, un fichier changé arrive à côté, sous « nom (serveur) ».
const fs = require('node:fs');
const path = require('node:path');
const { git } = require('./git');

const SKIP = new Set(['.git', 'node_modules', '.DS_Store', 'Thumbs.db', 'desktop.ini']);
const MAX_FILES = 20000, MAX_BYTES = 1024 ** 3;
const NO_HOOKS = ['-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'user.name=Kalyxo', '-c', 'user.email=kalyxo@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.symlinks=false'];
// réglages d'outils : ajoutés dans un dossier d'ici, ils pourraient lancer des commandes ; jamais déposés, seulement signalés
const CONFIG = [/(^|\/)\.(claude|husky|vscode|github|idea)\//i, /(^|\/)(CLAUDE|CLAUDE\.local|AGENTS)\.md$/i, /(^|\/)\.(mcp\.json|envrc|gitattributes|gitmodules|npmrc)$/i];
const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
const read = f => { try { return fs.readFileSync(f); } catch { return null; } };

// fichiers d'un dossier, chemins avec « / » ; liens et dossiers techniques laissés de côté
function walk(root) {
  const out = []; let bytes = 0;
  const go = rel => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const f = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) go(f);
      else if (e.isFile()) { out.push(f); bytes += fs.statSync(path.join(root, f)).size; }
      if (out.length > MAX_FILES || bytes > MAX_BYTES) throw Object.assign(new Error(`« ${path.basename(root)} » est trop gros (1 Go ou 20 000 fichiers au plus)`), { code: 413 });
    }
  };
  go('');
  return out;
}
// contenu enregistré à l'octet près : aucune conversion de fins de ligne ni filtre, quoi que disent les fichiers du dossier
async function newRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const g = (args, o) => git(dir, [...NO_HOOKS, ...args], o);
  await g(['init', '-q', '--template=']);
  fs.mkdirSync(path.join(dir, '.git', 'info'), { recursive: true }); fs.writeFileSync(path.join(dir, '.git', 'info', 'attributes'), '* -text -filter -diff -merge\n');
  return g;
}
async function commitAll(g, message) {
  await g(['add', '-A', '-f']);
  await g(['commit', '-q', '--no-verify', '--allow-empty', '-m', message]);
  return (await g(['rev-parse', 'HEAD'])).out.trim();
}
// dossier copié en petit dépôt ; refuse(f) : fichier laissé ici. Rend { head, skipped }
async function packFolder(root, to, refuse = () => false) {
  const files = walk(root), g = await newRepo(to), skipped = files.filter(refuse), left = new Set(skipped);
  for (const f of files) if (!left.has(f)) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(root, f), path.join(to, f)); }
  return { head: await commitAll(g, 'Dossier au départ vers le serveur'), skipped };
}

function beside(dst) {
  const { dir, name, ext } = path.parse(dst); let n = 1, f = path.join(dir, `${name} (serveur)${ext}`);
  while (fs.existsSync(f)) { n++; f = path.join(dir, `${name} (serveur ${n})${ext}`); }
  return f;
}
// un fichier revenu, déposé dans `target` sans jamais rien remplacer ni en sortir (liens compris) ; rend le nom écrit, '' si déjà là
function place(src, target, f) {
  const dst = path.join(target, ...f.split('/')), body = read(src), here = read(dst);
  if (!body) throw new Error('illisible');
  if (here?.equals(body)) return '';
  const real = fs.realpathSync(target);
  let up = path.dirname(dst);
  while (!fs.existsSync(up)) up = path.dirname(up);
  const inside = fs.realpathSync(up);
  if (inside !== real && !inside.startsWith(real + path.sep)) throw new Error('hors du dossier');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const to = fs.existsSync(dst) ? beside(dst) : dst;
  fs.writeFileSync(to, body, { flag: 'wx' });
  return path.relative(target, to);
}
// dossier revenu du serveur : { dir, added, refused }. base : état envoyé ('' : tout est nouveau)
async function bringFolder(bundle, tmp, target, base) {
  const g = await newRepo(tmp);
  await g(['fetch', '-q', '--no-tags', bundle, 'refs/heads/kalyxo-retour']);
  await g(['checkout', '-q', '-f', '--detach', 'FETCH_HEAD']);
  const args = base ? ['diff', '--name-only', '--no-renames', '--diff-filter=AMT', '-z', base, 'HEAD'] : ['ls-files', '-z'];
  const files = (await g(args)).out.split('\0').filter(Boolean), added = [], refused = [];
  fs.mkdirSync(target, { recursive: true });
  for (const f of files) {
    if (CONFIG.some(r => r.test(f)) || !fs.lstatSync(path.join(tmp, f), { throwIfNoEntry: false })?.isFile()) { refused.push(f); continue; }
    try { const to = place(path.join(tmp, f), target, f); if (to) added.push(to); } catch { refused.push(f); }
  }
  return { dir: target, added, refused };
}

// dossiers ordinaires cités dans la conversation : ni un projet git, ni dans un projet git, ni un dossier général (Téléchargements…)
function foldersOf(cited, cwd, home, isRepo) {
  const inRepo = d => {
    for (let x = d; x !== home && path.dirname(x) !== x; x = path.dirname(x)) {
      if (isRepo(x)) return true;
    }
    return false;
  };
  const ok = d => {
    const rel = path.relative(home, d).split(path.sep);
    return rel.length >= 2 && !rel.some(x => x === '..' || x.startsWith('.') || SKIP.has(x)) && !['Library', 'AppData'].includes(rel[0]) && isDir(d) && !inRepo(d);
  };
  const out = [];
  for (const p of [cwd, ...cited]) {
    const d = isDir(p) ? p : path.dirname(p);
    if (out.length < 6 && ok(d) && !out.some(x => d === x || d.startsWith(x + path.sep) || x.startsWith(d + path.sep))) out.push(d);
  }
  return out;
}
module.exports = { packFolder, bringFolder, foldersOf, isDir, walk, commitAll, newRepo };
