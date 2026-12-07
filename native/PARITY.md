# Parité des interfaces natives avec l'app Electron

À mettre à jour dans le même commit que tout changement de `public/` (voir `README.md`).
✅ fait · 🟡 partiel · ⬜ à faire · 🌐 reste web exprès

Maquette de référence (20 écrans, Claude Design) : https://claude.ai/artifact/LDrML89madyrThbP7s6DGH

| Fonction (interface web) | Fichier web | Windows | macOS |
|---|---|---|---|
| Connexion au serveur (lancé ou à lancer), jeton, WebSocket | app.js | ✅ | ⬜ |
| Liste des sessions, état en direct (point de couleur, message) | app.js | ✅ | ⬜ |
| Groupes et sous-groupes, épinglées | app.js | ✅ | ⬜ |
| Filtre par état En cours / En veille / Travaillent / Attendent, 2 lignes de même largeur, re-clic = toutes (3.80.0 à 3.83.0) | app.js | ✅ | ⬜ |
| Thème Système / Clair / Sombre, police et taille du terminal, barre latérale compacte | app.js, style.css | ✅ | ⬜ |
| Mises à jour automatiques et redémarrage tout seul | electron/updates.js | ✅ | ⬜ |
| Serveur fourni sans l'app Electron (embarqué dans l'exécutable) | electron/main.js | ✅ | ⬜ |
| Analyse Sonar en fin de tour (3.85.0) : réglage, choix par session, pastille Sonar à droite du statut, même taille (3.96.2), icône radar (3.98.4) | app.js, settings.js | ✅ | ⬜ |
| Recherche dans la liste (Ctrl+K) | app.js | ✅ | ⬜ |
| Terminal d'une session (sortie, saisie, redimensionnement, contenu d'avant) | app.js | ✅ | ⬜ |
| Terminaux à la demande (3.84) : seuls les terminaux utiles gardés entiers, copie compacte des autres, `/ws?lazy=1` + messages `sub` (avec `from`), `act`, positions `p` | app.js | 🟡 abonnement aux terminaux ouverts, affichés et « À traiter » ; recherche des autres par `/api/search` (sans `from` ni copie compacte) | ⬜ |
| Session affichée signalée (`shown` : veille, réveil) | app.js | ✅ | ⬜ |
| Nouvelle session (dossier, nom, groupe, modèle, mode, premier prompt) | newsession | ✅ | ⬜ |
| Nouvelle session : worktree, modèle de session, arguments | newsession | ✅ | ⬜ |
| Relancer / Reprendre, Pause, Arrêter, Fermer (partout) | app.js | ✅ | ⬜ |
| Renommer | app.js | ✅ | ⬜ |
| Menu clic droit (veille, ne jamais mettre en veille, épingler, groupe, Remote Control, couper les alertes) | app.js | ✅ | ⬜ |
| Fermer une session de worktree (garder, fusionner, supprimer) | app.js | ✅ | ⬜ |
| Notifications système (attend ta réponse, terminé) | attention.js | ✅ | ⬜ |
| Icône de la zone de notification, réduire, quitter | electron/main.js | ✅ | ⬜ |
| Barre d'état des quotas (5 h, 7 jours) | sidestatus.js | ✅ | ⬜ |
| Dispositions 1, 2 côte à côte, 2 l'une sous l'autre (3.99.16) et 4 panneaux, menu avec icônes | app.js | ✅ | ⬜ |
| Palette de commandes (Ctrl+K) | palette.js | ✅ | ⬜ |
| Envoi groupé à plusieurs panneaux | app.js | ✅ | ⬜ |
| File d'attente, plafond de quota | app.js, quotastop.js | ✅ | ⬜ |
| Historique des conversations (reprendre, renommer, exporter) | app.js, panel.js | ✅ | ⬜ |
| Mes prompts, bibliothèque, modèles de session | app.js, settings.js | ✅ | ⬜ |
| Panneau Modifications (git : diff, commit, fusion) | panel.js | ✅ | ⬜ |
| Joindre un fichier, image collée | app.js | ✅ | ⬜ |
| Coffre | vault.js | ✅ | ⬜ |
| Mémoire (recherche, fiches, mémoire IA) | settings.js | ✅ | ⬜ |
| Réglages réorganisés (3.98) : 4 groupes, cartes avec aide, Avancé replié, Bibliothèque et Maintenance en sous-onglets, recherche, hauteur adaptée à l'écran | settings.js | ✅ | ⬜ |
| Synchronisation (code, machines, ce qui est partagé) | settings.js | ✅ | ⬜ |
| Verrou par mot de passe | lock.js | ✅ | ⬜ |
| Skills et plugins | skills.js | ✅ | ⬜ |
| Tableau d'usage | dashboard.js | ✅ | ⬜ |
| Transfert de fichiers entre machines | transfer.js | ✅ | ⬜ |
| Connexion Claude (/login) dans une fenêtre web intégrée, code récupéré seul (Google : navigateur) | auth.js | ✅ | ⬜ |
| Mises à jour de l'app (signées ed25519, même clé que l'app Electron) | electron | ✅ | ⬜ |
| Pilotage à distance d'une autre machine | remote.js, pilot-bar.js | 🌐 | 🌐 |
| Extensions : import (fichier, lien), activation, mise à jour, modèles, prompts, types de session, secrets | extensions.js | ✅ | ⬜ |
| Vues des extensions (format structuré : dessinées en natif, sans fenêtre web) | extensions.js | ✅ | ⬜ |
| Aperçu Claude Design d'une session (nouveau, natif d'abord) | — | ✅ | ⬜ |

