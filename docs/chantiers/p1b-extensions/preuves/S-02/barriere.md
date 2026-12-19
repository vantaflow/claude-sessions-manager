# S-02 — barrière (sortie brute)

Date : 2026-12-19T23:29:18Z — branche feat/p1b-extensions, avant commit

## 1. npm run lint
```

> claude-sessions-manager@3.125.0 lint
> eslint server.js lib electron hook.js statusline.js bin


/Users/lilou/Projects/csm-p1b/lib/skills.js
  165:171  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/lib/sync.js
  1297:104  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/server.js
  1453:7  warning  Unused eslint-disable directive (no problems were reported from 'no-shadow')

✖ 3 problems (0 errors, 3 warnings)
  0 errors and 3 warnings potentially fixable with the `--fix` option.

code de sortie : 0
```

## 2. oxlint (fichiers modifiés)
```
lib/skills.js:82:21: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/extensions.js:29:67: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
lib/vault/index.js:62:97: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/vault/index.js:185:21: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/vault/index.js:431:38: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/vault/index.js:522:23: warning unicorn(no-useless-spread): Using a spread operator here creates a new array unnecessarily. help: `for…of` can iterate over iterable, it's unnecessary to convert to an array.
code de sortie : 0
```

Référence HEAD (avant S-02), mêmes fichiers : skills.js:82, extensions.js:29, vault/index.js:62, 185, 431, 522 — mêmes 6 avertissements, aucun nouveau.

