# S-03 — barrière (sortie brute)

Date : 2026-12-19T23:55:51Z — branche feat/p1b-extensions, avant commit

## 1. npm run lint
```

> claude-sessions-manager@3.125.0 lint
> eslint server.js lib electron hook.js statusline.js bin


/Users/lilou/Projects/csm-p1b/lib/skills.js
  171:171  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/lib/sync.js
  1297:104  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/server.js
  1454:7  warning  Unused eslint-disable directive (no problems were reported from 'no-shadow')

✖ 3 problems (0 errors, 3 warnings)
  0 errors and 3 warnings potentially fixable with the `--fix` option.

exit 0
```

## 2. oxlint lib/engineering.js lib/memai/mcp.js lib/extensions.js server.js test/engineering.test.js test/jsonschema.js

Les 4 avertissements existaient déjà avant S-03 (même passage d'oxlint sur les versions HEAD des 4 fichiers de code : 4 avertissements).
```
lib/memai/mcp.js:86:68: warning eslint(no-unused-expressions): Expected expression to be used help: Consider using this expression or removing it
lib/extensions.js:29:67: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
server.js:494:47: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
server.js:665:50: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
exit 0
```

## 3. node --test --test-force-exit test/engineering.test.js test/envintel.test.js
```
✔ extension sans bloc engineering : résultat identique à celui d’avant le lot (3.711917ms)
✔ motifs : normalisation et refus (0.805ms)
✔ motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse) (1.087708ms)
✔ motifs : motifs pathologiques sur chemin long en moins de 50 ms (5.450917ms)
✔ bloc engineering valide : capacités normalisées et bornées (1.820208ms)
✔ bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré (0.191125ms)
✔ SEC-1 : agent d’un plugin → capacité confidentielle, sauf extension de ce même plugin qui déclare false (0.129083ms)
✔ SEC-2 : description et mots-clés sans caractères invisibles (format, privés, non attribués, sélecteurs) (0.21225ms)
✔ SEC-3 : id et variables de types stricts (0.210417ms)
✔ SEC-4 : message d’erreur du bloc nettoyé et borné (0.560708ms)
✔ export .csmx et synchro : listSyncExtensions / plain ne contiennent jamais engineering (2.452625ms)
✔ bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError (0.821708ms)
✔ extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc (6.035083ms)
✔ S-02 caractérisation : une importée prime sur l’extension de plugin de même id (comportement existant) (2.269459ms)
✔ S-02 masquage : shadows sur l’importée qui masque, maskedPluginExtensions() même importée désactivée (2.934167ms)
✔ S-02 déclencheurs : normWords sans casse ni accents, mots entiers (4.75225ms)
✔ S-02 déclencheurs : table (phase, fichiers, sensibilité, mots-clés, q tronqué) (0.748875ms)
✔ S-02 coffre : hasEnv vrai pour une variable appliquée ou le PAT du dossier, jamais de valeur (6.322958ms)
✔ S-02 agents : listAgents (dossier, personnel, plugin activé, livrés selon réglages) (6.898917ms)
✔ S-02 mcp : mcpNames (.claude.json racine et projet, .mcp.json du dossier, plugins activés), illisible → limitation (6.683208ms)
✔ S-02 capacités : agrégation, statut, manquants typés, aucune fuite, limitation connue, extension désactivée (9.908958ms)
✔ S-02 capacités : replis sans coffre ni envintel, coffre lent plafonné, variable vide refusée (54.601708ms)
✔ S-02 capacités : 30 capacités × 20 motifs pathologiques × 200 fichiers en moins de 2 s (213.314958ms)
✔ SEC-1 lecteur borné : fichier ordinaire seulement, taille bornée, liens refusés sur demande, jamais bloquant (5.528ms)
✔ SEC-1 : .mcp.json, réglages et agents du dossier piégés (/dev/zero, FIFO, 300 Kio) ignorés en moins d’1 s, limitation sans chemin (20.911375ms)
✔ statut : un serveur du .mcp.json du dossier ne compte que s’il est approuvé (3.070792ms)
✔ SEC-2 : globs compilés une fois, budget de 100 000 comparaisons fichier × motif par appel, limitation au-delà (84.971792ms)
✔ S-03 caractérisation : route environment toujours déclarée, ctx.capabilities posé par le module (1.200625ms)
✔ S-03 export .csmx : importée exportée sans bloc engineering, extension de plugin jamais exportée (19.221458ms)
✔ S-03 contrat : schéma 2020-12 lisible, enums et motifs identiques au code (0.510584ms)
✔ S-03 contrat : réponse réelle conforme (avec et sans phase, liste vide) (6.405541ms)
✔ S-03 contrat : réponses invalides refusées (statut, propriété inconnue, chemins, contrôle, version) (5.281458ms)
✔ S-03 contrat : engineering-capabilities.d.ts déclare chaque propriété obligatoire et les unions du schéma (0.84425ms)
✔ S-03 nom de plugin hors motif : omis de la capacité, « plugin inconnu » dans la limitation de masquage (3.303333ms)
✔ S-03 route : applicable selon phase, fichiers (répétés ou virgules), sensibilité et q ; jeton des hooks ; 403, 400, 500 (16.055625ms)
✔ S-03 route : options transmises à ctx.capabilities (cwd réel, listes, q) (1.626875ms)
✔ S-03 résumé : en-tête, une ligne par capacité, description citée comme donnée non fiable, « » neutralisés, limitations (0.557709ms)
✔ envintel : parseVersion garde la version seule (0.825791ms)
✔ envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15) (0.54075ms)
✔ envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21) (0.261417ms)
✔ envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d'abord (D-13) (1.195125ms)
✔ envintel : recherche asynchrone d'un programme (D-19) (5.658041ms)
✔ envintel : exécution sans shell, délai, programme introuvable (D-2) (233.749375ms)
✔ envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1) (380.527666ms)
✔ envintel : absent, délai, erreur, exception, budget dépassé → jamais d'erreur (critère 2, D-16) (56.517416ms)
✔ envintel : aucune valeur d'environnement dans le rapport (critère 3) (203.975458ms)
✔ envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4) (6.306125ms)
﹣ envintel : Windows réel, .cmd sûr exécuté par cmd.exe (0.107375ms) # SKIP
✔ envintel : au plus 8 sondes en même temps (critère 5) (118.423ms)
✔ envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23) (8.441041ms)
✔ envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande (1.873542ms)
✔ envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1) (31.725833ms)
✔ envintel : parallelAgents d'après cœurs et RAM totale (D-22, critère 4) (0.115333ms)
✔ envintel : base de test sans aucune lecture de fichier (D-14) (0.361291ms)
✔ envintel : section projet — fichiers présents, empreinte, jamais le contenu (D-4, critère 1) (5.263916ms)
✔ envintel : cache projet — rien recalculé sans changement, seul le fichier changé est re-haché (D-6, D-18, critère 2) (5.793334ms)
✔ envintel : cache illisible ignoré et réécrit (critère 2) (31.009917ms)
✔ envintel : cache machine — PATH changé, 1 h, disque, date future, résultat incomplet (D-6, H-5) (40.601125ms)
✔ envintel : refresh au plus une fois par minute (D-23, critère 5) (6.119125ms)
✔ envintel : WebKit de Playwright repéré sans lancement (1.774958ms)
✔ envintel : mutation installée → proposée → limitation, Docker jamais par défaut (D-7, critère 3) (20.455584ms)
✔ envintel : E2E Chrome > Edge > Firefox > WebKit, Safari jamais ; autres champs (D-7, critères 1, 3, 4) (0.270792ms)
✔ envintel : dépôt piégé — lien vers /dev/zero, nombreux fichiers (SEC-1, SEC-2 de S-02) (16.6555ms)
✔ envintel : validateur minimal — refuse ce qu'il doit, strict sur les mots-clés (D-20) (0.894292ms)
✔ envintel : schéma lisible, 2020-12, entièrement pris en charge, api.engineering = 1 (critère 1) (0.164167ms)
✔ envintel : rapport conforme aussi dans les cas dégradés, copie isolée du cache (critère 1) (35.455583ms)
✔ envintel : rapport réel de cette machine et de ce dépôt, conforme au contrat (critère 1) (2829.146167ms)
✔ envintel : rapports invalides refusés — champ manquant, statut inconnu, propriété inconnue, chemin absolu (critère 2) (6.687167ms)
✔ envintel : environment.d.ts déclare chaque propriété obligatoire du schéma (critère 3) (0.721209ms)
✔ tests du projet : caractérisation de detect (package.json, justfile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) (10.388667ms)
✔ tests du projet : lib/tests.js ne charge jamais envintel (sens unique, D-11) (0.186458ms)
✔ Environnement : allowedDir — sous le dossier personnel, dossier de session, refus identiques (D-8, D-17) (5.574708ms)
✔ Environnement : sections filtrées, rapport toujours conforme (3.853334ms)
✔ Environnement : résumé lisible sans chemin (3.032458ms)
✔ Environnement : cache DATA/envintel jamais synchronisé ni exporté (0.632792ms)
✔ Environnement : noms de fichiers piégés écartés, dossier changé après contrôle refusé (SEC-1, SEC-3 de S-04) (3.594ms)
✔ Environnement : allowedDir — parent direct, zone UNC, bornes de longueur et de type (MUT-1, MUT-3, MUT-4) (1.349083ms)
✔ tests du projet : liens suivis, fichier trop gros ou spécial jamais lu (C-1, C-2, MUT-6) (7.4455ms)
✔ Environnement : commande de test et PIT seulement si leur outil est installé (C-3) (0.302041ms)
✔ Environnement : fichiers .NET aux noms avec espace rendus et surveillés, cache invalidé (C-4, C-5, C-15) (25.22325ms)
✔ Environnement : souche java de macOS non lancée sans JDK, version java lue sur stderr (C-7, MUT-9) (2.889ms)
✔ Environnement : arguments de version du catalogue, ancrage des motifs (MUT-12) (3.533208ms)
✔ Environnement : bornes du refresh, clé machine jamais évincée, détections simultanées mises en commun (MUT-8, MUT-13) (294.293625ms)
✔ Environnement : budget dépassé — aucune recherche pour les sondes en attente, file d'analyses bornée (C-20, C-23) (250.66975ms)
✔ Environnement : machine() rend une copie, jamais le cache (C-21) (1.69725ms)
✔ Environnement : PIT selon la taille exacte du fichier, readRegular refuse le trop gros (MUT-7) (4.916875ms)
✔ Environnement : dossier neutre des sondes dans les données de CSM, réutilisé seulement s'il est sûr (C-14) (0.346458ms)
✔ Environnement : outils de CSM pris dans le réglage courant (C-9) (3.17575ms)
✔ Environnement : enum des sections de l'outil MCP = SECTION_NAMES, alias du Microsoft Store reconnu (C-13, C-17) (0.386042ms)
✔ validateur : propriété héritée du prototype refusée (C-16) (0.073917ms)
✔ Environnement : résumé complet d'un rapport riche (MUT-11) (0.14525ms)
✔ Environnement : route — session partagée refusée, machine seule sans dossier, refresh et chemin validé transmis (MUT-2, MUT-5) (1.560291ms)
✔ Environnement : route — dossier refusé sans rapport, zones des sessions ouvertes (MUT2-1, MUT2-2, MUT2-14, MUT2-15) (2.5135ms)
✔ Environnement : expect vérifié sur le vrai envintel, fichier refusé (MUT2-3) (15.690625ms)
✔ Environnement : file d'analyses — le compteur redescend, borne exacte (MUT2-4) (8.22175ms)
✔ Environnement : ENOENT au lancement = absent, délai = timeout ; limitations des recommandations (MUT2-6, MUT2-7) (1.597292ms)
✔ Environnement : report — refresh transmis, pas d'analyse de projet hors sections, machine en erreur (MUT2-8) (3.7855ms)
✔ Environnement : PATH sans entrée vide, dossier neutre refusé s'il est peu sûr (MUT2-9, MUT2-10) (1.305125ms)
✔ Environnement : defaultRun — code de sortie, interruption, signal déjà interrompu (MUT2-11) (160.13725ms)
✔ envintel : hasCommand — catalogue via machine(), sinon présence sur le PATH des sessions sans rien lancer (4.974541ms)
ℹ tests 100
ℹ suites 0
ℹ pass 99
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 4925.415208
exit 0
```

## 4. node --test --test-force-exit --test-name-pattern="[Ee]xtension|[Cc]apacit|Environnement|Chantier|mémoire IA : outil de recherche" test/server.test.js test/party.test.js

Seul échec : « mémoire IA : outil de recherche », qui dépend d'une fiche IA créée par les tests précédents du fichier (« Rien trouvé. » à la ligne 232, après l'assertion de la liste des outils ligne 228, passée). Relancé dans le fichier complet en 5.
```
✔ Chantier : skills et rôles présents, avec les règles exigées par les stories (7.755291ms)
✔ Chantier 2.1 : niveau du chantier et cadrage PRD / UX (1.645042ms)
✔ Chantier (P1a) : environnement par l'outil de CSM d'abord, repli sur les commandes (0.310708ms)
✔ Chantier (P0) : capacités supplémentaires, environnement détecté, orchestration sobre et mesurée (3.685833ms)
✖ mémoire IA : outil de recherche pour Claude (MCP), jeton des hooks limité à la lecture de la mémoire (1900.1865ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (5445.913416ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (167.722667ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (2.590166ms)
✔ synchro : le type de session (extension) suit la session d’une machine à l’autre (86.726958ms)
✔ synchro : une extension importée ici s’installe sur les autres machines (et sa suppression aussi) (52.407875ms)
✔ synchro : une extension de plugin ne voyage qu’avec son plugin (jamais copiée seule) (33.725542ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (13.901166ms)
✔ Windows : jamais le script « claude » sans extension (erreur 193) ; .exe d’abord, sinon node + cli.js de npm (10.195791ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (1.706334ms)
✔ Skills et agents de CSM : plugin csm chargé avec Chantier, coupé seul par son réglage ; ligne de contexte (321.558833ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (323.106125ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2341.529791ms)
✔ audit : extensions — variables sensibles refusées, texte envoyé au terminal nettoyé (3.377083ms)
✔ audit : extension reçue d’une autre machine installée désactivée, sauf déjà activée ici à l’identique (6.267042ms)
✔ Environnement : route — jeton, dossier refusé, rapport conforme (3217.889666ms)
✔ Environnement : outil MCP par la même route, même règle de dossier (1218.740542ms)
✔ Capacités : route — jeton, jeton des hooks (session d’origine), dossier refusé, réponse conforme (17.040916ms)
✔ Capacités : outil MCP capacites — résumé (description non fiable citée) et JSON, dossier refusé, absent en collaboration (1222.989291ms)
ℹ tests 23
ℹ suites 0
ℹ pass 22
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 16639.823958

✖ failing tests:

test at test/server.test.js:207:1
✖ mémoire IA : outil de recherche pour Claude (MCP), jeton des hooks limité à la lecture de la mémoire (1900.1865ms)
  AssertionError [ERR_ASSERTION]: observation trouvée : Rien trouvé.
      at TestContext.<anonymous> (/Users/lilou/Projects/csm-p1b/test/server.test.js:232:10)
      at async Test.run (node:internal/test_runner/test:1069:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:332:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: true,
    operator: '=='
  }
exit 1
```

## 5. node --test --test-force-exit test/server.test.js (fichier complet, résumé)
```
✔ mémoire IA : outil de recherche pour Claude (MCP), jeton des hooks limité à la lecture de la mémoire (934.124042ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (5288.976459ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (163.768ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (2.572ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (12.069667ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (0.285625ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (323.52975ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2367.094333ms)
✔ Environnement : route — jeton, dossier refusé, rapport conforme (3206.672333ms)
✔ Environnement : outil MCP par la même route, même règle de dossier (1222.123625ms)
✔ Capacités : route — jeton, jeton des hooks (session d’origine), dossier refusé, réponse conforme (30.476708ms)
✔ Capacités : outil MCP capacites — résumé (description non fiable citée) et JSON, dossier refusé, absent en collaboration (1224.32425ms)
…
✔ Capacités : outil MCP capacites — résumé (description non fiable citée) et JSON, dossier refusé, absent en collaboration (1224.32425ms)
ℹ tests 207
ℹ suites 0
ℹ pass 207
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 393345.763333
exit 0
```
