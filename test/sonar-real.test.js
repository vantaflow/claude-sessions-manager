'use strict';
// Analyse Sonar avec le vrai moteur (téléchargé : ~250 Mo) : lancé seulement avec CSM_SONAR_REAL=1
//   CSM_SONAR_REAL=1 node --test test/sonar-real.test.js
// Un serveur CSM isolé installe le moteur, puis un tour de Claude (simulé par les hooks) écrit du code défectueux
// en JavaScript et en C# dans un dépôt git : la fin du tour est refusée avec les problèmes Sonar des lignes écrites.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const REAL = process.env.CSM_SONAR_REAL === '1';
const ROOT = path.join(__dirname, '..');
const PORT = 21000 + Math.floor(Math.random() * 900);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-sonar-'));
// moteur gardé entre deux essais (CSM_SONAR_DATA) : évite de retélécharger 250 Mo
const DATA = process.env.CSM_SONAR_DATA || path.join(TMP, 'data'), HOME = path.join(TMP, 'home'), REPO = path.join(TMP, 'repo');
for (const d of [DATA, HOME, REPO]) fs.mkdirSync(d, { recursive: true });
const ENV = { ...process.env, CSM_PORT: String(PORT), CSM_DATA: DATA, HOME, USERPROFILE: HOME, CSM_SECRETS_FILE_ONLY: '1', CSM_NO_RTK: '1', CSM_NO_PLUGIN_INSTALL: '1', CSM_DEFAULT_SYNC_SERVER: 'http://127.0.0.1:9', CSM_CLAUDE: process.execPath, CSM_CLAUDE_ARGS: `"${path.join(__dirname, 'fake-claude.js')}"`, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x' };
delete ENV.CSM_SONAR_FAKE;
let server, token;
const call = (method, p, body) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { Host: `127.0.0.1:${PORT}`, 'X-CSM-Token': token, 'Content-Type': 'application/json' } }, res => {
    let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(b); } });
  });
  r.on('error', reject); if (data) r.write(data); r.end();
});
const waitFor = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await new Promise(r => setTimeout(r, 500)); } throw new Error('délai dépassé : ' + what); };

before(async () => {
  if (!REAL) return;
  server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: ENV, stdio: 'ignore' });
  await waitFor(async () => fs.existsSync(path.join(DATA, 'token')) && (token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim()) && (await call('GET', '/api/sonar')).version, 30000, 'serveur');
});
after(() => { try { server?.kill(); } catch { } });

