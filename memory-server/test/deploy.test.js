'use strict';
// Livraison (S-06, deploy/) : unité systemd, exemples, et logique d'installer.sh sans root ni machine réelle. Le script est
// copié dans un dossier temporaire avec ses quatre chemins système remplacés ; systemctl, runuser, useradd, curl, node… sont de
// faux programmes placés devant dans le PATH, qui notent leurs arguments.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const DEPLOY = path.join(__dirname, '..', 'deploy');
const read = f => fs.readFileSync(path.join(DEPLOY, f), 'utf8');
const POSIX = { skip: process.platform === 'win32' && 'Linux ou macOS seulement', timeout: 60e3 };
const OTHER = 'AUTRE_SECRET=valeur-factice-autre-0123456789';

const SHIMS = {
  id: 'echo "${FAUX_UID:-0}"',
  systemctl: 'u="${@: -1}"; case "$1" in start|restart) if [ -f "$BOX/ko-$1-$u" ]; then exit 1; fi; echo active >"$BOX/etat-$u" ;; stop|disable) echo arrete >"$BOX/etat-$u" ;; is-active) [ "$(cat "$BOX/etat-$u")" = active ] ;; esac',
  runuser: '[ -n "$DETACHE" ] || echo "runuser sans setsid : $*" >>"$BOX/attaches"; shift; export FAUX_UID=1000 QUI="$1"; shift 2; [ "$QUI" = csm ] && [ "$1" = ls -o "$1 $2" = "cat $BOX/etc/csm-memoire/service.env" ] && exit 1; exec "$@"',
  setsid: 'shift; export DETACHE=1; exec "$@"',
  useradd: 'touch "$BOX/compte"',
  getent: 'case "$2" in csm-memoire) [ -f "$BOX/compte" ] ;; *) echo "$2:x:1000:1000::$BOX/maison:/bin/sh" ;; esac',
  chown: ':',
  sleep: ':',
  install: 'a=(); while [ $# -gt 0 ]; do case "$1" in -o|-g) shift 2 ;; *) a+=("$1"); shift ;; esac; done; exec /usr/bin/install "${a[@]}"',
  ss: 'echo "LISTEN 0 511 $(cat "$BOX/ecoute" 2>/dev/null || echo 127.0.0.1:8790) 0.0.0.0:*"',
  curl: `u="\${@: -1}"; c=200
case "$u" in
  *:8787/health) if [ "$(cat "$BOX/etat-csm-sync.service")" != active ] || grep -q CASSE "$BOX/app/sync-worker/src/index.js" || [ -f "$BOX/ko-sante" ]; then c=000; fi ;;
  *:8790/health) if [ "$(cat "$BOX/etat-csm-memoire.service")" != active ] || grep -q CASSE "$BOX/opt/csm-memoire/courant/memory-server/server.js"; then c=000; fi ;;
  */stats|*/memory/mcp) c=401; case "$u" in *oauth*) c=200 ;; esac ;;
  */cdn-cgi/*) c=$(cat "$BOX/explorateur" 2>/dev/null || echo 404) ;;
  */__scheduled) c=$(cat "$BOX/planifie" 2>/dev/null || echo 404) ;;
esac
case " $* " in *http_code*) printf %s "$c" ;; esac
[ "$c" != 000 ]`,
  node: `case "$*" in
  -p*) echo true ;;
  *model.js) mkdir -p "$MEMORY_DATA/model"; echo x >"$MEMORY_DATA/model/model.i8" ;;
  *wrangler.js*) cat "$BOX/etat-csm-sync.service" >"$BOX/etat-pendant-d1"; [ -f "$BOX/lent" ] && /bin/sleep 1; [ ! -f "$BOX/ko-d1" ] ;;
esac`,
};
const write = (p, s, mode) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); if (mode) fs.chmodSync(p, mode); };
function repo(root, tag) {
  write(path.join(root, 'memory-server', 'server.js'), `// ${tag}`); write(path.join(root, 'memory-server', 'scripts', 'model.js'), '');
  for (const f of ['service.env.exemple', 'csm-memoire.service']) write(path.join(root, 'memory-server', 'deploy', f), read(f));
  write(path.join(root, 'lib', 'memai', 'tools.js'), `// ${tag}`);
  write(path.join(root, 'sync-worker', 'src', 'index.js'), `// ${tag}`); write(path.join(root, 'sync-worker', 'src', 'memory-purge.js'), '');
  write(path.join(root, 'sync-worker', 'web', 'loader.html'), tag); write(path.join(root, 'sync-worker', 'schema.sql'), 'CREATE TABLE IF NOT EXISTS x (a);');
  return root;
}
// serveur factice : synchro en marche (ancien Worker, sans lib/), réglages faits
function box(t) {
  const b = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'csm-deploy-')));
  t.after(() => fs.rmSync(b, { recursive: true, force: true }));
  const bin = path.join(b, 'bin'), log = path.join(b, 'appels'), W = path.join(b, 'app', 'sync-worker');
  for (const [n, s] of Object.entries(SHIMS)) write(path.join(bin, n), `#!/usr/bin/env bash\nprintf '%s\\n' "\${QUI:-root} ${n} $*" >>"$BOX/appels"\n${s}\n`, 0o755);
  for (const d of ['etc/csm-memoire', 'opt', 'var/lib', 'systemd', 'maison', 'donnees']) fs.mkdirSync(path.join(b, d), { recursive: true });
  const src = read('installer.sh'), line = 'ETC=/etc/csm-memoire OPT=/opt/csm-memoire DATA=/var/lib/csm-memoire SYSTEMD=/etc/systemd/system';
  assert.equal(src.split(line).length, 2);
  write(path.join(b, 'installer.sh'), src.replace(line, `ETC=${b}/etc/csm-memoire OPT=${b}/opt/csm-memoire DATA=${b}/var/lib/csm-memoire SYSTEMD=${b}/systemd`), 0o755);
  write(path.join(W, 'src', 'index.js'), '// ancien'); write(path.join(W, 'web', 'loader.html'), 'ancien'); write(path.join(W, 'wrangler.toml'), '');
  write(path.join(W, '.dev.vars'), OTHER + '\n', 0o600);
  write(path.join(b, 'etat-csm-sync.service'), 'active\n'); write(path.join(b, 'etat-csm-memoire.service'), 'arrete\n'); write(log, '');
  write(path.join(b, 'etc/csm-memoire/deploiement.env'), `SYNC_UNIT=csm-sync.service\nSYNC_USER=csm\nSYNC_URL=http://127.0.0.1:8787\nSYNC_DIR=${W}\nSYNC_CONFIG=${W}/wrangler.toml\nSYNC_DATA=${b}/donnees\nMCP_URL=https://exemple.test/memory/mcp\n`, 0o600);
  const env = { ...process.env, BOX: b, PATH: bin + path.delimiter + process.env.PATH };
  const o = { b, W, env, log: () => fs.readFileSync(log, 'utf8'), clear: () => fs.writeFileSync(log, ''), p: (...x) => path.join(b, ...x), get: (...x) => fs.readFileSync(path.join(b, ...x), 'utf8'), has: (...x) => fs.existsSync(path.join(b, ...x)),
    sync: () => o.get('etat-csm-sync.service').trim(), flag: n => write(path.join(b, n), ''), vars: () => fs.readFileSync(path.join(W, '.dev.vars'), 'utf8'), code: () => fs.readFileSync(path.join(W, 'src', 'index.js'), 'utf8'), secret: () => /^MEMORY_SECRET=(.*)$/m.exec(o.get('etc/csm-memoire/service.env'))[1],
    run: (...a) => { const r = spawnSync('bash', [path.join(b, 'installer.sh'), ...a], { env, encoding: 'utf8', cwd: b }); return { rc: r.status, out: r.stdout + r.stderr }; },
    ok: (...a) => { const r = o.run(...a); assert.equal(r.rc, 0, a.join(' ') + ' : ' + r.out); return r.out; } };
  o.v1 = repo(o.p('source-1'), 'version 1'); o.v2 = repo(o.p('source-2'), 'version 2');
  return o;
}
const mode = p => (fs.statSync(p).mode & 0o777).toString(8);

