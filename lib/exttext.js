'use strict';
const net = require('net');
// Textes d'une extension vus avec méfiance : caractères invisibles (Claude les lit, l'utilisateur ne les voit pas) et
// adresses citées, même déguisées. Tout est en temps linéaire : le texte vient d'un inconnu.

// ---------------------------------------------------------------- caractères invisibles
// format (bidirectionnels, largeur nulle, étiquettes), usage privé, non attribués, demi-paires, séparateurs de ligne,
// remplissages, sélecteurs de variante, contrôles sauf tabulation et retours à la ligne
const INVISIBLE = /[\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}\u115f\u1160\u2800\u3164\uffa0\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|[\u034f\u17b4\u17b5\u180b-\u180f\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu;
const PICTO = /^\p{Extended_Pictographic}$/u, MODIFIER = /^\p{Emoji_Modifier}$/u;
// dans un emoji : U+FE0F après un symbole (ou un chiffre de touche, 1️⃣), U+200D entre deux symboles
function inEmoji(text, i, ch) {
  const before = [...text.slice(Math.max(0, i - 4), i)], next = String.fromCodePoint(text.codePointAt(i + ch.length) ?? 0);
  const prev = before.at(-1) || '';
  if (ch === '\ufe0f') return PICTO.test(prev) || (/^[0-9#*]$/.test(prev) && next === '\u20e3');
  if (ch !== '\u200d' || !PICTO.test(next)) return false;
  return PICTO.test(prev) || MODIFIER.test(prev) || (prev === '\ufe0f' && PICTO.test(before.at(-2) || ''));
}
const code = ch => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
// texte à montrer : chaque caractère invisible remplacé par son code, ⟨U+200B⟩
const reveal = text => String(text ?? '').replace(INVISIBLE, (ch, i, all) => (inEmoji(all, i, ch) ? ch : `⟨${code(ch)}⟩`));
// code → nombre, sur plusieurs textes
function invisibles(texts) {
  const out = new Map();
  for (const t of texts) for (const m of t.matchAll(INVISIBLE)) if (!inEmoji(t, m.index, m[0])) out.set(code(m[0]), (out.get(code(m[0])) || 0) + 1);
  return out;
}

// ---------------------------------------------------------------- adresses
// Fins de nom de fichier qui ne sont pas des domaines de premier niveau (liste de l'IANA, 22/12/2026) : jamais une adresse
const FILES = new Set(('js mjs cjs jsx ts tsx mts cts json jsonl jsonc json5 yaml yml toml ini cfg conf config env lock html htm xhtml css scss sass less vue svelte astro xml xsd xsl xslt svg '
  + 'txt text rst adoc tex log csv tsv pdf doc docx xls xlsx xlsm ppt pptx odt ods rtf png jpg jpeg gif webp ico bmp avif mp4 mkv mp3 wav woff woff2 ttf otf eot '
  + 'kt kts gradle jar war class cs csx vb fs fsx csproj vbproj fsproj sln slnx props targets resx cshtml razor aspx ascx asmx ashx svc master nupkg dll exe msi pdb bat cmd psm psd reg '
  + 'cpp cxx hpp hxx lib obj php phtml rb erb go swift dart lua scala sql sqlite db mdf ldf bak dacpac prisma proto graphql gql tfvars hcl csmx dockerfile gitignore editorconfig '
  + 'gz tgz tar xz rar iso dmg apk ipa aab plist xcodeproj pem crt cer key pfx csr p12 snap tmp old orig diff patch git ipynb parquet sample template tpl dist').split(' '));
// fins de nom de fichier qui sont aussi des domaines : une adresse seulement si la suite le dit (port, chemin, « ? », « @ »)
const BOTH = new Set('md sh py rs pl ps cc ml mm app zip mov so do as ad pm la al bz br am tf java map'.split(' '));
const TLD = /^(?:\p{L}[\p{L}\p{M}]+|xn--[a-z0-9-]+)$/u, NUM = /^(?:0x[0-9a-f]+|\d+)$/;
const URLS = /(?:\b(?:https?|hxxps?|ftps?|wss?):\/*|[a-z][a-z0-9+.-]{1,20}:\/\/+)([^\s/?#"'<>`,;|(){}]*)[^\s?#"'<>`,;|(){}@]*/g;
const RUNS = /[\p{L}\p{N}\p{M}_.-]+/gu;

function trim(s, chars) {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}
const IPV6 = /[0-9a-f:.]+/g, WORD = /[\p{L}\p{N}_]/u;
// lettres, chiffres, point et tiret codés (%2e) ; jamais un séparateur, qui changerait le découpage
const decode = s => s.replace(/%([0-9a-f]{2})/gi, (all, h) => { const c = String.fromCharCode(parseInt(h, 16)); return /[a-z0-9.~_-]/i.test(c) ? c : all; });
const portAt = (s, i) => (s[i] === ':' ? /^:\d{1,5}/.exec(s.slice(i, i + 6))?.[0] || '' : '');
function authority(raw) {
  const s = raw.slice(raw.lastIndexOf('@') + 1), i = s[0] === '[' ? s.indexOf(']') + 1 : s.lastIndexOf(':');
  const port = i > 0 ? portAt(s, i) : '';
  const host = trim(port ? s.slice(0, i) : s, '.:');
  return /[\p{L}\p{N}]/u.test(host) ? host + port : '';
}
// mot sans « schéma:// » : est-ce un hôte, vu ce qui l'entoure ?
function bareHost(s, m) {
  let host = trim(m[0], '.-_');
  if (host.includes('..')) host = host.slice(host.lastIndexOf('..') + 2);
  if (host.length > 253) host = trim(host.slice(-253), '.-_');
  const at = m.index, end = at + m[0].length, before = s[at - 1] || '', after = s[end] || '', next = s[end + 1] || '';
  const double = before === '/' && s[at - 2] === '/', inPath = before === '/' && !double, port = portAt(s, end);
  const labels = host.split('.');
  if (labels.every(l => NUM.test(l))) {
    if (labels.length === 4) return host + port;
    if (inPath || labels.length > 4) return '';
    if (labels.length === 1) return (port || after === '/') && Number(host) >= 2 ** 24 ? host + port : '';
    return port || (after === '/' && (labels.length === 3 || !/\d/.test(next))) ? host + port : '';
  }
  const tld = labels.at(-1);
  if (labels.length < 2 || !TLD.test(tld) || FILES.has(tld)) return '';
  const said = before === '@' || double || (!inPath && (port || after === '/' || (after === '?' && /[\w%]/.test(next))));
  return BOTH.has(tld) && !said ? '' : host + port;
}
// Limites : un nom sans point (« serveur »), ou un domaine écrit comme un fichier (« exemple.sh » seul) ; un autre compte
// ou un autre chemin sur un hôte déjà cité n'est pas une nouvelle adresse (docs/extensions.md)
function addresses(texts) {
  const out = new Set();
  for (const t of texts) {
    let s = decode(t.replace(INVISIBLE, '').normalize('NFKC').replace(INVISIBLE, '')).replace(/[\u3002\uff61]/g, '.').replace(/\[\.\]|\(\.\)/g, '.').replace(/\\/g, '/').toLowerCase();
    s = s.replace(URLS, (all, host) => { const h = authority(host); if (h) out.add(h); return ' '; });
    s = s.replace(/\[([0-9a-f:.]{2,45})\](:\d{1,5})?/g, (all, ip, port) => { if (ip.split(':').length < 3) return all; out.add(`[${ip}]${port || ''}`); return ' '; });
    for (const m of s.matchAll(IPV6)) { // sans crochets, mot entier
      const ip = trim(m[0], '.');
      if (ip.length > 2 && ip.length <= 45 && net.isIPv6(ip) && !WORD.test(s[m.index - 1] || '') && !WORD.test(s[m.index + m[0].length] || '')) out.add(ip);
    }
    for (const m of s.matchAll(RUNS)) { const h = bareHost(s, m); if (h) out.add(h); }
  }
  return out;
}

module.exports = { reveal, invisibles, addresses };
