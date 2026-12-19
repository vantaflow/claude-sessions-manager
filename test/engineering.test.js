'use strict';
// Capacités d'ingénierie déclarées par les extensions (chantier p1b-extensions) : motifs de fichiers sûrs
// (lib/glob.js) et validation du bloc `engineering` d'un `.csm.json` (lib/extensions.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = name => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));

// ---------------------------------------------------------------- caractérisation (critère 1)
test('extension sans bloc engineering : résultat identique à celui d’avant le lot', () => {
  const { cleanExtension } = require('../lib/extensions');
  const o = {
    csm: 1, id: 'exemple-metier', name: 'Exemple métier', version: '2.1.0', description: 'd', author: 'a',
    secrets: [{ id: 'jeton', env: 'OUTIL_TOKEN', keychain: 'outil' }],
    sessionTypes: [{ id: 'revue', name: 'Revue', badge: 'R', color: '#112233', instructions: 'i', actions: [{ id: 'go', send: 's' }] }],
    templates: [{ id: 'tpl', type: 'revue' }],
    prompts: [{ id: 'pp', text: 'bonjour' }],
  };
  const e = cleanExtension(o);
  assert.deepEqual(e, {
    csm: 1, id: 'exemple-metier', name: 'Exemple métier', version: '2.1.0', description: 'd', author: 'a',
    templates: [{ id: 'tpl', name: 'tpl', description: '', cwd: '', model: '', mode: '', group: '', worktree: false, prompt: '', type: 'revue', input: null }],
    prompts: [{ id: 'pp', title: 'pp', text: 'bonjour', tags: '' }],
    sessionTypes: [{ id: 'revue', name: 'Revue', badge: 'R', color: '#112233', instructions: 'i',
      actions: [{ id: 'go', label: 'go', send: 's', confirm: false, primary: false }], input: null }],
    secrets: [{ id: 'jeton', name: 'jeton', description: '', url: '', env: 'OUTIL_TOKEN', keychain: 'outil', alsoEnv: [], alsoKeychain: [] }],
  });
  assert.deepEqual(Object.keys(e), ['csm', 'id', 'name', 'version', 'description', 'author', 'templates', 'prompts', 'sessionTypes', 'secrets']);
  // second paramètre facultatif : sans bloc, aucune clé ajoutée
  assert.deepEqual(cleanExtension(o, { plugin: true }), e);
});

// ---------------------------------------------------------------- motifs (lib/glob.js)
test('motifs : normalisation et refus', () => {
  const { cleanGlob } = require('../lib/glob');
  const ok = {
    'src/**/*.js': 'src/**/*.js', 'src\\api\\*.cs': 'src/api/*.cs', 'src//a': 'src/a', './src/a': 'src/a',
    'src/./a': 'src/a', 'src/': 'src/**', 'a/**/**/b': 'a/**/b', '**/**': '**', '*.sql': '*.sql', '.github/**': '.github/**',
  };
  for (const [p, n] of Object.entries(ok)) assert.equal(cleanGlob(p), n, p);
  const bad = ['', 'x'.repeat(201), 'a\u0001b', 'a\nb', 'a[bc]', '{a,b}', 'a}', '!src/**', '/etc/*', '\\x\\y', '~/x', 'C:/x', 'c:x',
    '../x', 'a/../b', 'a/..', '.', './', 42, null, undefined, ['a']];
  for (const p of bad) assert.throws(() => cleanGlob(p), /motif/, JSON.stringify(p));
  assert.equal(cleanGlob('x'.repeat(200)), 'x'.repeat(200), '200 caractères acceptés');
});

