'use strict';
// Deux sessions qui modifient le même fichier (3.111) : avant qu'une session écrive un fichier (Edit, Write… : hook
// PreToolUse, server.js), CSM regarde si une AUTRE session encore ouverte l'a écrit récemment. Si oui, Claude Code
// demande à l'utilisateur avant d'écrire (permissionDecision « ask », avec la raison), et l'interface le signale sur
// les deux sessions. Une seule demande par session et par fichier : ensuite, l'utilisateur a tranché.
// Rien n'est bloqué sans lui ; deux worktrees différents ne partagent aucun fichier (chemins différents).
const fs = require('fs');
const path = require('path');

const RECENT = 2 * 3600e3; // une écriture plus ancienne ne compte plus (l'autre session a fini ce travail)
const MAX = 5000; // fichiers suivis au plus (les plus anciens oubliés)

module.exports = function (ctx) {
  const IS_WIN = process.platform === 'win32';
  const last = new Map(); // fichier → { sid, at }
  const asked = new Set(); // `${sid}\0${fichier}` : déjà demandé
  const key = f => { let r; try { r = fs.realpathSync.native(f); } catch { r = path.resolve(f); } return IS_WIN ? r.toLowerCase() : r; };
  const ago = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : `il y a ${Math.round(m / 60)} h`; };

  // → { decision: 'ask', reason } ou null
  ctx.fileWrite = (s, file) => {
    if (!s || typeof file !== 'string' || !file) return null;
    const abs = path.isAbsolute(file) ? file : path.resolve(s.cwd || '.', file);
    const k = key(abs), now = Date.now(), prev = last.get(k);
    last.delete(k); last.set(k, { sid: s.id, at: now });
    if (last.size > MAX) last.delete(last.keys().next().value);
    if (!prev || prev.sid === s.id || now - prev.at > RECENT) return null;
    const other = ctx.sessions?.get(prev.sid);
    if (!other || !other.pty) return null; // session fermée ou arrêtée : son travail est fini
    const ak = `${s.id}\0${k}`;
    if (asked.has(ak)) return null;
    asked.add(ak);
    const rel = path.relative(s.cwd || '', abs) || path.basename(abs);
    ctx.broadcast?.({ t: 'conflict', ids: [s.id, other.id], file: rel, names: [s.name, other.name] });
    return { decision: 'ask', reason: `La session « ${other.name || other.id} » a aussi modifié ${rel} ${ago(now - prev.at)} (Claude Sessions Manager). Écrire maintenant peut écraser son travail : accepte si c'est voulu, sinon refuse et isole cette session dans un worktree (menu de la session › Worktree).` };
  };
};
