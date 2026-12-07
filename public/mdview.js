'use strict';
// Rendu Markdown sûr (party mode, spec 8.3 et 8.4) : window.renderMarkdown(texte, { refs, onRef }) → DocumentFragment.
// Construit élément par élément, liste blanche seulement (h1-h4, p, strong, em, code, pre, ul/ol/li, blockquote, a, hr) ;
// tout texte passe par createTextNode : jamais d'innerHTML avec du texte d'agent. Liens : http/https seulement (sinon le
// texte d'origine reste en clair), target _blank + rel noopener noreferrer (Electron les ouvre dans le navigateur par
// setWindowOpenHandler). « #n » devient un lien vers l'intervention n seulement si refs.has(n).
// Analyse par simple balayage (pas d'expression régulière à retour arrière), recherches mémorisées ou bornées : temps
// linéaire en pratique même sur un texte hostile (le rendu tourne sur le fil de l'interface). Au-delà de MAX_TEXT, texte brut.
(() => {
  const MAX_DEPTH = 6; // imbrication (citations, listes, gras dans italique…) : au-delà, texte brut
  const MAX_TEXT = 100 * 1024; // au-delà : rendu en texte brut
  const MAX_SPAN = 4000; // distance maximale entre un délimiteur ouvrant et sa fermeture (gras, italique, code)
  const MAX_LABEL = 1000; // longueur maximale du texte d'un lien [texte](url), de son titre et d'une URL <https://…>
  const MAX_URL = 2000; // longueur maximale d'une URL (lien ou URL nue)
  const PUNCT = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
  const URL_STOP = ' \t\n<>"\'`';
  const TRAIL = '.,;:!?*_~';

  // ------------------------------------------------------------------ outils
  const isSpace = c => c === ' ' || c === '\t' || c === '\n';
  const isDigit = c => !!c && c >= '0' && c <= '9';
  const wordChar = c => !!c && /[\p{L}\p{N}_]/u.test(c);
  const blank = s => !s.trim();
  const txt = s => document.createTextNode(s);
  function mk(tag, kids) {
    const e = document.createElement(tag);
    if (kids) e.append(...kids);
    return e;
  }
  // retrait en tête de ligne (tabulation = 4 espaces) et nombre de caractères qu'il occupe
  function lead(line) {
    let n = 0, w = 0;
    while (n < line.length && (line[n] === ' ' || line[n] === '\t')) { w += line[n] === '\t' ? 4 : 1; n++; }
    return { chars: n, width: w };
  }
  const indentOf = line => lead(line).width;
  // ligne sans son retrait si celui-ci fait au plus 3 espaces, sinon null
  function upTo3(line) {
    const l = lead(line);
    return l.width <= 3 ? line.slice(l.chars) : null;
  }
  function runOf(s, from, ch) {
    let n = from;
    while (s[n] === ch) n++;
    return n - from;
  }
  // retire au plus `width` colonnes de retrait
  function dedent(line, width) {
    let n = 0, w = 0;
    while (n < line.length && w < width && (line[n] === ' ' || line[n] === '\t')) { w += line[n] === '\t' ? 4 : 1; n++; }
    return line.slice(n);
  }

  // mémoire des recherches pour un texte donné (une par appel d'inline) : chaque recherche avance sans repasser
  function memoOf(ctx, src) {
    let m = ctx.memo.get(src);
    if (!m) { m = { next: {}, closers: {} }; ctx.memo.set(src, m); }
    return m;
  }
  // indexOf mémorisé : entre `from` mémorisé et la position trouvée, aucun `ch` ; la réponse resservira
  function nextOf(m, src, ch, from) {
    const c = m.next[ch];
    if (c && from >= c.from && (c.pos < 0 || from <= c.pos)) return c.pos;
    const pos = src.indexOf(ch, from);
    m.next[ch] = { from, pos };
    return pos;
  }
  // premier `ch` après `from` sur la même ligne, à moins de `max` caractères ; -1 sinon
  function findOnLine(m, src, from, ch, max) {
    const p = nextOf(m, src, ch, from);
    if (p < 0 || p >= from + max) return -1;
    const nl = nextOf(m, src, '\n', from);
    return nl >= 0 && nl < p ? -1 : p;
  }
  // lien externe : URL analysée, protocole http/https seulement ; sinon null
  function safeUrl(raw) {
    let u;
    try { u = new URL(raw); } catch { return null; }
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  }
  function extLink(href, kids) {
    const a = mk('a', kids);
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = href;
    return a;
  }
  // défilement vers l'intervention citée, surlignée brièvement
  function defaultRef(n, from) {
    const scope = from?.closest?.('.ptDebate, dialog, body') || document;
    const target = scope.querySelector(`.ptLog [data-n="${n}"]`) || document.querySelector(`[data-n="${n}"]`);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.classList.remove('ptFlash');
    requestAnimationFrame(() => target.classList.add('ptFlash'));
    setTimeout(() => target.classList.remove('ptFlash'), 1600);
  }

  // ------------------------------------------------------------------ éléments en ligne
  // Chaque lecteur reçoit (src, i, ctx, depth, noLinks) et rend { node, len } (ou { text, len }) ou null.
  function readEscape(src, i) {
    return src[i] === '\\' && i + 1 < src.length && PUNCT.includes(src[i + 1]) ? { text: src[i + 1], len: 2 } : null;
  }
  // série d'exactement n accents graves après `from`, dans la limite de MAX_SPAN ; -1 sinon
  function findRun(src, from, n) {
    const limit = Math.min(src.length, from + MAX_SPAN);
    let k = from;
    while (k < limit) {
      if (src[k] !== '`') { k++; continue; }
      const len = runOf(src, k, '`');
      if (len === n) return k;
      k += len;
    }
    return -1;
  }
  // code en ligne : même nombre d'accents graves pour ouvrir et fermer
  function readCode(src, i) {
    if (src[i] !== '`') return null;
    const n = runOf(src, i, '`'), run = '`'.repeat(n);
    const end = findRun(src, i + n, n);
    if (end < 0) return { text: run, len: n };
    let code = src.slice(i + n, end);
    if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
    return { node: mk('code', [txt(code)]), len: end + n - i };
  }
  // fermeture d'un délimiteur (*, **, _, __) : précédée d'un caractère non blanc, dans la limite de MAX_SPAN
  // positions de fermeture valides de `delim` dans le texte, calculées une fois (un seul passage)
  function closersOf(m, src, delim) {
    if (m.closers[delim]) return m.closers[delim];
    const ch = delim[0], list = [];
    for (let j = src.indexOf(delim, 1); j >= 0; j = src.indexOf(delim, j + 1)) {
      const before = src[j - 1], after = src[j + delim.length];
      if (!isSpace(before) && (delim.length === 2 || (before !== ch && after !== ch)) && (ch === '*' || !wordChar(after))) list.push(j);
    }
    m.closers[delim] = list;
    return list;
  }
  function findClose(m, src, from, delim) {
    const list = closersOf(m, src, delim);
    let lo = 0, hi = list.length; // première position > from (recherche dichotomique)
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] > from) hi = mid; else lo = mid + 1;
    }
    return lo < list.length && list[lo] <= from + MAX_SPAN ? list[lo] : -1;
  }
  function readEmphasis(src, i, ctx, depth, noLinks) {
    const c = src[i];
    if ((c !== '*' && c !== '_') || depth >= MAX_DEPTH) return null;
    if (c === '_' && wordChar(src[i - 1])) return null; // snake_case : pas d'italique
    const strong = src[i + 1] === c;
    const delim = strong ? c + c : c, open = i + delim.length;
    if (open >= src.length || isSpace(src[open]) || (!strong && src[open] === c)) return null;
    const end = findClose(memoOf(ctx, src), src, open, delim);
    if (end < 0) return null;
    const kids = inline(src.slice(open, end), ctx, depth + 1, noLinks);
    return { node: mk(strong ? 'strong' : 'em', kids), len: end + delim.length - i };
  }
  // cible d'un lien [texte](url "titre") à partir de la parenthèse ouvrante ; { url, end } ou null
  function readTarget(m, src, p) {
    let k = p + 1;
    while (src[k] === ' ') k++;
    const angled = src[k] === '<';
    if (angled) k++;
    const start = k, limit = Math.min(src.length, start + MAX_URL + 1);
    let paren = 0;
    // URL : s'arrête aussi sur [ ou ] (début d'un autre lien) : chaque balayage reste dans son propre lien
    while (k < limit && !isSpace(src[k]) && !'<>[]'.includes(src[k]) && !(src[k] === ')' && paren === 0)) {
      if (src[k] === '(') paren++;
      else if (src[k] === ')') paren--;
      k++;
    }
    if (k - start > MAX_URL) return null; // URL trop longue
    const url = src.slice(start, k);
    if (angled && src[k] === '>') k++;
    while (src[k] === ' ') k++;
    if (src[k] === '"') {
      const q = findOnLine(m, src, k + 1, '"', MAX_LABEL);
      if (q < 0) return null;
      k = q + 1;
      while (src[k] === ' ') k++;
    }
    return src[k] === ')' ? { url, end: k + 1 } : null;
  }
  function readLink(src, i, ctx, depth) {
    if (src[i] !== '[') return null;
    const m = memoOf(ctx, src), close = findOnLine(m, src, i + 1, ']', MAX_LABEL);
    if (close <= i + 1 || src[close + 1] !== '(') return null;
    const target = readTarget(m, src, close + 1);
    if (!target) return null;
    const href = safeUrl(target.url), len = target.end - i;
    if (!href) return { text: src.slice(i, target.end), len }; // javascript:, data:… : texte d'origine
    return { node: extLink(href, inline(src.slice(i + 1, close), ctx, depth + 1, true)), len };
  }
  // <https://…>
  function readAngle(src, i, ctx) {
    if (src[i] !== '<' || !src.startsWith('http', i + 1)) return null;
    const end = findOnLine(memoOf(ctx, src), src, i + 1, '>', MAX_LABEL);
    if (end < 0) return null;
    const raw = src.slice(i + 1, end);
    if ([...raw].some(c => isSpace(c) || c === '<')) return null;
    const href = safeUrl(raw);
    return href ? { node: extLink(href, [txt(raw)]), len: end + 1 - i } : null;
  }
  // fin d'une URL nue : ponctuation finale et parenthèses fermantes sans ouvrante retirées, en un passage
  function trimUrlEnd(src, i, k) {
    let open = 0, close = 0;
    for (let n = i; n < k; n++) {
      if (src[n] === '(') open++;
      else if (src[n] === ')') close++;
    }
    let end = k;
    while (end > i) {
      const c = src[end - 1];
      if (c === ')' && close > open) close--;
      else if (!TRAIL.includes(c)) break;
      end--;
    }
    return end;
  }
  // URL nue ; un mot qui commence par http(s):// mais n'est pas une URL valide (ou trop longue) reste du texte en entier
  function readBare(src, i) {
    if (src[i] !== 'h' || wordChar(src[i - 1]) || !(src.startsWith('http://', i) || src.startsWith('https://', i))) return null;
    let k = i;
    while (k < src.length && !URL_STOP.includes(src[k])) k++;
    const end = trimUrlEnd(src, i, k), u = src.slice(i, end);
    const href = end - i <= MAX_URL ? safeUrl(u) : null;
    return href ? { node: extLink(href, [txt(u)]), len: u.length } : { text: src.slice(i, k), len: k - i };
  }
  // #n : lien vers l'intervention n si elle existe dans le fil
  function readRef(src, i, ctx) {
    if (src[i] !== '#' || wordChar(src[i - 1]) || src[i - 1] === '&') return null;
    let k = i + 1;
    while (k < src.length && k - i <= 6 && isDigit(src[k])) k++;
    if (k === i + 1 || k - i > 6 || wordChar(src[k])) return null;
    const n = Number(src.slice(i + 1, k));
    if (!ctx.refs?.has(n)) return null;
    const label = src.slice(i, k), a = mk('a', [txt(label)]);
    a.href = '#'; a.className = 'mdRef'; a.dataset.ref = String(n);
    a.title = `${window.t ? window.t('Aller à l’intervention') : 'Aller à l’intervention'} ${label}`;
    a.addEventListener('click', e => { e.preventDefault(); (ctx.onRef || defaultRef)(n, a); });
    return { node: a, len: k - i };
  }
  const READERS = [readEscape, readCode, readEmphasis];
  const LINK_READERS = [readLink, readAngle, readBare, readRef];
  const SPECIAL = '\\`*_[<#h';
  function readToken(src, i, ctx, depth, noLinks) {
    for (const r of READERS) {
      const tok = r(src, i, ctx, depth, noLinks);
      if (tok) return tok;
    }
    if (noLinks) return null;
    for (const r of LINK_READERS) {
      const tok = r(src, i, ctx, depth);
      if (tok) return tok;
    }
    return null;
  }
  function inline(src, ctx, depth, noLinks) {
    const out = [];
    let buf = '';
    let i = 0;
    while (i < src.length) {
      const tok = SPECIAL.includes(src[i]) ? readToken(src, i, ctx, depth, noLinks) : null;
      if (!tok) { buf += src[i]; i++; continue; }
      if (tok.node) {
        if (buf) out.push(txt(buf));
        buf = '';
        out.push(tok.node);
      } else buf += tok.text;
      i += tok.len;
    }
    if (buf) out.push(txt(buf));
    return out;
  }

  // ------------------------------------------------------------------ reconnaissance des lignes
  function fenceOf(line) {
    const s = upTo3(line);
    if (s === null || (s[0] !== '`' && s[0] !== '~')) return null;
    const len = runOf(s, 0, s[0]), info = s.slice(len).trim();
    if (len < 3 || (s[0] === '`' && info.includes('`'))) return null;
    return { ch: s[0], len, lang: info.split(/\s/)[0] };
  }
  function closesFence(line, f) {
    const s = upTo3(line);
    return s !== null && runOf(s, 0, f.ch) >= f.len && blank(s.slice(runOf(s, 0, f.ch)));
  }
  function headingOf(line) {
    const s = upTo3(line);
    if (s === null || s[0] !== '#') return null;
    const level = runOf(s, 0, '#');
    if (level > 6 || (s.length > level && s[level] !== ' ' && s[level] !== '\t')) return null;
    let text = s.slice(level).trim();
    let hashes = 0;
    while (hashes < text.length && text[text.length - 1 - hashes] === '#') hashes++; // # de fermeture
    if (hashes && (hashes === text.length || isSpace(text[text.length - hashes - 1]))) text = text.slice(0, text.length - hashes).trim();
    return { level, text };
  }
  function isHr(line) {
    const s = upTo3(line);
    if (s === null) return false;
    const compact = s.replaceAll(' ', '').replaceAll('\t', '');
    return compact.length >= 3 && '-*_'.includes(compact[0]) && runOf(compact, 0, compact[0]) === compact.length;
  }
  function quoteOf(line) {
    const s = upTo3(line);
    if (s === null || s[0] !== '>') return null;
    return s[1] === ' ' || s[1] === '\t' ? s.slice(2) : s.slice(1);
  }
  function itemOf(line) {
    const l = lead(line), s = line.slice(l.chars);
    let k = 0, ordered = false;
    if ('-*+'.includes(s[0]) && s.length) k = 1;
    else {
      while (k < 9 && isDigit(s[k])) k++;
      if (!k || (s[k] !== '.' && s[k] !== ')')) return null;
      ordered = true; k++;
    }
    if (s[k] !== ' ' && s[k] !== '\t') return null;
    return { indent: l.width, ordered, start: ordered ? Number.parseInt(s, 10) : 1, text: s.slice(k).trimStart(), pad: l.width + k + 1 };
  }
  const startsBlock = l => !!(fenceOf(l) || headingOf(l) || isHr(l) || quoteOf(l) !== null || itemOf(l));

  // ------------------------------------------------------------------ blocs
  // Chaque lecteur reçoit (lines, i, ctx, depth) et rend { node, next } ou null.
  function readFence(lines, i) {
    const f = fenceOf(lines[i]);
    if (!f) return null;
    const body = [];
    let k = i + 1;
    while (k < lines.length && !closesFence(lines[k], f)) body.push(lines[k++]);
    const code = mk('code', [txt(body.join('\n'))]);
    if (/^[\w+-]{1,20}$/.test(f.lang)) code.className = `lang-${f.lang}`;
    return { node: mk('pre', [code]), next: k + 1 };
  }
  function readHeading(lines, i, ctx, depth) {
    const h = headingOf(lines[i]);
    return h ? { node: mk(`h${Math.min(4, h.level)}`, inline(h.text, ctx, depth)), next: i + 1 } : null;
  }
  function readHr(lines, i) {
    return isHr(lines[i]) ? { node: mk('hr'), next: i + 1 } : null;
  }
  function readQuote(lines, i, ctx, depth) {
    const body = [];
    let k = i;
    for (let q = quoteOf(lines[k] ?? ''); q !== null; q = k < lines.length ? quoteOf(lines[k]) : null) { body.push(q); k++; }
    if (!body.length) return null;
    const node = depth < MAX_DEPTH ? mk('blockquote', blocks(body, ctx, depth + 1)) : mk('p', [txt(body.join('\n'))]);
    return { node, next: k };
  }
  // lignes d'un élément de liste : sa première ligne, puis les lignes plus en retrait (sous-liste comprise)
  function itemBody(lines, i, it) {
    const body = [it.text];
    let k = i + 1;
    while (k < lines.length) {
      const l = lines[k];
      if (blank(l)) {
        // lignes vides : gardées seulement si l'élément continue après (ligne suivante plus en retrait)
        let j = k;
        while (j < lines.length && blank(lines[j])) j++;
        if (j === lines.length || indentOf(lines[j]) <= it.indent) break;
        for (; k < j; k++) body.push('');
        continue;
      }
      if (indentOf(l) > it.indent) body.push(dedent(l, it.pad));
      else if (startsBlock(l)) break;
      else body.push(l); // suite de la ligne (continuation paresseuse)
      k++;
    }
    return { body, next: k };
  }
  function listItem(body, ctx, depth) {
    const kids = depth < MAX_DEPTH ? blocks(body, ctx, depth + 1) : [mk('p', [txt(body.join('\n'))])];
    const li = mk('li');
    // élément simple : le premier paragraphe est déballé
    const unwrap = kids[0]?.tagName === 'P' && kids.length <= 2;
    kids.forEach((k, n) => { if (unwrap && n === 0) li.append(...k.childNodes); else li.append(k); });
    return li;
  }
  const sameList = (it, first) => !!it && it.indent === first.indent && it.ordered === first.ordered;
  function readList(lines, i, ctx, depth) {
    const first = itemOf(lines[i]);
    if (!first) return null;
    const list = mk(first.ordered ? 'ol' : 'ul');
    if (first.ordered && first.start !== 1) list.start = first.start;
    let k = i;
    while (k < lines.length && sameList(itemOf(lines[k]), first)) {
      const { body, next } = itemBody(lines, k, itemOf(lines[k]));
      list.append(listItem(body, ctx, depth));
      k = next;
      // lignes vides entre deux éléments de la même liste
      let n = k;
      while (n < lines.length && blank(lines[n])) n++;
      if (n > k && n < lines.length && sameList(itemOf(lines[n]), first)) k = n;
    }
    return { node: list, next: k };
  }
  // paragraphe : jusqu'à une ligne vide ou un autre bloc ; les retours à la ligne sont gardés (white-space en CSS)
  function readParagraph(lines, i, ctx, depth) {
    const para = [lines[i]];
    let k = i + 1;
    while (k < lines.length && !blank(lines[k]) && !startsBlock(lines[k])) para.push(lines[k++]);
    return { node: mk('p', inline(para.join('\n'), ctx, depth)), next: k };
  }
  const BLOCKS = [readFence, readHeading, readHr, readQuote, readList, readParagraph];
  function blocks(lines, ctx, depth) {
    const out = [];
    let i = 0;
    while (i < lines.length) {
      if (blank(lines[i])) { i++; continue; }
      for (const read of BLOCKS) {
        const b = read(lines, i, ctx, depth);
        if (b) { out.push(b.node); i = b.next; break; }
      }
    }
    return out;
  }

  window.renderMarkdown = (text, opts = {}) => {
    const frag = document.createDocumentFragment();
    const src = String(text ?? '').replaceAll('\r\n', '\n').replaceAll('\r', '\n');
    if (src.length > MAX_TEXT) { frag.append(mk('p', [txt(src)])); return frag; } // trop long : texte brut
    const ctx = { refs: opts.refs || null, onRef: opts.onRef || null, memo: new Map() };
    const lines = src.split('\n');
    frag.append(...blocks(lines, ctx, 0));
    return frag;
  };
})();
