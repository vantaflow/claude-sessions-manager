'use strict';
// Hub de savoir : fichiers d'un dossier choisi par l'utilisateur, et découpage en passages. Texte seulement. Jamais lus :
// liens et jonctions, dossiers et fichiers cachés, dépendances et compilation, fichiers qui portent un secret d'après leur
// nom, binaires, fichiers trop gros, fichiers ignorés par git. Les secrets reconnus dans un texte sont masqués.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { gitFiles } = require('../party/guard');
const { projectRoot } = require('../projectcard');
const { maskAll, htmlText } = require('./mask');
const { officeText, KINDS } = require('./office');
const { pdfText } = require('./pdf');

const isDoc = ext => ext === 'pdf' || KINDS.has(ext); // document mis en page : 15 Mo au plus, titres dans son texte

const EXTS = new Set(['md', 'markdown', 'mdx', 'txt', 'rst', 'adoc', 'org', 'csv', 'tsv', 'html', 'htm', 'xml', 'json', 'yml', 'yaml', 'toml', 'ini', 'sql', 'ps1', 'sh', 'bat', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'py', 'cs', 'java', 'kt', 'go', 'rs', 'rb', 'php', 'swift', 'dart', 'c', 'h', 'cpp', 'hpp', 'css', 'scss', 'vue', 'svelte', 'razor', 'cshtml', 'tex', 'srt', 'vtt']);
const SKIP_DIRS = new Set(['node_modules', 'bower_components', 'vendor', 'venv', '__pycache__', 'target', 'build', 'dist', 'bin', 'obj', 'pods', 'coverage', 'out', 'packages']);
const SECRET_DIRS = [/secret|credential|password|passwd|passphrase/i, /(?:^|[-_. ])(?:mdp|pwd)(?:[-_. ]|$)/i, /mots?[-_ ]?de[-_ ]?passe/i];
const SECRETS = [...SECRET_DIRS, /^id_(?:rsa|dsa|ecdsa|ed25519)/i, /(?:^|[-_. ])(?:tokens?|jetons?)(?:[-_. ]|$)/i, /api[-_ ]?keys?|private[-_ ]?key/i, /\.(?:pem|key|p12|pfx|keystore|jks|kdbx|ppk)$/i];
const secretDir = name => SECRET_DIRS.some(re => re.test(name));
const NOISE = /(?:\.min\.(?:js|css)|\.map|(?:package-lock|npm-shrinkwrap)\.json|\.lock)$/i;
const MAX_FILE = 512 * 1024, MAX_OFFICE = 15 * 1024 * 1024, MAX_FILES = 5000, MAX_WALK = 100e3, PASSAGE = 1500, MAX_PER_FILE = 400;
const lstat = p => fs.promises.lstat(p).catch(() => null);
const rest = () => new Promise(r => { setImmediate(r); });

const extOf = name => path.extname(name).slice(1).toLowerCase();
// pourquoi ce fichier n'est pas lu (« » : il l'est)
function refusal(name, size) {
  if (SECRETS.some(re => re.test(name))) return 'secret';
  const ext = extOf(name), office = isDoc(ext);
  if (NOISE.test(name) || name.startsWith('~$') || !(office || EXTS.has(ext))) return 'type'; // « ~$ » : fichier de travail d'Office
  const max = office ? MAX_OFFICE : MAX_FILE;
  return size > max ? 'big' : '';
}

// une entrée d'un dossier → { dir } à parcourir, { file } à lire, { no: raison } ou rien (cachée, ignorée par git…)
async function look(root, rel, name, known) {
  if (name.startsWith('.')) return {};
  const st = await lstat(path.join(root, rel)); // jonctions Windows : isSymbolicLink() vrai aussi
  if (!st) return {};
  if (st.isSymbolicLink()) return { no: 'link' };
  if (st.isDirectory()) {
    if (secretDir(name)) return { no: 'secret' };
    return SKIP_DIRS.has(name.toLowerCase()) ? {} : { dir: rel };
  }
  if (!st.isFile() || (known && !known.has(rel))) return {};
  const no = refusal(name, st.size);
  if (no) return { no };
  // resté dans iCloud : le lire le téléchargerait (aucun bloc sur le disque)
  if (process.platform === 'darwin' && st.size && !st.blocks) return { no: 'cloud' };
  return { file: { rel, size: st.size, mtime: st.mtimeMs } };
}
// fichiers que git suit ou n'ignore pas, sous « dir » → { has(rel) }, ou null si git n'a pas répondu
const nfc = s => s.normalize('NFC'); // macOS : é composé ou décomposé selon l'outil
async function gitKnown(root, dir) {
  const list = await gitFiles(path.join(root, dir));
  if (!list) return null;
  const set = new Set(list.map(f => nfc((dir ? dir + '/' : '') + f.replaceAll('\\', '/'))));
  return { has: rel => set.has(nfc(rel)) };
}
// entrées d'un dossier, par paquets : ni des milliers d'accès d'un coup, ni un par un
async function lookAll(root, dir, names, known) {
  const out = [];
  for (let i = 0; i < names.length; i += 64) out.push(...await Promise.all(names.slice(i, i + 64).map(n => look(root, dir ? `${dir}/${n}` : n, n, known))));
  return out;
}
// → { files: [{ rel, size, mtime }], skipped: { secret, type, big, link, cloud, git, over } } ; root : chemin réel
async function scan(root, { maxFiles = MAX_FILES, maxWalk = MAX_WALK } = {}) {
  const files = [], skipped = { secret: 0, type: 0, big: 0, link: 0, cloud: 0, git: 0, over: 0 };
  const inRepo = !!await lstat(path.join(projectRoot(root), '.git')); // la racine peut être un sous-dossier d'un dépôt
  if (!await fs.promises.readdir(root).catch(() => null)) return { files, skipped, unread: true };
  const todo = [{ dir: '', known: null, repo: inRepo }]; let left = maxWalk;
  while (todo.length && left > 0) {
    const { dir, known: above, repo } = todo.pop();
    const names = (await fs.promises.readdir(path.join(root, dir)).catch(() => [])).slice(0, left);
    left -= names.length;
    // chaque dépôt rencontré suit ses propres règles ; git sans réponse : rien de ce dépôt n'est lu, et c'est dit
    const own = repo || names.includes('.git'), known = own ? await gitKnown(root, dir) : above;
    const found = own && !known ? [{ no: 'git' }] : await lookAll(root, dir, names, known);
    for (const x of found) if (x.no) skipped[x.no]++;
    files.push(...found.flatMap(x => x.file || []));
    todo.push(...found.filter(x => x.dir).map(x => ({ dir: x.dir, known })));
    await rest();
  }
  files.sort((a, b) => b.mtime - a.mtime); // au-delà du plafond : les plus anciens laissés de côté
  skipped.over = Math.max(0, files.length - maxFiles) + todo.length;
  return { files: files.slice(0, maxFiles), skipped };
}

