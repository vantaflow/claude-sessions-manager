'use strict';
// Traçabilité de Chantier (plugin/chantier/scripts/tracer.js) : exigence → story → critère → preuve, contrôlée sans IA
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const TRACER = path.join(__dirname, '..', 'plugin', 'chantier', 'scripts', 'tracer.js');
const { tracer } = require(TRACER);

const BRIEF = '# Brief\n\n## 7. Critères de réussite\n\n- CR-1 : Quand un fichier est ajouté, le système doit l’indexer en moins de 10 s.\n- **CR-2** : Si le disque est plein, alors le système doit garder l’ancien index.\n';
const CONC = '# Conception\n\n| D-1 | index local | simple |\n- D-2 : pas de réseau\n\n## Débat\nMistral · D-1 trop lent ?\n';
const story = (n, couvre, crit, extra = '') => `# S-0${n} — titre ${n}\n\n**En tant que** client, **je veux** x, **afin de** y.\n\n- Epic : 1 — socle\n- Dépend de : ${extra || '—'}\n- Couvre : ${couvre}\n- Sensible : non\n\n## Critères d'acceptation\n\n${crit.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\n## Notes\n1. pas un critère\n`;
function chantier(t, files = {}) {
  const depot = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-trace-')), dossier = path.join(depot, 'docs', 'chantiers', 'x');
  t.after(() => fs.rmSync(depot, { recursive: true, force: true }));
  fs.mkdirSync(path.join(depot, '.git'), { recursive: true });
  const all = { 'brief.md': BRIEF, 'conception.md': CONC, 'stories/S-01.md': story(1, 'CR-1, D-1', ['Étant donné a, quand b, alors c [CR-1]', 'Étant donné d, quand e, alors f']), 'stories/S-02.md': story(2, 'CR-2 ; D-2', ['Étant donné g, quand h, alors i\n   sur deux lignes [CR-2]'], 'S-01'), 'stories/S-02.plan.md': '- Couvre : CR-99\n', ...files };
  for (const [f, body] of Object.entries(all)) { if (body === null) continue; const p = f.startsWith('/') ? path.join(depot, f) : path.join(dossier, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); }
  return { depot, dossier };
}
const PREUVES = {
  '/test/a.test.js': "test('ajoute le fichier', () => {});\ntest('ignore un doublon | vide', () => {});\n",
  'preuves/S-01/criteres.md': '| critère | fichier | texte exact |\n|---|---|---|\n| S-01.1 | `test/a.test.js` | ajoute le fichier |\n| S-01.2 | test/a.test.js | ignore un doublon \\| vide |\n',
  'preuves/S-02/barriere.md': '$ npm test\nindex conservé : ok\n', 'preuves/S-02/criteres.md': '| S-02.1 | preuves/S-02/barriere.md | index conservé : ok |\n',
};
const codes = r => r.ecarts.map(e => `${e.code} ${e.id}`);

test('découpage complet, puis exigence, décision et référence oubliées signalées', t => {
  const ok = tracer(chantier(t).dossier, { etape: 'decoupage' });
  assert.deepEqual(codes(ok), []); assert.equal(ok.complet, true); assert.equal(ok.exigences.length, 4); assert.match(ok.texte, /TRAÇABILITÉ : COMPLÈTE/);
  const bad = tracer(chantier(t, { 'stories/S-02.md': story(2, 'CR-9', ['Étant donné g, quand h, alors i'], 'S-07') }).dossier, { etape: 'decoupage' });
  assert.deepEqual(codes(bad).sort(), ['dependance S-02', 'inconnue CR-9', 'non-couverte CR-2', 'non-couverte D-2'].sort());
  assert.equal(bad.complet, false); assert.match(bad.texte, /TRAÇABILITÉ : INCOMPLÈTE/);
});

test('niveau 3 : seules les exigences « doit » bloquent ; plages D-1..D-3 comprises ; cycle et story sans critère vus', t => {
  const prd = '- FR-1 [doit] Le système doit chercher.\n- FR-2 [devrait] Quand x, le système doit trier.\n- NFR-1 Tant que y, le système doit répondre en 1 s.\n';
  const c = chantier(t, { 'prd.md': prd, 'conception.md': '- D-1 : a\n- D-2 : b\n- D-3 : c\n', 'stories/S-01.md': story(1, 'CR-1, CR-2, FR-1, D-1..D-3', ['Étant donné a, quand b, alors c [CR-1, CR-2, FR-1]'], 'S-02'), 'stories/S-02.md': story(2, 'D-1 à D-3', [], 'S-01') });
  const r = tracer(c.dossier, { etape: 'decoupage' });
  assert.deepEqual(codes(r).sort(), ['cycle S-01', 'non-couverte NFR-1', 'sans-critere S-02'].sort());
  assert.ok(r.remarques.some(x => /FR-2/.test(x)), 'FR-2 facultative : dite, sans bloquer');
});

