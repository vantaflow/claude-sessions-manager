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

// ================================================================ S-02 : découverte des capacités et prérequis
// Environnement isolé : CLAUDE_CONFIG_DIR, DATA et coffre temporaires, restaurés après chaque test.
function isolated(fn) {
  return async () => {
    const conf = tmp('csm-cap-conf-'), data = tmp('csm-cap-data-');
    const prev = { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CSM_SECRETS_FILE_ONLY: process.env.CSM_SECRETS_FILE_ONLY };
    process.env.CLAUDE_CONFIG_DIR = conf; process.env.CSM_SECRETS_FILE_ONLY = '1';
    try { await fn({ conf, data }); } finally {
      for (const [k, v] of Object.entries(prev)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      for (const d of [conf, data]) fs.rmSync(d, { recursive: true, force: true });
    }
  };
}
const extCtx = data => {
  const ctx = { route: () => { }, json: () => { }, readBody: async () => ({}), sessions: new Map(), broadcast: () => { }, DATA: data, on: () => { }, getSettings: () => ({}) };
  require('../lib/extensions')(ctx);
  return ctx;
};
// plugin installé (et activé par défaut) : installPath, nom, extensions csm/, agents/, .mcp.json
function installPlugin(conf, name, { exts = [], agents = [], mcp = null, manifestMcp = null } = {}) {
  const root = tmp('csm-cap-plugin-');
  fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify(manifestMcp ? { name, mcpServers: manifestMcp } : { name }));
  if (exts.length) fs.mkdirSync(path.join(root, 'csm'));
  for (const e of exts) fs.writeFileSync(path.join(root, 'csm', e.id + '.csm.json'), JSON.stringify(e));
  if (agents.length) fs.mkdirSync(path.join(root, 'agents'));
  for (const a of agents) fs.writeFileSync(path.join(root, 'agents', a + '.md'), `---\nname: ${a}\ndescription: d\n---\n`);
  if (mcp) fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify(mcp));
  const f = path.join(conf, 'plugins', 'installed_plugins.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  let inst = { plugins: {} }; try { inst = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { }
  inst.plugins[name + '@local'] = [{ installPath: root }];
  fs.writeFileSync(f, JSON.stringify(inst));
  return root;
}
const disablePlugin = (conf, name) => {
  const f = path.join(conf, 'settings.json');
  let s = {}; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { }
  s.enabledPlugins = { ...s.enabledPlugins, [name + '@local']: false };
  fs.writeFileSync(f, JSON.stringify(s));
};

// ---------------------------------------------------------------- tâche 0 : caractérisation du masquage par id
test('S-02 caractérisation : une importée prime sur l’extension de plugin de même id (comportement existant)', isolated(({ conf, data }) => {
  installPlugin(conf, 'exemple-metier', { exts: [{ csm: 1, id: 'meme-id', name: 'du plugin' }, { csm: 1, id: 'seule', name: 'seule' }] });
  const ctx = extCtx(data);
  fs.writeFileSync(path.join(data, 'extensions', 'meme-id.csm.json'), JSON.stringify({ csm: 1, id: 'meme-id', name: 'importée' }));
  const list = ctx.enabledExtensions();
  assert.deepEqual(list.map(e => [e.id, e.kind, e.name]), [['meme-id', 'imported', 'importée'], ['seule', 'plugin', 'seule']]);
}));

// ---------------------------------------------------------------- tâche 1 : masquage rendu visible
test('S-02 masquage : shadows sur l’importée qui masque, maskedPluginExtensions() même importée désactivée', isolated(({ conf, data }) => {
  installPlugin(conf, 'exemple-metier', { exts: [{ csm: 1, id: 'meme-id' }, { csm: 1, id: 'seule' }] });
  const ctx = extCtx(data);
  fs.writeFileSync(path.join(data, 'extensions', 'meme-id.csm.json'), JSON.stringify({ csm: 1, id: 'meme-id' }));
  assert.deepEqual(ctx.enabledExtensions().find(e => e.id === 'meme-id').shadows, ['exemple-metier']);
  assert.equal(ctx.enabledExtensions().find(e => e.id === 'seule').shadows, undefined);
  assert.deepEqual(ctx.maskedPluginExtensions(), [{ id: 'meme-id', by: 'importée', plugin: 'exemple-metier' }]);
  // importée désactivée : le masquage reste (comportement existant), toujours signalé
  const st = path.join(data, 'extensions-state.json');
  fs.writeFileSync(st, JSON.stringify({ disabled: { 'meme-id': true } }));
  const ctx2 = extCtx(data);
  assert.ok(!ctx2.enabledExtensions().some(e => e.id === 'meme-id'));
  assert.deepEqual(ctx2.maskedPluginExtensions(), [{ id: 'meme-id', by: 'importée', plugin: 'exemple-metier' }]);
  // la synchro et la liste publique ne changent pas
  for (const e of ctx2.listSyncExtensions()) assert.ok(!('shadows' in e.ext));
}));

