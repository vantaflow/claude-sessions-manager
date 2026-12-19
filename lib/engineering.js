'use strict';
// Engineering (lot P1a de la méthode Chantier) : environnement de développement exposé aux sessions et à Chantier.
// GET /api/engineering/environment?cwd=&sections=&refresh=1 → rapport conforme à docs/schemas/environment.schema.json
// (présence et version des outils, jamais de chemin ni de secret ; rien n'est installé). Lu aussi par l'outil MCP
// `environnement` (lib/memai/mcp.js), qui passe par cette route : une seule règle de dossier pour les deux (D-17).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createEnvIntel } = require('./envintel');
const { projectRoot } = require('./projectcard');

const norm = (p, platform) => (platform === 'win32' ? p.toLowerCase() : p);
const isRoot = p => path.parse(p).root === p;
async function real(p) { try { return await fs.promises.realpath(p); } catch { return null; } }

// dossier autorisé (D-8, D-17) : existant, sous le dossier personnel ou dans le dossier (ou la racine git) d'une
// session ouverte, comparé sur les chemins RÉELS (un lien ~/x -> / ne sort pas de la règle) → chemin réel ou null.
// Même réponse pour toutes les causes de refus (aucun oracle d'existence).
async function allowedDir(input, { home = os.homedir(), roots = [], platform = process.platform } = {}) {
  if (typeof input !== 'string' || !input.length || input.length > 4096 || /[\0\r\n]/.test(input)) return null;
  if (/^[\\/]{2}/.test(input)) return null; // UNC, \\?\, //hôte : refusés avant tout accès disque (empreinte NTLM)
  if (!path.isAbsolute(input)) return null;
  const r = await real(input);
  if (!r) return null;
  try { if (!(await fs.promises.stat(r)).isDirectory()) return null; } catch { return null; }
  for (const z of [home, ...roots]) {
    if (!z || typeof z !== 'string' || /^[\\/]{2}/.test(z)) continue;
    const zr = await real(z);
    if (!zr || isRoot(zr)) continue; // une zone égale à la racine du disque n'ouvre rien
    const rel = path.relative(norm(zr, platform), norm(r, platform));
    if (rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))) return r;
  }
  return null;
}
// zones des sessions ouvertes : leur dossier et sa racine git, recalculées à chaque requête
function zonesOf(sessions) {
  const out = new Set();
  for (const s of sessions?.values?.() || []) {
    if (!s?.cwd) continue;
    out.add(s.cwd);
    try { out.add(projectRoot(s.cwd)); } catch { /* dossier disparu */ }
  }
  return [...out];
}

module.exports = function engineering(ctx) {
  const { route, json, sessions, DATA, HOOK_TOKEN } = ctx;
  // outils de CSM : ceux que les sessions ont dans leur PATH (null si le réglage devTools est coupé, lib/devtools.js)
  const envintel = createEnvIntel({ DATA, toolsDir: () => ctx.devToolsDir?.() || null });
  ctx.envintel = envintel; // service partagé, lu par les lots suivants (extensions Engineering)

  route('GET', /^\/api\/engineering\/environment$/, async ({ req, res, url }) => {
    // jeton des hooks (outil MCP d'une session) : session d'origine connue et non partagée avec un contact
    let from = null;
    if (String(req.headers['x-csm-token'] || '') === HOOK_TOKEN) {
      from = sessions.get(String(req.headers['x-csm-from'] || ''));
      if (!from || ctx.salonsOf?.(from.id)?.length) return json(res, 403, { error: 'refusé' });
    }
    let dir = String(url.searchParams.get('cwd') || '');
    if (!dir && from?.cwd) { try { dir = projectRoot(from.cwd); } catch { dir = from.cwd; } }
    let realDir = null;
    if (dir) {
      realDir = await allowedDir(dir, { roots: zonesOf(sessions) });
      if (!realDir) return json(res, 400, { error: 'dossier refusé' });
    }
    const sections = String(url.searchParams.get('sections') || '').slice(0, 200).split(',').map(s => s.trim()).filter(Boolean); // noms filtrés par report()
    try {
      json(res, 200, await ctx.envintel.report(realDir, { refresh: url.searchParams.get('refresh') === '1', sections, expect: realDir || undefined }));
    } catch { json(res, 500, { error: 'environnement indisponible' }); }
  });
};
module.exports.allowedDir = allowedDir;
module.exports.zonesOf = zonesOf;
