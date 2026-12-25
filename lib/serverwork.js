'use strict';
// Kalyxo hébergé (CSM_SERVER=1) : sessions reçues d'un ordinateur (lib/serverlink.js) et rendues. Un envoi devient un dossier de
// projet et une session ; le retour donne les commits faits ici (git bundle) et la discussion. Rien n'est effacé au retour.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { git } = require('./git');
const { writeArchive } = require('./transfer');
const T = require('./servertext');

const MAX = 1024 ** 3, NAME = /^\w[\w.-]{0,99}$/;
const slug = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'session';

module.exports = function serverwork(ctx) {
  if (process.env.CSM_SERVER !== '1') return;
  const { route, json, sessions, DATA, readBody } = ctx;
  const root = path.join(os.homedir(), 'projets'), FILE = path.join(DATA, 'travaux.json');
  let works = {}; try { works = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* aucun */ }
  const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(works), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
  const g = (dir, args, o) => git(dir, ['-c', 'user.name=Kalyxo', '-c', 'user.email=kalyxo@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], o);
  const of = id => (Object.hasOwn(works, id) && sessions.get(id)) || null;

  route('POST', /^\/api\/server\/work$/, async ({ req, res }) => {
    fs.mkdirSync(root, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(root, '.recu-'));
    let dir = '';
    try {
      let n = 0;
      await pipeline(req, async function* (src) { for await (const c of src) { n += c.length; if (n > MAX) throw new Error('envoi trop gros'); yield c; } }, fs.createWriteStream(path.join(tmp, 'paquet.tgz')));
      const inside = path.join(tmp, 'x'); fs.mkdirSync(inside);
      await new Promise((ok, ko) => execFile('tar', ['-xzf', path.join(tmp, 'paquet.tgz'), '-C', inside, '--no-same-owner'], e => (e ? ko(new Error('envoi illisible')) : ok())));
      const sent = JSON.parse(fs.readFileSync(path.join(inside, 'envoi.json'), 'utf8'));
      const repos = (sent.repos || []).filter(r => NAME.test(r.name || '') && /^[0-9a-f]{40,64}$/.test(r.head || ''));
      if (sent.format !== 1) throw new Error('mets Kalyxo à jour sur le serveur ou sur l’ordinateur');
      const again = Object.keys(works).find(id => sent.key && works[id].key === sent.key && sessions.has(id));
      if (again) return json(res, 200, { id: again }); // même envoi, réponse perdue la première fois
      const name = String(sent.name || 'session').slice(0, 80), base = slug(name);
      dir = path.join(root, base); for (let i = 2; fs.existsSync(dir); i++) dir = path.join(root, `${base}-${i}`);
      fs.rmSync(path.join(inside, 'envoi.json')); fs.writeFileSync(path.join(inside, 'CLAUDE.md'), T.GUIDE);
      const conv = path.join(inside, 'conversation.jsonl'), has = /^[0-9a-f-]{36}$/.test(sent.conversation || '') && fs.existsSync(conv);
      if (has) {
        const to = path.join(os.homedir(), '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'));
        const old = ctx.transcriptPath(sent.conversation); // envoi précédent de la même conversation : gardé à côté
        if ([...sessions.values()].some(x => x.claudeSessionId === sent.conversation && x.pty)) throw new Error('cette conversation est déjà ouverte sur le serveur');
        if (old) fs.renameSync(old, `${old}.${Date.now()}.ancien`);
        for (const x of sessions.values()) if (x.claudeSessionId === sent.conversation) x.claudeSessionId = null;
        fs.mkdirSync(to, { recursive: true }); fs.renameSync(conv, path.join(to, `${sent.conversation}.jsonl`));
      }
      fs.renameSync(inside, dir);
      const s = ctx.createSession({ name, cwd: dir, named: true, args: ['opus', 'sonnet', 'haiku'].includes(sent.model) ? `--model ${sent.model}` : '', resume: has ? sent.conversation : undefined, initialPrompt: has ? T.MOVED(dir) : T.START });
      works[s.id] = { dir, key: String(sent.key || ''), repos: repos.map(r => ({ name: r.name, head: r.head })), at: Date.now() }; save();
      json(res, 200, { id: s.id });
    } catch (e) { json(res, 400, { error: e.message }); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  route('GET', /^\/api\/server\/work\/(\w+)$/, async ({ res, m }) => { const s = of(m[1]); if (s) json(res, 200, { status: s.status, message: s.message || '' }); else json(res, 404, { error: 'session absente du serveur' }); });

  route('POST', /^\/api\/server\/work\/(\w+)\/return$/, async ({ req, res, m }) => {
    await readBody(req);
    const s = of(m[1]); if (!s) return json(res, 404, { error: 'session absente du serveur' });
    if (s.status === 'working' || s.status === 'starting') return json(res, 409, { error: 'Claude travaille encore sur le serveur : attends la fin' });
    if (s.pty) await ctx.pauseAndSave(s); // plus rien ne s'ajoute pendant le retour
    const w = works[s.id], tmp = fs.mkdtempSync(path.join(DATA, 'retour-'));
    try {
      const recs = [], known = w.repos.map(r => r.name), depots = path.join(w.dir, 'depots');
      const dirs = d => { try { return fs.readdirSync(d); } catch { return []; } };
      const rest = [...dirs(depots).filter(f => !known.includes(f)).map(f => `depots/${f}`), ...dirs(w.dir).filter(f => !['depots', 'CLAUDE.md', 'DISCUSSION.md', '.claude'].includes(f))];
      for (const r of w.repos) {
        const dir = path.join(depots, r.name); if (!fs.existsSync(path.join(dir, '.git'))) { rest.push(`depots/${r.name} (déplacé ou supprimé)`); continue; }
        await g(dir, ['add', '-A']);
        if ((await g(dir, ['diff', '--cached', '--quiet'], { allowFail: true })).code) await g(dir, ['commit', '-q', '--no-verify', '-m', 'Travail non commité sur le serveur']);
        // toutes les branches qui ont avancé, celle en cours d'abord ; commit du départ compris (l'ordinateur n'a que celui d'avant)
        const head = (await g(dir, ['rev-parse', 'HEAD'])).out.trim(), refs = (await g(dir, ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads'])).out.trim().split('\n').map(l => l.split(' ')).filter(x => x[1] && !x[1].startsWith('refs/heads/kalyxo-retour'));
        const base = (await g(dir, ['rev-list', '--max-parents=0', r.head], { allowFail: true })).out.trim().split('\n').filter(Boolean);
        const tips = [...new Set([head, ...refs.map(x => x[0])])].filter(t => t !== r.head && !base.includes(t)).slice(0, 30);
        if (!tips.length) continue;
        const names = [];
        for (const [i, t] of tips.entries()) { const n = `refs/heads/kalyxo-retour${i ? `-${i}` : ''}`; await g(dir, ['update-ref', n, t]); names.push(n); }
        const f = path.join(tmp, `${recs.length}.bundle`);
        await g(dir, ['bundle', 'create', '-q', f, ...names, ...base.map(x => '^' + x)]);
        for (const n of names) await g(dir, ['update-ref', '-d', n]);
        const size = fs.statSync(f).size; recs.push({ h: { k: 'code', name: r.name }, data: { fd: fs.openSync(f, 'r'), size } });
      }
      const file = s.claudeSessionId && ctx.transcriptPath(s.claudeSessionId), talk = await T.clean(file || '');
      recs.unshift({ h: { k: 'suite', rest }, data: Buffer.from(talk.text || 'Aucun échange.') }); recs.push({ h: { k: 'end' } });
      const out = path.join(tmp, 'retour.csmx');
      await writeArchive(out, '', (async function* () { yield* recs; })());
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': fs.statSync(out).size });
      await pipeline(fs.createReadStream(out), res);
    } catch (e) { if (res.headersSent) res.destroy(); else json(res, 500, { error: e.message }); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  // reçu en entier par l'ordinateur : arrêtée ici, gardée au cas où
  route('POST', /^\/api\/server\/work\/(\w+)\/done$/, async ({ req, res, m }) => {
    await readBody(req);
    const s = of(m[1]); if (!s) return json(res, 404, { error: 'session absente du serveur' });
    if (s.pty) await ctx.pauseAndSave(s);
    json(res, 200, {});
  });
};
