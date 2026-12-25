'use strict';
// Kalyxo hébergé (session-server/, CSM_SERVER=1) : pas de fenêtre système pour choisir un dossier. L'interface liste et crée
// ceux du dossier des projets (public/serverfolders.js), sans jamais en sortir, liens symboliques compris.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = function serverfolders(ctx) {
  if (process.env.CSM_SERVER !== '1') return;
  const { route, json, readBody, sessions } = ctx;
  const base = path.join(os.homedir(), 'projets');
  fs.mkdirSync(base, { recursive: true });
  const root = fs.realpathSync(base);
  const inside = dir => {
    let d; try { d = fs.realpathSync(path.resolve(root, String(dir || ''))); } catch { return root; }
    return (d === root || d.startsWith(root + path.sep)) && fs.statSync(d).isDirectory() ? d : root;
  };
  const view = dir => ({
    root, dir, up: dir === root ? null : path.dirname(dir),
    folders: fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map(e => e.name).sort((a, b) => a.localeCompare(b)).slice(0, 500),
  });
  // projets à proposer d'emblée : dossiers du premier niveau et dépôts git rangés dedans (deux niveaux plus bas au plus), avec les
  // sessions qui s'en servent. Ceux des sessions en premier, puis les plus récents
  const folders = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map(e => path.join(dir, e.name)); } catch { return []; } };
  const isRepo = dir => fs.existsSync(path.join(dir, '.git'));
  const repos = (dir, depth) => folders(dir).flatMap(d => (isRepo(d) ? [d] : (depth > 1 && repos(d, depth - 1)) || []));
  function projects() {
    const used = [...sessions.values()].map(s => ({ name: s.name, cwd: inside(s.cwd) }));
    return folders(root).flatMap(d => [d, ...(isRepo(d) ? [] : repos(d, 2))]).slice(0, 200)
      .map(d => ({ path: d, name: path.relative(root, d).split(path.sep).join(' › '), git: isRepo(d), at: fs.statSync(d).mtimeMs, sessions: used.filter(u => u.cwd === d).map(u => u.name) }))
      .sort((a, b) => Number(b.sessions.length > 0) - Number(a.sessions.length > 0) || b.at - a.at);
  }
  route('GET', /^\/api\/server\/projects$/, async ({ res }) => json(res, 200, projects()));
  route('GET', /^\/api\/server\/folders$/, async ({ res, url }) => json(res, 200, view(inside(url.searchParams.get('dir')))));
  route('POST', /^\/api\/server\/folders$/, async ({ req, res }) => {
    const b = await readBody(req), name = String(b.name || '').trim();
    if (!/^[\p{L}\p{N}_][\p{L}\p{N} ._-]{0,79}$/u.test(name)) return json(res, 400, { error: 'nom de dossier invalide' });
    const dir = path.join(inside(b.dir), name);
    fs.mkdirSync(dir, { recursive: true });
    return json(res, 200, view(inside(dir)));
  });
};
