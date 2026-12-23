#!/usr/bin/env node
'use strict';
// Traçabilité d'un chantier, contrôlée sans IA : exigence (CR, FR, NFR) ou décision (D) → story → critère → preuve.
// Lecture seule, sans dépendance. Outil MCP `tracabilite` de CSM, ou en ligne de commande :
//   node tracer.js <dossier du chantier> <decoupage | story | final | documentation> [S-nn] [--depot <dépôt>]     code 0 complet, 1 écarts, 2 erreur
// Une preuve est un fichier et un texte exact qui s'y trouve (nom de test, ligne de sortie). Le script prouve que le lien
// existe, pas que le test vérifie la bonne chose : cela reste le travail du verificateur.
const fs = require('fs');
const path = require('path');

const MAX = 5 * 1024 * 1024; // fichier de preuve ou document : 5 Mo au plus
const MIN_TEXT = 8;          // texte exact plus court : trouvé partout, ne prouve rien
const STAGES = ['decoupage', 'story', 'final', 'documentation'];
const LEAD = /^\s*(?:[-*]\s+|\d+[.)]\s+|\|\s*|#{1,6}\s+)?(?:\*\*|`)*((?:CR|FR|NFR|D)-\d+)(?!\d)(.*)$/;
const EARS = /^(?:le |la |les |l['’]|quand |lorsqu(?:e |['’])|tant qu(?:e |['’])|si |là où ).*\bdoi(?:t|vent)\b/i;
const VAGUE = ['rapide', 'facile', 'simple', 'convivial', 'intuitif', 'robuste', 'performant', 'si possible', 'etc'];

const read = file => {
  let st; try { st = fs.statSync(file); } catch { return null; }
  if (!st.isFile() || st.size > MAX) return null;
  return fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
};
const num = id => Number(id.slice(id.lastIndexOf('-') + 1));
const byId = (a, b) => a.id.split('-')[0].localeCompare(b.id.split('-')[0]) || num(a.id) - num(b.id);

// exigences définies en début de ligne (puce, tableau, titre) ; une citation au milieu d'une phrase n'en définit pas
function requirements(text, kinds) {
  const out = new Map();
  for (const line of (text || '').split('\n')) {
    const m = LEAD.exec(line); if (!m || !kinds.includes(m[1].split('-')[0]) || out.has(m[1])) continue;
    const tag = /\[(doit|devrait|pourrait|pas cette fois|abandonnée)\]/i.exec(m[2]);
    const body = m[2].replace(/\[[^\]]*\]/, '').replace(/^[\s*`:|—–.-]+/, '').replace(/[\s|]+$/, '');
    if (tag && tag[1].toLowerCase() === 'abandonnée') { out.set(m[1], null); continue; }
    out.set(m[1], { id: m[1], priorite: tag ? tag[1].toLowerCase() : 'doit', texte: body });
  }
  return out;
}

// « D-1, D-4 », mais aussi « D-1..D-3 » et « D-1 à D-3 »
function references(text) {
  const ids = new Set();
  for (const m of text.matchAll(/\b(CR|FR|NFR|D)-(\d+)(?:\s*(?:\.\.+|…|à)\s*(?:\1-)?(\d+))?/g)) {
    const from = Number(m[2]), to = m[3] ? Number(m[3]) : from;
    for (let n = from; n <= Math.min(to, from + 200); n++) ids.add(`${m[1]}-${n}`);
  }
  return [...ids];
}

// critères numérotés d'une story, avec les exigences citées entre crochets ; « (retiré) » garde le numéro, sans rien à prouver
function criteria(section) {
  return section.split(/^(?=\d+[.)]\s)/m).map(block => /^(\d+)[.)]\s+(\S[\s\S]*)$/.exec(block)).filter(m => m && !/^[(*~\s]*retiré/i.test(m[2]))
    .map(m => ({ n: Number(m[1]), exigences: references([...m[2].matchAll(/\[([^\]]*)\]/g)].map(x => x[1]).join(' ')) }));
}

function stories(dir) {
  let names = []; try { names = fs.readdirSync(dir); } catch { return []; }
  const field = (t, name) => (new RegExp(`^[-*]\\s+\\**${name}\\**\\s*:\\s*(.*)$`, 'mi').exec(t) || [])[1] || '';
  return names.filter(n => /^S-\d+\.md$/.test(n)).map(n => {
    const text = read(path.join(dir, n)) || '', id = n.slice(0, -3), section = /^##\s+Critères d['’]acceptation[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(text);
    return { id, annulee: /^annul/i.test(field(text, 'État')), couvre: references(field(text, 'Couvre')), depend: field(text, 'Dépend de').match(/S-\d+/g) || [],
      criteres: criteria(section ? section[1] : '') };
  }).filter(s => !s.annulee).sort(byId);
}

function cycle(list) {
  const map = new Map(list.map(s => [s.id, s])), done = new Set(), open = new Set();
  const visit = id => {
    if (open.has(id)) return id; if (done.has(id) || !map.has(id)) return null;
    open.add(id); for (const d of map.get(id).depend) { const c = visit(d); if (c) return c; }
    open.delete(id); done.add(id); return null;
  };
  for (const s of list) { const c = visit(s.id); if (c) return c; }
  return null;
}

// fichier cité : dans le dépôt ou le dossier du chantier, chemin réel compris (aucun lien vers l'extérieur)
function locate(ref, roots) {
  if (path.isAbsolute(ref) || /^[a-z]:/i.test(ref)) return { code: 'hors-depot' };
  let outside = false;
  for (const root of roots) {
    const inside = p => { const r = path.relative(root, p); return r !== '' && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
    const file = path.resolve(root, ref); if (!inside(file)) { outside = true; continue; }
    let real; try { real = fs.realpathSync(file); } catch { continue; }
    if (!inside(real)) { outside = true; continue; }
    const text = read(real); if (text !== null) return { text };
  }
  return { code: outside ? 'hors-depot' : 'fichier-absent' };
}

function proofs(story, dossier, roots) {
  const ecarts = [], failed = new Set(), seen = new Set(), text = read(path.join(dossier, 'preuves', story.id, 'criteres.md')) || '';
  for (const line of text.split('\n')) {
    const cells = line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/^`+|`+$/g, '').replaceAll('\\|', '|'));
    const m = /^(S-\d+)\.(\d+)$/.exec(cells[0]); if (!m || cells.length < 3) continue;
    const id = cells[0], n = Number(m[2]);
    if (m[1] !== story.id || !story.criteres.some(c => c.n === n)) { ecarts.push({ code: 'critere-inconnu', id }); continue; }
    seen.add(n);
    const f = cells[2].length < MIN_TEXT ? { code: 'texte-court' } : locate(cells[1], roots), code = f.code || (f.text.includes(cells[2]) ? '' : 'texte-absent');
    if (code) { failed.add(n); ecarts.push({ code, id, fichier: cells[1] }); }
  }
  for (const { n } of story.criteres) if (!seen.has(n)) ecarts.push({ code: 'non-prouve', id: `${story.id}.${n}` });
  return { ecarts, prouves: new Set([...seen].filter(n => !failed.has(n))) };
}

const SAY = {
  'non-couverte': 'aucune story ne la couvre', 'sans-critere-lie': 'annoncée par une story, mais aucun critère ne la cite entre crochets', inconnue: 'citée par une story, définie nulle part', dependance: 'dépend d’une story absente ou annulée',
  cycle: 'dépendances en boucle', 'sans-critere': 'aucun critère d’acceptation numéroté', 'critere-inconnu': 'preuve pour un critère qui n’existe pas',
  'non-prouve': 'aucune preuve dans criteres.md', 'texte-court': `texte exact de moins de ${MIN_TEXT} caractères`, 'hors-depot': 'fichier hors du dépôt', 'fichier-absent': 'fichier introuvable',
  'texte-absent': 'le fichier ne contient pas ce texte', 'ligne-absente': 'cette ligne n’existe pas dans le fichier', 'sans-renvoi': 'aucun renvoi « fichier:ligne »', 'story-absente': 'story introuvable',
};

function wording(reqs) {
  const out = [];
  for (const r of reqs) {
    if (r.id.startsWith('D-')) continue;
    if (!EARS.test(r.texte)) out.push(`${r.id} : pas au format EARS (« Quand …, le système doit … »)`);
    const low = r.texte.toLowerCase(), v = VAGUE.find(w => low.includes(w)); if (v) out.push(`${r.id} : « ${v} » ne se vérifie pas, donner une mesure`);
  }
  return out;
}

function repoOf(dir) {
  for (let d = dir; ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, '.git'))) return d; if (path.dirname(d) === d) return null; }
}

// Documentation d'une application (skill documenter) : chaque « fichier:ligne » cité existe dans le dépôt. Entre accents graves (les
// espaces y sont permis), ou nu si le chemin a un dossier et une extension ; adresses web et heures ignorées
function documentation(dossier, depot) {
  if (read(path.join(dossier, 'README.md')) === null) throw new Error('ce n’est pas un dossier de documentation (README.md absent)');
  const base = fs.realpathSync(dossier), repo = fs.realpathSync(depot || repoOf(base) || process.cwd()), ecarts = [], refs = new Set();
  for (const n of fs.readdirSync(base).filter(f => f.endsWith('.md')).sort((a, b) => (a === 'README.md' ? -1 : b === 'README.md' ? 1 : a.localeCompare(b)))) {
    const text = (read(path.join(base, n)) || '').replace(/\bhttps?:\/\/[^\s)`]+/g, ' ');
    for (const m of text.matchAll(/`([^`\n]*?[^`\n:\s]):(\d+(?:-\d+)?)`/g)) if (/[A-Za-z]/.test(m[1])) refs.add(`${m[1]}:${m[2]}`);
    for (const m of text.replace(/`[^`\n]*`/g, ' ').matchAll(/(?<![\w./-])((?:[\w.@-]+\/)+[\w.@-]+\.\w+):(\d+(?:-\d+)?)/g)) refs.add(`${m[1]}:${m[2]}`);
  }
  for (const id of refs) {
    const at = id.lastIndexOf(':'), [from, to] = id.slice(at + 1).split('-').map(Number), f = locate(id.slice(0, at), [repo]);
    if (f.code) { ecarts.push({ code: f.code, id }); continue; }
    const lines = f.text.replace(/\n$/, '').split('\n').length, end = to ?? from;
    if (from < 1 || end < from || end > lines) ecarts.push({ code: 'ligne-absente', id });
  }
  if (!refs.size) ecarts.push({ code: 'sans-renvoi', id: 'documentation' });
  const complet = !ecarts.length;
  return { ancien: false, complet, exigences: [], stories: [], ecarts, remarques: [], texte: [`${refs.size} renvois « fichier:ligne » contrôlés.`, ...(ecarts.length ? ['', 'Écarts :', ...ecarts.map(e => `- ${e.id} : ${SAY[e.code]}`)] : []), '', `TRAÇABILITÉ : ${complet ? 'COMPLÈTE' : 'INCOMPLÈTE'}`].join('\n') };
}

function tracer(dossier, { etape = 'final', story = '', depot = '' } = {}) {
  if (!STAGES.includes(etape)) throw new Error(`étape inconnue : ${STAGES.join(', ')}`);
  if (etape === 'story' && !/^S-\d+$/.test(story)) throw new Error('story attendue, sous la forme S-01');
  if (etape === 'documentation') return documentation(dossier, depot);
  const brief = read(path.join(dossier, 'brief.md'));
  if (brief === null) throw new Error('ce n’est pas un dossier de chantier (brief.md absent)');
  const base = fs.realpathSync(dossier), repo = fs.realpathSync(depot || repoOf(base) || process.cwd());
  const reqs = new Map([...requirements(brief, ['CR']), ...requirements(read(path.join(base, 'prd.md')), ['FR', 'NFR']), ...requirements(read(path.join(base, 'conception.md')), ['D'])]);
  const list = stories(path.join(base, 'stories')), exigences = [...reqs.values()].filter(Boolean).sort(byId);
  // critères qui portent une exigence : ceux qui la citent ; pour une décision, à défaut, tous ceux de la story
  const linked = (s, id) => { const c = s.criteres.filter(x => x.exigences.includes(id)); return c.length || !id.startsWith('D-') || !s.couvre.includes(id) ? c : s.criteres; };
  // chantier commencé avant la 2.3 : critères de réussite sans identifiant, rien à relier
  if (![...reqs.keys()].some(id => /^(CR|FR)-/.test(id))) {
    return { ancien: true, complet: null, exigences, stories: list, ecarts: [], remarques: [], texte: 'Critères de réussite sans identifiant CR-n (chantier d’avant Chantier 2.3) : contrôle à la main.\n\nTRAÇABILITÉ : NON VÉRIFIABLE' };
  }
  const ecarts = [], remarques = wording(exigences), scope = etape === 'story' ? list.filter(s => s.id === story) : list, count = new Map();
  if (etape === 'story') { if (!scope.length) ecarts.push({ code: 'story-absente', id: story }); }
  else {
    const cited = new Set(list.flatMap(s => s.criteres.flatMap(c => c.exigences))), covered = new Set([...list.flatMap(s => s.couvre), ...cited]);
    for (const r of exigences) if (!covered.has(r.id)) { if (r.priorite === 'doit') ecarts.push({ code: 'non-couverte', id: r.id }); else remarques.push(`${r.id} [${r.priorite}] : aucune story, non bloquant`); }
    else if (!r.id.startsWith('D-') && !cited.has(r.id)) ecarts.push({ code: 'sans-critere-lie', id: r.id });
    for (const id of covered) if (!reqs.has(id)) ecarts.push({ code: 'inconnue', id });
    for (const s of list) if (s.depend.some(d => !list.some(x => x.id === d))) ecarts.push({ code: 'dependance', id: s.id });
    const loop = cycle(list); if (loop) ecarts.push({ code: 'cycle', id: loop });
  }
  for (const s of scope) {
    if (!s.criteres.length) ecarts.push({ code: 'sans-critere', id: s.id });
    if (etape === 'decoupage') continue;
    const p = proofs(s, base, [repo, base]); ecarts.push(...p.ecarts); count.set(s.id, p.prouves);
  }
  const complet = !ecarts.length, rows = [];
  if (etape !== 'story') for (const r of exigences) {
    const by = list.map(s => ({ s, c: linked(s, r.id) })).filter(x => x.c.length || x.s.couvre.includes(r.id)), total = by.reduce((n, x) => n + x.c.length, 0);
    const ok = by.reduce((n, x) => n + x.c.filter(c => count.get(x.s.id)?.has(c.n)).length, 0);
    rows.push(`| ${r.id} | ${by.map(x => x.s.id).join(', ') || '—'} | ${etape === 'final' ? ok + '/' : ''}${total} |`);
  }
  const texte = [
    ...(rows.length ? [`| exigence | stories | critères${etape === 'final' ? ' prouvés' : ''} |`, '|---|---|---|', ...rows, ''] : []),
    ...(ecarts.length ? ['Écarts :', ...ecarts.map(e => `- ${e.id} : ${SAY[e.code]}${e.fichier ? ` (${e.fichier})` : ''}`), ''] : []),
    ...(remarques.length ? ['Remarques de forme, non bloquantes :', ...remarques.map(r => `- ${r}`), ''] : []),
    `TRAÇABILITÉ : ${complet ? 'COMPLÈTE' : 'INCOMPLÈTE'}`,
  ].join('\n');
  return { ancien: false, complet, exigences, stories: list, ecarts, remarques, texte };
}

module.exports = { tracer, STAGES };
if (require.main === module) {
  const args = process.argv.slice(2), at = args.indexOf('--depot'), depot = at >= 0 ? args.splice(at, 2)[1] : '';
  try { const r = tracer(args[0] || '.', { etape: args[1], story: args[2], depot }); console.log(r.texte); process.exitCode = r.complet === false ? 1 : 0; }
  catch (e) { console.error(e.message); process.exitCode = 2; }
}
