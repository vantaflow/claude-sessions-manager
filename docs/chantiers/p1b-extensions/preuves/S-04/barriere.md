# S-04 — barrière (sortie brute, agent développeur)

Commit de départ : 0369eb0. Date : 2026-12-20 00:35.

## $ npm run lint
```

> claude-sessions-manager@3.125.0 lint
> eslint server.js lib electron hook.js statusline.js bin


/Users/lilou/Projects/csm-p1b/lib/skills.js
  171:171  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/lib/sync.js
  1297:104  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/server.js
  1486:7  warning  Unused eslint-disable directive (no problems were reported from 'no-shadow')

✖ 3 problems (0 errors, 3 warnings)
  0 errors and 3 warnings potentially fixable with the `--fix` option.

(code de sortie : 0)
```
## $ oxlint test/party.test.js
```
test/party.test.js:1392:62: warning unicorn(prefer-string-starts-ends-with): Prefer String#startsWith over a regex with a caret. help: Replace `/^session verrouillée : synthèse non envoyée/.test(e.text)` with `e.text.startsWith('session verrouillée : synthèse non envoyée')`.
(code de sortie : 0)
```
## $ node --test --test-force-exit test/engineering.test.js test/envintel.test.js
```
✔ extension sans bloc engineering : résultat identique à celui d’avant le lot (3.218458ms)
✔ motifs : normalisation et refus (0.680125ms)
✔ motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse) (0.990541ms)
✔ motifs : motifs pathologiques sur chemin long en moins de 50 ms (6.108625ms)
✔ bloc engineering valide : capacités normalisées et bornées (1.686209ms)
✔ bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré (0.172917ms)
✔ SEC-1 : agent d’un plugin → capacité confidentielle, sauf extension de ce même plugin qui déclare false (0.124459ms)
✔ SEC-2 : description et mots-clés sans caractères invisibles (format, privés, non attribués, sélecteurs) (0.197917ms)
✔ SEC-3 : id et variables de types stricts (0.208792ms)
✔ SEC-4 : message d’erreur du bloc nettoyé et borné (0.549959ms)
✔ export .csmx et synchro : listSyncExtensions / plain ne contiennent jamais engineering (2.446458ms)
✔ bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError (0.714291ms)
✔ extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc (4.737834ms)
✔ S-02 caractérisation : une importée prime sur l’extension de plugin de même id (comportement existant) (2.345167ms)
✔ S-02 masquage : shadows sur l’importée qui masque, maskedPluginExtensions() même importée désactivée (3.159667ms)
✔ S-02 déclencheurs : normWords sans casse ni accents, mots entiers (4.582ms)
✔ S-02 déclencheurs : table (phase, fichiers, sensibilité, mots-clés, q tronqué) (0.780792ms)
✔ S-02 coffre : hasEnv vrai pour une variable appliquée ou le PAT du dossier, jamais de valeur (5.303875ms)
✔ S-02 agents : listAgents (dossier, personnel, plugin activé, livrés selon réglages) (7.149666ms)
✔ S-02 mcp : mcpNames (.claude.json racine et projet, .mcp.json du dossier, plugins activés), illisible → limitation (6.374458ms)
✔ S-02 capacités : agrégation, statut, manquants typés, aucune fuite, limitation connue, extension désactivée (10.199625ms)
✔ S-02 capacités : replis sans coffre ni envintel, coffre lent plafonné, variable vide refusée (54.021791ms)
✔ S-02 capacités : 30 capacités × 20 motifs pathologiques × 200 fichiers en moins de 2 s (216.377375ms)
✔ SEC-1 lecteur borné : fichier ordinaire seulement, taille bornée, liens refusés sur demande, jamais bloquant (5.469709ms)
✔ SEC-1 : .mcp.json, réglages et agents du dossier piégés (/dev/zero, FIFO, 300 Kio) ignorés en moins d’1 s, limitation sans chemin (24.743542ms)
✔ statut : un serveur du .mcp.json du dossier ne compte que s’il est approuvé (2.824833ms)
✔ SEC-2 : globs compilés une fois, budget de 100 000 comparaisons fichier × motif par appel, limitation au-delà (87.331333ms)
✔ S-03 caractérisation : route environment toujours déclarée, ctx.capabilities posé par le module (1.118667ms)
✔ S-03 export .csmx : importée exportée sans bloc engineering, extension de plugin jamais exportée (18.869625ms)
✔ S-03 contrat : schéma 2020-12 lisible, enums et motifs identiques au code (0.520334ms)
✔ S-03 contrat : réponse réelle conforme (avec et sans phase, liste vide) (6.32775ms)
✔ S-03 contrat : réponses invalides refusées (statut, propriété inconnue, chemins, contrôle, version) (5.348833ms)
✔ S-03 contrat : engineering-capabilities.d.ts déclare chaque propriété obligatoire et les unions du schéma (0.893666ms)
✔ S-03 nom de plugin hors motif : omis de la capacité, « plugin inconnu » dans la limitation de masquage (3.068333ms)
✔ S-03 route : applicable selon phase, fichiers (répétés ou virgules), sensibilité et q ; jeton des hooks ; 403, 400, 500 (17.502292ms)
✔ S-03 route : options transmises à ctx.capabilities (cwd réel, listes, q) (1.765958ms)
✔ S-03 résumé : en-tête, une ligne par capacité, description citée comme donnée non fiable, « » neutralisés, limitations (0.574584ms)
✔ envintel : parseVersion garde la version seule (0.746125ms)
✔ envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15) (0.524042ms)
✔ envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21) (0.257708ms)
✔ envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d'abord (D-13) (1.233667ms)
✔ envintel : recherche asynchrone d'un programme (D-19) (5.023666ms)
✔ envintel : exécution sans shell, délai, programme introuvable (D-2) (232.341084ms)
✔ envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1) (428.441ms)
✔ envintel : absent, délai, erreur, exception, budget dépassé → jamais d'erreur (critère 2, D-16) (56.153042ms)
✔ envintel : aucune valeur d'environnement dans le rapport (critère 3) (207.256417ms)
✔ envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4) (2.80125ms)
﹣ envintel : Windows réel, .cmd sûr exécuté par cmd.exe (0.050834ms) # SKIP
✔ envintel : au plus 8 sondes en même temps (critère 5) (110.85575ms)
✔ envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23) (10.206875ms)
✔ envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande (2.554125ms)
✔ envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1) (37.641958ms)
✔ envintel : parallelAgents d'après cœurs et RAM totale (D-22, critère 4) (0.107292ms)
✔ envintel : base de test sans aucune lecture de fichier (D-14) (0.384625ms)
✔ envintel : section projet — fichiers présents, empreinte, jamais le contenu (D-4, critère 1) (4.900708ms)
✔ envintel : cache projet — rien recalculé sans changement, seul le fichier changé est re-haché (D-6, D-18, critère 2) (5.512333ms)
✔ envintel : cache illisible ignoré et réécrit (critère 2) (28.537ms)
✔ envintel : cache machine — PATH changé, 1 h, disque, date future, résultat incomplet (D-6, H-5) (38.806834ms)
✔ envintel : refresh au plus une fois par minute (D-23, critère 5) (5.240666ms)
✔ envintel : WebKit de Playwright repéré sans lancement (1.773334ms)
✔ envintel : mutation installée → proposée → limitation, Docker jamais par défaut (D-7, critère 3) (19.771708ms)
✔ envintel : E2E Chrome > Edge > Firefox > WebKit, Safari jamais ; autres champs (D-7, critères 1, 3, 4) (0.269583ms)
✔ envintel : dépôt piégé — lien vers /dev/zero, nombreux fichiers (SEC-1, SEC-2 de S-02) (15.699791ms)
✔ envintel : validateur minimal — refuse ce qu'il doit, strict sur les mots-clés (D-20) (0.806083ms)
✔ envintel : schéma lisible, 2020-12, entièrement pris en charge, api.engineering = 1 (critère 1) (0.155416ms)
✔ envintel : rapport conforme aussi dans les cas dégradés, copie isolée du cache (critère 1) (34.204666ms)
✔ envintel : rapport réel de cette machine et de ce dépôt, conforme au contrat (critère 1) (3153.455375ms)
✔ envintel : rapports invalides refusés — champ manquant, statut inconnu, propriété inconnue, chemin absolu (critère 2) (6.267791ms)
✔ envintel : environment.d.ts déclare chaque propriété obligatoire du schéma (critère 3) (0.7495ms)
✔ tests du projet : caractérisation de detect (package.json, justfile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) (10.759958ms)
✔ tests du projet : lib/tests.js ne charge jamais envintel (sens unique, D-11) (0.178958ms)
✔ Environnement : allowedDir — sous le dossier personnel, dossier de session, refus identiques (D-8, D-17) (5.132125ms)
✔ Environnement : sections filtrées, rapport toujours conforme (3.749042ms)
✔ Environnement : résumé lisible sans chemin (2.860291ms)
✔ Environnement : cache DATA/envintel jamais synchronisé ni exporté (0.64225ms)
✔ Environnement : noms de fichiers piégés écartés, dossier changé après contrôle refusé (SEC-1, SEC-3 de S-04) (2.062959ms)
✔ Environnement : allowedDir — parent direct, zone UNC, bornes de longueur et de type (MUT-1, MUT-3, MUT-4) (1.1115ms)
✔ tests du projet : liens suivis, fichier trop gros ou spécial jamais lu (C-1, C-2, MUT-6) (6.322959ms)
✔ Environnement : commande de test et PIT seulement si leur outil est installé (C-3) (0.284334ms)
✔ Environnement : fichiers .NET aux noms avec espace rendus et surveillés, cache invalidé (C-4, C-5, C-15) (25.558917ms)
✔ Environnement : souche java de macOS non lancée sans JDK, version java lue sur stderr (C-7, MUT-9) (2.69675ms)
✔ Environnement : arguments de version du catalogue, ancrage des motifs (MUT-12) (2.929083ms)
✔ Environnement : bornes du refresh, clé machine jamais évincée, détections simultanées mises en commun (MUT-8, MUT-13) (300.368375ms)
✔ Environnement : budget dépassé — aucune recherche pour les sondes en attente, file d'analyses bornée (C-20, C-23) (253.235167ms)
✔ Environnement : machine() rend une copie, jamais le cache (C-21) (2.237375ms)
✔ Environnement : PIT selon la taille exacte du fichier, readRegular refuse le trop gros (MUT-7) (7.189125ms)
✔ Environnement : dossier neutre des sondes dans les données de CSM, réutilisé seulement s'il est sûr (C-14) (0.443584ms)
✔ Environnement : outils de CSM pris dans le réglage courant (C-9) (3.33325ms)
✔ Environnement : enum des sections de l'outil MCP = SECTION_NAMES, alias du Microsoft Store reconnu (C-13, C-17) (0.600208ms)
✔ validateur : propriété héritée du prototype refusée (C-16) (0.103584ms)
✔ Environnement : résumé complet d'un rapport riche (MUT-11) (0.175417ms)
✔ Environnement : route — session partagée refusée, machine seule sans dossier, refresh et chemin validé transmis (MUT-2, MUT-5) (3.059667ms)
✔ Environnement : route — dossier refusé sans rapport, zones des sessions ouvertes (MUT2-1, MUT2-2, MUT2-14, MUT2-15) (3.534666ms)
✔ Environnement : expect vérifié sur le vrai envintel, fichier refusé (MUT2-3) (20.033583ms)
✔ Environnement : file d'analyses — le compteur redescend, borne exacte (MUT2-4) (14.358334ms)
✔ Environnement : ENOENT au lancement = absent, délai = timeout ; limitations des recommandations (MUT2-6, MUT2-7) (2.253541ms)
✔ Environnement : report — refresh transmis, pas d'analyse de projet hors sections, machine en erreur (MUT2-8) (5.4985ms)
✔ Environnement : PATH sans entrée vide, dossier neutre refusé s'il est peu sûr (MUT2-9, MUT2-10) (1.818417ms)
✔ Environnement : defaultRun — code de sortie, interruption, signal déjà interrompu (MUT2-11) (162.723834ms)
✔ envintel : hasCommand — catalogue via machine(), sinon présence sur le PATH des sessions sans rien lancer (3.930708ms)
ℹ tests 100
ℹ suites 0
ℹ pass 99
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 5311.033458
(code de sortie : 0)
```
## $ node --test --test-force-exit --test-name-pattern=[Ee]xtension|[Cc]apacit|Chantier test/server.test.js test/party.test.js
```
✔ Chantier : skills et rôles présents, avec les règles exigées par les stories (7.949584ms)
✔ Chantier 2.1 : niveau du chantier et cadrage PRD / UX (1.665291ms)
✔ Chantier (P1a) : environnement par l'outil de CSM d'abord, repli sur les commandes (0.324417ms)
✔ Chantier (P0) : capacités supplémentaires, environnement détecté, orchestration sobre et mesurée (3.180125ms)
✔ Chantier (P1b) : capacités de l'outil capacites par phase, confidentielles hors du dépôt, données non fiables (0.702125ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (6725.719375ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (164.803958ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (2.66975ms)
✔ synchro : le type de session (extension) suit la session d’une machine à l’autre (86.819708ms)
✔ synchro : une extension importée ici s’installe sur les autres machines (et sa suppression aussi) (49.867291ms)
✔ synchro : une extension de plugin ne voyage qu’avec son plugin (jamais copiée seule) (32.820542ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (13.179625ms)
✔ Windows : jamais le script « claude » sans extension (erreur 193) ; .exe d’abord, sinon node + cli.js de npm (9.005459ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (1.718333ms)
✔ Skills et agents de CSM : plugin csm chargé avec Chantier, coupé seul par son réglage ; ligne de contexte (320.504458ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (323.715791ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2345.531958ms)
✔ audit : extensions — variables sensibles refusées, texte envoyé au terminal nettoyé (3.07625ms)
✔ audit : extension reçue d’une autre machine installée désactivée, sauf déjà activée ici à l’identique (5.409125ms)
✔ Capacités : route — jeton, jeton des hooks (session d’origine), dossier refusé, réponse conforme (173.594ms)
✔ Capacités : outil MCP capacites — résumé (description non fiable citée) et JSON, dossier refusé, absent en collaboration (1372.217541ms)
✔ S-06 session partagée avec un contact : mémoire, pairs, environnement, capacités, coffre refusés ; salons et hooks possibles ; pas de mémoire au démarrage (197.136333ms)
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 11936.782792
(code de sortie : 0)
```
## $ wc -l plugin/chantier/skills/*/SKILL.md
```
      55 plugin/chantier/skills/auditer/SKILL.md
      65 plugin/chantier/skills/cadrer/SKILL.md
      40 plugin/chantier/skills/chantier/SKILL.md
      35 plugin/chantier/skills/concevoir/SKILL.md
      39 plugin/chantier/skills/corriger/SKILL.md
      48 plugin/chantier/skills/decouper/SKILL.md
      30 plugin/chantier/skills/livrer/SKILL.md
     132 plugin/chantier/skills/methode/SKILL.md
      49 plugin/chantier/skills/realiser/SKILL.md
      37 plugin/chantier/skills/verifier/SKILL.md
     530 total
(code de sortie : 0)
```
