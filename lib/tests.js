'use strict';
// Tests du projet depuis le panneau Modifications (3.113) : commande de test reconnue dans le dossier de la session
// (racine du dépôt git), ou choisie par l'utilisateur (gardée par dossier) ; lancée à la demande dans un shell, avec
// l'environnement de la session (secrets du coffre compris, sauf session partagée avec un contact), 30 min au plus.
// Une exécution à la fois par session ; fin de la sortie gardée (500 lignes) pour l'affichage et l'envoi à la session.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { projectRoot } = require('./projectcard');

const IS_WIN = process.platform === 'win32';
const LIMIT = 30 * 60e3, KEEP = 500;

// gestionnaire de paquets JavaScript du projet (fichier de verrouillage)
function jsRunner(has) {
  if (has('pnpm-lock.yaml')) return 'pnpm';
  if (has('yarn.lock')) return 'yarn';
  if (has('bun.lockb') || has('bun.lock')) return 'bun';
  return 'npm';
}
// indices par fichier, dans l'ordre : le premier qui répond l'emporte
function fromPackageJson(has, read) {
  if (!has('package.json')) return null;
  let pkg = {}; try { pkg = JSON.parse(read('package.json')); } catch { /* package.json illisible */ }
  const t = pkg.scripts?.test;
  return t && !/no test specified/.test(t) ? { command: `${jsRunner(has)} test`, why: 'package.json (scripts.test)' } : null;
}
function fromBuildFiles(has, read, entries) {
  if (has('justfile') && /^test\b.*:/m.test(read('justfile'))) return { command: 'just test', why: 'justfile' };
  if (has('Makefile') && /^test\s*:/m.test(read('Makefile'))) return { command: 'make test', why: 'Makefile' };
  if (has('Cargo.toml')) return { command: 'cargo test', why: 'Cargo.toml' };
  if (has('go.mod')) return { command: 'go test ./...', why: 'go.mod' };
  if (entries.some(f => /\.(sln|slnx|csproj|fsproj)$/i.test(f))) return { command: 'dotnet test', why: '.NET' };
  return null;
}
function fromOthers(has, read, entries) {
  const python = has('pytest.ini') || has('pyproject.toml') || has('setup.cfg') || has('tox.ini') || (has('tests') && entries.some(f => f.endsWith('.py')));
  if (python) return { command: 'pytest', why: 'Python' };
  if (has('gradlew') || has('gradlew.bat')) return { command: IS_WIN ? 'gradlew.bat test' : './gradlew test', why: 'Gradle' };
  if (has('pom.xml')) return { command: 'mvn -q test', why: 'Maven' };
  if (has('pubspec.yaml')) return { command: read('pubspec.yaml').includes('flutter:') ? 'flutter test' : 'dart test', why: 'Dart/Flutter' };
  return null;
}
// commande de test reconnue (premier indice trouvé) → { command, why } ou null ; source unique (D-11 du chantier
// p1a-socle), lue aussi par lib/envintel.js — sens unique : ce fichier ne charge jamais envintel
function detect(root) {
  // sans suivre les liens : un dépôt cloné peut contenir package.json -> /dev/zero (lecture sans fin, serveur bloqué)
  // les liens sont suivis (projets qui partagent leur configuration) ; la lecture se contrôle sur le descripteur ouvert,
  // sans bloquer sur un tube : seul un fichier ordinaire d'au plus 1 Mo est lu (lien vers /dev/zero, fichier remplacé
  // pendant la lecture : rien n'est lu)
  const has = f => { try { fs.statSync(path.join(root, f)); return true; } catch { return false; } };
  const read = f => readSmall(path.join(root, f));
  let entries = []; try { entries = fs.readdirSync(root); } catch { /* dossier illisible */ }
  return fromPackageJson(has, read) || fromBuildFiles(has, read, entries) || fromOthers(has, read, entries);
}
// fichier ordinaire d'au plus `max` octets, lu sur le descripteur ouvert (jamais bloquant) ; '' sinon
function readSmall(file, max = 1e6) {
  let fd = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
    const s = fs.fstatSync(fd);
    if (!s.isFile() || s.size > max) return '';
    const buf = Buffer.alloc(s.size);
    const n = fs.readSync(fd, buf, 0, s.size, 0);
    return buf.toString('utf8', 0, n);
  } catch { return ''; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* déjà fermé */ } }
}
// arrête une exécution et ses processus enfants
const TASKKILL = path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32', 'taskkill.exe');
function stop(j) {
  if (!j?.child || j.done) return;
  if (IS_WIN) execFile(TASKKILL, ['/PID', String(j.child.pid), '/T', '/F'], { windowsHide: true }, () => { });
  else { try { process.kill(-j.child.pid, 'SIGTERM'); } catch { try { j.child.kill(); } catch { /* déjà fini */ } } }
}

