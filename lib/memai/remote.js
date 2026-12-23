'use strict';
// Mémoire IA centralisée (S-04, D-7) : source des trois routes de recherche (chercher, details, chronologie).
// Option active (consentement de cette machine, partage de la mémoire, option du compte : central.active) et format
// des résultats connu (central.formatOk) → le service mémoire du serveur répond ; sinon, ou s'il ne répond pas
// (hors ligne, délai, 404, 409, 429, 5xx, réponse hors forme), la recherche locale actuelle répond, sans erreur pour
// l'outil MCP. Après un échec, le serveur n'est plus interrogé pendant 60 s (429 : retry-after, 60 s au plus).
//
// - Termes envoyés dans le corps d'un POST (jamais dans l'adresse) ; paramètres identiques aux routes locales.
// - Sessions verrouillées ici (hidden) : retirées des résultats du serveur ; détail et chronologie refusés sans
//   appel ; session précédente verrouillée retirée d'une chronologie.
// - Noms de session complétés ici (registre des sessions : labelOf ; format.relabel pour les textes).
// - Fiches d'ici pas encore sur le serveur (trop grosse, refusée, en attente, toute fraîche : central.onServer
//   faux) : cherchées ici et fusionnées aux résultats du serveur (rang réciproque, comme hybrid.js) ; leur détail
//   est lu ici. Détail absent du serveur (404) : lu ici aussi (pas encore envoyée), sans refroidissement.
// - Réponses du serveur gardées 30 s, oubliées dès qu'une fiche change ici (version du magasin) ou à la demande.
const format = require('./format');
const { TYPES } = require('./prompt');

const REF = /^[\w-]{6,60}(?::\d{1,6})?$/;
const PREV = '\n## Session précédente du dossier\n';
const K = 60;
// texte du serveur plafonné (revue sécurité S-04, SEC-1) : au-delà, lu ici (le détail d'une fiche tient bien en dessous)
const TEXT_MAX = 200 * 1024;