## 3. node --test --test-force-exit test/engineering.test.js test/envintel.test.js test/skills.test.js test/vault.test.js
```
✔ extension sans bloc engineering : résultat identique à celui d’avant le lot (3.317916ms)
✔ motifs : normalisation et refus (0.69825ms)
✔ motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse) (1.245333ms)
✔ motifs : motifs pathologiques sur chemin long en moins de 50 ms (7.067916ms)
✔ bloc engineering valide : capacités normalisées et bornées (1.832125ms)
✔ bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré (0.766958ms)
✔ SEC-1 : agent d’un plugin → capacité confidentielle, sauf extension de ce même plugin qui déclare false (0.17575ms)
✔ SEC-2 : description et mots-clés sans caractères invisibles (format, privés, non attribués, sélecteurs) (0.226875ms)
✔ SEC-3 : id et variables de types stricts (0.321625ms)
✔ SEC-4 : message d’erreur du bloc nettoyé et borné (0.633375ms)
✔ export .csmx et synchro : listSyncExtensions / plain ne contiennent jamais engineering (2.6615ms)
✔ bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError (1.074209ms)
✔ extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc (5.559791ms)
✔ S-02 caractérisation : une importée prime sur l’extension de plugin de même id (comportement existant) (2.382667ms)
✔ S-02 masquage : shadows sur l’importée qui masque, maskedPluginExtensions() même importée désactivée (3.139667ms)
✔ S-02 déclencheurs : normWords sans casse ni accents, mots entiers (4.6565ms)
✔ S-02 déclencheurs : table (phase, fichiers, sensibilité, mots-clés, q tronqué) (0.835334ms)
✔ S-02 coffre : hasEnv vrai pour une variable appliquée ou le PAT du dossier, jamais de valeur (5.463834ms)
✔ S-02 agents : listAgents (dossier, personnel, plugin activé, livrés selon réglages) (5.930625ms)
✔ S-02 mcp : mcpNames (.claude.json racine et projet, .mcp.json du dossier, plugins activés), illisible → limitation (5.677375ms)
✔ S-02 capacités : agrégation, statut, manquants typés, aucune fuite, limitation connue, extension désactivée (10.349208ms)
✔ S-02 capacités : replis sans coffre ni envintel, coffre lent plafonné, variable vide refusée (54.971625ms)
✔ S-02 capacités : 30 capacités × 20 motifs pathologiques × 200 fichiers en moins de 2 s (265.423459ms)
✔ envintel : parseVersion garde la version seule (0.820083ms)
✔ envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15) (0.541291ms)
✔ envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21) (0.4575ms)
✔ envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d'abord (D-13) (1.177875ms)
✔ envintel : recherche asynchrone d'un programme (D-19) (7.604083ms)
✔ envintel : exécution sans shell, délai, programme introuvable (D-2) (235.411958ms)
✔ envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1) (160.674ms)
✔ envintel : absent, délai, erreur, exception, budget dépassé → jamais d'erreur (critère 2, D-16) (55.392958ms)
✔ envintel : aucune valeur d'environnement dans le rapport (critère 3) (163.936625ms)
✔ envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4) (3.750792ms)
﹣ envintel : Windows réel, .cmd sûr exécuté par cmd.exe (0.067959ms) # SKIP
✔ envintel : au plus 8 sondes en même temps (critère 5) (113.448291ms)
✔ envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23) (7.115ms)
✔ envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande (1.720959ms)
✔ envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1) (30.652625ms)
✔ envintel : parallelAgents d'après cœurs et RAM totale (D-22, critère 4) (0.104167ms)
✔ envintel : base de test sans aucune lecture de fichier (D-14) (0.349667ms)
✔ envintel : section projet — fichiers présents, empreinte, jamais le contenu (D-4, critère 1) (4.767167ms)
✔ envintel : cache projet — rien recalculé sans changement, seul le fichier changé est re-haché (D-6, D-18, critère 2) (5.659041ms)
✔ envintel : cache illisible ignoré et réécrit (critère 2) (29.903459ms)
✔ envintel : cache machine — PATH changé, 1 h, disque, date future, résultat incomplet (D-6, H-5) (38.542417ms)
✔ envintel : refresh au plus une fois par minute (D-23, critère 5) (6.288375ms)
✔ envintel : WebKit de Playwright repéré sans lancement (1.875542ms)
✔ envintel : mutation installée → proposée → limitation, Docker jamais par défaut (D-7, critère 3) (21.008375ms)
✔ envintel : E2E Chrome > Edge > Firefox > WebKit, Safari jamais ; autres champs (D-7, critères 1, 3, 4) (0.287208ms)
✔ envintel : dépôt piégé — lien vers /dev/zero, nombreux fichiers (SEC-1, SEC-2 de S-02) (16.175167ms)
✔ envintel : validateur minimal — refuse ce qu'il doit, strict sur les mots-clés (D-20) (0.821667ms)
✔ envintel : schéma lisible, 2020-12, entièrement pris en charge, api.engineering = 1 (critère 1) (0.149792ms)
✔ envintel : rapport conforme aussi dans les cas dégradés, copie isolée du cache (critère 1) (34.209584ms)
✔ envintel : rapport réel de cette machine et de ce dépôt, conforme au contrat (critère 1) (2632.577542ms)
✔ envintel : rapports invalides refusés — champ manquant, statut inconnu, propriété inconnue, chemin absolu (critère 2) (6.055416ms)
✔ envintel : environment.d.ts déclare chaque propriété obligatoire du schéma (critère 3) (0.683833ms)
✔ tests du projet : caractérisation de detect (package.json, justfile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) (10.201792ms)
✔ tests du projet : lib/tests.js ne charge jamais envintel (sens unique, D-11) (0.171041ms)
✔ Environnement : allowedDir — sous le dossier personnel, dossier de session, refus identiques (D-8, D-17) (4.357708ms)
✔ Environnement : sections filtrées, rapport toujours conforme (3.14375ms)
✔ Environnement : résumé lisible sans chemin (2.444791ms)
✔ Environnement : cache DATA/envintel jamais synchronisé ni exporté (0.5655ms)
✔ Environnement : noms de fichiers piégés écartés, dossier changé après contrôle refusé (SEC-1, SEC-3 de S-04) (2.115583ms)
✔ Environnement : allowedDir — parent direct, zone UNC, bornes de longueur et de type (MUT-1, MUT-3, MUT-4) (0.905667ms)
✔ tests du projet : liens suivis, fichier trop gros ou spécial jamais lu (C-1, C-2, MUT-6) (6.316458ms)
✔ Environnement : commande de test et PIT seulement si leur outil est installé (C-3) (0.266292ms)
✔ Environnement : fichiers .NET aux noms avec espace rendus et surveillés, cache invalidé (C-4, C-5, C-15) (20.029958ms)
✔ Environnement : souche java de macOS non lancée sans JDK, version java lue sur stderr (C-7, MUT-9) (2.408416ms)
✔ Environnement : arguments de version du catalogue, ancrage des motifs (MUT-12) (2.712459ms)
✔ Environnement : bornes du refresh, clé machine jamais évincée, détections simultanées mises en commun (MUT-8, MUT-13) (290.561667ms)
✔ Environnement : budget dépassé — aucune recherche pour les sondes en attente, file d'analyses bornée (C-20, C-23) (249.691583ms)
✔ Environnement : machine() rend une copie, jamais le cache (C-21) (1.791667ms)
✔ Environnement : PIT selon la taille exacte du fichier, readRegular refuse le trop gros (MUT-7) (4.433042ms)
✔ Environnement : dossier neutre des sondes dans les données de CSM, réutilisé seulement s'il est sûr (C-14) (0.366041ms)
✔ Environnement : outils de CSM pris dans le réglage courant (C-9) (2.867708ms)
✔ Environnement : enum des sections de l'outil MCP = SECTION_NAMES, alias du Microsoft Store reconnu (C-13, C-17) (0.393625ms)
✔ validateur : propriété héritée du prototype refusée (C-16) (0.078458ms)
✔ Environnement : résumé complet d'un rapport riche (MUT-11) (0.149ms)
✔ Environnement : route — session partagée refusée, machine seule sans dossier, refresh et chemin validé transmis (MUT-2, MUT-5) (2.616375ms)
✔ Environnement : route — dossier refusé sans rapport, zones des sessions ouvertes (MUT2-1, MUT2-2, MUT2-14, MUT2-15) (4.480208ms)
✔ Environnement : expect vérifié sur le vrai envintel, fichier refusé (MUT2-3) (14.292792ms)
✔ Environnement : file d'analyses — le compteur redescend, borne exacte (MUT2-4) (9.113333ms)
✔ Environnement : ENOENT au lancement = absent, délai = timeout ; limitations des recommandations (MUT2-6, MUT2-7) (1.569333ms)
✔ Environnement : report — refresh transmis, pas d'analyse de projet hors sections, machine en erreur (MUT2-8) (3.786625ms)
✔ Environnement : PATH sans entrée vide, dossier neutre refusé s'il est peu sûr (MUT2-9, MUT2-10) (1.399042ms)
✔ Environnement : defaultRun — code de sortie, interruption, signal déjà interrompu (MUT2-11) (162.050875ms)
✔ envintel : hasCommand — catalogue via machine(), sinon présence sur le PATH des sessions sans rien lancer (2.903792ms)
✔ en-tête YAML : guillemets échappés et bloc replié (1.187292ms)
✔ sources, commandes d’appel et descriptions (2.102375ms)
✔ sans dossier, et plugin réactivé par les réglages du dossier (6.455875ms)
✔ valeurs : enregistrées hors des métadonnées, relues, retirées (7.634375ms)
✔ organisation Azure DevOps : https, ssh, visualstudio.com, worktree, sans remote (7.753708ms)
✔ vérification d’un PAT : accepté, refusé (401, 203 vers la connexion), réseau coupé (0.530791ms)
coffre : coffre illisible (vault-values.json abîmé ; copie dans vault-values.json.bak)
✔ sessions : secrets du coffre donnés par variable (PAT rangé en « secret » compris) et listés dans le contexte, sans valeur (210.78425ms)
✔ back-office : code TOTP du moment (RFC 6238) calculé avec le secret du coffre, jamais le secret (0.637083ms)
✔ coffre : valeurs relues après un premier échec au démarrage (PowerShell lent), plus de « PAT inconnu » (53.52975ms)
✔ contexte des sessions : Chantier disponible à la demande, jamais proposé d’office ; coupé, seule sa ligne disparaît (0.327334ms)
ℹ tests 96
ℹ suites 0
ℹ pass 95
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 4441.263958
code de sortie : 0
```

