# CSM Tauri : plan

> **EN PAUSE (07/12/2026, décision de l'utilisateur)** : CSM Electron est devenu fluide sur le PC (3.99.52-53,
> exclusions Defender) ; gain mesuré de Tauri trop faible (§ 2.4). Étape 0 faite (§ 2.2), protections entre
> moteurs notées (§ 2.3). Pour reprendre : étape 1 (§ 4). Aucun code Tauri.

Nouvelle coquille de bureau pour Windows et macOS, à côté de l'app Electron (qui ne change pas) et du natif WPF.
Tauri utilise le moteur web du système (WebView2 sous Windows, WebKit sous macOS) au lieu d'embarquer Chromium :
app plus légère, moins de mémoire, démarrage plus rapide. L'interface (`public/`) et le serveur (`server.js`, `lib/`)
restent ceux de CSM, inchangés : seule la coquille (fenêtre, icône, notifications, mises à jour) est refaite en Rust.

Branche `feat/tauri`, dossier `tauri/`. Rien n'est fusionné dans `main` ni publié comme version de CSM avant
la parité complète (liste ci-dessous) et l'accord de l'utilisateur.

## 1. Règles de séparation (non négociables)

| Sujet | CSM Electron | CSM Tauri |
|---|---|---|
| Données | `claude-sessions` (APPDATA / Application Support) | `claude-sessions-tauri` (dossier à lui) |
| Port | 7890 | libre, à partir de 7891, gardé dans `DATA/tauri-port` ; jamais 7890 ; un port tenu par un autre serveur CSM (jeton différent) est sauté |
| Serveur | `node server.js` lancé par Electron | sa propre copie du serveur, lancée par Tauri ; jamais celui d'Electron ni du natif |
| Identité d'app | `com.claude-sessions.app` | `com.claude-sessions.tauri` (verrou d'instance unique, notifications, démarrage auto, raccourcis distincts) |
| Profil web | `userData` Electron | dossier WebView propre à Tauri |
| Compte Claude | `~/.claude` | le même par défaut ; compte séparé en option (`CLAUDE_CONFIG_DIR = DATA/claude-config`), comme le natif |
| Mises à jour | releases `v*` | releases `tauri-v*`, fichier de version à part : une mise à jour de l'une ne touche jamais l'autre |
| Arrêt / relance | — | Tauri n'arrête et ne relance que **son** serveur (par son port et son `server.pid`), jamais un autre |

**Sessions partagées, propriétaire unique.** Le moteur Tauri a son propre `machine-id` : par la synchro, il voit les
sessions de CSM Electron comme celles d'une autre machine (même PC). Une session créée dans Electron tourne et reste
dans Electron ; Tauri l'affiche (nom, groupe, état) sans la lancer. La reprendre dans Tauri ne se fait que sur
demande explicite (« Ramener ici »), jamais tout seul. Même chose dans l'autre sens.

**Rejoindre la synchro.** Au premier lancement, Tauri propose (bouton, jamais automatiquement) d'utiliser le même code
de synchro que CSM Electron de cette machine. Il ne modifie jamais les données d'Electron (lecture seule de son code,
avec l'accord de l'utilisateur).

## 2. Étape 0 : comprendre l'incident du natif (avant tout code)

Le natif WPF suit déjà ce modèle (moteur à part). Sur le PC, à son lancement :
- il affichait « Claude design » sans demande,
- « Synchro désactivée » sans action de l'utilisateur,
- les sessions sans leurs groupes,
- et les sessions de CSM Electron ont disparu.

Tauri reprend le même mécanisme : la cause doit être trouvée et corrigée (dans le serveur ou la synchro) avant
l'étape 2, avec un test qui reproduit « deux moteurs sur la même machine, même code de synchro » et vérifie :
- aucune session d'Electron disparaît,
- les groupes sont visibles des deux côtés,
- la synchro d'Electron reste active,
- chaque session ne tourne que dans son moteur.

### 2.1 Reprise sur le PC (Windows, machine KHALIL) : marche à suivre

