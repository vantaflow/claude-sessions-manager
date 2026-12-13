'use strict';
// Hooks de Claude Code : ce que CSM garde de l'entrée (shape) et ce qu'il répond sur la sortie (output). Partagé par
// hook.js (lancé par Node) et par la route /api/hook/raw (appel direct par curl, sans Node : plus rapide sous Windows).

// champs utiles au garde-fou (commande, chemin, adresse) : jamais le contenu entier d'un fichier écrit
function guardInput(t) {
  const o = {}, x = t && typeof t === 'object' ? t : {};
  for (const k of ['command', 'file_path', 'path', 'notebook_path', 'url', 'pattern', 'glob', 'description']) if (typeof x[k] === 'string') o[k] = x[k].slice(0, 4000);
  return o;
}
const WRITES = /^(Edit|Write|MultiEdit|NotebookEdit)$/;

// entrée brute de Claude Code (stdin du hook) → données envoyées à CSM
function shape(event, data) {
  const d = data && typeof data === 'object' ? data : {};
  const ti = d.tool_input && typeof d.tool_input === 'object' ? d.tool_input : {};
  return {
    session_id: d.session_id, message: d.message, tool_name: d.tool_name, source: d.source, stop_hook_active: !!d.stop_hook_active,
    ...(typeof d.notification_type === 'string' ? { notification_type: d.notification_type } : {}),
    // début du message envoyé (UserPromptSubmit) : reconnaît la demande du plafond de quota (lib/quotastop.js) ; local seulement
    ...(typeof d.prompt === 'string' ? { prompt: d.prompt.slice(0, 200) } : {}),
    // garde-fou d'une session partagée avec un contact (3.96) : l'outil et ses paramètres, jugés par CSM
    ...(event === 'guard' ? { tool_input: guardInput(ti) } : {}),
    // fichier écrit par Claude (Edit, Write…) : l'analyse Sonar de fin de tour regarde ce qu'il a vraiment écrit (lib/sonar.js)
    ...(event === 'working' && WRITES.test(String(d.tool_name || '')) && typeof (ti.file_path || ti.notebook_path) === 'string'
      ? { tool_input: { file_path: String(ti.file_path || ti.notebook_path).slice(0, 4000) } } : {}),
  };
}

// réponse de CSM → texte attendu par Claude Code sur la sortie du hook ('' : rien à dire)
function output(event, v) {
  v = v && typeof v === 'object' ? v : {};
  // garde-fou (3.96) : décision de CSM pour cet outil (ask : Claude Code demande à l'utilisateur ; deny : refusé)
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

module.exports = { shape, output, guardInput };
