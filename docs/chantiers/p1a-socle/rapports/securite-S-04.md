# Revue de sécurité — S-04 (agent securite, plage aec6c55..f275112), sortie enregistrée par la session principale

Bilan : 0 haute, 0 moyenne, 3 basses.

Protections vérifiées : jeton (pipeline commun, jeton des hooks limité au GET de cette route) ; allowedDir sur realpath (lien ~/x -> / refusé, UNC / \\?\ / //hôte / NUL / CR / LF / > 4096 / relatif refusés avant disque, racine exclue, casse Windows, réponse unique) ; session d'origine (403) + outil masqué en mode collaboration ; une seule règle route / MCP ; sections tronquées et filtrées ; erreurs génériques ; sondes jamais en cwd projet ; DATA/envintel hors synchro.

### SEC-1 · basse · lib/engineering.js:62-67 → lib/envintel.js:425
Second realpath dans project() sans revérifier la zone : un lien posé entre les deux realpath ferait lire les noms, empreintes tronquées et commande de test d'un dossier hors zone. Correction : project() compare son chemin réel au chemin validé.

### SEC-2 · basse · lib/engineering.js:55-56
X-CSM-From est choisi par l'appelant et le jeton des hooks est commun : une session partagée peut emprunter l'identifiant d'une autre (listé par /api/peers) et contourner le 403. Gain faible (shell déjà disponible) ; même modèle que /api/vault/* et /api/salons/send. Correction : jeton ou signature HMAC par session, à mutualiser avec les routes existantes.

### SEC-3 · basse · lib/envintel.js:274, PROJECT_PATTERNS
Noms de fichiers libres (retours à la ligne) recopiés dans le résumé lu par le modèle puis dans les documents du chantier : injection de prompt depuis un dépôt piégé. Correction : noms ^[\w.+-]{1,100}$ seulement.

### À vérifier
1. Coût : analyses de projet non sérialisées, detect synchrone → limiter(1).
2. lastRefresh : la clé machine peut être évincée → la garder.
3. parseVersion : sans objet tant que le rapport ne quitte pas la machine.