À faire par la session « CSM » du PC, après `git fetch` et `git worktree add ../csm-tauri feat/tauri` (ou checkout
de `feat/tauri`). **Lecture seule d'abord** : ne rien supprimer, ne rien réécrire, ne pas arrêter CSM normal
(port 7890) ni ses sessions. Copier les fichiers à examiner dans un dossier de travail avant de les lire.

**Ce que l'utilisateur a vu (06/12, natif 3.99.46 à 3.99.48 environ) :**
1. le natif affichait un aperçu « Claude Design » qu'il n'avait pas demandé ;
2. « Synchro désactivée » alors qu'il n'avait rien désactivé ;
3. ses sessions dans le natif, mais sans leurs groupes ;
4. dans CSM normal (Electron), ses sessions avaient disparu ;
5. le PC « a bugué » (lenteur ou blocage) pendant que le natif tournait.

**Dossiers de données à comparer :**
| Copie | Dossier | Port |
|---|---|---|
| CSM normal (Electron) | `%APPDATA%\claude-sessions` | 7890 |
| Natif installé | `%APPDATA%\claude-sessions-native` | `native-port` dedans (7891…) |
| Natif portable | `CSM-natif-data` à côté de l'exe, sinon `%APPDATA%\claude-sessions-native-portable-<empreinte>` | `native-port` |
| État de l'interface du natif | `%LOCALAPPDATA%\claude-sessions-native` (`ui-state`, `server\<version>`, `webview-design`) | — |

Dans chaque dossier de données : `sessions.json`, `settings.json` (clé `syncCode` = synchro active ; ne jamais
afficher sa valeur), `sync-state.json`, `machine-id`, `server.log` (+ `.1`), `server-stderr.log`, `update.log`,
`token`, `server.pid`, `native-port`.

**Questions à trancher, dans l'ordre :**
1. *Chronologie.* Dans `server.log` de CSM normal et du natif : heures de démarrage et d'arrêt des serveurs autour
   du 06/12, version de chacun, qui a arrêté le serveur 7890 (`/api/shutdown` reçu ?). Les versions 3.99.43 et
   3.99.44 du natif arrêtaient le serveur partagé 7890 pour le mettre à jour (corrigé en 3.99.45) : le PC a-t-il
   tourné sur l'une d'elles ?
2. *Sessions disparues de CSM normal.* `sessions.json` de `%APPDATA%\claude-sessions` : combien de sessions,
   lesquelles marquées fermées / retirées / en veille, date de la dernière écriture. Comparer avec les sauvegardes
   (`.bak`, `claude-sync-backup`, copies de l'historique) et avec ce que le Mac voit encore par la synchro. Un
   serveur d'une autre version a-t-il réécrit ce fichier ? Une suppression ou une fermeture est-elle arrivée par la
   synchro (`sync-state.json`, lignes « sync » de `server.log`) depuis le moteur du natif ?
3. *Synchro désactivée.* `settings.json` du natif : `syncCode` présent ou non. Moteur neuf (3.99.45+) = dossier vide
   = pas de code : « désactivée » attendu mais jamais expliqué à l'utilisateur. Ou le code a été effacé
   (erreur de déchiffrement, code refusé : chercher « sync » dans `server.log`).
4. *Sessions sans groupes.* D'où le natif tenait-il ces sessions avec un dossier neuf (copie de `sessions.json`,
   synchro, historique de Claude Code `~/.claude/projects`) ? Les groupes voyagent dans le document de synchro
   `csmcfg-groups` (`lib/sync.js`) : reçu ou non ?
