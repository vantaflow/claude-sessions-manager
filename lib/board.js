'use strict';
// Tableau des sessions en colonnes (3.113) : pour chaque session, ce qui se voit d'un coup d'œil — état, message
// d'attente, fichiers modifiés et lignes (+/−) dans son dépôt, dernier résultat des tests (lib/tests.js), branche.
// Le classement en colonnes (attend ta réponse, travaille, à relire, terminée) est fait par l'interface.
// Git lu au plus toutes les 15 s par dossier (beaucoup de sessions sur le même dépôt : un seul appel).
const path = require('node:path');

const TTL = 15e3;

module.exports = function board(ctx) {
  const { route, json, sessions } = ctx;
  const cache = new Map(); // racine du dépôt → { at, data }
  async function gitOf(cwd) {
    const info = await ctx.gitRepoInfo?.(cwd).catch(() => null);
    if (!info) return null;
    const c = cache.get(info.root);
    if (c && Date.now() - c.at < TTL) return c.data;
    const st = await ctx.gitRun(info.root, ['status', '--porcelain=v1', '--untracked-files=normal'], { allowFail: true });
    const files = st.code ? 0 : st.out.split('\n').filter(Boolean).length;
    const sh = await ctx.gitRun(info.root, ['diff', '--shortstat', 'HEAD'], { allowFail: true });
    // « 2 files changed, 5 insertions(+), 1 deletion(-) »
    let add = 0, del = 0;
    for (const part of String(sh.out || '').split(',')) {
      const n = Number.parseInt(part, 10) || 0;
      if (part.includes('insertion')) add = n;
      else if (part.includes('deletion')) del = n;
    }
    const data = { branch: info.branch, files, add, del, repo: path.basename(info.root) };
    cache.set(info.root, { at: Date.now(), data });
    return data;
  }
  route('GET', /^\/api\/board$/, async ({ res }) => {
    const list = [...sessions.values()].filter(s => !s.lock); // session verrouillée : rien de son travail sur le tableau
    const out = await Promise.all(list.map(async s => ({
      id: s.id, name: s.name || '', group: s.group || '', status: s.status, message: s.message || '', alive: !!s.pty,
      sleeping: !!s.sleeping, paused: !!s.paused, cwd: s.cwd, lastActivity: s.lastActivity || 0, queue: s.queue?.length || 0,
      git: s.pty || s.sleeping ? await gitOf(s.cwd) : null, tests: ctx.testsLast?.(s.id) || null,
    })));
    json(res, 200, out);
  });
};
