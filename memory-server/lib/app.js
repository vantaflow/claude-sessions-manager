'use strict';
// Service mémoire IA (chantier « mémoire IA centralisée ») : joint seulement par le Worker du serveur auto-hébergé,
// sur 127.0.0.1. Tout appel sauf GET /health est signé par le Worker (lib/sign.js : HMAC de MEMORY_SECRET sur la
// méthode, le chemin exact reçu, l'espace, l'horodatage et le sha256 du corps), vérifié dans handle() avant toute
// lecture d'un espace ; échec : 401, rien n'est lu ni écrit. L'espace est celui qui a été signé (x-memory-space,
// hex 64, posé par le Worker d'après son authentification).
//
//   GET  /health            { ok, format }            format : version des résultats (lib/memai/format.js)
//   GET  /stats             { spaces, modelStarts, modelState, rss }
//   GET  /usage             { items, bytes }          fiches vivantes et place de l'espace (fiches + index), sans le
//                           créer ni l'ouvrir, calculée au plus une fois par minute
//   DELETE /space           { ok }, preuve signée dans x-memory-confirm (lib/sign.js) : tout l'espace effacé du disque (fiches, index), espace absent compris ; un envoi signé
//                           avant ou au même instant est ensuite refusé (409), comme tout appel pendant l'effacement
//   PUT  /items/<id>        fiche (JSON de store.js), id identique à celui de l'adresse → { ok, id, applied, updated }
//                           conditionnel sur updated : la plus récente gagne (plus ancienne ou égale : applied false,
//                           rien d'écrit ; rejouer un ancien appel signé ne remet jamais une vieille version) ; date à
//                           plus d'1 h dans le futur : 400 ; oubli = pierre tombale { v, id, updated, forgotten } toujours
//                           appliquée (updated = le plus grand des deux), la fiche n'est jamais recréée
//   DELETE /items/<id>      { ok, removed } : retirée du disque sans pierre tombale (documents du Hub, qui peuvent revenir)
//   GET  /items             [{ id, updated, forgotten }] : liste de comparaison (rattrapage de l'app), sans texte
//   Espace absent : liste et recherche vides, 404 pour une fiche ; une lecture ne crée jamais rien.
//   POST /search            { q, project, type, since, limit } → résultats (mêmes champs que la route locale) ; full : true
//                           ajoute text (le passage) et doc (son document) ;
//                           q de 1000 caractères au plus, project 400, type 20 (400 sinon)
//   POST /title             { id, title } → { ok, id, updated } : titre corrigé, gardé aux envois suivants de la session
//   POST /export            { offset } → { total, items } : fiches entières, 50 par page
//   POST /recent            { offset, limit } → { total, items } : fiches de la plus récente à la plus ancienne, 50 au plus par page
//   GET  /items/<ref>       { text } : résumé ou observation (« <id>:<n> »)
//   GET  /timeline/<ref>    { text } : fiche, observations, session précédente du dossier
//
// Erreurs { error } : 400 (espace, identifiant, fiche, JSON, adresse en forme absolue), 401 (signature absente,
// expirée ou fausse), 404, 409 (espace effacé), 413 (corps de plus de 2 Mo ; quota de l'espace atteint, avec
// code: 'quota'), 500, 503 (trop d'envois en même temps, avec retry-after ; envoi signé avant le démarrage du
// service : la barrière d'un effacement est en mémoire).
// Journal : une ligne par requête, « [mémoire] <méthode> <route> <id|-> <espace 8> <octets> <statut> <ms> » ; jamais
// un titre, un texte de fiche, des termes cherchés ni un message d'erreur de JSON.parse.
const fs = require('fs');
const path = require('path');
const semantic = require('../../lib/memai/semantic');
const format = require('../../lib/memai/format');
const storeLib = require('../../lib/memai/store');
const { SPACE, ITEM, REF, BODY_MAX, HttpError, readBody, parseJson } = require('./validate');
const sign = require('./sign');
const { spaces: openSpaces } = require('./spaces');

