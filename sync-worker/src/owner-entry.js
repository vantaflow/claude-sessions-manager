// Entrée du propriétaire dans l'administration depuis Mon compte (3.147) : son code de synchro, puis, une fois par navigateur, un
// code à 6 chiffres reçu par mail. Boîte mail perdue : codes de secours à usage unique, puis changement d'adresse. Ni mot de passe
// ni application de codes. Toutes ces routes demandent la clé d'accès du compte propriétaire, et une demande de la page elle-même.
// POST /account/admin                 { }              → { url } (navigateur confirmé) ou { need: 'code', mail: 'k•••@…' }
// POST /account/admin/mail            { }              → { ok, mail }   code envoyé (10 min, 5 essais)
// POST /account/admin/open            { code }|{ rescue } → { url, rescue: [..] | undefined, left }   navigateur confirmé
// POST /account/admin/address         { mail }         → { ok }         navigateur confirmé ; code envoyé à la nouvelle adresse
// POST /account/admin/address-confirm { code }         → { ok, mail }
// POST /account/admin/rescue          { }              → { rescue: [..] }   anciens codes annulés
// url : https://admin.<domaine>/#entree=<billet> ; le billet (une minute, une fois) s'échange contre la session : POST /admin/api/enter
import { jsonBody, count, ipOf } from './limits.js';
import { isOwner } from './signup.js';
import { esc, para, badge, layout } from './mail.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async v => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const MIN = 60e3, HOUR = 60 * MIN, YEAR = 365 * 24 * HOUR, RESCUES = 8;
const MAIL = /^[^\s@<>"',;]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const COOKIE = /(?:^|;\s*)csm_proprio=([0-9a-f]{64})(?:;|$)/;
const hidden = m => m.replace(/^(.)[^@]*/, '$1•••');
export const entryReady = env => !!env.ADMIN_TOTP && !!env.RESEND_API_KEY && /@/.test(String(env.MAIL_FROM || ''));

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sans 0, O, 1, I, L
function pick(n, set) { // tirage sans biais
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 256 - (256 % set.length) && out.length < n) out += set[b % set.length];
  return out;
}
const LOCAL = /^(localhost|127\.0\.0\.1)$/;
function adminOf(url) {
  if (url.hostname.startsWith('compte.')) return `https://admin.${url.host.slice(7)}/`;
  return `${LOCAL.test(url.hostname) ? url.origin : 'https://' + url.host}/admin`;
}
const addressOf = async env => (await env.DB.prepare('SELECT mail FROM csm_owner_mail WHERE one = 1').first())?.mail || '';
const codeHash = (kind, code) => sha256(`csm-entree|${kind}|${code}`);

async function send(env, to, title, inner, text) {
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ from: String(env.MAIL_FROM), to: [to], subject: title, html: layout(title, inner), text }) });
    return r.status >= 200 && r.status < 300;
  } catch { return false; }
}
// un seul code en cours par usage : le nouveau remplace l'ancien. Écrit avant l'envoi, oublié si l'envoi échoue
async function mailCode(env, kind, to) {
  if (await count(env, 'entree-mail', HOUR) > 6 || await count(env, 'entree-mail-jour', 24 * HOUR) > 20) return json({ error: 'trop de codes demandés : réessaie dans une heure' }, 429);
  const code = pick(6, '0123456789'), h = await codeHash(kind, code);
  await env.DB.batch([env.DB.prepare('DELETE FROM csm_owner_codes WHERE kind = ?').bind(kind),
    env.DB.prepare('INSERT INTO csm_owner_codes (h, kind, mail, exp) VALUES (?, ?, ?, ?)').bind(h, kind, kind === 'neuf' ? to : '', Date.now() + 10 * MIN)]);
  const why = kind === 'neuf' ? 'Ce code confirme ta nouvelle adresse pour l’administration de Kalyxo.' : 'Ce code ouvre l’administration de Kalyxo sur un nouveau navigateur.';
  const ok = await send(env, to, 'Ton code Kalyxo', para(esc(why)) + badge(code) + para('Il marche une fois, pendant 10 minutes. <b>Tu n’as rien demandé ?</b> Quelqu’un connaît ton code de synchro : change-le dans Kalyxo, Réglages › Synchronisation.'),
    `${why}\n\n${code}\n\nIl marche une fois, pendant 10 minutes.\nTu n'as rien demandé ? Quelqu'un connaît ton code de synchro : change-le dans Kalyxo, Réglages > Synchronisation.`);
  if (ok) return json({ ok: true, mail: hidden(to) });
  await env.DB.prepare('DELETE FROM csm_owner_codes WHERE h = ?').bind(h).run();
  return json({ error: 'le mail n’est pas parti : réessaie dans un instant' }, 502);
}
// code consommé en une seule écriture (deux demandes ensemble : une seule passe). Essais comptés avant : 5 par code envoyé
async function useCode(env, kind, code) {
  if (await count(env, 'entree-essai:' + kind, 10 * MIN) > 5 || await count(env, 'entree-essai-jour:' + kind, 24 * HOUR) > 40) return { stop: json({ error: 'trop d’essais : attends 10 minutes, puis demande un nouveau code' }, 429) };
  const r = await env.DB.prepare('DELETE FROM csm_owner_codes WHERE h = ? AND kind = ? AND exp > ? RETURNING mail').bind(await codeHash(kind, code), kind, Date.now()).first();
  return r ? { mail: r.mail } : { stop: json({ error: kind === 'secours' ? 'code de secours inconnu ou déjà utilisé' : 'code faux ou périmé' }, 403) };
}
async function newRescue(env) {
  const list = Array.from({ length: RESCUES }, () => pick(12, LETTERS)), hs = await Promise.all(list.map(c => codeHash('secours', c)));
  await env.DB.batch([env.DB.prepare(`DELETE FROM csm_owner_codes WHERE kind = 'secours'`),
    ...hs.map(h => env.DB.prepare(`INSERT INTO csm_owner_codes (h, kind, exp) VALUES (?, 'secours', ?)`).bind(h, Date.now() + 20 * YEAR))]);
  return list.map(c => c.match(/.{4}/g).join('-'));
}
const rescueLeft = async env => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM csm_owner_codes WHERE kind = 'secours'`).first()).n;
async function pass(env, kind, ms) {
  const v = random(32), now = Date.now();
  await env.DB.batch([env.DB.prepare('DELETE FROM csm_owner_passes WHERE exp < ?').bind(now), env.DB.prepare('INSERT INTO csm_owner_passes (h, kind, exp) VALUES (?, ?, ?)').bind(await sha256(v), kind, now + ms)]);
  return v;
}
const trusted = async (req, env) => {
  const c = COOKIE.exec(req.headers.get('cookie') || '')?.[1];
  return !!c && !!(await env.DB.prepare(`SELECT 1 AS x FROM csm_owner_passes WHERE h = ? AND kind = 'navigateur' AND exp > ?`).bind(await sha256(c), Date.now()).first());
};
const ticketUrl = async (env, url) => `${adminOf(url)}#entree=${await pass(env, 'billet', MIN)}`;
// billet échangé une seule fois (src/security.js, /admin/api/enter)
export const takeTicket = async (env, v) => /^[0-9a-f]{64}$/.test(String(v || '')) && !!(await env.DB.prepare(`DELETE FROM csm_owner_passes WHERE h = ? AND kind = 'billet' AND exp > ? RETURNING h`).bind(await sha256(String(v)), Date.now()).first());
export const isOwnerSpace = async (env, space) => isOwner(env, space, await env.DB.prepare('SELECT owner, replaced FROM csm_accounts WHERE space = ?').bind(space).first());

