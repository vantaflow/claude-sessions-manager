'use strict';
// Tests unitaires du coffre : valeurs protégées (mode fichier), organisation Azure DevOps d'un dossier, vérification d'un PAT.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');

test('valeurs : enregistrées hors des métadonnées, relues, retirées', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coffre-'));
  const b = require('../lib/vault/backend').open(dir, { fileOnly: true });
  await b.put('aaaa1111', 'secret-très-long-1');
  await b.put('bbbb2222', 'autre');
  const again = require('../lib/vault/backend').open(dir, { fileOnly: true });
  const m = await again.load(['aaaa1111', 'bbbb2222']);
  assert.equal(m.get('aaaa1111'), 'secret-très-long-1');
  assert.ok(!fs.readFileSync(path.join(dir, 'vault-values.json'), 'utf8').includes('secret-très-long-1'), 'pas en clair');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'vault-values.json')).mode & 0o777, 0o600);
  await again.drop('bbbb2222');
  assert.equal((await require('../lib/vault/backend').open(dir, { fileOnly: true }).load(['aaaa1111', 'bbbb2222'])).has('bbbb2222'), false);
  // cibles (mode fichier : secrets.env des données, comme lib/secrets.js)
  await again.writeTarget({ env: 'MON_JETON_TEST' }, 'valeur-cible');
  assert.equal(await again.readTarget({ env: 'MON_JETON_TEST' }), 'valeur-cible');
  await again.removeTarget({ env: 'MON_JETON_TEST' });
  assert.equal(await again.readTarget({ env: 'MON_JETON_TEST' }), null);
  await assert.rejects(again.writeTarget({ env: 'PATH' }, 'x'), /refus/);
  fs.rmSync(dir, { recursive: true, force: true });
});

