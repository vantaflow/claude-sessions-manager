'use strict';
// Suppression sûre (lib/saferm.js) : ce qu'elle refuse, et ce qu'elle efface. À lancer dans la cage ou en CI.
// Chemins réels (racine, dossier personnel) : seulement check() et protectedDir(), qui ne suppriment rien. remove() n'est
// appelé qu'à travers del(), qui exige une cible sous le dossier temporaire du test.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { guard, refuse } = require('./wipe-guard');
const { createRemover, protectedDir, PERSONAL } = require('../lib/saferm');

const TMP = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'csm-saferm-')), HOME = path.join(TMP, 'home'), IS_WIN = process.platform === 'win32';
fs.mkdirSync(HOME);
guard({ home: HOME, root: TMP });
const put = (p, txt = 'x') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); return p; };
const link = (to, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(to, at, IS_WIN ? 'junction' : 'dir'); return at; };
const H = (...a) => path.join(HOME, ...a), on = (...ps) => createRemover({ home: HOME, expected: ps.map(p => (typeof p === 'string' ? { path: p } : p)) });
const del = (r, p) => { guard({ home: HOME, root: TMP, targets: [p] }); return r.remove(p); };
before(() => assert.ok(fs.existsSync(HOME)));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('garde des tests : refuse hors cage et hors CI, avec le vrai dossier personnel, ou une cible hors du test', () => {
  const o = { home: HOME, root: TMP };
  assert.match(refuse({ ...o, env: {} }), /hors de la cage/);
  assert.match(refuse({ ...o, home: os.userInfo().homedir, env: { CI: '1' } }), /vrai dossier personnel/);
  assert.match(refuse({ ...o, targets: [path.join(os.tmpdir(), 'ailleurs')], env: { CSM_CAGE: '1' } }), /hors du dossier du test/);
  assert.match(refuse({ ...o, root: path.parse(TMP).root, env: { CSM_CAGE: '1' } }), /hors du dossier temporaire/);
  assert.equal(refuse({ ...o, env: { CI: '1' } }), '');
});

test('refusé (contrôle seul) : vide, relatif, « .. », racine, dossier personnel et ses parents, même attendus', () => {
  const root = path.parse(HOME).root, mine = os.userInfo().homedir;
  for (const p of ['', undefined, null, 'a/b', '.', '..', H('x') + path.sep, HOME + path.sep + 'a' + path.sep + '..', H('x\0y'), root, HOME, TMP, path.dirname(TMP), mine, path.dirname(mine), path.join(root, 'Applications')]) {
    assert.ok(on({ path: p }).check(p), String(p));
  }
});

test('refusé : dossiers personnels usuels (casse comprise), OneDrive, chemin réseau', async () => {
  for (const n of [...PERSONAL, 'documents', 'OneDrive', 'OneDrive - Exemple', 'OneDrive/Documents']) assert.equal(protectedDir(H(...n.split('/')), HOME), 'personnel', n);
  put(H('Documents', 'these.txt')); assert.equal((await del(on(H('Documents')), H('Documents'))).refused, 'personnel'); assert.ok(fs.existsSync(H('Documents', 'these.txt')));
  assert.equal(protectedDir(H('Documents', 'Kalyxo Drive'), HOME), '');
  assert.ok(protectedDir('//serveur/partage/x', HOME));
});

test('refusé : hors de la liste attendue, y compris un parent ou un enfant d’une cible attendue', async () => {
  put(H('Kalyxo Drive', 'sous', 'a.txt')); put(H('autre', 'b.txt'));
  const r = on(H('Kalyxo Drive', 'sous'));
  for (const p of [H('autre'), H('Kalyxo Drive'), H('Kalyxo Drive', 'sous', 'a.txt')]) assert.equal((await del(r, p)).refused, 'inattendu');
  assert.ok(fs.existsSync(H('Kalyxo Drive', 'sous', 'a.txt')) && fs.existsSync(H('autre', 'b.txt')));
});

test('refusé : dépôt git, et dossier à l’intérieur d’un dépôt ; accepté si l’entrée le dit', async () => {
  put(H('code', 'depot', '.git', 'HEAD')); put(H('code', 'depot', 'partage', 'a.txt'));
  put(H('fichier-git', '.git'), 'gitdir: ailleurs');
  for (const p of [H('code', 'depot'), H('code', 'depot', 'partage'), H('fichier-git')]) assert.equal((await del(on(p), p)).refused, 'depot', p);
  assert.ok(fs.existsSync(H('code', 'depot', 'partage', 'a.txt')));
  assert.equal((await del(on({ path: H('fichier-git'), repo: true }), H('fichier-git'))).ok, true);
});

