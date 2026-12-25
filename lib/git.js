'use strict';
// Git : worktree par session (#10) et panneau « Modifications » (#12).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function git(cwd, args, { input, allowFail, env } = {}) {
  return new Promise((resolve, reject) => {
    // GIT_OPTIONAL_LOCKS=0 : status et autres lectures ne prennent pas index.lock (sinon un git lancé au même
    // moment par Claude dans la session échoue « Unable to create index.lock »)
    const p = execFile('git', args, // NOSONAR git de l'utilisateur, trouvé dans son PATH (comme dans son terminal)
 { cwd, windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...env } },
      (err, stdout, stderr) => {
        if (err && !allowFail) return reject(new Error((stderr || err.message).trim().split('\n').slice(-3).join(' ')));
        resolve({ out: stdout, err: stderr, code: err ? err.code : 0 });
      });
    if (input !== undefined) { p.stdin.end(input); }
  });
}

const safeBranch = b => /^[\w./-]{1,120}$/.test(b) && !b.includes('..') && !b.startsWith('-') && !b.endsWith('/') && !b.endsWith('.lock');
// Chemin relatif au dépôt : jamais d'échappement hors du dossier de la session.
function safeRel(root, rel) {
  if (typeof rel !== 'string' || !rel || rel.startsWith('-')) throw new Error('chemin invalide');
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root) + path.sep) && abs !== path.resolve(root)) throw new Error('chemin hors du dépôt');
  return rel;
}

async function repoInfo(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return null;
  const r = await git(cwd, ['rev-parse', '--show-toplevel', '--git-common-dir'], { allowFail: true });
  if (r.code) return null;
  const [top, common] = r.out.trim().split(/\r?\n/);
  // branche : symbolic-ref marche aussi dans un dépôt sans aucun commit (rev-parse --abbrev-ref HEAD y échoue) ;
  // HEAD détaché : « HEAD », comme avant
  const b = await git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true });
  return { root: path.resolve(top), branch: b.code ? 'HEAD' : b.out.trim(), commonDir: path.resolve(cwd, common) };
}

// git status --porcelain=v1 -z : XY chemin (+ ancien chemin pour les renommages)
function parseStatus(out) {
  const files = [];
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i]; if (!e) continue;
    const x = e[0], y = e[1], file = e.slice(3);
    const f = { path: file, index: x, work: y };
    if (x === 'R' || x === 'C') f.from = parts[++i];
    f.state = x === '?' ? 'nouveau' : (x === 'D' || y === 'D') ? 'supprimé' : (x === 'A') ? 'ajouté' : (x === 'R') ? 'renommé' : 'modifié';
    f.staged = x !== ' ' && x !== '?';
    files.push(f);
  }
  return files;
}

