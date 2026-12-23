---
titre: Retrouver ses sessions sur un autre ordinateur
resume: Activer la synchro, ajouter un deuxième ordinateur, partager un dossier et changer de code.
groupe: Plusieurs ordinateurs
ordre: 1
---
La synchro copie tes sessions et leurs conversations entre tes ordinateurs. Tu commences sur l'un, tu continues sur l'autre. Tout est chiffré avant l'envoi : le serveur ne peut pas lire tes conversations.

## Les deux codes, à ne pas confondre

| Code | À quoi il sert |
|---|---|
| **Code d'accès** (16 caractères) | Ouvrir ton compte, une seule fois. Il arrive avec l'[abonnement](abonnement.md) |
| **Code de synchro** (20 caractères) | Relier tes ordinateurs entre eux. Garde-le secret |

## Sur le premier ordinateur

1. Ouvre **Réglages › Synchronisation**.
2. Si le champ **Code d'accès** s'affiche, colle ton code d'accès.
3. Clique sur **Créer un code**.
4. Ton code de synchro apparaît. Clique sur **Copier**.
5. Note-le aussi sur papier. Personne ne peut le retrouver à ta place.

## Sur le deuxième ordinateur

1. Installe Kalyxo Sessions.
2. Ouvre **Réglages › Synchronisation**.
3. Sous **J'ai déjà un code**, colle le code de synchro.
4. Clique sur **Activer**. Ne crée pas un second code.

C'est prêt quand les deux ordinateurs affichent « ✓ Synchronisé ». Les sessions venues d'ailleurs portent le signe ⇄. Clique sur l'une d'elles, puis sur **Reprendre**.

## Le dossier partagé

Le dossier **Kalyxo Drive** se trouve dans ton dossier personnel. Ce que tu y mets arrive sur tes autres ordinateurs. Avant la version 3.131, il s'appelle « CSM Partage » : il change de nom tout seul. La limite est de 30 Mo par fichier.

Supprimer un fichier ici le supprime aussi ailleurs. Pour l'ouvrir : **Réglages › Synchronisation › Ouvrir le dossier**.

## Changer de code

Fais-le si quelqu'un d'autre connaît ton code, ou si un ordinateur est perdu.

1. Dans **Réglages › Synchronisation**, ouvre **Avancé**.
2. Ouvre **Couper l'accès d'une machine**.
3. Clique sur **Changer de code…**, puis confirme.
4. Saisis le nouveau code sur tes autres ordinateurs.

## Sans synchro : passer par un fichier

1. Sur l'ancien ordinateur : **Réglages › Maintenance › Exporter les sessions…**. Choisis un mot de passe.
2. Copie le fichier sur le nouvel ordinateur.
3. Là-bas, même page : **Choisir un fichier .csmx…**, puis **Importer**.

## Si ça ne marche pas

- **« code de synchro refusé »** : il a sans doute changé. Copie le nouveau depuis un autre de tes ordinateurs.
- **Une machine à approuver** : va dans **Réglages › Sécurité** sur un ordinateur déjà relié. Accepte seulement si les deux codes courts sont identiques.
- **« sessions vides en double »** en bas de la liste : deux sessions portent le même nom, et l'une est vide. Clique dessus, puis confirme pour retirer la vide de tous tes ordinateurs. **Annuler** la garde.

## Pour aller plus loin

[La synchro, dans le guide complet](guide.html#16-bis-synchroniser-la-liste-entre-machines)