test('lien : jamais traversé ; une cible qui est un lien perd le lien seul ; liens internes : leur contenu reste', async () => {
  put(H('precieux', 'sous', 'garde.txt'));
  link(H('precieux'), H('lien'));
  assert.equal((await del(on(H('lien', 'sous')), H('lien', 'sous'))).refused, 'lien');
  assert.equal((await del(on(H('lien')), H('lien'))).ok, true);
  assert.ok(!fs.existsSync(H('lien')) && fs.existsSync(H('precieux', 'sous', 'garde.txt')));
  put(H('a-effacer', 'x', 'y.txt')); link(H('precieux'), H('a-effacer', 'x', 'vers')); link(H('absent'), H('a-effacer', 'mort'));
  assert.equal((await del(on(H('a-effacer')), H('a-effacer'))).ok, true);
  assert.ok(!fs.existsSync(H('a-effacer')) && fs.existsSync(H('precieux', 'sous', 'garde.txt')));
  link(HOME, path.join(TMP, 'maison-bis')); // mène au dossier personnel
  assert.equal(protectedDir(path.join(TMP, 'maison-bis'), HOME), 'personnel');
});

test('enfants choisis par leur nom ; lecture seule ; cible absente = succès', async () => {
  for (const n of ['csm-uploads', 'csm-quota-1', 'autre']) put(H('tmp', n, 'f'));
  const r = on({ path: H('tmp'), match: /^csm-(uploads|quota-.*)$/ });
  assert.equal((await del(r, H('tmp'))).refused, 'inattendu'); assert.equal((await del(r, H('tmp', 'autre'))).refused, 'inattendu');
  for (const n of ['csm-uploads', 'csm-quota-1']) assert.equal((await del(r, H('tmp', n))).ok, true);
  assert.deepEqual(fs.readdirSync(H('tmp')), ['autre']);
  put(H('ro', 'd', 'f')); fs.chmodSync(H('ro', 'd', 'f'), 0o400); if (!IS_WIN) fs.chmodSync(H('ro', 'd'), 0o500);
  assert.equal((await del(on(H('ro')), H('ro'))).ok, true); assert.ok(!fs.existsSync(H('ro')));
  assert.equal((await del(on(H('jamais-vu', 'x')), H('jamais-vu', 'x'))).ok, true);
});

// ---------------------------------------------------------------- revues (sécurité et accidents)
test('dossiers synchronisés par un autre service : rien effacé dedans (la suppression partirait sur les autres machines)', async () => {
  for (const s of ['Library/Mobile Documents/com~apple~CloudDocs/Kalyxo Drive', 'Library/CloudStorage/GoogleDrive-x@y/Mon Drive/Kalyxo Drive', 'Dropbox/Kalyxo Drive', 'Dropbox (Travail)/a', 'OneDrive - Exemple/Kalyxo Drive', 'Google Drive/x', 'My Drive/x', 'Nextcloud/x', 'SynologyDrive/x']) {
    const p = H(...s.split('/')); put(path.join(p, 'a.txt'));
    assert.equal((await del(on(p), p)).refused, 'nuage', s); assert.ok(fs.existsSync(path.join(p, 'a.txt')), s);
  }
  // dossier d'un service reconnu à la marque qu'il y laisse, où qu'il soit
  for (const mark of ['.stfolder', '.dropbox', '.tmp.driveupload', '.sync_0a1b2c.db', '.nextcloudsync.log']) { put(H('svc' + mark, mark)); put(H('svc' + mark, 'sous', 'a')); const p = H('svc' + mark, 'sous'); assert.equal((await del(on(p), p)).refused, 'nuage', mark); }
  // « Bureau et Documents » d'iCloud
  put(H('Documents', 'Kalyxo Drive', 'a')); const d = H('Documents', 'Kalyxo Drive'); assert.equal(on(d).check(d), '');
  link(H('Documents'), H('Library', 'Mobile Documents', 'com~apple~CloudDocs', 'Documents')); assert.equal(on(d).check(d), 'nuage');
  // emplacement choisi pour OneDrive ou Dropbox (Windows, macOS)
  put(H('ailleurs-od', 'part', 'a')); const o = H('ailleurs-od', 'part'); assert.equal(on(o).check(o), '');
  assert.equal(createRemover({ home: HOME, expected: [{ path: o }], env: { OneDriveCommercial: H('ailleurs-od') } }).check(o), 'nuage');
  put(H('.dropbox', 'info.json'), JSON.stringify({ personal: { path: H('ailleurs-od') } })); assert.equal(on(o).check(o), 'nuage'); fs.rmSync(H('.dropbox'), { recursive: true });
});

