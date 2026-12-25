// Abonnements payés chez Creem (revendeur officiel : lui seul voit la carte). Facultatif : sans CREEM_API_KEY,
// CREEM_WEBHOOK_SECRET et CREEM_PRODUCTS, ou si l'inscription est libre, ces adresses répondent 404.
// CREEM_PRODUCTS : « prod_xxx=2,prod_yyy=5 » (produit = nombre de machines).
//
// POST /billing/creem  événements signés (HMAC-SHA256 du corps brut, creem-signature). Un paiement crée l'invitation de
//   l'abonnement, puis repousse sa fin d'accès ou celle du compte qui s'en est servi (et de sa suite, après un changement de
//   code). Remboursement complet ou litige : fin d'accès immédiate, donc lecture seule 30 jours (signup.js). Une résiliation ne
//   change rien : l'accès va jusqu'à la fin du mois payé. Rejouable et dans le désordre : seule une période plus longue compte.
// GET /merci           retour après paiement : le numéro de paiement reçu est vérifié chez Creem (clé limitée à la lecture des
//   paiements et des abonnements), puis le code d'invitation est affiché tant qu'il n'a pas servi.
//
// Code envoyé aussi par e-mail si RESEND_API_KEY et MAIL_FROM sont réglés (Resend), avec reprise ; échec : alerte, et l'administration
// le redonne. Le paiement, lui, n'en dépend jamais.
//
// Le code n'est jamais gardé : il se recalcule (HMAC du numéro d'abonnement), la base n'en a que l'empreinte.
import { layout, para, badge, steps, link, rule } from './mail.js';
import { audit, alert, sha256, releaseDevice } from './security.js';
import { count, ipOf, plain } from './limits.js';
import { readBody } from './read-body.js';
import { managed, codeFrom, hashCode, LINE, inviteTries, contactOf, isOwner, SLOT_USED } from './signup.js';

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

