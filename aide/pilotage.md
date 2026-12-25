---
titre: Piloter un ordinateur à distance
resume: Utiliser le Kalyxo d'un autre ordinateur depuis ton portable, un navigateur ou ton téléphone.
groupe: Plusieurs ordinateurs
ordre: 3
---
Ton ordinateur du bureau travaille, et tu es ailleurs ? Tu peux suivre ses sessions et leur écrire à distance. Il y a trois façons de faire.

| Tu as sous la main | Utilise |
|---|---|
| Un ordinateur avec Kalyxo | Le pilotage depuis Kalyxo |
| Un navigateur seulement | L'accès web, avec un mot de passe |
| L'app Claude sur ton téléphone | L'accès depuis l'app Claude |

## Autoriser l'ordinateur à piloter

La [synchro](synchro.md) doit être active. Fais ceci sur l'ordinateur à piloter :

1. Ouvre **Réglages › Synchronisation › Avancé**.
2. Sous **Pilotage à distance**, coche **Autoriser le contrôle à distance de cette machine**.
3. Laisse-le allumé et branché, avec Kalyxo ouvert. Laisse aussi le capot d'un portable ouvert.

## Depuis un autre Kalyxo

1. Clique sur l'icône **Piloter une autre machine**, en haut à gauche.
2. Choisis l'ordinateur. Sa fenêtre Kalyxo s'affiche.
3. Pour finir, clique sur **Revenir sur cette machine**.

## Depuis un navigateur ou un téléphone

1. Sur l'ordinateur à piloter, tape un **Mot de passe d'accès web** (12 caractères au moins).
2. Clique sur **Enregistrer**, puis sur **Copier le lien**.
3. Ouvre ce lien dans le navigateur et tape le mot de passe.

Sur téléphone, le bouton ☰ montre les sessions. Écris en bas de l'écran, puis touche **Envoyer**.

## Depuis l'app Claude

Il faut un abonnement Claude Pro, Max, Team ou Enterprise.

1. Ouvre l'app Claude sur ton téléphone.
2. Va dans l'onglet **Code**.
3. Choisis ta session. Elle porte le même nom que dans Kalyxo.

Cet accès est actif au départ pour toutes les sessions. Il passe par les serveurs d'Anthropic. Pour l'enlever à une session : clic droit › **Désactiver l'accès depuis l'app Claude**. Pour toutes : **Réglages › Sessions**, décoche **Rendre toutes les sessions joignables**.

## Continuer sur un serveur, ordinateur éteint

Si ton serveur le propose, fais un clic droit sur une session, puis **Continuer sur le serveur…**.

1. Coche les projets et les dossiers à envoyer. Il en manque un ? Clique sur **Ajouter un dossier…**.
2. Choisis la discussion. La conversation complète (conseillé) garde le même historique des deux côtés. La copie nettoyée retire les mots et les secrets, mais l'historique n'est pas commun.
3. Écris les mots à garder pour toi. Si Kalyxo en trouve, ou un fichier secret, il te le montre avant d'envoyer.

Sur l'ordinateur, la session est en pause. **Voir sur le serveur** l'ouvre dans un navigateur, même sur téléphone. Elle utilise le compte Claude connecté là-bas.

Un fichier fini t'attend dans **Mes fichiers**. Pour le télécharger, ouvre [Mon compte](https://compte.kalyxo.cc), sur n'importe quel appareil. Le même menu a **Mes sessions**.

**Reprendre ici** ramène tout. Le code arrive dans une branche à part. Un fichier changé là-bas arrive à côté du tien, avec « (serveur) » dans son nom. La conversation continue au même endroit. Un message pour Claude est prêt : relis-le, puis appuie sur Entrée.

## Rester en sécurité

Celui qui pilote a les mêmes droits que toi sur l'ordinateur. Choisis un mot de passe long, que tu n'utilises nulle part ailleurs.

Un bandeau **Pilotée à distance depuis…** s'affiche sur l'ordinateur piloté. Clique sur **Couper** pour arrêter. Le lien web se retire avec **Couper l'accès web**.

## Si ça ne marche pas

- **Pas d'icône en haut à gauche** : aucun ordinateur n'autorise le pilotage. Vérifie la case, puis attends une minute.
- **« machine hors ligne »** : l'ordinateur dort, ou Kalyxo y est fermé.
- **La session manque dans l'app Claude** : une session verrouillée par mot de passe n'y apparaît jamais.

## Pour aller plus loin

- [Pilotage à distance](guide.html#g16-reglages)
- [Accès depuis l'app Claude](guide.html#g14-notifications-zone-de-notification-arriere-plan)
