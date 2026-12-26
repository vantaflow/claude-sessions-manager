// Page Mon compte (src/account-page.js) : carte « Stockage » (copie Google Drive). La fonction pure mirrorHtml est
// extraite de la page entre ses repères et évaluée avec node:vm (avec l'échappement esc de la page), sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { hkdfSync } from 'node:crypto';
import { ACCOUNT_PAGE } from '../src/account-page.js';
import format from '../../lib/memai/format.js';

const START = '/* ---- carte Stockage ---- */', END = '/* ---- fin carte Stockage ---- */';
function load() {
  const a = ACCOUNT_PAGE.indexOf(START), b = ACCOUNT_PAGE.indexOf(END);
  assert.ok(a > 0 && b > a, 'repères de la carte Stockage présents');
  const escLine = /^var esc = .*$/m.exec(ACCOUNT_PAGE)?.[0];
  assert.ok(escLine, 'échappement de la page trouvé');
  const ctx = {};
  vm.runInNewContext(escLine + '\n' + ACCOUNT_PAGE.slice(a, b) + '\nthis.mirrorHtml = mirrorHtml;', ctx);
  return ctx.mirrorHtml;
}
const T0 = Date.UTC(2026, 11, 20, 12);
const text = h => h.replace(/<[^>]*>/g, ' ').replace(/ +/g, ' ');

test('carte Stockage : copie non activée — bouton « Copier aussi dans mon Google Drive », avertissement, code à ressaisir', () => {
  const h = load()({ on: false }, '');
  assert.match(h, /data-a="gdconnect"[^>]*>Copier aussi dans mon Google Drive</);
  assert.match(text(h), /serveur/);
  assert.match(h, /Application non vérifiée/);
  assert.match(text(h), /ressaisir ton code/);
});

test('carte Stockage : copie activée — date de branchement, pas de bouton de branchement', () => {
  const h = load()({ on: true, since: T0 }, '');
  assert.match(text(h), /Copie activée/);
  assert.match(text(h), /20 décembre 2026/);
  assert.doesNotMatch(h, /data-a="gdconnect"/);
});

