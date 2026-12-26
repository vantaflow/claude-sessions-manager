// Synchro des sessions de Kalyxo Sessions (#27) et de leurs conversations, chiffrées par l'app avant
// l'envoi (AES-256-GCM, clé dérivée du code) : ici, les conversations ne sont que des octets illisibles.
// GET  /sessions?since=<rev>  -> { rev, items: [{ uid, data, updatedAt, deleted, origin, rev }] }
// POST /sessions { items }    -> { rev, applied }   (une ligne n'écrase que si updatedAt est plus récent)
// POST /spaces { auth }       -> { ok }             (crée un espace ; auth = SHA-256 de la clé d'accès, calculée
//                                                   par l'app à partir d'un code qu'elle a tiré : le code ne vient jamais ici)
// GET  /signup                -> { mode, contact, salt }   (serveur privé, SIGNUP : invitation, sel des empreintes ; src/signup.js)
// POST /spaces sans auth       -> 410               (ancien format d'avant la 3.8 : le serveur tirait le code)
// /spaces/link                -> 410               (retiré : codes d'avant la 3.8)
// GET  /transcripts           -> { items: [{ uid, cid, ver, chunks, size, updatedAt, origin }] }
// PUT  /transcripts/<uid>/<ver>/<n>   octets        (morceau n de la version ver, 1 Mo au plus)
// GET  /transcripts/<uid>/<ver>/<n>   -> octets
// GET  /usage                 -> { bytes, max, sessions, transcripts, parts }   (place occupée, détail par catégorie)
// DELETE /space                -> { ok }   efface tout l'espace (données, morceaux R2, accès) : changement de code
// GET  /live (WebSocket)       -> « changed » dès qu'une autre machine du même espace écrit (sessions ou conversation
//                                validée) ; l'app synchronise alors tout de suite au lieu d'attendre son relevé.
//                                X-CSM-Client (en-tête des requêtes et de /live) : l'auteur n'est pas prévenu de ses
//                                propres écritures. Un Durable Object par espace (Hub), connexions en hibernation.
// Pilotage à distance (3.64) : relais de trames chiffrées de bout en bout entre une machine pilotée (hôte) et une
// machine qui la pilote ; le Hub de l'espace les transmet sans les lire.
// GET  /relay?role=host&dev=<dev> (WebSocket, authentifié)      -> reçoit { c, d } des pilotes, { c, ev } (open/close)
// GET  /relay?role=pilot&to=<dev>&c=<id> (WebSocket, authentifié) -> trames d de l'hôte, envoie ses trames brutes
// PUT  /web-access { w, dev, salt, iter, verifier, envelope } (authentifié) ; DELETE /web-access/<w>
// GET  /web/info?w=  -> { salt, iter }       (public)
// POST /web/unlock { w, proof } -> { envelope, ticket } (public ; 10 échecs par heure et par lien → 429)
// GET  /web/relay?w=&ticket= (WebSocket, public, ticket à usage unique de 2 min) : pilote web
// PUT  /transcripts/<uid> { cid, ver, chunks, size, updatedAt, origin } -> { applied }
//      (valide une version dont tous les morceaux sont envoyés ; les autres versions sont effacées)
// Une session supprimée (POST /sessions, deleted) efface aussi sa conversation.
// Mémoire IA lisible par le serveur (option du titulaire, défaut off) : /memory/* et /account/memory relayés au service
// mémoire local, appels signés (src/memory-routes.js) ; sans MEMORY_URL ni MEMORY_SECRET : 404.
//
// Authorization: Bearer <clé d'accès>, dérivée du code par l'app (le code, qui sert aussi à chiffrer, ne vient
// jamais ici). Une clé est acceptée si son empreinte est dans csm_auth (rattachée à un espace), dans csm_spaces,
// ou si elle figure dans le secret SYNC_KEYS. Le serveur ne garde que des empreintes. Toujours 64 caractères hexadécimaux : un
// code brut, dont dérivent les clés de chiffrement, n'ouvre aucun espace.
// SYNC_KEYS (facultatif, serveur privé) : clés d'accès dérivées admises sans création d'espace, séparées par des virgules,
// telles que l'app les envoie (HKDF-SHA256 du code, « csm-auth », « v2 »), jamais des codes. Retirer une clé ferme son
// espace, et sa mémoire lisible est effacée au passage suivant des tâches planifiées (src/memory-purge.js).
// Stockage : métadonnées dans D1, morceaux chiffrés (clé <space>/<uid>/<ver>/<n>) dans le stockage choisi par STORE
// (src/store.js : Durable Object de l'espace par défaut, S3 compatible ou R2 en secours) ; place occupée tenue dans
// csm_usage (aucune requête ne relit toutes les lignes).
// Limites : 5 créations d'espace par jour et par adresse (/64 en IPv6), 2000 par jour au total ; par espace
// 5000 lignes ; place par espace et au total selon le stockage (LIMITS, sous ses limites gratuites).
// Le rev est attribué dans SQL : D1 sérialise les écritures, deux push simultanés n'ont jamais le même rev.

import LOADER from '../web/loader.html';
import REMOTE_CRYPTO from '../web/remote-crypto.txt';
import { store, storeKind, blobHandler } from './store.js';
import { ipOf, jsonBody, count, room, NO_ROOM, spaceMax, totalMax, spaceLimit, EXTRA, TOTAL, ROW_COST, NEW_IP, rowsStmt } from './limits.js';
import { readBody } from './read-body.js';
import { salonRoutes } from './salon.js';
import { approveReady, news } from './approve.js';
import { gate, wipeRoutes, wipeDone, wipeAnswer, wipeReport, adminRoutes, accountRoutes, audit, alert, blockedStop, eachSalon, ownerAlone, OWNER_KEEPS } from './security.js';
import { whoIs, devOf, deviceKeyRoute, browserSession, cutSockets } from './devices.js';
import { ACCOUNT_PAGE, framesOf } from './account-page.js';
import { gdriveConnect, gdriveCallback, gdriveDisconnect, gdriveForget } from './gdrive-routes.js';
import { mirrorPut, mirrorDrop, mirrorCatchUp } from './mirror.js';
import { gdriveEnabled } from './gdrive-config.js';
import { memoryEnabled, memoryRoutes, notesRoutes, memoryTokenRoutes, memoryToken, tokenInUrl, accountMemory, memoryAccount } from './memory-routes.js';
import { oauthPath, oauthRoutes } from './oauth-routes.js';
import { purgeOauth } from './oauth-store.js';
import { dropSpaceRows, retryPurges, purgeRates, memoryLeft } from './memory-purge.js';
export { Salon } from './salon.js';
import { withDb } from './turso.js';
import { billingRoutes, mailCodes, reconcile, trimPlaces } from './billing.js';
import { managed, modeOf, signupInfo, needInvite, inviteTries, joinWithInvite, succeed, removable, confirmNext, accountGone, accessSweep, ACCOUNT_TABLES } from './signup.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

const DAY = 86400000;
const PER_IP_PER_DAY = 5;
const PER_DAY = 2000;
const CHUNK_MAX = 1024 * 1024 + 64, MAX_CHUNKS = 40;
// époque du stockage : changée à chaque nouveau départ (changement de stockage) ; les apps renvoient alors tout
const epochOf = env => String(env.STORE_EPOCH || '');
const ROWS_MAX = 5000;                     // sessions / groupes / modèles par espace (hors suppressions)
const TOMBS_MAX = 20000;                   // suppressions gardées par espace ; au-delà, seulement celles de lignes connues
const SESSIONS_BODY = 16 * 1024 * 1024;    // corps d'un POST /sessions (500 lignes de 20 000 caractères au plus)
const TOMBSTONE_DAYS = 90;                 // suppressions gardées 90 jours (le temps que toutes les machines les voient)
// Horloges : une date à plus d'1 h dans le futur est refusée (tolérance large : une horloge un peu en avance ne
// doit pas bloquer une machine) (elle figerait la ligne pour toutes les autres
// machines ; la date est liée au chiffré par l'app, le serveur ne peut pas la corriger). Une ligne déjà enregistrée
// avec une telle date (avant cette règle) peut être remplacée par n'importe quelle écriture.
const FUTURE_MS = 60 * 60e3;
const HEX64 = /^[0-9a-f]{64}$/;
const partKey = (space, uid, ver, n) => `${space}/${uid}/${ver}/${n}`;

