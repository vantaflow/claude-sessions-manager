'use strict';
// Tests unitaires de la mémoire IA : réduction du transcript, prompt, validation de la sortie de Haiku.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reduce } = require('../lib/memai/reduce');

const T = n => new Date(Date.UTC(2026, 9, 1, 10, 0, n)).toISOString();
const user = (content, n, extra = {}) => ({ type: 'user', timestamp: T(n), cwd: '/w/app', message: { role: 'user', content }, ...extra });
const said = (parts, n) => ({ type: 'assistant', timestamp: T(n), cwd: '/w/app', message: { role: 'assistant', content: parts } });
const result = (text, n, isError = false) => user([{ type: 'tool_result', tool_use_id: 'x', content: text, is_error: isError }], n, { toolUseResult: {} });

test('réduction : utile seulement', () => {
  const r = reduce([
    user('<system-reminder>rappel</system-reminder>', 0),
    user('ajoute un bouton de connexion', 1),
    said([{ type: 'text', text: 'je regarde le formulaire' }, { type: 'tool_use', name: 'Edit', input: { file_path: '/w/app/a.js' } }], 2),
    result('x'.repeat(5000), 3),
    { type: 'assistant', isSidechain: true, timestamp: T(4), message: { content: [{ type: 'text', text: 'texte du sous-agent' }] } },
    said([{ type: 'text', text: 'bouton ajouté' }], 5),
  ]);
  const txt = r.chunks.join('\n');
  assert.match(txt, /Demande : ajoute un bouton de connexion/);
  assert.match(txt, /Claude : je regarde le formulaire/);
  assert.match(txt, /Outil Edit : \/w\/app\/a\.js/);
  assert.doesNotMatch(txt, /system-reminder|rappel|sous-agent/);
  assert.ok(!txt.includes('x'.repeat(301)), 'sortie d’outil écourtée');
  assert.equal(r.exchanges, 1);
  assert.equal(r.rest, false);
});

test('réduction : erreurs gardées', () => {
  const r = reduce([user('lance les tests', 1), result('npm ERR! test failed', 2, true), said([{ type: 'text', text: 'échec' }], 3)]);
  assert.match(r.chunks.join('\n'), /Erreur : npm ERR! test failed/);
});

test('réduction : plafond et morceaux', () => {
  const lines = [];
  for (let i = 0; i < 2000; i++) { lines.push(user('demande ' + i + ' ' + 'a'.repeat(180), 2 * i)); lines.push(said([{ type: 'text', text: 'réponse ' + i }], 2 * i + 1)); }
  const r = reduce(lines, { maxInput: 50000 });
  assert.equal(r.chunks.length, 3);
  assert.ok(r.chunks.every(c => c.length <= 50000));
  assert.equal(r.rest, true);
  assert.ok(r.used > 0 && r.used < lines.length, 'le reste attend l’analyse suivante');
  assert.ok(r.exchanges > 0 && r.exchanges < 2000, 'échanges comptés sur la partie traitée');
});

const { clean, buildPrompt, SCHEMA } = require('../lib/memai/prompt');
const okOut = (o = {}) => ({ summary: { title: 'Bouton de connexion', request: 'Ajouter un bouton.', state: 'Bouton ajouté, tests verts.', next: 'rien', ...o.summary }, observations: o.observations || [] });

test('validation : sortie correcte', () => {
  const obs = [];
  for (let i = 0; i < 20; i++) obs.push({ type: i === 0 ? 'inconnu' : 'decision', title: 'T'.repeat(120), body: 'Corps.', files: ['a.js'], keywords: ['Bouton', 'bouton', 'Button'] });
  const r = clean(okOut({ observations: obs }));
  assert.equal(r.observations.length, 15);
  assert.ok(r.observations.every(o => o.type === 'decision' && o.title.length <= 80));
  assert.deepEqual(r.observations[0].keywords, ['bouton', 'button']);
  assert.equal(r.summary.title, 'Bouton de connexion');
  assert.ok(SCHEMA.properties.summary && SCHEMA.properties.observations);
});

test('validation : erreur d’API refusée', () => {
  assert.equal(clean(okOut({ summary: { state: 'API Error: 529 {"type":"error"}' } })), null);
  assert.equal(clean(okOut({ summary: { state: '[Request interrupted by user]' } })), null);
  assert.equal(clean(okOut({ summary: { title: '' } })), null);
  assert.equal(clean(null), null);
  assert.equal(clean({ summary: 'texte' }), null);
});

test('prompt : résumé précédent repris', () => {
  const p = buildPrompt({ text: 'Demande : suite', previous: okOut().summary, project: '{home}/app', part: 2, parts: 3 });
  assert.match(p, /Bouton de connexion/);
  assert.match(p, /mets[- ]le à jour/i);
  assert.match(p, /morceau 2 sur 3/);
  assert.match(p, /Demande : suite/);
});

