'use strict';
// Sessions entre elles (réglage peerMessages) : une session peut voir les autres sessions de CSM et en réveiller
// une en veille, avec un message qu'elle recevra dès qu'elle est prête. SendMessage (Claude Code) ne joint pas une
// session en veille : son claude est arrêté. Outils `sessions` et `reveiller` du serveur MCP csm-memoire
// (lib/memai/mcp.js), autorisés au jeton des hooks (server.js). Le message passe par la file d'attente : une
// session en veille est réveillée (lib/sleep.js), une session au travail le reçoit à la fin de son tour.

module.exports = function (ctx) {
  const { route, json, readBody, sessions } = ctx;
  const settings = () => ctx.getSettings?.() || {};
  const on = () => settings().peerMessages !== false;
  const state = s => (s.lock ? 'verrouillée' : s.sleeping && !s.pty ? 'en veille' : s.paused && !s.pty ? 'en pause' : !s.pty ? 'arrêtée'
    : { working: 'travaille', attention: 'attend une réponse', idle: 'prête', starting: 'démarre' }[s.status] || s.status);

  // une session par son identifiant ou son nom (exact, sinon le seul qui le contient)
  function find(key, from) {
    const k = String(key || '').trim().toLowerCase();
    if (!k) return { error: 'session à préciser (nom ou identifiant, voir l\'outil `sessions`)' };
    const list = [...sessions.values()].filter(s => s.id !== from);
    const byId = list.find(s => s.id.toLowerCase() === k);
    if (byId) return { s: byId };
    const exact = list.filter(s => String(s.name || '').toLowerCase() === k);
    if (exact.length === 1) return { s: exact[0] };
    const part = list.filter(s => String(s.name || '').toLowerCase().includes(k));
    if (exact.length > 1 || part.length > 1) return { error: `plusieurs sessions correspondent à « ${key} » : ${[...(exact.length > 1 ? exact : part)].map(s => `« ${s.name} » (${s.id})`).join(', ')}. Préciser l'identifiant.` };
    if (part.length === 1) return { s: part[0] };
    return { error: `aucune session « ${key} » (voir l'outil \`sessions\`)` };
  }

  route('GET', /^\/api\/peers$/, async ({ req, res }) => {
    if (!on()) return json(res, 403, { error: 'messages entre sessions désactivés (Réglages › Général)' });
    const from = String(req.headers['x-csm-from'] || '');
    json(res, 200, [...sessions.values()].filter(s => s.id !== from).sort((a, b) => (a.order || 0) - (b.order || 0))
      .map(s => ({ id: s.id, name: s.name, group: s.group || '', cwd: s.cwd, state: state(s), queue: s.queue?.length || 0 })));
  });

  route('POST', /^\/api\/peers\/wake$/, async ({ req, res }) => {
    if (!on()) return json(res, 403, { error: 'messages entre sessions désactivés (Réglages › Général)' });
    const b = await readBody(req);
    const from = sessions.get(String(req.headers['x-csm-from'] || ''));
    const { s, error } = find(b?.session, from?.id);
    if (error) return json(res, 404, { error });
    if (s.lock) return json(res, 423, { error: `« ${s.name} » est verrouillée par mot de passe : seul l'utilisateur peut l'ouvrir` });
    if (!s.pty && !s.sleeping) return json(res, 409, { error: `« ${s.name} » est ${state(s)} : seul l'utilisateur peut la reprendre` });
    const text = String(b?.message || '').trim().slice(0, 20000);
    const before = state(s);
    if (text) {
      // origine affichée à la session réveillée : une information, pas un ordre de l'utilisateur
      ctx.enqueue(s, `Message de la session « ${from?.name || 'une autre session'} » (via CSM) :\n${text}`);
    } else if (s.pty) {
      return json(res, 200, { session: s.name, state: before, text: `« ${s.name} » est déjà réveillée (${before}).` });
    } else ctx.wakeSession?.(s);
    json(res, 200, {
      session: s.name, state: before,
      text: before === 'en veille'
        ? `« ${s.name} » se réveille dans sa conversation${text ? ' ; ton message lui sera envoyé dès qu\'elle est prête' : ''}.`
        : `Message mis en file pour « ${s.name} » (${before}) : ${before === 'prête' ? 'envoyé maintenant' : 'envoyé à la fin de son tour'}.`,
    });
  });
};
