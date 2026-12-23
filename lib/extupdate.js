'use strict';
// Mise à jour des extensions importées (lib/extensions.js) : contrôle de leur lien à l'ouverture puis chaque heure
// (ETag : rien n'est téléchargé quand rien n'a changé), application seule ou à approuver, version d'avant gardée,
// et publication d'une extension par son auteur (fichier signé, chiffré en option : lib/extsign.js).
//
// Une extension guide Claude. Appliquée seule seulement si : même id, version supérieure, fichier valide, même adresse,
// signature de l'auteur quand elle en a un, et rien de sensible en plus (lib/extdiff.js). Sinon elle attend l'accord.
// Jamais de contrôle pour une extension désactivée, figée ou supprimée. Aucune adresse ni clé n'est écrite dans un journal.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { fetchLink, checkUrl } = require('./extfetch');
const { compareVersions, compare, canon } = require('./extdiff');
const sign = require('./extsign');

const MODES = ['auto', 'ask', 'frozen'];
const SIGN_KEY = 'CSM_EXTENSION_SIGN_KEY'; // nom dans le coffre de l'auteur
const hash = v => crypto.createHash('sha256').update(v).digest('hex').slice(0, 32);
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

module.exports = function (ctx, api) {
  const { route, json, readBody } = ctx;
  const { DATA, state, saveState, cleanExtension, cleanEngineering, stored, plain, readLocal, fileOf, writeExt, carryUpdate, imported, reload, refresh } = api;
  const PENDING = path.join(DATA, 'extensions-pending'), PREVIOUS = path.join(DATA, 'extensions-previous'), BETWEEN = path.join(DATA, 'extensions-between'), OUT = path.join(DATA, 'extensions-published');
  const EVERY = num(process.env.CSM_EXT_CHECK_EVERY, 3600e3), DELAY = num(process.env.CSM_EXT_CHECK_DELAY, 20e3);

  // par extension : mode, link (ajouté par l'utilisateur), file (nom suivi dans un dossier), validators, checkedAt, okAt,
  // error, skip (versions ≤ celle-ci : plus proposées), sigs (signataire → date de sa dernière version acceptée), pending,
  // last, unseen (mise à jour faite seule, pas encore regardée), prevLink (liens de la version gardée), published
  state.updates = Object.assign(Object.create(null), state.updates);
  const U = id => state.updates[id] || (state.updates[id] = {});
  const modeOf = id => (MODES.includes(state.updates[id]?.mode) ? state.updates[id].mode : 'auto');
  const linkOf = (id, ext) => ext.updateUrl || state.updates[id]?.link || (Object.hasOwn(state.urls || {}, id) ? state.urls[id] : '') || '';
  const isOn = id => !state.disabled[id];
  const read = (dir, id) => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8')); } catch { return null; } };
  const drop = (dir, id) => fs.rmSync(path.join(dir, `${id}.json`), { force: true });
  const clearPending = id => { if (state.updates[id]?.pending) delete state.updates[id].pending; drop(PENDING, id); };

  // ---------------------------------------------------------------- appelé par lib/extensions.js
  // Version gardée = la dernière que l'utilisateur a vue ou approuvée : les mises à jour faites seules ne l'écrasent pas
  // tant qu'il n'a pas ouvert « Voir ce qui a changé », sinon la deuxième cacherait ce que la première a changé
  function keepPrevious(id, local) {
    const u = U(id);
    if (u.unseen && read(PREVIOUS, id)) return;
    writeExt(path.join(PREVIOUS, `${id}.json`), local.o);
    u.prevLink = { link: u.link || '', url: (Object.hasOwn(state.urls || {}, id) && state.urls[id]) || '' };
  }
  const savePrevious = (id, local) => { try { keepPrevious(id, local); } catch { /* disque plein : pas de retour possible, l'import demandé se fait */ } };
  // point de comparaison : version gardée tant que des mises à jour n'ont pas été regardées, sinon celle d'ici
  function reference(id, local) {
    const o = state.updates[id]?.unseen && read(PREVIOUS, id);
    try { if (o) return { o, ext: cleanExtension(o) }; } catch { /* version gardée illisible */ }
    return local;
  }
  // fichier remplacé (import, synchro) : ce qui était su de l'ancien lien ne vaut plus
  // keepTrace : remplacée par la synchro, ce qui n'a pas été regardé reste à regarder
  function replaced(id, { file = '', back = '', fromLink = false, keepTrace = false } = {}) {
    clearPending(id);
    const u = U(id);
    for (const k of ['validators', 'error', 'file', 'skip', ...(keepTrace ? [] : ['last', 'unseen']), ...(fromLink ? ['link'] : [])]) delete u[k];
    if (!keepTrace) drop(BETWEEN, id);
    if (file) u.file = file;
    if (back) { u.skip = back; if (modeOf(id) === 'auto') u.mode = 'ask'; }
  }
  function forget(id) { clearPending(id); drop(PREVIOUS, id); drop(BETWEEN, id); delete state.updates[id]; }
  // version reçue par la synchro, différente de celle d'ici : true = celle d'ici reste en place
  function holds(id, { ext, raw, cmp, from }) {
    const u = U(id), local = readLocal(id);
    // signée : rien de la synchro n'est repris, quels que soient la version ou le signataire reçus
    if (local.ext.updateSigner) { if (isOn(id) && modeOf(id) !== 'frozen' && linkOf(id, local.ext)) soon(id); return true; }
    if (modeOf(id) === 'frozen') return true;
    if (cmp !== 1) return false;
    if (u.skip && [-1, 0].includes(compareVersions(ext.version, u.skip))) return true;
    if (!isOn(id) || !linkOf(id, local.ext)) return false;
    // elle se met à jour ici par son propre lien : contrôlé tout de suite. Lien injoignable d'ici : la version reçue
    // attend l'accord
    propose(id, local, { ext, raw, source: 'sync', from });
    soon(id);
    return true;
  }

  // ---------------------------------------------------------------- décision
  function compareWith(id, local, ext, raw) {
    return compare(local.ext, ext, { ea: local.o.engineering, eb: raw.engineering, link: linkOf(id, local.ext) });
  }
  // ce qui demande l'accord, face à la version d'ici et, tant qu'elle n'a pas été regardée, face à la dernière vue : une
  // protection retirée puis rendue sans elle en deux versions ne passe pas
  function reasonsFor(id, local, ext, raw) {
    const ref = reference(id, local), out = compareWith(id, local, ext, raw).reasons;
    if (ref !== local) for (const r of compareWith(id, ref, ext, raw).reasons) if (!out.some(x => x.k === r.k && x.v === r.v)) out.push(r);
    return out;
  }
  const guides = changes => changes.filter(c => ['instructions', 'action', 'prompt', 'template', 'templateOptions', 'labels', 'engineering'].includes(c.kind));
  // version d'ici jamais regardée, dont les consignes ne se voient plus en comparant la dernière vue et la suivante
  const hidden = (id, local, ext, raw) => {
    const ref = reference(id, local);
    return ref !== local && guides(compareWith(id, ref, local.ext, local.o).changes).length > 0 && guides(compareWith(id, local, ext, raw).changes).length > 0;
  };
  function propose(id, local, { ext, raw, source, from = '' }) {
    const reasons = reasonsFor(id, local, ext, raw);
    if (source === 'sync') reasons.unshift({ k: 'sync', v: String(from || '').slice(0, 80) });
    const text = writeExt(path.join(PENDING, `${id}.json`), raw);
    U(id).pending = { version: ext.version, hash: hash(text), base: hash(local.raw), source, reasons, at: Date.now() };
    saveState();
  }
  function apply(id, local, { ext, raw, auto }) {
    const reasons = reasonsFor(id, local, ext, raw), ref = reference(id, local), { changes } = compareWith(id, ref, ext, raw);
    const was = state.updates[id]?.unseen ? state.updates[id].last : null; // mises à jour pas encore regardées : cumulées
    let between = auto && was?.between || '';
    if (auto && hidden(id, local, ext, raw)) { writeExt(path.join(BETWEEN, `${id}.json`), local.o); between = local.ext.version; }
    if (!between) drop(BETWEEN, id);
    keepPrevious(id, local); // impossible (disque plein) : pas de mise à jour sans retour possible
    writeExt(fileOf(id), raw);
    const u = U(id);
    clearPending(id); delete u.skip; delete u.error;
    u.unseen = !!auto; // approuvée : les changements depuis la version gardée viennent d'être montrés
    u.last = { at: Date.now(), from: ref.ext.version, to: ext.version, auto: !!auto, seen: !auto, reasons, between, guidance: guides(changes).length > 0 || !!(auto && was?.guidance) };
    // une mise à jour n'est pas un import : une suppression faite sur une autre machine garde le dessus (putExtension)
    if (!state.at[id]) state.at[id] = 1;
    saveState();
    reload();
  }

  // contenu reçu du lien : appliqué, proposé, ou rien de nouveau. Exception : refusé (message affiché dans la liste)
  function consider(id, local, text, { manual }) {
    let o; try { o = JSON.parse(text); } catch { throw new Error('le lien ne donne pas un fichier d’extension valide'); }
    let ext; try { ext = cleanExtension(o); } catch (e) { throw new Error('nouvelle version refusée : ' + e.message); }
    if (ext.id !== id) throw new Error('le lien donne une autre extension : refusée');
    carryUpdate(ext, local.ext);
    const raw = stored(ext, o.engineering), u = U(id);
    const c = compareVersions(ext.version, local.ext.version);
    if (c === null) { if (ext.version === local.ext.version) return done(id); throw new Error('numéro de version illisible (« 1.2.3 » attendu)'); }
    const skipped = !!u.skip && [-1, 0].includes(compareVersions(ext.version, u.skip));
    if (c === -1) throw new Error('version plus ancienne refusée');
    // même version : rien, sauf un bloc engineering absent ou différent ici (la synchro ne le transporte pas), à approuver
    const engOnly = c === 0 && raw.engineering !== undefined && canon(raw.engineering) !== canon(local.o.engineering) && canon(plain(ext)) === canon(plain(local.ext));
    if ((c === 0 && !engOnly) || (skipped && !manual)) return done(id);
    const reasons = reasonsFor(id, local, ext, raw);
    if (modeOf(id) === 'auto' && !reasons.length && c === 1) { apply(id, local, { ext, raw, auto: true }); return 'applied'; }
    propose(id, local, { ext, raw, source: 'link' });
    return 'pending';
  }
  function done(id) { if (state.updates[id]?.pending?.source === 'link') clearPending(id); return 'none'; }

  // ---------------------------------------------------------------- contrôle d'une extension
  const running = new Map(); // un seul contrôle à la fois par extension
  function check(id, { manual = false } = {}) {
    if (running.has(id)) return running.get(id);
    const p = checkNow(id, manual).finally(() => running.delete(id));
    running.set(id, p);
    return p;
  }
  async function checkNow(id, manual) {
    const start = readLocal(id);
    if (!start || !isOn(id) || (modeOf(id) === 'frozen' && !manual) || ctx.isWiping?.()) return 'none';
    const link = linkOf(id, start.ext);
    if (!link) return 'none';
    let got, error = '';
    const u0 = U(id);
    try { got = await fetchLink(link, { validators: manual ? {} : u0.validators, file: u0.file, azurePat: org => ctx.vault?.azurePat?.(org, { probe: manual }) }); } catch (e) { error = e.message; }
    // pendant l'attente : supprimée, désactivée, figée, remplacée ou lien changé → rien n'est appliqué
    const local = readLocal(id);
    if (!local || !isOn(id) || (modeOf(id) === 'frozen' && !manual) || local.raw !== start.raw || linkOf(id, local.ext) !== link || ctx.isWiping?.() || ctx.shuttingDown) return 'none';
    const u = U(id);
    u.checkedAt = Date.now();
    let result = 'none';
    if (!error) {
      u.okAt = u.checkedAt;
      if (!got.unchanged) {
        delete u.validators; delete u.error;
        try {
          const { name, text } = pick(id, local, got.files);
          result = consider(id, local, text, { manual });
          U(id).validators = got.validators; // gardés seulement une fois le contenu accepté : un fichier refusé est relu
          if (name) U(id).file = name;
        } catch (e) { error = e instanceof RangeError ? 'le lien ne donne pas un fichier d’extension valide' : e.message; }
      }
    }
    if (error) U(id).error = String(error).slice(0, 300); else if (got.unchanged) delete u.error;
    saveState();
    ctx.broadcast?.({ t: 'extensions', quiet: true }); // liste relue, sans redemander les jetons manquants
    return error && result === 'none' ? 'error' : result;
  }
  // fichier de cette extension parmi ceux du lien ; signature vérifiée avant de lire quoi que ce soit du contenu
  function pick(id, local, files) {
    const { updateSigner: signer, updateKey: key } = local.ext, u = U(id);
    let refused = null;
    for (const f of files) {
      const env = sign.parseEnvelope(f.content);
      if (!env) {
        if (signer) { refused = new Error('signature absente : cette extension ne se met à jour que signée par son auteur'); continue; }
        let o = null; try { o = JSON.parse(f.content); } catch { /* fichier abîmé : signalé s'il est seul */ }
        if (o?.id === id || files.length === 1) return { name: f.name, text: f.content };
        continue;
      }
      let r; try { r = sign.open(env, { signer, key, after: u.sigs?.[signer] || 0 }); } catch (e) { refused = e; continue; }
      // version annoncée = version du contenu signé
      let o = null; try { o = JSON.parse(r.text); } catch { }
      if (o?.version !== r.version) { refused = new Error('fichier signé invalide'); continue; }
      if (o.id !== id) { refused = new Error('le lien donne une autre extension : refusée'); continue; }
      u.sigs = { ...u.sigs, [signer]: r.at };
      return { name: f.name, text: r.text };
    }
    throw refused || new Error('cette extension n’est plus à cette adresse');
  }

  // ---------------------------------------------------------------- à l'ouverture, puis chaque heure
  const due = (e, all) => isOn(e.id) && modeOf(e.id) !== 'frozen' && linkOf(e.id, e) && (all || Date.now() - (state.updates[e.id]?.checkedAt || 0) >= EVERY);
  let pass = null;
  function checkAll({ all = false } = {}) {
    return pass || (pass = (async () => {
      for (const e of imported()) if (due(e, all) && !ctx.shuttingDown) await check(e.id).catch(() => { });
    })().finally(() => { pass = null; }));
  }
  if (EVERY > 0) {
    setTimeout(() => checkAll({ all: true }), DELAY).unref?.();
    // heure comptée à l'horloge : après une mise en veille, le contrôle en retard part dans la minute
    setInterval(() => { if (process.uptime() * 1000 > DELAY) checkAll(); }, Math.min(60e3, EVERY)).unref?.();
  }
  const soonTimers = new Map();
  function soon(id) {
    if (soonTimers.has(id) || EVERY <= 0) return;
    const t = setTimeout(() => { soonTimers.delete(id); check(id).catch(() => { }); }, 500);
    t.unref?.(); soonTimers.set(id, t);
  }

  // ---------------------------------------------------------------- interface
  const last = u => (u.last ? { at: u.last.at, from: u.last.from, to: u.last.to, auto: u.last.auto, guidance: u.last.guidance, between: u.last.between || '', seen: !!u.last.seen } : null);
  function view(e) {
    const u = state.updates[e.id] || {}, prev = read(PREVIOUS, e.id);
    return {
      url: linkOf(e.id, e), own: !!e.updateUrl, mode: modeOf(e.id), checkedAt: u.checkedAt || 0, okAt: u.okAt || 0, error: u.error || '',
      signed: !!e.updateSigner, encrypted: !!e.updateKey, previous: prev ? String(prev.version || '') : '', last: last(u),
      pending: u.pending ? { version: u.pending.version, hash: u.pending.hash, reasons: u.pending.reasons } : null,
      published: u.published ? { version: u.published.version, at: u.published.at } : null,
    };
  }
  const R = (tail, method, fn) => route(method, new RegExp(`^/api/extensions/([a-z0-9-]+)/${tail}$`), async ({ req, res, m }) => {
    const local = readLocal(m[1]);
    if (!local) return json(res, 404, { error: 'extension importée inconnue' });
    try { await fn({ req, res, id: m[1], local }); } catch (e) { json(res, 400, { error: e.message }); }
  });
  const viewOf = id => { const l = readLocal(id); return l ? view(l.ext) : null; };

  // « Mettre à jour » : contrôle immédiat ; appliquée ou proposée selon les mêmes règles
  R('check', 'POST', async ({ res, id, local }) => {
    if (!isOn(id)) throw new Error('extension désactivée : active-la d’abord');
    if (!linkOf(id, local.ext)) throw new Error('aucun lien de mise à jour');
    const result = await check(id, { manual: true });
    json(res, 200, { result, update: viewOf(id) });
  });
  R('update-settings', 'POST', async ({ req, res, id, local }) => {
    const { mode, url } = await readBody(req) || {}, u = U(id);
    if (mode !== undefined && !MODES.includes(mode)) throw new Error('réglage inconnu');
    if (url !== undefined) {
      if (local.ext.updateUrl) throw new Error('cette extension a déjà son lien de mise à jour, dans son fichier');
      const link = String(url || '').trim() ? checkUrl(url).href : '';
      if (state.urls) delete state.urls[id];
      if (link) u.link = link; else delete u.link;
      for (const k of ['validators', 'error', 'file', 'checkedAt', 'okAt']) delete u[k];
      clearPending(id);
    }
    const was = modeOf(id);
    if (mode !== undefined) u.mode = mode;
    saveState();
    if (modeOf(id) !== was) refresh(); // figée ou non : celle d'un plugin plus récent prend sa place ou la rend
    // automatique : une version déjà reçue du lien, sans rien de sensible, n'a plus à attendre
    if (mode === 'auto' && u.pending?.source === 'link' && !u.pending.reasons.length && isOn(id)) await check(id, { manual: true });
    ctx.broadcast?.({ t: 'extensions', quiet: true });
    json(res, 200, { update: viewOf(id) });
  });
  // ce qui change : version en attente, ou dernière mise à jour faite (jamais une clé)
  R('changes', 'GET', async ({ res, id, local }) => {
    const u = U(id), p = u.pending && read(PENDING, id);
    const from = p ? reference(id, local).o : read(PREVIOUS, id), to = p || local.o, shown = hash(local.raw);
    if (!from) return json(res, 200, { pending: null, changes: [], reasons: [], between: null, shown });
    const a = cleanExtension(from), b = cleanExtension(to);
    const d = compare(a, b, { ea: from.engineering, eb: to.engineering, link: linkOf(id, a) });
    // consignes posées puis retirées sans avoir été regardées : la dernière version qui les portait
    const mid = p && hidden(id, local, b, to) ? local.o : read(BETWEEN, id);
    let between = null;
    if (mid) { const x = cleanExtension(mid); between = { version: x.version, changes: guides(compare(a, x, { ea: from.engineering, eb: mid.engineering, link: linkOf(id, a) }).changes) }; }
    json(res, 200, { shown, between, from: a.version, to: b.version, changes: d.changes, pending: p ? { version: b.version, hash: u.pending.hash } : null, reasons: p ? u.pending.reasons : d.reasons });
  });
  // « Voir ce qui a changé » ouvert : la version montrée (hash) devient celle à laquelle comparer la suite
  R('seen', 'POST', async ({ req, res, id, local }) => {
    const u = U(id);
    if ((await readBody(req))?.hash !== hash(local.raw)) return json(res, 409, { error: 'une autre version est arrivée entre-temps : relis les changements' });
    delete u.unseen; if (u.last) u.last.seen = true;
    saveState();
    json(res, 200, { update: viewOf(id) });
  });
  // hash : exactement la version que l'utilisateur a sous les yeux, pas une autre arrivée entre-temps
  R('update', 'POST', async ({ req, res, id, local }) => {
    const b = await readBody(req) || {}, u = U(id), raw = u.pending && read(PENDING, id);
    if (!raw) throw new Error('aucune mise à jour en attente');
    if (b.hash !== u.pending.hash) return json(res, 409, { error: 'une autre version est arrivée entre-temps : relis les changements' });
    if (b.action === 'skip') { u.skip = u.pending.version; clearPending(id); saveState(); reload(); return json(res, 200, { update: viewOf(id) }); }
    const ext = cleanExtension(raw), c = compareVersions(ext.version, local.ext.version);
    // extension changée depuis la proposition (publiée, signée…) : la comparaison montrée ne vaut plus
    if (u.pending.base !== hash(local.raw) || (local.ext.updateSigner && !ext.updateSigner)) { clearPending(id); saveState(); throw new Error('extension changée depuis cette proposition : utilise « Mettre à jour »'); }
    if (ext.id !== id || c === -1 || c === null) throw new Error('version plus ancienne refusée');
    apply(id, local, { ext, raw: stored(ext, raw.engineering), auto: false });
    json(res, 200, { update: viewOf(id) });
  });
  // version gardée et version actuelle échangées, chacune avec son lien, sa clé et son signataire ; la plus récente ne revient pas toute seule
  R('rollback', 'POST', async ({ res, id, local }) => {
    const o = read(PREVIOUS, id);
    if (!o) throw new Error('aucune version d’avant gardée');
    const ext = cleanExtension(o);
    if (ext.id !== id) throw new Error('version d’avant illisible');
    const u = U(id), back = u.prevLink;
    delete u.unseen;
    keepPrevious(id, local);
    writeExt(fileOf(id), stored(ext, o.engineering));
    if (back) {
      if (back.link) u.link = back.link; else delete u.link;
      const urls = state.urls || (state.urls = {});
      if (back.url) urls[id] = back.url; else delete urls[id];
    }
    replaced(id, { back: compareVersions(ext.version, local.ext.version) === -1 ? local.ext.version : '' });
    saveState(); reload();
    json(res, 200, { version: ext.version, update: viewOf(id) });
  });

  // ---------------------------------------------------------------- publier (auteur)
  // Clé de signature : coffre de l'auteur, créée à la première publication ; jamais renvoyée ni écrite ailleurs.
  // Résultat, dans les données de l'app : le fichier à déposer (signé, chiffré) et le fichier à donner aux collègues
  // par un canal de confiance (lien, clé de lecture, signataire). Rien n'est envoyé.
  async function signingKey(signer) {
    if (!ctx.vault?.named) throw new Error('coffre indisponible');
    const list = await ctx.vault.named(SIGN_KEY);
    if (!list) throw new Error('coffre pas encore lu : réessaie dans un instant');
    const keys = list.filter(k => sign.normKey(k));
    if (signer) {
      const k = keys.find(x => sign.signerOf(x) === signer);
      if (!k) throw new Error('la clé qui signe cette extension n’est pas dans ton coffre : seul son auteur peut la publier');
      return k;
    }
    if (keys.length) return keys[0];
    const { secret } = sign.newSigner();
    await ctx.vault.addNamed(SIGN_KEY, secret);
    return secret;
  }
  R('publish', 'POST', async ({ req, res, id }) => {
    const b = await readBody(req) || {};
    const first = readLocal(id), u = U(id);
    const next = { ...first.ext };
    if (b.url || !next.updateUrl) {
      let url = checkUrl(b.url).href;
      if (!new URL(url).pathname.endsWith('.csmx-ext')) {
        const to = new URL(url); // dossier : nom au hasard, sans rien qui dise ce que c'est
        if (to.search || to.hash) throw new Error('adresse du dossier attendue, sans « ? » ni « # »');
        to.pathname = `${to.pathname.replace(/\/$/, '')}/${crypto.randomBytes(16).toString('hex')}.csmx-ext`;
        url = checkUrl(to.href).href;
      }
      next.updateUrl = url;
    }
    if (compareVersions(next.version, next.version) === null) throw new Error('numéro de version illisible (« 1.2.3 » attendu)');
    const secret = await signingKey(next.updateSigner);
    next.updateSigner = sign.signerOf(secret);
    if (b.encrypt === false) delete next.updateKey;
    else if (!next.updateKey || b.newKey === true) next.updateKey = sign.newKey();
    // contenu publié : champs connus seulement, sans la clé de lecture
    let eng;
    if (first.o.engineering !== undefined) try { eng = cleanEngineering(first.o.engineering); } catch (e) { throw new Error('bloc engineering invalide, à corriger avant de publier : ' + e.message); }
    const full = stored(next, eng), { updateKey, ...body } = full;
    const text = JSON.stringify(body), same = hash(text);
    if (u.published && u.published.hash !== same) {
      const c = compareVersions(next.version, u.published.version);
      if (c === -1 || c === 0) throw new Error(`version ${u.published.version} déjà publiée : augmente « version » dans le fichier`);
    }
    const at = Math.max(Date.now(), (u.published?.at || 0) + 1);
    const envelope = sign.seal(text, { version: next.version, at, key: updateKey || '', secret });
    const now = readLocal(id);
    if (now?.raw !== first.raw) throw new Error('extension modifiée entre-temps : recommence');
    const name = path.posix.basename(new URL(next.updateUrl).pathname), dir = path.join(OUT, id);
    if (!/^[\w.-]+\.csmx-ext$/.test(name)) throw new Error('nom de fichier refusé dans l’adresse (lettres, chiffres, « - », « . »)');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const upload = path.join(dir, name), share = path.join(dir, `${id}.csm.json`);
    fs.writeFileSync(upload, envelope, { mode: 0o600 });
    writeExt(share, full);
    const reshare = ['updateUrl', 'updateKey', 'updateSigner'].some(k => next[k] !== first.ext[k]);
    const changed = canon(full) !== canon(stored(first.ext, first.o.engineering));
    if (changed) writeExt(fileOf(id), full);
    clearPending(id); // comparée à l'extension d'avant la publication
    const v = U(id);
    v.published = { version: next.version, at, hash: same };
    v.sigs = { ...v.sigs, [next.updateSigner]: at };
    if (changed) for (const k of ['validators', 'error', 'link']) delete v[k];
    saveState(); reload();
    // share : à (re)donner aux collègues si le lien, la clé ou le signataire vient de changer
    json(res, 200, { upload, share, url: next.updateUrl, encrypted: !!updateKey, reshare, update: viewOf(id) });
  });

  return { savePrevious, replaced, forget, holds, view, check, checkAll };
};
