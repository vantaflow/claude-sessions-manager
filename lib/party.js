'use strict';
// Mode party : débats entre agents Claude et Mistral Vibe (lib/party/*), branchés sur le serveur. Routes réservées à
// cette machine (jamais à distance) et refusées tant que le réglage partyMode est coupé. Chaque débat travaille dans
// une copie filtrée de son dossier (DATA/party/<id>/files), lue par Claude sous la garde d'un hook PreToolUse vérifié
// avant le premier appel ; fil et état diffusés sur la WebSocket ({ t: 'party', id, entry?, state? }).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { createStore } = require('./party/store');
const { createEngine } = require('./party/engine');
const { guardSettings, prepareVibeDir } = require('./party/guard');
const adapters = require('./party/adapters');

const ID = '([0-9a-f]{16})';
const AIS = new Set(['claude', 'vibe']);
const str = (v, n) => String(v ?? '').slice(0, n);

// Essai à blanc du hook de garde : la commande écrite dans les réglages, lancée par un shell comme le fait Claude,
// avec une lecture hors du dossier ; seul un refus explicite compte (hook muet = lecture laissée passer).
function smokeHook(settingsFile, outside) {
  let command;
  try { command = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).hooks.PreToolUse[0].hooks[0].command; } catch { return Promise.resolve(false); }
  return new Promise(resolve => {
    let out = '', done = false;
    const end = ok => { if (!done) { done = true; clearTimeout(timer); resolve(ok); } };
    let child;
    try { child = spawn(command, { shell: true, windowsHide: true, env: adapters.minimalEnv(), stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return resolve(false); }
    const timer = setTimeout(() => { try { child.kill(); } catch { } end(false); }, 10000);
    child.stdout.on('data', b => { out += b; });
    child.stdin.on('error', () => { });
    child.on('error', () => end(false));
    child.on('close', () => {
      try { end(JSON.parse(out).hookSpecificOutput?.permissionDecision === 'deny'); } catch { end(false); }
    });
    child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: outside } }));
  });
}

module.exports = function party(ctx) {
  const { route, json, readBody, DATA } = ctx;
  const ROOT_DIR = path.join(DATA, 'party');
  const settings = () => ctx.getSettings?.() || {};
  const store = createStore(ROOT_DIR);
  const prepared = new Map(); // id -> { dir (copie filtrée, forme realpathSync.native), guard (réglages Claude), n (prompts) }

  // copie filtrée du dossier, réglages de garde, essai à blanc du hook ; refaite à chaque première reprise
  async function prepare(debate) {
    const base = path.join(ROOT_DIR, debate.id), files = path.join(base, 'files');
    try { fs.rmSync(files, { recursive: true, force: true }); } catch { /* reste d'une copie : prepareVibeDir signalera */ }
    let copy;
    try { copy = prepareVibeDir(debate.cwd, files); } catch (e) { return { ok: false, error: `copie du dossier impossible : ${e.message}` }; }
    if (!copy.ok) return { ok: false, error: copy.reason === 'trop gros' ? 'dossier trop gros' : 'dossier introuvable' };
    let dir, guard;
    try {
      dir = fs.realpathSync.native(files);
      guard = guardSettings(dir, base, { sysNode: ctx.sysNode?.() || null });
    } catch (e) { return { ok: false, error: `garde de lecture impossible à installer (chemin du dossier de données de CSM) : ${e.message}` }; }
    if (!(await smokeHook(guard, path.join(base, 'debate.json')))) return { ok: false, error: 'garde de lecture inopérante' };
    let n = 0;
    try { n = fs.readdirSync(path.join(base, 'prompts')).length; } catch { }
    prepared.set(debate.id, { dir, guard, n });
    return { ok: true, workdir: dir };
  }

  // un appel d'agent : prompt écrit dans un fichier, CLI lancée dans la copie filtrée, toujours bornée dans le temps
  async function runAgent(agent, prompt, debate) {
    const p = prepared.get(debate.id);
    if (!p) return { ok: false, error: 'exit', text: 'débat non préparé' };
    const base = path.join(ROOT_DIR, debate.id), n = ++p.n;
    const promptFile = path.join(base, 'prompts', `${n}.txt`);
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    fs.writeFileSync(promptFile, prompt);
    const bin = agent.ai === 'claude' ? adapters.resolveBin('claude', { claudePath: ctx.claudePath }) : adapters.resolveBin('vibe');
    if (!bin) return { ok: false, error: 'absent' };
    const timeoutS = settings().partyCallTimeoutS || 180;
    // vibeArgs retire lui-même 10 s du délai : Vibe s'arrête (export écrit) avant d'être tué
    const args = agent.ai === 'claude' ? adapters.claudeArgs({ model: agent.model, guardSettings: p.guard })
      : adapters.vibeArgs({ promptFile, cwd: p.dir, model: agent.model, timeLimitS: timeoutS, outputDir: path.join(base, 'vibe-out', String(n)) });
    return adapters.run({ ai: agent.ai, bin, args, cwd: p.dir, timeoutMs: timeoutS * 1000, env: adapters.minimalEnv(), promptFile });
  }

  const quotaBlocked = () => (ctx.quota?.blockedUntil || 0) > Date.now();
  const engine = createEngine({ store, runAgent, prepare, quotaBlocked, onEvent: ev => ctx.broadcast(ev) });
  try { engine.restore(); } catch (e) { console.error('party : reprise des débats', e.message); }
  // arrêt du serveur : débats en cours mis en pause (adapters.run n'a pas de signal d'arrêt : les appels en cours
  // restent bornés par leur délai, processus et enfants tués à l'échéance)
  ctx.partyShutdown = () => { try { engine.abortAll(); } catch { /* magasin illisible */ } };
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

  function cleanAgent(a) {
    a = a && typeof a === 'object' ? a : {};
    const model = str(a.model, 60);
    return { key: /^[\w-]{1,40}$/.test(a.key || '') ? a.key : '', ai: AIS.has(a.ai) ? a.ai : str(a.ai, 20),
      role: str(a.role, 120), brief: str(a.brief, 2000), ...(/^[\w.:[\]-]+$/.test(model) && !model.startsWith('-') ? { model } : {}) };
  }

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
    try { json(res, 200, engine.start(input)); } catch (e) { fail(res, e); }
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
