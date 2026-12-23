// Salons entre utilisateurs (3.90) : deux personnes, chacune avec son CSM et son propre espace, relient une session
// chacune ; leurs Claude s'écrivent sans copier-coller. Le salon est un Durable Object (un par salon) qui ne voit que
// des messages chiffrés de bout en bout par les apps (AES-256-GCM, clé tirée du code d'invitation, qui ne vient
// jamais ici) et l'empreinte de la clé d'accès du salon.
//
// POST /salons { auth }                  (Bearer clé d'un espace : seul un utilisateur de CSM en crée) -> { id }
// GET  /salon/live?id=&m=&after= (WebSocket, Bearer clé du salon) -> { t: 'msg', seq, at, m, d } : messages après
//      `after` (rattrapage de ce qui est arrivé hors connexion), puis en temps réel
// POST /salon/send?id=&m= { d }  (Bearer clé du salon) -> { seq }
// POST /salon/send?id=&m=&e=1 { d } -> { ok }  trame éphémère (activité) : relayée aux autres connectés, jamais stockée
//      ({ t: 'eph', at, m, d }), 4 Ko au plus, 1500 par heure (compteur en mémoire de l'objet)
// DELETE /salon?id=  (Bearer clé du salon) -> { ok }  ferme le salon pour tous (messages effacés)
// Backoffice (3.94, appels internes du Worker, jamais transmis depuis l'extérieur) : /stats (messages, dernier,
// connectés, fermé) et /admin-close (ferme le salon pour tous).
// Fichiers (3.97) : morceaux chiffrés par les apps (le serveur ne peut pas les lire), déposés par un membre et lus par
// l'autre, gardés 24 h au plus et effacés dès que le destinataire a fini (ou refuse).
// PUT /salon/file?id=&m=&f=&n=&k= (corps : un morceau, 1 Mo au plus) ; GET /salon/file?id=&m=&f=&n= ;
// DELETE /salon/file?id=&m=&f= . Limites : 100 Mo par fichier, 300 Mo en attente par salon.
// Limites : 500 messages gardés (30 jours), 48 Ko par message, 300 messages par heure et par salon, 8 connexions.

import { closedSql } from './signup.js';
import { withDb } from './turso.js';
import { store } from './store.js';
import { ipOf, jsonBody, count, room, NO_ROOM, totalMax, TOTAL, FILES_SHARE, filesOf, spaceLimit } from './limits.js';
import { readBody } from './read-body.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const SALON_ID = /^[0-9a-f]{32}$/;
export const MEMBER = /^[0-9a-f]{16}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const KEEP = 500, KEEP_MS = 30 * 86400e3, MSG_MAX = 128 * 1024, PER_HOUR = 300, SOCKETS = 8;
const EPH_MAX = 4096, EPH_PER_HOUR = 1500;
const CHUNK_MAX = 1024 * 1024 + 64, FILE_MAX = 100 * 1024 * 1024, FILES_MAX = 300 * 1024 * 1024, FILE_TTL = 24 * 3600e3; // fichiers (3.97)
const FILE_ID = /^[0-9a-f]{32}$/;
const PARTS_MAX = 2000;                          // morceaux en attente par salon
const SALONS_ACTIVE = 100, SALONS_PER_DAY = 30;  // salons ouverts et créations par espace

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 17/12 : messages, accès et liste des fichiers dans la base du Worker (Turso, ou D1), morceaux des fichiers dans le
// stockage des conversations (Backblaze B2…) : l'objet ne garde plus que les connexions en direct. Un salon créé
// avant garde ses données dans la base SQLite de l'objet : copiées au premier accès, puis effacées de l'objet.
// Le Worker transmet l'identifiant du salon (sid) à chaque appel : l'objet ne connaît pas son propre nom.
export class Salon {
  constructor(state, env) {
    this.state = state;
    this.env = withDb(env || {});
    this.sql = state.storage.sql;
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  get db() { return this.env.DB; }
  async meta(k) { return (await this.db.prepare('SELECT v FROM csm_salon_meta WHERE id = ? AND k = ?').bind(this.id, k).first())?.v; }
  fileKey(f, n) { return `salon-${this.id}/${f}/${n}`; }

  // données d'un salon d'avant le 17/12 (base SQLite de l'objet) : copiées une fois dans la base du Worker
  async migrate() {
    if (this.migrated) return;
    const has = t => this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t).toArray().length > 0;
    if (has('meta')) {
      const meta = this.sql.exec('SELECT k, v FROM meta').toArray();
      if (meta.length && !(await this.meta('auth'))) {
        const st = meta.map(r => this.db.prepare('INSERT OR IGNORE INTO csm_salon_meta (id, k, v) VALUES (?, ?, ?)').bind(this.id, r.k, r.v));
        if (has('msgs')) for (const r of this.sql.exec('SELECT seq, at, m, d FROM msgs').toArray()) st.push(this.db.prepare('INSERT OR IGNORE INTO csm_salon_msgs (id, seq, at, m, d) VALUES (?, ?, ?, ?, ?)').bind(this.id, r.seq, r.at, r.m, r.d));
        for (let i = 0; i < st.length; i += 50) await this.db.batch(st.slice(i, i + 50));
        if (has('files')) for (const r of this.sql.exec('SELECT f, n, m, at, size, d FROM files WHERE at > ?', Date.now() - FILE_TTL).toArray()) {
          await store(this.env).put(this.fileKey(r.f, r.n), r.d);
          await this.db.prepare('INSERT OR IGNORE INTO csm_salon_files (id, f, n, m, at, size) VALUES (?, ?, ?, ?, ?, ?)').bind(this.id, r.f, r.n, r.m, r.at, r.size).run();
        }
      }
      for (const t of ['files', 'msgs', 'meta']) if (has(t)) this.sql.exec(`DROP TABLE ${t}`);
    }
    this.migrated = true;
  }