## 4. node --test --test-force-exit --test-name-pattern="[Ee]xtension|[Cc]apacit|Chantier" test/server.test.js test/party.test.js
```
✔ Chantier : skills et rôles présents, avec les règles exigées par les stories (6.020417ms)
✔ Chantier 2.1 : niveau du chantier et cadrage PRD / UX (1.430417ms)
✔ Chantier (P1a) : environnement par l'outil de CSM d'abord, repli sur les commandes (0.24675ms)
✔ Chantier (P0) : capacités supplémentaires, environnement détecté, orchestration sobre et mesurée (3.187792ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (7032.362708ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (173.456209ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (2.509542ms)
✔ synchro : le type de session (extension) suit la session d’une machine à l’autre (91.11675ms)
✔ synchro : une extension importée ici s’installe sur les autres machines (et sa suppression aussi) (50.019042ms)
✔ synchro : une extension de plugin ne voyage qu’avec son plugin (jamais copiée seule) (30.40175ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (12.352209ms)
✔ Windows : jamais le script « claude » sans extension (erreur 193) ; .exe d’abord, sinon node + cli.js de npm (8.792333ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (1.762208ms)
✔ Skills et agents de CSM : plugin csm chargé avec Chantier, coupé seul par son réglage ; ligne de contexte (318.781208ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (322.132ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2345.102709ms)
✔ audit : extensions — variables sensibles refusées, texte envoyé au terminal nettoyé (3.217292ms)
✔ audit : extension reçue d’une autre machine installée désactivée, sauf déjà activée ici à l’identique (4.270291ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10481.192667
code de sortie : 0
```