// champs connus d'une fiche et de ses observations (lib/memai/store.js, format.js) : tout le reste est retiré avant
// l'écriture (SEC-2) ; dates non numériques retirées ; of hors format retiré (revue S-02)
const CARD = ['v', 'id', 'of', 'updated', 'created', 'project', 'machine', 'branch', 'sessionName', 'group', 'summary', 'obs'];
const SUMMARY = ['title', 'request', 'state', 'next'];
const OBS = ['id', 'type', 'title', 'body', 'files', 'keywords', 'createdAt'];
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
function known(b) {
  const out = pick(b, CARD);
  if (!Number.isFinite(out.created)) delete out.created;
  // conversation d'une partie : identifiant au format d'une fiche (ITEM, comme lib/memai/index.js), sinon retiré
  if (out.of !== undefined && !(typeof out.of === 'string' && ITEM.test(out.of))) delete out.of;
  out.summary = pick(b.summary, SUMMARY);
  out.obs = b.obs.map(o => {
    if (!o || typeof o !== 'object') return o; // retirée par normalize
    const x = pick(o, OBS);
    if (!Number.isFinite(x.createdAt)) delete x.createdAt;
    return x;
  });
  return out;
}
// envois acceptés en même temps (contre-vérification de S-06, SEC-7) : par compte, et octets de corps en tout. Au-delà, 503 avec
// retry-after avant de lire quoi que ce soit : pendant le chargement d'un gros compte, les envois s'accumulent
const SENDS = 4, SENDS_BYTES = 48 * 1024 * 1024, RETRY_S = 5;
const BUSY = () => Object.assign(new HttpError(503, 'service occupé, réessaie dans quelques secondes'), { retryAfter: RETRY_S });
const SMALL_BODY = 64 * 1024; // corps d'une recherche (le Worker s'arrête à 16 Ko)
const Q_MAX = 1000; // caractères des termes cherchés (même borne que le Worker)
const FUTURE_MS = 3600e3; // comme le Worker (FUTURE_MS de sync-worker/src/index.js) : au-delà, la fiche figerait