// ---------------------------------------------------------------- tâche 2 : déclencheurs
test('S-02 déclencheurs : normWords sans casse ni accents, mots entiers', () => {
  const { normWords } = require('../lib/engineering');
  assert.deepEqual(normWords('Procédure  STOCKÉE, (sql)!'), ['procedure', 'stockee', 'sql']);
  assert.deepEqual(normWords('v2.1 café-crème'), ['v2', '1', 'cafe', 'creme']);
  assert.deepEqual(normWords('—— !!'), []);
  assert.deepEqual(normWords(42), ['42']);
});

test('S-02 déclencheurs : table (phase, fichiers, sensibilité, mots-clés, q tronqué)', () => {
  const { triggerOf, normRequest } = require('../lib/engineering');
  const { cleanEngineering } = require('../lib/extensions');
  const mk = when => cleanEngineering({ capabilities: [cap({ phase: ['story', 'chantier'], when })] }).capabilities[0];
  const none = mk(undefined);
  const files = mk({ files: ['db/**/*.sql'] });
  const sens = mk({ sensitive: ['securite'] });
  const kw = mk({ keywords: ['procédure stockée', 'SQL'] });
  const all3 = mk({ files: ['db/**/*.sql'], sensitive: ['transactions'], keywords: ['paiement'] });
  const rows = [
    // [capacité, requête, applicable, cas]
    [none, { phase: 'story' }, true, 'aucun déclencheur : phase seule'],
    [none, { phase: 'cadrer' }, false, 'phase non couverte'],
    [none, { phase: 'livrer' }, false, 'phase inconnue'],
    [none, {}, false, 'sans phase'],
    [files, { phase: 'story', files: ['db\\procs\\x.sql'] }, true, 'glob, chemin Windows'],
    [files, { phase: 'story', files: ['src/a.js'] }, false, 'glob sans correspondance'],
    [files, { phase: 'story' }, false, 'glob sans fichiers'],
    [files, { phase: 'story', files: ['../db/x.sql', '/db/x.sql'] }, false, 'chemins refusés'],
    [files, { phase: 'story', files: 'db/x.sql' }, true, 'fichier seul en texte'],
    [sens, { phase: 'story', sensitive: ['Sécurité'] }, true, 'sensibilité normalisée'],
    [sens, { phase: 'story', sensitive: 'securite,transactions' }, true, 'sensibilité en liste texte'],
    [sens, { phase: 'story', sensitive: ['transactions', 'inconnue'] }, false, 'autre sensibilité'],
    [kw, { phase: 'story', q: 'Revoir la PROCÉDURE stockée du lot' }, true, 'mot-clé multi-mots sans casse ni accents'],
    [kw, { phase: 'story', q: 'procédure ; stockée' }, true, 'ponctuation entre les mots'],
    [kw, { phase: 'story', q: 'procédures stockées' }, false, 'mot entier seulement'],
    [kw, { phase: 'story', q: 'mysql' }, false, 'pas en sous-chaîne'],
    [kw, { phase: 'story', q: 'du sql ici' }, true, 'mot seul'],
    [kw, { phase: 'story' }, false, 'mots-clés seuls sans q : non applicable'],
    [kw, { phase: 'story', q: 'a '.repeat(260) + 'sql' }, false, 'q tronqué à 500 caractères'],
    [kw, { phase: 'cadrer', q: 'sql' }, false, 'phase prime'],
    [all3, { phase: 'chantier', sensitive: ['transactions'] }, true, 'un seul déclencheur suffit'],
    [all3, { phase: 'chantier', q: 'paiement' }, true, 'mot-clé seul parmi plusieurs'],
    [all3, { phase: 'chantier', q: 'rien' }, false, 'aucun ne s’applique'],
  ];
  for (const [c, r, want, why] of rows) assert.equal(triggerOf(c, normRequest(r)), want, why);
  const n = normRequest({ phase: 'story', files: Array.from({ length: 300 }, (_, i) => `f${i}.js`), q: '😀'.repeat(600), sensitive: ['securite', 'x'] });
  assert.equal(n.files.length, 200);
  assert.equal(Array.from(n.q).length, 500);
  assert.deepEqual(n.sensitive, ['securite']);
  assert.equal(normRequest({ phase: 'x' }).phase, null);
  // mot-clé sans lettre ni chiffre : jamais applicable
  const odd = { ...kw, when: { ...kw.when, keywords: ['—'] } };
  assert.equal(triggerOf(odd, normRequest({ phase: 'story', q: '— —' })), false);
});

