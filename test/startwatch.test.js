'use strict';
// Statut « démarrage » figé quand le hook SessionStart est perdu (22/12, PC à court de mémoire).
const test = require('node:test');
const assert = require('node:assert');
const startwatch = require('../lib/startwatch');

const FOOTER = '\x1b[2K❯ \r\n\x1b[35m⏵⏵ bypass permissions on\x1b[39m \x1b[90m(shift+tab to cycle)\x1b[39m';
function setup() {
  const handlers = {}, started = [];
  const ctx = {
    sessions: new Map(), on: (e, f) => { handlers[e] = f; }, emit: (e, s, d) => started.push([e, s.id, d.source]),
    setStatus: (s, status) => { s.status = status; },
  };
  startwatch(ctx);
  return { ctx, handlers, started };
}
const session = more => ({ id: 'a', pty: {}, status: 'starting', spawnAt: Date.now() - 120e3, spawnPos: 0, buf: '', ...more });

test('hook de démarrage perdu : invite affichée, la session devient prête', () => {
  const { ctx, started } = setup(), s = session({ buf: FOOTER });
  assert.equal(ctx.startLostCheck(s), true);
  assert.equal(s.status, 'idle');
  assert.deepEqual(started, [['start', 'a', 'resume']], 'file d’attente et premier prompt repartent');
});

test('lancement récent : on attend le hook', () => {
  const { ctx } = setup(), s = session({ buf: FOOTER, spawnAt: Date.now() - 5e3 });
  assert.equal(ctx.startLostCheck(s), false);
  assert.equal(s.status, 'starting');
});

test('question de lancement ou invite de l’ancien terminal : toujours en démarrage', () => {
  const { ctx } = setup();
  assert.equal(ctx.startLostCheck(session({ buf: 'Do you trust this folder?\r\n❯ 1. Yes, proceed\r\n  2. No, exit' })), false);
  assert.equal(ctx.startLostCheck(session({ buf: FOOTER + '\r\nreprise…', spawnPos: FOOTER.length })), false);
  assert.equal(ctx.startLostCheck(session({ buf: FOOTER + '\r\nreprise…', spawnPos: FOOTER.length + 500, bufCut: 500 })), false, 'terminal raccourci');
});

test('barre d’état reçue depuis le lancement : prête', () => {
  const { ctx, handlers } = setup(), s = session();
  handlers.quota(s);
  assert.equal(ctx.startLostCheck(s), true);
});
