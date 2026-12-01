'use strict';
// Sessions entre elles (réglage peerMessages) : une session peut voir les autres sessions de CSM et en réveiller
// une en veille, avec un message qu'elle recevra dès qu'elle est prête. SendMessage (Claude Code) ne joint pas une
// session en veille : son claude est arrêté. Outils `sessions` et `reveiller` du serveur MCP csm-memoire
// (lib/memai/mcp.js), autorisés au jeton des hooks (server.js). Le message passe par la file d'attente : une
// session en veille est réveillée (lib/sleep.js), une session au travail le reçoit à la fin de son tour.
//
// Autres machines synchronisées (réglage peerMachines, 3.88) : les mêmes routes y sont appelées par le relais
// chiffré du pilotage à distance (ctx.peerCall, lib/remote/pilot.js), en accès restreint à ces deux routes
// (lib/remote/host.js). Utile pour demander à une session d'une autre machine ce qu'elle seule peut faire (clé,
// accès, réseau). Une requête venue d'une autre machine (X-CSM-Remote) n'est jamais relayée plus loin.

const os = require('os');

module.exports = function (ctx) {
  const { route, json, readBody, sessions } = ctx;
  const settings = () => ctx.getSettings?.() || {};
  const on = () => settings().peerMessages !== false;
  const machinesOn = () => on() && settings().peerMachines !== false && !!ctx.peerCall;
  const myName = () => String(settings().syncMachine || '').trim() || os.hostname();
  const state = s => (s.lock ? 'verrouillée' : s.sleeping && !s.pty ? 'en veille' : s.paused && !s.pty ? 'en pause' : !s.pty ? 'arrêtée'
    : { working: 'travaille', attention: 'attend une réponse', idle: 'prête', starting: 'démarre' }[s.status] || s.status);
  const reachable = s => !!s.pty || (s.sleeping && !s.lock); // joignable par un message (hors verrou)
  const fromRemote = req => !!req.headers['x-csm-remote'];
  const remoteName = req => { try { return decodeURIComponent(String(req.headers['x-csm-remote'] || '')).slice(0, 60); } catch { return 'autre machine'; } };

  const localList = from => [...sessions.values()].filter(s => s.id !== from).sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(s => ({ id: s.id, uid: s.syncId || '', name: s.name, group: s.group || '', cwd: s.cwd, state: state(s), queue: s.queue?.length || 0 }));

  // sessions des autres machines, en parallèle ; une machine injoignable est signalée, pas bloquante
  async function remoteLists() {
    if (!machinesOn()) return [];
    return Promise.all(ctx.peerMachines().map(async m => {
      try {
        const r = await ctx.peerCall(m.dev, 'GET', '/api/peers', undefined, 15e3);
        if (r.status !== 200 || !Array.isArray(r.data)) return { machine: m, error: r.data?.error || `réponse ${r.status}`, list: [] };
        return { machine: m, list: r.data.map(s => ({ ...s, machine: m.name, dev: m.dev })) };
      } catch (e) { return { machine: m, error: e.message, list: [] }; }
    }));
  }

  // une session par son identifiant ou son nom (exact, sinon le seul qui le contient)
  function pick(list, key) {
    const k = String(key || '').trim().toLowerCase();
    if (!k) return { error: 'session à préciser (nom ou identifiant, voir l\'outil `sessions`)' };
    const byId = list.find(s => s.id.toLowerCase() === k);
    if (byId) return { s: byId };
    const exact = list.filter(s => String(s.name || '').toLowerCase() === k);
    if (exact.length === 1) return { s: exact[0] };
    const part = list.filter(s => String(s.name || '').toLowerCase().includes(k));
    const many = exact.length > 1 ? exact : part.length > 1 ? part : null;
    if (many) return { error: `plusieurs sessions correspondent à « ${key} » : ${many.map(s => `« ${s.name} »${s.machine ? ` sur ${s.machine}` : ''} (${s.id})`).join(', ')}. Préciser l'identifiant${many.some(s => s.machine) ? ' ou la machine' : ''}.` };
    if (part.length === 1) return { s: part[0] };
    return { error: `aucune session « ${key} » (voir l'outil \`sessions\`)` };
  }
  const sameMachine = (want, name) => String(want || '').trim().toLowerCase() === String(name || '').trim().toLowerCase();

  route('GET', /^\/api\/peers$/, async ({ req, res }) => {
    if (!on() || (fromRemote(req) && settings().peerMachines === false)) return json(res, 403, { error: 'messages entre sessions désactivés (Réglages › Général)' });
    const from = String(req.headers['x-csm-from'] || '');
    const local = localList(from);
    if (fromRemote(req)) return json(res, 200, local); // jamais relayé plus loin
    const remote = await remoteLists();
    // copie arrêtée ici d'une session qui tourne sur une autre machine (synchro) : seule celle de là-bas est listée
    const live = new Set(remote.flatMap(r => r.list).filter(s => s.uid && s.state !== 'arrêtée').map(s => s.uid));
    const here = local.filter(s => !(s.uid && live.has(s.uid) && s.state === 'arrêtée')).map(s => ({ ...s, machine: myName(), here: true }));
    json(res, 200, [...here, ...remote.flatMap(r => r.list.filter(s => !s.uid || s.uid !== sessions.get(from)?.syncId))]
      .concat(remote.filter(r => r.error).map(r => ({ machine: r.machine.name, unreachable: r.error }))));
  });

  route('POST', /^\/api\/peers\/wake$/, async ({ req, res }) => {
    if (!on() || (fromRemote(req) && settings().peerMachines === false)) return json(res, 403, { error: 'messages entre sessions désactivés (Réglages › Général)' });
    const b = await readBody(req) || {};
    const from = sessions.get(String(req.headers['x-csm-from'] || ''));
    const text = String(b.message || '').trim().slice(0, 20000);
    // origine affichée à la session réveillée : une information, pas un ordre de l'utilisateur
    const origin = fromRemote(req)
      ? `la session « ${String(b.from || 'une autre session').slice(0, 80)} » de la machine ${remoteName(req)}`
      : `la session « ${from?.name || 'une autre session'} »`;

    // autre machine demandée, ou session introuvable / arrêtée ici : cherchée sur les autres machines
    const wantMachine = String(b.machine || '').trim();
    const elsewhere = wantMachine && !sameMachine(wantMachine, myName());
    const found = elsewhere ? { error: '' } : pick([...sessions.values()].filter(s => s.id !== from?.id), b.session);
    const local = found.s ? sessions.get(found.s.id) : null;
    if (!fromRemote(req) && (elsewhere || !local || (!reachable(local) && !local.lock && machinesOn()))) {
      const remote = await remoteLists();
      const cands = remote.filter(r => !elsewhere || sameMachine(wantMachine, r.machine.name)).flatMap(r => r.list);
      if (elsewhere && !remote.some(r => sameMachine(wantMachine, r.machine.name))) {
        return json(res, 404, { error: `machine « ${wantMachine} » inconnue ou fermée aux sessions des autres machines` });
      }
      const down = remote.filter(r => r.error && (!elsewhere || sameMachine(wantMachine, r.machine.name)));
      const r = pick(cands, b.session);
      if (r.s) {
        try {
          const out = await ctx.peerCall(r.s.dev, 'POST', '/api/peers/wake', { session: r.s.id, message: text, from: from?.name || '' }, 30e3);
          return json(res, out.status, out.data);
        } catch (e) { return json(res, 502, { error: `${r.s.machine} : ${e.message}` }); }
      }
      if (elsewhere || !local) {
        const why = r.error + (down.length ? ` (injoignable : ${down.map(d => `${d.machine.name}, ${d.error}`).join(' ; ')})` : '');
        return json(res, r.error.startsWith('plusieurs') ? 409 : 404, { error: why });
      }
    }
    if (found.error) return json(res, 404, { error: found.error });
    const s = local;
    if (s.lock) return json(res, 423, { error: `« ${s.name} » est verrouillée par mot de passe : seul l'utilisateur peut l'ouvrir` });
    if (!s.pty && !s.sleeping) return json(res, 409, { error: `« ${s.name} » est ${state(s)} : seul l'utilisateur peut la reprendre` });
    const before = state(s);
    const where = fromRemote(req) ? ` sur ${myName()}` : '';
    if (text) ctx.enqueue(s, `Message de ${origin} (via CSM) :\n${text}`);
    else if (s.pty) return json(res, 200, { session: s.name, state: before, text: `« ${s.name} »${where} est déjà réveillée (${before}).` });
    else ctx.wakeSession?.(s);
    json(res, 200, {
      session: s.name, state: before,
      text: before === 'en veille'
        ? `« ${s.name} »${where} se réveille dans sa conversation${text ? ' ; ton message lui sera envoyé dès qu\'elle est prête' : ''}.`
        : `Message mis en file pour « ${s.name} »${where} (${before}) : ${before === 'prête' ? 'envoyé maintenant' : 'envoyé à la fin de son tour'}.`,
    });
  });
};