// texte d'un fichier trouvé par scan ; null : remplacé par un lien entre-temps, binaire, protégé par un mot de passe ou illisible
async function readText(root, rel) {
  const file = path.join(root, rel);
  let fh;
  try {
    const before = await fs.promises.lstat(file);
    if (!before.isFile()) return null;
    // même forme des deux côtés (Windows : nom court PRENOM~1 ou nom long selon l'origine du chemin)
    const [real, base] = await Promise.all([fs.promises.realpath(file), fs.promises.realpath(root)]);
    if (!real.startsWith(base + path.sep)) return null; // un dossier du chemin est devenu un lien
    fh = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const st = await fh.stat();
    const ext = extOf(rel), office = isDoc(ext);
    if (st.ino !== before.ino || st.size > (office ? MAX_OFFICE : MAX_FILE)) return null;
    if (ext === 'pdf') return await pdfText(await fh.readFile());
    if (office) return await officeText(await fh.readFile(), ext);
    const text = await fh.readFile('utf8');
    return text.includes('\0') ? null : text.replace(/^\uFEFF/, '');
  } catch { return null; } finally { await fh?.close().catch(() => { }); }
}

// morceaux de PASSAGE caractères au plus, coupés aux fins de ligne
function pieces(text) {
  const out = []; let cur = '';
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length + 1 > PASSAGE) { out.push(cur); cur = ''; }
    if (line.length <= PASSAGE) { cur += (cur ? '\n' : '') + line; continue; }
    for (let i = 0; i < line.length; i += PASSAGE) out.push(line.slice(i, i + PASSAGE)); // ligne très longue
  }
  if (cur) out.push(cur);
  return out;
}
// parties d'un document : titres Markdown (hors blocs de code), sinon tout le texte
function sections(text, markdown) {
  if (!markdown) return [{ title: '', text }];
  const out = [{ title: '', text: '' }]; let code = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) code = !code;
    if (!code && /^#{1,4} /.test(line)) out.push({ title: line.replace(/^#+ /, '').trim().slice(0, 200), text: '' });
    else out.at(-1).text += line + '\n';
  }
  return out;
}
function passages(text, rel, values) {
  const clean = maskAll((/\.html?$/i.test(rel) ? htmlText(text) : text).replaceAll('\r', ''), values), out = [];
  for (const s of sections(clean, /\.(?:md|markdown|mdx)$/i.test(rel) || isDoc(extOf(rel)))) {
    const list = pieces(s.text.trim()).filter(x => x.trim());
    for (const x of list.length || !s.title ? list : ['']) if (out.length < MAX_PER_FILE) out.push({ title: s.title, text: x });
  }
  return out;
}

const idOf = (root, rel) => 'f' + crypto.createHash('sha256').update(`${root}\0${rel}`).digest('hex').slice(0, 16);
// fiche au format de la recherche par mots de la mémoire (lib/memai/bm25.js) : un fichier, une observation par passage
function entryOf(root, f, text, values) {
  const id = idOf(root, f.rel);
  return { id, root, rel: f.rel, project: path.basename(root), machine: '', updated: f.mtime, size: f.size, sessionName: '', summary: { title: f.rel, request: '', state: '', next: '' },
    obs: passages(text, f.rel, values).map((p, i) => ({ id: `${id}:${i}`, type: 'passage', title: p.title, body: p.text, keywords: [], files: [] })) };
}

module.exports = { scan, readText, passages, entryOf, idOf, refusal, secretDir, MAX_FILES };
