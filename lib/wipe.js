'use strict';
// Effacement d'une machine (3.92, complété en 3.130) : ordinateur perdu, volé, ou rendu.
// - « Tout effacer » (Réglages › Sécurité) : CETTE machine seulement. Données de Kalyxo (sessions, coffre et secrets qu'il a
//   posés, mémoire, salons, identité, code de synchro, journaux, terminaux) et conversations de ses sessions ; au choix :
//   dossier Kalyxo Drive, compte Claude, ~/.claude, et l'application elle-même. Case à part : les données en ligne de l'espace.
//   Confirmation : taper EFFACER. Réservé à la machine elle-même (pas à distance).
// - Effacement à distance d'une AUTRE machine de l'espace : ordre posé sur le serveur de synchro
//   (sync-worker/src/security.js), exécuté par la machine visée à sa prochaine requête (410). Ordre du titulaire, donné depuis
//   l'app : tout, s'il est signé avec le code de synchro (lib/sync.js, wipeSign), que le serveur ne connaît pas. Sans signature
//   (administrateur du serveur, page web, anciennes versions) : données de Kalyxo et conversations de ses sessions seulement.
// - Qui peut demander : l'app seule. Le jeton de la page se lit sans mot de passe sur cette machine ; un ticket à usage unique,
//   remis par l'app (electron/main.js), est exigé en plus, et le mot de passe maître s'il est posé. Ordre complet à distance :
//   nom exact de la machine, et présence de l'utilisateur : mot de passe maître s'il est posé, sinon Touch ID ou Windows Hello.
//   Touch ID et Windows Hello arrêtent quelqu'un assis devant l'ordinateur, pas un programme lancé sous le même compte : celui-ci
//   peut lire la clé de l'app et se dire vérifié. Seul le mot de passe maître, que rien ne garde en clair, lui résiste.
// - Ce qui est effacé et comment : lib/erase.js ; suppression elle-même : lib/saferm.js ; application : lib/uninstall.js.
// - Jamais propagé : la synchro est arrêtée avant la première suppression, y compris à la reprise après une coupure
//   (marqueur lib/wipemark.js, lu avant les autres modules par server.js).
// - Dans le doute, rien n'est effacé et un code le signale ; « terminé » : tout ce qui était demandé a été fait.
// - Compte rendu : une preuve tirée ici, dont le serveur garde l'empreinte à la réception de l'ordre, sert une seule fois à
//   dire « terminé » ou les échecs (codes, sans chemin ni contenu), même une fois les accès perdus.
// - Pendant l'effacement : plus aucune écriture ni synchro ; ensuite le serveur s'arrête et l'app repart vierge, ou se retire.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const mark = require('./wipemark');
const { LEGACY_DATA } = require('./config');
const { shared } = require('./saferm');
const { createEraser, realDeps, CODES } = require('./erase');
const uninstall = require('./uninstall');

const REPORT_DAYS = 7, TRIES = 3, TICKET_MS = 120e3, FIRST_MS = 3000;
const RETRY_MS = 30e3, OFFER_MS = Number(process.env.CSM_WIPE_OFFER_MS) || 10 * 60e3, NOTHING = {}, EVERYTHING = { share: true, account: true, claude: true, uninstall: true };
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const again = status => !status || status >= 500 || status === 429 || status === 408; // réponse qui ne tranche rien

// demande à l'app de vider son profil (electron/main.js) et attend qu'elle l'ait fait ; faux : ce sera à son prochain lancement
async function profileDone(DATA, { tries = 24, wait = 500 } = {}) {
  const f = path.join(DATA, mark.PROFILE); fs.writeFileSync(f, '');
  for (let i = 0; i < tries; i++) { if (!fs.existsSync(f)) return true; await sleep(wait); }
  return false;
}

