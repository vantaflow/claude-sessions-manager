# SDD ledger — plan: docs/superpowers/plans/2026-12-07-party-mode.md
Spec: docs/superpowers/specs/2026-12-07-party-mode-design.md. Worktree: C:\Users\KhalilBENAZZOUZ\Projects\csm-party, branche feat/party (depuis feat/native 6bd0a76). node_modules = jonction vers ..\csm-native\node_modules.

## Pré-vol
| Tâches | Interface partagée | Constat |
|---|---|---|
| T1 → T5 | Debate/State/Entry du store | cohérent (n attribué par le store, state.order/queue/used) |
| T2 → T4 | claudeArgs({guardSettings}) ← guardSettings() | cohérent |
| T2 → T7 | adapters.run pour l'appel « ping » | cohérent ; appel hors budget (T7) |
| T3 → T5 | buildPrompt(turn) ; objection « je conteste #n » | cohérent avec la règle d'arrêt corrigée de T5 |
| T5 → T6 | createEngine/onEvent → broadcast {t:'party'} | cohérent |
| T6 ↔ T7 | lib/party.js (routes) | T7 modifie le fichier créé en T6 : ordre respecté |
| T6/T7 → T8 | routes + WS party/partySetup | cohérent |
| T1 | crée test/party.test.js et l'ajoute à npm test | cohérent |
| T2 | VIBE_READ_TOOLS à déterminer (doc ou essai) | laissé au développeur par la spec § 6 |
| T4 | test lien symbolique conditionnel | cohérent |
| T5,T6,T7,T8,T9 | textes propres | rien |
Ruling: la relecture Mistral par tâche est faite par l'implémenteur lui-même avec la CLI vibe (pas un sous-agent) — règle utilisateur — si vibe échoue, noter dans le rapport et continuer.

