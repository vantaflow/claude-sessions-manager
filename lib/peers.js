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
//
// Équivalent (3.89) : une session synchronisée existe sur chaque machine (même syncId). Écrire à une autre machine
// sans nommer de session vise l'équivalent de la session qui écrit : c'est lui qui fait le travail là-bas. Sa copie
// y est souvent arrêtée (la session tourne ici) : l'équivalent est alors relancé dans sa conversation, sauf en pause
// ou verrouillé (réservé à l'utilisateur). Le message reçu dit comment répondre (nom et machine d'origine).

const os = require('os');
const USER_HEAD = 'Demande de l’utilisateur depuis la machine'; // en-tête posée par CSM seul (saisie directe)

module.exports = function (ctx) {
  const { route, json, readBody, sessions } = ctx;
  const settings = () => ctx.getSettings?.() || {};
  const on = () => settings().peerMessages !== false;
  const machinesOn = () => on() && settings().peerMachines !== false && !!ctx.peerCall;
  const myName = () => String(settings().syncMachine || '').trim() || os.hostname();
  const state = s => (s.lock ? 'verrouillée' : s.sleeping && !s.pty ? 'en veille' : s.paused && !s.pty ? 'en pause' : !s.pty ? 'arrêtée'
    : { working: 'travaille', attention: 'attend une réponse', idle: 'prête', starting: 'démarre' }[s.status] || s.status);
  const reachable = s => !!s.pty || (s.sleeping && !s.lock); // joignable par un message (hors verrou)
  // requête rejouée par le relais : server.js a déjà vérifié sa clé (REMOTE_KEY), une session ne peut pas la poser
  const fromRemote = req => !!req.headers['x-csm-remote'] && req.headers['x-csm-remote-key'] === ctx.REMOTE_KEY;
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
    if (!on() || (fromRemote(req) && settings().peerMachines === false)) return json(res, 403, { error: 'messages entre sessions désactivés (Réglages › Sessions)' });
    const from = String(req.headers['x-csm-from'] || '');
    const local = localList(from);
    if (fromRemote(req)) return json(res, 200, local); // jamais relayé plus loin
    const remote = await remoteLists();
    // copie arrêtée ici d'une session qui tourne sur une autre machine (synchro) : seule celle de là-bas est listée
    const live = new Set(remote.flatMap(r => r.list).filter(s => s.uid && s.state !== 'arrêtée').map(s => s.uid));
    const here = local.filter(s => !(s.uid && live.has(s.uid) && s.state === 'arrêtée')).map(s => ({ ...s, machine: myName(), here: true }));
    const mine = sessions.get(from)?.syncId;
    json(res, 200, [...here, ...remote.flatMap(r => r.list.map(s => (mine && s.uid === mine ? { ...s, equivalent: true } : s)))]
      .concat(remote.filter(r => r.error).map(r => ({ machine: r.machine.name, unreachable: r.error }))));
  });

  // saisie directe vers une autre machine (« >>MACHINE[/session] texte » dans la palette, public/palette.js) : seulement
  // depuis la fenêtre de CSM (jeton de l'app, jamais celui des hooks donné aux sessions : server.js), jamais relayée
  route('POST', /^\/api\/peers\/user$/, async ({ req, res }) => {
    if (fromRemote(req)) return json(res, 403, { error: 'réservé à la fenêtre de cette machine' });
    if (!machinesOn()) return json(res, 403, { error: 'sessions des autres machines désactivées (Réglages › Sessions)' });
    const b = await readBody(req) || {};
    const text = String(b.message || '').trim().slice(0, 20000);
    if (!text) return json(res, 400, { error: 'message vide' });
    const m = ctx.peerMachines().find(x => sameMachine(String(b.machine || ''), x.name));
    if (!m) return json(res, 404, { error: `machine « ${String(b.machine || '').slice(0, 60)} » inconnue ou fermée aux sessions des autres machines` });
    const from = sessions.get(String(b.from || ''));
    const target = String(b.session || '').trim();
    if (!target && !from?.syncId) return json(res, 400, { error: 'session active non synchronisée : préciser la session (>>MACHINE/session texte)' });
    try {
      const out = await ctx.peerCall(m.dev, 'POST', '/api/peers/wake', { session: target, message: text, from: from?.name || '', fromUid: target ? '' : from.syncId, user: true }, 30e3);
      return json(res, out.status, { ...out.data, machine: m.name });
    } catch (e) { return json(res, 502, { error: `${m.name} : ${e.message}` }); }
  });

  route('POST', /^\/api\/peers\/wake$/, async ({ req, res }) => {
    if (!on() || (fromRemote(req) && settings().peerMachines === false)) return json(res, 403, { error: 'messages entre sessions désactivés (Réglages › Sessions)' });
    const b = await readBody(req) || {};
    const from = sessions.get(String(req.headers['x-csm-from'] || ''));
    const text = String(b.message || '').trim().slice(0, 20000);
    // origine affichée à la session réveillée : une information, pas un ordre de l'utilisateur
    // saisie directe de l'utilisateur depuis une autre machine de son espace (route /api/peers/user de cette autre
    // machine, jeton de l'app seulement) : remise comme s'il l'avait tapée ici ; jamais posée par une session
    const userDirect = fromRemote(req) && b.user === true && settings().peerUserInput !== false;
    const origin = fromRemote(req)
      ? `la session « ${String(b.from || 'une autre session').slice(0, 80)} » de la machine ${remoteName(req)} (pour lui répondre : outil reveiller, session « ${String(b.from || '').slice(0, 80)} », machine ${remoteName(req)})`
      : `la session « ${from?.name || 'une autre session'} »`;
    // équivalent sur cette machine de la session qui écrit d'une autre machine (même syncId)
    const fromUid = fromRemote(req) ? String(b.fromUid || '') : '';
    const twin = fromUid ? [...sessions.values()].find(s => s.syncId === fromUid) : null;

    // autre machine demandée, ou session introuvable / arrêtée ici : cherchée sur les autres machines
    const wantMachine = String(b.machine || '').trim();
    const elsewhere = wantMachine && !sameMachine(wantMachine, myName());
    const noTarget = !String(b.session || '').trim();
    // autre machine sans session nommée : l'équivalent de celle qui écrit (résolu par la machine qui reçoit)
    if (!fromRemote(req) && elsewhere && noTarget) {
      if (!machinesOn()) return json(res, 403, { error: 'sessions des autres machines désactivées (Réglages › Sessions)' });
      const m = ctx.peerMachines().find(x => sameMachine(wantMachine, x.name));
      if (!m) return json(res, 404, { error: `machine « ${wantMachine} » inconnue ou fermée aux sessions des autres machines` });
      if (!from?.syncId) return json(res, 404, { error: 'cette session n’est pas synchronisée : préciser la session à joindre (voir `sessions`)' });
      try {
        const out = await ctx.peerCall(m.dev, 'POST', '/api/peers/wake', { session: '', message: text, from: from.name || '', fromUid: from.syncId }, 30e3);
        return json(res, out.status, out.data);
      } catch (e) { return json(res, 502, { error: `${m.name} : ${e.message}` }); }
    }
    if (fromRemote(req) && noTarget && !twin) return json(res, 404, { error: `pas d’équivalent de « ${String(b.from || 'cette session').slice(0, 80)} » sur ${myName()} : préciser la session à joindre (voir \`sessions\`)` });
    const found = elsewhere ? { error: '' } : fromRemote(req) && noTarget ? { s: twin } : pick([...sessions.values()].filter(s => s.id !== from?.id), b.session);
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
          const out = await ctx.peerCall(r.s.dev, 'POST', '/api/peers/wake', { session: r.s.id, message: text, from: from?.name || '', fromUid: from?.syncId || '' }, 30e3);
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
    // session arrêtée : relancée dans sa conversation à la demande d'une autre session (une session qui a besoin
    // d'une autre la réveille) ; la pause et le verrou restent à l'utilisateur. Copie d'une session ouverte sur une
    // autre machine : jamais relancée ici (deux Claude sur la même conversation)
    const openElsewhere = s.liveOn && !sameMachine(s.liveOn, myName());
    const relaunch = !s.pty && !s.sleeping && !s.paused && !openElsewhere;
    if (!s.pty && !s.sleeping && !relaunch) {
      return json(res, 409, { error: openElsewhere ? `« ${s.name} » est ouverte sur ${s.liveOn} : préciser machine « ${s.liveOn} »` : `« ${s.name} » est ${state(s)} : seul l'utilisateur peut la reprendre` });
    }
    const before = state(s);
    const where = fromRemote(req) ? ` sur ${myName()}` : '';
    if (text) ctx.enqueue(s, userDirect ? `${USER_HEAD} ${remoteName(req)} (saisie directe dans CSM) :\n${text}` : `Message de ${origin} (via CSM) :\n${text}`);
    else if (s.pty) return json(res, 200, { session: s.name, state: before, text: `« ${s.name} »${where} est déjà réveillée (${before}).` });
    else ctx.wakeSession?.(s);
    if (relaunch && !s.pty) ctx.restartSession(s).catch(e => console.error('[peers] relance', s.name, e.message));
    json(res, 200, {
      session: s.name, state: before,
      text: relaunch ? `« ${s.name} »${where}${twin === s ? ' (ton équivalent)' : ''} était arrêtée : elle reprend sa conversation${text ? ' ; ton message lui sera envoyé dès qu’elle est prête' : ''}.`
        : before === 'en veille'
        ? `« ${s.name} »${where} se réveille dans sa conversation${text ? ' ; ton message lui sera envoyé dès qu\'elle est prête' : ''}.`
        : `Message mis en file pour « ${s.name} »${where} (${before}) : ${before === 'prête' ? 'envoyé maintenant' : 'envoyé à la fin de son tour'}.`,
    });
  });
};
