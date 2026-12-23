'use strict';
// Suppression sûre : la seule fonction qui efface des dossiers pendant l'effacement d'une machine (lib/erase.js) et la
// désinstallation (lib/uninstall.js, qui l'emporte avec elle : ce fichier ne dépend que de Node).
// Une cible est refusée, sans rien toucher, si elle est :
// - vide, relative, non normalisée (« .. »), un chemin réseau ou de périphérique, une racine ou un point de montage ;
// - le dossier personnel, l'un de ses parents, ou un dossier personnel usuel (Documents, Bureau, Library, AppData…) ;
// - absente de la liste attendue, donnée d'avance (`expected`) ;
// - un dépôt git, ou à l'intérieur d'un dépôt git (sauf entrée marquée `repo`) ; avec `noGit`, un dossier qui en contient un ;
// - dans un dossier synchronisé par un autre service (iCloud, Dropbox, OneDrive…), sur un autre disque ou un partage réseau : la
//   suppression partirait vers les autres machines (sauf entrée `local` ; `anyVolume` : autre disque accepté). Un sous-dossier qui
//   porte la marque d'un tel service est gardé seul, le reste part (`inside` : données de Kalyxo, une marque dedans n'est qu'une copie) ;
// - à un autre compte de l'ordinateur, ou dans un dossier du système ;
// - derrière un lien symbolique ou une jonction. Une cible qui est elle-même un lien : seul le lien est retiré.
// Le parcours ne suit jamais un lien et ne passe jamais sur un autre disque ; chaque dossier est comparé à celui contrôlé avant
// d'en effacer le contenu (échange par un autre programme).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PERSONAL = ['Applications', 'Desktop', 'Documents', 'Downloads', 'Library', 'Movies', 'Music', 'Pictures', 'Public', 'Videos', 'Contacts', 'Favorites', 'Links',
  'Saved Games', 'Searches', '3D Objects', 'AppData', 'AppData/Local', 'AppData/LocalLow', 'AppData/Roaming', 'AppData/Local/Programs', 'AppData/Local/Temp', 'Projects', 'Dropbox', 'Google Drive', 'iCloudDrive',
  'Library/Application Support', 'Library/Caches', 'Library/Logs', 'Library/Preferences', 'Library/LaunchAgents', 'Library/Saved Application State', 'Library/HTTPStorages', 'Library/WebKit',
  'Library/Keychains', 'Library/Mobile Documents', 'Library/CloudStorage', '.config', '.local', '.local/share', '.local/bin', '.ssh', '.gnupg'];
const fold = p => p.toLowerCase().normalize('NFC'); // disques sans différence de casse (macOS, Windows) : comparaison prudente partout
const same = (a, b) => fold(a) === fold(b);
const inside = (p, dir) => fold(p).startsWith(fold(dir.endsWith(path.sep) ? dir : dir + path.sep));
const real = p => { try { return fs.realpathSync.native(p); } catch { return p; } };
const lstat = p => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const accountHome = () => { try { return os.userInfo().homedir; } catch { return ''; } }; // celui du compte, même si HOME a été changé

// Dossier qui n'est jamais une cible, ni la base d'un nettoyage : raison, ou '' (chemin acceptable)
function protectedDir(p, home) {
  if (typeof p !== 'string' || !p || p.includes('\0')) return 'vide';
  if (!path.isAbsolute(p) || path.normalize(p) !== p) return 'relatif';
  if (/^[\\/]{2}/.test(p)) return 'reseau';
  const root = path.parse(p).root;
  if (p === root || p.endsWith(path.sep)) return 'racine';
  const homes = [...new Set([home, os.homedir(), accountHome()].filter(Boolean).flatMap(h => [path.resolve(h), real(h)]))];
  for (const h of homes) for (const q of [p, real(p)]) {
    if (same(q, h) || inside(h, q)) return 'personnel';
    if (PERSONAL.some(n => same(q, path.join(h, ...n.split('/'))))) return 'personnel';
    // OneDrive, OneDrive - Société, et ses dossiers redirigés
    const rel = inside(q, h) ? path.relative(h, q).split(path.sep) : [];
    if (/^onedrive/i.test(rel[0] || '') && (rel.length === 1 || (rel.length === 2 && PERSONAL.some(n => same(n, rel[1]))))) return 'personnel';
  }
  if (path.relative(root, p).split(path.sep).length < 2) return 'racine'; // /Applications, /Users, C:\Windows…
  return '';
}