test('Sonar réel : JavaScript et C#, seulement les lignes écrites pendant le tour', { skip: !REAL && 'CSM_SONAR_REAL=1 pour lancer (téléchargement du moteur)' }, async () => {
  const t0 = Date.now();
  await call('POST', '/api/sonar/install');
  const st = await waitFor(async () => { const s = await call('GET', '/api/sonar'); if (s.error) throw new Error(s.error); return s.installed && s; }, 900e3, 'installation');
  console.log(`installé en ${Math.round((Date.now() - t0) / 1000)} s`, st);
  // dépôt : code existant (défectueux, déjà commité : jamais reproché), puis le tour écrit du nouveau code
  const git = (...a) => execFileSync('git', a, { cwd: REPO, env: ENV, stdio: 'pipe' });
  git('init', '-q');
  fs.writeFileSync(path.join(REPO, 'app.js'), 'function ancien(a) {\n  var inutile = 1;\n  return a;\n}\nmodule.exports = ancien;\n');
  fs.mkdirSync(path.join(REPO, 'svc'));
  fs.writeFileSync(path.join(REPO, 'svc', 'Svc.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><Nullable>disable</Nullable></PropertyGroup></Project>\n');
  fs.writeFileSync(path.join(REPO, 'svc', 'Service.cs'), 'namespace Demo;\npublic class Service\n{\n    public int Ok(int a) => a;\n}\n');
  git('add', '.'); git('commit', '-q', '-m', 'base');
  const S = await call('POST', '/api/sessions', { cwd: REPO, name: 'sonar-reel' });
  await waitFor(async () => (await call('GET', '/api/sessions')).find(s => s.id === S.id && s.status === 'idle'), 30000, 'session prête');
  await call('POST', `/api/sessions/${S.id}/meta`, { sonar: true });
  await call('POST', '/api/hook', { csm: S.id, event: 'working', data: { prompt: 'écris du code' } });
  await new Promise(r => setTimeout(r, 1100));
  fs.appendFileSync(path.join(REPO, 'app.js'), 'function nouveau(x) {\n  if (x == x) { return 1; } else { return 1; }\n}\nmodule.exports.nouveau = nouveau;\n');
  fs.writeFileSync(path.join(REPO, 'svc', 'Service.cs'), 'namespace Demo;\npublic class Service\n{\n    public int Ok(int a) => a;\n    public int Calc(int a)\n    {\n        string password = "admin123";\n        if (a == a) { return 1; }\n        return 0;\n    }\n}\n');
  const t1 = Date.now();
  const r = await call('POST', '/api/hook', { csm: S.id, event: 'idle', data: { stop_hook_active: false } });
  console.log(`analyse en ${((Date.now() - t1) / 1000).toFixed(1)} s\n${r.reason || JSON.stringify(r)}`);
  assert.equal(r.block, true);
  assert.match(r.reason, /app\.js:7 \[javascript:S3923\]/, 'JS : conditions aux branches identiques, sur la ligne écrite');
  assert.match(r.reason, /svc\/Service\.cs:7 \[S2068\]/, 'C# : mot de passe en dur');
  assert.match(r.reason, /svc\/Service\.cs:8 \[S1764\]/, 'C# : comparaison identique');
  assert.ok(!/Service\.cs:4 /.test(r.reason), 'C# : méthode existante (S2325) pas reprochée');
  assert.ok(!/app\.js:2 /.test(r.reason), 'code existant pas reproché');
  // deuxième analyse : moteur déjà chaud
  const t2 = Date.now();
  await call('POST', '/api/hook', { csm: S.id, event: 'idle', data: { stop_hook_active: true } });
  console.log(`deuxième analyse en ${((Date.now() - t2) / 1000).toFixed(1)} s`);
  await call('DELETE', `/api/sessions/${S.id}`);
});

test('Sonar réel : projet .NET Framework 4.8 (ancien format) compilé par MSBuild de Visual Studio', { skip: (!REAL || process.platform !== 'win32') && 'CSM_SONAR_REAL=1 sous Windows avec Visual Studio' }, async () => {
  const repo = path.join(TMP, 'repo-net48'); fs.mkdirSync(path.join(repo, 'old'), { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: repo, env: ENV, stdio: 'pipe' });
  git('init', '-q');
  fs.writeFileSync(path.join(repo, 'old', 'Old.csproj'), `<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <Import Project="$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\\$(MSBuildToolsVersion)\\Microsoft.Common.props')" />
  <PropertyGroup><Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration><OutputType>Library</OutputType><TargetFrameworkVersion>v4.8</TargetFrameworkVersion><AssemblyName>Old</AssemblyName><OutputPath>bin\\</OutputPath></PropertyGroup>
  <ItemGroup><Reference Include="System" /></ItemGroup>
  <ItemGroup><Compile Include="Service.cs" /></ItemGroup>
  <Import Project="$(MSBuildToolsPath)\\Microsoft.CSharp.targets" />
</Project>
`);
  fs.writeFileSync(path.join(repo, 'old', 'Service.cs'), 'namespace Demo\n{\n    public class Service\n    {\n        public int Ok(int a) { return a; }\n    }\n}\n');
  git('add', '.'); git('commit', '-q', '-m', 'base');
  const S = await call('POST', '/api/sessions', { cwd: repo, name: 'sonar-net48' });
  await waitFor(async () => (await call('GET', '/api/sessions')).find(s => s.id === S.id && s.status === 'idle'), 30000, 'session prête');
  await call('POST', `/api/sessions/${S.id}/meta`, { sonar: true });
  await call('POST', '/api/hook', { csm: S.id, event: 'working', data: { prompt: 'écris du code' } });
  await new Promise(r => setTimeout(r, 1100));
  fs.writeFileSync(path.join(repo, 'old', 'Service.cs'), 'namespace Demo\n{\n    public class Service\n    {\n        public int Ok(int a) { return a; }\n        public int Calc(int a)\n        {\n            string password = "admin123";\n            if (a == a) { return 1; }\n            return 0;\n        }\n    }\n}\n');
  const t1 = Date.now();
  const r = await call('POST', '/api/hook', { csm: S.id, event: 'idle', data: { stop_hook_active: false } });
  console.log(`analyse .NET Framework en ${((Date.now() - t1) / 1000).toFixed(1)} s\n${r.reason || JSON.stringify(r)}`);
  assert.equal(r.block, true);
  assert.match(r.reason, /old\/Service\.cs:8 \[S2068\]/, 'mot de passe en dur');
  assert.match(r.reason, /old\/Service\.cs:9 \[S1764\]/, 'comparaison identique');
  await call('DELETE', `/api/sessions/${S.id}`);
});

test('Sonar réel : session ouverte ailleurs, fichier changé par une commande, message envoyé en plein travail', { skip: !REAL && 'CSM_SONAR_REAL=1' }, async () => {
  const { shape } = require('../lib/hookdata'); // le vrai relais : ce qu'il retire, l'analyse ne le voit pas
  const repo = path.join(TMP, 'ailleurs'); fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', a, { cwd: repo, env: ENV, stdio: 'pipe' });
  git('init', '-q'); fs.writeFileSync(path.join(repo, 'page.js'), 'const a = 1;\nmodule.exports = { a };\n'); git('add', '.'); git('commit', '-q', '-m', 'base');
  const S = await call('POST', '/api/sessions', { cwd: HOME, name: 'sonar-ailleurs' });
  await waitFor(async () => (await call('GET', '/api/sessions')).find(s => s.id === S.id && s.status === 'idle'), 30000, 'session prête');
  await call('POST', `/api/sessions/${S.id}/meta`, { sonar: true });
  const hook = (event, data) => call('POST', '/api/hook', { csm: S.id, event, data: shape(event, { cwd: HOME, ...data }) });
  await hook('working', { prompt: 'écris du code' });
  await new Promise(r => setTimeout(r, 1100));
  await hook('working', { tool_name: 'Bash', tool_input: { command: `cd "${repo}"; python3 script.py` } });
  fs.appendFileSync(path.join(repo, 'page.js'), 'function f(x) {\n  if (x == x) { return 1; } else { return 1; }\n}\nasync function load() { await fetch("/x"); }\nfunction g() { load(); }\nmodule.exports.f = f; module.exports.g = g;\n');
  await new Promise(r => setTimeout(r, 2500));
  await hook('working', { prompt: 'et aussi ceci' }); // l'utilisateur écrit pendant le tour
  const r = await hook('idle', { stop_hook_active: false });
  console.log(r.reason || JSON.stringify(r));
  assert.equal(r.block, true); assert.match(r.reason, /page\.js:4 \[javascript:S3923\]/);
  await call('DELETE', `/api/sessions/${S.id}`);
});
