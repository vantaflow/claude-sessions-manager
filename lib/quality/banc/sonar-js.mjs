// Banc : analyse une liste de fichiers JS/TS avec le moteur SonarQube for IDE (sonarlint-ls) et écrit un JSON
// [{ file, line, rule, message }]. node sonar-js.mjs <extension> <liste.txt> <sortie.json>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const [EXT, LIST, OUT] = process.argv.slice(2);
const files = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).filter(Boolean);
const java = (function find(d, n = 0) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isFile() && /[\\/]bin[\\/]java(\.exe)?$/.test(p)) return p; if (e.isDirectory() && n < 7) { const r = find(p, n + 1); if (r) return r; } } return null; })(path.join(EXT, 'jre'));
const A = ['sonarjs.jar', 'sonarjava.jar', 'sonarpython.jar', 'sonargo.jar', 'sonarphp.jar', 'sonarhtml.jar', 'sonarxml.jar', 'sonartext.jar', 'sonariac.jar'].map(a => path.join(EXT, 'analyzers', a));
const ls = spawn(java, ['-Xmx1g', '-jar', path.join(EXT, 'server', 'sonarlint-ls.jar'), '-stdio', '-analyzers', ...A], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
let id = 0, buf = Buffer.alloc(0), progress = 0, last = 0;
const pending = new Map(), diags = new Map();
const key = u => { try { return path.resolve(fileURLToPath(u)).toLowerCase(); } catch { return u; } };
const send = m => { const s = JSON.stringify({ jsonrpc: '2.0', ...m }); ls.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); };
const request = (method, params) => new Promise(r => { const i = ++id; pending.set(i, r); send({ id: i, method, params }); });
const cfg = { sonarlint: { rules: {}, pathToNodeExecutable: process.execPath, disableTelemetry: true, automaticAnalysis: true, testFilePattern: '' } };
ls.stdout.on('data', c => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const h = buf.indexOf('\r\n\r\n'); if (h < 0) return;
    const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, h).toString())[1]); if (buf.length < h + 4 + len) return;
    const m = JSON.parse(buf.subarray(h + 4, h + 4 + len).toString()); buf = buf.subarray(h + 4 + len);
    if (m.id !== undefined && !m.method) { pending.get(m.id)?.(m.result); continue; }
    if (m.method === 'textDocument/publishDiagnostics') { diags.set(key(m.params.uri), m.params.diagnostics); last = Date.now(); continue; }
    if (m.method === '$/progress') { const k = m.params?.value?.kind; if (k === 'begin') progress++; else if (k === 'end') progress = Math.max(0, progress - 1); last = Date.now(); continue; }
    if (m.method === 'workspace/configuration') { send({ id: m.id, result: m.params.items.map(i => (i.section === 'sonarlint' ? cfg.sonarlint : i.section ? null : cfg)) }); continue; }
    if (m.id !== undefined && m.method) send({ id: m.id, result: { 'sonarlint/isOpenInEditor': true, 'sonarlint/listFilesInFolder': { foundFiles: [] }, 'sonarlint/shouldAnalyseFile': { shouldBeAnalysed: true }, 'sonarlint/filterOutExcludedFiles': { fileUris: m.params?.fileUris || [] }, 'sonarlint/isIgnoredByScm': false }[m.method] ?? null });
  }
});
await request('initialize', { processId: process.pid, rootUri: null, workspaceFolders: [], capabilities: { workspace: { configuration: true }, window: { workDoneProgress: true } }, initializationOptions: { productKey: 'csm', productName: 'CSM', productVersion: '0', platform: process.platform, architecture: process.arch, workspaceName: 'banc', clientNodePath: process.execPath, eslintBridgeServerPath: path.join(EXT, 'eslint-bridge'), connections: { sonarqube: [], sonarcloud: [] }, rules: {}, automaticAnalysis: true, additionalAttributes: {} } });
send({ method: 'initialized', params: {} }); send({ method: 'workspace/didChangeConfiguration', params: { settings: cfg } });
const LANG = { '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascriptreact', '.ts': 'typescript', '.tsx': 'typescriptreact', '.py': 'python', '.java': 'java' };
const out = [];
for (const [i, f] of files.entries()) {
  const uri = pathToFileURL(f).href, k = key(uri), t0 = Date.now();
  diags.delete(k);
  send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: LANG[path.extname(f)] || 'javascript', version: 1, text: fs.readFileSync(f, 'utf8') } } });
  for (;;) { await new Promise(r => setTimeout(r, 200)); const q = Date.now() - last; if (diags.has(k) && progress === 0 && q > (diags.get(k).length ? 800 : 2500)) break; if (Date.now() - t0 > 60000) break; }
  send({ method: 'textDocument/didClose', params: { textDocument: { uri } } });
  for (const d of diags.get(k) || []) out.push({ file: f, line: d.range.start.line + 1, rule: String(d.code), message: d.message });
  if (i % 10 === 0) process.stderr.write(`${i + 1}/${files.length}\n`);
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
ls.kill(); process.exit(0);