test('preuves : chaque critère renvoie à un fichier qui contient vraiment le texte', t => {
  const ok = tracer(chantier(t, PREUVES).dossier, { etape: 'final' });
  assert.deepEqual(codes(ok), []); assert.match(ok.texte, /\| CR-1 \| S-01 \| 1\/1 \|/); assert.match(ok.texte, /\| D-1 \| S-01 \| 2\/2 \|/);
  const c = chantier(t, { ...PREUVES, 'preuves/S-01/criteres.md': '| S-01.1 | test/a.test.js | test qui n’existe pas |\n| S-01.7 | test/a.test.js | ajoute le fichier |\n', 'preuves/S-02/criteres.md': '| S-02.1 | test/absent.js | index conservé |\n' });
  const r = tracer(c.dossier, { etape: 'final' });
  assert.deepEqual(codes(r).sort(), ['critere-inconnu S-01.7', 'fichier-absent S-02.1', 'non-prouve S-01.2', 'texte-absent S-01.1'].sort());
  assert.deepEqual(codes(tracer(c.dossier, { etape: 'story', story: 'S-02' })), ['fichier-absent S-02.1'], 'une seule story');
});

test('preuve hors du dépôt, lien symbolique, texte trop court : refusés, contenu jamais rendu', t => {
  const c = chantier(t, { ...PREUVES, 'preuves/S-01/criteres.md': '| S-01.1 | ../../../../../../etc/hosts | localhost localhost |\n| S-01.2 | test/a.test.js | test |\n' });
  const secret = path.join(os.tmpdir(), `csm-trace-secret-${process.pid}`); fs.writeFileSync(secret, 'valeur-tres-secrete'); t.after(() => fs.rmSync(secret, { force: true }));
  assert.deepEqual(codes(tracer(c.dossier, { etape: 'story', story: 'S-01' })), ['hors-depot S-01.1', 'texte-court S-01.2']);
  if (process.platform === 'win32') return;
  fs.symlinkSync(secret, path.join(c.depot, 'lien.txt')); fs.writeFileSync(path.join(c.dossier, 'preuves/S-02/criteres.md'), '| S-02.1 | lien.txt | valeur-tres-secrete |\n');
  assert.deepEqual(codes(tracer(c.dossier, { etape: 'story', story: 'S-02' })), ['hors-depot S-02.1']);
});

test('forme EARS : remarque, jamais bloquante ; ancien chantier reconnu ; story annulée ignorée', t => {
  const vague = tracer(chantier(t, { 'brief.md': '- CR-1 : interface rapide et conviviale\n- CR-2 : Quand x, le système doit y.\n' }).dossier, { etape: 'decoupage' });
  assert.equal(vague.complet, true); assert.ok(vague.remarques.some(x => /CR-1.*EARS/.test(x))); assert.ok(vague.remarques.some(x => /CR-1.*« rapide »/.test(x))); assert.ok(!vague.remarques.some(x => /CR-2/.test(x)));
  const old = tracer(chantier(t, { 'brief.md': '1. Une recherche renvoie en 500 ms.\n' }).dossier, { etape: 'final' });
  assert.equal(old.ancien, true); assert.equal(old.complet, null); assert.match(old.texte, /TRAÇABILITÉ : NON VÉRIFIABLE/);
  const cancel = tracer(chantier(t, { 'stories/S-03.md': story(3, 'CR-1', []).replace('- Sensible', '- État : annulée\n- Sensible') }).dossier, { etape: 'decoupage' });
  assert.deepEqual(codes(cancel), []);
});

test('dossier refusé s’il n’est pas un chantier ; ligne de commande : code 0, 1 ou 2', t => {
  assert.throws(() => tracer(os.tmpdir(), { etape: 'final' }), /pas un dossier de chantier/);
  assert.throws(() => tracer(chantier(t).dossier, { etape: 'autre' }), /étape/); assert.throws(() => tracer(chantier(t).dossier, { etape: 'story', story: '../x' }), /story/);
  const c = chantier(t); assert.match(execFileSync(process.execPath, [TRACER, c.dossier, 'decoupage'], { encoding: 'utf8' }), /COMPLÈTE/);
  assert.equal(spawnSync(process.execPath, [TRACER, c.dossier, 'final']).status, 1); assert.equal(spawnSync(process.execPath, [TRACER, os.tmpdir(), 'final']).status, 2);
});

