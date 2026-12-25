'use strict';
// Génère docs/guide.html (site GitHub Pages) à partir du README : une seule source pour le guide.
// Usage : npm run guide
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const md = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').replace(/\r\n/g, '\n');
const version = require('../package.json').version;

// Sections du guide : de « 1. Installation » à la dernière section numérotée (hors licence / politiques en anglais).
const body = md.slice(md.indexOf('## 1. '), md.indexOf('## Licence'));

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[`'’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const NUL = String.fromCharCode(0), NUL_REF = new RegExp(`${NUL}(\\d+)${NUL}`, 'g');
// [texte](adresse) → fn(texte, adresse) ; même résultat que s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, …) sans retour arrière quadratique
function replaceLinks(s, fn) {
  let out = '', from = 0, i = s.indexOf('[');
  let close = -2;
  while (i >= 0) {
    if (close !== -1 && close <= i) close = s.indexOf(']', i + 1);
    if (close === -1) break;
    const d = close > i + 1 && s[close + 1] === '(' ? s.indexOf(')', close + 2) : -1;
    if (d > close + 2) {
      out += s.slice(from, i) + fn(s.slice(i + 1, close), s.slice(close + 2, d));
      from = d + 1; i = s.indexOf('[', from);
    } else i = s.indexOf('[', i + 1);
  }
  return out + s.slice(from);
}

// Mise en forme en ligne : code, gras, italique, liens ; les balises <kbd> du README sont conservées.
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(`<code>${esc(c)}</code>`); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s).replace(/&lt;(\/?)kbd&gt;/g, '<$1kbd>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*]+)\*/g, '$1<i>$2</i>');
  s = replaceLinks(s, (t, u) => {
    if (u.startsWith('#')) u = '#' + u.slice(1).replace(/^(\d+)-/, 'g$1-'); // ancres du README → ancres du guide
    const ext = /^https?:/.test(u) && !u.includes('vantaflow.github.io');
    return `<a href="${u}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
  });
  return s.replace(NUL_REF, (_, i) => codes[+i]);
}

