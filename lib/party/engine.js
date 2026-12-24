'use strict';
// Mode party : orchestrateur d'un débat (tours, ordre de parole, messages de l'utilisateur, synthèse, budget, arrêts,
// reprise). Moteur pur : les appels aux CLI (runAgent), la préparation du dossier (prepare), l'horloge et le hasard
// sont injectés. Seul l'orchestrateur écrit le fil : une réponse d'agent devient toujours une entrée « agent » (ou
// « synthesis »), jamais « user » ni « system », quel que soit son texte.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { buildPrompt } = require('./prompt');

const IS_WIN = process.platform === 'win32';
const norm = p => (IS_WIN ? p.toLowerCase() : p);
const { EXTERN } = require('./extern');
const AI_LABEL = { claude: 'Claude', vibe: 'Mistral', ...Object.fromEntries(Object.entries(EXTERN).map(([k, x]) => [k, x.label])) };
const SYNTH_ORDER = ['vibe', 'codex', 'agy', 'claude']; // à égalité, la synthèse va à la première de la liste
const REASON = { absent: 'CLI absente', auth: 'non connectée', timeout: 'délai dépassé', exit: 'erreur de la CLI', guard: 'enfermement non prouvé sur cette machine' };
const OUT = new Set(['absent', 'auth', 'guard']); // ne répondra pas de tout le débat
// objection nommée : une simple citation « #n » ne compte pas
const OBJECTION = /\b(je conteste|I (?:dispute|challenge|object to))\s+#\d+/i;
const REPEAT = 0.9; // Jaccard sur les mots, avec la réponse précédente du même agent
const NO_GAIN = 2; // tours de critique de suite sans objection → arrêt « sans apport »
const SYNTH_KEY = 'synthese';