test('service : compte à part, secret tiré au hasard et jamais affiché, fichiers fermés, unité et modèle posés ; relançable', POSIX, t => {
  const s = box(t), out = s.ok('service', s.v1), secret = s.secret();
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.equal(mode(s.p('etc/csm-memoire/service.env')), '600');
  assert.equal(mode(s.p('var/lib/csm-memoire')), '700');
  assert.match(s.log(), /^root useradd --system --user-group --no-create-home --shell \/usr\/sbin\/nologin csm-memoire$/m);
  assert.match(s.log(), /^csm-memoire node .*model\.js$/m, 'modèle posé sous le compte du service');
  assert.equal(s.get('opt/csm-memoire/courant/memory-server/server.js'), '// version 1');
  assert.match(s.get('systemd/csm-memoire.service'), /MemoryMax=3G/);
  const first = fs.readlinkSync(s.p('opt/csm-memoire/courant'));
  const out2 = s.ok('service', s.v2) + s.ok('service', s.v2);
  assert.equal(s.secret(), secret, 'secret gardé');
  assert.ok(!(out + out2).includes(secret) && !s.log().includes(secret), 'ni affiché ni en argument');
  assert.equal(s.log().match(/ useradd /g).length, 1);
  assert.equal(fs.readdirSync(s.p('opt/csm-memoire/versions')).length, 2, 'version en service et précédente seulement');
  assert.ok(!fs.existsSync(first));
  assert.equal(s.sync(), 'active'); assert.doesNotMatch(s.log(), /systemctl (stop|restart|start) csm-sync/, 'synchro jamais touchée');
  assert.equal(s.vars(), OTHER + '\n', 'rien donné au Worker');
});