// Dossiers des services de fichiers : premier dossier sous le dossier personnel, ou marque laissée par le service
const CLOUD = /^(dropbox|onedrive|google ?drive|(?:my|mon) drive|drives? partagés?|shared drives?|icloud(?: ?drive)?|box(?: sync)?|nextcloud|owncloud|pcloud(?: ?drive)?|mega(?:sync)?|synology ?drive|kdrive|sync(?:\.com)?|syncthing|resilio sync|creative cloud files|proton ?drive|tresor(?:it|s)|hubic|drive|seafile|yandex\.disk|jottacloud|koofr|filen|internxt|hidrive|magentacloud|amazon drive|egnyte|spideroak|cozy ?drive|baidu ?netdisk)(?:$|[ \-(_\d])/i;
const CLOUD_MARK = /^(\.dropbox(\.cache)?|\.stfolder|\.stignore|\.tmp\.drive(upload|download)|\.nextcloudsync\.log|\.owncloudsync\.log|\.sync_[0-9a-f]+\.db|\.csync_journal\.db|\.SynologyWorkingDirectory|\.seafile-data|\.pcloud)$/i;
const VOLUMES = /^\/(Volumes|mnt|media|net|run\/media)\//i;
const parentsOf = p => { const out = []; for (let d = p; ; d = path.dirname(d)) { out.push(d); if (path.dirname(d) === d) return out; } };
// emplacements réglés par l'utilisateur : variables de OneDrive, fichier de Dropbox
function cloudRoots(home, env) {
  const out = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean);
  for (const f of [path.join(home, '.dropbox', 'info.json'), ...[env.APPDATA, env.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, 'Dropbox', 'info.json'))]) {
    try { for (const v of Object.values(JSON.parse(fs.readFileSync(f, 'utf8')))) if (typeof v?.path === 'string') out.push(v.path); } catch { /* pas de Dropbox */ }
  }
  // iCloud « Bureau et Documents » : ces dossiers restent à leur place, iCloud en garde un lien
  for (const n of ['Desktop', 'Documents']) { try { fs.lstatSync(path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs', n)); out.push(path.join(home, n)); } catch { /* option coupée */ } }
  return out;
}
// p est-il dans un dossier que ses suppressions feraient voyager ? '' ou 'nuage'
function shared(p, home, { env = process.env, anyVolume = false, from = '' } = {}) {
  const h = [...new Set([path.resolve(home), real(home)])], roots = cloudRoots(home, env);
  // un lien se juge à l'endroit où il est, pas à ce qu'il désigne : seul le lien sera retiré
  let itself = false; try { itself = fs.lstatSync(p).isSymbolicLink(); } catch { /* absent */ }
  for (const q of new Set([p, ...(itself ? [] : [real(p)]), path.join(real(path.dirname(p)), path.basename(p))])) {
    if (/^[\\/]{2}/.test(q)) return 'nuage';
    if (roots.some(r => same(q, path.resolve(r)) || inside(q, path.resolve(r)))) return 'nuage';
    for (const b of h) {
      if (!inside(q, b)) continue;
      const rel = path.relative(b, q).normalize('NFC').split(path.sep); // accents : une seule forme
      if (CLOUD.test(rel[0]) || (fold(rel[0]) === 'library' && /^(mobile documents|cloudstorage)$/i.test(rel[1] || ''))) return 'nuage';
    }
    for (const d of parentsOf(from || q)) {
      if (h.some(b => same(d, b) || inside(b, d))) break; // dossier personnel et au-dessus : trop large pour une marque
      try { if (fs.readdirSync(d).some(n => CLOUD_MARK.test(n))) return 'nuage'; } catch { /* absent, ou un fichier */ }
    }
    if (!anyVolume) {
      if (VOLUMES.test(q)) return 'nuage';
      const at = parentsOf(q).find(d => { try { fs.statSync(d); return !(itself && d === p); } catch { return false; } });
      try { if (fs.statSync(at).dev !== fs.statSync(home).dev) return 'nuage'; } catch { return 'nuage'; }
    }
  }
  return '';
}
const SYSTEM = /^(\/(usr|opt|etc|bin|sbin|System|Library|private|var|dev|proc|sys|boot|lib|root|Users\/Shared)(\/|$)|[a-z]:\\(Windows|Program Files( \(x86\))?|ProgramData|Users\\Public)(\\|$))/i;
const uid = process.getuid?.() ?? -1;

// expected : [{ path, match, repo, noGit, local, anyVolume, inside }]. match (expression régulière) : enfants directs de `path` dont le nom
// correspond, jamais `path` lui-même. repo : attendu même s'il est un dépôt git ou dans un dépôt (~/.claude suivi par git)
function createRemover({ home = os.homedir(), expected = [], tmp = os.tmpdir(), env = process.env, budgetMs = 15000 } = {}) {
  const list = expected.filter(e => typeof e?.path === 'string' && e.path);
  const entryOf = p => list.find(e => (e.match ? path.dirname(p) === e.path && e.match.test(path.basename(p)) : p === e.path));
  // dossier personnel et dossier temporaire sous leurs deux formes : celle donnée, et la réelle (macOS : /var est un lien vers
  // /private/var ; dossier personnel derrière un lien)
  const both = d => (d ? [...new Set([path.resolve(d), real(path.resolve(d))])] : []), homes = both(home), account = accountHome(),
    bases = [...homes, ...both(tmp).filter(t => !(account && (same(account, t) || inside(account, t))))]; // TMPDIR mal réglé : ignoré
  let waited = 0, links = 0, clouds = 0, repos = 0, top = '', rule = null;

  // raison du refus, ou '' ; ne touche à rien
  function check(p) {
    const bad = protectedDir(p, home); if (bad) return bad;
    const entry = entryOf(p); if (!entry) return 'inattendu';
    const base = bases.find(a => inside(p, a));
    if (!base && !entry.local && (SYSTEM.test(p) || [...homes, accountHome()].some(h => h && same(path.dirname(p), path.dirname(h))))) return 'systeme';
    if (!entry.local) { const c = shared(p, home, { env, anyVolume: entry.anyVolume, from: entry.inside ? entry.path : '' }); if (c) return c; }
    // chaque dossier entre le point d'ancrage (dossier personnel, dossier temporaire, racine) et la cible est un vrai dossier
    const anchor = base || path.parse(p).root;
    const inRepo = dir => !entry.repo && !homes.includes(dir) && !!lstat(path.join(dir, '.git'));
    let cur = anchor;
    for (const name of path.relative(anchor, p).split(path.sep).slice(0, -1)) {
      if (inRepo(cur)) return 'depot';
      cur = path.join(cur, name);
      const st = lstat(cur); if (!st) return ''; // dossier absent : rien à effacer
      if (!st.isDirectory()) return 'lien'; // lien symbolique, jonction, fichier
    }
    if (inRepo(cur)) return 'depot';
    const st = lstat(p); if (!st) return '';
    if (uid >= 0 && st.uid !== uid) return 'proprietaire';
    if (!st.isDirectory()) return ''; // fichier, ou lien (retiré seul)
    if (st.dev !== fs.statSync(path.dirname(p)).dev) return 'montage';
    if (inRepo(p)) return 'depot';
    return entry.noGit && holdsRepo(p, st.dev) ? 'depot-dedans' : '';
  }
  // un dépôt git est-il visible dans la cible ? Un dossier illisible ne tranche pas : drop() en rend les droits et regarde à son tour
  function holdsRepo(dir, dev) {
    let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    return l.some(e => {
      if (e.name === '.git') return true;
      const st = e.isDirectory() ? lstat(path.join(dir, e.name)) : null;
      return !!st && st.isDirectory() && st.dev === dev && holdsRepo(path.join(dir, e.name), dev);
    });
  }

  // efface un fichier, un lien (jamais ce qu'il désigne) ou un dossier ; nombre d'éléments restés. still : le dossier parent est
  // toujours celui qui a été contrôlé
  async function drop(p, dev, still) {
    for (let i = 0; ; i++) {
      try {
        const st = lstat(p); if (!st) return 0;
        if (!still()) return 1;
        if (!st.isDirectory()) {
          if (st.isSymbolicLink() && leads(p)) links++;
          fs.unlinkSync(p); return 0;
        }
        if (st.dev !== dev) return 1; // autre disque monté ici : jamais parcouru
        const me = () => { const s = lstat(p); return !!s && s.isDirectory() && s.ino === st.ino && s.dev === st.dev; };
        const names = fs.readdirSync(p); if (!me()) return 1;
        // dossier d'un service de fichiers, ou dépôt : gardé en entier, compté
        if (!rule.local && !rule.inside && names.some(n => CLOUD_MARK.test(n))) { clouds++; return 1; }
        if (rule.noGit && names.includes('.git')) { repos++; return 1; }
        let left = 0, n = 0;
        for (const name of names) { left += await drop(path.join(p, name), dev, me); if (++n % 200 === 0) await sleep(0); }
        if (left) return left;
        if (!me()) return 1;
        fs.rmdirSync(p); return 0;
      } catch (e) {
        if (e.code === 'ENOENT') return 0;
        if (i >= 4 || waited >= budgetMs) return 1; // temps borné pour toute la suppression, pas par fichier
        if ((e.code === 'EPERM' || e.code === 'EACCES') && unlock(p, dev) && !i) continue; // lecture seule : droits rendus, sans attendre
        const ms = 100 * (i + 1); waited += ms;
        await sleep(ms); // encore ouvert (Windows), ou réapparu entre-temps
      }
    }
  }
  // ce lien mène-t-il hors de la cible ? Cible introuvable (disque débranché) : oui, elle n'a pas été effacée
  function leads(p) {
    const out = q => !same(q, top) && !inside(q, top), to = path.resolve(real(path.dirname(p)), fs.readlinkSync(p)), r = real(p);
    return out(to) || (r !== p && out(r));
  }
  // droits rendus à la cible et à son dossier, seulement sous une cible attendue : jamais sur le dossier qui la contient
  function unlock(p, dev) {
    const ours = q => list.some(e => inside(q, e.path) || (!e.match && q === e.path));
    let given = false;
    for (const q of [path.dirname(p), p]) {
      if (!ours(q)) continue;
      try { const st = fs.lstatSync(q); if (!st.isSymbolicLink() && st.dev === dev) { fs.chmodSync(q, st.isDirectory() ? 0o700 : 0o600); given = true; } } catch { /* droits inchangés */ }
    }
    return given;
  }

  // { ok, refused, left, links, clouds, repos } ; links : liens retirés dont le contenu, ailleurs, reste ; clouds, repos : dossiers
  // gardés, compris dans left. Une cible absente est un succès ; une
  // cible illisible, jamais
  async function remove(p) {
    try {
      const why = check(p); if (why) return { ok: false, refused: why };
      const st = lstat(p); if (!st) return { ok: true };
      links = clouds = repos = 0; top = real(p); rule = entryOf(p);
      const left = await drop(p, st.dev, () => true);
      return { ok: !left, ...(left ? { left } : {}), ...(links ? { links } : {}), ...(clouds ? { clouds } : {}), ...(repos ? { repos } : {}) };
    } catch { return { ok: false, refused: 'illisible' }; }
  }
  return { remove, check };
}

module.exports = { createRemover, protectedDir, shared, inside, PERSONAL };
