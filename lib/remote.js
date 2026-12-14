'use strict';
// Accès depuis l'app Claude (téléphone) / claude.ai/code : fonction Remote Control de Claude Code (#28).
// Claude Code s'en charge entièrement (connexion sortante HTTPS via Anthropic, aucun port ouvert) :
// ici on la demande au lancement (--remote-control "<nom>") ou on la bascule dans une session ouverte
// (/remote-control). Nécessite un abonnement claude.ai (Pro, Max, Team, Enterprise), pas une clé API.
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = function (ctx) {
  const { route, json, readBody, sessions, publicView, persist, broadcast } = ctx;

  // Arguments ajoutés au lancement d'une session (lu par spawnSession).
  // Remote Control pour toutes les sessions (réglage remoteAll, activé par défaut depuis 3.77) : seulement avec un
  // compte claude.ai connecté (Remote Control n'existe pas avec une clé API). Sert aussi aux messages entre
  // sessions de machines différentes : Claude Code ne joint une session d'une autre machine que par Remote Control.
  const claudeAiAccount = () => {
    try { return !!JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json'), 'utf8')).oauthAccount?.accountUuid; } catch { return false; }
  };
  // session verrouillée par mot de passe (lib/lock.js) : jamais ouverte à l'app Claude, sinon claude.ai la montre
  const wanted = s => !s.lock && !!(s.remote || (ctx.getSettings?.().remoteAll && s.remote !== false));
  ctx.remoteArgs = s => {
    const all = ctx.getSettings?.().remoteAll && s.remote !== false && claudeAiAccount();
    if (s.lock || !(s.remote || all)) return [];
    // nom commençant par « - » : lu par Claude Code comme une option (session qui s'arrête aussitôt)
    return ['--remote-control', String(s.name || '').replace(/^[\s-]+/, '').slice(0, 60).trim() || 'csm'];
  };

  // bascule Remote Control dans une session ouverte, sans la relancer (la conversation continue)
  const toggle = s => {
    s.pty.write('\x1b[200~/remote-control\x1b[201~');
    setTimeout(() => { if (s.pty) s.pty.write('\r'); }, 150);
  };
  // verrou posé ou retiré (lib/lock.js) : état de Remote Control aligné ; « was » = état avant le changement
  ctx.remoteLockChanged = (s, was) => {
    const now = wanted(s);
    if (s.pty && now !== was) toggle(s);
  };
  ctx.remoteWanted = wanted;
  route('POST', /^\/api\/sessions\/(\w+)\/remote$/, async ({ req, res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const { on } = await readBody(req);
    const was = wanted(s);
    s.remote = !!on;
    persist(); broadcast({ t: 'session', s: publicView(s) });
    if (s.pty && wanted(s) !== was) toggle(s); // verrouillée : reste fermée à l'app Claude
    json(res, 200, publicView(s));
  });
};
