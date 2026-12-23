'use strict';
// Sessions en double venues de deux machines : même nom, même groupe, même dossier, mais deux conversations, dont une où
// l'utilisateur n'a jamais rien écrit (laissée par une séparation des identités de synchro). La vide est signalée
// à l'utilisateur quand sa jumelle contient du vrai travail ; lui seul décide de la retirer. Au moindre doute, rien n'est signalé.
const fs = require('node:fs');
const fsp = require('node:fs/promises');

const DAY = 864e5, MAX = 4 * 1024 * 1024; // une coquille ne garde que des lignes techniques
const same = s => [String(s.name || '').trim().toLowerCase(), s.group || '', s.cwd || '', s.syncCwd || ''].join('\n');

// l'utilisateur a-t-il écrit dans cette conversation ? true, false, ou null (absente, illisible, coupée : on ne sait pas)
const USER = /"type"\s*:\s*"user"/;
async function hasUser(file) {
  if (!file) return null;
  try {
    const st = await fsp.stat(file);
    if (!st.size) return null;
    if (st.size > MAX) return true;
    const text = await fsp.readFile(file, 'utf8');
    if (USER.test(text)) return true;
    for (const l of text.split('\n')) if (l.trim()) JSON.parse(l); // une ligne coupée : fichier en cours d'écriture ou abîmé
    return false;
  } catch { return null; }
}

// peut-elle être signalée, vue de l'extérieur ? (rien en cours, rien en attente, pas neuve, pas protégée)
const idle = (s, now) => !!(s.syncId && s.claudeSessionId && s.name && s.origin) && !s.closedElsewhere && !['working', 'attention', 'starting'].includes(s.status)
  && !s.pty && !s.liveOn && (s.draftLen || 0) <= 0 && !s.quotaWait && !s.noSleep && !s.queue?.length && !s.initialPrompt && !s.lock && !s.worktree && !s.type && !s.pinned
  && now - (s.createdAt || now) > DAY && now - Math.max(s.inputAt || 0, s.promptAt || 0) > 10 * 60e3;

// un exemplaire écrit suffit ; vide seulement si tous ceux qui existent le sont (deux dossiers de projet possibles)
async function used(files) {
  const r = await Promise.all([...new Set(files.filter(f => f && fs.existsSync(f)))].map(hasUser));
  if (r.includes(true)) return true;
  return !r.length || r.includes(null) ? null : false;
}

// filesOf(s) : exemplaires de la conversation ; settled(s) : conversation à jour des deux côtés ; shared(s) : session partagée avec un ami
// → [{ shell, twin }]
async function planShells(list, { filesOf, settled = () => true, shared = () => false, now = Date.now() }) {
  const groups = new Map();
  for (const s of list) {
    if (!s.name || !s.claudeSessionId || s.closedElsewhere) continue;
    const k = same(s); groups.set(k, [...(groups.get(k) || []), s]);
  }
  const twins = [...groups.values()].filter(g => g.length > 1 && new Set(g.map(s => s.origin || '')).size > 1);
  const plans = await Promise.all(twins.map(async g => {
    const written = await Promise.all(g.map(s => used(filesOf(s))));
    return g.flatMap((s, i) => {
      if (written[i] !== false || !idle(s, now) || shared(s) || !settled(s)) return [];
      const twin = g.find((x, j) => written[j] === true && x.origin !== s.origin && settled(x));
      return twin ? [{ shell: s, twin }] : [];
    });
  }));
  return plans.flat();
}
module.exports = { planShells, hasUser, idle };
