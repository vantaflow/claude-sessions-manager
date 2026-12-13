'use strict';
// Fiche du projet (onglet Mémoire, 3.111) : le CLAUDE.md du projet (racine du dépôt git, sinon dossier de la session),
// affiché et modifiable, et les décisions et choses à faire du dossier retenues par la mémoire IA (toutes sessions,
// toutes machines). Écriture : ce seul fichier, 256 Ko au plus, jamais pour une session partagée avec un contact.
const fs = require('fs');
const path = require('path');

const MAX = 256 * 1024;

function projectRoot(cwd) {
  let d = path.resolve(cwd || '.');
  for (let i = 0; i < 40; i++) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return path.resolve(cwd || '.');
}

module.exports = function (ctx) {
  const { route, json, readBody, sessions } = ctx;
  const sess = id => sessions.get(id);
  const fileOf = s => path.join(projectRoot(s.cwd), 'CLAUDE.md');

  route('GET', /^\/api\/sessions\/(\w+)\/project$/, async ({ res, m }) => {
    const s = sess(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const file = fileOf(s);
    let content = '', exists = false;
    try { const st = fs.statSync(file); if (st.isFile() && st.size <= MAX) { content = fs.readFileSync(file, 'utf8'); exists = true; } } catch { /* pas de CLAUDE.md */ }
    // décisions et choses à faire du dossier (mémoire IA), les plus récentes d'abord
    const project = ctx.memoryPortable?.(s.cwd) || s.cwd;
    const picks = { decision: [], todo: [] };
    if (!ctx.salonsOf?.(s.id)?.length) {
      for (const e of ctx.memai?.live?.() || []) {
        if (e.project !== project) continue;
        for (const o of e.obs || []) if (picks[o.type]) picks[o.type].push({ title: o.title, body: o.body, at: o.createdAt || e.updated, session: e.sessionName || '' });
      }
    }
    const top = a => a.sort((x, y) => y.at - x.at).slice(0, 12);
    json(res, 200, { file, root: path.dirname(file), exists, content, decisions: top(picks.decision), todos: top(picks.todo) });
  });

  route('PUT', /^\/api\/sessions\/(\w+)\/project$/, async ({ req, res, m }) => {
    const s = sess(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    if (ctx.salonsOf?.(s.id)?.length) return json(res, 403, { error: 'indisponible dans une session partagée avec un contact' });
    const b = await readBody(req) || {};
    if (typeof b.content !== 'string' || Buffer.byteLength(b.content) > MAX) return json(res, 400, { error: 'contenu invalide (256 Ko au plus)' });
    const file = fileOf(s);
    let crlf = false; try { crlf = fs.readFileSync(file, 'utf8').includes('\r\n'); } catch { /* nouveau fichier */ }
    const tmp = file + '.csm-tmp';
    fs.writeFileSync(tmp, b.content.replace(/\r?\n/g, crlf ? '\r\n' : '\n')); // fins de ligne du fichier gardées
    fs.renameSync(tmp, file);
    json(res, 200, { ok: true, file });
  });
};
module.exports.projectRoot = projectRoot;