test('fiches : une fiche mal formée (autre version) ne casse ni la recherche ni le détail', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memai-'));
  fs.writeFileSync(path.join(dir, 'abcdef01.json'), JSON.stringify({ v: 1, id: 'abcdef01', updated: 1, summary: { title: 42 }, obs: [{ type: 'todo', title: 'sans mots-clés' }, null] }));
  const st = require('../lib/memai/store').open(dir);
  assert.equal(st.search('sans').length, 1);
  assert.equal(st.get('abcdef01').summary.state, '');
  assert.deepEqual(st.get('abcdef01').obs[0].keywords, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

// Caractérisation (chantier « mémoire IA centralisée », S-01) : la recherche, le détail et la chronologie des routes
// locales rendent exactement la référence produite par le code d'origine (98282b5) sur le corpus figé ; les modules
// partagés avec le service mémoire (hybrid.js, format.js) donnent les mêmes textes.
test('mémoire : routes locales identiques à la référence figée (searchBoth, détail, chronologie)', async () => {
  const path = require('path');
  const { reference } = require('./tools/make-reference');
  const expected = require(path.join(__dirname, '..', 'memory-server', 'test', 'fixtures', 'expected-fake.json'));
  const got = await reference({ modelDir: '' });
  assert.deepEqual(got, expected);
});

test('mémoire : format.js et hybrid.js partagés (mêmes textes que les routes, nom gardé avec la fiche)', async () => {
  const path = require('path');
  const format = require('../lib/memai/format');
  const { semDocs } = require('../lib/memai/hybrid');
  const corpus = require(path.join(__dirname, '..', 'memory-server', 'test', 'fixtures', 'corpus.json'));
  const expected = require(path.join(__dirname, '..', 'memory-server', 'test', 'fixtures', 'expected-fake.json'));
  assert.equal(format.FORMAT_VERSION, 1);
  const e = corpus.find(x => x.id === 'fiche01-1000');
  assert.equal(format.resumeText(require('../lib/memai/store').normalize(e)), expected.items['fiche01-1000']);
  assert.equal(format.obsText(e, e.obs[0]), expected.items['fiche01-1000:0']);
  const renamed = format.resumeText(e, () => ({ sessionName: 'Nom du registre', group: '' }));
  assert.match(renamed, /Session « Nom du registre » · mac-test/, 'nom du registre des sessions quand l’app le connaît');
  const hit = format.publicHit({ id: e.id, kind: 'resume', title: 't', date: 1, score: 0.5 }, e);
  assert.deepEqual(hit, { id: e.id, kind: 'resume', title: 't', date: 1, sessionName: 'Session app 0', group: 'Groupe test' }, 'score retiré, nom ajouté');
  const store = { live: () => [e] };
  assert.deepEqual(semDocs({ store, hidden: () => false })().map(d => d.id), ['fiche01-1000', 'fiche01-1000:0', 'fiche01-1000:1']);
  assert.deepEqual(semDocs({ store, hidden: id => id === e.id })(), [], 'fiche masquée (session verrouillée) exclue');
});

// Chantier « mémoire IA centralisée », S-03 : masquage des secrets avant l'envoi en clair (D-15)
test('mémoire centrale : masquage des secrets (motifs connus, valeurs du coffre), le reste intact', () => {
  const { maskText, maskEntry, MASK } = require('../lib/memai/redact');
  assert.equal(MASK, '[secret masqué]');
  const fake = {
    ghp: 'ghp_' + 'a1B2c3D4e5'.repeat(4).slice(0, 36),
    gho: 'gho_' + 'Z9y8X7w6v5'.repeat(4).slice(0, 36),
    fine: 'github_pat_' + '11ABCDEFG0'.repeat(3) + '_' + 'xY9'.repeat(20),
    sk: 'sk-proj-' + 'Ab12Cd34Ef'.repeat(3),
    ant: 'sk-ant-api03-' + 'q'.repeat(30),
    akia: 'AKIA' + 'ABCDEFGH23456789',
    jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.' + 'dGVzdHNpZ25hdHVyZQ',
    azure52: 'abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrst',
    azure84: 'A1b2C3d4E5'.repeat(7).slice(0, 70) + 'Q9w8e7' + 'AZDO' + 'X1y2',
    slack: 'xoxb-1234567890-abcdefghij',
    pem: '-----BEGIN RSA PRIVATE KEY-----\nMIIEfauxfauxfaux\n-----END RSA PRIVATE KEY-----',
    mem: 'mem_' + '0123456789abcdef'.repeat(4), // jeton de lecture de la mémoire (Mon compte)
    memAccess: 'mem_at_' + '0123456789abcdef'.repeat(4), // accès OAuth au MCP distant
    memRefresh: 'mem_rt_' + '0123456789abcdef'.repeat(6), // renouvellement OAuth
  };
  assert.equal(fake.azure52.length, 52);
  assert.equal(fake.azure84.length, 84);
  for (const [k, v] of Object.entries(fake)) {
    const out = maskText(`avant ${v} après`);
    assert.equal(out, `avant ${MASK} après`, k);
  }
  // clé privée coupée (fiche bornée par store.js) : masquée jusqu'à la fin
  assert.equal(maskText('clé -----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1r'), 'clé ' + MASK);
  // pas de faux positifs sur ce qui ressemble : empreintes, chemins, mots ordinaires
  const keep = [
    'commit 3f2a9c1e0b7d4e5f6a7b8c9d0e1f2a3b4c5d6e7f', // SHA-1 (40 hex)
    'sha256 ' + 'ab12'.repeat(16), // 64 hex
    '/Users/moi/projets/task-list/src/disk-usage.js',
    'C:\\Users\\moi\\AppData\\ghp\\notes.txt',
    'les sk-ip et task-runner restent', 'AKIA court', 'eyJ seul',
  ];
  for (const t of keep) assert.equal(maskText(t), t, t);
  // valeurs du coffre : 8 caractères au moins, caractères spéciaux de regex compris
  const vals = ['mot$de(passe)*[x]', 'court', 'aaaaaaaa+?.^'];
  assert.equal(maskText('a=mot$de(passe)*[x] b=court c=aaaaaaaa+?.^ d', vals), `a=${MASK} b=court c=${MASK} d`);
  assert.equal(maskText('rien', null), 'rien');
  assert.equal(maskText(undefined), '');
  // fiche entière : tous les textes, sans toucher l'entrée ni les identifiants
  const e = { v: 1, id: 'abcdef-123', of: 'abcdef', updated: 5, project: '/w/' + fake.ghp, machine: 'mac',
    summary: { title: 'jeton ' + fake.sk, request: 'r', state: 'pat ' + vals[0], next: '' },
    obs: [{ id: 'abcdef-123:0', type: 'decision', title: 't', body: 'clé ' + fake.akia, files: ['/a/' + fake.jwt], keywords: [fake.slack, 'ok'] }] };
  const copy = JSON.parse(JSON.stringify(e));
  const m = maskEntry(e, vals);
  assert.deepEqual(e, copy, 'entrée non modifiée');
  assert.equal(m.id, e.id); assert.equal(m.of, e.of); assert.equal(m.updated, 5); assert.equal(m.obs[0].id, e.obs[0].id);
  assert.equal(m.summary.title, 'jeton ' + MASK);
  assert.equal(m.summary.state, 'pat ' + MASK);
  assert.equal(m.project, '/w/' + MASK);
  assert.equal(m.obs[0].body, 'clé ' + MASK);
  assert.deepEqual(m.obs[0].files, ['/a/' + MASK]);
  assert.deepEqual(m.obs[0].keywords, [MASK, 'ok']);
  assert.ok(!JSON.stringify(m).includes(fake.ghp));
  // pierre tombale : inchangée
  assert.deepEqual(maskEntry({ v: 1, id: 'abcdef-123', updated: 9, forgotten: true }), { v: 1, id: 'abcdef-123', updated: 9, forgotten: true });
});

// revue sécurité S-03 (SEC-5) : motifs ajoutés, temps borné sur un texte piégé, identifiants gardés seulement à leur place
test('mémoire centrale : motifs de mots de passe, URL, Bearer, Stripe, Google, GitLab, npm, Hugging Face', () => {
  const { maskText, MASK } = require('../lib/memai/redact');
  const cases = [
    ['Server=db;User Id=sa;Password=Fau$$e-Valeur1;Encrypt=true', `Server=db;User Id=sa;Password=${MASK};Encrypt=true`],
    ['server=db;uid=sa;PWD=factice42;', `server=db;uid=sa;PWD=${MASK};`],
    ['password = "deux mots"', `password = ${MASK}`],
    ['git clone https://moi:jeton-factice-123@exemple.test/depot.git', `git clone https://moi:${MASK}@exemple.test/depot.git`],
    ['postgres://admin:s3cr3t@localhost:5432/db', `postgres://admin:${MASK}@localhost:5432/db`],
    ['Authorization: Bearer abcdefghij0123456789KLMNOP.qr-st_uv', `Authorization: Bearer ${MASK}`],
    ['clé sk_live_' + 'A1b2C3d4E5'.repeat(3), `clé ${MASK}`],
    ['clé sk_test_' + 'Z9y8X7w6V5'.repeat(3), `clé ${MASK}`],
    ['google AIza' + 'Sy0123456789abcdefghijklmnopqrs_-tu', `google ${MASK}`],
    ['gitlab glpat-' + 'aB3dE6gH9jK2mN5pQ8sT', `gitlab ${MASK}`],
    ['npm npm_' + 'a1B2c3D4e5'.repeat(4).slice(0, 36), `npm ${MASK}`],
    ['hf hf_' + 'AbCdEfGhIj'.repeat(4).slice(0, 34), `hf ${MASK}`],
  ];
  for (const [i, o] of cases) assert.equal(maskText(i), o, i);
  // ce qui y ressemble sans en être reste
  for (const t of ['Bearer court', 'le password est dans le coffre', 'https://exemple.test/a:b', 'npm_modules', 'hf_court', 'AIza court'])
    assert.equal(maskText(t), t, t);
});

test('mémoire centrale : masquage en temps borné sur un texte piégé (64 Ko)', () => {
  const { maskText, maskEntry } = require('../lib/memai/redact');
  const N = 64 * 1024;
  const traps = ['eyJ-'.repeat(N / 4), 'eyJa.eyJa-'.repeat(N / 10), '-----BEGIN '.repeat(N / 11), 'password='.repeat(N / 9), '://a:'.repeat(N / 5), 'Bearer '.repeat(N / 7), 'a'.repeat(N), 'sk-'.repeat(N / 3)];
  for (const t of traps) {
    const t0 = process.hrtime.bigint();
    maskText(t);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 50, `${t.slice(0, 12)}… : ${ms.toFixed(1)} ms`);
  }
  // champ inconnu non borné par store.js : même limite
  const t0 = process.hrtime.bigint();
  maskEntry({ v: 1, id: 'abcdef-123', updated: 1, inconnu: traps[0], obs: [{ id: 'abcdef-123:0', autre: traps[0] }] });
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 50, 'fiche piégée');
});

