# Claude · Mutation du lot P1b

Stryker 10.2.0 (tap-runner), copie jetable de 9ea445d, tests `test/engineering.test.js` et `test/envintel.test.js`. Rapports bruts : CSM Partage/chantier-refonte/p1b-mutation/ (hors du dépôt).

| fichier | couverts | tués | survivants | non couverts | équivalents | score |
|---|---|---|---|---|---|---|
| lib/engineering.js | 774 | 703 | 71 | 35 | 12 | 86,9 % |
| lib/extensions.js (lignes ajoutées) | 364 | 345 | 19 | 4 | 3 | 93,8 % |
| lib/glob.js | 254 | 254 | 0 | 0 | 0 | 100 % |
| lib/safefile.js | 58 | 46 | 12 | 10 | 1 | 67,6 % |
| **Total** | 1450 | 1348 | 102 | 49 | 16 | **89,9 %** (seuil 70 %) |

Limites : test « motifs pathologiques en moins de 50 ms » exclu (trop lent sous instrumentation ; glob.js à 100 % malgré tout) ; test/server.test.js non lancé ; envintel, skills, tests, memai, vault, server.js non mutés.

Équivalents exclus (16) : extensions.js:52, 78, 95 ; engineering.js:87, 91, 92, 100 (×2), 103 (×3), 134, 186, 190, 277 ; safefile.js:10 — justifiés dans le compte rendu de l'agent.

## Survivants révélateurs (tests à ajouter)

- MUT-1 · haute · engineering.js:154 — `.mcp.json` lien vers un JSON ordinaire non testé (seul /dev/zero l'est) : `follow: false` peut sauter.
- MUT-2 · moyenne · safefile.js:10, 21 — contrat `{ absent }` / `{ refused }` de readBounded (ENOENT, ENOTDIR, EACCES).
- MUT-3 · moyenne · engineering.js:156-157 — pas de .mcp.json → aucune limitation ; JSON invalide → limitation.
- MUT-4 · moyenne · extensions.js:62 — `api: null`, `api: 'x'` refusés.
- MUT-5 · moyenne · extensions.js:79 — `phase: ['story', 'x']` refusé.
- MUT-6 · moyenne · engineering.js:91 — mot-clé sans lettre ni chiffre ne déclenche rien (recoupe C-15).
- MUT-7 · moyenne · engineering.js:79, 83 — `normRequest({}).files` = [] ; `files: 42` → [] ; `**` sans fichiers non applicable.
- MUT-8 · moyenne · engineering.js:71 — borne du cache des motifs (globCacheSize ≤ 2000).
- MUT-9 · moyenne · engineering.js:276 — sans cwd, dossier (racine git) de la session appelante.
- MUT-10 · moyenne · engineering.js:183, 192 — cas nominal : limitations = [KNOWN_LIMIT] exactement.
- MUT-11 · basse · engineering.js:151, 316 — sans dossier, rien lu relativement au dossier du processus.
- MUT-12 · basse · extensions.js:99 — `keywords: [42]` refusé.
- MUT-13 · basse · extensions.js:315, engineering.js:180 — masquage d'une extension de plugin par un autre plugin.
- MUT-14 · basse · extensions.js:299 — plugin sans nom → confidentielle par défaut.
- MUT-15 · basse · extensions.js:34, 69, 71, 81, 92 — messages ciblés (`capabilities: [null]`, `when: 'x'`), invisible → espace.
- MUT-16 · basse · engineering.js:62 — plugin `undefined` → « d'un plugin inconnu ».

## Limites de la mesure (vérification finale)

- Mesure faite sur 9ea445d, avant les corrections (c9c3dee a changé glob.js et engineering.js) ; Stryker non relancé sur HEAD. Score brut sans exclusion des équivalents : 88,97 %, seuil atteint quand même.
- safefile.js : 66,67 % brut avant les tests C-26 ; après, mutation manuelle 16 / 19 (non enregistrée), survivants = double protection lstat / O_NOFOLLOW, équivalents hors course.
- Équivalents (une ligne chacun) : extensions.js:52 (`plugin === owner` implique une chaîne) ; :78 (contrôles suivants bornent la longueur) ; :95 (valeur hors SENSITIVE, même refus) ; engineering.js:87 (un mot normalisé n'a pas d'espace) ; :91 (boucle déjà fausse) ; :92 (itérations bornées sur `undefined`) ; :100 ×2 (`hit` lu seulement avec le budget de capabilities, 4 000 < 100 000) ; :103 ×3 (tableaux toujours produits par cleanEngineering) ; :134 (clés d'objet toujours des chaînes) ; :186 (hasEnv lève, attrapé → `ok = false`) ; :190 (`false` et `undefined` lus pareil) ; :277 (`d.dir || ''`) ; safefile.js:10 (openSync lève la même erreur, classée pareil).
