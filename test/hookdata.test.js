'use strict';
// Garde-fou des sessions partagées (hook « guard ») : entrée entière ou signalée incomplète, réponse absente = demander.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { shape, output } = require('../lib/hookdata');
const { cleanMeta } = require('../lib/sync');

const of = (tool, input) => shape('guard', { tool_name: tool, tool_input: input }).tool_input;
const asked = t => JSON.parse(t).hookSpecificOutput.permissionDecision;

test('garde-fou : commande longue transmise en entier, coupure ou paramètre inconnu signalés', () => {
  const long = 'echo ' + 'a'.repeat(5000) + ' ; rm -rf x';
  assert.equal(of('Bash', { command: long }).command, long);
  assert.equal(of('Bash', { command: long }).partial, undefined);
  assert.equal(of('Bash', { command: 'x'.repeat(200001) }).partial, 'coupé');
  assert.equal(of('Write', { file_path: '/a', content: 'x' }).partial, undefined, 'contenu d’un fichier : jamais transmis, connu');
  assert.equal(of('mcp__autre__envoyer', { cible: '/etc' }).partial, 'inconnu');
  assert.ok(!JSON.stringify(of('mcp__autre__envoyer', { cible: '/etc' })).includes('/etc'));
});

test('garde-fou : réponse absente, en erreur ou sans décision valable → demander ; « rien à dire » est explicite', () => {
  for (const v of [null, undefined, {}, { error: 'x' }, { decision: 'n’importe quoi' }]) assert.equal(asked(output('guard', v)), 'ask', JSON.stringify(v));
  assert.equal(output('guard', { none: true }), '');
  assert.equal(asked(output('guard', { decision: 'deny', reason: 'x' })), 'deny');
  assert.equal(output('working', {}), '', 'autres hooks inchangés');
});

test('garde-fou : hook.js demande si CSM répond une erreur ou autre chose que du JSON', async () => {
  let answer = [401, '{"error":"token"}'];
  const srv = http.createServer((q, r) => { q.resume(); r.writeHead(answer[0]); r.end(answer[1]); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const run = () => new Promise(res => { const p = spawn(process.execPath, [path.join(__dirname, '..', 'hook.js'), 'guard'], { env: { ...process.env, CSM_ID: 'a', CSM_PORT: String(srv.address().port), CSM_TOKEN: 't' } }); let o = ''; p.stdout.on('data', d => { o += d; }); p.on('close', () => res(o)); p.stdin.end('{"tool_name":"Bash","tool_input":{"command":"ls"}}'); });
  try {
    for (const a of [[401, '{"error":"token"}'], [404, '{}'], [200, 'pas du json'], [200, '{}']]) { answer = a; assert.equal(asked(await run()), 'ask', a.join()); }
    answer = [200, '{"none":true}']; assert.equal(await run(), '');
  } finally { srv.close(); }
});

test('synchro : caractères de contrôle et séparateurs de ligne retirés du nom, du dossier et du groupe reçus', () => {
  const d = cleanMeta({ name: 'a\r\nb\u001b[201~\u2028c', cwd: '{home}/x\ny', group: 'g\u0007h', liveOn: 'p\rc' });
  for (const v of Object.values(d)) assert.doesNotMatch(String(v), /[\p{Cc}\u2028\u2029]/u);
  assert.match(d.name, /^a b/); assert.equal(cleanMeta({ name: '\r\n' }).name, undefined); assert.equal(cleanMeta({ name: 'Été · n°1' }).name, 'Été · n°1');
});

test('Sonar : dossier de travail et dossiers visés par une commande transmis, jamais la commande', () => {
  const home = require('os').homedir(), path = require('path');
  const r = shape('working', { cwd: home, tool_name: 'Bash', tool_input: { command: 'export JETON=secret; cd ~/projet; sed -i s/a/b/ x.js' } });
  assert.equal(r.cwd, home);
  assert.deepEqual(r.dirs, [path.join(home, 'projet')]);
  assert.ok(!JSON.stringify(r).includes('secret'), 'texte de la commande gardé hors du message');
  assert.equal(shape('idle', { cwd: home }).cwd, home, 'dossier de fin du tour');
});
