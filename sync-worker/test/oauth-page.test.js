// Page d'autorisation du MCP distant (S-07, src/oauth-page.js) : textes affichés, échappement, en-têtes, et script de la page
// exécuté avec un faux document (node:vm) : le code de synchro ne part jamais, un seul envoi, adresse de retour vérifiée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { hkdfSync } from 'node:crypto';
import { authorizePage, errorPage } from '../src/oauth-page.js';

const CB = 'https://claude.ai/api/mcp/auth_callback';
const P = { name: 'Claude', uri: CB, request: 'client_id=cli_x&state=s', refuse: CB + '?error=access_denied&state=s' };
const html = async (o = {}) => { const r = authorizePage({ ...P, ...o }); return { r, h: await r.text() }; };
const plain = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const scriptOf = h => /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(h)[1];
const dataOf = h => /<script type="application\/json" id="d">([\s\S]*?)<\/script>/.exec(h)[1];

test('page : nom non vérifié, hôte de retour, lecture seule, fournisseur, mise en garde, plafond, révocation', async () => {
  const { r, h } = await html(), t = plain(h);
  assert.equal(r.status, 200);
  for (const re of [/Claude/, /nom donné par l’application, non vérifié/i, /claude\.ai/, /lecture seule de la mémoire/i, /les résultats partent chez le fournisseur de cette IA/i,
    /n’autorise que si tu viens toi-même d’ajouter ce connecteur/i, /Mon compte/, /10 applications au plus/i, /la moins récemment utilisée/i]) assert.match(t, re);
  assert.doesNotMatch(t, /application de cet ordinateur/i);
  for (const b of ['Autoriser', 'Refuser']) assert.match(h, new RegExp(`<button[^>]*>${b}</button>`));
  const l = plain((await html({ uri: 'http://127.0.0.1:3118/callback' })).h);
  assert.match(l, /une application de cet ordinateur/i); assert.match(l, /127\.0\.0\.1:3118/);
});

test('page : champ du code sans nom ni mémorisation, aucune adresse d’envoi', async () => {
  const { h } = await html();
  const input = /<input[^>]*>/.exec(h)[0];
  assert.doesNotMatch(input, /\sname=/); assert.match(input, /type="password"/); assert.match(input, /autocomplete="off"/);
  assert.equal(h.match(/<input/g).length, 1);
  assert.doesNotMatch(h, /<form[^>]*(action|method)=/);
  assert.doesNotMatch(scriptOf(h), /localStorage|sessionStorage|location\.hash|cookie/);
});

test('page : tout ce qui vient de l’application est échappé, y compris dans les données du script', async () => {
  for (const X of ['"><img src=x onerror=1>', '</script><script>alert(1)</script>', "'<!--"]) {
    const { h } = await html({ name: X, request: 'state=' + X, refuse: CB + '?state=' + X });
    assert.ok(!h.includes(X), X);
    assert.ok(!h.includes('<img'));
    assert.equal(h.match(/<script/g).length, 2, 'aucun script ajouté');
    assert.ok(!dataOf(h).includes('<'));
    assert.deepEqual(JSON.parse(dataOf(h)), { request: 'state=' + X, refuse: CB + '?state=' + X });
  }
});