// ---------------------------------------------------------------- tâche 3 : variables du coffre (hasEnv)
test('S-02 coffre : hasEnv vrai pour une variable appliquée ou le PAT du dossier, jamais de valeur', isolated(async ({ data }) => {
  const b = require('../lib/vault/backend').open(data, { fileOnly: true });
  await b.put('aaaaaaaaaaaa', 'valeur-a');
  await b.put('bbbbbbbbbbbb', 'valeur-b');
  await b.put('cccccccccccc', 'valeur-c');
  fs.writeFileSync(path.join(data, 'vault.json'), JSON.stringify({ items: [
    { id: 'aaaaaaaaaaaa', name: 'A', kind: 'secret', targets: { env: 'OUTIL_TOKEN' }, applied: true, orgs: {} },
    { id: 'bbbbbbbbbbbb', name: 'PAT', kind: 'azure-pat', targets: {}, applied: false, orgs: {} },
    { id: 'cccccccccccc', name: 'C', kind: 'secret', targets: { env: 'NON_APPLIQUEE' }, applied: false, orgs: {} },
    { id: 'dddddddddddd', name: 'sans valeur', kind: 'secret', targets: { env: 'SANS_VALEUR' }, applied: true, orgs: {} },
  ], map: { orgs: {}, folders: {}, def: 'bbbbbbbbbbbb', updated: 1 } }));
  const ctx = { route() { }, json() { }, readBody() { }, DATA: data, IS_MAC: false, IS_WIN: false, getSettings: () => ({}) };
  require('../lib/vault')(ctx);
  await ctx.vault.ready;
  const dir = tmp('csm-cap-dir-');
  try {
    assert.equal(ctx.vault.hasEnv('OUTIL_TOKEN'), true);
    assert.equal(ctx.vault.hasEnv('OUTIL_TOKEN', dir), true);
    assert.equal(ctx.vault.hasEnv('NON_APPLIQUEE', dir), false, 'cible non appliquée');
    assert.equal(ctx.vault.hasEnv('SANS_VALEUR', dir), false, 'valeur absente');
    assert.equal(ctx.vault.hasEnv('AZURE_DEVOPS_PAT', dir), true, 'PAT par défaut donné au dossier');
    assert.equal(ctx.vault.hasEnv('AZURE_DEVOPS_EXT_PAT', dir), true);
    assert.equal(ctx.vault.hasEnv('AZURE_DEVOPS_PAT'), false, 'PAT : dossier requis');
    assert.equal(ctx.vault.hasEnv('INCONNUE', dir), false);
    for (const bad of [undefined, null, 42, '', { toString: () => 'OUTIL_TOKEN' }]) assert.equal(ctx.vault.hasEnv(bad, dir), false);
    for (const n of ['OUTIL_TOKEN', 'AZURE_DEVOPS_PAT']) assert.equal(typeof ctx.vault.hasEnv(n, dir), 'boolean');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}));

// ---------------------------------------------------------------- tâche 5 : agents (listAgents)
test('S-02 agents : listAgents (dossier, personnel, plugin activé, livrés selon réglages)', isolated(({ conf }) => {
  const { listAgents } = require('../lib/skills');
  const dir = tmp('csm-cap-dir-');
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'agents', 'du-dossier.md'), '# x');
    fs.mkdirSync(path.join(conf, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(conf, 'agents', 'perso.md'), '---\nname: perso\n---\n');
    installPlugin(conf, 'exemple-metier', { agents: ['auditeur-sql'] });
    installPlugin(conf, 'eteint', { agents: ['cache'] });
    disablePlugin(conf, 'eteint');
    const a = new Set(listAgents(dir, {}));
    for (const x of ['@du-dossier', '@perso', '@exemple-metier:auditeur-sql', '@chantier:securite', '@csm:relecteur']) assert.ok(a.has(x), x);
    assert.ok(!a.has('@eteint:cache'), 'plugin désactivé');
    const off = new Set(listAgents(dir, { chantier: false, csmTools: false }));
    assert.ok(!off.has('@chantier:securite') && !off.has('@csm:relecteur'), 'livrés coupés par les réglages');
    assert.ok(!new Set(listAgents('', {})).has('@du-dossier'), 'sans dossier : agents du dossier absents');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}));