  async fetch(req) {
    const url = new URL(req.url);
    this.id = url.searchParams.get('sid') || '';
    if (!SALON_ID.test(this.id)) return json({ error: 'salon invalide' }, 400);
    await this.migrate();
    if (url.pathname === '/create') {
      const { auth } = await req.json().catch(() => ({}));
      if (!HEX64.test(String(auth || ''))) return json({ error: 'auth invalide' }, 400);
      const ins = await this.db.prepare('INSERT OR IGNORE INTO csm_salon_meta (id, k, v) VALUES (?, ?, ?)').bind(this.id, 'auth', auth).run();
      if (!ins.meta?.changes) return json({ error: 'salon existant' }, 409);
      await this.db.prepare('INSERT OR IGNORE INTO csm_salon_meta (id, k, v) VALUES (?, ?, ?)').bind(this.id, 'at', String(Date.now())).run();
      return json({ ok: true });
    }
    if (url.pathname === '/stats') {
      const r = await this.db.prepare('SELECT COUNT(*) AS n, MAX(at) AS last FROM csm_salon_msgs WHERE id = ?').bind(this.id).first();
      return json({ messages: r?.n || 0, last: r?.last || null, sockets: this.state.getWebSockets().length, closed: !!(await this.meta('closed')), exists: !!(await this.meta('auth')) });
    }
    if (url.pathname === '/admin-close') return this.close();
    // espace créateur bloqué : connexions fermées, sans fermer le salon (les apps réessaient, 403 tant que dure le blocage)
    if (url.pathname === '/suspend') { for (const ws of this.state.getWebSockets()) try { ws.close(4403, 'salon suspendu'); } catch { } return json({ ok: true }); }
    // accès : empreinte de la clé du salon (calculée par le Worker, la clé ne reste pas)
    const auth = await this.meta('auth');
    if (!auth || (await this.meta('closed'))) return json({ error: 'salon inconnu ou fermé' }, 404);
    if (!sameString(url.searchParams.get('h') || '', auth)) return json({ error: 'unauthorized' }, 401);
    const m = url.searchParams.get('m') || '';
    if (url.pathname === '/close') return this.close();
    if (!MEMBER.test(m)) return json({ error: 'membre invalide' }, 400);
    if (url.pathname === '/send') return this.send(req, m);
    if (url.pathname === '/file') return this.file(req, url, m);
    if (url.pathname !== '/live') return json({ error: 'not found' }, 404);
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return json({ error: 'websocket attendu' }, 426);
    for (const old of this.state.getWebSockets('m:' + m)) try { old.close(4409, 'remplacé'); } catch { } // une connexion par membre
    if (this.state.getWebSockets().length >= SOCKETS) return json({ error: 'trop de connexions' }, 429);
    const [client, server] = Object.values(new WebSocketPair());
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    // rattrapage avant le direct : un message arrivé pendant la lecture attend sa fin (inOrder)
    await this.inOrder(async () => {
      this.state.acceptWebSocket(server, ['m:' + m]);
      for (let last = after; ;) {
        const { results } = await this.db.prepare('SELECT seq, at, m, d FROM csm_salon_msgs WHERE id = ? AND seq > ? ORDER BY seq LIMIT ?').bind(this.id, last, KEEP).all();
        if (!results.length) break;
        for (const r of results) {
          try { server.send(JSON.stringify({ t: 'msg', seq: r.seq, at: r.at, m: r.m, d: r.d })); } catch { }
          last = r.seq;
        }
      }
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  // fichiers expirés (plus de 24 h) : morceaux puis lignes
  async purgeFiles(cond, ...args) {
    const { results } = await this.db.prepare(`SELECT f, n FROM csm_salon_files WHERE id = ? AND ${cond} LIMIT ${PARTS_MAX}`).bind(this.id, ...args).all();
    if (!results.length) return;
    await store(this.env).del(results.map(r => this.fileKey(r.f, r.n)));
    await this.db.prepare('DELETE FROM csm_salon_files WHERE id = ?1 AND EXISTS (SELECT 1 FROM json_each(?2) j WHERE j.value = f || \'/\' || n)').bind(this.id, JSON.stringify(results.map(r => `${r.f}/${r.n}`))).run();
  }

  // fichiers chiffrés (3.97) : dépôt d'un morceau, lecture, effacement ; ménage des plus de 24 h à chaque dépôt et par alarme
  async file(req, url, m) {
    const f = url.searchParams.get('f') || '', now = Date.now();
    if (!FILE_ID.test(f)) return json({ error: 'fichier invalide' }, 400);
    if (req.method === 'DELETE') { await this.purgeFiles('f = ?', f); return json({ ok: true }); }
    const n = Number(url.searchParams.get('n'));
    if (!Number.isInteger(n) || n < 0 || n > 200) return json({ error: 'morceau invalide' }, 400);
    if (req.method === 'GET') {
      const row = await this.db.prepare('SELECT 1 AS x FROM csm_salon_files WHERE id = ? AND f = ? AND n = ? AND at >= ?').bind(this.id, f, n, now - FILE_TTL).first();
      const d = row ? await store(this.env).get(this.fileKey(f, n)) : null;
      return d ? new Response(d, { headers: { 'content-type': 'application/octet-stream' } }) : json({ error: 'fichier inconnu ou expiré' }, 404);
    }
    if (req.method !== 'PUT') return json({ error: 'method not allowed' }, 405);
    const body = await readBody(req, CHUNK_MAX);
    if (!body?.length) return json({ error: 'morceau trop gros' }, 413);
    await this.purgeFiles('at < ?', now - FILE_TTL);
    const owner = (await this.db.prepare('SELECT m FROM csm_salon_files WHERE id = ? AND f = ? LIMIT 1').bind(this.id, f).first())?.m;
    if (owner && owner !== m) return json({ error: 'fichier d’un autre membre' }, 403);
    const cur = await this.db.prepare('SELECT COALESCE(SUM(size), 0) AS t, COALESCE(SUM(CASE WHEN f = ? AND n <> ? THEN size ELSE 0 END), 0) AS mine, COALESCE(SUM(CASE WHEN f = ? AND n = ? THEN size ELSE 0 END), 0) AS same, COUNT(*) AS parts FROM csm_salon_files WHERE id = ?').bind(f, n, f, n, this.id).first();
    if (cur.mine + body.length > FILE_MAX) return json({ error: 'fichier trop gros (100 Mo au plus)' }, 413);
    if (cur.t - cur.same + body.length > FILES_MAX || (!cur.same && cur.parts >= PARTS_MAX)) return json({ error: 'trop de fichiers en attente dans ce salon (300 Mo)' }, 507);
    // comptés dans la place de l'espace qui a créé le salon, et dans celle du serveur (salon d'avant la 3.94 : serveur seul)
    const own = (await this.db.prepare('SELECT space FROM csm_salons WHERE id = ?').bind(this.id).first())?.space, more = body.length - cur.same;
    if (own && more > 0 && await filesOf(this.env, own) + more > await spaceLimit(this.env, own) * FILES_SHARE) return json({ error: 'trop de fichiers en attente dans les salons de leur créateur' }, 507);
    const why = own ? await room(this.env, own, more) : (await this.db.prepare(`SELECT ${TOTAL} AS t`).first()).t + more > totalMax(this.env) ? 'server' : '';
    if (why) return json({ error: why === 'space' ? 'place de synchro du créateur du salon pleine' : NO_ROOM[why][0] }, 507);
    await store(this.env).put(this.fileKey(f, n), body);
    await this.db.prepare('INSERT OR REPLACE INTO csm_salon_files (id, f, n, m, at, size) VALUES (?, ?, ?, ?, ?, ?)').bind(this.id, f, n, m, now, body.length).run();
    await this.state.storage.put('sid', this.id); // pour l'alarme, qui n'a pas d'adresse
    if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(now + FILE_TTL + 60e3);
    return json({ ok: true });
  }
  async alarm() {
    this.id = await this.state.storage.get('sid');
    if (!SALON_ID.test(this.id || '')) return;
    if (await this.meta('closed')) await this.purgeFiles('1 = 1'); // reste d'une fermeture interrompue
    else await this.purgeFiles('at < ?', Date.now() - FILE_TTL);
    const left = (await this.db.prepare('SELECT MIN(at) AS a FROM csm_salon_files WHERE id = ?').bind(this.id).first())?.a;
    if (left) await this.state.storage.setAlarm(left + FILE_TTL + 60e3);
  }

  // fermé d'abord (messages effacés, plus aucun accès), fichiers ensuite : leur nombre ne peut pas empêcher de fermer. Ce qui
  // resterait après un échec est repris par l'alarme
  async close() {
    await this.db.batch([
      this.db.prepare('DELETE FROM csm_salon_msgs WHERE id = ?').bind(this.id),
      this.db.prepare('INSERT OR REPLACE INTO csm_salon_meta (id, k, v) VALUES (?, ?, ?)').bind(this.id, 'closed', String(Date.now())),
    ]);
    for (const ws of this.state.getWebSockets()) try { ws.close(4410, 'salon fermé'); } catch { }
    try { await this.purgeFiles('1 = 1'); } catch (e) {
      console.error('salon : fichiers à effacer plus tard', e.message);
      await this.state.storage.put('sid', this.id); await this.state.storage.setAlarm(Date.now() + 60e3);
    }
    return json({ ok: true });
  }

  async send(req, m) {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    const { d } = await req.json().catch(() => ({}));
    if (typeof d !== 'string' || !d || d.length > MSG_MAX) return json({ error: 'message invalide ou trop long' }, 400);
    const now = Date.now();
    // trame éphémère (activité des sessions) : relayée aux connectés, jamais stockée, limite à part
    if (new URL(req.url).searchParams.get('e') === '1') {
      if (d.length > EPH_MAX) return json({ error: 'trame trop longue' }, 400);
      this.eph = (this.eph || []).filter(t => now - t < 3600e3);
      if (this.eph.length >= EPH_PER_HOUR) return json({ error: 'trop de mises à jour' }, 429);
      this.eph.push(now);
      const frame = JSON.stringify({ t: 'eph', at: now, m, d });
      for (const ws of this.state.getWebSockets()) if (!this.state.getTags(ws).includes('m:' + m)) try { ws.send(frame); } catch { }
      return json({ ok: true });
    }
    const recent = (await this.db.prepare('SELECT COUNT(*) AS n FROM csm_salon_msgs WHERE id = ? AND at > ?').bind(this.id, now - 3600e3).first()).n;
    if (recent >= PER_HOUR) return json({ error: `limite de ${PER_HOUR} messages par heure atteinte` }, 429);
    // numéro suivant calculé dans la même requête : deux envois simultanés ne prennent pas le même
    const seq = await this.inOrder(async () => {
      const row = await this.db.prepare('INSERT INTO csm_salon_msgs (id, seq, at, m, d) SELECT ?1, COALESCE(MAX(seq), 0) + 1, ?2, ?3, ?4 FROM csm_salon_msgs WHERE id = ?1 RETURNING seq').bind(this.id, now, m, d).first();
      const frame = JSON.stringify({ t: 'msg', seq: row.seq, at: now, m, d });
      for (const ws of this.state.getWebSockets()) try { ws.send(frame); } catch { }
      return row.seq;
    });
    // ménage : son échec ne doit pas faire croire que le message n'est pas parti
    await this.db.prepare('DELETE FROM csm_salon_msgs WHERE id = ? AND (seq <= ? OR at < ?)').bind(this.id, seq - KEEP, now - KEEP_MS).run().catch(e => console.error('salon : ménage', e.message));
    return json({ seq });
  }

  // numéros et diffusion dans le même ordre : un message diffusé avant un plus ancien le ferait ignorer par l'app
  inOrder(fn) {
    const before = this.tail || Promise.resolve(), run = before.then(fn);
    // base qui ne répond pas : la suite n'attend pas plus de 8 s (l'app redemande un numéro manquant)
    let timer; const late = before.then(() => new Promise(r => { timer = setTimeout(r, 8000); }));
    this.tail = Promise.race([run.catch(() => { }), late]).finally(() => clearTimeout(timer));
    return run;
  }

  webSocketMessage() { } // seul « ping » est attendu (réponse automatique)
  webSocketClose(ws) { try { ws.close(); } catch { } }
  webSocketError(ws) { try { ws.close(); } catch { } }
}

// Routes du Worker (index.js) : création par un utilisateur authentifié, puis accès par la clé du salon.
// Codes de contact courts (3.96, Collaboration) : « K7QM-4XPA » au lieu du long code « csm-ami:… ». L'app dépose
// l'invitation chiffrée avec une clé tirée du code (que le serveur ne voit jamais) sous l'empreinte du code ;
// celui qui saisit le code la récupère une fois. 24 h au plus, 20 codes actifs par espace, 30 essais manqués par
// heure et par adresse (un code de 8 caractères ne se devine pas sous cette limite).
// POST /invites { h, blob, ttl } (Bearer clé d'un espace) -> { ok } ; GET /invites?h= -> { blob } (puis effacé)
const INVITE_TTL = 24 * 3600e3, INVITES_PER_SPACE = 20, INVITE_MISSES = 30;
async function inviteRoutes(req, env, spaceOf) {
  const now = Date.now();
  if (req.method === 'POST') {
    const space = await spaceOf(req, env);
    if (!space) return json({ error: 'unauthorized' }, 401);
    const { h, blob, ttl } = (await jsonBody(req)).b || {};
    if (!HEX64.test(String(h || '')) || typeof blob !== 'string' || !/^[\w-]{40,4096}$/.test(blob)) return json({ error: 'invitation invalide' }, 400);
    await env.DB.prepare('DELETE FROM csm_invites WHERE exp < ?').bind(now).run();
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_invites WHERE space = ?').bind(space).first()).n;
    if (n >= INVITES_PER_SPACE) return json({ error: `${INVITES_PER_SPACE} codes en attente : attends qu'ils soient utilisés ou expirent` }, 429);
    const exp = now + Math.min(INVITE_TTL, Math.max(60e3, Number(ttl) || INVITE_TTL));
    await env.DB.prepare('INSERT OR REPLACE INTO csm_invites (h, space, blob, exp) VALUES (?, ?, ?, ?)').bind(h, space, blob, exp).run();
    return json({ ok: true, exp });
  }
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  const h = new URL(req.url).searchParams.get('h') || '', ip = ipOf(req);
  if (!HEX64.test(h)) return json({ error: 'code invalide' }, 400);
  await env.DB.prepare('DELETE FROM csm_invite_tries WHERE at < ?').bind(now - 3600e3).run();
  const tries = (await env.DB.prepare('SELECT COUNT(*) AS n FROM csm_invite_tries WHERE ip = ?').bind(ip).first()).n;
  if (tries >= INVITE_MISSES) return json({ error: 'trop d’essais : réessaie dans une heure' }, 429);
  // lu et effacé en une seule requête : un code ne sert qu'une fois, même à deux en même temps
  const row = await env.DB.prepare('DELETE FROM csm_invites WHERE h = ? AND exp >= ? AND space NOT IN (SELECT space FROM csm_blocked) RETURNING blob').bind(h, now).first();
  if (!row) {
    await env.DB.prepare('INSERT INTO csm_invite_tries (ip, at) VALUES (?, ?)').bind(ip, now).run();
    return json({ error: 'code inconnu, déjà utilisé ou expiré' }, 404);
  }
  return json({ blob: row.blob });
}

export async function salonRoutes(req, env, url, spaceOf, sha256) {
  if (url.pathname === '/invites') return inviteRoutes(req, env, spaceOf);
  if (!env.SALON) return json({ error: 'salons indisponibles sur ce serveur' }, 501);
  if (url.pathname === '/salons') {
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    const space = await spaceOf(req, env);
    if (!space) return json({ error: 'unauthorized' }, 401);
    const { auth } = (await jsonBody(req)).b || {};
    if (!HEX64.test(String(auth || ''))) return json({ error: 'auth invalide' }, 400);
    const open = (await env.DB.prepare("SELECT COUNT(*) AS n FROM csm_salons s WHERE s.space = ? AND NOT EXISTS (SELECT 1 FROM csm_salon_meta m WHERE m.id = s.id AND m.k = 'closed')").bind(space).first()).n;
    if (open >= SALONS_ACTIVE) return json({ error: `${SALONS_ACTIVE} salons ouverts au plus : fermes-en depuis la page Mon compte` }, 429);
    if (await count(env, 'salons:' + space, 24 * 3600e3) > SALONS_PER_DAY) return json({ error: 'trop de salons créés aujourd’hui, réessaie demain' }, 429);
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    const r = await env.SALON.get(env.SALON.idFromName(id)).fetch('https://salon/create?sid=' + id, { method: 'POST', body: JSON.stringify({ auth }) });
    if (!r.ok) return r;
    await env.DB.prepare('INSERT OR IGNORE INTO csm_salons (id, space, at) VALUES (?, ?, ?)').bind(id, space, Date.now()).run().catch(() => { }); // liste du backoffice
    return json({ id });
  }
  const id = url.searchParams.get('id') || '';
  if (!SALON_ID.test(id)) return json({ error: 'salon invalide' }, 400);
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (key.length < 32 || key.length > 128) return json({ error: 'unauthorized' }, 401);
  const h = await sha256(key);
  // clé et état vérifiés avant de lire un corps ; salon dont l'espace créateur est bloqué : suspendu, pas fermé
  const st = await env.DB.prepare(`SELECT (SELECT v FROM csm_salon_meta WHERE id = ?1 AND k = 'auth') AS auth, (SELECT v FROM csm_salon_meta WHERE id = ?1 AND k = 'closed') AS closed,
    EXISTS (SELECT 1 FROM csm_salons s JOIN csm_blocked b ON b.space = s.space WHERE s.id = ?1) OR EXISTS (SELECT 1 FROM csm_salons s WHERE s.id = ?1 AND ${closedSql(env, 's.space')}) AS blocked`).bind(id).first();
  if (st.closed) return json({ error: 'salon inconnu ou fermé' }, 404);
  if (st.auth && !sameString(h, st.auth)) return json({ error: 'unauthorized' }, 401); // sans auth : pas encore copié de l'objet, qui vérifie
  if (st.blocked) return json({ error: 'salon suspendu : l’espace de son créateur est bloqué ou fermé' }, 403);
  const q = new URLSearchParams({ sid: id, h, m: url.searchParams.get('m') || '', after: url.searchParams.get('after') || '0', e: url.searchParams.get('e') === '1' ? '1' : '0' });
  const stub = env.SALON.get(env.SALON.idFromName(id));
  if (url.pathname === '/salon' && req.method === 'DELETE') return stub.fetch('https://salon/close?' + q);
  if (url.pathname === '/salon/live') return stub.fetch(new Request('https://salon/live?' + q, req));
  if (url.pathname === '/salon/file') {
    // morceau lu ici (borné) puis transmis : même raison que /salon/send
    const fq = new URLSearchParams({ sid: id, h: q.get('h'), m: q.get('m'), f: url.searchParams.get('f') || '', n: url.searchParams.get('n') || '0' });
    if (req.method === 'PUT') {
      const body = await readBody(req, CHUNK_MAX);
      if (!body) return json({ error: 'morceau trop gros' }, 413);
      return stub.fetch('https://salon/file?' + fq, { method: 'PUT', body });
    }
    return stub.fetch('https://salon/file?' + fq, { method: req.method });
  }
  if (url.pathname === '/salon/send') {
    // corps lu ici (borné) puis transmis en entier : en flux, un refus de l'objet (clé, salon fermé) sans le lire
    // laissait le flux ouvert et faisait tomber la requête (« Can't read from request stream after response »)
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    const body = await readBody(req, 2 * MSG_MAX);
    if (!body) return json({ error: 'message invalide ou trop long' }, 400);
    return stub.fetch('https://salon/send?' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  }
  return json({ error: 'not found' }, 404);
}
