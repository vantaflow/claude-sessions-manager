---
titre: Dépannage
resume: Trouver vite la solution à un problème, classé par sujet.
groupe: Aide
ordre: 2
---
Cherche ton problème dans les tableaux. Un message entre guillemets est celui affiché par Kalyxo.

## Installation et lancement

| Problème | Solution |
|---|---|
| Windows : « Windows a protégé votre ordinateur » | Clique sur **Informations complémentaires**, puis **Exécuter quand même** |
| Mac : l'application ne s'ouvre pas | **Réglages Système › Confidentialité et sécurité › Ouvrir quand même** |
| Mac : l'application est dite « endommagée » | Dans Terminal, colle `xattr -cr "/Applications/Kalyxo Sessions.app"`, puis relance |
| « Claude Code est introuvable sur cette machine » | Copie la commande affichée dans PowerShell ou Terminal, puis clique sur **Relancer** |
| « Serveur local injoignable » | Attends quelques secondes : Kalyxo se relance seul |
| « Le serveur local ne démarre pas » | Redémarre l'ordinateur. Si ça continue, écris-nous |
| Fenêtre noire ou figée | Attends, ou recharge : F5 sur Windows, ⌘+R sur Mac |

## Sessions

| Problème | Solution |
|---|---|
| Une session n'est plus dans la liste | Clique sur le filtre allumé, au-dessus de la liste, pour tout afficher |
| J'ai fermé une session par erreur | Clique sur **Historique**, puis sur la conversation |
| « Dossier de travail introuvable » | Remets le dossier à sa place, puis clique sur **Relancer** |
| « en veille » | Clique sur la session : elle se réveille |
| « ouverte sur… » | Elle tourne sur un autre ordinateur. Mets-la en pause là-bas d'abord |
| La session est lente | La conversation est très longue. Tape `/compact`, ou ouvre une nouvelle session |
| « fichier trop gros (30 Mo max) » | Réduis le fichier, ou mets-le dans le dossier du projet |
| « … modifient le même fichier » | Deux sessions se gênent. Mets-en une en pause, ou utilise un [worktree](changements.md) |

## Claude

| Problème | Solution |
|---|---|
| Le bandeau 🔑 s'affiche, ou « Please run /login » | Clique sur **Renouveler** et connecte-toi. Sans bandeau, cherche « Renouveler » avec Ctrl+K (⌘+K sur Mac) |
| La file d'attente n'avance plus | Ta limite de 5 heures est proche. Tout repart à la remise à zéro |
| Claude ne se souvient de rien | Vérifie que **Mémoire IA** est cochée dans **Réglages › Mémoire** |
| Claude ne voit pas un jeton du coffre | Ouvre le **Coffre**, puis **Charger dans les sessions ouvertes** |

## Changements dans les fichiers

| Problème | Solution |
|---|---|
| « n'est pas un dépôt git » | Demande à Claude d'initialiser git dans ce dossier |
| git est introuvable | Demande à Claude de t'aider à installer git, puis relance Kalyxo |
| Pas de bouton **Revenir avant** | Mets git à jour : il faut la version 2.40 ou plus |
| « Claude travaille dans cette session » | Attends la fin de sa réponse, puis réessaie |
| « conflit de fusion » | Rien n'a été changé. Demande à Claude de régler le conflit |

## Synchro

| Problème | Solution |
|---|---|
| « code de synchro refusé par le serveur » | Copie le nouveau code depuis un autre ordinateur : **Réglages › Synchronisation** |
| « C'est un code d'accès (16 caractères) » | Colle-le dans **Code d'accès**, puis clique sur **Créer un code** |
| « machine à approuver » | Sur un ordinateur déjà relié : **Réglages › Sécurité › Approuver** |
| « nombre de machines atteint » | Retire un ancien ordinateur dans **Réglages › Sécurité**, ou change d'offre |
| « accès terminé » | L'abonnement est fini. Tes données restent sur tes ordinateurs |
| « espace de synchro plein » | Décoche **Conversations** pour ne plus en envoyer, ou écris-nous |
| « L'horloge de cet ordinateur… » | Remets l'ordinateur à l'heure |
| Un fichier de Kalyxo Drive n'arrive pas | Il dépasse 30 Mo, ou il est ouvert dans un autre programme |
| « fichiers du dossier partagé ont disparu » | Dans **Réglages › Synchronisation**, clique sur **Les faire revenir** |

## Mots de passe

| Problème | Solution |
|---|---|
| Mot de passe d'une session oublié | Il ne se récupère pas. La conversation reste lisible hors de Kalyxo : dans un terminal, tape `claude --resume` |
| Mot de passe maître oublié | Il ne se récupère pas non plus. Écris-nous avant de désinstaller quoi que ce soit |
| « Trop d'essais » | Attends le nombre de secondes affiché |
| Code de synchro perdu | Lis-le sur un ordinateur encore relié. Sinon, personne ne peut le retrouver |

## Notifications

| Problème | Solution |
|---|---|
| Rien ne s'affiche | **Réglages › Notifications › Tester la notification**, puis suis le conseil affiché |
| Pas de son | Le son est coupé au départ. Choisis-en un dans la même page |
| Icône invisible sur Windows 11 | Clique sur la flèche **^** près de l'horloge |

## Demander de l'aide

1. Ouvre **Réglages › Maintenance › Diagnostic**.
2. Clique sur **Copier le rapport**.
3. Relis-le : il contient des noms de dossiers et de sessions.
4. Envoie-le à hello@kalyxo.cc, avec une phrase sur ce que tu faisais.

Tu peux aussi [décrire le problème sur GitHub](https://github.com/vantaflow/kalyxo-sessions/issues). Cette page est publique : retire d'abord tout ce qui est privé.

L'état du service de synchro est affiché sur [status.kalyxo.cc](https://status.kalyxo.cc).

## Pour aller plus loin

[Dépannage, dans le guide complet](guide.html#g20-depannage)
