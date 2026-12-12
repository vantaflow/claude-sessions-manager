# Chantier — brief (étape 1 : cadrer)

> Méthode de développement intégrée à CSM, qui réunit les **rôles et documents de BMAD**, la **discipline de Superpowers** et les **outils de CSM**. Ce chantier est lui-même mené avec la méthode qu'il construit.

## Le problème

Aujourd'hui, trois approches cohabitent sans se parler :
- `forge` (BMAD en un passage, sans question) produit un plan, mais s'arrête avant le développement et n'écrit rien dans le dépôt ;
- `livrer` / Superpowers enchaîne brainstorming → plan → tests d'abord → vérification → relecture, sans documents produit ni suivi d'avancement ;
- CSM a les outils (sessions, worktrees, mémoire, débat Claude + Mistral, Sonar, panneau git, « Revenir avant », coffre) mais ne propose aucun chemin pour s'en servir dans l'ordre.

Résultat : chaque fonctionnalité repart de zéro sur la façon de travailler, les décisions se perdent dans les conversations, et « fini » n'est pas toujours prouvé.

## Pour qui

- **L'utilisateur de CSM** (développeur seul, plusieurs machines) : décrire un besoin, suivre où on en est, valider aux bons moments seulement.
- **Claude dans une session CSM** : savoir quelle étape faire, quels documents écrire, quels outils de CSM utiliser, et quand s'arrêter pour demander.

## Objectif

Une méthode unique, **« Chantier »**, en six étapes — cadrer, concevoir, découper, réaliser, vérifier, livrer — utilisable dans n'importe quelle session CSM, dont chaque étape :
- a un **rôle** (BMAD), une **discipline** (Superpowers) et des **outils CSM** ;
- produit un **document** dans le dépôt, relisible en revue ;
- se termine par une **preuve** et propose l'étape suivante.

## Périmètre

**Lot 1 (ce chantier)** — la méthode et ses commandes :
- la méthode écrite (un document de référence) ;
- les commandes `/chantier` (démarre ou reprend), `/cadrer`, `/concevoir`, `/decouper`, `/realiser`, `/verifier`, `/livrer` ;
- les 4 rôles fournis (D-6) : concepteur, developpeur, verificateur, mistral (second avis par Vibe) ;
- installés par CSM pour toutes les sessions (comme `/coffre`), sans écraser ce que l'utilisateur a créé ;
- `forge` et `livrer` remplacés : leurs règles utiles passent dans la méthode.

**Lots suivants** (chantiers à part) :
- lot 2 : tableau en colonnes de CSM branché sur `docs/chantiers/` (cartes, preuves) ;
- lot 3 : relecture avant commit et tests du projet depuis le panneau, branchés sur « vérifier » et « livrer ».

## Hors périmètre

- Remplacer Claude Code, ses permissions ou ses skills existants (la méthode s'appuie dessus).
- Un gestionnaire de tickets externe (Jira, Azure Boards) : les stories restent des fichiers Markdown ; l'export viendra plus tard s'il est demandé.
- Tout contenu métier (Wafacash, B3G) dans le dépôt public de CSM.

## Hypothèses (à corriger d'une ligne)

- **H-1 — Documents dans le dépôt.** Contrairement à `forge` (rien dans le dépôt), Chantier écrit ses documents dans `docs/chantiers/<nom>/` du dépôt travaillé, pour qu'ils soient relus en revue et suivis par git. Un dépôt où ce n'est pas souhaité peut choisir un dossier hors du dépôt (réglage).
- **H-2 — Aucune question** (alignée sur D-3). Comme forge : tout ce qui manque devient une hypothèse `H-n` notée ; une ambiguïté bloquante (deux lectures, deux produits) est tranchée et signalée en tête du brief dans « À valider en priorité ». L'utilisateur corrige d'une ligne s'il le souhaite, sans que la méthode l'attende.
- **H-3 — Validation automatique** (corrigée le 12/12 par l'utilisateur, D-3). Aucune attente de l'utilisateur entre les étapes : chaque étape passe une porte automatique (second avis, liste de contrôle, tests). Seule la publication reste sur son accord.
- **H-4 — Débat sur la conception.** Toute conception passe par un débat Claude + Mistral (party mode / Vibe) quand Vibe est installé ; sinon, l'agent `concepteur` lancé sans le contexte de la conversation (D-11).
- **H-5 — Installation par CSM** (corrigée à la conception, D-1). Les commandes et agents forment un plugin livré dans l'application CSM et chargé dans chaque session CSM (`--plugin-dir`) : rien n'est écrit dans `~/.claude`, mis à jour avec CSM ; pas disponible hors CSM (assumé).
- **H-6 — Aucun chantier forge à migrer.** Les plans produits par forge sont hors des dépôts ; ils restent lisibles tels quels.

## Critères de réussite

1. Dans une session CSM neuve, `/chantier` sur un besoin de quelques lignes enchaîne cadrer → concevoir → découper sans attendre l'utilisateur, chaque étape passant sa porte automatique (D-3).
2. Chaque étape écrit son document dans `docs/chantiers/<nom>/` et met à jour `journal.md` (étape, décision, preuve).
3. `/realiser` n'écrit du code qu'après un test qui échoue ; `/verifier` refuse de dire « fini » sans sortie de test ou de commande à l'appui.
4. `/livrer` ne publie jamais sans accord explicite et n'ajoute aucune ligne d'attribution.
5. Les commandes existent sur le Mac et le PC après mise à jour de CSM, sans toucher aux commandes de l'utilisateur.
6. Ce chantier lui-même a ses documents complets dans `docs/chantiers/chantier/`.

## Ce qui existe déjà et sera réutilisé

- CSM : sessions et worktrees, mémoire (`chercher`), débat Claude + Mistral, Sonar en fin de tour, outils de dev, coffre, « Revenir avant cette demande », panneau git et hébergeur (PR, CI), commande `/coffre` posée par CSM (mécanisme d'installation à réutiliser).
- `forge` : règles de découpe (Epic 0, 2-6 stories par epic, 2-5 critères Given/When/Then, points 1-13, traçabilité EF-n), propositions d'amélioration, conseil de spécialistes.
- Superpowers : brainstorming, writing-plans (tâches de 2 à 5 min), test-driven-development, systematic-debugging, verification-before-completion, requesting/receiving-code-review, finishing-a-development-branch, subagent-driven-development.