test('autre disque : refusé avant, et jamais parcouru s’il est monté à l’intérieur', async t => {
  const p = put(H('disque', 'x', 'precieux')), dir = H('disque', 'x'), real = fs.lstatSync; put(H('disque', 'y'));
  t.mock.method(fs, 'lstatSync', (q, ...a) => { const s = real(q, ...a); if (String(q).startsWith(dir)) Object.defineProperty(s, 'dev', { value: s.dev + 1 }); return s; });
  assert.match(on(dir).check(dir), /montage|nuage/);
  const r = await del(on(H('disque')), H('disque')); assert.equal(r.ok, false); assert.ok(r.left); assert.ok(fs.existsSync(p)); assert.ok(!fs.existsSync(H('disque', 'y')));
});

test('cible sur un autre disque que le dossier personnel, même sans point de montage visible : refusée ; acceptée si l’entrée le dit', async t => {
  const p = path.dirname(put(H('vol', 'partage', 'a'))), real = fs.statSync; t.mock.method(fs, 'statSync', (q, ...a) => { const s = real(q, ...a); if (String(q).startsWith(H('vol'))) Object.defineProperty(s, 'dev', { value: s.dev + 1 }); return s; });
  t.mock.method(fs, 'lstatSync', ((r) => (q, ...a) => { const s = r(q, ...a); if (String(q).startsWith(H('vol'))) Object.defineProperty(s, 'dev', { value: s.dev + 1 }); return s; })(fs.lstatSync));
  assert.equal((await del(on(p), p)).refused, 'nuage'); assert.ok(fs.existsSync(p)); assert.equal(on({ path: p, anyVolume: true }).check(p), '');
});

test('dépôt git plusieurs dossiers au-dessus, ou caché dans la cible quand l’entrée l’exige', async () => {
  put(H('mono', '.git', 'HEAD')); put(H('mono', 'a', 'b', 'c', 'f')); const p = H('mono', 'a', 'b', 'c'); assert.equal((await del(on(p), p)).refused, 'depot'); assert.ok(fs.existsSync(p));
  put(H('dev', 'projet', '.git', 'HEAD')); put(H('dev', 'projet', 'code.js')); assert.equal((await del(on({ path: H('dev'), noGit: true }), H('dev'))).refused, 'depot-dedans'); assert.ok(fs.existsSync(H('dev', 'projet', 'code.js')));
});

test('dossier échangé contre un lien pendant le parcours : la cible du lien reste entière', async t => {
  put(H('tmp2', 'csm-uploads', 'sous', 'f')); put(H('victime', 'precieux')); const sous = H('tmp2', 'csm-uploads', 'sous'), real = fs.readdirSync; let done = false;
  t.mock.method(fs, 'readdirSync', (p, ...a) => { if (p === sous && !done) { done = true; fs.renameSync(sous, H('ote')); fs.symlinkSync(H('victime'), sous, IS_WIN ? 'junction' : 'dir'); } return real(p, ...a); });
  await del(on({ path: H('tmp2'), match: /^csm-uploads$/ }), H('tmp2', 'csm-uploads')); assert.ok(done); assert.ok(fs.existsSync(H('victime', 'precieux')));
});

test('propriétaire : ce qui appartient à un autre compte n’est jamais effacé', { skip: IS_WIN }, async t => {
  put(H('tmp3', 'csm-uploads', 'f')); const p = H('tmp3', 'csm-uploads'), real = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (q, ...a) => { const s = real(q, ...a); if (q === p) s.uid = 12345; return s; });
  assert.equal((await del(on({ path: H('tmp3'), match: /^csm-uploads$/ }), p)).refused, 'proprietaire');
});

test('dossiers du système et des autres comptes refusés ; illisible n’est pas « absent »', t => {
  if (!IS_WIN) for (const p of ['/Users/Shared', '/opt/homebrew', '/usr/local', '/private/var', '/Library/x', path.join(path.dirname(os.userInfo().homedir), 'autre')]) assert.ok(on(p).check(p), p);
  const p = H('ferme', 'x'), real = fs.lstatSync; put(path.join(p, 'a'));
  t.mock.method(fs, 'lstatSync', (q, ...a) => { if (q === p) throw Object.assign(new Error('x'), { code: 'EACCES' }); return real(q, ...a); });
  return del(on(p), p).then(r => assert.deepEqual(r, { ok: false, refused: 'illisible' }));
});