test('motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse)', () => {
  const { matchGlob, compileGlob, normPath } = require('../lib/glob');
  const yes = [
    ['*.js', 'a.js'], ['*.js', '.js'], ['*', '.env'], ['.*', '.env'], ['src/*.js', 'src/.hidden.js'],
    ['src/**', 'src'], ['src/**', 'src/a/b/c.txt'], ['src/**', 'src/.git/x'], ['a/**/b', 'a/b'], ['a/**/b', 'a/x/y/b'],
    ['**/*.sql', 'x.sql'], ['**/*.sql', 'db/proc/x.sql'], ['**', 'n/importe/quoi'], ['?.md', 'a.md'], ['?.md', 'é.md'],
    ['?.md', '😀.md'], ['a**b', 'axyzb'], ['src/*/x', 'src/y/x'], ['src/**/*.js', 'src\\api\\v1\\a.js'],
    ['db/*.sql', './db/x.sql'], ['db/*.sql', 'db//x.sql'], ['a/b', 'a/b/'],
  ];
  for (const [p, f] of yes) assert.equal(matchGlob(p, f), true, `${p} ~ ${f}`);
  const no = [
    ['*.js', 'src/a.js'], ['src/*.js', 'src/a/b.js'], ['?.md', 'ab.md'], ['?.md', '.md'], ['a**b', 'a/b'], ['a/**/b', 'a/bb'],
    ['src/**', 'srcx/a'], ['src/**', 'other/src/a'], ['*.JS', 'a.js'], ['src/*.js', 'SRC/a.js'], ['a/b', 'a/b/c'],
    ['**/x', '../x'], ['*', 'a/../b'], ['*', ''], ['*', 'x'.repeat(4097)], ['*', 42], ['*', null], ['x', '/x'], ['x', 'C:\\x'],
  ];
  for (const [p, f] of no) assert.equal(matchGlob(p, f), false, `${p} !~ ${JSON.stringify(f).slice(0, 40)}`);
  // forme compilée réutilisable, sans expression régulière construite depuis le motif
  const c = compileGlob('src/**/*.js');
  assert.equal(c.source, 'src/**/*.js');
  assert.equal(matchGlob(c, 'src/a.js'), true);
  assert.ok(!Object.values(c).some(v => v instanceof RegExp));
  assert.equal(normPath('a\\b//./c/'), 'a/b/c');
  assert.equal(normPath('a/../b'), null);
  assert.equal(matchGlob('../x', 'x'), false, 'motif refusé : faux, sans exception');
});

test('motifs : motifs pathologiques sur chemin long en moins de 50 ms', () => {
  const { matchGlob, compileGlob } = require('../lib/glob');
  const longSeg = 'a'.repeat(4000);
  const deep = 'a/'.repeat(2047) + 'a'; // 4095 caractères, 2048 segments
  const cases = [
    ['*a'.repeat(99) + '*b', longSeg],
    ['?*'.repeat(99) + 'b', longSeg],
    ['**/a/'.repeat(39) + 'b', deep],
    ['**/*a*a*a*a*a*a*a*a*b', deep],
    ['a/**/a/**/a/**/a/**/a/**/a/**/a/**/a/**/*b', deep],
  ];
  for (const [p, f] of cases) {
    assert.ok(p.length <= 200, 'motif borné');
    const c = compileGlob(p);
    matchGlob(c, f); // premier passage (JIT)
    const t0 = process.hrtime.bigint();
    const r = matchGlob(c, f);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(r, false);
    assert.ok(ms < 50, `${p.slice(0, 30)}… : ${ms.toFixed(1)} ms`);
  }
});

// ---------------------------------------------------------------- bloc engineering (critères 2 et 3)
const cap = (o = {}) => ({ id: 'audit-sql', kind: 'audit', agent: 'exemple-metier:auditeur-sql', phase: ['story', 'chantier'], ...o });