## Avancement
Task 1: dispatched (BASE 6bd0a76)
Task 1: complete (commits 6bd0a76..d2779ee, review clean ; minor parked : state.json absent → used remis à 0 — à traiter en T5 restore())
Task 2: DONE_WITH_CONCERNS 78c7ce6. Rulings:
Ruling: VIBE_READ_TOOLS = read_file (+grep quand dispo) — Vibe sous Windows ignore grep ; la recherche reste possible côté Claude — coût si faux : agents Vibe moins efficaces, pas de faille.
Ruling: prompt Claude par stdin (pas d'option fichier) — T6 doit appeler run({stdin: promptFile}) et passer node "<cli.js>" si claudePath = node.exe — coût : appel Claude cassé en installation npm, à couvrir en T6.
Ruling: minimalEnv garde SYSTEMROOT/TEMP/TMP/COMSPEC/PATHEXT (sans secret, nécessaires sous Windows) — conforme à l'esprit de la contrainte — coût : aucun secret exposé.
Task 2: review → Needs fixes (Important : resolveBin node.exe/.cmd ; promptFile ignoré / stdin hors contrat).
Ruling: minimalEnv — la spec 5.4 autorise « ce dont la CLI a besoin pour sa connexion » : garder variables système Windows + HTTP(S)_PROXY/NO_PROXY/NODE_EXTRA_CA_CERTS/CLAUDE_CONFIG_DIR/CLAUDE_CODE_GIT_BASH_PATH — coût : proxy avec identifiants transmis à la CLI (c'est déjà son usage normal).
Task 2: minor (deferred): splitBin appliqué aux chemins de prod ; taskkill/where/uv par nom nu ; stdout/stderr non détruits à l'échéance ; orphelins POSIX à l'arrêt de CSM (→ T5/T6) ; VIBE_READ_TOOLS grep inconnu sous Windows ; test d'échéance commence tard ; timeLimitS/timeoutMs indépendants.
Task 2: ⚠️ Vibe n'applique pas la liste de refus (.env…) — à couvrir en T4 (ruling à prendre là).
Task 2: fix round 1/5 (4 addressed, 0 open; commits 78c7ce6..ba21048)
Task 2: complete (commits d2779ee..ba21048, review clean après 1 tour). Interface réelle : resolveBin → {cmd, preArgs}|null ; run({ai, bin, args, cwd, timeoutMs, env, promptFile}) — promptFile obligatoire pour Claude (stdin) ; claudeArgs sans promptFile.
Task 3: DONE e18004a ; notes pour T5 : résumés avec summary:true, nonce hex généré par l'orchestrateur
Task 3: review → Needs fixes (Important : regex des faux tours ignore espace insécable / ： / gras).
Task 3: minor (deferred): sanitize sans param nonce (spec) ; mots-clés d'en-têtes ; repli de troncature (OLD sans omission, balise coupée, consigne tronquée) ; ligne vide COMMON ; tests troncature.
Task 3: ⚠️ → T5 : un agent ne doit jamais produire d'entrée user/system ; nonce hex généré par l'orchestrateur.
Task 3: fix round 1/5 (2 addressed, 0 open; commits e18004a..8599ead)
Task 3: complete (commits ba21048..8599ead, review clean après 1 tour). minor (deferred): autres espaces Unicode (U+2009…) ; block() appelle sanitize sans nonce.
Ruling (⚠️ T2 : Vibe n'applique pas la liste de refus) : en T4, les agents Vibe travaillent dans une COPIE FILTRÉE du dossier du débat (fichiers refusés et node_modules/.git exclus), plafonnée (200 Mo / 20 000 fichiers) ; au-delà, Vibe ne reçoit aucun fichier (entrée système). — la spec 5.5 exige les mêmes limites pour Vibe et Vibe n'a pas de hook de chemin — coût : copie à chaque débat (débat isolé = acceptable), fichiers vus par Vibe figés au lancement.
Task 4: DONE_WITH_CONCERNS 1d50f68. Rulings:
Ruling: Claude ET Vibe travaillent dans la copie filtrée (prepareVibeDir, une fois par débat ; cwd = dir ; guardSettings(dir, …)) — Grep sans path renvoyait le contenu de .env (vérifié en réel) — coût : copie par débat, Claude ne voit pas .git.
Ruling: dossier passé au hook en argument (pas CSM_PARTY_ROOT) — accepté.
Ruling: guardSettings lève sur certains caractères Windows → T5 refuse le débat avec un message clair.
Ruling: destDir unique par débat (DATA/party/<id>/files) → pas de collision.
Ruling: T5 vérifie avant le 1er appel Claude que le hook répond (sinon débat refusé) — un hook qui ne démarre pas laisse passer la lecture.
Task 4: review → Needs fixes (Critique : process.execPath = CSM.exe sous Electron → hook muet → tout passe ; Important : Glob UNC résolu avant contrôle (fuite NTLM, délai) ; `..` caché dans accolades).
Task 4: note T5 : passer à Claude cwd et racine sous la même forme (realpathSync.native) ; essai à blanc du hook avant chaque débat.
Task 4: fix round 1/5 (5 addressed, 0 open; commits 1d50f68..962921d)
Task 4: complete (commits 8599ead..962921d, review clean après 1 tour). minor (deferred): renameSync du lanceur hook.cmd au démarrage (EPERM possible) → repli writeFileSync ; sysNode non validé par quote() ; repli 8.3 → realpath sur lecteur mappé.
Ruling (T5/T6 découpage) : T5 = logique pure de l'orchestrateur avec `prepare(debate) → Promise<{ ok, workdir?, error? }>` injecté (appelé une fois au start ; échec → débat refusé/arrêté avec entrée system). T6 implémente prepare : prepareVibeDir vers DATA/party/<id>/files, guardSettings(dir,…) (erreur de caractères → refus clair), essai à blanc du hook (commande lancée avec un faux Read hors dossier → doit répondre deny, sinon refus), runAgent réel via adapters avec cwd = copie (forme realpathSync.native) pour Claude ET Vibe, arrêt des appels en cours à l'arrêt du serveur.
Ruling : motif Glob commençant par `~` refusé (une ligne dans guard-hook.js, fait en T6 avec test).
Task 5: DONE_WITH_CONCERNS ed88459. Rulings : dépassement d'au plus un appel par agent au tour 1 parallèle — accepté (plafond = arrêt des nouveaux appels) ; plafond par agent (spec 5.5) — reporté en minor (deferred) pour la revue finale ; pause quota bloquant aussi Vibe au tour 1 — accepté (simplicité).
Task 5: review → Needs fixes (Important : moreRound après arrêt anticipé relance tous les tours restants).
Ruling: prepare rappelé à la 1re reprise après restore — accepté (la copie filtrée peut avoir disparu).
Ruling: runAgent toujours borné — T6 doit passer timeoutMs à chaque appel (run a un délai + secours 3 s).
Task 5: minor (deferred): plafond Claude par agent (spec 5.5) ; réponses tardives après stop ; 2e essai compté même si absent ; cache live sans éviction.
Task 5: fix round 1/5 (5 addressed, 0 open; commits ed88459..bef462f)
Task 5: complete (commits 962921d..bef462f, review clean après 1 tour). minor (deferred): stop en plein tour puis moreRound ; timeout éligible à la synthèse.
Task 6: DONE_WITH_CONCERNS 626afd0. Ruling: suite complète sur la CI (mémoire du PC saturée) — workflow lancé sur feat/party. Rulings: timeLimitS = partyCallTimeoutS (vibeArgs retire 10 s) accepté ; PUT /api/settings accepté. À vérifier en relecture : trames WS party envoyées aux clients distants alors que les routes leur sont refusées.
Task 6: review → Needs fixes (Important : trames WS party envoyées aux pilotes distants).
Task 6: minor (deferred): copie synchrone qui bloque le serveur (worker_threads / plafond) ; copies filtrées non supprimées ; CLI Claude en cours survivent à l'arrêt du serveur (commentaire à corriger).
CI 47823174309 (feat/party @626afd0) : tout vert (serveur + app, Windows + macOS).
PAUSE (utilisateur éteint le PC) : relecture ciblée des correctifs T6 (626afd0..9a11596) interrompue — à relancer à la reprise.

## Reprise (copie du journal de suivi, qui est hors git)
- Branche `feat/party` (poussée). Tâches 1 à 5 validées ; tâche 6 corrigée (9a11596), sa relecture ciblée est à relancer : findings = trames party vers pilotes distants (broadcastLocal), essai à blanc (échec + sonde intérieure), cwd des deux IA = copie filtrée, commentaire d'arrêt.
- Puis tâches 7 (activation/installation de Vibe), 8 (interface), 9 (doc + essai réel + publication), revue finale de toute la branche.
- Méthode : un agent Claude par tâche + relecture Claude ; relecture Mistral (vibe) dans chaque tâche ; étiquettes « Claude · » / « Mistral · ».
- Ne pas lancer `npm test` complet sur le PC (mémoire) : CI `gh workflow run release.yml --ref feat/party`.
