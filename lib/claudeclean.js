'use strict';
// Nettoyage du disque (3.118) : Claude Code garde sans limite, dans ~/.claude/projects/<projet>/<conversation>/,
// l'historique de chaque sous-agent (subagents/) et les grosses sorties d'outils (tool-results/). Aucune reprise de
// session ne s'en sert : seuls ces deux dossiers sont nettoyés, pour les fichiers non modifiés depuis N jours
// (réglage claudeCleanDays, 0 = jamais). Les conversations elles-mêmes (<conversation>.jsonl) ne sont jamais touchées.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const KEEP = new Set(['subagents', 'tool-results']);
const DAY = 86400e3;

// fichiers anciens sous <dir> (récursif), effacés ; dossiers vidés retirés ; compte dans out { files, bytes }.
// Un fichier à la fois, exprès : des milliers d'effacements en parallèle épuiseraient les descripteurs (EMFILE)
// et chargeraient le disque pendant que les sessions travaillent.
async function sweep(dir, before, out) {
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue; // jamais suivre un lien hors du dossier
    if (e.isDirectory()) { await sweep(p, before, out); continue; }
    if (!e.isFile()) continue;
    try {
      const st = await fs.promises.stat(p);
      if (st.mtimeMs >= before) continue;
      await fs.promises.unlink(p);
      out.files++; out.bytes += st.size;
    } catch { /* fichier pris ou déjà parti : ignoré */ }
  }
  try { if (!(await fs.promises.readdir(dir)).length) await fs.promises.rmdir(dir); } catch { /* pas vide */ }
}

async function clean(projects, days, now = Date.now()) {
  const out = { files: 0, bytes: 0 };
  if (!Number.isFinite(days) || days <= 0) return out; // 0 = jamais ; valeur invalide : rien
  const before = now - days * DAY;
  let projs;
  try { projs = await fs.promises.readdir(projects, { withFileTypes: true }); } catch { return out; }
  for (const p of projs) {
    if (!p.isDirectory()) continue;
    let convs;
    try { convs = await fs.promises.readdir(path.join(projects, p.name), { withFileTypes: true }); } catch { continue; }
    for (const c of convs) {
      if (!c.isDirectory()) continue;
      for (const k of KEEP) await sweep(path.join(projects, p.name, c.name, k), before, out);
    }
  }
  return out;
}

module.exports = function claudeClean(ctx) {
  const projects = process.env.CSM_CLAUDE_PROJECTS || path.join(os.homedir(), '.claude', 'projects');
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await clean(projects, Number(ctx.getSettings?.().claudeCleanDays ?? 30));
      if (r.files) console.log(`[nettoyage] ${r.files} fichiers anciens de Claude effacés (${Math.round(r.bytes / 1048576)} Mo)`);
    } catch (e) { console.error('[nettoyage]', e.message); } finally { running = false; }
  };
  setTimeout(run, 10 * 60e3).unref(); // pas au démarrage : CSM a mieux à faire
  setInterval(run, DAY).unref();
};
module.exports.clean = clean;