test('bloc engineering valide : capacités normalisées et bornées', () => {
  const { cleanEngineering } = require('../lib/extensions');
  const b = cleanEngineering({
    api: { engineering: 1 },
    capabilities: [
      cap({
        when: { sensitive: ['Sécurité', 'transactions'], files: ['db\\procs\\', '**/*.sql'], keywords: ['  procédure\u0000 stockée  ', 'SQL'] },
        requires: { env: ['OUTIL_TOKEN'], mcp: ['exemple.serveur-1'], commands: ['sqlcmd', 'g++'] },
        output: 'rapport', description: 'Relit\u0007 les\u202e procédures\n\n  stockées.', confidential: false, inconnu: 'ignoré',
      }),
      { id: 'expert', kind: 'knowledge', agent: 'expert-existant', phase: 'cadrer', confidential: false },
    ],
  }, { plugin: 'exemple-metier' });
  assert.deepEqual(b, {
    api: { engineering: 1 },
    capabilities: [
      { id: 'audit-sql', kind: 'audit', agent: 'exemple-metier:auditeur-sql', phase: ['story', 'chantier'],
        when: { sensitive: ['securite', 'transactions'], files: ['db/procs/**', '**/*.sql'], keywords: ['procédure stockée', 'SQL'] },
        requires: { env: ['OUTIL_TOKEN'], mcp: ['exemple.serveur-1'], commands: ['sqlcmd', 'g++'] },
        output: 'rapport', description: 'Relit les procédures stockées.', confidential: false },
      { id: 'expert', kind: 'knowledge', agent: 'expert-existant', phase: ['cadrer'],
        when: { sensitive: [], files: [], keywords: [] }, requires: { env: [], mcp: [], commands: [] },
        output: 'constats', description: '', confidential: false },
    ],
  });
  // api absent → 1 ; liste vide acceptée
  assert.deepEqual(cleanEngineering({ capabilities: [] }), { api: { engineering: 1 }, capabilities: [] });
  // tous les kinds et toutes les phases
  for (const kind of ['plan', 'gate', 'audit', 'e2e', 'verify', 'knowledge'])
    assert.equal(cleanEngineering({ capabilities: [cap({ kind, phase: ['cadrer', 'story', 'chantier', 'final'] })] }).capabilities[0].kind, kind);
  // bornes : 30 capacités, 20 motifs, 20 mots-clés de 60, description de 600 (points de code)
  const many = Array.from({ length: 40 }, (_, i) => cap({ id: 'cap-' + i }));
  assert.equal(cleanEngineering({ capabilities: many }).capabilities.length, 30);
  const big = cleanEngineering({ capabilities: [cap({
    when: { files: Array.from({ length: 25 }, (_, i) => `d${i}/**`), keywords: Array.from({ length: 25 }, () => 'm'.repeat(80)) },
    requires: { env: Array.from({ length: 12 }, (_, i) => 'OUTIL_' + 'ABCDEFGHIJKL'[i]), mcp: Array(12).fill('m'), commands: Array(12).fill('c') },
    description: '😀'.repeat(700),
  })] }).capabilities[0];
  assert.equal(big.when.files.length, 20);
  assert.equal(big.when.keywords.length, 20);
  assert.equal(big.when.keywords[0].length, 60);
  assert.equal(big.requires.env.length, 10); assert.equal(big.requires.mcp.length, 10); assert.equal(big.requires.commands.length, 10);
  assert.equal(Array.from(big.description).length, 600);
  assert.ok(!/[\uD800-\uDBFF]$/.test(big.description), 'pas de demi-paire');
});

test('bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré', () => {
  const { cleanEngineering, cleanExtension } = require('../lib/extensions');
  const one = (o, opts) => cleanEngineering({ capabilities: [cap({ agent: 'auditeur-sql', ...o })] }, opts).capabilities[0].confidential;
  assert.equal(one({}, { plugin: true }), true);
  assert.equal(one({}, { plugin: 'exemple-metier' }), true);
  assert.equal(one({}, { plugin: false }), false);
  assert.equal(one({}, { plugin: '' }), false);
  assert.equal(one({}), false);
  assert.equal(one({ confidential: false }, { plugin: 'exemple-metier' }), false);
  assert.equal(one({ confidential: true }), true);
  const ext = { csm: 1, id: 'exemple-metier', engineering: { capabilities: [cap({ agent: 'auditeur-sql' })] } };
  assert.equal(cleanExtension(ext, { plugin: true }).engineering.capabilities[0].confidential, true);
  assert.equal(cleanExtension(ext).engineering.capabilities[0].confidential, false);
});

test('SEC-1 : agent d’un plugin → capacité confidentielle, sauf extension de ce même plugin qui déclare false', () => {
  const { cleanEngineering } = require('../lib/extensions');
  const one = (agent, confidential, opts) => cleanEngineering({ capabilities: [cap({ agent, confidential })] }, opts).capabilities[0].confidential;
  assert.equal(one('autre-plugin:x', false), true, 'importée : agent d’un plugin forcé confidentiel');
  assert.equal(one('autre-plugin:x', false, { plugin: '' }), true);
  assert.equal(one('autre-plugin:x', undefined), true);
  assert.equal(one('p:x', false, { plugin: 'p' }), false, 'plugin p, agent p:x, false déclaré');
  assert.equal(one('p:x', undefined, { plugin: 'p' }), true, 'plugin p, agent p:x : vrai par défaut');
  assert.equal(one('q:x', false, { plugin: 'p' }), true, 'plugin p, agent q:x : forcé');
  assert.equal(one('p:x', false, { plugin: true }), true, 'plugin sans nom connu : forcé');
  assert.equal(one('x', false, { plugin: 'p' }), false, 'agent sans préfixe : déclaration gardée');
});