// Droits d'une lignée K (expression SQL) d'après TOUS ses abonnements (changer d'offre peut en laisser deux un moment) et les gestes
// de l'administrateur : la fin la plus lointaine, et le plus grand nombre de machines parmi ceux qui sont encore payés
const OF = K => `FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE i.space IS NOT NULL AND ${LINE('i.space')} = ${K}`;
const GIFT = K => `FROM csm_gifts g WHERE g.line = ${K}`;
// MAX avec NULL (geste « illimité ») donne NULL : illimité
const untilOf = K => `MAX((SELECT MAX(b.until) ${OF(K)}), CASE WHEN EXISTS (SELECT 1 ${GIFT(K)}) THEN (SELECT g.until ${GIFT(K)}) ELSE 0 END)`;
const machinesOf = K => `MAX(COALESCE((SELECT MAX(b.machines) ${OF(K)} AND b.until > ?2), (SELECT b.machines ${OF(K)} ORDER BY b.until DESC LIMIT 1)), COALESCE((SELECT g.machines ${GIFT(K)} AND (g.mend = 0 OR g.mend > ?2)), 0))`;
const rights = K => `until = ${untilOf(K)}, machines = ${machinesOf(K)}`;
// Sans événement de Creem : une offre ou un geste arrivé à sa fin rend ses places (jamais plus de places, jamais une autre date)
export const placesStmt = (env, now) => env.DB.prepare(`UPDATE csm_accounts SET machines = MIN(machines, ${machinesOf(LINE('csm_accounts.space'))}) WHERE ?1 = ?1 AND kind = 'payant' AND replaced IS NULL AND prev = '' AND gone IS NULL AND EXISTS (SELECT 1 ${OF(LINE('csm_accounts.space'))})`).bind('', now);
const lineOfSub = () => `(SELECT ${LINE('i.space')} FROM csm_invitations i JOIN csm_billing b ON b.invite = i.id WHERE b.sub = ?1 AND i.space IS NOT NULL)`;
// compte remis en service par l'administrateur (replace-undo) : s'il a un abonnement, ses droits se relisent là, dans la même transaction
export const resumeStmt = (env, space, now) => env.DB.prepare(`UPDATE csm_accounts SET kind = 'payant', ${rights(LINE('csm_accounts.space'))} WHERE space = ?1 AND replaced IS NULL AND gone IS NULL AND EXISTS (SELECT 1 ${OF(LINE('csm_accounts.space'))})`).bind(space, now);
// abonnement reporté sur l'invitation pas encore utilisée, ou sur le compte en service
const applied = (env, sub, now = Date.now()) => [
  env.DB.prepare(`UPDATE csm_invitations SET until = (SELECT until FROM csm_billing WHERE sub = ?1), machines = (SELECT machines FROM csm_billing WHERE sub = ?1) WHERE id = (SELECT invite FROM csm_billing WHERE sub = ?1) AND used IS NULL`).bind(sub),
  env.DB.prepare(`UPDATE csm_accounts SET told = 0, ${rights(LINE('csm_accounts.space'))} WHERE kind = 'payant' AND replaced IS NULL AND ${LINE('csm_accounts.space')} = ${lineOfSub()}`).bind(sub, now),
  // compte supprimé puis « rendu » : son nouveau code, pas encore utilisé, suit aussi l'abonnement
  env.DB.prepare(`UPDATE csm_invitations SET ${rights('csm_invitations.line')} WHERE used IS NULL AND revoked IS NULL AND kind = 'payant' AND line <> '' AND line = ${lineOfSub()}`).bind(sub, now),
];
// ---------------------------------------------------------------- « Mon offre » (page Mon compte)
const LIVE_SUB = ['actif', 'paiement refusé', 'résilié', 'en pause'];
const masked = m => (MAIL.test(m) ? m.replace(/^(.).*(@.).*(\.[^.]+)$/, '$1•••$2•••$3') : '');
// CREEM_CHANGE=1 : le changement d'offre est ouvert dans le portail de Creem (lot de produits « self-service »). Éteint sans ce réglage
const changeable = (env, b, now) => String(env.CREEM_CHANGE || '') === '1' && b.status === 'actif' && b.until > now;
const plansOf = env => [...new Set(productsOf(env).values())].sort((a, b) => a - b).map(n => ({ offer: offerOf(n), max: n }));
// abonnement montré : encore payé, et le plus grand ; sinon le dernier. twice : deux abonnements se renouvellent
export async function offerInfo(env, space) {
  if (!billingOn(env)) return null;
  const now = Date.now(), { results } = await env.DB.prepare(`SELECT b.machines, b.status, b.until, b.email ${OF(LINE('?1'))} ORDER BY b.until > ?2 DESC, CASE WHEN b.until > ?2 THEN b.machines ELSE b.until END DESC LIMIT 20`).bind(space, now).all();
  const b = results[0];
  if (!b) return null;
  const cut = ['remboursement', 'litige'].includes(b.status); // fin immédiate : pas de délai de grâce à retirer
  return { offer: offerOf(b.machines), status: b.status, end: cut ? b.until : b.until - GRACE, live: b.until > now && LIVE_SUB.includes(b.status), mail: masked(b.email), ...(changeable(env, b, now) ? { max: b.machines, plans: plansOf(env) } : {}), twice: results.filter(x => ['actif', 'paiement refusé'].includes(x.status) && x.until > now).length > 1 };
}
// Code d'accès d'un nouvel abonnement, saisi sur un compte qui existe déjà (réabonnement, autre offre, ami qui s'abonne) : l'abonnement
// s'y rattache. Le code est pris et les droits posés dans la même transaction. Même réponse pour tout code qui ne va pas.
export async function attachCode(req, env, ctx, space, code) {
  if (!billingOn(env)) return json({ error: 'not found' }, 404);
  const slow = await inviteTries(req, env, ctx);
  if (slow) return slow;
  const now = Date.now(), h = await hashCode(code), a = await env.DB.prepare('SELECT until, prev, replaced, gone, owner FROM csm_accounts WHERE space = ?').bind(space).first();
  const help = contactOf(env) ? ` (${contactOf(env)})` : '';
  if (a?.replaced || a?.prev || a?.gone) return json({ error: 'ouvre Mon compte avec ton code de synchro actuel : celui-ci a été remplacé' }, 409);
  if (await env.DB.prepare(`SELECT 1 AS x FROM csm_blocked WHERE space = ? AND origin = 'admin'`).bind(space).first()) return json({ error: `compte bloqué par l’administrateur : ton code n’a pas été utilisé${help}` }, 403);
  if (!a || a.until === null || isOwner(env, space, a)) return json({ error: `ton compte n’a pas de date de fin : ce code ne lui apporterait rien. Garde-le et écris-nous${help}` }, 409);
  const has = () => env.DB.prepare(`SELECT 1 AS x FROM csm_invitations WHERE h = ?1 AND space = ${LINE('?2')}`).bind(h, space).first(); // réponse perdue, ou code collé deux fois
  if (await has()) return json({ ok: true, again: true });
  const sub = (await env.DB.prepare(`SELECT b.sub FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE i.h = ? AND i.used IS NULL AND b.status NOT IN ('remboursement', 'litige')`).bind(h).first())?.sub || '';
  // rattaché à la racine de la lignée, comme un compte créé avec son code : l'espace courant, lui, disparaît au prochain changement de code
  const mine = `EXISTS (SELECT 1 FROM csm_invitations n WHERE n.h = ?1 AND n.space = ${LINE('?2')} AND n.used = ?3)`;
  const [took] = sub ? await env.DB.batch([
    env.DB.prepare(`UPDATE csm_invitations SET used = ?3, space = ${LINE('?2')} WHERE h = ?1 AND used IS NULL AND revoked IS NULL AND exp > ?3 AND kind = 'payant' AND NOT EXISTS (SELECT 1 FROM csm_blocked k WHERE k.space = ?2 AND k.origin = 'admin') AND line = '' AND machine = ''
      AND EXISTS (SELECT 1 FROM csm_billing b WHERE b.invite = csm_invitations.id AND b.status NOT IN ('remboursement', 'litige')) AND EXISTS (SELECT 1 FROM csm_accounts c WHERE c.space = ?2 AND c.until IS NOT NULL AND c.replaced IS NULL AND c.prev = '' AND c.gone IS NULL)`).bind(h, space, now),
    // premier abonnement de ce compte : le temps gratuit qui lui restait est gardé
    env.DB.prepare(`INSERT INTO csm_gifts (line, until, machines, mend) SELECT ${LINE('?2')}, c.until, c.machines, c.until FROM csm_accounts c WHERE c.space = ?2 AND ${mine} AND NOT EXISTS (SELECT 1 ${OF(LINE('?2'))} AND i.h <> ?1)
      ON CONFLICT(line) DO UPDATE SET until = MAX(csm_gifts.until, excluded.until), machines = MAX(csm_gifts.machines, excluded.machines), mend = CASE WHEN csm_gifts.machines >= excluded.machines THEN csm_gifts.mend ELSE excluded.mend END`).bind(h, space, now),
    env.DB.prepare(`UPDATE csm_accounts SET kind = 'payant' WHERE space = ?2 AND ${mine}`).bind(h, space, now),
    ...applied(env, sub, now),
  ]) : [null];
  if (!took?.meta?.changes) {
    if (await has()) return json({ ok: true, again: true }); // deux envois en même temps
    return json({ error: `code refusé : inconnu, expiré ou déjà utilisé. Il doit venir d’un abonnement payé${help}` }, 403);
  }
  void audit(env, ctx, req, 'compte', 'abonnement ajouté au compte', { space, detail: sub.slice(0, 10) });
  void alert(env, ctx, `un compte existant a ajouté un abonnement (${space.slice(0, 12)}…)`, space);
  return json({ ok: true });
}
// une même alerte par abonnement et par heure (page de retour rechargée, événement renvoyé)
const warn = async (env, ctx, sub, msg) => { if (await count(env, 'alerte-abo:' + text(sub, 70), HOUR) === 1) void alert(env, ctx, msg); };

