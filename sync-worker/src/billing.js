// Abonnements payés chez Creem (revendeur officiel : lui seul voit la carte). Facultatif : sans CREEM_API_KEY,
// CREEM_WEBHOOK_SECRET et CREEM_PRODUCTS, ou si l'inscription est libre, ces adresses répondent 404.
// CREEM_PRODUCTS : « prod_xxx=2,prod_yyy=5 » (produit = nombre de machines).
//
// POST /billing/creem  événements signés (HMAC-SHA256 du corps brut, creem-signature). Un paiement crée l'invitation de
//   l'abonnement, puis repousse sa fin d'accès ou celle du compte qui s'en est servi (et de sa suite, après un changement de
//   code). Remboursement complet ou litige : fin d'accès immédiate, donc lecture seule 30 jours (signup.js). Une résiliation ne
//   change rien : l'accès va jusqu'à la fin du mois payé. Rejouable et dans le désordre : seule une période plus longue compte.
// GET /merci           retour après paiement : le numéro de paiement reçu est vérifié chez Creem (clé limitée à la lecture des
//   paiements), puis le code d'invitation est affiché tant qu'il n'a pas servi.
//
// Code envoyé aussi par e-mail si RESEND_API_KEY et MAIL_FROM sont réglés (Resend), avec reprise ; échec : alerte, et l'administration
// le redonne. Le paiement, lui, n'en dépend jamais.
//
// Le code n'est jamais gardé : il se recalcule (HMAC du numéro d'abonnement), la base n'en a que l'empreinte.
import { layout, para, badge, steps, link, rule } from './mail.js';
import { audit, alert, sha256 } from './security.js';
import { count, ipOf, plain } from './limits.js';
import { readBody } from './read-body.js';
import { managed, codeFrom, hashCode, LINE } from './signup.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const enc = new TextEncoder(), HOUR = 3600e3, DAY = 864e5, GRACE = 3 * DAY, KEEP = 400 * DAY; // GRACE : le temps que Creem retente un paiement refusé
const SUB = /^sub_[A-Za-z0-9]{6,60}$/, NAMES = { 2: 'Solo', 5: 'Pro', 10: 'Équipe' };
const text = (v, n) => String(v ?? '').replace(/\p{C}/gu, ' ').trim().slice(0, n);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function hmac(secret, v) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, typeof v === 'string' ? enc.encode(v) : v));
}
// même durée quel que soit l'endroit de la différence
function same(a, b) { const x = String(a || '').toLowerCase(); if (x.length !== b.length) return false; let d = 0; for (let i = 0; i < b.length; i++) d |= x.charCodeAt(i) ^ b.charCodeAt(i); return !d; }

export const productsOf = env => new Map(String(env.CREEM_PRODUCTS || '').split(',').map(p => p.trim().split('=')).filter(([p, n]) => /^prod_[A-Za-z0-9]+$/.test(p || '') && /^\d{1,2}$/.test(n || '') && +n > 0 && +n <= 50).map(([p, n]) => [p, +n]));
export const billingOn = env => managed(env) && !!env.CREEM_API_KEY && String(env.CREEM_WEBHOOK_SECRET || '').length >= 16 && productsOf(env).size > 0;
const codeOf = async (env, sub) => codeFrom(await hmac(env.CREEM_WEBHOOK_SECRET, 'csm-abonnement|' + sub));
export const offerOf = n => NAMES[n] || `${n} machines`;

// fin d'accès et machines d'un abonnement, reportées sur l'invitation pas encore utilisée et sur le compte en service
const applied = (env, sub) => [
  env.DB.prepare(`UPDATE csm_invitations SET until = (SELECT until FROM csm_billing WHERE sub = ?1), machines = (SELECT machines FROM csm_billing WHERE sub = ?1) WHERE id = (SELECT invite FROM csm_billing WHERE sub = ?1) AND used IS NULL`).bind(sub),
  env.DB.prepare(`UPDATE csm_accounts SET told = 0, until = (SELECT until FROM csm_billing WHERE sub = ?1), machines = (SELECT machines FROM csm_billing WHERE sub = ?1) WHERE kind = 'payant' AND replaced IS NULL AND gone IS NULL
    AND ${LINE('csm_accounts.space')} = (SELECT ${LINE('i.space')} FROM csm_invitations i JOIN csm_billing b ON b.invite = i.id WHERE b.sub = ?1 AND i.space IS NOT NULL)`).bind(sub),
];

