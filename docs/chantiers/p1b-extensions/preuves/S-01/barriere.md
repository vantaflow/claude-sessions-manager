# S-01 — barrière (sorties brutes, 2026-12-19 23:15, macOS, node v24.3.0)

## 1. `npm run lint`
```

> claude-sessions-manager@3.125.0 lint
> eslint server.js lib electron hook.js statusline.js bin


/Users/lilou/Projects/csm-p1b/lib/skills.js
  153:171  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/lib/sync.js
  1297:104  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/server.js
  1453:7  warning  Unused eslint-disable directive (no problems were reported from 'no-shadow')

✖ 3 problems (0 errors, 3 warnings)
  0 errors and 3 warnings potentially fixable with the `--fix` option.

exit=0
```

## 2. `oxlint lib/glob.js lib/extensions.js test/engineering.test.js`

Avertissement unique : termText (ligne 28 avant le lot, 29 après), déjà présent sur HEAD ; aucun nouveau.
```
lib/extensions.js:29:67: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
exit=0
```

## 3. `node --test --test-force-exit test/engineering.test.js test/envintel.test.js`
```
✔ extension sans bloc engineering : résultat identique à celui d’avant le lot (3.333833ms)
✔ motifs : normalisation et refus (0.680417ms)
✔ motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse) (0.573459ms)
✔ motifs : motifs pathologiques sur chemin long en moins de 50 ms (5.519ms)
✔ bloc engineering valide : capacités normalisées et bornées (1.264666ms)
✔ bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré (0.148375ms)
✔ bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError (0.635667ms)
✔ extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc (6.279666ms)
✔ envintel : parseVersion garde la version seule (0.769375ms)
✔ envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15) (0.530625ms)
✔ envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21) (0.251541ms)
✔ envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d'abord (D-13) (1.258334ms)
✔ envintel : recherche asynchrone d'un programme (D-19) (4.742916ms)
✔ envintel : exécution sans shell, délai, programme introuvable (D-2) (231.162917ms)
✔ envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1) (410.48125ms)
✔ envintel : absent, délai, erreur, exception, budget dépassé → jamais d'erreur (critère 2, D-16) (55.590667ms)
✔ envintel : aucune valeur d'environnement dans le rapport (critère 3) (200.877875ms)
✔ envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4) (5.894542ms)
﹣ envintel : Windows réel, .cmd sûr exécuté par cmd.exe (0.117542ms) # SKIP
✔ envintel : au plus 8 sondes en même temps (critère 5) (117.751458ms)
✔ envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23) (16.486ms)
✔ envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande (3.548333ms)
✔ envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1) (47.305083ms)
✔ envintel : parallelAgents d'après cœurs et RAM totale (D-22, critère 4) (0.126375ms)
✔ envintel : base de test sans aucune lecture de fichier (D-14) (0.434292ms)
✔ envintel : section projet — fichiers présents, empreinte, jamais le contenu (D-4, critère 1) (5.158334ms)
✔ envintel : cache projet — rien recalculé sans changement, seul le fichier changé est re-haché (D-6, D-18, critère 2) (5.249542ms)
✔ envintel : cache illisible ignoré et réécrit (critère 2) (29.993625ms)
✔ envintel : cache machine — PATH changé, 1 h, disque, date future, résultat incomplet (D-6, H-5) (38.532375ms)
✔ envintel : refresh au plus une fois par minute (D-23, critère 5) (6.048541ms)
✔ envintel : WebKit de Playwright repéré sans lancement (1.895958ms)
✔ envintel : mutation installée → proposée → limitation, Docker jamais par défaut (D-7, critère 3) (21.1165ms)
✔ envintel : E2E Chrome > Edge > Firefox > WebKit, Safari jamais ; autres champs (D-7, critères 1, 3, 4) (0.257917ms)
✔ envintel : dépôt piégé — lien vers /dev/zero, nombreux fichiers (SEC-1, SEC-2 de S-02) (14.886375ms)
✔ envintel : validateur minimal — refuse ce qu'il doit, strict sur les mots-clés (D-20) (0.775375ms)
✔ envintel : schéma lisible, 2020-12, entièrement pris en charge, api.engineering = 1 (critère 1) (0.152042ms)
✔ envintel : rapport conforme aussi dans les cas dégradés, copie isolée du cache (critère 1) (34.207291ms)
✔ envintel : rapport réel de cette machine et de ce dépôt, conforme au contrat (critère 1) (2663.26225ms)
✔ envintel : rapports invalides refusés — champ manquant, statut inconnu, propriété inconnue, chemin absolu (critère 2) (5.870834ms)
✔ envintel : environment.d.ts déclare chaque propriété obligatoire du schéma (critère 3) (0.82675ms)
✔ tests du projet : caractérisation de detect (package.json, justfile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) (9.510791ms)
✔ tests du projet : lib/tests.js ne charge jamais envintel (sens unique, D-11) (0.113916ms)
✔ Environnement : allowedDir — sous le dossier personnel, dossier de session, refus identiques (D-8, D-17) (2.649667ms)
✔ Environnement : sections filtrées, rapport toujours conforme (3.745042ms)
✔ Environnement : résumé lisible sans chemin (2.68375ms)
✔ Environnement : cache DATA/envintel jamais synchronisé ni exporté (0.580208ms)
✔ Environnement : noms de fichiers piégés écartés, dossier changé après contrôle refusé (SEC-1, SEC-3 de S-04) (1.743625ms)
✔ Environnement : allowedDir — parent direct, zone UNC, bornes de longueur et de type (MUT-1, MUT-3, MUT-4) (1.0035ms)
✔ tests du projet : liens suivis, fichier trop gros ou spécial jamais lu (C-1, C-2, MUT-6) (5.959083ms)
✔ Environnement : commande de test et PIT seulement si leur outil est installé (C-3) (0.270291ms)
✔ Environnement : fichiers .NET aux noms avec espace rendus et surveillés, cache invalidé (C-4, C-5, C-15) (23.465708ms)
✔ Environnement : souche java de macOS non lancée sans JDK, version java lue sur stderr (C-7, MUT-9) (2.535084ms)
✔ Environnement : arguments de version du catalogue, ancrage des motifs (MUT-12) (2.681916ms)
✔ Environnement : bornes du refresh, clé machine jamais évincée, détections simultanées mises en commun (MUT-8, MUT-13) (310.641125ms)
✔ Environnement : budget dépassé — aucune recherche pour les sondes en attente, file d'analyses bornée (C-20, C-23) (251.408833ms)
✔ Environnement : machine() rend une copie, jamais le cache (C-21) (1.832584ms)
✔ Environnement : PIT selon la taille exacte du fichier, readRegular refuse le trop gros (MUT-7) (5.6675ms)
✔ Environnement : dossier neutre des sondes dans les données de CSM, réutilisé seulement s'il est sûr (C-14) (0.365791ms)
✔ Environnement : outils de CSM pris dans le réglage courant (C-9) (2.771ms)
✔ Environnement : enum des sections de l'outil MCP = SECTION_NAMES, alias du Microsoft Store reconnu (C-13, C-17) (0.369542ms)
✔ validateur : propriété héritée du prototype refusée (C-16) (0.074ms)
✔ Environnement : résumé complet d'un rapport riche (MUT-11) (0.149291ms)
✔ Environnement : route — session partagée refusée, machine seule sans dossier, refresh et chemin validé transmis (MUT-2, MUT-5) (2.845041ms)
✔ Environnement : route — dossier refusé sans rapport, zones des sessions ouvertes (MUT2-1, MUT2-2, MUT2-14, MUT2-15) (2.574291ms)
✔ Environnement : expect vérifié sur le vrai envintel, fichier refusé (MUT2-3) (14.950583ms)
✔ Environnement : file d'analyses — le compteur redescend, borne exacte (MUT2-4) (8.942583ms)
✔ Environnement : ENOENT au lancement = absent, délai = timeout ; limitations des recommandations (MUT2-6, MUT2-7) (1.524042ms)
✔ Environnement : report — refresh transmis, pas d'analyse de projet hors sections, machine en erreur (MUT2-8) (3.860291ms)
✔ Environnement : PATH sans entrée vide, dossier neutre refusé s'il est peu sûr (MUT2-9, MUT2-10) (1.418917ms)
✔ Environnement : defaultRun — code de sortie, interruption, signal déjà interrompu (MUT2-11) (157.461375ms)
ℹ tests 70
ℹ suites 0
ℹ pass 69
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 4795.623625
exit=0
```

