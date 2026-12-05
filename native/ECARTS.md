# Écarts entre l'app web (Electron) et l'app native Windows

Inventaire du 05/12/2026 (lecture du code des deux côtés). Demande de l'utilisateur : tout porter « au millimètre
près, sans régression ». À chaque lot : rendu vérifié à l'écran sur une instance de test, autotest, puis version.
✅ porté · ⏳ en cours · ⬜ à faire

## Fonctions cassées (corrigées en 3.99.24)
- ✅ Extensions › Activer (champ `on`), compteurs, « Mettre à jour » (url), « Supprimer » (removable)
- ✅ Synchronisation › Créer un code / Activer (code enregistré dans syncCode puis synchro)
- ✅ Skills › Lancer (champ `command`)
- ✅ Verrouiller maintenant (`{t:'lock'}`), tickets `X-CSM-Unlock`, Changer / Retirer le mot de passe, reverrouillage auto
- ✅ Notifications : dnd, notifications, son, rappels ; Tester le son / la notification

## Écarts (du plus visible au moins visible)
| # | Fonction | Web | État |
|---|---|---|---|
| 1 | Raccourcis Ctrl+Alt (H, 1–9, ↑↓, A, G, P, K, E, B, I, U, F, ←→), Ctrl+Maj+1–9 ; marchent aussi terminal au focus | app.js:1645-1696 | ✅ 3.99.25 sauf B (#21) et Ctrl+Maj+1–9 (#50) |
| 2 | Menu clic droit du terminal (Copier, Copier tel quel, Coller, Joindre, Tout sélectionner, Effacer, Zoom, menu de session) | app.js:1153-1174 | ✅ 3.99.26 (Tout sélectionner : écran visible) |
| 3 | Zoom du terminal Ctrl+= / − / 0 | app.js:158, 234-240 | ✅ 3.99.25 |
| 4 | Copie remise en forme (lignes recollées, retrait/espaces de fin retirés) | copytext.js | ✅ 3.99.26 |
| 5 | Glisser-déposer des fichiers sur un terminal ou la fenêtre | app.js:107-116, 1125-1130 | ✅ 3.99.26 |
| 6 | Vignettes des pièces jointes et aperçu de l'image | app.js:1060-1100 | ✅ 3.99.26 |
| 7 | Panneau latéral ancré (suit la session, rafraîchi en fin de tour et toutes les 20 s) | panel.js | ✅ 3.99.28 |
| 8 | Onglet Chronologie (icônes, outil, chemin, heure) | panel.js:147-158 | ✅ 3.99.28 |
| 9 | Onglet Mes prompts (recherche, Copier, Réutiliser) | panel.js:162-190 | ✅ 3.99.28 |
| 10 | Onglet Mémoire (sujets, observations, autres sessions du dossier, Analyser maintenant) | panel.js:198-238 | ✅ 3.99.28 |
| 11 | Onglet Consommation (usage global, barres par jour, sessions gourmandes) | panel.js:245-266 | ✅ 3.99.28 |
| 12 | Modifications : pastille du nombre de fichiers, ↑↓, Proposer un message, confirmation de fusion | panel.js | ✅ 3.99.28 |
| 13 | Exporter la conversation depuis la session (.md, Markdown, imprimer/PDF) | panel.js:269-311 | ✅ 3.99.28 |
| 14 | Groupes : repli mémorisé, sous-groupes, + / ✎ / ✕, double-clic, menu du groupe | app.js:627-745, 790-815 | ✅ 3.99.27 |
| 15 | Glisser une session (ordre, groupe), groupes vides visibles | app.js:700-719, 844-855 | ✅ 3.99.27 |
| 16 | « Déplacer vers le groupe » en sous-menu | app.js:673-682 | ✅ 3.99.27 |
| 17 | Ligne de session : numéro 1–9, point non lu, ⏸ quota, ⇄ machine, infobulle, crayon/double-clic | app.js:823-843 | ✅ 3.99.33 : ⇄ machine d'origine, ⏸ quota, ⏳ file, état comme stateText, crayon au survol, double-clic renommer |
| 18 | Menu de session : entrées manquantes, libellé du plafond | app.js:1255-1283 | ✅ 3.99.29 : Insérer un prompt…, Envoyer à plusieurs sessions…, libellé « Plafond de quota (5 h ≥ …) » |
| 19 | Prompts : Insérer, file si occupée, {selection}, prompts d'extension | palette.js:287-354 | ✅ 3.99.29 : Insérer (collage sans Entrée), Envoyer (file si la session travaille), {selection} du terminal, variables anglaises, recherche approchante, étiquette en texte comme le serveur |
| 20 | Palette : recherche approchante, récents, Ctrl+Entrée, sections, actions | palette.js | ✅ 3.99.29 : sections Sessions / Actions / Prompts (+ extensions) / Skills / Modèles / Conversations, > / @, terme surligné, récents, Ctrl+Entrée dans un panneau, actions de l'app web |
| 21 | Envoyer à plusieurs sessions | palette.js:357-368 | ✅ 3.99.29 : Ctrl+Alt+B, palette et menu de session |
| 22 | Centre d'attention complet | attention.js | ✅ 3.99.30 : autorisations (risque, lecture), questions (réponse directe, brouillon gardé), tâches terminées à relire, Autoriser les lectures seules, une seule fenêtre, compteur du bouton |
| 23 | Oui / Toujours / Non dans l'en-tête d'un panneau | app.js:362-377 | ✅ 3.99.30 |
| 24 | Panneaux : glisser une session, numéro, branche, bandeau d'aide | app.js:356-389 | ✅ 3.99.30 : dépôt sur l'en-tête ou un panneau vide (le terminal est une fenêtre Win32), numéro, ⎇ branche, bandeau masquable |
| 25 | Mémoriser disposition, panneaux, filtre, session active | app.js:315-316, 768, 941 | ✅ 3.99.25 |
| 26 | Marquer « vue » une session terminée affichée (/seen) | app.js:955 | ✅ 3.99.30 |
| 27 | En-tête : badge file/quota, type d'extension, ⌨ dernière saisie, double-clic renommer | app.js:936-983 | ✅ 3.99.31 : file d'attente / reprise après quota (clic = file), type d'extension coloré, ⌨ dernière saisie, double-clic renommer, infobulles nom et dossier |
| 28 | Titre « (n) Claude Sessions » et pastille de la barre des tâches | app.js:858-861 | ✅ 3.99.31 : pastille de la barre des tâches ; titre mis à jour à chaque changement d'état |
| 29 | Toasts dans l'app | app.js:1117-1122 | ✅ 3.99.26 |
| 30 | Barre latérale : Skills, barre compacte, Piloter | index.html:25,31,48 | ⏳ 3.99.31 : Skills (en-tête), barre compacte (pied) ; reste Piloter une autre machine |
| 31 | Heure de réinitialisation des quotas | sidestatus.js:13-24 | ✅ 3.99.31 : « reset 18:40 » (ou « jeu 09:00 ») en infobulle des barres de quota |
| 32 | Réglages appliqués en direct (message settings) | app.js:480-484 | ✅ 3.99.32 : thème, barre compacte, groupes ; Réglages ouverts pas encore rafraîchis |
| 33 | Interface en anglais | i18n.js | ⬜ |
| 34 | Reverrouillage (lockOnHide, autoLockMinutes, relocked) | lock.js | ✅ 3.99.24 |
| 35 | Bandeau d'expiration de la connexion à Claude | auth.js | ✅ 3.99.33 : bandeau (Renouveler, Plus tard 24 h), notification une fois par jour, état en direct |
| 36 | Pilotage dans la fenêtre, bandeau « Pilotée depuis », Couper, accès web | remote.js | ⬜ |
| 37 | Synchro : code masqué/affiché ✅ 3.99.24, machines, place, Changer de code | settings.js | ⏳ |
| 38 | Synchro : plugins reçus, fichiers de Claude reçus | settings.js:140-160, 585-608 | ⬜ |
| 39 | Mémoire (Réglages) complète | settings.js:237-258, 491-580 | ✅ 3.99.36 : état des analyses (Reprendre, anciennes sessions), 4 sources, dossier / machine, fiches modifiables (À retenir, retirer, oublier, Analyser maintenant, Réanalyser par sujets), notes de Claude Code |
| 40 | Coffre : alertes PAT, conflits, import, secrets d'extension, organisations | vault.js:14-41 | ⬜ |
| 41 | Fenêtre « Accès à configurer » | extensions.js:84-131 | ⬜ |
| 42 | Tâches programmées complètes | settings.js:398-440 | ✅ 3.99.36 : prompt ou modèle, jours ou date, nom, prochaine échéance, dernier résultat, mise à jour en direct |
| 43 | Export / import .csmx lisible | transfer.js | ⬜ |
| 44 | Relancer les sessions après un réglage de démarrage | settings.js:121, 389-395 | ✅ 3.99.35 : proposition de relance après un réglage lu au démarrage |
| 45 | État RTK / Sonar | settings.js:125-131, 260-270 | ✅ 3.99.35 : état RTK (Sessions) et moteur Sonar (Qualité du code), Réessayer |
| 46 | Tester notification et son | settings.js:168-186 | ✅ 3.99.24 |
| 47 | Éditeurs installés (/api/editors) | settings.js:192-196 | ✅ 3.99.35 : liste des éditeurs installés, commande personnalisée seulement si choisie |
| 48 | Diagnostic et Journaux lisibles | settings.js:349-386 | ✅ 3.99.35 : rapport lisible, Actualiser, Copier le rapport ; journal filtrable, erreurs en couleur |
| 49 | Usage de Claude (indicateurs, graphiques, prévision) | dashboard.js | ⬜ |
| 50 | Fenêtre Skills (recherche, groupes, raccourcis, arguments) | skills.js:44-85 | ✅ 3.99.34 : recherche par mots, groupes (personnels, plugins, dossier), raccourcis ⌨ et Ctrl+Maj+1…9, arguments, commande, description dépliable |
| 51 | Bienvenue (vérification de l'installation), accueil mémoire IA | settings.js:655-712 | ✅ 3.99.34 : Claude Code installé / connecté, git, Copier la commande, Se connecter, Vérifier de nouveau ; annonce de la mémoire IA (Compris / Couper) |
| 52 | Vue d'un salon de collaboration | salons.js:265-295 | ⬜ |
| 53 | Session d'extension en mode Affichage par défaut | extensions.js:137 | ✅ 3.99.32 : Affichage par défaut, Terminal mémorisé par session |
| 54 | Modèle › Lancer = Nouvelle session pré-remplie | settings.js:220 | ✅ 3.99.32 : Nouvelle session pré-remplie (aussi depuis la palette), suppression confirmée |
| 55 | Bandeau « ancienne version du serveur » | app.js:1721-1738 | ✅ 3.99.33 : revérifié à chaque (re)connexion ; pas de bouton Redémarrer (le serveur peut être celui de l'app Electron) |
| 56 | Notification de plafond de quota | quotastop.js:64 | ✅ 3.99.32 |
| 57 | Recherche : défilement jusqu'à la ligne trouvée | palette.js:270-282 | ✅ 3.99.34 : un résultat par ligne, terme surligné, terminal amené à la ligne (approché : pas d'API de sélection dans le composant) |
| + | Accessibilité : noms des boutons de la barre latérale et de la navigation des Réglages | — | ⬜ |