async function paid(env, ctx, req, o) {
  const sub = String(o.id || ''), product = String(o.product?.id || o.product || ''), machines = productsOf(env).get(product), end = Date.parse(o.current_period_end_date || '');
  if (!SUB.test(sub) || !Number.isFinite(end)) return json({ error: 'abonnement illisible' }, 400);
  if (!machines) { void alert(env, ctx, `paiement Creem pour un produit inconnu de ce serveur (${plain(product)}) : rien n'a été créé`); return json({ ok: true, ignored: 'produit' }); }
  const now = Date.now(), who = text(o.customer?.name, 80) || text(o.customer?.email, 80) || 'Client Creem', mail = String(o.customer?.email ?? '').trim(), email = mail.length <= 200 ? text(mail, 200) : '', until = end + GRACE;
  const id = (await sha256('csm-abonnement|' + sub)).slice(0, 16), h = await hashCode(await codeOf(env, sub));
  const before = await env.DB.prepare('SELECT until FROM csm_billing WHERE sub = ?').bind(sub).first();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO csm_billing (sub, customer, product, machines, person, email, status, until, stop, invite, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'actif', ?7, 0, ?8, ?9)
      ON CONFLICT(sub) DO UPDATE SET product = excluded.product, machines = excluded.machines, person = excluded.person, email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE csm_billing.email END, status = 'actif', until = excluded.until WHERE excluded.until >= csm_billing.until AND excluded.until > csm_billing.stop`)
      .bind(sub, text(o.customer?.id || o.customer, 80), product, machines, who, email, until, id, now),
    env.DB.prepare(`INSERT INTO csm_invitations (id, h, person, kind, months, note, machines, until, created, exp) SELECT ?2, ?3, person, 'payant', 0, 'abonnement Creem', machines, until, ?4, ?5 FROM csm_billing WHERE sub = ?1 ON CONFLICT DO NOTHING`).bind(sub, id, h, now, now + 365 * DAY),
    ...applied(env, sub),
    env.DB.prepare('DELETE FROM csm_billing WHERE until < ?').bind(now - KEEP),
  ]);
  ctx.waitUntil(mailCodes(env, ctx, sub));
  if (!before) { void audit(env, ctx, req, 'serveur', 'abonnement payé', { detail: `${who} · ${offerOf(machines)}` }); void alert(env, ctx, `nouvel abonnement ${offerOf(machines)} : ${plain(who)}`); }
  return json({ ok: true });
}
const MAIL = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,190}\.[^\s@<>",;.]{2,}$/;
export const mailOn = env => !!env.RESEND_API_KEY && /@/.test(String(env.MAIL_FROM || ''));
// texte et HTML (mail.js), sans rien qui vienne du client : ni nom, ni lien autre que ceux du produit
export function codeMail(code, machines, contact) {
  const offer = offerOf(machines);
  const team = offer === 'Équipe' ? 'Team' : offer;
  const thanks = `Merci pour votre abonnement <b>${esc(offer)}</b> (${Number(machines)} ordinateurs). Voici votre code d’accès :`;
  const thanksEn = `Thank you for your <b>${esc(team)}</b> subscription (${Number(machines)} computers). Your access code is above.`;
  const help = contact ? `\nUne question ? / Need help? ${contact}\n` : '';
  const inner = `${para(thanks)}${badge(code)}
${steps(['Installez ' + link('https://csm.kalyxo.cc/#telecharger', 'Kalyxo Sessions') + '.', 'Ouvrez <b>Réglages › Synchronisation</b> et créez votre code de synchro.', 'Collez le code d’accès ci-dessus quand il est demandé.'])}
${para('Ce code sert une seule fois. Votre code de synchro, lui, ne peut pas être récupéré : notez-le en lieu sûr.')}${para('Pour gérer ou arrêter l’abonnement, utilisez le lien reçu de Creem.')}${rule}
<h2 style="margin:0 0 14px;font:700 17px/1.3 Arial,Helvetica,sans-serif;color:#1f1b18">In English</h2>${para(thanksEn)}
${steps(['Install ' + link('https://csm.kalyxo.cc/en.html#download', 'Kalyxo Sessions') + '.', 'Open <b>Settings › Sync</b> and create your sync code.', 'Paste the access code when asked.'])}
${para('It works once. Your sync code cannot be recovered, so keep it somewhere safe. To manage or cancel your subscription, use the link you received from Creem.')}`;
  const foot = contact ? `Une question ? / Need help? ${esc(contact)}` : '';
  return { subject: 'Votre code d’accès Kalyxo Sync / Your Kalyxo Sync access code', text: `Merci pour votre abonnement ${offer} (${machines} ordinateurs).

Votre code d’accès :

${code}

1. Installez Kalyxo Sessions : https://csm.kalyxo.cc/#telecharger
2. Ouvrez Réglages › Synchronisation et créez votre code de synchro.
3. Collez le code d’accès ci-dessus quand il est demandé.

Ce code sert une seule fois. Votre code de synchro, lui, ne peut pas être récupéré : notez-le en lieu sûr.

Pour gérer ou arrêter l’abonnement, utilisez le lien reçu de Creem.

----------

Thank you for your ${team} subscription (${machines} computers). Your access code is above.

1. Install Kalyxo Sessions: https://csm.kalyxo.cc/en.html#download
2. Open Settings › Sync and create your sync code.
3. Paste the access code when asked.

It works once. Your sync code cannot be recovered, so keep it somewhere safe.
To manage or cancel your subscription, use the link you received from Creem.
${help}`,
  html: layout('Votre code d’accès Kalyxo Sync', inner, foot) };
}
// Envoi avec reprise : la liste à servir se déduit des abonnements récents dont le code n'a pas servi ; csm_billing_mail n'en garde
// que l'avancement. Chaque essai est réservé (due) avant l'appel : deux événements ensemble n'envoient qu'une fois, et un arrêt en
// plein envoi est repris par la minuterie (scheduled, toutes les 5 minutes) après la réservation. Au-delà : une alerte, une seule.
const WAIT = [2, 5, 15, 60, 5].map(m => m * 60e3), TRIES = WAIT.length, FRESH = 20 * HOUR; // moins de 24 h : au-delà, Resend oublie la clé de reprise
const LIVE = `i.used IS NULL AND i.revoked IS NULL AND b.status NOT IN ('remboursement', 'litige')`;
export async function mailCodes(env, ctx, sub = '') {
  if (!billingOn(env) || !mailOn(env)) return;
  try {
    const now = Date.now();
    const list = (await env.DB.prepare(`SELECT b.sub FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite LEFT JOIN csm_billing_mail m ON m.sub = b.sub
      WHERE ${LIVE} AND i.exp > ?1 AND b.at > ?2 AND (?3 = '' OR b.sub = ?3) AND (m.sub IS NULL OR (m.sent = 0 AND m.tries < ?4 AND m.due <= ?1)) ORDER BY b.at LIMIT 20`).bind(now, now - FRESH, sub, TRIES).all()).results;
    for (const b of list) await mailOne(env, ctx, b.sub);
    // essais épuisés (dernier arrêté en plein vol compris), ou minuterie arrêtée trop longtemps : prévenir une fois
    const lost = (await env.DB.prepare(`SELECT b.sub, b.person FROM csm_billing_mail m JOIN csm_billing b ON b.sub = m.sub JOIN csm_invitations i ON i.id = b.invite WHERE ${LIVE} AND m.sent = 0 AND m.due <= ?1 AND (m.tries >= ?2 OR b.at <= ?3)`).bind(now, TRIES, now - FRESH).all()).results;
    for (const b of lost) {
      if (!(await env.DB.prepare('UPDATE csm_billing_mail SET sent = -1 WHERE sub = ? AND sent = 0').bind(b.sub).run()).meta.changes) continue;
      void audit(env, ctx, null, 'serveur', 'code non envoyé par e-mail', { detail: b.person });
      void alert(env, ctx, `code d'accès non envoyé par e-mail à ${plain(b.person)} : le redonner depuis l'administration, Abonnements`);
    }
    await env.DB.prepare('DELETE FROM csm_billing_mail WHERE sub NOT IN (SELECT sub FROM csm_billing)').run();
  } catch (e) { console.error('e-mail du code :', e.message); }
}
async function mailOne(env, ctx, sub) {
  const now = Date.now(), wait = `CASE csm_billing_mail.tries ${WAIT.slice(1).map((ms, n) => `WHEN ${n + 1} THEN ${ms}`).join(' ')} ELSE ${WAIT[0]} END`;
  const mine = await env.DB.prepare(`INSERT INTO csm_billing_mail (sub, due, tries, sent) VALUES (?1, ?2, 1, 0) ON CONFLICT(sub) DO UPDATE SET due = ?3 + ${wait}, tries = tries + 1 WHERE sent = 0 AND tries < ?4 AND due <= ?3`).bind(sub, now + WAIT[0], now, TRIES).run();
  if (!mine.meta.changes) return;
  // relu après la réservation : un remboursement ou un changement d'offre a pu passer entre-temps
  const b = await env.DB.prepare(`SELECT b.sub, b.email, b.person, b.machines FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE b.sub = ? AND ${LIVE}`).bind(sub).first();
  if (!b) return;
  // abandon immédiat : l'alerte part dans la foulée (mailCodes)
  const stop = why => { console.error(`e-mail du code, abonnement ${b.sub} :`, why); return env.DB.prepare('UPDATE csm_billing_mail SET tries = ?, due = 0 WHERE sub = ? AND sent = 0').bind(TRIES, b.sub).run(); };
  if (!MAIL.test(b.email)) return stop('adresse absente ou invalide');
  const contact = text(env.SIGNUP_CONTACT, 200), body = JSON.stringify({ from: String(env.MAIL_FROM), to: [b.email], ...(MAIL.test(contact) ? { reply_to: contact } : {}), ...codeMail(await showCode(env, b.sub), b.machines, contact) });
  // même message, même clé : repris après une coupure, Resend ne l'envoie pas deux fois
  const key = 'kalyxo-code-' + (await sha256('csm-mail|' + b.sub + '|' + body)).slice(0, 32);
  let status = 0;
  try { status = (await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json', 'idempotency-key': key }, body, redirect: 'manual', signal: AbortSignal.timeout(15000) })).status; }
  catch (e) { return void console.error(`e-mail du code, abonnement ${b.sub} :`, e.name); }
  if (status >= 200 && status < 300) {
    await env.DB.prepare('UPDATE csm_billing_mail SET sent = ? WHERE sub = ?').bind(Date.now(), b.sub).run();
    return void audit(env, ctx, null, 'serveur', 'code envoyé par e-mail', { detail: b.person });
  }
  if (status === 409 || status === 429 || status >= 500) return void console.error(`e-mail du code, abonnement ${b.sub} : réponse`, status); // en cours ou passager : repris plus tard
  return stop('réponse ' + status);
}
// remboursement ou litige : l'accès s'arrête. Un remboursement partiel ne fait que prévenir
async function stopped(env, ctx, req, o, why) {
  const t = o.transaction || {}, sub = String(o.subscription?.id || o.subscription || t.subscription || ''), 
    // vu en vrai : transaction.refunded_amount encore vide à l'envoi, le montant est dans refund_amount
    back = Math.max(Number(o.refund_amount) || 0, Number(t.refunded_amount) || 0), full = why === 'litige' || (back > 0 && back >= Number(t.amount_paid));
  if (why !== 'litige' && /^(failed|cancell?ed)$/.test(String(o.status))) return json({ ok: true, ignored: 'remboursement échoué' });
  if (!SUB.test(sub)) return json({ ok: true, ignored: 'sans abonnement' });
  const b = await env.DB.prepare('SELECT person, until FROM csm_billing WHERE sub = ?').bind(sub).first();
  if (!b) return json({ ok: true, ignored: 'inconnu' });
  const now = Date.now(), end = Number.isFinite(Number(t.period_end)) ? Number(t.period_end) : now, late = full && end + GRACE < b.until; // mois déjà passé : l'accès en cours est payé
  void alert(env, ctx, `${why}${full ? '' : ' partiel'} pour l'abonnement de ${plain(b.person)}${full && !late ? ' : accès terminé' : ''}`);
  if (!full || late) return json({ ok: true });
  // stop : cette période ne rouvre plus l'accès, même si son paiement arrive après
  await env.DB.batch([
    env.DB.prepare('UPDATE csm_billing SET status = ?2, stop = MAX(stop, ?3), until = MIN(until, ?4) WHERE sub = ?1').bind(sub, why, end + GRACE, now),
    ...applied(env, sub),
  ]);
  void audit(env, ctx, req, 'serveur', 'abonnement : ' + why, { detail: b.person });
  return json({ ok: true });
}
const NOTED = { 'subscription.scheduled_cancel': 'résilié', 'subscription.canceled': 'résilié', 'subscription.past_due': 'paiement refusé', 'subscription.unpaid': 'paiement refusé', 'subscription.expired': 'terminé', 'subscription.paused': 'en pause' };