const { orgOf, verify } = require('../lib/vault/azure');
test('organisation Azure DevOps : https, ssh, visualstudio.com, worktree, sans remote', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'org-'));
  const repo = (name, url) => {
    const d = path.join(root, name); fs.mkdirSync(path.join(d, '.git'), { recursive: true });
    fs.writeFileSync(path.join(d, '.git', 'config'), `[core]\n\tbare = false\n${url ? `[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` : ''}`);
    return d;
  };
  assert.equal(orgOf(repo('a', 'https://Org-Une@dev.azure.com/Org-Une/Projet/_git/Depot')), 'Org-Une');
  assert.equal(orgOf(repo('b', 'git@ssh.dev.azure.com:v3/OrgDeux/Projet/Depot')), 'OrgDeux');
  assert.equal(orgOf(repo('c', 'https://orgtrois.visualstudio.com/Projet/_git/Depot')), 'orgtrois');
  assert.equal(orgOf(repo('d', 'orgquatre@vs-ssh.visualstudio.com:v3/orgquatre/Projet/Depot')), 'orgquatre');
  assert.equal(orgOf(repo('e', 'https://github.com/x/y.git')), '');
  assert.equal(orgOf(repo('f', '')), '');
  // sous-dossier d'un dépôt, puis worktree (.git fichier vers .git/worktrees/<nom>, commondir)
  const sub = path.join(root, 'a', 'src', 'lib'); fs.mkdirSync(sub, { recursive: true });
  assert.equal(orgOf(sub), 'Org-Une');
  const wtGit = path.join(root, 'a', '.git', 'worktrees', 'wt'); fs.mkdirSync(wtGit, { recursive: true });
  fs.writeFileSync(path.join(wtGit, 'commondir'), '../..\n');
  const wt = path.join(root, 'wt'); fs.mkdirSync(wt);
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${wtGit}\n`);
  assert.equal(orgOf(wt), 'Org-Une');
  assert.equal(orgOf(path.join(root, 'introuvable')), '');
  fs.rmSync(root, { recursive: true, force: true });
});

test('vérification d’un PAT : accepté, refusé (401, 203 vers la connexion), réseau coupé', async () => {
  const seen = [];
  const who = { authenticatedUser: { id: '3f2a9c1e-0000-4000-8000-000000000001', descriptor: 'Microsoft.IdentityModel.Claims.ClaimsIdentity;x' } };
  const anon = { authenticatedUser: { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', descriptor: 'System:PublicAccess;aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' } };
  const fake = (status, body = who) => async (url, o) => { seen.push({ url, auth: o.headers.Authorization }); if (status === 'err') throw new Error('réseau'); return { status, json: async () => body }; };
  assert.equal(await verify('MonOrg', 'pat1', { fetch: fake(200) }), 'ok');
  assert.equal(await verify('MonOrg', 'pat1', { fetch: fake(200, anon) }), 'refused', 'connexion anonyme : PAT refusé');
  assert.equal(seen[0].url, 'https://dev.azure.com/MonOrg/_apis/connectionData');
  assert.equal(seen[0].auth, 'Basic ' + Buffer.from(':pat1').toString('base64'));
  assert.equal(await verify('MonOrg', 'pat1', { fetch: fake(401) }), 'refused');
  assert.equal(await verify('MonOrg', 'pat1', { fetch: fake(203) }), 'refused');
  assert.equal(await verify('MonOrg', 'pat1', { fetch: fake('err') }), 'error');
  assert.equal(await verify('../x', 'pat1', { fetch: fake(200) }), 'error', 'organisation invalide : aucun appel');
});

test('sessions : secrets du coffre donnés par variable (PAT rangé en « secret » compris) et listés dans le contexte, sans valeur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coffre-ses-'));
  const prev = process.env.CSM_SECRETS_FILE_ONLY; process.env.CSM_SECRETS_FILE_ONLY = '1';
  try {
    const b = require('../lib/vault/backend').open(dir, { fileOnly: true });
    await b.put('aaaaaaaaaaaa', 'jeton-turso-123');
    await b.put('bbbbbbbbbbbb', 'pat-azure-456');
    await b.put('cccccccccccc', 'sonar-789');
    await b.put('dddddddddddd', 'sonar-recu-012');
    const ok = { 'Org-Une': { ok: true, at: Date.now() } };
    fs.writeFileSync(path.join(dir, 'vault.json'), JSON.stringify({ items: [
      { id: 'aaaaaaaaaaaa', name: 'Turso R/W', kind: 'secret', targets: { env: 'TURSO_AUTH_TOKEN' }, applied: true, orgs: {} },
      // PAT rangé en secret libre, variable déjà prise sur la machine par une autre valeur (cible en attente)
      { id: 'bbbbbbbbbbbb', name: 'PAT Azure DevOps', kind: 'secret', targets: { env: 'AZURE_DEVOPS_PAT' }, applied: false, targetBlocked: true, orgs: ok },
      { id: 'cccccccccccc', name: 'SONAR', kind: 'secret', targets: { keychain: 'sonar' }, applied: false, orgs: {} },
      // reçu d'un Mac avec trousseau + variable d'un service : hors macOS le trousseau est sans effet, la variable est posée seule
      { id: 'dddddddddddd', name: 'Sonar du Mac', kind: 'secret', targets: { keychain: 'sonar-mac', env: 'SONAR_TOKEN' }, applied: false, orgs: {} },
    ], map: { orgs: { 'Org-Une': 'bbbbbbbbbbbb' }, folders: {}, def: '', updated: 1 } }));
    const ctx = { route() { }, json() { }, readBody() { }, DATA: dir, IS_MAC: false, IS_WIN: false, getSettings: () => ({}) };
    require('../lib/vault')(ctx);
    require('../lib/csmcontext')(ctx);
    await ctx.vault.ready; await new Promise(r => setTimeout(r, 200));
    const repo = path.join(dir, 'depot'); fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.git', 'config'), '[remote "origin"]\n\turl = https://dev.azure.com/Org-Une/P/_git/D\n');
    const az = { id: 's1', name: 'az', cwd: repo }, perso = { id: 's2', name: 'perso', cwd: dir };
    assert.deepEqual(ctx.vaultEnv(az), { TURSO_AUTH_TOKEN: 'jeton-turso-123', SONAR_TOKEN: 'sonar-recu-012', AZURE_DEVOPS_PAT: 'pat-azure-456', AZURE_DEVOPS_EXT_PAT: 'pat-azure-456' });
    assert.deepEqual(ctx.vaultEnv(perso), { TURSO_AUTH_TOKEN: 'jeton-turso-123', SONAR_TOKEN: 'sonar-recu-012' });
    const cAz = ctx.csmContext(az), cPerso = ctx.csmContext(perso);
    assert.match(cAz, /« Turso R\/W » → `TURSO_AUTH_TOKEN` ; « Sonar du Mac » → `SONAR_TOKEN` ; « PAT Azure DevOps » → `AZURE_DEVOPS_PAT` et `AZURE_DEVOPS_EXT_PAT`/);
    assert.match(cAz, /pas donnés à cette session : « SONAR »/);
    assert.match(cPerso, /pas donnés à cette session : « PAT Azure DevOps », « SONAR »/);
    for (const c of [cAz, cPerso]) assert.doesNotMatch(c, /jeton-turso|pat-azure|sonar-789|sonar-recu/, 'aucune valeur dans le contexte');
    ctx.salonsOf = () => [{ name: 'salon' }];
    assert.match(ctx.csmContext(az), /partagée avec un autre utilisateur, le coffre de CSM ne lui est pas donné/);
  } finally {
    if (prev === undefined) delete process.env.CSM_SECRETS_FILE_ONLY; else process.env.CSM_SECRETS_FILE_ONLY = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('back-office : code TOTP du moment (RFC 6238) calculé avec le secret du coffre, jamais le secret', () => {
  const { totp } = require('../lib/vault/totp');
  const S = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // « 12345678901234567890 » en base32 (vecteurs de la RFC 6238, SHA-1)
  assert.equal(totp(S, 59000), '287082');
  assert.equal(totp(S, 1111111109000), '081804');
  assert.equal(totp(S, 2000000000000), '279037');
  assert.equal(totp('abc', 59000), '', 'secret trop court : rien');
});

test('coffre : valeurs relues après un premier échec au démarrage (PowerShell lent), plus de « PAT inconnu »', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coffre-relu-'));
  const prev = process.env.CSM_SECRETS_FILE_ONLY; process.env.CSM_SECRETS_FILE_ONLY = '1';
  try {
    const id = 'abcdef012345', VALUES = path.join(dir, 'vault-values.json');
    await require('../lib/vault/backend').open(dir, { fileOnly: true }).put(id, 'pat-relu');
    fs.writeFileSync(path.join(dir, 'vault.json'), JSON.stringify({ items: [{ id, name: 'PAT', kind: 'azure-pat', targets: {}, orgs: {} }] }));
    const good = fs.readFileSync(VALUES); fs.writeFileSync(VALUES, '{illisible'); // premier chargement en échec
    const routes = [];
    const ctx = { route: (m, re, fn) => routes.push({ m, re, fn }), json: (res, code, body) => Object.assign(res, { code, body }), readBody: async () => ({}), DATA: dir, IS_MAC: false, IS_WIN: false, getSettings: () => ({}) };
    require('../lib/vault')(ctx);
    await new Promise(r => setTimeout(r, 50));
    fs.writeFileSync(VALUES, good); // valeurs de nouveau lisibles (PowerShell revenu)
    const url = `/api/vault/${id}/check`, r = routes.find(x => x.m === 'POST' && x.re.test(url)), res = {};
    await r.fn({ req: {}, res, m: url.match(r.re) });
    assert.notEqual(res.code, 404, JSON.stringify(res.body));
  } finally {
    if (prev === undefined) delete process.env.CSM_SECRETS_FILE_ONLY; else process.env.CSM_SECRETS_FILE_ONLY = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Lot P0 (S-01) : une session libre ne reçoit aucune incitation à passer par Chantier ; la méthode reste disponible
// à la demande, et la couper ne retire que sa ligne (le coffre et les autres consignes restent identiques)
test('contexte des sessions : Chantier disponible à la demande, jamais proposé d’office ; coupé, seule sa ligne disparaît', () => {
  const OLD = '- Développement : méthode Chantier disponible (`/chantier <besoin>` pour démarrer ou reprendre) : cadrer, concevoir, découper, réaliser (barrière après chaque story), auditer (agents indépendants), corriger, vérifier, livrer, documents dans `docs/chantiers/<nom>/`. Pour un développement de plus de quelques lignes, propose-la à l\'utilisateur ; les étapes se lancent aussi par `/chantier:<étape>`.';
  const INCITE = /propose-la|plus de quelques lignes|propose(-la)? à l'utilisateur/;
  let st = {};
  const ctx = { route() { }, json() { }, readBody() { }, getSettings: () => ({ ...st }), PORT: 7890 };
  require('../lib/csmcontext')(ctx);
  const s = { id: 's1', name: 'libre', cwd: os.tmpdir() };
  const on = ctx.csmContext(s);
  st = { chantier: false };
  const off = ctx.csmContext(s);
  assert.match(on, /`\/chantier <besoin>`/);
  assert.match(on, /à la demande/);
  assert.doesNotMatch(on, INCITE, 'aucune incitation, Chantier actif');
  assert.doesNotMatch(off, INCITE, 'aucune incitation, Chantier coupé');
  assert.ok(!off.includes('Chantier') && !off.includes('/chantier'), 'coupé : aucune mention de Chantier');
  const line = on.split('\n').filter(l => l.includes('/chantier'));
  assert.equal(line.length, 1, 'une seule ligne Chantier');
  assert.deepEqual(on.split('\n').filter(l => !l.includes('/chantier')), off.split('\n'), 'le reste du contexte est identique');
  assert.ok(Buffer.byteLength(line[0]) < Buffer.byteLength(OLD), 'ligne plus courte que l’ancienne');
  assert.ok(Buffer.byteLength(on) <= 9000, 'budget du contexte de démarrage');
});
