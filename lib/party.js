'use strict';
// Mode party : débats entre agents Claude et Mistral Vibe (lib/party/*), branchés sur le serveur. Routes réservées à
// cette machine (jamais à distance) et refusées tant que le réglage partyMode est coupé. Claude et Vibe travaillent dans
// une copie filtrée du dossier du débat (DATA/party/<id>/files), faite au lancement et à chaque reprise, supprimée à la
// fin du débat ; Claude la lit sous la garde d'un hook PreToolUse vérifié avant le premier appel ; fil et état diffusés
// sur la WebSocket ({ t: 'party', id, entry?, state? }).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { createStore } = require('./party/store');
const { createEngine } = require('./party/engine');
const { guardSettings, prepareVibeDir, within } = require('./party/guard');
const adapters = require('./party/adapters');
const { createSetup } = require('./party/vibe-setup');
const { EXTERN, createGuard } = require('./party/extern');

const ID = '([0-9a-f]{16})';
const AIS = new Set(['claude', 'vibe', ...Object.keys(EXTERN)]);
const str = (v, n) => String(v ?? '').slice(0, n);
const IS_WIN = process.platform === 'win32';

// Shell qui lance les hooks de Claude Code : sous Windows, Git Bash (CLAUDE_CODE_GIT_BASH_PATH s'il pointe vers un
// fichier, sinon le bash.exe de Git for Windows : à côté du git.exe du PATH, puis les dossiers d'installation
// habituels) ; ailleurs, le shell par défaut (true). Aucun bash trouvé sous Windows : cmd (true), faute de mieux —
// Claude Code lui-même ne démarre pas sans Git Bash, la sonde reste alors une approximation.
// opts.platform / env / exists / which : injectables (tests).
function hookShell({ platform = process.platform, env = process.env, exists = fs.existsSync, which = gitPath } = {}) {
  if (platform !== 'win32') return true;
  const w = path.win32, cands = [env.CLAUDE_CODE_GIT_BASH_PATH];
  const git = which();
  if (git) cands.push(w.join(w.dirname(w.dirname(git)), 'bin', 'bash.exe'));
  for (const base of [env.ProgramFiles || env.PROGRAMFILES, env['ProgramFiles(x86)'], env.LOCALAPPDATA && w.join(env.LOCALAPPDATA, 'Programs')]) {
    if (base) cands.push(w.join(base, 'Git', 'bin', 'bash.exe'));
  }
  return cands.find(f => f && exists(f)) || true;
}
function gitPath() {
  try {
    const sys32 = path.join(process.env.SystemRoot || process.env.SYSTEMROOT || String.raw`C:\Windows`, 'System32');
    const out = require('child_process').execFileSync(path.join(sys32, 'where.exe'), ['git'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 5000 });
    return out.split(/\r?\n/).map(x => x.trim()).find(x => /\.exe$/i.test(x)) || null;
  } catch { return null; }
}

// Une sonde du hook de garde : la commande écrite dans les réglages, lancée par le shell des hooks de Claude
// (hookShell), avec un faux Read du chemin donné → { out (sortie du hook), code (code de sortie) }, ou null
// (lancement impossible, délai de 10 s dépassé).
function probe(command, file, shell = true) {
  return new Promise(resolve => {
    let out = '', done = false, child;
    const end = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    try { child = spawn(command, { shell, windowsHide: true, env: adapters.minimalEnv(), stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return resolve(null); }
    const timer = setTimeout(() => { try { child.kill(); } catch { } end(null); }, 10000);
    child.stdout.on('data', b => { out += b; });
    child.stdin.on('error', () => { });
    child.on('error', () => end(null));
    child.on('close', code => end({ out, code }));
    child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: file } }));
  });
}
// Essai à blanc du hook : une lecture hors du dossier doit être refusée explicitement (hook muet = lecture laissée
// passer), une lecture dans le dossier doit passer sans sortie (hook qui refuse tout = débat inutilisable).
async function smokeHook(settingsFile, outside, inside) {
  let command;
  try { command = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).hooks.PreToolUse[0].hooks[0].command; } catch { return false; }
  if (typeof command !== 'string' || !command) return false;
  const shell = IS_WIN ? hookShell() : true;
  const [out, ins] = await Promise.all([probe(command, outside, shell), probe(command, inside, shell)]);
  try { if (JSON.parse(out.out).hookSpecificOutput?.permissionDecision !== 'deny') return false; } catch { return false; }
  return !!ins && ins.code === 0 && ins.out.trim() === ''; // un hook qui plante sur la lecture interne ne compte pas
}