// ---- une fonction par geste ; c : { req, env, url, b, to (adresse actuelle), log, alert }
const digits = v => String(v || '').replace(/\D/g, '');
async function openWith({ req, env, url, b, log, alert }) {
  const rescue = String(b?.rescue || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const r = rescue ? await useCode(env, 'secours', rescue) : await useCode(env, 'mail', digits(b?.code));
  if (r.stop) { log('échec de l’entrée depuis Mon compte'); return r.stop; }
  const v = await pass(env, 'navigateur', YEAR), left = await rescueLeft(env), fresh = !rescue && !left ? await newRescue(env) : null;
  log(rescue ? 'navigateur confirmé par un code de secours' : 'navigateur confirmé par mail');
  alert(`administration ouverte sur un nouveau navigateur${rescue ? ', avec un code de secours' : ''} (${ipOf(req) || 'adresse inconnue'})`);
  return json({ url: await ticketUrl(env, url), left: fresh ? fresh.length : left, ...(fresh ? { rescue: fresh } : {}), ...(rescue ? { change: true } : {}) }, 200,
    { 'set-cookie': `csm_proprio=${v}; Path=/account/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${YEAR / 1000}` });
}
function newAddress({ env, b }) {
  const mail = String(b?.mail || '').trim();
  return mail.length <= 200 && MAIL.test(mail) ? mailCode(env, 'neuf', mail) : json({ error: 'adresse mail invalide' }, 400);
}
async function confirmAddress({ env, b, to, log, alert }) {
  const r = await useCode(env, 'neuf', digits(b?.code));
  if (r.stop) return r.stop;
  await env.DB.prepare('INSERT INTO csm_owner_mail (one, mail, at) VALUES (1, ?1, ?2) ON CONFLICT(one) DO UPDATE SET mail = ?1, at = ?2').bind(r.mail, Date.now()).run();
  log('adresse mail de l’administration changée'); alert('adresse mail de l’administration changée');
  await send(env, to, 'Adresse Kalyxo changée', para('L’administration de Kalyxo envoie maintenant ses codes à une autre adresse. <b>Ce n’est pas toi ?</b> Change ton code de synchro et utilise un code de secours.'), 'L\'administration de Kalyxo envoie maintenant ses codes à une autre adresse. Ce n\'est pas toi ? Change ton code de synchro et utilise un code de secours.');
  return json({ ok: true, mail: hidden(r.mail) });
}
async function renewRescue({ env, log }) {
  const rescue = await newRescue(env);
  log('codes de secours de l’administration refaits');
  return json({ rescue });
}
const FREE = { '/mail': ({ env, to }) => mailCode(env, 'mail', to), '/open': openWith };
const KNOWN = { '/address': newAddress, '/address-confirm': confirmAddress, '/rescue': renewRescue }; // navigateur confirmé seulement
const at = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);

export async function ownerEntry(req, env, url, space, { samePage, log, alert }) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!entryReady(env) || !(await isOwnerSpace(env, space))) return json({ error: 'not found' }, 404);
  if (!samePage) return json({ error: 'demande refusée : venue d’une autre page' }, 403);
  const { b } = await jsonBody(req, 2048), what = url.pathname.slice('/account/admin'.length), to = await addressOf(env), c = { req, env, url, b, to, log, alert };
  if (!to) return json({ error: 'aucune adresse mail n’est encore liée à ce compte' }, 409);
  if (at(FREE, what)) return at(FREE, what)(c);
  const known = await trusted(req, env);
  if (what === '') return known ? json({ url: await ticketUrl(env, url), mail: hidden(to), left: await rescueLeft(env) }) : json({ need: 'code', mail: hidden(to) });
  if (!at(KNOWN, what)) return json({ error: 'not found' }, 404);
  return known ? at(KNOWN, what)(c) : json({ error: 'navigateur pas encore confirmé', need: 'code' }, 403);
}
