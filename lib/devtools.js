'use strict';
// Outils de développement fournis avec CSM (réglage « devTools », actif par défaut) : actionlint, shellcheck, oxlint,
// hyperfine, delta, just et typos. Un seul programme chacun, rien ne tourne en fond.
//
// - Téléchargés depuis les versions publiées de leur dépôt GitHub (programme officiel pour ce système), empreinte
//   SHA-256 vérifiée contre celle que GitHub calcule pour le fichier publié (champ digest) : sans empreinte, rien
//   n'est installé. Rangés dans <données CSM>/tools ; vérifiés au lancement puis chaque jour (version plus récente :
//   remplacée).
// - Dossier ajouté au PATH de chaque session (server.js spawnSession, et script CLAUDE_ENV_FILE pour l'outil Bash) ;
//   chaque session sait qu'ils existent et qu'elle peut s'en servir (lib/csmcontext.js).
// - Déjà installé sur la machine (Homebrew, winget…) : rien n'est téléchargé pour cet outil.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const IS_WIN = process.platform === 'win32';
const API = () => process.env.CSM_DEVTOOLS_API || 'https://api.github.com';
// noms des systèmes dans les fichiers publiés ; Windows ARM : x64 en émulation
const PLAT = {
  'darwin-arm64': { rust: 'aarch64-apple-darwin', go: 'darwin_arm64', sc: 'darwin.aarch64' },
  'darwin-x64': { rust: 'x86_64-apple-darwin', go: 'darwin_amd64', sc: 'darwin.x86_64' },
  'win32-x64': { rust: 'x86_64-pc-windows-msvc', go: 'windows_amd64', sc: 'win' },
  'win32-arm64': { rust: 'x86_64-pc-windows-msvc', go: 'windows_amd64', sc: 'win' },
  'linux-x64': { rust: 'x86_64-unknown-linux-musl', go: 'linux_amd64', sc: 'linux.x86_64' },
  'linux-arm64': { rust: 'aarch64-unknown-linux-musl', go: 'linux_arm64', sc: 'linux.aarch64' },
}[`${process.platform}-${process.arch}`];
const esc = s => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const ARC = String.raw`\.(tar\.gz|zip)$`;
// what : à quoi il sert (dit aux sessions)
const TOOLS = [
  { name: 'actionlint', repo: 'rhysd/actionlint', asset: p => new RegExp(String.raw`^actionlint_[\d.]+_${esc(p.go)}` + ARC), what: 'vérifie les workflows GitHub Actions' },
  { name: 'shellcheck', repo: 'koalaman/shellcheck', asset: p => (p.sc === 'win' ? /^shellcheck-v[\d.]+\.zip$/ : new RegExp(String.raw`^shellcheck-v[\d.]+\.${esc(p.sc)}\.tar\.gz$`)), what: 'vérifie les scripts shell' },
  { name: 'oxlint', repo: 'oxc-project/oxc', tag: /^oxlint_v/, asset: p => new RegExp(`^oxlint-${esc(p.rust)}` + ARC), file: /^oxlint(-[\w-]+)?(\.exe)?$/, what: 'lint JavaScript/TypeScript très rapide' },
  { name: 'hyperfine', repo: 'sharkdp/hyperfine', asset: p => new RegExp(String.raw`^hyperfine-v[\d.]+-${esc(p.rust)}` + ARC), what: 'mesure des temps d’exécution' },
  { name: 'delta', repo: 'dandavison/delta', asset: p => new RegExp(String.raw`^delta-[\d.]+-${esc(p.rust)}` + ARC), what: 'diffs git lisibles (git diff | delta)' },
  { name: 'just', repo: 'casey/just', asset: p => new RegExp(String.raw`^just-[\d.]+-${esc(p.rust)}` + ARC), what: 'lanceur des tâches d’un justfile' },
  { name: 'typos', repo: 'crate-ci/typos', asset: p => new RegExp(String.raw`^typos-v[\d.]+-${esc(p.rust)}` + ARC), what: 'fautes de frappe (anglais ; avec un _typos.toml pour un dépôt en français)' },
];
const exeName = n => (IS_WIN ? n + '.exe' : n);

const run = (file, args) => new Promise(res => execFile(file, args, { timeout: 60e3, windowsHide: true, encoding: 'utf8' },
  (err, out, errOut) => res({ ok: !err, out: (String(out || '') + String(errOut || '')).trim() })));
async function get(url, as) {
  const r = await fetch(url, { headers: { 'User-Agent': 'claude-sessions-manager', Accept: as === 'json' ? 'application/vnd.github+json' : '*/*' }, signal: AbortSignal.timeout(180e3) });
  if (!r.ok) throw new Error(`${path.basename(new URL(url).pathname)} : HTTP ${r.status}`);
  return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
}
function findFile(dir, test) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && test(e.name)) return p;
    if (e.isDirectory()) { const f = findFile(p, test); if (f) return f; }
  }
  return null;
}
// déjà installé sur la machine, hors de CSM (PATH du serveur)
function onSystem(name, ownDir) {
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    if (!d || path.resolve(d) === path.resolve(ownDir)) continue;
    try { if (fs.statSync(path.join(d, exeName(name))).isFile()) return path.join(d, exeName(name)); } catch { }
  }
  return '';
}

