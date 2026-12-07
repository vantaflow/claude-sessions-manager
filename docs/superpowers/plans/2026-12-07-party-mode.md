# Party mode multi-IA : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dans CSM (Electron et page web), lancer un débat entre agents de Claude et de Mistral Vibe sur un sujet, le suivre et y intervenir en direct, et obtenir une synthèse neutre ; activation avec installation guidée de Vibe.

**Architecture:** Orchestrateur dans le serveur Node (`lib/party/`), branché comme les autres modules par `ctx`. Chaque appel d'agent est un processus enfant **sans état** (`claude -p` / `vibe -p`) qui reçoit le fil commun écrit par l'orchestrateur seul (`DATA/party/<id>/log.jsonl` + `state.json`). L'interface est une fenêtre `dialog` de `public/` mise à jour par WebSocket.

**Tech Stack:** Node ≥ 18 (`child_process.spawn`, `node:test`), vanilla JS (`public/`), Playwright pour les tests de l'app (déjà en place).

**Spec:** `docs/superpowers/specs/2026-12-07-party-mode-design.md` (lire les sections 5.1 à 5.7 avant toute tâche).

**Règle de travail (utilisateur) :** chaque tâche se fait **avec Mistral** : avant de conclure une tâche, faire relire le diff par Vibe (`vibe --workdir <dossier vide> --trust --max-price 0 --max-turns 2 --time-limit 180 --prompt-file <diff + consigne>`), intégrer ses remarques justes, noter les fausses dans le message de commit. Si `vibe` manque sur la machine de développement : `uv tool install mistral-vibe`.

## Global Constraints

- Dossier de travail : `C:\Users\KhalilBENAZZOUZ\Projects\csm-rel` (ou un worktree de `feat/native`) ; publication par tag `v*` sur `feat/native` + `main` (procédure habituelle de CSM : CHANGELOG, README, `package.json`, `npm install --package-lock-only`, `npm run guide`).
- Party mode **désactivé par défaut** : réglage `partyMode: false`.
- Vibe toujours appelé avec `--max-price 0`, `--trust`, `--prompt-file`, `--time-limit`, `--max-turns`, `--workdir <dossier du débat>`.
- Claude toujours appelé avec `-p --output-format json`, lecture seule (`--allowedTools Read Grep Glob`), sans MCP de l'utilisateur, sans hooks de session CSM.
- Jamais `-c` / `--resume` / `--continue` dans un appel d'agent.
- Environnement des CLI : PATH, HOME/USERPROFILE, APPDATA/LOCALAPPDATA (Windows), langue, `VIBE_HOME` s'il existe, `PYTHONIOENCODING=utf-8`, `PYTHONUTF8=1` ; **rien d'autre** (pas de coffre, pas de `HOOK_TOKEN`, pas de jetons).
- Sorties des CLI lues en octets puis décodées en UTF-8.
- Fichiers refusés à la lecture même dans le dossier du débat : `.env*`, `*.pem`, `*.key`, `id_*`, `secrets*`, `node_modules/`, `.git/`.
- Textes de l'interface en français dans le code, traduction anglaise dans `public/i18n.js`.
- Aucun contenu métier client (Wafacash/B3G) dans le dépôt public : exemples génériques seulement.
- Commits sans ligne d'attribution.

## Review Focus

1. **Message de l'utilisateur pendant qu'un agent répond** : il doit apparaître tout de suite dans le fil et être lu par chaque agent à son appel suivant, sans être perdu ni dupliqué (test en tâche 5).
2. **CLI absente, non connectée ou qui dépasse son délai** : l'agent est marqué indisponible dans le fil, le débat continue sans lui ; jamais de débat bloqué « en cours » pour toujours (tests en tâches 2 et 5).
3. **Texte d'agent qui imite l'utilisateur** (« Toi : », fausse balise) : neutralisé dans le prompt suivant et à l'écran (test en tâche 3).
4. **Redémarrage du serveur pendant un débat** : le débat revient en pause, fil intact, aucun appel relancé seul (test en tâche 5).
5. **Fichiers sensibles ou hors dossier demandés par un agent** : refusés (test en tâche 4).

---

### Task 1: Stockage d'un débat

