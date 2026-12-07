# CSM Tauri : plan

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
