'use strict';
// Empreinte matérielle (lib/machineid.js) : valeurs génériques écartées, sorties d'ioreg et de PowerShell lues, jamais le numéro.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const M = require('../lib/machineid');

test('valeurs génériques du matériel écartées', () => {
  for (const v of ['', '  ', '0', '00000000', '0000-0000', 'FFFFFFFF', 'To be filled by O.E.M.', 'To Be Filled By O.E.M', 'Default string', 'System Serial Number', 'None', 'N/A', 'Not Specified', 'Not Applicable', 'INVALID', 'Unknown', '123456789', 'XXXXXXXX', 'OEM', 'abc', 'Standard', 'Type1Sku0', '123-1234-123', 'System Serial', 'Base Board Serial Number', 'SerialNumber', 'System manufacturer', 'Not Settable', 'O.E.M', '0123456789'])
    assert.equal(M.useful(v), '', v);
  for (const v of ['00000000-0000-0000-0000-000000000000', 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF', '03000200-0400-0500-0006-000700080009', '00020003-0004-0005-0006-000700080009', 'fefefefe-fefe-fefe-fefe-fefefefefefe']) assert.equal(M.useful(v), '', v);
  assert.equal(M.useful(' c02xk0abcd '), 'C02XK0ABCD'); assert.equal(M.useful('4c4c4544-0042-3510-8052-b4c04f564433'), '4C4C4544-0042-3510-8052-B4C04F564433');
});

test('sorties du système', () => {
  assert.deepEqual(M.parseMac('  "IOPlatformUUID" = "AAAA-BB"\n  "IOPlatformSerialNumber" = "C02XYZ"\n'), ['C02XYZ', 'AAAA-BB']);
  assert.deepEqual(M.parseWin('PF123456\r\n4C4C4544-0042\r\n'), ['PF123456', '4C4C4544-0042']);
});

test('empreinte : propre au sel du serveur, stable, « - » sans valeur utilisable ; lecture impossible : rien, puis nouvel essai', async t => {
  const salt = 'ab'.repeat(32); let hw = ['C02XYZ1', 'u-u-i-d-1'], boom = false, info = { mode: 'invite', salt };
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(info), { status: 200 }));
  const m = M({ read: async () => { if (boom) throw new Error('C02XYZ1 illisible'); return hw; } });
  await m.prepare('https://a.test'); const fp = m.headers('https://a.test')['x-csm-fp'];
  assert.equal(fp, crypto.createHmac('sha256', salt).update('csm-machine-v1\nC02XYZ1\nU-U-I-D-1').digest('hex'));
  assert.match(m.id('https://a.test'), /^([0-9A-F]{4}-){3}[0-9A-F]{4}$/);
  info = { mode: 'invite', salt: 'cd'.repeat(32) }; await m.prepare('https://b.test'); assert.notEqual(m.headers('https://b.test')['x-csm-fp'], fp);
  info = { mode: 'open' }; await m.prepare('https://c.test'); assert.deepEqual(m.headers('https://c.test'), {}, 'serveur ouvert : rien n’est envoyé');
  hw = ['', 'Default string']; info = { mode: 'invite', salt }; const n = M({ read: async () => hw }); await n.prepare('https://a.test'); assert.equal(n.headers('https://a.test')['x-csm-fp'], '-'); assert.equal(n.id('https://a.test'), '');
  boom = true; const k = M({ read: async () => { throw new Error('C02XYZ1 illisible'); } }); await k.prepare('https://a.test'); assert.deepEqual(k.headers('https://a.test'), {}); assert.equal(k.unreadable('https://a.test'), true); assert.ok(k.ready('https://a.test'));
});

test('serveur sans /signup (avant la 3.129) : aucune empreinte, pas redemandé à chaque requête', async t => {
  let n = 0; t.mock.method(globalThis, 'fetch', async () => { n++; return new Response('{}', { status: 404 }); });
  const m = M({ read: async () => ['C02XYZ1', 'U'] }); for (let i = 0; i < 3; i++) await m.prepare('https://a.test');
  assert.equal(n, 1); assert.deepEqual(m.headers('https://a.test'), {}); assert.equal((await m.info('https://a.test')).mode, 'open');
});
