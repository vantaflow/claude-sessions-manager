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
// Limites : 500 messages gardés (30 jours), 48 Ko par message, 300 messages par heure et par salon, 8 connexions.

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const SALON_ID = /^[0-9a-f]{32}$/;
export const MEMBER = /^[0-9a-f]{16}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const KEEP = 500, KEEP_MS = 30 * 86400e3, MSG_MAX = 48 * 1024, PER_HOUR = 300, SOCKETS = 8;
const EPH_MAX = 4096, EPH_PER_HOUR = 1500; // activité des sessions : petites trames non stockées

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export class Salon {
  constructor(state) {
    this.state = state;
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS msgs (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, m TEXT NOT NULL, d TEXT NOT NULL)');
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  meta(k) { return this.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]?.v; }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/create') {
      const { auth } = await req.json().catch(() => ({}));
      if (!HEX64.test(String(auth || ''))) return json({ error: 'auth invalide' }, 400);
      if (this.meta('auth')) return json({ error: 'salon existant' }, 409);
      this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?), (?, ?)', 'auth', auth, 'at', String(Date.now()));
      return json({ ok: true });
    }
    if (url.pathname === '/stats') {
      const r = this.sql.exec('SELECT COUNT(*) AS n, MAX(at) AS last FROM msgs').toArray()[0];
      return json({ messages: r.n, last: r.last || null, sockets: this.state.getWebSockets().length, closed: !!this.meta('closed'), exists: !!this.meta('auth') });
    }
    if (url.pathname === '/admin-close') return this.close();
    // accès : empreinte de la clé du salon (calculée par le Worker, la clé ne reste pas)
    const auth = this.meta('auth');
    if (!auth || this.meta('closed')) return json({ error: 'salon inconnu ou fermé' }, 404);
    if (!sameString(url.searchParams.get('h') || '', auth)) return json({ error: 'unauthorized' }, 401);
    const m = url.searchParams.get('m') || '';
    if (url.pathname === '/close') return this.close();
    if (!MEMBER.test(m)) return json({ error: 'membre invalide' }, 400);
    if (url.pathname === '/send') return this.send(req, m);
    if (url.pathname !== '/live') return json({ error: 'not found' }, 404);
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return json({ error: 'websocket attendu' }, 426);
    for (const old of this.state.getWebSockets('m:' + m)) try { old.close(4409, 'remplacé'); } catch { } // une connexion par membre
    if (this.state.getWebSockets().length >= SOCKETS) return json({ error: 'trop de connexions' }, 429);
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, ['m:' + m]);
    const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
    for (const r of this.sql.exec('SELECT seq, at, m, d FROM msgs WHERE seq > ? ORDER BY seq LIMIT ?', after, KEEP).toArray()) {
      try { server.send(JSON.stringify({ t: 'msg', ...r })); } catch { }
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  close() {
    this.sql.exec('DELETE FROM msgs');
    this.sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', 'closed', String(Date.now()));
    for (const ws of this.state.getWebSockets()) try { ws.close(4410, 'salon fermé'); } catch { }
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
    const recent = this.sql.exec('SELECT COUNT(*) AS n FROM msgs WHERE at > ?', now - 3600e3).toArray()[0].n;
    if (recent >= PER_HOUR) return json({ error: `limite de ${PER_HOUR} messages par heure atteinte` }, 429);
    const seq = this.sql.exec('INSERT INTO msgs (at, m, d) VALUES (?, ?, ?) RETURNING seq', now, m, d).toArray()[0].seq;
    this.sql.exec('DELETE FROM msgs WHERE seq <= ? OR at < ?', seq - KEEP, now - KEEP_MS);
    const frame = JSON.stringify({ t: 'msg', seq, at: now, m, d });
    for (const ws of this.state.getWebSockets()) try { ws.send(frame); } catch { }
    return json({ seq });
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
const ipOf = req => { const ip = req.headers.get('cf-connecting-ip') || ''; return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') + '::/64' : ip; };
async function inviteRoutes(req, env, spaceOf) {
  const now = Date.now();
  if (req.method === 'POST') {
    const space = await spaceOf(req, env);
    if (!space) return json({ error: 'unauthorized' }, 401);
    const { h, blob, ttl } = await req.json().catch(() => ({}));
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
  const row = await env.DB.prepare('DELETE FROM csm_invites WHERE h = ? AND exp >= ? RETURNING blob').bind(h, now).first();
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
    const { auth } = await req.json().catch(() => ({}));
    if (!HEX64.test(String(auth || ''))) return json({ error: 'auth invalide' }, 400);
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    const r = await env.SALON.get(env.SALON.idFromName(id)).fetch('https://salon/create', { method: 'POST', body: JSON.stringify({ auth }) });
    if (!r.ok) return r;
    await env.DB.prepare('INSERT OR IGNORE INTO csm_salons (id, space, at) VALUES (?, ?, ?)').bind(id, space, Date.now()).run().catch(() => { }); // liste du backoffice
    return json({ id });
  }
  const id = url.searchParams.get('id') || '';
  if (!SALON_ID.test(id)) return json({ error: 'salon invalide' }, 400);
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (key.length < 32 || key.length > 128) return json({ error: 'unauthorized' }, 401);
  const q = new URLSearchParams({ h: await sha256(key), m: url.searchParams.get('m') || '', after: url.searchParams.get('after') || '0', e: url.searchParams.get('e') === '1' ? '1' : '0' });
  const stub = env.SALON.get(env.SALON.idFromName(id));
  if (url.pathname === '/salon' && req.method === 'DELETE') return stub.fetch('https://salon/close?' + q);
  if (url.pathname === '/salon/live') return stub.fetch(new Request('https://salon/live?' + q, req));
  if (url.pathname === '/salon/send') {
    // corps lu ici (borné) puis transmis en entier : en flux, un refus de l'objet (clé, salon fermé) sans le lire
    // laissait le flux ouvert et faisait tomber la requête (« Can't read from request stream after response »)
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (Number(req.headers.get('content-length')) > 2 * MSG_MAX) return json({ error: 'message invalide ou trop long' }, 400);
    const body = await req.text();
    if (body.length > 2 * MSG_MAX) return json({ error: 'message invalide ou trop long' }, 400);
    return stub.fetch('https://salon/send?' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  }
  return json({ error: 'not found' }, 404);
}