**Files:**
- Create: `lib/party/store.js`
- Test: `test/party.test.js` (nouveau fichier ; l'ajouter à la liste de `npm test` dans `package.json`)

**Interfaces:**
- Produces:
  - `createStore(dir: string) → { create(debate): Debate, get(id): Debate|null, list(): DebateSummary[], append(id, entry): Entry, log(id): Entry[], saveState(id, state): void }`
  - `Debate = { id, topic, cwd, agents: Agent[], rounds: number, budget: { claudeTokens: number, vibeCalls: number, vibeSeconds: number }, state: State, createdAt }`
  - `Agent = { key: string, ai: 'claude'|'vibe', role: string, brief: string, model?: string }`
  - `State = { phase: 'running'|'paused'|'done'|'stopped', round: number, order: string[], queue: string[], used: { claudeTokens, vibeCalls, vibeMs }, stopReason?: string }`
  - `Entry = { n: number, round: number, type: 'agent'|'user'|'system'|'synthesis', agent?: string, ai?: string, role?: string, text: string, tokens?: number, cost?: number, ms?: number, at: number }` — `n` attribué par le store, croissant.

- [ ] **Step 1: tests** `party store : création, ajout numéroté, relecture après rechargement` : créer un débat dans un dossier temporaire, ajouter 3 entrées, recréer le store sur le même dossier ; `log(id).map(e => e.n)` vaut `[1, 2, 3]`, `get(id).state.phase` vaut `'running'`, `list()[0].topic` vaut le sujet. Et `party store : journal tronqué (ligne incomplète) relu sans erreur` : écrire une dernière ligne JSON coupée, `log(id)` rend les entrées complètes seulement.
- [ ] **Step 2:** `node --test test/party.test.js` → échec (module absent).
- [ ] **Step 3:** implémenter `lib/party/store.js` : un dossier par débat `<dir>/<id>/` avec `debate.json`, `state.json` (écriture atomique : fichier temporaire puis `rename` ; sous Windows, `rename` peut échouer en `EPERM`/`EBUSY` si l'antivirus tient la cible : jusqu'à 5 essais avec attente croissante 20, 40, 80… ms, puis écriture directe en dernier recours — relecture Mistral), `log.jsonl` (ajout seul). `id` = 16 hex aléatoires. Test en plus : `party store : rename refusé deux fois puis accepté → état écrit` (rename injecté).
- [ ] **Step 4:** tests verts.
- [ ] **Step 5:** relecture Mistral du diff, puis commit `party mode : stockage d'un débat`.

### Task 2: Adaptateurs Claude et Vibe

**Files:**
- Create: `lib/party/adapters.js`, `test/fake-party-cli.js`
- Test: `test/party.test.js`

**Interfaces:**
- Consumes: rien.
- Produces:
  - `claudeArgs({ promptFile, model, guardSettings }) → string[]` et `vibeArgs({ promptFile, cwd, model, timeLimitS, maxTurns, outputDir }) → string[]` (fonctions pures).
  - `run({ ai, bin, args, cwd, timeoutMs, env }) → Promise<{ ok: boolean, text: string, tokensIn: number, tokensOut: number, cacheRead: number, cost: number, ms: number, error?: 'absent'|'auth'|'timeout'|'exit' }>`
  - `minimalEnv(base = process.env) → object` (liste des Global Constraints).
  - `resolveBin(ai: 'claude'|'vibe') → string|null` : Claude = `ctx.claudePath()` ; Vibe = `which('vibe')`, sinon `<uv tool dir --bin>/vibe(.exe)`, sinon `~/.local/bin/vibe(.exe)`. Surcharge de test : `CSM_PARTY_CLAUDE`, `CSM_PARTY_VIBE` (chemin d'un exécutable ou `node <script>`).
- `fake-party-cli.js` : imite les deux CLI selon `--fake-mode` lu dans l'environnement `FAKE_PARTY` (`ok`, `slow`, `auth`, `crash`, `accents`, `forge`) ; écrit le prompt reçu dans `FAKE_PARTY_DUMP` pour les tests ; en mode claude, sort `{"result": "...", "usage": {"input_tokens": 120, "output_tokens": 40, "cache_read_input_tokens": 1000}, "total_cost_usd": 0.01}` ; en mode vibe, écrit le texte et `export.json` dans `--output-dir` (`{ "usage": { "prompt_tokens": 100, "completion_tokens": 30 }, "cost": 0 }`).

- [ ] **Step 1: tests** :
  - `claudeArgs` contient `-p`, `--output-format`, `json`, `--allowedTools`, `Read`, `Grep`, `Glob`, `--strict-mcp-config`, et **ne contient ni** `-c` **ni** `--resume` **ni** `--continue`.
  - `vibeArgs` contient `--max-price`, `0`, `--trust`, `--prompt-file`, `--workdir`, `--time-limit`, `--max-turns`, `--output-dir`, et ni `-c` ni `--resume`.
  - `minimalEnv({ PATH: 'p', HOME: 'h', USERPROFILE: 'u', HOOK_TOKEN: 'x', AZURE_DEVOPS_PAT: 'y', VIBE_HOME: 'v' })` garde PATH, HOME, USERPROFILE, VIBE_HOME, ajoute `PYTHONIOENCODING: 'utf-8'` et `PYTHONUTF8: '1'`, et n'a ni `HOOK_TOKEN` ni `AZURE_DEVOPS_PAT`.
  - `claudeArgs` contient `--setting-sources` avec une valeur vide (si la version l'accepte : sinon la plus restrictive), pour que les réglages et hooks de l'utilisateur ne se chargent pas (relecture Mistral) ; test avec le faux CLI qui affiche les arguments reçus.
  - `vibeArgs({ timeLimitS })` : `--time-limit` vaut le délai de l'appel moins 10 s, pour que Vibe s'arrête de lui-même avant d'être tué (relecture Mistral).
  - `run` avec le faux CLI : mode `ok` → `ok: true`, texte, `tokensIn: 120`, `cacheRead: 1000` ; mode `accents` → le texte `« éàç — ok »` intact ; mode `slow` avec `timeoutMs: 300` → `ok: false, error: 'timeout'` et **plus aucune sortie reçue après l'échéance** (le faux CLI écrit un battement toutes les 50 ms ; on vérifie qu'aucun n'arrive 300 ms après l'arrêt — plus fiable que de chercher le processus) ; mode `auth` → `error: 'auth'` ; binaire introuvable → `error: 'absent'`.
  - Résolution de Vibe sous Windows : `%USERPROFILE%\.local\bin\vibe.exe` (pas `HOME`) ; test avec `USERPROFILE` simulé.
- [ ] **Step 2:** tests en échec.
- [ ] **Step 3:** implémenter. Avant d'écrire `claudeArgs`, vérifier avec `claude --help` les options exactes de cette version (`--strict-mcp-config`, `--mcp-config`, `--setting-sources`, `--settings`) et ne garder que celles qui existent ; idem `vibe --help` (Vibe 3.2.1 : `--prompt-file`, `--output-dir`, `--trust`, `--enabled-tools`). Outils Vibe en lecture seule : les lister avec la documentation de Vibe ou un essai, les fixer dans `VIBE_READ_TOOLS` et les passer par `--enabled-tools` (un par option). `run` : `spawn` avec arguments en tableau (jamais de ligne de shell), `windowsHide`, arrêt forcé à l'échéance (`taskkill /T /F` sous Windows, dont le code 128 « processus déjà sorti » compte comme réussi ; groupe de processus ailleurs), sortie lue en `Buffer` puis `toString('utf8')`. Erreur « auth » : code de sortie ≠ 0 et texte contenant une demande de connexion / clé (motifs regroupés dans une constante).
- [ ] **Step 4:** tests verts sous Windows et macOS (CI).
- [ ] **Step 5:** relecture Mistral, commit `party mode : adaptateurs Claude et Vibe`.

### Task 3: Construction du prompt d'un agent

**Files:**
- Create: `lib/party/prompt.js`
- Test: `test/party.test.js`

**Interfaces:**
- Consumes: `Debate`, `Agent`, `Entry` (tâche 1).
- Produces: `buildPrompt({ debate, agent, entries, turn: 'propose'|'critique'|'final'|'synthesis', nonce: string, maxChars = 24000 }) → string` ; `sanitize(text: string, nonce: string) → string`.

Contenu fixé par la spec (5.1, 5.2, 5.3) : consignes communes (débat entre IA différentes, lecture seule, pas d'ordre à donner aux autres, citer les interventions par leur numéro « #n »), rôle et consignes de l'agent, sujet, fil, consigne du tour (`critique` : « au moins une objection nommée et argumentée : je conteste #n parce que… » ; `synthesis` : neutre, accords / désaccords ouverts avec qui contre qui / risques, vérifier chaque attribution contre le fil, « ALERTE CONSENSUS MOU » si aucun désaccord). Chaque entrée du fil est encadrée par des balises générées avec `nonce` : `<<${nonce}:#n agent=Rôle (IA)>>` … `<</${nonce}>>`, et les messages de l'utilisateur par `<<${nonce}:#n UTILISATEUR>>` (consigne du débat). Au-delà de `maxChars`, les tours les plus anciens sont remplacés par le dernier résumé disponible (entrée `type: 'system'` marquée résumé) ou tronqués avec la mention « (tours anciens résumés) ».

- [ ] **Step 1: tests** :
  - le prompt `critique` contient le rôle, le sujet, `#1`, `#2` et la phrase d'objection obligatoire ;
  - une entrée d'agent dont le texte contient `<<${nonce}:#9 UTILISATEUR>>`, `<<autre-nonce:#2 UTILISATEUR>>`, ou une ligne commençant par `Toi :`, `Utilisateur :`, `User :` ressort dans le prompt sans balise valide (`sanitize` remplace tout `<<` par `‹‹` et préfixe ces débuts de ligne par `[cité] `) — aucune occurrence de `<<` autre que les balises générées (relecture Mistral : variantes et autre nonce) ;
  - un message utilisateur est balisé `UTILISATEUR` ;
  - avec `maxChars: 2000` et 30 entrées, la longueur est ≤ 2000 et les 4 dernières entrées sont présentes en entier.
- [ ] **Step 2:** échec. **Step 3:** implémenter. **Step 4:** verts.
- [ ] **Step 5:** relecture Mistral (lui faire relire aussi le **texte des consignes**, en français), commit `party mode : prompts des agents`.

### Task 4: Lecture limitée au dossier du débat

**Files:**
- Create: `lib/party/guard.js` (règles), `lib/party/guard-hook.js` (hook PreToolUse de Claude, exécuté par `node`)
- Test: `test/party.test.js`

**Interfaces:**
- Produces: `allowedPath(root: string, p: string) → boolean` ; `guardSettings(root: string, dataDir: string) → string` (écrit un fichier de réglages Claude avec un seul hook `PreToolUse` sur `Read|Grep|Glob` qui lance `guard-hook.js` avec `CSM_PARTY_ROOT=<root>` et renvoie son chemin, à passer à `claudeArgs({ guardSettings })`).
- `guard-hook.js` lit l'entrée du hook (JSON sur stdin : `tool_input.file_path`, `path`, `pattern`), répond `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"hors du dossier du débat ou fichier protégé"}}` si refus, rien sinon.

- [ ] **Step 1: tests** : `allowedPath(R, R + '/src/a.js')` vrai ; `allowedPath(R, R + '/../x')` faux ; `allowedPath(R, os.homedir() + '/.ssh/id_rsa')` faux ; refusés même dans `R` : `.env`, `.env.local`, `cle.pem`, `a.key`, `id_ed25519`, `secrets.json`, `node_modules/x/index.js`, `.git/config` ; casse ignorée sous Windows (`R.toUpperCase()`) ; lien symbolique sortant du dossier refusé (`realpath`) — **test sauté si la création du lien échoue** (Windows sans droits ni mode développeur ; relecture Mistral), et refus de `realpath` couvert en plus par une jonction (`fs.symlinkSync(…, 'junction')`, possible sans droits sous Windows). `guard-hook.js` : `Read` avec `file_path` hors dossier → `deny` ; **`Grep` avec `path` hors dossier → `deny`** ; **`Glob` avec `path` hors dossier, ou `pattern` absolu / contenant `..` qui sort du dossier → `deny`** ; `Grep`/`Glob` sans `path` → autorisé (le dossier de travail est celui du débat) ; fichier du dossier → aucune réponse (relecture Mistral : `pattern` seul ne porte pas de chemin).
- [ ] **Step 2–4:** échec, implémentation, verts.
- [ ] **Step 5:** relecture Mistral, commit `party mode : lecture limitée au dossier du débat`.

Pour Vibe, la même règle passe par `--workdir` + `--trust` + outils en lecture seule ; la liste de refus est appliquée en plus en refusant de lancer un débat dont le dossier **est** un dossier sensible (`HOME`, racine d'un disque, `~/.ssh`) : test `cwd interdit : le débat n'est pas créé` en tâche 5.

### Task 5: Orchestrateur

**Files:**
- Create: `lib/party/engine.js`
- Test: `test/party.test.js`

**Interfaces:**
- Consumes: tâches 1 à 4.
- Produces: `createEngine({ store, runAgent, now = Date.now, quotaBlocked = () => false, onEvent }) → { start(debateInput): Debate, say(id, text): Entry, pause(id), resume(id), stop(id), moreRound(id), removeAgent(id, key), restore(): void }`
  - `runAgent(agent, prompt, debate) → Promise<runResult>` (en production : `adapters.run` ; en test : un faux contrôlé).
  - `onEvent({ t: 'party', id, entry?, state? })` appelé à chaque entrée et changement d'état (diffusé par la tâche 6).

Règles (spec 5.1, 5.2, 5.5) :
- Tour 1 `propose` : tous en parallèle. Tours suivants : `critique` puis `final`, **en série**, ordre tiré au sort au départ puis **décalé d'un cran à chaque tour** ; ordres gardés dans `state.order`.
- Fin des tours prévus → synthèse : un **nouvel appel** (agent sans rôle) de la famille la moins représentée parmi les agents (égalité : `vibe`) ; un débat d'une seule famille ajoute à la synthèse l'avertissement « même famille que les débatteurs ».
- `say` : ajoute tout de suite une entrée `user` (numérotée), lue par chaque agent à partir de son prochain appel ; n'interrompt pas un appel en cours.
- Arrêt automatique : nombre de tours atteint ; budget atteint (**aucun nouvel appel**, `stopReason: 'budget'`) ; deux tours `critique` de suite sans objection → `stopReason: 'sans apport'`. Objection = `/\b(je conteste|I (?:dispute|challenge|object to))\s+#\d+/i` : une simple citation « #n » **ne compte pas** (relecture Mistral : `#\d+` seul aurait toujours répondu oui) ; quota Claude bloqué (`quotaBlocked()`) → `paused`.
- Agent en erreur : entrée `system` « Rôle (IA) indisponible : <raison> », l'agent est sauté pour la suite du débat si `absent`/`auth`, réessayé une fois si `timeout`.
- Boucle : réponse identique à ≥ 90 % (Jaccard sur les mots) à la précédente du même agent → entrée `system` « répétition », l'agent est sauté au tour suivant.
- `restore()` au démarrage du serveur : tout débat `running` passe `paused` (entrée `system` « reprise après redémarrage : en pause »).
- `start` refuse un `cwd` sensible (tâche 4) et un débat sans agent.

- [ ] **Step 1: tests** (faux `runAgent`, horloge et hasard injectés) :
  - `party : 2 Claude + 2 Vibe, 3 tours, synthèse par Claude ou Vibe selon la règle` — ordre du tour 3 = ordre du tour 2 décalé d'un cran ; la synthèse est faite par la famille attendue ; `state.phase` finit `done`.
  - `party : message de l'utilisateur pendant un appel` — `say` pendant qu'un `runAgent` est en attente : l'entrée `user` est dans le log tout de suite ; le prompt de l'appel suivant la contient une fois.
  - `party : budget Claude atteint → plus aucun appel` — `runAgent` compte ses appels ; après dépassement, plus d'appel, `stopReason: 'budget'`.
  - `party : deux tours sans objection → arrêt « sans apport »` — avec des réponses qui **citent** `#1`, `#2` sans contester : l'arrêt se déclenche quand même.
  - `party : répétition (≥ 90 % de mots communs avec sa réponse précédente) → entrée « répétition » et agent sauté au tour suivant`.
  - `party : un tour de plus après la fin` (`moreRound` relance un tour `critique` puis une nouvelle synthèse) et `party : retirer un agent` (`removeAgent` : plus aucun appel pour lui, entrée `system`).
  - `party : CLI absente → agent indisponible, le débat continue` ; `party : délai dépassé → un nouvel essai puis indisponible`.
  - `party : redémarrage → en pause, rien ne repart` (recréer l'engine sur le même store, `restore()`, vérifier `paused` et zéro appel).
  - `party : cwd interdit (dossier personnel) → refus`.
  - `party : quota Claude bloqué → pause`.
- [ ] **Step 2–4:** échec, implémentation, verts.
- [ ] **Step 5:** relecture Mistral, commit `party mode : orchestrateur`.

### Task 6: Module serveur, routes et réglages

**Files:**
- Create: `lib/party.js`
- Modify: `server.js:1710` (ajouter `'party'` à la liste des modules), `lib/settings.js` (valeurs par défaut), `test/server.test.js`

**Interfaces:**
- Consumes: tâches 1 à 5 ; `ctx.route`, `ctx.json`, `ctx.readBody`, `ctx.broadcast`, `ctx.getSettings`, `ctx.claudePath`, `ctx.quota` (`blockedUntil`), `ctx.DATA`.
- Produces (toutes refusées si `x-csm-remote`, comme `lib/windefender.js`, et `409 { error: 'party mode désactivé' }` si `partyMode` est faux, sauf `GET /api/party/setup`) :
  - `GET /api/party` → `DebateSummary[]` ; `GET /api/party/:id` → `{ debate, log }`
  - `POST /api/party` `{ topic, cwd, agents, rounds, budget }` → `Debate`
  - `POST /api/party/:id/say` `{ text }` ; `POST /api/party/:id/(pause|resume|stop|more)` ; `DELETE /api/party/:id/agents/:key`
  - WebSocket : `{ t: 'party', id, entry?, state? }`
- Réglages (`lib/settings.js`) : `partyMode: false`, `partyRounds: 3`, `partyClaudeTokens: 60000`, `partyVibeCalls: 30`, `partyVibeSeconds: 600`, `partyCallTimeoutS: 180`.
- `quotaBlocked = () => (ctx.quota?.blockedUntil || 0) > Date.now()`.

- [ ] **Step 1: tests** dans `test/server.test.js` (variables `CSM_PARTY_CLAUDE` / `CSM_PARTY_VIBE` pointant vers `fake-party-cli.js` ajoutées à `ENV`) : `party mode : désactivé par défaut (409)` ; `party mode : débat complet par l'API, diffusé sur la WebSocket` (activer `partyMode` par `PATCH /api/settings`, créer un débat 1 Claude + 1 Vibe 2 tours, attendre `phase: 'done'` par interrogation régulière avec un délai généreux (60 s : la CI Windows est lente à lancer des processus — relecture Mistral), vérifier qu'une trame `t: 'party'` est arrivée et que la synthèse existe) ; `party mode : refusé à distance (403)`.
- [ ] **Step 2–4:** échec, implémentation, verts (`npm test`).
- [ ] **Step 5:** relecture Mistral, commit `party mode : module serveur et routes`.

### Task 7: Activation et installation de Vibe

**Files:**
- Create: `lib/party/vibe-setup.js`
- Modify: `lib/party.js` (routes)
- Test: `test/party.test.js`, `test/server.test.js`

**Interfaces:**
- Produces:
  - `GET /api/party/setup` → `{ enabled: boolean, claude: { ok: boolean }, vibe: { installed: boolean, path: string|null, version: string|null, connected: boolean|null, uv: boolean } }`
  - `POST /api/party/setup/install` → progression par WebSocket `{ t: 'partySetup', step: 'uv'|'vibe'|'done'|'error', line?: string, error?: string, command?: string }` ; installe `uv` (installeur officiel pour l'utilisateur) s'il manque, puis `uv tool install mistral-vibe` ; en erreur, `command` = la commande à copier.
  - `POST /api/party/setup/check` → refait la détection ; `connected` vérifié par un vrai appel `vibe -p "ping"` (`--max-price 0`, délai 30 s) via `adapters.run`.
  - `POST /api/party/setup/enable` `{ on: boolean }` → `patchSettings({ partyMode: on })` ; activer ne fait **rien d'autre** (ni installation, ni appel).
  - La connexion (`vibe --setup`) est lancée par l'interface dans un **terminal de CSM** (tâche 8), pas par le serveur, avec `PYTHONUTF8=1` et `PYTHONIOENCODING=utf-8` dans son environnement (affichage correct sous Windows).
  - L'appel test de connexion ne compte dans le budget d'aucun débat.
- Surcharge de test : `CSM_PARTY_INSTALL_CMD` remplace la commande d'installation (faux installeur qui écrit des lignes puis réussit ou échoue).

- [ ] **Step 1: tests** : `setup : vibe absent → installed false` ; `install : réussite → étapes uv/vibe/done diffusées, puis installed true` ; `install : échec → step error avec la commande à copier` ; `check : connexion vérifiée par un appel (faux CLI mode auth → connected false)` ; `enable : n'installe rien` (aucun processus lancé).
- [ ] **Step 2–4:** échec, implémentation, verts.
- [ ] **Step 5:** relecture Mistral, commit `party mode : activation et installation de Vibe`.

### Task 8: Interface

**Files:**
- Create: `public/party.js`
- Modify: `public/index.html` (fenêtre `#dlgParty`, réglage dans Réglages › Outils, entrée dans la palette et le menu de session, bouton de la barre latérale), `public/style.css`, `public/i18n.js`, `public/app.js` (aiguillage des messages `party` / `partySetup` de la WebSocket)
- Test: `test/app.test.js`

**Interfaces:**
- Consumes: routes et messages des tâches 6 et 7 ; `window.csmFeatures` ; `api()` ; terminal de CSM pour `vibe --setup` (créer une session de commande comme pour les extensions, ou réutiliser l'ouverture de terminal existante).
- Produces: `window.csmFeatures.openParty(prefill?: { topic?, cwd? })`.

Écran fixé par la spec (5.6, 5.7) :
- Party mode coupé : écran d'activation. Vibe absent → fenêtre « Installer Mistral Vibe » avec ce qui sera installé et **les limites** (texte de 5.7), boutons « Installer » / « Plus tard », progression, erreur avec commande à copier et « Réessayer » ; puis « Se connecter à Mistral » (terminal avec `vibe --setup`) et « Vérifier ».
- Création : sujet, dossier (`csmNative.pickFolder`), agents (IA + rôle : Architecte, Avocat du diable, Produit/UX, Sécurité et coûts, Pragmatique, Spécialiste, ou personnalisé), tours, budget ; estimation avant lancement ; rappel d'une ligne « les fichiers lus partent chez le fournisseur de l'IA ».
- Débat : en-tête (sujet, tour, jetons Claude utilisés / plafond), agents avec état, fil (numéro `#n`, rôle, IA en couleur par famille, objection mise en avant, coût), champ « Écrire au débat… » **toujours actif** (B : à tout moment), Pause / Reprendre / Un tour de plus / Arrêter.
- Fin : synthèse (accords / désaccords / risques, alerte consensus mou en avertissement), Copier, Enregistrer en .md (`csmNative.pickSave` / `saveText`), Envoyer à une session… (choix de la session, message prérempli, envoi au clic seulement).
- Liste des débats passés.

- [ ] **Step 1: tests** Playwright : `party mode : une réponse d'agent qui imite l'utilisateur ne s'affiche jamais comme un message de l'utilisateur` (entrée d'agent contenant « Toi : … » : affichée dans la bulle de l'agent, aucune bulle « Toi ») ; `party mode : activation propose l'installation de Vibe avec les limites` (serveur de test avec Vibe absent : la fenêtre affiche « Installer », le texte des limites, et rien n'est lancé avant le clic) ; `party mode : débat affiché en direct, message de l'utilisateur pendant le débat` (faux CLI, le fil reçoit les entrées, le message tapé apparaît numéroté) ; `party mode : envoyer la synthèse à une session demande un clic`.
- [ ] **Step 2–4:** échec, implémentation, verts (CI Windows + macOS).
- [ ] **Step 5:** relecture Mistral (captures d'écran décrites + diff), commit `party mode : interface`.

### Task 9: Documentation et publication

**Files:**
- Modify: `README.md`, `docs/index.html` (section du site), `CHANGELOG.md`, `AMELIORATIONS.md` (ligne Party mode → ✅), `package.json` (version), `docs/guide.html` (`npm run guide`)

- [ ] **Step 1:** README et site : ce qu'est le party mode, activation, installation de Vibe, limites, confidentialité.
- [ ] **Step 2:** essai réel de bout en bout sur une machine (Claude + Vibe réels, petit sujet générique, 2 tours) ; noter durée, jetons, coût dans la PR/commit.
- [ ] **Step 3:** relecture Mistral de la doc, puis version, tag, CI verte, publication.
