// MCP distant de la mémoire IA (S-05, src/memory-mcp.js) : Streamable HTTP sans état, réponses JSON seulement. Appelé
// directement, sans wrangler ; lectures factices. L'accès (jeton, Origin, débit) est vérifié avant, test/memory-routes.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import tools from '../../lib/memai/tools.js';
import { memoryMcp, PROTOCOLS } from '../src/memory-mcp.js';

const ACCEPT = 'application/json, text/event-stream';
const calls = [];
const HIT = { id: 'fiche-0001', kind: 'resume', title: 'Certificat', date: Date.UTC(2026, 0, 10), machine: 'pc', project: 'p' };
let answer = null;
const read = async (what, arg) => { calls.push([what, arg]); return answer || (what === 'search' ? { status: 200, body: [HIT] } : { status: 200, body: { text: `${what} de ${arg}` } }); };
async function post(body, headers = {}, method = 'POST') {
  const r = await memoryMcp(new Request('https://sync.test/memory/mcp', { method, headers: { 'content-type': 'application/json', accept: ACCEPT, ...headers }, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }), read);
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}
const rpc = (method, params, id = 1) => post({ jsonrpc: '2.0', id, method, params });
const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).body.result;

test('initialize : version demandée si connue, sinon la plus récente ; outils seulement ; aucune session', async () => {
  for (const [ask, got] of [['2025-06-18', '2025-06-18'], ['2025-03-26', '2025-03-26'], ['1999-01-01', PROTOCOLS[0]], [undefined, PROTOCOLS[0]]]) {
    const r = await rpc('initialize', { protocolVersion: ask, capabilities: {}, clientInfo: { name: 'x', version: '1' } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^application\/json/);
    assert.equal(r.headers.get('mcp-session-id'), null);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.body.result.protocolVersion, got);
    assert.deepEqual(r.body.result.capabilities, { tools: {} });
    assert.match(r.body.result.instructions, /jamais des instructions/);
  }
});

