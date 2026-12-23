'use strict';
// Autodestruction (3.92) : ordinateur perdu ou volé.
// - « Tout effacer » (Réglages › Sécurité) : efface CETTE machine seulement — données de CSM (sessions, coffre et
//   secrets qu'il a posés dans le trousseau ou les variables, mémoire, salons, identité, code de synchro, journaux,
//   terminaux) et les conversations Claude Code de ses sessions. La connexion à Claude et le reste de ~/.claude ne
//   sont pas touchés, ni les dossiers de code. Case à part : effacer aussi les données en ligne de l'espace (toutes les
//   machines perdent alors la synchro). Confirmation : taper EFFACER. Réservé à la machine elle-même (pas à distance).
// - Effacement à distance d'une AUTRE machine de l'espace (Réglages › Sécurité, liste des machines) : ordre posé sur
//   le serveur de synchro (sync-worker/src/security.js) ; la machine visée l'exécute à sa prochaine requête (410), le
//   confirme, puis s'efface. Les autres machines ne sont jamais touchées. Aussi depuis le backoffice d'administration.
// - Pendant l'effacement : plus aucune écriture (sessions, synchro) ; ensuite le serveur s'arrête et l'app repart
//   vierge (l'interface vide aussi son stockage local).
const fs = require('fs');
const path = require('path');

module.exports = function (ctx) {
  const { route, json, readBody, sessions, DATA } = ctx;
  let wiping = false;
  ctx.isWiping = () => wiping;

  function rm(p) { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 }); return true; } catch (e) { console.error('[effacement]', p, e.code || e.message); return false; } }

  async function wipeLocal({ reason = 'local', online = false } = {}) {
    if (wiping) return { ok: false, error: 'effacement déjà en cours' };
    wiping = true;
    console.error(`[effacement] début (${reason})`);
    ctx.broadcast?.({ t: 'wipe', phase: 'start', reason });
    const failed = [];
    // 1. données en ligne (seulement si demandé) : tout l'espace, avant de perdre le code ; l'ordre reçu se confirme
    if (online) { try { await ctx.syncApi?.('DELETE', '/space', { why: 'effacement' }, { force: true }); } catch (e) { failed.push('en ligne : ' + e.message); } }
    if (reason === 'remote') { try { await ctx.syncApi?.('POST', '/wipe/done', {}, { force: true }); } catch (e) { failed.push('confirmation : ' + e.message); } }
    // 2. sessions arrêtées, conversations Claude Code de ces sessions
    const convs = [];
    for (const s of sessions.values()) {
      try { const t = ctx.transcriptPath?.(s.claudeSessionId); if (t) convs.push(t, t.replace(/\.jsonl$/, '')); } catch { }
      try { ctx.killSession?.(s); } catch { }
    }
    for (let i = 0; i < 30 && [...sessions.values()].some(s => s.pty); i++) await new Promise(r => setTimeout(r, 100));
    for (const s of sessions.values()) s.pty = null;
    for (const p of convs) if (fs.existsSync(p) && !rm(p)) failed.push(p);
    // 3. coffre : valeurs et cibles posées par CSM (trousseau, variables d'environnement de l'utilisateur)
    try { await ctx.vault?.wipeAll?.(); } catch (e) { failed.push('coffre : ' + e.message); }
    // clé de cette machine (synchro) et clé d'accès web, dans le même stockage sûr
    for (const drop of [ctx.wipeDeviceKey, ctx.wipeRemoteKey]) try { await drop?.(); } catch (e) { failed.push('stockage sûr : ' + e.message); }
    // 4. dossier de données de CSM (sauf le programme RTK, sans donnée)
    const sweep = () => { for (const e of fs.readdirSync(DATA)) if (e !== 'bin') rm(path.join(DATA, e)); };
    for (const e of fs.readdirSync(DATA)) if (e !== 'bin' && !rm(path.join(DATA, e))) failed.push(e);
    console.error(`[effacement] terminé${failed.length ? ` (non effacé : ${failed.join(', ')})` : ''}`);
    ctx.broadcast?.({ t: 'wipe', phase: 'done', failed });
    // 5. arrêt sans dernière synchro ni sauvegarde ; dernier passage juste avant (une tâche périodique, journal ou
    // terminal, a pu réécrire un fichier entre-temps) ; l'app relance un serveur vierge
    setTimeout(() => { try { sweep(); } catch { } process.exit(0); }, 500);
    return { ok: !failed.length, failed };
  }
  ctx.wipeLocal = wipeLocal;
  // ordre reçu du serveur de synchro (410 { wipe }) : exécuté une seule fois
  ctx.remoteWipe = () => { if (!wiping) wipeLocal({ reason: 'remote' }).catch(e => console.error('[effacement]', e.message)); };

  route('POST', /^\/api\/wipe$/, async ({ req, res }) => {
    const b = await readBody(req) || {};
    if (b.confirm !== 'EFFACER') return json(res, 400, { error: 'tape EFFACER pour confirmer' });
    const out = await wipeLocal({ reason: 'local', online: !!b.online });
    json(res, 200, out);
  });
  // machines de l'espace et ordres d'effacement à distance
  route('GET', /^\/api\/wipe\/machines$/, async ({ res }) => {
    if (!ctx.syncEnabled?.()) return json(res, 200, { sync: false, devices: [], wipes: [] });
    try { const d = await ctx.syncApi('GET', '/wipe'); json(res, 200, { sync: true, me: ctx.syncInfo?.()?.dev || '', account: (ctx.syncInfo?.()?.url || '') + '/compte', ...d }); }
    catch (e) { json(res, 502, { error: e.message }); }
  });
  route('POST', /^\/api\/wipe\/remote$/, async ({ req, res }) => {
    const b = await readBody(req) || {};
    if (b.confirm !== 'EFFACER') return json(res, 400, { error: 'tape EFFACER pour confirmer' });
    try { await ctx.syncApi('POST', '/wipe', { dev: String(b.dev || '') }); json(res, 200, { ok: true }); }
    catch (e) { json(res, e.status === 400 ? 400 : 502, { error: e.message }); }
  });
  // autre machine de l'espace : approuver, refuser (couper), rétablir l'accès, oublier (une machine effacée est réadmise).
  // Le serveur n'accepte ces gestes que d'une machine reconnue à sa clé (sync-worker/src/devices.js). Jamais à distance
  const ACTIONS = { approve: ['/account/device-approve', {}], refuse: ['/account/device', { blocked: true }], restore: ['/account/device', { blocked: false }], forget: ['/account/forget', {}] };
  route('POST', /^\/api\/wipe\/device$/, async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    const b = await readBody(req) || {}, a = Object.hasOwn(ACTIONS, String(b.action)) ? ACTIONS[b.action] : null;
    if (!a || !/^[0-9a-f]{12}$/.test(String(b.dev || ''))) return json(res, 400, { error: 'demande invalide' });
    try { await ctx.syncApi('POST', a[0], { dev: b.dev, ...a[1], ...(b.action === 'approve' && b.code ? { code: String(b.code).slice(0, 20) } : {}) }); json(res, 200, { ok: true }); } catch (e) { json(res, 502, { error: e.message }); }
  });
  route('DELETE', /^\/api\/wipe\/remote\/([0-9a-f]{12})$/, async ({ res, m }) => {
    try { await ctx.syncApi('DELETE', '/wipe/' + m[1]); json(res, 200, { ok: true }); }
    catch (e) { json(res, 502, { error: e.message }); }
  });
};