// ---------------------------------------------------------------- temps réel (Durable Object par espace)
const CLIENT = /^[0-9a-f]{16,32}$/;
const LIVE_MAX = 50; // connexions par espace
const PILOTS_MAX = 4; // pilotes par machine pilotée
const WEB_TRIES = 10, WEB_TRIES_ALL = 200, WEB_WINDOW = 3600e3, TICKET_MS = 120e3, TICKETS_MAX = 40;
const CUT = 4405; // connexion coupée : la machine (ou le navigateur) peut se représenter, le contrôle d'accès décide
const DEV = /^[0-9a-f]{12}$/, CID = /^[0-9a-f]{8,32}$/, WID = /^[0-9a-f]{32}$/;
const clientOf = req => { const c = req.headers.get('x-csm-client') || ''; return CLIENT.test(c) ? c : ''; };
// Prévient les machines connectées de l'espace (sauf l'auteur), sans retarder la réponse.
function notify(env, ctx, space, req) {
  if (!env.HUB) return;
  const p = env.HUB.get(env.HUB.idFromName(space)).fetch('https://hub/notify?from=' + clientOf(req)).catch(() => { });
  if (ctx?.waitUntil) ctx.waitUntil(p);
}
export class Hub {
  constructor(state, env) {
    this.state = state;
    // petites données (accès web chiffrés, demandes, tickets) dans la base du Worker (Turso ou D1), plus dans l'objet
    this.env = withDb(env || {});
    this.owner = state.id.toString();
    this.staleMs = Number(env?.RELAY_STALE_MS) || 75e3;
    // morceaux chiffrés de l'espace (stockage "do") : table dans la base SQLite de l'objet
    this.blob = state.storage.sql ? blobHandler(state.storage.sql) : null;
    // « ping » de maintien de la connexion : répondu sans réveiller l'objet
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  // clé → valeur (JSON) ; copie unique des données gardées dans l'objet avant le 17/12
  async kvReady() {
    if (this.kvMigrated) return;
    const st = this.state.storage, old = [];
    for (const prefix of ['webcode:', 'webreq:', 'ticket:']) for (const [k, v] of await st.list({ prefix })) old.push([k, v]);
    if (old.length) {
      const now = Date.now();
      await this.env.DB.batch(old.map(([k, v]) => this.env.DB.prepare('INSERT OR IGNORE INTO csm_kv (owner, k, v, at) VALUES (?, ?, ?, ?)').bind(this.owner, k, JSON.stringify(v), now)));
      await st.delete(old.map(([k]) => k));
    }
    this.kvMigrated = true;
  }
  async kvGet(k) {
    await this.kvReady();
    const r = await this.env.DB.prepare('SELECT v FROM csm_kv WHERE owner = ? AND k = ?').bind(this.owner, k).first();
    return r ? JSON.parse(r.v) : undefined;
  }
  async kvPut(k, v) { await this.kvReady(); await this.env.DB.prepare('INSERT OR REPLACE INTO csm_kv (owner, k, v, at) VALUES (?, ?, ?, ?)').bind(this.owner, k, JSON.stringify(v), Date.now()).run(); }
  async kvTake(k) {
    await this.kvReady();
    const r = await this.env.DB.prepare('DELETE FROM csm_kv WHERE owner = ? AND k = ? RETURNING v').bind(this.owner, k).first();
    return r ? JSON.parse(r.v) : undefined;
  }
  async kvDel(k) { await this.kvReady(); await this.env.DB.prepare('DELETE FROM csm_kv WHERE owner = ? AND k = ?').bind(this.owner, k).run(); }
  async kvList(prefix) {
    await this.kvReady();
    const { results } = await this.env.DB.prepare('SELECT k, v FROM csm_kv WHERE owner = ? AND substr(k, 1, ?) = ?').bind(this.owner, prefix.length, prefix).all();
    return results.map(r => [r.k, JSON.parse(r.v)]);
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/blob/')) return this.blob ? this.blob(req, url) : json({ error: 'stockage indisponible' }, 501);
    if (url.pathname === '/notify') {
      const from = url.searchParams.get('from') || '';
      for (const ws of this.state.getWebSockets()) {
        if (from && this.state.getTags(ws).includes(from)) continue;
        if (this.state.getTags(ws).includes('relay')) continue; // trames du relais : pas de « changed »
        try { ws.send('changed'); } catch { }
      }
      return new Response('ok');
    }
    // pilotage à distance : ticket d'un pilote web (créé après /web/unlock, usage unique), générations d'accès web
    // sécurité (src/security.js) : effacement demandé pour une machine, ou espace bloqué → les apps reconnectées
    // refont une requête et reçoivent 410 { wipe } ou 403 { blocked }
    // Tout est fermé aussitôt : sans dev, l'espace entier ; avec dev, cette machine, ce qui la vise, et toute connexion qui
    // n'a pas prouvé être une autre machine (src/devices.js)
    if (url.pathname === '/cut') {
      const dev = url.searchParams.get('dev') || '';
      for (const ws of this.state.getWebSockets()) {
        const tags = this.state.getTags(ws), of = k => tags.find(t => t.startsWith(k))?.slice(k.length) || '', id = of('id:');
        if (!tags.includes('relay')) try { ws.send('wipe'); } catch { }
        if (dev && id && ![id, of('host:'), of('pilot:')].includes(dev)) continue;
        try { ws.close(CUT, 'accès changé'); } catch { }
      }
      return new Response('ok');
    }
    // 3.95 : nouvelle machine dans l'espace, annoncée aux apps connectées (« newdev:{dev,name} ») ; elles la signalent
    if (url.pathname === '/newdev') {
      const msg = 'newdev:' + JSON.stringify({ dev: url.searchParams.get('dev') || '', name: (url.searchParams.get('name') || '').slice(0, 80) });
      for (const ws of this.state.getWebSockets()) { if (this.state.getTags(ws).includes('relay')) continue; try { ws.send(msg); } catch { } }
      return new Response('ok');
    }
    // 3.99 : accès web créé depuis la page Mon compte. La demande est chiffrée par le code de synchro (le serveur ne
    // la lit pas) et attend ici que la machine la prenne ; son résultat reste visible une heure pour la page.
    // 3.99.2 : clé d'accès web chiffrée par le code de synchro (déposée par la machine), pour « Ouvrir » depuis la
    // page Mon compte sans mot de passe ; le serveur ne peut pas la lire
    if (url.pathname === '/webcode') {
      const k = 'webcode:' + (url.searchParams.get('w') || '');
      if (req.method === 'PUT') { await this.kvPut(k, await req.text()); return json({ ok: true }); }
      if (req.method === 'DELETE') { await this.kvDel(k); return json({ ok: true }); }
      return json({ envelope: (await this.kvGet(k)) || '' });
    }
    if (url.pathname === '/webreq') {
      const dev = url.searchParams.get('dev') || '';
      if (req.method === 'PUT') {
        const b = await req.json().catch(() => ({}));
        await this.kvPut('webreq:' + b.dev, { box: b.box, at: Date.now(), state: 'pending' });
        for (const ws of this.state.getWebSockets()) { if (this.state.getTags(ws).includes('relay')) continue; try { ws.send('webreq'); } catch { } }
        return json({ ok: true });
      }
      if (req.method === 'POST') { // résultat donné par la machine ; la demande (chiffrée) est retirée
        const b = await req.json().catch(() => ({}));
        const cur = await this.kvGet('webreq:' + dev);
        if (!cur || cur.state !== 'pending') return json({ error: 'aucune demande' }, 404);
        await this.kvPut('webreq:' + dev, { at: Date.now(), state: b.ok ? 'done' : 'refused', error: String(b.error || '').slice(0, 300) });
        return json({ ok: true });
      }
      if (dev) { const r = await this.kvGet('webreq:' + dev); return json(r && r.state === 'pending' ? { state: 'pending', box: r.box } : { state: r?.state || 'none' }); }
      const out = [];
      for (const [k, v] of await this.kvList('webreq:')) {
        if (v.state !== 'pending' && Date.now() - v.at > 3600e3) { await this.kvDel(k); continue; }
        out.push({ dev: k.slice(7), state: v.state, at: v.at, error: v.error || '' });
      }
      return json({ requests: out });
    }
    if (url.pathname === '/ticket') {
      const t = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
      const now = Date.now();
      await this.kvReady();
      await this.env.DB.prepare("DELETE FROM csm_kv WHERE owner = ? AND substr(k, 1, 7) = 'ticket:' AND at < ?").bind(this.owner, now - TICKET_MS).run();
      if ((await this.kvList('ticket:')).length >= TICKETS_MAX) return json({ error: 'trop d’ouvertures en cours, réessaie dans deux minutes' }, 429);
      await this.kvPut('ticket:' + t, { dev: url.searchParams.get('dev'), gen: Number(url.searchParams.get('gen')), w: url.searchParams.get('w') || '', at: now });
      return json({ ticket: t });
    }
    if (url.pathname === '/webgen') { // nouveau mot de passe : pilotes web de l'ancienne génération déconnectés
      const dev = url.searchParams.get('dev'), gen = url.searchParams.get('gen');
      for (const ws of this.state.getWebSockets('pilot:' + dev)) { const tg = this.state.getTags(ws); if (tg.some(x => x.startsWith('web:')) && !tg.includes('web:' + gen)) try { ws.close(4403, 'accès changé'); } catch { } }
      return json({ ok: true });
    }
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return json({ error: 'websocket attendu' }, 426);
    if (this.state.getWebSockets().length >= LIVE_MAX) return json({ error: 'trop de connexions' }, 429);
    if (url.pathname === '/relay') return this.relay(url);
    const [client, server] = Object.values(new WebSocketPair());
    const c = clientOf(req), id = url.searchParams.get('id');
    this.state.acceptWebSocket(server, [...(c ? [c] : []), ...(id ? ['id:' + id] : [])]);
    return new Response(null, { status: 101, webSocket: client });
  }
  // relais : un hôte par machine (une nouvelle connexion remplace l'ancienne), PILOTS_MAX pilotes par hôte
  async relay(url) {
    const role = url.searchParams.get('role'), dev = url.searchParams.get('dev') || url.searchParams.get('to') || '';
    if (!DEV.test(dev)) return json({ error: 'machine invalide' }, 400);
    const [client, server] = Object.values(new WebSocketPair());
    const mine = url.searchParams.get('id') ? ['id:' + url.searchParams.get('id')] : []; // machine prouvée par sa clé (posé par le Worker)
    if (role === 'host') {
      for (const old of this.state.getWebSockets('host:' + dev)) try { old.close(4409, 'remplacé'); } catch { }
      this.state.acceptWebSocket(server, ['relay', 'host:' + dev, ...mine]);
      server.serializeAttachment({ at: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    }
    const c = url.searchParams.get('c') || '';
    if (role !== 'pilot' || !CID.test(c)) return json({ error: 'pilote invalide' }, 400);
    let web = null;
    if (url.searchParams.has('ticket')) { // pilote web : ticket à usage unique
      const t = await this.kvTake('ticket:' + url.searchParams.get('ticket')); // lu et effacé d'un coup : usage unique
      // lié à son lien et au mot de passe en vigueur (génération)
      if (!t || t.dev !== dev || t.w !== url.searchParams.get('w') || String(t.gen) !== url.searchParams.get('gen') || Date.now() - t.at > TICKET_MS) return json({ error: 'ticket' }, 401);
      web = t.gen;
    }
    const host = this.hostOf(dev);
    if (!host) return json({ error: 'machine pilotée hors ligne' }, 404);
    for (const old of this.state.getWebSockets('c:' + c)) try { old.close(4409, 'remplacé'); } catch { } // identifiant de connexion unique
    if (this.state.getWebSockets('pilot:' + dev).length >= PILOTS_MAX) return json({ error: 'trop de pilotes' }, 429);
    this.state.acceptWebSocket(server, ['relay', 'pilot:' + dev, 'c:' + c, ...mine, ...(web !== null ? ['web:' + web] : [])]);
    try { host.send(JSON.stringify({ c, ev: 'open', web: web !== null })); } catch { }
    return new Response(null, { status: 101, webSocket: client });
  }
  // connexion vivante de l'hôte : la plus récente (une ancienne remplacée peut rester listée un moment) et pas
  // muette — l'hôte envoie « ping » toutes les 30 s (3.72.1+) ; sans ping récent (veille, réseau perdu sans
  // fermeture) elle est morte : fermée ici, le pilote apprend tout de suite que la machine est hors ligne.
  hostOf(dev) {
    const at = ws => { try { return ws.deserializeAttachment()?.at || 0; } catch { return 0; } };
    let best = null;
    for (const ws of this.state.getWebSockets('host:' + dev)) {
      const last = this.state.getWebSocketAutoResponseTimestamp(ws);
      if (last && Date.now() - last.getTime() > this.staleMs) { try { ws.close(4408, 'sans nouvelles'); } catch { } continue; }
      if (!best || at(ws) > at(best)) best = ws;
    }
    return best;
  }
  webSocketMessage(ws, msg) {
    const tags = this.state.getTags(ws);
    if (typeof msg !== 'string' || msg.length > 1.5 * 1024 * 1024) { try { ws.close(1009, 'trame trop grosse'); } catch { } return; }
    const host = tags.find(t => t.startsWith('host:'));
    if (host) {
      let f; try { f = JSON.parse(msg); } catch { return; }
      if (!f || !CID.test(f.c || '')) return;
      const dev = host.slice(5);
      const p = this.state.getWebSockets('c:' + f.c).find(x => this.state.getTags(x).includes('pilot:' + dev));
      if (!p) return;
      if (f.ev === 'close') { try { p.close(f.code === 4001 ? 4001 : 4000, f.code === 4001 ? 'trame refusée' : 'coupé par la machine pilotée'); } catch { } return; }
      if (typeof f.d === 'string') try { p.send(f.d); } catch { }
      return;
    }
    const pilot = tags.find(t => t.startsWith('pilot:'));
    if (!pilot) return;
    const h = this.hostOf(pilot.slice(6)), c = tags.find(t => t.startsWith('c:')).slice(2);
    if (!h) { try { ws.close(4404, 'machine pilotée hors ligne'); } catch { } return; }
    try { h.send(JSON.stringify({ c, d: msg })); } catch { }
  }
  webSocketClose(ws, code) {
    const tags = this.state.getTags(ws);
    const host = tags.find(t => t.startsWith('host:'));
    // une ancienne connexion remplacée qui se ferme ne coupe pas les pilotes de la nouvelle
    const live = host && this.hostOf(host.slice(5));
    if (host && (!live || live === ws)) for (const p of this.state.getWebSockets('pilot:' + host.slice(5))) try { p.close(4404, 'machine pilotée hors ligne'); } catch { }
    const pilot = tags.find(t => t.startsWith('pilot:'));
    if (pilot) { const h = this.hostOf(pilot.slice(6)); if (h) try { h.send(JSON.stringify({ c: tags.find(t => t.startsWith('c:')).slice(2), ev: 'close' })); } catch { } }
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { }
  }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch { } }
}
const PENDING_MAX = 200;                   // morceaux envoyés mais pas encore validés, par espace
// Place occupée = octets de tous les morceaux présents (validés ou en attente), comptés par le serveur à la
// réception (jamais la taille annoncée par l'app) ; recalculée chaque nuit (scheduled) contre toute dérive.
const usedBytes = async (env, space) => (await env.DB.prepare('SELECT bytes FROM csm_usage WHERE space = ?').bind(space).first())?.bytes || 0;
const addUsage = (env, space, delta) => env.DB.prepare(
  'INSERT INTO csm_usage (space, bytes) VALUES (?1, MAX(0, ?2)) ON CONFLICT(space) DO UPDATE SET bytes = MAX(0, bytes + ?2)',
).bind(space, delta);
// Efface des morceaux : stockage d'abord, puis lignes D1 et place occupée (requêtes groupées).
// Si le stockage échoue, les lignes restent et le prochain ménage réessaie : aucun morceau ne reste sans sa ligne.
// rows = [{ space, uid, ver, n, size }]
async function dropParts(env, rows) {
  if (!rows.length) return;
  await store(env).del(rows.map(r => partKey(r.space, r.uid, r.ver, r.n)));
  // place rendue : seulement les lignes vraiment retirées ici (deux suppressions en même temps ne la rendent pas deux fois)
  const del = env.DB.prepare('DELETE FROM csm_parts WHERE space = ? AND uid = ? AND ver = ? AND n = ? RETURNING space, size');
  const freed = new Map();
  for (let i = 0; i < rows.length; i += 400) {
    for (const out of await env.DB.batch(rows.slice(i, i + 400).map(r => del.bind(r.space, r.uid, r.ver, r.n)))) for (const g of out.results || []) freed.set(g.space, (freed.get(g.space) || 0) + g.size);
  }
  if (freed.size) await env.DB.batch([...freed].map(([sp, b]) => addUsage(env, sp, -b)));
  await mirrorDrop(env, rows); // copies Drive marquées à effacer (rattrapage), jamais d'erreur
}

async function transcripts(req, env, space, parts, ctx) {
  const [uid, ver, n] = parts;
  if (uid !== undefined && !/^[\w-]{6,64}$/.test(uid)) return json({ error: 'bad uid' }, 400);
  if (ver !== undefined && !/^[0-9a-f]{32}$/.test(ver)) return json({ error: 'bad version' }, 400);
  const idx = Number(n);
  if (n !== undefined && !(Number.isInteger(idx) && idx >= 0 && idx < MAX_CHUNKS)) return json({ error: 'bad chunk' }, 400);

  if (!uid && req.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT uid, cid, ver, chunks, size, updatedAt, origin FROM csm_transcripts WHERE space = ?',
    ).bind(space).all();
    return json({ items: results, epoch: epochOf(env) });
  }
  if (n !== undefined && req.method === 'GET') {
    const buf = await store(env).get(partKey(space, uid, ver, idx));
    return buf ? new Response(buf, { headers: { 'content-type': 'application/octet-stream' } }) : json({ error: 'not found' }, 404);
  }
  if (n !== undefined && req.method === 'PUT') {
    const body = await readBody(req, CHUNK_MAX);
    if (!body?.length) return json({ error: 'chunk too large' }, 413);
    const prev = await env.DB.prepare('SELECT size FROM csm_parts WHERE space = ? AND uid = ? AND ver = ? AND n = ?').bind(space, uid, ver, idx).first();
    if (!prev) {
      // envois en attente récents seulement (ceux de plus d'une heure sont abandonnés, retirés la nuit)
      const pend = await env.DB.prepare('SELECT COUNT(*) AS c FROM csm_parts WHERE space = ? AND ok = 0 AND at > ?').bind(space, Date.now() - 3600e3).first();
      if (pend.c >= PENDING_MAX) return json({ error: 'too many pending chunks' }, 429);
    }
    const why = await room(env, space, body.length - (prev?.size || 0));
    if (why) return json({ error: NO_ROOM[why][0] }, NO_ROOM[why][1]);
    // la ligne d'abord (en attente) : si l'écriture du morceau échoue, le ménage nocturne la retire. Place prise et ligne
    // écrite dans la même transaction, bornes revérifiées dans l'écriture : des envois en parallèle ne les dépassent pas
    const D = '(?2 - COALESCE((SELECT size FROM csm_parts WHERE space = ?1 AND uid = ?3 AND ver = ?4 AND n = ?5), 0))';
    const [, , took] = await env.DB.batch([
      env.DB.prepare('INSERT INTO csm_usage (space, bytes) VALUES (?, 0) ON CONFLICT(space) DO NOTHING').bind(space),
      env.DB.prepare(`UPDATE csm_usage SET bytes = MAX(0, bytes + ${D}) WHERE space = ?1 AND (${D} <= 0 OR (bytes + ${D} + ${EXTRA} <= ?6 AND ${TOTAL} + ${D} <= ?7))`)
        .bind(space, body.length, uid, ver, idx, await spaceLimit(env, space), totalMax(env)),
      env.DB.prepare(`INSERT INTO csm_parts (space, uid, ver, n, size, at, ok) SELECT ?1, ?3, ?4, ?5, ?2, ?6, 0 WHERE changes() > 0
        ON CONFLICT(space, uid, ver, n) DO UPDATE SET size = excluded.size, at = excluded.at`).bind(space, body.length, uid, ver, idx, Date.now()),
    ]);
    if (!took.meta?.changes) return json({ error: 'space full' }, 413);
    await store(env).put(partKey(space, uid, ver, idx), body);
    // session supprimée (ou espace) pendant l'écriture : sans sa ligne, le morceau resterait hors de tout compte
    if (!(await env.DB.prepare('SELECT 1 AS x FROM csm_parts WHERE space = ? AND uid = ? AND ver = ? AND n = ?').bind(space, uid, ver, idx).first())) {
      await store(env).del([partKey(space, uid, ver, idx)]);
      return json({ error: 'effacé pendant l’envoi' }, 409);
    }
    // copie Google Drive après coup (waitUntil) : sans effet sur la réponse ni sur le serveur
    mirrorPut(env, ctx, space, partKey(space, uid, ver, idx), body);
    return json({ ok: true });
  }
  if (uid && ver === undefined && req.method === 'PUT') {
    const { b } = await jsonBody(req);
    if (!b) return json({ error: 'bad json' }, 400);
    const chunks = Number(b.chunks);
    if (!/^[0-9a-f]{32}$/.test(b.ver || '') || !/^[\w-]{1,64}$/.test(b.cid || '') || !(Number.isInteger(chunks) && chunks >= 1 && chunks <= MAX_CHUNKS)) return json({ error: 'bad meta' }, 400);
    // taille comptée ici, à partir des morceaux reçus (0..chunks-1 tous présents)
    const have = await env.DB.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(size), 0) AS size FROM csm_parts WHERE space = ? AND uid = ? AND ver = ? AND n < ?')
      .bind(space, uid, b.ver, chunks).first();
    if (have.c !== chunks) return json({ error: 'missing chunks' }, 409);
    const cap = Date.now() + FUTURE_MS;
    if ((Number(b.updatedAt) || 0) > cap) return json({ error: 'date dans le futur (horloge de la machine en avance ?)' }, 400);
    const out = await env.DB.prepare(
      `INSERT INTO csm_transcripts (space, uid, cid, ver, chunks, size, updatedAt, origin) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(space, uid) DO UPDATE SET cid = excluded.cid, ver = excluded.ver, chunks = excluded.chunks, size = excluded.size,
         updatedAt = excluded.updatedAt, origin = excluded.origin
       WHERE excluded.updatedAt >= csm_transcripts.updatedAt OR csm_transcripts.updatedAt > ?9`,
    ).bind(space, uid, b.cid, b.ver, chunks, have.size, Number(b.updatedAt) || 0, String(b.origin || '').slice(0, 80), cap).run();
    const applied = !!out.meta?.changes;
    if (applied) notify(env, ctx, space, req);
    const cur = await env.DB.prepare('SELECT ver FROM csm_transcripts WHERE space = ? AND uid = ?').bind(space, uid).first();
    if (cur) await env.DB.prepare('UPDATE csm_parts SET ok = 1 WHERE space = ? AND uid = ? AND ver = ?').bind(space, uid, cur.ver).run();
    // anciennes versions validées, et celle-ci si elle a été refusée (plus ancienne) ; les envois en cours
    // d'une autre version restent (le ménage nocturne retire ceux qui ne sont jamais validés)
    const old = (await env.DB.prepare(
      'SELECT space, uid, ver, n, size FROM csm_parts WHERE space = ? AND uid = ? AND ver <> ? AND (ok = 1 OR ver = ?)',
    ).bind(space, uid, cur?.ver || '', b.ver).all()).results;
    try { await dropParts(env, old); } catch { } // version validée quoi qu'il arrive ; le ménage nocturne finira
    return json({ applied });
  }
  return json({ error: 'method not allowed' }, 405);
}