test('SEC-2 : description et mots-clés sans caractères invisibles (format, privés, non attribués, sélecteurs)', () => {
  const { cleanEngineering } = require('../lib/extensions');
  const tags = Array.from('ignore', ch => String.fromCodePoint(0xE0000 + ch.codePointAt(0))).join('');
  const c = cleanEngineering({ capabilities: [cap({
    description: `a${tags}b\u200bc\u200dd\u2060e\u2064f\ufeffg\ue000h\u{F0000}i\ufe0fj\u{E0100}k\u0378l\u202em`,
    when: { keywords: ['mot\u200bclé', '\ufeff\u200b'.repeat(2) + 'x'] },
  })] }).capabilities[0];
  assert.equal(c.description, 'a b c d e f g h i j k l m');
  assert.deepEqual(c.when.keywords, ['mot clé', 'x']);
  assert.throws(() => cleanEngineering({ capabilities: [cap({ when: { keywords: ['\u200b\ufeff\u{E0041}'] } })] }), /mot-clé/);
  // emoji et lettres accentuées gardés
  assert.equal(cleanEngineering({ capabilities: [cap({ description: 'Sécurité 😀 é' })] }).capabilities[0].description, 'Sécurité 😀 é');
});

test('SEC-3 : id et variables de types stricts', () => {
  const { cleanEngineering } = require('../lib/extensions');
  assert.throws(() => cleanEngineering({ capabilities: [cap({ id: 12 })] }), /capacité 1 : id invalide/);
  assert.throws(() => cleanEngineering({ capabilities: [cap({ id: ['ab'] })] }), /capacité 1 : id invalide/);
  assert.throws(() => cleanEngineering({ capabilities: [cap({ id: '12' }), cap({ id: '12' })] }), /capacité 2 \(12\) : id en double/);
  assert.throws(() => cleanEngineering({ capabilities: [cap({ requires: { env: [['OUTIL_TOKEN']] } })] }), /requires\.env/);
  assert.throws(() => cleanEngineering({ capabilities: [cap({ requires: { env: [{ toString: () => 'OUTIL_TOKEN' }] } })] }), /requires\.env/);
});

test('SEC-4 : message d’erreur du bloc nettoyé et borné', () => {
  const { cleanExtension } = require('../lib/extensions');
  const e = cleanExtension({ csm: 1, id: 'exemple-metier', engineering: { capabilities: [cap({ when: { files: ['../\u202e' + '😀'.repeat(80)] } })] } });
  assert.match(e.engineeringError, /^bloc engineering ignoré : capacité 1 \(audit-sql\) : files : motif/);
  assert.ok(!/[\u202e\p{Cf}\p{Cs}\p{Cc}]/u.test(e.engineeringError), 'ni bidi, ni demi-paire, ni contrôle');
  assert.ok(Array.from(e.engineeringError).length <= 300);
  const long = cleanExtension({ csm: 1, id: 'exemple-metier', engineering: { capabilities: [cap({ kind: 'k'.repeat(500) })] } });
  assert.ok(Array.from(long.engineeringError).length <= 300);
});

