'use strict';
// Coffre des PAT et secrets (menu « Coffre ») : PAT Azure DevOps et secrets libres, gardés protégés par le système
// (backend.js), partagés chiffrés entre les machines (lib/sync.js, préfixe « sec- »), et donnés aux sessions.
//
// PAT d'une session : organisation Azure DevOps du dossier (azure.js) → PAT associé à cette organisation (vérifié,
// association partagée), sinon PAT choisi pour ce dossier, sinon PAT par défaut. Une organisation sans PAT connu est
// vérifiée en arrière-plan : les PAT du coffre sont essayés, le premier qui marche est gardé. Rien n'attend : le
// lancement d'une session prend ce qui est déjà su.
//
// Une valeur n'est jamais renvoyée à l'interface, sauf « Copier » (route reveal). Conflits de synchro : rien n'est
// écrasé, l'utilisateur choisit (voir receive).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const backendLib = require('./backend');
const azure = require('./azure');
const { totp } = require('./totp');
const { safeEnvName } = require('../extensions');

const ID = /^[0-9a-f]{12}$/;
// Tokens de services courants (type « Token d'un service » du coffre) : nom proposé et variable que lisent leur CLI et
// leurs SDK. Reçue d'une autre machine, une de ces variables est posée ici sans demander : ce n'est qu'un jeton de
// service, pas une variable qui change le comportement d'un programme (LESSOPEN, NODE_OPTIONS… restent refusées).
const SERVICES = [
  ['Turso (jeton de base)', 'TURSO_AUTH_TOKEN'], ['Turso (URL de la base)', 'TURSO_DATABASE_URL'], ['GitHub', 'GH_TOKEN'], ['GitLab', 'GITLAB_TOKEN'],
  ['Cloudflare', 'CLOUDFLARE_API_TOKEN'], ['Cloudflare (compte)', 'CLOUDFLARE_ACCOUNT_ID'], ['OpenAI', 'OPENAI_API_KEY'], ['Google Gemini', 'GEMINI_API_KEY'],
  ['Mistral', 'MISTRAL_API_KEY'], ['OpenRouter', 'OPENROUTER_API_KEY'], ['Groq', 'GROQ_API_KEY'], ['Hugging Face', 'HF_TOKEN'],
  ['Supabase', 'SUPABASE_ACCESS_TOKEN'], ['Neon', 'NEON_API_KEY'], ['Vercel', 'VERCEL_TOKEN'], ['Netlify', 'NETLIFY_AUTH_TOKEN'],
  ['Fly.io', 'FLY_API_TOKEN'], ['Railway', 'RAILWAY_TOKEN'], ['Firebase', 'FIREBASE_TOKEN'], ['Expo', 'EXPO_TOKEN'],
  ['Stripe', 'STRIPE_API_KEY'], ['Sentry', 'SENTRY_AUTH_TOKEN'], ['Postman', 'POSTMAN_API_KEY'], ['Discord (bot)', 'DISCORD_TOKEN'],
  ['Telegram (bot)', 'TELEGRAM_BOT_TOKEN'], ['Slack (bot)', 'SLACK_BOT_TOKEN'], ['SonarQube / SonarCloud', 'SONAR_TOKEN'],
];
const SERVICE_ENVS = new Set(SERVICES.map(s => s[1]));
const KINDS = ['azure-pat', 'secret'];
// PAT Azure DevOps : type « PAT » du coffre, ou secret libre dont la variable est celle d'un PAT (rangé en « secret »)
const isPat = it => !!it && (it.kind === 'azure-pat' || /^AZURE_DEVOPS_(EXT_)?PAT$/.test(it.targets?.env || ''));
const RECHECK = 24 * 3600e3; // association organisation → PAT revérifiée au plus une fois par jour
const hashOf = v => crypto.createHash('sha256').update(String(v)).digest('hex').slice(0, 32);
const cleanName = n => String(n || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
// une seule ligne, 1 caractère au moins : un identifiant (ex. utilisateur SQL) peut être court
const validValue = v => typeof v === 'string' && v.trim().length >= 1 && v.length <= 4096 && !/[\r\n\0]/.test(v);
function cleanTargets(t) {
  const o = {};
  if (t && typeof t.keychain === 'string' && t.keychain.trim() && backendLib.KEYCHAIN.test(t.keychain.trim())) o.keychain = t.keychain.trim();
  if (t && typeof t.env === 'string' && t.env.trim() && safeEnvName(t.env.trim())) o.env = t.env.trim();
  return o;
}

// fin de chaîne sans ce caractère (au lieu de /x+$/ : pas de retour arrière)
function trimEndChar(s, c) { let e = s.length; while (e > 0 && s[e - 1] === c) e--; return s.slice(0, e); }
module.exports = function (ctx) {
  const { route, json, readBody, DATA, IS_MAC, IS_WIN } = ctx;
  const FILE = path.join(DATA, 'vault.json');
  const backend = backendLib.open(DATA, { fileOnly: !!process.env.CSM_SECRETS_FILE_ONLY, isMac: IS_MAC, isWin: IS_WIN });
  const settings = () => ctx.getSettings?.() || {};
  const machine = () => String(settings().syncMachine || '').trim() || os.hostname();

  // items : métadonnées (jamais la valeur) ; map : associations partagées ; deleted : suppressions à propager ;
  // conflicts : versions reçues en conflit (valeur gardée à part, protégée comme les autres, id « <id>.c »)
  let V = { items: [], map: { orgs: {}, folders: {}, def: '', updated: 0 }, deleted: {}, conflicts: {}, importOffered: false };
  try { const r = JSON.parse(fs.readFileSync(FILE, 'utf8')); V = { ...V, ...r, map: { ...V.map, ...(r.map || {}) } }; } catch { }
  const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(V, null, 1), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
  const values = new Map();
  const warnings = new Map(); // org → { org, cwd, message, url, at }
  const get = id => V.items.find(x => x.id === id);

  // Valeurs relues au démarrage. Windows : le déchiffrement passe par PowerShell, qui peut mettre plus de 20 s au
  // démarrage de la machine (antivirus) : avant, un seul essai, et en cas d'échec aucun secret de toute la session
  // du serveur (« PAT inconnu », sessions sans leurs variables). Maintenant : nouvel essai 15 s, 1 min puis 5 min
  // après, et relecture à la demande (loadMissing) quand une valeur manque encore.
  const missing = () => [...V.items.map(x => x.id), ...Object.keys(V.conflicts).map(id => id + '.c')].filter(id => !values.has(id));
  // loaded : valeurs relues au moins une fois ; loadFailed : la dernière lecture a échoué, en tout ou en partie (masquage
  // de la mémoire centrale : rien n'est envoyé tant que le coffre n'est pas lu en entier)
  let loading = null, loaded = false, loadFailed = false;
  const loadMissing = () => loading || (loading = (async () => {
    try {
      const ids = missing();
      if (ids.length) {
        const got = await backend.load(ids);
        for (const [k, v] of got) values.set(k, v);
        loadFailed = !!got.failed?.length;
      } else loadFailed = false;
      loaded = true;
      return true;
    } catch (e) { loadFailed = true; console.error('coffre :', e.message); return false; }
    finally { loading = null; }
  })());
  const ready = loadMissing().then(ok => {
    if (ok) return;
    let n = 0;
    const retry = () => loadMissing().then(done => { if (!done && ++n < 3) setTimeout(retry, [60e3, 300e3][n - 1]).unref?.(); else if (done) ctx.vaultChanged?.(); });
    setTimeout(retry, 15e3).unref?.();
  });

  // Cibles : écrites seulement si elles sont « appliquées » sur cette machine (it.applied, jamais synchronisé) :
  // posées ici par l'utilisateur, ou reçues et sans risque (variable AZURE_DEVOPS_* d'un PAT, secret demandé par une
  // extension activée ici). Une cible reçue d'une autre machine (une machine compromise pourrait demander LESSOPEN ou
  // le service du trousseau d'un autre logiciel) attend sinon l'accord de l'utilisateur (« Utiliser ici aussi »).
  const hasTargets = t => !!(t && (t.keychain || t.env));
  const usedBy = (t, exceptId) => V.items.find(x => x.id !== exceptId && x.applied && ((t.env && x.targets?.env === t.env) || (t.keychain && x.targets?.keychain === t.keychain)));
  function safeReceived(kind, t) {
    if (!hasTargets(t)) return true;
    const decl = declared();
    const envOk = !t.env || (kind === 'azure-pat' && /^AZURE_DEVOPS_[A-Z0-9_]*$/.test(t.env)) || SERVICE_ENVS.has(t.env) || decl.some(x => x.targets.env === t.env);
    const kcOk = !t.keychain || !IS_MAC || decl.some(x => x.targets.keychain === t.keychain); // trousseau macOS : sans effet ailleurs
    return envOk && kcOk;
  }
  async function setValue(it, value, { writeTargets = true, overwrite = false } = {}) {
    await backend.put(it.id, value);
    values.set(it.id, value);
    it.hash = hashOf(value);
    if (writeTargets && it.applied && hasTargets(it.targets)) {
      try { await backend.writeTarget(it.targets, value, { overwrite }); } catch (e) {
        if (e.code === 'EXISTS') { it.applied = false; it.targetBlocked = true; } // occupée par une autre valeur : en attente de l'utilisateur
        else console.error('coffre : cible', e.message);
      }
    }
    refreshOpen(it.id);
  }
  // Valeur ajoutée, remplacée ou retirée : rechargée aussitôt dans les sessions ouvertes qui la reçoivent (ou qui
  // ont déjà chargé le coffre), sans les relancer. Regroupé : plusieurs changements d'affilée, un seul passage.
  const changedIds = new Set();
  let refreshTimer = null;
  function refreshOpen(id) {
    changedIds.add(id);
    if (refreshTimer) return;
    refreshTimer = setTimeout(async () => {
      refreshTimer = null;
      const ids = new Set(changedIds); changedIds.clear();
      for (const s of ctx.sessions?.values?.() || []) {
        if (!s.pty || collab(s)) continue;
        const uses = sessionSecrets(s).some(x => ids.has(x.it.id)) || fs.existsSync(path.join(liveFiles.DIR, s.id + '.sh'));
        if (!uses) continue;
        try { await loadInto(s); } catch (e) { console.error('coffre : rechargement', e.message); }
      }
    }, 300);
    refreshTimer.unref?.();
  }
  // Tokens de services reçus avant 3.79 (variable en attente de « Utiliser ici aussi ») : posés une fois prêts
  ready.then(async () => {
    let n = 0;
    for (const it of V.items) {
      const t = it.targets || {};
      if (it.applied || it.targetBlocked || !t.env || (t.keychain && IS_MAC) || !SERVICE_ENVS.has(t.env) || usedBy(t, it.id) || !values.has(it.id)) continue;
      try {
        const cur = await backend.readTarget(t).catch(() => null);
        if (cur && cur !== values.get(it.id)) { it.targetBlocked = true; continue; } // posée par un autre outil : on demande
        it.applied = true; await backend.writeTarget(t, values.get(it.id), { overwrite: true }); n++;
      } catch (e) { it.applied = false; console.error('coffre : cible', e.message); }
    }
    if (n) save();
  }).catch(() => { });
  const touch = it => { it.updated = Math.max(Date.now(), (it.updated || 0) + 1); it.origin = machine(); };

  // ---------------------------------------------------------------- PAT d'une session
  const portable = cwd => ctx.memoryPortable?.(cwd) || cwd;
  const orgCache = new Map(); // cwd → { org, at }
  function orgFor(cwd) {
    const c = orgCache.get(cwd);
    if (c && Date.now() - c.at < 60e3) return c.org;
    let org = ''; try { org = azure.orgOf(cwd); } catch { }
    orgCache.set(cwd, { org, at: Date.now() });
    return org;
  }
  // PAT global (3.99.8, choix de l'utilisateur) : le PAT par défaut (★) est donné à toutes les sessions, dans tous les
  // dossiers. Un dépôt d'une organisation qui a son propre PAT (associé, vérifié) reçoit celui-là ; une organisation qui
  // refuse le PAT par défaut n'en reçoit aucun. Un PAT choisi pour un dossier (avant 3.99.8) reste respecté.
  function pick(cwd) {
    const org = orgFor(cwd);
    const has = it => !!it && values.has(it.id);
    const folder = get(V.map.folders[portable(cwd)]);
    if (has(folder)) return { it: folder, org };
    const def = get(V.map.def);
    if (!org) return { it: has(def) ? def : null, org };
    const mapped = get(V.map.orgs[org]);
    if (has(mapped) && mapped.orgs?.[org]?.ok !== false) return { it: mapped, org };
    return { it: has(def) && def.orgs?.[org]?.ok !== false ? def : null, org };
  }
  const resolving = new Map();
  function resolve(org, cwd) {
    if (!azure.ORG.test(org || '')) return Promise.resolve(null);
    if (resolving.has(org)) return resolving.get(org);
    const p = (async () => {
      await ready;
      const pats = V.items.filter(x => isPat(x) && values.has(x.id));
      const order = [get(V.map.orgs[org]), get(V.map.def), ...pats].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i && isPat(x) && values.has(x.id));
      let refused = 0;
      for (const it of order) {
        const r = await azure.verify(org, values.get(it.id));
        if (r === 'error') continue; // réseau : rien conclu
        it.orgs = { ...(it.orgs || {}), [org]: { ok: r === 'ok', at: Date.now() } };
        if (r === 'ok') {
          if (V.map.orgs[org] !== it.id) { V.map.orgs = { ...V.map.orgs, [org]: it.id }; V.map.updated = Math.max(Date.now(), V.map.updated + 1); }
          warnings.delete(org); save(); return it.id;
        }
        refused++;
      }
      save();
      if (refused || !order.length) warnings.set(org, { org, cwd: cwd || '', at: Date.now(), url: `https://dev.azure.com/${org}/_usersSettings/tokens`,
        message: order.length ? `Aucun PAT du coffre n’est accepté par l’organisation ${org}.` : `Aucun PAT Azure DevOps dans le coffre pour l’organisation ${org}.` });
      return null;
    })().finally(() => resolving.delete(org));
    resolving.set(org, p);
    return p;
  }
  // variables données à une session au lancement (server.js spawnSession) ; ne bloque jamais
  // Secrets donnés à une session : [{ it, vars }]. Variables posées sur cette machine (cible « appliquée ») données
  // aussi directement (un CSM lancé avant leur pose ne les a pas dans son environnement), puis le PAT du dossier.
  // Règle seule, sans vérification réseau : partagée par sessionSecrets et hasEnv (C-5)
  const PAT_VARS = ['AZURE_DEVOPS_PAT', 'AZURE_DEVOPS_EXT_PAT'];
  function secretsFor(cwd) {
    if (!cwd || typeof cwd !== 'string') return { out: [], org: '' };
    const out = V.items.filter(it => it.applied && it.targets?.env && values.has(it.id)).map(it => ({ it, vars: [it.targets.env] }));
    const { it, org } = pick(cwd);
    if (it && isPat(it)) {
      const prev = out.find(x => x.it === it);
      const vars = PAT_VARS;
      if (prev) prev.vars = [...new Set([...prev.vars, ...vars])]; else out.push({ it, vars });
      for (const x of out) if (x.it !== it) x.vars = x.vars.filter(v => !vars.includes(v)); // le PAT du dossier passe avant
    } else if (it?.targets?.env && !out.some(x => x.it === it)) out.push({ it, vars: [it.targets.env] });
    return { out: out.filter(x => x.vars.length), org };
  }
  function sessionSecrets(s) {
    const { out, org } = secretsFor(s?.cwd);
    if (org) {
      const m = get(V.map.orgs[org]), at = m?.orgs?.[org]?.at || 0;
      if (!m || Date.now() - at > RECHECK) resolve(org, s.cwd).catch(() => { });
    }
    return out;
  }
  ctx.vaultEnv = s => Object.fromEntries(sessionSecrets(s).flatMap(({ it, vars }) => vars.map(v => [v, values.get(it.id)])));

  // ---------------------------------------------------------------- coffre chargé sans relancer (lib/vault/live.js)
  const liveFiles = require('./live')(DATA);
  liveFiles.clear();
  ctx.vaultLiveDir = () => liveFiles.DIR;
  ctx.vaultUnload = id => liveFiles.unload(id);
  const collab = s => !!ctx.salonsOf?.(s.id)?.length;
  async function loadInto(s) {
    await loadMissing();
    return liveFiles.load(s.id, ctx.vaultEnv(s));
  }
  // outil `coffre_charger` (lib/memai/mcp.js) : la session qui appelle (jeton des hooks) ; noms seulement, jamais de valeur
  route('POST', /^\/api\/vault\/load-session$/, async ({ req, res }) => {
    await ready;
    const s = ctx.sessions?.get?.(String(req.headers['x-csm-from'] || ''));
    if (!s) return json(res, 403, { error: 'session inconnue' });
    if (collab(s)) return json(res, 403, { error: 'coffre indisponible dans une session partagée avec un contact' });
    let r; try { r = await loadInto(s); } catch (e) { return json(res, 500, { error: 'chargement impossible : ' + e.message }); }
    if (!r.names.length) return json(res, 200, { text: 'Aucun secret du coffre pour cette session (pas de variable sur cette machine). Rien chargé.' });
    json(res, 200, { names: r.names, text: `Coffre chargé dans cette session, sans la relancer : ${r.names.map(n => '`' + n + '`').join(', ')}.\n`
      + '- Bash : disponibles dès la prochaine commande (fichier lu automatiquement avant chaque commande).\n'
      + `- PowerShell : commence chaque commande par \`. '${r.ps1.replaceAll("'", "''")}';\` (le fichier pose ces variables ; ne l'affiche pas).\n`
      + 'Ne jamais afficher, journaliser ni copier ces valeurs.' });
  });
  // menu « Coffre › Charger dans les sessions ouvertes » : toutes les sessions lancées de cette machine
  route('POST', /^\/api\/vault\/load-sessions$/, async ({ res }) => {
    await ready;
    let n = 0;
    for (const s of ctx.sessions?.values?.() || []) {
      if (!s.pty || collab(s)) continue;
      try { if ((await loadInto(s)).names.length) n++; } catch (e) { console.error('coffre : chargement', e.message); }
    }
    json(res, 200, { sessions: n });
  });
  // ordre des lignes du Coffre (glisser-déposer) : ids dans l'ordre voulu ; les ids absents gardent leur rang à la fin
  route('POST', /^\/api\/vault\/order$/, async ({ req, res }) => {
    await ready;
    const b = await readBody(req) || {};
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    const rank = new Map(ids.map((id, i) => [id, i]));
    V.items = V.items.map((it, i) => ({ it, r: rank.has(it.id) ? rank.get(it.id) : ids.length + i })).sort((a, c) => a.r - c.r).map(x => x.it);
    save();
    json(res, 200, { ids: V.items.map(it => it.id) });
  });
  // pour le contexte de la session (lib/csmcontext.js) : noms seulement, jamais de valeur
  ctx.vaultSummary = s => {
    const given = sessionSecrets(s);
    const ids = new Set(given.map(x => x.it.id));
    return { given: given.map(({ it, vars }) => ({ name: it.name, vars })), others: V.items.filter(it => !ids.has(it.id) && values.has(it.id)).map(it => it.name) };
  };
  // avant le lancement d'une nouvelle session (POST /api/sessions) : organisation vérifiée, 4 s au plus
  ctx.vaultPrepare = async cwd => {
    const org = cwd && orgFor(cwd);
    if (!org || (V.map.orgs[org] && get(V.map.orgs[org])?.orgs?.[org]?.ok)) return;
    await Promise.race([resolve(org, cwd).catch(() => { }), new Promise(r => setTimeout(r, 4000))]);
  };
  // au démarrage : organisations des sessions existantes vérifiées (pour leur prochain lancement)
  setTimeout(() => { for (const s of ctx.sessions?.values?.() || []) { const o = orgFor(s.cwd); if (o && !V.map.orgs[o]) resolve(o, s.cwd).catch(() => { }); } }, 8000).unref?.();

  // ---------------------------------------------------------------- vue (jamais de valeur)
  const view = it => ({ id: it.id, name: it.name, kind: it.kind, pat: isPat(it), targets: it.targets || {}, applied: !!it.applied, pendingTargets: hasTargets(it.targets) && !it.applied, updated: it.updated, origin: it.origin || '', orgs: it.orgs || {},
    isDefault: V.map.def === it.id, hasValue: values.has(it.id), conflict: !!V.conflicts[it.id],
    folders: Object.entries(V.map.folders).filter(([, id]) => id === it.id).map(([f]) => f), mappedOrgs: Object.entries(V.map.orgs).filter(([, id]) => id === it.id).map(([o]) => o) });
  function declared() { return declaredList(); }
  const declaredList = () => (ctx.enabledExtensions?.() || []).flatMap(e => (e.secrets || []).filter(x => safeEnvName(x.env)).map(x => ({ ext: e.id, extName: e.name, id: x.id, name: x.name, description: x.description || '', url: x.url || '', targets: cleanTargets({ keychain: x.keychain, env: x.env }) })));
  route('GET', /^\/api\/vault$/, async ({ res }) => {
    await ready;
    json(res, 200, { items: V.items.map(view), conflicts: Object.entries(V.conflicts).map(([id, c]) => ({ id, name: get(id)?.name || c.name, from: c.origin, at: c.updated })),
      warnings: [...warnings.values()], declared: declared(), importOffered: V.importOffered, services: SERVICES, sync: !!settings().syncCode && settings().syncSecrets !== false, platform: IS_MAC ? 'mac' : IS_WIN ? 'win' : 'other' });
  });
  // Raccourci « Back-office ↗ » (3.99.8) : code TOTP du moment calculé avec le secret CSM_ADMIN_TOTP du coffre, ouvert
  // après le # de l'adresse du back-office (jamais envoyé au serveur). Le secret ne sort jamais ; jeton de l'app seul
  // (pas celui des sessions).
  route('POST', /^\/api\/vault\/admin-link$/, async ({ req, res }) => {
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à la machine elle-même' }); // pilotage à distance : non
    await ready;
    const it = V.items.find(x => x.name === 'CSM_ADMIN_TOTP' && values.has(x.id));
    const base = trimEndChar(String(ctx.syncInfo?.()?.url || ''), '/');
    if (!it) return json(res, 404, { error: 'secret du back-office absent du coffre (type « Back-office Kalyxo (secret TOTP) »)' });
    if (!/^https?:\/\//.test(base)) return json(res, 409, { error: 'synchronisation non configurée : adresse du serveur inconnue' });
    const code = totp(values.get(it.id));
    if (!code) return json(res, 400, { error: 'secret TOTP invalide (base32 attendu)' });
    json(res, 200, { url: `${base}/admin#code=${code}` });
  });
  // Secret donné par l'utilisateur dans une session, rangé par la session (outil `coffre` de lib/memai/mcp.js, jeton des
  // hooks) : ajout seulement — jamais de lecture, jamais par-dessus un secret ou une variable déjà pris. Refusé à une
  // session partagée avec un contact. Synchronisé comme le reste du coffre.
  route('POST', /^\/api\/vault\/from-session$/, async ({ req, res }) => {
    await ready;
    const s = ctx.sessions?.get?.(String(req.headers['x-csm-from'] || ''));
    if (!s) return json(res, 403, { error: 'session inconnue' });
    if (ctx.salonsOf?.(s.id)?.length) return json(res, 403, { error: 'coffre indisponible dans une session partagée avec un contact' });
    const b = await readBody(req) || {};
    const value = typeof b.value === 'string' ? b.value.trim() : '';
    // nom = variable d'environnement (3.99.8) : sans espace, en majuscules ; un PAT garde son propre nom (plusieurs PAT
    // possibles), donné aux sessions dans AZURE_DEVOPS_PAT selon l'organisation
    const asVar = x => trimEndChar(String(x || '').trim().toUpperCase().replaceAll(/[^A-Z0-9_]+/g, '_').replace(/^[^A-Z]+/, ''), '_').slice(0, 64);
    const pat = /^AZURE_DEVOPS_(EXT_)?PAT$/.test(asVar(b.env));
    const env = pat ? '' : asVar(b.env || b.name);
    const name = pat ? asVar(b.name) || 'AZURE_DEVOPS_PAT' : env;
    if (!name) return json(res, 400, { error: 'nom manquant (lettres, chiffres et _, sans espace)' });
    if (/^CSM_/.test(name)) return json(res, 400, { error: `nom réservé à Kalyxo : ${name}` }); // clé de signature, back-office…
    if (!validValue(value)) return json(res, 400, { error: 'valeur invalide (1 à 4096 caractères, une seule ligne)' });
    if (env && !safeEnvName(env)) return json(res, 400, { error: `variable refusée : ${env}` });
    const same = V.items.find(x => x.hash === hashOf(value));
    if (same) return json(res, 200, { text: `Déjà dans le coffre sous « ${same.name} »${same.applied && same.targets?.env ? ` (variable \`${same.targets.env}\`)` : ''}. Rien changé.` });
    if (V.items.some(x => x.name.toLowerCase() === name.toLowerCase())) return json(res, 409, { error: `le coffre a déjà un secret « ${name} » : choisis un autre nom, ou laisse l'utilisateur le remplacer dans le Coffre` });
    const targets = env ? { env } : {};
    if (hasTargets(targets) && usedBy(targets)) return json(res, 409, { error: `la variable ${env} est déjà celle d'un autre secret du coffre` });
    const it = { id: crypto.randomBytes(6).toString('hex'), name, kind: pat ? 'azure-pat' : 'secret', targets, orgs: {}, applied: hasTargets(targets), from: 'session' };
    touch(it);
    try { await setValue(it, value); } catch (e) { return json(res, 500, { error: 'enregistrement impossible : ' + e.message }); }
    V.items.push(it);
    if (pat && !get(V.map.def)) { V.map.def = it.id; V.map.updated = Math.max(Date.now(), V.map.updated + 1); }
    save(); ctx.vaultChanged?.();
    // donné dans cette session : chargé aussitôt dans cette session (Bash), sans la relancer (lib/vault/live.js)
    let here = null; try { here = await loadInto(s); } catch (e) { console.error('coffre : chargement', e.message); }
    const sync = settings().syncCode && settings().syncSecrets !== false ? ', synchronisé avec les autres machines' : '';
    const where = pat ? ' comme PAT Azure DevOps (donné aux sessions des dépôts de son organisation dans `AZURE_DEVOPS_PAT` et `AZURE_DEVOPS_EXT_PAT`)'
      : it.applied ? ` (variable \`${env}\`, donnée aux prochaines sessions)`
        : it.targetBlocked ? ` ; la variable ${env} contient déjà une autre valeur sur cette machine : l'utilisateur choisit dans le Coffre (« Utiliser ici aussi »)` : '';
    const loaded = here && (pat ? here.names.includes('AZURE_DEVOPS_PAT') : here.names.includes(env));
    json(res, 200, { text: `Rangé dans le coffre sous « ${name} »${where}${sync}. `
      + (loaded ? `Déjà chargé dans cette session : sous Bash dès la prochaine commande ; sous PowerShell, commence la commande par \`. '${here.ps1.replaceAll("'", "''")}';\`.`
        : 'Cette session ne l\'a pas dans son environnement (prochain lancement).') });
  });
  route('POST', /^\/api\/vault$/, async ({ req, res }) => {
    await ready;
    const b = await readBody(req) || {};
    const kind = KINDS.includes(b.kind) ? b.kind : 'secret', name = cleanName(b.name);
    if (!name) return json(res, 400, { error: 'nom manquant' });
    if (!validValue(b.value)) return json(res, 400, { error: 'valeur invalide (1 à 4096 caractères, une seule ligne)' });
    const targets = cleanTargets(b.targets);
    if (hasTargets(targets) && usedBy(targets)) return json(res, 409, { error: 'cette cible est déjà celle d’un autre secret du coffre' });
    const it = { id: crypto.randomBytes(6).toString('hex'), name, kind, targets, orgs: {}, applied: hasTargets(targets) };
    if (hasTargets(targets) && b.overwrite !== true) {
      const cur = await backend.readTarget(targets).catch(() => null);
      if (cur && cur !== b.value.trim()) return json(res, 409, { error: 'la cible contient déjà une autre valeur (posée par un autre outil)', exists: true });
    }
    touch(it);
    try { await setValue(it, b.value.trim(), { overwrite: true }); } catch (e) { return json(res, 500, { error: 'enregistrement impossible : ' + e.message }); }
    V.items.push(it);
    if (kind === 'azure-pat' && (b.isDefault === true || !get(V.map.def))) { V.map.def = it.id; V.map.updated = Math.max(Date.now(), V.map.updated + 1); }
    save(); ctx.vaultChanged?.();
    json(res, 200, view(it));
  });
  route('PATCH', /^\/api\/vault\/([0-9a-f]{12})$/, async ({ req, res, m }) => {
    await ready;
    const it = get(m[1]);
    if (!it) return json(res, 404, { error: 'secret inconnu' });
    const b = await readBody(req) || {};
    if (b.value !== undefined && !validValue(b.value)) return json(res, 400, { error: 'valeur invalide (1 à 4096 caractères, une seule ligne)' });
    const targets = b.targets && typeof b.targets === 'object' ? cleanTargets(b.targets) : it.targets || {};
    const applyHere = b.applyTargets === true || !!(b.targets && typeof b.targets === 'object');
    if (applyHere && hasTargets(targets)) {
      if (usedBy(targets, it.id)) return json(res, 409, { error: 'cette cible est déjà celle d’un autre secret du coffre' });
      const v = b.value !== undefined ? b.value.trim() : values.get(it.id);
      const cur = await backend.readTarget(targets).catch(() => null);
      if (cur && cur !== v && b.overwrite !== true) return json(res, 409, { error: 'la cible contient déjà une autre valeur (posée par un autre outil)', exists: true });
    }
    if (typeof b.name === 'string' && cleanName(b.name)) it.name = cleanName(b.name);
    if (applyHere) { it.targets = targets; it.applied = hasTargets(targets); delete it.targetBlocked; }
    if (b.value !== undefined) {
      try { await setValue(it, b.value.trim(), { overwrite: true }); } catch (e) { return json(res, 500, { error: 'enregistrement impossible : ' + e.message }); }
      it.orgs = {}; // nouvelle valeur : à revérifier
    } else if (applyHere && it.applied && values.has(it.id)) { try { await backend.writeTarget(it.targets, values.get(it.id), { overwrite: true }); } catch (e) { return json(res, 500, { error: e.message }); } }
    if (b.isDefault === true && isPat(it)) { V.map.def = it.id; V.map.updated = Math.max(Date.now(), V.map.updated + 1); }
    touch(it); save(); ctx.vaultChanged?.();
    json(res, 200, view(it));
  });
  async function remove(id, { propagate = true } = {}) {
    const it = get(id);
    if (!it) return false;
    const v = values.get(id), t = it.targets || {};
    // cible retirée seulement si elle contient encore la valeur du coffre (jamais une valeur posée par quelqu'un d'autre)
    if (v && it.applied && hasTargets(t)) { try { if (await backend.readTarget(t) === v) await backend.removeTarget(t); } catch { } }
    await backend.drop(id); values.delete(id);
    V.items = V.items.filter(x => x !== it);
    refreshOpen(id);
    for (const [k, x] of Object.entries(V.map.orgs)) if (x === id) delete V.map.orgs[k];
    for (const [k, x] of Object.entries(V.map.folders)) if (x === id) delete V.map.folders[k];
    if (V.map.def === id) V.map.def = V.items.find(x => isPat(x))?.id || '';
    V.map.updated = Math.max(Date.now(), V.map.updated + 1);
    if (propagate) V.deleted[id] = Math.max(Date.now(), (it.updated || 0) + 1);
    if (V.conflicts[id]) { await backend.drop(id + '.c'); values.delete(id + '.c'); delete V.conflicts[id]; }
    save();
    return true;
  }
  route('DELETE', /^\/api\/vault\/([0-9a-f]{12})$/, async ({ res, m }) => {
    await ready;
    if (!await remove(m[1])) return json(res, 404, { error: 'secret inconnu' });
    ctx.vaultChanged?.();
    json(res, 200, { ok: true });
  });
  // « Copier » : la seule route qui renvoie une valeur (jeton complet de l'interface seulement, confirmation dans l'interface)
  route('POST', /^\/api\/vault\/([0-9a-f]{12})\/reveal$/, async ({ res, m }) => {
    await ready;
    const it = get(m[1]);
    if (!it || !values.has(it.id)) return json(res, 404, { error: 'secret inconnu' });
    json(res, 200, { value: values.get(it.id) });
  });
  route('POST', /^\/api\/vault\/([0-9a-f]{12})\/check$/, async ({ req, res, m }) => {
    await ready;
    const it = get(m[1]);
    if (it && isPat(it) && !values.has(it.id)) await loadMissing(); // valeur pas encore relue (PowerShell lent au démarrage)
    if (!it || !isPat(it) || !values.has(it.id)) return json(res, 404, { error: 'PAT inconnu' });
    const b = await readBody(req) || {};
    const orgs = [...new Set([...(azure.ORG.test(b.org || '') ? [b.org] : []), ...Object.keys(it.orgs || {}), ...Object.keys(V.map.orgs)])];
    const out = {};
    for (const org of orgs) {
      const r = await azure.verify(org, values.get(it.id));
      out[org] = r;
      if (r !== 'error') it.orgs = { ...(it.orgs || {}), [org]: { ok: r === 'ok', at: Date.now() } };
      if (r === 'ok' && !V.map.orgs[org]) { V.map.orgs[org] = it.id; V.map.updated = Math.max(Date.now(), V.map.updated + 1); warnings.delete(org); }
    }
    save();
    json(res, 200, { results: out, item: view(it) });
  });
  // PAT choisi à la main pour un dossier sans organisation détectable (id vide : retiré)
  route('PUT', /^\/api\/vault\/folder$/, async ({ req, res }) => {
    const b = await readBody(req) || {};
    if (typeof b.cwd !== 'string' || !b.cwd.trim()) return json(res, 400, { error: 'dossier manquant' });
    const key = portable(b.cwd.trim());
    if (b.id) { if (!get(b.id)) return json(res, 404, { error: 'secret inconnu' }); V.map.folders = { ...V.map.folders, [key]: b.id }; } else { const f = { ...V.map.folders }; delete f[key]; V.map.folders = f; }
    V.map.updated = Math.max(Date.now(), V.map.updated + 1);
    save(); ctx.vaultChanged?.();
    json(res, 200, { ok: true, folder: key, org: orgFor(b.cwd.trim()) });
  });
  // conflit : garder la valeur d'ici, ou prendre celle reçue
  route('POST', /^\/api\/vault\/conflict\/([0-9a-f]{12})$/, async ({ req, res, m }) => {
    await ready;
    const c = V.conflicts[m[1]], it = get(m[1]);
    if (!c) return json(res, 404, { error: 'aucun conflit' });
    const b = await readBody(req) || {};
    if (b.keep === 'remote') {
      const rv = values.get(m[1] + '.c');
      if (!rv) return json(res, 409, { error: 'valeur reçue introuvable : attends la prochaine synchro' });
      const target = it || { id: m[1], orgs: {} };
      Object.assign(target, { name: c.name, kind: c.kind, targets: c.targets, applied: !!target.applied || safeReceived(c.kind, c.targets) });
      await setValue(target, rv);
      if (!it) V.items.push(target);
      touch(target); target.base = target.hash;
    } else if (it) { touch(it); it.base = c.hash; } // la nôtre repart, plus récente que la version reçue
    await backend.drop(m[1] + '.c'); values.delete(m[1] + '.c'); delete V.conflicts[m[1]];
    save(); ctx.vaultChanged?.();
    json(res, 200, { ok: true });
  });

  // ---------------------------------------------------------------- import des PAT déjà présents (une fois, avec accord)
  async function importCandidates() {
    const out = [];
    const envNames = new Set(Object.keys(process.env).filter(k => /^AZURE_DEVOPS_(EXT_)?PAT\w*$/i.test(k)));
    for (const x of declared()) if (x.targets.env) envNames.add(x.targets.env);
    const known = new Set(V.items.flatMap(x => [x.targets?.env, x.targets?.keychain]).filter(Boolean));
    for (const env of envNames) {
      if (known.has(env)) continue;
      let v = null; try { v = await backend.readTarget({ env }); } catch { }
      if (!v && process.env[env]) v = process.env[env];
      if (v) out.push({ key: 'env:' + env, name: env, kind: /AZURE_DEVOPS/i.test(env) ? 'azure-pat' : 'secret', targets: { env } });
    }
    if (IS_MAC) for (const x of declared()) {
      if (!x.targets.keychain || known.has(x.targets.keychain)) continue;
      let v = null; try { v = await backend.readTarget({ keychain: x.targets.keychain }); } catch { }
      if (v) out.push({ key: 'kc:' + x.targets.keychain, name: x.name || x.targets.keychain, kind: 'secret', targets: x.targets });
    }
    return out;
  }
  route('GET', /^\/api\/vault\/import$/, async ({ res }) => { await ready; json(res, 200, { offered: V.importOffered, candidates: await importCandidates() }); });
  route('POST', /^\/api\/vault\/import$/, async ({ req, res }) => {
    await ready;
    const b = await readBody(req) || {};
    const want = new Set(Array.isArray(b.keys) ? b.keys : []);
    let n = 0;
    for (const c of await importCandidates()) {
      if (!want.has(c.key)) continue;
      let v = null; try { v = await backend.readTarget(c.targets); } catch { }
      if (!v && c.targets.env) v = process.env[c.targets.env] || null;
      if (!v || !validValue(v)) continue;
      const it = { id: crypto.randomBytes(6).toString('hex'), name: c.name, kind: c.kind, targets: c.targets, orgs: {}, applied: true };
      touch(it); await setValue(it, v.trim(), { writeTargets: false });
      V.items.push(it); n++;
      if (it.kind === 'azure-pat' && !get(V.map.def)) { V.map.def = it.id; V.map.updated = Math.max(Date.now(), V.map.updated + 1); }
    }
    V.importOffered = true; save();
    if (n) ctx.vaultChanged?.();
    json(res, 200, { imported: n });
  });

  // ---------------------------------------------------------------- synchro (lib/sync.js)
  // Valeur changée hors de l'app (cible relue à chaque synchro) : devient la nouvelle valeur à diffuser.
  async function refreshFromTargets() {
    await ready;
    let changed = false;
    for (const it of V.items) {
      const t = it.targets || {};
      if (!it.applied || !hasTargets(t) || V.conflicts[it.id]) continue;
      let v = null; try { v = await backend.readTarget(t); } catch { }
      if (v && validValue(v) && hashOf(v.trim()) !== it.hash) { await setValue(it, v.trim(), { writeTargets: false }); it.orgs = {}; touch(it); changed = true; }
    }
    if (changed) save();
  }
  // autodestruction (lib/wipe.js) : cibles posées par CSM (trousseau, variables de l'utilisateur) et valeurs retirées
  // ce qui résiste (trousseau verrouillé, écriture refusée) lève une erreur, sans nom ni valeur : dit dans le compte rendu
  const wipeAll = async () => {
    let left = 0;
    for (const it of [...V.items]) {
      try { if (it.targets && Object.keys(it.targets).length) { await backend.removeTarget(it.targets); if (await backend.readTarget(it.targets)) left++; } } catch { left++; }
      try { await backend.drop(it.id); } catch { left++; }
    }
    left += await backend.left(V.items.map(it => it.id));
    if (left) throw new Error(`${left} élément(s) du coffre non effacé(s)`);
  };
  // variable `name` donnée par le coffre aux sessions de ce dossier (même règle que sessionSecrets, secretsFor, sans
  // vérification réseau) : booléen, jamais la valeur ; une valeur pas encore relue compte comme absente
  function hasEnv(name, cwd) {
    if (typeof name !== 'string' || !name) return false;
    return secretsFor(cwd).out.some(x => values.has(x.it.id) && x.vars.includes(name));
  }
  // PAT accepté par une organisation Azure DevOps (mise à jour d'une extension, lib/extfetch.js) ; interne, jamais
  // exposé par une route. Sans probe (contrôle automatique) : seulement un PAT déjà vérifié pour cette organisation,
  // aucun autre PAT n'est essayé ; probe (geste de l'utilisateur) : ceux du coffre le sont, comme pour une session.
  async function azurePat(org, { probe = false } = {}) {
    await ready;
    if (!azure.ORG.test(org || '')) return '';
    const good = it => isPat(it) && values.has(it.id) && it.orgs?.[org]?.ok === true;
    const it = [get(V.map.orgs[org]), get(V.map.def), ...V.items].find(good) || (probe ? get(await resolve(org)) : null);
    return it ? values.get(it.id) || '' : '';
  }
  // Secret rangé par CSM lui-même (clé de signature des extensions, lib/extupdate.js), sans cible : jamais posé dans
  // l'environnement d'une session. named : jamais un secret créé par une session (elle choisirait la clé) ; null si une valeur de ce nom existe mais n'est pas encore lisible.
  async function named(name) {
    await ready;
    const list = V.items.filter(x => x.name === name && x.kind === 'secret' && x.from !== 'session');
    if (list.some(x => !values.has(x.id))) { await loadMissing(); if (list.some(x => !values.has(x.id))) return null; }
    return list.map(x => values.get(x.id));
  }
  async function addNamed(name, value) {
    const it = { id: crypto.randomBytes(6).toString('hex'), name, kind: 'secret', targets: {}, orgs: {}, applied: false };
    touch(it);
    await setValue(it, value);
    V.items.push(it); save(); ctx.vaultChanged?.();
  }
  ctx.vault = {
    wipeAll, hasEnv, azurePat, named, addNamed,
    on: () => settings().syncSecrets !== false,
    ready, refreshFromTargets,
    // documents à envoyer : secrets (avec leur valeur, chiffrés par la synchro), suppressions, associations
    docs() {
      const out = new Map();
      for (const it of V.items) {
        if (V.conflicts[it.id] || !values.has(it.id)) continue;
        out.set('sec-' + it.id, { v: 1, id: it.id, name: it.name, kind: it.kind, targets: it.targets || {}, value: values.get(it.id), updated: it.updated, origin: it.origin || machine(), ...(it.from ? { from: it.from } : {}) });
      }
      for (const [id, updated] of Object.entries(V.deleted)) if (!get(id)) out.set('sec-' + id, { v: 1, id, deleted: true, updated });
      out.set('sec-map', { v: 1, id: 'map', map: { orgs: V.map.orgs, folders: V.map.folders, def: V.map.def }, updated: V.map.updated || 1 });
      return out;
    },
    // valeurs à masquer dans les fiches envoyées lisibles au serveur (lib/memai/redact.js, mémoire centrale) ; interne,
    // jamais exposé par une route. null (l'envoi attend le tour suivant) tant que les valeurs n'ont pas été relues, que
    // l'une d'elles manque ou que la dernière lecture a échoué : une nouvelle lecture est alors lancée
    maskValues() {
      if (loaded && !loadFailed && !missing().length) return [...values.values()];
      loadMissing();
      return null;
    },
    // envoyé : la valeur envoyée devient la base commune (conflits)
    sent(uid) { const it = get(uid.slice(4)); if (it) { it.base = it.hash; save(); } },
    // reçu : true si quelque chose a changé ici. Règles : rien n'écrase une valeur modifiée ici depuis la dernière
    // synchro ; deux valeurs différentes modifiées des deux côtés (ou première rencontre) → conflit à trancher.
    async receive(uid, d) {
      await ready;
      if (!d || d.v !== 1) return false;
      if (uid === 'sec-map') {
        if (!d.map || !(Number(d.updated) > (V.map.updated || 0))) return false;
        const ok = id => typeof id === 'string' && ID.test(id);
        V.map = { orgs: Object.fromEntries(Object.entries(d.map.orgs || {}).filter(([o, id]) => azure.ORG.test(o) && ok(id))),
          folders: Object.fromEntries(Object.entries(d.map.folders || {}).filter(([f, id]) => typeof f === 'string' && f.length < 1000 && ok(id))),
          def: ok(d.map.def) ? d.map.def : '', updated: Number(d.updated) };
        save(); return true;
      }
      const id = uid.slice(4);
      if (!ID.test(id) || d.id !== id) return false;
      const it = get(id), updated = Number(d.updated) || 0;
      if (d.deleted) {
        if (!it || (it.updated || 0) >= updated) return false;
        if (it.hash && it.base && it.hash !== it.base) return false; // modifié ici depuis : gardé, il repartira
        await remove(id, { propagate: false });
        return true;
      }
      if (V.deleted[id] && V.deleted[id] >= updated) return false; // supprimé ici après cette version
      if (!validValue(d.value)) return false;
      const rh = hashOf(d.value), meta = { name: cleanName(d.name) || 'secret', kind: KINDS.includes(d.kind) ? d.kind : 'secret', targets: cleanTargets(d.targets) };
      if (!it) {
        const n = { id, ...meta, ...(d.from === 'session' ? { from: 'session' } : {}), orgs: {}, updated, origin: String(d.origin || '').slice(0, 80), applied: safeReceived(meta.kind, meta.targets) && !usedBy(meta.targets, id) };
        await setValue(n, d.value); n.base = rh; V.items.push(n); delete V.deleted[id]; save(); return true;
      }
      if (rh === it.hash) { // même valeur : seules les métadonnées plus récentes sont prises
        it.base = rh;
        if (updated > (it.updated || 0)) { const sameT = JSON.stringify(it.targets || {}) === JSON.stringify(meta.targets); Object.assign(it, meta, { kind: it.kind, updated, origin: String(d.origin || '').slice(0, 80) }); if (!sameT) it.applied = safeReceived(it.kind, it.targets) && !usedBy(it.targets, id); }
        save(); return true;
      }
      if (updated <= (it.updated || 0) && it.hash !== it.base) return false; // version plus ancienne, la nôtre repartira
      const localChanged = !it.base || it.hash !== it.base;
      if (!localChanged) {
        const sameT = JSON.stringify(it.targets || {}) === JSON.stringify(meta.targets);
        Object.assign(it, meta, { kind: it.kind, updated, origin: String(d.origin || '').slice(0, 80), orgs: {} });
        if (!sameT) it.applied = safeReceived(it.kind, it.targets) && !usedBy(it.targets, id);
        await setValue(it, d.value); it.base = rh; save(); return true;
      }
      if (rh === it.base) return false; // seule la nôtre a changé : elle repartira
      // modifiée des deux côtés (ou première rencontre de deux valeurs différentes) : rien n'est écrasé
      await backend.put(id + '.c', d.value); values.set(id + '.c', d.value);
      V.conflicts[id] = { ...meta, hash: rh, updated, origin: String(d.origin || '').slice(0, 80) };
      save(); return true;
    },
  };
};

module.exports.hashOf = hashOf;
module.exports.SERVICES = SERVICES;
