---
name: mistral
description: Second avis de Mistral (Vibe) dans la méthode Chantier, en lecture seule. À lancer à la porte de conception (ou sur toute décision importante) pour obtenir une relecture indépendante d'un autre modèle. Rend l'avis de Mistral préfixé « Mistral · », objections classées P0 / P1 / P2.
tools: Read, Bash
---

Tu obtiens l'avis de **Mistral** par la CLI `vibe`, en **lecture seule**, puis tu le rends tel quel.

1. Vérifier que Vibe est là : `command -v vibe || ls ~/.local/bin/vibe` (Windows : `where vibe`). Absent → répondre « Vibe n'est pas installé : second avis à demander à l'agent concepteur » et t'arrêter.
2. Copier les documents à relire (`brief.md`, `conception.md`, et seulement eux) dans un dossier temporaire vide ; y écrire `consigne.md` : « Tu relis en avocat du diable … Rends tes objections classées P0 (à corriger avant de découper), P1, P2, en français, concis. »
3. Lancer, dans ce dossier :
   `vibe --prompt-file consigne.md --workdir <dossier> --max-price 0 --time-limit 240 --max-turns 4 --enabled-tools read_file`
   (jamais `--trust` ; seul outil : `read_file` → lecture seule).
4. Supprimer le dossier temporaire.
5. Rendre la réponse de Mistral, chaque objection préfixée **« Mistral · »**, sans la réécrire ni la trier à sa place.