test('mémoire centrale : identifiants gardés seulement à la racine de la fiche et de ses observations', () => {
  const { maskEntry, MASK } = require('../lib/memai/redact');
  const ghp = 'ghp_' + 'a1B2c3D4e5'.repeat(4).slice(0, 36);
  const e = { v: 1, id: 'abcdef-123', of: 'abcdef', type: 'note', updated: 1, summary: { title: 't', id: ghp, type: ghp },
    extra: { of: ghp, v: ghp, deep: [{ id: ghp }] }, obs: [{ id: 'abcdef-123:0', type: 'decision', meta: { id: ghp } }] };
  const m = maskEntry(e);
  assert.equal(m.id, 'abcdef-123'); assert.equal(m.of, 'abcdef'); assert.equal(m.type, 'note');
  assert.equal(m.obs[0].id, 'abcdef-123:0'); assert.equal(m.obs[0].type, 'decision');
  assert.equal(m.summary.id, MASK); assert.equal(m.summary.type, MASK);
  assert.equal(m.extra.of, MASK); assert.equal(m.extra.v, MASK); assert.equal(m.extra.deep[0].id, MASK);
  assert.equal(m.obs[0].meta.id, MASK);
  assert.ok(!JSON.stringify(m).includes(ghp));
});

// S-03 : ce qu'il faut envoyer au serveur (fiches, pierres tombales), en comparant id et updated
test('mémoire centrale : plan d’envoi (absent, égal, plus récent, plus ancien, oubli, verrouillée, sujets -pN)', () => {
  const { plan } = require('../lib/memai/central');
  const card = (id, updated, extra = {}) => ({ v: 1, id, updated, summary: { title: id }, obs: [], ...extra });
  const tomb = (id, updated) => ({ v: 1, id, updated, forgotten: true });
  const local = [
    card('absent-0001', 10), card('egale-00001', 20), card('recente-0001', 30), card('ancienne-001', 40),
    tomb('oubliee-0001', 50), tomb('oubliee-0002', 51), tomb('oubliee-0003', 52),
    card('vivante-0001', 60), // oubliée sur le serveur : jamais recréée, rien n'est envoyé
    card('verrou-0001', 70), card('verrou-0001-p2', 71), // session verrouillée : jamais envoyée
  ];
  const remote = [
    { id: 'egale-00001', updated: 20, forgotten: false }, { id: 'recente-0001', updated: 25, forgotten: false },
    { id: 'ancienne-001', updated: 45, forgotten: false }, { id: 'oubliee-0002', updated: 40, forgotten: false },
    { id: 'oubliee-0003', updated: 52, forgotten: true }, { id: 'vivante-0001', updated: 55, forgotten: true },
    { id: 'verrou-0001-p2', updated: 71, forgotten: false }, // envoyée avant le verrouillage : retirée
    { id: 'verrou-0002', updated: 3, forgotten: true }, // déjà retirée
    { id: 'serveur-seul', updated: 9, forgotten: false }, // fiche d'une autre machine pas encore reçue ici : rien
  ];
  const hidden = id => /^verrou-000\d$/.test(String(id).replace(/-p\d+$/, ''));
  const r = plan({ local, remote, hidden, now: 1000 });
  assert.deepEqual(r.puts.map(e => e.id).sort(), ['absent-0001', 'recente-0001']);
  assert.deepEqual(r.tombs.sort((a, b) => a.id.localeCompare(b.id)), [
    tomb('oubliee-0001', 50), tomb('oubliee-0002', 51), tomb('verrou-0001-p2', 1000),
  ]);
  // date de la pierre tombale d'une fiche verrouillée : jamais plus ancienne que celle du serveur
  const r2 = plan({ local: [], remote: [{ id: 'verrou-0001', updated: 5000, forgotten: false }], hidden, now: 1000 });
  assert.deepEqual(r2.tombs, [tomb('verrou-0001', 5001)]);
  // fiche verrouillée seulement locale (pas sur le serveur) : rien
  assert.deepEqual(plan({ local: [card('verrou-0001', 1)], remote: [], hidden }).tombs, []);
  // liste du serveur mal formée : ignorée ligne à ligne
  assert.deepEqual(plan({ local: [card('absent-0001', 1)], remote: [null, { id: 3 }, 'x'], hidden: () => false }).puts.length, 1);
});