async function paid(env, ctx, req, o) {
  const sub = String(o.id || ''), product = String(o.product?.id || o.product || ''), end = Date.parse(o.current_period_end_date || '');
  if (!SUB.test(sub) || !Number.isFinite(end)) { await warn(env, ctx, sub, 'événement de paiement Creem illisible : à vérifier dans Creem, un client attend peut-être son accès'); return json({ error: 'abonnement illisible' }, 400); }
  const before = await env.DB.prepare('SELECT until, product, machines, status FROM csm_billing WHERE sub = ?').bind(sub).first();
  // produit retiré des réglages (hausse des prix) : l'abonné en place garde son offre. Produit jamais vu : refusé (503), Creem renvoie
  // l'événement plus tard, le temps d'ajouter le produit
  // même période, autre offre : montée d'offre, ou vieil événement renvoyé ? L'abonnement est relu chez Creem
  if (before && before.product !== product && end + GRACE <= before.until && !o.fresh) {
    const seen = await current(env, ctx, sub);
    if (!seen) return json({ error: 'offre à vérifier' }, 503); // Creem ne répond pas : l'événement sera renvoyé
    return paid(env, ctx, req, { ...o, product: seen?.product || o.product, fresh: true });
  }
  const machines = productsOf(env).get(product) || (before?.product === product ? before.machines : 0);
  if (!machines) { await warn(env, ctx, sub, `un client a payé un produit inconnu de ce serveur (${plain(product)}) : l'ajouter à CREEM_PRODUCTS, sinon il reste sans accès`); return json({ error: 'produit inconnu' }, 503); }
  const now = Date.now(), known = text(o.customer?.name, 80) || text(o.customer?.email, 80), who = known || 'Client Creem', mail = String(o.customer?.email ?? '').trim(), email = mail.length <= 200 ? text(mail, 200) : '', until = end + GRACE;
  const id = (await sha256('csm-abonnement|' + sub)).slice(0, 16), h = await hashCode(await codeOf(env, sub));
  const less = !!before && machines < before.machines; // réduction apprise par le paiement (son événement s'est perdu)
  await env.DB.batch([
    ...(less ? [overStmt(env, sub, machines, now)] : []),
    env.DB.prepare(`INSERT INTO csm_billing (sub, customer, product, machines, person, email, status, until, stop, invite, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'actif', ?7, 0, ?8, ?9)
      ON CONFLICT(sub) DO UPDATE SET product = excluded.product, machines = excluded.machines, person = CASE WHEN ?10 = 1 OR csm_billing.person = '' THEN excluded.person ELSE csm_billing.person END, customer = CASE WHEN excluded.customer <> '' THEN excluded.customer ELSE csm_billing.customer END, email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE csm_billing.email END, status = 'actif', until = excluded.until WHERE excluded.until >= csm_billing.until AND excluded.until > csm_billing.stop`)
      .bind(sub, text(o.customer?.id || (typeof o.customer === 'string' ? o.customer : ''), 80), product, machines, who, email, until, id, now, known ? 1 : 0),
    env.DB.prepare(`INSERT INTO csm_invitations (id, h, person, kind, months, note, machines, until, created, exp) SELECT ?2, ?3, person, 'payant', 0, 'abonnement Creem', machines, until, ?4, ?5 FROM csm_billing WHERE sub = ?1 ON CONFLICT DO NOTHING`).bind(sub, id, h, now, now + 365 * DAY),
    ...applied(env, sub),
    env.DB.prepare('DELETE FROM csm_rise WHERE sub = ?').bind(sub),
    env.DB.prepare('DELETE FROM csm_billing WHERE until < ?').bind(now - KEEP),
  ]);
  ctx.waitUntil(mailCodes(env, ctx, sub));
  if (less) await tooMany(env, ctx, sub, who);
  if (!before) {
    // même client déjà abonné : il a peut-être voulu changer d'offre, et paie maintenant deux fois
    const twin = await env.DB.prepare(`SELECT o.machines FROM csm_billing o JOIN csm_billing n ON n.sub = ?1 WHERE o.sub <> ?1 AND o.status IN ('actif', 'paiement refusé') AND o.until > ?2 AND ((n.customer <> '' AND o.customer = n.customer) OR (n.email <> '' AND o.email = n.email)) LIMIT 1`).bind(sub, now).first();
    void audit(env, ctx, req, 'serveur', 'abonnement payé', { detail: `${who} · ${offerOf(machines)}` });
    const twice = twin ? ` — déjà abonné (${offerOf(twin.machines)}) : il paie peut-être deux fois, à vérifier dans Creem` : '';
    void alert(env, ctx, `nouvel abonnement ${offerOf(machines)} : ${plain(who)}${twice}`);
  }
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
${steps(['Installez ' + link('https://kalyxo.cc/sessions/#telecharger', 'Kalyxo Sessions') + '.', 'Ouvrez <b>Réglages › Synchronisation</b> et collez le code d’accès ci-dessus.', 'Cliquez sur <b>Créer un code</b> : votre code de synchro s’affiche. Il servira pour vos autres ordinateurs.'])}
${para('Vous avez déjà un compte ? Collez plutôt ce code dans ' + link('https://sync.kalyxo.cc/compte#offre', 'Mon offre') + '.')}${para('Ce code sert une seule fois. Votre code de synchro, lui, ne peut pas être récupéré : notez-le en lieu sûr.')}${para('Pour gérer ou arrêter l’abonnement, utilisez le lien reçu de Creem.')}${rule}
<h2 style="margin:0 0 14px;font:700 17px/1.3 Arial,Helvetica,sans-serif;color:#1f1b18">In English</h2>${para(thanksEn)}
${steps(['Install ' + link('https://kalyxo.cc/sessions/en.html#download', 'Kalyxo Sessions') + '.', 'Open <b>Settings › Sync</b> and paste the access code above.', 'Click <b>Create a code</b>: your sync code appears. You will need it on your other computers.'])}
${para('Already have an account? Paste this code under ' + link('https://sync.kalyxo.cc/compte#offre', 'Mon offre') + ' instead.')}${para('It works once. Your sync code cannot be recovered, so keep it somewhere safe. To manage or cancel your subscription, use the link you received from Creem.')}`;
  const foot = contact ? `Une question ? / Need help? ${esc(contact)}` : '';
  return { subject: 'Votre code d’accès Kalyxo Sync / Your Kalyxo Sync access code', text: `Merci pour votre abonnement ${offer} (${machines} ordinateurs).

Votre code d’accès :

${code}

1. Installez Kalyxo Sessions : https://kalyxo.cc/sessions/#telecharger
2. Ouvrez Réglages › Synchronisation et collez le code d’accès ci-dessus.
3. Cliquez sur « Créer un code » : votre code de synchro s’affiche. Il servira pour vos autres ordinateurs.

Vous avez déjà un compte ? Collez plutôt ce code dans « Mon offre » : https://sync.kalyxo.cc/compte#offre

Ce code sert une seule fois. Votre code de synchro, lui, ne peut pas être récupéré : notez-le en lieu sûr.

Pour gérer ou arrêter l’abonnement, utilisez le lien reçu de Creem.

----------

Thank you for your ${team} subscription (${machines} computers). Your access code is above.

1. Install Kalyxo Sessions: https://kalyxo.cc/sessions/en.html#download
2. Open Settings › Sync and paste the access code above.
3. Click “Create a code”: your sync code appears. You will need it on your other computers.

Already have an account? Paste this code under “Mon offre” instead: https://sync.kalyxo.cc/compte#offre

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
// total remboursé sur cette transaction : un mois rendu en deux fois compte comme rendu en entier ; un événement renvoyé ne compte qu'une fois
async function backOf(env, o, t, why) {
  const amount = Number(o.refund_amount) || 0, tx = String(t.id || ''), id = String(o.id || '');
  if (why === 'litige' || amount <= 0 || !tx || !id || /^(failed|cancell?ed)$/.test(String(o.status))) return amount;
  await env.DB.prepare('INSERT INTO csm_refunds (id, tx, amount, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO NOTHING').bind(id.slice(0, 80), tx.slice(0, 80), amount, Date.now()).run();
  return (await env.DB.prepare('SELECT SUM(amount) AS n FROM csm_refunds WHERE tx = ?').bind(tx.slice(0, 80)).first())?.n || amount;
}
// remboursement ou litige : l'accès s'arrête. Un remboursement partiel ne fait que prévenir
async function stopped(env, ctx, req, o, why) {
  const t = o.transaction || {}, sub = String(o.subscription?.id || o.subscription || t.subscription || ''), 
    // vu en vrai : transaction.refunded_amount encore vide à l'envoi, le montant est dans refund_amount
    back = Math.max(await backOf(env, o, t, why), Number(t.refunded_amount) || 0), full = why === 'litige' || (back > 0 && back >= Number(t.amount_paid));
  if (why !== 'litige' && /^(failed|cancell?ed)$/.test(String(o.status))) return json({ ok: true, ignored: 'remboursement échoué' });
  if (!SUB.test(sub)) return json({ ok: true, ignored: 'sans abonnement' });
  const b = await env.DB.prepare('SELECT person, until, at FROM csm_billing WHERE sub = ?').bind(sub).first();
  // offre changée puis réduite : Creem rembourse en entier l'ajustement payé à la montée (vu en vrai : « Subscription proration charge »),
  // jamais le mois lui-même. L'abonnement reste payé : l'accès aussi
  if (why !== 'litige' && /\bproration\b/i.test(String(t.description || ''))) {
    // l'offre du moment est relue ; l'administrateur est prévenu : remboursé à la main, le client garderait la grande offre
    const now = b && await current(env, ctx, sub);
    if (now) await changed(env, ctx, now);
    const left = b && await env.DB.prepare('SELECT machines FROM csm_billing WHERE sub = ?').bind(sub).first();
    if (b) { void audit(env, ctx, req, 'serveur', 'ajustement d’offre remboursé', { detail: b.person }); await warn(env, ctx, sub, `ajustement d'offre remboursé à ${plain(b.person)} : accès gardé, offre du moment ${offerOf(left.machines)}${now ? '' : ' (Creem ne répond pas : à vérifier)'}. Normal après une réduction d'offre`); }
    return json({ ok: true, ignored: 'ajustement' });
  }
  if (!b) {
    // arrivé avant le paiement (ou paiement jamais reçu) : retenu, pour que cette période n'ouvre pas d'accès ensuite
    if (full) {
      // sans période annoncée : le mois payé finit au plus tard dans 31 jours
      const kept = await env.DB.prepare(`INSERT INTO csm_billing (sub, product, machines, status, until, stop, invite, at) VALUES (?1, '', 0, ?2, ?3, ?4, ?5, ?3) ON CONFLICT(sub) DO NOTHING`).bind(sub, why, Date.now(), (Number(t.period_end) > 0 ? Number(t.period_end) : Date.now() + 31 * DAY) + GRACE, (await sha256('csm-abonnement|' + sub)).slice(0, 16)).run();
      if (!kept.meta?.changes) return stopped(env, ctx, req, o, why); // le paiement vient d'arriver : chemin normal
      void alert(env, ctx, `${why} pour un abonnement inconnu de ce serveur : à vérifier dans Creem`);
    }
    return json({ ok: true, ignored: 'inconnu' });
  }
  const now = Date.now(), end = Number(t.period_end) > 0 ? Number(t.period_end) : b.until - GRACE, late = full && end + GRACE < b.until; // mois déjà passé : l'accès en cours est payé
  // période absente et abonnement de plus d'un mois : impossible de savoir quel mois est remboursé, l'administrateur décide
  if (full && !(Number(t.period_end) > 0) && b.at < now - 35 * DAY) { void alert(env, ctx, `${why} pour l'abonnement de ${plain(b.person)}, sans période : accès gardé, à terminer à la main si c'est le mois en cours`); return json({ ok: true }); }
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
// Offre réduite par le client, avec plus d'ordinateurs que permis : trois jours pour choisir, puis les moins récemment vus sont retirés de
// la liste, comme par lui-même (ils redemandent une place, rien n'y est effacé). Seule une vraie réduction démarre ce délai. Le
// compte propriétaire n'est jamais touché, et les places accordées en plus par l'administrateur avant la réduction restent. Une machine à
// effacer est gardée : son ordre doit l'atteindre
const CHOOSE = 3 * DAY;
export const overUntil = async (env, space) => { const o = await env.DB.prepare(`SELECT since FROM csm_over WHERE line = ${LINE('?1')}`).bind(space).first(); return o ? o.since + CHOOSE : 0; };
// places prises et permises du moment ; null : compte à ne pas toucher
async function placesOf(env, space) {
  const c = await env.DB.prepare(`SELECT machines, owner, replaced, person, ${SLOT_USED} AS used FROM csm_accounts WHERE space = ?1 AND kind = 'payant' AND machines > 0 AND replaced IS NULL AND gone IS NULL`).bind(space).first();
  return c && !isOwner(env, space, c) ? c : null;
}
const IN_USE = K => `replaced IS NULL AND gone IS NULL AND ${LINE('a.space')} = ${K}`;
// délai démarré dans la même transaction que la réduction, et avant elle : les places d'avant sont encore dans le compte
const overStmt = (env, sub, machines, now) => env.DB.prepare(`INSERT INTO csm_over (line, sub, since, extra) SELECT ${LINE('a.space')}, ?1, ?3, MAX(0, ${SLOT_USED.replaceAll('?1', 'a.space')} - a.machines) FROM csm_accounts a
  WHERE a.kind = 'payant' AND ${IN_USE(lineOfSub())} AND a.machines > ?2 AND ${SLOT_USED.replaceAll('?1', 'a.space')} > ?2 LIMIT 1 ON CONFLICT(line) DO NOTHING`).bind(sub, machines, now);
const spaceOfLine = async (env, line) => (await env.DB.prepare(`SELECT a.space FROM csm_accounts a WHERE ${IN_USE('?1')} LIMIT 1`).bind(line).first())?.space;
async function tooMany(env, ctx, sub, person) {
  const o = await env.DB.prepare('SELECT line, extra FROM csm_over WHERE sub = ?').bind(sub).first(), space = o && await spaceOfLine(env, o.line), c = space && await placesOf(env, space);
  if (c && c.used > c.machines + o.extra) await warn(env, ctx, 'trop:' + sub, `${plain(person)} a réduit son offre : ${c.used} ordinateurs pour ${c.machines + o.extra} permis. Sans choix de sa part, les moins utilisés perdent la synchro dans 3 jours`);
}
export async function trimPlaces(env, ctx) {
  if (!billingOn(env)) return;
  try {
    const now = Date.now();
    for (const o of (await env.DB.prepare('SELECT line, sub, since, extra FROM csm_over ORDER BY since LIMIT 50').all()).results) {
      try { await trimOne(env, ctx, o, now); } catch (e) { console.error('ordinateurs en trop :', e.message); } // les autres comptes d'abord
    }
    for (const r of (await env.DB.prepare('DELETE FROM csm_rise WHERE at < ? RETURNING sub, machines').bind(now - HOUR).all()).results) {
      const b = await env.DB.prepare('SELECT person, machines FROM csm_billing WHERE sub = ?').bind(r.sub).first();
      if (b && b.machines < r.machines) void alert(env, ctx, `${plain(b.person)} a demandé l'offre ${offerOf(r.machines)} et son paiement n'est pas confirmé : à vérifier dans Creem`);
    }
  } catch (e) { console.error('ordinateurs en trop :', e.message); } // n'arrête jamais le reste de la minuterie
}
async function trimOne(env, ctx, { line, sub, since, extra }, now) {
  const space = await spaceOfLine(env, line), left = async () => { const c = await placesOf(env, space); return c && c.used > c.machines + extra ? c : null; };
  if (!space) {
    // changement de code en cours : le délai attend
    if (since < now - 60 * DAY) { await env.DB.prepare('DELETE FROM csm_over WHERE line = ?').bind(line).run(); }
    return;
  }
  let c = await left(), gone = 0;
  if (c && since > now - CHOOSE) return;
  if (c) {
    // dernière relecture chez Creem : une montée récente, ou une panne, et rien n'est retiré
    const seen = await current(env, ctx, sub), m = productsOf(env).get(String(seen?.product?.id || seen?.product || ''));
    if (!m || m > c.machines) return;
    c = await left(); // le temps de cette relecture, le client a pu choisir
  }
  // places relues avant chaque retrait : le client a pu choisir ou changer d'offre entre-temps
  while (c) {
    // d'abord une place réservée à une machine jamais venue, puis un accès déjà coupé, puis la moins récemment vue
    const free = await env.DB.prepare(`DELETE FROM csm_machines_ok WHERE space = ?1 AND src <> 'admin' AND fp = (SELECT fp FROM csm_machines_ok WHERE space = ?1 AND src <> 'admin' ORDER BY at LIMIT 1)`).bind(space).run();
    if (!free.meta.changes) {
      const d = await env.DB.prepare(`SELECT m.dev, MAX(m.keyed) AS keyed, MAX(m.seen) AS seen, EXISTS (SELECT 1 FROM csm_device_blocks b WHERE b.space = ?1 AND b.dev = m.dev) AS cut FROM (
          SELECT dev, 0 AS keyed, seen FROM csm_devices WHERE space = ?1 UNION ALL SELECT dev, 1, COALESCE(used, at) FROM csm_device_keys WHERE space = ?1 AND state = 'ok' AND h <> '') m
        WHERE NOT EXISTS (SELECT 1 FROM csm_wipes w WHERE w.space = ?1 AND w.dev = m.dev AND w.done IS NULL) GROUP BY m.dev ORDER BY cut DESC, seen LIMIT 1`).bind(space).first();
      if (!d) return; // il ne reste que des machines à effacer : repris quand elles l'auront été
      await releaseDevice(env, space, d.dev, d.keyed); gone++;
    }
    c = await left();
  }
  await env.DB.prepare('DELETE FROM csm_over WHERE line = ?').bind(line).run();
  if (!gone) return;
  void audit(env, ctx, null, 'serveur', 'ordinateurs en trop retirés', { space, detail: `${gone} après une offre réduite` });
  void alert(env, ctx, `${gone} ordinateur(s) en trop retiré(s), trois jours après une offre réduite`, space);
}
// offre réduite chez Creem : le nombre d'ordinateurs suit tout de suite ; la fin d'accès, elle, ne bouge qu'avec un paiement
async function changed(env, ctx, event) {
  // relu chez Creem : un vieil événement renvoyé ne remet pas l'ancienne offre, et une montée dont le paiement est refusé n'ouvre rien
  const seen = await current(env, ctx, String(event.id || '')), o = seen || event;
  if (!settled(o)) return json({ ok: true, ignored: 'non payé' });
  const sub = String(o.id || ''), product = String(o.product?.id || o.product || ''), machines = productsOf(env).get(product);
  const b = SUB.test(sub) && await env.DB.prepare(`SELECT person, machines FROM csm_billing WHERE sub = ? AND status NOT IN ('remboursement', 'litige')`).bind(sub).first();
  if (!b) return json({ ok: true, ignored: 'offre' });
  if (!machines) { await warn(env, ctx, sub, `${plain(b.person)} a choisi une offre inconnue de ce serveur (${plain(product)}) : l'ajouter à CREEM_PRODUCTS`); return json({ ok: true, ignored: 'produit inconnu' }); }
  // montée : ouverte par « subscription.paid », une fois la différence encaissée (envoyé juste après par Creem)
  if (machines > b.machines) {
    await env.DB.prepare('INSERT INTO csm_rise (sub, machines, at) VALUES (?1, ?2, ?3) ON CONFLICT(sub) DO UPDATE SET machines = excluded.machines').bind(sub, machines, Date.now()).run();
    return json({ ok: true, ignored: 'montée : attend le paiement' });
  }
  if (machines < b.machines && !seen) return json({ error: 'offre à vérifier' }, 503); // Creem ne répond pas : l'événement sera renvoyé
  await env.DB.batch([
    ...(machines < b.machines ? [overStmt(env, sub, machines, Date.now())] : []),
    env.DB.prepare('DELETE FROM csm_rise WHERE sub = ?').bind(sub),
    env.DB.prepare(`UPDATE csm_billing SET product = ?2, machines = ?3 WHERE sub = ?1 AND status NOT IN ('remboursement', 'litige')`).bind(sub, product, machines),
    ...applied(env, sub),
  ]);
  if (machines < b.machines) await tooMany(env, ctx, sub, b.person);
  return json({ ok: true });
}
// ---------------------------------------------------------------- rattrapage : événement jamais arrivé
// Creem n'essaie que cinq fois (moins de 7 heures). L'abonnement est alors relu chez lui : au retour du client (/merci), et par la
// minuterie quand un mois se termine sans nouvelle. La clé doit pouvoir lire les abonnements ; sinon une alerte par jour
const creem = async (env, path) => {
  const key = String(env.CREEM_API_KEY), api = key.startsWith('creem_test_') ? 'https://test-api.creem.io' : 'https://api.creem.io';
  return fetch(api + path, { headers: { 'x-api-key': key }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
};
async function subscriptionOf(env, ctx, sub) {
  // adresse vérifiée le 23/12/2026 sur l'API réelle : « /v1/subscriptions/{id} », donnée par une page de la documentation, n'existe pas
  const r = await creem(env, '/v1/subscriptions?subscription_id=' + sub);
  if ((r.status === 401 || r.status === 403) && await count(env, 'creem-droit', DAY) === 1) void alert(env, ctx, 'la clé Creem ne peut pas lire les abonnements : un paiement dont l’événement se perd ne serait pas rattrapé. Donner ce droit à la clé dans Creem');
  if (!r.ok) throw new Error('Creem répond ' + r.status);
  const o = await r.json();
  return o?.id === sub ? o : null;
}
const current = async (env, ctx, sub) => { try { return SUB.test(sub) ? await subscriptionOf(env, ctx, sub) : null; } catch (e) { console.error('abonnement relu :', e.message); return null; } };
// payé jusqu'à la date annoncée ? (« scheduled_cancel » : résilié, mais le mois en cours est payé)
const settled = o => ['active', 'scheduled_cancel'].includes(o?.status);
export async function reconcile(env, ctx) {
  if (!billingOn(env)) return;
  try { await reread(env, ctx); } catch (e) { console.error('abonnements relus :', e.message); } // n'arrête jamais le reste de la minuterie
}
async function reread(env, ctx) {
  const now = Date.now();
  // mois terminé depuis plus de 6 h sans nouvel événement, jusqu'à 10 jours après la fin de l'accès
  const list = (await env.DB.prepare(`SELECT sub, until FROM csm_billing WHERE status IN ('actif', 'paiement refusé', 'résilié') AND until < ?1 AND until > ?2
    AND NOT EXISTS (SELECT 1 FROM csm_rate r WHERE r.k = 'creem-relu:' || sub AND r.win = ?3) ORDER BY until LIMIT 10`).bind(now + GRACE - 6 * HOUR, now - 10 * DAY, Math.floor(now / (6 * HOUR))).all()).results;
  for (const b of list) {
    if (await count(env, 'creem-relu:' + b.sub, 6 * HOUR) > 1) continue;
    try {
      const o = await subscriptionOf(env, ctx, b.sub);
      if (settled(o) && Date.parse(o.current_period_end_date || '') + GRACE > b.until) { if ((await paid(env, ctx, null, o)).ok) void audit(env, ctx, null, 'serveur', 'paiement rattrapé', { detail: b.sub.slice(0, 10) }); }
      else if (o?.status === 'canceled') await env.DB.prepare(`UPDATE csm_billing SET status = 'résilié' WHERE sub = ? AND status NOT IN ('remboursement', 'litige')`).bind(b.sub).run();
    } catch (e) { console.error('abonnement relu :', e.message); }
  }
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
  if (type === 'subscription.update') return changed(env, ctx, o);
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
  const r = await creem(env, '/v1/checkouts?checkout_id=' + id);
  if (r.status === 400 || r.status === 404) return null;
  if (!r.ok) throw new Error('Creem répond ' + r.status);
  const c = await r.json(), sub = String(c?.subscription?.id || c?.subscription || '');
  return { sub: SUB.test(sub) ? sub : '', done: c?.status === 'completed' };
}
function everyOf(turn) {
  if (turn < 12) return 5;
  return turn < 32 ? 15 : 60;
}
const bought = (env, sub) => env.DB.prepare('SELECT b.machines, b.status, b.email, i.id, i.used, i.revoked, i.exp FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE b.sub = ?').bind(sub).first();
async function fetched(env, ctx, req, sub) {
  try {
    const o = await subscriptionOf(env, ctx, sub);
    if (!settled(o)) return null;
    await paid(env, ctx, req, o);
    return await bought(env, sub);
  } catch (e) { console.error('abonnement relu :', e.message); return null; }
}
// un code affiché seulement s'il peut encore servir ; sinon, pourquoi
async function spent(env, b) {
  if (b.used) return page('Ce code a déjà servi', `<p>Ton compte est créé. Pour ajouter une machine, saisis ton <b>code de synchro</b> dans Kalyxo Sessions. / Your account exists. To add a computer, enter your <b>sync code</b> in the app.</p>${help(env)}`);
  if (b.revoked || b.exp < Date.now() || ['remboursement', 'litige'].includes(b.status)) return page('Ce code n’est plus valable', `<p>Cet abonnement est terminé. / This subscription has ended.</p>${help(env)}`);
  return null;
}
async function thanks(req, env, url, ctx) {
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  if (await count(env, 'merci:' + await sha256('csm-ip:' + ipOf(req)), HOUR) > 120) return page('Trop d’affichages', `<p>Ton paiement est bien enregistré chez Creem. Rouvre cette page dans une heure, ou écris-nous. / Your payment is recorded. Open this page again in an hour, or write to us.</p>${help(env)}`, { status: 429 });
  // rechargements de plus en plus espacés : toutes les 5 s pendant une minute, puis 15 s, puis 60 s
  const id = url.searchParams.get('checkout_id') || '', turn = Math.min(999, Math.max(0, Number(url.searchParams.get('n')) || 0)), every = everyOf(turn);
  const wait = page('Paiement reçu', `<p>Ton code se prépare, cette page se met à jour toute seule. / Your code is being prepared, this page refreshes by itself.</p>${help(env)}`, { wait: PAY.test(id) ? `${every};url=/merci?checkout_id=${id}&n=${turn + 1}` : every });
  let payment; try { payment = await paymentOf(env, id); } catch (e) { console.error('Creem :', e.message); return wait; }
  if (!payment) return page('Lien non reconnu', `<p>Ce lien ne vient pas d’un paiement terminé. / This link does not come from a completed payment.</p>${help(env)}`, { status: 403 });
  if (!payment.done || !payment.sub) return wait;
  const sub = payment.sub;
  // payé, mais l'événement n'est toujours pas là après une vingtaine de secondes : l'abonnement est relu chez Creem
  const b = await bought(env, sub) || (turn >= 4 ? await fetched(env, ctx, req, sub) : null);
  if (!b) return wait;
  const over = await spent(env, b);
  if (over) return over;
  const code = await showCode(env, sub);
  return page('Merci, voici ton code', `<p>Offre ${esc(offerOf(b.machines))} : ${b.machines} ordinateurs.</p><div class="code"><b id="k">${code}</b><button type="button" id="c">Copier</button></div>
<ol><li>Installe <a href="https://kalyxo.cc/sessions/#telecharger" rel="noreferrer">Kalyxo Sessions</a> (3.129 ou plus récent).</li><li>Ouvre Réglages › Synchronisation et colle ce code d’accès.</li><li>Clique sur « Créer un code » : ton code de synchro s’affiche. Il servira pour tes autres ordinateurs.</li></ol>
<p>Tu as déjà un compte ? Colle plutôt ce code dans <a href="/compte#offre">Mon compte › Mon offre</a>. / Already have an account? Paste it there instead.</p>
${mailOn(env) && MAIL.test(b.email) ? '<p class="mut">Nous te l’envoyons aussi par e-mail. / We also email it to you.</p>' : ''}<p class="mut">Garde cette page jusque-là : ce code sert une seule fois. Ton code de synchro, lui, ne se récupère pas : note-le en lieu sûr.</p><p class="mut" lang="en">Install the app, open Settings › Sync, paste this access code, then click “Create a code”. It works once. Keep your sync code safe: it cannot be recovered.</p>${help(env)}`, { script: COPY });
}
// code en clair d'un abonnement pas encore utilisé ; son empreinte est refaite si le secret a changé depuis
async function showCode(env, sub) {
  const code = await codeOf(env, sub);
  await env.DB.prepare('UPDATE csm_invitations SET h = ?2 WHERE id = (SELECT invite FROM csm_billing WHERE sub = ?1) AND used IS NULL AND h <> ?2').bind(sub, await hashCode(code)).run();
  return code.match(/.{4}/g).join('-');
}

export async function billingRoutes(req, env, url, ctx) {
  if (!billingOn(env)) return json({ error: 'not found' }, 404);
  return url.pathname === '/billing/creem' ? webhook(req, env, ctx) : thanks(req, env, url, ctx);
}
// administration : abonnements, et code redonné à un client qui l'a perdu
export const listBilling = async env => (billingOn(env) ? (await env.DB.prepare('SELECT b.sub, b.person, b.email, b.machines, b.status, b.until, b.at, i.used, i.space FROM csm_billing b LEFT JOIN csm_invitations i ON i.id = b.invite ORDER BY b.at DESC LIMIT 500').all()).results : null);
export async function billingCode(env, sub) {
  const b = billingOn(env) && await env.DB.prepare(`SELECT 1 AS x FROM csm_billing b JOIN csm_invitations i ON i.id = b.invite WHERE b.sub = ? AND i.used IS NULL AND i.revoked IS NULL AND b.status NOT IN ('remboursement', 'litige')`).bind(String(sub || '')).first();
  return b ? showCode(env, sub) : null;
}
