'use strict';
// Recherche dans le texte des conversations Claude Code (lib/convsearch.js)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createConvSearch } = require('../lib/convsearch');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csm-convsearch-'));
const line = o => JSON.stringify(o) + '\n';
const user = (text, ts, extra = {}) => line({ type: 'user', timestamp: ts, cwd: '/p/demo', message: { role: 'user', content: text }, ...extra });
const claude = (text, ts) => line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'text', text }, { type: 'tool_use', name: 'Bash', input: { command: 'grep secret-outil' } }] } });

function setup() {
  const root = tmp(), projects = path.join(root, 'projects'), data = path.join(root, 'data');
  fs.mkdirSync(path.join(projects, '-p-demo'), { recursive: true });
  fs.mkdirSync(path.join(projects, '-x-observer-sessions'), { recursive: true });
  const file = path.join(projects, '-p-demo', 'aaaaaaaa-1111-2222-3333-444444444444.jsonl');
  return { root, projects, data, file, cs: createConvSearch({ projectsDir: projects, dataDir: data }) };
}

test('demandes et réponses trouvées, accents et casse ignorés, titre et dossier rendus', async () => {
  const { file, cs } = setup();
  fs.writeFileSync(file, line({ type: 'custom-title', customTitle: 'Ma session' })
    + user('Peux-tu vérifier la Mémoire synchronisée ?', '2026-12-01T10:00:00Z')
    + claude('La memoire\nsynchronisée contient des résumés.', '2026-12-01T10:01:00Z'));
  const { results } = await cs.search('memoire synchronisee');
  assert.equal(results.length, 2);
  assert.deepEqual(results.map(r => r.role), ['assistant', 'user']); // plus récent d'abord
  assert.equal(results[0].title, 'Ma session');
  assert.equal(results[0].cwd, '/p/demo');
  assert.equal(results[0].conv, 'aaaaaaaa-1111-2222-3333-444444444444');
  const r = results[1];
  assert.equal(r.snippet.substr(r.at, r.len), 'Mémoire synchronisée');
});

test('Savoir : meilleur message de chaque conversation avec son voisin, mots rares d’abord, moitié des mots au moins, verrou', async () => {
  const { projects, file, cs } = setup(), other = path.join(projects, '-p-demo', 'bbbbbbbb-1111-2222-3333-444444444444.jsonl');
  fs.writeFileSync(file, line({ type: 'custom-title', customTitle: 'Garage' }) + user('Bonjour, une question sur le scooter', '2026-12-01T10:00:00Z') + user('Quand faire la vidange du scooter ?', '2026-12-01T10:01:00Z')
    + claude('Tous les 3 000 km, en mars.', '2026-12-01T10:02:00Z') + user('merci', '2026-12-01T10:03:00Z'));
  fs.writeFileSync(other, user('Le scooter est rouge', '2026-12-02T10:00:00Z') + claude('Très bien.', '2026-12-02T10:01:00Z'));
  const [h, ...rest] = await cs.find(['vidange', 'scooter', 'mars', 'km']);
  assert.equal(rest.length, 0, 'un mot sur quatre : pas assez'); assert.equal(h.title, 'Garage'); assert.equal(h.cwd, '/p/demo');
  assert.equal(h.text, 'Toi : Quand faire la vidange du scooter ?\nClaude : Tous les 3 000 km, en mars.'); assert.equal(h.ts, Date.parse('2026-12-01T10:02:00Z'));
  assert.deepEqual((await cs.find(['VIDANGÉ', 'scoot'])).map(x => x.conv[0]), ['a', 'b'], 'accents, casse, début de mot');
  assert.deepEqual((await cs.find(['cooter'])), [], 'jamais au milieu d’un mot'); assert.deepEqual(await cs.find(['.*', '(', '']), []);
  assert.deepEqual((await cs.find(['scooter'], { hidden: id => id.startsWith('a') })).map(x => x.conv[0]), ['b']); assert.equal((await cs.find(['scooter'], { limit: 1 })).length, 1);
  const a = await cs.around(h.conv, h.at); assert.match(a.text, /^Toi : Bonjour[^]*vidange[^]*en mars\.\n\nToi : merci$/);
  for (const [id, at] of [['../x', 0], [h.conv, h.at + 1], [h.conv, 1e9], [h.conv, -1], ['cccccccc-1111', 0]]) assert.equal(await cs.around(id, at), null, `${id} ${at}`);
});

test('ignorés : outils, messages système, méta, sous-agents, claude-mem ; recherche de moins de 2 caractères', async () => {
  const { projects, file, cs } = setup();
  fs.writeFileSync(file, claude('rien ici', '2026-12-01T10:00:00Z')
    + user('<system-reminder>mot-cache</system-reminder>', '2026-12-01T10:00:01Z')
    + user('mot-cache méta', '2026-12-01T10:00:02Z', { isMeta: true })
    + user('mot-cache agent', '2026-12-01T10:00:03Z', { isSidechain: true })
    + line({ type: 'user', timestamp: 't', message: { role: 'user', content: [{ type: 'tool_result', content: 'mot-cache sortie' }] } }));
  fs.writeFileSync(path.join(projects, '-x-observer-sessions', 'bbbbbbbb-1111-2222-3333-444444444444.jsonl'), user('mot-cache observateur', 't'));
  assert.equal((await cs.search('mot-cache')).results.length, 0);
  assert.equal((await cs.search('secret-outil')).results.length, 0);
  assert.equal((await cs.search('r')).results.length, 0);
});

test('suite de la conversation : seule la partie ajoutée est relue ; ligne incomplète reprise ; transcript remplacé', async () => {
  const { data, file, cs } = setup();
  fs.writeFileSync(file, user('premier alpha', '2026-12-01T10:00:00Z') + '{"type":"user","timestamp":"2026-12-01T10:00:05Z","message":{"role":"user","content":"deux');
  assert.equal((await cs.search('alpha')).results.length, 1);
  assert.equal((await cs.search('deuxieme')).results.length, 0); // ligne en cours d'écriture
  fs.appendFileSync(file, 'ième beta"}}\n');
  assert.equal((await cs.search('deuxième beta')).results.length, 1);
  const txt = fs.readFileSync(path.join(data, 'conv-text', 'aaaaaaaa-1111-2222-3333-444444444444.txt'), 'utf8');
  assert.equal(txt.split('\n').filter(Boolean).length, 2); // rien d'extrait deux fois
  fs.writeFileSync(file, user('gamma', '2026-12-02T10:00:00Z')); // plus court : remplacé (synchro)
  assert.equal((await cs.search('alpha')).results.length, 0);
  assert.equal((await cs.search('gamma')).results.length, 1);
});

test('caractères spéciaux de la recherche pris tels quels ; une occurrence par message', async () => {
  const { file, cs } = setup();
  fs.writeFileSync(file, user('a.b a.b (x) [y]', '2026-12-01T10:00:00Z') + user('axb', '2026-12-01T10:00:01Z'));
  assert.equal((await cs.search('a.b')).results.length, 1);
  assert.equal((await cs.search('(x) [y]')).results.length, 1);
});
