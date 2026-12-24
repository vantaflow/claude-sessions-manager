'use strict';
// Dernière utilisation d'une session (usedAt) : lancée, affichée, quittée des yeux, mise en veille ou arrêtée. Sert à
// ranger les sessions de la palette, la plus récente d'abord. Gardée dans sessions.json (le redémarrage de l'app, qui
// met tout en veille d'un coup, ne compte pas). Travail reçu d'une autre machine : date de la conversation (lib/sync.js).
const fs = require('node:fs');

module.exports = function lastuse(ctx) {
  const { sessions, persist, broadcast, publicView } = ctx;
  let saving = null;
  const save = () => { saving ||= setTimeout(() => { saving = null; if (!ctx.shuttingDown) persist(); }, 2000); saving.unref?.(); };
  ctx.touchSession = (s, date = Date.now()) => {
    const at = Math.min(date, Date.now()); // horloge en avance sur l'autre machine
    if (!s || ctx.shuttingDown || at <= (s.usedAt || 0)) return;
    s.usedAt = at;
    save();
    broadcast({ t: 'session', s: publicView(s) });
  };
  ctx.on('exit', s => ctx.touchSession(s));

  // sessions d'avant cette version : date de leur conversation, sinon de leur création
  for (const s of sessions.values()) if (!s.usedAt) {
    let at = 0;
    try { at = fs.statSync(ctx.transcriptPath(s.claudeSessionId)).mtimeMs; } catch { /* pas de conversation ici */ }
    s.usedAt = Math.min(Date.now(), Math.round(at) || s.createdAt || 1);
  }
};