// pourquoi une IA est refusée (preuve d'enfermement, lib/party/extern.js)
const real = f => { try { return fs.realpathSync.native(f); } catch { return f; } };
const insideReal = (dir, f) => path.isAbsolute(f) && (within(dir, f) !== null || within(real(dir), real(f)) !== null);
const PROOF = { reglages: 'tes réglages d\'Antigravity autorisent déjà la lecture d\'autres dossiers', fuite: 'elle a pu sortir du dossier du débat', sandbox: 'son bac à sable ne marche pas sur cet ordinateur', incertain: 'essai de sécurité non concluant', appel: 'essai de sécurité impossible' };
const ORDERS = /^(?:(?:AGENTS(?:\..+)?|GEMINI|CLAUDE(?:\..+)?|copilot-instructions)\.md|\.cursorrules|\.windsurfrules)$/i;
async function dropOrders(dir) {
  const list = await fs.promises.readdir(dir, { recursive: true, withFileTypes: true });
  await Promise.all(list.filter(e => e.isFile() && ORDERS.test(e.name)).map(e => fs.promises.rm(path.join(e.parentPath || e.path, e.name), { force: true })));
}

const MAX_BYTES = 200 * 1024 * 1024, MAX_FILES = 20000;

// Préparation et appels des agents d'un débat. dataDir : DATA/party ; smoke : essai à blanc ; copyLimits, run,
// resolveBin : injectables (tests).
function createRunner({ dataDir, claudePath, sysNode = () => null, settings = () => ({}), smoke = smokeHook, copyLimits = {},
  run = adapters.run, resolveBin = adapters.resolveBin, guard: jail = createGuard({ dir: path.join(dataDir, 'ai-check'), run, minimalEnv: adapters.minimalEnv, resolve: ai => resolveBin(ai) }) }) {
  const prepared = new Map(); // id -> { dir (copie filtrée, forme realpathSync.native), guard (réglages Claude), n (prompts) }
  const aborts = new Map(); // id -> AbortController des appels en cours
  const releasing = new Map(); // id -> promesse de suppression de la copie
  const signalOf = id => {
    let ac = aborts.get(id);
    if (!ac || ac.signal.aborted) { ac = new AbortController(); aborts.set(id, ac); }
    return ac.signal;
  };
  const abortOf = id => { const ac = aborts.get(id); aborts.delete(id); try { ac?.abort(); } catch { /* déjà interrompu */ } };

  // fin du débat (fini, arrêté, en échec) : appels en cours interrompus, copie filtrée supprimée (au mieux : un fichier
  // encore ouvert par une CLI qui se termine sous Windows → nouvel essai, puis abandon ; prepare la refera)
  function release(id) {
    abortOf(id);
    prepared.delete(id);
    const files = path.join(dataDir, id, 'files');
    const p = (async () => {
      for (let i = 0; i < 3; i++) {
        try { await fs.promises.rm(files, { recursive: true, force: true }); return; } catch { await new Promise(r => setTimeout(r, 500)); }
      }
    })();
    releasing.set(id, p);
    p.finally(() => { if (releasing.get(id) === p) releasing.delete(id); }).catch(() => { }); // erreur déjà traitée par l'appelant de p
    return p;
  }
  const released = id => releasing.get(id) || Promise.resolve();
  // arrêt du serveur : tous les appels en cours interrompus (les copies restent, le débat est seulement en pause)
  function abortAll() { for (const id of [...aborts.keys()]) abortOf(id); }

  // copie filtrée du dossier, réglages de garde, essai à blanc du hook ; refaite à chaque première reprise
  async function prepare(debate) {
    prepared.delete(debate.id);
    await released(debate.id); // suppression de la copie précédente terminée avant d'en refaire une
    const base = path.join(dataDir, debate.id), files = path.join(base, 'files');
    try { await fs.promises.rm(files, { recursive: true, force: true }); } catch { /* reste d'une copie : prepareVibeDir signalera */ }
    let copy;
    try { copy = await prepareVibeDir(debate.cwd, files, { maxBytes: MAX_BYTES, maxFiles: MAX_FILES, ...copyLimits }); } catch (e) { return { ok: false, error: `copie du dossier impossible : ${e.message}` }; }
    if (!copy.ok && copy.reason !== 'trop gros') return { ok: false, error: 'dossier introuvable' };
    // dossier trop gros (tous les projets…) : le débat a lieu quand même, dans un dossier vide (dossier personnel : refusé avant, engine.js)
    const note = copy.ok ? '' : 'Débat sans les fichiers : dossier trop gros (200 Mo ou 20 000 fichiers au plus). Pour que les IA lisent un projet, relance avec son dossier.';
    let dir, guard;
    try {
      if (note) await fs.promises.mkdir(files, { recursive: true });
      dir = fs.realpathSync.native(files);
      guard = guardSettings(dir, base, { sysNode: sysNode() || null });
    } catch (e) { return { ok: false, error: `garde de lecture impossible à installer (chemin du dossier de données de Kalyxo) : ${e.message}` }; }
    if (!(await smoke(guard, path.join(base, 'debate.json'), path.join(dir, 'csm-sonde-de-garde.txt')))) return { ok: false, error: 'garde de lecture inopérante' };
    let n = 0;
    try { n = fs.readdirSync(path.join(base, 'prompts')).length; } catch { }
    // AGENTS.md et GEMINI.md du projet : consignes qu'une autre IA suivrait d'elle-même ; retirés de la copie si l'une débat
    if ((debate.agents || []).some(a => EXTERN[a.ai])) await dropOrders(dir);
    prepared.set(debate.id, { dir, guard, n, proofs: new Map() });
    return { ok: true, workdir: dir, ...(note ? { note } : {}) };
  }

  // un appel d'agent : prompt écrit dans un fichier, CLI lancée dans la copie filtrée, toujours bornée dans le temps
  async function runAgent(agent, prompt, debate) {
    const p = prepared.get(debate.id);
    if (!p) return { ok: false, error: 'exit', text: 'débat non préparé' };
    const base = path.join(dataDir, debate.id), n = ++p.n;
    const promptFile = path.join(base, 'prompts', `${n}.txt`);
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    fs.writeFileSync(promptFile, prompt);
    const bin = agent.ai === 'claude' ? resolveBin('claude', { claudePath }) : resolveBin(agent.ai);
    if (!bin) return { ok: false, error: 'absent' };
    if (EXTERN[agent.ai]) {
      if ([bin.cmd, ...bin.preArgs].some(f => insideReal(debate.cwd, f))) return { ok: false, error: 'guard', detail: 'programme rangé dans le dossier débattu' };
      // enfermement prouvé avant le premier appel du débat (Codex : à chaque débat, gratuit ; Antigravity : à chaque version)
      if (!p.proofs.has(agent.ai)) p.proofs.set(agent.ai, jail.prove(agent.ai, { force: agent.ai === 'codex' }));
      let proof = await p.proofs.get(agent.ai);
      if (proof.safe && !jail.known(agent.ai)?.safe) { // programme ou réglages changés depuis le début du débat
        p.proofs.set(agent.ai, jail.prove(agent.ai, { force: true })); proof = await p.proofs.get(agent.ai);
      }
      if (!proof.safe) return { ok: false, error: proof.reason === 'auth' || proof.reason === 'absent' ? proof.reason : 'guard', detail: PROOF[proof.reason] };
      if (prepared.get(debate.id) !== p) return { ok: false, error: 'aborted' }; // débat arrêté pendant la preuve
    }
    const timeoutS = settings().partyCallTimeoutS || 180;
    // vibeArgs retire lui-même 10 s du délai : Vibe s'arrête (export écrit) avant d'être tué
    let args;
    if (EXTERN[agent.ai]) args = EXTERN[agent.ai].args({ cwd: p.dir, model: agent.model, timeLimitS: timeoutS, settingsFile: path.join(base, 'agy', `${n}.json`) });
    else if (agent.ai === 'claude') args = adapters.claudeArgs({ model: agent.model, guardSettings: p.guard });
    else args = adapters.vibeArgs({ promptFile, cwd: p.dir, model: agent.model, timeLimitS: timeoutS, outputDir: path.join(base, 'vibe-out', String(n)) });
    return run({ ai: agent.ai, bin, args, cwd: p.dir, timeoutMs: timeoutS * 1000, env: adapters.minimalEnv(), promptFile, signal: signalOf(debate.id) });
  }
  return { prepare, runAgent, prepared, release, released, abortAll, jail };
}