const IDS = Object.fromEntries([...body.matchAll(/^## (d+). (.*)$/gm)].map(m => [m[1], `g${m[1]}-${slug(m[2])}`]));
const out = [], toc = [];
// L'essentiel de chaque chapitre (aide/_guide.md) ; les détails du README viennent dessous, repliés.
const AIDE = path.join(ROOT, 'aide');
const titleOf = n => /^titre: (.*)$/m.exec(fs.readFileSync(path.join(AIDE, n + '.md'), 'utf8'))[1];
const BRIEFS = Object.fromEntries(fs.readFileSync(path.join(AIDE, '_guide.md'), 'utf8').replaceAll('\r\n', '\n').split(/^## /m).slice(1).map(b => {
  const [n, ...rest] = b.trim().split('\n');
  const points = rest.filter(l => l.startsWith('- ')).map(l => l.slice(2)), pages = rest.filter(l => l.startsWith('> ')).flatMap(l => l.slice(2).trim().split(/\s+/));
  return [n.trim(), { points, pages }];
}));
const OPEN = new Set(['18']); // raccourcis : un tableau, montré tel quel
const SPLIT = new Set(['3', '4', '8', '11', '12', '13', '14', '16']); // longs chapitres : un volet par partie
let chapter = '', folded = false, anchors = ''; // anchors : anciens liens placés juste avant un titre, à mettre dans son volet
const closeFold = () => { if (folded) out.push('</div></details>'); folded = false; };
const openFold = title => { closeFold(); out.push(`<details class="more"><summary>${title}</summary><div>${anchors}`); folded = true; anchors = ''; };
function brief(n) {
  const b = BRIEFS[n];
  if (!b) return;
  out.push(`<div class="brief"><ul>${b.points.map(x => `<li>${inline(x)}</li>`).join('')}</ul>${b.pages.length ? `<p>Pas à pas : ${b.pages.map(p => `<a href="aide/${p}.html">${esc(titleOf(p))}</a>`).join(' · ')}</p>` : ''}</div>`);
}
const lines = body.split('\n');
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (/^---\s*$/.test(l) || !l.trim()) continue;
  let m;
  if (/^(<a id="[^"]+"><\/a>)+$/.test(l)) {
    const mark = l.replaceAll('<a id=', '<span id=').replaceAll('</a>', '</span>'); // simple repère, pas un lien
    const next = lines.slice(i + 1).find(x => x.trim()) || '';
    if (/^### /.test(next) && SPLIT.has(chapter)) anchors += mark; else out.push(mark);
    continue;
  } // ancres de compatibilité (anciens liens)
  if ((m = l.match(/^## (\d+)\. (.*)$/))) {
    const id = `g${m[1]}-${slug(m[2])}`;
    toc.push({ id, n: m[1], t: m[2] });
    closeFold();
    if (out.length) out.push('</section>');
    chapter = m[1];
    out.push(`<section id="${id}"><h2><span class="num">${m[1]}</span>${inline(m[2])}</h2>`);
    brief(chapter);
    if (!OPEN.has(chapter)) openFold('Tous les détails');
  } else if ((m = l.match(/^### (.*)$/))) {
    if (SPLIT.has(chapter)) openFold(inline(m[1])); else out.push(`<h3>${inline(m[1])}</h3>`);
  }
  else if (l.startsWith('```')) {
    const buf = []; i++;
    while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
    out.push(`<pre class="${buf.some(x => /[┌│└]/.test(x)) ? 'schema' : 'cli'}">${esc(buf.join('\n'))}</pre>`);
  } else if (l.startsWith('|')) {
    const rows = [];
    while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
    i--;
    const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const [h, , ...rest] = rows;
    out.push(`<div class="tablebox"><table><thead><tr>${cells(h).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
  } else if (/^(\d+\.|-) /.test(l)) {
    const ordered = /^\d+\./.test(l); const items = [];
    while (i < lines.length && /^(\d+\.|-) /.test(lines[i])) items.push(lines[i++].replace(/^(\d+\.|-) /, ''));
    i--;
    out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
  } else if (l.startsWith('> ')) out.push(`<p class="note">${inline(l.slice(2))}</p>`);
  else out.push(`<p>${inline(l)}</p>`);
}
closeFold();
out.push('</section>');

// Guide anglais (docs/guide-en.html) : mêmes chapitres et mêmes ancres, l'essentiel de chacun (aide/en/_guide.md) et ses pages pas à
// pas ; les détails complets restent dans la page française, un lien par chapitre y mène.
const EN = ['Installation', 'First steps', 'The main screen', 'Sessions', 'Organising: groups and pins', 'Shared view', 'Git worktrees: several Claudes on one repository', 'Changes, timeline and usage', 'History and sessions open in a terminal', 'Images and files', 'Palette, search, prompts, queue', 'Session templates and extensions', 'Locks, lost or stolen computer', 'Notifications and background', 'Theme and language', 'Settings, memory, sync and vault', 'Updates', 'Keyboard shortcuts', 'Data, security and privacy', 'Troubleshooting', 'Command line (without the app)', 'Development', 'Working with a friend'];
const KEYS = [['Alt+Enter (⌘+Enter on Mac)', 'New line without sending'], ['Ctrl+K (⌘K)', 'Command palette'], ['Ctrl+, (⌘,)', 'Settings'], ['Ctrl+F (⌘F)', 'Search in the open session'], ['Ctrl+Shift+F (⌘⇧F)', 'Search in every conversation'], ['Ctrl+Alt+N (⌃⌥N)', 'New session'], ['Ctrl+Alt+H (⌃⌥H)', 'History'], ['Ctrl+Alt+1…9 or ↑ ↓', 'Switch session'], ['Ctrl+Alt+← →', 'Switch pane in shared view'], ['Ctrl+Alt+A', 'Next session waiting for an answer'], ['Ctrl+Alt+G', 'Changes panel'], ['Ctrl+Alt+K', 'Available skills'], ['Ctrl+Shift+1…9', 'Type the skill stored on this shortcut'], ['Ctrl+Alt+E', 'Open the folder in the editor'], ['Ctrl+Alt+Q', 'Session queue'], ['Ctrl+Alt+B', 'Send to several sessions'], ['Ctrl+Alt+L', 'Lock the session'], ['Ctrl+Alt+F', 'Focus mode'], ['Ctrl+Alt+R / W', 'Rename / close the session']];
function buildEnglish(fr) {
  const src = path.join(AIDE, 'en', '_guide.md');
  if (!fs.existsSync(src)) return;
  const title = n => /^titre: (.*)$/m.exec(fs.readFileSync(path.join(AIDE, 'en', n + '.md'), 'utf8'))[1];
  const parts = Object.fromEntries(fs.readFileSync(src, 'utf8').replaceAll('\r\n', '\n').split(/^## /m).slice(1).map(b => { const [n, ...rest] = b.trim().split('\n'); return [n.trim(), rest]; }));
  const body = toc.map((x, i) => {
    const from = fr.indexOf(`<section id="${x.id}">`), sec = fr.slice(from, fr.indexOf('</section>', from)), marks = [...sec.matchAll(/<span id="([^"]+)">/g)].map(m => `<span id="${m[1]}"></span>`).join('');
    const rest = parts[x.n] || [], points = rest.filter(l => l.startsWith('- ')).map(l => `<li>${inline(l.slice(2))}</li>`).join(''), pages = rest.filter(l => l.startsWith('> ')).flatMap(l => l.slice(2).trim().split(/\s+/));
    const steps = pages.length ? `<p>Step by step: ${pages.map(p => `<a href="aide/en/${p}.html">${esc(title(p))}</a>`).join(' · ')}</p>` : '';
    const keys = x.n === '18' ? `<div class="tablebox"><table><thead><tr><th>Shortcut</th><th>Action</th></tr></thead><tbody>${KEYS.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="lead"><a href="guide.html#${x.id}" hreflang="fr">Full details (in French)</a></p>`;
    return `<section id="${x.id}"><h2><span class="num">${x.n}</span>${esc(EN[i])}</h2>${marks}${points ? `<div class="brief"><ul>${points}</ul>${steps}</div>` : ''}${keys}</section>`;
  }).join('\n');
  const nav = dot => toc.map((x, i) => `    <a href="#${x.id}">${dot ? `${x.n}. ` : `<span>${x.n}</span>`}${esc(EN[i])}</a>`).join('\n');
  const style = /<style>[\s\S]*?<\/style>/.exec(fr)[0];
  const out = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Guide — Kalyxo Sessions</title>
<meta name="description" content="Kalyxo Sessions guide: the essentials of every feature, with links to step-by-step pages.">
<link rel="icon" href="icon.svg">
<link rel="alternate" hreflang="fr" href="https://kalyxo.cc/sessions/guide.html">
<!-- Généré par scripts/build-guide.js : ne pas modifier à la main. -->
${style}
</head>
<body>
<header><div class="in">
  <a class="brand" href="en.html"><img src="icon.svg" alt=""> Kalyxo Sessions</a>
  <nav><a class="keep" href="en.html">← Home</a><a class="keep" href="aide/en/">Help</a><a class="on" href="guide-en.html">Guide</a><a href="en.html#download">Download</a><a href="https://github.com/vantaflow/kalyxo-sessions">GitHub</a></nav>
  <a class="lang" href="guide.html" lang="fr" hreflang="fr" title="Version française" aria-label="Version française">FR</a>
</div></header>
<div class="layout">
  <aside class="toc"><b>Contents</b>
${nav(false)}
  </aside>
  <main>
    <p class="back"><a href="aide/en/">← All help</a></p>
    <h1 id="haut">Kalyxo Sessions guide</h1>
    <p class="lead">The essentials of every feature — version ${version}. For one task at a time, see the <a href="aide/en/">simple help</a>.</p>
    <details class="mtoc"><summary>Contents</summary>
${nav(true)}
    </details>
${body}
    <p class="back end"><a href="aide/en/">← All help</a><a href="en.html">Website home</a></p>
  </main>
</div>
<footer>© 2026 vantaflow · <a href="https://github.com/vantaflow/kalyxo-sessions/blob/main/LICENSE">FSL license</a> · <a href="privacy.html">Privacy</a> · <a href="https://github.com/vantaflow/kalyxo-sessions/issues">Report a problem</a></footer>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, 'docs', 'guide-en.html'), out);
  console.log('docs/guide-en.html : page anglaise à jour');
}

const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Guide — Kalyxo Sessions</title>
<meta name="description" content="Guide complet de Kalyxo Sessions : sessions, groupes, vue partagée, worktrees git, verrouillage, notifications, réglages, raccourcis.">
<link rel="icon" href="icon.svg">
<meta name="theme-color" content="#16181c">
<!-- Généré par scripts/build-guide.js à partir du README : ne pas modifier à la main. -->
<style>
:root { --bg: #16181c; --panel: #1d2026; --panel2: #252932; --line: #2f343e; --fg: #e6e6e6; --dim: #8b93a1; --accent: #d97757; --mono: "Cascadia Mono", Consolas, "SF Mono", Menlo, monospace; }
@media (prefers-color-scheme: light) { :root { --bg: #faf8f5; --panel: #ffffff; --panel2: #f1ede7; --line: #e3ddd4; --fg: #1f1b18; --dim: #6b6560; } }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 76px; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.65 -apple-system, "Segoe UI", system-ui, sans-serif; }
a { color: var(--accent); text-decoration: none; } a:hover { text-decoration: underline; }
header { position: sticky; top: 0; z-index: 10; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(8px); border-bottom: 1px solid var(--line); }
header .in { max-width: 1180px; margin: 0 auto; padding: 0 20px; display: flex; align-items: center; gap: 16px; height: 60px; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 650; color: var(--fg); }
.brand img { width: 28px; height: 28px; }
header nav { margin-left: auto; display: flex; gap: 18px; font-size: 14px; } header .lang { border: 1px solid var(--line); border-radius: 8px; padding: 3px 9px; font-size: 13px; font-weight: 650; color: var(--dim); }
header nav a { color: var(--dim); } header nav a.on, header nav a:hover { color: var(--fg); text-decoration: none; }
.layout { max-width: 1180px; margin: 0 auto; padding: 0 20px; display: grid; grid-template-columns: 250px minmax(0, 1fr); gap: 40px; overflow-x: clip; }
aside.toc { position: sticky; top: 76px; align-self: start; max-height: calc(100vh - 90px); overflow-y: auto; padding: 24px 0; font-size: 14px; }
aside.toc b { display: block; color: var(--dim); font-size: 12px; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 8px; }
aside.toc a { display: flex; gap: 8px; padding: 4px 8px; border-radius: 6px; color: var(--dim); }
aside.toc a span { min-width: 18px; text-align: right; opacity: .7; }
aside.toc a:hover, aside.toc a.on { background: var(--panel2); color: var(--fg); text-decoration: none; }
main { padding: 28px 0 80px; min-width: 0; }
h1 { font-size: clamp(28px, 4vw, 38px); margin: 0 0 6px; letter-spacing: -.02em; }
.lead { color: var(--dim); margin: 0 0 28px; }
section { padding-top: 22px; border-top: 1px solid var(--line); margin-top: 26px; }
section:first-of-type { border-top: none; margin-top: 0; }
h2 { font-size: 24px; margin: 0 0 12px; display: flex; align-items: center; gap: 12px; }
h2 .num { display: inline-grid; place-items: center; min-width: 32px; height: 32px; border-radius: 50%; background: var(--accent); color: #1a120e; font-size: 15px; }
h3 { font-size: 18px; margin: 22px 0 8px; }
p, li { color: color-mix(in srgb, var(--fg) 88%, var(--dim)); overflow-wrap: anywhere; }
td { overflow-wrap: anywhere; }
ul, ol { padding-left: 22px; } li { margin: 4px 0; }
code, kbd { font-family: var(--mono); font-size: .86em; background: var(--panel2); border: 1px solid var(--line); border-radius: 5px; padding: 1px 6px; }
kbd { border-bottom-width: 2px; }
.tablebox { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow-x: auto; margin: 12px 0; }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
tr:last-child td { border-bottom: none; }
th { color: var(--dim); font-weight: 500; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
pre { border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; overflow-x: auto; font: 13px/1.5 var(--mono); }
pre.cli { background: #101114; color: #d6d9df; }
pre.schema { background: var(--panel); color: var(--fg); font-size: 12.5px; line-height: 1.35; }
.note { background: var(--panel2); border-left: 3px solid var(--accent); border-radius: 6px; padding: 10px 14px; font-size: 14px; }
footer { border-top: 1px solid var(--line); padding: 26px 20px 40px; color: var(--dim); font-size: 14px; text-align: center; }
.back { margin: 0 0 12px; } .back a { display: inline-block; padding: 8px 0; font-weight: 600; } .back.end { display: flex; justify-content: space-between; gap: 16px; margin: 36px 0 0; border-top: 1px solid var(--line); padding-top: 14px; }
.brief { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px 18px; } .brief ul { margin: 4px 0; } .brief p { margin: 8px 0 4px; font-weight: 600; }
.more { margin: 10px 0; border: 1px solid var(--line); border-radius: 12px; } .more > summary { cursor: pointer; padding: 11px 16px; font-weight: 600; color: var(--dim); } .more > summary:hover, .more[open] > summary { color: var(--fg); } .more > div { padding: 0 18px 12px; }
.find { display: flex; gap: 10px; margin: 0 0 20px; } .find input { flex: 1; min-width: 0; font: inherit; padding: 11px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel); color: var(--fg); } .find button { font: inherit; font-size: 15px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel2); color: var(--fg); cursor: pointer; } .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } [hidden] { display: none !important; }
.mtoc { display: none; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; margin: 0 0 20px; } .mtoc summary { font-weight: 650; cursor: pointer; padding: 4px 0; } .mtoc a { display: block; padding: 9px 0; border-top: 1px solid var(--line); }
.up { position: fixed; right: 18px; bottom: 18px; z-index: 9; background: #a8481f; color: #fff; padding: 11px 16px; border-radius: 999px; font-size: 15px; font-weight: 600; box-shadow: 0 4px 16px rgb(0 0 0 / .25); } .up[hidden] { display: none; }
@media (max-width: 860px) { .mtoc { display: block; } .layout { grid-template-columns: minmax(0, 1fr); } aside.toc { display: none; } header nav { gap: 12px; } }
@media (max-width: 520px) { header nav a:not(.keep) { display: none; } }
</style>
</head>
<body>
<header><div class="in">
  <a class="brand" href="./"><img src="icon.svg" alt=""> Kalyxo Sessions</a>
  <nav><a class="keep" href="./">← Accueil</a><a class="keep" href="aide/">Aide simple</a><a class="on" href="guide.html">Guide</a><a href="./#telecharger">Télécharger</a><a href="https://github.com/vantaflow/kalyxo-sessions">GitHub</a></nav>
  <a class="lang" href="guide-en.html" lang="en" hreflang="en" title="English version" aria-label="English version">EN</a>
</div></header>
<div class="layout">
  <aside class="toc"><b>Sommaire</b>
${toc.map(x => `    <a href="#${x.id}"><span>${x.n}</span>${esc(x.t.replace(/`/g, ''))}</a>`).join('\n')}
  </aside>
  <main>
    <p class="back"><a href="aide/">← Toute l’aide</a></p>
    <h1 id="haut">Guide de Kalyxo Sessions</h1>
    <p class="lead">Tout ce que fait l'application et comment s'en servir — version ${version}. Le même guide est dans le <a href="https://github.com/vantaflow/kalyxo-sessions#readme">README</a>. Pour aller vite : l’<a href="aide/">aide simple</a>, une page courte par besoin.</p>
    <p class="find"><label class="sr" for="gq">Chercher dans le guide</label><input id="gq" type="search" placeholder="Chercher dans le guide : mémoire, worktree, coffre…" autocomplete="off"><button type="button" id="gall">Tout déplier</button></p>
    <p id="gnone" class="lead" hidden>Rien trouvé. Essaie un autre mot, ou écris à hello@kalyxo.cc.</p>
    <details class="mtoc"><summary>Sommaire</summary>
${toc.map(x => `      <a href="#${x.id}">${x.n}. ${esc(x.t.replaceAll('`', ''))}</a>`).join('\n')}
    </details>
${out.join('\n')}
    <p class="back end"><a href="aide/">← Toute l’aide</a><a href="./">Accueil du site</a></p>
  </main>
</div>
<a class="up" href="#haut" hidden>↑ Sommaire</a>
<footer>© 2026 vantaflow · <a href="https://github.com/vantaflow/kalyxo-sessions/blob/main/LICENSE">Licence FSL</a> · <a href="privacy.html">Confidentialité</a> · <a href="https://github.com/vantaflow/kalyxo-sessions/issues">Signaler un problème</a></footer>
<script>
// Section courante surlignée dans le sommaire.
const links = [...document.querySelectorAll('aside.toc a')];
const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); }, { rootMargin: '-80px 0px -70% 0px' });
document.querySelectorAll('main section').forEach(s => io.observe(s));
// Lien vers un passage replié (sommaire, aide, anciens liens) : son volet s'ouvre.
const reveal = () => {
  let id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const el = id && document.getElementById(id); if (!el || el.tagName === 'SECTION') return;
  for (let d = el.closest('details.more'); d; d = d.parentElement.closest('details.more')) d.open = true;
  el.scrollIntoView();
};
addEventListener('hashchange', reveal); reveal();
// Recherche : seuls les chapitres et volets qui contiennent tous les mots restent, ouverts.
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, ''), gq = document.getElementById('gq'), gall = document.getElementById('gall');
const secs = [...document.querySelectorAll('main section')].map(s => ({ s, txt: plain(s.textContent), folds: [...s.querySelectorAll('details.more')].map(d => ({ d, txt: plain(d.textContent) })) }));
gq.addEventListener('input', () => {
  const words = plain(gq.value).split(/\\s+/).filter(w => w.length > 1), has = t => words.every(w => t.includes(w)); let n = 0;
  for (const { s, txt, folds } of secs) { s.hidden = !has(txt); n += !s.hidden; for (const f of folds) f.d.open = words.length > 0 && has(f.txt); }
  document.getElementById('gnone').hidden = n > 0;
});
gall.addEventListener('click', () => { const on = gall.textContent === 'Tout déplier'; for (const f of secs.flatMap(x => x.folds)) { f.d.open = on; } gall.textContent = on ? 'Tout replier' : 'Tout déplier'; });
// Bouton de retour : seulement après avoir descendu ; sur téléphone, il rouvre le sommaire.
const up = document.querySelector('.up'), mtoc = document.querySelector('.mtoc');
const showUp = () => { up.hidden = scrollY < 700; };
addEventListener('scroll', showUp, { passive: true }); showUp();
up.addEventListener('click', () => { mtoc.open = true; });
mtoc.addEventListener('click', e => { if (e.target.closest('a')) mtoc.open = false; });
</script>
</body>
</html>
`;
const page = html.replaceAll(/<details class="more"><summary>[^<]*<\/summary><div>\s*<\/div><\/details>\n?/g, '');
fs.writeFileSync(path.join(ROOT, 'docs', 'guide.html'), page);
buildEnglish(page);
console.log(`docs/guide.html : ${toc.length} sections`);
