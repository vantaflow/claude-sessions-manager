'use strict';
// Kalyxo hébergé (session-server/, CSM_SERVER=1) : pas de fenêtre système pour choisir un dossier. L'interface liste et crée
// ceux du dossier des projets (public/serverfolders.js), sans jamais en sortir, liens symboliques compris.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = function serverfolders(ctx) {
  if (process.env.CSM_SERVER !== '1') return;
  const { route, json, readBody } = ctx;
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
  route('GET', /^\/api\/server\/folders$/, async ({ res, url }) => json(res, 200, view(inside(url.searchParams.get('dir')))));
  route('POST', /^\/api\/server\/folders$/, async ({ req, res }) => {
    const b = await readBody(req), name = String(b.name || '').trim();
    if (!/^[\p{L}\p{N}_][\p{L}\p{N} ._-]{0,79}$/u.test(name)) return json(res, 400, { error: 'nom de dossier invalide' });
    const dir = path.join(inside(b.dir), name);
    fs.mkdirSync(dir, { recursive: true });
    return json(res, 200, view(inside(dir)));
  });
};
