'use strict';
// Verrouillage d'une session par mot de passe.
// Appliqué côté serveur : une session verrouillée n'envoie ni sortie ni relecture aux fenêtres non
// déverrouillées, refuse leur saisie et ses routes sensibles (git, export, file d'attente…).
// Le déverrouillage est propre à une connexion WebSocket (une fenêtre) et délivre un « ticket »
// à joindre aux requêtes HTTP de cette fenêtre (en-tête X-CSM-Unlock : id:ticket,id:ticket).
// Limite assumée : c'est un écran de confidentialité de l'application ; les transcripts de Claude Code
// (~/.claude/projects) restent des fichiers en clair sur le disque.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const hash = (password, salt) => crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 32, { N: 16384, r: 8, p: 1 }).toString('hex');
function makeLock(password, hint) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: hash(password, salt), hint: String(hint || '').slice(0, 120) };
}
function check(lock, password) {
  if (!lock || typeof password !== 'string') return false;
  const a = Buffer.from(hash(password, lock.salt), 'hex'), b = Buffer.from(lock.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = function (ctx) {
  const { route, json, readBody, sessions, publicView, persist, persistHooks, broadcast, DATA } = ctx;
  const tickets = new Map();  // sessionId -> Map(ticket -> ws)
  const fails = new Map();    // sessionId -> { n, until }

  const isLocked = s => !!(s && s.lock);
  // Essai de mot de passe, limité par session quel que soit le chemin (WebSocket ou HTTP) :
  // 5 échecs, puis attente croissante (15 s, 30 s… 5 min). Évite aussi de bloquer le serveur avec scrypt.
  function attempt(s, password) {
    const f = fails.get(s.id) || { n: 0, until: 0 };
    if (Date.now() < f.until) return { ok: false, error: `Trop d'essais : réessaie dans ${Math.ceil((f.until - Date.now()) / 1000)} s`, code: 429 };
    if (!check(s.lock, password)) {
      f.n++; if (f.n >= 5) f.until = Date.now() + Math.min(300, 15 * 2 ** (f.n - 5)) * 1000;
      fails.set(s.id, f);
      return { ok: false, error: 'Mot de passe incorrect', code: 403 };
    }
    fails.delete(s.id);
    return { ok: true };
  }
  function ticketsOf(req) {
    const out = new Map();
    for (const part of String(req.headers['x-csm-unlock'] || '').split(',')) {
      const [id, tk] = part.trim().split(':');
      if (id && tk) out.set(id, tk);
    }
    return out;
  }
  const hasTicket = (s, tk) => !!tk && !!tickets.get(s.id)?.has(tk);
  // Une requête HTTP peut-elle agir sur cette session ?
  ctx.canAccess = (s, req) => !isLocked(s) || hasTicket(s, ticketsOf(req).get(s.id));
  // Une connexion WebSocket peut-elle voir / piloter cette session ?
  ctx.wsCan = (s, ws) => !isLocked(s) || [...(tickets.get(s.id)?.values() || [])].includes(ws);
  ctx.lockedByConversation = claudeId => [...sessions.values()].find(s => isLocked(s) && s.claudeSessionId === claudeId);

  // Conversations verrouillées (mémoire IA, revue sécurité S-03) : une session change de conversation (/clear, reprise
  // d'une autre) ; toutes celles qu'elle a eues restent masquées tant qu'elle est verrouillée, et même après son retrait
  // (fermée, supprimée) : seul le déverrouillage (retrait du verrou) les rend. Gardé dans conversations-verrouillees.json
  // (hist : id de session → identifiants Claude vus ; locked : identifiant Claude → id de la session verrouillée), relu
  // au chargement du module, avant le premier tour de synchro. Mis à jour après chaque écriture de sessions.json.
  const LCF = DATA ? path.join(DATA, 'conversations-verrouillees.json') : '';
  const LC = { hist: {}, locked: {} };
  try { const r = JSON.parse(fs.readFileSync(LCF, 'utf8')); if (r && typeof r === 'object') { Object.assign(LC.hist, r.hist || {}); Object.assign(LC.locked, r.locked || {}); } } catch { }
  const saveLC = () => {
    if (!LCF || ctx.isWiping?.()) return;
    try { fs.writeFileSync(LCF + '.tmp', JSON.stringify(LC), { mode: 0o600 }); fs.renameSync(LCF + '.tmp', LCF); } catch (e) { console.error('conversations verrouillées :', e.message); }
  };
  function trackConversations() {
    let changed = false;
    for (const s of sessions.values()) {
      const h = Array.isArray(LC.hist[s.id]) ? LC.hist[s.id] : (LC.hist[s.id] = []);
      if (s.claudeSessionId && !h.includes(s.claudeSessionId)) { h.push(String(s.claudeSessionId)); if (h.length > 500) h.splice(0, h.length - 500); changed = true; }
      if (isLocked(s)) { for (const c of h) if (LC.locked[c] !== s.id) { LC.locked[c] = s.id; changed = true; } }
      else for (const [c, sid] of Object.entries(LC.locked)) if (sid === s.id) { delete LC.locked[c]; changed = true; }
    }
    if (changed) saveLC();
  }
  trackConversations();
  persistHooks?.unshift(trackConversations); // avant les autres (lib/sync : retrait du serveur de la mémoire centrale)
  ctx.conversationLocked = claudeId => !!ctx.lockedByConversation(claudeId) || Object.prototype.hasOwnProperty.call(LC.locked, String(claudeId));

  function revoke(s, ws) {
    const m = tickets.get(s.id); if (!m) return;
    for (const [tk, w] of m) if (!ws || w === ws) { m.delete(tk); try { w.send(JSON.stringify({ t: 'relocked', id: s.id })); } catch { } }
  }
  ctx.onWsClose = ws => { for (const m of tickets.values()) for (const [tk, w] of m) if (w === ws) m.delete(tk); };

  // Messages WebSocket : { t:'unlock', id, password } / { t:'lock', id }
  ctx.onWsMessage = (ws, m) => {
    const s = sessions.get(m.id);
    if (!s || !isLocked(s)) return false;
    if (m.t === 'unlock') {
      const reply = o => ws.send(JSON.stringify({ t: 'unlock-result', id: s.id, ...o }));
      const a = attempt(s, m.password);
      if (!a.ok) { reply({ ok: false, error: a.error }); return true; }
      // verrou de groupe : un seul mot de passe déverrouille toutes les sessions du groupe dans cette fenêtre
      const all = s.lock.group ? [...sessions.values()].filter(x => x.lock?.group && x.lock.hash === s.lock.hash) : [s];
      const out = {};
      for (const x of all) {
        const tk = crypto.randomBytes(18).toString('hex');
        if (!tickets.has(x.id)) tickets.set(x.id, new Map());
        tickets.get(x.id).set(tk, ws);
        out[x.id] = tk;
      }
      reply({ ok: true, ticket: out[s.id], tickets: out });
      for (const x of all) if (x.buf) ws.send(JSON.stringify({ t: 'replay', id: x.id, d: x.buf }));
      return true;
    }
    if (m.t === 'lock') { revoke(s, ws); return true; }
    return false;
  };

  // Définir / changer le mot de passe (si déjà verrouillée : ancien mot de passe ou fenêtre déverrouillée).
  route('POST', /^\/api\/sessions\/(\w+)\/lock$/, async ({ req, res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const { password, current, hint } = await readBody(req);
    if (typeof password !== 'string' || password.length < 4) return json(res, 400, { error: 'mot de passe trop court (4 caractères minimum)' });
    if (isLocked(s) && !ctx.canAccess(s, req)) {
      const a = attempt(s, current);
      if (!a.ok) return json(res, a.code, { error: a.code === 429 ? a.error : 'mot de passe actuel incorrect' });
    }
    const remoteWas = ctx.remoteWanted?.(s);
    s.lock = makeLock(password, hint);
    revoke(s); // toutes les fenêtres doivent redéverrouiller
    ctx.remoteLockChanged?.(s, remoteWas); // retirée de l'app Claude (Remote Control)
    persist(); broadcast({ t: 'session', s: publicView(s) });
    json(res, 200, publicView(s));
  });

  route('POST', /^\/api\/sessions\/(\w+)\/unlock-remove$/, async ({ req, res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    if (!isLocked(s)) return json(res, 200, publicView(s));
    const { password } = await readBody(req);
    const a = attempt(s, password);
    if (!a.ok) return json(res, a.code, { error: a.code === 429 ? a.error : 'mot de passe incorrect' });
    delete s.lock; tickets.delete(s.id);
    ctx.remoteLockChanged?.(s, false); // de nouveau dans l'app Claude si elle y était
    persist(); broadcast({ t: 'session', s: publicView(s) });
    json(res, 200, publicView(s));
  });
  // ---------------------------------------------------------------- verrou d'un groupe (sous-groupes compris)
  // Même verrou (sel et empreinte) posé sur chaque session du groupe, marqué du nom du groupe ; une session créée ou
  // rangée dans le groupe le reçoit ; un groupe renommé ou déplacé garde son verrou.
  const under = (g, top) => !!g && (g === top || g.startsWith(top + '/'));
  const members = g => [...sessions.values()].filter(s => under(s.group, g));
  ctx.inheritGroupLock = s => {
    if (s.lock || !s.group) return;
    const src = [...sessions.values()].find(x => x !== s && x.lock?.group && under(s.group, x.lock.group));
    if (src) { const was = ctx.remoteWanted?.(s); s.lock = { ...src.lock }; ctx.remoteLockChanged?.(s, was); }
  };
  ctx.groupMoved = (s, prev) => {
    const lg = s.lock?.group;
    if (lg && under(prev, lg)) {
      const tail = prev.slice(lg.length);
      if (s.group?.endsWith(tail) && s.group.length > tail.length) s.lock.group = s.group.slice(0, s.group.length - tail.length);
    }
    ctx.inheritGroupLock(s);
  };
  route('POST', /^\/api\/groups\/lock$/, async ({ req, res }) => {
    const { group, password, current, hint } = await readBody(req) || {};
    const g = String(group || '').trim();
    const list = members(g);
    if (!g || !list.length) return json(res, 400, { error: 'groupe vide : ajoute une session avant de le verrouiller' });
    if (typeof password !== 'string' || password.length < 4) return json(res, 400, { error: 'mot de passe trop court (4 caractères minimum)' });
    for (const s of list) {
      if (!isLocked(s) || ctx.canAccess(s, req)) continue;
      const a = attempt(s, current);
      if (!a.ok) return json(res, a.code, { error: a.code === 429 ? a.error : `mot de passe actuel incorrect (« ${s.name} »)` });
    }
    const lk = { ...makeLock(password, hint), group: g };
    for (const s of list) { const was = ctx.remoteWanted?.(s); s.lock = { ...lk }; revoke(s); ctx.remoteLockChanged?.(s, was); broadcast({ t: 'session', s: publicView(s) }); }
    persist();
    json(res, 200, { sessions: list.length });
  });
  route('POST', /^\/api\/groups\/unlock-remove$/, async ({ req, res }) => {
    const { group, password } = await readBody(req) || {};
    const list = members(String(group || '').trim()).filter(s => s.lock?.group);
    if (!list.length) return json(res, 200, { sessions: 0 });
    const a = attempt(list[0], password);
    if (!a.ok) return json(res, a.code, { error: a.code === 429 ? a.error : 'mot de passe incorrect' });
    const h = list[0].lock.hash;
    let n = 0;
    for (const s of list) if (s.lock.hash === h) { delete s.lock; tickets.delete(s.id); ctx.remoteLockChanged?.(s, false); n++; broadcast({ t: 'session', s: publicView(s) }); }
    persist();
    json(res, 200, { sessions: n });
  });

  // session supprimée : tickets et essais oubliés
  // (ses conversations verrouillées restent masquées : LC.locked garde leur liste)
  ctx.on('removed', s => { tickets.delete(s.id); fails.delete(s.id); if (LC.hist[s.id]) { delete LC.hist[s.id]; saveLC(); } });
};
module.exports.check = check;
module.exports.makeLock = makeLock;