5. *Claude Design.* `MainWindow.xaml.cs` (vers la ligne 600) et `WebWindows.cs` ouvrent l'aperçu dès qu'un lien
   `claude.ai/artifact/…` passe dans un terminal. Une session qui affiche un ancien lien (reprise d'une conversation)
   suffit à l'ouvrir : l'ouvrir seulement sur un lien nouveau, ou au clic.
6. *PC bloqué.* Nombre de processus `claude`, `node`, `CsmNative` au moment du problème (deux moteurs relançant
   chacun les mêmes sessions = deux fois plus de `claude`) ; `server-stderr.log` des deux.

**Ensuite :** écrire la cause ici, corriger dans le serveur / la synchro / le natif sur `feat/native`, ajouter le test
« deux moteurs, même machine, même code de synchro » (`test/sync.test.js` : deux serveurs de test sur deux ports
et deux dossiers, jamais 7890), publier le correctif, puis passer à l'étape 1. Restaurer les sessions perdues de
CSM normal seulement avec l'accord de l'utilisateur, après lui avoir montré ce qui serait remis.

### 2.2 Résultat de l'étape 0 (07/12, sur le PC, lecture seule)

Chronologie du 05/12 au soir (heures UTC, journaux `server.log` et `update.log` des deux moteurs) :
- 22:31 et 22:47 : CSM normal s'installe en 3.99.46 puis 3.99.48 (mises à jour automatiques, serveur 7890 arrêté
  et relancé proprement : pas le natif).
- 22:48:53 : le natif (3.99.48) démarre **son propre moteur** sur 7892, dossier `%APPDATA%\claude-sessions-native`
  neuf (le portable avait pris 7891, dossier `Downloads\CSM-natif-data`, aucune session).
- ~22:50 : le moteur natif reçoit **9 sessions** (ANY, Ticket WFC, BCT CIRCULAIRE, UTV, ANY JASMIN, DEVOTEAMS, CSM,
  BAAS, ANY IBIS), toutes sans groupe : exactement des sessions de CSM normal.
- 22:56 : arrêt du moteur natif. 22:59 à 23:03 : le serveur de CSM normal redémarre (sans arrêt journalisé),
  se fige jusqu'à 25 s, 488 Mo, coffre « powershell : délai dépassé ».

Causes :
1. **Sessions disparues de CSM normal** : le moteur natif voyait les `claude` lancés par CSM normal dans le registre
   de Claude Code (`~/.claude/sessions`) comme des « sessions ouvertes dans un terminal » et les a **ramenées** :
   ramener arrête la session là où elle tourne et la relance chez soi. Corrigé en **3.99.53** : chaque moteur publie
   les sessions qu'il gère (`%TEMP%\csm-engines\<pid>.json`), aucun ne présente plus celles d'un autre (test
   « ramener : une session gérée par un autre moteur CSM n'est pas proposée »). Les 9 sessions sont revenues dans
   CSM normal avec leurs groupes (vérifié le 07/12) : rien à restaurer.
2. **Sans groupes** : conséquence de 1 (une session ramenée d'un terminal n'a pas de groupe).
3. **« Synchro désactivée »** : moteur neuf, pas de code de synchro (`settings.json` sans `syncCode`) : attendu, mais
   jamais expliqué. Amélioration listée dans `native/AMELIORATIONS.md` ; même règle pour Tauri (section 1).
4. **Aperçu Claude Design** : s'ouvrait tout seul sur un lien vu dans un terminal ; coupé en 3.99.53.
5. **PC bloqué** : 9 `claude` de plus dans le natif, en plus de ceux de CSM normal relancés par ses mises à jour ;
   serveur de CSM normal figé pendant la synchro. Pas de cause propre au natif au-delà de 1.

Pour Tauri : le correctif 1 est dans le serveur, donc commun à tous les moteurs ; le test « deux moteurs, même
code de synchro » reste à écrire avec l'étape 4 (synchro entre moteurs).

### 2.3 Protections entre moteurs : débat du 07/12 (party mode Claude + Mistral, sur le PC)

Débat à 3 agents (Architecte Claude ; Avocat du diable et Produit Mistral), 2 tours, synthèse par un Claude neutre.
À reprendre dans l'étape 1 (dossier propre dès le départ) et l'étape 4 (synchro entre moteurs) :
- **Grain = la session, pas la machine** : bail par session-id (pid + heure de démarrage du processus + battement
  daté) ; pas de verrou global sur `~/.claude` ni de moteur « élu » (rejetés par les 3 agents).
- **Propriétaire écrit dans les données** (`owner-engine` sur chaque session, et dans le Worker), jamais déduit d'un
  scan de processus ; présent dans Tauri dès la v1.
- **« Sans preuve, on ne touche à rien »** : une session d'un autre moteur (ou d'un moteur ancien, planté, ou absent
  du registre) est affichée, jamais arrêtée ni relancée.