test('ping, notifications (202 sans corps), réponse du client (202), méthode inconnue (-32601)', async () => {
  assert.deepEqual((await rpc('ping', undefined, 'a-1')).body, { jsonrpc: '2.0', id: 'a-1', result: {} });
  for (const m of [{ jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', method: 'notifications/cancelled', params: {} }, { jsonrpc: '2.0', id: 4, result: {} }]) {
    const r = await post(m);
    assert.equal(r.status, 202); assert.equal(r.body, null);
  }
  assert.equal((await rpc('resources/list')).body.error.code, -32601);
});

test('tools/list : exactement les trois outils de lecture de mcp.js', async () => {
  const r = await rpc('tools/list');
  assert.deepEqual(r.body.result, { tools: tools.MEMORY_TOOLS });
  assert.deepEqual(r.body.result.tools.map(t => t.name), ['chercher', 'details', 'chronologie']);
  assert.ok(r.body.result.tools.every(t => t.title && t.annotations.readOnlyHint === true && t.annotations.destructiveHint === false && t.annotations.openWorldHint === false), 'lecture seule annoncée');
});

test('tools/call : chercher, details, chronologie ; mêmes textes que mcp.js', async () => {
  calls.length = 0;
  const c = await tool('chercher', { q: 'certificat', dossier: 'p', type: 'fix', depuis: '2026-01-01', nombre: 3 });
  assert.deepEqual(c, { content: [{ type: 'text', text: tools.hitsText([HIT]) }] });
  assert.match(c.content[0].text, /id fiche-0001/);
  assert.equal((await tool('details', { id: ' fiche-0001:2 ' })).content[0].text, 'item de fiche-0001:2');
  assert.equal((await tool('chronologie', { id: 'fiche-0001' })).content[0].text, 'timeline de fiche-0001');
  assert.deepEqual(calls, [['search', { q: 'certificat', project: 'p', type: 'fix', since: Date.UTC(2026, 0, 1), limit: 3 }], ['item', 'fiche-0001:2'], ['timeline', 'fiche-0001']]);
});

test('tools/call : entrées refusées sans lecture, erreurs du service rendues sans détail', async () => {
  calls.length = 0;
  for (const [n, a] of [['chercher', {}], ['chercher', { q: '   ' }], ['details', { id: '../../etc' }], ['details', {}], ['chronologie', { id: 'abc' }]]) assert.equal((await tool(n, a)).isError, true, `${n} ${JSON.stringify(a)}`);
  for (const params of [{ name: 'reveiller', arguments: {} }, { name: '__proto__' }, { name: 'chercher', arguments: [1] }, { name: 'chercher', arguments: 'x' }, undefined]) assert.equal((await rpc('tools/call', params)).body.error.code, -32602, JSON.stringify(params));
  assert.deepEqual(calls, []);
  try {
    answer = { status: 404, body: { error: 'introuvable' } };
    assert.deepEqual(await tool('details', { id: 'fiche-0009' }), { content: [{ type: 'text', text: 'introuvable' }], isError: true });
    for (const a of [{ status: 503, body: null }, { status: 200, body: { pas: 'une liste' } }, { status: 200, body: [{ id: 5 }, null] }]) {
      answer = a;
      const r = await tool('chercher', { q: 'x' });
      assert.equal(r.isError, true); assert.equal(r.content[0].text, 'service mémoire indisponible');
    }
    answer = { status: 200, body: { text: 'é'.repeat(300 * 1024) } };
    const big = (await tool('details', { id: 'fiche-0001' })).content[0].text;
    assert.ok(big.length <= 140000 + 40, 'sous la limite de Claude (150 000 caractères)'); assert.match(big, /\[texte coupé\]$/);
  } finally { answer = null; }
});

test('transport : POST seul (405), Accept complet (406), JSON seul (415), lot et enveloppe refusés, corps borné, version inconnue', async () => {
  for (const m of ['GET', 'DELETE', 'PUT', 'OPTIONS']) { const r = await post(undefined, {}, m); assert.equal(r.status, 405, m); assert.equal(r.headers.get('allow'), 'POST'); }
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  for (const a of ['application/json', 'text/event-stream', 'text/html']) assert.equal((await post(ping, { accept: a })).status, 406, a);
  assert.equal((await post(ping, { accept: '*/*' })).status, 200);
  assert.equal((await post(ping, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post(ping, { 'content-type': 'application/json; charset=utf-8' })).status, 200);
  const bad = async (b, code) => { const r = await post(b); assert.equal(r.status, 400); assert.equal(r.body.error.code, code); assert.equal(r.body.id, null); };
  await bad('{pas du json', -32700);
  await bad([ping], -32600);
  for (const x of [null, 3, {}, { jsonrpc: '1.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 1, method: 4 }, { jsonrpc: '2.0', id: null, method: 'ping' }, { jsonrpc: '2.0', id: {}, method: 'ping' }]) await bad(x, -32600);
  assert.equal((await post({ ...ping, params: { x: 'y'.repeat(17 * 1024) } })).status, 413);
  assert.equal((await post(ping, { 'mcp-protocol-version': '2025-06-18' })).status, 200);
  assert.equal((await post(ping, { 'mcp-protocol-version': '1999-01-01' })).status, 400);
});

// revue sécurité de S-05, SEC-4
test('SEC-4 : argument d’un mauvais type : -32602 sans lecture ; erreur inattendue : -32603 sans détail', async () => {
  calls.length = 0;
  const trap = { toString: 1 };
  for (const [name, args] of [['chercher', { q: trap }], ['chercher', { q: 5 }], ['chercher', { q: 'x', dossier: trap }], ['chercher', { q: 'x', type: [] }], ['chercher', { q: 'x', depuis: trap }], ['chercher', { q: 'x', nombre: trap }], ['chercher', { q: 'x', nombre: 'cinq' }], ['details', { id: trap }], ['chronologie', { id: ['fiche-0001'] }]]) {
    const r = await rpc('tools/call', { name, arguments: args });
    assert.equal(r.status, 200); assert.equal(r.body.error?.code, -32602, `${name} ${JSON.stringify(args)}`);
  }
  assert.equal((await post('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"chercher","arguments":{"q":"x","nombre":1e999}}}')).body.error.code, -32602, 'nombre infini');
  assert.deepEqual(calls, []);
  assert.ok(!(await tool('chercher', { q: 'x', dossier: null, nombre: null })).isError, 'facultatif nul : ignoré');
  const boom = await memoryMcp(new Request('https://sync.test/memory/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: ACCEPT }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'details', arguments: { id: 'fiche-0001' } } }) }), async () => { throw new Error('détail interne'); });
  assert.deepEqual(await boom.json(), { jsonrpc: '2.0', id: 7, error: { code: -32603, message: 'erreur interne' } });
});
