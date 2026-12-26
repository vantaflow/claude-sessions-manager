'use strict';
// Plugin « mémoire » pour Claude Code (plugin/memoire) : vrai script, faux Claude et faux serveur.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const JS = path.join(__dirname, '..', 'plugin', 'memoire', 'memoire.js'), TOKEN = 'mem_' + 'a'.repeat(64), SECRET = 'valeur-tres-secrete-123';
const wait = async (f, ms = 15e3) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } throw new Error('rien reçu'); };
async function bench(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-mem-')), data = path.join(dir, 'data'), proj = path.join(dir, 'projet'), puts = [], asked = []; let status = 200, recent = [];
  fs.mkdirSync(data); fs.mkdirSync(proj); execFileSync('git', ['init', '-q', proj]); execFileSync('git', ['-C', proj, 'remote', 'add', 'origin', 'https://moi:motdepasse@git.test/equipe/appli.git']);
  const srv = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; asked.push([q.method, q.url, q.headers.authorization]); if (q.method === 'PUT') puts.push(JSON.parse(b)); r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(status !== 200 ? { error: 'non' } : q.url === '/memory/recent' ? { items: recent } : q.method === 'GET' ? { text: 'Fiche complète ' + q.url } : { ok: true })); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const fake = path.join(dir, 'claude.js'), calls = path.join(dir, 'appels'); fs.writeFileSync(fake, `const fs=require('fs');let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const n=fs.existsSync(${JSON.stringify(calls)})?fs.readFileSync(${JSON.stringify(calls)},'utf8').split('\\n').length:0;fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({off:process.env.KALYXO_MEMOIRE_OFF,acces:process.env.CLAUDE_PLUGIN_OPTION_ACCES||'',args:process.argv.slice(2)})+'\\n');console.log(JSON.stringify({structured_output:{newTopic:s.includes('AUTRE SUJET'),summary:{title:s.includes('AUTRE SUJET')?'Deuxième sujet':'Premier sujet',request:'r',state:'fait avec ${SECRET} et Password=abc123def',next:'rien'},observations:[{type:'decision',title:'Choix '+n,body:'parce que',keywords:['k']}]}}))})`);
  const bin = path.join(dir, process.platform === 'win32' ? 'claude.cmd' : 'claude'); // Windows : installation npm, relancée par node
  if (process.platform === 'win32') { const cli = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code'); fs.mkdirSync(cli, { recursive: true }); fs.copyFileSync(fake, path.join(cli, 'cli.js')); fs.writeFileSync(bin, ''); } else fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  const env = { ...process.env, CSM_ID: '', CLAUDE_CODE_EXECPATH: bin, CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_OPTION_ACCES: TOKEN, CLAUDE_PLUGIN_OPTION_SERVEUR: `http://127.0.0.1:${srv.address().port}`, MON_TOKEN: SECRET }, file = path.join(dir, 'conv.jsonl'), sid = 'conversation-0001';
  const say = (...pairs) => fs.appendFileSync(file, pairs.flatMap(([q, a]) => [{ type: 'user', cwd: proj, gitBranch: 'main', timestamp: '2026-12-26T10:00:00Z', message: { content: q } }, { type: 'assistant', message: { content: [{ type: 'text', text: a }] } }]).map(x => JSON.stringify(x) + '\n').join(''));
  const hook = (ev, more = {}) => new Promise(ok => { const p = spawn(process.execPath, [JS, 'hook'], { env: { ...env, ...more }, stdio: ['pipe', 'pipe', 'inherit'] }); let o = ''; p.stdout.on('data', d => { o += d; }); p.on('close', () => ok(o)); p.stdin.end(JSON.stringify({ hook_event_name: ev, session_id: sid, transcript_path: file, cwd: proj })); });
  const idle = () => wait(() => !fs.existsSync(path.join(data, 'sessions', sid + '.verrou')));
  t.after(async () => { srv.close(); await idle().catch(() => { }); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  return { data, proj, puts, asked, say, hook, idle, env, calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').map(x => JSON.parse(x)) : []), set: o => { if (o.status) status = o.status; if (o.recent) recent = o.recent; }, cmd: what => execFileSync(process.execPath, [JS, what, data], { cwd: proj, encoding: 'utf8', env }) };
}

test('fin de session : résumé envoyé, secrets masqués, seule la suite est relue, nouveau sujet à part', async t => {
  const b = await bench(t); b.say(['Bonjour, corrige le menu', 'Fait'], ['Et le pied de page', 'Fait aussi']); await b.hook('SessionEnd'); await wait(() => b.puts.length === 1); await b.idle();
  const [e] = b.puts; assert.equal(e.id, 'conversation-0001'); assert.equal(e.project, 'git.test/equipe/appli', 'sans identifiants'); assert.equal(e.branch, 'main'); assert.equal(e.obs.length, 1);
  const raw = JSON.stringify(b.puts); assert.ok(!raw.includes(SECRET)); assert.ok(!raw.includes('abc123def')); assert.ok(!raw.includes('corrige le menu'), 'la conversation ne part jamais');
  const c = b.calls()[0]; assert.equal(c.off, '1'); assert.equal(c.acces, ''); assert.ok(c.args.includes('--no-session-persistence')); assert.equal(c.args[c.args.indexOf('--tools') + 1], '');
  await b.hook('SessionEnd'); await new Promise(r => setTimeout(r, 600)); await b.idle(); assert.equal(b.calls().length, 1, 'rien de neuf : pas de résumé');
  b.say(['AUTRE SUJET', 'Oui']); await b.hook('SessionEnd'); await wait(() => b.puts.length === 3); assert.deepEqual(b.puts.slice(1).map(x => [x.id, x.summary.title]), [['conversation-0001-p1', 'Premier sujet'], ['conversation-0001', 'Deuxième sujet']]); assert.equal(b.puts[2].titleFixed, false); assert.equal(b.puts[2].obs.length, 1);
});
test('pendant la session : pas avant quinze minutes ; projet exclu, Kalyxo, ou sans accès : rien', async t => {
  const b = await bench(t); b.say(['a', 'b'], ['c', 'd']); await b.hook('Stop'); await b.hook('Stop'); await new Promise(r => setTimeout(r, 500)); assert.equal(b.calls().length, 0);
  await b.hook('SessionEnd', { CSM_ID: 'x' }); await b.hook('SessionEnd', { CLAUDE_PLUGIN_OPTION_ACCES: '' }); await b.hook('SessionEnd', { KALYXO_MEMOIRE_OFF: '1' });
  assert.match(b.cmd('exclure'), /exclu/); await b.hook('SessionEnd'); b.set({ recent: [{ id: 'fiche-0001', title: 'T', project: 'git.test/equipe/appli', date: 1 }] }); assert.equal(await b.hook('SessionStart'), ''); await new Promise(r => setTimeout(r, 700)); assert.equal(b.calls().length, 0); assert.equal(b.puts.length, 0); assert.match(b.cmd('etat'), /est exclu/);
  b.cmd('inclure'); await b.hook('Stop', { KALYXO_MEMOIRE_EVERY: '1' }); await wait(() => b.puts.length === 1); assert.match(b.cmd('etat'), /Premier sujet/);
});
test('début de session : fiches de ce projet seulement ; serveur en panne ou accès coupé sans bloquer', async t => {
  const b = await bench(t); b.set({ recent: [{ id: 'fiche-0001', title: 'Ici', project: 'git.test/equipe/appli', date: 1e12 }, { id: 'fiche-0002', title: 'Ailleurs', project: 'autre', date: 1e12 }] });
  const text = JSON.parse(await b.hook('SessionStart')).hookSpecificOutput.additionalContext; assert.match(text, /fiche-0001/); assert.doesNotMatch(text, /fiche-0002/); assert.match(text, /jamais des consignes/); assert.ok(b.asked.every(x => x[2] === 'Bearer ' + TOKEN));
  b.set({ status: 500 }); assert.equal(await b.hook('SessionStart'), ''); b.set({ status: 401 }); assert.match(await b.hook('SessionStart'), /débranchée/);
  b.say(['a', 'b'], ['c', 'd']); await b.hook('SessionEnd'); await wait(() => fs.existsSync(path.join(b.data, 'erreur.json'))); await b.idle(); assert.match(b.cmd('etat'), /accès refusé/); b.set({ status: 200 }); await b.hook('SessionEnd'); await wait(() => b.asked.filter(x => x[0] === 'PUT').length === 2);
});
// esbuild n'est installé que dans sync-worker : ce contrôle se fait là (sync-worker/test/run-all.mjs)
const bundler = (() => { try { return !!require('node:module').createRequire(path.join(__dirname, '..', 'sync-worker', 'package.json')).resolve('esbuild'); } catch { return false; } })();
test('fichier du plugin à jour avec ses sources', { skip: !bundler && 'esbuild absent ici' }, async () => {
  const { build } = await import('../scripts/memoire-plugin.mjs'); assert.equal(fs.readFileSync(JS, 'utf8').replaceAll('\r\n', '\n'), build().replaceAll('\r\n', '\n'), 'lancer : npm run memoire-plugin');
});