test('liens internes vers l’extérieur comptés ; temps borné quand tout résiste', async t => {
  put(H('li', 'a')); put(H('li', 'dedans', 'b')); link(H('precieux'), H('li', 'dehors')); link(H('li', 'dedans'), H('li', 'interne'));
  assert.deepEqual(await del(on(H('li')), H('li')), { ok: true, links: 1 });
  for (let i = 0; i < 30; i++) put(H('dur', 'f' + i)); const real = fs.unlinkSync; t.mock.method(fs, 'unlinkSync', p => { if (String(p).startsWith(H('dur'))) throw Object.assign(new Error('x'), { code: 'EBUSY' }); return real(p); });
  const t0 = Date.now(), r = await del(createRemover({ home: HOME, expected: [{ path: H('dur') }], budgetMs: 1500 }), H('dur')); assert.equal(r.left, 30); assert.ok(Date.now() - t0 < 5000);
});

test('dossier temporaire ou personnel atteint par un lien (TMPDIR de macOS) : reconnu sous ses deux formes', { skip: IS_WIN }, async () => {
  put(path.join(TMP, 'vrai', 'tmp', 'csm-uploads', 'f')); put(path.join(TMP, 'vrai', 'maison', 'part', 'f')); put(path.join(TMP, 'vrai', 'maison', 'd', 'x')); link(path.join(TMP, 'vrai'), path.join(TMP, 'alias'));
  const R = (home, tmp, p, o) => createRemover({ home, tmp, expected: [{ path: p, ...o }] }), A = (...a) => path.join(TMP, 'alias', ...a), V = (...a) => path.join(TMP, 'vrai', ...a);
  for (const p of [A('tmp', 'csm-uploads'), V('tmp', 'csm-uploads'), A('maison', 'part'), V('maison', 'part')]) assert.equal(R(A('maison'), A('tmp'), p).check(p), '', p);
  assert.ok(R(V('maison'), V('tmp'), A('maison', 'part')).check(A('maison', 'part')), 'autre lien, non annoncé : jamais traversé');
  assert.equal(R(A('maison'), A('tmp'), V('maison')).check(V('maison')), 'personnel');
  // comme sur macOS : /var est un lien, /private/var un dossier du système
  if (process.platform === 'darwin') { const t = fs.realpathSync(os.tmpdir()), short = t.replace(/^\/private/, ''), h = path.join(short, path.basename(TMP), 'home'), p = put(H('vv', 'f')); if (short !== t && fs.existsSync(h)) assert.equal(R(h, short, p).check(p), ''); }
  assert.equal((await del(R(A('maison'), A('tmp'), V('maison', 'part')), V('maison', 'part'))).ok, true);
});

test('marque d’un service de fichiers à l’intérieur : seul le dossier qui la porte est gardé, le reste part ; noms de services, accents et numéros', async () => {
  put(H('cible', 'a', 'b', '.stfolder', 'x')); put(H('cible', 'a', 'b', 'garde')); put(H('cible', 'a', 'c')); put(H('cible', 'x'));
  assert.deepEqual(await del(on(H('cible')), H('cible')), { ok: false, left: 1, clouds: 1 }); assert.ok(fs.existsSync(H('cible', 'a', 'b', 'garde')) && !fs.existsSync(H('cible', 'a', 'c')) && !fs.existsSync(H('cible', 'x')));
  assert.equal((await del(on(H('cible', 'a', 'b')), H('cible', 'a', 'b'))).refused, 'nuage', 'le dossier marqué lui-même');
  assert.deepEqual(await del(on({ path: H('cible'), match: /^a$/, inside: true }), H('cible', 'a')), { ok: true }, 'données de Kalyxo : une marque dedans est une copie');
  for (const n of ['iCloud Drive', 'GoogleDrive', 'Jottacloud', 'Koofr', 'Filen', 'Internxt', 'HiDrive', 'MagentaCLOUD', 'Amazon Drive', 'Egnyte', 'SpiderOak Hive', 'Sync.com', 'Cozy Drive', 'NextCloud2', 'kDrive2', 'hubiC', 'Drive', 'Tresors', 'Drives partagés'.normalize('NFD')]) assert.equal(on(H(n, 'p')).check(H(n, 'p')), 'nuage', n);
  for (const n of ['boxe', 'driver', 'synchro']) assert.equal(on(H(n, 'p')).check(H(n, 'p')), '', n);
});