// Chantier « mémoire IA centralisée », S-04 : textes venus du service mémoire (noms gardés avec la fiche) complétés
// par le registre des sessions de cette machine : même texte que la route locale (critère 4)
test('mémoire centrale : relabel donne le texte de la route locale (noms du registre) sur tout le corpus', () => {
  const path = require('path');
  const format = require('../lib/memai/format');
  const storeLib = require('../lib/memai/store');
  const corpus = require(path.join(__dirname, '..', 'memory-server', 'test', 'fixtures', 'corpus.json')).map(storeLib.normalize);
  // registre : une fiche sur trois renommée (groupe ou non), les autres gardent leur nom stocké
  const reg = new Map(corpus.filter((_, i) => i % 3 === 0).map((e, i) => [e.id.replace(/-p\d+$/, ''), { sessionName: 'Renommée ' + i, group: i % 2 ? 'Groupe ' + i : '' }]));
  const labelOf = e => reg.get(e.of || String(e.id).replace(/-p\d+$/, '')) || format.storedLabel(e);
  let n = 0;
  for (const e of corpus) {
    const refs = [e.id, ...e.obs.map(o => o.id)];
    for (const ref of refs) {
      const [cid] = ref.split(':'), o = e.obs.find(x => x.id === ref);
      const it = ref === cid ? { kind: 'resume', entry: e } : { kind: 'observation', entry: e, obs: o };
      assert.equal(format.relabel(format.itemText(it), labelOf), format.itemText(it, labelOf), 'détail ' + ref);
      n++;
    }
    assert.equal(format.relabel(format.timelineText(e, corpus), labelOf), format.timelineText(e, corpus, labelOf), 'chronologie ' + e.id);
  }
  assert.ok(n > 34);
  assert.ok([...reg.keys()].length >= 10);
  // nom inconnu ici : celui du service reste ; texte sans en-tête : inchangé
  const t = format.resumeText(corpus[0]);
  assert.equal(format.relabel(t, format.storedLabel), t);
  assert.equal(format.relabel('Session sans en-tête', labelOf), 'Session sans en-tête');
});

// S-04 : choix de la source (lib/memai/remote.js) contre un faux service central ; local = routes actuelles
function remoteRig({ active = true, formatOk = true, onServer = () => true, hidden = () => false } = {}) {
  const format = require('../lib/memai/format');
  const { createSource } = require('../lib/memai/remote');
  let ver = 1, t = 1e6;
  const calls = [], reports = [];
  const entries = new Map();
  const rig = {
    reply: null, // (method, path, body) → valeur ou erreur levée
    central: { active: () => rig.active, formatOk: () => rig.formatOk, onServer: (id, u) => rig.onServer(id, u),
      request: async (m, p, b) => { calls.push({ m, p, b }); return rig.reply(m, p, b); }, report: e => reports.push(e) },
    active, formatOk, onServer, calls, reports, entries,
    local: {
      search: async (q, o) => [...entries.values()].filter(e => (e.summary.title + ' ' + e.obs.map(x => x.title).join(' ')).includes(q)).slice(0, o.limit)
        .map(e => ({ id: e.id, kind: 'resume', title: e.summary.title, date: e.updated, machine: e.machine, project: e.project, ...format.labelFields(format.storedLabel(e)) })),
      item: ref => (entries.has(ref) ? 'local ' + ref : null),
      timeline: ref => (entries.has(ref) ? 'chrono locale ' + ref : null),
    },
    bump: () => ver++, tick: ms => { t += ms; },
  };
  rig.src = createSource({ central: rig.central, local: rig.local, hidden: id => hidden(id),
    get: id => entries.get(id), labelOf: e => (e.id === 'renommee-0001' ? { sessionName: 'Nom local', group: 'G' } : format.storedLabel(e)),
    version: () => ver, now: () => t, timeoutMs: 200 });
  return rig;
}
const rCard = (id, title, extra = {}) => ({ v: 1, id, updated: 5, project: 'p', machine: 'pc', summary: { title, request: 'r', state: 's', next: 'n' }, obs: [], ...extra });
const err = (status, extra = {}) => Object.assign(new Error('HTTP ' + status), { status, ...extra });

test('mémoire centrale : recherche, détail et chronologie par le serveur, termes dans le corps, noms complétés ici', async () => {
  const r = remoteRig();
  r.entries.set('renommee-0001', rCard('renommee-0001', 'Ici aussi'));
  r.reply = (m, p) => {
    if (p === '/memory/search') return [{ id: 'renommee-0001', kind: 'resume', title: 'Choix du port', date: 5, machine: 'pc', project: 'p', sessionName: 'Nom serveur' },
      { id: 'autre-000001:0', kind: 'observation', type: 'decision', title: 'Port 8790', date: 4, machine: 'pc', project: 'p' }];
    if (p.startsWith('/memory/items/')) return { text: '# T\nSession « Nom serveur » · pc · 2026-12-21 10:00 · id renommee-0001 · p' };
    if (p.startsWith('/memory/timeline/')) return { text: '# T\nSession pc · 2026-12-21 10:00 · id renommee-0001 · p' };
    throw err(500);
  };
  const hits = await r.src.search('port secret', { project: 'p', type: '', since: 0, limit: 10 });
  assert.deepEqual(r.calls[0], { m: 'POST', p: '/memory/search', b: { q: 'port secret', project: 'p', type: '', since: 0, limit: 10 } });
  assert.equal(hits[0].sessionName, 'Nom local', 'nom du registre de cette machine');
  assert.equal(hits[0].group, 'G');
  assert.equal(hits[1].id, 'autre-000001:0');
  assert.equal((await r.src.item('renommee-0001')).text, '# T\nSession « Nom local » (G) · pc · 2026-12-21 10:00 · id renommee-0001 · p');
  assert.equal((await r.src.timeline('renommee-0001')).text, '# T\nSession « Nom local » (G) · pc · 2026-12-21 10:00 · id renommee-0001 · p');
  assert.equal(r.calls[1].p, '/memory/items/renommee-0001');
  assert.equal(r.src.status().last, 'server');
  assert.equal(r.src.status().served, 3);
  assert.ok(r.calls.every(c => !c.p.includes('port')), 'termes jamais dans l’adresse');
});

test('mémoire centrale : fiches verrouillées filtrées des résultats du serveur, détail et chronologie refusés sans appel', async () => {
  const r = remoteRig({ hidden: id => String(id).startsWith('verrou') });
  r.reply = (m, p) => {
    if (p === '/memory/search') return [{ id: 'verrou-00001', kind: 'resume', title: 'x', date: 1 }, { id: 'verrou-00001-p2:1', kind: 'observation', type: 'fix', title: 'y', date: 1 }, { id: 'libre-000001', kind: 'resume', title: 'z', date: 1 }];
    if (p.startsWith('/memory/timeline/')) return { text: '# A\nSession pc · ? · id libre-000001 · p\n\n## Session précédente du dossier\n# B\nSession pc · ? · id verrou-00001 · p\nDemande : secret' };
    throw err(500);
  };
  assert.deepEqual((await r.src.search('x', { limit: 10 })).map(h => h.id), ['libre-000001']);
  const n = r.calls.length;
  assert.equal(await r.src.item('verrou-00001:0'), null);
  assert.equal(await r.src.timeline('verrou-00001-p2'), null);
  assert.equal(r.calls.length, n, 'rien demandé au serveur');
  const tl = (await r.src.timeline('libre-000001')).text;
  assert.doesNotMatch(tl, /secret|verrou/, 'session précédente verrouillée retirée de la chronologie');
});