# Après corrections de sécurité (SEC-1, approbation .mcp.json, SEC-2)

Date : 2026-12-19T23:35:41Z — branche feat/p1b-extensions, avant commit

## 1. npm run lint
```

> claude-sessions-manager@3.125.0 lint
> eslint server.js lib electron hook.js statusline.js bin


/Users/lilou/Projects/csm-p1b/lib/skills.js
  171:171  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/lib/sync.js
  1297:104  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/server.js
  1453:7  warning  Unused eslint-disable directive (no problems were reported from 'no-shadow')

✖ 3 problems (0 errors, 3 warnings)
  0 errors and 3 warnings potentially fixable with the `--fix` option.

code de sortie : 0
```

## 2. oxlint (fichiers modifiés)
```
lib/vault/index.js:62:97: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/vault/index.js:185:21: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/vault/index.js:431:38: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/vault/index.js:522:23: warning unicorn(no-useless-spread): Using a spread operator here creates a new array unnecessarily. help: `for…of` can iterate over iterable, it's unnecessary to convert to an array.
lib/skills.js:87:21: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
lib/extensions.js:29:67: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
code de sortie : 0
```

## 3. node --test --test-force-exit test/engineering.test.js test/envintel.test.js test/skills.test.js test/vault.test.js
```
✔ extension sans bloc engineering : résultat identique à celui d’avant le lot (4.598167ms)
✔ motifs : normalisation et refus (0.865583ms)
✔ motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse) (1.191625ms)
✔ motifs : motifs pathologiques sur chemin long en moins de 50 ms (9.517375ms)
✔ bloc engineering valide : capacités normalisées et bornées (2.095042ms)
✔ bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré (0.213709ms)
✔ SEC-1 : agent d’un plugin → capacité confidentielle, sauf extension de ce même plugin qui déclare false (0.131209ms)
✔ SEC-2 : description et mots-clés sans caractères invisibles (format, privés, non attribués, sélecteurs) (0.233334ms)
✔ SEC-3 : id et variables de types stricts (0.18525ms)
✔ SEC-4 : message d’erreur du bloc nettoyé et borné (0.640208ms)
✔ export .csmx et synchro : listSyncExtensions / plain ne contiennent jamais engineering (17.679416ms)
✔ bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError (0.954167ms)
✔ extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc (6.4385ms)
✔ S-02 caractérisation : une importée prime sur l’extension de plugin de même id (comportement existant) (3.98325ms)
✔ S-02 masquage : shadows sur l’importée qui masque, maskedPluginExtensions() même importée désactivée (9.606ms)
✔ S-02 déclencheurs : normWords sans casse ni accents, mots entiers (5.317625ms)
✔ S-02 déclencheurs : table (phase, fichiers, sensibilité, mots-clés, q tronqué) (0.861541ms)
✔ S-02 coffre : hasEnv vrai pour une variable appliquée ou le PAT du dossier, jamais de valeur (7.929709ms)
✔ S-02 agents : listAgents (dossier, personnel, plugin activé, livrés selon réglages) (11.438334ms)
✔ S-02 mcp : mcpNames (.claude.json racine et projet, .mcp.json du dossier, plugins activés), illisible → limitation (10.103167ms)
✔ S-02 capacités : agrégation, statut, manquants typés, aucune fuite, limitation connue, extension désactivée (18.1995ms)
✔ S-02 capacités : replis sans coffre ni envintel, coffre lent plafonné, variable vide refusée (59.43625ms)
✔ S-02 capacités : 30 capacités × 20 motifs pathologiques × 200 fichiers en moins de 2 s (231.914958ms)
✔ SEC-1 lecteur borné : fichier ordinaire seulement, taille bornée, liens refusés sur demande, jamais bloquant (8.10625ms)
✔ SEC-1 : .mcp.json, réglages et agents du dossier piégés (/dev/zero, FIFO, 300 Kio) ignorés en moins d’1 s, limitation sans chemin (36.731833ms)
✔ statut : un serveur du .mcp.json du dossier ne compte que s’il est approuvé (4.819875ms)
✔ SEC-2 : globs compilés une fois, budget de 100 000 comparaisons fichier × motif par appel, limitation au-delà (100.431875ms)
✔ envintel : parseVersion garde la version seule (18.660042ms)
✔ envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15) (0.785708ms)
✔ envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21) (0.366792ms)
✔ envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d'abord (D-13) (2.528459ms)
✔ envintel : recherche asynchrone d'un programme (D-19) (6.304209ms)
✔ envintel : exécution sans shell, délai, programme introuvable (D-2) (241.813583ms)
✔ envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1) (672.672ms)
✔ envintel : absent, délai, erreur, exception, budget dépassé → jamais d'erreur (critère 2, D-16) (57.986125ms)
✔ envintel : aucune valeur d'environnement dans le rapport (critère 3) (199.962417ms)
✔ envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4) (7.016375ms)
﹣ envintel : Windows réel, .cmd sûr exécuté par cmd.exe (0.08725ms) # SKIP
✔ envintel : au plus 8 sondes en même temps (critère 5) (115.495458ms)
✔ envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23) (18.960708ms)
✔ envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande (5.52225ms)
✔ envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1) (62.101458ms)
✔ envintel : parallelAgents d'après cœurs et RAM totale (D-22, critère 4) (0.199375ms)
✔ envintel : base de test sans aucune lecture de fichier (D-14) (0.838583ms)
✔ envintel : section projet — fichiers présents, empreinte, jamais le contenu (D-4, critère 1) (13.222333ms)
✔ envintel : cache projet — rien recalculé sans changement, seul le fichier changé est re-haché (D-6, D-18, critère 2) (17.724792ms)
✔ envintel : cache illisible ignoré et réécrit (critère 2) (50.893625ms)
✔ envintel : cache machine — PATH changé, 1 h, disque, date future, résultat incomplet (D-6, H-5) (58.48225ms)
✔ envintel : refresh au plus une fois par minute (D-23, critère 5) (11.161833ms)
✔ envintel : WebKit de Playwright repéré sans lancement (4.451ms)
✔ envintel : mutation installée → proposée → limitation, Docker jamais par défaut (D-7, critère 3) (36.615041ms)
✔ envintel : E2E Chrome > Edge > Firefox > WebKit, Safari jamais ; autres champs (D-7, critères 1, 3, 4) (1.202584ms)
✔ envintel : dépôt piégé — lien vers /dev/zero, nombreux fichiers (SEC-1, SEC-2 de S-02) (28.304792ms)
✔ envintel : validateur minimal — refuse ce qu'il doit, strict sur les mots-clés (D-20) (0.963958ms)
✔ envintel : schéma lisible, 2020-12, entièrement pris en charge, api.engineering = 1 (critère 1) (0.173625ms)
✔ envintel : rapport conforme aussi dans les cas dégradés, copie isolée du cache (critère 1) (39.57675ms)
✔ envintel : rapport réel de cette machine et de ce dépôt, conforme au contrat (critère 1) (3764.838583ms)
✔ envintel : rapports invalides refusés — champ manquant, statut inconnu, propriété inconnue, chemin absolu (critère 2) (6.769791ms)
✔ envintel : environment.d.ts déclare chaque propriété obligatoire du schéma (critère 3) (0.713583ms)
✔ tests du projet : caractérisation de detect (package.json, justfile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) (34.558208ms)
✔ tests du projet : lib/tests.js ne charge jamais envintel (sens unique, D-11) (0.236833ms)
✔ Environnement : allowedDir — sous le dossier personnel, dossier de session, refus identiques (D-8, D-17) (10.536041ms)
✔ Environnement : sections filtrées, rapport toujours conforme (6.983875ms)
✔ Environnement : résumé lisible sans chemin (7.365ms)
✔ Environnement : cache DATA/envintel jamais synchronisé ni exporté (0.775041ms)
✔ Environnement : noms de fichiers piégés écartés, dossier changé après contrôle refusé (SEC-1, SEC-3 de S-04) (5.114041ms)
✔ Environnement : allowedDir — parent direct, zone UNC, bornes de longueur et de type (MUT-1, MUT-3, MUT-4) (1.6395ms)
✔ tests du projet : liens suivis, fichier trop gros ou spécial jamais lu (C-1, C-2, MUT-6) (11.221417ms)
✔ Environnement : commande de test et PIT seulement si leur outil est installé (C-3) (0.308375ms)
✔ Environnement : fichiers .NET aux noms avec espace rendus et surveillés, cache invalidé (C-4, C-5, C-15) (34.924375ms)
✔ Environnement : souche java de macOS non lancée sans JDK, version java lue sur stderr (C-7, MUT-9) (3.11375ms)
✔ Environnement : arguments de version du catalogue, ancrage des motifs (MUT-12) (8.601375ms)
✔ Environnement : bornes du refresh, clé machine jamais évincée, détections simultanées mises en commun (MUT-8, MUT-13) (364.314709ms)
✔ Environnement : budget dépassé — aucune recherche pour les sondes en attente, file d'analyses bornée (C-20, C-23) (300.092583ms)
✔ Environnement : machine() rend une copie, jamais le cache (C-21) (4.977125ms)
✔ Environnement : PIT selon la taille exacte du fichier, readRegular refuse le trop gros (MUT-7) (18.706166ms)
✔ Environnement : dossier neutre des sondes dans les données de CSM, réutilisé seulement s'il est sûr (C-14) (2.952042ms)
✔ Environnement : outils de CSM pris dans le réglage courant (C-9) (11.100583ms)
✔ Environnement : enum des sections de l'outil MCP = SECTION_NAMES, alias du Microsoft Store reconnu (C-13, C-17) (0.537459ms)
✔ validateur : propriété héritée du prototype refusée (C-16) (0.10275ms)
✔ Environnement : résumé complet d'un rapport riche (MUT-11) (0.200208ms)
✔ Environnement : route — session partagée refusée, machine seule sans dossier, refresh et chemin validé transmis (MUT-2, MUT-5) (4.652959ms)
✔ Environnement : route — dossier refusé sans rapport, zones des sessions ouvertes (MUT2-1, MUT2-2, MUT2-14, MUT2-15) (13.466666ms)
✔ Environnement : expect vérifié sur le vrai envintel, fichier refusé (MUT2-3) (31.707041ms)
✔ Environnement : file d'analyses — le compteur redescend, borne exacte (MUT2-4) (31.658166ms)
✔ Environnement : ENOENT au lancement = absent, délai = timeout ; limitations des recommandations (MUT2-6, MUT2-7) (4.832291ms)
✔ Environnement : report — refresh transmis, pas d'analyse de projet hors sections, machine en erreur (MUT2-8) (20.5165ms)
✔ Environnement : PATH sans entrée vide, dossier neutre refusé s'il est peu sûr (MUT2-9, MUT2-10) (5.543458ms)
✔ Environnement : defaultRun — code de sortie, interruption, signal déjà interrompu (MUT2-11) (168.567875ms)
✔ envintel : hasCommand — catalogue via machine(), sinon présence sur le PATH des sessions sans rien lancer (7.043209ms)
✔ en-tête YAML : guillemets échappés et bloc replié (1.223791ms)
✔ sources, commandes d’appel et descriptions (2.164958ms)
✔ sans dossier, et plugin réactivé par les réglages du dossier (6.710833ms)
✔ valeurs : enregistrées hors des métadonnées, relues, retirées (10.410917ms)
✔ organisation Azure DevOps : https, ssh, visualstudio.com, worktree, sans remote (8.312541ms)
✔ vérification d’un PAT : accepté, refusé (401, 203 vers la connexion), réseau coupé (0.6265ms)
coffre : coffre illisible (vault-values.json abîmé ; copie dans vault-values.json.bak)
✔ sessions : secrets du coffre donnés par variable (PAT rangé en « secret » compris) et listés dans le contexte, sans valeur (214.37775ms)
✔ back-office : code TOTP du moment (RFC 6238) calculé avec le secret du coffre, jamais le secret (1.687959ms)
✔ coffre : valeurs relues après un premier échec au démarrage (PowerShell lent), plus de « PAT inconnu » (56.496917ms)
✔ contexte des sessions : Chantier disponible à la demande, jamais proposé d’office ; coupé, seule sa ligne disparaît (0.436584ms)
ℹ tests 100
ℹ suites 0
ℹ pass 99
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 6633.228917
code de sortie : 0
```

