'use strict';
// Recherche combinée de la mémoire IA, partagée entre l'app (index.js) et le service mémoire du serveur
// (memory-server/) : même moteur des deux côtés, donc mêmes résultats.
// store : store.js ; sem : index de la recherche par le sens (semantic.js) ; hidden(id) : fiche masquée (session
// verrouillée sur cette machine ; jamais rien côté service).

// documents de la recherche par le sens : chaque résumé (titre, nom de la session, demande, état, suite) et chaque
// observation (titre, texte, mots-clés)
const docsOf = e => [
  { id: e.id, text: [e.summary.title, e.sessionName || '', e.summary.request, e.summary.state, e.summary.next].join('. ') },
  ...e.obs.map(o => ({ id: o.id, text: [o.title, o.body, (o.keywords || []).join(' ')].join('. ') })),
];
const semDocs = ({ store, hidden = () => false }) => () => store.live().filter(e => !hidden(e.id)).flatMap(docsOf);

// par mots (BM25) et par le sens, classements fusionnés (rang réciproque) ; une fiche trouvée par les deux passe
// devant. Filtres (dossier, type, date) appliqués aux deux. onError : échec de la recherche par le sens (message
// seulement, jamais de texte de fiche), la recherche par mots répond seule.
function searchBoth({ store, sem, hidden = () => false, onError = e => console.error('[mémoire] recherche par le sens :', e.message) }) {
  return async function (q, o = {}) {
    const limit = Math.max(1, Math.min(50, o.limit || 10));
    const words = store.search(q, { ...o, limit: 50 }).filter(h => !hidden(h.id));
    let near = [];
    try {
      near = await sem.search(q, { limit: 50, keep: id => {
        if (hidden(id)) return false;
        const it = store.item(id);
        if (!it) return false;
        const e = it.entry;
        if (o.project && e.project !== o.project) return false;
        if (o.since && e.updated < o.since) return false;
        if (o.type === 'resume' ? it.kind !== 'resume' : o.type ? it.kind !== 'observation' || it.obs.type !== o.type : false) return false;
        return true;
      } });
    } catch (e) { onError(e); }
    if (!near.length) return words.slice(0, limit);
    const K = 60, score = new Map(), byId = new Map(words.map(h => [h.id, h]));
    words.forEach((h, i) => score.set(h.id, (score.get(h.id) || 0) + 1 / (K + i)));
    near.filter(n => n.score > 0.3).forEach((n, i) => score.set(n.id, (score.get(n.id) || 0) + 1 / (K + i)));
    const hitOf = id => {
      if (byId.has(id)) return byId.get(id);
      const it = store.item(id), e = it.entry;
      return it.kind === 'resume' ? { id, kind: 'resume', title: e.summary.title, date: e.updated, machine: e.machine, project: e.project }
        : { id, kind: 'observation', type: it.obs.type, title: it.obs.title, date: it.obs.createdAt || e.updated, machine: e.machine, project: e.project };
    };
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id, s]) => ({ ...hitOf(id), score: s }));
  };
}

module.exports = { docsOf, semDocs, searchBoth };
