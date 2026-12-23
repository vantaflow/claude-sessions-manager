---
name: memoire
description: "Cherche dans la mémoire de Kalyxo (toutes sessions et machines) ce qui a été fait, décidé ou laissé à faire, et répond en citant la session et la date."
argument-hint: "<sujet>"
---

# /kalyxo:memoire — chercher dans la mémoire

1. `mcp__csm-memoire__chercher` avec les mots du sujet (français et anglais si utile) ; filtrer par `dossier` ou `type` (decision, todo, fix…) quand la demande le précise.
2. `mcp__csm-memoire__details` sur les résultats utiles ; `chronologie` pour l'ordre des événements autour d'un résultat.
3. Répondre court : chaque fait avec sa source (nom de session, machine, date). Distinguer ce qui est sûr de ce qui reste à vérifier dans le code.
4. Outils `csm-memoire` absents : la mémoire IA est coupée dans les réglages de Kalyxo (Réglages › Mémoire) — le dire ; ne rien inventer.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.