## 4. `node --test --test-force-exit --test-name-pattern="[Ee]xtension|[Cc]apacit|Chantier" test/server.test.js test/party.test.js`
```
✔ Chantier : skills et rôles présents, avec les règles exigées par les stories (8.048958ms)
✔ Chantier 2.1 : niveau du chantier et cadrage PRD / UX (1.670417ms)
✔ Chantier (P1a) : environnement par l'outil de CSM d'abord, repli sur les commandes (0.298583ms)
✔ Chantier (P0) : capacités supplémentaires, environnement détecté, orchestration sobre et mesurée (3.259959ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (6715.727042ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (167.973833ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (2.305584ms)
✔ synchro : le type de session (extension) suit la session d’une machine à l’autre (86.07675ms)
✔ synchro : une extension importée ici s’installe sur les autres machines (et sa suppression aussi) (54.573209ms)
✔ synchro : une extension de plugin ne voyage qu’avec son plugin (jamais copiée seule) (30.552916ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (12.696625ms)
✔ Windows : jamais le script « claude » sans extension (erreur 193) ; .exe d’abord, sinon node + cli.js de npm (8.623334ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (1.243833ms)
✔ Skills et agents de CSM : plugin csm chargé avec Chantier, coupé seul par son réglage ; ligne de contexte (320.766291ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (319.514875ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2308.325291ms)
✔ audit : extensions — variables sensibles refusées, texte envoyé au terminal nettoyé (3.572833ms)
✔ audit : extension reçue d’une autre machine installée désactivée, sauf déjà activée ici à l’identique (4.504292ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10127.4375
exit=0
```

