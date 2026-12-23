---
name: debat
description: "Demande l'avis de Mistral (Vibe, en lecture seule) sur une question ou une décision, puis rend les deux avis côte à côte (« Claude · » / « Mistral · ») et une synthèse."
argument-hint: "<question ou décision à débattre>"
---

# /kalyxo:debat — Claude et Mistral

1. Écrire d'abord l'avis de Claude (court, argumenté), préfixé « Claude · ».
2. Vibe : `command -v vibe || ls ~/.local/bin/vibe` (Windows : `where vibe`). Absent → le dire (« Vibe n'est pas installé : `uv tool install mistral-vibe` ») et rendre l'avis de Claude seul.
3. Dossier temporaire vide ; y copier seulement les fichiers utiles à la question (jamais de secret, `.env`, clé) et `consigne.md` : la question, le contexte, « Rends ton avis argumenté et tes objections, en français, concis ».
4. Lancer dans ce dossier : `vibe --prompt-file consigne.md --workdir <dossier> --max-price 0 --time-limit 240 --max-turns 4 --enabled-tools read_file` (jamais `--trust`). Supprimer le dossier ensuite.
5. Rendre l'avis de Mistral tel quel, chaque point préfixé « Mistral · », puis une synthèse : accords, désaccords, décision proposée.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.
