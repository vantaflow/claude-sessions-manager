// Signature des appels du Worker au service mémoire (D-2, D-14′) : même chaîne et même HMAC des deux côtés
// (src/memory-routes.js en Web Crypto, memory-server/lib/sign.js en node:crypto), vérifiés sur un vecteur figé ;
// configuration de la fonction (MEMORY_URL sur un hôte local, MEMORY_SECRET de 32 caractères au moins).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { canonical, signMemory, memoryEnabled } from '../src/memory-routes.js';

const require = createRequire(import.meta.url);
const svc = require('../../memory-server/lib/sign.js');

// secret, espace et horodatage factices ; signatures calculées une fois à part (node:crypto) puis figées
const SECRET = 'secret-factice-de-test-0123456789abcdef';
const SPACE = 'ab'.repeat(32), TS = 1766000000000;
const VECTORS = [
  [{ method: 'PUT', path: '/items/fiche-0001', body: '{"id":"fiche-0001"}' }, '8578041d5e3fceb243421549f4c1ca64685a2bb7d0e4fb111f7e2300ff30ca87'],
  [{ method: 'GET', path: '/items', body: '' }, '4f4e6e854ceb81953906ca4e4c42fff6080360195969ae2f6b2bfa6483d12795'],
];

test('chaîne signée : version, méthode, chemin, espace, horodatage, sha256 du corps', () => {
  const h = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const want = `csm-mem-v1\nGET\n/items\n${SPACE}\n${TS}\n${h}`;
  assert.equal(canonical({ method: 'GET', path: '/items', space: SPACE, ts: TS, bodyHash: h }), want);
  assert.equal(svc.canonical({ method: 'GET', path: '/items', space: SPACE, ts: TS, bodyHash: h }), want);
});

test('vecteur figé : même signature côté Worker (Web Crypto) et côté service (node:crypto)', async () => {
  for (const [v, sig] of VECTORS) {
    const o = { ...v, space: SPACE, ts: TS };
    assert.equal(await signMemory(SECRET, o), sig, `Worker ${v.method} ${v.path}`);
    assert.equal(await signMemory(SECRET, { ...o, body: new TextEncoder().encode(v.body) }), sig, 'corps en octets');
    assert.equal(svc.sign(SECRET, o), sig, `service ${v.method} ${v.path}`);
  }
});

test('un bit changé (corps, chemin, méthode, espace, horodatage, secret) : autre signature', async () => {
  const [v, sig] = VECTORS[0], o = { ...v, space: SPACE, ts: TS };
  for (const alt of [{ body: '{"id":"fiche-0002"}' }, { path: '/items/fiche-0002' }, { method: 'POST' }, { space: 'ab'.repeat(31) + 'ac' }, { ts: TS + 1 }]) {
    assert.notEqual(await signMemory(SECRET, { ...o, ...alt }), sig, JSON.stringify(alt));
    assert.notEqual(svc.sign(SECRET, { ...o, ...alt }), sig, JSON.stringify(alt));
  }
  assert.notEqual(await signMemory(SECRET.replace(/0$/, '1').replace(/f$/, 'e'), o), sig, 'autre secret');
});

test('configuration : URL locale http(s) et secret de 32 caractères au moins, sinon fonction absente', () => {
  const S = 'x'.repeat(32);
  for (const url of ['http://127.0.0.1:8790', 'http://localhost:8790', 'https://127.0.0.1:8790/', 'http://[::1]:8790']) {
    assert.equal(memoryEnabled({ MEMORY_URL: url, MEMORY_SECRET: S }), true, url);
  }
  assert.equal(memoryEnabled({}), false, 'rien');
  assert.equal(memoryEnabled({ MEMORY_SECRET: S }), false, 'sans URL');
  assert.equal(memoryEnabled({ MEMORY_URL: 'http://127.0.0.1:8790' }), false, 'sans secret');
  assert.equal(memoryEnabled({ MEMORY_URL: 'http://127.0.0.1:8790', MEMORY_SECRET: 'x'.repeat(31) }), false, 'secret de 31 caractères');
  for (const url of ['http://example.com:8790', 'http://10.0.0.2:8790', 'http://127.0.0.1.example.com', 'ftp://127.0.0.1', 'pas une url', 'http://user@evil.com']) {
    assert.equal(memoryEnabled({ MEMORY_URL: url, MEMORY_SECRET: S }), false, url);
  }
});
