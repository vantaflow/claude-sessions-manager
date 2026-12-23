'use strict';
const os = require('os'), path = require('path');
// Hooks de Claude Code : ce que CSM garde de l'entrée (shape) et ce qu'il répond sur la sortie (output). Partagé par
// hook.js (lancé par Node) et par la route /api/hook/raw (appel direct par curl, sans Node : plus rapide sous Windows).

// champs utiles au garde-fou (commande, chemin, adresse) : jamais le contenu entier d'un fichier écrit. Ce que CSM ne voit
// pas en entier est signalé (partial) et fait demander l'accord (lib/salons.js collabGuard) : « coupé » (valeur plus longue
// que GUARD_MAX) ou « inconnu » (paramètre d'un outil que CSM ne connaît pas)
const GUARD_MAX = 200000, GUARD_KEYS = ['command', 'file_path', 'path', 'notebook_path', 'url', 'pattern', 'glob', 'description'];
const KNOWN_TOOLS = /^(Bash|BashOutput|KillShell|KillBash|PowerShell|Read|Edit|MultiEdit|Write|NotebookEdit|NotebookRead|Glob|Grep|LS|WebFetch|WebSearch|Task\w*|Agent|Todo\w*|ExitPlanMode|EnterPlanMode|AskUserQuestion|Skill|SlashCommand|ToolSearch|mcp__csm-memoire__\w+)$/;
function guardInput(t, tool = '') {
  const o = {}, x = t && typeof t === 'object' ? t : {};
  for (const k of GUARD_KEYS) if (typeof x[k] === 'string') { o[k] = x[k].slice(0, GUARD_MAX); if (x[k].length > GUARD_MAX) o.partial = 'coupé'; }
  if (!o.partial && !KNOWN_TOOLS.test(tool) && Object.keys(x).some(k => !GUARD_KEYS.includes(k) || typeof x[k] !== 'string')) o.partial = 'inconnu';
  return o;
}
const WRITES = /^(Edit|Write|MultiEdit|NotebookEdit)$/;

// Dossiers visés par une commande du tour (cd, pushd, Set-Location, git -C) : fichiers changés par sed, un script…
function commandDirs(cmd, base) {
  const out = [];
  const re = /(?:^|[;&|(]\s*)(?:cd|pushd|Set-Location|sl)\s+(?:-(?:Path|LiteralPath)\s+)?("[^"]+"|'[^']+'|[^\s;&|)]+)|\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/gi;
  for (const m of String(cmd || '').matchAll(re)) {
    let d = (m[1] || m[2] || '').replace(/^["']|["']$/g, '');
    if (!d || d === '-') continue;
    d = d.replace(/^~(?=$|[\\/])/, os.homedir());
    if (process.platform === 'win32') d = d.replace(/^\/([a-z])(?=\/|$)/i, (_, l) => l.toUpperCase() + ':');
    out.push(path.resolve(base || os.homedir(), d));
  }
  return out;
}


// entrée brute de Claude Code (stdin du hook) → données envoyées à CSM
function shape(event, data) {
  const d = data && typeof data === 'object' ? data : {};
  const ti = d.tool_input && typeof d.tool_input === 'object' ? d.tool_input : {};
  return {
    session_id: d.session_id, ...(typeof d.cwd === 'string' ? { cwd: d.cwd.slice(0, 4000) } : {}), message: d.message, tool_name: d.tool_name, source: d.source, stop_hook_active: !!d.stop_hook_active,
    ...(typeof d.notification_type === 'string' ? { notification_type: d.notification_type } : {}),
    // début du message envoyé (UserPromptSubmit) : reconnaît la demande du plafond de quota (lib/quotastop.js) ; local seulement
    ...(typeof d.prompt === 'string' ? { prompt: d.prompt.slice(0, 200) } : {}),
    // garde-fou d'une session partagée avec un contact (3.96) : l'outil et ses paramètres, jugés par CSM
    ...(event === 'guard' ? { tool_input: guardInput(ti, String(d.tool_name || '')) } : {}),
    // fichier écrit par Claude (Edit, Write…) : l'analyse Sonar de fin de tour regarde ce qu'il a vraiment écrit (lib/sonar.js)
    ...(event === 'working' && WRITES.test(String(d.tool_name || '')) && typeof (ti.file_path || ti.notebook_path) === 'string'
      ? { tool_input: { file_path: String(ti.file_path || ti.notebook_path).slice(0, 4000) } } : {}),
    // commande : seulement les dossiers qu'elle vise (fichiers changés par sed, un script…), jamais son texte
    ...(event === 'working' && /^(Bash|PowerShell)$/.test(String(d.tool_name || '')) && typeof ti.command === 'string' ? { dirs: commandDirs(ti.command.slice(0, GUARD_MAX), d.cwd) } : {}),
  };
}

// réponse de CSM → texte attendu par Claude Code sur la sortie du hook ('' : rien à dire)
function output(event, v) {
  v = v && typeof v === 'object' ? v : {};
  // garde-fou (3.96) : décision de CSM pour cet outil (ask : Claude Code demande à l'utilisateur ; deny : refusé). « Rien à
  // dire » est explicite ({ none: true }) : une réponse absente, en erreur ou sans décision valable fait demander
  if (event === 'guard' && v.none === true) return '';
  if (event === 'guard' && !['ask', 'deny', 'allow'].includes(v.decision)) v = { decision: 'ask', reason: 'réponse de Kalyxo illisible : vérification de la collaboration impossible' };
  if (event === 'guard') return v.decision ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: v.decision, permissionDecisionReason: v.reason || '' } }) : '';
  // écriture d'un fichier qu'une autre session vient de modifier (lib/conflicts.js) : Claude Code demande à l'utilisateur
  if (event === 'working') return v.decision ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: v.decision, permissionDecisionReason: v.reason || '' } }) : '';
  // fin de tour : problèmes trouvés par l'analyse Sonar, Claude continue pour les corriger (decision: block)
  if (event === 'idle') {
    if (v.block && v.reason) return JSON.stringify({ decision: 'block', reason: v.reason });
    return v.message ? JSON.stringify({ systemMessage: v.message }) : '';
  }
  // démarrage : mémoire des sessions précédentes (contexte pour Claude) et résumé montré dans le terminal
  if (event === 'start' && (v.context || v.display)) {
    return JSON.stringify({ ...(v.display ? { systemMessage: v.display } : {}), ...(v.context ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: v.context } } : {}) });
  }
  return '';
}

module.exports = { shape, output, guardInput, commandDirs };