test('carte Stockage : message d’erreur échappé, valeurs inconnues jamais injectées', () => {
  const f = load();
  const h = f({ on: false }, '<img src=x onerror=1>');
  assert.ok(h.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(!h.includes('<img'));
  const g = f({ on: true, since: '<b id="x">' }, '');
  assert.ok(!g.includes('id="x"'), 'date jamais injectée');
});

test('carte Stockage : état de la copie — à jour, en retard (n), déconnecté avec bouton rebrancher', () => {
  const f = load();
  const ok = text(f({ on: true, state: 'ok', late: 0, since: T0, at: T0 }, ''));
  assert.match(ok, /Copie à jour/);
  const late = text(f({ on: true, state: 'late', late: 7, since: T0, at: 0 }, ''));
  assert.match(late, /Copie en retard \(7\)/);
  const b = f({ on: true, state: 'broken', late: 2, since: T0, at: 0 }, '');
  assert.match(text(b), /Google Drive déconnecté, rebranchez-le/);
  assert.match(b, /data-a="gdconnect"/, 'bouton rebrancher = connect');
  assert.doesNotMatch(text(b), /Copie à jour/);
  assert.ok(!f({ on: true, state: 'late', late: '<i>', since: T0 }, '').includes('<i>'), 'nombre jamais injecté');
});

test('carte Stockage : copie activée — bouton « Arrêter la copie » ; non activée — absent', () => {
  const f = load();
  const on = f({ on: true, state: 'ok', late: 0, since: T0, at: T0 }, '');
  assert.match(on, /data-a="gdstop"[^>]*>Arrêter la copie</);
  const br = f({ on: true, state: 'broken', late: 0, since: T0, at: 0 }, '');
  assert.match(br, /data-a="gdstop"/);
  assert.doesNotMatch(f({ on: false }, ''), /data-a="gdstop"/);
});

// ---------------------------------------------------------------- carte « Mémoire IA » (S-05)
const M_START = '/* ---- carte Mémoire IA ---- */', M_END = '/* ---- fin carte Mémoire IA ---- */';
function loadMemory() {
  const a = ACCOUNT_PAGE.indexOf(M_START), b = ACCOUNT_PAGE.indexOf(M_END);
  assert.ok(a > 0 && b > a, 'repères de la carte Mémoire IA présents');
  const line = re => { const m = re.exec(ACCOUNT_PAGE)?.[0]; assert.ok(m, String(re)); return m; };
  const ctx = {};
  const day = line(/^function day\(t\).*$/m), ago = line(/^function ago\(t\).*$/m), size = line(/^function size\(b\).*$/m);
  vm.runInNewContext([line(/^var esc = .*$/m), day, ago, size, ACCOUNT_PAGE.slice(a, b), 'this.memoryHtml = memoryHtml;'].join('\n'), ctx);
  return ctx.memoryHtml;
}
const HOST = 'sync.test', MCP_URL = 'https://site.test/memory/mcp';
const MOFF = { on: false, since: null, items: null, bytes: null, tokens: [], apps: [], max: 10, mcpUrl: MCP_URL };
const MON = { ...MOFF, on: true, since: T0, items: 42, bytes: 3 * 1048576 };
const TOK = { id: '0123456789abcdef', label: 'Vibe', created: T0, lastUsed: null };

test('carte Mémoire IA : désactivée — chiffrée de bout en bout, avertissement qui nomme le serveur, bouton activer, aucun jeton', () => {
  const h = loadMemory()(MOFF, { host: HOST });
  assert.match(text(h), /Chiffrée de bout en bout/);
  assert.match(text(h), /l’administrateur de sync\.test pourra lire la mémoire de ce compte/);
  assert.match(text(h), /confirmée dans l’app/);
  assert.match(h, /data-a="memon"/);
  assert.doesNotMatch(h, /data-a="(memoff|memtok|memrevoke)"/);
});

test('carte Mémoire IA : activée — état, nombre de fiches et place, confirmation dans l’app, désactiver ; service muet : inconnus', () => {
  const f = loadMemory(), h = f(MON, { host: HOST });
  assert.match(text(h), /Lisible par sync\.test/);
  assert.match(text(h), /42 fiches/); assert.match(text(h), /3\.0 Mo/); assert.match(text(h), /20 décembre 2026/);
  assert.match(text(h), /Réglages › Mémoire/);
  assert.match(h, /data-a="memoff"/); assert.doesNotMatch(h, /data-a="memon"/);
  assert.match(text(f({ ...MON, items: 1, bytes: 0 }, { host: HOST })), /1 fiche /);
  assert.match(text(f({ ...MON, items: 0, bytes: 0 }, { host: HOST })), /Aucune fiche/);
  const u = text(f({ ...MON, items: null, bytes: null }, { host: HOST }));
  assert.match(u, /service mémoire ne répond pas/); assert.doesNotMatch(u, /null|NaN/);
});

test('carte Mémoire IA : trop d’affichages et effacement en cours dits clairement (S-06)', () => {
  const f = loadMemory(), busy = text(f({ ...MON, items: null, bytes: null, busy: true }, { host: HOST }));
  assert.match(busy, /trop d’affichages, réessaie dans une minute/); assert.doesNotMatch(busy, /ne répond pas/);
  assert.match(text(f({ ...MOFF, purging: true }, { host: HOST })), /Effacement des fiches en cours sur le serveur/);
  assert.doesNotMatch(text(f(MOFF, { host: HOST })), /Effacement/);
  const X = '"><img src=x onerror=1>';
  assert.ok(!f({ ...MON, items: null, busy: X }, { host: HOST }).includes('<img') && !f({ ...MOFF, purging: X }, { host: HOST }).includes('<img'));
});
test('carte Mémoire IA : fonction coupée sur le serveur : fiches encore là, seule la désactivation est proposée (SEC-3)', () => {
  const f = loadMemory(), h = f({ ...MON, items: null, bytes: null, suspended: true }, { host: HOST });
  assert.match(text(h), /coupée sur ce serveur/); assert.match(h, /data-a="memoff"/);
  assert.doesNotMatch(h, /data-a="(memon|memtok)"/);
  const w = f({ ...MOFF, suspended: true, purging: true }, { host: HOST });
  assert.match(text(w), /Effacement/); assert.doesNotMatch(w, /data-a="mem/);
});
test('page Mon compte : désactiver annonce que les fiches sont effacées du serveur ; effacement en attente dit', () => {
  const line = /a === 'memoff'[^\n]*/.exec(ACCOUNT_PAGE)[0];
  assert.match(line, /Toutes les fiches et leur index sont effacés de ce serveur/);
  assert.match(line, /fiches effacées, accès révoqués/);
  assert.match(line, /purged === false[^\n]*L’effacement des fiches est repris automatiquement/);
});

test('carte Mémoire IA : jetons — avertissement fournisseur, adresse MCP, liste avec dernier usage, révoquer, plafond', () => {
  const f = loadMemory(), h = f({ ...MON, tokens: [TOK, { ...TOK, id: 'fedcba9876543210', label: 'Script', lastUsed: Date.now() - 5 * 60e3 }] }, { host: HOST });
  assert.match(text(h), /ce qu’une autre IA y trouve part chez son fournisseur/i);
  assert.ok(h.includes(MCP_URL), 'adresse MCP');
  assert.match(text(h), /lecture seule/);
  assert.match(text(h), /jamais utilisé/); assert.match(text(h), /il y a 5 min/);
  assert.equal(h.match(/data-a="memrevoke"/g).length, 2);
  assert.match(h, /data-a="memrevoke" data-id="0123456789abcdef"/);
  assert.match(h, /data-a="memtok">/);
  const full = f({ ...MON, tokens: Array.from({ length: 10 }, (_, i) => ({ ...TOK, id: String(i).repeat(16) })) }, { host: HOST });
  assert.match(full, /data-a="memtok" disabled/); assert.match(text(full), /10 jetons au plus/);
});

test('carte Mémoire IA : valeur d’un jeton montrée seulement juste après sa création', () => {
  const f = loadMemory(), value = 'mem_' + 'ab'.repeat(32);
  const h = f({ ...MON, tokens: [TOK] }, { host: HOST, token: { label: 'Vibe', token: value } });
  assert.ok(h.includes(value)); assert.match(text(h), /ne sera plus montrée/);
  assert.match(h, /data-a="memcopy"/); assert.match(h, /data-a="memdone"/);
  assert.ok(!f({ ...MON, tokens: [TOK] }, { host: HOST }).includes('mem_'), 'plus de valeur ensuite');
});

test('carte Mémoire IA : tout le texte du serveur échappé (nom, id, adresse, hôte, nombres)', () => {
  const X = '"><img src=x onerror=1>';
  const h = loadMemory()({ ...MON, items: X, bytes: X, since: X, mcpUrl: X, max: X, tokens: [{ id: X, label: X, created: X, lastUsed: X }] }, { host: X, token: { label: X, token: X } });
  assert.ok(!h.includes('<img'), h);
  assert.ok(h.includes('&lt;img'));
  assert.ok(!loadMemory()(MOFF, { host: X }).includes('<img'));
});

test('page Mon compte : désactiver demande de taper DÉSACTIVER ; valeur du jeton oubliée à la fermeture ; script valide', () => {
  assert.match(ACCOUNT_PAGE, /a === 'memoff'[^\n]*must: 'DÉSACTIVER'/);
  assert.match(ACCOUNT_PAGE, /a === 'memon'[^\n]*ask\(/);
  assert.match(ACCOUNT_PAGE, /function resetSession\(\) \{[^\n]*memToken = null/);
  assert.match(ACCOUNT_PAGE, /a === 'delspace'[\s\S]{0,700}resetSession\(\)/);
  const script = ACCOUNT_PAGE.slice(ACCOUNT_PAGE.lastIndexOf('<script>') + 8, ACCOUNT_PAGE.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new vm.Script(script));
});

const APP = { id: 'aaaabbbbccccdddd', label: 'Claude', host: 'claude.ai', created: T0, lastUsed: null, exp: T0 + 30 * 864e5 };
test('carte Mémoire IA : applications connectées — nom non vérifié, hôte, dernier usage, révoquer ; aide ChatGPT et Claude.ai', () => {
  const f = loadMemory(), h = f({ ...MON, apps: [APP, { ...APP, id: 'eeeeffff00001111', label: 'ChatGPT', host: 'chatgpt.com', lastUsed: Date.now() - 5 * 60e3 }] }, { host: HOST });
  assert.match(text(h), /Applications connectées/);
  assert.match(text(h), /Claude/); assert.match(text(h), /claude\.ai/); assert.match(text(h), /nom donné par l’application/i);
  assert.match(text(h), /jamais utilisé/); assert.match(text(h), /il y a 5 min/);
  assert.match(h, /data-a="memrevoke" data-id="aaaabbbbccccdddd"/);
  assert.ok(h.includes('<bdi>Claude</bdi>') && h.includes('<bdi>ChatGPT</bdi>'), 'SEC-4 : nom isolé');
  assert.equal(h.match(/data-a="memrevoke"/g).length, 2);
  const none = f(MON, { host: HOST });
  assert.match(text(none), /Aucune application connectée/);
  assert.match(text(none), /ChatGPT/); assert.match(text(none), /Claude\.ai/); assert.match(text(none), /selon ton offre/);
  assert.match(text(none), /sans barre à la fin/);
  const X = '"><img src=x onerror=1>';
  assert.ok(!f({ ...MON, apps: [{ id: X, label: X, host: X, created: X, lastUsed: X, exp: X }] }, { host: HOST }).includes('<img'), 'échappé');
  assert.doesNotThrow(() => f({ ...MON, apps: undefined }, { host: HOST }));
  assert.match(ACCOUNT_PAGE, /a === 'memrevoke'[^\n]*Révoquer cet accès \?[^\n]*Accès révoqué/);
  assert.match(ACCOUNT_PAGE, /a === 'memoff'[^\n]*applications/);
});

// ---------------------------------------------------------------- dérivation partagée avec la page d'autorisation (S-07)
test('dérivation du code : même script que src/sync-code-script.js, clé identique à celle de l’app, normalisation inchangée', async () => {
  const { SYNC_CODE_JS } = await import('../src/sync-code-script.js');
  assert.ok(ACCOUNT_PAGE.includes(SYNC_CODE_JS), 'fonctions insérées telles quelles dans la page');
  const ctx = { crypto: globalThis.crypto, TextEncoder, Uint8Array };
  vm.runInNewContext(SYNC_CODE_JS + '\nthis.normalize = normalize; this.accessKey = accessKey;', ctx);
  assert.equal(ctx.normalize(' abcd-efgh jkmn-pqrs-tvwx '), 'ABCDEFGHJKMNPQRSTVWX');
  assert.equal(ctx.normalize('oOiIlL-7890-ABCD-EFGH-JK'), '0011117890ABCDEFGHJK', 'O, I et L lus comme 0 et 1');
  assert.equal(ctx.normalize('  ancien_code-0123456789 '), 'ancien_code-0123456789', 'code d’avant la 3.8 : tel quel');
  assert.equal(ctx.normalize(null), '');
  const code = 'ABCDEFGHJKMNPQRSTVWX';
  assert.equal(await ctx.accessKey(code), Buffer.from(hkdfSync('sha256', code, 'csm-auth', 'v2', 32)).toString('hex'));
});

// ---------------------------------------------------------------- « rester connecté » et export CSV
const cut = (a, b) => ACCOUNT_PAGE.slice(ACCOUNT_PAGE.indexOf(a), ACCOUNT_PAGE.indexOf(b));
function browser(server) {
  const box = new Map(), ctx = {
    localStorage: { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: k => box.delete(k) },
    crypto: globalThis.crypto, TextEncoder, TextDecoder, Uint8Array, Date, fetch: server.fetch,
    window: { csmRemoteCrypto: { rand: n => crypto.getRandomValues(new Uint8Array(n)), b64: b => Buffer.from(b).toString('base64'), unb64: s => new Uint8Array(Buffer.from(s, 'base64')) } },
  };
  vm.runInNewContext("var key = 'cle';" + cut('/* ---- « rester connecté » ---- */', '/* ---- fin « rester connecté » ---- */') + '\nthis.remember = remember; this.recall = recall;', ctx);
  return { box, ctx };
}
const CODE = 'ABCDEFGHJKMNPQRSTVWX';
const serverOf = () => {
  const o = { k: 'ab'.repeat(32), exp: Date.now() + 1e9, open: false };
  o.fetch = async (p, init = {}) => {
    assert.equal(p, '/account/session');
    if (init.method === 'POST') { assert.ok(!String(init.body).includes(CODE)); o.open = true; }
    if (init.method === 'DELETE') o.open = false;
    return { ok: o.open, status: o.open ? 200 : 404, json: async () => ({ k: o.k, exp: o.exp }) };
  };
  return o;
};

test('« rester connecté » : le code n’est jamais gardé lisible ; relu avec le serveur, perdu dès que la session est retirée', async () => {
  const srv = serverOf(), { box, ctx } = browser(srv);
  assert.equal(await ctx.remember(CODE), srv.exp);
  assert.ok(![...box.values()].join().includes(CODE)); assert.ok(!Buffer.from(JSON.parse(box.get('csm_compte2')).ct, 'base64').toString('latin1').includes(CODE));
  assert.deepEqual({ ...await ctx.recall() }, { c: CODE, exp: srv.exp });
  srv.open = false;
  assert.equal(await ctx.recall(), null); assert.equal(box.size, 0, 'plus rien dans le navigateur');
});

test('« rester connecté » : ancien format repris une fois, puis remplacé', async () => {
  const { box, ctx } = browser(serverOf());
  box.set('csm_compte', JSON.stringify({ c: CODE, exp: Date.now() + 1e6 }));
  assert.equal((await ctx.recall()).c, CODE);
  await ctx.remember(CODE);
  assert.ok(!box.has('csm_compte')); assert.ok(![...box.values()].join().includes(CODE));
  box.clear(); box.set('csm_compte', JSON.stringify({ c: CODE, exp: 1 })); assert.equal(await ctx.recall(), null); assert.equal(box.size, 0);
});

test('export CSV : une valeur qui ressemble à une formule est rendue inerte', () => {
  const ctx = {}; vm.runInNewContext(/^function csvCell.*$/m.exec(ACCOUNT_PAGE)[0] + '\nthis.csvCell = csvCell;', ctx);
  for (const v of ['=1+1', '+1', '-1', '@x', '\t=1', ' =1', '\r=1']) assert.ok(ctx.csvCell(v).startsWith(`"'`), JSON.stringify(v));
  assert.equal(ctx.csvCell('Portable "de" Sara'), '"Portable ""de"" Sara"');
});

// ---- « Mes fiches » : texte de lib/memai/format.js remis en forme
function fiches() {
  const a = ACCOUNT_PAGE.indexOf("/* ---- mise en forme d'une fiche ---- */"), b = ACCOUNT_PAGE.indexOf("/* ---- fin mise en forme d'une fiche ---- */"); assert.ok(a > 0 && b > a);
  const ctx = {}; vm.runInNewContext(/^var esc = .*$/m.exec(ACCOUNT_PAGE)[0] + '\n' + ACCOUNT_PAGE.slice(a, b) + '\nthis.ficheHtml = ficheHtml; this.pointHtml = pointHtml; this.ficheRead = ficheRead; this.pagerHtml = pagerHtml;', ctx); return ctx;
}
const entry = { id: 'abcdef12-0001', updated: T0, machine: 'mac-test', sessionName: 'Appli', group: 'Perso', project: '{home}/appli', branch: 'main',
  summary: { title: 'Titre à jour', request: 'Corriger le quota', state: 'Version 3.1.2 publiée. Tests verts. Reste le <b>site</b>.', next: 'Relire' },
  obs: [{ id: 'abcdef12-0001:0', type: 'decision', title: 'Prix fixe (jamais au dépassement)', body: 'Aucune facture surprise.', files: ['a.js', 'b.js'] }, { id: 'abcdef12-0001:1', type: 'todo', title: 'Relancer', body: '' },
    ...Array.from({ length: 7 }, (_, i) => ({ id: 'abcdef12-0001:' + (i + 2), type: 'fix', title: 'Correctif ' + i, body: 'x' }))] };

test('fiche : blocs lisibles, points rangés par type et ouvrables, sans identifiant affiché ni balise injectée', () => {
  const F = fiches(), h = F.ficheHtml(format.resumeText(entry)), t = text(h);
  assert.equal(F.ficheRead(format.resumeText(entry)).title, 'Titre à jour');
  assert.match(t, /Demande Corriger le quota/); assert.match(t, /Ensuite Relire/);
  assert.equal((h.match(/<li>/g) || []).length, 3, 'une phrase par puce, sans couper « 3.1.2 »'); assert.ok(h.includes('Reste le &lt;b&gt;site&lt;/b&gt;.'));
  assert.ok(t.indexOf('À faire (1)') < t.indexOf('Décisions (1)') && t.indexOf('Décisions (1)') < t.indexOf('Corrections (7)')); assert.match(t, /Voir les 2 autres/);
  assert.equal((h.match(/data-point=/g) || []).length, 9); assert.ok(t.includes('Prix fixe (jamais au dépassement)')); assert.ok(!t.includes('abcdef12') && !t.includes('[decision]') && !t.includes('Observations'));
  const p = F.pointHtml(format.obsText(entry, entry.obs[0])); assert.match(p, /Aucune facture surprise/); assert.match(p, /<code>a\.js<\/code><code>b\.js<\/code>/); assert.ok(!text(p).includes('abcdef12'));
  assert.match(F.pointHtml(format.obsText(entry, entry.obs[1])), /Pas de détail/);
  assert.match(text(F.ficheHtml('texte imprévu')), /texte imprévu/, 'format inconnu : montré tel quel'); assert.ok(!F.ficheHtml('<img src=x>').includes('<img'));
});

test('pages : rien pour une seule, bornes désactivées, place dans la liste', () => {
  const F = fiches(), nums = h => [...h.matchAll(/data-page="(\d+)"(?: aria-current="page")?>(\d+)</g)].map(m => m[2]);
  assert.equal(F.pagerHtml(0, 20, 20), ''); assert.equal(F.pagerHtml(0, 0, 20), '');
  const a = F.pagerHtml(0, 829, 20), m = F.pagerHtml(20, 829, 20), z = F.pagerHtml(41, 829, 20);
  assert.match(a, /1 à 20 sur 829/); assert.match(z, /821 à 829 sur 829/); assert.deepEqual([nums(a), nums(m), nums(z)].map(l => l.join()), ['1,2,42', '1,20,21,22,42', '1,41,42']);
  assert.match(a, /aria-label="Page précédente" disabled/); assert.match(z, /aria-label="Page suivante" disabled/); assert.equal((m.match(/aria-current/g) || []).length, 1);
});

test('administration : script valide, éléments présents, détail d’un compte échappé avec son empreinte entière', async () => {
  const { ADMIN_PAGE } = await import('../src/admin-page.js'), page = ADMIN_PAGE(true), js = page.match(/<script>([\s\S]*?)<\/script>/)[1]; new vm.Script(js);
  const ids = new Set([...page.matchAll(/ id="([\w-]+)"/g)].map(m => m[1])); for (const [, id] of js.matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(ids.has(id), 'élément absent : ' + id);
  for (const v of ['accueil', 'comptes', 'machines', 'invitations', 'salons', 'journal', 'entretien']) assert.ok(page.includes(`data-view="${v}"`) && page.includes(`data-v="${v}"`), v);
  const part = (a, b) => js.slice(js.indexOf(a), js.indexOf(b)), ctx = { sp: { space: 'ab'.repeat(32), user: '<img src=x>', bytes: 1, seen: 1, blocked: null, account: { kind: 'ami', machines: 1 }, wipes: [], machines: [], waiting: [{ dev: 'w1', name: '<i>x</i>', code: 'AAAA-BBBB', at: 1 }], devices: [{ dev: 'd1', name: '<b>pc</b>', seen: 1, ver: '3.1.0' }] } };
  vm.runInNewContext(part('var esc = ', 'function toast(') + "var data = [sp], filter = 'all', opened = '', mFilter = 'all', meta = { latest: '3.2.0', signup: { mode: 'invite' } };" + part('function hard(', 'function render()') + 'this.d = detailHtml(sp); this.t = todoHtml();', ctx);
  assert.ok(ctx.d.includes('ab'.repeat(32) + '</span>') && ctx.d.includes('data-copy="' + 'ab'.repeat(32))); assert.match(ctx.d, /À mettre à jour/);
  for (const h of [ctx.d, ctx.t]) assert.ok(!/<img|<i>x|<b>pc/.test(h)); assert.match(ctx.t, /AAAA-BBBB/);
});

test('administration : offres reconnues au nombre de machines, prolongation à la date près', async () => {
  const { ADMIN_PAGE } = await import('../src/admin-page.js'), js = ADMIN_PAGE(true), a = js.indexOf('var KIND = '), ctx = { Date };
  vm.runInNewContext(js.slice(a, js.indexOf('function endTag(')) + 'this.o = offerName; this.m = addMonths;', ctx);
  assert.deepEqual([ctx.o('payant', 2), ctx.o('payant', 5), ctx.o('payant', 3), ctx.o('ami', 2)], ['Offre Solo', 'Offre Pro', 'Payant', 'Ami']);
  const y = new Date().getFullYear() + 1, on = (...x) => { const d = new Date(ctx.m(...x)); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'); };
  assert.equal(on(new Date(y, 0, 31, 12).getTime(), 1), `${y}-2-${new Date(y, 2, 0).getDate()}`, 'fin de mois'); assert.equal(on(new Date(y, 11, 15).getTime(), 12), `${y + 1}-12-15`);
  const past = ctx.m(Date.now() - 40 * 864e5, 1); assert.ok(past > Date.now() + 27 * 864e5, 'accès terminé : à partir d’aujourd’hui'); assert.ok(ctx.m(null, 1) > Date.now());
});

test('fenêtres (renommer, confirmer…) opaques : leur texte ne se mêle jamais à la page derrière, compte et admin', async () => {
  const { ADMIN_PAGE } = await import('../src/admin-page.js');
  for (const [name, page] of [['compte', ACCOUNT_PAGE], ['admin', ADMIN_PAGE(true, true)]]) {
    const glass = page.lastIndexOf('dialog{background:var(--glass)'), solid = page.lastIndexOf('dialog{background:var(--panel)!important}');
    assert.ok(solid > glass, `${name} : la dernière règle de fond d'une fenêtre doit être opaque`);
  }
});

test('documents du Savoir : comptés, bouton pour les effacer ; rien sans la fonction', () => {
  const html = loadMemory(), m = { on: true, since: 1, items: 1, bytes: 10, tokens: [], apps: [], max: 10, mcpUrl: 'https://x/memory/mcp' }, o = { host: 'x' };
  assert.doesNotMatch(html(m, o), /Savoir/); assert.match(html({ ...m, docs: { items: 2, bytes: 2048 } }, o), /2 documents de ton Savoir · 2 Ko.*data-a="docsclear"/s);
  assert.doesNotMatch(html({ ...m, docs: { items: 0, bytes: 0 } }, o), /docsclear/); assert.match(html({ ...m, docs: { items: null, bytes: null } }, o), /inconnu/);
});

// « Mes fichiers » dans la page : partie de la page entre ses repères, avec un faux navigateur
function filesPage({ entrer = { url: 'https://sessions.exemple.test/__porte?t=1&vers=%2Ffichiers' }, info = { app: 'https://sessions.exemple.test' }, search = '', until = 0 } = {}) {
  const a = ACCOUNT_PAGE.indexOf('/* ---- Mes fichiers ---- */'), b = ACCOUNT_PAGE.indexOf('/* ---- fin Mes fichiers ---- */');
  assert.ok(a > 0 && b > a, 'repères de Mes fichiers présents');
  const nodes = {}, asked = [], frames = [], timers = [], on = {}, shown = [], went = [], said = [];
  const node = () => ({ hidden: true, style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, replaceChildren(...k) { this.kids = k; }, innerHTML: '' });
  const ctx = {
    URLSearchParams, until, toast: t => said.push(t), location: { search, assign: u => went.push(u) },
    key: 'k'.repeat(64), view: 'fichiers', show: v => { shown.push(v); ctx.view = v; }, esc: s => s, $: s => (nodes[s] ||= node()),
    document: { createElement: () => { const f = { ...node(), contentWindow: {} }; frames.push(f); return f; }, addEventListener: (n, f) => { on[n] = f; } },
    window: { addEventListener: (n, f) => { on[n] = f; } }, setTimeout: f => timers.push(f),
    fetch: async (u, o) => { asked.push([u, o?.body ? JSON.parse(o.body) : null]); const v = u === '/serveur/info' ? info : entrer; return { ok: !!v, json: async () => v || {} }; },
  };
  vm.runInNewContext(ACCOUNT_PAGE.slice(a, b) + '\nthis.filesLink = filesLink; this.filesOpen = filesOpen; this.filesReset = filesReset;', ctx);
  const settle = () => new Promise(r => { setImmediate(r); });
  return { ctx, nodes, asked, frames, on, shown, went, said, settle, late: async () => { timers.splice(0).forEach(f => f()); await settle(); }, ready: (f, h = 500, origin = 'https://sessions.exemple.test') => on.message({ origin, source: f.contentWindow, data: { t: 'kalyxo-fichiers', h } }) };
}
const DOCS = { memory: { docs: {} } };

test('Mes fichiers : rubrique du menu comme les autres, jamais un lien vers un autre site', () => {
  assert.match(ACCOUNT_PAGE, /<button type="button" class="nv" id="navFiles" data-v="fichiers" hidden>/);
  assert.match(ACCOUNT_PAGE, /data-view="fichiers" hidden/);
  assert.match(ACCOUNT_PAGE, /var VIEWS = \[[^\]]*'fichiers'/);
});
test('Mes fichiers : accès déjà ouvert, la page s’affiche dans le cadre, sans redemander d’accès', async () => {
  const p = filesPage(); p.ctx.filesLink(DOCS); await p.settle();
  assert.equal(p.nodes['#navFiles'].hidden, false); assert.equal(p.frames.length, 1);
  const f = p.frames[0]; assert.equal(f.src, 'https://sessions.exemple.test/fichiers');
  assert.equal(f.attrs.sandbox, 'allow-scripts allow-same-origin allow-downloads', 'ne peut ni changer la page ni ouvrir de fenêtre');
  p.ready(f, 640); assert.equal(f.style.height, '640px'); await p.late();
  assert.equal(p.frames.length, 1); assert.deepEqual(p.asked.map(x => x[0]), ['/serveur/info']);
  p.ctx.filesOpen(); assert.equal(p.frames.length, 1, 'gardé d’une rubrique à l’autre');
});
test('Mes fichiers : accès fermé, ouvert avec la clé de la page ; toujours refusé : bouton vers la page seule', async () => {
  const p = filesPage(); p.ctx.filesLink(DOCS); await p.settle(); await p.late();
  assert.deepEqual(p.asked[1], ['/serveur/entrer', { key: 'k'.repeat(64), remember: false, next: '/fichiers' }]);
  assert.equal(p.frames[1].src, 'https://sessions.exemple.test/__porte?t=1&vers=%2Ffichiers');
  await p.late(); assert.match(p.nodes['#files'].innerHTML, /href="https:\/\/sessions\.exemple\.test\/fichiers"/);
});
test('Mes fichiers : cadre interdit par le serveur, bouton aussitôt et aucun accès demandé', async () => {
  const p = filesPage(); p.ctx.filesLink(DOCS); await p.settle();
  p.on.securitypolicyviolation({ effectiveDirective: 'frame-src' });
  assert.match(p.nodes['#files'].innerHTML, /target="_blank"/); await p.late();
  assert.equal(p.asked.length, 1);
});
test('Mes fichiers : message ou adresse d’ailleurs ignorés ; espace fermé : cadre retiré ; compte sans ce droit : accueil', async () => {
  const p = filesPage({ entrer: { url: 'https://pirate.test/__porte?t=1' } }); p.ctx.filesLink(DOCS); await p.settle();
  p.ready(p.frames[0], 900, 'https://pirate.test'); assert.notEqual(p.frames[0].style.height, '900px');
  await p.late(); assert.equal(p.frames.length, 1, 'adresse étrangère jamais chargée');
  const q = filesPage(); q.ctx.filesLink(DOCS); await q.settle(); q.ctx.key = ''; q.ctx.filesReset(); await q.late();
  assert.equal(q.asked.length, 1); assert.deepEqual(q.nodes['#files'].kids, []);
  const n = filesPage(); n.ctx.filesLink({}); assert.equal(n.nodes['#navFiles'].hidden, true); assert.deepEqual(n.shown, ['accueil']);
});
test('Mes sessions : ouvertes avec la clé de la page ; venu de leur adresse, sans rien toucher ; refus dit clairement', async () => {
  const app = 'https://sessions.exemple.test', ok = { url: app + '/__porte?t=1' };
  const p = filesPage({ entrer: ok, until: Date.now() + 1e6 }); p.ctx.view = 'accueil'; p.ctx.filesLink(DOCS); await p.settle();
  assert.equal(p.nodes['#navSessions'].hidden, false); assert.deepEqual(p.went, []);
  p.nodes['#navSessions'].onclick(); await p.settle();
  assert.deepEqual(p.asked[1], ['/serveur/entrer', { key: 'k'.repeat(64), remember: true, next: '/' }]); assert.deepEqual(p.went, [ok.url]);
  const q = filesPage({ entrer: ok, search: '?vers=%2F' }); q.ctx.view = 'accueil'; q.ctx.filesLink(DOCS); await q.settle(); await q.settle();
  assert.deepEqual(q.went, [ok.url]); q.ctx.filesLink(DOCS); await q.settle(); assert.equal(q.went.length, 1, 'une seule fois');
  const bad = filesPage({ entrer: { url: 'https://pirate.test/__porte?t=1' }, search: '?vers=%2F' }); bad.ctx.view = 'accueil'; bad.ctx.filesLink(DOCS); await bad.settle(); await bad.settle();
  assert.deepEqual(bad.went, []); assert.equal(bad.said.length, 1);
});
test('cadres permis par la page Mon compte : adresses voisines en https seulement', async () => {
  const { framesOf } = await import('../src/account-page.js');
  assert.equal(framesOf('sync.exemple.test'), 'https://*.exemple.test');
  for (const h of ['exemple.test', 'localhost:8799', '127.0.0.1:8799', '[::1]:8799']) assert.equal(framesOf(h), "'none'", h);
});
test('raccourcis de Mon compte : administration au propriétaire seulement, aucun hors de l’adresse du compte', () => {
  const a = ACCOUNT_PAGE.indexOf('function linksHtml('), b = ACCOUNT_PAGE.indexOf('var ACTOR = ', a), ctx = {};
  vm.runInNewContext(ACCOUNT_PAGE.slice(a, b) + '\nthis.f = linksHtml;', ctx);
  assert.match(ctx.f('compte.exemple.test', true), /https:\/\/admin\.exemple\.test\/"/); assert.doesNotMatch(ctx.f('compte.exemple.test', false), /admin\./);
  assert.equal(ctx.f('compte.exemple.test', true, true).match(/data-a="adminopen"/g).length, 3, 'administration, Cockpit et invitations par la même entrée');
  assert.match(ctx.f('compte.exemple.test', true, true, true), /data-to="dns"/); assert.doesNotMatch(ctx.f('compte.exemple.test', false, false, true), /dns/);
  assert.match(ctx.f('compte.exemple.test', false), /https:\/\/exemple\.test\/sessions\/aide\//);
  assert.match(ACCOUNT_PAGE, /id="navLinks" data-v="raccourcis" hidden/); assert.match(ACCOUNT_PAGE, /data-view="raccourcis" hidden/); assert.match(ACCOUNT_PAGE, /var VIEWS = \[[^\]]*'raccourcis'/);
  for (const h of ['sync.exemple.test', 'localhost', 'compte."><img>']) assert.equal(ctx.f(h, true), '');
});
