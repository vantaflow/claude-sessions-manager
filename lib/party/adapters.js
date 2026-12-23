'use strict';
// Mode party : adaptateurs des CLI d'IA. Chaque intervention d'agent = un processus neuf et sans état (jamais -c,
// --resume ni --continue) : `claude -p --output-format json` (prompt sur l'entrée standard, Claude n'a pas d'option
// de fichier) ou `vibe --prompt-file`. Arguments en tableau (jamais de ligne de shell), environnement minimal,
// sortie lue en octets puis décodée en UTF-8, arrêt forcé du processus et de ses enfants à l'échéance.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { EXTERN, externBin } = require('./extern');

const IS_WIN = process.platform === 'win32';
const SYS32 = path.join(process.env.SystemRoot || process.env.SYSTEMROOT || String.raw`C:\Windows`, 'System32'); // where / taskkill : chemins complets

// Outils intégrés de Vibe 3.2.1 en lecture seule. Source : `vibe config schema` (properties.tools) liste ask_user_question,
// bash*, edit, git_bash*, grep, powershell*, read_file, skill, task, todo, web_fetch, web_search, write_file. `grep`
// n'est pas reconnu en headless (essais du 07/12 sous Windows et macOS : « aucun outil ne correspond », Vibe cherche
// alors par bash) : seul read_file reste. Vibe ne peut donc lire que les fichiers qu'on lui nomme (aucun outil de liste
// ni de recherche). En mode headless, --enabled-tools coupe tous les autres outils, quelle que soit la config de
// l'utilisateur (write_file / edit en « always » compris).
const VIBE_READ_TOOLS = ['read_file'];
// Réponse d'une CLI non connectée ou sans clé (seulement si le code de sortie est ≠ 0 ou si la CLI signale une erreur).
// Motifs précis : une réponse d'agent qui parle de « clé API » ne doit pas passer pour une erreur de connexion.
const AUTH_RE = /not logged in|please run \/login|log ?in required|invalid api key|(?:no|missing) api key|api key (?:not found|missing|invalid)|unauthori[sz]ed|authentication (?:failed|error|required)|vibe --setup|MISTRAL_API_KEY/i;
// Variables transmises aux CLI : chemins, dossiers du profil, langue, variables système sans secret dont Windows et
// Python ont besoin (SYSTEMROOT : sockets de Python ; TEMP/TMP : fichiers temporaires). Aucun jeton, aucun coffre.
// Connexion (spec 5.4) : proxy, certificats d'entreprise, dossier de config et bash de Claude sous Windows ; USER et
// LOGNAME : Claude sous macOS lit ses identifiants dans le trousseau avec eux (sans eux : « Not logged in »).
const ENV_KEEP = new Set(['USER', 'LOGNAME', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH',
  'PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'LANG', 'LANGUAGE',
  'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES', 'VIBE_HOME', 'CODEX_HOME', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR']);

function minimalEnv(base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base || {})) if (v != null && ENV_KEEP.has(k.toUpperCase())) env[k] = v;
  return { ...env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
}

// guardSettings : fichier de réglages avec le seul hook de garde du débat (tâche 3) ; --setting-sources vide = aucun
// réglage ni hook de l'utilisateur (accepté par Claude Code 2.1 : seules les valeurs user, project, local sont refusées
// si inconnues) ; --strict-mcp-config sans --mcp-config = aucun serveur MCP ; --no-session-persistence : aucune
// session enregistrée dans ~/.claude/projects (rien à reprendre, rien qui apparaisse comme une session).
function claudeArgs({ model, guardSettings } = {}) {
  const a = ['-p', '--output-format', 'json', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence',
    '--tools', 'Read,Grep,Glob', '--allowedTools', 'Read', 'Grep', 'Glob'];
  if (guardSettings) a.push('--settings', guardSettings);
  if (model) a.push('--model', model);
  return a;
}

// timeLimitS = délai de l'appel ; Vibe s'arrête de lui-même 10 s avant (export.json écrit), avant d'être tué.
// Jamais --trust : avec lui, Vibe applique la configuration du projet (.vibe/config.toml), qui peut l'envoyer lire
// hors du dossier (essai réel du 07/12) ; la copie filtrée exclut de toute façon .vibe et .claude.
function vibeArgs({ promptFile, cwd, model, timeLimitS = 180, maxTurns = 4, outputDir } = {}) {
  const a = ['--prompt-file', promptFile, '--workdir', cwd, '--max-price', '0',
    '--time-limit', String(Math.max(5, Math.round(timeLimitS) - 10)), '--max-turns', String(maxTurns)];
  for (const t of VIBE_READ_TOOLS) a.push('--enabled-tools', t);
  if (outputDir) a.push('--output-dir', outputDir);
  if (model) a.push('--model', model);
  return a;
}

// Windows : .exe seulement (spawn sans shell refuse .cmd / .bat depuis Node 18.20 / 20.12 : EINVAL)
function whichCmd(cmd) {
  try {
    const out = execFileSync(IS_WIN ? path.join(SYS32, 'where.exe') : 'which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    return out.split(/\r?\n/).map(s => s.trim()).find(p => p && (!IS_WIN || /\.exe$/i.test(p))) || null;
  } catch { return null; }
}
// uv : PATH, sinon ses dossiers d'installation pour l'utilisateur (installeur officiel : ~/.local/bin, ancien : ~/.cargo/bin),
// que le serveur déjà lancé ne voit pas forcément dans son PATH. opts.env / platform / which : injectables (tests).
function findUv(opts = {}) {
  const env = opts.env || process.env, win = (opts.platform || process.platform) === 'win32';
  const found = (opts.which || whichCmd)('uv');
  if (found) return found;
  const home = (win ? env.USERPROFILE : env.HOME) || (opts.env ? '' : os.homedir()), exe = win ? 'uv.exe' : 'uv';
  if (!home) return null;
  return [path.join(home, '.local', 'bin', exe), path.join(home, '.cargo', 'bin', exe)].find(f => fs.existsSync(f)) || null;
}
function uvToolBinDir() {
  const uv = findUv();
  if (!uv) return null;
  try { return execFileSync(uv, ['tool', 'dir', '--bin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 5000 }).trim() || null; } catch { return null; }
}

// Surcharge CSM_PARTY_* : « node <script> » (ou « "chemin avec espaces" <script> ») ou un exécutable seul
// premier mot (éventuellement entre guillemets) et le reste, sans expression régulière à retour arrière
function firstToken(s) {
  s = String(s || '').trim();
  const q = s.startsWith('"'), end = q ? s.indexOf('"', 1) : s.search(/\s/);
  if (end < 0) return [q ? s.slice(1) : s, ''];
  return [q ? s.slice(1, end) : s.slice(0, end), s.slice(end + 1).trim()];
}
// chemin absolu introuvable → null (surcharge vers un chemin absent = CLI non installée)
function splitBin(bin) {
  if (fs.existsSync(bin)) return { cmd: bin, preArgs: [] };
  const [cmd, rest] = firstToken(bin);
  if (path.isAbsolute(cmd) && !fs.existsSync(cmd)) return null;
  return { cmd, preArgs: rest ? [rest] : [] };
}

// ctx.claudePath() sous Windows (lib/config.js, winClaude) : claude.exe, ou node.exe avec cli.js placé dans
// CSM_CLAUDE_ARGS (installation npm seule), ou le shim claude.cmd. .cmd / .bat refusés (spawn sans shell : EINVAL).
function claudeBin(p, env) {
  if (!p || /\.(cmd|bat)$/i.test(p)) return null;
  if (!/(^|[\\/])node(\.exe)?$/i.test(p)) return { cmd: p, preArgs: [] };
  const [cli] = firstToken(env.CSM_CLAUDE_ARGS);
  return cli && /\.m?js$/i.test(cli) ? { cmd: p, preArgs: [cli] } : null;
}

// → { cmd, preArgs } ou null. Claude = claudePath() (ctx.claudePath du serveur) ; Vibe = PATH, sinon dossier des
// outils uv, sinon ~/.local/bin. Surcharge (tests) : CSM_PARTY_CLAUDE / CSM_PARTY_VIBE.
// opts.env / platform / which / uvBinDir : injectables pour les tests.
function resolveBin(ai, opts = {}) {
  const env = opts.env || process.env, win = (opts.platform || process.platform) === 'win32';
  const which = opts.which || whichCmd, uvBinDir = opts.uvBinDir || uvToolBinDir;
  if (ai === 'claude') return env.CSM_PARTY_CLAUDE ? splitBin(env.CSM_PARTY_CLAUDE) : claudeBin(opts.claudePath?.(), env);
  if (EXTERN[ai]) return externBin(ai, { env, platform: win ? 'win32' : 'posix', which, splitBin });
  if (ai !== 'vibe') return null;
  if (env.CSM_PARTY_VIBE) return splitBin(env.CSM_PARTY_VIBE);
  const exe = win ? 'vibe.exe' : 'vibe';
  const found = which('vibe');
  if (found) return { cmd: found, preArgs: [] };
  const home = (win ? env.USERPROFILE : env.HOME) || (opts.env ? '' : os.homedir());
  for (const dir of [uvBinDir(), home && path.join(home, '.local', 'bin')]) {
    if (dir && fs.existsSync(path.join(dir, exe))) return { cmd: path.join(dir, exe), preArgs: [] };
  }
  return null;
}

// processus et enfants : lib/proc.js (partagé avec lib/envintel.js)
const { killTree } = require('../proc');

const num = v => (Number.isFinite(+v) ? +v : 0);
const argOf = (args, name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

function parseClaude(out) {
  const lines = out.trim().split(/\r?\n/).reverse();
  for (const l of [out.trim(), ...lines]) {
    if (!l.startsWith('{')) continue;
    try { return JSON.parse(l); } catch {}
  }
  return null;
}

function readExport(dir) {
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'export.json'), 'utf8')); } catch { return null; }
}

// bin : { cmd, preArgs } (resolveBin) ou chemin d'un exécutable. promptFile : fichier du prompt ; pour Claude il est
// envoyé sur l'entrée standard (obligatoire), pour Vibe il est déjà dans args (--prompt-file). env : minimalEnv() par défaut.
// signal (AbortSignal, facultatif) : interruption (arrêt du débat, arrêt du serveur) → processus et enfants tués, 'aborted'.
const MAX_OUT = 16 * 1024 * 1024, MAX_TEXT = 60000;
// keepRaw : sortie brute rendue aussi (preuve d'enfermement, lib/party/extern.js)
function run({ ai, bin, args = [], promptFile, cwd, timeoutMs = 180000, env, signal, keepRaw = false } = {}) {
  const t0 = Date.now();
  const res = (o) => ({ ok: false, text: '', tokensIn: 0, tokensOut: 0, cacheRead: 0, cost: 0, ms: Date.now() - t0, ...o });
  if (!bin) return Promise.resolve(res({ error: 'absent' }));
  if (signal?.aborted) return Promise.resolve(res({ error: 'aborted' }));
  const { cmd, preArgs: pre = [] } = typeof bin === 'string' ? { cmd: bin } : bin;
  let input;
  const ext = EXTERN[ai], childEnv = { ...(env || minimalEnv()), ...ext?.env };
  if (ai === 'claude' || ext) {
    try { input = ext ? ext.input(fs.readFileSync(promptFile, 'utf8')) : fs.readFileSync(promptFile); } catch (e) {
      return Promise.resolve(res({ error: 'exit', text: `prompt introuvable (promptFile) : ${promptFile ? e.message : 'non fourni'}` }));
    }
  }
  return new Promise(resolve => {
    let child, finished = false, timedOut = false, aborted = false, why = '';
    const out = [], err = [];
    let size = 0; // sortie bornée : un texte piégé peut pousser une IA à écrire sans fin
    const take = (list, b) => {
      if (timedOut || aborted || finished) return;
      size += b.length;
      if (size > MAX_OUT) stopChild('exit'); else list.push(b);
    };
    const finish = r => {
      if (finished) return;
      // arrêté avant la fin : conversation déjà commencée retirée aussi, une fois le programme sorti
      if (timedOut || aborted) ext?.after?.({ cmd, preArgs: pre }, Buffer.concat(out).toString('utf8'), childEnv);
      finished = true; clearTimeout(timer); clearTimeout(grace); signal?.removeEventListener('abort', onAbort); resolve(r);
    };
    let grace = null, timer = null;
    // échéance ou interruption : arbre de processus tué, plus rien n'est lu, secours si « close » n'arrive jamais
    const stopChild = (error) => {
      if (timedOut || aborted || finished) return;
      if (error === 'timeout') timedOut = true; else aborted = true;
      why = error;
      killTree(child);
      child.stdout.destroy(); child.stderr.destroy();
      grace = setTimeout(() => finish(res({ error })), 3000);
    };
    const onAbort = () => stopChild('aborted');
    try {
      child = spawn(cmd, [...pre, ...args], { cwd, env: childEnv, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve(res({ error: e.code === 'ENOENT' ? 'absent' : 'exit', text: String(e.message) }));
    }
    timer = setTimeout(() => stopChild('timeout'), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    child.stdout.on('data', b => take(out, b));
    child.stderr.on('data', b => take(err, b));
    child.stdin.on('error', () => {});
    child.on('error', e => finish(res({ error: e.code === 'ENOENT' ? 'absent' : 'exit', text: String(e.message) })));
    child.on('close', code => {
      if (timedOut || aborted) return finish(res({ error: why }));
      const stdout = Buffer.concat(out).toString('utf8'), stderr = Buffer.concat(err).toString('utf8');
      if (ext) {
        ext.after?.({ cmd, preArgs: pre }, stdout, childEnv);
        let r; try { r = ext.parse(code, stdout, stderr); } catch (e) { r = { error: 'exit', text: '', detail: `réponse illisible : ${e.message}` }; }
        return finish(res({ ...r, text: String(r.text || '').slice(0, MAX_TEXT), ...(keepRaw ? { raw: stdout } : {}) }));
      }
      finish(ai === 'claude' ? fromClaude(code, stdout, stderr, res) : fromVibe(code, stdout, stderr, args, res));
    });
    try { child.stdin.end(input); } catch {}
  });
}

// jetons d'entrée = entrée + écriture du cache (facturée, souvent l'essentiel d'un appel sans état) ; lecture du cache à part
function fromClaude(code, stdout, stderr, res) {
  const j = parseClaude(stdout);
  const u = j?.usage || {};
  const base = { text: String(j?.result ?? '').trim(), tokensIn: num(u.input_tokens) + num(u.cache_creation_input_tokens), tokensOut: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens), cost: num(j?.total_cost_usd) };
  if (code === 0 && j && !j.is_error) return res({ ...base, ok: true });
  const msg = `${base.text}\n${stderr}\n${j ? '' : stdout}`;
  return res({ ...base, text: (base.text || stderr || stdout).trim(), error: AUTH_RE.test(msg) ? 'auth' : 'exit' });
}

// export.json de Vibe 3.2.1 : usage.input_tokens / output_tokens / cached_input_tokens, cost_usd ; le faux CLI écrit
// usage.prompt_tokens / completion_tokens et cost (format court, accepté aussi)
function vibeUsage(x) {
  const u = x?.usage || {};
  return { tokensIn: num(u.input_tokens ?? u.prompt_tokens), tokensOut: num(u.output_tokens ?? u.completion_tokens),
    cacheRead: num(u.cached_input_tokens), cost: num(x?.cost_usd ?? x?.cost) };
}

// Vibe : texte sur la sortie standard (messages de Vibe sur stderr), jetons et coût dans export.json ;
// code 3 = --time-limit atteint (export écrit avant la sortie). Sortie vide avec le code 0 : échec (essai réel : plafond
// de prix --max-price 0 atteint sur un plan Mistral payant), raison d'arrêt de export.json citée si elle existe.
// export.json de Vibe 3.2.1 : outcome (« finished »…), stop_reason, error (null si aucune)
function stopReason(x) {
  const r = x ? [x.stop_reason, x.error, x.outcome].find(v => typeof v === 'string' && v.trim()) : '';
  return r ? r.trim().slice(0, 120) : '';
}
function fromVibe(code, stdout, stderr, args, res) {
  const exp = readExport(argOf(args, '--output-dir'));
  const base = { text: stdout.trim(), ...vibeUsage(exp) };
  if (code === 0 && !base.text) {
    const why = stopReason(exp), detail = `réponse vide (plafond de prix atteint ? plan Mistral payant)${why ? ` ; arrêt : ${why}` : ''}`;
    return res({ ...base, text: detail, detail, error: 'exit' });
  }
  if (code === 0) return res({ ...base, ok: true });
  if (code === 3) return res({ ...base, error: 'timeout' });
  return res({ ...base, text: (base.text || stderr).trim(), error: AUTH_RE.test(`${stdout}\n${stderr}`) ? 'auth' : 'exit' });
}

module.exports = { claudeArgs, vibeArgs, run, minimalEnv, whichCmd, resolveBin, findUv, splitBin, killTree, vibeUsage, VIBE_READ_TOOLS, AUTH_RE };