- Registre `%TEMP%\csm-engines` : TTL et battement ; durée d'expiration d'un bail à fixer (PID réutilisé par
  Windows, moteur figé).
- Moteur neuf : expliquer « Synchro désactivée : aucun code » et proposer de rejoindre la synchro.
- Fichiers partagés (coffre, mémoire, settings, hooks) : écriture atomique et verrou par fichier.
- Hooks et quota : `CSM_ENGINE_ID` passé à chaque `claude` (événements filtrés par moteur), file d'attente de quota
  visible dans l'interface. Désaccord resté ouvert : l'Avocat juge le double déclenchement des hooks et la relance
  croisée insuffisamment traités.
- Tests exigés avant de publier Tauri : « 3 moteurs en parallèle, zéro session perdue » (dont un moteur ancien qui
  ignore le registre) et le gel de 25 s du 05/12 en non-régression.
### 2.4 Mesure de CSM Electron 3.99.53 sur le PC (07/12, avant tout code Tauri)
Exclusions Defender appliquées (09:25), 5 sessions `claude` ouvertes.
- Démarrage du serveur après la mise à jour : ~3,5 s (11:04:57 → 11:05:00), contre 6,5 à 17,7 s le 05/12.
- Réponse du serveur (`/api/sessions`) : 9 ms en médiane.
- Coût d'un hook : ~40 ms, que ce soit par `curl.exe` ou par Node (Electron en mode Node) : avec les exclusions
  Defender, lancer Node ne coûte plus cher.
- Mémoire privée : coquille Electron ~400 Mo (principal 74, GPU 195, page 119, aide 14), serveur 367 Mo, sessions
  `claude` 1,6 Go pour 5 sessions, `mcp.js` de la mémoire 19 Mo par session.
Ce que Tauri pourrait gagner : seulement la coquille (le serveur et les `claude` restent). WebView2 consomme lui
aussi 150 à 250 Mo : gain estimé 150 à 250 Mo et un démarrage un peu plus rapide, sur ~2,4 Go au total.

## 3. Inventaire complet de CSM Electron à reproduire

Tout ce qui est côté serveur et page (sessions, terminal, historique, synchro, coffre, Sonar, mémoire, quotas,
salons, pilotage, réglages…) vient avec le serveur et `public/` : rien à refaire. La liste ci-dessous couvre
**tout** ce que fait la coquille Electron (`electron/main.js`, `preload.js`, `updater.js`, `update-verify.js`).

### 3.1 Pont page ↔ app (`window.csmNative`)
La page appelle ces fonctions ; Tauri doit exposer le même objet avec les mêmes noms et réponses :

| Fonction | Rôle | Plugin / moyen Tauri |
|---|---|---|
| `platform` | `win32` / `darwin` | `@tauri-apps/plugin-os` |
| `pickFolder(initial)` | choisir le dossier d'une session (Nouvelle session, salons, réglages) | plugin `dialog` |
| `pickSave(name)` | où enregistrer un export `.csmx` ou une conversation `.md` (Téléchargements, sinon dossier perso) | plugin `dialog` |
| `saveText(file, text)` | écrire le `.md` choisi (seulement un chemin choisi dans la boîte, 50 Mo max) | commande Rust |
| `setAttention(n)` | nombre de sessions en attente : pastille, clignotement, icône | voir 3.4 |
| `focus()` | ramener la fenêtre | `window.show/set_focus` |
| `setTitleBar({height,color,symbolColor})` | Windows : barre de titre fondue aux couleurs de l'app | voir 3.2 |
| `allowPilot(origin)` | pilotage à distance : autoriser `http://127.0.0.1:<port>` du mandataire | commande Rust + garde de navigation |
| `notify(title, body, id)` | notification ; clic = ouvrir la session `id` | plugin `notification` (+ repli macOS) |
| `notifyTest()` | Réglages › Notifications › Tester : dit par quel moyen elle passe | commande Rust |
| `setPrefs({closeToTray})` | fermer = cacher ou quitter | état Rust |
| `toTray()` | ranger dans la zone de notification / barre des menus (sinon réduire) | tray |
| `appVersion()` | version de l'app (synchrone) | injectée au chargement |
| `restartServer()` | arrêt propre du serveur puis relance, recharge la page | commande Rust |
| `update(action)` / `onUpdate(cb)` | check / install / later / state, et suivi de l'état | voir 3.7 |
| `onAction(cb)` | actions venues du menu, de l'icône, d'une notification : `new`, `history`, `settings`, `select:<id>` | événement Tauri |

