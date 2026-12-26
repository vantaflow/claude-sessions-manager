// Entrée du propriétaire dans l'administration depuis Mon compte (3.147) : son code de synchro, puis, une fois par navigateur, un
// code à 6 chiffres reçu par mail. Boîte mail perdue : codes de secours à usage unique, puis changement d'adresse. Ni mot de passe
// ni application de codes. Toutes ces routes demandent la clé d'accès du compte propriétaire, et une demande de la page elle-même.
// POST /account/admin                 { }              → { url } (navigateur confirmé) ou { need: 'code', mail: 'k•••@…' }
// POST /account/admin/mail            { }              → { ok, mail }   code envoyé (10 min, 5 essais)
// POST /account/admin/open            { code }|{ rescue } → { url, rescue: [..] | undefined, left }   navigateur confirmé
// POST /account/admin/address         { mail }         → { ok }         navigateur confirmé ; code envoyé à la nouvelle adresse
// POST /account/admin/address-confirm { code }         → { ok, mail }
// POST /account/admin/rescue          { }              → { rescue: [..] }   anciens codes annulés
// POST /account/admin/pulls           { }              → propositions du serveur (src/approve.js)
// POST /account/admin/pull-merge      { n, sha }       → { ok }
// url : https://admin.<domaine>/#entree=<billet> ; le billet (une minute, une fois) s'échange contre la session : POST /admin/api/enter
import { jsonBody, count, ipOf } from './limits.js';
import { isOwner, ownerSet } from './signup.js';
import { esc, para, badge, layout } from './mail.js';
import { approveReady, list, merge } from './approve.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async v => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const MIN = 60e3, HOUR = 60 * MIN, YEAR = 365 * 24 * HOUR, RESCUES = 8;
const MAIL = /^[^\s@<>"',;]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const NAME = '__Host-csm_proprio', COOKIE = /(?:^|;\s*)__Host-csm_proprio=([0-9a-f]{64})(?:;|$)/; // __Host- : un site voisin (app.) ne peut pas en poser un faux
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

async function send(env, to, subject, title, inner, text) {
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ from: String(env.MAIL_FROM), to: [to], subject, html: layout(title, inner), text }) });
    return r.status >= 200 && r.status < 300;
  } catch { return false; }
}
// un seul code en cours par usage : le nouveau remplace l'ancien. Écrit avant l'envoi, oublié si l'envoi échoue
// compteurs propres au compte : code de synchro volé puis changé, ils repartent de zéro
async function mailCode(env, space, kind, to) {
  if (await count(env, `entree-mail:${kind}:${space}`, HOUR) > 6 || await count(env, `entree-mail-jour:${kind}:${space}`, 24 * HOUR) > 20) return json({ error: 'trop de codes demandés : réessaie dans une heure' }, 429);
  const code = pick(6, '0123456789'), h = await codeHash(kind, code);
  await env.DB.batch([env.DB.prepare('DELETE FROM csm_owner_codes WHERE kind = ?').bind(kind),
    env.DB.prepare('INSERT INTO csm_owner_codes (h, kind, mail, exp) VALUES (?, ?, ?, ?)').bind(h, kind, kind === 'neuf' ? to : '', Date.now() + 10 * MIN)]);
  const why = kind === 'neuf' ? 'Ce code confirme ta nouvelle adresse pour l’administration de Kalyxo.' : 'Ce code ouvre l’administration de Kalyxo sur un nouveau navigateur.';
  const ok = await send(env, to, `${code} : ton code Kalyxo`, // code dans le titre : jamais deux codes regroupés dans une même conversation
    'Ton code Kalyxo', para(esc(why)) + badge(code) + para('Il marche une fois, pendant 10 minutes. <b>Tu n’as rien demandé ?</b> Quelqu’un connaît ton code de synchro : change-le dans Kalyxo, Réglages › Synchronisation.'),
    `${why}\n\n${code}\n\nIl marche une fois, pendant 10 minutes.\nTu n'as rien demandé ? Quelqu'un connaît ton code de synchro : change-le dans Kalyxo, Réglages > Synchronisation.`);
  if (ok) return json({ ok: true, mail: hidden(to) });
  await env.DB.prepare('DELETE FROM csm_owner_codes WHERE h = ?').bind(h).run();
  return json({ error: 'le mail n’est pas parti : réessaie dans un instant' }, 502);
}
// Code consommé en une seule écriture (deux demandes ensemble : une seule passe). Mail : 5 essais par code envoyé, comptés avant la
// vérification et seulement si un code attend. Secours (59 bits) : 10 essais par heure et par adresse, sans borne commune qui
// laisserait un voleur du code de synchro fermer cette porte
async function useCode(env, space, kind, code, ip) {
  if (kind === 'secours') {
    if (await count(env, `entree-secours:${space}:${ip}`, HOUR) > 10) return { stop: json({ error: 'trop d’essais : réessaie dans une heure' }, 429) };
  } else {
    const t = await env.DB.prepare('UPDATE csm_owner_codes SET tries = tries + 1 WHERE kind = ? AND exp > ? RETURNING tries').bind(kind, Date.now()).first();
    if (t && t.tries > 5) return { stop: json({ error: 'trop d’essais sur ce code : demande-en un nouveau' }, 429) };
  }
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
async function pass(env, space, kind, ms) {
  const v = random(32), now = Date.now();
  await env.DB.batch([env.DB.prepare('DELETE FROM csm_owner_passes WHERE exp < ?').bind(now), env.DB.prepare('INSERT INTO csm_owner_passes (h, kind, space, exp) VALUES (?, ?, ?, ?)').bind(await sha256(v), kind, space, now + ms)]);
  return v;
}
export const trustedBrowser = async (req, env, space) => {
  const c = COOKIE.exec(req.headers.get('cookie') || '')?.[1];
  return !!c && !!(await env.DB.prepare(`SELECT 1 AS x FROM csm_owner_passes WHERE h = ? AND kind = 'navigateur' AND space = ? AND exp > ?`).bind(await sha256(c), space, Date.now()).first());
};
const ticketUrl = async (env, url, space) => `${adminOf(url)}#entree=${await pass(env, space, 'billet', MIN)}`;
export const isOwnerSpace = async (env, space) => isOwner(env, space, await env.DB.prepare('SELECT owner, replaced FROM csm_accounts WHERE space = ?').bind(space).first());
// billet échangé une seule fois (src/security.js, /admin/api/enter) → compte du propriétaire, ou ''
export async function takeTicket(env, v) {
  if (!/^[0-9a-f]{64}$/.test(String(v || ''))) return '';
  const r = await env.DB.prepare(`DELETE FROM csm_owner_passes WHERE h = ? AND kind = 'billet' AND exp > ? RETURNING space`).bind(await sha256(String(v)), Date.now()).first();
  return r && await isOwnerSpace(env, r.space) ? r.space : '';
}
// session de l'administration ouverte ainsi : liée au compte, donc fermée dès que son code de synchro change
export const linkSession = (env, h, space, exp) => env.DB.prepare(`INSERT INTO csm_owner_passes (h, kind, space, exp) VALUES (?, 'session', ?, ?)`).bind(h, space, exp).run();
export async function sessionStands(env, h) {
  let r; try { r = await env.DB.prepare(`SELECT space FROM csm_owner_passes WHERE h = ? AND kind = 'session'`).bind(h).first(); } catch { return !(await entryOnly(env)); } // table pas encore créée
  return r ? isOwnerSpace(env, r.space) : !(await entryOnly(env));
}
// ADMIN_ENTRY=compte : mot de passe et application de codes retirés, sauf si cette entrée-ci n'est pas utilisable (jamais les deux fermées)
export async function entryUsable(env) {
  if (!entryReady(env) || !ownerSet(env)) return false;
  try { return !!(await addressOf(env)); } catch { return false; }
}
export const entryOnly = async env => env.ADMIN_ENTRY === 'compte' && await entryUsable(env);
// tous les navigateurs du propriétaire oubliés, administration fermée partout
export const forgetBrowsers = env => env.DB.batch([env.DB.prepare(`DELETE FROM csm_admin_sessions WHERE h IN (SELECT h FROM csm_owner_passes WHERE kind = 'session')`), env.DB.prepare('DELETE FROM csm_owner_passes')]);

// gestes sensibles annoncés à l'adresse actuelle (échec d'envoi : le geste reste fait, et journalisé)
const NOT_YOU = 'Ce n’est pas toi ? Change ton code de synchro dans Kalyxo, Réglages › Synchronisation : tout ce qui est ouvert se ferme.';
const warn = (env, to, what) => send(env, to, 'Sécurité de ton compte Kalyxo', 'Sécurité de ton compte Kalyxo', para(esc(what)) + para('<b>' + esc(NOT_YOU) + '</b>'), what + '\n\n' + NOT_YOU);
// ---- une fonction par geste ; c : { req, env, url, b, to (adresse actuelle), log, alert }
const digits = v => String(v || '').replace(/\D/g, '');
async function openWith({ req, env, url, b, space, to, log, alert }) {
  const rescue = String(b?.rescue || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const r = rescue ? await useCode(env, space, 'secours', rescue, ipOf(req)) : await useCode(env, space, 'mail', digits(b?.code));
  if (r.stop) { log('échec de l’entrée depuis Mon compte'); return r.stop; }
  const v = await pass(env, space, 'navigateur', YEAR), left = await rescueLeft(env), fresh = !rescue && !left ? await newRescue(env) : null;
  log(rescue ? 'navigateur confirmé par un code de secours' : 'navigateur confirmé par mail');
  alert(`administration ouverte sur un nouveau navigateur${rescue ? ', avec un code de secours' : ''} (${ipOf(req) || 'adresse inconnue'})`);
  if (rescue) await warn(env, to, 'Un code de secours a ouvert l’administration de Kalyxo sur un nouveau navigateur.');
  return json({ url: await ticketUrl(env, url, space), left: fresh ? fresh.length : left, ...(fresh ? { rescue: fresh } : {}), ...(rescue ? { change: true } : {}) }, 200,
    { 'set-cookie': `${NAME}=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${YEAR / 1000}` });
}
function newAddress({ env, space, b }) {
  const mail = String(b?.mail || '').trim();
  return mail.length <= 200 && MAIL.test(mail) ? mailCode(env, space, 'neuf', mail) : json({ error: 'adresse mail invalide' }, 400);
}
async function confirmAddress({ env, space, b, to, log, alert }) {
  const r = await useCode(env, space, 'neuf', digits(b?.code));
  if (r.stop) return r.stop;
  await env.DB.prepare('INSERT INTO csm_owner_mail (one, mail, at) VALUES (1, ?1, ?2) ON CONFLICT(one) DO UPDATE SET mail = ?1, at = ?2').bind(r.mail, Date.now()).run();
  log('adresse mail de l’administration changée'); alert('adresse mail de l’administration changée');
  await warn(env, to, 'L’administration de Kalyxo envoie maintenant ses codes à une autre adresse.');
  return json({ ok: true, mail: hidden(r.mail) });
}
async function renewRescue({ env, to, log, alert }) {
  const rescue = await newRescue(env);
  log('codes de secours de l’administration refaits'); alert('codes de secours de l’administration refaits');
  await warn(env, to, 'Les codes de secours de l’administration de Kalyxo ont été refaits. Les anciens ne marchent plus.');
  return json({ rescue });
}
async function pulls({ env }) {
  if (!approveReady(env)) return json({ error: 'not found' }, 404);
  try { return json(await list(env)); } catch (e) { console.error('propositions :', e.message); return json({ error: 'GitHub ne répond pas : réessaie dans un instant' }, 502); }
}
async function pullMerge({ env, b, log, alert }) {
  if (!approveReady(env)) return json({ error: 'not found' }, 404);
  let r; try { r = await merge(env, b?.n, String(b?.sha || '')); } catch (e) { console.error('fusion :', e.message); r = { status: 502, error: 'GitHub ne répond pas : réessaie dans un instant' }; }
  if (!r.ok) return json({ error: r.error }, r.status);
  log(`proposition ${b.n} mise en ligne`); alert(`proposition ${b.n} approuvée depuis Mon compte`);
  return json({ ok: true });
}
const FREE = { '/mail': ({ env, space, to }) => mailCode(env, space, 'mail', to), '/open': openWith };
const KNOWN = { '/address': newAddress, '/address-confirm': confirmAddress, '/rescue': renewRescue, '/pulls': pulls, '/pull-merge': pullMerge }; // navigateur confirmé seulement
const at = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);

export async function ownerEntry(req, env, url, space, { samePage, log, alert }) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!entryReady(env) || !(await isOwnerSpace(env, space))) return json({ error: 'not found' }, 404);
  if (!samePage) return json({ error: 'demande refusée : venue d’une autre page' }, 403);
  const { b } = await jsonBody(req, 2048), what = url.pathname.slice('/account/admin'.length), to = await addressOf(env), c = { req, env, url, b, space, to, log, alert };
  if (!to) return json({ error: 'aucune adresse mail n’est encore liée à ce compte' }, 409);
  if (at(FREE, what)) return at(FREE, what)(c);
  const known = await trustedBrowser(req, env, space);
  if (what === '') return known ? json({ url: await ticketUrl(env, url, space), mail: hidden(to), left: await rescueLeft(env) }) : json({ need: 'code', mail: hidden(to) });
  if (!at(KNOWN, what)) return json({ error: 'not found' }, 404);
  return known ? at(KNOWN, what)(c) : json({ error: 'navigateur pas encore confirmé', need: 'code' }, 403);
}