test('mémoire centrale : repli sur la recherche locale (inactive, format, hors ligne, délai, 404, 409, 429, 503, forme), refroidissement', async t => {
  const alive = setInterval(() => { }, 1000); t.after(() => clearInterval(alive)); // le délai du module n'est pas retenu (unref) : dans l'app, le serveur garde Node en vie
  for (const [why, setup, reply] of [
    ['inactive', r => { r.active = false; }, null],
    ['format', r => { r.formatOk = false; }, null],
    ['hors ligne', null, () => { throw new Error('fetch failed'); }],
    ['délai', null, () => new Promise(() => { })],
    ['404', null, () => { throw err(404); }],
    ['409', null, () => { throw err(409); }],
    ['429', null, () => { throw err(429, { retryAfter: 600 }); }],
    ['503', null, () => { throw err(503); }],
    ['forme', null, () => ({ pas: 'une liste' })],
    ['forme (élément)', null, () => [{ id: 42 }]],
  ]) {
    const r = remoteRig();
    r.entries.set('locale-00001', rCard('locale-00001', 'Port local'));
    setup?.(r);
    r.reply = reply || (() => { throw new Error('jamais appelé'); });
    const t0 = Date.now();
    const hits = await r.src.search('Port', { limit: 10 });
    assert.ok(Date.now() - t0 < 1000, why + ' : réponse rapide');
    assert.deepEqual(hits.map(h => h.id), ['locale-00001'], why + ' : recherche locale');
    assert.equal(r.src.status().last, 'local', why);
    assert.equal((await r.src.item('locale-00001')).text, 'local locale-00001', why + ' : détail local');
    if (setup) { assert.equal(r.calls.length, 0, why + ' : serveur jamais appelé'); continue; }
    // refroidissement : plus aucun appel pendant 60 s (429 : retry-after borné à 60 s), puis nouvel essai
    const n = r.calls.length;
    assert.equal(n, 1, why + ' : un seul essai, puis refroidissement');
    await r.src.search('Port', { limit: 10 });
    r.tick(59e3);
    await r.src.search('Port', { limit: 10 });
    assert.equal(r.calls.length, n, why + ' : refroidissement');
    r.tick(2e3);
    await r.src.search('Port', { limit: 10 });
    assert.equal(r.calls.length, n + 1, why + ' : nouvel essai après 60 s');
    if (why === '409' || why === '404') assert.ok(r.reports.some(e => e.status === Number(why)), why + ' : signalé à la synchro');
  }
});

test('mémoire centrale : fiche pas encore sur le serveur (404 du détail, fiche plus récente ici) lue ici, sans refroidissement', async () => {
  const r = remoteRig({ onServer: id => id !== 'fraiche-0001' });
  r.entries.set('fraiche-0001', rCard('fraiche-0001', 'Fraîche'));
  r.entries.set('envoyee-0001', rCard('envoyee-0001', 'Envoyée'));
  r.reply = (m, p) => { if (p === '/memory/items/envoyee-0001') throw err(404); if (p === '/memory/search') return []; throw err(500); };
  assert.equal((await r.src.item('fraiche-0001')).text, 'local fraiche-0001');
  assert.equal(r.calls.length, 0, 'plus récente ici : pas demandée au serveur');
  assert.equal((await r.src.item('envoyee-0001')).text, 'local envoyee-0001', '404 : pas encore envoyée');
  await r.src.search('x', { limit: 10 });
  assert.equal(r.calls.at(-1).p, '/memory/search', '404 d’une fiche : pas de refroidissement');
});

test('mémoire centrale : fiches d’ici absentes du serveur fusionnées (rang réciproque), sans doublon', async () => {
  const r = remoteRig({ onServer: id => id !== 'refusee-0001' });
  r.entries.set('refusee-0001', rCard('refusee-0001', 'Port refusé 413'));
  r.entries.set('envoyee-0001', rCard('envoyee-0001', 'Port envoyé'));
  r.reply = () => [{ id: 'envoyee-0001', kind: 'resume', title: 'Port envoyé', date: 5 }, { id: 'distante-001', kind: 'resume', title: 'Port distant', date: 4 }];
  const ids = (await r.src.search('Port', { limit: 10 })).map(h => h.id);
  assert.deepEqual([...ids].sort(), ['distante-001', 'envoyee-0001', 'refusee-0001']);
  assert.equal(ids[0], 'envoyee-0001', 'premier du serveur devant');
  assert.equal(ids.length, new Set(ids).size);
  assert.deepEqual(r.src.status().lastFrom, { server: 2, local: 1 }, 'provenance des résultats (preuve de bout en bout)');
  assert.equal((await r.src.search('Port', { limit: 1 })).length, 1, 'limite respectée');
});

test('mémoire centrale : cache de 30 s vidé à chaque changement des fiches', async () => {
  const r = remoteRig();
  r.reply = () => [];
  await r.src.search('a', { limit: 10 });
  await r.src.search('a', { limit: 10 });
  assert.equal(r.calls.length, 1, 'cache');
  await r.src.search('b', { limit: 10 });
  assert.equal(r.calls.length, 2, 'autres termes');
  r.bump();
  await r.src.search('a', { limit: 10 });
  assert.equal(r.calls.length, 3, 'fiche changée : cache vidé');
  r.tick(31e3);
  await r.src.search('a', { limit: 10 });
  assert.equal(r.calls.length, 4, 'après 30 s');
  r.src.clear();
  await r.src.search('a', { limit: 10 });
  assert.equal(r.calls.length, 5, 'vidé à la demande');
});

test('mémoire centrale : index local par le sens repéré sur le disque (hasIndex), sans le construire', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const semantic = require('../lib/memai/semantic');
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-sem-'));
  try {
    const dir = path.join(DATA, 'memory', 'semantic');
    const s = semantic({ DATA, on: () => false, docs: () => [] });
    assert.equal(s.exists(), false);
    assert.equal(semantic.hasIndex(dir), false);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.json'), '{"d":256,"ids":[]}');
    assert.equal(s.exists(), false, 'index.bin manquant');
    fs.writeFileSync(path.join(dir, 'index.bin'), '');
    assert.equal(s.exists(), true);
    assert.equal(semantic.hasIndex(dir), true);
    s.stop();
  } finally { fs.rmSync(DATA, { recursive: true, force: true }); }
});