Toutes ces fonctions ne répondent qu'à la page du serveur local de Tauri (même origine), comme `trusted()`.

### 3.2 Fenêtre
- [ ] Taille, position et « agrandie » mémorisées (`app-window.json`) ; position ignorée si hors de tout écran ; 1400×900 par défaut, minimum 760×480.
- [ ] Couleur de fond selon le thème système avant le chargement (`#16181c` sombre, `#f4f1ec` clair) : pas de flash blanc.
- [ ] **Barre de titre propre à CSM, sous Windows comme sous macOS** (décision de l'utilisateur, 07/12) : plus de barre du système, la barre de session de l'app sert de barre de titre, à ses couleurs et suit le thème.
  - Windows : fenêtre sans bordure ; Réduire / Agrandir-Restaurer / Fermer dessinés par CSM à droite de la barre (survol rouge pour Fermer) ; zone de déplacement sur la barre (`data-tauri-drag-region`), double-clic = agrandir / restaurer ; bords redimensionnables ; ombre de fenêtre gardée ; dispositions d'ancrage de Windows 11 (survol du bouton Agrandir, Win+flèches, glisser contre un bord) à préserver ; pas de barre de menus.
  - macOS : barre de CSM jusqu'en haut de la fenêtre (`titleBarStyle: Overlay`, titre masqué), les trois boutons de macOS placés dans la barre de CSM et alignés sur elle, place réservée à gauche (comme le `padding-right` de Windows aujourd'hui) ; déplacement et double-clic (zoom) sur la barre ; plein écran natif gardé. Les boutons restent ceux de macOS (remplacés, on perdrait le plein écran, le zoom et l'ancrage de macOS).
  - Les éléments cliquables de la barre (boutons, champs) ne déplacent pas la fenêtre.
  - Remplace `setTitleBar` (couleurs envoyées à Windows) : sous Tauri, c'est la page qui dessine tout.
- [ ] Terminal réactif fenêtre en arrière-plan (pas de ralentissement des minuteurs), correcteur d'orthographe coupé.
- [ ] F5 = recharger (Windows) ; Cmd+R = recharger (macOS) ; Ctrl+R reste à Claude.
- [ ] Navigation verrouillée sur le serveur local ; tout lien externe (http, https, mailto) part dans le navigateur par défaut ; aucune nouvelle fenêtre.
- [ ] Pilotage à distance : la fenêtre peut aller sur l'origine exacte annoncée par `allowPilot`, y rester et revenir ; la page d'une autre machine n'a pas accès au pont ni aux liens externes.
- [ ] Téléchargements refusés, `<webview>` refusé ; permissions accordées seulement à la page locale : notifications, presse-papiers (lecture, écriture), plein écran.
- [ ] Fermer : selon le réglage, cacher (sessions et notifications continuent) ou quitter (le serveur et les sessions continuent) ; avec une version prête, quitter l'installe.
- [ ] Première fois rangée dans l'icône : explication (bulle Windows, notification macOS), une seule fois (`app-tray-hint`).
- [ ] macOS : Cmd+W garde l'icône du Dock ; « Réduire dans la barre des menus » cache aussi le Dock ; clic sur le Dock = rouvrir.
- [ ] Fin de session Windows / extinction / mise en veille / verrouillage : `POST /api/sync/now` avant la coupure.

### 3.3 Résistance aux pannes
- [ ] Page plantée ou affichage arrêté : fenêtre recréée (état visible/caché gardé) ; 3 fois en 1 min : attente de 15 s.
- [ ] Page figée 20 s : recréée.
- [ ] Page restée inachevée (`data-boot` / `data-ready`) : surveillée après 25 s ; si elle attend le serveur, on la laisse jusqu'à 3 min, sinon recréée.
- [ ] Chargement en échec : serveur relancé si besoin puis rechargement ; s'il ne démarre pas : message avec le chemin de `server.log`.
- [ ] Moteur web arrêté (équivalent du GPU tué) : fenêtre recréée. WebView2 : événement `ProcessFailed`.
- [ ] Erreurs imprévues de la coquille écrites dans `update.log` (256 Ko, rotation), jamais de fenêtre d'erreur bloquante.

### 3.4 Pastilles et attention
- [ ] macOS : nombre sur l'icône du Dock (pastille native si l'app est signée, sinon dessinée sur l'icône) ; un rebond du Dock par nouvelle attente si l'app n'est pas au premier plan.
- [ ] Windows : nombre en surimpression sur l'icône de la barre des tâches (« N sessions en attente », 9+ au-delà), clignotement de la fenêtre si elle n'est pas au premier plan, arrêté au retour.
- [ ] Icône de la zone de notification / barre des menus : point rouge quand une session attend.

### 3.5 Icône (zone de notification / barre des menus)
- [ ] Info-bulle : « N sessions actives · M en attente de réponse », rafraîchie toutes les 15 s.
- [ ] Menu reconstruit à chaque ouverture : sessions (12 au plus, pastille d'état + nom + état ; clic = ouvrir la session), « … et N autres », Ouvrir, Réduire dans la zone / barre des menus, état de la mise à jour (télécharger / redémarrer pour installer / progression), Nouvelle session…, Historique…, Réglages…, Rechercher des mises à jour, Lancer au démarrage (case), Recharger la fenêtre, Redémarrer le serveur, Quitter (ou « Quitter et installer la version X »).
- [ ] Windows : clic = afficher / cacher, clic droit = menu ; double-clic = ouvrir. macOS : menu au clic.

### 3.6 Menus macOS (selon la langue du système, FR / EN)
- [ ] App : À propos, Masquer, Quitter (les sessions continuent) Cmd+Q.
- [ ] Fichier : Nouvelle session Cmd+N, Historique Cmd+Shift+H, Réglages Cmd+,, Fermer la fenêtre.
- [ ] Édition : Annuler, Rétablir, Couper, Copier, Coller, Coller et adapter le style, Supprimer, Tout sélectionner (indispensable pour Cmd+C/V dans les champs).
- [ ] Présentation : Recharger Cmd+R, Plein écran.
- [ ] Fenêtre : Réduire, Réduire dans la barre des menus, Zoom, Tout ramener au premier plan.

### 3.7 Mises à jour
- [ ] Recherche toutes les 30 min, au lancement et au retour sur la fenêtre ; nouvel essai réseau (15 s, ×1, ×2, ×3) ; délai de 30 s par requête.
- [ ] Authenticité : seule une version signée par la clé du projet est téléchargée et installée (Tauri : signature minisign du plugin `updater`, clé privée en secret GitHub).
- [ ] Téléchargement en arrière-plan ; installation automatique quand : réglage `autoRestart` actif, aucune session au travail, fenêtre cachée ou réduite, ou ordinateur inactif depuis 5 min ; raison de l'attente dans `update.log`.
- [ ] Réglage `autoUpdate` respecté ; « Plus tard » : plus d'installation automatique de cette version jusqu'au prochain lancement.
- [ ] Avant installation : arrêt propre du serveur de Tauri (`/api/shutdown`, sinon signal), attente de sa vraie fin sous Windows (20 s max), puis installation ; sessions reprises au redémarrage.
- [ ] Installée en arrière-plan : l'app revient cachée (`start-hidden-once`).
- [ ] Version prête trouvée au lancement : installée tout de suite.
- [ ] macOS sans signature Apple : remplacement de l'app par un script (mot de passe seulement si le dossier n'est pas modifiable), sinon lien vers la release.

### 3.8 Serveur
- [ ] Copie du serveur livrée avec l'app + environnement Node embarqué (Node officiel en exécutable d'accompagnement, ou exécutable unique SEA) et `node-pty` compilé pour chaque système et architecture (Windows x64, macOS arm64 et x64).
- [ ] Lancé détaché (survit à la fenêtre), avec `CSM_DATA`, `--port`, `CSM_SYS_LANG` (langue du système), et sous macOS le PATH du shell de connexion (claude, git, node introuvables sinon).
- [ ] Un seul lancement à la fois ; attente qu'il réponde (30 s max).
- [ ] `server-stderr.log` gardé (2 Mo, rotation) avec une ligne par lancement.
- [ ] Surveillance toutes les 5 s : plus rien sur le port deux fois de suite = relancé ; port tenu mais sans réponse = figé, on attend sans tuer.
- [ ] Arrêt propre : `/api/shutdown` (dernière synchro), sinon signal au `server.pid` de Tauri, attente 15 s.
- [ ] Pilotage à distance actif (`remoteControl`) : l'ordinateur ne se met pas en veille de lui-même.
- [ ] Fuseau horaire aligné sur le système (`lib/tz`).

