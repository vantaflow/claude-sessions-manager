# Revue de sécurité — chantier p1a-socle complet (agent securite, plage 949a9d4..02ee240), sortie enregistrée par la session principale

Bilan : 0 haute, 0 moyenne, 2 basses nouvelles (en plus des rapports de story).

Protections vérifiées : jeton commun, jeton des hooks limité au GET, hostOk (DNS rebinding), pas de CSRF ; pilotage signé ; allowedDir sur chemin réel + expect ; session partagée 403 ; sondes sans shell, arguments constants, env minimal, NO_DOWNLOAD, .cmd filtrés, PATH relatif ignoré ; readRegular O_NOFOLLOW|O_NONBLOCK + fstat ; plafonds ; cache sha1 0600/0700 atomique ; résumé MCP sans injection (SAFE_NAME, versions numériques, commandes constantes) ; erreurs génériques ; aucune dépendance.

### SEC-1 · basse · lib/envintel.js:123, 135
Dossier neutre sous os.tmpdir(), réutilisé sur simple existsSync : yarn (.yarnrc yarn-path, .yarnrc.yml yarnPath) lit les dossiers parents ; /tmp partagé (Linux) : un autre compte écrit /tmp/.yarnrc → exécution sous le compte de l'utilisateur ; dossier supprimé puis recréé par un autre. macOS et Windows non touchés. Correction : dossier neutre sous DATA (0700), lstat + uid + mode avant réutilisation ; YARN_IGNORE_PATH=1.

### SEC-2 · basse · lib/tests.js:50
detect : lstatSync puis readFileSync par chemin (suit les liens), synchrone sur la boucle du serveur : un processus qui échange justfile et justfile -> /dev/zero fige le serveur. Correction : variante synchrone de readRegular (openSync O_NOFOLLOW|O_NONBLOCK, fstatSync, readSync plafonné).

### À vérifier (non comptés)
1. X-CSM-From choisi par l'appelant, jeton des hooks commun (SEC-2 de S-04, ouvert, même modèle que /api/vault/*).
2. Windows : O_NOFOLLOW absent, readRegular repose sur le lstat préalable (impact : empreinte ou bit pitest).
3. Après expect : readdir / lstat / detect par chemin (gain faible, écriture dans le dossier personnel requise).
4. Oracle d'existence 400 / 200 sous le dossier personnel (appelants déjà authentifiés) : le commentaire « aucun oracle » ne vaut qu'entre causes de refus.