const label = a => `${a.role || a.key} (${AI_LABEL[a.ai] || a.ai})`;
const rotate = o => (o.length ? [o[o.length - 1], ...o.slice(0, -1)] : []); // le dernier d'un tour parle le premier au suivant
const words = t => new Set(String(t || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
function jaccard(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}
function turnsFor(rounds) {
  const n = Math.max(1, Math.trunc(rounds) || 0);
  return n === 1 ? ['propose'] : ['propose', ...Array(n - 2).fill('critique'), 'final'];
}
function shuffle(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Dossier de travail sensible : dossier personnel, un de ses parents (donc la racine d'un disque), ~/.ssh et dessous,
// chemin réseau (aucun accès disque tenté), ou dossier introuvable. Renvoie la raison du refus, ou null.
function sensitiveCwd(cwd, home = os.homedir()) {
  if (typeof cwd !== 'string' || !cwd.trim() || cwd.includes('\0')) return 'dossier manquant';
  if (/^[\\/]{2}/.test(cwd)) return 'dossier réseau refusé';
  const real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const p = real(path.resolve(cwd)), h = real(path.resolve(home));
  try { if (!fs.statSync(p).isDirectory()) return 'dossier introuvable'; } catch { return 'dossier introuvable'; }
  const inside = (root, x) => { const rel = path.relative(norm(root), norm(x)); return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel)); };
  if (path.dirname(p) === p) return 'dossier interdit : racine d\'un disque';
  if (inside(p, h)) return 'dossier interdit : dossier personnel ou un de ses parents';
  if (inside(path.join(h, '.ssh'), p)) return 'dossier interdit : ~/.ssh';
  return null;
}

// deliver(sessionId, texte) : envoi de la synthèse à la session rattachée → 'sent' (mis dans la file de la session),
// 'offline' (session arrêtée ou en veille : rien d'envoyé) ou 'gone' (session supprimée : le débat est détaché).
// release(id) : appelé quand un débat se termine (fin, arrêt, échec) : appels en cours interrompus, copie filtrée retirée
// (refaite par prepare à la reprise suivante).
function createEngine({ store, runAgent, now = Date.now, quotaBlocked = () => false, onEvent = () => {},
  prepare = async () => ({ ok: true }), release = () => {}, random = Math.random, maxChars = 24000, home = os.homedir(), deliver = () => 'gone' }) {
  const live = new Map(); // id -> { d (définition), s (état), loop (promesse de la boucle), prepared }
  const emit = ev => { try { onEvent({ t: 'party', ...ev }); } catch { /* un abonné en erreur n'arrête pas le débat */ } };

  // État complété (state.json absent ou d'une version antérieure) : champs manquants, budget consommé recalculé du fil
  function normalize(d, s, log) {
    const st = { ...s };
    if (!Array.isArray(st.turns)) {
      st.turns = turnsFor(d.rounds);
      st.round = log.reduce((m, e) => (e.type === 'agent' ? Math.max(m, e.round || 0) : m), 0);
      st.queue = []; // tour en cours considéré comme fini : rien n'est rejoué sans clic
    }
    const keys = d.agents.map(a => a.key);
    if (!Array.isArray(st.base)) st.base = keys.slice();
    if (!Array.isArray(st.order) || (st.order.length && !Array.isArray(st.order[0]))) st.order = [];
    if (typeof st.nonce !== 'string' || !/^[0-9a-f]{16}$/.test(st.nonce)) st.nonce = crypto.randomBytes(8).toString('hex');
    st.queue = Array.isArray(st.queue) ? st.queue : [];
    st.out = st.out || {}; st.removed = st.removed || []; st.skipNext = st.skipNext || [];
    st.flat = st.flat || 0; st.step = st.step || 'round';
    const u = st.used || {};
    if (!u.claudeTokens && !u.vibeCalls && !u.vibeMs && !u.others) {
      st.used = { claudeTokens: 0, vibeCalls: 0, vibeMs: 0 };
      for (const e of log) if (e.call) account(st, e.ai, e);
    }
    return st;
  }

  function load(id) {
    if (live.has(id)) return live.get(id);
    const g = store.get(id);
    if (!g) throw new Error('débat inconnu');
    const { state, ...d } = g;
    const rt = { d, s: normalize(d, state, store.log(id)), loop: null, prepared: false };
    live.set(id, rt);
    return rt;
  }

  const view = rt => ({ ...rt.d, state: rt.s });
  function save(rt) { if (rt.removed) return; store.saveState(rt.d.id, rt.s); emit({ id: rt.d.id, state: rt.s }); }
  function add(rt, entry) {
    const e = store.append(rt.d.id, { round: rt.s.round, ...entry, at: now() });
    emit({ id: rt.d.id, entry: e });
    return e;
  }
  const system = (rt, text, extra = {}) => add(rt, { ...extra, type: 'system', text });
  function finish(rt, reason, text) {
    rt.s.phase = 'done'; rt.s.stopReason = reason; rt.s.queue = []; rt.s.endedAt = Date.now(); // liste : reste « En cours » un moment après la fin
    rt.prepared = false; // copie retirée : préparée de nouveau si le débat repart (un tour de plus)
    if (text) system(rt, text);
    save(rt);
    try { release(rt.d.id); } catch { /* nettoyage au mieux */ }
  }
  function pauseWith(rt, text, reason = null) {
    rt.s.phase = 'paused'; rt.s.pauseReason = reason;
    if (text) system(rt, text);
    save(rt);
  }

  // budget consommé : Claude en jetons d'entrée (écriture du cache comprise) + de sortie (hors cache relu), chaque autre IA en
  // appels et en durée, avec le même plafond pour chacune (vibeCalls, vibeSeconds : noms d'origine)
  function account(s, ai, r) {
    if (ai === 'claude') s.used.claudeTokens += (r.tokensIn || 0) + (r.tokensOut || 0);
    else if (ai === 'vibe') { s.used.vibeCalls += 1; s.used.vibeMs += r.ms || 0; } else {
      const o = (s.used.others = s.used.others || {}), x = (o[ai] = o[ai] || { calls: 0, ms: 0 });
      x.calls += 1; x.ms += r.ms || 0;
    }
  }
  function overBudget(rt) {
    const b = rt.d.budget || {}, u = rt.s.used, fams = new Set(rt.d.agents.map(a => a.ai));
    return (fams.has('claude') && b.claudeTokens != null && u.claudeTokens >= b.claudeTokens)
      || (fams.has('vibe') && b.vibeCalls != null && u.vibeCalls >= b.vibeCalls)
      || (fams.has('vibe') && b.vibeSeconds != null && u.vibeMs >= b.vibeSeconds * 1000)
      || [...fams].some(f => { const x = EXTERN[f] && u.others?.[f]; return x && ((b.vibeCalls != null && x.calls >= b.vibeCalls) || (b.vibeSeconds != null && x.ms >= b.vibeSeconds * 1000)); });
  }
  // avant tout appel : budget (arrêt définitif), quota Claude de CSM (pause)
  function gate(rt, ais) {
    if (overBudget(rt)) { finish(rt, 'budget', 'budget du débat atteint : aucun nouvel appel, débat arrêté'); return false; }
    if (ais.includes('claude') && quotaBlocked()) { pauseWith(rt, 'quota Claude atteint : débat en pause', 'quota'); return false; }
    return true;
  }

  async function safeRun(agent, prompt, rt) {
    try {
      const r = await runAgent(agent, prompt, view(rt));
      return r && typeof r === 'object' ? r : { ok: false, error: 'exit', text: '' };
    } catch (e) { return { ok: false, error: 'exit', text: '', detail: e && e.message }; }
  }
  // Réponse arrivée après l'arrêt du débat, ou appel interrompu (arrêt du serveur) : ignorée, ni entrée ni budget ;
  // l'agent reste dans la file (rejoué à la reprise d'un débat en pause).
  const late = (rt, r) => rt.s.phase === 'done' || r.error === 'aborted';
  // un appel compté au budget ; délai dépassé : un nouvel essai si le budget le permet
  async function call(rt, agent, prompt) {
    let r = await safeRun(agent, prompt, rt);
    if (late(rt, r)) return { ...r, ignored: true };
    if (!['absent', 'guard'].includes(r.error)) account(rt.s, agent.ai, r);
    if (!r.ok && r.error === 'timeout') {
      // pause, arrêt, budget ou quota entre-temps : pas de nouvel essai, l'appel est reporté (agent gardé dans la file)
      if (rt.s.phase !== 'running' || !gate(rt, [agent.ai])) return { ...r, interrupted: true };
      system(rt, `${label(agent)} : délai dépassé, nouvel essai`, { call: true, ai: agent.ai, agent: agent.key, ms: r.ms || 0, tokensIn: r.tokensIn || 0, tokensOut: r.tokensOut || 0 });
      r = await safeRun(agent, prompt, rt);
      if (late(rt, r)) return { ...r, ignored: true };
      account(rt.s, agent.ai, r);
    }
    return r;
  }
  const costOf = r => ({ tokensIn: r.tokensIn || 0, tokensOut: r.tokensOut || 0, cacheRead: r.cacheRead || 0, cost: r.cost || 0, ms: r.ms || 0, ...(r.web ? { web: true } : {}) });
  function failed(rt, agent, r, who = label(agent)) {
    const reason = REASON[r.error] || 'erreur', detail = r.detail ? ` — ${String(r.detail).slice(0, 200)}` : '';
    system(rt, `${who} indisponible : ${reason}${detail}`, { call: !['absent', 'guard'].includes(r.error), ai: agent.ai, agent: agent.key, error: r.error || 'exit', ...costOf(r) });
  }

  // un tour d'un agent : prompt construit depuis le fil au moment de l'appel (messages de l'utilisateur compris)
  async function speak(rt, agent, turn) {
    const { s, d } = rt, round = s.round;
    let entries = store.log(d.id);
    if (turn === 'propose') entries = entries.filter(e => !(e.type === 'agent' && e.round === 1)); // sans voir les autres
    const prompt = buildPrompt({ debate: d, agent, entries, turn, nonce: s.nonce, maxChars });
    const r = await call(rt, agent, prompt);
    if (r.ignored) return;
    if (r.ok) {
      const text = String(r.text == null ? '' : r.text);
      const prev = [...store.log(d.id)].reverse().find(e => e.type === 'agent' && e.agent === agent.key);
      const e = add(rt, { round, type: 'agent', turn, agent: agent.key, ai: agent.ai, role: agent.role, text, call: true, ...costOf(r), ...(OBJECTION.test(text) ? { objection: true } : {}) });
      if (prev && jaccard(prev.text, text) >= REPEAT) {
        system(rt, `${label(agent)} : répétition de #${prev.n} (#${e.n}), agent sauté au tour suivant`, { agent: agent.key });
        if (!s.skipNext.includes(agent.key)) s.skipNext.push(agent.key);
      }
    } else if (r.interrupted) {
      system(rt, `${label(agent)} : délai dépassé, appel reporté`, { call: true, ai: agent.ai, agent: agent.key, ...costOf(r) });
      return save(rt);
    } else {
      failed(rt, agent, r);
      if ((OUT.has(r.error) || r.error === 'timeout') && !s.out[agent.key]) s.out[agent.key] = r.error;
    }
    s.queue = s.queue.filter(k => k !== agent.key);
    save(rt);
  }

  // passage au tour suivant (ou à la synthèse) : bilan du tour de critique fini, ordre décalé, file d'appels
  function nextRound(rt) {
    const { s, d } = rt, r = s.round;
    if (r > 0 && s.turns[r - 1] === 'critique') {
      const said = store.log(d.id).filter(e => e.type === 'agent' && e.round === r);
      // tour vide (tous sautés ou indisponibles) : ni apport ni absence d'apport, le compteur ne bouge pas
      if (said.length) s.flat = said.some(e => OBJECTION.test(e.text || '')) ? 0 : s.flat + 1;
      if (s.flat >= NO_GAIN) {
        s.step = 'synthesis'; s.stopReason = 'sans apport';
        system(rt, 'deux tours de critique de suite sans objection : débat arrêté « sans apport », synthèse');
        return save(rt);
      }
    }
    if (r >= s.turns.length) { s.step = 'synthesis'; s.stopReason = s.stopReason || 'tours'; return save(rt); }
    const active = d.agents.map(a => a.key).filter(k => !s.out[k] && !s.removed.includes(k));
    if (!active.length) return finish(rt, 'aucun agent', 'plus aucun agent disponible : débat arrêté');
    s.round = r + 1;
    const order = s.round <= 2 ? s.base.slice() : rotate(s.order[s.round - 2] || s.base);
    s.order[s.round - 1] = order;
    s.queue = order.filter(k => active.includes(k) && !s.skipNext.includes(k));
    s.skipNext = [];
    save(rt);
  }

  // synthèse : nouvel appel sans rôle, famille la moins représentée parmi les agents disponibles (égalité : vibe) ;
  // agents retirés ou sans CLI utilisable (absent/auth) ignorés : leur famille n'a peut-être aucune CLI
  async function synthesize(rt) {
    const { s, d } = rt, count = {};
    const avail = d.agents.filter(a => !s.removed.includes(a.key) && !OUT.has(s.out[a.key]));
    for (const a of avail) count[a.ai] = (count[a.ai] || 0) + 1;
    const fam = Object.keys(count).sort((x, y) => count[x] - count[y] || SYNTH_ORDER.indexOf(x) - SYNTH_ORDER.indexOf(y))[0];
    if (!fam) { s.step = 'end'; return finish(rt, s.stopReason || 'tours', 'aucune IA disponible pour la synthèse : débat terminé sans synthèse'); }
    // familles des débatteurs : celles qui ont parlé (à défaut, celles des agents disponibles)
    const spoke = new Set(store.log(d.id).filter(e => e.type === 'agent').map(e => e.ai));
    const fams = [...(spoke.size ? spoke : new Set(avail.map(a => a.ai)))];
    if (!gate(rt, [fam])) return;
    const base = avail.find(a => a.ai === fam) || {};
    const agent = { ...base, key: SYNTH_KEY, ai: fam, role: 'synthèse neutre (n\'a pas débattu)', brief: '' };
    const prompt = buildPrompt({ debate: d, agent, entries: store.log(d.id), turn: 'synthesis', nonce: s.nonce, maxChars });
    const r = await call(rt, agent, prompt);
    if (r.ignored) return; // débat arrêté pendant la synthèse, ou appel interrompu (refaite à la reprise)
    if (r.ok) {
      const warning = fams.length === 1 && fams[0] === fam ? 'même famille que les débatteurs' : undefined;
      let text = String(r.text == null ? '' : r.text);
      if (warning) text = `Avertissement : synthèse rédigée par une IA de la ${warning}.\n\n${text}`;
      const e = add(rt, { type: 'synthesis', agent: SYNTH_KEY, ai: fam, text, call: true, ...costOf(r), ...(warning ? { warning } : {}), ...(/ALERTE CONSENSUS MOU/i.test(text) ? { consensusMou: true } : {}) });
      if (rt.d.sessionId && rt.d.sendToSession) deliverSynth(rt, e, false);
    } else failed(rt, agent, r, `Synthèse (${AI_LABEL[fam] || fam})`);
    // synthèse faite (ou échouée) : débat terminé, même s'il a été mis en pause pendant l'appel (pas de seconde synthèse)
    s.step = 'end';
    if (s.phase !== 'done') finish(rt, s.stopReason || 'tours'); else save(rt);
  }

  // ---------------------------------------------------------------- débat rattaché à une session (spec 8.2, 8.4)
  const META = ['name', 'group', 'sessionId', 'sendToSession'];
  const metaOf = d => Object.fromEntries(META.map(k => [k, d[k] ?? (k === 'sessionId' ? null : k === 'sendToSession' ? false : '')]));
  function setMeta(rt, patch) {
    rt.d = { ...rt.d, ...store.updateDef(rt.d.id, patch) };
    delete rt.d.state;
    emit({ id: rt.d.id, meta: metaOf(rt.d) });
  }
  // session supprimée : débat libre, plus rien à envoyer
  function detach(rt) {
    setMeta(rt, { sessionId: null });
    if (rt.s.pendingSend) { rt.s.pendingSend = null; save(rt); }
  }
  // message de la file de la session : 20 000 caractères au plus (lib/queue.js), synthèse tronquée sinon
  const MAX_MSG = 20000, CUT = '\n\n(synthèse tronquée, texte complet dans le débat)';
  const synthMessage = (d, e) => {
    const topic = String(d.topic || '').replace(/\s+/g, ' ').trim();
    const head = `[Party mode] Synthèse du débat « ${topic.length > 200 ? `${topic.slice(0, 200)}…` : topic} » (pour information) :\n`;
    const body = String(e.text || '');
    return head.length + body.length <= MAX_MSG ? head + body : head + body.slice(0, MAX_MSG - head.length - CUT.length) + CUT;
  };
  // Une synthèse envoyée une seule fois (sentN, enregistré avant l'envoi : un arrêt brutal ne la renvoie pas).
  // Envoi automatique : session arrêtée, en veille ou verrouillée → gardée (pendingSend), bouton « Envoyer à la
  // session » ; supprimée → débat détaché. manual : clic sur ce bouton (deliver force l'envoi : file de la session,
  // réveillée si besoin), erreur expliquée si l'envoi reste impossible.
  function deliverSynth(rt, e, manual) {
    const { d, s } = rt;
    if (s.sentN === e.n) { if (manual) throw new Error('synthèse déjà envoyée à la session'); return; }
    const prev = s.sentN;
    s.sentN = e.n;
    save(rt);
    let r;
    try { r = deliver(d.sessionId, synthMessage(d, e), { manual: !!manual }); } catch { r = 'offline'; }
    if (r === 'sent') {
      s.pendingSend = null;
      system(rt, 'synthèse envoyée à la session');
      save(rt);
      return;
    }
    s.sentN = prev;
    if (r === 'gone') {
      system(rt, 'session supprimée : synthèse non envoyée');
      s.pendingSend = null;
      detach(rt);
      save(rt);
      if (manual) throw new Error('session introuvable : le débat n\'est plus rattaché');
      return;
    }
    if (manual) { save(rt); throw new Error(r === 'locked' ? 'session verrouillée' : 'session arrêtée ou en veille : relance-la, puis réessaie'); }
    s.pendingSend = e.n;
    system(rt, r === 'locked' ? 'session verrouillée : synthèse non envoyée (bouton « Envoyer à la session »)'
      : 'session arrêtée ou en veille : synthèse non envoyée (bouton « Envoyer à la session »)');
    save(rt);
  }

  async function loop(rt) {
    const { s } = rt;
    if (!rt.prepared) {
      let r;
      try { r = await prepare(view(rt)); } catch (e) { r = { ok: false, error: e && e.message }; }
      if (s.phase !== 'running') { // arrêté pendant la préparation : la copie faite entre-temps est retirée aussi
        if (s.phase === 'done') try { release(rt.d.id); } catch { /* nettoyage au mieux */ }
        return;
      }
      if (!r || !r.ok) return finish(rt, 'preparation', `préparation du débat impossible : ${(r && r.error) || 'erreur inconnue'}`);
      rt.prepared = true;
      if (r.note) { system(rt, r.note); save(rt); }
    }
    while (s.phase === 'running') {
      if (s.step === 'synthesis') { await synthesize(rt); continue; }
      if (s.step === 'end') { finish(rt, s.stopReason || 'tours'); break; }
      if (!s.queue.length) { nextRound(rt); continue; }
      const turn = s.turns[s.round - 1];
      const agentOf = k => rt.d.agents.find(a => a.key === k);
      if (turn === 'propose') { // tour 1 : tous en parallèle
        s.queue = s.queue.filter(agentOf); // clé orpheline : retirée, la file progresse toujours
        const agents = s.queue.map(agentOf);
        if (!agents.length) continue;
        if (!gate(rt, agents.map(a => a.ai))) break;
        await Promise.all(agents.map(a => speak(rt, a, turn)));
      } else { // tours suivants : en série, dans l'ordre du tour
        const a = agentOf(s.queue[0]);
        if (!a) { s.queue.shift(); continue; }
        if (!gate(rt, [a.ai])) break;
        await speak(rt, a, turn);
      }
    }
  }

  function drive(rt) {
    if (rt.loop) return rt.loop;
    rt.loop = (async () => {
      try { await loop(rt); } catch (e) {
        try { finish(rt, 'erreur', `erreur de l'orchestrateur : ${e && e.message}`); } catch { /* magasin illisible */ }
      } finally {
        rt.loop = null;
        if (rt.s.phase === 'running') drive(rt); // reprise demandée pendant la sortie de la boucle
      }
    })();
    return rt.loop;
  }

  function start(input) {
    const agents = (input && input.agents) || [];
    if (!agents.length) throw new Error('débat sans agent');
    const keys = new Set();
    for (const a of agents) {
      if (!a || typeof a.key !== 'string' || !a.key || a.key === SYNTH_KEY || keys.has(a.key)) throw new Error('agent invalide ou en double');
      if (!AI_LABEL[a.ai]) throw new Error(`IA inconnue pour l'agent ${a.key}`);
      keys.add(a.key);
    }
    if (typeof input.topic !== 'string' || !input.topic.trim()) throw new Error('sujet manquant');
    const bad = sensitiveCwd(input.cwd, home);
    if (bad) throw new Error(bad);
    const rounds = Number.isInteger(input.rounds) && input.rounds > 0 ? input.rounds : 3;
    const created = store.create({ ...input, rounds });
    const { state, ...d } = created;
    const s = normalize(d, { ...state, turns: turnsFor(rounds), round: 0, queue: [], base: shuffle(agents.map(a => a.key), random), order: [] }, []);
    s.phase = 'running'; s.stopReason = null;
    const rt = { d, s, loop: null, prepared: false };
    live.set(d.id, rt);
    save(rt);
    drive(rt);
    return view(rt);
  }

  function say(id, text) {
    const rt = load(id);
    if (typeof text !== 'string' || !text.trim()) throw new Error('message vide');
    return add(rt, { type: 'user', text }); // lu par chaque agent à partir de son prochain appel
  }
  function pause(id) {
    const rt = load(id);
    if (rt.s.phase === 'running') pauseWith(rt, 'débat mis en pause par l\'utilisateur', 'utilisateur');
    return view(rt);
  }
  function resume(id) {
    const rt = load(id);
    if (rt.s.phase === 'paused') { rt.s.phase = 'running'; rt.s.pauseReason = null; system(rt, 'débat repris'); save(rt); drive(rt); }
    return view(rt);
  }
  function stop(id) {
    const rt = load(id);
    if (rt.s.phase !== 'done') finish(rt, 'utilisateur', 'débat arrêté par l\'utilisateur');
    return view(rt);
  }
  // un tour de critique de plus, puis une nouvelle synthèse
  // débat terminé seulement (rien ne change sinon) ; après un arrêt anticipé, les tours prévus non joués sont abandonnés
  function moreRound(id) {
    const rt = load(id), { s } = rt;
    if (s.phase !== 'done' || rt.loop) throw new Error('débat non terminé : un tour de plus impossible');
    s.turns = s.turns.slice(0, s.round).concat('critique');
    s.phase = 'running'; s.step = 'round'; s.stopReason = null; s.flat = 0; s.queue = [];
    system(rt, 'un tour de plus demandé par l\'utilisateur');
    save(rt); drive(rt);
    return view(rt);
  }
  function removeAgent(id, key) {
    const rt = load(id), { s, d } = rt;
    const a = d.agents.find(x => x.key === key);
    if (!a) throw new Error('agent inconnu');
    if (!s.removed.includes(key)) {
      s.removed.push(key); s.queue = s.queue.filter(k => k !== key);
      system(rt, `${label(a)} retiré du débat par l'utilisateur`, { agent: key });
      save(rt);
    }
    return view(rt);
  }

  // démarrage du serveur : tout débat « running » passe en pause, rien ne repart sans clic
  function restore() {
    for (const item of store.list()) {
      if (item.phase !== 'running') continue;
      try {
        const rt = load(item.id);
        if (rt.s.phase !== 'running' || rt.loop) continue;
        pauseWith(rt, 'reprise après redémarrage : en pause', 'redemarrage');
      } catch { /* débat illisible : ignoré */ }
    }
  }
  // arrêt du serveur : les débats en cours passent en pause (les processus sont arrêtés par l'appelant)
  function abortAll() {
    for (const rt of live.values()) if (rt.s.phase === 'running') pauseWith(rt, 'arrêt du serveur : en pause', 'arret');
  }
  // attente de la fin de la boucle d'un débat (tests, arrêt propre)
  async function settled(id) {
    const rt = live.get(id);
    let loop = rt?.loop; // la boucle du débat peut être relancée (reprise) : on attend jusqu'à ce qu'il n'y en ait plus
    while (loop) { await loop; loop = live.get(id)?.loop; }
  }
  const get = id => view(load(id));

  // champs déjà validés par l'appelant (route PATCH) : nom, groupe, envoi de la synthèse
  function patch(id, fields) {
    const rt = load(id), p = {};
    for (const k of ['name', 'group', 'sendToSession']) if (k in fields) p[k] = fields[k];
    if (Object.keys(p).length) setMeta(rt, p);
    return view(rt);
  }
  // envoi manuel de la dernière synthèse à la session rattachée
  function sendSynthesis(id) {
    const rt = load(id);
    if (!rt.d.sessionId) throw new Error('débat rattaché à aucune session');
    const e = [...store.log(id)].reverse().find(x => x.type === 'synthesis');
    if (!e) throw new Error('aucune synthèse à envoyer');
    deliverSynth(rt, e, true);
    return view(rt);
  }
  function detachSession(sessionId) {
    if (!sessionId) return;
    for (const item of store.list()) {
      if (item.sessionId !== sessionId) continue;
      try { detach(load(item.id)); } catch { /* débat illisible : ignoré */ }
    }
  }
  // suppression : appels arrêtés, débat et fil effacés
  function remove(id) {
    const rt = load(id);
    if (rt.s.phase !== 'done') { rt.s.phase = 'done'; rt.s.stopReason = 'utilisateur'; rt.s.queue = []; }
    rt.removed = true; // boucle encore en attente d'un appel : sa réponse est ignorée (phase « done »), plus rien n'est écrit
    try { release(id); } catch { /* nettoyage au mieux */ }
    live.delete(id);
    store.remove(id);
    emit({ id, deleted: true });
  }

  return { start, say, pause, resume, stop, moreRound, removeAgent, restore, abortAll, settled, get, patch, sendSynthesis, detachSession, remove };
}

module.exports = { createEngine, sensitiveCwd, jaccard, OBJECTION };
