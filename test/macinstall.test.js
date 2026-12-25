'use strict';
// Remplacement de l'app sur Mac (electron/macinstall.js) : vrai script, dans un dossier jetable.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { renamed, installScript } = require('../electron/macinstall');

test('nouveau nom : seulement pour l’ancien nom d’origine, jamais par-dessus une autre app', () => {
  const j = n => path.join('/Applications', n);
  assert.equal(renamed(j('Claude Sessions.app'), () => false), j('Kalyxo Sessions.app'));
  assert.equal(renamed(j('Claude Sessions.app'), () => true), j('Claude Sessions.app'));
  assert.equal(renamed(j('Mon Kalyxo.app'), () => false), j('Mon Kalyxo.app')); assert.equal(renamed(j('Kalyxo Sessions.app'), () => true), j('Kalyxo Sessions.app'));
});

test('app installée par un autre compte : une seule commande passée à macOS, avec l’invite de mot de passe', { skip: process.platform === 'win32' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-adm ')), out = path.join(d, 'args'); // faux osascript : note ses arguments
  fs.writeFileSync(path.join(d, 'osascript'), '#!/bin/sh\nprintf "%s\\n" "$#" "$2" > "$CSM_OUT"\n', { mode: 0o755 });
  const app = path.join(d, 'Kalyxo Sessions.app');
  spawnSync('/bin/sh', ['-c', installScript({ mode: 'admin', who: 'moi', version: '9.9.9' })], { env: { PATH: `${d}:${process.env.PATH}`, TMPDIR: d, CSM_OUT: out, CSM_PID: '999999', CSM_SRC: '/src.app', CSM_DEST: app, CSM_TO: app, CSM_STAGE: path.join(d, 'stage'), CSM_NO_OPEN: '1' } });
  const [n, script] = fs.readFileSync(out, 'utf8').split('\n'); fs.rmSync(d, { recursive: true, force: true });
  assert.equal(n, '2'); assert.match(script, /^do shell script "rm -rf '.*' && ditto '\/src\.app' .*" with prompt "Kalyxo Sessions installe la version 9\.9\.9\..*" with administrator privileges$/);
});

test('mise à jour : app renommée ou non, contenu nouveau, rien qui traîne ; copie ratée = ancienne app intacte', { skip: process.platform !== 'darwin' }, () => {
  const run = (from, { src = true, taken } = {}) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-maj ')), dest = path.join(d, from), S = path.join(d, 'stage'), app = path.join(S, 'Kalyxo Sessions.app');
    fs.mkdirSync(path.join(dest, 'Contents'), { recursive: true }); fs.writeFileSync(path.join(dest, 'Contents', 'v'), 'ancienne');
    fs.mkdirSync(S); if (src) { fs.mkdirSync(path.join(app, 'Contents'), { recursive: true }); fs.writeFileSync(path.join(app, 'Contents', 'v'), 'nouvelle'); }
    const to = renamed(dest); if (taken) fs.writeFileSync(to, ''); // un fichier posé là entre-temps
    const p = spawnSync('/bin/sh', ['-c', installScript({ mode: 'replace', who: 'x', version: '1' })], { encoding: 'utf8', env: { PATH: process.env.PATH, TMPDIR: d, CSM_PID: '999999', CSM_SRC: app, CSM_DEST: dest, CSM_TO: to, CSM_STAGE: S, CSM_NO_OPEN: '1' } });
    const apps = fs.readdirSync(d).sort(); assert.ok(apps.length, p.stderr);
    const v = fs.readFileSync(path.join(d, apps[0], 'Contents', 'v'), 'utf8');
    fs.rmSync(d, { recursive: true, force: true });
    return [apps, v];
  };
  assert.deepEqual(run('Claude Sessions.app'), [['Kalyxo Sessions.app'], 'nouvelle']);
  assert.deepEqual(run('Kalyxo Sessions.app'), [['Kalyxo Sessions.app'], 'nouvelle']);
  assert.deepEqual(run('Claude Sessions.app', { src: false }), [['Claude Sessions.app'], 'ancienne']);
  assert.deepEqual(run('Claude Sessions.app', { taken: true }), [['Claude Sessions.app', 'Kalyxo Sessions.app'], 'ancienne'], 'nouveau nom occupé : l’ancienne est remise en place');
});
