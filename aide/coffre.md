---
titre: Le coffre
resume: Garder tes mots de passe et jetons à l'abri, et les donner à Claude sans les copier dans la conversation.
groupe: Sécurité
ordre: 2
---
Le coffre garde les secrets dont Claude a besoin pour travailler. Le plus souvent, ce sont des **jetons** : des codes d'accès longs fournis par un service, comme GitHub. Claude s'en sert sans que tu les colles dans la conversation.

## Ajouter un secret

1. Clique sur l'icône **Coffre** (une clé), en bas à gauche.
2. Dans **Type**, tape le nom du service, par exemple « GitHub », et choisis-le dans la liste.
3. Le **Nom** se remplit tout seul. Pour un autre service, choisis **Autre secret** et donne un nom sans espace.
4. Colle le jeton dans **Valeur**.
5. Clique sur **Ajouter au coffre**.

Les nouvelles sessions le reçoivent d'office. Pour celles déjà ouvertes, clique sur **Charger dans les sessions ouvertes**.

## Voir, changer ou supprimer

Chaque secret a ses icônes. Passe la souris dessus pour lire leur nom :

- **Afficher** montre la valeur. Un second clic la cache.
- **Copier** la met dans le presse-papiers, après confirmation.
- **Remplacer** change la valeur.
- **Supprimer** l'efface, ici et sur tes autres ordinateurs.

## Où sont gardés les secrets

- Sur Mac : dans le trousseau du système.
- Sur Windows : chiffrés par Windows, pour ton compte seulement.
- Avec la synchro : ils suivent sur tes autres ordinateurs, chiffrés. Le serveur ne peut pas les lire.

Une session partagée avec un contact ne reçoit jamais le coffre.

## Bon à savoir

Les sessions reçoivent tes secrets pour travailler. Ne mets dans le coffre que ce dont Claude a besoin. Garde tes autres mots de passe dans un vrai gestionnaire de mots de passe.

Tu as collé un jeton dans une session ? Demande à Claude : « range-le dans le coffre ».

## Si ça ne marche pas

- **Claude ne voit pas le secret** : clique sur **Charger dans les sessions ouvertes**, ou relance la session.
- **« valeur différente sur… »** : le secret a changé sur deux ordinateurs. Choisis la bonne valeur avec **Garder celle d'ici** ou **Prendre celle de…**.
- **« Utiliser ici aussi »** : un secret vient d'un autre ordinateur. Clique dessus seulement si tu le reconnais.
- **Le jeton est refusé par le service** : il a peut-être expiré. Crée-en un nouveau chez ce service, puis clique sur **Remplacer**.

## Pour aller plus loin

[Le coffre, dans le guide complet](guide.html#g16-reglages)
