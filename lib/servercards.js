'use strict';
// Fiches de la mémoire IA écrites sur le Kalyxo hébergé, reprises par l'ordinateur (lib/serverlink.js) : c'est lui qui vient les
// chercher, le serveur ne peut rien envoyer. Reçues, elles suivent le chemin des autres fiches (synchro, mémoire commune).
// Le serveur n'est pas cru sur parole : une fiche d'ici ne peut pas être remplacée par lui, et une fiche oubliée ne revient jamais.
const ID = /^[\w-]{6,60}$/, DAY = 86400e3, LIST_MAX = 20000;
const FIELDS = ['v', 'id', 'updated', 'forgotten', 'summary', 'project', 'machine', 'branch', 'sessionName', 'group', 'created', 'analyzedAt', 'analyzedUntil', 'promptVersion', 'obs', 'nextObs', 'parts', 'titleFixed'];
const conversation = id => id.replace(/-p\d+$/, '');

// identifiants à demander. get : fiche d'ici ; sent : conversation d'ici qui continue sur le serveur
function wanted(list, get, sent, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, LIST_MAX).filter(x => {
    if (!x || !ID.test(x.id || '') || !Number.isFinite(x.updated) || x.updated > now + DAY) return false;
    const cur = get(x.id);
    if (!cur) return !x.forgotten;
    if (cur.forgotten || !(cur.fromServer || sent(conversation(x.id)))) return false;
    return !!x.forgotten || x.updated > cur.updated;
  }).map(x => x.id);
}
// fiche reçue → fiche à garder ; cur : celle d'ici. Oubliée là-bas : elle l'est ici, même si la nôtre est plus récente
function take(e, cur) {
  if (e.forgotten) return { v: 1, id: e.id, updated: Math.max(e.updated, (cur?.updated || 0) + 1), forgotten: true };
  const own = conversation(e.id), title = cur?.titleHere ? { summary: { ...e.summary, title: cur.summary.title }, titleFixed: true, titleHere: true } : {}; // titre corrigé ici : gardé
  return { ...Object.fromEntries(FIELDS.filter(k => e[k] !== undefined).map(k => [k, e[k]])), ...title, ...(own === e.id ? {} : { of: own }), fromServer: true };
}
// fiche reçue d'un autre ordinateur (lib/memai, put) → { keep : fiche à écrire ou null, taken }. Une fiche du serveur peut avoir avancé après
// avoir été oubliée ici : l'oubli gagne quelle que soit la date, et redevient le plus récent pour atteindre tout le monde
function receive(cur, e) {
  if (cur?.forgotten && e.fromServer && !e.forgotten) return { keep: e.updated >= cur.updated ? { ...cur, updated: e.updated + 1 } : null, taken: false };
  if (e.forgotten && cur?.fromServer && !cur.forgotten) return { keep: { ...e, updated: Math.max(e.updated, cur.updated + 1) }, taken: true };
  return cur && cur.updated >= e.updated ? { keep: null, taken: false } : { keep: e, taken: true };
}
module.exports = { wanted, take, receive };
