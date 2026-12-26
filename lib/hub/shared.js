'use strict';
// Savoir du Kalyxo hébergé (CSM_SERVER=1). Il n'est pas relié au compte de synchro : il lit les documents et la mémoire déjà mis
// en ligne par les ordinateurs, avec un jeton de lecture seule du MCP de la synchro (/memory/mcp). Rien n'est envoyé ni gardé sur
// le disque. Réglage posé à la main sur le serveur : DATA/hub/serveur.json { url, token }, relu à chaque demande.
const fs = require('node:fs');
const { ID, savoirHits } = require('../memai/tools');

const KEEP_MS = 60e3, WAIT_MS = 10e3;
const REFUSED = 'accès refusé : le jeton de lecture du Savoir est à refaire', DOWN = 'ton serveur de synchro ne répond pas';

// o : { file, fetch }
function shared(o) {
  const send = o.fetch || fetch, kept = new Map(); // recherche → { until, hits }
  let error = '';
  function access() {
    try {
      const r = JSON.parse(fs.readFileSync(o.file, 'utf8')), url = new URL(r.url);
      return url.protocol === 'https:' && typeof r.token === 'string' && r.token ? { url, token: r.token } : null;
    } catch { return null; } // pas de réglage
  }
  // texte rendu par un outil ; null : refusé, introuvable ou injoignable
  async function call(name, args) {
    const a = access(); if (!a) return null;
    try {
      const r = await send(a.url.href, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(WAIT_MS), headers: { authorization: 'Bearer ' + a.token, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
      if (!r.ok) { error = [401, 403].includes(r.status) ? REFUSED : DOWN; return null; }
      const { result } = await r.json();
      error = '';
      return result && !result.isError && typeof result.content?.[0]?.text === 'string' ? result.content[0].text : null;
    } catch { error = DOWN; return null; }
  }
  async function found(q) {
    const k = kept.get(q); if (k && k.until > Date.now()) return k.hits;
    const text = await call('savoir', { q, nombre: 20 }); if (text === null) return [];
    const { docs, notes } = savoirHits(text);
    const hits = [...docs.map(d => ({ id: 'o-' + d.id, source: 'file', online: true, title: [d.doc, d.title].filter(Boolean).join(' › '), project: d.project, machine: '', date: d.date, text: d.text.slice(0, 4000) })),
      ...notes.map(n => ({ id: 'o-' + n.id, source: 'memory', online: true, title: n.title, project: '', machine: '', date: 0, text: n.title }))];
    if (kept.size >= 50) kept.delete(kept.keys().next().value);
    kept.set(q, { until: Date.now() + KEEP_MS, hits });
    return hits;
  }
  return {
    view() { const a = access(); return { on: !!a, host: a ? a.url.host : '', error: a ? error : '' }; },
    async search(q, limit, src = '') { return access() && q.length > 1 ? (await found(q)).filter(h => !src || h.source === src).slice(0, limit) : []; },
    async item(id) {
      const text = ID.test(id) ? await call('details', { id }) : null;
      return text === null ? null : { title: text.split('\n')[0].replace(/^# /, '').slice(0, 600), text: text.slice(0, 200e3) };
    },
  };
}
module.exports = { shared };