## Après corrections de sécurité (2026-12-19 23:19, macOS, node v24.3.0)

### 1. `npm run lint`
```

> claude-sessions-manager@3.125.0 lint
> eslint server.js lib electron hook.js statusline.js bin


/Users/lilou/Projects/csm-p1b/lib/skills.js
  153:171  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/lib/sync.js
  1297:104  warning  Unused eslint-disable directive (no problems were reported from 'no-control-regex')

/Users/lilou/Projects/csm-p1b/server.js
  1453:7  warning  Unused eslint-disable directive (no problems were reported from 'no-shadow')

✖ 3 problems (0 errors, 3 warnings)
  0 errors and 3 warnings potentially fixable with the `--fix` option.

exit=0
```

### 2. `oxlint lib/glob.js lib/extensions.js test/engineering.test.js`

Avertissement unique : termText, déjà présent sur HEAD avant le lot.
```
lib/extensions.js:29:67: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
exit=0
```

### 3. `node --test --test-force-exit test/engineering.test.js test/envintel.test.js`
```
✔ extension sans bloc engineering : résultat identique à celui d’avant le lot (4.020625ms)
✔ motifs : normalisation et refus (0.724042ms)
✔ motifs : sémantique (*, **, ?, fichiers cachés, chemins Windows, casse) (0.585208ms)
✔ motifs : motifs pathologiques sur chemin long en moins de 50 ms (5.689875ms)
✔ bloc engineering valide : capacités normalisées et bornées (1.834209ms)
✔ bloc engineering : confidential vrai par défaut pour un plugin, faux pour une importée, sauf déclaré (0.1845ms)
✔ SEC-1 : agent d’un plugin → capacité confidentielle, sauf extension de ce même plugin qui déclare false (0.12875ms)
✔ SEC-2 : description et mots-clés sans caractères invisibles (format, privés, non attribués, sélecteurs) (0.186791ms)
✔ SEC-3 : id et variables de types stricts (0.201542ms)
✔ SEC-4 : message d’erreur du bloc nettoyé et borné (0.565416ms)
✔ export .csmx et synchro : listSyncExtensions / plain ne contiennent jamais engineering (3.183084ms)
✔ bloc engineering invalide : seul le bloc est ignoré, message ciblé dans engineeringError (0.730791ms)
✔ extensions : bloc chargé (plugin confidentiel, importée non), fichier écrit sans engineeringError, synchro sans bloc (4.761875ms)
✔ envintel : parseVersion garde la version seule (0.831708ms)
✔ envintel : chemin de .cmd exécutable seulement sans caractère dangereux (D-15) (0.542083ms)
✔ envintel : catalogue gelé, arguments constants, sans Sonar (D-3, D-15, D-21) (0.259ms)
✔ envintel : PATH des sondes enrichi, dédoublonné, PATH du serveur d'abord (D-13) (1.24725ms)
✔ envintel : recherche asynchrone d'un programme (D-19) (5.184666ms)
✔ envintel : exécution sans shell, délai, programme introuvable (D-2) (233.421625ms)
✔ envintel : un vrai outil donne présence et version, sans aucun chemin (critère 1) (378.228458ms)
✔ envintel : absent, délai, erreur, exception, budget dépassé → jamais d'erreur (critère 2, D-16) (56.786ms)
✔ envintel : aucune valeur d'environnement dans le rapport (critère 3) (160.963792ms)
✔ envintel : Windows simulé, .cmd au chemin risqué jamais exécuté (critère 4) (2.520916ms)
﹣ envintel : Windows réel, .cmd sûr exécuté par cmd.exe (0.044959ms) # SKIP
✔ envintel : au plus 8 sondes en même temps (critère 5) (111.21775ms)
✔ envintel : navigateurs par emplacement, Safari seulement sous macOS (H-6, D-23) (9.786167ms)
✔ envintel : souche Xcode de /usr/bin non lancée sans outils de ligne de commande (2.33675ms)
✔ envintel : sondes dans un dossier neutre, PATH relatif ignoré, aucun téléchargement (SEC-1) (36.9125ms)
✔ envintel : parallelAgents d'après cœurs et RAM totale (D-22, critère 4) (0.113333ms)
✔ envintel : base de test sans aucune lecture de fichier (D-14) (0.371917ms)
✔ envintel : section projet — fichiers présents, empreinte, jamais le contenu (D-4, critère 1) (4.561458ms)
✔ envintel : cache projet — rien recalculé sans changement, seul le fichier changé est re-haché (D-6, D-18, critère 2) (4.952292ms)
✔ envintel : cache illisible ignoré et réécrit (critère 2) (28.680959ms)
✔ envintel : cache machine — PATH changé, 1 h, disque, date future, résultat incomplet (D-6, H-5) (39.7425ms)
✔ envintel : refresh au plus une fois par minute (D-23, critère 5) (5.908959ms)
✔ envintel : WebKit de Playwright repéré sans lancement (1.907375ms)
✔ envintel : mutation installée → proposée → limitation, Docker jamais par défaut (D-7, critère 3) (20.95425ms)
✔ envintel : E2E Chrome > Edge > Firefox > WebKit, Safari jamais ; autres champs (D-7, critères 1, 3, 4) (0.2595ms)
✔ envintel : dépôt piégé — lien vers /dev/zero, nombreux fichiers (SEC-1, SEC-2 de S-02) (14.276708ms)
✔ envintel : validateur minimal — refuse ce qu'il doit, strict sur les mots-clés (D-20) (0.750583ms)
✔ envintel : schéma lisible, 2020-12, entièrement pris en charge, api.engineering = 1 (critère 1) (0.148709ms)
✔ envintel : rapport conforme aussi dans les cas dégradés, copie isolée du cache (critère 1) (34.855625ms)
✔ envintel : rapport réel de cette machine et de ce dépôt, conforme au contrat (critère 1) (2693.797916ms)
✔ envintel : rapports invalides refusés — champ manquant, statut inconnu, propriété inconnue, chemin absolu (critère 2) (5.695791ms)
✔ envintel : environment.d.ts déclare chaque propriété obligatoire du schéma (critère 3) (0.692833ms)
✔ tests du projet : caractérisation de detect (package.json, justfile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) (9.552792ms)
✔ tests du projet : lib/tests.js ne charge jamais envintel (sens unique, D-11) (0.128ms)
✔ Environnement : allowedDir — sous le dossier personnel, dossier de session, refus identiques (D-8, D-17) (2.660792ms)
✔ Environnement : sections filtrées, rapport toujours conforme (3.635916ms)
✔ Environnement : résumé lisible sans chemin (2.862708ms)
✔ Environnement : cache DATA/envintel jamais synchronisé ni exporté (0.62875ms)
✔ Environnement : noms de fichiers piégés écartés, dossier changé après contrôle refusé (SEC-1, SEC-3 de S-04) (1.789792ms)
✔ Environnement : allowedDir — parent direct, zone UNC, bornes de longueur et de type (MUT-1, MUT-3, MUT-4) (0.965208ms)
✔ tests du projet : liens suivis, fichier trop gros ou spécial jamais lu (C-1, C-2, MUT-6) (6.173458ms)
✔ Environnement : commande de test et PIT seulement si leur outil est installé (C-3) (0.26025ms)
✔ Environnement : fichiers .NET aux noms avec espace rendus et surveillés, cache invalidé (C-4, C-5, C-15) (20.767083ms)
✔ Environnement : souche java de macOS non lancée sans JDK, version java lue sur stderr (C-7, MUT-9) (2.53475ms)
✔ Environnement : arguments de version du catalogue, ancrage des motifs (MUT-12) (4.096125ms)
✔ Environnement : bornes du refresh, clé machine jamais évincée, détections simultanées mises en commun (MUT-8, MUT-13) (290.901375ms)
✔ Environnement : budget dépassé — aucune recherche pour les sondes en attente, file d'analyses bornée (C-20, C-23) (252.812458ms)
✔ Environnement : machine() rend une copie, jamais le cache (C-21) (2.304709ms)
✔ Environnement : PIT selon la taille exacte du fichier, readRegular refuse le trop gros (MUT-7) (6.286375ms)
✔ Environnement : dossier neutre des sondes dans les données de CSM, réutilisé seulement s'il est sûr (C-14) (0.383917ms)
✔ Environnement : outils de CSM pris dans le réglage courant (C-9) (2.994084ms)
✔ Environnement : enum des sections de l'outil MCP = SECTION_NAMES, alias du Microsoft Store reconnu (C-13, C-17) (0.369083ms)
✔ validateur : propriété héritée du prototype refusée (C-16) (0.081291ms)
✔ Environnement : résumé complet d'un rapport riche (MUT-11) (0.149375ms)
✔ Environnement : route — session partagée refusée, machine seule sans dossier, refresh et chemin validé transmis (MUT-2, MUT-5) (1.795958ms)
✔ Environnement : route — dossier refusé sans rapport, zones des sessions ouvertes (MUT2-1, MUT2-2, MUT2-14, MUT2-15) (2.566583ms)
✔ Environnement : expect vérifié sur le vrai envintel, fichier refusé (MUT2-3) (15.912459ms)
✔ Environnement : file d'analyses — le compteur redescend, borne exacte (MUT2-4) (10.41875ms)
✔ Environnement : ENOENT au lancement = absent, délai = timeout ; limitations des recommandations (MUT2-6, MUT2-7) (1.814916ms)
✔ Environnement : report — refresh transmis, pas d'analyse de projet hors sections, machine en erreur (MUT2-8) (6.237041ms)
✔ Environnement : PATH sans entrée vide, dossier neutre refusé s'il est peu sûr (MUT2-9, MUT2-10) (1.461875ms)
✔ Environnement : defaultRun — code de sortie, interruption, signal déjà interrompu (MUT2-11) (163.187792ms)
ℹ tests 75
ℹ suites 0
ℹ pass 74
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 4721.408541
exit=0
```

