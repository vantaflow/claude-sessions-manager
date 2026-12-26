'use strict';
// Mise en ligne automatique, en root sur le serveur : quand main avance (proposition approuvée par l'utilisateur) et que les tests
// GitHub de ce commit précis sont verts, installe l'application à côté de l'ancienne, puis la page « Mon compte » de la synchro.
// Attend qu'aucune session ne travaille ; l'ancienne version revient si la nouvelle ne répond pas. Le code vient d'un seul dépôt
// (SOURCE), en avance rapide, et chaque commit doit être de vantaflow. La porte et ces programmes ne sont jamais touchés.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const APP = ['bin', 'lib', 'public', 'scripts', 'plugin', 'server.js', 'hook.js', 'statusline.js', 'package.json', 'package-lock.json', 'session-server'];
const PAGE = 'sync-worker/src/account-page.js', KEEP = 5, LATER = 'plus tard';
const sleep = ms => new Promise(r => { setTimeout(r, ms); });

// lignes « auteur committer » : vantaflow, ou GitHub qui fusionne une proposition approuvée
// une ligne « auteur committer parents » par commit. approver : application GitHub de « À approuver » (Mon compte) ; d'elle, seule la fusion
// d'une proposition est admise (deux parents, faite par GitHub), et ce qu'elle fusionne est contrôlé comme le reste
const strangers = (authors, email, approver) => authors.split('\n').filter(l => {
  const [author, committer, ...parents] = l.trim().split(' ');
  if (!l || (author === email && [email, 'noreply@github.com'].includes(committer))) return false;
  return !(approver && author === approver && committer === 'noreply@github.com' && parents.length === 2);
});
const touches = (files, wanted) => files.some(f => wanted.some(w => f === w || f.startsWith(w + '/')));

async function alive(url, ok) {
  for (let i = 0; i < 20; i++) { // une réponse à la fois, 40 s au plus
    await sleep(2000);
    try { const r = await fetch(url, { signal: AbortSignal.timeout(4000) }); if (r.ok && await ok(r)) return true; } catch { /* démarre encore */ }
  }
  return false;
}