module.exports = function (ctx) {
  const { route, json, readBody, sessions, DATA } = ctx;
  let current = mark.read(DATA); // effacement interrompu, repris par ctx.resumeWipe
  let wiping = !!current;
  ctx.isWiping = () => wiping;
  // variable de test seulement (lib/testenv.js : retirée de l'application livrée)
  const fake = process.env.CSM_WIPE_DEPS ? require(process.env.CSM_WIPE_DEPS) : {};
  const deps = { profile: () => profile(), ...realDeps({ program: ctx.PORT === 7890 && !['CSM_DATA', 'CSM_CAGE', 'CSM_WIPE_DEPS'].some(k => process.env[k]), claude: () => ctx.CLAUDE, claudeArgs: ctx.splitArgs?.(process.env.CSM_CLAUDE_ARGS || '') || [], isMac: ctx.IS_MAC, isWin: ctx.IS_WIN, noKeychain: !!process.env.CSM_SECRETS_FILE_ONLY }), ...fake };
  const canUninstall = async () => {
    if (fake.inspect) return fake.inspect();
    if (ctx.PORT !== 7890) return { ok: false, code: 'uninstall', why: 'instance de test' };
    try { return await uninstall.inspect({ appRoot: ctx.ROOT }); } catch (e) { return { ok: false, code: 'uninstall', why: e.message }; }
  };
  const launch = fake.launch || uninstall.launch;
  const save = m => { try { mark.write(DATA, m); return true; } catch (e) { console.error('[effacement] marqueur :', e.code || e.message); return false; } };
  // dossier partagé : celui réglé quand l'effacement a commencé, sinon aucun
  const shareId = () => sha(String(ctx.sharePath?.() || ''));
  const eraser = m => createEraser({ DATA, share: m.parts.share && m.shareId === shareId() ? ctx.sharePath?.() || '' : '', parts: m.parts, ownTmp: ctx.PORT === 7890 || !!fake.ownTmp, legacy: ctx.PORT === 7890 && !process.env.CSM_DATA ? LEGACY_DATA : '',
    failed: m.failed || [], onFail: l => { m.failed = l; if (m.saved) save(m); }, deps });
  // profil de la fenêtre (stockage local, cookies, cache) : ouvert par l'app, elle seule peut le vider (electron/main.js). App
  // fermée : fait à son prochain lancement, et signalé
  const profile = async () => !process.versions.electron || ctx.PORT !== 7890 || profileDone(DATA);
  let state = { t: 'wipe', phase: 'start' }; // dernière étape, redite à une fenêtre qui se connecte
  ctx.wipeState = () => state;
  const tellWindow = m => { state = { t: 'wipe', ...m }; ctx.broadcast?.(state); };

  // ---------------------------------------------------------------- serveur de synchro
  // accès gardés en mémoire seulement : la réception et le compte rendu peuvent partir une fois le code effacé du disque
  const access = () => { const i = ctx.syncInfo?.(); return i ? { url: i.url, headers: i.headers } : null; };
  const post = (A, p, body, ms, auth) => fetch(A.url + p, { method: 'POST', headers: { ...(auth ? A.headers : {}), 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms), redirect: 'manual' });
  // réception de l'ordre : 'oui' (reçue, ou déjà reçue), 'non' (refusée), '' (panne, saturation, coupure : à refaire)
  async function tell(m, A, ms) {
    if (m.told || !A) return;
    try {
      const r = await post(A, '/wipe/done', { proof: sha(m.proof), scope: m.scope }, ms, true);
      if (r.ok) { m.told = true; if (!(await r.json().catch(() => ({}))).report) m.proof = ''; } else if (r.status === 409) m.told = true; else if (!again(r.status)) m.refused = true;
    } catch { /* hors ligne */ }
  }
  // compte rendu : avec la preuve seule ; avec les accès en mémoire si la réception n'est jamais passée (elle part avec)
  async function sendReport(r, A) {
    try { return !again((await post({ url: r.url, headers: A?.headers }, '/wipe/report', { proof: r.proof, state: r.state, failed: r.failed, scope: r.scope }, 10000, !!A)).status); } catch { return false; }
  }
  let canGiveUp = false, giveUp = false;
  // ordre redemandé au serveur (Kalyxo réinstallé depuis) : la réponse 410 ; null : plus d'ordre, ou plus de quoi demander. Hors ligne :
  // attendre, sans rien effacer ni synchroniser, plutôt que de réduire l'ordre pour toujours
  async function askAgain() {
    const A = access(); if (!A) return null;
    const t0 = Date.now();
    for (let i = 0; !giveUp; i++) {
      try { const r = await fetch(A.url + '/sessions?since=0', { headers: A.headers, signal: AbortSignal.timeout(8000), redirect: 'manual' }); if (r.status === 410) return await r.json(); if (!again(r.status)) return null; } catch { /* hors ligne */ }
      if (!i) tellWindow({ phase: 'waiting' });
      // serveur peut-être disparu pour de bon : proposer, sur place, de finir seulement les données de Kalyxo
      if (!canGiveUp && Date.now() - t0 > OFFER_MS) { canGiveUp = true; tellWindow({ phase: 'waiting', offer: true }); }
      for (const end = Date.now() + (i < 10 ? 1000 : RETRY_MS); Date.now() < end && !giveUp;) await sleep(250);
    }
    return null;
  }

  // ---------------------------------------------------------------- effacement
  async function run(m) {
    const E = eraser(m), A = m.reason === 'remote' ? access() : null;
    if (m.parts.share && m.shareId !== shareId()) E.fail('share');
    console.error(`[effacement] ${m.resumed ? 'reprise' : 'début'} (${m.reason})`);
    tellWindow({ phase: 'start', reason: m.reason });
    ctx.stopRelay?.();
    await ctx.stopSync?.();
    m.shareKnown = m.shareKnown ?? !!ctx.shareKnown?.();
    // 1. données en ligne (seulement si demandé ici), avant de perdre le code ; ordre reçu : dit au serveur, un essai court
    if (m.online) { await E.step('online', () => ctx.syncApi?.('DELETE', '/space', { why: 'effacement' }, { force: true })); m.online = false; }
    await tell(m, A, FIRST_MS);
    if (m.saved) save(m);
    // 2. sessions et processus lancés par Kalyxo, relevés avant que leurs terminaux se ferment
    const conversations = [], before = await deps.snapshot().catch(() => []);
    for (const s of sessions.values()) {
      try { const t = ctx.transcriptPath?.(s.claudeSessionId); if (t) conversations.push(t.replace(/\.jsonl$/, ''), t); } catch { }
      try { ctx.killSession?.(s); } catch { }
    }
    for (let i = 0; i < 30 && [...sessions.values()].some(s => s.pty); i++) await sleep(100);
    for (const s of sessions.values()) s.pty = null;
    await E.stop(before);
    try { await ctx.hubClose?.(); } catch { /* rien en cours */ }
    // 3. ce qui donne des accès : coffre et ses cibles, clés de cette machine, compte Claude, code de synchro
    await E.step('vault', () => ctx.vault?.wipeAll?.());
    for (const drop of [ctx.wipeDeviceKey, ctx.wipeRemoteKey]) await E.step('keys', () => drop?.());
    if (m.parts.uninstall) await E.step('keys', () => deps.keychain.purge('csm-coffre'));
    await E.access();
    await tell(m, A, 10000);
    // 4. données. Dossier partagé : une seule fois, son absence à la reprise n'est alors pas une disparition ; et seulement celui
    // qui était réglé au début (empreinte dans le marqueur), jamais un autre si les réglages ont été perdus
    const shareKnown = m.shareKnown && !m.shareTried; m.shareTried = true; if (m.saved) save(m);
    // ni marqueur ni code effacé (disque protégé) : une suppression interrompue pourrait se propager ; rien de plus n'est touché
    const halted = !m.saved && E.failed().includes('settings');
    if (halted) E.fail('csm-data'); else { await E.data({ conversations, shareKnown }); await E.again(); }
    // 5. compte rendu, avant de retirer l'application
    let app = null;
    if (m.parts.uninstall) { app = halted ? { ok: false } : await canUninstall(); if (!app.ok) E.fail(CODES.includes(app.code) ? app.code : 'uninstall'); }
    if (!app?.ok) await E.step('profile', () => deps.profile()); // l'application reste : sa fenêtre ne garde rien
    const failed = E.failed(), state = app?.ok ? 'uninstalling' : failed.length ? 'partial' : 'done';
    let report = m.reason === 'remote' && m.proof && m.url ? { url: m.url, proof: m.proof, scope: m.scope, state, failed, at: Date.now() } : null;
    for (let i = 0; report && i < 3; i++) { await tell(m, A, 5000); if (await sendReport(report, m.told ? null : A)) report = null; else await sleep(1500); }
    // dernier passage avant l'écran « J'ai lu » : ce qui est créé pendant l'attente, ou après, n'est plus à effacer
    const last = async () => { if (!halted) { await E.csm(true); await E.again(); } }, leaves = !!app?.ok;
    await last();
    if (app?.ok) {
      const next = { v: 2, at: Date.now(), app: m.app, reason: m.reason, verified: m.verified, parts: { uninstall: true }, phase: 'uninstall', tries: 0, failed, read: m.reason === 'remote' || !failed.length };
      save(next);
      await acknowledged(next);
      if (!startUninstall(next, app)) { app = null; E.fail('uninstall'); await E.step('profile', () => deps.profile()); }
    }
    if (!app?.ok) {
      if (report) try { fs.writeFileSync(path.join(DATA, mark.REPORT), JSON.stringify(report), { mode: 0o600 }); } catch { }
      showLater(E.failed());
      m.saved = false; await E.drop(mark.FILE);
    }
    const out = E.failed();
    tellWindow({ phase: 'done', failed: out, uninstall: !!app?.ok });
    // 6. arrêt sans dernière synchro ni sauvegarde ; dernier passage juste avant (une tâche périodique, journal ou terminal,
    // a pu réécrire un fichier entre-temps) ; l'app relance un serveur vierge, ou se ferme (désinstallation)
    setTimeout(async () => { try { if (!leaves) await last(); } catch { } process.exit(0); }, 500);
    return { ok: !out.length, failed: out, uninstall: !!app?.ok };
  }
  // ce qui n'a pas été fait : montré une fois par Kalyxo reparti vierge (codes seulement)
  function showLater(failed) { if (failed.length) try { fs.writeFileSync(path.join(DATA, mark.RESULT), JSON.stringify({ at: Date.now(), failed }), { mode: 0o600 }); } catch { } }
  // sur place : ce qui n'a pas été effacé est lu avant que l'application, seule à pouvoir le dire, ne se retire
  let onRead = null;
  async function acknowledged(m) {
    if (m.read) return;
    await new Promise(r => { onRead = r; tellWindow({ phase: 'confirm', failed: m.failed }); });
    m.read = true; save(m);
  }
  function startUninstall(m, app) {
    try { const h = launch({ app, DATA }); if (!h?.pid) return false; m.helper = { pid: h.pid, at: Date.now() }; m.tries++; save(m); return true; }
    catch (e) { console.error('[effacement] désinstallation :', e.message); return false; }
  }

  const appId = () => mark.installed(ctx.ROOT);
  async function wipeLocal({ reason = 'local', online = false, parts = NOTHING, verified = false, failed = [] } = {}) {
    if (wiping) return { ok: false, error: 'effacement déjà en cours' };
    wiping = true;
    current = { v: 2, at: Date.now(), app: appId(), shareId: shareId(), reason, verified, online, parts, scope: parts.uninstall && parts.claude ? 'all' : 'csm', failed, url: ctx.syncInfo?.()?.url || '', proof: reason === 'remote' ? crypto.randomBytes(32).toString('hex') : '' };
    // avant tout : une coupure à partir d'ici est reprise. Marqueur impossible à écrire : sur place, rien ne commence ; ordre reçu,
    // on continue : les accès (code de synchro compris) partent d'abord, une coupure ensuite ne propagerait donc rien
    current.saved = save(current);
    if (!current.saved && reason === 'local') { wiping = false; throw new Error('impossible d’écrire dans le dossier de données de Kalyxo (disque plein ou protégé) : rien n’a été effacé'); }
    return run(current);
  }
  ctx.wipeLocal = wipeLocal;
  // ordre reçu du serveur de synchro (410 { wipe, order }) : exécuté une seule fois. Tout, seulement si l'ordre est signé ; signature
  // refusée : données de Kalyxo seulement, et le compte rendu le dit
  const readOrder = answer => { const ok = !!ctx.wipeOrderOk?.(answer?.order); return { verified: ok, parts: ok ? { ...EVERYTHING } : NOTHING, failed: answer?.order && !ok ? ['order-refused'] : [] }; };
  ctx.remoteWipe = answer => {
    if (wiping) return;
    wipeLocal({ reason: 'remote', ...readOrder(answer) })
      .catch(e => { console.error('[effacement]', e.message); process.exit(1); }); // imprévu : le démarrage suivant reprend (marqueur)
  };
  // appelé par server.js à la place de la reprise des sessions
  const more = (l, c) => [...new Set([...(l || []), c])];
  ctx.resumeWipe = () => resume().catch(e => { console.error('[effacement]', e.message); process.exit(1); });
  async function resume() {
    for (let i = 0; current.unreadable; i++) {
      if (!i) { console.error('[effacement] marqueur illisible : rien n’est effacé ni synchronisé'); tellWindow({ phase: 'blocked' }); }
      if (i > 60) process.exit(1);
      await sleep(1000); current = mark.read(DATA); if (!current) process.exit(0);
    }
    let m = current;
    const why = m.damaged ? 'damaged' : mark.stale(m, { app: appId() });
    if (m.phase === 'uninstall') {
      // données déjà effacées ; désinstallation interrompue : relancée, au plus TRIES fois, sinon Kalyxo reste et repart vierge
      if (mark.leaving(DATA)) process.exit(0);
      await acknowledged(m);
      const app = why !== 'reinstalled' && (m.tries || 0) < TRIES ? await canUninstall() : null;
      if (!app?.ok || !startUninstall(m, app)) {
        showLater(more(m.failed, why === 'reinstalled' ? why : 'uninstall'));
        try { fs.writeFileSync(path.join(DATA, mark.PROFILE), ''); } catch { } // l'application reste : profil vidé à son prochain tour
        await createEraser({ DATA, deps }).drop(mark.FILE);
      }
      process.exit(0);
    }
    if (why && Object.values(m.parts).some(Boolean)) {
      // ce qui est là aujourd'hui n'est peut-être plus ce qu'on voulait effacer. Ordre complet vérifié : le compte Claude part dans tous
      // les cas, puis le serveur dit si l'ordre tient toujours
      let now = null, failed = m.failed || [];
      if (m.verified) { const E = eraser({ ...m, parts: { account: true }, saved: false }); await ctx.stopSync?.(); await E.account(); failed = E.failed(); const o = await askAgain(); now = o?.wipe ? readOrder(o) : null; }
      m = now?.verified ? { ...m, failed } : { ...m, parts: NOTHING, scope: 'csm', failed: more(failed, why) };
    } else if (m.damaged) m = { ...m, failed: ['damaged'] };
    m = { ...m, at: Date.now(), app: appId(), resumed: true, told: false, failed: m.failed || [] };
    m.saved = save(m);
    return run(m);
  }

  // compte rendu pas encore parti (hors ligne à la fin de l'effacement) : renvoyé par le serveur vierge, une semaine au plus
  (function later() {
    const f = path.join(DATA, mark.REPORT); let r = null;
    try { r = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return; }
    const end = () => { try { fs.unlinkSync(f); } catch { } };
    if (!/^https?:\/\//.test(r?.url || '') || !/^[0-9a-f]{64}$/.test(r.proof || '') || !(Date.now() - r.at < REPORT_DAYS * 86400e3)) return end();
    void sendReport(r).then(ok => { if (ok) end(); else setTimeout(later, 5 * 60e3).unref?.(); });
  })();

  // ---------------------------------------------------------------- tickets de l'app
  // Clé renouvelée à chaque démarrage, lisible par ce compte seulement : l'app la lit et demande un ticket (120 s, un seul usage)
  const appKey = crypto.randomBytes(32).toString('hex'), tickets = new Map();
  try { const f = path.join(DATA, 'app-key'); fs.writeFileSync(f + '.tmp', appKey, { mode: 0o600 }); fs.renameSync(f + '.tmp', f); } catch (e) { console.error('clé de l’app :', e.code || e.message); }
  const here = req => !req.headers['x-csm-remote'];
  const guard = (req, res) => { if (!here(req)) { json(res, 403, { error: 'réservé à cette machine' }); return false; } if (ctx.masterStrict?.(req)) { json(res, 423, { error: 'csm-master' }); return false; } return true; };
  route('POST', /^\/api\/wipe\/ticket$/, async ({ req, res }) => {
    const b = await readBody(req) || {};
    if (!here(req) || !same(b.app, appKey) || !['local', 'remote', 'rescue'].includes(b.kind)) return json(res, 403, { error: 'réservé à l’application' });
    for (const [k, t] of tickets) if (t.until < Date.now()) tickets.delete(k);
    const ticket = crypto.randomBytes(24).toString('hex'); tickets.set(ticket, { kind: b.kind, verified: b.verified === true, until: Date.now() + TICKET_MS });
    json(res, 200, { ticket });
  });
  const useTicket = (v, kind) => { const t = tickets.get(String(v || '')); if (!t) return null; tickets.delete(String(v)); return t.kind === kind && t.until >= Date.now() ? t : null; };
  const FROM_APP = { error: 'à faire dans la fenêtre de l’application Kalyxo Sessions', fromApp: true };

  // ---------------------------------------------------------------- sur place
  // ce qui serait effacé, chemins compris : affiché avant de confirmer, jamais envoyé ailleurs
  route('GET', /^\/api\/wipe\/plan$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    const app = await canUninstall(), share = ctx.sharePath?.() || '', claude = path.join(os.homedir(), '.claude');
    json(res, 200, { machine: String(ctx.getSettings?.().syncMachine || '').trim() || os.hostname(), data: DATA, share, shareWhy: share && shared(share, os.homedir()) ? 'share-cloud' : '', claude, claudeWhy: shared(claude, os.homedir()) || shared((() => { try { return fs.realpathSync(claude); } catch { return claude; } })(), os.homedir()) ? 'claude-cloud' : '',
      configDir: process.env.CLAUDE_CONFIG_DIR || '', app: app.ok ? app.dir : '', appWhy: app.ok ? '' : app.code, everyone: !!app.ok && /^\/Applications\//.test(app.dir) });
  });
  route('POST', /^\/api\/wipe$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    const b = await readBody(req) || {};
    if (!useTicket(b.ticket, 'local')) return json(res, 403, FROM_APP);
    if (b.confirm !== 'EFFACER') return json(res, 400, { error: 'tape EFFACER pour confirmer' });
    // sans précision (app native, anciens clients) : comme avant, données de Kalyxo seulement
    const p = b.parts && typeof b.parts === 'object' ? b.parts : {};
    const parts = { share: p.share === true, account: p.account === true || p.claude === true, claude: p.claude === true, uninstall: p.uninstall === true };
    try { json(res, 200, await wipeLocal({ reason: 'local', online: !!b.online, parts })); } catch (e) { json(res, 500, { error: e.message }); }
  });
  // « J'ai lu », avant de désinstaller ; { csm: true } : ne plus attendre le serveur, finir seulement les données de Kalyxo
  route('POST', /^\/api\/wipe\/continue$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    const csm = (await readBody(req))?.csm === true;
    if (csm ? !canGiveUp : !onRead) return json(res, 409, { error: 'rien à confirmer' });
    json(res, 200, { ok: true }); if (csm) giveUp = true; else { onRead(); onRead = null; }
  });
  // dernier effacement : ce qui n'a pas pu l'être, jusqu'à ce que l'utilisateur l'ait lu
  route('GET', /^\/api\/wipe\/result$/, async ({ req, res }) => { if (guard(req, res)) json(res, 200, mark.result(DATA) || {}); });
  route('DELETE', /^\/api\/wipe\/result$/, async ({ req, res }) => { if (!guard(req, res)) return; try { fs.unlinkSync(path.join(DATA, mark.RESULT)); } catch { } json(res, 200, { ok: true }); });

  // ---------------------------------------------------------------- machines de l'espace et ordres d'effacement à distance
  // nom, version et dernière vue : fiche chiffrée de la machine (le serveur ne peut pas la changer). Sans fiche : dit, et jamais
  // d'ordre complet. label : nom à retaper, avec le début de l'identifiant si deux machines portent le même
  function describe(list) {
    const l = list.map(x => { const c = ctx.machineCard?.(x.dev); return { ...x, name: String(c?.name || x.name || x.dev).normalize('NFC'), seen: c ? c.seen : x.seen, ver: c?.version || x.ver, known: !!c, full: !!c?.wipe, inUse: Date.now() - Math.max(Number(c?.seen) || 0, Number(x.seen) || 0) < 75 * 60e3 }; });
    const n = new Map(); for (const x of l) { const k = x.name.trim().toLowerCase(); n.set(k, (n.get(k) || 0) + 1); }
    return l.map(x => ({ ...x, label: n.get(x.name.trim().toLowerCase()) > 1 ? `${x.name.trim()} ${x.dev.slice(0, 4)}` : x.name.trim() }));
  }
  route('GET', /^\/api\/wipe\/machines$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    if (!ctx.syncEnabled?.()) return json(res, 200, { sync: false, devices: [], wipes: [] });
    try { const d = await ctx.syncApi('GET', '/wipe'); json(res, 200, { sync: true, me: ctx.syncInfo?.()?.dev || '', account: (ctx.syncInfo?.()?.url || '') + '/compte', master: !!ctx.masterOn?.(), ...d, devices: describe(d.devices || []) }); }
    catch (e) { json(res, 502, { error: e.message }); }
  });
  // Code de secours : créé ou retiré avec la même preuve qu'un ordre complet. Montré une fois, dans cette réponse, gardé nulle part
  route('POST', /^\/api\/wipe\/rescue$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    const b = await readBody(req) || {}, t = useTicket(b.ticket, 'rescue'); if (!t) return json(res, 403, FROM_APP);
    if (ctx.masterOn?.()) { const a = ctx.masterCheck(b.password); if (!a.ok) return json(res, a.code, { error: a.error }); }
    else if (!t.verified) return json(res, 403, { error: 'pour régler le code de secours, prouve que c’est toi : pose un mot de passe maître (Réglages › Sécurité), ou active Touch ID ou Windows Hello', needProof: true });
    if (!ctx.syncEnabled?.()) return json(res, 409, { error: 'synchronisation désactivée' });
    const { rescueCode, rescueAuth } = require('./sync'), code = b.remove === true ? '' : rescueCode(), h = code ? sha(rescueAuth(code)) : null;
    try { await ctx.syncApi('POST', '/wipe/rescue', { h }); } catch (e) { return json(res, 502, { error: e.message }); }
    res.setHeader('cache-control', 'no-store'); json(res, 200, { ok: true, code });
  });
  // ticket de l'app et nom exact, toujours. all : ordre complet, signé ici, avec la présence de l'utilisateur ; sans lui : données de
  // Kalyxo seulement (machine en version ancienne, app native)
  route('POST', /^\/api\/wipe\/remote$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    const b = await readBody(req) || {}, dev = String(b.dev || ''), all = b.all === true;
    if (b.confirm !== 'EFFACER') return json(res, 400, { error: 'tape EFFACER pour confirmer' });
    const t = useTicket(b.ticket, 'remote'); if (!t) return json(res, 403, FROM_APP);
    if (all && ctx.masterOn?.()) { const a = ctx.masterCheck(b.password); if (!a.ok) return json(res, a.code, { error: a.error }); }
    else if (all && !t.verified) return json(res, 403, { error: 'pour effacer entièrement une autre machine, prouve que c’est toi : pose un mot de passe maître (Réglages › Sécurité), ou active Touch ID ou Windows Hello', needProof: true });
    try {
      if (all && !(await ctx.freshCards())) return json(res, 503, { error: 'fiches des machines pas relues (serveur injoignable ?) : réessaie dans un instant' });
      const d = describe((await ctx.syncApi('GET', '/wipe')).devices || []).find(x => x.dev === dev);
      if (!d) return json(res, 404, { error: 'machine inconnue' });
      if (all && !d.full) return json(res, 409, { error: 'cette machine ne sait pas tout effacer (Kalyxo 3.130 ou plus récent nécessaire)', old: true });
      if (String(b.name || '').normalize('NFC').trim() !== d.label) return json(res, 409, { error: 'nom de la machine différent : tape-le exactement', name: true });
      const order = all ? ctx.wipeOrder(dev) : null; if (all && !order) return json(res, 409, { error: 'ordre impossible à signer : synchronise d’abord' });
      await ctx.syncApi('POST', '/wipe', { dev, ...(order ? { order } : {}) }); json(res, 200, { ok: true });
    } catch (e) { json(res, e.status === 400 ? 400 : 502, { error: e.message }); }
  });
  // autre machine de l'espace : approuver, refuser (couper), rétablir l'accès, oublier (une machine effacée est réadmise).
  // Le serveur n'accepte ces gestes que d'une machine reconnue à sa clé (sync-worker/src/devices.js). Jamais à distance
  const ACTIONS = { approve: ['/account/device-approve', {}], refuse: ['/account/device', { blocked: true }], restore: ['/account/device', { blocked: false }], forget: ['/account/forget', {}] };
  route('POST', /^\/api\/wipe\/device$/, async ({ req, res }) => {
    if (!guard(req, res)) return;
    const b = await readBody(req) || {}, a = Object.hasOwn(ACTIONS, String(b.action)) ? ACTIONS[b.action] : null;
    if (!a || !/^[0-9a-f]{12}$/.test(String(b.dev || ''))) return json(res, 400, { error: 'demande invalide' });
    try { await ctx.syncApi('POST', a[0], { dev: b.dev, ...a[1], ...(b.action === 'approve' && b.code ? { code: String(b.code).slice(0, 20) } : {}) }); json(res, 200, { ok: true }); } catch (e) { json(res, 502, { error: e.message }); }
  });
  route('DELETE', /^\/api\/wipe\/remote\/([0-9a-f]{12})$/, async ({ req, res, m }) => {
    if (!guard(req, res)) return;
    try { await ctx.syncApi('DELETE', '/wipe/' + m[1]); json(res, 200, { ok: true }); }
    catch (e) { json(res, 502, { error: e.message }); }
  });
};
module.exports.profileDone = profileDone;
