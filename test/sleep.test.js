'use strict';
// Veille et pénurie de mémoire (22/12 : chutes en boucle sous Windows, mémoire engagée épuisée, 20 sessions
// Remote Control relancées d'un coup après chaque chute).
const test = require('node:test');
const assert = require('node:assert');
const sleepMod = require('../lib/sleep');

function withEnv(vars, fn) {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  return Promise.resolve().then(fn).finally(() => { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } });
}

function fakeCtx(settings) {
  const ctx = {
    sessions: new Map(), persist() { }, broadcast() { }, publicView: s => s, route() { }, json() { }, on() { },
    getSettings: () => settings, appendNote() { }, killSession() { }, restartSession: async () => { },
  };
  sleepMod(ctx);
  return ctx;
}

test('pénurie : mémoire engagée presque pleine détectée même avec de la RAM libre', () => withEnv({ CSM_SLEEP_PRESSURE: undefined, CSM_SLEEP_COMMIT: String(30e9) + '/' + String(32.4e9) }, async () => {
  assert.equal(await sleepMod.underPressure(), true, '30 Go engagés sur 32,4 : pénurie');
}));

test('pénurie : mémoire engagée raisonnable, pas de pénurie (sauf RAM libre sous 10 %)', () => withEnv({ CSM_SLEEP_PRESSURE: undefined, CSM_SLEEP_COMMIT: String(10e9) + '/' + String(32.4e9) }, async () => {
  const os = require('os');
  assert.equal(await sleepMod.underPressure(), os.freemem() / os.totalmem() < 0.1);
}));

test('redémarrage : une session Remote Control (remoteAll) repart en veille au lieu d’être relancée', () => {
  const ctx = fakeCtx({ sleepMinutes: 30, remoteAll: true });
  const sessions = Array.from({ length: 20 }, (_, i) => ({ id: 's' + i, name: 'S' + i, remote: true }));
  const slept = sessions.filter(s => ctx.sleepOnRestore(s));
  assert.equal(slept.length, 20, 'les 20 sessions au repos restent en veille');
  const keep = { id: 'n', name: 'N', remote: true, noSleep: true };
  assert.equal(ctx.sleepOnRestore(keep), false, '« ne jamais mettre en veille » : relancée');
});

test('redémarrage : relance différée tant que la mémoire manque, abandonnée au bout du délai', () => withEnv({ CSM_SLEEP_PRESSURE: '1' }, async () => {
  const ctx = fakeCtx({ sleepMinutes: 30 });
  const t = Date.now();
  assert.equal(await ctx.memoryRoom(300), false);
  assert.ok(Date.now() - t >= 250, 'a attendu');
  process.env.CSM_SLEEP_PRESSURE = '0';
  assert.equal(await ctx.memoryRoom(300), true, 'mémoire disponible : relance aussitôt');
}));