test('service : nouvelle version muette → la précédente est remise en service', POSIX, t => {
  const s = box(t); s.ok('service', s.v1);
  write(path.join(s.v2, 'memory-server', 'server.js'), '// CASSE');
  assert.notEqual(s.run('service', s.v2).rc, 0);
  assert.equal(s.get('opt/csm-memoire/courant/memory-server/server.js'), '// version 1');
  assert.equal(s.get('etat-csm-memoire.service').trim(), 'active'); assert.equal(s.sync(), 'active');
});

test('activer, couper : seules les trois variables de la mémoire changent ; propriétaire et droits gardés ; relançable', POSIX, t => {
  const s = box(t); s.ok('service', s.v1);
  const want = `${OTHER}\nMEMORY_URL=http://127.0.0.1:8790\nMEMORY_SECRET=${s.secret()}\nMEMORY_MCP_URL=https://exemple.test/memory/mcp\n`;
  const out = s.ok('activer') + s.ok('activer');
  assert.equal(s.vars(), want); assert.equal(mode(path.join(s.W, '.dev.vars')), '600');
  assert.ok(!out.includes(s.secret()) && !out.includes('valeur-factice') && !s.log().includes(s.secret()));
  s.ok('couper'); assert.equal(s.vars(), OTHER + '\n');
  assert.deepEqual(fs.readdirSync(s.W).filter(f => f.startsWith('.dev.vars')), ['.dev.vars'], 'aucun reste');
  // droits plus larges : refermés ; fichier absent : créé fermé
  fs.chmodSync(path.join(s.W, '.dev.vars'), 0o664); s.ok('activer'); assert.equal(mode(path.join(s.W, '.dev.vars')), '640');
  fs.rmSync(path.join(s.W, '.dev.vars')); s.ok('activer');
  assert.equal(s.vars(), want.slice(OTHER.length + 1)); assert.equal(mode(path.join(s.W, '.dev.vars')), '640');
  assert.equal(s.sync(), 'active');
});

