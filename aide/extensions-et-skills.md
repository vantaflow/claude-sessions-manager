---
titre: Extensions et skills
resume: Donner à Claude des savoir-faire prêts à l'emploi et ajouter des écrans adaptés à ton métier.
groupe: Travailler
ordre: 7
---
Un **skill** est un savoir-faire que Claude applique quand tu l'appelles, comme « relis mon travail ». Un **agent** est un assistant spécialisé que Claude fait travailler à part. Une **extension** ajoute à Kalyxo des modèles, des prompts et des écrans dédiés.

## D'où viennent les skills de ta liste ?

| Groupe dans la fenêtre Skills | D'où ça vient |
|---|---|
| **Fournis par Kalyxo** | Livrés avec l'application : la méthode Chantier et les skills `/kalyxo:…` |
| **Ajoutés par l'extension…** | Arrivés avec une extension que tu as installée |
| **Personnels** | Créés ou installés par toi |
| **Ajoutés par le plugin Claude Code…** | Arrivés avec un plugin de Claude Code |

Avant la version 3.131, les groupes s'appellent simplement « Plugin… ».

Une extension peut donc ajouter des skills et des agents. Pour cela, elle doit être livrée dans un plugin de Claude Code. Un simple fichier `.csm.json` n'en ajoute pas.

Pour les retirer, tape `/plugin` dans une session, puis enlève le plugin.

## Utiliser un skill

1. Ouvre une session.
2. Clique sur l'icône **Skills** (une pièce de puzzle), en haut à gauche.
3. Cherche par mot, puis lis la description.
4. Clique sur **Lancer**. Le nom du skill s'écrit dans ta session.
5. Ajoute ta demande, puis appuie sur Entrée.

Kalyxo en fournit plusieurs. En voici quatre utiles :

| Tape | Pour |
|---|---|
| `/kalyxo:relire` | Faire relire les changements avant de les enregistrer |
| `/kalyxo:tests` | Trouver et lancer les tests du projet |
| `/kalyxo:reprise` | Savoir où tu en étais dans ce dossier |
| `/kalyxo:memoire` | Chercher dans ce qui a déjà été fait |

## Donner un raccourci à un skill

Dans la même fenêtre, clique sur ⌨ à côté du skill. Il reçoit un raccourci, de Ctrl+Maj+1 à Ctrl+Maj+9. Sur Mac aussi, c'est la touche Ctrl.

## Créer ton skill

1. Clique sur **＋ Créer**.
2. Donne un **Nom** court, sans espace.
3. Dans **Description**, dis quand l'utiliser.
4. Dans **Consignes**, explique le travail à faire, étape par étape.
5. Clique sur **Enregistrer**.

## Installer depuis la boutique

1. Ouvre **Réglages › Bibliothèque › Extensions**.
2. Sous **Boutique**, choisis une extension.
3. Clique sur **Installer**.
4. Ouvre **Nouvelle session** : ses modèles y sont.

Les extensions de la boutique sont faites et signées par Kalyxo. Elles sont gratuites. La boutique demande la version 3.136 ou plus.

## Installer une extension reçue

1. Ouvre **Réglages › Bibliothèque › Extensions**.
2. Clique sur **Importer un fichier…** et choisis le fichier `.csm.json` reçu.
3. Tu as plutôt un lien ? Colle-le, puis clique sur **Importer le lien**.

Ses modèles apparaissent ensuite dans **Nouvelle session**. Si elle demande un jeton, une fenêtre t'explique où le trouver.

Une extension n'exécute rien dans Kalyxo, mais elle donne des consignes à Claude. Installe seulement celles d'une personne de confiance.

## Mettre à jour ou retirer

Une extension installée par lien se met à jour seule. Si elle demande un nouvel accès, Kalyxo attend ton accord. Clique alors sur **Voir**.

Pour la couper, décoche-la dans la liste. Pour l'enlever, clique sur **Supprimer**.

## Si ça ne marche pas

- **« Ouvre ou sélectionne une session »** : un skill a besoin d'une session ouverte.
- **Une extension venue d'un autre ordinateur ne fait rien** : elle arrive désactivée. Coche-la pour l'activer.

## Pour aller plus loin

- [Skills](guide.html#g8-panneau-modifications-chronologie-consommation)
- [Extensions](guide.html#g12-modeles-de-session)