test('page et erreur : en-têtes (CSP à nonce unique, pas de cadre, rien gardé), pas de COOP, script valide', async () => {
  const { r, h } = await html(), csp = r.headers.get('content-security-policy');
  const nonce = /<script nonce="([^"]+)">/.exec(h)[1];
  assert.equal(csp, `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  assert.ok(h.includes(`<style nonce="${nonce}">`));
  assert.doesNotMatch(h, /\sstyle="|\son\w+="/, 'rien que la CSP bloquerait');
  assert.notEqual(nonce, /nonce="([^"]+)"/.exec((await html()).h)[1]);
  assert.doesNotThrow(() => new vm.Script(scriptOf(h)));
  const e = errorPage('Demande <b>invalide</b>.');
  assert.equal(e.status, 400);
  const eh = await e.text(); assert.ok(eh.includes('Demande &lt;b&gt;invalide')); assert.doesNotMatch(eh, /<script/);
  for (const x of [r, e]) {
    assert.equal(x.headers.get('x-frame-options'), 'DENY'); assert.equal(x.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(x.headers.get('referrer-policy'), 'no-referrer'); assert.equal(x.headers.get('cache-control'), 'no-store');
    for (const k of ['cross-origin-opener-policy', 'location', 'set-cookie', 'access-control-allow-origin']) assert.equal(x.headers.get(k), null, k);
    assert.match(x.headers.get('content-type'), /^text\/html/);
  }
  assert.match(e.headers.get('content-security-policy'), /default-src 'none'.*form-action 'none'.*frame-ancestors 'none'/);
});

// faux document : éléments repérés par sélecteur, écouteurs appelés à la main
const CODE = 'ABCD-EFGH-JKMN-PQRS-TVWX';
async function run(over, answer) {
  const { h } = await html(over);
  const els = {}, calls = [], went = [];
  const el = s => (els[s] ||= { value: '', textContent: s === '#d' ? dataOf(h) : '', disabled: false, hidden: false, on: {}, addEventListener(k, f) { this.on[k] = f; }, focus() { } });
  const ctx = { document: { querySelector: el }, location: { assign: u => went.push(u) }, URL, TextEncoder, Uint8Array, crypto: globalThis.crypto, fetch: async (u, o) => { calls.push([u, o]); return answer(); } };
  vm.runInNewContext(scriptOf(h), ctx);
  const submit = async code => { if (code !== undefined) el('#code').value = code; await el('#f').on.submit({ preventDefault() { } }); };
  return { el, calls, went, submit };
}
const reply = (status, body) => () => ({ ok: status < 400, status, json: async () => body });

test('script : seule la clé dérivée part, jamais le code ; champ vidé ; retour suivi', async () => {
  const back = CB + '?code=c&state=s';
  const p = await run({}, reply(200, { redirect: back }));
  await p.submit(CODE);
  assert.equal(p.calls.length, 1);
  const [u, o] = p.calls[0], key = Buffer.from(hkdfSync('sha256', CODE.replace(/-/g, ''), 'csm-auth', 'v2', 32)).toString('hex');
  assert.equal(u, '/oauth/authorize'); assert.equal(o.method, 'POST'); assert.equal(o.credentials, 'omit');
  assert.ok(o.headers.authorization === 'Bearer ' + key, 'clé dérivée comme dans l’app');
  assert.deepEqual(JSON.parse(o.body), { request: P.request });
  const sent = JSON.stringify(p.calls);
  assert.ok(!sent.includes(CODE) && !sent.includes(CODE.replace(/-/g, '')), 'code jamais envoyé');
  assert.equal(p.el('#code').value, '');
  assert.deepEqual(p.went, [back]);
});

test('script : double clic, un seul envoi ; après une erreur, message et nouvel essai possible', async () => {
  const p = await run({}, reply(200, { redirect: CB + '?code=c' }));
  await Promise.all([p.submit(CODE), p.submit(CODE)]);
  assert.equal(p.calls.length, 1);
  assert.equal(p.el('#ok').disabled, true, 'reste désactivé après l’accord');
  const q = await run({}, reply(401, { error: 'access_denied', message: 'Code inconnu.' }));
  await q.submit(CODE);
  assert.match(q.el('#err').textContent, /Code inconnu/); assert.equal(q.el('#ok').disabled, false); assert.deepEqual(q.went, []);
  await q.submit(CODE); assert.equal(q.calls.length, 2);
  const s = await run({}, reply(200, {}));
  await s.submit('trop court'); assert.equal(s.calls.length, 0, 'code incomplet : rien envoyé');
});

test('script : refuser n’exige pas le code ; adresse de retour douteuse jamais suivie', async () => {
  const p = await run({}, reply(200, {}));
  p.el('#no').on.click();
  assert.deepEqual([p.went, p.calls.length], [[P.refuse], 0]);
  for (const bad of ['javascript:alert(1)', 'http://pirate.test/cb', 'data:text/html,x', '//pirate.test', '', 5]) {
    const x = await run({ refuse: String(bad) }, reply(200, { redirect: bad }));
    x.el('#no').on.click(); await x.submit(CODE);
    assert.deepEqual(x.went, [], String(bad));
  }
  const l = await run({}, reply(200, { redirect: 'http://127.0.0.1:3118/callback?code=c' }));
  await l.submit(CODE); assert.equal(l.went.length, 1, 'application locale');
});

// revue sécurité de S-07
test('SEC-3 : adresse de retour complète, hôte en gras ; service nommé s’il est connu, avertissement marqué sinon', async () => {
  const uri = 'https://script.google.com/macros/s/PIRATE/exec?a=1&b=<', { h } = await html({ name: 'Gemini', uri: uri.replace('<', '%3C') });
  assert.ok(h.includes('https://<b>script.google.com</b>/macros/s/PIRATE/exec?a=1&amp;b=%3C'), 'adresse entière');
  assert.match(h, /class="alert" role="note"/); assert.match(plain(h), /ni celle de Claude\.ai ni celle de ChatGPT/);
  assert.match(/<style[^>]*>([\s\S]*?)<\/style>/.exec(h)[1], /\.uri\{[^}]*overflow-wrap:anywhere/);
  for (const [u, who] of [[CB, /appartient à Claude \(Anthropic\)/], ['https://chatgpt.com/connector_platform_oauth_redirect', /appartient à ChatGPT \(OpenAI\)/]]) {
    const k = (await html({ uri: u })).h;
    assert.match(plain(k), who); assert.doesNotMatch(k, /class="alert"/);
    assert.ok(k.includes('</b>' + new URL(u).pathname));
  }
  for (const u of ['https://claude.ai/autre', 'https://claude.ai.pirate.test/api/mcp/auth_callback', 'http://localhost:3118/callback']) { const k = (await html({ uri: u })).h; assert.match(k, /class="alert"/, u); assert.doesNotMatch(plain(k), /appartient à/, u); }
});
test('SEC-4 : nom de l’application isolé (bdi) partout où la page l’affiche', async () => {
  const { h } = await html({ name: 'Nom-essai' });
  const shown = h.replace(/<script[\s\S]*?<\/script>/g, '');
  assert.ok(shown.split('Nom-essai').length > 2);
  assert.equal(shown.split('Nom-essai').length, shown.split('<bdi>Nom-essai</bdi>').length);
});
