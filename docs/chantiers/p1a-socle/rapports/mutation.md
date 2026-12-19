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

## Deuxième passage (commit f0f79d4, après le 1er cycle de corrections)
StrykerJS 9.6.1, 1825 mutants, 47 min 30 s ; couverture : engineering.js 100 %, tests.js 46-67 entières, envintel.js tout sauf la ligne 400 (Windows cmd.exe).

| fichier | couverts | tués (délais) | survivants | non couverts | équivalents | score |
|---|---|---|---|---|---|---|
| lib/envintel.js | 1610 | 1089 (15) | 491 | 8 | 30 | 68,6 % |
| lib/engineering.js | 172 | 119 (0) | 42 | 0 | 11 | 73,9 % |
| lib/tests.js (detect, readSmall) | 35 | 25 (2) | 4 | 0 | 6 | 86,2 % |

Score global : 69,4 % (1233 / 1778), seuil 70 % — NON ATTEINT (brut Stryker 67,56 %). 47 équivalents justifiés un par un par l'agent (catch rendant undefined, valeurs par défaut jamais utilisées, optionnels sur objets toujours présents, chaînes sans chiffre pour parseVersion, clé interne d'empreinte, etc.).
Survivants révélateurs : MUT2-1 (haute) route : dossier refusé → 400 sans rapport ; MUT2-2 (haute) zonesOf et zones des sessions ; MUT2-3 (haute) expect sur le vrai envintel ; MUT2-4 compteur de la file ; MUT2-5 fermeture du descripteur ; MUT2-6 ENOENT / délai d'une sonde ; MUT2-7 limitationsOf ; MUT2-8 assemblage de report ; MUT2-9 entrées vides du PATH ; MUT2-10 refus du dossier neutre ; MUT2-11 defaultRun ; MUT2-12 bornes du refresh ; MUT2-13 zone UNC ; MUT2-14 casse Windows ; MUT2-15 bornes de la route ; MUT2-16 courses et bornes coûteuses ; MUT2-17 catalogue et textes.
Rapports bruts : CSM Partage/chantier-refonte/p1a-mutation/passe2/ ; journal (chemins retirés) : preuves/mutation/run-passe2.log.

## Troisième passage (commit f931a6a, après le 2e cycle de corrections)
1832 mutants, 51 min 29 s ; test de référence : 61 réussis, 1 ignoré.

| fichier | couverts | tués (délais) | survivants | non couverts | équivalents | score |
|---|---|---|---|---|---|---|
| lib/envintel.js | 1616 | 1141 (21) | 462 | 8 | 13 | 70,8 % |
| lib/engineering.js | 173 | 135 (0) | 22 | 0 | 16 | 86,0 % |
| lib/tests.js (detect, readSmall) | 35 | 25 (2) | 5 | 0 | 5 | 83,3 % |

**Score global : 72,4 % (1301 / 1798), seuil 70 % — ATTEINT** (brut Stryker sans exclusion : 71,0 %). 34 équivalents justifiés un par un.
Survivants signalés : MUT3-1 et MUT3-2 — mutants équivalents (registre C-32, C-33 : rel === '' accepté par la seconde clause ; catch de projectRoot jamais atteint) ; la mutation voisine « '..' → autre » est, elle, tuée (vérifié à la main) ; MUT3-3..MUT3-10 (moyennes / basses : branchement DATA / devToolsDir, zone UNC, fermeture du descripteur, bornes exactes refresh / TTL / clés, erreurs de defaultRun, budget de hachage, textes et catalogue) — faiblesses de test restantes, sous le seuil d'exigence, notées en amélioration.
Rapports bruts : CSM Partage/chantier-refonte/p1a-mutation/passe3/ ; journal : preuves/mutation/run-passe3.log.

### Équivalents exclus au 3e passage (34, d'après le rapport de l'agent)
- engineering.js (16) : :14 et :25 catch rendant undefined (appelants testent !r) ; :19 roots par défaut jamais utilisé ; :24 if (!r) → false (stat(null) lève, même null) ; :27 ×4 garde de zone (une zone vide ou non chaîne échoue dans realpath, continue) ; :31 rel === '' → false (seconde clause l'accepte) ; :38 ×3 optionnels et repli sur sessions (toujours une Map) ; :39 s?.cwd (valeurs toujours des objets) ; :55 et :56 replis de chaîne (jeton aléatoire, identifiants jamais égaux) ; :57 ?.length (salonsOf rend toujours un tableau).
- tests.js (5) : :51 catch de has (contexte booléen) ; :53 entrées de repli (aucun motif ne correspond) ; :62 et :66 '' → texte (JSON.parse échoue pareil, aucun motif) ; :66 fd !== null → true (closeSync(null) lève, attrapé).
- envintel.js (13) : :71 ×4 vérification au chargement d'un catalogue constant conforme ; :88 repli sans chiffre ; :140 catch de ownedDir (booléen) ; :169, :172, :430 optionnels sur objets toujours présents ; :180 tâche fantôme du limiteur ; :217 catch de readRegular (appelants b ? … : null) ; :448 retrait du clearTimeout — n'est plus équivalent depuis 79aad24 (minuteur non unref) : requalifié en survivant (le minuteur garderait la boucle en vie jusqu'à 15 s), sans effet sur le seuil (brut 71,0 %) ; :508 clé interne '.' → ''.