test('aucune commande lancée ne reçoit un secret en argument (trace complète du script)', { ...POSIX, skip: POSIX.skip || (!/^[5-9]/.test(spawnSync('bash', ['-c', 'echo $BASH_VERSION'], { encoding: 'utf8' }).stdout) && 'bash 5 attendu') }, t => {
  const s = box(t); s.ok('service', s.v1);
  const r = spawnSync('bash', ['-c', `exec 9>"${s.p('trace')}"; BASH_XTRACEFD=9 bash -x "${s.p('installer.sh')}" activer`], { env: s.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const lines = s.get('trace').split('\n').filter(l => (l.includes(s.secret()) || l.includes('valeur-factice')) && /^\++ /.test(l));
  assert.ok(lines.length > 0, 'trace utile');
  for (const l of lines) assert.match(l, /^\++ (local |printf |\[ |(ancien|neuf|secret)=)/, 'commande interne du shell seulement : ' + l.split(' ').slice(0, 2).join(' '));
});

test('activer : la synchro ne répond plus → variables retirées, synchro relancée, échec signalé', POSIX, t => {
  const s = box(t); s.ok('service', s.v1); s.flag('ko-sante');
  assert.notEqual(s.run('activer').rc, 0);
  assert.equal(s.vars(), OTHER + '\n'); assert.equal(s.sync(), 'active');
});

test('liens symboliques refusés dans les dossiers de la synchro ; cible intacte, synchro jamais arrêtée', POSIX, t => {
  for (const [what, actions] of [['.dev.vars', ['activer', 'couper']], ['src', ['worker']], ['web', ['worker']], ['../lib', ['worker']], ['wrangler.toml', ['schema']]]) {
    const s = box(t); s.ok('service', s.v1); s.clear();
    const at = path.join(s.W, what), goal = s.p('cible');
    if (['.dev.vars', 'wrangler.toml'].includes(what)) write(goal, 'intact'); else write(path.join(goal, 'index.js'), 'intact');
    fs.rmSync(at, { recursive: true, force: true }); fs.symlinkSync(goal, at);
    for (const a of actions) {
      const r = s.run(a, s.v2);
      assert.equal(r.rc, 1, what); assert.match(r.out, /lien symbolique refusé/, what);
    }
    assert.equal(fs.readFileSync(fs.statSync(goal).isFile() ? goal : path.join(goal, 'index.js'), 'utf8'), 'intact', what);
    assert.doesNotMatch(s.log(), /systemctl/, what);
  }
});

test('dossiers modifiables par le compte de la synchro : lus et écrits sous ce compte, jamais en root', POSIX, t => {
  const s = box(t); s.ok('service', s.v1);
  fs.chmodSync(s.W, 0o775); s.clear();
  s.ok('activer'); s.ok('worker', s.v1); s.ok('retour');
  assert.match(s.log(), /^root runuser -u csm -- cat .*\.dev\.vars$/m);
  assert.equal(s.log().match(/^root runuser -u csm -- sh -c/gm).length >= 4, true);
  assert.doesNotMatch(s.log(), /^root chown root:root .*\.csm-nouveau|^root chown root:csm/m);
  assert.equal(s.code(), '// ancien'); assert.equal(s.vars(), OTHER + '\n');
});

test('dossier du Worker à root, fichier .dev.vars au compte de la synchro : remplacé par root, droits gardés ; code toujours lu sous le compte de la synchro', POSIX, t => {
  const s = box(t); s.ok('service', s.v1);
  fs.chmodSync(path.join(s.W, '.dev.vars'), 0o660); s.clear(); // fichier pas réservé à root, dossier si
  s.ok('activer');
  assert.doesNotMatch(s.log(), /runuser -u csm/, 'le compte de la synchro ne peut pas écrire dans ce dossier');
  assert.equal(mode(path.join(s.W, '.dev.vars')), '640');
  s.ok('worker', s.v1);
  assert.match(s.log(), /^root runuser -u csm -- sh -c .*tar -cf/ms); assert.match(s.log(), /^root chown -R root:root .*\.csm-nouveau/m);
  assert.equal(s.code(), '// version 1');
});

test('worker : ancien code que le compte ne peut pas supprimer → remplacé quand même par renommage ; dossier fermé → refus avant tout arrêt', POSIX, t => {
  const s = box(t), old = path.join(s.W, 'src');
  fs.chmodSync(old, 0o555);
  s.ok('worker', s.v1); assert.equal(s.code(), '// version 1');
  for (const f of fs.readdirSync(s.W)) if (fs.statSync(path.join(s.W, f)).isDirectory()) fs.chmodSync(path.join(s.W, f), 0o755);
  fs.chmodSync(s.W, 0o555); s.clear();
  const r = s.run('worker', s.v2); fs.chmodSync(s.W, 0o755);
  assert.equal(r.rc, 1); assert.match(r.out, /ne peut pas écrire/); assert.doesNotMatch(s.log(), /systemctl/);
  assert.equal(s.code(), '// version 1');
});

test('autre compte : jamais lancé avec le terminal de root (setsid -w), quelle que soit l’action (AV-1)', POSIX, t => {
  const s = box(t); fs.chmodSync(s.W, 0o775);
  for (const a of [['service', s.v1], ['schema', s.v1], ['worker', s.v1], ['activer'], ['verifier'], ['apres-restauration'], ['couper'], ['retour'], ['retirer', 'EFFACER']]) s.ok(...a);
  assert.ok(s.log().match(/ setsid -w runuser -u /g).length > 10);
  assert.ok(!s.has('attaches'), s.has('attaches') && s.get('attaches'));
});

test('couper et retour : avertissement sur ce qui n’est plus possible pendant ce temps (SEC-3)', POSIX, t => {
  const s = box(t); s.ok('service', s.v1); s.ok('worker', s.v1); s.ok('activer');
  assert.match(s.ok('couper'), /ATTENTION[^\n]*fiches[\s\S]*« activer »/);
  assert.match(s.ok('retour'), /ATTENTION[\s\S]*ne peut plus désactiver[\s\S]*retirer EFFACER/);
});

test('worker : ancien code gardé, relançable sans perdre l’ancien, puis retour', POSIX, t => {
  const s = box(t); s.ok('service', s.v1); s.ok('worker', s.v1); s.ok('activer');
  assert.equal(s.code(), '// version 1'); assert.equal(s.get('app/lib/memai/tools.js'), '// version 1');
  assert.match(s.ok('worker', s.v1), /déjà en place/);
  assert.ok(!s.has('app/sync-worker/.csm-nouveau'));
  s.ok('retour');
  assert.equal(s.code(), '// ancien'); assert.equal(s.vars(), OTHER + '\n');
  assert.equal(s.get('etat-csm-memoire.service').trim(), 'arrete'); assert.equal(s.sync(), 'active');
});

test('worker : nouveau code muet → ancien code remis, synchro relancée', POSIX, t => {
  const s = box(t); s.ok('worker', s.v1);
  write(path.join(s.v2, 'sync-worker', 'src', 'index.js'), '// CASSE');
  assert.notEqual(s.run('worker', s.v2).rc, 0);
  assert.equal(s.code(), '// version 1'); assert.equal(s.sync(), 'active');
});

test('schema : base modifiée synchro arrêtée, sous son compte ; échec, relance refusée ou interruption : synchro relancée', POSIX, async t => {
  const s = box(t); s.ok('schema', s.v1);
  assert.equal(s.get('etat-pendant-d1').trim(), 'arrete'); assert.equal(s.sync(), 'active');
  assert.match(s.log(), /^csm node node_modules\/wrangler\/bin\/wrangler\.js d1 execute csm-sync --local --persist-to /m);
  s.flag('ko-d1');
  assert.notEqual(s.run('schema', s.v1).rc, 0); assert.equal(s.sync(), 'active');
  fs.rmSync(s.p('ko-d1')); s.flag('ko-restart-csm-sync.service');
  assert.notEqual(s.run('schema', s.v1).rc, 0); assert.equal(s.sync(), 'active');
  fs.rmSync(s.p('ko-restart-csm-sync.service')); s.flag('lent');
  const c = spawn('bash', [s.p('installer.sh'), 'schema', s.v1], { env: s.env, stdio: 'ignore' });
  while (s.sync() !== 'arrete') await new Promise(r => setTimeout(r, 10));
  c.kill('SIGTERM');
  const rc = await new Promise(r => c.on('exit', r));
  assert.notEqual(rc, 0); assert.equal(s.sync(), 'active');
});

const filled = s => { for (const d of ['a'.repeat(64), 'b'.repeat(64)]) write(s.p('var/lib/csm-memoire', d, 'ai', 'fiche.json'), '{}'); };
test('apres-restauration : options et accès coupés, fiches vidées (modèle gardé) synchro arrêtée ; échec : synchro relancée sans la mémoire', POSIX, t => {
  const s = box(t); s.ok('service', s.v1); s.ok('activer'); filled(s);
  s.ok('apres-restauration');
  assert.deepEqual(fs.readdirSync(s.p('var/lib/csm-memoire')), ['model']);
  assert.equal(s.get('etat-pendant-d1').trim(), 'arrete');
  for (const q of ['UPDATE csm_memory_opt SET enabled = 0', 'DELETE FROM csm_memory_tokens', 'DELETE FROM csm_oauth_grants', 'DELETE FROM csm_oauth_codes']) assert.ok(s.log().includes(q), q);
  assert.match(s.vars(), /MEMORY_URL=/); assert.deepEqual([s.sync(), s.get('etat-csm-memoire.service').trim()], ['active', 'active']);
  s.flag('ko-d1');
  assert.notEqual(s.run('apres-restauration').rc, 0);
  assert.equal(s.vars(), OTHER + '\n'); assert.equal(s.sync(), 'active');
});

test('retirer : confirmation exigée ; fiches, secret, service et variables effacés ; base en échec : le reste est fait, échec signalé', POSIX, t => {
  const s = box(t); s.ok('service', s.v1); s.ok('activer'); filled(s);
  assert.equal(s.run('retirer').rc, 1); assert.ok(s.has('var/lib/csm-memoire', 'a'.repeat(64)));
  s.flag('ko-d1');
  assert.equal(s.run('retirer', 'EFFACER').rc, 1);
  for (const p of ['var/lib/csm-memoire', 'etc/csm-memoire/service.env', 'systemd/csm-memoire.service', 'opt/csm-memoire/courant']) assert.ok(!s.has(p), p);
  assert.equal(s.vars(), OTHER + '\n'); assert.equal(s.sync(), 'active');
  fs.rmSync(s.p('ko-d1')); s.ok('retirer', 'EFFACER'); assert.equal(s.sync(), 'active');
});

test('verifier : tout « ok » après installation ; écoute publique ou tâches planifiées ouvertes : KO', POSIX, t => {
  const s = box(t); s.ok('service', s.v1); s.ok('activer');
  const out = s.ok('verifier');
  assert.doesNotMatch(out, /KO/); assert.ok(out.match(/^ok /gm).length >= 14);
  fs.writeFileSync(s.p('ecoute'), '0.0.0.0:8790'); fs.writeFileSync(s.p('planifie'), '200');
  fs.writeFileSync(s.p('explorateur'), '200');
  const r = s.run('verifier');
  assert.match(r.out, /KO {2}Worker : explorateur SQL local coupé/); assert.match(r.out, /KO {2}public : explorateur/);
  assert.equal(r.rc, 1); assert.match(r.out, /KO {2}service : écoute locale/); assert.match(r.out, /KO {2}public : tâches planifiées/);
});

test('réglages refusés : absents, modifiables par d’autres, adresse douteuse, sans root ; usage', POSIX, t => {
  const s = box(t), f = s.p('etc/csm-memoire/deploiement.env'), good = fs.readFileSync(f, 'utf8');
  assert.equal(s.run().rc, 2); assert.equal(s.run('service').rc, 2); assert.equal(s.run('autre').rc, 2);
  fs.chmodSync(f, 0o666); assert.match(s.run('couper').out, /modifiable que par lui/); fs.chmodSync(f, 0o600);
  for (const [a, b] of [['https://exemple.test', 'http://exemple.test'], ['/memory/mcp', '/memory/mcp#x'], ['http://127.0.0.1:8787', 'http://192.0.2.1:8787'], ['SYNC_USER=csm', 'SYNC_USER=csm-memoire'], ['SYNC_DIR=', 'SYNC_DIR=relatif']]) {
    fs.writeFileSync(f, good.replace(a, b)); assert.equal(s.run('couper').rc, 1, b);
  }
  fs.writeFileSync(f, good); s.env.FAUX_UID = '1000'; assert.match(s.run('couper').out, /sudo/); delete s.env.FAUX_UID;
  fs.rmSync(f); assert.match(s.run('couper').out, /manquant/);
  assert.equal(s.vars(), OTHER + '\n'); assert.doesNotMatch(s.log(), /systemctl/);
});

test('unité systemd : compte à part, mémoire plafonnée, relances espacées, disque en lecture seule, aucune sortie réseau', () => {
  const u = read('csm-memoire.service');
  for (const l of ['User=csm-memoire', 'MemoryMax=3G', 'RestartSec=5', 'Restart=on-failure', 'ProtectSystem=strict', 'StateDirectory=csm-memoire', 'StateDirectoryMode=0700', 'UMask=0077', 'IPAddressDeny=any', 'IPAddressAllow=127.0.0.1', 'InaccessiblePaths=-/run/dbus -/run/systemd/resolve -/run/systemd/private', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=', 'EnvironmentFile=/etc/csm-memoire/service.env']) assert.ok(u.split('\n').includes(l), l);
  // l'isolation protège les fichiers, pas d'une synchro compromise (SEC-4) : dit clairement
  assert.match(u, /une synchro compromise/); assert.match(fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8'), /synchro compromise/);
  // tas de Node et seuil de libération sous le plafond de l'unité
  const heap = Number(/--max-old-space-size=(\d+)/.exec(u)[1]), soft = Number(/^MEMORY_MAX_MB=(\d+)/m.exec(read('service.env.exemple'))[1]);
  assert.ok(soft < heap && heap < 3072);
  assert.match(read('service.env.exemple'), /^MEMORY_SPACE_MB=300$/m);
  assert.doesNotMatch(u, /^MemoryDenyWriteExecute/m); assert.doesNotMatch(u, /MEMORY_SECRET/);
});

test('explorateur SQL de wrangler dev : fermé dans l’exemple Caddy et la documentation (SEC-2)', () => {
  assert.match(read('Caddyfile.exemple'), /respond \/cdn-cgi\/\* 404/);
  const readme = fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8');
  assert.match(readme, /X_LOCAL_EXPLORER=false/); assert.match(readme, /\/cdn-cgi\/\*/);
});

test('fichiers livrés : ni secret, ni adresse IP publique, ni domaine réel ; shellcheck sans alerte s’il est là', () => {
  for (const f of fs.readdirSync(DEPLOY)) {
    const s = read(f);
    for (const ip of s.match(/\b\d{1,3}(\.\d{1,3}){3}\b/g) || []) assert.equal(ip, '127.0.0.1', f);
    assert.doesNotMatch(s, /[0-9a-f]{32}/, f); assert.doesNotMatch(s, /^MEMORY_SECRET=./m, f);
    for (const h of s.match(/https:\/\/[^\s'"/]+/g) || []) assert.match(h, /^https:\/\/(<ton-domaine>|\[A-Za-z0-9)/, f);
  }
  const r = spawnSync('shellcheck', [path.join(DEPLOY, 'installer.sh')], { encoding: 'utf8' });
  if (!r.error) assert.equal(r.status, 0, r.stdout);
});

test('version identique dans package.json, package-lock.json et le CHANGELOG ; documentation présente', () => {
  const root = path.join(__dirname, '..', '..'), txt = f => fs.readFileSync(path.join(root, f), 'utf8');
  const v = JSON.parse(txt('package.json')).version, lock = JSON.parse(txt('package-lock.json'));
  assert.deepEqual([lock.version, lock.packages[''].version, /^## \[(\d+\.\d+\.\d+)\]/m.exec(txt('CHANGELOG.md'))[1]], [v, v, v]);
  const readme = txt('README.md');
  // chaque action du script est documentée, avec l'exclusion de la sauvegarde et les réglages du Worker
  for (const a of ['service', 'schema', 'worker', 'activer', 'verifier', 'couper', 'retour', 'apres-restauration', 'retirer EFFACER', 'MEMORY_URL', 'MEMORY_SECRET', 'MEMORY_MCP_URL', 'CF-Connecting-IP', 'exclure `/var/lib/csm-memoire`']) assert.ok(readme.includes(a), a);
  for (const f of ['README.md', 'docs/index.html', 'docs/privacy.html', 'docs/guide.html', 'CHANGELOG.md']) assert.match(txt(f), /lisible par (le|votre) serveur/i, f);
});
