'use strict';
// Mode party : activation et installation de Mistral Vibe (spec 5.7). Détection de Claude et de Vibe (chemin complet,
// même hors du PATH du serveur ; version), installation seulement au clic de l'utilisateur (route POST
// /api/party/setup/install) : uv par son installeur officiel s'il manque, puis `uv tool install mistral-vibe`, journal
// diffusé ({ t: 'partySetup', step, line?, error?, command? }) ; vérification de la connexion par un vrai appel gratuit
// et borné (prompt « ping », --max-price 0, 30 s), hors du budget de tout débat.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const adapters = require('./adapters');
const { psEnv } = require('../psenv');
const { EXTERN } = require('./extern');

const UV_UNIX = 'curl -LsSf https://astral.sh/uv/install.sh | sh';
const UV_WIN = 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"';
const STEP_MS = 10 * 60 * 1000; // délai par étape d'installation (téléchargement lent)
const CHECK_S = 30; // délai de l'appel de vérification
const SYS32 = path.join(process.env.SystemRoot || process.env.SYSTEMROOT || String.raw`C:\Windows`, 'System32');
// variables utiles aux installeurs en plus de l'environnement minimal (profil du shell, dossiers XDG, réglages de uv)
const INSTALL_KEEP = /^(SHELL|USER|USERNAME|LOGNAME|XDG_[A-Z_]+|UV_[A-Z_]+|CARGO_HOME|PROGRAMDATA|PSMODULEPATH)$/i;