// Revue sécurité S-04, SEC-1 : en-têtes refaits en temps linéaire (texte du serveur non fiable), lignes longues
// laissées telles quelles, texte du serveur plafonné (200 Ko, sinon repli local)
test('mémoire centrale : relabel en temps linéaire sur un texte piégé, lignes de plus de 2000 caractères inchangées', () => {
  const format = require('../lib/memai/format');
  const lab = () => ({ sessionName: 'N', group: '' });
  const traps = [
    'Session « ' + ' » · '.repeat(30000), // une ligne (au-delà de 2000 caractères : inchangée)
    Array.from({ length: 100 }, () => 'Session « ' + ' » · '.repeat(398)).join('\n'), // 200 Ko de lignes juste sous la borne
    'Session « a » (' + 'x » (x'.repeat(30000),
    Array.from({ length: 300 }, () => 'Session ' + ' · id x'.repeat(280)).join('\n'),
  ];
  for (const [i, trap] of traps.entries()) {
    const t0 = process.hrtime.bigint();
    const out = format.relabel(trap, lab);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(ms < 50, `charge ${i} : ${ms.toFixed(1)} ms`);
    assert.equal(out, trap, 'aucun en-tête valide : inchangé');
  }
  const long = 'Session pc · ? · id abcdef-0001 · ' + 'p'.repeat(2000);
  assert.equal(format.relabel(long, lab), long, 'ligne trop longue : inchangée');
  // mêmes en-têtes qu'avant : nom, groupe, sans nom, nom piégé
  assert.equal(format.relabel('Session pc · ? · id abcdef-0001 · p', lab), 'Session « N » · pc · ? · id abcdef-0001 · p');
  assert.equal(format.relabel('Session « A » (G) · pc · ? · id abcdef-0001 — t · p', lab), 'Session « N » · pc · ? · id abcdef-0001 — t · p');
  assert.equal(format.relabel('Session « A » · pc · ? · id abcdef-0001', format.storedLabel), 'Session « A » · pc · ? · id abcdef-0001');
  assert.equal(format.relabel('Session « A » (G) · pc · ? · id abcdef-0001', format.storedLabel), 'Session « A » (G) · pc · ? · id abcdef-0001');
  assert.equal(format.relabel('Session « A » (x(y) · pc · ? · id abcdef-0001', format.storedLabel), 'Session « A » (x(y) · pc · ? · id abcdef-0001', 'groupe invalide : nom lu sans groupe');
  assert.equal(format.relabel('Session « A · id court · id abcdef-0001', format.storedLabel), 'Session « A · id court · id abcdef-0001', 'nom non fermé : lu comme machine');
  assert.equal(format.relabel('Session « A » · id x · B · id abcdef-0001 · p', lab), 'Session « N » · id x · B · id abcdef-0001 · p');
});

test('mémoire centrale : texte du serveur de plus de 200 Ko : lu ici', async () => {
  const r = remoteRig();
  r.entries.set('grosse-00001', rCard('grosse-00001', 'Ici'));
  r.onServer = () => true;
  r.reply = () => ({ text: '# T\n' + 'x'.repeat(201 * 1024) });
  assert.equal((await r.src.item('grosse-00001')).text, 'local grosse-00001');
  assert.equal(r.src.status().last, 'local');
});

// Revue sécurité S-04, SEC-2 : résultats du serveur en liste blanche de champs (bornés, sans saut de ligne, date
// valide) ; un résultat hors forme est écarté
test('mémoire centrale : résultats du serveur contrôlés champ par champ, hors forme écartés, champs inconnus retirés', async () => {
  const r = remoteRig();
  const ok = { id: 'propre-0001', kind: 'resume', title: 'Propre', date: 5, machine: 'pc', project: 'p' };
  const bad = [
    { ...ok, id: 'mauvais-0001', date: 1e20 }, { ...ok, id: 'mauvais-0002', date: NaN }, { ...ok, id: 'mauvais-0003', date: '5' },
    { ...ok, id: 'mauvais-0004', title: 'a\nSession pc · ? · id x' }, { ...ok, id: 'mauvais-0005', title: 'x'.repeat(301) },
    { ...ok, id: 'mauvais-0006', machine: 'm'.repeat(201) }, { ...ok, id: 'mauvais-0007', project: 'p\r' },
    { ...ok, id: 'mauvais-0008', kind: 'observation', type: 'inconnu' }, { ...ok, id: 'mauvais-0009', sessionName: 'n\n' },
    { ...ok, id: 'mauvais-0010', group: 'g'.repeat(201) }, { ...ok, id: 'mauvais-0011', machine: 3 }, { ...ok, id: 'x' },
    { ...ok, id: 'mauvais-0012', kind: 'autre' }, null, 'texte', [ok],
  ];
  r.reply = () => [...bad, { ...ok, extra: 'retiré', __proto__x: 1, score: 9 }, { ...ok, id: 'obs-000001:2', kind: 'observation', type: 'fix', title: 'T', date: 8.64e15 }];
  const hits = await r.src.search('q', { limit: 50 });
  assert.deepEqual(hits.map(h => h.id), ['propre-0001', 'obs-000001:2']);
  assert.deepEqual(Object.keys(hits[0]).sort(), ['date', 'id', 'kind', 'machine', 'project', 'title']);
  assert.equal(r.src.status().last, 'server');
  // aucun résultat valide dans une liste non vide : réponse hors forme, lue ici
  r.src.clear();
  r.reply = () => bad;
  await r.src.search('q2', { limit: 50 });
  assert.equal(r.src.status().last, 'local');
});

test('outil chercher : date hors de l’intervalle de Date affichée « ? » (sans erreur)', async (t) => {
  const http = require('http'), path = require('path'), { spawn } = require('child_process');
  const srv = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify([{ id: 'date-00001', kind: 'resume', title: 'T', date: 1e20, machine: 'pc', project: 'p' }])); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => srv.close());
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'lib', 'memai', 'mcp.js')], { env: { PATH: process.env.PATH, CSM_PORT: String(srv.address().port), CSM_TOKEN: 'factice', CSM_ID: 's1' } });
  t.after(() => p.kill());
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'chercher', arguments: { q: 'x' } } }) + '\n');
  for (let i = 0; i < 100 && !out.includes('\n'); i++) await new Promise(ok => setTimeout(ok, 50));
  const res = JSON.parse(out.split('\n')[0]).result;
  assert.ok(!res.isError, res.content[0].text);
  assert.match(res.content[0].text, /^pc · \? · session · p · id date-00001/);
});

