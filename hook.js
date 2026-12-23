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

const { shape, output } = require('./lib/hookdata'); // mise en forme partagée avec /api/hook/raw (curl)

let sent = false;
function send() {
  if (sent) return; sent = true;
  let data = {};
  try { data = JSON.parse(input || '{}'); } catch { }
  const body = JSON.stringify({ csm: CSM_ID, event, data: shape(event, data) });
  const req = http.request({
    host: '127.0.0.1', port: Number(CSM_PORT), path: '/api/hook', method: 'POST', timeout: event === 'idle' ? 590000 : 8000, // fin de tour : analyse Sonar possible (lib/sonar.js)
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-CSM-Token': CSM_TOKEN, Host: `127.0.0.1:${CSM_PORT}` },
  }, res => {
    // SessionStart : le serveur renvoie la mémoire des sessions précédentes, donnée à Claude comme contexte
    let out = '';
    res.setEncoding('utf8');
    res.on('data', c => { if (event === 'start' || event === 'idle' || event === 'guard' || event === 'working') out += c; });
    res.on('end', () => {
      if (event === 'guard' && res.statusCode !== 200) return failSafe();
      try { const text = output(event, JSON.parse(out || '{}')); if (text) process.stdout.write(text); } catch { if (event === 'guard') return failSafe(); }
      process.exit(0);
    });
  });
  // garde-fou sans réponse de CSM : l'utilisateur décide (jamais laisser passer sans contrôle)
  const failSafe = () => { if (event === 'guard') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'CSM injoignable : vérification de la collaboration impossible' } })); process.exit(0); };
  req.on('error', failSafe);
  req.on('timeout', () => { req.destroy(); failSafe(); });
  req.end(body);
}