// ---------------------------------------------------------------- tâche 6 : serveurs MCP (mcpNames)
test('S-02 mcp : mcpNames (.claude.json racine et projet, .mcp.json du dossier, plugins activés), illisible → limitation', isolated(({ conf }) => {
  const { mcpNames } = require('../lib/engineering');
  const root = tmp('csm-cap-repo-');
  try {
    fs.mkdirSync(path.join(root, '.git'));
    const sub = path.join(root, 'src'); fs.mkdirSync(sub);
    const other = tmp('csm-cap-other-');
    fs.writeFileSync(path.join(conf, '.claude.json'), JSON.stringify({
      mcpServers: { global: { command: 'x' } },
      projects: { [root]: { mcpServers: { 'du-depot': {} } }, [other]: { mcpServers: { ailleurs: {} } } },
    }));
    fs.writeFileSync(path.join(sub, '.mcp.json'), JSON.stringify({ mcpServers: { 'du-dossier': {} } }));
    fs.mkdirSync(path.join(sub, '.claude'));
    fs.writeFileSync(path.join(sub, '.claude', 'settings.local.json'), JSON.stringify({ enabledMcpjsonServers: ['du-dossier'] }));
    installPlugin(conf, 'exemple-metier', { mcp: { mcpServers: { 'serveur-plugin': {} } }, manifestMcp: { 'serveur-manifeste': {} } });
    installPlugin(conf, 'direct', { mcp: { 'forme-directe': { command: 'y' } } });
    installPlugin(conf, 'eteint', { mcp: { mcpServers: { 'serveur-eteint': {} } } });
    disablePlugin(conf, 'eteint');
    const r = mcpNames(sub, {});
    assert.deepEqual([...r.names].sort(), ['du-depot', 'du-dossier', 'forme-directe', 'global', 'serveur-manifeste', 'serveur-plugin'], 'ni autre projet ni plugin désactivé');
    assert.deepEqual(r.limitations, []);
    // clé du projet = dossier lui-même
    fs.writeFileSync(path.join(conf, '.claude.json'), JSON.stringify({ projects: { [sub]: { mcpServers: { 'du-sous-dossier': {} } } } }));
    assert.ok(mcpNames(sub, {}).names.has('du-sous-dossier'));
    // Windows : clés comparées sans casse
    const k = 'C:/Users/X/Depot';
    fs.writeFileSync(path.join(conf, '.claude.json'), JSON.stringify({ projects: { [k]: { mcpServers: { win: {} } } } }));
    assert.ok(mcpNames('c:\\users\\x\\depot', { platform: 'win32' }).names.has('win'));
    assert.ok(!mcpNames('c:\\users\\x\\depot', { platform: 'linux' }).names.has('win'));
    // illisible : vide + limitation, sans chemin ni contenu
    fs.writeFileSync(path.join(conf, '.claude.json'), '{illisible SECRET-NE-PAS-AFFICHER');
    const bad = mcpNames(sub, {});
    assert.ok(!bad.names.has('global'));
    assert.equal(bad.limitations.length, 1);
    assert.ok(!JSON.stringify(bad.limitations).includes(conf) && !JSON.stringify(bad.limitations).includes('SECRET'));
    // absent : vide, sans limitation
    fs.rmSync(path.join(conf, '.claude.json'));
    assert.deepEqual(mcpNames(sub, {}).limitations, []);
    fs.rmSync(other, { recursive: true, force: true });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}));

// ---------------------------------------------------------------- tâches 7 et 8 : agrégation
const KNOWN = 'prérequis vérifiés pour les sessions de CSM de cette machine (connexion MCP et réseau non testés)';
test('S-02 capacités : agrégation, statut, manquants typés, aucune fuite, limitation connue, extension désactivée', isolated(async ({ conf, data }) => {
  const { capabilities } = require('../lib/engineering');
  const dir = tmp('csm-cap-dir-');
  const ENV_OK = 'OUTIL_TEST_CAP_PRESENTE_' + process.pid; // nom inventé, posé pour le test seulement (sans valeur sensible)
  const prevEnv = process.env[ENV_OK];
  process.env[ENV_OK] = 'x';
  try {
    fs.writeFileSync(path.join(conf, '.claude.json'), JSON.stringify({ mcpServers: { 'serveur-ok': {} } }));
    const pluginRoot = installPlugin(conf, 'exemple-metier', {
      agents: ['auditeur-sql'],
      exts: [{ csm: 1, id: 'ext-plugin', engineering: { capabilities: [
        cap({ id: 'audit-ok', agent: 'exemple-metier:auditeur-sql', phase: ['story'], when: { files: ['db/**'] },
          requires: { env: ['OUTIL_COFFRE'], mcp: ['serveur-ok'], commands: ['outil-ok'] }, description: 'Relit les procédures.' }),
        cap({ id: 'audit-ko', agent: 'exemple-metier:absent', phase: ['story'],
          requires: { env: ['OUTIL_ABSENT'], mcp: ['serveur-absent'], commands: ['outil-absent'] } }),
      ] } }, { csm: 1, id: 'ext-cachee', engineering: { capabilities: [cap({ id: 'cachee' })] } }],
    });
    extCtx(data); // crée le dossier des extensions
    fs.writeFileSync(path.join(data, 'extensions', 'importee.csm.json'), JSON.stringify({ csm: 1, id: 'importee', engineering: { capabilities: [
      cap({ id: 'perso', agent: 'securite', kind: 'gate', phase: ['story', 'final'], requires: { env: [ENV_OK] } }),
    ] } }));
    fs.writeFileSync(path.join(data, 'extensions', 'ext-cachee.csm.json'), JSON.stringify({ csm: 1, id: 'ext-cachee' }));
    fs.writeFileSync(path.join(data, 'extensions', 'eteinte.csm.json'), JSON.stringify({ csm: 1, id: 'eteinte', engineering: { capabilities: [cap({ id: 'jamais' })] } }));
    fs.writeFileSync(path.join(data, 'extensions', 'bloc-bad.csm.json'), JSON.stringify({ csm: 1, id: 'bloc-bad', engineering: { capabilities: [cap({ kind: 'review', description: 'MESSAGE-INTERNE' })] } }));
    fs.writeFileSync(path.join(data, 'extensions-state.json'), JSON.stringify({ disabled: { eteinte: true } }));
    const ctx2 = extCtx(data);
    let vaultCalls = 0;
    ctx2.vault = { ready: Promise.resolve(), hasEnv: (n, cwd) => { vaultCalls++; assert.equal(cwd, dir); return n === 'OUTIL_COFFRE'; } };
    let cmdCalls = 0;
    ctx2.envintel = { hasCommand: async n => { cmdCalls++; return n === 'outil-ok'; } };
    const r = await capabilities(ctx2, { cwd: dir, phase: 'story', files: ['db/x.sql'], q: 'texte' });
    assert.deepEqual(r.api, { engineering: 1 });
    assert.ok(!Number.isNaN(Date.parse(r.generatedAt)));
    assert.equal(r.phase, 'story');
    const by = id => r.capabilities.find(c => c.id === id);
    assert.deepEqual(r.capabilities.map(c => c.id).sort(), ['audit-ko', 'audit-ok', 'perso'], 'désactivée et masquée absentes');
    assert.deepEqual(by('audit-ok'), {
      id: 'audit-ok', extension: 'ext-plugin', source: 'plugin', plugin: 'exemple-metier', kind: 'audit', agent: 'exemple-metier:auditeur-sql',
      phase: ['story'], output: 'constats', description: 'Relit les procédures.', confidential: true, statut: 'disponible', manquants: [], applicable: true,
    });
    assert.equal(by('audit-ko').statut, 'indisponible');
    assert.deepEqual(by('audit-ko').manquants, [
      { type: 'env', nom: 'OUTIL_ABSENT' }, { type: 'mcp', nom: 'serveur-absent' }, { type: 'commande', nom: 'outil-absent' }, { type: 'agent', nom: 'exemple-metier:absent' },
    ]);
    assert.equal(by('audit-ko').applicable, true, 'applicable indépendant du statut');
    assert.equal(by('perso').source, 'importée');
    assert.ok(!('plugin' in by('perso')));
    assert.equal(by('perso').statut, 'disponible', 'variable de l’environnement du serveur, agent livré @chantier:securite');
    assert.equal(by('perso').confidential, false);
    // limitations : connue, masquage, bloc invalide sans son message
    assert.ok(r.limitations.some(l => l.reason === KNOWN));
    assert.ok(r.limitations.some(l => /extension « ext-cachee » importée : masque celle du plugin « exemple-metier », ses capacités ne sont pas rendues/.test(l.reason)));
    assert.ok(r.limitations.some(l => /bloc-bad/.test(l.reason)));
    const text = JSON.stringify(r);
    for (const leak of [pluginRoot, data, conf, dir, 'MESSAGE-INTERNE', 'kind inconnu', '.csm.json', 'installPath', '"file"']) assert.ok(!text.includes(leak), leak);
    // vérifications calculées une fois par appel
    const before = { vaultCalls, cmdCalls };
    await capabilities(ctx2, { cwd: dir, phase: 'story' });
    assert.equal(vaultCalls - before.vaultCalls, 2, 'une vérification par variable distincte');
    assert.equal(cmdCalls - before.cmdCalls, 2, 'une vérification par commande distincte');
    // sans phase : rien d'applicable ; champ phase nul
    const n = await capabilities(ctx2, { cwd: dir });
    assert.equal(n.phase, null);
    assert.ok(n.capabilities.every(c => c.applicable === false));
    // extension réactivée : ses capacités reviennent
    fs.writeFileSync(path.join(data, 'extensions-state.json'), JSON.stringify({ disabled: {} }));
    const ctx3 = extCtx(data);
    ctx3.vault = ctx2.vault; ctx3.envintel = ctx2.envintel;
    assert.ok((await capabilities(ctx3, { cwd: dir, phase: 'story' })).capabilities.some(c => c.id === 'jamais'));
  } finally {
    if (prevEnv === undefined) delete process.env[ENV_OK]; else process.env[ENV_OK] = prevEnv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));

test('S-02 capacités : replis sans coffre ni envintel, coffre lent plafonné, variable vide refusée', isolated(async ({ data }) => {
  const { capabilities } = require('../lib/engineering');
  const ENV_EMPTY = 'OUTIL_TEST_CAP_VIDE_' + process.pid;
  const prevEnv = process.env[ENV_EMPTY];
  process.env[ENV_EMPTY] = '';
  try {
    extCtx(data); // crée le dossier des extensions
    fs.writeFileSync(path.join(data, 'extensions', 'importee.csm.json'), JSON.stringify({ csm: 1, id: 'importee', engineering: { capabilities: [
      cap({ id: 'repli', agent: 'securite', requires: { env: [ENV_EMPTY], commands: ['outil'] } }),
    ] } }));
    const ctx = extCtx(data);
    const r = await capabilities(ctx, { phase: 'story' });
    assert.deepEqual(r.capabilities[0].manquants, [{ type: 'env', nom: ENV_EMPTY }, { type: 'commande', nom: 'outil' }]);
    assert.ok(r.limitations.some(l => /commandes non vérifiées/.test(l.reason)));
    // coffre qui ne répond pas : plafonné (délai réduit pour le test), limitation, variables de l'environnement seules
    ctx.vault = { ready: new Promise(() => { }), hasEnv: () => true };
    const t0 = Date.now();
    const s = await capabilities(ctx, { phase: 'story', vaultWaitMs: 50 });
    assert.ok(Date.now() - t0 < 2000);
    assert.ok(s.limitations.some(l => /coffre/.test(l.reason)));
  } finally {
    if (prevEnv === undefined) delete process.env[ENV_EMPTY]; else process.env[ENV_EMPTY] = prevEnv;
  }
}));

// ---------------------------------------------------------------- tâche 9 : coût borné
test('S-02 capacités : 30 capacités × 20 motifs pathologiques × 200 fichiers en moins de 2 s', isolated(async ({ data }) => {
  const { capabilities } = require('../lib/engineering');
  const globs = Array.from({ length: 20 }, (_, i) => ('*a'.repeat(95) + '*b' + i).slice(0, 200));
  const caps = Array.from({ length: 30 }, (_, i) => cap({ id: 'c-' + i, agent: 'securite', when: { files: globs } }));
  extCtx(data); // crée le dossier des extensions
  fs.writeFileSync(path.join(data, 'extensions', 'lourde.csm.json'), JSON.stringify({ csm: 1, id: 'lourde', engineering: { capabilities: caps } }));
  const ctx = extCtx(data);
  const files = Array.from({ length: 200 }, (_, i) => 'src/'.repeat(10) + 'a'.repeat(150) + i);
  const t0 = Date.now();
  const r = await capabilities(ctx, { phase: 'story', files });
  const ms = Date.now() - t0;
  assert.equal(r.capabilities.length, 30);
  assert.ok(r.capabilities.every(c => !c.applicable));
  assert.ok(ms < 2000, `${ms} ms`);
}));

// ================================================================ S-02 : corrections de la revue de sécurité
const IS_WIN = process.platform === 'win32';
const { execFileSync } = require('node:child_process');
const mkfifo = f => execFileSync('mkfifo', [f]);

test('SEC-1 lecteur borné : fichier ordinaire seulement, taille bornée, liens refusés sur demande, jamais bloquant', { skip: IS_WIN }, () => {
  const { readSmall, readBounded } = require('../lib/safefile');
  const d = tmp('csm-safe-');
  try {
    fs.writeFileSync(path.join(d, 'ok.json'), '{"a":1}');
    fs.symlinkSync(path.join(d, 'ok.json'), path.join(d, 'lien.json'));
    fs.symlinkSync('/dev/zero', path.join(d, 'zero.json'));
    mkfifo(path.join(d, 'fifo.json'));
    fs.writeFileSync(path.join(d, 'gros.json'), 'x'.repeat(300 * 1024));
    const t0 = Date.now();
    assert.equal(readSmall(path.join(d, 'ok.json')), '{"a":1}');
    assert.equal(readSmall(path.join(d, 'lien.json')), '{"a":1}', 'par défaut : lien vers un fichier ordinaire suivi (comportement de detect)');
    assert.equal(readSmall(path.join(d, 'lien.json'), 1e6, { follow: false }), '', 'liens refusés sur demande');
    for (const f of ['zero.json', 'fifo.json']) for (const follow of [true, false]) assert.equal(readSmall(path.join(d, f), 256 * 1024, { follow }), '', f);
    assert.equal(readSmall(path.join(d, 'gros.json'), 256 * 1024), '');
    assert.equal(readSmall(path.join(d, 'absent.json')), '');
    assert.ok(Date.now() - t0 < 1000);
    assert.deepEqual(readBounded(path.join(d, 'absent.json'), 10), { absent: true });
    assert.deepEqual(readBounded(path.join(d, 'gros.json'), 10), { refused: true });
    assert.deepEqual(readBounded(path.join(d, 'lien.json'), 100, { follow: false }), { refused: true });
    assert.deepEqual(readBounded(path.join(d, 'ok.json'), 100, { follow: false }), { text: '{"a":1}' });
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('SEC-1 : .mcp.json, réglages et agents du dossier piégés (/dev/zero, FIFO, 300 Kio) ignorés en moins d’1 s, limitation sans chemin', { skip: IS_WIN }, isolated(async ({ conf, data }) => {
  const { mcpNames, capabilities } = require('../lib/engineering');
  const { listAgents, plugins } = require('../lib/skills');
  for (const kind of ['zero', 'fifo', 'gros']) {
    const dir = tmp('csm-sec1-');
    try {
      const trap = f => {
        if (kind === 'zero') fs.symlinkSync('/dev/zero', f);
        else if (kind === 'fifo') mkfifo(f);
        else fs.writeFileSync(f, ' '.repeat(300 * 1024));
      };
      fs.mkdirSync(path.join(dir, '.claude', 'agents'), { recursive: true });
      trap(path.join(dir, '.mcp.json'));
      trap(path.join(dir, '.claude', 'settings.json'));
      trap(path.join(dir, '.claude', 'settings.local.json'));
      trap(path.join(dir, '.claude', 'agents', 'piege.md'));
      const t0 = Date.now();
      const r = mcpNames(dir, {});
      assert.equal(r.names.size, 0, kind);
      assert.ok(r.limitations.length >= 1, kind);
      assert.ok(!JSON.stringify(r.limitations).includes(dir), 'limitation sans chemin');
      plugins(dir);
      listAgents(dir, {});
      extCtx(data);
      fs.writeFileSync(path.join(data, 'extensions', 'x.csm.json'), JSON.stringify({ csm: 1, id: 'xx', engineering: { capabilities: [cap({ agent: 'piege', requires: { mcp: ['m'] } })] } }));
      const c = await capabilities(extCtx(data), { cwd: dir, phase: 'story' });
      assert.deepEqual(c.capabilities[0].manquants, [{ type: 'mcp', nom: 'm' }, { type: 'agent', nom: 'piege' }]);
      assert.ok(!JSON.stringify(c).includes(dir));
      assert.ok(Date.now() - t0 < 1000, `${kind} : ${Date.now() - t0} ms`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  void conf;
}));

test('statut : un serveur du .mcp.json du dossier ne compte que s’il est approuvé', isolated(({ conf }) => {
  const { mcpNames } = require('../lib/engineering');
  const dir = tmp('csm-approb-');
  try {
    fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { un: {}, deux: {}, trois: {} } }));
    const cfg = o => fs.writeFileSync(path.join(conf, '.claude.json'), JSON.stringify(o));
    const names = () => [...mcpNames(dir, {}).names].sort();
    assert.deepEqual(names(), [], 'non approuvé : ignoré');
    cfg({ projects: { [dir]: { enabledMcpjsonServers: ['deux'] } } });
    assert.deepEqual(names(), ['deux'], 'approuvé dans .claude.json (projet)');
    cfg({ projects: { [dir]: { enableAllProjectMcpServers: true } } });
    assert.deepEqual(names(), ['deux', 'trois', 'un'], 'tous approuvés');
    cfg({ projects: { [dir]: { enableAllProjectMcpServers: 'oui' } } });
    assert.deepEqual(names(), [], 'booléen vrai seulement');
    cfg({ projects: { '/ailleurs': { enableAllProjectMcpServers: true } } });
    assert.deepEqual(names(), [], 'approbation d’un autre projet');
    fs.mkdirSync(path.join(dir, '.claude'));
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ enabledMcpjsonServers: ['un'] }));
    assert.deepEqual(names(), ['un'], 'approuvé dans les réglages du dossier');
    fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), JSON.stringify({ enableAllProjectMcpServers: true }));
    assert.deepEqual(names(), ['deux', 'trois', 'un']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}));

test('SEC-2 : globs compilés une fois, budget de 100 000 comparaisons fichier × motif par appel, limitation au-delà', isolated(async ({ data }) => {
  const { capabilities, globCacheSize } = require('../lib/engineering');
  const glob = require('../lib/glob');
  extCtx(data);
  const globs = Array.from({ length: 20 }, (_, i) => `x${i}/**`);
  const caps = [cap({ id: 'tot', agent: 'securite', when: { files: ['src/0.js'] } }),
    ...Array.from({ length: 28 }, (_, i) => cap({ id: 'c-' + i, agent: 'securite', when: { files: globs } })),
    cap({ id: 'tard', agent: 'securite', when: { files: ['src/199.js'] } })];
  fs.writeFileSync(path.join(data, 'extensions', 'lourde.csm.json'), JSON.stringify({ csm: 1, id: 'lourde', engineering: { capabilities: caps } }));
  const ctx = extCtx(data);
  const files = Array.from({ length: 200 }, (_, i) => `src/${i}.js`);
  const orig = glob.compileGlob;
  let compiled = 0;
  glob.compileGlob = p => { compiled++; return orig(p); };
  try {
    const r = await capabilities(ctx, { phase: 'story', files });
    const by = id => r.capabilities.find(c => c.id === id);
    assert.equal(by('tot').applicable, true, 'avant le budget');
    assert.equal(by('tard').applicable, false, 'budget dépassé : non applicable par fichiers');
    assert.ok(r.limitations.some(l => /budget de comparaison des fichiers dépassé/.test(l.reason)));
    assert.equal(r.limitations.filter(l => /budget/.test(l.reason)).length, 1);
    const first = compiled;
    await capabilities(ctx, { phase: 'story', files });
    assert.equal(compiled, first, 'second appel : aucun motif recompilé');
    assert.ok(globCacheSize() <= 2000);
    // sous le budget : aucune limitation
    const s = await capabilities(ctx, { phase: 'story', files: files.slice(0, 10) });
    assert.ok(!s.limitations.some(l => /budget/.test(l.reason)));
    assert.equal(s.capabilities.find(c => c.id === 'tot').applicable, true);
  } finally { glob.compileGlob = orig; }
}));