// commande à copier pour installer soi-même (échec de l'installation) ; uv : chemin de uv s'il est déjà installé.
// Windows : syntaxe PowerShell (terminal par défaut).
function copyCommand({ platform = process.platform, uv = null } = {}) {
  const win = platform === 'win32';
  if (uv) return win ? `& "${uv}" tool install mistral-vibe` : `"${uv}" tool install mistral-vibe`;
  return win ? `${UV_WIN}\n& "$env:USERPROFILE\\.local\\bin\\uv.exe" tool install mistral-vibe`
    : `${UV_UNIX} && ~/.local/bin/uv tool install mistral-vibe`;
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g; // NOSONAR codes de contrôle ANSI à retirer de la sortie de l'installeur : voulus

// deps : dataDir (DATA/party), claudePath, broadcast (trames partySetup), env, platform ; which / uvBinDir / findUv /
// run : injectables (tests). Surcharge de test : env.CSM_PARTY_INSTALL_CMD remplace les commandes d'installation
// (lancée avec l'étape, uv ou vibe, en dernier argument).
function createSetup(deps = {}) {
  const env = deps.env || process.env, platform = deps.platform || process.platform, win = platform === 'win32';
  const broadcast = deps.broadcast || (() => {});
  const binOpts = { env, platform, ...(deps.which ? { which: deps.which } : {}), ...(deps.uvBinDir ? { uvBinDir: deps.uvBinDir } : {}) };
  const findUv = deps.findUv || (() => adapters.findUv({ env, platform, ...(deps.which ? { which: deps.which } : {}) }));
  const run = deps.run || adapters.run;
  const checkDir = path.join(deps.dataDir || '.', 'setup-check');
  const versions = new Map(); // commande → version lue (une seule fois par chemin)
  // dernier résultat de vérification, pour ce chemin de Vibe ; reason : erreur de l'appel (auth, timeout, exit, absent)
  let connected = null, reason = null, connectedFor = null;
  let gen = 0; // incrémenté à chaque oubli : une vérification commencée avant ne réécrit pas son résultat
  const forget = () => { gen++; versions.clear(); connected = null; reason = null; connectedFor = null; };
  let installing = null, checking = null;

  const vibeBin = () => adapters.resolveBin('vibe', binOpts);
  const key = b => JSON.stringify([b.cmd, ...b.preArgs]);

  function version(b, more = {}) {
    const k = key(b);
    if (versions.has(k)) return Promise.resolve(versions.get(k));
    return new Promise(resolve => {
      try { // exécutable illisible (ENOEXEC) : levé tout de suite
        execFile(b.cmd, [...b.preArgs, '--version'], { env: { ...adapters.minimalEnv(env), ...more }, timeout: 10000, windowsHide: true }, (err, out) => {
          const v = err ? null : (String(out).match(/\d{1,6}\.\d{1,6}(?:\.\d{1,6})?/) || [null])[0];
          if (v) versions.set(k, v); // échec (Vibe en cours d'installation) : relu la prochaine fois
          resolve(v);
        });
      } catch { resolve(null); }
    });
  }

  async function detect() {
    const b = vibeBin();
    if (b && connectedFor !== key(b)) { connected = null; reason = null; connectedFor = null; }
    return {
      claude: { ok: !!adapters.resolveBin('claude', { env, platform, claudePath: deps.claudePath }) },
      vibe: { installed: !!b, path: b ? b.cmd : null, version: b ? await version(b) : null, connected: b ? connected : null,
        reason: b ? reason : null, uv: !!findUv() },
      others: await Promise.all(Object.entries(EXTERN).map(async ([ai, x]) => {
        const e = adapters.resolveBin(ai, binOpts), p = e && deps.jail?.known(ai);
        return { ai, label: x.label, vendor: x.vendor, installed: !!e, version: e ? await version(e, x.env) : null, safe: p ? p.safe : null, reason: p && !p.safe ? p.reason : null };
      })),
    };
  }

  // vrai appel de Vibe (prompt « ping »), gratuit et borné ; jamais compté dans le budget d'un débat
  async function verify() {
    const b = vibeBin(), g = gen;
    if (!b) return detect();
    const out = path.join(checkDir, 'out'), work = path.join(checkDir, 'work'), promptFile = path.join(checkDir, 'ping.txt');
    try { fs.rmSync(out, { recursive: true, force: true }); } catch { }
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(promptFile, 'ping');
    const args = adapters.vibeArgs({ promptFile, cwd: work, timeLimitS: CHECK_S, maxTurns: 1, outputDir: out });
    const r = await run({ ai: 'vibe', bin: b, args, cwd: work, timeoutMs: CHECK_S * 1000, env: adapters.minimalEnv(env) });
    if (g === gen) { connected = !!r.ok; reason = r.ok ? null : r.error || 'exit'; connectedFor = key(b); }
    return detect();
  }
  // refusée pendant une installation (Vibe en cours de remplacement) : erreur busy, 409 côté route
  const check = () => {
    if (installing) return Promise.reject(Object.assign(new Error('installation en cours'), { busy: true }));
    return (checking = checking || verify().finally(() => { checking = null; }));
  };

  const send = (step, o = {}) => broadcast({ t: 'partySetup', step, ...o });
  function installEnv() {
    const e = adapters.minimalEnv(env);
    for (const [k, v] of Object.entries(env)) if (v != null && INSTALL_KEEP.test(k)) e[k] = v;
    return e;
  }
  // une étape : processus lancé sans shell (sauf l'installeur officiel de uv, qui est une ligne de shell), lignes de
  // stdout et stderr diffusées sans codes de couleur → { ok, last (dernière ligne), code }
  function step(name, cmd, args) {
    send(name);
    return new Promise(resolve => {
      let child, timer = null, done = false, last = '';
      const end = r => { if (!done) { done = true; clearTimeout(timer); resolve({ ...r, last }); } };
      try {
        child = spawn(cmd, args, { cwd: env.HOME || env.USERPROFILE || undefined, env: psEnv(installEnv()), windowsHide: true, detached: !win, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) { return end({ ok: false, code: e.code || e.message }); }
      timer = setTimeout(() => { adapters.killTree(child); end({ ok: false, code: 'délai dépassé' }); }, STEP_MS);
      const reader = () => {
        let buf = '';
        const flush = s => { const line = s.replace(ANSI, '').trim().slice(0, 500); if (line) { last = line; send(name, { line }); } };
        return { data: b => { buf += b; const parts = buf.split(/\r\n|\r|\n/); buf = parts.pop(); parts.forEach(flush); }, end: () => { flush(buf); buf = ''; } };
      };
      const o = reader(), e = reader();
      child.stdout.setEncoding('utf8').on('data', o.data);
      child.stderr.setEncoding('utf8').on('data', e.data);
      child.on('error', err => end({ ok: false, code: err.code || err.message }));
      child.on('close', code => { o.end(); e.end(); end({ ok: code === 0, code }); });
    });
  }

  async function doInstall() {
    const override = env.CSM_PARTY_INSTALL_CMD ? adapters.splitBin(env.CSM_PARTY_INSTALL_CMD) : null;
    // surcharge de test introuvable : rien n'est lancé (jamais de repli vers les vrais installeurs)
    if (env.CSM_PARTY_INSTALL_CMD && !override) {
      return send('error', { error: `installeur de test introuvable : ${env.CSM_PARTY_INSTALL_CMD}`, command: copyCommand({ platform, uv: findUv() }) });
    }
    const fail = (what, r) => send('error', { error: `${what} : ${r.last || `code ${r.code}`}`, command: copyCommand({ platform, uv: findUv() }) });
    try {
      if (!findUv()) {
        const r = override ? await step('uv', override.cmd, [...override.preArgs, 'uv'])
          : win ? await step('uv', path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-ExecutionPolicy', 'ByPass', '-c', 'irm https://astral.sh/uv/install.ps1 | iex'])
            : await step('uv', '/bin/sh', ['-c', UV_UNIX]);
        if (!r.ok) return fail('installation de uv impossible', r);
      }
      const uv = findUv();
      if (!override && !uv) return fail('uv installé mais introuvable', { last: 'ni dans le PATH, ni dans ~/.local/bin, ni dans ~/.cargo/bin' });
      const r = override ? await step('vibe', override.cmd, [...override.preArgs, 'vibe']) : await step('vibe', uv, ['tool', 'install', 'mistral-vibe']);
      if (!r.ok) return fail('installation de Vibe impossible', r);
      if (!vibeBin()) return fail('Vibe installé mais introuvable', { last: 'ni dans le PATH, ni dans le dossier des outils de uv, ni dans ~/.local/bin' });
      send('done');
    } catch (e) { send('error', { error: `installation impossible : ${e.message}`, command: copyCommand({ platform, uv: findUv() }) }); }
  }
  // un seul passage à la fois (deux clics → la même installation)
  // fin (réussite ou échec) : version et connexion oubliées, relues sur le Vibe installé
  const install = () => (installing = installing || doInstall().finally(() => { installing = null; forget(); }));

  return { detect, check, install, installing: () => !!installing, checkDir };
}

module.exports = { createSetup, copyCommand, UV_UNIX, UV_WIN };