test('dossier illisible au fond : ne fait rien refuser ; droits rendus, tout part ; un dépôt qui s’y cachait est gardé', { skip: IS_WIN }, async () => {
  put(H('ill', 'z', 'a')); put(H('ill', 'b')); fs.chmodSync(H('ill', 'z'), 0); assert.deepEqual(await del(on({ path: H('ill'), noGit: true }), H('ill')), { ok: true });
  put(H('ilg', 'z', '.git', 'HEAD')); put(H('ilg', 'z', 'code.js')); put(H('ilg', 'b')); fs.chmodSync(H('ilg', 'z'), 0); assert.deepEqual(await del(on({ path: H('ilg'), noGit: true }), H('ilg')), { ok: false, left: 1, repos: 1 }); assert.ok(fs.existsSync(H('ilg', 'z', 'code.js')) && !fs.existsSync(H('ilg', 'b')));
});

test('lien mort vers l’extérieur compté ; lien interne dont la cible vient d’être effacée, non', { skip: IS_WIN }, async () => {
  put(H('ll', 'debug', 'a.txt')); fs.symlinkSync(H('ll', 'debug', 'a.txt'), H('ll', 'debug', 'latest')); assert.deepEqual(await del(on(H('ll')), H('ll')), { ok: true });
  put(H('lm', 'a')); fs.symlinkSync('/Volumes/absent/skills', H('lm', 'skills')); assert.deepEqual(await del(on(H('lm')), H('lm')), { ok: true, links: 1 });
});

test('fichiers en lecture seule : droits rendus tout de suite, sans entamer le temps imparti', { skip: IS_WIN }, async () => {
  for (let i = 0; i < 40; i++) { put(H('lots', 'd' + i, 'f')); fs.chmodSync(H('lots', 'd' + i), 0o500); }
  const t0 = Date.now(); assert.equal((await del(createRemover({ home: HOME, expected: [{ path: H('lots') }], budgetMs: 500 }), H('lots'))).ok, true); assert.ok(Date.now() - t0 < 1500);
});

test('preuve de présence : Touch ID et Windows Hello ; annulée, en erreur ou absente = non', async () => {
  const P = require('../electron/presence'), mac = o => P({ platform: 'darwin', prefs: { canPromptTouchID: () => true, promptTouchID: async () => { }, ...o } }), win = out => P({ platform: 'win32', ps: async () => out });
  assert.equal(await mac().kind(), 'touchid'); assert.equal(await mac().verify('x'), true); assert.equal(await mac({ promptTouchID: async () => { throw new Error('annulé'); } }).verify('x'), false); assert.equal(await mac({ canPromptTouchID: () => false }).kind(), '');
  assert.equal(await win('Available').kind(), 'hello'); assert.equal(await win('DeviceNotPresent').kind(), ''); assert.equal(await win('Verified').verify('x'), true); for (const x of ['Canceled', '', 'Verified\nerreur']) assert.equal(await win(x).verify('x'), false);
  assert.equal(await P({ platform: 'linux' }).kind(), ''); assert.equal(await P({ platform: 'linux' }).verify('x'), false);
});

test('dossier temporaire mal réglé (racine, ou dossier qui contient le dossier personnel) : n’élargit rien (contrôle seul)', { skip: IS_WIN }, () => {
  const up = path.dirname(os.userInfo().homedir), chk = (p, tmp) => createRemover({ home: HOME, tmp, expected: [{ path: p }] }).check(p); assert.equal(chk('/usr/local/x', '/'), 'systeme'); assert.equal(chk(path.join(up, 'autre'), up), 'systeme'); assert.equal(chk(path.join(up, 'autre'), '/'), 'systeme');
});

test('Windows PowerShell 5.1 : PSModulePath de PowerShell 7 jamais transmis, à aucun appel', () => {
  const { psEnv } = require('../lib/psenv'); assert.deepEqual(psEnv({ PATH: 'x', PSModulePath: 'y', psmodulepath: 'z' }), { PATH: 'x' }); assert.ok(!Object.keys(psEnv()).some(k => /^psmodulepath$/i.test(k)));
  const root = path.join(__dirname, '..'), files = [path.join(root, 'server.js'), ...['lib', 'electron', 'bin'].flatMap(d => fs.readdirSync(path.join(root, d), { recursive: true }).filter(f => f.endsWith('.js')).map(f => path.join(root, d, f)))];
  const calls = files.filter(f => /['"`]powershell(\.exe)?['"`]/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(root, f).split(path.sep).join('/')).sort();
  assert.deepEqual(calls, ['bin/csm.js', 'electron/presence.js', 'lib/erase.js', 'lib/machineid.js', 'lib/party/vibe-setup.js', 'lib/secrets.js', 'lib/sleep.js', 'lib/uninstall.js', 'lib/vault/backend.js', 'lib/windefender.js', 'server.js'], 'nouvel appel à PowerShell : lui passer psEnv, puis l’ajouter ici');
  for (const f of calls) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /env: psEnv\(|psEnv\(\{ \.\.\.process\.env/, f);
});