### 4. `node --test --test-force-exit --test-name-pattern="[Ee]xtension|[Cc]apacit|Chantier" test/server.test.js test/party.test.js`
```
✔ Chantier : skills et rôles présents, avec les règles exigées par les stories (7.644791ms)
✔ Chantier 2.1 : niveau du chantier et cadrage PRD / UX (1.63275ms)
✔ Chantier (P1a) : environnement par l'outil de CSM d'abord, repli sur les commandes (0.306625ms)
✔ Chantier (P0) : capacités supplémentaires, environnement détecté, orchestration sobre et mesurée (3.029959ms)
✔ extensions : import d’un fichier, modèles, session typée avec sa vue et ses actions (6719.8095ms)
✔ extensions : secret demandé (jeton), enregistré sans jamais être renvoyé, donné aux sessions (162.645917ms)
✔ extensions : fournies par un plugin Claude Code (dossier csm/), non supprimables (2.32575ms)
✔ synchro : le type de session (extension) suit la session d’une machine à l’autre (91.282708ms)
✔ synchro : une extension importée ici s’installe sur les autres machines (et sa suppression aussi) (54.984042ms)
✔ synchro : une extension de plugin ne voyage qu’avec son plugin (jamais copiée seule) (33.193958ms)
✔ extensions : import par lien (fichier GitHub, dépôt, adresse https), mise à jour (13.065334ms)
✔ Windows : jamais le script « claude » sans extension (erreur 193) ; .exe d’abord, sinon node + cli.js de npm (9.195ms)
✔ extensions : champ input du modèle et du type (send sans {input} écarté) (1.851958ms)
✔ Skills et agents de CSM : plugin csm chargé avec Chantier, coupé seul par son réglage ; ligne de contexte (324.326958ms)
✔ Chantier : plugin chargé dans chaque session (réglage actif), absent réglage coupé, jamais mémorisé ; ligne de contexte ; livré avec l’app (320.831708ms)
✔ Chantier coupé : matrice de non-régression (extensions, lancement, MCP, modèle, réglages, contexte, worktree) (2376.48525ms)
✔ audit : extensions — variables sensibles refusées, texte envoyé au terminal nettoyé (4.203625ms)
✔ audit : extension reçue d’une autre machine installée désactivée, sauf déjà activée ici à l’identique (6.964459ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10211.598833
exit=0
```
