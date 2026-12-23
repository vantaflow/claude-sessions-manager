'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
test('icône Windows : toutes les petites tailles sont dans icon.ico', () => {
  const b = fs.readFileSync(path.join(ROOT, 'public', 'icon.ico')), sizes = [];
  for (let i = 0; i < b.readUInt16LE(4); i++) {
    const o = 6 + 16 * i, at = b.readUInt32LE(o + 12), n = b[o] || 256;
    assert.equal(b.subarray(at + 1, at + 4).toString(), 'PNG'); assert.equal(b.readUInt32BE(at + 16), n, `image de ${n} px`);
    sizes.push(n);
  }
  for (const n of [16, 20, 24, 32, 48, 256]) assert.ok(sizes.includes(n), `${n} px`);
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'icon-petit.png')));
});

test('raccourcis Windows : seuls ceux de ce programme visent l’icône gardée dans les données, une seule fois', () => {
  const { stableIcon, repairLinks } = require('../electron/winicon');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'csm-icone-')), exe = 'C:\\P\\Claude Sessions.exe';
  try {
    const icon = stableIcon(path.join(ROOT, 'public', 'icon.ico'), tmp);
    assert.equal(stableIcon(path.join(ROOT, 'public', 'icon.ico'), tmp), icon); assert.ok(fs.readFileSync(icon).equals(fs.readFileSync(path.join(ROOT, 'public', 'icon.ico'))));
    const links = { 'Kalyxo Sessions.lnk': { target: exe.toLowerCase(), icon: '' }, 'Claude Sessions.lnk': { target: 'C:\\autre.exe', icon: '' }, 'Autre.lnk': { target: exe, icon: '' } };
    for (const n of Object.keys(links)) fs.writeFileSync(path.join(tmp, n), '');
    const shell = { readShortcutLink: f => links[path.basename(f)], writeShortcutLink: (f, op, o) => { assert.equal(op, 'update'); Object.assign(links[path.basename(f)], o); return true; } };
    const go = () => repairLinks({ shell, dirs: [tmp, path.join(tmp, 'absent')], exe, icon, appId: 'x' }).map(f => path.basename(f));
    assert.deepEqual(go(), ['Kalyxo Sessions.lnk']); assert.deepEqual(go(), []);
    assert.equal(links['Kalyxo Sessions.lnk'].icon, icon); assert.equal(links['Autre.lnk'].icon, '');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
