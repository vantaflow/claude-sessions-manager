'use strict';
// Référence de la recherche mémoire (chantier « mémoire IA centralisée », critère 4) : lance lib/memai/index.js tel que
// l'app le lance (routes capturées, vecteurs factices CSM_SEMANTIC_FAKE, aucune session verrouillée ni registre),
// range le corpus figé, puis rend ce que répondent les routes locales : recherche (searchBoth), détail et chronologie.
//
//   node test/tools/make-reference.js > memory-server/test/fixtures/expected-fake.json
//
// La référence committée a été produite par le code d'origine (98282b5, avant le découpage hybrid.js / format.js) ;
// test/memai.test.js rejoue reference() sur le code actuel et compare (caractérisation), memory-server compare le
// service à la même référence. MEMORY_TEST_MODEL_DIR : vrai modèle (model.i8, vocab.txt) au lieu des vecteurs factices.
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FIX = path.join(ROOT, 'memory-server', 'test', 'fixtures');
const ITEMS = ['fiche01-1000', 'fiche01-1000:0', 'fiche03-104a:1', 'fiche11-1172', 'fiche21-12e4:0', 'fiche34-14c5', 'fiche19-129a:1'];

async function reference({ lib = path.join(ROOT, 'lib', 'memai'), corpus = require(path.join(FIX, 'corpus.json')), queries = require(path.join(FIX, 'queries.json')), modelDir = process.env.MEMORY_TEST_MODEL_DIR || '', sessions = new Map() } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'memai-ref-'));
  const DATA = path.join(tmp, 'data'), HOME = path.join(tmp, 'home');
  fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(HOME, { recursive: true });
  if (modelDir) { // vrai modèle : lien vers ses fichiers (jamais copié ni modifié)
    const dst = path.join(DATA, 'memory', 'semantic'); fs.mkdirSync(dst, { recursive: true });
    for (const f of ['model.i8', 'vocab.txt']) fs.symlinkSync(path.join(modelDir, f), path.join(dst, f));
  }
  const env = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, FAKE: process.env.CSM_SEMANTIC_FAKE };
  const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  put('HOME', HOME); put('USERPROFILE', HOME); put('CSM_SEMANTIC_FAKE', modelDir ? undefined : '1');
  const routes = [];
  const ctx = {
    DATA, PORT: 0, sessions, route: (method, re, fn) => routes.push({ method, re, fn }),
    json: (res, code, body) => { res.code = code; res.body = body; }, readBody: async () => ({}),
    on: () => { }, transcriptPath: () => null, getSettings: () => ({}), splitArgs: s => String(s).split(' ').filter(Boolean),
  };
  const call = async (method, url) => {
    const p = url.split('?')[0];
    for (const r of routes) {
      const m = r.method === method && p.match(r.re);
      if (m) { const res = {}; await r.fn({ req: { url, method }, res, m }); return res; }
    }
    throw new Error('route absente : ' + url);
  };
  try {
    for (const k of Object.keys(require.cache)) if (k.startsWith(lib + path.sep)) delete require.cache[k];
    require(path.join(lib, 'index.js'))(ctx);
    for (const e of corpus) ctx.memai.save(JSON.parse(JSON.stringify(e)));
    await ctx.memaiSemantic.refresh();
    if (ctx.memaiSemantic.status().state !== 'ready') throw new Error('index par le sens pas prêt : ' + JSON.stringify(ctx.memaiSemantic.status()));
    const out = { queries: [], items: {}, timelines: {} };
    for (const q of queries) {
      const u = new URLSearchParams(); for (const [k, v] of Object.entries(q)) u.set(k, String(v));
      const r = await call('GET', '/api/memory/ai/search?' + u);
      out.queries.push({ ...q, results: r.body });
    }
    for (const id of ITEMS) {
      out.items[id] = (await call('GET', '/api/memory/ai/item/' + id)).body.text;
      out.timelines[id] = (await call('GET', '/api/memory/ai/timeline/' + id)).body.text;
    }
    return out;
  } finally {
    ctx.memaiSemantic?.stop();
    put('HOME', env.HOME); put('USERPROFILE', env.USERPROFILE); put('CSM_SEMANTIC_FAKE', env.FAKE);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { }
  }
}

module.exports = { reference, ITEMS };

if (require.main === module) {
  reference().then(r => { process.stdout.write(JSON.stringify(r, null, 1) + '\n'); process.exit(0); }, e => { console.error(e); process.exit(1); });
}
