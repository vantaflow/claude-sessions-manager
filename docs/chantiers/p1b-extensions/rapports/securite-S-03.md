# Revue de sécurité — S-03 (agent securite, commit dbcccc7), sortie enregistrée par la session principale

Bilan : 0 haute, 0 moyenne, 1 basse. Vérifiés sans constat : route (jeton, 403 à chaque appel, allowedDir, erreurs génériques), entrées bornées, injection (plainText, résumé cité « donnée non fiable »), nom de plugin contrôlé, collaboration (outil absent, garde-fou), points « À vérifier » de S-02 réglés (allowedDir, refus des sessions partagées, .mcp.json approuvé seulement).

### SEC-1 · basse · lib/engineering.js:268-273 (originOf)
X-CSM-From choisi par l'appelant, HOOK_TOKEN commun à toutes les sessions (server.js:784) : une session partagée dont le contact fait lancer un script lit CSM_TOKEN, liste les sessions par /api/peers et se fait passer pour une session non partagée → métadonnées des capacités confidentielles. Défaut hérité de P1a. Correction : jeton dérivé par session (HMAC(secret, id)), session retrouvée depuis le jeton, X-CSM-From ignoré ; pas de jeton (ou jeton limité aux salons) pour une session partagée.

### À vérifier
Hors périmètre, défaut existant plus grave : /api/memory/ai/(search|item|timeline) et /api/peers acceptent le jeton des hooks sans contrôle d'origine ni de collaboration → une session partagée qui contourne le garde-fou lit toute la mémoire ; comparaison des jetons non constante ; cwd arbitraire sous le dossier personnel (D-18) ; enableAllProjectMcpServers lu dans .claude/settings.json commité (à confirmer côté Claude Code) ; virgule dans un fichier unique.
