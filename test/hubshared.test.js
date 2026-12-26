'use strict';
// Savoir du Kalyxo hébergé (lib/hub/shared.js) : cherche dans les documents et la mémoire déjà mis en ligne, avec un accès en
// lecture seule. Essayé contre le vrai MCP du serveur de synchro (sync-worker/src/memory-mcp.js), sans réseau.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { shared } = require('../lib/hub/shared');
const { savoirText, savoirHits } = require('../lib/memai/tools');

const DOC = 'doc-0123456789abcdef', AT = Date.UTC(2026, 11, 20);
const docs = [{ id: DOC + ':1', kind: 'observation', title: 'Congés', doc: 'notes/équipe.md', project: 'Notes', date: AT, text: 'Les congés se posent <b>avant</b> juin.\nDeux lignes.' }];
const notes = [{ id: 'abcdef-12:3', kind: 'observation', type: 'decision', title: 'Congés validés par mail', project: '{home}/x', machine: 'portable', date: AT }];

async function box(over = {}) {
  const { memoryMcp } = await import('../sync-worker/src/memory-mcp.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-shared-')), file = path.join(dir, 'serveur.json'), seen = [];
  fs.writeFileSync(file, JSON.stringify({ url: 'https://srv.test/memory/mcp', token: 'jeton-lecture' }));
  const read = async (what, arg) => {
    seen.push(what);
    if (what === 'docs') return { status: 200, body: docs };
    if (what === 'search') return { status: 200, body: notes };
    return arg === DOC + ':1' ? { status: 200, body: { text: '# notes/équipe.md\ntout le passage' } } : { status: 404, body: { error: 'introuvable' } };
  };
  const send = async (url, o) => (o.headers.authorization === 'Bearer jeton-lecture' ? memoryMcp(new Request(url, { method: o.method, headers: o.headers, body: o.body }), read, { hub: true }) : new Response('{}', { status: 401 }));
  return { file, seen, s: shared({ file, fetch: send, ...over }) };
}

test('texte de l’outil « savoir » relu tel quel', () => {
  const back = savoirHits(savoirText(docs, notes));
  assert.deepEqual(back.docs, [{ id: DOC + ':1', doc: 'notes/équipe.md', title: 'Congés', project: 'Notes', date: AT, text: 'Les congés se posent ‹b›avant‹/b› juin.\nDeux lignes.' }]);
  assert.deepEqual(back.notes, [{ id: 'abcdef-12:3', title: 'Congés validés par mail' }]);
  assert.deepEqual(savoirHits(savoirText([], [])), { docs: [], notes: [] });
});

test('documents et mémoire trouvés en ligne, avec leur passage ; une fiche s’ouvre', async () => {
  const { s, seen } = await box();
  assert.deepEqual(s.view(), { on: true, host: 'srv.test', error: '' });
  const hits = await s.search('congés', 10);
  assert.deepEqual(hits.map(h => [h.id, h.source, h.online, h.title]), [['o-' + DOC + ':1', 'file', true, 'notes/équipe.md › Congés'], ['o-abcdef-12:3', 'memory', true, 'Congés validés par mail']]);
  assert.match(hits[0].text, /avant/);
  assert.deepEqual((await s.search('congés', 10, 'file')).map(h => h.source), ['file']);
  const n = seen.length; await s.search('congés', 10); assert.equal(seen.length, n, 'même recherche : pas redemandée');
  assert.deepEqual(await s.item(DOC + ':1'), { title: 'notes/équipe.md', text: '# notes/équipe.md\ntout le passage' });
  assert.equal(await s.item('abcdef-99:1'), null);
  assert.equal(await s.item('../x'), null);
});

test('sans réglage : rien ; accès refusé ou serveur muet : dit, jamais une exception ni le jeton', async () => {
  const none = shared({ file: path.join(os.tmpdir(), 'absent-' + process.pid + '.json'), fetch: () => assert.fail('aucun appel') });
  assert.deepEqual(none.view(), { on: false, host: '', error: '' }); assert.deepEqual(await none.search('x y', 5), []);
  const { s, file } = await box();
  fs.writeFileSync(file, JSON.stringify({ url: 'https://srv.test/memory/mcp', token: 'autre' }));
  assert.deepEqual(await s.search('congés', 5), []); assert.match(s.view().error, /accès refusé/); assert.ok(!JSON.stringify(s.view()).includes('autre'));
  fs.writeFileSync(file, JSON.stringify({ url: 'http://srv.test/memory/mcp', token: 'jeton-lecture' }));
  assert.equal(s.view().on, false, 'jamais le jeton sans HTTPS');
  const down = await box({ fetch: async () => { throw new Error('réseau'); } });
  assert.deepEqual(await down.s.search('congés', 5), []); assert.match(down.s.view().error, /ne répond pas/);
});
