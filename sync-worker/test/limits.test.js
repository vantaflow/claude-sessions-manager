// Bornes communes (src/limits.js) : adresse IPv6, noms des alertes, compteurs, place et réserve des comptes en place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb } from './helpers-db.mjs';
import { ipOf, plain, count, room, jsonBody, NEW_MS, NEW_IP } from '../src/limits.js';

const from = ip => ipOf(new Request('https://x/', { headers: { 'cf-connecting-ip': ip } }));

test('adresse : IPv6 développée avant le /64, IPv4 telle quelle', () => {
  assert.equal(from('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(from('2001:db8::abcd:1'), from('2001:0db8:0000:0000:ffff::2'));
  assert.notEqual(from('2001:db8:0:1::1'), from('2001:db8::1'));
  assert.equal(from('::1'), '0:0:0:0::/64');
  assert.equal(from('::ffff:10.0.0.1'), '10.0.0.1'); assert.equal(from('10.0.0.1'), '10.0.0.1'); assert.equal(from(''), '');
});

test('alertes : un nom ne peut ni mentionner, ni lier, ni mettre en forme', () => {
  const v = plain('@everyone **[clic](https://exemple.test)** <!channel>\n`x`');
  assert.doesNotMatch(v, /[@<>*`[\]\n]|:\/\//); assert.match(v, /everyone/);
  assert.equal(plain('Portable de Sara'), 'Portable de Sara');
});

test('corps : borne respectée sans content-length', async () => {
  const flow = n => new Request('https://x/', { method: 'POST', duplex: 'half', body: new ReadableStream({ start(c) { for (let i = 0; i < n; i++) c.enqueue(new Uint8Array(1000)); c.close(); } }) });
  assert.deepEqual(await jsonBody(flow(20), 5000), { big: true });
  assert.deepEqual((await jsonBody(new Request('https://x/', { method: 'POST', body: '{"a":1}' }))).b, { a: 1 });
});

test('compteur : une fenêtre, puis remise à un', async () => {
  const env = { DB: memoryDb() };
  assert.deepEqual([await count(env, 'x', 1e12), await count(env, 'x', 1e12), await count(env, 'y', 1e12)], [1, 2, 1]);
  env.DB.raw.exec("UPDATE csm_rate SET win = -1 WHERE k = 'x'");
  assert.equal(await count(env, 'x', 1e12), 1);
});

test('place : lignes et fichiers de salons comptés, part des espaces récents, réserve des comptes en place', async () => {
  const env = { DB: memoryDb(), STORE: 's3', SPACE_MAX_MB: '10', TOTAL_MAX_MB: '40' }, M = 1048576, now = Date.now();
  const sp = (s, at, ip) => env.DB.raw.prepare('INSERT INTO csm_spaces (space, createdAt, ipHash) VALUES (?, ?, ?)').run(s, at, ip);
  const use = (s, b) => env.DB.raw.prepare('INSERT OR REPLACE INTO csm_usage (space, bytes) VALUES (?, ?)').run(s, b);
  sp('ancien', now - NEW_MS - 1, 'a'); sp('n1', now, NEW_IP + 'b'); sp('n2', now, NEW_IP + 'b'); sp('n3', now, NEW_IP + 'c');
  assert.equal(await room(env, 'ancien', 10 * M), ''); assert.equal(await room(env, 'ancien', 10 * M + 1), 'space');
  env.DB.raw.exec(`INSERT INTO csm_usage_rows VALUES ('ancien', ${4 * M}); INSERT INTO csm_salons VALUES ('s', 'ancien', 1); INSERT INTO csm_salon_files VALUES ('s', 'f', 0, 'm', 1, ${4 * M})`);
  assert.equal(await room(env, 'ancien', 3 * M), 'space', 'lignes et fichiers comptés');
  use('n1', 8 * M);
  assert.equal(await room(env, 'n2', 3 * M), 'new', 'même adresse : une seule place pour ses espaces récents');
  assert.equal(await room(env, 'n3', 3 * M), '');
  use('n2', 9 * M);
  assert.equal(await room(env, 'n3', 4 * M), 'new', 'moitié du serveur au plus pour les espaces récents');
  assert.equal(await room(env, 'ancien', 1 * M), '', 'compte en place : toujours servi');
  // espace rempli par un envoi parallèle entre les deux lectures : c'est lui qui est plein, pas la part des espaces récents
  use('n1', 1); use('n2', 1); const first = env.DB.prepare; let reads = 0;
  env.DB.prepare = q => { if (++reads === 2) use('n1', 8 * M); return first(q); };
  assert.equal(await room(env, 'n1', 3 * M), 'space'); env.DB.prepare = first; use('n1', 8 * M); use('n2', 9 * M);
  // compte créé avant cette version, même la veille : en place ; adresse inconnue (relais qui ne la donne pas) : pas de part commune
  sp('veille', now, 'b'); assert.equal(await room(env, 'veille', 5 * M), '');
  use('n1', 1); use('n2', 1); sp('i1', now, NEW_IP); sp('i2', now, NEW_IP); use('i1', 8 * M); assert.equal(await room(env, 'i2', 3 * M), ''); use('i1', 1); use('n1', 8 * M); use('n2', 9 * M);
  env.DB.raw.exec(`INSERT INTO csm_quota VALUES ('n3', ${10 * M})`);
  assert.equal(await room(env, 'n3', 4 * M), '', 'place réglée par l’administrateur');
});
