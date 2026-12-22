'use strict';
// Statut « démarrage » figé (22/12) : une session passe à « prêt » au hook SessionStart. Hook perdu (PC à court de
// mémoire, serveur figé) : elle restait « démarrage » pour toujours, sans veille ni envoi de sa file d'attente.
// Rattrapage : passé un délai, si l'écran de Claude montre son invite, la session est déclarée prête.
const { stripAnsi } = require('./ansi');

const TAIL = 20000;
// bas de l'invite de Claude Code ; absent des questions de lancement (dossier à approuver, connexion…)
const PROMPT = /shift\+tab\s*to\s*cycle|\?\s*for\s*shortcuts/i;
const promptShown = text => PROMPT.test(stripAnsi(text));

module.exports = function startwatch(ctx) {
  const { sessions, on, emit, setStatus } = ctx;
  const delay = Number(process.env.CSM_START_LOST_MS) || 60e3;
  const footerAt = new Map(); // id -> dernier relevé de la barre d'état : elle ne tourne qu'une fois l'invite affichée
  on('quota', s => footerAt.set(s.id, Date.now()));
  on('removed', s => footerAt.delete(s.id));

  function check(s, now = Date.now()) {
    if (!s.pty || s.status !== 'starting' || !s.spawnAt || now - s.spawnAt < delay) return false;
    // seulement ce que ce lancement a écrit : l'ancien terminal gardé au-dessus contient aussi une invite
    const from = Math.max(0, (s.spawnPos || 0) - (s.bufCut || 0), s.buf.length - TAIL);
    if ((footerAt.get(s.id) || 0) < s.spawnAt && !promptShown(s.buf.slice(from))) return false;
    console.log(`${new Date().toISOString()} session « ${s.id} » : signal de démarrage perdu, déclarée prête`);
    setStatus(s, 'idle');
    emit('start', s, { source: 'resume', lost: true }); // file d'attente, premier prompt, renommage : comme le hook
    return true;
  }
  ctx.startLostCheck = check;
  setInterval(() => { for (const s of sessions.values()) check(s); }, Math.min(15e3, delay)).unref?.();
};
module.exports.promptShown = promptShown;
