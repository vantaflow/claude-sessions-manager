// Rattrapage d'un salon : un message envoyé pendant la lecture des anciens ne doit ni les devancer (l'app ignorerait les
// numéros plus petits), ni se perdre
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import './worker-node.mjs';
import { memoryDb } from './helpers-db.mjs';

test('salon : message envoyé pendant le rattrapage, reçu après les anciens, une seule fois', async () => {
  const { Salon } = await import('../src/salon.js');
  const db = memoryDb(), id = 'a'.repeat(32), auth = crypto.randomBytes(32).toString('hex'), got = [], socks = [];
  const state = { storage: { sql: { exec: () => ({ toArray: () => [] }) } }, setWebSocketAutoResponse() { }, getWebSockets: t => (t ? [] : socks), acceptWebSocket: ws => socks.push(ws), getTags: () => [] };
  globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = { send: x => got.push(JSON.parse(x)), close() { } }; } };
  const R = globalThis.Response; // Node refuse le statut 101
  globalThis.Response = class extends R { constructor(b, o) { super(b, o?.status === 101 ? { status: 200 } : o); } };
  try {
    const env = { DB: db }, salon = new Salon(state, env);
    const call = (p, o = {}) => salon.fetch(new Request(`https://salon${p}${p.includes('?') ? '&' : '?'}sid=${id}&h=${auth}`, o));
    const send = d => call('/send?m=0123456789abcdef', { method: 'POST', body: JSON.stringify({ d }) });
    assert.equal((await call('/create', { method: 'POST', body: JSON.stringify({ auth }) })).status, 200);
    await send('un'); await send('deux');
    // la première lecture du rattrapage est lente : « trois » arrive entre-temps
    const D = salon.db, prepare = D.prepare; let slow = true, late;
    D.prepare = q => {
      const st = prepare.call(D, q); if (!slow || !/SELECT seq, at, m, d/.test(q)) return st;
      slow = false;
      return { bind: (...a) => ({ all: async () => { const r = await st.bind(...a).all(); late = send('trois'); await new Promise(z => setTimeout(z, 20)); return r; } }) };
    };
    const live = new Request(`https://salon/live?m=fedcba9876543210&after=0&sid=${id}&h=${auth}`); live.headers.set('upgrade', 'websocket');
    await salon.fetch(live); await late;
    await send('quatre');
    assert.deepEqual(got.map(x => x.d), ['un', 'deux', 'trois', 'quatre']);
    assert.deepEqual(got.map(x => x.seq), [1, 2, 3, 4]);
    // deux envois croisés, base lente pour le premier : diffusés dans l'ordre des numéros
    let first = true;
    D.prepare = q => {
      const st = prepare.call(D, q); if (!first || !/^(INSERT INTO|DELETE FROM) csm_salon_msgs/.test(q)) return st;
      if (/^DELETE/.test(q)) first = false;
      const wait = fn => async () => { const r = await fn(); await new Promise(z => setTimeout(z, 30)); return r; };
      return { bind: (...a) => { const b = st.bind(...a); return { first: wait(() => b.first()), run: wait(() => b.run()) }; } };
    };
    await Promise.all([send('cinq'), send('six')]);
    assert.deepEqual(got.slice(4).map(x => x.seq), [5, 6]);
  } finally { globalThis.Response = R; delete globalThis.WebSocketPair; }
});