### 3.9 Démarrage
- [ ] Instance unique : second lancement = ramener la fenêtre.
- [ ] Lancer au démarrage de l'ordinateur, fenêtre cachée (`--hidden`) ; activé au premier lancement (désactivable).
- [ ] Le moteur de Tauri démarre même si CSM Electron ou le natif tournent déjà, sans les gêner.

### 3.10 Ce que le serveur doit savoir de la coquille
- [ ] Défender (Réglages › Général) : ajouter les dossiers et l'exécutable de Tauri à la liste des exclusions.
- [ ] Diagnostic, journaux, « À propos » : afficher « CSM Tauri », sa version, son port et son dossier de données.
- [ ] Bouton « Ouvrir l'app de bureau » / instructions d'installation du site : ajouter Tauri quand il sera publié.

### 3.11 Distribution
- [ ] Windows : installeur (NSIS, raccourcis Bureau et Menu Démarrer, sans droits administrateur) et version portable ; WebView2 déjà présent sur Windows 10/11, sinon installé par l'installeur.
- [ ] macOS : `.dmg` arm64 et x64 (ou universel), signature ad hoc comme aujourd'hui.
- [ ] Workflow GitHub à part (`tauri.yml`, tags `tauri-v*`), sans toucher `release.yml` ni `native.yml`.
- [ ] README et site (`docs/index.html`) mis à jour à la publication.

