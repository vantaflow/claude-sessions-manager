'use strict';
// Mémoire disponible, comme la compte le système. os.freemem() ne donne sous macOS que les pages vides (0,2 Go sur une
// machine qui en a 6 de disponibles) : la mémoire inactive, reprise dès qu'un programme en a besoin, est ajoutée.
const os = require('os');
const { execFile } = require('child_process');

// sortie de vm_stat -> octets disponibles, ou null si elle est illisible
function parseVmStat(text) {
  const page = Number((/page size of (\d+) bytes/.exec(text) || [])[1]);
  const pages = k => Number((new RegExp(`^Pages ${k}:\\s+(\\d+)`, 'm').exec(text) || [])[1]);
  const total = (pages('free') + pages('inactive') + pages('speculative')) * page;
  return total > 0 ? total : null;
}

function availableMem() {
  if (process.platform !== 'darwin') return Promise.resolve(process.availableMemory?.() || os.freemem());
  return new Promise(res => execFile('/usr/bin/vm_stat', { timeout: 5000, encoding: 'utf8' },
    (err, out) => res((!err && parseVmStat(out)) || os.freemem())));
}

module.exports = { availableMem, parseVmStat };
