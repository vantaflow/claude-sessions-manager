# Task 6 — binding controller additions (production wiring of earlier tasks)

Real interfaces from Tasks 1-5 (read the files; do not change their contracts unless stated):
- lib/party/store.js createStore(dir)
- lib/party/adapters.js: claudeArgs({ model, guardSettings }), vibeArgs({ promptFile, cwd, model, timeLimitS, maxTurns, outputDir }), run({ ai, bin, args, cwd, timeoutMs, env, promptFile }) — promptFile REQUIRED for Claude (sent on stdin); resolveBin(ai, { claudePath }) → { cmd, preArgs } | null; minimalEnv().
- lib/party/prompt.js buildPrompt(...)
- lib/party/guard.js: allowedPath, within, guardSettings(root, dataDir, runner), prepareVibeDir(root, destDir, opts); lib/party/guard-hook.js; lib/noderunner.js (node runner used by guardSettings).
- lib/party/engine.js createEngine({ store, runAgent, now, quotaBlocked, onEvent, prepare }) with start/say/pause/resume/stop/moreRound/removeAgent/restore/abortAll/get/settled.

lib/party.js must implement:
1. `prepare(debate)`: prepareVibeDir(debate.cwd, DATA/party/<id>/files) (ok:false → { ok:false, error: 'dossier trop gros' / 'introuvable' }); then guardSettings(<files dir realpathSync.native>, DATA/party/<id>, runner) (throws on bad characters → { ok:false, error: clear French message }); then a SMOKE TEST of the hook: run the hook command written in the settings file with a fake PreToolUse JSON {"tool_name":"Read","tool_input":{"file_path":"<a path outside the folder>"}} on stdin (timeout 10 s) — it MUST print a deny decision, otherwise { ok:false, error: 'garde de lecture inopérante' }. Keep the files dir + settings path in a per-debate map for runAgent. Both Claude AND Vibe run with cwd = the filtered copy (realpathSync.native form).
2. `runAgent(agent, prompt, debate)`: write the prompt to DATA/party/<id>/prompts/<n>.txt; resolveBin (Claude: { claudePath: ctx.claudePath }; Vibe: CSM_PARTY_VIBE override or default); null → { ok:false, error:'absent' } without spawning; build args (claudeArgs with guardSettings; vibeArgs with outputDir DATA/party/<id>/vibe-out/<n>, timeLimitS = partyCallTimeoutS - 10); run(...) with timeoutMs = partyCallTimeoutS*1000 ALWAYS, env = minimalEnv(), promptFile. Track in-flight child calls so server shutdown can stop them: on ctx shutdown/exit call engine.abortAll() (the run() timeouts kill the children; additionally pass an AbortSignal if run supports one — if not, do not add it, just abortAll).
3. Glob patterns starting with `~` must be denied by lib/party/guard-hook.js (one line + test in test/party.test.js).
4. Test overrides: CSM_PARTY_CLAUDE / CSM_PARTY_VIBE already supported by adapters.resolveBin — set them in test/server.test.js ENV to the fake CLI (test/fake-party-cli.js) so no real CLI is ever called by tests. The hook smoke test must also work in tests (the fake Claude does not use the hook, but prepare still runs the real hook command — fine, it is node + guard-hook.js).
5. engine.restore() at module load (debates 'running' → 'paused').