module.exports = function tests(ctx) {
  const { route, json, readBody, sessions, DATA } = ctx;
  const FILE = path.join(DATA, 'test-commands.json'); // dossier → commande choisie par l'utilisateur
  let chosen = {}; try { chosen = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch { }
  const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(chosen, null, 1)); } catch (e) { console.error('[tests]', e.message); } };
  const jobs = new Map(); // session → { child, out, started, done, code, ms, command }
  const keyOf = root => (IS_WIN ? root.toLowerCase() : root);

  function state(s) {
    const root = projectRoot(s.cwd), own = chosen[keyOf(root)], found = detect(root);
    const j = jobs.get(s.id);
    return { root, command: own || found?.command || '', custom: !!own, detected: found, running: !!(j && !j.done),
      last: j ? { command: j.command, code: j.code, ms: j.done ? j.ms : Date.now() - j.started, at: j.started, tail: j.out.join('').split('\n').slice(-KEEP).join('\n'), done: !!j.done, timedOut: !!j.timedOut } : null };
  }
  const sess = (m, res) => {
    const s = sessions.get(m[1]);
    if (!s) json(res, 404, { error: 'session inconnue' });
    return s;
  };

  route('GET', /^\/api\/sessions\/(\w+)\/tests$/, async ({ res, m }) => { const s = sess(m, res); if (s) json(res, 200, state(s)); });
  // commande choisie pour ce dossier (vide : retour à la commande reconnue)
  route('PUT', /^\/api\/sessions\/(\w+)\/tests$/, async ({ req, res, m }) => {
    const s = sess(m, res); if (!s) return;
    const b = await readBody(req) || {};
    const cmd = typeof b.command === 'string' ? b.command.replace(/[\r\n]+/g, ' ').trim().slice(0, 500) : '';
    const k = keyOf(projectRoot(s.cwd));
    if (cmd) chosen[k] = cmd; else delete chosen[k];
    save();
    json(res, 200, state(s));
  });
  route('POST', /^\/api\/sessions\/(\w+)\/tests\/run$/, async ({ res, m }) => {
    const s = sess(m, res); if (!s) return;
    const st = state(s);
    if (!st.command) return json(res, 400, { error: 'aucune commande de test reconnue : écris la tienne' });
    if (st.running) return json(res, 409, { error: 'tests déjà en cours' });
    if (!fs.existsSync(st.root)) return json(res, 400, { error: 'dossier introuvable' });
    const env = { ...process.env, ...(ctx.salonsOf?.(s.id)?.length ? {} : ctx.vaultEnv?.(s) || {}), CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' };
    for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|ELECTRON_RUN_AS_NODE$|CSM_)/i.test(k)) delete env[k];
    const j = { out: [], started: Date.now(), done: false, code: null, command: st.command };
    // sortie gardée : 400 000 caractères au plus (les plus récents)
    const push = b => {
      j.out.push(String(b));
      let n = 0;
      for (let i = j.out.length - 1; i >= 0; i--) {
        n += j.out[i].length;
        if (n > 400000) { j.out.splice(0, i); break; }
      }
    };
    // commande de l'utilisateur ou reconnue : lancée dans un shell, comme dans son terminal
    j.child = spawn(st.command, { cwd: st.root, env, shell: true, windowsHide: true, detached: !IS_WIN }); // NOSONAR commande choisie par l'utilisateur, jeton de l'app
    j.child.stdout.on('data', push); j.child.stderr.on('data', push);
    const end = code => {
      if (j.done) return;
      j.done = true; j.code = code; j.ms = Date.now() - j.started; clearTimeout(j.timer);
      ctx.broadcast?.({ t: 'tests', id: s.id, code, ms: j.ms });
    };
    j.child.on('error', e => { push(`\n${e.message}\n`); end(-1); });
    j.child.on('close', code => end(code));
    j.timer = setTimeout(() => { j.timedOut = true; stop(j); }, LIMIT);
    jobs.set(s.id, j);
    json(res, 200, state(s));
  });
  route('POST', /^\/api\/sessions\/(\w+)\/tests\/stop$/, async ({ res, m }) => {
    const s = sess(m, res);
    if (!s) return;
    stop(jobs.get(s.id));
    json(res, 200, { ok: true });
  });
  ctx.on?.('removed', s => { stop(jobs.get(s.id)); jobs.delete(s.id); });
  // tableau des sessions (lib/board.js) : dernier résultat
  ctx.testsLast = id => { const j = jobs.get(id); return j ? { done: !!j.done, code: j.code, at: j.started, command: j.command } : null; };
};
module.exports.detect = detect;
