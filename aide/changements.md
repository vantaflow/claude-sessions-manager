---
titre: Voir et annuler les changements
resume: Vérifier ce que Claude a modifié, revenir en arrière et isoler le travail de chaque session.
groupe: Travailler
ordre: 4
---
Kalyxo te montre chaque fichier modifié par Claude. Tu peux vérifier, enregistrer ou revenir en arrière. Ton dossier doit être suivi par **git**, l'outil qui garde l'historique d'un projet.

## Voir ce qui a changé

1. Ouvre la session.
2. Clique sur l'icône **Fichiers modifiés par la session**, en haut. Raccourci : Ctrl+Alt+G, ou Ctrl+Option+G sur Mac.
3. Clique sur un fichier. Les lignes ajoutées et retirées apparaissent en couleur.

L'onglet **Chronologie** liste ce que Claude a lu, modifié et lancé, dans l'ordre.

## Enregistrer une étape

Un **commit** est une étape enregistrée dans l'historique du projet.

1. Clique sur **Relire** pour que Claude cherche les erreurs. Rien n'est modifié.
2. Relis le message proposé, ou clique sur **Proposer un message**.
3. Clique sur **Committer tout**.

Le commit reste sur ton ordinateur tant que tu ne l'envoies pas.

## Revenir en arrière

**Un seul fichier** : clique sur ↺ à côté de son nom, puis confirme. Ses modifications non enregistrées sont perdues.

**Tout ce qui a suivi une demande** :

1. Attends que Claude ait fini.
2. Ouvre l'onglet **Prompts**.
3. À côté de la demande, clique sur **Revenir avant**.
4. Lis la liste des fichiers touchés, puis confirme.

Tu as changé d'avis ? Clique sur **Annuler le dernier retour**.

## Faire travailler deux sessions sur le même projet

Deux sessions dans un même dossier peuvent se gêner. Un **worktree** est une copie de travail du projet, réservée à une session.

1. Clique sur **+ Nouvelle** et choisis le dossier du projet.
2. Coche **Travailler dans un worktree git dédié**, puis clique sur **Lancer la session**.
3. Quand le travail est prêt, fais un commit.
4. Clique sur **Fusionner dans…** pour ramener le travail dans le projet.

À la fermeture, Kalyxo te demande quoi faire de cette copie. **Fermer et garder le worktree** est le choix sans risque.

## Si ça ne marche pas

- **« n'est pas un dépôt git »** : demande à Claude « initialise git dans ce dossier ».
- **Pas de bouton Revenir avant** : il faut git 2.40 ou plus récent. Les 40 dernières demandes sont gardées.
- **La fusion est refusée** : lis la raison affichée. Souvent, il manque un commit. En cas de conflit, rien n'est changé.

## Pour aller plus loin

- [Panneau Modifications](guide.html#g8-panneau-modifications-chronologie-consommation)
- [Worktrees](guide.html#g7-worktrees-git-plusieurs-claude-sur-le-meme-depot)
