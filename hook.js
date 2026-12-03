'use strict';
// Hook Claude Code -> Claude Sessions Manager. Ne doit jamais bloquer ni échouer la session.
const http = require('http');
const [, , event] = process.argv;
const { CSM_ID, CSM_PORT, CSM_TOKEN } = process.env;
if (!CSM_ID || !CSM_PORT) process.exit(0);

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', send);
setTimeout(send, 4000); // Claude envoie normalement tout de suite ; filet si stdin ne se ferme pas

// champs utiles au garde-fou (commande, chemin, adresse) : jamais le contenu entier d'un fichier écrit
function guardInput(t) {
  const o = {}, x = t && typeof t === 'object' ? t : {};
  for (const k of ['command', 'file_path', 'path', 'notebook_path', 'url', 'pattern', 'glob', 'description']) if (typeof x[k] === 'string') o[k] = x[k].slice(0, 4000);
  return o;
}

let sent = false;
function send() {
  if (sent) return; sent = true;
  let data = {};
  try { data = JSON.parse(input || '{}'); } catch { }
  const body = JSON.stringify({
    csm: CSM_ID, event,
    data: { session_id: data.session_id, message: data.message, tool_name: data.tool_name, source: data.source, stop_hook_active: !!data.stop_hook_active,
      // début du message envoyé (UserPromptSubmit) : reconnaît la demande du plafond de quota (lib/quotastop.js) ; local seulement
      ...(typeof data.prompt === 'string' ? { prompt: data.prompt.slice(0, 200) } : {}),
      // garde-fou d'une session partagée avec un contact (3.96) : l'outil et ses paramètres, jugés par CSM
      ...(event === 'guard' ? { tool_input: guardInput(data.tool_input) } : {}) },
  });
  const req = http.request({
    host: '127.0.0.1', port: Number(CSM_PORT), path: '/api/hook', method: 'POST', timeout: event === 'idle' ? 590000 : 8000, // fin de tour : analyse Sonar possible (lib/sonar.js)
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-CSM-Token': CSM_TOKEN, Host: `127.0.0.1:${CSM_PORT}` },
  }, res => {
    // SessionStart : le serveur renvoie la mémoire des sessions précédentes, donnée à Claude comme contexte
    let out = '';
    res.setEncoding('utf8');
    res.on('data', c => { if (event === 'start' || event === 'idle' || event === 'guard') out += c; });
    res.on('end', () => {
      try {
        // garde-fou (3.96) : décision de CSM pour cet outil (ask : Claude Code demande à l'utilisateur ; deny : refusé)
        if (event === 'guard') {
          const v = JSON.parse(out || '{}');
          if (v.decision) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: v.decision, permissionDecisionReason: v.reason || '' } }));
          return process.exit(0);
        }
        // fin de tour : problèmes trouvés par l'analyse Sonar, Claude continue pour les corriger (decision: block)
        if (event === 'idle') {
          const v = JSON.parse(out || '{}');
          if (v.block && v.reason) process.stdout.write(JSON.stringify({ decision: 'block', reason: v.reason }));
          else if (v.message) process.stdout.write(JSON.stringify({ systemMessage: v.message }));
          return process.exit(0);
        }
        // display : résumé de la mémoire IA montré à l'utilisateur dans le terminal (systemMessage)
        const { context, display } = JSON.parse(out || '{}');
        if (context || display) process.stdout.write(JSON.stringify({ ...(display ? { systemMessage: display } : {}), ...(context ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } } : {}) }));
      } catch { }
      process.exit(0);
    });
  });
  // garde-fou sans réponse de CSM : l'utilisateur décide (jamais laisser passer sans contrôle)
  const failSafe = () => { if (event === 'guard') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'CSM injoignable : vérification de la collaboration impossible' } })); process.exit(0); };
  req.on('error', failSafe);
  req.on('timeout', () => { req.destroy(); failSafe(); });
  req.end(body);
}
