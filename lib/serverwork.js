'use strict';
// Kalyxo hébergé (CSM_SERVER=1) : sessions reçues d'un ordinateur (lib/serverlink.js) et rendues. Un envoi devient un dossier de
// projet et une session ; le retour donne les commits faits ici (git bundle) et la discussion. Rien n'est effacé au retour.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { pipeline } = require('node:stream/promises');
const { git } = require('./git');
const { tar } = require('./tar');
const { writeArchive } = require('./transfer');
const F = require('./serverfiles');
const T = require('./servertext');
const { renderEntry } = require('./history-render');
const B = require('./serverborn');

const MAX = 1024 ** 3, NAME = /^\w[\w.-]{0,99}$/;
const slug = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').split(/\W+/).filter(Boolean).join('-').toLowerCase().slice(0, 40) || 'session';
const NOT_FOUND = { error: 'session absente du serveur' };
const HOLD = 35 * 60e3; // reprise commencée par un ordinateur : réservée le temps d'un retour
const CHUNK = 8 * 1024 * 1024, TAIL = 4096;
const list = d => { try { return fs.readdirSync(d); } catch { return []; } };
const lines = r => r.out.trim().split('\n').filter(Boolean);
const g = (dir, args, o) => git(dir, ['-c', 'user.name=Kalyxo', '-c', 'user.email=kalyxo@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], o);

// partie d'un fichier : { data, size } ; data finit toujours sur une ligne entière, et n'est vide que s'il n'en reste aucune (une ligne
// plus longue que max, image ou document collé, est lue en entier)
const LINE_MAX = 128 * 1024 * 1024;
function part(file, from, max) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    for (let want = max; ; want *= 4) {
      const b = Buffer.alloc(Math.max(0, Math.min(want, size - from))), n = b.length ? fs.readSync(fd, b, 0, b.length, from) : 0, end = n ? b.lastIndexOf(10, n - 1) + 1 : 0;
      if (end || from + want >= size) return { size, data: b.subarray(0, end) };
      if (want >= LINE_MAX) throw new Error('un message de cette conversation est trop gros pour être envoyé');
    }
  } finally { fs.closeSync(fd); }
}
// empreinte de la fin de la partie déjà connue de l'autre côté : même conversation, ou non
function tailHash(file, end) {
  const from = Math.max(0, end - TAIL), fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(end - from); const n = fs.readSync(fd, b, 0, b.length, from); return n === b.length ? crypto.createHash('sha256').update(b).digest('hex') : ''; } finally { fs.closeSync(fd); }
}

// code d'un dépôt : toutes les branches qui ont avancé, celle en cours d'abord, en un paquet git ; '' : rien de neuf
async function bundle(dir, { head: sentHead, plain }, file) {
  await g(dir, ['add', '-A', ...(plain ? ['-f'] : [])]);
  if ((await g(dir, ['diff', '--cached', '--quiet'], { allowFail: true })).code) await g(dir, ['commit', '-q', '--no-verify', '-m', 'Travail non commité sur le serveur']);
  const head = (await g(dir, ['rev-parse', 'HEAD'])).out.trim(), refs = lines(await g(dir, ['for-each-ref', '--format=%(objectname)', '--exclude=refs/heads/kalyxo-retour*', 'refs/heads']));
  // commit du départ compris : l'ordinateur n'a que celui d'avant
  const base = lines(await g(dir, ['rev-list', '--max-parents=0', sentHead], { allowFail: true }));
  const tips = [...new Set([head, ...refs])].filter(t => t !== sentHead && !base.includes(t)).slice(0, 30);
  if (!tips.length) return '';
  const names = tips.map((_, i) => 'refs/heads/kalyxo-retour' + (i ? '-' + i : ''));
  for (const [i, n] of names.entries()) await g(dir, ['update-ref', n, tips[i]]);
  await g(dir, ['bundle', 'create', '-q', file, ...names, ...(plain ? [] : base.map(x => '^' + x))]); // dossier ordinaire : l'ordinateur n'a pas le dépôt de départ
  for (const n of names) await g(dir, ['update-ref', '-d', n]);
  return file;
}

