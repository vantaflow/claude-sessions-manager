'use strict';
// Statut « démarrage » figé (22/12) : une session passe à « prêt » au hook SessionStart. Hook perdu (PC à court de
// mémoire, serveur figé) : elle restait « démarrage » pour toujours, sans veille ni envoi de sa file d'attente.
// Rattrapage : passé un délai, si l'écran de Claude montre son invite, la session est déclarée prête. S'il montre une
// question de lancement (réglages illisibles, dossier à approuver…), aucun hook ne part non plus : « attend une réponse ».
const { stripAnsi } = require('./ansi');

const TAIL = 20000;
// bas de l'invite de Claude Code ; absent des questions de lancement (dossier à approuver, connexion…)
const PROMPT = /shift\+tab\s*to\s*cycle|\?\s*for\s*shortcuts/i;
const QUESTION = /enter\s*to\s*confirm/i; // bas des questions de Claude Code
const lastAt = (re, text) => { let at = -1; for (const m of text.matchAll(new RegExp(re.source, 'gi'))) at = m.index; return at; };
// ce que montre l'écran : le dernier affiché des deux l'emporte (une question suivie de l'invite a eu sa réponse)
function screen(raw) {
  const text = stripAnsi(raw), prompt = lastAt(PROMPT, text), question = lastAt(QUESTION, text);
  if (prompt < 0 && question < 0) return '';
  return question > prompt ? 'question' : 'prompt';
}

module.exports = function startwatch(ctx) {
  const { sessions, on, emit, setStatus } = ctx;
  const delay = Number(process.env.CSM_START_LOST_MS) || 60e3;
  const askDelay = Math.min(10e3, delay); // une question posée au lancement attend l'utilisateur : signalée vite
  const footerAt = new Map(); // id -> dernier relevé de la barre d'état : elle ne tourne qu'une fois l'invite affichée
  on('quota', s => footerAt.set(s.id, Date.now()));
  const asking = new Map(); // id -> lancement (spawnAt) dont la question est signalée
  on('removed', s => { footerAt.delete(s.id); asking.delete(s.id); });
  for (const ev of ['start', 'working']) on(ev, s => asking.delete(s.id)); // les hooks arrivent : ils donnent l'état

  function check(s, now = Date.now()) {
    const asked = s.status === 'attention' && asking.get(s.id) === s.spawnAt;
    if (!s.pty || !s.spawnAt || (s.status !== 'starting' && !asked) || now - s.spawnAt < askDelay) return false;
    // seulement ce que ce lancement a écrit : l'ancien terminal gardé au-dessus contient aussi une invite
    const from = Math.max(0, (s.spawnPos || 0) - (s.bufCut || 0), s.buf.length - TAIL);
    const shown = (footerAt.get(s.id) || 0) >= s.spawnAt ? 'prompt' : screen(s.buf.slice(from));
    if (shown === 'question' && !asked) {
      asking.set(s.id, s.spawnAt);
      setStatus(s, 'attention', 'question de Claude au lancement');
      return true;
    }
    if (shown !== 'prompt' || now - s.spawnAt < delay) return false;
    console.log(`${new Date().toISOString()} session « ${s.id} » : signal de démarrage perdu, déclarée prête`);
    setStatus(s, 'idle');
    emit('start', s, { source: 'resume', lost: true }); // file d'attente, premier prompt, renommage : comme le hook
    return true;
  }
  ctx.startLostCheck = check;
  setInterval(() => { for (const s of sessions.values()) check(s); }, Math.min(5e3, delay)).unref?.();
};
module.exports.screen = screen;