module.exports = function (ctx) {
  const { route, json, readBody, sessions, publicView, persist, broadcast, createSession, killSession } = ctx;
  ctx.gitRun = git; ctx.gitRepoInfo = repoInfo; // pour lib/githost.js (hébergeur du dépôt)
  const sess = m => { const s = sessions.get(m[1]); if (!s) throw Object.assign(new Error('session inconnue'), { code: 404 }); return s; };

  // ---------------------------------------------------------------- état / diff / actions
  route('GET', /^\/api\/sessions\/(\w+)\/git$/, async ({ res, m }) => {
    const s = sess(m);
    const info = await repoInfo(s.cwd);
    if (!info) {
      // pourquoi git ne voit pas de dépôt (dossier absent, git introuvable, propriétaire différent…) : affiché sous le message
      const why = !s.cwd || !fs.existsSync(s.cwd) ? 'dossier introuvable' : (await git(s.cwd, ['rev-parse', '--show-toplevel'], { allowFail: true }).catch(e => ({ err: e.message }))).err || '';
      return json(res, 200, { repo: false, why: String(why).trim().split('\n').slice(-2).join(' ').slice(0, 300) });
    }
    const st = await git(info.root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
    const files = parseStatus(st.out);
    const ahead = await git(info.root, ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], { allowFail: true });
    const [behind, aheadN] = ahead.code ? [null, null] : ahead.out.trim().split(/\s+/).map(Number);
    json(res, 200, { repo: true, root: info.root, branch: info.branch, files, ahead: aheadN, behind, worktree: s.worktree || null });
  });

  route('GET', /^\/api\/sessions\/(\w+)\/git\/diff$/, async ({ res, m, url }) => {
    const s = sess(m);
    const info = await repoInfo(s.cwd); if (!info) return json(res, 400, { error: 'pas un dépôt git' });
    const file = safeRel(info.root, url.searchParams.get('path'));
    const st = parseStatus((await git(info.root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', file])).out)[0];
    let diff;
    if (st && st.index === '?') {
      // fichier non suivi : diff contre /dev/null
      diff = (await git(info.root, ['diff', '--no-color', '--no-index', '--', '/dev/null', file], { allowFail: true })).out;
    } else {
      diff = (await git(info.root, ['diff', '--no-color', 'HEAD', '--', file], { allowFail: true })).out;
      if (!diff) diff = (await git(info.root, ['diff', '--no-color', '--cached', '--', file], { allowFail: true })).out;
    }
    if (diff.length > 400000) diff = diff.slice(0, 400000) + '\n… (diff tronqué)';
    json(res, 200, { path: file, diff });
  });

  route('POST', /^\/api\/sessions\/(\w+)\/git\/(discard|stage|unstage|commit)$/, async ({ req, res, m }) => {
    const s = sess(m);
    const info = await repoInfo(s.cwd); if (!info) return json(res, 400, { error: 'pas un dépôt git' });
    const b = await readBody(req);
    const files = (Array.isArray(b.paths) ? b.paths : []).map(f => safeRel(info.root, f));
    const act = m[2];
    if (act === 'stage') await git(info.root, ['add', '--', ...(files.length ? files : ['.'])]);
    else if (act === 'unstage') await git(info.root, ['reset', '-q', 'HEAD', '--', ...(files.length ? files : ['.'])], { allowFail: true });
    else if (act === 'discard') {
      if (!files.length) return json(res, 400, { error: 'aucun fichier' });
      // état de tout le dépôt (un renommage n'est reconnu qu'avec ses deux chemins), limité aux fichiers demandés
      const hit = p => files.some(f => p === f || p.startsWith(f.replace(/\/$/, '') + '/'));
      const st = parseStatus((await git(info.root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).out)
        .filter(f => hit(f.path) || (f.from && hit(f.from)));
      const untracked = [], added = [], restore = [];
      for (const f of st) {
        if (f.index === '?') untracked.push(f.path);
        // absent de HEAD (ajouté, copié, ou nouveau chemin d'un renommage) : retiré ; l'ancien chemin est rétabli
        else if (f.index === 'A' || f.work === 'A' || f.index === 'C' || f.index === 'R') { added.push(f.path); if (f.index === 'R') restore.push(f.from); }
        else restore.push(f.path); // connu de HEAD : contenu de HEAD (index et dossier)
      }
      if (added.length) await git(info.root, ['rm', '-q', '-f', '--', ...added], { allowFail: true });
      if (restore.length) await git(info.root, ['checkout', 'HEAD', '--', ...restore]);
      for (const f of [...untracked, ...added]) fs.rmSync(path.join(info.root, f), { force: true, recursive: true });
    } else if (act === 'commit') {
      const msg = String(b.message || '').trim();
      if (!msg) return json(res, 400, { error: 'message vide' });
      if (b.all) await git(info.root, ['add', '-A']);
      await git(info.root, ['commit', '-q', '-F', '-'], { input: msg + '\n' });
    }
    json(res, 200, { ok: true });
  });

  // ---------------------------------------------------------------- historique, branches, synchronisation (3.106)
  // Seulement pour un dossier dans un dépôt git. Lecture : historique (graphe dessiné par l'interface), détail d'un
  // commit ; actions : changer de branche, en créer une, récupérer / tirer / pousser, message de commit écrit par Haiku.
  const SHA = /^[0-9a-f]{7,40}$/;
  const repoOf = async m => { const s = sess(m), info = await repoInfo(s.cwd); if (!info) throw Object.assign(new Error('pas un dépôt git'), { code: 400 }); return { s, info }; };
  const send = (res, e) => json(res, e.code === 404 || e.code === 400 ? e.code : 500, { error: e.message });

  // commits de toutes les branches (locales et distantes), du plus récent au plus ancien : parents pour le graphe,
  // références (branches, étiquettes) pour les étiquettes
  route('GET', /^\/api\/sessions\/(\w+)\/git\/log$/, async ({ res, m, url }) => {
    try {
      const { info } = await repoOf(m);
      const n = Math.max(20, Math.min(1000, Number(url.searchParams.get('n')) || 300));
      const r = await git(info.root, ['log', '--date-order', `-n${n}`, '--format=%H%x1f%P%x1f%an%x1f%at%x1f%s%x1f%D%x1e', '--branches', '--remotes', '--tags', 'HEAD'], { allowFail: true });
      const commits = r.code ? [] : r.out.split('\x1e').map(x => x.trim()).filter(Boolean).map(x => {
        const [h, p, a, at, subject, refs] = x.split('\x1f');
        return { h, p: p ? p.split(' ') : [], a, t: Number(at) * 1000, s: subject, refs: refs ? refs.split(', ').filter(Boolean) : [] };
      });
      json(res, 200, { branch: info.branch, commits, more: commits.length >= n });
    } catch (e) { send(res, e); }
  });
  // un commit : message complet, fichiers changés ; ?path= : diff de ce fichier dans ce commit
  route('GET', /^\/api\/sessions\/(\w+)\/git\/commit\/([0-9a-f]{7,40})$/, async ({ res, m, url }) => {
    try {
      const { info } = await repoOf(m);
      const sha = m[2];
      if (!SHA.test(sha)) return json(res, 400, { error: 'commit invalide' });
      const file = url.searchParams.get('path');
      if (file) {
        let diff = (await git(info.root, ['show', '--no-color', '--format=', sha, '--', safeRel(info.root, file)], { allowFail: true })).out;
        if (diff.length > 400000) diff = diff.slice(0, 400000) + '\n… (diff tronqué)';
        return json(res, 200, { path: file, diff });
      }
      const head = (await git(info.root, ['show', '-s', '--format=%H%x1f%an%x1f%ae%x1f%at%x1f%B', sha])).out;
      const [h, a, ae, at, ...body] = head.split('\x1f');
      const ns = (await git(info.root, ['show', '--format=', '--name-status', '-z', '-M', sha], { allowFail: true })).out.split('\0').filter(Boolean);
      const files = [];
      for (let i = 0; i < ns.length; i++) {
        const st = ns[i];
        if (/^[RC]/.test(st)) { files.push({ st: st[0], from: ns[i + 1], path: ns[i + 2] }); i += 2; } else { files.push({ st: st[0], path: ns[i + 1] }); i++; }
      }
      json(res, 200, { h, a, ae, t: Number(at) * 1000, message: body.join('\x1f').trim(), files });
    } catch (e) { send(res, e); }
  });
  // branches locales (suivi, avance / retard, date du dernier commit) et distantes sans branche locale
  route('GET', /^\/api\/sessions\/(\w+)\/git\/branches$/, async ({ res, m }) => {
    try {
      const { info } = await repoOf(m);
      const r = await git(info.root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%1f%(upstream:short)%1f%(upstream:track,nobracket)%1f%(committerdate:unix)%1f%(subject)', 'refs/heads', 'refs/remotes']);
      const local = [], remote = [];
      for (const line of r.out.split('\n').filter(Boolean)) {
        const [ref, up, track, at, subject] = line.split('\x1f');
        const t = Number(at) * 1000;
        if (ref.startsWith('refs/heads/')) {
          const name = ref.slice(11);
          local.push({ name, current: name === info.branch, upstream: up || '', ahead: Number(/ahead (\d+)/.exec(track)?.[1] || 0), behind: Number(/behind (\d+)/.exec(track)?.[1] || 0), gone: /gone/.test(track || ''), t, subject });
        } else if (!ref.endsWith('/HEAD')) remote.push({ name: ref.slice(13), t, subject });
      }
      const tracked = new Set(local.map(b => b.upstream).filter(Boolean));
      json(res, 200, { current: info.branch, local, remote: remote.filter(b => !tracked.has(b.name)) });
    } catch (e) { send(res, e); }
  });
  // changer de branche : locale, ou distante (« origin/x » : branche locale x créée qui la suit) ; create : nouvelle
  // branche depuis la branche actuelle (ou from). Des modifications non committées qui gêneraient : refusé par git,
  // son message est renvoyé tel quel (rien n'est perdu).
  route('POST', /^\/api\/sessions\/(\w+)\/git\/checkout$/, async ({ req, res, m }) => {
    try {
      const { s, info } = await repoOf(m);
      if (s.status === 'working') return json(res, 409, { error: 'Claude travaille dans cette session : attends la fin de son tour pour changer de branche' });
      const b = await readBody(req) || {};
      const name = String(b.branch || '').trim(), from = String(b.from || '').trim();
      if (!safeBranch(name) || (from && !safeBranch(from))) return json(res, 400, { error: 'nom de branche invalide' });
      if (b.create) await git(info.root, ['switch', '-c', name, ...(from ? [from] : [])]);
      else if (b.remote) await git(info.root, ['switch', '--track', name]);
      else await git(info.root, ['switch', name]);
      json(res, 200, { ok: true, branch: (await repoInfo(s.cwd))?.branch });
    } catch (e) { json(res, 409, { error: e.message }); }
  });
  // récupérer (fetch), tirer (pull, avance rapide seulement), pousser (branche actuelle, suivi posé au premier envoi).
  // Identifiants : ceux de git sur cette machine (gestionnaire d'identifiants) ; jamais de question dans un terminal.
  route('POST', /^\/api\/sessions\/(\w+)\/git\/(fetch|pull|push)$/, async ({ res, m }) => {
    try {
      const { s, info } = await repoOf(m);
      const act = m[2];
      if (act !== 'fetch' && s.status === 'working') return json(res, 409, { error: 'Claude travaille dans cette session : attends la fin de son tour' });
      let r;
      if (act === 'fetch') r = await git(info.root, ['fetch', '--all', '--prune']);
      else if (act === 'pull') r = await git(info.root, ['pull', '--ff-only']);
      else {
        const up = await git(info.root, ['rev-parse', '--abbrev-ref', '@{upstream}'], { allowFail: true });
        r = await git(info.root, up.code ? ['push', '-u', 'origin', info.branch] : ['push']);
      }
      json(res, 200, { ok: true, out: (r.err || r.out || '').trim().split('\n').slice(-4).join('\n') });
    } catch (e) { json(res, 409, { error: e.message }); }
  });
  // message de commit écrit par Haiku d'après le diff (tronqué) : une ligne de titre, puis le détail
  route('POST', /^\/api\/sessions\/(\w+)\/git\/message$/, async ({ req, res, m }) => {
    try {
      const { info } = await repoOf(m);
      const b = await readBody(req) || {};
      if (!ctx.askHaiku) return json(res, 503, { error: 'Haiku indisponible' });
      const stat = (await git(info.root, ['status', '--porcelain=v1', '--untracked-files=all'])).out.trim();
      if (!stat) return json(res, 400, { error: 'aucune modification' });
      let diff = (await git(info.root, ['diff', '--no-color', 'HEAD'], { allowFail: true })).out;
      if (diff.length > 24000) diff = diff.slice(0, 24000) + '\n… (diff tronqué)';
      const recent = (await git(info.root, ['log', '-n8', '--format=%s'], { allowFail: true })).out.trim();
      const lang = b.lang === 'en' ? 'en anglais' : 'en français'; // langue de l'interface
      const prompt = `Écris le message de commit git (${lang}) de ces modifications. Première ligne : un titre de 72 caractères au plus, à l'infinitif ou au présent, sans point final ; puis, si utile, une ligne vide et quelques puces sur ce qui change et pourquoi. Pas de mention d'IA, pas de ligne d'attribution. Suis le style des messages récents du dépôt.\n\nMessages récents :\n${recent}\n\nFichiers :\n${stat}\n\nDiff :\n${diff}`;
      const out = await ctx.askHaiku(prompt, { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] });
      let message = String(out?.message || '').trim();
      // dépôt Azure DevOps, numéro de work item dans le nom de branche : « AB#12345 » en fin de message (Azure fait le lien
      // au push ; CSM n'écrit rien dans Azure Boards)
      const host = require('./githost').parseRemote(require('./vault/azure').remoteUrl(info.root));
      const wis = host?.kind === 'azure' ? require('./githost').branchWorkItems(info.branch).filter(n => !message.includes('AB#' + n)) : [];
      if (message && wis.length) message += '\n\n' + wis.map(n => 'AB#' + n).join(' ');
      json(res, 200, { message });
    } catch (e) { send(res, e); }
  });

  // Relecture avant commit (3.112) : le diff de la session (fichiers suivis et nouveaux, tronqué) relu par Claude
  // (sonnet), sans outils ni rien modifier ; remarques par fichier et ligne (numéro dans le nouveau fichier), gravité.
  const REVIEW_SCHEMA = { type: 'object', properties: { summary: { type: 'string' }, findings: { type: 'array', items: { type: 'object',
    properties: { file: { type: 'string' }, line: { type: 'integer' }, severity: { type: 'string', enum: ['bloquant', 'important', 'mineur'] }, message: { type: 'string' }, fix: { type: 'string' } },
    required: ['file', 'severity', 'message'] } } }, required: ['summary', 'findings'] };
  route('POST', /^\/api\/sessions\/(\w+)\/git\/review$/, async ({ req, res, m }) => {
    try {
      const { info } = await repoOf(m);
      const ask = ctx.askClaude || ctx.askHaiku;
      if (!ask) return json(res, 503, { error: 'relecture indisponible (mémoire IA de Kalyxo non chargée)' });
      const b = await readBody(req) || {};
      const files = parseStatus((await git(info.root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).out);
      if (!files.length) return json(res, 400, { error: 'aucune modification à relire' });
      let diff = (await git(info.root, ['diff', '--no-color', '-U3', 'HEAD'], { allowFail: true })).out;
      for (const f of files.filter(x => x.index === '?').slice(0, 20)) { // nouveaux fichiers : contenu entier (petits seulement)
        try { const st = fs.statSync(path.join(info.root, f.path)); if (st.size < 60000) diff += `\n--- nouveau fichier : ${f.path}\n` + fs.readFileSync(path.join(info.root, f.path), 'utf8').split('\n').map((l, i) => `+${i + 1}: ${l}`).join('\n'); } catch { }
      }
      const cut = diff.length > 120000;
      if (cut) diff = diff.slice(0, 120000) + '\n… (diff tronqué)';
      const lang = b.lang === 'en' ? 'en anglais' : 'en français';
      const prompt = `Tu relis, avant commit, les modifications d'un dépôt (${lang}). Cherche ce qui serait une erreur : bugs, cas oubliés, régressions, failles de sécurité (injection, secrets, droits), fuites de ressources, incohérences avec le reste du diff. Ne signale ni le style ni les goûts personnels. Pour chaque remarque : fichier (chemin du diff), ligne (numéro dans la NOUVELLE version du fichier, si tu le sais), gravité (bloquant, important, mineur), message court et précis, correction proposée. Aucune remarque si tout est correct : dis-le dans le résumé. Pas de mention d'IA.\n\nDiff :\n${diff}`;
      const out = await ask(prompt, REVIEW_SCHEMA, 'sonnet');
      const known = new Set(files.map(f => f.path));
      const findings = (Array.isArray(out?.findings) ? out.findings : []).slice(0, 60).map(f => ({ file: String(f.file || '').replace(/^[ab]\//, ''), line: Number.isInteger(f.line) && f.line > 0 ? f.line : null,
        severity: ['bloquant', 'important', 'mineur'].includes(f.severity) ? f.severity : 'mineur', message: String(f.message || '').slice(0, 1000), fix: String(f.fix || '').slice(0, 2000) }))
        .filter(f => f.message);
      json(res, 200, { summary: String(out?.summary || '').slice(0, 2000), findings, truncated: cut, files: [...known] });
    } catch (e) { send(res, e); }
  });

  // ---------------------------------------------------------------- worktrees
  // Nouvelle session dans un worktree dédié : <dépôt>.worktrees/<branche>, branche créée depuis HEAD.
  route('POST', /^\/api\/worktree\/session$/, async ({ req, res }) => {
    const b = await readBody(req);
    const lk = ctx.lockedResume?.(b);
    if (lk && !ctx.canAccess?.(lk, req)) return json(res, 423, { error: 'conversation d’une session verrouillée' });
    const info = await repoInfo(b.cwd);
    if (!info) return json(res, 400, { error: 'le dossier n’est pas dans un dépôt git' });
    const branch = String(b.branch || '').trim();
    if (!safeBranch(branch)) return json(res, 400, { error: 'nom de branche invalide' });
    const exists = !(await git(info.root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true })).code;
    if (exists) return json(res, 400, { error: `la branche « ${branch} » existe déjà` });
    const base = info.branch === 'HEAD' ? (await git(info.root, ['rev-parse', 'HEAD'])).out.trim() : info.branch;
    const dir = path.join(`${info.root}.worktrees`, branch.replace(/[\\/]/g, '-'));
    if (fs.existsSync(dir)) return json(res, 400, { error: `le dossier ${dir} existe déjà` });
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    await git(info.root, ['worktree', 'add', '-b', branch, dir, base]);
    // même sous-dossier que le dossier demandé (monorepo : cwd = <racine>/packages/x)
    const sub = path.relative(info.root, path.resolve(b.cwd));
    const cwd = sub && !sub.startsWith('..') ? path.join(dir, sub) : dir;
    const s = createSession({ ...b, cwd, name: b.name || branch, worktree: { path: dir, branch, base, repo: info.root } });
    json(res, 200, publicView(s));
  });

  // Fusionne la branche du worktree dans sa branche de base (dans le dépôt principal).
  route('POST', /^\/api\/sessions\/(\w+)\/worktree\/merge$/, async ({ res, m }) => {
    const s = sess(m);
    const wt = s.worktree; if (!wt) return json(res, 400, { error: 'session sans worktree' });
    const dirty = parseStatus((await git(wt.path, ['status', '--porcelain=v1', '-z'])).out);
    if (dirty.length) return json(res, 400, { error: `${dirty.length} fichier(s) non commités dans le worktree : committe-les d'abord (panneau Modifications)` });
    const main = await repoInfo(wt.repo);
    if (!main) return json(res, 400, { error: 'dépôt principal introuvable' });
    if (main.branch !== wt.base) return json(res, 400, { error: `le dépôt principal est sur « ${main.branch} », pas sur « ${wt.base} » : bascule-le d'abord` });
    const mainDirty = parseStatus((await git(wt.repo, ['status', '--porcelain=v1', '-z', '--untracked-files=no'])).out);
    if (mainDirty.length) return json(res, 400, { error: 'le dépôt principal a des modifications non commitées' });
    const r = await git(wt.repo, ['merge', '--no-ff', '--no-edit', '-m', `Fusion de ${wt.branch} (session « ${s.name} »)`, wt.branch], { allowFail: true });
    if (r.code) {
      await git(wt.repo, ['merge', '--abort'], { allowFail: true });
      return json(res, 409, { error: `conflit de fusion — fusion annulée. Détail : ${(r.out + r.err).trim().split('\n').slice(-2).join(' ')}` });
    }
    json(res, 200, { ok: true, into: wt.base });
  });

  // Supprime le worktree (et la branche si demandé) — la session doit être fermée ou le sera.
  route('POST', /^\/api\/sessions\/(\w+)\/worktree\/remove$/, async ({ req, res, m }) => {
    const s = sess(m);
    const wt = s.worktree; if (!wt) return json(res, 400, { error: 'session sans worktree' });
    const b = await readBody(req);
    killSession(s);
    await new Promise(r => setTimeout(r, 600)); // libère le dossier (Windows)
    const rm = await git(wt.repo, ['worktree', 'remove', ...(b.force ? ['--force'] : []), wt.path], { allowFail: true });
    if (rm.code) return json(res, 400, { error: `suppression impossible : ${rm.err.trim()}${b.force ? '' : ' (des modifications non commitées ? utiliser « forcer »)'}` });
    if (b.deleteBranch) await git(wt.repo, ['branch', b.force ? '-D' : '-d', wt.branch], { allowFail: true });
    sessions.delete(s.id); persist();
    broadcast({ t: 'removed', id: s.id }); ctx.emit('removed', s);
    json(res, 200, { ok: true });
  });

  route('GET', /^\/api\/git\/suggest-branch$/, async ({ res, url }) => {
    const info = await repoInfo(url.searchParams.get('cwd'));
    if (!info) return json(res, 200, { repo: false });
    const name = String(url.searchParams.get('name') || 'session').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'session';
    let branch = `csm/${name}`, i = 2;
    while (!(await git(info.root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true })).code) branch = `csm/${name}-${i++}`;
    json(res, 200, { repo: true, root: info.root, base: info.branch, branch });
  });
};

module.exports.git = git;
module.exports.repoInfo = repoInfo;
module.exports.parseStatus = parseStatus;