function createApp({ data, secret, modelDir = path.join(data, 'model'), fake = false, maxMb = 2000, budgetMb = 1600, smallMb = 20, maxSpaces = 20, idleMs = 10 * 60e3, purgeWaitMs = 3000, spaceMb = 300, spaceItems = 10000, freshMs, diskMb, diskPct, totalMb, newMb, bornOf, statfs, startedAt = 0, log = l => console.log(l) }) {
  // échec fermé : sans secret de 32 caractères au moins, aucun service (jamais d'appel accepté sans signature)
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('MEMORY_SECRET absent ou trop court (32 caractères au moins)');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  // un seul modèle pour tous les espaces, gardé chaud ; jamais téléchargé ici (npm run model au déploiement)
  const model = semantic.model({ dir: modelDir, idle: Infinity, fake, download: false, log });
  const spaces = openSpaces({ data, model, maxSpaces, maxMb, budgetMb, smallMb, idleMs, purgeWaitMs, spaceMb, spaceItems, freshMs, diskMb, diskPct, totalMb, newMb, bornOf, statfs, log });

  const json = (res, status, body, more) => { const b = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(b), ...more }); res.end(b); return b.length; };
  // espace signé (vérifié dans handle) : format contrôlé ici, avant tout accès au disque
  const spaceOf = (req, t) => {
    if (!SPACE.test(t.signed)) throw new HttpError(400, 'espace invalide');
    return t.signed;
  };
  const tsOf = req => Number(req.headers['x-memory-ts']); // instant signé (vérifié dans handle)
  const idOf = (raw, re) => { if (!re.test(raw)) throw new HttpError(400, 'identifiant invalide'); return raw; };

  // envois en cours : par compte annoncé (l'espace n'est vérifié qu'une fois le corps lu ; seul le Worker local nous joint)
  const sends = new Map(); let sendBytes = 0;
  function enter(req) {
    const space = String(req.headers['x-memory-space'] || ''), n = sends.get(space) || 0, said = Number(req.headers['content-length']);
    const bytes = Number.isFinite(said) && said >= 0 ? Math.min(said, BODY_MAX) : BODY_MAX;
    if (n >= SENDS || sendBytes + bytes > SENDS_BYTES) throw Object.assign(BUSY(), { close: true });
    sends.set(space, n + 1); sendBytes += bytes;
    return () => { const left = sends.get(space) - 1; if (left) sends.set(space, left); else sends.delete(space); sendBytes -= bytes; };
  }

  const routes = [
    ['GET', /^\/health$/, 'health', async () => [200, { ok: true, format: format.FORMAT_VERSION }]],
    ['GET', /^\/stats$/, 'stats', async () => [200, { spaces: spaces.size(), modelStarts: model.starts(), modelState: model.state().state, rss: process.memoryUsage().rss }]],
    ['GET', /^\/usage$/, 'usage', async (req, m, t) => [200, await spaces.usage(t.space = spaceOf(req, t))]],
    ['DELETE', /^\/space$/, 'space', async (req, m, t) => { await spaces.purge(t.space = spaceOf(req, t), tsOf(req)); return [200, { ok: true }, { 'x-memory-confirm': sign.confirm(secret, { space: t.space, ts: tsOf(req) }) }]; }],
    ['PUT', /^\/items\/(.*)$/, 'items', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), id = t.id = idOf(m[1], ITEM);
      let body = parseJson(t.body); t.body = null;
      if (!body || typeof body !== 'object' || body.id !== id) throw new HttpError(400, 'identifiant de la fiche différent de l’adresse');
      if (!storeLib.valid(body)) throw new HttpError(400, 'fiche invalide');
      if (body.updated > Date.now() + FUTURE_MS) throw new HttpError(400, 'date dans le futur');
      if (tsOf(req) < startedAt) throw new HttpError(503, 'service redémarré, réessaie');
      // fiche réduite à ses champs connus, relue de son JSON (un champ raccourci garderait sinon tout le texte reçu) ; l'envoi
      // est oublié avant la moindre attente
      const gone = !!body.forgotten, sent = body.updated, retitle = body.titleFixed === false, card = gone ? null : JSON.parse(JSON.stringify(storeLib.clean(known(body))));
      body = null;
      // titre corrigé sur la page Mon compte : gardé quand la session continue, sauf si l'envoi dit que le sujet a changé (titleFixed : false)
      const titled = cur => (cur?.titleFixed && !card.titleFixed && !retitle ? { ...card, summary: { ...card.summary, title: cur.summary.title }, titleFixed: true } : card);
      // 413 au-delà du quota de l'espace ; comparaison et écriture d'un seul tenant (spaces.js)
      const { cur, saved } = await spaces.write(space, id, tsOf(req), cur => {
        if (!gone) return !cur || (!cur.forgotten && sent > cur.updated) ? titled(cur) : null;
        const updated = Math.max(sent, cur ? cur.updated : -Infinity);
        return !cur || !cur.forgotten || updated > cur.updated ? { v: 1, id, updated, forgotten: true } : null;
      });
      return [200, { ok: true, id, applied: !!saved, updated: (saved || cur).updated }];
    }],
    ['DELETE', /^\/items\/(.*)$/, 'items', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), id = t.id = idOf(m[1], ITEM);
      if (tsOf(req) < startedAt) throw new HttpError(503, 'service redémarré, réessaie');
      return [200, { ok: true, removed: await spaces.remove(space, id, tsOf(req)) }];
    }],
    ['GET', /^\/items$/, 'items', async (req, m, t) => {
      const space = t.space = spaceOf(req, t);
      return [200, ((await spaces.find(space))?.store.list() || []).map(e => ({ id: e.id, updated: e.updated, forgotten: !!e.forgotten }))];
    }],
    ['POST', /^\/search$/, 'search', async (req, m, t) => {
      const space = t.space = spaceOf(req, t);
      const body = parseJson(t.body);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'recherche invalide');
      // entrées bornées (SEC-1) : termes, dossier (comme project d'une fiche) et type (comme celui d'une observation)
      const q = String(body.q || ''), project = String(body.project || ''), type = String(body.type || '');
      if (q.length > Q_MAX || project.length > 400 || type.length > 20) throw new HttpError(400, 'recherche trop longue');
      const found = await spaces.find(space);
      if (!found) return [200, []];
      const e = await spaces.fresh(found);
      const hits = await e.search(q, { project, type, since: Number(body.since) || 0, limit: Number(body.limit) || 10 });
      const full = h => {
        const it = body.full === true && e.store.item(h.id);
        return it ? { doc: it.entry.summary.request || it.entry.summary.title, text: it.kind === 'resume' ? (it.entry.obs[0]?.body || '') : it.obs.body } : {};
      };
      return [200, hits.map(h => ({ ...format.publicHit(h, e.store.get(h.id.split(':')[0])), ...full(h) }))];
    }],
    // titre corrigé à la main (page Mon compte) ; 404 : fiche absente ou oubliée
    ['POST', /^\/title$/, 'title', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), body = parseJson(t.body), id = t.id = idOf(String(body?.id || ''), ITEM), title = String(body?.title || '').replace(/\s+/g, ' ').trim();
      if (title.length < 3 || title.length > 120) throw new HttpError(400, 'titre : 3 à 120 caractères');
      const { saved } = await spaces.write(space, id, tsOf(req), cur => (cur && !cur.forgotten ? { ...cur, summary: { ...cur.summary, title }, titleFixed: true, updated: Math.max(Date.now(), cur.updated + 1) } : null));
      if (!saved) throw new HttpError(404, 'introuvable');
      return [200, { ok: true, id, updated: saved.updated }];
    }],
    // fiches entières, par pages : tout récupérer (page Mon compte)
    ['POST', /^\/export$/, 'export', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), body = parseJson(t.body), offset = Number.isInteger(body?.offset) && body.offset >= 0 ? body.offset : 0;
      const all = ((await spaces.find(space))?.store.live() || []).sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
      return [200, { total: all.length, items: all.slice(offset, offset + 50) }];
    }],
    // une fiche par session, la plus récente d'abord, par pages (page Mon compte)
    ['POST', /^\/recent$/, 'recent', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), body = parseJson(t.body);
      const whole = (v, d, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : d);
      const offset = whole(body?.offset, 0, 1e6), limit = whole(body?.limit, 20, 50);
      const all = ((await spaces.find(space))?.store.live() || []).sort((a, b) => b.updated - a.updated || (a.id < b.id ? -1 : 1));
      return [200, { total: all.length, items: all.slice(offset, offset + limit).map(e => format.publicHit({ id: e.id, kind: 'resume', title: e.summary.title, project: e.project, machine: e.machine, date: e.updated }, e)) }];
    }],
    ['GET', /^\/items\/(.*)$/, 'items', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), ref = t.id = idOf(m[1], REF);
      const it = (await spaces.find(space))?.store.item(ref);
      return it ? [200, { text: format.itemText(it) }] : [404, { error: 'introuvable' }];
    }],
    ['GET', /^\/timeline\/(.*)$/, 'timeline', async (req, m, t) => {
      const space = t.space = spaceOf(req, t), ref = t.id = idOf(m[1], REF);
      const e = await spaces.find(space), it = e?.store.item(ref);
      return it ? [200, { text: format.timelineText(it.entry, e.store.live()) }] : [404, { error: 'introuvable' }];
    }],
  ];

  async function handle(req, res) {
    const t0 = Date.now(), url = String(req.url || ''), p = url.split('?')[0];
    const t = { route: '-', id: '-', space: '', bytes: 0, body: null, signed: '' };
    let status = 500, out = 0, leave = null;
    try {
      // adresse en forme absolue (« http://hôte/… ») : refusée, le chemin signé est celui sur lequel on s'aiguille
      if (!url.startsWith('/')) throw new HttpError(400, 'adresse invalide');
      const r = routes.find(([method, re]) => method === req.method && re.test(p));
      if (r) t.route = r[2];
      if (!(req.method === 'GET' && p === '/health')) {
        // signature : en-têtes contrôlés avant de lire le corps, puis HMAC sur le corps lu (temps constant)
        // échec : 401 puis connexion coupée comme pour un corps trop gros (le reste d'un envoi non signé n'est jamais lu
        // jusqu'au bout)
        const refused = () => Object.assign(new HttpError(401, 'signature invalide'), { close: true });
        if (!sign.precheck(req.headers)) throw refused();
        if (req.method === 'PUT') leave = enter(req);
        t.body = await readBody(req, req.method === 'PUT' ? BODY_MAX : SMALL_BODY); t.bytes = t.body.length;
        const signed = sign.verify(secret, { method: req.method, path: url, headers: req.headers, body: t.body });
        if (signed === null) throw refused();
        t.signed = signed;
      }
      if (!r) { status = 404; out = json(res, 404, { error: 'introuvable' }); return; }
      const [code, body, more] = await r[3](req, p.match(r[1]), t);
      status = code; out = json(res, code, body, more);
    } catch (e) {
      status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log(`[mémoire] erreur interne : ${e.name}`); // le message peut citer une fiche : jamais journalisé
      // corps trop gros ou signature refusée : réponse tout de suite, reste de l'envoi lu et jeté une seconde au plus, puis
      // connexion coupée
      // (couper aussitôt, avec des octets non lus, enverrait un RST qui peut faire perdre la réponse au client)
      req.resume();
      if (e.close) setTimeout(() => req.destroy(), 1000).unref();
      if (!res.headersSent) out = json(res, status, { error: status === 500 ? 'erreur interne' : e.message, ...(e instanceof HttpError && e.reason ? { code: e.reason } : {}) }, e.retryAfter ? { 'retry-after': String(e.retryAfter) } : undefined);
    } finally {
      leave?.();
      log(`[mémoire] ${req.method} ${t.route} ${t.id} ${t.space ? t.space.slice(0, 8) : '-'} ${t.bytes}/${out} ${status} ${Date.now() - t0}`);
    }
  }

  return { handle, data, model, spaces, close: () => { spaces.close(); model.stop(); } };
}

module.exports = { createApp };
