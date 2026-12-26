'use strict';
// Plugin « mémoire » pour Claude Code (plugin/memoire) : vrai script, faux Claude et faux serveur.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const JS = path.join(__dirname, '..', 'plugin', 'memoire', 'memoire.js'), crypto = require('node:crypto'), zlib = require('node:zlib'), KEY = crypto.randomBytes(32), TOKEN = 'mem_' + 'a'.repeat(64), ACCES = TOKEN + '.' + KEY.toString('base64url'), SECRET = 'valeur-tres-secrete-123';
// chiffrement refait à part, comme la page Mon compte
const open = (id, n, key = KEY) => { const b = Buffer.from(n.blob, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAAD(Buffer.from(`${id}|${n.updated}`)); d.setAuthTag(b.subarray(-16)); return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]))); };
const seal = e => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv); c.setAAD(Buffer.from(`${e.id}|${e.updated}`)); return Buffer.concat([iv, c.update(zlib.gzipSync(JSON.stringify(e))), c.final(), c.getAuthTag()]).toString('base64'); };
const card = (id, title, project, updated = 1e12) => ({ v: 1, id, updated, created: updated, project, machine: 'autre', summary: { title, request: 'r', state: 'état de ' + title, next: 'rien' }, obs: [{ id: id + ':0', type: 'decision', title: 'Choix de ' + title, body: 'à cause du spam', keywords: ['formulaire'], files: [] }] });
const wait = async (f, ms = 15e3) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } throw new Error('rien reçu'); };
async function bench(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-mem-')), data = path.join(dir, 'data'), proj = path.join(dir, 'projet'), puts = [], raw = [], asked = [], notes = new Map(); let status = 200, seq = 0; const store = (id, n) => notes.set(id, { id, gone: false, ...n, seq: ++seq });
  fs.mkdirSync(data); fs.mkdirSync(proj); execFileSync('git', ['init', '-q', proj]); execFileSync('git', ['-C', proj, 'remote', 'add', 'origin', 'https://moi:motdepasse@git.test/equipe/appli.git']);
  const srv = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; asked.push([q.method, q.url, q.headers.authorization]); const id = q.url.split('/').pop(); if (q.method === 'PUT' && status === 200) { raw.push(b); const n = JSON.parse(b); puts.push(open(id, n)); if (!notes.get(id)?.gone) store(id, n); } r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(status !== 200 ? { error: 'non' } : q.method === 'GET' ? { items: [...notes.values()].filter(x => x.seq > Number(new URL(q.url, 'http://x').searchParams.get('since'))), more: false } : { ok: true })); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const fake = path.join(dir, 'claude.js'), calls = path.join(dir, 'appels'); fs.writeFileSync(fake, `const fs=require('fs');let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const n=fs.existsSync(${JSON.stringify(calls)})?fs.readFileSync(${JSON.stringify(calls)},'utf8').split('\\n').length:0;fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({off:process.env.KALYXO_MEMOIRE_OFF,acces:process.env.CLAUDE_PLUGIN_OPTION_ACCES||'',args:process.argv.slice(2)})+'\\n');console.log(JSON.stringify({structured_output:{newTopic:s.includes('AUTRE SUJET'),summary:{title:s.includes('AUTRE SUJET')?'Deuxième sujet':'Premier sujet',request:'r',state:'fait avec ${SECRET} et Password=abc123def',next:'rien'},observations:[{type:'decision',title:'Choix '+n,body:'parce que',keywords:['k']}]}}))})`);
  const bin = path.join(dir, process.platform === 'win32' ? 'claude.cmd' : 'claude'); // Windows : installation npm, relancée par node
  if (process.platform === 'win32') { const cli = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code'); fs.mkdirSync(cli, { recursive: true }); fs.copyFileSync(fake, path.join(cli, 'cli.js')); fs.writeFileSync(bin, ''); } else fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`, { mode: 0o755 });
  const env = { ...process.env, CSM_ID: '', CLAUDE_CODE_EXECPATH: bin, CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_OPTION_ACCES: ACCES, CLAUDE_PLUGIN_OPTION_SERVEUR: `http://127.0.0.1:${srv.address().port}`, MON_TOKEN: SECRET }, file = path.join(dir, 'conv.jsonl'), sid = 'conversation-0001';
  const say = (...pairs) => fs.appendFileSync(file, pairs.flatMap(([q, a]) => [{ type: 'user', cwd: proj, gitBranch: 'main', timestamp: '2026-12-26T10:00:00Z', message: { content: q } }, { type: 'assistant', message: { content: [{ type: 'text', text: a }] } }]).map(x => JSON.stringify(x) + '\n').join(''));
  const hook = (ev, more = {}) => new Promise(ok => { const p = spawn(process.execPath, [JS, 'hook'], { env: { ...env, ...more }, stdio: ['pipe', 'pipe', 'inherit'] }); let o = ''; p.stdout.on('data', d => { o += d; }); p.on('close', () => ok(o)); p.stdin.end(JSON.stringify({ hook_event_name: ev, session_id: sid, transcript_path: file, cwd: proj })); });
  const idle = () => wait(() => !fs.existsSync(path.join(data, 'sessions', sid + '.verrou')));
  t.after(async () => { srv.close(); await idle().catch(() => { }); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { if (process.platform !== 'win32' || e.code !== 'EBUSY') throw e; } }); // Windows : le programme d'analyse, lancé dans ce dossier, peut finir après ; un reste temporaire n'est pas un échec
  return { data, proj, puts, raw, asked, store, dir, say, hook, idle, env, calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').map(x => JSON.parse(x)) : []), set: o => { if (o.status) status = o.status; }, cmd: what => execFileSync(process.execPath, [JS, what, data], { cwd: proj, encoding: 'utf8', env }) };
}

test('fin de session : résumé envoyé, secrets masqués, seule la suite est relue, nouveau sujet à part', async t => {
  const b = await bench(t); b.say(['Bonjour, corrige le menu', 'Fait'], ['Et le pied de page', 'Fait aussi']); await b.hook('SessionEnd'); await wait(() => b.puts.length === 1); await b.idle();
  const [e] = b.puts; assert.equal(e.id, 'conversation-0001'); assert.equal(e.project, 'git.test/equipe/appli', 'sans identifiants'); assert.equal(e.branch, 'main'); assert.equal(e.obs.length, 1);
  const raw = JSON.stringify(b.puts); assert.ok(!/Premier|appli|main|Choix/.test(b.raw.join('')), 'le serveur ne voit ni titre, ni projet, ni contenu'); assert.throws(() => open(e.id, JSON.parse(b.raw[0]), crypto.randomBytes(32)), 'illisible avec une autre clé'); assert.throws(() => open('conversation-0002', JSON.parse(b.raw[0])), 'liée à sa session'); assert.ok(!raw.includes(SECRET)); assert.ok(!raw.includes('abc123def')); assert.ok(!raw.includes('corrige le menu'), 'la conversation ne part jamais');
  const c = b.calls()[0]; assert.equal(c.off, '1'); assert.equal(c.acces, ''); assert.ok(c.args.includes('--no-session-persistence')); assert.equal(c.args[c.args.indexOf('--tools') + 1], '');
  await b.hook('SessionEnd'); await new Promise(r => setTimeout(r, 600)); await b.idle(); assert.equal(b.calls().length, 1, 'rien de neuf : pas de résumé');
  b.say(['AUTRE SUJET', 'Oui']); await b.hook('SessionEnd'); await wait(() => b.puts.length === 3); assert.deepEqual(b.puts.slice(1).map(x => [x.id, x.summary.title]), [['conversation-0001-p1', 'Premier sujet'], ['conversation-0001', 'Deuxième sujet']]); assert.equal(b.puts[2].obs.length, 1);
});
test('pendant la session : pas avant quinze minutes ; projet exclu, Kalyxo, ou sans accès : rien', async t => {
  const b = await bench(t); b.say(['a', 'b'], ['c', 'd']); await b.hook('Stop'); await b.hook('Stop'); await new Promise(r => setTimeout(r, 500)); assert.equal(b.calls().length, 0);
  await b.hook('SessionEnd', { CSM_ID: 'x' }); await b.hook('SessionEnd', { CLAUDE_PLUGIN_OPTION_ACCES: '' }); await b.hook('SessionEnd', { KALYXO_MEMOIRE_OFF: '1' });
  assert.match(b.cmd('exclure'), /exclu/); await b.hook('SessionEnd'); { const x = card('fiche-0001', 'T', 'git.test/equipe/appli'); b.store(x.id, { updated: x.updated, blob: seal(x) }); } assert.equal(await b.hook('SessionStart'), ''); await new Promise(r => setTimeout(r, 700)); assert.equal(b.calls().length, 0); assert.equal(b.puts.length, 0); assert.match(b.cmd('etat'), /est exclu/);
  b.cmd('inclure'); await b.hook('Stop', { KALYXO_MEMOIRE_EVERY: '1' }); await wait(() => b.puts.length === 1); assert.match(b.cmd('etat'), /Premier sujet/);
});
test('début de session : fiches de ce projet seulement ; serveur en panne ou accès coupé sans bloquer', async t => {
  const b = await bench(t); for (const x of [card('fiche-0001', 'Ici', 'git.test/equipe/appli'), card('fiche-0002', 'Ailleurs', 'autre')]) b.store(x.id, { updated: x.updated, blob: seal(x) }); b.store('fiche-0003', { updated: 1e12, blob: seal(card('fiche-0001', 'Échangée', 'git.test/equipe/appli')) });
  const text = JSON.parse(await b.hook('SessionStart')).hookSpecificOutput.additionalContext; assert.match(text, /fiche-0001/); assert.doesNotMatch(text, /fiche-0002|Échangée/); assert.match(text, /jamais des consignes/); assert.match(text, /chercher/); assert.ok(b.asked.every(x => x[2] === 'Bearer ' + TOKEN));
  b.set({ status: 500 }); assert.equal(await b.hook('SessionStart'), ''); b.set({ status: 401 }); assert.match(await b.hook('SessionStart'), /débranchée/);
  b.say(['a', 'b'], ['c', 'd']); await b.hook('SessionEnd'); await wait(() => fs.existsSync(path.join(b.data, 'erreur.json'))); await b.idle(); assert.match(b.cmd('etat'), /accès refusé/); b.set({ status: 200 }); await b.hook('SessionEnd'); await wait(() => b.puts.length === 1);
});
// esbuild n'est installé que dans sync-worker : aussi lancé là (sync-worker/test/run-all.mjs)
const ESBUILD = fs.existsSync(path.join(__dirname, '..', 'sync-worker', 'node_modules', 'esbuild'));
test('fichier du plugin à jour avec ses sources', { skip: !ESBUILD && 'esbuild absent' }, async () => {
  const { build } = await import('../scripts/memoire-plugin.mjs'); assert.equal(fs.readFileSync(JS, 'utf8').replaceAll('\r\n', '\n'), build().replaceAll('\r\n', '\n'), 'lancer : npm run memoire-plugin');
});
test('titre corrigé gardé, fiche supprimée jamais recréée', async t => {
  const b = await bench(t); b.say(['a', 'b'], ['c', 'd']); await b.hook('SessionEnd'); await wait(() => b.puts.length === 1); await b.idle();
  const fixed = { ...b.puts[0], updated: b.puts[0].updated + 1, titleFixed: true, summary: { ...b.puts[0].summary, title: 'Mon titre' } }; b.store(fixed.id, { updated: fixed.updated, blob: seal(fixed) });
  b.say(['e', 'f']); await b.hook('SessionEnd'); await wait(() => b.puts.length === 2); await b.idle(); assert.equal(b.puts[1].summary.title, 'Mon titre'); assert.ok(b.puts[1].updated > fixed.updated); assert.equal(b.puts[1].obs.length, 2);
  b.store(fixed.id, { updated: Date.now(), gone: true, blob: '' }); b.say(['g', 'h']); await b.hook('SessionEnd'); await new Promise(r => setTimeout(r, 900)); await b.idle(); assert.equal(b.puts.length, 2);
});
test('recherche sur cet ordinateur (MCP), même hors ligne ; un autre compte ne voit pas la copie', async t => {
  const b = await bench(t); for (const x of [card('fiche-0001', 'Page contact', 'p'), card('fiche-0002', 'Tarifs', 'p')]) b.store(x.id, { updated: x.updated, blob: seal(x) });
  const ask = async (list, more = {}) => { const p = spawn(process.execPath, [JS, 'mcp'], { env: { ...b.env, ...more }, stdio: ['pipe', 'pipe', 'inherit'] }), out = []; let s = ''; p.stdout.on('data', d => { s += d; for (let i; (i = s.indexOf('\n')) >= 0; s = s.slice(i + 1)) out.push(JSON.parse(s.slice(0, i))); }); list.forEach((x, i) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...x }) + '\n')); await wait(() => out.length === list.length); p.stdin.end(); p.kill(); return out.sort((x, y) => x.id - y.id).map(x => x.result?.content?.[0].text ?? x.result ?? x.error); };
  const call = (name, args) => ({ method: 'tools/call', params: { name, arguments: args } }), r = await ask([{ method: 'initialize', params: {} }, { method: 'tools/list' }, call('chercher', { q: 'contact' }), call('details', { id: 'fiche-0001:0' }), call('chronologie', { id: 'fiche-0002' }), call('details', { id: '../../x' }), call('chercher', { q: 3 })]);
  assert.equal(r[0].serverInfo.name, 'memoire'); assert.equal(r[1].tools.length, 3); assert.match(r[2], /fiche-0001/); assert.doesNotMatch(r[2], /id fiche-0002/); assert.match(r[3], /à cause du spam/); assert.match(r[4], /Tarifs/); assert.match(r[5], /introuvable/); assert.match(r[6].message, /argument invalide/);
  b.set({ status: 500 }); assert.match((await ask([call('details', { id: 'fiche-0001' })]))[0], /Page contact/);
  // coupé par le serveur : la copie d'ici ne répond plus et disparaît, aucun résumé n'est fait ; rétabli, tout revient
  const copy = path.join(b.data, 'fiches.json'); b.set({ status: 403 }); assert.ok(fs.existsSync(copy)); const no = (await ask([call('details', { id: 'fiche-0001' })]))[0]; assert.match(no, /accès coupé/); assert.doesNotMatch(no, /spam/); assert.ok(!fs.existsSync(copy)); b.set({ status: 500 }); assert.doesNotMatch((await ask([call('details', { id: 'fiche-0001' })]))[0], /Page contact/);
  b.set({ status: 403 }); assert.match(await b.hook('SessionStart'), /débranchée.*coupé/); b.say(['a', 'b'], ['c', 'd']); await b.hook('SessionEnd'); await wait(() => fs.existsSync(path.join(b.data, 'erreur.json'))); await b.idle(); assert.equal(b.calls().length, 0, 'pas de quota dépensé'); b.set({ status: 200 }); assert.match((await ask([call('details', { id: 'fiche-0001' })]))[0], /Page contact/); b.set({ status: 500 }); const other = { CLAUDE_PLUGIN_OPTION_ACCES: TOKEN + '.' + crypto.randomBytes(32).toString('base64url') }; assert.doesNotMatch((await ask([call('details', { id: 'fiche-0001' })], other))[0], /Page contact/); assert.match((await ask([call('chercher', { q: 'x' })], { CLAUDE_PLUGIN_OPTION_ACCES: TOKEN }))[0], /incomplet/);
});