// S-05 : les trois outils de la mémoire (chercher, details, chronologie) sont partagés avec le MCP distant du Worker
// (lib/memai/tools.js). Référence figée avant ce partage : schémas, adresse appelée et texte rendu restent identiques.
async function mcpRig(t, reply) {
  const http = require('http'), { spawn } = require('child_process'), urls = [];
  const srv = http.createServer((q, s) => { urls.push(q.url); s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(reply(q.url))); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  t.after(() => srv.close());
  const p = spawn(process.execPath, [require('path').join(__dirname, '..', 'lib', 'memai', 'mcp.js')], { env: { PATH: process.env.PATH, CSM_PORT: String(srv.address().port), CSM_TOKEN: 'factice', CSM_ID: 's1' } });
  t.after(() => p.kill());
  let out = '', rid = 0;
  p.stdout.on('data', d => { out += d; });
  const rpc = async (method, params) => {
    const id = ++rid;
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    for (let i = 0; i < 200; i++) {
      const m = out.split('\n').slice(0, -1).map(l => JSON.parse(l)).find(x => x.id === id);
      if (m) return m.result;
      await new Promise(ok => setTimeout(ok, 25));
    }
    throw new Error('mcp.js muet : ' + method);
  };
  return { rpc, urls };
}
const MCP_HITS = [
  { id: 'fiche-00001', kind: 'resume', title: 'Titre un', date: Date.UTC(2026, 0, 10), machine: 'pc', project: '{home}/p', sessionName: 'Front', group: 'Web' },
  { id: 'fiche-00001:0', kind: 'observation', type: 'fix', title: 'Titre deux', date: 0, machine: '', project: '', sessionName: 'Front' },
];
test('outils mémoire de mcp.js : schémas, adresse appelée et texte rendu figés', async (t) => {
  const r = await mcpRig(t, u => (u.includes('/search') ? (u.includes('vide') ? [] : MCP_HITS) : { text: 'texte de ' + u }));
  const { tools } = await r.rpc('tools/list');
  assert.deepEqual(tools.slice(0, 3).map(x => x.name), ['chercher', 'details', 'chronologie']);
  // title et annotations ajoutés en S-07 (vérifiés plus bas, test « outils mémoire partagés ») : tout le reste, à l'octet près, comme avant
  assert.ok(tools.slice(0, 3).every(x => Object.keys(x).join() === 'name,title,annotations,description,inputSchema'), 'rien d’autre ajouté');
  const frozen = tools.slice(0, 3).map(({ title: _title, annotations: _annotations, ...x }) => x);
  assert.equal(require('crypto').createHash('sha256').update(JSON.stringify(frozen)).digest('hex'), '54c6326895b67e54267c1160744131f443c8474b812ecba2d6af50c49688cea0');
  const call = async (name, a) => { const x = await r.rpc('tools/call', { name, arguments: a }); return x.isError ? 'ERREUR ' + x.content[0].text : x.content[0].text; };
  assert.equal(await call('chercher', { q: 'été & co', dossier: '{home}/p', type: 'fix', depuis: '2026-01-02', nombre: 5 }),
    '« Front » (Web) · pc · 2026-01-10 · session · {home}/p · id fiche-00001\n  Titre un\n« Front » · ? · ? · fix ·  · id fiche-00001:0\n  Titre deux');
  assert.equal(await call('chercher', { q: 'vide', depuis: 'pas une date' }), 'Rien trouvé.');
  assert.match(await call('details', { id: ' fiche-00001:0 ' }), /^texte de /);
  assert.match(await call('chronologie', { id: 'fiche-00001' }), /^texte de /);
  assert.equal(await call('details', { id: '../x' }), 'ERREUR identifiant invalide : ../x');
  assert.deepEqual(r.urls, ['/api/memory/ai/search?q=%C3%A9t%C3%A9+%26+co&project=%7Bhome%7D%2Fp&type=fix&since=' + Date.UTC(2026, 0, 2) + '&limit=5',
    '/api/memory/ai/search?q=vide&since=0', '/api/memory/ai/item/fiche-00001:0', '/api/memory/ai/timeline/fiche-00001']);
});

test('outils mémoire partagés (tools.js) : mêmes schémas et mêmes textes que mcp.js, entrées bornées en type', async (t) => {
  const T = require('../lib/memai/tools');
  const r = await mcpRig(t, () => MCP_HITS);
  assert.deepEqual((await r.rpc('tools/list')).tools.slice(0, 3), T.MEMORY_TOOLS);
  // annotations MCP (S-07) : sans readOnlyHint, ChatGPT traite l'outil comme une écriture
  for (const x of T.MEMORY_TOOLS) {
    assert.deepEqual(x.annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, x.name);
    assert.ok(typeof x.title === 'string' && x.title.length > 3, x.name);
  }
  assert.equal(T.hitsText(MCP_HITS), (await r.rpc('tools/call', { name: 'chercher', arguments: { q: 'x' } })).content[0].text);
  assert.equal(T.hitsText([]), 'Rien trouvé.');
  assert.deepEqual(T.searchBody({ q: 'a', dossier: 'd', type: 'fix', depuis: '2026-01-02', nombre: 5 }), { q: 'a', project: 'd', type: 'fix', since: Date.UTC(2026, 0, 2), limit: 5 });
  assert.deepEqual(T.searchBody({ q: 'a', depuis: 'x' }), { q: 'a', since: 0 });
  assert.deepEqual(T.searchBody(), { q: '' });
  // revue sécurité de S-05, SEC-4 : mauvais type refusé des deux côtés, par une erreur maîtrisée
  for (const [name, a] of [['chercher', { q: { toString: 1 } }], ['chercher', { q: 'x', nombre: {} }], ['details', { id: { toString: 1 } }], ['chronologie', { id: 5 }]]) {
    const bad = T.badArgs(name, a);
    assert.match(bad, /^argument invalide : (q|nombre|id)$/);
    const x = await r.rpc('tools/call', { name, arguments: a });
    assert.deepEqual([x.isError, x.content[0].text], [true, bad]);
  }
  assert.equal(T.badArgs('chercher', { q: 'x', dossier: null, nombre: 5 }), '');
  assert.ok(T.ID.test('fiche-00001:3')); assert.ok(!T.ID.test('../../etc')); assert.ok(!T.ID.test('fiche-00001:3\n'));
});

// Revue sécurité S-04, SEC-3 : session précédente verrouillée reconnue par la ligne d'en-tête de sa section (pas par
// le premier « · id » du texte, que le titre peut contenir)
test('mémoire centrale : session précédente verrouillée retirée d’après l’en-tête de sa section', async () => {
  const r = remoteRig({ hidden: id => String(id).startsWith('verrou') });
  const head = '# A\nSession pc · ? · id libre-000001 · p\n';
  const cases = [
    ['titre piégé', head + '\n## Session précédente du dossier\n# B · id libre-000001\nSession pc · ? · id verrou-00001 · p\nDemande : secret', false],
    ['nom piégé', head + '\n## Session précédente du dossier\n# B\nSession « x · id libre-000001 » · pc · ? · id verrou-00001 · p\nDemande : secret', false],
    ['sans en-tête', head + '\n## Session précédente du dossier\n# B\nDemande : secret', false],
    ['en-tête verrouillé plus loin', head + '\n## Session précédente du dossier\n# B\nSession pc · ? · id libre-000002 · p\nSession pc · ? · id verrou-00001 · p\nDemande : secret', false],
    ['libre', head + '\n## Session précédente du dossier\n# B\nSession pc · ? · id libre-000002 · p\nDemande : visible', true],
  ];
  for (const [why, text, kept] of cases) {
    r.src.clear();
    r.reply = () => ({ text });
    const tl = (await r.src.timeline('libre-000001')).text;
    if (kept) assert.match(tl, /Demande : visible/, why);
    else { assert.doesNotMatch(tl, /secret|verrou/, why); assert.ok(tl.startsWith(head.trimEnd()), why); }
  }
});

// Revue sécurité S-04, SEC-4 : le nom d'une session verrouillée ici n'est jamais complété (nom du texte ou rien)
test('mémoire centrale : nom d’une session verrouillée jamais complété par le registre d’ici', async () => {
  const r = remoteRig({ hidden: id => id === 'renommee-0001' });
  r.reply = () => ({ text: '# T\nSession pc · ? · id libre-000001 · p\n- Session « Ancien » · pc · ? · id renommee-0001\nSession « Ancien » · pc · ? · id renommee-0001 · x\nSession pc · ? · id renommee-0001 · y' });
  const text = (await r.src.item('libre-000001')).text;
  assert.doesNotMatch(text, /Nom local/);
  assert.match(text, /^Session « Ancien » · pc · \? · id renommee-0001 · x$/m);
  assert.match(text, /^Session pc · \? · id renommee-0001 · y$/m);
});

test('recherche mémoire : nombre donné en texte accepté, texte libre ou objet refusé', () => {
  const { badArgs, searchBody } = require('../lib/memai/tools');
  assert.equal(badArgs('chercher', { q: 'x', nombre: '5' }), '');
  assert.equal(searchBody({ q: 'x', nombre: '5' }).limit, 5);
  for (const nombre of ['cinq', '5; x', {}, [], NaN]) assert.match(badArgs('chercher', { q: 'x', nombre }), /nombre/);
});

// ---------------------------------------------------------------- recherche par mots : index tenu à jour fiche par fiche (S-06)
const rand = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
test('recherche par mots : ajouts, modifications, oublis et retraits rendent exactement les résultats de l’index refait en entier', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const storeLib = require('../lib/memai/store'), oracle = require('./tools/bm25-reference');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memai-bm25-')), r = rand(42), pick = l => l[Math.floor(r() * l.length)];
  const W = 'certificat certificats certifier certifiée renouvellement renouveler démarrage démarrages lent serveur serveurs synchro synchroniser session sessions fenêtre fenêtres token tokens API api_v2 lib/sync.js lib/sync.test.js sans pour dans tuntrust tuntrustapi tuntrustweb été 2026 3.128 déploiement déployer'.split(' ');
  const text = n => Array.from({ length: Math.floor(r() * n) }, () => pick(W)).join(' ');
  const NOW = Date.now(), card = id => ({ v: 1, id, updated: NOW - Math.floor(r() * 4e9), project: pick(['/a/b', '/a/c d', '']), machine: 'pc', ...(r() < 0.3 ? { sessionName: text(3) } : {}), summary: { title: text(5), request: text(12), state: text(20), next: text(6) },
    obs: Array.from({ length: Math.floor(r() * 6) }, (_, i) => ({ id: `${id}:${i}`, type: pick(['fix', 'decision']), title: text(5), body: text(25), keywords: [pick(W), pick(W)], files: [pick(W)], ...(r() < 0.5 ? { createdAt: NOW - Math.floor(r() * 4e9) } : {}) })) });
  const st = storeLib.open(dir), ids = Array.from({ length: 40 }, (_, i) => 'fiche-' + String(i).padStart(4, '0'));
  // même instant pour les deux recherches (le score baisse avec l'âge)
  const now = Date.now; Date.now = () => NOW;
  try {
    for (let step = 0; step < 300; step++) {
      const id = pick(ids), k = r();
      if (k < 0.8) st.save(card(id)); else if (k < 0.9) st.save({ v: 1, id, updated: NOW, forgotten: true }); else st.remove(id);
      const ref = oracle(st.list());
      for (const q of [pick(W), text(4), pick(W).slice(0, 4), pick(W).slice(0, 5) + ' ' + pick(W), 'sans pour', '', 'inconnu']) {
        const o = pick([{}, { limit: 3 }, { limit: 50 }, { type: 'fix' }, { type: 'resume' }, { project: '/a/b' }, { since: NOW - 2e9 }]);
        assert.deepEqual(st.search(q, o), ref.search(q, o), `étape ${step} « ${q} » ${JSON.stringify(o)}`);
      }
    }
  } finally { Date.now = now; }
  // relu du disque : mêmes résultats que l'ancien aussi
  assert.deepEqual(storeLib.open(dir).search('certificat serveur').map(h => h.id).sort(), st.search('certificat serveur').map(h => h.id).sort());
  fs.rmSync(dir, { recursive: true, force: true });
});
test('recherche par mots : une fiche écrite ne fait pas relire les autres', () => {
  const fs = require('fs'), os = require('os'), path = require('path'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memai-bm25-'));
  const st = require('../lib/memai/store').open(dir), card = (id, title) => ({ v: 1, id, updated: 1, summary: { title }, obs: [] });
  for (let i = 0; i < 50; i++) st.save(card('fiche-' + (1000 + i), 'Certificat ' + i));
  assert.equal(st.search('certificat', { limit: 50 }).length, 50);
  let reads = 0; // titre des autres fiches relu = index refait
  for (const e of st.live()) { const t = e.summary.title; Object.defineProperty(e.summary, 'request', { get() { reads++; return t; } }); }
  st.save(card('fiche-2000', 'Certificat neuf'));
  assert.equal(st.search('neuf')[0].id, 'fiche-2000');
  assert.equal(reads, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('recherche par mots : découpage rapide identique au découpage Unicode d’origine (accents, autres écritures, ponctuation, emoji)', () => {
  const { words, norm } = require('../lib/memai/bm25'), slow = q => norm(q).split(/[^\p{L}\p{N}_./-]+/u).filter(w => w.length > 1);
  const bits = ['été', 'L’API', 'œuvre', '克劳德 代码', 'Привет', '🙂ok', 'a—b', 'x…y', '«mot»', 'ﬁche', '½', '１２', 'İstanbul', 'K', 'src/lib_a-b.js', '\u00a0', '\ud800z', '—', '\n', '\t', '(a)', '[b]', 'C#', 'a\u0301b', 'ß', 'ａｂｃ', '٣٤', ' '];
  const r = rand(7);
  for (let i = 0; i < 3000; i++) { const s = Array.from({ length: 8 }, () => bits[Math.floor(r() * bits.length)]).join(r() < 0.5 ? ' ' : ''); assert.deepEqual(words(s), slow(s), JSON.stringify(s)); }
  for (const f of ['CHANGELOG.md', 'README.md']) { const s = require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8'); assert.deepEqual(words(s), slow(s)); }
});