module.exports = function (ctx) {
  const DIR = path.join(ctx.DATA, 'tools'), STATE = path.join(DIR, 'versions.json');
  const on = () => ctx.getSettings?.().devTools !== false;
  let versions = {}; try { versions = JSON.parse(fs.readFileSync(STATE, 'utf8')) || {}; } catch { }
  const status = { busy: false, at: 0, errors: {} };

  // pour spawnSession (server.js) : dossier ajouté au PATH ; pour csmcontext : outils disponibles (ici ou sur la machine)
  ctx.devToolsDir = () => (on() && fs.existsSync(DIR) ? DIR : null);
  ctx.devToolsList = () => (on() ? TOOLS.filter(t => fs.existsSync(path.join(DIR, exeName(t.name))) || onSystem(t.name, DIR)).map(t => ({ name: t.name, what: t.what })) : []);

  async function latest(t) {
    if (!t.tag) return get(`${API()}/repos/${t.repo}/releases/latest`, 'json');
    const list = await get(`${API()}/repos/${t.repo}/releases?per_page=30`, 'json');
    return (Array.isArray(list) ? list : []).find(r => t.tag.test(r.tag_name || '') && !r.draft && !r.prerelease);
  }
  async function installOne(t) {
    const own = path.join(DIR, exeName(t.name));
    if (!fs.existsSync(own) && onSystem(t.name, DIR)) return; // déjà sur la machine
    const rel = await latest(t);
    if (!rel) throw new Error('aucune version publiée');
    const tag = String(rel.tag_name || '');
    if (fs.existsSync(own) && versions[t.name] === tag) return;
    const re = t.asset(PLAT);
    const asset = (rel.assets || []).find(a => re.test(a.name));
    if (!asset) throw new Error(`pas de programme pour ce système dans ${tag}`);
    const want = /^sha256:([0-9a-f]{64})$/i.exec(String(asset.digest || ''))?.[1]?.toLowerCase();
    if (!want) throw new Error(`empreinte de ${asset.name} absente : rien n'est installé`);
    const buf = await get(asset.browser_download_url);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== want) throw new Error(`empreinte de ${asset.name} invalide : rien n'est installé`);
    const tmp = path.join(ctx.DATA, `tools.tmp-${t.name}`);
    fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    try {
      const arc = path.join(tmp, asset.name);
      fs.writeFileSync(arc, buf);
      // tar de Windows 10+ (System32, lit aussi les .zip), jamais celui de Git Bash (prend « C:\… » pour un hôte)
      const tar = IS_WIN ? path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32', 'tar.exe') : '/usr/bin/tar';
      const x = await run(tar, ['-xf', arc, '-C', tmp]);
      if (!x.ok) throw new Error(`extraction : ${x.out.slice(-200)}`);
      fs.rmSync(arc, { force: true });
      const exe = findFile(tmp, n => (t.file ? t.file.test(n) : n === exeName(t.name)) && (!IS_WIN || n.endsWith('.exe')));
      if (!exe) throw new Error(`${exeName(t.name)} absent de l'archive`);
      if (!IS_WIN) fs.chmodSync(exe, 0o700); // réservé à l'utilisateur, comme RTK
      if (!(await run(exe, ['--version'])).ok) throw new Error('le programme téléchargé ne démarre pas');
      fs.mkdirSync(DIR, { recursive: true });
      // Windows : un programme en cours d'utilisation se renomme mais ne s'écrase pas
      if (fs.existsSync(own)) { const old = own + '.old'; try { fs.rmSync(old, { force: true }); } catch { } try { fs.renameSync(own, old); } catch { } }
      fs.renameSync(exe, own);
      versions[t.name] = tag;
      fs.writeFileSync(STATE, JSON.stringify(versions, null, 1));
      console.log(`[outils] ${t.name} ${tag}`);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  async function install() {
    // tests : aucun téléchargement (CSM_NO_RTK coupe aussi ceux de RTK)
    if (status.busy || !on() || !PLAT || process.env.CSM_NO_DEVTOOLS || process.env.CSM_NO_RTK) return status;
    status.busy = true;
    try {
      for (const t of TOOLS) {
        try { await installOne(t); delete status.errors[t.name]; } catch (e) { status.errors[t.name] = e.message; console.error(`[outils] ${t.name} :`, e.message); }
      }
    } finally { status.busy = false; status.at = Date.now(); }
    return status;
  }
  setTimeout(() => install().catch(() => { }), Number(process.env.CSM_DEVTOOLS_DELAY) || 30e3).unref?.();
  setInterval(() => install().catch(() => { }), 24 * 3600e3).unref?.();

  const view = () => ({ on: on(), dir: DIR, tools: TOOLS.map(t => ({ name: t.name, what: t.what, version: versions[t.name] || '', here: fs.existsSync(path.join(DIR, exeName(t.name))), system: onSystem(t.name, DIR), error: status.errors[t.name] || '' })), busy: status.busy, at: status.at });
  ctx.route('GET', /^\/api\/devtools$/, async ({ res }) => ctx.json(res, 200, view()));
  ctx.route('POST', /^\/api\/devtools$/, async ({ res }) => { await install(); ctx.json(res, 200, view()); });
};
module.exports.TOOLS = TOOLS;
module.exports.PLAT = PLAT;