test('exigence annoncée par une story mais testée par aucun critère : écart ; une décision se contente de la story', t => {
  const r = tracer(chantier(t, { 'stories/S-01.md': story(1, 'CR-1, D-1', ['Étant donné a, quand b, alors c']) }).dossier, { etape: 'decoupage' });
  assert.deepEqual(codes(r), ['sans-critere-lie CR-1']);
  const inconnu = tracer(chantier(t, { 'stories/S-01.md': story(1, 'CR-1, D-1', ['Étant donné a, quand b, alors c [CR-1, CR-8]']) }).dossier, { etape: 'decoupage' });
  assert.deepEqual(codes(inconnu), ['inconnue CR-8']);
});

test('critère retiré : numéro gardé, rien à prouver ; exigence abandonnée ignorée ; plusieurs preuves, toutes vérifiées', t => {
  const s1 = story(1, 'CR-1, D-1', ['Étant donné a, quand b, alors c [CR-1]', '(retiré) remplacé par S-02.1', 'Étant donné d, quand e, alors f']);
  const base = { ...PREUVES, 'brief.md': BRIEF + '- CR-3 [abandonnée] Le système doit envoyer un e-mail.\n', 'stories/S-01.md': s1 };
  const ok = tracer(chantier(t, { ...base, 'preuves/S-01/criteres.md': '| S-01.1 | test/a.test.js | ajoute le fichier |\n| S-01.1 | test/a.test.js | ignore un doublon |\n| S-01.3 | test/a.test.js | ajoute le fichier |\n' }).dossier, { etape: 'final' });
  assert.deepEqual(codes(ok), []); assert.match(ok.texte, /\| D-1 \| S-01 \| 2\/2 \|/); assert.ok(!/CR-3/.test(ok.texte));
  const bad = tracer(chantier(t, { ...base, 'preuves/S-01/criteres.md': '| S-01.1 | test/a.test.js | ajoute le fichier |\n| S-01.1 | test/a.test.js | seconde preuve fausse |\n| S-01.2 | test/a.test.js | ajoute le fichier |\n| S-01.3 | test/a.test.js | ajoute le fichier |\n' }).dossier, { etape: 'final' });
  assert.deepEqual(codes(bad).sort(), ['critere-inconnu S-01.2', 'texte-absent S-01.1']); assert.match(bad.texte, /\| CR-1 \| S-01 \| 0\/1 \|/, 'une preuve fausse : critère non prouvé');
});

test('documentation d’une application : chaque fichier cité existe et contient la ligne ; adresses et heures ignorées', t => {
  const depot = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-doc-')), dossier = path.join(depot, 'docs', 'application'); t.after(() => fs.rmSync(depot, { recursive: true, force: true }));
  const put = (f, b) => { const p = path.join(depot, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); };
  fs.mkdirSync(path.join(depot, '.git')); put('src/a.js', 'un\ndeux\ntrois\n'); put('src/Mon Dossier/b.cs', 'x\n'); put('Makefile', 'x\n');
  put('docs/application/README.md', '# App\nCommit documenté : abc\n- écrit (`src/a.js:3`), lit src/a.js:1-2, `src/Mon Dossier/b.cs:1`, `Makefile:1`\nhttp://localhost:3000 à 12:30, http://x.test/a.js:99, 127.0.0.1:8080\n');
  const ok = tracer(dossier, { etape: 'documentation' }); assert.deepEqual(codes(ok), []); assert.equal(ok.complet, true); assert.match(ok.texte, /4 renvois[\s\S]*TRAÇABILITÉ : COMPLÈTE/);
  put('docs/application/regles.md', '- R-1 : `src/a.js:9`\n- R-2 : `src/absent.js:1`\n- R-3 : `src/a.js:3-2`\n- R-4 : `../../../etc/hosts:1`\n');
  assert.deepEqual(codes(tracer(dossier, { etape: 'documentation' })), ['ligne-absente src/a.js:9', 'fichier-absent src/absent.js:1', 'ligne-absente src/a.js:3-2', 'hors-depot ../../../etc/hosts:1']);
  put('docs/application/README.md', '# App\nsans preuve\n'); fs.rmSync(path.join(dossier, 'regles.md')); assert.deepEqual(codes(tracer(dossier, { etape: 'documentation' })), ['sans-renvoi documentation']);
  assert.throws(() => tracer(path.join(depot, 'src'), { etape: 'documentation' }), /README\.md absent/);
});
