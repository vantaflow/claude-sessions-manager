'use strict';
// « Mes fichiers » (lib/serverdrive.js) affichée dans la page Mon compte : cadre permis à cette seule adresse, présentation sans en-tête.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const FILE = require.resolve('../lib/serverdrive');
function load(compte) {
  const old = process.env.KALYXO_COMPTE;
  if (compte === undefined) delete process.env.KALYXO_COMPTE; else process.env.KALYXO_COMPTE = compte;
  delete require.cache[FILE];
  try { return require(FILE); } finally { delete require.cache[FILE]; if (old === undefined) delete process.env.KALYXO_COMPTE; else process.env.KALYXO_COMPTE = old; }
}
async function headers(D) {
  let h; await D.handle({ method: 'GET' }, { writeHead: (c, v) => { h = v; }, end() {} }, '/fichiers', null, '/absent');
  return h;
}

test('cadre : permis à l’adresse de Mon compte seulement, à personne sans ce réglage', async () => {
  const on = await headers(load('https://sync.exemple.test/compte'));
  assert.match(on['Content-Security-Policy'], /; frame-ancestors https:\/\/sync\.exemple\.test$/);
  assert.equal(on['X-Frame-Options'], undefined);
  for (const bad of [undefined, '', 'http://sync.exemple.test/compte', 'https://a.test; script-src *', '*']) {
    const h = await headers(load(bad));
    assert.match(h['Content-Security-Policy'], /; frame-ancestors 'none'$/, String(bad)); assert.equal(h['X-Frame-Options'], 'DENY');
  }
});
test('dans Mon compte : page sans en-tête, hauteur annoncée à cette seule adresse ; ouverte seule : rien n’est envoyé', () => {
  const run = framed => {
    const sent = [], classes = [], node = () => ({ addEventListener() {}, append() {}, replaceChildren() {}, value: '' });
    const ctx = { document: { getElementById: node, createElement: node, querySelector: () => ({ getBoundingClientRect: () => ({ height: 321.4 }) }), documentElement: { classList: { add: c => classes.push(c) } } }, fetch: () => new Promise(() => {}), setInterval() {}, ResizeObserver: class { constructor(f) { this.f = f; } observe() { this.f(); } } };
    ctx.window = ctx; ctx.parent = framed ? { postMessage: (m, to) => sent.push([{ ...m }, to]) } : ctx;
    vm.runInNewContext(load('https://sync.exemple.test/compte').SCRIPT, ctx);
    return { sent, classes };
  };
  assert.deepEqual(run(true), { sent: [[{ t: 'kalyxo-fichiers', h: 322 }, 'https://sync.exemple.test']], classes: ['cadre'] });
  assert.deepEqual(run(false), { sent: [], classes: [] });
});