test('export .csmx et synchro : listSyncExtensions / plain ne contiennent jamais engineering', () => {
  const data = tmp('csm-eng-sync-'), conf = tmp('csm-eng-sync-conf-'); // aucun plugin installé
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = conf;
  try {
    const ctx = { route: () => { }, json: () => { }, readBody: async () => ({}), sessions: new Map(), broadcast: () => { }, DATA: data, on: () => { } };
    require('../lib/extensions')(ctx);
    const dir = path.join(data, 'extensions');
    fs.writeFileSync(path.join(dir, 'avec-bloc.csm.json'), JSON.stringify({ csm: 1, id: 'avec-bloc', engineering: { capabilities: [cap({ agent: 'x' })] } }));
    fs.writeFileSync(path.join(dir, 'bloc-bad.csm.json'), JSON.stringify({ csm: 1, id: 'bloc-bad', engineering: { api: { engineering: 9 }, capabilities: [] } }));
    const loaded = ctx.enabledExtensions();
    assert.ok(loaded.find(e => e.id === 'avec-bloc').engineering, 'bloc chargé localement');
    assert.ok(loaded.find(e => e.id === 'bloc-bad').engineeringError);
    const list = ctx.listSyncExtensions();
    assert.equal(list.length, 2);
    for (const e of list) {
      // l'export .csmx (lib/transfer.js) écrit e.ext tel quel pour les importées : clés fixées
      assert.deepEqual(Object.keys(e.ext), ['csm', 'id', 'name', 'version', 'description', 'author', 'templates', 'prompts', 'sessionTypes', 'secrets'], e.id);
      assert.ok(!JSON.stringify(e).includes('engineering'), e.id);
    }
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev;
    for (const d of [data, conf]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError', () => {
  const { cleanEngineering, cleanExtension } = require('../lib/extensions');
  const bad = [
    [{ capabilities: [cap(), cap({ id: 'autre', kind: 'review' })] }, /capacité 2 \(autre\) : kind inconnu « review »/],
    [{ capabilities: [cap({ agent: 'Mauvais Agent' })] }, /capacité 1 \(audit-sql\) : agent/],
    [{ capabilities: [cap({ agent: 'a:b:c' })] }, /agent/],
    [{ capabilities: [cap({ agent: 'x'.repeat(41) + ':a' })] }, /agent/],
    [{ api: { engineering: 2 }, capabilities: [] }, /api\.engineering 2 non pris en charge \(1 attendu\)/],
    [{ api: { engineering: 0 }, capabilities: [] }, /api\.engineering/],
    [{ api: { engineering: '1' }, capabilities: [] }, /api\.engineering/],
    [{ api: { engineering: 1.5 }, capabilities: [] }, /api\.engineering/],
    [{ capabilities: [cap({ requires: { env: ['NODE_OPTIONS'] } })] }, /variable « NODE_OPTIONS »/],
    [{ capabilities: [cap({ requires: { env: ['PATH'] } })] }, /PATH/],
    [{ capabilities: [cap({ requires: { mcp: ['a b'] } })] }, /mcp/],
    [{ capabilities: [cap({ requires: { commands: ['rm -rf'] } })] }, /commande/],
    [{ capabilities: [cap({ id: 'X' })] }, /capacité 1 \(X\) : id invalide/],
    [{ capabilities: [cap(), cap()] }, /en double/],
    [{ capabilities: [cap({ phase: [] })] }, /phase/],
    [{ capabilities: [cap({ phase: ['story', 'story'] })] }, /phase/],
    [{ capabilities: [cap({ phase: ['livrer'] })] }, /phase/],
    [{ capabilities: [cap({ phase: undefined })] }, /phase/],
    [{ capabilities: [cap({ output: 'html' })] }, /output/],
    [{ capabilities: [cap({ when: { files: ['../secret'] } })] }, /motif/],
    [{ capabilities: [cap({ when: { files: 'src/**' } })] }, /files/],
    [{ capabilities: [cap({ when: { sensitive: ['paiement'] } })] }, /sensible|sensitive/],
    [{ capabilities: [cap({ when: { keywords: ['  \u0000 '] } })] }, /mot-clé|keywords/],
    [{ capabilities: [cap({ confidential: 'oui' })] }, /confidential/],
    [{ capabilities: [cap({ when: 'x' })] }, /when/],
    [{ capabilities: ['x'] }, /capacité 1/],
    [{ capabilities: {} }, /capabilities/],
    [{}, /capabilities/],
    ['x', /bloc/], [[], /bloc/], [null, /bloc/],
  ];
  for (const [b, re] of bad) assert.throws(() => cleanEngineering(b), re, JSON.stringify(b).slice(0, 80));
  // chargement : le reste de l'extension est gardé
  const o = { csm: 1, id: 'exemple-metier', prompts: [{ id: 'pp', text: 'bonjour' }], engineering: { api: { engineering: 2 }, capabilities: [] } };
  const e = cleanExtension(o);
  assert.equal(e.engineering, undefined);
  assert.equal(e.engineeringError, 'bloc engineering ignoré : api.engineering 2 non pris en charge (1 attendu)');
  assert.deepEqual(e.prompts.map(p => p.id), ['pp']);
  assert.equal(e.id, 'exemple-metier');
  // engineering: null → bloc présent mais invalide
  assert.match(cleanExtension({ csm: 1, id: 'exemple-metier', engineering: null }).engineeringError, /bloc/);
});

// ---------------------------------------------------------------- branchements (all / install / putExtension / pub)
test('extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc', async () => {
  const data = tmp('csm-eng-data-'), conf = tmp('csm-eng-conf-'), inst = tmp('csm-eng-plugin-');
  const prev = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = conf;
  try {
    fs.mkdirSync(path.join(conf, 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(conf, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'exemple-metier@local': [{ installPath: inst }] } }));
    fs.mkdirSync(path.join(inst, 'csm'));
    fs.writeFileSync(path.join(inst, 'csm', 'plugin-ext.csm.json'), JSON.stringify({ csm: 1, id: 'plugin-ext', engineering: { capabilities: [cap()] } }));
    fs.writeFileSync(path.join(inst, 'csm', 'plugin-own.csm.json'), JSON.stringify({ csm: 1, id: 'plugin-own', engineering: { capabilities: [cap({ confidential: false })] } }));
    fs.writeFileSync(path.join(inst, 'csm', 'plugin-bad.csm.json'), JSON.stringify({ csm: 1, id: 'plugin-bad', prompts: [{ id: 'pp', text: 'x' }], engineering: { capabilities: [cap({ kind: 'review' })] } }));
    const routes = [];
    let body = {};
    const ctx = { route: (method, re, fn) => routes.push({ method, re, fn }), json: (res, code, v) => { res.code = code; res.body = v; },
      readBody: async () => body, sessions: new Map(), broadcast: () => { }, DATA: data, on: () => { } };
    require('../lib/extensions')(ctx);
    const call = async (method, url, b) => {
      body = b || {};
      const r = routes.find(x => x.method === method && x.re.test(url));
      const res = {};
      await r.fn({ req: {}, res, m: url.match(r.re) });
      return res;
    };
    // import d'une extension avec un bloc valide, et d'une autre avec un bloc invalide
    let r = await call('POST', '/api/extensions', { content: JSON.stringify({ csm: 1, id: 'importee', engineering: { capabilities: [cap({ agent: 'auditeur-sql' }), cap({ id: 'privee', confidential: false })] } }) });
    assert.equal(r.code, 200);
    r = await call('POST', '/api/extensions', { content: JSON.stringify({ csm: 1, id: 'importee-bad', prompts: [{ id: 'pp', text: 'x' }], engineering: { api: { engineering: 2 }, capabilities: [] } }) });
    assert.equal(r.code, 200, 'le reste de l’extension est importé');
    for (const f of ['importee', 'importee-bad']) {
      const saved = JSON.parse(fs.readFileSync(path.join(data, 'extensions', f + '.csm.json'), 'utf8'));
      assert.ok(!('engineeringError' in saved), 'fichier écrit sans engineeringError');
    }
    const list = ctx.enabledExtensions();
    const by = id => list.find(e => e.id === id);
    assert.equal(by('importee').engineering.capabilities[0].confidential, false, 'importée : non confidentielle par défaut');
    assert.equal(by('importee').engineering.capabilities[1].confidential, true, 'importée : agent d’un plugin forcé confidentiel');
    assert.equal(by('plugin-ext').engineering.capabilities[0].confidential, true, 'plugin : confidentielle par défaut');
    assert.equal(by('plugin-own').engineering.capabilities[0].confidential, false, 'plugin propriétaire de l’agent : false déclaré gardé');
    assert.match(by('plugin-bad').engineeringError, /capacité 1 \(audit-sql\) : kind inconnu « review »/);
    assert.deepEqual(by('plugin-bad').prompts.map(p => p.id), ['pp']);
    // liste publique : engineeringError seulement s'il existe
    const pub = (await call('GET', '/api/extensions')).body;
    assert.match(pub.find(e => e.id === 'plugin-bad').engineeringError, /kind inconnu/);
    assert.ok(!('engineeringError' in pub.find(e => e.id === 'plugin-ext')));
    assert.ok(!('engineeringError' in pub.find(e => e.id === 'importee')));
    // synchro : le bloc ne voyage pas (keys/plain inchangés)
    for (const e of ctx.listSyncExtensions()) assert.ok(!('engineering' in e.ext) && !('engineeringError' in e.ext), e.id);
    // putExtension : écrit sans engineeringError ; même contenu → gardée telle quelle
    ctx.putExtension({ csm: 1, id: 'recue', engineering: { capabilities: [cap({ kind: 'review' })] } }, true, 'autre');
    const saved = JSON.parse(fs.readFileSync(path.join(data, 'extensions', 'recue.csm.json'), 'utf8'));
    assert.ok(!('engineeringError' in saved) && !('engineering' in saved));
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev;
    for (const d of [data, conf, inst]) fs.rmSync(d, { recursive: true, force: true });
  }
});
