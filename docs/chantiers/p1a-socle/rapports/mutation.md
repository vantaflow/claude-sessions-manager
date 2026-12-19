# Tests de mutation — chantier p1a-socle (agent mutation, StrykerJS 9.6.1, lanceur command, Node 24.3.0), sortie enregistrée par la session principale

Copie jetable (worktree détaché sur 02ee240, supprimée), Stryker installé hors du dépôt. Passe 1 : envintel.js, engineering.js, tests.js:46-53 avec test/envintel.test.js (1634 mutants, 34 min). Passe 2 : engineering.js avec en plus les tests serveur « Environnement » (170 mutants, 8 min) — chiffres retenus pour engineering.js. Couverture de lignes mesurée à part : seule envintel.js:344 (chemin Windows .cmd, 8 mutants) n'est jamais exécutée.

| fichier | couverts | tués | survivants | non couverts | équivalents | score |
|---|---|---|---|---|---|---|
| lib/envintel.js | 1399 | 819 (dont 15 délais) | 580 | 8 | 23 | 58,2 % |
| lib/engineering.js | 157 | 109 (dont 2 délais) | 48 | 0 | 13 | 69,4 % |
| lib/tests.js (detect) | 32 | 22 | 10 | 0 | 2 | 68,8 % |

Score global : 59,5 % (950 / 1596), seuil 70 % — NON ATTEINT. Hors périmètre : mcp.js et server.js non mutés (consigne). Code propre à Windows / Linux en partie non exécuté sur ce Mac.

Équivalents exclus (justifiés un par un dans le rapport de l'agent) : vérification au chargement du catalogue fixe ; chaînes de repli sans chiffre pour parseVersion ; valeurs par défaut jamais utilisées (systemDirs, windowsVerbatimArguments, toolsDir nul) ; appels optionnels sur des objets toujours présents (AbortSignal, stdin, unref) ; tâche fantôme du limiteur ; clearTimeout d'un minuteur unref ; séparateur de clé de cache ; filtre de sections ; catch renvoyant undefined au lieu de null ; zones relatives ignorées ; condition rel === '' déjà couverte ; Map de sessions.

Survivants révélateurs :
- MUT-1 · haute · engineering.js:31 — le dossier parent direct d'une zone (..) n'est jamais testé comme refusé.
- MUT-2 · haute · engineering.js:56 — refus 403 d'une session partagée (salon) non testé.
- MUT-3 · moyenne · engineering.js:27 — zone UNC ignorée sans accès disque non testée.
- MUT-4 · moyenne · engineering.js:20 — borne 4096 et argument non chaîne non testés.
- MUT-5 · moyenne · engineering.js:59, 61, 67 — appel sans cwd (machine seule), refresh=1 et passage d'expect non testés.
- MUT-6 · moyenne · tests.js:50 — borne 1 Mo et refus d'un fichier non ordinaire dans read() non testés.
- MUT-7 · moyenne · envintel.js:184, 186, 462 — readRegular (taille, lien, tube) et borne PIT_MAX non testés.
- MUT-8 · moyenne · envintel.js:317, 319 — bornes exactes du refresh par minute et clé machine jamais évincée non testées.
- MUT-9 · moyenne · envintel.js:352, 140 — version lue sur stderr (java) non testée.
- MUT-10 · moyenne · envintel.js:216-237, 245-248 — recommendFrom / limitationsOf : PIT Maven / Gradle, mutmut machine, Safari, limitation machine, raisons non vérifiées.
- MUT-11 · basse · envintel.js:255-303 — texte du résumé peu vérifié.
- MUT-12 · basse · envintel.js:25-63, 167-176 — catalogue (versionArgs, DETECT_FILES dans l'empreinte, ancrage des motifs) peu vérifié.
- MUT-13 · basse · envintel.js:452-455, 409 — budget de hachage et mise en commun des détections simultanées non testés.

Rapports bruts (HTML, JSON, 17 Mo, hors du dépôt public) : CSM Partage/chantier-refonte/p1a-mutation/ ; résumé par statut et journaux (chemins personnels retirés) : preuves/mutation/.
