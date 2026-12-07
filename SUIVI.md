# Suivi : choses à faire

Liste unique des travaux en attente sur CSM, toutes versions : Electron et page web, natif Windows, Tauri,
serveur, synchro. Une ligne par chose, avec son état ; détails dans le fichier indiqué.
À tenir à jour à chaque demande de l'utilisateur et à chaque version : ajouter, cocher, ne pas supprimer sans
le dire.

⬜ à faire · ⏳ en cours · ✅ fait · 💡 idée de l'utilisateur, à faire seulement quand il le demande · 🔎 à vérifier

## Urgent
| État | Quoi | Où | Détails |
|---|---|---|---|
| ⬜ | Incident du natif sur le PC : sessions disparues de CSM normal, groupes absents, « Synchro désactivée », aperçu ouvert tout seul, PC bloqué. Trouver la cause, corriger, test « deux moteurs sur la même machine » | PC (KHALIL) | `tauri/PLAN.md` § 2 et 2.1 (branche `feat/tauri`) |
| ⬜ | Sessions perdues de CSM normal : les restaurer, avec l'accord de l'utilisateur après lui avoir montré ce qui serait remis | PC | idem |

## Electron et page web
| État | Quoi | Détails |
|---|---|---|
| 💡 | Claude Design : bouton qui ouvre la liste des designs publiés par la session (dans l'ordre, heure, titre), choix de celui à afficher ; jamais d'ouverture automatique. Page web : nouvel onglet | `native/PARITY.md` (ligne Claude Design) |
| 💡 | Discussion multi-IA : sessions d'autres assistants en ligne de commande dans CSM (Mistral Vibe, OpenAI Codex, Gemini, Ollama en local), puis une discussion où Claude et ces IA se répondent sur un même sujet (comme les salons, mais entre IA de la même machine), avec garde-fous (nombre de tours, pause, l'utilisateur tranche) | idée du 07/12 ; les CLI tournent déjà dans un terminal CSM, l'état (travaille / attend) n'existe que pour Claude |
| 🔎 | 3.99.52 sur le PC : bouton « Windows : plus fluide » (exclusions Defender, fenêtre UAC) et barre de titre intégrée | Réglages › Général |
| ⬜ | Mesurer la fluidité sous Windows (option 4 proposée, pas encore choisie) | — |

## Natif Windows (WPF)
| État | Quoi | Détails |
|---|---|---|
| ⬜ | Claude Design : ne plus ouvrir l'aperçu tout seul (ancien lien qui réapparaît), puis liste des designs comme ci-dessus | `MainWindow.xaml.cs` vers la ligne 600, `WebWindows.cs` |
| ⬜ | Écarts restants avec Electron : #30 Piloter une autre machine, #33 anglais, #36 pilotage, #37-38 synchro (machines, place, plugins et fichiers reçus), #40 alertes du coffre, #41 Accès à configurer, #43 import .csmx, #49 tableau d'usage, #52 vue d'un salon, accessibilité | `native/ECARTS.md` |
| ⬜ | Expliquer « Synchro désactivée » dans un moteur neuf (pas de code de synchro) et proposer de rejoindre la synchro de CSM normal | `tauri/PLAN.md` § 1 et 2.1 |

## CSM Tauri (nouvelle app, Windows et macOS)
| État | Quoi | Détails |
|---|---|---|
| ⏳ | Plan et inventaire complet de la coquille Electron écrits | `tauri/PLAN.md` (branche `feat/tauri`) |
| ⬜ | Étape 0 (incident du natif) avant tout code | ci-dessus, « Urgent » |
| ⬜ | Étapes 1 à 6 : squelette, mesures face à Electron, fenêtre et barre de titre propre à CSM, synchro entre moteurs, mises à jour, parité puis décision | `tauri/PLAN.md` § 4 |

## Domaine et services
| État | Quoi | Détails |
|---|---|---|
| ⬜ | Quand l'utilisateur aura acheté le domaine (conseillé : vantaflow.dev chez Cloudflare) : site GitHub Pages (`csm.<domaine>`), Worker de synchro (`sync.<domaine>`), adresse par défaut de la synchro dans l'app (l'adresse workers.dev reste valable) | — |

## Fait récemment
- ✅ 3.99.52 : hooks par curl sous Windows, exclusions Defender proposées, barre de titre intégrée (Windows)
- ✅ 3.99.51 : connexion à Claude expirée renouvelée toute seule
- ✅ 3.99.50 : « Mon compte » ouvre directement l'espace ; bouton « tout en bas » du terminal
