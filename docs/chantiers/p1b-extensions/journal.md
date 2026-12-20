# Lot P1b — extensions Engineering (capacités déclarées, découverte, prérequis, intégration à Chantier) — journal

format: 2
lancé par : utilisateur
niveau : 2

| date | étape | état | fait / décidé | preuve |
|---|---|---|---|---|
| 2026-12-19 23:03 | cadrer | en cours | démarrage ; sources : plan d'adaptations § 3 P1 (4-7), arbitrages P1a (privés, hors dépôt) | — |
| 2026-12-19 23:06 | cadrer | fait | brief (H-1..H-6, critères 1-7), état des lieux ; niveau 2 | brief.md, etat-des-lieux.md |
| 2026-12-19 23:06 | concevoir | fait | approche A ; D-1..D-18 ; Mistral : 4 hautes acceptées (confidentialité des sorties, injection, format agent, keywords), 5 moyennes, 5 basses traitées | conception.md (Débat) |
| 2026-12-19 23:06 | decouper | en cours | 5 stories (epics 0-4), 4 sensibles ; porte du vérificateur lancée | stories/ |
| 2026-12-19 23:07 | decouper | fait | porte PASSÉE au 1er passage ; écarts de forme F-1..F-6 appliqués | stories/ |
| 2026-12-19 23:15 | realiser S-01 | en cours | réalisée par l'agent developpeur (be03453) : lib/glob.js, cleanEngineering, branchements ; barrière verte (70 / 69 / 0 / 1 ; extensions 18 / 18) ; revue sécurité lancée | preuves/S-01/barriere.md |
| 2026-12-19 23:19 | realiser S-01 | fait | be03453 + 6c5b3ae : revue sécurité 1 moyenne (expert de plugin déclaré non confidentiel par un tiers → confidentialité d'après le propriétaire de l'agent) + 3 basses (invisibles, types, message) corrigées ; barrière 75 / 74 / 0 / 1, extensions 18 / 18 ; masquage par id → S-02 | preuves/S-01/barriere.md, rapports/securite-S-01.md |
| 2026-12-19 23:30 | realiser S-02 | en cours | réalisée par l'agent developpeur (265a619) : capabilities(), hasEnv, hasCommand, listAgents, mcpNames, masquage signalé ; barrière 96 / 95 / 0 / 1, extensions 18 / 18 ; coût 264 ms < 2 s ; revue sécurité lancée | preuves/S-02/barriere.md |
| 2026-12-19 23:36 | realiser S-02 | fait | 265a619 + 95a6108 : revue sécurité 1 moyenne (.mcp.json -> /dev/zero bloquait le serveur, reproduit) → lib/safefile.js (lecteur borné commun, liens refusés sous cwd) ; serveurs du .mcp.json comptés seulement s'ils sont approuvés ; 1 basse (budget de 100 000 comparaisons, globs compilés une fois) ; barrière 100 / 99 / 0 / 1, extensions 18 / 18, detect 2 / 2 | preuves/S-02/barriere.md, rapports/securite-S-02.md |
| 2026-12-19 23:56 | realiser S-03 | en cours | réalisée par l'agent developpeur (dbcccc7) : route /api/engineering/capabilities, outil MCP capacites, contrat engineering-capabilities ; barrière : 100 / 99 / 0 / 1 ; server.test.js complet 207 / 207 (le test « mémoire IA : outil de recherche » dépend des tests précédents : échec seul, vert en suite complète) ; revue sécurité lancée | preuves/S-03/barriere.md |
| 2026-12-19 23:58 | decouper | repris | revue sécurité S-03 (1 basse) + défaut existant : les routes du jeton des hooks (mémoire, pairs…) ne vérifient ni l'origine ni la collaboration → le critère 6 du brief n'est pas garanti ; story S-06 ajoutée (jeton par session, contrôle de collaboration) | rapports/securite-S-03.md, stories/S-06.md |
| 2026-12-20 00:25 | realiser S-06 | en cours | réalisée par l'agent developpeur (dcd22e1) : jeton HMAC par session, sessionRoute (collab / own), 403 central pour une session partagée, hooks liés à leur session, aucune mémoire au start d'une session partagée, mcp.json sans jeton ; npm test 454 / 452 / 0 / 2 ; vérifié sur la vraie installation : le mcp.json réel ne contient pas CSM_ID, pourtant les outils csm-memoire connaissent la session → Claude Code transmet bien l'environnement de la session au serveur MCP ; revue sécurité lancée | preuves/S-06/barriere.md |
| 2026-12-20 00:28 | realiser S-06 | suspendu | revue sécurité : 1 moyenne — limite de fond : du code exécuté par une session partagée sous le même compte lit l'environnement des autres processus (jetons, secrets du coffre) ; décision de l'utilisateur demandée (bac à sable des sessions partagées) | rapports/securite-S-06.md |
| 2026-12-20 00:29 | realiser S-06 | fait | décision de l'utilisateur : bac à sable des sessions partagées (macOS / Linux : bac à sable de Claude Code sans accès à CSM ni aux autres processus ; Windows : confirmation de chaque commande) dans un lot à part juste après P1b ; SEC-1 de S-06 = accepté comme risque pour ce lot (limite documentée), « À vérifier » 1 et 4 rattachés au lot bac à sable | rapports/securite-S-06.md |
