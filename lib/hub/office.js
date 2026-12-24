'use strict';
// Texte des documents Word, Excel, PowerPoint et LibreOffice (des fichiers zip qui contiennent du XML), sans dépendance.
// Lecture bornée : nombre d'éléments, taille après décompression (un fichier piégé peut en cacher des Go), un seul passage
// sur le XML. Aucune macro, aucun lien, aucun objet inséré n'est ouvert.
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const inflate = promisify(zlib.inflateRaw);

const MAX_ENTRIES = 4000, MAX_PART = 24 * 1024 * 1024, MAX_TOTAL = 48 * 1024 * 1024, MAX_TEXT = 1024 * 1024, MAX_CELLS = 200e3;
const KINDS = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']);

// table des matières du zip → Map nom → { method, size, packed, at }
function toc(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 65558; i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('document illisible');
  const out = new Map(), n = Math.min(MAX_ENTRIES, buf.readUInt16LE(end + 10));
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const name = buf.toString('utf8', p + 46, p + 46 + buf.readUInt16LE(p + 28));
    if (!(buf.readUInt16LE(p + 8) & 1)) out.set(name, { method: buf.readUInt16LE(p + 10), packed: buf.readUInt32LE(p + 20), size: buf.readUInt32LE(p + 24), at: buf.readUInt32LE(p + 42) }); // bit 0 : chiffré
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}
function reader(buf) {
  const entries = toc(buf); let left = MAX_TOTAL;
  return {
    names: () => [...entries.keys()],
    async read(name) {
      const e = entries.get(name);
      if (!e || e.at + 30 > buf.length || buf.readUInt32LE(e.at) !== 0x04034b50) return '';
      const from = e.at + 30 + buf.readUInt16LE(e.at + 26) + buf.readUInt16LE(e.at + 28), data = buf.subarray(from, from + e.packed), max = Math.min(MAX_PART, left);
      if (max <= 0 || (e.method !== 0 && e.method !== 8)) throw new Error('document trop gros une fois ouvert');
      const raw = e.method ? await inflate(data, { maxOutputLength: max }) : data.subarray(0, max); // au-delà : exception, la taille annoncée n'est pas crue
      left -= raw.length;
      return raw.toString('utf8');
    },
  };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = n => (n > 8 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' ');
function entity(_, hex, dec, name) {
  if (name) return ENT[name.toLowerCase()];
  return point(hex ? Number.parseInt(hex, 16) : Number(dec));
}
const plain = s => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, entity);
// parcours du XML : on(nom, ouvrante, attributs) pour chaque balise, text(t) pour le texte entre deux
function walk(xml, on, text) {
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) text(xml.slice(i, lt));
    const gt = xml.indexOf('>', lt);
    if (gt < 0) break;
    const close = xml[lt + 1] === '/', body = xml.slice(lt + (close ? 2 : 1), Math.min(gt, lt + 2000)), sp = body.search(/[\s/]/);
    on(sp < 0 ? body : body.slice(0, sp), !close, sp < 0 ? '' : body.slice(sp), xml[gt - 1] === '/');
    i = gt + 1;
  }
}
const attr = (a, name) => new RegExp(String.raw`\s${name}="([^"]{0,300})"`).exec(a)?.[1] || '';
const numbered = (z, re) => z.names().map(n => [n, Number(re.exec(n)?.[1])]).filter(x => x[1] > 0).sort((a, b) => a[1] - b[1]).map(x => x[0]);

// Word et PowerPoint : texte des éléments « t », un paragraphe par ligne ; titres Word en titres Markdown (découpage par partie)
function paragraphs(xml, t, p) {
  let out = '', line = '', inText = false, level = 0;
  walk(xml, (name, open, a) => {
    if (name === t) inText = open && !a.endsWith('/');
    else if (name === p && !open) {
      if (line.trim()) out += (level ? '#'.repeat(level) + ' ' : '') + line.trim() + '\n';
      line = '';
      level = 0;
    }
    else if (name === 'w:pStyle') level = Math.min(4, Number(/(?:heading|titre|title)\s?(\d)/i.exec(attr(a, 'w:val'))?.[1]) || 0);
    else if (name === 'w:tab' || name === 'w:br' || name === 'a:br' || (name === 'w:tc' && !open)) line += ' ';
  }, s => { if (inText && out.length < MAX_TEXT) line += plain(s); });
  return out;
}
// LibreOffice : tout le texte, une ligne par paragraphe, titre ou ligne de tableau
function odf(xml) {
  let out = '';
  walk(xml, (name, open, a, self) => {
    if (name === 'text:h' && open && !self) out += '\n' + '#'.repeat(Math.min(4, Number(attr(a, 'text:outline-level')) || 1)) + ' ';
    else if (name === 'table:table' && open) out += `\n## ${plain(attr(a, 'table:name'))}\n`;
    else if (name === 'table:table-cell' && !open) out = out.trimEnd() + ' | ';
    else if (!open && ['text:p', 'text:h', 'table:table-row'].includes(name)) out += '\n';
  }, s => { if (out.length < MAX_TEXT) out += plain(s); });
  return out;
}
async function xlsx(z) {
  const shared = []; let cur = null;
  walk(await z.read('xl/sharedStrings.xml'), (name, open) => { if (name === 'si') { if (open) cur = ''; else { shared.push(cur || ''); cur = null; } } }, s => { if (cur !== null) cur += plain(s); });
  const names = [];
  walk(await z.read('xl/workbook.xml'), (name, open, a) => { if (name === 'sheet' && open) names.push(plain(attr(a, 'name'))); }, () => { });
  let out = '', cells = 0;
  for (const [i, file] of numbered(z, /^xl\/worksheets\/sheet(\d+)\.xml$/).entries()) {
    if (out.length > MAX_TEXT) break;
    const title = names[i] || `Feuille ${i + 1}`;
    out += `## ${title}\n`;
    let row = [], type = '', take = false, val = '';
    walk(await z.read(file), (name, open, a) => {
      if (name === 'c' && open) { type = attr(a, 't'); val = ''; }
      else if (name === 'v' || name === 't') take = open;
      else if (name === 'c') {
        const x = type === 's' ? shared[Number(val)] : val;
        if (x && cells++ < MAX_CELLS) row.push(x.replace(/\s+/g, ' ').trim());
      } else if (name === 'row' && !open) {
        if (row.length && out.length < MAX_TEXT) out += row.join(' | ') + '\n';
        row = [];
      }
    }, s => { if (take) val += plain(s); });
  }
  return out;
}
// texte d'un document, en Markdown simple ; exception si le fichier n'en est pas un ou dépasse les bornes
async function officeText(buf, ext) {
  const z = reader(buf);
  let out = '';
  if (ext === 'docx') out = paragraphs(await z.read('word/document.xml'), 'w:t', 'w:p');
  else if (ext === 'xlsx') out = await xlsx(z);
  else if (ext === 'pptx') { for (const [i, f] of numbered(z, /^ppt\/slides\/slide(\d+)\.xml$/).entries()) if (out.length < MAX_TEXT) out += `## Diapositive ${i + 1}\n${paragraphs(await z.read(f), 'a:t', 'a:p')}`; }
  else out = odf(await z.read('content.xml'));
  return out.slice(0, MAX_TEXT);
}
module.exports = { officeText, KINDS };
