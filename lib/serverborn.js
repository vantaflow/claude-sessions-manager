'use strict';
// Session née sur le Kalyxo hébergé et reprise sur un ordinateur (lib/serverwork.js) : son dossier peut servir à d'autres
// sessions, il est donc seulement lu. Le code part avec le travail non commité, pris par un dépôt temporaire qui lit les objets du
// vrai : ni commit, ni branche, ni index touchés là-bas.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { git } = require('./git');
const F = require('./serverfiles');

const REF = 'refs/heads/kalyxo-retour', NAME = 'session';
const inside = (dir, parent) => dir === parent || dir.startsWith(parent + path.sep);

// dossier à rendre : { dir, git } ; null : trop général (dossier personnel, tous les projets) ou technique
async function folderOf(cwd, data) {
  let dir; try { dir = fs.realpathSync(cwd); } catch { return null; }
  const home = fs.realpathSync(os.homedir()), top = await git(dir, ['rev-parse', '--show-toplevel'], { allowFail: true });
  const root = top.code ? dir : fs.realpathSync(top.out.trim()), rel = path.relative(home, root).split(path.sep);
  if (root === home || !inside(root, home) || rel.some(p => p.startsWith('.')) || root === path.join(home, 'projets') || inside(fs.realpathSync(data), root)) return null;
  const head = await git(root, ['rev-parse', '-q', '--verify', 'HEAD'], { allowFail: true });
  return { dir: root, git: !top.code && !head.code };
}

async function packRepo(dir, tmp) {
  const bare = path.join(tmp, 'copie.git'), file = path.join(tmp, 'session.bundle');
  await git(tmp, ['init', '-q', '--bare', '--template=', bare]);
  const common = path.resolve(dir, (await git(dir, ['rev-parse', '--git-common-dir'])).out.trim());
  fs.mkdirSync(path.join(bare, 'objects', 'info'), { recursive: true }); fs.mkdirSync(path.join(bare, 'info'), { recursive: true });
  fs.writeFileSync(path.join(bare, 'objects', 'info', 'alternates'), path.join(common, 'objects').replaceAll('\\', '/') + '\n');
  for (const f of ['exclude', 'attributes']) { const from = path.join(common, 'info', f); if (fs.existsSync(from)) fs.copyFileSync(from, path.join(bare, 'info', f)); }
  const g = (args, o) => git(dir, ['-c', 'user.name=Kalyxo', '-c', 'user.email=kalyxo@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', `--git-dir=${bare}`, `--work-tree=${dir}`, ...args], o);
  const head = (await git(dir, ['rev-parse', 'HEAD'])).out.trim();
  await g(['read-tree', head]); await g(['add', '-A']);
  const tree = (await g(['write-tree'])).out.trim(), was = (await g(['rev-parse', `${head}^{tree}`])).out.trim();
  const tip = tree === was ? head : (await g(['commit-tree', tree, '-p', head, '-m', 'Travail non commité sur le serveur'])).out.trim();
  const nested = (await g(['ls-files', '-s'])).out.split('\n').filter(l => l.startsWith('160000')).map(l => `${l.split('\t')[1]} sous-projet git`);
  // autres branches faites là-bas : seulement ce qui n'est ni dans celle-ci, ni déjà en ligne
  const others = [], rest = nested.slice(0, 10);
  for (const b of (await git(dir, ['for-each-ref', '--format=%(objectname)', '--no-merged', 'HEAD', 'refs/heads'])).out.split('\n').filter(Boolean)) {
    if (!others.includes(b) && (await git(dir, ['rev-list', '-1', b, '--not', '--remotes'])).out.trim()) others.push(b);
  }
  if (others.splice(20).length) rest.push('autres branches du projet');
  const refs = [tip, ...others].map((sha, i) => [REF + (i ? '-' + i : ''), sha]);
  for (const [ref, sha] of refs) await g(['update-ref', ref, sha]);
  await g(['bundle', 'create', '-q', file, ...refs.map(r => r[0])]);
  return { file, rest };
}
async function packPlain(dir, tmp) {
  const to = path.join(tmp, 'copie'), file = path.join(tmp, 'session.bundle');
  await F.packFolder(dir, to);
  await git(to, ['update-ref', REF, 'HEAD']); await git(to, ['bundle', 'create', '-q', file, REF]);
  return { file, rest: [] };
}
// max : taille acceptée par l'ordinateur
async function pack(folder, tmp, max) {
  const r = await (folder.git ? packRepo : packPlain)(folder.dir, tmp);
  if (fs.statSync(r.file).size > max) throw new Error('dossier trop gros');
  return r;
}
module.exports = { folderOf, pack, NAME };