function createSource({ central, local, hidden = () => false, get = () => null, labelOf = format.storedLabel, version = () => 0, now = Date.now,
  timeoutMs = 3000, cooldownMs = 60e3, cacheMs = 30e3 }) {
  const st = { last: '', reason: '', at: 0, until: 0, served: 0, fallback: 0, lastFrom: { server: 0, local: 0 } };
  const cache = new Map();
  let cacheVer = null;

  const base = ref => String(ref).split(':')[0];
  // fiche connue ici et absente du serveur, ou plus récente ici
  const localOnly = id => { const e = get(id); return !!e && !central.onServer?.(id, e.updated); };
  // nom d'une session : celui du registre d'ici ; session verrouillée ici (revue sécurité S-04, SEC-4) : jamais complété,
  // nom reçu (texte ou résultat du serveur) gardé, ou rien
  const label = (id, stored = {}) => {
    const kept = { sessionName: stored.sessionName || '', group: stored.group || '' };
    return hidden(base(id)) ? kept : labelOf(get(id) || { id, ...kept });
  };

  function usable() {
    if (!central?.active?.()) return 'inactive';
    if (!central.formatOk?.()) return 'format';
    if (now() < st.until) return 'cooldown';
    return '';
  }
  const toLocal = reason => { st.last = 'local'; st.reason = reason; st.at = now(); st.fallback++; };
  const served = () => { st.last = 'server'; st.reason = ''; st.at = now(); st.served++; };
  function fail(e) {
    const wait = e?.status === 429 ? Math.min(cooldownMs, Math.max(1e3, (Number(e.retryAfter) || 60) * 1e3)) : cooldownMs;
    st.until = now() + wait;
    try { central.report?.(e); } catch { }
    return reasonOf(e);
  }
  function reasonOf(e) {
    if (e?.status) return 'http ' + e.status;
    if (e?.code === 'timeout') return 'timeout';
    if (e?.code === 'too-big') return 'too-big';
    if (e?.message === 'shape') return 'shape';
    return 'offline';
  }
  // un seul essai, borné (le délai de call() est de 2,5 s ; garde au cas où la requête resterait pendante)
  function ask(method, p, body) {
    let timer;
    const late = new Promise((_, ko) => { timer = setTimeout(() => ko(Object.assign(new Error('délai dépassé'), { code: 'timeout' })), timeoutMs); timer.unref?.(); });
    return Promise.race([Promise.resolve().then(() => central.request(method, p, body)), late]).finally(() => clearTimeout(timer));
  }
  function cached(key) {
    if (cacheVer !== version()) { cache.clear(); cacheVer = version(); }
    const c = cache.get(key);
    if (c && now() - c.at < cacheMs) return c.value;
    cache.delete(key);
    return undefined;
  }
  const keep = (key, value) => { cache.set(key, { at: now(), value }); return value; };

  // résultat du serveur en liste blanche de champs (revue sécurité S-04, SEC-2) : identifiant, sorte et type connus,
  // textes d'une ligne bornés, date utilisable par Date ; sinon null (résultat écarté). Champs inconnus retirés.
  const line = (v, max) => typeof v === 'string' && v.length <= max && !/[\r\n]/.test(v);
  const opt = (v, max) => v === undefined || line(v, max);
  function hitOf(h) {
    if (!h || typeof h !== 'object' || Array.isArray(h)) return null;
    if (typeof h.id !== 'string' || !REF.test(h.id) || (h.kind !== 'resume' && h.kind !== 'observation')) return null;
    if (!line(h.title, 300) || !['machine', 'project', 'sessionName', 'group'].every(k => opt(h[k], 200))) return null;
    if (h.type !== undefined && !TYPES.includes(h.type)) return null;
    if (typeof h.date !== 'number' || !Number.isFinite(h.date) || Math.abs(h.date) > 8.64e15) return null;
    const out = { id: h.id, kind: h.kind, title: h.title, date: h.date };
    for (const k of ['type', 'machine', 'project', 'sessionName', 'group']) if (h[k] !== undefined) out[k] = h[k];
    return out;
  }
  const shape = () => new Error('shape');
  function named(h) {
    const { sessionName, group, ...rest } = h;
    return { ...rest, ...format.labelFields(label(base(h.id), { sessionName, group })) };
  }

  async function search(q, o = {}) {
    const opts = { project: String(o.project || ''), type: String(o.type || ''), since: Number(o.since) || 0, limit: Math.max(1, Math.min(50, Number(o.limit) || 10)) };
    const why = usable();
    if (why) { toLocal(why); return local.search(q, opts); }
    const key = 's\0' + JSON.stringify([String(q), opts]);
    let hits = cached(key);
    if (hits === undefined) {
      try {
        const r = await ask('POST', '/memory/search', { q: String(q), ...opts });
        if (!Array.isArray(r)) throw shape();
        const ok = r.map(hitOf).filter(Boolean);
        if (r.length && !ok.length) throw shape(); // rien d'utilisable : réponse hors forme
        hits = keep(key, ok);
      } catch (e) { toLocal(fail(e)); return local.search(q, opts); }
    }
    const remote = hits.filter(h => !hidden(h.id)).map(named);
    // fiches d'ici que le serveur n'a pas encore : fusionnées (rang réciproque) ; une erreur ici ne coûte que celles-là
    let mine = [];
    try { mine = (await local.search(q, { ...opts, limit: 50 })).filter(h => localOnly(base(h.id))); } catch { }
    served();
    const out = merge(remote, mine, opts.limit), fromServer = new Set(remote.map(h => h.id));
    // provenance des résultats rendus (compteurs de l'état : preuve de l'essai de bout en bout)
    st.lastFrom = { server: out.filter(h => fromServer.has(h.id)).length, local: out.filter(h => !fromServer.has(h.id)).length };
    return out;
  }
  // rang réciproque (comme hybrid.js) ; à égalité, le serveur d'abord ; une fiche des deux listes n'y est qu'une fois
  function merge(remote, mine, limit) {
    if (!mine.length) return remote.slice(0, limit);
    const score = new Map(), byId = new Map();
    remote.forEach((h, i) => { byId.set(h.id, h); score.set(h.id, 1 / (K + i)); });
    mine.forEach((h, i) => {
      if (!byId.has(h.id)) byId.set(h.id, h);
      score.set(h.id, (score.get(h.id) || 0) + 1 / (K + i));
    });
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => byId.get(id));
  }

  // texte du serveur (gardé 30 s) ; { text } ou { why } (lu ici : pas encore envoyée, ou échec)
  async function fetchText(kind, ref) {
    const key = kind + '\0' + ref;
    const hit = cached(key);
    if (hit !== undefined) return { text: hit };
    try {
      const r = await ask('GET', `/memory/${kind === 'item' ? 'items' : 'timeline'}/${encodeURIComponent(ref)}`);
      if (!r || typeof r.text !== 'string' || r.text.length > TEXT_MAX) throw shape();
      return { text: keep(key, r.text) };
    } catch (e) {
      if (e?.status === 404) return { why: 'not-sent' }; // pas encore envoyée (ou retirée) : lue ici si elle y est
      return { why: fail(e) };
    }
  }
  // session précédente du dossier verrouillée ici (pas encore retirée du serveur) : section retirée, avec tout ce qui
  // suit. Revue sécurité S-04, SEC-3 : la session d'une section est celle de sa ligne d'en-tête (« Session … · id X »
  // ancrée en début de ligne, format.whoOf), jamais le premier « · id » du texte (le titre peut en contenir un) ;
  // section sans en-tête, ou dont un en-tête désigne une session verrouillée ici : retirée.
  function dropHiddenPrev(text) {
    const parts = text.split(PREV);
    for (let i = 1; i < parts.length; i++) {
      const heads = parts[i].split('\n').map(format.whoOf).filter(Boolean);
      if (!heads.length || heads.some(w => hidden(w.id))) return parts.slice(0, i).join(PREV);
    }
    return text;
  }
  // détail ou chronologie : { text } ou null (introuvable, verrouillée)
  async function read(kind, ref) {
    ref = String(ref);
    if (!REF.test(ref) || hidden(ref)) return null;
    const fromLocal = why => { toLocal(why); const t = kind === 'item' ? local.item(ref) : local.timeline(ref); return t == null ? null : { text: t }; };
    if (localOnly(base(ref))) return fromLocal('local-newer');
    const why = usable();
    if (why) return fromLocal(why);
    const r = await fetchText(kind, ref);
    if (r.why) return fromLocal(r.why);
    served();
    return { text: format.relabel(dropHiddenPrev(r.text), e => label(e.id, e)) };
  }

  return {
    search, item: ref => read('item', ref), timeline: ref => read('timeline', ref),
    status: () => ({ ...st, lastFrom: { ...st.lastFrom } }),
    clear: () => { cache.clear(); st.until = 0; },
  };
}

module.exports = { createSource };