const bearer = req => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
async function spaceOf(req, env) {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!HEX64.test(key)) return null;
  const h = await sha256(key);
  // code changé ou supprimé (csm_revoked) : n'ouvre plus rien, SYNC_KEYS compris
  const linked = await env.DB.prepare('SELECT (SELECT space FROM csm_auth WHERE auth = ?1) AS space, EXISTS (SELECT 1 FROM csm_revoked WHERE h = ?1) AS revoked').bind(h).first();
  if (linked.revoked) return null;
  if (linked.space) return linked.space;
  const allowed = String(env.SYNC_KEYS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (allowed.some(k => sameString(k, key))) return h;
  const row = await env.DB.prepare('SELECT 1 FROM csm_spaces WHERE space = ?').bind(h).first();
  return row ? h : null;
}

// machine à effacer dont le code a été changé ou supprimé depuis : elle reçoit encore son ordre, et peut le confirmer ; aussi
// après une interruption (effacement commencé, compte rendu jamais reçu)
async function revokedRoute(req, env, url, ctx) {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim(), dev = devOf(req);
  if (!HEX64.test(key) || !dev) return null;
  const w = await env.DB.prepare('SELECT r.space, w.at FROM csm_revoked r JOIN csm_wipes w ON w.space = r.space AND w.dev = ? WHERE r.h = ? AND (w.done IS NULL OR EXISTS (SELECT 1 FROM csm_wipe_orders o WHERE o.space = w.space AND o.dev = w.dev AND o.state = \'started\'))').bind(dev, await sha256(key)).first();
  if (!w) return null;
  return url.pathname === '/wipe/done' ? await gate(req, env, w.space, ctx) || wipeDone(req, env, w.space, ctx) : wipeAnswer(env, w.space, dev, w.at);
}

