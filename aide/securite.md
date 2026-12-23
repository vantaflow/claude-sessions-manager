---
titre: Protéger ses sessions et ses ordinateurs
resume: Verrouiller une session ou toute l'application, et réagir si un ordinateur est perdu ou volé.
groupe: Sécurité
ordre: 1
---
Kalyxo peut cacher une session, verrouiller toute l'application ou effacer un ordinateur perdu. Prépare le code de secours maintenant : après un vol, il est trop tard.

## Verrouiller une session

1. Clic droit sur la session › **Verrouiller par mot de passe…**.
2. Tape deux fois le mot de passe, puis clique sur **Valider**.

La session continue de travailler, mais son contenu est caché. Attention : ce mot de passe ne se récupère pas.

Pour un groupe entier : clic droit sur son titre › **Verrouiller le groupe par mot de passe…**.

## Verrouiller toute l'application

1. Ouvre **Réglages › Sécurité**.
2. Clique sur **Définir un mot de passe maître…**.
3. Règle le délai sous **Reverrouiller après une inactivité de**.

Ce mot de passe non plus ne se récupère pas.

## Créer un code de secours

Il permet d'effacer un ordinateur perdu depuis n'importe quel navigateur. La [synchro](synchro.md) doit être active.

1. Ouvre **Réglages › Sécurité**.
2. Clique sur **Créer un code de secours**.
3. Prouve que c'est toi : mot de passe maître, Touch ID ou Windows Hello.
4. Note le code sur papier, puis clique sur **Je l'ai noté**. Il ne s'affichera plus.

Après un vol, sers-toi de ce code. N'en crée pas un nouveau avant.

## Ordinateur perdu ou volé

**Il te reste un autre ordinateur :**

1. Ouvre **Réglages › Sécurité**.
2. À côté de l'ordinateur perdu, clique sur **Effacer à distance**.
3. Tape son nom, puis EFFACER, et confirme.
4. [Change ton code de synchro](synchro.md).
5. Déconnecte aussi cet appareil dans les réglages de ton compte Claude.

**Tu n'as plus aucun ordinateur :**

1. Dans un navigateur, ouvre `https://sync.kalyxo.cc/compte`.
2. Tape ton code de synchro.
3. Dans **Mes machines**, clique sur **Gérer › Effacer cette machine…**.
4. Tape ton code de secours, puis confirme.

L'effacement a lieu dès que l'ordinateur se connecte à internet. Il retire les données de Kalyxo, Kalyxo Drive, les données de Claude Code et l'application. Tes dossiers de code ne sont pas touchés.

## Tout effacer avant de vendre un ordinateur

1. Sur cet ordinateur, ouvre **Réglages › Sécurité › Tout effacer sur cette machine**.
2. Vérifie les cases cochées.
3. Tape EFFACER, puis clique sur **Tout effacer sur cette machine**.

C'est définitif. Laisse décochée la case des données en ligne si tu gardes tes autres ordinateurs.

## Un dernier réflexe

Active le chiffrement du disque : FileVault sur Mac, BitLocker sur Windows. Sans lui, un voleur peut lire tes dossiers de code.

## Si ça ne marche pas

- **Le bouton pour confirmer reste gris** : tape le nom exact de l'ordinateur, puis EFFACER en majuscules.
- **Kalyxo demande une preuve** : définis un mot de passe maître, ou active Touch ID ou Windows Hello.
- **L'ordinateur perdu a une version ancienne** : seules ses données de Kalyxo seront effacées. La liste te prévient.

## Pour aller plus loin

[Verrou et ordinateur perdu, dans le guide complet](guide.html#g13-verrouiller-une-session-par-mot-de-passe)