function deployer(o) {
  const sh = (cmd, args, opt = {}) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256e6, timeout: 180e3, ...opt });
  const depot = path.join(o.state, 'depot.git'), git = (...a) => sh('git', ['-C', depot, ...a]).trim(), stateFile = path.join(o.state, 'etat.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
  const save = s => { fs.writeFileSync(stateFile + '.tmp', JSON.stringify(s)); fs.renameSync(stateFile + '.tmp', stateFile); };
  const say = (title, text) => { console.log(title, text); try { sh('/usr/local/sbin/csm-dire', [title, '3', 'rocket', text]); } catch { /* alerte facultative */ } };
  // une seule alerte par commit bloqué
  const blocked = (s, sha, why) => { if (s.bloque !== sha + why) { save({ ...s, bloque: sha + why }); say('Kalyxo : mise en ligne bloquée', why); } };
  const app = p => fetch(o.app + p, { headers: { ...(p.startsWith('/api/') ? { 'x-csm-token': token } : {}) }, signal: AbortSignal.timeout(8000) });
  let token = '';
  async function busy() {
    const html = await (await app('/')).text();
    token = (/name="csm-token" content="([^"]+)"/.exec(html) || /CSM_TOKEN\s*=\s*["']([^"']+)/.exec(html) || [])[1] || '';
    const r = await app('/api/sessions');
    if (!r.ok) throw new Error(`sessions illisibles (${r.status})`);
    return (await r.json()).some(s => ['working', 'starting'].includes(s.status));
  }
  async function green(sha) {
    const r = await fetch(`${o.api}/actions/workflows/brouillon.yml/runs?head_sha=${sha}&branch=main&event=push`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'kalyxo-serveur' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return '';
    const last = (await r.json()).workflow_runs?.[0];
    return last?.status === 'completed' ? last.conclusion : '';
  }
  async function installApp(sha) {
    const link = path.join(o.opt, 'courant'), old = fs.readlinkSync(link), name = `main-${sha.slice(0, 12)}`, dir = path.join(o.opt, 'versions', name);
    const point = to => { fs.rmSync(link + '.new', { force: true }); fs.symlinkSync(to, link + '.new'); fs.renameSync(link + '.new', link); sh('systemctl', ['restart', 'kalyxo']); };
    if (!fs.existsSync(dir)) {
      const tmp = fs.mkdtempSync(path.join(o.opt, 'versions', '.nouveau-'));
      fs.writeFileSync(tmp + '.tar', execFileSync('git', ['-C', depot, 'archive', '--format=tar', sha, ...APP], { maxBuffer: 256e6 }));
      sh('tar', ['-xf', tmp + '.tar', '-C', tmp, '--no-same-owner']); fs.rmSync(tmp + '.tar');
      sh('cp', ['-R', path.join(o.opt, old, 'node_modules'), tmp + '/']);
      sh('chown', ['-R', 'root:root', tmp]); sh('chmod', ['-R', 'go-w,a+rX', tmp]);
      fs.renameSync(tmp, dir);
    }
    if (await busy()) return LATER;
    point(`versions/${name}`);
    if (await alive(o.app + '/', async r => (await r.text()).includes('<html'))) return '';
    point(old);
    return 'la nouvelle version ne répondait pas : l’ancienne est revenue';
  }
  async function installPage(from, sha) {
    const next = git('show', `${sha}:${PAGE}`) + '\n', now = fs.readFileSync(o.page, 'utf8');
    if (now === next) return '';
    if (now !== git('show', `${from}:${PAGE}`) + '\n') return 'la page Mon compte du serveur a été changée à la main : rien n’est remplacé';
    const { uid, gid, mode } = fs.statSync(o.page), put = t => { fs.writeFileSync(o.page + '.new', t, { mode }); fs.chownSync(o.page + '.new', uid, gid); fs.renameSync(o.page + '.new', o.page); sh('systemctl', ['restart', 'csm-sync']); };
    put(next);
    if (await alive(o.sync + '/health', async r => (await r.json()).ok === true) && await alive(o.sync + '/compte', async r => (await r.text()).includes('<html'))) return '';
    put(now);
    return 'la page Mon compte ne répondait plus : l’ancienne est revenue';
  }
  // réseau coupé, GitHub en panne : nouvel essai au passage suivant ; une alerte après une heure d'échecs de suite
  const failed = e => {
    const n = (read().echecs || 0) + 1;
    console.error('mise en ligne', e.message); save({ ...read(), echecs: n });
    if (n === 20) say('Kalyxo : mise en ligne impossible', String(e.message).slice(0, 300));
  };
  // commit de main à installer, ou '' : rien de neuf, ou historique et auteurs refusés
  function candidate(s) {
    const sha = sh('git', ['ls-remote', o.source, 'refs/heads/main']).split('\t')[0];
    if (!/^[0-9a-f]{40}$/.test(sha) || sha === s.sha || s.refuse === sha) return '';
    if (!fs.existsSync(depot)) sh('git', ['init', '-q', '--bare', depot]);
    git('fetch', '-q', '--no-tags', o.source, '+refs/heads/main:refs/heads/main');
    if (git('rev-parse', 'main') !== sha) return '';
    try { git('merge-base', '--is-ancestor', s.sha, sha); } catch { blocked(s, sha, 'l’historique de main a été réécrit'); return ''; }
    if (!strangers(git('log', '--format=%ae %ce %P', `${s.sha}..${sha}`), o.email, o.approver).length) return sha;
    blocked(s, sha, 'un commit ne vient pas de vantaflow');
    return '';
  }
  const packagesChanged = (s, sha) => git('diff', '-U0', s.sha, sha, '--', 'package-lock.json').split('\n').some(l => /^[+-]\s+"(resolved|integrity)"/.test(l));
  // seulement les versions posées ici ; les plus récentes et celle en service restent
  function tidy() {
    const all = path.join(o.opt, 'versions'), used = fs.realpathSync(path.join(o.opt, 'courant'));
    const dirs = fs.readdirSync(all).filter(n => /^main-[0-9a-f]{12}$/.test(n)).map(n => path.join(all, n)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const d of dirs.slice(KEEP)) if (d !== used) fs.rmSync(d, { recursive: true, force: true });
  }
  // rend les parties installées, ou null : à reprendre plus tard, ou refusé (ancienne version revenue)
  async function install(s, sha, files) {
    const done = [], steps = [
      [touches(files, APP.filter(f => f !== 'session-server')), 'application', () => installApp(sha)],
      [files.includes(PAGE), 'page Mon compte', () => installPage(s.sha, sha)],
    ];
    for (const [wanted, name, go] of steps) {
      const no = wanted ? await go() : '';
      if (no === LATER) return null;
      if (no) { save({ ...s, refuse: sha }); say(`Kalyxo : ${name} non mise à jour`, no); return null; }
      if (wanted) done.push(name);
    }
    return done;
  }
  const pass = async () => {
    const s = read();
    if (!s.sha) throw new Error('premier commit à écrire dans etat.json');
    const sha = candidate(s), verdict = sha && await green(sha);
    if (!verdict) return; // rien de neuf, ou tests en cours
    if (verdict !== 'success') { blocked(s, sha, 'les tests GitHub ont échoué'); return; }
    if (packagesChanged(s, sha)) { blocked(s, sha, 'des paquets ont changé : installation depuis l’ordinateur'); return; }
    const files = git('diff', '--name-only', s.sha, sha).split('\n'), done = await install(s, sha, files);
    if (!done) return;
    save({ sha, at: new Date().toISOString() });
    if (touches(files, ['session-server'])) say('Kalyxo : porte non changée', 'Le dossier session-server a changé : à installer depuis l’ordinateur.');
    if (done.length) say('Kalyxo : en ligne', `${done.join(' et ')} : version ${sha.slice(0, 7)} installée.`);
    tidy();
  };
  return () => pass().then(() => { const s = read(); if (s.echecs) save({ ...s, echecs: 0 }); }, failed);
}
module.exports = { deployer, strangers, touches };

if (require.main === module) {
  const e = process.env;
  for (const k of ['STATE_DIRECTORY', 'SOURCE', 'API', 'EMAIL', 'APP', 'SYNC', 'PAGE_FILE']) if (!e[k]) { console.error(`variable manquante : ${k}`); process.exit(1); }
  void deployer({ state: e.STATE_DIRECTORY, source: e.SOURCE, api: e.API, email: e.EMAIL, approver: e.APPROVER, app: e.APP, sync: e.SYNC, page: e.PAGE_FILE, opt: '/opt/kalyxo' })();
}
