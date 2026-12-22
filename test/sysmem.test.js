'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const { parseVmStat, availableMem } = require('../lib/sysmem');

test('macOS : mémoire libre, inactive et spéculative comptées', () => {
  const out = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                 10.\nPages active:              500.\nPages inactive:             30.\nPages speculative:           2.\n';
  assert.equal(parseVmStat(out), 42 * 16384);
  assert.equal(parseVmStat('illisible'), null);
});

test('mémoire disponible : jamais nulle ni plus grande que la mémoire totale', async () => {
  const v = await availableMem();
  assert.ok(v > 0 && v <= os.totalmem(), String(v));
});
