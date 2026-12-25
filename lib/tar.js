'use strict';
// tar du système, chemins toujours relatifs à `cwd`. Windows : celui de Windows 10 et plus, pas celui de Git, qui lit « C: » comme
// le nom d'une autre machine.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PLACES = process.platform === 'win32' ? [path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32', 'tar.exe')] : ['/usr/bin/tar', '/bin/tar'];
const TAR = PLACES.find(f => fs.existsSync(f)) || PLACES[0];
const tar = (args, cwd) => new Promise((ok, ko) => {
  execFile(TAR, args, { cwd, windowsHide: true, maxBuffer: 1e7, env: { ...process.env, COPYFILE_DISABLE: '1' } }, (e, _out, err) => (e ? ko(new Error(String(err || e.message).trim().split('\n').pop())) : ok()));
});
module.exports = { tar };