// serveur privé (SIGNUP, src/signup.js) : { auth, invite }, ou l'ancienne clé d'accès dans Authorization (changement de code)
// tables du code de secours pas encore créées (migration oubliée) : le reste continue
const noRescue = e => { if (!/no such table/i.test(e?.message || '')) throw e; return null; };
const hasRescue = (env, space) => env.DB.prepare('SELECT 1 AS x FROM csm_rescue WHERE space = ?1 UNION ALL SELECT 1 FROM csm_rescue_old WHERE space = ?1 LIMIT 1').bind(space).first().catch(noRescue);
async function createSpace(req, env, ctx) {
  const got = await jsonBody(req);
  if (got.big) return json({ error: 'requête trop grosse' }, 413);
  const body = got.b;
  // création d'un code par le serveur (applis < 3.8) : retirée, le serveur ne doit jamais connaître le code
  if (typeof body?.auth !== 'string') return json({ error: 'mets à jour l’application (3.8 ou plus récent) pour créer un code' }, 410);
  if (!HEX64.test(body.auth)) return json({ error: 'bad auth' }, 400);
  const old = req.headers.get('authorization') ? await spaceOf(req, env) : null;
  if (!old && HEX64.test(bearer(req))) { const said = await confirmNext(env, await sha256(bearer(req)), body.auth); if (said) return said; }
  if (await env.DB.prepare('SELECT 1 AS x FROM csm_revoked WHERE h = ?').bind(body.auth).first()) return json({ error: 'ce code a été changé ou supprimé : crée un nouveau code', revoked: true }, 409);
  // changement de code (3.129) : le compte suit ; une machine coupée, refusée ou à effacer est arrêtée par gate
  const follow = old && old !== body.auth && (managed(env) || await env.DB.prepare('SELECT 1 AS x FROM csm_accounts WHERE space = ?').bind(old).first() || await hasRescue(env, old)); // code de secours posé : le lien doit être noté, il suivra le compte
  if (follow) { const stop = await gate(req, env, old, ctx); if (stop) return stop; }
  else if (managed(env)) {
    if (modeOf(env) !== 'invite' || typeof body.invite !== 'string' || !body.invite.trim()) return needInvite(env);
    const late = await inviteTries(req, env, ctx); if (late) return late;
  }
  // comptées ici, pas d'après les espaces présents : supprimer un espace ne rend pas une création, et des demandes en
  // parallèle sont comptées une à une
  const ipHash = await sha256('csm-ip:' + ipOf(req)), ipMark = NEW_IP + (ipOf(req) ? ipHash : '');
  if (!follow && managed(env)) return joinWithInvite(req, env, ctx, body.auth, body.invite, ipMark); // bornée par ses essais et par les codes émis
  if (await count(env, 'creation:' + ipHash, DAY) > PER_IP_PER_DAY || await count(env, 'creations', DAY) > PER_DAY) return json({ error: 'trop de codes créés aujourd’hui, réessaie demain' }, 429);
  if (follow) return succeed(req, env, ctx, old, body.auth, ipMark, { verified: whoIs(req).trusted });
  const out = await env.DB.prepare('INSERT INTO csm_spaces (space, createdAt, ipHash) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM csm_revoked WHERE h = ?1) ON CONFLICT(space) DO NOTHING')
    .bind(body.auth, Date.now(), ipMark).run();
  return out.meta?.changes ? json({ ok: true }) : json({ error: 'espace déjà existant', exists: true }, 409);
}

// Accès web (pilotage à distance) : publié par la machine pilotée, authentifiée par la clé de son espace.
// place par catégorie, d'après le préfixe des éléments (cf- configuration, nm- et ob- mémoire intégrée, mem- claude-mem,
// sec- coffre) : GET /usage des apps et page Mon compte
async function usageParts(env, space) {
  const { results } = await env.DB.prepare(
    `SELECT CASE WHEN uid LIKE 'cf-%' THEN 'config' WHEN uid LIKE 'nm-%' OR uid LIKE 'ob-%' THEN 'memory' WHEN uid LIKE 'sec-%' THEN 'vault' WHEN uid LIKE 'mem-%' THEN 'claudemem' ELSE 'conversations' END AS k,
       COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM csm_transcripts WHERE space = ? GROUP BY k`,
  ).bind(space).all();
  return Object.fromEntries(results.map(r => [r.k, { n: r.n, bytes: r.bytes }]));
}

