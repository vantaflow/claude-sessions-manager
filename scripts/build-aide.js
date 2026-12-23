'use strict';
// Génère l'aide simple du site (docs/aide/*.html) à partir de aide/*.md : une page courte par besoin. Le guide complet, lui, vient du
// README (build-guide.js). En-tête de chaque page : titre, resume, groupe, ordre.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), SRC = path.join(ROOT, 'aide'), OUT = path.join(ROOT, 'docs', 'aide');
const GROUPS = ['Démarrer', 'Travailler', 'Plusieurs ordinateurs', 'Sécurité', 'Aide'];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slug = s => plain(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function read(file) {
  const t = fs.readFileSync(path.join(SRC, file), 'utf8').replace(/\r\n/g, '\n'), m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t);
  if (!m) throw new Error(`${file} : en-tête manquant`);
  const head = Object.fromEntries(m[1].split('\n').map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
  for (const k of ['titre', 'resume', 'groupe', 'ordre']) if (!head[k]) throw new Error(`${file} : ${k} manquant`);
  if (!GROUPS.includes(head.groupe)) throw new Error(`${file} : groupe inconnu (${head.groupe})`);
  return { ...head, ordre: Number(head.ordre), name: file.replace(/\.md$/, ''), body: m[2] };
}
// liens : autre page d'aide (page.md → page.html), page du site (un dossier plus haut), adresse complète
function href(u, names) {
  if (/^(https?:|mailto:|#)/.test(u)) return u;
  const m = /^([\w-]+)\.md(#.*)?$/.exec(u);
  if (m) { if (!names.has(m[1])) throw new Error(`lien vers une page absente : ${u}`); return `${m[1]}.html${m[2] || ''}`; }
  if (!fs.existsSync(path.join(ROOT, 'docs', u.split('#')[0]))) throw new Error(`lien mort : ${u}`);
  return '../' + u;
}
function inline(s, names) {
  const codes = [];
  let t = esc(s).replace(/`([^`]+)`/g, (_, c) => `\uE000${codes.push(c) - 1}\uE000`);
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, a, u) => { const h = href(u, names); return `<a href="${h}"${/^https?:/.test(h) ? ' rel="noopener"' : ''}>${a}</a>`; });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
  return t.replace(/\uE000(\d+)\uE000/g, (_, i) => `<code>${codes[i]}</code>`);
}
function render(md, names) {
  const out = [], lines = md.trim().split('\n'), cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = /^(#{2,3}) (.*)$/.exec(l);
    if (h) { out.push(`<h${h[1].length} id="${slug(h[2])}">${inline(h[2], names)}</h${h[1].length}>`); i++; continue; }
    if (l.startsWith('|')) {
      const rows = []; while (i < lines.length && lines[i].startsWith('|')) rows.push(cells(lines[i++]));
      const row = (r, tag) => `<tr>${r.map(c => `<${tag}>${inline(c, names)}</${tag}>`).join('')}</tr>`;
      out.push(`<div class="tb"><table><thead>${row(rows[0], 'th')}</thead><tbody>${rows.slice(2).map(r => row(r, 'td')).join('')}</tbody></table></div>`); continue;
    }
    const kind = /^\d+\. /.test(l) ? 'ol' : /^- /.test(l) ? 'ul' : '';
    if (kind) {
      const items = []; for (; i < lines.length && lines[i].trim(); i++) { const m = /^(?:\d+\.|-) (.*)$/.exec(lines[i]); if (m) items.push(m[1]); else items[items.length - 1] += ' ' + lines[i].trim(); }
      out.push(`<${kind}>${items.map(x => `<li>${inline(x, names)}</li>`).join('')}</${kind}>`); continue;
    }
    const p = []; while (i < lines.length && lines[i].trim() && !/^(#|\||- |\d+\. )/.test(lines[i])) p.push(lines[i++].trim());
    out.push(`<p>${inline(p.join(' '), names)}</p>`);
  }
  return out.join('\n');
}
const STYLE = `:root{--bg:#16181c;--panel:#1d2026;--line:#2f343e;--fg:#e6e6e6;--dim:#9aa2b0;--accent:#e08a6b}@media(prefers-color-scheme:light){:root{--bg:#faf8f5;--panel:#fff;--line:#e3ddd4;--fg:#1f1b18;--dim:#6b6560;--accent:#a8481f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.65 -apple-system,"Segoe UI",system-ui,sans-serif}a{color:var(--accent)}.wrap{max-width:820px;margin:0 auto;padding:0 20px}header{border-bottom:1px solid var(--line)}header .wrap{display:flex;align-items:center;gap:16px;height:60px}header a{color:var(--fg);text-decoration:none;font-weight:650;display:flex;align-items:center;gap:10px}header img{width:28px;height:28px}header .r{margin-left:auto;font-weight:500;font-size:15px;color:var(--accent)}
main.wrap{padding-top:36px;padding-bottom:64px}h1{font-size:32px;line-height:1.2;margin:0 0 6px}h2{font-size:22px;margin:36px 0 10px}h3{font-size:18px}.lead{color:var(--dim);margin:0 0 24px}li{margin:6px 0}ol,ul{padding-left:26px}code{font:.92em Consolas,Menlo,monospace;background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:1px 6px}.tb{overflow-x:auto;margin:16px 0}table{border-collapse:collapse;width:100%;font-size:16px}th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid var(--line)}th{color:var(--dim);font-weight:600}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:12px 0 0}.card{display:block;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;text-decoration:none;color:var(--fg)}.card:hover{border-color:var(--accent)}.card b{display:block}.card small{color:var(--dim);line-height:1.45;display:block;margin-top:4px}input{width:100%;font:inherit;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--fg)}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.nav{display:flex;justify-content:space-between;gap:16px;border-top:1px solid var(--line);margin-top:44px;padding-top:18px}[hidden]{display:none!important}.back{margin:0 0 14px;font-size:16px;color:var(--dim)}.back a,.end a{display:inline-block;padding:8px 0;font-weight:600;text-decoration:none}.back a:hover,.end a:hover{text-decoration:underline}.end{display:flex;justify-content:space-between;gap:16px;margin:18px 0 0}@media(max-width:560px){header .r{font-size:14px;white-space:nowrap}.nav{flex-direction:column}}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}`;
const shell = (title, desc, url, body) => `<!doctype html>
<!-- Généré par scripts/build-aide.js à partir de aide/*.md : ne pas modifier à la main. -->
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="https://csm.kalyxo.cc/aide/${url}"><link rel="icon" href="../icon.svg"><style>${STYLE}</style></head>
<body><header><div class="wrap"><a href="../"><img src="../icon.svg" alt="">Kalyxo Sessions</a><a class="r" href="../">← Retour à l’accueil</a></div></header><main class="wrap">
${body}
</main></body></html>
`;
function build() {
  const pages = fs.readdirSync(SRC).filter(f => /^[a-z][\w-]*\.md$/.test(f)).map(read).sort((a, b) => GROUPS.indexOf(a.groupe) - GROUPS.indexOf(b.groupe) || a.ordre - b.ordre), names = new Set(pages.map(p => p.name));
  const files = new Map();
  pages.forEach((p, i) => {
    const prev = pages[i - 1], next = pages[i + 1];
    const before = prev ? `<a href="${prev.name}.html">← ${esc(prev.titre)}</a>` : '<span></span>';
    const after = next ? `<a href="${next.name}.html">${esc(next.titre)} →</a>` : '';
    files.set(p.name + '.html', shell(`${p.titre} — Aide de Kalyxo Sessions`, p.resume, p.name + '.html', `<p class="back"><a href="./">← Toute l’aide</a> <span>› ${esc(p.groupe)}</span></p>\n<h1>${esc(p.titre)}</h1>\n<p class="lead">${esc(p.resume)}</p>\n${render(p.body, names)}\n<nav class="nav" aria-label="Autres pages">${before}${after}</nav>\n<p class="end"><a href="./">← Retour à toute l’aide</a><a href="../">Accueil du site</a></p>`));
  });
  const card = p => `<a class="card" href="${p.name}.html" data-t="${esc(plain(`${p.titre} ${p.resume} ${p.body.replace(/[#*|`\[\]()]/g, ' ')}`).replace(/\s+/g, ' '))}"><b>${esc(p.titre)}</b><small>${esc(p.resume)}</small></a>`;
  files.set('index.html', shell('Aide de Kalyxo Sessions', 'Une page courte par besoin : installer, première session, synchro, travailler avec un ami, sécurité, dépannage.', '', `<h1>Comment faire ?</h1>
<p class="lead">Une page courte par besoin. Pour tous les détails : le <a href="../guide.html">guide complet</a>. Une question : <a href="mailto:hello@kalyxo.cc">hello@kalyxo.cc</a>.</p>
<label class="sr" for="q">Chercher dans l’aide</label><input id="q" type="search" placeholder="Chercher : deuxième ordinateur, mot de passe, fichier…" autocomplete="off">
<p id="none" class="lead" hidden>Rien trouvé. Essaie un autre mot, ou écris à hello@kalyxo.cc.</p>
${GROUPS.map(g => `<section><h2>${esc(g)}</h2><div class="grid">${pages.filter(p => p.groupe === g).map(card).join('')}</div></section>`).join('\n')}
<script>const q=document.getElementById('q'),f=s=>s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');q.oninput=()=>{const w=f(q.value).split(/\\s+/).filter(Boolean);let n=0;for(const s of document.querySelectorAll('section')){let k=0;for(const c of s.querySelectorAll('.card')){const ok=w.every(x=>c.dataset.t.includes(x));c.hidden=!ok;k+=ok}s.hidden=!k;n+=k}document.getElementById('none').hidden=n>0}</script>`));
  return files;
}
module.exports = { build };
if (require.main === module) {
  const files = build();
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.html') && !files.has(f)) fs.rmSync(path.join(OUT, f));
  for (const [f, t] of files) fs.writeFileSync(path.join(OUT, f), t);
  console.log(`docs/aide : ${files.size - 1} pages`);
}