async function webhook(req, env, ctx) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const raw = await readBody(req, 256 * 1024);
  if (!raw) return json({ error: 'trop gros' }, 413);
  if (!same(req.headers.get('creem-signature'), hex(await hmac(env.CREEM_WEBHOOK_SECRET, raw)))) return json({ error: 'signature refusée' }, 401);
  let e; try { e = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: 'JSON invalide' }, 400); }
  const o = e?.object && typeof e.object === 'object' ? e.object : {}, type = String(e?.eventType || '');
  if (type === 'subscription.paid' || type === 'subscription.active') return paid(env, ctx, req, o);
  if (type === 'refund.created') return stopped(env, ctx, req, o, 'remboursement');
  if (type === 'dispute.created') return stopped(env, ctx, req, o, 'litige');
  if (NOTED[type] && SUB.test(String(o.id || ''))) await env.DB.prepare(`UPDATE csm_billing SET status = ? WHERE sub = ? AND status NOT IN ('remboursement', 'litige')`).bind(NOTED[type], o.id).run();
  return json({ ok: true });
}

// ---------------------------------------------------------------- page de retour
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STYLE = `:root{--bg:#0d0f12;--panel:#15181d;--line:#262b33;--fg:#e8eaed;--mut:#8b93a1;--acc:#d9a441}@media (prefers-color-scheme:light){:root{--bg:#f4f5f7;--panel:#fff;--line:#d5d9df;--fg:#16191d;--mut:#5f6773}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}main{min-height:100vh;display:grid;place-items:center;padding:24px 16px}.card{width:100%;max-width:560px;background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:28px;display:grid;gap:16px}h1{margin:0;font-size:24px}p,ol{margin:0}ol{padding-left:22px;display:grid;gap:6px}.mut{color:var(--mut);font-size:14px}
.code{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:16px;border:1px solid var(--acc);border-radius:12px}.code b{font:700 21px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;overflow-wrap:anywhere}button{font:inherit;font-weight:650;padding:9px 16px;border:0;border-radius:10px;background:var(--acc);color:#1a1205;cursor:pointer}a{color:var(--acc)}:focus-visible{outline:2px solid #6ea8fe;outline-offset:2px}`;
const COPY = `document.getElementById('c').onclick=function(){var b=this;navigator.clipboard.writeText(document.getElementById('k').textContent).then(function(){b.textContent='Copié'},function(){b.textContent='Copie refusée'})}`;
async function page(title, body, { status = 200, wait = 0, script = '' } = {}) {
  const csp = `default-src 'none'; style-src 'unsafe-inline'; script-src ${script ? `'sha256-${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(script)))))}'` : "'none'"}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Kalyxo Sessions</title><style>${STYLE}</style></head><body><main><div class="card"><h1>${esc(title)}</h1>${body}</div></main>${script ? `<script>${script}</script>` : ''}</body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': csp, ...(wait ? { refresh: String(wait) } : {}) } });
}
const help = env => (env.SIGNUP_CONTACT ? `<p class="mut">Besoin d’aide / Need help: ${esc(text(env.SIGNUP_CONTACT, 200))}</p>` : '');
// paiement relu chez Creem → { sub, done } ; null : inconnu. Le reste de l'adresse de retour n'est jamais cru
const PAY = /^chk?_[A-Za-z0-9]{8,60}$/;
async function paymentOf(env, id) {
  if (!PAY.test(id)) return null;
  const key = String(env.CREEM_API_KEY), api = key.startsWith('creem_test_') ? 'https://test-api.creem.io' : 'https://api.creem.io';
  const r = await fetch(`${api}/v1/checkouts?checkout_id=${id}`, { headers: { 'x-api-key': key }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  if (r.status === 400 || r.status === 404) return null;
  if (!r.ok) throw new Error('Creem répond ' + r.status);
  const c = await r.json(), sub = String(c?.subscription?.id || c?.subscription || '');
  return { sub: SUB.test(sub) ? sub : '', done: c?.status === 'completed' };
}
async function thanks(req, env, url) {
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  if (await count(env, 'merci:' + await sha256('csm-ip:' + ipOf(req)), HOUR) > 120) return page('Trop d’affichages', '<p>Réessaie dans une heure.</p>', { status: 429 });
  const wait = page('Paiement reçu', `<p>Ton code se prépare, cette page se met à jour toute seule. / Your code is being prepared, this page refreshes by itself.</p>${help(env)}`, { wait: 5 });
  let paid; try { paid = await paymentOf(env, url.searchParams.get('checkout_id') || ''); } catch (e) { console.error('Creem :', e.message); return wait; }
  if (!paid) return page('Lien non reconnu', `<p>Ce lien ne vient pas d’un paiement terminé. / This link does not come from a completed payment.</p>${help(env)}`, { status: 403 });
  if (!paid.done || !paid.sub) return wait;
  const sub = paid.sub;
  const b = await env.DB.prepare('SELECT b.machines, b.status, b.email, i.id, i.used, i.revoked, i.exp FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE b.sub = ?').bind(sub).first();
  if (!b) return wait;
  if (b.used) return page('Ce code a déjà servi', `<p>Ton compte est créé. Pour ajouter une machine, saisis ton <b>code de synchro</b> dans Kalyxo Sessions. / Your account exists. To add a computer, enter your <b>sync code</b> in the app.</p>${help(env)}`);
  if (b.revoked || b.exp < Date.now() || ['remboursement', 'litige'].includes(b.status)) return page('Ce code n’est plus valable', `<p>Cet abonnement est terminé. / This subscription has ended.</p>${help(env)}`);
  const code = await showCode(env, sub);
  return page('Merci, voici ton code', `<p>Offre ${esc(offerOf(b.machines))} : ${b.machines} ordinateurs.</p><div class="code"><b id="k">${code}</b><button type="button" id="c">Copier</button></div>
<ol><li>Installe <a href="https://csm.kalyxo.cc/#telecharger" rel="noreferrer">Kalyxo Sessions</a> (3.129 ou plus récent).</li><li>Ouvre Réglages › Synchronisation, puis crée ton code de synchro.</li><li>Colle ce code d’invitation quand il est demandé.</li></ol>
${mailOn(env) && MAIL.test(b.email) ? '<p class="mut">Nous te l’envoyons aussi par e-mail. / We also email it to you.</p>' : ''}<p class="mut">Garde cette page jusque-là : ce code sert une seule fois. Ton code de synchro, lui, ne se récupère pas : note-le en lieu sûr.</p><p class="mut" lang="en">Install the app, open Settings › Sync, create your sync code and paste this invitation code. It works once. Keep your sync code safe: it cannot be recovered.</p>${help(env)}`, { script: COPY });
}
// code en clair d'un abonnement pas encore utilisé ; son empreinte est refaite si le secret a changé depuis
async function showCode(env, sub) {
  const code = await codeOf(env, sub);
  await env.DB.prepare('UPDATE csm_invitations SET h = ?2 WHERE id = (SELECT invite FROM csm_billing WHERE sub = ?1) AND used IS NULL AND h <> ?2').bind(sub, await hashCode(code)).run();
  return code.match(/.{4}/g).join('-');
}

export async function billingRoutes(req, env, url, ctx) {
  if (!billingOn(env)) return json({ error: 'not found' }, 404);
  return url.pathname === '/billing/creem' ? webhook(req, env, ctx) : thanks(req, env, url);
}
// administration : abonnements, et code redonné à un client qui l'a perdu
export const listBilling = async env => (billingOn(env) ? (await env.DB.prepare('SELECT b.sub, b.person, b.email, b.machines, b.status, b.until, b.at, i.used, i.space FROM csm_billing b LEFT JOIN csm_invitations i ON i.id = b.invite ORDER BY b.at DESC LIMIT 500').all()).results : null);
export async function billingCode(env, sub) {
  const b = billingOn(env) && await env.DB.prepare(`SELECT 1 AS x FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE b.sub = ? AND i.used IS NULL AND i.revoked IS NULL AND b.status NOT IN ('remboursement', 'litige')`).bind(String(sub || '')).first();
  return b ? showCode(env, sub) : null;
}
