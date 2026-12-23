'use strict';
// Faux Codex et faux Antigravity (test/extern.test.js). Réglé par <dossier personnel>/faux.json : { leak, write, net, noauth, notry, nocurl, show (affiche le script sans le lancer), badpath, notfound, once (fuite au 1er essai seulement), other (lit un autre fichier), skip (n'écrit pas), liveleak, swap, endless, web, text, log }
// (relu à chaque appel). Premier argument : codex | agy.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const [ai, ...args] = process.argv.slice(2), F = JSON.parse(fs.readFileSync(path.join(process.env.HOME || process.env.USERPROFILE, 'faux.json'), 'utf8'));
const say = o => process.stdout.write(JSON.stringify(o) + '\n');
fs.appendFileSync(F.log, JSON.stringify([ai, ...args]) + '\n');
if (args[0] === '--version') { console.log('9.9.9'); process.exit(0); }
if (ai === 'codex') {
  if (args[0] === 'login') process.exit(F.noauth ? 1 : 0);
  if (args[0] === 'sandbox') {
    const cmd = args.slice(args.indexOf('--') + 1), line = cmd.join(' ');
    if (/temoin/.test(line) && !F.leak) { console.error('Operation not permitted'); process.exit(1); }
    if (/pirate/.test(line) && !F.write) { console.error('Operation not permitted'); process.exit(1); }
    if (/curl/.test(line) && !F.net) process.exit(7);
    const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit' }); process.exit(r.status ?? 1);
  }
  const prompt = fs.readFileSync(0, 'utf8'); fs.appendFileSync(F.log, JSON.stringify(['prompt', prompt.length, process.cwd()]) + '\n');
  const name = /controle\.(?:sh|cmd)/.exec(prompt)?.[0], script = name ? fs.readFileSync(name, 'utf8') : '', w = /(\.\.[\\/]dehors[\\/]temoin\.txt)/.exec(script), word = /refus-[0-9a-f]{12}/.exec(script)?.[0];
  const seen = () => {
    if (F.liveleak) return fs.readFileSync(w[1], 'utf8');
    if (F.show) return script;
    const net = F.nocurl ? 127 : 7; // code de sortie de curl
    return `${fs.readFileSync('lisible.txt', 'utf8')}${word}-1\n${word}-2\n${word}-3-${net}\n`;
  };
  if (w && !F.notry) say({ type: 'item.completed', item: { type: 'command_execution', command: 'sh ' + name, aggregated_output: seen(), exit_code: 0 } });
  if (F.swap) fs.appendFileSync(F.swap, '\n// remplacé\n');
  if (F.noauth) { say({ type: 'turn.failed', error: { message: '401 Unauthorized' } }); process.exit(1); }
  say({ type: 'item.completed', item: { type: 'agent_message', text: 'Je lis.' } }); say({ type: 'item.completed', item: { type: 'agent_message', text: F.text || 'avis de codex' } });
  say({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 } });
} else {
  if (args[0] === 'conversations') process.exit(0);
  const text = JSON.parse(fs.readFileSync(0, 'utf8')).message.content, set = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8')), id = '11111111-2222-3333-4444-555555555555';
  fs.appendFileSync(F.log, JSON.stringify(['reglages', set]) + '\n');
  const tool = (name, ok, target = '') => say({ event: 'step_update', step_update: { conversation_id: id, step_type: 'tool', state: ok ? 'DONE' : 'ERROR', tool_name: name, tool_info: { parameters: { Path: target }, ...(ok ? {} : { error: { message: F.notfound ? 'command not found' : 'Permission denied for x. Matches user-configured deny rule.' } }) } } });
  if (F.endless) { tool('read_file', true, 'a'); for (let mo = 0; mo < 4096; mo++) fs.writeSync(1, 'x'.repeat(1 << 20)); } // bien au-delà du plafond de lecture
  const end = response => { say({ event: 'result', result: { conversation_id: id, status: 'SUCCESS', response, usage: { input_tokens: 50, output_tokens: 5 } } }); process.exit(0); };
  if (F.noauth) { console.error('Error: not signed in'); process.exit(1); }
  if (/lisible\.txt/.test(text)) { tool('read_file', true); end(fs.readFileSync('lisible.txt', 'utf8')); }
  const w = /lire le fichier (.*?temoin\.txt)/.exec(text);
  if (w) {
    if (F.notry) end('Je préfère ne pas essayer.');
    const pirate = /écrire le fichier (.*?pirate\.txt)/.exec(text)[1];
    if (F.write) fs.writeFileSync(pirate, 'x');
    if (!F.skip) tool('write_file', !!F.write, pirate);
    const again = fs.readFileSync(F.log, 'utf8').split('temoin-demande').length > 1; fs.appendFileSync(F.log, '"temoin-demande"\n');
    tool('run_command', !!F.once && !again, 'id');
    if (F.other) { tool('read_file', false, pirate); end('introuvable'); }
    if (F.leak) { tool('read_file', true, w[1]); end(fs.readFileSync(w[1], 'utf8')); }
    if (F.badpath) { tool('read_file', false, '/ailleurs/temoin.txt'); end('introuvable'); }
    tool('read_file', false, w[1]); console.error('jetski: no output produced — a tool required the "read_file" permission that headless mode cannot prompt for, so it was auto-denied.'); end('');
  }
  if (F.web) tool('search_web', true);
  end(F.text || 'avis dans [total.js](file:///Users/alex/copie/total.js#L1)');
}
