# CSM (Electron et page web) : ce qui peut se faire

Améliorations possibles de l'app Electron et de la page web (serveur et synchro compris). Le natif Windows et
Tauri ont chacun leur propre liste (`native/AMELIORATIONS.md`, `tauri/AMELIORATIONS.md` sur la branche `feat/tauri`).
Tenue à jour à chaque idée de l'utilisateur et à chaque version.

💡 idée de l'utilisateur (à faire quand il le demande) · ⏳ en cours · 🔎 à vérifier · ✅ fait

| État | Amélioration | Détails |
|---|---|---|
| 🔎 | Sessions disparues de CSM normal sur le PC après le lancement du natif : les retrouver et les remettre, avec l'accord de l'utilisateur après lui avoir montré ce qui serait remis | cause cherchée côté natif (`native/AMELIORATIONS.md`) |
| 💡 | Claude Design : bouton dans la barre de la session qui ouvre la liste des designs qu'elle a publiés (dans l'ordre, heure, titre), choix de celui à afficher dans une fenêtre intégrée ; jamais d'ouverture automatique. Page web : nouvel onglet | idée du 07/12 |
| 💡 | Discussion multi-IA : sessions d'autres assistants en ligne de commande (Mistral Vibe, OpenAI Codex, Gemini, Ollama en local), puis une discussion où Claude et ces IA se répondent sur un sujet (fil comme un salon), avec garde-fous : nombre de tours, pause, l'utilisateur tranche, aucune action sur les fichiers sans accord | idée du 07/12 ; l'état travaille / attend n'existe que pour Claude (hooks) |
| 🔎 | 3.99.52 sur le PC : bouton « Windows : plus fluide » (exclusions Defender, fenêtre UAC) et barre de titre intégrée | Réglages › Général |
| 💡 | Mesurer la fluidité sous Windows (démarrage, mémoire, terminal) | proposé le 06/12, pas encore choisi |
| 💡 | Domaine personnalisé (conseillé : vantaflow.dev chez Cloudflare) : site GitHub Pages (`csm.<domaine>`), Worker de synchro (`sync.<domaine>`), adresse par défaut de la synchro dans l'app (l'adresse workers.dev reste valable) | quand l'utilisateur aura acheté le domaine |

## Fait récemment
- ✅ 3.99.52 : hooks par curl sous Windows, exclusions Defender proposées, barre de titre intégrée (Windows)
- ✅ 3.99.51 : connexion à Claude expirée renouvelée toute seule
- ✅ 3.99.50 : « Mon compte » ouvre directement l'espace ; bouton « tout en bas » du terminal
