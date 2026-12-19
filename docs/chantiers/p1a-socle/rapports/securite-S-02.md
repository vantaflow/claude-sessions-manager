# Revue de sécurité — S-02 (agent securite, plage 0c95980..3b7dbe0), sortie enregistrée par la session principale

Bilan : 0 haute, 1 moyenne, 1 basse.

### SEC-1 · moyenne · lib/envintel.js:374 → lib/tests.js:46-48
- Constat : project() n'hache ni lien ni fichier non ordinaire, mais appelle tests.detect, qui lit package.json, justfile, Makefile, pubspec.yaml (existsSync / readFileSync) sans limite de taille, en suivant les liens.
- Scénario (vérifié) : dépôt cloné avec package.json -> /dev/zero ; tests.detect ne rend pas la main en 6 s ; serveur CSM bloqué (toutes les sessions).
- Correction : lstat + isFile + taille ≤ 1 Mo avant chaque lecture dans tests.detect (protège aussi le panneau Tests) ; test avec /dev/zero.

### SEC-2 · basse · lib/envintel.js:352-357, 368-371
- Constat : lstat puis lecture par chemin (readFile suit les liens) : fenêtre de concurrence ; FIFO → promesse bloquée ; lien hors projet → empreinte tronquée ou bit « pitest ».
- Correction : open O_RDONLY | O_NOFOLLOW | O_NONBLOCK, fh.stat() isFile + taille, lecture sur le même descripteur.

### Vérifié sans faille
Aucune exécution ajoutée ; pas de traversée dans le cache (sha1, 0600/0700, atomique, cache invalide ignoré) ; aucun chemin ni contenu rendu ; aucun secret ; aucune dépendance ; SHA-1 = nom de fichier ; refresh limité ; testDb sans lecture.

### À vérifier
1. Route / MCP (S-04) : allowedDir appliqué au résultat de realpath (lien ~/x -> / sinon).
2. Coût : PROJECT_PATTERNS sans plafond (centaines de fichiers de 20 Mo) → plafond.
3. lastRefresh et projMem sans purge → borner.
4. DATA/envintel hors synchro (sinon valider la structure de data).