> **Claude Design : fonctionnement voulu par l'utilisateur (07/12, idée, pas encore à faire)** : un bouton dans la barre de la session ouvre la **liste des designs publiés par la session** (liens `claude.ai/artifact/…` vus dans son terminal, dans l'ordre, avec heure et titre) ; il choisit lequel afficher. Jamais d'ouverture automatique (le natif l'ouvre aujourd'hui tout seul, même sur un ancien lien : vu comme un bug sur le PC). À faire pareil dans le natif, Electron, la page web (nouvel onglet) et Tauri, quand l'utilisateur le demandera.
| À traiter (demandes de toutes les sessions) | attention.js | ✅ | ⬜ |
| Recherche dans les sessions (3.84 : `GET /api/search` pour les sessions sans terminal) | app.js | ✅ | ⬜ |
| Bienvenue (premier lancement) | app.js | ✅ | ⬜ |
| Ramener dans csm (session lancée hors de l'app) | app.js | ✅ | ⬜ |
| Panneau de session : Chronologie, Consommation, Prompts, Mémoire | panel.js | ✅ | ⬜ |
| Collaboration (3.96) : profil (nom, empreinte, Mon compte), contacts mutuels par code court, demandes, « À valider », Partager avec…, Demander de l'aide…, 🤝, échanges | salons.js | ✅ | ⬜ |
| Fichiers entre contacts (3.97) : 📎 Envoyer un fichier…, glisser-déposer sur la fiche, Fichiers reçus (Enregistrer, Ailleurs…, Refuser), notification | salons.js | ✅ | ⬜ |
| Sécurité (3.92 à 3.95) : effacement à distance d'une autre machine, Tout effacer ici, lien Mon compte, notification « nouvelle machine » | wipe.js | ✅ | ⬜ |
| Serveur surveillé (3.94.1) : bandeau « serveur injoignable », reconnexion, relance si plus rien sur le port, sortie d'erreur gardée (`server-stderr.log`) | electron/main.js, app.js | ✅ | ⬜ |
| Nom demandé au premier lancement (3.93) ; réglages contexte CSM, autres machines, Sonar | salons.js, settings.js | ✅ | ⬜ |
| Version téléphone | mobile.js | 🌐 | 🌐 |
| Accès web créé depuis la page Mon compte (3.99) : notification « Accès web créé depuis la page Mon compte » | remote.js | ✅ | ⬜ |
| Barre compacte (3.99.3) : disposition en une icône (la vue en cours) qui ouvre les choix ; outils (Modifications, Ouvrir, Joindre, Reprendre, Plus) regroupés en icônes, libellés en infobulle ; Pause et Fermer en icônes | app.js, index.html, workspace.css | ✅ | ⬜ |
| Barre (3.99.8) : statut et Sonar en icônes à droite, avant la disposition (état Sonar en pastille de coin) ; chemin à droite du nom, une seule ligne | app.js, workspace.css | ✅ | ⬜ |
| Coffre (3.99.8) : PAT par défaut global ; ajout en 3 champs (type cherché, nom = variable sans espace, valeur) ; « Vérifier » pour un secret AZURE_DEVOPS_PAT ; encart « PAT d'un dossier » retiré | vault.js | ✅ | ⬜ |
| Raccourci Back-office ↗ (3.99.8) : code TOTP du moment calculé avec le secret du coffre, ouvert après le # de /admin | salons.js, lib/vault | ✅ | ⬜ |
| Barre (3.99.9) : crayon « Renommer » retiré (celui de la liste, le double-clic sur le nom et Ctrl+Alt+R restent) | index.html, app.js | ✅ | ⬜ |
| Coller une image (Ctrl+V) dans le terminal : PNG enregistré, chemin tapé ; fichiers copiés = leurs chemins (3.99.11) | app.js | ✅ | ⬜ |
| Filtres de la liste au format web : boutons de même largeur, nombre en couleur de l'état (3.99.11) | app.js, style.css | ✅ | ⬜ |
| Terminal : « Tout en haut » / « Tout en bas » quand la conversation dépasse l'écran (3.99.13) | (natif d'abord) | ✅ | ⬜ |
| Nouvelle session : modèles en cartes, filtres par provenance, recherche, champ « input » d'un modèle d'extension (3.99.18) | atelier.js, app.js | ✅ | ⬜ |