// lien d'accès web retiré : les pilotes web de cette machine sont déconnectés (app, ou page Mon compte)
async function revokeWeb(env, space, w) {
  const row = await env.DB.prepare('SELECT dev FROM csm_web WHERE w = ? AND space = ?').bind(w, space).first();
  if (!row) return false;
  // lien retiré : son identifiant reste à cet espace (un autre ne peut pas y mettre sa propre page)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM csm_web WHERE w = ? AND space = ?').bind(w, space),
    env.DB.prepare('INSERT INTO csm_revoked (h, space, at) VALUES (?, ?, ?) ON CONFLICT(h) DO NOTHING').bind('web:' + w, space, Date.now()),
  ]);
  if (row && env.HUB) await env.HUB.get(env.HUB.idFromName(space)).fetch(`https://hub/webgen?dev=${row.dev}&gen=0`);
  if (row && env.HUB) await env.HUB.get(env.HUB.idFromName(space)).fetch(`https://hub/webcode?w=${w}`, { method: 'DELETE' });
  return !!row;
}

// 3.99 : accès web demandé depuis la page Mon compte (POST { dev, box }), pris par la machine (GET ?dev=, puis
// POST /web-request/done { dev, ok, error }) ; GET sans dev : états des demandes, pour la page
async function webRequest(req, env, url, space, ctx) {
  if (!env.HUB) return json({ error: 'not found' }, 404);
  const hub = env.HUB.get(env.HUB.idFromName(space));
  const okDev = d => /^[0-9a-f]{12}$/.test(String(d || ''));
  if (req.method === 'GET') {
    const dev = url.searchParams.get('dev');
    if (dev && !okDev(dev)) return json({ error: 'machine invalide' }, 400);
    return hub.fetch('https://hub/webreq' + (dev ? '?dev=' + dev : ''));
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const b = (await jsonBody(req)).b || {};
  if (!okDev(b.dev)) return json({ error: 'machine invalide' }, 400);
  if (url.pathname.endsWith('/done')) return hub.fetch('https://hub/webreq?dev=' + b.dev, { method: 'POST', body: JSON.stringify({ ok: !!b.ok, error: b.error }) });
  if (typeof b.box !== 'string' || b.box.length < 40 || b.box.length > 4000 || !/^[A-Za-z0-9+/=]+$/.test(b.box)) return json({ error: 'demande invalide' }, 400);
  const known = await env.DB.prepare('SELECT 1 FROM csm_devices WHERE space = ? AND dev = ?').bind(space, b.dev).first();
  if (!known) return json({ error: 'machine inconnue de cet espace' }, 404);
  void audit(env, ctx, req, 'compte', 'accès web demandé', { space, dev: b.dev });
  return hub.fetch('https://hub/webreq', { method: 'PUT', body: JSON.stringify({ dev: b.dev, box: b.box }) });
}

// 3.99.2 : POST /web-access/<w>/code { envelope } (la machine dépose sa clé chiffrée par le code) ;
// POST /web-access/<w>/open (page Mon compte, authentifiée par le code) → { ticket, dev, envelope } sans mot de passe
async function webAccessCode(req, env, space, w, what, ctx) {
  if (req.method !== 'POST' || !env.HUB) return json({ error: 'method not allowed' }, 405);
  const row = await env.DB.prepare('SELECT space, dev, gen FROM csm_web WHERE w = ?').bind(w).first();
  if (!row || row.space !== space) return json({ error: 'lien inconnu' }, 404);
  const hub = env.HUB.get(env.HUB.idFromName(space));
  if (what === 'code') {
    const b = (await jsonBody(req)).b || {};
    if (typeof b.envelope !== 'string' || b.envelope.length < 40 || b.envelope.length > 200 || !/^[A-Za-z0-9+/=]+$/.test(b.envelope)) return json({ error: 'enveloppe invalide' }, 400);
    return hub.fetch(`https://hub/webcode?w=${w}`, { method: 'PUT', body: b.envelope });
  }
  const { envelope } = await (await hub.fetch(`https://hub/webcode?w=${w}`)).json();
  if (!envelope) return json({ error: 'machine à mettre à jour : ouvre avec le mot de passe' }, 409);
  const t = await (await hub.fetch(`https://hub/ticket?dev=${row.dev}&gen=${row.gen}&w=${w}`)).json();
  if (!t.ticket) return json({ error: t.error }, 429);
  void audit(env, ctx, req, 'compte', 'pilotage web ouvert depuis Mon compte', { space, dev: row.dev });
  return json({ ticket: t.ticket, dev: row.dev, envelope });
}

async function webAccess(req, env, space, w) {
  if (req.method === 'DELETE') {
    if (!w) return json({ error: 'lien manquant' }, 400);
    await revokeWeb(env, space, w);
    return json({ ok: true });
  }
  if (req.method !== 'PUT') return json({ error: 'method not allowed' }, 405);
  const { b } = await jsonBody(req);
  if (!b) return json({ error: 'bad json' }, 400);
  if (!WID.test(b?.w || '') || !DEV.test(b?.dev || '') || !HEX64.test(b?.verifier || '') || !Number.isInteger(b?.iter) || b.iter < 100000
    || typeof b.salt !== 'string' || b.salt.length > 64 || typeof b.envelope !== 'string' || b.envelope.length > 256) return json({ error: 'accès invalide' }, 400);
  const cur = await env.DB.prepare('SELECT space, gen FROM csm_web WHERE w = ?').bind(b.w).first();
  const gone = await env.DB.prepare('SELECT space FROM csm_revoked WHERE h = ?').bind('web:' + b.w).first();
  if ((cur && cur.space !== space) || (gone && gone.space !== space)) return json({ error: 'lien déjà pris' }, 409);
  const gen = (cur?.gen || 0) + 1;
  await env.DB.prepare(`INSERT INTO csm_web (w, space, dev, salt, iter, verifier, envelope, fails, failAt, gen, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
    ON CONFLICT(w) DO UPDATE SET dev = excluded.dev, salt = excluded.salt, iter = excluded.iter, verifier = excluded.verifier, envelope = excluded.envelope, fails = 0, failAt = 0, gen = excluded.gen, updatedAt = excluded.updatedAt WHERE csm_web.space = excluded.space`)
    .bind(b.w, space, b.dev, b.salt, b.iter, b.verifier, b.envelope, gen, Date.now()).run();
  if (env.HUB) await env.HUB.get(env.HUB.idFromName(space)).fetch(`https://hub/webgen?dev=${b.dev}&gen=${gen}`);
  return json({ ok: true, gen });
}

// lien d'un espace bloqué, ou d'une machine coupée, à effacer ou effacée : ni ticket ni relais
async function webStop(env, { space, dev }) {
  const d = await env.DB.prepare('SELECT EXISTS (SELECT 1 FROM csm_device_blocks WHERE space = ?1 AND dev = ?2) OR EXISTS (SELECT 1 FROM csm_wipes WHERE space = ?1 AND dev = ?2) AS x').bind(space, dev).first();
  return await blockedStop(env, space) || (d.x ? json({ error: 'accès de cette machine coupé' }, 403) : null);
}

// Routes publiques de l'accès web : paramètres du mot de passe, déverrouillage (essais limités), relais.
async function webPublic(req, env, url) {
  const w = url.searchParams.get('w') || '';
  if (url.pathname === '/web/info' || url.pathname === '/web/unlock' || url.pathname === '/web/relay') {
    if (!WID.test(w) && url.pathname !== '/web/unlock') return json({ error: 'lien invalide' }, 404);
  }
  if (url.pathname === '/web/info') {
    const row = await env.DB.prepare('SELECT salt, iter FROM csm_web WHERE w = ?').bind(w).first();
    return row ? json({ salt: row.salt, iter: row.iter }) : json({ error: 'lien inconnu' }, 404);
  }
  if (url.pathname === '/web/unlock') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    const { b } = await jsonBody(req);
    if (!b) return json({ error: 'bad json' }, 400);
    if (!WID.test(b?.w || '') || !HEX64.test(b?.proof || '')) return json({ error: 'requête invalide' }, 400);
    const at = await env.DB.prepare('SELECT space, dev FROM csm_web WHERE w = ?').bind(b.w).first();
    if (!at) return json({ error: 'lien inconnu' }, 404);
    const stop = await webStop(env, at);
    if (stop) return stop;
    // par adresse d'abord : les échecs d'un inconnu qui a le lien ne bloquent pas la personne à qui il sert ; la borne du
    // lien, plus haute, tient face à plusieurs adresses
    const tryKey = `web:${b.w}:${await sha256('csm-ip:' + ipOf(req))}`;
    if (await count(env, tryKey, WEB_WINDOW) > WEB_TRIES) return json({ error: 'trop d’essais, réessaie dans une heure' }, 429);
    // essai compté AVANT la vérification, en une seule écriture (des requêtes en parallèle ne passent pas entre deux)
    const now = Date.now();
    const row = await env.DB.prepare(`UPDATE csm_web SET fails = CASE WHEN failAt > ?1 THEN fails + 1 ELSE 1 END, failAt = CASE WHEN failAt > ?1 THEN failAt ELSE ?2 END
      WHERE w = ?3 RETURNING fails, verifier, envelope, space, dev, gen`).bind(now - WEB_WINDOW, now, b.w).first();
    if (!row) return json({ error: 'lien inconnu' }, 404);
    if (row.fails > WEB_TRIES_ALL) return json({ error: 'trop d’essais, réessaie dans une heure' }, 429);
    if (!sameString(await sha256Hex(b.proof), row.verifier)) return json({ error: 'mot de passe incorrect' }, 403);
    await env.DB.batch([env.DB.prepare('UPDATE csm_web SET fails = 0, failAt = 0 WHERE w = ?').bind(b.w), env.DB.prepare('DELETE FROM csm_rate WHERE k = ?').bind(tryKey)]);
    const t = await (await env.HUB.get(env.HUB.idFromName(row.space)).fetch(`https://hub/ticket?dev=${row.dev}&gen=${row.gen}&w=${b.w}`)).json();
    if (!t.ticket) return json({ error: t.error }, 429);
    return json({ envelope: row.envelope, ticket: t.ticket, dev: row.dev });
  }
  if (url.pathname === '/web/relay') {
    const row = await env.DB.prepare('SELECT space, dev, gen FROM csm_web WHERE w = ?').bind(w).first();
    if (!row) return json({ error: 'lien inconnu' }, 404);
    const stop = await webStop(env, row);
    if (stop) return stop;
    const q = new URLSearchParams({ w, gen: String(row.gen), role: 'pilot', to: row.dev, c: url.searchParams.get('c') || '', ticket: url.searchParams.get('ticket') || '' });
    return env.HUB.get(env.HUB.idFromName(row.space)).fetch(new Request('https://hub/relay?' + q, req));
  }
  return json({ error: 'not found' }, 404);
}
// Page du chargeur web : scripts en ligne (l'interface de la machine pilotée y est assemblée), connexions vers ce
// seul serveur, aucun cadre chargé par adresse (celui de la machine pilotée est donné par srcdoc, avec sa propre politique, plus
// stricte : web/loader.html), aucun envoi de formulaire. Ce cadre hérite de cette politique : ni image ni style du serveur.
function webPage(body, type, url) {
  const csp = `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'self' wss://${url.host} ws://${url.host}; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(body, { headers: { 'content-type': type, 'cache-control': 'no-store', 'content-security-policy': csp, 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cross-origin-opener-policy': 'same-origin' } });
}
// SHA-256 d'une preuve donnée en hexadécimal (octets, comme côté app : public/remote-crypto.js sha)
async function sha256Hex(h) {
  const bytes = new Uint8Array(h.match(/../g).map(x => Number.parseInt(x, 16)));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// salons : 'close' (espace supprimé), 'move' (changement de code : ils suivent l'espace next), sinon laissés (changement de
// code d'une ancienne version, qui ne dit pas vers où)
async function clearSpace(env, space, { keepAccess = false, ctx, salons = '', next = '', keepRight = false, suite = '', heir = '' } = {}) {
  if (!keepAccess && salons === 'close') {
    await eachSalon(env, space, 'admin-close');
    await env.DB.batch([
      env.DB.prepare(`INSERT OR REPLACE INTO csm_salon_meta (id, k, v) SELECT id, 'closed', ?2 FROM csm_salons WHERE space = ?1`).bind(space, String(Date.now())),
      env.DB.prepare('DELETE FROM csm_salons WHERE space = ?').bind(space),
    ]);
  }
  if (salons === 'move') await env.DB.prepare('UPDATE csm_salons SET space = ?2 WHERE space = ?1 AND EXISTS (SELECT 1 FROM csm_spaces WHERE space = ?2)').bind(space, next).run();
  // changement de code : les codes de secours suivent le compte (heir : nouvel espace, successeur prouvé par la route)
  if (heir) await env.DB.batch([env.DB.prepare('INSERT INTO csm_rescue_old (space, h, at, until) SELECT ?2, h, at, until FROM csm_rescue_old WHERE space = ?1 ON CONFLICT(space, h) DO NOTHING').bind(space, heir),
    env.DB.prepare('INSERT INTO csm_rescue (space, h, at) SELECT ?2, h, at FROM csm_rescue WHERE space = ?1 ON CONFLICT(space) DO NOTHING').bind(space, heir)]).catch(noRescue);
  if (!keepAccess) await env.DB.batch(['csm_rescue', 'csm_rescue_old'].map(n => env.DB.prepare(`DELETE FROM ${n} WHERE space = ?`).bind(space))).catch(noRescue);
  // copie Google Drive (ADV-8) : jeton lu, lignes effacées, puis corbeille et révocation au mieux, sans les attendre
  // (ADV-4 : ctx.waitUntil si disponible, sinon lancées et avalées ; jamais d'erreur Google)
  try {
    const { done } = await gdriveForget(env, space, { trash: true });
    const p = Promise.resolve(done).catch(() => { });
    if (ctx?.waitUntil) ctx.waitUntil(p);
  } catch { }
  // tous les morceaux de l'espace (y compris ceux qu'aucune ligne ne référence), puis toutes les lignes
  await store(env).clear(space);
  // mémoire IA comprise (src/memory-purge.js) : option, jetons, applications connectées, compteurs, puis fiches du service
  const now = Date.now(), web = 'SELECT \'web:\' || w, space, ?2 FROM csm_web WHERE space = ?1';
  await dropSpaceRows(env, space, ['csm_parts', 'csm_transcripts', 'csm_sessions', 'csm_usage', 'csm_usage_rows', 'csm_web', 'csm_invites', 'csm_browser_sessions', ...(keepAccess ? [] : ['csm_device_keys', 'csm_auth', 'csm_spaces', ...ACCOUNT_TABLES])], [
    ...(env.HUB ? [env.DB.prepare('DELETE FROM csm_kv WHERE owner = ?').bind(env.HUB.idFromName(space).toString())] : []),
    ...(salons === 'close' ? [env.DB.prepare(`INSERT OR IGNORE INTO csm_revoked (h, space, at) ${web}`).bind(space, now)] : []),
    // toutes les clés de l'espace, dans la même transaction que leur retrait : un code retiré ne se réinscrit jamais
    ...(keepAccess ? [] : [
      ...accountGone(env, space, keepRight, suite),
      env.DB.prepare('INSERT OR IGNORE INTO csm_revoked (h, space, at) SELECT auth, space, ?2 FROM csm_auth WHERE space = ?1').bind(space, now),
      env.DB.prepare('INSERT OR IGNORE INTO csm_revoked (h, space, at) VALUES (?1, ?1, ?2)').bind(space, now),
    ]),
  ]);
  await cutSockets(env, space);
}

// place prise hors des morceaux : lignes, et fichiers en transit de ses salons
async function extraBytes(env, space) {
  const r = await env.DB.prepare(`SELECT COALESCE((SELECT bytes FROM csm_usage_rows WHERE space = ?1), 0) AS rows, ${EXTRA} AS x`).bind(space).first();
  return { rows: r.rows, files: r.x - r.rows };
}

async function currentRev(env, space) {
  const row = await env.DB.prepare('SELECT COALESCE(MAX(rev), 0) AS rev FROM csm_sessions WHERE space = ?').bind(space).first();
  return row.rev;
}

// comptes à durée arrivés à leur fin : administrateur prévenu, connexions fermées ; rien n'est jamais effacé
async function endAccess(env) { try { for (const sp of await accessSweep(env)) await cutSockets(env, sp); } catch (e) { console.error('fin d’accès :', e.message); } }

// téléphone du propriétaire : propositions prêtes et tests en échec (src/approve.js), une fois chacun ; mémoire : le journal
const NEWS = 'annonce de proposition';
async function announce(env, ctx) {
  if (!approveReady(env)) return;
  const known = async key => !!await env.DB.prepare('SELECT 1 AS x FROM csm_audit WHERE action = ? AND detail = ?').bind(NEWS, key).first();
  for (const { key, text } of await news(env, known)) {
    if (await known(key)) continue;
    await audit(env, ctx, null, 'serveur', NEWS, { detail: key });
    await alert(env, ctx, text);
  }
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // métadonnées sur Turso si TURSO_URL est défini (src/turso.js), sinon D1 ; _url : hôte servi (copie Google Drive,
    // adresses de test en local seulement, SEC-3)
    env = { ...withDb(env), _url: url };
    if (url.pathname === '/health') return json({ ok: true });
    if (url.pathname === '/spaces') return req.method === 'POST' ? createSpace(req, env, ctx) : json({ error: 'method not allowed' }, 405);
    if (url.pathname === '/signup') return req.method === 'GET' ? signupInfo(env) : json({ error: 'method not allowed' }, 405); // mode d'inscription (3.129)
    if (url.pathname === '/spaces/link') return json({ error: 'mets à jour l’application (3.8 ou plus récent)' }, 410);
    if (url.pathname === '/web' || url.pathname === '/web/') return webPage(LOADER, 'text/html; charset=utf-8', url);
    if (url.pathname === '/web/remote-crypto.js') return webPage(REMOTE_CRYPTO, 'text/javascript; charset=utf-8', url);
    if (url.pathname.startsWith('/web/')) return webPublic(req, env, url);
    // abonnements payés chez Creem (src/billing.js) : événements signés, page de retour ; 404 sans CREEM_*
    if (url.pathname === '/billing/creem' || url.pathname === '/merci') return billingRoutes(req, env, url, ctx);
    // copie Google Drive (src/gdrive-routes.js) : retour de Google avant le contrôle d'accès (cookie et état à usage
    // unique, pas de clé) ; sans GDRIVE_* configurés, 404 partout. _url : hôte servi (adresses de test en local seulement)
    if (url.pathname === '/gdrive/callback') return gdriveCallback(req, { ...env, _url: url }, url, ctx);
    if (url.pathname === '/account/gdrive/connect' && !gdriveEnabled(env)) return json({ error: 'not found' }, 404);
    // mémoire IA lisible par le serveur (src/memory-routes.js) : sans MEMORY_URL ni MEMORY_SECRET, 404 avant tout
    // contrôle d'accès (Cloudflare, serveurs sans la fonction)
    const mem = /^\/memory(\/.*)?$/.test(url.pathname);
    const memAcc = /^\/account\/memory(\/(tokens|revoke|search|recent|item|export|forget|title|notes|notes-put|docs-clear))?$/.test(url.pathname);
    if ((mem || memAcc) && !memoryEnabled(env)) {
      // fonction coupée après usage : un compte qui y a encore quelque chose peut le désactiver (revue sécurité de S-06, SEC-3)
      const left = url.pathname === '/account/memory' && await spaceOf(req, env);
      if (!left || !await memoryLeft(env, left)) return json({ error: 'not found' }, 404);
    }
    // jeton « lecture mémoire » d'une autre IA (S-05) : aiguillé avant la clé de synchro, vers les seules lectures de la
    // mémoire ; partout ailleurs il est inconnu (401). Dans l'adresse : refusé
    if (mem && tokenInUrl(url)) return json({ error: 'jeton refusé dans l’adresse : en-tête Authorization seulement' }, 400);
    if (url.pathname === '/memory/notes' || url.pathname.startsWith('/memory/notes/')) return notesRoutes(req, env, url); // fiches privées : sans l'option, ni le service mémoire
    if (mem && (memoryToken(req) || url.pathname === '/memory/mcp')) return memoryTokenRoutes(req, env, url, ctx);
    // connexion OAuth au MCP de la mémoire (S-07, src/oauth-routes.js) : ChatGPT, Claude.ai ; 404 sans la fonction
    if (oauthPath(url.pathname)) return oauthRoutes(req, env, url, ctx, { spaceOf });
    // backoffice d'administration (src/security.js)
    const adm = await adminRoutes(req, env, url, { clearSpace, spaceLimit, defaultLimit: spaceMax, ctx });
    // page Mon compte (3.94) : chaque utilisateur gère son espace avec son code de synchro (src/account-page.js)
    if (url.pathname === '/compte' || url.pathname === '/compte/') {
      return new Response(ACCOUNT_PAGE.replace('/*REMOTE_CRYPTO*/', () => REMOTE_CRYPTO), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-src ${framesOf(url.host)}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, 'cross-origin-opener-policy': 'same-origin' } }); // même politique que /web : l'onglet de pilotage ouvert d'ici garde le lien (clé remise sans mot de passe)
    }
    if (adm) return adm;
    // salons entre utilisateurs (src/salon.js) ; un espace bloqué n'en crée pas
    const openSpace = async (r, e) => { const sp = await spaceOf(r, e); return sp && !(await gate(r, e, sp, ctx)) ? sp : null; };
    if (url.pathname === '/salons' || url.pathname === '/invites' || url.pathname === '/salon' || url.pathname.startsWith('/salon/')) return salonRoutes(req, env, url, openSpace, sha256);
    // compte rendu d'une machine effacée, avec sa preuve seule (src/security.js)
    if (url.pathname === '/wipe/report') return wipeReport(req, env, ctx, spaceOf);
    // « rester connecté » de la page Mon compte (src/devices.js) : cookie pour relire ou oublier, clé d'accès pour créer
    if (url.pathname === '/account/session') {
      const sp = req.method === 'POST' ? await spaceOf(req, env) : '';
      return req.method === 'POST' && !sp ? json({ error: 'unauthorized' }, 401) : browserSession(req, env, sp);
    }
    const tx = url.pathname.match(/^\/transcripts(?:\/([^/]+)(?:\/([^/]+)\/([^/]+))?)?$/);
    const wa = url.pathname.match(/^\/web-access(?:\/([0-9a-f]{32})(?:\/(code|open))?)?$/);
    const wr = /^\/web-request(\/done)?$/.test(url.pathname);
    const wp = /^\/wipe(\/([0-9a-f]{12}|done|rescue))?$/.test(url.pathname);
    const acc = memAcc || url.pathname === '/account/admin' || url.pathname.startsWith('/account/admin/') || /^\/account(\/(block|device|device-approve|browsers-close|plan-code|wipe|wipe-card|web|device-name|forget|salons|salon-close|log|delete-space|gdrive\/connect|gdrive\/disconnect))?$/.test(url.pathname);
    if (!['/sessions', '/usage', '/space', '/live', '/relay', '/device'].includes(url.pathname) && !tx && !wa && !wr && !wp && !acc && !mem) return json({ error: 'not found' }, 404);
    const space = await spaceOf(req, env);
    if (!space) return await revokedRoute(req, env, url, ctx) || json({ error: 'unauthorized' }, 401);
    // machine à effacer (410), espace bloqué (403) ; machine vue notée (src/security.js)
    const stop = await gate(req, env, space, ctx);
    if (stop) return stop;
    if (url.pathname === '/device') return deviceKeyRoute(req, env, space, ctx);
    if (wp) return wipeRoutes(req, env, url, space, ctx);
    if (url.pathname === '/account/gdrive/disconnect') return gdriveDisconnect(req, { ...env, _url: url }, space, ctx);
    if (url.pathname === '/account/gdrive/connect') return gdriveConnect(req, { ...env, _url: url }, url, space, ctx);
    if (memAcc) return accountMemory(req, env, space, ctx, url);
    if (acc) return accountRoutes(req, env, url, space, ctx, { spaceLimit, usageParts, revokeWeb, clearSpace, memoryAccount, extraBytes });
    if (mem) return memoryRoutes(req, env, url, space);
    if (url.pathname === '/live') return env.HUB ? env.HUB.get(env.HUB.idFromName(space)).fetch(new Request('https://hub/live' + (whoIs(req).verified ? '?id=' + whoIs(req).dev : ''), req)) : json({ error: 'not found' }, 404);
    if (url.pathname === '/relay') {
      if (!env.HUB) return json({ error: 'not found' }, 404);
      // machine prouvée par sa clé : elle ne tient le rôle d'hôte que pour elle-même
      const me = whoIs(req), q = new URLSearchParams({ role: url.searchParams.get('role') || '', dev: url.searchParams.get('dev') || url.searchParams.get('to') || '', c: url.searchParams.get('c') || '', ...(me.verified ? { id: me.dev } : {}) });
      if (me.verified && q.get('role') === 'host' && q.get('dev') !== me.dev) return json({ error: 'machine différente' }, 403);
      return env.HUB.get(env.HUB.idFromName(space)).fetch(new Request('https://hub/relay?' + q, req));
    }
    if (wa) return wa[2] ? webAccessCode(req, env, space, wa[1], wa[2], ctx) : webAccess(req, env, space, wa[1]);
    if (wr) return webRequest(req, env, url, space, ctx);
    if (tx) return transcripts(req, env, space, tx.slice(1).filter(x => x !== undefined), ctx);
    if (url.pathname === '/usage') {
      if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
      const c = await env.DB.prepare(
        'SELECT (SELECT COUNT(*) FROM csm_sessions WHERE space = ?1 AND deleted = 0) AS sessions, (SELECT COUNT(*) FROM csm_transcripts WHERE space = ?1) AS transcripts',
      ).bind(space).first();
      const parts = await usageParts(env, space);
      return json({ bytes: await usedBytes(env, space), max: await spaceLimit(env, space), store: storeKind(env), sessions: c.sessions, transcripts: c.transcripts, parts, ...await extraBytes(env, space) });
    }
    if (url.pathname === '/space') {
      if (req.method !== 'DELETE') return json({ error: 'method not allowed' }, 405);
      if (await ownerAlone(req, env, space)) return json({ error: OWNER_KEEPS }, 403);
      // why : raison donnée par l'app (3.128) ; next : espace du nouveau code, où vont les salons
      const { b } = await jsonBody(req), why = b?.why === 'changement' ? 'changement de code' : b?.why === 'effacement' ? 'effacement demandé sur une machine' : 'demandé par une machine';
      // successeur prouvé : créé par ce compte-ci (POST /spaces avec l'ancienne clé, src/signup.js), demande d'une machine reconnue. Lu avant
      // removable, qui relie aussi, sur un serveur ouvert, un espace quelconque : un compte jetable y imposerait son code de secours. Encore vide :
      // jamais un compte en service, même si deux demandes se croisent
      const heir = b?.why !== 'effacement' && HEX64.test(b?.next || '') && whoIs(req).trusted && await env.DB.prepare(`SELECT 1 AS x FROM csm_accounts n WHERE n.space = ?2 AND n.trusted > 0 AND (n.prev = ?1 OR EXISTS (SELECT 1 FROM csm_accounts o WHERE o.space = ?1 AND o.next = ?2))
        AND NOT EXISTS (SELECT 1 FROM csm_devices WHERE space = ?2) AND NOT EXISTS (SELECT 1 FROM csm_device_keys WHERE space = ?2) AND NOT EXISTS (SELECT 1 FROM csm_sessions WHERE space = ?2)`).bind(space, b.next).first() ? b.next : '';
      // changement de code : rien n'est effacé si le nouvel espace n'existe plus (expiré, remplacé par un autre changement)
      if (b?.why !== 'effacement' && b?.next !== undefined && !(HEX64.test(b.next) && await removable(req, env, ctx, space, b.next, whoIs(req).trusted))) return json({ error: 'le nouvel espace n’existe plus : rien n’est effacé, recommence le changement de code', next: 'absent' }, 409);
      await audit(env, null, req, 'machine', `espace effacé (${why})`, { space, dev: devOf(req) });
      void alert(env, ctx, `espace ${space.slice(0, 12)}… effacé (${why})`, space);
      await clearSpace(env, space, { ctx, heir, keepRight: true, suite: b?.why !== 'effacement' && HEX64.test(b?.next || '') ? b.next : '', ...(b?.why === 'effacement' ? { salons: 'close' } : HEX64.test(b?.next || '') && (whoIs(req).verified || !whoIs(req).keyed) ? { salons: 'move', next: b.next } : {}) });
      return json({ ok: true });
    }

    if (req.method === 'GET') {
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const { results } = await env.DB.prepare(
        'SELECT uid, data, updatedAt, deleted, origin, rev FROM csm_sessions WHERE space = ? AND rev > ? ORDER BY rev LIMIT 1000',
      ).bind(space, since).all();
      // page pleine : le curseur s'arrête à la dernière ligne lue, la suite viendra au prochain appel
      const rev = results.length === 1000 ? results[results.length - 1].rev : await currentRev(env, space);
      const access = whoIs(req).access; // compte à durée : fin d'accès, annoncée dans l'app
      return json({ rev, items: results.map(r => ({ ...r, data: JSON.parse(r.data), deleted: !!r.deleted })), ...(access ? { access } : {}) });
    }

    if (req.method === 'POST') {
      const { b: body, big } = await jsonBody(req, SESSIONS_BODY);
      if (big) return json({ error: 'requête trop grosse' }, 413);
      if (!body) return json({ error: 'bad json' }, 400);
      let items = (Array.isArray(body.items) ? body.items.slice(0, 500) : []).filter(it => typeof it?.uid === 'string');
      // plafond : lignes en vigueur (les suppressions ont le leur), et place de l'espace
      const count = await env.DB.prepare('SELECT COALESCE(SUM(deleted = 0), 0) AS c, COALESCE(SUM(deleted = 1), 0) AS t FROM csm_sessions WHERE space = ?').bind(space).first();
      const grow = items.reduce((n, it) => n + (it.deleted ? 0 : JSON.stringify(it.data || {}).length + ROW_COST), 0), full = await room(env, space, grow), tombs = count.t + items.length > TOMBS_MAX;
      if (count.c + items.length > ROWS_MAX || full || tombs) {
        // au-delà : seules les mises à jour de lignes en vigueur et les suppressions passent
        const rows = (await env.DB.prepare('SELECT uid, deleted FROM csm_sessions WHERE space = ?').bind(space).all()).results;
        const known = new Set(rows.filter(r => !r.deleted).map(r => r.uid)), any = new Set(rows.map(r => r.uid));
        const fresh = new Set(items.filter(it => !it.deleted && !known.has(it.uid)).map(it => it.uid));
        if (fresh.size && (count.c + fresh.size > ROWS_MAX || full)) return json({ error: full && full !== 'space' ? NO_ROOM[full][0] : 'space full' }, full ? NO_ROOM[full][1] : 413);
        // suppression d'une ligne jamais vue : ignorée une fois leur nombre atteint
        if (tombs) items = items.filter(it => !it.deleted || any.has(it.uid));
      }
      const next = '(SELECT COALESCE(MAX(rev), 0) + 1 FROM csm_sessions WHERE space = ?1)';
      const cap = Date.now() + FUTURE_MS;
      const stmts = [], dels = []; // dels[i] : uid si la ligne i est une suppression
      for (const it of items) {
        if (typeof it?.uid !== 'string' || !/^[\w-]{6,64}$/.test(it.uid)) continue;
        const data = it.deleted ? '{}' : JSON.stringify(it.data || {}); // une suppression ne garde aucune donnée
        if (data.length > 20000) continue;
        if ((Number(it.updatedAt) || 0) > cap) continue; // date dans le futur : refusée (voir FUTURE_MS)
        stmts.push(env.DB.prepare(
          `INSERT INTO csm_sessions (space, uid, data, updatedAt, deleted, origin, rev) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ${next})
           ON CONFLICT(space, uid) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt, deleted = excluded.deleted,
             origin = excluded.origin, rev = ${next}
           WHERE excluded.updatedAt > csm_sessions.updatedAt OR csm_sessions.updatedAt > ?7`,
        ).bind(space, it.uid, data, Number(it.updatedAt) || 0, it.deleted ? 1 : 0, String(it.origin || '').slice(0, 80), cap));
        dels.push(it.deleted ? it.uid : null);
      }
      const out = stmts.length ? (await env.DB.batch(stmts)).slice(0, stmts.length) : [];
      // conversation d'une session supprimée : liste, morceaux et place occupée libérés — seulement si la
      // suppression a été appliquée (une suppression plus ancienne que la ligne en vigueur ne touche à rien)
      const gone = dels.filter((u, i) => u && out[i]?.meta?.changes);
      // en une seule fois pour toutes les sessions supprimées : le nombre de requêtes D1 par appel est limité
      // (bien plus bas sur l'offre gratuite), une machine peut en supprimer 500 d'un coup
      if (gone.length) {
        const list = JSON.stringify(gone);
        const parts = (await env.DB.prepare('SELECT space, uid, ver, n, size FROM csm_parts WHERE space = ?1 AND uid IN (SELECT value FROM json_each(?2))').bind(space, list).all()).results;
        await env.DB.prepare('DELETE FROM csm_transcripts WHERE space = ?1 AND uid IN (SELECT value FROM json_each(?2))').bind(space, list).run();
        await dropParts(env, parts);
      }
      const applied = out.filter(r => r.meta?.changes).length;
      if (applied) await rowsStmt(env, space).run();
      if (applied) notify(env, ctx, space, req);
      return json({ rev: await currentRev(env, space), applied });
    }
    return json({ error: 'method not allowed' }, 405);
  },

  // Ménage quotidien : conversations dont la session n'existe plus, morceaux jamais validés (envoi interrompu)
  // ou d'une version qui n'est plus celle en vigueur (plus d'une heure), suppressions de plus de 90 jours, puis
  // recalcul de la place occupée. Par lots (suppressions groupées) pour rester sous la limite d'appels d'une exécution.
  async scheduled(event, env, ctx) {
    env = withDb(env);
    // serveur auto-hébergé (VPS) : rattrapage de la copie Google Drive et des effacements de la mémoire IA, toutes les quelques minutes, sans les
    // limites d'un Worker Cloudflare (minuterie systemd → /__scheduled?cron=*/5+*+*+*+*) ; jamais déclenché sur Cloudflare
    if (event?.cron === '*/5 * * * *') {
      try { await retryPurges(env); } catch { } // effacements de la mémoire IA pas encore confirmés par le service
      await endAccess(env);
      await reconcile(env, ctx); // paiements dont l'événement s'est perdu (src/billing.js)
      await trimPlaces(env, ctx); // offre réduite : ordinateurs en trop, après trois jours
      await mailCodes(env, ctx); // codes d'accès pas encore partis par e-mail
      try { await announce(env, ctx); } catch (e) { console.error('annonces', e.message); } // GitHub muet : au passage suivant
      try { await mirrorCatchUp(env, { spaces: 10, calls: 200, subs: 400 }); } catch { }
      return;
    }
    await endAccess(env);
    await reconcile(env, ctx);
    await trimPlaces(env, ctx);
    await mailCodes(env, ctx); // sans la minuterie des 5 minutes : au moins une reprise ou une alerte par jour
    const hourAgo = Date.now() - 3600e3;
    // conversation sans ligne de session (cf- configuration, nm-, ob- et mem- mémoires, sec- coffre, fs- dossier partagé : jamais de session)
    await env.DB.prepare(
      `DELETE FROM csm_transcripts WHERE updatedAt < ?1 AND uid NOT LIKE 'cf-%' AND uid NOT LIKE 'nm-%' AND uid NOT LIKE 'ob-%' AND uid NOT LIKE 'sec-%' AND uid NOT LIKE 'mem-%' AND uid NOT LIKE 'fs-%'
         AND NOT EXISTS (SELECT 1 FROM csm_sessions s WHERE s.space = csm_transcripts.space AND s.uid = csm_transcripts.uid)`,
    ).bind(hourAgo).run();
    for (let round = 0; round < 10; round++) {
      const stale = (await env.DB.prepare(
        `SELECT space, uid, ver, n, size FROM csm_parts p WHERE p.at < ?1 AND (p.ok = 0
           OR NOT EXISTS (SELECT 1 FROM csm_transcripts t WHERE t.space = p.space AND t.uid = p.uid AND t.ver = p.ver)) LIMIT 1000`,
      ).bind(hourAgo).all()).results;
      await dropParts(env, stale);
      if (stale.length < 1000) break;
    }
    await env.DB.prepare('DELETE FROM csm_sessions WHERE deleted = 1 AND updatedAt < ?').bind(Date.now() - TOMBSTONE_DAYS * DAY).run();
    await env.DB.batch([
      env.DB.prepare('UPDATE csm_usage SET bytes = (SELECT COALESCE(SUM(size), 0) FROM csm_parts WHERE csm_parts.space = csm_usage.space)'),
      env.DB.prepare('INSERT INTO csm_usage (space, bytes) SELECT space, SUM(size) FROM csm_parts GROUP BY space ON CONFLICT(space) DO NOTHING'),
      env.DB.prepare('DELETE FROM csm_usage_rows'),
      env.DB.prepare(`INSERT INTO csm_usage_rows (space, bytes) SELECT space, SUM(LENGTH(data) + ${ROW_COST}) FROM csm_sessions GROUP BY space`),
      // tickets et compteurs périmés, navigateurs oubliés ; ordres d'effacement d'un espace supprimé : un an
      env.DB.prepare("DELETE FROM csm_kv WHERE substr(k, 1, 7) = 'ticket:' AND at < ?").bind(Date.now() - TICKET_MS),
      env.DB.prepare("DELETE FROM csm_rate WHERE at < ? AND k <> 'admin-totp'").bind(Date.now() - 2 * DAY),
      env.DB.prepare('DELETE FROM csm_browser_sessions WHERE exp < ?').bind(Date.now()),
      env.DB.prepare('DELETE FROM csm_wipes WHERE at < ? AND space IN (SELECT space FROM csm_revoked)').bind(Date.now() - 365 * DAY),
      env.DB.prepare('DELETE FROM csm_wipe_orders WHERE NOT EXISTS (SELECT 1 FROM csm_wipes w WHERE w.space = csm_wipe_orders.space AND w.dev = csm_wipe_orders.dev)'),
    ]);
    // connexions OAuth de la mémoire (S-07) : codes, connexions et applications périmés (aussi purgés à chaque écriture)
    try { await purgeOauth(env); } catch { }
    // mémoire IA (S-06) : effacements en attente repris, compteurs de débit périmés
    try { await retryPurges(env); } catch { }
    try { await purgeRates(env); } catch { }
    // en dernier : rattrapage de la copie Google Drive (3 espaces, 15 appels Google au plus), jamais bloquant
    try { await mirrorCatchUp(env); } catch { }
  },
};
