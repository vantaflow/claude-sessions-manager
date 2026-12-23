# CSM (Electron et page web) : ce qui peut se faire

Liste de la version Electron (branche `main`) et de la page web, serveur et synchro compris. Tauri a sa
propre liste (`tauri/AMELIORATIONS.md` sur la branche `feat/tauri`). L'app native Windows est arrêtée depuis le 23/12/2026 :
code gardé sous l'étiquette `archive/native-windows`.
Tenue à jour à chaque idée de l'utilisateur et à chaque version.

💡 idée de l'utilisateur (à faire quand il le demande) · ⏳ en cours · 🔎 à vérifier · ✅ fait

| État | Amélioration | Détails |
|---|---|---|
| ✅ | (3.99.53, rien à restaurer : revenues avec leurs groupes) Sessions disparues de CSM normal sur le PC après le lancement du natif : les retrouver et les remettre, avec l'accord de l'utilisateur après lui avoir montré ce qui serait remis | cause cherchée côté natif (`native/AMELIORATIONS.md`) |
| 💡 | Claude Design : bouton dans la barre de la session qui ouvre la liste des designs qu'elle a publiés (dans l'ordre, heure, titre), choix de celui à afficher dans une fenêtre intégrée ; jamais d'ouverture automatique. Page web : nouvel onglet | idée du 07/12 |
| ✅ | **Party mode multi-IA** (3.100.0) — conception terminée : `docs/superpowers/specs/2026-12-07-party-mode-design.md` (décision du 07/12 : **commencer avec Claude + Mistral Vibe seulement**, sa CLI étant gratuite ; les autres IA plus tard) : comme le party mode (plusieurs agents qui débattent d'un sujet, chacun avec son rôle), mais entre IA différentes au lieu d'agents Claude : Claude, ChatGPT (Codex), Mistral (Vibe), Gemini, Ollama en local. L'utilisateur pose le sujet, chaque IA répond à son tour en voyant les réponses des autres, fil affiché comme un salon ; garde-fous : nombre de tours, pause, l'utilisateur tranche, aucune action sur les fichiers sans accord. Chaque IA passe par sa propre CLI et le compte de l'utilisateur | idée du 07/12 ; base existante : salons (fil, garde-fous), skill personnel `forge` (`~/.claude/skills/forge/scripts/ask.sh` : agy, gemini, codex, qwen, ollama). Mistral : l'app Vibe est installée sur le Mac (`/Applications/Vibe.app`, réglages et connexion dans `~/.vibe`), mais pas la commande `vibe` ; l'app embarque `vibe-app-server` (protocole stdio, non documenté). CLI `vibe` installée le 07/12 et testée : `vibe --workdir <dossier> -p "…"` (réponse en ~5 s), `-c` pour poursuivre la même conversation, `--max-turns` / `--time-limit` / `--max-price` comme garde-fous |
| 💡 | Fichiers partagés entre sessions (issu du premier test du party mode, Claude et Mistral d'accord) : réservation optimiste d'un fichier par la session qui l'écrit en premier (libérée au commit, à la fin de session ou après un délai), avertissement injecté une seule fois dans le contexte de l'autre session (« réservé par la session X, lignes 40-80 ») et signal à l'utilisateur dans l'app ; refus seulement si les plages de lignes se recouvrent vraiment ; l'utilisateur arbitre | les hooks donnent déjà le chemin de chaque fichier écrit (Sonar) |
| 🔎 | Windows : avec une fenêtre modale ouverte (Réglages…), le voile assombrit la page mais pas les boutons Réduire / Agrandir / Fermer en haut à droite (dessinés par Windows), qui restent clairs. Piste prête, non fusionnée : étiquette `archive/titre-modale` (couleur du voile mélangée à celle de la barre envoyée à `setTitleBar`) | noté le 07/12 sur demande, pas corrigé |
| 🔎 | Test « collage d'un long texte (20 000 caractères) » : échoue à chaque fois sur les machines Windows de GitHub (depuis le 07/12 ; le faux claude ne reçoit jamais la demande, statut resté « terminé »), passe sur un vrai Windows (71/71 sur le PC le 08/12), macOS et en local. Sauté sur Windows en CI seulement le temps de trouver la cause (piste : hooks par curl.exe lents sur ces machines). | test/app.test.js, test/fake-claude.js |
| 💡 | Panneau Modifications : changer de branche depuis le badge de branche (liste des branches locales et distantes, création), refusé s'il reste des modifications non enregistrées ou si la session travaille | demandé le 08/12 |
| 🔎 | 3.99.52 sur le PC : bouton « Windows : plus fluide » (exclusions Defender, fenêtre UAC) et barre de titre intégrée | Réglages › Général |
| 💡 | Mesurer la fluidité sous Windows (démarrage, mémoire, terminal) | proposé le 06/12, pas encore choisi |
| 💡 | Domaine personnalisé (conseillé : vantaflow.dev chez Cloudflare) : site GitHub Pages (`csm.<domaine>`), Worker de synchro (`sync.<domaine>`), adresse par défaut de la synchro dans l'app (l'adresse workers.dev reste valable) | quand l'utilisateur aura acheté le domaine |

## Fait récemment
- ✅ 3.99.52 : hooks par curl sous Windows, exclusions Defender proposées, barre de titre intégrée (Windows)
- ✅ 3.99.51 : connexion à Claude expirée renouvelée toute seule
- ✅ 3.99.50 : « Mon compte » ouvre directement l'espace ; bouton « tout en bas » du terminal