module.exports = function party(ctx) {
  const { route, json, readBody, DATA } = ctx;
  const ROOT_DIR = path.join(DATA, 'party');
  const settings = () => ctx.getSettings?.() || {};
  const store = createStore(ROOT_DIR);
  const runner = createRunner({ dataDir: ROOT_DIR, claudePath: ctx.claudePath, sysNode: () => ctx.sysNode?.(), settings });
  const { prepare, runAgent, release } = runner;

  const quotaBlocked = () => (ctx.quota?.blockedUntil || 0) > Date.now();
  // synthèse d'un débat rattaché (spec 8.2, 8.4) : session vivante → file de la session, comme « Envoyer » de la
  // palette (envoyée tout de suite si elle est au repos, sinon à la fin de son tour) ; arrêtée, en veille ou
  // verrouillée → rien (bouton « Envoyer à la session » dans le débat) ; supprimée → débat détaché.
  // manual : clic sur ce bouton (accès à une session verrouillée vérifié par la route) → toujours mis dans la file,
  // la session en veille est réveillée, une session arrêtée le reçoit à son prochain démarrage.
  const deliver = (sessionId, text, { manual = false } = {}) => {
    const s = ctx.sessions?.get(sessionId);
    if (!s) return 'gone';
    if (!ctx.enqueue) return 'offline';
    if (!manual) {
      if (s.lock) return 'locked';
      if (!s.pty) return 'offline';
    }
    ctx.enqueue(s, text, { from: 'party' });
    return 'sent';
  };
  // session verrouillée : rattacher un débat ou lui envoyer du texte demande l'accès (ticket de déverrouillage)
  const lockedOut = (s, req) => !!(s && s.lock && !ctx.canAccess?.(s, req));
  const engine = createEngine({ store, runAgent, prepare, release, quotaBlocked, deliver, onEvent: ev => ctx.broadcastLocal(ev) }); // jamais aux pilotes distants
  try { ctx.on?.('removed', s => engine.detachSession(s.id)); } catch { /* serveur sans événements (tests) */ }
  try { engine.restore(); } catch (e) { console.error('party : reprise des débats', e.message); }
  // arrêt du serveur : débats en cours mis en pause, puis appels en cours interrompus (processus et enfants tués)
  ctx.partyShutdown = () => {
    try { engine.abortAll(); } catch { /* magasin illisible */ }
    runner.abortAll();
  };
  process.once('exit', ctx.partyShutdown);

  // garde commune : jamais à distance, et party mode activé
  const refused = (req, res) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' }), true;
    if (!settings().partyMode) return json(res, 409, { error: 'party mode désactivé' }), true;
    return false;
  };
  const unknown = e => e.message === 'débat inconnu' || e.message === 'agent inconnu';
  const fail = (res, e) => json(res, unknown(e) ? 404 : 400, { error: e.message });
  const pos = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
  // Nom et groupe d'un débat (spec 8.4) : texte sans caractère de contrôle ; nom de 1 à 120 caractères ; groupe comme
  // ceux des sessions (« Parent/Enfant », 120 caractères au plus, vide = sans groupe). Renvoie [valeur] ou une erreur.
  const CTRL = /[\u0000-\u001f\u007f-\u009f]/;
  function cleanName(v) {
    if (typeof v !== 'string' || CTRL.test(v)) return { error: 'nom invalide' };
    const n = v.trim();
    return n.length >= 1 && n.length <= 120 ? { value: n } : { error: 'nom invalide (1 à 120 caractères)' };
  }
  function cleanGroup(v) {
    if (v == null) return { value: '' };
    if (typeof v !== 'string' || CTRL.test(v)) return { error: 'groupe invalide' };
    const g = v.split('/').map(x => x.trim()).filter(Boolean).join('/');
    return g.length <= 120 ? { value: g } : { error: 'groupe invalide (120 caractères au plus)' };
  }
  // champs de PATCH / POST : { fields } ou { error }
  function cleanMeta(b, { partial }) {
    const out = {};
    if (b?.name !== undefined && (b.name !== '' || partial)) { const r = cleanName(b.name); if (r.error) return r; out.name = r.value; }
    if (b?.group !== undefined) { const r = cleanGroup(b.group); if (r.error) return r; out.group = r.value; }
    if (b?.sendToSession !== undefined) { if (typeof b.sendToSession !== 'boolean') return { error: 'sendToSession : booléen attendu' }; out.sendToSession = b.sendToSession; }
    return { fields: out };
  }

  function cleanAgent(a) {
    a = a && typeof a === 'object' ? a : {};
    const model = str(a.model, 60);
    return { key: /^[\w-]{1,40}$/.test(a.key || '') ? a.key : '', ai: AIS.has(a.ai) ? a.ai : str(a.ai, 20),
      role: str(a.role, 120), brief: str(a.brief, 2000), ...(/^[\w.:[\]-]+$/.test(model) && !model.startsWith('-') ? { model } : {}) };
  }

  // Activation et installation de Vibe (spec 5.7) : disponibles party mode coupé (c'est par là qu'on l'active),
  // jamais à distance. Rien n'est installé sans POST /install (clic de l'utilisateur) ; activer ne lance rien.
  const setup = createSetup({ dataDir: ROOT_DIR, claudePath: ctx.claudePath, broadcast: f => ctx.broadcastLocal(f), jail: runner.jail });
  const remote = (req, res) => (req.headers['x-csm-remote'] ? (json(res, 403, { error: 'réservé à cette machine' }), true) : false);
  const setupState = async d => ({ enabled: !!settings().partyMode, ...(await d) });

  route('GET', /^\/api\/party\/setup$/, async ({ req, res }) => {
    if (remote(req, res)) return;
    json(res, 200, await setupState(setup.detect()));
  });
  route('POST', /^\/api\/party\/setup\/install$/, async ({ req, res }) => {
    if (remote(req, res)) return;
    if (setup.installing()) return json(res, 409, { error: 'installation déjà en cours' });
    setup.install(); // progression sur la WebSocket (trames partySetup)
    json(res, 202, { started: true });
  });
  route('POST', /^\/api\/party\/setup\/check$/, async ({ req, res }) => {
    if (remote(req, res)) return;
    const ai = (await readBody(req).catch(() => null))?.ai;
    const other = typeof ai === 'string' && Object.hasOwn(EXTERN, ai);
    if (ai !== undefined && ai !== 'vibe' && !other) return json(res, 400, { error: 'IA inconnue' });
    try { json(res, 200, await setupState(other ? runner.jail.prove(ai, { force: true }).then(() => setup.detect()) : setup.check())); } catch (e) {
      if (!e.busy) throw e;
      json(res, 409, { error: 'installation en cours' });
    }
  });
  route('POST', /^\/api\/party\/setup\/enable$/, async ({ req, res }) => {
    if (remote(req, res)) return;
    const b = await readBody(req), on = b?.on === true;
    ctx.patchSettings({ partyMode: on });
    json(res, 200, { enabled: on });
  });

  route('GET', /^\/api\/party$/, async ({ req, res }) => {
    if (refused(req, res)) return;
    json(res, 200, store.list());
  });

  route('GET', new RegExp(`^/api/party/${ID}$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    try { json(res, 200, { debate: engine.get(m[1]), log: store.log(m[1]) }); } catch (e) { fail(res, e); }
  });

  route('POST', /^\/api\/party$/, async ({ req, res }) => {
    if (refused(req, res)) return;
    const b = await readBody(req), st = settings(), bb = b?.budget || {};
    const input = {
      topic: str(b?.topic, 4000), cwd: str(b?.cwd, 1000), agents: Array.isArray(b?.agents) ? b.agents.slice(0, 8).map(cleanAgent) : [],
      rounds: pos(b?.rounds) ? Math.min(10, pos(b.rounds)) : st.partyRounds || 3,
      budget: { claudeTokens: pos(bb.claudeTokens) ?? st.partyClaudeTokens ?? 60000, vibeCalls: pos(bb.vibeCalls) ?? st.partyVibeCalls ?? 30,
        vibeSeconds: pos(bb.vibeSeconds) ?? st.partyVibeSeconds ?? 600 },
    };
    const meta = cleanMeta(b, { partial: false });
    if (meta.error) return json(res, 400, { error: meta.error });
    Object.assign(input, meta.fields);
    // débat lancé depuis une session (spec 8.2) : session existante, synthèse envoyée à la fin sauf refus explicite
    if (b?.sessionId != null && b.sessionId !== '') {
      if (typeof b.sessionId !== 'string' || !ctx.sessions?.has(b.sessionId)) return json(res, 400, { error: 'session inconnue' });
      if (lockedOut(ctx.sessions.get(b.sessionId), req)) return json(res, 423, { error: 'session verrouillée' });
      input.sessionId = b.sessionId;
      input.sendToSession = b.sendToSession !== false;
    } else delete input.sendToSession;
    try { json(res, 200, engine.start(input)); } catch (e) { fail(res, e); }
  });

  // nom, groupe, envoi de la synthèse (spec 8.4) ; aucun autre champ (la session rattachée ne change pas ici)
  route('PATCH', new RegExp(`^/api/party/${ID}$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    const b = await readBody(req);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return json(res, 400, { error: 'corps invalide' });
    const extra = Object.keys(b).filter(k => !['name', 'group', 'sendToSession'].includes(k));
    if (extra.length) return json(res, 400, { error: `champ non modifiable : ${extra.join(', ')}` });
    const meta = cleanMeta(b, { partial: true });
    if (meta.error) return json(res, 400, { error: meta.error });
    if (!Object.keys(meta.fields).length) return json(res, 400, { error: 'rien à modifier' });
    try { json(res, 200, engine.patch(m[1], meta.fields)); } catch (e) { fail(res, e); }
  });

  // suppression du débat et de son fil (la synthèse déjà envoyée reste dans la session)
  route('DELETE', new RegExp(`^/api/party/${ID}$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    try { engine.remove(m[1]); json(res, 200, { ok: true }); } catch (e) { fail(res, e); }
  });

  // « Envoyer à la session » : synthèse gardée (session arrêtée ou en veille à la fin du débat)
  route('POST', new RegExp(`^/api/party/${ID}/send$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    try {
      const sid = engine.get(m[1]).sessionId;
      if (sid && lockedOut(ctx.sessions?.get(sid), req)) return json(res, 423, { error: 'session verrouillée' });
    } catch (e) { return fail(res, e); }
    try { json(res, 200, engine.sendSynthesis(m[1])); } catch (e) { json(res, unknown(e) ? 404 : 409, { error: e.message }); }
  });

  route('POST', new RegExp(`^/api/party/${ID}/say$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    const b = await readBody(req);
    try { json(res, 200, engine.say(m[1], str(b?.text, 8000))); } catch (e) { fail(res, e); }
  });

  const ACTIONS = { pause: 'pause', resume: 'resume', stop: 'stop', more: 'moreRound' };
  route('POST', new RegExp(`^/api/party/${ID}/(pause|resume|stop|more)$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    try { json(res, 200, engine[ACTIONS[m[2]]](m[1])); } catch (e) { json(res, unknown(e) ? 404 : 409, { error: e.message }); }
  });

  route('DELETE', new RegExp(`^/api/party/${ID}/agents/([\\w-]{1,40})$`), async ({ req, res, m }) => {
    if (refused(req, res)) return;
    try { json(res, 200, engine.removeAgent(m[1], m[2])); } catch (e) { fail(res, e); }
  });
};
module.exports.createRunner = createRunner;
module.exports.smokeHook = smokeHook;
module.exports.hookShell = hookShell;