## 4. node --test --test-force-exit --test-name-pattern="[Ee]xtension|[Cc]apacit|Chantier" test/server.test.js test/party.test.js
```
✔ Chantier : skills et rôles présents, avec les règles exigées par les stories (8.147958ms)
✔ Chantier 2.1 : niveau du chantier et cadrage PRD / UX (1.793666ms)
✔ Chantier (P1a) : environnement par l'outil de CSM d'abord, repli sur les commandes (0.337917ms)
✔ Chantier (P0) : capacités supplémentaires, environnement détecté, orchestration sobre et mesurée (6.69475ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (15946.425791ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (163.733541ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (3.0505ms)
✔ synchro : le type de session (extension) suit la session d’une machine à l’autre (168.550708ms)
✔ synchro : une extension importée ici s’installe sur les autres machines (et sa suppression aussi) (72.474667ms)
✔ synchro : une extension de plugin ne voyage qu’avec son plugin (jamais copiée seule) (41.25825ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (17.774541ms)
✔ Windows : jamais le script « claude » sans extension (erreur 193) ; .exe d’abord, sinon node + cli.js de npm (15.350666ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (2.104625ms)
✔ Skills et agents de CSM : plugin csm chargé avec Chantier, coupé seul par son réglage ; ligne de contexte (322.233667ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (323.194583ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2655.7875ms)
✔ audit : extensions — variables sensibles refusées, texte envoyé au terminal nettoyé (6.887125ms)
✔ audit : extension reçue d’une autre machine installée désactivée, sauf déjà activée ici à l’identique (9.984708ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 19872.246875
code de sortie : 0
```

## 5. node --test --test-force-exit --test-name-pattern="tests du projet" test/server.test.js (detect, lecteur déplacé)
```
✔ tests du projet : commande reconnue, échec puis réussite, commande choisie par dossier, arrêt (10684.277ms)
✔ tests du projet : reconnaissance de la commande selon le projet (7.136875ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10822.67025
code de sortie : 0
```
