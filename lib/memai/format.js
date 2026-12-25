'use strict';
// Textes et résultats de la recherche mémoire, partagés entre les routes locales (index.js) et le service mémoire du
// serveur (memory-server/) : mêmes textes des deux côtés. FORMAT_VERSION change avec ces textes ou les champs d'un
// résultat (annoncée par le service, l'app sait ainsi ce qu'elle reçoit).
// labelOf(e) → { sessionName, group } : nom CSM de la session ; l'app le prend dans son registre des sessions, le
// service ne connaît que celui gardé avec la fiche (storedLabel).
const FORMAT_VERSION = 1;

// date lisible ; « ? » si absente ou invalide (hors de l'intervalle de Date : toISOString lèverait une erreur)
const day = t => { const d = new Date(t); return t && Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace('T', ' ') : '?'; };
const storedLabel = e => ({ sessionName: e.sessionName || '', group: e.group || '' });
const labelFields = l => ({ ...(l.sessionName ? { sessionName: l.sessionName } : {}), ...(l.group ? { group: l.group } : {}) });
// « « Nom » (groupe) » ; vide pour une session sans nom connu
const nameTag = (e, labelOf = storedLabel) => { const l = labelOf(e); return l.sessionName ? `« ${l.sessionName} »${l.group ? ` (${l.group})` : ''}` : ''; };
// en-tête : « Nom » (groupe) · machine · date, l'identifiant en second
const who = (e, t, labelOf = storedLabel) => `Session ${[nameTag(e, labelOf), e.machine || '?', day(t)].filter(Boolean).join(' · ')} · id ${e.id}`;
const resumeText = (e, labelOf = storedLabel) => [`# ${e.summary.title}`, `${who(e, e.updated, labelOf)} · ${e.project || '?'}${e.branch ? ' · ' + e.branch : ''}`,
  `Demande : ${e.summary.request}`, `État : ${e.summary.state}`, `Ensuite : ${e.summary.next}`,
  ...(e.obs.length ? ['Observations :', ...e.obs.map(o => `- [${o.type}] ${o.title} (${o.id})`)] : [])].join('\n');
const obsText = (e, o, labelOf = storedLabel) => [`# [${o.type}] ${o.title}`, o.body, ...(o.files?.length ? [`Fichiers : ${o.files.join(', ')}`] : []),
  `${who(e, o.createdAt || e.updated, labelOf)} — ${e.summary.title} · ${e.project || '?'}`].join('\n');
