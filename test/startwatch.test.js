'use strict';
// Statut « démarrage » figé quand le hook SessionStart est perdu (22/12, PC à court de mémoire).
const test = require('node:test');
const assert = require('node:assert');
const startwatch = require('../lib/startwatch');

const FOOTER = '\x1b[2K❯ \r\n\x1b[35m⏵⏵ bypass permissions on\x1b[39m \x1b[90m(shift+tab to cycle)\x1b[39m';
function setup() {
  const handlers = {}, started = [];
  const call = (e, ...a) => { for (const f of handlers[e] || []) f(...a); };
  const ctx = {
    sessions: new Map(), on: (e, f) => { (handlers[e] ||= []).push(f); }, emit: (e, s, d) => { started.push([e, s.id, d.source]); call(e, s, d); },
    setStatus: (s, status) => { s.status = status; },
  };
  startwatch(ctx);
  return { ctx, call, started };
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

test('invite de l’ancien terminal : toujours en démarrage', () => {
  const { ctx } = setup();
  assert.equal(ctx.startLostCheck(session({ buf: FOOTER + '\r\nreprise…', spawnPos: FOOTER.length })), false);
  assert.equal(ctx.startLostCheck(session({ buf: FOOTER + '\r\nreprise…', spawnPos: FOOTER.length + 500, bufCut: 500 })), false, 'terminal raccourci');
});

const QUESTION = 'Settings Error\r\n❯ 1. Fix with Claude\r\n  2. Exit\r\n\x1b[90menter\x1b[1Cto\x1b[1Cconfirm · esc to cancel\x1b[39m';
test('question de Claude au lancement : « attend une réponse », puis prête après la réponse même sans hook', () => {
  const { ctx, started } = setup(), s = session({ buf: QUESTION, spawnAt: Date.now() - 20e3 });
  assert.equal(ctx.startLostCheck(s), true);
  assert.equal(s.status, 'attention');
  assert.equal(ctx.startLostCheck(s), false, 'signalée une seule fois');
  s.buf += FOOTER;
  assert.equal(ctx.startLostCheck(s, s.spawnAt + 120e3), true);
  assert.equal(s.status, 'idle');
  assert.equal(started.length, 1);
});

test('après les hooks, une demande d’autorisation reste « attend une réponse »', () => {
  const { ctx, call } = setup(), s = session({ buf: QUESTION });
  ctx.startLostCheck(s);
  call('start', s, {}); s.status = 'attention'; s.buf += FOOTER;
  assert.equal(ctx.startLostCheck(s), false);
  assert.equal(s.status, 'attention');
});

test('barre d’état reçue depuis le lancement : prête', () => {
  const { ctx, call } = setup(), s = session();
  call('quota', s);
  assert.equal(ctx.startLostCheck(s), true);
});