// fichiers faits hors des dossiers envoyés : réunis en un petit dépôt ; '' : aucun
async function others(dir, extra, tmp) {
  const to = path.join(tmp, 'autres');
  fs.mkdirSync(to);
  for (const f of extra) fs.cpSync(path.join(dir, f), path.join(to, f.replace(/^depots\//, '')), { recursive: true, verbatimSymlinks: true, filter: p => !['.git', 'node_modules'].includes(path.basename(p)) });
  if (!F.walk(to).length) return '';
  const g2 = await F.newRepo(to), file = path.join(tmp, 'autres.bundle');
  await F.commitAll(g2, 'Fichiers faits sur le serveur');
  await g2(['update-ref', 'refs/heads/kalyxo-retour', 'HEAD']);
  await g2(['bundle', 'create', '-q', file, 'refs/heads/kalyxo-retour']);
  return file;
}

// conversation en texte simple, comme dans le terminal mais sans ses commandes ni ses couleurs ; la fin seulement si elle est longue
const TALK_MAX = 1e6;
async function talkText(file) {
  const out = []; let size = 0;
  for await (const line of readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })) {
    if (line.length > 4e6 || !/"user"|"assistant"/.test(line)) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const t = renderEntry(o).join('\n').replace(/\p{Cc}\[\d*m/gu, '').replace(/\r/g, '').replace(/[^\P{Cc}\n\t]/gu, '');
    if (!t) continue;
    out.push(t); size += t.length;
    while (size > TALK_MAX && out.length > 1) size -= out.shift().length;
  }
  return out.join('\n').slice(-TALK_MAX).trim();
}

module.exports = function serverwork(ctx) {
  if (process.env.CSM_SERVER !== '1') return;
  const { route, json, sessions, DATA, readBody } = ctx;
  const root = path.join(os.homedir(), 'projets'), FILE = path.join(DATA, 'travaux.json');
  let works = {}; try { works = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* aucun */ }
  const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(works), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
  // works : session venue d'un ordinateur (même identifiant), ou née ici et réservée par celui qui la reprend (born)
  const locked = (s, w) => !!s?.lock || [s?.claudeSessionId, w?.conversation].some(c => c && ctx.conversationLocked?.(c)); // fermée depuis : toujours verrouillée
  function live(id) {
    const w = Object.hasOwn(works, id) ? works[id] : null;
    if (!w?.born) return sessions.get(id);
    return sessions.get(w.session) || [...sessions.values()].find(s => s.claudeSessionId === w.conversation);
  }
  function of(id) {
    if (!Object.hasOwn(works, id)) return null;
    const s = live(id), w = works[id];
    if (!w.born) return s || null;
    return s || { id, claudeSessionId: w.conversation, status: 'idle', message: '' }; // fermée ici : sa conversation suffit
  }
  // session d'une demande de l'ordinateur ; absente ou verrouillée ici : réponse faite, null
  function get(res, id) {
    const s = of(id), no = s && locked(s, works[id]);
    if (s && !no) return s;
    json(res, no ? 423 : 404, no ? { error: 'session verrouillée sur le serveur : retire d’abord son mot de passe là-bas' } : NOT_FOUND);
    return null;
  }
  // conversations reparties sur un ordinateur : plus proposées aux autres, sauf si elles reviennent
  const GONE = path.join(DATA, 'parties.json');
  let gone = [], ended = []; try { const v = JSON.parse(fs.readFileSync(GONE, 'utf8')); if (Array.isArray(v.gone) && Array.isArray(v.ended)) ({ gone, ended } = v); } catch { /* aucune */ }
  // conversation d'une session : l'actuelle, ou celle d'avant si /clear vient d'en ouvrir une où rien n'est encore écrit ; '' : aucune
  const talkOf = (s, w) => [s.claudeSessionId, w?.last].find(c => c && ctx.transcriptPath(c)) || '';
  function markGone(cids, id) { // ended : retours finis, si la réponse s'est perdue et que l'ordinateur redemande
    const all = cids.filter(Boolean);
    gone = [...gone.filter(x => !all.includes(x)), ...new Set(all)].slice(-5000); ended = [...ended, id].slice(-500);
    fs.writeFileSync(GONE + '.tmp', JSON.stringify({ gone, ended }), { mode: 0o600 }); fs.renameSync(GONE + '.tmp', GONE);
  }

  // une seule session partout : celle qui repart sur l'ordinateur, ou qui revient ici, quitte la liste. Rien n'est effacé :
  // son dossier va dans projets/.anciens, sa conversation reste dans l'Historique
  async function retire(id) {
    const s = live(id), w = works[id];
    if (s?.pty) await ctx.pauseAndSave(s);
    if (s) { ctx.killSession(s); sessions.delete(s.id); ctx.persist(); ctx.broadcast({ t: 'removed', id: s.id }); ctx.emit('removed', s); }
    markGone([s?.claudeSessionId, w?.conversation, w?.last], id); delete works[id]; save();
    if (w?.born) return; // son dossier peut servir à d'autres sessions
    if (!w || !fs.existsSync(w.dir) || path.dirname(w.dir) !== root) return;
    const old = path.join(root, '.anciens');
    fs.mkdirSync(old, { recursive: true });
    fs.renameSync(w.dir, path.join(old, `${path.basename(w.dir)}-${Date.now()}`));
  }

  // paquet reçu, limité en taille, puis déplié dans un dossier à part
  async function receive(req, tmp) {
    let n = 0;
    const file = path.join(tmp, 'paquet.tgz'), inside = path.join(tmp, 'x');
    await pipeline(req, async function* (src) {
      for await (const c of src) {
        n += c.length;
        if (n > MAX) throw new Error('envoi trop gros');
        yield c;
      }
    }, fs.createWriteStream(file));
    fs.mkdirSync(inside);
    await tar(['-xzf', 'paquet.tgz', '-C', 'x', '--no-same-owner'], tmp).catch(() => { throw new Error('envoi illisible'); });
    const sent = JSON.parse(fs.readFileSync(path.join(inside, 'envoi.json'), 'utf8'));
    if (sent.format !== 1) throw new Error('mets Kalyxo à jour sur le serveur ou sur l’ordinateur');
    fs.rmSync(path.join(inside, 'envoi.json'));
    return { sent, inside };
  }
  function freeDir(name) {
    const base = slug(name); let n = 1, dir = path.join(root, base);
    while (fs.existsSync(dir)) { n++; dir = path.join(root, `${base}-${n}`); }
    return dir;
  }
  // conversation complète rangée là où Claude Code la cherche ; un envoi précédent de la même est gardé à côté
  function placeConversation(inside, dir, id) {
    const conv = path.join(inside, 'conversation.jsonl');
    if (!/^[0-9a-f-]{36}$/.test(id || '') || !fs.existsSync(conv)) return '';
    const same = [...sessions.values()].filter(x => x.claudeSessionId === id), old = ctx.transcriptPath(id), to = path.join(os.homedir(), '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'));
    if (same.some(x => x.pty)) throw new Error('cette conversation est déjà ouverte sur le serveur');
    if (old) fs.renameSync(old, `${old}.${Date.now()}.ancien`);
    for (const x of same) x.claudeSessionId = null;
    fs.mkdirSync(to, { recursive: true }); fs.renameSync(conv, path.join(to, `${id}.jsonl`));
    return id;
  }
  // mémoire IA d'ici, en lecture : la liste, puis les fiches demandées (lib/servercards.js) ; sessions verrouillées exclues
  route('GET', /^\/api\/server\/cards$/, async ({ res, url }) => {
    const all = ctx.memai?.list() || [], ids = new Set((url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 50));
    json(res, 200, { cards: ids.size ? all.filter(e => ids.has(e.id)) : all.map(e => ({ id: e.id, updated: e.updated, ...(e.forgotten ? { forgotten: true } : {}) })) });
  });
  // conversations d'ici, en lecture seule, pour l'Historique de l'ordinateur ; jamais celles d'une session verrouillée
  const talks = () => ctx.history().filter(h => (!gone.includes(h.id) || [...sessions.values()].some(s => s.claudeSessionId === h.id)) && !ctx.conversationLocked?.(h.id) && !ctx.memai?.hidden?.(h.id));
  route('GET', /^\/api\/server\/talks$/, async ({ res }) => json(res, 200, { talks: talks().slice(0, 400).map(({ id, title, cwd, branch, lastPrompt, mtime }) => ({ id, title, cwd, branch, lastPrompt, mtime })) }));
  route('GET', /^\/api\/server\/talks\/([0-9a-f-]{36})$/, async ({ res, m }) => {
    const h = talks().find(x => x.id === m[1]), file = h && ctx.transcriptPath(h.id);
    if (!file) return json(res, 404, { error: 'conversation absente du serveur' });
    return json(res, 200, { id: h.id, title: h.title, text: await talkText(file) });
  });
  // « Reprendre ici » d'une conversation née sur le serveur : réservée à un seul ordinateur (by) ; rien ne part ni ne s'arrête encore
  route('POST', /^\/api\/server\/talks\/([0-9a-f-]{36})\/take$/, async ({ req, res, m }) => {
    const cid = m[1], by = String((await readBody(req)).by || ''), h = talks().find(x => x.id === cid);
    if (!/^[\w-]{8,60}$/.test(by)) return json(res, 400, { error: 'demande incomplète' });
    if (!h || !ctx.transcriptPath(cid)) return json(res, 404, { error: 'conversation absente du serveur' });
    // reprise relancée par le même ordinateur : la même session, même si /clear lui a donné un autre identifiant depuis
    const again = Object.keys(works).find(id => works[id].born && works[id].conversation === cid && works[id].by === by);
    const find = () => [...sessions.values()].find(s => s.claudeSessionId === cid) || (again && Object.hasOwn(works, again) && live(again)) || undefined, folder = await B.folderOf(find()?.cwd || h.cwd || '', DATA).catch(() => null), s = find();
    if (s && Object.hasOwn(works, s.id)) return json(res, 409, { error: 'cette session vient d’un autre ordinateur : reprends-la depuis celui-là' });
    if (['working', 'starting', 'attention'].includes(s?.status) && s.pty) return json(res, 409, { error: 'Claude travaille encore sur le serveur : attends la fin' });
    const held = Object.keys(works).filter(id => works[id].born && works[id].conversation === cid), other = held.find(id => works[id].by !== by && Date.now() - works[id].at < HOLD);
    if (other) return json(res, 409, { error: 'un autre ordinateur est en train de la reprendre' });
    const id = held.find(x => works[x].by === by) || crypto.randomBytes(6).toString('hex');
    for (const x of held) if (x !== id) delete works[x];
    works[id] = { born: true, conversation: cid, session: s?.id || '', by, folder, repos: [], last: cid, at: Date.now() }; save();
    return json(res, 200, { id, name: s?.name || h.title, git: !!folder?.git, folder: !!folder });
  });
  // reprise abandonnée : la session reste ici, comme avant
  route('POST', /^\/api\/server\/work\/(\w+)\/release$/, async ({ req, res, m }) => {
    await readBody(req);
    if (ended.includes(m[1]) || works[m[1]]?.ending) return json(res, 200, { gone: true }); // déjà partie : l'ordinateur a la seule copie proposée
    if (!Object.hasOwn(works, m[1]) || !works[m[1]].born) return json(res, 404, NOT_FOUND);
    delete works[m[1]]; save();
    return json(res, 200, {});
  });
  route('POST', /^\/api\/server\/work$/, async ({ req, res }) => {
    fs.mkdirSync(root, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(root, '.recu-'));
    try {
      const { sent, inside } = await receive(req, tmp);
      const again = Object.keys(works).find(id => sent.key && works[id].key === sent.key && sessions.has(id));
      if (again) return json(res, 200, { id: again }); // même envoi, réponse perdue la première fois
      const before = Object.keys(works).filter(id => sent.origin && works[id].origin === sent.origin);
      if (before.some(id => sessions.get(id)?.status === 'working')) throw new Error('Claude travaille encore sur le serveur : attends la fin');
      for (const id of before) await retire(id); // envoyée une nouvelle fois : elle remplace la précédente
      const name = String(sent.name || 'session').slice(0, 80), dir = freeDir(name);
      const repos = (sent.repos || []).filter(r => NAME.test(r.name || '') && /^[0-9a-f]{40,64}$/.test(r.head || '')).map(r => ({ name: r.name, head: r.head, plain: r.plain === true }));
      fs.writeFileSync(path.join(inside, 'CLAUDE.md'), T.GUIDE);
      const conv = placeConversation(inside, dir, sent.conversation);
      fs.renameSync(inside, dir);
      const s = ctx.createSession({ name, cwd: dir, named: true, args: ['opus', 'sonnet', 'haiku'].includes(sent.model) ? `--model ${sent.model}` : '', resume: conv || undefined, initialPrompt: conv ? T.MOVED(dir) : T.START });
      works[s.id] = { dir, origin: String(sent.origin || ''), key: String(sent.key || ''), repos, last: conv, at: Date.now() }; save();
      return json(res, 200, { id: s.id });
    } catch (e) { return json(res, 400, { error: e.message }); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  route('GET', /^\/api\/server\/work\/(\w+)$/, async ({ res, m }) => { const s = get(res, m[1]); if (s) json(res, 200, { status: s.status, message: s.message || '' }); });

  // suite de la conversation : octets ajoutés après `from`, si l'ordinateur a bien le même début (empreinte de sa fin). Une
  // conversation nouvelle (/clear) est rendue depuis le début, avec son identifiant
  route('GET', /^\/api\/server\/work\/(\w+)\/conversation$/, async ({ res, m, url }) => {
    const s = get(res, m[1]); if (!s) return;
    const w = works[m[1]], id = talkOf(s, w), file = id && ctx.transcriptPath(id), q = url.searchParams, known = q.get('id') === id, from = known ? Number(q.get('from')) : 0;
    if (!file) return json(res, 200, { id: '', status: s.status });
    if (!Number.isSafeInteger(from) || from < 0 || from > fs.statSync(file).size || (from && tailHash(file, from) !== q.get('tail'))) return json(res, 409, { error: 'les deux historiques ont divergé' });
    if (w.last !== id) { w.last = id; save(); }
    const { data, size } = part(file, from, CHUNK);
    return json(res, 200, { id, status: s.status, from, more: from + data.length < size && data.length > 0, data: data.toString('base64') });
  });

  route('POST', /^\/api\/server\/work\/(\w+)\/return$/, async ({ req, res, m }) => {
    const asked = await readBody(req);
    const s = get(res, m[1]); if (!s) return;
    if (['working', 'starting'].includes(s.status)) return json(res, 409, { error: 'Claude travaille encore sur le serveur : attends la fin' });
    if (sessions.has(s.id)) { delete s.sleeping; await ctx.pauseAndSave(s); } // plus rien ne s'ajoute pendant le retour ; en veille, l'afficher la réveillerait
    const w = works[m[1]], tmp = fs.mkdtempSync(path.join(DATA, 'retour-')), depots = path.join(w.dir || tmp, 'depots');
    if (w.born) { w.at = Date.now(); save(); }
    try {
      const recs = [], known = new Set(w.repos.map(r => r.name)), usual = new Set(['depots', 'CLAUDE.md', 'DISCUSSION.md', '.claude']);
      const extra = [...list(depots).filter(f => !known.has(f)).map(f => `depots/${f}`), ...list(w.dir || '').filter(f => !usual.has(f))], rest = [];
      if (w.born && w.folder) {
        try { const p = await B.pack(w.folder, tmp, MAX * 0.9); rest.push(...p.rest); recs.push({ h: { k: 'code', name: B.NAME }, data: { fd: fs.openSync(p.file, 'r'), size: fs.statSync(p.file).size } }); }
        catch (e) { console.error('[retour] dossier', e.message); rest.push(path.basename(w.folder.dir)); } // trop gros ou illisible : resté ici, et signalé
      }
      for (const r of w.repos) {
        const dir = path.join(depots, r.name);
        if (!fs.existsSync(path.join(dir, '.git'))) { rest.push(`depots/${r.name} (déplacé ou supprimé)`); continue; }
        const f = await bundle(dir, r, path.join(tmp, `${recs.length}.bundle`));
        if (f) recs.push({ h: { k: 'code', name: r.name }, data: { fd: fs.openSync(f, 'r'), size: fs.statSync(f).size } });
      }
      if (w.born && !w.folder) rest.push('dossier de la session');
      if (asked?.files !== true) rest.push(...extra); // Kalyxo d'avant la 3.145 : il refuserait ces fichiers
      else if (extra.length) {
        try {
          const f = await others(w.dir, extra, tmp);
          if (f) recs.push({ h: { k: 'code', name: 'autres-fichiers' }, data: { fd: fs.openSync(f, 'r'), size: fs.statSync(f).size } });
        } catch (e) { console.error('[retour] autres fichiers', e.message); rest.push(...extra); } // trop gros : laissés ici, et signalés
      }
      const talk = await T.clean(ctx.transcriptPath(talkOf(s, w)) || '');
      const all = [{ h: { k: 'suite', rest }, data: Buffer.from(talk.text || 'Aucun échange.') }, ...recs, { h: { k: 'end' } }], out = path.join(tmp, 'retour.csmx');
      await writeArchive(out, '', (async function* () { yield* all; })());
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': fs.statSync(out).size });
      await pipeline(fs.createReadStream(out), res);
    } catch (e) { if (res.headersSent) res.destroy(); else json(res, 500, { error: e.message }); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  // l'ordinateur a-t-il toute la conversation ? proof : { id, size, tail } de sa copie. Sinon elle reste ici
  function same(s, w, p) {
    const id = talkOf(s, w), file = ctx.transcriptPath(id);
    if (['working', 'starting'].includes(s.status)) return false;
    if (!file) return true; // rien d'écrit ici : rien à perdre
    if (p.id !== id || !Number.isSafeInteger(p.size) || p.size < 0 || p.size > fs.statSync(file).size) return false;
    return (!p.size || tailHash(file, p.size) === p.tail) && !part(file, p.size, CHUNK).data.length;
  }
  // reçu en entier par l'ordinateur (ou copie abandonnée) : elle n'est plus que là-bas
  route('POST', /^\/api\/server\/work\/(\w+)\/done$/, async ({ req, res, m }) => {
    const { proof } = await readBody(req);
    if (!Object.hasOwn(works, m[1]) && ended.includes(m[1])) return json(res, 200, {}); // déjà fini, réponse perdue
    const s = get(res, m[1]); if (!s) return;
    if (proof && !same(s, works[m[1]], proof)) return json(res, 409, { error: 'la session a avancé sur le serveur pendant le retour : relance « Reprendre ici »' });
    works[m[1]].ending = true; // un abandon qui arrive maintenant est trop tard
    await retire(m[1]);
    return json(res, 200, {});
  });
};
module.exports.tailHash = tailHash;
