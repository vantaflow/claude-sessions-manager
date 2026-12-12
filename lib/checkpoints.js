'use strict';
// « Revenir avant cette demande » (3.109) : avant chaque demande envoyée à Claude (hook UserPromptSubmit, attendu par
// Claude Code avant de commencer), l'état des fichiers du dépôt de la session est copié dans un objet git caché :
// index temporaire (jamais l'index de l'utilisateur), `git add -A` (fichiers suivis, nouveaux non ignorés), arbre et
// commit rangés sous refs/csm/turns/<session>/<horodatage>. Ni l'index, ni les branches, ni les fichiers ne bougent.
// Revenir : les fichiers changés depuis la copie sont remis comme dans la copie, ceux créés depuis sont retirés ; une
// copie de l'état d'avant le retour est faite d'abord (le retour se défait de la même façon). Dépôts git seulement.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAX = 40; // copies gardées par session (les plus récentes)
const TAKE_MS = 3000; // une copie trop longue (dépôt énorme) est abandonnée : la demande part quand même

module.exports = function (ctx) {
  const { route, json, sessions, DATA } = ctx;
  // Copie et retour à l'octet près : sans conversion des fins de ligne (core.autocrlf de Windows) ni attributs du
  // dépôt (.gitattributes : eol, filtres comme LFS) — attributs lus dans un arbre vide (--attr-source, git 2.40+)
  const raw = new Map(); // dépôt → arbre vide
  async function rawArgs(root) {
    if (!raw.has(root)) {
      const r = await ctx.gitRun(root, ['mktree'], { input: '', allowFail: true });
      raw.set(root, r.code ? '' : r.out.trim());
    }
    const empty = raw.get(root);
    return ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...(empty ? [`--attr-source=${empty}`] : [])];
  }
  const git = async (root, args, o) => ctx.gitRun(root, [...await rawArgs(root), ...args], o);
  const DIR = path.join(DATA, 'checkpoints');
  const metaFile = id => path.join(DIR, `${id}.json`);
  const readMeta = id => { try { return JSON.parse(fs.readFileSync(metaFile(id), 'utf8')) || []; } catch { return []; } };
  const writeMeta = (id, list) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(metaFile(id), JSON.stringify(list)); };

  // arbre de l'état actuel des fichiers (index temporaire copié de l'index réel : seuls les fichiers changés sont relus)
  async function treeOf(root) {
    const gd = (await git(root, ['rev-parse', '--git-dir'])).out.trim();
    const real = path.resolve(root, gd, 'index');
    const tmp = path.join(os.tmpdir(), `csm-idx-${crypto.randomBytes(6).toString('hex')}`);
    try {
      try { fs.copyFileSync(real, tmp); } catch { /* dépôt sans index : vide */ }
      const env = { GIT_INDEX_FILE: tmp };
      await git(root, ['add', '-A'], { env });
      // dépôt qui convertit (autocrlf, .gitattributes eol / text / filtre) : l'index garde la version convertie d'un
      // fichier inchangé depuis son commit ; relu tel quel (sans conversion) pour une copie à l'octet près
      if (await converts(root)) await git(root, ['add', '--renormalize', '-A', '.'], { env });
      return (await git(root, ['write-tree'], { env })).out.trim();
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  const conv = new Map(); // dépôt → { at, v }
  async function converts(root) {
    const c = conv.get(root);
    if (c && Date.now() - c.at < 60e3) return c.v;
    const ac = (await ctx.gitRun(root, ['config', '--get', 'core.autocrlf'], { allowFail: true })).out.trim().toLowerCase();
    let attrs = ''; try { attrs = fs.readFileSync(path.join(root, '.gitattributes'), 'utf8'); } catch { }
    const v = ['true', 'input'].includes(ac) || /\b(eol|text|filter|crlf)\b/.test(attrs);
    conv.set(root, { at: Date.now(), v });
    return v;
  }
  async function take(s, label) {
    const info = await ctx.gitRepoInfo(s.cwd);
    if (!info) return null;
    const tree = await treeOf(info.root);
    const head = (await git(info.root, ['rev-parse', '--verify', 'HEAD'], { allowFail: true })).out.trim();
    const list = readMeta(s.id);
    if (list[0]?.tree === tree && list[0]?.root === info.root) return list[0]; // rien n'a changé depuis la dernière copie
    const commit = (await git(info.root, ['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', `CSM : avant « ${label.slice(0, 200)} »`],
      { env: { GIT_AUTHOR_NAME: 'CSM', GIT_AUTHOR_EMAIL: 'csm@localhost', GIT_COMMITTER_NAME: 'CSM', GIT_COMMITTER_EMAIL: 'csm@localhost' } })).out.trim();
    const at = Date.now(), ref = `refs/csm/turns/${s.id}/${at}`;
    await git(info.root, ['update-ref', ref, commit]);
    const item = { at, ref, tree, commit, root: info.root, branch: info.branch, label: label.slice(0, 300) };
    list.unshift(item);
    for (const old of list.splice(MAX)) await git(old.root, ['update-ref', '-d', old.ref], { allowFail: true });
    writeMeta(s.id, list);
    return item;
  }
  // appelé par le hook « demande envoyée » (server.js) : attendu, borné dans le temps, jamais bloquant pour la session
  ctx.checkpointTake = (s, prompt) => {
    if (ctx.getSettings?.().checkpoints === false || !s?.cwd || typeof prompt !== 'string') return Promise.resolve(null);
    return Promise.race([take(s, prompt.replace(/\s+/g, ' ').trim() || 'demande').catch(e => { console.error('[copie] ', e.message); return null; }),
      new Promise(r => setTimeout(() => r(null), TAKE_MS))]);
  };

  // fichiers qui changeraient : A = créé depuis (retiré), M = modifié (remis), D = supprimé depuis (remis)
  async function changes(item) {
    const cur = await treeOf(item.root);
    const out = (await git(item.root, ['diff', '--name-status', '--no-renames', '-z', item.tree, cur])).out.split('\0').filter(Boolean);
    const files = [];
    for (let i = 0; i < out.length; i += 2) files.push({ st: out[i], path: out[i + 1] });
    return files;
  }
  const find = (s, at) => readMeta(s.id).find(x => String(x.at) === String(at));
  const sess = id => { const s = sessions.get(id); if (!s) throw Object.assign(new Error('session inconnue'), { code: 404 }); return s; };
  const fail = (res, e) => json(res, e.code === 404 ? 404 : e.code === 409 ? 409 : 500, { error: e.message });

  route('GET', /^\/api\/sessions\/(\w+)\/checkpoints$/, async ({ res, m }) => {
    try { const s = sess(m[1]); json(res, 200, readMeta(s.id).map(({ at, label, branch }) => ({ at, label, branch }))); } catch (e) { fail(res, e); }
  });
  route('GET', /^\/api\/sessions\/(\w+)\/checkpoints\/(\d+)$/, async ({ res, m }) => {
    try {
      const s = sess(m[1]), item = find(s, m[2]);
      if (!item) return json(res, 404, { error: 'copie introuvable (trop ancienne ?)' });
      json(res, 200, { at: item.at, label: item.label, files: await changes(item) });
    } catch (e) { fail(res, e); }
  });
  route('POST', /^\/api\/sessions\/(\w+)\/checkpoints\/(\d+)\/restore$/, async ({ res, m }) => {
    try {
      const s = sess(m[1]), item = find(s, m[2]);
      if (!item) return json(res, 404, { error: 'copie introuvable (trop ancienne ?)' });
      if (s.status === 'working') return json(res, 409, { error: 'Claude travaille dans cette session : attends la fin de son tour' });
      const files = await changes(item);
      if (!files.length) return json(res, 200, { ok: true, files: 0 });
      await take(s, `retour avant « ${item.label.slice(0, 120)} »`); // l'état actuel d'abord : le retour se défait
      const removed = files.filter(f => f.st === 'A').map(f => f.path), restored = files.filter(f => f.st !== 'A').map(f => f.path);
      for (const f of removed) fs.rmSync(path.join(item.root, f), { force: true });
      // par paquets (ligne de commande limitée sous Windows) ; l'index de l'utilisateur n'est pas touché (--worktree)
      for (let i = 0; i < restored.length; i += 100) await git(item.root, ['restore', `--source=${item.tree}`, '--worktree', '--', ...restored.slice(i, i + 100)]);
      json(res, 200, { ok: true, files: files.length, removed: removed.length });
    } catch (e) { fail(res, e); }
  });
  // session supprimée : ses copies aussi
  ctx.on?.('removed', s => { ctx.checkpointsDrop(s.id).catch(() => { }); });
  ctx.checkpointsDrop = async id => {
    for (const x of readMeta(id)) await git(x.root, ['update-ref', '-d', x.ref], { allowFail: true }).catch(() => { });
    fs.rmSync(metaFile(id), { force: true });
  };
};