## 4. Étapes

| # | Étape | Fin de l'étape |
|---|---|---|
| 0 | Incident du natif (section 2) : cause trouvée, corrigée, test « deux moteurs même machine » | test vert, vérifié sur le PC |
| 1 | Squelette Tauri : fenêtre, serveur embarqué sur son propre port et dossier, page chargée, pont `csmNative` minimal (platform, pickFolder, focus, notify) | build CI Windows + macOS ; sur le PC, Tauri et Electron ouverts ensemble, chacun ses sessions |
| 2 | Comparaison : mémoire, démarrage, fluidité du terminal face à Electron sur le PC et le Mac | mesures notées ici ; on continue seulement si c'est nettement mieux |
| 3 | Fenêtre, pannes, pastilles, icône, menus (3.2 à 3.6) | cases cochées |
| 4 | Synchro entre les deux moteurs + « Ramener ici » (section 1) | test automatique + vérif sur le PC |
| 5 | Mises à jour signées, démarrage auto, distribution (3.7, 3.9, 3.11) | une mise à jour réelle installée sur PC et Mac |
| 6 | Parité vérifiée case par case, puis décision de l'utilisateur : publier, et garder ou non Electron | accord explicite |

## 5. Risques connus
- Deux moteurs web : xterm.js (rendu WebGL, sélection, presse-papiers) à vérifier dans WebKit (macOS) et WebView2 (Windows).
- macOS sans signature Apple : notifications refusées par le système comme pour Electron : repli par AppleScript à reprendre.
- Taille : Node embarqué ajoute environ 40 Mo compressés (toujours bien moins qu'Electron).
- Barre de titre propre à CSM : boutons Windows et ancrage de Windows 11 à vérifier sur le PC, place des boutons macOS à vérifier sur le Mac (3.2).
