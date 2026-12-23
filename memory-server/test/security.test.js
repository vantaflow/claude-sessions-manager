'use strict';
// Sécurité (D-11, critère 5) : service lancé comme en production (server.js, processus à part) ; écoute 127.0.0.1
// seulement ; fichiers 0600 et dossiers 0700 sous le compte du service ; journal avec ids et tailles, jamais un
// titre, un texte de fiche ni des termes cherchés.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { A, SECRET, tmp, card } = require('./helpers');
const sign = require('../lib/sign');

const MARK = 'marqueur-confidentiel-7f3a';
const DATA = path.join(tmp('memsrv-secu-'), 'data');
const PORT = 9800 + Math.floor(Math.random() * 150);
const U = `http://127.0.0.1:${PORT}`;
let child; const out = [];
const log = () => out.join('');
const call = async (method, p, body, raw) => {
  const payload = raw ?? (body && JSON.stringify(body));
  const r = await fetch(U + p, { method, headers: { ...sign.headers(SECRET, { method, path: p, space: A, body: payload }), 'content-type': 'application/json' }, body: payload });
  return { status: r.status, body: await r.json().catch(() => null) };
};

before(async () => {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, MEMORY_PORT: String(PORT), MEMORY_DATA: DATA, MEMORY_SECRET: SECRET, CSM_SEMANTIC_FAKE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const st of [child.stdout, child.stderr]) st.on('data', d => out.push(String(d)));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(U + '/health')).ok) return; } catch { }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('service muet :\n' + log());
});
after(() => { if (child && child.exitCode === null) process.kill(child.pid); });

test('écoute 127.0.0.1 seulement', async () => {
  assert.match(log(), new RegExp(`service prêt sur 127\\.0\\.0\\.1:${PORT}`));
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const HOST = '127\.0\.0\.1';/, 'adresse fixe');
  assert.doesNotMatch(src, /MEMORY_HOST|0\.0\.0\.0|'::'/, 'aucune variable ni adresse ouverte');
  const ext = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
  if (ext) {
    const reached = await new Promise(r => { const c = net.connect(PORT, ext.address); c.once('connect', () => { c.destroy(); r(true); }); c.once('error', () => r(false)); });
    assert.equal(reached, false, `injoignable par ${ext.address}`);
  }
});

test('fichiers 0600 et dossiers 0700 sous le compte du service', { skip: process.platform === 'win32' }, async () => {
  assert.equal((await call('PUT', '/items/secu-fiche-01', card('secu-fiche-01', `Titre ${MARK}`, [['Obs', `corps ${MARK}`]]))).status, 200);
  assert.equal((await call('POST', '/search', { q: 'titre' })).status, 200); // index par le sens écrit
  const sp = path.join(DATA, A);
  for (const d of [DATA, sp, path.join(sp, 'ai'), path.join(sp, 'semantic')]) assert.equal(fs.statSync(d).mode & 0o777, 0o700, d);
  for (const f of [path.join(sp, 'ai', 'secu-fiche-01.json'), path.join(sp, 'semantic', 'index.bin'), path.join(sp, 'semantic', 'index.json')]) {
    const st = fs.statSync(f);
    assert.equal(st.mode & 0o777, 0o600, f);
    assert.equal(st.uid, process.getuid(), 'compte du service');
  }
});

test('journal : ids et tailles, jamais titres, textes ni termes cherchés', async () => {
  const e = card('secu-fiche-02', `Autre ${MARK}`, [['Obs', `texte ${MARK}`]]);
  assert.equal((await call('PUT', '/items/secu-fiche-02', e)).status, 200);
  assert.equal((await call('POST', '/search', { q: `${MARK} autre` })).status, 200);
  assert.equal((await call('GET', '/items/secu-fiche-02:0')).status, 200);
  assert.equal((await call('GET', '/timeline/secu-fiche-02')).status, 200);
  assert.equal((await call('PUT', '/items/secu-fiche-03', null, `{"id":"secu-fiche-03","title":"${MARK}"`)).status, 400, 'JSON invalide');
  assert.equal((await call('POST', '/search', null, `{"q":"${MARK}`)).status, 400);
  await new Promise(r => setTimeout(r, 100));
  const l = log();
  assert.ok(!l.includes(MARK), 'aucun contenu dans le journal');
  const size = Buffer.byteLength(JSON.stringify(e));
  assert.match(l, new RegExp(`\\[mémoire\\] PUT items secu-fiche-02 ${A.slice(0, 8)} ${size}/\\d+ 200 \\d+`), 'id, espace (8), taille, statut');
  assert.match(l, /\[mémoire\] POST search - aaaaaaaa \d+\/\d+ 200 \d+/);
  assert.match(l, /\[mémoire\] GET items secu-fiche-02:0 aaaaaaaa 0\/\d+ 200 \d+/);
  assert.match(l, /\[mémoire\] PUT items secu-fiche-03 aaaaaaaa \d+\/\d+ 400 \d+/);
});
