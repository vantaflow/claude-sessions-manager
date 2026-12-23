---
titre: Installer Kalyxo Sessions
resume: Installer l'application sur Mac ou Windows, avec Claude Code, et passer l'avertissement du premier lancement.
groupe: Démarrer
ordre: 1
---
Kalyxo Sessions réunit toutes tes sessions Claude Code dans une seule fenêtre. L'application est gratuite. Il te faut un compte Claude, avec ton propre abonnement.

Claude Code est le programme d'Anthropic qui fait travailler Claude sur tes fichiers. Kalyxo est indépendant d'Anthropic.

## Sur Windows

1. Ouvre la [page de téléchargement](https://github.com/vantaflow/kalyxo-sessions/releases/latest).
2. Télécharge le fichier `Kalyxo-Sessions-Setup-….exe`.
3. Double-clique dessus.
4. Windows affiche « Windows a protégé votre ordinateur ». Clique sur **Informations complémentaires**.
5. Clique sur **Exécuter quand même**.

L'application s'installe toute seule, sans droits administrateur.

## Sur Mac

1. Regarde ta puce : menu Pomme › **À propos de ce Mac**.
2. Ouvre la [page de téléchargement](https://github.com/vantaflow/kalyxo-sessions/releases/latest).
3. Puce Apple (M1 ou plus récente) : prends le fichier qui finit par `arm64.dmg`. Processeur Intel : `x64.dmg`.
4. Ouvre le fichier et glisse **Kalyxo Sessions** dans **Applications**.
5. Lance l'application. macOS la bloque la première fois : c'est normal.
6. Ouvre **Réglages Système › Confidentialité et sécurité**.
7. Descends jusqu'au message sur Kalyxo Sessions, puis clique sur **Ouvrir quand même**.

Pourquoi cet avertissement ? L'application n'est pas encore signée auprès de Microsoft ni d'Apple. Télécharge-la seulement depuis la page ci-dessus.

## Installer Claude Code

Au premier lancement, la fenêtre **Bienvenue dans Kalyxo Sessions** vérifie ton ordinateur.

1. Si Claude Code manque, clique sur **Copier** à côté de la commande affichée.
2. Ouvre **PowerShell** (Windows) ou **Terminal** (Mac), colle la commande et appuie sur Entrée.
3. Attends la fin, puis clique sur **Vérifier de nouveau** dans Kalyxo.
4. Si Claude Code n'est pas connecté, clique sur **Se connecter à Claude**. Ton navigateur s'ouvre : connecte-toi et autorise.

La fenêtre signale aussi `git` s'il manque. Git garde l'historique des versions d'un projet. Il est facultatif, mais utile pour [suivre les changements](changements.md).

## Si ça ne marche pas

- **Claude Code reste introuvable** : ferme puis rouvre le terminal, tape `claude --version`, puis clique sur **Vérifier de nouveau**.
- **Le Mac refuse toujours d'ouvrir l'application** : recommence à l'étape 5. Le bouton **Ouvrir quand même** n'apparaît qu'après un essai.

## Pour aller plus loin

[Installation, dans le guide complet](guide.html#g1-installation)