// document du Hub de savoir (observations de type « passage », lib/hub/online.js) : le texte lui-même ; un passage et ses voisins
const isDoc = e => e.obs[0]?.type === 'passage';
function docText(e, obs) {
  const at = obs ? e.obs.indexOf(obs) : 0, list = obs ? e.obs.slice(Math.max(0, at - 1), at + 2) : e.obs;
  let title = '';
  const parts = list.map(o => { const head = o.title && o.title !== title ? `## ${o.title}\n` : ''; title = o.title; return head + o.body; });
  return [`# ${e.summary.request || e.summary.title}`, `Document · ${e.project || '?'} · ${e.machine || '?'} · ${day(e.updated)}`, ...parts].join('\n');
}
// détail d'un résultat (it : store.item())
function itemText(it, labelOf = storedLabel) {
  if (isDoc(it.entry)) return docText(it.entry, it.obs);
  return it.kind === 'resume' ? resumeText(it.entry, labelOf) : obsText(it.entry, it.obs, labelOf);
}
// chronologie : la fiche, ses observations, puis la session précédente du même dossier (live : fiches non oubliées)
function timelineText(e, live, labelOf = storedLabel) {
  const prev = live.filter(x => x.id !== e.id && x.project === e.project && x.updated < (e.created || e.updated)).sort((a, b) => b.updated - a.updated)[0];
  return [resumeText(e, labelOf), ...e.obs.map(o => '\n' + obsText(e, o, labelOf)), ...(prev ? ['\n## Session précédente du dossier', resumeText(prev, labelOf)] : [])].join('\n');
}
// Texte rendu ailleurs (service mémoire du serveur : noms gardés avec la fiche) complété par labelOf, celui de cette
// machine (registre des sessions, à jour des renommages) : chaque ligne d'en-tête « Session [« nom » (groupe) · ]machine
// · date · id <id>… » (who) est refaite avec le nom que labelOf donne pour cet id ; il reçoit le nom lu dans le texte,
// gardé s'il ne connaît pas la session. Les autres lignes sont inchangées (une ligne de texte de fiche qui imiterait un
// en-tête serait renommée de même : sans conséquence, seul le nom change).
// Lecture en un seul passage (revue sécurité S-04, SEC-1 : texte du serveur non fiable, une expression avec retour en
// arrière y était quadratique) ; même lecture que l'expression d'avant : premier nom fermé (« … » suivi de « · » ou
// d'un groupe « (…) · ») après lequel vient un « · id <id> » valide, sinon la ligne lue sans nom. Ligne de plus de
// WHO_MAX caractères : jamais un en-tête (laissée telle quelle).
const WHO_MAX = 2000;
const ID_AT = /[\w-]{6,60}/y;
function whoOf(l) {
  if (typeof l !== 'string' || l.length > WHO_MAX || !l.startsWith('Session ')) return null;
  const s = l.slice(8), ids = [];
  // « · id <id> » valides, dans l'ordre (identifiant le plus long possible, 60 caractères au plus)
  for (let i = s.indexOf(' · id '); i >= 0; i = s.indexOf(' · id ', i + 1)) {
    ID_AT.lastIndex = i + 6;
    const m = ID_AT.exec(s);
    if (m) ids.push({ at: i, id: m[0] });
  }
  if (!ids.length) return null;
  // premier « · id » valide à partir de r (recherche dichotomique)
  const idFrom = r => { let lo = 0, hi = ids.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (ids[mid].at < r) lo = mid + 1; else hi = mid; } return ids[lo]; };
  if (s.startsWith('« ')) {
    // parenthèse suivante (ouvrante ou fermante) à partir de chaque position, calculée une fois
    const paren = new Int32Array(s.length + 1).fill(-1);
    for (let i = s.length - 1; i >= 0; i--) paren[i] = s[i] === '(' || s[i] === ')' ? i : paren[i + 1];
    for (let p = s.indexOf(' »', 2); p >= 0; p = s.indexOf(' »', p + 1)) {
      const after = p + 2;
      let r = -1, group = '';
      if (s.startsWith(' (', after)) {
        const q = paren[after + 2];
        if (q >= 0 && s[q] === ')' && s.startsWith(' · ', q + 1)) { r = q + 4; group = s.slice(after + 2, q); }
      } else if (s.startsWith(' · ', after)) r = after + 3;
      const hit = r >= 0 && idFrom(r);
      if (hit) return { sessionName: s.slice(2, p), group, id: hit.id, rest: s.slice(r) };
    }
  }
  return { sessionName: '', group: '', id: ids[0].id, rest: s };
}
const relabel = (text, labelOf = storedLabel) => String(text).split('\n').map(l => {
  const w = whoOf(l);
  if (!w) return l;
  const tag = nameTag({ id: w.id, sessionName: w.sessionName, group: w.group }, labelOf);
  return `Session ${[tag, w.rest].filter(Boolean).join(' · ')}`;
}).join('\n');
// résultat rendu par la recherche : sans le score interne, avec le nom de la session (e : fiche du résultat, si connue)
const publicHit = ({ score: _score, ...h }, e, labelOf = storedLabel) => (e ? { ...h, ...labelFields(labelOf(e)) } : h);

module.exports = { FORMAT_VERSION, day, storedLabel, labelFields, nameTag, who, resumeText, obsText, itemText, timelineText, publicHit, relabel, whoOf, WHO_MAX };
