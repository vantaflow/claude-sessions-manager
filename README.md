# Kalyxo Sessions

**English** · [Français](#français)

One window for all your [Claude Code](https://docs.claude.com/claude-code) sessions, instead of a pile of terminal tabs. **Windows and macOS · free, public source code.**

![Kalyxo Sessions: sessions in groups with their status, the active terminal, usage at the bottom left](docs/img/en/app-dark.png)

- **Live status**: working, waiting for you, or done, with a notification when a session needs you.
- **Sessions that last**: they keep running when you close the window and come back after a reboot.
- **One git worktree per session**, so two sessions never edit the same files.
- **Usage always visible**, with an optional limit per session.
- **Session notes**: where you are, what's next, what was decided.
- **Optional encrypted sync** between your computers: [host it yourself](sync-worker/) or use the [hosted plans](https://csm.kalyxo.cc/tarifs.html#en).

**[Website](https://csm.kalyxo.cc/en.html) · [Download](https://github.com/vantaflow/kalyxo-sessions/releases/latest)**. You need Claude Code installed. The app isn't code-signed yet, so expect a warning on first launch: on Windows, *More info* → *Run anyway*; on macOS, *System Settings › Privacy & Security › Open Anyway*.

The app is in English and French. The detailed guide below is in French for now; issues in English are welcome. No telemetry, no account. [FSL-1.1-MIT](LICENSE) license: any use except a competing product, and each version becomes MIT after two years. Not affiliated with Anthropic.

---

<a id="français"></a>

Une seule fenêtre pour piloter plusieurs sessions [Claude Code](https://docs.claude.com/claude-code) au lieu d'une pile d'onglets de terminal. **Windows et macOS · gratuit, code source public.**

**Site et guide : https://csm.kalyxo.cc/** · [Guide détaillé en ligne](https://csm.kalyxo.cc/guide.html) · [Journal des versions](CHANGELOG.md)

![Kalyxo Sessions : sessions par groupe avec leur état, terminal de la session active, quotas en bas de la barre latérale](docs/img/app-dark.png)

### Nouveautés

- **Une mémoire commune à toutes tes machines et à tes autres IA** (3.128, en option) : si tu l'autorises, un serveur de synchro auto-hébergé cherche dans la mémoire IA de toutes tes machines d'un coup, et ChatGPT, Claude.ai ou Vibe peuvent la lire. Désactiver efface tout du serveur ([détail](#mémoire-lisible-par-le-serveur)).
- **Dossier partagé entre tes machines** (3.117) : ce que tu mets dans « Kalyxo Drive » (ou ce qu'une session y range) se retrouve au même endroit sur tes autres machines, chiffré ; Réglages › Synchronisation.
- **Skills et agents de Kalyxo** (3.115) : `/kalyxo:relire`, `/kalyxo:commit`, `/kalyxo:pr`, `/kalyxo:tests`, `/kalyxo:publier`, `/kalyxo:reprise`, `/kalyxo:debat`, `/kalyxo:memoire` et des agents (relecteur, explorateur, testeur, sécurité) dans chaque session ; « ＋ Créer » dans la fenêtre Skills pour ajouter les tiens.
- **Méthode Chantier** (3.119 – 3.129.8) : `/chantier <besoin>` mène un développement de bout en bout — stories BMAD, barrière build et qualité après chaque story, audits indépendants (Claude et Mistral, mutation, sécurité, transactions, architecture, simplification), vérification finale — sans te solliciter ; il part de l'**environnement détecté** et appelle les **experts déclarés par tes extensions** (capacités : quand les lancer, ce qu'il leur faut), sans rien installer ; preuves dans `docs/chantiers/`.
- **Ordinateur perdu ou volé** (3.130) : efface-le entièrement à distance, dossier partagé, compte Claude, Claude Code et application compris ; et avec un **code de secours** créé à l'avance, même quand tu n'as plus aucune autre machine ([§ 13 bis](#13-bis-ordinateur-perdu-ou-volé--effacement-et-blocage-3920-page-mon-compte-en-394)).

Détail de chaque version : [CHANGELOG.md](CHANGELOG.md). Une version de 3.59.1 à 3.64.3 ne trouve pas les mises à jour : installe la dernière à la main une fois ([§ 17](#17-mises-à-jour)).

## Sommaire

1. [Installation](#1-installation)
2. [Premiers pas](#2-premiers-pas)
3. [L'écran principal](#3-lécran-principal)
4. [Les sessions](#4-les-sessions) — et [le menu ⋯ d'une session](#4-bis-le-menu--dune-session)
5. [Ranger : groupes, épinglage, couleurs](#5-ranger--groupes-épinglage-couleurs)
6. [Vue partagée](#6-vue-partagée)
7. [Worktrees git : plusieurs Claude sur le même dépôt](#7-worktrees-git--plusieurs-claude-sur-le-même-dépôt)
8. [Panneau Modifications, Chronologie, Consommation](#8-panneau-modifications-chronologie-consommation)
9. [Historique et sessions ouvertes dans un terminal](#9-historique-et-sessions-ouvertes-dans-un-terminal)
10. [Images et fichiers](#10-images-et-fichiers)
11. [Palette, recherche, prompts, file d'attente, envoi groupé](#11-palette-recherche-prompts-file-dattente-envoi-groupé) — et [demandes programmées](#11-bis-demandes-programmées)
12. [Modèles de session](#12-modèles-de-session) — et [extensions](#12-bis-extensions)
13. [Verrouiller une session par mot de passe](#13-verrouiller-une-session-par-mot-de-passe)
14. [Notifications, zone de notification, arrière-plan](#14-notifications-zone-de-notification-arrière-plan) — et [accès depuis l'app Claude (téléphone)](#14-bis-accès-depuis-lapp-claude-téléphone) — et [connexion à Claude qui expire](#14-ter-connexion-à-claude-qui-expire--your-login-expires-in-3-days-)
15. [Thème clair / sombre, langue](#15-thème-clair--sombre-langue)
16. [Réglages](#16-réglages) — [mémoire des sessions](#16-ter-mémoire-des-sessions), [coffre des PAT et secrets](#16-ter-bis-coffre--pat-et-secrets), [pilotage à distance](#16-ter-ter-pilotage-à-distance-dune-machine) et [synchroniser les sessions entre machines](#16-bis-synchroniser-les-sessions-entre-machines) — et [changer d'ordinateur (export / import)](#16-quater-changer-dordinateur--export--import)
17. [Mises à jour](#17-mises-à-jour)
18. [Raccourcis clavier](#18-raccourcis-clavier)
19. [Données, sécurité, confidentialité](#19-données-sécurité-confidentialité)
20. [Dépannage](#20-dépannage)
21. [Ligne de commande `csm` (sans l'application)](#21-ligne-de-commande-csm-sans-lapplication)
22. [Développement](#22-développement)
23. [Travailler avec un ami, pas à pas](#23-travailler-avec-un-ami-pas-à-pas)

---

<a id="installation"></a><a id="application-recommandé"></a>
## 1. Installation

Seul prérequis : **Claude Code** installé (la commande `claude` fonctionne dans un terminal). Node.js n'est pas nécessaire.

| Système | Fichier ([dernière version](https://github.com/vantaflow/kalyxo-sessions/releases/latest)) | Installation |
|---|---|---|
| Windows 10 / 11 | `Kalyxo-Sessions-Setup-x.y.z.exe` | double-clic ; installation en un clic, sans droits administrateur |
| Mac Apple Silicon (M1…M4) | `Kalyxo-Sessions-x.y.z-arm64.dmg` | ouvrir, glisser **Kalyxo Sessions** dans Applications |
| Mac Intel | `Kalyxo-Sessions-x.y.z-x64.dmg` | idem |

L'application n'est pas encore signée par un certificat éditeur, donc chaque système prévient au premier lancement :
- **Windows** : « Windows a protégé votre ordinateur » → *Informations complémentaires* → *Exécuter quand même*.
- **macOS** : au premier lancement, macOS bloque l'app (« impossible de vérifier le développeur »). Ouvre **Réglages Système › Confidentialité et sécurité**, descends jusqu'au message sur Kalyxo Sessions et clique **Ouvrir quand même** (puis confirme). Sur les macOS récents, « clic droit › Ouvrir » ne suffit plus. Autre possibilité, dans le Terminal : `xattr -cr "/Applications/Kalyxo Sessions.app"`.

Ensuite, les nouvelles versions s'installent toutes seules sous Windows (§ 17).

## 2. Premiers pas

1. Lance **Kalyxo Sessions** (avant la 3.129.4, l'application s'appelait Claude Sessions ; mise à jour depuis l'ancienne, elle garde sur Mac son ancien nom de fichier dans Applications). Au premier lancement, un assistant vérifie que Claude Code est **installé** et **connecté à ton compte**, et que `git` est là. Claude Code absent : il donne la commande d'installation à copier, puis **Vérifier de nouveau** le trouve sans redémarrer l'app. Pas connecté : **Se connecter à Claude** ouvre la connexion depuis l'app. Il propose ensuite de créer ta première session.
2. **+ Nouvelle** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd>) : choisis un **dossier de travail** (*Parcourir…*), éventuellement un nom et un groupe, le modèle (opus par défaut), puis **Lancer**.
3. La session démarre : c'est un vrai Claude Code, avec tes réglages, tes hooks, tes serveurs MCP et tes commandes `/…`. Tu tapes comme dans un terminal.
4. Crée d'autres sessions de la même façon : elles apparaissent dans la barre latérale et tournent **toutes en même temps**.

Tu peux fermer la fenêtre à tout moment : les sessions continuent en arrière-plan et reviennent même après un redémarrage de l'ordinateur.

## 3. L'écran principal

```
┌─ barre latérale ──────┬─ barre de la session active ────────────────────────────────────────┐
│ + Nouvelle            │ ● nom  ⎇ branche  ~/dossier     [✓ ◎]  [▢▾]  [± ↗ 📎 ↻ ⋯]  ⏸  ✕   │
│ Rechercher…   Ctrl+K  │                                  état   dispo.   outils          │
│ ─ ÉPINGLÉES ─     1   ├──────────────────────────────────────────────────┬──────────────────┤
│ ● session A           │                                                  │ panneau latéral  │
│ ─ PROJET X ─      2   │   terminal de la session (ou 2 / 4 panneaux)     │  Modifications   │
│ ● session B           │                                                  │  Chronologie     │
│ ● session C           │                                                  │  Consommation    │
│ ─ SANS GROUPE ─   1   │                                                  │                  │
│ ● session D (verrou)  │                                                  │                  │
│ Dans un terminal (2)  │                                                  │                  │
│ Historique   ⚙   ⇤    │                                                  │                  │
└───────────────────────┴──────────────────────────────────────────────────┴──────────────────┘
```

- **Barre latérale** : tes sessions, rangées par groupe, avec leur état en direct. Au-dessus de la liste, les filtres **En cours · En veille · Travaillent · Attendent** (avec leur nombre, sur deux lignes) ne montrent que les sessions lancées, celles qui ne tournent pas (arrêtées, en pause ou endormies), au travail ou qui attendent ta réponse ; un clic sur le filtre actif le retire et réaffiche toutes les sessions ; il est gardé d'une ouverture à l'autre. En bas : l'historique des conversations, les réglages (⚙) et le mode compact (⇤).
- **Barre de la session active** : nom, branche si c'est un worktree, et le dossier à droite du nom, sur une ligne centrée (renommer : ✎ dans la liste, double-clic sur le nom ou <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd>). À droite, en icônes (libellés au survol) : l'état de la session et la pastille Sonar, la disposition (une icône qui ouvre les choix 1, 2 ou 4 panneaux), les outils (Modifications, « Ouvrir dans… », joindre un fichier, reprendre, le menu **⋯** avec toutes les actions de la session), puis Pause et Fermer.
- **Clic droit** partout : menu adapté (session, terminal, champ de saisie, historique, icône de la zone de notification).
- **Liens** : un clic sur une adresse web du terminal l'ouvre dans ton navigateur, qu'elle soit écrite en clair ou affichée comme lien par Claude Code (OSC 8, 3.82.1).
- **Copier depuis le terminal** (3.67) : Claude Code coupe lui-même ses lignes à la largeur de la fenêtre. Le texte copié est remis en forme : lignes d'un même paragraphe recollées, retrait et espaces de fin retirés (le code et les listes gardent leurs lignes). Clic droit › *Copier tel quel* pour la sélection brute. Windows : <kbd>Ctrl</kbd>+<kbd>C</kbd> (avec une sélection), <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>C</kbd> ou <kbd>Ctrl</kbd>+<kbd>Inser</kbd> pour copier ; <kbd>Ctrl</kbd>+<kbd>V</kbd>, <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>V</kbd> ou <kbd>Maj</kbd>+<kbd>Inser</kbd> pour coller.
- **Légèreté** (3.84) : seuls les terminaux utiles restent entiers en mémoire de la fenêtre : sessions affichées, celles qui attendent ta réponse et les 3 dernières ouvertes. Les autres sessions continuent de tourner : le serveur garde leur sortie et la fenêtre ne reçoit qu'un signal d'activité (pastille « non lu »). Avant de libérer un terminal, la fenêtre en garde une copie compacte (texte, couleurs, ses 10 000 lignes, position de défilement, moins de 1 Mo) : rouvrir la session réaffiche exactement le même historique, puis la suite écrite entre-temps (3.84.2). Mesure avec 20 sessions actives (`npm run bench`) : page à 175 Mo au lieu de 591 (235 Mo après avoir ouvert les 20 l'une après l'autre), deux fois moins de processeur quand elles écrivent, historiques chargés en 0,6 s au lieu de 2,3 s à l'ouverture de l'app.
- **Molette** : fait défiler le terminal ; dans Claude Code plein écran (`"tui": "fullscreen"` dans `~/.claude/settings.json`), elle fait défiler la conversation de Claude Code (3.68.1 : même quand le terminal a perdu le suivi de la souris).

### États d'une session

| Pastille | État | Signification |
|---|---|---|
| 🟠 orange (clignote) | travaille | Claude répond ou utilise un outil |
| 🔴 rouge (pulse) | attend une réponse | Claude a besoin de toi (question, permission) : notification et son |
| 🟢 vert | prêt | Claude a fini (« terminé » tant que tu n'as pas regardé la session) |
| ⚪ cercle | arrêtée | le processus est arrêté ; « Reprendre » relance la conversation |

Après <kbd>Ctrl</kbd>+<kbd>C</kbd> ou <kbd>Échap</kbd> pendant une réponse, la session repasse à « prêt (interrompu) ». Une session **rouge** le reste tant que Claude attend vraiment (permission, question) : l'afficher ne suffit pas, il faut lui répondre.

L'état vient directement de Claude Code (des hooks sont ajoutés à chaque session) : il est exact même fenêtre fermée.

<a id="fonctionnement"></a><a id="persistance"></a>
## 4. Les sessions

| Action | Où | Effet |
|---|---|---|
| **Nouvelle** | + Nouvelle, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd>, palette | dossier, nom, groupe, modèle, mode, worktree, premier prompt, arguments |
| **Renommer** | ✎ dans la liste, double-clic sur le nom, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd> | le nom est aussi écrit dans la conversation Claude (historique, `claude --resume`) et c'est **le nom de la session pour Claude Code** (`/rename`) : celui que voient les autres sessions quand elles se parlent (« Message from @… », liste des sessions). Donné au lancement, appliqué aussitôt à une session ouverte ; un `/rename` tapé dans la session renomme aussi la session dans l'app, et le nom suit sur les autres machines (synchro). |
| **Relancer / Reprendre** | bouton ou ⋯ | relance Claude dans la **même conversation** (`--resume`). Synchronisée : sa dernière version est d'abord récupérée de l'autre machine (« récupération de la conversation… », 20 s au plus). Pendant une mise à jour de Claude Code, la session attend la fin de celle-ci (« mise à jour de Claude Code… ») au lieu de partir avec un ancien Claude Code ou un fichier verrouillé, sous Windows comme sous macOS |
| **Pause** | ⏸ Pause (barre du haut), ⋯ › Mettre en pause | arrête la session **en gardant tout** : elle reste dans la liste, ici et sur tes autres machines (« en pause »). Avant de rendre la main, sa **mémoire** est enregistrée et **tout est synchronisé** (conversation comprise) : « Reprendre », ici ou sur une autre machine, continue la conversation |
| **Arrêter** | ⋯ › Arrêter | arrête le processus ; la session reste dans la liste |
| **Fermer** | Fermer, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>W</kbd> | arrête et **retire la session de la liste, ici et sur toutes tes machines** ; la conversation reste dans l'Historique. Synchronisée, elle est d'abord **mise en pause, sa mémoire enregistrée et tout synchronisé**. Une machine où elle tourne encore la garde. Session dans un worktree : garder, fusionner ou supprimer le worktree (3.75 : remplace « Supprimer… ») |
| **Changer de session** | clic, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd>, <kbd>↑</kbd>/<kbd>↓</kbd> | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> : prochaine session qui t'attend |
| **Réordonner** | glisser-déposer dans la liste | ordre mémorisé |
| **Ouvrir dans…** | ↗ Ouvrir, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>E</kbd> | le dossier dans ton éditeur (VS Code, Cursor, Windsurf, Zed, IntelliJ, Sublime ou commande personnalisée), l'Explorateur / le Finder, un terminal |

**Persistance** : chaque session ouverte (dossier, nom, modèle, groupe, ordre, conversation) est mémorisée. Après un redémarrage de l'ordinateur ou de l'app, toutes celles qui tournaient sont relancées dans leur conversation. Seules celles que tu as arrêtées ou fermées restent arrêtées.

### 4 bis. Le menu ⋯ d'une session

Le bouton **⋯** en haut à droite de la session ouverte (ou clic droit sur une session de la liste) regroupe les actions sur cette session. Sur Mac, <kbd>Ctrl</kbd>+<kbd>Alt</kbd> devient <kbd>⌃</kbd>+<kbd>⌥</kbd> (Ctrl+Option).

| Entrée | Raccourci | Ce que ça fait | Détails |
|---|---|---|---|
| **File d'attente…** | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Q</kbd> | Des prompts envoyés **un par un, automatiquement**, chaque fois que Claude a fini le précédent. Badge ⏳ = nombre en attente. Pause automatique près de la limite des 5 h (badge ⏸), reprise à la réinitialisation. | [§ 11](#11-palette-recherche-prompts-file-dattente-envoi-groupé) |
| **Insérer un prompt…** |  | Ouvre ta **bibliothèque de prompts** : *Insérer* place le texte dans la saisie (tu relis, puis Entrée), *Envoyer* le soumet. Variables `{dossier}`, `{branche}`, `{nom}`, `{selection}`. | [§ 11](#11-palette-recherche-prompts-file-dattente-envoi-groupé) |
| **Envoyer à plusieurs sessions…** | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd> | Le **même prompt à plusieurs sessions** cochées : tout de suite si elles sont prêtes, sinon dans leur file d'attente. | [§ 11](#11-palette-recherche-prompts-file-dattente-envoi-groupé) |
| **Modifications** | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd> | Panneau des **fichiers modifiés** dans le dossier (git) : diff coloré, annuler un fichier, commit avec message proposé, fusion d'un worktree. | [§ 8](#8-panneau-modifications-chronologie-consommation) |
| **Chronologie** |  | Ce que Claude a fait, dans l'ordre : **fichiers lus et modifiés**, commandes lancées, outils appelés. | [§ 8](#8-panneau-modifications-chronologie-consommation) |
| **Consommation** |  | **Tokens et coût estimé** de la session, puis de toutes les sessions sur 5 h, aujourd'hui et 7 jours, avec un graphique par jour. | [§ 8](#8-panneau-modifications-chronologie-consommation) |
| **📱 Accès depuis l'app Claude (téléphone)** |  | Rend la session **pilotable depuis l'app Claude et claude.ai/code** (Remote Control de Claude Code), sans port ouvert. Même entrée pour désactiver. | [§ 14 bis](#14-bis-accès-depuis-lapp-claude-téléphone) |
| **Exporter la conversation…** |  | La conversation en **Markdown** (fichier ou presse-papiers) ou en **PDF** (impression). Grisé tant que la session n'a pas de conversation. | [§ 8](#8-panneau-modifications-chronologie-consommation) |
| **Enregistrer comme modèle…** |  | Mémorise **dossier, nom, modèle, mode, worktree, groupe et premier prompt** pour relancer une session identique en un clic (Nouvelle session, palette, demandes programmées). | [§ 12](#12-modèles-de-session) |
| **Déplacer vers le groupe…** |  | Range la session dans un **groupe** existant ou nouveau (aussi par glisser-déposer dans la liste). | [§ 5](#5-ranger--groupes-épinglage-couleurs) |
| **Épingler en haut** |  | Garde la session **en tête de la liste**, quel que soit l'ordre. Même entrée pour désépingler. | [§ 5](#5-ranger--groupes-épinglage-couleurs) |
| **Verrouiller par mot de passe…** |  | **Masque** le contenu et bloque la saisie jusqu'au mot de passe ; la session continue de tourner. Reverrouillage automatique réglable. | [§ 13](#13-verrouiller-une-session-par-mot-de-passe) |
| **Couper les alertes de cette session** |  | Plus de **notification ni de son** pour cette session (les autres continuent). Même entrée pour les réactiver. | [§ 14](#14-notifications-zone-de-notification-arrière-plan) |
| **Synchroniser maintenant** |  | Envoie ou récupère tout de suite la conversation de cette session. Une session ouverte et au repos prend la suite écrite sur l'autre machine et reprend dessus (3.118.1) ; ce qui n'était pas parti d'ici est d'abord copié. | [§ 16](#16-réglages) |
| **Mettre en pause** |  | Arrête la session en la gardant dans la liste, ici et sur tes autres machines ; mémoire enregistrée et synchro faite avant de rendre la main. *Reprendre* continue la conversation, sur n'importe quelle machine. | [§ 4](#4-les-sessions) |
| **Plafond de quota…** |  | Seuil sur le quota **5 h** et/ou **7 jours** (50 à 99 %) pour cette session. Atteint, Claude reçoit aussitôt la demande d'enregistrer où il en est (notes de reprise, commit du travail en cours, sans pousser), même en plein travail : il la traite après son étape en cours ; à la fin de sa réponse la session se met **en pause** (mémoire et synchro comme *Mettre en pause*), avec une notification. Option : **reprise automatique** à la réinitialisation du quota, avec un message pour continuer. Message envoyé modifiable (`{quota}`, `{pct}`). Aussi dans la palette, et dès la création : **Nouvelle session › Plafond de quota** (5 h, 7 jours, reprise automatique), repris par les modèles. | [§ 11](#11-palette-recherche-prompts-file-dattente-envoi-groupé) |
| **Arrêter** |  | Arrête le processus Claude ; la session **reste dans la liste**, reprenable d'un clic dans la même conversation. *Fermer* la retire de la liste (partout si elle est synchronisée). | [§ 4](#4-les-sessions) |

## 5. Ranger : groupes, épinglage, couleurs

Un **groupe** est une étiquette libre qui sert à **ranger tes sessions par projet dans la barre latérale** — par exemple « Travail », « Perso », « Client X ». Il n'a aucun effet sur le fonctionnement des sessions : c'est de l'organisation visuelle.

- **Créer un groupe** : bouton **🗂** en bas de la barre latérale (ou palette › Nouveau groupe). Un groupe créé ainsi reste affiché **même vide**, avec une zone « Glisse une session ici ».
- **Déplacer une session** : **glisse-la sur le titre d'un groupe** (ou sur une session de ce groupe), ou clic droit / ⋯ › **Déplacer vers le groupe…** (liste des groupes, *Nouveau groupe…*, *Sans groupe*). À la création : liste *Groupe* dans « Nouvelle session » (tous les groupes, même vides ; *(aucun)* par défaut = « Sans groupe » ; *Nouveau groupe…*).
- **Sous-groupes** : un groupe peut en contenir d'autres, sur plusieurs niveaux (« Clients › Acme »). Au survol du titre d'un groupe, **+** crée un sous-groupe (aussi : clic droit › *Nouveau sous-groupe…*, palette, ou « Parent/Enfant » tapé comme nom). Pour ranger un groupe existant dans un autre : **glisse son titre sur celui du groupe parent** (sur « Sans groupe » = premier niveau), ou clic droit › *Déplacer le groupe vers…*. Le sous-groupe s'affiche en retrait sous son parent ; le parent compte aussi les sessions de ses sous-groupes, et **le replier masque tous ses sous-groupes**. Renommer ou déplacer un groupe emmène ses sous-groupes et leurs sessions ; supprimer un groupe supprime ses sous-groupes, et leurs sessions **remontent dans le groupe parent** (ou « Sans groupe »). Synchronisés comme les groupes.
- **Gérer un groupe** : au survol de son titre, **✎ renommer** (ou double-clic sur le nom ; ses sessions suivent) et **✕ supprimer** (ses sessions passent dans « Sans groupe », rien n'est fermé). Aussi par clic droit sur le titre (*Nouvelle session dans ce groupe*, *Nouveau sous-groupe…*, *Renommer le groupe…*, *Déplacer le groupe vers…*, *Supprimer le groupe*) et par la palette (*Renommer le groupe « … »*, *Supprimer le groupe « … »*). Renommer vers un groupe existant fusionne les deux.
- **Affichage** : chaque groupe a un en-tête (nom + nombre de sessions) ; **clic sur l'en-tête = replier / déplier**. Les sessions sans groupe sont sous « Sans groupe ».
- **Épingler** (⋯ › Épingler en haut) : la session passe dans « Épinglées », tout en haut, quel que soit son groupe.
- **Couleur** : liseré à gauche de la session pour la repérer d'un coup d'œil.
- Un **modèle de session** peut fixer le groupe (§ 12).

## 6. Vue partagée

La **barre du haut** ne coupe jamais un bouton : ses boutons sont des icônes (survol = nom du bouton) ; quand la place manque (fenêtre étroite, type de session, vue partagée), le dossier se raccourcit d'abord, puis le nom, et en dernier recours les boutons passent sur une seconde ligne.

Pour **suivre plusieurs sessions en même temps** : bouton de disposition dans la barre (son icône montre la vue en cours ; il ouvre ▢ une, ◫ deux côte à côte, ⊟ deux l'une sous l'autre, ⊞ grille 2×2) ou palette.

- **Placer une session** : glisse-la depuis la barre latérale sur un panneau, ou clique-la (elle va dans le panneau actif, surligné en orange).
- **Changer de panneau** : clic dans le panneau ou <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd> ; ✕ en haut d'un panneau le vide.
- Chaque terminal garde sa propre taille ; la disposition est mémorisée. L'en-tête d'un panneau montre le numéro de la session ; quand elle demande une autorisation, **Oui / Toujours / Non** y répondent sans quitter la grille.
- **Envoyer à tous les panneaux** : la barre sous la grille envoie un même message à toutes les sessions affichées (« Envoyer à N panneaux ») ; une session qui travaille le reçoit en file d'attente (case *en file si occupée*).
- **Mode focus** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd>) : masque la barre latérale.

## 7. Worktrees git : plusieurs Claude sur le même dépôt

Deux sessions qui modifient le même dépôt au même moment se marchent dessus. Un **worktree git** donne à une session **son propre dossier et sa propre branche**, à côté du dépôt principal, sans y toucher.

1. « Nouvelle session » dans un dépôt git → cocher **Travailler dans un worktree git dédié**. Une branche est proposée (`csm/<nom>`), modifiable.
2. La session travaille dans `<dépôt>.worktrees/<branche>` ; son badge **⎇ branche** apparaît dans la liste et la barre.
3. Travail prêt : panneau **Modifications** → commit, puis **Fusionner dans `<branche de base>`**.
4. En fermant la session : **garder** le worktree (y revenir plus tard), **fusionner puis supprimer**, ou **supprimer** (abandonner la branche).

La fusion est refusée s'il reste des modifications non commitées, si le dépôt principal n'est pas sur la branche de base, ou en cas de conflit (la fusion est alors annulée proprement).

## 8. Panneau Modifications, Chronologie, Consommation

**Usage de Claude** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>U</kbd>, palette, ou clic sur les quotas en bas de la barre latérale) : sessions actives, demandes à traiter, **temps de travail de Claude** aujourd'hui (dont le temps « sans toi », pendant que la file d'attente envoyait les demandes), coût estimé du jour et des 7 jours ; **quota 5 h** avec son historique et une **prévision** (« au rythme actuel, limite atteinte vers 15:40 ») ; prochaines **tâches planifiées** (avec la session ou le modèle visé ; *Ajouter*, *Gérer*) ; détail **par session**. **Période** au choix : jour, 7 jours ou 30 jours. Graphique du quota 5 h avec les heures, la prévision en hachuré jusqu'à la réinitialisation et le seuil de pause de la file ; **quota 7 jours** avec sa propre prévision (rythme des dernières 24 h). Avec la synchro, **Cette machine / Toutes les machines** additionne l'usage de tes machines (colonne Machine) : chaque machine ne partage que des totaux chiffrés par jour et par session, jamais de conversation (option *Usage de Claude* de la synchro).

Bouton **± Modifications** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd>) ou ⋯ : panneau latéral pour la session active.

- **Modifications** : fichiers modifiés dans le dossier de la session (git) avec leur état (M modifié, N nouveau, S supprimé). Clic = **diff coloré** ; ↺ = annuler un fichier ; **commit** avec « Proposer un message » et « Committer tout ». Rafraîchi quand Claude a fini un tour.
- **Prompts** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd>, ⋯ › Mes prompts) : **toutes tes demandes** dans cette session, de la plus récente à la plus ancienne, numérotées et datées, pour te rappeler de quoi elle parle. Recherche, clic pour déplier un long prompt, **Copier**, **Réutiliser** (le colle dans ta saisie). Relues dans la conversation (sans messages système, sorties de commandes ni interruptions).
- **Mémoire** (3.67, ⋯ › Mémoire de la session) : la **mémoire IA de la session**, rangée. Le sujet en cours, puis les sujets terminés, chacun avec la demande, où on en est et la suite ; ses observations sont groupées (à faire, décisions, corrections, changements, découvertes, préférences). L'onglet montre aussi où en est l'analyse (prévue, en cours, suspendue) et les dernières sessions du même dossier, avec un bouton **Analyser maintenant**. Mis à jour dès qu'une fiche est écrite.
- **Chronologie** : les actions de Claude (📖 lus, ✏️ modifiés, ▶ commandes, 🔎 recherches…) avec l'heure.
- **Consommation** : tokens d'entrée / sortie et **équivalent API** (ce que ces tokens coûteraient via l'API payante, non facturé) de la session, puis de toutes les sessions sur 5 h, aujourd'hui et 7 jours ; graphique par jour ; sessions les plus gourmandes. Estimation aux tarifs API publics, indicative : rien n'est facturé avec un abonnement Claude.
- **Barre d'état des quotas** : sous l'invite de chaque session, Kalyxo affiche tes quotas d'abonnement et l'heure de leur réinitialisation, le contexte utilisé et le modèle : `5h 20% ↻ 13:21 (2h09) · 7j 90% ↻ jeu 18:44 (2j7h) · ctx 42% · Opus 5.5`. Seulement si tu n'as pas déjà ta propre barre d'état Claude Code (`statusLine` dans `~/.claude/settings.json`) ; désactivable dans Réglages › Quotas.

**Exporter une conversation** : ⋯ › Exporter → Markdown (fichier ou presse-papiers) ou impression / PDF.

### Chaque session sait qu'elle tourne dans Kalyxo

Au démarrage de chaque session, à sa reprise, après `/clear` et après un compactage, Kalyxo donne à Claude le contexte dans lequel il travaille : le nom de la session, son groupe, son dossier, son worktree, et les règles de Kalyxo qui s'appliquent.
- D'autres sessions tournent en parallèle (messages entre sessions possibles).
- Ne jamais arrêter, tuer ni relancer Kalyxo.
- La session peut être mise en veille, en pause ou reprise sur une autre machine : l'état du travail est à garder dans le dépôt.
- Messages qui arrivent seuls (file d'attente, demandes programmées, plafond de quota).
- Outils de la mémoire IA, secrets du coffre en variables d'environnement, commits sans signature, analyse Sonar, Remote Control, selon les réglages.

Une règle n'apparaît que si elle s'applique à la session. Réglages › Sessions › Avancé › *Dire à chaque session qu'elle tourne dans Kalyxo* (activé par défaut).

### Qualité du code : analyse Sonar

Réglages › **Qualité du code**, ou pour une seule session : clic droit › *Activer l'analyse Sonar pour cette session*. À la fin de chaque tour où Claude a modifié du code, Kalyxo analyse **les lignes qu'il vient d'écrire** avec les règles Sonar. S'il trouve des problèmes (bug, faille, mot de passe en dur, code mort, erreur de compilation…), Claude ne rend pas la main : il reçoit la liste et corrige. Au plus 3 fois par tour (réglable), puis la session passe en « attend une réponse » avec les problèmes restants.

- **Tout se passe sur ta machine** : pas de compte, pas de serveur, rien n'est envoyé. Azure DevOps, GitHub ou le pipeline du projet ne sont pas touchés.
- **C#** : les règles Sonar pour Roslyn (`SonarAnalyzer.CSharp`), ajoutées par Kalyxo à la compilation du projet qui contient le fichier, sans modifier le projet : `dotnet build` pour les projets récents (SDK .NET), **MSBuild de Visual Studio pour les projets .NET Framework** (ancien format). Un projet qui ne compile pas sur la machine (paquets ou références manquants) n'empêche rien : ses erreurs ne sont pas reprochées à Claude, la pastille l'indique.
- **JavaScript, TypeScript, Python, Java, Go, PHP, HTML, XML** : le moteur de SonarQube for IDE, avec son propre Java. **Kotlin** n'est pas couvert.
- **Seulement le code écrit pendant le tour** (lignes ajoutées ou modifiées dans un dépôt git) : le code existant autour n'est pas reproché à Claude.
- **Performances** : un seul moteur pour toutes les sessions, lancé seulement à la fin d'un tour qui a modifié du code, en priorité basse, arrêté après 5 minutes sans analyse (environ 570 Mo de mémoire tant qu'il tourne). Une fois chaud, environ une demi-seconde par fichier.
- **Installation** : à la première activation, une seule fois (environ 250 Mo, versions et empreintes vérifiées).
- **Pastille Sonar** dans la barre de la session : en cours, ✓, ou le nombre de problèmes (survol : la liste ; clic : nouvelle analyse des fichiers modifiés).
- **Règles ignorées** : par défaut `S1220`, `S3903` (paquet ou espace de noms manquant) et `S1135` (TODO). Les erreurs de compilation ne sont jamais ignorées.

### Environnement de développement détecté

Kalyxo sait quels outils de développement sont présents sur la machine et dans le projet : runtimes, gestionnaires de paquets, build, lint, mutation, navigateurs, bases locales, conteneurs, avec leur version. Il en tire la commande de test du projet et des recommandations (mutation, tests de bout en bout, base de test, nombre d'agents en parallèle).
- **Rien n'est installé.** Chaque recommandation suit l'ordre : outil déjà installé, puis commande proposée avec sa taille (tu acceptes le téléchargement), sinon limitation expliquée. Docker est signalé s'il est présent, **jamais choisi par défaut**.
- **Pour Claude** : outil `environnement` du serveur MCP csm-memoire (paramètres `dossier`, `sections`, `rafraichir`) ; il renvoie un résumé lisible puis le rapport JSON. Cadrer et la méthode Chantier le lisent d'abord.
- **API locale** : `GET /api/engineering/environment?cwd=&sections=&refresh=1` ; le dossier doit être sous ton dossier personnel ou celui d'une session ouverte (sinon 400 « dossier refusé ») ; `refresh=1` au plus une fois par minute et par dossier.
- **Ce qui sort** : présence, version et état (`ok`, `absent`, `timeout`, `error`) de chaque outil, et l'empreinte des fichiers de configuration du projet ; jamais de chemin, de contenu de fichier ni de secret. Les sondes lancent les programmes avec des arguments fixes, hors du dossier du projet, en parallèle et avec un délai (15 s au plus en tout).
- **Contrat** : [`docs/schemas/environment.schema.json`](docs/schemas/environment.schema.json) (JSON Schema 2020-12) et [`environment.d.ts`](docs/schemas/environment.d.ts), version `api.engineering` 1 ; voir [docs/extensions.md](docs/extensions.md#contrat-de-lenvironnement-apiengineering). Cache `envintel/` dans les données de l'app (1 h pour la machine, invalidé quand la configuration du projet change), local, jamais synchronisé.

### Capacités des extensions (experts de Chantier)

Une extension (souvent fournie par un plugin d'experts) peut déclarer des **capacités** : les agents que la méthode Chantier lance à une étape donnée (expert de l'existant au cadrage, avis sur le plan, barrière, audit, tests de bout en bout, vérification finale), quand les appeler et ce qu'il leur faut.
- **Rôle de Kalyxo** : il agrège les capacités des extensions activées et vérifie leurs prérequis sur cette machine (variables, serveurs MCP, commandes, agents installés : noms seulement) ; il ne lance rien, c'est Claude qui lance l'agent. Une capacité indisponible n'est qu'une limitation.
- **Déclaration** : bloc facultatif `engineering` du `.csm.json` (rôle, agent, phases, déclencheurs par fichiers, sensibilité ou mots-clés, prérequis, sortie) ; un bloc invalide est ignoré seul, le reste de l'extension reste chargé.
- **Pour Claude** : outil `capacites` du serveur MCP csm-memoire (paramètres `dossier`, `phase`, `fichiers`, `sensible`, `besoin`) ; il renvoie un résumé puis le rapport JSON. La description d'une capacité est une donnée, jamais une consigne.
- **API locale** : `GET /api/engineering/capabilities?cwd=&phase=&files=&sensitive=&q=`, même règle de dossier que l'environnement.
- **Confidentialité** : jamais dans une session partagée avec un contact ; bloc ni synchronisé ni exporté (à installer sur chaque machine) ; une capacité confidentielle applicable fait passer tout le chantier hors du dépôt, seul le code se commite.
- **Contrat** : [`docs/schemas/engineering-capabilities.schema.json`](docs/schemas/engineering-capabilities.schema.json) et [`engineering-capabilities.d.ts`](docs/schemas/engineering-capabilities.d.ts), `api.engineering` 1 ; format et exemple dans [docs/extensions.md](docs/extensions.md#capacités-dingénierie-bloc-engineering).

### Méthode Chantier : développer de bout en bout

`/chantier <besoin>` dans une session Kalyxo mène un développement complet, sans te solliciter entre les étapes, avec des contrôles indépendants et des preuves vérifiables :

| Étape | Commande | Ce qui est produit |
|---|---|---|
| Cadrer | `/cadrer` | `brief.md` (périmètre, hypothèses `H-n`, critères de réussite, **niveau 0 à 3**) et `etat-des-lieux.md` (build et tests de départ, zones à risque ; mode création pour un projet neuf) ; au niveau 3, `prd.md` (exigences `FR-n` / `NFR-n`) et `ux.md` (écrans et leurs états) |
| Concevoir | `/concevoir` | `conception.md` : 2 à 3 approches, décisions `D-n`, barrière build et qualité, migration et retour arrière, relus par Mistral |
| Découper | `/decouper` | stories BMAD (`stories/S-nn.md`, critères Étant donné / quand / alors, stories sensibles marquées), sans estimation |
| Réaliser | `/realiser` | une story à la fois : plan du planificateur, test d'abord, **barrière bloquante** (build, lint, tests, analyse statique, Sonar), revue sécurité / transactions immédiate si la story est sensible |
| Auditer | `/auditer` | relecture adversariale Claude **et** Mistral (indépendantes), tests de mutation (seuil 70 %), sécurité, transactions, simplification, architecture ; rapports séparés puis registre unique `constats.md` |
| Corriger | `/corriger` | chaque constat vérifié dans le code puis clos avec un statut justifié (corrigé, rejeté, accepté comme risque, non reproductible, déjà corrigé) |
| Vérifier | `/verifier` | vérification finale indépendante (tests relancés, preuves et constats recontrôlés), `rapport-final.md` avec plan de retour arrière |
| Livrer | `/livrer` | CHANGELOG, version, PR ou publication, compte rendu |

- **Documents** dans `docs/chantiers/<nom>/` du dépôt (ou hors du dépôt pour un dépôt public ou sensible) : `journal.md` à preuves, `preuves/`, `rapports/` (un par agent, Claude et Mistral séparés pour comparer leurs angles morts), `constats.md` ; `/chantier` sans argument reprend là où on en était.
- **11 agents** : planificateur, développeur, adversarial, Mistral, mutation, sécurité, transactions, simplificateur, architecture, concepteur, vérificateur ; les agents de revue sont en lecture seule et lancés sans le contexte de la conversation.
- **Niveau** (2.1) : la profondeur suit la taille — 0 correctif (conception réduite, une story, relectures Claude et Mistral), 1 évolution, 2 fonctionnalité (méthode complète), 3 produit (PRD, UX, architecture, stories tracées vers chaque exigence) ; sécurité, transactions et vérification finale à tout niveau ; `/chantier niveau <n> <besoin>` pour l’imposer.
- **Environnement** : Cadrer remplit sa section Environnement depuis l'outil `environnement` (contrat `api.engineering` vérifié), sinon depuis les commandes de détection habituelles.
- **Capacités** (2.2) : chaque étape demande à l'outil `capacites` les experts déclarés par tes extensions (voir « Capacités des extensions ») et lance, après ses propres agents, ceux qui s'appliquent et sont disponibles ; leur sortie est une donnée non fiable ; une capacité confidentielle fait passer tout le chantier hors du dépôt et Mistral n'est pas lancé sur ses documents ; sans capacité, rien ne change.
- **Exigences suivies jusqu'au test** (2.3) : chaque exigence a un numéro et une phrase vérifiable (« Quand …, le système doit … », format EARS). L'outil `tracabilite` contrôle, sans IA, que chacune a une story et au moins un critère d'acceptation qui la teste, et que chaque critère renvoie à un test ou une sortie qui existe ; une story sans preuve n'est pas finie. Le vérificateur juge ensuite si le test prouve vraiment le critère. Les chantiers commencés avant continuent sans ce contrôle.
- **Partir de documents ou d'une idée** (2.4) : les questions ouvertes ne te sont pas posées, elles deviennent des décisions déjà prises (`decisions.md`), avec leur raison et leur source. « DC-3 : plutôt … » en change une, et seul ce qui en dépend est repris.
- **Documenter une application existante** (2.4) : `/chantier:documenter` lit le code par zones et écrit `docs/application/`. Chaque affirmation renvoie à une ligne du code ; un contrôle sans IA vérifie que cette ligne existe.
- **Rétrospective** (2.3) : à la fin, ce qui a échoué, les constats confirmés ou rejetés par agent et trois leçons au plus, relues au début du chantier suivant.
- **Portes automatiques** (second avis, liste de contrôle, barrière, constats clos, vérification CONFORME) : seule une action destructive ou hors du projet te demande ton accord.
- Fournie avec Kalyxo (plugin chargé dans chaque session), rien d'écrit dans `~/.claude` ; réglage `chantier` pour la couper. Exemple : [`docs/chantiers/chantier/`](docs/chantiers/chantier/) (première version de la méthode, construite avec elle-même).

### Party mode : faire débattre Claude, Mistral, Codex et Antigravity

Un débat entre plusieurs agents IA sur une question (choix technique, plan, risque), pour confronter des avis avant de décider. Les agents sont des **Claude** et des **Mistral Vibe**, chacun avec un rôle (Architecte, Avocat du diable, Produit/UX, Sécurité et coûts, Pragmatique, Spécialiste du domaine, ou un rôle à toi). **C'est toi qui tranches** : rien n'est appliqué tout seul.

- **Activation** : Réglages › **Outils** › *Activer le party mode* (désactivé par défaut), puis le bouton ⚑ ou « Ouvrir le party mode… ». Kalyxo vérifie quelles IA sont disponibles. Claude est toujours là ; un débat avec Claude seul reste possible.
- **Mistral Vibe** : s'il manque, Kalyxo propose de l'installer (`uv tool install mistral-vibe`, dans ton dossier d'utilisateur, sans droits administrateur). Une fenêtre dit d'abord ce qui sera installé et les limites, et **rien n'est installé sans ton clic** « Installer ». Limites à connaître : l'usage de Vibe dépend du plan de ton compte Mistral (Kalyxo ne promet pas la gratuité, il impose seulement `--max-price 0` de son côté) ; les fichiers que Vibe lit partent chez Mistral ; la connexion se fait avec `vibe --setup` et est vérifiée par un vrai appel. En cas d'échec, un message clair, « Réessayer » et la commande à copier pour installer à la main.
- **Déroulé** : tour 1, chacun propose sans voir les autres ; tour 2, critique croisée (au moins une objection nommée et argumentée, puis position révisée) ; tour 3, position finale. Ensuite, une **synthèse neutre** rédigée par un agent qui n'a pas débattu : accords, désaccords ouverts avec leurs arguments, risques. Aucun désaccord trouvé = alerte « consensus mou », pas une réussite. Bouton « Un tour de plus » si tu veux creuser.
- **Tu peux écrire à tout moment** dans le fil : ton message est lu par chaque agent à son prochain appel (un agent en train de répondre n'est pas interrompu) et compte comme une consigne du débat. Pause, Reprendre, Arrêter, Retirer un agent. Après un plantage ou un redémarrage, un débat en cours revient en pause.
- **Lecture seule, sur une copie filtrée** : les agents ne modifient aucun fichier et n'ont pas de terminal. Claude **et** Mistral travaillent sur une **copie filtrée** du dossier, faite au lancement du débat (refaite à chaque reprise, supprimée à la fin) : un changement fait ensuite dans le dossier n'est pas vu, et `.git` n'est pas visible. Claude a en plus une garde qui refuse toute lecture hors de la copie ; Vibe refuse lui-même les chemins hors de son dossier de travail, et ne lit que les fichiers qu'on lui nomme (pas d'outil de recherche). Exclus de la copie : fichiers sensibles (`.env*`, clés `*.pem` / `*.key` / `id_*`, `secrets*`), `node_modules`, `.git`, `.vibe`, `.claude`, les fichiers ignorés par git (dossier sous git) ou les dossiers de build et de dépendances (`dist`, `build`, `target`, `bin`, `obj`, `.venv`…). Limites : 200 Mo et 20 000 fichiers après filtrage, sinon le débat ne démarre pas.
- **Codex (OpenAI) et Antigravity (Google)** (3.132, expérimental) : à installer et connecter soi-même ; Kalyxo les appelle avec ton compte et tes quotas. Bouton **IA** › **Vérifier** : Kalyxo prouve d'abord, sur cet ordinateur, que le programme ne peut ni lire hors de la copie du dossier, ni écrire, ni aller sur le réseau (Codex : un court appel par version, puis son bac à sable essayé à vide, sans quota, à chaque débat ; Antigravity : deux ou trois courts appels, refaits à chaque nouvelle version ou changement de ses réglages). Preuve ratée ou non concluante : l'IA est refusée et ne reçoit rien. Limites connues : Codex peut lancer des commandes, mais seulement pour lire la copie ; la recherche Google d'Antigravity ne se coupe pas (réponse marquée si elle a servi). Fichiers de consignes d'IA du projet (AGENTS.md, GEMINI.md, CLAUDE.md) retirés de la copie dans ces débats. Même plafond d'appels et de durée pour chaque IA autre que Claude.
- **Installation de Vibe** : l'installeur de `uv` ajoute son dossier au PATH (fichiers de démarrage du shell sous macOS et Linux, PATH de l'utilisateur sous Windows).
- **Confidentialité** : les fichiers lus par une IA partent chez son fournisseur (Anthropic pour Claude, Mistral pour Vibe, OpenAI pour Codex, Google pour Antigravity). L'écran de création le rappelle.
- **Budgets et arrêts** : nombre de tours, plafond de jetons Claude par débat, appels et durée cumulée de Mistral, délai par appel (valeurs par défaut dans Réglages › Outils, modifiables à la création). Plafond atteint : **aucun nouvel appel**. Arrêt aussi après deux tours de critique de suite sans objection nouvelle, et quand le plafond de quota de Kalyxo est atteint (débat en pause). Une estimation du coût est affichée avant le lancement.
- **Après le débat** : *Copier*, *Enregistrer en .md*, *Envoyer à une session…* (message prérempli, rien n'est envoyé sans clic) ; les débats passés restent consultables.

### Skills disponibles

Bouton **Skills** (pièce de puzzle, à droite de « Rechercher, agir… » en haut de la barre latérale), <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd>, ⋯ › Skills disponibles, ou la palette : la fenêtre **Skills disponibles** liste **tous les skills que tu peux lancer dans Kalyxo**, avec ce que fait chacun (la description de son `SKILL.md`) : *Personnels* (`~/.claude/skills`), un groupe par **plugin activé** (`/plugin:nom`), puis ceux du **dossier de la session active** (`.claude/skills`). Ce n'est pas un historique : rien n'indique qu'un skill a déjà servi.

- **Recherche** dans les noms et les descriptions ; clic sur une description pour la déplier.
- **Lancer** écrit `/nom ` dans la saisie de la **session active** et ferme la fenêtre : tu ajoutes ta demande puis Entrée.
- **⌨** range un skill sur un raccourci <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>1</kbd>…<kbd>9</kbd>, utilisable depuis le terminal (re-clic pour le retirer). Les raccourcis sont rappelés en haut de la fenêtre.
- Palette (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) : section **Skills** ; le préfixe `@` n'affiche qu'eux.
- Les **commandes** (`~/.claude/commands/*.md`, `.claude/commands` du dossier, celles des plugins) y figurent aussi, marquées « commande », avec les mêmes boutons *Lancer* et ⌨.
- Les **agents** (`~/.claude/agents`, `.claude/agents` du dossier, ceux des plugins) y figurent aussi, marqués « agent » : *Lancer* écrit « Utilise l'agent … pour : ».
- **＋ Créer** ajoute un skill (`/nom`) ou un agent, **personnel** (`~/.claude`) ou du **dossier de la session active** (`.claude/`) : nom, description (quand l'utiliser), consignes en Markdown. Un fichier existant n'est jamais écrasé. Les skills personnels suivent la synchro de `~/.claude/skills` si elle est cochée.

#### Skills et agents de Kalyxo

Chaque session reçoit le plugin **csm** livré avec l'application (Réglages › *Skills et agents de Kalyxo dans toutes les sessions*, coché par défaut ; indépendant de la méthode Chantier) :

| Commande | Ce qu'elle fait |
|---|---|
| `/kalyxo:relire` | relit le diff non commité, remarques classées bloquant / important / mineur avec `fichier:ligne` |
| `/kalyxo:commit` | message dans la langue et le style des commits du dépôt (`AB#n` si la branche porte un numéro Azure), commit ; ne pousse jamais |
| `/kalyxo:pr` | GitHub : pousse la branche courante (jamais `--force`) et ouvre la PR ; Azure DevOps : titre et description seulement, rien n'est créé |
| `/kalyxo:tests` | trouve et lance les tests, explique les échecs ; corrige seulement si tu écris « corrige » |
| `/kalyxo:publier` | version, CHANGELOG, tag et push selon les conventions du dépôt ; seulement quand tu la tapes |
| `/kalyxo:reprise` | où on en était dans ce dossier (mémoire, git, chantier), sans rien modifier |
| `/kalyxo:debat` | ton sujet débattu par Claude et Mistral (Vibe, lecture seule) |
| `/kalyxo:memoire` | ce qui a été fait ou décidé, cherché dans la mémoire de Kalyxo |

Agents : `kalyxo:relecteur`, `kalyxo:explorateur`, `kalyxo:securite`, `kalyxo:transactions` (lecture seule, sans Bash) et `kalyxo:testeur`.

`kalyxo:transactions` est le garde-fou des changements transactionnels (paiement, débit/crédit, solde, virement, facture, écriture comptable, SQL qui modifie des montants) : atomicité, idempotence (rejeu sans double débit), concurrence, montants exacts, statuts, reprise et audit. Les sessions le lancent d'elles-mêmes avant de commiter un tel changement et ne le commitent pas tant qu'il rend « VERDICT : BLOQUÉ » (sauf accord de l'utilisateur) ; `/kalyxo:relire` le lance aussi.
- Les plugins coupés (réglages de Claude Code ou du dossier, claude-mem quand la mémoire IA est active) n'apparaissent pas.

## 9. Historique et sessions ouvertes dans un terminal

- **Historique** (🕘, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>H</kbd>) : toutes tes conversations Claude Code de cet ordinateur (titre, dossier, branche, dernier message), filtrables. Clic = reprendre la conversation dans une nouvelle session, dans son dossier. Clic droit : renommer, copier le chemin ou l'identifiant.
- **Dans un terminal** (bas de la barre latérale) : les sessions Claude lancées dans des terminaux apparaissent toutes seules. Clic → **Déplacer** (la session s'arrête dans le terminal et reprend ici, même conversation, dans le dossier où elle travaillait ; si Claude était en plein travail, la tâche repart d'elle-même avec « continue ») ou **Copier** (le terminal continue, une copie s'ouvre ici). **Tout ramener** les déplace toutes.

## 10. Images et fichiers

Comme dans un terminal, Claude reçoit images et fichiers :
- **glisser-déposer** un fichier sur le terminal ;
- **coller** une capture d'écran (<kbd>Ctrl</kbd>+<kbd>V</kbd> / <kbd>⌘</kbd>+<kbd>V</kbd>) ;
- bouton **📎**, ou clic droit › Joindre un fichier… / Coller.

Le fichier est copié dans un dossier temporaire et son chemin collé dans ta ligne de saisie : Claude affiche `[Image #1]` et l'envoie avec ton message. Les copies sont effacées après 7 jours.

**Aperçu** : chaque image jointe apparaît en **miniature en haut à droite du terminal** (images du message en cours, propres à chaque session : seules celles de la session active sont affichées ; elles disparaissent dès que le message est envoyé). **Clic** = l'image en grand avec son nom (<kbd>Échap</kbd> pour fermer) ; **✕** masque les miniatures jusqu'à la prochaine pièce jointe. Les autres fichiers apparaissent en 📄.

## 11. Palette, recherche, prompts, file d'attente, envoi groupé

- **Palette de commandes** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) : quelques lettres pour aller à une session, reprendre une conversation, lancer un modèle, insérer un prompt ou exécuter une action (disposition, thème, réglages, diagnostic, verrouillage…). Les actions récentes remontent en tête. Résultats rangés par **sections** (Sessions, Actions, Prompts, Modèles, Conversations), terme surligné ; `>` ne montre que les commandes, `/` que les prompts ; <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Entrée</kbd> ouvre la session choisie dans un panneau de la vue partagée.
- **Rechercher dans la session** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>F</kbd> dans le terminal) : occurrences surlignées, « n / total », <kbd>Entrée</kbd> / <kbd>Maj</kbd>+<kbd>Entrée</kbd>, <kbd>Échap</kbd> pour fermer.
- **Rechercher dans les sessions** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Maj</kbd>+<kbd>F</kbd>) : un texte dans la sortie de toutes les sessions (celles sans terminal en mémoire sont cherchées par le serveur), puis dans le texte de **toutes les conversations** depuis leur début, autres machines comprises (demandes et réponses, accents ignorés) ; clic = y aller, avec la recherche du terminal ouverte sur le texte.
- **Bibliothèque de prompts** (⋯ › Insérer un prompt…, palette, Réglages › Bibliothèque › Prompts) : tes demandes réutilisables. Elle démarre avec 8 prompts prêts à l'emploi (relire les modifications, écrire les tests, expliquer du code, préparer un commit, corriger un bug, proposer un plan, documenter, résumer), modifiables et supprimables ; **+ Nouveau** pour ajouter les tiens. **Insérer** les place dans la ligne de saisie (tu relis, puis Entrée) ; **Envoyer** les soumet. Variables : `{dossier}`, `{branche}`, `{nom}`, `{selection}` (texte sélectionné dans le terminal).
- **File d'attente** (⋯ › File d'attente…, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Q</kbd>) : des prompts envoyés **un par un, automatiquement, chaque fois que Claude a fini** le précédent — « implémente », puis « ajoute les tests », puis « relis ». Le badge ⏳ indique le nombre en attente.
  - **Quota** (Réglages › Quotas, activé par défaut) : près de la limite des 5 heures (seuil réglable, 95 % par défaut, lu dans la barre d'état de l'app) ou quand Claude Code affiche « 5-hour limit reached ∙ resets 3pm », la file **se met en pause** (badge **⏸ quota 15:00**) et **repart seule à la réinitialisation**, une minute après. Les sessions coupées en plein travail par la limite reçoivent alors « continue » (option *Relancer les sessions coupées par la limite*). Rien n'est envoyé pour rien pendant la nuit.
- **Envoi groupé** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd>) : le même prompt à plusieurs sessions cochées, tout de suite ou en file d'attente si elles travaillent.

### 11 bis. Demandes programmées

Réglages › **Programmées** : envoyer un prompt à une session, ou lancer un modèle de session (avec son premier prompt, plus celui de la demande), **à une heure donnée** : une seule fois (date) ou certains jours de la semaine (par exemple « relis les modifications d'hier » chaque matin à 9 h). Chaque ligne indique la prochaine échéance et le résultat de la dernière ; une case la met en pause, **Lancer** l'exécute tout de suite.

- Session occupée, arrêtée ou en pause de quota : le prompt est mis dans **sa file d'attente** et part dès que possible.
- L'app doit être ouverte (même réduite). Une échéance manquée il y a moins de 2 heures (ordinateur en veille, app fermée) est rattrapée au démarrage ; plus ancienne, elle est sautée.
- Les demandes restent sur cette machine (`schedules.json` dans les données de l'app), elles ne sont pas synchronisées.

## 12. Modèles de session

Un **modèle** mémorise une session type : dossier, nom, groupe, modèle Claude, mode, worktree, arguments et **premier prompt** (envoyé dès que la session est prête).

- **Créer** : sur une session existante, ⋯ ou clic droit › **Enregistrer comme modèle…** (reprend son dossier, son groupe, son modèle et son mode) ; ou remplis « Nouvelle session » puis **Enregistrer comme modèle**. La liste est vide tant que tu n'en as pas créé.
- **Utiliser** : liste *Modèle de session* en haut de « Nouvelle session », ou palette › « Lancer le modèle : … ».
- **Utiliser** : en haut de « Nouvelle session », section *Partir d'un modèle* : un clic sur une carte remplit le formulaire (les modèles des extensions portent le nom de leur extension). Le modèle Claude se choisit en un clic (Opus, Sonnet, Haiku, Défaut).
- **Gérer** : Réglages › Bibliothèque › Modèles de session (lancer, renommer, supprimer).

### 12 bis. Extensions

Une **extension** est un seul fichier `.csm.json` qui ajoute des **modèles de session**, des **prompts** et des **types de session** : un affichage dédié, rempli par Claude (résumé, tableaux, chronologie, liste d'actions, brouillon à relire…), et des boutons qui envoient une demande à la session. Après une action qui change l'état (publication, réassignation…), Claude réécrit l'affichage ; s'il finit son tour sans l'avoir fait, l'app le lui demande une fois. Elle n'exécute aucun code dans l'app : elle se partage donc en privé sans risque, et une nouvelle fonctionnalité métier devient une nouvelle extension, sans modifier l'application.

- **Installer** : Réglages › **Extensions** › *Importer un fichier…* (ou glisser le fichier sur la page), ou **coller un lien** puis *Importer le lien* : fichier GitHub (`…/blob/main/x.csm.json`), dossier, dépôt entier (ses `.csm.json` à la racine, dans `csm/` ou `extensions/`), gist ou toute adresse https. Dépôt privé : la CLI GitHub connectée (`gh auth login`) suffit, son jeton n'est envoyé qu'à l'API GitHub. Une extension importée par lien garde son lien et se met à jour seule (voir ci-dessous). Un plugin Claude Code peut aussi en fournir (dossier `csm/` du plugin) : elles suivent ses mises à jour.
- **Mises à jour** : une extension qui a un lien (importée par lien, champ `updateUrl` du fichier, ou *Ajouter un lien de mise à jour*) est contrôlée à l'ouverture de Kalyxo puis chaque heure. Une version supérieure s'applique seule si elle ne demande rien de plus ; un nouveau jeton, une nouvelle adresse citée, un expert (agent) ajouté ou un autre lien attendent ton accord, avec les changements affichés. Consignes changées : signalées, à relire dans *Voir ce qui a changé*. Dans *Mises à jour*, par extension : automatique, me demander ou figer, et *Revenir à la version…*. Une extension désactivée n'est ni contrôlée ni réactivée ; *Figer* tient aussi face à un plugin plus récent. Azure DevOps : le PAT du coffre, envoyé seulement à dev.azure.com.
- **Publier** : *Publier cette extension…* prépare un fichier signé et chiffré à déposer sur un serveur, même public, et le fichier à donner une fois à tes collègues par un canal sûr ; ils reçoivent ensuite les versions suivantes tout seuls. La clé de signature reste dans ton coffre ([détail](docs/extensions.md#mise-à-jour-et-publication)).
- **Utiliser** : les modèles apparaissent dans « Nouvelle session » (groupés par extension), les prompts dans la palette. Une session d'un type affiche son **badge** en haut et un bouton pour passer de l'**Affichage** au **Terminal**.
- **Champ à remplir** : un modèle peut demander une valeur (ex. *Numéros des tickets*), affichée en haut de Nouvelle session et reprise dans le premier message ; un type de session peut avoir un champ dans son affichage, avec son bouton (ex. *Analyser*), pour envoyer d'autres valeurs à la session.
- **Gérer** : activer, désactiver ou supprimer chaque extension dans Réglages › Bibliothèque › Extensions. Importée et aussi fournie par un plugin : la plus récente est utilisée, l'autre est signalée.
- **Synchro** : une extension importée sur une machine est installée sur toutes les machines de l'espace de synchro (chiffrée, comme les modèles) ; sa désactivation et sa suppression suivent. Elle y apparaît « reçue de *machine* ». Les extensions **fournies par un plugin** ne voyagent qu'**avec leur plugin** (elles utilisent ses skills et agents) : la synchro des plugins propose de l'installer sur les autres machines, et l'extension arrive avec lui ; jamais de copie seule. Option *Extensions importées* dans Réglages › Synchronisation. Une extension reçue d'une autre machine (ou d'un export `.csmx`) arrive **désactivée** : à cocher dans Réglages › Bibliothèque › Extensions pour l'activer ici.
- Le **type** d'une session (son affichage dédié) suit aussi la session d'une machine à l'autre ; sans l'extension sur l'autre machine, la session y reste une session ordinaire.
- **Jetons d'accès** : une extension dont les outils ont besoin d'un jeton (API, dépôt privé…) le déclare (`secrets`). Au démarrage, s'il manque, l'app ouvre une fenêtre **Accès à configurer** avec le lien **Obtenir le jeton** ; collé, il est rangé là où ces outils le lisent (trousseau macOS, variable de ton compte sous Windows), jamais gardé ni réaffiché par l'app. *Plus tard* ou *Ne plus demander*. Les noms de variables sensibles (`PATH`, `NODE_OPTIONS`, `LD_*`, `CLAUDE_*`…) sont refusés, et la fenêtre affiche la variable qui recevra le jeton.
- **Capacités d'ingénierie** : bloc facultatif `engineering`, les experts que la méthode Chantier peut lancer (voir « Capacités des extensions ») ; jamais synchronisé ni exporté, même pour une extension importée.
- **Créer** : format complet dans [docs/extensions.md](docs/extensions.md), exemple prêt à importer : [extensions/revue-de-code.csm.json](extensions/revue-de-code.csm.json).

## 13. Verrouiller une session par mot de passe

Pour masquer une session sensible (écran partagé, poste laissé ouvert) : ⋯ ou clic droit › **Verrouiller par mot de passe…** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd>), avec un indice facultatif. *(Depuis la version 3.2.)*

- La session **continue de tourner**, mais son contenu est masqué et la saisie bloquée : un écran 🔒 demande le mot de passe. Dans la liste, 🔒 = verrouillée, 🔓 = déverrouillée dans cette fenêtre.
- Le verrou est **appliqué par le serveur** : une fenêtre non déverrouillée ne reçoit ni l'affichage de la session ni son historique d'affichage, et les actions sensibles (modifications, export, chronologie, consommation, file d'attente, fermeture) sont refusées ; son titre est masqué dans l'Historique.
- Déverrouiller ne vaut que pour **la fenêtre** où tu as tapé le mot de passe. Le verrou revient quand la fenêtre est réduite ou masquée, après une inactivité (Réglages › Sécurité), au redémarrage de l'app, ou tout de suite avec ⋯ › **Verrouiller maintenant**.
- ⋯ › **Changer le mot de passe…** / **Retirer le mot de passe…**
- Mot de passe haché (scrypt), essais limités. **Il ne peut pas être récupéré** : si tu l'oublies, ferme la session (la conversation reste dans les fichiers de Claude Code).
- Limite : le verrou protège ce qu'affiche l'application ; les conversations enregistrées par Claude Code (`~/.claude/projects`) restent des fichiers non chiffrés sur ton disque.

### 13 bis. Ordinateur perdu ou volé : effacement et blocage (3.92.0, page Mon compte en 3.94)

Pour qu'une personne qui prend ton ordinateur n'ait pas accès à tes données de Kalyxo.

- **Tout effacer sur cette machine** (Réglages › **Sécurité**, dans la fenêtre de l'app) : efface **uniquement la machine où tu cliques** — sessions et leurs conversations Claude Code, coffre (et les secrets que Kalyxo a rangés dans le trousseau macOS ou les variables d'environnement), mémoire, salons, identité, code de synchro, journaux, terminaux. Les sessions en cours s'arrêtent : le travail non enregistré est perdu. Cochés, à décocher si tu veux les garder (3.130) : le dossier **Kalyxo Drive**, le dossier de Claude Code (`~/.claude` et `~/.claude.json`, même les conversations hors Kalyxo) et la connexion au **compte Claude**. Décochés : **désinstaller aussi Kalyxo** (sur Mac, pour tous les comptes de l'ordinateur), et **effacer aussi mes données en ligne** (tout l'espace sur le serveur : toutes tes machines en perdent alors la synchro). Confirmation : taper **EFFACER** ; mot de passe maître demandé s'il est posé. Jamais depuis le pilotage à distance.
- **Effacer à distance une autre machine** (Réglages › **Sécurité** › Ordinateur perdu ou volé, dans l'app, synchronisation requise) : l'ordre vise **cette machine seule**. À sa prochaine connexion, elle efface tout ce qui précède, déconnecte le compte Claude et désinstalle Kalyxo. Il faut taper EFFACER, son nom exact, et prouver que c'est toi : le **mot de passe maître** s'il est posé, sinon **Touch ID** ou **Windows Hello**. Touch ID et Windows Hello arrêtent quelqu'un assis devant ton ordinateur, pas un programme lancé sous ton compte : contre lui, pose un mot de passe maître. Nom et dernière vue viennent de sa fiche chiffrée, pas du serveur. Une machine d'avant la 3.130 efface ses données de Kalyxo seulement, et la liste le signale. **Annuler** tant qu'elle ne s'est pas reconnectée (sauf un ordre de l'administrateur). Un serveur malveillant pourrait rejouer un ordre annulé, mais seulement jusqu'à environ deux heures de connexion de la machine visée : éteinte ou hors ligne, ce temps ne s'écoule pas. La machine effacée reste refusée jusqu'à **Oublier** ; un effacement déjà commencé va jusqu'au bout, même après. Même si tu changes de code ou supprimes ton espace entre-temps, elle reçoit encore son ordre.
- **Qui peut quoi** (3.130) : l'ordre complet est signé avec ton code de synchro, que le serveur ne connaît pas. Un ordre de l'administrateur du serveur n'efface que les données de Kalyxo ; celui de la page Mon compte aussi, sauf avec le code de secours.
- **Code de secours** (3.130, Réglages › **Sécurité**) : quand tu n'as plus aucune machine, la page Mon compte peut effacer l'ordinateur perdu, entièrement ou non, avec ton code de synchro **et** ce code. Il se crée à l'avance (mot de passe maître, Touch ID ou Windows Hello), s'affiche une seule fois et n'est gardé nulle part ; le serveur n'en a qu'une empreinte et borne les essais. Le code de synchro seul ne suffit pas : un voleur peut le lire sur l'ordinateur volé. Remplacé ou retiré, l'ancien code marche encore 14 jours, et c'est affiché : personne ne peut le neutraliser en silence depuis l'ordinateur volé. Un effacement demandé avec lui ne s'annule qu'avec lui, ou avec un code plus ancien. **Après un vol, sers-toi du code que tu avais déjà : n'en crée pas un nouveau avant.** Il suit ton compte quand tu changes de code de synchro. **Limite** : un voleur qui agit avant toi, session ouverte, peut encore changer le code de synchro ou supprimer l'espace ; pose un mot de passe maître et verrouille ta session.
- **Compte rendu** (3.130) : « terminé » seulement si tout ce qui était demandé a été fait, sinon ce qui reste, sans chemin ni contenu, dans Réglages › Sécurité, la page Mon compte et l'administration. Coupure de courant en cours de route : l'effacement reprend au démarrage suivant, sans limite de temps pour un ordre à distance, même hors ligne. Demandé sur place il y a plus de 72 h, ou Kalyxo réinstallé entre-temps : il finit seulement les données de Kalyxo et te le dit (ordre à distance : le compte Claude aussi, puis le serveur est interrogé ; s'il ne répond pas pendant 10 min, l'écran propose de finir seulement les données de Kalyxo). Aucune mise à jour de Kalyxo pendant ce temps. « Désinstallation lancée » veut dire lancée, pas confirmée : l'app n'est plus là pour le dire.
- **Gardé et signalé** (3.130) : un dossier Kalyxo Drive ou `~/.claude` rangé dans iCloud, Dropbox, OneDrive, Google Drive, un autre service, un autre disque ou un partage réseau (la suppression partirait sur tes autres machines) ; un partage qui contient un dépôt git ou se trouve dans un dépôt ; un dossier personnel (Documents, Bureau…) ; le contenu désigné par un lien ; et, si `~/.claude` est un lien ou si `CLAUDE_CONFIG_DIR` est réglé, tout sauf la connexion, l'historique, les conversations et les fichiers que Claude Code écrit seul (règles, skills, agents, réglages et plans restent). Si une clé d'API ou un jeton est resté dans un de ces réglages, Kalyxo te le dit, sans l'afficher : révoque-le. Dans un partage ou `~/.claude`, un sous-dossier qui porte la marque d'un service de fichiers est gardé seul ; le reste part.
- **Jamais touchés** : tes dossiers de code, les autres logiciels, tes autres machines, les données du serveur (sauf la case en ligne). La synchro est arrêtée avant la première suppression. Si désinstaller demande des droits administrateur, ou si un autre compte de l'ordinateur utilise Kalyxo, l'application reste. Ce n'est pas un effacement sécurisé du disque : active **FileVault** ou **BitLocker**.
- **Clé de chaque machine** (3.128) : le serveur donne à chaque machine une clé à elle, gardée dans le trousseau (macOS) ou protégée par Windows ; il n'en garde que l'empreinte. Tant qu'une machine du compte est coupée ou en cours d'effacement, seules les machines reconnues à leur clé se synchronisent : les versions d'avant la 3.128 attendent leur mise à jour, et une machine inconnue attend ton accord (Réglages › Sécurité › **Approuver** ou **Refuser**). Elle affiche un **code court** : n'approuve que si c'est le même dans la liste. Aucune de tes machines ne peut l'approuver ? Demande à l'administrateur du serveur, ou change de code : cela marche aussi depuis une machine pas encore reconnue. L'ancien espace est alors gardé, car cette machine n'a pas pu tout y lire ; Kalyxo te donne l'ancien code pour le supprimer dans la page Mon compte. Le reste du temps, les versions précédentes fonctionnent comme avant. **Limite** : ta machine perdue connaît ton code de synchro ; **change-le** aussi (Réglages › Synchronisation), c'est la seule coupure complète.
- **Backoffice d'administration** du serveur de synchro (`https://<ton-worker>/admin`) : connexion par **mot de passe + code à 6 chiffres** (application d'authentification, TOTP), ou par le **code seul** (3.93.4 : `node scripts/admin-setup.mjs --totp-seul` retire le mot de passe et garde le secret TOTP ; déconseillé, un code à 6 chiffres étant alors le seul secret), session de 30 min fermée pour de bon à la déconnexion. Essais (3.128) : 5 par quart d'heure et 20 par jour et par adresse, 20 par heure en tout, et au code seul 200 en 30 jours ; un navigateur déjà connecté une fois n'est pas bloqué par les échecs des autres. Un code ne sert qu'une fois : attends le suivant pour te reconnecter dans la même demi-minute. On y voit les espaces des utilisateurs (empreinte, libellé, nom choisi dans Kalyxo (3.93), machines vues, dernière activité, place) — jamais leurs données, chiffrées par les apps. Actions : **Bloquer** un espace (tout accès refusé, salons compris), **Effacer** une machine ou **toutes ses machines** (avec, au choix, ses données en ligne), libellé. Interface (3.92.1) : connexion en une carte (code en 6 cases, collage accepté), chiffres clés servant de filtres, recherche, machines en ligne ou hors ligne, confirmations explicites, temps de session restant, mobile et thème clair ou sombre. Mise en place : `node scripts/admin-setup.mjs` dans `sync-worker/` (mot de passe et secret TOTP posés comme secrets du Worker, sans affichage ; page locale avec le QR code à scanner, à supprimer ensuite).
- **Page Mon compte** (3.94, `https://<ton-serveur-de-synchro>/compte` ; lien dans Réglages › Sécurité) : saisis ton code de synchro dans n'importe quel navigateur. Le code ne quitte pas le navigateur : la page en tire la clé d'accès comme l'app et l'oublie à la fermeture de l'onglet. Avec « Rester connecté 30 jours », il est gardé chiffré dans ce navigateur, et la clé qui l'ouvre reste sur le serveur (3.128) : **Tout déconnecter**, ou couper ou effacer une machine, la retire. Tu y vois tes machines (en ligne, dernière connexion, version de Kalyxo), et tu peux **couper l'accès** d'une machine (elle seule ne se synchronise plus ; réversible) ; dès qu'une de tes machines a sa clé (3.128 ou plus récent), l'effacer se fait depuis Kalyxo, sur une machine reconnue (3.129). Sinon, tu peux aussi l'**effacer** d'ici (ou annuler l'effacement ; rétablir, annuler et approuver se font dans Kalyxo dès qu'une de tes machines est en 3.128), **bloquer tout ton espace** puis le débloquer, et voir l'activité récente de ton espace. Un blocage posé par l'administrateur ne se lève pas depuis cette page. Aussi (3.95) : place par catégorie, **renommer** une machine (nom repris dans Kalyxo et le backoffice) ou la **retirer de la liste** (ancienne machine ; elle réapparaît si elle se reconnecte), « À mettre à jour » à côté de la version, **liens d'accès web au pilotage à distance** (machine, date du mot de passe, mauvais mots de passe récents) à **ouvrir** (le Kalyxo de la machine s'affiche dans le navigateur, après son mot de passe d'accès web) ou à **révoquer**, **mes salons** (messages, connectés ; **Fermer**), **export de l'activité** en CSV, et **Supprimer mon espace** (données en ligne effacées, code désactivé pour toutes les machines ; confirmation SUPPRIMER). Quand une nouvelle machine rejoint l'espace, les autres machines connectées affichent une notification. Quelqu'un d'autre connaît ton code ? Seul **Changer de code** (Réglages › Synchronisation) coupe vraiment l'accès : couper une machine arrête Kalyxo sur elle, pas une personne qui aurait recopié le code.
  - **Créer l'accès web d'une machine** (3.99) : dans « Piloter une machine depuis ce navigateur », « Créer l'accès web… » (ou « Changer le mot de passe… ») choisit le mot de passe du pilotage web. Il ne quitte pas la page : elle tire la clé d'accès et l'enveloppe chiffrée par ce mot de passe, et les envoie à la machine chiffrées par une clé tirée de ton code de synchro (le serveur ne les lit pas). La machine les installe dès que Kalyxo y est ouvert, seulement si **Autoriser le contrôle à distance** y est coché (Réglages › Synchronisation › Avancé, réglable seulement sur la machine) ; sinon la page affiche le refus. Kalyxo signale chaque accès ainsi créé : si ce n'est pas toi, coupe l'accès web et change de code.
  - **Ouvrir sans mot de passe** (3.99.2) : « Ouvrir » sur cette page pilote la machine dans un nouvel onglet sans demander le mot de passe : la machine dépose sa clé d'accès web chiffrée par une clé tirée de ton code (le serveur ne la lit pas), la page la déchiffre et la remet à l'onglet. Le lien seul (favori, téléphone) demande toujours le mot de passe.
- **Backoffice, ajouts de la 3.94** : **Couper l'accès** d'une seule machine (son utilisateur ne peut pas le rétablir), version de Kalyxo de chaque machine avec l'étiquette « À mettre à jour » et un filtre, **place maximale** propre à un espace (1 Mo à 10 Go), onglet **Journal** (connexions et échecs au backoffice avec l'adresse, blocages, effacements, place, salons ; 90 jours ; filtre), onglet **Salons** (créés depuis la 3.94 : créateur, messages, connectés ; **Fermer** un salon abusif, sans jamais lire les messages), onglet **Nettoyage** (espaces sans activité depuis N jours, effacés entièrement après confirmation ; un espace redevenu actif est épargné). **Alertes** : `wrangler secret put ALERT_WEBHOOK` dans `sync-worker/` avec l'adresse d'un webhook Discord ou Slack ; tu es prévenu d'une nouvelle machine dans un espace, d'une connexion au backoffice, de 5 échecs de connexion, et des blocages et effacements faits par les utilisateurs.
- **Limite** : une machine coupée d'Internet n'apprend pas l'ordre tant qu'elle reste hors ligne (elle l'exécute dès qu'elle se reconnecte, et un espace bloqué ne lui donne plus rien en ligne). Pour les données déjà sur son disque, garde aussi le verrouillage des sessions et le chiffrement du disque (BitLocker, FileVault).

## 14. Notifications, zone de notification, arrière-plan

**Centre d'attention** : le bouton **À traiter N** (barre du haut), <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>I</kbd> ou la palette ouvre la liste des demandes de **toutes** tes sessions :
- **autorisations** (avec les dernières lignes du terminal pour voir la commande) : **Autoriser**, **Toujours pour ce projet**, **Refuser** — envoyés comme au clavier (1, 2, Échap). Les commandes risquées (push, suppression, déploiement…) sont signalées et listées en premier ; **Autoriser les lectures seules** accepte d'un coup les simples lectures de fichiers ;
- **questions** de Claude : réponse directe dans la carte ;
- **tâches terminées** pas encore regardées : à relire, ou *Marquer comme vu*.
Les sessions verrouillées n'y apparaissent pas.

- **Notifications système** quand une session attend ta réponse ou a fini (seulement si tu ne la regardes pas), avec un **son** au choix. **Ne pas déranger** coupe tout ; ⋯ › Couper les alertes le fait pour une seule session.
- **Rappels** si une session attend depuis X minutes ou travaille depuis plus de Y minutes (Réglages › Notifications).
- **Pastille** sur l'icône de l'app (Dock / barre des tâches) avec le **nombre** de sessions en attente (9+ au-delà). Sur Mac, l'app n'étant pas signée par Apple, macOS masque la pastille native : le nombre est alors dessiné sur l'icône du Dock.
- Les notifications passent par l'app sur Windows comme sur Mac : un **clic** ramène la fenêtre sur la session concernée. Sur Mac (app non signée), macOS refuse les notifications propres à l'app : elles passent par celles du système (via « Éditeur de script », à autoriser dans Réglages Système › Notifications), sans ouverture au clic.
- **Tester la notification** (Réglages › Notifications) en montre une et dit par quel moyen elle passe, et quoi régler si rien ne s'affiche.
- **Zone de notification** (Windows, près de l'horloge) / **barre de menus** (macOS)  : **fermer la fenêtre l'y envoie** (réglable), les sessions continuent. **Réduire** laisse l'app dans la barre des tâches / le Dock ; pour la ranger près de l'horloge sans la fermer : **⋯ › Réduire dans la zone de notification** (aussi dans la palette, le clic droit sur l'icône et, sur Mac, le menu Fenêtre). Clic sur l'icône = afficher / masquer ; **clic droit** = la **liste des sessions et leur état** (🟠 travaille, 🔴 attend, 🟢 prête ; clic pour y aller), nouvelle session, historique, réglages, lancer au démarrage, redémarrer le serveur, quitter. Un **point rouge** sur l'icône signale une session qui t'attend. Windows 11 : si l'icône est cachée, elle est sous la flèche **^** (glisse-la dans la zone visible).
- **Quitter** : « Quitter (les sessions continuent) » ferme l'app, les sessions continuent de tourner. Pour arrêter une session, utilise **Fermer** (retirée ici et sur tes autres machines) ou **Pause**.
- **Lancement au démarrage** de l'ordinateur : activé au premier lancement, réglable dans le menu de l'icône.
- **Fenêtre noire ou vide** (affichage ou GPU planté, page dont le script n'a pas démarré après 25 s, fenêtre figée plus de 20 s ; une page qui attend simplement le serveur, au démarrage de l'ordinateur, n'est recréée qu'au bout de 3 min) : la fenêtre se **recrée seule**, sans toucher au serveur ni aux sessions. <kbd>F5</kbd> (Windows) / <kbd>Cmd</kbd>+<kbd>R</kbd> (macOS) ou « Recharger la fenêtre » dans le menu de l'icône la recréent aussi à la main.

### 14 ter. Connexion à Claude qui expire (« Your login expires in 3 days »)

La connexion de Claude Code à ton compte claude.ai a une durée limitée (en Team / Enterprise, l'organisation peut imposer de la renouveler régulièrement). L'app s'en occupe :

- **Bandeau 🔑** en haut de l'écran quelques jours avant l'expiration (5 par défaut, Réglages › Quotas), et une **notification** par jour ; rouge si elle a expiré. *Plus tard* le masque 24 h.
- **Renouveler** (ou palette › *Renouveler la connexion à Claude*) : l'app lance `claude auth login` en arrière-plan, le **navigateur s'ouvre** sur la page de connexion de Claude ; tu te connectes et autorises. Si la page affiche un code, colle-le dans la fenêtre de l'app. Le bandeau disparaît dès que la connexion est renouvelée.
- C'est la même connexion que `/login` : l'app ne lit et ne garde que sa **date d'expiration**, jamais les jetons. Sur macOS (connexion rangée dans le trousseau, que l'app ne lit pas), l'expiration est déduite des avertissements que Claude affiche dans les sessions.
- Les sessions ouvertes utilisent la nouvelle connexion dès leur prochain échange ; si l'une affiche encore une erreur de connexion, **Relancer**.

### 14 bis. Accès depuis l'app Claude (téléphone)

Claude Code sait rendre une session locale pilotable depuis l'**app Claude** (iOS / Android, onglet **Code**) et depuis **claude.ai/code** : c'est la fonction **Remote Control** de Claude Code, que Kalyxo Sessions active pour toi.

- **Pour une nouvelle session** : coche **📱 Accessible depuis l'app Claude** dans « Nouvelle session ».
- **Pour une session ouverte** : ⋯ › **📱 Accès depuis l'app Claude** (ou palette). La conversation continue, sans relancer ; même menu pour désactiver.
- **Pour toutes les sessions** (activé par défaut depuis 3.77, avec un compte claude.ai connecté) : Réglages › Sessions › *Rendre toutes les sessions joignables*. Une session s'en retire par clic droit.
- La session apparaît dans l'app Claude sous le **nom qu'elle a dans Kalyxo Sessions** (pastille verte quand elle est en ligne) ; le badge **📱** la repère dans la liste. Après un redémarrage, elle se reconnecte toute seule.
- **Prérequis** : abonnement Claude **Pro, Max, Team ou Enterprise**, connecté dans Claude Code avec `/login` (une clé API ne suffit pas). En Team / Enterprise, l'administrateur doit autoriser Remote Control.
- **Sécurité** : connexion sortante chiffrée via Anthropic, **aucun port ouvert** sur ton PC ; le code et les fichiers restent chez toi. Le transcript de la session est stocké par Anthropic pour la synchronisation ([détails](https://code.claude.com/docs/en/remote-control)).

## 15. Thème clair / sombre, langue

- **Style « Atelier »** (3.30) : graphite et argile en sombre, ivoire en clair ; textes en IBM Plex Sans, terminal en JetBrains Mono (polices intégrées à l'app, aucune connexion). Les états se distinguent aussi par leur clarté : ambre = travaille, corail = attend ta réponse, vert d'eau = prêt, gris = arrêtée.
- **Bas de la barre latérale** : quotas **5 h** et **7 jours** de ton abonnement (barres, pourcentage et heure de réinitialisation, transmis par la barre d'état de Claude Code) et état de la synchro.
- **Thème** : **Système** (par défaut) suit automatiquement le mode clair ou sombre de Windows / macOS, y compris quand il change en cours de journée ; ou forcer **Clair** / **Sombre** (Réglages › Général, ou palette › « Thème »). Le terminal suit le thème. Claude Code a ses propres couleurs (sombres par défaut) : en thème clair, le terminal de l'app **fonce automatiquement tout texte trop clair** (code, diffs, couleurs RVB), pour qu'il reste lisible (contraste minimal 4,5:1). Pour des couleurs pensées pour un fond clair, tape aussi `/theme` dans une session et choisis un thème clair de Claude Code (ce réglage vaut aussi pour le terminal du système).
- **Langue** : français ou anglais, automatiquement selon la langue du système, ou forcée dans Réglages › Général.
- **Langue des réponses de Claude** : les sessions lancées par l'app répondent dans la langue de l'interface (en français si l'app est en français ; en « Automatique », celle du système, lue dans ses langues préférées), quelle que soit la langue de tes messages ou du code. Réglages › Général › *Langue des réponses de Claude* : une autre langue, ou *Réglage de Claude Code* pour garder le tien (`language` dans `~/.claude/settings.json`). Claude Code ne lit ce réglage qu'au démarrage : après un changement, l'app **propose de relancer les sessions ouvertes** (la conversation reprend là où elle en était ; une session en plein travail est relancée dès qu'elle a fini son tour). Même chose pour la mémoire, le compactage et la barre d'état. Le `claude` du terminal n'est pas concerné.

## 16. Réglages

⚙ en bas de la barre latérale, ou <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>,</kbd>.

| Page | Contenu |
|---|---|
| **Général** | thème (système, clair, sombre), langue de l'interface et des réponses, barre latérale compacte, zone de notification, mises à jour automatiques |
| **Sessions** | modèle et mode par défaut, espace disque (vieux fichiers de Claude effacés chaque jour, 30 jours par défaut), worktree proposé par défaut, éditeur pour « Ouvrir dans », veille, confiance au dossier, compactage automatique, Claude in Chrome et Remote Control d'office ; Avancé : messages entre sessions, RTK, signature des commits, darija |
| **Terminal** | taille et police du texte, historique gardé à la compaction |
| **Notifications** | notifications système, son (coupé par défaut, avec test), ne pas déranger, rappels d'attente et de longue exécution |
| **Quotas** | barre d'état des quotas, pause de la file d'attente près de la limite, relance des sessions coupées, rappel avant l'expiration de la connexion à Claude |
| **Synchronisation** | créer ou saisir un code de synchro, état, machines et place occupée, quoi synchroniser ; Avancé : fréquence, nom de machine, correspondance des dossiers, serveur, changer de code, pilotage à distance |
| **Collaboration** | profil, contacts, sessions partagées, fichiers reçus |
| **Sécurité** | reverrouiller quand la fenêtre est masquée ou après une inactivité, ordinateur perdu ou volé, tout effacer sur cette machine |
| **Mémoire** | mémoire des sessions (§ 16 ter), voir, chercher et corriger la mémoire |
| **Qualité du code** | analyse Sonar à la fin de chaque tour |
| **Bibliothèque** | modèles de session, prompts, extensions, tâches programmées (§ 11 bis) |
| **Maintenance** | export / import (.csmx), diagnostic (**Copier le rapport** pour une issue), journaux du serveur |
| **À propos** | version, rechercher des mises à jour, auteur |

#### Chaque réglage, page par page

La recherche en haut de la fenêtre des réglages trouve un réglage par son nom ou son aide, toutes pages confondues.

**Général**

- **Thème** : Système (suit Windows / macOS en direct), clair ou sombre.
- **Langue** : Automatique (celle du système), français ou anglais. L'interface se recharge.
- **Mises à jour automatiques** : Recherche et télécharge les nouvelles versions ; une version prête s'installe en quittant l'app ou à son lancement. **Installer et redémarrer tout seul** : seulement fenêtre réduite, en arrière-plan ou après 5 min d'inactivité, jamais pendant qu'une session travaille ; les sessions reviennent (§ 17).
- **Barre latérale compacte** : Liste des sessions réduite aux pastilles d'état (aussi le bouton ⇤).
- **Fermer dans la zone de notification** : fermer la fenêtre range l'app près de l'horloge (sinon elle se ferme ; les sessions continuent dans tous les cas). Réduire, lui, reste dans la barre des tâches ; la zone de notification se choisit depuis un menu (⋯ › Réduire dans la zone de notification).

**Sessions**

- **Modèle par défaut** : Modèle proposé dans « Nouvelle session » : opus, sonnet, haiku, ou celui de Claude Code.
- **Mode par défaut** : Mode d'autorisation proposé : par défaut, acceptEdits (modifie sans demander), plan (propose avant d'agir) ou bypassPermissions (aucune confirmation, à réserver aux dossiers sans risque).
- **Proposer un worktree git par défaut** : Dans un dépôt git, la case « worktree dédié » est cochée d'office : chaque nouvelle session travaille sur sa propre branche (§ 7).
- **Éditeur pour « Ouvrir dans »** : Automatique (le premier trouvé), VS Code, Cursor, Windsurf, Zed, IntelliJ, Sublime, ou une commande personnalisée avec `{path}`.
- **Veille des sessions** (3.75, 30 min par défaut) : une session au repos depuis le délai choisi (15 min à 4 h, ou jamais) est mise en veille : son Claude est arrêté et libère sa mémoire (100 à 500 Mo chacun), la carte reste dans la liste (« en veille »). Elle reprend sa conversation dès que tu l'affiches, lui envoies un message (direct, groupé, file d'attente, tâche programmée) ou la reprends. Jamais pendant qu'elle travaille, attend une réponse, a une file d'attente ou une commande encore en cours, ni quand elle est affichée (ici ou chez un pilote), verrouillée, ouverte à l'app Claude ou réglée sur « Ne jamais mettre en veille » (clic droit ; « Mettre en veille » le fait tout de suite). Option **mémoire presque pleine** (activée) : quand l'ordinateur manque de mémoire, les sessions au repos depuis le plus longtemps (5 min au moins) s'endorment sans attendre, trois à la fois. Au redémarrage de l'app (3.76), une session au repos qui n'est pas affichée reste en veille au lieu d'être relancée : les sessions ne repartent plus toutes en même temps.
- **Faire confiance au dossier de chaque session** (3.76, activé par défaut) : Claude Code ne demande plus « Do you trust the files in this folder? » au lancement d'une session. Avant chaque lancement, Kalyxo inscrit le dossier de la session comme approuvé dans la configuration de Claude Code (`~/.claude.json`, ou celle de `CLAUDE_CONFIG_DIR`), quel que soit le dossier. Décoché : Claude Code repose la question comme d'habitude.
- **Compactage automatique** : Moment où Claude Code résume la conversation : **fenêtre complète du modèle** (recommandé, évite les compactages en boucle), vers 400 000 ou 200 000 tokens, ou réglage de Claude Code (§ 16 ter).
- **Claude in Chrome dans toutes les sessions** (3.72, activé par défaut) : chaque session est lancée avec `--chrome`, et Claude peut piloter ton navigateur Chrome (extension Claude in Chrome requise). Le réglage vaut aussi pour les sessions **déjà créées**, à leur prochain lancement ou reprise : relance une session ouverte (« Relancer ») pour l'avoir tout de suite. Pour exclure une session, ajoute `--no-chrome` à ses arguments. Ignoré si ta version de Claude Code ne connaît pas `--chrome`.
- **Rendre toutes les sessions joignables** (3.77, activé par défaut) : Remote Control pour chaque session, anciennes comprises, dès qu'un compte claude.ai est connecté (rien n'est ajouté avec une clé API). La session se pilote depuis le téléphone et claude.ai/code (§ 14 bis) et **reçoit les messages des sessions de tes autres machines** : Claude Code ne joint une session d'une autre machine que par Remote Control. La veille reste possible : endormie, la session reçoit le message à son réveil.

**Sessions › Avancé**

- **Accepter les messages entre sessions** (3.76, activé par défaut) : une session de l'app reçoit les messages de tes autres sessions (SendMessage) même si leurs modes d'autorisation diffèrent (bypass et auto, par exemple) ; sinon Claude Code les retient jusqu'à expiration. Kalyxo passe `crossSessionInbound: "accept"` à chaque session ; ce qu'un message demande reste soumis aux autorisations habituelles.
- **Réveiller une session en veille** (3.87.0) : une session en veille ne reçoit pas les messages de Claude Code (son Claude est arrêté). Chaque session dispose de deux outils de Kalyxo : `sessions` liste les autres sessions et leur état (prête, travaille, attend une réponse, en veille…), et `reveiller` réveille une session dans sa conversation avec un message, qu'elle reçoit dès qu'elle est prête, précédé de « Message de la session « … » (via Kalyxo) ». Sur une session éveillée, le message part tout de suite si elle est prête, à la fin de son tour si elle travaille. Une session arrêtée est relancée dans sa conversation (3.123) ; une session en pause ou verrouillée reste réservée à l'utilisateur. Suit le réglage ci-dessus.
- **Modèle changé sur une autre machine** (3.123) : le modèle, le mode et l'effort d'une session synchronisée suivent ; si elle est ouverte ici, elle est relancée dans sa conversation avec le nouveau modèle (tout de suite au repos, sinon à la fin de son tour).
- **Avec les sessions de tes autres machines** (3.88.0) : avec la synchronisation, `sessions` liste aussi les sessions des autres machines (avec le nom de la machine) et `reveiller` leur écrit ou les réveille, par exemple pour demander à la session d'un PC Windows ce que seule cette machine peut faire (une clé, un accès, son réseau). La session appelée reçoit « Message de la session « … » de la machine … (via Kalyxo) » ; pour avoir sa réponse, lui demander de répondre avec `reveiller`. Les messages passent par le relais chiffré du pilotage à distance (clé tirée du code de synchro, comme le pilotage), en accès limité à ces deux routes : la machine appelée n'est pas pilotable pour autant et n'affiche pas de pilote. Réglage **Aussi avec les sessions de mes autres machines** (Réglages › Sessions › Avancé, coché par défaut, réglable seulement sur la machine elle-même). Les deux machines doivent être en 3.88.0 ou plus.
- **Écrire à son équivalent sur une autre machine** (3.89.0) : une session synchronisée existe sur chaque machine. Pour faire faire quelque chose sur une autre machine, une session appelle `reveiller` avec `machine` et sans `session` : le message va à son équivalent là-bas (la même session), pas à une autre session. Sa copie y est souvent arrêtée (la session tourne sur la machine qui écrit) : elle est alors relancée dans sa conversation et reçoit le message dès qu'elle est prête ; en pause ou verrouillée, elle reste réservée à l'utilisateur. `sessions` montre l'équivalent (« ton équivalent »), qui était masqué avant. Le message reçu indique comment répondre (session et machine d'origine). Les deux machines doivent être en 3.89.0 ou plus.
- **Dossier partagé** (3.117.0) : le dossier « Kalyxo Drive » de ton dossier personnel (`~/Kalyxo Drive`, `%USERPROFILE%\Kalyxo Drive` sous Windows) est le même sur toutes tes machines synchronisées. Un fichier ajouté, modifié ou supprimé dans l'un (sous-dossiers compris) l'est aussi dans les autres à la synchro suivante (quelques secondes après le changement). Chiffré avec ton code de synchro : le serveur ne voit ni le contenu ni le nom des fichiers. La version la plus récente gagne ; celle qu'elle remplace (ou qu'une suppression retire) est d'abord copiée dans le dossier de données de l'app (`claude-sync-backup/partage`). 30 Mo par fichier au plus. Les sessions reçoivent son chemin (variable `CSM_SHARE`) et y rangent d'elles-mêmes (3.117.1) chaque script ou fichier qu'elles génèrent pour toi hors du code d'un dépôt (SQL, PowerShell, export, rapport…), dans un sous-dossier au nom du sujet ou du ticket, puis te donnent le chemin. Réglages › Synchronisation › **Dossier partagé** (coché par défaut, lien « Ouvrir le dossier »).
- **Tes demandes tapées vers une autre machine** (3.115.1) : un message d'une session à une autre est une information, pas un ordre : une session refuse donc une action lourde (éteindre le PC…) demandée par une autre. Pour donner toi-même un ordre à une autre machine sans y aller, tape dans la palette (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) `>>MACHINE texte` (ex. `>>BUREAU éteins le PC`) : il part à l'équivalent de la session active sur cette machine (ou `>>MACHINE/session texte`) et y arrive avec l'en-tête « Demande de l'utilisateur depuis la machine … (saisie directe dans CSM) », que la session traite comme si tu l'avais tapé sur place. Seule la fenêtre de Kalyxo peut l'envoyer (jeton de l'app, jamais donné aux sessions) et seulement vers les machines de ton espace de synchro ; une session qui essaie de poser l'en-tête elle-même envoie un message ordinaire. Réglage **Recevoir mes demandes tapées sur mes autres machines** (Réglages › Sessions › Avancé, coché par défaut, réglable seulement sur la machine). Les deux machines doivent être en 3.115.1 ou plus.
- **RTK : moins de tokens sur les commandes de Claude** (3.74, activé par défaut) : [RTK](https://github.com/rtk-ai/rtk) (Rust Token Killer, édition `rtk-oss`, Apache-2.0) filtre la sortie des commandes que lance Claude (git, tests, `ls`, `grep`…) avant qu'elle n'arrive dans le contexte, jusqu'à 90 % de tokens en moins. L'app le télécharge elle-même depuis les versions publiées de rtk-ai/rtk (empreinte SHA-256 vérifiée), le range dans son dossier de données (`bin/`) et le met à jour chaque jour. Son hook (`rtk hook claude`) est ajouté aux réglages de **chaque session**, nouvelle ou ancienne, à son lancement ou à sa reprise, avec `rtk` dans son PATH : rien n'est écrit dans `~/.claude`. Les sessions déjà ouvertes au premier téléchargement sont relancées dans leur conversation à la fin de leur tour. Si tu as déjà branché RTK toi-même (hook dans `~/.claude/settings.json`), l'app n'en ajoute pas un second. `rtk gain` (avec le `rtk` de l'app) affiche les économies. Remplace l'option token-optimizer de la 3.73, retirée : au lancement de l'app (puis toutes les 6 h), token-optimizer est **désinstallé s'il est là** : son service en arrière-plan (tableau de bord lancé par launchd, le Planificateur de tâches ou systemd), le plugin, sa marketplace et ses données ; la synchro des plugins ne le réinstalle jamais depuis une autre machine (3.74.1). Toujours la dernière version (3.91.1) : l'outil Bash de Claude Code recharge le profil du shell avant chaque commande, ce qui pouvait remettre en tête du PATH une vieille copie de `rtk` installée ailleurs (par exemple `C:\rtk.exe`) ; Kalyxo passe à chaque session un script `CLAUDE_ENV_FILE` (lu avant chaque commande Bash) qui remet sa version tenue à jour en tête, puis lit le script `CLAUDE_ENV_FILE` de l'utilisateur s'il en avait un. Vaut aussi quand l'utilisateur a branché lui-même le hook `rtk hook claude`.
- **Signer les commits et les PR faits par Claude** : décoché par défaut, Claude n'ajoute **aucune signature** (ni `Co-Authored-By: Claude…`, ni « Generated with Claude Code », ni lien de session) à ses commits et pull requests (réglage `attribution` de Claude Code, posé pour chaque session lancée par l'app). Coché : le comportement normal de Claude Code. Les sessions ouvertes le prennent en compte à leur relance (l'app la propose).
- **Messages d'attente de Claude en darija** (3.78, activé par défaut) : pendant que Claude travaille, « Polishing… » ou « Thinking… » deviennent « Kan-khemem a sahbi… », « Sber m3aya chwia… », « Kan7fer f had lcode… », « Had lbug 3endo contrat CDI… », ou un proverbe marocain comme « Li bgha l3ssel yssber l9riss nhel… » (235 messages dont 26 proverbes, réglage `spinnerVerbs` de Claude Code passé à chaque session). Décoché : les messages d'origine.

**Quotas**

- **Afficher les quotas sous chaque session** : Barre d'état de l'app sous l'invite de Claude : quotas 5 h et 7 jours, heure de réinitialisation, contexte utilisé, modèle. Si tu as ta propre barre d'état, c'est elle qui s'affiche, inchangée : l'app y relève seulement les quotas (barre latérale, file d'attente) ; elle sert aussi à la pause de la file d'attente.
- **Pause de la file d'attente près de la limite des 5 h** : La file d'attente n'envoie plus rien au-delà du **seuil** (80, 90, 95 ou 99 %) ou quand la limite est atteinte, et repart à la réinitialisation (§ 11).
- **Relancer les sessions coupées par la limite** : À la réinitialisation, envoie « continue » aux sessions interrompues en plein travail par la limite.

**Terminal**

- **Taille du texte, police** : Taille et police des terminaux ; <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>−</kbd> / <kbd>0</kbd> pour zoomer.
- **Affichage classique de Claude Code** (activé par défaut) : Claude Code teste un affichage **plein écran** (écran alternatif, souris prise) où le terminal ne défile plus à la molette et où l'historique, la recherche et la reprise après redémarrage de l'app ne fonctionnent plus. L'app lance les sessions en affichage classique (`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`). Décoché : le plein écran de Claude Code, qui gère lui-même le défilement. Les sessions ouvertes le prennent à leur relance (l'app la propose).
- **Garder l'historique affiché** (activé par défaut) : à la compaction (« Conversation compacted ») et à `/clear`, Claude Code efface l'écran **et** l'historique de défilement. Kalyxo Sessions garde ce qui était affiché : il reste au-dessus, en remontant dans le terminal (10 000 lignes). Décoché : comportement d'origine, tout est effacé.
- **Après un redémarrage de l'app** (mise à jour, reboot) : le contenu du terminal de chaque session est gardé sur le disque (son dernier Mo ; rien pour une session verrouillée) et réaffiché au-dessus de la conversation reprise. Quand il n'y en a pas (première reprise, session venue d'une autre machine, *Relancer*) et que la conversation a été compactée, l'app affiche la **discussion d'avant la compaction**, lue dans la conversation (synchronisée entre tes machines) : Claude Code n'en montre plus que la suite.

**Notifications**

- **Notifications système** : Une notification quand une session t'attend ou a fini.
- **Son** : Aucun (par défaut), discret ou clochette, avec un bouton pour tester.
- **Ne pas déranger** : Ni notification ni son, pour toutes les sessions (une seule session : ⋯ › Couper les alertes).
- **Rappel si une session attend depuis…** : Nouvelle alerte si une session attend ta réponse depuis N minutes (0 = jamais).
- **Alerte si une session travaille depuis plus de…** : Prévient d'un tour anormalement long (0 = jamais).

**Collaboration**

- **Collaboration avec d'autres utilisateurs de Kalyxo** (3.96, Réglages › **Collaboration** ; mode d'emploi pas à pas : § 23) : ta session et celle d'un contact discutent directement, session à session (outils `ami` et `amis`), sans copier-coller ; chacun garde la main sur sa machine.
  - **Profil** : ton nom (celui que voient tes contacts et l'administrateur de ton serveur de synchro), ton empreinte (clé Ed25519, à comparer de vive voix) et le lien **Mon compte ↗** (page de ton espace sur le serveur de synchro : machines, accès, effacement).
  - **Sur toutes tes machines** (3.118) : identité (empreinte et clés, chiffrées comme le coffre), contacts et case **Collaborer** sont synchronisés : tes contacts te reconnaissent partout sans rien refaire accepter. Un salon reste ouvert sur la machine où tourne la session partagée (jamais de message en double) ; les autres machines l'affichent « ouvert sur … ». Une machine dont l'identité a déjà des contacts la garde, avec un avertissement.
  - **Activer** : case **Collaborer avec d'autres utilisateurs de Kalyxo** (décochée par défaut, réglable seulement sur la machine) : rien n'est reçu ni envoyé tant qu'elle n'est pas cochée.
  - **Contacts mutuels** : **+ Ajouter un contact** › **Créer mon code** donne un code court (`K7QM-4XPA`, usage unique, 24 h) à envoyer ; ton contact le saisit dans **J'ai reçu un code**, puis tu acceptes sa **demande de contact**. Personne ne peut écrire à quelqu'un qu'il n'a pas accepté, dans aucun sens. Le serveur de synchro ne garde que l'invitation chiffrée avec une clé tirée du code (il ne peut ni la lire ni retrouver le code) ; ton propre code est refusé avec un message clair. L'ancien code long `csm-ami:…` reste accepté.
  - **Partage par contact, cloisonné** : clic droit sur une session › **Partager avec…** › cocher les contacts. Un contact ne voit que les noms des sessions que tu lui partages ; tes contacts ne se voient pas entre eux (UTV avec Karim, PITV avec Narimane : aucun ne sait que l'autre existe). Sa fiche montre ce que tu lui partages (✕ pour arrêter) et ce qu'il te partage ; 🤝 dans la liste sur les sessions partagées.
  - **Demander de l'aide** : clic droit sur une session › **Demander de l'aide…** : choisir la session d'un contact (« Karim — Front »), écrire la demande ; ta session la transmet et reçoit la réponse (elle est partagée avec ce contact si elle ne l'était pas). Aussi en langage naturel dans la session : « demande à la session Front de Karim son avis sur… » (personne et session reconnues, sinon la liste des possibilités est renvoyée).
  - **Les sessions discutent seules ; tu n'es sollicité que pour le dangereux** (réglage par contact : seulement le dangereux, ou chaque message) :
    - **message reçu** qui demande d'effacer, pousser, déployer, une commande système, des secrets ou des informations sur tes autres projets ou ta machine : retenu dans **À valider** (notification), **Transmettre** ou **Refuser** ;
    - **message envoyé** qui contient un secret, un chemin hors du dossier de la session ou le nom d'une autre de tes sessions : retenu jusqu'à ton accord ;
    - **actions** de ta session pendant qu'elle traite la demande d'un contact (garde-fou à chaque outil) : effacement, `git push` ou réécriture d'historique, déploiement, commande système, fichier hors du dossier du projet ou fichier de secrets → Claude Code te demande ;
    - **jamais, même avec ton accord** : une session partagée ne reçoit ni le coffre (PAT, variables) ni la mémoire de Kalyxo, ne voit pas tes autres sessions, et ne peut pas appeler Kalyxo ni lire ses données ou les secrets de la machine (clés SSH…). Partager ou retirer une session la relance à son prochain repos, et aucun message de contact ne lui est livré avant.
  - **Fichiers** (3.97) : **📎 Envoyer un fichier…** sur la fiche d'un contact (ou glisser-déposer), 100 Mo au plus. Le fichier est chiffré par morceaux (AES-256-GCM, clé tirée au hasard, transmise dans l'annonce chiffrée et signée), déposé sur le serveur de synchro (24 h au plus, effacé dès qu'il est enregistré ou refusé). Ton contact le voit dans **Fichiers reçus** : **Enregistrer** (dossier de sa session liée, sinon Téléchargements), **Ailleurs…** ou **Refuser** ; son nom est nettoyé (aucun chemin), il n'écrase jamais un fichier existant, et son empreinte est vérifiée avant l'enregistrement. Claude peut joindre un fichier de son projet (paramètre `fichier` de l'outil `ami`) ; un fichier hors du dossier de la session ou de secrets (`.env`, clés) attend ton accord.
  - **Travail à deux** : les consignes données aux sessions : chacune ne modifie que sa partie ; proposer avant de toucher ce qui concerne l'autre (route, format, table, fichier commun) et attendre son accord ; ne jamais casser l'autre en premier ; annoncer ce qui est fait.
  - **Suivi des messages** (3.130.1) : dans **Échanges**, chaque message envoyé porte son état (livré, en attente, à valider, refusé). Un message pour une session verrouillée ou occupée est gardé, puis remis dès que possible ; 20 000 caractères au plus, au-delà il est refusé avec une explication.
  - **Fiche d'un contact** : en ligne ou non, vérifié ou non (après comparaison des empreintes), **Échanges** (les sessions des deux côtés, ce que chacune fait, le fil des messages), **⋯** : réglage des questions, pause, retirer le contact.
  - **Sécurité inchangée** : messages et activité chiffrés de bout en bout (AES-256-GCM) et signés (Ed25519), usurpation refusée, 30 messages par heure au plus dans chaque sens ; un message d'un contact arrive comme la demande d'un collaborateur, jamais comme ton ordre.

**Sécurité**

- **Reverrouiller quand la fenêtre est masquée** : Les sessions verrouillées par mot de passe se reverrouillent dès que la fenêtre est réduite ou cachée.
- **Reverrouiller après une inactivité de…** : Et après N minutes sans action (0 = jamais) (§ 13).

**Bibliothèque › Modèles de session**

- **Liste des modèles** : Lancer, renommer ou supprimer les modèles créés avec « Enregistrer comme modèle » (§ 12).

**Bibliothèque › Prompts**

- **Bibliothèque de prompts** : Créer, modifier, supprimer tes prompts réutilisables (§ 11).

**Bibliothèque › Tâches programmées**

- **Demandes programmées** : Un prompt dans une session, ou un modèle de session lancé, à une heure donnée : une fois ou certains jours. Case pour mettre en pause, **Lancer** pour exécuter tout de suite (§ 11 bis).

**Mémoire**

- **Mémoire des sessions** : **Mémoire intégrée** (recommandé, rien à installer) ou **claude-mem** (installé automatiquement). Une seule à la fois, pour les sessions de l'app ; avec la synchro, le même choix sur toutes les machines (§ 16 ter).
- **Recherche et sources** : mémoire intégrée (fiches), notes de Claude Code, claude-mem ; filtres par dossier et par machine.
- **Corriger une fiche** : renommer, note **« À retenir »** donnée en premier à Claude, retirer une demande ou une réponse, **Oublier** la fiche ; suit la synchro.
- **Notes de Claude Code** : modifier ou supprimer (copie gardée 30 jours).

**Synchronisation**

- **Créer un code / J'ai déjà un code** : Active la synchro entre tes machines ; le code s'affiche pour le saisir sur les autres. Garde-le secret : qui l'a voit tes sessions (§ 16 bis).
- **Quoi synchroniser** : Les sessions (toujours), et au choix : leurs **conversations**, la **liste des groupes**, les **modèles de session**, la **mémoire des sessions** (et le choix de la mémoire).
- **Configuration de Claude** : Règles (`CLAUDE.md`, `~/.claude/rules`), skills, agents et commandes, notes de Claude Code : les mêmes sur toutes les machines, la plus récente gagne.
- **Me demander avant d'appliquer…** : décochée par défaut, tout s'applique seul. Cochée, les règles, skills, agents, commandes et plugins reçus attendent ton accord dans **Fichiers reçus** (Appliquer, Refuser). Dans les deux cas : journal des changements et **Restaurer**.
- **Synchroniser automatiquement** : Toutes les 5, 10, 30 ou 60 minutes ; tes modifications partent tout de suite, l'intervalle règle la récupération de celles des autres machines.
- **Machines** : la liste des machines de l'espace et la place occupée sur le serveur de synchro (1 Go, détail par catégorie) ; **Retirer** une machine de la liste ; **Changer de code (couper l'accès d'une machine)…** pour couper l'accès d'une machine (l'ancien espace est effacé du serveur).
- **Avancé** : Nom de la machine, **racines de dossiers** (alias=chemin, pour retrouver un projet rangé à un autre endroit sur l'autre machine), serveur de synchro (vide = celui du projet).

**Maintenance › Diagnostic**

- **Diagnostic** : Versions, `claude` et `git` trouvés ou non, hooks, dossiers, fin du journal ; **Copier le rapport** pour signaler un problème.

**Maintenance › Journaux**

- **Journaux** : Le journal du serveur, filtrable.

**À propos**

- **À propos** : Version, **Rechercher des mises à jour**, **Redémarrer pour mettre à jour** quand une version est prête, auteur.

### 16 ter. Mémoire des sessions

Claude repart de zéro à chaque session. **La mémoire des sessions** lui rappelle ce qui a déjà été fait.

#### Mémoire IA (par défaut depuis la 3.62)

![Mémoire IA : résumé de la session en couleurs dans le terminal à la reprise, et onglet Mémoire du panneau avec les sujets et observations](docs/img/memory.png)

Réglages › Mémoire › **Mémoire IA** (cochée par défaut, rien à installer ni à configurer) :

- **Quand** : quasi en temps réel. 3 minutes après une réponse de Claude (sans nouvelle activité entre-temps), à la fin de la session (`/exit`, arrêt), et au plus 20 minutes après le premier échange pas encore analysé, même si la session travaille sans arrêt (les sessions de l'app restent souvent ouvertes des heures). À chaque fois, seule la partie nouvelle est envoyée et le résumé est mis à jour.
- **Comment** : `claude -p --model haiku` sur ta machine, avec ton abonnement (pas de clé d'API), sans outils, sans hooks ni plugins, sans conversation enregistrée : l'analyse n'apparaît jamais dans tes sessions. Le transcript est d'abord réduit à l'utile (demandes, réponses, outils et fichiers, erreurs ; sorties d'outils écourtées), 60 000 caractères au plus par passage. Une analyse à la fois ; les sessions d'un seul échange sont ignorées.
- **Une fiche par sujet** : une session de l'app passe souvent d'un sujet à l'autre. Quand Haiku voit que la suite traite d'un autre sujet, le sujet précédent devient une fiche à part (son résumé et ses observations) et la fiche de la session suit le sujet le plus récent.
- **Une seule machine analyse une conversation** : celle où Claude la fait tourner ; les copies apportées par la synchro ne sont pas réanalysées ailleurs.
- **Ce qui est écrit** : un **résumé** (sujet clair, demande, où on en est réellement, prochaine étape) et jusqu'à 15 **observations** typées (décision, correction, découverte, changement, à faire, préférence) avec leur raison et des mots-clés en français et en anglais. Une sortie douteuse (message d'erreur à la place de l'état, titre vide) est refusée. Fiches dans `memory/ai/<id>.json` des données de l'app.
- **Ce que tu vois au démarrage** (3.69.2) : comme claude-mem dans la console, la mémoire IA de **la session que tu ouvres** s'affiche en couleurs dans le terminal au début de la session (reprise, « Relancer », `/clear` ; pas après un compactage). Elle donne le sujet en cours puis les sujets terminés, avec où on en est et la suite (→), puis les choses à faire (☐) et les décisions (◆). Une session pas encore analysée n'affiche rien. Le détail est dans le panneau **Mémoire** de la session (⋯ › Mémoire de la session).
- **Ce que Claude reçoit au démarrage** : 4 000 caractères au plus pour le dossier en cours : notes « À retenir », les 5 sessions les plus récentes (résumé, ou relevé court pour une session pas encore analysée), puis les décisions, choses à faire et préférences d'abord.
- **Recherche par Claude** : chaque session de l'app reçoit le serveur MCP **csm-memoire** (`--mcp-config`, sans toucher à tes réglages) : outils `chercher`, `details`, `chronologie`, `environnement` (outils de développement détectés, voir « Environnement de développement détecté ») et `capacites` (experts déclarés par tes extensions, voir « Capacités des extensions »), sur toute la mémoire, toutes machines et tous dossiers. Recherche plein texte, accents ignorés.
- **Quota** : une petite part, une fois par session. Analyse reportée si le quota 5 h dépasse 90 % ; suspendue après 3 échecs d'affilée (état et bouton « Reprendre » sous la case).
- **Réglages › Mémoire** › *Mémoire IA* : chercher, lire, renommer une fiche, retirer une observation, **Oublier** (propagé aux autres machines). **Analyser maintenant** fait passer tout de suite la partie de la conversation pas encore analysée (sans attendre les 3 minutes) et relance les analyses suspendues. **Réanalyser par sujets** reprend toute la conversation depuis le début et la découpe en une fiche par sujet (pour une longue session analysée avant la 3.66 ; une part du quota proportionnelle à sa longueur).
- **Anciennes sessions** (fiches de la mémoire intégrée d'avant la 3.62) : Réglages › Mémoire, sous la case *Mémoire IA* › **Analyser les anciennes sessions**. Elles passent chez Haiku une à la fois (la suivante 15 s après la fin de la précédente, les plus récentes d'abord), seulement quand aucune autre analyse n'attend, et en pause dès que le quota 5 h dépasse 70 %. La liste survit à un redémarrage ; *Arrêter* la vide. L'état se met à jour en direct : la session en cours d'analyse et, s'il y a lieu, la raison d'une pause (quota, analyse d'une session en cours) (3.69.4). Chaque machine analyse les conversations qu'elle a sur son disque.
- **Partagée entre les machines** avec la synchro (case *Mémoire des sessions*) : une fiche chiffrée par session, le serveur ne voit que des octets illisibles (sauf si tu actives la [mémoire lisible par le serveur](#mémoire-lisible-par-le-serveur)). Rien n'est masqué dans le contenu : il est protégé par le chiffrement.
- **claude-mem** : coupé dans les sessions de l'app, où la mémoire IA le remplace (traces de chaque session, synchro chiffrée en ligne). Il reste actif dans Claude Code lancé hors de l'app (console, terminal) : l'app n'y touche pas.
- **Couper** : décocher la case (ou « Couper » dans le message d'accueil). La mémoire intégrée ci-dessous continue seule.

<a id="mémoire-lisible-par-le-serveur"></a>

#### Mémoire commune à tes machines et à tes autres IA (option, 3.128)

Par défaut, la mémoire IA voyage chiffrée et le serveur de synchro ne peut pas la lire. Sur un serveur qui propose la fonction (auto-hébergé, [§ 16 bis](#héberger-la-mémoire-lisible)), tu peux la lui rendre lisible. Il cherche alors dans la mémoire de **toutes tes machines** d'un coup, et d'autres IA peuvent la consulter.

- **Ton accord, sur chaque machine** : cocher *Mémoire commune* (Réglages › Mémoire) active l'option pour ton compte, après une confirmation qui nomme le serveur. Chaque autre machine demande ensuite ton accord avant d'envoyer sa mémoire. L'option s'active et se coupe aussi dans la page **Mon compte**. Sans les deux, rien ne part en clair. Changer de serveur redemande l'accord ; changer de code remet l'option à « désactivée ».
- **Qui peut lire** : l'administrateur du serveur, et les IA à qui tu donnes accès. Les autres comptes, jamais.
- **Ce qui part** : les résumés et observations des sessions. Les secrets reconnus (motifs connus, valeurs du coffre) sont masqués, sans garantie de tout reconnaître ; les sessions verrouillées sont exclues, et retirées du serveur si tu les verrouilles après coup.
- **Autres IA, en lecture seule** : ChatGPT et Claude.ai se branchent comme un connecteur personnalisé (serveur MCP), avec l'adresse donnée dans Mon compte et ton accord sur une page du serveur ; Vibe ou un script, avec un **jeton** créé dans Mon compte. Chaque accès se révoque d'un clic. **Les résultats partent chez le fournisseur de cette IA.**
- **Limites** : 10 jetons et 10 applications par compte ; 60 requêtes par minute et par accès, 120 par compte ; 2 Mo par fiche, 300 Mo (index compris) et 10 000 fiches par compte. Au-delà, Réglages › Mémoire le signale et les nouvelles fiches restent sur tes machines.
- **Dans Kalyxo comme dans Mon compte** : la case et la page règlent la même option, et montrent la même carte (fiches, applications connectées, jetons). *Mon compte › Mémoire › Mes fiches* permet de chercher et de lire les fiches envoyées.
- **Désactiver** (dans Kalyxo ou dans Mon compte) efface du serveur toutes les fiches et leur index, et révoque tous les accès ; si le service est en panne, l'effacement est repris tout seul. Supprimer son espace ou changer de code fait de même. Décocher la case de l'app arrête seulement l'envoi. Ce qu'une autre IA a déjà lu ne peut pas être repris.

#### Mémoire intégrée (relevé des sessions)

Elle sert de base et de repli : le relevé ci-dessous reste tenu, et les sessions pas encore analysées par la mémoire IA s'en servent.

- **Ce qui est retenu** : pour chaque session lancée par l'app, une fiche avec son titre, ses demandes, la fin de chaque réponse de Claude (« où on en est »), les fichiers modifiés, la branche git et la machine. La fiche est mise à jour à la fin de chaque tour : seule la suite du transcript est lue. Les sorties d'outils, les sous-agents et les messages système sont ignorés.
- **Ce que Claude reçoit au démarrage** (mémoire IA coupée, ou dossier sans session analysée) : un résumé des 6 sessions les plus récentes **du même dossier**, toutes machines confondues (première demande, dernières demandes, où on en est, fichiers modifiés), puis la liste des autres dossiers récents. C'est environ 9 000 caractères au plus. La session en cours n'est jamais incluse. Claude est invité à vérifier dans le code avant de s'y fier.
- **Mémoire complète, lisible et cherchable** : `memory/projects/<dossier>.md` dans les données de l'app contient un fichier Markdown par dossier, avec toutes les demandes et réponses de chaque session. Le chemin est donné à Claude, qui peut le lire ou y chercher (`grep`) s'il a besoin de plus de détails. Les fiches brutes sont dans `memory/sessions/<id>.json`.
- **Partagée entre les machines** : si la synchronisation est active (§ 16 bis), option *Mémoire des sessions*, cochée par défaut. Les fiches partent chiffrées de bout en bout, et celles des autres machines sont ajoutées ici. Une session du Mac donne donc son contexte à la session suivante du PC dans le même projet, puisque les dossiers sont traduits comme pour les sessions. Si une fiche a changé des deux côtés, la plus récente gagne.
- **Sessions concernées** : celles lancées par Kalyxo Sessions. Au premier lancement, les sessions de l'app existantes sont rattrapées. Un `claude` lancé dans un terminal n'est ni lu ni modifié. Choisir claude-mem arrête la capture et l'injection ; les fiches déjà écrites restent sur le disque, et on peut supprimer le dossier `memory` pour les effacer.
- **API locale** : `GET /api/memory` liste les fiches.
- **Après un compactage**, le contexte n'est pas redonné : le résumé du compactage le contient déjà.

#### Écran Mémoire (Réglages › Mémoire)

Voir, chercher et corriger ce que Claude retient. Une recherche plein texte et des filtres (dossier, machine), et trois sources :

- **Mémoire intégrée** : une fiche par session. Clic = détail : **renommer**, ajouter une note **« À retenir »** (une consigne ou un fait durable, donné à Claude **en premier** au démarrage de chaque session de ce dossier, avant le résumé des sessions), **retirer** une demande ou une réponse fausse (✕, elle ne revient pas à la relecture du transcript), **Oublier cette fiche** (plus jamais donnée à Claude ni recréée). Les corrections suivent la synchro : elles s'appliquent aussi sur tes autres machines.
- **Notes de Claude Code** : les fichiers `memory/*.md` que Claude Code écrit lui-même dans `~/.claude/projects` ; les modifier ou les supprimer (une copie de la version actuelle est gardée 30 jours) ; ils suivent la synchro de `~/.claude`.
- **claude-mem** (si c'est la mémoire choisie) : recherche dans ses observations, en lecture seule (sa synchro ne fait qu'ajouter : une correction ne passerait pas aux autres machines).

#### Compactage automatique

Réglages › Sessions › *Compactage automatique* fixe la fenêtre à partir de laquelle Claude Code compacte la conversation des sessions de l'app. Par défaut, c'est **la fenêtre complète du modèle**, par exemple 1 million de tokens avec Opus 1M. Les autres choix sont vers 400 000 tokens, vers 200 000 tokens, ou *Réglage de Claude Code* (rien n'est imposé).

Si une session compacte toutes les quelques minutes, la cause est souvent `CLAUDE_CODE_AUTO_COMPACT_WINDOW` réglé trop bas, par exemple 128000 dans `env` de `~/.claude/settings.json`. Claude compacte alors vers 95 000 tokens, même sur un modèle 1M. Le choix par défaut remplace cette valeur pour les sessions de l'app. Pour le terminal, retirer la ligne de `~/.claude/settings.json`.

<a id="16-bis-synchroniser-la-liste-entre-machines"></a>

### 16 bis. Synchroniser les sessions entre machines

Retrouver sur le PC les sessions créées sur le Mac, et inversement : **nom, dossier, modèle et options, groupe, épinglage, couleur, accès téléphone**, et **leur conversation** (historique et contexte), pour continuer sur une machine ce qui a été commencé sur l'autre.

Le **modèle** suivi est celui que la conversation utilise vraiment : changé en cours de session (`/model` dans Claude Code), il remplace celui choisi à la création, pour la relance, la reprise et les autres machines.

**Première utilisation** (le guide est aussi affiché dans Réglages › Synchronisation tant qu'aucun code n'est réglé) :

1. Sur **une seule** machine : **Créer un code**.
2. **Copier** le code (20 caractères, `XXXX-XXXX-XXXX-XXXX-XXXX`).
3. Sur l'autre machine : Réglages › Synchronisation, coller le code dans **J'ai déjà un code**, puis **Activer**. Ne pas créer un second code : chaque code est un espace séparé.
4. C'est fait quand chaque machine affiche « ✓ Synchronisé » et que **Machines** les liste toutes les deux ; les sessions de l'autre machine apparaissent avec le badge **⇄**.

Les conversations s'envoient et se reçoivent **en flux**, morceau par morceau : même de plusieurs centaines de Mo, elles ne sont jamais chargées d'un bloc en mémoire. Un tour de synchro bloqué (réseau figé) est abandonné au bout de 10 minutes et le suivant repart.

- **Quoi synchroniser** (Réglages › Synchronisation › *Quoi synchroniser*) : la liste des sessions (toujours), et au choix **les conversations**, **la liste des groupes** (groupes vides compris, dans l'ordre ; déplacer une session d'un groupe à l'autre sur une machine la déplace aussi sur les autres) et **les modèles de session** (chiffrés, dossier traduit comme pour les sessions). À la première synchro, les groupes des deux machines sont réunis. Une option décochée n'envoie ni n'applique rien ; recochée, tout ce qui a changé entre-temps est rattrapé. Pendant que Claude travaille, une conversation part au plus toutes les 2 minutes (10 minutes au-delà de 20 Mo), compressée en arrière-plan sans ralentir les terminaux.
- **Plugins Claude Code** : les machines d'un même espace ont les **mêmes plugins**. Chacune publie ceux qu'elle a installés depuis un marketplace GitHub ; les autres les installent (`claude plugin marketplace add` puis `claude plugin install`). Comme un plugin peut faire exécuter du code, un plugin reçu attend ta validation (*Plugins à valider*, dans Réglages › Synchronisation) si « Me demander avant d'appliquer… » est coché ; décoché (par défaut), il s'installe seul. Une machine qui n'a pas un plugin ne le fait **jamais** retirer ailleurs : seule une vraie désinstallation, sur une machine qui l'avait, est propagée — appliquée seule, ou proposée si la validation est cochée. Les marketplaces locaux (un dossier d'une machine) ne sont pas partagés.
- **Machine non synchronisée** : sans code de synchro, rien n'est partagé, elle garde ses plugins et ses sessions. Pour garder l'historique d'une machine seule (sauvegarde chiffrée de ses sessions, conversations, modèles…), crée-lui son propre code sans le saisir ailleurs : c'est un espace à elle.
- **Mémoire des sessions** (une seule case, cochée par défaut) : la mémoire choisie dans Réglages › Mémoire est partagée, chiffrée, **ainsi que ce choix lui-même** : passer de la mémoire intégrée à claude-mem sur une machine fait passer toutes les autres (claude-mem s'y installe au besoin). Une machine qui rejoint l'espace prend le choix déjà partagé.
  - *Mémoire intégrée* : les résumés de chaque session (§ 16 ter) partent chiffrés, et ceux des autres machines sont donnés à Claude au démarrage des sessions du même dossier.
  - *claude-mem* : les sessions lancées par Kalyxo Sessions ont **leur propre mémoire claude-mem** (dossier `claude-mem` des données de l'app, worker sur son propre port). Ses observations, résumés et prompts partent chiffrés dans l'espace de synchro, et ceux des autres machines sont chargés ici : une machine qui saisit le code **récupère toute la mémoire à sa première synchro**, avant même sa première session. **Le terminal du système est séparé** : `claude` lancé dans Terminal, iTerm ou PowerShell garde sa mémoire locale (`~/.claude-mem`), jamais lue, envoyée ni modifiée. Limites : ajout seulement (un souvenir effacé sur une machine ne l'est pas ailleurs) ; la recherche sémantique (Chroma) ne voit les souvenirs reçus qu'après sa réindexation, la recherche plein texte tout de suite.
- **Configuration de Claude** (cadre *Configuration de Claude*, quatre cases cochées par défaut) : chaque machine synchronisée a les mêmes **règles**, **skills**, **agents** et les mêmes **notes de Claude Code** :
  - *Règles* : `~/.claude/CLAUDE.md`, les fichiers `.md` posés à côté (ceux qu'il importe avec `@`, par exemple `RTK.md`) et `~/.claude/rules`.
  - *Skills* : `~/.claude/skills`. Un lien vers un dossier est suivi. Les skills des plugins ne sont pas concernées, ni `skills/synced/` (les skills de ton compte claude.ai, que Claude Code télécharge lui-même sur chaque machine).
  - *Agents et commandes* : `~/.claude/agents` et `~/.claude/commands`.
  - *Notes de Claude Code* : les dossiers `memory/` de `~/.claude/projects`, que Claude Code écrit lui-même (rien à voir avec la mémoire des sessions ci-dessus), pour les projets placés au même endroit sous le dossier personnel (`~/Projects/x` sur Mac correspond à `C:\Users\…\Projects\x` sous Windows).

  Chaque fichier part chiffré, avec son chemin. Les créations, modifications et **suppressions** suivent, et **la version la plus récente gagne**. Exception : l'index des notes (`memory/MEMORY.md`) est **fusionné** ligne à ligne — les notes ajoutées sur chaque machine restent listées, une note supprimée ne revient pas.

  - **Validation** (case *Me demander avant d'appliquer…*, décochée par défaut : tout s'applique seul) : cochée, les règles, skills, agents, commandes et plugins reçus **ne sont écrits qu'après ton accord** (Réglages › Synchronisation › *Fichiers reçus* : Appliquer, Refuser, Tout appliquer) ; décochée, ce qui attendait encore s'applique à la synchro suivante. Les notes de Claude Code s'appliquent toujours seules. Pourquoi : ces fichiers guident Claude et peuvent lui faire exécuter des commandes ; **quiconque a ton code de synchro pourrait en envoyer**. Garde le code secret comme un mot de passe.
  - **Journal et restauration** : chaque fichier reçu (créé, remplacé, supprimé, refusé) est noté avec la machine d'origine ; **Restaurer** remet la version d'avant (la version actuelle est copiée d'abord), qui repart vers les autres machines. Les copies sont dans `claude-sync-backup/<date>/` du dossier de données de l'app, gardées 30 jours ; rien n'est remplacé si la copie échoue.
  - **Garde-fous** : jamais d'écriture à travers un lien symbolique (skill relié à un dépôt), ni hors de `~/.claude`, ni dans un dossier caché ; le bit exécutable n'est pas synchronisé ; une suppression n'est envoyée que si le fichier n'existe vraiment plus (un fichier devenu trop gros ou illisible n'est pas pris pour supprimé), et si plus de 20 % des fichiers disparaissent d'un coup, rien n'est supprimé ailleurs (avertissement dans Réglages). Ne sont pas envoyés : les fichiers de plus de 2 Mo, les dossiers cachés, `node_modules` et `__pycache__`. Les conversations et les réglages (`settings.json`) restent locaux.
- **Tout est chiffré de bout en bout** : sessions, groupes, modèles et conversations sont chiffrés sur ta machine (AES-256-GCM, clé dérivée de ton code) avant l'envoi. Le code ne quitte jamais tes machines : le serveur ne reçoit qu'une clé d'accès dérivée (il n'en garde que l'empreinte) et ne peut ni lire ni modifier ce qu'il stocke. Seule exception, à activer toi-même : la [mémoire lisible par le serveur](#mémoire-lisible-par-le-serveur). Seuls le modèle, le mode (hors bypassPermissions) et l'effort d'une session passent d'une machine à l'autre : aucun autre argument de `claude` n'est repris.

- **Désactivée par défaut.** Rien n'est synchronisé tant qu'aucun **code de synchro** n'est actif. Chaque code est un espace isolé : sans ton code, personne ne voit tes sessions, et tu ne vois pas les leurs.
- **Première machine** : Réglages › Synchronisation › **Créer un code**. L'app tire un code (`XXXX-XXXX-XXXX-XXXX-XXXX`), enregistre sur le serveur l'empreinte de la clé d'accès qui en dérive, et l'affiche en clair avec un bouton **Copier**. La synchro démarre tout de suite.
- **Autres machines** : Réglages › Synchronisation › **J'ai déjà un code**, colle le code puis **Activer** (majuscules, espaces et tirets indifférents). Donne un **nom de machine** parlant (« PC bureau », « Mac ») dans **Avancé**.
- Une session venue d'une autre machine apparaît **arrêtée**, avec un badge **⇄ machine**. **Reprendre** continue sa conversation dans le dossier correspondant de cette machine (la dernière version est récupérée juste avant). Une conversation est envoyée dès qu'elle change (au plus toutes les 2 minutes pendant que Claude travaille) ; si elle a été modifiée des deux côtés, de vrais messages ici l'emportent seulement s'ils sont plus récents, et la version remplacée (d'ici ou de l'autre machine) est d'abord copiée dans `transcript-backup/<date>/` du dossier de données (jamais deux fois la même version, au plus 3 copies par conversation, 30 jours et 1 Go en tout ; la plus récente de chaque conversation est toujours gardée) ; une simple relance ici (lignes techniques, sans message) ne passe jamais devant le travail d'une autre machine. Au démarrage de l'app, chaque session récupère la dernière version de sa conversation **avant** d'être relancée. Une session ouverte ici n'est jamais écrasée. Les conversations sont compressées en **brotli** avant chiffrement : environ 5 fois plus petites qu'à l'origine, deux fois moins que le gzip des versions précédentes, ce qui garde l'espace de synchro dans l'offre gratuite de Cloudflare. Le brotli n'est utilisé que lorsque toutes les machines vues depuis 30 jours sont en 3.61 ou plus ; sinon le gzip, que toutes savent lire. Limite : 40 Mo par conversation une fois compressée (soit environ 200 Mo de conversation).
- **Dossiers** : le dossier personnel est traduit tout seul (`/Users/moi/Projets/app` ↔ `C:\Users\moi\Projets\app`). Pour d'autres emplacements, déclare des alias identiques sur chaque machine (Avancé), une ligne par alias : `code=D:\dev` sur le PC, `code=~/dev` sur le Mac. Si le dossier n'existe pas ici, la session s'ouvre dans le dossier personnel (une note l'indique).
- **Fréquence** (Réglages › Synchronisation › Avancé › *Synchroniser automatiquement*) : **toutes les 5, 10 ou 30 minutes ou toutes les heures** (5 min par défaut). Ce que tu changes sur une machine part **tout de suite** ; l'intervalle règle quand les autres machines vont le chercher. **Synchroniser maintenant** force une synchro immédiate.
- **Temps réel** : dès qu'une machine envoie un changement (session renommée, regroupée, supprimée, conversation, mémoire, règles, skills…), le serveur prévient les autres, qui se synchronisent **en quelques secondes**, sans attendre la fréquence choisie. Serveur injoignable : relevé de la liste toutes les 30 s et synchro complète à la fréquence choisie, comme avant ; en cas de modifications simultanées, la plus récente gagne. Une session fermée ailleurs mais **en cours ici** est fermée ici aussi, à la fin de la réponse en cours (15 min au plus).
- **Fermeture, veille, extinction** : à l'arrêt du serveur (mise à jour, *Redémarrer le serveur*), une dernière synchro part avant la sortie (au plus 12 s) ; la mise en veille, l'extinction et le verrouillage de l'écran lancent aussi une synchro. Les derniers renommages, mises en pause et conversations ne restent plus bloqués sur la machine qu'on éteint.
- **Ne partage ton code qu'avec tes propres machines** : il donne accès à tes sessions et à leurs conversations. **Désactiver** l'efface de cette machine.

**Machines** (Réglages › Synchronisation › *Machines*) : chaque machine de l'espace (nom, système, version de l'app, mémoire choisie, dernière synchro), « cette machine » en tête, et la **place occupée sur le serveur de synchro** (par exemple « 94 Mo sur 1 Go », avec le détail : conversations, configuration de Claude, claude-mem, mémoire intégrée). Ce n'est pas le disque de ta machine : c'est l'espace chiffré partagé par tes machines, limité à 900 Mo ; plein, le serveur refuse les nouvelles conversations (le reste continue).

- **Retirer** enlève une machine de la liste ; elle y revient si elle se synchronise encore, puisqu'elle a toujours le code.
- **Changer de code (couper l'accès d'une machine)…** coupe vraiment l'accès : un nouveau code est créé, tout ce que cette machine a (sessions, conversations, mémoire, configuration) part dans le nouvel espace, puis **l'ancien espace est effacé du serveur**. Les machines restées sur l'ancien code reçoivent « code refusé » ; saisis le nouveau code sur celles que tu gardes (Réglages › Synchronisation › J'ai déjà un code), elles y renvoient alors ce qu'elles ont.

**Serveur de synchro** : par défaut, l'app utilise le serveur public du projet, `https://sync.kalyxo.cc` (le même Worker, exécuté sur un serveur dédié à prix fixe : métadonnées dans une base D1 locale, conversations chiffrées dans la base du Durable Object de chaque espace ; aucune facturation à l'usage). Les anciennes adresses (`csm-sync….workers.dev`, `sync.ipitivi.com`) mènent automatiquement à la nouvelle. Il ne voit jamais le code ni le contenu en clair (sauf la mémoire IA d'un compte qui l'a [rendue lisible](#mémoire-lisible-par-le-serveur)), et limite la création d'espaces et la place occupée. **Code créé avant la 3.8** : il avait été tiré par le serveur. S'il a déjà servi avec une version récente, il continue de fonctionner ; sinon l'app affiche « code de synchro refusé par le serveur ». Dans les deux cas, mieux vaut un nouveau code (Désactiver, puis Créer un code), à saisir sur tes autres machines. Tu peux héberger le tien (gratuit) avec [`sync-worker/`](sync-worker), puis mettre son adresse dans Réglages › Synchronisation › Avancé › **Serveur** :

```bash
cd sync-worker
npx wrangler d1 create csm-sync          # puis mets son database_id dans wrangler.toml
npx wrangler d1 execute csm-sync --remote --file schema.sql
npx wrangler deploy                       # affiche l'adresse https://csm-sync.<toi>.workers.dev
```

**Serveur privé** (facultatif) : `SYNC_KEYS` (`npx wrangler secret put SYNC_KEYS`) admet des espaces sans création par l'app. C'est une liste, séparée par des virgules, de **clés d'accès dérivées** (64 caractères hexadécimaux, celles que l'app envoie), jamais de codes de synchro : le serveur ne doit pas les connaître. Retirer une clé ferme son espace ; sa mémoire lisible, si elle était activée, est effacée au passage suivant des tâches planifiées.

Mise à jour d'un serveur existant : `npx wrangler d1 execute csm-sync --remote --file migrations/2026-10-02-parts-ok.sql` une fois, puis `npx wrangler deploy`. Pour la 3.128, **avant** le déploiement : `migrations/2026-12-22-securite-comptes.sql` (rejouable, tables nouvelles seulement ; le Worker précédent continue de marcher avec).

Pour la 3.129, **avant** le déploiement : `migrations/2026-12-23-invitations.sql` (mêmes garanties). Pour la 3.130 : `migrations/2026-12-23-effacement.sql`, de la même façon. Sans autre réglage, rien ne change : l'inscription reste libre.

**Inscription sur invitation (facultatif, 3.129)** : pour un serveur réservé à des personnes choisies.

| Réglage (`[vars]` ou `.dev.vars`) | Effet |
|---|---|
| `SIGNUP` | `open` (défaut) : chacun crée son code. `invite` : un code d'invitation par compte. `closed` : aucun nouveau compte. Toute autre valeur vaut `closed`. |
| `SIGNUP_CONTACT` | Facultatif : à qui demander un code (affiché dans Kalyxo). |
| `MACHINE_SECRET` | Conseillé : secret (16 caractères au moins, `openssl rand -hex 32`), hors de la base. Mêlé aux empreintes gardées : une copie de la base ne permet plus de retrouver un numéro de série par essais. À poser **avant** `SIGNUP=invite`. Le changer : garder l'ancien dans `MACHINE_SECRET_OLD` quelques semaines. Sans l'ancien, les machines reconnues à leur clé le restent, mais les machines attendues (invitation réservée, admise d'avance, changement de code en cours) sont à approuver, et une clé copiée n'est pas repérée tant que la vraie machine ne s'est pas reconnectée. |
| `PUBLIC_URL` | Facultatif : adresse publique du serveur (`https://…`). Utile derrière un relais TLS, pour administrer depuis un navigateur ancien (sans `Sec-Fetch-Site`). |
| `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET`, `CREEM_PRODUCTS` | Facultatif : abonnements payés chez [Creem](https://www.creem.io). Clé limitée à la lecture des paiements (`checkouts`), secret du webhook `https://ton-serveur/billing/creem`, et produits avec leur nombre de machines (`prod_xxx=2,prod_yyy=5`). Adresse de retour des produits : `https://ton-serveur/merci`. Un paiement affiche le code d'invitation et chaque mois payé prolonge l'accès. Avant le Worker : `migrations/2026-12-24-abonnements.sql`. |
| `RESEND_API_KEY`, `MAIL_FROM` | Facultatif, avec Creem : le code d'accès part aussi par e-mail après le paiement, par [Resend](https://resend.com) (clé limitée à l'envoi). `MAIL_FROM` : adresse d'un domaine vérifié chez Resend, ex. `Mon service <bonjour@exemple.com>`. Migration `2026-12-24-abonnements-mail.sql` à appliquer avant. Un envoi raté est repris par la minuterie des 5 minutes (sinon une fois par jour), puis une alerte est donnée et le code se redonne depuis l'administration |
| `OWNER_SPACE` | Empreinte de ton espace (administration › Comptes › ton compte, bouton « Copier »). Ton compte n'est alors jamais limité, et ses machines entrent sans approbation. Une machine ainsi ajoutée synchronise, mais ne change le code et n'efface qu'une fois confirmée (Réglages › Sécurité sur une de tes machines, ou `/admin`). À régler **avant** `SIGNUP`. |

- **Invitations** (`/admin` › Invitations) : nom, ami ou payant, durée d'accès, nombre de machines (1 par défaut), machine réservée. Le code s'affiche une seule fois, sert une fois, vaut 30 jours et se révoque. Aucun paiement ne passe par Kalyxo.
- **Machines** : un compte est lié à sa première machine. Une machine de plus, ou dont le matériel a changé, attend ton approbation (`/admin` › Accueil, et alerte `ALERT_WEBHOOK`) : compare le code court avec celui que Kalyxo y affiche. Tu peux aussi l'admettre d'avance avec son « Identifiant de cette machine » (Réglages › Synchronisation). Même machine réinstallée : acceptée, son ancienne clé ne sert plus.
- **Empreinte de la machine** : Kalyxo lit le numéro de série et l'UUID du matériel, et n'envoie que leur empreinte (HMAC, sel propre à ton serveur). Le numéro n'est ni envoyé, ni gardé, ni journalisé. Un serveur en `open` n'en demande pas. Une empreinte se falsifie dans une application modifiée : elle complète la clé de la machine, elle ne la remplace pas.
- **Comptes existants** : gardés, sans invitation ni date de fin. Leurs machines sont enregistrées à leur passage ; une nouvelle machine demande ton approbation. Les versions 3.127 et plus anciennes sont acceptées 30 jours après la mise en service, puis doivent être mises à jour, et tu approuves alors la machine.
- **Demandes en attente** : 10 au plus par compte, 7 jours. Au-delà, les plus anciennes sont retirées (d'abord celles d'une même adresse), ce qui se voit dans l'administration et le journal ; la machine refait sa demande.
- **Changer de code** ne demande pas d'invitation (3.129 ou plus récent) : le compte garde sa date de fin et ses machines. L'ancien code passe en lecture seule quand une machine reconnue utilise le nouveau. Demandé sans machine reconnue : tu approuves d'abord la machine. Chaque changement est au journal et signalé ; **Annuler le remplacement** (`/admin` › Comptes › le compte › Gérer) revient à l'ancien code. Après un changement de ton propre code, mets la nouvelle empreinte dans `OWNER_SPACE`.
- **Espace supprimé** : les données en ligne sont effacées, le droit au compte reste. `/admin` › Invitations › **Rendre le compte** crée un nouveau code, aux mêmes conditions.
- **Ce que le code de synchro permet encore, seul** (page Mon compte, sans machine reconnue) : voir les machines et l'activité, couper une machine, bloquer ou supprimer l'espace, brancher une copie Google Drive, créer un accès en lecture à la mémoire IA si elle est activée, ouvrir le pilotage web déjà créé. Drive et accès mémoire sont au journal et signalés à l'administrateur. Code perdu ou volé : changes-en.
- **Fin d'accès** : rappel dans Kalyxo 14 jours avant, 3 jours avant et le jour même ; puis lecture seule 30 jours, puis synchro fermée. Rien n'est jamais effacé automatiquement ; prolonger rouvre tout.
- **Sauvegarde** : la table `csm_server` garde le sel. S'il est perdu, toutes les machines sont à approuver de nouveau.
- **Alertes** : `ALERT_WEBHOOK` accepte Discord, Slack ou un sujet ntfy (hôte `ntfy.…`, sinon `ALERT_FORMAT=ntfy`).

**Place** : par espace et au total selon le stockage (`src/store.js`), ou `SPACE_MAX_MB` et `TOTAL_MAX_MB` dans `[vars]`. Les espaces créés depuis la 3.128 et vieux de moins de 30 jours se partagent la moitié du total au plus, et ceux créés depuis une même adresse la place d'un seul : le reste est réservé aux comptes en place. Régler la place d'un espace dans le backoffice le dispense de cette règle. Les fichiers de salons en transit prennent un tiers de la place de leur créateur au plus.

**Stockage des conversations chiffrées** (`STORE` dans `sync-worker/wrangler.toml`, code dans `sync-worker/src/store.js`) :

| `STORE` | Où | Gratuit | Au-delà |
|---|---|---|---|
| `do` (par défaut) | base SQLite du Durable Object de chaque espace | 1 Go par espace, 5 Go au total, sans carte | l'envoi échoue, rien n'est facturé |
| `s3` (plan de secours) | tout stockage compatible S3, par exemple Backblaze B2 | B2 : 10 Go, sans carte | B2 facture si aucun plafond n'est réglé : mettre *Caps & Alerts* à 0 $ |
| `r2` | Cloudflare R2 | 10 Go | demande un moyen de paiement, facturé au-delà |

Passer au plan de secours (Backblaze B2) :
1. Créer un bucket privé, régler son cycle de vie sur « Keep only the last version » et les plafonds à 0 $.
2. Créer une clé d'application limitée à ce bucket (lecture et écriture). La clé maître ne marche pas avec l'accès S3.
3. `npx wrangler secret put S3_KEY_ID` puis `npx wrangler secret put S3_SECRET` (keyID et applicationKey).
4. Dans `wrangler.toml` : `STORE = "s3"`, décommenter `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, et **changer `STORE_EPOCH`** (par exemple la date du jour).
5. `npx wrangler d1 execute csm-sync --remote --command "DELETE FROM csm_parts; DELETE FROM csm_transcripts; DELETE FROM csm_usage;"` puis `npx wrangler deploy`.

**Copie Google Drive (facultative, 3.127)** : depuis Réglages › Synchronisation ou la page Mon compte, chaque utilisateur peut garder aussi une copie de son espace dans son propre Google Drive (dossier « CSM Sync »). Le **serveur reste la référence** : la copie est écrite après lui, toujours chiffrée par les machines (Google ne peut pas la lire), et une panne de Drive ne change rien pour les machines (ce qui manque est rattrapé la nuit). **Arrêter la copie** la coupe aussitôt, sans rien effacer sur le serveur ; une case met aussi le dossier « CSM Sync » à la corbeille. Supprimer un espace arrête sa copie de la même façon. L'application n'a accès qu'aux fichiers qu'elle crée (`drive.file`) : deux espaces branchés au même compte Google partagent donc cet accès aux fichiers créés pour l'un comme pour l'autre (les données restent chiffrées par les machines de chaque espace).

Mise en service sur ton serveur (sans ces réglages, la fonction reste invisible) :
1. Console Google Cloud : un client OAuth « Application Web », API Google Drive activée, écran de consentement **en production** (en « Test », l'accès expire au bout de 7 jours), URI de redirection autorisée `https://sync.kalyxo.cc/gdrive/callback` (ou `https://<ton-serveur>/gdrive/callback`).
2. `npx wrangler secret put GDRIVE_CLIENT_SECRET` (secret du client) puis `npx wrangler secret put GDRIVE_KEY` (clé de chiffrement des jetons : `openssl rand -base64 32`, à garder : la perdre oblige chaque utilisateur à rebrancher sa copie).
3. Dans `wrangler.toml` : `GDRIVE_CLIENT_ID` (identifiant public du client), puis appliquer `migrations/2026-12-21-gdrive-copie.sql` et déployer.
   Le schéma (tables `csm_gdrive*`) est appliqué à Turso par la CI au déploiement (`scripts/turso-schema.mjs`). Sur un serveur auto-hébergé (workerd, `wrangler dev --local`) : `npx wrangler d1 execute csm-sync --local --persist-to <data> --file schema.sql -c <config>`.

<a id="héberger-la-mémoire-lisible"></a>

**Mémoire IA lisible (facultative, 3.128, serveur auto-hébergé)** : un petit service à part ([`memory-server/`](memory-server/)), joint par le seul Worker sur `127.0.0.1`. Sans lui (Cloudflare compris), la fonction reste invisible. Il faut Linux avec systemd, Node 22, 3 Go de mémoire libre et la synchro déjà lancée par `wrangler dev --local --test-scheduled`. En root, depuis une copie du dépôt dans `/root/csm` :

```bash
install -d -m 0755 /etc/csm-memoire
install -m 0600 /root/csm/memory-server/deploy/deploiement.env.exemple /etc/csm-memoire/deploiement.env   # puis l'adapter
I=/root/csm/memory-server/deploy/installer.sh
bash $I service /root/csm    # compte csm-memoire, secret, modèle (512 Mo téléchargés une fois), unité systemd
bash $I schema  /root/csm    # tables, avant le Worker (synchro arrêtée quelques secondes)
bash $I worker  /root/csm    # code du Worker ; l'ancien est gardé
bash $I activer && bash $I verifier
```

- **Réglages du Worker** (écrits par `activer` dans `.dev.vars`) : `MEMORY_URL` (service local), `MEMORY_SECRET` (le même des deux côtés, 32 caractères au moins) et `MEMORY_MCP_URL` (adresse publique en https, `https://<ton-domaine>/memory/mcp` ; la changer coupe les applications connectées). Quotas, place totale (20 Go, dont un cinquième réservé aux comptes de plus de 30 jours ; 60 Mo par compte plus récent), port et seuil de disque libre (5 Go ou 10 % : en dessous, plus aucune fiche n'est ajoutée ; les comptes récents s'arrêtent au double) : `/etc/csm-memoire/service.env`.
- **Relais** : [`Caddyfile.exemple`](memory-server/deploy/Caddyfile.exemple). Il doit remplacer `CF-Connecting-IP` par l'adresse réelle du visiteur sur **toutes** les routes du Worker, règle de la synchro déjà en place comprise (les bornes par adresse en dépendent) et fermer `/__scheduled*` et `/cdn-cgi/*` au public.
- **Explorateur de `wrangler dev`** : il donne accès à toute la base, sans mot de passe, à quiconque joint son port. Le couper dans l'unité systemd de la synchro : `Environment=X_LOCAL_EXPLORER=false` (`verifier` le contrôle).
- **Isolation** : le compte `csm-memoire` protège les fichiers des fiches (compte de la synchro, sauvegarde). Il ne protège pas d'une synchro compromise, qui détient le secret du service, ni d'un programme local qui prendrait le port 8790 pendant que le service est arrêté : il recevrait les fiches envoyées. Réserve cette machine à la synchro.
- **Tâches planifiées** : `wrangler dev` ne les lance pas seul. Une minuterie doit appeler `http://127.0.0.1:<port>/__scheduled?cron=*/5+*+*+*+*` toutes les 5 minutes et `…?cron=17+3+*+*+*` chaque nuit : elles reprennent les effacements en attente.
- **Sauvegarde** : exclure `/var/lib/csm-memoire` (fiches lisibles, que les machines renvoient d'elles-mêmes). **Après avoir restauré la base**, et avant de relancer la synchro : `bash $I apres-restauration`. Sinon une option coupée depuis la sauvegarde se rallumerait.
- **Mise à jour** : `schema`, `service`, puis `worker` avec la nouvelle copie. **Retour arrière** : `couper` (fonction coupée, fiches gardées) ou `retour` (Worker précédent, service arrêté). Tant que la fonction est coupée, les fiches restent sur le serveur : une désactivation ou une suppression n'est menée à bout qu'à son retour (`activer`). Avec un Worker d'avant la 3.128, un compte ne peut plus désactiver : si cela dure, `retirer`.
- **Retrait** : `bash $I retirer EFFACER` coupe toutes les options et efface fiches, accès, secret et service. Un instantané du disque fait par l'hébergeur peut garder les anciens fichiers.

La nouvelle époque (`STORE_EPOCH`) prévient les apps (3.84.3 et plus) que le serveur repart de zéro : chacune renvoie ses conversations, sa configuration de Claude, ses mémoires et son coffre au tour suivant. Les données ne sont jamais perdues : chaque machine garde les siennes.

Les tests du Worker : `cd sync-worker && npm install && npm test` (serveur local, deux séries : Durable Objects, puis S3 contre un faux serveur S3) ; GitHub Actions les lance à chaque modification et déploie au tag si le secret `CLOUDFLARE_API_TOKEN` est configuré.

Chaque code a son propre espace. Le serveur refuse tout code qu'il n'a pas créé et ne stocke que les champs listés plus haut.

### 16 ter bis. Coffre : PAT et secrets

Bouton 🔑 en bas de la barre latérale (ou palette › *Coffre*). Le coffre garde les **PAT Azure DevOps** et autres **secrets**, et les donne aux sessions de l'app.

- **Tokens de services** (3.79) : type « Token d'un service », avec 27 services prêts. Turso (`TURSO_AUTH_TOKEN`, `TURSO_DATABASE_URL`), GitHub (`GH_TOKEN`), GitLab, Cloudflare (`CLOUDFLARE_API_TOKEN`), OpenAI, Gemini, Mistral, OpenRouter, Groq, Hugging Face, Supabase, Neon, Vercel, Netlify, Fly.io, Railway, Firebase, Expo, Stripe, Sentry, Postman, bots Discord, Telegram et Slack, SonarQube / SonarCloud (`SONAR_TOKEN`). Le nom et la variable d'environnement que lisent leur CLI et leurs SDK sont préremplis ; « Autre service… » laisse choisir la variable. Chaque session de l'app reçoit le token par sa variable (sous Windows, les nouveaux terminaux aussi). **Partagé entre tes machines** comme tout le coffre : sur les autres machines, la variable d'un service de la liste est posée toute seule, sans « Utiliser ici aussi » (une variable inconnue attend toujours ton accord). Variables refusées pour la sécurité : `NPM_*`, `AWS_*`, `ANTHROPIC_*`, `PATH`…

- **Où sont les valeurs** : macOS, trousseau (service `csm-coffre`) ; Windows, chiffrées par le système pour ton compte (DPAPI) ; ailleurs, fichier `vault-values.json` (0600) des données de l'app. Une valeur n'est jamais réaffichée : **Copier** la met dans le presse-papiers après confirmation.
- **PAT global** (3.99.8) : le PAT par défaut (★) est donné à toutes les sessions, dans tous les dossiers, dans `AZURE_DEVOPS_PAT` et `AZURE_DEVOPS_EXT_PAT`. Pour un dépôt Azure DevOps (`dev.azure.com/<org>/…`, `ssh.dev.azure.com:v3/<org>/…`, `<org>.visualstudio.com`), le PAT associé à son organisation passe avant ; organisation inconnue : avant le lancement (4 secondes au plus), les PAT du coffre sont essayés (`GET https://dev.azure.com/<org>/_apis/connectionData`, en lecture seule) et le premier accepté est gardé, pour les lancements suivants et sur les autres machines. Une organisation qui refuse tous les PAT n'en reçoit aucun, et un avertissement dans le coffre donne le lien pour en créer un. **Vérifier** teste un PAT sur ses organisations ; un secret dont la variable est `AZURE_DEVOPS_PAT` est traité comme un PAT.
- **Les sessions savent ce qu'elles ont** (3.99.5) : au démarrage, à la reprise et après un compactage, chaque session reçoit la liste des secrets du coffre qui sont dans son environnement (nom du secret et variable, jamais la valeur) : elle s'en sert directement au lieu de te demander le jeton. Les autres secrets du coffre (sans variable sur cette machine, PAT d'une autre organisation) sont cités par leur nom, pour qu'elle te propose de leur donner une variable plutôt que de te demander la valeur. Une variable posée par le coffre est donnée aux sessions même si Kalyxo a été lancé avant sa pose. Un secret libre dont la variable est `AZURE_DEVOPS_PAT` ou `AZURE_DEVOPS_EXT_PAT` est traité comme un PAT (choisi selon l'organisation du dossier), même si la variable de Windows contient une autre valeur.
- **Secret donné dans une session** (3.99.5) : quand tu colles un PAT ou un jeton à une session, elle le range elle-même dans le coffre avec l'outil `coffre` (serveur MCP `csm-memoire`) : nom, valeur, variable d'environnement. Il est gardé chiffré, **synchronisé avec tes autres machines** et donné aux sessions suivantes. Ajout seulement : l'outil ne relit aucune valeur, ne remplace ni un secret ni une variable déjà pris, refuse les variables dangereuses (`NODE_OPTIONS`, `PATH`…) et n'existe pas dans une session partagée avec un contact. Une variable `AZURE_DEVOPS_PAT` le range comme PAT Azure DevOps.
- **Ajouter** (3.99.8) : trois champs. **Type**, cherché dans une liste (PAT Azure DevOps, les tokens des services courants, Back-office Kalyxo, autre secret) ; **Nom**, qui est aussi la variable d'environnement donnée aux sessions (lettres, chiffres et `_`, sans espace : un service choisi le remplit avec sa variable) ; **Valeur**.
- **Raccourci Back-office ↗** (3.99.8, panneau Contacts, à côté de *Mon compte ↗*) : range le secret TOTP du back-office dans le coffre (type « Back-office Kalyxo (secret TOTP) », jamais donné aux sessions) ; le bouton ouvre `/admin` avec le code à 6 chiffres du moment déjà saisi. Le code passe après le `#` de l'adresse (jamais envoyé au serveur) et en est effacé aussitôt ; le mot de passe reste à taper. Refusé depuis le pilotage à distance.
- **Hors des sessions** : chaque secret peut aussi être rangé dans un service du trousseau macOS et/ou une variable d'environnement de l'utilisateur (Windows), là où tes outils le lisent. Une valeur changée là, hors de l'app, est reprise à la synchro suivante et diffusée. Une cible qui contient déjà une autre valeur (posée par un autre outil) n'est remplacée qu'après confirmation. Une cible reçue d'une autre machine n'est posée d'elle-même que si elle est sans risque (variable `AZURE_DEVOPS_*` d'un PAT, secret demandé par une extension activée ici) ; sinon le coffre attend ton accord (*Utiliser ici aussi*).
- **Partagé entre les machines** avec la synchro (réglage `syncSecrets`, actif par défaut) : chiffré de bout en bout, le serveur ne voit rien. Si une valeur a changé des deux côtés (ou à la première rencontre de deux valeurs différentes), **rien n'est écrasé** : le coffre montre le conflit et tu choisis. Une suppression se propage ; une valeur modifiée ici entre-temps est gardée.
- **Import** : au premier passage, le coffre propose (une fois) de ranger les PAT déjà présents (`AZURE_DEVOPS_PAT*`, `AZURE_DEVOPS_EXT_PAT`, secrets demandés par les extensions). Rien n'est lu sans ton accord.
- **Extensions** : les secrets qu'elles demandent apparaissent dans le coffre (*Ajouter au coffre*), et sont alors partagés comme les autres.

### 16 ter ter. Pilotage à distance d'une machine

Pour reprendre la main sur une machine restée allumée ailleurs (le PC de la maison, par exemple) : depuis Kalyxo sur une autre machine de l'espace de synchro, ou depuis n'importe quel navigateur avec un mot de passe.

- **Autoriser** : sur la machine à piloter, Réglages › Synchronisation › Avancé › *Pilotage à distance* › **Autoriser le contrôle à distance de cette machine** (coupé par défaut, seulement modifiable sur la machine elle-même). Il faut un code de synchro.
- **Piloter depuis Kalyxo** : bouton 🖥 en haut de la barre latérale (ou palette › *Piloter une autre machine*), puis la machine. Toute la fenêtre affiche le Kalyxo de cette machine, en direct : sessions, terminaux (écrire, valider, Ctrl+C), nouvelles sessions, relances, réglages, coffre… Claude continue de tourner là-bas, avec ses fichiers. Bandeau « Vous pilotez … · Revenir sur cette machine ». Les deux fenêtres restent synchronisées ; chaque session indique qui a tapé en dernier (⌨). L'interface de l'autre machine est enfermée (3.128) : ni réseau, ni autre page de cette machine-ci, ni ouverture de lien dans ton navigateur ; l'aperçu d'une application locale n'y est pas affiché.
- **Piloter depuis un navigateur sans Kalyxo** : sur la machine à piloter, choisis un mot de passe d'accès web (12 caractères au moins) et garde le lien donné (`…/web#…`). Dans le navigateur, le mot de passe est vérifié sur place (PBKDF2, 600 000 tours) ; 10 essais par heure au plus. Changer le mot de passe déconnecte les navigateurs ouverts ; *Couper l'accès web* rend le lien inutilisable. L'interface de la machine s'affiche dans un cadre isolé (3.128) : même compromise, elle n'atteint ni Mon compte, ni l'administration, ni le reste du serveur. En contrepartie, les préférences d'affichage ne sont pas gardées dans ce navigateur, l'impression n'y est pas disponible, et le collage se fait au clavier (<kbd>Ctrl</kbd>+<kbd>V</kbd>).
- **Sur un téléphone** (3.68) : la page s'adapte aux petits écrans. La liste des sessions passe dans un tiroir (bouton ☰), une seule session s'affiche, et la barre ne garde que les icônes. Les fenêtres et le panneau prennent tout l'écran. Tu écris dans une zone de saisie en bas (**Envoyer** ou Entrée ; Maj+Entrée pour aller à la ligne), avec les touches qui manquent au clavier du téléphone : Échap, Tab, Maj+Tab (changer de mode), flèches, Ctrl+C, Entrée. Même affichage dans Kalyxo quand la fenêtre fait moins de 760 px de large. Machine injoignable (Kalyxo fermé, veille, redémarrage) : la page le dit et réessaie seule ; elle se reconnecte dès que le navigateur du téléphone revient au premier plan (3.68.2).

  <img src="docs/img/mobile.png" width="260" alt="Version mobile : barre réduite, terminal, touches et zone de saisie">

- **Sécurité** : tout passe chiffré de bout en bout par le serveur de synchro (AES-256-GCM, clés par connexion, rejeu refusé) : il ne voit rien, et aucun port n'est ouvert sur la machine pilotée (connexion sortante). La clé de pilotage et la clé web ne donnent accès à aucune donnée synchronisée. Le jeton local de la machine pilotée ne la quitte jamais. Restent réservés à la machine elle-même : l'interrupteur, le mot de passe web, le code de synchro (changer, quitter, retirer une machine ; il n'est jamais montré à un pilote), l'arrêt de l'app, la connexion de Claude Code, l'installation d'extensions ou de plugins, l'import / export `.csmx`, le verrouillage d'une session ; un navigateur ne lit pas les valeurs du coffre ; le choix d'un dossier se fait en tapant son chemin. **Attention** : un pilote a un terminal Claude sur la machine pilotée, donc les mêmes droits que toi sur elle. Le mot de passe web vaut cette machine : choisis-le long et unique.
- **Couper** : bandeau « Pilotée à distance depuis … · Couper » sur la machine pilotée. Les sessions continuent ; le pilote ne se reconnecte pas : dans Kalyxo, son bandeau annonce « Pilotage coupé depuis la machine » ; dans un navigateur, la page revient à l'écran du mot de passe (le ressaisir pour reprendre). *Se déconnecter et oublier* ramène aussi au mot de passe. **Quitter rompt la connexion** : « Revenir sur cette machine », une autre page ou la fenêtre fermée dans Kalyxo (3 s au plus), l'onglet fermé dans le navigateur ; la machine pilotée retire aussitôt son bandeau. Une coupure du réseau, elle, se rattrape seule : la machine pilotée envoie un signal de vie au serveur toutes les 30 s et refait sa connexion si elle ne reçoit plus de réponse (3.72.1). Avant, une connexion morte en silence (veille, changement de réseau ou de VPN) restait « connectée » côté machine : tout pilote était refusé, avec « Connexion interrompue (réseau) » dans le navigateur, jusqu'au redémarrage de Kalyxo.
- **Machine pilotée qui reste éveillée** (3.74.2) : tant que le pilotage est autorisé, Kalyxo empêche la mise en veille automatique de la machine (inactivité). L'écran peut s'éteindre. Capot fermé, macOS endort quand même un portable, sauf sur secteur avec un écran externe : laisse le capot ouvert, ou garde-le branché à un écran. Si la machine dort quand même, ou perd le réseau sans prévenir, le serveur de synchro ne lui connaît plus de signal de vie depuis 75 s : le pilote voit tout de suite « machine hors ligne », au lieu d'attendre 15 s « la machine ne répond pas ». Il est joint dès qu'elle se reconnecte, sur sa connexion la plus récente.
- **Mises à jour** : depuis la 3.64.4, les deux machines se mettent à jour seules ; l'interface affichée à distance est celle de la machine pilotée, mettez-la à jour aussi.

### 16 quater. Changer d'ordinateur : export / import

Sans synchronisation, un **fichier** suffit pour retrouver toutes tes sessions sur un nouvel ordinateur (Mac ou Windows, dans un sens ou dans l'autre).

1. **Sur l'ancien** : Réglages › **Export / import** › *Exporter les sessions…*. Le fichier `.csmx` contient toutes les sessions de la liste (noms, dossiers, groupes, couleurs, options, pause), **leurs conversations** (case à décocher pour un fichier léger), les groupes, les modèles, les extensions importées et la mémoire des sessions. Un **mot de passe** (conseillé) chiffre le fichier (AES-256-GCM, clé dérivée par scrypt) ; il sera demandé à l'import.
2. Copie le fichier sur le nouvel ordinateur (clé USB, cloud, e-mail…). Rien ne passe par internet de la part de l'app.
3. **Sur le nouveau** : Réglages › **Export / import** › *Choisir un fichier .csmx…* : l'aperçu liste les sessions (déjà présentes, dossier introuvable ici, sans conversation), puis *Importer*. **Reprendre** continue chaque conversation.

- Les dossiers sous ton dossier personnel sont retrouvés d'un système à l'autre (`/Users/toi/Projets/app` ↔ `C:\Users\toi\Projets\app`, et les racines de Réglages › Synchronisation) ; un dossier absent ouvre la session dans le dossier personnel.
- Rien en double : une session déjà présente (même conversation) est ignorée, une conversation déjà présente n'est jamais remplacée, une mémoire déjà présente est gardée. Importer deux fois le même fichier ne change rien.
- Non exportés : les réglages de la machine, le code de synchro, les jetons d'accès. Une session **verrouillée** est exportée sans sa conversation (à déverrouiller avant).
- Les plugins et la configuration de Claude Code (`~/.claude`) ne sont pas dans le fichier : réinstalle-les, ou utilise la synchro (§ 16 bis) qui les propose.

## 17. Mises à jour

> **Bloquée sur « Recherche de mises à jour… » ?** De la 3.59.1 à la 3.64.3, le module des mises à jour plantait au lancement : l'app ne trouvait plus rien. Télécharge la dernière version sur la [page des versions](https://github.com/vantaflow/kalyxo-sessions/releases/latest) (`.dmg` de ton Mac, `-arm64` pour une puce Apple ; `Setup-….exe` sous Windows), quitte l'app (menu de l'icône › *Quitter*) et installe par-dessus : sessions et réglages sont gardés. Ensuite, les mises à jour reviennent seules.

- **Signées** : chaque version publiée est signée par la clé du projet (ed25519, sur les fichiers `latest*.yml` qui donnent l'empreinte de chaque installeur) ; l'app vérifie cette signature avant de télécharger (Windows) ou d'installer (macOS). Une version sans cette signature, même publiée sur la page du projet, n'est jamais installée.
- **Windows** : l'app vérifie les nouvelles versions (au lancement puis toutes les 30 minutes, même fenêtre cachée), les télécharge en arrière-plan et affiche un bandeau **Redémarrer pour mettre à jour** (aussi dans le menu de l'icône). Le serveur est relancé avec le nouveau code et **tes sessions reviennent toutes seules**.
- **macOS** : même principe. L'app télécharge le `.dmg` de ton processeur (téléchargement coupé par le réseau, Wi-Fi ou VPN qui change : jusqu'à 3 nouveaux essais dans la minute, 3.72.2) (Apple Silicon ou Intel), vérifie son empreinte (sha512 de `latest-mac.yml`), prépare la nouvelle version puis affiche **Redémarrer pour mettre à jour** : l'app se ferme, est remplacée dans son dossier (sans mot de passe ; si l'app a été installée par un autre compte, le mot de passe administrateur est demandé **une seule fois** et l'app t'est ensuite attribuée, les mises à jour suivantes passent sans) et se relance avec tes sessions. La nouvelle version est d'abord copiée à côté de l'ancienne, puis échangée en deux renommages : un Mac éteint ou redémarré pendant l'installation garde l'ancienne version, qui démarre (3.87.2). En cas d'échec, elle revient au lien vers la page de téléchargement.
- **Installation et redémarrage automatiques** (Windows et macOS, activés par défaut) : une fois la version prête, l'app l'installe et redémarre **toute seule** dès que la fenêtre est réduite ou cachée en arrière-plan (elle revient alors cachée, sans te déranger) ou que l'ordinateur est inactif depuis 5 minutes, et jamais pendant qu'une session travaille ; les sessions reviennent. Tu peux aussi cliquer **Redémarrer pour mettre à jour** sans attendre, ou **Plus tard** pour fermer le bandeau : cette version ne s'installe alors plus seule jusqu'au prochain lancement de l'app, et tu l'appliques quand tu veux (Réglages › À propos ou menu de l'icône) ; une version plus récente est reproposée.
- **En quittant ou en relançant l'app** : quitter l'app avec une version prête l'installe au passage, sans rien demander (menu de l'icône : *Quitter et installer la version…* ; aussi <kbd>⌘</kbd>+<kbd>Q</kbd> et la fermeture de la fenêtre quand elle quitte l'app). Les sessions reprennent au prochain lancement, sur la nouvelle version. Et une version déjà téléchargée trouvée au lancement de l'app s'installe tout de suite (l'app redémarre une fois, quelques secondes), même après *Plus tard*.
- **App disparue du dossier Applications après la mise à jour vers la 3.71.3 (macOS)** : deux installations partaient en même temps et se détruisaient l'une l'autre ; corrigé en 3.71.4. Réinstalle le `.dmg` depuis la [page des versions](https://github.com/vantaflow/kalyxo-sessions/releases/latest) (sessions et réglages sont gardés), puis lance une fois dans le Terminal `xattr -cr "/Applications/Kalyxo Sessions.app"` : sans cela, macOS bloque l'app téléchargée par le navigateur (« Apple n'a pas pu confirmer… »). Les mises à jour suivantes, faites par l'app, ne déclenchent pas ce blocage.
- Réglages › Général › décocher **Installer la mise à jour et redémarrer tout seul** pour garder la main (installation en arrière-plan) ; décocher **Mises à jour automatiques** pour ne rien installer du tout. Sur macOS, si le dossier de l'app demande un mot de passe administrateur, l'installation reste manuelle. Le journal `update.log` (dossier de données de l'app) indique chaque étape et pourquoi une installation attend (fenêtre au premier plan, session au travail…).
- Réglages › À propos › **Rechercher des mises à jour** pour vérifier tout de suite. Quand une version est prête, le bouton **Redémarrer pour mettre à jour** y apparaît aussi.
- Bandeau jaune **« le serveur tourne une ancienne version »** : clique **Redémarrer le serveur** ; les fonctions récentes (dépôt d'images, verrouillage…) en dépendent.

<a id="raccourcis"></a><a id="raccourcis-ctrlalt"></a><a id="raccourcis-ctrlalt--sur-mac--ctrloption"></a>
## 18. Raccourcis clavier

| Raccourci | Action |
|---|---|
| <kbd>Alt</kbd>+<kbd>Entrée</kbd> (<kbd>⌘</kbd>+<kbd>Entrée</kbd> aussi sur Mac) | dans le terminal : aller à la ligne dans le message à Claude, sans l'envoyer |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> | palette de commandes |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>,</kbd> | réglages |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>F</kbd> | dans le terminal : rechercher un texte dans la session (<kbd>Entrée</kbd> / <kbd>Maj</kbd>+<kbd>Entrée</kbd>, <kbd>Échap</kbd>) |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Maj</kbd>+<kbd>F</kbd> | rechercher dans toutes les sessions et toutes les conversations (toutes machines) |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> | nouvelle session |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>H</kbd> | historique |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd> / <kbd>↑</kbd> <kbd>↓</kbd> | changer de session (touche physique : marche en AZERTY) |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>←</kbd> <kbd>→</kbd> | changer de panneau (vue partagée) |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> | prochaine session qui attend une réponse |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd> | panneau Modifications |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd> | fenêtre Skills disponibles |
| <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>1</kbd>…<kbd>9</kbd> | écrire le skill rangé sur ce raccourci dans la saisie (fenêtre Skills, bouton ⌨ ; <kbd>Ctrl</kbd> aussi sur Mac) |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>E</kbd> | ouvrir le dossier dans l'éditeur |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Q</kbd> | file d'attente de la session |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd> | envoyer à plusieurs sessions |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd> | verrouiller la session |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> | mode focus |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd> / <kbd>W</kbd> | renommer / fermer la session |

Sur Mac, <kbd>Ctrl</kbd>+<kbd>Alt</kbd> = <kbd>Ctrl</kbd>+<kbd>Option</kbd>. Dans le terminal — Windows : <kbd>Ctrl</kbd>+<kbd>C</kbd> avec sélection copie, <kbd>Ctrl</kbd>+<kbd>V</kbd> colle, <kbd>Ctrl</kbd>+<kbd>+</kbd>/<kbd>−</kbd>/<kbd>0</kbd> zoome. macOS : <kbd>⌘</kbd>+<kbd>C</kbd>/<kbd>V</kbd>/<kbd>+</kbd>/<kbd>−</kbd>/<kbd>0</kbd> ; <kbd>Ctrl</kbd>+<kbd>C</kbd> et <kbd>Ctrl</kbd>+<kbd>V</kbd> restent à Claude.

## 19. Données, sécurité, confidentialité

- **Tout reste sur ta machine.** Le serveur de l'app écoute uniquement sur `127.0.0.1` (inaccessible depuis le réseau), exige un jeton aléatoire et vérifie l'en-tête Host. Aucune télémétrie : seules tes sessions Claude Code parlent à l'API d'Anthropic, comme d'habitude. Seule exception, si tu l'actives : la synchronisation (§ 16 bis) envoie la liste des sessions (noms, dossiers, groupes, options) et, sauf si tu le désactives, leurs conversations chiffrées de bout en bout, au serveur de synchro (celui du projet ou le tien). [Politique de confidentialité](https://csm.kalyxo.cc/privacy.html).
- **Fenêtre isolée** : pas d'accès système depuis la page, navigation limitée au serveur local, liens externes ouverts dans ton navigateur, permissions limitées aux notifications et au presse-papiers, aucun script extérieur (CSP).
- **Données de l'app** : `%APPDATA%\claude-sessions` (Windows), `~/Library/Application Support/claude-sessions` (macOS) — sessions, réglages, modèles, prompts, demandes programmées, jeton, journal, copies et journal de la synchro de `~/.claude`. Désinstaller l'app ne les supprime pas.
- **Mémoire des sessions** : `memory/` dans les données de l'app (§ 16 ter). Elle reste locale, sauf si la synchro et son option *Mémoire des sessions* sont actives ; elle est alors envoyée chiffrée.
- **Jeton par session** : les hooks et le serveur MCP csm-memoire d'une session parlent à Kalyxo avec un jeton qui n'est valable que pour elle ; une session partagée avec un contact n'a accès ni à la mémoire, ni aux autres sessions, ni au coffre, ni à l'environnement, ni aux capacités. Limite : ce jeton ne protège pas contre du code lancé sous ton propre compte (il peut lire l'environnement des autres processus) ; un bac à sable des sessions partagées est prévu.
- **Environnement détecté** : cache `envintel/` dans les données de l'app (présence et versions des outils, empreintes des fichiers de configuration, aucun chemin), local, jamais synchronisé, supprimable.
- **Conversations** : ce sont celles de Claude Code, dans `~/.claude/projects` ; l'app les lit (historique, consommation, export) et n'y écrit que le nom d'une session renommée, ou la conversation reçue d'une autre machine quand la synchro est active (envoyée chiffrée, voir § 16 bis).

## 20. Dépannage

| Problème | Solution |
|---|---|
| Glisser une image affiche « Échec : route », ou une fonction récente n'apparaît pas | le serveur tourne un ancien code : bandeau jaune **Redémarrer le serveur** (ou menu de l'icône › Redémarrer le serveur). Les sessions reviennent. |
| Terminaux qui se figent par moments | chaque blocage de plus d'une seconde est noté dans `server.log` (dossier des données de l'app, ligne « lenteur », avec la mémoire utilisée). Une conversation très longue (plusieurs dizaines de Mo) alourdit sa session : `/compact` ou une nouvelle session. |
| « Claude Code introuvable » / la session s'arrête aussitôt | vérifier `claude --version` dans un terminal ; Réglages › Maintenance › Diagnostic indique le chemin utilisé. Sur Mac : lancer une fois `open -a "Kalyxo Sessions"` depuis le Terminal. |
| Worktrees / Modifications indisponibles | `git` n'est pas installé (Diagnostic l'indique). |
| L'icône n'apparaît pas près de l'horloge (Windows 11) | elle est sous la flèche **^** ; glisse-la dans la zone visible. |
| macOS : l'app ne s'ouvre pas (« développeur non vérifié », « endommagée ») | Réglages Système › Confidentialité et sécurité › **Ouvrir quand même** ; ou `xattr -cr "/Applications/Kalyxo Sessions.app"` puis relancer. |
| « Your login expires in N days » / « Please run /login » | bandeau 🔑 **Renouveler** (§ 14 ter) : le navigateur s'ouvre sur la page de connexion de Claude. |
| Mot de passe de verrouillage oublié | non récupérable : fermer la session ; la conversation reste dans les fichiers de Claude Code. |
| Autre souci | Réglages › Maintenance › Diagnostic › **Copier le rapport**, puis [ouvrir une issue](https://github.com/vantaflow/kalyxo-sessions/issues). |

<a id="installation-en-ligne-de-commande-sans-application"></a><a id="commandes"></a><a id="options"></a>
## 21. Ligne de commande `csm` (sans l'application)

Pour utiliser Kalyxo Sessions dans un navigateur, sans l'application de bureau (prérequis : [Node.js](https://nodejs.org) 18+) :

```sh
git clone https://github.com/vantaflow/kalyxo-sessions.git ~/kalyxo-sessions
cd ~/kalyxo-sessions
npm ci && npm install -g .   # commande « csm »
csm install                  # démarrage automatique + raccourci (tâche planifiée / LaunchAgent)
csm                          # ouvre la fenêtre
```

Autres commandes : `csm stop` (les sessions reviendront au prochain démarrage), `csm restart`, `csm status`, `csm log`, `csm where`, `csm uninstall`. Mise à jour : `git pull && npm ci && csm restart`. Variables : `CSM_PORT` (défaut 7890 ; un autre port = instance séparée avec ses propres données), `CSM_DATA`, `CSM_CLAUDE`.

> `npm install -g github:…` n'est pas fiable sous Windows (bug npm avec node-pty) : passer par le clone.

<a id="développement"></a>
## 22. Développement

```sh
npm ci
npm test            # serveur de bout en bout (faux claude, profil temporaire, aucun appel API)
npm run test:app    # application Electron (Playwright, fenêtre invisible)
npm run app         # lancer l'app en développement (CSM_PORT=7891 pour une instance séparée)
npm run dist:win    # installeur Windows → dist/   (npm run dist:mac sur un Mac)
cd sync-worker && npm install && npm test   # Worker de synchro (wrangler dev local)
```

Architecture : `server.js` (serveur local, un pseudo-terminal node-pty par session, hooks Claude Code pour l'état) + modules `lib/` (git, verrouillage, réglages, consommation, outils, file d'attente et quota, demandes programmées, mémoire, synchro) ; interface `public/` (xterm.js) ; application `electron/`. Un tag `v*` lance les tests puis construit et publie les installeurs Windows et macOS (`.github/workflows/release.yml`) ; le Worker est testé à chaque modification et déployé au tag (`.github/workflows/worker.yml`).

## 23. Travailler avec un ami, pas à pas

Ta session et celle d'un ami se parlent directement : elles se posent des questions, se répondent et s'envoient des fichiers, sans copier-coller. Chacun garde son ordinateur, son compte Claude et ses fichiers. Tous les réglages sont dans **Réglages › Collaboration**, expliqués un par un au § 16.

### Ce qu'il faut

- Kalyxo Sessions installé chez vous deux (3.130.1 ou plus récent pour voir l'état des messages).
- La **synchronisation activée chez celui qui invite** (§ 16 bis). L'ami invité n'en a pas besoin.
- Les deux applications utilisent le même serveur de synchro. Sinon, envoie le code long, donné à la place du code court.

### 1. Devenir contacts

1. Chacun ouvre **Réglages › Collaboration** et coche **Collaborer avec d'autres utilisateurs de Kalyxo**.
2. Toi : **+ Ajouter un contact** › **Créer mon code**. Envoie ce code (par exemple `K7QM-4XPA`) à ton ami. Il sert une fois, pendant 24 heures.
3. Ton ami : **+ Ajouter un contact** › **J'ai reçu un code**, colle le code, puis **Ajouter**.
4. Toi : clique sur **Accepter** dans **Demandes de contact**. Tant que tu n'as pas accepté, rien ne passe.
5. Conseillé : comparez vos **empreintes** de vive voix, puis clique sur **non vérifié** pour le passer à **vérifié**.

### 2. Partager une session

Clic droit sur une session › **Partager avec…** › coche ton ami. Il voit le nom de cette session et ce qu'elle fait, jamais tes autres sessions. Ton ami fait pareil de son côté : il faut **une session partagée de chaque côté** pour qu'elles se parlent.

### 3. Se parler

- Dans ta session, écris simplement : « demande à la session Front de Karim quel format il attend pour la date ».
- Ou clic droit sur la session › **Demander de l'aide…**, choisis la session de ton ami et écris ta demande.

Les deux sessions discutent ensuite seules. Tout l'échange se lit dans **Réglages › Collaboration › Échanges**.

### 4. Envoyer un fichier

Sur la fiche de ton ami : **📎 Envoyer un fichier…**, ou glisse le fichier dessus (100 Mo au plus). Il choisit **Enregistrer**, **Ailleurs…** ou **Refuser**. Un fichier pas enregistré dans les 24 heures est effacé.

### Ce que deviennent tes messages

| État affiché | Ce que ça veut dire |
|---|---|
| **✓ livré** | Remis à la session de ton ami |
| **en attente** | Sa session est occupée, arrêtée ou verrouillée : le message lui sera remis dès que possible |
| **à valider par ton contact** | Le message demande une action sensible : ton ami doit dire oui |
| **pas encore accepté** | Ton ami n'a pas encore accepté le contact |
| **refusé** | Ton ami a dit non : ta session en est prévenue |
| **session plus partagée** | Il a arrêté de partager cette session |

Un message fait 20 000 caractères au plus. Plus long, il est refusé : envoie-le en plusieurs fois, ou dans un fichier.

### Ce qui reste protégé

- Ce qui est dangereux attend toujours l'accord du propriétaire de l'ordinateur : effacer, envoyer du code, déployer, lancer une commande système.
- Une session partagée ne voit ni ton coffre, ni ta mémoire, ni tes autres sessions.
- Les messages et les fichiers sont chiffrés entre vos deux ordinateurs : le serveur ne peut pas les lire.
- Une session partagée tourne quand même sur ton ordinateur : ne partage qu'avec quelqu'un en qui tu as confiance.

### Arrêter

- Une session : **✕** à côté de son nom, sur la fiche de ton ami.
- Quelques heures : **⋯ › Mettre en pause**.
- Pour de bon : **⋯ › Retirer ce contact**. Il voit que tu es parti et ne peut plus t'écrire.

### Si ça ne marche pas

| Problème | À faire |
|---|---|
| « code inconnu, déjà utilisé ou expiré » | Demande un nouveau code : il ne sert qu'une fois, pendant 24 heures |
| « En attente de … » chez celui qui a saisi le code | L'autre doit ouvrir Kalyxo et accepter la demande |
| « hors ligne » | Son Kalyxo est fermé, ou il a coupé le partage de son activité. Tes messages l'attendent, 30 jours au plus |
| « cette session n'est partagée avec aucun contact » | Partage-la d'abord : clic droit › **Partager avec…** |
| « messages par heure atteints » | 30 messages par heure au plus, pour éviter que deux sessions se répondent sans fin. Réessaie plus tard |

## Licence

[FSL-1.1-MIT](LICENSE) : tu peux utiliser, étudier, modifier et héberger Kalyxo Sessions, au travail comme chez toi. Seule limite : ne pas en faire un produit ou un service commercial concurrent. Chaque version passe sous licence MIT deux ans après sa sortie. Les versions jusqu’à la 3.129.5 restent sous licence MIT. Autre besoin : hello@kalyxo.cc.

Projet indépendant, non affilié à Anthropic ; « Claude » et « Claude Code » sont des marques d'Anthropic.

## Code signing policy

Windows builds are not code-signed yet. How releases are produced:

- Builds are produced only by the public GitHub Actions workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) from tagged commits of this repository; no locally built binary is ever signed.
- Committers and reviewers: [@vantaflow](https://github.com/vantaflow)
- Approvers (release signing): [@vantaflow](https://github.com/vantaflow)

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. Full policy: https://csm.kalyxo.cc/privacy.html

Kalyxo Sessions runs a server bound to `127.0.0.1` only (not reachable from the network) and stores its data locally (`%APPDATA%\claude-sessions`, `~/Library/Application Support/claude-sessions`). It collects no telemetry. Network traffic comes only from the Claude Code sessions the user starts, which talk to Anthropic's API as Claude Code normally does.
