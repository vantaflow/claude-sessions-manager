'use strict';
// Aides des tests du service mémoire : service lancé dans le processus de test (createApp) sur 127.0.0.1, port libre ;
// appels signés comme ceux du Worker (lib/sign.js, secret factice SECRET).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../lib/app');
const sign = require('../lib/sign');

const A = 'a'.repeat(64), B = '0123456789abcdef'.repeat(4);
const SECRET = 'secret-factice-des-tests-memoire-0123456789'; // jamais un vrai secret
const tmp = (p = 'memsrv-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
// fiche valide (store.js) : un résumé et des observations « <id>:<n> »
const card = (id, title, obs = [], extra = {}) => ({ v: 1, id, updated: Date.UTC(2026, 0, 10), project: 'p', machine: 'm', summary: { title, request: '', state: '', next: '' },
  obs: obs.map((o, i) => ({ id: `${id}:${i}`, type: 'fix', title: o[0], body: o[1] || '', keywords: [], files: [] })), ...extra });

async function start(opts = {}) {
  const logs = [];
  // index par le sens attendu avant de répondre (freshMs) : résultats exacts, machine d'essai chargée ou non ; disque toujours libre ; comptes en place
  // (bornOf : ceux de moins de 30 jours ont une place réduite, essayée par budget.test.js)
  const app = createApp({ data: tmp(), fake: true, secret: SECRET, log: l => logs.push(l), freshMs: 15e3, statfs: () => ({ bsize: 4096, bavail: 1e9, blocks: 2e9 }), bornOf: () => 1, ...opts });
  const srv = http.createServer(app.handle);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const U = `http://127.0.0.1:${srv.address().port}`;
  // signedFetch : chemin signé = chemin envoyé (normalisé comme par fetch), espace signé tel qu'envoyé (fetch retire
  // les blancs autour d'un en-tête) ; espace absent = chaîne vide signée, en-tête non envoyé
  const call = async (method, p, { space, body, raw, headers = {}, ts } = {}) => {
    const payload = raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body);
    const u = new URL(U + p), sp = space === undefined ? '' : String(space).trim();
    const h = { ...sign.headers(SECRET, { method, path: u.pathname + u.search, space: sp, body: payload, ts }), ...headers };
    if (space === undefined) delete h['x-memory-space'];
    if (body !== undefined || raw !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(U + p, { method, headers: h, body: payload });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { }
    return { status: r.status, body: json };
  };
  const put = (space, e) => call('PUT', '/items/' + e.id, { space, body: e });
  const search = (space, q, o = {}) => call('POST', '/search', { space, body: { q, ...o } });
  const close = async () => { app.close(); await new Promise(r => srv.close(r)); };
  return { app, U, call, put, search, logs, close, data: app.data };
}

module.exports = { A, B, SECRET, tmp, card, start };
