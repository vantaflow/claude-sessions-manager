'use strict';
// Mot de passe maître : toute l'application verrouillée (liste des sessions, terminaux, réglages, coffre…).
// Appliqué côté serveur aux fenêtres de cette machine (requêtes d'un navigateur ou de l'app : en-tête Sec-Fetch-Mode,
// WebSocket avec Origin) : sans ticket de déverrouillage, toute route /api répond 423 et le WebSocket se ferme.
// Les appels internes (hooks des sessions, menu de la barre des tâches, serveur MCP) ne passent pas par ce verrou ;
// les pilotes distants ont leur propre appairage. Empreinte scrypt seulement (DATA/master.json), jamais le mot de passe.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { check, makeLock } = require('./lock');

module.exports = function (ctx) {
  const { route, json, readBody, DATA } = ctx;
  const FILE = path.join(DATA, 'master.json');
  let M = null; try { M = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (!M?.hash) M = null; } catch { M = null; }
  const tickets = new Set();
  let fails = { n: 0, until: 0 };
  const save = () => { if (M) { fs.writeFileSync(FILE + '.tmp', JSON.stringify(M), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); } else { try { fs.unlinkSync(FILE); } catch { } } };
  function attempt(password) {
    if (Date.now() < fails.until) return { ok: false, code: 429, error: `Trop d'essais : réessaie dans ${Math.ceil((fails.until - Date.now()) / 1000)} s` };
    if (!check(M, password)) {
      fails.n++; if (fails.n >= 5) fails.until = Date.now() + Math.min(300, 15 * 2 ** (fails.n - 5)) * 1000;
      return { ok: false, code: 403, error: 'Mot de passe incorrect' };
    }
    fails = { n: 0, until: 0 };
    return { ok: true };
  }
  const OPEN = new Set(['/api/master', '/api/master/unlock', '/api/version']);
  const fromWindow = req => !!req.headers['sec-fetch-mode'] && !req.headers['x-csm-remote'];
  const valid = tk => !!tk && tickets.has(String(tk));
  // route HTTP bloquée ? (server.js, après le contrôle du jeton)
  ctx.masterBlocked = (req, p) => !!M && fromWindow(req) && !OPEN.has(p) && !valid(req.headers['x-csm-master']);
  // WebSocket d'une fenêtre : refusé sans ticket (paramètre master de l'adresse)
  ctx.masterWsBlocked = (req, url) => !!M && !!req.headers.origin && !url.searchParams.get('remote') && !valid(url.searchParams.get('master'));
  // effacement d'une machine (lib/wipe.js) : verrou exigé quels que soient les en-têtes, un appel sans Sec-Fetch-Mode compris
  ctx.masterStrict = req => !!M && !valid(req.headers['x-csm-master']);
  ctx.masterOn = () => !!M;
  ctx.masterCheck = password => (M ? attempt(String(password || '')) : { ok: false, code: 403, error: 'aucun mot de passe maître' });
  const issue = () => { const tk = crypto.randomBytes(18).toString('hex'); tickets.add(tk); return tk; };

  route('GET', /^\/api\/master$/, async ({ req, res }) => json(res, 200, { enabled: !!M, hint: M?.hint || '', unlocked: valid(req.headers['x-csm-master']) }));
  route('POST', /^\/api\/master\/unlock$/, async ({ req, res }) => {
    if (!M) return json(res, 200, { ticket: '' });
    const a = attempt((await readBody(req) || {}).password);
    if (!a.ok) return json(res, a.code, { error: a.error });
    json(res, 200, { ticket: issue() });
  });
  // reverrouiller cette fenêtre : son ticket oublié
  route('POST', /^\/api\/master\/lock$/, async ({ req, res }) => { tickets.delete(String(req.headers['x-csm-master'] || '')); json(res, 200, {}); });
  // définir ou changer (déjà déverrouillée : la route est gardée ; ancien mot de passe demandé en plus)
  route('POST', /^\/api\/master\/set$/, async ({ req, res }) => {
    const { password, current, hint } = await readBody(req) || {};
    if (typeof password !== 'string' || password.length < 4) return json(res, 400, { error: 'mot de passe trop court (4 caractères minimum)' });
    if (M) { const a = attempt(current); if (!a.ok) return json(res, a.code, { error: a.code === 429 ? a.error : 'mot de passe actuel incorrect' }); }
    M = makeLock(password, hint); save();
    tickets.clear(); // toutes les fenêtres redemandent le mot de passe
    json(res, 200, { enabled: true, ticket: issue() });
  });
  route('POST', /^\/api\/master\/remove$/, async ({ req, res }) => {
    if (!M) return json(res, 200, { enabled: false });
    const a = attempt((await readBody(req) || {}).password);
    if (!a.ok) return json(res, a.code, { error: a.code === 429 ? a.error : 'mot de passe incorrect' });
    M = null; save(); tickets.clear();
    json(res, 200, { enabled: false });
  });
};
