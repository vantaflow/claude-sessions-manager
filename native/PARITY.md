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
| Analyse Sonar en fin de tour (3.85.0) : réglage, choix par session, pastille Sonar (l'analyse elle-même est dans le serveur) | app.js, settings.js | ⬜ | ⬜ |
| Recherche dans la liste (Ctrl+K) | app.js | ✅ | ⬜ |
| Terminal d'une session (sortie, saisie, redimensionnement, contenu d'avant) | app.js | ✅ | ⬜ |
| Terminaux à la demande (3.84) : seuls les terminaux utiles gardés entiers, copie compacte des autres, `/ws?lazy=1` + messages `sub` (avec `from`), `act`, positions `p` | app.js | ⬜ (reçoit toute la sortie, comme avant) | ⬜ |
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
| Dispositions 2 et 4 panneaux | app.js | ✅ | ⬜ |
| Palette de commandes (Ctrl+K) | palette.js | ✅ | ⬜ |
| Envoi groupé à plusieurs panneaux | app.js | ✅ | ⬜ |
| File d'attente, plafond de quota | app.js, quotastop.js | ✅ | ⬜ |
| Historique des conversations (reprendre, renommer, exporter) | app.js, panel.js | ✅ | ⬜ |
| Mes prompts, bibliothèque, modèles de session | app.js, settings.js | ✅ | ⬜ |
| Panneau Modifications (git : diff, commit, fusion) | panel.js | ✅ | ⬜ |
| Joindre un fichier, image collée | app.js | ✅ | ⬜ |
| Coffre | vault.js | ✅ | ⬜ |
| Mémoire (recherche, fiches, mémoire IA) | settings.js | ✅ | ⬜ |
| Réglages (14 onglets) | settings.js | ✅ | ⬜ |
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
| À traiter (demandes de toutes les sessions) | attention.js | ✅ | ⬜ |
| Recherche dans les sessions (3.84 : `GET /api/search` pour les sessions sans terminal) | app.js | ✅ | ⬜ |
| Bienvenue (premier lancement) | app.js | ✅ | ⬜ |
| Ramener dans csm (session lancée hors de l'app) | app.js | ✅ | ⬜ |
| Panneau de session : Chronologie, Consommation, Prompts, Mémoire | panel.js | ✅ | ⬜ |
| Version téléphone | mobile.js | 🌐 | 🌐 |
