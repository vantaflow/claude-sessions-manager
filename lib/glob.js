'use strict';
// Motifs de fichiers sûrs (déclencheurs `when.files` des capacités d'ingénierie des extensions).
//
// Un motif vient d'un fichier non fiable : il est validé (cleanGlob), puis comparé par une fonction maison,
// sans aucune expression régulière construite depuis le motif et sans retour arrière exponentiel.
//
// Sémantique :
// - le motif est ancré sur le chemin RELATIF entier (pas de recherche en sous-chaîne) ;
// - `*` : zéro caractère ou plus, sauf `/` ; `?` : exactement un point de code, sauf `/` ;
// - `**` seul dans un segment : zéro segment ou plus (`src/**` correspond à `src` et à tout ce qu'il contient,
//   `a/**/b` à `a/b`) ; collé à d'autres caractères (`a**b`), il vaut `*` ;
// - les jokers correspondent aussi aux fichiers cachés (`*` correspond à `.env`), comme git ;
// - la casse compte ; `\` vaut `/` (chemins Windows), `//` vaut `/`, les segments `.` sont ignorés ;
// - refusés : motif vide ou de plus de 200 caractères, caractère de contrôle, `[ ] { }`, `!` initial, chemin absolu
//   (`/`, `\`, `~`, `X:`), segment `..` ; un `/` final vaut `/**` ;
// - un chemin de plus de 1024 caractères, à segment de plus de 255, absolu ou contenant `..` ne correspond à rien.
//
// Coût : dans un segment, comparaison gloutonne à deux pointeurs (retour à la dernière étoile, O(motif × segment)) ;
// entre segments, programmation dynamique sur les positions atteignables (O(segments du motif × segments du chemin)).
// Au pire 200 × 1024 comparaisons de caractères. Un compteur facultatif (`meter`, C-4) borne le coût total d'un appel
// en opérations de caractères réellement faites, partagé entre toutes les comparaisons.

const MAX_PATTERN = 200;
const MAX_PATH = 1024;
const MAX_SEGMENT = 255;
const CALL_COST = 32; // coût fixe d'une comparaison (appel, tableaux), en opérations de caractères
const GLOBSTAR = '**';

// caractère de contrôle (C0, DEL, C1)
const isControl = ch => { const c = ch.codePointAt(0); return c <= 0x1f || (c >= 0x7f && c <= 0x9f); };
const fail = (p, why) => { throw new Error(`motif « ${Array.from(String(p)).slice(0, 60).join('')} » refusé : ${why}`); };

// Motif validé et normalisé (chaîne), ou exception au message ciblé.
function cleanGlob(p) {
  if (typeof p !== 'string') fail(p, 'texte attendu');
  if (!p) fail(p, 'vide');
  if (p.length > MAX_PATTERN) fail(Array.from(p).slice(0, 20).join('') + '…', `plus de ${MAX_PATTERN} caractères`);
  if (Array.from(p).some(isControl)) fail(Array.from(p, ch => (isControl(ch) ? '?' : ch)).join(''), 'caractère de contrôle');
  if (/[[\]{}]/.test(p)) fail(p, 'seuls *, ** et ? sont acceptés');
  if (p[0] === '!') fail(p, 'négation non prise en charge');
  if (/^[/\\~]/.test(p) || /^[A-Za-z]:/.test(p)) fail(p, 'chemin absolu');
  const segs = [];
  for (const s of p.replace(/\\/g, '/').split('/')) {
    if (s === '..') fail(p, 'segment « .. »');
    if (s === '' || s === '.') continue;
    if (s === GLOBSTAR && segs[segs.length - 1] === GLOBSTAR) continue;
    segs.push(s);
  }
  if (!segs.length) fail(p, 'vide');
  if (/[/\\]$/.test(p) && segs[segs.length - 1] !== GLOBSTAR) segs.push(GLOBSTAR);
  return segs.join('/');
}

// Chemin relatif normalisé (`/`), ou null : non texte, vide, trop long (chemin ou segment), absolu ou contenant `..`.
function normPath(f) {
  if (typeof f !== 'string' || !f || f.length > MAX_PATH) return null;
  if (/^[/\\]/.test(f) || /^[A-Za-z]:/.test(f)) return null;
  const segs = [];
  for (const s of f.replace(/\\/g, '/').split('/')) {
    if (s === '..' || s.length > MAX_SEGMENT) return null;
    if (s !== '' && s !== '.') segs.push(s);
  }
  return segs.length ? segs.join('/') : null;
}

// Forme compilée : segments du motif, chacun `**` ou tableau de points de code (aucune RegExp).
function compileGlob(p) {
  const source = cleanGlob(p);
  return { source, segs: source.split('/').map(s => (s === GLOBSTAR ? GLOBSTAR : Array.from(s))) };
}

// Un segment du motif (points de code, `*` et `?`) contre un segment du chemin : glouton à deux pointeurs.
// `m` : compteur d'opérations ({ left }), décrémenté du nombre de pas faits.
function segMatch(pat, s, m) {
  let i = 0, j = 0, star = -1, mark = 0, ops = 0;
  while (j < s.length) {
    ops++;
    if (i < pat.length && (pat[i] === '?' || (pat[i] !== '*' && pat[i] === s[j]))) { i++; j++; }
    else if (i < pat.length && pat[i] === '*') { star = i++; mark = j; }
    else if (star >= 0) { i = star + 1; j = ++mark; }
    else return false;
  }
  while (i < pat.length && pat[i] === '*') i++;
  m.left -= ops + 1;
  return i === pat.length;
}

// Chemin découpé une fois (segments en points de code), réutilisable pour plusieurs motifs ; null si refusé.
function preparePath(file) {
  const f = normPath(file);
  return f === null ? null : { path: f, parts: f.split('/').map(s => Array.from(s)) };
}

// Le chemin (texte ou forme préparée) correspond-il au motif (texte ou forme compilée) ? Un motif refusé ne
// correspond à rien. meter (facultatif) : { left, hit } partagé par l'appelant ; épuisé (left ≤ 0), faux et hit = true.
function matchGlob(glob, file, meter) {
  let c = glob;
  if (!c || !Array.isArray(c.segs)) { try { c = compileGlob(glob); } catch { return false; } }
  const m = meter || { left: Infinity, hit: false };
  const out = () => { m.hit = true; return false; };
  if (m.left <= 0) return out();
  const p = file && Array.isArray(file.parts) ? file : preparePath(file);
  if (p === null) return false;
  const parts = p.parts;
  const S = parts.length;
  m.left -= S + CALL_COST;
  let reach = new Uint8Array(S + 1);
  reach[0] = 1;
  for (const seg of c.segs) {
    if (m.left <= 0) return out();
    const next = new Uint8Array(S + 1);
    m.left -= S + 1;
    if (seg === GLOBSTAR) {
      let any = 0;
      for (let j = 0; j <= S; j++) { any |= reach[j]; next[j] = any; }
    } else {
      let any = 0;
      for (let j = 0; j < S; j++) {
        if (!reach[j]) continue;
        if (segMatch(seg, parts[j], m)) { next[j + 1] = 1; any = 1; }
        if (m.left <= 0) return out();
      }
      if (!any) return false;
    }
    reach = next;
  }
  return reach[S] === 1;
}

module.exports = { cleanGlob, compileGlob, matchGlob, preparePath, normPath, isControl, MAX_PATTERN, MAX_PATH, MAX_SEGMENT };
