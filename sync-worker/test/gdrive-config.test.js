// Garde-fou des adresses Google (src/gdrive-config.js) : l'adresse de test (faux Google) n'est prise qu'avec
// GDRIVE_TEST=1 et un hôte local exact ; dans tous les autres cas, les adresses Google réelles, sans exception.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOOGLE, googleUrls, gdriveEnabled, keyOk, isLocalHost } from '../src/gdrive-config.js';

const DIR = path.dirname(fileURLToPath(new URL('.', import.meta.url)));

test('adresses Google réelles figées', () => {
  assert.deepEqual({ ...GOOGLE }, {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    revoke: 'https://oauth2.googleapis.com/revoke',
    api: 'https://www.googleapis.com/drive/v3',
    upload: 'https://www.googleapis.com/upload/drive/v3',
    batch: 'https://www.googleapis.com/batch/drive/v3',
  });
  assert.ok(Object.isFrozen(GOOGLE));
});

test('adresse de test ignorée hors GDRIVE_TEST=1 ou hors hôte local exact', () => {
  const cases = [
    undefined, null, {},
    { GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' },
    { GDRIVE_TEST: 'true', GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' },
    { GDRIVE_TEST: '0', GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' },
    { GDRIVE_TEST: 1, GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' },
    { GDRIVE_TEST: '1' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: '' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'https://evil.example' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://127.0.0.1.evil.example:1234' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://localhost.evil.example' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://127.0.0.1@evil.example' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://user:pw@127.0.0.1:1234' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://user@127.0.0.1:1234' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'ftp://127.0.0.1:1234' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'file:///etc/passwd' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://[::1]:1234' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'pas une adresse' },
    { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 12 },
  ];
  for (const env of cases) assert.deepEqual(googleUrls(env), GOOGLE, JSON.stringify(env));
});

test('adresse de test prise avec GDRIVE_TEST=1 et 127.0.0.1 ou localhost (barre finale retirée)', () => {
  const t = base => ({
    auth: base + '/o/oauth2/v2/auth', token: base + '/token', revoke: base + '/revoke',
    api: base + '/drive/v3', upload: base + '/upload/drive/v3', batch: base + '/batch/drive/v3',
  });
  assert.deepEqual(googleUrls({ GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://127.0.0.1:1234/', _url: new URL('http://127.0.0.1:8799/') }), t('http://127.0.0.1:1234'));
  assert.deepEqual(googleUrls({ GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://localhost:1234', _url: new URL('http://127.0.0.1:8799/') }), t('http://localhost:1234'));
});

test('SEC-4 (revue S-04) : adresse de test ignorée si l’hôte servi n’est pas local (argument ou env._url)', () => {
  const env = { GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' };
  for (const u of ['https://sync.example.test/gdrive/callback', 'http://127.0.0.2:8800/', 'https://localhost.example.test/']) {
    assert.deepEqual(googleUrls(env, new URL(u)), GOOGLE, u);
    assert.deepEqual(googleUrls({ ...env, _url: new URL(u) }), GOOGLE, '_url ' + u);
  }
  for (const u of ['http://127.0.0.1:8800/compte', 'http://localhost:8799/']) {
    assert.equal(googleUrls(env, new URL(u)).auth, 'http://127.0.0.1:1234/o/oauth2/v2/auth', u);
    assert.equal(googleUrls({ ...env, _url: new URL(u) }).auth, 'http://127.0.0.1:1234/o/oauth2/v2/auth', '_url ' + u);
  }
  // sans hôte servi (copie, tâche nocturne) : adresses Google réelles, jamais l'adresse de test (SEC-3)
  assert.deepEqual(googleUrls(env), GOOGLE);
  assert.deepEqual(googleUrls({ GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' }, new URL('http://127.0.0.1:1/')), GOOGLE, 'sans GDRIVE_TEST');
});

test('gdriveEnabled : identifiant, secret et clé tous présents', () => {
  const full = { GDRIVE_CLIENT_ID: 'id-factice', GDRIVE_CLIENT_SECRET: 'secret-factice', GDRIVE_KEY: Buffer.alloc(32, 1).toString('base64') };
  assert.equal(gdriveEnabled(full), true);
  for (const k of Object.keys(full)) {
    assert.equal(gdriveEnabled({ ...full, [k]: undefined }), false, k + ' absent');
    assert.equal(gdriveEnabled({ ...full, [k]: '' }), false, k + ' vide');
  }
  assert.equal(gdriveEnabled(undefined), false);
  assert.equal(gdriveEnabled({}), false);
});

test('wrangler.toml : jamais de GDRIVE_TEST* hors commentaires', () => {
  const lines = fs.readFileSync(path.join(DIR, 'wrangler.toml'), 'utf8').split('\n').map(l => l.replace(/#.*$/, ''));
  for (const l of lines) assert.doesNotMatch(l, /GDRIVE_TEST/, l);
});

test('gdriveEnabled / keyOk : GDRIVE_KEY d’au moins 32 octets (base64 décodé, sinon 43 caractères)', () => {
  const full = { GDRIVE_CLIENT_ID: 'id-factice', GDRIVE_CLIENT_SECRET: 'secret-factice' };
  for (const k of ['cle-factice', 'x'.repeat(42), Buffer.alloc(31, 2).toString('base64'), Buffer.alloc(31, 2).toString('base64url'), 42])
    assert.equal(gdriveEnabled({ ...full, GDRIVE_KEY: k }), false, String(k));
  for (const k of [Buffer.alloc(32, 3).toString('base64'), Buffer.alloc(32, 250).toString('base64url'), Buffer.alloc(48, 4).toString('base64'), 'phrase-de-passe-factice-de-quarante-trois-c!'])
    assert.equal(gdriveEnabled({ ...full, GDRIVE_KEY: k }), true, k);
  assert.equal(keyOk(Buffer.alloc(32, 3).toString('base64')), true);
  assert.equal(keyOk('court'), false);
});

test('isLocalHost : 127.0.0.1 et localhost exactement', () => {
  for (const h of ['127.0.0.1', 'localhost']) assert.equal(isLocalHost(h), true, h);
  for (const h of ['', '127.0.0.2', 'localhost.example.test', 'sync.example.test', '[::1]', undefined]) assert.equal(isLocalHost(h), false, String(h));
});

test('MUT-10 : seuils exacts de keyOk — 42/43 caractères hors base64, 31/32 octets en base64 (avec ou sans remplissage)', () => {
  assert.equal(keyOk('!'.repeat(42)), false);
  assert.equal(keyOk('!'.repeat(43)), true);
  assert.equal(keyOk('é'.repeat(43)), true, 'caractères, pas octets');
  for (const [n, ok] of [[31, false], [32, true]]) {
    const b = Buffer.alloc(n, 1);
    for (const k of [b.toString('base64'), b.toString('base64url'), b.toString('base64').replace(/=+$/, '')]) assert.equal(keyOk(k), ok, `${n} octets : ${k}`);
  }
  // base64 suivi d'autre chose que du remplissage, ou remplissage au milieu : règle des 43 caractères
  assert.equal(keyOk('A'.repeat(40) + '=!'), false);
  assert.equal(keyOk('A'.repeat(41) + '=!x'), true);
  assert.equal(keyOk('A'.repeat(20) + '=' + 'A'.repeat(21)), false, 'remplissage au milieu : 42 caractères hors base64');
  assert.equal(keyOk('A'.repeat(42) + '==='), true, 'trois = : hors base64, 45 caractères');
  assert.equal(keyOk('!' + 'A'.repeat(41)), false, 'base64 non ancré au début');
  for (const k of ['', null, undefined, 42, {}]) assert.equal(keyOk(k), false, String(k));
});

test('adresse de test : protocole http/https seulement, chemin gardé, barres finales retirées, adresse non chaîne ignorée', () => {
  const env = b => ({ GDRIVE_TEST: '1', GDRIVE_TEST_BASE: b, _url: new URL('http://127.0.0.1:8799/') });
  for (const b of ['ftp://127.0.0.1:1234', 'file://127.0.0.1/x', 'ws://localhost:1', 42, null, 'pas une adresse']) assert.deepEqual(googleUrls(env(b)), GOOGLE, String(b));
  assert.equal(googleUrls(env('https://127.0.0.1:1234///')).token, 'https://127.0.0.1:1234/token');
  assert.equal(googleUrls(env('http://127.0.0.1:1234/base/')).api, 'http://127.0.0.1:1234/base/drive/v3');
  assert.equal(googleUrls(env('http://127.0.0.1:1234/a//b')).revoke, 'http://127.0.0.1:1234/a//b/revoke', 'barres internes gardées');
  assert.equal(googleUrls({ GDRIVE_TEST: 1, GDRIVE_TEST_BASE: 'http://127.0.0.1:1234' }).api, GOOGLE.api, 'GDRIVE_TEST : chaîne « 1 » exactement');
});

test('wrangler.toml : GDRIVE_CLIENT_ID public dans [vars], secrets jamais hors commentaires', () => {
  const toml = fs.readFileSync(path.join(DIR, 'wrangler.toml'), 'utf8');
  const code = toml.split(/\r?\n/).map(l => l.replace(/#.*$/, '')); // fin de ligne CRLF (Windows) ou LF
  const vars = code.join('\n').split(/^\[vars\]$/m)[1]?.split(/^\[/m)[0] ?? '';
  assert.match(vars, /^GDRIVE_CLIENT_ID = "[0-9]+-[0-9a-z]+\.apps\.googleusercontent\.com"$/m);
  for (const l of code) assert.doesNotMatch(l, /GDRIVE_CLIENT_SECRET|GDRIVE_KEY|GDRIVE_TEST/, l);
  // procédure de mise en service rappelée en commentaire
  for (const s of ['wrangler secret put GDRIVE_CLIENT_SECRET', 'wrangler secret put GDRIVE_KEY', 'openssl rand -base64 32', '/gdrive/callback', 'en production']) assert.ok(toml.includes(s), s);
});

test('warnTestFlag : GDRIVE_TEST posé hors hôte local → une seule ligne figée par isolat ; hôte local ou absent → rien', async () => {
  const { warnTestFlag } = await import('../src/gdrive-routes.js');
  const seen = [], warn = console.warn;
  console.warn = (...a) => seen.push(a.join(' '));
  try {
    warnTestFlag({}, new URL('https://sync.example.test/gdrive/callback'));
    warnTestFlag({ GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://127.0.0.1:1' }, new URL('http://127.0.0.1:8787/gdrive/callback'));
    assert.deepEqual(seen, []);
    for (let i = 0; i < 3; i++) warnTestFlag({ GDRIVE_TEST: '1', GDRIVE_TEST_BASE: 'http://127.0.0.1:1' }, new URL('https://sync.example.test/gdrive/callback'));
    assert.equal(seen.length, 1);
    assert.match(seen[0], /GDRIVE_TEST/);
    assert.ok(!seen[0].includes('127.0.0.1'), 'aucune valeur de configuration');
  } finally { console.warn = warn; }
});
