'use strict';
// Mémoire IA centralisée (S-03) : ce que cette machine doit envoyer au service mémoire du serveur, en comparant ses
// fiches à la liste du serveur (GET /memory/items : id, updated, forgotten). Règles (D-4′) :
// - fiche absente du serveur ou plus récente ici : envoyée (le serveur garde la plus récente) ;
// - fiche oubliée ici : pierre tombale, sauf si le serveur l'a déjà oubliée ;
// - fiche oubliée sur le serveur : jamais recréée, même si elle vit encore ici ;
// - session verrouillée : sa fiche (et ses sujets « -pN ») n'est jamais envoyée, et retirée du serveur (pierre
//   tombale datée après celle du serveur) si elle y est.
// Toutes les machines envoient tout (envoi idempotent) ; une fiche que le serveur a seul (pas encore reçue ici) reste.
const valid = r => !!r && typeof r === 'object' && typeof r.id === 'string' && Number.isFinite(r.updated);

function plan({ local, remote, hidden, now = Date.now() }) {
  const srv = new Map();
  for (const r of remote || []) if (valid(r)) srv.set(r.id, r);
  const puts = [], tombs = [], seen = new Set();
  for (const e of local || []) {
    if (!e || typeof e.id !== 'string' || !Number.isFinite(e.updated) || seen.has(e.id)) continue;
    seen.add(e.id);
    if (hidden(e.id)) continue; // retirée plus bas si le serveur l'a
    const r = srv.get(e.id);
    if (e.forgotten) { if (!r || !r.forgotten) tombs.push({ v: 1, id: e.id, updated: e.updated, forgotten: true }); continue; }
    if (r && r.forgotten) continue;
    if (!r || r.updated < e.updated) puts.push(e);
  }
  for (const r of srv.values()) {
    if (!r.forgotten && hidden(r.id)) tombs.push({ v: 1, id: r.id, updated: Math.max(now, r.updated + 1), forgotten: true });
  }
  return { puts, tombs };
}

module.exports = { plan };
